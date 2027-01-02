import fs from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env.js';
import {
  enqueueChapterAnimationJob,
  waitForChapterJob,
} from '../jobs/animationQueue.js';
import {
  AssetAccessPolicy,
  batchFetchChapterAssetCandidates,
  computeChapterContentHash,
  computeFullBookManifestHash,
  computeNormalizedChapterTextHash,
  findLatestVerifiedChapterVideo,
  findLatestFullBookJobDb,
  findReusableChapterAssetByTextHash,
  findVerifiedFullBookVideo,
  FullBookChapterStatus,
  FullBookJobLifecycleStatus,
  getAssetById,
  getCurrentConfigVersion,
  getFullBookJobDb,
  hasRoboticFallbackAudio,
  markAssetStatus,
  persistAndRegisterAsset,
  pickConsistentVideoVoice,
  PIPELINE_PROMPT_VERSION,
  upsertFullBookJobDb,
} from './assetRegistryService.js';
import { getCanonicalBookById } from './centralLibraryService.js';
import { getPublicBookDetail } from './publicLibraryService.js';
import {
  materializeObjectToLocalFile,
  sanitizeSegment,
  verifyObjectExists,
} from './storageService.js';
import { getUploadedBookById } from './uploadedBooksService.js';
import { concatenateChapterVideos, VideoProbeInfo } from './videoProcessor.js';

export interface FullBookChapterInput {
  id: string;
  number: number;
  title: string;
  content: string;
}

export interface RequestFullBookVideoInput {
  bookId: string;
  bookTitle?: string;
  chapters?: FullBookChapterInput[];
  voice?: string;
  forceMock?: boolean;
  forceReassemble?: boolean;
  configVersionOverride?: string;
  accessPolicy?: AssetAccessPolicy;
  requestingUserId?: string | null;
  /** Optional hook for automated tests to simulate interruption after N newly generated chapters */
  stopAfterGeneratedChapters?: number;
}

export interface FullBookVideoResult {
  videoAssetId: string;
  bookId: string;
  bookTitle: string;
  videoUrl: string;
  manifestHash: string;
  configVersion: string;
  probe: VideoProbeInfo;
  assemblyMethod: 'cached-full-book' | 'stream-copy' | 'normalized-reencode';
  reusedFullBookVideo: boolean;
  totalChapters: number;
  reusedChapters: number;
  generatedChapters: number;
  orderedChapterManifest: Array<{
    chapterOrder: number;
    chapterId: string;
    chapterTitle: string;
    videoAssetId: string;
    contentHash: string;
    durationSeconds: number;
  }>;
}

export interface FullBookVideoJobRecord {
  jobId: string;
  bookId: string;
  bookTitle: string;
  manifestHash: string;
  configVersion: string;
  status: FullBookJobLifecycleStatus;
  progress: number;
  totalChapters: number;
  reusedChapters: number;
  generatedChapters: number;
  completedChapters: number;
  chapterStatuses: FullBookChapterStatus[];
  error?: string;
  result?: FullBookVideoResult;
  createdAt: string;
  updatedAt: string;
}

const fullBookJobsById = new Map<string, FullBookVideoJobRecord>();
const activeFullBookJobByKey = new Map<string, string>();
const fullBookCompletionPromises = new Map<string, Promise<FullBookVideoJobRecord>>();

export function resetInMemoryFullBookState(): void {
  fullBookJobsById.clear();
  activeFullBookJobByKey.clear();
  fullBookCompletionPromises.clear();
}

function updateFullBookJob(
  jobId: string,
  patch: Partial<FullBookVideoJobRecord>,
): FullBookVideoJobRecord {
  const existing = fullBookJobsById.get(jobId);
  if (!existing) throw new Error(`Full-book job ${jobId} not found`);
  const updated: FullBookVideoJobRecord = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  fullBookJobsById.set(jobId, updated);

  void upsertFullBookJobDb({
    jobId: updated.jobId,
    bookId: updated.bookId,
    manifestHash: updated.manifestHash,
    configVersion: updated.configVersion,
    status: updated.status,
    progress: updated.progress,
    totalChapters: updated.totalChapters,
    reusedChapters: updated.reusedChapters,
    generatedChapters: updated.generatedChapters,
    completedChapters: updated.completedChapters,
    chapterStatuses: updated.chapterStatuses,
    videoAssetId: updated.result?.videoAssetId || null,
    resultJson: updated.result ? (updated.result as unknown as Record<string, unknown>) : null,
    error: updated.error || null,
  });

  return updated;
}

async function resolveOrderedBookChapters(req: RequestFullBookVideoInput): Promise<{
  bookTitle: string;
  chapters: FullBookChapterInput[];
  resolvedAccessPolicy: AssetAccessPolicy;
}> {
  const defaultPolicy: AssetAccessPolicy = req.accessPolicy || {
    accessScope: 'SHARED_REUSABLE',
    reusePermitted: true,
    ownerUserId: null,
  };

  if (req.chapters && req.chapters.length > 0) {
    const sorted = [...req.chapters].sort((a, b) => a.number - b.number);
    return {
      bookTitle: req.bookTitle || req.bookId,
      chapters: sorted,
      resolvedAccessPolicy: defaultPolicy,
    };
  }

  // Check Phase 2 canonical library first (enforces PRIVATE_OWNER_ONLY access!)
  const canonical = await getCanonicalBookById(req.bookId, req.requestingUserId);
  if (canonical && canonical.chapters.length > 0) {
    return {
      bookTitle: req.bookTitle || canonical.book.title,
      chapters: canonical.chapters.map((c) => ({
        id: c.chapterId,
        number: c.chapterOrder,
        title: c.title,
        content: c.content,
      })),
      resolvedAccessPolicy: {
        accessScope: canonical.book.accessScope,
        reusePermitted: canonical.book.reusePermitted,
        ownerUserId: canonical.book.ownerUserId,
      },
    };
  }

  const detail = req.bookId.startsWith('upload-')
    ? await getUploadedBookById(req.bookId)
    : await getPublicBookDetail(req.bookId);

  if (!detail || !detail.chapters || detail.chapters.length === 0) {
    throw new Error(
      `No full-text chapters found for book "${req.bookId}". Upload a PDF or choose a public-domain book with chapters.`,
    );
  }

  return {
    bookTitle: req.bookTitle || detail.title,
    chapters: [...detail.chapters]
      .sort((a, b) => a.number - b.number)
      .map((c) => ({
        id: c.id,
        number: c.number,
        title: c.title,
        content: c.content,
      })),
    resolvedAccessPolicy: req.bookId.startsWith('upload-')
      ? req.accessPolicy || {
          accessScope: 'PRIVATE_OWNER_ONLY',
          reusePermitted: false,
          ownerUserId: req.requestingUserId || null,
        }
      : defaultPolicy,
  };
}

/**
 * Checks chapter-by-chapter video readiness AND full-book video availability for a book.
 */
export async function getBookAnimationAssetStatus(params: {
  bookId: string;
  chapters?: FullBookChapterInput[];
  voice?: string;
  configVersionOverride?: string;
  requestingUserId?: string | null;
  accessPolicy?: AssetAccessPolicy;
}): Promise<{
  bookId: string;
  bookTitle: string;
  configVersion: string;
  totalChapters: number;
  readyChapters: number;
  missingChapters: number;
  fullBookVideoReady: boolean;
  fullBookVideo?: {
    videoAssetId: string;
    videoUrl: string;
    durationSeconds: number;
    fileSizeBytes: number;
    manifestHash: string;
  };
  activeJob?: FullBookVideoJobRecord | null;
  chapters: Array<{
    chapterId: string;
    chapterOrder: number;
    chapterTitle: string;
    ready: boolean;
    videoAssetId?: string;
    durationSeconds?: number;
    contentHash: string;
  }>;
}> {
  const configVersion = getCurrentConfigVersion(params.configVersionOverride);
  const { bookTitle, chapters, resolvedAccessPolicy } = await resolveOrderedBookChapters({
    bookId: params.bookId,
    chapters: params.chapters,
    requestingUserId: params.requestingUserId,
    accessPolicy: params.accessPolicy,
  });
  const allowShared =
    resolvedAccessPolicy.accessScope === 'SHARED_REUSABLE' &&
    resolvedAccessPolicy.reusePermitted;

  // Phase 3: Single batched Neon query for ALL chapters of this book (eliminates N+1!)
  const chapterHashes = chapters.map((ch) => ({
    ch,
    contentHash: computeChapterContentHash({
      bookId: params.bookId,
      chapterId: ch.id,
      chapterTitle: ch.title,
      chapterContent: ch.content,
    }),
    textHash: computeNormalizedChapterTextHash(ch.content),
  }));

  const batched = await batchFetchChapterAssetCandidates({
    bookId: params.bookId,
    chapterTextHashes: chapterHashes.map((item) => item.textHash),
    configVersion,
    requestingUserId: params.requestingUserId,
    allowCrossUserShared: allowShared,
  });

  const chapterStatuses: Array<{
    chapterId: string;
    chapterOrder: number;
    chapterTitle: string;
    ready: boolean;
    videoAssetId?: string;
    durationSeconds?: number;
    contentHash: string;
  }> = [];

  for (const { ch, contentHash, textHash } of chapterHashes) {
    const candidates = [
      ...batched.videoAssets.filter(
        (a) =>
          a.bookId === params.bookId &&
          a.chapterId === ch.id &&
          a.contentHash === contentHash,
      ),
      ...(allowShared
        ? batched.videoAssets.filter((a) => a.chapterTextHash === textHash)
        : []),
    ];

    let matchedAsset = null;
    for (const cand of candidates) {
      if (hasRoboticFallbackAudio(cand)) {
        await markAssetStatus(cand.id, 'INVALID');
        continue;
      }
      const check = await verifyObjectExists(
        cand.storageKey,
        cand.storageProvider,
        cand.storageBucket,
        10_000,
      );
      if (check.exists) {
        matchedAsset = cand;
        break;
      }
      await markAssetStatus(cand.id, 'MISSING');
    }

    chapterStatuses.push({
      chapterId: ch.id,
      chapterOrder: ch.number,
      chapterTitle: ch.title,
      ready: Boolean(matchedAsset),
      videoAssetId: matchedAsset?.id,
      durationSeconds: matchedAsset ? Number(matchedAsset.durationSeconds || 0) : undefined,
      contentHash,
    });
  }

  const readyChapters = chapterStatuses.filter((c) => c.ready).length;
  const missingChapters = chapterStatuses.length - readyChapters;

  let fullBookVideo:
    | {
        videoAssetId: string;
        videoUrl: string;
        durationSeconds: number;
        fileSizeBytes: number;
        manifestHash: string;
      }
    | undefined;

  if (missingChapters === 0 && chapterStatuses.length > 0) {
    const expectedManifestHash = computeFullBookManifestHash(
      chapterStatuses.map((c) => ({
        chapterId: c.chapterId,
        chapterOrder: c.chapterOrder,
        videoAssetId: c.videoAssetId!,
        contentHash: c.contentHash,
      })),
      configVersion,
    );

    const fbLookup = await findVerifiedFullBookVideo({
      bookId: params.bookId,
      expectedManifestHash,
      configVersion,
    });
    if (fbLookup.hit) {
      fullBookVideo = {
        videoAssetId: fbLookup.asset.id,
        videoUrl: fbLookup.playbackUrl,
        durationSeconds: Number(fbLookup.asset.durationSeconds || 0),
        fileSizeBytes: Number(fbLookup.asset.fileSizeBytes || 0),
        manifestHash: expectedManifestHash,
      };
    }
  }

  // Check if an in-memory job is currently running for this book & voice config
  let activeJob: FullBookVideoJobRecord | null = null;
  for (const job of fullBookJobsById.values()) {
    if (
      job.bookId === params.bookId &&
      job.configVersion === configVersion &&
      job.status !== 'FAILED'
    ) {
      activeJob = job;
      break;
    }
  }

  return {
    bookId: params.bookId,
    bookTitle,
    configVersion,
    totalChapters: chapterStatuses.length,
    readyChapters,
    missingChapters,
    fullBookVideoReady: Boolean(fullBookVideo),
    fullBookVideo,
    activeJob,
    chapters: chapterStatuses,
  };
}

/**
 * Checks if a valid, up-to-date full-book video already exists in Neon + persistent storage.
 * Never regenerates chapters or runs FFmpeg.
 */
export async function getSavedFullBookVideo(params: {
  bookId: string;
  chapters?: FullBookChapterInput[];
  voice?: string;
  configVersionOverride?: string;
  requestingUserId?: string | null;
  accessPolicy?: AssetAccessPolicy;
}): Promise<FullBookVideoJobRecord | null> {
  const status = await getBookAnimationAssetStatus(params);
  if (status.fullBookVideoReady && status.fullBookVideo) {
    const asset = await getAssetById(status.fullBookVideo.videoAssetId);
    const now = asset?.updatedAt || new Date().toISOString();
    const orderedManifest = status.chapters.map((c) => ({
      chapterOrder: c.chapterOrder,
      chapterId: c.chapterId,
      chapterTitle: c.chapterTitle,
      videoAssetId: c.videoAssetId!,
      contentHash: c.contentHash,
      durationSeconds: c.durationSeconds || 0,
    }));

    const probe: VideoProbeInfo = {
      durationSeconds: Number(asset?.durationSeconds || status.fullBookVideo.durationSeconds),
      width: Number(asset?.width || 720),
      height: Number(asset?.height || 1280),
      videoCodec: asset?.videoCodec || 'h264',
      audioCodec: asset?.audioCodec || 'aac',
      fileSizeBytes: Number(asset?.fileSizeBytes || status.fullBookVideo.fileSizeBytes),
      withinTargetWindow: true,
      targetRangeSeconds: [60, 90],
    };

    return {
      jobId: `fullbook-${status.fullBookVideo.videoAssetId.slice(0, 12)}`,
      bookId: status.bookId,
      bookTitle: status.bookTitle,
      manifestHash: status.fullBookVideo.manifestHash,
      configVersion: status.configVersion,
      status: 'READY',
      progress: 100,
      totalChapters: status.totalChapters,
      reusedChapters: status.totalChapters,
      generatedChapters: 0,
      completedChapters: status.totalChapters,
      chapterStatuses: status.chapters.map((c) => ({
        chapterId: c.chapterId,
        chapterOrder: c.chapterOrder,
        chapterTitle: c.chapterTitle,
        status: 'REUSED',
        videoAssetId: c.videoAssetId,
        contentHash: c.contentHash,
        durationSeconds: c.durationSeconds,
      })),
      result: {
        videoAssetId: status.fullBookVideo.videoAssetId,
        bookId: status.bookId,
        bookTitle: status.bookTitle,
        videoUrl: status.fullBookVideo.videoUrl,
        manifestHash: status.fullBookVideo.manifestHash,
        configVersion: status.configVersion,
        probe,
        assemblyMethod: 'cached-full-book',
        reusedFullBookVideo: true,
        totalChapters: status.totalChapters,
        reusedChapters: status.totalChapters,
        generatedChapters: 0,
        orderedChapterManifest: orderedManifest,
      },
      createdAt: asset?.createdAt || now,
      updatedAt: now,
    };
  }

  if (status.activeJob) {
    return status.activeJob;
  }

  return null;
}

async function runFullBookPipeline(
  jobId: string,
  req: RequestFullBookVideoInput,
  bookTitle: string,
  chapters: FullBookChapterInput[],
  configVersion: string,
  accessPolicy: AssetAccessPolicy,
): Promise<FullBookVideoJobRecord> {
  const safeBookId = sanitizeSegment(req.bookId);
  const workDir = path.join(env.outputDir, 'full-book-work', `${safeBookId}-${jobId.slice(0, 8)}`);
  await fs.mkdir(workDir, { recursive: true });
  const allowShared =
    accessPolicy.accessScope === 'SHARED_REUSABLE' && accessPolicy.reusePermitted;

  const chapterStatuses: FullBookChapterStatus[] = chapters.map((ch) => ({
    chapterId: ch.id,
    chapterOrder: ch.number,
    chapterTitle: ch.title,
    status: 'PENDING',
  }));

  try {
    updateFullBookJob(jobId, {
      status: 'CHECKING_ASSETS',
      progress: 5,
      chapterStatuses,
    });

    const resolvedChapters: Array<{
      chapter: FullBookChapterInput;
      contentHash: string;
      videoAssetId?: string;
      durationSeconds?: number;
      reused: boolean;
    }> = [];

    let reusedChapters = 0;

    // 1. Check Neon + persistent object storage for EVERY chapter first
    for (let i = 0; i < chapters.length; i++) {
      const ch = chapters[i];
      const contentHash = computeChapterContentHash({
        bookId: req.bookId,
        chapterId: ch.id,
        chapterTitle: ch.title,
        chapterContent: ch.content,
      });

      let found = await findLatestVerifiedChapterVideo({
        bookId: req.bookId,
        chapterId: ch.id,
        expectedContentHash: contentHash,
        configVersion,
      });

      if (!found.hit && allowShared) {
        const chTextHash = computeNormalizedChapterTextHash(ch.content);
        const shared = await findReusableChapterAssetByTextHash({
          assetType: 'CHAPTER_VIDEO',
          chapterTextHash: chTextHash,
          configVersion,
          requestingUserId: req.requestingUserId,
          allowCrossUserShared: true,
        });
        if (shared.hit) {
          found = shared;
        }
      }

      if (found.hit && hasRoboticFallbackAudio(found.asset)) {
        await markAssetStatus(found.asset.id, 'INVALID');
        found = { hit: false, missingDetected: false };
      }

      if (found.hit) {
        reusedChapters += 1;
        chapterStatuses[i] = {
          chapterId: ch.id,
          chapterOrder: ch.number,
          chapterTitle: ch.title,
          status: 'REUSED',
          videoAssetId: found.asset.id,
          contentHash,
          durationSeconds: Number(found.asset.durationSeconds || 0),
        };
        resolvedChapters.push({
          chapter: ch,
          contentHash,
          videoAssetId: found.asset.id,
          durationSeconds: Number(found.asset.durationSeconds || 0),
          reused: true,
        });
      } else {
        chapterStatuses[i] = {
          chapterId: ch.id,
          chapterOrder: ch.number,
          chapterTitle: ch.title,
          status: 'PENDING',
          contentHash,
        };
        resolvedChapters.push({
          chapter: ch,
          contentHash,
          reused: false,
        });
      }
    }

    // 2. If ALL chapters already exist and match, check whether the exact full-book MP4 is ALREADY saved!
    if (reusedChapters === chapters.length && !req.forceReassemble) {
      const expectedManifestHash = computeFullBookManifestHash(
        resolvedChapters.map((r) => ({
          chapterId: r.chapter.id,
          chapterOrder: r.chapter.number,
          videoAssetId: r.videoAssetId!,
          contentHash: r.contentHash,
        })),
        configVersion,
      );

      const existingFullBook = await findVerifiedFullBookVideo({
        bookId: req.bookId,
        expectedManifestHash,
        configVersion,
      });

      if (existingFullBook.hit) {
        const fbAsset = existingFullBook.asset;
        const orderedManifest = resolvedChapters.map((r) => ({
          chapterOrder: r.chapter.number,
          chapterId: r.chapter.id,
          chapterTitle: r.chapter.title,
          videoAssetId: r.videoAssetId!,
          contentHash: r.contentHash,
          durationSeconds: r.durationSeconds || 0,
        }));

        const probe: VideoProbeInfo = {
          durationSeconds: Number(fbAsset.durationSeconds || 0),
          width: Number(fbAsset.width || 720),
          height: Number(fbAsset.height || 1280),
          videoCodec: fbAsset.videoCodec || 'h264',
          audioCodec: fbAsset.audioCodec || 'aac',
          fileSizeBytes: Number(fbAsset.fileSizeBytes || 0),
          withinTargetWindow: true,
          targetRangeSeconds: [60, 90],
        };

        return updateFullBookJob(jobId, {
          manifestHash: expectedManifestHash,
          status: 'READY',
          progress: 100,
          reusedChapters,
          generatedChapters: 0,
          completedChapters: chapters.length,
          chapterStatuses,
          result: {
            videoAssetId: fbAsset.id,
            bookId: req.bookId,
            bookTitle,
            videoUrl: existingFullBook.playbackUrl,
            manifestHash: expectedManifestHash,
            configVersion,
            probe,
            assemblyMethod: 'cached-full-book',
            reusedFullBookVideo: true,
            totalChapters: chapters.length,
            reusedChapters,
            generatedChapters: 0,
            orderedChapterManifest: orderedManifest,
          },
        });
      }
    }

    // 3. Generate ONLY the missing chapters (never regenerating reused ones!)
    let generatedChapters = 0;
    let completedChapters = reusedChapters;

    updateFullBookJob(jobId, {
      status: 'GENERATING_CHAPTERS',
      progress: Math.max(10, Math.round((completedChapters / chapters.length) * 75)),
      reusedChapters,
      generatedChapters,
      completedChapters,
      chapterStatuses: [...chapterStatuses],
    });

    for (let i = 0; i < resolvedChapters.length; i++) {
      const entry = resolvedChapters[i];
      if (entry.reused && entry.videoAssetId) continue;

      if (
        typeof req.stopAfterGeneratedChapters === 'number' &&
        generatedChapters >= req.stopAfterGeneratedChapters
      ) {
        throw new Error(
          `Simulated interruption after generating ${generatedChapters} chapter(s) (reused=${reusedChapters}).`,
        );
      }

      chapterStatuses[i] = { ...chapterStatuses[i], status: 'GENERATING' };
      updateFullBookJob(jobId, {
        status: 'GENERATING_CHAPTERS',
        chapterStatuses: [...chapterStatuses],
      });

      const focusedContent = entry.chapter.content.split(/\s+/).slice(0, 1200).join(' ');
      const { job: chJob } = await enqueueChapterAnimationJob({
        bookId: req.bookId,
        chapterId: entry.chapter.id,
        chapterOrder: entry.chapter.number,
        bookTitle,
        chapterTitle: entry.chapter.title,
        chapterContent: focusedContent,
        voice: pickConsistentVideoVoice(bookTitle || req.bookId, req.voice),
        forceMock: req.forceMock,
        configVersionOverride: configVersion,
        accessPolicy,
        requestingUserId: req.requestingUserId,
        priority: 'normal',
      });

      const finished = await waitForChapterJob(chJob.jobId);
      if (finished.status !== 'completed' || !finished.result?.videoAssetId) {
        chapterStatuses[i] = {
          ...chapterStatuses[i],
          status: 'FAILED',
          error: finished.error || 'Chapter generation failed',
        };
        throw new Error(
          `Chapter ${entry.chapter.number} ("${entry.chapter.title}") failed: ${finished.error || 'unknown error'}`,
        );
      }

      entry.videoAssetId = finished.result.videoAssetId;
      entry.contentHash = finished.contentHash;
      entry.durationSeconds = finished.result.probe.durationSeconds;

      if (finished.result.reuse.chapterVideoReused) {
        reusedChapters += 1;
        chapterStatuses[i] = {
          ...chapterStatuses[i],
          status: 'REUSED',
          videoAssetId: entry.videoAssetId,
          contentHash: entry.contentHash,
          durationSeconds: entry.durationSeconds,
        };
      } else {
        generatedChapters += 1;
        chapterStatuses[i] = {
          ...chapterStatuses[i],
          status: 'GENERATED',
          videoAssetId: entry.videoAssetId,
          contentHash: entry.contentHash,
          durationSeconds: entry.durationSeconds,
        };
      }

      completedChapters += 1;
      updateFullBookJob(jobId, {
        reusedChapters,
        generatedChapters,
        completedChapters,
        progress: Math.min(80, Math.max(12, Math.round((completedChapters / chapters.length) * 80))),
        chapterStatuses: [...chapterStatuses],
      });
    }

    // 4. Verify ALL N chapters are READY and materialize them in STRICT book chapter order (1..N)
    const orderedResolved = [...resolvedChapters].sort(
      (a, b) => a.chapter.number - b.chapter.number,
    );

    const manifestHash = computeFullBookManifestHash(
      orderedResolved.map((r) => ({
        chapterId: r.chapter.id,
        chapterOrder: r.chapter.number,
        videoAssetId: r.videoAssetId!,
        contentHash: r.contentHash,
      })),
      configVersion,
    );

    updateFullBookJob(jobId, {
      manifestHash,
      status: 'ASSEMBLING_FULL_BOOK',
      progress: 84,
      reusedChapters,
      generatedChapters,
      completedChapters: chapters.length,
    });

    const orderedLocalPaths: string[] = [];
    const orderedChapterManifest: FullBookVideoResult['orderedChapterManifest'] = [];

    for (const r of orderedResolved) {
      const asset = await getAssetById(r.videoAssetId!);
      if (!asset || asset.status !== 'READY') {
        throw new Error(
          `Chapter ${r.chapter.number} video asset ${r.videoAssetId} is not READY for assembly.`,
        );
      }
      const localPath = path.join(
        workDir,
        `order_${String(r.chapter.number).padStart(3, '0')}_${sanitizeSegment(r.chapter.id)}.mp4`,
      );
      await materializeObjectToLocalFile(
        asset.storageKey,
        localPath,
        asset.storageProvider,
        asset.storageBucket,
      );
      orderedLocalPaths.push(localPath);
      orderedChapterManifest.push({
        chapterOrder: r.chapter.number,
        chapterId: r.chapter.id,
        chapterTitle: r.chapter.title,
        videoAssetId: asset.id,
        contentHash: r.contentHash,
        durationSeconds: Number(asset.durationSeconds || r.durationSeconds || 0),
      });
    }

    // 5. Concatenate all ordered chapter MP4s into one complete full-book MP4 via FFmpeg + FFprobe
    const fullBookLocalPath = path.join(workDir, 'full_book.mp4');
    const concatRes = await concatenateChapterVideos({
      orderedChapterVideoPaths: orderedLocalPaths,
      outputPath: fullBookLocalPath,
      workDir,
    });

    // 6. Upload full-book MP4 to persistent object storage, verify retrievability, register READY in Neon
    updateFullBookJob(jobId, {
      status: 'SAVING_FULL_BOOK',
      progress: 94,
    });

    const fullBookStorageKey = `full-books/${safeBookId}/${manifestHash.slice(0, 16)}.mp4`;
    const { asset: fullBookAsset, playbackUrl } = await persistAndRegisterAsset({
      bookId: req.bookId,
      chapterId: null,
      chapterOrder: null,
      assetType: 'FULL_BOOK_VIDEO',
      contentHash: manifestHash,
      configVersion,
      promptVersion: PIPELINE_PROMPT_VERSION,
      modelName: `ffmpeg-${concatRes.method}`,
      storageKey: fullBookStorageKey,
      contentType: 'video/mp4',
      fileFormat: 'mp4',
      localFilePath: concatRes.outputPath,
      durationSeconds: concatRes.probe.durationSeconds,
      width: concatRes.probe.width,
      height: concatRes.probe.height,
      videoCodec: concatRes.probe.videoCodec,
      audioCodec: concatRes.probe.audioCodec,
      accessPolicy,
      dependencyHashes: {
        manifestHash,
        chapters: orderedChapterManifest.map((c) => ({
          chapterOrder: c.chapterOrder,
          chapterId: c.chapterId,
          videoAssetId: c.videoAssetId,
          contentHash: c.contentHash,
        })),
      },
      metadataJson: {
        bookTitle,
        totalChapters: orderedChapterManifest.length,
        assemblyMethod: concatRes.method,
        orderedChapterManifest,
      },
    });

    // Clean up temporary assembly working directory after permanent upload is verified!
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});

    const result: FullBookVideoResult = {
      videoAssetId: fullBookAsset.id,
      bookId: req.bookId,
      bookTitle,
      videoUrl: playbackUrl,
      manifestHash,
      configVersion,
      probe: concatRes.probe,
      assemblyMethod: concatRes.method,
      reusedFullBookVideo: false,
      totalChapters: orderedChapterManifest.length,
      reusedChapters,
      generatedChapters,
      orderedChapterManifest,
    };

    return updateFullBookJob(jobId, {
      manifestHash,
      status: 'READY',
      progress: 100,
      reusedChapters,
      generatedChapters,
      completedChapters: orderedChapterManifest.length,
      chapterStatuses,
      result,
    });
  } catch (err: any) {
    const message = err?.message || String(err);
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    const failed = updateFullBookJob(jobId, {
      status: 'FAILED',
      error: message,
      chapterStatuses,
    });
    activeFullBookJobByKey.delete(`${sanitizeSegment(req.bookId)}:${configVersion}`);
    return failed;
  }
}

export async function startOrResumeFullBookVideoJob(
  req: RequestFullBookVideoInput,
): Promise<{ job: FullBookVideoJobRecord; deduplicated: boolean }> {
  const configVersion = getCurrentConfigVersion(req.configVersionOverride);
  const { bookTitle, chapters, resolvedAccessPolicy } = await resolveOrderedBookChapters(req);
  const dedupeKey = `${sanitizeSegment(req.bookId)}:${configVersion}`;

  // 1. Check active in-memory job first to prevent duplicate concurrent full-book builds
  if (!req.forceReassemble) {
    const existingId = activeFullBookJobByKey.get(dedupeKey);
    if (existingId) {
      const existing = fullBookJobsById.get(existingId);
      if (existing && existing.status !== 'FAILED') {
        if (existing.status === 'READY') {
          // Re-verify that underlying chapters & full-book file still match
          const freshSaved = await getSavedFullBookVideo({
            bookId: req.bookId,
            chapters,
            configVersionOverride: configVersion,
            requestingUserId: req.requestingUserId,
            accessPolicy: resolvedAccessPolicy,
          });
          if (freshSaved && freshSaved.status === 'READY' && freshSaved.result?.reusedFullBookVideo) {
            return { job: freshSaved, deduplicated: true };
          }
          // Underlying chapter changed or file missing — fall through to rebuild cleanly!
          activeFullBookJobByKey.delete(dedupeKey);
        } else {
          return { job: existing, deduplicated: true };
        }
      }
    }

    // 2. Check Neon + persistent object storage for an up-to-date READY full-book video immediately!
    const saved = await getSavedFullBookVideo({
      bookId: req.bookId,
      chapters,
      configVersionOverride: configVersion,
      requestingUserId: req.requestingUserId,
      accessPolicy: resolvedAccessPolicy,
    });
    if (saved && saved.status === 'READY' && saved.result?.reusedFullBookVideo) {
      fullBookJobsById.set(saved.jobId, saved);
      return { job: saved, deduplicated: true };
    }
  }

  const jobId = `fb-${uuidv4().slice(0, 12)}`;
  const now = new Date().toISOString();
  const initial: FullBookVideoJobRecord = {
    jobId,
    bookId: req.bookId,
    bookTitle,
    manifestHash: 'pending',
    configVersion,
    status: 'PENDING',
    progress: 0,
    totalChapters: chapters.length,
    reusedChapters: 0,
    generatedChapters: 0,
    completedChapters: 0,
    chapterStatuses: chapters.map((ch) => ({
      chapterId: ch.id,
      chapterOrder: ch.number,
      chapterTitle: ch.title,
      status: 'PENDING',
    })),
    createdAt: now,
    updatedAt: now,
  };

  fullBookJobsById.set(jobId, initial);
  activeFullBookJobByKey.set(dedupeKey, jobId);

  void upsertFullBookJobDb({
    jobId,
    bookId: req.bookId,
    manifestHash: 'pending',
    configVersion,
    status: 'PENDING',
    progress: 0,
    totalChapters: chapters.length,
    reusedChapters: 0,
    generatedChapters: 0,
    completedChapters: 0,
    chapterStatuses: initial.chapterStatuses,
  });

  const completion = new Promise<FullBookVideoJobRecord>((resolve) => {
    setImmediate(async () => {
      const done = await runFullBookPipeline(
        jobId,
        req,
        bookTitle,
        chapters,
        configVersion,
        resolvedAccessPolicy,
      );
      resolve(done);
    });
  });
  fullBookCompletionPromises.set(jobId, completion);

  return { job: initial, deduplicated: false };
}

export async function waitForFullBookJob(jobId: string): Promise<FullBookVideoJobRecord> {
  const pending = fullBookCompletionPromises.get(jobId);
  if (pending) return pending;
  const existing = fullBookJobsById.get(jobId);
  if (existing && (existing.status === 'READY' || existing.status === 'FAILED')) {
    return existing;
  }
  throw new Error(`Full-book job ${jobId} is not running in memory.`);
}

export async function getFullBookVideoJob(jobId: string): Promise<FullBookVideoJobRecord | null> {
  const mem = fullBookJobsById.get(jobId);
  if (mem) return mem;

  const db = await getFullBookJobDb(jobId);
  if (!db) return null;

  return {
    jobId: db.jobId,
    bookId: db.bookId,
    bookTitle: String((db.resultJson as any)?.bookTitle || db.bookId),
    manifestHash: db.manifestHash,
    configVersion: db.configVersion,
    status: db.status,
    progress: db.progress,
    totalChapters: db.totalChapters,
    reusedChapters: db.reusedChapters,
    generatedChapters: db.generatedChapters,
    completedChapters: db.completedChapters,
    chapterStatuses: db.chapterStatuses,
    error: db.error || undefined,
    result: (db.resultJson as unknown as FullBookVideoResult) || undefined,
    createdAt: db.createdAt,
    updatedAt: db.updatedAt,
  };
}

export async function getLatestFullBookJobForBook(
  bookId: string,
): Promise<FullBookVideoJobRecord | null> {
  for (const job of fullBookJobsById.values()) {
    if (job.bookId === bookId) return job;
  }
  const db = await findLatestFullBookJobDb(bookId);
  if (!db) return null;
  return getFullBookVideoJob(db.jobId);
}
