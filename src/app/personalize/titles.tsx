import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { PickableBookCover } from '../../components/BookCoverArtwork';
import { DropletLogo } from '../../components/DropletLogo';
import { PrimaryButton } from '../../components/PrimaryButton';
import { StepHeader } from '../../components/StepHeader';
import { colors, radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { PICKABLE_TITLES } from '../../data/onboardingData';

export default function TitlesScreen() {
  const { selectedTitles, toggleTitle } = useOnboarding();
  const hasSelection = selectedTitles.length > 0;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <StepHeader
          step={4}
          totalSteps={4}
          onSkip={() => router.replace('/personalize/complete')}
        />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.headline}>Pick titles you&apos;ve read or are interested in</Text>
          <Text style={styles.subtitle}>
            Choose as many as you like; we&apos;ll save them in your library so you can enjoy them
            later!
          </Text>

          <View style={styles.grid}>
            {PICKABLE_TITLES.map((item) => {
              const selected = selectedTitles.includes(item.id);
              return (
                <Pressable
                  key={item.id}
                  onPress={() => toggleTitle(item.id)}
                  style={({ pressed }) => [
                    styles.card,
                    selected && styles.cardSelected,
                    pressed && styles.pressed,
                  ]}
                >
                  {/* Soft pastel arch behind the book cover */}
                  <View style={[styles.arch, { backgroundColor: item.archBg }]} />

                  <PickableBookCover item={item} />

                  {item.bigIdea ? (
                    <View style={styles.bigIdeaPill}>
                      <Text style={styles.bigIdeaText}>Big Idea</Text>
                    </View>
                  ) : null}

                  {/* Bottom-right droplet badge (or checkmark when selected) */}
                  <View style={styles.cornerBadge}>
                    {selected ? (
                      <View style={styles.checkCircle}>
                        <Feather name="check" size={12} color={colors.white} />
                      </View>
                    ) : (
                      <DropletLogo
                        size={18}
                        outerColor={item.badgeColor}
                        innerColor={colors.white}
                      />
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <PrimaryButton
            label="Continue"
            variant="primary"
            disabled={!hasSelection}
            onPress={() => router.replace('/personalize/complete')}
          />
        </View>
      </View>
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
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  headline: {
    ...typography.h1,
    marginBottom: 8,
  },
  subtitle: {
    ...typography.body,
    fontSize: 14.5,
    color: colors.textMuted,
    marginBottom: 20,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 12,
  },
  card: {
    width: '48%',
    aspectRatio: 0.94,
    backgroundColor: colors.surfaceCard,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    paddingVertical: 10,
  },
  cardSelected: {
    borderColor: colors.blue,
    backgroundColor: colors.blueSelectedBg,
  },
  pressed: {
    opacity: 0.88,
  },
  arch: {
    position: 'absolute',
    bottom: -24,
    width: '92%',
    height: '62%',
    borderTopLeftRadius: 999,
    borderTopRightRadius: 999,
  },
  bigIdeaPill: {
    marginTop: 6,
    backgroundColor: '#726E47',
    paddingHorizontal: 14,
    paddingVertical: 3,
    borderRadius: radii.full,
  },
  bigIdeaText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '700',
  },
  cornerBadge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
  },
  checkCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    backgroundColor: colors.white,
  },
});
