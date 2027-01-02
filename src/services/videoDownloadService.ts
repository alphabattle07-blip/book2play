import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { renewMediaAssetUrl, resolveVideoUrl } from './animationApi';

const DOWNLOADS_INDEX_KEY = '@book2play/downloaded_videos_v1';
const VIDEOS_SUBDIR = 'book2play-videos';

export type DownloadedVideoKind = 'chapter' | 'full_book';

export interface DownloadedVideoRecord {
  id: string;
  kind: DownloadedVideoKind;
  bookId: string;
  chapterId?: string;
  bookTitle: string;
  title: string;
  localUri: string;
  remoteUrl: string;
  videoAssetId?: string;
  fileSizeBytes: number;
  durationSeconds?: number;
  savedToGallery: boolean;
  downloadedAt: string;
}

export interface DownloadVideoInput {
  kind: DownloadedVideoKind;
  bookId: string;
  chapterId?: string;
  bookTitle: string;
  title: string;
  videoUrl: string;
  videoAssetId?: string;
  durationSeconds?: number;
  authToken?: string | null;
  saveToGallery?: boolean;
  onProgress?: (progress: { percent: number; bytesWritten: number; totalBytes: number }) => void;
  signal?: AbortSignal;
}

export interface DownloadVideoOutcome {
  record: DownloadedVideoRecord;
  alreadyExisted: boolean;
  savedToGallery: boolean;
  galleryPermissionDenied?: boolean;
}

export function getVideoDownloadId(params: {
  kind: DownloadedVideoKind;
  bookId: string;
  chapterId?: string;
}): string {
  return params.kind === 'full_book'
    ? `full:${params.bookId}`
    : `chapter:${params.bookId}:${params.chapterId || 'ch'}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sanitizeFilenameSegment(input: string, maxLen = 40): string {
  const cleaned = input
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '_')
    .slice(0, maxLen);
  return cleaned || 'Video';
}

function buildTargetFileName(params: {
  kind: DownloadedVideoKind;
  bookTitle: string;
  title: string;
  id: string;
}): string {
  const bookPart = sanitizeFilenameSegment(params.bookTitle, 28);
  const titlePart =
    params.kind === 'full_book'
      ? 'Full_Movie'
      : sanitizeFilenameSegment(params.title, 28);
  // Short deterministic suffix prevents filename collisions across books/chapters
  let hash = 0;
  for (let i = 0; i < params.id.length; i += 1) {
    hash = (hash * 31 + params.id.charCodeAt(i)) >>> 0;
  }
  const suffix = hash.toString(36).slice(0, 6);
  return `Book2Play_${bookPart}_${titlePart}_${suffix}.mp4`;
}

function getDownloadsDirectory(): Directory {
  const dir = new Directory(Paths.document, VIDEOS_SUBDIR);
  if (!dir.exists) {
    dir.create({ idempotent: true, intermediates: true });
  }
  return dir;
}

function isLocalFileValid(uri: string): { valid: boolean; size: number } {
  if (!uri || Platform.OS === 'web') return { valid: false, size: 0 };
  try {
    const file = new File(uri);
    if (file.exists && file.size > 10_000) {
      return { valid: true, size: file.size };
    }
  } catch {
    // Ignore invalid file URI
  }
  return { valid: false, size: 0 };
}

async function readRawIndex(): Promise<Record<string, DownloadedVideoRecord>> {
  try {
    const raw = await AsyncStorage.getItem(DOWNLOADS_INDEX_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, DownloadedVideoRecord>)
      : {};
  } catch {
    return {};
  }
}

async function writeRawIndex(index: Record<string, DownloadedVideoRecord>): Promise<void> {
  try {
    await AsyncStorage.setItem(DOWNLOADS_INDEX_KEY, JSON.stringify(index));
  } catch {
    // Best-effort index persistence
  }
}

/**
 * Loads all locally downloaded videos and prunes any entries whose local MP4 was deleted externally.
 */
export async function loadDownloadedVideosIndex(): Promise<Record<string, DownloadedVideoRecord>> {
  const raw = await readRawIndex();
  if (Platform.OS === 'web') return raw;

  const verified: Record<string, DownloadedVideoRecord> = {};
  let changed = false;

  for (const [id, rec] of Object.entries(raw)) {
    const check = isLocalFileValid(rec.localUri);
    if (check.valid) {
      verified[id] =
        check.size !== rec.fileSizeBytes ? { ...rec, fileSizeBytes: check.size } : rec;
    } else {
      changed = true;
    }
  }

  if (changed) {
    await writeRawIndex(verified);
  }
  return verified;
}

export async function getDownloadedVideo(id: string): Promise<DownloadedVideoRecord | null> {
  const index = await loadDownloadedVideosIndex();
  return index[id] || null;
}

/**
 * Saves an already-downloaded local MP4 file to the device's Gallery / Photos library.
 */
export async function saveLocalVideoToGallery(
  localUri: string,
): Promise<{ saved: boolean; permissionDenied?: boolean }> {
  if (Platform.OS === 'web') {
    return { saved: false };
  }
  try {
    const perm = await requestPermissionsAsync(true, ['video']);
    if (!perm.granted) {
      return { saved: false, permissionDenied: true };
    }
    await Asset.create(localUri);
    return { saved: true };
  } catch (err: any) {
    const msg = String(err?.message || '').toLowerCase();
    if (msg.includes('permission') || msg.includes('denied')) {
      return { saved: false, permissionDenied: true };
    }
    throw err;
  }
}

/**
 * Downloads a generated chapter or full-book MP4 to persistent phone storage for offline playback
 * AND saves a copy into the device's Gallery / Photos library.
 */
export async function downloadGeneratedVideo(
  params: DownloadVideoInput,
): Promise<DownloadVideoOutcome> {
  const id = getVideoDownloadId({
    kind: params.kind,
    bookId: params.bookId,
    chapterId: params.chapterId,
  });
  const resolvedUrl = resolveVideoUrl(params.videoUrl);

  // Web fallback: trigger browser download directly
  if (Platform.OS === 'web') {
    if (typeof document !== 'undefined') {
      const a = document.createElement('a');
      a.href = resolvedUrl;
      a.download = buildTargetFileName({
        kind: params.kind,
        bookTitle: params.bookTitle,
        title: params.title,
        id,
      });
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
    const webRecord: DownloadedVideoRecord = {
      id,
      kind: params.kind,
      bookId: params.bookId,
      chapterId: params.chapterId,
      bookTitle: params.bookTitle,
      title: params.title,
      localUri: resolvedUrl,
      remoteUrl: resolvedUrl,
      videoAssetId: params.videoAssetId,
      fileSizeBytes: 0,
      durationSeconds: params.durationSeconds,
      savedToGallery: true,
      downloadedAt: new Date().toISOString(),
    };
    return { record: webRecord, alreadyExisted: false, savedToGallery: true };
  }

  const shouldSaveToGallery = params.saveToGallery !== false;
  const existing = await getDownloadedVideo(id);

  // Reuse already-downloaded verified local MP4 without wasting bandwidth
  if (existing && isLocalFileValid(existing.localUri).valid) {
    let savedToGallery = existing.savedToGallery;
    let galleryPermissionDenied = false;

    if (shouldSaveToGallery && !existing.savedToGallery) {
      try {
        const res = await saveLocalVideoToGallery(existing.localUri);
        savedToGallery = res.saved;
        galleryPermissionDenied = Boolean(res.permissionDenied);
      } catch {
        // Keep local offline file intact even if gallery save fails
      }
    }

    const updated: DownloadedVideoRecord = {
      ...existing,
      savedToGallery,
    };
    if (savedToGallery !== existing.savedToGallery) {
      const idx = await readRawIndex();
      idx[id] = updated;
      await writeRawIndex(idx);
    }

    params.onProgress?.({
      percent: 100,
      bytesWritten: updated.fileSizeBytes,
      totalBytes: updated.fileSizeBytes,
    });

    return {
      record: updated,
      alreadyExisted: true,
      savedToGallery,
      galleryPermissionDenied,
    };
  }

  const dir = getDownloadsDirectory();
  const fileName = buildTargetFileName({
    kind: params.kind,
    bookTitle: params.bookTitle,
    title: params.title,
    id,
  });
  const destFile = new File(dir, fileName);

  const performDownload = async (urlToFetch: string): Promise<File> => {
    const headers: Record<string, string> = {};
    if (params.authToken && !urlToFetch.includes('supabase.co')) {
      headers.Authorization = `Bearer ${params.authToken}`;
    }

    return File.downloadFileAsync(urlToFetch, destFile, {
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      idempotent: true,
      signal: params.signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        const percent =
          totalBytes > 0
            ? Math.min(99, Math.max(1, Math.round((bytesWritten / totalBytes) * 100)))
            : 0;
        params.onProgress?.({ percent, bytesWritten, totalBytes });
      },
    });
  };

  let downloadedFile: File;
  try {
    downloadedFile = await performDownload(resolvedUrl);
  } catch (firstErr: any) {
    // Clean up any partial file left on Android before retrying or failing
    try {
      if (destFile.exists) destFile.delete();
    } catch {
      // Ignore cleanup errors
    }

    if (firstErr?.name === 'AbortError' || params.signal?.aborted) {
      throw firstErr;
    }

    // If signed URL expired, renew once and retry automatically
    if (params.videoAssetId) {
      const renewed = await renewMediaAssetUrl(params.videoAssetId, params.authToken);
      if (renewed?.playbackUrl) {
        try {
          downloadedFile = await performDownload(resolveVideoUrl(renewed.playbackUrl));
        } catch (retryErr) {
          try {
            if (destFile.exists) destFile.delete();
          } catch {
            // Ignore cleanup errors
          }
          throw retryErr;
        }
      } else {
        throw firstErr;
      }
    } else {
      throw firstErr;
    }
  }

  if (!downloadedFile.exists || downloadedFile.size < 10_000) {
    try {
      if (downloadedFile.exists) downloadedFile.delete();
    } catch {
      // Ignore
    }
    throw new Error('Downloaded video file was incomplete. Please try again.');
  }

  let savedToGallery = false;
  let galleryPermissionDenied = false;

  if (shouldSaveToGallery) {
    try {
      const galleryRes = await saveLocalVideoToGallery(downloadedFile.uri);
      savedToGallery = galleryRes.saved;
      galleryPermissionDenied = Boolean(galleryRes.permissionDenied);
    } catch {
      // Keep offline download intact even if gallery API is unavailable
      savedToGallery = false;
    }
  }

  const record: DownloadedVideoRecord = {
    id,
    kind: params.kind,
    bookId: params.bookId,
    chapterId: params.chapterId,
    bookTitle: params.bookTitle,
    title: params.title,
    localUri: downloadedFile.uri,
    remoteUrl: resolvedUrl,
    videoAssetId: params.videoAssetId,
    fileSizeBytes: downloadedFile.size,
    durationSeconds: params.durationSeconds,
    savedToGallery,
    downloadedAt: new Date().toISOString(),
  };

  const index = await readRawIndex();
  index[id] = record;
  await writeRawIndex(index);

  params.onProgress?.({
    percent: 100,
    bytesWritten: record.fileSizeBytes,
    totalBytes: record.fileSizeBytes,
  });

  return {
    record,
    alreadyExisted: false,
    savedToGallery,
    galleryPermissionDenied,
  };
}

/**
 * Updates an already-downloaded video record after saving to device Gallery.
 */
export async function saveDownloadedRecordToGallery(
  record: DownloadedVideoRecord,
): Promise<{ record: DownloadedVideoRecord; saved: boolean; permissionDenied?: boolean }> {
  const res = await saveLocalVideoToGallery(record.localUri);
  const updated: DownloadedVideoRecord = {
    ...record,
    savedToGallery: record.savedToGallery || res.saved,
  };
  if (res.saved && !record.savedToGallery) {
    const index = await readRawIndex();
    index[record.id] = updated;
    await writeRawIndex(index);
  }
  return {
    record: updated,
    saved: res.saved,
    permissionDenied: res.permissionDenied,
  };
}

/**
 * Opens the native Android/iOS Share Sheet so users can send or save the MP4 anywhere.
 */
export async function shareDownloadedVideo(record: DownloadedVideoRecord): Promise<void> {
  if (Platform.OS === 'web') return;
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('Sharing is not available on this device.');
  }
  await Sharing.shareAsync(record.localUri, {
    mimeType: 'video/mp4',
    UTI: 'public.mpeg-4',
    dialogTitle: `${record.bookTitle} — ${record.title}`,
  });
}

/**
 * Deletes ONLY the local downloaded copy on this device (never affects shared server assets).
 */
export async function removeDownloadedVideo(id: string): Promise<void> {
  const index = await readRawIndex();
  const target = index[id];
  if (target && Platform.OS !== 'web') {
    try {
      const file = new File(target.localUri);
      if (file.exists) {
        file.delete();
      }
    } catch {
      // Ignore file already removed
    }
  }
  delete index[id];
  await writeRawIndex(index);
}
