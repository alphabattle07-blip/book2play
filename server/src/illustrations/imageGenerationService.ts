import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import {
  AssetAccessPolicy,
  computeSceneImageContentHash,
  findVerifiedAsset,
  getCurrentConfigVersion,
  persistAndRegisterAsset,
  PIPELINE_PROMPT_VERSION,
} from '../services/assetRegistryService.js';
import {
  materializeObjectToLocalFile,
  sanitizeSegment,
} from '../services/storageService.js';
import { loadCatalogue, registerAssetInCatalogue } from './assetCatalogue.js';
import { buildEnglishKeywords } from './assetNormalizer.js';
import { clearSearchCache } from './assetSearch.js';
import { LICENCE_REGISTRY } from './licenceRegistry.js';
import { IllustrationAsset, NormalizedCategory } from './types.js';
import { recordUsage } from './usageTracker.js';

export interface SceneImageAssetContext {
  bookId: string;
  chapterId: string;
  sceneId: string;
  configVersion?: string;
  accessPolicy?: AssetAccessPolicy;
  requestingUserId?: string | null;
}

export interface GenerateFallbackImageRequest {
  description: string;
  category: NormalizedCategory;
  reason: string;
  assetContext?: SceneImageAssetContext;
}

export interface GenerateFallbackImageResult {
  status: 'generated' | 'reused_cache' | 'disabled' | 'failed';
  asset?: IllustrationAsset;
  persistentAssetId?: string;
  repairedMissingObject?: boolean;
  error?: string;
}

// Prevents duplicate concurrent AI image generations for the exact same content hash
const inFlightImageByHash = new Map<
  string,
  Promise<{
    asset: IllustrationAsset;
    reusedCache: boolean;
    persistentAssetId?: string;
    repairedMissingObject?: boolean;
  } | null>
>();

export function clearInFlightImageCache(): void {
  inFlightImageByHash.clear();
}

function hashPrompt(description: string, category: string): string {
  return crypto
    .createHash('sha256')
    .update(`${category.toLowerCase()}::${description.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 12);
}

/**
 * Validates that generated image bytes are non-empty and match a real raster image signature
 * (PNG, JPEG, or WebP) before persisting to permanent object storage.
 */
export function isValidRasterImageBuffer(buf: Buffer): boolean {
  if (!buf || buf.length < 120) return false;
  const isPng =
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.slice(0, 4).toString('ascii') === 'RIFF' &&
    buf.slice(8, 12).toString('ascii') === 'WEBP';
  return isPng || isJpeg || isWebp;
}

function activeImageProviderInfo(): { provider: 'cloudflare' | 'google'; model: string } {
  const useCloudflare = Boolean(env.cloudflareAccountId && env.cloudflareApiToken);
  return useCloudflare
    ? { provider: 'cloudflare', model: env.cloudflareImageModel }
    : { provider: 'google', model: env.geminiImageModel };
}

function buildBook2PlayImagePrompt(description: string): string {
  return [
    `Minimalist 2D editorial whiteboard ink illustration of: ${description}.`,
    'Pure clean white background (#FFFFFF), crisp hand-drawn charcoal black ink line art (#1E242B),',
    'selective subtle warm burnt-orange (#E69F4C) and slate-blue (#1982C4) watercolor wash accents,',
    'clean educational editorial book spot-art style, centered subject with generous white margin,',
    'flat 2D drawing only, no desk, no frame, no photograph, no 3D render, strictly no text, no words, no letters, no signature, no watermark.',
  ].join(' ');
}

function buildStoryAccurateImagePrompt(scenePrompt: string): string {
  return [
    scenePrompt.trim(),
    'Style enforcement: simple black-and-white hand-drawn 2D sketch animation illustration on clean pure white background (#FFFFFF),',
    'crisp black ink outlines, minimal shading, expressive faces, clear body language, single cohesive scene moment.',
    'STRICTLY NO text, NO captions, NO speech bubbles, NO letters, NO collage, NO split panels, NO 3D, NO photography, NO watermark.',
  ].join(' ');
}

async function callCloudflareWorkersAiImage(prompt: string): Promise<Buffer> {
  if (!env.cloudflareAccountId || !env.cloudflareApiToken) {
    throw new Error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required for Cloudflare Workers AI');
  }
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.cloudflareAccountId)}/ai/run/${env.cloudflareImageModel}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.cloudflareApiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prompt, steps: 4 }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Cloudflare Workers AI error (${res.status}): ${errText}`);
  }
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = (await res.json()) as any;
    const b64 = data?.result?.image;
    if (!b64) throw new Error('Cloudflare Workers AI returned no image payload');
    return Buffer.from(b64, 'base64');
  }
  const arrBuf = await res.arrayBuffer();
  return Buffer.from(arrBuf);
}

async function callGoogleImageModel(prompt: string): Promise<Buffer> {
  if (!env.geminiApiKey) {
    throw new Error('GEMINI_API_KEY is required when IMAGE_GEN_ENABLED=true');
  }

  const model = env.geminiImageModel;

  if (model.startsWith('imagen-')) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:predict?key=${encodeURIComponent(env.geminiApiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: {
          sampleCount: 1,
          aspectRatio: '1:1',
        },
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Google Imagen API error (${res.status}): ${text}`);
    }
    const data = (await res.json()) as any;
    const b64 = data?.predictions?.[0]?.bytesBase64Encoded;
    if (!b64) {
      throw new Error('Imagen API returned no image bytes');
    }
    return Buffer.from(b64, 'base64');
  }

  const imageCandidates = [
    model,
    'gemini-3.1-flash-image',
    'gemini-3.1-flash-lite-image',
  ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

  let lastStatus = 500;
  let lastText = 'Unknown Gemini Image error';

  for (const candidateModel of imageCandidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${candidateModel}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          responseModalities: ['IMAGE'],
        },
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as any;
      const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find((p) => p?.inlineData?.data);
      if (imgPart) {
        return Buffer.from(imgPart.inlineData.data, 'base64');
      }
      lastStatus = 502;
      lastText = `Model ${candidateModel} returned no inline image data`;
      continue;
    }

    lastStatus = res.status;
    lastText = await res.text();
    if (res.status === 404 || res.status === 503 || res.status === 429 || res.status >= 500) {
      continue;
    }
    throw new Error(`Gemini Image API error (${res.status}): ${lastText}`);
  }

  throw new Error(`Gemini Image API error (${lastStatus}): ${lastText}`);
}

async function localFileExistsAndValid(absPath: string): Promise<boolean> {
  try {
    const buf = await fs.readFile(absPath);
    return isValidRasterImageBuffer(buf);
  } catch {
    return false;
  }
}

/**
 * Core persistent image pipeline used by all image-generation entry points:
 * 1. Check Neon `animation_assets` (`SCENE_IMAGE`) + verify storage object exists.
 * 2. If valid in persistent storage, materialize locally if needed and REUSE immediately (0 AI calls).
 * 3. If local catalogue has a valid file not yet in Neon, backfill it immediately to persistent storage + Neon and REUSE (0 AI calls).
 * 4. Only if genuinely missing/invalid, invoke the AI image provider, validate bytes,
 *    upload immediately to persistent object storage, confirm retrievability, and mark READY in Neon.
 */
async function resolveOrGeneratePersistentImage(params: {
  rawPrompt: string;
  styledPrompt: string;
  category: NormalizedCategory;
  styleTag: string;
  subcategory: string;
  assetContext?: SceneImageAssetContext;
}): Promise<{
  asset: IllustrationAsset;
  reusedCache: boolean;
  persistentAssetId?: string;
  repairedMissingObject?: boolean;
} | null> {
  const { provider, model } = activeImageProviderInfo();
  const configVersion = params.assetContext?.configVersion || getCurrentConfigVersion();
  const contentHash = computeSceneImageContentHash({
    prompt: params.rawPrompt,
    category: params.category,
    styleTag: params.styleTag,
    modelName: model,
  });

  // Deduplicate simultaneous requests for the exact same image contentHash
  const existingFlight = inFlightImageByHash.get(contentHash);
  if (existingFlight) {
    return existingFlight;
  }

  const task = (async () => {
    const legacyHash = hashPrompt(
      params.rawPrompt,
      params.styleTag === 'story' ? `story_${params.category}` : params.category,
    );
    const assetId = `AI-${legacyHash.toUpperCase()}`;
    const generatedDir = path.join(env.assetsDir, 'generated');
    await fs.mkdir(generatedDir, { recursive: true });
    const localRelPath = path.join('generated', `${assetId.toLowerCase()}.png`);
    const localAbsPath = path.join(env.assetsDir, localRelPath);

    const buildCatalogAsset = (): IllustrationAsset => {
      const policy = LICENCE_REGISTRY.ai_generated;
      return {
        id: assetId,
        name: params.rawPrompt.slice(0, 64),
        source: 'ai_generated',
        category: params.category,
        subcategory: params.subcategory,
        description: params.rawPrompt.slice(0, 220),
        keywords: buildEnglishKeywords({
          name: params.rawPrompt.slice(0, 80),
          category: params.category,
          extra: [params.styleTag, 'scene'],
        }),
        originalTags: [params.rawPrompt.slice(0, 80)],
        language: 'en',
        visualStyle: 'black-white-hand-drawn',
        qualityStatus: 'approved',
        format: 'png',
        localPath: localRelPath,
        license: policy.license,
        attribution: policy.attributionText,
        commercialUseAllowed: policy.commercialUseAllowed,
      };
    };

    // STEP 1: Check Neon permanent asset registry + verify real storage object exists (permission-enforced!)
    const accessPolicy = params.assetContext?.accessPolicy;
    const allowCrossUserShared = accessPolicy ? accessPolicy.reusePermitted : true;
    const registryLookup = await findVerifiedAsset({
      assetType: 'SCENE_IMAGE',
      bookId: params.assetContext?.bookId,
      chapterId: params.assetContext?.chapterId,
      sceneId: params.assetContext?.sceneId,
      contentHash,
      configVersion,
      minBytes: 120,
      requestingUserId: params.assetContext?.requestingUserId ?? accessPolicy?.ownerUserId ?? null,
      allowCrossUserShared,
    });

    if (registryLookup.hit) {
      // Ensure local render cache has a valid copy materialized from persistent storage
      if (!(await localFileExistsAndValid(localAbsPath))) {
        await materializeObjectToLocalFile(
          registryLookup.asset.storageKey,
          localAbsPath,
          registryLookup.asset.storageProvider,
          registryLookup.asset.storageBucket,
        );
      }

      const catalogue = await loadCatalogue();
      let catalogAsset = catalogue.assets.find((a) => a.id === assetId);
      if (!catalogAsset) {
        catalogAsset = buildCatalogAsset();
        await registerAssetInCatalogue(catalogAsset);
        clearSearchCache();
      }

      await recordUsage({
        kind: 'image_generation',
        provider,
        model,
        success: true,
        imagesGenerated: 0,
        estimatedCostUsd: 0,
        cacheHit: true,
        context: `Reused verified persistent scene image ${assetId} (neonId=${registryLookup.asset.id})`,
      });

      return {
        asset: catalogAsset,
        reusedCache: true,
        persistentAssetId: registryLookup.asset.id,
        repairedMissingObject: false,
      };
    }

    const repairedMissingObject = registryLookup.missingDetected;

    // STEP 2: If no broken Neon record was detected, check existing local generated file & backfill into Neon + persistent storage
    const bookSeg = sanitizeSegment(params.assetContext?.bookId || 'shared');
    const chapterSeg = sanitizeSegment(params.assetContext?.chapterId || 'common');
    const sceneSeg = sanitizeSegment(params.assetContext?.sceneId || assetId.toLowerCase());
    const storageKey = `images/${bookSeg}/${chapterSeg}/${sceneSeg}-${contentHash.slice(0, 16)}.png`;

    if (!repairedMissingObject && allowCrossUserShared && (await localFileExistsAndValid(localAbsPath))) {
      const existingBuf = await fs.readFile(localAbsPath);
      const { asset: registered } = await persistAndRegisterAsset({
        bookId: params.assetContext?.bookId || 'shared',
        chapterId: params.assetContext?.chapterId || null,
        sceneId: params.assetContext?.sceneId || null,
        assetType: 'SCENE_IMAGE',
        contentHash,
        configVersion,
        promptVersion: PIPELINE_PROMPT_VERSION,
        modelName: model,
        storageKey,
        contentType: 'image/png',
        fileFormat: 'png',
        buffer: existingBuf,
        accessPolicy,
        metadataJson: {
          catalogAssetId: assetId,
          prompt: params.rawPrompt.slice(0, 300),
          category: params.category,
          styleTag: params.styleTag,
          backfilledFromLocalCache: true,
        },
      });

      const catalogue = await loadCatalogue();
      let catalogAsset = catalogue.assets.find((a) => a.id === assetId);
      if (!catalogAsset) {
        catalogAsset = buildCatalogAsset();
        await registerAssetInCatalogue(catalogAsset);
        clearSearchCache();
      }

      await recordUsage({
        kind: 'image_generation',
        provider,
        model,
        success: true,
        imagesGenerated: 0,
        estimatedCostUsd: 0,
        cacheHit: true,
        context: `Reused & backfilled local image ${assetId} -> persistent storage`,
      });

      return {
        asset: catalogAsset,
        reusedCache: true,
        persistentAssetId: registered.id,
        repairedMissingObject: false,
      };
    }

    // STEP 3: Generate fresh image ONLY because it is genuinely missing or broken
    if (!env.imageGenEnabled) {
      return null;
    }

    try {
      const pngBytes =
        provider === 'cloudflare'
          ? await callCloudflareWorkersAiImage(params.styledPrompt)
          : await callGoogleImageModel(params.styledPrompt);

      if (!isValidRasterImageBuffer(pngBytes)) {
        throw new Error(`Generated image bytes failed raster validation (size=${pngBytes.length})`);
      }

      // Persist immediately to permanent object storage + verify retrievability + mark READY in Neon
      const { asset: registered } = await persistAndRegisterAsset({
        bookId: params.assetContext?.bookId || 'shared',
        chapterId: params.assetContext?.chapterId || null,
        sceneId: params.assetContext?.sceneId || null,
        assetType: 'SCENE_IMAGE',
        contentHash,
        configVersion,
        promptVersion: PIPELINE_PROMPT_VERSION,
        modelName: model,
        storageKey,
        contentType: 'image/png',
        fileFormat: 'png',
        buffer: pngBytes,
        accessPolicy,
        metadataJson: {
          catalogAssetId: assetId,
          prompt: params.rawPrompt.slice(0, 300),
          category: params.category,
          styleTag: params.styleTag,
          repairedMissingObject,
        },
      });

      // Also write working local copy for whiteboard rasterizer
      await fs.writeFile(localAbsPath, pngBytes);

      const newAsset = buildCatalogAsset();
      await registerAssetInCatalogue(newAsset);
      clearSearchCache();

      await recordUsage({
        kind: 'image_generation',
        provider,
        model,
        success: true,
        imagesGenerated: 1,
        estimatedCostUsd: provider === 'cloudflare' ? 0 : 0.03,
        cacheHit: false,
        context: repairedMissingObject
          ? `Repaired missing scene image ${assetId} (neonId=${registered.id})`
          : `Generated & persisted scene image ${assetId} (neonId=${registered.id})`,
      });

      return {
        asset: newAsset,
        reusedCache: false,
        persistentAssetId: registered.id,
        repairedMissingObject,
      };
    } catch (err: any) {
      await recordUsage({
        kind: 'image_generation',
        provider,
        model,
        success: false,
        imagesGenerated: 0,
        estimatedCostUsd: 0,
        cacheHit: false,
        error: err?.message || String(err),
        context: `Failed scene image: ${params.rawPrompt.slice(0, 120)}`,
      });
      return null;
    }
  })();

  inFlightImageByHash.set(contentHash, task);
  try {
    return await task;
  } finally {
    inFlightImageByHash.delete(contentHash);
  }
}

/**
 * Generates (or reuses from permanent Neon + object storage) the exact story-accurate scene
 * illustration from Gemini's standalone `scene.image_prompt`.
 */
export async function generateSceneIllustrationFromPrompt(
  exactScenePrompt: string,
  category: NormalizedCategory,
  assetContext?: SceneImageAssetContext,
): Promise<{
  asset: IllustrationAsset;
  reusedCache: boolean;
  persistentAssetId?: string;
  repairedMissingObject?: boolean;
} | null> {
  if (!exactScenePrompt.trim()) return null;
  return resolveOrGeneratePersistentImage({
    rawPrompt: exactScenePrompt,
    styledPrompt: buildStoryAccurateImagePrompt(exactScenePrompt),
    category,
    styleTag: 'story',
    subcategory: 'story_scene',
    assetContext,
  });
}

/**
 * Generates (or reuses from permanent Neon + object storage) a bespoke editorial ink+spot-color
 * illustration for a specific scene.
 */
export async function generateBespokeEditorialSketch(
  description: string,
  category: NormalizedCategory,
  assetContext?: SceneImageAssetContext,
): Promise<{
  asset: IllustrationAsset;
  reusedCache: boolean;
  persistentAssetId?: string;
  repairedMissingObject?: boolean;
} | null> {
  if (!description.trim()) return null;
  return resolveOrGeneratePersistentImage({
    rawPrompt: description,
    styledPrompt: buildBook2PlayImagePrompt(description),
    category,
    styleTag: 'editorial',
    subcategory: 'generated_fallback',
    assetContext,
  });
}

/**
 * Fallback AI Image Generation Service.
 * Strictly checks Neon + persistent storage before calling any AI image API.
 */
export async function generateMissingIllustrationFallback(
  req: GenerateFallbackImageRequest,
): Promise<GenerateFallbackImageResult> {
  const res = await resolveOrGeneratePersistentImage({
    rawPrompt: req.description,
    styledPrompt: buildBook2PlayImagePrompt(req.description),
    category: req.category,
    styleTag: 'editorial',
    subcategory: 'generated_fallback',
    assetContext: req.assetContext,
  });

  if (!res) {
    if (!env.imageGenEnabled) {
      return {
        status: 'disabled',
        error: `Image generation is disabled (IMAGE_GEN_ENABLED=false). Missing asset recorded for: "${req.description}"`,
      };
    }
    return {
      status: 'failed',
      error: `Failed to generate fallback illustration for "${req.description}"`,
    };
  }

  return {
    status: res.reusedCache ? 'reused_cache' : 'generated',
    asset: res.asset,
    persistentAssetId: res.persistentAssetId,
    repairedMissingObject: res.repairedMissingObject,
  };
}
