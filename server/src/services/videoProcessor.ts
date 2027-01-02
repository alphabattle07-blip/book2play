import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { env } from '../config/env.js';
import { AnimationGenerationResult } from './animationEngine.js';
import { ffmpegLimiter } from './concurrencyLimiter.js';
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
    withinTargetWindow: durationSeconds >= 25 && durationSeconds <= 95,
    targetRangeSeconds: [25, 95],
  };
}

/**
 * Combines generated hand-drawn scene videos with synchronized narration audio into one
 * seamless chapter MP4:
 * - Joins raw PCM scene WAV tracks FIRST into a single sample-accurate chapter audio track,
 *   eliminating per-scene AAC encoder priming seams and boundary pops.
 * - Stream-copies matching H.264 scene tracks (24fps, yuv420p) into a continuous video stream
 *   and muxes once with AAC audio (`+faststart`) so consecutive scenes flow without pauses or drift.
 * - Falls back automatically to normalized re-encoding if any scene dimensions differ.
 */
export async function processAndCombineVideo(
  animation: AnimationGenerationResult,
  audio: AudioGenerationResult,
  workDir: string,
  priority: 'high' | 'normal' = 'high',
): Promise<VideoProcessingResult> {
  return ffmpegLimiter.run(async () => {
    const muxedDir = path.join(workDir, 'muxed_scenes');
    await fs.mkdir(muxedDir, { recursive: true });

    const audioByScene = new Map(audio.scenes.map((s) => [s.sceneNumber, s]));
    const sortedScenes = [...animation.scenes].sort((a, b) => a.sceneNumber - b.sceneNumber);

    const targetW = env.videoAspectRatio === '9:16' ? 720 : 1280;
    const targetH = env.videoAspectRatio === '9:16' ? 1280 : 720;

    const orderedAudioPaths: string[] = [];
    const orderedVideoPaths: string[] = [];
    let allDimensionsMatch = true;

    for (const sceneVideo of sortedScenes) {
      const sceneAudio = audioByScene.get(sceneVideo.sceneNumber);
      if (!sceneAudio) {
        throw new Error(`Missing audio track for scene ${sceneVideo.sceneNumber}`);
      }
      orderedAudioPaths.push(path.resolve(sceneAudio.audioPath));
      if (sceneVideo.width !== targetW || sceneVideo.height !== targetH) {
        allDimensionsMatch = false;
      }
      orderedVideoPaths.push(path.resolve(sceneVideo.videoPath));
    }

    // 1. Build one seamless PCM WAV across all scenes (zero AAC priming gaps at scene cuts)
    const audioConcatListPath = path.join(muxedDir, 'audio_concat_list.txt');
    await fs.writeFile(
      audioConcatListPath,
      orderedAudioPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n',
      'utf-8',
    );
    const continuousAudioPath = path.join(muxedDir, 'chapter_audio.wav');
    await execFileAsync(
      env.ffmpegBin,
      [
        '-y',
        '-loglevel',
        'error',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        audioConcatListPath,
        '-ar',
        '44100',
        '-ac',
        '2',
        '-c:a',
        'pcm_s16le',
        continuousAudioPath,
      ],
      { maxBuffer: 20 * 1024 * 1024 },
    );

    // 2. Prepare video scene list (normalize only any scene whose dimensions differ)
    const readyVideoPaths: string[] = [];
    if (allDimensionsMatch) {
      readyVideoPaths.push(...orderedVideoPaths);
    } else {
      for (let i = 0; i < sortedScenes.length; i++) {
        const sc = sortedScenes[i];
        const normPath = path.join(muxedDir, `scene_${sc.sceneNumber}_norm.mp4`);
        await execFileAsync(
          env.ffmpegBin,
          [
            '-y',
            '-loglevel',
            'error',
            '-i',
            orderedVideoPaths[i],
            '-vf',
            `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:color=#FAF8F3,fps=24,format=yuv420p`,
            '-an',
            '-c:v',
            'libx264',
            '-preset',
            'ultrafast',
            '-crf',
            '23',
            '-threads',
            '2',
            normPath,
          ],
          { maxBuffer: 20 * 1024 * 1024 },
        );
        readyVideoPaths.push(path.resolve(normPath));
      }
    }

    const videoConcatListPath = path.join(muxedDir, 'video_concat_list.txt');
    await fs.writeFile(
      videoConcatListPath,
      readyVideoPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n',
      'utf-8',
    );

    const finalOutputPath = path.join(workDir, 'animation.mp4');

    // 3. Single-pass lossless video stream-copy + single continuous AAC encode (fallback to re-encode if needed)
    let probe: VideoProbeInfo | null = null;
    try {
      await execFileAsync(
        env.ffmpegBin,
        [
          '-y',
          '-loglevel',
          'error',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          videoConcatListPath,
          '-i',
          continuousAudioPath,
          '-map',
          '0:v:0',
          '-map',
          '1:a:0',
          '-c:v',
          'copy',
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
      probe = await probeVideoFile(finalOutputPath);
    } catch {
      probe = null;
    }

    if (!probe) {
      await execFileAsync(
        env.ffmpegBin,
        [
          '-y',
          '-loglevel',
          'error',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          videoConcatListPath,
          '-i',
          continuousAudioPath,
          '-map',
          '0:v:0',
          '-map',
          '1:a:0',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '23',
          '-threads',
          '2',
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
      probe = await probeVideoFile(finalOutputPath);
    }

    return {
      outputPath: finalOutputPath,
      mergedScenePaths: readyVideoPaths,
      probe,
    };
  }, priority);
}

export interface FullBookConcatResult {
  outputPath: string;
  probe: VideoProbeInfo;
  method: 'stream-copy' | 'normalized-reencode';
  chapterCount: number;
  sourceTotalDurationSeconds: number;
}

interface DetailedStreamSpec {
  videoCodec: string;
  audioCodec: string;
  width: number;
  height: number;
  pixFmt: string;
  rFrameRate: string;
  sampleRate: string;
  channels: number;
  durationSeconds: number;
}

async function probeDetailedStreams(filePath: string): Promise<DetailedStreamSpec> {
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
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      pix_fmt?: string;
      r_frame_rate?: string;
      sample_rate?: string;
      channels?: number;
    }>;
  };
  const v = data.streams?.find((s) => s.codec_type === 'video');
  const a = data.streams?.find((s) => s.codec_type === 'audio');
  if (!v || !a) {
    throw new Error(`Chapter video ${filePath} is missing required video or audio stream.`);
  }
  return {
    videoCodec: v.codec_name || '',
    audioCodec: a.codec_name || '',
    width: v.width || 0,
    height: v.height || 0,
    pixFmt: v.pix_fmt || '',
    rFrameRate: v.r_frame_rate || '',
    sampleRate: a.sample_rate || '',
    channels: a.channels || 0,
    durationSeconds: Number(data.format?.duration || 0),
  };
}

/**
 * Joins an ordered list of chapter MP4 videos into one complete full-book MP4 using FFmpeg.
 * - Validates every input video with FFprobe first.
 * - Uses fast lossless stream-copy (`-c copy`) when all chapter MP4s have matching codecs,
 *   resolution, pixel format, frame rate, and audio parameters.
 * - Automatically falls back to normalized re-encoding if chapter streams differ or if
 *   stream-copy validation fails.
 * - Validates the final full-book MP4 with FFprobe (video + audio streams, duration, size).
 */
export async function concatenateChapterVideos(params: {
  orderedChapterVideoPaths: string[];
  outputPath: string;
  workDir: string;
}): Promise<FullBookConcatResult> {
  if (!params.orderedChapterVideoPaths || params.orderedChapterVideoPaths.length === 0) {
    throw new Error('Cannot assemble full-book video: no chapter videos provided.');
  }

  return ffmpegLimiter.run(async () => {
    await fs.mkdir(params.workDir, { recursive: true });
    await fs.mkdir(path.dirname(params.outputPath), { recursive: true });

  // 1. Validate all source chapter videos with FFprobe
  const specs: DetailedStreamSpec[] = [];
  for (const chPath of params.orderedChapterVideoPaths) {
    await probeVideoFile(chPath);
    specs.push(await probeDetailedStreams(chPath));
  }

  const sourceTotalDurationSeconds = Number(
    specs.reduce((sum, s) => sum + s.durationSeconds, 0).toFixed(2),
  );

  // If there is only 1 chapter, copy directly and validate
  if (params.orderedChapterVideoPaths.length === 1) {
    await fs.copyFile(params.orderedChapterVideoPaths[0], params.outputPath);
    const probe = await probeVideoFile(params.outputPath);
    return {
      outputPath: params.outputPath,
      probe,
      method: 'stream-copy',
      chapterCount: 1,
      sourceTotalDurationSeconds,
    };
  }

  const first = specs[0];
  const streamCopyCompatible = specs.every(
    (s) =>
      s.videoCodec === first.videoCodec &&
      s.audioCodec === first.audioCodec &&
      s.width === first.width &&
      s.height === first.height &&
      s.pixFmt === first.pixFmt &&
      s.rFrameRate === first.rFrameRate &&
      s.sampleRate === first.sampleRate &&
      s.channels === first.channels,
  );

  const concatListPath = path.join(params.workDir, 'full_book_concat.txt');
  const concatLines = params.orderedChapterVideoPaths.map(
    (p) => `file '${path.resolve(p).replace(/'/g, "'\\''")}'`,
  );
  await fs.writeFile(concatListPath, concatLines.join('\n') + '\n', 'utf-8');

  if (streamCopyCompatible) {
    try {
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
          '-c',
          'copy',
          '-movflags',
          '+faststart',
          params.outputPath,
        ],
        { maxBuffer: 50 * 1024 * 1024 },
      );

      const probe = await probeVideoFile(params.outputPath);
      if (probe.durationSeconds >= sourceTotalDurationSeconds * 0.9) {
        return {
          outputPath: params.outputPath,
          probe,
          method: 'stream-copy',
          chapterCount: params.orderedChapterVideoPaths.length,
          sourceTotalDurationSeconds,
        };
      }
    } catch (err) {
      console.warn('[videoProcessor] Stream-copy concat failed; falling back to normalized re-encode:', err);
    }
  }

  // Fallback: normalize differing streams cleanly while preserving A/V sync & playback compatibility
  const targetW = first.width || (env.videoAspectRatio === '9:16' ? 720 : 1280);
  const targetH = first.height || (env.videoAspectRatio === '9:16' ? 1280 : 720);
  const normalizedPaths: string[] = [];

  for (let i = 0; i < params.orderedChapterVideoPaths.length; i++) {
    const normPath = path.join(params.workDir, `norm_ch_${i + 1}.mp4`);
    await execFileAsync(
      env.ffmpegBin,
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        params.orderedChapterVideoPaths[i],
        '-vf',
        `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:color=#FAF8F3,fps=24,format=yuv420p`,
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '23',
        '-threads',
        '2',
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
        normPath,
      ],
      { maxBuffer: 50 * 1024 * 1024 },
    );
    normalizedPaths.push(normPath);
  }

  const normConcatPath = path.join(params.workDir, 'full_book_norm_concat.txt');
  await fs.writeFile(
    normConcatPath,
    normalizedPaths.map((p) => `file '${path.resolve(p).replace(/'/g, "'\\''")}'`).join('\n') + '\n',
    'utf-8',
  );

  await execFileAsync(
    env.ffmpegBin,
    [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      normConcatPath,
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      params.outputPath,
    ],
    { maxBuffer: 50 * 1024 * 1024 },
  );

  const probe = await probeVideoFile(params.outputPath);
  return {
    outputPath: params.outputPath,
    probe,
    method: 'normalized-reencode',
    chapterCount: params.orderedChapterVideoPaths.length,
    sourceTotalDurationSeconds,
  };
  }, 'normal');
}
