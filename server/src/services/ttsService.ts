import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { env, WORKER_DIR } from '../config/env.js';
import { PlannedChapterStoryboard } from '../illustrations/scenePlanner.js';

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
  storyboard: PlannedChapterStoryboard,
  workDir: string,
): Promise<AudioGenerationResult> {
  const narrationDir = path.join(workDir, 'narration');
  await fs.mkdir(narrationDir, { recursive: true });

  const storyboardInputPath = path.join(workDir, 'storyboard_manifest.json');
  await fs.writeFile(storyboardInputPath, JSON.stringify(storyboard, null, 2), 'utf-8');

  const scriptPath = path.join(WORKER_DIR, 'tts_generator.py');
  const audioManifestPath = path.join(narrationDir, 'audio_manifest.json');

  try {
    const { stderr } = await execFileAsync(
      env.pythonBin,
      [
        scriptPath,
        '--manifest',
        storyboardInputPath,
        '--out-dir',
        narrationDir,
        '--provider',
        env.ttsProvider,
        '--voice-mode',
        env.ttsVoiceMode,
        '--narrator-voice',
        env.ttsNarratorVoice,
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
