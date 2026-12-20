import React, { createContext, useContext, useState } from 'react';
import { LibraryBook } from '../data/publicLibraryData';

export type AuthMethod = 'google' | 'facebook' | 'email' | null;

export interface SavedPlayRecord {
  key: string;
  bookId: string;
  chapterId: string;
  bookTitle: string;
  chapterTitle: string;
  videoUrl: string;
  durationSeconds?: number;
  completedAt: string;
}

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
  savedBookIds: string[];
  toggleSaveBook: (bookId: string) => void;
  uploadedBooks: LibraryBook[];
  setUploadedBooks: (books: LibraryBook[]) => void;
  addUploadedBook: (book: LibraryBook) => void;
  removeUploadedBook: (bookId: string) => void;
  completedActions: Record<string, boolean>;
  toggleActionDone: (actionKey: string) => void;
  completedPlanDays: Record<string, boolean>;
  togglePlanDayDone: (dayKey: string) => void;
  generatedPlays: Record<string, SavedPlayRecord>;
  recordGeneratedPlay: (play: Omit<SavedPlayRecord, 'key' | 'completedAt'>) => void;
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
  const [savedBookIds, setSavedBookIds] = useState<string[]>([
    'gutenberg-2680',
    'gutenberg-1232',
    'atomic-habits',
  ]);
  const [uploadedBooks, setUploadedBooks] = useState<LibraryBook[]>([]);
  const [completedActions, setCompletedActions] = useState<Record<string, boolean>>({});
  const [completedPlanDays, setCompletedPlanDays] = useState<Record<string, boolean>>({});
  const [generatedPlays, setGeneratedPlays] = useState<Record<string, SavedPlayRecord>>({});

  const toggleGoal = (goal: string) => setSelectedGoals((prev) => toggleItem(prev, goal));
  const toggleTopic = (topic: string) => setSelectedTopics((prev) => toggleItem(prev, topic));
  const toggleCategory = (categoryId: string) =>
    setSelectedCategories((prev) => toggleItem(prev, categoryId));
  const toggleTitle = (titleId: string) => {
    setSelectedTitles((prev) => toggleItem(prev, titleId));
    setSavedBookIds((prev) => (prev.includes(titleId) ? prev : [...prev, titleId]));
  };
  const toggleSaveBook = (bookId: string) =>
    setSavedBookIds((prev) => toggleItem(prev, bookId));

  const addUploadedBook = (book: LibraryBook) => {
    setUploadedBooks((prev) => [book, ...prev.filter((b) => b.id !== book.id)]);
  };

  const removeUploadedBook = (bookId: string) => {
    setUploadedBooks((prev) => prev.filter((b) => b.id !== bookId));
    setSavedBookIds((prev) => prev.filter((id) => id !== bookId));
  };

  const toggleActionDone = (actionKey: string) =>
    setCompletedActions((prev) => ({ ...prev, [actionKey]: !prev[actionKey] }));

  const togglePlanDayDone = (dayKey: string) =>
    setCompletedPlanDays((prev) => ({ ...prev, [dayKey]: !prev[dayKey] }));

  const recordGeneratedPlay = (play: Omit<SavedPlayRecord, 'key' | 'completedAt'>) => {
    const key = `${play.bookId}:${play.chapterId}`;
    setGeneratedPlays((prev) => ({
      ...prev,
      [key]: {
        ...play,
        key,
        completedAt: new Date().toISOString(),
      },
    }));
  };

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
        savedBookIds,
        toggleSaveBook,
        uploadedBooks,
        setUploadedBooks,
        addUploadedBook,
        removeUploadedBook,
        completedActions,
        toggleActionDone,
        completedPlanDays,
        togglePlanDayDone,
        generatedPlays,
        recordGeneratedPlay,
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
