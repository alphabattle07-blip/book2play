import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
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
  findExistingChapterJob,
  resolveVideoUrl,
  startChapterAnimation,
} from '../../../services/animationApi';
import { fetchBookDetail } from '../../../services/booksApi';

type ViewMode = 'read' | 'play';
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
  const { bookId, chapterId, mode, customTitle, customContent } = useLocalSearchParams<{
    bookId: string;
    chapterId: string;
    mode?: string;
    customTitle?: string;
    customContent?: string;
  }>();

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

  const [viewMode, setViewMode] = useState<ViewMode>(mode === 'play' ? 'play' : 'read');
  const [fontSize, setFontSize] = useState<number>(16.5);

  const [job, setJob] = useState<AnimationJobResponse | null>(null);
  const [starting, setStarting] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<LearningTab>('overview');

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const consecutivePollErrorsRef = useRef<number>(0);
  const appStateRef = useRef<string>(AppState.currentState || 'active');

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
      if (!mounted) return;

      if (customContent && customContent.trim().length > 0) {
        const words = customContent.trim().split(/\s+/).filter(Boolean);
        setBook(
          detail || {
            id: bookId,
            title: 'Custom Chapter Notes',
            author: 'Your Library',
            category: 'Notes',
            synopsis: '',
            coverBg: colors.navy,
            coverAccent: colors.brandGreen,
            textColor: colors.white,
            source: 'open-library-catalog',
            hasFullText: true,
          },
        );
        setChapter({
          id: chapterId || 'custom-notes',
          number: 1,
          title: customTitle || 'Chapter Notes',
          wordCount: words.length,
          estimatedReadMinutes: Math.max(1, Math.round(words.length / 220)),
          estimatedPlayMinutes: 1,
          preview: customContent.slice(0, 140),
          content: customContent,
        });
        setLoadingBook(false);
        return;
      }

      if (detail) {
        setBook(detail);
        const foundChapter =
          detail.chapters?.find((c) => c.id === chapterId) || detail.chapters?.[0] || null;
        setChapter(foundChapter);
      }
      setLoadingBook(false);
    };
    load();
    return () => {
      mounted = false;
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [bookId, chapterId, customContent, customTitle]);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    activeJobIdRef.current = null;
    consecutivePollErrorsRef.current = 0;
  };

  const startPollingJob = (jobId: string, currentBook: LibraryBook, currentChapter: BookChapter) => {
    stopPolling();
    activeJobIdRef.current = jobId;
    consecutivePollErrorsRef.current = 0;
    pollRef.current = setInterval(() => {
      if (activeJobIdRef.current) {
        void pollOnce(activeJobIdRef.current, currentBook, currentChapter);
      }
    }, 2500);
  };

  const pollOnce = async (jobId: string, currentBook: LibraryBook, currentChapter: BookChapter) => {
    // Skip network calls while the app is backgrounded; AppState listener resumes immediately on return
    if (appStateRef.current !== 'active') return;
    try {
      const latest = await fetchAnimationJobStatus(jobId);
      consecutivePollErrorsRef.current = 0;
      setReconnecting(false);
      setErrorMsg(null);
      setJob(latest);
      if (latest.status === 'completed' || latest.status === 'failed') {
        stopPolling();
        if (latest.status === 'completed' && latest.result) {
          recordGeneratedPlay({
            bookId: currentBook.id,
            chapterId: currentChapter.id,
            bookTitle: currentBook.title,
            chapterTitle: currentChapter.title,
            videoUrl: latest.result.videoUrl,
            durationSeconds: latest.result.probe?.durationSeconds,
          });
        }
      }
    } catch {
      // Transient Wi-Fi / app-switch drops: keep polling gently so the job seamlessly finishes when Wi-Fi returns!
      consecutivePollErrorsRef.current += 1;
      if (consecutivePollErrorsRef.current >= 2) {
        setReconnecting(true);
      }
    }
  };

  // Auto-attach to an already-completed or currently-running job on the server when opening this chapter
  useEffect(() => {
    if (!book || !chapter || job) return;
    let cancelled = false;
    void (async () => {
      const existing = await findExistingChapterJob(book.id, chapter.id);
      if (cancelled || !existing) return;
      setJob(existing);
      if (existing.status === 'completed' && existing.result) {
        recordGeneratedPlay({
          bookId: book.id,
          chapterId: chapter.id,
          bookTitle: book.title,
          chapterTitle: chapter.title,
          videoUrl: existing.result.videoUrl,
          durationSeconds: existing.result.probe?.durationSeconds,
        });
      } else if (existing.status !== 'failed') {
        startPollingJob(existing.jobId, book, chapter);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [book, chapter]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if (prev !== 'active' && nextState === 'active' && activeJobIdRef.current && book && chapter) {
        consecutivePollErrorsRef.current = 0;
        void pollOnce(activeJobIdRef.current, book, chapter);
      }
    });
    return () => sub.remove();
  }, [book, chapter]);

  const handleGeneratePlay = async () => {
    if (!book || !chapter) return;
    setViewMode('play');
    setErrorMsg(null);
    setReconnecting(false);
    setStarting(true);
    stopPolling();

    // Send up to ~1,200 words to the AI Story Architect so synthesis is fast & focused
    const focusedContent = chapter.content.split(/\s+/).slice(0, 1200).join(' ');

    try {
      const { job: initialJob } = await startChapterAnimation({
        bookId: book.id,
        chapterId: chapter.id,
        bookTitle: book.title,
        chapterTitle: chapter.title,
        chapterContent: focusedContent,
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

      startPollingJob(initialJob.jobId, book, chapter);
    } catch (err: any) {
      setStarting(false);
      setErrorMsg(
        err?.message ||
          'Could not reach Book2Play animation server. Make sure both the backend (`cd server && npm run dev`) and Expo are running on the same Wi-Fi.',
      );
    }
  };

  if (loadingBook) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="small" color={colors.blue} />
          <Text style={styles.muted}>Loading full chapter text...</Text>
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

  const allChapters = book.chapters || [];
  const currentIdx = allChapters.findIndex((c) => c.id === chapter.id);
  const prevChapter = currentIdx > 0 ? allChapters[currentIdx - 1] : null;
  const nextChapter =
    currentIdx >= 0 && currentIdx + 1 < allChapters.length ? allChapters[currentIdx + 1] : null;

  const isGenerating =
    starting ||
    (job !== null && job.status !== 'completed' && job.status !== 'failed');
  const play = job?.status === 'completed' ? job.result?.play : null;
  const paragraphs = chapter.content.split(/\n\n+/).filter((p) => p.trim().length > 0);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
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
        {viewMode === 'read' ? (
          <View style={styles.fontControls}>
            <Pressable
              onPress={() => setFontSize((s) => Math.max(13, s - 1.5))}
              style={styles.fontBtn}
              hitSlop={6}
            >
              <Text style={styles.fontBtnText}>A-</Text>
            </Pressable>
            <Pressable
              onPress={() => setFontSize((s) => Math.min(23, s + 1.5))}
              style={styles.fontBtn}
              hitSlop={6}
            >
              <Text style={styles.fontBtnText}>A+</Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ width: 38 }} />
        )}
      </View>

      {/* Mode Switcher: Read Chapter vs Animated Play */}
      <View style={styles.modeBar}>
        <View style={styles.modeSwitch}>
          <Pressable
            onPress={() => setViewMode('read')}
            style={[styles.modeBtn, viewMode === 'read' && styles.modeBtnActive]}
          >
            <Feather
              name="book-open"
              size={15}
              color={viewMode === 'read' ? colors.navy : colors.textMuted}
            />
            <Text style={[styles.modeText, viewMode === 'read' && styles.modeTextActive]}>
              Read Text
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setViewMode('play')}
            style={[styles.modeBtn, viewMode === 'play' && styles.modeBtnActive]}
          >
            <Feather
              name="film"
              size={15}
              color={viewMode === 'play' ? colors.navy : colors.textMuted}
            />
            <Text style={[styles.modeText, viewMode === 'play' && styles.modeTextActive]}>
              Animated Play
            </Text>
          </Pressable>
        </View>
      </View>

      {viewMode === 'read' ? (
        <ScrollView
          contentContainerStyle={styles.readerContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.readerHeading}>{chapter.title}</Text>
          <Text style={styles.readerMeta}>
            {`${chapter.wordCount.toLocaleString()} words • ${chapter.estimatedReadMinutes} min read`}
          </Text>

          {/* Quick jump banner to turn this exact chapter into an animated play */}
          <Pressable onPress={handleGeneratePlay} style={styles.animateBanner}>
            <View style={styles.animateBannerIcon}>
              <Feather name="play" size={16} color={colors.navy} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.animateBannerTitle}>Prefer to watch instead?</Text>
              <Text style={styles.animateBannerSub}>
                Turn this chapter into a 60–90s hand-drawn animated play
              </Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.blue} />
          </Pressable>

          {/* Full Real Chapter Text */}
          <View style={styles.paragraphsWrap}>
            {paragraphs.map((para, idx) => (
              <Text
                key={idx}
                style={[
                  styles.readerParagraph,
                  { fontSize, lineHeight: Math.round(fontSize * 1.62) },
                ]}
              >
                {para}
              </Text>
            ))}
          </View>

          {/* Prev / Next Chapter Navigation */}
          {prevChapter || nextChapter ? (
            <View style={styles.chapterNavRow}>
              <View style={{ flex: 1 }}>
                {prevChapter ? (
                  <PrimaryButton
                    label={`← Ch. ${prevChapter.number}`}
                    variant="secondary"
                    onPress={() =>
                      router.replace({
                        pathname: '/chapter/[bookId]/[chapterId]',
                        params: { bookId: book.id, chapterId: prevChapter.id, mode: 'read' },
                      })
                    }
                  />
                ) : null}
              </View>
              <View style={{ flex: 1 }}>
                {nextChapter ? (
                  <PrimaryButton
                    label={`Ch. ${nextChapter.number} →`}
                    variant="primary"
                    onPress={() =>
                      router.replace({
                        pathname: '/chapter/[bookId]/[chapterId]',
                        params: { bookId: book.id, chapterId: nextChapter.id, mode: 'read' },
                      })
                    }
                  />
                ) : null}
              </View>
            </View>
          ) : null}
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Animation Stage / Video Player */}
          {job?.status === 'completed' && videoUri ? (
            <View
              style={[
                styles.videoFrame,
                (job.result?.probe?.height || 1280) > (job.result?.probe?.width || 720)
                  ? styles.videoFrameVertical
                  : styles.videoFrameLandscape,
              ]}
            >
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
                  ? 'You can switch to Read Text while our background queue renders your 60–90s video.'
                  : 'Transform this chapter into a 60–90s black-and-white hand-drawn play with narrator + character voices, 3 lessons, 5 practical actions, and a 7-day plan.'}
              </Text>

              {isGenerating && job ? (
                <View style={styles.progressWrap}>
                  <View style={styles.progressTrack}>
                    <View
                      style={[styles.progressFill, { width: `${Math.max(8, job.progress)}%` }]}
                    />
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

              {reconnecting && isGenerating ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>
                    Reconnecting to server… Your video is still rendering in the background.
                  </Text>
                  <PrimaryButton
                    label="Check Status Now"
                    variant="secondary"
                    onPress={() => {
                      if (job?.jobId && book && chapter) {
                        void pollOnce(job.jobId, book, chapter);
                      }
                    }}
                  />
                </View>
              ) : null}

              {errorMsg || job?.status === 'failed' ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{errorMsg || job?.error}</Text>
                  <Text style={styles.errorHint}>
                    Make sure your phone &amp; Mac are on the same Wi-Fi and the server is running
                    (`npm run server`).
                  </Text>
                  <PrimaryButton
                    label="Retry"
                    variant="secondary"
                    onPress={handleGeneratePlay}
                  />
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
                      <Text style={[styles.tabText, active && styles.tabTextActive]}>
                        {t.label}
                      </Text>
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
                        <Text style={[styles.checkText, done && styles.checkTextDone]}>
                          {action}
                        </Text>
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
                          <Text style={styles.dayHeading}>
                            {`Day ${entry.day}: ${entry.title}`}
                          </Text>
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
        </ScrollView>
      )}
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
    fontSize: 11,
    fontWeight: '700',
    color: colors.blue,
    textTransform: 'uppercase',
  },
  topChapter: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  fontControls: {
    flexDirection: 'row',
    gap: 4,
  },
  fontBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: colors.surface,
  },
  fontBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.navy,
  },
  modeBar: {
    paddingHorizontal: spacing.xl,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    padding: 4,
    gap: 4,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 6,
  },
  modeBtnActive: {
    backgroundColor: colors.white,
    shadowColor: '#032330',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  modeText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textMuted,
  },
  modeTextActive: {
    color: colors.navy,
    fontWeight: '700',
  },
  readerContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 20,
    paddingBottom: 42,
  },
  readerHeading: {
    ...typography.h1,
    marginBottom: 6,
  },
  readerMeta: {
    ...typography.caption,
    marginBottom: 16,
  },
  animateBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.blueSoft,
    borderRadius: radii.md,
    padding: 12,
    marginBottom: 22,
  },
  animateBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  animateBannerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.navy,
  },
  animateBannerSub: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  paragraphsWrap: {
    gap: 16,
    marginBottom: 28,
  },
  readerParagraph: {
    color: colors.textPrimary,
    fontFamily: 'Georgia',
  },
  chapterNavRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 18,
    paddingBottom: 40,
    gap: 16,
  },
  videoFrame: {
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: '#FAF8F3',
    borderWidth: 1.5,
    borderColor: '#D6D1C6',
    alignSelf: 'center',
  },
  videoFrameVertical: {
    width: '86%',
    maxWidth: 340,
    aspectRatio: 9 / 16,
  },
  videoFrameLandscape: {
    width: '100%',
    aspectRatio: 16 / 9,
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
});
