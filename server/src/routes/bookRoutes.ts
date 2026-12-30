import { Router } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import multer from 'multer';
import { isDatabaseConfigured } from '../db/neon.js';
import { AuthenticatedRequest, optionalAuth } from '../middleware/authMiddleware.js';
import {
  BookSourceType,
  CanonicalChapterRecord,
  getCanonicalBookById,
  ImportBookResult,
  importBookIntoCentralLibrary,
  listAccessibleCanonicalBooks,
} from '../services/centralLibraryService.js';
import { getPublicBookDetail, searchPublicBooks } from '../services/publicLibraryService.js';
import { computeSha256File } from '../services/storageService.js';
import {
  deleteUploadedBook,
  getUploadedBookById,
  ingestUploadedPdf,
  listUploadedBooks,
} from '../services/uploadedBooksService.js';

export const bookRouter = Router();

const tempUploadDir = path.join(os.tmpdir(), 'book2play-pdf-uploads');
fs.mkdirSync(tempUploadDir, { recursive: true });

const pdfUpload = multer({
  dest: tempUploadDir,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB max PDF size
  },
  fileFilter: (_req, file, cb) => {
    const lowerName = file.originalname.toLowerCase();
    const isSupported =
      file.mimetype === 'application/pdf' ||
      file.mimetype === 'application/epub+zip' ||
      lowerName.endsWith('.pdf') ||
      lowerName.endsWith('.epub');
    if (!isSupported) {
      cb(new Error('Only PDF (.pdf) and EPUB (.epub) files are supported.'));
      return;
    }
    cb(null, true);
  },
});

const ALLOWED_RIGHTS: BookSourceType[] = [
  'PUBLIC_DOMAIN',
  'LICENSED_CANONICAL',
  'PARTNER_PERMITTED',
  'USER_PRIVATE',
];

bookRouter.get('/', async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const topic = typeof req.query.topic === 'string' ? req.query.topic : undefined;
    const page = typeof req.query.page === 'string' ? Number(req.query.page) : 1;

    const result = await searchPublicBooks({ search, topic, page });
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load public library' });
  }
});

bookRouter.get('/uploads', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const legacyBooks = await listUploadedBooks();

    if (!isDatabaseConfigured()) {
      return res.json({ books: legacyBooks });
    }

    // Merge reusable central-library books + the requesting user's private canonical books
    // so any phone sees saved canonical books cleanly without duplicate copies.
    const { books: canonicalBooks } = await listAccessibleCanonicalBooks({
      page: 1,
      limit: 50,
      requestingUserId: req.auth?.userId ?? null,
    });

    const canonicalAsLibrary = canonicalBooks
      .filter((b) => !b.id.startsWith('phase') && !b.id.startsWith('gutenberg-'))
      .map((b) => ({
        id: b.id,
        title: b.title,
        author: b.author,
        category: b.category || 'Self-Growth',
        synopsis: b.synopsis || `${b.chapterCount} chapters available in Book2Play library.`,
        coverBg: '#0E3A4D',
        coverAccent: '#F97316',
        textColor: '#FFFFFF',
        source: b.reusePermitted ? ('curated-public-domain' as const) : ('user-pdf' as const),
        hasFullText: true as const,
        pageCount: b.pageCount || 1,
        chapterCount: b.chapterCount,
        uploadedAt: b.updatedAt,
      }));

    const seenIds = new Set<string>(canonicalAsLibrary.map((b) => b.id));
    const seenTitleKey = new Set<string>(
      canonicalAsLibrary.map((b) => `${b.title.trim().toLowerCase()}::${b.chapterCount}`),
    );

    const dedupedLegacy = legacyBooks.filter((b) => {
      if (seenIds.has(b.id)) return false;
      const key = `${b.title.trim().toLowerCase()}::${b.chapterCount}`;
      if (seenTitleKey.has(key)) return false;
      seenTitleKey.add(key);
      return true;
    });

    return res.json({ books: [...canonicalAsLibrary, ...dedupedLegacy] });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load uploaded PDF books' });
  }
});

bookRouter.post('/upload', optionalAuth, (req: AuthenticatedRequest, res) => {
  pdfUpload.single('file')(req, res, async (uploadErr: any) => {
    if (uploadErr) {
      return res.status(400).json({ error: uploadErr?.message || 'PDF upload failed.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Please select a PDF file to upload.' });
    }

    try {
      const { sha256: sourceDocumentHash } = await computeSha256File(req.file.path);
      const book = await ingestUploadedPdf({
        tempFilePath: req.file.path,
        originalFileName: req.file.originalname || 'book.pdf',
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        author: typeof req.body?.author === 'string' ? req.body.author : undefined,
        category: typeof req.body?.category === 'string' ? req.body.category : undefined,
      });

      // Route every imported PDF through the Phase 2 Central Library matcher & rights engine!
      // Honors explicit USER_PRIVATE strictly; defaults to LICENSED_CANONICAL when shared reuse is requested.
      let importResult: ImportBookResult | null = null;
      if (isDatabaseConfigured()) {
        const rawRights =
          typeof req.body?.sourceType === 'string' ? req.body.sourceType : 'LICENSED_CANONICAL';
        const sourceType: BookSourceType = ALLOWED_RIGHTS.includes(rawRights as BookSourceType)
          ? (rawRights as BookSourceType)
          : 'LICENSED_CANONICAL';
        const requestingUserId = req.auth?.userId || 'guest-local';

        importResult = await importBookIntoCentralLibrary({
          userId: requestingUserId,
          title: book.title,
          author: book.author,
          isbn: typeof req.body?.isbn === 'string' ? req.body.isbn : null,
          publisher: typeof req.body?.publisher === 'string' ? req.body.publisher : null,
          editionLabel: typeof req.body?.editionLabel === 'string' ? req.body.editionLabel : null,
          language: typeof req.body?.language === 'string' ? req.body.language : 'en',
          category: book.category,
          synopsis: book.synopsis,
          sourceType,
          sourceDocumentHash,
          privateFileKey: sourceType === 'USER_PRIVATE' ? `private-pdf/${book.id}.pdf` : null,
          pageCount: book.pageCount,
          chapters: book.chapters,
          supplementarySections: book.supplementarySections || [],
          preferredBookId: sourceType === 'USER_PRIVATE' ? book.id : undefined,
          forceSeparateEdition: req.body?.forceSeparateEdition === 'true',
        });

        const canonicalId = importResult.canonicalBook.id;
        // If we matched an existing canonical book (shared OR same owner's private copy)
        // OR created a canonical `canon-*` ID, remove the redundant local `upload-*` file so
        // every phone shares ONE canonical book ID and never duplicates storage!
        if (canonicalId !== book.id) {
          await deleteUploadedBook(book.id).catch(() => undefined);
        }

        const canUseCanonicalId =
          importResult.canonicalBook.reusePermitted ||
          importResult.canonicalBook.ownerUserId === requestingUserId;

        if (canUseCanonicalId) {
          const mapApiChapter = (c: CanonicalChapterRecord) => ({
            id: c.chapterId,
            number: c.chapterOrder,
            title: c.title,
            wordCount: c.wordCount,
            estimatedReadMinutes: Math.max(1, Math.round(c.wordCount / 220)),
            estimatedPlayMinutes: 1,
            preview: c.preview,
            content: c.content,
            detectionMethod: c.detectionMethod,
            contentClass: c.contentClass,
            sectionKind: c.sectionKind,
            parentPartTitle: c.parentPartTitle,
            classificationConfidence: c.classificationConfidence,
            classificationReason: c.classificationReason,
          });
          return res.status(importResult.reusedExistingCanonicalBook ? 200 : 201).json({
            book: {
              ...book,
              id: canonicalId,
              title: importResult.canonicalBook.title,
              author: importResult.canonicalBook.author,
              chapterCount: importResult.chapters.length,
              chapters: importResult.chapters.map(mapApiChapter),
              supplementarySections: importResult.supplementarySections.map(mapApiChapter),
            },
            importResult,
          });
        }
      }

      return res.status(201).json({ book, importResult });
    } catch (err: any) {
      return res.status(422).json({
        error: err?.message || 'Could not extract text and chapters from this PDF.',
      });
    }
  });
});

bookRouter.delete('/uploads/:bookId', async (req, res) => {
  try {
    const removed = await deleteUploadedBook(String(req.params.bookId));
    if (!removed) {
      return res.status(404).json({ error: `Uploaded book "${req.params.bookId}" not found.` });
    }
    return res.json({ deleted: true, bookId: req.params.bookId });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to delete uploaded book.' });
  }
});

bookRouter.get('/:bookId', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const bookId = String(req.params.bookId);

    // Check Phase 2 canonical library first (enforcing PRIVATE_OWNER_ONLY access!)
    if (bookId.startsWith('canon-') || bookId.startsWith('priv-')) {
      const canonical = await getCanonicalBookById(bookId, req.auth?.userId ?? null);
      if (!canonical) {
        return res.status(404).json({ error: `Book "${bookId}" not found or private.` });
      }
      return res.json({
        book: {
          id: canonical.book.id,
          title: canonical.book.title,
          author: canonical.book.author,
          category: canonical.book.category,
          synopsis: canonical.book.synopsis,
          coverBg: '#0E3A4D',
          coverAccent: '#F97316',
          textColor: '#FFFFFF',
          source: canonical.book.reusePermitted ? 'curated-public-domain' : 'user-pdf',
          hasFullText: true,
          pageCount: canonical.book.pageCount,
          chapterCount: canonical.chapters.length,
          chapters: canonical.chapters.map((c) => ({
            id: c.chapterId,
            number: c.chapterOrder,
            title: c.title,
            wordCount: c.wordCount,
            estimatedReadMinutes: Math.max(1, Math.round(c.wordCount / 220)),
            estimatedPlayMinutes: 1,
            preview: c.preview,
            content: c.content,
            detectionMethod: c.detectionMethod,
            contentClass: c.contentClass,
            sectionKind: c.sectionKind,
            parentPartTitle: c.parentPartTitle,
            classificationConfidence: c.classificationConfidence,
            classificationReason: c.classificationReason,
          })),
          supplementarySections: canonical.supplementarySections.map((c) => ({
            id: c.chapterId,
            number: c.chapterOrder,
            title: c.title,
            wordCount: c.wordCount,
            estimatedReadMinutes: Math.max(1, Math.round(c.wordCount / 220)),
            estimatedPlayMinutes: 1,
            preview: c.preview,
            content: c.content,
            detectionMethod: c.detectionMethod,
            contentClass: c.contentClass,
            sectionKind: c.sectionKind,
            parentPartTitle: c.parentPartTitle,
            classificationConfidence: c.classificationConfidence,
            classificationReason: c.classificationReason,
          })),
        },
      });
    }

    if (bookId.startsWith('upload-')) {
      const uploaded = await getUploadedBookById(bookId);
      if (!uploaded) {
        return res.status(404).json({ error: `Uploaded book "${bookId}" not found.` });
      }
      return res.json({ book: uploaded });
    }

    const book = await getPublicBookDetail(bookId);
    if (!book) {
      return res.status(404).json({ error: `Book "${bookId}" not found.` });
    }
    return res.json({ book });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load book chapters' });
  }
});
