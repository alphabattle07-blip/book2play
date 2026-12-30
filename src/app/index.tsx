import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Book2PlayLogo } from '../components/DropletLogo';
import { colors } from '../constants/theme';
import { useOnboarding } from '../context/OnboardingContext';

export default function SplashScreen() {
  const { isHydrated, hasCompletedOnboarding } = useOnboarding();
  const scaleAnim = useRef(new Animated.Value(0.92)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: 1,
        tension: 65,
        friction: 9,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 420,
        useNativeDriver: true,
      }),
    ]).start();
  }, [opacityAnim, scaleAnim]);

  useEffect(() => {
    if (!isHydrated) return;
    const timer = setTimeout(() => {
      router.replace(hasCompletedOnboarding ? '/(tabs)' : '/welcome');
    }, 650);
    return () => clearTimeout(timer);
  }, [isHydrated, hasCompletedOnboarding]);

  const handleTap = () => {
    if (!isHydrated) return;
    router.replace(hasCompletedOnboarding ? '/(tabs)' : '/welcome');
  };

  return (
    <Pressable style={styles.container} onPress={handleTap}>
      <Animated.View
        style={[
          styles.brandWrap,
          { opacity: opacityAnim, transform: [{ scale: scaleAnim }] },
        ]}
      >
        <Book2PlayLogo size={92} />
        <Text style={styles.wordmark}>Book2Play</Text>
        <Text style={styles.tagline}>Books into 90s visual plays</Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.navyDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandWrap: {
    alignItems: 'center',
    gap: 12,
  },
  wordmark: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: -0.6,
  },
  tagline: {
    fontSize: 13.5,
    fontWeight: '500',
    color: '#94A3B8',
    letterSpacing: 0.2,
  },
});
