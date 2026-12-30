import cors from 'cors';
import express from 'express';
import { env } from './config/env.js';
import { initDatabase, isDatabaseConfigured } from './db/neon.js';
import { initBackgroundQueue } from './jobs/animationQueue.js';
import { adminStorageRouter } from './routes/adminStorageRoutes.js';
import { animationRouter } from './routes/animationRoutes.js';
import { audioSummaryRouter } from './routes/audioSummaryRoutes.js';
import { authRouter } from './routes/authRoutes.js';
import { bookRouter } from './routes/bookRoutes.js';
import { centralLibraryRouter } from './routes/centralLibraryRoutes.js';
import { fullBookVideoRouter } from './routes/fullBookVideoRoutes.js';
import { illustrationRouter } from './routes/illustrationRoutes.js';
import { mediaRouter } from './routes/mediaRoutes.js';
import { quizRouter } from './routes/quizRoutes.js';
import {
  backfillMissingChapterTextHashes,
  recoverInterruptedJobsOnStartup,
} from './services/assetRegistryService.js';
import { backfillAudioSummaryHashes } from './services/audioSummaryEngine.js';
import { getCanonicalBookById } from './services/centralLibraryService.js';
import { startScheduledCleanupService } from './services/cleanupService.js';
import { getPublicBookDetail } from './services/publicLibraryService.js';
import { collectStorageMetrics } from './services/storageMonitorService.js';
import { getUploadedBookById } from './services/uploadedBooksService.js';

const app = express();

app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Serve locally generated animations & podcast MP3s with fast Range seeking + caching
app.use(
  '/static',
  express.static(env.outputDir, {
    acceptRanges: true,
    etag: true,
    lastModified: true,
    maxAge: '1d',
  }),
);

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'book2play-animation-engine',
    database: isDatabaseConfigured() ? 'neon-postgres' : 'unconfigured',
    llmProvider: env.llmProvider,
    textModel: env.llmModel,
    imageGenEnabled: env.imageGenEnabled,
    imageModel: env.geminiImageModel,
    ttsProvider: env.ttsProvider,
    queueMode: env.redisUrl ? 'bullmq-redis' : 'in-process',
    storageMode: env.supabaseUrl && env.supabaseServiceRoleKey ? 'supabase' : 'local',
  });
});

app.use('/api/auth', authRouter);
app.use('/api/admin/storage', adminStorageRouter);
app.use('/api/animations', animationRouter);
app.use('/api/audio-summaries', audioSummaryRouter);
app.use('/api/quizzes', quizRouter);
app.use('/api/media', mediaRouter);
app.use('/api/library', centralLibraryRouter);
app.use('/api', fullBookVideoRouter);
app.use('/api/books', bookRouter);
app.use('/api/illustrations', illustrationRouter);

initBackgroundQueue();
void initDatabase()
  .then(() => recoverInterruptedJobsOnStartup())
  .then(() =>
    backfillMissingChapterTextHashes(async (bookId, chapterId) => {
      const canonical = await getCanonicalBookById(bookId).catch(() => null);
      const canCh = canonical?.chapters.find((c) => c.chapterId === chapterId);
      if (canCh?.content) return canCh.content;
      if (bookId.startsWith('upload-')) {
        const uploaded = await getUploadedBookById(bookId).catch(() => null);
        const upCh = uploaded?.chapters.find((c) => c.id === chapterId);
        if (upCh?.content) return upCh.content;
      }
      const pub = await getPublicBookDetail(bookId).catch(() => null);
      const pubCh = pub?.chapters?.find((c) => c.id === chapterId);
      return pubCh?.content ?? null;
    }),
  )
  .then(() => backfillAudioSummaryHashes())
  .catch((err) => {
    console.warn('[Book2Play Server] Startup DB/recovery warning:', err);
  });
startScheduledCleanupService({
  onAfterCycle: async () => {
    await collectStorageMetrics({ recordSnapshot: true });
  },
});

app.listen(env.port, '0.0.0.0', () => {
  console.log(`[Book2Play Server] Listening on http://0.0.0.0:${env.port}`);
});
