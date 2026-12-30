import {
  ChapterDetectionMethod,
  ClassificationConfidence,
  SectionContentClass,
  SectionKind,
} from './centralLibraryService.js';
import { generateGeminiJsonContent } from './geminiClient.js';

export type {
  ChapterDetectionMethod,
  ClassificationConfidence,
  SectionContentClass,
  SectionKind,
};

export interface ExtractedChapter {
  id: string;
  number: number;
  title: string;
  content: string;
  wordCount: number;
  detectionMethod: ChapterDetectionMethod;
  contentClass: SectionContentClass;
  sectionKind: SectionKind;
  parentPartTitle?: string | null;
  classificationConfidence: ClassificationConfidence;
  classificationReason: string;
  estimatedReadMinutes: number;
  estimatedPlayMinutes: number;
  preview: string;
}

export interface ExcludedPublicationSection {
  title: string;
  sectionKind: SectionKind;
  wordCount: number;
  reason: string;
}

export interface PdfOutlineEntry {
  title: string;
  pageIndex: number;
  depth?: number;
}

export interface PreStructuredSection {
  title: string;
  content: string;
  detectionMethod?: ChapterDetectionMethod;
  parentPartTitle?: string | null;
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
  /** Default Book2Play main learning chapters (1..N), excluding front/back matter & part headers */
  chapters: ExtractedChapter[];
  /** Preserved useful front/back matter (prefaces, forewords, introductions, author's notes, guides, appendices) */
  supplementarySections: ExtractedChapter[];
  /** Excluded non-essential publication matter (copyright, publisher imprint, Gutenberg license, TOC, index) */
  excludedPublicationSections: ExcludedPublicationSection[];
  primaryDetectionMethod: ChapterDetectionMethod;
  inspection: BookStructureInspection;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
}

interface RawExtractedSection {
  title: string;
  content: string;
  rawSlice?: string;
  rawHtmlSlice?: string;
  detectionMethod: ChapterDetectionMethod;
  parentPartTitle?: string | null;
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

function cleanDisplayTitle(title: string, fallback: string): string {
  return (
    title
      .replace(/\s+/g, ' ')
      .replace(/,\s*$/, '') // Trim trailing commas from HTML TOC links like "II.,"
      .trim()
      .slice(0, 120) || fallback
  );
}

function buildChapterObject(params: {
  idPrefix: 'ch' | 'supp';
  number: number;
  title: string;
  content: string;
  detectionMethod: ChapterDetectionMethod;
  contentClass: SectionContentClass;
  sectionKind: SectionKind;
  parentPartTitle?: string | null;
  classificationConfidence: ClassificationConfidence;
  classificationReason: string;
}): ExtractedChapter {
  const fallbackTitle =
    params.idPrefix === 'ch' ? `Chapter ${params.number}` : `Supplementary ${params.number}`;
  const cleanTitle = cleanDisplayTitle(params.title, fallbackTitle);
  const body = params.content.trim();
  const wordCount = countWords(body);
  const flatPreview = body.slice(0, 165).replace(/\n/g, ' ').trim();
  const preview = body.length > 165 ? `${flatPreview}...` : flatPreview;

  return {
    id: `${params.idPrefix}-${params.number}`,
    number: params.number,
    title: cleanTitle,
    content: body,
    wordCount,
    detectionMethod: params.detectionMethod,
    contentClass: params.contentClass,
    sectionKind: params.sectionKind,
    parentPartTitle: params.parentPartTitle ?? null,
    classificationConfidence: params.classificationConfidence,
    classificationReason: params.classificationReason,
    estimatedReadMinutes: Math.max(1, Math.round(wordCount / 220)),
    estimatedPlayMinutes: 1,
    preview,
  };
}

// ---------------------------------------------------------------------------
// Roman Numeral & Written-Number Parsers
// ---------------------------------------------------------------------------

const STRICT_ROMAN_RE = /^(?:C{0,2})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/i;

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
  const compound = cleaned.match(
    /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth)$/,
  );
  if (compound) {
    return WORD_NUMBERS[compound[1]] + WORD_NUMBERS[compound[2]];
  }
  return parseRomanNumeral(cleaned);
}

// ---------------------------------------------------------------------------
// Publication Boilerplate, Part-Container & Section Classification Helpers
// ---------------------------------------------------------------------------

const NON_ESSENTIAL_EXACT_TITLES = new Set([
  'cover',
  'front cover',
  'back cover',
  'title page',
  'half title',
  'half title page',
  'copyright',
  'copyright page',
  'copyright notice',
  'imprint',
  'colophon',
  'permissions',
  'legal notice',
  'credits',
  'photo credits',
  'contents',
  'table of contents',
  'brief contents',
  'illustrations',
  'list of illustrations',
  'list of figures',
  'list of tables',
  'list of plates',
  'index',
  'general index',
  'subject index',
  'name index',
  'footnotes',
  'endnotes',
  'notes',
  'source notes',
  'bibliography',
  'selected bibliography',
  'works cited',
  'references',
  'glossary',
  'acknowledgments',
  'acknowledgements',
  'dedication',
  'about the author',
  'about the authors',
  'about the publisher',
  'praise',
  'acclaim',
  'reviews',
  'also by',
  'transcribers note',
  'transcriber note',
  'transcribers notes',
  'the end',
  'end',
  'finis',
  'project gutenberg',
]);

function detectNonEssentialPublication(
  title: string,
  body: string,
  bookTitle?: string,
  author?: string,
  positionContext?: { index: number; total: number },
): { kind: SectionKind; reason: string } | null {
  const norm = normalizeForCompare(title);
  const wc = countWords(body);

  if (!norm) {
    return { kind: 'front_matter_meta', reason: 'Empty heading section.' };
  }

  // Project Gutenberg boilerplate & licensing
  if (
    norm.includes('project gutenberg') ||
    norm.includes('gutenberg etext') ||
    norm.includes('gutenberg ebook') ||
    norm.includes('gutenberg license') ||
    norm.startsWith('transcriber') ||
    norm.startsWith('produced by')
  ) {
    return {
      kind: 'gutenberg_license',
      reason: `Excluded Project Gutenberg publication boilerplate ("${title.trim()}").`,
    };
  }

  // Copyright / publisher / legal notices by title
  if (
    norm === 'copyright' ||
    norm.startsWith('copyright ') ||
    norm.includes('copyright notice') ||
    norm.includes('copyright page') ||
    norm.includes('library of congress') ||
    norm.includes('cataloging in publication') ||
    norm === 'imprint' ||
    norm === 'colophon' ||
    norm === 'permissions' ||
    norm === 'legal notice' ||
    norm === 'publication data' ||
    norm === 'about the publisher'
  ) {
    return {
      kind: 'copyright',
      reason: `Excluded copyright/publication notice ("${title.trim()}").`,
    };
  }

  // Table of contents / illustration lists
  if (
    norm === 'contents' ||
    norm === 'table of contents' ||
    norm === 'brief contents' ||
    norm.startsWith('list of illustration') ||
    norm.startsWith('list of figure') ||
    norm.startsWith('list of table') ||
    norm.startsWith('list of plate')
  ) {
    return {
      kind: 'table_of_contents',
      reason: `Excluded table of contents / navigation list ("${title.trim()}").`,
    };
  }

  // Exact publication front/back metadata titles
  if (NON_ESSENTIAL_EXACT_TITLES.has(norm)) {
    const isBack =
      norm.includes('index') ||
      norm.includes('bibliograph') ||
      norm.includes('reference') ||
      norm.includes('glossary') ||
      norm.includes('note') ||
      norm.includes('about the author') ||
      norm === 'the end' ||
      norm === 'end' ||
      norm === 'finis';
    return {
      kind: isBack ? 'back_matter_meta' : 'front_matter_meta',
      reason: `Excluded non-essential publication material ("${title.trim()}").`,
    };
  }

  // Prefix patterns: "Praise for ...", "Also by ...", "Other books by ...", "Dedicated to ..."
  if (
    norm.startsWith('praise for ') ||
    norm.startsWith('acclaim for ') ||
    norm.startsWith('also by ') ||
    norm.startsWith('other books by ') ||
    norm.startsWith('books by ') ||
    norm.startsWith('dedicated to ') ||
    norm === 'by' ||
    (norm.startsWith('by ') && norm.length < 48)
  ) {
    return {
      kind: 'front_matter_meta',
      reason: `Excluded front-matter publication/promo material ("${title.trim()}").`,
    };
  }

  // Bare book title or bare author title as a tiny cover/title-page stub (< 300 words)
  if (wc < 300) {
    if (bookTitle && normalizeForCompare(bookTitle) === norm) {
      return {
        kind: 'front_matter_meta',
        reason: `Excluded title-page stub matching book title ("${title.trim()}").`,
      };
    }
    if (author) {
      const normAuthor = normalizeForCompare(author);
      if (normAuthor && (norm === normAuthor || norm === `by ${normAuthor}`)) {
        return {
          kind: 'front_matter_meta',
          reason: `Excluded author title-page stub ("${title.trim()}").`,
        };
      }
    }
  }

  // Body-content copyright/publisher boilerplate check (NEVER drops substantive >900-word sections!)
  const nearEdge =
    !positionContext ||
    positionContext.index < 4 ||
    positionContext.index >= positionContext.total - 3;

  if (nearEdge && wc < 900) {
    const sample = body.slice(0, 3500).toLowerCase();
    let pubSignals = 0;
    if (/(?:©|copyright\s+(?:©|\(c\)|by|\d{4}))/i.test(sample)) pubSignals++;
    if (/all rights reserved/i.test(sample)) pubSignals++;
    if (/no part of this (?:book|publication|work) may be reproduced/i.test(sample)) pubSignals++;
    if (/\bisbn(?:-1[03])?[\s:]*[0-9x-]{9,}/i.test(sample)) pubSignals++;
    if (/library of congress catalog/i.test(sample)) pubSignals++;
    if (/printed in (?:the )?(?:united states|u\.s\.a\.|great britain|united kingdom|canada)/i.test(sample)) pubSignals++;
    if (/project gutenberg(?:-tm)? license/i.test(sample)) pubSignals += 2;
    if (/\b(?:first published|published by|pocket books|simon\s*&\s*schuster|penguin books|harpercollins|random house)\b/i.test(sample)) {
      pubSignals++;
    }

    if (pubSignals >= 2) {
      const isGutenberg = /project gutenberg/i.test(sample);
      return {
        kind: isGutenberg ? 'gutenberg_license' : 'copyright',
        reason: `Excluded publication/copyright block detected in body text (${pubSignals} publisher/copyright markers).`,
      };
    }
  }

  return null;
}

function isBoilerplateTitle(title: string, bookTitle?: string, author?: string): boolean {
  return detectNonEssentialPublication(title, '', bookTitle, author) !== null;
}

/**
 * Recognizes major book part / subpart container headings (e.g. "Part One", "PART II: ...",
 * "Subpart A", "Section I", "Book I", "Division 2") that should be recursively inspected
 * for inner chapters rather than blindly treated as single chapters.
 */
export function isPartContainerTitle(title: string): boolean {
  const t = title.trim();
  if (!t || t.length > 140) return false;
  // Never confuse explicit "Chapter 1" with a Part container
  if (/^(?:CHAPTER|CHAP\.?)\b/i.test(t)) return false;

  // "PART ONE", "PART 1", "PART I", "PART II: Six Ways to Make People Like You", "SUBPART A", "SUB-PART I"
  if (
    /^(?:PART|SUB[\s-]?PART|DIVISION|VOLUME|STAGE|PHASE|ACT)\s+(?:THE\s+)?(?:[IVXLCDM]{1,6}|\d{1,2}|[A-Z]\b|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)(?:\s*[:.—\-–\s]|$)/i.test(
      t,
    )
  ) {
    return true;
  }
  // Inverted ordinals: "FIRST PART", "THE SECOND PART", "PART THE FIRST"
  if (
    /^(?:THE\s+)?(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)\s+(?:PART|SUB[\s-]?PART|DIVISION|VOLUME)\b/i.test(
      t,
    )
  ) {
    return true;
  }
  // "SECTION ONE", "SECTION I", "BOOK ONE", "BOOK I" (recursively inspected; kept as chapter if no inner chapters exist!)
  if (
    /^(?:SECTION|BOOK)\s+(?:THE\s+)?(?:[IVXLCDM]{1,6}|\d{1,2}|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)(?:\s*[:.—\-–\s]|$)/i.test(
      t,
    )
  ) {
    return true;
  }
  return false;
}

/** Strict macro Part/Subpart check (explicitly "Part One", "Part II", "Subpart A" — never standalone chapters if tiny/empty) */
function isStrictPartOrSubpartTitle(title: string): boolean {
  const t = title.trim();
  return (
    /^(?:PART|SUB[\s-]?PART|DIVISION|VOLUME)\s+(?:THE\s+)?(?:[IVXLCDM]{1,6}|\d{1,2}|[A-Z]\b|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)(?:\s*[:.—\-–\s]|$)/i.test(
      t,
    ) ||
    /^(?:THE\s+)?(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)\s+(?:PART|SUB[\s-]?PART|DIVISION|VOLUME)\b/i.test(
      t,
    )
  );
}

/**
 * Classifies explicit supplementary material headings (prefaces, forewords, introductions,
 * author's notes, preliminary reading instructions, prologues, epilogues, appendices).
 * Returns null if the title is a main chapter or ambiguous.
 */
function detectExplicitSupplementaryKind(
  title: string,
): { kind: SectionKind; confidence: ClassificationConfidence; reason: string } | null {
  const t = title.trim();
  const norm = normalizeForCompare(t);
  if (!norm) return null;

  // An explicitly numbered main chapter like "Chapter 1: Introduction to Ethics" is ALWAYS a main chapter!
  if (/^(?:CHAPTER|CHAP\.?)\s+(?:[IVXLCDM]{1,7}|\d{1,3}|ONE|TWO|THREE|FIRST|SECOND)\b/i.test(t)) {
    return null;
  }

  // Prefaces ("Preface", "Preface to 1981 Edition", "Preface by Lionel Giles", "Author's Preface")
  if (
    /^preface\b/.test(norm) ||
    /^prefatory\b/.test(norm) ||
    /\b(?:author s|authors|translator s|translators|editor s|editors|revised|new)\s+preface\b/.test(norm)
  ) {
    return {
      kind: 'preface',
      confidence: 'high',
      reason: `Classified as supplementary preface ("${t}").`,
    };
  }

  // Forewords ("Foreword", "Foreword by ...")
  if (/^foreword\b/.test(norm) || /\bforeword by\b/.test(norm)) {
    return {
      kind: 'foreword',
      confidence: 'high',
      reason: `Classified as supplementary foreword ("${t}").`,
    };
  }

  // Introductions ("Introduction", "Historical Introduction", "Translator's Introduction", "Introductory")
  if (
    norm === 'introduction' ||
    norm === 'introductory' ||
    norm === 'introductory note' ||
    norm === 'introductory remarks' ||
    /^introduction\s+(?:to|by|on|of|\W)/.test(norm) ||
    /^introduction\b/.test(norm) ||
    /\b(?:general|historical|biographical|critical|translator s|translators|editor s|editors|authors?)\s+introduction\b/.test(
      norm,
    )
  ) {
    return {
      kind: 'introduction',
      confidence: 'high',
      reason: `Classified as supplementary introduction ("${t}").`,
    };
  }

  // Preliminary reading instructions ("Nine Suggestions to Get the Most Out of This Book", "How to Read This Book")
  if (
    /\b(?:how to (?:read|use|study|profit from|get the most out of)|get(?:ting)? the most out of) this book\b/.test(
      norm,
    ) ||
    /\bsuggestions (?:to|for) get(?:ting)? the most out of\b/.test(norm) ||
    /\b(?:before you begin|before you read|before you start|how to use this guide|reading guide|study guide|a guide to reading|tips for reading)\b/.test(
      norm,
    )
  ) {
    return {
      kind: 'preliminary_guide',
      confidence: 'high',
      reason: `Classified as supplementary preliminary reading guide ("${t}").`,
    };
  }

  // Author's notes / origin stories ("How This Book Was Written—and Why", "Author's Note", "To the Reader")
  if (
    /^author s note\b/.test(norm) ||
    /^authors note\b/.test(norm) ||
    /^note from the author\b/.test(norm) ||
    /^a note (?:from|to) the reader\b/.test(norm) ||
    /^to the reader\b/.test(norm) ||
    /^letter to the reader\b/.test(norm) ||
    /^editor s note\b/.test(norm) ||
    /^editors note\b/.test(norm) ||
    /^translator s note\b/.test(norm) ||
    /^translators note\b/.test(norm) ||
    /^note on the (?:text|translation|edition)\b/.test(norm) ||
    /^how this book was written\b/.test(norm) ||
    /^why i wrote this book\b/.test(norm) ||
    /^about this book\b/.test(norm) ||
    /^the story behind this book\b/.test(norm) ||
    /^a word (?:about|from|to)\b/.test(norm)
  ) {
    return {
      kind: 'authors_note',
      confidence: 'high',
      reason: `Classified as supplementary author's note / origin essay ("${t}").`,
    };
  }

  // Prologue
  if (/^prologue\b/.test(norm)) {
    return {
      kind: 'prologue',
      confidence: 'high',
      reason: `Classified as supplementary prologue ("${t}").`,
    };
  }

  // Epilogue / Afterword / Postscript
  if (/^epilogue\b/.test(norm)) {
    return {
      kind: 'epilogue',
      confidence: 'high',
      reason: `Classified as supplementary epilogue ("${t}").`,
    };
  }
  if (/^(?:afterword|postscript|closing note|a final word)\b/.test(norm)) {
    return {
      kind: 'afterword',
      confidence: 'high',
      reason: `Classified as supplementary afterword/postscript ("${t}").`,
    };
  }

  // Appendix / Addendum
  if (/^(?:appendix|appendices|addendum|supplement)\b/.test(norm)) {
    return {
      kind: 'appendix',
      confidence: 'high',
      reason: `Classified as supplementary appendix ("${t}").`,
    };
  }

  return null;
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
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) {
    html = bodyMatch[1];
  }

  html = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  html = html.replace(
    /<section\b[^>]*class=["'][^"']*pg-boilerplate[^"']*["'][^>]*>[\s\S]*?<\/section>/gi,
    '',
  );
  html = html
    .replace(/<div\b[^>]*id=["']pg-header["'][^>]*>[\s\S]*?<\/div>/gi, '')
    .replace(/<div\b[^>]*id=["']pg-footer["'][^>]*>[\s\S]*?<\/div>/gi, '');

  const startMarker = html.match(
    /\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^<*\n]*\*\*\*/i,
  );
  if (startMarker && startMarker.index !== undefined) {
    const afterTag = html.indexOf('>', startMarker.index + startMarker[0].length);
    html = html.slice(
      afterTag !== -1 && afterTag - (startMarker.index + startMarker[0].length) < 60
        ? afterTag + 1
        : startMarker.index + startMarker[0].length,
    );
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
  s = s.replace(
    /<span\b[^>]*class=["'][^"']*\bpagenum\b[^"']*["'][^>]*>[\s\S]*?<\/span>/gi,
    '',
  );
  s = s.replace(/<a\b[^>]*class=["'][^"']*\bpagenum\b[^"']*["'][^>]*>[\s\S]*?<\/a>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(
    /<\/?(?:p|div|section|article|blockquote|li|tr|h[1-6]|hr|pre|table|ul|ol|dt|dd)\b[^>]*>/gi,
    '\n\n',
  );
  s = s.replace(/<[^>]+>/g, '');
  s = decodeHtmlEntities(s);
  return cleanParagraphText(s);
}

function stripLeadingDuplicateHeading(body: string, title: string): string {
  const normTitle = normalizeForCompare(title);
  if (!normTitle) return body;
  const paragraphs = body.split('\n\n');
  if (paragraphs.length <= 1) return body;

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

function mergeAdjacentSubHeadings(headings: HtmlHeadingToken[], html: string): HtmlHeadingToken[] {
  const merged: HtmlHeadingToken[] = [];
  for (let i = 0; i < headings.length; i++) {
    const cur = { ...headings[i] };
    while (i + 1 < headings.length) {
      const next = headings[i + 1];
      const betweenText = htmlFragmentToText(html.slice(cur.end, next.start));
      // Do NOT merge a nested Chapter heading into a Part container heading!
      if (isPartContainerTitle(cur.text) && isExplicitChapterHeading(next.text)) {
        break;
      }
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

function extractRawSectionsFromHtmlTocLinks(
  cleanHtml: string,
  totalWords: number,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): RawExtractedSection[] {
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

    if (!targetId || !label || label.length > 140) continue;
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

  const located: Array<{ targetId: string; label: string; pos: number }> = [];
  for (const link of rawLinks) {
    const escaped = link.targetId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const targetRe = new RegExp(`(?:id|name)=["']${escaped}["']`, 'i');
    const targetMatch = targetRe.exec(cleanHtml);
    if (!targetMatch) continue;
    const tagStart = cleanHtml.lastIndexOf('<', targetMatch.index);
    const pos = tagStart !== -1 ? tagStart : targetMatch.index;
    located.push({ ...link, pos });
  }

  if (located.length < 2) return [];

  located.sort((a, b) => a.pos - b.pos);
  const ordered: typeof located = [];
  for (const item of located) {
    if (!ordered.length || item.pos - ordered[ordered.length - 1].pos > 30) {
      ordered.push(item);
    }
  }
  if (ordered.length < 2) return [];

  const sections: RawExtractedSection[] = [];
  const minWords = totalWords < 4000 ? 35 : 55;

  for (let i = 0; i < ordered.length && sections.length < maxChapters; i++) {
    const start = ordered[i].pos;
    const end = i + 1 < ordered.length ? ordered[i + 1].pos : cleanHtml.length;
    const sliceHtml = cleanHtml.slice(start, end);
    const rawBody = htmlFragmentToText(sliceHtml);
    const body = stripLeadingDuplicateHeading(rawBody, ordered[i].label);
    const wc = countWords(body);
    // Keep short Part divider links transiently so flat part headers can attach parentPartTitle!
    if (wc < minWords && !isStrictPartOrSubpartTitle(ordered[i].label)) continue;
    sections.push({
      title: ordered[i].label,
      content: body,
      rawHtmlSlice: sliceHtml,
      detectionMethod: 'html_structure',
    });
  }

  const extractedWords = sections.reduce((acc, c) => acc + countWords(c.content), 0);
  if (sections.length < 2 || extractedWords < totalWords * 0.5) {
    return [];
  }

  const maxChWords = Math.max(...sections.map((c) => countWords(c.content)));
  if (sections.length <= 4 && maxChWords > 14_000) {
    const subHeadings = extractHtmlHeadings(cleanHtml).filter(
      (h) => !isBoilerplateTitle(h.text, bookTitle, author) && (h.level === 2 || h.level === 3),
    );
    if (subHeadings.length >= sections.length * 2 + 2) {
      return [];
    }
  }

  return sections;
}

function extractRawSectionsFromHtmlDivChapters(
  cleanHtml: string,
  totalWords: number,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): RawExtractedSection[] {
  const openRe = /<(?:div|section)\b[^>]*class=["'][^"']*\bchapter\b[^"']*["'][^>]*>/gi;
  const starts: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(cleanHtml)) !== null) {
    starts.push(m.index);
  }
  if (starts.length < 2) return [];

  const sections: RawExtractedSection[] = [];
  const minWords = totalWords < 4000 ? 35 : 55;

  for (let i = 0; i < starts.length && sections.length < maxChapters; i++) {
    const slice = cleanHtml.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : cleanHtml.length);
    const headings = mergeAdjacentSubHeadings(extractHtmlHeadings(slice), slice);
    if (headings.length > 0 && isBoilerplateTitle(headings[0].text, bookTitle, author)) {
      continue;
    }
    const heading = headings[0];
    const title = heading?.text || `Section ${sections.length + 1}`;
    if (isBoilerplateTitle(title, bookTitle, author)) continue;

    const innerHtml = heading ? slice.slice(heading.end) : slice;
    const rawBody = htmlFragmentToText(innerHtml);
    const body = stripLeadingDuplicateHeading(rawBody, title);
    if (countWords(body) < minWords && !isStrictPartOrSubpartTitle(title)) continue;

    sections.push({
      title,
      content: body,
      rawHtmlSlice: innerHtml,
      detectionMethod: 'html_structure',
    });
  }

  const extractedWords = sections.reduce((acc, c) => acc + countWords(c.content), 0);
  if (sections.length < 2 || extractedWords < totalWords * 0.5) {
    return [];
  }
  return sections;
}

function extractRawSectionsFromHtmlHeadings(
  cleanHtml: string,
  totalWords: number,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
  minHeadingLevel = 1,
): RawExtractedSection[] {
  const allHeadings = mergeAdjacentSubHeadings(extractHtmlHeadings(cleanHtml), cleanHtml).filter(
    (h) => h.level >= minHeadingLevel && !isBoilerplateTitle(h.text, bookTitle, author) && h.text.length <= 140,
  );
  if (allHeadings.length < 2) return [];

  const byLevel = new Map<number, HtmlHeadingToken[]>();
  for (const h of allHeadings) {
    if (h.level > 4) continue;
    const arr = byLevel.get(h.level) || [];
    arr.push(h);
    byLevel.set(h.level, arr);
  }

  const candidatesByLevel: Array<{ level: number; sections: RawExtractedSection[]; score: number }> = [];
  const minWords = totalWords < 4000 ? 35 : 55;

  for (const [level, list] of byLevel.entries()) {
    if (list.length < 2) continue;
    const sections: RawExtractedSection[] = [];
    for (let i = 0; i < list.length && sections.length < maxChapters; i++) {
      const start = list[i].end;
      const end = i + 1 < list.length ? list[i + 1].start : cleanHtml.length;
      const sliceHtml = cleanHtml.slice(start, end);
      const body = stripLeadingDuplicateHeading(htmlFragmentToText(sliceHtml), list[i].text);
      if (countWords(body) < minWords && !isStrictPartOrSubpartTitle(list[i].text)) continue;
      sections.push({
        title: list[i].text,
        content: body,
        rawHtmlSlice: sliceHtml,
        detectionMethod: 'html_structure',
      });
    }

    if (sections.length < 2) continue;
    const extractedWords = sections.reduce((acc, c) => acc + countWords(c.content), 0);
    const coverage = extractedWords / Math.max(1, totalWords);
    const avgWords = extractedWords / sections.length;
    const maxChWords = Math.max(...sections.map((c) => countWords(c.content)));

    if (coverage < 0.48) continue;
    let score = coverage * 100;
    if (level === 2) score += 15;
    if (level === 3) score += 8;
    if (avgWords >= 250 && avgWords <= 8000) score += 20;
    if (totalWords > 5000 && avgWords < 120) score -= 45;
    if (maxChWords > 15_000) score -= 25;
    const chapterLikeCount = sections.filter((c) => isExplicitChapterHeading(c.title)).length;
    score += (chapterLikeCount / sections.length) * 25;

    candidatesByLevel.push({ level, sections, score });
  }

  candidatesByLevel.sort((a, b) => b.score - a.score);
  return candidatesByLevel[0]?.sections || [];
}

function extractRawSectionsFromHtml(
  rawHtml: string,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): { sections: RawExtractedSection[]; plainTextFallback: string } {
  const cleanHtml = stripGutenbergHtmlBoilerplate(rawHtml);
  const plainTextFallback = htmlFragmentToText(cleanHtml);
  const totalWords = countWords(plainTextFallback);

  const divSections = extractRawSectionsFromHtmlDivChapters(
    cleanHtml,
    totalWords,
    bookTitle,
    author,
    maxChapters,
  );
  const tocSections = extractRawSectionsFromHtmlTocLinks(
    cleanHtml,
    totalWords,
    bookTitle,
    author,
    maxChapters,
  );
  const headingSections = extractRawSectionsFromHtmlHeadings(
    cleanHtml,
    totalWords,
    bookTitle,
    author,
    maxChapters,
  );

  const options = [
    { name: 'div.chapter', sections: divSections, priority: 3 },
    { name: 'toc_links', sections: tocSections, priority: 2 },
    { name: 'headings', sections: headingSections, priority: 1 },
  ].filter((o) => o.sections.length >= 2);

  if (options.length === 0) {
    return { sections: [], plainTextFallback };
  }

  options.sort((a, b) => {
    const scoreOpt = (opt: typeof a): number => {
      const words = opt.sections.reduce((s, c) => s + countWords(c.content), 0);
      const coverage = words / Math.max(1, totalWords);
      const maxW = Math.max(...opt.sections.map((c) => countWords(c.content)));
      const avgW = words / opt.sections.length;
      let sc = coverage * 100 + opt.priority * 6;
      if (maxW > 14_000) sc -= 30;
      if (totalWords > 5000 && avgW < 110) sc -= 40;
      return sc;
    };
    return scoreOpt(b) - scoreOpt(a);
  });

  return { sections: options[0].sections, plainTextFallback };
}

// ---------------------------------------------------------------------------
// Stage 1B: Hierarchical PDF Native Outline Extraction (Parts -> Chapters!)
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
  const prefix = h.match(
    /^(?:CHAPTER|CHAP\.?|BOOK|PART|SECTION|LETTER|ESSAY|CANTO|ACT|LESSON|UNIT|MODULE|STAVE|DISCOURSE|MEDITATION|LECTURE|TALE|ADVENTURE|PRINCIPLE|RULE|LAW)\s+(?:THE\s+)?([IVXLCDM]+|\d+|[A-Z]+(?:[\s-][A-Z]+)?)\b/i,
  );
  if (prefix) {
    return parseNumberToken(prefix[1]);
  }
  const ordinal = h.match(
    /^(?:THE\s+)?(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH|SIXTEENTH|SEVENTEENTH|EIGHTEENTH|NINETEENTH|TWENTIETH|TWENTY[\s-](?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH)|THIRTIETH)\s+(?:BOOK|CHAPTER|PART|SECTION|LETTER|DISCOURSE|CANTO)\b/i,
  );
  if (ordinal) {
    return parseNumberToken(ordinal[1]);
  }
  const leading = h.match(/^([IVXLCDM]{1,7}|\d{1,3})(?:[.:—\-\s]|$)/);
  if (leading) {
    return parseNumberToken(leading[1]);
  }
  return null;
}

function isExplicitChapterHeading(heading: string): boolean {
  const h = heading.trim();
  if (
    /^(?:CHAPTER|CHAP\.?|BOOK|PART|SECTION|LETTER|ESSAY|CANTO|ACT|LESSON|UNIT|MODULE|STAVE|DISCOURSE|MEDITATION|SERMON|LECTURE|TALE|ADVENTURE|PRINCIPLE|RULE|LAW)\s+(?:THE\s+)?(?:[IVXLCDM]+|\d+|[A-Z]+(?:[\s-][A-Z]+)?)\b/i.test(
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

/**
 * Extracts raw sections from hierarchical PDF bookmarks.
 * Recognizes nested Part -> Subpart -> Chapter hierarchy so "Part One" is NEVER emitted as
 * a fake chapter when child chapter bookmarks exist beneath it!
 */
function extractRawSectionsFromPdfOutline(
  outline: PdfOutlineEntry[],
  pdfPages: string[],
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): RawExtractedSection[] {
  if (!outline.length || !pdfPages.length) return [];

  // Preserve original outline document order; drop invalid page indexes
  const valid = outline
    .filter(
      (e) =>
        e.title &&
        Number.isInteger(e.pageIndex) &&
        e.pageIndex >= 0 &&
        e.pageIndex < pdfPages.length &&
        !looksLikeTocLineWithPageNum(e.title),
    )
    .map((e) => ({
      title: e.title.trim(),
      pageIndex: e.pageIndex,
      depth: typeof e.depth === 'number' ? e.depth : 0,
    }));

  if (valid.length < 2) return [];

  const sections: RawExtractedSection[] = [];
  const partStack: Array<{ depth: number; title: string }> = [];

  for (let i = 0; i < valid.length && sections.length < maxChapters; i++) {
    const cur = valid[i];
    // Pop any parent containers at same or deeper level
    while (partStack.length > 0 && partStack[partStack.length - 1].depth >= cur.depth) {
      partStack.pop();
    }

    // Check if the immediately following outline entries are nested children (depth > cur.depth)
    const hasNestedChildren = i + 1 < valid.length && valid[i + 1].depth > cur.depth;

    if (hasNestedChildren) {
      // Container node (e.g., "Part One: Fundamental Techniques in Handling People" -> [Ch 1, Ch 2, Ch 3])
      // NEVER count container node as a chapter! Push onto partStack so its children inherit parentPartTitle.
      partStack.push({ depth: cur.depth, title: cur.title });

      // If there are substantial prose pages strictly BEFORE the first child (e.g. a Part overview essay),
      // keep it cleanly as an overview section rather than dropping meaningful text.
      const firstChildPage = valid[i + 1].pageIndex;
      if (firstChildPage > cur.pageIndex) {
        const introRaw = pdfPages.slice(cur.pageIndex, firstChildPage).join('\n\n');
        const introClean = cleanParagraphText(introRaw);
        if (
          countWords(introClean) >= 220 &&
          !detectNonEssentialPublication(cur.title, introClean, bookTitle, author)
        ) {
          sections.push({
            title: `${cur.title} — Overview`,
            content: introClean,
            rawSlice: introRaw,
            detectionMethod: 'pdf_outline',
            parentPartTitle: cur.title,
          });
        }
      }
      continue;
    }

    // Leaf bookmark entry: slice pages from cur.pageIndex until the next entry's pageIndex
    let nextPage = pdfPages.length;
    for (let j = i + 1; j < valid.length; j++) {
      if (valid[j].pageIndex > cur.pageIndex) {
        nextPage = valid[j].pageIndex;
        break;
      }
    }

    const sliceEnd = Math.max(cur.pageIndex + 1, Math.min(nextPage, pdfPages.length));
    const rawSlice = pdfPages.slice(cur.pageIndex, sliceEnd).join('\n\n');
    const body = stripLeadingDuplicateHeading(cleanParagraphText(rawSlice), cur.title);
    const parentPartTitle =
      partStack.length > 0 ? partStack.map((p) => p.title).join(' › ') : null;

    // Even if this leaf is a Part container with NO nested bookmarks in the PDF, keep it here so
    // `expandContainerPartsRecursively` inspects its inner text to extract its real chapters!
    if (
      countWords(body) < 40 &&
      !isStrictPartOrSubpartTitle(cur.title) &&
      !detectNonEssentialPublication(cur.title, body, bookTitle, author)
    ) {
      continue;
    }

    sections.push({
      title: cur.title,
      content: body,
      rawSlice,
      detectionMethod: 'pdf_outline',
      parentPartTitle,
    });
  }

  const totalPagesWords = countWords(cleanParagraphText(pdfPages.join('\n\n')));
  const extractedWords = sections.reduce((acc, s) => acc + countWords(s.content), 0);
  if (sections.length < 2 || extractedWords < totalPagesWords * 0.45) {
    return [];
  }
  return sections;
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
    .replace(/\.{2,}\s*\d{1,4}\s*$/, '')
    .replace(/\s{2,}\d{1,4}\s*$/, '')
    .replace(/\s+\d{1,4}\s*$/, (m, _off, full) => {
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
      /^(?:(?:CHAPTER|CHAP\.?|BOOK|PART|SECTION|LETTER|ESSAY|LESSON|ACT|CANTO|PRINCIPLE|RULE|LAW)\s+)?(?:[IVXLCDM]{1,7}|\d{1,3})\s*[.:—\-–]\s*/i,
      '',
    )
    .trim();
}

function extractRawSectionsViaTocAnchors(
  cleanText: string,
  lines: IndexedLine[],
  totalWords: number,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
): RawExtractedSection[] {
  const maxScanLine = Math.min(lines.length, Math.max(240, Math.floor(lines.length * 0.18)));

  let tocHeaderIdx = -1;
  for (let i = 0; i < maxScanLine; i++) {
    const norm = normalizeForCompare(lines[i].trimmed);
    if (norm === 'contents' || norm === 'table of contents') {
      tocHeaderIdx = i;
      break;
    }
  }
  if (tocHeaderIdx === -1) return [];

  const tocEntries: Array<{ rawTitle: string; coreTitle: string; normRaw: string; normCore: string }> = [];
  let tocEndLineIdx = tocHeaderIdx + 1;
  let consecutiveBlanks = 0;

  for (let i = tocHeaderIdx + 1; i < Math.min(lines.length, tocHeaderIdx + 200); i++) {
    const ln = lines[i].trimmed;
    if (!ln) {
      consecutiveBlanks++;
      if (consecutiveBlanks >= 3 && tocEntries.length >= 2) {
        tocEndLineIdx = i;
        break;
      }
      continue;
    }
    consecutiveBlanks = 0;

    if (ln.length > 130 || (ln.length > 85 && /[.!?]$/.test(ln) && !/\.{3,}\s*\d+$/.test(ln))) {
      tocEndLineIdx = i;
      break;
    }

    const cleaned = cleanTocEntryTitle(ln);
    if (!cleaned || cleaned.length < 2) continue;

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

  const matchedAnchors: Array<{ title: string; startChar: number; bodyStartChar: number }> = [];
  let searchFrom = tocEndLineIdx;

  for (const entry of tocEntries) {
    let foundIdx = -1;
    let endLineIdx = -1;

    for (let i = searchFrom; i < lines.length; i++) {
      const ln = lines[i];
      if (!ln.trimmed) continue;
      if (!ln.blankBefore && i > searchFrom) continue;
      if (ln.trimmed.length > 140) continue;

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

      const nextNonBlankIdx = lines[i + 1]?.trimmed
        ? i + 1
        : lines[i + 2]?.trimmed && !lines[i + 1]?.trimmed
          ? i + 2
          : -1;
      if (nextNonBlankIdx !== -1 && lines[nextNonBlankIdx].trimmed.length <= 110) {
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

  const matchRatio = matchedAnchors.length / tocEntries.length;
  if (matchedAnchors.length < 2 || matchRatio < 0.72) {
    return [];
  }

  const sections: RawExtractedSection[] = [];
  const minWords = totalWords < 4000 ? 35 : 55;

  for (let i = 0; i < matchedAnchors.length && sections.length < maxChapters; i++) {
    const start = matchedAnchors[i].bodyStartChar;
    const end = i + 1 < matchedAnchors.length ? matchedAnchors[i + 1].startChar : cleanText.length;
    const rawSlice = cleanText.slice(start, end);
    const body = cleanParagraphText(rawSlice);
    if (countWords(body) < minWords && !isStrictPartOrSubpartTitle(matchedAnchors[i].title)) continue;
    sections.push({
      title: matchedAnchors[i].title,
      content: body,
      rawSlice,
      detectionMethod: 'toc_anchored',
    });
  }

  const extractedWords = sections.reduce((acc, c) => acc + countWords(c.content), 0);
  if (sections.length < 2 || extractedWords < totalWords * 0.5) {
    return [];
  }
  return sections;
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
  if (/^[a-z,;:]/.test(next.trimmed)) return true;
  if (!next.blankAfter && lines[lineIndex + 2]?.trimmed) return true;
  return false;
}

/**
 * Distinguishes a concise quoted chapter/proverb title (e.g., `"If You Want to Gather Honey, Don't Kick Over the Beehive"`)
 * from spoken narrative dialogue (e.g., `"I cannot believe it," she whispered.`).
 */
function isQuotedProverbTitle(line: string): boolean {
  const s = line.trim();
  if (s.length < 8 || s.length > 105) return false;
  const wrappedInQuotes =
    (s.startsWith('"') && s.endsWith('"')) || (s.startsWith('“') && s.endsWith('”'));
  if (!wrappedInQuotes) return false;
  // Reject spoken dialogue attributions
  if (/\b(?:said|asked|replied|whispered|shouted|cried|answered|exclaimed|muttered)\b/i.test(s)) {
    return false;
  }
  if (/[?!]["”]$/.test(s)) return false;
  return true;
}

function isDialogueOrProseSentence(line: string, allowQuotedTitle = false): boolean {
  const s = line.trim();
  if (!s) return true;
  if (allowQuotedTitle && isQuotedProverbTitle(s)) {
    return false;
  }
  if (/^["'“”‘’—–(\[]/.test(s)) return true;
  if (s.length > 110 || countWords(s) > 16) return true;
  if (/[,;?!]$/.test(s)) return true;
  const withoutPrefix = s.replace(
    /^(?:(?:CHAPTER|BOOK|PART|SECTION|PRINCIPLE|RULE|LAW)\s+)?(?:[IVXLCDM]{1,7}|\d{1,3})\s*[.:—\-–]\s*/i,
    '',
  );
  if (allowQuotedTitle && isQuotedProverbTitle(withoutPrefix)) {
    return false;
  }
  if (/[.!?]\s+[A-Z]/.test(withoutPrefix.replace(/\b(?:Mr|Mrs|Ms|Dr|St|Prof|Jr|Sr)\./g, ''))) {
    return true;
  }
  if (
    countWords(s) >= 6 &&
    /\b(?:the|a|an|of|to|in|into|for|with|from|by|at|on|that|which|is|are|was|were|be|been|and|or|but|still|always|prone|we|he|she|they|it)$/i.test(
      s,
    )
  ) {
    return true;
  }
  if (/\.$/.test(s) && countWords(s) >= 6 && /[a-z]{3,}/.test(s) && !isExplicitChapterHeading(s)) {
    return true;
  }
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
  if (!sub.blankAfter) return { heading: baseHeading, endLineIndex: headingIdx };
  // Allow concise quoted proverb titles like "If You Want to Gather Honey, Don't Kick Over the Beehive" as chapter subtitles!
  if (isDialogueOrProseSentence(sub.trimmed, true)) {
    return { heading: baseHeading, endLineIndex: headingIdx };
  }
  if (sub.trimmed.length > 100 || countWords(sub.trimmed) > 15) {
    return { heading: baseHeading, endLineIndex: headingIdx };
  }
  if (isBoilerplateTitle(sub.trimmed, bookTitle, author)) {
    return { heading: baseHeading, endLineIndex: headingIdx };
  }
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

function finalizeCandidatesIntoRawSections(
  candidates: HeadingCandidate[],
  cleanText: string,
  totalWords: number,
  maxChapters: number,
  options?: { allowRestartingNumbers?: boolean },
): RawExtractedSection[] {
  if (candidates.length < 2) return [];

  const minWords = totalWords < 4000 ? 35 : 55;

  const enriched = candidates.map((c, idx) => {
    const end = idx + 1 < candidates.length ? candidates[idx + 1].charStart : cleanText.length;
    const rawSlice = cleanText.slice(c.bodyStartChar, end);
    const body = cleanParagraphText(rawSlice);
    const wc = countWords(body);
    const prevGapWords =
      idx > 0
        ? countWords(cleanParagraphText(cleanText.slice(candidates[idx - 1].bodyStartChar, c.charStart)))
        : 9999;
    return { ...c, rawSlice, body, wc, prevGapWords };
  });

  const bodyCandidates: typeof enriched = [];
  for (let i = 0; i < enriched.length; i++) {
    const c = enriched[i];
    if (c.wc < minWords && !isStrictPartOrSubpartTitle(c.heading)) continue;

    const hasLaterLowerChapter =
      c.chapNum !== null &&
      enriched
        .slice(i + 1)
        .some((later) => later.wc >= minWords && later.chapNum !== null && later.chapNum < c.chapNum!);

    if (c.isTocLike && (c.prevGapWords < minWords || hasLaterLowerChapter)) {
      continue;
    }

    if (!options?.allowRestartingNumbers && c.chapNum !== null && c.chapNum > 1 && hasLaterLowerChapter) {
      const hasLaterCh1 = enriched
        .slice(i + 1)
        .some((later) => later.wc >= minWords && later.chapNum === 1);
      if (hasLaterCh1) continue;
    }

    bodyCandidates.push(c);
  }

  // If a real Chapter 1 exists, drop any stray higher-numbered TOC spillover before Chapter 1
  // (keeping genuine unnumbered front-matter sections like Preface / Introduction so classifier handles them!)
  const firstCh1Pos = bodyCandidates.findIndex((c) => c.chapNum === 1);
  const orderedCandidates =
    firstCh1Pos > 0
      ? [
          ...bodyCandidates.slice(0, firstCh1Pos).filter((c) => c.chapNum === null && c.wc >= 80),
          ...bodyCandidates.slice(firstCh1Pos),
        ]
      : bodyCandidates;

  // Deduplicate repeated numbered chapters ONLY when numbers do not legitimately restart across Parts
  let finalCandidates = orderedCandidates;
  if (!options?.allowRestartingNumbers) {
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

    const numberedCount = deduped.filter((c) => c.chapNum !== null).length;
    if (numberedCount >= 2 && numberedCount === deduped.length) {
      deduped.sort((a, b) => (a.chapNum ?? 0) - (b.chapNum ?? 0));
    }
    finalCandidates = deduped;
  }

  return finalCandidates.slice(0, maxChapters).map((c) => {
    const cleanHeading = c.isTocLike ? c.heading.replace(/\s+\d{1,4}\s*$/, '').trim() : c.heading;
    return {
      title: cleanHeading,
      content: c.body,
      rawSlice: c.rawSlice,
      detectionMethod: 'heading_pattern',
    };
  });
}

function detectExplicitPrefixedCandidates(
  lines: IndexedLine[],
  bookTitle?: string,
  author?: string,
): HeadingCandidate[] {
  const candidates: HeadingCandidate[] = [];
  const numberedExplicitRe =
    /^(?:(?:CHAPTER|CHAP\.?|BOOK|PART|SUB[\s-]?PART|SECTION|LETTER|ESSAY|CANTO|ACT|LESSON|UNIT|MODULE|STAVE|DISCOURSE|MEDITATION|SERMON|LECTURE|TALE|ADVENTURE|PRINCIPLE|RULE|LAW)\s+(?:THE\s+)?(?:[IVXLCDM]{1,7}|\d{1,3}|[A-Z]\b|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|THIRTEEN|FOURTEEN|FIFTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN|NINETEEN|TWENTY|THIRTY|FORTY|FIFTY|(?:TWENTY|THIRTY|FORTY|FIFTY)[\s-](?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH)|FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH|SIXTEENTH|SEVENTEENTH|EIGHTEENTH|NINETEENTH|TWENTIETH)(?:[.:—\-–\s][^\n]{0,95})?|(?:THE\s+)?(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH|SIXTEENTH|SEVENTEENTH|EIGHTEENTH|NINETEENTH|TWENTIETH)\s+(?:BOOK|CHAPTER|PART|SUB[\s-]?PART|SECTION|LETTER|DISCOURSE|CANTO)(?:[.:—\-–\s][^\n]{0,85})?)$/i;

  // Standalone structural front/back headings (kept so classifier separates them cleanly into supplementarySections!)
  const standaloneFrontBackRe =
    /^(?:PREFACE(?:\s+TO\s+[^\n]{2,50}|\s+BY\s+[^\n]{2,45})?|FOREWORD(?:\s+BY\s+[^\n]{2,45})?|PROLOGUE|EPILOGUE|INTRODUCTION|CONCLUSION|AFTERWORD|APPENDIX(?:\s+[A-Z0-9]+)?|AUTHOR'?S NOTE|HOW THIS BOOK WAS WRITTEN[^\n]{0,40}|(?:[A-Z]+\s+)?SUGGESTIONS\s+TO\s+GET\s+THE\s+MOST\s+OUT\s+OF\s+THIS\s+BOOK|HOW TO (?:READ|USE|GET THE MOST OUT OF) THIS BOOK)(?:\.|(?:\s*[:—\-–]\s*[A-Z][^\n]{1,55}))?$/i;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trimmed) continue;

    const isNumberedMatch = numberedExplicitRe.test(ln.trimmed);
    const isFrontBackMatch =
      !isNumberedMatch &&
      ln.blankBefore &&
      ln.blankAfter &&
      standaloneFrontBackRe.test(ln.trimmed);

    if (!isNumberedMatch && !isFrontBackMatch) continue;
    if (isDialogueOrProseSentence(ln.trimmed, true)) continue;
    if (isBoilerplateTitle(ln.trimmed, bookTitle, author)) continue;
    if (!ln.blankBefore && i > 0 && lines[i - 1].trimmed.length > 85) continue;
    if (!ln.blankAfter && i + 1 < lines.length && /^[a-z]/.test(lines[i + 1].trimmed)) {
      continue;
    }

    const hasOwnSubtitle = /[.:—\-–]\s*["“]?[A-Za-z]{3,}/.test(ln.trimmed);
    const { heading, endLineIndex } =
      hasOwnSubtitle || isFrontBackMatch
        ? { heading: ln.trimmed, endLineIndex: i }
        : attachOptionalSubtitle(lines, i, ln.trimmed, bookTitle, author);

    candidates.push({
      lineIndex: i,
      endLineIndex,
      heading,
      chapNum: isFrontBackMatch ? null : parseExplicitChapterNumber(ln.trimmed),
      charStart: ln.charStart,
      bodyStartChar: lines[endLineIndex].charEnd,
      isTocLike: looksLikeTocLineWithPageNum(ln.trimmed),
    });
    i = endLineIndex;
  }

  return candidates;
}

function detectRomanNumeralCandidates(
  lines: IndexedLine[],
  bookTitle?: string,
  author?: string,
  minMatches = 3,
): HeadingCandidate[] {
  const candidates: HeadingCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trimmed || !ln.blankBefore) continue;

    const titled = ln.trimmed.match(/^([IVXLCDM]{1,6})\s*[.:—\-–]\s+(["“]?[A-Z][^\n]{1,95})$/);
    if (titled) {
      const num = parseRomanNumeral(titled[1]);
      if (
        num !== null &&
        !isWrappedProseParagraphStart(lines, i) &&
        !isDialogueOrProseSentence(ln.trimmed, true) &&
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

  const validNums = candidates.map((c) => c.chapNum).filter((n): n is number => n !== null);
  const hasStart = validNums.includes(1) && validNums.includes(2);
  if (!hasStart || candidates.length < minMatches) {
    return [];
  }
  return candidates;
}

function detectNumberedCandidates(
  lines: IndexedLine[],
  bookTitle?: string,
  author?: string,
  minMatches = 3,
): HeadingCandidate[] {
  const candidates: HeadingCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trimmed || !ln.blankBefore) continue;

    // Pattern A: `1. The Big Secret...` or `1. "If You Want to Gather Honey..."`
    const titled = ln.trimmed.match(/^(\d{1,3})\s*[.:—\-–]\s+(["“]?[A-Z][^\n]{2,98})$/);
    if (titled) {
      const num = Number(titled[1]);
      if (
        num >= 1 &&
        num <= 200 &&
        !isWrappedProseParagraphStart(lines, i) &&
        !isDialogueOrProseSentence(ln.trimmed, true) &&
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

    // Pattern B: Standalone sequential number ("1", "2", "3") isolated by blank lines (optionally followed by subtitle!)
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

  const nums = candidates.map((c) => c.chapNum).filter((n): n is number => n !== null);
  if (!nums.includes(1) || !nums.includes(2) || candidates.length < minMatches) {
    return [];
  }
  return candidates;
}

function detectDescriptiveAllCapsCandidates(
  lines: IndexedLine[],
  bookTitle?: string,
  author?: string,
  minMatches = 3,
): HeadingCandidate[] {
  const candidates: HeadingCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trimmed || !ln.blankBefore || !ln.blankAfter) continue;
    if (ln.trimmed.length < 4 || ln.trimmed.length > 88) continue;
    if (isDialogueOrProseSentence(ln.trimmed, true)) continue;
    if (isBoilerplateTitle(ln.trimmed, bookTitle, author)) continue;

    const letters = ln.trimmed.match(/[A-Za-z]/g) || [];
    if (letters.length < 4) continue;
    const upperCount = letters.filter((ch) => ch === ch.toUpperCase()).length;
    if (upperCount / letters.length < 0.85) continue;

    if (parseRomanNumeral(ln.trimmed.replace(/\.$/, '')) !== null) continue;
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

  if (candidates.length < minMatches) return [];
  return candidates;
}

/**
 * Inside a scoped book Part container (where chapters may be purely descriptive Title-Case lines
 * without "Chapter" or numbers, e.g., `Do This and You'll Be Welcome Anywhere`), detect
 * consistent isolated Title-Case chapter headings cleanly without catching ordinary prose.
 */
function detectScopedTitleCaseCandidates(
  lines: IndexedLine[],
  bookTitle?: string,
  author?: string,
): HeadingCandidate[] {
  const candidates: HeadingCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.trimmed || !ln.blankBefore || !ln.blankAfter) continue;
    if (ln.trimmed.length < 8 || ln.trimmed.length > 96) continue;
    if (isDialogueOrProseSentence(ln.trimmed, true)) continue;
    if (isBoilerplateTitle(ln.trimmed, bookTitle, author)) continue;

    const words = ln.trimmed.replace(/^["“]|["”]$/g, '').split(/\s+/).filter(Boolean);
    if (words.length < 2 || words.length > 14) continue;
    // Check Title-Case ratio (most content words >= 4 chars start with an uppercase letter)
    const contentWords = words.filter((w) => w.replace(/[^A-Za-z]/g, '').length >= 4);
    if (contentWords.length < 2) continue;
    const capCount = contentWords.filter((w) => /^[A-Z]/.test(w.replace(/^["“'(]+/, ''))).length;
    if (capCount / contentWords.length < 0.75) continue;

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

  if (candidates.length < 2) return [];
  return candidates;
}

function extractRawSectionsByHeadingPatterns(
  cleanText: string,
  lines: IndexedLine[],
  totalWords: number,
  bookTitle?: string,
  author?: string,
  maxChapters = 200,
  options?: { scopedInsidePart?: boolean },
): RawExtractedSection[] {
  const minSeq = options?.scopedInsidePart ? 2 : 3;
  const explicit = detectExplicitPrefixedCandidates(lines, bookTitle, author);

  // If explicit matched BOTH macro Part headings AND >= 3 inner Chapter headings as siblings,
  // keep Parts alongside Chapters (do NOT throw away Parts here; recursive/flat Part attachment uses them!)
  const families: Array<{ name: string; priority: number; candidates: HeadingCandidate[] }> = [
    { name: 'explicit_prefix', priority: 4, candidates: explicit },
    {
      name: 'roman_numeral',
      priority: 3,
      candidates: detectRomanNumeralCandidates(lines, bookTitle, author, minSeq),
    },
    {
      name: 'numbered',
      priority: 2,
      candidates: detectNumberedCandidates(lines, bookTitle, author, minSeq),
    },
    {
      name: 'descriptive_all_caps',
      priority: 1,
      candidates: detectDescriptiveAllCapsCandidates(lines, bookTitle, author, minSeq),
    },
  ];

  if (options?.scopedInsidePart) {
    families.push({
      name: 'scoped_title_case',
      priority: 1,
      candidates: detectScopedTitleCaseCandidates(lines, bookTitle, author),
    });
  }

  const scored: Array<{ name: string; sections: RawExtractedSection[]; score: number }> = [];

  for (const fam of families) {
    if (fam.candidates.length < 2) continue;
    const sections = finalizeCandidatesIntoRawSections(
      fam.candidates,
      cleanText,
      totalWords,
      maxChapters,
      { allowRestartingNumbers: Boolean(options?.scopedInsidePart) },
    );
    if (sections.length < 2) continue;

    const extractedWords = sections.reduce((acc, c) => acc + countWords(c.content), 0);
    const coverage = extractedWords / Math.max(1, totalWords);
    const avgWords = extractedWords / sections.length;
    const maxChWords = Math.max(...sections.map((c) => countWords(c.content)));

    if (coverage < 0.48) continue;
    if (totalWords > 5000 && avgWords < 110 && fam.name !== 'explicit_prefix') continue;

    let score = coverage * 100 + fam.priority * 12;
    if (avgWords >= 220 && avgWords <= 9000) score += 18;
    if (maxChWords > 15_000) score -= 25;

    scored.push({ name: fam.name, sections, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.sections || [];
}

// ---------------------------------------------------------------------------
// Recursive Part / Subpart Container Inspection (Requirements 3 & 4!)
// ---------------------------------------------------------------------------

async function extractInnerChaptersFromPartSection(params: {
  part: RawExtractedSection;
  bookTitle?: string;
  author?: string;
  allowAiBoundaryDetection: boolean;
  maxChapters: number;
}): Promise<{
  innerSections: RawExtractedSection[];
  partOverviewText: string | null;
}> {
  const { part, bookTitle, author, allowAiBoundaryDetection, maxChapters } = params;
  const partWords = countWords(part.content);

  // 1. Try deeper HTML structure inside this Part's HTML slice (e.g. <h3> / <h4> / nested div.chapter)
  if (part.rawHtmlSlice && /<h[2-4]\b/i.test(part.rawHtmlSlice)) {
    const nestedHtml = extractRawSectionsFromHtmlHeadings(
      part.rawHtmlSlice,
      partWords,
      bookTitle,
      author,
      maxChapters,
      2,
    );
    if (nestedHtml.length >= 2) {
      const covered = nestedHtml.reduce((s, x) => s + countWords(x.content), 0);
      if (covered >= partWords * 0.55) {
        return { innerSections: nestedHtml, partOverviewText: null };
      }
    }
  }

  // 2. Inspect scoped plain text (preserving original line breaks from rawSlice when available!)
  const sourceText = part.rawSlice && part.rawSlice.trim().length > 50 ? part.rawSlice : part.content;
  const lines = buildIndexedLines(sourceText);

  const innerPatterns = extractRawSectionsByHeadingPatterns(
    sourceText,
    lines,
    partWords,
    bookTitle,
    author,
    maxChapters,
    { scopedInsidePart: true },
  );

  if (innerPatterns.length >= 2) {
    // Capture any substantive introductory text that appeared BEFORE the first inner chapter
    const firstChapterTitleNorm = normalizeForCompare(innerPatterns[0].title);
    const firstLine = lines.find((l) => {
      const n = normalizeForCompare(l.trimmed);
      return n && (n === firstChapterTitleNorm || firstChapterTitleNorm.startsWith(n));
    });
    const leadingText = firstLine
      ? cleanParagraphText(sourceText.slice(0, firstLine.charStart))
      : '';
    const partOverviewText = countWords(leadingText) >= 180 ? leadingText : null;
    return { innerSections: innerPatterns, partOverviewText };
  }

  // 3. Scoped AI boundary proposal ONLY for genuinely large strict Part/Subpart containers
  // (e.g. "Part One" with > 2,200 words where chapters had unusual/inconsistent formatting!)
  if (
    allowAiBoundaryDetection &&
    isStrictPartOrSubpartTitle(part.title) &&
    partWords >= 2200
  ) {
    const aiInner = await proposeChaptersWithAI({
      cleanText: sourceText,
      bookTitle: `${bookTitle || 'Book'} (${part.title})`,
      author,
      maxChapters,
    });
    if (aiInner.length >= 2) {
      return { innerSections: aiInner, partOverviewText: null };
    }
  }

  return { innerSections: [], partOverviewText: null };
}

/**
 * Recursively expands Book Parts & Subparts (up to depth 3) into their real inner chapters,
 * and converts flat sibling Part divider stubs (e.g. short "PART ONE" cover pages before sibling
 * chapters) into `parentPartTitle` metadata so Parts are NEVER counted as individual chapters!
 */
async function expandContainerPartsRecursively(params: {
  sections: RawExtractedSection[];
  bookTitle?: string;
  author?: string;
  allowAiBoundaryDetection: boolean;
  maxChapters: number;
  depth?: number;
}): Promise<RawExtractedSection[]> {
  const depth = params.depth ?? 0;
  if (depth > 3 || params.sections.length === 0) {
    return params.sections;
  }

  const expanded: RawExtractedSection[] = [];
  let activeSiblingPartTitle: string | null = null;

  for (let i = 0; i < params.sections.length; i++) {
    const sec = params.sections[i];
    const wc = countWords(sec.content);

    // Check if this section is a Part / Subpart / Book container
    if (isPartContainerTitle(sec.title)) {
      // Case A: Flat sibling Part divider stub (short title/epigraph page followed by sibling chapters)
      const nextSec = params.sections[i + 1];
      const nextIsChapterLike =
        nextSec && !isStrictPartOrSubpartTitle(nextSec.title) && countWords(nextSec.content) >= 120;

      if (isStrictPartOrSubpartTitle(sec.title) && wc < 360 && nextIsChapterLike) {
        activeSiblingPartTitle = sec.parentPartTitle
          ? `${sec.parentPartTitle} › ${sec.title}`
          : sec.title;
        // Preserve substantial Part overview prose (>180 words) as supplementary overview instead of deleting it
        if (wc >= 180) {
          expanded.push({
            title: `${sec.title} — Overview`,
            content: sec.content,
            rawSlice: sec.rawSlice,
            detectionMethod: sec.detectionMethod,
            parentPartTitle: activeSiblingPartTitle,
          });
        }
        continue;
      }

      // Case B: Recursive inspection INSIDE this Part container to discover nested chapters/subparts!
      const { innerSections, partOverviewText } = await extractInnerChaptersFromPartSection({
        part: sec,
        bookTitle: params.bookTitle,
        author: params.author,
        allowAiBoundaryDetection: params.allowAiBoundaryDetection,
        maxChapters: params.maxChapters,
      });

      if (innerSections.length >= 2) {
        const scopedPartLabel = sec.parentPartTitle
          ? `${sec.parentPartTitle} › ${sec.title}`
          : sec.title;

        if (partOverviewText) {
          expanded.push({
            title: `${sec.title} — Overview`,
            content: partOverviewText,
            detectionMethod: sec.detectionMethod,
            parentPartTitle: scopedPartLabel,
          });
        }

        const taggedChildren: RawExtractedSection[] = innerSections.map((child) => ({
          ...child,
          parentPartTitle: scopedPartLabel,
        }));

        // Recurse one more level in case this Part contained Subparts (e.g. Part I -> Section A -> Chapters)
        const deepChildren = await expandContainerPartsRecursively({
          sections: taggedChildren,
          bookTitle: params.bookTitle,
          author: params.author,
          allowAiBoundaryDetection: params.allowAiBoundaryDetection,
          maxChapters: params.maxChapters,
          depth: depth + 1,
        });

        expanded.push(...deepChildren);
        activeSiblingPartTitle = null;
        continue;
      }

      // Case C: Part container had NO inner chapters found (e.g., Marcus Aurelius's "THE SECOND BOOK" in Meditations).
      // Keep it cleanly intact — never discard real book content!
      expanded.push({
        ...sec,
        parentPartTitle: sec.parentPartTitle ?? activeSiblingPartTitle,
      });
      continue;
    }

    // Regular section (attach active sibling Part title if preceded by a flat Part cover page!)
    expanded.push({
      ...sec,
      parentPartTitle: sec.parentPartTitle ?? activeSiblingPartTitle,
    });
  }

  return expanded.slice(0, params.maxChapters);
}

// ---------------------------------------------------------------------------
// Stage 3: AI Boundary Proposal (Verbatim Slicing by Paragraph Index!)
// ---------------------------------------------------------------------------

async function proposeChaptersWithAI(params: {
  cleanText: string;
  bookTitle?: string;
  author?: string;
  maxChapters: number;
}): Promise<RawExtractedSection[]> {
  const paragraphs = cleanParagraphText(params.cleanText)
    .split('\n\n')
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length < 8) return [];
  const totalWords = countWords(params.cleanText);
  if (totalWords < 1800) return [];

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
Your job is to inspect an outline map of indexed paragraphs from a book (or book part) and identify genuine chapter boundaries (or, if no explicit chapter titles exist, major logical thematic divisions).

STRICT RULES:
1. Preserve original book order — startParagraphIndex values MUST be strictly ascending integers from the provided [P#] indices.
2. NEVER split ordinary paragraphs, dialogue exchanges, or minor sub-headings into separate chapters.
3. NEVER invent text or summarize. Return only exact starting paragraph indices and faithful titles.
4. Distinguish actual chapters from Part headers, prefaces, or copyright pages — focus on real chapters.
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

    const sections: RawExtractedSection[] = [];
    for (let i = 0; i < validBoundaries.length && sections.length < params.maxChapters; i++) {
      const start = validBoundaries[i].idx;
      const end = i + 1 < validBoundaries.length ? validBoundaries[i + 1].idx : paragraphs.length;
      const rawSlice = paragraphs.slice(start, end).join('\n\n');
      const body = stripLeadingDuplicateHeading(rawSlice, validBoundaries[i].title);
      if (countWords(body) < 100) continue;
      sections.push({
        title: validBoundaries[i].title,
        content: body,
        detectionMethod: 'ai_boundary',
      });
    }

    const extractedWords = sections.reduce((acc, c) => acc + countWords(c.content), 0);
    if (sections.length < 2 || extractedWords < totalWords * 0.55) {
      return [];
    }

    return sections;
  } catch (err: any) {
    console.warn(`[chapterExtraction] AI boundary detection skipped/failed: ${err?.message || err}`);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Stage 5: 3-Tier Content Classification + Confidence & Non-Deletion Guard
// ---------------------------------------------------------------------------

interface PreliminaryClassified {
  section: RawExtractedSection;
  contentClass: SectionContentClass;
  sectionKind: SectionKind;
  confidence: ClassificationConfidence;
  reason: string;
  isNumberedMainChapter: boolean;
}

function isMainChapterAnchorHeading(sec: RawExtractedSection): boolean {
  if (sec.parentPartTitle && !/\boverview$/i.test(sec.title)) {
    return true;
  }
  const t = sec.title.trim();
  if (/^(?:CHAPTER|CHAP\.?)\s+(?:[IVXLCDM]{1,7}|\d{1,3}|ONE|TWO|THREE|FIRST|SECOND)\b/i.test(t)) {
    return true;
  }
  if (/^(?:THE\s+|HIS\s+)?(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH)\s+(?:BOOK|CHAPTER)\b/i.test(t)) {
    return true;
  }
  if (/^(?:BOOK|LETTER|CANTO|STAVE|LESSON|PRINCIPLE|RULE|LAW)\s+(?:[IVXLCDM]{1,6}|\d{1,3}|ONE|TWO|FIRST)\b/i.test(t)) {
    return true;
  }
  // Standalone Roman numeral chapter (e.g. "I.", "II.", "III." in Pride & Prejudice)
  if (/^[IVXLCDM]{1,6}\.?(?:\s*[.:—\-–]\s+.+)?$/.test(t) && parseRomanNumeral(t.split(/[\s.:—\-–]/)[0]) !== null) {
    return true;
  }
  // Numbered chapter (e.g. "1. Title", "2. Title")
  if (/^\d{1,3}\s*[.:—\-–]\s+.+/.test(t)) {
    return true;
  }
  return false;
}

function isNumberOneChapterHeading(sec: RawExtractedSection): boolean {
  const t = sec.title.trim();
  // Chapter 1 inside Part One (e.g. "1. If You Want to Gather Honey...")
  if (sec.parentPartTitle && !/\boverview$/i.test(sec.title)) {
    return true;
  }
  if (/^(?:CHAPTER|CHAP\.?|BOOK|LETTER|CANTO|STAVE|LESSON)\s+(?:I\b|1\b|ONE\b|FIRST\b)/i.test(t)) {
    return true;
  }
  if (/^(?:THE\s+|HIS\s+)?FIRST\s+(?:BOOK|CHAPTER)\b/i.test(t)) {
    return true;
  }
  if (/^(?:I|1)\s*(?:[.:—\-–]|$)/.test(t)) {
    return true;
  }
  return false;
}

async function assistAmbiguousClassificationWithAI(params: {
  items: PreliminaryClassified[];
  bookTitle?: string;
  author?: string;
}): Promise<void> {
  const ambiguousIndices = params.items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => item.confidence === 'low');

  if (ambiguousIndices.length === 0) return;

  const summaryList = params.items.map((it, idx) => {
    const snippet = it.section.content.slice(0, 220).replace(/\n/g, ' ');
    const mark = it.confidence === 'low' ? ' [AMBIGUOUS]' : ` [current=${it.contentClass}]`;
    return `[${idx}]${mark} "${it.section.title}" (${countWords(it.section.content)} words): ${snippet}...`;
  });

  const systemPrompt = `You classify ambiguous sections of a book for Book2Play into:
- "main_chapter": core educational/narrative chapters of the book
- "supplementary": prefaces, forewords, introductions, author's notes, preliminary reading guides, prologues, epilogues, appendices
- "non_essential_publication": ONLY copyright pages, publisher imprints, legal notices, Gutenberg licensing, TOC, index

CRITICAL RULE: Never discard meaningful educational content! If a section teaches real ideas from the book, classify it as "main_chapter" (or "supplementary" if it is strictly preliminary front/back matter). Never label substantive book prose as "non_essential_publication".

Return ONLY valid JSON:
{
  "decisions": [
    {
      "index": number,
      "contentClass": "main_chapter" | "supplementary" | "non_essential_publication",
      "sectionKind": "chapter" | "descriptive_chapter" | "preface" | "foreword" | "introduction" | "authors_note" | "preliminary_guide" | "appendix" | "supplementary_other" | "copyright" | "publisher_info",
      "confidence": "high" | "medium" | "low",
      "reason": "short human-readable explanation"
    }
  ]
}`;

  const userPrompt = `Book: ${params.bookTitle || 'Unknown'} by ${params.author || 'Unknown'}
Classify ONLY the sections marked [AMBIGUOUS]:
${summaryList.join('\n')}`;

  try {
    const rawJson = await generateGeminiJsonContent({
      systemPrompt,
      userPrompt,
      temperature: 0.1,
      maxOutputTokens: 1024,
      callerLabel: 'chapterClassificationAI',
    });

    const parsed = JSON.parse(rawJson) as {
      decisions?: Array<{
        index?: number;
        contentClass?: SectionContentClass;
        sectionKind?: SectionKind;
        confidence?: ClassificationConfidence;
        reason?: string;
      }>;
    };

    for (const d of parsed.decisions || []) {
      const idx = Number(d.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= params.items.length) continue;
      const target = params.items[idx];
      if (target.confidence !== 'low') continue;

      const wc = countWords(target.section.content);
      let nextClass = d.contentClass || target.contentClass;
      let nextKind = d.sectionKind || target.sectionKind;
      let nextReason = String(d.reason || '').trim() || target.reason;
      const nextConf = d.confidence || 'medium';

      // HARD NON-DELETION GUARD (Requirement 9): AI can NEVER discard meaningful educational content!
      if (nextClass === 'non_essential_publication' && wc >= 450) {
        const pubCheck = detectNonEssentialPublication(target.section.title, target.section.content);
        if (!pubCheck) {
          nextClass = 'supplementary';
          nextKind = 'supplementary_other';
          nextReason = `Preserved as supplementary (safety guard prevented discarding ${wc}-word educational content).`;
        }
      }

      // Confidence fallback (Requirement 10): if AI itself is low confidence, keep safely in main_chapter!
      if (nextConf === 'low') {
        target.contentClass = 'main_chapter';
        target.sectionKind = 'descriptive_chapter';
        target.confidence = 'low';
        target.reason = `Kept in main chapters (conservative fallback — low classification confidence for "${target.section.title}").`;
      } else {
        target.contentClass = nextClass;
        target.sectionKind = nextKind;
        target.confidence = nextConf;
        target.reason = nextReason;
      }
    }
  } catch (err: any) {
    console.warn(`[chapterClassification] AI assist skipped/failed: ${err?.message || err}`);
    // Human-readable conservative fallback: keep uncertain sections as main chapters!
    for (const { item } of ambiguousIndices) {
      item.contentClass = 'main_chapter';
      item.reason = `Kept in main chapters (conservative fallback — unable to confirm supplementary status for "${item.section.title}").`;
    }
  }
}

async function classifyRawSections(params: {
  rawSections: RawExtractedSection[];
  bookTitle?: string;
  author?: string;
  allowAiClassification: boolean;
  maxChapters: number;
}): Promise<{
  chapters: ExtractedChapter[];
  supplementarySections: ExtractedChapter[];
  excludedPublicationSections: ExcludedPublicationSection[];
}> {
  const total = params.rawSections.length;

  // Pass 1: Deterministic classification for each section
  const items: PreliminaryClassified[] = params.rawSections.map((sec, idx) => {
    const wc = countWords(sec.content);

    // 1. Check Non-Essential Publication Material (copyright, publisher, Gutenberg license, TOC, index, etc.)
    const nonEssential = detectNonEssentialPublication(
      sec.title,
      sec.content,
      params.bookTitle,
      params.author,
      { index: idx, total },
    );
    // Hard guard: never drop a >2500w section unless explicitly back-matter reference/license
    if (
      nonEssential &&
      (wc < 2500 ||
        nonEssential.kind === 'gutenberg_license' ||
        nonEssential.kind === 'back_matter_meta' ||
        nonEssential.kind === 'table_of_contents')
    ) {
      return {
        section: sec,
        contentClass: 'non_essential_publication',
        sectionKind: nonEssential.kind,
        confidence: 'high',
        reason: nonEssential.reason,
        isNumberedMainChapter: false,
      };
    }

    // 2. Check Part Overview sections created during recursive part expansion
    if (sec.parentPartTitle && /\s—\sOverview$/i.test(sec.title)) {
      return {
        section: sec,
        contentClass: 'supplementary',
        sectionKind: 'introduction',
        confidence: 'high',
        reason: `Part overview text preserved under supplementary material ("${sec.title}").`,
        isNumberedMainChapter: false,
      };
    }

    // 3. Check Explicit Supplementary headings (Preface, Foreword, Introduction, Author's Note, Reading Guide, etc.)
    const explicitSupp = detectExplicitSupplementaryKind(sec.title);
    if (explicitSupp) {
      return {
        section: sec,
        contentClass: 'supplementary',
        sectionKind: explicitSupp.kind,
        confidence: explicitSupp.confidence,
        reason: explicitSupp.reason,
        isNumberedMainChapter: false,
      };
    }

    // 4. Explicit main chapter / numbered / part-expanded chapter
    const isNumberedMain = isMainChapterAnchorHeading(sec);
    if (isNumberedMain) {
      const kind: SectionKind = isPartContainerTitle(sec.title)
        ? 'part_as_chapter'
        : 'numbered_chapter';
      return {
        section: sec,
        contentClass: 'main_chapter',
        sectionKind: kind,
        confidence: 'high',
        reason: sec.parentPartTitle
          ? `Main chapter extracted inside ${sec.parentPartTitle}.`
          : `Identified as main chapter ("${sec.title}").`,
        isNumberedMainChapter: true,
      };
    }

    // 5. Fallback continuous work
    if (sec.detectionMethod === 'fallback_single_work' || sec.detectionMethod === 'fallback_thematic' || sec.detectionMethod === 'ai_boundary') {
      return {
        section: sec,
        contentClass: 'main_chapter',
        sectionKind: sec.detectionMethod === 'fallback_single_work' ? 'complete_work' : 'chapter',
        confidence: 'medium',
        reason:
          sec.detectionMethod === 'ai_boundary'
            ? `Main chapter identified via structural analysis ("${sec.title}").`
            : `Main content preserved intact ("${sec.title}").`,
        isNumberedMainChapter: false,
      };
    }

    // 6. Descriptive unnumbered section (could be a descriptive chapter like "Thought and Character",
    //    OR a scholarly front-matter essay before Chapter 1, OR an ambiguous front section)
    const looksSomewhatPreliminary =
      idx <= 2 &&
      /\b(?:note|story|why|how to|guide|suggestion|background|acknowledg|about|edition|origin|overview)\b/i.test(
        sec.title,
      );

    return {
      section: sec,
      contentClass: 'main_chapter',
      sectionKind: 'descriptive_chapter',
      confidence: looksSomewhatPreliminary ? 'low' : 'medium',
      reason: looksSomewhatPreliminary
        ? `Ambiguous front-matter title ("${sec.title}"); awaiting classification check.`
        : `Descriptive chapter heading preserved as main chapter ("${sec.title}").`,
      isNumberedMainChapter: false,
    };
  });

  // Pass 2: Positional front-matter & back-matter separation around numbered main chapters!
  // If the book has >= 3 clear numbered/part-expanded main chapters starting at Chapter 1 (at index > 0):
  // - Any unnumbered front-matter essays strictly BEFORE Chapter 1 (e.g., Giles's commentary essays in Art of War,
  //   Machiavelli biography essays in The Prince) become `supplementary` (preserved, NOT deleted!).
  // - Any unnumbered back-matter biographical/historical sketch strictly AFTER the final numbered chapter
  //   in a >= 5-chapter numbered book (e.g., "The Life of Castruccio Castracani" after Ch XXVI of The Prince)
  //   becomes `supplementary` (`appendix`).
  const numberedMainIndices = items
    .map((it, idx) => ({ it, idx }))
    .filter(({ it }) => it.contentClass === 'main_chapter' && it.isNumberedMainChapter);

  if (numberedMainIndices.length >= 3) {
    const firstCh1Entry =
      numberedMainIndices.find(({ it }) => isNumberOneChapterHeading(it.section)) ||
      numberedMainIndices[0];
    const firstMainIdx = firstCh1Entry.idx;

    for (let i = 0; i < firstMainIdx; i++) {
      const it = items[i];
      if (it.contentClass === 'main_chapter' && !it.isNumberedMainChapter) {
        it.contentClass = 'supplementary';
        it.sectionKind = 'supplementary_other';
        it.confidence = 'high';
        it.reason = `Front-matter section appearing before the first main chapter ("${firstCh1Entry.it.section.title}").`;
      }
    }

    if (numberedMainIndices.length >= 5) {
      const lastMainIdx = numberedMainIndices[numberedMainIndices.length - 1].idx;
      for (let i = lastMainIdx + 1; i < items.length; i++) {
        const it = items[i];
        if (it.contentClass === 'main_chapter' && !it.isNumberedMainChapter) {
          it.contentClass = 'supplementary';
          it.sectionKind = 'appendix';
          it.confidence = 'medium';
          it.reason = `Back-matter section appearing after the final numbered chapter ("${numberedMainIndices[numberedMainIndices.length - 1].it.section.title}").`;
        }
      }
    }
  }

  // Pass 3: AI assist ONLY for genuinely ambiguous ('low' confidence) front/back sections
  if (params.allowAiClassification) {
    await assistAmbiguousClassificationWithAI({
      items,
      bookTitle: params.bookTitle,
      author: params.author,
    });
  } else {
    // Human-readable conservative fallback when AI classification is disabled
    for (const it of items) {
      if (it.confidence === 'low') {
        it.contentClass = 'main_chapter';
        it.reason = `Kept in main chapters (conservative fallback — low classification confidence for "${it.section.title}").`;
      }
    }
  }

  // Pass 4: Safety Guard (Requirement 9) — NEVER allow main chapters to end up empty if substantive content exists!
  const hasAnyMain = items.some((it) => it.contentClass === 'main_chapter');
  if (!hasAnyMain) {
    for (const it of items) {
      if (it.contentClass === 'supplementary') {
        it.contentClass = 'main_chapter';
        it.sectionKind = 'complete_work';
        it.confidence = 'low';
        it.reason = `Preserved in main chapters because no separate numbered chapters were identified ("${it.section.title}").`;
      }
    }
  }

  // Partition into final clean outputs preserving 100% original wording & exact book order
  const chapters: ExtractedChapter[] = [];
  const supplementarySections: ExtractedChapter[] = [];
  const excludedPublicationSections: ExcludedPublicationSection[] = [];

  for (const it of items) {
    if (it.contentClass === 'non_essential_publication') {
      excludedPublicationSections.push({
        title: it.section.title,
        sectionKind: it.sectionKind,
        wordCount: countWords(it.section.content),
        reason: it.reason,
      });
      continue;
    }

    if (it.contentClass === 'supplementary') {
      supplementarySections.push(
        buildChapterObject({
          idPrefix: 'supp',
          number: supplementarySections.length + 1,
          title: it.section.title,
          content: it.section.content,
          detectionMethod: it.section.detectionMethod,
          contentClass: 'supplementary',
          sectionKind: it.sectionKind,
          parentPartTitle: it.section.parentPartTitle,
          classificationConfidence: it.confidence,
          classificationReason: it.reason,
        }),
      );
      continue;
    }

    if (chapters.length < params.maxChapters) {
      chapters.push(
        buildChapterObject({
          idPrefix: 'ch',
          number: chapters.length + 1,
          title: it.section.title,
          content: it.section.content,
          detectionMethod: it.section.detectionMethod,
          contentClass: 'main_chapter',
          sectionKind: it.sectionKind,
          parentPartTitle: it.section.parentPartTitle,
          classificationConfidence: it.confidence,
          classificationReason: it.reason,
        }),
      );
    }
  }

  return { chapters, supplementarySections, excludedPublicationSections };
}

// ---------------------------------------------------------------------------
// Confidence Evaluator & Principled Fallbacks
// ---------------------------------------------------------------------------

function evaluateRawSectionsConfidence(
  sections: RawExtractedSection[],
  totalWords: number,
): { confidence: 'high' | 'medium' | 'low'; warnings: string[] } {
  const warnings: string[] = [];
  if (sections.length === 0) {
    return { confidence: 'low', warnings: ['No chapters detected yet.'] };
  }

  const extractedWords = sections.reduce((acc, c) => acc + countWords(c.content), 0);
  const coverage = extractedWords / Math.max(1, totalWords);
  const maxChapterWords = Math.max(...sections.map((c) => countWords(c.content)));

  if (coverage < 0.65) {
    warnings.push(`Low text coverage (${Math.round(coverage * 100)}%).`);
  }
  if (totalWords >= 4500 && sections.length === 1) {
    warnings.push(`Long book (${totalWords} words) currently collapsed into 1 section.`);
    return { confidence: 'low', warnings };
  }
  if (totalWords >= 12_000 && maxChapterWords > 14_000 && sections.length <= 3) {
    warnings.push(`Suspiciously large section (${maxChapterWords} words) may contain merged chapters.`);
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

function extractViaAuthorialDividersFallback(
  cleanText: string,
  totalWords: number,
  maxChapters: number,
): RawExtractedSection[] {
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

  return parts.map((body, idx) => ({
    title: `Section ${idx + 1}`,
    content: body,
    detectionMethod: 'fallback_thematic',
  }));
}

function buildSingleWorkFallback(cleanText: string, bookTitle?: string): RawExtractedSection[] {
  const body = cleanParagraphText(cleanText);
  if (!body) return [];
  return [
    {
      title: bookTitle?.trim() || 'Complete Work',
      content: body,
      detectionMethod: 'fallback_single_work',
    },
  ];
}

// ---------------------------------------------------------------------------
// Main Entry Point: Inspect -> Structural -> TOC/Patterns -> Recursive Parts -> Classify!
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
  const allowAI = input.allowAiBoundaryDetection !== false;
  const inspection = inspectBookStructure(input);

  const state: {
    raw: RawExtractedSection[];
    confidence: 'high' | 'medium' | 'low';
    warnings: string[];
  } = {
    raw: [],
    confidence: 'low',
    warnings: [],
  };
  let plainTextFromHtml = '';

  const considerCandidate = (
    sections: RawExtractedSection[],
    totalWords: number,
  ): boolean => {
    if (sections.length < 2) return false;
    const evalRes = evaluateRawSectionsConfidence(sections, totalWords);
    if (evalRes.confidence === 'high') {
      state.raw = sections;
      state.confidence = 'high';
      state.warnings = evalRes.warnings;
      return true;
    }
    if (
      state.raw.length === 0 ||
      (state.confidence === 'low' && evalRes.confidence !== 'low') ||
      sections.length > state.raw.length
    ) {
      state.raw = sections;
      state.confidence = evalRes.confidence;
      state.warnings = evalRes.warnings;
    }
    return false;
  };

  // Stage 1A: Pre-structured EPUB sections
  if (input.epubSections && input.epubSections.length >= 2) {
    const epubRaw: RawExtractedSection[] = input.epubSections
      .map((s) => ({
        title: s.title.trim(),
        content: stripLeadingDuplicateHeading(cleanParagraphText(s.content), s.title),
        rawSlice: s.content,
        detectionMethod: s.detectionMethod || ('epub_toc' as ChapterDetectionMethod),
        parentPartTitle: s.parentPartTitle ?? null,
      }))
      .filter((s) => countWords(s.content) >= 35 || isStrictPartOrSubpartTitle(s.title))
      .slice(0, maxChapters);

    if (epubRaw.length >= 2) {
      considerCandidate(epubRaw, inspection.totalWords);
    }
  }

  // Stage 1B: HTML structural extraction
  if (state.confidence !== 'high' && input.rawHtml && inspection.hasHtmlMarkup) {
    const htmlRes = extractRawSectionsFromHtml(
      input.rawHtml,
      input.bookTitle,
      input.author,
      maxChapters,
    );
    plainTextFromHtml = htmlRes.plainTextFallback;
    if (htmlRes.sections.length >= 2) {
      considerCandidate(htmlRes.sections, inspection.totalWords);
    }
  }

  // Stage 1C: Hierarchical PDF Outline extraction
  if (
    state.confidence !== 'high' &&
    input.pdfOutline &&
    input.pdfOutline.length >= 2 &&
    input.pdfPages &&
    input.pdfPages.length > 0
  ) {
    const pdfRaw = extractRawSectionsFromPdfOutline(
      input.pdfOutline,
      input.pdfPages,
      input.bookTitle,
      input.author,
      maxChapters,
    );
    if (pdfRaw.length >= 2) {
      considerCandidate(pdfRaw, inspection.totalWords);
    }
  }

  const cleanText = input.rawText
    ? stripGutenbergBoilerplate(input.rawText)
    : plainTextFromHtml ||
      (input.pdfPages ? input.pdfPages.join('\n\n') : '') ||
      (input.epubSections || []).map((s) => s.content).join('\n\n');

  const effectiveTotalWords = Math.max(inspection.totalWords, countWords(cleanText));

  // Stage 2A & 2B: TOC-Anchored & Multi-Pattern Heading Detection
  if (state.confidence !== 'high') {
    const lines = buildIndexedLines(cleanText);
    const tocRaw = extractRawSectionsViaTocAnchors(
      cleanText,
      lines,
      effectiveTotalWords,
      input.bookTitle,
      input.author,
      maxChapters,
    );
    const patternRaw = extractRawSectionsByHeadingPatterns(
      cleanText,
      lines,
      effectiveTotalWords,
      input.bookTitle,
      input.author,
      maxChapters,
    );

    const stage2Candidates: Array<{
      sections: RawExtractedSection[];
      confidence: 'high' | 'medium' | 'low';
      warnings: string[];
      score: number;
    }> = [];

    for (const [secs, baseBonus] of [
      [tocRaw, 12],
      [patternRaw, 10],
    ] as const) {
      if (secs.length < 2) continue;
      const evalRes = evaluateRawSectionsConfidence(secs, effectiveTotalWords);
      const extractedWords = secs.reduce((s, c) => s + countWords(c.content), 0);
      const coverage = extractedWords / Math.max(1, effectiveTotalWords);
      const maxChWords = Math.max(...secs.map((c) => countWords(c.content)));
      let score = coverage * 100 + baseBonus + Math.min(20, secs.length * 1.5);
      if (evalRes.confidence === 'high') score += 20;
      if (evalRes.confidence === 'low') score -= 35;
      if (maxChWords > 14_000) score -= 20;
      stage2Candidates.push({
        sections: secs,
        confidence: evalRes.confidence,
        warnings: evalRes.warnings,
        score,
      });
    }

    stage2Candidates.sort((a, b) => b.score - a.score);
    const bestS2 = stage2Candidates[0];
    if (bestS2) {
      if (bestS2.confidence === 'high') {
        state.raw = bestS2.sections;
        state.confidence = 'high';
        state.warnings = bestS2.warnings;
      } else if (
        state.raw.length === 0 ||
        (state.confidence === 'low' && bestS2.confidence !== 'low') ||
        bestS2.sections.length > state.raw.length
      ) {
        state.raw = bestS2.sections;
        state.confidence = bestS2.confidence;
        state.warnings = bestS2.warnings;
      }
    }
  }

  // Stage 2C: Recursively expand Book Parts & Subparts BEFORE checking if whole-book AI is needed!
  if (state.raw.length >= 2) {
    state.raw = await expandContainerPartsRecursively({
      sections: state.raw,
      bookTitle: input.bookTitle,
      author: input.author,
      allowAiBoundaryDetection: allowAI,
      maxChapters,
    });
    const reEval = evaluateRawSectionsConfidence(state.raw, effectiveTotalWords);
    state.confidence = reEval.confidence;
    state.warnings = reEval.warnings;
  }

  // Stage 3: Whole-book AI Boundary Proposal ONLY when Stages 1–2 still have low confidence
  if ((state.raw.length < 2 || state.confidence === 'low') && allowAI) {
    const aiSections = await proposeChaptersWithAI({
      cleanText,
      bookTitle: input.bookTitle,
      author: input.author,
      maxChapters,
    });
    if (aiSections.length >= 2) {
      state.raw = aiSections;
      const evalRes = evaluateRawSectionsConfidence(aiSections, effectiveTotalWords);
      state.confidence = evalRes.confidence === 'low' ? 'medium' : evalRes.confidence;
      state.warnings = evalRes.warnings;
    }
  }

  // Stage 4: Principled Fallback (Authorial Dividers -> Intact Single Work; NEVER arbitrary 900-word slicing!)
  if (state.raw.length === 0) {
    const dividerSections = extractViaAuthorialDividersFallback(
      cleanText,
      effectiveTotalWords,
      maxChapters,
    );
    if (dividerSections.length >= 2) {
      state.raw = dividerSections;
      state.confidence = 'medium';
      state.warnings = ['Book had no explicit chapter headings; split at authorial section dividers.'];
    } else {
      state.raw = buildSingleWorkFallback(cleanText, input.bookTitle);
      state.confidence = 'medium';
      state.warnings = ['No explicit chapter structure found; preserved as a single continuous work.'];
    }
  }

  // Stage 5: 3-Tier Content Classification (Main Chapters vs Supplementary Material vs Non-Essential Publication)
  const classified = await classifyRawSections({
    rawSections: state.raw,
    bookTitle: input.bookTitle,
    author: input.author,
    allowAiClassification: allowAI,
    maxChapters,
  });

  const primaryDetectionMethod: ChapterDetectionMethod =
    classified.chapters[0]?.detectionMethod ||
    classified.supplementarySections[0]?.detectionMethod ||
    'fallback_single_work';

  return {
    chapters: classified.chapters,
    supplementarySections: classified.supplementarySections,
    excludedPublicationSections: classified.excludedPublicationSections,
    primaryDetectionMethod,
    inspection: { ...inspection, totalWords: effectiveTotalWords },
    confidence: state.confidence,
    warnings: state.warnings,
  };
}

/**
 * Synchronous deterministic extraction + classification (no AI calls, zero arbitrary word-count splitting).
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

  let raw = extractRawSectionsViaTocAnchors(
    cleanText,
    lines,
    totalWords,
    bookTitle,
    author,
    maxChapters,
  );
  if (raw.length < 2) {
    raw = extractRawSectionsByHeadingPatterns(
      cleanText,
      lines,
      totalWords,
      bookTitle,
      author,
      maxChapters,
    );
  }
  if (raw.length < 2) {
    raw = extractViaAuthorialDividersFallback(cleanText, totalWords, maxChapters);
  }
  if (raw.length === 0) {
    raw = buildSingleWorkFallback(cleanText, bookTitle);
  }

  // Lightweight deterministic classification synchronously (filters copyright/prefaces cleanly)
  const mainOut: ExtractedChapter[] = [];
  const suppOut: ExtractedChapter[] = [];

  for (let i = 0; i < raw.length; i++) {
    const sec = raw[i];
    const pub = detectNonEssentialPublication(sec.title, sec.content, bookTitle, author, {
      index: i,
      total: raw.length,
    });
    if (pub && countWords(sec.content) < 2500) continue;

    const supp = detectExplicitSupplementaryKind(sec.title);
    if (supp) {
      suppOut.push(
        buildChapterObject({
          idPrefix: 'supp',
          number: suppOut.length + 1,
          title: sec.title,
          content: sec.content,
          detectionMethod: sec.detectionMethod,
          contentClass: 'supplementary',
          sectionKind: supp.kind,
          classificationConfidence: supp.confidence,
          classificationReason: supp.reason,
        }),
      );
      continue;
    }

    mainOut.push(
      buildChapterObject({
        idPrefix: 'ch',
        number: mainOut.length + 1,
        title: sec.title,
        content: sec.content,
        detectionMethod: sec.detectionMethod,
        contentClass: 'main_chapter',
        sectionKind: isMainChapterAnchorHeading(sec) ? 'numbered_chapter' : 'descriptive_chapter',
        classificationConfidence: 'medium',
        classificationReason: `Extracted main chapter ("${sec.title}").`,
      }),
    );
  }

  return mainOut.length > 0 ? mainOut : suppOut;
}
