import { NormalizedCategory, QualityStatus } from './types.js';

export interface LevniPathSpec {
  d?: string;
  fill?: string;
  stroke?: string;
  weight?: number;
  opacity?: number;
  linecap?: string;
  linejoin?: string;
}

export interface LevniVariantSpec {
  note?: string;
  paths?: LevniPathSpec[];
}

export interface LevniPropJson {
  name: string;
  category?: string;
  tags?: string[];
  author?: string;
  variants?: LevniVariantSpec[];
}

const TURKISH_TO_ENGLISH: Record<string, string[]> = {
  kitap: ['book', 'reading', 'literature'],
  roman: ['novel', 'book', 'story'],
  okumak: ['read', 'reading', 'study'],
  okuma: ['reading', 'education'],
  roket: ['rocket', 'launch', 'spacecraft'],
  uzay: ['space', 'cosmos'],
  fırlatma: ['launch', 'growth'],
  saat: ['clock', 'time', 'watch', 'schedule'],
  zaman: ['time', 'deadline', 'duration'],
  para: ['money', 'cash', 'finance', 'wealth'],
  altın: ['gold', 'wealth', 'value'],
  banka: ['bank', 'finance', 'building'],
  bina: ['building', 'architecture', 'office'],
  apartman: ['apartment', 'building', 'city'],
  ev: ['house', 'home'],
  sandalye: ['chair', 'seat'],
  masa: ['desk', 'table', 'work'],
  ağaç: ['tree', 'nature', 'growth'],
  çiçek: ['flower', 'nature', 'bloom'],
  dağ: ['mountain', 'peak', 'challenge', 'goal'],
  güneş: ['sun', 'morning', 'energy'],
  ay: ['moon', 'night'],
  su: ['water', 'flow', 'adapt'],
  ateş: ['fire', 'energy', 'passion'],
  kalp: ['heart', 'love', 'emotion', 'health'],
  beyin: ['brain', 'mind', 'thinking', 'psychology'],
  ampul: ['lightbulb', 'idea', 'insight', 'innovation'],
  fikir: ['idea', 'concept', 'thought'],
  bilgisayar: ['computer', 'laptop', 'technology', 'work'],
  telefon: ['phone', 'mobile', 'communication'],
  bisiklet: ['bicycle', 'bike', 'cycling', 'transport'],
  araba: ['car', 'driving', 'transport'],
  köprü: ['bridge', 'connection', 'crossing'],
  yol: ['road', 'path', 'journey'],
  kapı: ['door', 'opportunity', 'entry'],
  anahtar: ['key', 'solution', 'unlock'],
  kilit: ['lock', 'security', 'barrier'],
  taç: ['crown', 'king', 'leader', 'power', 'victory'],
  kılıç: ['sword', 'battle', 'strategy', 'war'],
  kalkan: ['shield', 'defense', 'protection'],
  terazi: ['scale', 'balance', 'justice', 'law'],
  kupa: ['trophy', 'award', 'victory', 'success'],
  grafik: ['chart', 'graph', 'growth', 'analytics'],
  takvim: ['calendar', 'plan', 'schedule', 'habit'],
  kalem: ['pen', 'pencil', 'writing', 'note'],
  defter: ['notebook', 'journal', 'study'],
  müzik: ['music', 'sound', 'melody'],
  kahve: ['coffee', 'morning', 'drink'],
  yemek: ['food', 'meal'],
  ilaç: ['medicine', 'health'],
  spor: ['sport', 'fitness', 'exercise'],
  kamera: ['camera', 'film', 'media'],
  mikrofon: ['microphone', 'podcast', 'speaking', 'communication'],
  mektup: ['letter', 'mail', 'message', 'communication'],
  uçak: ['airplane', 'travel', 'flight'],
  gemi: ['ship', 'voyage', 'journey'],
  pusula: ['compass', 'direction', 'guidance'],
  harita: ['map', 'strategy', 'plan', 'navigation'],
  gözlük: ['glasses', 'vision', 'wisdom'],
  çanta: ['briefcase', 'bag', 'business', 'work'],
  yıldız: ['star', 'excellence', 'goal'],
  hedef: ['target', 'goal', 'focus'],
  kayıp: ['loss', 'absence'],
  boş: ['empty'],
};

const LEVNI_CATEGORY_MAP: Record<string, NormalizedCategory> = {
  books: 'education',
  money: 'money',
  tech: 'technology',
  places: 'buildings',
  nature: 'nature',
  food: 'food',
  health: 'health',
  music: 'music',
  sport: 'everyday_activities',
  home: 'everyday_activities',
  law: 'business',
  stage: 'communication',
  film: 'communication',
  tv: 'communication',
  symbols: 'objects',
};

const SYNONYM_EXPANSION: Record<string, string[]> = {
  book: ['reading', 'study', 'knowledge', 'education', 'chapter'],
  money: ['wealth', 'finance', 'rich', 'income', 'business', 'coin'],
  coin: ['money', 'wealth', 'finance'],
  briefcase: ['business', 'career', 'work', 'office', 'leader'],
  building: ['office', 'company', 'city', 'business', 'architecture'],
  crown: ['king', 'power', 'master', 'leader', 'authority', 'royal'],
  sword: ['war', 'battle', 'strategy', 'conflict'],
  shield: ['defense', 'protection', 'resilience', 'stoic'],
  scale: ['balance', 'justice', 'fairness', 'decision'],
  clock: ['time', 'habit', 'routine', 'deadline', 'daily'],
  calendar: ['habit', 'plan', 'schedule', 'streak', 'daily'],
  lightbulb: ['idea', 'insight', 'innovation', 'breakthrough', 'thinking'],
  chart: ['growth', 'compound', 'progress', 'business', 'data', 'graph'],
  graph: ['chart', 'growth', 'compound', 'progress'],
  rocket: ['growth', 'launch', 'startup', 'ambition', 'space'],
  mountain: ['goal', 'challenge', 'climb', 'obstacle', 'journey'],
  bicycle: ['cycling', 'progress', 'momentum', 'transport'],
  compass: ['direction', 'purpose', 'strategy', 'navigation'],
  trophy: ['victory', 'success', 'winner', 'achievement', 'goal'],
  heart: ['love', 'relationship', 'emotion', 'empathy', 'health'],
  brain: ['mind', 'thinking', 'psychology', 'learning', 'focus'],
  tree: ['growth', 'nature', 'roots', 'patience'],
  key: ['solution', 'secret', 'unlock', 'wisdom'],
  bridge: ['connection', 'transition', 'overcome'],
  chess: ['strategy', 'tactics', 'planning', 'mastery'],
  castle: ['fortress', 'citadel', 'medieval', 'palace', 'kingdom'],
  house: ['home', 'building', 'shelter'],
  laptop: ['work', 'business', 'technology', 'computer'],
};

export function mapLevniCategory(levniCat: string | undefined, name: string): NormalizedCategory {
  const lowerName = name.toLowerCase();
  if (/car|bus|train|bike|bicycle|ship|boat|plane|rocket|truck/.test(lowerName)) return 'transport';
  if (/crown|castle|sword|shield|scroll|column|pillar|statue/.test(lowerName)) return 'history';
  if (/atom|flask|microscope|telescope|dna|planet|magnet/.test(lowerName)) return 'science';
  if (/heart|ring|handshake|hug/.test(lowerName)) return 'relationships';
  if (/briefcase|chart|graph|office|tie|desk|presentation/.test(lowerName)) return 'business';
  return LEVNI_CATEGORY_MAP[(levniCat || '').toLowerCase()] || 'objects';
}

export function buildEnglishKeywords(params: {
  name: string;
  originalTags?: string[];
  variantNote?: string;
  category: NormalizedCategory;
  extra?: string[];
}): string[] {
  const words = new Set<string>();
  const addToken = (raw: string) => {
    const clean = raw
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .trim();
    for (const part of clean.split(/[\s-]+/)) {
      if (part.length >= 2 && !['the', 'and', 'with', 'for', 'from', 'view', 'side', 'front'].includes(part)) {
        words.add(part);
        const syns = SYNONYM_EXPANSION[part];
        if (syns) syns.forEach((s) => words.add(s));
      }
    }
  };

  addToken(params.name);
  addToken(params.category.replace('_', ' '));
  if (params.variantNote) addToken(params.variantNote);
  (params.extra || []).forEach(addToken);

  for (const tag of params.originalTags || []) {
    const lowerTag = tag.toLowerCase().trim();
    // Translate known Turkish Levni tags to English
    if (TURKISH_TO_ENGLISH[lowerTag]) {
      TURKISH_TO_ENGLISH[lowerTag].forEach((en) => addToken(en));
    } else if (/^[a-z0-9\s-]+$/.test(lowerTag)) {
      // Keep ASCII English tags as-is
      addToken(lowerTag);
    }
  }

  return Array.from(words).slice(0, 24);
}

/**
 * Maps Levni semantic color tokens into Book2Play's strict black-and-white
 * hand-drawn whiteboard aesthetic (#111111 ink, #FFFFFF paper, subtle #EFEFEF monochrome fill).
 */
function mapLevniTokenToBw(token: string | undefined, isStroke: boolean): string {
  if (!token || token === 'none' || token === 'transparent') return 'none';
  const t = token.toLowerCase().trim();
  if (isStroke) {
    if (t === 'paper' || t === 'white') return '#FFFFFF';
    return '#111111';
  }
  if (t === 'ink' || t === 'black') return '#111111';
  if (t === 'paper' || t === 'white') return '#FFFFFF';
  if (t.includes('tone') || t === 'coral' || t === 'mustard' || t === 'teal' || t === 'indigo') {
    return '#EFEFEF';
  }
  return '#FFFFFF';
}

export function compileLevniVariantToBwSvg(
  prop: LevniPropJson,
  variant: LevniVariantSpec,
): { svg: string; qualityStatus: QualityStatus; reason?: string } {
  const paths = variant.paths || [];
  if (paths.length === 0) {
    return { svg: '', qualityStatus: 'rejected', reason: 'Variant contains zero SVG paths' };
  }

  const svgPaths: string[] = [];
  for (const p of paths) {
    if (!p.d || typeof p.d !== 'string' || p.d.trim().length < 4) continue;
    const fill = mapLevniTokenToBw(p.fill, false);
    const hasExplicitStroke = p.stroke && p.stroke !== 'none';
    const stroke = hasExplicitStroke ? mapLevniTokenToBw(p.stroke, true) : fill === '#EFEFEF' ? '#111111' : 'none';
    // Levni uses 0..100 coordinate space with weights 4..10; normalize cleanly to 2.2..3.6 crisp ink stroke
    const rawWeight = typeof p.weight === 'number' ? p.weight : 6;
    const strokeWidth = stroke === 'none' ? 0 : Number(Math.max(1.8, Math.min(3.8, rawWeight * 0.42)).toFixed(2));
    const linecap = p.linecap || 'round';
    const linejoin = p.linejoin || 'round';

    const attrs = [
      `d="${p.d.replace(/"/g, '&quot;')}"`,
      `fill="${fill}"`,
      `stroke="${stroke}"`,
      strokeWidth > 0 ? `stroke-width="${strokeWidth}"` : '',
      strokeWidth > 0 ? `stroke-linecap="${linecap}" stroke-linejoin="${linejoin}"` : '',
    ]
      .filter(Boolean)
      .join(' ');
    svgPaths.push(`  <path ${attrs} />`);
  }

  if (svgPaths.length === 0) {
    return { svg: '', qualityStatus: 'rejected', reason: 'No valid path geometry found' };
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="256" height="256">`,
    `  <!-- Source: Levni Folio (${prop.name}) - CC BY 4.0 by Ortak Alan -->`,
    ...svgPaths,
    `</svg>`,
  ].join('\n');

  return { svg, qualityStatus: 'approved' };
}

/**
 * Normalizes an external SVG (e.g. Kitbitz / CocoMaterial / Open Peeps) to Book2Play's
 * consistent B&W ink hand-drawn style while validating quality and rejecting unsafe/raster SVGs.
 */
export function normalizeExternalSvgToBw(
  rawSvg: string,
  attributionComment: string,
): { svg: string; qualityStatus: QualityStatus; reason?: string } {
  const trimmed = rawSvg.trim();
  if (!trimmed.includes('<svg') || !trimmed.includes('</svg>')) {
    return { svg: '', qualityStatus: 'rejected', reason: 'Not a valid SVG document' };
  }
  if (/<image\b/i.test(trimmed) || /data:image\//i.test(trimmed)) {
    return { svg: '', qualityStatus: 'rejected', reason: 'Contains embedded raster image' };
  }

  let normalized = trimmed
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .trim();

  // Remove full-bleed background rects if present
  normalized = normalized.replace(
    /<rect\b[^>]*width="(?:100%|[0-9]+)"[^>]*height="(?:100%|[0-9]+)"[^>]*fill="(?:#fff|#ffffff|white)"[^>]*\/?>/gi,
    '',
  );

  // Convert non-black/non-white colored fills to subtle monochrome white/light-grey
  normalized = normalized.replace(/fill="(#[0-9a-fA-F]{3,8})"/g, (_m, hex: string) => {
    const lower = hex.toLowerCase();
    if (lower === '#000' || lower === '#000000' || lower === '#111' || lower === '#111111' || lower === '#1a1a1a' || lower === '#222' || lower === '#222222') {
      return 'fill="#111111"';
    }
    if (lower === '#fff' || lower === '#ffffff' || lower === '#fafafa' || lower === '#f5f5f5') {
      return 'fill="#FFFFFF"';
    }
    // Check luminance: dark colors -> #111111 ink, light/mid colors -> #F2F2F2 monochrome tint
    const cleanHex = lower.slice(1);
    const fullHex =
      cleanHex.length === 3
        ? cleanHex
            .split('')
            .map((c) => c + c)
            .join('')
        : cleanHex.slice(0, 6);
    if (fullHex.length === 6) {
      const r = parseInt(fullHex.slice(0, 2), 16);
      const g = parseInt(fullHex.slice(2, 4), 16);
      const b = parseInt(fullHex.slice(4, 6), 16);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      return lum < 75 ? 'fill="#111111"' : 'fill="#F2F2F2"';
    }
    return 'fill="#FFFFFF"';
  });

  // Normalize all visible strokes to crisp #111111 ink
  normalized = normalized.replace(/stroke="(?!none|transparent)[^"]+"/gi, 'stroke="#111111"');

  // Inject attribution comment after opening <svg ...>
  normalized = normalized.replace(/(<svg\b[^>]*>)/i, `$1\n  <!-- ${attributionComment} -->`);

  return { svg: normalized, qualityStatus: 'approved' };
}
