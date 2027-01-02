import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';
import { PlannedChapterStoryboard } from '../illustrations/scenePlanner.js';
import { ChapterPlay } from '../schemas/chapterPlaySchema.js';
import {
  createPlaybackUrlForAsset,
  putObjectFromBuffer,
  putObjectFromFile,
  StorageProviderName,
  verifyObjectExists,
} from './storageService.js';

export type AssetType =
  | 'SCENE_IMAGE'
  | 'CHAPTER_AUDIO'
  | 'SCENE_MANIFEST'
  | 'CHAPTER_VIDEO'
  | 'FULL_BOOK_VIDEO';

export type AssetStatus = 'PENDING' | 'READY' | 'MISSING' | 'INVALID' | 'SUPERSEDED';

export type AccessScope = 'SHARED_REUSABLE' | 'PRIVATE_OWNER_ONLY';

export interface AssetAccessPolicy {
  accessScope: AccessScope;
  reusePermitted: boolean;
  ownerUserId?: string | null;
}

export type ChapterJobLifecycleStatus =
  | 'PENDING'
  | 'CHECKING_ASSETS'
  | 'GENERATING_IMAGES'
  | 'GENERATING_AUDIO'
  | 'RENDERING_CHAPTER'
  | 'SAVING_CHAPTER'
  | 'READY'
  | 'FAILED';

export type FullBookJobLifecycleStatus =
  | 'PENDING'
  | 'CHECKING_ASSETS'
  | 'GENERATING_CHAPTERS'
  | 'ASSEMBLING_FULL_BOOK'
  | 'SAVING_FULL_BOOK'
  | 'READY'
  | 'FAILED';

export interface AnimationAssetRecord {
  id: string;
  bookId: string;
  chapterId: string | null;
  chapterOrder: number | null;
  sceneId: string | null;
  assetType: AssetType;
  contentHash: string;
  configVersion: string;
  promptVersion: string | null;
  modelName: string | null;
  storageProvider: StorageProviderName;
  storageBucket: string;
  storageKey: string;
  fileFormat: string;
  fileSizeBytes: number;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  dependencyHashes: Record<string, unknown>;
  metadataJson: Record<string, unknown>;
  status: AssetStatus;
  idempotencyKey: string;
  chapterTextHash: string | null;
  accessScope: AccessScope;
  reusePermitted: boolean;
  ownerUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SceneManifestRecord {
  id: string;
  bookId: string;
  chapterId: string;
  chapterOrder: number;
  contentHash: string;
  chapterTextHash: string | null;
  configVersion: string;
  play: ChapterPlay;
  storyboard: PlannedChapterStoryboard;
  sceneAssetRefs: Array<{
    sceneNumber: number;
    sceneId: string;
    imageAssetIds: string[];
  }>;
  audioAssetId: string | null;
  accessScope: AccessScope;
  reusePermitted: boolean;
  ownerUserId: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChapterJobDbRecord {
  jobId: string;
  dedupeKey: string;
  bookId: string;
  chapterId: string;
  chapterOrder: number;
  contentHash: string;
  configVersion: string;
  status: ChapterJobLifecycleStatus;
  progress: number;
  reusedAssets: Record<string, unknown>;
  videoAssetId: string | null;
  resultJson: Record<string, unknown> | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FullBookChapterStatus {
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  status: 'REUSED' | 'PENDING' | 'GENERATING' | 'GENERATED' | 'FAILED';
  videoAssetId?: string;
  contentHash?: string;
  durationSeconds?: number;
  error?: string;
}

export interface FullBookJobDbRecord {
  jobId: string;
  bookId: string;
  manifestHash: string;
  configVersion: string;
  status: FullBookJobLifecycleStatus;
  progress: number;
  totalChapters: number;
  reusedChapters: number;
  generatedChapters: number;
  completedChapters: number;
  chapterStatuses: FullBookChapterStatus[];
  videoAssetId: string | null;
  resultJson: Record<string, unknown> | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export const PIPELINE_PROMPT_VERSION = 'b2p-anim-v1';

// Only the two clean studio neural voices are used for generated videos: Andrew (male) and Ava (female).
export const ALLOWED_VIDEO_VOICES = [
  'en-US-AndrewNeural',
  'en-US-AvaNeural',
] as const;

export function resolveVideoNarratorVoice(voice?: string | null): string {
  const cleaned = (voice || '').trim();
  if (cleaned && (ALLOWED_VIDEO_VOICES as readonly string[]).includes(cleaned)) {
    return cleaned;
  }
  return 'en-US-AndrewNeural';
}

/**
 * Deterministically picks ONE consistent voice (either Andrew or Ava) for a book/video
 * so every scene and chapter in that book uses the exact same smooth voice throughout
 * without needing a voice-picker UI on video screens.
 */
export function pickConsistentVideoVoice(
  bookKey: string,
  requestedVoice?: string | null,
): string {
  const explicit = (requestedVoice || '').trim();
  if (explicit && (ALLOWED_VIDEO_VOICES as readonly string[]).includes(explicit)) {
    return explicit;
  }
  const normalized = (bookKey || '').toLowerCase().trim();
  if (!normalized) return ALLOWED_VIDEO_VOICES[0];
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return ALLOWED_VIDEO_VOICES[hash % ALLOWED_VIDEO_VOICES.length];
}

/**
 * Detects legacy cached audio/video assets that were poisoned by choppy robotic fallback TTS
 * (`espeak-ng` / `espeak` / `macos-say`) so they are automatically replaced with clean neural voice
 * while still reusing all existing AI scripts and scene illustrations.
 */
export function hasRoboticFallbackAudio(asset: {
  modelName?: string | null;
  metadataJson?: Record<string, unknown> | null;
}): boolean {
  const model = String(asset.modelName || '').toLowerCase();
  const ttsProv = String(asset.metadataJson?.ttsProviderUsed || '').toLowerCase();
  const prov = String(asset.metadataJson?.providerUsed || '').toLowerCase();
  const combined = `${model} ${ttsProv} ${prov}`;
  return combined.includes('espeak') || combined.includes('macos-say');
}

export function getCurrentConfigVersion(override?: string): string {
  if (override && override.trim()) return override.trim();
  return `v1:${env.videoAspectRatio}:${env.ttsVoiceMode}:${env.editorialSketchMode}`;
}

export function getConfigVersionForVoice(voice?: string | null, override?: string): string {
  if (override && override.trim()) return override.trim();
  return getCurrentConfigVersion();
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Pure normalized chapter text hash (independent of bookId, PDF formatting,
 * page breaks, or minor whitespace differences). Uses the first 1,200 normalized words
 * so full stored chapters (`canonical_chapters`) and focused playback requests always
 * produce the EXACT same cross-edition / cross-device hash.
 */
export function computeNormalizedChapterTextHash(chapterContent: string): string {
  const normalized = chapterContent
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  const canonicalWindow = normalized.split(' ').slice(0, 1200).join(' ');
  return sha256Hex(canonicalWindow);
}

/**
 * Backend access-control check for every reusable or private asset.
 * Private uploads are NEVER accessible to any user other than their owner.
 */
export function canUserAccessAsset(
  asset: Pick<AnimationAssetRecord, 'accessScope' | 'reusePermitted' | 'ownerUserId'>,
  requestingUserId?: string | null,
): boolean {
  if (asset.accessScope === 'SHARED_REUSABLE' && asset.reusePermitted) {
    return true;
  }
  if (asset.ownerUserId && requestingUserId && asset.ownerUserId === requestingUserId) {
    return true;
  }
  return false;
}

export function computeChapterContentHash(params: {
  bookId: string;
  chapterId: string;
  chapterTitle: string;
  chapterContent: string;
}): string {
  const normalizedContent = params.chapterContent.replace(/\s+/g, ' ').trim();
  const normalizedTitle = params.chapterTitle.replace(/\s+/g, ' ').trim();
  return sha256Hex(
    JSON.stringify({
      bookId: params.bookId.trim(),
      chapterId: params.chapterId.trim(),
      title: normalizedTitle,
      content: normalizedContent,
    }),
  );
}

export function computeSceneImageContentHash(params: {
  prompt: string;
  category: string;
  styleTag: string;
  modelName: string;
}): string {
  return sha256Hex(
    JSON.stringify({
      prompt: params.prompt.replace(/\s+/g, ' ').trim().toLowerCase(),
      category: params.category.toLowerCase(),
      styleTag: params.styleTag,
      modelName: params.modelName,
    }),
  );
}

export function computeAudioContentHash(params: {
  storyboard: PlannedChapterStoryboard;
  voiceMode: string;
  narratorVoice: string;
  ttsProvider: string;
}): string {
  const speechPayload = params.storyboard.scenes.map((s) => ({
    sceneNumber: s.sceneNumber,
    targetDurationSeconds: s.targetDurationSeconds,
    segments: s.speechSegments.map((seg) => ({
      id: seg.id,
      speaker: seg.speaker,
      role: seg.role,
      text: seg.text.trim(),
      pauseAfterSeconds: seg.pauseAfterSeconds,
    })),
  }));
  return sha256Hex(
    JSON.stringify({
      voiceMode: params.voiceMode,
      narratorVoice: params.narratorVoice,
      ttsProvider: params.ttsProvider,
      speechPayload,
    }),
  );
}

export function computeFullBookManifestHash(
  orderedChapters: Array<{
    chapterId: string;
    chapterOrder: number;
    videoAssetId: string;
    contentHash: string;
  }>,
  configVersion: string,
): string {
  const sorted = [...orderedChapters].sort((a, b) => a.chapterOrder - b.chapterOrder);
  return sha256Hex(
    JSON.stringify({
      configVersion,
      chapters: sorted.map((c) => ({
        chapterId: c.chapterId,
        chapterOrder: c.chapterOrder,
        videoAssetId: c.videoAssetId,
        contentHash: c.contentHash,
      })),
    }),
  );
}

function mapAssetRow(row: any): AnimationAssetRecord {
  return {
    id: String(row.id),
    bookId: String(row.book_id),
    chapterId: row.chapter_id ? String(row.chapter_id) : null,
    chapterOrder: row.chapter_order !== null && row.chapter_order !== undefined ? Number(row.chapter_order) : null,
    sceneId: row.scene_id ? String(row.scene_id) : null,
    assetType: row.asset_type as AssetType,
    contentHash: String(row.content_hash),
    configVersion: String(row.config_version),
    promptVersion: row.prompt_version ? String(row.prompt_version) : null,
    modelName: row.model_name ? String(row.model_name) : null,
    storageProvider: row.storage_provider as StorageProviderName,
    storageBucket: String(row.storage_bucket),
    storageKey: String(row.storage_key),
    fileFormat: String(row.file_format),
    fileSizeBytes: Number(row.file_size_bytes || 0),
    durationSeconds:
      row.duration_seconds !== null && row.duration_seconds !== undefined
        ? Number(row.duration_seconds)
        : null,
    width: row.width !== null && row.width !== undefined ? Number(row.width) : null,
    height: row.height !== null && row.height !== undefined ? Number(row.height) : null,
    videoCodec: row.video_codec ? String(row.video_codec) : null,
    audioCodec: row.audio_codec ? String(row.audio_codec) : null,
    dependencyHashes: (row.dependency_hashes || {}) as Record<string, unknown>,
    metadataJson: (row.metadata_json || {}) as Record<string, unknown>,
    status: row.status as AssetStatus,
    idempotencyKey: String(row.idempotency_key),
    chapterTextHash: row.chapter_text_hash ? String(row.chapter_text_hash) : null,
    accessScope: (row.access_scope === 'PRIVATE_OWNER_ONLY'
      ? 'PRIVATE_OWNER_ONLY'
      : 'SHARED_REUSABLE') as AccessScope,
    reusePermitted: row.reuse_permitted !== false,
    ownerUserId: row.owner_user_id ? String(row.owner_user_id) : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function getAssetById(assetId: string): Promise<AnimationAssetRecord | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthSchema();
  const sql = getSql();
  const rows = (await sql`
    SELECT * FROM animation_assets WHERE id = ${assetId} LIMIT 1
  `) as any[];
  return rows[0] ? mapAssetRow(rows[0]) : null;
}

export async function markAssetStatus(assetId: string, status: AssetStatus): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await ensureAuthSchema();
  const sql = getSql();
  await sql`
    UPDATE animation_assets
    SET status = ${status}, updated_at = NOW()
    WHERE id = ${assetId}
  `;
}

/**
 * Checks Neon for a matching READY asset AND verifies its underlying object
 * genuinely exists in persistent object storage (never trusts the DB record alone).
 * If the storage object is missing or empty, marks the DB record as MISSING so
 * the caller regenerates only that broken asset.
 */
export async function findVerifiedAsset(params: {
  assetType: AssetType;
  bookId?: string;
  chapterId?: string | null;
  sceneId?: string | null;
  contentHash: string;
  configVersion: string;
  minBytes?: number;
  requestingUserId?: string | null;
  allowCrossUserShared?: boolean;
}): Promise<
  | { hit: true; asset: AnimationAssetRecord; playbackUrl: string }
  | { hit: false; missingDetected: boolean; brokenAssetId?: string }
> {
  if (!isDatabaseConfigured()) {
    return { hit: false, missingDetected: false };
  }

  await ensureAuthSchema();
  const sql = getSql();
  const allowShared = params.allowCrossUserShared !== false;

  let rows: any[];
  if (params.assetType === 'SCENE_IMAGE') {
    // Scene images are reusable across books ONLY if permitted (SHARED_REUSABLE) or owned by the same user!
    rows = allowShared
      ? ((await sql`
          SELECT * FROM animation_assets
          WHERE asset_type = 'SCENE_IMAGE'
            AND content_hash = ${params.contentHash}
            AND status = 'READY'
            AND (
              (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
              OR (owner_user_id IS NOT NULL AND owner_user_id = ${params.requestingUserId || ''})
            )
          ORDER BY updated_at DESC
          LIMIT 3
        `) as any[])
      : ((await sql`
          SELECT * FROM animation_assets
          WHERE asset_type = 'SCENE_IMAGE'
            AND content_hash = ${params.contentHash}
            AND status = 'READY'
            AND book_id = ${params.bookId || ''}
            AND (owner_user_id = ${params.requestingUserId || ''} OR owner_user_id IS NULL)
          ORDER BY updated_at DESC
          LIMIT 3
        `) as any[]);
  } else if (params.assetType === 'FULL_BOOK_VIDEO') {
    rows = (await sql`
      SELECT * FROM animation_assets
      WHERE asset_type = 'FULL_BOOK_VIDEO'
        AND book_id = ${params.bookId || ''}
        AND content_hash = ${params.contentHash}
        AND config_version = ${params.configVersion}
        AND status = 'READY'
        AND (
          (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
          OR (owner_user_id IS NOT NULL AND owner_user_id = ${params.requestingUserId || ''})
        )
      ORDER BY updated_at DESC
      LIMIT 3
    `) as any[];
  } else {
    rows = (await sql`
      SELECT * FROM animation_assets
      WHERE asset_type = ${params.assetType}
        AND book_id = ${params.bookId || ''}
        AND chapter_id = ${params.chapterId || ''}
        AND content_hash = ${params.contentHash}
        AND config_version = ${params.configVersion}
        AND status = 'READY'
        AND (
          (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
          OR (owner_user_id IS NOT NULL AND owner_user_id = ${params.requestingUserId || ''})
        )
      ORDER BY updated_at DESC
      LIMIT 3
    `) as any[];
  }

  let brokenAssetId: string | undefined;

  for (const row of rows) {
    const asset = mapAssetRow(row);
    const minBytes =
      params.minBytes ??
      (params.assetType === 'CHAPTER_VIDEO' || params.assetType === 'FULL_BOOK_VIDEO'
        ? 10_000
        : params.assetType === 'SCENE_IMAGE'
          ? 200
          : 20);

    const check = await verifyObjectExists(
      asset.storageKey,
      asset.storageProvider,
      asset.storageBucket,
      minBytes,
    );

    if (check.exists) {
      const playbackUrl = await createPlaybackUrlForAsset({
        assetId: asset.id,
        storageKey: asset.storageKey,
        provider: asset.storageProvider,
        bucket: asset.storageBucket,
      });
      return { hit: true, asset, playbackUrl };
    }

    // Storage object is genuinely missing or corrupted — flag DB record so only this asset is repaired!
    console.warn(
      `[assetRegistry] Storage object missing for ${asset.assetType} id=${asset.id} key=${asset.storageKey}. Marking MISSING for repair.`,
    );
    await markAssetStatus(asset.id, 'MISSING');
    brokenAssetId = asset.id;
  }

  return {
    hit: false,
    missingDetected: Boolean(brokenAssetId),
    brokenAssetId,
  };
}

/**
 * Looks up the latest verified READY chapter video for (bookId, chapterId)
 * even when the caller hasn't sent full chapterContent (e.g. reopening a chapter in Expo).
 * If expectedContentHash is provided, requires an exact match; otherwise returns latest matching configVersion.
 */
export async function findLatestVerifiedChapterVideo(params: {
  bookId: string;
  chapterId: string;
  expectedContentHash?: string;
  configVersion?: string;
}): Promise<
  | { hit: true; asset: AnimationAssetRecord; playbackUrl: string }
  | { hit: false; missingDetected: boolean; brokenAssetId?: string }
> {
  if (!isDatabaseConfigured()) {
    return { hit: false, missingDetected: false };
  }
  await ensureAuthSchema();
  const sql = getSql();
  const cfg = params.configVersion || getCurrentConfigVersion();

  const rows = params.expectedContentHash
    ? ((await sql`
        SELECT * FROM animation_assets
        WHERE asset_type = 'CHAPTER_VIDEO'
          AND book_id = ${params.bookId}
          AND chapter_id = ${params.chapterId}
          AND content_hash = ${params.expectedContentHash}
          AND config_version = ${cfg}
          AND status = 'READY'
        ORDER BY updated_at DESC
        LIMIT 3
      `) as any[])
    : ((await sql`
        SELECT * FROM animation_assets
        WHERE asset_type = 'CHAPTER_VIDEO'
          AND book_id = ${params.bookId}
          AND chapter_id = ${params.chapterId}
          AND config_version = ${cfg}
          AND status = 'READY'
        ORDER BY updated_at DESC
        LIMIT 3
      `) as any[]);

  let brokenAssetId: string | undefined;
  for (const row of rows) {
    const asset = mapAssetRow(row);
    const check = await verifyObjectExists(
      asset.storageKey,
      asset.storageProvider,
      asset.storageBucket,
      10_000,
    );
    if (check.exists) {
      const playbackUrl = await createPlaybackUrlForAsset({
        assetId: asset.id,
        storageKey: asset.storageKey,
        provider: asset.storageProvider,
        bucket: asset.storageBucket,
      });
      return { hit: true, asset, playbackUrl };
    }
    console.warn(
      `[assetRegistry] Chapter video storage file missing for ${asset.bookId}/${asset.chapterId} (id=${asset.id}). Marking MISSING.`,
    );
    await markAssetStatus(asset.id, 'MISSING');
    brokenAssetId = asset.id;
  }

  return { hit: false, missingDetected: Boolean(brokenAssetId), brokenAssetId };
}

/**
 * Lists all verified READY chapter videos for a book.
 */
export async function listReadyChapterVideosForBook(
  bookId: string,
  configVersion = getCurrentConfigVersion(),
): Promise<AnimationAssetRecord[]> {
  if (!isDatabaseConfigured()) return [];
  await ensureAuthSchema();
  const sql = getSql();
  const rows = (await sql`
    SELECT DISTINCT ON (chapter_id) *
    FROM animation_assets
    WHERE asset_type = 'CHAPTER_VIDEO'
      AND book_id = ${bookId}
      AND config_version = ${configVersion}
      AND status = 'READY'
    ORDER BY chapter_id, updated_at DESC
  `) as any[];

  const verified: AnimationAssetRecord[] = [];
  for (const row of rows) {
    const asset = mapAssetRow(row);
    const exists = await verifyObjectExists(
      asset.storageKey,
      asset.storageProvider,
      asset.storageBucket,
      10_000,
    );
    if (exists.exists) {
      verified.push(asset);
    } else {
      await markAssetStatus(asset.id, 'MISSING');
    }
  }
  return verified.sort((a, b) => (a.chapterOrder ?? 9999) - (b.chapterOrder ?? 9999));
}

/**
 * Finds the latest verified READY full-book video for a book.
 * If expectedManifestHash is provided, validates exact chapter-manifest match.
 */
export async function findVerifiedFullBookVideo(params: {
  bookId: string;
  expectedManifestHash?: string;
  configVersion?: string;
}): Promise<
  | { hit: true; asset: AnimationAssetRecord; playbackUrl: string }
  | { hit: false; missingDetected: boolean; brokenAssetId?: string }
> {
  if (!isDatabaseConfigured()) {
    return { hit: false, missingDetected: false };
  }
  await ensureAuthSchema();
  const sql = getSql();
  const cfg = params.configVersion || getCurrentConfigVersion();

  const rows = params.expectedManifestHash
    ? ((await sql`
        SELECT * FROM animation_assets
        WHERE asset_type = 'FULL_BOOK_VIDEO'
          AND book_id = ${params.bookId}
          AND content_hash = ${params.expectedManifestHash}
          AND config_version = ${cfg}
          AND status = 'READY'
        ORDER BY updated_at DESC
        LIMIT 3
      `) as any[])
    : ((await sql`
        SELECT * FROM animation_assets
        WHERE asset_type = 'FULL_BOOK_VIDEO'
          AND book_id = ${params.bookId}
          AND config_version = ${cfg}
          AND status = 'READY'
        ORDER BY updated_at DESC
        LIMIT 3
      `) as any[]);

  let brokenAssetId: string | undefined;
  for (const row of rows) {
    const asset = mapAssetRow(row);
    const exists = await verifyObjectExists(
      asset.storageKey,
      asset.storageProvider,
      asset.storageBucket,
      10_000,
    );
    if (exists.exists) {
      const playbackUrl = await createPlaybackUrlForAsset({
        assetId: asset.id,
        storageKey: asset.storageKey,
        provider: asset.storageProvider,
        bucket: asset.storageBucket,
      });
      return { hit: true, asset, playbackUrl };
    }
    console.warn(
      `[assetRegistry] Full-book video missing in storage for book=${asset.bookId} id=${asset.id}. Marking MISSING.`,
    );
    await markAssetStatus(asset.id, 'MISSING');
    brokenAssetId = asset.id;
  }

  return { hit: false, missingDetected: Boolean(brokenAssetId), brokenAssetId };
}

/**
 * Persists a file or buffer into persistent object storage, verifies it is retrievable,
 * registers it as READY in Neon `animation_assets`, and ONLY AFTER verification succeeds,
 * marks superseded older READY versions for the same logical slot as SUPERSEDED.
 */
export async function persistAndRegisterAsset(params: {
  bookId: string;
  chapterId?: string | null;
  chapterOrder?: number | null;
  sceneId?: string | null;
  assetType: AssetType;
  contentHash: string;
  configVersion: string;
  promptVersion?: string | null;
  modelName?: string | null;
  storageKey: string;
  contentType: string;
  fileFormat: string;
  buffer?: Buffer;
  localFilePath?: string;
  durationSeconds?: number | null;
  width?: number | null;
  height?: number | null;
  videoCodec?: string | null;
  audioCodec?: string | null;
  dependencyHashes?: Record<string, unknown>;
  metadataJson?: Record<string, unknown>;
  chapterTextHash?: string | null;
  accessPolicy?: AssetAccessPolicy;
}): Promise<{ asset: AnimationAssetRecord; playbackUrl: string }> {
  const stored = params.buffer
    ? await putObjectFromBuffer(params.storageKey, params.buffer, params.contentType)
    : params.localFilePath
      ? await putObjectFromFile(params.storageKey, params.localFilePath, params.contentType)
      : (() => {
          throw new Error('persistAndRegisterAsset requires either buffer or localFilePath');
        })();

  const accessScope: AccessScope = params.accessPolicy?.accessScope || 'SHARED_REUSABLE';
  const reusePermitted =
    params.accessPolicy?.reusePermitted !== undefined
      ? params.accessPolicy.reusePermitted
      : accessScope === 'SHARED_REUSABLE';
  const ownerUserId = params.accessPolicy?.ownerUserId ?? null;

  const idempotencyKey = sha256Hex(
    [
      params.assetType,
      params.bookId,
      params.chapterId || '',
      params.sceneId || '',
      params.contentHash,
      params.configVersion,
      accessScope,
      ownerUserId || '',
    ].join('|'),
  );

  if (!isDatabaseConfigured()) {
    const synthetic: AnimationAssetRecord = {
      id: idempotencyKey.slice(0, 32),
      bookId: params.bookId,
      chapterId: params.chapterId ?? null,
      chapterOrder: params.chapterOrder ?? null,
      sceneId: params.sceneId ?? null,
      assetType: params.assetType,
      contentHash: params.contentHash,
      configVersion: params.configVersion,
      promptVersion: params.promptVersion ?? null,
      modelName: params.modelName ?? null,
      storageProvider: stored.provider,
      storageBucket: stored.bucket,
      storageKey: stored.storageKey,
      fileFormat: params.fileFormat,
      fileSizeBytes: stored.sizeBytes,
      durationSeconds: params.durationSeconds ?? null,
      width: params.width ?? null,
      height: params.height ?? null,
      videoCodec: params.videoCodec ?? null,
      audioCodec: params.audioCodec ?? null,
      dependencyHashes: params.dependencyHashes || {},
      metadataJson: { ...(params.metadataJson || {}), objectSha256: stored.sha256 },
      status: 'READY',
      idempotencyKey,
      chapterTextHash: params.chapterTextHash ?? null,
      accessScope,
      reusePermitted,
      ownerUserId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const playbackUrl = await createPlaybackUrlForAsset({
      assetId: synthetic.id,
      storageKey: synthetic.storageKey,
      provider: synthetic.storageProvider,
      bucket: synthetic.storageBucket,
    });
    return { asset: synthetic, playbackUrl };
  }

  await ensureAuthSchema();
  const sql = getSql();
  const metaWithSha = {
    ...(params.metadataJson || {}),
    objectSha256: stored.sha256,
  };

  const inserted = (await sql`
    INSERT INTO animation_assets (
      book_id,
      chapter_id,
      chapter_order,
      scene_id,
      asset_type,
      content_hash,
      config_version,
      prompt_version,
      model_name,
      storage_provider,
      storage_bucket,
      storage_key,
      file_format,
      file_size_bytes,
      duration_seconds,
      width,
      height,
      video_codec,
      audio_codec,
      dependency_hashes,
      metadata_json,
      status,
      idempotency_key,
      chapter_text_hash,
      access_scope,
      reuse_permitted,
      owner_user_id,
      updated_at
    )
    VALUES (
      ${params.bookId},
      ${params.chapterId ?? null},
      ${params.chapterOrder ?? null},
      ${params.sceneId ?? null},
      ${params.assetType},
      ${params.contentHash},
      ${params.configVersion},
      ${params.promptVersion ?? null},
      ${params.modelName ?? null},
      ${stored.provider},
      ${stored.bucket},
      ${stored.storageKey},
      ${params.fileFormat},
      ${stored.sizeBytes},
      ${params.durationSeconds ?? null},
      ${params.width ?? null},
      ${params.height ?? null},
      ${params.videoCodec ?? null},
      ${params.audioCodec ?? null},
      ${JSON.stringify(params.dependencyHashes || {})}::jsonb,
      ${JSON.stringify(metaWithSha)}::jsonb,
      'READY',
      ${idempotencyKey},
      ${params.chapterTextHash ?? null},
      ${accessScope},
      ${reusePermitted},
      ${ownerUserId},
      NOW()
    )
    ON CONFLICT (idempotency_key) DO UPDATE SET
      storage_provider = EXCLUDED.storage_provider,
      storage_bucket = EXCLUDED.storage_bucket,
      storage_key = EXCLUDED.storage_key,
      file_size_bytes = EXCLUDED.file_size_bytes,
      duration_seconds = EXCLUDED.duration_seconds,
      width = EXCLUDED.width,
      height = EXCLUDED.height,
      video_codec = EXCLUDED.video_codec,
      audio_codec = EXCLUDED.audio_codec,
      dependency_hashes = EXCLUDED.dependency_hashes,
      metadata_json = EXCLUDED.metadata_json,
      chapter_text_hash = COALESCE(EXCLUDED.chapter_text_hash, animation_assets.chapter_text_hash),
      access_scope = EXCLUDED.access_scope,
      reuse_permitted = EXCLUDED.reuse_permitted,
      owner_user_id = EXCLUDED.owner_user_id,
      status = 'READY',
      updated_at = NOW()
    RETURNING *
  `) as any[];

  const asset = mapAssetRow(inserted[0]);

  // Supersede older READY versions for the same logical slot ONLY AFTER replacement is verified READY
  if (params.assetType === 'CHAPTER_VIDEO' && params.chapterId) {
    await sql`
      UPDATE animation_assets
      SET status = 'SUPERSEDED', updated_at = NOW()
      WHERE asset_type = 'CHAPTER_VIDEO'
        AND book_id = ${params.bookId}
        AND chapter_id = ${params.chapterId}
        AND id <> ${asset.id}
        AND status = 'READY'
    `;
  } else if (params.assetType === 'FULL_BOOK_VIDEO') {
    await sql`
      UPDATE animation_assets
      SET status = 'SUPERSEDED', updated_at = NOW()
      WHERE asset_type = 'FULL_BOOK_VIDEO'
        AND book_id = ${params.bookId}
        AND id <> ${asset.id}
        AND status = 'READY'
    `;
  }

  const playbackUrl = await createPlaybackUrlForAsset({
    assetId: asset.id,
    storageKey: asset.storageKey,
    provider: asset.storageProvider,
    bucket: asset.storageBucket,
  });

  return { asset, playbackUrl };
}

// ============================================================================
// Scene Manifests
// ============================================================================

export async function findSceneManifest(params: {
  bookId: string;
  chapterId: string;
  contentHash?: string;
  configVersion?: string;
}): Promise<SceneManifestRecord | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthSchema();
  const sql = getSql();
  const cfg = params.configVersion || getCurrentConfigVersion();

  const rows = params.contentHash
    ? ((await sql`
        SELECT * FROM scene_manifests
        WHERE book_id = ${params.bookId}
          AND chapter_id = ${params.chapterId}
          AND content_hash = ${params.contentHash}
          AND config_version = ${cfg}
          AND status = 'READY'
        ORDER BY updated_at DESC
        LIMIT 1
      `) as any[])
    : ((await sql`
        SELECT * FROM scene_manifests
        WHERE book_id = ${params.bookId}
          AND chapter_id = ${params.chapterId}
          AND config_version = ${cfg}
          AND status = 'READY'
        ORDER BY updated_at DESC
        LIMIT 1
      `) as any[]);

  const row = rows[0];
  if (!row) return null;
  return {
    id: String(row.id),
    bookId: String(row.book_id),
    chapterId: String(row.chapter_id),
    chapterOrder: Number(row.chapter_order || 1),
    contentHash: String(row.content_hash),
    chapterTextHash: row.chapter_text_hash ? String(row.chapter_text_hash) : null,
    configVersion: String(row.config_version),
    play: row.play_json as ChapterPlay,
    storyboard: row.storyboard_json as PlannedChapterStoryboard,
    sceneAssetRefs: (row.scene_asset_refs || []) as SceneManifestRecord['sceneAssetRefs'],
    audioAssetId: row.audio_asset_id ? String(row.audio_asset_id) : null,
    accessScope: (row.access_scope === 'PRIVATE_OWNER_ONLY'
      ? 'PRIVATE_OWNER_ONLY'
      : 'SHARED_REUSABLE') as AccessScope,
    reusePermitted: row.reuse_permitted !== false,
    ownerUserId: row.owner_user_id ? String(row.owner_user_id) : null,
    status: String(row.status),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/**
 * Finds a verified, permission-eligible scene manifest across editions/users
 * matching the exact normalized chapter text hash (NEVER returns another user's private content).
 */
export async function findReusableSceneManifestByTextHash(params: {
  chapterTextHash: string;
  configVersion?: string;
  requestingUserId?: string | null;
  allowCrossUserShared?: boolean;
}): Promise<SceneManifestRecord | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthSchema();
  const sql = getSql();
  const cfg = params.configVersion || getCurrentConfigVersion();
  const allowShared = params.allowCrossUserShared !== false;

  const rows = allowShared
    ? ((await sql`
        SELECT * FROM scene_manifests
        WHERE chapter_text_hash = ${params.chapterTextHash}
          AND config_version = ${cfg}
          AND status = 'READY'
          AND (
            (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
            OR (owner_user_id IS NOT NULL AND owner_user_id = ${params.requestingUserId || ''})
          )
        ORDER BY created_at ASC
        LIMIT 1
      `) as any[])
    : ((await sql`
        SELECT * FROM scene_manifests
        WHERE chapter_text_hash = ${params.chapterTextHash}
          AND config_version = ${cfg}
          AND status = 'READY'
          AND owner_user_id IS NOT NULL
          AND owner_user_id = ${params.requestingUserId || ''}
        ORDER BY created_at ASC
        LIMIT 1
      `) as any[]);

  const row = rows[0];
  if (!row) return null;
  return {
    id: String(row.id),
    bookId: String(row.book_id),
    chapterId: String(row.chapter_id),
    chapterOrder: Number(row.chapter_order || 1),
    contentHash: String(row.content_hash),
    chapterTextHash: row.chapter_text_hash ? String(row.chapter_text_hash) : null,
    configVersion: String(row.config_version),
    play: row.play_json as ChapterPlay,
    storyboard: row.storyboard_json as PlannedChapterStoryboard,
    sceneAssetRefs: (row.scene_asset_refs || []) as SceneManifestRecord['sceneAssetRefs'],
    audioAssetId: row.audio_asset_id ? String(row.audio_asset_id) : null,
    accessScope: (row.access_scope === 'PRIVATE_OWNER_ONLY'
      ? 'PRIVATE_OWNER_ONLY'
      : 'SHARED_REUSABLE') as AccessScope,
    reusePermitted: row.reuse_permitted !== false,
    ownerUserId: row.owner_user_id ? String(row.owner_user_id) : null,
    status: String(row.status),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/**
 * Finds a verified, permission-eligible CHAPTER_VIDEO (or CHAPTER_AUDIO) across editions/users
 * matching the exact normalized chapter text hash AND verifies its storage object exists!
 * Strictly enforces access_scope & reuse_permitted (private uploads are NEVER shared across users).
 */
export async function findReusableChapterAssetByTextHash(params: {
  assetType: 'CHAPTER_VIDEO' | 'CHAPTER_AUDIO';
  chapterTextHash: string;
  configVersion?: string;
  requestingUserId?: string | null;
  allowCrossUserShared?: boolean;
}): Promise<
  | { hit: true; asset: AnimationAssetRecord; playbackUrl: string }
  | { hit: false; missingDetected: boolean; brokenAssetId?: string }
> {
  if (!isDatabaseConfigured()) {
    return { hit: false, missingDetected: false };
  }
  await ensureAuthSchema();
  const sql = getSql();
  const cfg = params.configVersion || getCurrentConfigVersion();
  const allowShared = params.allowCrossUserShared !== false;

  const rows = allowShared
    ? ((await sql`
        SELECT * FROM animation_assets
        WHERE asset_type = ${params.assetType}
          AND chapter_text_hash = ${params.chapterTextHash}
          AND config_version = ${cfg}
          AND status = 'READY'
          AND (
            (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
            OR (owner_user_id IS NOT NULL AND owner_user_id = ${params.requestingUserId || ''})
          )
        ORDER BY created_at ASC
        LIMIT 3
      `) as any[])
    : ((await sql`
        SELECT * FROM animation_assets
        WHERE asset_type = ${params.assetType}
          AND chapter_text_hash = ${params.chapterTextHash}
          AND config_version = ${cfg}
          AND status = 'READY'
          AND owner_user_id IS NOT NULL
          AND owner_user_id = ${params.requestingUserId || ''}
        ORDER BY created_at ASC
        LIMIT 3
      `) as any[]);

  const minBytes = params.assetType === 'CHAPTER_VIDEO' ? 10_000 : 50;
  let brokenAssetId: string | undefined;

  for (const row of rows) {
    const asset = mapAssetRow(row);
    const check = await verifyObjectExists(
      asset.storageKey,
      asset.storageProvider,
      asset.storageBucket,
      minBytes,
    );
    if (check.exists) {
      const playbackUrl = await createPlaybackUrlForAsset({
        assetId: asset.id,
        storageKey: asset.storageKey,
        provider: asset.storageProvider,
        bucket: asset.storageBucket,
      });
      return { hit: true, asset, playbackUrl };
    }
    console.warn(
      `[assetRegistry] Shared chapter ${params.assetType} object missing (id=${asset.id}). Marking MISSING.`,
    );
    await markAssetStatus(asset.id, 'MISSING');
    brokenAssetId = asset.id;
  }

  return { hit: false, missingDetected: Boolean(brokenAssetId), brokenAssetId };
}

export async function saveSceneManifest(params: {
  bookId: string;
  chapterId: string;
  chapterOrder: number;
  contentHash: string;
  chapterTextHash?: string | null;
  configVersion: string;
  play: ChapterPlay;
  storyboard: PlannedChapterStoryboard;
  sceneAssetRefs: SceneManifestRecord['sceneAssetRefs'];
  audioAssetId?: string | null;
  accessPolicy?: AssetAccessPolicy;
}): Promise<SceneManifestRecord | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthSchema();
  const sql = getSql();
  const accessScope: AccessScope = params.accessPolicy?.accessScope || 'SHARED_REUSABLE';
  const reusePermitted =
    params.accessPolicy?.reusePermitted !== undefined
      ? params.accessPolicy.reusePermitted
      : accessScope === 'SHARED_REUSABLE';
  const ownerUserId = params.accessPolicy?.ownerUserId ?? null;

  const rows = (await sql`
    INSERT INTO scene_manifests (
      book_id,
      chapter_id,
      chapter_order,
      content_hash,
      chapter_text_hash,
      config_version,
      play_json,
      storyboard_json,
      scene_asset_refs,
      audio_asset_id,
      access_scope,
      reuse_permitted,
      owner_user_id,
      status,
      updated_at
    )
    VALUES (
      ${params.bookId},
      ${params.chapterId},
      ${params.chapterOrder},
      ${params.contentHash},
      ${params.chapterTextHash ?? null},
      ${params.configVersion},
      ${JSON.stringify(params.play)}::jsonb,
      ${JSON.stringify(params.storyboard)}::jsonb,
      ${JSON.stringify(params.sceneAssetRefs)}::jsonb,
      ${params.audioAssetId ?? null},
      ${accessScope},
      ${reusePermitted},
      ${ownerUserId},
      'READY',
      NOW()
    )
    ON CONFLICT (book_id, chapter_id, content_hash, config_version) DO UPDATE SET
      chapter_order = EXCLUDED.chapter_order,
      chapter_text_hash = COALESCE(EXCLUDED.chapter_text_hash, scene_manifests.chapter_text_hash),
      play_json = EXCLUDED.play_json,
      storyboard_json = EXCLUDED.storyboard_json,
      scene_asset_refs = EXCLUDED.scene_asset_refs,
      audio_asset_id = COALESCE(EXCLUDED.audio_asset_id, scene_manifests.audio_asset_id),
      access_scope = EXCLUDED.access_scope,
      reuse_permitted = EXCLUDED.reuse_permitted,
      owner_user_id = EXCLUDED.owner_user_id,
      status = 'READY',
      updated_at = NOW()
    RETURNING *
  `) as any[];

  const row = rows[0];
  return row
    ? {
        id: String(row.id),
        bookId: String(row.book_id),
        chapterId: String(row.chapter_id),
        chapterOrder: Number(row.chapter_order || 1),
        contentHash: String(row.content_hash),
        chapterTextHash: row.chapter_text_hash ? String(row.chapter_text_hash) : null,
        configVersion: String(row.config_version),
        play: row.play_json as ChapterPlay,
        storyboard: row.storyboard_json as PlannedChapterStoryboard,
        sceneAssetRefs: (row.scene_asset_refs || []) as SceneManifestRecord['sceneAssetRefs'],
        audioAssetId: row.audio_asset_id ? String(row.audio_asset_id) : null,
        accessScope: (row.access_scope === 'PRIVATE_OWNER_ONLY'
          ? 'PRIVATE_OWNER_ONLY'
          : 'SHARED_REUSABLE') as AccessScope,
        reusePermitted: row.reuse_permitted !== false,
        ownerUserId: row.owner_user_id ? String(row.owner_user_id) : null,
        status: String(row.status),
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
      }
    : null;
}

// ============================================================================
// Persistent Resumable Chapter & Full-Book Jobs
// ============================================================================

export async function upsertChapterJobDb(job: {
  jobId: string;
  dedupeKey: string;
  bookId: string;
  chapterId: string;
  chapterOrder: number;
  contentHash: string;
  configVersion: string;
  status: ChapterJobLifecycleStatus;
  progress: number;
  reusedAssets?: Record<string, unknown>;
  videoAssetId?: string | null;
  resultJson?: Record<string, unknown> | null;
  error?: string | null;
}): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    await ensureAuthSchema();
    const sql = getSql();
    await sql`
      INSERT INTO chapter_generation_jobs (
        job_id, dedupe_key, book_id, chapter_id, chapter_order,
        content_hash, config_version, status, progress,
        reused_assets_json, video_asset_id, result_json, error, updated_at
      )
      VALUES (
        ${job.jobId}, ${job.dedupeKey}, ${job.bookId}, ${job.chapterId}, ${job.chapterOrder},
        ${job.contentHash}, ${job.configVersion}, ${job.status}, ${job.progress},
        ${JSON.stringify(job.reusedAssets || {})}::jsonb,
        ${job.videoAssetId ?? null},
        ${job.resultJson ? JSON.stringify(job.resultJson) : null}::jsonb,
        ${job.error ?? null},
        NOW()
      )
      ON CONFLICT (job_id) DO UPDATE SET
        status = EXCLUDED.status,
        progress = EXCLUDED.progress,
        reused_assets_json = EXCLUDED.reused_assets_json,
        video_asset_id = COALESCE(EXCLUDED.video_asset_id, chapter_generation_jobs.video_asset_id),
        result_json = COALESCE(EXCLUDED.result_json, chapter_generation_jobs.result_json),
        error = EXCLUDED.error,
        updated_at = NOW()
    `;
  } catch (err) {
    console.warn('[assetRegistry] Failed to persist chapter job state:', err);
  }
}

export async function getChapterJobDb(jobId: string): Promise<ChapterJobDbRecord | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthSchema();
  const sql = getSql();
  const rows = (await sql`
    SELECT * FROM chapter_generation_jobs WHERE job_id = ${jobId} LIMIT 1
  `) as any[];
  const r = rows[0];
  if (!r) return null;
  return {
    jobId: String(r.job_id),
    dedupeKey: String(r.dedupe_key),
    bookId: String(r.book_id),
    chapterId: String(r.chapter_id),
    chapterOrder: Number(r.chapter_order || 1),
    contentHash: String(r.content_hash),
    configVersion: String(r.config_version),
    status: r.status as ChapterJobLifecycleStatus,
    progress: Number(r.progress || 0),
    reusedAssets: (r.reused_assets_json || {}) as Record<string, unknown>,
    videoAssetId: r.video_asset_id ? String(r.video_asset_id) : null,
    resultJson: (r.result_json || null) as Record<string, unknown> | null,
    error: r.error ? String(r.error) : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function upsertFullBookJobDb(job: {
  jobId: string;
  bookId: string;
  manifestHash: string;
  configVersion: string;
  status: FullBookJobLifecycleStatus;
  progress: number;
  totalChapters: number;
  reusedChapters: number;
  generatedChapters: number;
  completedChapters: number;
  chapterStatuses: FullBookChapterStatus[];
  videoAssetId?: string | null;
  resultJson?: Record<string, unknown> | null;
  error?: string | null;
}): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    await ensureAuthSchema();
    const sql = getSql();
    await sql`
      INSERT INTO full_book_video_jobs (
        job_id, book_id, manifest_hash, config_version, status, progress,
        total_chapters, reused_chapters, generated_chapters, completed_chapters,
        chapter_statuses_json, video_asset_id, result_json, error, updated_at
      )
      VALUES (
        ${job.jobId}, ${job.bookId}, ${job.manifestHash}, ${job.configVersion},
        ${job.status}, ${job.progress}, ${job.totalChapters}, ${job.reusedChapters},
        ${job.generatedChapters}, ${job.completedChapters},
        ${JSON.stringify(job.chapterStatuses)}::jsonb,
        ${job.videoAssetId ?? null},
        ${job.resultJson ? JSON.stringify(job.resultJson) : null}::jsonb,
        ${job.error ?? null},
        NOW()
      )
      ON CONFLICT (job_id) DO UPDATE SET
        manifest_hash = EXCLUDED.manifest_hash,
        status = EXCLUDED.status,
        progress = EXCLUDED.progress,
        total_chapters = EXCLUDED.total_chapters,
        reused_chapters = EXCLUDED.reused_chapters,
        generated_chapters = EXCLUDED.generated_chapters,
        completed_chapters = EXCLUDED.completed_chapters,
        chapter_statuses_json = EXCLUDED.chapter_statuses_json,
        video_asset_id = COALESCE(EXCLUDED.video_asset_id, full_book_video_jobs.video_asset_id),
        result_json = COALESCE(EXCLUDED.result_json, full_book_video_jobs.result_json),
        error = EXCLUDED.error,
        updated_at = NOW()
    `;
  } catch (err) {
    console.warn('[assetRegistry] Failed to persist full-book job state:', err);
  }
}

export async function getFullBookJobDb(jobId: string): Promise<FullBookJobDbRecord | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthSchema();
  const sql = getSql();
  const rows = (await sql`
    SELECT * FROM full_book_video_jobs WHERE job_id = ${jobId} LIMIT 1
  `) as any[];
  const r = rows[0];
  if (!r) return null;
  return {
    jobId: String(r.job_id),
    bookId: String(r.book_id),
    manifestHash: String(r.manifest_hash),
    configVersion: String(r.config_version),
    status: r.status as FullBookJobLifecycleStatus,
    progress: Number(r.progress || 0),
    totalChapters: Number(r.total_chapters || 0),
    reusedChapters: Number(r.reused_chapters || 0),
    generatedChapters: Number(r.generated_chapters || 0),
    completedChapters: Number(r.completed_chapters || 0),
    chapterStatuses: (r.chapter_statuses_json || []) as FullBookChapterStatus[],
    videoAssetId: r.video_asset_id ? String(r.video_asset_id) : null,
    resultJson: (r.result_json || null) as Record<string, unknown> | null,
    error: r.error ? String(r.error) : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function findLatestFullBookJobDb(bookId: string): Promise<FullBookJobDbRecord | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthSchema();
  const sql = getSql();
  const rows = (await sql`
    SELECT * FROM full_book_video_jobs
    WHERE book_id = ${bookId}
    ORDER BY updated_at DESC
    LIMIT 1
  `) as any[];
  const r = rows[0];
  if (!r) return null;
  return {
    jobId: String(r.job_id),
    bookId: String(r.book_id),
    manifestHash: String(r.manifest_hash),
    configVersion: String(r.config_version),
    status: r.status as FullBookJobLifecycleStatus,
    progress: Number(r.progress || 0),
    totalChapters: Number(r.total_chapters || 0),
    reusedChapters: Number(r.reused_chapters || 0),
    generatedChapters: Number(r.generated_chapters || 0),
    completedChapters: Number(r.completed_chapters || 0),
    chapterStatuses: (r.chapter_statuses_json || []) as FullBookChapterStatus[],
    videoAssetId: r.video_asset_id ? String(r.video_asset_id) : null,
    resultJson: (r.result_json || null) as Record<string, unknown> | null,
    error: r.error ? String(r.error) : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

// ============================================================================
// PHASE 3: Batched N+1-Free Chapter Lookups & Startup Interrupted-Job Recovery
// ============================================================================

/**
 * Fetches all READY chapter videos, chapter audio, and scene manifests for a book
 * (plus any eligible shared cross-edition matches by chapter_text_hash) in 2 batched SQL queries
 * instead of executing 3-4 queries per chapter (eliminating N+1 round-trips!).
 */
export async function batchFetchChapterAssetCandidates(params: {
  bookId: string;
  chapterTextHashes: string[];
  configVersion: string;
  requestingUserId?: string | null;
  allowCrossUserShared: boolean;
}): Promise<{
  videoAssets: AnimationAssetRecord[];
  audioAssets: AnimationAssetRecord[];
  manifests: Array<{
    bookId: string;
    chapterId: string;
    contentHash: string;
    chapterTextHash: string | null;
    audioAssetId: string | null;
  }>;
}> {
  if (!isDatabaseConfigured()) {
    return { videoAssets: [], audioAssets: [], manifests: [] };
  }

  await ensureAuthSchema();
  const sql = getSql();
  const uniqueHashes = Array.from(new Set(params.chapterTextHashes.filter(Boolean)));
  const reqUser = params.requestingUserId || '';

  const assetRows = (params.allowCrossUserShared && uniqueHashes.length > 0
    ? await sql`
        SELECT * FROM animation_assets
        WHERE asset_type IN ('CHAPTER_VIDEO', 'CHAPTER_AUDIO')
          AND config_version = ${params.configVersion}
          AND status = 'READY'
          AND (
            book_id = ${params.bookId}
            OR (
              chapter_text_hash = ANY(${uniqueHashes})
              AND (
                (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
                OR (owner_user_id IS NOT NULL AND owner_user_id = ${reqUser})
              )
            )
          )
        ORDER BY updated_at DESC
      `
    : await sql`
        SELECT * FROM animation_assets
        WHERE asset_type IN ('CHAPTER_VIDEO', 'CHAPTER_AUDIO')
          AND book_id = ${params.bookId}
          AND config_version = ${params.configVersion}
          AND status = 'READY'
        ORDER BY updated_at DESC
      `) as any[];

  const manifestRows = (params.allowCrossUserShared && uniqueHashes.length > 0
    ? await sql`
        SELECT book_id, chapter_id, content_hash, chapter_text_hash, audio_asset_id
        FROM scene_manifests
        WHERE config_version = ${params.configVersion}
          AND status = 'READY'
          AND (
            book_id = ${params.bookId}
            OR (
              chapter_text_hash = ANY(${uniqueHashes})
              AND (
                (access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)
                OR (owner_user_id IS NOT NULL AND owner_user_id = ${reqUser})
              )
            )
          )
        ORDER BY updated_at DESC
      `
    : await sql`
        SELECT book_id, chapter_id, content_hash, chapter_text_hash, audio_asset_id
        FROM scene_manifests
        WHERE book_id = ${params.bookId}
          AND config_version = ${params.configVersion}
          AND status = 'READY'
        ORDER BY updated_at DESC
      `) as any[];

  const mappedAssets = assetRows.map(mapAssetRow);
  return {
    videoAssets: mappedAssets.filter((a) => a.assetType === 'CHAPTER_VIDEO'),
    audioAssets: mappedAssets.filter((a) => a.assetType === 'CHAPTER_AUDIO'),
    manifests: manifestRows.map((r) => ({
      bookId: String(r.book_id),
      chapterId: String(r.chapter_id),
      contentHash: String(r.content_hash),
      chapterTextHash: r.chapter_text_hash ? String(r.chapter_text_hash) : null,
      audioAssetId: r.audio_asset_id ? String(r.audio_asset_id) : null,
    })),
  };
}

/**
 * Recovers interrupted chapter & full-book jobs left in non-terminal states
 * after a backend crash or restart. Marks them cleanly resumable (FAILED with recovery note)
 * without deleting or invalidating any already-saved assets.
 */
export async function recoverInterruptedJobsOnStartup(): Promise<{
  chapterJobsRecovered: number;
  fullBookJobsRecovered: number;
}> {
  if (!isDatabaseConfigured()) {
    return { chapterJobsRecovered: 0, fullBookJobsRecovered: 0 };
  }
  await ensureAuthSchema();
  const sql = getSql();

  const chRecovered = (await sql`
    UPDATE chapter_generation_jobs
    SET
      last_stage = status,
      status = 'FAILED',
      error = COALESCE(error, 'Interrupted by server restart — ready to resume from saved assets.'),
      updated_at = NOW()
    WHERE status NOT IN ('READY', 'FAILED')
    RETURNING job_id
  `) as Array<{ job_id: string }>;

  const fbRecovered = (await sql`
    UPDATE full_book_video_jobs
    SET
      status = 'FAILED',
      error = COALESCE(error, 'Interrupted by server restart — resume will reuse all saved chapters.'),
      updated_at = NOW()
    WHERE status NOT IN ('READY', 'FAILED')
    RETURNING job_id
  `) as Array<{ job_id: string }>;

  if (chRecovered.length > 0 || fbRecovered.length > 0) {
    console.log(
      `[jobRecovery] Recovered ${chRecovered.length} interrupted chapter job(s) and ${fbRecovered.length} interrupted full-book job(s) on startup.`,
    );
  }

  return {
    chapterJobsRecovered: chRecovered.length,
    fullBookJobsRecovered: fbRecovered.length,
  };
}

/**
 * Backfills `chapter_text_hash` for any legacy Phase 1 READY chapter assets & manifests
 * whose `chapter_text_hash` is NULL so cross-device / cross-user reuse works immediately
 * for previously generated chapters as well!
 */
export async function backfillMissingChapterTextHashes(
  resolveChapterText: (bookId: string, chapterId: string) => Promise<string | null>,
): Promise<number> {
  if (!isDatabaseConfigured()) return 0;
  await ensureAuthSchema();
  const sql = getSql();

  const missingAssets = (await sql`
    SELECT DISTINCT book_id, chapter_id
    FROM animation_assets
    WHERE status = 'READY'
      AND asset_type IN ('CHAPTER_VIDEO', 'CHAPTER_AUDIO')
      AND chapter_id IS NOT NULL
      AND chapter_text_hash IS NULL
    LIMIT 100
  `) as Array<{ book_id: string; chapter_id: string }>;

  let updatedCount = 0;
  for (const row of missingAssets) {
    try {
      const content = await resolveChapterText(row.book_id, row.chapter_id);
      if (!content || content.trim().length < 20) continue;
      const hash = computeNormalizedChapterTextHash(content);

      await sql`
        UPDATE animation_assets
        SET chapter_text_hash = ${hash}, updated_at = NOW()
        WHERE book_id = ${row.book_id}
          AND chapter_id = ${row.chapter_id}
          AND chapter_text_hash IS NULL
      `;
      await sql`
        UPDATE scene_manifests
        SET chapter_text_hash = ${hash}, updated_at = NOW()
        WHERE book_id = ${row.book_id}
          AND chapter_id = ${row.chapter_id}
          AND chapter_text_hash IS NULL
      `;
      updatedCount += 1;
    } catch {
      // Best-effort startup backfill
    }
  }

  // Also ensure canonical_chapters normalized_text_hash stays aligned with canonical 1200-word window
  const canonicalRows = (await sql`
    SELECT id, content_text, normalized_text_hash
    FROM canonical_chapters
    LIMIT 500
  `) as Array<{ id: string; content_text: string; normalized_text_hash: string }>;

  for (const ch of canonicalRows) {
    const expected = computeNormalizedChapterTextHash(ch.content_text);
    if (expected !== ch.normalized_text_hash) {
      await sql`
        UPDATE canonical_chapters
        SET normalized_text_hash = ${expected}, updated_at = NOW()
        WHERE id = ${ch.id}
      `;
    }
  }

  if (updatedCount > 0) {
    console.log(
      `[assetRegistry] Backfilled chapter_text_hash for ${updatedCount} legacy saved chapter(s) to enable instant cross-device reuse.`,
    );
  }
  return updatedCount;
}
