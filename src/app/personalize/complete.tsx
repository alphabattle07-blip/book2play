import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { DropletLogo } from '../../components/DropletLogo';
import { PrimaryButton } from '../../components/PrimaryButton';
import { colors, radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { CATEGORY_OPTIONS, PICKABLE_TITLES } from '../../data/onboardingData';

export default function PersonalizeCompleteScreen() {
  const {
    authMethod,
    selectedGoals,
    selectedTopics,
    selectedCategories,
    selectedTitles,
    resetOnboarding,
  } = useOnboarding();

  const savedBooks = PICKABLE_TITLES.filter((t) => selectedTitles.includes(t.id));
  const savedCategoryLabels = CATEGORY_OPTIONS.filter((c) =>
    selectedCategories.includes(c.id),
  ).map((c) => c.label);

  const handleRestart = () => {
    resetOnboarding();
    router.replace('/');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <DropletLogo size={54} />
            <Text style={styles.headline}>Your Book2Play space is ready</Text>
            <Text style={styles.subtitle}>
              We&apos;ve tailored your recommendations based on your preferences
              {authMethod ? ` (signed in with ${authMethod})` : ''}.
            </Text>
          </View>

          <SummarySection title="Goals" items={selectedGoals} emptyLabel="None selected" />
          <SummarySection title="Topics" items={selectedTopics} emptyLabel="None selected" />
          <SummarySection
            title="Categories"
            items={savedCategoryLabels}
            emptyLabel="None selected"
          />
          <SummarySection
            title="Saved Titles"
            items={savedBooks.map((b) => b.title.replace('\n', ' '))}
            emptyLabel="Skipped for now"
          />
        </ScrollView>

        <View style={styles.footer}>
          <PrimaryButton
            label="Enter Book2Play Library"
            variant="primary"
            onPress={() => router.replace('/(tabs)')}
          />
          <View style={{ height: 10 }} />
          <PrimaryButton
            label="Restart Onboarding"
            variant="secondary"
            onPress={handleRestart}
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
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {items.length === 0 ? (
        <Text style={styles.emptyText}>{emptyLabel}</Text>
      ) : (
        <View style={styles.chipRow}>
          {items.map((item) => (
            <View key={item} style={styles.chip}>
              <Text style={styles.chipText}>{item}</Text>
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
    backgroundColor: colors.white,
  },
  container: {
    flex: 1,
    backgroundColor: colors.white,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 32,
    paddingBottom: spacing.xl,
  },
  header: {
    alignItems: 'center',
    marginBottom: 28,
  },
  headline: {
    ...typography.h1,
    textAlign: 'center',
    marginTop: 14,
    marginBottom: 8,
  },
  subtitle: {
    ...typography.body,
    textAlign: 'center',
    color: colors.textMuted,
  },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 16,
    marginBottom: 12,
  },
  sectionTitle: {
    ...typography.stepLabel,
    marginBottom: 10,
    textTransform: 'uppercase',
  },
  emptyText: {
    ...typography.body,
    fontSize: 14,
    color: colors.textMuted,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    backgroundColor: colors.white,
    borderRadius: radii.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },
});
