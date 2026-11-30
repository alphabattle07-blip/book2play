import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { PrimaryButton } from '../../components/PrimaryButton';
import { StepHeader } from '../../components/StepHeader';
import { colors, radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { GOAL_OPTIONS } from '../../data/onboardingData';

export default function GoalsScreen() {
  const { selectedGoals, toggleGoal } = useOnboarding();

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <StepHeader step={1} totalSteps={4} />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.headline}>
            Welcome to Book2Play! What are your biggest goals right now?
          </Text>
          <Text style={styles.helper}>You can always update your answers.</Text>

          <View style={styles.optionsList}>
            {GOAL_OPTIONS.map((goal) => {
              const selected = selectedGoals.includes(goal);
              return (
                <Pressable
                  key={goal}
                  onPress={() => toggleGoal(goal)}
                  style={({ pressed }) => [
                    styles.optionCard,
                    selected && styles.optionCardSelected,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.optionText}>{goal}</Text>
                  {selected ? (
                    <Feather name="check" size={18} color={colors.blue} />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <PrimaryButton
            label="Next"
            variant="primary"
            onPress={() => router.push('/personalize/social-proof')}
          />
        </View>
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
    backgroundColor: colors.white,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  headline: {
    ...typography.h1,
    marginBottom: 8,
  },
  helper: {
    ...typography.body,
    fontSize: 14,
    color: colors.textMuted,
    marginBottom: 24,
  },
  optionsList: {
    gap: 14,
  },
  optionCard: {
    minHeight: 52,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    borderColor: colors.blue,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  optionCardSelected: {
    backgroundColor: colors.blueSelectedBg,
    borderWidth: 2,
  },
  pressed: {
    opacity: 0.85,
  },
  optionText: {
    ...typography.option,
    flex: 1,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    backgroundColor: colors.white,
  },
});
