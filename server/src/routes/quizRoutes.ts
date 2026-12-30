import { Router } from 'express';
import { AuthenticatedRequest, optionalAuth } from '../middleware/authMiddleware.js';
import { QuizDifficulty } from '../schemas/quizSchema.js';
import {
  findExistingBookQuiz,
  generateOrReuseBookQuiz,
  getUserQuizAttemptsForBook,
  recordUserQuizAttempt,
} from '../services/quizService.js';

export const quizRouter = Router();
quizRouter.use(optionalAuth);

/**
 * GET /api/quizzes/book/:bookId
 * Checks Neon for an already-generated quiz for this book (supports cross-device reuse!)
 * plus the signed-in user's independent best score & past attempts.
 */
quizRouter.get('/book/:bookId', async (req: AuthenticatedRequest, res) => {
  try {
    const bookId = String(req.params.bookId);
    const chapterId = typeof req.query.chapterId === 'string' ? req.query.chapterId : undefined;
    const difficulty =
      req.query.difficulty === 'easy' ||
      req.query.difficulty === 'medium' ||
      req.query.difficulty === 'hard'
        ? (req.query.difficulty as QuizDifficulty)
        : undefined;
    const questionCount =
      typeof req.query.questionCount === 'string' && Number(req.query.questionCount) > 0
        ? Number(req.query.questionCount)
        : undefined;
    const userId = req.auth?.userId ?? null;

    const [quiz, history] = await Promise.all([
      findExistingBookQuiz({
        bookId,
        chapterId,
        difficulty,
        questionCount,
        requestingUserId: userId,
      }),
      userId
        ? getUserQuizAttemptsForBook(userId, bookId)
        : Promise.resolve({ attempts: [], bestPercentage: null }),
    ]);

    res.json({
      ready: Boolean(quiz),
      quiz,
      bestPercentage: history.bestPercentage,
      attempts: history.attempts,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to check saved book quiz.' });
  }
});

/**
 * POST /api/quizzes/generate
 * Generates a new quiz (or returns an instant Neon hit when matching quiz already exists!)
 * Works for uploaded PDFs, free public-domain books, and custom notes.
 */
quizRouter.post('/generate', async (req: AuthenticatedRequest, res) => {
  try {
    const {
      bookId,
      bookTitle,
      author,
      chapterId,
      customContent,
      difficulty,
      questionCount,
      forceRegenerate,
      forceMock,
    } = req.body || {};

    if (!bookId || typeof bookId !== 'string') {
      res.status(400).json({ error: 'Missing required field: bookId.' });
      return;
    }

    const record = await generateOrReuseBookQuiz({
      bookId,
      bookTitle: typeof bookTitle === 'string' ? bookTitle : undefined,
      author: typeof author === 'string' ? author : undefined,
      chapterId: typeof chapterId === 'string' ? chapterId : null,
      customContent: typeof customContent === 'string' ? customContent : undefined,
      difficulty:
        difficulty === 'easy' || difficulty === 'medium' || difficulty === 'hard'
          ? difficulty
          : 'medium',
      questionCount: typeof questionCount === 'number' ? questionCount : 5,
      forceRegenerate: Boolean(forceRegenerate),
      forceMock: Boolean(forceMock),
      requestingUserId: req.auth?.userId ?? null,
    });

    res.status(record.reused ? 200 : 201).json({ quiz: record });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to generate book quiz.' });
  }
});

/**
 * POST /api/quizzes/:quizId/attempts
 * Records a user's independent quiz score & answers in Neon.
 */
quizRouter.post('/:quizId/attempts', async (req: AuthenticatedRequest, res) => {
  try {
    const quizId = String(req.params.quizId);
    const { bookId, score, totalQuestions, answers } = req.body || {};
    const userId = req.auth?.userId || 'guest-local';

    if (!bookId || typeof score !== 'number' || typeof totalQuestions !== 'number') {
      res.status(400).json({ error: 'Missing required fields: bookId, score, totalQuestions.' });
      return;
    }

    const attempt = await recordUserQuizAttempt({
      userId,
      quizId,
      bookId: String(bookId),
      score,
      totalQuestions,
      answers: Array.isArray(answers) ? answers : [],
    });

    const history = await getUserQuizAttemptsForBook(userId, String(bookId));
    res.status(201).json({
      attempt,
      bestPercentage: history.bestPercentage,
      attempts: history.attempts,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to save quiz attempt.' });
  }
});
