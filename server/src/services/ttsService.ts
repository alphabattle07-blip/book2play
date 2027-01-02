import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { env, WORKER_DIR } from '../config/env.js';
import { PlannedChapterStoryboard } from '../illustrations/scenePlanner.js';
import {
  AssetAccessPolicy,
  computeAudioContentHash,
  findReusableChapterAssetByTextHash,
  findVerifiedAsset,
  getCurrentConfigVersion,
  hasRoboticFallbackAudio,
  markAssetStatus,
  persistAndRegisterAsset,
  PIPELINE_PROMPT_VERSION,
  resolveVideoNarratorVoice,
} from './assetRegistryService.js';
import {
  materializeObjectToLocalFile,
  putObjectFromFile,
  readObjectBuffer,
  sanitizeSegment,
  verifyObjectExists,
} from './storageService.js';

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
  narratorVoice?: string,
): Promise<AudioGenerationResult> {
  const effectiveVoice = resolveVideoNarratorVoice(narratorVoice);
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
        'edge-tts',
        '--voice-mode',
        'single',
        '--narrator-voice',
        effectiveVoice,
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

/**
 * Checks Neon + persistent object storage BEFORE generating chapter narration audio:
 * - If a verified READY CHAPTER_AUDIO asset exists and every scene WAV file exists in storage,
 *   materializes the scene WAVs locally and reuses them with ZERO TTS calls!
 * - Otherwise generates narration audio, immediately persists every scene WAV + manifest to
 *   persistent object storage, verifies retrievability, and registers CHAPTER_AUDIO as READY in Neon.
 */
export async function getOrGenerateChapterAudio(params: {
  bookId: string;
  chapterId: string;
  chapterOrder?: number;
  chapterTextHash?: string | null;
  storyboard: PlannedChapterStoryboard;
  workDir: string;
  narratorVoice?: string;
  configVersion?: string;
  accessPolicy?: AssetAccessPolicy;
  requestingUserId?: string | null;
}): Promise<{
  audioResult: AudioGenerationResult;
  audioAssetId: string;
  audioContentHash: string;
  reused: boolean;
}> {
  const effectiveVoice = resolveVideoNarratorVoice(params.narratorVoice);
  const configVersion = params.configVersion || getCurrentConfigVersion();
  const allowShared = params.accessPolicy ? params.accessPolicy.reusePermitted : true;
  const reqUserId = params.requestingUserId ?? params.accessPolicy?.ownerUserId ?? null;
  const audioContentHash = computeAudioContentHash({
    storyboard: params.storyboard,
    voiceMode: 'single',
    narratorVoice: effectiveVoice,
    ttsProvider: 'edge-tts',
  });

  const narrationDir = path.join(params.workDir, 'narration');
  await fs.mkdir(narrationDir, { recursive: true });
  const audioManifestPath = path.join(narrationDir, 'audio_manifest.json');

  // 1. Check Neon + verify manifest & every referenced scene WAV file exist in persistent storage
  let existing = await findVerifiedAsset({
    assetType: 'CHAPTER_AUDIO',
    bookId: params.bookId,
    chapterId: params.chapterId,
    contentHash: audioContentHash,
    configVersion,
    minBytes: 50,
    requestingUserId: reqUserId,
    allowCrossUserShared: allowShared,
  });

  // 1b. Cross-edition / cross-user reuse by normalized chapter text hash (ONLY when reuse is permitted!)
  if (!existing.hit && allowShared && params.chapterTextHash) {
    existing = await findReusableChapterAssetByTextHash({
      assetType: 'CHAPTER_AUDIO',
      chapterTextHash: params.chapterTextHash,
      configVersion,
      requestingUserId: reqUserId,
      allowCrossUserShared: true,
    });
  }

  if (existing.hit && hasRoboticFallbackAudio(existing.asset)) {
    console.warn(
      `[ttsService] Replacing legacy robotic fallback CHAPTER_AUDIO id=${existing.asset.id} with clean neural voice (${effectiveVoice}).`,
    );
    await markAssetStatus(existing.asset.id, 'INVALID');
    existing = { hit: false, missingDetected: false };
  }

  if (existing.hit) {
    try {
      const manifestBuf = await readObjectBuffer(
        existing.asset.storageKey,
        existing.asset.storageProvider,
        existing.asset.storageBucket,
      );
      const manifestJson = JSON.parse(manifestBuf.toString('utf-8')) as AudioGenerationResult & {
        sceneStorageKeys?: Array<{ sceneNumber: number; storageKey: string }>;
      };

      const sceneKeys = manifestJson.sceneStorageKeys || [];
      let allScenesValid = sceneKeys.length === params.storyboard.scenes.length && sceneKeys.length > 0;

      if (allScenesValid) {
        for (const entry of sceneKeys) {
          const exists = await verifyObjectExists(
            entry.storageKey,
            existing.asset.storageProvider,
            existing.asset.storageBucket,
            1000,
          );
          if (!exists.exists) {
            allScenesValid = false;
            break;
          }
        }
      }

      if (allScenesValid) {
        const remappedScenes: SceneAudioTrack[] = [];
        for (const scene of manifestJson.scenes) {
          const entry = sceneKeys.find((k) => k.sceneNumber === scene.sceneNumber);
          if (!entry) throw new Error(`Missing storage key for scene ${scene.sceneNumber}`);
          const localWav = path.join(narrationDir, `scene_${scene.sceneNumber}.wav`);
          await materializeObjectToLocalFile(
            entry.storageKey,
            localWav,
            existing.asset.storageProvider,
            existing.asset.storageBucket,
          );
          remappedScenes.push({
            ...scene,
            audioPath: localWav,
          });
        }

        const reusedResult: AudioGenerationResult = {
          providerUsed: manifestJson.providerUsed,
          narrationDir,
          audioManifestPath,
          totalDurationSeconds: manifestJson.totalDurationSeconds,
          scenes: remappedScenes,
        };
        await fs.writeFile(audioManifestPath, JSON.stringify(reusedResult, null, 2), 'utf-8');

        return {
          audioResult: reusedResult,
          audioAssetId: existing.asset.id,
          audioContentHash,
          reused: true,
        };
      }

      // One or more scene WAVs missing from storage — mark DB record MISSING and regenerate audio only
      console.warn(
        `[ttsService] Scene audio files missing for CHAPTER_AUDIO id=${existing.asset.id}. Marking MISSING and regenerating audio.`,
      );
      await markAssetStatus(existing.asset.id, 'MISSING');
    } catch (err) {
      console.warn('[ttsService] Failed to restore cached CHAPTER_AUDIO; regenerating:', err);
      await markAssetStatus(existing.asset.id, 'MISSING');
    }
  }

  // 2. Generate fresh audio & persist every scene WAV + audio manifest immediately to object storage + Neon
  const audioResult = await generateMultiVoiceAudio(
    params.storyboard,
    params.workDir,
    effectiveVoice,
  );

  const bookSeg = sanitizeSegment(params.bookId);
  const chapterSeg = sanitizeSegment(params.chapterId);
  const hashShort = audioContentHash.slice(0, 16);
  const baseKey = `audio/${bookSeg}/${chapterSeg}/${hashShort}`;

  const sceneStorageKeys: Array<{ sceneNumber: number; storageKey: string; sizeBytes: number }> = [];
  for (const scene of audioResult.scenes) {
    const key = `${baseKey}/scene_${scene.sceneNumber}.wav`;
    const uploaded = await putObjectFromFile(key, scene.audioPath, 'audio/wav');
    sceneStorageKeys.push({
      sceneNumber: scene.sceneNumber,
      storageKey: uploaded.storageKey,
      sizeBytes: uploaded.sizeBytes,
    });
  }

  const manifestPayload = {
    ...audioResult,
    sceneStorageKeys,
  };
  const manifestBuffer = Buffer.from(JSON.stringify(manifestPayload, null, 2), 'utf-8');
  const manifestStorageKey = `${baseKey}/audio_manifest.json`;

  const { asset } = await persistAndRegisterAsset({
    bookId: params.bookId,
    chapterId: params.chapterId,
    chapterOrder: params.chapterOrder ?? null,
    assetType: 'CHAPTER_AUDIO',
    contentHash: audioContentHash,
    chapterTextHash: params.chapterTextHash ?? null,
    configVersion,
    promptVersion: PIPELINE_PROMPT_VERSION,
    modelName: `${audioResult.providerUsed}:${effectiveVoice}`,
    storageKey: manifestStorageKey,
    contentType: 'application/json',
    fileFormat: 'wav+json',
    buffer: manifestBuffer,
    durationSeconds: audioResult.totalDurationSeconds,
    audioCodec: 'pcm_s16le',
    accessPolicy: params.accessPolicy,
    metadataJson: {
      providerUsed: audioResult.providerUsed,
      voiceMode: 'single',
      narratorVoice: effectiveVoice,
      sceneCount: audioResult.scenes.length,
      sceneStorageKeys,
    },
  });

  return {
    audioResult,
    audioAssetId: asset.id,
    audioContentHash,
    reused: false,
  };
}
