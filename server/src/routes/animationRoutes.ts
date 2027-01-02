import { Router } from 'express';
import { SAMPLE_CHAPTER_INPUT } from '../data/sampleChapter.js';
import {
  enqueueChapterAnimationJob,
  getAnimationJob,
  getSavedChapterVideoRecord,
  listAnimationJobs,
} from '../jobs/animationQueue.js';
import { AuthenticatedRequest, optionalAuth } from '../middleware/authMiddleware.js';
import {
  AssetAccessPolicy,
  getConfigVersionForVoice,
} from '../services/assetRegistryService.js';
import { getCanonicalBookById } from '../services/centralLibraryService.js';

export const animationRouter = Router();
animationRouter.use(optionalAuth);

async function resolveAccessPolicyForBook(
  bookId: string,
  requestingUserId?: string | null,
): Promise<AssetAccessPolicy> {
  const canonical = await getCanonicalBookById(bookId, requestingUserId).catch(() => null);
  if (canonical) {
    return {
      accessScope: canonical.book.accessScope,
      reusePermitted: canonical.book.reusePermitted,
      ownerUserId: canonical.book.ownerUserId,
    };
  }
  return {
    accessScope: 'SHARED_REUSABLE',
    reusePermitted: true,
    ownerUserId: requestingUserId ?? null,
  };
}

animationRouter.post('/generate', async (req: AuthenticatedRequest, res) => {
  try {
    const {
      bookId,
      chapterId,
      chapterOrder,
      bookTitle,
      chapterTitle,
      chapterContent,
      voice,
      forceMock,
      forceRegenerate,
      configVersionOverride,
    } = req.body || {};

    if (!bookId || !chapterId || !bookTitle || !chapterTitle || !chapterContent) {
      return res.status(400).json({
        error:
          'Missing required fields. Expected bookId, chapterId, bookTitle, chapterTitle, and chapterContent.',
      });
    }

    const requestingUserId = req.auth?.userId ?? null;
    const accessPolicy = await resolveAccessPolicyForBook(String(bookId), requestingUserId);

    const { job, deduplicated } = await enqueueChapterAnimationJob({
      bookId: String(bookId),
      chapterId: String(chapterId),
      chapterOrder: typeof chapterOrder === 'number' ? chapterOrder : 1,
      bookTitle: String(bookTitle),
      chapterTitle: String(chapterTitle),
      chapterContent: String(chapterContent),
      voice: typeof voice === 'string' ? voice : undefined,
      forceMock: Boolean(forceMock),
      forceRegenerate: Boolean(forceRegenerate),
      configVersionOverride:
        typeof configVersionOverride === 'string' ? configVersionOverride : undefined,
      accessPolicy,
      requestingUserId,
    });

    return res.status(deduplicated || job.status === 'completed' ? 200 : 202).json({
      deduplicated,
      job,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Unable to start generation job' });
  }
});

animationRouter.post('/generate-sample', async (req, res) => {
  try {
    const { job, deduplicated } = await enqueueChapterAnimationJob({
      ...SAMPLE_CHAPTER_INPUT,
      forceMock: Boolean(req.body?.forceMock),
    });

    return res.status(deduplicated || job.status === 'completed' ? 200 : 202).json({
      deduplicated,
      job,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Unable to start sample job' });
  }
});

animationRouter.get('/chapter/:bookId/:chapterId', async (req: AuthenticatedRequest, res) => {
  try {
    const requestingUserId = req.auth?.userId ?? null;
    const policy = await resolveAccessPolicyForBook(String(req.params.bookId), requestingUserId);
    const voice = typeof req.query.voice === 'string' ? req.query.voice : undefined;
    const job = await getSavedChapterVideoRecord({
      bookId: String(req.params.bookId),
      chapterId: String(req.params.chapterId),
      configVersion: voice ? getConfigVersionForVoice(voice) : undefined,
      requestingUserId,
      allowCrossUserShared: policy.accessScope === 'SHARED_REUSABLE' && policy.reusePermitted,
    });
    return res.json({ job });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to look up chapter video.' });
  }
});

animationRouter.get('/jobs', (_req, res) => {
  res.json({ jobs: listAnimationJobs() });
});

animationRouter.get('/jobs/:jobId', async (req, res) => {
  const job = await getAnimationJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: `Animation job ${req.params.jobId} not found.` });
  }
  return res.json({ job });
});
