import { loadCatalogue } from './assetCatalogue.js';
import { AssetSource, IllustrationAsset, NormalizedCategory } from './types.js';

export interface AssetSearchOptions {
  query: string;
  category?: NormalizedCategory;
  sources?: AssetSource[];
  excludeAssetIds?: string[];
  limit?: number;
}

export interface RankedAssetMatch {
  asset: IllustrationAsset;
  score: number;
  matchedTerms: string[];
}

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'in',
  'on',
  'at',
  'to',
  'for',
  'of',
  'and',
  'or',
  'with',
  'by',
  'from',
  'near',
  'beside',
  'next',
  'standing',
  'sitting',
  'showing',
  'simple',
  'small',
  'big',
  'minimalist',
  'hand',
  'drawn',
  'black',
  'white',
  'illustration',
  'drawing',
  'sketch',
  'about',
  'into',
  'that',
  'this',
  'clean',
  'whiteboard',
  'background',
  'minimal',
  'outline',
  'ink',
  'line',
  'lines',
  'linework',
  'bright',
  'studio',
  'wall',
  'empty',
  'plain',
  'scene',
  'subtle',
  'soft',
  'tiny',
  'large',
  'across',
  'above',
  'below',
  'left',
  'right',
  'center',
  'draws',
  'draw',
  'appears',
  'fades',
  'slides',
  'panel',
  'frame',
  'two',
  'one',
  'slowly',
  'gently',
  'smoothly',
  'over',
  'under',
  'open',
  'closed',
  'ancient',
  'vintage',
  'modern',
  'calm',
  'inner',
  'representing',
  'illustrating',
  'contrasting',
]);

const QUERY_SYNONYMS: Record<string, string[]> = {
  businessman: ['david', 'briefcase', 'man', 'executive', 'business', 'office'],
  businesswoman: ['claire', 'woman', 'executive', 'business'],
  entrepreneur: ['david', 'startup', 'rocket', 'business', 'briefcase'],
  leader: ['coach', 'crown', 'mentor', 'king', 'leader'],
  king: ['crown', 'castle', 'throne', 'royal', 'philosopher'],
  palace: ['castle', 'building', 'architecture', 'crown'],
  wealth: ['money', 'coin', 'gold', 'bank', 'chart'],
  habit: ['calendar', 'clock', 'checklist', 'cycle', 'routine'],
  habits: ['calendar', 'clock', 'checklist', 'cycle', 'routine'],
  compound: ['chart', 'graph', 'growth', 'rocket', 'tree'],
  growth: ['chart', 'graph', 'tree', 'rocket', 'plant'],
  idea: ['lightbulb', 'bulb', 'brain', 'spark', 'lamp'],
  war: ['sword', 'shield', 'castle', 'strategy', 'chess'],
  strategy: ['chess', 'map', 'compass', 'sword', 'target'],
  mind: ['brain', 'head', 'thinking', 'meditation', 'book'],
  stoic: ['philosopher', 'shield', 'mountain', 'column', 'calm'],
  cycling: ['bicycle', 'bike', 'wheel'],
  temperature: ['thermometer', 'ice', 'fire'],
  office: ['building', 'desk', 'laptop', 'briefcase'],
  company: ['building', 'office', 'briefcase', 'chart'],
};

const searchCache = new Map<string, RankedAssetMatch[]>();

export function clearSearchCache(): void {
  searchCache.clear();
}

export function tokenizeQuery(query: string): { core: string[]; expanded: string[] } {
  const rawTokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));

  const core = Array.from(new Set(rawTokens));
  const expanded = new Set<string>(core);
  for (const t of core) {
    const syns = QUERY_SYNONYMS[t];
    if (syns) syns.forEach((s) => expanded.add(s));
  }

  return { core, expanded: Array.from(expanded) };
}

export async function searchUnifiedCatalogue(
  opts: AssetSearchOptions,
): Promise<RankedAssetMatch[]> {
  const limit = opts.limit ?? 8;
  const cacheKey = JSON.stringify({
    q: opts.query.trim().toLowerCase(),
    c: opts.category || '',
    s: (opts.sources || []).join(','),
    x: (opts.excludeAssetIds || []).join(','),
    l: limit,
  });

  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  const catalogue = await loadCatalogue();
  const { core, expanded } = tokenizeQuery(opts.query);
  const allowedSources = opts.sources && opts.sources.length > 0 ? new Set(opts.sources) : null;
  const excludedIds = opts.excludeAssetIds && opts.excludeAssetIds.length > 0 ? new Set(opts.excludeAssetIds) : null;

  const matches: RankedAssetMatch[] = [];

  for (const asset of catalogue.assets) {
    if (asset.qualityStatus !== 'approved') continue;
    if (allowedSources && !allowedSources.has(asset.source)) continue;
    if (excludedIds && excludedIds.has(asset.id)) continue;

    let score = 0;
    const matchedTerms: string[] = [];

    const nameLower = asset.name.toLowerCase();
    const descLower = asset.description.toLowerCase();
    const keywordSet = new Set(asset.keywords.map((k) => k.toLowerCase()));

    // Core terms carry strong weight
    for (const term of core) {
      if (nameLower === term || nameLower.split(/[\s-]+/).includes(term)) {
        score += 10;
        matchedTerms.push(term);
      } else if (keywordSet.has(term)) {
        score += 7;
        matchedTerms.push(term);
      } else if (term.length >= 4 && (nameLower.includes(term) || descLower.includes(term))) {
        score += 4;
        matchedTerms.push(term);
      }
    }

    // Synonym terms carry moderate weight
    for (const term of expanded) {
      if (core.includes(term)) continue;
      if (nameLower.split(/[\s-]+/).includes(term)) {
        score += 5;
        matchedTerms.push(term);
      } else if (keywordSet.has(term)) {
        score += 3;
        matchedTerms.push(term);
      }
    }

    // Only apply category affinity bonus when at least one keyword/term actually matched
    if (score > 0 && opts.category && asset.category === opts.category) {
      score += 2.5;
    }

    // Slight quality preference for primary curated sources
    if (score > 0) {
      if (asset.source === 'levni') score += 1.2;
      else if (asset.source === 'modular_character' || asset.source === 'open_peeps') score += 1.0;
      else if (asset.source === 'kitbitz') score += 0.8;
      else if (asset.source === 'ai_generated') score += 0.6;

      matches.push({
        asset,
        score: Number(score.toFixed(2)),
        matchedTerms: Array.from(new Set(matchedTerms)),
      });
    }
  }

  matches.sort((a, b) => b.score - a.score);
  const top = matches.slice(0, limit);

  if (searchCache.size > 400) {
    searchCache.clear();
  }
  searchCache.set(cacheKey, top);
  return top;
}
