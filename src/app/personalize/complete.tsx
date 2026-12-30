import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { BookCoverThumb } from '../../components/BookCard';
import { Book2PlayLogo } from '../../components/DropletLogo';
import { PrimaryButton } from '../../components/PrimaryButton';
import { radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { useTheme } from '../../context/ThemeContext';
import { CATEGORY_OPTIONS } from '../../data/onboardingData';
import { LOCAL_PUBLIC_BOOKS } from '../../data/publicLibraryData';

export default function PersonalizeCompleteScreen() {
  const {
    userName,
    authMethod,
    dailyMinutesGoal,
    selectedGoals,
    selectedCategories,
    savedBookIds,
    uploadedBooks,
    completeOnboarding,
  } = useOnboarding();
  const { colors } = useTheme();

  const allBooks = [...uploadedBooks, ...LOCAL_PUBLIC_BOOKS];
  const savedBooks = allBooks.filter((b) => savedBookIds.includes(b.id));
  const savedCategoryLabels = CATEGORY_OPTIONS.filter((c) =>
    selectedCategories.includes(c.id),
  ).map((c) => c.label);

  const handleEnterLibrary = () => {
    completeOnboarding();
    router.replace('/(tabs)');
  };

  const handleWatchFirstPlay = () => {
    completeOnboarding();
    router.replace('/chapter/atomic-habits/chapter-1');
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Book2PlayLogo size={54} />
            <Text style={[styles.headline, { color: colors.textPrimary }]}>
              {userName ? `${userName}, your space is ready` : 'Your Book2Play space is ready'}
            </Text>
            <Text style={[styles.subtitle, { color: colors.textMuted }]}>
              Daily goal:{' '}
              <Text style={[styles.bold, { color: colors.textPrimary }]}>
                {dailyMinutesGoal} min/day
              </Text>
              {authMethod ? ` • Synced via ${authMethod}` : ' • Saved locally on device'}
            </Text>
          </View>

          <SummarySection
            title="Your Goals"
            items={selectedGoals}
            emptyLabel="General learning & daily plays"
          />
          <SummarySection
            title="Followed Topics"
            items={savedCategoryLabels}
            emptyLabel="All categories enabled"
          />

          <View
            style={[
              styles.section,
              { backgroundColor: colors.surfaceCard, borderColor: colors.surfaceBorder },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
              Ready in Your Library ({savedBooks.length})
            </Text>
            <View style={styles.savedBooksList}>
              {savedBooks.slice(0, 4).map((book) => (
                <Pressable
                  key={book.id}
                  onPress={() => {
                    completeOnboarding();
                    router.replace(`/book/${book.id}`);
                  }}
                  style={[
                    styles.savedBookRow,
                    { backgroundColor: colors.background, borderColor: colors.surfaceBorder },
                  ]}
                >
                  <BookCoverThumb book={book} width={40} height={56} />
                  <View style={styles.savedBookCopy}>
                    <Text
                      style={[styles.savedBookTitle, { color: colors.textPrimary }]}
                      numberOfLines={1}
                    >
                      {book.title}
                    </Text>
                    <Text
                      style={[styles.savedBookAuthor, { color: colors.textMuted }]}
                      numberOfLines={1}
                    >
                      {book.author} • {book.category}
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={16} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          </View>
        </ScrollView>

        <View
          style={[
            styles.footer,
            { backgroundColor: colors.background, borderTopColor: colors.surfaceBorder },
          ]}
        >
          <PrimaryButton
            label="Watch Your First 85s Play"
            variant="primary"
            leftIcon={<Feather name="play" size={16} color="#FFFFFF" />}
            onPress={handleWatchFirstPlay}
          />
          <View style={{ height: 10 }} />
          <PrimaryButton
            label="Go to For You Feed"
            variant="secondary"
            onPress={handleEnterLibrary}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

function SummarySection({
  title,
  items,
  emptyLabel,
}: {
  title: string;
  items: string[];
  emptyLabel: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.section,
        { backgroundColor: colors.surfaceCard, borderColor: colors.surfaceBorder },
      ]}
    >
      <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>{title}</Text>
      {items.length === 0 ? (
        <Text style={[styles.emptyText, { color: colors.textMuted }]}>{emptyLabel}</Text>
      ) : (
        <View style={styles.chipRow}>
          {items.map((item) => (
            <View
              key={item}
              style={[
                styles.chip,
                { backgroundColor: colors.background, borderColor: colors.surfaceBorder },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.textPrimary }]}>{item}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 28,
    paddingBottom: spacing.xl,
  },
  header: {
    alignItems: 'center',
    marginBottom: 24,
  },
  headline: {
    ...typography.h1,
    textAlign: 'center',
    marginTop: 14,
    marginBottom: 6,
  },
  subtitle: {
    ...typography.body,
    textAlign: 'center',
  },
  bold: {
    fontWeight: '700',
  },
  section: {
    borderRadius: radii.md,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
  },
  sectionTitle: {
    ...typography.stepLabel,
    marginBottom: 10,
    textTransform: 'uppercase',
  },
  emptyText: {
    ...typography.body,
    fontSize: 13.5,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderRadius: radii.full,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  savedBooksList: {
    gap: 8,
  },
  savedBookRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: radii.sm,
    borderWidth: 1,
  },
  savedBookCopy: {
    flex: 1,
    gap: 2,
  },
  savedBookTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  savedBookAuthor: {
    fontSize: 12,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    borderTopWidth: 1,
  },
});
