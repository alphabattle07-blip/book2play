import crypto from 'node:crypto';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';
import {
  AccessScope,
  AssetAccessPolicy,
  batchFetchChapterAssetCandidates,
  computeChapterContentHash,
  computeFullBookManifestHash,
  computeNormalizedChapterTextHash,
  findVerifiedFullBookVideo,
  getCurrentConfigVersion,
  markAssetStatus,
  sha256Hex,
} from './assetRegistryService.js';
import { createPlaybackUrlForAsset, verifyObjectExists } from './storageService.js';

export type BookSourceType =
  | 'PUBLIC_DOMAIN'
  | 'LICENSED_CANONICAL'
  | 'PARTNER_PERMITTED'
  | 'USER_PRIVATE';

export type ImportMatchStatus =
  | 'EXACT_CANONICAL_REUSE'
  | 'PARTIAL_CHAPTER_REUSE'
  | 'SEPARATE_EDITION'
  | 'NEW_CANONICAL'
  | 'PRIVATE_UPLOAD';

export type ChapterDetectionMethod =
  | 'epub_toc'
  | 'html_structure'
  | 'pdf_outline'
  | 'toc_anchored'
  | 'heading_pattern'
  | 'ai_boundary'
  | 'fallback_thematic'
  | 'fallback_single_work';

export type SectionContentClass =
  | 'main_chapter'
  | 'supplementary'
  | 'non_essential_publication';

export type SectionKind =
  | 'chapter'
  | 'numbered_chapter'
  | 'descriptive_chapter'
  | 'part_as_chapter'
  | 'complete_work'
  | 'preface'
  | 'foreword'
  | 'introduction'
  | 'authors_note'
  | 'preliminary_guide'
  | 'prologue'
  | 'epilogue'
  | 'afterword'
  | 'appendix'
  | 'supplementary_other'
  | 'copyright'
  | 'publisher_info'
  | 'gutenberg_license'
  | 'table_of_contents'
  | 'front_matter_meta'
  | 'back_matter_meta';

export type ClassificationConfidence = 'high' | 'medium' | 'low';

export interface ImportChapterInput {
  id: string;
  number: number;
  title: string;
  content: string;
  wordCount?: number;
  preview?: string;
  detectionMethod?: ChapterDetectionMethod;
  contentClass?: SectionContentClass;
  sectionKind?: SectionKind;
  parentPartTitle?: string | null;
  classificationConfidence?: ClassificationConfidence;
  classificationReason?: string;
}

export interface ImportBookToCentralLibraryInput {
  userId: string;
  title: string;
  author: string;
  isbn?: string | null;
  publisher?: string | null;
  editionLabel?: string | null;
  language?: string | null;
  category?: string | null;
  synopsis?: string | null;
  sourceType: BookSourceType;
  licenseType?: string | null;
  sourceDocumentHash?: string | null;
  privateFileKey?: string | null;
  pageCount?: number;
  chapters: ImportChapterInput[];
  supplementarySections?: ImportChapterInput[];
  preferredBookId?: string;
  configVersionOverride?: string;
  forceSeparateEdition?: boolean;
}

export interface CanonicalChapterRecord {
  canonicalBookId: string;
  chapterId: string;
  chapterOrder: number;
  title: string;
  normalizedTextHash: string;
  wordCount: number;
  preview: string;
  content: string;
  detectionMethod: ChapterDetectionMethod;
  contentClass: SectionContentClass;
  sectionKind: SectionKind;
  parentPartTitle: string | null;
  classificationConfidence: ClassificationConfidence;
  classificationReason: string;
  accessScope: AccessScope;
  reusePermitted: boolean;
  ownerUserId: string | null;
}

export interface CanonicalBookRecord {
  id: string;
  title: string;
  author: string;
  isbn: string | null;
  publisher: string | null;
  editionLabel: string | null;
  language: string;
  category: string;
  synopsis: string;
  sourceType: BookSourceType;
  licenseType: string;
  accessScope: AccessScope;
  reusePermitted: boolean;
  ownerUserId: string | null;
  sourceDocumentHash: string | null;
  normalizedTextHash: string;
  chapterStructureHash: string;
  chapterCount: number;
  pageCount: number;
  processingStatus: string;
  configVersion: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChapterAvailabilitySummary {
  chapterId: string;
  chapterOrder: number;
  title: string;
  normalizedTextHash: string;
  videoReady: boolean;
  videoAssetId?: string;
  videoPlaybackUrl?: string;
  manifestReady: boolean;
  audioReady: boolean;
  reusedFromBookId?: string;
  missingObjectDetected: boolean;
}

export interface BookReuseAvailabilityReport {
  canonicalBookId: string;
  totalChapters: number;
  readyChapterVideos: number;
  partialAssetChapters: number;
  missingChapters: number;
  fullBookVideoReady: boolean;
  fullBookVideoAssetId?: string;
  fullBookVideoUrl?: string;
  chapters: ChapterAvailabilitySummary[];
}

export interface ImportBookResult {
  canonicalBook: CanonicalBookRecord;
  chapters: CanonicalChapterRecord[];
  supplementarySections: CanonicalChapterRecord[];
  matchStatus: ImportMatchStatus;
  matchConfidence: 'exact' | 'partial' | 'separate_edition' | 'private' | 'new';
  matchMessage: string;
  reusedExistingCanonicalBook: boolean;
  reusableChapterCount: number;
  candidateMatches: Array<{
    id: string;
    title: string;
    author: string;
    editionLabel: string | null;
    language: string;
    isbn: string | null;
    chapterCount: number;
    chapterOverlapRatio: number;
  }>;
  availability: BookReuseAvailabilityReport;
  accessPolicy: AssetAccessPolicy;
}

export interface UserReadingProgressRecord {
  userId: string;
  canonicalBookId: string;
  chapterId: string;
  completed: boolean;
  lastPositionSeconds: number;
  bookmarked: boolean;
  notes: string;
  downloadedLocally: boolean;
  updatedAt: string;
}

// Prevents duplicate concurrent canonical book creations when multiple users import the same eligible book simultaneously
const inFlightCanonicalImports = new Map<string, Promise<CanonicalBookRecord>>();

export function normalizeTextKey(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeIsbn(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9xX]/g, '').toUpperCase();
  if (cleaned.length === 10 || cleaned.length === 13) {
    return cleaned;
  }
  return null;
}

export function normalizeLanguage(raw?: string | null): string {
  const cleaned = (raw || 'en').trim().toLowerCase().slice(0, 16);
  return cleaned || 'en';
}

export function resolveAccessPolicyForSource(
  sourceType: BookSourceType,
  userId: string,
): {
  accessScope: AccessScope;
  reusePermitted: boolean;
  ownerUserId: string | null;
  defaultLicense: string;
} {
  if (
    sourceType === 'PUBLIC_DOMAIN' ||
    sourceType === 'LICENSED_CANONICAL' ||
    sourceType === 'PARTNER_PERMITTED'
  ) {
    return {
      accessScope: 'SHARED_REUSABLE',
      reusePermitted: true,
      ownerUserId: null,
      defaultLicense:
        sourceType === 'PUBLIC_DOMAIN'
          ? 'public-domain'
          : sourceType === 'LICENSED_CANONICAL'
            ? 'commercial-licensed'
            : 'partner-permitted',
    };
  }

  // SAFE DEFAULT: Private commercial/personal uploads NEVER become shared content!
  return {
    accessScope: 'PRIVATE_OWNER_ONLY',
    reusePermitted: false,
    ownerUserId: userId,
    defaultLicense: 'private-personal-only',
  };
}

export function canUserAccessCanonicalBook(
  book: Pick<CanonicalBookRecord, 'accessScope' | 'reusePermitted' | 'ownerUserId'>,
  requestingUserId?: string | null,
): boolean {
  if (book.accessScope === 'SHARED_REUSABLE' && book.reusePermitted) {
    return true;
  }
  if (book.ownerUserId && requestingUserId && book.ownerUserId === requestingUserId) {
    return true;
  }
  return false;
}

function mapCanonicalBookRow(row: any): CanonicalBookRecord {
  return {
    id: String(row.id),
    title: String(row.title),
    author: String(row.author),
    isbn: row.isbn ? String(row.isbn) : null,
    publisher: row.publisher ? String(row.publisher) : null,
    editionLabel: row.edition_label ? String(row.edition_label) : null,
    language: String(row.language || 'en'),
    category: String(row.category || 'Self-Growth'),
    synopsis: String(row.synopsis || ''),
    sourceType: row.source_type as BookSourceType,
    licenseType: String(row.license_type || 'private-personal-only'),
    accessScope: (row.access_scope === 'SHARED_REUSABLE'
      ? 'SHARED_REUSABLE'
      : 'PRIVATE_OWNER_ONLY') as AccessScope,
    reusePermitted: Boolean(row.reuse_permitted),
    ownerUserId: row.owner_user_id ? String(row.owner_user_id) : null,
    sourceDocumentHash: row.source_document_hash ? String(row.source_document_hash) : null,
    normalizedTextHash: String(row.normalized_text_hash),
    chapterStructureHash: String(row.chapter_structure_hash),
    chapterCount: Number(row.chapter_count || 0),
    pageCount: Number(row.page_count || 0),
    processingStatus: String(row.processing_status || 'INGESTED'),
    configVersion: String(row.config_version || 'v1'),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function mapCanonicalChapterRow(row: any): CanonicalChapterRecord {
  return {
    canonicalBookId: String(row.canonical_book_id),
    chapterId: String(row.chapter_id),
    chapterOrder: Number(row.chapter_order),
    title: String(row.title),
    normalizedTextHash: String(row.normalized_text_hash),
    wordCount: Number(row.word_count || 0),
    preview: String(row.preview || ''),
    content: String(row.content_text || ''),
    detectionMethod: (row.detection_method || 'heading_pattern') as ChapterDetectionMethod,
    contentClass: (row.content_class === 'supplementary'
      ? 'supplementary'
      : 'main_chapter') as SectionContentClass,
    sectionKind: (row.section_kind || 'chapter') as SectionKind,
    parentPartTitle: row.parent_part_title ? String(row.parent_part_title) : null,
    classificationConfidence: (row.classification_confidence || 'high') as ClassificationConfidence,
    classificationReason: String(row.classification_reason || ''),
    accessScope: (row.access_scope === 'SHARED_REUSABLE'
      ? 'SHARED_REUSABLE'
      : 'PRIVATE_OWNER_ONLY') as AccessScope,
    reusePermitted: Boolean(row.reuse_permitted),
    ownerUserId: row.owner_user_id ? String(row.owner_user_id) : null,
  };
}

export async function getCanonicalBookById(
  canonicalBookId: string,
  requestingUserId?: string | null,
): Promise<{
  book: CanonicalBookRecord;
  chapters: CanonicalChapterRecord[];
  supplementarySections: CanonicalChapterRecord[];
} | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthSchema();
  const sql = getSql();

  const rows = (await sql`
    SELECT * FROM canonical_books WHERE id = ${canonicalBookId} LIMIT 1
  `) as any[];
  if (!rows[0]) return null;

  const book = mapCanonicalBookRow(rows[0]);
  if (!canUserAccessCanonicalBook(book, requestingUserId)) {
    return null;
  }

  const chRows = (await sql`
    SELECT * FROM canonical_chapters
    WHERE canonical_book_id = ${canonicalBookId}
    ORDER BY chapter_order ASC
  `) as any[];

  const mapped = chRows.map(mapCanonicalChapterRow);
  return {
    book,
    chapters: mapped.filter((c) => c.contentClass !== 'supplementary'),
    supplementarySections: mapped.filter((c) => c.contentClass === 'supplementary'),
  };
}

/**
 * Inspects real chapter-level & full-book asset availability for a canonical book,
 * checking Neon registry in 2 batched queries (eliminating N+1 lookups) + verifying objects
 * exist in persistent object storage AND respecting reuse permissions!
 */
export async function inspectCanonicalBookAvailability(params: {
  canonicalBook: CanonicalBookRecord;
  chapters: CanonicalChapterRecord[];
  requestingUserId: string;
  configVersion?: string;
}): Promise<BookReuseAvailabilityReport> {
  const cfg = params.configVersion || getCurrentConfigVersion();
  const allowShared =
    params.canonicalBook.reusePermitted &&
    params.canonicalBook.accessScope === 'SHARED_REUSABLE';

  const batched = await batchFetchChapterAssetCandidates({
    bookId: params.canonicalBook.id,
    chapterTextHashes: params.chapters.map((c) => c.normalizedTextHash),
    configVersion: cfg,
    requestingUserId: params.requestingUserId,
    allowCrossUserShared: allowShared,
  });

  const chapterReports: ChapterAvailabilitySummary[] = [];
  let readyChapterVideos = 0;
  let partialAssetChapters = 0;

  for (const ch of params.chapters) {
    let missingObjectDetected = false;

    const expectedHash = computeChapterContentHash({
      bookId: params.canonicalBook.id,
      chapterId: ch.chapterId,
      chapterTitle: ch.title,
      chapterContent: ch.content,
    });

    // 1. Check direct book+chapter video first, then permitted cross-edition/cross-user video by normalized text hash
    const directVideos = batched.videoAssets.filter(
      (a) =>
        a.bookId === params.canonicalBook.id &&
        a.chapterId === ch.chapterId &&
        a.contentHash === expectedHash,
    );
    const sharedVideos = allowShared
      ? batched.videoAssets.filter(
          (a) =>
            a.chapterTextHash === ch.normalizedTextHash &&
            !directVideos.some((d) => d.id === a.id),
        )
      : [];

    let matchedVideo: (typeof batched.videoAssets)[number] | null = null;
    let videoPlaybackUrl: string | undefined;
    let reusedFromBookId: string | undefined;

    for (const cand of [...directVideos, ...sharedVideos]) {
      const check = await verifyObjectExists(
        cand.storageKey,
        cand.storageProvider,
        cand.storageBucket,
        10_000,
      );
      if (check.exists) {
        matchedVideo = cand;
        videoPlaybackUrl = await createPlaybackUrlForAsset({
          assetId: cand.id,
          storageKey: cand.storageKey,
          provider: cand.storageProvider,
          bucket: cand.storageBucket,
        });
        if (cand.bookId !== params.canonicalBook.id) {
          reusedFromBookId = cand.bookId;
        }
        break;
      }
      missingObjectDetected = true;
      await markAssetStatus(cand.id, 'MISSING');
    }

    // 2. Check scene manifest + audio availability from batched results (supports partial chapter reuse!)
    const manifest =
      batched.manifests.find(
        (m) =>
          m.bookId === params.canonicalBook.id &&
          m.chapterId === ch.chapterId &&
          m.contentHash === expectedHash,
      ) ||
      (allowShared
        ? batched.manifests.find((m) => m.chapterTextHash === ch.normalizedTextHash)
        : undefined);

    let audioReady = false;
    if (matchedVideo) {
      audioReady = true;
    } else {
      const audioCandidates = [
        ...batched.audioAssets.filter(
          (a) =>
            a.bookId === params.canonicalBook.id &&
            a.chapterId === ch.chapterId &&
            (a.contentHash === ch.normalizedTextHash || a.chapterTextHash === ch.normalizedTextHash),
        ),
        ...(allowShared
          ? batched.audioAssets.filter((a) => a.chapterTextHash === ch.normalizedTextHash)
          : []),
      ];
      const seenAudio = new Set<string>();
      for (const cand of audioCandidates) {
        if (seenAudio.has(cand.id)) continue;
        seenAudio.add(cand.id);
        const check = await verifyObjectExists(
          cand.storageKey,
          cand.storageProvider,
          cand.storageBucket,
          1_000,
        );
        if (check.exists) {
          audioReady = true;
          break;
        }
        missingObjectDetected = true;
        await markAssetStatus(cand.id, 'MISSING');
      }
    }

    const videoReady = Boolean(matchedVideo);
    const manifestReady = Boolean(manifest);
    if (videoReady) {
      readyChapterVideos += 1;
    } else if (manifestReady || audioReady) {
      partialAssetChapters += 1;
    }

    chapterReports.push({
      chapterId: ch.chapterId,
      chapterOrder: ch.chapterOrder,
      title: ch.title,
      normalizedTextHash: ch.normalizedTextHash,
      videoReady,
      videoAssetId: matchedVideo?.id,
      videoPlaybackUrl,
      manifestReady,
      audioReady,
      reusedFromBookId,
      missingObjectDetected,
    });
  }

  // Check if full-book MP4 already exists and matches ALL current chapters
  let fullBookVideoReady = false;
  let fullBookVideoAssetId: string | undefined;
  let fullBookVideoUrl: string | undefined;

  if (readyChapterVideos === params.chapters.length && params.chapters.length > 0) {
    const manifestHash = computeFullBookManifestHash(
      chapterReports.map((c) => {
        const ch = params.chapters.find((item) => item.chapterId === c.chapterId)!;
        const contentHash = computeChapterContentHash({
          bookId: params.canonicalBook.id,
          chapterId: c.chapterId,
          chapterTitle: ch.title,
          chapterContent: ch.content,
        });
        return {
          chapterId: c.chapterId,
          chapterOrder: c.chapterOrder,
          videoAssetId: c.videoAssetId!,
          contentHash,
        };
      }),
      cfg,
    );

    const fbLookup = await findVerifiedFullBookVideo({
      bookId: params.canonicalBook.id,
      expectedManifestHash: manifestHash,
      configVersion: cfg,
    });
    if (fbLookup.hit) {
      fullBookVideoReady = true;
      fullBookVideoAssetId = fbLookup.asset.id;
      fullBookVideoUrl = fbLookup.playbackUrl;
    }
  }

  return {
    canonicalBookId: params.canonicalBook.id,
    totalChapters: params.chapters.length,
    readyChapterVideos,
    partialAssetChapters,
    missingChapters: params.chapters.length - readyChapterVideos,
    fullBookVideoReady,
    fullBookVideoAssetId,
    fullBookVideoUrl,
    chapters: chapterReports,
  };
}

/**
 * Core Phase 2 Central Book Import & Matching Pipeline:
 * 1. Normalizes bibliographic metadata + computes full-text & chapter-level hashes.
 * 2. Enforces private-upload protection (USER_PRIVATE uploads NEVER match or leak into shared library).
 * 3. For eligible reusable sources, searches Neon indexed fields (text hash, structure hash, ISBN, title+author).
 * 4. Distinguishes exact editions (EXACT_CANONICAL_REUSE) from materially different editions / translations
 *    (SEPARATE_EDITION with optional chapter-level reuse of identical permitted chapters!).
 * 5. Prevents duplicate canonical books on simultaneous cross-user imports via in-flight locking + unique keys.
 * 6. Links the requesting user's independent personal library entry without copying shared media or progress.
 */
export async function importBookIntoCentralLibrary(
  input: ImportBookToCentralLibraryInput,
): Promise<ImportBookResult> {
  if (!isDatabaseConfigured()) {
    throw new Error('Neon database is required for the central reusable book library.');
  }
  if (!input.chapters || input.chapters.length === 0) {
    throw new Error('Cannot import book: at least one extracted chapter is required.');
  }

  await ensureAuthSchema();
  const sql = getSql();

  const configVersion = getCurrentConfigVersion(input.configVersionOverride);
  const language = normalizeLanguage(input.language);
  const isbn = normalizeIsbn(input.isbn);
  const normalizedTitle = normalizeTextKey(input.title);
  const normalizedAuthor = normalizeTextKey(input.author || 'Unknown Author');
  const editionLabel = (input.editionLabel || '').trim() || null;
  const publisher = (input.publisher || '').trim() || null;

  const sortedChapters = [...input.chapters]
    .sort((a, b) => a.number - b.number)
    .map((ch, idx) => {
      const content = ch.content.trim();
      const words = content.split(/\s+/).filter(Boolean).length;
      return {
        id: ch.id || `ch-${idx + 1}`,
        number: ch.number || idx + 1,
        title: ch.title.trim() || `Chapter ${idx + 1}`,
        content,
        wordCount: ch.wordCount || words,
        preview: ch.preview || `${content.slice(0, 165).replace(/\n/g, ' ')}...`,
        detectionMethod: ch.detectionMethod || 'heading_pattern',
        contentClass: 'main_chapter' as SectionContentClass,
        sectionKind: (ch.sectionKind || 'chapter') as SectionKind,
        parentPartTitle: ch.parentPartTitle || null,
        classificationConfidence: (ch.classificationConfidence || 'high') as ClassificationConfidence,
        classificationReason: ch.classificationReason || '',
        normalizedTextHash: computeNormalizedChapterTextHash(content),
      };
    });

  const sortedSupplementary = [...(input.supplementarySections || [])]
    .sort((a, b) => a.number - b.number)
    .map((ch, idx) => {
      const content = ch.content.trim();
      const words = content.split(/\s+/).filter(Boolean).length;
      return {
        id: ch.id || `supp-${idx + 1}`,
        number: ch.number || idx + 1,
        title: ch.title.trim() || `Section ${idx + 1}`,
        content,
        wordCount: ch.wordCount || words,
        preview: ch.preview || `${content.slice(0, 165).replace(/\n/g, ' ')}...`,
        detectionMethod: ch.detectionMethod || 'heading_pattern',
        contentClass: 'supplementary' as SectionContentClass,
        sectionKind: (ch.sectionKind || 'supplementary_other') as SectionKind,
        parentPartTitle: ch.parentPartTitle || null,
        classificationConfidence: (ch.classificationConfidence || 'high') as ClassificationConfidence,
        classificationReason: ch.classificationReason || '',
        normalizedTextHash: computeNormalizedChapterTextHash(content),
      };
    });

  const normalizedTextHash = computeNormalizedChapterTextHash(
    sortedChapters.map((c) => c.content).join('\n\n'),
  );
  const chapterStructureHash = sha256Hex(
    JSON.stringify({
      language,
      count: sortedChapters.length,
      chapterHashes: sortedChapters.map((c) => c.normalizedTextHash),
    }),
  );

  const policy = resolveAccessPolicyForSource(input.sourceType, input.userId);
  const accessPolicy: AssetAccessPolicy = {
    accessScope: policy.accessScope,
    reusePermitted: policy.reusePermitted,
    ownerUserId: policy.ownerUserId,
  };

  let matchedCanonicalBook: CanonicalBookRecord | null = null;
  let matchStatus: ImportMatchStatus = policy.reusePermitted ? 'NEW_CANONICAL' : 'PRIVATE_UPLOAD';
  let matchConfidence: ImportBookResult['matchConfidence'] = policy.reusePermitted
    ? 'new'
    : 'private';
  let matchMessage = policy.reusePermitted
    ? 'Added as a new reusable canonical book in Book2Play.'
    : 'Saved privately to your personal library. Private uploads are never shared with other users.';
  const candidateMatches: ImportBookResult['candidateMatches'] = [];

  // STEP 1: Search central library ONLY when source is eligible for reuse (NEVER expose private uploads!)
  if (policy.reusePermitted) {
    // Indexed query combining exact hash, ISBN, and title+author candidates
    const candidateRows = (await sql`
      SELECT * FROM canonical_books
      WHERE access_scope = 'SHARED_REUSABLE'
        AND reuse_permitted = TRUE
        AND (
          chapter_structure_hash = ${chapterStructureHash}
          OR normalized_text_hash = ${normalizedTextHash}
          OR (${isbn !== null} AND isbn = ${isbn})
          OR (normalized_title = ${normalizedTitle} AND normalized_author = ${normalizedAuthor})
        )
      ORDER BY updated_at DESC
      LIMIT 12
    `) as any[];

    const incomingHashSet = new Set(sortedChapters.map((c) => c.normalizedTextHash));

    for (const row of candidateRows) {
      const candidate = mapCanonicalBookRow(row);
      const candChapters = (await sql`
        SELECT normalized_text_hash FROM canonical_chapters
        WHERE canonical_book_id = ${candidate.id}
          AND content_class = 'main_chapter'
        ORDER BY chapter_order ASC
      `) as Array<{ normalized_text_hash: string }>;

      const candHashes = candChapters.map((c) => c.normalized_text_hash);
      const overlapCount = candHashes.filter((h) => incomingHashSet.has(h)).length;
      const maxLen = Math.max(1, sortedChapters.length, candHashes.length);
      const overlapRatio = Number((overlapCount / maxLen).toFixed(3));

      candidateMatches.push({
        id: candidate.id,
        title: candidate.title,
        author: candidate.author,
        editionLabel: candidate.editionLabel,
        language: candidate.language,
        isbn: candidate.isbn,
        chapterCount: candidate.chapterCount,
        chapterOverlapRatio: overlapRatio,
      });

      const exactHashMatch =
        candidate.chapterStructureHash === chapterStructureHash ||
        candidate.normalizedTextHash === normalizedTextHash;
      const sameLanguage = candidate.language === language;
      const editionMatchesOrUnspecified =
        !editionLabel ||
        !candidate.editionLabel ||
        normalizeTextKey(editionLabel) === normalizeTextKey(candidate.editionLabel);

      // Exact canonical edition match: identical text/structure (even if PDF bytes differ!) OR >=95% chapter match in same language
      if (
        !input.forceSeparateEdition &&
        sameLanguage &&
        (exactHashMatch || (overlapRatio >= 0.95 && editionMatchesOrUnspecified))
      ) {
        matchedCanonicalBook = candidate;
        matchStatus = 'EXACT_CANONICAL_REUSE';
        matchConfidence = 'exact';
        matchMessage =
          'We found an existing matching edition of this book in Book2Play. Eligible saved chapters and animations will be reused automatically.';
        break;
      }
    }

    // If title/author or ISBN matched an existing edition, but text/language/chapters materially differ:
    // Create a SEPARATE edition (never overwrite the original edition!)
    if (!matchedCanonicalBook && candidateMatches.length > 0) {
      matchStatus = 'SEPARATE_EDITION';
      matchConfidence = 'separate_edition';
      matchMessage =
        'Imported as a distinct edition because its content, language, or chapter structure differs from existing editions. Identical permitted chapters will still reuse saved assets.';
    }
  } else {
    // For PRIVATE uploads, check ONLY if the SAME user already uploaded the exact same private file/structure
    const ownRows = (await sql`
      SELECT * FROM canonical_books
      WHERE access_scope = 'PRIVATE_OWNER_ONLY'
        AND owner_user_id = ${input.userId}
        AND (chapter_structure_hash = ${chapterStructureHash} OR normalized_text_hash = ${normalizedTextHash})
      ORDER BY updated_at DESC
      LIMIT 1
    `) as any[];
    if (ownRows[0]) {
      matchedCanonicalBook = mapCanonicalBookRow(ownRows[0]);
      matchStatus = 'PRIVATE_UPLOAD';
      matchConfidence = 'private';
      matchMessage =
        'Reusing your own previously uploaded private copy (kept strictly private to your account).';
    }
  }

  // STEP 2: Create canonical book & canonical chapters (concurrency-safe for simultaneous imports!)
  let canonicalBook: CanonicalBookRecord;
  let reusedExistingCanonicalBook = false;

  if (matchedCanonicalBook) {
    canonicalBook = matchedCanonicalBook;
    reusedExistingCanonicalBook = true;
  } else {
    const lockKey = `${policy.reusePermitted ? 'shared' : input.userId}:${chapterStructureHash}`;
    const existingFlight = inFlightCanonicalImports.get(lockKey);

    if (existingFlight) {
      canonicalBook = await existingFlight;
      reusedExistingCanonicalBook = true;
      if (policy.reusePermitted) {
        matchStatus = 'EXACT_CANONICAL_REUSE';
        matchConfidence = 'exact';
        matchMessage =
          'Matched concurrent import of the same eligible edition in Book2Play. Sharing canonical processing work.';
      }
    } else {
      const creationPromise = (async (): Promise<CanonicalBookRecord> => {
        // Re-check inside lock in case another worker committed milliseconds ago
        if (policy.reusePermitted && !input.forceSeparateEdition) {
          const raceRows = (await sql`
            SELECT * FROM canonical_books
            WHERE access_scope = 'SHARED_REUSABLE'
              AND reuse_permitted = TRUE
              AND chapter_structure_hash = ${chapterStructureHash}
            LIMIT 1
          `) as any[];
          if (raceRows[0]) {
            return mapCanonicalBookRow(raceRows[0]);
          }
        }

        const newBookId =
          input.preferredBookId ||
          (policy.reusePermitted
            ? `canon-${crypto.randomUUID().slice(0, 10)}`
            : `priv-${crypto.randomUUID().slice(0, 10)}`);

        const insertedRows = (await sql`
          INSERT INTO canonical_books (
            id, title, normalized_title, author, normalized_author,
            isbn, publisher, edition_label, language, category, synopsis,
            source_type, license_type, access_scope, reuse_permitted, owner_user_id,
            source_document_hash, normalized_text_hash, chapter_structure_hash,
            chapter_count, page_count, processing_status, config_version, updated_at
          )
          VALUES (
            ${newBookId},
            ${input.title.trim()},
            ${normalizedTitle},
            ${(input.author || 'Unknown Author').trim()},
            ${normalizedAuthor},
            ${isbn},
            ${publisher},
            ${editionLabel},
            ${language},
            ${(input.category || 'Self-Growth').trim()},
            ${(input.synopsis || '').trim()},
            ${input.sourceType},
            ${input.licenseType || policy.defaultLicense},
            ${policy.accessScope},
            ${policy.reusePermitted},
            ${policy.ownerUserId},
            ${input.sourceDocumentHash || null},
            ${normalizedTextHash},
            ${chapterStructureHash},
            ${sortedChapters.length},
            ${input.pageCount || 1},
            'INGESTED',
            ${configVersion},
            NOW()
          )
          ON CONFLICT (id) DO UPDATE SET
            updated_at = NOW()
          RETURNING *
        `) as any[];

        const created = mapCanonicalBookRow(insertedRows[0]);

        // Insert main chapters + optional supplementary sections in parallel batches
        const allSectionsToStore = [...sortedChapters, ...sortedSupplementary];
        const BATCH_SIZE = 12;
        for (let i = 0; i < allSectionsToStore.length; i += BATCH_SIZE) {
          const batch = allSectionsToStore.slice(i, i + BATCH_SIZE);
          await Promise.all(
            batch.map((ch) =>
              sql`
                INSERT INTO canonical_chapters (
                  canonical_book_id, chapter_id, chapter_order, title,
                  normalized_text_hash, word_count, preview, content_text,
                  detection_method, content_class, section_kind, parent_part_title,
                  classification_confidence, classification_reason,
                  access_scope, reuse_permitted, owner_user_id, updated_at
                )
                VALUES (
                  ${created.id},
                  ${ch.id},
                  ${ch.number},
                  ${ch.title},
                  ${ch.normalizedTextHash},
                  ${ch.wordCount},
                  ${ch.preview},
                  ${ch.content},
                  ${ch.detectionMethod},
                  ${ch.contentClass},
                  ${ch.sectionKind},
                  ${ch.parentPartTitle},
                  ${ch.classificationConfidence},
                  ${ch.classificationReason},
                  ${policy.accessScope},
                  ${policy.reusePermitted},
                  ${policy.ownerUserId},
                  NOW()
                )
                ON CONFLICT (canonical_book_id, chapter_id) DO UPDATE SET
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

        return created;
      })();

      inFlightCanonicalImports.set(lockKey, creationPromise);
      try {
        canonicalBook = await creationPromise;
      } finally {
        inFlightCanonicalImports.delete(lockKey);
      }
    }
  }

  // Load canonical main chapters + supplementary sections separately
  const chRows = (await sql`
    SELECT * FROM canonical_chapters
    WHERE canonical_book_id = ${canonicalBook.id}
    ORDER BY chapter_order ASC
  `) as any[];
  const allLoadedChapters = chRows.map(mapCanonicalChapterRow);
  const canonicalChapters = allLoadedChapters.filter((c) => c.contentClass !== 'supplementary');
  const supplementarySections = allLoadedChapters.filter((c) => c.contentClass === 'supplementary');

  // STEP 3: Inspect real reusable asset availability in Phase 1 registry + persistent storage
  const availability = await inspectCanonicalBookAvailability({
    canonicalBook,
    chapters: canonicalChapters,
    requestingUserId: input.userId,
    configVersion,
  });

  const reusableChapterCount = availability.chapters.filter(
    (c) => c.videoReady || c.manifestReady || c.audioReady,
  ).length;

  if (
    matchStatus === 'SEPARATE_EDITION' &&
    reusableChapterCount > 0
  ) {
    matchStatus = 'PARTIAL_CHAPTER_REUSE';
    matchConfidence = 'partial';
    matchMessage = `Imported as a distinct edition while reusing existing permitted assets for ${reusableChapterCount} of ${availability.totalChapters} matching chapter(s).`;
  } else if (matchStatus === 'EXACT_CANONICAL_REUSE' && availability.readyChapterVideos < availability.totalChapters && reusableChapterCount > 0) {
    matchMessage = `We found an existing version of this book in Book2Play (${availability.readyChapterVideos}/${availability.totalChapters} chapter videos ready, ${availability.partialAssetChapters} partial). Reusing all verified assets and generating only what is missing.`;
  }

  // Update canonical book processing status cleanly
  const nextProcStatus =
    availability.fullBookVideoReady ||
    (availability.totalChapters > 0 && availability.readyChapterVideos === availability.totalChapters)
      ? 'READY'
      : reusableChapterCount > 0
        ? 'PARTIAL'
        : 'INGESTED';

  await sql`
    UPDATE canonical_books
    SET processing_status = ${nextProcStatus}, updated_at = NOW()
    WHERE id = ${canonicalBook.id}
  `;
  canonicalBook.processingStatus = nextProcStatus;

  // STEP 4: Create/update THIS USER's independent personal library link (never mixes reading progress!)
  await sql`
    INSERT INTO user_library_books (
      user_id, canonical_book_id, local_book_id, custom_title,
      private_file_key, import_match_type, reused_chapter_count, is_saved, updated_at
    )
    VALUES (
      ${input.userId},
      ${canonicalBook.id},
      ${canonicalBook.id},
      ${input.title.trim()},
      ${policy.reusePermitted ? null : input.privateFileKey || null},
      ${matchStatus},
      ${reusableChapterCount},
      TRUE,
      NOW()
    )
    ON CONFLICT (user_id, canonical_book_id) DO UPDATE SET
      import_match_type = EXCLUDED.import_match_type,
      reused_chapter_count = EXCLUDED.reused_chapter_count,
      is_saved = TRUE,
      updated_at = NOW()
  `;

  return {
    canonicalBook,
    chapters: canonicalChapters,
    supplementarySections,
    matchStatus,
    matchConfidence,
    matchMessage,
    reusedExistingCanonicalBook,
    reusableChapterCount,
    candidateMatches,
    availability,
    accessPolicy,
  };
}

// ============================================================================
// Central Library Queries & User Personal Library + Reading Progress
// ============================================================================

export async function listSharedCanonicalBooks(params: {
  search?: string;
  page?: number;
  limit?: number;
} = {}): Promise<{ books: CanonicalBookRecord[]; page: number; limit: number }> {
  if (!isDatabaseConfigured()) return { books: [], page: 1, limit: 20 };
  await ensureAuthSchema();
  const sql = getSql();
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(50, Math.max(1, params.limit || 20));
  const offset = (page - 1) * limit;

  const q = params.search ? `%${normalizeTextKey(params.search)}%` : null;

  const rows = q
    ? ((await sql`
        SELECT * FROM canonical_books
        WHERE access_scope = 'SHARED_REUSABLE'
          AND reuse_permitted = TRUE
          AND (normalized_title LIKE ${q} OR normalized_author LIKE ${q} OR isbn = ${normalizeIsbn(params.search) || ''})
        ORDER BY updated_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `) as any[])
    : ((await sql`
        SELECT * FROM canonical_books
        WHERE access_scope = 'SHARED_REUSABLE'
          AND reuse_permitted = TRUE
        ORDER BY updated_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `) as any[]);

  return {
    books: rows.map(mapCanonicalBookRow),
    page,
    limit,
  };
}

export async function listAccessibleCanonicalBooks(params: {
  requestingUserId?: string | null;
  page?: number;
  limit?: number;
} = {}): Promise<{ books: CanonicalBookRecord[]; page: number; limit: number }> {
  if (!isDatabaseConfigured()) return { books: [], page: 1, limit: 50 };
  await ensureAuthSchema();
  const sql = getSql();
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(50, Math.max(1, params.limit || 50));
  const offset = (page - 1) * limit;
  const uid = params.requestingUserId || '';

  const rows = uid
    ? ((await sql`
        SELECT * FROM canonical_books
        WHERE (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
           OR owner_user_id = ${uid}
        ORDER BY updated_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `) as any[])
    : ((await sql`
        SELECT * FROM canonical_books
        WHERE access_scope = 'SHARED_REUSABLE'
          AND reuse_permitted = TRUE
        ORDER BY updated_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `) as any[]);

  return {
    books: rows.map(mapCanonicalBookRow),
    page,
    limit,
  };
}

export async function listUserLibraryBooks(userId: string): Promise<
  Array<{
    canonicalBook: CanonicalBookRecord;
    importMatchType: string;
    reusedChapterCount: number;
    importedAt: string;
  }>
> {
  if (!isDatabaseConfigured()) return [];
  await ensureAuthSchema();
  const sql = getSql();

  const rows = (await sql`
    SELECT
      cb.*,
      ulb.import_match_type,
      ulb.reused_chapter_count,
      ulb.imported_at
    FROM user_library_books ulb
    JOIN canonical_books cb ON cb.id = ulb.canonical_book_id
    WHERE ulb.user_id = ${userId}
      AND ulb.is_saved = TRUE
      AND (
        (cb.access_scope = 'SHARED_REUSABLE' AND cb.reuse_permitted = TRUE)
        OR cb.owner_user_id = ${userId}
      )
    ORDER BY ulb.updated_at DESC
  `) as any[];

  return rows.map((row) => ({
    canonicalBook: mapCanonicalBookRow(row),
    importMatchType: String(row.import_match_type),
    reusedChapterCount: Number(row.reused_chapter_count || 0),
    importedAt: new Date(row.imported_at).toISOString(),
  }));
}

/**
 * Removes ONLY the user's personal library reference.
 * NEVER deletes shared canonical books or shared Phase 1 assets!
 */
export async function removeUserLibraryBook(
  userId: string,
  canonicalBookId: string,
): Promise<{ removed: boolean; sharedAssetsPreserved: boolean }> {
  if (!isDatabaseConfigured()) return { removed: false, sharedAssetsPreserved: true };
  await ensureAuthSchema();
  const sql = getSql();

  const deleted = (await sql`
    DELETE FROM user_library_books
    WHERE user_id = ${userId} AND canonical_book_id = ${canonicalBookId}
    RETURNING id
  `) as any[];

  return {
    removed: deleted.length > 0,
    sharedAssetsPreserved: true,
  };
}

export async function getUserBookReadingProgress(
  userId: string,
  canonicalBookId: string,
): Promise<UserReadingProgressRecord[]> {
  if (!isDatabaseConfigured()) return [];
  await ensureAuthSchema();
  const sql = getSql();

  const rows = (await sql`
    SELECT * FROM user_reading_progress
    WHERE user_id = ${userId} AND canonical_book_id = ${canonicalBookId}
    ORDER BY chapter_id ASC
  `) as any[];

  return rows.map((r) => ({
    userId: String(r.user_id),
    canonicalBookId: String(r.canonical_book_id),
    chapterId: String(r.chapter_id),
    completed: Boolean(r.completed),
    lastPositionSeconds: Number(r.last_position_seconds || 0),
    bookmarked: Boolean(r.bookmarked),
    notes: String(r.notes || ''),
    downloadedLocally: Boolean(r.downloaded_locally),
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
}

export async function upsertUserChapterReadingProgress(params: {
  userId: string;
  canonicalBookId: string;
  chapterId: string;
  completed?: boolean;
  lastPositionSeconds?: number;
  bookmarked?: boolean;
  notes?: string;
  downloadedLocally?: boolean;
}): Promise<UserReadingProgressRecord> {
  await ensureAuthSchema();
  const sql = getSql();

  const rows = (await sql`
    INSERT INTO user_reading_progress (
      user_id, canonical_book_id, chapter_id,
      completed, last_position_seconds, bookmarked, notes, downloaded_locally, updated_at
    )
    VALUES (
      ${params.userId},
      ${params.canonicalBookId},
      ${params.chapterId},
      ${params.completed ?? false},
      ${params.lastPositionSeconds ?? 0},
      ${params.bookmarked ?? false},
      ${params.notes ?? ''},
      ${params.downloadedLocally ?? false},
      NOW()
    )
    ON CONFLICT (user_id, canonical_book_id, chapter_id) DO UPDATE SET
      completed = COALESCE(${params.completed ?? null}, user_reading_progress.completed),
      last_position_seconds = COALESCE(${params.lastPositionSeconds ?? null}, user_reading_progress.last_position_seconds),
      bookmarked = COALESCE(${params.bookmarked ?? null}, user_reading_progress.bookmarked),
      notes = COALESCE(${params.notes ?? null}, user_reading_progress.notes),
      downloaded_locally = COALESCE(${params.downloadedLocally ?? null}, user_reading_progress.downloaded_locally),
      updated_at = NOW()
    RETURNING *
  `) as any[];

  const r = rows[0];
  return {
    userId: String(r.user_id),
    canonicalBookId: String(r.canonical_book_id),
    chapterId: String(r.chapter_id),
    completed: Boolean(r.completed),
    lastPositionSeconds: Number(r.last_position_seconds || 0),
    bookmarked: Boolean(r.bookmarked),
    notes: String(r.notes || ''),
    downloadedLocally: Boolean(r.downloaded_locally),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}
