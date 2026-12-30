import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { spacing, typography } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';

interface StepHeaderProps {
  step: number;
  totalSteps?: number;
  onSkip?: () => void;
  showBack?: boolean;
}

export function StepHeader({
  step,
  totalSteps = 3,
  onSkip,
  showBack = true,
}: StepHeaderProps) {
  const { colors } = useTheme();
  const progress = Math.min(1, Math.max(0, step / totalSteps));

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        {showBack ? (
          <Pressable
            onPress={() => router.back()}
            hitSlop={12}
            style={[styles.backBtn, { backgroundColor: colors.surface }]}
          >
            <Feather name="arrow-left" size={18} color={colors.textPrimary} />
          </Pressable>
        ) : (
          <View style={styles.placeholder} />
        )}

        <Text style={[styles.stepText, { color: colors.textMuted }]}>
          {`STEP ${step} OF ${totalSteps}`}
        </Text>

        {onSkip ? (
          <Pressable onPress={onSkip} hitSlop={12}>
            <Text style={[styles.skipText, { color: colors.textMuted }]}>Skip</Text>
          </Pressable>
        ) : (
          <View style={styles.placeholder} />
        )}
      </View>

      <View style={[styles.track, { backgroundColor: colors.progressTrack }]}>
        <View
          style={[
            styles.fill,
            { width: `${progress * 100}%`, backgroundColor: colors.accent },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholder: {
    width: 34,
  },
  stepText: {
    ...typography.stepLabel,
  },
  skipText: {
    fontSize: 14,
    fontWeight: '600',
  },
  track: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 2,
  },
});
