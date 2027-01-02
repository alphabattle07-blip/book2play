import { Queue, Worker } from 'bullmq';
import fs from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env.js';
import {
  generateBespokeEditorialSketch,
  generateSceneIllustrationFromPrompt,
} from '../illustrations/imageGenerationService.js';
import { VideoAttributionReport } from '../illustrations/licenceRegistry.js';
import {
  planChapterStoryboard,
  PlannedChapterStoryboard,
} from '../illustrations/scenePlanner.js';
import { getUsageSummary, recordUsage } from '../illustrations/usageTracker.js';
import { ChapterPlay } from '../schemas/chapterPlaySchema.js';
import { analyzeChapterToPlay } from '../services/aiAnalyzer.js';
import { generateWhiteboardAnimation } from '../services/animationEngine.js';
import { cleanupChapterWorkingDirectory } from '../services/cleanupService.js';
import {
  chapterJobLimiter,
  runWithRetryBackoff,
} from '../services/concurrencyLimiter.js';
import {
  AssetAccessPolicy,
  ChapterJobLifecycleStatus,
  computeChapterContentHash,
  computeNormalizedChapterTextHash,
  findLatestVerifiedChapterVideo,
  findReusableChapterAssetByTextHash,
  findReusableSceneManifestByTextHash,
  findSceneManifest,
  getAssetById,
  getChapterJobDb,
  getCurrentConfigVersion,
  hasRoboticFallbackAudio,
  markAssetStatus,
  persistAndRegisterAsset,
  pickConsistentVideoVoice,
  PIPELINE_PROMPT_VERSION,
  saveSceneManifest,
  upsertChapterJobDb,
} from '../services/assetRegistryService.js';
import {
  createPlaybackUrlForAsset,
  materializeObjectToLocalFile,
  sanitizeSegment,
  StoredAssetSummary,
  verifyObjectExists,
} from '../services/storageService.js';
import { getOrGenerateChapterAudio } from '../services/ttsService.js';
import {
  probeVideoFile,
  processAndCombineVideo,
  VideoProbeInfo,
} from '../services/videoProcessor.js';

// Keep legacy frontend-compatible status values while also exposing exact Phase 1 lifecycleStatus
export type AnimationJobStatus =
  | 'pending'
  | 'analyzing'
  | 'generating_animation'
  | 'generating_audio'
  | 'processing_video'
  | 'uploading'
  | 'completed'
  | 'failed';

export interface GenerateChapterJobInput {
  bookId: string;
  chapterId: string;
  chapterOrder?: number;
  bookTitle: string;
  chapterTitle: string;
  chapterContent: string;
  voice?: string;
  forceMock?: boolean;
  forceRegenerate?: boolean;
  configVersionOverride?: string;
  extraMissingTestQuery?: string;
  accessPolicy?: AssetAccessPolicy;
  requestingUserId?: string | null;
  priority?: 'high' | 'normal';
}

export interface ChapterReuseTelemetry {
  chapterVideoReused: boolean;
  sceneManifestReused: boolean;
  sceneImagesReusedCount: number;
  sceneImagesGeneratedCount: number;
  sceneImagesRepairedCount: number;
  audioReused: boolean;
  videoRendered: boolean;
  repairedMissingVideoObject: boolean;
}

export interface AnimationJobRecord {
  jobId: string;
  dedupeKey: string;
  bookId: string;
  chapterId: string;
  chapterOrder: number;
  contentHash: string;
  configVersion: string;
  status: AnimationJobStatus;
  lifecycleStatus: ChapterJobLifecycleStatus;
  progress: number;
  createdAt: string;
  updatedAt: string;
  error?: string;
  reuse?: ChapterReuseTelemetry;
  result?: {
    videoAssetId?: string;
    contentHash?: string;
    configVersion?: string;
    providerUsed: string;
    animationEngineUsed: string;
    ttsProviderUsed: string;
    videoUrl: string;
    localVideoPath: string;
    probe: VideoProbeInfo;
    storage: StoredAssetSummary;
    attribution?: VideoAttributionReport;
    illustrationMetrics?: PlannedChapterStoryboard['metrics'];
    characterBindings?: PlannedChapterStoryboard['characterBindings'];
    renderTimeMs: number;
    usageTotals?: Awaited<ReturnType<typeof getUsageSummary>>;
    reuse: ChapterReuseTelemetry;
    play: ChapterPlay;
  };
}

const jobsById = new Map<string, AnimationJobRecord>();
const activeJobByDedupeKey = new Map<string, string>();
const jobCompletionPromises = new Map<string, Promise<AnimationJobRecord>>();

let bullQueue: Queue | null = null;
let bullWorker: Worker | null = null;

/**
 * Clears in-memory job caches ONLY (never touches Neon DB or persistent object storage).
 * Useful for simulating a cold backend restart in automated acceptance tests.
 */
export function resetInMemoryAnimationState(): void {
  jobsById.clear();
  activeJobByDedupeKey.clear();
  jobCompletionPromises.clear();
}

function updateJob(
  jobId: string,
  patch: Partial<
    Pick<
      AnimationJobRecord,
      'status' | 'lifecycleStatus' | 'progress' | 'error' | 'result' | 'reuse'
    >
  >,
): AnimationJobRecord {
  const existing = jobsById.get(jobId);
  if (!existing) {
    throw new Error(`Job ${jobId} not found`);
  }
  const updated: AnimationJobRecord = {
    ...existing,
    ...patch,
    ...(patch.status === 'completed' ? { error: undefined } : {}),
    updatedAt: new Date().toISOString(),
  };
  jobsById.set(jobId, updated);

  void upsertChapterJobDb({
    jobId: updated.jobId,
    dedupeKey: updated.dedupeKey,
    bookId: updated.bookId,
    chapterId: updated.chapterId,
    chapterOrder: updated.chapterOrder,
    contentHash: updated.contentHash,
    configVersion: updated.configVersion,
    status: updated.lifecycleStatus,
    progress: updated.progress,
    reusedAssets: (updated.reuse || {}) as Record<string, unknown>,
    videoAssetId: updated.result?.videoAssetId || null,
    resultJson: updated.result
      ? {
          videoAssetId: updated.result.videoAssetId,
          videoUrl: updated.result.videoUrl,
          probe: updated.result.probe,
          reuse: updated.result.reuse,
          providerUsed: updated.result.providerUsed,
          ttsProviderUsed: updated.result.ttsProviderUsed,
        }
      : null,
    error: updated.error || null,
  });

  return updated;
}

/**
 * Ensures every AI-generated scene image referenced by a reused storyboard actually exists
 * in persistent object storage (and locally for the whiteboard renderer).
 * If any individual scene image object is missing or corrupted, repairs ONLY that missing image!
 */
async function verifyAndRepairStoryboardImages(params: {
  bookId: string;
  chapterId: string;
  configVersion: string;
  play: ChapterPlay;
  storyboard: PlannedChapterStoryboard;
}): Promise<{
  storyboard: PlannedChapterStoryboard;
  reusedCount: number;
  repairedCount: number;
  sceneAssetRefs: Array<{ sceneNumber: number; sceneId: string; imageAssetIds: string[] }>;
}> {
  let reusedCount = 0;
  let repairedCount = 0;
  const sceneAssetRefs: Array<{ sceneNumber: number; sceneId: string; imageAssetIds: string[] }> = [];

  for (const scene of params.storyboard.scenes) {
    const imageAssetIds: string[] = [];
    const playScene = params.play.scenes.find((s) => s.sceneNumber === scene.sceneNumber);

    for (const layer of scene.layers) {
      if (layer.source !== 'ai_generated') continue;

      let recovered = false;
      const localAbsPath = path.join(env.assetsDir, layer.localPath);

      if (layer.persistentAssetId) {
        const assetRecord = await getAssetById(layer.persistentAssetId);
        if (assetRecord && assetRecord.status === 'READY') {
          const check = await verifyObjectExists(
            assetRecord.storageKey,
            assetRecord.storageProvider,
            assetRecord.storageBucket,
            120,
          );
          if (check.exists) {
            // Materialize locally if missing on disk
            try {
              const stat = await fs.stat(localAbsPath);
              if (stat.size < 120) throw new Error('empty');
            } catch {
              await materializeObjectToLocalFile(
                assetRecord.storageKey,
                localAbsPath,
                assetRecord.storageProvider,
                assetRecord.storageBucket,
              );
            }
            imageAssetIds.push(assetRecord.id);
            reusedCount += 1;
            recovered = true;
          } else {
            console.warn(
              `[animationQueue] Scene image object missing for asset=${assetRecord.id} (${scene.sceneId}). Marking MISSING and repairing ONLY this image.`,
            );
            await markAssetStatus(assetRecord.id, 'MISSING');
          }
        }
      }

      if (!recovered) {
        // Surgically regenerate ONLY this broken scene image
        const ctx = {
          bookId: params.bookId,
          chapterId: params.chapterId,
          sceneId: scene.sceneId,
          configVersion: params.configVersion,
        };
        const repaired =
          playScene?.imagePrompt && playScene.imagePrompt.trim().length > 20
            ? await generateSceneIllustrationFromPrompt(playScene.imagePrompt, 'education', ctx)
            : await generateBespokeEditorialSketch(
                scene.backgroundDescription || scene.title,
                'education',
                ctx,
              );

        if (repaired?.persistentAssetId) {
          layer.assetId = repaired.asset.id;
          layer.localPath = repaired.asset.localPath;
          layer.persistentAssetId = repaired.persistentAssetId;
          imageAssetIds.push(repaired.persistentAssetId);
          repairedCount += 1;
        }
      }
    }

    sceneAssetRefs.push({
      sceneNumber: scene.sceneNumber,
      sceneId: scene.sceneId,
      imageAssetIds,
    });
  }

  return {
    storyboard: params.storyboard,
    reusedCount,
    repairedCount,
    sceneAssetRefs,
  };
}

function collectStoryboardImageRefs(
  storyboard: PlannedChapterStoryboard,
): Array<{ sceneNumber: number; sceneId: string; imageAssetIds: string[] }> {
  return storyboard.scenes.map((scene) => ({
    sceneNumber: scene.sceneNumber,
    sceneId: scene.sceneId,
    imageAssetIds: scene.layers
      .filter((l) => l.persistentAssetId)
      .map((l) => l.persistentAssetId as string),
  }));
}

/**
 * Checks Neon + persistent storage for an already-READY chapter video (for reopening the app
 * or another user/device opening the same book chapter without triggering ANY generation).
 * Supports both direct (bookId, chapterId) lookup and permission-checked cross-book/cross-device
 * reuse via normalized `chapterTextHash`!
 */
export async function getSavedChapterVideoRecord(params: {
  bookId: string;
  chapterId: string;
  expectedContentHash?: string;
  chapterTextHash?: string;
  configVersion?: string;
  requestingUserId?: string | null;
  allowCrossUserShared?: boolean;
}): Promise<AnimationJobRecord | null> {
  const configVersion = params.configVersion || getCurrentConfigVersion();
  const allowShared = params.allowCrossUserShared !== false;

  // 1. Check in-memory active job first (only if contentHash matches or wasn't constrained)
  for (const job of jobsById.values()) {
    if (
      job.bookId === params.bookId &&
      job.chapterId === params.chapterId &&
      job.configVersion === configVersion &&
      (!params.expectedContentHash || job.contentHash === params.expectedContentHash) &&
      job.status !== 'failed'
    ) {
      if (job.status === 'completed' && job.result?.videoAssetId) {
        const asset = await getAssetById(job.result.videoAssetId);
        if (asset && asset.status === 'READY') {
          const check = await verifyObjectExists(
            asset.storageKey,
            asset.storageProvider,
            asset.storageBucket,
            10_000,
          );
          if (!check.exists) {
            await markAssetStatus(asset.id, 'MISSING');
            jobsById.delete(job.jobId);
            activeJobByDedupeKey.delete(job.dedupeKey);
            continue;
          }
        }
      }
      return job;
    }
  }

  // 2. Check Neon permanent asset registry directly for (bookId, chapterId)
  let lookup = await findLatestVerifiedChapterVideo({
    bookId: params.bookId,
    chapterId: params.chapterId,
    expectedContentHash: params.expectedContentHash,
    configVersion,
  });

  // 3. Cross-device / cross-edition / cross-user reuse by normalized chapterTextHash (when permitted!)
  if (!lookup.hit && params.chapterTextHash) {
    const sharedLookup = await findReusableChapterAssetByTextHash({
      assetType: 'CHAPTER_VIDEO',
      chapterTextHash: params.chapterTextHash,
      configVersion,
      requestingUserId: params.requestingUserId,
      allowCrossUserShared: allowShared,
    });
    if (sharedLookup.hit) {
      lookup = sharedLookup;
    }
  }

  if (!lookup.hit) {
    return null;
  }

  // Never serve legacy cached chapter videos that were poisoned by choppy espeak-ng/say fallback audio
  if (hasRoboticFallbackAudio(lookup.asset)) {
    console.warn(
      `[animationQueue] Detected legacy robotic fallback audio in saved CHAPTER_VIDEO id=${lookup.asset.id}; marking INVALID for clean regeneration.`,
    );
    await markAssetStatus(lookup.asset.id, 'INVALID');
    return null;
  }

  const asset = lookup.asset;
  let manifest = await findSceneManifest({
    bookId: asset.bookId,
    chapterId: asset.chapterId || params.chapterId,
    contentHash: asset.contentHash,
    configVersion: asset.configVersion,
  });
  if (!manifest && params.chapterTextHash) {
    manifest = await findReusableSceneManifestByTextHash({
      chapterTextHash: params.chapterTextHash,
      configVersion: asset.configVersion,
      requestingUserId: params.requestingUserId,
      allowCrossUserShared: allowShared,
    });
  }

  const play: ChapterPlay = manifest?.play ||
    ((asset.metadataJson?.play as ChapterPlay | undefined) ?? {
      bookTitle: String(asset.metadataJson?.bookTitle || params.bookId),
      chapterTitle: String(asset.metadataJson?.chapterTitle || params.chapterId),
      chapterExplanation: '',
      coreMessage: '',
      importantLessons: [],
      practicalActions: [],
      sevenDayPlan: [],
      characters: [],
      scenes: [],
    });

  const probe: VideoProbeInfo = {
    durationSeconds: Number(asset.durationSeconds || 0),
    width: Number(asset.width || 720),
    height: Number(asset.height || 1280),
    videoCodec: asset.videoCodec || 'h264',
    audioCodec: asset.audioCodec || 'aac',
    fileSizeBytes: Number(asset.fileSizeBytes || 0),
    withinTargetWindow:
      Number(asset.durationSeconds || 0) >= 60 && Number(asset.durationSeconds || 0) <= 90,
    targetRangeSeconds: [60, 90],
  };

  const reuse: ChapterReuseTelemetry = {
    chapterVideoReused: true,
    sceneManifestReused: Boolean(manifest),
    sceneImagesReusedCount: manifest?.storyboard?.metrics?.reusedGeneratedCacheCount ?? 0,
    sceneImagesGeneratedCount: 0,
    sceneImagesRepairedCount: 0,
    audioReused: true,
    videoRendered: false,
    repairedMissingVideoObject: false,
  };

  const record: AnimationJobRecord = {
    jobId: `asset-${asset.id.slice(0, 12)}`,
    dedupeKey: `${sanitizeSegment(params.bookId)}:${sanitizeSegment(params.chapterId)}:${asset.contentHash.slice(0, 16)}:${asset.configVersion}`,
    bookId: params.bookId,
    chapterId: params.chapterId,
    chapterOrder: asset.chapterOrder || 1,
    contentHash: asset.contentHash,
    configVersion: asset.configVersion,
    status: 'completed',
    lifecycleStatus: 'READY',
    progress: 100,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
    reuse,
    result: {
      videoAssetId: asset.id,
      contentHash: asset.contentHash,
      configVersion: asset.configVersion,
      providerUsed: String(asset.metadataJson?.providerUsed || 'cached-asset'),
      animationEngineUsed: 'book2play-multisource-whiteboard-2d',
      ttsProviderUsed: String(asset.metadataJson?.ttsProviderUsed || 'cached-audio'),
      videoUrl: lookup.playbackUrl,
      localVideoPath: asset.storageKey,
      probe,
      storage: {
        provider: asset.storageProvider,
        bucket: asset.storageBucket,
        basePath: path.posix.dirname(asset.storageKey),
        videoUrl: lookup.playbackUrl,
        localVideoPath: asset.storageKey,
        uploadedFiles: [asset.storageKey],
      },
      attribution: manifest?.storyboard?.attribution,
      illustrationMetrics: manifest?.storyboard?.metrics,
      characterBindings: manifest?.storyboard?.characterBindings,
      renderTimeMs: 0,
      reuse,
      play,
    },
  };

  return record;
}

export async function runAnimationPipeline(
  jobId: string,
  input: GenerateChapterJobInput,
): Promise<AnimationJobRecord> {
  const safeBookId = sanitizeSegment(input.bookId);
  const safeChapterId = sanitizeSegment(input.chapterId);
  const workDir = path.join(env.outputDir, safeBookId, safeChapterId);
  await fs.mkdir(workDir, { recursive: true });

  const existingRecord = jobsById.get(jobId)!;
  const contentHash = existingRecord.contentHash;
  const chapterTextHash = computeNormalizedChapterTextHash(input.chapterContent);
  const configVersion = existingRecord.configVersion;
  const chapterOrder = existingRecord.chapterOrder;
  const accessPolicy: AssetAccessPolicy = input.accessPolicy || {
    accessScope: 'SHARED_REUSABLE',
    reusePermitted: true,
    ownerUserId: null,
  };
  const allowCrossUserShared =
    accessPolicy.accessScope === 'SHARED_REUSABLE' && accessPolicy.reusePermitted;
  const requestingUserId = input.requestingUserId ?? accessPolicy.ownerUserId ?? null;

  const reuse: ChapterReuseTelemetry = {
    chapterVideoReused: false,
    sceneManifestReused: false,
    sceneImagesReusedCount: 0,
    sceneImagesGeneratedCount: 0,
    sceneImagesRepairedCount: 0,
    audioReused: false,
    videoRendered: false,
    repairedMissingVideoObject: false,
  };

  try {
    // STAGE 0: CHECKING_ASSETS — Never regenerate a valid READY chapter MP4!
    updateJob(jobId, { status: 'analyzing', lifecycleStatus: 'CHECKING_ASSETS', progress: 8 });

    if (!input.forceRegenerate) {
      let existingVideo = await findLatestVerifiedChapterVideo({
        bookId: input.bookId,
        chapterId: input.chapterId,
        expectedContentHash: contentHash,
        configVersion,
      });

      // Cross-edition / cross-user reuse by normalized chapter text hash (ONLY when permitted!)
      if (!existingVideo.hit && allowCrossUserShared) {
        const sharedVideo = await findReusableChapterAssetByTextHash({
          assetType: 'CHAPTER_VIDEO',
          chapterTextHash,
          configVersion,
          requestingUserId,
          allowCrossUserShared: true,
        });
        if (sharedVideo.hit) {
          existingVideo = sharedVideo;
        } else if (sharedVideo.missingDetected) {
          reuse.repairedMissingVideoObject = true;
        }
      }

      if (existingVideo.hit && hasRoboticFallbackAudio(existingVideo.asset)) {
        console.warn(
          `[animationQueue] Skipping legacy robotic fallback CHAPTER_VIDEO id=${existingVideo.asset.id}; regenerating audio & video cleanly while reusing scene images.`,
        );
        await markAssetStatus(existingVideo.asset.id, 'INVALID');
        existingVideo = { hit: false, missingDetected: false };
        reuse.repairedMissingVideoObject = true;
      }

      if (existingVideo.hit) {
        const asset = existingVideo.asset;
        let manifest = await findSceneManifest({
          bookId: input.bookId,
          chapterId: input.chapterId,
          contentHash,
          configVersion,
        });
        if (!manifest && allowCrossUserShared) {
          manifest = await findReusableSceneManifestByTextHash({
            chapterTextHash,
            configVersion,
            requestingUserId,
            allowCrossUserShared: true,
          });
        }

        // Validate that the existing MP4 is still structurally valid via FFprobe
        const verifyMp4Path = path.join(workDir, 'verified_cached.mp4');
        await materializeObjectToLocalFile(
          asset.storageKey,
          verifyMp4Path,
          asset.storageProvider,
          asset.storageBucket,
        );
        let probe: VideoProbeInfo | null = null;
        try {
          probe = await probeVideoFile(verifyMp4Path);
        } catch {
          console.warn(
            `[animationQueue] Cached chapter MP4 failed FFprobe validation (asset=${asset.id}). Marking INVALID and rebuilding.`,
          );
          await markAssetStatus(asset.id, 'INVALID');
          reuse.repairedMissingVideoObject = true;
        } finally {
          await fs.unlink(verifyMp4Path).catch(() => {});
        }

        if (probe) {
          reuse.chapterVideoReused = true;
          reuse.sceneManifestReused = Boolean(manifest);
          reuse.audioReused = true;
          reuse.videoRendered = false;

          const play: ChapterPlay = manifest?.play ||
            ((asset.metadataJson?.play as ChapterPlay | undefined) ?? {
              bookTitle: input.bookTitle,
              chapterTitle: input.chapterTitle,
              chapterExplanation: '',
              coreMessage: '',
              importantLessons: [],
              practicalActions: [],
              sevenDayPlan: [],
              characters: [],
              scenes: [],
            });

          return updateJob(jobId, {
            status: 'completed',
            lifecycleStatus: 'READY',
            progress: 100,
            reuse,
            result: {
              videoAssetId: asset.id,
              contentHash,
              configVersion,
              providerUsed: String(asset.metadataJson?.providerUsed || 'cached-asset'),
              animationEngineUsed: 'book2play-multisource-whiteboard-2d',
              ttsProviderUsed: String(asset.metadataJson?.ttsProviderUsed || 'cached-audio'),
              videoUrl: existingVideo.playbackUrl,
              localVideoPath: asset.storageKey,
              probe,
              storage: {
                provider: asset.storageProvider,
                bucket: asset.storageBucket,
                basePath: path.posix.dirname(asset.storageKey),
                videoUrl: existingVideo.playbackUrl,
                localVideoPath: asset.storageKey,
                uploadedFiles: [asset.storageKey],
              },
              attribution: manifest?.storyboard?.attribution,
              illustrationMetrics: manifest?.storyboard?.metrics,
              characterBindings: manifest?.storyboard?.characterBindings,
              renderTimeMs: 0,
              reuse,
              play,
            },
          });
        }
      } else if (existingVideo.missingDetected) {
        reuse.repairedMissingVideoObject = true;
      }
    }

    // STAGE 1: Scene Manifest + Immediate Scene Image Verification / Generation
    updateJob(jobId, {
      status: 'analyzing',
      lifecycleStatus: 'GENERATING_IMAGES',
      progress: 18,
      reuse,
    });

    let play: ChapterPlay;
    let storyboard: PlannedChapterStoryboard;
    let providerUsed = 'cached-scene-manifest';
    let sceneAssetRefs: Array<{ sceneNumber: number; sceneId: string; imageAssetIds: string[] }>;

    let savedManifest = !input.forceRegenerate
      ? await findSceneManifest({
          bookId: input.bookId,
          chapterId: input.chapterId,
          contentHash,
          configVersion,
        })
      : null;

    // Cross-voice reuse: if the user switched narrator voice (e.g. Andrew -> Ava),
    // reuse the existing AI script & illustrations from the default configVersion with 0 AI calls!
    const baseConfigVersion = getCurrentConfigVersion();
    if (!savedManifest && configVersion !== baseConfigVersion) {
      savedManifest = await findSceneManifest({
        bookId: input.bookId,
        chapterId: input.chapterId,
        contentHash,
        configVersion: baseConfigVersion,
      });
    }

    if (!savedManifest && !input.forceRegenerate && allowCrossUserShared) {
      savedManifest = await findReusableSceneManifestByTextHash({
        chapterTextHash,
        configVersion,
        requestingUserId,
        allowCrossUserShared: true,
      });
      if (!savedManifest && configVersion !== baseConfigVersion) {
        savedManifest = await findReusableSceneManifestByTextHash({
          chapterTextHash,
          configVersion: baseConfigVersion,
          requestingUserId,
          allowCrossUserShared: true,
        });
      }
    }

    if (savedManifest) {
      play = savedManifest.play;
      const repaired = await verifyAndRepairStoryboardImages({
        bookId: input.bookId,
        chapterId: input.chapterId,
        configVersion,
        play,
        storyboard: savedManifest.storyboard,
      });
      storyboard = repaired.storyboard;
      sceneAssetRefs = repaired.sceneAssetRefs;
      reuse.sceneManifestReused = true;
      reuse.sceneImagesReusedCount = repaired.reusedCount;
      reuse.sceneImagesRepairedCount = repaired.repairedCount;
      reuse.sceneImagesGeneratedCount = repaired.repairedCount;

      if (repaired.repairedCount > 0 || savedManifest.bookId !== input.bookId) {
        await saveSceneManifest({
          bookId: input.bookId,
          chapterId: input.chapterId,
          chapterOrder,
          contentHash,
          chapterTextHash,
          configVersion,
          play,
          storyboard,
          sceneAssetRefs,
          audioAssetId: savedManifest.audioAssetId,
          accessPolicy,
        });
      }
    } else {
      const analyzed = await analyzeChapterToPlay({
        bookTitle: input.bookTitle,
        chapterTitle: input.chapterTitle,
        chapterContent: input.chapterContent,
        forceMock: input.forceMock,
      });
      play = analyzed.play;
      providerUsed = analyzed.providerUsed;

      await recordUsage({
        kind: 'text_llm',
        provider: providerUsed,
        model: providerUsed === 'gemini' ? env.llmModel : providerUsed,
        success: true,
        estimatedCostUsd: providerUsed === 'local-dynamic-story-builder' ? 0 : 0.0015,
        context: `${input.bookTitle} - ${input.chapterTitle}`,
      });

      storyboard = await planChapterStoryboard(play, input.extraMissingTestQuery, {
        bookId: input.bookId,
        chapterId: input.chapterId,
        configVersion,
        accessPolicy,
        requestingUserId,
      });
      sceneAssetRefs = collectStoryboardImageRefs(storyboard);
      reuse.sceneManifestReused = false;
      reuse.sceneImagesReusedCount = storyboard.metrics.reusedGeneratedCacheCount;
      reuse.sceneImagesGeneratedCount = storyboard.metrics.newlyGeneratedCount;

      await saveSceneManifest({
        bookId: input.bookId,
        chapterId: input.chapterId,
        chapterOrder,
        contentHash,
        chapterTextHash,
        configVersion,
        play,
        storyboard,
        sceneAssetRefs,
        accessPolicy,
      });
    }

    await fs.writeFile(path.join(workDir, 'play.json'), JSON.stringify(play, null, 2), 'utf-8');
    await fs.writeFile(
      path.join(workDir, 'storyboard_manifest.json'),
      JSON.stringify(storyboard, null, 2),
      'utf-8',
    );
    await fs.writeFile(
      path.join(workDir, 'attribution_report.json'),
      JSON.stringify(storyboard.attribution, null, 2),
      'utf-8',
    );

    // STAGE 2: Persistent Chapter Audio Check / Generation
    updateJob(jobId, {
      status: 'generating_audio',
      lifecycleStatus: 'GENERATING_AUDIO',
      progress: 40,
      reuse,
    });
    const effectiveVoice = pickConsistentVideoVoice(
      input.bookTitle || input.bookId,
      input.voice,
    );
    const audioOut = await getOrGenerateChapterAudio({
      bookId: input.bookId,
      chapterId: input.chapterId,
      chapterOrder,
      chapterTextHash,
      storyboard,
      workDir,
      narratorVoice: effectiveVoice,
      configVersion,
      accessPolicy,
      requestingUserId,
    });
    reuse.audioReused = audioOut.reused;

    // Link audioAssetId into scene_manifests
    await saveSceneManifest({
      bookId: input.bookId,
      chapterId: input.chapterId,
      chapterOrder,
      contentHash,
      chapterTextHash,
      configVersion,
      play,
      storyboard,
      sceneAssetRefs,
      audioAssetId: audioOut.audioAssetId,
      accessPolicy,
    });

    // STAGE 3: Render Whiteboard Scenes & Mux Validated Chapter MP4
    updateJob(jobId, {
      status: 'generating_animation',
      lifecycleStatus: 'RENDERING_CHAPTER',
      progress: 64,
      reuse,
    });
    const renderStart = Date.now();
    let lastMappedProgress = 64;
    const animationResult = await generateWhiteboardAnimation(
      storyboard,
      audioOut.audioResult,
      workDir,
      (renderPct) => {
        // Smoothly advance job progress from 64% -> 81% as scenes render
        const mapped = 64 + Math.round((renderPct / 100) * 17);
        if (mapped > lastMappedProgress && mapped <= 81) {
          lastMappedProgress = mapped;
          updateJob(jobId, {
            status: 'generating_animation',
            lifecycleStatus: 'RENDERING_CHAPTER',
            progress: mapped,
            reuse,
          });
        }
      },
    );

    updateJob(jobId, {
      status: 'processing_video',
      lifecycleStatus: 'RENDERING_CHAPTER',
      progress: 82,
      reuse,
    });
    const videoResult = await processAndCombineVideo(
      animationResult,
      audioOut.audioResult,
      workDir,
      input.priority || 'high',
    );
    const renderTimeMs = Date.now() - renderStart;
    reuse.videoRendered = true;

    // STAGE 4: Persist Validated Chapter MP4 Permanently to Object Storage + Neon Registry
    updateJob(jobId, {
      status: 'uploading',
      lifecycleStatus: 'SAVING_CHAPTER',
      progress: 93,
      reuse,
    });

    const videoStorageKey = `chapters/${safeBookId}/${safeChapterId}/${contentHash.slice(0, 16)}.mp4`;
    const { asset: videoAsset, playbackUrl } = await persistAndRegisterAsset({
      bookId: input.bookId,
      chapterId: input.chapterId,
      chapterOrder,
      assetType: 'CHAPTER_VIDEO',
      contentHash,
      chapterTextHash,
      configVersion,
      promptVersion: PIPELINE_PROMPT_VERSION,
      modelName: `${providerUsed}|${audioOut.audioResult.providerUsed}`,
      storageKey: videoStorageKey,
      contentType: 'video/mp4',
      fileFormat: 'mp4',
      localFilePath: videoResult.outputPath,
      durationSeconds: videoResult.probe.durationSeconds,
      width: videoResult.probe.width,
      height: videoResult.probe.height,
      videoCodec: videoResult.probe.videoCodec,
      audioCodec: videoResult.probe.audioCodec,
      accessPolicy,
      dependencyHashes: {
        chapterContentHash: contentHash,
        audioContentHash: audioOut.audioContentHash,
        audioAssetId: audioOut.audioAssetId,
        sceneAssetRefs,
      },
      metadataJson: {
        bookTitle: input.bookTitle,
        chapterTitle: input.chapterTitle,
        providerUsed,
        ttsProviderUsed: audioOut.audioResult.providerUsed,
        play,
      },
    });

    const storage: StoredAssetSummary = {
      provider: videoAsset.storageProvider,
      bucket: videoAsset.storageBucket,
      basePath: path.posix.dirname(videoAsset.storageKey),
      videoUrl: playbackUrl,
      localVideoPath: videoAsset.storageKey,
      uploadedFiles: [videoAsset.storageKey],
    };

    // Phase 3: Clean up temporary rendering artifacts IMMEDIATELY after verified permanent upload
    // (never deletes permanent object store files in server/output/objects/)
    await cleanupChapterWorkingDirectory(workDir).catch((cleanupErr) => {
      console.warn('[animationQueue] Post-upload temp cleanup warning:', cleanupErr);
    });

    const usageTotals = await getUsageSummary();

    const completed = updateJob(jobId, {
      status: 'completed',
      lifecycleStatus: 'READY',
      progress: 100,
      reuse,
      result: {
        videoAssetId: videoAsset.id,
        contentHash,
        configVersion,
        providerUsed,
        animationEngineUsed: animationResult.engineUsed,
        ttsProviderUsed: audioOut.audioResult.providerUsed,
        videoUrl: playbackUrl,
        localVideoPath: videoResult.outputPath,
        probe: videoResult.probe,
        storage,
        attribution: storyboard.attribution,
        illustrationMetrics: storyboard.metrics,
        characterBindings: storyboard.characterBindings,
        renderTimeMs,
        usageTotals,
        reuse,
        play,
      },
    });

    return completed;
  } catch (err: any) {
    const message = err?.message || String(err);
    const failed = updateJob(jobId, {
      status: 'failed',
      lifecycleStatus: 'FAILED',
      error: message,
      reuse,
    });
    activeJobByDedupeKey.delete(failed.dedupeKey);
    return failed;
  }
}

export function initBackgroundQueue(): void {
  if (!env.redisUrl || bullQueue) return;

  const connection = { url: env.redisUrl };
  bullQueue = new Queue('book2play-animations', { connection });
  bullWorker = new Worker(
    'book2play-animations',
    async (job) => {
      const { jobId, input } = job.data as {
        jobId: string;
        input: GenerateChapterJobInput;
      };
      await runAnimationPipeline(jobId, input);
    },
    { connection, concurrency: 2 },
  );

  bullWorker.on('failed', (job, err) => {
    const jobId = (job?.data as any)?.jobId;
    if (jobId && jobsById.has(jobId)) {
      updateJob(jobId, { status: 'failed', lifecycleStatus: 'FAILED', error: err.message });
    }
  });
}

export async function enqueueChapterAnimationJob(
  input: GenerateChapterJobInput,
): Promise<{ job: AnimationJobRecord; deduplicated: boolean }> {
  if (!input.bookId?.trim() || !input.chapterId?.trim()) {
    throw new Error('bookId and chapterId are required.');
  }
  if (!input.chapterContent || input.chapterContent.trim().length < 30) {
    throw new Error('Missing or insufficient chapterContent.');
  }

  const configVersion = getCurrentConfigVersion(input.configVersionOverride);
  const contentHash = computeChapterContentHash({
    bookId: input.bookId,
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    chapterContent: input.chapterContent,
  });
  const chapterTextHash = computeNormalizedChapterTextHash(input.chapterContent);
  const accessPolicy: AssetAccessPolicy = input.accessPolicy || {
    accessScope: 'SHARED_REUSABLE',
    reusePermitted: true,
    ownerUserId: null,
  };
  const allowCrossUserShared =
    accessPolicy.accessScope === 'SHARED_REUSABLE' && accessPolicy.reusePermitted;
  const requestingUserId = input.requestingUserId ?? accessPolicy.ownerUserId ?? null;
  const dedupeKey = `${sanitizeSegment(input.bookId)}:${sanitizeSegment(input.chapterId)}:${contentHash.slice(0, 16)}:${configVersion}`;

  // 1. Atomic synchronous deduplication for simultaneous requests (Test F)
  if (!input.forceRegenerate) {
    const existingId = activeJobByDedupeKey.get(dedupeKey);
    if (existingId) {
      const existing = jobsById.get(existingId);
      if (existing && existing.status !== 'failed') {
        // Verify storage if already completed so a deleted storage file triggers clean repair
        if (existing.status === 'completed' && existing.result?.videoAssetId) {
          const asset = await getAssetById(existing.result.videoAssetId);
          if (asset) {
            const exists = await verifyObjectExists(
              asset.storageKey,
              asset.storageProvider,
              asset.storageBucket,
              10_000,
            );
            if (!exists.exists) {
              await markAssetStatus(asset.id, 'MISSING');
              activeJobByDedupeKey.delete(dedupeKey);
              jobsById.delete(existingId);
            } else {
              return { job: existing, deduplicated: true };
            }
          }
        } else {
          return { job: existing, deduplicated: true };
        }
      }
    }

    // 1b. Instant database reuse hit BEFORE creating any background job!
    // If another device/user already generated & saved this exact chapter video (direct or via
    // normalized chapterTextHash), return it IMMEDIATELY with status='completed' (0 Gemini calls!).
    const instantSaved = await getSavedChapterVideoRecord({
      bookId: input.bookId,
      chapterId: input.chapterId,
      expectedContentHash: contentHash,
      chapterTextHash,
      configVersion,
      requestingUserId,
      allowCrossUserShared,
    });
    if (instantSaved && instantSaved.status === 'completed' && instantSaved.result?.videoUrl) {
      jobsById.set(instantSaved.jobId, instantSaved);
      activeJobByDedupeKey.set(dedupeKey, instantSaved.jobId);
      console.log(
        `[animationQueue] Instant DB reuse hit for ${input.bookId}/${input.chapterId} -> asset=${instantSaved.result.videoAssetId} (0 regeneration).`,
      );
      return { job: instantSaved, deduplicated: true };
    }
  }

  const jobId = uuidv4();
  const now = new Date().toISOString();
  const record: AnimationJobRecord = {
    jobId,
    dedupeKey,
    bookId: input.bookId,
    chapterId: input.chapterId,
    chapterOrder: input.chapterOrder ?? 1,
    contentHash,
    configVersion,
    status: 'pending',
    lifecycleStatus: 'PENDING',
    progress: 0,
    createdAt: now,
    updatedAt: now,
  };

  // Reserve dedupeKey synchronously BEFORE any `await` so two simultaneous calls
  // hitting this function in the same event loop turn ALWAYS share one single job!
  jobsById.set(jobId, record);
  activeJobByDedupeKey.set(dedupeKey, jobId);

  void upsertChapterJobDb({
    jobId,
    dedupeKey,
    bookId: input.bookId,
    chapterId: input.chapterId,
    chapterOrder: record.chapterOrder,
    contentHash,
    configVersion,
    status: 'PENDING',
    progress: 0,
  });

  if (bullQueue) {
    await bullQueue.add('generate-chapter', { jobId, input }, { jobId });
  } else {
    const priority = input.priority || 'high';
    const completion = new Promise<AnimationJobRecord>((resolve) => {
      setImmediate(async () => {
        const finished = await chapterJobLimiter.run(async () => {
          try {
            const { value } = await runWithRetryBackoff(
              async () => {
                const attemptRes = await runAnimationPipeline(jobId, input);
                if (attemptRes.status === 'failed' && attemptRes.error) {
                  throw new Error(attemptRes.error);
                }
                return attemptRes;
              },
              {
                maxAttempts: env.maxJobRetries,
                onRetry: (attempt, delayMs, err) => {
                  console.warn(
                    `[animationQueue] Retrying job ${jobId} after recoverable failure (attempt ${attempt}, backoff ${delayMs}ms): ${(err as any)?.message || err}`,
                  );
                },
              },
            );
            return value;
          } catch {
            // Final failed state was already persisted by runAnimationPipeline
            return jobsById.get(jobId)!;
          }
        }, priority);
        resolve(finished);
      });
    });
    jobCompletionPromises.set(jobId, completion);
  }

  return { job: record, deduplicated: false };
}

export async function waitForChapterJob(jobId: string): Promise<AnimationJobRecord> {
  const pending = jobCompletionPromises.get(jobId);
  if (pending) {
    return pending;
  }
  const existing = jobsById.get(jobId);
  if (existing && (existing.status === 'completed' || existing.status === 'failed')) {
    return existing;
  }
  // Poll fallback (e.g. BullMQ worker mode)
  for (let i = 0; i < 600; i++) {
    const current = jobsById.get(jobId);
    if (current && (current.status === 'completed' || current.status === 'failed')) {
      return current;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for chapter job ${jobId}`);
}

export async function getAnimationJob(jobId: string): Promise<AnimationJobRecord | undefined> {
  const mem = jobsById.get(jobId);
  if (mem) return mem;

  // Survive server restarts by falling back to Neon `chapter_generation_jobs`!
  const dbJob = await getChapterJobDb(jobId);
  if (!dbJob) return undefined;

  if (dbJob.videoAssetId) {
    const asset = await getAssetById(dbJob.videoAssetId);
    if (asset && asset.status === 'READY') {
      const check = await verifyObjectExists(
        asset.storageKey,
        asset.storageProvider,
        asset.storageBucket,
        10_000,
      );
      if (check.exists) {
        const saved = await getSavedChapterVideoRecord({
          bookId: dbJob.bookId,
          chapterId: dbJob.chapterId,
          expectedContentHash: dbJob.contentHash,
          configVersion: dbJob.configVersion,
        });
        if (saved) return { ...saved, jobId: dbJob.jobId };
      }
    }
  }

  const statusMap: Record<ChapterJobLifecycleStatus, AnimationJobStatus> = {
    PENDING: 'pending',
    CHECKING_ASSETS: 'analyzing',
    GENERATING_IMAGES: 'analyzing',
    GENERATING_AUDIO: 'generating_audio',
    RENDERING_CHAPTER: 'processing_video',
    SAVING_CHAPTER: 'uploading',
    READY: 'completed',
    FAILED: 'failed',
  };

  return {
    jobId: dbJob.jobId,
    dedupeKey: dbJob.dedupeKey,
    bookId: dbJob.bookId,
    chapterId: dbJob.chapterId,
    chapterOrder: dbJob.chapterOrder,
    contentHash: dbJob.contentHash,
    configVersion: dbJob.configVersion,
    status: statusMap[dbJob.status] || 'pending',
    lifecycleStatus: dbJob.status,
    progress: dbJob.progress,
    createdAt: dbJob.createdAt,
    updatedAt: dbJob.updatedAt,
    error: dbJob.error || undefined,
    reuse: dbJob.reusedAssets as unknown as ChapterReuseTelemetry,
  };
}

export function listAnimationJobs(): AnimationJobRecord[] {
  return Array.from(jobsById.values());
}

export async function getChapterPlaybackUrl(assetId: string): Promise<string | null> {
  const asset = await getAssetById(assetId);
  if (!asset || asset.status !== 'READY') return null;
  const check = await verifyObjectExists(
    asset.storageKey,
    asset.storageProvider,
    asset.storageBucket,
    10_000,
  );
  if (!check.exists) {
    await markAssetStatus(asset.id, 'MISSING');
    return null;
  }
  return createPlaybackUrlForAsset({
    assetId: asset.id,
    storageKey: asset.storageKey,
    provider: asset.storageProvider,
    bucket: asset.storageBucket,
  });
}
