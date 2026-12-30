import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { AuthBottomSheet } from '../components/AuthBottomSheet';
import { Book2PlayLogo } from '../components/DropletLogo';
import { PrimaryButton } from '../components/PrimaryButton';
import { ThemeToggleButton } from '../components/ThemeToggleButton';
import { radii, spacing, typography } from '../constants/theme';
import { useOnboarding } from '../context/OnboardingContext';
import { useTheme } from '../context/ThemeContext';
import { AuthResponse } from '../services/authApi';

export default function WelcomeScreen() {
  const [authOpen, setAuthOpen] = useState(false);
  const { setAuthSession, completeOnboarding } = useOnboarding();
  const { colors } = useTheme();

  const handleAuthenticated = (session: AuthResponse) => {
    setAuthSession(session);
    setAuthOpen(false);
    router.push('/personalize/goals');
  };

  const handleBrowseNow = () => {
    completeOnboarding();
    router.replace('/(tabs)');
  };

  return (
    <View style={styles.root}>
      {/* Dark modern showcase stage */}
      <SafeAreaView style={styles.topStage} edges={['top']}>
        <View style={styles.topHeader}>
          <View style={styles.brandRow}>
            <Book2PlayLogo size={30} />
            <Text style={styles.brandText}>Book2Play</Text>
          </View>
          <View style={styles.headerActions}>
            <ThemeToggleButton variant="darkStage" compact />
            <Pressable onPress={handleBrowseNow} hitSlop={10} style={styles.skipPill}>
              <Text style={styles.skipPillText}>Library</Text>
              <Feather name="arrow-right" size={13} color="#CBD5E1" />
            </Pressable>
          </View>
        </View>

        {/* Interactive Book -> 90s Play Transformation Preview */}
        <View style={styles.stageCenter}>
          <View style={styles.transformRow}>
            {/* Left: Source Book / PDF */}
            <View style={styles.sourceCard}>
              <View style={styles.sourceBadge}>
                <Feather name="book-open" size={11} color="#FDBA74" />
                <Text style={styles.sourceBadgeText}>CHAPTER / PDF</Text>
              </View>
              <Text style={styles.sourceTitle}>Atomic Habits</Text>
              <Text style={styles.sourceSnippet} numberOfLines={3}>
                &ldquo;Improving by 1% every day makes you 37× better after one year...&rdquo;
              </Text>
              <View style={styles.sourceLines}>
                <View style={[styles.fakeLine, { width: '90%' }]} />
                <View style={[styles.fakeLine, { width: '72%' }]} />
                <View style={[styles.fakeLine, { width: '55%' }]} />
              </View>
            </View>

            {/* Center: Transform Pill */}
            <View style={styles.transformArrow}>
              <View style={styles.arrowCircle}>
                <Feather name="zap" size={16} color="#FFFFFF" />
              </View>
            </View>

            {/* Right: 90s Animated Play */}
            <Pressable
              onPress={() => router.push('/chapter/atomic-habits/chapter-1')}
              style={({ pressed }) => [styles.playCard, pressed && { opacity: 0.9 }]}
            >
              <View style={styles.playBadge}>
                <Feather name="film" size={11} color="#FB923C" />
                <Text style={styles.playBadgeText}>85s PLAY</Text>
              </View>
              <View style={styles.playPreviewBox}>
                <View style={styles.playCircle}>
                  <Feather name="play" size={18} color="#FFFFFF" />
                </View>
                <Text style={styles.playTapLabel}>Tap to preview</Text>
              </View>
              <View style={styles.playOutputs}>
                <Text style={styles.playOutputText}>3 Lessons • 7-Day Plan</Text>
              </View>
            </Pressable>
          </View>

          <View style={styles.trustRow}>
            <View style={styles.trustChip}>
              <Feather name="layers" size={12} color="#FB923C" />
              <Text style={styles.trustText}>70,000+ Free Classics</Text>
            </View>
            <View style={styles.trustChip}>
              <Feather name="upload" size={12} color="#FDBA74" />
              <Text style={styles.trustText}>Upload Your PDFs</Text>
            </View>
          </View>
        </View>
      </SafeAreaView>

      {/* Theme-aware bottom value proposition & actions */}
      <SafeAreaView
        style={[
          styles.bottomCard,
          { backgroundColor: colors.background, borderTopColor: colors.surfaceBorder },
        ]}
        edges={['bottom']}
      >
        <View style={styles.bottomContent}>
          <Text style={[styles.headline, { color: colors.textPrimary }]}>
            Turn any book or PDF into a{' '}
            <Text style={{ color: colors.accent }}>90s animated play</Text>
          </Text>

          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Watch illustrated chapter stories, capture 3 core lessons, and build a 7-day action
            plan in minutes.
          </Text>

          <View style={styles.ctaStack}>
            <PrimaryButton
              label="Get Started"
              variant="primary"
              onPress={() => router.push('/onboarding-intro')}
            />
            <PrimaryButton
              label="Sign in to sync progress"
              variant="secondary"
              onPress={() => setAuthOpen(true)}
            />
          </View>
        </View>
      </SafeAreaView>

      <AuthBottomSheet
        visible={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#060B14',
  },
  topStage: {
    flex: 1,
    paddingHorizontal: spacing.xl,
    justifyContent: 'space-between',
    paddingBottom: spacing.lg,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.sm,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  brandText: {
    fontSize: 19,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.4,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  skipPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  skipPillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#CBD5E1',
  },
  stageCenter: {
    flex: 1,
    justifyContent: 'center',
    gap: 18,
  },
  transformRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sourceCard: {
    flex: 1,
    backgroundColor: '#111827',
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: '#1F2937',
    minHeight: 172,
    justifyContent: 'space-between',
  },
  sourceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(249, 115, 22, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.full,
  },
  sourceBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#FDBA74',
    letterSpacing: 0.4,
  },
  sourceTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 8,
  },
  sourceSnippet: {
    fontSize: 11.5,
    lineHeight: 16,
    color: '#94A3B8',
    marginTop: 4,
  },
  sourceLines: {
    gap: 5,
    marginTop: 10,
  },
  fakeLine: {
    height: 4,
    borderRadius: 2,
    backgroundColor: '#1F2937',
  },
  transformArrow: {
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: -4,
    zIndex: 2,
  },
  arrowCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F97316',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#F97316',
    shadowOpacity: 0.45,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  playCard: {
    flex: 1,
    backgroundColor: '#18141A',
    borderRadius: radii.lg,
    padding: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(249, 115, 22, 0.45)',
    minHeight: 172,
    justifyContent: 'space-between',
  },
  playBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(249, 115, 22, 0.18)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.full,
  },
  playBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#FB923C',
    letterSpacing: 0.4,
  },
  playPreviewBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    gap: 6,
  },
  playCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#F97316',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 2,
  },
  playTapLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#CBD5E1',
  },
  playOutputs: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: radii.sm,
    paddingVertical: 5,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  playOutputText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  trustRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
  },
  trustChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radii.full,
  },
  trustText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#CBD5E1',
  },
  bottomCard: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
  },
  bottomContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 26,
    paddingBottom: spacing.lg,
  },
  headline: {
    ...typography.hero,
    marginBottom: 10,
  },
  subtitle: {
    ...typography.body,
    marginBottom: 22,
  },
  ctaStack: {
    gap: 10,
  },
});
