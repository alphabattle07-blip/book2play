import { ChapterPlay, SceneSpec } from '../schemas/chapterPlaySchema.js';

export type SupportedCameraMotion = 'static' | 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right';

export interface AdapterLimitation {
  sceneNumber: number;
  field: string;
  originalValue: string;
  fallbackApplied: string;
  reason: string;
}

export interface SpeechSegment {
  id: string;
  speaker: string;
  role: 'narrator' | 'character';
  text: string;
  emotion: string;
  voiceProfile?: string;
  pauseAfterSeconds: number;
}

export interface AdaptedScene {
  sceneNumber: number;
  title: string;
  targetDurationSeconds: number;
  backgroundDescription: string;
  propKeywords: string[];
  charactersPresent: string[];
  visualActions: string[];
  cameraMotion: SupportedCameraMotion;
  animationInstructions: string[];
  speechSegments: SpeechSegment[];
}

export interface KinoDrawBundle {
  bookTitle: string;
  chapterTitle: string;
  coreMessage: string;
  styleProfile: 'bw_hand_drawn_2d';
  scriptMarkdown: string;
  characters: ChapterPlay['characters'];
  scenes: AdaptedScene[];
  targetTotalDurationSeconds: number;
  limitations: AdapterLimitation[];
}

const UNSUPPORTED_STYLE_PATTERNS: Array<{ regex: RegExp; reason: string; fallback: string }> = [
  {
    regex: /\b(3d|cgi|unreal|blender|photorealistic|ray[- ]?trac)/i,
    reason: 'KinoDraw and Book2Play target black-and-white 2D hand-drawn style only (no 3D/CGI).',
    fallback: 'Converted to simplified 2D black-ink hand-drawn whiteboard outline.',
  },
  {
    regex: /\b(explosion|fireworks|particle storm|lens flare|neon glow|cinematic lighting)/i,
    reason: 'Complex VFX and lighting effects are unsupported in minimal B&W hand-drawn animation.',
    fallback: 'Replaced with clean hand-drawn motion lines and simple doodle bursts.',
  },
  {
    regex: /\b(crowd of|hundreds of|intricate cityscape|detailed forest)/i,
    reason: 'Dense backgrounds violate the clean white minimal-prop aesthetic.',
    fallback: 'Simplified to 1–2 iconic hand-drawn silhouette props on a clean white canvas.',
  },
];

function normalizeCameraMotion(
  rawDirection: string,
  sceneNumber: number,
  limitations: AdapterLimitation[],
): SupportedCameraMotion {
  const lower = rawDirection.toLowerCase();
  if (lower.includes('zoom_in') || lower.includes('zoom in') || lower.includes('push in')) {
    return 'zoom_in';
  }
  if (lower.includes('zoom_out') || lower.includes('zoom out') || lower.includes('pull back')) {
    return 'zoom_out';
  }
  if (lower.includes('pan_left') || lower.includes('pan left')) {
    return 'pan_left';
  }
  if (lower.includes('pan_right') || lower.includes('pan right')) {
    return 'pan_right';
  }
  if (lower.includes('static') || lower.includes('hold') || lower.includes('fixed') || lower.includes('wide')) {
    return 'static';
  }

  limitations.push({
    sceneNumber,
    field: 'cameraDirection',
    originalValue: rawDirection,
    fallbackApplied: 'static',
    reason: 'Unsupported complex camera move for 2D whiteboard renderer; defaulted to static frame.',
  });
  return 'static';
}

function sanitizeInstruction(
  text: string,
  sceneNumber: number,
  field: string,
  limitations: AdapterLimitation[],
): string {
  for (const rule of UNSUPPORTED_STYLE_PATTERNS) {
    if (rule.regex.test(text)) {
      limitations.push({
        sceneNumber,
        field,
        originalValue: text,
        fallbackApplied: rule.fallback,
        reason: rule.reason,
      });
      return `${text.replace(rule.regex, 'simple 2D ink sketch')} (${rule.fallback})`;
    }
  }
  return text;
}

function extractPropKeywords(scene: SceneSpec): string[] {
  const combined = [
    scene.title,
    scene.backgroundDescription,
    ...scene.visualActions,
    ...scene.animationInstructions,
  ]
    .join(' ')
    .toLowerCase();

  const knownProps = [
    'bicycle',
    'bike',
    'mountain',
    'calendar',
    'graph',
    'chart',
    'curve',
    'ice',
    'thermometer',
    'trophy',
    'checklist',
    'gear',
    'notebook',
    'book',
    'lightbulb',
    'clock',
    'star',
    'arrow',
  ];

  const found = knownProps.filter((kw) => combined.includes(kw));
  return found.length > 0 ? Array.from(new Set(found)) : ['notebook', 'lightbulb'];
}

/**
 * Dedicated JSON-to-KinoDraw Adapter.
 * Converts validated AI ChapterPlay JSON into:
 * 1) A KinoDraw-compatible Markdown script (`script.md` for `kinodraw make`)
 * 2) A structured, duration-preserving render manifest for our animation & TTS workers
 * 3) Explicit fallback/limitation reports for any unsupported directives
 */
export function adaptChapterPlayToKinoDraw(play: ChapterPlay): KinoDrawBundle {
  const limitations: AdapterLimitation[] = [];
  const characterLookup = new Map(
    play.characters.map((c) => [c.name.trim().toLowerCase(), c]),
  );

  const scenes: AdaptedScene[] = play.scenes.map((scene) => {
    const cameraMotion = normalizeCameraMotion(
      scene.cameraDirection,
      scene.sceneNumber,
      limitations,
    );

    const backgroundDescription = sanitizeInstruction(
      scene.backgroundDescription,
      scene.sceneNumber,
      'backgroundDescription',
      limitations,
    );

    const visualActions = scene.visualActions.map((act) =>
      sanitizeInstruction(act, scene.sceneNumber, 'visualActions', limitations),
    );

    const animationInstructions = scene.animationInstructions.map((inst) =>
      sanitizeInstruction(inst, scene.sceneNumber, 'animationInstructions', limitations),
    );

    const speechSegments: SpeechSegment[] = [];
    if (scene.narration && scene.narration.trim().length > 0) {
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
      const charInfo = characterLookup.get(entry.character.trim().toLowerCase());
      speechSegments.push({
        id: `s${scene.sceneNumber}_dlg_${idx + 1}`,
        speaker: entry.character.trim(),
        role: 'character',
        text: entry.line.trim(),
        emotion: entry.emotion || 'neutral',
        voiceProfile: charInfo?.voiceProfile,
        pauseAfterSeconds: entry.pauseAfterSeconds ?? 0.4,
      });
    });

    if (scene.dialogue.length > 0) {
      limitations.push({
        sceneNumber: scene.sceneNumber,
        field: 'dialogue',
        originalValue: `${scene.dialogue.length} character dialogue lines`,
        fallbackApplied:
          'Preserved character speaker cues in KinoDraw Markdown and routed multi-voice dialogue to dedicated TTS pipeline.',
        reason:
          'Native KinoDraw uses a single narrator voice; separate TTS tracks preserve distinct character voices.',
      });
    }

    return {
      sceneNumber: scene.sceneNumber,
      title: scene.title,
      targetDurationSeconds: scene.durationSeconds,
      backgroundDescription,
      propKeywords: extractPropKeywords(scene),
      charactersPresent: scene.charactersPresent,
      visualActions,
      cameraMotion,
      animationInstructions,
      speechSegments,
    };
  });

  // Build clean KinoDraw-compatible Markdown script (headings -> sections/boards)
  const mdLines: string[] = [
    `# ${play.bookTitle}: ${play.chapterTitle}`,
    '',
    `> Core Message: ${play.coreMessage}`,
    '',
  ];

  for (const scene of scenes) {
    mdLines.push(`## Scene ${scene.sceneNumber}: ${scene.title}`);
    mdLines.push('');
    mdLines.push(`<!-- Duration: ${scene.targetDurationSeconds}s | Camera: ${scene.cameraMotion} -->`);
    mdLines.push(`<!-- Visuals: ${scene.backgroundDescription}; ${scene.visualActions.join('; ')} -->`);
    mdLines.push('');
    for (const seg of scene.speechSegments) {
      if (seg.role === 'narrator') {
        mdLines.push(seg.text);
      } else {
        mdLines.push(`**${seg.speaker}:** "${seg.text}"`);
      }
      mdLines.push('');
    }
  }

  const targetTotalDurationSeconds = scenes.reduce(
    (sum, s) => sum + s.targetDurationSeconds,
    0,
  );

  return {
    bookTitle: play.bookTitle,
    chapterTitle: play.chapterTitle,
    coreMessage: play.coreMessage,
    styleProfile: 'bw_hand_drawn_2d',
    scriptMarkdown: mdLines.join('\n').trim() + '\n',
    characters: play.characters,
    scenes,
    targetTotalDurationSeconds,
    limitations,
  };
}
