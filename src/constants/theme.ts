export const lightColors = {
  background: '#FFFFFF',
  white: '#FFFFFF',
  navy: '#0B1320',
  navyDark: '#060B14',
  navyElevated: '#132033',
  accent: '#F97316',
  accentPressed: '#EA580C',
  accentSoft: '#FFF2E8',
  // Kept for backward compatibility across existing screens — mapped to Book2Play Orange
  brandGreen: '#F97316',
  brandGreenPressed: '#EA580C',
  brandGreenSoft: '#FFF2E8',
  blue: '#EA580C',
  blueSoft: '#FFF2E8',
  blueSelectedBg: '#FFF7F0',
  indigo: '#C2410C',
  textPrimary: '#0F172A',
  textSecondary: '#334155',
  textMuted: '#64748B',
  textLegal: '#64748B',
  surface: '#F4F5F7',
  surfaceBorder: '#E5E7EB',
  surfaceCard: '#F8FAFC',
  disabledButton: '#CBD5E1',
  progressTrack: '#E5E7EB',
  dotInactive: '#CBD5E1',
  star: '#F59E0B',
  overlay: 'rgba(6, 11, 20, 0.55)',
} as const;

export const darkColors = {
  background: '#090D16',
  white: '#111827',
  navy: '#F8FAFC',
  navyDark: '#050810',
  navyElevated: '#1E293B',
  accent: '#FB923C',
  accentPressed: '#F97316',
  accentSoft: 'rgba(249, 115, 22, 0.16)',
  // Backward-compatible keys mapped to Book2Play Orange in dark mode
  brandGreen: '#F97316',
  brandGreenPressed: '#EA580C',
  brandGreenSoft: 'rgba(249, 115, 22, 0.16)',
  blue: '#FB923C',
  blueSoft: 'rgba(249, 115, 22, 0.16)',
  blueSelectedBg: 'rgba(249, 115, 22, 0.14)',
  indigo: '#FDBA74',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  textLegal: '#94A3B8',
  surface: '#161F30',
  surfaceBorder: '#243044',
  surfaceCard: '#111827',
  disabledButton: '#334155',
  progressTrack: '#1E293B',
  dotInactive: '#334155',
  star: '#F59E0B',
  overlay: 'rgba(0, 0, 0, 0.72)',
} as const;

export type ThemeColors = {
  [K in keyof typeof lightColors]: string;
};

// Default static export for files that don't yet consume useTheme()
export const colors: ThemeColors = lightColors;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radii = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  full: 999,
} as const;

export const typography = {
  hero: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800' as const,
    color: lightColors.textPrimary,
    letterSpacing: -0.6,
  },
  h1: {
    fontSize: 25,
    lineHeight: 31,
    fontWeight: '800' as const,
    color: lightColors.textPrimary,
    letterSpacing: -0.4,
  },
  h2: {
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '700' as const,
    color: lightColors.textPrimary,
    letterSpacing: -0.2,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400' as const,
    color: lightColors.textSecondary,
  },
  option: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600' as const,
    color: lightColors.textPrimary,
  },
  stepLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700' as const,
    color: lightColors.textMuted,
    letterSpacing: 0.8,
  },
  button: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700' as const,
  },
  caption: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '400' as const,
    color: lightColors.textLegal,
  },
} as const;
