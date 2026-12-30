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
import { TOPIC_OPTIONS } from '../../data/onboardingData';

export default function TopicsScreen() {
  const { selectedTopics, toggleTopic } = useOnboarding();
  const { colors } = useTheme();
  const hasSelection = selectedTopics.length > 0;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <StepHeader step={2} totalSteps={3} />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={[styles.headline, { color: colors.textPrimary }]}>
            What would you like to know more about?
          </Text>

          <View style={styles.optionsList}>
            {TOPIC_OPTIONS.map((topic) => {
              const selected = selectedTopics.includes(topic);
              return (
                <Pressable
                  key={topic}
                  onPress={() => toggleTopic(topic)}
                  style={({ pressed }) => [
                    styles.optionCard,
                    {
                      backgroundColor: selected ? colors.blueSelectedBg : colors.surface,
                      borderColor: selected ? colors.accent : 'transparent',
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.optionText, { color: colors.textPrimary }]}>{topic}</Text>
                  {selected ? (
                    <Feather name="check" size={18} color={colors.accent} />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        <View
          style={[
            styles.footer,
            { backgroundColor: colors.background, borderTopColor: colors.surfaceBorder },
          ]}
        >
          <PrimaryButton
            label="Next"
            variant="primary"
            disabled={!hasSelection}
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
    marginBottom: 24,
  },
  optionsList: {
    gap: 14,
  },
  optionCard: {
    minHeight: 52,
    borderRadius: radii.sm,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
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
    borderTopWidth: 1,
  },
});
