import { getAnimationApiBase } from './animationApi';

export type AudioSummaryJobStatus =
  | 'pending'
  | 'analyzing_book'
  | 'writing_script'
  | 'quality_check'
  | 'synthesizing_audio'
  | 'mastering_audio'
  | 'completed'
  | 'failed';

export interface PodcastVoiceOption {
  id: string;
  label: string;
  accent: string;
  description: string;
}

export const DEFAULT_PODCAST_VOICES: PodcastVoiceOption[] = [
  {
    id: 'en-US-AndrewNeural',
    label: 'Andrew',
    accent: 'US • Warm Host',
    description: 'Calm, conversational educational podcast narrator',
  },
  {
    id: 'en-US-AvaNeural',
    label: 'Ava',
    accent: 'US • Engaging Educator',
    description: 'Warm, articulate storytelling cadence',
  },
  {
    id: 'en-GB-RyanNeural',
    label: 'Ryan',
    accent: 'UK • Scholar',
    description: 'Crisp British documentary-style narrator',
  },
  {
    id: 'en-GB-SoniaNeural',
    label: 'Sonia',
    accent: 'UK • Studio Host',
    description: 'Clear, refined audiobook delivery',
  },
];

export interface AudioSummarySection {
  id:
    | 'opening'
    | 'central_message'
    | 'important_ideas'
    | 'real_life_application'
    | 'biggest_takeaways'
    | 'listeners_challenge';
  partNumber: number;
  title: string;
  targetDurationLabel: string;
  narrationText: string;
  wordCount: number;
  startSeconds?: number;
  endSeconds?: number;
  durationSeconds?: number;
}

export interface BookAudioSummary {
  metadata: {
    bookTitle: string;
    author: string;
    summaryTitle: string;
    shortDescription: string;
    category: string;
    estimatedDurationMinutes: number;
    actualWordCount: number;
    learningOutcomes: string[];
  };
  sections: AudioSummarySection[];
  fullNarrationScript: string;
  ssmlScript: string;
  keyTakeaways: string[];
  practicalChallenge: {
    title: string;
    action: string;
    timeframe: string;
    reflectionPrompt: string;
  };
  pronunciationNotes: Array<{ term: string; guidance: string }>;
  qualityReport: {
    wordCount: number;
    estimatedDurationMinutes: number;
    completeBookAvailable: boolean;
    sourceLimitations: string;
    passedQualityChecklist: boolean;
    checklistNotes: string[];
  };
}

export interface AudioSummaryResultPayload {
  bookId: string;
  audioUrl: string;
  durationSeconds: number;
  voice: string;
  llmProvider: string;
  ttsProvider: string;
  createdAt: string;
  summary: BookAudioSummary;
}

export interface AudioSummaryJobResponse {
  jobId: string;
  bookId: string;
  status: AudioSummaryJobStatus;
  progress: number;
  voice: string;
  error?: string;
  result?: AudioSummaryResultPayload;
  createdAt: string;
  updatedAt: string;
}

export function resolveAudioUrl(audioUrl: string): string {
  if (/^https?:\/\//i.test(audioUrl)) return audioUrl;
  const base = getAnimationApiBase();
  return `${base}${audioUrl.startsWith('/') ? '' : '/'}${audioUrl}`;
}

async function fetchJson<T>(url: string, options: RequestInit = {}, timeoutMs = 20000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string })?.error || `Request failed (${res.status})`);
    }
    return data as T;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(
        `Timed out connecting to Book2Play server (${getAnimationApiBase()}). Make sure the backend is running on the same Wi-Fi.`,
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function findExistingAudioSummary(
  bookId: string,
  authToken?: string | null,
): Promise<AudioSummaryJobResponse | null> {
  try {
    const base = getAnimationApiBase();
    const headers: Record<string, string> = {};
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const data = await fetchJson<{ job: AudioSummaryJobResponse | null }>(
      `${base}/api/audio-summaries/book/${encodeURIComponent(bookId)}`,
      { headers },
      8000,
    );
    return data.job || null;
  } catch {
    return null;
  }
}

export async function startAudioSummaryGeneration(
  params: {
    bookId: string;
    bookTitle?: string;
    author?: string;
    category?: string;
    synopsis?: string;
    customContent?: string;
    voice?: string;
    forceRegenerate?: boolean;
  },
  authToken?: string | null,
): Promise<{ job: AudioSummaryJobResponse; deduplicated: boolean }> {
  const base = getAnimationApiBase();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  return fetchJson<{ job: AudioSummaryJobResponse; deduplicated: boolean }>(
    `${base}/api/audio-summaries/generate`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    },
    20000,
  );
}

export async function fetchAudioSummaryJobStatus(
  jobId: string,
): Promise<AudioSummaryJobResponse> {
  const base = getAnimationApiBase();
  const data = await fetchJson<{ job: AudioSummaryJobResponse }>(
    `${base}/api/audio-summaries/jobs/${encodeURIComponent(jobId)}`,
    {},
    12000,
  );
  return data.job;
}
