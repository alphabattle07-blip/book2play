export type ChapterDetectionMethod =
  | 'epub_toc'
  | 'html_structure'
  | 'pdf_outline'
  | 'toc_anchored'
  | 'heading_pattern'
  | 'ai_boundary'
  | 'fallback_thematic'
  | 'fallback_single_work';

export type SectionContentClass =
  | 'main_chapter'
  | 'supplementary'
  | 'non_essential_publication';

export type SectionKind =
  | 'chapter'
  | 'numbered_chapter'
  | 'descriptive_chapter'
  | 'part_as_chapter'
  | 'complete_work'
  | 'preface'
  | 'foreword'
  | 'introduction'
  | 'authors_note'
  | 'preliminary_guide'
  | 'prologue'
  | 'epilogue'
  | 'afterword'
  | 'appendix'
  | 'supplementary_other'
  | 'copyright'
  | 'publisher_info'
  | 'gutenberg_license'
  | 'table_of_contents'
  | 'front_matter_meta'
  | 'back_matter_meta';

export type ClassificationConfidence = 'high' | 'medium' | 'low';

export interface BookChapter {
  id: string;
  number: number;
  title: string;
  wordCount: number;
  estimatedReadMinutes: number;
  estimatedPlayMinutes: number;
  preview: string;
  content: string;
  detectionMethod?: ChapterDetectionMethod;
  contentClass?: SectionContentClass;
  sectionKind?: SectionKind;
  parentPartTitle?: string | null;
  classificationConfidence?: ClassificationConfidence;
  classificationReason?: string;
}

export interface LibraryBook {
  id: string;
  gutenbergId?: number;
  openLibraryKey?: string;
  title: string;
  author: string;
  category: string;
  synopsis: string;
  coverUrl?: string;
  coverBg: string;
  coverAccent: string;
  textColor: string;
  downloadCount?: number;
  source: 'curated-public-domain' | 'project-gutenberg' | 'open-library-catalog' | 'user-pdf';
  hasFullText: boolean;
  pageCount?: number;
  fileName?: string;
  uploadedAt?: string;
  chapterCount?: number;
  isFeatured?: boolean;
  chapters?: BookChapter[];
  supplementarySections?: BookChapter[];
}

export const LIBRARY_CATEGORIES = [
  'All',
  'Philosophy',
  'Strategy',
  'Self-Growth',
  'Psychology',
  'Science',
  'History',
  'Finance',
  'Fiction',
] as const;

export const LOCAL_PUBLIC_BOOKS: LibraryBook[] = [
  {
    id: 'gutenberg-2680',
    gutenbergId: 2680,
    title: 'Meditations',
    author: 'Marcus Aurelius',
    category: 'Philosophy',
    synopsis:
      'Private reflections of the Roman Emperor on self-mastery, resilience, duty, and keeping calm amid chaos. Complete free public-domain edition (Project Gutenberg #2680).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/2680/pg2680.cover.medium.jpg',
    coverBg: '#1D3557',
    coverAccent: '#A8DADC',
    textColor: '#FFFFFF',
    downloadCount: 94200,
    source: 'project-gutenberg',
    hasFullText: true,
    isFeatured: true,
  },
  {
    id: 'gutenberg-132',
    gutenbergId: 132,
    title: 'The Art of War',
    author: 'Sun Tzu',
    category: 'Strategy',
    synopsis:
      'Timeless treatise on strategy, preparation, adaptability, and winning through clarity rather than brute force. Complete free public-domain edition (Project Gutenberg #132).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/132/pg132.cover.medium.jpg',
    coverBg: '#8B1E1E',
    coverAccent: '#F4D03F',
    textColor: '#FFFFFF',
    downloadCount: 81400,
    source: 'project-gutenberg',
    hasFullText: true,
    isFeatured: true,
  },
  {
    id: 'gutenberg-1232',
    gutenbergId: 1232,
    title: 'The Prince',
    author: 'Niccolò Machiavelli',
    category: 'Strategy',
    synopsis:
      'The foundational classic on political power, strategy, leadership, and human nature that inspired modern power & strategy books (Project Gutenberg #1232).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/1232/pg1232.cover.medium.jpg',
    coverBg: '#4A192C',
    coverAccent: '#F4D03F',
    textColor: '#FFFFFF',
    downloadCount: 72800,
    source: 'project-gutenberg',
    hasFullText: true,
    isFeatured: true,
  },
  {
    id: 'gutenberg-4507',
    gutenbergId: 4507,
    title: 'As a Man Thinketh',
    author: 'James Allen',
    category: 'Self-Growth',
    synopsis:
      'Classic guide to how daily thought patterns quietly shape character, habits, circumstances, and serenity. Complete free public-domain edition (Project Gutenberg #4507).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/4507/pg4507.cover.medium.jpg',
    coverBg: '#1E6B4F',
    coverAccent: '#2CE080',
    textColor: '#FFFFFF',
    downloadCount: 53100,
    source: 'project-gutenberg',
    hasFullText: true,
    isFeatured: true,
  },
  {
    id: 'gutenberg-1658',
    gutenbergId: 1658,
    title: 'Phaedo',
    author: 'Plato',
    category: 'Philosophy',
    synopsis:
      'Socrates’ final philosophical dialogue on courage, reason, curiosity, and examining life with clarity. Complete free public-domain edition (Project Gutenberg #1658).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/1658/pg1658.cover.medium.jpg',
    coverBg: '#726E47',
    coverAccent: '#E6E4D5',
    textColor: '#FFFFFF',
    downloadCount: 38900,
    source: 'project-gutenberg',
    hasFullText: true,
  },
  {
    id: 'gutenberg-59844',
    gutenbergId: 59844,
    title: 'The Science of Getting Rich',
    author: 'Wallace D. Wattles',
    category: 'Finance',
    synopsis:
      'Complete public-domain classic on creating value over competing, focused gratitude, and efficient daily action (Project Gutenberg #59844).',
    coverUrl: 'https://www.gutenberg.org/cache/epub/59844/pg59844.cover.medium.jpg',
    coverBg: '#4A235A',
    coverAccent: '#A9DFBF',
    textColor: '#FFFFFF',
    downloadCount: 44700,
    source: 'project-gutenberg',
    hasFullText: true,
  },
  {
    id: 'atomic-habits',
    title: 'Atomic Habits (PoC Demo)',
    author: 'James Clear (Sample Summary)',
    category: 'Self-Growth',
    synopsis:
      'Included PoC demo chapter illustrating the 1% compound effect, the Plateau of Latent Potential, and building repeatable daily systems.',
    coverBg: '#C8A951',
    coverAccent: '#FFFFFF',
    textColor: '#1E1A11',
    downloadCount: 120000,
    source: 'curated-public-domain',
    hasFullText: true,
    chapterCount: 1,
    isFeatured: true,
    chapters: [
      {
        id: 'chapter-1',
        number: 1,
        title: 'The Surprising Power of Atomic Habits',
        wordCount: 194,
        estimatedReadMinutes: 1,
        estimatedPlayMinutes: 1,
        preview:
          'In 2003, British Cycling believed in "the aggregation of marginal gains" — searching for a tiny 1% improvement in everything...',
        content: `In 2003, British Cycling hired Dave Brailsford as performance director. For nearly a century, British riders had achieved almost nothing at the Tour de France. Brailsford believed in "the aggregation of marginal gains" — searching for a tiny 1 percent improvement in everything related to cycling. They redesigned bike seats, rubbed alcohol on tires for better grip, tested massage gels, painted the inside of the team truck white to spot dust, and taught riders how to wash their hands to avoid colds. Five years later, British cyclists dominated the Beijing Olympics and went on to win five Tours de France in six years.

Most people overestimate one defining moment and underestimate making small daily improvements. Improving by 1 percent every day makes you 37 times better after one year, while declining by 1 percent daily drops you nearly to zero. Habits are the compound interest of self-improvement. Often you see no difference on day two or day twenty — like an ice cube sitting in a room warming from 25 to 31 degrees. Nothing melts until 32 degrees, when the stored potential finally breaks through the Plateau of Latent Potential. Forget about setting goals alone; focus on building systems instead.`,
      },
    ],
  },
];
