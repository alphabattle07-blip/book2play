import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { saveCatalogue } from './assetCatalogue.js';
import {
  buildEnglishKeywords,
  compileLevniVariantToBwSvg,
  LevniPropJson,
  mapLevniCategory,
  normalizeExternalSvgToBw,
} from './assetNormalizer.js';
import { composeModularCharacterSvg } from './characterComposer.js';
import { MODULAR_CHARACTER_PROFILES } from './characterProfiles.js';
import { LICENCE_REGISTRY } from './licenceRegistry.js';
import { IllustrationAsset, NormalizedCategory } from './types.js';

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function titleCase(slug: string): string {
  return slug
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * SOURCE A: Levni Folio importer (excludes all 481 `pixel-*` assets, preserves LICENSE & NOTICE.md)
 */
async function importLevniAssets(sourceRepoDir: string): Promise<{
  assets: IllustrationAsset[];
  excludedPixelCount: number;
  rejectedCount: number;
}> {
  const propsDir = path.join(sourceRepoDir, 'library', 'props');
  if (!(await pathExists(propsDir))) {
    return { assets: [], excludedPixelCount: 0, rejectedCount: 0 };
  }

  const outBase = path.join(env.assetsDir, 'levni');
  const outSvgDir = path.join(outBase, 'svg');
  await fs.mkdir(outSvgDir, { recursive: true });

  // Preserve required CC BY 4.0 LICENSE and NOTICE.md
  for (const noticeFile of ['LICENSE', 'NOTICE.md']) {
    const src = path.join(sourceRepoDir, 'library', noticeFile);
    if (await pathExists(src)) {
      await fs.copyFile(src, path.join(outBase, noticeFile));
    }
  }

  const files = (await fs.readdir(propsDir)).filter((f) => f.endsWith('.json')).sort();
  const assets: IllustrationAsset[] = [];
  let excludedPixelCount = 0;
  let rejectedCount = 0;

  const policy = LICENCE_REGISTRY.levni;

  for (const file of files) {
    // Strictly exclude pixel-* style assets
    if (file.startsWith('pixel-')) {
      excludedPixelCount += 1;
      continue;
    }

    const raw = await fs.readFile(path.join(propsDir, file), 'utf-8');
    const prop = JSON.parse(raw) as LevniPropJson;
    const variants = prop.variants || [];
    if (variants.length === 0) {
      rejectedCount += 1;
      continue;
    }

    // Compile the primary variant (v0) to pure B&W SVG for fast lightweight storage
    const primaryVariant = variants[0];
    const compiled = compileLevniVariantToBwSvg(prop, primaryVariant);
    if (compiled.qualityStatus !== 'approved') {
      rejectedCount += 1;
      continue;
    }

    const slug = slugify(prop.name || file.replace(/\.json$/, ''));
    const relPath = path.join('levni', 'svg', `${slug}.svg`);
    await fs.writeFile(path.join(env.assetsDir, relPath), compiled.svg, 'utf-8');

    const category = mapLevniCategory(prop.category, prop.name);
    const variantNotes = variants
      .map((v) => v.note || '')
      .filter(Boolean)
      .join('; ');

    const keywords = buildEnglishKeywords({
      name: prop.name,
      originalTags: prop.tags || [],
      variantNote: variantNotes,
      category,
    });

    const authorCredit = prop.author ? `Drawings by ${prop.author} via Levni (CC BY 4.0)` : policy.attributionText;

    assets.push({
      id: `LV-${slug.toUpperCase()}`,
      originalId: prop.name,
      name: titleCase(prop.name),
      source: 'levni',
      category,
      subcategory: prop.category || 'general',
      description: primaryVariant.note
        ? `Minimalist hand-drawn ${titleCase(prop.name)}: ${primaryVariant.note}`
        : `Minimalist hand-drawn ${titleCase(prop.name)} illustration`,
      keywords,
      originalTags: prop.tags || [],
      language: 'en',
      visualStyle: 'black-white-hand-drawn',
      qualityStatus: 'approved',
      format: 'svg',
      localPath: relPath,
      license: policy.license,
      attribution: authorCredit,
      commercialUseAllowed: policy.commercialUseAllowed,
      variantId: 'v0',
    });
  }

  return { assets, excludedPixelCount, rejectedCount };
}

/**
 * SOURCE B: Open Peeps importer (extracts real modular CC0 Pablo Stanley SVGs from react-peeps TSX)
 */
function extractJsxSvgInner(tsxContent: string): string | null {
  const match = tsxContent.match(/return\s*\(\s*([\s\S]*?)\s*\);\s*\};?/);
  if (!match?.[1]) return null;
  let inner = match[1].trim();
  // Convert JSX attributes to valid standalone SVG XML
  inner = inner
    .replace(/fill=\{[^}]*backgroundColor[^}]*\}/g, 'fill="#FFFFFF"')
    .replace(/fill=\{[^}]*strokeColor[^}]*\}/g, 'fill="#111111"')
    .replace(/stroke=\{[^}]*strokeColor[^}]*\}/g, 'stroke="#111111"')
    .replace(/stroke=\{[^}]*backgroundColor[^}]*\}/g, 'stroke="#FFFFFF"')
    .replace(/fill=\{[^}]+\}/g, 'fill="#111111"')
    .replace(/stroke=\{[^}]+\}/g, 'stroke="#111111"')
    .replace(/fillRule=/g, 'fill-rule=')
    .replace(/clipRule=/g, 'clip-rule=')
    .replace(/strokeWidth=/g, 'stroke-width=')
    .replace(/strokeLinecap=/g, 'stroke-linecap=')
    .replace(/strokeLinejoin=/g, 'stroke-linejoin=')
    .replace(/strokeMiterlimit=/g, 'stroke-miterlimit=')
    .replace(/className=/g, 'class=');
  if (!inner.includes('<path') && !inner.includes('<g')) return null;
  return inner;
}

async function importOpenPeepsAssets(sourceRepoDir: string): Promise<{ assets: IllustrationAsset[] }> {
  const peepsDir = path.join(sourceRepoDir, 'src', 'peeps');
  if (!(await pathExists(peepsDir))) {
    return { assets: [] };
  }

  const outBase = path.join(env.assetsDir, 'open_peeps');
  const outSvgDir = path.join(outBase, 'svg');
  await fs.mkdir(outSvgDir, { recursive: true });

  const licenseSrc = path.join(sourceRepoDir, 'LICENSE');
  if (await pathExists(licenseSrc)) {
    await fs.copyFile(licenseSrc, path.join(outBase, 'LICENSE'));
  }

  // Curated high-utility Open Peeps poses & faces for educational storytelling
  const poseTargets: Array<{
    relTsx: string;
    name: string;
    pose: string;
    keywords: string[];
    viewBox: string;
  }> = [
    {
      relTsx: 'pose/standing/BlazerBW.tsx',
      name: 'Open Peeps Standing Blazer',
      pose: 'standing',
      keywords: ['businessman', 'leader', 'executive', 'standing', 'blazer', 'person', 'people'],
      viewBox: '0 0 1100 1850',
    },
    {
      relTsx: 'pose/standing/PointingFingerBW.tsx',
      name: 'Open Peeps Pointing Presenter',
      pose: 'pointing',
      keywords: ['pointing', 'explaining', 'mentor', 'teacher', 'presenter', 'person', 'people'],
      viewBox: '0 0 1100 1850',
    },
    {
      relTsx: 'pose/standing/WalkingBW.tsx',
      name: 'Open Peeps Walking Person',
      pose: 'walking',
      keywords: ['walking', 'moving', 'journey', 'commuting', 'person', 'people'],
      viewBox: '0 0 1100 1850',
    },
    {
      relTsx: 'pose/standing/CrossedArmsBW.tsx',
      name: 'Open Peeps Confident Crossed Arms',
      pose: 'standing',
      keywords: ['confident', 'thinking', 'boss', 'leader', 'standing', 'person', 'people'],
      viewBox: '0 0 1100 1850',
    },
    {
      relTsx: 'pose/bust/Explaining.tsx',
      name: 'Open Peeps Explaining Bust',
      pose: 'talking',
      keywords: ['talking', 'explaining', 'teacher', 'coach', 'speaking', 'person', 'people'],
      viewBox: '0 0 1000 1000',
    },
    {
      relTsx: 'pose/bust/Paper.tsx',
      name: 'Open Peeps Reading Paper',
      pose: 'reading',
      keywords: ['reading', 'studying', 'document', 'notes', 'learner', 'person', 'people'],
      viewBox: '0 0 1000 1000',
    },
    {
      relTsx: 'pose/bust/Device.tsx',
      name: 'Open Peeps Working Device',
      pose: 'working',
      keywords: ['working', 'phone', 'tablet', 'technology', 'learner', 'person', 'people'],
      viewBox: '0 0 1000 1000',
    },
    {
      relTsx: 'pose/bust/PointingUp.tsx',
      name: 'Open Peeps Idea Pointing Up',
      pose: 'pointing',
      keywords: ['idea', 'insight', 'pointing', 'excited', 'explaining', 'person', 'people'],
      viewBox: '0 0 1000 1000',
    },
    {
      relTsx: 'pose/sitting/ClosedLegBW.tsx',
      name: 'Open Peeps Sitting Learner',
      pose: 'sitting',
      keywords: ['sitting', 'relaxing', 'listening', 'student', 'person', 'people'],
      viewBox: '0 0 1150 1550',
    },
    {
      relTsx: 'pose/sitting/Bike.tsx',
      name: 'Open Peeps Cycling Rider',
      pose: 'running',
      keywords: ['bicycle', 'cycling', 'bike', 'rider', 'momentum', 'person', 'people'],
      viewBox: '0 0 1400 1500',
    },
  ];

  // Read default Calm/Smile head piece to pair cleanly with Open Peeps poses
  const faceCalmPath = path.join(peepsDir, 'face', 'Calm.tsx');
  const faceSmilePath = path.join(peepsDir, 'face', 'Smile.tsx');
  const hairShortPath = path.join(peepsDir, 'hair', 'Short1.tsx');
  const faceInner = (await pathExists(faceSmilePath))
    ? extractJsxSvgInner(await fs.readFile(faceSmilePath, 'utf-8'))
    : (await pathExists(faceCalmPath))
      ? extractJsxSvgInner(await fs.readFile(faceCalmPath, 'utf-8'))
      : null;
  const hairInner = (await pathExists(hairShortPath))
    ? extractJsxSvgInner(await fs.readFile(hairShortPath, 'utf-8'))
    : null;

  const assets: IllustrationAsset[] = [];
  const policy = LICENCE_REGISTRY.open_peeps;

  for (const item of poseTargets) {
    const fullTsxPath = path.join(peepsDir, item.relTsx);
    if (!(await pathExists(fullTsxPath))) continue;
    const bodyInner = extractJsxSvgInner(await fs.readFile(fullTsxPath, 'utf-8'));
    if (!bodyInner) continue;

    const svgRaw = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${item.viewBox}" width="320" height="320">`,
      `  <g id="body">${bodyInner}</g>`,
      faceInner ? `  <g id="face" transform="translate(360, 120)">${faceInner}</g>` : '',
      hairInner ? `  <g id="hair" transform="translate(275, 25)">${hairInner}</g>` : '',
      `</svg>`,
    ]
      .filter(Boolean)
      .join('\n');

    const normalized = normalizeExternalSvgToBw(svgRaw, policy.attributionText);
    if (normalized.qualityStatus !== 'approved') continue;

    const slug = slugify(item.name);
    const relPath = path.join('open_peeps', 'svg', `${slug}.svg`);
    await fs.writeFile(path.join(env.assetsDir, relPath), normalized.svg, 'utf-8');

    assets.push({
      id: `OP-${slug.toUpperCase()}`,
      originalId: item.relTsx,
      name: item.name,
      source: 'open_peeps',
      category: 'people',
      subcategory: item.pose,
      description: `Hand-drawn Open Peeps human character (${item.pose} pose)`,
      keywords: buildEnglishKeywords({
        name: item.name,
        category: 'people',
        extra: item.keywords,
      }),
      originalTags: item.keywords,
      language: 'en',
      visualStyle: 'black-white-hand-drawn',
      qualityStatus: 'approved',
      format: 'svg',
      localPath: relPath,
      license: policy.license,
      attribution: policy.attributionText,
      commercialUseAllowed: policy.commercialUseAllowed,
    });
  }

  return { assets };
}

/**
 * SOURCE C: Kitbitz importer (normalizes CC0 SVG environments, cities, interiors, nature, medieval)
 */
const KITBITZ_KIT_TO_CATEGORY: Record<string, NormalizedCategory> = {
  'city-kit': 'buildings',
  'interior-kit': 'everyday_activities',
  'medieval-kit': 'history',
  'nature-kit': 'nature',
  'ruins-kit': 'history',
};

async function importKitbitzAssets(
  sourceRepoDir: string,
  maxPerKit = 25,
): Promise<{ assets: IllustrationAsset[]; rejectedCount: number }> {
  const kitsDir = path.join(sourceRepoDir, 'kits');
  if (!(await pathExists(kitsDir))) {
    return { assets: [], rejectedCount: 0 };
  }

  const outBase = path.join(env.assetsDir, 'kitbitz');
  const outSvgDir = path.join(outBase, 'svg');
  await fs.mkdir(outSvgDir, { recursive: true });

  const licenseSrc = path.join(sourceRepoDir, 'LICENSE.md');
  if (await pathExists(licenseSrc)) {
    await fs.copyFile(licenseSrc, path.join(outBase, 'LICENSE.md'));
  }

  const assets: IllustrationAsset[] = [];
  let rejectedCount = 0;
  const policy = LICENCE_REGISTRY.kitbitz;

  const kitFolders = (await fs.readdir(kitsDir)).sort();
  for (const kit of kitFolders) {
    const category = KITBITZ_KIT_TO_CATEGORY[kit];
    if (!category) continue;

    const kitPath = path.join(kitsDir, kit);
    const svgFiles = (await fs.readdir(kitPath))
      .filter((f) => f.endsWith('.svg'))
      .sort()
      .slice(0, maxPerKit);

    for (const file of svgFiles) {
      const raw = await fs.readFile(path.join(kitPath, file), 'utf-8');
      const normalized = normalizeExternalSvgToBw(
        raw,
        `${policy.attributionText} (${kit}/${file})`,
      );
      if (normalized.qualityStatus !== 'approved') {
        rejectedCount += 1;
        continue;
      }

      const baseName = file.replace(/\.svg$/i, '');
      const slug = slugify(`${kit.replace(/-kit$/, '')}-${baseName}`);
      const relPath = path.join('kitbitz', 'svg', `${slug}.svg`);
      await fs.writeFile(path.join(env.assetsDir, relPath), normalized.svg, 'utf-8');

      assets.push({
        id: `KB-${slug.toUpperCase()}`,
        originalId: `${kit}/${file}`,
        name: titleCase(baseName),
        source: 'kitbitz',
        category,
        subcategory: kit.replace(/-kit$/, ''),
        description: `Hand-drawn ${titleCase(baseName)} environment/object illustration (${kit})`,
        keywords: buildEnglishKeywords({
          name: baseName,
          category,
          extra: [kit.replace(/-kit$/, ''), 'environment', 'scene'],
        }),
        originalTags: [kit, baseName],
        language: 'en',
        visualStyle: 'black-white-hand-drawn',
        qualityStatus: 'approved',
        format: 'svg',
        localPath: relPath,
        license: policy.license,
        attribution: policy.attributionText,
        commercialUseAllowed: policy.commercialUseAllowed,
      });
    }
  }

  return { assets, rejectedCount };
}

/**
 * SOURCE D: CocoMaterial local drop-in importer (scans server/assets/cocomaterial/raw/*.svg)
 */
async function importCocoMaterialAssets(): Promise<{ assets: IllustrationAsset[] }> {
  const rawDir = path.join(env.assetsDir, 'cocomaterial', 'raw');
  const outSvgDir = path.join(env.assetsDir, 'cocomaterial', 'svg');
  await fs.mkdir(rawDir, { recursive: true });
  await fs.mkdir(outSvgDir, { recursive: true });

  const files = (await fs.readdir(rawDir)).filter((f) => f.endsWith('.svg')).sort();
  const assets: IllustrationAsset[] = [];
  const policy = LICENCE_REGISTRY.cocomaterial;

  for (const file of files) {
    const raw = await fs.readFile(path.join(rawDir, file), 'utf-8');
    const normalized = normalizeExternalSvgToBw(raw, policy.attributionText);
    if (normalized.qualityStatus !== 'approved') continue;

    const baseName = file.replace(/\.svg$/i, '');
    const slug = slugify(baseName);
    const relPath = path.join('cocomaterial', 'svg', `${slug}.svg`);
    await fs.writeFile(path.join(env.assetsDir, relPath), normalized.svg, 'utf-8');

    assets.push({
      id: `CM-${slug.toUpperCase()}`,
      originalId: file,
      name: titleCase(baseName),
      source: 'cocomaterial',
      category: 'objects',
      subcategory: 'supplementary',
      description: `Hand-drawn CocoMaterial ${titleCase(baseName)} illustration`,
      keywords: buildEnglishKeywords({ name: baseName, category: 'objects' }),
      originalTags: [baseName],
      language: 'en',
      visualStyle: 'black-white-hand-drawn',
      qualityStatus: 'approved',
      format: 'svg',
      localPath: relPath,
      license: policy.license,
      attribution: policy.attributionText,
      commercialUseAllowed: policy.commercialUseAllowed,
    });
  }

  return { assets };
}

/**
 * SOURCE E: Custom Modular Character System importer
 */
async function importModularCharacterAssets(): Promise<IllustrationAsset[]> {
  const outSvgDir = path.join(env.assetsDir, 'characters', 'svg');
  await fs.mkdir(outSvgDir, { recursive: true });
  const policy = LICENCE_REGISTRY.modular_character;

  const assets: IllustrationAsset[] = [];
  for (const prof of MODULAR_CHARACTER_PROFILES) {
    const svg = composeModularCharacterSvg(prof, {
      pose: 'standing',
      expression: 'neutral',
      facing: 'right',
    });
    const relPath = path.join('characters', 'svg', `${prof.characterId}.svg`);
    await fs.writeFile(path.join(env.assetsDir, relPath), svg, 'utf-8');

    assets.push({
      id: prof.assetId,
      originalId: prof.characterId,
      name: prof.name,
      source: 'modular_character',
      category: 'people',
      subcategory: 'reusable_character',
      description: prof.description,
      keywords: prof.keywords,
      originalTags: prof.aliases,
      language: 'en',
      visualStyle: 'black-white-hand-drawn',
      qualityStatus: 'approved',
      format: 'svg',
      localPath: relPath,
      license: policy.license,
      attribution: policy.attributionText,
      commercialUseAllowed: policy.commercialUseAllowed,
      characterId: prof.characterId,
      availablePoses: prof.availablePoses,
      availableExpressions: prof.availableExpressions,
    });
  }

  return assets;
}

export async function runFullAssetImport(options?: {
  levniRepoDir?: string;
  openPeepsRepoDir?: string;
  kitbitzRepoDir?: string;
}) {
  const levniDir = options?.levniRepoDir || '/tmp/levni-inspect';
  const openPeepsDir = options?.openPeepsRepoDir || '/tmp/openpeeps-inspect';
  const kitbitzDir = options?.kitbitzRepoDir || '/tmp/kitbitz-inspect';

  const levni = await importLevniAssets(levniDir);
  const openPeeps = await importOpenPeepsAssets(openPeepsDir);
  const kitbitz = await importKitbitzAssets(kitbitzDir, 25);
  const coco = await importCocoMaterialAssets();
  const modularChars = await importModularCharacterAssets();

  const allAssets = [
    ...levni.assets,
    ...openPeeps.assets,
    ...kitbitz.assets,
    ...coco.assets,
    ...modularChars,
  ];

  const catalogue = await saveCatalogue(allAssets);

  return {
    catalogue,
    stats: {
      levniImported: levni.assets.length,
      levniExcludedPixel: levni.excludedPixelCount,
      levniRejected: levni.rejectedCount,
      openPeepsImported: openPeeps.assets.length,
      kitbitzImported: kitbitz.assets.length,
      kitbitzRejected: kitbitz.rejectedCount,
      cocomaterialImported: coco.assets.length,
      modularCharactersImported: modularChars.length,
      totalApproved: catalogue.totals.approved,
    },
  };
}
