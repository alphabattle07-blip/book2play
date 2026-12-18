import { ChapterPlay, SceneSpec } from '../schemas/chapterPlaySchema.js';
import { resolveVisualRequest } from './assetResolver.js';
import {
  MODULAR_CHARACTER_PROFILES,
  ModularCharacterProfile,
  resolveCharacterProfile,
} from './characterProfiles.js';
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

export interface PlannedScene {
  sceneNumber: number;
  sceneId: string;
  title: string;
  targetDurationSeconds: number;
  backgroundDescription: string;
  cameraDirection: 'static' | 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right';
  sceneTransition: SceneTransitionType;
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
  if (l.includes('zoom_in') || l.includes('zoom in')) return 'zoom_in';
  if (l.includes('zoom_out') || l.includes('zoom out')) return 'zoom_out';
  if (l.includes('pan_left') || l.includes('pan left')) return 'pan_left';
  if (l.includes('pan_right') || l.includes('pan right')) return 'pan_right';
  return 'static';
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
export async function planChapterStoryboard(
  play: ChapterPlay,
  extraMissingTestQuery?: string,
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

  for (let sIdx = 0; sIdx < play.scenes.length; sIdx++) {
    const scene = play.scenes[sIdx];
    const layers: SceneLayerSpec[] = [];
    const selectionRecords: AssetSelectionRecord[] = [];
    const usedIdsInScene = new Set<string>();

    // A. Resolve objects & environments first (center/background layer)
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

    let placedObjects = 0;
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

    // B. Place consistent characters present in this scene
    const presentChars =
      scene.charactersPresent.length > 0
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

    // C. Build ordered speech segments (narrator + distinct character voices)
    const speechSegments: SpeechSegment[] = [];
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

    plannedScenes.push({
      sceneNumber: scene.sceneNumber,
      sceneId: `scene-${String(scene.sceneNumber).padStart(3, '0')}`,
      title: scene.title,
      targetDurationSeconds: scene.durationSeconds,
      backgroundDescription: scene.backgroundDescription,
      cameraDirection: normalizeCamera(scene.cameraDirection),
      sceneTransition: sceneTransitions[sIdx % sceneTransitions.length],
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
