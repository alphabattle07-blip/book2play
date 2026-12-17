import { Router } from 'express';
import { getPublicBookDetail, searchPublicBooks } from '../services/publicLibraryService.js';

export const bookRouter = Router();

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

bookRouter.get('/:bookId', async (req, res) => {
  try {
    const book = await getPublicBookDetail(req.params.bookId);
    if (!book) {
      return res.status(404).json({ error: `Book "${req.params.bookId}" not found.` });
    }
    return res.json({ book });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load book chapters' });
  }
});
