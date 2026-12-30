import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { BookCoverThumb } from '../../components/BookCard';
import { PrimaryButton } from '../../components/PrimaryButton';
import { radii, spacing, ThemeColors, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { useTheme } from '../../context/ThemeContext';
import { LibraryBook } from '../../data/publicLibraryData';
import {
  BookAssetStatusResponse,
  fetchBookAssetStatus,
  getAnimationApiBase,
} from '../../services/animationApi';
import {
  AudioSummaryJobResponse,
  findExistingAudioSummary,
} from '../../services/audioSummaryApi';
import { fetchBookDetail } from '../../services/booksApi';
import { ExistingQuizResponse, fetchExistingBookQuiz } from '../../services/quizApi';

export default function BookDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { authToken, savedBookIds, toggleSaveBook, generatedPlays } = useOnboarding();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [book, setBook] = useState<LibraryBook | null>(null);
  const [existingAudio, setExistingAudio] = useState<AudioSummaryJobResponse | null>(null);
  const [assetStatus, setAssetStatus] = useState<BookAssetStatusResponse | null>(null);
  const [existingQuiz, setExistingQuiz] = useState<ExistingQuizResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [showSupplementary, setShowSupplementary] = useState(false);
  const [customTitle, setCustomTitle] = useState('Chapter 1 Notes');
  const [customNotes, setCustomNotes] = useState('');

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!id) return;
      setLoading(true);
      const [detail, audioJob, bookAssets, quizInfo] = await Promise.all([
        fetchBookDetail(id, authToken),
        findExistingAudioSummary(id, authToken),
        fetchBookAssetStatus(id, getAnimationApiBase(), authToken),
        fetchExistingBookQuiz(id, authToken),
      ]);
      if (mounted) {
        setBook(detail);
        setExistingAudio(audioJob);
        setAssetStatus(bookAssets);
        setExistingQuiz(quizInfo);
        setLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [id, authToken]);

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.loadingText}>Loading...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!book) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text style={styles.errorTitle}>Unable to load this book</Text>
          <Text style={styles.loadingText}>
            Check your internet connection and try again.
          </Text>
          <PrimaryButton label="Go Back" variant="secondary" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  const isSaved = savedBookIds.includes(book.id);
  const chapters = book.chapters || [];
  const supplementarySections = book.supplementarySections || [];

  const handleAnimateCustomNotes = () => {
    if (customNotes.trim().length < 30) return;
    router.push({
      pathname: '/chapter/[bookId]/[chapterId]',
      params: {
        bookId: book.id,
        chapterId: 'custom-notes',
        customTitle: customTitle.trim() || 'Chapter Excerpt',
        customContent: customNotes.trim(),
        mode: 'play',
      },
    });
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.topNav}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn} hitSlop={8}>
          <Feather name="arrow-left" size={20} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.navTitle} numberOfLines={1}>
          Book Details
        </Text>
        <Pressable onPress={() => toggleSaveBook(book.id)} style={styles.iconBtn} hitSlop={8}>
          <Feather
            name="bookmark"
            size={20}
            color={isSaved ? colors.accent : colors.textPrimary}
          />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Book Hero */}
        <View style={styles.heroBox}>
          <BookCoverThumb book={book} width={114} height={156} />
          <View style={styles.heroInfo}>
            <View style={styles.catPill}>
              <Text style={styles.catText}>{book.category}</Text>
            </View>
            <Text style={styles.bookTitle}>{book.title}</Text>
            <Text style={styles.bookAuthor}>{book.author}</Text>
            <Text style={styles.bookSource}>
              {book.source === 'user-pdf'
                ? `Your Uploaded PDF${book.pageCount ? ` • ${book.pageCount} pages` : ''}`
                : book.gutenbergId
                  ? `Free Full-Text Public Domain • Gutenberg #${book.gutenbergId}`
                  : book.hasFullText
                    ? 'Full-Text Demo Edition'
                    : 'Copyrighted Title (Open Library)'}
            </Text>
          </View>
        </View>

        <Text style={styles.synopsis}>{book.synopsis}</Text>

        {/* Full-Book 15-Minute Educational Podcast Card */}
        {book.hasFullText && chapters.length > 0 ? (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/audio-summary/[bookId]',
                params: {
                  bookId: book.id,
                  bookTitle: book.title,
                  author: book.author,
                  category: book.category,
                },
              })
            }
            style={({ pressed }) => [styles.podcastCard, pressed && styles.pressed]}
          >
            <View style={styles.podcastIconCircle}>
              <Feather name="headphones" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.podcastBadgeRow}>
                <Text style={styles.podcastBadgeText}>
                  {existingAudio?.status === 'completed'
                    ? '15-MIN PODCAST READY'
                    : 'NEW • 15-MIN AUDIO EXPERIENCE'}
                </Text>
              </View>
              <Text style={styles.podcastTitle}>
                {existingAudio?.status === 'completed'
                  ? 'Listen to Full-Book Audio Summary'
                  : 'Generate 15-Min Educational Podcast'}
              </Text>
              <Text style={styles.podcastSub}>
                {existingAudio?.status === 'completed' && existingAudio.result
                  ? `${Math.round(existingAudio.result.durationSeconds / 60)} min studio audio • 6 parts • Key takeaways & challenge`
                  : 'Complete book unpacked in 6 conversational parts (~1,900 spoken words)'}
              </Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.accent} />
          </Pressable>
        ) : null}

        {/* Full-Book Complete Animated Movie Card (Reuses all saved chapter videos!) */}
        {book.hasFullText && chapters.length > 0 ? (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/full-video/[bookId]',
                params: {
                  bookId: book.id,
                  bookTitle: book.title,
                },
              })
            }
            style={({ pressed }) => [styles.fullMovieCard, pressed && styles.pressed]}
          >
            <View style={styles.fullMovieIconCircle}>
              <Feather name="film" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.podcastBadgeText}>
                {assetStatus?.fullBookVideoReady
                  ? 'COMPLETE BOOK VIDEO READY'
                  : 'FULL-BOOK ANIMATED MOVIE'}
              </Text>
              <Text style={styles.podcastTitle}>
                {assetStatus?.fullBookVideoReady
                  ? 'Watch Complete Book Video'
                  : 'Generate Complete Book Video'}
              </Text>
              <Text style={styles.podcastSub}>
                {assetStatus?.fullBookVideoReady && assetStatus.fullBookVideo
                  ? `${Math.max(1, Math.round(assetStatus.fullBookVideo.durationSeconds / 60))} min • All ${assetStatus.totalChapters} chapters`
                  : `Watch all ${chapters.length} chapters in one continuous movie`}
              </Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.accent} />
          </Pressable>
        ) : null}

        {/* Interactive Book Quiz Card (Works for Uploaded PDFs & Free Public-Domain Books!) */}
        {book.hasFullText && chapters.length > 0 ? (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/quiz/[bookId]',
                params: {
                  bookId: book.id,
                  bookTitle: book.title,
                  author: book.author,
                },
              })
            }
            style={({ pressed }) => [styles.fullMovieCard, pressed && styles.pressed]}
          >
            <View style={[styles.fullMovieIconCircle, { backgroundColor: '#EA580C' }]}>
              <Feather name="help-circle" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.podcastBadgeText}>
                {existingQuiz?.ready
                  ? existingQuiz.bestPercentage !== null
                    ? `QUIZ READY • BEST SCORE ${existingQuiz.bestPercentage}%`
                    : 'BOOK QUIZ READY'
                  : 'INTERACTIVE MASTERY QUIZ'}
              </Text>
              <Text style={styles.podcastTitle}>
                {existingQuiz?.ready
                  ? 'Take Book Mastery Quiz'
                  : 'Generate Quiz from This Book'}
              </Text>
              <Text style={styles.podcastSub}>
                {existingQuiz?.ready && existingQuiz.quiz
                  ? `${existingQuiz.quiz.questionCount} questions • ${existingQuiz.quiz.difficulty} • Instant feedback`
                  : 'Full book or any single chapter • Easy, Medium, or Hard'}
              </Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.accent} />
          </Pressable>
        ) : null}

        {/* Full-text public-domain book: Read or Play Chapter 1 CTAs + All Real Chapters */}
        {book.hasFullText && chapters.length > 0 ? (
          <>
            <View style={styles.dualCtaRow}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Read Ch. 1"
                  variant="secondary"
                  leftIcon={<Feather name="book-open" size={15} color={colors.textPrimary} />}
                  onPress={() =>
                    router.push({
                      pathname: '/chapter/[bookId]/[chapterId]',
                      params: { bookId: book.id, chapterId: chapters[0].id, mode: 'read' },
                    })
                  }
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Animate Ch. 1"
                  variant="primary"
                  leftIcon={<Feather name="play" size={15} color="#FFFFFF" />}
                  onPress={() =>
                    router.push({
                      pathname: '/chapter/[bookId]/[chapterId]',
                      params: { bookId: book.id, chapterId: chapters[0].id, mode: 'play' },
                    })
                  }
                />
              </View>
            </View>

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{`All Chapters (${chapters.length})`}</Text>
              <Text style={styles.sectionHint}>Read full text or animate</Text>
            </View>

            <View style={styles.chapterList}>
              {chapters.map((chapter, idx) => {
                const playKey = `${book.id}:${chapter.id}`;
                const savedOnServer = Boolean(
                  assetStatus?.chapters.find((c) => c.chapterId === chapter.id && c.ready),
                );
                const hasPlay = savedOnServer || Boolean(generatedPlays[playKey]);
                const prevPart = idx > 0 ? chapters[idx - 1].parentPartTitle : null;
                const showPartDivider =
                  Boolean(chapter.parentPartTitle) && chapter.parentPartTitle !== prevPart;
                return (
                  <React.Fragment key={chapter.id}>
                    {showPartDivider ? (
                      <View style={styles.partHeaderRow}>
                        <View style={styles.partHeaderDot} />
                        <Text style={styles.partHeaderText} numberOfLines={2}>
                          {chapter.parentPartTitle}
                        </Text>
                      </View>
                    ) : null}
                    <Pressable
                      onPress={() =>
                        router.push({
                          pathname: '/chapter/[bookId]/[chapterId]',
                          params: { bookId: book.id, chapterId: chapter.id, mode: 'read' },
                        })
                      }
                      style={({ pressed }) => [styles.chapterCard, pressed && styles.pressed]}
                    >
                      <View style={styles.chapterNumBadge}>
                        <Text style={styles.chapterNumText}>{chapter.number}</Text>
                      </View>
                      <View style={styles.chapterBody}>
                        <Text style={styles.chapterTitle} numberOfLines={2}>
                          {chapter.title}
                        </Text>
                        <Text style={styles.chapterPreview} numberOfLines={2}>
                          {chapter.preview}
                        </Text>
                        <View style={styles.chapterMetaRow}>
                          <Feather
                            name={hasPlay ? 'check-circle' : 'book-open'}
                            size={12}
                            color={hasPlay ? '#22C55E' : colors.accent}
                          />
                          <Text
                            style={[
                              styles.chapterMetaText,
                              hasPlay && { color: '#22C55E', fontWeight: '700' },
                            ]}
                          >
                            {hasPlay
                              ? `Play ready • ${chapter.wordCount.toLocaleString()} words`
                              : `${chapter.wordCount.toLocaleString()} words • ${chapter.estimatedReadMinutes} min read • 1 min play`}
                          </Text>
                        </View>
                      </View>
                      <Pressable
                        onPress={() =>
                          router.push({
                            pathname: '/chapter/[bookId]/[chapterId]',
                            params: { bookId: book.id, chapterId: chapter.id, mode: 'play' },
                          })
                        }
                        style={styles.playPillBtn}
                        hitSlop={6}
                      >
                        <Feather name="play" size={14} color="#FFFFFF" />
                      </Pressable>
                    </Pressable>
                  </React.Fragment>
                );
              })}
            </View>

            {/* Optional Supplementary Material (Prefaces, Forewords, Introductions, Guides, Appendices) */}
            {supplementarySections.length > 0 ? (
              <View style={styles.supplementaryBox}>
                <Pressable
                  onPress={() => setShowSupplementary((prev) => !prev)}
                  style={({ pressed }) => [styles.supplementaryToggle, pressed && styles.pressed]}
                >
                  <View style={styles.supplementaryIconWrap}>
                    <Feather name="file-text" size={16} color={colors.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.supplementaryTitle}>
                      {`Preface & Supplementary Material (${supplementarySections.length})`}
                    </Text>
                    <Text style={styles.supplementarySubtitle}>
                      Optional introductions, author notes & reading guides
                    </Text>
                  </View>
                  <Feather
                    name={showSupplementary ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={colors.textMuted}
                  />
                </Pressable>

                {showSupplementary ? (
                  <View style={styles.supplementaryList}>
                    {supplementarySections.map((section) => (
                      <Pressable
                        key={section.id}
                        onPress={() =>
                          router.push({
                            pathname: '/chapter/[bookId]/[chapterId]',
                            params: { bookId: book.id, chapterId: section.id, mode: 'read' },
                          })
                        }
                        style={({ pressed }) => [styles.supplementaryItem, pressed && styles.pressed]}
                      >
                        <View style={{ flex: 1, gap: 3 }}>
                          <Text style={styles.chapterTitle} numberOfLines={2}>
                            {section.title}
                          </Text>
                          <Text style={styles.chapterPreview} numberOfLines={2}>
                            {section.preview}
                          </Text>
                          <Text style={styles.chapterMetaText}>
                            {`${section.wordCount.toLocaleString()} words • ${section.estimatedReadMinutes} min read`}
                          </Text>
                        </View>
                        <Feather name="chevron-right" size={16} color={colors.textMuted} />
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}
          </>
        ) : (
          /* Modern copyrighted title (Open Library): Paste your own chapter notes legally */
          <View style={styles.customBox}>
            <Text style={styles.customTitle}>Animate Your Own Chapter Notes</Text>
            <Text style={styles.customDesc}>
              Because this book is under copyright, full chapters cannot be fetched automatically.
              Paste a chapter summary or your study notes below (min 30 characters) to generate a
              60–90s hand-drawn animated play.
            </Text>
            <TextInput
              value={customTitle}
              onChangeText={setCustomTitle}
              placeholder="Chapter title (e.g., Law 1: Never Outshine the Master)"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
            />
            <TextInput
              value={customNotes}
              onChangeText={setCustomNotes}
              placeholder="Paste chapter notes or key ideas here..."
              placeholderTextColor={colors.textMuted}
              multiline
              textAlignVertical="top"
              style={[styles.input, styles.textArea]}
            />
            <PrimaryButton
              label="Generate Animated Play from Notes"
              variant="primary"
              disabled={customNotes.trim().length < 30}
              leftIcon={<Feather name="film" size={16} color="#FFFFFF" />}
              onPress={handleAnimateCustomNotes}
            />
            <PrimaryButton
              label="Generate Podcast Audio from Notes"
              variant="secondary"
              disabled={customNotes.trim().length < 30}
              leftIcon={<Feather name="headphones" size={16} color={colors.textPrimary} />}
              onPress={() => {
                if (customNotes.trim().length < 30) return;
                router.push({
                  pathname: '/audio-summary/[bookId]',
                  params: {
                    bookId: book.id,
                    bookTitle: book.title,
                    author: book.author,
                    category: book.category,
                    customContent: customNotes.trim(),
                  },
                });
              }}
            />
            <PrimaryButton
              label="Generate Quiz from Notes"
              variant="secondary"
              disabled={customNotes.trim().length < 30}
              leftIcon={<Feather name="help-circle" size={16} color={colors.textPrimary} />}
              onPress={() => {
                if (customNotes.trim().length < 30) return;
                router.push({
                  pathname: '/quiz/[bookId]',
                  params: {
                    bookId: book.id,
                    bookTitle: book.title,
                    author: book.author,
                    customContent: customNotes.trim(),
                  },
                });
              }}
            />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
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
      gap: 12,
    },
    loadingText: {
      ...typography.body,
      color: colors.textMuted,
      textAlign: 'center',
    },
    errorTitle: {
      ...typography.h2,
      color: colors.textPrimary,
    },
    topNav: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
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
    navTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    scrollContent: {
      paddingHorizontal: spacing.xl,
      paddingTop: 20,
      paddingBottom: 36,
    },
    heroBox: {
      flexDirection: 'row',
      gap: 16,
      marginBottom: 16,
    },
    heroInfo: {
      flex: 1,
      justifyContent: 'center',
      gap: 6,
    },
    catPill: {
      alignSelf: 'flex-start',
      backgroundColor: colors.accentSoft,
      paddingHorizontal: 10,
      paddingVertical: 3,
      borderRadius: radii.full,
    },
    catText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.accent,
    },
    bookTitle: {
      ...typography.h2,
      color: colors.textPrimary,
    },
    bookAuthor: {
      fontSize: 14.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    bookSource: {
      fontSize: 12,
      color: colors.textMuted,
    },
    synopsis: {
      ...typography.body,
      fontSize: 14.5,
      color: colors.textSecondary,
      marginBottom: 16,
    },
    podcastCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.accentSoft,
      borderRadius: radii.md,
      padding: 14,
      marginBottom: 16,
      borderWidth: 1.5,
      borderColor: colors.accent,
    },
    podcastIconCircle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: '#F97316',
      alignItems: 'center',
      justifyContent: 'center',
    },
    podcastBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    podcastBadgeText: {
      fontSize: 10.5,
      fontWeight: '800',
      color: colors.accent,
      letterSpacing: 0.5,
    },
    podcastTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    podcastSub: {
      fontSize: 12,
      lineHeight: 17,
      color: colors.textSecondary,
    },
    fullMovieCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.md,
      padding: 14,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    fullMovieIconCircle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: '#EA580C',
      alignItems: 'center',
      justifyContent: 'center',
    },
    dualCtaRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 24,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
    },
    sectionTitle: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    sectionHint: {
      fontSize: 12,
      color: colors.textMuted,
      fontWeight: '600',
    },
    chapterList: {
      gap: 10,
    },
    partHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 10,
      marginBottom: 2,
      paddingHorizontal: 4,
    },
    partHeaderDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.accent,
    },
    partHeaderText: {
      flex: 1,
      fontSize: 12.5,
      fontWeight: '800',
      color: colors.accent,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
    },
    supplementaryBox: {
      marginTop: 22,
      borderRadius: radii.md,
      backgroundColor: colors.surfaceCard,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      overflow: 'hidden',
    },
    supplementaryToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 14,
    },
    supplementaryIconWrap: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    supplementaryTitle: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    supplementarySubtitle: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 1,
    },
    supplementaryList: {
      borderTopWidth: 1,
      borderTopColor: colors.surfaceBorder,
      paddingHorizontal: 14,
      paddingVertical: 8,
      gap: 10,
    },
    supplementaryItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.surfaceBorder,
    },
    chapterCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.md,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    pressed: {
      opacity: 0.85,
    },
    chapterNumBadge: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chapterNumText: {
      fontSize: 13,
      fontWeight: '800',
      color: colors.accent,
    },
    chapterBody: {
      flex: 1,
      gap: 4,
    },
    chapterTitle: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    chapterPreview: {
      fontSize: 12.5,
      lineHeight: 17,
      color: colors.textMuted,
    },
    chapterMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginTop: 2,
    },
    chapterMetaText: {
      fontSize: 11.5,
      color: colors.textSecondary,
    },
    playPillBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: '#F97316',
      alignItems: 'center',
      justifyContent: 'center',
    },
    customBox: {
      backgroundColor: colors.surface,
      borderRadius: radii.lg,
      padding: 16,
      gap: 12,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    customTitle: {
      ...typography.h2,
      fontSize: 18,
      color: colors.textPrimary,
    },
    customDesc: {
      ...typography.body,
      fontSize: 13.5,
      color: colors.textMuted,
    },
    input: {
      backgroundColor: colors.background,
      borderRadius: radii.sm,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
      color: colors.textPrimary,
    },
    textArea: {
      minHeight: 130,
    },
  });
