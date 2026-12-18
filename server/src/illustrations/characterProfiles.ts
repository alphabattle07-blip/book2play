import { CharacterExpression, CharacterPose } from './types.js';

export interface ModularCharacterProfile {
  characterId: string;
  assetId: string;
  name: string;
  aliases: string[];
  role: string;
  genderHint: 'female' | 'male' | 'neutral';
  faceShape: 'round' | 'oval' | 'square';
  hairstyle: 'shoulder_bob' | 'spiky_short' | 'slick_parted' | 'curly_crown' | 'bun' | 'sage_bald_sides';
  facialHair: 'none' | 'neat_beard' | 'philosopher_beard' | 'mustache';
  accessories: Array<'round_glasses' | 'square_glasses' | 'tie' | 'collar' | 'toga_drape' | 'headband'>;
  clothing: 'blazer' | 'sweater' | 'shirt_sleeves' | 'tunic' | 'hoodie';
  voiceProfile: 'male_warm' | 'female_bright' | 'male_energetic' | 'female_calm';
  description: string;
  keywords: string[];
  availablePoses: CharacterPose[];
  availableExpressions: CharacterExpression[];
}

export const ALL_EXPRESSIONS: CharacterExpression[] = [
  'happy',
  'sad',
  'confused',
  'surprised',
  'angry',
  'thinking',
  'excited',
  'worried',
  'neutral',
];

export const ALL_POSES: CharacterPose[] = [
  'standing',
  'sitting',
  'walking',
  'running',
  'reading',
  'writing',
  'pointing',
  'talking',
  'thinking',
  'working',
];

export const MODULAR_CHARACTER_PROFILES: ModularCharacterProfile[] = [
  {
    characterId: 'char_david',
    assetId: 'MC-DAVID',
    name: 'David',
    aliases: ['david', 'young businessman', 'entrepreneur', 'founder', 'man', 'employee', 'student'],
    role: 'Ambitious young professional & learner',
    genderHint: 'male',
    faceShape: 'oval',
    hairstyle: 'slick_parted',
    facialHair: 'none',
    accessories: ['tie', 'collar'],
    clothing: 'blazer',
    voiceProfile: 'male_warm',
    description:
      'Consistent B&W hand-drawn young businessman with parted hair, collared shirt, and tie.',
    keywords: ['david', 'man', 'businessman', 'entrepreneur', 'founder', 'worker', 'person', 'people', 'human', 'professional'],
    availablePoses: ALL_POSES,
    availableExpressions: ALL_EXPRESSIONS,
  },
  {
    characterId: 'char_maya',
    assetId: 'MC-MAYA',
    name: 'Maya',
    aliases: ['maya', 'young woman', 'learner', 'reader', 'woman', 'student', 'analyst'],
    role: 'Curious learner exploring book lessons',
    genderHint: 'female',
    faceShape: 'round',
    hairstyle: 'shoulder_bob',
    facialHair: 'none',
    accessories: ['round_glasses'],
    clothing: 'sweater',
    voiceProfile: 'female_bright',
    description:
      'Consistent B&W hand-drawn young woman with shoulder-length hair, round glasses, and minimalist sweater.',
    keywords: ['maya', 'woman', 'learner', 'student', 'reader', 'girl', 'person', 'people', 'human', 'curious'],
    availablePoses: ALL_POSES,
    availableExpressions: ALL_EXPRESSIONS,
  },
  {
    characterId: 'char_coach_leo',
    assetId: 'MC-COACH-LEO',
    name: 'Coach Leo',
    aliases: ['coach leo', 'leo', 'mentor', 'teacher', 'coach', 'guide', 'manager', 'leader'],
    role: 'Practical mentor and coach',
    genderHint: 'male',
    faceShape: 'square',
    hairstyle: 'spiky_short',
    facialHair: 'neat_beard',
    accessories: ['collar'],
    clothing: 'shirt_sleeves',
    voiceProfile: 'male_energetic',
    description:
      'Consistent B&W hand-drawn mentor with short spiky hair, neat beard outline, and rolled shirt sleeves.',
    keywords: ['leo', 'coach', 'mentor', 'teacher', 'leader', 'boss', 'manager', 'man', 'person', 'people'],
    availablePoses: ALL_POSES,
    availableExpressions: ALL_EXPRESSIONS,
  },
  {
    characterId: 'char_philosopher',
    assetId: 'MC-PHILOSOPHER',
    name: 'Marcus',
    aliases: ['marcus', 'socrates', 'plato', 'seneca', 'sun tzu', 'philosopher', 'sage', 'elder', 'master', 'king'],
    role: 'Classical sage, philosopher, or strategist',
    genderHint: 'male',
    faceShape: 'oval',
    hairstyle: 'sage_bald_sides',
    facialHair: 'philosopher_beard',
    accessories: ['toga_drape'],
    clothing: 'tunic',
    voiceProfile: 'male_warm',
    description:
      'Consistent B&W hand-drawn classical philosopher/strategist with full beard and draped tunic.',
    keywords: ['philosopher', 'sage', 'marcus', 'socrates', 'plato', 'sun tzu', 'king', 'master', 'ancient', 'wise', 'elder', 'people'],
    availablePoses: ALL_POSES,
    availableExpressions: ALL_EXPRESSIONS,
  },
  {
    characterId: 'char_claire',
    assetId: 'MC-CLAIRE',
    name: 'Claire',
    aliases: ['claire', 'executive', 'businesswoman', 'advisor', 'scientist', 'doctor'],
    role: 'Analytical strategist & professional',
    genderHint: 'female',
    faceShape: 'oval',
    hairstyle: 'bun',
    facialHair: 'none',
    accessories: ['square_glasses', 'collar'],
    clothing: 'blazer',
    voiceProfile: 'female_calm',
    description:
      'Consistent B&W hand-drawn businesswoman/scientist with hair in a neat bun, square glasses, and blazer.',
    keywords: ['claire', 'businesswoman', 'executive', 'scientist', 'advisor', 'woman', 'leader', 'professional', 'people'],
    availablePoses: ALL_POSES,
    availableExpressions: ALL_EXPRESSIONS,
  },
  {
    characterId: 'char_sam',
    assetId: 'MC-SAM',
    name: 'Sam',
    aliases: ['sam', 'creator', 'designer', 'developer', 'writer', 'friend', 'colleague'],
    role: 'Everyday creative & friend',
    genderHint: 'neutral',
    faceShape: 'round',
    hairstyle: 'curly_crown',
    facialHair: 'none',
    accessories: [],
    clothing: 'hoodie',
    voiceProfile: 'male_energetic',
    description:
      'Consistent B&W hand-drawn creative learner with curly hair and minimalist hoodie.',
    keywords: ['sam', 'friend', 'creator', 'writer', 'developer', 'student', 'young', 'person', 'people', 'casual'],
    availablePoses: ALL_POSES,
    availableExpressions: ALL_EXPRESSIONS,
  },
];

export function resolveCharacterProfile(queryNameOrDesc: string): ModularCharacterProfile {
  const q = queryNameOrDesc.toLowerCase();
  // 1. Exact characterId or name match
  for (const prof of MODULAR_CHARACTER_PROFILES) {
    if (prof.characterId === q || prof.name.toLowerCase() === q) {
      return prof;
    }
  }
  // 2. Alias / keyword score
  let best = MODULAR_CHARACTER_PROFILES[0];
  let bestScore = -1;
  for (const prof of MODULAR_CHARACTER_PROFILES) {
    let score = 0;
    for (const alias of prof.aliases) {
      if (q.includes(alias)) score += 3;
    }
    for (const kw of prof.keywords) {
      if (q.includes(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = prof;
    }
  }
  return best;
}
