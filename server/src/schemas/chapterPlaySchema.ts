import { z } from 'zod';

export const CharacterSchema = z.object({
  name: z.string().min(1, 'Character name is required'),
  role: z.string().min(1, 'Character role is required'),
  visualDescription: z.string().min(1, 'Character visualDescription is required'),
  personality: z.string().min(1, 'Character personality is required'),
  voiceProfile: z
    .enum(['male_warm', 'female_bright', 'male_energetic', 'female_calm'])
    .optional(),
});

export const DialogueLineSchema = z.object({
  character: z.string().min(1, 'Dialogue character is required'),
  line: z.string().min(1, 'Dialogue line cannot be empty'),
  emotion: z.string().optional().default('neutral'),
  pauseAfterSeconds: z.number().min(0.1).max(3).optional().default(0.35),
});

export const SceneSchema = z.object({
  sceneNumber: z.number().int().min(1),
  title: z.string().min(1),
  durationSeconds: z.number().min(5).max(45),
  backgroundDescription: z.string().min(1),
  charactersPresent: z.array(z.string()).default([]),
  visualActions: z.array(z.string().min(1)).min(1, 'Each scene needs at least one visual action'),
  cameraDirection: z.string().min(1),
  narration: z.string().default(''),
  dialogue: z.array(DialogueLineSchema).default([]),
  imagePrompt: z.string().optional(),
  animationInstructions: z.array(z.string().min(1)).min(1),
});

export const SevenDayItemSchema = z.object({
  day: z.number().int().min(1).max(7),
  title: z.string().min(1),
  task: z.string().min(1),
});

export const ChapterPlaySchema = z.object({
  bookTitle: z.string().min(1),
  chapterTitle: z.string().min(1),
  chapterExplanation: z.string().min(10),
  coreMessage: z.string().min(5),
  characters: z.array(CharacterSchema).min(1, 'At least one character is required'),
  scenes: z
    .array(SceneSchema)
    .min(3, 'Must contain between 3 and 5 scenes')
    .max(5, 'Must contain between 3 and 5 scenes'),
  importantLessons: z.array(z.string().min(1)).length(3, 'Must contain exactly 3 important lessons'),
  practicalActions: z.array(z.string().min(1)).length(5, 'Must contain exactly 5 practical actions'),
  sevenDayPlan: z.array(SevenDayItemSchema).length(7, 'Must contain a 7-day learning plan'),
});

export type CharacterSpec = z.infer<typeof CharacterSchema>;
export type DialogueLine = z.infer<typeof DialogueLineSchema>;
export type SceneSpec = z.infer<typeof SceneSchema>;
export type SevenDayItem = z.infer<typeof SevenDayItemSchema>;
export type ChapterPlay = z.infer<typeof ChapterPlaySchema>;

function toStringArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((v) => String(v ?? '').trim()).filter(Boolean);
  }
  if (typeof val === 'string' && val.trim().length > 0) {
    return [val.trim()];
  }
  return [];
}

/**
 * Accepts BOTH the new snake_case SYSTEM_PROMPT JSON format (Section 12 with `image_prompt`,
 * structured lessons/actions/plan) AND camelCase inputs, normalizing into one validated ChapterPlay.
 */
function normalizeRawChapterPlay(input: unknown): unknown {
  if (!input || typeof input !== 'object') return input;
  const raw = input as Record<string, any>;

  const rawCharacters = Array.isArray(raw.characters) ? raw.characters : [];
  const characters = rawCharacters.map((c: any) => ({
    name: String(c?.name ?? '').trim(),
    role: String(c?.role ?? c?.description ?? 'Story character').trim(),
    visualDescription: String(
      c?.visualDescription ?? c?.visual_design ?? c?.description ?? 'Simple B&W hand-drawn character',
    ).trim(),
    personality: String(c?.personality ?? 'Expressive and relatable').trim(),
    voiceProfile: c?.voiceProfile ?? c?.voice_profile,
  }));

  const rawScenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  const scenes = rawScenes.map((s: any, idx: number) => {
    const rawVisualActions = s?.visualActions ?? s?.visual_actions ?? s?.visual_action;
    const rawAnim = s?.animationInstructions ?? s?.animation_instructions;
    const rawDialogue = Array.isArray(s?.dialogue) ? s.dialogue : [];
    return {
      sceneNumber: Number(s?.sceneNumber ?? s?.scene_number ?? idx + 1),
      title: String(s?.title ?? `Scene ${idx + 1}`).trim(),
      durationSeconds: Number(s?.durationSeconds ?? s?.duration_seconds ?? 18),
      backgroundDescription: String(
        s?.backgroundDescription ?? s?.background ?? s?.visual_action ?? 'Clean white sketch background',
      ).trim(),
      charactersPresent: toStringArray(s?.charactersPresent ?? s?.characters_present),
      visualActions: toStringArray(rawVisualActions),
      cameraDirection: String(s?.cameraDirection ?? s?.camera_direction ?? 'medium shot').trim(),
      narration: String(s?.narration ?? '').trim(),
      dialogue: rawDialogue
        .filter((d: any) => d && String(d.line ?? '').trim().length > 0)
        .map((d: any) => ({
          character: String(d.character ?? 'Character').trim(),
          line: String(d.line ?? '').trim(),
          emotion: String(d.emotion ?? 'neutral').trim(),
          pauseAfterSeconds:
            typeof d.pauseAfterSeconds === 'number'
              ? d.pauseAfterSeconds
              : typeof d.pause_after_seconds === 'number'
                ? d.pause_after_seconds
                : 0.3,
        })),
      imagePrompt:
        typeof (s?.imagePrompt ?? s?.image_prompt) === 'string' &&
        String(s?.imagePrompt ?? s?.image_prompt).trim().length > 0
          ? String(s?.imagePrompt ?? s?.image_prompt).trim()
          : undefined,
      animationInstructions: toStringArray(rawAnim),
    };
  });

  const rawLessons = raw.importantLessons ?? raw.important_lessons ?? [];
  const importantLessons = Array.isArray(rawLessons)
    ? rawLessons.map((item: any) => {
        if (typeof item === 'string') return item.trim();
        const title = String(item?.lesson ?? '').trim();
        const expl = String(item?.explanation ?? '').trim();
        return title && expl ? `${title}: ${expl}` : title || expl;
      })
    : [];

  const rawActions = raw.practicalActions ?? raw.practical_actions ?? [];
  const practicalActions = Array.isArray(rawActions)
    ? rawActions.map((item: any) => {
        if (typeof item === 'string') return item.trim();
        const act = String(item?.action ?? '').trim();
        const reason = String(item?.reason ?? '').trim();
        return act && reason ? `${act} — ${reason}` : act || reason;
      })
    : [];

  const rawPlan = raw.sevenDayPlan ?? raw.seven_day_plan ?? [];
  const sevenDayPlan = Array.isArray(rawPlan)
    ? rawPlan.map((item: any, idx: number) => ({
        day: Number(item?.day ?? idx + 1),
        title: String(item?.title ?? `Day ${Number(item?.day ?? idx + 1)} Practice`).trim(),
        task: String(item?.task ?? '').trim(),
      }))
    : [];

  return {
    bookTitle: String(raw.bookTitle ?? raw.book_title ?? '').trim(),
    chapterTitle: String(raw.chapterTitle ?? raw.chapter_title ?? '').trim(),
    chapterExplanation: String(raw.chapterExplanation ?? raw.chapter_explanation ?? '').trim(),
    coreMessage: String(raw.coreMessage ?? raw.core_message ?? '').trim(),
    characters,
    scenes,
    importantLessons,
    practicalActions,
    sevenDayPlan,
  };
}

export function validateChapterPlayJson(input: unknown): ChapterPlay {
  const normalized = normalizeRawChapterPlay(input);
  const parsed = ChapterPlaySchema.safeParse(normalized);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid AI ChapterPlay JSON: ${details}`);
  }

  // Ensure scenes are sorted by sceneNumber and have speech content
  const sortedScenes = [...parsed.data.scenes].sort((a, b) => a.sceneNumber - b.sceneNumber);
  for (const scene of sortedScenes) {
    const hasNarration = scene.narration.trim().length > 0;
    const hasDialogue = scene.dialogue.length > 0;
    if (!hasNarration && !hasDialogue) {
      throw new Error(`Scene ${scene.sceneNumber} must contain narration or character dialogue`);
    }
  }

  return {
    ...parsed.data,
    scenes: sortedScenes,
  };
}
