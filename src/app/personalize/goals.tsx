import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { PrimaryButton } from '../../components/PrimaryButton';
import { StepHeader } from '../../components/StepHeader';
import { radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { useTheme } from '../../context/ThemeContext';
import { DAILY_MINUTES_OPTIONS, GOAL_OPTIONS_RICH } from '../../data/onboardingData';

export default function GoalsScreen() {
  const { selectedGoals, toggleGoal, dailyMinutesGoal, setDailyMinutesGoal } = useOnboarding();
  const { colors } = useTheme();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <StepHeader
          step={1}
          totalSteps={3}
          onSkip={() => router.push('/personalize/categories')}
        />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={[styles.headline, { color: colors.textPrimary }]}>
            What brings you to Book2Play?
          </Text>
          <Text style={[styles.helper, { color: colors.textMuted }]}>
            Pick one or more goals—we&apos;ll tailor your daily plays and recommendations.
          </Text>

          <View style={styles.optionsList}>
            {GOAL_OPTIONS_RICH.map((goal) => {
              const selected = selectedGoals.includes(goal.id);
              return (
                <Pressable
                  key={goal.id}
                  onPress={() => toggleGoal(goal.id)}
                  style={({ pressed }) => [
                    styles.optionCard,
                    {
                      backgroundColor: selected ? colors.blueSelectedBg : colors.surfaceCard,
                      borderColor: selected ? colors.accent : colors.surfaceBorder,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <View
                    style={[
                      styles.iconBox,
                      {
                        backgroundColor: selected ? colors.accentSoft : colors.surface,
                        borderColor: selected ? colors.accent : colors.surfaceBorder,
                      },
                    ]}
                  >
                    <Feather
                      name={goal.icon}
                      size={18}
                      color={selected ? colors.accent : colors.textSecondary}
                    />
                  </View>

                  <View style={styles.optionCopy}>
                    <Text style={[styles.optionText, { color: colors.textPrimary }]}>
                      {goal.label}
                    </Text>
                    <Text style={[styles.optionSub, { color: colors.textMuted }]}>
                      {goal.subtitle}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.checkCircle,
                      {
                        borderColor: selected ? colors.accent : colors.disabledButton,
                        backgroundColor: selected ? colors.accent : 'transparent',
                      },
                    ]}
                  >
                    {selected ? <Feather name="check" size={13} color="#FFFFFF" /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>

          {/* Functional Daily Play Target */}
          <View style={styles.dailySection}>
            <Text style={[styles.dailyLabel, { color: colors.textMuted }]}>
              DAILY PLAY TARGET
            </Text>
            <View style={styles.dailyRow}>
              {DAILY_MINUTES_OPTIONS.map((opt) => {
                const active = dailyMinutesGoal === opt.minutes;
                return (
                  <Pressable
                    key={opt.minutes}
                    onPress={() => setDailyMinutesGoal(opt.minutes)}
                    style={[
                      styles.dailyPill,
                      {
                        backgroundColor: active ? colors.accent : colors.surfaceCard,
                        borderColor: active ? colors.accent : colors.surfaceBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dailyMins,
                        { color: active ? '#FFFFFF' : colors.textPrimary },
                      ]}
                    >
                      {opt.label}
                    </Text>
                    <Text
                      style={[
                        styles.dailyTag,
                        { color: active ? 'rgba(255,255,255,0.85)' : colors.textMuted },
                      ]}
                    >
                      {opt.tag}
                    </Text>
                  </Pressable>
                );
              })}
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
            label={
              selectedGoals.length > 0
                ? `Continue (${selectedGoals.length} selected)`
                : 'Continue'
            }
            variant="primary"
            onPress={() => router.push('/personalize/categories')}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  container: {
    flex: 1,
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
    marginBottom: 6,
  },
  helper: {
    ...typography.body,
    fontSize: 14,
    marginBottom: 20,
  },
  optionsList: {
    gap: 10,
  },
  optionCard: {
    borderRadius: radii.md,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pressed: {
    opacity: 0.88,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  optionCopy: {
    flex: 1,
    gap: 2,
  },
  optionText: {
    ...typography.option,
  },
  optionSub: {
    fontSize: 12.5,
  },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dailySection: {
    marginTop: 22,
    gap: 10,
  },
  dailyLabel: {
    ...typography.stepLabel,
  },
  dailyRow: {
    flexDirection: 'row',
    gap: 10,
  },
  dailyPill: {
    flex: 1,
    borderRadius: radii.md,
    borderWidth: 1.5,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 2,
  },
  dailyMins: {
    fontSize: 15,
    fontWeight: '800',
  },
  dailyTag: {
    fontSize: 11,
    fontWeight: '600',
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    borderTopWidth: 1,
  },
});
