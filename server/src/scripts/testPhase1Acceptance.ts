import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env.js';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';
import {
  enqueueChapterAnimationJob,
  getSavedChapterVideoRecord,
  resetInMemoryAnimationState,
  waitForChapterJob,
} from '../jobs/animationQueue.js';
import {
  computeSceneImageContentHash,
  findVerifiedAsset,
  getAssetById,
  getCurrentConfigVersion,
  persistAndRegisterAsset,
} from '../services/assetRegistryService.js';
import {
  getBookAnimationAssetStatus,
  resetInMemoryFullBookState,
  startOrResumeFullBookVideoJob,
  waitForFullBookJob,
} from '../services/fullBookVideoService.js';
import { resolveLocalObjectPath } from '../services/storageService.js';
import { probeVideoFile } from '../services/videoProcessor.js';

const RUN_ID = uuidv4().slice(0, 8);
const TEST_CONFIG_VERSION = `test-phase1-${RUN_ID}`;
const TEST_BOOK_IDS: string[] = [];

// Minimal valid 1x1 PNG (>120 bytes padded) for scene image persistence/repair verification
function makeValidTestPng(seedTag: string): Buffer {
  const pngHeader = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
    0xde,
  ]);
  const note = Buffer.from(`book2play-test-png-${seedTag}-`.repeat(8), 'utf-8');
  return Buffer.concat([pngHeader, note]);
}

function makeChapterText(bookLabel: string, chNum: number, extra = ''): string {
  return (
    `Chapter ${chNum} of ${bookLabel} explains how small disciplined habits, strategic clarity, ` +
    `and steady reflection turn everyday decisions into compounding long-term growth. ` +
    `Instead of relying on sporadic bursts of willpower, build simple repeatable systems ` +
    `you can test every single day in work and life. ${extra}`
  );
}

async function cleanupTestArtifacts(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  const sql = getSql();
  const staleRows = (await sql`
    SELECT DISTINCT book_id FROM animation_assets WHERE book_id LIKE 'phase1-test-%'
  `) as Array<{ book_id: string }>;
  const allToClean = Array.from(new Set([...TEST_BOOK_IDS, ...staleRows.map((r) => r.book_id)]));

  for (const bookId of allToClean) {
    const assets = (await sql`
      SELECT storage_key, storage_provider FROM animation_assets WHERE book_id = ${bookId}
    `) as Array<{ storage_key: string; storage_provider: string }>;

    for (const a of assets) {
      if (a.storage_provider === 'local') {
        await fs.unlink(resolveLocalObjectPath(a.storage_key)).catch(() => {});
      }
    }

    await sql`DELETE FROM animation_assets WHERE book_id = ${bookId}`;
    await sql`DELETE FROM scene_manifests WHERE book_id = ${bookId}`;
    await sql`DELETE FROM chapter_generation_jobs WHERE book_id = ${bookId}`;
    await sql`DELETE FROM full_book_video_jobs WHERE book_id = ${bookId}`;

    const safeBook = bookId.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
    await fs.rm(path.join(env.outputDir, safeBook), { recursive: true, force: true }).catch(() => {});
  }
}

async function main() {
  if (!isDatabaseConfigured()) {
    throw new Error('DATABASE_URL must be configured in server/.env to run Phase 1 acceptance tests.');
  }

  // Use fast deterministic local TTS + local dynamic script builder for rapid acceptance testing
  // (still executes real speech synthesis, real 2D whiteboard rendering, real FFmpeg/FFprobe, real storage & real Neon DB)
  const prevImageGen = env.imageGenEnabled;
  const prevTtsProvider = env.ttsProvider;
  env.imageGenEnabled = false;
  env.ttsProvider = 'macos-say';

  await ensureAuthSchema();
  console.log(`\n=== BOOK2PLAY PHASE 1 ACCEPTANCE SUITE (runId=${RUN_ID}) ===\n`);

  try {
    // -------------------------------------------------------------------------
    // TEST A: Existing chapter reuse across app close & server restart
    // -------------------------------------------------------------------------
    const bookA = `phase1-test-a-${RUN_ID}`;
    TEST_BOOK_IDS.push(bookA);
    const chA1Text = makeChapterText('Discipline Mastery', 1);

    console.log('[Test A] Generating chapter 1 for the first time...');
    const firstEnq = await enqueueChapterAnimationJob({
      bookId: bookA,
      chapterId: 'ch-1',
      chapterOrder: 1,
      bookTitle: 'Discipline Mastery',
      chapterTitle: 'Chapter 1: Tiny Gains',
      chapterContent: chA1Text,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    const firstDone = await waitForChapterJob(firstEnq.job.jobId);
    assert.equal(firstDone.status, 'completed', `Test A first gen failed: ${firstDone.error}`);
    assert.ok(firstDone.result?.videoAssetId, 'Test A expected videoAssetId');
    assert.equal(firstDone.result.reuse.chapterVideoReused, false);
    assert.equal(firstDone.result.reuse.videoRendered, true);

    // Simulate app close + complete backend restart (wipe all in-memory maps!)
    resetInMemoryAnimationState();
    resetInMemoryFullBookState();

    console.log('[Test A] Simulating app reopen after backend restart...');
    const reopened = await getSavedChapterVideoRecord({
      bookId: bookA,
      chapterId: 'ch-1',
      configVersion: TEST_CONFIG_VERSION,
    });
    assert.ok(reopened, 'Test A expected saved chapter record from Neon after restart');
    assert.equal(reopened.status, 'completed');
    assert.equal(reopened.result?.videoAssetId, firstDone.result.videoAssetId);
    assert.equal(reopened.result?.reuse.chapterVideoReused, true);
    assert.equal(reopened.result?.reuse.videoRendered, false);

    // Even if client calls POST /generate again after restart, must reuse without rendering!
    const secondEnq = await enqueueChapterAnimationJob({
      bookId: bookA,
      chapterId: 'ch-1',
      chapterOrder: 1,
      bookTitle: 'Discipline Mastery',
      chapterTitle: 'Chapter 1: Tiny Gains',
      chapterContent: chA1Text,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    const secondDone = await waitForChapterJob(secondEnq.job.jobId);
    assert.equal(secondDone.status, 'completed');
    assert.equal(secondDone.result?.videoAssetId, firstDone.result.videoAssetId);
    assert.equal(secondDone.result?.reuse.chapterVideoReused, true);
    assert.equal(secondDone.result?.reuse.videoRendered, false);
    assert.equal(secondDone.result?.reuse.audioReused, true);
    console.log('✅ Test A PASSED: Saved chapter retrieved & reused after restart with 0 regeneration.\n');

    // -------------------------------------------------------------------------
    // TEST F: Simultaneous requests for the same missing chapter
    // -------------------------------------------------------------------------
    console.log('[Test F] Sending 2 simultaneous requests for the same missing chapter...');
    const chA2Text = makeChapterText('Discipline Mastery', 2);
    const [sim1, sim2] = await Promise.all([
      enqueueChapterAnimationJob({
        bookId: bookA,
        chapterId: 'ch-2',
        chapterOrder: 2,
        bookTitle: 'Discipline Mastery',
        chapterTitle: 'Chapter 2: Compounding Systems',
        chapterContent: chA2Text,
        forceMock: true,
        configVersionOverride: TEST_CONFIG_VERSION,
      }),
      enqueueChapterAnimationJob({
        bookId: bookA,
        chapterId: 'ch-2',
        chapterOrder: 2,
        bookTitle: 'Discipline Mastery',
        chapterTitle: 'Chapter 2: Compounding Systems',
        chapterContent: chA2Text,
        forceMock: true,
        configVersionOverride: TEST_CONFIG_VERSION,
      }),
    ]);

    assert.equal(sim1.job.jobId, sim2.job.jobId, 'Test F: Both simultaneous requests must share 1 jobId');
    assert.notEqual(
      sim1.deduplicated,
      sim2.deduplicated,
      'Test F: Exactly one request should create the job and the other be deduplicated',
    );
    const simDone = await waitForChapterJob(sim1.job.jobId);
    assert.equal(simDone.status, 'completed');
    console.log('✅ Test F PASSED: Simultaneous requests deduplicated into 1 single job.\n');

    // -------------------------------------------------------------------------
    // TEST E: Missing storage object detection & surgical repair (image + chapter video)
    // -------------------------------------------------------------------------
    console.log('[Test E] Verifying missing storage object detection & surgical repair...');
    // E1: Two scene images registered in Neon — delete ONLY image #1's storage file
    const imgHash1 = computeSceneImageContentHash({
      prompt: `test scene alpha ${RUN_ID}`,
      category: 'education',
      styleTag: 'story',
      modelName: 'test-model',
    });
    const imgHash2 = computeSceneImageContentHash({
      prompt: `test scene beta ${RUN_ID}`,
      category: 'education',
      styleTag: 'story',
      modelName: 'test-model',
    });

    const img1 = await persistAndRegisterAsset({
      bookId: bookA,
      chapterId: 'ch-1',
      sceneId: 'scene-001',
      assetType: 'SCENE_IMAGE',
      contentHash: imgHash1,
      configVersion: TEST_CONFIG_VERSION,
      storageKey: `images/${bookA}/ch-1/scene-001-${imgHash1.slice(0, 12)}.png`,
      contentType: 'image/png',
      fileFormat: 'png',
      buffer: makeValidTestPng('alpha'),
    });
    const img2 = await persistAndRegisterAsset({
      bookId: bookA,
      chapterId: 'ch-1',
      sceneId: 'scene-002',
      assetType: 'SCENE_IMAGE',
      contentHash: imgHash2,
      configVersion: TEST_CONFIG_VERSION,
      storageKey: `images/${bookA}/ch-1/scene-002-${imgHash2.slice(0, 12)}.png`,
      contentType: 'image/png',
      fileFormat: 'png',
      buffer: makeValidTestPng('beta'),
    });

    // Delete ONLY img1 from object storage while leaving its Neon DB row intact
    await fs.unlink(resolveLocalObjectPath(img1.asset.storageKey));

    const checkImg1 = await findVerifiedAsset({
      assetType: 'SCENE_IMAGE',
      contentHash: imgHash1,
      configVersion: TEST_CONFIG_VERSION,
    });
    const checkImg2 = await findVerifiedAsset({
      assetType: 'SCENE_IMAGE',
      contentHash: imgHash2,
      configVersion: TEST_CONFIG_VERSION,
    });
    assert.equal(checkImg1.hit, false, 'Test E1: Deleted image #1 must NOT report hit');
    assert.equal(checkImg1.missingDetected, true, 'Test E1: Deleted image #1 must flag missingDetected');
    assert.equal(checkImg2.hit, true, 'Test E1: Intact image #2 must remain reusable!');

    const img1RowAfter = await getAssetById(img1.asset.id);
    assert.equal(img1RowAfter?.status, 'MISSING', 'Test E1: Deleted image #1 DB status must be marked MISSING');

    // E2: Delete chapter 1's MP4 file while keeping its DB row, scene_manifests, and CHAPTER_AUDIO intact!
    const ch1AssetBefore = await getAssetById(firstDone.result.videoAssetId!);
    assert.ok(ch1AssetBefore);
    await fs.unlink(resolveLocalObjectPath(ch1AssetBefore.storageKey));
    resetInMemoryAnimationState();

    const repairEnq = await enqueueChapterAnimationJob({
      bookId: bookA,
      chapterId: 'ch-1',
      chapterOrder: 1,
      bookTitle: 'Discipline Mastery',
      chapterTitle: 'Chapter 1: Tiny Gains',
      chapterContent: chA1Text,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    const repairedDone = await waitForChapterJob(repairEnq.job.jobId);
    assert.equal(repairedDone.status, 'completed', `Test E2 repair failed: ${repairedDone.error}`);
    assert.equal(repairedDone.result?.reuse.repairedMissingVideoObject, true, 'Test E2: Must detect missing MP4');
    assert.equal(repairedDone.result?.reuse.sceneManifestReused, true, 'Test E2: Must reuse scene manifest during MP4 repair!');
    assert.equal(repairedDone.result?.reuse.audioReused, true, 'Test E2: Must reuse chapter audio during MP4 repair!');
    assert.equal(repairedDone.result?.reuse.videoRendered, true, 'Test E2: Must re-render only the missing MP4');
    console.log('✅ Test E PASSED: Missing storage objects detected, marked MISSING, and repaired surgically while reusing valid assets.\n');

    // -------------------------------------------------------------------------
    // TEST B: Partial full-book generation (10-chapter book with 3 pre-saved!)
    // -------------------------------------------------------------------------
    const bookB = `phase1-test-10ch-${RUN_ID}`;
    TEST_BOOK_IDS.push(bookB);

    const tenChapters = Array.from({ length: 10 }, (_, idx) => {
      const n = idx + 1;
      return {
        id: `ch-${n}`,
        number: n,
        title: `Chapter ${n}: Principle ${n}`,
        content: makeChapterText('Ten Pillars of Mastery', n),
      };
    });

    console.log('[Test B] Pre-generating Chapters 1–3 of a 10-chapter book...');
    for (let i = 0; i < 3; i++) {
      const ch = tenChapters[i];
      const enq = await enqueueChapterAnimationJob({
        bookId: bookB,
        chapterId: ch.id,
        chapterOrder: ch.number,
        bookTitle: 'Ten Pillars of Mastery',
        chapterTitle: ch.title,
        chapterContent: ch.content,
        forceMock: true,
        configVersionOverride: TEST_CONFIG_VERSION,
      });
      const done = await waitForChapterJob(enq.job.jobId);
      assert.equal(done.status, 'completed', `Pre-gen ch-${ch.number} failed: ${done.error}`);
    }

    // Verify status reports 3 ready, 7 missing
    const preStatus = await getBookAnimationAssetStatus({
      bookId: bookB,
      chapters: tenChapters,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    assert.equal(preStatus.totalChapters, 10);
    assert.equal(preStatus.readyChapters, 3);
    assert.equal(preStatus.missingChapters, 7);
    assert.equal(preStatus.fullBookVideoReady, false);

    console.log('[Test B] Requesting complete 10-chapter full-book video (expecting 3 reused, 7 generated)...');
    const fbStart = await startOrResumeFullBookVideoJob({
      bookId: bookB,
      bookTitle: 'Ten Pillars of Mastery',
      chapters: tenChapters,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    const fbDone = await waitForFullBookJob(fbStart.job.jobId);
    assert.equal(fbDone.status, 'READY', `Test B full-book failed: ${fbDone.error}`);
    assert.ok(fbDone.result, 'Test B expected full-book result');
    assert.equal(fbDone.result.totalChapters, 10);
    assert.equal(fbDone.result.reusedChapters, 3, 'Test B: Chapters 1–3 MUST be reused!');
    assert.equal(fbDone.result.generatedChapters, 7, 'Test B: Only Chapters 4–10 (7) MUST be generated!');
    assert.deepEqual(
      fbDone.result.orderedChapterManifest.map((c) => c.chapterOrder),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      'Test B: Chapters must be concatenated in strict order 1..10!',
    );

    // Verify actual full-book MP4 exists on storage and passes FFprobe
    const fbAsset = await getAssetById(fbDone.result.videoAssetId);
    assert.ok(fbAsset && fbAsset.status === 'READY');
    const fbProbe = await probeVideoFile(resolveLocalObjectPath(fbAsset.storageKey));
    assert.ok(fbProbe.durationSeconds > 30, `Test B: Full-book duration too short (${fbProbe.durationSeconds}s)`);
    console.log(
      `✅ Test B PASSED: Reused 3 chapters, generated 7 missing chapters, assembled 10-chapter MP4 (${fbProbe.durationSeconds}s, method=${fbDone.result.assemblyMethod}).\n`,
    );

    // -------------------------------------------------------------------------
    // TEST C: Existing full-book video reuse after backend restart
    // -------------------------------------------------------------------------
    console.log('[Test C] Clearing memory & requesting the exact same 10-chapter full-book video again...');
    resetInMemoryAnimationState();
    resetInMemoryFullBookState();

    const fbCached = await startOrResumeFullBookVideoJob({
      bookId: bookB,
      bookTitle: 'Ten Pillars of Mastery',
      chapters: tenChapters,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    assert.equal(fbCached.deduplicated, true, 'Test C: Must immediately return saved full-book video');
    assert.equal(fbCached.job.status, 'READY');
    assert.equal(fbCached.job.result?.videoAssetId, fbDone.result.videoAssetId);
    assert.equal(fbCached.job.result?.reusedFullBookVideo, true);
    assert.equal(fbCached.job.result?.assemblyMethod, 'cached-full-book');
    assert.equal(fbCached.job.result?.reusedChapters, 10);
    assert.equal(fbCached.job.result?.generatedChapters, 0);
    console.log('✅ Test C PASSED: Full-book video reused directly with 0 chapter regeneration & 0 FFmpeg reassembly.\n');

    // -------------------------------------------------------------------------
    // TEST G: Chapter update invalidation (update Chapter 2 ONLY!)
    // -------------------------------------------------------------------------
    console.log('[Test G] Updating ONLY Chapter 2 content & requesting full-book video...');
    resetInMemoryAnimationState();
    resetInMemoryFullBookState();

    const updatedTenChapters = tenChapters.map((ch) =>
      ch.number === 2
        ? {
            ...ch,
            content: makeChapterText(
              'Ten Pillars of Mastery',
              2,
              'UPDATED EDITION: Deep focus and deliberate feedback loops double skill acquisition.',
            ),
          }
        : ch,
    );

    const fbUpdatedStart = await startOrResumeFullBookVideoJob({
      bookId: bookB,
      bookTitle: 'Ten Pillars of Mastery',
      chapters: updatedTenChapters,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    const fbUpdatedDone = await waitForFullBookJob(fbUpdatedStart.job.jobId);
    assert.equal(fbUpdatedDone.status, 'READY', `Test G failed: ${fbUpdatedDone.error}`);
    assert.equal(fbUpdatedDone.result?.reusedChapters, 9, 'Test G: Chapters 1 and 3–10 (9) MUST be reused!');
    assert.equal(fbUpdatedDone.result?.generatedChapters, 1, 'Test G: ONLY updated Chapter 2 (1) MUST be regenerated!');
    assert.notEqual(
      fbUpdatedDone.result?.videoAssetId,
      fbDone.result.videoAssetId,
      'Test G: Full-book video must be rebuilt with new asset ID',
    );
    const oldFbAsset = await getAssetById(fbDone.result.videoAssetId);
    assert.equal(oldFbAsset?.status, 'SUPERSEDED', 'Test G: Prior full-book asset must be marked SUPERSEDED after replacement verified');
    console.log('✅ Test G PASSED: Updating Chapter 2 regenerated ONLY Chapter 2 + rebuilt full-book MP4 while reusing 9 unaffected chapters.\n');

    // -------------------------------------------------------------------------
    // TEST D: Interrupted generation + backend restart + clean resume
    // -------------------------------------------------------------------------
    const bookD = `phase1-test-interrupt-${RUN_ID}`;
    TEST_BOOK_IDS.push(bookD);
    const fourChapters = Array.from({ length: 4 }, (_, idx) => ({
      id: `ch-${idx + 1}`,
      number: idx + 1,
      title: `Chapter ${idx + 1}: Resilient Flow`,
      content: makeChapterText('Resilient Execution', idx + 1),
    }));

    console.log('[Test D] Running interrupted full-book job (halting after 2 chapters)...');
    const interruptedStart = await startOrResumeFullBookVideoJob({
      bookId: bookD,
      bookTitle: 'Resilient Execution',
      chapters: fourChapters,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
      stopAfterGeneratedChapters: 2,
    });
    const interruptedDone = await waitForFullBookJob(interruptedStart.job.jobId);
    assert.equal(interruptedDone.status, 'FAILED', 'Test D: Simulated interruption should halt job as FAILED');
    assert.equal(interruptedDone.generatedChapters, 2);

    // Simulate backend restart
    resetInMemoryAnimationState();
    resetInMemoryFullBookState();

    console.log('[Test D] Restarted backend & resuming full-book generation...');
    const resumedStart = await startOrResumeFullBookVideoJob({
      bookId: bookD,
      bookTitle: 'Resilient Execution',
      chapters: fourChapters,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    const resumedDone = await waitForFullBookJob(resumedStart.job.jobId);
    assert.equal(resumedDone.status, 'READY', `Test D resume failed: ${resumedDone.error}`);
    assert.equal(resumedDone.result?.reusedChapters, 2, 'Test D: Chapters 1–2 saved before crash MUST be reused!');
    assert.equal(resumedDone.result?.generatedChapters, 2, 'Test D: Only Chapters 3–4 MUST be generated on resume!');
    console.log('✅ Test D PASSED: Interrupted job resumed after restart, reusing Chapters 1–2 and generating only Chapters 3–4.\n');

    console.log('====================================================================');
    console.log('🎉 ALL 7 PHASE 1 ACCEPTANCE TESTS (A, B, C, D, E, F, G) PASSED! 🎉');
    console.log('====================================================================\n');
  } finally {
    env.imageGenEnabled = prevImageGen;
    env.ttsProvider = prevTtsProvider;
    await cleanupTestArtifacts();
    console.log('[Cleanup] Removed temporary Phase 1 test records & objects.');
  }
}

main().catch((err) => {
  console.error('❌ Phase 1 acceptance test suite FAILED:', err);
  process.exit(1);
});
