import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome } from '@expo/vector-icons';
import { router } from 'expo-router';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { PrimaryButton } from '../../components/PrimaryButton';
import { radii, spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';

function LeoAvatar() {
  return (
    <View style={styles.avatarWrap}>
      <Svg width={84} height={84} viewBox="0 0 84 84">
        <Rect width="84" height="84" rx="12" fill="#D4DCE2" />
        {/* Shirt */}
        <Path d="M12 84 C14 62 70 62 72 84 Z" fill="#3B4D36" />
        {/* Head */}
        <Circle cx="42" cy="36" r="16" fill="#B6835D" />
        <Path d="M27 32 C27 19 57 19 57 32 C52 26 32 26 27 32 Z" fill="#1F2428" />
        {/* Glasses */}
        <Rect x="30" y="32" width="10" height="7" rx="2" stroke="#1F2428" strokeWidth="1.8" fill="none" />
        <Rect x="44" y="32" width="10" height="7" rx="2" stroke="#1F2428" strokeWidth="1.8" fill="none" />
        <Path d="M40 35 H44" stroke="#1F2428" strokeWidth="1.8" />
        {/* Smile */}
        <Path d="M36 44 Q42 48 48 44" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      </Svg>
    </View>
  );
}

export default function SocialProofScreen() {
  const { colors } = useTheme();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.topBlock}>
          <Text style={[styles.headline, { color: colors.accent }]}>Big results ahead!</Text>
          <Text style={[styles.statText, { color: colors.textPrimary }]}>
            <Text style={styles.bold}>87%</Text> of people using the Book2Play app have made{' '}
            <Text style={styles.bold}>positive changes</Text> in their lives.
          </Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.accentSoft }]}>
          <View style={styles.cardHeader}>
            <LeoAvatar />
            <View style={styles.metaCol}>
              <View style={styles.starsRow}>
                {[0, 1, 2, 3, 4].map((idx) => (
                  <FontAwesome key={idx} name="star" size={20} color={colors.star} />
                ))}
              </View>
              <Text style={[styles.authorName, { color: colors.textSecondary }]}>Leo M.</Text>
            </View>
          </View>

          <Text style={[styles.quote, { color: colors.textPrimary }]}>
            &ldquo;This is genuinely the most brilliant app out there...{' '}
            <Text style={styles.quoteBold}>
              It&apos;s so much better to spend your time gaining new insights from books rather
              than endlessly scrolling through social media.&rdquo;
            </Text>
          </Text>
        </View>

        <View style={styles.footer}>
          <PrimaryButton
            label="Continue"
            variant="primary"
            onPress={() => router.push('/personalize/topics')}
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
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: 48,
    paddingBottom: spacing.xl,
  },
  topBlock: {
    alignItems: 'center',
  },
  headline: {
    fontSize: 27,
    lineHeight: 33,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 12,
  },
  statText: {
    fontSize: 14.5,
    lineHeight: 20,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  bold: {
    fontWeight: '700',
  },
  card: {
    borderRadius: radii.lg,
    padding: 22,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 20,
  },
  avatarWrap: {
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  metaCol: {
    flex: 1,
    gap: 8,
  },
  starsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  authorName: {
    fontSize: 16,
    fontWeight: '500',
  },
  quote: {
    fontSize: 19,
    lineHeight: 28,
    fontFamily: 'Georgia',
  },
  quoteBold: {
    fontWeight: '700',
  },
  footer: {
    paddingTop: spacing.md,
  },
});
