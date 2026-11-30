import React from 'react';
import { Pressable, StyleSheet, Text, ViewStyle } from 'react-native';
import { colors, radii, typography } from '../constants/theme';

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
  const isPrimary = variant === 'primary';
  const isSecondary = variant === 'secondary';
  const isNavy = variant === 'navy';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.base,
        isPrimary && styles.primary,
        isSecondary && styles.secondary,
        isNavy && styles.navy,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
        style,
      ]}
    >
      {leftIcon}
      <Text
        style={[
          styles.label,
          isNavy ? styles.labelLight : styles.labelDark,
          disabled && styles.labelDisabled,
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
  primary: {
    backgroundColor: colors.brandGreen,
    borderBottomWidth: 2,
    borderBottomColor: '#22C76E',
  },
  secondary: {
    backgroundColor: colors.surface,
    borderBottomWidth: 2,
    borderBottomColor: '#DCE4E1',
  },
  navy: {
    backgroundColor: colors.navy,
  },
  disabled: {
    backgroundColor: colors.disabledButton,
    borderBottomWidth: 0,
  },
  pressed: {
    opacity: 0.88,
    transform: [{ scale: 0.992 }],
  },
  label: {
    ...typography.button,
  },
  labelDark: {
    color: colors.textPrimary,
  },
  labelLight: {
    color: colors.white,
  },
  labelDisabled: {
    color: colors.textPrimary,
    opacity: 0.75,
  },
});
