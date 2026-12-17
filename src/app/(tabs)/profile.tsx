import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { DropletLogo } from '../../components/DropletLogo';
import { PrimaryButton } from '../../components/PrimaryButton';
import { colors, radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { CATEGORY_OPTIONS } from '../../data/onboardingData';

export default function ProfileScreen() {
  const {
    authMethod,
    selectedGoals,
    selectedTopics,
    selectedCategories,
    savedBookIds,
    generatedPlays,
    completedActions,
    completedPlanDays,
    resetOnboarding,
  } = useOnboarding();

  const actionsDoneCount = Object.values(completedActions).filter(Boolean).length;
  const planDaysDoneCount = Object.values(completedPlanDays).filter(Boolean).length;
  const playsCount = Object.keys(generatedPlays).length;

  const categoryLabels = CATEGORY_OPTIONS.filter((c) =>
    selectedCategories.includes(c.id),
  ).map((c) => c.label);

  const handleRestartOnboarding = () => {
    resetOnboarding();
    router.replace('/welcome');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.profileHeader}>
          <View style={styles.avatarCircle}>
            <DropletLogo size={38} />
          </View>
          <Text style={styles.name}>Book2Play Learner</Text>
          <Text style={styles.authTag}>
            {authMethod ? `Signed in with ${authMethod}` : 'Guest learning session'}
          </Text>
        </View>

        {/* Stats Grid */}
        <View style={styles.statsGrid}>
          <StatTile value={savedBookIds.length} label="Saved Books" />
          <StatTile value={playsCount} label="Plays Created" />
          <StatTile value={actionsDoneCount} label="Actions Done" />
          <StatTile value={planDaysDoneCount} label="7-Day Steps" />
        </View>

        {/* Personalization Preferences */}
        <PreferenceBlock
          title="My Goals"
          items={selectedGoals}
          empty="No goals selected yet."
        />
        <PreferenceBlock
          title="Topics of Interest"
          items={selectedTopics}
          empty="No topics selected yet."
        />
        <PreferenceBlock
          title="Followed Categories"
          items={categoryLabels}
          empty="No categories followed yet."
        />

        <View style={styles.buttonStack}>
          <PrimaryButton
            label="Update My Goals & Interests"
            variant="primary"
            onPress={() => router.push('/personalize/goals')}
          />
          <PrimaryButton
            label="Replay Welcome & Onboarding"
            variant="secondary"
            onPress={handleRestartOnboarding}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function StatTile({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.statTile}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function PreferenceBlock({
  title,
  items,
  empty,
}: {
  title: string;
  items: string[];
  empty: string;
}) {
  return (
    <View style={styles.prefCard}>
      <Text style={styles.prefTitle}>{title}</Text>
      {items.length === 0 ? (
        <Text style={styles.prefEmpty}>{empty}</Text>
      ) : (
        <View style={styles.chipWrap}>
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
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 18,
    paddingBottom: 36,
    gap: 14,
  },
  profileHeader: {
    alignItems: 'center',
    marginBottom: 6,
  },
  avatarCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  name: {
    ...typography.h2,
  },
  authTag: {
    ...typography.caption,
    marginTop: 2,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  statTile: {
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  statValue: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.navy,
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
    marginTop: 2,
  },
  prefCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 16,
  },
  prefTitle: {
    ...typography.stepLabel,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  prefEmpty: {
    fontSize: 13.5,
    color: colors.textMuted,
  },
  chipWrap: {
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
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  buttonStack: {
    gap: 10,
    marginTop: 8,
  },
});
