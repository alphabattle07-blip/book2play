import { AssetSource, IllustrationAsset } from './types.js';

export interface SourceLicencePolicy {
  source: AssetSource;
  displayName: string;
  homepage: string;
  license: string;
  commercialUseAllowed: boolean;
  attributionRequired: boolean;
  attributionText: string;
  modificationAllowed: boolean;
  redistributionNotes: string;
  localLicenseFile?: string;
}

export const LICENCE_REGISTRY: Record<AssetSource, SourceLicencePolicy> = {
  levni: {
    source: 'levni',
    displayName: 'Levni Folio',
    homepage: 'https://levni.dev/',
    license: 'CC BY 4.0',
    commercialUseAllowed: true,
    attributionRequired: true,
    attributionText: 'Illustration made with Levni, drawings by Ortak Alan (CC BY 4.0)',
    modificationAllowed: true,
    redistributionNotes:
      'Levni engine code is MIT; Levni Folio drawings (library/props/*.json and SVGs rendered from them) are CC BY 4.0 by Ortak Alan. Retain LICENSE and NOTICE.md.',
    localLicenseFile: 'levni/LICENSE',
  },
  open_peeps: {
    source: 'open_peeps',
    displayName: 'Open Peeps',
    homepage: 'https://www.openpeeps.com/',
    license: 'CC0 1.0 Universal',
    commercialUseAllowed: true,
    attributionRequired: false,
    attributionText: 'Open Peeps by Pablo Stanley (CC0 1.0 Public Domain)',
    modificationAllowed: true,
    redistributionNotes: 'Public domain dedication; commercial use and remixing permitted without attribution.',
    localLicenseFile: 'open_peeps/LICENSE',
  },
  kitbitz: {
    source: 'kitbitz',
    displayName: 'Kitbitz',
    homepage: 'https://kitbitz.art/',
    license: 'CC0 1.0 Universal',
    commercialUseAllowed: true,
    attributionRequired: false,
    attributionText: 'Kitbitz Hand-Drawn Vector Kits (CC0 1.0 Public Domain)',
    modificationAllowed: true,
    redistributionNotes: 'Public domain dedication; free for personal and commercial products.',
    localLicenseFile: 'kitbitz/LICENSE.md',
  },
  cocomaterial: {
    source: 'cocomaterial',
    displayName: 'CocoMaterial',
    homepage: 'https://cocomaterial.com/',
    license: 'CC0 1.0 Universal',
    commercialUseAllowed: true,
    attributionRequired: false,
    attributionText: 'CocoMaterial by Kaleidos (CC0 1.0 Public Domain)',
    modificationAllowed: true,
    redistributionNotes:
      'CC0 1.0 for personal and commercial use; do not redistribute as a competing illustration directory.',
  },
  modular_character: {
    source: 'modular_character',
    displayName: 'Book2Play Modular Character System',
    homepage: 'https://github.com/alphabattle07-blip/book2play',
    license: 'Book2Play Proprietary / MIT',
    commercialUseAllowed: true,
    attributionRequired: false,
    attributionText: 'Book2Play Original Modular SVG Characters',
    modificationAllowed: true,
    redistributionNotes: 'Original Book2Play modular character components.',
  },
  ai_generated: {
    source: 'ai_generated',
    displayName: 'Book2Play AI-Generated Fallback Asset',
    homepage: 'https://github.com/alphabattle07-blip/book2play',
    license: 'Generated Original Asset',
    commercialUseAllowed: true,
    attributionRequired: false,
    attributionText: 'Generated via configured Book2Play image model (cached for reuse)',
    modificationAllowed: true,
    redistributionNotes: 'Subject to configured model provider terms of service.',
  },
};

export interface VideoAttributionReport {
  generatedAt: string;
  creditsLine: string;
  requiredAttributions: string[];
  sourcesUsed: Array<{
    source: AssetSource;
    displayName: string;
    license: string;
    attributionRequired: boolean;
    attributionText: string;
    assetCount: number;
    assetIds: string[];
  }>;
}

export function buildAttributionReport(assetsUsed: IllustrationAsset[]): VideoAttributionReport {
  const grouped = new Map<AssetSource, IllustrationAsset[]>();
  for (const asset of assetsUsed) {
    const list = grouped.get(asset.source) || [];
    if (!list.some((a) => a.id === asset.id)) {
      list.push(asset);
    }
    grouped.set(asset.source, list);
  }

  const sourcesUsed = Array.from(grouped.entries()).map(([source, list]) => {
    const policy = LICENCE_REGISTRY[source];
    return {
      source,
      displayName: policy.displayName,
      license: policy.license,
      attributionRequired: policy.attributionRequired,
      attributionText: policy.attributionText,
      assetCount: list.length,
      assetIds: list.map((a) => a.id),
    };
  });

  const requiredAttributions = sourcesUsed
    .filter((s) => s.attributionRequired)
    .map((s) => s.attributionText);

  const creditsLine =
    requiredAttributions.length > 0
      ? requiredAttributions.join(' • ')
      : 'All visual assets used under CC0 Public Domain / Book2Play original license.';

  return {
    generatedAt: new Date().toISOString(),
    creditsLine,
    requiredAttributions,
    sourcesUsed,
  };
}
