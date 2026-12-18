import { searchUnifiedCatalogue } from './assetSearch.js';
import { resolveCharacterProfile } from './characterProfiles.js';
import { generateMissingIllustrationFallback } from './imageGenerationService.js';
import {
  AssetRequest,
  AssetSelectionRecord,
  IllustrationAsset,
  NormalizedCategory,
} from './types.js';

export interface ResolvedAssetOutcome {
  assets: IllustrationAsset[];
  record: AssetSelectionRecord;
}

const MIN_GOOD_SCORE = 6.5;

/**
 * 6-Tier Intelligent Asset Resolver (Section 7):
 *   Priority 1: Levni Folio (objects, concepts, environments)
 *   Priority 2: Open Peeps + Custom Modular Character System (people, faces, poses)
 *   Priority 3: Kitbitz (supplementary environments, nature, buildings, historical)
 *   Priority 4: CocoMaterial (supplementary gaps)
 *   Priority 5: Compose multiple existing illustrations for compound requests
 *   Priority 6: Separately configured AI image-generation fallback (only if genuinely missing)
 */
export async function resolveVisualRequest(req: AssetRequest): Promise<ResolvedAssetOutcome> {
  const started = Date.now();
  const category: NormalizedCategory = req.category || 'objects';
  const descLower = req.description.toLowerCase();

  const isPeopleRequest =
    req.role === 'character' ||
    category === 'people' ||
    category === 'emotions' ||
    Boolean(req.characterName) ||
    /\b(person|man|woman|businessman|businesswoman|teacher|student|mentor|coach|philosopher|king|leader|character|david|maya|leo|marcus|claire|sam)\b/i.test(
      descLower,
    );

  // Check if this is a compound scene request (e.g. "businessman standing beside a building")
  const compoundMatch = descLower.match(/^(.+?)\s+(?:beside|next to|with|near|in front of|at|holding)\s+(.+)$/i);
  if (compoundMatch && req.role !== 'character') {
    const leftDesc = compoundMatch[1].trim();
    const rightDesc = compoundMatch[2].trim();
    const leftRes = await resolveVisualRequest({
      description: leftDesc,
      role: /\b(man|woman|person|businessman|leader|student|character)\b/i.test(leftDesc)
        ? 'character'
        : 'object',
      pose: req.pose,
      expression: req.expression,
    });
    const rightRes = await resolveVisualRequest({
      description: rightDesc,
      category,
      role: 'object',
    });

    const combinedAssets = [...leftRes.assets, ...rightRes.assets];
    if (combinedAssets.length >= 2) {
      return {
        assets: combinedAssets,
        record: {
          requestedDescription: req.description,
          requestedCategory: category,
          candidateAssetIds: [
            ...leftRes.record.candidateAssetIds,
            ...rightRes.record.candidateAssetIds,
          ].slice(0, 8),
          selectedAssetIds: combinedAssets.map((a) => a.id),
          selectedSource: 'composed',
          selectionReason: `Composed ${combinedAssets.length} existing assets (${combinedAssets.map((a) => `${a.source}:${a.id}`).join(' + ')}) for compound visual request.`,
          compositionRequired: true,
          imageGenerationRequired: false,
          retrievalTimeMs: Date.now() - started,
        },
      };
    }
  }

  const allCandidates: string[] = [];

  // PRIORITY 2 (runs first when request is specifically a human character!)
  if (isPeopleRequest) {
    const charMatches = await searchUnifiedCatalogue({
      query: req.characterName ? `${req.characterName} ${req.description}` : req.description,
      sources: ['modular_character', 'open_peeps'],
      limit: 5,
    });
    allCandidates.push(...charMatches.map((m) => m.asset.id));

    if (charMatches.length > 0 && charMatches[0].score >= 3) {
      const winner = charMatches[0].asset;
      return {
        assets: [winner],
        record: {
          requestedDescription: req.description,
          requestedCategory: category,
          candidateAssetIds: allCandidates,
          selectedAssetIds: [winner.id],
          selectedSource: winner.source,
          selectionReason: `Matched reusable human character "${winner.name}" (${winner.source}, score=${charMatches[0].score}) supporting consistent identity across scenes.`,
          compositionRequired: false,
          imageGenerationRequired: false,
          retrievalTimeMs: Date.now() - started,
        },
      };
    }

    // Deterministic profile resolution for any named/described character
    const profile = resolveCharacterProfile(req.characterName || req.description);
    const byId = await searchUnifiedCatalogue({
      query: profile.name,
      sources: ['modular_character'],
      limit: 1,
    });
    if (byId.length > 0) {
      const winner = byId[0].asset;
      return {
        assets: [winner],
        record: {
          requestedDescription: req.description,
          requestedCategory: category,
          candidateAssetIds: [winner.id],
          selectedAssetIds: [winner.id],
          selectedSource: 'modular_character',
          selectionReason: `Assigned consistent modular character profile "${profile.name}" (${profile.characterId}) for "${req.characterName || req.description}".`,
          compositionRequired: false,
          imageGenerationRequired: false,
          retrievalTimeMs: Date.now() - started,
        },
      };
    }
  }

  // PRIORITY 1: Search Levni Folio (objects, concepts, environments)
  const levniMatches = await searchUnifiedCatalogue({
    query: req.description,
    category,
    sources: ['levni'],
    excludeAssetIds: req.excludeAssetIds,
    limit: 5,
  });
  allCandidates.push(...levniMatches.map((m) => m.asset.id));
  if (levniMatches.length > 0 && levniMatches[0].score >= MIN_GOOD_SCORE) {
    const winner = levniMatches[0].asset;
    return {
      assets: [winner],
      record: {
        requestedDescription: req.description,
        requestedCategory: category,
        candidateAssetIds: allCandidates,
        selectedAssetIds: [winner.id],
        selectedSource: 'levni',
        selectionReason: `Priority 1 match in Levni Folio: "${winner.name}" (score=${levniMatches[0].score}, terms=${levniMatches[0].matchedTerms.join(',')}).`,
        compositionRequired: false,
        imageGenerationRequired: false,
        retrievalTimeMs: Date.now() - started,
      },
    };
  }

  // PRIORITY 3: Search Kitbitz (supplementary environments, nature, cities, historical)
  const kitbitzMatches = await searchUnifiedCatalogue({
    query: req.description,
    category,
    sources: ['kitbitz'],
    excludeAssetIds: req.excludeAssetIds,
    limit: 5,
  });
  allCandidates.push(...kitbitzMatches.map((m) => m.asset.id));
  if (kitbitzMatches.length > 0 && kitbitzMatches[0].score >= MIN_GOOD_SCORE) {
    const winner = kitbitzMatches[0].asset;
    return {
      assets: [winner],
      record: {
        requestedDescription: req.description,
        requestedCategory: category,
        candidateAssetIds: allCandidates,
        selectedAssetIds: [winner.id],
        selectedSource: 'kitbitz',
        selectionReason: `Priority 3 match in Kitbitz: "${winner.name}" (score=${kitbitzMatches[0].score}, terms=${kitbitzMatches[0].matchedTerms.join(',')}).`,
        compositionRequired: false,
        imageGenerationRequired: false,
        retrievalTimeMs: Date.now() - started,
      },
    };
  }

  // PRIORITY 4: Search CocoMaterial + previously cached AI-generated assets
  const suppMatches = await searchUnifiedCatalogue({
    query: req.description,
    category,
    sources: ['cocomaterial', 'ai_generated', 'open_peeps'],
    excludeAssetIds: req.excludeAssetIds,
    limit: 5,
  });
  allCandidates.push(...suppMatches.map((m) => m.asset.id));
  if (suppMatches.length > 0 && suppMatches[0].score >= MIN_GOOD_SCORE) {
    const winner = suppMatches[0].asset;
    return {
      assets: [winner],
      record: {
        requestedDescription: req.description,
        requestedCategory: category,
        candidateAssetIds: allCandidates,
        selectedAssetIds: [winner.id],
        selectedSource: winner.source,
        selectionReason: `Priority 4 match in ${winner.source}: "${winner.name}" (score=${suppMatches[0].score}).`,
        compositionRequired: false,
        imageGenerationRequired: false,
        reusedCachedGeneration: winner.source === 'ai_generated',
        retrievalTimeMs: Date.now() - started,
      },
    };
  }

  // PRIORITY 5: Check if any moderately strong existing match across all libraries fits
  const bestOverall = [...levniMatches, ...kitbitzMatches, ...suppMatches].sort(
    (a, b) => b.score - a.score,
  )[0];
  if (bestOverall && bestOverall.score >= 5.0) {
    return {
      assets: [bestOverall.asset],
      record: {
        requestedDescription: req.description,
        requestedCategory: category,
        candidateAssetIds: allCandidates,
        selectedAssetIds: [bestOverall.asset.id],
        selectedSource: bestOverall.asset.source,
        selectionReason: `Cross-source existing match: "${bestOverall.asset.name}" from ${bestOverall.asset.source} (score=${bestOverall.score}).`,
        compositionRequired: false,
        imageGenerationRequired: false,
        retrievalTimeMs: Date.now() - started,
      },
    };
  }

  // PRIORITY 6: Genuine visual gap — invoke optional, separately configured AI image-generation fallback
  const fallbackReason = `No suitable match >= ${MIN_GOOD_SCORE} across Levni, Open Peeps, Modular Characters, Kitbitz, or CocoMaterial.`;
  const genResult = await generateMissingIllustrationFallback({
    description: req.description,
    category,
    reason: fallbackReason,
  });

  if (genResult.asset) {
    return {
      assets: [genResult.asset],
      record: {
        requestedDescription: req.description,
        requestedCategory: category,
        candidateAssetIds: allCandidates,
        selectedAssetIds: [genResult.asset.id],
        selectedSource: 'ai_generated',
        selectionReason:
          genResult.status === 'reused_cache'
            ? `Reused previously AI-generated asset ${genResult.asset.id} from local cache ($0 cost).`
            : `Generated new reusable B&W illustration ${genResult.asset.id} via configured image model.`,
        compositionRequired: false,
        imageGenerationRequired: genResult.status === 'generated',
        imageGenerationReason: fallbackReason,
        reusedCachedGeneration: genResult.status === 'reused_cache',
        retrievalTimeMs: Date.now() - started,
      },
    };
  }

  // Image generation disabled or failed: return honest missing-asset record (never silently hallucinate!)
  return {
    assets: [],
    record: {
      requestedDescription: req.description,
      requestedCategory: category,
      candidateAssetIds: allCandidates,
      selectedAssetIds: [],
      selectedSource: 'missing',
      selectionReason: genResult.error || fallbackReason,
      compositionRequired: false,
      imageGenerationRequired: true,
      imageGenerationReason: fallbackReason,
      retrievalTimeMs: Date.now() - started,
    },
  };
}
