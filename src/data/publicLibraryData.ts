export interface BookChapter {
  id: string;
  number: number;
  title: string;
  wordCount: number;
  estimatedPlayMinutes: number;
  preview: string;
  content: string;
}

export interface LibraryBook {
  id: string;
  gutenbergId?: number;
  title: string;
  author: string;
  category: string;
  synopsis: string;
  coverUrl?: string;
  coverBg: string;
  coverAccent: string;
  textColor: string;
  downloadCount?: number;
  source: 'curated-public-domain' | 'project-gutenberg';
  chapterCount: number;
  isFeatured?: boolean;
  chapters?: BookChapter[];
}

export const LIBRARY_CATEGORIES = [
  'All',
  'Philosophy',
  'Strategy',
  'Self-Growth',
  'Habits',
  'Finance',
  'Psychology',
  'Science',
  'History',
] as const;

export const LOCAL_PUBLIC_BOOKS: LibraryBook[] = [
  {
    id: 'meditations',
    gutenbergId: 2680,
    title: 'Meditations',
    author: 'Marcus Aurelius',
    category: 'Philosophy',
    synopsis:
      'Private reflections of the Roman Emperor on self-mastery, resilience, duty, and keeping calm amid chaos. Free public-domain edition (Project Gutenberg #2680).',
    coverBg: '#1D3557',
    coverAccent: '#A8DADC',
    textColor: '#FFFFFF',
    downloadCount: 94200,
    source: 'curated-public-domain',
    chapterCount: 3,
    isFeatured: true,
    chapters: [
      {
        id: 'book-2-morning-mindset',
        number: 1,
        title: 'Book II: Preparing for Difficult People',
        wordCount: 218,
        estimatedPlayMinutes: 1,
        preview:
          'Begin the morning by saying to yourself: today I shall meet with interference, ingratitude, insolence, and selfishness...',
        content: `Begin the morning by saying to yourself: today I shall meet with interference, ingratitude, insolence, disloyalty, ill-will, and selfishness — all of them due to the offenders' ignorance of what is good or evil. But I have long considered the nature of good and evil, and I know that the wrongdoer shares the same human nature and reason as I do. None of them can truly harm my character, for no one can implicate me in what is degrading. Nor can I be angry with my fellow human or hate them. We were born for cooperation, like feet, like hands, like eyelids, like the rows of the upper and lower teeth. To obstruct each other is unnatural; to feel anger and turn away is to act against cooperation. Concentrate every minute on doing what is in front of you with precise and genuine seriousness, dignity, kindness, and freedom from distraction.`,
      },
      {
        id: 'book-4-inner-citadel',
        number: 2,
        title: 'Book IV: The Inner Citadel',
        wordCount: 192,
        estimatedPlayMinutes: 1,
        preview:
          'Nowhere can a person find a quieter or more untroubled retreat than in their own mind.',
        content: `People seek retreats for themselves in the country, by the sea, and in the hills, and you too are accustomed to desire such places. Yet this is altogether unphilosophical, for it is in your power whenever you choose to retire into yourself. Nowhere can a person find a quieter or more untroubled retreat than in their own soul, especially when it holds thoughts that bring instant peace the moment we look upon them. External things do not touch the soul; disturbance comes only from our own judgment within. Remove the judgment "I have been harmed," and the harm itself disappears. What stands in the way becomes the way.`,
      },
      {
        id: 'book-5-rising-with-purpose',
        number: 3,
        title: 'Book V: Rising for Human Work',
        wordCount: 185,
        estimatedPlayMinutes: 1,
        preview:
          'At dawn, when you have trouble getting out of bed, tell yourself: I have to go to work — as a human being.',
        content: `At dawn, when you have trouble getting out of bed, tell yourself: I have to go to work — as a human being. Look at the plants, the sparrows, the ants, the spiders, the bees, all doing their own tasks and putting the world in order as best they can. Do not waste time arguing about what a good person should be. Be one. Fill your mind with habits of generous thoughts, because the soul becomes dyed with the color of its thoughts.`,
      },
    ],
  },
  {
    id: 'art-of-war',
    gutenbergId: 132,
    title: 'The Art of War',
    author: 'Sun Tzu',
    category: 'Strategy',
    synopsis:
      'Timeless treatise on strategy, preparation, adaptability, and winning through clarity rather than brute force. Free public-domain edition (Project Gutenberg #132).',
    coverBg: '#8B1E1E',
    coverAccent: '#F4D03F',
    textColor: '#FFFFFF',
    downloadCount: 81400,
    source: 'curated-public-domain',
    chapterCount: 3,
    isFeatured: true,
    chapters: [
      {
        id: 'chapter-1-laying-plans',
        number: 1,
        title: 'Chapter 1: Laying Plans',
        wordCount: 196,
        estimatedPlayMinutes: 1,
        preview:
          'Strategy is governed by five constant factors: Moral Purpose, Timing, Terrain, Leadership, and Discipline.',
        content: `Strategy is governed by five constant factors that must be weighed before taking action: Moral Purpose, Timing, Terrain, Leadership, and Discipline. The leader who wins makes many calculations in the temple before the battle is ever fought; the leader who loses makes few calculations beforehand. Victory belongs to preparation long before the first move is seen.`,
      },
      {
        id: 'chapter-3-attack-by-stratagem',
        number: 2,
        title: 'Chapter 3: Winning Without Fighting',
        wordCount: 184,
        estimatedPlayMinutes: 1,
        preview:
          'Supreme excellence consists in resolving resistance without needless battle. Know yourself and know your opponent.',
        content: `Supreme excellence consists in resolving resistance without needless battle. Remember this golden rule: if you know your opponent and know yourself, you need not fear the result of a hundred contests. If you know yourself but not your opponent, for every victory gained you will also suffer a defeat.`,
      },
      {
        id: 'chapter-6-weak-and-strong',
        number: 3,
        title: 'Chapter 6: Be Like Water',
        wordCount: 176,
        estimatedPlayMinutes: 1,
        preview:
          'Water shapes its course according to the ground over which it flows; the wise thinker adapts to changing circumstances.',
        content: `Water shapes its course according to the ground over which it flows; similarly, a wise thinker adapts tactics to the situation in front of them. Just as water retains no constant shape, there are no rigid permanent conditions in life or work. The person who can adapt and evolve with changing circumstances achieves mastery.`,
      },
    ],
  },
  {
    id: 'as-a-man-thinketh',
    gutenbergId: 4507,
    title: 'As a Man Thinketh',
    author: 'James Allen',
    category: 'Self-Growth',
    synopsis:
      'Classic guide to how daily thought patterns quietly shape character, habits, circumstances, and serenity. Free public-domain edition (Project Gutenberg #4507).',
    coverBg: '#1E6B4F',
    coverAccent: '#2CE080',
    textColor: '#FFFFFF',
    downloadCount: 53100,
    source: 'curated-public-domain',
    chapterCount: 2,
    isFeatured: true,
    chapters: [
      {
        id: 'chapter-1-thought-and-character',
        number: 1,
        title: 'Thought and Character',
        wordCount: 182,
        estimatedPlayMinutes: 1,
        preview:
          'A person is literally what they think, their character being the complete sum of all their thoughts.',
        content: `A person is literally what they think, their character being the complete sum of all their thoughts. Just as a plant springs from the seed, every act springs from the hidden seeds of thought. By weeding out useless thoughts and cultivating disciplined thoughts, a person becomes the master gardener of their own mind.`,
      },
      {
        id: 'chapter-2-thought-and-purpose',
        number: 2,
        title: 'Thought and Purpose',
        wordCount: 175,
        estimatedPlayMinutes: 1,
        preview:
          'Until thought is linked with purpose there is no intelligent accomplishment. Choose a clear central aim.',
        content: `Until thought is linked with purpose there is no intelligent accomplishment. Those who have no central purpose fall an easy prey to petty worries and fears. Make a clear legitimate purpose the centralizing point of your thoughts and daily work.`,
      },
    ],
  },
  {
    id: 'phaedo',
    gutenbergId: 1658,
    title: 'Phaedo',
    author: 'Plato',
    category: 'Philosophy',
    synopsis:
      'Socrates’ final philosophical dialogue on courage, reason, curiosity, and examining life with clarity. Free public-domain edition (Project Gutenberg #1658).',
    coverBg: '#726E47',
    coverAccent: '#E6E4D5',
    textColor: '#FFFFFF',
    downloadCount: 38900,
    source: 'curated-public-domain',
    chapterCount: 2,
    chapters: [
      {
        id: 'chapter-1-examining-ideas',
        number: 1,
        title: 'The Courage to Question',
        wordCount: 174,
        estimatedPlayMinutes: 1,
        preview:
          'Socrates warns his friends against becoming haters of reason when an argument turns out to be harder than expected.',
        content: `In his final conversation with his friends, Socrates offers a timeless warning: beware of becoming a hater of reasoned inquiry. Keep questioning, test every hypothesis honestly, and care far more about discovering what is true than about winning a debate.`,
      },
      {
        id: 'chapter-2-method-of-hypothesis',
        number: 2,
        title: 'Testing Hypotheses',
        wordCount: 168,
        estimatedPlayMinutes: 1,
        preview:
          'Choose the strongest principle you can find, test what agrees with it, and refine it whenever evidence challenges it.',
        content: `Whenever you face a complex question, lay down the strongest principle you can currently justify. Examine everything that follows from it: whatever contradicts it, investigate closely and refine your thinking.`,
      },
    ],
  },
  {
    id: 'science-of-getting-rich',
    gutenbergId: 59844,
    title: 'The Science of Getting Rich',
    author: 'Wallace D. Wattles',
    category: 'Finance',
    synopsis:
      'Public-domain classic on creating value over competing, focused gratitude, and efficient daily action (Project Gutenberg #59844).',
    coverBg: '#4A235A',
    coverAccent: '#A9DFBF',
    textColor: '#FFFFFF',
    downloadCount: 44700,
    source: 'curated-public-domain',
    chapterCount: 2,
    chapters: [
      {
        id: 'chapter-1-create-not-compete',
        number: 1,
        title: 'Create Value Instead of Competing',
        wordCount: 172,
        estimatedPlayMinutes: 1,
        preview:
          'Shift from a competitive mindset to a creative mindset: give every person more in use value than you take in cash value.',
        content: `Lasting prosperity comes from moving out of the competitive mind and into the creative mind. Give every person more in use value than you receive in cash value, and every exchange leaves the world richer.`,
      },
      {
        id: 'chapter-2-efficient-action',
        number: 2,
        title: 'Efficient Daily Action',
        wordCount: 169,
        estimatedPlayMinutes: 1,
        preview:
          'Vision without action is a daydream. Do all that can be done today, and do each single act efficiently.',
        content: `Vision must be joined with purposeful action today. Focus on doing every single act of today with full attention, skill, and purpose. Success is built by stacking efficient, well-crafted actions day after day.`,
      },
    ],
  },
  {
    id: 'atomic-habits',
    title: 'Atomic Habits (PoC Demo)',
    author: 'James Clear (Sample Summary)',
    category: 'Habits',
    synopsis:
      'Included PoC demo chapter illustrating the 1% compound effect, the Plateau of Latent Potential, and building repeatable daily systems.',
    coverBg: '#C8A951',
    coverAccent: '#FFFFFF',
    textColor: '#1E1A11',
    downloadCount: 120000,
    source: 'curated-public-domain',
    chapterCount: 1,
    isFeatured: true,
    chapters: [
      {
        id: 'chapter-1',
        number: 1,
        title: 'The Surprising Power of Atomic Habits',
        wordCount: 194,
        estimatedPlayMinutes: 1,
        preview:
          'In 2003, British Cycling believed in "the aggregation of marginal gains" — searching for a tiny 1% improvement in everything...',
        content: `In 2003, British Cycling hired Dave Brailsford as performance director. For nearly a century, British riders had achieved almost nothing at the Tour de France. Brailsford believed in "the aggregation of marginal gains" — searching for a tiny 1 percent improvement in everything related to cycling. Improving by 1 percent every day makes you 37 times better after one year, while declining by 1 percent daily drops you nearly to zero. Habits are the compound interest of self-improvement. Forget about setting goals alone; focus on building systems instead.`,
      },
    ],
  },
];
