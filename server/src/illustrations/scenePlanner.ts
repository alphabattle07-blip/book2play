import { env } from '../config/env.js';
import { ChapterPlay, SceneSpec } from '../schemas/chapterPlaySchema.js';
import { AssetAccessPolicy } from '../services/assetRegistryService.js';
import { resolveVisualRequest } from './assetResolver.js';
import {
  MODULAR_CHARACTER_PROFILES,
  ModularCharacterProfile,
  resolveCharacterProfile,
} from './characterProfiles.js';
import {
  generateBespokeEditorialSketch,
  generateSceneIllustrationFromPrompt,
} from './imageGenerationService.js';
import { buildAttributionReport, VideoAttributionReport } from './licenceRegistry.js';
import {
  AnimationActionType,
  AssetSelectionRecord,
  CharacterExpression,
  CharacterPose,
  IllustrationAsset,
  NormalizedCategory,
  SceneTransitionType,
} from './types.js';

export interface SpeechSegment {
  id: string;
  speaker: string;
  role: 'narrator' | 'character';
  text: string;
  emotion: CharacterExpression;
  voiceProfile?: string;
  pauseAfterSeconds: number;
}

export interface SceneLayerSpec {
  layerId: string;
  role: 'character' | 'object' | 'environment';
  assetId: string;
  persistentAssetId?: string;
  assetName: string;
  source: IllustrationAsset['source'];
  localPath: string;
  format: 'svg' | 'png';
  // Character-specific fields (when source === 'modular_character')
  characterId?: string;
  characterDisplayName?: string;
  pose?: CharacterPose;
  expression?: CharacterExpression;
  facing?: 'left' | 'right';
  // Layout & animation instructions (normalized 0..1 coordinates on 1280x720 whiteboard)
  x: number;
  y: number;
  scale: number;
  rotationDeg: number;
  entryTransition: AnimationActionType;
  exitTransition: AnimationActionType;
  motionAction: AnimationActionType;
  enterAtSeconds: number;
  exitAtSeconds?: number;
}

export type VisualBeatLayout =
  | 'story_frame'
  | 'editorial_sketch'
  | 'pillars_temple'
  | 'split_compare'
  | 'step_flow';

export type EditorialAccentColor = 'amber' | 'blue' | 'crimson' | 'emerald';

export interface VisualBeatPlan {
  layout: VisualBeatLayout;
  accentColor: EditorialAccentColor;
  heroTerm: string;
  subtitle: string;
  badgeLabel?: string;
  pillars?: [string, string, string];
  leftCompare?: { label: string; text: string };
  rightCompare?: { label: string; text: string };
  steps?: Array<{ num: string; title: string; detail: string }>;
}

export interface PlannedScene {
  sceneNumber: number;
  sceneId: string;
  title: string;
  targetDurationSeconds: number;
  backgroundDescription: string;
  cameraDirection: 'static' | 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right';
  sceneTransition: SceneTransitionType;
  visualBeat: VisualBeatPlan;
  layers: SceneLayerSpec[];
  speechSegments: SpeechSegment[];
  selectionRecords: AssetSelectionRecord[];
}

export interface PlannedChapterStoryboard {
  bookTitle: string;
  chapterTitle: string;
  coreMessage: string;
  visualStyle: 'black-white-hand-drawn';
  characterBindings: Record<string, { characterId: string; assetId: string; profileName: string }>;
  scenes: PlannedScene[];
  attribution: VideoAttributionReport;
  metrics: {
    totalAssetRequests: number;
    fulfilledFromExistingCount: number;
    fulfilledExistingPercent: number;
    newlyGeneratedCount: number;
    reusedGeneratedCacheCount: number;
    missingAssetCount: number;
    duplicateAssetIdsInSameScene: number;
    totalRetrievalTimeMs: number;
    sourcesBreakdown: Record<string, number>;
  };
}

function normalizeExpression(raw: string | undefined): CharacterExpression {
  const lower = (raw || '').toLowerCase();
  if (lower.includes('happy') || lower.includes('joy')) return 'happy';
  if (lower.includes('sad') || lower.includes('disappoint')) return 'sad';
  if (lower.includes('confus') || lower.includes('curious') || lower.includes('puzzle')) return 'confused';
  if (lower.includes('surpris') || lower.includes('shock') || lower.includes('amaze')) return 'surprised';
  if (lower.includes('angr') || lower.includes('frustrat') || lower.includes('mad')) return 'angry';
  if (lower.includes('think') || lower.includes('thoughtful') || lower.includes('reflect')) return 'thinking';
  if (lower.includes('excit') || lower.includes('enthusias') || lower.includes('confident')) return 'excited';
  if (lower.includes('worr') || lower.includes('anxious') || lower.includes('fear')) return 'worried';
  return 'neutral';
}

function inferPoseFromScene(scene: SceneSpec, characterName: string): CharacterPose {
  const text = `${scene.title} ${scene.visualActions.join(' ')} ${scene.animationInstructions.join(' ')}`.toLowerCase();
  const hasDialogue = scene.dialogue.some(
    (d) => d.character.trim().toLowerCase() === characterName.trim().toLowerCase(),
  );
  if (/\b(run|running|sprint|chase)\b/.test(text)) return 'running';
  if (/\b(walk|walking|journey|step|path)\b/.test(text)) return 'walking';
  if (/\b(read|reading|book|study|chapter)\b/.test(text)) return 'reading';
  if (/\b(writ|sketch|jot|checklist|note|draw)\b/.test(text)) return 'writing';
  if (/\b(sit|sitting|chair|desk|relax)\b/.test(text)) return 'sitting';
  if (/\b(point|pointing|show|board|graph|chart)\b/.test(text)) return 'pointing';
  if (/\b(think|thinking|wonder|reflect|ponder|idea)\b/.test(text)) return 'thinking';
  if (/\b(work|working|laptop|office|build)\b/.test(text)) return 'working';
  return hasDialogue ? 'talking' : 'standing';
}

function normalizeCamera(raw: string): PlannedScene['cameraDirection'] {
  const l = (raw || '').toLowerCase();
  if (l.includes('zoom_in') || l.includes('zoom in') || l.includes('close-up') || l.includes('close up')) return 'zoom_in';
  if (l.includes('zoom_out') || l.includes('zoom out') || l.includes('wide shot') || l.includes('wide')) return 'zoom_out';
  if (l.includes('pan_left') || l.includes('pan left')) return 'pan_left';
  if (l.includes('pan_right') || l.includes('pan right') || l.includes('pan')) return 'pan_right';
  return 'zoom_in';
}

function inferCategoryFromText(text: string): NormalizedCategory {
  const l = text.toLowerCase();
  if (/\b(money|coin|gold|bank|wealth|rich|dollar|finance|budget)\b/.test(l)) return 'money';
  if (/\b(building|city|castle|palace|house|office|tower|bridge|temple|fortress)\b/.test(l)) return 'buildings';
  if (/\b(tree|mountain|flower|water|sun|river|forest|leaf|plant|nature|garden)\b/.test(l)) return 'nature';
  if (/\b(book|notebook|study|school|library|scroll|pen|pencil|diploma|chalkboard)\b/.test(l)) return 'education';
  if (/\b(business|chart|graph|briefcase|company|work|meeting|strategy|checklist|calendar)\b/.test(l)) return 'business';
  if (/\b(computer|laptop|phone|rocket|gear|robot|network|clock)\b/.test(l)) return 'technology';
  if (/\b(crown|king|sword|shield|war|battle|medieval|ancient|statue|column|roman)\b/.test(l)) return 'history';
  if (/\b(bicycle|bike|car|ship|boat|train|airplane|road|compass)\b/.test(l)) return 'transport';
  if (/\b(thermometer|ice|atom|telescope|microscope|flask|brain|magnet)\b/.test(l)) return 'science';
  if (/\b(heart|handshake|family|friend)\b/.test(l)) return 'relationships';
  return 'objects';
}

function extractVisualObjectRequests(scene: SceneSpec): Array<{ description: string; category: NormalizedCategory }> {
  const requests: Array<{ description: string; category: NormalizedCategory }> = [];

  // Primary visual prop/environment from backgroundDescription
  if (scene.backgroundDescription.trim()) {
    requests.push({
      description: scene.backgroundDescription,
      category: inferCategoryFromText(scene.backgroundDescription),
    });
  }

  // Secondary conceptual/story object from animationInstructions or visualActions
  const secondaryText =
    scene.animationInstructions[0] || scene.visualActions[0] || scene.title;
  if (secondaryText && secondaryText !== scene.backgroundDescription) {
    requests.push({
      description: secondaryText,
      category: inferCategoryFromText(secondaryText),
    });
  }

  return requests.slice(0, 2);
}

/**
 * Plans and composes every scene using the Unified Multi-Source Illustration Catalogue:
 * - Binds each named character to ONE locked ModularCharacterProfile for 100% identity consistency
 * - Resolves objects & environments via 6-tier priority (Levni -> Open Peeps/Modular -> Kitbitz -> CocoMaterial -> Compose -> AI Fallback)
 * - Emits structured animation layers, transitions, attribution report, and reuse metrics
 */
function extractDistinctConceptLabels(play: ChapterPlay, scene: SceneSpec): [string, string, string] {
  const stop = new Set([
    'about', 'after', 'again', 'against', 'always', 'because', 'before', 'being', 'between',
    'chapter', 'could', 'every', 'first', 'found', 'great', 'having', 'might', 'never', 'other',
    'people', 'really', 'should', 'since', 'small', 'something', 'still', 'their', 'there',
    'these', 'thing', 'things', 'think', 'those', 'though', 'through', 'under', 'where', 'which',
    'while', 'without', 'would', 'starts', 'begins', 'opens', 'shows', 'turns', 'makes',
    'based', 'hence', 'either', 'using', 'known', 'knows', 'seems', 'become', 'becomes', 'being',
  ]);
  const corpus = `${scene.title} ${scene.narration} ${play.importantLessons.join(' ')} ${play.coreMessage}`;
  const freq = new Map<string, number>();
  for (const w of corpus.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/)) {
    if (w.length >= 5 && !stop.has(w)) {
      freq.set(w, (freq.get(w) || 0) + 1);
    }
  }
  const ranked = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));

  return [
    ranked[0] || 'Insight',
    ranked[1] || 'Evidence',
    ranked[2] || 'Mastery',
  ];
}

function shortSnippet(text: string, maxChars = 68): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const sp = cut.lastIndexOf(' ');
  return `${cut.slice(0, sp > 24 ? sp : maxChars)}...`;
}

function buildVisualBeatForScene(
  play: ChapterPlay,
  scene: SceneSpec,
  sceneIndex: number,
): VisualBeatPlan {
  const layouts: VisualBeatLayout[] = [
    'editorial_sketch',
    'pillars_temple',
    'split_compare',
    'step_flow',
  ];
  const accents: EditorialAccentColor[] = ['amber', 'blue', 'crimson', 'emerald'];
  const layout = layouts[sceneIndex % layouts.length];
  const accentColor = accents[sceneIndex % accents.length];
  const [p1, p2, p3] = extractDistinctConceptLabels(play, scene);

  // Extract a crisp 1-2 word hero concept for the bold NotebookLM header card
  const titleWords = scene.title
    .replace(/[^a-zA-Z0-9%\s'-]/g, '')
    .split(/\s+/)
    .filter(
      (w) =>
        w.length > 0 &&
        !['the', 'of', 'in', 'a', 'an', 'to', 'and', 'vs', 'vs.', 'three', 'pillars', 'pillar'].includes(
          w.toLowerCase(),
        ),
    );
  const heroTerm =
    layout === 'pillars_temple'
      ? titleWords[titleWords.length - 1] || p1
      : titleWords.length >= 2
        ? titleWords.slice(-2).join(' ')
        : titleWords[0] || p1;

  if (layout === 'pillars_temple') {
    return {
      layout,
      accentColor: 'blue',
      heroTerm: heroTerm.length > 20 ? p1 : heroTerm,
      subtitle: shortSnippet(scene.title, 42),
      badgeLabel: 'Counterexample',
      pillars: [p1, p2, p3],
    };
  }

  if (layout === 'split_compare') {
    const lesson = play.importantLessons[1] || play.importantLessons[0] || scene.narration;
    return {
      layout,
      accentColor: 'crimson',
      heroTerm: scene.title,
      subtitle: shortSnippet(play.bookTitle, 38),
      badgeLabel: 'The Shift',
      leftCompare: {
        label: 'COMMON TRAP',
        text: shortSnippet(`Relying on autopilot instead of ${p1.toLowerCase()}`, 64),
      },
      rightCompare: {
        label: 'NEW STANDARD',
        text: shortSnippet(lesson, 68),
      },
    };
  }

  if (layout === 'step_flow') {
    const actions = play.practicalActions || [];
    const lessons = play.importantLessons || [];
    return {
      layout,
      accentColor: 'emerald',
      heroTerm: scene.title,
      subtitle: `${play.bookTitle} • Action Blueprint`,
      steps: [
        {
          num: '01',
          title: p1,
          detail: shortSnippet(actions[0] || lessons[0] || scene.narration, 62),
        },
        {
          num: '02',
          title: p2,
          detail: shortSnippet(actions[1] || lessons[1] || play.coreMessage, 62),
        },
        {
          num: '03',
          title: p3,
          detail: shortSnippet(actions[2] || lessons[2] || 'Repeat daily until automatic.', 62),
        },
      ],
    };
  }

  // editorial_sketch (Scene 1 opening hook)
  return {
    layout: 'editorial_sketch',
    accentColor,
    heroTerm: scene.title,
    subtitle: play.bookTitle.toUpperCase(),
    badgeLabel: play.chapterTitle,
  };
}

export interface PlanStoryboardContext {
  bookId: string;
  chapterId: string;
  configVersion?: string;
  accessPolicy?: AssetAccessPolicy;
  requestingUserId?: string | null;
}

export async function planChapterStoryboard(
  play: ChapterPlay,
  extraMissingTestQuery?: string,
  assetContext?: PlanStoryboardContext,
): Promise<PlannedChapterStoryboard> {
  // 1. Lock every named character in this chapter to a unique, consistent ModularCharacterProfile
  const usedProfileIds = new Set<string>();
  const characterProfileByName = new Map<string, ModularCharacterProfile>();
  const characterBindings: PlannedChapterStoryboard['characterBindings'] = {};

  for (const ch of play.characters) {
    const key = ch.name.trim().toLowerCase();
    let profile = resolveCharacterProfile(`${ch.name} ${ch.role} ${ch.visualDescription}`);
    if (usedProfileIds.has(profile.characterId)) {
      const alt = MODULAR_CHARACTER_PROFILES.find((p) => !usedProfileIds.has(p.characterId));
      if (alt) profile = alt;
    }
    usedProfileIds.add(profile.characterId);
    characterProfileByName.set(key, profile);
    characterBindings[ch.name] = {
      characterId: profile.characterId,
      assetId: profile.assetId,
      profileName: profile.name,
    };
  }

  const allUsedAssets: IllustrationAsset[] = [];
  const plannedScenes: PlannedScene[] = [];

  let totalAssetRequests = 0;
  let fulfilledFromExistingCount = 0;
  let newlyGeneratedCount = 0;
  let reusedGeneratedCacheCount = 0;
  let missingAssetCount = 0;
  let duplicateAssetIdsInSameScene = 0;
  let totalRetrievalTimeMs = 0;
  const sourcesBreakdown: Record<string, number> = {};

  const sceneTransitions: SceneTransitionType[] = ['fade', 'wipe_left', 'fade', 'wipe_right'];

  // Pre-generate all story-accurate scene illustrations in parallel when Gemini supplied exact `image_prompt`s!
  // Each generated image is immediately checked in Neon + persistent storage and saved independently.
  const useStoryImagePrompts = env.imageGenEnabled && env.editorialSketchMode === 'hybrid';
  const preGeneratedStoryFrames = await Promise.all(
    play.scenes.map(async (scene) => {
      if (useStoryImagePrompts && scene.imagePrompt && scene.imagePrompt.trim().length > 20) {
        return generateSceneIllustrationFromPrompt(
          scene.imagePrompt,
          inferCategoryFromText(`${scene.backgroundDescription} ${scene.visualActions.join(' ')}`),
          assetContext
            ? {
                bookId: assetContext.bookId,
                chapterId: assetContext.chapterId,
                sceneId: `scene-${String(scene.sceneNumber).padStart(3, '0')}`,
                configVersion: assetContext.configVersion,
                accessPolicy: assetContext.accessPolicy,
                requestingUserId: assetContext.requestingUserId,
              }
            : undefined,
        );
      }
      return null;
    }),
  );

  for (let sIdx = 0; sIdx < play.scenes.length; sIdx++) {
    const scene = play.scenes[sIdx];
    const layers: SceneLayerSpec[] = [];
    const selectionRecords: AssetSelectionRecord[] = [];
    const usedIdsInScene = new Set<string>();
    const visualBeat = buildVisualBeatForScene(play, scene, sIdx);

    // PRIORITY A: Exact story-accurate scene illustration from Gemini's standalone `scene.image_prompt`!
    const storyFrame = preGeneratedStoryFrames[sIdx];
    let hasBespokeHeroSketch = false;
    let hasBespokeTempleThinker = false;

    if (storyFrame) {
      totalAssetRequests += 1;
      if (storyFrame.reusedCache) {
        fulfilledFromExistingCount += 1;
        reusedGeneratedCacheCount += 1;
      } else {
        newlyGeneratedCount += 1;
      }
      usedIdsInScene.add(storyFrame.asset.id);
      allUsedAssets.push(storyFrame.asset);
      sourcesBreakdown[storyFrame.asset.source] = (sourcesBreakdown[storyFrame.asset.source] || 0) + 1;
      layers.push({
        layerId: `s${scene.sceneNumber}_story_frame`,
        role: 'environment',
        assetId: storyFrame.asset.id,
        persistentAssetId: storyFrame.persistentAssetId,
        assetName: scene.title,
        source: storyFrame.asset.source,
        localPath: storyFrame.asset.localPath,
        format: storyFrame.asset.format,
        x: 0.5,
        y: 0.46,
        scale: 1.0,
        rotationDeg: 0,
        entryTransition: 'draw_on',
        exitTransition: 'fade_out',
        motionAction: 'zoom_in',
        enterAtSeconds: 0.15,
      });
      // Switch this scene to full-frame story_frame so the exact story visual takes center stage!
      visualBeat.layout = 'story_frame';
      visualBeat.heroTerm = scene.title;
      hasBespokeHeroSketch = true;
      hasBespokeTempleThinker = true;
    }

    // A0. Fallback hybrid editorial sketches when no per-scene image_prompt was present (e.g. offline mode)
    const useHybridBespoke = !storyFrame && env.imageGenEnabled && env.editorialSketchMode === 'hybrid';

    if (useHybridBespoke && (visualBeat.layout === 'editorial_sketch' || visualBeat.layout === 'split_compare')) {
      const sketchPrompt =
        visualBeat.layout === 'editorial_sketch'
          ? `${scene.backgroundDescription}, editorial visual metaphor for "${scene.title}" in the book "${play.bookTitle}"`
          : `${scene.backgroundDescription}, illustrating "${scene.title}" from "${play.bookTitle}"`;
      const bespoke = await generateBespokeEditorialSketch(
        sketchPrompt,
        inferCategoryFromText(scene.backgroundDescription),
        assetContext
          ? {
              bookId: assetContext.bookId,
              chapterId: assetContext.chapterId,
              sceneId: `scene-${String(scene.sceneNumber).padStart(3, '0')}`,
              configVersion: assetContext.configVersion,
            }
          : undefined,
      );
      if (bespoke) {
        totalAssetRequests += 1;
        if (bespoke.reusedCache) {
          fulfilledFromExistingCount += 1;
          reusedGeneratedCacheCount += 1;
        } else {
          newlyGeneratedCount += 1;
        }
        usedIdsInScene.add(bespoke.asset.id);
        allUsedAssets.push(bespoke.asset);
        sourcesBreakdown[bespoke.asset.source] = (sourcesBreakdown[bespoke.asset.source] || 0) + 1;
        layers.push({
          layerId: `s${scene.sceneNumber}_editorial_hero`,
          role: 'environment',
          assetId: bespoke.asset.id,
          persistentAssetId: bespoke.persistentAssetId,
          assetName: bespoke.asset.name,
          source: bespoke.asset.source,
          localPath: bespoke.asset.localPath,
          format: bespoke.asset.format,
          x: 0.5,
          y: 0.44,
          scale: 1.0,
          rotationDeg: 0,
          entryTransition: 'draw_on',
          exitTransition: 'fade_out',
          motionAction: 'zoom_in',
          enterAtSeconds: 0.2,
        });
        hasBespokeHeroSketch = true;
      }
    } else if (useHybridBespoke && visualBeat.layout === 'pillars_temple') {
      const charDesc = play.characters[0]?.visualDescription || 'thoughtful reader pondering an important idea';
      const bespokeThinker = await generateBespokeEditorialSketch(
        `expressive upper-body editorial ink sketch of ${charDesc}, scratching head thoughtfully while reflecting on ${visualBeat.heroTerm}`,
        'people',
        assetContext
          ? {
              bookId: assetContext.bookId,
              chapterId: assetContext.chapterId,
              sceneId: `scene-${String(scene.sceneNumber).padStart(3, '0')}`,
              configVersion: assetContext.configVersion,
            }
          : undefined,
      );
      if (bespokeThinker) {
        totalAssetRequests += 1;
        if (bespokeThinker.reusedCache) {
          fulfilledFromExistingCount += 1;
          reusedGeneratedCacheCount += 1;
        } else {
          newlyGeneratedCount += 1;
        }
        usedIdsInScene.add(bespokeThinker.asset.id);
        allUsedAssets.push(bespokeThinker.asset);
        sourcesBreakdown[bespokeThinker.asset.source] =
          (sourcesBreakdown[bespokeThinker.asset.source] || 0) + 1;
        layers.push({
          layerId: `s${scene.sceneNumber}_temple_thinker`,
          role: 'character',
          assetId: bespokeThinker.asset.id,
          persistentAssetId: bespokeThinker.persistentAssetId,
          assetName: play.characters[0]?.name || 'Thinker',
          source: bespokeThinker.asset.source,
          localPath: bespokeThinker.asset.localPath,
          format: bespokeThinker.asset.format,
          characterDisplayName: play.characters[0]?.name || 'Thinker',
          x: 0.5,
          y: 0.72,
          scale: 1.0,
          rotationDeg: 0,
          entryTransition: 'fade_in',
          exitTransition: 'fade_out',
          motionAction: 'character_movement',
          enterAtSeconds: 0.4,
        });
        hasBespokeTempleThinker = true;
      }
    }

    // A. Resolve objects & environments from unified catalogue (always runs for Scene 4 & secondary/fallback props)
    const objectRequests = extractVisualObjectRequests(scene);
    // Optional explicit missing-asset test hook for prototype measurement
    if (extraMissingTestQuery && sIdx === play.scenes.length - 1) {
      objectRequests.push({
        description: extraMissingTestQuery,
        category: 'science',
      });
    }

    const objectSlots = [
      { x: 0.44, y: 0.39, scale: 0.9, entry: 'draw_on' as AnimationActionType, motion: 'zoom_in' as AnimationActionType },
      { x: 0.62, y: 0.37, scale: 0.72, entry: 'slide_in' as AnimationActionType, motion: 'object_movement' as AnimationActionType },
    ];

    let placedObjects = hasBespokeHeroSketch ? 1 : 0;
    for (let reqIdx = 0; reqIdx < objectRequests.length; reqIdx++) {
      const req = objectRequests[reqIdx];
      totalAssetRequests += 1;

      const resolved = await resolveVisualRequest({
        description: req.description,
        category: req.category,
        role: 'object',
        excludeAssetIds: Array.from(usedIdsInScene),
      });

      selectionRecords.push(resolved.record);
      totalRetrievalTimeMs += resolved.record.retrievalTimeMs;

      if (resolved.assets.length === 0) {
        missingAssetCount += 1;
        continue;
      }

      if (resolved.record.imageGenerationRequired) {
        newlyGeneratedCount += 1;
      } else {
        fulfilledFromExistingCount += 1;
      }
      if (resolved.record.reusedCachedGeneration) {
        reusedGeneratedCacheCount += 1;
      }

      for (const asset of resolved.assets) {
        if (usedIdsInScene.has(asset.id)) {
          duplicateAssetIdsInSameScene += 1;
          continue;
        }
        usedIdsInScene.add(asset.id);
        allUsedAssets.push(asset);
        sourcesBreakdown[asset.source] = (sourcesBreakdown[asset.source] || 0) + 1;

        if (placedObjects < objectSlots.length) {
          const slot = objectSlots[placedObjects];
          layers.push({
            layerId: `s${scene.sceneNumber}_obj_${placedObjects + 1}`,
            role: placedObjects === 0 ? 'environment' : 'object',
            assetId: asset.id,
            assetName: asset.name,
            source: asset.source,
            localPath: asset.localPath,
            format: asset.format,
            x: slot.x,
            y: slot.y,
            scale: slot.scale,
            rotationDeg: 0,
            entryTransition: slot.entry,
            exitTransition: 'fade_out',
            motionAction: slot.motion,
            enterAtSeconds: placedObjects === 0 ? 0.3 : 1.4,
          });
          placedObjects += 1;
        }
      }
    }

    // B. Place consistent characters present in this scene (skip if bespoke editorial thinker already placed for temple)
    const presentChars = hasBespokeTempleThinker
      ? []
      : scene.charactersPresent.length > 0
        ? scene.charactersPresent.slice(0, 2)
        : [play.characters[0]?.name || 'David'];

    const charSlots =
      presentChars.length === 1
        ? [{ x: 0.22, y: 0.49, facing: 'right' as const }]
        : [
            { x: 0.17, y: 0.49, facing: 'right' as const },
            { x: 0.83, y: 0.49, facing: 'left' as const },
          ];

    for (let cIdx = 0; cIdx < presentChars.length; cIdx++) {
      const charName = presentChars[cIdx];
      const key = charName.trim().toLowerCase();
      let profile = characterProfileByName.get(key);
      if (!profile) {
        profile = resolveCharacterProfile(charName);
        characterProfileByName.set(key, profile);
        characterBindings[charName] = {
          characterId: profile.characterId,
          assetId: profile.assetId,
          profileName: profile.name,
        };
      }

      const dialogueForChar = scene.dialogue.find(
        (d) => d.character.trim().toLowerCase() === key,
      );
      const pose = inferPoseFromScene(scene, charName);
      const expression = normalizeExpression(dialogueForChar?.emotion);

      totalAssetRequests += 1;
      const resolved = await resolveVisualRequest({
        description: `${profile.name} ${pose} ${expression}`,
        category: 'people',
        role: 'character',
        characterName: profile.name,
        pose,
        expression,
      });

      selectionRecords.push(resolved.record);
      totalRetrievalTimeMs += resolved.record.retrievalTimeMs;
      if (resolved.assets.length > 0) {
        fulfilledFromExistingCount += 1;
        const charAsset = resolved.assets[0];
        allUsedAssets.push(charAsset);
        sourcesBreakdown[charAsset.source] = (sourcesBreakdown[charAsset.source] || 0) + 1;

        const slot = charSlots[cIdx];
        layers.push({
          layerId: `s${scene.sceneNumber}_char_${cIdx + 1}`,
          role: 'character',
          assetId: charAsset.id,
          assetName: charName,
          source: charAsset.source,
          localPath: charAsset.localPath,
          format: charAsset.format,
          characterId: profile.characterId,
          characterDisplayName: charName,
          pose,
          expression,
          facing: slot.facing,
          x: slot.x,
          y: slot.y,
          scale: 0.78,
          rotationDeg: 0,
          entryTransition: cIdx === 0 ? 'slide_in' : 'fade_in',
          exitTransition: 'fade_out',
          motionAction: 'character_movement',
          enterAtSeconds: cIdx === 0 ? 0.15 : 0.7,
        });
      }
    }

    // C. Build ordered speech segments (single cohesive storyteller voice by default, or multi-voice if configured)
    const speechSegments: SpeechSegment[] = [];
    if (env.ttsVoiceMode === 'single') {
      const parts: string[] = [];
      if (scene.narration.trim().length > 0) {
        parts.push(scene.narration.trim());
      }
      scene.dialogue.forEach((entry) => {
        const line = entry.line.trim();
        if (line.length > 0) parts.push(line);
      });
      parts.forEach((text, idx) => {
        speechSegments.push({
          id: `s${scene.sceneNumber}_story_${idx + 1}`,
          speaker: 'Narrator',
          role: 'narrator',
          text,
          emotion: 'neutral',
          voiceProfile: 'male_warm',
          pauseAfterSeconds: idx === parts.length - 1 ? 0.35 : 0.25,
        });
      });
    } else {
      if (scene.narration.trim().length > 0) {
        speechSegments.push({
          id: `s${scene.sceneNumber}_narrator`,
          speaker: 'Narrator',
          role: 'narrator',
          text: scene.narration.trim(),
          emotion: 'neutral',
          voiceProfile: 'male_warm',
          pauseAfterSeconds: 0.45,
        });
      }

      scene.dialogue.forEach((entry, idx) => {
        const charKey = entry.character.trim().toLowerCase();
        const prof = characterProfileByName.get(charKey);
        speechSegments.push({
          id: `s${scene.sceneNumber}_dlg_${idx + 1}`,
          speaker: entry.character.trim(),
          role: 'character',
          text: entry.line.trim(),
          emotion: normalizeExpression(entry.emotion),
          voiceProfile: prof?.voiceProfile || 'female_bright',
          pauseAfterSeconds: entry.pauseAfterSeconds ?? 0.4,
        });
      });
    }

    plannedScenes.push({
      sceneNumber: scene.sceneNumber,
      sceneId: `scene-${String(scene.sceneNumber).padStart(3, '0')}`,
      title: scene.title,
      targetDurationSeconds: scene.durationSeconds,
      backgroundDescription: scene.backgroundDescription,
      cameraDirection: normalizeCamera(scene.cameraDirection),
      sceneTransition: sceneTransitions[sIdx % sceneTransitions.length],
      visualBeat,
      layers,
      speechSegments,
      selectionRecords,
    });
  }

  const attribution = buildAttributionReport(allUsedAssets);
  const fulfilledExistingPercent =
    totalAssetRequests > 0
      ? Number(((fulfilledFromExistingCount / totalAssetRequests) * 100).toFixed(1))
      : 100;

  return {
    bookTitle: play.bookTitle,
    chapterTitle: play.chapterTitle,
    coreMessage: play.coreMessage,
    visualStyle: 'black-white-hand-drawn',
    characterBindings,
    scenes: plannedScenes,
    attribution,
    metrics: {
      totalAssetRequests,
      fulfilledFromExistingCount,
      fulfilledExistingPercent,
      newlyGeneratedCount,
      reusedGeneratedCacheCount,
      missingAssetCount,
      duplicateAssetIdsInSameScene,
      totalRetrievalTimeMs,
      sourcesBreakdown,
    },
  };
}
