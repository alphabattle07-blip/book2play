import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';
import { measureTemporaryStorageBytes } from './cleanupService.js';
import { chapterJobLimiter, ffmpegLimiter } from './concurrencyLimiter.js';
import { getActiveStorageProvider } from './storageService.js';

export interface StorageWarning {
  code: 'BUDGET_THRESHOLD' | 'TEMP_STORAGE_HIGH' | 'RAPID_GROWTH_24H' | 'MISSING_ASSETS' | 'FAILED_JOBS_HIGH';
  severity: 'warning' | 'critical';
  message: string;
}

export interface StorageMonitoringReport {
  collectedAt: string;
  storageProvider: string;
  thresholds: {
    budgetMb: number;
    warnPercent: number;
    tempWarnMb: number;
    growthWarnMb24h: number;
  };
  usage: {
    totalRegisteredObjectBytes: number;
    totalRegisteredObjectMb: number;
    localObjectsDiskBytes: number;
    tempStorageBytes: number;
    tempStorageMb: number;
    budgetUsedPercent: number;
    growthBytes24h: number;
    growthMb24h: number;
  };
  counts: {
    canonicalBooksTotal: number;
    sharedCanonicalBooks: number;
    privateUserBooks: number;
    chapterVideosReady: number;
    fullBookVideosReady: number;
    sceneImagesReady: number;
    audioAssetsReady: number;
    audioSummariesCount: number;
    missingOrInvalidAssets: number;
    activeJobsCount: number;
    failedJobsCount: number;
  };
  concurrency: {
    ffmpeg: typeof ffmpegLimiter.stats;
    chapterJobs: typeof chapterJobLimiter.stats;
  };
  warnings: StorageWarning[];
}

async function measureDirectoryBytes(dir: string): Promise<number> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    let sum = 0;
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        sum += await measureDirectoryBytes(full);
      } else if (entry.isFile()) {
        const stat = await fs.stat(full);
        sum += stat.size;
      }
    }
    return sum;
  } catch {
    return 0;
  }
}

export async function collectStorageMetrics(options: {
  recordSnapshot?: boolean;
} = {}): Promise<StorageMonitoringReport> {
  const storageProvider = getActiveStorageProvider();
  const tempStorageBytes = await measureTemporaryStorageBytes();
  const localObjectsDiskBytes = await measureDirectoryBytes(path.join(env.outputDir, 'objects'));

  let totalRegisteredObjectBytes = 0;
  let chapterVideosReady = 0;
  let fullBookVideosReady = 0;
  let sceneImagesReady = 0;
  let audioAssetsReady = 0;
  let missingOrInvalidAssets = 0;
  let canonicalBooksTotal = 0;
  let sharedCanonicalBooks = 0;
  let privateUserBooks = 0;
  let audioSummariesCount = 0;
  let activeJobsCount = 0;
  let failedJobsCount = 0;
  let growthBytes24h = 0;

  if (isDatabaseConfigured()) {
    await ensureAuthSchema();
    const sql = getSql();

    // Single aggregated query over animation_assets (no N+1!)
    const assetAgg = (await sql`
      SELECT
        asset_type,
        status,
        COUNT(*)::int AS cnt,
        COALESCE(SUM(file_size_bytes), 0)::bigint AS total_bytes
      FROM animation_assets
      GROUP BY asset_type, status
    `) as Array<{ asset_type: string; status: string; cnt: number; total_bytes: string }>;

    for (const row of assetAgg) {
      const cnt = Number(row.cnt || 0);
      const bytes = Number(row.total_bytes || 0);
      if (row.status === 'READY') {
        totalRegisteredObjectBytes += bytes;
        if (row.asset_type === 'CHAPTER_VIDEO') chapterVideosReady += cnt;
        else if (row.asset_type === 'FULL_BOOK_VIDEO') fullBookVideosReady += cnt;
        else if (row.asset_type === 'SCENE_IMAGE') sceneImagesReady += cnt;
        else if (row.asset_type === 'CHAPTER_AUDIO') audioAssetsReady += cnt;
      } else if (row.status === 'MISSING' || row.status === 'INVALID') {
        missingOrInvalidAssets += cnt;
      }
    }

    const bookAgg = (await sql`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE access_scope = 'SHARED_REUSABLE' AND reuse_permitted = TRUE)::int AS shared_cnt,
        COUNT(*) FILTER (WHERE access_scope = 'PRIVATE_OWNER_ONLY')::int AS private_cnt
      FROM canonical_books
    `) as Array<{ total: number; shared_cnt: number; private_cnt: number }>;

    if (bookAgg[0]) {
      canonicalBooksTotal = Number(bookAgg[0].total || 0);
      sharedCanonicalBooks = Number(bookAgg[0].shared_cnt || 0);
      privateUserBooks = Number(bookAgg[0].private_cnt || 0);
    }

    const podAgg = (await sql`SELECT COUNT(*)::int AS cnt FROM audio_summaries`) as Array<{ cnt: number }>;
    audioSummariesCount = Number(podAgg[0]?.cnt || 0);

    const chJobAgg = (await sql`
      SELECT
        COUNT(*) FILTER (WHERE status NOT IN ('READY', 'FAILED'))::int AS active_cnt,
        COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed_cnt
      FROM chapter_generation_jobs
    `) as Array<{ active_cnt: number; failed_cnt: number }>;

    const fbJobAgg = (await sql`
      SELECT
        COUNT(*) FILTER (WHERE status NOT IN ('READY', 'FAILED'))::int AS active_cnt,
        COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed_cnt
      FROM full_book_video_jobs
    `) as Array<{ active_cnt: number; failed_cnt: number }>;

    activeJobsCount =
      Number(chJobAgg[0]?.active_cnt || 0) + Number(fbJobAgg[0]?.active_cnt || 0);
    failedJobsCount =
      Number(chJobAgg[0]?.failed_cnt || 0) + Number(fbJobAgg[0]?.failed_cnt || 0);

    // Calculate 24h growth from earliest snapshot in the last 24h
    const baselineRows = (await sql`
      SELECT total_object_bytes
      FROM storage_usage_snapshots
      WHERE recorded_at >= NOW() - INTERVAL '24 hours'
      ORDER BY recorded_at ASC
      LIMIT 1
    `) as Array<{ total_object_bytes: string }>;

    if (baselineRows[0]) {
      growthBytes24h = Math.max(
        0,
        totalRegisteredObjectBytes - Number(baselineRows[0].total_object_bytes || 0),
      );
    }
  }

  const effectiveTotalBytes = Math.max(totalRegisteredObjectBytes, localObjectsDiskBytes);
  const totalRegisteredObjectMb = Number((effectiveTotalBytes / (1024 * 1024)).toFixed(2));
  const tempStorageMb = Number((tempStorageBytes / (1024 * 1024)).toFixed(2));
  const growthMb24h = Number((growthBytes24h / (1024 * 1024)).toFixed(2));
  const budgetUsedPercent =
    env.storageBudgetMb > 0
      ? Number(((totalRegisteredObjectMb / env.storageBudgetMb) * 100).toFixed(1))
      : 0;

  const warnings: StorageWarning[] = [];
  if (budgetUsedPercent >= env.storageWarnPercent) {
    warnings.push({
      code: 'BUDGET_THRESHOLD',
      severity: budgetUsedPercent >= 95 ? 'critical' : 'warning',
      message: `Object storage usage is at ${budgetUsedPercent}% (${totalRegisteredObjectMb} MB / ${env.storageBudgetMb} MB budget).`,
    });
  }
  if (tempStorageMb >= env.tempStorageWarnMb) {
    warnings.push({
      code: 'TEMP_STORAGE_HIGH',
      severity: 'warning',
      message: `Temporary storage is ${tempStorageMb} MB (exceeds ${env.tempStorageWarnMb} MB threshold). Run temp cleanup.`,
    });
  }
  if (growthMb24h >= env.storageGrowthWarnMb24h) {
    warnings.push({
      code: 'RAPID_GROWTH_24H',
      severity: 'warning',
      message: `Storage grew by ${growthMb24h} MB over the past 24h (threshold: ${env.storageGrowthWarnMb24h} MB).`,
    });
  }
  if (missingOrInvalidAssets > 0) {
    warnings.push({
      code: 'MISSING_ASSETS',
      severity: 'warning',
      message: `${missingOrInvalidAssets} registered asset(s) are marked MISSING or INVALID and will self-repair on next request.`,
    });
  }

  const report: StorageMonitoringReport = {
    collectedAt: new Date().toISOString(),
    storageProvider,
    thresholds: {
      budgetMb: env.storageBudgetMb,
      warnPercent: env.storageWarnPercent,
      tempWarnMb: env.tempStorageWarnMb,
      growthWarnMb24h: env.storageGrowthWarnMb24h,
    },
    usage: {
      totalRegisteredObjectBytes: effectiveTotalBytes,
      totalRegisteredObjectMb,
      localObjectsDiskBytes,
      tempStorageBytes,
      tempStorageMb,
      budgetUsedPercent,
      growthBytes24h,
      growthMb24h,
    },
    counts: {
      canonicalBooksTotal,
      sharedCanonicalBooks,
      privateUserBooks,
      chapterVideosReady,
      fullBookVideosReady,
      sceneImagesReady,
      audioAssetsReady,
      audioSummariesCount,
      missingOrInvalidAssets,
      activeJobsCount,
      failedJobsCount,
    },
    concurrency: {
      ffmpeg: ffmpegLimiter.stats,
      chapterJobs: chapterJobLimiter.stats,
    },
    warnings,
  };

  if (options.recordSnapshot && isDatabaseConfigured()) {
    try {
      const sql = getSql();
      await sql`
        INSERT INTO storage_usage_snapshots (
          storage_provider,
          total_object_bytes,
          temp_storage_bytes,
          canonical_books_count,
          chapter_videos_count,
          full_book_videos_count,
          scene_images_count,
          audio_assets_count,
          failed_jobs_count,
          warnings_json
        )
        VALUES (
          ${storageProvider},
          ${effectiveTotalBytes},
          ${tempStorageBytes},
          ${canonicalBooksTotal},
          ${chapterVideosReady},
          ${fullBookVideosReady},
          ${sceneImagesReady},
          ${audioAssetsReady},
          ${failedJobsCount},
          ${JSON.stringify(warnings)}::jsonb
        )
      `;
    } catch (err) {
      console.warn('[storageMonitor] Failed to persist snapshot:', err);
    }
  }

  return report;
}

export async function getStorageHistory(limit = 30): Promise<
  Array<{
    id: string;
    totalObjectBytes: number;
    tempStorageBytes: number;
    chapterVideosCount: number;
    fullBookVideosCount: number;
    sceneImagesCount: number;
    audioAssetsCount: number;
    failedJobsCount: number;
    recordedAt: string;
  }>
> {
  if (!isDatabaseConfigured()) return [];
  await ensureAuthSchema();
  const sql = getSql();
  const clamped = Math.min(100, Math.max(1, limit));
  const rows = (await sql`
    SELECT * FROM storage_usage_snapshots
    ORDER BY recorded_at DESC
    LIMIT ${clamped}
  `) as any[];

  return rows.map((r) => ({
    id: String(r.id),
    totalObjectBytes: Number(r.total_object_bytes || 0),
    tempStorageBytes: Number(r.temp_storage_bytes || 0),
    chapterVideosCount: Number(r.chapter_videos_count || 0),
    fullBookVideosCount: Number(r.full_book_videos_count || 0),
    sceneImagesCount: Number(r.scene_images_count || 0),
    audioAssetsCount: Number(r.audio_assets_count || 0),
    failedJobsCount: Number(r.failed_jobs_count || 0),
    recordedAt: new Date(r.recorded_at).toISOString(),
  }));
}
