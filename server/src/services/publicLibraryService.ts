import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';
import { computeNormalizedChapterTextHash, sha256Hex } from './assetRegistryService.js';
import {
  ChapterDetectionMethod,
  ClassificationConfidence,
  extractBookChaptersIntelligently,
  extractPlainTextChaptersSync,
  SectionContentClass,
  SectionKind,
} from './chapterExtractionService.js';
import { normalizeTextKey } from './centralLibraryService.js';

const execFileAsync = promisify(execFile);
const EXTRACTION_VERSION = 'v3-classified';

async function downloadRemoteDocument(url: string, accept = 'text/html,text/plain,*/*'): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Book2Play/1.0 (+https://github.com/alphabattle07-blip/book2play)',
        Accept: accept,
      },
    });
    clearTimeout(timer);
    if (res.ok) {
      const txt = await res.text();
      if (txt && txt.length > 500) return txt;
    }
  } catch {
    // Fall back to system curl (uses verified OS TLS trust store)
  }

  const { stdout } = await execFileAsync(
    'curl',
    ['-sSfL', '--max-time', '16', '-A', 'Book2Play/1.0', url],
    { maxBuffer: 20 * 1024 * 1024 },
  );
  return stdout;
}

export interface PublicBookChapter {
  id: string;
  number: number;
  title: string;
  wordCount: number;
  estimatedReadMinutes: number;
  estimatedPlayMinutes: number;
  preview: string;
  content: string;
  detectionMethod?: ChapterDetectionMethod;
  contentClass?: SectionContentClass;
  sectionKind?: SectionKind;
  parentPartTitle?: string | null;
  classificationConfidence?: ClassificationConfidence;
  classificationReason?: string;
}

export interface PublicBookSummary {
  id: string;
  gutenbergId?: number;
  openLibraryKey?: string;
  title: string;
  author: string;
  category: string;
  synopsis: string;
  coverUrl?: string;
  coverBg: string;
  coverAccent: string;
  textColor: string;
  downloadCount?: number;
  source: 'curated-public-domain' | 'project-gutenberg' | 'open-library-catalog';
  hasFullText: boolean;
  chapterCount?: number;
  isFeatured?: boolean;
}

export interface PublicBookDetail extends PublicBookSummary {
  chapters: PublicBookChapter[];
  supplementarySections?: PublicBookChapter[];
}

interface GutendexAuthor {
  name: string;
}

interface GutendexBook {
  id: number;
  title: string;
  authors: GutendexAuthor[];
  subjects: string[];
  bookshelves: string[];
  download_count: number;
  formats: Record<string, string>;
}

const COVER_PALETTES: Array<{ bg: string; accent: string; text: string }> = [
  { bg: '#0E3A4D', accent: '#2CE080', text: '#FFFFFF' },
  { bg: '#5B2C6F', accent: '#F5BA18', text: '#FFFFFF' },
  { bg: '#1C6EA4', accent: '#E3F0FF', text: '#FFFFFF' },
  { bg: '#B03A2E', accent: '#F9E79F', text: '#FFFFFF' },
  { bg: '#1E6B4F', accent: '#A9DFBF', text: '#FFFFFF' },
  { bg: '#34495E', accent: '#5DADE2', text: '#FFFFFF' },
  { bg: '#7D6608', accent: '#FCF3CF', text: '#FFFFFF' },
];

export const CURATED_PUBLIC_BOOKS: PublicBookDetail[] = [
  {
    id: 'gutenberg-2680',
    gutenbergId: 2680,
    title: 'Meditations',
    author: 'Marcus Aurelius',
    category: 'Philosophy',
    synopsis:
      'Private reflections of the Roman Emperor on self-mastery, resilience, duty, and keeping calm amid chaos. Complete public-domain edition (Project Gutenberg #2680).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/2680/pg2680.cover.medium.jpg',
    coverBg: '#1D3557',
    coverAccent: '#A8DADC',
    textColor: '#FFFFFF',
    downloadCount: 94200,
    source: 'project-gutenberg',
    hasFullText: true,
    isFeatured: true,
    chapters: [],
  },
  {
    id: 'gutenberg-132',
    gutenbergId: 132,
    title: 'The Art of War',
    author: 'Sun Tzu',
    category: 'Strategy',
    synopsis:
      'Timeless treatise on strategy, preparation, adaptability, and winning through clarity rather than brute force. Complete public-domain edition (Project Gutenberg #132).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/132/pg132.cover.medium.jpg',
    coverBg: '#8B1E1E',
    coverAccent: '#F4D03F',
    textColor: '#FFFFFF',
    downloadCount: 81400,
    source: 'project-gutenberg',
    hasFullText: true,
    isFeatured: true,
    chapters: [],
  },
  {
    id: 'gutenberg-1232',
    gutenbergId: 1232,
    title: 'The Prince',
    author: 'Niccolò Machiavelli',
    category: 'Strategy',
    synopsis:
      'The foundational classic on political power, strategy, leadership, and human nature that inspired modern strategy books. Complete public-domain edition (Project Gutenberg #1232).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/1232/pg1232.cover.medium.jpg',
    coverBg: '#4A192C',
    coverAccent: '#F4D03F',
    textColor: '#FFFFFF',
    downloadCount: 72800,
    source: 'project-gutenberg',
    hasFullText: true,
    isFeatured: true,
    chapters: [],
  },
  {
    id: 'gutenberg-4507',
    gutenbergId: 4507,
    title: 'As a Man Thinketh',
    author: 'James Allen',
    category: 'Self-Growth',
    synopsis:
      'Classic guide to how daily thought patterns quietly shape character, habits, circumstances, and serenity. Complete public-domain edition (Project Gutenberg #4507).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/4507/pg4507.cover.medium.jpg',
    coverBg: '#1E6B4F',
    coverAccent: '#2CE080',
    textColor: '#FFFFFF',
    downloadCount: 53100,
    source: 'project-gutenberg',
    hasFullText: true,
    isFeatured: true,
    chapters: [],
  },
  {
    id: 'gutenberg-1658',
    gutenbergId: 1658,
    title: 'Phaedo',
    author: 'Plato',
    category: 'Philosophy',
    synopsis:
      'Socrates’ final philosophical dialogue on courage, reason, curiosity, and examining life with clarity. Complete public-domain edition (Project Gutenberg #1658).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/1658/pg1658.cover.medium.jpg',
    coverBg: '#726E47',
    coverAccent: '#E6E4D5',
    textColor: '#FFFFFF',
    downloadCount: 38900,
    source: 'project-gutenberg',
    hasFullText: true,
    chapters: [],
  },
  {
    id: 'gutenberg-59844',
    gutenbergId: 59844,
    title: 'The Science of Getting Rich',
    author: 'Wallace D. Wattles',
    category: 'Finance',
    synopsis:
      'Complete public-domain classic on creating value over competing, focused gratitude, and efficient daily action (Project Gutenberg #59844).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/59844/pg59844.cover.medium.jpg',
    coverBg: '#4A235A',
    coverAccent: '#A9DFBF',
    textColor: '#FFFFFF',
    downloadCount: 44700,
    source: 'project-gutenberg',
    hasFullText: true,
    chapters: [],
  },
  {
    id: 'atomic-habits',
    title: 'Atomic Habits (PoC Demo)',
    author: 'James Clear (Sample Summary)',
    category: 'Habits',
    synopsis:
      'Included PoC demo chapter illustrating the 1% compound effect, the Plateau of Latent Potential, and building repeatable daily systems.',
    coverBg: '#C8A951',
    coverAccent: '#FFFFFF',
    textColor: '#1E1A11',
    downloadCount: 120000,
    source: 'curated-public-domain',
    hasFullText: true,
    chapterCount: 1,
    isFeatured: true,
    chapters: [
      {
        id: 'chapter-1',
        number: 1,
        title: 'The Surprising Power of Atomic Habits',
        wordCount: 194,
        estimatedReadMinutes: 1,
        estimatedPlayMinutes: 1,
        preview:
          'In 2003, British Cycling believed in "the aggregation of marginal gains" — searching for a tiny 1% improvement in everything...',
        content: `In 2003, British Cycling hired Dave Brailsford as performance director. For nearly a century, British riders had achieved almost nothing at the Tour de France. Brailsford believed in "the aggregation of marginal gains" — searching for a tiny 1 percent improvement in everything related to cycling. They redesigned bike seats, rubbed alcohol on tires for better grip, tested massage gels, painted the inside of the team truck white to spot dust, and taught riders how to wash their hands to avoid colds. Five years later, British cyclists dominated the Beijing Olympics and went on to win five Tours de France in six years.

Most people overestimate one defining moment and underestimate making small daily improvements. Improving by 1 percent every day makes you 37 times better after one year, while declining by 1 percent daily drops you nearly to zero. Habits are the compound interest of self-improvement. Often you see no difference on day two or day twenty — like an ice cube sitting in a room warming from 25 to 31 degrees. Nothing melts until 32 degrees, when the stored potential finally breaks through the Plateau of Latent Potential. Forget about setting goals alone; focus on building systems instead.`,
      },
    ],
  },
];

const gutenbergBookCache = new Map<string, PublicBookDetail>();

function paletteForId(num: number) {
  return COVER_PALETTES[Math.abs(num) % COVER_PALETTES.length];
}

function formatGutenbergAuthor(authors: GutendexAuthor[]): string {
  if (!authors || authors.length === 0) return 'Unknown Author';
  const raw = authors[0].name || 'Unknown Author';
  if (raw.includes(',')) {
    const [last, first] = raw.split(',').map((s) => s.trim());
    return first ? `${first} ${last}` : last;
  }
  return raw;
}

function pickCategory(book: GutendexBook): string {
  const joined = [...(book.bookshelves || []), ...(book.subjects || [])].join(' ').toLowerCase();
  if (joined.includes('philosophy') || joined.includes('ethics')) return 'Philosophy';
  if (joined.includes('psychology') || joined.includes('mind')) return 'Psychology';
  if (joined.includes('science') || joined.includes('physics') || joined.includes('biology')) return 'Science';
  if (joined.includes('history') || joined.includes('biography')) return 'History';
  if (joined.includes('economics') || joined.includes('business')) return 'Finance';
  if (joined.includes('war') || joined.includes('politics') || joined.includes('strategy')) return 'Strategy';
  return 'Classics';
}

function mapGutendexSummary(book: GutendexBook): PublicBookSummary {
  const palette = paletteForId(book.id);
  const coverUrl = book.formats?.['image/jpeg'];
  const subjectText = (book.subjects || []).slice(0, 2).join(' • ');
  return {
    id: `gutenberg-${book.id}`,
    gutenbergId: book.id,
    title: book.title,
    author: formatGutenbergAuthor(book.authors),
    category: pickCategory(book),
    synopsis: subjectText
      ? `${subjectText}. Free full-text public-domain book from Project Gutenberg (#${book.id}).`
      : `Free full-text public-domain book from Project Gutenberg (#${book.id}).`,
    coverUrl,
    coverBg: palette.bg,
    coverAccent: palette.accent,
    textColor: palette.text,
    downloadCount: book.download_count,
    source: 'project-gutenberg',
    hasFullText: true,
  };
}

function stripGutenbergBoilerplate(rawText: string): string {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const startMatch = normalized.match(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  const endMatch = normalized.match(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  const startIdx =
    startMatch && startMatch.index !== undefined ? startMatch.index + startMatch[0].length : 0;
  const endIdx = endMatch && endMatch.index !== undefined ? endMatch.index : normalized.length;
  return normalized.slice(startIdx, endIdx).trim();
}

function cleanParagraphText(text: string): string {
  // Reflow hard-wrapped Gutenberg 72-column lines into smooth readable paragraphs
  return text
    .split(/\n{2,}/)
    .map((para) => para.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0)
    .join('\n\n');
}

export function parsePlainTextIntoChapters(rawText: string, maxChapters = 200): PublicBookChapter[] {
  return extractPlainTextChaptersSync(rawText, maxChapters);
}

async function searchOpenLibraryCatalog(query: string): Promise<PublicBookSummary[]> {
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
      const pal = paletteForId(idx + (doc.cover_i || 7));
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
        synopsis: `Copyrighted / modern title (${doc.first_publish_year || 'Modern edition'}). Full text is not in the public domain — open to paste your own chapter notes and generate a 60–90s animated play.`,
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

export async function searchPublicBooks(params: {
  search?: string;
  topic?: string;
  page?: number;
}): Promise<{
  books: PublicBookSummary[];
  totalCount: number;
  page: number;
  hasMore: boolean;
  source: 'live-gutendex' | 'live-open-library' | 'curated-fallback';
}> {
  const search = (params.search || '').trim();
  const topic = (params.topic || '').trim();
  const page = params.page && params.page > 0 ? params.page : 1;

  const curatedSummaries: PublicBookSummary[] = CURATED_PUBLIC_BOOKS.map(
    ({ chapters, ...summary }) => ({
      ...summary,
      chapterCount: chapters.length > 0 ? chapters.length : undefined,
    }),
  );

  // When user submits a search query, run Gutendex (public domain) AND Open Library (modern titles) in parallel!
  if (search && page === 1) {
    const [gutenResult, olResult] = await Promise.allSettled([
      (async () => {
        const qs = new URLSearchParams({ languages: 'en', page: '1', search });
        if (topic && topic.toLowerCase() !== 'all') qs.set('topic', topic);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 7000);
        const res = await fetch(`https://gutendex.com/books/?${qs.toString()}`, {
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (!res.ok) throw new Error(`Gutendex HTTP ${res.status}`);
        return (await res.json()) as {
          count?: number;
          next?: string | null;
          results?: GutendexBook[];
        };
      })(),
      searchOpenLibraryCatalog(search),
    ]);

    const gutenData = gutenResult.status === 'fulfilled' ? gutenResult.value : null;
    const remotePublic = (gutenData?.results || [])
      .filter((b) =>
        Boolean(
          b.formats?.['text/plain; charset=utf-8'] ||
            b.formats?.['text/plain; charset=us-ascii'] ||
            b.formats?.['text/plain'],
        ),
      )
      .map(mapGutendexSummary);

    const openLibBooks = olResult.status === 'fulfilled' ? olResult.value : [];
    const seenTitles = new Set(remotePublic.map((b) => b.title.toLowerCase()));
    const merged = [
      ...remotePublic,
      ...openLibBooks.filter((b) => !seenTitles.has(b.title.toLowerCase())),
    ];

    return {
      books: merged,
      totalCount: (gutenData?.count || 0) + openLibBooks.length,
      page: 1,
      hasMore: Boolean(gutenData?.next),
      source: remotePublic.length > 0 ? 'live-gutendex' : 'live-open-library',
    };
  }

  try {
    const qs = new URLSearchParams({ languages: 'en', page: String(page) });
    if (search) qs.set('search', search);
    if (topic && topic.toLowerCase() !== 'all') qs.set('topic', topic);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`https://gutendex.com/books/?${qs.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`Gutendex returned HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      count?: number;
      next?: string | null;
      results?: GutendexBook[];
    };

    const remoteBooks = (data.results || [])
      .filter((b) =>
        Boolean(
          b.formats?.['text/plain; charset=utf-8'] ||
            b.formats?.['text/plain; charset=us-ascii'] ||
            b.formats?.['text/plain'],
        ),
      )
      .map(mapGutendexSummary);

    // If user searched for a modern copyrighted title (e.g. "48 Laws of Power") not in Project Gutenberg,
    // also search Open Library so they find it and can paste chapter notes to animate!
    if (search && remoteBooks.length === 0 && page === 1) {
      const openLibResults = await searchOpenLibraryCatalog(search);
      return {
        books: openLibResults,
        totalCount: openLibResults.length,
        page,
        hasMore: false,
        source: 'live-open-library',
      };
    }

    if (!search && !topic && page === 1) {
      const curatedGutenbergIds = new Set(
        CURATED_PUBLIC_BOOKS.map((b) => b.gutenbergId).filter(Boolean),
      );
      const dedupedRemote = remoteBooks.filter((b) => !curatedGutenbergIds.has(b.gutenbergId));
      return {
        books: [...curatedSummaries, ...dedupedRemote],
        totalCount: data.count || remoteBooks.length,
        page,
        hasMore: Boolean(data.next),
        source: 'live-gutendex',
      };
    }

    return {
      books: remoteBooks,
      totalCount: data.count || remoteBooks.length,
      page,
      hasMore: Boolean(data.next),
      source: 'live-gutendex',
    };
  } catch {
    const lowerSearch = search.toLowerCase();
    const lowerTopic = topic.toLowerCase();
    const filtered = curatedSummaries.filter((b) => {
      const matchesSearch =
        !lowerSearch ||
        b.title.toLowerCase().includes(lowerSearch) ||
        b.author.toLowerCase().includes(lowerSearch) ||
        b.category.toLowerCase().includes(lowerSearch);
      const matchesTopic =
        !lowerTopic || lowerTopic === 'all' || b.category.toLowerCase().includes(lowerTopic);
      return matchesSearch && matchesTopic;
    });

    return {
      books: filtered,
      totalCount: filtered.length,
      page: 1,
      hasMore: false,
      source: 'curated-fallback',
    };
  }
}

async function loadPersistedGutenbergBook(
  canonicalId: string,
  gutenbergId: number,
  requestedBookId: string,
): Promise<PublicBookDetail | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    await ensureAuthSchema();
    const sql = getSql();
    const rows = (await sql`
      SELECT * FROM canonical_books
      WHERE id = ${canonicalId}
        AND metadata_json->>'extractionVersion' = ${EXTRACTION_VERSION}
      LIMIT 1
    `) as any[];
    if (!rows[0]) return null;

    const chRows = (await sql`
      SELECT * FROM canonical_chapters
      WHERE canonical_book_id = ${canonicalId}
      ORDER BY chapter_order ASC
    `) as any[];
    if (!chRows.length) return null;

    const row = rows[0];
    const meta = (row.metadata_json || {}) as Record<string, any>;
    const palette = paletteForId(gutenbergId);
    const mapRow = (c: any): PublicBookChapter => ({
      id: String(c.chapter_id),
      number: Number(c.chapter_order),
      title: String(c.title),
      wordCount: Number(c.word_count || 0),
      estimatedReadMinutes: Math.max(1, Math.round(Number(c.word_count || 0) / 220)),
      estimatedPlayMinutes: 1,
      preview: String(c.preview || ''),
      content: String(c.content_text || ''),
      detectionMethod: (c.detection_method || 'heading_pattern') as ChapterDetectionMethod,
      contentClass: (c.content_class === 'supplementary'
        ? 'supplementary'
        : 'main_chapter') as SectionContentClass,
      sectionKind: (c.section_kind || 'chapter') as SectionKind,
      parentPartTitle: c.parent_part_title ? String(c.parent_part_title) : null,
      classificationConfidence: (c.classification_confidence || 'high') as ClassificationConfidence,
      classificationReason: String(c.classification_reason || ''),
    });
    const allMapped = chRows.map(mapRow);
    const chapters = allMapped.filter((c) => c.contentClass !== 'supplementary');
    const supplementarySections = allMapped.filter((c) => c.contentClass === 'supplementary');

    return {
      id: requestedBookId,
      gutenbergId,
      title: String(row.title),
      author: String(row.author),
      category: String(row.category || 'Classics'),
      synopsis: String(row.synopsis || ''),
      coverUrl:
        typeof meta.coverUrl === 'string'
          ? meta.coverUrl
          : `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.cover.medium.jpg`,
      coverBg: typeof meta.coverBg === 'string' ? meta.coverBg : palette.bg,
      coverAccent: typeof meta.coverAccent === 'string' ? meta.coverAccent : palette.accent,
      textColor: typeof meta.textColor === 'string' ? meta.textColor : palette.text,
      downloadCount: typeof meta.downloadCount === 'number' ? meta.downloadCount : undefined,
      source: 'project-gutenberg',
      hasFullText: true,
      chapterCount: chapters.length,
      chapters,
      supplementarySections,
    };
  } catch (err: any) {
    console.warn(`[publicLibrary] Failed reading persisted Gutenberg book ${canonicalId}: ${err?.message || err}`);
    return null;
  }
}

async function persistGutenbergBookChapters(
  canonicalId: string,
  detail: PublicBookDetail,
  primaryDetectionMethod: ChapterDetectionMethod,
  confidence: string,
): Promise<void> {
  if (!isDatabaseConfigured() || !detail.chapters.length) return;
  try {
    await ensureAuthSchema();
    const sql = getSql();

    const chapterHashes = detail.chapters.map((c) => computeNormalizedChapterTextHash(c.content));
    const normalizedTextHash = computeNormalizedChapterTextHash(
      detail.chapters.map((c) => c.content).join('\n\n'),
    );
    const chapterStructureHash = sha256Hex(
      JSON.stringify({
        language: 'en',
        count: detail.chapters.length,
        chapterHashes,
      }),
    );

    const metadataJson = JSON.stringify({
      extractionVersion: EXTRACTION_VERSION,
      primaryDetectionMethod,
      confidence,
      gutenbergId: detail.gutenbergId,
      coverUrl: detail.coverUrl,
      coverBg: detail.coverBg,
      coverAccent: detail.coverAccent,
      textColor: detail.textColor,
      downloadCount: detail.downloadCount,
    });

    await sql`
      INSERT INTO canonical_books (
        id, title, normalized_title, author, normalized_author,
        language, category, synopsis,
        source_type, license_type, access_scope, reuse_permitted, owner_user_id,
        normalized_text_hash, chapter_structure_hash,
        chapter_count, page_count, processing_status, config_version, metadata_json, updated_at
      )
      VALUES (
        ${canonicalId},
        ${detail.title},
        ${normalizeTextKey(detail.title)},
        ${detail.author},
        ${normalizeTextKey(detail.author)},
        'en',
        ${detail.category},
        ${detail.synopsis},
        'PUBLIC_DOMAIN',
        'public-domain',
        'SHARED_REUSABLE',
        TRUE,
        NULL,
        ${normalizedTextHash},
        ${chapterStructureHash},
        ${detail.chapters.length},
        ${Math.max(1, Math.round(detail.chapters.reduce((s, c) => s + c.wordCount, 0) / 280))},
        'INGESTED',
        'v1',
        ${metadataJson}::jsonb,
        NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        title = EXCLUDED.title,
        author = EXCLUDED.author,
        normalized_text_hash = EXCLUDED.normalized_text_hash,
        chapter_structure_hash = EXCLUDED.chapter_structure_hash,
        chapter_count = EXCLUDED.chapter_count,
        metadata_json = EXCLUDED.metadata_json,
        updated_at = NOW()
    `;

    // Replace chapters cleanly if upgrading an earlier extraction version
    await sql`DELETE FROM canonical_chapters WHERE canonical_book_id = ${canonicalId}`;

    const allSectionsToPersist: Array<{ ch: PublicBookChapter; hash: string; cls: SectionContentClass }> = [
      ...detail.chapters.map((ch, idx) => ({
        ch,
        hash: chapterHashes[idx],
        cls: 'main_chapter' as SectionContentClass,
      })),
      ...(detail.supplementarySections || []).map((ch) => ({
        ch,
        hash: computeNormalizedChapterTextHash(ch.content),
        cls: 'supplementary' as SectionContentClass,
      })),
    ];

    const BATCH_SIZE = 20;
    for (let i = 0; i < allSectionsToPersist.length; i += BATCH_SIZE) {
      const batch = allSectionsToPersist.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(({ ch, hash, cls }) =>
          sql`
            INSERT INTO canonical_chapters (
              canonical_book_id, chapter_id, chapter_order, title,
              normalized_text_hash, word_count, preview, content_text,
              detection_method, content_class, section_kind, parent_part_title,
              classification_confidence, classification_reason,
              access_scope, reuse_permitted, owner_user_id, updated_at
            )
            VALUES (
              ${canonicalId},
              ${ch.id},
              ${ch.number},
              ${ch.title},
              ${hash},
              ${ch.wordCount},
              ${ch.preview},
              ${ch.content},
              ${ch.detectionMethod || primaryDetectionMethod},
              ${cls},
              ${ch.sectionKind || (cls === 'supplementary' ? 'supplementary_other' : 'chapter')},
              ${ch.parentPartTitle || null},
              ${ch.classificationConfidence || 'high'},
              ${ch.classificationReason || ''},
              'SHARED_REUSABLE',
              TRUE,
              NULL,
              NOW()
            )
            ON CONFLICT (canonical_book_id, chapter_id) DO UPDATE SET
              chapter_order = EXCLUDED.chapter_order,
              title = EXCLUDED.title,
              normalized_text_hash = EXCLUDED.normalized_text_hash,
              word_count = EXCLUDED.word_count,
              preview = EXCLUDED.preview,
              content_text = EXCLUDED.content_text,
              detection_method = EXCLUDED.detection_method,
              content_class = EXCLUDED.content_class,
              section_kind = EXCLUDED.section_kind,
              parent_part_title = EXCLUDED.parent_part_title,
              classification_confidence = EXCLUDED.classification_confidence,
              classification_reason = EXCLUDED.classification_reason,
              updated_at = NOW()
          `,
        ),
      );
    }
  } catch (err: any) {
    console.warn(`[publicLibrary] Failed persisting Gutenberg book ${canonicalId}: ${err?.message || err}`);
  }
}

export async function getPublicBookDetail(bookId: string): Promise<PublicBookDetail | null> {
  if (gutenbergBookCache.has(bookId)) {
    return gutenbergBookCache.get(bookId)!;
  }

  // Curated local non-Gutenberg demo (e.g. atomic-habits)
  const curated = CURATED_PUBLIC_BOOKS.find((b) => b.id === bookId && !b.gutenbergId);
  if (curated) {
    return curated;
  }

  // Handle legacy curated slugs -> Gutenberg IDs
  const legacyMap: Record<string, number> = {
    meditations: 2680,
    'art-of-war': 132,
    'as-a-man-thinketh': 4507,
    phaedo: 1658,
    'science-of-getting-rich': 59844,
    'the-prince': 1232,
  };

  const match = bookId.match(/^gutenberg-(\d+)$/);
  const gutenbergId = match ? Number(match[1]) : legacyMap[bookId];
  if (!gutenbergId) {
    return null;
  }

  const canonicalId = `gutenberg-${gutenbergId}`;

  // 1. Check Neon persistent chapter store first (reuses already-verified intelligent extraction!)
  const persisted = await loadPersistedGutenbergBook(canonicalId, gutenbergId, bookId);
  if (persisted) {
    gutenbergBookCache.set(bookId, persisted);
    gutenbergBookCache.set(canonicalId, persisted);
    return persisted;
  }

  // 2. Fetch Gutendex metadata to discover HTML/EPUB/Text formats
  const curatedMeta = CURATED_PUBLIC_BOOKS.find((b) => b.gutenbergId === gutenbergId);
  let summary: PublicBookSummary | null = curatedMeta ? { ...curatedMeta } : null;
  let preferredHtmlUrl: string | undefined;
  let preferredTextUrl: string | undefined;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const metaRes = await fetch(`https://gutendex.com/books/${gutenbergId}/`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as GutendexBook;
      summary = mapGutendexSummary(meta);
      preferredHtmlUrl =
        meta.formats?.['text/html'] ||
        meta.formats?.['text/html; charset=utf-8'] ||
        meta.formats?.['text/html; charset=iso-8859-1'];
      preferredTextUrl =
        meta.formats?.['text/plain; charset=utf-8'] ||
        meta.formats?.['text/plain; charset=us-ascii'] ||
        meta.formats?.['text/plain'];
    }
  } catch {
    // Proceed directly to Gutenberg CDN structured HTML + text downloads
  }

  // 3. Download structured HTML FIRST so we preserve native heading tags & TOC navigation!
  const htmlCandidateUrls = [
    preferredHtmlUrl,
    `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}-images.html`,
    `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.html`,
  ].filter(Boolean) as string[];

  let rawHtml = '';
  for (const url of htmlCandidateUrls) {
    try {
      const downloaded = await downloadRemoteDocument(url, 'text/html,application/xhtml+xml,*/*');
      if (downloaded && downloaded.length > 800 && /<(?:html|body|h1|h2|p|div)\b/i.test(downloaded)) {
        rawHtml = downloaded;
        break;
      }
    } catch {
      continue;
    }
  }

  const palette = paletteForId(gutenbergId);
  const fallbackSummary: PublicBookSummary = summary || {
    id: bookId,
    gutenbergId,
    title: `Project Gutenberg Book #${gutenbergId}`,
    author: 'Public Domain Author',
    category: 'Classics',
    synopsis: `Free full-text public-domain book from Project Gutenberg (#${gutenbergId}).`,
    coverUrl: `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.cover.medium.jpg`,
    coverBg: palette.bg,
    coverAccent: palette.accent,
    textColor: palette.text,
    source: 'project-gutenberg',
    hasFullText: true,
  };

  // Run HTML structural pass first; if HTML is missing or yields low confidence, also download plain text
  let rawText = '';
  let extraction = rawHtml
    ? await extractBookChaptersIntelligently({
        bookTitle: fallbackSummary.title,
        author: fallbackSummary.author,
        rawHtml,
        allowAiBoundaryDetection: false,
      })
    : null;

  if (!extraction || extraction.confidence !== 'high' || extraction.chapters.length < 2) {
    const textCandidateUrls = [
      preferredTextUrl,
      `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.txt`,
      `https://www.gutenberg.org/ebooks/${gutenbergId}.txt.utf-8`,
      `https://www.gutenberg.org/files/${gutenbergId}/${gutenbergId}-0.txt`,
    ].filter(Boolean) as string[];

    for (const url of textCandidateUrls) {
      try {
        const downloaded = await downloadRemoteDocument(url, 'text/plain,*/*');
        if (downloaded && downloaded.length > 500) {
          rawText = downloaded;
          break;
        }
      } catch {
        continue;
      }
    }

    if (!rawHtml && !rawText) {
      throw new Error(`Unable to download full text from Project Gutenberg (#${gutenbergId})`);
    }

    extraction = await extractBookChaptersIntelligently({
      bookTitle: fallbackSummary.title,
      author: fallbackSummary.author,
      rawHtml: rawHtml || null,
      rawText: rawText || null,
      allowAiBoundaryDetection: true,
    });
  }

  console.log(
    `[publicLibrary] Extracted "${fallbackSummary.title}" (#${gutenbergId}): ${extraction.chapters.length} main chapters, ${extraction.supplementarySections.length} supplementary, ${extraction.excludedPublicationSections.length} excluded via ${extraction.primaryDetectionMethod} (confidence=${extraction.confidence}, words=${extraction.inspection.totalWords})`,
  );

  const detail: PublicBookDetail = {
    ...fallbackSummary,
    id: bookId,
    chapterCount: extraction.chapters.length,
    chapters: extraction.chapters,
    supplementarySections: extraction.supplementarySections,
  };

  gutenbergBookCache.set(bookId, detail);
  gutenbergBookCache.set(canonicalId, detail);

  // Persist structured chapters in Neon so future opens & users reuse them instantly
  await persistGutenbergBookChapters(
    canonicalId,
    detail,
    extraction.primaryDetectionMethod,
    extraction.confidence,
  );

  return detail;
}
