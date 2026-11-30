import { createClient, SupabaseClient } from '@supabase/supabase-js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export interface StoredAssetSummary {
  provider: 'supabase' | 'local';
  bucket: string;
  basePath: string;
  videoUrl: string;
  localVideoPath: string;
  uploadedFiles: string[];
}

let cachedSupabase: SupabaseClient | null = null;

function getSupabaseClient(): SupabaseClient | null {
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

function sanitizeSegment(segment: string): string {
  return segment.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
}

async function uploadFileToSupabase(
  supabase: SupabaseClient,
  bucket: string,
  storagePath: string,
  localPath: string,
  contentType: string,
): Promise<void> {
  const buffer = await fs.readFile(localPath);
  const { error } = await supabase.storage.from(bucket).upload(storagePath, buffer, {
    contentType,
    upsert: true,
  });
  if (error) {
    throw new Error(`Supabase upload failed for ${storagePath}: ${error.message}`);
  }
}

/**
 * Uploads finished animation and generated chapter assets to Supabase Storage:
 *   book2play/books/{bookId}/{chapterId}/animation.mp4
 *   book2play/books/{bookId}/{chapterId}/narration/...
 *   book2play/books/{bookId}/{chapterId}/scenes/...
 *
 * Falls back cleanly to local storage URLs when Supabase env credentials are not yet configured.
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
  const bucket = env.supabaseStorageBucket;
  const supabase = getSupabaseClient();

  if (!supabase) {
    return {
      provider: 'local',
      bucket,
      basePath,
      videoUrl: `/static/${safeBookId}/${safeChapterId}/animation.mp4`,
      localVideoPath: params.finalVideoPath,
      uploadedFiles: [params.finalVideoPath],
    };
  }

  const uploadedFiles: string[] = [];

  // 1. Upload final MP4
  const videoStoragePath = `${basePath}/animation.mp4`;
  await uploadFileToSupabase(
    supabase,
    bucket,
    videoStoragePath,
    params.finalVideoPath,
    'video/mp4',
  );
  uploadedFiles.push(videoStoragePath);

  // 2. Upload per-scene narration files
  const narrationEntries = await fs.readdir(params.narrationDir);
  for (const name of narrationEntries) {
    if (!name.endsWith('.wav') && !name.endsWith('.mp3') && !name.endsWith('.json')) continue;
    const localFile = path.join(params.narrationDir, name);
    const remotePath = `${basePath}/narration/${name}`;
    const mime = name.endsWith('.json')
      ? 'application/json'
      : name.endsWith('.mp3')
        ? 'audio/mpeg'
        : 'audio/wav';
    await uploadFileToSupabase(supabase, bucket, remotePath, localFile, mime);
    uploadedFiles.push(remotePath);
  }

  // 3. Upload scene videos
  const sceneEntries = await fs.readdir(params.scenesDir);
  for (const name of sceneEntries) {
    if (!name.endsWith('.mp4') && !name.endsWith('.json')) continue;
    const localFile = path.join(params.scenesDir, name);
    const remotePath = `${basePath}/scenes/${name}`;
    const mime = name.endsWith('.json') ? 'application/json' : 'video/mp4';
    await uploadFileToSupabase(supabase, bucket, remotePath, localFile, mime);
    uploadedFiles.push(remotePath);
  }

  let videoUrl: string;
  if (env.supabasePublicBucket) {
    const { data } = supabase.storage.from(bucket).getPublicUrl(videoStoragePath);
    videoUrl = data.publicUrl;
  } else {
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(videoStoragePath, 60 * 60 * 24);
    if (error || !data?.signedUrl) {
      throw new Error(`Failed to create signed URL for ${videoStoragePath}: ${error?.message}`);
    }
    videoUrl = data.signedUrl;
  }

  return {
    provider: 'supabase',
    bucket,
    basePath,
    videoUrl,
    localVideoPath: params.finalVideoPath,
    uploadedFiles,
  };
}
