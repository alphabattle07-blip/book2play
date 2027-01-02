import React, { useMemo } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { router, usePathname, useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radii, spacing, ThemeColors } from '../constants/theme';
import { usePodcastAudio } from '../context/PodcastAudioContext';
import { useTheme } from '../context/ThemeContext';

const HIDDEN_ROOT_SEGMENTS = new Set([
  'welcome',
  'onboarding-intro',
  'personalize',
  'loading',
]);

function formatShortTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function PodcastMiniPlayer() {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    currentSection,
    togglePlay,
    stopAndClear,
  } = usePodcastAudio();

  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const pathname = usePathname();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  if (!currentTrack) return null;

  const firstSegment = segments[0] as string | undefined;
  if (!firstSegment || HIDDEN_ROOT_SEGMENTS.has(firstSegment)) {
    return null;
  }

  // Hide only when already viewing the currently playing book's podcast screen
  let decodedPath = pathname;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    // Keep raw pathname if decoding fails
  }
  if (
    firstSegment === 'audio-summary' &&
    (decodedPath === `/audio-summary/${currentTrack.bookId}` ||
      pathname === `/audio-summary/${encodeURIComponent(currentTrack.bookId)}`)
  ) {
    return null;
  }

  const isInTabs = firstSegment === '(tabs)';
  const tabBarBottomPadding = Math.max(
    insets.bottom,
    Platform.OS === 'android' ? 16 : 8,
  );
  const bottomOffset = isInTabs
    ? 60 + tabBarBottomPadding + 10
    : Math.max(insets.bottom, Platform.OS === 'android' ? 14 : 10) + 8;

  const progressRatio =
    duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  const subtitle = currentSection
    ? `Part ${currentSection.partNumber}: ${currentSection.title}`
    : currentTrack.author || 'Podcast Summary';

  const handleOpenPlayer = () => {
    router.push({
      pathname: '/audio-summary/[bookId]',
      params: {
        bookId: currentTrack.bookId,
        bookTitle: currentTrack.bookTitle,
        author: currentTrack.author,
      },
    });
  };

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlayWrap, { bottom: bottomOffset }]}
    >
      <View style={styles.container}>
        {/* Slim Progress Indicator */}
        <View style={styles.progressTrack}>
          <View
            style={[styles.progressFill, { width: `${progressRatio * 100}%` }]}
          />
        </View>

        <View style={styles.row}>
          <Pressable
            onPress={handleOpenPlayer}
            style={({ pressed }) => [styles.infoPress, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel={`Open podcast ${currentTrack.bookTitle}`}
          >
            {currentTrack.artworkUrl ? (
              <Image
                source={{ uri: currentTrack.artworkUrl }}
                style={styles.artwork}
              />
            ) : (
              <View
                style={[
                  styles.artworkFallback,
                  { backgroundColor: currentTrack.coverBg || colors.navy },
                ]}
              >
                <Feather
                  name="headphones"
                  size={17}
                  color={currentTrack.coverAccent || '#F97316'}
                />
              </View>
            )}

            <View style={styles.textBlock}>
              <Text style={styles.title} numberOfLines={1}>
                {currentTrack.episodeTitle || currentTrack.bookTitle}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {`${subtitle} • ${formatShortTime(currentTime)}/${formatShortTime(duration)}`}
              </Text>
            </View>
          </Pressable>

          <View style={styles.actions}>
            <Pressable
              onPress={() => void togglePlay()}
              style={({ pressed }) => [styles.playBtn, pressed && { opacity: 0.85 }]}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={isPlaying ? 'Pause podcast' : 'Play podcast'}
            >
              {isBuffering ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Feather
                  name={isPlaying ? 'pause' : 'play'}
                  size={16}
                  color="#FFFFFF"
                  style={!isPlaying ? { marginLeft: 2 } : undefined}
                />
              )}
            </Pressable>

            <Pressable
              onPress={stopAndClear}
              style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.7 }]}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Stop and close podcast player"
            >
              <Feather name="x" size={17} color={colors.textSecondary} />
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    overlayWrap: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      zIndex: 50,
    },
    container: {
      backgroundColor: isDark ? '#182235' : colors.surfaceCard,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(249, 115, 22, 0.35)' : colors.surfaceBorder,
      overflow: 'hidden',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: isDark ? 0.42 : 0.14,
      shadowRadius: 14,
      elevation: 10,
    },
    progressTrack: {
      height: 3,
      backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.surface,
      width: '100%',
    },
    progressFill: {
      height: '100%',
      backgroundColor: colors.accent,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 10,
    },
    infoPress: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minWidth: 0,
    },
    artwork: {
      width: 40,
      height: 40,
      borderRadius: radii.sm,
      backgroundColor: colors.surface,
    },
    artworkFallback: {
      width: 40,
      height: 40,
      borderRadius: radii.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textBlock: {
      flex: 1,
      gap: 2,
      minWidth: 0,
    },
    title: {
      fontSize: 13.5,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    subtitle: {
      fontSize: 11.5,
      fontWeight: '500',
      color: colors.textSecondary,
    },
    actions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    playBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeBtn: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
