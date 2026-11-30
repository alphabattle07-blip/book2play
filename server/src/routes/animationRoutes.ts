import { Router } from 'express';
import { SAMPLE_CHAPTER_INPUT } from '../data/sampleChapter.js';
import {
  enqueueChapterAnimationJob,
  getAnimationJob,
  listAnimationJobs,
} from '../jobs/animationQueue.js';

export const animationRouter = Router();

animationRouter.post('/generate', async (req, res) => {
  try {
    const { bookId, chapterId, bookTitle, chapterTitle, chapterContent, forceMock } = req.body || {};

    if (!bookId || !chapterId || !bookTitle || !chapterTitle || !chapterContent) {
      return res.status(400).json({
        error:
          'Missing required fields. Expected bookId, chapterId, bookTitle, chapterTitle, and chapterContent.',
      });
    }

    const { job, deduplicated } = await enqueueChapterAnimationJob({
      bookId: String(bookId),
      chapterId: String(chapterId),
      bookTitle: String(bookTitle),
      chapterTitle: String(chapterTitle),
      chapterContent: String(chapterContent),
      forceMock: Boolean(forceMock),
    });

    return res.status(deduplicated ? 200 : 202).json({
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

    return res.status(deduplicated ? 200 : 202).json({
      deduplicated,
      job,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Unable to start sample job' });
  }
});

animationRouter.get('/jobs', (_req, res) => {
  res.json({ jobs: listAnimationJobs() });
});

animationRouter.get('/jobs/:jobId', (req, res) => {
  const job = getAnimationJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: `Animation job ${req.params.jobId} not found.` });
  }
  return res.json({ job });
});
