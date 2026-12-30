import { SAMPLE_CHAPTER_INPUT } from '../data/sampleChapter.js';
import { loadCatalogue, registerAssetInCatalogue } from '../illustrations/assetCatalogue.js';
import { resolveVisualRequest } from '../illustrations/assetResolver.js';
import { LICENCE_REGISTRY } from '../illustrations/licenceRegistry.js';
import {
  AnimationJobStatus,
  enqueueChapterAnimationJob,
  getAnimationJob,
} from '../jobs/animationQueue.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log('=== Book2Play Multi-Source Illustration & Animation Prototype ===\n');

  const catalogue = await loadCatalogue();
  console.log(`Loaded Unified Catalogue: ${catalogue.totals.approved} approved assets`);
  console.log('Sources in Catalogue:', catalogue.totals.bySource);
  console.log('');

  // 1. Test natural-language compound search ("Find a businessman standing beside a building")
  const compoundTest = await resolveVisualRequest({
    description: 'businessman standing beside a building',
    category: 'business',
    pose: 'thinking',
    expression: 'thinking',
  });
  console.log('Compound Search Test ("businessman standing beside a building"):');
  console.log('  Selected Source:', compoundTest.record.selectedSource);
  console.log('  Selected Assets:', compoundTest.assets.map((a) => `${a.source}:${a.id} (${a.name})`).join(' + '));
  console.log('  Retrieval Time: ', `${compoundTest.record.retrievalTimeMs}ms`);
  console.log('');

  // 2. Test Missing-Asset Scenario (unmatched obscure visual -> respects IMAGE_GEN_ENABLED)
  const missingQuery = 'hyperbolic tesseract manifold';
  const missingTest = await resolveVisualRequest({
    description: missingQuery,
    category: 'science',
  });
  console.log(`Missing-Asset Test ("${missingQuery}"):`);
  console.log('  Selected Source:', missingTest.record.selectedSource);
  console.log('  Image Gen Needed:', missingTest.record.imageGenerationRequired);
  console.log('  Reason:', missingTest.record.selectionReason);
  console.log('');

  // 3. Test Reuse of a Previously Generated Cached Asset (simulating prior approved generation)
  const cachedDir = path.join(env.assetsDir, 'generated');
  await fs.mkdir(cachedDir, { recursive: true });
  const demoRelPath = path.join('generated', 'ai-cached-demo.svg');
  const demoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="256" height="256"><circle cx="50" cy="50" r="34" fill="#FFFFFF" stroke="#111111" stroke-width="3"/><path d="M50 18 L50 82 M18 50 L82 50" stroke="#111111" stroke-width="2.5"/></svg>`;
  await fs.writeFile(path.join(env.assetsDir, demoRelPath), demoSvg, 'utf-8');
  await registerAssetInCatalogue({
    id: 'AI-CACHED-COMPASS-DEMO',
    name: 'Cached Latent Potential Iceberg',
    source: 'ai_generated',
    category: 'science',
    subcategory: 'generated_fallback',
    description: 'Previously AI-generated latent potential iceberg diagram cached for reuse',
    keywords: ['latent', 'potential', 'iceberg', 'breakthrough', 'threshold'],
    originalTags: ['latent potential iceberg'],
    language: 'en',
    visualStyle: 'black-white-hand-drawn',
    qualityStatus: 'approved',
    format: 'svg',
    localPath: demoRelPath,
    license: LICENCE_REGISTRY.ai_generated.license,
    attribution: LICENCE_REGISTRY.ai_generated.attributionText,
    commercialUseAllowed: true,
  });
  const reuseTest = await resolveVisualRequest({
    description: 'latent potential iceberg threshold',
    category: 'science',
  });
  console.log('Cached AI Asset Reuse Test ("latent potential iceberg threshold"):');
  console.log('  Reused Asset:', reuseTest.assets[0]?.id, '| cacheReused:', reuseTest.record.reusedCachedGeneration);
  console.log('');

  // 4. Full End-to-End Chapter Render Prototype (multi-source + consistent characters + MP4)
  console.log('Starting Full End-to-End Multi-Source Chapter Render...');
  const { job } = await enqueueChapterAnimationJob({
    ...SAMPLE_CHAPTER_INPUT,
    bookId: 'atomic-habits-multisource',
    chapterId: 'chapter-1-prototype',
    extraMissingTestQuery: missingQuery,
  });

  let lastStatus: AnimationJobStatus | null = null;
  let finalJob = (await getAnimationJob(job.jobId))!;
  while (finalJob.status !== 'completed' && finalJob.status !== 'failed') {
    if (finalJob.status !== lastStatus) {
      console.log(`[Job ${finalJob.jobId.slice(0, 8)}] status=${finalJob.status} (${finalJob.progress}%)`);
      lastStatus = finalJob.status;
    }
    await sleep(400);
    finalJob = (await getAnimationJob(job.jobId))!;
  }

  console.log(`[Job ${finalJob.jobId.slice(0, 8)}] status=${finalJob.status} (${finalJob.progress}%)\n`);

  if (finalJob.status !== 'completed' || !finalJob.result) {
    console.error('Prototype FAILED:', finalJob.error);
    process.exit(1);
  }

  const r = finalJob.result;
  console.log('=== PROTOTYPE METRICS & VERIFICATION ===');
  console.log(`1. Existing Asset Fulfillment: ${r.illustrationMetrics?.fulfilledExistingPercent ?? 100}% (${r.illustrationMetrics?.fulfilledFromExistingCount ?? 0}/${r.illustrationMetrics?.totalAssetRequests ?? 0} requests)`);
  console.log(`2. Newly Generated Images:     ${r.illustrationMetrics?.newlyGeneratedCount ?? 0}`);
  console.log(`3. Duplicate Assets in Scene:  ${r.illustrationMetrics?.duplicateAssetIdsInSameScene ?? 0}`);
  console.log(`4. Asset Retrieval Time:       ${r.illustrationMetrics?.totalRetrievalTimeMs ?? 0} ms`);
  console.log(`5. Image-Gen API Cost:         $${(r.usageTotals?.imageEstimatedCostUsd ?? 0).toFixed(4)} (Text LLM cost: $${(r.usageTotals?.textEstimatedCostUsd ?? 0).toFixed(4)})`);
  console.log(`6. Sources Used in Video:      ${JSON.stringify(r.illustrationMetrics?.sourcesBreakdown ?? {})}`);
  console.log(`7. Character Consistency Map:  ${JSON.stringify(r.characterBindings ?? {})}`);
  console.log(`8. Whiteboard Render Time:     ${(r.renderTimeMs / 1000).toFixed(2)}s`);
  console.log(`9. Output MP4:                 ${r.localVideoPath}`);
  console.log(`10. FFprobe Verification:      ${r.probe.width}x${r.probe.height} | ${r.probe.videoCodec}/${r.probe.audioCodec} | ${r.probe.durationSeconds}s (60-90s target: ${r.probe.withinTargetWindow ? 'PASS' : 'OUTSIDE'}) | ${(r.probe.fileSizeBytes / 1024).toFixed(1)} KB`);
  console.log(`11. Attribution Credits:       ${r.attribution?.creditsLine ?? ''}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal prototype error:', err);
  process.exit(1);
});
