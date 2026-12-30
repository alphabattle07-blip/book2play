import { env } from '../config/env.js';

const ACTIVE_GEMINI_TEXT_FALLBACKS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
] as const;

export interface GeminiJsonRequest {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxOutputTokens?: number;
  callerLabel?: string;
}

/**
 * Calls Google Gemini `generateContent` with JSON output using ONLY active, non-deprecated
 * Gemini 3.x models. Automatically retries transient 503/429 spikes with backoff and falls
 * through to backup active 3.x Flash models without ever letting a 404 mask a retryable 503.
 */
export async function generateGeminiJsonContent(req: GeminiJsonRequest): Promise<string> {
  if (!env.geminiApiKey) {
    throw new Error('GEMINI_API_KEY is missing');
  }

  const label = req.callerLabel || 'geminiClient';
  const configured = (env.llmModel || 'gemini-3.5-flash-lite').trim();
  const isLegacy2x = /^gemini-2\.(0|5)-/i.test(configured);

  const candidates = [
    ...(isLegacy2x ? [] : [configured]),
    ...ACTIVE_GEMINI_TEXT_FALLBACKS,
  ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

  let retryableStatus: number | null = null;
  let retryableText: string | null = null;
  let lastStatus = 500;
  let lastText = 'Unknown Gemini error';

  for (let mIdx = 0; mIdx < candidates.length; mIdx++) {
    const model = candidates[mIdx];
    const maxAttempts = mIdx === 0 ? 3 : 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: req.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
          generationConfig: {
            temperature: req.temperature ?? 0.4,
            ...(req.maxOutputTokens ? { maxOutputTokens: req.maxOutputTokens } : {}),
            responseMimeType: 'application/json',
          },
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as any;
        const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
        const content = parts
          .filter((p) => !p?.thought && typeof p?.text === 'string')
          .map((p) => p.text)
          .join('')
          .trim();
        if (content) return content;

        lastStatus = 502;
        lastText = `Gemini (${model}) returned empty content`;
        retryableStatus = 502;
        retryableText = lastText;
        break;
      }

      const body = await res.text();
      lastStatus = res.status;
      lastText = body;

      const isTransient = res.status === 503 || res.status === 429 || res.status >= 500;
      if (isTransient) {
        retryableStatus = res.status;
        retryableText = body;
      }

      if (isTransient && attempt < maxAttempts) {
        const delayMs = attempt * 1800;
        console.warn(
          `[${label}] Gemini (${model}) returned ${res.status}; retrying attempt ${attempt + 1}/${maxAttempts} in ${delayMs}ms...`,
        );
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }

      if (res.status === 404 || isTransient) {
        console.warn(
          `[${label}] Gemini (${model}) unavailable (${res.status}); switching to next active model...`,
        );
        break;
      }

      // Non-retryable client error (400 / 401 / 403)
      throw new Error(`Gemini API error (${res.status}): ${body}`);
    }
  }

  // Prefer reporting the retryable 503/429 error so outer job retry backoff still triggers
  const finalStatus = retryableStatus ?? lastStatus;
  const finalText = retryableText ?? lastText;
  throw new Error(`Gemini API error (${finalStatus}): ${finalText}`);
}
