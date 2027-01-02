import Constants from 'expo-constants';

export interface VideoNarratorVoiceOption {
  id: string;
  label: string;
  accent: string;
  description: string;
}

export const VIDEO_NARRATOR_VOICES: VideoNarratorVoiceOption[] = [
  {
    id: 'en-US-AndrewNeural',
    label: 'Andrew',
    accent: 'US • Warm Male',
    description: 'Smooth, natural male storyteller (Main Voice)',
  },
  {
    id: 'en-US-AvaNeural',
    label: 'Ava',
    accent: 'US • Warm Female',
    description: 'Clear, engaging female voice from the audio podcast',
  },
];

export const DEFAULT_VIDEO_VOICE_ID = VIDEO_NARRATOR_VOICES[0].id;

export type AnimationJobStatus =
  | 'pending'
  | 'analyzing'
  | 'generating_animation'
  | 'generating_audio'
  | 'processing_video'
  | 'uploading'
  | 'completed'
  | 'failed';

export type FullBookJobLifecycleStatus =
  | 'PENDING'
  | 'CHECKING_ASSETS'
  | 'GENERATING_CHAPTERS'
  | 'ASSEMBLING_FULL_BOOK'
  | 'SAVING_FULL_BOOK'
  | 'READY'
  | 'FAILED';

export interface ChapterLearningPlay {
  bookTitle: string;
  chapterTitle: string;
  chapterExplanation: string;
  coreMessage: string;
  importantLessons: string[];
  practicalActions: string[];
  sevenDayPlan: Array<{ day: number; title: string; task: string }>;
}

export interface ChapterReuseTelemetry {
  chapterVideoReused: boolean;
  sceneManifestReused: boolean;
  sceneImagesReusedCount: number;
  sceneImagesGeneratedCount: number;
  sceneImagesRepairedCount: number;
  audioReused: boolean;
  videoRendered: boolean;
  repairedMissingVideoObject: boolean;
}

export interface AnimationJobResponse {
  jobId: string;
  bookId: string;
  chapterId: string;
  status: AnimationJobStatus;
  lifecycleStatus?: string;
  progress: number;
  error?: string;
  reuse?: ChapterReuseTelemetry;
  result?: {
    videoAssetId?: string;
    videoUrl: string;
    probe: {
      durationSeconds: number;
      width: number;
      height: number;
    };
    reuse?: ChapterReuseTelemetry;
    play: ChapterLearningPlay;
  };
}

export interface FullBookChapterStatus {
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  status: 'REUSED' | 'PENDING' | 'GENERATING' | 'GENERATED' | 'FAILED';
  videoAssetId?: string;
  contentHash?: string;
  durationSeconds?: number;
  error?: string;
}

export interface FullBookVideoJobResponse {
  jobId: string;
  bookId: string;
  bookTitle: string;
  manifestHash: string;
  configVersion: string;
  status: FullBookJobLifecycleStatus;
  progress: number;
  totalChapters: number;
  reusedChapters: number;
  generatedChapters: number;
  completedChapters: number;
  chapterStatuses: FullBookChapterStatus[];
  error?: string;
  result?: {
    videoAssetId: string;
    bookId: string;
    bookTitle: string;
    videoUrl: string;
    manifestHash: string;
    configVersion: string;
    probe: {
      durationSeconds: number;
      width: number;
      height: number;
      fileSizeBytes?: number;
    };
    assemblyMethod: 'cached-full-book' | 'stream-copy' | 'normalized-reencode';
    reusedFullBookVideo: boolean;
    totalChapters: number;
    reusedChapters: number;
    generatedChapters: number;
    orderedChapterManifest: Array<{
      chapterOrder: number;
      chapterId: string;
      chapterTitle: string;
      videoAssetId: string;
      contentHash: string;
      durationSeconds: number;
    }>;
  };
}

export interface BookAssetStatusResponse {
  bookId: string;
  bookTitle: string;
  configVersion: string;
  totalChapters: number;
  readyChapters: number;
  missingChapters: number;
  fullBookVideoReady: boolean;
  fullBookVideo?: {
    videoAssetId: string;
    videoUrl: string;
    durationSeconds: number;
    fileSizeBytes: number;
    manifestHash: string;
  };
  activeJob?: FullBookVideoJobResponse | null;
  chapters: Array<{
    chapterId: string;
    chapterOrder: number;
    chapterTitle: string;
    ready: boolean;
    videoAssetId?: string;
    durationSeconds?: number;
    contentHash: string;
  }>;
}

export function getAnimationApiBase(): string {
  const envUrl = (process.env.EXPO_PUBLIC_ANIMATION_API_URL || '').trim().replace(/\/$/, '');
  if (envUrl.startsWith('https://')) {
    return envUrl;
  }

  const hostUri =
    Constants.expoConfig?.hostUri ||
    (Constants as any)?.manifest2?.extra?.expoGo?.debuggerHost ||
    (Constants as any)?.manifest?.debuggerHost ||
    '';
  const host = typeof hostUri === 'string' ? hostUri.split(':')[0] : '';
  if (host && /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return `http://${host}:4100`;
  }

  return envUrl || 'http://localhost:4100';
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 25000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out. Please check your connection and try again.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function resolveVideoUrl(
  videoUrl: string,
  apiBase: string = getAnimationApiBase(),
): string {
  if (videoUrl.startsWith('http://') || videoUrl.startsWith('https://')) {
    return videoUrl;
  }
  return `${apiBase.replace(/\/$/, '')}${videoUrl.startsWith('/') ? '' : '/'}${videoUrl}`;
}

function authHeaders(authToken?: string | null, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
}

export async function startChapterAnimation(
  payload: {
    bookId: string;
    chapterId: string;
    chapterOrder?: number;
    bookTitle: string;
    chapterTitle: string;
    chapterContent: string;
    voice?: string;
    forceRegenerate?: boolean;
  },
  apiBase: string = getAnimationApiBase(),
  authToken?: string | null,
): Promise<{ job: AnimationJobResponse; deduplicated: boolean }> {
  const res = await fetchWithTimeout(
    `${apiBase}/api/animations/generate`,
    {
      method: 'POST',
      headers: authHeaders(authToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    },
    15000,
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Generation request failed (${res.status})`);
  }
  return data;
}

export async function fetchAnimationJobStatus(
  jobId: string,
  apiBase: string = getAnimationApiBase(),
): Promise<AnimationJobResponse> {
  const res = await fetchWithTimeout(
    `${apiBase}/api/animations/jobs/${encodeURIComponent(jobId)}`,
    {},
    12000,
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Failed to fetch job status (${res.status})`);
  }
  return data.job;
}

/**
 * Queries the persistent Neon asset registry first (`GET /api/books/:bookId/chapters/:chapterId/video`)
 * so saved chapters remain immediately playable after closing the app or restarting the backend.
 */
export async function findExistingChapterJob(
  bookId: string,
  chapterId: string,
  apiBase: string = getAnimationApiBase(),
  authToken?: string | null,
  voice?: string,
): Promise<AnimationJobResponse | null> {
  const voiceQuery = voice ? `?voice=${encodeURIComponent(voice)}` : '';
  try {
    const res = await fetchWithTimeout(
      `${apiBase}/api/books/${encodeURIComponent(bookId)}/chapters/${encodeURIComponent(chapterId)}/video${voiceQuery}`,
      { headers: authHeaders(authToken) },
      8000,
    );
    if (res.ok) {
      const data = await res.json();
      return (data?.job as AnimationJobResponse) || null;
    }
  } catch {
    // Fall through to legacy jobs check
  }

  try {
    const res = await fetchWithTimeout(`${apiBase}/api/animations/jobs`, { headers: authHeaders(authToken) }, 6000);
    if (!res.ok) return null;
    const data = await res.json();
    const jobs: AnimationJobResponse[] = Array.isArray(data?.jobs) ? data.jobs : [];
    const matching = jobs.filter((j) => j.bookId === bookId && j.chapterId === chapterId);
    const completed = matching.find((j) => j.status === 'completed' && j.result?.videoUrl);
    if (completed) return completed;
    const active = matching.find((j) => j.status !== 'failed');
    return active || null;
  } catch {
    return null;
  }
}

export interface RenewedMediaUrlResponse {
  assetId: string;
  playbackUrl: string;
  expiresInSeconds: number;
  supportsRangeRequests: boolean;
}

/**
 * Renews a playback URL (e.g. an expired signed URL) and verifies the underlying storage object
 * still exists before returning a fresh playable URI.
 */
export async function renewMediaAssetUrl(
  assetId: string,
  authToken?: string | null,
  apiBase: string = getAnimationApiBase(),
): Promise<RenewedMediaUrlResponse | null> {
  try {
    const res = await fetchWithTimeout(
      `${apiBase}/api/media/assets/${encodeURIComponent(assetId)}/url`,
      { headers: authHeaders(authToken) },
      10000,
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.playbackUrl) return null;
    return data as RenewedMediaUrlResponse;
  } catch {
    return null;
  }
}

export async function fetchBookAssetStatus(
  bookId: string,
  apiBase: string = getAnimationApiBase(),
  authToken?: string | null,
  voice?: string,
): Promise<BookAssetStatusResponse | null> {
  const voiceQuery = voice ? `?voice=${encodeURIComponent(voice)}` : '';
  try {
    const res = await fetchWithTimeout(
      `${apiBase}/api/books/${encodeURIComponent(bookId)}/assets/status${voiceQuery}`,
      { headers: authHeaders(authToken) },
      10000,
    );
    if (!res.ok) return null;
    return (await res.json()) as BookAssetStatusResponse;
  } catch {
    return null;
  }
}

export async function fetchFullBookVideo(
  bookId: string,
  apiBase: string = getAnimationApiBase(),
  authToken?: string | null,
  voice?: string,
): Promise<{ ready: boolean; job: FullBookVideoJobResponse | null; playbackUrl: string | null }> {
  const voiceQuery = voice ? `?voice=${encodeURIComponent(voice)}` : '';
  const res = await fetchWithTimeout(
    `${apiBase}/api/books/${encodeURIComponent(bookId)}/full-video${voiceQuery}`,
    { headers: authHeaders(authToken) },
    12000,
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Failed to check full-book video (${res.status})`);
  }
  return data;
}

export async function startFullBookVideoGeneration(
  bookId: string,
  params: {
    bookTitle?: string;
    chapters?: Array<{ id: string; number: number; title: string; content: string }>;
    voice?: string;
  } = {},
  apiBase: string = getAnimationApiBase(),
  authToken?: string | null,
): Promise<{ job: FullBookVideoJobResponse; deduplicated: boolean }> {
  const res = await fetchWithTimeout(
    `${apiBase}/api/books/${encodeURIComponent(bookId)}/full-video`,
    {
      method: 'POST',
      headers: authHeaders(authToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(params),
    },
    15000,
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Unable to start full-book generation (${res.status})`);
  }
  return data;
}

export async function retryFullBookVideoGeneration(
  bookId: string,
  params: {
    bookTitle?: string;
    chapters?: Array<{ id: string; number: number; title: string; content: string }>;
    voice?: string;
  } = {},
  apiBase: string = getAnimationApiBase(),
  authToken?: string | null,
): Promise<{ job: FullBookVideoJobResponse; deduplicated: boolean }> {
  const res = await fetchWithTimeout(
    `${apiBase}/api/books/${encodeURIComponent(bookId)}/full-video/retry`,
    {
      method: 'POST',
      headers: authHeaders(authToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(params),
    },
    15000,
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Unable to retry full-book generation (${res.status})`);
  }
  return data;
}

export async function fetchFullBookVideoJob(
  jobId: string,
  apiBase: string = getAnimationApiBase(),
): Promise<FullBookVideoJobResponse> {
  const res = await fetchWithTimeout(
    `${apiBase}/api/full-video-jobs/${encodeURIComponent(jobId)}`,
    {},
    12000,
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Failed to fetch full-book job (${res.status})`);
  }
  return data.job;
}
