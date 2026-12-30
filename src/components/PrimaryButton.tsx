import React from 'react';
import { Pressable, StyleSheet, Text, ViewStyle } from 'react-native';
import { radii, typography } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';

interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'navy';
  disabled?: boolean;
  style?: ViewStyle;
  leftIcon?: React.ReactNode;
}

export function PrimaryButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  style,
  leftIcon,
}: PrimaryButtonProps) {
  const { colors, isDark } = useTheme();
  const isPrimary = variant === 'primary';
  const isSecondary = variant === 'secondary';
  const isNavy = variant === 'navy';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.base,
        isPrimary && {
          backgroundColor: '#F97316',
          borderBottomWidth: 2,
          borderBottomColor: '#EA580C',
        },
        isSecondary && {
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.surfaceBorder,
        },
        isNavy && {
          backgroundColor: isDark ? '#1E293B' : '#0B1320',
          borderWidth: isDark ? 1 : 0,
          borderColor: '#334155',
        },
        disabled && {
          backgroundColor: colors.disabledButton,
          borderBottomWidth: 0,
          borderWidth: 0,
        },
        pressed && !disabled && styles.pressed,
        style,
      ]}
    >
      {leftIcon}
      <Text
        style={[
          styles.label,
          isPrimary || isNavy
            ? { color: '#FFFFFF' }
            : { color: colors.textPrimary },
          disabled && { color: colors.textMuted, opacity: 0.8 },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    height: 50,
    borderRadius: radii.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    gap: 10,
  },
  pressed: {
    opacity: 0.88,
    transform: [{ scale: 0.992 }],
  },
  label: {
    ...typography.button,
  },
});
