import fs from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env.js';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';
import { BookAudioSummary } from '../schemas/audioSummarySchema.js';
import {
  AccessScope,
  computeNormalizedChapterTextHash,
  sha256Hex,
} from './assetRegistryService.js';
import {
  AudioSummaryChapterInput,
  generateBookAudioSummaryScript,
} from './audioSummaryAnalyzer.js';
import { getCanonicalBookById } from './centralLibraryService.js';
import { synthesizePodcastAudio } from './podcastTtsService.js';
import { getPublicBookDetail } from './publicLibraryService.js';
import {
  createPlaybackUrlForAsset,
  getActiveStorageBucket,
  getActiveStorageProvider,
  putObjectFromFile,
  verifyObjectExists,
} from './storageService.js';
import { getUploadedBookById } from './uploadedBooksService.js';

export type AudioSummaryJobStatus =
  | 'pending'
  | 'analyzing_book'
  | 'writing_script'
  | 'quality_check'
  | 'synthesizing_audio'
  | 'mastering_audio'
  | 'completed'
  | 'failed';

export interface AudioSummaryResultPayload {
  bookId: string;
  reusedFromBookId?: string;
  audioUrl: string;
  durationSeconds: number;
  voice: string;
  llmProvider: string;
  ttsProvider: string;
  createdAt: string;
  summary: BookAudioSummary;
}

export interface AudioSummaryJobRecord {
  jobId: string;
  bookId: string;
  status: AudioSummaryJobStatus;
  progress: number;
  voice: string;
  error?: string;
  result?: AudioSummaryResultPayload;
  createdAt: string;
  updatedAt: string;
}

export interface StartAudioSummaryRequest {
  bookId: string;
  bookTitle?: string;
  author?: string;
  category?: string;
  synopsis?: string;
  customContent?: string;
  voice?: string;
  forceRegenerate?: boolean;
  forceMock?: boolean;
  requestingUserId?: string | null;
}

const jobsById = new Map<string, AudioSummaryJobRecord>();
const activeJobIdByBook = new Map<string, string>();

function safeSlug(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

function normalizeTitleKey(title: string): string {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function computeBookContentHashFromChapters(chapters: Array<{ content: string }>): string {
  const ordered = chapters.map((c) => computeNormalizedChapterTextHash(c.content));
  return sha256Hex(JSON.stringify({ count: ordered.length, chapters: ordered }));
}

function getSummaryDir(bookId: string): string {
  return path.join(env.outputDir, 'audio-summaries', safeSlug(bookId));
}

function getStaticAudioUrl(bookId: string): string {
  return `/static/audio-summaries/${safeSlug(bookId)}/podcast_summary.mp3`;
}

function resolveLocalMp3PathFromUrl(audioUrl: string): string | null {
  const match = audioUrl.match(/^\/static\/(.+)$/);
  if (!match) return null;
  return path.join(env.outputDir, match[1]);
}

async function verifyAndResolveAudioUrl(storedAudioUrl: string): Promise<string | null> {
  if (storedAudioUrl.startsWith('supabase://')) {
    const storageKey = storedAudioUrl.slice('supabase://'.length);
    const check = await verifyObjectExists(storageKey, 'supabase', getActiveStorageBucket(), 4096);
    if (!check.exists) return null;
    return createPlaybackUrlForAsset({
      assetId: safeSlug(storageKey),
      storageKey,
      provider: 'supabase',
      bucket: getActiveStorageBucket(),
    });
  }

  const localPath = resolveLocalMp3PathFromUrl(storedAudioUrl);
  if (!localPath) return storedAudioUrl; // External/CDN URL
  try {
    const stat = await fs.stat(localPath);
    return stat.isFile() && stat.size > 4096 ? storedAudioUrl : null;
  } catch {
    return null;
  }
}

async function verifyAudioFileExists(audioUrl: string): Promise<boolean> {
  return Boolean(await verifyAndResolveAudioUrl(audioUrl));
}

async function readCachedSummaryFromDisk(bookId: string): Promise<AudioSummaryResultPayload | null> {
  const dir = getSummaryDir(bookId);
  const metaPath = path.join(dir, 'audio_summary_result.json');
  const mp3Path = path.join(dir, 'podcast_summary.mp3');
  try {
    const stat = await fs.stat(mp3Path);
    if (!stat.isFile() || stat.size < 4096) return null;
    const raw = await fs.readFile(metaPath, 'utf-8');
    return JSON.parse(raw) as AudioSummaryResultPayload;
  } catch {
    return null;
  }
}

async function resolveBookIdentityForReuse(
  bookId: string,
  requestingUserId?: string | null,
): Promise<{
  bookContentHash: string | null;
  normalizedTitle: string | null;
  accessScope: AccessScope;
  reusePermitted: boolean;
  ownerUserId: string | null;
}> {
  const canonical = await getCanonicalBookById(bookId, requestingUserId).catch(() => null);
  if (canonical && canonical.chapters.length > 0) {
    return {
      bookContentHash: computeBookContentHashFromChapters(canonical.chapters),
      normalizedTitle: normalizeTitleKey(canonical.book.title),
      accessScope: canonical.book.accessScope,
      reusePermitted: canonical.book.reusePermitted,
      ownerUserId: canonical.book.ownerUserId,
    };
  }

  if (bookId.startsWith('upload-')) {
    const uploaded = await getUploadedBookById(bookId).catch(() => null);
    if (uploaded && uploaded.chapters.length > 0) {
      return {
        bookContentHash: computeBookContentHashFromChapters(uploaded.chapters),
        normalizedTitle: normalizeTitleKey(uploaded.title),
        accessScope: 'SHARED_REUSABLE',
        reusePermitted: true,
        ownerUserId: null,
      };
    }
  }

  const pub = await getPublicBookDetail(bookId).catch(() => null);
  if (pub && pub.chapters && pub.chapters.length > 0) {
    return {
      bookContentHash: computeBookContentHashFromChapters(pub.chapters),
      normalizedTitle: normalizeTitleKey(pub.title),
      accessScope: 'SHARED_REUSABLE',
      reusePermitted: true,
      ownerUserId: null,
    };
  }

  return {
    bookContentHash: null,
    normalizedTitle: null,
    accessScope: 'SHARED_REUSABLE',
    reusePermitted: true,
    ownerUserId: requestingUserId ?? null,
  };
}

async function persistSummaryToNeon(
  result: AudioSummaryResultPayload,
  meta: {
    bookContentHash?: string | null;
    normalizedTitle?: string | null;
    accessScope?: AccessScope;
    reusePermitted?: boolean;
    ownerUserId?: string | null;
  } = {},
): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    await ensureAuthSchema();
    const sql = getSql();
    const accessScope: AccessScope = meta.accessScope || 'SHARED_REUSABLE';
    const reusePermitted =
      meta.reusePermitted !== undefined ? meta.reusePermitted : accessScope === 'SHARED_REUSABLE';
    const ownerUserId = meta.ownerUserId ?? null;

    await sql`
      INSERT INTO audio_summaries (
        book_id,
        summary_json,
        audio_url,
        duration_seconds,
        word_count,
        voice,
        provider_used,
        book_content_hash,
        normalized_title,
        access_scope,
        reuse_permitted,
        owner_user_id,
        updated_at
      )
      VALUES (
        ${result.bookId},
        ${JSON.stringify(result.summary)}::jsonb,
        ${result.audioUrl},
        ${result.durationSeconds},
        ${result.summary.metadata.actualWordCount},
        ${result.voice},
        ${`${result.llmProvider}+${result.ttsProvider}`},
        ${meta.bookContentHash ?? null},
        ${meta.normalizedTitle ?? normalizeTitleKey(result.summary.metadata.bookTitle)},
        ${accessScope},
        ${reusePermitted},
        ${ownerUserId},
        NOW()
      )
      ON CONFLICT (book_id) DO UPDATE SET
        summary_json = EXCLUDED.summary_json,
        audio_url = EXCLUDED.audio_url,
        duration_seconds = EXCLUDED.duration_seconds,
        word_count = EXCLUDED.word_count,
        voice = EXCLUDED.voice,
        provider_used = EXCLUDED.provider_used,
        book_content_hash = COALESCE(EXCLUDED.book_content_hash, audio_summaries.book_content_hash),
        normalized_title = COALESCE(EXCLUDED.normalized_title, audio_summaries.normalized_title),
        access_scope = EXCLUDED.access_scope,
        reuse_permitted = EXCLUDED.reuse_permitted,
        owner_user_id = EXCLUDED.owner_user_id,
        updated_at = NOW()
    `;
  } catch (err) {
    console.warn('[audioSummaryEngine] Neon persistence skipped:', err);
  }
}

function mapNeonAudioSummaryRow(
  row: any,
  requestedBookId: string,
): AudioSummaryResultPayload {
  const providerRaw = String(row.provider_used || 'cached+cached');
  const [llmProvider, ...ttsRest] = providerRaw.split('+');
  const sourceBookId = String(row.book_id);
  return {
    bookId: requestedBookId,
    ...(sourceBookId !== requestedBookId ? { reusedFromBookId: sourceBookId } : {}),
    audioUrl: String(row.audio_url),
    durationSeconds: Number(row.duration_seconds || 0),
    voice: String(row.voice || env.ttsNarratorVoice || 'en-US-AndrewNeural'),
    llmProvider: llmProvider || 'cached',
    ttsProvider: ttsRest.join('+') || 'cached',
    createdAt: new Date(row.updated_at || row.created_at || Date.now()).toISOString(),
    summary: row.summary_json as BookAudioSummary,
  };
}

/**
 * Checks Neon `audio_summaries` (both direct book_id AND cross-device `book_content_hash`
 * when reuse is permitted) plus local disk cache, verifying that the actual MP3 exists
 * before returning an immediate completed job (0 regeneration across phones!).
 */
export async function getExistingAudioSummaryForBook(
  bookId: string,
  options: { requestingUserId?: string | null } = {},
): Promise<AudioSummaryJobRecord | null> {
  const existingJobId = activeJobIdByBook.get(bookId);
  if (existingJobId) {
    const job = jobsById.get(existingJobId);
    if (job && job.status !== 'failed') {
      if (job.status !== 'completed' || (job.result && (await verifyAudioFileExists(job.result.audioUrl)))) {
        return job;
      }
      activeJobIdByBook.delete(bookId);
    }
  }

  // 1. Check Neon `audio_summaries` directly by book_id first, then by canonical book_content_hash!
  if (isDatabaseConfigured()) {
    try {
      await ensureAuthSchema();
      const sql = getSql();
      const reqUid = options.requestingUserId || '';

      const directRows = (await sql`
        SELECT * FROM audio_summaries
        WHERE book_id = ${bookId}
          AND (
            (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
            OR (owner_user_id IS NOT NULL AND owner_user_id = ${reqUid})
          )
        LIMIT 1
      `) as any[];

      for (const row of directRows) {
        const resolvedUrl = await verifyAndResolveAudioUrl(String(row.audio_url));
        if (resolvedUrl) {
          const payload = {
            ...mapNeonAudioSummaryRow(row, bookId),
            audioUrl: resolvedUrl,
          };
          const syntheticJob: AudioSummaryJobRecord = {
            jobId: `cached-${safeSlug(bookId)}`,
            bookId,
            status: 'completed',
            progress: 100,
            voice: payload.voice,
            result: payload,
            createdAt: payload.createdAt,
            updatedAt: payload.createdAt,
          };
          jobsById.set(syntheticJob.jobId, syntheticJob);
          activeJobIdByBook.set(bookId, syntheticJob.jobId);
          return syntheticJob;
        }
      }

      // 2. Cross-device / cross-edition lookup by deterministic book_content_hash (when reuse permitted)
      const identity = await resolveBookIdentityForReuse(bookId, options.requestingUserId);
      const allowShared = identity.accessScope === 'SHARED_REUSABLE' && identity.reusePermitted;

      if (identity.bookContentHash) {
        const hashRows = (allowShared
          ? await sql`
              SELECT * FROM audio_summaries
              WHERE book_content_hash = ${identity.bookContentHash}
                AND (
                  (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
                  OR (owner_user_id IS NOT NULL AND owner_user_id = ${reqUid})
                )
              ORDER BY updated_at DESC
              LIMIT 5
            `
          : await sql`
              SELECT * FROM audio_summaries
              WHERE book_content_hash = ${identity.bookContentHash}
                AND owner_user_id IS NOT NULL
                AND owner_user_id = ${reqUid}
              ORDER BY updated_at DESC
              LIMIT 5
            `) as any[];

        for (const row of hashRows) {
          const resolvedUrl = await verifyAndResolveAudioUrl(String(row.audio_url));
          if (resolvedUrl) {
            const payload = {
              ...mapNeonAudioSummaryRow(row, bookId),
              audioUrl: resolvedUrl,
            };
            const syntheticJob: AudioSummaryJobRecord = {
              jobId: `cached-${safeSlug(bookId)}`,
              bookId,
              status: 'completed',
              progress: 100,
              voice: payload.voice,
              result: payload,
              createdAt: payload.createdAt,
              updatedAt: payload.createdAt,
            };
            jobsById.set(syntheticJob.jobId, syntheticJob);
            activeJobIdByBook.set(bookId, syntheticJob.jobId);
            console.log(
              `[audioSummaryEngine] Instant cross-device podcast reuse for ${bookId} <- ${String(row.book_id)} (0 regeneration).`,
            );
            return syntheticJob;
          }
        }
      }
    } catch (err) {
      console.warn('[audioSummaryEngine] Neon lookup fallback to disk:', err);
    }
  }

  // 3. Fallback to direct local disk cache
  const cached = await readCachedSummaryFromDisk(bookId);
  if (cached) {
    const syntheticJob: AudioSummaryJobRecord = {
      jobId: `cached-${safeSlug(bookId)}`,
      bookId,
      status: 'completed',
      progress: 100,
      voice: cached.voice,
      result: cached,
      createdAt: cached.createdAt,
      updatedAt: cached.createdAt,
    };
    jobsById.set(syntheticJob.jobId, syntheticJob);
    activeJobIdByBook.set(bookId, syntheticJob.jobId);
    return syntheticJob;
  }

  return null;
}

/**
 * Backfills `book_content_hash` and `normalized_title` for any legacy rows in Neon
 * `audio_summaries` so Phone B immediately reuses podcasts saved by Phone A.
 */
export async function backfillAudioSummaryHashes(): Promise<number> {
  if (!isDatabaseConfigured()) return 0;
  await ensureAuthSchema();
  const sql = getSql();

  const missing = (await sql`
    SELECT book_id FROM audio_summaries
    WHERE book_content_hash IS NULL
    LIMIT 100
  `) as Array<{ book_id: string }>;

  let updated = 0;
  for (const row of missing) {
    try {
      const identity = await resolveBookIdentityForReuse(row.book_id);
      if (!identity.bookContentHash) continue;
      await sql`
        UPDATE audio_summaries
        SET
          book_content_hash = ${identity.bookContentHash},
          normalized_title = COALESCE(normalized_title, ${identity.normalizedTitle})
        WHERE book_id = ${row.book_id}
          AND book_content_hash IS NULL
      `;
      updated += 1;
    } catch {
      // Best-effort backfill
    }
  }

  if (updated > 0) {
    console.log(
      `[audioSummaryEngine] Backfilled book_content_hash for ${updated} saved podcast audio summary(s).`,
    );
  }
  return updated;
}

export function getAudioSummaryJob(jobId: string): AudioSummaryJobRecord | null {
  return jobsById.get(jobId) || null;
}

function updateJob(
  jobId: string,
  patch: Partial<AudioSummaryJobRecord>,
): AudioSummaryJobRecord | null {
  const existing = jobsById.get(jobId);
  if (!existing) return null;
  const updated: AudioSummaryJobRecord = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  jobsById.set(jobId, updated);
  return updated;
}

async function resolveBookSource(req: StartAudioSummaryRequest): Promise<{
  bookTitle: string;
  author: string;
  category: string;
  synopsis?: string;
  chapters: AudioSummaryChapterInput[];
  completeBookAvailable: boolean;
  sourceDescription: string;
  bookContentHash: string;
  accessScope: AccessScope;
  reusePermitted: boolean;
  ownerUserId: string | null;
}> {
  if (req.customContent && req.customContent.trim().length >= 30) {
    const chapters = [
      {
        number: 1,
        title: 'Supplied Notes & Excerpts',
        content: req.customContent.trim(),
      },
    ];
    return {
      bookTitle: req.bookTitle || 'Custom Book Notes',
      author: req.author || 'Unknown Author',
      category: req.category || 'Nonfiction',
      synopsis: req.synopsis,
      chapters,
      completeBookAvailable: false,
      sourceDescription: 'User-supplied notes/excerpt only (not the complete manuscript)',
      bookContentHash: computeBookContentHashFromChapters(chapters),
      accessScope: 'PRIVATE_OWNER_ONLY',
      reusePermitted: false,
      ownerUserId: req.requestingUserId ?? null,
    };
  }

  // Check Phase 2 canonical books first (supports canon-* and priv-* books!)
  const canonical = await getCanonicalBookById(req.bookId, req.requestingUserId).catch(() => null);
  if (canonical && canonical.chapters.length > 0) {
    const chapters = canonical.chapters.map((c) => ({
      number: c.chapterOrder,
      title: c.title,
      content: c.content,
    }));
    return {
      bookTitle: req.bookTitle || canonical.book.title,
      author: req.author || canonical.book.author,
      category: req.category || canonical.book.category,
      synopsis: req.synopsis || canonical.book.synopsis,
      chapters,
      completeBookAvailable: chapters.length >= 2,
      sourceDescription: `Canonical Book2Play edition (${chapters.length} chapters)`,
      bookContentHash: computeBookContentHashFromChapters(chapters),
      accessScope: canonical.book.accessScope,
      reusePermitted: canonical.book.reusePermitted,
      ownerUserId: canonical.book.ownerUserId,
    };
  }

  const detail = req.bookId.startsWith('upload-')
    ? await getUploadedBookById(req.bookId)
    : await getPublicBookDetail(req.bookId);

  if (detail && detail.chapters && detail.chapters.length > 0) {
    const isDemo = detail.id === 'atomic-habits';
    const chapters = detail.chapters.map((c) => ({
      number: c.number,
      title: c.title,
      content: c.content,
    }));
    return {
      bookTitle: req.bookTitle || detail.title,
      author: req.author || detail.author,
      category: req.category || detail.category,
      synopsis: req.synopsis || detail.synopsis,
      chapters,
      completeBookAvailable: !isDemo && chapters.length >= 2,
      sourceDescription: isDemo
        ? 'Single demo sample chapter (Chapter 1 only — full copyrighted book not supplied)'
        : detail.source === 'user-pdf'
          ? `Uploaded PDF (${chapters.length} extracted chapters)`
          : `Complete public-domain edition (${chapters.length} chapters)`,
      bookContentHash: computeBookContentHashFromChapters(chapters),
      accessScope: 'SHARED_REUSABLE',
      reusePermitted: true,
      ownerUserId: null,
    };
  }

  throw new Error(
    'Full book text is not available for this title. Paste your chapter notes or study summary first to create an audio summary.',
  );
}

async function runAudioSummaryPipeline(
  jobId: string,
  req: StartAudioSummaryRequest,
): Promise<void> {
  const voice = req.voice || env.ttsNarratorVoice || 'en-US-AndrewNeural';

  try {
    updateJob(jobId, { status: 'analyzing_book', progress: 12 });
    const source = await resolveBookSource(req);

    const { summary, providerUsed: llmProvider } = await generateBookAudioSummaryScript(
      {
        bookId: req.bookId,
        bookTitle: source.bookTitle,
        author: source.author,
        category: source.category,
        synopsis: source.synopsis,
        chapters: source.chapters,
        completeBookAvailable: source.completeBookAvailable,
        sourceDescription: source.sourceDescription,
        forceMock: req.forceMock,
      },
      (stage) => {
        if (stage === 'analyzing_book') updateJob(jobId, { status: 'analyzing_book', progress: 18 });
        if (stage === 'writing_script') updateJob(jobId, { status: 'writing_script', progress: 38 });
        if (stage === 'quality_check') updateJob(jobId, { status: 'quality_check', progress: 56 });
      },
    );

    updateJob(jobId, { status: 'synthesizing_audio', progress: 68 });
    const outDir = getSummaryDir(req.bookId);
    const ttsResult = await synthesizePodcastAudio(summary, outDir, voice);

    updateJob(jobId, { status: 'mastering_audio', progress: 92 });

    // Merge exact measured section timestamps back into summary.sections
    const timingByPart = new Map(ttsResult.sections.map((s) => [s.partNumber, s]));
    const timedSummary: BookAudioSummary = {
      ...summary,
      sections: summary.sections.map((sec) => {
        const timing = timingByPart.get(sec.partNumber);
        return timing
          ? {
              ...sec,
              startSeconds: timing.startSeconds,
              endSeconds: timing.endSeconds,
              durationSeconds: timing.durationSeconds,
            }
          : sec;
      }),
    };

    const mp3Path = path.join(outDir, 'podcast_summary.mp3');
    let persistedAudioUrl = getStaticAudioUrl(req.bookId);
    let playbackAudioUrl = persistedAudioUrl;

    // On cloud deploys (e.g. Render + Supabase Storage), upload podcast MP3 permanently
    // so it survives container redeploys and streams via signed HTTPS URLs!
    if (getActiveStorageProvider() === 'supabase') {
      const storageKey = `audio-summaries/${safeSlug(req.bookId)}/podcast_summary.mp3`;
      await putObjectFromFile(storageKey, mp3Path, 'audio/mpeg');
      persistedAudioUrl = `supabase://${storageKey}`;
      playbackAudioUrl = await createPlaybackUrlForAsset({
        assetId: safeSlug(storageKey),
        storageKey,
        provider: 'supabase',
        bucket: getActiveStorageBucket(),
      });
    }

    const resultPayload: AudioSummaryResultPayload = {
      bookId: req.bookId,
      audioUrl: playbackAudioUrl,
      durationSeconds: ttsResult.totalDurationSeconds,
      voice: ttsResult.voice,
      llmProvider,
      ttsProvider: ttsResult.providerUsed,
      createdAt: new Date().toISOString(),
      summary: timedSummary,
    };

    await fs.writeFile(
      path.join(outDir, 'audio_summary_result.json'),
      JSON.stringify(resultPayload, null, 2),
      'utf-8',
    );
    await persistSummaryToNeon(
      { ...resultPayload, audioUrl: persistedAudioUrl },
      {
        bookContentHash: source.bookContentHash,
        normalizedTitle: normalizeTitleKey(source.bookTitle),
        accessScope: source.accessScope,
        reusePermitted: source.reusePermitted,
        ownerUserId: source.ownerUserId,
      },
    );

    updateJob(jobId, {
      status: 'completed',
      progress: 100,
      result: resultPayload,
    });
  } catch (err: any) {
    console.error(`[audioSummaryEngine] Job ${jobId} failed:`, err);
    updateJob(jobId, {
      status: 'failed',
      error: err?.message || 'Failed to generate audio summary.',
    });
  }
}

export async function startAudioSummaryJob(
  req: StartAudioSummaryRequest,
): Promise<{ job: AudioSummaryJobRecord; deduplicated: boolean }> {
  const voice = req.voice || env.ttsNarratorVoice || 'en-US-AndrewNeural';

  if (!req.forceRegenerate) {
    const existing = await getExistingAudioSummaryForBook(req.bookId, {
      requestingUserId: req.requestingUserId,
    });
    if (existing && (existing.status !== 'completed' || existing.voice === voice)) {
      return { job: existing, deduplicated: true };
    }
  }

  const now = new Date().toISOString();
  const jobId = `aud-${uuidv4().slice(0, 10)}`;
  const job: AudioSummaryJobRecord = {
    jobId,
    bookId: req.bookId,
    status: 'pending',
    progress: 5,
    voice,
    createdAt: now,
    updatedAt: now,
  };

  jobsById.set(jobId, job);
  activeJobIdByBook.set(req.bookId, jobId);

  // Run asynchronously in the background
  void runAudioSummaryPipeline(jobId, req);

  return { job, deduplicated: false };
}
