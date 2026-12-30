import { z } from 'zod';

export const QuizDifficultySchema = z.enum(['easy', 'medium', 'hard']);
export type QuizDifficulty = z.infer<typeof QuizDifficultySchema>;

export const QuizQuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(10),
  options: z.array(z.string().min(1)).length(4),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(10),
  chapterReference: z.string().min(1),
  conceptTag: z.string().min(1),
});

export type QuizQuestion = z.infer<typeof QuizQuestionSchema>;

export const BookQuizPayloadSchema = z.object({
  bookTitle: z.string().min(1),
  author: z.string().min(1),
  quizTitle: z.string().min(1),
  description: z.string().min(5),
  difficulty: QuizDifficultySchema,
  scopeLabel: z.string().min(1),
  estimatedMinutes: z.number().int().min(1).max(30),
  questions: z.array(QuizQuestionSchema).min(3).max(15),
});

export type BookQuizPayload = z.infer<typeof BookQuizPayloadSchema>;

export function validateBookQuizJson(raw: unknown): BookQuizPayload {
  return BookQuizPayloadSchema.parse(raw);
}
