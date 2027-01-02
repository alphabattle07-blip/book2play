import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  GestureResponderEvent,
  LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { BookCoverThumb } from '../../components/BookCard';
import { PrimaryButton } from '../../components/PrimaryButton';
import { radii, spacing, ThemeColors, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { PodcastTrack, usePodcastAudio } from '../../context/PodcastAudioContext';
import { useTheme } from '../../context/ThemeContext';
import { LibraryBook } from '../../data/publicLibraryData';
import {
  AudioSummaryJobResponse,
  DEFAULT_PODCAST_VOICES,
  fetchAudioSummaryJobStatus,
  findExistingAudioSummary,
  resolveAudioUrl,
  startAudioSummaryGeneration,
} from '../../services/audioSummaryApi';
import { fetchBookDetail } from '../../services/booksApi';

type PodcastTab = 'chapters' | 'takeaways' | 'script' | 'quality';

const STAGE_LABELS: Record<string, string> = {
  pending: 'Processing...',
  analyzing_book: 'Working on it...',
  writing_script: 'Getting things ready...',
  quality_check: 'Almost there...',
  synthesizing_audio: 'Almost there...',
  mastering_audio: 'Finishing up...',
  completed: 'Done!',
  failed: 'Something went wrong',
};

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function AudioSummaryScreen() {
  const { bookId, customContent, bookTitle, author, category } = useLocalSearchParams<{
    bookId: string;
    customContent?: string;
    bookTitle?: string;
    author?: string;
    category?: string;
  }>();

  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { authToken, completedActions, toggleActionDone } = useOnboarding();

  const [book, setBook] = useState<LibraryBook | null>(null);
  const [loadingBook, setLoadingBook] = useState(true);
  const [selectedVoice, setSelectedVoice] = useState<string>(DEFAULT_PODCAST_VOICES[0].id);

  const [job, setJob] = useState<AudioSummaryJobResponse | null>(null);
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);

  const {
    currentTime: globalCurrentTime,
    duration: globalDuration,
    isPlaying: globalPlaying,
    isBuffering: globalBuffering,
    playbackSpeed,
    isTrackActive,
    playTrack,
    togglePlay,
    stopAndClear,
    seekTo,
    skipBy,
    cycleSpeed,
    syncTrackMetadata,
  } = usePodcastAudio();

  const [activeTab, setActiveTab] = useState<PodcastTab>('chapters');
  const [barWidth, setBarWidth] = useState<number>(1);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const pollErrorsRef = useRef<number>(0);
  const appStateRef = useRef<string>(AppState.currentState || 'active');

  const audioUri =
    job?.status === 'completed' && job.result?.audioUrl
      ? resolveAudioUrl(job.result.audioUrl)
      : null;

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    activeJobIdRef.current = null;
    pollErrorsRef.current = 0;
  };

  const pollOnce = async (jobId: string) => {
    if (appStateRef.current !== 'active') return;
    try {
      const latest = await fetchAudioSummaryJobStatus(jobId);
      pollErrorsRef.current = 0;
      setReconnecting(false);
      setErrorMsg(null);
      setJob(latest);
      if (latest.status === 'completed' || latest.status === 'failed') {
        stopPolling();
      }
    } catch {
      pollErrorsRef.current += 1;
      if (pollErrorsRef.current >= 2) {
        setReconnecting(true);
      }
    }
  };

  const startPolling = (jobId: string) => {
    stopPolling();
    activeJobIdRef.current = jobId;
    pollErrorsRef.current = 0;
    pollRef.current = setInterval(() => {
      if (activeJobIdRef.current) {
        void pollOnce(activeJobIdRef.current);
      }
    }, 2500);
  };

  // Load book details & check for existing generated podcast
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!bookId) return;
      setLoadingBook(true);
      const [detail, existingJob] = await Promise.all([
        fetchBookDetail(bookId, authToken),
        findExistingAudioSummary(bookId, authToken),
      ]);
      if (!mounted) return;
      if (detail) {
        setBook(detail);
      }
      if (existingJob) {
        setJob(existingJob);
        setSelectedVoice(existingJob.voice || DEFAULT_PODCAST_VOICES[0].id);
        if (existingJob.status !== 'completed' && existingJob.status !== 'failed') {
          startPolling(existingJob.jobId);
        }
      }
      setLoadingBook(false);
    };
    void load();
    return () => {
      mounted = false;
      stopPolling();
    };
  }, [bookId, authToken]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if (prev !== 'active' && nextState === 'active' && activeJobIdRef.current) {
        pollErrorsRef.current = 0;
        void pollOnce(activeJobIdRef.current);
      }
    });
    return () => sub.remove();
  }, []);

  const handleGenerate = async (forceRegenerate = false) => {
    if (!bookId) return;
    setErrorMsg(null);
    setReconnecting(false);
    setStarting(true);
    stopPolling();

    try {
      if (isTrackActive(bookId)) {
        stopAndClear();
      }
      const { job: createdJob } = await startAudioSummaryGeneration(
        {
          bookId,
          bookTitle: book?.title || bookTitle,
          author: book?.author || author,
          category: book?.category || category,
          synopsis: book?.synopsis,
          customContent: customContent?.trim() || undefined,
          voice: selectedVoice,
          forceRegenerate,
        },
        authToken,
      );
      setJob(createdJob);
      setStarting(false);
      if (createdJob.status !== 'completed' && createdJob.status !== 'failed') {
        startPolling(createdJob.jobId);
      }
    } catch (err: any) {
      setStarting(false);
      setErrorMsg('Something went wrong. Please check your connection and try again.');
    }
  };

  const summary = job?.status === 'completed' ? job.result?.summary : null;
  const isThisBookActive = Boolean(audioUri && isTrackActive(bookId, audioUri));
  const isPlaying = isThisBookActive && globalPlaying;
  const isBuffering = isThisBookActive && globalBuffering;

  const duration =
    isThisBookActive && globalDuration > 0
      ? globalDuration
      : job?.result?.durationSeconds || 0;
  const currentTime = isThisBookActive ? globalCurrentTime : 0;
  const progressRatio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  const displayTitle = summary?.metadata.bookTitle || book?.title || bookTitle || 'Book2Play Audio';
  const displayAuthor = summary?.metadata.author || book?.author || author || '';

  const podcastTrack = useMemo<PodcastTrack | null>(() => {
    if (!bookId || !audioUri || !summary) return null;
    const voiceLabel =
      DEFAULT_PODCAST_VOICES.find((v) => v.id === job?.result?.voice)?.label || 'Host';
    return {
      bookId,
      audioUrl: audioUri,
      bookTitle: displayTitle,
      episodeTitle: summary.metadata.summaryTitle || displayTitle,
      author: displayAuthor,
      artworkUrl: book?.coverUrl,
      coverBg: book?.coverBg,
      coverAccent: book?.coverAccent,
      durationSeconds: job?.result?.durationSeconds,
      voiceLabel,
      sections: summary.sections,
    };
  }, [
    bookId,
    audioUri,
    summary,
    job?.result?.voice,
    job?.result?.durationSeconds,
    displayTitle,
    displayAuthor,
    book?.coverUrl,
    book?.coverBg,
    book?.coverAccent,
  ]);

  useEffect(() => {
    if (podcastTrack) {
      syncTrackMetadata(podcastTrack);
    }
  }, [podcastTrack, syncTrackMetadata]);

  const currentSection = useMemo(() => {
    if (!summary) return null;
    for (let i = summary.sections.length - 1; i >= 0; i -= 1) {
      const sec = summary.sections[i];
      if (typeof sec.startSeconds === 'number' && currentTime >= sec.startSeconds - 0.3) {
        return sec;
      }
    }
    return summary.sections[0] || null;
  }, [summary, currentTime]);

  const handleTogglePlay = () => {
    if (!podcastTrack) return;
    void togglePlay(podcastTrack);
  };

  const handleSkip = (deltaSeconds: number) => {
    if (!podcastTrack || duration <= 0) return;
    if (isThisBookActive) {
      skipBy(deltaSeconds);
    } else {
      const next = Math.min(duration, Math.max(0, deltaSeconds));
      void playTrack(podcastTrack, { startAtSeconds: next });
    }
  };

  const handleJumpToSection = (startSeconds?: number) => {
    if (!podcastTrack || typeof startSeconds !== 'number') return;
    void playTrack(podcastTrack, { startAtSeconds: startSeconds });
  };

  const handleCycleSpeed = () => {
    cycleSpeed();
  };

  const handleBarLayout = (e: LayoutChangeEvent) => {
    setBarWidth(Math.max(1, e.nativeEvent.layout.width));
  };

  const handleScrub = (e: GestureResponderEvent) => {
    if (!podcastTrack || duration <= 0) return;
    const x = e.nativeEvent.locationX;
    const ratio = Math.min(1, Math.max(0, x / barWidth));
    void seekTo(ratio * duration, podcastTrack);
  };

  const isGenerating =
    starting || (job !== null && job.status !== 'completed' && job.status !== 'failed');

  const challengeKey = `podcast-challenge:${bookId}`;
  const challengeDone = Boolean(completedActions[challengeKey]);

  if (loadingBook) {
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
      {/* Top Nav */}
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn} hitSlop={8}>
          <Feather name="arrow-left" size={20} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.topCenter}>
          <Text style={styles.topBadge}>15-MIN PODCAST SUMMARY</Text>
          <Text style={styles.topTitle} numberOfLines={1}>
            {displayTitle}
          </Text>
        </View>
        {summary ? (
          <Pressable
            onPress={() => handleGenerate(true)}
            style={styles.iconBtn}
            hitSlop={8}
            accessibilityLabel="Regenerate podcast"
          >
            <Feather name="refresh-cw" size={17} color={colors.textPrimary} />
          </Pressable>
        ) : (
          <View style={{ width: 38 }} />
        )}
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Podcast Player / Generation Studio Card */}
        {summary && audioUri ? (
          <View style={styles.playerCard}>
            <View style={styles.playerHeroRow}>
              {book ? (
                <BookCoverThumb book={book} width={76} height={106} />
              ) : (
                <View style={styles.fallbackArt}>
                  <Feather name="headphones" size={28} color="#FFFFFF" />
                </View>
              )}
              <View style={styles.playerMeta}>
                <View style={styles.metaBadgeRow}>
                  <View style={styles.catBadge}>
                    <Text style={styles.catBadgeText}>{summary.metadata.category}</Text>
                  </View>
                  <Text style={styles.wordStat}>
                    {`${summary.metadata.actualWordCount.toLocaleString()} words`}
                  </Text>
                </View>
                <Text style={styles.episodeTitle} numberOfLines={2}>
                  {summary.metadata.summaryTitle}
                </Text>
                <Text style={styles.episodeAuthor} numberOfLines={1}>
                  {`${displayAuthor} • ${formatTime(duration)} episode`}
                </Text>
              </View>
            </View>

            <Text style={styles.episodeDesc}>{summary.metadata.shortDescription}</Text>

            {/* Live Current Section Pill */}
            {currentSection ? (
              <View style={styles.nowPlayingPill}>
                <Feather name="radio" size={13} color={colors.accent} />
                <Text style={styles.nowPlayingText} numberOfLines={1}>
                  {`Part ${currentSection.partNumber}: ${currentSection.title}`}
                </Text>
              </View>
            ) : null}

            {/* Scrubbable Progress Bar */}
            <View style={styles.scrubberWrap}>
              <Pressable
                onPress={handleScrub}
                onLayout={handleBarLayout}
                style={styles.scrubberTouchArea}
              >
                <View style={styles.scrubberTrack}>
                  <View
                    style={[styles.scrubberFill, { width: `${progressRatio * 100}%` }]}
                  />
                </View>
              </Pressable>
              <View style={styles.timeRow}>
                <Text style={styles.timeLabel}>{formatTime(currentTime)}</Text>
                <Text style={styles.timeLabel}>
                  {duration > 0 ? `-${formatTime(duration - currentTime)}` : '0:00'}
                </Text>
              </View>
            </View>

            {/* Main Podcast Transport Controls */}
            <View style={styles.controlsRow}>
              <Pressable onPress={handleCycleSpeed} style={styles.speedBtn} hitSlop={8}>
                <Text style={styles.speedBtnText}>{`${playbackSpeed}×`}</Text>
              </Pressable>

              <Pressable
                onPress={() => handleSkip(-15)}
                style={styles.skipBtn}
                hitSlop={8}
              >
                <Feather name="rotate-ccw" size={20} color={colors.textPrimary} />
                <Text style={styles.skipSubText}>15</Text>
              </Pressable>

              <Pressable
                onPress={handleTogglePlay}
                style={({ pressed }) => [styles.playMainBtn, pressed && { opacity: 0.9 }]}
              >
                {isBuffering ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Feather
                    name={isPlaying ? 'pause' : 'play'}
                    size={26}
                    color="#FFFFFF"
                    style={!isPlaying ? { marginLeft: 3 } : undefined}
                  />
                )}
              </Pressable>

              <Pressable
                onPress={() => handleSkip(30)}
                style={styles.skipBtn}
                hitSlop={8}
              >
                <Feather name="rotate-cw" size={20} color={colors.textPrimary} />
                <Text style={styles.skipSubText}>30</Text>
              </Pressable>

              <View style={styles.voiceBadgeMini}>
                <Feather name="mic" size={13} color={colors.accent} />
                <Text style={styles.voiceBadgeText} numberOfLines={1}>
                  {DEFAULT_PODCAST_VOICES.find((v) => v.id === job?.result?.voice)?.label || 'Host'}
                </Text>
              </View>
            </View>
          </View>
        ) : (
          /* Pre-generation / Generating Studio View */
          <View style={styles.studioCard}>
            <View style={styles.studioHeader}>
              {book ? <BookCoverThumb book={book} width={72} height={100} /> : null}
              <View style={{ flex: 1, gap: 4 }}>
                <View style={styles.catBadge}>
                  <Text style={styles.catBadgeText}>EDUCATIONAL PODCAST</Text>
                </View>
                <Text style={styles.studioTitle}>{displayTitle}</Text>
                {displayAuthor ? <Text style={styles.studioAuthor}>{displayAuthor}</Text> : null}
              </View>
            </View>

            <Text style={styles.studioDesc}>
              Transform the entire book into a ~15-minute, studio-mastered educational podcast
              (~1,800–2,100 spoken words) structured across 6 deep-dive parts with real-life
              examples, key takeaways, and a practical challenge.
            </Text>

            {/* 6-Part Structure Preview */}
            <View style={styles.blueprintBox}>
              <Text style={styles.blueprintLabel}>EPISODE STRUCTURE</Text>
              <Text style={styles.blueprintText}>
                1. The Opening • 2. Central Message • 3. 4–7 Core Ideas • 4. Real-Life Application
                • 5. Biggest Takeaways • 6. Listener&apos;s Challenge
              </Text>
            </View>

            {/* Voice Selector */}
            {!isGenerating ? (
              <View style={styles.voiceSection}>
                <Text style={styles.blueprintLabel}>PODCAST HOST VOICE</Text>
                <View style={styles.voiceGrid}>
                  {DEFAULT_PODCAST_VOICES.map((voice) => {
                    const active = selectedVoice === voice.id;
                    return (
                      <Pressable
                        key={voice.id}
                        onPress={() => setSelectedVoice(voice.id)}
                        style={[
                          styles.voiceCard,
                          active && styles.voiceCardActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.voiceName,
                            active && { color: colors.accent },
                          ]}
                        >
                          {voice.label}
                        </Text>
                        <Text style={styles.voiceAccent}>{voice.accent}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Progress or Generate CTA */}
            {isGenerating ? (
              <View style={styles.progressBox}>
                <View style={styles.progressTopRow}>
                  <ActivityIndicator size="small" color={colors.accent} />
                  <Text style={styles.progressStageText}>
                    {STAGE_LABELS[job?.status || 'pending']}
                  </Text>
                </View>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${Math.max(8, job?.progress || 8)}%` },
                    ]}
                  />
                </View>
                <Text style={styles.progressSub}>
                  {`${job?.progress || 8}% • Wait a little bit...`}
                </Text>
                {reconnecting ? (
                  <Text style={styles.reconnectText}>
                    Almost there — still processing.
                  </Text>
                ) : null}
              </View>
            ) : (
              <PrimaryButton
                label="Generate 15-Min Audio Summary"
                variant="primary"
                leftIcon={<Feather name="headphones" size={16} color="#FFFFFF" />}
                onPress={() => handleGenerate(false)}
              />
            )}

            {errorMsg || job?.status === 'failed' ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>
                  {errorMsg || 'Something went wrong. Please try again.'}
                </Text>
                <PrimaryButton
                  label="Try Again"
                  variant="secondary"
                  onPress={() => handleGenerate(true)}
                />
              </View>
            ) : null}
          </View>
        )}

        {/* Rich Content Tabs when Summary is Ready */}
        {summary ? (
          <View style={styles.tabsSection}>
            <View style={styles.tabRow}>
              {(
                [
                  { id: 'chapters', label: '6 Parts' },
                  { id: 'takeaways', label: 'Takeaways' },
                  { id: 'script', label: 'Script' },
                  { id: 'quality', label: 'Quality' },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => setActiveTab(tab.id)}
                    style={[styles.tabPill, active && styles.tabPillActive]}
                  >
                    <Text style={[styles.tabText, active && styles.tabTextActive]}>
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Tab 1: 6 Interactive Podcast Parts */}
            {activeTab === 'chapters' ? (
              <View style={styles.panelStack}>
                {summary.sections.map((sec) => {
                  const isCurrent = currentSection?.partNumber === sec.partNumber;
                  return (
                    <Pressable
                      key={sec.id}
                      onPress={() => handleJumpToSection(sec.startSeconds)}
                      style={[
                        styles.sectionRow,
                        isCurrent && styles.sectionRowActive,
                      ]}
                    >
                      <View
                        style={[
                          styles.partNumBadge,
                          isCurrent && { backgroundColor: '#F97316' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.partNumText,
                            isCurrent && { color: '#FFFFFF' },
                          ]}
                        >
                          {sec.partNumber}
                        </Text>
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.sectionTitle}>{sec.title}</Text>
                        <Text style={styles.sectionMeta}>
                          {`${sec.wordCount} words • ${
                            typeof sec.durationSeconds === 'number'
                              ? formatTime(sec.durationSeconds)
                              : sec.targetDurationLabel
                          }`}
                        </Text>
                      </View>
                      <View style={styles.timestampBadge}>
                        <Feather
                          name={isCurrent && isPlaying ? 'volume-2' : 'play'}
                          size={12}
                          color={colors.accent}
                        />
                        <Text style={styles.timestampText}>
                          {typeof sec.startSeconds === 'number'
                            ? formatTime(sec.startSeconds)
                            : sec.targetDurationLabel}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {/* Tab 2: Key Takeaways, Learning Outcomes & Listener's Practical Challenge */}
            {activeTab === 'takeaways' ? (
              <View style={styles.panelStack}>
                {/* Practical Challenge Card */}
                <Pressable
                  onPress={() => toggleActionDone(challengeKey)}
                  style={[
                    styles.challengeCard,
                    challengeDone && styles.challengeCardDone,
                  ]}
                >
                  <View style={styles.challengeTopRow}>
                    <View style={styles.catBadge}>
                      <Text style={styles.catBadgeText}>
                        {`PRACTICAL CHALLENGE • ${summary.practicalChallenge.timeframe.toUpperCase()}`}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.checkbox,
                        challengeDone && styles.checkboxDone,
                      ]}
                    >
                      {challengeDone ? (
                        <Feather name="check" size={13} color="#FFFFFF" />
                      ) : null}
                    </View>
                  </View>
                  <Text style={styles.challengeTitle}>
                    {summary.practicalChallenge.title}
                  </Text>
                  <Text style={styles.bodyText}>
                    {summary.practicalChallenge.action}
                  </Text>
                  <Text style={styles.reflectionText}>
                    {`Reflect: ${summary.practicalChallenge.reflectionPrompt}`}
                  </Text>
                </Pressable>

                {/* Key Takeaways */}
                <View style={styles.panelCard}>
                  <Text style={styles.panelLabel}>KEY TAKEAWAYS</Text>
                  <View style={{ gap: 10 }}>
                    {summary.keyTakeaways.map((point, idx) => (
                      <View key={idx} style={styles.takeawayRow}>
                        <View style={styles.takeawayNum}>
                          <Text style={styles.takeawayNumText}>{idx + 1}</Text>
                        </View>
                        <Text style={styles.takeawayText}>{point}</Text>
                      </View>
                    ))}
                  </View>
                </View>

                {/* Learning Outcomes */}
                <View style={styles.panelCard}>
                  <Text style={styles.panelLabel}>LEARNING OUTCOMES</Text>
                  <View style={{ gap: 8 }}>
                    {summary.metadata.learningOutcomes.map((outcome, idx) => (
                      <View key={idx} style={styles.outcomeRow}>
                        <Feather name="check-circle" size={15} color={colors.accent} />
                        <Text style={styles.bodyText}>{outcome}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              </View>
            ) : null}

            {/* Tab 3: Complete Narration Script */}
            {activeTab === 'script' ? (
              <View style={styles.panelStack}>
                {summary.sections.map((sec) => {
                  const isCurrent = currentSection?.partNumber === sec.partNumber;
                  return (
                    <View
                      key={sec.id}
                      style={[
                        styles.scriptCard,
                        isCurrent && styles.scriptCardActive,
                      ]}
                    >
                      <Pressable
                        onPress={() => handleJumpToSection(sec.startSeconds)}
                        style={styles.scriptHeaderRow}
                      >
                        <Text style={styles.scriptPartLabel}>
                          {`PART ${sec.partNumber} — ${sec.title.toUpperCase()}`}
                        </Text>
                        {typeof sec.startSeconds === 'number' ? (
                          <Text style={styles.timestampText}>
                            {formatTime(sec.startSeconds)}
                          </Text>
                        ) : null}
                      </Pressable>
                      <Text style={styles.scriptParagraph}>{sec.narrationText}</Text>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* Tab 4: Quality Report & TTS Pronunciation Notes */}
            {activeTab === 'quality' ? (
              <View style={styles.panelStack}>
                <View style={styles.panelCard}>
                  <View style={styles.qualityHeader}>
                    <Text style={styles.panelLabel}>EDITORIAL QUALITY REPORT</Text>
                    <View
                      style={[
                        styles.statusBadge,
                        {
                          backgroundColor: summary.qualityReport.passedQualityChecklist
                            ? 'rgba(34, 197, 94, 0.16)'
                            : colors.accentSoft,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusBadgeText,
                          {
                            color: summary.qualityReport.passedQualityChecklist
                              ? '#22C55E'
                              : colors.accent,
                          },
                        ]}
                      >
                        {summary.qualityReport.passedQualityChecklist
                          ? 'PASSED QC'
                          : 'PARTIAL / PREVIEW'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.qcMetricsGrid}>
                    <View style={styles.qcTile}>
                      <Text style={styles.qcVal}>
                        {summary.qualityReport.wordCount.toLocaleString()}
                      </Text>
                      <Text style={styles.qcKey}>Spoken Words</Text>
                    </View>
                    <View style={styles.qcTile}>
                      <Text style={styles.qcVal}>
                        {`${summary.qualityReport.estimatedDurationMinutes}m`}
                      </Text>
                      <Text style={styles.qcKey}>Est. @ 130 wpm</Text>
                    </View>
                    <View style={styles.qcTile}>
                      <Text style={styles.qcVal}>{formatTime(duration)}</Text>
                      <Text style={styles.qcKey}>Measured Audio</Text>
                    </View>
                    <View style={styles.qcTile}>
                      <Text style={styles.qcVal}>
                        {summary.qualityReport.completeBookAvailable ? 'Full' : 'Partial'}
                      </Text>
                      <Text style={styles.qcKey}>Source Book</Text>
                    </View>
                  </View>

                  <Text style={styles.qcSubLabel}>SOURCE LIMITATIONS</Text>
                  <Text style={styles.bodyText}>
                    {summary.qualityReport.sourceLimitations}
                  </Text>

                  {summary.qualityReport.checklistNotes.length > 0 ? (
                    <>
                      <Text style={[styles.qcSubLabel, { marginTop: 8 }]}>
                        CHECKLIST NOTES
                      </Text>
                      {summary.qualityReport.checklistNotes.map((note, idx) => (
                        <Text key={idx} style={styles.bodyText}>
                          {`• ${note}`}
                        </Text>
                      ))}
                    </>
                  ) : null}
                </View>

                <View style={styles.panelCard}>
                  <Text style={styles.panelLabel}>TTS PRONUNCIATION NOTES</Text>
                  {summary.pronunciationNotes.length === 0 ? (
                    <Text style={styles.bodyText}>
                      No unusual terms or names required special pronunciation guidance.
                    </Text>
                  ) : (
                    <View style={{ gap: 8 }}>
                      {summary.pronunciationNotes.map((item, idx) => (
                        <View key={idx} style={styles.pronRow}>
                          <Text style={styles.pronTerm}>{item.term}</Text>
                          <Text style={styles.pronGuide}>{item.guidance}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </View>
            ) : null}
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
      letterSpacing: 0.7,
    },
    topTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    scrollContent: {
      paddingHorizontal: spacing.xl,
      paddingTop: 18,
      paddingBottom: 42,
      gap: 18,
    },
    playerCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.xl,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      gap: 14,
    },
    playerHeroRow: {
      flexDirection: 'row',
      gap: 14,
      alignItems: 'center',
    },
    fallbackArt: {
      width: 76,
      height: 106,
      borderRadius: radii.sm,
      backgroundColor: '#F97316',
      alignItems: 'center',
      justifyContent: 'center',
    },
    playerMeta: {
      flex: 1,
      gap: 5,
    },
    metaBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6,
    },
    catBadge: {
      alignSelf: 'flex-start',
      backgroundColor: colors.accentSoft,
      paddingHorizontal: 9,
      paddingVertical: 3,
      borderRadius: radii.full,
    },
    catBadgeText: {
      fontSize: 10,
      fontWeight: '800',
      color: colors.accent,
      letterSpacing: 0.4,
    },
    wordStat: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textMuted,
    },
    episodeTitle: {
      fontSize: 17,
      lineHeight: 22,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    episodeAuthor: {
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textMuted,
    },
    episodeDesc: {
      fontSize: 13.5,
      lineHeight: 20,
      color: colors.textSecondary,
    },
    nowPlayingPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      backgroundColor: colors.accentSoft,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: radii.sm,
    },
    nowPlayingText: {
      flex: 1,
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    scrubberWrap: {
      gap: 4,
    },
    scrubberTouchArea: {
      paddingVertical: 8,
    },
    scrubberTrack: {
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.progressTrack,
      overflow: 'hidden',
    },
    scrubberFill: {
      height: '100%',
      backgroundColor: '#F97316',
      borderRadius: 3,
    },
    timeRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    timeLabel: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.textMuted,
    },
    controlsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: 4,
    },
    speedBtn: {
      minWidth: 46,
      paddingHorizontal: 8,
      paddingVertical: 7,
      borderRadius: radii.full,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      alignItems: 'center',
    },
    speedBtnText: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    skipBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 44,
      height: 44,
    },
    skipSubText: {
      fontSize: 9.5,
      fontWeight: '800',
      color: colors.textMuted,
      marginTop: -2,
    },
    playMainBtn: {
      width: 62,
      height: 62,
      borderRadius: 31,
      backgroundColor: '#F97316',
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: '#F97316',
      shadowOpacity: 0.35,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 4,
    },
    voiceBadgeMini: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 7,
      borderRadius: radii.full,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      maxWidth: 74,
    },
    voiceBadgeText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    studioCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.xl,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      gap: 14,
    },
    studioHeader: {
      flexDirection: 'row',
      gap: 14,
      alignItems: 'center',
    },
    studioTitle: {
      ...typography.h2,
      fontSize: 19,
      color: colors.textPrimary,
    },
    studioAuthor: {
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textMuted,
    },
    studioDesc: {
      ...typography.body,
      fontSize: 14,
      color: colors.textSecondary,
    },
    blueprintBox: {
      backgroundColor: colors.surface,
      borderRadius: radii.md,
      padding: 12,
      gap: 5,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    blueprintLabel: {
      ...typography.stepLabel,
      color: colors.textMuted,
    },
    blueprintText: {
      fontSize: 12.5,
      lineHeight: 19,
      color: colors.textPrimary,
      fontWeight: '500',
    },
    voiceSection: {
      gap: 8,
    },
    voiceGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      gap: 8,
    },
    voiceCard: {
      width: '48.5%',
      backgroundColor: colors.surface,
      borderRadius: radii.sm,
      padding: 10,
      borderWidth: 1.5,
      borderColor: colors.surfaceBorder,
      gap: 2,
    },
    voiceCardActive: {
      backgroundColor: colors.blueSelectedBg,
      borderColor: colors.accent,
    },
    voiceName: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    voiceAccent: {
      fontSize: 11.5,
      color: colors.textMuted,
    },
    progressBox: {
      backgroundColor: colors.surface,
      borderRadius: radii.md,
      padding: 14,
      gap: 10,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    progressTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    progressStageText: {
      flex: 1,
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    progressTrack: {
      height: 7,
      backgroundColor: colors.progressTrack,
      borderRadius: radii.full,
      overflow: 'hidden',
    },
    progressFill: {
      height: '100%',
      backgroundColor: '#F97316',
    },
    progressSub: {
      fontSize: 12,
      color: colors.textMuted,
    },
    reconnectText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.accent,
    },
    errorBox: {
      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2',
      borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA',
      borderWidth: 1,
      borderRadius: radii.sm,
      padding: 12,
      gap: 10,
    },
    errorText: {
      fontSize: 13,
      fontWeight: '600',
      color: isDark ? '#FCA5A5' : '#B91C1C',
    },
    tabsSection: {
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
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      alignItems: 'center',
    },
    tabPillActive: {
      backgroundColor: '#F97316',
      borderColor: '#F97316',
    },
    tabText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    tabTextActive: {
      color: '#FFFFFF',
    },
    panelStack: {
      gap: 10,
    },
    sectionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.md,
      padding: 12,
      borderWidth: 1.5,
      borderColor: colors.surfaceBorder,
    },
    sectionRowActive: {
      backgroundColor: colors.blueSelectedBg,
      borderColor: colors.accent,
    },
    partNumBadge: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    partNumText: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.accent,
    },
    sectionTitle: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    sectionMeta: {
      fontSize: 12,
      color: colors.textMuted,
    },
    timestampBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.surface,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: radii.full,
    },
    timestampText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: colors.accent,
    },
    challengeCard: {
      backgroundColor: colors.accentSoft,
      borderRadius: radii.md,
      padding: 16,
      gap: 8,
      borderWidth: 1.5,
      borderColor: isDark ? 'rgba(249, 115, 22, 0.4)' : '#FED7AA',
    },
    challengeCardDone: {
      borderColor: '#22C55E',
    },
    challengeTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxDone: {
      backgroundColor: '#22C55E',
      borderColor: '#22C55E',
    },
    challengeTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    reflectionText: {
      fontSize: 13,
      fontStyle: 'italic',
      color: colors.textSecondary,
      marginTop: 2,
    },
    panelCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.md,
      padding: 16,
      gap: 10,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    panelLabel: {
      ...typography.stepLabel,
      color: colors.textMuted,
    },
    takeawayRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
    },
    takeawayNum: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: '#F97316',
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    takeawayNumText: {
      fontSize: 12,
      fontWeight: '800',
      color: '#FFFFFF',
    },
    takeawayText: {
      flex: 1,
      fontSize: 14,
      lineHeight: 21,
      color: colors.textPrimary,
      fontWeight: '500',
    },
    outcomeRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
    },
    bodyText: {
      flex: 1,
      fontSize: 14,
      lineHeight: 21,
      color: colors.textSecondary,
    },
    scriptCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.md,
      padding: 16,
      gap: 10,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    scriptCardActive: {
      borderColor: colors.accent,
      backgroundColor: colors.blueSelectedBg,
    },
    scriptHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    scriptPartLabel: {
      fontSize: 11.5,
      fontWeight: '800',
      color: colors.accent,
      letterSpacing: 0.5,
    },
    scriptParagraph: {
      fontSize: 15,
      lineHeight: 24,
      color: colors.textPrimary,
      fontFamily: 'Georgia',
    },
    qualityHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    statusBadge: {
      paddingHorizontal: 9,
      paddingVertical: 3,
      borderRadius: radii.full,
    },
    statusBadgeText: {
      fontSize: 10.5,
      fontWeight: '800',
    },
    qcMetricsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      gap: 8,
    },
    qcTile: {
      width: '48%',
      backgroundColor: colors.surface,
      borderRadius: radii.sm,
      padding: 10,
      alignItems: 'center',
    },
    qcVal: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    qcKey: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textMuted,
      marginTop: 2,
    },
    qcSubLabel: {
      fontSize: 11,
      fontWeight: '800',
      color: colors.textMuted,
      letterSpacing: 0.5,
      marginTop: 4,
    },
    pronRow: {
      backgroundColor: colors.surface,
      borderRadius: radii.sm,
      padding: 10,
      gap: 2,
    },
    pronTerm: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    pronGuide: {
      fontSize: 12.5,
      color: colors.textSecondary,
    },
  });
