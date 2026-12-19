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

const TOPIC_STOPWORDS = new Set([
  'about', 'after', 'again', 'against', 'almost', 'alone', 'along', 'already', 'always', 'among',
  'another', 'because', 'before', 'being', 'between', 'could', 'every', 'first', 'found', 'great',
  'having', 'himself', 'herself', 'itself', 'might', 'never', 'nothing', 'other', 'people', 'place',
  'really', 'should', 'since', 'small', 'something', 'still', 'their', 'there', 'these', 'thing',
  'things', 'think', 'those', 'though', 'three', 'through', 'under', 'until', 'where', 'which',
  'while', 'without', 'would', 'shall', 'ought', 'thereof', 'herein', 'unto', 'from', 'with',
  'that', 'this', 'have', 'were', 'been', 'will', 'what', 'when', 'your', 'into', 'more', 'most',
  'only', 'over', 'such', 'than', 'them', 'then', 'they', 'very', 'also', 'chapter', 'book', 'author',
  'must', 'seem', 'based', 'able', 'using', 'know', 'even', 'make', 'made', 'when', 'hence', 'either', 'vital', 'laying',
]);

interface BookThemeProfile {
  theme: string;
  characters: ChapterPlay['characters'];
  sceneVisuals: [string, string, string, string];
  sceneInstructions: [string[], string[], string[], string[]];
  sceneTitles: [string, string, string, string];
}

function extractChapterKeywords(text: string, limit = 8): string[] {
  const counts = new Map<string, number>();
  const words = text
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !TOPIC_STOPWORDS.has(w));

  for (const w of words) {
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([w]) => w);
}

function toTitleWord(w: string): string {
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : 'Insight';
}

function pickThemeProfile(bookTitle: string, chapterTitle: string, chapterContent: string): BookThemeProfile {
  const combined = `${bookTitle} ${chapterTitle} ${chapterContent.slice(0, 2000)}`.toLowerCase();
  const topWords = extractChapterKeywords(`${chapterTitle} ${chapterContent}`, 8);
  const w0 = topWords[0] || 'wisdom';
  const w1 = topWords[1] || 'discipline';
  const w2 = topWords[2] || 'clarity';
  const w3 = topWords[3] || 'action';

  // Philosophy / Stoicism / Meditations / Ethics / Republic
  if (/\b(meditation|stoic|aurelius|virtue|soul|reason|philosophy|plato|aristotle|seneca|epictetus|temper|gratitude|grandfather|duty)\b/.test(combined)) {
    return {
      theme: 'philosophy',
      characters: [
        {
          name: 'Marcus',
          role: 'Stoic philosopher reflecting on inner character',
          visualDescription: 'Thoughtful bearded philosopher with calm eyes and coat',
          personality: 'Composed, reflective, principled',
          voiceProfile: 'male_warm',
        },
        {
          name: 'Claire',
          role: 'Modern reader questioning how ancient wisdom applies today',
          visualDescription: 'Sharp modern student with notebook and glasses',
          personality: 'Curious, analytical, practical',
          voiceProfile: 'female_bright',
        },
      ],
      sceneTitles: [
        `The Foundation of ${toTitleWord(w0)}`,
        `Three Pillars of ${toTitleWord(w1)}`,
        `Impulse vs. ${toTitleWord(w2)}`,
        `Daily Stoic Practice`,
      ],
      sceneVisuals: [
        `ancient marble column pillar and open scroll representing ${w0} and inner stillness`,
        `balanced justice scale and stoic shield illustrating ${w1} and self-mastery`,
        `stormy mountain peak and calm compass contrasting chaos against ${w2}`,
        `vintage hourglass clock and open journal for daily ${w3}`,
      ],
      sceneInstructions: [
        [`Draw marble column and ${w0} scroll motif`],
        [`Draw three-pillar temple of ${w0}, ${w1}, and ${w2}`],
        [`Contrast turbulent wave against calm shield and compass`],
        [`Draw journal and hourglass daily reflection plan`],
      ],
    };
  }

  // Strategy / War / Power / Leadership / History (Art of War, The Prince, 48 Laws)
  if (/\b(war|army|battle|strategy|enemy|general|prince|kingdom|power|throne|castle|victory|terrain|troops|fortune|ruler|law)\b/.test(combined)) {
    return {
      theme: 'strategy',
      characters: [
        {
          name: 'David',
          role: 'Ambitious strategist studying decisive moves',
          visualDescription: 'Focused strategist in sharp blazer with map',
          personality: 'Sharp, observant, driven',
          voiceProfile: 'male_energetic',
        },
        {
          name: 'Marcus',
          role: 'Seasoned advisor revealing hidden patterns of leverage',
          visualDescription: 'Calm bearded advisor with wise gaze',
          personality: 'Measured, strategic, incisive',
          voiceProfile: 'male_warm',
        },
      ],
      sceneTitles: [
        `Reading the ${toTitleWord(w0)}`,
        `Pillars of ${toTitleWord(w1)}`,
        `Blind Force vs. ${toTitleWord(w2)}`,
        `The Strategic Playbook`,
      ],
      sceneVisuals: [
        `medieval castle fortress and strategy chess piece showing ${w0}`,
        `navigation compass and battle map illustrating ${w1} and positioning`,
        `crossed sword and protective shield contrasting reckless attack against ${w2}`,
        `royal crown and telescope highlighting foresight and ${w3}`,
      ],
      sceneInstructions: [
        [`Draw castle tower and chess strategy motif for ${w0}`],
        [`Build strategic pillar diagram around ${w1}`],
        [`Compare force vs leverage using shield and compass`],
        [`Map 3-step tactical checklist with crown and telescope`],
      ],
    };
  }

  // Finance / Business / Wealth / Economics (Wealth of Nations, Rich Dad, Think & Grow Rich)
  if (/\b(money|wealth|gold|coin|market|labor|trade|capital|price|profit|business|economy|bank|income|asset|value|invest)\b/.test(combined)) {
    return {
      theme: 'wealth',
      characters: [
        {
          name: 'David',
          role: 'Builder learning how value compounds',
          visualDescription: 'Young businessman in collared shirt and tie',
          personality: 'Ambitious, pragmatic, curious',
          voiceProfile: 'male_energetic',
        },
        {
          name: 'Claire',
          role: 'Sharp economist explaining real leverage',
          visualDescription: 'Confident analyst in clean blazer',
          personality: 'Clear, structured, insightful',
          voiceProfile: 'female_calm',
        },
      ],
      sceneTitles: [
        `The Engine of ${toTitleWord(w0)}`,
        `Pillars of ${toTitleWord(w1)}`,
        `Illusion vs. Real ${toTitleWord(w2)}`,
        `Compounding in Practice`,
      ],
      sceneVisuals: [
        `office building and stacked coins illustrating ${w0} and value creation`,
        `rising financial bar chart and briefcase showing ${w1}`,
        `balanced bank vault scale contrasting short-term hype against ${w2}`,
        `launching rocket and calendar symbolizing steady ${w3}`,
      ],
      sceneInstructions: [
        [`Sketch city building and coin motif for ${w0}`],
        [`Draw wealth pillars and rising growth chart`],
        [`Compare spending trap against asset building`],
        [`Draw rocket and 3-step compounding blueprint`],
      ],
    };
  }

  // Literature / Psychology / Relationships / Classics / Science / General
  return {
    theme: 'narrative',
    characters: [
      {
        name: 'Sam',
        role: 'Perceptive storyteller uncovering hidden human patterns',
        visualDescription: 'Friendly learner with curly hair and notebook',
        personality: 'Warm, perceptive, engaging',
        voiceProfile: 'male_warm',
      },
      {
        name: 'Claire',
        role: 'Curious analyst connecting ideas to real life',
        visualDescription: 'Expressive thinker with bright eyes',
        personality: 'Sharp, empathetic, clear',
        voiceProfile: 'female_bright',
      },
    ],
    sceneTitles: [
      `Inside ${toTitleWord(w0)}`,
      `The Architecture of ${toTitleWord(w1)}`,
      `Surface vs. ${toTitleWord(w2)}`,
      `Applying ${toTitleWord(w3)}`,
    ],
    sceneVisuals: [
      `${w0} key and open book unlocking the chapter world of ${bookTitle}`,
      `${w1} bridge and tree illustrating deep connection and growth`,
      `${w2} magnifying glass and heart revealing hidden human motives`,
      `${w3} lantern and mountain path guiding daily mastery`,
    ],
    sceneInstructions: [
      [`Sketch ${w0} book and key editorial motif`],
      [`Build three-pillar concept temple of ${w0}, ${w1}, and ${w2}`],
      [`Compare misconception against clear insight with magnifying glass`],
      [`Draw mountain trail and 3-step action roadmap`],
    ],
  };
}

/**
 * Dynamic chapter-aware story builder: extracts real domain keywords, theme, visual metaphors,
 * and distinct concepts directly from ANY book chapter or pasted notes so every book produces
 * genuinely distinct NotebookLM-style visuals even before a Gemini API key is configured.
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
          `In "${input.chapterTitle}", ${input.bookTitle} uncovers a foundational principle worth examining closely.`,
          `When tested against real counterexamples, the deeper structure behind this idea becomes unmistakable.`,
          `Applying "${input.chapterTitle}" deliberately turns abstract insight into repeatable daily judgment.`,
        ];

  const chunkCount = 4;
  const perChunk = Math.max(1, Math.ceil(safeSentences.length / chunkCount));
  const chunks: string[] = [];
  for (let i = 0; i < chunkCount; i++) {
    const slice = safeSentences.slice(i * perChunk, (i + 1) * perChunk);
    const chosen = slice.length > 0 ? slice.slice(0, 2).join(' ') : safeSentences[i % safeSentences.length];
    chunks.push(clampSentence(chosen, 175));
  }

  const profile = pickThemeProfile(input.bookTitle, input.chapterTitle, input.chapterContent);
  const leadChar = profile.characters[0].name;
  const secondChar = profile.characters[1].name;

  const coreLead = clampSentence(safeSentences[0], 135);
  const explanation = clampSentence(safeSentences.slice(0, 3).join(' '), 340);

  const play: ChapterPlay = {
    bookTitle: input.bookTitle,
    chapterTitle: input.chapterTitle,
    chapterExplanation: explanation,
    coreMessage: coreLead,
    characters: profile.characters,
    scenes: [
      {
        sceneNumber: 1,
        title: profile.sceneTitles[0],
        durationSeconds: 18,
        backgroundDescription: profile.sceneVisuals[0],
        charactersPresent: [leadChar, secondChar],
        visualActions: [
          `${leadChar} explores ${profile.sceneTitles[0]} from ${input.bookTitle}`,
          `${secondChar} frames the core metaphor on textured whiteboard paper`,
        ],
        cameraDirection: 'zoom_in',
        narration: `In ${input.bookTitle}, ${input.chapterTitle} begins here: ${chunks[0]}`,
        dialogue: [
          {
            character: secondChar,
            line: `Look closely at what ${input.bookTitle} is really pointing out here.`,
            emotion: 'curious',
            pauseAfterSeconds: 0.35,
          },
        ],
        animationInstructions: profile.sceneInstructions[0],
      },
      {
        sceneNumber: 2,
        title: profile.sceneTitles[1],
        durationSeconds: 19,
        backgroundDescription: profile.sceneVisuals[1],
        charactersPresent: [secondChar, leadChar],
        visualActions: [
          `Three conceptual pillars rise to support ${profile.sceneTitles[1]}`,
          `${leadChar} examines what fails when one pillar is missing`,
        ],
        cameraDirection: 'pan_right',
        narration: chunks[1],
        dialogue: [
          {
            character: leadChar,
            line: `Without all three pillars working together, the whole idea collapses under pressure.`,
            emotion: 'thoughtful',
            pauseAfterSeconds: 0.4,
          },
        ],
        animationInstructions: profile.sceneInstructions[1],
      },
      {
        sceneNumber: 3,
        title: profile.sceneTitles[2],
        durationSeconds: 18,
        backgroundDescription: profile.sceneVisuals[2],
        charactersPresent: [leadChar, secondChar],
        visualActions: [
          `Contrast diagram splits surface assumption against the chapter's real shift`,
          `${secondChar} highlights the decisive turning point`,
        ],
        cameraDirection: 'zoom_in',
        narration: chunks[2],
        dialogue: [
          {
            character: secondChar,
            line: `That contrast changes everything—once you spot the trap, you stop falling for it.`,
            emotion: 'excited',
            pauseAfterSeconds: 0.35,
          },
        ],
        animationInstructions: profile.sceneInstructions[2],
      },
      {
        sceneNumber: 4,
        title: profile.sceneTitles[3],
        durationSeconds: 18,
        backgroundDescription: profile.sceneVisuals[3],
        charactersPresent: [leadChar, secondChar],
        visualActions: [
          `Three-step action blueprint appears sequentially with checkmarks`,
          `${leadChar} locks in the practical takeaway from ${input.chapterTitle}`,
        ],
        cameraDirection: 'zoom_out',
        narration: `${chunks[3]} Turning ${input.chapterTitle} into one clear daily habit is the new standard.`,
        dialogue: [
          {
            character: leadChar,
            line: `Start with step one today, and let consistent practice build real mastery.`,
            emotion: 'confident',
            pauseAfterSeconds: 0.4,
          },
        ],
        animationInstructions: profile.sceneInstructions[3],
      },
    ],
    importantLessons: [
      clampSentence(chunks[0], 130),
      clampSentence(chunks[1], 130),
      clampSentence(chunks[2], 130),
    ],
    practicalActions: [
      `Write one crisp sentence summarizing "${profile.sceneTitles[0]}" in your own words today.`,
      `Spot one real moment this week where the contrast in "${profile.sceneTitles[2]}" shows up.`,
      `Test one concrete decision using the three pillars from ${input.bookTitle}.`,
      `Teach the core diagram of "${input.chapterTitle}" to a friend in 60 seconds.`,
      `Run a 2-minute evening review for 7 days tracking how this principle changes your choices.`,
    ],
    sevenDayPlan: [
      {
        day: 1,
        title: profile.sceneTitles[0],
        task: `Re-read the opening insight of "${input.chapterTitle}" and write down why it matters now.`,
      },
      {
        day: 2,
        title: 'Spot the Counterexample',
        task: `Notice one moment today where the old trap from "${profile.sceneTitles[2]}" appears.`,
      },
      {
        day: 3,
        title: 'Build Pillar One',
        task: `Apply the first pillar from ${input.bookTitle} in a real, low-stakes situation today.`,
      },
      {
        day: 4,
        title: 'Strengthen Pillar Two',
        task: `Record one decision that worked well and one adjustment you want to test tomorrow.`,
      },
      {
        day: 5,
        title: 'Teach It Back',
        task: `Sketch the 3-pillar diagram from memory and explain it aloud in under 60 seconds.`,
      },
      {
        day: 6,
        title: 'Test Under Pressure',
        task: `Use the core principle during the most demanding moment of your day.`,
      },
      {
        day: 7,
        title: 'The New Standard',
        task: `Review your week and lock one repeatable habit from ${input.bookTitle} into your routine.`,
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

async function callGeminiModelOnce(model: string, userPrompt: string): Promise<{ ok: boolean; status: number; text: string }> {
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
    return { ok: false, status: res.status, text: await res.text() };
  }
  const data = (await res.json()) as any;
  const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
  const content = parts
    .filter((p) => !p?.thought && typeof p?.text === 'string')
    .map((p) => p.text)
    .join('')
    .trim();
  if (!content) throw new Error(`Gemini (${model}) returned empty content`);
  return { ok: true, status: res.status, text: content };
}

async function callGemini(userPrompt: string): Promise<string> {
  if (!env.geminiApiKey) throw new Error('GEMINI_API_KEY is missing');
  const primaryModel = env.llmModel || 'gemini-3.5-flash-lite';
  const first = await callGeminiModelOnce(primaryModel, userPrompt);
  if (first.ok) return first.text;

  // Google deprecated gemini-2.5-flash for new keys; gracefully fall back to gemini-3.5-flash-lite
  if (first.status === 404 && primaryModel !== 'gemini-3.5-flash-lite') {
    const fallback = await callGeminiModelOnce('gemini-3.5-flash-lite', userPrompt);
    if (fallback.ok) return fallback.text;
    throw new Error(`Gemini API error (${fallback.status}): ${fallback.text}`);
  }
  throw new Error(`Gemini API error (${first.status}): ${first.text}`);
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
