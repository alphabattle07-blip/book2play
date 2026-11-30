import { Queue, Worker } from 'bullmq';
import fs from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env.js';
import { ChapterPlay } from '../schemas/chapterPlaySchema.js';
import { analyzeChapterToPlay } from '../services/aiAnalyzer.js';
import { generateHandDrawnAnimation } from '../services/animationEngine.js';
import { adaptChapterPlayToKinoDraw, AdapterLimitation } from '../services/kinodrawAdapter.js';
import { storeChapterAnimationAssets, StoredAssetSummary } from '../services/storageService.js';
import { generateMultiVoiceAudio } from '../services/ttsService.js';
import { processAndCombineVideo, VideoProbeInfo } from '../services/videoProcessor.js';

export type AnimationJobStatus =
  | 'pending'
  | 'analyzing'
  | 'generating_animation'
  | 'generating_audio'
  | 'processing_video'
  | 'uploading'
  | 'completed'
  | 'failed';

export interface GenerateChapterJobInput {
  bookId: string;
  chapterId: string;
  bookTitle: string;
  chapterTitle: string;
  chapterContent: string;
  forceMock?: boolean;
}

export interface AnimationJobRecord {
  jobId: string;
  dedupeKey: string;
  bookId: string;
  chapterId: string;
  status: AnimationJobStatus;
  progress: number;
  createdAt: string;
  updatedAt: string;
  error?: string;
  result?: {
    providerUsed: string;
    animationEngineUsed: string;
    ttsProviderUsed: string;
    videoUrl: string;
    localVideoPath: string;
    probe: VideoProbeInfo;
    storage: StoredAssetSummary;
    limitations: AdapterLimitation[];
    play: ChapterPlay;
  };
}

const jobsById = new Map<string, AnimationJobRecord>();
const activeJobByDedupeKey = new Map<string, string>();

let bullQueue: Queue | null = null;
let bullWorker: Worker | null = null;

function sanitizePathSegment(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
}

function updateJob(
  jobId: string,
  patch: Partial<Pick<AnimationJobRecord, 'status' | 'progress' | 'error' | 'result'>>,
): AnimationJobRecord {
  const existing = jobsById.get(jobId);
  if (!existing) {
    throw new Error(`Job ${jobId} not found`);
  }
  const updated: AnimationJobRecord = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  jobsById.set(jobId, updated);
  return updated;
}

export async function runAnimationPipeline(
  jobId: string,
  input: GenerateChapterJobInput,
): Promise<AnimationJobRecord> {
  const safeBookId = sanitizePathSegment(input.bookId);
  const safeChapterId = sanitizePathSegment(input.chapterId);
  const workDir = path.join(env.outputDir, safeBookId, safeChapterId);
  await fs.mkdir(workDir, { recursive: true });

  try {
    // Stage 1: AI Analysis + JSON Validation
    updateJob(jobId, { status: 'analyzing', progress: 12 });
    const { play, providerUsed } = await analyzeChapterToPlay({
      bookTitle: input.bookTitle,
      chapterTitle: input.chapterTitle,
      chapterContent: input.chapterContent,
      forceMock: input.forceMock,
    });
    await fs.writeFile(path.join(workDir, 'play.json'), JSON.stringify(play, null, 2), 'utf-8');

    // Stage 2: Dedicated JSON -> KinoDraw Adapter
    const bundle = adaptChapterPlayToKinoDraw(play);
    await fs.writeFile(path.join(workDir, 'script.md'), bundle.scriptMarkdown, 'utf-8');
    await fs.writeFile(
      path.join(workDir, 'kinodraw_manifest.json'),
      JSON.stringify(bundle, null, 2),
      'utf-8',
    );

    // Stage 3: Multi-Voice Audio Generation (generated first so scene visuals match exact audio durations)
    updateJob(jobId, { status: 'generating_audio', progress: 35 });
    const audioResult = await generateMultiVoiceAudio(bundle, workDir);

    // Stage 4: Hand-Drawn Animation Generation (KinoDraw CLI or B&W 2D sketch engine)
    updateJob(jobId, { status: 'generating_animation', progress: 60 });
    const animationResult = await generateHandDrawnAnimation(bundle, audioResult, workDir);

    // Stage 5: FFmpeg Video + Audio Processing & Validation
    updateJob(jobId, { status: 'processing_video', progress: 80 });
    const videoResult = await processAndCombineVideo(animationResult, audioResult, workDir);

    // Stage 6: Supabase Storage Upload (or local disk fallback)
    updateJob(jobId, { status: 'uploading', progress: 92 });
    const storage = await storeChapterAnimationAssets({
      bookId: input.bookId,
      chapterId: input.chapterId,
      workDir,
      finalVideoPath: videoResult.outputPath,
      narrationDir: audioResult.narrationDir,
      scenesDir: animationResult.scenesDir,
    });

    const completed = updateJob(jobId, {
      status: 'completed',
      progress: 100,
      result: {
        providerUsed,
        animationEngineUsed: animationResult.engineUsed,
        ttsProviderUsed: audioResult.providerUsed,
        videoUrl: storage.videoUrl,
        localVideoPath: videoResult.outputPath,
        probe: videoResult.probe,
        storage,
        limitations: bundle.limitations,
        play,
      },
    });

    return completed;
  } catch (err: any) {
    const message = err?.message || String(err);
    const failed = updateJob(jobId, {
      status: 'failed',
      error: message,
    });
    activeJobByDedupeKey.delete(failed.dedupeKey);
    return failed;
  }
}

export function initBackgroundQueue(): void {
  if (!env.redisUrl || bullQueue) return;

  const connection = { url: env.redisUrl };
  bullQueue = new Queue('book2play-animations', { connection });
  bullWorker = new Worker(
    'book2play-animations',
    async (job) => {
      const { jobId, input } = job.data as {
        jobId: string;
        input: GenerateChapterJobInput;
      };
      await runAnimationPipeline(jobId, input);
    },
    { connection, concurrency: 2 },
  );

  bullWorker.on('failed', (job, err) => {
    const jobId = (job?.data as any)?.jobId;
    if (jobId && jobsById.has(jobId)) {
      updateJob(jobId, { status: 'failed', error: err.message });
    }
  });
}

export async function enqueueChapterAnimationJob(
  input: GenerateChapterJobInput,
): Promise<{ job: AnimationJobRecord; deduplicated: boolean }> {
  if (!input.bookId?.trim() || !input.chapterId?.trim()) {
    throw new Error('bookId and chapterId are required.');
  }
  if (!input.chapterContent || input.chapterContent.trim().length < 30) {
    throw new Error('Missing or insufficient chapterContent.');
  }

  const dedupeKey = `${sanitizePathSegment(input.bookId)}:${sanitizePathSegment(input.chapterId)}`;
  const existingId = activeJobByDedupeKey.get(dedupeKey);
  if (existingId) {
    const existing = jobsById.get(existingId);
    if (existing && existing.status !== 'failed') {
      return { job: existing, deduplicated: true };
    }
  }

  const jobId = uuidv4();
  const now = new Date().toISOString();
  const record: AnimationJobRecord = {
    jobId,
    dedupeKey,
    bookId: input.bookId,
    chapterId: input.chapterId,
    status: 'pending',
    progress: 0,
    createdAt: now,
    updatedAt: now,
  };

  jobsById.set(jobId, record);
  activeJobByDedupeKey.set(dedupeKey, jobId);

  if (bullQueue) {
    await bullQueue.add('generate-chapter', { jobId, input }, { jobId });
  } else {
    // Non-blocking background execution for local dev without Redis
    setImmediate(() => {
      void runAnimationPipeline(jobId, input);
    });
  }

  return { job: record, deduplicated: false };
}

export function getAnimationJob(jobId: string): AnimationJobRecord | undefined {
  return jobsById.get(jobId);
}

export function listAnimationJobs(): AnimationJobRecord[] {
  return Array.from(jobsById.values());
}
