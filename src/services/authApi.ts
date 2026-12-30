import { getAnimationApiBase } from './animationApi';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  dailyMinutesGoal: number;
  selectedGoals: string[];
  selectedCategories: string[];
  createdAt?: string;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

async function authFetch<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 15000,
): Promise<T> {
  const base = getAnimationApiBase();
  const url = `${base}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        (data as { error?: string })?.error || `Request failed (${res.status})`,
      ) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    return data as T;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(
        `Timed out connecting to server (${base}). Make sure the Book2Play server is running.`,
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function registerUser(params: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthResponse> {
  return authFetch<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function loginUser(params: {
  email: string;
  password: string;
}): Promise<AuthResponse> {
  return authFetch<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchCurrentUser(token: string): Promise<{ user: AuthUser }> {
  return authFetch<{ user: AuthUser }>('/api/auth/me', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

export async function syncUserPreferences(
  token: string,
  prefs: {
    dailyMinutesGoal?: number;
    selectedGoals?: string[];
    selectedCategories?: string[];
  },
): Promise<{ user: AuthUser }> {
  return authFetch<{ user: AuthUser }>('/api/auth/preferences', {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(prefs),
  });
}
