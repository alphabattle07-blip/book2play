import React, { useEffect, useState } from 'react';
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
import { BookCoverThumb } from '../../components/BookCard';
import { PrimaryButton } from '../../components/PrimaryButton';
import { colors, radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { LibraryBook } from '../../data/publicLibraryData';
import { fetchBookDetail } from '../../services/booksApi';

export default function BookDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { savedBookIds, toggleSaveBook, generatedPlays } = useOnboarding();
  const [book, setBook] = useState<LibraryBook | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!id) return;
      setLoading(true);
      const detail = await fetchBookDetail(id);
      if (mounted) {
        setBook(detail);
        setLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [id]);

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="small" color={colors.blue} />
          <Text style={styles.loadingText}>Loading book &amp; parsing chapters...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!book) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text style={styles.errorTitle}>Book not found</Text>
          <PrimaryButton label="Go Back" variant="secondary" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  const isSaved = savedBookIds.includes(book.id);
  const chapters = book.chapters || [];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topNav}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn} hitSlop={8}>
          <Feather name="arrow-left" size={20} color={colors.navy} />
        </Pressable>
        <Text style={styles.navTitle} numberOfLines={1}>
          Book Details
        </Text>
        <Pressable onPress={() => toggleSaveBook(book.id)} style={styles.iconBtn} hitSlop={8}>
          <Feather
            name="bookmark"
            size={20}
            color={isSaved ? colors.blue : colors.navy}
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
              {book.gutenbergId
                ? `Free Public Domain • Gutenberg #${book.gutenbergId}`
                : 'Free Public Library Edition'}
            </Text>
          </View>
        </View>

        <Text style={styles.synopsis}>{book.synopsis}</Text>

        {chapters.length > 0 ? (
          <View style={styles.ctaRow}>
            <PrimaryButton
              label="Play Chapter 1 Animation"
              variant="primary"
              leftIcon={<Feather name="play" size={16} color={colors.navy} />}
              onPress={() => router.push(`/chapter/${book.id}/${chapters[0].id}`)}
            />
          </View>
        ) : null}

        {/* Chapters List */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{`Chapters (${chapters.length})`}</Text>
          <Text style={styles.sectionHint}>Tap any chapter to animate</Text>
        </View>

        <View style={styles.chapterList}>
          {chapters.map((chapter) => {
            const playKey = `${book.id}:${chapter.id}`;
            const hasPlay = Boolean(generatedPlays[playKey]);
            return (
              <Pressable
                key={chapter.id}
                onPress={() => router.push(`/chapter/${book.id}/${chapter.id}`)}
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
                      name={hasPlay ? 'check-circle' : 'film'}
                      size={13}
                      color={hasPlay ? '#15803D' : colors.blue}
                    />
                    <Text
                      style={[
                        styles.chapterMetaText,
                        hasPlay && { color: '#15803D', fontWeight: '700' },
                      ]}
                    >
                      {hasPlay
                        ? 'Animated play ready'
                        : `~${chapter.estimatedPlayMinutes} min hand-drawn play • ${chapter.wordCount} words`}
                    </Text>
                  </View>
                </View>
                <Feather name="play-circle" size={22} color={colors.navy} />
              </Pressable>
            );
          })}
        </View>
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
  loadingText: {
    ...typography.body,
    color: colors.textMuted,
  },
  errorTitle: {
    ...typography.h2,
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
    backgroundColor: colors.blueSoft,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radii.full,
  },
  catText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.blue,
  },
  bookTitle: {
    ...typography.h2,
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
    marginBottom: 18,
  },
  ctaRow: {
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
    backgroundColor: colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chapterNumText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.blue,
  },
  chapterBody: {
    flex: 1,
    gap: 4,
  },
  chapterTitle: {
    fontSize: 15,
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
});
