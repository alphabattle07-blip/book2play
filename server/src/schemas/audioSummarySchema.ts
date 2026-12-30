import { z } from 'zod';

export const AUDIO_SECTION_IDS = [
  'opening',
  'central_message',
  'important_ideas',
  'real_life_application',
  'biggest_takeaways',
  'listeners_challenge',
] as const;

export type AudioSectionId = (typeof AUDIO_SECTION_IDS)[number];

const rawSectionSchema = z.object({
  id: z.enum(AUDIO_SECTION_IDS),
  partNumber: z.number().int().min(1).max(6),
  title: z.string().min(2),
  targetDurationLabel: z.string().min(2),
  narrationText: z.string().min(40),
});

const rawAudioSummarySchema = z.object({
  metadata: z.object({
    bookTitle: z.string().min(1),
    author: z.string().min(1),
    summaryTitle: z.string().min(3),
    shortDescription: z.string().min(10),
    category: z.string().min(2),
    learningOutcomes: z.array(z.string().min(4)).min(3).max(6),
  }),
  sections: z.array(rawSectionSchema).length(6),
  keyTakeaways: z.array(z.string().min(8)).min(3).max(6),
  practicalChallenge: z.object({
    title: z.string().min(3),
    action: z.string().min(12),
    timeframe: z.string().min(2).default('Today'),
    reflectionPrompt: z.string().min(8),
  }),
  pronunciationNotes: z
    .array(
      z.object({
        term: z.string().min(1),
        guidance: z.string().min(1),
      }),
    )
    .default([]),
  qualityReport: z.object({
    completeBookAvailable: z.boolean(),
    sourceLimitations: z.string().default('None'),
    passedQualityChecklist: z.boolean(),
    checklistNotes: z.array(z.string()).default([]),
  }),
});

export interface AudioSummarySection {
  id: AudioSectionId;
  partNumber: number;
  title: string;
  targetDurationLabel: string;
  narrationText: string;
  wordCount: number;
  startSeconds?: number;
  endSeconds?: number;
  durationSeconds?: number;
}

export interface BookAudioSummary {
  metadata: {
    bookTitle: string;
    author: string;
    summaryTitle: string;
    shortDescription: string;
    category: string;
    estimatedDurationMinutes: number;
    actualWordCount: number;
    learningOutcomes: string[];
  };
  sections: AudioSummarySection[];
  fullNarrationScript: string;
  ssmlScript: string;
  keyTakeaways: string[];
  practicalChallenge: {
    title: string;
    action: string;
    timeframe: string;
    reflectionPrompt: string;
  };
  pronunciationNotes: Array<{ term: string; guidance: string }>;
  qualityReport: {
    wordCount: number;
    estimatedDurationMinutes: number;
    completeBookAvailable: boolean;
    sourceLimitations: string;
    passedQualityChecklist: boolean;
    checklistNotes: string[];
  };
}

/**
 * Strips any accidental markdown symbols, stage directions ([Pause], [Music]),
 * or heading hashes so TTS engines only ever speak clean prose.
 */
export function sanitizeForTts(raw: string): string {
  return raw
    .replace(/\[(?:pause|music|beat|intro|outro|sfx|applause|chime|fade[^\]]*|silence[^\]]*)\]/gi, '')
    .replace(/\((?:pause|music|beat|chuckles?|laughs?|sighs?)\)/gi, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-•*]\s+/gm, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function countSpokenWords(text: string): number {
  const words = text
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  return words.length;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildPodcastSsml(sections: AudioSummarySection[]): string {
  const parts = sections.map((sec, idx) => {
    const paragraphs = sec.narrationText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `    <p>${escapeXml(p)}</p>`)
      .join('\n    <break time="550ms"/>\n');

    const sectionBreak = idx < sections.length - 1 ? '\n  <break time="1200ms"/>' : '';
    return `  <!-- Part ${sec.partNumber}: ${sec.title} -->\n${paragraphs}${sectionBreak}`;
  });

  return `<speak>\n${parts.join('\n')}\n</speak>`;
}

export function validateAndFinalizeAudioSummary(
  input: unknown,
  fallbackInfo: {
    completeBookAvailable: boolean;
    defaultLimitations: string;
  },
): BookAudioSummary {
  const parsed = rawAudioSummarySchema.parse(input);

  // Order strictly by partNumber 1..6 and sanitize for TTS
  const orderedSections: AudioSummarySection[] = [...parsed.sections]
    .sort((a, b) => a.partNumber - b.partNumber)
    .map((sec) => {
      const clean = sanitizeForTts(sec.narrationText);
      return {
        id: sec.id,
        partNumber: sec.partNumber,
        title: sec.title.trim(),
        targetDurationLabel: sec.targetDurationLabel.trim(),
        narrationText: clean,
        wordCount: countSpokenWords(clean),
      };
    });

  const fullNarrationScript = orderedSections.map((s) => s.narrationText).join('\n\n');
  const actualWordCount = countSpokenWords(fullNarrationScript);
  const estimatedDurationMinutes = Number((actualWordCount / 130).toFixed(1));
  const ssmlScript = buildPodcastSsml(orderedSections);

  const completeBookAvailable = fallbackInfo.completeBookAvailable
    ? parsed.qualityReport.completeBookAvailable
    : false;

  const sourceLimitations =
    parsed.qualityReport.sourceLimitations &&
    parsed.qualityReport.sourceLimitations.toLowerCase() !== 'none'
      ? parsed.qualityReport.sourceLimitations
      : fallbackInfo.defaultLimitations;

  const passedQualityChecklist =
    parsed.qualityReport.passedQualityChecklist &&
    orderedSections.length === 6 &&
    parsed.keyTakeaways.length >= 3 &&
    actualWordCount >= 400;

  return {
    metadata: {
      bookTitle: parsed.metadata.bookTitle.trim(),
      author: parsed.metadata.author.trim(),
      summaryTitle: parsed.metadata.summaryTitle.trim(),
      shortDescription: parsed.metadata.shortDescription.trim(),
      category: parsed.metadata.category.trim(),
      estimatedDurationMinutes,
      actualWordCount,
      learningOutcomes: parsed.metadata.learningOutcomes.slice(0, 5),
    },
    sections: orderedSections,
    fullNarrationScript,
    ssmlScript,
    keyTakeaways: parsed.keyTakeaways.slice(0, 5),
    practicalChallenge: {
      title: parsed.practicalChallenge.title.trim(),
      action: parsed.practicalChallenge.action.trim(),
      timeframe: parsed.practicalChallenge.timeframe.trim() || 'Today',
      reflectionPrompt: parsed.practicalChallenge.reflectionPrompt.trim(),
    },
    pronunciationNotes: parsed.pronunciationNotes,
    qualityReport: {
      wordCount: actualWordCount,
      estimatedDurationMinutes,
      completeBookAvailable,
      sourceLimitations,
      passedQualityChecklist,
      checklistNotes:
        parsed.qualityReport.checklistNotes.length > 0
          ? parsed.qualityReport.checklistNotes
          : [
              `Verified 6-part podcast narrative structure (${actualWordCount} spoken words, ~${estimatedDurationMinutes} min at 130 wpm).`,
              'Sanitized for text-to-speech with zero markdown or stage directions.',
            ],
    },
  };
}
