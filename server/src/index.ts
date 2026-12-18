import cors from 'cors';
import express from 'express';
import { env } from './config/env.js';
import { initBackgroundQueue } from './jobs/animationQueue.js';
import { animationRouter } from './routes/animationRoutes.js';
import { bookRouter } from './routes/bookRoutes.js';
import { illustrationRouter } from './routes/illustrationRoutes.js';

const app = express();

app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Serve locally generated animations during local dev / PoC
app.use('/static', express.static(env.outputDir));

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'book2play-animation-engine',
    llmProvider: env.llmProvider,
    textModel: env.llmModel,
    imageGenEnabled: env.imageGenEnabled,
    imageModel: env.geminiImageModel,
    ttsProvider: env.ttsProvider,
    queueMode: env.redisUrl ? 'bullmq-redis' : 'in-process',
    storageMode: env.supabaseUrl && env.supabaseServiceRoleKey ? 'supabase' : 'local',
  });
});

app.use('/api/animations', animationRouter);
app.use('/api/books', bookRouter);
app.use('/api/illustrations', illustrationRouter);

initBackgroundQueue();

app.listen(env.port, '0.0.0.0', () => {
  console.log(`[Book2Play Server] Listening on http://0.0.0.0:${env.port}`);
});
