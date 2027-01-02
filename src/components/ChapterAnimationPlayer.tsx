import React, { useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { radii, spacing, ThemeColors, typography } from '../constants/theme';
import { useOnboarding } from '../context/OnboardingContext';
import { useTheme } from '../context/ThemeContext';
import { AnimationJobResponse, resolveVideoUrl } from '../services/animationApi';
import { DownloadedVideoRecord } from '../services/videoDownloadService';
import { VideoDownloadBar } from './VideoDownloadBar';

interface ChapterAnimationPlayerProps {
  job: AnimationJobResponse | null;
}

const STATUS_LABELS: Record<string, string> = {
  pending: 'Processing...',
  analyzing: 'Working on it...',
  generating_audio: 'Getting things ready...',
  generating_animation: 'Almost there...',
  processing_video: 'Finishing up...',
  uploading: 'Just a moment...',
  completed: 'Done!',
  failed: 'Something went wrong',
};

export function ChapterAnimationPlayer({ job }: ChapterAnimationPlayerProps) {
  const { colors } = useTheme();
  const { authToken } = useOnboarding();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [downloadedVideo, setDownloadedVideo] = useState<DownloadedVideoRecord | null>(null);

  const videoUri = job?.result?.videoUrl ? resolveVideoUrl(job.result.videoUrl) : null;
  const playbackUri = downloadedVideo?.localUri || videoUri;
  const player = useVideoPlayer(playbackUri, (instance) => {
    instance.loop = false;
    instance.bufferOptions = {
      preferredForwardBufferDuration: 30,
      minBufferForPlayback: 1.5,
      waitsToMinimizeStalling: true,
      prioritizeTimeOverSizeThreshold: true,
    };
  });

  if (!job) {
    return null;
  }

  if (job.status === 'failed') {
    return (
      <View style={styles.statusCard}>
        <Text style={styles.errorTitle}>Unable to generate animation</Text>
        <Text style={styles.statusText}>{job.error || 'An unexpected error occurred.'}</Text>
      </View>
    );
  }

  if (job.status !== 'completed' || !job.result) {
    return (
      <View style={styles.statusCard}>
        <ActivityIndicator size="small" color={colors.accent} />
        <Text style={styles.statusTitle}>{STATUS_LABELS[job.status] || job.status}</Text>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${job.progress}%` }]} />
        </View>
        <Text style={styles.statusText}>{job.progress}% complete</Text>
      </View>
    );
  }

  const { play } = job.result;

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <View
        style={[
          styles.videoFrame,
          (job.result.probe?.height || 1280) > (job.result.probe?.width || 720)
            ? { width: '86%', maxWidth: 340, aspectRatio: 9 / 16, alignSelf: 'center' }
            : { width: '100%', aspectRatio: 16 / 9 },
        ]}
      >
        <VideoView
          player={player}
          style={styles.video}
          nativeControls
          contentFit="contain"
        />
      </View>

      {videoUri ? (
        <VideoDownloadBar
          kind="chapter"
          bookId={job.bookId}
          chapterId={job.chapterId}
          bookTitle={play.bookTitle}
          title={play.chapterTitle}
          videoUrl={videoUri}
          videoAssetId={job.result.videoAssetId}
          durationSeconds={job.result.probe?.durationSeconds}
          authToken={authToken}
          onDownloadedChange={setDownloadedVideo}
        />
      ) : null}

      <Text style={styles.chapterTitle}>{play.chapterTitle}</Text>
      <Text style={styles.coreMessage}>{play.coreMessage}</Text>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Chapter Explanation</Text>
        <Text style={styles.bodyText}>{play.chapterExplanation}</Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>3 Important Lessons</Text>
        {play.importantLessons.map((lesson, idx) => (
          <Text key={idx} style={styles.listItem}>
            {`${idx + 1}. ${lesson}`}
          </Text>
        ))}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>5 Practical Actions</Text>
        {play.practicalActions.map((action, idx) => (
          <Text key={idx} style={styles.listItem}>
            {`• ${action}`}
          </Text>
        ))}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>7-Day Learning Plan</Text>
        {play.sevenDayPlan.map((entry) => (
          <View key={entry.day} style={styles.dayRow}>
            <Text style={styles.dayLabel}>{`Day ${entry.day}: ${entry.title}`}</Text>
            <Text style={styles.bodyText}>{entry.task}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      padding: spacing.lg,
      gap: spacing.lg,
    },
    videoFrame: {
      borderRadius: radii.lg,
      overflow: 'hidden',
      backgroundColor: '#0B1320',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    video: {
      width: '100%',
      height: '100%',
    },
    chapterTitle: {
      ...typography.h2,
      color: colors.textPrimary,
    },
    coreMessage: {
      ...typography.option,
      color: colors.accent,
    },
    section: {
      backgroundColor: colors.surface,
      borderRadius: radii.md,
      padding: spacing.lg,
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    sectionTitle: {
      ...typography.stepLabel,
      color: colors.textMuted,
      textTransform: 'uppercase',
    },
    bodyText: {
      ...typography.body,
      color: colors.textSecondary,
    },
    listItem: {
      ...typography.body,
      color: colors.textPrimary,
    },
    dayRow: {
      gap: 2,
      paddingTop: 4,
    },
    dayLabel: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    statusCard: {
      backgroundColor: colors.surface,
      borderRadius: radii.md,
      padding: spacing.xl,
      alignItems: 'center',
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    statusTitle: {
      ...typography.option,
      color: colors.textPrimary,
    },
    errorTitle: {
      ...typography.option,
      color: '#EF4444',
    },
    statusText: {
      ...typography.caption,
      color: colors.textMuted,
      textAlign: 'center',
    },
    progressTrack: {
      width: '100%',
      height: 6,
      backgroundColor: colors.progressTrack,
      borderRadius: radii.full,
      overflow: 'hidden',
    },
    progressFill: {
      height: '100%',
      backgroundColor: colors.accent,
    },
  });
