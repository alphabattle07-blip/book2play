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
  pauseAfterSeconds: z.number().min(0.1).max(3).optional().default(0.4),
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

export function validateChapterPlayJson(input: unknown): ChapterPlay {
  const parsed = ChapterPlaySchema.safeParse(input);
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
