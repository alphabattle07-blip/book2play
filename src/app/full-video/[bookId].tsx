import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { PrimaryButton } from '../../components/PrimaryButton';
import { VideoDownloadBar } from '../../components/VideoDownloadBar';
import { radii, spacing, ThemeColors, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { usePodcastAudio } from '../../context/PodcastAudioContext';
import { useTheme } from '../../context/ThemeContext';
import {
  BookAssetStatusResponse,
  fetchBookAssetStatus,
  fetchFullBookVideo,
  fetchFullBookVideoJob,
  FullBookVideoJobResponse,
  getAnimationApiBase,
  renewMediaAssetUrl,
  resolveVideoUrl,
  retryFullBookVideoGeneration,
  startFullBookVideoGeneration,
} from '../../services/animationApi';
import {
  fetchBookDetail,
  fetchUserBookProgress,
  saveUserChapterProgress,
} from '../../services/booksApi';
import {
  DownloadedVideoRecord,
  getDownloadedVideo,
  getVideoDownloadId,
} from '../../services/videoDownloadService';

const FULL_BOOK_STAGE_LABELS: Record<string, string> = {
  PENDING: 'Processing...',
  CHECKING_ASSETS: 'Loading...',
  GENERATING_CHAPTERS: 'Working on it...',
  ASSEMBLING_FULL_BOOK: 'Almost there...',
  SAVING_FULL_BOOK: 'Finishing up...',
  READY: 'Done!',
  FAILED: 'Paused',
};

const CHAPTER_PILL_LABELS: Record<string, string> = {
  REUSED: 'Ready',
  GENERATED: 'Ready',
  GENERATING: 'Processing',
  PENDING: 'Waiting',
  FAILED: 'Retry',
};

function formatDuration(sec: number): string {
  const total = Math.max(0, Math.round(sec || 0));
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}m ${rem.toString().padStart(2, '0')}s`;
}

export default function FullBookVideoScreen() {
  const { bookId, bookTitle } = useLocalSearchParams<{
    bookId: string;
    bookTitle?: string;
  }>();
  const { authToken } = useOnboarding();
  const { colors, isDark } = useTheme();
  const { pause: pausePodcast } = usePodcastAudio();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [assetStatus, setAssetStatus] = useState<BookAssetStatusResponse | null>(null);
  const [job, setJob] = useState<FullBookVideoJobResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [renewingUrl, setRenewingUrl] = useState(false);
  const [downloadedVideo, setDownloadedVideo] = useState<DownloadedVideoRecord | null>(null);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const appStateRef = useRef<string>(AppState.currentState || 'active');
  const urlRenewalAttemptedRef = useRef<boolean>(false);
  const savedResumeSecondsRef = useRef<number>(0);
  const hasRestoredPositionRef = useRef<boolean>(false);
  const lastSavedSecondsRef = useRef<number>(-1);

  useEffect(() => {
    if (!bookId) return;
    let mounted = true;
    const id = getVideoDownloadId({ kind: 'full_book', bookId });
    void getDownloadedVideo(id).then((rec) => {
      if (mounted) setDownloadedVideo(rec);
    });
    return () => {
      mounted = false;
    };
  }, [bookId]);

  const videoUri =
    job?.status === 'READY' && job.result?.videoUrl
      ? resolveVideoUrl(job.result.videoUrl)
      : null;

  const playbackUri = downloadedVideo?.localUri || videoUri;
  const videoSource = useMemo(() => {
    if (!playbackUri) return null;
    if (playbackUri.startsWith('file://') || playbackUri.startsWith('content://')) {
      return { uri: playbackUri };
    }
    return authToken
      ? { uri: playbackUri, headers: { Authorization: `Bearer ${authToken}` } }
      : { uri: playbackUri };
  }, [playbackUri, authToken]);

  const player = useVideoPlayer(videoSource, (instance) => {
    instance.loop = false;
    instance.bufferOptions = {
      preferredForwardBufferDuration: 30,
      minBufferForPlayback: 1.5,
      waitsToMinimizeStalling: true,
      prioritizeTimeOverSizeThreshold: true,
    };
  });

  useEffect(() => {
    if (!authToken || !bookId) return;
    let mounted = true;
    hasRestoredPositionRef.current = false;
    void fetchUserBookProgress(bookId, authToken).then((items) => {
      if (!mounted) return;
      const match = items.find((p) => p.chapterId === '__full_book__');
      if (match && match.lastPositionSeconds > 1 && !match.completed) {
        savedResumeSecondsRef.current = match.lastPositionSeconds;
      }
    });
    return () => {
      mounted = false;
    };
  }, [authToken, bookId]);

  const persistPlaybackPosition = (completed = false) => {
    if (!authToken || !bookId) return;
    const pos = Math.max(0, Math.floor(player.currentTime || 0));
    if (!completed && Math.abs(pos - lastSavedSecondsRef.current) < 3) return;
    lastSavedSecondsRef.current = pos;
    void saveUserChapterProgress(
      bookId,
      '__full_book__',
      { lastPositionSeconds: completed ? 0 : pos, ...(completed ? { completed: true } : {}) },
      authToken,
    );
  };

  useEffect(() => {
    urlRenewalAttemptedRef.current = false;
    setPlaybackError(null);

    const statusSub = player.addListener('statusChange', ({ status, error }) => {
      if (status === 'readyToPlay') {
        setPlaybackError(null);
        if (!hasRestoredPositionRef.current && savedResumeSecondsRef.current > 1) {
          const target = savedResumeSecondsRef.current;
          const dur = player.duration || 0;
          if (dur === 0 || target < dur - 2) {
            try {
              player.currentTime = target;
            } catch {
              // Best-effort seek
            }
          }
          hasRestoredPositionRef.current = true;
        }
      } else if (status === 'error') {
        const assetId = job?.result?.videoAssetId;
        if (assetId && !urlRenewalAttemptedRef.current) {
          urlRenewalAttemptedRef.current = true;
          setRenewingUrl(true);
          void renewMediaAssetUrl(assetId, authToken).then(async (renewed) => {
            setRenewingUrl(false);
            if (renewed?.playbackUrl) {
              const nextUri = resolveVideoUrl(renewed.playbackUrl);
              try {
                await player.replaceAsync(
                  authToken
                    ? { uri: nextUri, headers: { Authorization: `Bearer ${authToken}` } }
                    : { uri: nextUri },
                );
                return;
              } catch {
                // Fall through to recovery banner
              }
            }
            setPlaybackError(
              'Unable to load video right now. Tap below to try again.',
            );
          });
        } else {
          setPlaybackError(
            'Unable to load video right now. Tap below to try again.',
          );
        }
      }
    });

    const playingSub = player.addListener('playingChange', ({ isPlaying }) => {
      if (isPlaying) {
        pausePodcast();
      } else {
        persistPlaybackPosition(false);
      }
    });

    const endSub = player.addListener('playToEnd', () => {
      persistPlaybackPosition(true);
    });

    return () => {
      persistPlaybackPosition(false);
      statusSub.remove();
      playingSub.remove();
      endSub.remove();
    };
  }, [player, videoUri, job?.result?.videoAssetId, authToken, bookId, pausePodcast]);

  const handleManualReloadVideo = async () => {
    setPlaybackError(null);
    const assetId = job?.result?.videoAssetId;
    if (assetId) {
      setRenewingUrl(true);
      const renewed = await renewMediaAssetUrl(assetId, authToken);
      setRenewingUrl(false);
      if (renewed?.playbackUrl) {
        urlRenewalAttemptedRef.current = false;
        const nextUri = resolveVideoUrl(renewed.playbackUrl);
        await player.replaceAsync(
          authToken
            ? { uri: nextUri, headers: { Authorization: `Bearer ${authToken}` } }
            : { uri: nextUri },
        );
        return;
      }
    }
    await handleStartOrResume(true);
  };

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    activeJobIdRef.current = null;
  };

  const pollOnce = async (jobId: string) => {
    if (appStateRef.current !== 'active') return;
    try {
      const latest = await fetchFullBookVideoJob(jobId);
      setJob(latest);
      if (latest.status === 'READY' || latest.status === 'FAILED') {
        stopPolling();
        if (bookId) {
          const refreshed = await fetchBookAssetStatus(bookId);
          if (refreshed) setAssetStatus(refreshed);
        }
      }
    } catch {
      // Keep polling gently on transient network blips
    }
  };

  const startPolling = (jobId: string) => {
    stopPolling();
    activeJobIdRef.current = jobId;
    pollRef.current = setInterval(() => {
      if (activeJobIdRef.current) {
        void pollOnce(activeJobIdRef.current);
      }
    }, 2500);
  };

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!bookId) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const [statusRes, fullRes] = await Promise.all([
          fetchBookAssetStatus(bookId, getAnimationApiBase(), authToken),
          fetchFullBookVideo(bookId, getAnimationApiBase(), authToken),
        ]);
        if (!mounted) return;
        setAssetStatus(statusRes);
        if (fullRes.job) {
          setJob(fullRes.job);
          if (fullRes.job.status !== 'READY' && fullRes.job.status !== 'FAILED') {
            startPolling(fullRes.job.jobId);
          }
        }
      } catch (err: any) {
        if (mounted) {
          setErrorMsg(err?.message || 'Unable to load full-book video status.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
      stopPolling();
    };
  }, [bookId]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if (prev !== 'active' && nextState === 'active' && activeJobIdRef.current) {
        void pollOnce(activeJobIdRef.current);
      }
    });
    return () => sub.remove();
  }, []);

  const handleStartOrResume = async (isRetry = false) => {
    if (!bookId) return;
    setErrorMsg(null);
    setStarting(true);
    try {
      const localBook = await fetchBookDetail(bookId, authToken).catch(() => null);
      const localChapters = localBook?.chapters?.map((c) => ({
        id: c.id,
        number: c.number,
        title: c.title,
        content: c.content,
      }));
      const res = isRetry
        ? await retryFullBookVideoGeneration(
            bookId,
            {
              bookTitle: assetStatus?.bookTitle || localBook?.title || bookTitle,
              ...(localChapters?.length ? { chapters: localChapters } : {}),
            },
            getAnimationApiBase(),
            authToken,
          )
        : await startFullBookVideoGeneration(
            bookId,
            {
              bookTitle: assetStatus?.bookTitle || localBook?.title || bookTitle,
              ...(localChapters?.length ? { chapters: localChapters } : {}),
            },
            getAnimationApiBase(),
            authToken,
          );
      setJob(res.job);
      setStarting(false);
      if (res.job.status !== 'READY' && res.job.status !== 'FAILED') {
        startPolling(res.job.jobId);
      }
    } catch (err: any) {
      setStarting(false);
      setErrorMsg(err?.message || 'Unable to start full-book generation.');
    }
  };

  const isRunning =
    starting || (job !== null && job.status !== 'READY' && job.status !== 'FAILED');
  const displayTitle = job?.bookTitle || assetStatus?.bookTitle || bookTitle || 'Full-Book Movie';

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.muted}>Loading...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn} hitSlop={8}>
          <Feather name="arrow-left" size={20} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.topCenter}>
          <Text style={styles.topBadge}>FULL-BOOK ANIMATED MOVIE</Text>
          <Text style={styles.topTitle} numberOfLines={1}>
            {displayTitle}
          </Text>
        </View>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {(job?.status === 'READY' && videoUri && job.result) || downloadedVideo ? (
          <>
            <View
              style={[
                styles.videoFrame,
                (job?.result?.probe.height || 1280) > (job?.result?.probe.width || 720)
                  ? styles.videoVertical
                  : styles.videoLandscape,
              ]}
            >
              <VideoView
                player={player}
                style={styles.video}
                nativeControls
                contentFit="contain"
              />
            </View>

            {bookId ? (
              <VideoDownloadBar
                kind="full_book"
                bookId={bookId}
                bookTitle={displayTitle}
                title="Full-Book Movie"
                videoUrl={videoUri || downloadedVideo?.remoteUrl || ''}
                videoAssetId={job?.result?.videoAssetId || downloadedVideo?.videoAssetId}
                durationSeconds={
                  job?.result?.probe.durationSeconds || downloadedVideo?.durationSeconds
                }
                authToken={authToken}
                onDownloadedChange={setDownloadedVideo}
              />
            ) : null}

            {renewingUrl ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>Loading...</Text>
              </View>
            ) : null}

            {playbackError ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{playbackError}</Text>
                <PrimaryButton
                  label="Try Again"
                  variant="secondary"
                  onPress={handleManualReloadVideo}
                />
              </View>
            ) : null}

            <View style={styles.summaryCard}>
              <View style={styles.badgeRow}>
                <View style={styles.reusePill}>
                  <Feather name="check-circle" size={13} color="#22C55E" />
                  <Text style={styles.reusePillText}>
                    {downloadedVideo ? 'Offline Ready' : 'Ready to Watch'}
                  </Text>
                </View>
              </View>

              <Text style={styles.summaryTitle}>{displayTitle}</Text>
              <Text style={styles.summaryMeta}>
                {job?.result
                  ? `${job.result.totalChapters} chapters • ${formatDuration(job.result.probe.durationSeconds)}`
                  : downloadedVideo?.durationSeconds
                    ? `Complete Book Movie • ${formatDuration(downloadedVideo.durationSeconds)}`
                    : 'Complete Book Movie'}
              </Text>
            </View>

            {job?.result?.orderedChapterManifest?.length ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionLabel}>CHAPTERS</Text>
                <View style={{ gap: 8 }}>
                  {job.result.orderedChapterManifest.map((item) => (
                    <View key={item.chapterId} style={styles.chapterRow}>
                      <View style={styles.chNumBadge}>
                        <Text style={styles.chNumText}>{item.chapterOrder}</Text>
                      </View>
                      <Text style={styles.chTitle} numberOfLines={1}>
                        {item.chapterTitle}
                      </Text>
                      <Text style={styles.chDur}>{formatDuration(item.durationSeconds)}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </>
        ) : (
          <View style={styles.stageCard}>
            <View style={styles.stageIcon}>
              {isRunning ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Feather name="film" size={26} color={colors.accent} />
              )}
            </View>

            <Text style={styles.stageTitle}>
              {isRunning
                ? FULL_BOOK_STAGE_LABELS[job?.status || 'PENDING']
                : 'Complete Book Movie'}
            </Text>

            <Text style={styles.stageDesc}>
              {isRunning
                ? 'Wait a little bit — we are getting your full book ready.'
                : 'Watch the complete book as one continuous animated movie from Chapter 1 to the end.'}
            </Text>

            {isRunning && job ? (
              <View style={styles.progressBox}>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${Math.max(6, job.progress)}%` },
                    ]}
                  />
                </View>
                <Text style={styles.progressMeta}>
                  {`${job.progress}% • ${job.completedChapters}/${job.totalChapters} chapters`}
                </Text>
              </View>
            ) : (
              <View style={{ width: '100%' }}>
                <PrimaryButton
                  label={job?.status === 'FAILED' ? 'Resume' : 'Start Full Book Video'}
                  variant="primary"
                  leftIcon={<Feather name="play" size={16} color="#FFFFFF" />}
                  onPress={() => handleStartOrResume(job?.status === 'FAILED')}
                />
              </View>
            )}

            {errorMsg || job?.status === 'FAILED' ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>
                  {errorMsg || 'Processing paused. Tap below to continue.'}
                </Text>
                <PrimaryButton
                  label="Try Again"
                  variant="secondary"
                  onPress={() => handleStartOrResume(true)}
                />
              </View>
            ) : null}
          </View>
        )}

        {/* Per-Chapter Status List */}
        {(job?.chapterStatuses?.length || assetStatus?.chapters?.length) && job?.status !== 'READY' ? (
          <View style={styles.sectionCard}>
            <Text style={styles.sectionLabel}>CHAPTERS</Text>
            <View style={{ gap: 8 }}>
              {(job?.chapterStatuses ||
                assetStatus?.chapters.map((c) => ({
                  chapterId: c.chapterId,
                  chapterOrder: c.chapterOrder,
                  chapterTitle: c.chapterTitle,
                  status: c.ready ? ('REUSED' as const) : ('PENDING' as const),
                })) ||
                []
              ).map((ch) => (
                <View key={ch.chapterId} style={styles.chapterRow}>
                  <View style={styles.chNumBadge}>
                    <Text style={styles.chNumText}>{ch.chapterOrder}</Text>
                  </View>
                  <Text style={styles.chTitle} numberOfLines={1}>
                    {ch.chapterTitle}
                  </Text>
                  <View
                    style={[
                      styles.statusPill,
                      ch.status === 'REUSED' || ch.status === 'GENERATED'
                        ? { backgroundColor: 'rgba(34, 197, 94, 0.16)' }
                        : ch.status === 'GENERATING'
                          ? { backgroundColor: colors.accentSoft }
                          : { backgroundColor: colors.surface },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        ch.status === 'REUSED' || ch.status === 'GENERATED'
                          ? { color: '#22C55E' }
                          : ch.status === 'GENERATING'
                            ? { color: colors.accent }
                            : { color: colors.textMuted },
                      ]}
                    >
                      {CHAPTER_PILL_LABELS[ch.status] || 'Waiting'}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: colors.background,
    },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xl,
      gap: 10,
    },
    muted: {
      ...typography.body,
      color: colors.textMuted,
      textAlign: 'center',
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
    topCenter: {
      flex: 1,
      alignItems: 'center',
    },
    topBadge: {
      fontSize: 10.5,
      fontWeight: '800',
      color: colors.accent,
      letterSpacing: 0.6,
    },
    topTitle: {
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
      borderRadius: radii.lg,
      overflow: 'hidden',
      backgroundColor: '#050810',
      borderWidth: 1.5,
      borderColor: colors.surfaceBorder,
      alignSelf: 'center',
    },
    videoVertical: {
      width: '86%',
      maxWidth: 340,
      aspectRatio: 9 / 16,
    },
    videoLandscape: {
      width: '100%',
      aspectRatio: 16 / 9,
    },
    video: {
      width: '100%',
      height: '100%',
    },
    summaryCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.lg,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      gap: 6,
    },
    badgeRow: {
      flexDirection: 'row',
    },
    reusePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: 'rgba(34, 197, 94, 0.14)',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radii.full,
    },
    reusePillText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: '#22C55E',
    },
    summaryTitle: {
      ...typography.h2,
      color: colors.textPrimary,
    },
    summaryMeta: {
      fontSize: 13,
      color: colors.textMuted,
      fontWeight: '600',
    },
    stageCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.xl,
      padding: 20,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      alignItems: 'center',
      gap: 12,
    },
    stageIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stageTitle: {
      ...typography.h2,
      fontSize: 19,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    stageDesc: {
      ...typography.body,
      fontSize: 13.5,
      color: colors.textMuted,
      textAlign: 'center',
    },
    progressBox: {
      width: '100%',
      gap: 8,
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
      backgroundColor: '#F97316',
    },
    progressMeta: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textSecondary,
      textAlign: 'center',
    },
    errorBox: {
      width: '100%',
      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2',
      borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA',
      borderWidth: 1,
      borderRadius: radii.sm,
      padding: 12,
      gap: 8,
    },
    errorText: {
      fontSize: 13,
      fontWeight: '600',
      color: isDark ? '#FCA5A5' : '#B91C1C',
    },
    sectionCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.md,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      gap: 10,
    },
    sectionLabel: {
      ...typography.stepLabel,
      color: colors.textMuted,
    },
    chapterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.surface,
      paddingHorizontal: 10,
      paddingVertical: 9,
      borderRadius: radii.sm,
    },
    chNumBadge: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chNumText: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.accent,
    },
    chTitle: {
      flex: 1,
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    chDur: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textMuted,
    },
    statusPill: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radii.full,
    },
    statusPillText: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.4,
    },
  });
