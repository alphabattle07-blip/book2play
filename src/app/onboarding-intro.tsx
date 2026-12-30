import React, { useRef, useState } from 'react';
import {
  Dimensions,
  Image,
  ImageSourcePropType,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { PrimaryButton } from '../components/PrimaryButton';
import { ThemeToggleButton } from '../components/ThemeToggleButton';
import { radii, spacing, typography } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { INTRO_SLIDES, IntroSlide } from '../data/onboardingData';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const SLIDE_IMAGES: Record<IntroSlide['kind'], ImageSourcePropType> = {
  library: require('../../assets/onboarding/intro-library.jpg'),
  storyboard: require('../../assets/onboarding/intro-storyboard.jpg'),
  'action-plan': require('../../assets/onboarding/intro-action-plan.jpg'),
};

function SlideHeroImage({ slide }: { slide: IntroSlide }) {
  const { colors } = useTheme();
  const iconName: React.ComponentProps<typeof Feather>['name'] =
    slide.kind === 'library'
      ? 'book-open'
      : slide.kind === 'storyboard'
        ? 'play-circle'
        : 'check-circle';

  return (
    <View
      style={[
        styles.imageCard,
        { borderColor: colors.surfaceBorder, backgroundColor: colors.navyDark },
      ]}
    >
      <Image
        source={SLIDE_IMAGES[slide.kind]}
        style={styles.heroImage}
        resizeMode="cover"
      />
      <View style={styles.floatingPill}>
        <Feather name={iconName} size={13} color="#FB923C" />
        <Text style={styles.floatingPillText}>{slide.statsLabel}</Text>
      </View>
    </View>
  );
}

export default function OnboardingIntroScreen() {
  const { colors } = useTheme();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const handleScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
    if (index >= 0 && index < INTRO_SLIDES.length) {
      setActiveIndex(index);
    }
  };

  const jumpToSlide = (index: number) => {
    setActiveIndex(index);
    scrollRef.current?.scrollTo({ x: index * SCREEN_WIDTH, animated: true });
  };

  const isLastSlide = activeIndex === INTRO_SLIDES.length - 1;

  const handlePrimaryPress = () => {
    if (!isLastSlide) {
      jumpToSlide(activeIndex + 1);
    } else {
      router.push('/personalize/goals');
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.topBar}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            style={[styles.backBtn, { backgroundColor: colors.surface }]}
          >
            <Feather name="arrow-left" size={20} color={colors.textPrimary} />
          </Pressable>
          <View style={styles.topRight}>
            <ThemeToggleButton compact />
            <Pressable onPress={() => router.push('/personalize/goals')} hitSlop={10}>
              <Text style={[styles.skipText, { color: colors.textMuted }]}>Skip intro</Text>
            </Pressable>
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={handleScrollEnd}
          scrollEventThrottle={16}
          style={styles.pager}
        >
          {INTRO_SLIDES.map((slide) => (
            <View key={slide.id} style={styles.slide}>
              <View style={styles.visualContainer}>
                <SlideHeroImage slide={slide} />
              </View>

              <View style={styles.copyBlock}>
                <Text style={[styles.badgeLabel, { color: colors.accent }]}>
                  {slide.badge}
                </Text>
                <Text style={[styles.headline, { color: colors.textPrimary }]}>
                  {slide.title}
                  <Text style={{ color: colors.accent }}>{slide.highlight}</Text>
                </Text>
                <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                  {slide.description}
                </Text>
              </View>
            </View>
          ))}
        </ScrollView>

        <View style={styles.footer}>
          <View style={styles.dotsRow}>
            {INTRO_SLIDES.map((slide, index) => {
              const active = index === activeIndex;
              return (
                <Pressable
                  key={slide.id}
                  onPress={() => jumpToSlide(index)}
                  hitSlop={8}
                  style={[
                    styles.dot,
                    active
                      ? [styles.dotActive, { backgroundColor: colors.accent }]
                      : [styles.dotInactive, { backgroundColor: colors.dotInactive }],
                  ]}
                />
              );
            })}
          </View>

          <PrimaryButton
            label={isLastSlide ? 'Personalize My Feed' : 'Continue'}
            variant="primary"
            onPress={handlePrimaryPress}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipText: {
    fontSize: 14,
    fontWeight: '600',
  },
  pager: {
    flex: 1,
  },
  slide: {
    width: SCREEN_WIDTH,
    flex: 1,
    justifyContent: 'space-between',
    paddingTop: 18,
  },
  visualContainer: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  imageCard: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radii.xl,
    overflow: 'hidden',
    borderWidth: 1,
    shadowColor: '#060B14',
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 5,
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  floatingPill: {
    position: 'absolute',
    left: 14,
    bottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(6, 11, 20, 0.78)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  floatingPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  copyBlock: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
  },
  badgeLabel: {
    ...typography.stepLabel,
    marginBottom: 8,
  },
  headline: {
    ...typography.hero,
    marginBottom: 10,
  },
  subtitle: {
    ...typography.body,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
    paddingTop: spacing.sm,
    gap: 20,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dot: {
    height: 7,
    borderRadius: 99,
  },
  dotActive: {
    width: 24,
  },
  dotInactive: {
    width: 7,
  },
});
