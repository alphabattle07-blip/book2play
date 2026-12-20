import { Router } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import multer from 'multer';
import { getPublicBookDetail, searchPublicBooks } from '../services/publicLibraryService.js';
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
    const isPdf =
      file.mimetype === 'application/pdf' ||
      file.originalname.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      cb(new Error('Only PDF files (.pdf) are supported.'));
      return;
    }
    cb(null, true);
  },
});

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

bookRouter.get('/uploads', async (_req, res) => {
  try {
    const books = await listUploadedBooks();
    return res.json({ books });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load uploaded PDF books' });
  }
});

bookRouter.post('/upload', (req, res) => {
  pdfUpload.single('file')(req, res, async (uploadErr: any) => {
    if (uploadErr) {
      return res.status(400).json({ error: uploadErr?.message || 'PDF upload failed.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Please select a PDF file to upload.' });
    }

    try {
      const book = await ingestUploadedPdf({
        tempFilePath: req.file.path,
        originalFileName: req.file.originalname || 'book.pdf',
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        author: typeof req.body?.author === 'string' ? req.body.author : undefined,
        category: typeof req.body?.category === 'string' ? req.body.category : undefined,
      });
      return res.status(201).json({ book });
    } catch (err: any) {
      return res.status(422).json({
        error: err?.message || 'Could not extract text and chapters from this PDF.',
      });
    }
  });
});

bookRouter.delete('/uploads/:bookId', async (req, res) => {
  try {
    const removed = await deleteUploadedBook(req.params.bookId);
    if (!removed) {
      return res.status(404).json({ error: `Uploaded book "${req.params.bookId}" not found.` });
    }
    return res.json({ deleted: true, bookId: req.params.bookId });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to delete uploaded book.' });
  }
});

bookRouter.get('/:bookId', async (req, res) => {
  try {
    const bookId = req.params.bookId;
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
