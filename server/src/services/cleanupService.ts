import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { env } from '../config/env.js';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';

export interface CleanupReport {
  ranAt: string;
  retentionMinutes: number;
  deletedPathsCount: number;
  freedBytes: number;
  skippedActiveCount: number;
  categories: {
    fullBookWorkDeleted: number;
    chapterIntermediateDeleted: number;
    uploadTempDeleted: number;
    orphanTmpFilesDeleted: number;
  };
  protectedPermanentRoots: string[];
}

// Permanent directories inside env.outputDir that scheduled temp cleanup MUST NEVER delete
const PROTECTED_TOP_LEVEL_DIRS = new Set([
  'objects',
  'uploaded_books',
  'audio-summaries',
]);

// Intermediate sub-folders created inside chapter workDirs that are strictly temporary
const CHAPTER_TEMP_SUBDIRS = [
  'muxed_scenes',
  'raster_assets',
  'scenes',
  'narration',
];

let cleanupTimer: ReturnType<typeof setInterval> | null = null;

async function getPathSizeBytes(targetPath: string): Promise<number> {
  try {
    const stat = await fs.stat(targetPath);
    if (stat.isFile()) return stat.size;
    if (!stat.isDirectory()) return 0;
    const entries = await fs.readdir(targetPath, { withFileTypes: true });
    let sum = 0;
    for (const entry of entries) {
      sum += await getPathSizeBytes(path.join(targetPath, entry.name));
    }
    return sum;
  } catch {
    return 0;
  }
}

/**
 * Safely deletes intermediate rendering files inside a chapter's temporary working directory
 * IMMEDIATELY after the validated chapter MP4 has been uploaded to persistent object storage,
 * verified readable, and registered READY in Neon.
 *
 * NEVER deletes anything inside `server/output/objects/`, `uploaded_books/`, or `audio-summaries/`.
 */
export async function cleanupChapterWorkingDirectory(workDir: string): Promise<{
  freedBytes: number;
  removedCount: number;
}> {
  const resolvedWork = path.resolve(workDir);
  const objectsRoot = path.resolve(env.outputDir, 'objects');
  const uploadsRoot = path.resolve(env.outputDir, 'uploaded_books');

  // Defense-in-depth guard: never touch permanent object store or user uploads
  if (
    resolvedWork.startsWith(objectsRoot) ||
    resolvedWork.startsWith(uploadsRoot)
  ) {
    return { freedBytes: 0, removedCount: 0 };
  }

  let freedBytes = 0;
  let removedCount = 0;

  // Remove intermediate rendering directories and working MP4 duplicates
  const targets = [
    ...CHAPTER_TEMP_SUBDIRS.map((d) => path.join(resolvedWork, d)),
    path.join(resolvedWork, 'animation.mp4'),
    path.join(resolvedWork, 'verified_cached.mp4'),
    path.join(resolvedWork, 'whiteboard_render_plan.json'),
  ];

  for (const target of targets) {
    try {
      await fs.access(target);
      const bytes = await getPathSizeBytes(target);
      await fs.rm(target, { recursive: true, force: true });
      freedBytes += bytes;
      removedCount += 1;
    } catch {
      // Already absent
    }
  }

  return { freedBytes, removedCount };
}

/**
 * Queries Neon for active (non-terminal) chapter & full-book jobs so cleanup
 * NEVER removes files belonging to an in-progress job.
 */
async function getActiveJobMarkers(): Promise<{
  activeChapterPaths: Set<string>;
  activeFullBookJobPrefixes: Set<string>;
}> {
  const activeChapterPaths = new Set<string>();
  const activeFullBookJobPrefixes = new Set<string>();

  if (!isDatabaseConfigured()) {
    return { activeChapterPaths, activeFullBookJobPrefixes };
  }

  try {
    await ensureAuthSchema();
    const sql = getSql();

    const chRows = (await sql`
      SELECT book_id, chapter_id
      FROM chapter_generation_jobs
      WHERE status NOT IN ('READY', 'FAILED')
        AND updated_at > NOW() - INTERVAL '2 hours'
    `) as Array<{ book_id: string; chapter_id: string }>;

    for (const r of chRows) {
      const safeBook = r.book_id.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
      const safeCh = r.chapter_id.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
      activeChapterPaths.add(`${safeBook}/${safeCh}`);
    }

    const fbRows = (await sql`
      SELECT job_id
      FROM full_book_video_jobs
      WHERE status NOT IN ('READY', 'FAILED')
        AND updated_at > NOW() - INTERVAL '4 hours'
    `) as Array<{ job_id: string }>;

    for (const r of fbRows) {
      activeFullBookJobPrefixes.add(r.job_id.slice(0, 8));
    }
  } catch (err) {
    console.warn('[cleanupService] Could not query active jobs from Neon; skipping aggressive cleanup:', err);
  }

  return { activeChapterPaths, activeFullBookJobPrefixes };
}

/**
 * Recursively finds orphaned `*.tmp` atomic-write remnants inside `server/output/objects/`
 * older than cutoffMs and removes ONLY `.tmp` files (never `.mp4`, `.png`, `.wav`, `.json`).
 */
async function cleanOrphanTmpFilesInObjectStore(
  dir: string,
  cutoffMs: number,
): Promise<{ count: number; bytes: number }> {
  let count = 0;
  let bytes = 0;
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const sub = await cleanOrphanTmpFilesInObjectStore(full, cutoffMs);
        count += sub.count;
        bytes += sub.bytes;
      } else if (entry.isFile() && entry.name.endsWith('.tmp')) {
        const stat = await fs.stat(full);
        if (stat.mtimeMs < cutoffMs) {
          await fs.unlink(full).catch(() => {});
          count += 1;
          bytes += stat.size;
        }
      }
    }
  } catch {
    // Directory may not exist yet
  }
  return { count, bytes };
}

/**
 * Runs a full reference-aware temporary file cleanup pass:
 * 1. Abandoned full-book FFmpeg assembly workdirs (`output/full-book-work/`).
 * 2. Abandoned multipart PDF upload temp files (`os.tmpdir()/book2play-pdf-uploads/`).
 * 3. Stale intermediate chapter rendering subdirs (`muxed_scenes`, `raster_assets`, `scenes`, `narration`).
 * 4. Orphaned `.tmp` partial write files inside `output/objects/`.
 *
 * Permanent assets in `output/objects/`, user PDFs in `output/uploaded_books/`,
 * and cached podcasts in `output/audio-summaries/` are NEVER deleted.
 */
export async function runReferenceAwareTempCleanup(options: {
  retentionMinutes?: number;
} = {}): Promise<CleanupReport> {
  const retentionMinutes = Math.max(
    0,
    options.retentionMinutes ?? env.tempFileRetentionMinutes,
  );
  const cutoffMs = Date.now() - retentionMinutes * 60 * 1000;
  const { activeChapterPaths, activeFullBookJobPrefixes } = await getActiveJobMarkers();

  let deletedPathsCount = 0;
  let freedBytes = 0;
  let skippedActiveCount = 0;
  const categories = {
    fullBookWorkDeleted: 0,
    chapterIntermediateDeleted: 0,
    uploadTempDeleted: 0,
    orphanTmpFilesDeleted: 0,
  };

  // 1. Clean abandoned full-book assembly temp workdirs
  const fullBookWorkRoot = path.join(env.outputDir, 'full-book-work');
  try {
    const entries = await fs.readdir(fullBookWorkRoot, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(fullBookWorkRoot, entry.name);
      const isActive = Array.from(activeFullBookJobPrefixes).some((prefix) =>
        entry.name.endsWith(`-${prefix}`),
      );
      if (isActive) {
        skippedActiveCount += 1;
        continue;
      }
      const stat = await fs.stat(fullPath);
      if (stat.mtimeMs <= cutoffMs) {
        const size = await getPathSizeBytes(fullPath);
        await fs.rm(fullPath, { recursive: true, force: true });
        deletedPathsCount += 1;
        freedBytes += size;
        categories.fullBookWorkDeleted += 1;
      }
    }
  } catch {
    // Directory may not exist yet
  }

  // 2. Clean abandoned temporary PDF upload files in OS tmpdir
  const pdfTmpDir = path.join(os.tmpdir(), 'book2play-pdf-uploads');
  try {
    const entries = await fs.readdir(pdfTmpDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(pdfTmpDir, entry.name);
      const stat = await fs.stat(fullPath);
      if (stat.mtimeMs <= cutoffMs) {
        const size = await getPathSizeBytes(fullPath);
        await fs.rm(fullPath, { recursive: true, force: true });
        deletedPathsCount += 1;
        freedBytes += size;
        categories.uploadTempDeleted += 1;
      }
    }
  } catch {
    // Directory may not exist yet
  }

  // 3. Clean stale intermediate subdirs in chapter working folders (NEVER touching permanent roots!)
  try {
    const topEntries = await fs.readdir(env.outputDir, { withFileTypes: true });
    for (const bookEntry of topEntries) {
      if (!bookEntry.isDirectory()) continue;
      if (
        PROTECTED_TOP_LEVEL_DIRS.has(bookEntry.name) ||
        bookEntry.name === 'full-book-work'
      ) {
        continue;
      }
      const bookDir = path.join(env.outputDir, bookEntry.name);
      const chEntries = await fs.readdir(bookDir, { withFileTypes: true });
      for (const chEntry of chEntries) {
        if (!chEntry.isDirectory()) continue;
        const key = `${bookEntry.name}/${chEntry.name}`;
        if (activeChapterPaths.has(key)) {
          skippedActiveCount += 1;
          continue;
        }
        const chDir = path.join(bookDir, chEntry.name);
        for (const sub of CHAPTER_TEMP_SUBDIRS) {
          const subPath = path.join(chDir, sub);
          try {
            const stat = await fs.stat(subPath);
            if (stat.mtimeMs <= cutoffMs) {
              const size = await getPathSizeBytes(subPath);
              await fs.rm(subPath, { recursive: true, force: true });
              deletedPathsCount += 1;
              freedBytes += size;
              categories.chapterIntermediateDeleted += 1;
            }
          } catch {
            // Subdir absent
          }
        }
      }
    }
  } catch {
    // outputDir absent
  }

  // 4. Clean orphaned .tmp atomic-write fragments inside output/objects/
  const objectsRoot = path.join(env.outputDir, 'objects');
  const tmpRes = await cleanOrphanTmpFilesInObjectStore(objectsRoot, cutoffMs);
  deletedPathsCount += tmpRes.count;
  freedBytes += tmpRes.bytes;
  categories.orphanTmpFilesDeleted = tmpRes.count;

  return {
    ranAt: new Date().toISOString(),
    retentionMinutes,
    deletedPathsCount,
    freedBytes,
    skippedActiveCount,
    categories,
    protectedPermanentRoots: Array.from(PROTECTED_TOP_LEVEL_DIRS),
  };
}

/**
 * Measures current temporary storage bytes on disk for storage monitoring & cost warnings.
 */
export async function measureTemporaryStorageBytes(): Promise<number> {
  let total = 0;

  total += await getPathSizeBytes(path.join(env.outputDir, 'full-book-work'));
  total += await getPathSizeBytes(path.join(os.tmpdir(), 'book2play-pdf-uploads'));

  try {
    const topEntries = await fs.readdir(env.outputDir, { withFileTypes: true });
    for (const bookEntry of topEntries) {
      if (!bookEntry.isDirectory()) continue;
      if (
        PROTECTED_TOP_LEVEL_DIRS.has(bookEntry.name) ||
        bookEntry.name === 'full-book-work'
      ) {
        continue;
      }
      const bookDir = path.join(env.outputDir, bookEntry.name);
      const chEntries = await fs.readdir(bookDir, { withFileTypes: true });
      for (const chEntry of chEntries) {
        if (!chEntry.isDirectory()) continue;
        const chDir = path.join(bookDir, chEntry.name);
        for (const sub of CHAPTER_TEMP_SUBDIRS) {
          total += await getPathSizeBytes(path.join(chDir, sub));
        }
      }
    }
  } catch {
    // Ignore missing dirs
  }

  return total;
}

export function startScheduledCleanupService(options: {
  onAfterCycle?: () => Promise<void>;
} = {}): void {
  if (cleanupTimer) return;
  const intervalMs = Math.max(5, env.cleanupIntervalMinutes) * 60 * 1000;

  const runCycle = async (label: string) => {
    try {
      const rep = await runReferenceAwareTempCleanup();
      if (rep.deletedPathsCount > 0) {
        console.log(
          `[cleanupService] ${label} cleanup removed ${rep.deletedPathsCount} temp item(s), freed ${(rep.freedBytes / (1024 * 1024)).toFixed(2)} MB.`,
        );
      }
      if (options.onAfterCycle) {
        await options.onAfterCycle();
      }
    } catch (err) {
      console.warn(`[cleanupService] ${label} cleanup error:`, err);
    }
  };

  // Initial gentle pass 20s after server startup
  const startupTimeout = setTimeout(() => {
    void runCycle('Startup');
  }, 20_000);
  startupTimeout.unref?.();

  cleanupTimer = setInterval(() => {
    void runCycle('Scheduled');
  }, intervalMs);
  cleanupTimer.unref?.();
}
