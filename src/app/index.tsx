import React, { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { DropletLogo } from '../components/DropletLogo';
import { colors } from '../constants/theme';

export default function SplashScreen() {
  useEffect(() => {
    const timer = setTimeout(() => {
      router.replace('/loading');
    }, 1100);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Pressable style={styles.container} onPress={() => router.replace('/loading')}>
      <DropletLogo size={104} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
