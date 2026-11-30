import { SAMPLE_CHAPTER_INPUT } from '../data/sampleChapter.js';
import {
  AnimationJobStatus,
  enqueueChapterAnimationJob,
  getAnimationJob,
} from '../jobs/animationQueue.js';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log('=== Book2Play AI-to-Animation Engine — End-to-End Proof of Concept ===');
  console.log(`Book:    ${SAMPLE_CHAPTER_INPUT.bookTitle}`);
  console.log(`Chapter: ${SAMPLE_CHAPTER_INPUT.chapterTitle}`);
  console.log('');

  const { job } = await enqueueChapterAnimationJob({
    ...SAMPLE_CHAPTER_INPUT,
  });

  let lastStatus: AnimationJobStatus | null = null;
  let finalJob = getAnimationJob(job.jobId)!;

  while (finalJob.status !== 'completed' && finalJob.status !== 'failed') {
    if (finalJob.status !== lastStatus) {
      console.log(`[Job ${finalJob.jobId.slice(0, 8)}] status=${finalJob.status} (${finalJob.progress}%)`);
      lastStatus = finalJob.status;
    }
    await sleep(300);
    finalJob = getAnimationJob(job.jobId)!;
  }

  console.log(`[Job ${finalJob.jobId.slice(0, 8)}] status=${finalJob.status} (${finalJob.progress}%)`);
  console.log('');

  if (finalJob.status !== 'completed' || !finalJob.result) {
    console.error('PoC Pipeline FAILED:', finalJob.error || 'Unknown error');
    process.exit(1);
  }

  const { probe, localVideoPath, videoUrl, animationEngineUsed, ttsProviderUsed, limitations, play } =
    finalJob.result;

  console.log('--- PoC COMPLETED SUCCESSFULLY ---');
  console.log(`AI Provider:      ${finalJob.result.providerUsed}`);
  console.log(`Animation Engine: ${animationEngineUsed}`);
  console.log(`TTS Provider:     ${ttsProviderUsed}`);
  console.log(`Output MP4:       ${localVideoPath}`);
  console.log(`Video URL:        ${videoUrl}`);
  console.log(
    `FFprobe Specs:    ${probe.width}x${probe.height} | video=${probe.videoCodec} | audio=${probe.audioCodec}`,
  );
  console.log(
    `Actual Duration:  ${probe.durationSeconds}s (target 60-90s: ${probe.withinTargetWindow ? 'PASS' : 'OUTSIDE WINDOW'})`,
  );
  console.log(`File Size:        ${(probe.fileSizeBytes / 1024).toFixed(1)} KB`);
  console.log(`Adapter Notes:    ${limitations.length} fallback/limitation notes recorded`);
  console.log(`Lessons Count:    ${play.importantLessons.length}`);
  console.log(`Actions Count:    ${play.practicalActions.length}`);
  console.log(`7-Day Plan Days:  ${play.sevenDayPlan.length}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal PoC error:', err);
  process.exit(1);
});
