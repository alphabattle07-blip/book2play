import { BookChapter, LibraryBook, LOCAL_PUBLIC_BOOKS } from '../data/publicLibraryData';
import { getAnimationApiBase } from './animationApi';
import {
  loadLocalUploadedBookDetail,
  removeLocalUploadedBook,
  saveLocalUploadedBook,
} from './localPdfLibraryStorage';

const PALETTES = [
  { bg: '#0E3A4D', accent: '#2CE080', text: '#FFFFFF' },
  { bg: '#5B2C6F', accent: '#F5BA18', text: '#FFFFFF' },
  { bg: '#1C6EA4', accent: '#E3F0FF', text: '#FFFFFF' },
  { bg: '#B03A2E', accent: '#F9E79F', text: '#FFFFFF' },
  { bg: '#1E6B4F', accent: '#A9DFBF', text: '#FFFFFF' },
  { bg: '#34495E', accent: '#5DADE2', text: '#FFFFFF' },
];

const bookDetailCache = new Map<string, LibraryBook>();

export interface PublicBooksResponse {
  books: LibraryBook[];
  totalCount: number;
  page: number;
  hasMore: boolean;
  source: string;
}

function stripGutenbergBoilerplate(rawText: string): string {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const startMatch = normalized.match(
    /\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i,
  );
  const endMatch = normalized.match(
    /\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i,
  );
  const startIdx =
    startMatch && startMatch.index !== undefined ? startMatch.index + startMatch[0].length : 0;
  const endIdx = endMatch && endMatch.index !== undefined ? endMatch.index : normalized.length;
  return normalized.slice(startIdx, endIdx).trim();
}

function cleanParagraphText(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((para) => para.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0)
    .join('\n\n');
}

function parsePlainTextIntoChapters(rawText: string, maxChapters = 200): BookChapter[] {
  const clean = stripGutenbergBoilerplate(rawText);

  // Supports CHAPTER/BOOK/PART/LETTER/ESSAY (Arabic, Roman, written numbers),
  // standalone Roman numerals (I, II, III), numbered headings, and descriptive ALL-CAPS headings.
  const headingRegex =
    /^(?:(?:CHAPTER|CHAP\.?|BOOK|PART|SECTION|LETTER|ESSAY|ACT|CANTO|LESSON|STAVE|DISCOURSE)\s+(?:THE\s+)?(?:[IVXLCDM]{1,7}|\d{1,3}|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|THIRTEEN|FOURTEEN|FIFTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN|NINETEEN|TWENTY|FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH)(?:[.:—\-–\s][^\n]{0,90})?|(?:THE\s+)?(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH)\s+(?:BOOK|CHAPTER|PART|SECTION)(?:[.:—\-–\s][^\n]{0,80})?|[IVXLCDM]{1,6}[.:—\-–]\s+[A-Z][^\n]{2,80}|\n[IVXLCDM]{1,6}\.?(?=\n\n))$/gim;

  const allMatches = Array.from(clean.matchAll(headingRegex));
  const chapters: BookChapter[] = [];

  if (allMatches.length >= 2) {
    for (let i = 0; i < allMatches.length && chapters.length < maxChapters; i++) {
      const m = allMatches[i];
      const start = m.index ?? 0;
      const end = i + 1 < allMatches.length ? (allMatches[i + 1].index ?? clean.length) : clean.length;
      const heading = m[0].trim().replace(/\s+/g, ' ');
      const rawBody = clean.slice(start + m[0].length, end).trim();
      const body = cleanParagraphText(rawBody);
      const words = body.split(/\s+/).filter(Boolean);

      // Skip Table of Contents stubs
      if (words.length < 65) continue;

      const num = chapters.length + 1;
      chapters.push({
        id: `ch-${num}`,
        number: num,
        title: heading,
        wordCount: words.length,
        estimatedReadMinutes: Math.max(1, Math.round(words.length / 220)),
        estimatedPlayMinutes: 1,
        preview: body.slice(0, 165).replace(/\n/g, ' ') + '...',
        content: body,
        detectionMethod: 'heading_pattern',
      });
    }
  }

  if (chapters.length >= 2) {
    return chapters;
  }

  // Fallback: check authorial section dividers (* * *, ---) — NEVER arbitrarily chop by word count
  const dividerParts = clean
    .split(/\n\s*(?:\*\s*\*\s*\*[\s*]*|-{4,}|={4,}|#\s*#\s*#)\s*\n/g)
    .map((part) => cleanParagraphText(part))
    .filter((part) => part.split(/\s+/).filter(Boolean).length >= 250);

  if (dividerParts.length >= 2 && dividerParts.length <= maxChapters) {
    return dividerParts.map((body, idx) => {
      const wc = body.split(/\s+/).filter(Boolean).length;
      return {
        id: `ch-${idx + 1}`,
        number: idx + 1,
        title: `Part ${idx + 1}`,
        wordCount: wc,
        estimatedReadMinutes: Math.max(1, Math.round(wc / 220)),
        estimatedPlayMinutes: 1,
        preview: body.slice(0, 165).replace(/\n/g, ' ') + '...',
        content: body,
        detectionMethod: 'fallback_thematic',
      };
    });
  }

  // Single continuous work fallback — keeps original book intact without word-count chopping
  const fullClean = cleanParagraphText(clean);
  const fullWords = fullClean.split(/\s+/).filter(Boolean).length;
  if (fullWords === 0) return [];
  return [
    {
      id: 'ch-1',
      number: 1,
      title: 'Complete Work',
      wordCount: fullWords,
      estimatedReadMinutes: Math.max(1, Math.round(fullWords / 220)),
      estimatedPlayMinutes: 1,
      preview: fullClean.slice(0, 165).replace(/\n/g, ' ') + '...',
      content: fullClean,
      detectionMethod: 'fallback_single_work',
    },
  ];
}

async function searchOpenLibraryDirect(query: string): Promise<LibraryBook[]> {
  try {
    const qs = new URLSearchParams({ q: query, limit: '10' });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(`https://openlibrary.org/search.json?${qs.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as { docs?: any[] };
    return (data.docs || []).slice(0, 10).map((doc, idx) => {
      const pal = PALETTES[Math.abs(idx + (doc.cover_i || 3)) % PALETTES.length];
      const keySlug = String(doc.key || `ol-${idx}`).replace(/^\/works\//, '');
      const coverUrl = doc.cover_i
        ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
        : undefined;
      return {
        id: `openlibrary-${keySlug}`,
        openLibraryKey: doc.key,
        title: doc.title || 'Untitled',
        author: doc.author_name?.[0] || 'Unknown Author',
        category: doc.subject?.[0] || 'Modern Catalog',
        synopsis: `Modern / copyrighted book (${doc.first_publish_year || 'Modern edition'}). Full text is not in the public domain — open this book to paste your own chapter notes and turn them into a 60–90s animated play.`,
        coverUrl,
        coverBg: pal.bg,
        coverAccent: pal.accent,
        textColor: pal.text,
        source: 'open-library-catalog',
        hasFullText: false,
      };
    });
  } catch {
    return [];
  }
}

export async function fetchPublicBooks(params: {
  search?: string;
  topic?: string;
  page?: number;
} = {}): Promise<PublicBooksResponse> {
  const page = params.page && params.page > 0 ? params.page : 1;
  const qs = new URLSearchParams({ page: String(page) });
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.topic && params.topic !== 'All') qs.set('topic', params.topic);

  // 1. Try Book2Play backend first
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${getAnimationApiBase()}/api/books?${qs.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as Partial<PublicBooksResponse>;
      if (Array.isArray(data.books)) {
        return {
          books: data.books,
          totalCount: data.totalCount ?? data.books.length,
          page: data.page ?? page,
          hasMore: Boolean(data.hasMore),
          source: data.source || 'backend',
        };
      }
    }
  } catch {
    // Fall through to direct Gutendex API
  }

  // 2. If searching, query Gutendex (public domain) + Open Library (modern titles) IN PARALLEL!
  if (params.search?.trim() && page === 1) {
    const queryStr = params.search.trim();
    const [gutenRes, olRes] = await Promise.allSettled([
      (async () => {
        const gQs = new URLSearchParams({ languages: 'en', page: '1', search: queryStr });
        if (params.topic && params.topic !== 'All') gQs.set('topic', params.topic);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const res = await fetch(`https://gutendex.com/books/?${gQs.toString()}`, {
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) throw new Error(`Gutendex HTTP ${res.status}`);
        return (await res.json()) as { count?: number; next?: string | null; results?: any[] };
      })(),
      searchOpenLibraryDirect(queryStr),
    ]);

    const gData = gutenRes.status === 'fulfilled' ? gutenRes.value : null;
    const remotePublic: LibraryBook[] = (gData?.results || [])
      .filter((b) =>
        Boolean(
          b.formats?.['text/plain; charset=utf-8'] ||
            b.formats?.['text/plain; charset=us-ascii'] ||
            b.formats?.['text/plain'],
        ),
      )
      .map((b) => {
        const pal = PALETTES[Math.abs(b.id) % PALETTES.length];
        const rawAuthor = b.authors?.[0]?.name || 'Unknown Author';
        const author = rawAuthor.includes(',')
          ? rawAuthor
              .split(',')
              .map((s: string) => s.trim())
              .reverse()
              .join(' ')
          : rawAuthor;
        const subjectText = (b.subjects || []).slice(0, 2).join(' • ');
        return {
          id: `gutenberg-${b.id}`,
          gutenbergId: b.id,
          title: b.title,
          author,
          category: params.topic && params.topic !== 'All' ? params.topic : 'Classics',
          synopsis: subjectText
            ? `${subjectText}. Free full-text public-domain book from Project Gutenberg (#${b.id}).`
            : `Free full-text public-domain book from Project Gutenberg (#${b.id}).`,
          coverUrl: b.formats?.['image/jpeg'],
          coverBg: pal.bg,
          coverAccent: pal.accent,
          textColor: pal.text,
          downloadCount: b.download_count,
          source: 'project-gutenberg',
          hasFullText: true,
        };
      });

    const modern = olRes.status === 'fulfilled' ? olRes.value : [];
    const seen = new Set(remotePublic.map((b) => b.title.toLowerCase()));
    const merged = [...remotePublic, ...modern.filter((b) => !seen.has(b.title.toLowerCase()))];

    if (merged.length > 0) {
      return {
        books: merged,
        totalCount: (gData?.count || 0) + modern.length,
        page: 1,
        hasMore: Boolean(gData?.next),
        source: remotePublic.length > 0 ? 'gutendex-direct' : 'open-library-catalog',
      };
    }
  }

  // 2b. Direct free Project Gutenberg API (Gutendex) — full 32 books per page + pagination across 70,000+ books!
  try {
    const gQs = new URLSearchParams({ languages: 'en', page: String(page) });
    if (params.search?.trim()) gQs.set('search', params.search.trim());
    if (params.topic && params.topic !== 'All') gQs.set('topic', params.topic);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(`https://gutendex.com/books/?${gQs.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as {
        count?: number;
        next?: string | null;
        results?: any[];
      };

      const remote: LibraryBook[] = (data.results || [])
        .filter((b) =>
          Boolean(
            b.formats?.['text/plain; charset=utf-8'] ||
              b.formats?.['text/plain; charset=us-ascii'] ||
              b.formats?.['text/plain'],
          ),
        )
        .map((b) => {
          const pal = PALETTES[Math.abs(b.id) % PALETTES.length];
          const rawAuthor = b.authors?.[0]?.name || 'Unknown Author';
          const author = rawAuthor.includes(',')
            ? rawAuthor
                .split(',')
                .map((s: string) => s.trim())
                .reverse()
                .join(' ')
            : rawAuthor;
          const subjectText = (b.subjects || []).slice(0, 2).join(' • ');
          return {
            id: `gutenberg-${b.id}`,
            gutenbergId: b.id,
            title: b.title,
            author,
            category: params.topic && params.topic !== 'All' ? params.topic : 'Classics',
            synopsis: subjectText
              ? `${subjectText}. Free full-text public-domain book from Project Gutenberg (#${b.id}).`
              : `Free full-text public-domain book from Project Gutenberg (#${b.id}).`,
            coverUrl: b.formats?.['image/jpeg'],
            coverBg: pal.bg,
            coverAccent: pal.accent,
            textColor: pal.text,
            downloadCount: b.download_count,
            source: 'project-gutenberg',
            hasFullText: true,
          };
        });

      // If search matches no public-domain books (e.g. modern copyrighted books like "48 Laws of Power"),
      // search Open Library so users still find the book and can animate their own notes/excerpts!
      if (params.search?.trim() && remote.length === 0 && page === 1) {
        const modern = await searchOpenLibraryDirect(params.search.trim());
        return {
          books: modern,
          totalCount: modern.length,
          page: 1,
          hasMore: false,
          source: 'open-library-catalog',
        };
      }

      if (!params.search?.trim() && (!params.topic || params.topic === 'All') && page === 1) {
        const localIds = new Set(LOCAL_PUBLIC_BOOKS.map((b) => b.gutenbergId).filter(Boolean));
        return {
          books: [...LOCAL_PUBLIC_BOOKS, ...remote.filter((b) => !localIds.has(b.gutenbergId))],
          totalCount: data.count || remote.length,
          page,
          hasMore: Boolean(data.next),
          source: 'gutendex-direct',
        };
      }

      return {
        books: remote,
        totalCount: data.count || remote.length,
        page,
        hasMore: Boolean(data.next),
        source: 'gutendex-direct',
      };
    }
  } catch {
    // Fall through to offline curated list
  }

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

  return {
    books: filtered,
    totalCount: filtered.length,
    page: 1,
    hasMore: false,
    source: 'offline-curated',
  };
}

export async function fetchBookDetail(
  bookId: string,
  authToken?: string | null,
): Promise<LibraryBook | null> {
  if (bookDetailCache.has(bookId)) {
    return bookDetailCache.get(bookId)!;
  }

  // Handle legacy curated slugs
  const legacyMap: Record<string, string> = {
    meditations: 'gutenberg-2680',
    'art-of-war': 'gutenberg-132',
    'as-a-man-thinketh': 'gutenberg-4507',
    phaedo: 'gutenberg-1658',
    'science-of-getting-rich': 'gutenberg-59844',
    'the-prince': 'gutenberg-1232',
  };
  const resolvedId = legacyMap[bookId] || bookId;

  // Built-in PoC sample (atomic-habits)
  const localBuiltIn = LOCAL_PUBLIC_BOOKS.find((b) => b.id === resolvedId && b.chapters?.length);
  if (localBuiltIn) {
    bookDetailCache.set(bookId, localBuiltIn);
    return localBuiltIn;
  }

  // 0. Check phone's own local PDF storage first (instant & works offline after closing app!)
  const localStoredPdf = await loadLocalUploadedBookDetail(resolvedId);
  if (localStoredPdf && localStoredPdf.chapters && localStoredPdf.chapters.length > 0) {
    bookDetailCache.set(bookId, localStoredPdf);
    return localStoredPdf;
  }

  // 1. Try Book2Play backend first (handles uploaded/canonical books + intelligent HTML/EPUB/AI Gutenberg chapter extraction cached in Neon)
  try {
    const controller = new AbortController();
    const isBackendHosted =
      resolvedId.startsWith('upload-') ||
      resolvedId.startsWith('canon-') ||
      resolvedId.startsWith('priv-');
    const timeoutMs = isBackendHosted ? 15000 : 25000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = {};
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    const res = await fetch(`${getAnimationApiBase()}/api/books/${encodeURIComponent(resolvedId)}`, {
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as { book?: LibraryBook };
      if (data.book && data.book.chapters && data.book.chapters.length > 0) {
        bookDetailCache.set(bookId, data.book);
        return data.book;
      }
    }
  } catch {
    // Fall through to direct device-side Gutenberg full-text download & parsing!
  }

  // 2. Direct device-side Project Gutenberg full-text download & real chapter parsing!
  const gutenbergMatch = resolvedId.match(/^gutenberg-(\d+)$/);
  if (gutenbergMatch) {
    const gutenbergId = Number(gutenbergMatch[1]);
    try {
      const localMeta = LOCAL_PUBLIC_BOOKS.find((b) => b.gutenbergId === gutenbergId);
      let meta: any = null;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        const metaRes = await fetch(`https://gutendex.com/books/${gutenbergId}/`, {
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (metaRes.ok) {
          meta = await metaRes.json();
        }
      } catch {
        // Proceed straight to fast Project Gutenberg CDN full-text download
      }

      const pal = PALETTES[Math.abs(gutenbergId) % PALETTES.length];
      const rawAuthor = meta?.authors?.[0]?.name || localMeta?.author || 'Public Domain Author';
      const author = rawAuthor.includes(',')
        ? rawAuthor
            .split(',')
            .map((s: string) => s.trim())
            .reverse()
            .join(' ')
        : rawAuthor;

      // Download the REAL full plain-text book directly from Project Gutenberg CDN!
      const candidateUrls: string[] = [
        meta?.formats?.['text/plain; charset=utf-8'],
        meta?.formats?.['text/plain; charset=us-ascii'],
        meta?.formats?.['text/plain'],
        `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.txt`,
        `https://www.gutenberg.org/ebooks/${gutenbergId}.txt.utf-8`,
        `https://www.gutenberg.org/files/${gutenbergId}/${gutenbergId}-0.txt`,
      ].filter(Boolean);

      let fullText = '';
      for (const url of candidateUrls) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 15000);
          const txtRes = await fetch(url, {
            signal: controller.signal,
            headers: {
              'User-Agent': 'Book2Play/1.0 (+https://github.com/alphabattle07-blip/book2play)',
              Accept: 'text/plain,*/*',
            },
          });
          clearTimeout(timer);
          if (txtRes.ok) {
            const downloaded = await txtRes.text();
            if (downloaded && downloaded.length > 500) {
              fullText = downloaded;
              break;
            }
          }
        } catch {
          continue;
        }
      }

      if (!fullText) {
        return null;
      }

      const chapters = parsePlainTextIntoChapters(fullText, 200);
      const detail: LibraryBook = {
        id: resolvedId,
        gutenbergId,
        title: meta?.title || localMeta?.title || `Book #${gutenbergId}`,
        author,
        category: localMeta?.category || 'Classics',
        synopsis:
          localMeta?.synopsis ||
          (meta?.subjects || []).slice(0, 2).join(' • ') ||
          `Complete free public-domain book from Project Gutenberg (#${gutenbergId}).`,
        coverUrl:
          meta?.formats?.['image/jpeg'] ||
          localMeta?.coverUrl ||
          `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.cover.medium.jpg`,
        coverBg: localMeta?.coverBg || pal.bg,
        coverAccent: localMeta?.coverAccent || pal.accent,
        textColor: localMeta?.textColor || pal.text,
        downloadCount: meta?.download_count || localMeta?.downloadCount,
        source: 'project-gutenberg',
        hasFullText: true,
        chapterCount: chapters.length,
        chapters,
      };

      bookDetailCache.set(bookId, detail);
      bookDetailCache.set(resolvedId, detail);
      return detail;
    } catch {
      return null;
    }
  }

  // 3. Open Library modern/copyrighted book detail (lets user paste their own chapter excerpt/notes legally!)
  const olMatch = resolvedId.match(/^openlibrary-(.+)$/);
  if (olMatch) {
    try {
      const workRes = await fetch(`https://openlibrary.org/works/${olMatch[1]}.json`);
      if (workRes.ok) {
        const work = await workRes.json();
        const desc =
          typeof work.description === 'string'
            ? work.description
            : work.description?.value ||
              'This modern title is under copyright, so full chapters are not in the public domain. Paste your own chapter notes or excerpt to generate an animated play.';
        const coverId = work.covers?.[0];
        const detail: LibraryBook = {
          id: resolvedId,
          openLibraryKey: work.key,
          title: work.title || 'Modern Book',
          author: 'Copyrighted Edition',
          category: 'Modern Catalog',
          synopsis: desc.slice(0, 320),
          coverUrl: coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` : undefined,
          coverBg: '#0E3A4D',
          coverAccent: '#2CE080',
          textColor: '#FFFFFF',
          source: 'open-library-catalog',
          hasFullText: false,
          chapterCount: 0,
          chapters: [],
        };
        bookDetailCache.set(bookId, detail);
        return detail;
      }
    } catch {
      return null;
    }
  }

  return null;
}

export async function fetchUploadedBooks(authToken?: string | null): Promise<LibraryBook[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const headers: Record<string, string> = {};
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    const res = await fetch(`${getAnimationApiBase()}/api/books/uploads`, {
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as { books?: LibraryBook[] };
    return Array.isArray(data.books) ? data.books : [];
  } catch {
    return [];
  }
}

export interface CentralImportResult {
  matchStatus:
    | 'EXACT_CANONICAL_REUSE'
    | 'PARTIAL_CHAPTER_REUSE'
    | 'SEPARATE_EDITION'
    | 'NEW_CANONICAL'
    | 'PRIVATE_UPLOAD';
  matchConfidence: 'exact' | 'partial' | 'separate_edition' | 'private' | 'new';
  matchMessage: string;
  reusedExistingCanonicalBook: boolean;
  reusableChapterCount: number;
  availability: {
    canonicalBookId: string;
    totalChapters: number;
    readyChapterVideos: number;
    partialAssetChapters: number;
    missingChapters: number;
    fullBookVideoReady: boolean;
  };
}

export type UploadedBookWithImportResult = LibraryBook & {
  importResult?: CentralImportResult | null;
};

async function wakeBackendBeforeUpload(apiBase: string): Promise<void> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    await fetch(`${apiBase}/health`, { method: 'GET', signal: controller.signal });
    clearTimeout(timer);
  } catch {
    // Best-effort warm-up ping
  }
}

export async function uploadPdfBook(params: {
  uri: string;
  name: string;
  mimeType?: string;
  title?: string;
  author?: string;
  category?: string;
  isbn?: string;
  editionLabel?: string;
  sourceType?: 'USER_PRIVATE' | 'PUBLIC_DOMAIN' | 'LICENSED_CANONICAL';
  forceSeparateEdition?: boolean;
  authToken?: string | null;
}): Promise<UploadedBookWithImportResult> {
  const apiBase = getAnimationApiBase();
  const url = `${apiBase}/api/books/upload`;

  // Sanitize multipart filename to clean ASCII (avoids Android OkHttp/proxy quirks with spaces/unicode)
  const asciiBase = params.name
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const safeName = `${asciiBase || 'book'}.pdf`;

  const buildForm = () => {
    const form = new FormData();
    form.append('file', {
      uri: params.uri,
      name: safeName,
      type: params.mimeType || 'application/pdf',
    } as any);
    if (params.title?.trim()) form.append('title', params.title.trim());
    if (params.author?.trim()) form.append('author', params.author.trim());
    if (params.category?.trim()) form.append('category', params.category.trim());
    if (params.isbn?.trim()) form.append('isbn', params.isbn.trim());
    if (params.editionLabel?.trim()) form.append('editionLabel', params.editionLabel.trim());
    if (params.sourceType) form.append('sourceType', params.sourceType);
    if (params.forceSeparateEdition) form.append('forceSeparateEdition', 'true');
    return form;
  };

  // Wake cloud server cleanly before streaming a multi-MB PDF (prevents cold-start socket resets)
  await wakeBackendBeforeUpload(apiBase);

  // Use React Native's native XMLHttpRequest for multipart file uploads:
  // Expo SDK 58's WinterCG fetch() rejects RN's `{ uri, name, type }` FormData file part
  // with "Unsupported FormDataPart implementation", whereas XMLHttpRequest streams file://
  // and content:// URIs natively via OkHttp/NSURLSession.
  const attemptUpload = (): Promise<{
    book?: LibraryBook;
    importResult?: CentralImportResult | null;
    error?: string;
  }> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.timeout = 120000;
      xhr.setRequestHeader('Accept', 'application/json');
      if (params.authToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${params.authToken}`);
      }

      xhr.onload = () => {
        const rawText = xhr.responseText || '';
        let parsed: {
          book?: LibraryBook;
          importResult?: CentralImportResult | null;
          error?: string;
        } = {};
        try {
          parsed = JSON.parse(rawText || '{}');
        } catch {
          reject(
            new Error(
              `Upload could not complete right now (HTTP ${xhr.status}). Please try again.`,
            ),
          );
          return;
        }

        if (xhr.status >= 200 && xhr.status < 300 && parsed.book) {
          resolve(parsed);
          return;
        }
        reject(new Error(parsed?.error || `PDF upload failed (HTTP ${xhr.status})`));
      };

      xhr.onerror = () => {
        reject(new Error('Network request failed while uploading PDF. Please try again.'));
      };

      xhr.ontimeout = () => {
        reject(new Error('Upload timed out. Large PDFs can take a moment — please try again.'));
      };

      xhr.send(buildForm() as any);
    });

  let data: {
    book?: LibraryBook;
    importResult?: CentralImportResult | null;
    error?: string;
  };

  try {
    data = await attemptUpload();
  } catch (firstErr: any) {
    const msg = String(firstErr?.message || '');
    const isNetworkDrop =
      msg.includes('Network request failed') ||
      msg.includes('Failed to fetch') ||
      msg.includes('HTTP 502') ||
      msg.includes('HTTP 503');
    if (isNetworkDrop) {
      await new Promise((r) => setTimeout(r, 1500));
      data = await attemptUpload();
    } else {
      throw firstErr;
    }
  }

  if (!data.book) {
    throw new Error('Could not read chapters from this PDF. Please try another text-based PDF.');
  }

  bookDetailCache.set(data.book.id, data.book);
  await saveLocalUploadedBook(data.book);
  return {
    ...data.book,
    importResult: data.importResult ?? null,
  };
}

export async function fetchUserBookProgress(
  bookId: string,
  authToken: string,
): Promise<
  Array<{
    chapterId: string;
    completed: boolean;
    lastPositionSeconds: number;
    bookmarked: boolean;
    notes: string;
  }>
> {
  try {
    const res = await fetch(
      `${getAnimationApiBase()}/api/library/progress/${encodeURIComponent(bookId)}`,
      {
        headers: { Authorization: `Bearer ${authToken}` },
      },
    );
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.progress) ? data.progress : [];
  } catch {
    return [];
  }
}

export async function saveUserChapterProgress(
  bookId: string,
  chapterId: string,
  patch: {
    completed?: boolean;
    lastPositionSeconds?: number;
    bookmarked?: boolean;
    notes?: string;
  },
  authToken: string,
): Promise<void> {
  try {
    await fetch(
      `${getAnimationApiBase()}/api/library/progress/${encodeURIComponent(bookId)}/${encodeURIComponent(chapterId)}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(patch),
      },
    );
  } catch {
    // Non-blocking background sync
  }
}

export async function deleteUploadedBook(bookId: string): Promise<boolean> {
  bookDetailCache.delete(bookId);
  await removeLocalUploadedBook(bookId);
  return true;
}
