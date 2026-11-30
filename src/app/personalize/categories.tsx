import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { PrimaryButton } from '../../components/PrimaryButton';
import { StepHeader } from '../../components/StepHeader';
import { colors, radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { CATEGORY_OPTIONS } from '../../data/onboardingData';

function CategoryIcon({ icon }: { icon: string }) {
  const color = colors.textPrimary;
  switch (icon) {
    case 'vase':
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
          <Path
            d="M8 3H16M9 3V6C7 7.5 6 10 6 13C6 17 8.5 20 12 20C15.5 20 18 17 18 13C18 10 17 7.5 15 6V3M6 9C4.5 9 4 10.5 4.5 12C5 13 6 13 6 13M18 9C19.5 9 20 10.5 19.5 12C19 13 18 13 18 13"
            stroke={color}
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    case 'hearts':
      return <MaterialCommunityIcons name="heart-multiple-outline" size={20} color={color} />;
    case 'bulb':
      return <MaterialCommunityIcons name="lightbulb-on-outline" size={20} color={color} />;
    case 'quill':
      return <MaterialCommunityIcons name="feather" size={20} color={color} />;
    case 'tent':
      return <MaterialCommunityIcons name="tent" size={20} color={color} />;
    case 'columns':
      return <MaterialCommunityIcons name="bank-outline" size={20} color={color} />;
    case 'cap':
      return <MaterialCommunityIcons name="school-outline" size={20} color={color} />;
    case 'lotus':
      return <MaterialCommunityIcons name="spa-outline" size={20} color={color} />;
    case 'apple':
      return <MaterialCommunityIcons name="food-apple-outline" size={20} color={color} />;
    case 'rocket':
      return <MaterialCommunityIcons name="rocket-launch-outline" size={20} color={color} />;
    default:
      return <Feather name="book-open" size={18} color={color} />;
  }
}

export default function CategoriesScreen() {
  const { selectedCategories, toggleCategory } = useOnboarding();
  const hasSelection = selectedCategories.length > 0;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <StepHeader step={3} totalSteps={4} />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.headline}>
            Follow categories you&apos;re interested in to get recommendations
          </Text>

          <View style={styles.optionsList}>
            {CATEGORY_OPTIONS.map((cat) => {
              const selected = selectedCategories.includes(cat.id);
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => toggleCategory(cat.id)}
                  style={({ pressed }) => [
                    styles.optionCard,
                    selected && styles.optionCardSelected,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.leftGroup}>
                    <CategoryIcon icon={cat.icon} />
                    <Text style={styles.optionText}>{cat.label}</Text>
                  </View>
                  {selected ? (
                    <Feather name="check" size={18} color={colors.blue} />
                  ) : null}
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
            onPress={() => router.push('/personalize/titles')}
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
    marginBottom: 22,
  },
  optionsList: {
    gap: 14,
  },
  optionCard: {
    minHeight: 52,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  optionCardSelected: {
    backgroundColor: colors.blueSelectedBg,
    borderColor: colors.blue,
  },
  pressed: {
    opacity: 0.85,
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  optionText: {
    ...typography.option,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    backgroundColor: colors.white,
  },
});
