import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { PrimaryButton } from '../../components/PrimaryButton';
import { StepHeader } from '../../components/StepHeader';
import { radii, spacing, typography } from '../../constants/theme';
import { useOnboarding } from '../../context/OnboardingContext';
import { useTheme } from '../../context/ThemeContext';
import { CATEGORY_OPTIONS } from '../../data/onboardingData';

function CategoryIcon({
  icon,
  selected,
  accentColor,
  defaultColor,
}: {
  icon: string;
  selected: boolean;
  accentColor: string;
  defaultColor: string;
}) {
  const color = selected ? accentColor : defaultColor;
  switch (icon) {
    case 'vase':
      return <MaterialCommunityIcons name="pillar" size={20} color={color} />;
    case 'bulb':
      return <MaterialCommunityIcons name="lightbulb-on-outline" size={20} color={color} />;
    case 'quill':
      return <MaterialCommunityIcons name="feather" size={20} color={color} />;
    case 'columns':
      return <MaterialCommunityIcons name="bank-outline" size={20} color={color} />;
    case 'cap':
      return <MaterialCommunityIcons name="cash-multiple" size={20} color={color} />;
    case 'lotus':
      return <MaterialCommunityIcons name="brain" size={20} color={color} />;
    case 'apple':
      return <MaterialCommunityIcons name="atom" size={20} color={color} />;
    case 'rocket':
      return <MaterialCommunityIcons name="chess-knight" size={20} color={color} />;
    default:
      return <Feather name="book-open" size={18} color={color} />;
  }
}

export default function CategoriesScreen() {
  const { selectedCategories, toggleCategory } = useOnboarding();
  const { colors } = useTheme();
  const hasSelection = selectedCategories.length > 0;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <StepHeader
          step={2}
          totalSteps={3}
          onSkip={() => router.push('/personalize/titles')}
        />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={[styles.headline, { color: colors.textPrimary }]}>
            Which topics spark your curiosity?
          </Text>
          <Text style={[styles.helper, { color: colors.textMuted }]}>
            These directly filter your For You feed and 70,000+ public-domain catalog.
          </Text>

          <View style={styles.grid}>
            {CATEGORY_OPTIONS.map((cat) => {
              const selected = selectedCategories.includes(cat.id);
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => toggleCategory(cat.id)}
                  style={({ pressed }) => [
                    styles.card,
                    {
                      backgroundColor: selected ? colors.blueSelectedBg : colors.surfaceCard,
                      borderColor: selected ? colors.accent : colors.surfaceBorder,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.cardTop}>
                    <View
                      style={[
                        styles.iconPill,
                        {
                          backgroundColor: selected ? colors.accentSoft : colors.surface,
                          borderColor: selected ? colors.accent : colors.surfaceBorder,
                        },
                      ]}
                    >
                      <CategoryIcon
                        icon={cat.icon}
                        selected={selected}
                        accentColor={colors.accent}
                        defaultColor={colors.textPrimary}
                      />
                    </View>
                    {selected ? (
                      <View style={[styles.checkBadge, { backgroundColor: colors.accent }]}>
                        <Feather name="check" size={12} color="#FFFFFF" />
                      </View>
                    ) : null}
                  </View>

                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                    {cat.label}
                  </Text>
                  <Text
                    style={[styles.cardDesc, { color: colors.textMuted }]}
                    numberOfLines={2}
                  >
                    {cat.description}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        <View
          style={[
            styles.footer,
            { backgroundColor: colors.background, borderTopColor: colors.surfaceBorder },
          ]}
        >
          <PrimaryButton
            label={
              hasSelection
                ? `Continue (${selectedCategories.length} selected)`
                : 'Select at least 1 topic'
            }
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
  },
  container: {
    flex: 1,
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
    marginBottom: 6,
  },
  helper: {
    ...typography.body,
    fontSize: 14,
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
    borderRadius: radii.md,
    padding: 14,
    borderWidth: 1.5,
    gap: 8,
  },
  pressed: {
    opacity: 0.88,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconPill: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  cardDesc: {
    fontSize: 12,
    lineHeight: 16,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    borderTopWidth: 1,
  },
});
