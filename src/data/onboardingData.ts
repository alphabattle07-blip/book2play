import { LIBRARY_CATEGORIES } from './publicLibraryData';

export interface IntroSlide {
  id: string;
  badge: string;
  title: string;
  highlight: string;
  description: string;
  previewTitle: string;
  previewMeta: string;
  statsLabel: string;
  accentColor: string;
  kind: 'library' | 'storyboard' | 'action-plan';
}

export const INTRO_SLIDES: IntroSlide[] = [
  {
    id: 'library',
    badge: '70,000+ BOOKS & YOUR PDFs',
    title: 'Pick any classic or upload your own ',
    highlight: 'PDF',
    description:
      'Browse 70,000+ free public-domain books or drop in any PDF from your phone—every chapter is ready to transform.',
    previewTitle: 'Meditations • Book IV',
    previewMeta: 'Public Domain • 4 min read → 85s play',
    statsLabel: 'Instant chapter parsing',
    accentColor: '#2563EB',
    kind: 'library',
  },
  {
    id: 'storyboard',
    badge: 'AI VISUAL STORYBOARD',
    title: 'Watch dense chapters become ',
    highlight: '90s animated plays',
    description:
      'Instead of passive walls of text, Book2Play turns key ideas into illustrated scenes with narration and clear visual metaphors.',
    previewTitle: 'Atomic Habits • Ch. 1',
    previewMeta: '1% Compound Effect • 6 illustrated scenes',
    statsLabel: '85 sec animated story',
    accentColor: '#10E588',
    kind: 'storyboard',
  },
  {
    id: 'action-plan',
    badge: 'LEARN BY DOING',
    title: 'Turn every play into a ',
    highlight: '7-day action plan',
    description:
      'Finish every chapter with 3 distilled lessons, 5 concrete actions, and a trackable 7-day habit plan built for real life.',
    previewTitle: '7-Day Habit Builder',
    previewMeta: '3 Lessons • 5 Actions • Daily Check-ins',
    statsLabel: 'Trackable progress',
    accentColor: '#4F46E5',
    kind: 'action-plan',
  },
];

export interface GoalOption {
  id: string;
  label: string;
  subtitle: string;
  icon: 'trending-up' | 'target' | 'zap' | 'compass' | 'book-open' | 'upload-cloud';
}

export const GOAL_OPTIONS_RICH: GoalOption[] = [
  {
    id: 'Build better daily habits',
    label: 'Build better daily habits',
    subtitle: 'Turn 1% insights into 7-day action plans',
    icon: 'zap',
  },
  {
    id: 'Master strategy & leadership',
    label: 'Master strategy & leadership',
    subtitle: 'Sharpen decision-making and focus',
    icon: 'target',
  },
  {
    id: 'Learn faster from PDFs & notes',
    label: 'Learn faster from PDFs & notes',
    subtitle: 'Convert study material into visual plays',
    icon: 'upload-cloud',
  },
  {
    id: 'Explore timeless philosophy',
    label: 'Explore timeless philosophy',
    subtitle: 'Stoicism, classics, and clear thinking',
    icon: 'compass',
  },
  {
    id: 'Grow my career & finances',
    label: 'Grow my career & finances',
    subtitle: 'Practical mental models for work & wealth',
    icon: 'trending-up',
  },
  {
    id: 'Read more classics effortlessly',
    label: 'Read more classics effortlessly',
    subtitle: '60–90s visual stories before diving deep',
    icon: 'book-open',
  },
];

export const GOAL_OPTIONS: string[] = GOAL_OPTIONS_RICH.map((g) => g.label);

export const DAILY_MINUTES_OPTIONS = [
  { minutes: 5, label: '5 min', tag: 'Casual' },
  { minutes: 10, label: '10 min', tag: 'Recommended' },
  { minutes: 15, label: '15 min', tag: 'Deep Focus' },
] as const;

export interface CategoryOption {
  id: string;
  label: string;
  libraryCategory: (typeof LIBRARY_CATEGORIES)[number];
  description: string;
  icon: string;
}

/**
 * Aligned directly with LIBRARY_CATEGORIES in publicLibraryData.ts
 * so onboarding selections actually filter & rank the user's For You feed.
 */
export const CATEGORY_OPTIONS: CategoryOption[] = [
  {
    id: 'Self-Growth',
    label: 'Self-Growth',
    libraryCategory: 'Self-Growth',
    description: 'Habits, mindset & daily systems',
    icon: 'bulb',
  },
  {
    id: 'Philosophy',
    label: 'Philosophy',
    libraryCategory: 'Philosophy',
    description: 'Stoicism, Plato & timeless wisdom',
    icon: 'columns',
  },
  {
    id: 'Strategy',
    label: 'Strategy',
    libraryCategory: 'Strategy',
    description: 'Leadership, leverage & decision-making',
    icon: 'rocket',
  },
  {
    id: 'Psychology',
    label: 'Psychology',
    libraryCategory: 'Psychology',
    description: 'Cognition, behavior & human nature',
    icon: 'lotus',
  },
  {
    id: 'Finance',
    label: 'Finance',
    libraryCategory: 'Finance',
    description: 'Wealth creation & economic thinking',
    icon: 'cap',
  },
  {
    id: 'Science',
    label: 'Science',
    libraryCategory: 'Science',
    description: 'Discovery, physics & how the world works',
    icon: 'apple',
  },
  {
    id: 'History',
    label: 'History',
    libraryCategory: 'History',
    description: 'Civilizations, biographies & turning points',
    icon: 'vase',
  },
  {
    id: 'Fiction',
    label: 'Fiction',
    libraryCategory: 'Fiction',
    description: 'Classic literature & storytelling',
    icon: 'quill',
  },
];

export const TOPIC_OPTIONS: string[] = CATEGORY_OPTIONS.map((c) => c.label);
