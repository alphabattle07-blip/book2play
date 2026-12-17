import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { BookCard } from '../../components/BookCard';
import { PrimaryButton } from '../../components/PrimaryButton';
import { colors, radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { LOCAL_PUBLIC_BOOKS } from '../../data/publicLibraryData';

export default function MyLibraryScreen() {
  const { savedBookIds, generatedPlays } = useOnboarding();
  const [segment, setSegment] = useState<'saved' | 'plays'>('saved');

  const savedBooks = LOCAL_PUBLIC_BOOKS.filter((b) => savedBookIds.includes(b.id));
  const playList = Object.values(generatedPlays).sort((a, b) =>
    b.completedAt.localeCompare(a.completedAt),
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>My Library</Text>
          <View style={styles.segmentRow}>
            <Pressable
              onPress={() => setSegment('saved')}
              style={[styles.segmentBtn, segment === 'saved' && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, segment === 'saved' && styles.segmentTextActive]}>
                {`Saved Books (${savedBooks.length})`}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setSegment('plays')}
              style={[styles.segmentBtn, segment === 'plays' && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, segment === 'plays' && styles.segmentTextActive]}>
                {`Animated Plays (${playList.length})`}
              </Text>
            </Pressable>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {segment === 'saved' ? (
            savedBooks.length === 0 ? (
              <View style={styles.emptyCard}>
                <Feather name="bookmark" size={28} color={colors.textMuted} />
                <Text style={styles.emptyTitle}>No saved books yet</Text>
                <Text style={styles.emptyBody}>
                  Explore our free public library and bookmark books to turn their chapters into
                  animated plays.
                </Text>
                <PrimaryButton
                  label="Explore Public Library"
                  onPress={() => router.push('/(tabs)/explore')}
                />
              </View>
            ) : (
              <View style={styles.stack}>
                {savedBooks.map((book) => (
                  <BookCard
                    key={book.id}
                    book={book}
                    variant="row"
                    onPress={() => router.push(`/book/${book.id}`)}
                  />
                ))}
              </View>
            )
          ) : playList.length === 0 ? (
            <View style={styles.emptyCard}>
              <Feather name="film" size={28} color={colors.blue} />
              <Text style={styles.emptyTitle}>No generated plays yet</Text>
              <Text style={styles.emptyBody}>
                Open any book chapter and tap &ldquo;Generate Animated Play&rdquo; to create your
                first 60–90s hand-drawn educational video.
              </Text>
              <PrimaryButton
                label="Try Sample Play Now"
                onPress={() => router.push('/chapter/atomic-habits/chapter-1')}
              />
            </View>
          ) : (
            <View style={styles.stack}>
              {playList.map((play) => (
                <Pressable
                  key={play.key}
                  onPress={() => router.push(`/chapter/${play.bookId}/${play.chapterId}`)}
                  style={styles.playCard}
                >
                  <View style={styles.playIcon}>
                    <Feather name="play" size={18} color={colors.navy} />
                  </View>
                  <View style={styles.playMeta}>
                    <Text style={styles.playBook}>{play.bookTitle}</Text>
                    <Text style={styles.playChapter} numberOfLines={2}>
                      {play.chapterTitle}
                    </Text>
                    {play.durationSeconds ? (
                      <Text style={styles.playDur}>{`${Math.round(play.durationSeconds)}s animated play`}</Text>
                    ) : null}
                  </View>
                  <Feather name="chevron-right" size={18} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.white,
  },
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: spacing.xl,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
    gap: 14,
  },
  title: {
    ...typography.hero,
  },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: colors.white,
    shadowColor: '#032330',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  segmentTextActive: {
    color: colors.textPrimary,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 16,
    paddingBottom: 32,
  },
  stack: {
    gap: 10,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
  },
  emptyTitle: {
    ...typography.h2,
    fontSize: 18,
  },
  emptyBody: {
    ...typography.body,
    fontSize: 14,
    textAlign: 'center',
    color: colors.textMuted,
    marginBottom: 8,
  },
  playCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.blueSoft,
    borderRadius: radii.md,
    padding: 14,
  },
  playIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.brandGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playMeta: {
    flex: 1,
    gap: 2,
  },
  playBook: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.blue,
    textTransform: 'uppercase',
  },
  playChapter: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  playDur: {
    fontSize: 12,
    color: colors.textMuted,
  },
});
