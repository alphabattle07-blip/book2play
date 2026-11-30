import React, { useRef, useState } from 'react';
import {
  Dimensions,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { AuthBottomSheet } from '../components/AuthBottomSheet';
import {
  DrivingIllustration,
  RelaxingIllustration,
  RunningIllustration,
  TravelingIllustration,
} from '../components/OnboardingIllustrations';
import { PrimaryButton } from '../components/PrimaryButton';
import { colors, spacing, typography } from '../constants/theme';
import { AuthMethod, useOnboarding } from '../context/OnboardingContext';
import { CAROUSEL_SLIDES, CarouselSlide } from '../data/onboardingData';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

function renderSlideIllustration(kind: CarouselSlide['illustration']) {
  switch (kind) {
    case 'running':
      return <RunningIllustration />;
    case 'relaxing':
      return <RelaxingIllustration />;
    case 'driving':
      return <DrivingIllustration />;
    case 'traveling':
      return <TravelingIllustration />;
  }
}

export default function OnboardingIntroScreen() {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [authOpen, setAuthOpen] = useState(false);
  const { setAuthMethod } = useOnboarding();

  const handleScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
    if (index >= 0 && index < CAROUSEL_SLIDES.length) {
      setActiveIndex(index);
    }
  };

  const jumpToSlide = (index: number) => {
    setActiveIndex(index);
    scrollRef.current?.scrollTo({ x: index * SCREEN_WIDTH, animated: true });
  };

  const handleAuthenticated = (method: Exclude<AuthMethod, null>) => {
    setAuthMethod(method);
    setAuthOpen(false);
    router.push('/personalize/goals');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        {/* Horizontal swipeable slides */}
        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={handleScrollEnd}
          scrollEventThrottle={16}
          style={styles.pager}
        >
          {CAROUSEL_SLIDES.map((slide) => (
            <View key={slide.id} style={styles.slide}>
              <View style={styles.illustrationBox}>
                {renderSlideIllustration(slide.illustration)}
              </View>

              <View style={styles.copyBlock}>
                <Text style={styles.headline}>
                  Invest in your personal{'\n'}growth while{' '}
                  <Text style={styles.highlight}>{slide.highlightWord}</Text>
                </Text>
                <Text style={styles.subtitle}>
                  Get the knowledge and insight you need to be a better you—anytime, anywhere.
                </Text>
              </View>
            </View>
          ))}
        </ScrollView>

        {/* Bottom controls: pagination dots + CTAs */}
        <View style={styles.footer}>
          <View style={styles.dotsRow}>
            {CAROUSEL_SLIDES.map((slide, index) => {
              const active = index === activeIndex;
              return (
                <Pressable
                  key={slide.id}
                  onPress={() => jumpToSlide(index)}
                  hitSlop={8}
                  style={[styles.dot, active ? styles.dotActive : styles.dotInactive]}
                />
              );
            })}
          </View>

          <View style={styles.ctaStack}>
            <PrimaryButton
              label="Tell us your interests"
              variant="primary"
              onPress={() => router.push('/personalize/goals')}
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
  },
  pager: {
    flex: 1,
  },
  slide: {
    width: SCREEN_WIDTH,
    flex: 1,
    justifyContent: 'space-between',
    paddingTop: 32,
  },
  illustrationBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  copyBlock: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
  },
  headline: {
    ...typography.hero,
    marginBottom: 12,
  },
  highlight: {
    color: colors.blue,
  },
  subtitle: {
    ...typography.body,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
    paddingTop: spacing.sm,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 24,
  },
  dot: {
    borderRadius: 99,
  },
  dotActive: {
    width: 8,
    height: 8,
    backgroundColor: colors.navy,
  },
  dotInactive: {
    width: 6,
    height: 6,
    backgroundColor: colors.dotInactive,
  },
  ctaStack: {
    gap: 10,
  },
});
