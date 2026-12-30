import { ChapterDetectionMethod } from './centralLibraryService.js';
import { generateGeminiJsonContent } from './geminiClient.js';

export type { ChapterDetectionMethod };

export interface ExtractedChapter {
  id: string;
  number: number;
  title: string;
  content: string;
  wordCount: number;
  detectionMethod: ChapterDetectionMethod;
  estimatedReadMinutes: number;
  estimatedPlayMinutes: number;
  preview: string;
}

export interface PdfOutlineEntry {
  title: string;
  pageIndex: number;
}

export interface PreStructuredSection {
  title: string;
  content: string;
  detectionMethod?: ChapterDetectionMethod;
}

export interface BookStructureInspection {
  totalWords: number;
  hasHtmlMarkup: boolean;
  hasEpubStructure: boolean;
  hasPdfOutline: boolean;
  hasTableOfContentsBlock: boolean;
  detectedSignals: string[];
}

export interface ExtractChaptersInput {
  bookTitle?: string;
  author?: string;
  rawHtml?: string | null;
  rawText?: string | null;
  pdfPages?: string[] | null;
  pdfOutline?: PdfOutlineEntry[] | null;
  epubSections?: PreStructuredSection[] | null;
  allowAiBoundaryDetection?: boolean;
  maxChapters?: number;
}

export interface ChapterExtractionResult {
  chapters: ExtractedChapter[];
  primaryDetectionMethod: ChapterDetectionMethod;
  inspection: BookStructureInspection;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Text Normalization & Boilerplate Stripping (preserves original wording!)
// ---------------------------------------------------------------------------

export function stripGutenbergBoilerplate(rawText: string): string {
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

export function cleanParagraphText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    // Rejoin hyphenated line wraps from PDFs/scans without altering real hyphens
    .replace(/([A-Za-z])-\n([a-z])/g, '$1$2')
    .split(/\n{2,}/)
    .map((para) => para.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0)
    .join('\n\n');
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function normalizeForCompare(str: string): string {
  return str
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d'"`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeChapter(
  number: number,
  title: string,
  content: string,
  detectionMethod: ChapterDetectionMethod,
): ExtractedChapter {
  const cleanTitle = title
    .replace(/\s+/g, ' ')
    .replace(/,\s*$/, '') // Trim trailing commas from HTML TOC links like "II.,"
    .trim()
    .slice(0, 120) || `Chapter ${number}`;
  const body = content.trim();
  const wordCount = countWords(body);
  const flatPreview = body.slice(0, 165).replace(/\n/g, ' ').trim();
  const preview = body.length > 165 ? `${flatPreview}...` : flatPreview;

  return {
    id: `ch-${number}`,
    number,
    title: cleanTitle,
    content: body,
    wordCount,
    detectionMethod,
    estimatedReadMinutes: Math.max(1, Math.round(wordCount / 220)),
    estimatedPlayMinutes: 1,
    preview,
  };
}

// ---------------------------------------------------------------------------
// Roman Numeral & Written-Number Parsers
// ---------------------------------------------------------------------------

const STRICT_ROMAN_RE =
  /^(?:C{0,2})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/i;

export function parseRomanNumeral(token: string): number | null {
  const s = token.trim().toUpperCase();
  if (!s || s.length > 10 || !STRICT_ROMAN_RE.test(s)) return null;
  const vals: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const cur = vals[s[i]];
    const next = vals[s[i + 1]] ?? 0;
    if (!cur) return null;
    total += cur < next ? -cur : cur;
  }
  return total > 0 && total <= 250 ? total : null;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1, first: 1,
  two: 2, second: 2,
  three: 3, third: 3,
  four: 4, fourth: 4,
  five: 5, fifth: 5,
  six: 6, sixth: 6,
  seven: 7, seventh: 7,
  eight: 8, eighth: 8,
  nine: 9, ninth: 9,
  ten: 10, tenth: 10,
  eleven: 11, eleventh: 11,
  twelve: 12, twelfth: 12,
  thirteen: 13, thirteenth: 13,
  fourteen: 14, fourteenth: 14,
  fifteen: 15, fifteenth: 15,
  sixteen: 16, sixteenth: 16,
  seventeen: 17, seventeenth: 17,
  eighteen: 18, eighteenth: 18,
  nineteen: 19, nineteenth: 19,
  twenty: 20, twentieth: 20,
  thirty: 30, thirtieth: 30,
  forty: 40, fortieth: 40,
  fifty: 50, fiftieth: 50,
  sixty: 60, sixtieth: 60,
  seventy: 70, seventieth: 70,
  eighty: 80, eightieth: 80,
  ninety: 90, ninetieth: 90,
};

export function parseNumberToken(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase().replace(/\.$/, '');
  if (!cleaned) return null;
  if (/^\d{1,3}$/.test(cleaned)) {
    const n = Number(cleaned);
    return n > 0 && n <= 300 ? n : null;
  }
  if (WORD_NUMBERS[cleaned] !== undefined) {
    return WORD_NUMBERS[cleaned];
  }
  // Compound written numbers: "twenty-one", "twenty first", "thirty-fourth"
  const compound = cleaned.match(
    /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth)$/,
  );
  if (compound) {
    return WORD_NUMBERS[compound[1]] + WORD_NUMBERS[compound[2]];
  }
  return parseRomanNumeral(cleaned);
}

const BOILERPLATE_HEADING_SET = new Set([
  'cover',
  'title page',
  'half title',
  'copyright',
  'copyright page',
  'contents',
  'table of contents',
  'illustrations',
  'list of illustrations',
  'list of figures',
  'list of plates',
  'index',
  'footnotes',
  'endnotes',
  'notes',
  'bibliography',
  'references',
  'acknowledgments',
  'acknowledgements',
  'dedication',
  'about the author',
  'colophon',
  'transcribers note',
  'transcriber note',
  'transcribers notes',
  'editors note',
  'editor note',
  'publishers note',
  'praise',
  'also by',
  'glossary',
  'the end',
  'end',
  'finis',
  'project gutenberg',
]);

function isBoilerplateTitle(title: string, bookTitle?: string, author?: string): boolean {
  const norm = normalizeForCompare(title);
  if (!norm) return true;
  if (BOILERPLATE_HEADING_SET.has(norm)) return true;
  if (
    norm.includes('project gutenberg') ||
    norm.includes('gutenberg etext') ||
    norm.includes('gutenberg ebook') ||
    norm.startsWith('transcriber') ||
    norm.startsWith('produced by') ||
    norm.startsWith('list of illustration') ||
    norm.startsWith('table of contents') ||
    norm === 'by' ||
    (norm.startsWith('by ') && norm.length < 48)
  ) {
    return true;
  }
  if (bookTitle) {
    const normBook = normalizeForCompare(bookTitle);
    if (normBook && norm === normBook) return true;
  }
  if (author) {
    const normAuthor = normalizeForCompare(author);
    if (normAuthor && (norm === normAuthor || norm === `by ${normAuthor}`)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// HTML Entity Decoding & Text Conversion (zero-dependency, deterministic)
// ---------------------------------------------------------------------------

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  copy: '©',
  sect: '§',
  para: '¶',
  bull: '•',
  middot: '·',
  deg: '°',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  auml: 'ä',
  oacute: 'ó',
  ograve: 'ò',
  ocirc: 'ô',
  ouml: 'ö',
  uacute: 'ú',
  uuml: 'ü',
  ntilde: 'ñ',
  ccedil: 'ç',
  aelig: 'æ',
  oelig: 'œ',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (_match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? ' ';
  });
}

function stripGutenbergHtmlBoilerplate(rawHtml: string): string {
  let html = rawHtml;

  // Extract <body> if present
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) {
    html = bodyMatch[1];
  }

  // Remove <script>, <style>, <noscript>, <svg>
  html = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  // Remove Gutenberg boilerplate <section class="pg-boilerplate" ...> blocks
  html = html.replace(
    /<section\b[^>]*class=["'][^"']*pg-boilerplate[^"']*["'][^>]*>[\s\S]*?<\/section>/gi,
    '',
  );

  // Remove Gutenberg pg-header / pg-footer divs if present
  html = html
    .replace(/<div\b[^>]*id=["']pg-header["'][^>]*>[\s\S]*?<\/div>/gi, '')
    .replace(/<div\b[^>]*id=["']pg-footer["'][^>]*>[\s\S]*?<\/div>/gi, '');

  // Also trim any remaining *** START / END OF PROJECT GUTENBERG *** markers
  const startMarker = html.match(
    /\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^<*\n]*\*\*\*/i,
  );
  if (startMarker && startMarker.index !== undefined) {
    const afterTag = html.indexOf('>', startMarker.index + startMarker[0].length);
    html = html.slice(afterTag !== -1 && afterTag - (startMarker.index + startMarker[0].length) < 60 ? afterTag + 1 : startMarker.index + startMarker[0].length);
  }
  const endMarker = html.match(
    /\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^<*\n]*\*\*\*/i,
  );
  if (endMarker && endMarker.index !== undefined) {
    html = html.slice(0, endMarker.index);
  }

  return html.trim();
}

export function htmlFragmentToText(fragment: string): string {
  let s = fragment;
  // Remove printer page-number annotations like <span class="pagenum">[Pg 12]</span>
  s = s.replace(
    /<span\b[^>]*class=["'][^"']*\bpagenum\b[^"']*["'][^>]*>[\s\S]*?<\/span>/gi,
    '',
  );
  // Remove inline footnote anchor tags like <a class="pginternal" href="#Footnote_1">[1]</a>?
  // Keep original prose intact; only remove visually hidden / pagebreak anchors
  s = s.replace(/<a\b[^>]*class=["'][^"']*\bpagenum\b[^"']*["'][^>]*>[\s\S]*?<\/a>/gi, '');
  // Convert block boundaries into paragraph breaks
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(
    /<\/?(?:p|div|section|article|blockquote|li|tr|h[1-6]|hr|pre|table|ul|ol|dt|dd)\b[^>]*>/gi,
    '\n\n',
  );
  // Strip remaining HTML tags
  s = s.replace(/<[^>]+>/g, '');
  s = decodeHtmlEntities(s);
  return cleanParagraphText(s);
}

function stripLeadingDuplicateHeading(body: string, title: string): string {
  const normTitle = normalizeForCompare(title);
  if (!normTitle) return body;
  const paragraphs = body.split('\n\n');
  if (paragraphs.length <= 1) return body;

  // Remove up to first 2 short leading paragraphs if they verbatim match (or together match) the chapter title
  const firstNorm = normalizeForCompare(paragraphs[0]);
  if (firstNorm === normTitle) {
    return paragraphs.slice(1).join('\n\n').trim();
  }
  if (paragraphs.length > 2) {
    const firstTwoNorm = normalizeForCompare(`${paragraphs[0]} ${paragraphs[1]}`);
    if (firstTwoNorm === normTitle) {
      return paragraphs.slice(2).join('\n\n').trim();
    }
  }
  return body;
}

// ---------------------------------------------------------------------------
// Stage 1A: HTML Structural Extraction (TOC Anchors, div.chapter, h1/h2/h3)
// ---------------------------------------------------------------------------

interface HtmlHeadingToken {
  tag: 'h1' | 'h2' | 'h3' | 'h4';
  level: number;
  start: number;
  end: number;
  text: string;
}

function extractHtmlHeadings(html: string): HtmlHeadingToken[] {
  const tokens: HtmlHeadingToken[] = [];
  const re = /<(h[1-4])\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const tag = match[1].toLowerCase() as 'h1' | 'h2' | 'h3' | 'h4';
    const rawInner = match[2]
      .replace(/<span\b[^>]*class=["'][^"']*\bpagenum\b[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, '')
      .replace(/<br\s*\/?>/gi, ' — ')
      .replace(/<[^>]+>/g, ' ');
    const text = decodeHtmlEntities(rawInner).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    tokens.push({
      tag,
      level: Number(tag[1]),
      start: match.index,
      end: match.index + match[0].length,
      text,
    });
  }
  return tokens;
}

function mergeAdjacentSubHeadings(
  headings: HtmlHeadingToken[],
  html: string,
): HtmlHeadingToken[] {
  const merged: HtmlHeadingToken[] = [];
  for (let i = 0; i < headings.length; i++) {
    const cur = { ...headings[i] };
    // Look ahead: if next heading immediately follows with ~0 prose words between them (e.g. <h2>CHAPTER I</h2><h3>Title</h3>)
    while (i + 1 < headings.length) {
      const next = headings[i + 1];
      const betweenText = htmlFragmentToText(html.slice(cur.end, next.start));
      if (countWords(betweenText) <= 2 && next.text.length <= 100 && next.level >= cur.level) {
        if (normalizeForCompare(cur.text) !== normalizeForCompare(next.text)) {
          cur.text = `${cur.text} — ${next.text}`;
        }
        cur.end = next.end;
        i++;
      } else {
        break;
      }
    }
    merged.push(cur);
  }
  return merged;
}

function extractChaptersFromHtmlTocLinks(
  cleanHtml: string,
  totalWords: number,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): ExtractedChapter[] {
  // Look for internal anchor links <a href="#anchor">Label</a> primarily in the first 30% of HTML (TOC region)
  const tocSearchEnd = Math.min(cleanHtml.length, Math.max(40_000, Math.floor(cleanHtml.length * 0.35)));
  const tocSlice = cleanHtml.slice(0, tocSearchEnd);

  const linkRe = /<a\b[^>]*href=["']#([^"'\s>]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const rawLinks: Array<{ targetId: string; label: string }> = [];
  const seenIds = new Set<string>();
  let m: RegExpExecArray | null;

  while ((m = linkRe.exec(tocSlice)) !== null) {
    const targetId = m[1].trim();
    const label = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();

    if (!targetId || !label || label.length > 130) continue;
    // Skip footnotes, page links, illustrations, back-to-top links
    if (/^(?:fn|footnote|note|page|pg|fig|illus|plate|toc|top|back|ref|endnote)/i.test(targetId)) {
      continue;
    }
    if (/^\[\d+\]$|^\d{1,4}$/.test(label)) continue;
    if (isBoilerplateTitle(label, bookTitle, author)) continue;
    if (seenIds.has(targetId)) continue;
    seenIds.add(targetId);
    rawLinks.push({ targetId, label });
  }

  if (rawLinks.length < 2) return [];

  // Locate each anchor target in the full HTML document
  const located: Array<{ targetId: string; label: string; pos: number }> = [];
  for (const link of rawLinks) {
    const escaped = link.targetId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const targetRe = new RegExp(`(?:id|name)=["']${escaped}["']`, 'i');
    const targetMatch = targetRe.exec(cleanHtml);
    if (!targetMatch) continue;
    // Walk back to start of the enclosing opening tag `<...`
    const tagStart = cleanHtml.lastIndexOf('<', targetMatch.index);
    const pos = tagStart !== -1 ? tagStart : targetMatch.index;
    located.push({ ...link, pos });
  }

  if (located.length < 2) return [];

  // Sort strictly by document position and deduplicate near-identical offsets
  located.sort((a, b) => a.pos - b.pos);
  const ordered: typeof located = [];
  for (const item of located) {
    if (!ordered.length || item.pos - ordered[ordered.length - 1].pos > 30) {
      ordered.push(item);
    }
  }

  if (ordered.length < 2) return [];

  // Check if the TOC links point ONLY to 2–3 huge macro parts that contain many sub-chapters inside
  const chapters: ExtractedChapter[] = [];
  const minWords = totalWords < 4000 ? 35 : 65;

  for (let i = 0; i < ordered.length && chapters.length < maxChapters; i++) {
    const start = ordered[i].pos;
    const end = i + 1 < ordered.length ? ordered[i + 1].pos : cleanHtml.length;
    const rawBody = htmlFragmentToText(cleanHtml.slice(start, end));
    const body = stripLeadingDuplicateHeading(rawBody, ordered[i].label);
    if (countWords(body) < minWords) continue;
    chapters.push(makeChapter(chapters.length + 1, ordered[i].label, body, 'html_structure'));
  }

  // Validate coverage: ensure TOC anchors actually represent the book (not just 2 footnote links)
  const extractedWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
  if (chapters.length < 2 || extractedWords < totalWords * 0.55) {
    return [];
  }

  // If TOC gave only 2–4 giant parts (>14,000 words each), let heading hierarchy check if finer chapters exist
  const maxChWords = Math.max(...chapters.map((c) => c.wordCount));
  if (chapters.length <= 4 && maxChWords > 14_000) {
    const subHeadings = extractHtmlHeadings(cleanHtml).filter(
      (h) => !isBoilerplateTitle(h.text, bookTitle, author) && (h.level === 2 || h.level === 3),
    );
    if (subHeadings.length >= chapters.length * 2 + 2) {
      return [];
    }
  }

  return chapters;
}

function extractChaptersFromHtmlDivChapters(
  cleanHtml: string,
  totalWords: number,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): ExtractedChapter[] {
  const openRe = /<(?:div|section)\b[^>]*class=["'][^"']*\bchapter\b[^"']*["'][^>]*>/gi;
  const starts: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(cleanHtml)) !== null) {
    starts.push(m.index);
  }
  if (starts.length < 2) return [];

  const chapters: ExtractedChapter[] = [];
  const minWords = totalWords < 4000 ? 35 : 65;

  for (let i = 0; i < starts.length && chapters.length < maxChapters; i++) {
    const slice = cleanHtml.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : cleanHtml.length);
    const headings = mergeAdjacentSubHeadings(extractHtmlHeadings(slice), slice);
    // If the chapter container explicitly begins with a boilerplate heading (e.g., Bibliography, Notes,
    // Dedication, Glossary, Preface to Project Gutenberg), skip the entire container!
    if (headings.length > 0 && isBoilerplateTitle(headings[0].text, bookTitle, author)) {
      continue;
    }
    const heading = headings[0];
    const title = heading?.text || `Chapter ${chapters.length + 1}`;
    if (isBoilerplateTitle(title, bookTitle, author)) continue;

    const rawBody = htmlFragmentToText(heading ? slice.slice(heading.end) : slice);
    const body = stripLeadingDuplicateHeading(rawBody, title);
    if (countWords(body) < minWords) continue;

    chapters.push(makeChapter(chapters.length + 1, title, body, 'html_structure'));
  }

  const extractedWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
  if (chapters.length < 2 || extractedWords < totalWords * 0.5) {
    return [];
  }
  return chapters;
}

function extractChaptersFromHtmlHeadings(
  cleanHtml: string,
  totalWords: number,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): ExtractedChapter[] {
  const allHeadings = mergeAdjacentSubHeadings(extractHtmlHeadings(cleanHtml), cleanHtml).filter(
    (h) => !isBoilerplateTitle(h.text, bookTitle, author) && h.text.length <= 130,
  );
  if (allHeadings.length < 2) return [];

  // Choose the cleanest heading level (prefer h2, then h3, then h1; avoid mixing minor h4 subheadings)
  const byLevel = new Map<number, HtmlHeadingToken[]>();
  for (const h of allHeadings) {
    if (h.level > 3) continue;
    const arr = byLevel.get(h.level) || [];
    arr.push(h);
    byLevel.set(h.level, arr);
  }

  const candidatesByLevel: Array<{ level: number; chapters: ExtractedChapter[]; score: number }> = [];
  const minWords = totalWords < 4000 ? 35 : 65;

  for (const [level, list] of byLevel.entries()) {
    if (list.length < 2) continue;
    const chapters: ExtractedChapter[] = [];
    for (let i = 0; i < list.length && chapters.length < maxChapters; i++) {
      const start = list[i].end;
      const end = i + 1 < list.length ? list[i + 1].start : cleanHtml.length;
      const body = stripLeadingDuplicateHeading(
        htmlFragmentToText(cleanHtml.slice(start, end)),
        list[i].text,
      );
      if (countWords(body) < minWords) continue;
      chapters.push(makeChapter(chapters.length + 1, list[i].text, body, 'html_structure'));
    }

    if (chapters.length < 2) continue;
    const extractedWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
    const coverage = extractedWords / Math.max(1, totalWords);
    const avgWords = extractedWords / chapters.length;
    const maxChWords = Math.max(...chapters.map((c) => c.wordCount));

    if (coverage < 0.5) continue;
    // Penalize over-fragmented minor subheadings (< 130 words avg on long books) or giant merged blobs
    let score = coverage * 100;
    if (level === 2) score += 15;
    if (level === 3) score += 8;
    if (avgWords >= 250 && avgWords <= 8000) score += 20;
    if (totalWords > 5000 && avgWords < 120) score -= 45;
    if (maxChWords > 15_000) score -= 25;
    // Bonus if headings clearly look like chapters (CHAPTER/BOOK/PART/Roman)
    const chapterLikeCount = chapters.filter((c) => isExplicitChapterHeading(c.title)).length;
    score += (chapterLikeCount / chapters.length) * 25;

    candidatesByLevel.push({ level, chapters, score });
  }

  candidatesByLevel.sort((a, b) => b.score - a.score);
  return candidatesByLevel[0]?.chapters || [];
}

function extractChaptersFromHtml(
  rawHtml: string,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): { chapters: ExtractedChapter[]; plainTextFallback: string } {
  const cleanHtml = stripGutenbergHtmlBoilerplate(rawHtml);
  const plainTextFallback = htmlFragmentToText(cleanHtml);
  const totalWords = countWords(plainTextFallback);

  // 1. Try explicit <div class="chapter"> containers (most authoritative in modern Gutenberg HTML)
  const divChapters = extractChaptersFromHtmlDivChapters(
    cleanHtml,
    totalWords,
    bookTitle,
    author,
    maxChapters,
  );
  // 2. Try HTML TOC anchor links
  const tocChapters = extractChaptersFromHtmlTocLinks(
    cleanHtml,
    totalWords,
    bookTitle,
    author,
    maxChapters,
  );
  // 3. Try HTML heading hierarchy (<h2> / <h3> / <h1>)
  const headingChapters = extractChaptersFromHtmlHeadings(
    cleanHtml,
    totalWords,
    bookTitle,
    author,
    maxChapters,
  );

  // Pick the highest-quality HTML structural result
  const options = [
    { name: 'div.chapter', chapters: divChapters, priority: 3 },
    { name: 'toc_links', chapters: tocChapters, priority: 2 },
    { name: 'headings', chapters: headingChapters, priority: 1 },
  ].filter((o) => o.chapters.length >= 2);

  if (options.length === 0) {
    return { chapters: [], plainTextFallback };
  }

  // Prefer the option that avoids giant >14k merged chapters and has solid coverage
  options.sort((a, b) => {
    const scoreOpt = (opt: typeof a): number => {
      const words = opt.chapters.reduce((s, c) => s + c.wordCount, 0);
      const coverage = words / Math.max(1, totalWords);
      const maxW = Math.max(...opt.chapters.map((c) => c.wordCount));
      const avgW = words / opt.chapters.length;
      let sc = coverage * 100 + opt.priority * 6;
      if (maxW > 14_000) sc -= 30;
      if (totalWords > 5000 && avgW < 110) sc -= 40;
      return sc;
    };
    return scoreOpt(b) - scoreOpt(a);
  });

  return { chapters: options[0].chapters, plainTextFallback };
}

// ---------------------------------------------------------------------------
// Stage 1B: PDF Native Outline Structural Extraction
// ---------------------------------------------------------------------------

function looksLikeTocLineWithPageNum(heading: string): boolean {
  const h = heading.trim();
  if (/\.{3,}\s*\d{1,4}\s*$/.test(h)) return true;
  const rest = h
    .replace(
      /^\s*(?:CHAPTER|PART|BOOK|SECTION|LESSON|UNIT|MODULE)\s+(?:[IVXLCDM]+|\d+|[A-Z-]+)\b/i,
      '',
    )
    .trim();
  if (!rest) return false;
  return /[A-Za-z][^\n]{2,}\s+\d{1,4}\s*$/.test(rest);
}

function parseExplicitChapterNumber(heading: string): number | null {
  const h = heading.trim();
  // Prefix form: CHAPTER XII, Book One, Part 3, Lesson Twenty-One
  const prefix = h.match(
    /^(?:CHAPTER|CHAP\.?|BOOK|PART|SECTION|LETTER|ESSAY|CANTO|ACT|LESSON|UNIT|MODULE|STAVE|DISCOURSE|MEDITATION|LECTURE|TALE|ADVENTURE)\s+(?:THE\s+)?([IVXLCDM]+|\d+|[A-Z]+(?:[\s-][A-Z]+)?)\b/i,
  );
  if (prefix) {
    return parseNumberToken(prefix[1]);
  }
  // Ordinal prefix form: FIRST BOOK, THE SECOND CHAPTER, TWELFTH PART
  const ordinal = h.match(
    /^(?:THE\s+)?(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH|SIXTEENTH|SEVENTEENTH|EIGHTEENTH|NINETEENTH|TWENTIETH|TWENTY[\s-](?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH)|THIRTIETH)\s+(?:BOOK|CHAPTER|PART|SECTION|LETTER|DISCOURSE|CANTO)\b/i,
  );
  if (ordinal) {
    return parseNumberToken(ordinal[1]);
  }
  // Leading Roman or Arabic numeral: "IV. Title", "12. Title", "IV"
  const leading = h.match(/^([IVXLCDM]{1,7}|\d{1,3})(?:[.:—\-\s]|$)/);
  if (leading) {
    return parseNumberToken(leading[1]);
  }
  return null;
}

function isExplicitChapterHeading(heading: string): boolean {
  const h = heading.trim();
  if (
    /^(?:CHAPTER|CHAP\.?|BOOK|PART|SECTION|LETTER|ESSAY|CANTO|ACT|LESSON|UNIT|MODULE|STAVE|DISCOURSE|MEDITATION|SERMON|LECTURE|TALE|ADVENTURE)\s+(?:THE\s+)?(?:[IVXLCDM]+|\d+|[A-Z]+(?:[\s-][A-Z]+)?)\b/i.test(
      h,
    )
  ) {
    return true;
  }
  if (
    /^(?:THE\s+)?(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH|SIXTEENTH|SEVENTEENTH|EIGHTEENTH|NINETEENTH|TWENTIETH)\s+(?:BOOK|CHAPTER|PART|SECTION|LETTER|DISCOURSE|CANTO)\b/i.test(
      h,
    )
  ) {
    return true;
  }
  return false;
}

function extractChaptersFromPdfOutline(
  outline: PdfOutlineEntry[],
  pdfPages: string[],
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): ExtractedChapter[] {
  if (!outline.length || !pdfPages.length) return [];

  const sorted = [...outline]
    .filter(
      (e) =>
        e.title &&
        Number.isInteger(e.pageIndex) &&
        e.pageIndex >= 0 &&
        e.pageIndex < pdfPages.length,
    )
    .sort((a, b) => a.pageIndex - b.pageIndex);

  const deduped: PdfOutlineEntry[] = [];
  for (const item of sorted) {
    if (!deduped.length || item.pageIndex > deduped[deduped.length - 1].pageIndex) {
      deduped.push(item);
    }
  }
  if (deduped.length < 2) return [];

  const rawChapters: Array<{ chapNum: number | null; title: string; body: string }> = [];
  for (let i = 0; i < deduped.length && rawChapters.length < maxChapters; i++) {
    const { title, pageIndex: startP } = deduped[i];
    if (isBoilerplateTitle(title, bookTitle, author) || looksLikeTocLineWithPageNum(title)) {
      continue;
    }
    const endP = i + 1 < deduped.length ? deduped[i + 1].pageIndex : pdfPages.length;
    const sliceEnd = Math.max(startP + 1, Math.min(endP, pdfPages.length));
    const body = cleanParagraphText(pdfPages.slice(startP, sliceEnd).join('\n\n'));
    if (countWords(body) < 60) continue;
    rawChapters.push({
      chapNum: parseExplicitChapterNumber(title),
      title: title.trim(),
      body,
    });
  }

  // Ensure bogus higher-numbered TOC spillover never precedes real Chapter 1
  const firstCh1 = rawChapters.findIndex((c) => c.chapNum === 1);
  const cleaned =
    firstCh1 > 0
      ? [...rawChapters.slice(0, firstCh1).filter((c) => c.chapNum === null), ...rawChapters.slice(firstCh1)]
      : rawChapters;

  const totalPagesWords = countWords(cleanParagraphText(pdfPages.join('\n\n')));
  const chapters = cleaned
    .slice(0, maxChapters)
    .map((c, idx) => makeChapter(idx + 1, c.title, c.body, 'pdf_outline'));

  const extractedWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
  if (chapters.length < 2 || extractedWords < totalPagesWords * 0.45) {
    return [];
  }
  return chapters;
}

// ---------------------------------------------------------------------------
// Stage 2A: Plain-Text TOC-Anchored Chapter Detection
// ---------------------------------------------------------------------------

interface IndexedLine {
  lineIndex: number;
  text: string;
  trimmed: string;
  charStart: number;
  charEnd: number;
  blankBefore: boolean;
  blankAfter: boolean;
}

function buildIndexedLines(rawText: string): IndexedLine[] {
  const rawLines = rawText.split('\n');
  const lines: IndexedLine[] = [];
  let offset = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const text = rawLines[i];
    const trimmed = text.trim();
    const charStart = offset;
    const charEnd = offset + text.length;
    offset = charEnd + 1;

    lines.push({
      lineIndex: i,
      text,
      trimmed,
      charStart,
      charEnd,
      blankBefore: i === 0 || rawLines[i - 1].trim() === '',
      blankAfter: i === rawLines.length - 1 || rawLines[i + 1].trim() === '',
    });
  }
  return lines;
}

function cleanTocEntryTitle(rawLine: string): string {
  return rawLine
    .replace(/\.{2,}\s*\d{1,4}\s*$/, '') // Dotted leaders + page number
    .replace(/\s{2,}\d{1,4}\s*$/, '') // Wide spacing + page number
    .replace(/\s+\d{1,4}\s*$/, (m, _off, full) => {
      // Only strip trailing number if there's substantive alphabetic text before it (not "Chapter 1")
      const prefix = full.slice(0, full.length - m.length).trim();
      if (/^(?:CHAPTER|BOOK|PART|SECTION|LETTER|ESSAY|LESSON|ACT|CANTO)$/i.test(prefix)) {
        return m;
      }
      return '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingNumberPrefix(title: string): string {
  return title
    .replace(
      /^(?:(?:CHAPTER|CHAP\.?|BOOK|PART|SECTION|LETTER|ESSAY|LESSON|ACT|CANTO)\s+)?(?:[IVXLCDM]{1,7}|\d{1,3})\s*[.:—\-–]\s*/i,
      '',
    )
    .trim();
}

function extractChaptersViaTocAnchors(
  cleanText: string,
  lines: IndexedLine[],
  totalWords: number,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): ExtractedChapter[] {
  const maxScanLine = Math.min(lines.length, Math.max(220, Math.floor(lines.length * 0.16)));

  // Find a standalone "CONTENTS" or "TABLE OF CONTENTS" line near the beginning
  let tocHeaderIdx = -1;
  for (let i = 0; i < maxScanLine; i++) {
    const norm = normalizeForCompare(lines[i].trimmed);
    if (norm === 'contents' || norm === 'table of contents') {
      tocHeaderIdx = i;
      break;
    }
  }
  if (tocHeaderIdx === -1) return [];

  // Collect TOC entries right after the header
  const tocEntries: Array<{ rawTitle: string; coreTitle: string; normRaw: string; normCore: string }> = [];
  let tocEndLineIdx = tocHeaderIdx + 1;
  let consecutiveBlanks = 0;

  for (let i = tocHeaderIdx + 1; i < Math.min(lines.length, tocHeaderIdx + 180); i++) {
    const ln = lines[i].trimmed;
    if (!ln) {
      consecutiveBlanks++;
      // Three or more blank lines after we already collected entries marks the end of TOC
      if (consecutiveBlanks >= 3 && tocEntries.length >= 2) {
        tocEndLineIdx = i;
        break;
      }
      continue;
    }
    consecutiveBlanks = 0;

    // Stop if we hit a full prose paragraph
    if (ln.length > 125 || (ln.length > 80 && /[.!?]$/.test(ln) && !/\.{3,}\s*\d+$/.test(ln))) {
      tocEndLineIdx = i;
      break;
    }

    const cleaned = cleanTocEntryTitle(ln);
    if (!cleaned || cleaned.length < 2) continue;

    // If this line repeats our VERY FIRST TOC entry after we already have >= 2 entries, the real body just started!
    const normCleaned = normalizeForCompare(cleaned);
    if (
      tocEntries.length >= 2 &&
      (normCleaned === tocEntries[0].normRaw ||
        (tocEntries[0].normCore.length >= 4 && normCleaned === tocEntries[0].normCore))
    ) {
      tocEndLineIdx = i;
      break;
    }

    if (isBoilerplateTitle(cleaned, bookTitle, author)) continue;
    // Skip column header lines like "CHAPTER   PAGE"
    if (/^(?:chapter|page|section|no\.?)(?:\s+page)?$/i.test(cleaned)) continue;

    const core = stripLeadingNumberPrefix(cleaned) || cleaned;
    const normCore = normalizeForCompare(core);
    if (!normCleaned) continue;

    tocEntries.push({
      rawTitle: cleaned,
      coreTitle: core,
      normRaw: normCleaned,
      normCore,
    });
    tocEndLineIdx = i + 1;
  }

  if (tocEntries.length < 2) return [];

  // Now search strictly in the body (at or after tocEndLineIdx) in strict sequential order!
  const matchedAnchors: Array<{ title: string; startChar: number; bodyStartChar: number }> = [];
  let searchFrom = tocEndLineIdx;

  for (const entry of tocEntries) {
    let foundIdx = -1;
    let endLineIdx = -1;

    for (let i = searchFrom; i < lines.length; i++) {
      const ln = lines[i];
      if (!ln.trimmed) continue;
      // Must be a standalone/heading-like line (isolated before or short line, not inside dialogue/prose)
      if (!ln.blankBefore && i > searchFrom) continue;
      if (ln.trimmed.length > 130) continue;

      const normLine = normalizeForCompare(ln.trimmed);
      const lineCore = normalizeForCompare(stripLeadingNumberPrefix(ln.trimmed));

      const exactMatch =
        normLine === entry.normRaw ||
        (entry.normCore.length >= 4 && (normLine === entry.normCore || lineCore === entry.normCore));

      if (exactMatch) {
        foundIdx = i;
        endLineIdx = i;
        break;
      }

      // Handle two-line wrapped heading: e.g., line i = "CHAPTER I", line i+1 or i+2 = "THOUGHT AND CHARACTER"
      const nextNonBlankIdx = lines[i + 1]?.trimmed
        ? i + 1
        : lines[i + 2]?.trimmed && !lines[i + 1]?.trimmed
          ? i + 2
          : -1;
      if (nextNonBlankIdx !== -1 && lines[nextNonBlankIdx].trimmed.length <= 100) {
        const combinedNorm = normalizeForCompare(`${ln.trimmed} ${lines[nextNonBlankIdx].trimmed}`);
        if (
          combinedNorm === entry.normRaw ||
          (entry.normCore.length >= 5 && combinedNorm === entry.normCore)
        ) {
          foundIdx = i;
          endLineIdx = nextNonBlankIdx;
          break;
        }
      }
    }

    if (foundIdx !== -1) {
      matchedAnchors.push({
        title: entry.rawTitle,
        startChar: lines[foundIdx].charStart,
        bodyStartChar: lines[endLineIdx].charEnd,
      });
      searchFrom = endLineIdx + 1;
    }
  }

  // Require high sequential match rate so incomplete TOC matches never swallow unmatched body chapters
  const matchRatio = matchedAnchors.length / tocEntries.length;
  if (matchedAnchors.length < 2 || matchRatio < 0.75) {
    return [];
  }

  const chapters: ExtractedChapter[] = [];
  const minWords = totalWords < 4000 ? 35 : 65;

  for (let i = 0; i < matchedAnchors.length && chapters.length < maxChapters; i++) {
    const start = matchedAnchors[i].bodyStartChar;
    const end = i + 1 < matchedAnchors.length ? matchedAnchors[i + 1].startChar : cleanText.length;
    const body = cleanParagraphText(cleanText.slice(start, end));
    if (countWords(body) < minWords) continue;
    chapters.push(makeChapter(chapters.length + 1, matchedAnchors[i].title, body, 'toc_anchored'));
  }

  const extractedWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
  if (chapters.length < 2 || extractedWords < totalWords * 0.5) {
    return [];
  }
  return chapters;
}

// ---------------------------------------------------------------------------
// Stage 2B: Multi-Pattern Heading Detection with Strict False-Positive Guards
// ---------------------------------------------------------------------------

interface HeadingCandidate {
  lineIndex: number;
  endLineIndex: number;
  heading: string;
  chapNum: number | null;
  charStart: number;
  bodyStartChar: number;
  isTocLike: boolean;
}

function isWrappedProseParagraphStart(lines: IndexedLine[], lineIndex: number): boolean {
  const ln = lines[lineIndex];
  if (!ln || ln.blankAfter) return false;
  const next = lines[lineIndex + 1];
  if (!next || !next.trimmed) return false;
  // Next line starts with lowercase -> definitely a wrapped prose sentence!
  if (/^[a-z,;:]/.test(next.trimmed)) return true;
  // Three or more consecutive non-blank lines starting here -> body paragraph, not a 1-2 line heading!
  if (!next.blankAfter && lines[lineIndex + 2]?.trimmed) return true;
  return false;
}

function isDialogueOrProseSentence(line: string): boolean {
  const s = line.trim();
  if (!s) return true;
  // Dialogue or quotation start
  if (/^["'“”‘’—–(\[]/.test(s)) return true;
  // Overly long line is prose, not a chapter title
  if (s.length > 105 || countWords(s) > 15) return true;
  // Ends with dialogue/clause punctuation
  if (/[,;?!]$/.test(s)) return true;
  // Contains an internal sentence break (e.g. "clear away a confusion. We") — prose, not a heading!
  const withoutPrefix = s.replace(/^(?:(?:CHAPTER|BOOK|PART|SECTION)\s+)?(?:[IVXLCDM]{1,7}|\d{1,3})\s*[.:—\-–]\s*/i, '');
  if (/[.!?]\s+[A-Z]/.test(withoutPrefix.replace(/\b(?:Mr|Mrs|Ms|Dr|St|Prof|Jr|Sr)\./g, ''))) {
    return true;
  }
  // Ends with a dangling grammatical word from a hard-wrapped prose line ("into", "of the", "which is", "we must still")
  if (
    countWords(s) >= 6 &&
    /\b(?:the|a|an|of|to|in|into|for|with|from|by|at|on|that|which|is|are|was|were|be|been|and|or|but|still|always|prone|we|he|she|they|it)$/i.test(
      s,
    )
  ) {
    return true;
  }
  // Ends with a period AND looks like a normal sentence (>= 6 words with lowercase words)
  if (/\.$/.test(s) && countWords(s) >= 6 && /[a-z]{3,}/.test(s) && !isExplicitChapterHeading(s)) {
    return true;
  }
  // Printer page markers like "[Pg 14]" or "Page 14"
  if (/^(?:\[?\s*pg\.?\s*\d+\s*\]?|page\s+\d+)$/i.test(s)) return true;
  return false;
}

function attachOptionalSubtitle(
  lines: IndexedLine[],
  headingIdx: number,
  baseHeading: string,
  bookTitle?: string,
  author?: string,
): { heading: string; endLineIndex: number } {
  // Check immediately following line (or after 1 blank line) for an isolated chapter subtitle
  // e.g. "CHAPTER I\n\nDown the Rabbit-Hole\n\nAlice was beginning..."
  let nextIdx = -1;
  if (headingIdx + 1 < lines.length && lines[headingIdx + 1].trimmed) {
    nextIdx = headingIdx + 1;
  } else if (
    headingIdx + 2 < lines.length &&
    !lines[headingIdx + 1].trimmed &&
    lines[headingIdx + 2].trimmed
  ) {
    nextIdx = headingIdx + 2;
  }

  if (nextIdx === -1) return { heading: baseHeading, endLineIndex: headingIdx };
  const sub = lines[nextIdx];
  // Subtitle MUST be followed by a blank line so we never swallow the opening line of a paragraph!
  if (!sub.blankAfter) return { heading: baseHeading, endLineIndex: headingIdx };
  if (isDialogueOrProseSentence(sub.trimmed)) return { heading: baseHeading, endLineIndex: headingIdx };
  if (sub.trimmed.length > 85 || countWords(sub.trimmed) > 12) {
    return { heading: baseHeading, endLineIndex: headingIdx };
  }
  if (isBoilerplateTitle(sub.trimmed, bookTitle, author)) {
    return { heading: baseHeading, endLineIndex: headingIdx };
  }
  // Do not swallow the next chapter heading as a subtitle!
  if (
    isExplicitChapterHeading(sub.trimmed) ||
    parseRomanNumeral(sub.trimmed.replace(/\.$/, '')) !== null ||
    /^\d{1,3}\.?$/.test(sub.trimmed)
  ) {
    return { heading: baseHeading, endLineIndex: headingIdx };
  }

  return {
    heading: `${baseHeading} — ${sub.trimmed}`,
    endLineIndex: nextIdx,
  };
}

function finalizeCandidatesIntoChapters(
  candidates: HeadingCandidate[],
  cleanText: string,
  totalWords: number,
  maxChapters: number,
): ExtractedChapter[] {
  if (candidates.length < 2) return [];

  const minWords = totalWords < 4000 ? 35 : 65;

  // Build candidate metrics to strip Table-of-Contents blocks & spillover entries accurately
  const enriched = candidates.map((c, idx) => {
    const end = idx + 1 < candidates.length ? candidates[idx + 1].charStart : cleanText.length;
    const body = cleanParagraphText(cleanText.slice(c.bodyStartChar, end));
    const wc = countWords(body);
    const prevGapWords =
      idx > 0
        ? countWords(cleanParagraphText(cleanText.slice(candidates[idx - 1].bodyStartChar, c.charStart)))
        : 9999;
    return { ...c, body, wc, prevGapWords };
  });

  // Step 1: Filter out TOC stubs and TOC spillover (e.g. "Chapter 11 ... 92" before real "Chapter 1")
  const bodyCandidates: typeof enriched = [];
  for (let i = 0; i < enriched.length; i++) {
    const c = enriched[i];
    if (c.wc < minWords) continue;

    const hasLaterLowerChapter =
      c.chapNum !== null &&
      enriched
        .slice(i + 1)
        .some((later) => later.wc >= minWords && later.chapNum !== null && later.chapNum < c.chapNum!);

    if (c.isTocLike && (c.prevGapWords < minWords || hasLaterLowerChapter)) {
      continue;
    }

    if (c.chapNum !== null && c.chapNum > 1 && hasLaterLowerChapter) {
      const hasLaterCh1 = enriched
        .slice(i + 1)
        .some((later) => later.wc >= minWords && later.chapNum === 1);
      if (hasLaterCh1) continue;
    }

    bodyCandidates.push(c);
  }

  // Step 2: If a real Chapter 1 exists, drop any stray numbered higher chapter before Chapter 1
  // (keeping genuine unnumbered Introduction/Prologue if substantive)
  const firstCh1Pos = bodyCandidates.findIndex((c) => c.chapNum === 1);
  const orderedCandidates =
    firstCh1Pos > 0
      ? [
          ...bodyCandidates.slice(0, firstCh1Pos).filter((c) => c.chapNum === null && c.wc >= 120),
          ...bodyCandidates.slice(firstCh1Pos),
        ]
      : bodyCandidates;

  // Step 3: Deduplicate repeated numbered chapters (keep richest body, preserve document order)
  const deduped: typeof orderedCandidates = [];
  const seenNumIdx = new Map<number, number>();
  for (const c of orderedCandidates) {
    if (c.chapNum !== null && seenNumIdx.has(c.chapNum)) {
      const prevIdx = seenNumIdx.get(c.chapNum)!;
      if (c.wc > deduped[prevIdx].wc) {
        deduped[prevIdx] = c;
      }
      continue;
    }
    if (c.chapNum !== null) {
      seenNumIdx.set(c.chapNum, deduped.length);
    }
    deduped.push(c);
  }

  // Preserve original chapter order: if all chapters are numbered and slightly out of order due to TOC spillover, sort ascending
  const numberedCount = deduped.filter((c) => c.chapNum !== null).length;
  if (numberedCount >= 2 && numberedCount === deduped.length) {
    deduped.sort((a, b) => (a.chapNum ?? 0) - (b.chapNum ?? 0));
  }

  return deduped.slice(0, maxChapters).map((c, idx) => {
    const cleanHeading = c.isTocLike ? c.heading.replace(/\s+\d{1,4}\s*$/, '').trim() : c.heading;
    return makeChapter(idx + 1, cleanHeading, c.body, 'heading_pattern');
  });
}

function detectExplicitPrefixedCandidates(
  lines: IndexedLine[],
  bookTitle?: string,
  author?: string,
): HeadingCandidate[] {
  const candidates: HeadingCandidate[] = [];
  const numberedExplicitRe =
    /^(?:(?:CHAPTER|CHAP\.?|BOOK|PART|SECTION|LETTER|ESSAY|CANTO|ACT|LESSON|UNIT|MODULE|STAVE|DISCOURSE|MEDITATION|SERMON|LECTURE|TALE|ADVENTURE)\s+(?:THE\s+)?(?:[IVXLCDM]{1,7}|\d{1,3}|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|THIRTEEN|FOURTEEN|FIFTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN|NINETEEN|TWENTY|THIRTY|FORTY|FIFTY|(?:TWENTY|THIRTY|FORTY|FIFTY)[\s-](?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH)|FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH|SIXTEENTH|SEVENTEENTH|EIGHTEENTH|NINETEENTH|TWENTIETH)(?:[.:—\-–\s][^\n]{0,90})?|(?:THE\s+)?(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH|SIXTEENTH|SEVENTEENTH|EIGHTEENTH|NINETEENTH|TWENTIETH)\s+(?:BOOK|CHAPTER|PART|SECTION|LETTER|DISCOURSE|CANTO)(?:[.:—\-–\s][^\n]{0,80})?)$/i;
  // Unnumbered structural headings must be standalone ("INTRODUCTION." / "PROLOGUE: The Beginning")
  // and isolated by blank lines so wrapped prose like "Introduction to the Theaetetus, ..." NEVER matches!
  const unnumberedStandaloneRe =
    /^(?:PROLOGUE|EPILOGUE|INTRODUCTION|CONCLUSION|AFTERWORD)(?:\.|(?:\s*[:—\-–]\s*[A-Z][^\n]{1,50}))?$/i;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trimmed) continue;

    const isNumberedMatch = numberedExplicitRe.test(ln.trimmed);
    const isUnnumberedMatch =
      !isNumberedMatch &&
      ln.blankBefore &&
      ln.blankAfter &&
      unnumberedStandaloneRe.test(ln.trimmed);

    if (!isNumberedMatch && !isUnnumberedMatch) continue;
    if (isDialogueOrProseSentence(ln.trimmed)) continue;
    if (isBoilerplateTitle(ln.trimmed, bookTitle, author)) continue;
    // Must start on a fresh block or heading cluster (avoid catching wrapped prose mid-paragraph!)
    if (!ln.blankBefore && i > 0 && lines[i - 1].trimmed.length > 85) continue;
    // If the immediately following line continues a prose sentence (starts lowercase), this is wrapped prose, not a heading!
    if (!ln.blankAfter && i + 1 < lines.length && /^[a-z]/.test(lines[i + 1].trimmed)) {
      continue;
    }

    // If bare "CHAPTER I" with subtitle on next line, merge subtitle
    const hasOwnSubtitle = /[.:—\-–]\s*[A-Za-z]{3,}/.test(ln.trimmed);
    const { heading, endLineIndex } = hasOwnSubtitle
      ? { heading: ln.trimmed, endLineIndex: i }
      : attachOptionalSubtitle(lines, i, ln.trimmed, bookTitle, author);

    candidates.push({
      lineIndex: i,
      endLineIndex,
      heading,
      chapNum: parseExplicitChapterNumber(ln.trimmed),
      charStart: ln.charStart,
      bodyStartChar: lines[endLineIndex].charEnd,
      isTocLike: looksLikeTocLineWithPageNum(ln.trimmed),
    });
    i = endLineIndex;
  }

  // If a book has BOTH macro "BOOK I..III" and finer "CHAPTER I..XXX", prefer CHAPTER-level headings
  // unless there are very few CHAPTER matches.
  const chapterLevel = candidates.filter((c) => /^(?:CHAPTER|CHAP\.?)\b/i.test(c.heading));
  const nonChapterLevel = candidates.filter((c) => !/^(?:CHAPTER|CHAP\.?)\b/i.test(c.heading));
  if (chapterLevel.length >= 3 && nonChapterLevel.length >= 2) {
    // Keep Prologue/Introduction/Epilogue alongside Chapters, drop macro Part/Book dividers so they don't create tiny wrapper stubs
    return candidates.filter(
      (c) =>
        /^(?:CHAPTER|CHAP\.?|PROLOGUE|EPILOGUE|INTRODUCTION|CONCLUSION)\b/i.test(c.heading),
    );
  }

  return candidates;
}

function detectRomanNumeralCandidates(
  lines: IndexedLine[],
  bookTitle?: string,
  author?: string,
): HeadingCandidate[] {
  const candidates: HeadingCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trimmed || !ln.blankBefore) continue;

    // Pattern A: "I. Laying Plans" or "IV — Title" or "XII: Title"
    const titled = ln.trimmed.match(/^([IVXLCDM]{1,6})\s*[.:—\-–]\s+([A-Z][^\n]{1,85})$/);
    if (titled) {
      const num = parseRomanNumeral(titled[1]);
      if (
        num !== null &&
        !isWrappedProseParagraphStart(lines, i) &&
        !isDialogueOrProseSentence(ln.trimmed) &&
        !isBoilerplateTitle(titled[2], bookTitle, author)
      ) {
        candidates.push({
          lineIndex: i,
          endLineIndex: i,
          heading: `${titled[1].toUpperCase()}. ${titled[2].trim()}`,
          chapNum: num,
          charStart: ln.charStart,
          bodyStartChar: ln.charEnd,
          isTocLike: looksLikeTocLineWithPageNum(ln.trimmed),
        });
        continue;
      }
    }

    // Pattern B: Standalone Roman numeral line ("I", "II", "III", "IV.") isolated by blank lines
    const bare = ln.trimmed.match(/^([IVXLCDM]{1,6})\.?$/);
    if (bare && ln.blankBefore && (ln.blankAfter || (i + 1 < lines.length && lines[i + 1].blankAfter))) {
      const num = parseRomanNumeral(bare[1]);
      if (num !== null) {
        const { heading, endLineIndex } = attachOptionalSubtitle(
          lines,
          i,
          bare[1].toUpperCase(),
          bookTitle,
          author,
        );
        candidates.push({
          lineIndex: i,
          endLineIndex,
          heading,
          chapNum: num,
          charStart: ln.charStart,
          bodyStartChar: lines[endLineIndex].charEnd,
          isTocLike: false,
        });
        i = endLineIndex;
      }
    }
  }

  // Anti-false-positive validation: must contain a genuine ascending Roman sequence (starting near 1..3)
  const validNums = candidates.map((c) => c.chapNum).filter((n): n is number => n !== null);
  const hasStart = validNums.includes(1) && validNums.includes(2);
  if (!hasStart || candidates.length < 3) {
    return [];
  }
  return candidates;
}

function detectNumberedCandidates(
  lines: IndexedLine[],
  bookTitle?: string,
  author?: string,
): HeadingCandidate[] {
  const candidates: HeadingCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trimmed || !ln.blankBefore) continue;

    // Pattern A: "1. The First Principle" or "02 — Habits"
    const titled = ln.trimmed.match(/^(\d{1,3})\s*[.:—\-–]\s+([A-Z][^\n]{2,85})$/);
    if (titled) {
      const num = Number(titled[1]);
      if (
        num >= 1 &&
        num <= 200 &&
        !isWrappedProseParagraphStart(lines, i) &&
        !isDialogueOrProseSentence(ln.trimmed) &&
        !isBoilerplateTitle(titled[2], bookTitle, author)
      ) {
        candidates.push({
          lineIndex: i,
          endLineIndex: i,
          heading: ln.trimmed,
          chapNum: num,
          charStart: ln.charStart,
          bodyStartChar: ln.charEnd,
          isTocLike: looksLikeTocLineWithPageNum(ln.trimmed),
        });
        continue;
      }
    }

    // Pattern B: Standalone sequential number ("1", "2", "3") isolated by blank lines
    const bare = ln.trimmed.match(/^(\d{1,3})\.?$/);
    if (bare && ln.blankBefore && ln.blankAfter) {
      const num = Number(bare[1]);
      if (num >= 1 && num <= 150) {
        const { heading, endLineIndex } = attachOptionalSubtitle(
          lines,
          i,
          `Chapter ${num}`,
          bookTitle,
          author,
        );
        candidates.push({
          lineIndex: i,
          endLineIndex,
          heading,
          chapNum: num,
          charStart: ln.charStart,
          bodyStartChar: lines[endLineIndex].charEnd,
          isTocLike: false,
        });
        i = endLineIndex;
      }
    }
  }

  // Must start cleanly with 1, 2, 3 (rejects random numbered bullet lists or years)
  const nums = candidates.map((c) => c.chapNum).filter((n): n is number => n !== null);
  if (!nums.includes(1) || !nums.includes(2) || candidates.length < 3) {
    return [];
  }
  return candidates;
}

function detectDescriptiveAllCapsCandidates(
  lines: IndexedLine[],
  bookTitle?: string,
  author?: string,
): HeadingCandidate[] {
  const candidates: HeadingCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trimmed || !ln.blankBefore || !ln.blankAfter) continue;
    if (ln.trimmed.length < 4 || ln.trimmed.length > 78) continue;
    if (isDialogueOrProseSentence(ln.trimmed)) continue;
    if (isBoilerplateTitle(ln.trimmed, bookTitle, author)) continue;

    // Count alphabetic letters & uppercase ratio
    const letters = ln.trimmed.match(/[A-Za-z]/g) || [];
    if (letters.length < 4) continue;
    const upperCount = letters.filter((ch) => ch === ch.toUpperCase()).length;
    if (upperCount / letters.length < 0.85) continue;

    // Reject single-word exclamations or Roman numerals (handled separately)
    if (parseRomanNumeral(ln.trimmed.replace(/\.$/, '')) !== null) continue;
    // Reject dramatic dialogue speaker cues (e.g., "SOCRATES." or "HAMLET.")
    if (countWords(ln.trimmed) === 1 && /\.$/.test(ln.trimmed)) continue;

    candidates.push({
      lineIndex: i,
      endLineIndex: i,
      heading: ln.trimmed,
      chapNum: null,
      charStart: ln.charStart,
      bodyStartChar: ln.charEnd,
      isTocLike: false,
    });
  }

  // Require >= 3 descriptive ALL-CAPS headings so stray title/motto lines never split a book
  if (candidates.length < 3) return [];
  return candidates;
}

function extractChaptersByHeadingPatterns(
  cleanText: string,
  lines: IndexedLine[],
  totalWords: number,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): ExtractedChapter[] {
  const families: Array<{ name: string; priority: number; candidates: HeadingCandidate[] }> = [
    {
      name: 'explicit_prefix',
      priority: 4,
      candidates: detectExplicitPrefixedCandidates(lines, bookTitle, author),
    },
    {
      name: 'roman_numeral',
      priority: 3,
      candidates: detectRomanNumeralCandidates(lines, bookTitle, author),
    },
    {
      name: 'numbered',
      priority: 2,
      candidates: detectNumberedCandidates(lines, bookTitle, author),
    },
    {
      name: 'descriptive_all_caps',
      priority: 1,
      candidates: detectDescriptiveAllCapsCandidates(lines, bookTitle, author),
    },
  ];

  const scored: Array<{ name: string; chapters: ExtractedChapter[]; score: number }> = [];

  for (const fam of families) {
    if (fam.candidates.length < 2) continue;
    const chapters = finalizeCandidatesIntoChapters(fam.candidates, cleanText, totalWords, maxChapters);
    if (chapters.length < 2) continue;

    const extractedWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
    const coverage = extractedWords / Math.max(1, totalWords);
    const avgWords = extractedWords / chapters.length;
    const maxChWords = Math.max(...chapters.map((c) => c.wordCount));

    if (coverage < 0.48) continue;
    // Guard against over-splitting dialogue/section headings (< 100 words avg on multi-thousand-word books)
    if (totalWords > 5000 && avgWords < 110 && fam.name !== 'explicit_prefix') continue;

    let score = coverage * 100 + fam.priority * 12;
    if (avgWords >= 250 && avgWords <= 9000) score += 18;
    if (maxChWords > 15_000) score -= 25;

    scored.push({ name: fam.name, chapters, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.chapters || [];
}

// ---------------------------------------------------------------------------
// Confidence Evaluator
// ---------------------------------------------------------------------------

function evaluateConfidence(
  chapters: ExtractedChapter[],
  totalWords: number,
): { confidence: 'high' | 'medium' | 'low'; warnings: string[] } {
  const warnings: string[] = [];
  if (chapters.length === 0) {
    return { confidence: 'low', warnings: ['No chapters detected yet.'] };
  }

  const extractedWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
  const coverage = extractedWords / Math.max(1, totalWords);
  const maxChapterWords = Math.max(...chapters.map((c) => c.wordCount));

  if (coverage < 0.65) {
    warnings.push(`Low text coverage (${Math.round(coverage * 100)}%).`);
  }
  if (totalWords >= 4500 && chapters.length === 1) {
    warnings.push(`Long book (${totalWords} words) currently collapsed into 1 chapter.`);
    return { confidence: 'low', warnings };
  }
  if (totalWords >= 12_000 && maxChapterWords > 14_000 && chapters.length <= 3) {
    warnings.push(`Suspiciously large chapter (${maxChapterWords} words) may contain merged chapters.`);
    return { confidence: 'low', warnings };
  }
  if (coverage < 0.55) {
    return { confidence: 'low', warnings };
  }
  if (warnings.length > 0 || maxChapterWords > 14_000) {
    return { confidence: 'medium', warnings };
  }
  return { confidence: 'high', warnings };
}

// ---------------------------------------------------------------------------
// Stage 3: AI Boundary Proposal (Verbatim Slicing by Paragraph Index!)
// ---------------------------------------------------------------------------

async function proposeChaptersWithAI(params: {
  cleanText: string;
  bookTitle?: string;
  author?: string;
  maxChapters: number;
}): Promise<ExtractedChapter[]> {
  const paragraphs = cleanParagraphText(params.cleanText)
    .split('\n\n')
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length < 8) return [];
  const totalWords = countWords(params.cleanText);
  if (totalWords < 1800) return [];

  // Build a compact structural map of paragraph indices for the AI so it NEVER rewrites text:
  // Include ALL short/heading-like paragraphs + evenly spaced anchor snippets across the entire book
  const mapEntries: string[] = [];
  let runningWords = 0;
  let lastSampledWord = -1000;
  const sampleIntervalWords = Math.max(350, Math.floor(totalWords / 85));

  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    const wc = countWords(p);
    const isShortCandidate = wc <= 18 && p.length <= 130 && !/^["'“‘]/.test(p);
    const isIntervalSample = runningWords - lastSampledWord >= sampleIntervalWords || i === 0;

    if (isShortCandidate || isIntervalSample) {
      const snippet = p.length > 150 ? `${p.slice(0, 147)}...` : p;
      const tag = isShortCandidate ? 'CANDIDATE' : 'TEXT';
      mapEntries.push(`[P${i} | ~w${runningWords} | ${tag}] ${snippet}`);
      if (isIntervalSample) lastSampledWord = runningWords;
    }

    runningWords += wc;
    if (mapEntries.length >= 240) break;
  }

  const systemPrompt = `You are a book structure analyst for Book2Play.
Your job is to inspect an outline map of indexed paragraphs from a book and identify genuine chapter boundaries (or, if the book has no explicit chapter titles, major natural narrative/thematic divisions).

STRICT RULES:
1. Preserve the original book order — startParagraphIndex values MUST be strictly ascending integers from the provided [P#] indices.
2. NEVER split ordinary paragraphs, dialogue exchanges, or minor sub-headings into separate chapters.
3. NEVER invent text or summarize. You only return exact starting paragraph indices and clean titles (using the original heading wording whenever present).
4. Prefer authentic chapters/parts/letters/essays. For a continuous dialogue or treatise with no formal chapter titles (e.g., Plato's Phaedo), propose 4 to 12 major logical thematic movements ONLY at genuine topic shifts.
5. If the work is genuinely a short single-topic essay that should stay intact as 1 piece, return "hasLogicalChapters": false.
6. Return ONLY valid JSON matching:
{
  "hasLogicalChapters": boolean,
  "chapters": [
    { "startParagraphIndex": number, "title": string }
  ]
}`;

  const userPrompt = `Book Title: ${params.bookTitle || 'Unknown'}
Author: ${params.author || 'Unknown'}
Total Paragraphs: ${paragraphs.length}
Total Words: ${totalWords}

Indexed Book Structure Map:
${mapEntries.join('\n')}`;

  try {
    const rawJson = await generateGeminiJsonContent({
      systemPrompt,
      userPrompt,
      temperature: 0.15,
      maxOutputTokens: 2048,
      callerLabel: 'chapterExtractionAI',
    });

    const parsed = JSON.parse(rawJson) as {
      hasLogicalChapters?: boolean;
      chapters?: Array<{ startParagraphIndex?: number; title?: string }>;
    };

    if (!parsed.hasLogicalChapters || !Array.isArray(parsed.chapters) || parsed.chapters.length < 2) {
      return [];
    }

    // Validate strictly ascending unique indices within bounds
    const validBoundaries: Array<{ idx: number; title: string }> = [];
    for (const item of parsed.chapters) {
      const idx = Number(item.startParagraphIndex);
      const title = String(item.title || '').trim();
      if (!Number.isInteger(idx) || idx < 0 || idx >= paragraphs.length || !title) continue;
      if (validBoundaries.length > 0 && idx <= validBoundaries[validBoundaries.length - 1].idx) {
        continue;
      }
      validBoundaries.push({ idx, title });
    }

    if (validBoundaries.length < 2) return [];

    // Slice EXACT original verbatim paragraphs at the proposed boundaries
    const chapters: ExtractedChapter[] = [];
    for (let i = 0; i < validBoundaries.length && chapters.length < params.maxChapters; i++) {
      const start = validBoundaries[i].idx;
      const end = i + 1 < validBoundaries.length ? validBoundaries[i + 1].idx : paragraphs.length;
      const rawSlice = paragraphs.slice(start, end).join('\n\n');
      const body = stripLeadingDuplicateHeading(rawSlice, validBoundaries[i].title);
      if (countWords(body) < 100) continue;
      chapters.push(makeChapter(chapters.length + 1, validBoundaries[i].title, body, 'ai_boundary'));
    }

    const extractedWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
    if (chapters.length < 2 || extractedWords < totalWords * 0.55) {
      return [];
    }

    return chapters;
  } catch (err: any) {
    console.warn(`[chapterExtraction] AI boundary detection skipped/failed: ${err?.message || err}`);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Stage 4: Principled Fallback (NO Arbitrary Word-Count Splitting!)
// ---------------------------------------------------------------------------

function extractViaAuthorialDividersFallback(
  cleanText: string,
  totalWords: number,
  maxChapters: number,
): ExtractedChapter[] {
  // Check for authentic authorial typographic dividers: "* * *", "***", "---", "===", "# # #", "§"
  const dividerRe = /\n\s*(?:\*\s*\*\s*\*[\s*]*|-{4,}|={4,}|#\s*#\s*#|~{3,}|§+)\s*\n/g;
  const parts = cleanText
    .split(dividerRe)
    .map((p) => cleanParagraphText(p))
    .filter((p) => countWords(p) >= 250);

  if (parts.length < 2 || parts.length > maxChapters) {
    return [];
  }

  const extractedWords = parts.reduce((acc, p) => acc + countWords(p), 0);
  if (extractedWords < totalWords * 0.65) {
    return [];
  }

  return parts.map((body, idx) =>
    makeChapter(idx + 1, `Part ${idx + 1}`, body, 'fallback_thematic'),
  );
}

function buildSingleWorkFallback(
  cleanText: string,
  bookTitle?: string,
): ExtractedChapter[] {
  const body = cleanParagraphText(cleanText);
  if (!body) return [];
  return [
    makeChapter(1, bookTitle?.trim() || 'Complete Work', body, 'fallback_single_work'),
  ];
}

// ---------------------------------------------------------------------------
// Main Entry Point: Inspect -> Structural -> TOC/Patterns -> AI -> Fallback
// ---------------------------------------------------------------------------

export function inspectBookStructure(input: ExtractChaptersInput): BookStructureInspection {
  const signals: string[] = [];
  const hasEpubStructure = Boolean(input.epubSections && input.epubSections.length > 0);
  const hasHtmlMarkup = Boolean(input.rawHtml && /<(?:html|body|h1|h2|h3|p|div)\b/i.test(input.rawHtml));
  const hasPdfOutline = Boolean(input.pdfOutline && input.pdfOutline.length >= 2);

  const sampleText = input.rawText
    ? stripGutenbergBoilerplate(input.rawText)
    : input.rawHtml
      ? htmlFragmentToText(stripGutenbergHtmlBoilerplate(input.rawHtml))
      : (input.epubSections || []).map((s) => s.content).join('\n\n');

  const totalWords = countWords(sampleText);
  const firstChunk = sampleText.slice(0, 12_000);
  const hasTableOfContentsBlock = /(?:^|\n)\s*(?:TABLE OF )?CONTENTS\s*(?:\n|$)/i.test(firstChunk);

  if (hasEpubStructure) signals.push('epub_spine_toc');
  if (hasHtmlMarkup) signals.push('html_markup');
  if (hasPdfOutline) signals.push('pdf_outline');
  if (hasTableOfContentsBlock) signals.push('toc_block');

  return {
    totalWords,
    hasHtmlMarkup,
    hasEpubStructure,
    hasPdfOutline,
    hasTableOfContentsBlock,
    detectedSignals: signals,
  };
}

export async function extractBookChaptersIntelligently(
  input: ExtractChaptersInput,
): Promise<ChapterExtractionResult> {
  const maxChapters = input.maxChapters ?? 200;
  const inspection = inspectBookStructure(input);

  // Stage 1A: Pre-structured EPUB sections (OPF spine + NCX/EPUB3 <nav> TOC)
  if (input.epubSections && input.epubSections.length >= 2) {
    const cleanedSections = input.epubSections
      .filter((s) => !isBoilerplateTitle(s.title, input.bookTitle, input.author))
      .map((s) => ({
        title: s.title.trim(),
        content: stripLeadingDuplicateHeading(cleanParagraphText(s.content), s.title),
        method: s.detectionMethod || ('epub_toc' as ChapterDetectionMethod),
      }))
      .filter((s) => countWords(s.content) >= 40)
      .slice(0, maxChapters);

    if (cleanedSections.length >= 2) {
      const chapters = cleanedSections.map((s, idx) =>
        makeChapter(idx + 1, s.title, s.content, s.method),
      );
      const evalRes = evaluateConfidence(chapters, inspection.totalWords);
      if (evalRes.confidence !== 'low') {
        return {
          chapters,
          primaryDetectionMethod: chapters[0].detectionMethod,
          inspection,
          confidence: evalRes.confidence,
          warnings: evalRes.warnings,
        };
      }
    }
  }

  // Stage 1B: HTML structural extraction (div.chapter, TOC anchor links, h1/h2/h3 hierarchy)
  let plainTextFromHtml = '';
  let bestCandidate: { chapters: ExtractedChapter[]; confidence: 'high' | 'medium' | 'low'; warnings: string[] } | null = null;

  if (input.rawHtml && inspection.hasHtmlMarkup) {
    const htmlRes = extractChaptersFromHtml(
      input.rawHtml,
      input.bookTitle,
      input.author,
      maxChapters,
    );
    plainTextFromHtml = htmlRes.plainTextFallback;

    if (htmlRes.chapters.length >= 2) {
      const evalRes = evaluateConfidence(htmlRes.chapters, inspection.totalWords);
      if (evalRes.confidence === 'high') {
        return {
          chapters: htmlRes.chapters,
          primaryDetectionMethod: 'html_structure',
          inspection,
          confidence: 'high',
          warnings: evalRes.warnings,
        };
      }
      bestCandidate = { chapters: htmlRes.chapters, ...evalRes };
    }
  }

  // Stage 1C: PDF Native Outline extraction (bookmarks -> page slices)
  if (input.pdfOutline && input.pdfOutline.length >= 2 && input.pdfPages && input.pdfPages.length > 0) {
    const pdfOutlineChapters = extractChaptersFromPdfOutline(
      input.pdfOutline,
      input.pdfPages,
      input.bookTitle,
      input.author,
      maxChapters,
    );
    if (pdfOutlineChapters.length >= 2) {
      const evalRes = evaluateConfidence(pdfOutlineChapters, inspection.totalWords);
      if (evalRes.confidence === 'high') {
        return {
          chapters: pdfOutlineChapters,
          primaryDetectionMethod: 'pdf_outline',
          inspection,
          confidence: 'high',
          warnings: evalRes.warnings,
        };
      }
      if (!bestCandidate || pdfOutlineChapters.length > bestCandidate.chapters.length) {
        bestCandidate = { chapters: pdfOutlineChapters, ...evalRes };
      }
    }
  }

  // Prepare clean plain text for Stages 2–4
  const cleanText = input.rawText
    ? stripGutenbergBoilerplate(input.rawText)
    : plainTextFromHtml ||
      (input.pdfPages ? input.pdfPages.join('\n\n') : '') ||
      (input.epubSections || []).map((s) => s.content).join('\n\n');

  const effectiveTotalWords = Math.max(inspection.totalWords, countWords(cleanText));
  const lines = buildIndexedLines(cleanText);

  // Stage 2A & 2B: Evaluate BOTH TOC-Anchored matching AND Multi-Pattern Heading Detection,
  // then choose the higher-quality split so an incomplete TOC can never swallow real body chapters!
  const tocChapters = extractChaptersViaTocAnchors(
    cleanText,
    lines,
    effectiveTotalWords,
    input.bookTitle,
    input.author,
    maxChapters,
  );
  const patternChapters = extractChaptersByHeadingPatterns(
    cleanText,
    lines,
    effectiveTotalWords,
    input.bookTitle,
    input.author,
    maxChapters,
  );

  const stage2Candidates: Array<{
    chapters: ExtractedChapter[];
    method: ChapterDetectionMethod;
    confidence: 'high' | 'medium' | 'low';
    warnings: string[];
    score: number;
  }> = [];

  for (const [chs, method, baseBonus] of [
    [tocChapters, 'toc_anchored' as const, 12],
    [patternChapters, 'heading_pattern' as const, 10],
  ] as const) {
    if (chs.length < 2) continue;
    const evalRes = evaluateConfidence(chs, effectiveTotalWords);
    const extractedWords = chs.reduce((s, c) => s + c.wordCount, 0);
    const coverage = extractedWords / Math.max(1, effectiveTotalWords);
    const maxChWords = Math.max(...chs.map((c) => c.wordCount));
    let score = coverage * 100 + baseBonus + Math.min(20, chs.length * 1.5);
    if (evalRes.confidence === 'high') score += 20;
    if (evalRes.confidence === 'low') score -= 35;
    if (maxChWords > 14_000) score -= 20;
    stage2Candidates.push({
      chapters: chs,
      method,
      confidence: evalRes.confidence,
      warnings: evalRes.warnings,
      score,
    });
  }

  stage2Candidates.sort((a, b) => b.score - a.score);
  const bestStage2 = stage2Candidates[0];
  if (bestStage2) {
    if (bestStage2.confidence === 'high') {
      return {
        chapters: bestStage2.chapters,
        primaryDetectionMethod: bestStage2.method,
        inspection: { ...inspection, totalWords: effectiveTotalWords },
        confidence: 'high',
        warnings: bestStage2.warnings,
      };
    }
    if (
      !bestCandidate ||
      (bestCandidate.confidence === 'low' && bestStage2.confidence !== 'low') ||
      bestStage2.chapters.length > bestCandidate.chapters.length
    ) {
      bestCandidate = {
        chapters: bestStage2.chapters,
        confidence: bestStage2.confidence,
        warnings: bestStage2.warnings,
      };
    }
  }

  // If Stages 1–2 produced a solid medium-confidence structural match (with >= 2 chapters), accept it
  if (bestCandidate && bestCandidate.confidence !== 'low' && bestCandidate.chapters.length >= 2) {
    return {
      chapters: bestCandidate.chapters,
      primaryDetectionMethod: bestCandidate.chapters[0].detectionMethod,
      inspection: { ...inspection, totalWords: effectiveTotalWords },
      confidence: bestCandidate.confidence,
      warnings: bestCandidate.warnings,
    };
  }

  // Stage 3: AI Boundary Proposal (ONLY when structural & pattern detection had low confidence)
  if (input.allowAiBoundaryDetection !== false) {
    const aiChapters = await proposeChaptersWithAI({
      cleanText,
      bookTitle: input.bookTitle,
      author: input.author,
      maxChapters,
    });
    if (aiChapters.length >= 2) {
      const evalRes = evaluateConfidence(aiChapters, effectiveTotalWords);
      return {
        chapters: aiChapters,
        primaryDetectionMethod: 'ai_boundary',
        inspection: { ...inspection, totalWords: effectiveTotalWords },
        confidence: evalRes.confidence === 'low' ? 'medium' : evalRes.confidence,
        warnings: evalRes.warnings,
      };
    }
  }

  // If we still had a multi-chapter structural candidate (even if imperfect), prefer it over collapsing to 1
  if (bestCandidate && bestCandidate.chapters.length >= 2) {
    return {
      chapters: bestCandidate.chapters,
      primaryDetectionMethod: bestCandidate.chapters[0].detectionMethod,
      inspection: { ...inspection, totalWords: effectiveTotalWords },
      confidence: bestCandidate.confidence,
      warnings: bestCandidate.warnings,
    };
  }

  // Stage 4A: Principled Authorial Divider Fallback (* * *, ---, §) — NEVER arbitrary word-count slicing
  const dividerChapters = extractViaAuthorialDividersFallback(
    cleanText,
    effectiveTotalWords,
    maxChapters,
  );
  if (dividerChapters.length >= 2) {
    return {
      chapters: dividerChapters,
      primaryDetectionMethod: 'fallback_thematic',
      inspection: { ...inspection, totalWords: effectiveTotalWords },
      confidence: 'medium',
      warnings: ['Book had no explicit chapter headings; split at authorial section dividers.'],
    };
  }

  // Stage 4B: Intact Single Work Fallback — keeps unchaptered essays/dialogues whole without word-count chopping
  const singleWork = buildSingleWorkFallback(cleanText, input.bookTitle);
  return {
    chapters: singleWork,
    primaryDetectionMethod: 'fallback_single_work',
    inspection: { ...inspection, totalWords: effectiveTotalWords },
    confidence: 'medium',
    warnings: ['No explicit chapter structure found; preserved as a single continuous work.'],
  };
}

/**
 * Synchronous deterministic extraction (TOC-anchored + multi-pattern + principled fallback,
 * zero arbitrary word-count splitting) for callers that cannot await AI boundary detection.
 */
export function extractPlainTextChaptersSync(
  rawText: string,
  maxChapters = 200,
  bookTitle?: string,
  author?: string,
): ExtractedChapter[] {
  const cleanText = stripGutenbergBoilerplate(rawText);
  const totalWords = countWords(cleanText);
  const lines = buildIndexedLines(cleanText);

  const tocChapters = extractChaptersViaTocAnchors(
    cleanText,
    lines,
    totalWords,
    bookTitle,
    author,
    maxChapters,
  );
  if (tocChapters.length >= 2) return tocChapters;

  const patternChapters = extractChaptersByHeadingPatterns(
    cleanText,
    lines,
    totalWords,
    bookTitle,
    author,
    maxChapters,
  );
  if (patternChapters.length >= 2) return patternChapters;

  const dividerChapters = extractViaAuthorialDividersFallback(cleanText, totalWords, maxChapters);
  if (dividerChapters.length >= 2) return dividerChapters;

  return buildSingleWorkFallback(cleanText, bookTitle);
}
