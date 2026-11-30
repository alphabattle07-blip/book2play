export const colors = {
  white: '#FFFFFF',
  navy: '#032330',
  navyDark: '#021A24',
  brandGreen: '#2CE080',
  brandGreenPressed: '#22C76E',
  blue: '#0365F2',
  blueSoft: '#E3F0FF',
  blueSelectedBg: '#EBF3FE',
  textPrimary: '#032330',
  textSecondary: '#3A4D58',
  textMuted: '#4A5D68',
  textLegal: '#5C6F7B',
  surface: '#F1F6F4',
  surfaceBorder: '#E2EAE7',
  surfaceCard: '#F7F9F8',
  disabledButton: '#BAC7CE',
  progressTrack: '#E1E8EB',
  dotInactive: '#CBD5D9',
  star: '#F5A623',
  overlay: 'rgba(3, 35, 48, 0.38)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radii = {
  sm: 8,
  md: 10,
  lg: 12,
  xl: 20,
  full: 999,
} as const;

export const typography = {
  hero: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700' as const,
    color: colors.textPrimary,
    letterSpacing: -0.4,
  },
  h1: {
    fontSize: 25,
    lineHeight: 31,
    fontWeight: '700' as const,
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  h2: {
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '700' as const,
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400' as const,
    color: colors.textSecondary,
  },
  option: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600' as const,
    color: colors.textPrimary,
  },
  stepLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600' as const,
    color: colors.textMuted,
    letterSpacing: 0.6,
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
    color: colors.textLegal,
  },
} as const;
