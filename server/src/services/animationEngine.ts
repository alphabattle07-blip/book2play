import { Resvg } from '@resvg/resvg-js';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env, WORKER_DIR } from '../config/env.js';
import { composeModularCharacterSvg } from '../illustrations/characterComposer.js';
import { MODULAR_CHARACTER_PROFILES } from '../illustrations/characterProfiles.js';
import {
  EditorialAccentColor,
  PlannedChapterStoryboard,
  SceneLayerSpec,
  VisualBeatPlan,
} from '../illustrations/scenePlanner.js';
import { AudioGenerationResult } from './ttsService.js';

export interface RenderedSceneVideo {
  sceneNumber: number;
  videoPath: string;
  durationSeconds: number;
  width: number;
  height: number;
}

export interface AnimationGenerationResult {
  engineUsed: 'book2play-multisource-whiteboard-2d';
  scenesDir: string;
  scenes: RenderedSceneVideo[];
  rasterizedAssetCount: number;
  notes: string[];
}

const EDITORIAL_WASH_BY_ACCENT: Record<EditorialAccentColor, string> = {
  amber: '#F5D4A3',
  blue: '#C7E2F7',
  crimson: '#F4C7C3',
  emerald: '#C6E7D2',
};

/**
 * Applies NotebookLM-inspired selective editorial marker color wash to B&W SVGs:
 * charcoal ink (#1E242B) stays crisp while subtle fill regions get a soft accent watercolor wash.
 */
function tintSvgWithEditorialAccent(svgString: string, accent: EditorialAccentColor): string {
  const wash = EDITORIAL_WASH_BY_ACCENT[accent] || '#F5D4A3';
  return svgString
    .replace(/#111111/gi, '#1E242B')
    .replace(/#EFEFEF/gi, wash)
    .replace(/#F2F2F2/gi, wash);
}

function rasterizeSvgToPng(svgString: string, targetWidth: number): Buffer {
  const resvg = new Resvg(svgString, {
    fitTo: { mode: 'width', value: targetWidth },
    background: 'rgba(255, 255, 255, 0)',
  });
  const rendered = resvg.render();
  return rendered.asPng();
}

interface RasterizedLayerPayload extends SceneLayerSpec {
  pngPath: string;
  talkPngPath?: string;
  blinkPngPath?: string;
  altStepPngPath?: string;
}

/**
 * Rasterizes ONLY the specific assets selected for this chapter (never loads the whole library)
 * using @resvg/resvg-js, then invokes the Python 2D whiteboard compositor to render smooth
 * 24fps 1280x720 scenes with all supported animation actions & audio lip-sync.
 */
export async function generateWhiteboardAnimation(
  storyboard: PlannedChapterStoryboard,
  audioResult: AudioGenerationResult,
  workDir: string,
  onRenderProgress?: (renderPercent: number) => void,
): Promise<AnimationGenerationResult> {
  const scenesDir = path.join(workDir, 'scenes');
  const rasterDir = path.join(workDir, 'raster_assets');
  await fs.mkdir(scenesDir, { recursive: true });
  await fs.mkdir(rasterDir, { recursive: true });

  const profileMap = new Map(MODULAR_CHARACTER_PROFILES.map((p) => [p.characterId, p]));
  const rasterizedScenes: Array<{
    sceneNumber: number;
    title: string;
    cameraDirection: string;
    sceneTransition: string;
    visualBeat: VisualBeatPlan;
    layers: RasterizedLayerPayload[];
  }> = [];

  let rasterizedAssetCount = 0;

  for (const scene of storyboard.scenes) {
    const readyLayers: RasterizedLayerPayload[] = [];
    const accent = scene.visualBeat?.accentColor || 'amber';

    for (const layer of scene.layers) {
      if (layer.role === 'character' && layer.characterId && profileMap.has(layer.characterId)) {
        const prof = profileMap.get(layer.characterId)!;
        const pose = layer.pose || 'standing';
        const expression = layer.expression || 'neutral';
        const facing = layer.facing || 'right';

        // Render 4 modular character animation frames tinted cleanly with selective editorial accent
        const idlePath = path.join(rasterDir, `${layer.layerId}_idle.png`);
        const talkPath = path.join(rasterDir, `${layer.layerId}_talk.png`);
        const blinkPath = path.join(rasterDir, `${layer.layerId}_blink.png`);
        const stepPath = path.join(rasterDir, `${layer.layerId}_step.png`);

        await fs.writeFile(
          idlePath,
          rasterizeSvgToPng(
            tintSvgWithEditorialAccent(
              composeModularCharacterSvg(prof, { pose, expression, facing, mouthOpen: false, blink: false, stepPhase: 0 }),
              accent,
            ),
            340,
          ),
        );
        await fs.writeFile(
          talkPath,
          rasterizeSvgToPng(
            tintSvgWithEditorialAccent(
              composeModularCharacterSvg(prof, { pose: pose === 'standing' ? 'talking' : pose, expression, facing, mouthOpen: true, blink: false, stepPhase: 1 }),
              accent,
            ),
            340,
          ),
        );
        await fs.writeFile(
          blinkPath,
          rasterizeSvgToPng(
            tintSvgWithEditorialAccent(
              composeModularCharacterSvg(prof, { pose, expression, facing, mouthOpen: false, blink: true, stepPhase: 0 }),
              accent,
            ),
            340,
          ),
        );
        await fs.writeFile(
          stepPath,
          rasterizeSvgToPng(
            tintSvgWithEditorialAccent(
              composeModularCharacterSvg(prof, { pose, expression, facing, mouthOpen: false, blink: false, stepPhase: 1 }),
              accent,
            ),
            340,
          ),
        );
        rasterizedAssetCount += 4;

        readyLayers.push({
          ...layer,
          pngPath: idlePath,
          talkPngPath: talkPath,
          blinkPngPath: blinkPath,
          altStepPngPath: stepPath,
        });
      } else {
        const absSourcePath = path.join(env.assetsDir, layer.localPath);
        const pngOutPath = path.join(rasterDir, `${layer.layerId}_${layer.assetId.toLowerCase()}.png`);

        if (layer.format === 'svg') {
          const svgContent = await fs.readFile(absSourcePath, 'utf-8');
          const tintedSvg = tintSvgWithEditorialAccent(svgContent, accent);
          const pngBytes = rasterizeSvgToPng(tintedSvg, layer.role === 'environment' ? 460 : 320);
          await fs.writeFile(pngOutPath, pngBytes);
        } else {
          await fs.copyFile(absSourcePath, pngOutPath);
        }
        rasterizedAssetCount += 1;

        readyLayers.push({
          ...layer,
          pngPath: pngOutPath,
        });
      }
    }

    rasterizedScenes.push({
      sceneNumber: scene.sceneNumber,
      title: scene.title,
      cameraDirection: scene.cameraDirection,
      sceneTransition: scene.sceneTransition,
      visualBeat: scene.visualBeat,
      layers: readyLayers,
    });
  }

  const renderPlanPath = path.join(workDir, 'whiteboard_render_plan.json');
  const renderResultPath = path.join(scenesDir, 'render_manifest.json');

  await fs.writeFile(
    renderPlanPath,
    JSON.stringify(
      {
        bookTitle: storyboard.bookTitle,
        chapterTitle: storyboard.chapterTitle,
        coreMessage: storyboard.coreMessage,
        creditsLine: storyboard.attribution.creditsLine,
        aspectRatio: env.videoAspectRatio,
        scenes: rasterizedScenes,
      },
      null,
      2,
    ),
    'utf-8',
  );

  const scriptPath = path.join(WORKER_DIR, 'whiteboard_renderer.py');

  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      env.pythonBin,
      [
        scriptPath,
        '--plan',
        renderPlanPath,
        '--audio-manifest',
        audioResult.audioManifestPath,
        '--out-dir',
        scenesDir,
        '--ffmpeg',
        env.ffmpegBin,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    let stdoutBuf = '';
    const stderrChunks: string[] = [];
    let settled = false;

    const timeoutMs = 6 * 60 * 1000; // 6-minute safety watchdog prevents infinite 64% hangs
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new Error('Whiteboard animation render timed out after 6 minutes. Please retry.'));
      }
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf-8');
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() || '';
      for (const line of lines) {
        const m = line.trim().match(/^PROGRESS:\d+\/\d+:(\d+)$/);
        if (m && onRenderProgress) {
          const pct = Math.max(0, Math.min(100, Number(m[1])));
          onRenderProgress(pct);
        }
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrChunks.push(chunk.toString('utf-8'));
      if (stderrChunks.length > 50) {
        stderrChunks.shift();
      }
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Whiteboard animation render failed to start: ${err.message}`));
      }
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const stderrText = stderrChunks.join('').trim();
      if (stderrText) {
        console.log('[animationEngine] whiteboard worker:', stderrText);
      }
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `Whiteboard animation render failed (${signal ? `signal ${signal}` : `exit ${code}`}): ${stderrText || 'Unknown error'}`,
          ),
        );
      }
    });
  });

  const raw = await fs.readFile(renderResultPath, 'utf-8');
  const parsed = JSON.parse(raw) as AnimationGenerationResult;
  return {
    ...parsed,
    rasterizedAssetCount,
  };
}
