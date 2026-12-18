export type AssetSource =
  | 'levni'
  | 'open_peeps'
  | 'kitbitz'
  | 'cocomaterial'
  | 'modular_character'
  | 'ai_generated';

export type NormalizedCategory =
  | 'people'
  | 'emotions'
  | 'education'
  | 'business'
  | 'money'
  | 'technology'
  | 'nature'
  | 'buildings'
  | 'objects'
  | 'relationships'
  | 'everyday_activities'
  | 'food'
  | 'health'
  | 'music'
  | 'transport'
  | 'science'
  | 'history'
  | 'communication';

export type QualityStatus = 'approved' | 'needs_review' | 'rejected';

export type CharacterExpression =
  | 'happy'
  | 'sad'
  | 'confused'
  | 'surprised'
  | 'angry'
  | 'thinking'
  | 'excited'
  | 'worried'
  | 'neutral';

export type CharacterPose =
  | 'standing'
  | 'sitting'
  | 'walking'
  | 'running'
  | 'reading'
  | 'writing'
  | 'pointing'
  | 'talking'
  | 'thinking'
  | 'working';

export type AnimationActionType =
  | 'fade_in'
  | 'fade_out'
  | 'slide_in'
  | 'slide_out'
  | 'draw_on'
  | 'zoom_in'
  | 'zoom_out'
  | 'move_left'
  | 'move_right'
  | 'rotate'
  | 'character_movement'
  | 'object_movement';

export type SceneTransitionType = 'none' | 'fade' | 'wipe_left' | 'wipe_right';

export interface IllustrationAsset {
  id: string;
  originalId?: string;
  name: string;
  source: AssetSource;
  category: NormalizedCategory;
  subcategory: string;
  description: string;
  keywords: string[];
  originalTags: string[];
  language: string;
  visualStyle: 'black-white-hand-drawn';
  qualityStatus: QualityStatus;
  format: 'svg' | 'png';
  localPath: string; // Relative to server/assets/
  license: string;
  attribution: string;
  commercialUseAllowed: boolean;
  characterId?: string;
  availablePoses?: CharacterPose[];
  availableExpressions?: CharacterExpression[];
  variantId?: string;
}

export interface UnifiedCatalogueFile {
  version: string;
  generatedAt: string;
  totals: {
    approved: number;
    needsReview: number;
    rejected: number;
    bySource: Record<string, number>;
    byCategory: Record<string, number>;
  };
  assets: IllustrationAsset[];
}

export interface AssetRequest {
  category?: NormalizedCategory;
  description: string;
  role?: 'character' | 'object' | 'environment';
  characterName?: string;
  pose?: CharacterPose;
  expression?: CharacterExpression;
  excludeAssetIds?: string[];
}

export interface AssetSelectionRecord {
  requestedDescription: string;
  requestedCategory?: string;
  candidateAssetIds: string[];
  selectedAssetIds: string[];
  selectedSource: AssetSource | 'composed' | 'missing';
  selectionReason: string;
  compositionRequired: boolean;
  imageGenerationRequired: boolean;
  imageGenerationReason?: string;
  reusedCachedGeneration?: boolean;
  retrievalTimeMs: number;
}
