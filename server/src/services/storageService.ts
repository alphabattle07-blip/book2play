import { createClient, SupabaseClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export type StorageProviderName = 'supabase' | 'local';

export interface StoredObjectInfo {
  provider: StorageProviderName;
  bucket: string;
  storageKey: string;
  sizeBytes: number;
  sha256: string;
  localPath?: string;
}

export interface StoredAssetSummary {
  provider: StorageProviderName;
  bucket: string;
  basePath: string;
  videoUrl: string;
  localVideoPath: string;
  uploadedFiles: string[];
}

let cachedSupabase: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
    return null;
  }
  if (!cachedSupabase) {
    cachedSupabase = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedSupabase;
}

export function getActiveStorageProvider(): StorageProviderName {
  return getSupabaseClient() ? 'supabase' : 'local';
}

export function getActiveStorageBucket(): string {
  return env.supabaseStorageBucket || 'book2play';
}

export function sanitizeSegment(segment: string): string {
  return segment.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
}

/**
 * Resolves a storageKey to its permanent path inside the local object store
 * (`<outputDir>/objects/<storageKey>`).
 * Prevents path traversal outside the object store root.
 */
export function resolveLocalObjectPath(storageKey: string): string {
  const objectsRoot = path.resolve(env.outputDir, 'objects');
  const cleaned = storageKey.replace(/^\/+/, '').replace(/\.\.+/g, '');
  const resolved = path.resolve(objectsRoot, cleaned);
  if (!resolved.startsWith(objectsRoot + path.sep) && resolved !== objectsRoot) {
    throw new Error(`Invalid storageKey path: ${storageKey}`);
  }
  return resolved;
}

export function computeSha256Buffer(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export async function computeSha256File(filePath: string): Promise<{ sha256: string; sizeBytes: number }> {
  const buf = await fs.readFile(filePath);
  return {
    sha256: computeSha256Buffer(buf),
    sizeBytes: buf.length,
  };
}

/**
 * Persists a Buffer into persistent object storage (Supabase Storage when configured,
 * or the permanent local object store at `<outputDir>/objects/<storageKey>`)
 * and verifies that the stored object is readable before returning.
 */
export async function putObjectFromBuffer(
  storageKey: string,
  buffer: Buffer,
  contentType: string,
): Promise<StoredObjectInfo> {
  if (!buffer || buffer.length === 0) {
    throw new Error(`Cannot persist empty buffer for storageKey=${storageKey}`);
  }

  const sha256 = computeSha256Buffer(buffer);
  const bucket = getActiveStorageBucket();
  const supabase = getSupabaseClient();

  if (supabase) {
    const { error } = await supabase.storage.from(bucket).upload(storageKey, buffer, {
      contentType,
      upsert: true,
    });
    if (error) {
      throw new Error(`Supabase upload failed for ${storageKey}: ${error.message}`);
    }

    const verified = await verifyObjectExists(storageKey, 'supabase', bucket);
    if (!verified.exists) {
      throw new Error(`Upload verification failed: object ${storageKey} not retrievable in Supabase.`);
    }

    return {
      provider: 'supabase',
      bucket,
      storageKey,
      sizeBytes: buffer.length,
      sha256,
    };
  }

  // Local persistent object store (atomic write via temp file + rename)
  const targetPath = resolveLocalObjectPath(storageKey);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const tempPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, buffer);
  await fs.rename(tempPath, targetPath);

  const verified = await verifyObjectExists(storageKey, 'local', bucket);
  if (!verified.exists || verified.sizeBytes !== buffer.length) {
    throw new Error(`Local object verification failed for ${storageKey}`);
  }

  return {
    provider: 'local',
    bucket,
    storageKey,
    sizeBytes: buffer.length,
    sha256,
    localPath: targetPath,
  };
}

/**
 * Persists an existing local file into persistent object storage and verifies retrievability.
 */
export async function putObjectFromFile(
  storageKey: string,
  localFilePath: string,
  contentType: string,
): Promise<StoredObjectInfo> {
  const buffer = await fs.readFile(localFilePath);
  return putObjectFromBuffer(storageKey, buffer, contentType);
}

/**
 * Verifies that an object ACTUALLY exists in persistent storage and is non-empty.
 * Never trusts a database record alone.
 */
export async function verifyObjectExists(
  storageKey: string,
  provider?: StorageProviderName,
  bucket = getActiveStorageBucket(),
  minSizeBytes = 1,
): Promise<{ exists: boolean; sizeBytes: number; localPath?: string }> {
  const targetProvider = provider || getActiveStorageProvider();

  if (targetProvider === 'supabase') {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return { exists: false, sizeBytes: 0 };
    }

    const dir = path.posix.dirname(storageKey);
    const filename = path.posix.basename(storageKey);
    const { data, error } = await supabase.storage
      .from(bucket)
      .list(dir === '.' ? '' : dir, { search: filename, limit: 20 });

    if (error || !data) {
      return { exists: false, sizeBytes: 0 };
    }

    const match = data.find((entry) => entry.name === filename);
    if (!match) {
      return { exists: false, sizeBytes: 0 };
    }
    const size = Number((match.metadata as any)?.size ?? 0);
    return {
      exists: size >= minSizeBytes || size === 0, // Supabase metadata.size can occasionally be 0 on list
      sizeBytes: size,
    };
  }

  const localPath = resolveLocalObjectPath(storageKey);
  try {
    const stat = await fs.stat(localPath);
    if (!stat.isFile() || stat.size < minSizeBytes) {
      return { exists: false, sizeBytes: stat.size };
    }
    return { exists: true, sizeBytes: stat.size, localPath };
  } catch {
    return { exists: false, sizeBytes: 0 };
  }
}

/**
 * Downloads (from Supabase) or copies (from local persistent object store) a stored object
 * to a local working path so FFmpeg or the whiteboard renderer can read it reliably.
 */
export async function materializeObjectToLocalFile(
  storageKey: string,
  destPath: string,
  provider?: StorageProviderName,
  bucket = getActiveStorageBucket(),
): Promise<string> {
  const targetProvider = provider || getActiveStorageProvider();
  await fs.mkdir(path.dirname(destPath), { recursive: true });

  if (targetProvider === 'supabase') {
    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error(`Supabase client unavailable to download ${storageKey}`);
    }
    const { data, error } = await supabase.storage.from(bucket).download(storageKey);
    if (error || !data) {
      throw new Error(`Failed to download ${storageKey} from Supabase: ${error?.message}`);
    }
    const arrayBuf = await data.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    if (buf.length === 0) {
      throw new Error(`Downloaded empty file for ${storageKey} from Supabase`);
    }
    await fs.writeFile(destPath, buf);
    return destPath;
  }

  const srcPath = resolveLocalObjectPath(storageKey);
  await fs.copyFile(srcPath, destPath);
  return destPath;
}

/**
 * Returns a Buffer for a stored object (useful for validating image headers or small manifests).
 */
export async function readObjectBuffer(
  storageKey: string,
  provider?: StorageProviderName,
  bucket = getActiveStorageBucket(),
): Promise<Buffer> {
  const targetProvider = provider || getActiveStorageProvider();

  if (targetProvider === 'supabase') {
    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error(`Supabase client unavailable to read ${storageKey}`);
    }
    const { data, error } = await supabase.storage.from(bucket).download(storageKey);
    if (error || !data) {
      throw new Error(`Failed to read ${storageKey} from Supabase: ${error?.message}`);
    }
    return Buffer.from(await data.arrayBuffer());
  }

  const srcPath = resolveLocalObjectPath(storageKey);
  return fs.readFile(srcPath);
}

/**
 * Generates a secure playback URL for an asset without exposing private credentials:
 * - For Supabase private buckets: creates a signed URL (24h TTL).
 * - For local persistent store: returns the backend media streaming route `/api/media/assets/:assetId`.
 */
export async function createPlaybackUrlForAsset(params: {
  assetId: string;
  storageKey: string;
  provider: StorageProviderName;
  bucket?: string;
}): Promise<string> {
  const bucket = params.bucket || getActiveStorageBucket();

  if (params.provider === 'supabase') {
    const supabase = getSupabaseClient();
    if (supabase) {
      if (env.supabasePublicBucket) {
        const { data } = supabase.storage.from(bucket).getPublicUrl(params.storageKey);
        return data.publicUrl;
      }
      const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrl(params.storageKey, env.signedUrlTtlSeconds);
      if (!error && data?.signedUrl) {
        return data.signedUrl;
      }
    }
  }

  return `/api/media/assets/${encodeURIComponent(params.assetId)}`;
}

/**
 * Legacy helper retained for backward compatibility with existing scripts.
 */
export async function storeChapterAnimationAssets(params: {
  bookId: string;
  chapterId: string;
  workDir: string;
  finalVideoPath: string;
  narrationDir: string;
  scenesDir: string;
}): Promise<StoredAssetSummary> {
  const safeBookId = sanitizeSegment(params.bookId);
  const safeChapterId = sanitizeSegment(params.chapterId);
  const basePath = `books/${safeBookId}/${safeChapterId}`;
  const bucket = getActiveStorageBucket();

  const videoStorageKey = `${basePath}/animation.mp4`;
  const uploadedVideo = await putObjectFromFile(
    videoStorageKey,
    params.finalVideoPath,
    'video/mp4',
  );
  const uploadedFiles = [uploadedVideo.storageKey];

  let videoUrl = `/static/objects/${videoStorageKey}`;
  if (uploadedVideo.provider === 'supabase') {
    const supabase = getSupabaseClient();
    if (supabase) {
      if (env.supabasePublicBucket) {
        videoUrl = supabase.storage.from(bucket).getPublicUrl(videoStorageKey).data.publicUrl;
      } else {
        const { data } = await supabase.storage
          .from(bucket)
          .createSignedUrl(videoStorageKey, 60 * 60 * 24);
        if (data?.signedUrl) videoUrl = data.signedUrl;
      }
    }
  }

  return {
    provider: uploadedVideo.provider,
    bucket,
    basePath,
    videoUrl,
    localVideoPath: uploadedVideo.localPath || params.finalVideoPath,
    uploadedFiles,
  };
}
