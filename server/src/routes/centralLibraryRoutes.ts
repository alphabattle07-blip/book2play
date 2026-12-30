import { Router } from 'express';
import {
  AuthenticatedRequest,
  optionalAuth,
  requireAuth,
} from '../middleware/authMiddleware.js';
import {
  BookSourceType,
  getCanonicalBookById,
  getUserBookReadingProgress,
  importBookIntoCentralLibrary,
  inspectCanonicalBookAvailability,
  listSharedCanonicalBooks,
  listUserLibraryBooks,
  removeUserLibraryBook,
  upsertUserChapterReadingProgress,
} from '../services/centralLibraryService.js';

export const centralLibraryRouter = Router();

const VALID_SOURCE_TYPES: BookSourceType[] = [
  'PUBLIC_DOMAIN',
  'LICENSED_CANONICAL',
  'PARTNER_PERMITTED',
  'USER_PRIVATE',
];

/**
 * POST /api/library/import
 * Imports a book through the central reusable library matcher:
 * - Defaults safely to USER_PRIVATE unless an eligible reusable sourceType is explicitly provided.
 * - Matches canonical books accurately using hashes, ISBN, language, and chapter structure.
 * - Reports real chapter-level & full-book reusable asset availability.
 */
centralLibraryRouter.post('/import', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const userId = req.auth?.userId || (typeof body.userId === 'string' ? body.userId : 'guest-local');
    const sourceType: BookSourceType = VALID_SOURCE_TYPES.includes(body.sourceType)
      ? body.sourceType
      : 'USER_PRIVATE';

    if (!body.title || !Array.isArray(body.chapters) || body.chapters.length === 0) {
      res.status(400).json({
        error: 'title and non-empty chapters array are required.',
      });
      return;
    }

    const result = await importBookIntoCentralLibrary({
      userId,
      title: String(body.title),
      author: String(body.author || 'Unknown Author'),
      isbn: typeof body.isbn === 'string' ? body.isbn : null,
      publisher: typeof body.publisher === 'string' ? body.publisher : null,
      editionLabel: typeof body.editionLabel === 'string' ? body.editionLabel : null,
      language: typeof body.language === 'string' ? body.language : 'en',
      category: typeof body.category === 'string' ? body.category : 'Self-Growth',
      synopsis: typeof body.synopsis === 'string' ? body.synopsis : '',
      sourceType,
      licenseType: typeof body.licenseType === 'string' ? body.licenseType : null,
      sourceDocumentHash:
        typeof body.sourceDocumentHash === 'string' ? body.sourceDocumentHash : null,
      pageCount: typeof body.pageCount === 'number' ? body.pageCount : 1,
      chapters: body.chapters,
      forceSeparateEdition: Boolean(body.forceSeparateEdition),
    });

    res.status(result.reusedExistingCanonicalBook ? 200 : 201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to import book into central library.' });
  }
});

/**
 * GET /api/library/canonical
 * Paginated central reusable catalog (strictly SHARED_REUSABLE books ONLY — never private uploads).
 */
centralLibraryRouter.get('/canonical', async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const page = typeof req.query.page === 'string' ? Number(req.query.page) : 1;
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 20;
    const data = await listSharedCanonicalBooks({ search, page, limit });
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load central canonical library.' });
  }
});

/**
 * GET /api/library/canonical/:bookId/availability
 * Returns verified chapter-level & full-book asset availability (enforcing private owner-only rules).
 */
centralLibraryRouter.get(
  '/canonical/:bookId/availability',
  optionalAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const bookId = String(req.params.bookId);
      const found = await getCanonicalBookById(bookId, req.auth?.userId ?? null);
      if (!found) {
        res.status(404).json({ error: 'Book not found or not accessible.' });
        return;
      }

      const availability = await inspectCanonicalBookAvailability({
        canonicalBook: found.book,
        chapters: found.chapters,
        requestingUserId: req.auth?.userId || 'guest-local',
      });

      res.json({ book: found.book, availability });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to inspect book availability.' });
    }
  },
);

/**
 * GET /api/library/my-books
 * Returns the authenticated user's personal library links (shared + their own private uploads only).
 */
centralLibraryRouter.get('/my-books', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const books = await listUserLibraryBooks(req.auth!.userId);
    res.json({ books });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load personal library.' });
  }
});

/**
 * DELETE /api/library/my-books/:bookId
 * Removes ONLY the user's library link — preserves shared canonical assets for other users!
 */
centralLibraryRouter.delete(
  '/my-books/:bookId',
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const result = await removeUserLibraryBook(req.auth!.userId, String(req.params.bookId));
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to remove book from your library.' });
    }
  },
);

/**
 * GET /api/library/progress/:bookId
 * Returns THIS user's independent reading progress, playback positions, bookmarks, and notes.
 */
centralLibraryRouter.get(
  '/progress/:bookId',
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const progress = await getUserBookReadingProgress(
        req.auth!.userId,
        String(req.params.bookId),
      );
      res.json({ progress });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to fetch reading progress.' });
    }
  },
);

/**
 * PUT /api/library/progress/:bookId/:chapterId
 * Saves THIS user's independent chapter progress (never shared with other users).
 */
centralLibraryRouter.put(
  '/progress/:bookId/:chapterId',
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const record = await upsertUserChapterReadingProgress({
        userId: req.auth!.userId,
        canonicalBookId: String(req.params.bookId),
        chapterId: String(req.params.chapterId),
        completed: typeof body.completed === 'boolean' ? body.completed : undefined,
        lastPositionSeconds:
          typeof body.lastPositionSeconds === 'number' ? body.lastPositionSeconds : undefined,
        bookmarked: typeof body.bookmarked === 'boolean' ? body.bookmarked : undefined,
        notes: typeof body.notes === 'string' ? body.notes : undefined,
        downloadedLocally:
          typeof body.downloadedLocally === 'boolean' ? body.downloadedLocally : undefined,
      });
      res.json({ progress: record });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to update reading progress.' });
    }
  },
);
