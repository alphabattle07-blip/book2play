import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LibraryBook } from '../data/publicLibraryData';
import {
  AuthResponse,
  fetchCurrentUser,
  syncUserPreferences,
} from '../services/authApi';
import {
  loadLocalUploadedBooksIndex,
  removeLocalUploadedBook,
  saveLocalUploadedBook,
} from '../services/localPdfLibraryStorage';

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

interface PersistedState {
  hasCompletedOnboarding: boolean;
  authToken: string | null;
  userId: string | null;
  authMethod: AuthMethod;
  userName: string;
  userEmail: string;
  dailyMinutesGoal: number;
  selectedGoals: string[];
  selectedTopics: string[];
  selectedCategories: string[];
  selectedTitles: string[];
  savedBookIds: string[];
  completedActions: Record<string, boolean>;
  completedPlanDays: Record<string, boolean>;
  generatedPlays: Record<string, SavedPlayRecord>;
}

const STORAGE_KEY = '@book2play/onboarding_state_v1';

const DEFAULT_SAVED_BOOKS = ['atomic-habits', 'gutenberg-2680', 'gutenberg-1232'];

interface OnboardingContextValue {
  isHydrated: boolean;
  hasCompletedOnboarding: boolean;
  completeOnboarding: () => void;
  authToken: string | null;
  userId: string | null;
  isAuthenticated: boolean;
  authMethod: AuthMethod;
  setAuthMethod: (method: AuthMethod) => void;
  userName: string;
  userEmail: string;
  setAuthSession: (session: AuthResponse) => void;
  signOut: () => void;
  setUserProfile: (profile: { method: Exclude<AuthMethod, null>; name?: string; email?: string }) => void;
  dailyMinutesGoal: number;
  setDailyMinutesGoal: (minutes: number) => void;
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
  const [isHydrated, setIsHydrated] = useState(false);
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [authMethod, setAuthMethod] = useState<AuthMethod>(null);
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [dailyMinutesGoal, setDailyMinutesGoal] = useState(10);
  const [selectedGoals, setSelectedGoals] = useState<string[]>([]);
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedTitles, setSelectedTitles] = useState<string[]>([]);
  const [savedBookIds, setSavedBookIds] = useState<string[]>(DEFAULT_SAVED_BOOKS);
  const [uploadedBooks, setUploadedBooks] = useState<LibraryBook[]>([]);
  const [completedActions, setCompletedActions] = useState<Record<string, boolean>>({});
  const [completedPlanDays, setCompletedPlanDays] = useState<Record<string, boolean>>({});
  const [generatedPlays, setGeneratedPlays] = useState<Record<string, SavedPlayRecord>>({});

  // Hydrate persisted state & phone-local uploaded PDF library on mount
  useEffect(() => {
    let mounted = true;
    Promise.all([AsyncStorage.getItem(STORAGE_KEY), loadLocalUploadedBooksIndex()])
      .then(([raw, localPdfs]) => {
        if (!mounted) return;
        if (localPdfs.length > 0) {
          setUploadedBooks(localPdfs);
        }
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (typeof parsed.hasCompletedOnboarding === 'boolean') {
          setHasCompletedOnboarding(parsed.hasCompletedOnboarding);
        }
        if (typeof parsed.authToken === 'string' && parsed.authToken.length > 0) {
          setAuthToken(parsed.authToken);
        }
        if (typeof parsed.userId === 'string') setUserId(parsed.userId);
        if (parsed.authMethod !== undefined) setAuthMethod(parsed.authMethod);
        if (typeof parsed.userName === 'string') setUserName(parsed.userName);
        if (typeof parsed.userEmail === 'string') setUserEmail(parsed.userEmail);
        if (typeof parsed.dailyMinutesGoal === 'number') {
          setDailyMinutesGoal(parsed.dailyMinutesGoal);
        }
        if (Array.isArray(parsed.selectedGoals)) setSelectedGoals(parsed.selectedGoals);
        if (Array.isArray(parsed.selectedTopics)) setSelectedTopics(parsed.selectedTopics);
        if (Array.isArray(parsed.selectedCategories)) {
          setSelectedCategories(parsed.selectedCategories);
        }
        if (Array.isArray(parsed.selectedTitles)) setSelectedTitles(parsed.selectedTitles);
        if (Array.isArray(parsed.savedBookIds)) setSavedBookIds(parsed.savedBookIds);
        if (parsed.completedActions) setCompletedActions(parsed.completedActions);
        if (parsed.completedPlanDays) setCompletedPlanDays(parsed.completedPlanDays);
        if (parsed.generatedPlays) setGeneratedPlays(parsed.generatedPlays);
      })
      .catch(() => {
        // Ignore storage read errors and fall back to defaults
      })
      .finally(() => {
        if (mounted) setIsHydrated(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Verify existing JWT token against Neon backend on startup
  useEffect(() => {
    if (!isHydrated || !authToken) return;
    let mounted = true;
    fetchCurrentUser(authToken)
      .then(({ user }) => {
        if (!mounted) return;
        setUserId(user.id);
        setUserName(user.name);
        setUserEmail(user.email);
        if (typeof user.dailyMinutesGoal === 'number') {
          setDailyMinutesGoal(user.dailyMinutesGoal);
        }
        if (user.selectedGoals.length > 0) {
          setSelectedGoals(user.selectedGoals);
        }
        if (user.selectedCategories.length > 0) {
          setSelectedCategories(user.selectedCategories);
        }
      })
      .catch((err: Error & { status?: number }) => {
        if (!mounted) return;
        if (err?.status === 401) {
          setAuthToken(null);
          setUserId(null);
          setAuthMethod(null);
        }
      });
    return () => {
      mounted = false;
    };
  }, [isHydrated, authToken]);

  // Persist changes after hydration
  useEffect(() => {
    if (!isHydrated) return;
    const payload: PersistedState = {
      hasCompletedOnboarding,
      authToken,
      userId,
      authMethod,
      userName,
      userEmail,
      dailyMinutesGoal,
      selectedGoals,
      selectedTopics,
      selectedCategories,
      selectedTitles,
      savedBookIds,
      completedActions,
      completedPlanDays,
      generatedPlays,
    };
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload)).catch(() => {
      // Ignore storage write errors
    });
  }, [
    isHydrated,
    hasCompletedOnboarding,
    authToken,
    userId,
    authMethod,
    userName,
    userEmail,
    dailyMinutesGoal,
    selectedGoals,
    selectedTopics,
    selectedCategories,
    selectedTitles,
    savedBookIds,
    completedActions,
    completedPlanDays,
    generatedPlays,
  ]);

  const completeOnboarding = () => {
    setHasCompletedOnboarding(true);
    if (authToken) {
      void syncUserPreferences(authToken, {
        dailyMinutesGoal,
        selectedGoals,
        selectedCategories,
      }).catch(() => {
        // Non-blocking sync
      });
    }
  };

  const setAuthSession = ({ token, user }: AuthResponse) => {
    setAuthToken(token);
    setUserId(user.id);
    setAuthMethod('email');
    setUserName(user.name);
    setUserEmail(user.email);
    if (typeof user.dailyMinutesGoal === 'number') {
      setDailyMinutesGoal(user.dailyMinutesGoal);
    }
    if (user.selectedGoals.length > 0) {
      setSelectedGoals(user.selectedGoals);
    }
    if (user.selectedCategories.length > 0) {
      setSelectedCategories(user.selectedCategories);
    }
  };

  const signOut = () => {
    setAuthToken(null);
    setUserId(null);
    setAuthMethod(null);
    setUserName('');
    setUserEmail('');
  };

  const setUserProfile = (profile: {
    method: Exclude<AuthMethod, null>;
    name?: string;
    email?: string;
  }) => {
    setAuthMethod(profile.method);
    if (profile.name !== undefined) setUserName(profile.name);
    if (profile.email !== undefined) setUserEmail(profile.email);
  };

  const toggleGoal = (goal: string) => setSelectedGoals((prev) => toggleItem(prev, goal));
  const toggleTopic = (topic: string) => setSelectedTopics((prev) => toggleItem(prev, topic));
  const toggleCategory = (categoryId: string) =>
    setSelectedCategories((prev) => toggleItem(prev, categoryId));

  const toggleTitle = (titleId: string) => {
    setSelectedTitles((prev) => {
      const exists = prev.includes(titleId);
      setSavedBookIds((saved) =>
        exists ? saved.filter((id) => id !== titleId) : saved.includes(titleId) ? saved : [...saved, titleId],
      );
      return toggleItem(prev, titleId);
    });
  };

  const toggleSaveBook = (bookId: string) =>
    setSavedBookIds((prev) => toggleItem(prev, bookId));

  const addUploadedBook = (book: LibraryBook) => {
    const { chapters, ...summary } = book;
    const summaryBook: LibraryBook = {
      ...summary,
      chapterCount: book.chapterCount ?? chapters?.length ?? 0,
    };
    setUploadedBooks((prev) => [summaryBook, ...prev.filter((b) => b.id !== book.id)]);
    setSavedBookIds((prev) => (prev.includes(book.id) ? prev : [book.id, ...prev]));
    void saveLocalUploadedBook(book);
  };

  const removeUploadedBook = (bookId: string) => {
    setUploadedBooks((prev) => prev.filter((b) => b.id !== bookId));
    setSavedBookIds((prev) => prev.filter((id) => id !== bookId));
    void removeLocalUploadedBook(bookId);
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
    setHasCompletedOnboarding(false);
    setDailyMinutesGoal(10);
    setSelectedGoals([]);
    setSelectedTopics([]);
    setSelectedCategories([]);
    setSelectedTitles([]);
  };

  return (
    <OnboardingContext.Provider
      value={{
        isHydrated,
        hasCompletedOnboarding,
        completeOnboarding,
        authToken,
        userId,
        isAuthenticated: Boolean(authToken && userId),
        authMethod,
        setAuthMethod,
        userName,
        userEmail,
        setAuthSession,
        signOut,
        setUserProfile,
        dailyMinutesGoal,
        setDailyMinutesGoal,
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
