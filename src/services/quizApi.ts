import { getAnimationApiBase } from './animationApi';

export type QuizDifficulty = 'easy' | 'medium' | 'hard';

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  chapterReference: string;
  conceptTag: string;
}

export interface BookQuizPayload {
  bookTitle: string;
  author: string;
  quizTitle: string;
  description: string;
  difficulty: QuizDifficulty;
  scopeLabel: string;
  estimatedMinutes: number;
  questions: QuizQuestion[];
}

export interface BookQuizRecord {
  id: string;
  bookId: string;
  reusedFromBookId?: string;
  reused: boolean;
  bookContentHash: string;
  scopeKey: string;
  chapterId: string | null;
  difficulty: QuizDifficulty;
  questionCount: number;
  providerUsed: string;
  quiz: BookQuizPayload;
  createdAt: string;
}

export interface QuizAttemptRecord {
  id: string;
  userId: string;
  quizId: string;
  bookId: string;
  score: number;
  totalQuestions: number;
  percentage: number;
  completedAt: string;
}

export interface ExistingQuizResponse {
  ready: boolean;
  quiz: BookQuizRecord | null;
  bestPercentage: number | null;
  attempts: QuizAttemptRecord[];
}

async function fetchQuizJson<T>(
  url: string,
  options: RequestInit = {},
  timeoutMs = 35000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string })?.error || `Quiz request failed (${res.status})`);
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

export async function fetchExistingBookQuiz(
  bookId: string,
  authToken?: string | null,
  filters?: { chapterId?: string; difficulty?: QuizDifficulty; questionCount?: number },
): Promise<ExistingQuizResponse | null> {
  try {
    const qs = new URLSearchParams();
    if (filters?.chapterId) qs.set('chapterId', filters.chapterId);
    if (filters?.difficulty) qs.set('difficulty', filters.difficulty);
    if (filters?.questionCount) qs.set('questionCount', String(filters.questionCount));
    const query = qs.toString() ? `?${qs.toString()}` : '';

    const headers: Record<string, string> = {};
    if (authToken) headers.Authorization = `Bearer ${authToken}`;

    return await fetchQuizJson<ExistingQuizResponse>(
      `${getAnimationApiBase()}/api/quizzes/book/${encodeURIComponent(bookId)}${query}`,
      { headers },
      10000,
    );
  } catch {
    return null;
  }
}

export async function generateBookQuiz(
  params: {
    bookId: string;
    bookTitle?: string;
    author?: string;
    chapterId?: string | null;
    customContent?: string;
    difficulty?: QuizDifficulty;
    questionCount?: number;
    forceRegenerate?: boolean;
  },
  authToken?: string | null,
): Promise<BookQuizRecord> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  const data = await fetchQuizJson<{ quiz: BookQuizRecord }>(
    `${getAnimationApiBase()}/api/quizzes/generate`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    },
    45000,
  );
  return data.quiz;
}

export async function submitQuizAttempt(
  quizId: string,
  payload: {
    bookId: string;
    score: number;
    totalQuestions: number;
    answers: Array<{ questionId: string; selectedIndex: number; correct: boolean }>;
  },
  authToken?: string | null,
): Promise<{ bestPercentage: number | null; attempts: QuizAttemptRecord[] } | null> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;

    return await fetchQuizJson<{ bestPercentage: number | null; attempts: QuizAttemptRecord[] }>(
      `${getAnimationApiBase()}/api/quizzes/${encodeURIComponent(quizId)}/attempts`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      },
      12000,
    );
  } catch {
    return null;
  }
}
