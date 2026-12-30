import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { AuthBottomSheet } from '../../components/AuthBottomSheet';
import { Book2PlayLogo } from '../../components/DropletLogo';
import { PrimaryButton } from '../../components/PrimaryButton';
import { radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { useTheme } from '../../context/ThemeContext';
import { CATEGORY_OPTIONS } from '../../data/onboardingData';
import { AuthResponse } from '../../services/authApi';

export default function ProfileScreen() {
  const {
    isAuthenticated,
    userName,
    userEmail,
    dailyMinutesGoal,
    selectedGoals,
    selectedTopics,
    selectedCategories,
    savedBookIds,
    generatedPlays,
    completedActions,
    completedPlanDays,
    setAuthSession,
    signOut,
    resetOnboarding,
  } = useOnboarding();
  const { mode, setMode, colors } = useTheme();
  const [authOpen, setAuthOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>('login');

  const actionsDoneCount = Object.values(completedActions).filter(Boolean).length;
  const planDaysDoneCount = Object.values(completedPlanDays).filter(Boolean).length;
  const playsCount = Object.keys(generatedPlays).length;

  const categoryLabels = CATEGORY_OPTIONS.filter((c) =>
    selectedCategories.includes(c.id),
  ).map((c) => c.label);

  const handleRestartOnboarding = () => {
    resetOnboarding();
    router.replace('/welcome');
  };

  const handleAuthenticated = (session: AuthResponse) => {
    setAuthSession(session);
    setAuthOpen(false);
  };

  const handleSignOut = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out of your Book2Play account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => signOut(),
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.profileHeader}>
          <View style={[styles.avatarCircle, { backgroundColor: colors.accentSoft }]}>
            <Book2PlayLogo size={42} />
          </View>
          <Text style={[styles.name, { color: colors.textPrimary }]}>
            {userName || 'Book2Play Learner'}
          </Text>
          <Text style={[styles.authTag, { color: colors.textMuted }]}>
            {isAuthenticated && userEmail
              ? `${userEmail} • ${dailyMinutesGoal} min/day`
              : `Guest session • ${dailyMinutesGoal} min/day goal`}
          </Text>
        </View>

        {/* Account Status Card */}
        <View
          style={[
            styles.accountCard,
            { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
          ]}
        >
          <View style={styles.accountTopRow}>
            <View style={styles.accountLeft}>
              <Feather
                name={isAuthenticated ? 'check-circle' : 'user'}
                size={18}
                color={colors.accent}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.accountTitle, { color: colors.textPrimary }]}>
                  {isAuthenticated ? 'Signed in to Book2Play' : 'Sync your account'}
                </Text>
                <Text style={[styles.accountSub, { color: colors.textMuted }]}>
                  {isAuthenticated
                    ? 'Your profile & preferences are backed by Neon PostgreSQL.'
                    : 'Register or sign in to save your goals and progress.'}
                </Text>
              </View>
            </View>
          </View>

          {isAuthenticated ? (
            <PrimaryButton
              label="Sign Out"
              variant="secondary"
              leftIcon={<Feather name="log-out" size={15} color={colors.textPrimary} />}
              onPress={handleSignOut}
            />
          ) : (
            <View style={styles.authBtnsRow}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Sign In"
                  variant="primary"
                  onPress={() => {
                    setAuthInitialMode('login');
                    setAuthOpen(true);
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Register"
                  variant="secondary"
                  onPress={() => {
                    setAuthInitialMode('register');
                    setAuthOpen(true);
                  }}
                />
              </View>
            </View>
          )}
        </View>

        {/* Appearance / Theme Switcher */}
        <View
          style={[
            styles.themeCard,
            { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
          ]}
        >
          <Text style={[styles.prefTitle, { color: colors.textMuted }]}>Appearance</Text>
          <View style={styles.themeRow}>
            <Pressable
              onPress={() => setMode('light')}
              style={[
                styles.themeOption,
                {
                  backgroundColor: mode === 'light' ? colors.accent : colors.background,
                  borderColor: mode === 'light' ? colors.accent : colors.surfaceBorder,
                },
              ]}
            >
              <Feather
                name="sun"
                size={16}
                color={mode === 'light' ? '#FFFFFF' : colors.textSecondary}
              />
              <Text
                style={[
                  styles.themeOptionText,
                  { color: mode === 'light' ? '#FFFFFF' : colors.textPrimary },
                ]}
              >
                Light Mode
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setMode('dark')}
              style={[
                styles.themeOption,
                {
                  backgroundColor: mode === 'dark' ? colors.accent : colors.background,
                  borderColor: mode === 'dark' ? colors.accent : colors.surfaceBorder,
                },
              ]}
            >
              <Feather
                name="moon"
                size={16}
                color={mode === 'dark' ? '#FFFFFF' : colors.textSecondary}
              />
              <Text
                style={[
                  styles.themeOptionText,
                  { color: mode === 'dark' ? '#FFFFFF' : colors.textPrimary },
                ]}
              >
                Dark Mode
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Stats Grid */}
        <View style={styles.statsGrid}>
          <StatTile value={savedBookIds.length} label="Saved Books" />
          <StatTile value={playsCount} label="Plays Created" />
          <StatTile value={actionsDoneCount} label="Actions Done" />
          <StatTile value={planDaysDoneCount} label="7-Day Steps" />
        </View>

        {/* Personalization Preferences */}
        <PreferenceBlock
          title="My Goals"
          items={selectedGoals}
          empty="No goals selected yet."
        />
        <PreferenceBlock
          title="Topics of Interest"
          items={selectedTopics}
          empty="No topics selected yet."
        />
        <PreferenceBlock
          title="Followed Categories"
          items={categoryLabels}
          empty="No categories followed yet."
        />

        <View style={styles.buttonStack}>
          <PrimaryButton
            label="Update My Goals & Interests"
            variant="primary"
            onPress={() => router.push('/personalize/goals')}
          />
          <PrimaryButton
            label="Replay Welcome & Onboarding"
            variant="secondary"
            onPress={handleRestartOnboarding}
          />
        </View>
      </ScrollView>

      <AuthBottomSheet
        visible={authOpen}
        initialMode={authInitialMode}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </SafeAreaView>
  );
}

function StatTile({ value, label }: { value: number; label: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.statTile,
        { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
      ]}
    >
      <Text style={[styles.statValue, { color: colors.accent }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: colors.textMuted }]}>{label}</Text>
    </View>
  );
}

function PreferenceBlock({
  title,
  items,
  empty,
}: {
  title: string;
  items: string[];
  empty: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.prefCard,
        { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
      ]}
    >
      <Text style={[styles.prefTitle, { color: colors.textMuted }]}>{title}</Text>
      {items.length === 0 ? (
        <Text style={[styles.prefEmpty, { color: colors.textMuted }]}>{empty}</Text>
      ) : (
        <View style={styles.chipWrap}>
          {items.map((item) => (
            <View
              key={item}
              style={[
                styles.chip,
                { backgroundColor: colors.background, borderColor: colors.surfaceBorder },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.textPrimary }]}>{item}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 18,
    paddingBottom: 36,
    gap: 14,
  },
  profileHeader: {
    alignItems: 'center',
    marginBottom: 6,
  },
  avatarCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  name: {
    ...typography.h2,
  },
  authTag: {
    ...typography.caption,
    marginTop: 2,
  },
  accountCard: {
    borderRadius: radii.md,
    padding: 14,
    borderWidth: 1,
    gap: 12,
  },
  accountTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  accountLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  accountTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  accountSub: {
    fontSize: 12.5,
    marginTop: 2,
  },
  authBtnsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  themeCard: {
    borderRadius: radii.md,
    padding: 14,
    borderWidth: 1,
  },
  themeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  themeOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: radii.sm,
    borderWidth: 1.5,
  },
  themeOptionText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  statTile: {
    width: '48%',
    borderRadius: radii.md,
    padding: 14,
    alignItems: 'center',
    borderWidth: 1,
  },
  statValue: {
    fontSize: 24,
    fontWeight: '800',
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  prefCard: {
    borderRadius: radii.md,
    padding: 16,
    borderWidth: 1,
  },
  prefTitle: {
    ...typography.stepLabel,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  prefEmpty: {
    fontSize: 13.5,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderRadius: radii.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  buttonStack: {
    gap: 10,
    marginTop: 8,
  },
});
