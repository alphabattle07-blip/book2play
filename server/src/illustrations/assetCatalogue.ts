import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { IllustrationAsset, UnifiedCatalogueFile } from './types.js';

let cachedCatalogue: UnifiedCatalogueFile | null = null;

export function getCataloguePath(): string {
  return path.join(env.assetsDir, 'catalogue.json');
}

export async function loadCatalogue(forceReload = false): Promise<UnifiedCatalogueFile> {
  if (cachedCatalogue && !forceReload) {
    return cachedCatalogue;
  }

  const filePath = getCataloguePath();
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    cachedCatalogue = JSON.parse(raw) as UnifiedCatalogueFile;
    return cachedCatalogue;
  } catch {
    const empty: UnifiedCatalogueFile = {
      version: '1.0.0',
      generatedAt: new Date().toISOString(),
      totals: {
        approved: 0,
        needsReview: 0,
        rejected: 0,
        bySource: {},
        byCategory: {},
      },
      assets: [],
    };
    cachedCatalogue = empty;
    return empty;
  }
}

export function computeCatalogueTotals(assets: IllustrationAsset[]): UnifiedCatalogueFile['totals'] {
  const bySource: Record<string, number> = {};
  const byCategory: Record<string, number> = {};
  let approved = 0;
  let needsReview = 0;
  let rejected = 0;

  for (const a of assets) {
    if (a.qualityStatus === 'approved') approved += 1;
    else if (a.qualityStatus === 'needs_review') needsReview += 1;
    else rejected += 1;

    if (a.qualityStatus === 'approved') {
      bySource[a.source] = (bySource[a.source] || 0) + 1;
      byCategory[a.category] = (byCategory[a.category] || 0) + 1;
    }
  }

  return { approved, needsReview, rejected, bySource, byCategory };
}

export async function saveCatalogue(assets: IllustrationAsset[]): Promise<UnifiedCatalogueFile> {
  // Deduplicate by stable asset ID
  const dedupedMap = new Map<string, IllustrationAsset>();
  for (const asset of assets) {
    if (!dedupedMap.has(asset.id)) {
      dedupedMap.set(asset.id, asset);
    }
  }

  const deduped = Array.from(dedupedMap.values());
  const fileData: UnifiedCatalogueFile = {
    version: '1.0.0',
    generatedAt: new Date().toISOString(),
    totals: computeCatalogueTotals(deduped),
    assets: deduped,
  };

  await fs.mkdir(env.assetsDir, { recursive: true });
  await fs.writeFile(getCataloguePath(), JSON.stringify(fileData, null, 2), 'utf-8');
  cachedCatalogue = fileData;
  return fileData;
}

export async function registerAssetInCatalogue(asset: IllustrationAsset): Promise<IllustrationAsset> {
  const cat = await loadCatalogue();
  const existing = cat.assets.find((a) => a.id === asset.id);
  if (existing) {
    return existing;
  }
  await saveCatalogue([...cat.assets, asset]);
  return asset;
}

export async function getApprovedAssetById(assetId: string): Promise<IllustrationAsset | null> {
  const cat = await loadCatalogue();
  const found = cat.assets.find((a) => a.id === assetId && a.qualityStatus === 'approved');
  return found || null;
}

export function resolveAbsoluteAssetPath(asset: IllustrationAsset): string {
  return path.join(env.assetsDir, asset.localPath);
}
