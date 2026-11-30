import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { env, WORKER_DIR } from '../config/env.js';
import { KinoDrawBundle } from './kinodrawAdapter.js';
import { AudioGenerationResult } from './ttsService.js';

const execFileAsync = promisify(execFile);

export interface RenderedSceneVideo {
  sceneNumber: number;
  videoPath: string;
  durationSeconds: number;
  width: number;
  height: number;
}

export interface AnimationGenerationResult {
  engineUsed: 'kinodraw' | 'kinodraw-compat-bw-2d';
  scriptMarkdownPath: string;
  scenesDir: string;
  scenes: RenderedSceneVideo[];
  notes: string[];
}

export async function generateHandDrawnAnimation(
  bundle: KinoDrawBundle,
  audioResult: AudioGenerationResult,
  workDir: string,
): Promise<AnimationGenerationResult> {
  const scenesDir = path.join(workDir, 'scenes');
  await fs.mkdir(scenesDir, { recursive: true });

  const scriptMarkdownPath = path.join(workDir, 'script.md');
  const manifestInputPath = path.join(workDir, 'kinodraw_manifest.json');
  const renderResultPath = path.join(scenesDir, 'render_manifest.json');

  await fs.writeFile(scriptMarkdownPath, bundle.scriptMarkdown, 'utf-8');
  await fs.writeFile(manifestInputPath, JSON.stringify(bundle, null, 2), 'utf-8');

  const scriptPath = path.join(WORKER_DIR, 'kinodraw_renderer.py');

  try {
    const { stderr } = await execFileAsync(
      env.pythonBin,
      [
        scriptPath,
        '--manifest',
        manifestInputPath,
        '--script-md',
        scriptMarkdownPath,
        '--audio-manifest',
        audioResult.audioManifestPath,
        '--out-dir',
        scenesDir,
        '--kinodraw-bin',
        env.kinodrawBin,
        '--ffmpeg',
        env.ffmpegBin,
      ],
      { maxBuffer: 20 * 1024 * 1024 },
    );
    if (stderr && stderr.trim()) {
      console.log('[animationEngine] worker notes:', stderr.trim());
    }
  } catch (err: any) {
    throw new Error(
      `Animation generation failed: ${err?.stderr || err?.message || String(err)}`,
    );
  }

  const raw = await fs.readFile(renderResultPath, 'utf-8');
  const parsed = JSON.parse(raw) as AnimationGenerationResult;
  if (!parsed.scenes || parsed.scenes.length === 0) {
    throw new Error('Animation renderer produced no scene videos.');
  }

  return parsed;
}
