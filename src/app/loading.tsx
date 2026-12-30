import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Book2PlayLogo } from '../components/DropletLogo';
import { LoadingBubbleIcon } from '../components/OnboardingIllustrations';
import { useTheme } from '../context/ThemeContext';

interface BubbleConfig {
  id: string;
  size: number;
  bg: string;
  top: `${number}%`;
  left?: `${number}%`;
  right?: `${number}%`;
  icon: 'mic' | 'head-book' | 'stack' | 'open-book' | 'briefcase' | 'tilted-book' | 'pdf' | 'cards';
}

const BUBBLES: BubbleConfig[] = [
  { id: 'b1', size: 112, bg: '#DCE3E8', top: '6%', left: '3%', icon: 'mic' },
  { id: 'b2', size: 68, bg: '#F7F1DA', top: '16%', left: '49%', icon: 'head-book' },
  { id: 'b3', size: 96, bg: '#E3EBF3', top: '9%', right: '-4%', icon: 'stack' },
  { id: 'b4', size: 86, bg: '#E4E9EC', top: '31%', left: '-5%', icon: 'open-book' },
  { id: 'b5', size: 108, bg: '#E8EFF8', top: '28%', right: '-4%', icon: 'briefcase' },
  { id: 'b6', size: 184, bg: '#D4E2F4', top: '39%', left: '23%', icon: 'tilted-book' },
  { id: 'b7', size: 112, bg: '#E2EBF6', top: '67%', left: '3%', icon: 'pdf' },
  { id: 'b8', size: 92, bg: '#F7F1DC', top: '64%', right: '5%', icon: 'head-book' },
  { id: 'b9', size: 126, bg: '#EDF2F9', top: '81%', left: '36%', icon: 'cards' },
];

export default function LoadingScreen() {
  const { colors } = useTheme();
  useEffect(() => {
    const timer = setTimeout(() => {
      router.replace('/welcome');
    }, 1800);
    return () => clearTimeout(timer);
  }, []);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <Pressable
        style={[styles.container, { backgroundColor: colors.background }]}
        onPress={() => router.replace('/welcome')}
      >
        {/* Top brand header */}
        <View style={styles.header}>
          <Book2PlayLogo size={26} />
          <Text style={[styles.brandName, { color: colors.textPrimary }]}>Book2Play</Text>
        </View>

        {/* Floating bubbles */}
        <View style={styles.canvas}>
          {BUBBLES.map((bubble) => (
            <View
              key={bubble.id}
              style={[
                styles.bubble,
                {
                  width: bubble.size,
                  height: bubble.size,
                  borderRadius: bubble.size / 2,
                  backgroundColor: bubble.bg,
                  top: bubble.top,
                  left: bubble.left,
                  right: bubble.right,
                },
              ]}
            >
              <View style={styles.bubbleHighlight} />
              <LoadingBubbleIcon type={bubble.icon} />
            </View>
          ))}
        </View>

        {/* Bottom loading label */}
        <Text style={[styles.loadingText, { color: colors.textMuted }]}>Loading content...</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  container: {
    flex: 1,
    justifyContent: 'space-between',
    paddingBottom: 42,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 12,
    zIndex: 10,
  },
  brandName: {
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  canvas: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  bubble: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#8CA3B5',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
    overflow: 'hidden',
  },
  bubbleHighlight: {
    position: 'absolute',
    top: '8%',
    left: '16%',
    width: '45%',
    height: '28%',
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
  },
  loadingText: {
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '600',
    zIndex: 10,
  },
});
