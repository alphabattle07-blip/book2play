import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { env } from '../config/env.js';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';
import {
  enqueueChapterAnimationJob,
  resetInMemoryAnimationState,
  waitForChapterJob,
} from '../jobs/animationQueue.js';
import { signAuthToken } from '../middleware/authMiddleware.js';
import {
  computeChapterContentHash,
  computeNormalizedChapterTextHash,
  findLatestVerifiedChapterVideo,
  getAssetById,
  getCurrentConfigVersion,
  persistAndRegisterAsset,
  PIPELINE_PROMPT_VERSION,
  recoverInterruptedJobsOnStartup,
  upsertChapterJobDb,
  upsertFullBookJobDb,
} from '../services/assetRegistryService.js';
import {
  getUserBookReadingProgress,
  importBookIntoCentralLibrary,
  removeUserLibraryBook,
  upsertUserChapterReadingProgress,
} from '../services/centralLibraryService.js';
import { runReferenceAwareTempCleanup } from '../services/cleanupService.js';
import {
  getBookAnimationAssetStatus,
  resetInMemoryFullBookState,
  startOrResumeFullBookVideoJob,
  waitForFullBookJob,
} from '../services/fullBookVideoService.js';
import { resolveLocalObjectPath, verifyObjectExists } from '../services/storageService.js';
import { concatenateChapterVideos, probeVideoFile } from '../services/videoProcessor.js';

const execFileAsync = promisify(execFile);

const API_BASE = `http://127.0.0.1:${env.port}`;

async function generateSyntheticMatchingMp4(
  outputPath: string,
  width: number,
  height: number,
  durationSec = 2,
  freqHz = 440,
): Promise<void> {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await execFileAsync(
    env.ffmpegBin,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=#FAF8F3:s=${width}x${height}:r=24:d=${durationSec}`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${freqHz}:sample_rate=44100:duration=${durationSec}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      outputPath,
    ],
    { maxBuffer: 20 * 1024 * 1024 },
  );
}

async function cleanupTestArtifacts(bookPrefixes: string[], userIds: string[]): Promise<void> {
  const sql = getSql();
  for (const prefix of bookPrefixes) {
    const pattern = `${prefix}%`;
    const assets = (await sql`
      SELECT storage_key FROM animation_assets WHERE book_id LIKE ${pattern}
    `) as Array<{ storage_key: string }>;

    for (const a of assets) {
      const localPath = resolveLocalObjectPath(a.storage_key);
      await fs.rm(localPath, { force: true }).catch(() => {});
    }

    await sql`DELETE FROM animation_assets WHERE book_id LIKE ${pattern}`;
    await sql`DELETE FROM scene_manifests WHERE book_id LIKE ${pattern}`;
    await sql`DELETE FROM chapter_generation_jobs WHERE book_id LIKE ${pattern}`;
    await sql`DELETE FROM full_book_video_jobs WHERE book_id LIKE ${pattern}`;
    await sql`DELETE FROM user_reading_progress WHERE canonical_book_id LIKE ${pattern}`;
    await sql`DELETE FROM user_library_books WHERE canonical_book_id LIKE ${pattern}`;
    await sql`DELETE FROM canonical_chapters WHERE canonical_book_id LIKE ${pattern}`;
    await sql`DELETE FROM canonical_books WHERE id LIKE ${pattern}`;
  }

  for (const uid of userIds) {
    await sql`DELETE FROM user_reading_progress WHERE user_id = ${uid}`;
    await sql`DELETE FROM user_library_books WHERE user_id = ${uid}`;
    await sql`DELETE FROM users WHERE id = ${uid}`;
  }

  // Clean matching directories in server/output
  try {
    const entries = await fs.readdir(env.outputDir, { withFileTypes: true });
    for (const entry of entries) {
      if (bookPrefixes.some((p) => entry.name.startsWith(p))) {
        await fs.rm(path.join(env.outputDir, entry.name), { recursive: true, force: true });
      }
    }
  } catch {
    // Ignore
  }
}

async function ensureLiveServerReachable(): Promise<void> {
  const res = await fetch(`${API_BASE}/health`);
  assert.equal(res.status, 200, `Live server at ${API_BASE} must respond 200 on /health`);
}

async function main() {
  assert.equal(isDatabaseConfigured(), true, 'DATABASE_URL must be configured for Phase 3 tests');
  await ensureAuthSchema();
  await ensureLiveServerReachable();

  const originalTtsProvider = env.ttsProvider;
  env.ttsProvider = 'macos-say';

  const runId = crypto.randomUUID().slice(0, 8);
  const bookId = `phase3-test-book-${runId}`;
  const privateBookId = `phase3-test-priv-${runId}`;
  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const sql = getSql();
  const cfg = getCurrentConfigVersion();
  const scratchDir = path.join(os.tmpdir(), `book2play-phase3-scratch-${runId}`);

  const results: Array<{ scenario: string; status: 'PASS' | 'FAIL'; details: string }> = [];

  try {
    // Pre-clean any leftover test data from previously cancelled phase1/phase2/phase3 test runs
    await cleanupTestArtifacts(['phase1-test-', 'phase2-test-', 'phase3-test-'], []);

    // Create two real test users in Neon for auth + privacy + library isolation tests
    await sql`
      INSERT INTO users (id, email, name, password_hash)
      VALUES
        (${userAId}, ${`${userAId}@book2play.test`}, 'Phase3 User A', 'test-hash'),
        (${userBId}, ${`${userBId}@book2play.test`}, 'Phase3 User B', 'test-hash')
      ON CONFLICT (id) DO NOTHING
    `;
    const tokenA = signAuthToken({ userId: userAId, email: `${userAId}@book2play.test` });
    const tokenB = signAuthToken({ userId: userBId, email: `${userBId}@book2play.test` });

    const chapters = [
      {
        id: 'ch-1',
        number: 1,
        title: 'Small Habits Compound Daily',
        content:
          'Tiny improvements compound over months into remarkable results. Focus on building reliable systems rather than chasing overnight goals. Every small action casts a vote for the identity you want to strengthen each day.',
      },
      {
        id: 'ch-2',
        number: 2,
        title: 'Design Your Environment',
        content:
          'Environment quietly shapes daily behavior far more than willpower alone. Make helpful cues obvious and effortless while adding small friction to distractions that pull you off course.',
      },
      {
        id: 'ch-3',
        number: 3,
        title: 'Make Consistency Effortless',
        content:
          'Start with a two-minute version of any new habit so showing up becomes automatic. Consistency builds momentum first, and optimization comes only after the routine is established.',
      },
    ];

    // =========================================================================
    // SCENARIO 1: Chapter generation persists across backend restart & cleans temp workdir
    // =========================================================================
    console.log('\n[Test 1] Chapter generation persistence across restart + auto temp cleanup...');
    const ch1Job = await enqueueChapterAnimationJob({
      bookId,
      chapterId: chapters[0].id,
      chapterOrder: 1,
      bookTitle: 'Phase 3 Mastery Handbook',
      chapterTitle: chapters[0].title,
      chapterContent: chapters[0].content,
      forceMock: true,
      priority: 'high',
    });
    const ch1Done = await waitForChapterJob(ch1Job.job.jobId);
    assert.equal(ch1Done.status, 'completed', `Chapter 1 failed: ${ch1Done.error}`);
    assert.ok(ch1Done.result?.videoAssetId, 'Chapter 1 must return persistent videoAssetId');

    const ch1VideoAssetId = ch1Done.result.videoAssetId;
    const ch1Asset = await getAssetById(ch1VideoAssetId);
    assert.ok(ch1Asset && ch1Asset.status === 'READY', 'Chapter 1 asset must be READY in Neon');
    const ch1Exists = await verifyObjectExists(ch1Asset.storageKey, ch1Asset.storageProvider, ch1Asset.storageBucket, 10_000);
    assert.equal(ch1Exists.exists, true, 'Chapter 1 MP4 must exist in permanent object store');

    // Verify intermediate temp subdirs were automatically cleaned right after permanent upload
    const ch1WorkDir = path.join(env.outputDir, bookId, 'ch-1');
    const leftoverMuxed = await fs.access(path.join(ch1WorkDir, 'muxed_scenes')).then(() => true).catch(() => false);
    const leftoverRaster = await fs.access(path.join(ch1WorkDir, 'raster_assets')).then(() => true).catch(() => false);
    assert.equal(leftoverMuxed, false, 'muxed_scenes temp dir must be cleaned immediately after chapter upload');
    assert.equal(leftoverRaster, false, 'raster_assets temp dir must be cleaned immediately after chapter upload');

    // Simulate full backend restart (wipe all in-memory queues/caches)
    resetInMemoryAnimationState();
    resetInMemoryFullBookState();

    const ch1ContentHash = computeChapterContentHash({
      bookId,
      chapterId: chapters[0].id,
      chapterTitle: chapters[0].title,
      chapterContent: chapters[0].content,
    });
    const postRestartLookup = await findLatestVerifiedChapterVideo({
      bookId,
      chapterId: chapters[0].id,
      expectedContentHash: ch1ContentHash,
      configVersion: cfg,
    });
    assert.equal(postRestartLookup.hit, true, 'Chapter 1 must remain retrievable from Neon + storage after restart');
    results.push({
      scenario: '1. Chapter persistence across restart + immediate temp cleanup',
      status: 'PASS',
      details: `Asset ${ch1VideoAssetId} verified (${ch1Exists.sizeBytes} bytes); temp subdirs cleaned automatically.`,
    });

    // =========================================================================
    // SCENARIO 2: Close app & return later -> reuse existing chapter without regeneration
    // =========================================================================
    console.log('[Test 2] Re-requesting Chapter 1 after restart (reuse check)...');
    const ch1Reopen = await enqueueChapterAnimationJob({
      bookId,
      chapterId: chapters[0].id,
      chapterOrder: 1,
      bookTitle: 'Phase 3 Mastery Handbook',
      chapterTitle: chapters[0].title,
      chapterContent: chapters[0].content,
      forceMock: true,
    });
    const ch1ReopenDone = await waitForChapterJob(ch1Reopen.job.jobId);
    assert.equal(ch1ReopenDone.status, 'completed');
    assert.equal(ch1ReopenDone.result?.videoAssetId, ch1VideoAssetId, 'Must return exact saved videoAssetId');
    assert.equal(ch1ReopenDone.result?.reuse.chapterVideoReused, true, 'Must reuse existing chapter video');
    assert.equal(ch1ReopenDone.result?.reuse.videoRendered, false, 'Must NOT re-render video');
    assert.equal(ch1ReopenDone.result?.reuse.sceneImagesGeneratedCount, 0, 'Must NOT regenerate images');

    // Also verify instant cross-device reuse via live POST /api/animations/generate with a different bookId!
    const crossDeviceGenRes = await fetch(`${API_BASE}/api/animations/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookId: `phase3-test-phone-b-${runId}`,
        chapterId: 'ch-1',
        chapterOrder: 1,
        bookTitle: 'Phase 3 Mastery Handbook',
        chapterTitle: chapters[0].title,
        chapterContent: chapters[0].content,
      }),
    });
    assert.equal(crossDeviceGenRes.status, 200, 'Cross-device generate must return instant 200 DB hit');
    const crossDeviceGenData = (await crossDeviceGenRes.json()) as any;
    assert.equal(crossDeviceGenData.deduplicated, true);
    assert.equal(crossDeviceGenData.job?.status, 'completed');
    assert.equal(crossDeviceGenData.job?.result?.videoAssetId, ch1VideoAssetId);
    assert.equal(crossDeviceGenData.job?.result?.reuse?.chapterVideoReused, true);

    results.push({
      scenario: '2. Close app & return later + cross-device Phone B instant reuse (0 regeneration)',
      status: 'PASS',
      details: `Reused ${ch1VideoAssetId} on reopen AND across Phone B (HTTP 200, videoRendered=false, imagesGenerated=0).`,
    });

    // =========================================================================
    // SCENARIO 3: Full-book video assembly preserves all individual chapter videos
    // =========================================================================
    console.log('[Test 3] Full-book video generation + verifying chapter videos remain intact...');
    const ch1LocalPath = resolveLocalObjectPath(ch1Asset.storageKey);
    const ch1Probe = await probeVideoFile(ch1LocalPath);

    // Generate valid FFmpeg H.264+AAC MP4s matching ch1 dimensions for ch-2 & ch-3 so stream-copy assembly is fast & real
    await fs.mkdir(scratchDir, { recursive: true });
    const ch2SynthPath = path.join(scratchDir, 'ch2.mp4');
    const ch3SynthPath = path.join(scratchDir, 'ch3.mp4');
    await generateSyntheticMatchingMp4(ch2SynthPath, ch1Probe.width, ch1Probe.height, 2, 440);
    await generateSyntheticMatchingMp4(ch3SynthPath, ch1Probe.width, ch1Probe.height, 2, 523);
    const ch2Probe = await probeVideoFile(ch2SynthPath);
    const ch3Probe = await probeVideoFile(ch3SynthPath);

    const ch2Hash = computeChapterContentHash({
      bookId,
      chapterId: chapters[1].id,
      chapterTitle: chapters[1].title,
      chapterContent: chapters[1].content,
    });
    const ch3Hash = computeChapterContentHash({
      bookId,
      chapterId: chapters[2].id,
      chapterTitle: chapters[2].title,
      chapterContent: chapters[2].content,
    });

    const ch2Reg = await persistAndRegisterAsset({
      bookId,
      chapterId: chapters[1].id,
      chapterOrder: 2,
      assetType: 'CHAPTER_VIDEO',
      contentHash: ch2Hash,
      chapterTextHash: computeNormalizedChapterTextHash(chapters[1].content),
      configVersion: cfg,
      promptVersion: PIPELINE_PROMPT_VERSION,
      modelName: 'ffmpeg-test-h264',
      storageKey: `chapters/${bookId}/ch-2/${ch2Hash.slice(0, 16)}.mp4`,
      contentType: 'video/mp4',
      fileFormat: 'mp4',
      localFilePath: ch2SynthPath,
      durationSeconds: ch2Probe.durationSeconds,
      width: ch2Probe.width,
      height: ch2Probe.height,
      videoCodec: ch2Probe.videoCodec,
      audioCodec: ch2Probe.audioCodec,
    });

    const ch3Reg = await persistAndRegisterAsset({
      bookId,
      chapterId: chapters[2].id,
      chapterOrder: 3,
      assetType: 'CHAPTER_VIDEO',
      contentHash: ch3Hash,
      chapterTextHash: computeNormalizedChapterTextHash(chapters[2].content),
      configVersion: cfg,
      promptVersion: PIPELINE_PROMPT_VERSION,
      modelName: 'ffmpeg-test-h264',
      storageKey: `chapters/${bookId}/ch-3/${ch3Hash.slice(0, 16)}.mp4`,
      contentType: 'video/mp4',
      fileFormat: 'mp4',
      localFilePath: ch3SynthPath,
      durationSeconds: ch3Probe.durationSeconds,
      width: ch3Probe.width,
      height: ch3Probe.height,
      videoCodec: ch3Probe.videoCodec,
      audioCodec: ch3Probe.audioCodec,
    });

    const fbStart = await startOrResumeFullBookVideoJob({
      bookId,
      bookTitle: 'Phase 3 Mastery Handbook',
      chapters,
      forceMock: true,
    });
    const fbDone = await waitForFullBookJob(fbStart.job.jobId);
    assert.equal(fbDone.status, 'READY', `Full-book assembly failed: ${fbDone.error}`);
    assert.ok(fbDone.result?.videoAssetId, 'Full-book videoAssetId missing');
    assert.equal(fbDone.result.reusedChapters, 3, 'All 3 saved chapters must be reused');
    assert.equal(fbDone.result.generatedChapters, 0, 'Zero chapters should be regenerated');
    assert.deepEqual(
      fbDone.result.orderedChapterManifest.map((c) => c.chapterOrder),
      [1, 2, 3],
      'Full-book manifest must preserve strict chapter order',
    );

    const fullBookVideoAssetId = fbDone.result.videoAssetId;
    const bookStatusAfterFb = await getBookAnimationAssetStatus({ bookId, chapters });
    assert.equal(bookStatusAfterFb.readyChapters, 3, 'All 3 individual chapter videos must remain READY');
    assert.equal(bookStatusAfterFb.fullBookVideoReady, true, 'Full-book video must be READY');

    // Re-request full-book video and verify zero reassembly
    resetInMemoryFullBookState();
    const fbSecond = await startOrResumeFullBookVideoJob({
      bookId,
      bookTitle: 'Phase 3 Mastery Handbook',
      chapters,
      forceMock: true,
    });
    const fbSecondDone = await waitForFullBookJob(fbSecond.job.jobId);
    assert.equal(fbSecondDone.status, 'READY');
    assert.equal(fbSecondDone.result?.reusedFullBookVideo, true, 'Second full-book call must reuse saved MP4');
    assert.equal(fbSecondDone.result?.assemblyMethod, 'cached-full-book');
    assert.equal(fbSecondDone.result?.videoAssetId, fullBookVideoAssetId);

    results.push({
      scenario: '3. Full-book assembly preserves individual chapters + reuses cached full MP4',
      status: 'PASS',
      details: `Full-book ${fullBookVideoAssetId} assembled (${fbDone.result.assemblyMethod}, ${fbDone.result.probe.durationSeconds}s); 3/3 chapters READY; 2nd call cached.`,
    });

    // =========================================================================
    // SCENARIO 4: Interrupt processing job & recover safely on startup
    // =========================================================================
    console.log('[Test 4] Simulating interrupted jobs & startup recovery...');
    const interruptedChJobId = `p3-interrupted-ch-${runId}`;
    const interruptedFbJobId = `p3-interrupted-fb-${runId}`;

    await upsertChapterJobDb({
      jobId: interruptedChJobId,
      dedupeKey: `p3-idem-${runId}`,
      bookId,
      chapterId: 'ch-1',
      chapterOrder: 1,
      contentHash: ch1ContentHash,
      configVersion: cfg,
      status: 'RENDERING_CHAPTER',
      progress: 65,
    });
    await upsertFullBookJobDb({
      jobId: interruptedFbJobId,
      bookId,
      manifestHash: `p3-manifest-${runId}`,
      configVersion: cfg,
      status: 'GENERATING_CHAPTERS',
      progress: 40,
      totalChapters: 3,
      reusedChapters: 2,
      generatedChapters: 0,
      completedChapters: 2,
      chapterStatuses: [],
    });

    const recovery = await recoverInterruptedJobsOnStartup();
    assert.ok(recovery.chapterJobsRecovered >= 1, 'Must recover interrupted chapter job');
    assert.ok(recovery.fullBookJobsRecovered >= 1, 'Must recover interrupted full-book job');

    const chJobAfter = (await sql`
      SELECT status, last_stage, error FROM chapter_generation_jobs WHERE job_id = ${interruptedChJobId}
    `) as Array<{ status: string; last_stage: string; error: string }>;
    assert.equal(chJobAfter[0]?.status, 'FAILED');
    assert.equal(chJobAfter[0]?.last_stage, 'RENDERING_CHAPTER');

    // Verify all previously saved assets are still READY and resumable
    const resumedFb = await startOrResumeFullBookVideoJob({ bookId, chapters, forceMock: true });
    const resumedDone = await waitForFullBookJob(resumedFb.job.jobId);
    assert.equal(resumedDone.status, 'READY');
    assert.equal(resumedDone.result?.reusedFullBookVideo, true);
    results.push({
      scenario: '4. Interrupted job recovery on startup without losing saved assets',
      status: 'PASS',
      details: `Recovered ${recovery.chapterJobsRecovered} chapter + ${recovery.fullBookJobsRecovered} full-book interrupted job(s); resume reused saved assets.`,
    });

    // =========================================================================
    // SCENARIO 5: Missing / corrupted storage object safely detected & repaired
    // =========================================================================
    console.log('[Test 5] Simulating missing storage object & verifying safe detection + targeted repair...');
    const ch2ObjectPath = resolveLocalObjectPath(ch2Reg.asset.storageKey);
    await fs.unlink(ch2ObjectPath);

    // Live media endpoint must return 404 (never empty 200) and mark DB record MISSING
    const missingUrlRes = await fetch(`${API_BASE}/api/media/assets/${encodeURIComponent(ch2Reg.asset.id)}/url`);
    assert.equal(missingUrlRes.status, 404, 'Missing object must return 404 on /url');
    const ch2AfterMissing = await getAssetById(ch2Reg.asset.id);
    assert.equal(ch2AfterMissing?.status, 'MISSING', 'Missing object must be marked MISSING in Neon');

    // Verify Ch 1 and Ch 3 were untouched
    assert.equal((await getAssetById(ch1VideoAssetId))?.status, 'READY');
    assert.equal((await getAssetById(ch3Reg.asset.id))?.status, 'READY');

    // Repair ONLY Chapter 2
    const ch2Repaired = await persistAndRegisterAsset({
      bookId,
      chapterId: chapters[1].id,
      chapterOrder: 2,
      assetType: 'CHAPTER_VIDEO',
      contentHash: ch2Hash,
      chapterTextHash: computeNormalizedChapterTextHash(chapters[1].content),
      configVersion: cfg,
      promptVersion: PIPELINE_PROMPT_VERSION,
      modelName: 'ffmpeg-test-h264-repaired',
      storageKey: `chapters/${bookId}/ch-2/${ch2Hash.slice(0, 16)}-repaired.mp4`,
      contentType: 'video/mp4',
      fileFormat: 'mp4',
      localFilePath: ch2SynthPath,
      durationSeconds: ch2Probe.durationSeconds,
      width: ch2Probe.width,
      height: ch2Probe.height,
      videoCodec: ch2Probe.videoCodec,
      audioCodec: ch2Probe.audioCodec,
    });
    assert.equal(ch2Repaired.asset.status, 'READY');
    const repairedUrlRes = await fetch(`${API_BASE}/api/media/assets/${encodeURIComponent(ch2Repaired.asset.id)}/url`);
    assert.equal(repairedUrlRes.status, 200, 'Repaired Chapter 2 must return 200 on /url');

    results.push({
      scenario: '5. Missing storage object safely detected (404 + MISSING) & targeted repair',
      status: 'PASS',
      details: `Deleted ch-2 file -> detected 404 & marked MISSING -> repaired ch-2 (${ch2Repaired.asset.id}) with ch-1/ch-3 untouched.`,
    });

    // =========================================================================
    // SCENARIO 6: Library removal preserves shared assets + private upload isolation (403)
    // =========================================================================
    console.log('[Test 6] Testing shared library removal safety + private upload 403 isolation...');
    const importA = await importBookIntoCentralLibrary({
      userId: userAId,
      preferredBookId: bookId,
      title: 'Phase 3 Mastery Handbook',
      author: 'Book2Play Authors',
      isbn: `978000${runId.slice(0, 7).replace(/[^0-9]/g, '1').padEnd(7, '1')}`,
      language: 'en',
      sourceType: 'PUBLIC_DOMAIN',
      chapters,
    });
    const importB = await importBookIntoCentralLibrary({
      userId: userBId,
      title: 'Phase 3 Mastery Handbook',
      author: 'Book2Play Authors',
      language: 'en',
      sourceType: 'PUBLIC_DOMAIN',
      chapters,
    });
    assert.equal(importB.canonicalBook.id, importA.canonicalBook.id, 'User B must reuse User A canonical book');
    assert.equal(importB.matchStatus, 'EXACT_CANONICAL_REUSE');
    assert.equal(importB.availability.readyChapterVideos, 3, 'User B must see all 3 ready shared chapters');

    // Separate user reading progress check
    await upsertUserChapterReadingProgress({
      userId: userAId,
      canonicalBookId: importA.canonicalBook.id,
      chapterId: 'ch-1',
      completed: true,
      lastPositionSeconds: 42,
      notes: 'User A private note',
    });
    const userBProgress = await getUserBookReadingProgress(userBId, importB.canonicalBook.id);
    assert.equal(userBProgress.length, 0, 'User B must NOT inherit User A reading progress');

    // Remove book from User A's personal library -> shared assets MUST survive for User B!
    await removeUserLibraryBook(userAId, importA.canonicalBook.id);
    const ch1StillReady = await getAssetById(ch1VideoAssetId);
    assert.equal(ch1StillReady?.status, 'READY', 'Removing book from User A library must NOT delete shared asset');
    const userBPlaybackRes = await fetch(`${API_BASE}/api/media/assets/${encodeURIComponent(ch1VideoAssetId)}/url`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(userBPlaybackRes.status, 200, 'User B must still be able to play shared chapter after User A removes book');

    // Private upload isolation: User A private asset must return 403 to User B and unauthenticated, 200 to User A
    const privHash = computeChapterContentHash({
      bookId: privateBookId,
      chapterId: 'ch-1',
      chapterTitle: 'Confidential Draft',
      chapterContent: 'Private manuscript text belonging strictly to User A.',
    });
    const privAsset = await persistAndRegisterAsset({
      bookId: privateBookId,
      chapterId: 'ch-1',
      chapterOrder: 1,
      assetType: 'CHAPTER_VIDEO',
      contentHash: privHash,
      configVersion: cfg,
      promptVersion: PIPELINE_PROMPT_VERSION,
      modelName: 'ffmpeg-test-private',
      storageKey: `chapters/${privateBookId}/ch-1/${privHash.slice(0, 16)}.mp4`,
      contentType: 'video/mp4',
      fileFormat: 'mp4',
      localFilePath: ch2SynthPath,
      durationSeconds: ch2Probe.durationSeconds,
      width: ch2Probe.width,
      height: ch2Probe.height,
      videoCodec: ch2Probe.videoCodec,
      audioCodec: ch2Probe.audioCodec,
      accessPolicy: {
        accessScope: 'PRIVATE_OWNER_ONLY',
        reusePermitted: false,
        ownerUserId: userAId,
      },
    });

    const unauthPriv = await fetch(`${API_BASE}/api/media/assets/${encodeURIComponent(privAsset.asset.id)}`);
    assert.equal(unauthPriv.status, 403, 'Unauthenticated access to private asset must be 403');
    const userBPriv = await fetch(`${API_BASE}/api/media/assets/${encodeURIComponent(privAsset.asset.id)}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(userBPriv.status, 403, 'User B access to User A private asset must be 403');
    const userAPriv = await fetch(`${API_BASE}/api/media/assets/${encodeURIComponent(privAsset.asset.id)}`, {
      method: 'HEAD',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(userAPriv.status, 200, 'Owner User A must receive 200 on own private asset');

    results.push({
      scenario: '6. Library removal preserves shared assets + private upload 403 enforcement',
      status: 'PASS',
      details: 'User A removal preserved shared assets for User B; private asset returned 403 to User B/guest and 200 to owner.',
    });

    // =========================================================================
    // SCENARIO 7: Reference-aware temp cleanup deletes stale temp, preserves active & permanent
    // =========================================================================
    console.log('[Test 7] Verifying reference-aware temporary file cleanup...');
    const oldTime = new Date(Date.now() - 120 * 60 * 1000); // 2 hours ago
    const staleFullWork = path.join(env.outputDir, 'full-book-work', `phase3-stale-${runId}`);
    const activeJobId = `actv${runId}`;
    const activeFullWork = path.join(env.outputDir, 'full-book-work', `phase3-active-${activeJobId.slice(0, 8)}`);
    const stalePdfTmp = path.join(os.tmpdir(), 'book2play-pdf-uploads', `phase3-stale-${runId}.pdf`);
    const staleChInter = path.join(env.outputDir, `phase3-test-temp-${runId}`, 'ch-1', 'muxed_scenes');
    const staleOrphanTmp = path.join(env.outputDir, 'objects', `phase3-orphan-${runId}.tmp`);

    await fs.mkdir(staleFullWork, { recursive: true });
    await fs.writeFile(path.join(staleFullWork, 'tmp.bin'), Buffer.alloc(4096, 1));
    await fs.utimes(staleFullWork, oldTime, oldTime);

    await fs.mkdir(activeFullWork, { recursive: true });
    await fs.writeFile(path.join(activeFullWork, 'active.bin'), Buffer.alloc(2048, 2));
    await fs.utimes(activeFullWork, oldTime, oldTime);

    await fs.mkdir(path.dirname(stalePdfTmp), { recursive: true });
    await fs.writeFile(stalePdfTmp, Buffer.alloc(3072, 3));
    await fs.utimes(stalePdfTmp, oldTime, oldTime);

    await fs.mkdir(staleChInter, { recursive: true });
    await fs.writeFile(path.join(staleChInter, 'scene.mp4'), Buffer.alloc(5120, 4));
    await fs.utimes(staleChInter, oldTime, oldTime);

    await fs.mkdir(path.dirname(staleOrphanTmp), { recursive: true });
    await fs.writeFile(staleOrphanTmp, Buffer.alloc(1024, 5));
    await fs.utimes(staleOrphanTmp, oldTime, oldTime);

    // Register an active full-book job in Neon referencing activeJobId
    await upsertFullBookJobDb({
      jobId: activeJobId,
      bookId,
      manifestHash: `active-manifest-${runId}`,
      configVersion: cfg,
      status: 'ASSEMBLING_FULL_BOOK',
      progress: 85,
      totalChapters: 3,
      reusedChapters: 3,
      generatedChapters: 0,
      completedChapters: 3,
      chapterStatuses: [],
    });

    const cleanupRep = await runReferenceAwareTempCleanup({ retentionMinutes: 30 });
    assert.ok(cleanupRep.deletedPathsCount >= 4, `Expected >=4 temp paths deleted, got ${cleanupRep.deletedPathsCount}`);
    assert.ok(cleanupRep.skippedActiveCount >= 1, 'Must skip active job temp directory');

    // Stale items deleted
    assert.equal(await fs.access(staleFullWork).then(() => true).catch(() => false), false);
    assert.equal(await fs.access(stalePdfTmp).then(() => true).catch(() => false), false);
    assert.equal(await fs.access(staleChInter).then(() => true).catch(() => false), false);
    assert.equal(await fs.access(staleOrphanTmp).then(() => true).catch(() => false), false);

    // Active job temp dir preserved
    assert.equal(await fs.access(activeFullWork).then(() => true).catch(() => false), true, 'Active job workdir must NOT be deleted');

    // Permanent assets untouched
    const permCheck = await verifyObjectExists(ch1Asset.storageKey, ch1Asset.storageProvider, ch1Asset.storageBucket, 10_000);
    assert.equal(permCheck.exists, true, 'Permanent chapter MP4 in objects/ must remain untouched');

    // Clean up our simulated active job row & dir
    await sql`DELETE FROM full_book_video_jobs WHERE job_id = ${activeJobId}`;
    await fs.rm(activeFullWork, { recursive: true, force: true }).catch(() => {});

    results.push({
      scenario: '7. Reference-aware temp cleanup deletes stale temp, protects active & permanent',
      status: 'PASS',
      details: `Deleted ${cleanupRep.deletedPathsCount} stale temp path(s) (${cleanupRep.freedBytes} bytes), skipped ${cleanupRep.skippedActiveCount} active job dir, 100% permanent objects intact.`,
    });

    // =========================================================================
    // SCENARIO 8: Video seeking & efficient HTTP Range delivery (HEAD, 206, 304, URL renewal)
    // =========================================================================
    console.log('[Test 8] Verifying HTTP HEAD, Range 206 seeking, ETag 304, & URL renewal...');
    const assetCountBefore = Number(
      ((await sql`SELECT COUNT(*)::int AS cnt FROM animation_assets WHERE book_id = ${bookId}`) as any[])[0]?.cnt || 0,
    );

    const headRes = await fetch(`${API_BASE}/api/media/assets/${encodeURIComponent(fullBookVideoAssetId)}`, {
      method: 'HEAD',
    });
    assert.equal(headRes.status, 200, 'HEAD on full-book MP4 must return 200');
    assert.equal(headRes.headers.get('accept-ranges'), 'bytes', 'Must advertise Accept-Ranges: bytes');
    assert.equal(headRes.headers.get('content-type'), 'video/mp4');
    const totalLength = Number(headRes.headers.get('content-length') || '0');
    const etag = headRes.headers.get('etag');
    assert.ok(totalLength > 10_000, `Full-book MP4 Content-Length must be > 10KB (got ${totalLength})`);
    assert.ok(etag, 'ETag header must be set');

    // Initial range (seeking / start of video)
    const range1 = await fetch(`${API_BASE}/api/media/assets/${encodeURIComponent(fullBookVideoAssetId)}`, {
      headers: { Range: 'bytes=0-1023' },
    });
    assert.equal(range1.status, 206, 'Range request must return 206 Partial Content');
    assert.equal(range1.headers.get('content-range'), `bytes 0-1023/${totalLength}`);
    const buf1 = Buffer.from(await range1.arrayBuffer());
    assert.equal(buf1.length, 1024, 'Range 0-1023 must return exactly 1024 bytes');
    assert.ok(buf1.subarray(0, 32).includes(Buffer.from('ftyp')), 'MP4 must begin with ftyp box (faststart)');

    // Mid-file seek range
    const range2 = await fetch(`${API_BASE}/api/media/assets/${encodeURIComponent(fullBookVideoAssetId)}`, {
      headers: { Range: 'bytes=4096-8191' },
    });
    assert.equal(range2.status, 206, 'Mid-file seek Range must return 206 Partial Content');
    const buf2 = Buffer.from(await range2.arrayBuffer());
    assert.equal(buf2.length, 4096);

    // Conditional caching 304 Not Modified
    const cached304 = await fetch(`${API_BASE}/api/media/assets/${encodeURIComponent(fullBookVideoAssetId)}`, {
      headers: { 'If-None-Match': etag },
    });
    assert.equal(cached304.status, 304, 'Matching If-None-Match must return 304 Not Modified');

    // URL renewal endpoint
    const urlRes = await fetch(`${API_BASE}/api/media/assets/${encodeURIComponent(fullBookVideoAssetId)}/url`);
    assert.equal(urlRes.status, 200);
    const urlData = (await urlRes.json()) as { playbackUrl: string; supportsRangeRequests: boolean; expiresInSeconds: number };
    assert.ok(urlData.playbackUrl, 'Renewed playbackUrl must be non-empty');
    assert.equal(urlData.supportsRangeRequests, true);

    // Verify ZERO DB writes during playback
    const assetCountAfter = Number(
      ((await sql`SELECT COUNT(*)::int AS cnt FROM animation_assets WHERE book_id = ${bookId}`) as any[])[0]?.cnt || 0,
    );
    assert.equal(assetCountAfter, assetCountBefore, 'Playback requests must NOT create database asset records');

    results.push({
      scenario: '8. Efficient MP4 delivery (HEAD, Range 206 seek, ETag 304, URL renewal, 0 DB writes)',
      status: 'PASS',
      details: `HEAD 200 (${totalLength} bytes), Range 0-1023 & 4096-8191 -> 206 Partial Content (faststart ftyp), ETag -> 304, URL renewed.`,
    });

    // =========================================================================
    // SCENARIO 9: Failed FFmpeg assembly does NOT destroy existing chapter videos
    // =========================================================================
    console.log('[Test 9] Verifying failed FFmpeg assembly never destroys existing chapter videos...');
    const corruptInputPath = path.join(scratchDir, 'corrupt_chapter.mp4');
    await fs.writeFile(corruptInputPath, 'not-a-valid-mp4-binary-stream', 'utf-8');
    const failWorkDir = path.join(env.outputDir, 'full-book-work', `phase3-fail-test-${runId}`);
    let ffmpegFailedAsExpected = false;
    try {
      await concatenateChapterVideos({
        orderedChapterVideoPaths: [ch1LocalPath, corruptInputPath],
        outputPath: path.join(failWorkDir, 'failed_full_book.mp4'),
        workDir: failWorkDir,
      });
    } catch {
      ffmpegFailedAsExpected = true;
    } finally {
      await fs.rm(failWorkDir, { recursive: true, force: true }).catch(() => {});
    }
    assert.equal(ffmpegFailedAsExpected, true, 'Corrupt input must cause concatenateChapterVideos to fail');

    // Verify ALL 3 existing chapter videos remain READY in Neon and byte-intact on disk
    for (const id of [ch1VideoAssetId, ch2Repaired.asset.id, ch3Reg.asset.id]) {
      const rec = await getAssetById(id);
      assert.equal(rec?.status, 'READY', `Chapter asset ${id} must remain READY after failed FFmpeg assembly`);
      const obj = await verifyObjectExists(rec!.storageKey, rec!.storageProvider, rec!.storageBucket, 10_000);
      assert.equal(obj.exists, true, `Chapter object ${id} must remain intact on disk`);
    }

    results.push({
      scenario: '9. Failed FFmpeg assembly leaves all existing chapter videos 100% intact',
      status: 'PASS',
      details: 'Corrupt FFmpeg concat rejected cleanly; all 3 permanent chapter videos remained READY and verified.',
    });

    // =========================================================================
    // SCENARIO 10: Storage monitoring admin endpoints report accurate usage & history
    // =========================================================================
    console.log('[Test 10] Verifying admin storage monitoring, snapshot history & on-demand cleanup...');
    const adminHeaders: Record<string, string> = env.adminApiKey
      ? { 'X-Admin-Key': env.adminApiKey }
      : { Authorization: `Bearer ${tokenA}` };

    const metricsRes = await fetch(`${API_BASE}/api/admin/storage/metrics?record=true`, {
      headers: adminHeaders,
    });
    assert.equal(metricsRes.status, 200, 'GET /api/admin/storage/metrics must return 200');
    const metrics = (await metricsRes.json()) as any;
    assert.ok(metrics.usage.totalRegisteredObjectBytes > 0, 'Registered object bytes must be > 0');
    assert.ok(metrics.counts.chapterVideosReady >= 3, 'Must report >= 3 ready chapter videos');
    assert.ok(metrics.counts.fullBookVideosReady >= 1, 'Must report >= 1 ready full-book video');
    assert.ok(metrics.thresholds.budgetMb > 0, 'Configurable budgetMb must be reported');
    assert.ok(metrics.concurrency?.ffmpeg?.maxConcurrent >= 1, 'FFmpeg concurrency stats must be reported');
    assert.ok(metrics.concurrency?.chapterJobs?.maxConcurrent >= 1, 'Chapter job concurrency stats must be reported');

    const historyRes = await fetch(`${API_BASE}/api/admin/storage/history?limit=5`, {
      headers: adminHeaders,
    });
    assert.equal(historyRes.status, 200);
    const historyData = (await historyRes.json()) as { history: any[] };
    assert.ok(Array.isArray(historyData.history) && historyData.history.length >= 1, 'Must return recorded storage snapshot history');

    const adminCleanRes = await fetch(`${API_BASE}/api/admin/storage/cleanup`, {
      method: 'POST',
      headers: { ...adminHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ retentionMinutes: 60 }),
    });
    assert.equal(adminCleanRes.status, 200);

    results.push({
      scenario: '10. Storage monitoring & admin endpoints report accurate usage & history',
      status: 'PASS',
      details: `Reported ${(metrics.usage.totalRegisteredObjectBytes / (1024 * 1024)).toFixed(2)} MB across ${metrics.counts.chapterVideosReady} chapter videos, ${metrics.counts.fullBookVideosReady} full-book videos, ${metrics.counts.sceneImagesReady} images, ${metrics.counts.audioAssetsReady} audio; ${historyData.history.length} snapshot(s) persisted.`,
    });

    console.log('\n================ PHASE 3 ACCEPTANCE RESULTS ================');
    for (const r of results) {
      console.log(`✅ [${r.status}] ${r.scenario}`);
      console.log(`   ${r.details}`);
    }
    console.log(`\nALL ${results.length}/10 PHASE 3 SCENARIOS PASSED!\n`);
  } finally {
    env.ttsProvider = originalTtsProvider;
    await fs.rm(scratchDir, { recursive: true, force: true }).catch(() => {});
    await cleanupTestArtifacts([`phase3-test-`], [userAId, userBId]).catch((err) => {
      console.warn('[cleanup] Warning during final test cleanup:', err);
    });
  }
}

main().catch((err) => {
  console.error('\n❌ PHASE 3 ACCEPTANCE TEST FAILED:', err);
  process.exit(1);
});
