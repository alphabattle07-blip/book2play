import { env } from '../config/env.js';

/**
 * Lightweight priority-aware async Semaphore to bound concurrent FFmpeg processes
 * and background chapter workers so heavy jobs never exhaust server CPU/memory
 * and a large full-book build cannot starve interactive single-chapter requests.
 */
export class AsyncSemaphore {
  private active = 0;
  private readonly highPriorityQueue: Array<() => void> = [];
  private readonly normalQueue: Array<() => void> = [];

  constructor(
    public readonly name: string,
    public readonly maxConcurrent: number,
  ) {}

  get stats() {
    return {
      name: this.name,
      active: this.active,
      maxConcurrent: this.maxConcurrent,
      queuedHigh: this.highPriorityQueue.length,
      queuedNormal: this.normalQueue.length,
    };
  }

  async acquire(priority: 'high' | 'normal' = 'normal'): Promise<() => void> {
    if (this.active < this.maxConcurrent) {
      this.active += 1;
      return this.createRelease();
    }

    await new Promise<void>((resolve) => {
      if (priority === 'high') {
        this.highPriorityQueue.push(resolve);
      } else {
        this.normalQueue.push(resolve);
      }
    });

    this.active += 1;
    return this.createRelease();
  }

  private createRelease(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active = Math.max(0, this.active - 1);
      const next = this.highPriorityQueue.shift() || this.normalQueue.shift();
      if (next) {
        next();
      }
    };
  }

  async run<T>(fn: () => Promise<T>, priority: 'high' | 'normal' = 'normal'): Promise<T> {
    const release = await this.acquire(priority);
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

export const ffmpegLimiter = new AsyncSemaphore('ffmpeg', env.maxConcurrentFfmpeg);
export const chapterJobLimiter = new AsyncSemaphore('chapter-jobs', env.maxConcurrentChapterJobs);

/**
 * Determines whether an error is a recoverable transient failure (network drop,
 * rate limit, 5xx provider error, temporary Neon fetch error) vs a permanent validation error.
 */
export function isRecoverableJobError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  if (!msg) return false;
  if (
    msg.includes('simulated interruption') ||
    msg.includes('missing or insufficient') ||
    msg.includes('are required') ||
    msg.includes('not found') ||
    msg.includes('invalid ') ||
    msg.includes('no full-text chapters')
  ) {
    return false;
  }
  return (
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('fetch failed') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('enotfound') ||
    msg.includes('429') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('rate limit') ||
    msg.includes('temporarily') ||
    msg.includes('socket') ||
    msg.includes('edge-tts')
  );
}

export async function runWithRetryBackoff<T>(
  operation: (attempt: number) => Promise<T>,
  options: {
    maxAttempts?: number;
    baseDelayMs?: number;
    isRetryable?: (err: unknown) => boolean;
    onRetry?: (attempt: number, delayMs: number, err: unknown) => void;
  } = {},
): Promise<{ value: T; attempts: number }> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? env.maxJobRetries);
  const baseDelayMs = options.baseDelayMs ?? 1500;
  const checkRetryable = options.isRetryable ?? isRecoverableJobError;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const value = await operation(attempt);
      return { value, attempts: attempt };
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !checkRetryable(err)) {
        throw err;
      }
      const delayMs = Math.min(20_000, baseDelayMs * Math.pow(2, attempt - 1));
      options.onRetry?.(attempt, delayMs, err);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}
