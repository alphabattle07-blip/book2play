import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { colors, radii, spacing, typography } from '../../../constants/theme';
import { useOnboarding } from '../../../context/OnboardingContext';
import { BookChapter, LibraryBook } from '../../../data/publicLibraryData';
import {
  AnimationJobResponse,
  fetchAnimationJobStatus,
  resolveVideoUrl,
  startChapterAnimation,
} from '../../../services/animationApi';
import { fetchBookDetail } from '../../../services/booksApi';

type LearningTab = 'overview' | 'lessons' | 'actions' | 'plan';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Queued for animation...',
  analyzing: 'AI analyzing chapter & writing story...',
  generating_audio: 'Recording narrator & character voices...',
  generating_animation: 'Drawing B&W 2D hand-drawn scenes...',
  processing_video: 'Syncing audio & encoding MP4 via FFmpeg...',
  uploading: 'Finalizing storage & stream URL...',
  completed: 'Animated play ready!',
  failed: 'Generation failed',
};

export default function ChapterPlayScreen() {
  const { bookId, chapterId } = useLocalSearchParams<{ bookId: string; chapterId: string }>();
  const {
    completedActions,
    toggleActionDone,
    completedPlanDays,
    togglePlanDayDone,
    recordGeneratedPlay,
  } = useOnboarding();

  const [book, setBook] = useState<LibraryBook | null>(null);
  const [chapter, setChapter] = useState<BookChapter | null>(null);
  const [loadingBook, setLoadingBook] = useState(true);

  const [job, setJob] = useState<AnimationJobResponse | null>(null);
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<LearningTab>('overview');
  const [showSourceText, setShowSourceText] = useState(false);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const videoUri = job?.result?.videoUrl ? resolveVideoUrl(job.result.videoUrl) : null;
  const player = useVideoPlayer(videoUri, (instance) => {
    instance.loop = false;
  });

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!bookId) return;
      setLoadingBook(true);
      const detail = await fetchBookDetail(bookId);
      if (mounted && detail) {
        setBook(detail);
        const foundChapter =
          detail.chapters?.find((c) => c.id === chapterId) || detail.chapters?.[0] || null;
        setChapter(foundChapter);
      }
      if (mounted) setLoadingBook(false);
    };
    load();
    return () => {
      mounted = false;
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [bookId, chapterId]);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const handleGeneratePlay = async () => {
    if (!book || !chapter) return;
    setErrorMsg(null);
    setStarting(true);
    stopPolling();

    try {
      const { job: initialJob } = await startChapterAnimation({
        bookId: book.id,
        chapterId: chapter.id,
        bookTitle: book.title,
        chapterTitle: chapter.title,
        chapterContent: chapter.content,
      });
      setJob(initialJob);
      setStarting(false);

      if (initialJob.status === 'completed' && initialJob.result) {
        recordGeneratedPlay({
          bookId: book.id,
          chapterId: chapter.id,
          bookTitle: book.title,
          chapterTitle: chapter.title,
          videoUrl: initialJob.result.videoUrl,
          durationSeconds: initialJob.result.probe?.durationSeconds,
        });
        return;
      }

      pollRef.current = setInterval(async () => {
        try {
          const latest = await fetchAnimationJobStatus(initialJob.jobId);
          setJob(latest);
          if (latest.status === 'completed' || latest.status === 'failed') {
            stopPolling();
            if (latest.status === 'completed' && latest.result) {
              recordGeneratedPlay({
                bookId: book.id,
                chapterId: chapter.id,
                bookTitle: book.title,
                chapterTitle: chapter.title,
                videoUrl: latest.result.videoUrl,
                durationSeconds: latest.result.probe?.durationSeconds,
              });
            }
          }
        } catch (pollErr: any) {
          stopPolling();
          setErrorMsg(pollErr?.message || 'Lost connection while polling generation job.');
        }
      }, 1500);
    } catch (err: any) {
      setStarting(false);
      setErrorMsg(
        err?.message ||
          'Could not reach Book2Play animation server (make sure `cd server && npm run dev` is running on port 4100).',
      );
    }
  };

  if (loadingBook) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="small" color={colors.blue} />
          <Text style={styles.muted}>Preparing chapter...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!book || !chapter) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text style={styles.errorTitle}>Chapter not found</Text>
          <PrimaryButton label="Back" variant="secondary" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  const isGenerating =
    starting ||
    (job !== null && job.status !== 'completed' && job.status !== 'failed');
  const play = job?.status === 'completed' ? job.result?.play : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn} hitSlop={8}>
          <Feather name="arrow-left" size={20} color={colors.navy} />
        </Pressable>
        <View style={styles.topTitleWrap}>
          <Text style={styles.topBook} numberOfLines={1}>
            {book.title}
          </Text>
          <Text style={styles.topChapter} numberOfLines={1}>
            {chapter.title}
          </Text>
        </View>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Animation Stage / Video Player */}
        {job?.status === 'completed' && videoUri ? (
          <View style={styles.videoFrame}>
            <VideoView
              player={player}
              style={styles.video}
              nativeControls
              contentFit="contain"
            />
          </View>
        ) : (
          <View style={styles.stageCard}>
            <View style={styles.stageIconCircle}>
              {isGenerating ? (
                <ActivityIndicator size="small" color={colors.navy} />
              ) : (
                <Feather name="film" size={26} color={colors.navy} />
              )}
            </View>

            <Text style={styles.stageTitle}>
              {isGenerating
                ? STATUS_LABELS[job?.status || 'pending']
                : 'Hand-Drawn 2D Animated Play'}
            </Text>

            <Text style={styles.stageDesc}>
              {isGenerating
                ? 'You can leave this screen — our background queue keeps rendering your 60–90s video.'
                : 'Transform this chapter into a 60–90s black-and-white hand-drawn play with narrator + character voices, 3 lessons, 5 practical actions, and a 7-day plan.'}
            </Text>

            {isGenerating && job ? (
              <View style={styles.progressWrap}>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${Math.max(8, job.progress)}%` }]} />
                </View>
                <Text style={styles.progressLabel}>{`${job.progress}% • ${job.status}`}</Text>
              </View>
            ) : (
              <View style={{ width: '100%' }}>
                <PrimaryButton
                  label="Generate Animated Play"
                  variant="primary"
                  leftIcon={<Feather name="play" size={16} color={colors.navy} />}
                  onPress={handleGeneratePlay}
                />
              </View>
            )}

            {errorMsg || job?.status === 'failed' ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{errorMsg || job?.error}</Text>
                <Text style={styles.errorHint}>
                  Tip: Start the local animation backend with `cd server &amp;&amp; npm run dev` (or
                  set `EXPO_PUBLIC_ANIMATION_API_URL` to your machine&apos;s LAN IP on a physical
                  phone).
                </Text>
              </View>
            ) : null}
          </View>
        )}

        {/* Interactive Learning Tabs once play is generated */}
        {play ? (
          <View style={styles.learningWrap}>
            <View style={styles.tabRow}>
              {(
                [
                  { id: 'overview', label: 'Overview' },
                  { id: 'lessons', label: '3 Lessons' },
                  { id: 'actions', label: '5 Actions' },
                  { id: 'plan', label: '7-Day Plan' },
                ] as const
              ).map((t) => {
                const active = activeTab === t.id;
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => setActiveTab(t.id)}
                    style={[styles.tabPill, active && styles.tabPillActive]}
                  >
                    <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {activeTab === 'overview' && (
              <View style={styles.panelStack}>
                <View style={styles.blueCallout}>
                  <Text style={styles.calloutLabel}>CORE MESSAGE</Text>
                  <Text style={styles.calloutText}>{play.coreMessage}</Text>
                </View>
                <View style={styles.panel}>
                  <Text style={styles.panelTitle}>Chapter Explanation</Text>
                  <Text style={styles.bodyText}>{play.chapterExplanation}</Text>
                </View>
              </View>
            )}

            {activeTab === 'lessons' && (
              <View style={styles.panelStack}>
                {play.importantLessons.map((lesson, idx) => (
                  <View key={idx} style={styles.lessonCard}>
                    <View style={styles.lessonNum}>
                      <Text style={styles.lessonNumText}>{idx + 1}</Text>
                    </View>
                    <Text style={styles.lessonText}>{lesson}</Text>
                  </View>
                ))}
              </View>
            )}

            {activeTab === 'actions' && (
              <View style={styles.panelStack}>
                {play.practicalActions.map((action, idx) => {
                  const key = `${book.id}:${chapter.id}:action:${idx}`;
                  const done = Boolean(completedActions[key]);
                  return (
                    <Pressable
                      key={key}
                      onPress={() => toggleActionDone(key)}
                      style={[styles.checkCard, done && styles.checkCardDone]}
                    >
                      <View style={[styles.checkbox, done && styles.checkboxDone]}>
                        {done ? <Feather name="check" size={14} color={colors.white} /> : null}
                      </View>
                      <Text style={[styles.checkText, done && styles.checkTextDone]}>{action}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {activeTab === 'plan' && (
              <View style={styles.panelStack}>
                {play.sevenDayPlan.map((entry) => {
                  const key = `${book.id}:${chapter.id}:day:${entry.day}`;
                  const done = Boolean(completedPlanDays[key]);
                  return (
                    <Pressable
                      key={key}
                      onPress={() => togglePlanDayDone(key)}
                      style={[styles.checkCard, done && styles.checkCardDone]}
                    >
                      <View style={[styles.checkbox, done && styles.checkboxDone]}>
                        {done ? <Feather name="check" size={14} color={colors.white} /> : null}
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.dayHeading}>{`Day ${entry.day}: ${entry.title}`}</Text>
                        <Text style={[styles.bodyText, done && styles.checkTextDone]}>
                          {entry.task}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        ) : null}

        {/* Source Chapter Excerpt (Collapsible so user can inspect the real public-domain text) */}
        <Pressable
          onPress={() => setShowSourceText((v) => !v)}
          style={styles.sourceToggle}
        >
          <Text style={styles.sourceToggleText}>
            {showSourceText ? 'Hide Original Chapter Text' : 'Read Original Public-Domain Excerpt'}
          </Text>
          <Feather
            name={showSourceText ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={colors.navy}
          />
        </Pressable>

        {showSourceText ? (
          <View style={styles.sourceCard}>
            <Text style={styles.sourceBody}>{chapter.content}</Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.white,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: 12,
  },
  muted: {
    ...typography.body,
    color: colors.textMuted,
  },
  errorTitle: {
    ...typography.h2,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: spacing.xl,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitleWrap: {
    flex: 1,
    alignItems: 'center',
  },
  topBook: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.blue,
    textTransform: 'uppercase',
  },
  topChapter: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 18,
    paddingBottom: 40,
    gap: 16,
  },
  videoFrame: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.navy,
  },
  video: {
    width: '100%',
    height: '100%',
  },
  stageCard: {
    backgroundColor: colors.surfaceCard,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 20,
    alignItems: 'center',
    gap: 12,
  },
  stageIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageTitle: {
    ...typography.h2,
    fontSize: 19,
    textAlign: 'center',
  },
  stageDesc: {
    ...typography.body,
    fontSize: 14,
    textAlign: 'center',
    color: colors.textMuted,
  },
  progressWrap: {
    width: '100%',
    gap: 6,
  },
  progressTrack: {
    width: '100%',
    height: 7,
    backgroundColor: colors.progressTrack,
    borderRadius: radii.full,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.brandGreen,
  },
  progressLabel: {
    ...typography.caption,
    textAlign: 'center',
    fontWeight: '600',
  },
  errorBox: {
    width: '100%',
    backgroundColor: '#FEF2F2',
    borderRadius: radii.sm,
    padding: 12,
    gap: 6,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#B91C1C',
  },
  errorHint: {
    fontSize: 12,
    color: '#7F1D1D',
    lineHeight: 17,
  },
  learningWrap: {
    gap: 14,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 6,
  },
  tabPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  tabPillActive: {
    backgroundColor: colors.navy,
  },
  tabText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  tabTextActive: {
    color: colors.white,
  },
  panelStack: {
    gap: 10,
  },
  blueCallout: {
    backgroundColor: colors.blueSoft,
    borderRadius: radii.md,
    padding: 16,
    gap: 4,
  },
  calloutLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.blue,
    letterSpacing: 0.6,
  },
  calloutText: {
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '700',
    color: colors.navy,
  },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 16,
    gap: 6,
  },
  panelTitle: {
    ...typography.stepLabel,
    textTransform: 'uppercase',
  },
  bodyText: {
    ...typography.body,
    fontSize: 14.5,
  },
  lessonCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 14,
  },
  lessonNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.brandGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lessonNumText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.navy,
  },
  lessonText: {
    ...typography.body,
    flex: 1,
    color: colors.textPrimary,
    fontWeight: '500',
  },
  checkCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 14,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  checkCardDone: {
    backgroundColor: colors.blueSelectedBg,
    borderColor: colors.blue,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxDone: {
    backgroundColor: colors.blue,
    borderColor: colors.blue,
  },
  checkText: {
    ...typography.body,
    flex: 1,
    color: colors.textPrimary,
  },
  checkTextDone: {
    textDecorationLine: 'line-through',
    opacity: 0.7,
  },
  dayHeading: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  sourceToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  sourceToggleText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.navy,
  },
  sourceCard: {
    backgroundColor: colors.surfaceCard,
    borderRadius: radii.md,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  sourceBody: {
    ...typography.body,
    fontSize: 14,
    lineHeight: 22,
  },
});
