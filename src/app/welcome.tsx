import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { AuthBottomSheet } from '../components/AuthBottomSheet';
import { WelcomeBookCard } from '../components/BookCoverArtwork';
import { DropletLogo } from '../components/DropletLogo';
import { PrimaryButton } from '../components/PrimaryButton';
import { colors, spacing, typography } from '../constants/theme';
import { AuthMethod, useOnboarding } from '../context/OnboardingContext';
import { WELCOME_BOOKS } from '../data/onboardingData';

export default function WelcomeScreen() {
  const [authOpen, setAuthOpen] = useState(false);
  const { setAuthMethod } = useOnboarding();

  const columns: Array<0 | 1 | 2 | 3> = [0, 1, 2, 3];

  const handleAuthenticated = (method: Exclude<AuthMethod, null>) => {
    setAuthMethod(method);
    setAuthOpen(false);
    router.push('/personalize/goals');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        {/* 4-column staggered book cover wall */}
        <View style={styles.wallContainer}>
          <View style={styles.wallGrid}>
            {columns.map((colIdx) => (
              <View
                key={colIdx}
                style={[
                  styles.wallColumn,
                  colIdx === 0 && { marginTop: 18 },
                  colIdx === 1 && { marginTop: 0 },
                  colIdx === 2 && { marginTop: 26 },
                  colIdx === 3 && { marginTop: 12 },
                ]}
              >
                {WELCOME_BOOKS.filter((b) => b.column === colIdx).map((book) => (
                  <WelcomeBookCard key={book.id} book={book} />
                ))}
              </View>
            ))}
          </View>
        </View>

        {/* Bottom value proposition & CTAs */}
        <View style={styles.bottomSection}>
          <View style={styles.logoWrap}>
            <DropletLogo size={46} />
          </View>

          <Text style={styles.headline}>
            Understand powerful ideas{'\n'}in <Text style={styles.highlight}>15 mins</Text>
          </Text>

          <Text style={styles.subtitle}>
            Key insights from nonfiction bestsellers and podcasts, curated just for you.
          </Text>

          <View style={styles.ctaStack}>
            <PrimaryButton
              label="Get started"
              variant="primary"
              onPress={() => router.push('/onboarding-intro')}
            />
            <PrimaryButton
              label="Log in"
              variant="secondary"
              onPress={() => setAuthOpen(true)}
            />
          </View>
        </View>
      </View>

      <AuthBottomSheet
        visible={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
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
    justifyContent: 'space-between',
  },
  wallContainer: {
    flex: 1,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingTop: 4,
  },
  wallGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  wallColumn: {
    flex: 1,
    gap: 8,
  },
  bottomSection: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
    backgroundColor: colors.white,
  },
  logoWrap: {
    marginBottom: 10,
  },
  headline: {
    ...typography.hero,
    marginBottom: 10,
  },
  highlight: {
    color: colors.blue,
  },
  subtitle: {
    ...typography.body,
    marginBottom: 20,
  },
  ctaStack: {
    gap: 10,
  },
});
