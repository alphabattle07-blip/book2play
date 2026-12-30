import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { env, WORKER_DIR } from '../config/env.js';
import { BookAudioSummary } from '../schemas/audioSummarySchema.js';

const execFileAsync = promisify(execFile);

export interface PodcastVoiceOption {
  id: string;
  label: string;
  accent: string;
  description: string;
}

export const PODCAST_VOICES: PodcastVoiceOption[] = [
  {
    id: 'en-US-AndrewNeural',
    label: 'Andrew',
    accent: 'US • Warm Host',
    description: 'Calm, conversational educational podcast narrator',
  },
  {
    id: 'en-US-AvaNeural',
    label: 'Ava',
    accent: 'US • Engaging Educator',
    description: 'Warm, articulate storytelling cadence',
  },
  {
    id: 'en-GB-RyanNeural',
    label: 'Ryan',
    accent: 'UK • Scholar',
    description: 'Crisp British documentary-style narrator',
  },
  {
    id: 'en-GB-SoniaNeural',
    label: 'Sonia',
    accent: 'UK • Studio Host',
    description: 'Clear, refined audiobook delivery',
  },
];

export interface PodcastTtsResult {
  audioPath: string;
  providerUsed: string;
  voice: string;
  totalDurationSeconds: number;
  sections: Array<{
    id: string;
    partNumber: number;
    startSeconds: number;
    endSeconds: number;
    durationSeconds: number;
  }>;
}

export async function synthesizePodcastAudio(
  summary: BookAudioSummary,
  outDir: string,
  voice = env.ttsNarratorVoice || 'en-US-AndrewNeural',
): Promise<PodcastTtsResult> {
  await fs.mkdir(outDir, { recursive: true });

  const inputManifestPath = path.join(outDir, 'podcast_script_input.json');
  await fs.writeFile(
    inputManifestPath,
    JSON.stringify({ sections: summary.sections }, null, 2),
    'utf-8',
  );

  const scriptPath = path.join(WORKER_DIR, 'podcast_tts.py');
  const outputManifestPath = path.join(outDir, 'podcast_audio_manifest.json');

  try {
    const { stderr } = await execFileAsync(
      env.pythonBin,
      [
        scriptPath,
        '--manifest',
        inputManifestPath,
        '--out-dir',
        outDir,
        '--provider',
        env.ttsProvider,
        '--voice',
        voice,
        '--rate=-4%',
        '--ffmpeg',
        env.ffmpegBin,
        '--ffprobe',
        env.ffprobeBin,
      ],
      { maxBuffer: 15 * 1024 * 1024, timeout: 10 * 60 * 1000 },
    );
    if (stderr && stderr.trim()) {
      console.log('[podcastTtsService] worker notes:', stderr.trim());
    }
  } catch (err: any) {
    throw new Error(
      `Podcast audio synthesis failed: ${err?.stderr || err?.message || String(err)}`,
    );
  }

  const raw = await fs.readFile(outputManifestPath, 'utf-8');
  return JSON.parse(raw) as PodcastTtsResult;
}
