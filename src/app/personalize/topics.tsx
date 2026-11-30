import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { PrimaryButton } from '../../components/PrimaryButton';
import { StepHeader } from '../../components/StepHeader';
import { colors, radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { TOPIC_OPTIONS } from '../../data/onboardingData';

export default function TopicsScreen() {
  const { selectedTopics, toggleTopic } = useOnboarding();
  const hasSelection = selectedTopics.length > 0;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <StepHeader step={2} totalSteps={4} />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.headline}>What would you like to know more about?</Text>

          <View style={styles.optionsList}>
            {TOPIC_OPTIONS.map((topic) => {
              const selected = selectedTopics.includes(topic);
              return (
                <Pressable
                  key={topic}
                  onPress={() => toggleTopic(topic)}
                  style={({ pressed }) => [
                    styles.optionCard,
                    selected && styles.optionCardSelected,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.optionText}>{topic}</Text>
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
    marginBottom: 24,
  },
  optionsList: {
    gap: 14,
  },
  optionCard: {
    minHeight: 52,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  optionCardSelected: {
    backgroundColor: colors.blueSelectedBg,
    borderColor: colors.blue,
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
