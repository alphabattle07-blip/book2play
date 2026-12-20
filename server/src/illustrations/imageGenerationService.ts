import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { loadCatalogue, registerAssetInCatalogue } from './assetCatalogue.js';
import { buildEnglishKeywords } from './assetNormalizer.js';
import { clearSearchCache } from './assetSearch.js';
import { LICENCE_REGISTRY } from './licenceRegistry.js';
import { IllustrationAsset, NormalizedCategory } from './types.js';
import { recordUsage } from './usageTracker.js';

export interface GenerateFallbackImageRequest {
  description: string;
  category: NormalizedCategory;
  reason: string;
}

export interface GenerateFallbackImageResult {
  status: 'generated' | 'reused_cache' | 'disabled' | 'failed';
  asset?: IllustrationAsset;
  error?: string;
}

function hashPrompt(description: string, category: string): string {
  return crypto
    .createHash('sha256')
    .update(`${category.toLowerCase()}::${description.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 12);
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

  // Path A: Imagen 3 / Imagen 4 (:predict endpoint)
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

  // Path B: Native Gemini image generation model (e.g. gemini-2.5-flash-image)
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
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

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Gemini Image API error (${res.status}): ${text}`);
  }

  const data = (await res.json()) as any;
  const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
  const imgPart = parts.find((p) => p?.inlineData?.data);
  if (!imgPart) {
    throw new Error(`Model ${model} returned no inline image data`);
  }
  return Buffer.from(imgPart.inlineData.data, 'base64');
}

function buildStoryAccurateImagePrompt(scenePrompt: string): string {
  return [
    scenePrompt.trim(),
    'Style enforcement: simple black-and-white hand-drawn 2D sketch animation illustration on clean pure white background (#FFFFFF),',
    'crisp black ink outlines, minimal shading, expressive faces, clear body language, single cohesive scene moment.',
    'STRICTLY NO text, NO captions, NO speech bubbles, NO letters, NO collage, NO split panels, NO 3D, NO photography, NO watermark.',
  ].join(' ');
}

/**
 * Generates (or reuses from permanent local disk cache) the exact story-accurate scene illustration
 * from Gemini's standalone `scene.image_prompt` (WHO, WHERE, WHAT action, EMOTION, PROPS).
 */
export async function generateSceneIllustrationFromPrompt(
  exactScenePrompt: string,
  category: NormalizedCategory,
): Promise<{ asset: IllustrationAsset; reusedCache: boolean } | null> {
  if (!env.imageGenEnabled || !exactScenePrompt.trim()) return null;

  const hash = hashPrompt(exactScenePrompt, `story_${category}`);
  const assetId = `AI-${hash.toUpperCase()}`;

  const catalogue = await loadCatalogue();
  const cached = catalogue.assets.find((a) => a.id === assetId && a.qualityStatus === 'approved');
  if (cached) {
    await recordUsage({
      kind: 'image_generation',
      provider: env.cloudflareAccountId && env.cloudflareApiToken ? 'cloudflare' : 'google',
      model: env.cloudflareAccountId && env.cloudflareApiToken ? env.cloudflareImageModel : env.geminiImageModel,
      success: true,
      imagesGenerated: 0,
      estimatedCostUsd: 0,
      cacheHit: true,
      context: `Reused cached story frame ${assetId}`,
    });
    return { asset: cached, reusedCache: true };
  }

  const prompt = buildStoryAccurateImagePrompt(exactScenePrompt);
  const generatedDir = path.join(env.assetsDir, 'generated');
  await fs.mkdir(generatedDir, { recursive: true });
  const localRelPath = path.join('generated', `${assetId.toLowerCase()}.png`);
  const localAbsPath = path.join(env.assetsDir, localRelPath);

  const useCloudflare = Boolean(env.cloudflareAccountId && env.cloudflareApiToken);
  try {
    const pngBytes = useCloudflare
      ? await callCloudflareWorkersAiImage(prompt)
      : await callGoogleImageModel(prompt);
    await fs.writeFile(localAbsPath, pngBytes);

    const policy = LICENCE_REGISTRY.ai_generated;
    const newAsset: IllustrationAsset = {
      id: assetId,
      name: exactScenePrompt.slice(0, 64),
      source: 'ai_generated',
      category,
      subcategory: 'story_scene',
      description: exactScenePrompt.slice(0, 220),
      keywords: buildEnglishKeywords({
        name: exactScenePrompt.slice(0, 80),
        category,
        extra: ['story', 'scene'],
      }),
      originalTags: [exactScenePrompt.slice(0, 80)],
      language: 'en',
      visualStyle: 'black-white-hand-drawn',
      qualityStatus: 'approved',
      format: 'png',
      localPath: localRelPath,
      license: policy.license,
      attribution: policy.attributionText,
      commercialUseAllowed: policy.commercialUseAllowed,
    };

    await registerAssetInCatalogue(newAsset);
    clearSearchCache();

    await recordUsage({
      kind: 'image_generation',
      provider: useCloudflare ? 'cloudflare' : 'google',
      model: useCloudflare ? env.cloudflareImageModel : env.geminiImageModel,
      success: true,
      imagesGenerated: 1,
      estimatedCostUsd: useCloudflare ? 0 : 0.03,
      cacheHit: false,
      context: `Generated story scene ${assetId}`,
    });

    return { asset: newAsset, reusedCache: false };
  } catch (err: any) {
    await recordUsage({
      kind: 'image_generation',
      provider: useCloudflare ? 'cloudflare' : 'google',
      model: useCloudflare ? env.cloudflareImageModel : env.geminiImageModel,
      success: false,
      imagesGenerated: 0,
      estimatedCostUsd: 0,
      cacheHit: false,
      error: err?.message || String(err),
      context: `Failed story scene: ${exactScenePrompt.slice(0, 120)}`,
    });
    return null;
  }
}

/**
 * Generates (or reuses from permanent local disk cache) a bespoke editorial ink+spot-color
 * illustration for a specific scene when IMAGE_GEN_ENABLED=true (e.g. free Cloudflare FLUX).
 * Returns null gracefully if image generation is disabled or fails, so callers fall back seamlessly.
 */
export async function generateBespokeEditorialSketch(
  description: string,
  category: NormalizedCategory,
): Promise<{ asset: IllustrationAsset; reusedCache: boolean } | null> {
  if (!env.imageGenEnabled) return null;
  const res = await generateMissingIllustrationFallback({
    description,
    category,
    reason: 'Bespoke editorial scene illustration',
  });
  if (res.asset && (res.status === 'generated' || res.status === 'reused_cache')) {
    return { asset: res.asset, reusedCache: res.status === 'reused_cache' };
  }
  return null;
}

/**
 * Fallback AI Image Generation Service.
 * Strictly invoked ONLY after all integrated libraries (Levni, Open Peeps, Modular Characters,
 * Kitbitz, CocoMaterial) and scene composition cannot satisfy the requested illustration.
 */
export async function generateMissingIllustrationFallback(
  req: GenerateFallbackImageRequest,
): Promise<GenerateFallbackImageResult> {
  const hash = hashPrompt(req.description, req.category);
  const assetId = `AI-${hash.toUpperCase()}`;

  // 1. Always check permanent cache first (prevent duplicate API calls across books/chapters!)
  const catalogue = await loadCatalogue();
  const cached = catalogue.assets.find((a) => a.id === assetId && a.qualityStatus === 'approved');
  if (cached) {
    await recordUsage({
      kind: 'image_generation',
      provider: 'google',
      model: env.geminiImageModel,
      success: true,
      imagesGenerated: 0,
      estimatedCostUsd: 0,
      cacheHit: true,
      context: `Reused cached asset ${assetId} for "${req.description}"`,
    });
    return { status: 'reused_cache', asset: cached };
  }

  // 2. Respect configuration flag so image generation can be cleanly disabled
  if (!env.imageGenEnabled) {
    return {
      status: 'disabled',
      error: `Image generation is disabled (IMAGE_GEN_ENABLED=false). Missing asset recorded for: "${req.description}"`,
    };
  }

  const prompt = buildBook2PlayImagePrompt(req.description);
  const generatedDir = path.join(env.assetsDir, 'generated');
  await fs.mkdir(generatedDir, { recursive: true });

  const localRelPath = path.join('generated', `${assetId.toLowerCase()}.png`);
  const localAbsPath = path.join(env.assetsDir, localRelPath);

  try {
    const useCloudflare = Boolean(env.cloudflareAccountId && env.cloudflareApiToken);
    const pngBytes = useCloudflare
      ? await callCloudflareWorkersAiImage(prompt)
      : await callGoogleImageModel(prompt);
    await fs.writeFile(localAbsPath, pngBytes);

    const policy = LICENCE_REGISTRY.ai_generated;
    const newAsset: IllustrationAsset = {
      id: assetId,
      name: req.description.slice(0, 64),
      source: 'ai_generated',
      category: req.category,
      subcategory: 'generated_fallback',
      description: `AI-generated editorial whiteboard illustration: ${req.description}`,
      keywords: buildEnglishKeywords({
        name: req.description,
        category: req.category,
        extra: ['generated', 'custom', 'editorial'],
      }),
      originalTags: [req.description],
      language: 'en',
      visualStyle: 'black-white-hand-drawn',
      qualityStatus: 'approved',
      format: 'png',
      localPath: localRelPath,
      license: policy.license,
      attribution: policy.attributionText,
      commercialUseAllowed: policy.commercialUseAllowed,
    };

    await registerAssetInCatalogue(newAsset);
    clearSearchCache();

    await recordUsage({
      kind: 'image_generation',
      provider: useCloudflare ? 'cloudflare' : 'google',
      model: useCloudflare ? env.cloudflareImageModel : env.geminiImageModel,
      success: true,
      imagesGenerated: 1,
      estimatedCostUsd: useCloudflare ? 0 : 0.03,
      cacheHit: false,
      context: `Generated ${assetId}: ${req.description}`,
    });

    return { status: 'generated', asset: newAsset };
  } catch (err: any) {
    const errorMsg = err?.message || String(err);
    const useCloudflare = Boolean(env.cloudflareAccountId && env.cloudflareApiToken);
    await recordUsage({
      kind: 'image_generation',
      provider: useCloudflare ? 'cloudflare' : 'google',
      model: useCloudflare ? env.cloudflareImageModel : env.geminiImageModel,
      success: false,
      imagesGenerated: 0,
      estimatedCostUsd: 0,
      cacheHit: false,
      error: errorMsg,
      context: req.description,
    });
    return { status: 'failed', error: errorMsg };
  }
}
