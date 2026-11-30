export interface WelcomeBook {
  id: string;
  title: string;
  author: string;
  subtitle?: string;
  bgColor: string;
  accentColor: string;
  textColor: string;
  height: number;
  column: 0 | 1 | 2 | 3;
  motif:
    | 'podcast'
    | 'skeleton'
    | 'money'
    | 'puzzle'
    | 'cosmos'
    | 'flower'
    | 'circles'
    | 'couple'
    | 'brain'
    | 'barbell'
    | 'pencil'
    | 'evolution';
}

export const WELCOME_BOOKS: WelcomeBook[] = [
  // Column 0
  {
    id: 'history-hit',
    title: "DAN SNOW'S\nHISTORYHIT",
    author: '',
    bgColor: '#0E242B',
    accentColor: '#3EC4C7',
    textColor: '#FFFFFF',
    height: 112,
    column: 0,
    motif: 'podcast',
  },
  {
    id: 'brief-history',
    title: 'A BRIEF\nHISTORY\nOF TIME',
    author: 'STEPHEN\nHAWKING',
    subtitle: 'From the Big Bang to Black Holes',
    bgColor: '#7B6DC8',
    accentColor: '#121536',
    textColor: '#FFFFFF',
    height: 156,
    column: 0,
    motif: 'cosmos',
  },
  {
    id: 'critique-reason',
    title: 'Critique of\nPure Reason',
    author: 'Immanuel Kant',
    subtitle: 'A Philosophy Classic',
    bgColor: '#254C99',
    accentColor: '#EF4C3D',
    textColor: '#FFFFFF',
    height: 154,
    column: 0,
    motif: 'brain',
  },

  // Column 1
  {
    id: 'sixth-extinction',
    title: 'THE SIXTH\nEXTINCTION',
    author: 'Elizabeth Kolbert',
    subtitle: 'An Unnatural History',
    bgColor: '#E85650',
    accentColor: '#4B1210',
    textColor: '#FFFFFF',
    height: 146,
    column: 1,
    motif: 'skeleton',
  },
  {
    id: 'becoming',
    title: 'BECOMING',
    author: 'MICHELLE\nOBAMA',
    bgColor: '#DCE5EA',
    accentColor: '#E54242',
    textColor: '#0F2537',
    height: 154,
    column: 1,
    motif: 'flower',
  },
  {
    id: 'mentally-strong',
    title: '13 THINGS\nMENTALLY\nSTRONG PEOPLE\nDON’T DO',
    author: 'Amy Morin',
    bgColor: '#25D1C8',
    accentColor: '#0B2F36',
    textColor: '#FFFFFF',
    height: 154,
    column: 1,
    motif: 'barbell',
  },

  // Column 2
  {
    id: 'rich-dad-wall',
    title: 'RICH DAD,\nPOOR DAD',
    author: 'Robert T. Kiyosaki',
    subtitle: 'What the Rich Teach Their Kids About Money',
    bgColor: '#672E78',
    accentColor: '#A9D36E',
    textColor: '#FFFFFF',
    height: 148,
    column: 2,
    motif: 'money',
  },
  {
    id: 'atomic-habits',
    title: 'Atomic\nHabits',
    author: 'James Clear',
    subtitle: 'Tiny Changes, Remarkable Results',
    bgColor: '#DFC78A',
    accentColor: '#FFFFFF',
    textColor: '#1E1A11',
    height: 154,
    column: 2,
    motif: 'circles',
  },
  {
    id: 'thinking-fast-slow',
    title: 'THINKING,\nFAST AND SLOW',
    author: 'Daniel Kahneman',
    subtitle: 'Intuition or deliberation?',
    bgColor: '#F5EC38',
    accentColor: '#F07C29',
    textColor: '#1A1A1A',
    height: 154,
    column: 2,
    motif: 'pencil',
  },

  // Column 3
  {
    id: 'win-friends',
    title: 'How To Win\nFriends &\nInfluence\nPeople',
    author: 'DALE CARNEGIE',
    bgColor: '#EE3E54',
    accentColor: '#FFD95A',
    textColor: '#FFFFFF',
    height: 150,
    column: 3,
    motif: 'puzzle',
  },
  {
    id: 'simplify',
    title: 'Simplify',
    author: '',
    bgColor: '#E9C43C',
    accentColor: '#D6453A',
    textColor: '#1E1E1E',
    height: 102,
    column: 3,
    motif: 'couple',
  },
  {
    id: 'sapiens',
    title: 'Sapiens',
    author: 'YUVAL NOAH HARARI',
    subtitle: 'A Brief History of Humankind',
    bgColor: '#BA3629',
    accentColor: '#2A100D',
    textColor: '#FFFFFF',
    height: 154,
    column: 3,
    motif: 'evolution',
  },
];

export interface CarouselSlide {
  id: string;
  highlightWord: string;
  illustration: 'running' | 'relaxing' | 'driving' | 'traveling';
}

export const CAROUSEL_SLIDES: CarouselSlide[] = [
  { id: 'running', highlightWord: 'running', illustration: 'running' },
  { id: 'relaxing', highlightWord: 'relaxing', illustration: 'relaxing' },
  { id: 'driving', highlightWord: 'driving', illustration: 'driving' },
  { id: 'traveling', highlightWord: 'traveling', illustration: 'traveling' },
];

export const GOAL_OPTIONS: string[] = [
  'Boost my career',
  'Lead and manage better',
  'Build better habits',
  'Understand the world',
  'Grow as a person',
  'Get inspired by new ideas',
];

export const TOPIC_OPTIONS: string[] = [
  'Culture & Humankind',
  'Science & Technology',
  'Relationships & Family',
  'Money & Economics',
  'Career & Business',
  'Inspiration & Personal Growth',
  'Health & Meditation',
];

export interface CategoryOption {
  id: string;
  label: string;
  icon: string;
}

export const CATEGORY_OPTIONS: CategoryOption[] = [
  { id: 'history', label: 'History', icon: 'vase' },
  { id: 'sex-relationships', label: 'Sex & Relationships', icon: 'hearts' },
  { id: 'motivation', label: 'Motivation & Inspiration', icon: 'bulb' },
  { id: 'biography', label: 'Biography & Memoir', icon: 'quill' },
  { id: 'society-culture', label: 'Society and Culture', icon: 'tent' },
  { id: 'politics', label: 'Politics', icon: 'columns' },
  { id: 'education', label: 'Education', icon: 'cap' },
  { id: 'mindfulness', label: 'Mindfulness & Happiness', icon: 'lotus' },
  { id: 'health-nutrition', label: 'Health & Nutrition', icon: 'apple' },
  { id: 'entrepreneurship', label: 'Entrepreneurship', icon: 'rocket' },
];

export interface PickableTitle {
  id: string;
  title: string;
  author: string;
  subtitle?: string;
  coverBg: string;
  coverAccent: string;
  textColor: string;
  archBg: string;
  badgeColor: string;
  bigIdea?: boolean;
  motif: 'floral-brain' | 'puzzle-brain' | 'suitcase' | 'philosopher' | 'money' | 'sunrise';
}

export const PICKABLE_TITLES: PickableTitle[] = [
  {
    id: 'fit-mind',
    title: 'Fit Mind',
    author: 'Liam McClintock',
    subtitle: '4 Steps to Lasting Bliss',
    coverBg: '#D3E3F5',
    coverAccent: '#F07E36',
    textColor: '#0B1F2E',
    archBg: '#EBF2FA',
    badgeColor: '#6EA3D5',
    motif: 'floral-brain',
  },
  {
    id: 'fix-your-brain',
    title: 'YOU CAN FIX\nYOUR BRAIN',
    author: "Dr. Tom O'Bryan",
    subtitle: 'Just 1 Hour a Week to the Best Memory',
    coverBg: '#1C92CE',
    coverAccent: '#FFD23F',
    textColor: '#FFFFFF',
    archBg: '#E6F4FB',
    badgeColor: '#1C92CE',
    motif: 'puzzle-brain',
  },
  {
    id: 'risk-worth-taking',
    title: 'A Risk\nWorth Taking',
    author: 'TERI IJEOMA',
    subtitle: 'A Story of Breaking Free',
    coverBg: '#67A2D6',
    coverAccent: '#2B6CB0',
    textColor: '#0A2540',
    archBg: '#EAF2FA',
    badgeColor: '#5B8DC4',
    motif: 'suitcase',
  },
  {
    id: 'phaedo',
    title: 'PHAEDO',
    author: 'PLATO',
    coverBg: '#C4C29E',
    coverAccent: '#8C8964',
    textColor: '#2B2B1E',
    archBg: '#F4F3EB',
    badgeColor: '#726E47',
    bigIdea: true,
    motif: 'philosopher',
  },
  {
    id: 'rich-dad-poor-dad',
    title: 'RICH DAD,\nPOOR DAD',
    author: 'Robert T. Kiyosaki',
    subtitle: 'What the Rich Teach Their Kids About Money',
    coverBg: '#672E78',
    coverAccent: '#A9D36E',
    textColor: '#FFFFFF',
    archBg: '#F4ECF7',
    badgeColor: '#672E78',
    motif: 'money',
  },
  {
    id: 'the-5-am-club',
    title: 'THE 5 AM\nCLUB',
    author: 'ROBIN SHARMA',
    subtitle: 'Own Your Morning. Elevate Your Life.',
    coverBg: '#1D6B48',
    coverAccent: '#F37A2D',
    textColor: '#FFFFFF',
    archBg: '#FCEFE8',
    badgeColor: '#E57A34',
    motif: 'sunrise',
  },
];
