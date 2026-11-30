import React, { createContext, useContext, useState } from 'react';

export type AuthMethod = 'google' | 'facebook' | 'email' | null;

interface OnboardingContextValue {
  authMethod: AuthMethod;
  setAuthMethod: (method: AuthMethod) => void;
  selectedGoals: string[];
  toggleGoal: (goal: string) => void;
  selectedTopics: string[];
  toggleTopic: (topic: string) => void;
  selectedCategories: string[];
  toggleCategory: (categoryId: string) => void;
  selectedTitles: string[];
  toggleTitle: (titleId: string) => void;
  resetOnboarding: () => void;
}

const OnboardingContext = createContext<OnboardingContextValue | undefined>(undefined);

function toggleItem(list: string[], item: string): string[] {
  return list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item];
}

export function OnboardingProvider({ children }: { children: React.ReactNode }) {
  const [authMethod, setAuthMethod] = useState<AuthMethod>(null);
  const [selectedGoals, setSelectedGoals] = useState<string[]>([]);
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedTitles, setSelectedTitles] = useState<string[]>([]);

  const toggleGoal = (goal: string) => setSelectedGoals((prev) => toggleItem(prev, goal));
  const toggleTopic = (topic: string) => setSelectedTopics((prev) => toggleItem(prev, topic));
  const toggleCategory = (categoryId: string) =>
    setSelectedCategories((prev) => toggleItem(prev, categoryId));
  const toggleTitle = (titleId: string) =>
    setSelectedTitles((prev) => toggleItem(prev, titleId));

  const resetOnboarding = () => {
    setAuthMethod(null);
    setSelectedGoals([]);
    setSelectedTopics([]);
    setSelectedCategories([]);
    setSelectedTitles([]);
  };

  return (
    <OnboardingContext.Provider
      value={{
        authMethod,
        setAuthMethod,
        selectedGoals,
        toggleGoal,
        selectedTopics,
        toggleTopic,
        selectedCategories,
        toggleCategory,
        selectedTitles,
        toggleTitle,
        resetOnboarding,
      }}
    >
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding() {
  const ctx = useContext(OnboardingContext);
  if (!ctx) {
    throw new Error('useOnboarding must be used inside OnboardingProvider');
  }
  return ctx;
}
