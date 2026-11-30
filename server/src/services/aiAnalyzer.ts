import { env } from '../config/env.js';
import { SAMPLE_CHAPTER_PLAY } from '../data/sampleChapter.js';
import { SYSTEM_PROMPT } from '../prompts/systemPrompt.js';
import { ChapterPlay, validateChapterPlayJson } from '../schemas/chapterPlaySchema.js';

export interface AnalyzeChapterInput {
  bookTitle: string;
  chapterTitle: string;
  chapterContent: string;
  forceMock?: boolean;
}

function extractJsonString(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

async function callOpenAi(userPrompt: string): Promise<string> {
  if (!env.openAiApiKey) throw new Error('OPENAI_API_KEY is missing');
  const model = env.llmModel || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.openAiApiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as any;
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('OpenAI returned empty content');
  return content;
}

async function callGemini(userPrompt: string): Promise<string> {
  if (!env.geminiApiKey) throw new Error('GEMINI_API_KEY is missing');
  const model = env.llmModel || 'gemini-2.0-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: 'application/json',
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as any;
  const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!content) throw new Error('Gemini returned empty content');
  return content;
}

async function callAnthropic(userPrompt: string): Promise<string> {
  if (!env.anthropicApiKey) throw new Error('ANTHROPIC_API_KEY is missing');
  const model = env.llmModel || 'claude-3-5-haiku-latest';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': env.anthropicApiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      temperature: 0.4,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userPrompt }],
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Anthropic API error (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as any;
  const content = data?.content?.[0]?.text;
  if (!content) throw new Error('Anthropic returned empty content');
  return content;
}

export async function analyzeChapterToPlay(input: AnalyzeChapterInput): Promise<{
  play: ChapterPlay;
  providerUsed: string;
}> {
  if (!input.chapterContent || input.chapterContent.trim().length < 30) {
    throw new Error('Missing or insufficient chapter content (minimum 30 characters required).');
  }

  const provider = input.forceMock ? 'mock' : env.llmProvider;

  if (provider === 'mock') {
    const mockPlay: ChapterPlay = {
      ...SAMPLE_CHAPTER_PLAY,
      bookTitle: input.bookTitle || SAMPLE_CHAPTER_PLAY.bookTitle,
      chapterTitle: input.chapterTitle || SAMPLE_CHAPTER_PLAY.chapterTitle,
    };
    return {
      play: validateChapterPlayJson(mockPlay),
      providerUsed: 'mock',
    };
  }

  const userPrompt = `Book Title: ${input.bookTitle}\nChapter Title: ${input.chapterTitle}\n\nChapter Content:\n${input.chapterContent}`;

  let rawText: string;
  if (provider === 'openai') {
    rawText = await callOpenAi(userPrompt);
  } else if (provider === 'gemini') {
    rawText = await callGemini(userPrompt);
  } else {
    rawText = await callAnthropic(userPrompt);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(extractJsonString(rawText));
  } catch (err: any) {
    throw new Error(`AI returned malformed JSON: ${err?.message || String(err)}`);
  }

  const validated = validateChapterPlayJson(parsedJson);
  return {
    play: validated,
    providerUsed: provider,
  };
}
