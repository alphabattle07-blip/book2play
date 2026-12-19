import Constants from 'expo-constants';

export type AnimationJobStatus =
  | 'pending'
  | 'analyzing'
  | 'generating_animation'
  | 'generating_audio'
  | 'processing_video'
  | 'uploading'
  | 'completed'
  | 'failed';

export interface ChapterLearningPlay {
  bookTitle: string;
  chapterTitle: string;
  chapterExplanation: string;
  coreMessage: string;
  importantLessons: string[];
  practicalActions: string[];
  sevenDayPlan: Array<{ day: number; title: string; task: string }>;
}

export interface AnimationJobResponse {
  jobId: string;
  bookId: string;
  chapterId: string;
  status: AnimationJobStatus;
  progress: number;
  error?: string;
  result?: {
    videoUrl: string;
    probe: {
      durationSeconds: number;
      width: number;
      height: number;
    };
    play: ChapterLearningPlay;
  };
}

/**
 * Resolves the animation backend base URL:
 * 1. If EXPO_PUBLIC_ANIMATION_API_URL is a public HTTPS production URL, always use it.
 * 2. In Expo Go / Dev Client, auto-detect the live Mac/PC LAN IP from Metro's hostUri
 *    so changing Wi-Fi networks never breaks phone-to-backend connectivity!
 * 3. Fall back to EXPO_PUBLIC_ANIMATION_API_URL or http://localhost:4100.
 */
export function getAnimationApiBase(): string {
  const envUrl = (process.env.EXPO_PUBLIC_ANIMATION_API_URL || '').trim().replace(/\/$/, '');
  if (envUrl.startsWith('https://')) {
    return envUrl;
  }

  // Extract live dev server IP (e.g. "10.153.222.200:8081" -> "http://10.153.222.200:4100")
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
  timeoutMs = 15000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(
        `Timed out connecting to animation server (${url}). Make sure the backend is running (cd server && npm run dev) on the same Wi-Fi.`,
      );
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

export async function startChapterAnimation(
  payload: {
    bookId: string;
    chapterId: string;
    bookTitle: string;
    chapterTitle: string;
    chapterContent: string;
  },
  apiBase: string = getAnimationApiBase(),
): Promise<{ job: AnimationJobResponse; deduplicated: boolean }> {
  const res = await fetchWithTimeout(
    `${apiBase}/api/animations/generate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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

export async function findExistingChapterJob(
  bookId: string,
  chapterId: string,
  apiBase: string = getAnimationApiBase(),
): Promise<AnimationJobResponse | null> {
  try {
    const res = await fetchWithTimeout(`${apiBase}/api/animations/jobs`, {}, 6000);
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
