import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { env } from '../config/env.js';
import { AnimationGenerationResult } from './animationEngine.js';
import { AudioGenerationResult } from './ttsService.js';

const execFileAsync = promisify(execFile);

export interface VideoProbeInfo {
  durationSeconds: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string;
  fileSizeBytes: number;
  withinTargetWindow: boolean;
  targetRangeSeconds: [number, number];
}

export interface VideoProcessingResult {
  outputPath: string;
  mergedScenePaths: string[];
  probe: VideoProbeInfo;
}

export async function probeVideoFile(filePath: string): Promise<VideoProbeInfo> {
  const { stdout } = await execFileAsync(env.ffprobeBin, [
    '-v',
    'error',
    '-show_format',
    '-show_streams',
    '-of',
    'json',
    filePath,
  ]);

  const data = JSON.parse(stdout) as {
    format?: { duration?: string; size?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
    }>;
  };

  const videoStream = data.streams?.find((s) => s.codec_type === 'video');
  const audioStream = data.streams?.find((s) => s.codec_type === 'audio');

  if (!videoStream) {
    throw new Error('FFprobe validation failed: final MP4 contains no video stream.');
  }
  if (!audioStream) {
    throw new Error('FFprobe validation failed: final MP4 contains no audio stream.');
  }

  const durationSeconds = Number(data.format?.duration || 0);
  const fileSizeBytes = Number(data.format?.size || 0);

  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error('FFprobe validation failed: final MP4 has invalid duration.');
  }
  if (fileSizeBytes < 10_000) {
    throw new Error('FFprobe validation failed: final MP4 file size is unexpectedly small.');
  }

  return {
    durationSeconds: Number(durationSeconds.toFixed(2)),
    width: videoStream.width || 0,
    height: videoStream.height || 0,
    videoCodec: videoStream.codec_name || 'unknown',
    audioCodec: audioStream.codec_name || 'unknown',
    fileSizeBytes,
    withinTargetWindow: durationSeconds >= 60 && durationSeconds <= 90,
    targetRangeSeconds: [60, 90],
  };
}

/**
 * Combines generated B&W hand-drawn scene videos with synchronized multi-voice scene audio,
 * normalizes dimensions (1280x720, 24fps, H.264/AAC), stitches scenes in order,
 * and validates the finished MP4 via ffprobe.
 */
export async function processAndCombineVideo(
  animation: AnimationGenerationResult,
  audio: AudioGenerationResult,
  workDir: string,
): Promise<VideoProcessingResult> {
  const muxedDir = path.join(workDir, 'muxed_scenes');
  await fs.mkdir(muxedDir, { recursive: true });

  const audioByScene = new Map(audio.scenes.map((s) => [s.sceneNumber, s]));
  const sortedScenes = [...animation.scenes].sort((a, b) => a.sceneNumber - b.sceneNumber);

  const mergedScenePaths: string[] = [];

  for (const sceneVideo of sortedScenes) {
    const sceneAudio = audioByScene.get(sceneVideo.sceneNumber);
    if (!sceneAudio) {
      throw new Error(`Missing audio track for scene ${sceneVideo.sceneNumber}`);
    }

    const mergedPath = path.join(muxedDir, `scene_${sceneVideo.sceneNumber}_muxed.mp4`);

    const targetW = env.videoAspectRatio === '9:16' ? 720 : 1280;
    const targetH = env.videoAspectRatio === '9:16' ? 1280 : 720;

    // Ensure exact target video dimensions (720x1280 for 9:16 mobile vertical, 1280x720 for 16:9)
    await execFileAsync(
      env.ffmpegBin,
      [
        '-y',
        '-i',
        sceneVideo.videoPath,
        '-i',
        sceneAudio.audioPath,
        '-vf',
        `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:color=#FAF8F3,fps=24,format=yuv420p`,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-ar',
        '44100',
        '-ac',
        '2',
        '-shortest',
        '-movflags',
        '+faststart',
        mergedPath,
      ],
      { maxBuffer: 20 * 1024 * 1024 },
    );

    mergedScenePaths.push(mergedPath);
  }

  const concatListPath = path.join(muxedDir, 'concat_list.txt');
  const concatLines = mergedScenePaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`);
  await fs.writeFile(concatListPath, concatLines.join('\n') + '\n', 'utf-8');

  const finalOutputPath = path.join(workDir, 'animation.mp4');

  await execFileAsync(
    env.ffmpegBin,
    [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      concatListPath,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '22',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      finalOutputPath,
    ],
    { maxBuffer: 20 * 1024 * 1024 },
  );

  const probe = await probeVideoFile(finalOutputPath);

  return {
    outputPath: finalOutputPath,
    mergedScenePaths,
    probe,
  };
}
