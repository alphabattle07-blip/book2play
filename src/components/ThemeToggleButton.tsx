import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { radii } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';

interface ThemeToggleButtonProps {
  variant?: 'surface' | 'darkStage';
  compact?: boolean;
}

export function ThemeToggleButton({
  variant = 'surface',
  compact = false,
}: ThemeToggleButtonProps) {
  const { isDark, colors, toggleTheme } = useTheme();
  const isDarkStage = variant === 'darkStage';

  return (
    <Pressable
      onPress={toggleTheme}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`Switch to ${isDark ? 'light' : 'dark'} mode`}
      style={({ pressed }) => [
        styles.pill,
        compact && styles.pillCompact,
        isDarkStage
          ? styles.darkStagePill
          : {
              backgroundColor: colors.surface,
              borderColor: colors.surfaceBorder,
            },
        pressed && { opacity: 0.8 },
      ]}
    >
      <Feather
        name={isDark ? 'sun' : 'moon'}
        size={15}
        color={isDarkStage ? '#FB923C' : colors.accent}
      />
      {!compact ? (
        <Text
          style={[
            styles.label,
            { color: isDarkStage ? '#E2E8F0' : colors.textPrimary },
          ]}
        >
          {isDark ? 'Light' : 'Dark'}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  pillCompact: {
    width: 36,
    height: 36,
    paddingHorizontal: 0,
    paddingVertical: 0,
    justifyContent: 'center',
  },
  darkStagePill: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  label: {
    fontSize: 12.5,
    fontWeight: '700',
  },
});
