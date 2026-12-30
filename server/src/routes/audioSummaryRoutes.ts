import { Router } from 'express';
import { AuthenticatedRequest, optionalAuth } from '../middleware/authMiddleware.js';
import {
  getAudioSummaryJob,
  getExistingAudioSummaryForBook,
  startAudioSummaryJob,
} from '../services/audioSummaryEngine.js';
import { PODCAST_VOICES } from '../services/podcastTtsService.js';

export const audioSummaryRouter = Router();
audioSummaryRouter.use(optionalAuth);

audioSummaryRouter.get('/voices', (_req, res) => {
  res.json({ voices: PODCAST_VOICES });
});

audioSummaryRouter.get('/book/:bookId', async (req: AuthenticatedRequest, res) => {
  try {
    const job = await getExistingAudioSummaryForBook(String(req.params.bookId), {
      requestingUserId: req.auth?.userId ?? null,
    });
    res.json({ job });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to check existing audio summary.' });
  }
});

audioSummaryRouter.post('/generate', async (req: AuthenticatedRequest, res) => {
  try {
    const {
      bookId,
      bookTitle,
      author,
      category,
      synopsis,
      customContent,
      voice,
      forceRegenerate,
      forceMock,
    } = req.body || {};

    if (!bookId || typeof bookId !== 'string') {
      res.status(400).json({ error: 'Missing required field: bookId.' });
      return;
    }

    const { job, deduplicated } = await startAudioSummaryJob({
      bookId,
      bookTitle: typeof bookTitle === 'string' ? bookTitle : undefined,
      author: typeof author === 'string' ? author : undefined,
      category: typeof category === 'string' ? category : undefined,
      synopsis: typeof synopsis === 'string' ? synopsis : undefined,
      customContent: typeof customContent === 'string' ? customContent : undefined,
      voice: typeof voice === 'string' ? voice : undefined,
      forceRegenerate: Boolean(forceRegenerate),
      forceMock: Boolean(forceMock),
      requestingUserId: req.auth?.userId ?? null,
    });

    res.status(deduplicated || job.status === 'completed' ? 200 : 202).json({ deduplicated, job });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to start audio summary job.' });
  }
});

audioSummaryRouter.get('/jobs/:jobId', (req, res) => {
  const job = getAudioSummaryJob(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: `Audio summary job ${req.params.jobId} not found.` });
    return;
  }
  res.json({ job });
});
