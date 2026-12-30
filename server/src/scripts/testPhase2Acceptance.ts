import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env.js';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';
import {
  enqueueChapterAnimationJob,
  resetInMemoryAnimationState,
  waitForChapterJob,
} from '../jobs/animationQueue.js';
import {
  canUserAccessAsset,
  getAssetById,
} from '../services/assetRegistryService.js';
import {
  getCanonicalBookById,
  getUserBookReadingProgress,
  importBookIntoCentralLibrary,
  listSharedCanonicalBooks,
  removeUserLibraryBook,
  upsertUserChapterReadingProgress,
} from '../services/centralLibraryService.js';
import {
  resetInMemoryFullBookState,
  startOrResumeFullBookVideoJob,
  waitForFullBookJob,
} from '../services/fullBookVideoService.js';
import { resolveLocalObjectPath } from '../services/storageService.js';

const RUN_ID = uuidv4().slice(0, 8);
const TEST_CONFIG_VERSION = `test-phase2-${RUN_ID}`;
const USER_A = `p2-user-a-${RUN_ID}`;
const USER_B = `p2-user-b-${RUN_ID}`;
const USER_C = `p2-user-c-${RUN_ID}`;
const USER_D = `p2-user-d-${RUN_ID}`;

const CREATED_BOOK_IDS = new Set<string>();

function makeChapterBody(seed: string, n: number, variant = ''): string {
  return (
    `[${RUN_ID}] Chapter ${n} of ${seed}: Effective systems rely on clarity, repeatable habits, ` +
    `thoughtful reflection, and measured execution across work and daily life. ` +
    `Small disciplined adjustments accumulate into extraordinary long-term outcomes. ${variant}`
  );
}

async function cleanupPhase2TestData(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  const sql = getSql();
  const ids = Array.from(CREATED_BOOK_IDS);

  for (const bookId of ids) {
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
    await sql`DELETE FROM user_reading_progress WHERE canonical_book_id = ${bookId}`;
    await sql`DELETE FROM user_library_books WHERE canonical_book_id = ${bookId}`;
    await sql`DELETE FROM canonical_chapters WHERE canonical_book_id = ${bookId}`;
    await sql`DELETE FROM canonical_books WHERE id = ${bookId}`;

    const safeBook = bookId.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
    await fs.rm(path.join(env.outputDir, safeBook), { recursive: true, force: true }).catch(() => {});
  }
}

async function main() {
  if (!isDatabaseConfigured()) {
    throw new Error('DATABASE_URL must be configured in server/.env to run Phase 2 acceptance tests.');
  }

  const prevImageGen = env.imageGenEnabled;
  const prevTts = env.ttsProvider;
  env.imageGenEnabled = false;
  env.ttsProvider = 'macos-say';

  await ensureAuthSchema();
  console.log(`\n=== BOOK2PLAY PHASE 2 ACCEPTANCE SUITE (runId=${RUN_ID}) ===\n`);

  try {
    // -------------------------------------------------------------------------
    // TEST A: Same eligible book imported by two users (different PDF byte hashes!)
    // -------------------------------------------------------------------------
    console.log('[Phase 2 — Test A] User A imports & generates eligible book; User B imports same edition...');
    const bookAChapters = [1, 2].map((n) => ({
      id: `ch-${n}`,
      number: n,
      title: `Chapter ${n}: Clear Foundations`,
      content: makeChapterBody('Canonical Mastery', n),
    }));

    const importA = await importBookIntoCentralLibrary({
      userId: USER_A,
      title: `Canonical Mastery ${RUN_ID}`,
      author: 'Marcus Aurelius',
      isbn: `9780000${RUN_ID.replace(/[^0-9]/g, '').padEnd(6, '1').slice(0, 6)}`,
      editionLabel: 'First Edition',
      language: 'en',
      sourceType: 'PUBLIC_DOMAIN',
      sourceDocumentHash: `pdf-bytes-user-a-${RUN_ID}`,
      chapters: bookAChapters,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    CREATED_BOOK_IDS.add(importA.canonicalBook.id);
    assert.equal(importA.matchStatus, 'NEW_CANONICAL');

    for (const ch of bookAChapters) {
      const enq = await enqueueChapterAnimationJob({
        bookId: importA.canonicalBook.id,
        chapterId: ch.id,
        chapterOrder: ch.number,
        bookTitle: importA.canonicalBook.title,
        chapterTitle: ch.title,
        chapterContent: ch.content,
        forceMock: true,
        configVersionOverride: TEST_CONFIG_VERSION,
        accessPolicy: importA.accessPolicy,
        requestingUserId: USER_A,
      });
      const done = await waitForChapterJob(enq.job.jobId);
      assert.equal(done.status, 'completed');
    }

    // Clear in-memory caches and have User B import same book with DIFFERENT PDF formatting / byte hash!
    resetInMemoryAnimationState();
    const importB = await importBookIntoCentralLibrary({
      userId: USER_B,
      title: `Canonical Mastery ${RUN_ID}`,
      author: 'Marcus Aurelius',
      editionLabel: 'First Edition',
      language: 'en',
      sourceType: 'PUBLIC_DOMAIN',
      sourceDocumentHash: `pdf-bytes-user-b-different-layout-${RUN_ID}`,
      chapters: bookAChapters.map((c) => ({ ...c, content: `  ${c.content}  \n` })),
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    CREATED_BOOK_IDS.add(importB.canonicalBook.id);

    assert.equal(importB.reusedExistingCanonicalBook, true, 'Test A: Must reuse existing canonical book');
    assert.equal(importB.canonicalBook.id, importA.canonicalBook.id, 'Test A: Must NOT duplicate canonical book row');
    assert.equal(importB.matchStatus, 'EXACT_CANONICAL_REUSE');
    assert.equal(importB.availability.readyChapterVideos, 2, 'Test A: Both chapters must already be READY for User B');

    // Requesting Chapter 1 for User B must reuse saved MP4 with 0 regeneration!
    const userBCh1 = await enqueueChapterAnimationJob({
      bookId: importB.canonicalBook.id,
      chapterId: 'ch-1',
      chapterOrder: 1,
      bookTitle: importB.canonicalBook.title,
      chapterTitle: bookAChapters[0].title,
      chapterContent: bookAChapters[0].content,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
      accessPolicy: importB.accessPolicy,
      requestingUserId: USER_B,
    });
    const userBCh1Done = await waitForChapterJob(userBCh1.job.jobId);
    assert.equal(userBCh1Done.result?.reuse.chapterVideoReused, true);
    assert.equal(userBCh1Done.result?.reuse.videoRendered, false);
    console.log('✅ Phase 2 Test A PASSED: User B reused User A’s canonical book & assets with 0 regeneration.\n');

    // -------------------------------------------------------------------------
    // TEST F: Independent user reading progress & safe personal library removal
    // -------------------------------------------------------------------------
    console.log('[Phase 2 — Test F] Verifying independent per-user reading progress & safe removal...');
    await upsertUserChapterReadingProgress({
      userId: USER_A,
      canonicalBookId: importA.canonicalBook.id,
      chapterId: 'ch-1',
      completed: true,
      lastPositionSeconds: 72.5,
      bookmarked: true,
      notes: 'User A private reflection',
    });

    const userBProgressBefore = await getUserBookReadingProgress(USER_B, importB.canonicalBook.id);
    assert.equal(userBProgressBefore.length, 0, 'Test F: User B must start with clean independent progress');

    await upsertUserChapterReadingProgress({
      userId: USER_B,
      canonicalBookId: importB.canonicalBook.id,
      chapterId: 'ch-1',
      completed: false,
      lastPositionSeconds: 15,
      notes: 'User B own note',
    });

    const userAProgressAfter = await getUserBookReadingProgress(USER_A, importA.canonicalBook.id);
    const userBProgressAfter = await getUserBookReadingProgress(USER_B, importB.canonicalBook.id);
    assert.equal(userAProgressAfter[0].completed, true);
    assert.equal(userAProgressAfter[0].notes, 'User A private reflection');
    assert.equal(userBProgressAfter[0].completed, false);
    assert.equal(userBProgressAfter[0].notes, 'User B own note');

    // User A removes book from their library — shared canonical assets MUST remain intact for User B!
    const removed = await removeUserLibraryBook(USER_A, importA.canonicalBook.id);
    assert.equal(removed.removed, true);
    assert.equal(removed.sharedAssetsPreserved, true);
    const stillExistsForB = await getCanonicalBookById(importA.canonicalBook.id, USER_B);
    assert.ok(stillExistsForB, 'Test F: Shared canonical book must remain available for User B after User A removes it');
    console.log('✅ Phase 2 Test F PASSED: User progress is 100% isolated and deleting a user link preserves shared assets.\n');

    // -------------------------------------------------------------------------
    // TEST D: Private upload protection (commercial PDF NEVER shared across users!)
    // -------------------------------------------------------------------------
    console.log('[Phase 2 — Test D] Verifying strict private upload isolation...');
    const privateTitle = `Private Commercial Book ${RUN_ID}`;
    const privateChapters = [
      {
        id: 'ch-1',
        number: 1,
        title: 'Chapter 1: Proprietary Insights',
        content: makeChapterBody('Private Commercial Edition', 1),
      },
    ];

    const privA = await importBookIntoCentralLibrary({
      userId: USER_A,
      title: privateTitle,
      author: 'Commercial Author',
      sourceType: 'USER_PRIVATE',
      privateFileKey: `private-pdf/user-a-${RUN_ID}.pdf`,
      chapters: privateChapters,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    CREATED_BOOK_IDS.add(privA.canonicalBook.id);
    assert.equal(privA.canonicalBook.accessScope, 'PRIVATE_OWNER_ONLY');
    assert.equal(privA.canonicalBook.reusePermitted, false);

    // User A generates private Chapter 1 video
    const privJobA = await enqueueChapterAnimationJob({
      bookId: privA.canonicalBook.id,
      chapterId: 'ch-1',
      chapterOrder: 1,
      bookTitle: privA.canonicalBook.title,
      chapterTitle: privateChapters[0].title,
      chapterContent: privateChapters[0].content,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
      accessPolicy: privA.accessPolicy,
      requestingUserId: USER_A,
    });
    const privDoneA = await waitForChapterJob(privJobA.job.jobId);
    assert.equal(privDoneA.status, 'completed');
    const privAssetA = await getAssetById(privDoneA.result!.videoAssetId!);
    assert.ok(privAssetA);
    assert.equal(privAssetA.accessScope, 'PRIVATE_OWNER_ONLY');
    assert.equal(privAssetA.reusePermitted, false);
    assert.equal(canUserAccessAsset(privAssetA, USER_A), true, 'Owner User A can access own private asset');
    assert.equal(canUserAccessAsset(privAssetA, USER_B), false, 'User B MUST be denied User A private asset!');

    // User B imports a document with the exact same title & text
    const privB = await importBookIntoCentralLibrary({
      userId: USER_B,
      title: privateTitle,
      author: 'Commercial Author',
      sourceType: 'USER_PRIVATE',
      chapters: privateChapters,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    CREATED_BOOK_IDS.add(privB.canonicalBook.id);

    assert.notEqual(
      privB.canonicalBook.id,
      privA.canonicalBook.id,
      'Test D: User B must NEVER be linked to User A private upload!',
    );
    assert.equal(
      privB.availability.readyChapterVideos,
      0,
      'Test D: User B must NEVER inherit User A private chapter video!',
    );
    assert.equal(
      await getCanonicalBookById(privA.canonicalBook.id, USER_B),
      null,
      'Test D: Backend must block User B from reading User A private canonical record!',
    );

    const sharedSearch = await listSharedCanonicalBooks({ search: privateTitle });
    assert.equal(sharedSearch.books.length, 0, 'Test D: Private uploads must NEVER appear in shared catalog!');
    console.log('✅ Phase 2 Test D PASSED: Private commercial PDFs & derived assets strictly isolated from other users.\n');

    // -------------------------------------------------------------------------
    // TEST E: Different editions + chapter-level reuse of identical permitted chapters
    // -------------------------------------------------------------------------
    console.log('[Phase 2 — Test E] Testing materially different editions with partial chapter-level reuse...');
    const ed1Chapters = [1, 2, 3].map((n) => ({
      id: `ch-${n}`,
      number: n,
      title: `Chapter ${n}: Edition One`,
      content: makeChapterBody('Strategic Thinking Editions', n),
    }));

    const ed1 = await importBookIntoCentralLibrary({
      userId: USER_A,
      title: `Strategic Thinking ${RUN_ID}`,
      author: 'Sun Tzu',
      editionLabel: 'Original English Edition',
      language: 'en',
      sourceType: 'PUBLIC_DOMAIN',
      chapters: ed1Chapters,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    CREATED_BOOK_IDS.add(ed1.canonicalBook.id);

    for (const ch of ed1Chapters) {
      const enq = await enqueueChapterAnimationJob({
        bookId: ed1.canonicalBook.id,
        chapterId: ch.id,
        chapterOrder: ch.number,
        bookTitle: ed1.canonicalBook.title,
        chapterTitle: ch.title,
        chapterContent: ch.content,
        forceMock: true,
        configVersionOverride: TEST_CONFIG_VERSION,
        accessPolicy: ed1.accessPolicy,
        requestingUserId: USER_A,
      });
      const done = await waitForChapterJob(enq.job.jobId);
      assert.equal(done.status, 'completed');
    }

    // Edition 2: Revised 4-chapter edition where Ch 1 & Ch 3 are identical to Edition 1,
    // Ch 2 is revised, and Ch 4 is brand new!
    const ed2Chapters = [
      { ...ed1Chapters[0] }, // Identical -> should reuse!
      {
        id: 'ch-2',
        number: 2,
        title: 'Chapter 2: Revised Strategy',
        content: makeChapterBody('Strategic Thinking Editions', 2, 'REVISED 2ND EDITION CONTENT.'),
      },
      { ...ed1Chapters[2] }, // Identical -> should reuse!
      {
        id: 'ch-4',
        number: 4,
        title: 'Chapter 4: New Epilogue',
        content: makeChapterBody('Strategic Thinking Editions', 4, 'NEW BONUS CHAPTER IN 2ND EDITION.'),
      },
    ];

    resetInMemoryAnimationState();
    const ed2 = await importBookIntoCentralLibrary({
      userId: USER_B,
      title: `Strategic Thinking ${RUN_ID}`,
      author: 'Sun Tzu',
      editionLabel: 'Second Revised Edition',
      language: 'en',
      sourceType: 'PUBLIC_DOMAIN',
      chapters: ed2Chapters,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    CREATED_BOOK_IDS.add(ed2.canonicalBook.id);

    assert.notEqual(ed2.canonicalBook.id, ed1.canonicalBook.id, 'Test E: Different edition must NOT overwrite Edition 1');
    assert.equal(ed2.matchStatus, 'PARTIAL_CHAPTER_REUSE');
    assert.equal(ed2.availability.readyChapterVideos, 2, 'Test E: Identical permitted Chapters 1 & 3 must be reusable!');

    const ed2FullStart = await startOrResumeFullBookVideoJob({
      bookId: ed2.canonicalBook.id,
      bookTitle: ed2.canonicalBook.title,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
      requestingUserId: USER_B,
    });
    const ed2FullDone = await waitForFullBookJob(ed2FullStart.job.jobId);
    assert.equal(ed2FullDone.status, 'READY', `Test E full-book failed: ${ed2FullDone.error}`);
    assert.equal(ed2FullDone.result?.reusedChapters, 2, 'Test E: Must reuse identical Ch 1 & Ch 3 from Edition 1');
    assert.equal(ed2FullDone.result?.generatedChapters, 2, 'Test E: Must generate ONLY revised Ch 2 & new Ch 4');
    console.log('✅ Phase 2 Test E PASSED: Distinct editions preserved while reusing identical permitted chapters.\n');

    // -------------------------------------------------------------------------
    // TEST G: Simultaneous cross-user imports & duplicate job prevention
    // -------------------------------------------------------------------------
    console.log('[Phase 2 — Test G] Testing simultaneous imports by User A & User B...');
    const concChapters = [
      {
        id: 'ch-1',
        number: 1,
        title: 'Chapter 1: Concurrent Reuse',
        content: makeChapterBody('Concurrent Masterwork', 1),
      },
    ];
    const [concImportA, concImportB] = await Promise.all([
      importBookIntoCentralLibrary({
        userId: USER_A,
        title: `Concurrent Masterwork ${RUN_ID}`,
        author: 'Shared Scholar',
        sourceType: 'PUBLIC_DOMAIN',
        chapters: concChapters,
        configVersionOverride: TEST_CONFIG_VERSION,
      }),
      importBookIntoCentralLibrary({
        userId: USER_B,
        title: `Concurrent Masterwork ${RUN_ID}`,
        author: 'Shared Scholar',
        sourceType: 'PUBLIC_DOMAIN',
        chapters: concChapters,
        configVersionOverride: TEST_CONFIG_VERSION,
      }),
    ]);
    CREATED_BOOK_IDS.add(concImportA.canonicalBook.id);
    CREATED_BOOK_IDS.add(concImportB.canonicalBook.id);

    assert.equal(
      concImportA.canonicalBook.id,
      concImportB.canonicalBook.id,
      'Test G: Simultaneous eligible imports must resolve to ONE single canonical book!',
    );

    const [concJobA, concJobB] = await Promise.all([
      enqueueChapterAnimationJob({
        bookId: concImportA.canonicalBook.id,
        chapterId: 'ch-1',
        chapterOrder: 1,
        bookTitle: concImportA.canonicalBook.title,
        chapterTitle: concChapters[0].title,
        chapterContent: concChapters[0].content,
        forceMock: true,
        configVersionOverride: TEST_CONFIG_VERSION,
        accessPolicy: concImportA.accessPolicy,
        requestingUserId: USER_A,
      }),
      enqueueChapterAnimationJob({
        bookId: concImportB.canonicalBook.id,
        chapterId: 'ch-1',
        chapterOrder: 1,
        bookTitle: concImportB.canonicalBook.title,
        chapterTitle: concChapters[0].title,
        chapterContent: concChapters[0].content,
        forceMock: true,
        configVersionOverride: TEST_CONFIG_VERSION,
        accessPolicy: concImportB.accessPolicy,
        requestingUserId: USER_B,
      }),
    ]);
    assert.equal(concJobA.job.jobId, concJobB.job.jobId, 'Test G: Simultaneous chapter jobs must share 1 job!');
    assert.notEqual(concJobA.deduplicated, concJobB.deduplicated);
    await waitForChapterJob(concJobA.job.jobId);
    console.log('✅ Phase 2 Test G PASSED: Simultaneous cross-user imports & chapter jobs deduplicated cleanly.\n');

    // -------------------------------------------------------------------------
    // TEST B, C & H: 10-chapter partial reuse + Full-book reuse + Missing object repair
    // -------------------------------------------------------------------------
    console.log('[Phase 2 — Test B] Setting up 10-chapter book (Ch 1–3 READY, Ch 4 manifest+audio READY / video MISSING, Ch 5–10 missing)...');
    const tenChapters = Array.from({ length: 10 }, (_, idx) => ({
      id: `ch-${idx + 1}`,
      number: idx + 1,
      title: `Chapter ${idx + 1}: Universal Law ${idx + 1}`,
      content: makeChapterBody('Ten Universal Laws', idx + 1),
    }));

    const tenImportA = await importBookIntoCentralLibrary({
      userId: USER_A,
      title: `Ten Universal Laws ${RUN_ID}`,
      author: 'Classic Thinker',
      sourceType: 'PUBLIC_DOMAIN',
      chapters: tenChapters,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    CREATED_BOOK_IDS.add(tenImportA.canonicalBook.id);

    // Pre-generate Chapters 1, 2, 3, and 4
    let ch4VideoAssetId = '';
    for (let i = 0; i < 4; i++) {
      const ch = tenChapters[i];
      const enq = await enqueueChapterAnimationJob({
        bookId: tenImportA.canonicalBook.id,
        chapterId: ch.id,
        chapterOrder: ch.number,
        bookTitle: tenImportA.canonicalBook.title,
        chapterTitle: ch.title,
        chapterContent: ch.content,
        forceMock: true,
        configVersionOverride: TEST_CONFIG_VERSION,
        accessPolicy: tenImportA.accessPolicy,
        requestingUserId: USER_A,
      });
      const done = await waitForChapterJob(enq.job.jobId);
      assert.equal(done.status, 'completed');
      if (ch.number === 4) {
        ch4VideoAssetId = done.result!.videoAssetId!;
      }
    }

    // Delete ONLY Chapter 4's MP4 file from object storage (leaving its manifest + audio READY!)
    // This tests BOTH Test B (partial chapter reuse: Ch 4 renders from saved manifest+audio) AND Test H (missing object detection)!
    const ch4Asset = await getAssetById(ch4VideoAssetId);
    assert.ok(ch4Asset);
    await fs.unlink(resolveLocalObjectPath(ch4Asset.storageKey));
    resetInMemoryAnimationState();
    resetInMemoryFullBookState();

    // User B imports the matching 10-chapter book
    const tenImportB = await importBookIntoCentralLibrary({
      userId: USER_B,
      title: `Ten Universal Laws ${RUN_ID}`,
      author: 'Classic Thinker',
      sourceType: 'PUBLIC_DOMAIN',
      chapters: tenChapters,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    assert.equal(tenImportB.canonicalBook.id, tenImportA.canonicalBook.id);
    assert.equal(tenImportB.availability.readyChapterVideos, 3, 'Test B/H: Ch 1–3 READY, Ch 4 missing MP4 detected');
    assert.equal(tenImportB.availability.partialAssetChapters, 1, 'Test B: Ch 4 detected as partial (manifest+audio ready!)');
    assert.equal(
      tenImportB.availability.chapters[3].missingObjectDetected,
      true,
      'Test H: Missing Ch 4 storage object must be detected on import!',
    );

    // Repair Ch 4 first explicitly to verify it reuses its manifest + audio without regenerating them!
    const ch4RepairEnq = await enqueueChapterAnimationJob({
      bookId: tenImportB.canonicalBook.id,
      chapterId: 'ch-4',
      chapterOrder: 4,
      bookTitle: tenImportB.canonicalBook.title,
      chapterTitle: tenChapters[3].title,
      chapterContent: tenChapters[3].content,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
      accessPolicy: tenImportB.accessPolicy,
      requestingUserId: USER_B,
    });
    const ch4RepairDone = await waitForChapterJob(ch4RepairEnq.job.jobId);
    assert.equal(ch4RepairDone.status, 'completed');
    assert.equal(ch4RepairDone.result?.reuse.sceneManifestReused, true, 'Test B/H: Ch 4 must reuse saved manifest');
    assert.equal(ch4RepairDone.result?.reuse.audioReused, true, 'Test B/H: Ch 4 must reuse saved audio');
    assert.equal(ch4RepairDone.result?.reuse.videoRendered, true, 'Test B/H: Ch 4 renders only its missing MP4');
    console.log('✅ Phase 2 Test H PASSED: Missing chapter object detected on import & repaired using existing manifest + audio.\n');

    // Now build full 10-chapter book for User B (Ch 1–4 reused, only Ch 5–10 generated!)
    const fbStartB = await startOrResumeFullBookVideoJob({
      bookId: tenImportB.canonicalBook.id,
      bookTitle: tenImportB.canonicalBook.title,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
      requestingUserId: USER_B,
    });
    const fbDoneB = await waitForFullBookJob(fbStartB.job.jobId);
    assert.equal(fbDoneB.status, 'READY', `Test B full-book failed: ${fbDoneB.error}`);
    assert.equal(fbDoneB.result?.totalChapters, 10);
    assert.equal(fbDoneB.result?.reusedChapters, 4, 'Test B: Ch 1–4 must be reused!');
    assert.equal(fbDoneB.result?.generatedChapters, 6, 'Test B: Only Ch 5–10 generated!');
    console.log('✅ Phase 2 Test B PASSED: Partial 10-chapter availability reused existing chapters & built full book.\n');

    // -------------------------------------------------------------------------
    // TEST C: Full-book reuse by User C (after cold restart!)
    // -------------------------------------------------------------------------
    console.log('[Phase 2 — Test C] Clearing memory & User C importing same 10-chapter book + requesting full video...');
    resetInMemoryAnimationState();
    resetInMemoryFullBookState();

    const tenImportC = await importBookIntoCentralLibrary({
      userId: USER_C,
      title: `Ten Universal Laws ${RUN_ID}`,
      author: 'Classic Thinker',
      sourceType: 'PUBLIC_DOMAIN',
      chapters: tenChapters,
      configVersionOverride: TEST_CONFIG_VERSION,
    });
    assert.equal(tenImportC.canonicalBook.id, tenImportA.canonicalBook.id);
    assert.equal(tenImportC.availability.fullBookVideoReady, true, 'Test C: Full-book video must be immediately READY for User C');

    const fbStartC = await startOrResumeFullBookVideoJob({
      bookId: tenImportC.canonicalBook.id,
      bookTitle: tenImportC.canonicalBook.title,
      forceMock: true,
      configVersionOverride: TEST_CONFIG_VERSION,
      requestingUserId: USER_C,
    });
    assert.equal(fbStartC.deduplicated, true);
    assert.equal(fbStartC.job.status, 'READY');
    assert.equal(fbStartC.job.result?.videoAssetId, fbDoneB.result?.videoAssetId);
    assert.equal(fbStartC.job.result?.reusedFullBookVideo, true);
    assert.equal(fbStartC.job.result?.assemblyMethod, 'cached-full-book');
    assert.equal(fbStartC.job.result?.reusedChapters, 10);
    assert.equal(fbStartC.job.result?.generatedChapters, 0);
    console.log('✅ Phase 2 Test C PASSED: User C reused the complete 10-chapter MP4 with 0 chapter gen & 0 FFmpeg assembly.\n');

    console.log('======================================================================');
    console.log('🎉 ALL PHASE 2 ACCEPTANCE TESTS (A, B, C, D, E, F, G, H) PASSED! 🎉');
    console.log('======================================================================\n');
  } finally {
    env.imageGenEnabled = prevImageGen;
    env.ttsProvider = prevTts;
    await cleanupPhase2TestData();
    console.log('[Cleanup] Removed temporary Phase 2 test records & objects.');
  }
}

main().catch((err) => {
  console.error('❌ Phase 2 acceptance test suite FAILED:', err);
  process.exit(1);
});
