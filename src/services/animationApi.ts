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

const DEFAULT_API_BASE = process.env.EXPO_PUBLIC_ANIMATION_API_URL || 'http://localhost:4100';

export function resolveVideoUrl(videoUrl: string, apiBase: string = DEFAULT_API_BASE): string {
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
  apiBase: string = DEFAULT_API_BASE,
): Promise<{ job: AnimationJobResponse; deduplicated: boolean }> {
  const res = await fetch(`${apiBase}/api/animations/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Generation request failed (${res.status})`);
  }
  return data;
}

export async function fetchAnimationJobStatus(
  jobId: string,
  apiBase: string = DEFAULT_API_BASE,
): Promise<AnimationJobResponse> {
  const res = await fetch(`${apiBase}/api/animations/jobs/${encodeURIComponent(jobId)}`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Failed to fetch job status (${res.status})`);
  }
  return data.job;
}
