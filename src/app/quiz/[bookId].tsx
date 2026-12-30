import React, { useEffect, useMemo, useState } from 'react';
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
import { PrimaryButton } from '../../components/PrimaryButton';
import { radii, spacing, ThemeColors, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { useTheme } from '../../context/ThemeContext';
import { LibraryBook } from '../../data/publicLibraryData';
import { fetchBookDetail } from '../../services/booksApi';
import {
  BookQuizRecord,
  fetchExistingBookQuiz,
  generateBookQuiz,
  QuizAttemptRecord,
  QuizDifficulty,
  submitQuizAttempt,
} from '../../services/quizApi';

type QuizPhase = 'setup' | 'playing' | 'results';

interface AnswerRecord {
  questionId: string;
  selectedIndex: number;
  correct: boolean;
}

const DIFFICULTY_OPTIONS: Array<{ id: QuizDifficulty; label: string; hint: string }> = [
  { id: 'easy', label: 'Easy', hint: 'Core concepts' },
  { id: 'medium', label: 'Medium', hint: 'Applied ideas' },
  { id: 'hard', label: 'Hard', hint: 'Deep mastery' },
];

const QUESTION_COUNTS = [5, 8, 10] as const;
const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export default function BookQuizScreen() {
  const { bookId, bookTitle, author, chapterId: initialChapterId, customContent } =
    useLocalSearchParams<{
      bookId: string;
      bookTitle?: string;
      author?: string;
      chapterId?: string;
      customContent?: string;
    }>();

  const { authToken } = useOnboarding();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [book, setBook] = useState<LibraryBook | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Setup controls
  const [selectedChapterId, setSelectedChapterId] = useState<string>(
    initialChapterId || 'full-book',
  );
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('medium');
  const [questionCount, setQuestionCount] = useState<number>(5);

  // Quiz state
  const [savedQuiz, setSavedQuiz] = useState<BookQuizRecord | null>(null);
  const [activeQuiz, setActiveQuiz] = useState<BookQuizRecord | null>(null);
  const [bestPercentage, setBestPercentage] = useState<number | null>(null);
  const [attempts, setAttempts] = useState<QuizAttemptRecord[]>([]);
  const [phase, setPhase] = useState<QuizPhase>('setup');

  // Playing state
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [answers, setAnswers] = useState<AnswerRecord[]>([]);
  const [savingScore, setSavingScore] = useState(false);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!bookId) return;
      setLoading(true);
      const [detail, existing] = await Promise.all([
        fetchBookDetail(bookId, authToken),
        fetchExistingBookQuiz(bookId, authToken),
      ]);
      if (!mounted) return;
      setBook(detail);
      if (existing) {
        if (existing.quiz) {
          setSavedQuiz(existing.quiz);
          setDifficulty(existing.quiz.difficulty);
          setQuestionCount(
            existing.quiz.questionCount === 8 || existing.quiz.questionCount === 10
              ? existing.quiz.questionCount
              : 5,
          );
          if (existing.quiz.chapterId && !initialChapterId) {
            setSelectedChapterId(existing.quiz.chapterId);
          }
        }
        setBestPercentage(existing.bestPercentage);
        setAttempts(existing.attempts || []);
      }
      setLoading(false);
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [bookId, authToken, initialChapterId]);

  const startQuizSession = (record: BookQuizRecord) => {
    setActiveQuiz(record);
    setSavedQuiz(record);
    setCurrentIdx(0);
    setSelectedOption(null);
    setAnswers([]);
    setPhase('playing');
  };

  const handleGenerateOrStart = async (forceRegenerate = false) => {
    if (!bookId) return;
    setErrorMsg(null);
    setGenerating(true);
    try {
      const record = await generateBookQuiz(
        {
          bookId,
          bookTitle: book?.title || bookTitle,
          author: book?.author || author,
          chapterId:
            customContent && customContent.trim().length >= 30
              ? 'custom-notes'
              : selectedChapterId === 'full-book'
                ? null
                : selectedChapterId,
          customContent: customContent?.trim() || undefined,
          difficulty,
          questionCount,
          forceRegenerate,
        },
        authToken,
      );
      setGenerating(false);
      startQuizSession(record);
    } catch (err: any) {
      setGenerating(false);
      setErrorMsg(
        err?.message ||
          'Unable to generate quiz right now. Make sure the Book2Play server is running.',
      );
    }
  };

  const handleSelectOption = (optionIdx: number) => {
    if (selectedOption !== null || !activeQuiz) return;
    const q = activeQuiz.quiz.questions[currentIdx];
    const correct = optionIdx === q.correctIndex;
    setSelectedOption(optionIdx);
    setAnswers((prev) => [
      ...prev.filter((a) => a.questionId !== q.id),
      { questionId: q.id, selectedIndex: optionIdx, correct },
    ]);
  };

  const handleNextOrFinish = async () => {
    if (!activeQuiz) return;
    const total = activeQuiz.quiz.questions.length;
    if (currentIdx + 1 < total) {
      setCurrentIdx((i) => i + 1);
      setSelectedOption(null);
      return;
    }

    // Finished! Compute score and persist attempt in Neon
    setPhase('results');
    const finalScore = answers.filter((a) => a.correct).length;
    const pct = Math.round((finalScore / Math.max(1, total)) * 100);
    setBestPercentage((prev) => (prev === null ? pct : Math.max(prev, pct)));

    if (!activeQuiz.id.startsWith('local-quiz-')) {
      setSavingScore(true);
      const res = await submitQuizAttempt(
        activeQuiz.id,
        {
          bookId: activeQuiz.bookId,
          score: finalScore,
          totalQuestions: total,
          answers,
        },
        authToken,
      );
      setSavingScore(false);
      if (res) {
        setBestPercentage(res.bestPercentage);
        setAttempts(res.attempts);
      }
    }
  };

  const displayTitle = book?.title || bookTitle || 'Book Quiz';
  const displayAuthor = book?.author || author || '';
  const chapters = book?.chapters || [];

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

  // =========================================================================
  // PHASE: PLAYING
  // =========================================================================
  if (phase === 'playing' && activeQuiz) {
    const questions = activeQuiz.quiz.questions;
    const q = questions[currentIdx];
    const progressPct = Math.round(((currentIdx + (selectedOption !== null ? 1 : 0)) / questions.length) * 100);
    const runningScore = answers.filter((a) => a.correct).length;
    const isAnswered = selectedOption !== null;
    const isCorrect = isAnswered && selectedOption === q.correctIndex;

    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.topBar}>
          <Pressable
            onPress={() => setPhase('setup')}
            style={styles.iconBtn}
            hitSlop={8}
          >
            <Feather name="x" size={20} color={colors.textPrimary} />
          </Pressable>
          <View style={styles.topCenter}>
            <Text style={styles.topBadge}>
              {`QUESTION ${currentIdx + 1} OF ${questions.length}`}
            </Text>
            <Text style={styles.topTitle} numberOfLines={1}>
              {displayTitle}
            </Text>
          </View>
          <View style={styles.scorePill}>
            <Feather name="award" size={13} color={colors.accent} />
            <Text style={styles.scorePillText}>{`${runningScore}/${questions.length}`}</Text>
          </View>
        </View>

        <View style={styles.progressBarTrack}>
          <View style={[styles.progressBarFill, { width: `${Math.max(8, progressPct)}%` }]} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.metaChipRow}>
            <View style={styles.conceptChip}>
              <Text style={styles.conceptChipText}>{q.conceptTag}</Text>
            </View>
            <View style={styles.chapterChip}>
              <Feather name="book-open" size={11} color={colors.textMuted} />
              <Text style={styles.chapterChipText} numberOfLines={1}>
                {q.chapterReference}
              </Text>
            </View>
          </View>

          <Text style={styles.questionText}>{q.question}</Text>

          <View style={styles.optionsStack}>
            {q.options.map((opt, idx) => {
              const chosen = selectedOption === idx;
              const rightOption = idx === q.correctIndex;

              let borderColor = colors.surfaceBorder;
              let bgColor = colors.surfaceCard;
              let badgeBg = colors.surface;
              let badgeTextColor = colors.textSecondary;

              if (isAnswered) {
                if (rightOption) {
                  borderColor = '#22C55E';
                  bgColor = isDark ? 'rgba(34, 197, 94, 0.16)' : '#F0FDF4';
                  badgeBg = '#22C55E';
                  badgeTextColor = '#FFFFFF';
                } else if (chosen && !rightOption) {
                  borderColor = '#EF4444';
                  bgColor = isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2';
                  badgeBg = '#EF4444';
                  badgeTextColor = '#FFFFFF';
                }
              }

              return (
                <Pressable
                  key={idx}
                  disabled={isAnswered}
                  onPress={() => handleSelectOption(idx)}
                  style={({ pressed }) => [
                    styles.optionCard,
                    { borderColor, backgroundColor: bgColor },
                    !isAnswered && pressed && { opacity: 0.85 },
                  ]}
                >
                  <View style={[styles.optionLetterBadge, { backgroundColor: badgeBg }]}>
                    {isAnswered && rightOption ? (
                      <Feather name="check" size={14} color="#FFFFFF" />
                    ) : isAnswered && chosen && !rightOption ? (
                      <Feather name="x" size={14} color="#FFFFFF" />
                    ) : (
                      <Text style={[styles.optionLetterText, { color: badgeTextColor }]}>
                        {OPTION_LETTERS[idx] || String(idx + 1)}
                      </Text>
                    )}
                  </View>
                  <Text style={styles.optionText}>{opt}</Text>
                </Pressable>
              );
            })}
          </View>

          {isAnswered ? (
            <View
              style={[
                styles.explanationCard,
                {
                  borderColor: isCorrect ? 'rgba(34, 197, 94, 0.4)' : 'rgba(249, 115, 22, 0.4)',
                  backgroundColor: isCorrect
                    ? isDark
                      ? 'rgba(34, 197, 94, 0.12)'
                      : '#F0FDF4'
                    : colors.accentSoft,
                },
              ]}
            >
              <View style={styles.explanationHeader}>
                <Feather
                  name={isCorrect ? 'check-circle' : 'info'}
                  size={16}
                  color={isCorrect ? '#22C55E' : colors.accent}
                />
                <Text
                  style={[
                    styles.explanationTitle,
                    { color: isCorrect ? '#22C55E' : colors.accent },
                  ]}
                >
                  {isCorrect ? 'Spot On!' : 'Key Takeaway'}
                </Text>
              </View>
              <Text style={styles.explanationBody}>{q.explanation}</Text>
            </View>
          ) : null}

          {isAnswered ? (
            <View style={{ marginTop: 4 }}>
              <PrimaryButton
                label={currentIdx + 1 < questions.length ? 'Next Question' : 'View Final Results'}
                variant="primary"
                leftIcon={<Feather name="arrow-right" size={16} color="#FFFFFF" />}
                onPress={handleNextOrFinish}
              />
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // =========================================================================
  // PHASE: RESULTS
  // =========================================================================
  if (phase === 'results' && activeQuiz) {
    const questions = activeQuiz.quiz.questions;
    const finalScore = answers.filter((a) => a.correct).length;
    const pct = Math.round((finalScore / Math.max(1, questions.length)) * 100);
    const verdict =
      pct >= 90
        ? 'Outstanding Mastery!'
        : pct >= 70
          ? 'Great Understanding!'
          : pct >= 50
            ? 'Good Progress!'
            : 'Keep Reviewing — You’ve Got This!';

    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.topBar}>
          <Pressable onPress={() => router.back()} style={styles.iconBtn} hitSlop={8}>
            <Feather name="arrow-left" size={20} color={colors.textPrimary} />
          </Pressable>
          <View style={styles.topCenter}>
            <Text style={styles.topBadge}>QUIZ COMPLETE</Text>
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
          <View style={styles.resultHero}>
            <View style={styles.resultScoreRing}>
              <Text style={styles.resultPctText}>{`${pct}%`}</Text>
              <Text style={styles.resultFractionText}>{`${finalScore}/${questions.length}`}</Text>
            </View>
            <Text style={styles.resultVerdict}>{verdict}</Text>
            <Text style={styles.resultSub}>
              {`${activeQuiz.quiz.scopeLabel} • ${activeQuiz.difficulty.toUpperCase()} difficulty`}
            </Text>
            {bestPercentage !== null ? (
              <View style={styles.savedPill}>
                <Feather name="award" size={13} color="#22C55E" />
                <Text style={styles.savedPillText}>
                  {savingScore
                    ? 'Saving your score...'
                    : `Personal Best: ${bestPercentage}%${attempts.length > 0 ? ` (${attempts.length} attempt${attempts.length === 1 ? '' : 's'})` : ''}`}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.dualRow}>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                label="Retake Quiz"
                variant="secondary"
                leftIcon={<Feather name="rotate-ccw" size={15} color={colors.textPrimary} />}
                onPress={() => startQuizSession(activeQuiz)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                label="New Questions"
                variant="primary"
                leftIcon={<Feather name="refresh-cw" size={15} color="#FFFFFF" />}
                onPress={() => handleGenerateOrStart(true)}
                disabled={generating}
              />
            </View>
          </View>

          <View style={styles.reviewSection}>
            <Text style={styles.sectionLabel}>ANSWER BREAKDOWN &amp; EXPLANATIONS</Text>
            {questions.map((q, idx) => {
              const ans = answers.find((a) => a.questionId === q.id);
              const ok = Boolean(ans?.correct);
              return (
                <View key={q.id} style={styles.reviewCard}>
                  <View style={styles.reviewHeader}>
                    <View
                      style={[
                        styles.reviewStatusBadge,
                        { backgroundColor: ok ? 'rgba(34,197,94,0.16)' : 'rgba(239,68,68,0.16)' },
                      ]}
                    >
                      <Feather
                        name={ok ? 'check' : 'x'}
                        size={13}
                        color={ok ? '#22C55E' : '#EF4444'}
                      />
                    </View>
                    <Text style={styles.reviewQuestion}>
                      {`Q${idx + 1}. ${q.question}`}
                    </Text>
                  </View>
                  {!ok && ans ? (
                    <Text style={styles.reviewWrong}>
                      {`Your answer: ${q.options[ans.selectedIndex] || '—'}`}
                    </Text>
                  ) : null}
                  <Text style={styles.reviewCorrect}>
                    {`Correct answer: ${q.options[q.correctIndex]}`}
                  </Text>
                  <Text style={styles.reviewExplanation}>{q.explanation}</Text>
                </View>
              );
            })}
          </View>

          <PrimaryButton
            label="Back to Book Details"
            variant="secondary"
            onPress={() => router.back()}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // =========================================================================
  // PHASE: SETUP / LAUNCH
  // =========================================================================
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn} hitSlop={8}>
          <Feather name="arrow-left" size={20} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.topCenter}>
          <Text style={styles.topBadge}>BOOK2PLAY QUIZ STUDIO</Text>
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
        <View style={styles.heroCard}>
          <View style={styles.heroIcon}>
            <Feather name="help-circle" size={26} color="#FFFFFF" />
          </View>
          <Text style={styles.heroTitle}>{displayTitle}</Text>
          {displayAuthor ? <Text style={styles.heroAuthor}>{displayAuthor}</Text> : null}
          <Text style={styles.heroDesc}>
            Test how well you remember and can apply this book’s core principles with AI-crafted
            multiple-choice questions and instant explanations.
          </Text>

          {savedQuiz ? (
            <View style={styles.savedPill}>
              <Feather name="check-circle" size={13} color="#22C55E" />
              <Text style={styles.savedPillText}>
                {`Ready (${savedQuiz.questionCount} questions • ${savedQuiz.difficulty})`}
              </Text>
            </View>
          ) : null}

          {bestPercentage !== null ? (
            <Text style={styles.bestScoreNote}>{`Your best score: ${bestPercentage}%`}</Text>
          ) : null}
        </View>

        {/* Quick Play Saved Quiz Banner */}
        {savedQuiz && !generating ? (
          <View style={styles.quickStartCard}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.quickStartLabel}>READY TO PLAY</Text>
              <Text style={styles.quickStartTitle}>{savedQuiz.quiz.quizTitle}</Text>
              <Text style={styles.quickStartSub}>
                {`${savedQuiz.quiz.scopeLabel} • ${savedQuiz.quiz.questions.length} questions • ~${savedQuiz.quiz.estimatedMinutes} min`}
              </Text>
            </View>
            <PrimaryButton
              label="Start Saved Quiz"
              variant="primary"
              leftIcon={<Feather name="play" size={15} color="#FFFFFF" />}
              onPress={() => startQuizSession(savedQuiz)}
            />
          </View>
        ) : null}

        {/* Customization Panel */}
        <View style={styles.configCard}>
          <Text style={styles.sectionLabel}>CUSTOMIZE QUIZ</Text>

          {!customContent && chapters.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.fieldLabel}>Quiz Scope</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipScroll}
              >
                <Pressable
                  onPress={() => setSelectedChapterId('full-book')}
                  style={[
                    styles.choiceChip,
                    selectedChapterId === 'full-book' && styles.choiceChipActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.choiceChipText,
                      selectedChapterId === 'full-book' && styles.choiceChipTextActive,
                    ]}
                  >
                    {`Full Book (${chapters.length} ch.)`}
                  </Text>
                </Pressable>
                {chapters.map((ch) => {
                  const active = selectedChapterId === ch.id;
                  return (
                    <Pressable
                      key={ch.id}
                      onPress={() => setSelectedChapterId(ch.id)}
                      style={[styles.choiceChip, active && styles.choiceChipActive]}
                    >
                      <Text
                        style={[styles.choiceChipText, active && styles.choiceChipTextActive]}
                        numberOfLines={1}
                      >
                        {`Ch. ${ch.number}`}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          <View style={{ gap: 8 }}>
            <Text style={styles.fieldLabel}>Difficulty</Text>
            <View style={styles.optionRow}>
              {DIFFICULTY_OPTIONS.map((opt) => {
                const active = difficulty === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => setDifficulty(opt.id)}
                    style={[styles.segmentBox, active && styles.segmentBoxActive]}
                  >
                    <Text style={[styles.segmentTitle, active && styles.segmentTitleActive]}>
                      {opt.label}
                    </Text>
                    <Text style={[styles.segmentHint, active && styles.segmentHintActive]}>
                      {opt.hint}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: 8 }}>
            <Text style={styles.fieldLabel}>Number of Questions</Text>
            <View style={styles.optionRow}>
              {QUESTION_COUNTS.map((cnt) => {
                const active = questionCount === cnt;
                return (
                  <Pressable
                    key={cnt}
                    onPress={() => setQuestionCount(cnt)}
                    style={[styles.segmentBox, active && styles.segmentBoxActive]}
                  >
                    <Text style={[styles.segmentTitle, active && styles.segmentTitleActive]}>
                      {`${cnt} Questions`}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          {generating ? (
            <View style={styles.generatingBox}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={styles.generatingText}>Processing...</Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <PrimaryButton
                label={savedQuiz ? 'Open / Generate Selected Quiz' : 'Generate Book Quiz'}
                variant="primary"
                leftIcon={<Feather name="zap" size={16} color="#FFFFFF" />}
                onPress={() => handleGenerateOrStart(false)}
              />
              {savedQuiz ? (
                <PrimaryButton
                  label="Force Fresh New Questions"
                  variant="secondary"
                  leftIcon={<Feather name="refresh-cw" size={15} color={colors.textPrimary} />}
                  onPress={() => handleGenerateOrStart(true)}
                />
              ) : null}
            </View>
          )}
        </View>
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
    scorePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radii.full,
      backgroundColor: colors.accentSoft,
    },
    scorePillText: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.accent,
    },
    progressBarTrack: {
      height: 4,
      width: '100%',
      backgroundColor: colors.progressTrack,
    },
    progressBarFill: {
      height: '100%',
      backgroundColor: '#F97316',
    },
    scrollContent: {
      paddingHorizontal: spacing.xl,
      paddingTop: 18,
      paddingBottom: 42,
      gap: 16,
    },
    heroCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.xl,
      padding: 20,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      alignItems: 'center',
      gap: 8,
    },
    heroIcon: {
      width: 54,
      height: 54,
      borderRadius: 27,
      backgroundColor: '#F97316',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 2,
    },
    heroTitle: {
      ...typography.h2,
      fontSize: 20,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    heroAuthor: {
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    heroDesc: {
      ...typography.body,
      fontSize: 13.5,
      color: colors.textMuted,
      textAlign: 'center',
    },
    savedPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: 'rgba(34, 197, 94, 0.14)',
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: radii.full,
      marginTop: 4,
    },
    savedPillText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#22C55E',
    },
    bestScoreNote: {
      fontSize: 12.5,
      fontWeight: '700',
      color: colors.accent,
    },
    quickStartCard: {
      backgroundColor: colors.accentSoft,
      borderRadius: radii.lg,
      padding: 16,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(249, 115, 22, 0.35)' : '#FED7AA',
      gap: 12,
    },
    quickStartLabel: {
      fontSize: 10.5,
      fontWeight: '800',
      color: colors.accent,
      letterSpacing: 0.5,
    },
    quickStartTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    quickStartSub: {
      fontSize: 13,
      color: colors.textSecondary,
    },
    configCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.lg,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      gap: 16,
    },
    sectionLabel: {
      ...typography.stepLabel,
      color: colors.textMuted,
    },
    fieldLabel: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    chipScroll: {
      gap: 8,
      paddingRight: 8,
    },
    choiceChip: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radii.full,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    choiceChipActive: {
      backgroundColor: '#F97316',
      borderColor: '#F97316',
    },
    choiceChipText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    choiceChipTextActive: {
      color: '#FFFFFF',
    },
    optionRow: {
      flexDirection: 'row',
      gap: 8,
    },
    segmentBox: {
      flex: 1,
      paddingVertical: 11,
      paddingHorizontal: 8,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.surfaceBorder,
      alignItems: 'center',
      gap: 2,
    },
    segmentBoxActive: {
      backgroundColor: colors.accentSoft,
      borderColor: '#F97316',
    },
    segmentTitle: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    segmentTitleActive: {
      color: colors.accent,
    },
    segmentHint: {
      fontSize: 11,
      color: colors.textMuted,
    },
    segmentHintActive: {
      color: colors.accent,
    },
    generatingBox: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      paddingVertical: 14,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
    },
    generatingText: {
      fontSize: 13.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    errorBox: {
      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2',
      borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA',
      borderWidth: 1,
      borderRadius: radii.sm,
      padding: 12,
    },
    errorText: {
      fontSize: 13,
      fontWeight: '600',
      color: isDark ? '#FCA5A5' : '#B91C1C',
    },
    metaChipRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    conceptChip: {
      backgroundColor: colors.accentSoft,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radii.full,
    },
    conceptChipText: {
      fontSize: 11.5,
      fontWeight: '800',
      color: colors.accent,
    },
    chapterChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.surface,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radii.full,
      maxWidth: '70%',
    },
    chapterChipText: {
      fontSize: 11.5,
      fontWeight: '600',
      color: colors.textMuted,
    },
    questionText: {
      fontSize: 19,
      lineHeight: 27,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    optionsStack: {
      gap: 10,
    },
    optionCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 14,
      borderRadius: radii.md,
      borderWidth: 1.5,
    },
    optionLetterBadge: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optionLetterText: {
      fontSize: 13,
      fontWeight: '800',
    },
    optionText: {
      flex: 1,
      fontSize: 14.5,
      lineHeight: 21,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    explanationCard: {
      borderRadius: radii.md,
      padding: 14,
      borderWidth: 1,
      gap: 6,
    },
    explanationHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    explanationTitle: {
      fontSize: 13.5,
      fontWeight: '800',
    },
    explanationBody: {
      fontSize: 13.5,
      lineHeight: 20,
      color: colors.textPrimary,
    },
    resultHero: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.xl,
      padding: 22,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      alignItems: 'center',
      gap: 8,
    },
    resultScoreRing: {
      width: 108,
      height: 108,
      borderRadius: 54,
      borderWidth: 5,
      borderColor: '#F97316',
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 4,
    },
    resultPctText: {
      fontSize: 28,
      fontWeight: '900',
      color: colors.accent,
    },
    resultFractionText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    resultVerdict: {
      fontSize: 20,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    resultSub: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textMuted,
    },
    dualRow: {
      flexDirection: 'row',
      gap: 10,
    },
    reviewSection: {
      gap: 10,
    },
    reviewCard: {
      backgroundColor: colors.surfaceCard,
      borderRadius: radii.md,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      gap: 6,
    },
    reviewHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
    },
    reviewStatusBadge: {
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    reviewQuestion: {
      flex: 1,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    reviewWrong: {
      fontSize: 12.5,
      fontWeight: '600',
      color: '#EF4444',
    },
    reviewCorrect: {
      fontSize: 12.5,
      fontWeight: '700',
      color: '#22C55E',
    },
    reviewExplanation: {
      fontSize: 12.5,
      lineHeight: 18,
      color: colors.textSecondary,
    },
  });
