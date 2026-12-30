import { env } from '../config/env.js';
import { AUDIO_SUMMARY_SYSTEM_PROMPT } from '../prompts/audioSummaryPrompt.js';
import {
  BookAudioSummary,
  validateAndFinalizeAudioSummary,
} from '../schemas/audioSummarySchema.js';
import { generateGeminiJsonContent } from './geminiClient.js';

export interface AudioSummaryChapterInput {
  number: number;
  title: string;
  content: string;
}

export interface AnalyzeBookForAudioInput {
  bookId: string;
  bookTitle: string;
  author: string;
  category: string;
  synopsis?: string;
  chapters: AudioSummaryChapterInput[];
  completeBookAvailable: boolean;
  sourceDescription: string;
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

/**
 * Prepares a whole-book digest covering introduction, middle chapters, and conclusion
 * within a clean ~55,000 character budget so the LLM genuinely grasps the entire book
 * rather than only reading Chapter 1.
 */
function buildWholeBookContext(input: AnalyzeBookForAudioInput): {
  contextText: string;
  totalSourceWords: number;
  chaptersIncluded: number;
  truncatedNote: string;
} {
  const MAX_CHARS = 56000;
  const chapters = input.chapters.filter((c) => c.content && c.content.trim().length > 0);
  const totalSourceWords = chapters.reduce(
    (sum, c) => sum + c.content.trim().split(/\s+/).filter(Boolean).length,
    0,
  );

  const rawFull = chapters
    .map((c) => `--- CHAPTER ${c.number}: ${c.title} ---\n${c.content.trim()}`)
    .join('\n\n');

  if (rawFull.length <= MAX_CHARS) {
    return {
      contextText: rawFull,
      totalSourceWords,
      chaptersIncluded: chapters.length,
      truncatedNote: input.completeBookAvailable
        ? 'None — full supplied book text analyzed across all chapters.'
        : `Partial source only (${input.sourceDescription}; ${chapters.length} section(s), ${totalSourceWords.toLocaleString()} words supplied).`,
    };
  }

  // Evenly allocate character budget across ALL chapters so beginning, middle, and ending are all represented
  const perChapterBudget = Math.max(900, Math.floor(MAX_CHARS / Math.max(1, chapters.length)));
  const sampled = chapters
    .map((c) => {
      const text = c.content.trim();
      if (text.length <= perChapterBudget) {
        return `--- CHAPTER ${c.number}: ${c.title} ---\n${text}`;
      }
      const headLen = Math.floor(perChapterBudget * 0.65);
      const tailLen = Math.floor(perChapterBudget * 0.3);
      return `--- CHAPTER ${c.number}: ${c.title} (representative excerpt of ${text.length} chars) ---\n${text.slice(0, headLen)}\n[...]\n${text.slice(-tailLen)}`;
    })
    .join('\n\n');

  return {
    contextText: sampled.slice(0, MAX_CHARS + 2000),
    totalSourceWords,
    chaptersIncluded: chapters.length,
    truncatedNote: input.completeBookAvailable
      ? `Long book (${chapters.length} chapters, ~${totalSourceWords.toLocaleString()} words): representative sections from all ${chapters.length} chapters were analyzed end-to-end.`
      : `Partial source only (${input.sourceDescription}).`,
  };
}

async function callGeminiAudioSummary(systemPrompt: string, userPrompt: string): Promise<string> {
  return generateGeminiJsonContent({
    systemPrompt,
    userPrompt,
    temperature: 0.45,
    maxOutputTokens: 8192,
    callerLabel: 'audioSummaryAnalyzer',
  });
}

async function callOpenAiAudioSummary(systemPrompt: string, userPrompt: string): Promise<string> {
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
      temperature: 0.45,
      max_tokens: 8192,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI API error (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as any;
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('OpenAI returned empty content');
  return content;
}

async function callAnthropicAudioSummary(systemPrompt: string, userPrompt: string): Promise<string> {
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
      max_tokens: 8192,
      temperature: 0.45,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    }),
  });
  if (!res.ok) {
    throw new Error(`Anthropic API error (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as any;
  const content = data?.content?.[0]?.text;
  if (!content) throw new Error('Anthropic returned empty content');
  return content;
}

async function callActiveLlm(provider: 'openai' | 'gemini' | 'anthropic', userPrompt: string): Promise<string> {
  if (provider === 'openai') return callOpenAiAudioSummary(AUDIO_SUMMARY_SYSTEM_PROMPT, userPrompt);
  if (provider === 'gemini') return callGeminiAudioSummary(AUDIO_SUMMARY_SYSTEM_PROMPT, userPrompt);
  return callAnthropicAudioSummary(AUDIO_SUMMARY_SYSTEM_PROMPT, userPrompt);
}

/**
 * Fallback builder when LLM_PROVIDER=mock so local offline testing still works cleanly
 * without fabricating quotes or stats.
 */
function buildMockAudioSummary(
  input: AnalyzeBookForAudioInput,
  totalSourceWords: number,
  truncatedNote: string,
): BookAudioSummary {
  const chTitles = input.chapters.slice(0, 6).map((c) => c.title);
  const firstSnippet = (input.chapters[0]?.content || input.synopsis || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);

  const mockJson = {
    metadata: {
      bookTitle: input.bookTitle,
      author: input.author,
      summaryTitle: `Inside ${input.bookTitle}: Essential Ideas & Everyday Practice`,
      shortDescription: `A structured educational audio walkthrough of ${input.bookTitle} by ${input.author}, unpacking its central themes and practical habits.`,
      category: input.category,
      learningOutcomes: [
        `Understand the core thesis and recurring principles of ${input.bookTitle}`,
        'Connect the key chapters into one coherent practical framework',
        'Apply the book’s central ideas to everyday decisions and habits',
      ],
    },
    sections: [
      {
        id: 'opening',
        partNumber: 1,
        title: 'The Opening',
        targetDurationLabel: '45–60 sec',
        narrationText: `Have you ever finished a busy week wondering why your best intentions still slip away under pressure? That question sits right at the heart of ${input.bookTitle}, written by ${input.author}. Across ${input.chapters.length} supplied section${input.chapters.length === 1 ? '' : 's'}, this work explores ${input.category.toLowerCase()} from the ground up and asks how clearer principles can reshape daily action. Over the next several minutes, we are going to unpack its central argument and translate its ideas into something you can actually use today.`,
      },
      {
        id: 'central_message',
        partNumber: 2,
        title: 'The Central Message',
        targetDurationLabel: '1–2 min',
        narrationText: `At its core, ${input.bookTitle} argues that lasting results rarely come from luck or one dramatic burst of effort. Instead, they grow out of consistent mental models and deliberate daily choices.\n\nIn the supplied text, ${input.author} frames this right from the start: ${firstSnippet || 'clear thinking and repeatable habits compound quietly over time.'} Keep that lens in mind as we move through the major ideas.`,
      },
      {
        id: 'important_ideas',
        partNumber: 3,
        title: 'The Most Important Ideas',
        targetDurationLabel: '8–9 min',
        narrationText: `Now, here is where things become interesting. Looking across the supplied chapters, including ${chTitles.join(', ') || 'the opening chapter'}, several connected principles stand out.\n\nFirst is clarity of fundamentals. Before optimizing tactics, you need to see clearly what actually drives outcomes and what is mere noise. When people skip this step, they work harder in the wrong direction.\n\nSecond is steady execution over intensity. Small, disciplined adjustments repeated day after day outperform sporadic sprints. Think about how compounding works in skill building, leadership, or study: the earliest improvements feel invisible until a threshold is crossed.\n\nThird is reflection and feedback. Without pausing to inspect what worked and what drifted off course, even good strategies decay. Building a simple review loop keeps your habits aligned with your larger goals.`,
      },
      {
        id: 'real_life_application',
        partNumber: 4,
        title: 'Real-Life Application',
        targetDurationLabel: '2 min',
        narrationText: `Let us look at a practical illustrative example designed to bring these ideas to life. Imagine someone trying to improve their focus at work while juggling constant messages. Rather than promising to overhaul their entire schedule overnight, they apply the book's philosophy by protecting one focused thirty-minute block each morning and reviewing what distracted them at the end of the day.\n\nIn a second illustrative scenario, consider a student or team leader preparing for a high-stakes presentation. Breaking preparation into small daily rehearsals removes panic and builds genuine composure before the moment arrives.`,
      },
      {
        id: 'biggest_takeaways',
        partNumber: 5,
        title: 'The Biggest Takeaways',
        targetDurationLabel: '1 min',
        narrationText: `So, what should you carry forward from ${input.bookTitle}? First, anchor your effort in clear principles rather than reacting to every distraction. Second, trust small, repeatable systems over dramatic one-time promises. And third, pair action with honest daily reflection so every week makes you sharper than the last.`,
      },
      {
        id: 'listeners_challenge',
        partNumber: 6,
        title: "The Listener's Challenge",
        targetDurationLabel: '45–60 sec',
        narrationText: `Before you move on with your day, try one small experiment. Pick a single recurring decision or habit connected to ${input.bookTitle} and write down one two-minute improvement you will practice every day for the next seven days. Big transformations almost always begin with one deliberate step taken while the insight is still fresh.`,
      },
    ],
    keyTakeaways: [
      `Anchor decisions in the core fundamentals highlighted across ${input.bookTitle}.`,
      'Favor repeatable daily systems and steady compounding over sporadic bursts of willpower.',
      'Use regular reflection loops to catch drift early and reinforce effective habits.',
    ],
    practicalChallenge: {
      title: 'One Deliberate 7-Day Adjustment',
      action: `Choose one daily routine connected to ${input.bookTitle} and practice a specific two-minute improvement at the same time each day for seven days.`,
      timeframe: 'This week',
      reflectionPrompt: 'Which single habit or principle from this book would create the biggest ripple effect if you practiced it consistently for one week?',
    },
    pronunciationNotes: [
      { term: input.author, guidance: 'Pronounce clearly with natural pause before continuing.' },
    ],
    qualityReport: {
      completeBookAvailable: input.completeBookAvailable,
      sourceLimitations: `Generated in local mock mode (${totalSourceWords} source words). Enable GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY in server/.env for full 1,800–2,100 word podcast generation. ${truncatedNote}`,
      passedQualityChecklist: false,
      checklistNotes: [
        'Local mock preview generated because LLM_PROVIDER=mock.',
        'Switch LLM_PROVIDER to gemini, openai, or anthropic for full 15-minute podcast depth.',
      ],
    },
  };

  return validateAndFinalizeAudioSummary(mockJson, {
    completeBookAvailable: input.completeBookAvailable,
    defaultLimitations: truncatedNote,
  });
}

export async function generateBookAudioSummaryScript(
  input: AnalyzeBookForAudioInput,
  onStage?: (stage: 'analyzing_book' | 'writing_script' | 'quality_check') => void,
): Promise<{
  summary: BookAudioSummary;
  providerUsed: string;
}> {
  if (!input.chapters || input.chapters.length === 0) {
    throw new Error('No book content or chapters available to summarize.');
  }

  onStage?.('analyzing_book');
  const { contextText, totalSourceWords, chaptersIncluded, truncatedNote } =
    buildWholeBookContext(input);

  const provider = input.forceMock ? 'mock' : env.llmProvider;
  if (provider === 'mock') {
    onStage?.('writing_script');
    const summary = buildMockAudioSummary(input, totalSourceWords, truncatedNote);
    onStage?.('quality_check');
    return { summary, providerUsed: 'mock-podcast-builder' };
  }

  onStage?.('writing_script');
  const wordTargetInstruction =
    input.completeBookAvailable && totalSourceWords >= 2500
      ? 'The full book is supplied below. Target 1,850 to 2,100 total spoken words across the 6 narration sections (~15 minutes at 130 wpm). Make Part 3 (important_ideas) deeply educational (~1,050–1,250 words) covering 4 to 7 major ideas with smooth spoken transitions.'
      : `Note: Only partial material is supplied (${chaptersIncluded} section(s), ~${totalSourceWords} source words, ${input.sourceDescription}). Set qualityReport.completeBookAvailable to false, honestly explain the limitation in qualityReport.sourceLimitations, NEVER invent or pretend to have read unsupplied chapters, and write the richest, clearest educational podcast script supported by the supplied text (expanding teaching explanations & clearly-labeled original illustrative examples where genuinely helpful).`;

  const userPrompt = [
    `BOOK TITLE: ${input.bookTitle}`,
    `AUTHOR: ${input.author}`,
    `CATEGORY: ${input.category}`,
    input.synopsis ? `SYNOPSIS: ${input.synopsis}` : '',
    `SOURCE COVERAGE: ${input.completeBookAvailable ? 'Full book supplied' : 'Partial source'} (${chaptersIncluded} section(s), ~${totalSourceWords.toLocaleString()} words). ${input.sourceDescription}`,
    '',
    `LENGTH & HONESTY INSTRUCTION: ${wordTargetInstruction}`,
    '',
    'SUPPLIED BOOK CONTENT:',
    contextText,
  ]
    .filter(Boolean)
    .join('\n');

  const rawFirst = await callActiveLlm(provider, userPrompt);
  let parsedFirst: unknown;
  try {
    parsedFirst = JSON.parse(extractJsonString(rawFirst));
  } catch (err: any) {
    throw new Error(`AI returned malformed JSON for audio summary: ${err?.message || String(err)}`);
  }

  let finalized = validateAndFinalizeAudioSummary(parsedFirst, {
    completeBookAvailable: input.completeBookAvailable,
    defaultLimitations: truncatedNote,
  });

  onStage?.('quality_check');

  // Automatic quality-control depth pass: if full book was supplied (>= 2,500 words)
  // but the draft fell short of ~1,450 spoken words, run 1 targeted expansion pass
  if (input.completeBookAvailable && totalSourceWords >= 2500 && finalized.metadata.actualWordCount < 1450) {
    console.log(
      `[audioSummaryAnalyzer] Draft was ${finalized.metadata.actualWordCount} words; running 1 quality expansion pass to reach ~1,850–2,050 words.`,
    );
    const expandPrompt = [
      `Your first draft of the 15-minute Book2Play educational podcast for "${input.bookTitle}" by ${input.author} was ${finalized.metadata.actualWordCount} spoken words (~${finalized.metadata.estimatedDurationMinutes} min), which is too short for our 15-minute target (1,800–2,100 words).`,
      'Deepen the script into a full 1,850–2,050 word spoken podcast episode WITHOUT padding or repetition:',
      '- Expand Part 3 (important_ideas) to ~1,100–1,250 spoken words by thoroughly teaching 5–6 major ideas from across the book with reasoning, transitions, and concrete illustrations.',
      '- Ensure Part 4 (real_life_application) is ~250–300 words with 2–3 vivid everyday examples clearly distinguishing original book examples vs illustrative scenarios.',
      '- Maintain strict TTS hygiene: zero markdown symbols, zero stage directions like [Pause] or [Music].',
      '- Return the complete updated JSON object matching the exact schema.',
      '',
      'CURRENT DRAFT JSON:',
      JSON.stringify(finalized),
    ].join('\n');

    try {
      const rawExpanded = await callActiveLlm(provider, expandPrompt);
      const parsedExpanded = JSON.parse(extractJsonString(rawExpanded));
      const expanded = validateAndFinalizeAudioSummary(parsedExpanded, {
        completeBookAvailable: input.completeBookAvailable,
        defaultLimitations: truncatedNote,
      });
      if (expanded.metadata.actualWordCount > finalized.metadata.actualWordCount) {
        finalized = expanded;
      }
    } catch (expandErr) {
      console.warn('[audioSummaryAnalyzer] Expansion pass skipped due to error:', expandErr);
    }
  }

  return { summary: finalized, providerUsed: provider };
}
