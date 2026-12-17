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

function splitIntoSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 18);
}

function clampSentence(text: string, maxChars = 175): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > 40 ? lastSpace : maxChars)}...`;
}

/**
 * Dynamic offline/no-key story builder so users can test ANY book chapter or pasted notes
 * immediately without paying for an API key. Uses the user's real chapter/notes text to build
 * 4 distinct B&W hand-drawn animated scenes, narration, dialogue, lessons, actions, and 7-day plan.
 */
function buildDynamicChapterPlay(input: AnalyzeChapterInput): ChapterPlay {
  const isAtomicDemo =
    input.bookTitle.toLowerCase().includes('atomic habits') &&
    input.chapterTitle.toLowerCase().includes('surprising power');

  if (isAtomicDemo) {
    return validateChapterPlayJson({
      ...SAMPLE_CHAPTER_PLAY,
      bookTitle: input.bookTitle,
      chapterTitle: input.chapterTitle,
    });
  }

  const sentences = splitIntoSentences(input.chapterContent);
  const safeSentences =
    sentences.length >= 4
      ? sentences
      : [
          clampSentence(input.chapterContent, 160),
          `In "${input.chapterTitle}", the author highlights a practical principle anyone can apply immediately.`,
          `When we slow down and test this idea in real situations, small disciplined choices create big outcomes.`,
          `Turning "${input.chapterTitle}" into a daily habit makes wisdom practical instead of purely theoretical.`,
        ];

  const chunkCount = 4;
  const perChunk = Math.max(1, Math.ceil(safeSentences.length / chunkCount));
  const chunks: string[] = [];
  for (let i = 0; i < chunkCount; i++) {
    const slice = safeSentences.slice(i * perChunk, (i + 1) * perChunk);
    const chosen = slice.length > 0 ? slice.slice(0, 2).join(' ') : safeSentences[i % safeSentences.length];
    chunks.push(clampSentence(chosen, 185));
  }

  const coreLead = clampSentence(safeSentences[0], 135);
  const explanation = clampSentence(safeSentences.slice(0, 3).join(' '), 340);

  const play: ChapterPlay = {
    bookTitle: input.bookTitle,
    chapterTitle: input.chapterTitle,
    chapterExplanation: explanation,
    coreMessage: coreLead,
    characters: [
      {
        name: 'Maya',
        role: 'Curious learner exploring the chapter ideas',
        visualDescription:
          'Young woman in simple black-and-white sketch style with shoulder-length hair, round glasses, and a notebook',
        personality: 'Curious, sharp, and eager to apply what she reads',
        voiceProfile: 'female_bright',
      },
      {
        name: 'Coach Leo',
        role: 'Practical mentor turning book wisdom into action',
        visualDescription:
          'Expressive mentor with short spiky hair, neat beard outline, holding chalk beside a whiteboard',
        personality: 'Warm, clear, grounded, and insightful',
        voiceProfile: 'male_energetic',
      },
    ],
    scenes: [
      {
        sceneNumber: 1,
        title: 'The Core Idea',
        durationSeconds: 18,
        backgroundDescription:
          'Clean white whiteboard with a sketched open notebook and a lightbulb icon',
        charactersPresent: ['Maya', 'Coach Leo'],
        visualActions: [
          `Maya opens ${input.bookTitle} to "${input.chapterTitle}" and underlines the opening insight`,
          'Coach Leo draws a crisp lightbulb and circles the chapter headline',
        ],
        cameraDirection: 'zoom_in',
        narration: `In ${input.bookTitle}, ${input.chapterTitle} opens with a powerful idea: ${chunks[0]}`,
        dialogue: [
          {
            character: 'Maya',
            line: `Wait—so that is what ${input.chapterTitle} is really pointing out!`,
            emotion: 'curious',
            pauseAfterSeconds: 0.4,
          },
          {
            character: 'Coach Leo',
            line: 'Exactly. Once you see this pattern clearly, you notice it everywhere.',
            emotion: 'confident',
            pauseAfterSeconds: 0.45,
          },
        ],
        animationInstructions: [
          'Sketch opening notebook and chapter title in black ink strokes',
          'Highlight key concept with hand-drawn underlines',
        ],
      },
      {
        sceneNumber: 2,
        title: 'Why It Matters',
        durationSeconds: 18,
        backgroundDescription:
          'Clean white canvas with a rising hand-drawn comparison chart showing contrast over time',
        charactersPresent: ['Coach Leo', 'Maya'],
        visualActions: [
          'Coach Leo sketches a simple upward curve contrasting deliberate action against autopilot habits',
          'Maya nods thoughtfully while jotting down a diagram in her notebook',
        ],
        cameraDirection: 'pan_right',
        narration: chunks[1],
        dialogue: [
          {
            character: 'Maya',
            line: 'Most people overlook that completely when they are rushing through the day.',
            emotion: 'thoughtful',
            pauseAfterSeconds: 0.4,
          },
          {
            character: 'Coach Leo',
            line: 'Right—awareness first, then one steady daily adjustment.',
            emotion: 'excited',
            pauseAfterSeconds: 0.45,
          },
        ],
        animationInstructions: [
          'Draw clean hand-drawn graph axes and rising ink line',
          'Add simple emphasis arrows near the turning point',
        ],
      },
      {
        sceneNumber: 3,
        title: 'The Hidden Turning Point',
        durationSeconds: 18,
        backgroundDescription:
          'Clean white table outline with a sketched melting ice cube and rising thermometer showing breakthrough momentum',
        charactersPresent: ['Maya', 'Coach Leo'],
        visualActions: [
          'Maya studies how patient consistency builds invisible momentum before a breakthrough',
          'Coach Leo points to the breakthrough threshold drawn on the whiteboard',
        ],
        cameraDirection: 'zoom_in',
        narration: chunks[2],
        dialogue: [
          {
            character: 'Maya',
            line: 'That changes how I handle tough moments—I can test this today!',
            emotion: 'excited',
            pauseAfterSeconds: 0.4,
          },
          {
            character: 'Coach Leo',
            line: 'Keep practicing it quietly and watch how quickly your results shift.',
            emotion: 'confident',
            pauseAfterSeconds: 0.45,
          },
        ],
        animationInstructions: [
          'Animate rising thermometer and clean breakthrough indicator in black ink',
        ],
      },
      {
        sceneNumber: 4,
        title: 'Put It Into Action',
        durationSeconds: 18,
        backgroundDescription:
          'Clean white canvas with a hand-drawn 4-item daily system checklist',
        charactersPresent: ['Maya', 'Coach Leo'],
        visualActions: [
          'Checkmarks appear one by one beside Maya’s simple action plan',
          'Both characters give an encouraging nod beside the takeaway summary',
        ],
        cameraDirection: 'zoom_out',
        narration: `${chunks[3]} Reading is only step one—turning this insight into a tiny daily action is where real mastery begins.`,
        dialogue: [
          {
            character: 'Maya',
            line: `I am starting Day One of my ${input.chapterTitle} action plan right now.`,
            emotion: 'confident',
            pauseAfterSeconds: 0.45,
          },
        ],
        animationInstructions: [
          'Draw checklist ticks appearing sequentially on the whiteboard',
        ],
      },
    ],
    importantLessons: [
      clampSentence(chunks[0], 130),
      clampSentence(chunks[1], 130),
      clampSentence(chunks[2], 130),
    ],
    practicalActions: [
      `Write one 1-sentence summary of "${input.chapterTitle}" in your own words today.`,
      `Identify one real situation this week where you can apply the lesson from ${input.bookTitle}.`,
      'Spend 5 minutes tonight reflecting on what worked and what felt challenging.',
      'Explain the core message of this chapter to a friend or write a short note to reinforce memory.',
      'Turn the main insight into a repeatable 2-minute daily check-in for the next 7 days.',
    ],
    sevenDayPlan: [
      {
        day: 1,
        title: 'Capture the Core Idea',
        task: `Re-read the takeaway from "${input.chapterTitle}" and write down why it matters to you right now.`,
      },
      {
        day: 2,
        title: 'Spot the Trigger',
        task: 'Notice one moment today where your old autopilot habit shows up.',
      },
      {
        day: 3,
        title: 'First Small Experiment',
        task: `Apply one tiny move inspired by ${input.bookTitle} in a low-stakes situation today.`,
      },
      {
        day: 4,
        title: 'Adjust & Refine',
        task: 'Write down one thing that worked well yesterday and one detail you want to improve.',
      },
      {
        day: 5,
        title: 'Teach It Back',
        task: 'Summarize the 3 lessons from this chapter aloud in under 60 seconds.',
      },
      {
        day: 6,
        title: 'Stress-Test Under Pressure',
        task: 'Practice the principle during the busiest or most challenging moment of your day.',
      },
      {
        day: 7,
        title: 'Lock In Your Habit',
        task: 'Review your 7-day progress and decide how you will keep using this idea next week.',
      },
    ],
  };

  return validateChapterPlayJson(play);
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
  const model = env.llmModel || 'gemini-2.5-flash';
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
    return {
      play: buildDynamicChapterPlay(input),
      providerUsed: 'local-dynamic-story-builder',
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
