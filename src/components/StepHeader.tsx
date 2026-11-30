import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing, typography } from '../constants/theme';

interface StepHeaderProps {
  step: number;
  totalSteps?: number;
  onSkip?: () => void;
}

export function StepHeader({ step, totalSteps = 4, onSkip }: StepHeaderProps) {
  const progress = Math.min(1, Math.max(0, step / totalSteps));

  return (
    <View style={styles.container}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${progress * 100}%` }]} />
      </View>
      <View style={styles.row}>
        <Text style={styles.stepText}>{`STEP ${step} OF ${totalSteps}`}</Text>
        {onSkip ? (
          <Pressable onPress={onSkip} hitSlop={12}>
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  track: {
    height: 3,
    backgroundColor: colors.progressTrack,
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: spacing.md,
  },
  fill: {
    height: '100%',
    backgroundColor: colors.brandGreen,
    borderRadius: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepText: {
    ...typography.stepLabel,
  },
  skipText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
});
