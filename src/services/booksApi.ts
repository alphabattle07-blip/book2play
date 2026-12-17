import { BookChapter, LibraryBook, LOCAL_PUBLIC_BOOKS } from '../data/publicLibraryData';

const DEFAULT_API_BASE = process.env.EXPO_PUBLIC_ANIMATION_API_URL || 'http://localhost:4100';

const PALETTES = [
  { bg: '#0E3A4D', accent: '#2CE080', text: '#FFFFFF' },
  { bg: '#5B2C6F', accent: '#F5BA18', text: '#FFFFFF' },
  { bg: '#1C6EA4', accent: '#E3F0FF', text: '#FFFFFF' },
  { bg: '#B03A2E', accent: '#F9E79F', text: '#FFFFFF' },
  { bg: '#1E6B4F', accent: '#A9DFBF', text: '#FFFFFF' },
];

export async function fetchPublicBooks(params: {
  search?: string;
  topic?: string;
  page?: number;
} = {}): Promise<{ books: LibraryBook[]; source: string }> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.topic && params.topic !== 'All') qs.set('topic', params.topic);
  if (params.page && params.page > 1) qs.set('page', String(params.page));

  // 1. Try Book2Play backend first
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`${DEFAULT_API_BASE}/api/books?${qs.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as { books?: LibraryBook[]; source?: string };
      if (Array.isArray(data.books)) {
        return { books: data.books, source: data.source || 'backend' };
      }
    }
  } catch {
    // Fall through to direct public Gutendex API
  }

  // 2. Direct free public Project Gutenberg (Gutendex) lookup if backend isn't running locally
  try {
    const gQs = new URLSearchParams({ languages: 'en' });
    if (params.search?.trim()) gQs.set('search', params.search.trim());
    if (params.topic && params.topic !== 'All') gQs.set('topic', params.topic);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://gutendex.com/books/?${gQs.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as { results?: any[] };
      const remote: LibraryBook[] = (data.results || []).slice(0, 14).map((b) => {
        const pal = PALETTES[Math.abs(b.id) % PALETTES.length];
        const rawAuthor = b.authors?.[0]?.name || 'Unknown Author';
        const author = rawAuthor.includes(',')
          ? rawAuthor
              .split(',')
              .map((s: string) => s.trim())
              .reverse()
              .join(' ')
          : rawAuthor;
        return {
          id: `gutenberg-${b.id}`,
          gutenbergId: b.id,
          title: b.title,
          author,
          category: params.topic && params.topic !== 'All' ? params.topic : 'Classics',
          synopsis: `Free public-domain book from Project Gutenberg (#${b.id}).`,
          coverUrl: b.formats?.['image/jpeg'],
          coverBg: pal.bg,
          coverAccent: pal.accent,
          textColor: pal.text,
          downloadCount: b.download_count,
          source: 'project-gutenberg',
          chapterCount: 5,
        };
      });

      if (!params.search?.trim() && (!params.topic || params.topic === 'All')) {
        const localIds = new Set(LOCAL_PUBLIC_BOOKS.map((b) => b.gutenbergId).filter(Boolean));
        return {
          books: [...LOCAL_PUBLIC_BOOKS, ...remote.filter((b) => !localIds.has(b.gutenbergId))],
          source: 'gutendex-direct',
        };
      }
      return { books: remote, source: 'gutendex-direct' };
    }
  } catch {
    // Fall through to bundled local public-domain books
  }

  // 3. Instant offline curated public-domain fallback
  const q = (params.search || '').trim().toLowerCase();
  const t = (params.topic || '').trim().toLowerCase();
  const filtered = LOCAL_PUBLIC_BOOKS.filter((b) => {
    const matchSearch =
      !q ||
      b.title.toLowerCase().includes(q) ||
      b.author.toLowerCase().includes(q) ||
      b.category.toLowerCase().includes(q);
    const matchTopic = !t || t === 'all' || b.category.toLowerCase().includes(t);
    return matchSearch && matchTopic;
  });

  return { books: filtered, source: 'offline-curated' };
}

export async function fetchBookDetail(bookId: string): Promise<LibraryBook | null> {
  // 1. Check backend (handles both curated and real Project Gutenberg text parsing!)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${DEFAULT_API_BASE}/api/books/${encodeURIComponent(bookId)}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as { book?: LibraryBook };
      if (data.book) return data.book;
    }
  } catch {
    // Fall through to local curated catalog
  }

  // 2. Local curated catalog fallback
  const local = LOCAL_PUBLIC_BOOKS.find((b) => b.id === bookId);
  if (local) return local;

  // 3. Direct Gutendex metadata fallback if user tapped a live Gutenberg book without backend running
  const match = bookId.match(/^gutenberg-(\d+)$/);
  if (match) {
    try {
      const res = await fetch(`https://gutendex.com/books/${match[1]}/`);
      if (res.ok) {
        const b = await res.json();
        const pal = PALETTES[Math.abs(b.id) % PALETTES.length];
        const chapters: BookChapter[] = [
          {
            id: 'chapter-1',
            number: 1,
            title: 'Chapter 1 (Start Book2Play server to parse full Gutenberg text)',
            wordCount: 140,
            estimatedPlayMinutes: 1,
            preview: `Opening chapter of ${b.title}. Start Book2Play/server to download and parse full chapters from Project Gutenberg.`,
            content: `${b.title} is a classic public-domain work from Project Gutenberg (#${b.id}). Its core themes explore timeless human wisdom, practical judgment, and personal discipline that readers can apply directly to daily decisions.`,
          },
        ];
        return {
          id: bookId,
          gutenbergId: b.id,
          title: b.title,
          author: b.authors?.[0]?.name || 'Unknown Author',
          category: 'Classics',
          synopsis: `Free public-domain book from Project Gutenberg (#${b.id}).`,
          coverUrl: b.formats?.['image/jpeg'],
          coverBg: pal.bg,
          coverAccent: pal.accent,
          textColor: pal.text,
          downloadCount: b.download_count,
          source: 'project-gutenberg',
          chapterCount: chapters.length,
          chapters,
        };
      }
    } catch {
      return null;
    }
  }

  return null;
}
