import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const SERVER_ROOT = path.resolve(__dirname, '../..');
export const WORKER_DIR = path.join(SERVER_ROOT, 'worker');
export const ASSETS_DIR = path.join(SERVER_ROOT, 'assets');
export const DEFAULT_OUTPUT_DIR = path.join(SERVER_ROOT, 'output');

function resolvePythonBin(): string {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  const venvPython = path.join(WORKER_DIR, '.venv', 'bin', 'python');
  if (fs.existsSync(venvPython)) return venvPython;
  return 'python3';
}

export type LlmProvider = 'openai' | 'gemini' | 'anthropic' | 'mock';

function resolveLlmProvider(): LlmProvider {
  const explicit = process.env.LLM_PROVIDER?.toLowerCase();
  if (explicit === 'openai' || explicit === 'gemini' || explicit === 'anthropic' || explicit === 'mock') {
    return explicit;
  }
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.OPENAI_API_KEY) return 'openai';
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  return 'mock';
}

export const env = {
  port: Number(process.env.PORT || 4100),
  llmProvider: resolveLlmProvider(),
  openAiApiKey: process.env.OPENAI_API_KEY || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  llmModel: process.env.GEMINI_TEXT_MODEL || process.env.LLM_MODEL || 'gemini-3.5-flash-lite',
  // Independent image-generation configuration (Cloudflare Workers AI free tier or Google Gemini Image)
  imageGenEnabled: process.env.IMAGE_GEN_ENABLED === 'true',
  // 'fallback' = strict library-first (generate only when missing); 'hybrid' = bespoke FLUX art for key editorial beats + library vectors
  editorialSketchMode: (process.env.EDITORIAL_SKETCH_MODE === 'fallback' ? 'fallback' : 'hybrid') as
    | 'fallback'
    | 'hybrid',
  geminiImageModel: process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image',
  cloudflareAccountId: process.env.CLOUDFLARE_ACCOUNT_ID || '',
  cloudflareApiToken: process.env.CLOUDFLARE_API_TOKEN || '',
  cloudflareImageModel:
    process.env.CLOUDFLARE_IMAGE_MODEL || '@cf/black-forest-labs/flux-1-schnell',
  // Video aspect ratio: '9:16' (720x1280 NotebookLM mobile vertical) or '16:9' (1280x720)
  videoAspectRatio: (process.env.VIDEO_ASPECT_RATIO === '16:9' ? '16:9' : '9:16') as
    | '9:16'
    | '16:9',
  redisUrl: process.env.REDIS_URL || '',
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  supabaseStorageBucket: process.env.SUPABASE_STORAGE_BUCKET || 'book2play',
  supabasePublicBucket: process.env.SUPABASE_PUBLIC_BUCKET === 'true',
  ttsProvider: (process.env.TTS_PROVIDER || 'edge-tts') as 'edge-tts' | 'macos-say',
  ttsVoiceMode: (process.env.TTS_VOICE_MODE === 'multi' ? 'multi' : 'single') as 'single' | 'multi',
  ttsNarratorVoice: process.env.TTS_NARRATOR_VOICE || 'en-US-AndrewNeural',
  ffmpegBin: process.env.FFMPEG_BIN || 'ffmpeg',
  ffprobeBin: process.env.FFPROBE_BIN || 'ffprobe',
  pythonBin: resolvePythonBin(),
  assetsDir: process.env.ASSETS_DIR || ASSETS_DIR,
  outputDir: process.env.OUTPUT_DIR || DEFAULT_OUTPUT_DIR,
  // Neon PostgreSQL database & JWT auth
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'book2play-dev-jwt-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '30d',

  // Phase 3: Storage Monitoring, Cleanup Retention, Concurrency & Delivery Controls
  adminApiKey: process.env.ADMIN_API_KEY || '',
  storageBudgetMb: Number(process.env.STORAGE_BUDGET_MB || 5000),
  storageWarnPercent: Number(process.env.STORAGE_WARN_PERCENT || 80),
  tempStorageWarnMb: Number(process.env.TEMP_STORAGE_WARN_MB || 500),
  storageGrowthWarnMb24h: Number(process.env.STORAGE_GROWTH_WARN_MB_24H || 1000),
  tempFileRetentionMinutes: Number(process.env.TEMP_FILE_RETENTION_MINUTES || 30),
  cleanupIntervalMinutes: Number(process.env.CLEANUP_INTERVAL_MINUTES || 15),
  maxConcurrentFfmpeg: Math.max(1, Number(process.env.MAX_CONCURRENT_FFMPEG || 2)),
  maxConcurrentChapterJobs: Math.max(1, Number(process.env.MAX_CONCURRENT_CHAPTER_JOBS || 2)),
  maxJobRetries: Math.max(1, Number(process.env.MAX_JOB_RETRIES || 3)),
  signedUrlTtlSeconds: Math.max(300, Number(process.env.SIGNED_URL_TTL_SECONDS || 3600)),
};
