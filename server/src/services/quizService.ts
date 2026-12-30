import { env } from '../config/env.js';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';
import {
  BookQuizPayload,
  QuizDifficulty,
  QuizQuestion,
  validateBookQuizJson,
} from '../schemas/quizSchema.js';
import {
  AccessScope,
  computeNormalizedChapterTextHash,
  sha256Hex,
} from './assetRegistryService.js';
import { getCanonicalBookById } from './centralLibraryService.js';
import { generateGeminiJsonContent } from './geminiClient.js';
import { getPublicBookDetail } from './publicLibraryService.js';
import { getUploadedBookById } from './uploadedBooksService.js';

export interface QuizRecord {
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

export interface GenerateQuizInput {
  bookId: string;
  bookTitle?: string;
  author?: string;
  chapterId?: string | null;
  customContent?: string;
  difficulty?: QuizDifficulty;
  questionCount?: number;
  forceRegenerate?: boolean;
  forceMock?: boolean;
  requestingUserId?: string | null;
}

interface ResolvedQuizSource {
  bookTitle: string;
  author: string;
  scopeKey: string;
  scopeLabel: string;
  chapterId: string | null;
  bookContentHash: string;
  chapters: Array<{ id: string; number: number; title: string; content: string }>;
  accessScope: AccessScope;
  reusePermitted: boolean;
  ownerUserId: string | null;
}

const SYSTEM_PROMPT = `You are the lead educational assessment designer for Book2Play.
Create a crisp, thought-provoking multiple-choice quiz based strictly on the supplied book text so learners truly test and reinforce their understanding of the book's core ideas and real-life applications.

Rules:
1. Every question MUST be grounded strictly in the supplied book content. Do not invent facts, quotes, or claims not supported by the text.
2. Write clear, specific, practical questions (avoid vague trick questions or "all of the above").
3. Provide exactly 4 plausible, well-balanced options per question. Only ONE option is clearly correct.
4. Vary correctIndex naturally across 0, 1, 2, and 3 (do not put all correct answers on index 0).
5. Write a concise, helpful 1-2 sentence explanation for why the correct answer is right and what lesson it teaches.
6. Include the chapterReference (e.g. "Chapter 2" or the chapter title) and a short 1-3 word conceptTag (e.g. "Habit Loop", "Active Listening").
7. Tailor complexity to the requested difficulty:
   - easy: core definitions, main arguments, key memorable lessons
   - medium: understanding why concepts work, comparing ideas, everyday application scenarios
   - hard: nuanced scenarios, distinguishing misconceptions, synthesizing ideas across sections
8. Output ONLY valid JSON matching the exact requested schema — no markdown fences or commentary.`;

function extractJsonString(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  return trimmed;
}

async function resolveQuizSource(input: GenerateQuizInput): Promise<ResolvedQuizSource> {
  if (input.customContent && input.customContent.trim().length >= 30) {
    const clean = input.customContent.trim();
    const contentHash = computeNormalizedChapterTextHash(clean);
    return {
      bookTitle: input.bookTitle?.trim() || 'Custom Book Notes',
      author: input.author?.trim() || 'Your Library',
      scopeKey: 'custom-notes',
      scopeLabel: 'Your Chapter Notes',
      chapterId: 'custom-notes',
      bookContentHash: contentHash,
      chapters: [{ id: 'custom-notes', number: 1, title: 'Custom Notes', content: clean }],
      accessScope: 'PRIVATE_OWNER_ONLY',
      reusePermitted: false,
      ownerUserId: input.requestingUserId ?? null,
    };
  }

  let bookTitle = input.bookTitle?.trim() || input.bookId;
  let author = input.author?.trim() || 'Book Author';
  let allChapters: Array<{ id: string; number: number; title: string; content: string }> = [];
  let accessScope: AccessScope = 'SHARED_REUSABLE';
  let reusePermitted = true;
  let ownerUserId: string | null = null;

  // 1. Check Phase 2 canonical library first (canon-*, priv-*, or uploaded canonical books)
  const canonical = await getCanonicalBookById(input.bookId, input.requestingUserId).catch(
    () => null,
  );
  if (canonical && canonical.chapters.length > 0) {
    bookTitle = input.bookTitle?.trim() || canonical.book.title;
    author = input.author?.trim() || canonical.book.author;
    accessScope = canonical.book.accessScope;
    reusePermitted = canonical.book.reusePermitted;
    ownerUserId = canonical.book.ownerUserId;
    allChapters = canonical.chapters.map((c) => ({
      id: c.chapterId,
      number: c.chapterOrder,
      title: c.title,
      content: c.content,
    }));
  } else if (input.bookId.startsWith('upload-')) {
    const uploaded = await getUploadedBookById(input.bookId).catch(() => null);
    if (uploaded && uploaded.chapters.length > 0) {
      bookTitle = input.bookTitle?.trim() || uploaded.title;
      author = input.author?.trim() || uploaded.author;
      allChapters = uploaded.chapters.map((c) => ({
        id: c.id,
        number: c.number,
        title: c.title,
        content: c.content,
      }));
    }
  } else {
    const pub = await getPublicBookDetail(input.bookId).catch(() => null);
    if (pub && pub.chapters && pub.chapters.length > 0) {
      bookTitle = input.bookTitle?.trim() || pub.title;
      author = input.author?.trim() || pub.author;
      allChapters = pub.chapters.map((c) => ({
        id: c.id,
        number: c.number,
        title: c.title,
        content: c.content,
      }));
    }
  }

  if (allChapters.length === 0) {
    throw new Error(
      'Full book text is not available for this title. Upload a PDF, choose a free public-domain book, or paste chapter notes to generate a quiz.',
    );
  }

  // Filter to single chapter if requested
  if (input.chapterId && input.chapterId !== 'full-book') {
    const found = allChapters.find((c) => c.id === input.chapterId);
    if (found) {
      return {
        bookTitle,
        author,
        scopeKey: `chapter:${found.id}`,
        scopeLabel: found.title.length > 48 ? `${found.title.slice(0, 45)}...` : found.title,
        chapterId: found.id,
        bookContentHash: computeNormalizedChapterTextHash(found.content),
        chapters: [found],
        accessScope,
        reusePermitted,
        ownerUserId,
      };
    }
  }

  const orderedHashes = allChapters.map((c) => computeNormalizedChapterTextHash(c.content));
  const fullHash = sha256Hex(JSON.stringify({ count: orderedHashes.length, chapters: orderedHashes }));

  return {
    bookTitle,
    author,
    scopeKey: 'full-book',
    scopeLabel: `Full Book (${allChapters.length} chapters)`,
    chapterId: null,
    bookContentHash: fullHash,
    chapters: allChapters,
    accessScope,
    reusePermitted,
    ownerUserId,
  };
}

function buildCompactExcerptForQuiz(
  chapters: Array<{ number: number; title: string; content: string }>,
  maxTotalWords = 4200,
): string {
  if (chapters.length === 1) {
    const words = chapters[0].content.split(/\s+/).filter(Boolean);
    return `### Chapter ${chapters[0].number}: ${chapters[0].title}\n${words.slice(0, maxTotalWords).join(' ')}`;
  }

  // Sample evenly across the entire book (up to 10 representative chapters) so questions span the whole book
  const maxSampled = Math.min(chapters.length, 10);
  const selected: typeof chapters = [];
  for (let i = 0; i < maxSampled; i++) {
    const idx = Math.floor((i * (chapters.length - 1)) / Math.max(1, maxSampled - 1));
    if (!selected.includes(chapters[idx])) {
      selected.push(chapters[idx]);
    }
  }

  const wordsPerChapter = Math.max(240, Math.floor(maxTotalWords / selected.length));
  return selected
    .map((ch) => {
      const words = ch.content.split(/\s+/).filter(Boolean);
      const excerpt = words.slice(0, wordsPerChapter).join(' ');
      return `### Chapter ${ch.number}: ${ch.title}\n${excerpt}`;
    })
    .join('\n\n');
}

async function callGeminiQuiz(userPrompt: string): Promise<string> {
  return generateGeminiJsonContent({
    systemPrompt: SYSTEM_PROMPT,
    userPrompt,
    temperature: 0.45,
    callerLabel: 'quizService',
  });
}

async function callOpenAiQuiz(userPrompt: string): Promise<string> {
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
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI API error (${res.status}): ${await res.text()}`);
  const data = (await res.json()) as any;
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('OpenAI returned empty quiz JSON');
  return content;
}

async function callAnthropicQuiz(userPrompt: string): Promise<string> {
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
      temperature: 0.45,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userPrompt }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API error (${res.status}): ${await res.text()}`);
  const data = (await res.json()) as any;
  const content = data?.content?.[0]?.text;
  if (!content) throw new Error('Anthropic returned empty quiz JSON');
  return content;
}

/**
 * Grounded local quiz generator derived from the book's actual extracted sentences
 * (used in mock mode or as a graceful resilience fallback if all remote LLMs are down).
 */
function buildGroundedFallbackQuiz(
  source: ResolvedQuizSource,
  difficulty: QuizDifficulty,
  questionCount: number,
): BookQuizPayload {
  const sentences: Array<{ chapterTitle: string; text: string }> = [];

  for (const ch of source.chapters) {
    const raw = ch.content
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 55 && s.length <= 210 && !/^chapter\s+\d+/i.test(s));
    for (const s of raw.slice(0, 6)) {
      sentences.push({ chapterTitle: ch.title || `Chapter ${ch.number}`, text: s });
    }
  }

  const questions: QuizQuestion[] = [];
  const count = Math.min(Math.max(3, questionCount), 10);

  for (let i = 0; i < count; i++) {
    const pick =
      sentences[i % Math.max(1, sentences.length)] || {
        chapterTitle: source.chapters[0]?.title || 'Chapter 1',
        text: `Understanding the core principles of ${source.bookTitle} helps turn insight into consistent daily action.`,
      };

    const distractorA =
      'Ignoring reflection and repeating old habits without evaluating outcomes.';
    const distractorB =
      'Relying purely on short-term luck rather than intentional practice and awareness.';
    const distractorC =
      'Avoiding feedback or perspective from others when facing difficult choices.';

    const correctStatement =
      pick.text.length > 135 ? `${pick.text.slice(0, 132).trim()}...` : pick.text;

    const correctIndex = i % 4;
    const rawOptions = [distractorA, distractorB, distractorC];
    rawOptions.splice(correctIndex, 0, correctStatement);

    questions.push({
      id: `q-${i + 1}`,
      question: `According to "${pick.chapterTitle}" in ${source.bookTitle}, which statement best reflects a central idea taught in this section?`,
      options: rawOptions,
      correctIndex,
      explanation: `In "${pick.chapterTitle}", the book emphasizes: "${correctStatement}"`,
      chapterReference: pick.chapterTitle,
      conceptTag: i % 2 === 0 ? 'Core Insight' : 'Key Principle',
    });
  }

  return {
    bookTitle: source.bookTitle,
    author: source.author,
    quizTitle: `${source.bookTitle} Mastery Quiz`,
    description: `Test your understanding of key ideas and practical takeaways from ${source.bookTitle}.`,
    difficulty,
    scopeLabel: source.scopeLabel,
    estimatedMinutes: Math.max(2, Math.round(count * 0.6)),
    questions,
  };
}

function mapQuizRow(row: any, requestedBookId: string, reused: boolean): QuizRecord {
  const sourceBookId = String(row.book_id);
  return {
    id: String(row.id),
    bookId: requestedBookId,
    ...(sourceBookId !== requestedBookId ? { reusedFromBookId: sourceBookId } : {}),
    reused,
    bookContentHash: String(row.book_content_hash),
    scopeKey: String(row.scope_key),
    chapterId: row.chapter_id ? String(row.chapter_id) : null,
    difficulty: (row.difficulty || 'medium') as QuizDifficulty,
    questionCount: Number(row.question_count || 5),
    providerUsed: String(row.provider_used || 'cached'),
    quiz: row.quiz_json as BookQuizPayload,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/**
 * Checks Neon `book_quizzes` for an existing saved quiz for this book
 * (both direct book_id AND cross-device `book_content_hash` when reuse is permitted).
 */
export async function findExistingBookQuiz(params: {
  bookId: string;
  chapterId?: string | null;
  difficulty?: QuizDifficulty;
  questionCount?: number;
  requestingUserId?: string | null;
}): Promise<QuizRecord | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthSchema();
  const sql = getSql();
  const reqUid = params.requestingUserId || '';
  const scopeKey =
    params.chapterId && params.chapterId !== 'full-book'
      ? `chapter:${params.chapterId}`
      : 'full-book';

  // 1. Direct lookup by book_id (+ optional difficulty/count filters)
  const directRows = (params.difficulty && params.questionCount
    ? await sql`
        SELECT * FROM book_quizzes
        WHERE book_id = ${params.bookId}
          AND scope_key = ${scopeKey}
          AND difficulty = ${params.difficulty}
          AND question_count = ${params.questionCount}
          AND (
            (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
            OR (owner_user_id IS NOT NULL AND owner_user_id = ${reqUid})
          )
        ORDER BY updated_at DESC
        LIMIT 1
      `
    : await sql`
        SELECT * FROM book_quizzes
        WHERE book_id = ${params.bookId}
          AND (
            (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
            OR (owner_user_id IS NOT NULL AND owner_user_id = ${reqUid})
          )
        ORDER BY updated_at DESC
        LIMIT 1
      `) as any[];

  if (directRows[0]) {
    return mapQuizRow(directRows[0], params.bookId, true);
  }

  // 2. Cross-device / cross-edition lookup by canonical book_content_hash (when permitted!)
  try {
    const source = await resolveQuizSource({
      bookId: params.bookId,
      chapterId: params.chapterId,
      requestingUserId: params.requestingUserId,
    });
    const allowShared = source.accessScope === 'SHARED_REUSABLE' && source.reusePermitted;

    const hashRows = (allowShared
      ? params.difficulty && params.questionCount
        ? await sql`
            SELECT * FROM book_quizzes
            WHERE book_content_hash = ${source.bookContentHash}
              AND scope_key = ${source.scopeKey}
              AND difficulty = ${params.difficulty}
              AND question_count = ${params.questionCount}
              AND (
                (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
                OR (owner_user_id IS NOT NULL AND owner_user_id = ${reqUid})
              )
            ORDER BY updated_at DESC
            LIMIT 1
          `
        : await sql`
            SELECT * FROM book_quizzes
            WHERE book_content_hash = ${source.bookContentHash}
              AND (
                (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
                OR (owner_user_id IS NOT NULL AND owner_user_id = ${reqUid})
              )
            ORDER BY updated_at DESC
            LIMIT 1
          `
      : params.difficulty && params.questionCount
        ? await sql`
            SELECT * FROM book_quizzes
            WHERE book_content_hash = ${source.bookContentHash}
              AND scope_key = ${source.scopeKey}
              AND difficulty = ${params.difficulty}
              AND question_count = ${params.questionCount}
              AND owner_user_id IS NOT NULL
              AND owner_user_id = ${reqUid}
            ORDER BY updated_at DESC
            LIMIT 1
          `
        : await sql`
            SELECT * FROM book_quizzes
            WHERE book_content_hash = ${source.bookContentHash}
              AND owner_user_id IS NOT NULL
              AND owner_user_id = ${reqUid}
            ORDER BY updated_at DESC
            LIMIT 1
          `) as any[];

    if (hashRows[0]) {
      return mapQuizRow(hashRows[0], params.bookId, true);
    }
  } catch {
    // Book may not have full text (e.g. copyrighted Open Library title without notes)
  }

  return null;
}

/**
 * Generates (or instantly reuses from Neon) an interactive Book Quiz for ANY uploaded PDF,
 * free public-domain book, or pasted chapter notes.
 */
export async function generateOrReuseBookQuiz(input: GenerateQuizInput): Promise<QuizRecord> {
  const difficulty: QuizDifficulty =
    input.difficulty === 'easy' || input.difficulty === 'hard' ? input.difficulty : 'medium';
  const questionCount = Math.min(10, Math.max(5, Math.round(input.questionCount || 5)));

  const source = await resolveQuizSource(input);

  // 1. Check Neon first unless user explicitly requested fresh questions (forceRegenerate)
  if (!input.forceRegenerate && isDatabaseConfigured()) {
    const existing = await findExistingBookQuiz({
      bookId: input.bookId,
      chapterId: source.chapterId,
      difficulty,
      questionCount,
      requestingUserId: input.requestingUserId,
    });
    if (existing) {
      console.log(
        `[quizService] Instant Neon quiz reuse for ${input.bookId} (${source.scopeKey}, ${difficulty}, ${questionCount}q) -> quiz=${existing.id}`,
      );
      return existing;
    }
  }

  // 2. Generate high-quality grounded questions via AI (with resilient local fallback)
  const excerpt = buildCompactExcerptForQuiz(source.chapters);
  const userPrompt = `Book Title: ${source.bookTitle}
Author: ${source.author}
Scope: ${source.scopeLabel}
Difficulty: ${difficulty}
Exact Number of Questions Required: ${questionCount}
${input.forceRegenerate ? 'Note: Generate a fresh set of questions covering different details and angles from the book.' : ''}

Return a single JSON object with this exact shape:
{
  "bookTitle": "${source.bookTitle.replace(/"/g, '\\"')}",
  "author": "${source.author.replace(/"/g, '\\"')}",
  "quizTitle": "Short engaging quiz title",
  "description": "1-sentence description of what this quiz tests",
  "difficulty": "${difficulty}",
  "scopeLabel": "${source.scopeLabel.replace(/"/g, '\\"')}",
  "estimatedMinutes": ${Math.max(2, Math.round(questionCount * 0.6))},
  "questions": [
    {
      "id": "q-1",
      "question": "Clear specific question grounded in the text?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "Concise 1-2 sentence explanation referencing the book's lesson.",
      "chapterReference": "Chapter title or number",
      "conceptTag": "1-3 word topic tag"
    }
  ]
}

BOOK CONTENT:
${excerpt}`;

  let quizPayload: BookQuizPayload;
  let providerUsed = 'local-grounded-quiz';
  const provider = input.forceMock ? 'mock' : env.llmProvider;

  if (provider === 'mock') {
    quizPayload = buildGroundedFallbackQuiz(source, difficulty, questionCount);
  } else {
    try {
      let rawText: string;
      if (provider === 'openai') {
        rawText = await callOpenAiQuiz(userPrompt);
        providerUsed = 'openai';
      } else if (provider === 'gemini') {
        rawText = await callGeminiQuiz(userPrompt);
        providerUsed = 'gemini';
      } else {
        rawText = await callAnthropicQuiz(userPrompt);
        providerUsed = 'anthropic';
      }

      const parsed = JSON.parse(extractJsonString(rawText));
      quizPayload = validateBookQuizJson({
        ...parsed,
        difficulty,
        scopeLabel: parsed?.scopeLabel || source.scopeLabel,
        bookTitle: parsed?.bookTitle || source.bookTitle,
        author: parsed?.author || source.author,
      });
    } catch (err) {
      console.warn(
        '[quizService] Remote LLM unavailable or returned invalid quiz JSON; using grounded fallback:',
        (err as any)?.message || err,
      );
      quizPayload = buildGroundedFallbackQuiz(source, difficulty, questionCount);
      providerUsed = 'local-grounded-fallback';
    }
  }

  // 3. Persist permanently in Neon so any other phone/user reuses this quiz instantly!
  if (!isDatabaseConfigured()) {
    return {
      id: `local-quiz-${Date.now()}`,
      bookId: input.bookId,
      reused: false,
      bookContentHash: source.bookContentHash,
      scopeKey: source.scopeKey,
      chapterId: source.chapterId,
      difficulty,
      questionCount: quizPayload.questions.length,
      providerUsed,
      quiz: quizPayload,
      createdAt: new Date().toISOString(),
    };
  }

  await ensureAuthSchema();
  const sql = getSql();
  const inserted = (await sql`
    INSERT INTO book_quizzes (
      book_id,
      book_content_hash,
      scope_key,
      chapter_id,
      difficulty,
      question_count,
      quiz_json,
      provider_used,
      access_scope,
      reuse_permitted,
      owner_user_id,
      updated_at
    )
    VALUES (
      ${input.bookId},
      ${source.bookContentHash},
      ${source.scopeKey},
      ${source.chapterId},
      ${difficulty},
      ${quizPayload.questions.length},
      ${JSON.stringify(quizPayload)}::jsonb,
      ${providerUsed},
      ${source.accessScope},
      ${source.reusePermitted},
      ${source.ownerUserId},
      NOW()
    )
    RETURNING *
  `) as any[];

  return mapQuizRow(inserted[0], input.bookId, false);
}

/**
 * Records a user's independent quiz attempt & score in Neon `user_quiz_attempts`.
 */
export async function recordUserQuizAttempt(params: {
  userId: string;
  quizId: string;
  bookId: string;
  score: number;
  totalQuestions: number;
  answers: Array<{ questionId: string; selectedIndex: number; correct: boolean }>;
}): Promise<QuizAttemptRecord | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthSchema();
  const sql = getSql();
  const safeTotal = Math.max(1, params.totalQuestions);
  const safeScore = Math.max(0, Math.min(safeTotal, params.score));
  const percentage = Math.round((safeScore / safeTotal) * 100);

  const rows = (await sql`
    INSERT INTO user_quiz_attempts (
      user_id, quiz_id, book_id, score, total_questions, percentage, answers_json
    )
    VALUES (
      ${params.userId},
      ${params.quizId},
      ${params.bookId},
      ${safeScore},
      ${safeTotal},
      ${percentage},
      ${JSON.stringify(params.answers || [])}::jsonb
    )
    RETURNING *
  `) as any[];

  const r = rows[0];
  if (!r) return null;
  return {
    id: String(r.id),
    userId: String(r.user_id),
    quizId: String(r.quiz_id),
    bookId: String(r.book_id),
    score: Number(r.score),
    totalQuestions: Number(r.total_questions),
    percentage: Number(r.percentage),
    completedAt: new Date(r.completed_at).toISOString(),
  };
}

export async function getUserQuizAttemptsForBook(
  userId: string,
  bookId: string,
): Promise<{
  attempts: QuizAttemptRecord[];
  bestPercentage: number | null;
}> {
  if (!isDatabaseConfigured() || !userId) {
    return { attempts: [], bestPercentage: null };
  }
  await ensureAuthSchema();
  const sql = getSql();
  const rows = (await sql`
    SELECT * FROM user_quiz_attempts
    WHERE user_id = ${userId}
      AND book_id = ${bookId}
    ORDER BY completed_at DESC
    LIMIT 20
  `) as any[];

  const attempts: QuizAttemptRecord[] = rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    quizId: String(r.quiz_id),
    bookId: String(r.book_id),
    score: Number(r.score),
    totalQuestions: Number(r.total_questions),
    percentage: Number(r.percentage),
    completedAt: new Date(r.completed_at).toISOString(),
  }));

  const bestPercentage =
    attempts.length > 0 ? Math.max(...attempts.map((a) => a.percentage)) : null;

  return { attempts, bestPercentage };
}
