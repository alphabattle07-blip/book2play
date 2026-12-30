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
import { router } from 'expo-router';
import { BookCard } from '../../components/BookCard';
import { Book2PlayLogo } from '../../components/DropletLogo';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ThemeToggleButton } from '../../components/ThemeToggleButton';
import { radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { useTheme } from '../../context/ThemeContext';
import {
  LIBRARY_CATEGORIES,
  LibraryBook,
  LOCAL_PUBLIC_BOOKS,
} from '../../data/publicLibraryData';
import { fetchPublicBooks } from '../../services/booksApi';

export default function ForYouScreen() {
  const { selectedGoals, selectedCategories, dailyMinutesGoal } = useOnboarding();
  const { colors } = useTheme();
  const [selectedCategory, setSelectedCategory] = useState<string>(
    selectedCategories[0] || 'All',
  );
  const [books, setBooks] = useState<LibraryBook[]>(LOCAL_PUBLIC_BOOKS);
  const [source, setSource] = useState<string>('curated');
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    if (selectedCategories.length > 0 && selectedCategory === 'All') {
      setSelectedCategory(selectedCategories[0]);
    }
  }, [selectedCategories]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      const res = await fetchPublicBooks({ topic: selectedCategory });
      if (mounted) {
        setBooks(res.books);
        setSource(res.source);
        setLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [selectedCategory]);

  const featuredBooks = LOCAL_PUBLIC_BOOKS.filter((b) => b.isFeatured);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Top brand bar */}
        <View style={styles.topBar}>
          <View style={styles.brandRow}>
            <Book2PlayLogo size={28} />
            <Text style={[styles.brandText, { color: colors.textPrimary }]}>Book2Play</Text>
          </View>
          <View style={styles.topActions}>
            <ThemeToggleButton compact />
            <Pressable
              onPress={() =>
                router.push({ pathname: '/(tabs)/library', params: { action: 'upload' } })
              }
              style={[styles.uploadQuickBtn, { backgroundColor: '#F97316' }]}
              hitSlop={6}
            >
              <Feather name="upload" size={14} color="#FFFFFF" />
              <Text style={styles.uploadQuickText}>PDF</Text>
            </Pressable>
            <Pressable
              onPress={() => router.push('/(tabs)/explore')}
              style={[
                styles.searchIconBtn,
                { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
              ]}
              hitSlop={8}
            >
              <Feather name="search" size={18} color={colors.textPrimary} />
            </Pressable>
          </View>
        </View>

        <Text style={[styles.greeting, { color: colors.textPrimary }]}>For You</Text>
        <Text style={[styles.subGreeting, { color: colors.textMuted }]}>
          {selectedGoals.length > 0
            ? `${dailyMinutesGoal}m/day goal • ${selectedGoals.slice(0, 2).join(' • ')}`
            : `${dailyMinutesGoal}m/day goal • Turn any book chapter into a 60–90s animated play.`}
        </Text>

        {/* Featured Daily Animated Play Hero Card */}
        <View
          style={[
            styles.heroCard,
            { backgroundColor: colors.accentSoft, borderColor: colors.surfaceBorder },
          ]}
        >
          <View style={styles.heroBadgeRow}>
            <View style={[styles.heroBadge, { backgroundColor: colors.white }]}>
              <Feather name="film" size={12} color={colors.accent} />
              <Text style={[styles.heroBadgeText, { color: colors.accent }]}>
                DAILY ANIMATED PLAY • 85 SEC
              </Text>
            </View>
          </View>
          <Text style={[styles.heroTitle, { color: colors.textPrimary }]}>
            Atomic Habits — Chapter 1
          </Text>
          <Text style={[styles.heroDesc, { color: colors.textSecondary }]}>
            Watch Maya &amp; Coach Leo break down how 1% daily improvements compound 37× in one
            year—complete with 3 lessons, 5 actions &amp; a 7-day plan.
          </Text>
          <PrimaryButton
            label="Watch Animated Play"
            variant="primary"
            leftIcon={<Feather name="play" size={16} color="#FFFFFF" />}
            onPress={() => router.push('/chapter/atomic-habits/chapter-1')}
          />
        </View>

        {/* Featured 15-Min Educational Podcast Banner */}
        <Pressable
          onPress={() =>
            router.push({
              pathname: '/audio-summary/[bookId]',
              params: {
                bookId: 'gutenberg-2680',
                bookTitle: 'Meditations',
                author: 'Marcus Aurelius',
                category: 'Philosophy',
              },
            })
          }
          style={({ pressed }) => [
            styles.podcastBanner,
            {
              backgroundColor: colors.surfaceCard,
              borderColor: colors.surfaceBorder,
            },
            pressed && { opacity: 0.88 },
          ]}
        >
          <View style={styles.podcastIcon}>
            <Feather name="headphones" size={20} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.podcastEyebrow, { color: colors.accent }]}>
              15-MIN EDUCATIONAL PODCAST
            </Text>
            <Text style={[styles.podcastHeadline, { color: colors.textPrimary }]}>
              Meditations — Marcus Aurelius
            </Text>
            <Text style={[styles.podcastBody, { color: colors.textMuted }]}>
              Full-book deep-dive audio • 6 parts • Key takeaways &amp; challenge
            </Text>
          </View>
          <Feather name="chevron-right" size={18} color={colors.accent} />
        </Pressable>

        {/* Featured Free Public-Domain Classics */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            Ready-to-Play Classics
          </Text>
          <Pressable onPress={() => router.push('/(tabs)/explore')}>
            <Text style={[styles.seeAll, { color: colors.accent }]}>Explore 70K+ Books</Text>
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.horizontalList}
        >
          {featuredBooks.map((book) => (
            <BookCard
              key={book.id}
              book={book}
              variant="vertical"
              onPress={() => router.push(`/book/${book.id}`)}
            />
          ))}
        </ScrollView>

        {/* Category Filter Pills */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            Free Public Library
          </Text>
          <Text style={[styles.sourceTag, { color: colors.textMuted }]}>
            {source.includes('gutendex') ? 'Project Gutenberg Live' : 'Offline Ready'}
          </Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {LIBRARY_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => setSelectedCategory(cat)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.accent : colors.surface,
                    borderColor: active ? colors.accent : colors.surfaceBorder,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? '#FFFFFF' : colors.textPrimary },
                  ]}
                >
                  {cat}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Filtered Books List */}
        {loading ? (
          <View style={styles.loaderWrap}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={[styles.loaderText, { color: colors.textMuted }]}>
              Loading free public-domain books...
            </Text>
          </View>
        ) : (
          <View style={styles.listStack}>
            {books.slice(0, 10).map((book) => (
              <BookCard
                key={book.id}
                book={book}
                variant="row"
                onPress={() => router.push(`/book/${book.id}`)}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingBottom: 32,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    paddingBottom: 14,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandText: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadQuickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: radii.full,
  },
  uploadQuickText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  greeting: {
    ...typography.hero,
    marginBottom: 4,
  },
  subGreeting: {
    ...typography.body,
    marginBottom: 18,
  },
  heroCard: {
    borderRadius: radii.lg,
    padding: 18,
    marginBottom: 14,
    gap: 10,
    borderWidth: 1,
  },
  podcastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radii.lg,
    padding: 14,
    marginBottom: 24,
    borderWidth: 1,
  },
  podcastIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F97316',
    alignItems: 'center',
    justifyContent: 'center',
  },
  podcastEyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  podcastHeadline: {
    fontSize: 15,
    fontWeight: '700',
  },
  podcastBody: {
    fontSize: 12,
  },
  heroBadgeRow: {
    flexDirection: 'row',
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.full,
  },
  heroBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  heroTitle: {
    ...typography.h2,
  },
  heroDesc: {
    ...typography.body,
    fontSize: 14,
    marginBottom: 4,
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
  },
  seeAll: {
    fontSize: 13,
    fontWeight: '700',
  },
  sourceTag: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  horizontalList: {
    gap: 12,
    paddingBottom: 22,
  },
  chipsRow: {
    gap: 8,
    paddingBottom: 14,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  loaderWrap: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 8,
  },
  loaderText: {
    ...typography.caption,
  },
  listStack: {
    gap: 10,
  },
});
