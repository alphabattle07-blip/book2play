import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { env, WORKER_DIR } from '../config/env.js';
import { KinoDrawBundle } from './kinodrawAdapter.js';

const execFileAsync = promisify(execFile);

export interface AudioSegmentTiming {
  id: string;
  speaker: string;
  role: 'narrator' | 'character';
  voice: string;
  text: string;
  filePath: string;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  pauseAfterSeconds: number;
}

export interface SceneAudioTrack {
  sceneNumber: number;
  audioPath: string;
  totalDurationSeconds: number;
  segments: AudioSegmentTiming[];
}

export interface AudioGenerationResult {
  providerUsed: string;
  narrationDir: string;
  audioManifestPath: string;
  totalDurationSeconds: number;
  scenes: SceneAudioTrack[];
}

export async function generateMultiVoiceAudio(
  bundle: KinoDrawBundle,
  workDir: string,
): Promise<AudioGenerationResult> {
  const narrationDir = path.join(workDir, 'narration');
  await fs.mkdir(narrationDir, { recursive: true });

  const manifestInputPath = path.join(workDir, 'kinodraw_manifest.json');
  await fs.writeFile(manifestInputPath, JSON.stringify(bundle, null, 2), 'utf-8');

  const scriptPath = path.join(WORKER_DIR, 'tts_generator.py');
  const audioManifestPath = path.join(narrationDir, 'audio_manifest.json');

  try {
    const { stderr } = await execFileAsync(
      env.pythonBin,
      [
        scriptPath,
        '--manifest',
        manifestInputPath,
        '--out-dir',
        narrationDir,
        '--provider',
        env.ttsProvider,
        '--ffmpeg',
        env.ffmpegBin,
        '--ffprobe',
        env.ffprobeBin,
      ],
      { maxBuffer: 10 * 1024 * 1024 },
    );
    if (stderr && stderr.trim()) {
      console.log('[ttsService] worker notes:', stderr.trim());
    }
  } catch (err: any) {
    throw new Error(
      `Audio generation failed: ${err?.stderr || err?.message || String(err)}`,
    );
  }

  const raw = await fs.readFile(audioManifestPath, 'utf-8');
  const parsed = JSON.parse(raw) as AudioGenerationResult;
  if (!parsed.scenes || parsed.scenes.length === 0) {
    throw new Error('Audio generator produced no scene audio tracks.');
  }

  return parsed;
}
