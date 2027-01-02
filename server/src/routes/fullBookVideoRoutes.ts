import { Router } from 'express';
import { getSavedChapterVideoRecord } from '../jobs/animationQueue.js';
import { AuthenticatedRequest, optionalAuth } from '../middleware/authMiddleware.js';
import {
  computeNormalizedChapterTextHash,
  getConfigVersionForVoice,
} from '../services/assetRegistryService.js';
import { getCanonicalBookById } from '../services/centralLibraryService.js';
import {
  getBookAnimationAssetStatus,
  getFullBookVideoJob,
  getLatestFullBookJobForBook,
  getSavedFullBookVideo,
  startOrResumeFullBookVideoJob,
} from '../services/fullBookVideoService.js';
import { getPublicBookDetail } from '../services/publicLibraryService.js';
import { getUploadedBookById } from '../services/uploadedBooksService.js';

export const fullBookVideoRouter = Router();
fullBookVideoRouter.use(optionalAuth);

/**
 * GET /api/books/:bookId/chapters/:chapterId/video
 * Checks Neon + persistent storage for a READY saved chapter video (both direct bookId+chapterId
 * and cross-device / cross-edition matching by chapterTextHash when reuse is permitted)
 * without generating anything.
 */
fullBookVideoRouter.get(
  '/books/:bookId/chapters/:chapterId/video',
  async (req: AuthenticatedRequest, res) => {
    try {
      const bookId = String(req.params.bookId);
      const chapterId = String(req.params.chapterId);
      const expectedContentHash =
        typeof req.query.contentHash === 'string' ? req.query.contentHash : undefined;
      const voice = typeof req.query.voice === 'string' ? req.query.voice : undefined;
      const configVersion =
        typeof req.query.configVersion === 'string'
          ? req.query.configVersion
          : voice
            ? getConfigVersionForVoice(voice)
            : undefined;
      const requestingUserId = req.auth?.userId ?? null;

      let chapterTextHash: string | undefined =
        typeof req.query.chapterTextHash === 'string' ? req.query.chapterTextHash : undefined;
      let allowCrossUserShared = true;

      // Resolve chapter text hash + access scope so any phone opening the same book/chapter
      // immediately retrieves the saved video from Neon before the user ever taps Generate!
      if (!chapterTextHash) {
        const canonical = await getCanonicalBookById(bookId, requestingUserId).catch(() => null);
        if (canonical) {
          allowCrossUserShared =
            canonical.book.accessScope === 'SHARED_REUSABLE' && canonical.book.reusePermitted;
          const ch = canonical.chapters.find((c) => c.chapterId === chapterId);
          if (ch) {
            chapterTextHash = computeNormalizedChapterTextHash(ch.content);
          }
        } else if (bookId.startsWith('upload-')) {
          const uploaded = await getUploadedBookById(bookId).catch(() => null);
          const ch = uploaded?.chapters.find((c) => c.id === chapterId);
          if (ch) {
            chapterTextHash = computeNormalizedChapterTextHash(ch.content);
          }
        } else {
          const pub = await getPublicBookDetail(bookId).catch(() => null);
          const ch = pub?.chapters?.find((c) => c.id === chapterId);
          if (ch) {
            chapterTextHash = computeNormalizedChapterTextHash(ch.content);
          }
        }
      }

      const job = await getSavedChapterVideoRecord({
        bookId,
        chapterId,
        expectedContentHash,
        chapterTextHash,
        configVersion,
        requestingUserId,
        allowCrossUserShared,
      });

      if (!job) {
        res.json({ ready: false, job: null });
        return;
      }

      res.json({
        ready: job.status === 'completed' && Boolean(job.result?.videoUrl),
        job,
        playbackUrl: job.result?.videoUrl || null,
        videoAssetId: job.result?.videoAssetId || null,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to check chapter video.' });
    }
  },
);

/**
 * GET /api/books/:bookId/assets/status
 * Reports chapter-by-chapter video readiness and full-book video readiness.
 */
fullBookVideoRouter.get('/books/:bookId/assets/status', async (req: AuthenticatedRequest, res) => {
  try {
    const configVersionOverride =
      typeof req.query.configVersion === 'string' ? req.query.configVersion : undefined;
    const voice = typeof req.query.voice === 'string' ? req.query.voice : undefined;
    const status = await getBookAnimationAssetStatus({
      bookId: String(req.params.bookId),
      voice,
      configVersionOverride,
      requestingUserId: req.auth?.userId ?? null,
    });
    res.json(status);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to check book animation assets.' });
  }
});

/**
 * GET /api/books/:bookId/full-video
 * Retrieves an existing verified full-book video or active full-book job without starting generation.
 */
fullBookVideoRouter.get('/books/:bookId/full-video', async (req: AuthenticatedRequest, res) => {
  try {
    const configVersionOverride =
      typeof req.query.configVersion === 'string' ? req.query.configVersion : undefined;
    const voice = typeof req.query.voice === 'string' ? req.query.voice : undefined;

    const savedOrActive = await getSavedFullBookVideo({
      bookId: String(req.params.bookId),
      voice,
      configVersionOverride,
      requestingUserId: req.auth?.userId ?? null,
    });

    if (savedOrActive) {
      res.json({
        ready: savedOrActive.status === 'READY' && Boolean(savedOrActive.result?.videoUrl),
        job: savedOrActive,
        playbackUrl: savedOrActive.result?.videoUrl || null,
      });
      return;
    }

    const latest = await getLatestFullBookJobForBook(String(req.params.bookId));
    res.json({
      ready: false,
      job: latest,
      playbackUrl: null,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to retrieve full-book video.' });
  }
});

/**
 * POST /api/books/:bookId/full-video
 * Reuses all existing chapter videos, generates ONLY missing chapters, assembles with FFmpeg,
 * and saves the complete full-book MP4 permanently.
 */
fullBookVideoRouter.post('/books/:bookId/full-video', async (req: AuthenticatedRequest, res) => {
  try {
    const { bookTitle, chapters, voice, forceMock, forceReassemble, configVersionOverride } =
      req.body || {};

    const { job, deduplicated } = await startOrResumeFullBookVideoJob({
      bookId: String(req.params.bookId),
      bookTitle: typeof bookTitle === 'string' ? bookTitle : undefined,
      chapters: Array.isArray(chapters) ? chapters : undefined,
      voice: typeof voice === 'string' ? voice : undefined,
      forceMock: Boolean(forceMock),
      forceReassemble: Boolean(forceReassemble),
      configVersionOverride:
        typeof configVersionOverride === 'string' ? configVersionOverride : undefined,
      requestingUserId: req.auth?.userId ?? null,
    });

    res.status(deduplicated || job.status === 'READY' ? 200 : 202).json({
      deduplicated,
      job,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to start full-book video generation.' });
  }
});

/**
 * POST /api/books/:bookId/full-video/retry
 * Retries/resumes full-book generation, automatically reusing all previously saved chapters.
 */
fullBookVideoRouter.post('/books/:bookId/full-video/retry', async (req: AuthenticatedRequest, res) => {
  try {
    const { bookTitle, chapters, voice, forceMock, configVersionOverride } = req.body || {};
    const { job, deduplicated } = await startOrResumeFullBookVideoJob({
      bookId: String(req.params.bookId),
      bookTitle: typeof bookTitle === 'string' ? bookTitle : undefined,
      chapters: Array.isArray(chapters) ? chapters : undefined,
      voice: typeof voice === 'string' ? voice : undefined,
      forceMock: Boolean(forceMock),
      forceReassemble: false,
      configVersionOverride:
        typeof configVersionOverride === 'string' ? configVersionOverride : undefined,
      requestingUserId: req.auth?.userId ?? null,
    });

    res.status(deduplicated || job.status === 'READY' ? 200 : 202).json({
      deduplicated,
      job,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to retry full-book video generation.' });
  }
});

/**
 * GET /api/full-video-jobs/:jobId
 * Returns persistent job status & per-chapter reuse/generation breakdown.
 */
fullBookVideoRouter.get('/full-video-jobs/:jobId', async (req, res) => {
  try {
    const job = await getFullBookVideoJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: `Full-book video job ${req.params.jobId} not found.` });
      return;
    }
    res.json({ job });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to fetch full-book job status.' });
  }
});
