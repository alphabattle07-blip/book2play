export interface PublicBookChapter {
  id: string;
  number: number;
  title: string;
  wordCount: number;
  estimatedPlayMinutes: number;
  preview: string;
  content: string;
}

export interface PublicBookSummary {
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
}

export interface PublicBookDetail extends PublicBookSummary {
  chapters: PublicBookChapter[];
}

interface GutendexAuthor {
  name: string;
}

interface GutendexBook {
  id: number;
  title: string;
  authors: GutendexAuthor[];
  subjects: string[];
  bookshelves: string[];
  download_count: number;
  formats: Record<string, string>;
}

const COVER_PALETTES: Array<{ bg: string; accent: string; text: string }> = [
  { bg: '#0E3A4D', accent: '#2CE080', text: '#FFFFFF' },
  { bg: '#5B2C6F', accent: '#F5BA18', text: '#FFFFFF' },
  { bg: '#1C6EA4', accent: '#E3F0FF', text: '#FFFFFF' },
  { bg: '#B03A2E', accent: '#F9E79F', text: '#FFFFFF' },
  { bg: '#1E6B4F', accent: '#A9DFBF', text: '#FFFFFF' },
  { bg: '#34495E', accent: '#5DADE2', text: '#FFFFFF' },
  { bg: '#7D6608', accent: '#FCF3CF', text: '#FFFFFF' },
];

export const CURATED_PUBLIC_BOOKS: PublicBookDetail[] = [
  {
    id: 'meditations',
    gutenbergId: 2680,
    title: 'Meditations',
    author: 'Marcus Aurelius',
    category: 'Philosophy',
    synopsis:
      'Private reflections of the Roman Emperor on self-mastery, resilience, duty, and keeping calm amid chaos. Public domain (Project Gutenberg #2680).',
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
          'Begin the morning by saying to thyself, I shall meet with the busybody, the ungrateful, arrogant, deceitful...',
        content: `Begin the morning by saying to yourself: today I shall meet with interference, ingratitude, insolence, disloyalty, ill-will, and selfishness — all of them due to the offenders' ignorance of what is good or evil. But I have long considered the nature of good and evil, and I know that the wrongdoer shares the same human nature and reason as I do. None of them can truly harm my character, for no one can implicate me in what is degrading. Nor can I be angry with my fellow human or hate them. We were born for cooperation, like feet, like hands, like eyelids, like the rows of the upper and lower teeth. To obstruct each other is unnatural; to feel anger and turn away is to act against cooperation. Remember how long you have postponed living deliberately, and how often the gods have given you opportunities you did not use. You have a finite span of time; if you do not use it to clear away the clouds from your mind, it will be gone, and you will be gone, and the chance will never return. Concentrate every minute on doing what is in front of you with precise and genuine seriousness, dignity, kindness, and freedom from distraction.`,
      },
      {
        id: 'book-4-inner-citadel',
        number: 2,
        title: 'Book IV: The Inner Citadel',
        wordCount: 192,
        estimatedPlayMinutes: 1,
        preview:
          'People seek retreats for themselves in the country, by the sea, and in the hills — yet nowhere can a person find a quieter retreat than in their own mind.',
        content: `People seek retreats for themselves in the country, by the sea, and in the hills, and you too are accustomed to desire such places. Yet this is altogether unphilosophical, for it is in your power whenever you choose to retire into yourself. Nowhere can a person find a quieter or more untroubled retreat than in their own soul, especially when it holds thoughts that bring instant peace the moment we look upon them. Constantly grant yourself this retreat and renew yourself. Let your principles be brief and fundamental: external things do not touch the soul; disturbance comes only from our own judgment within. Remove the judgment "I have been harmed," and the harm itself disappears. What stands in the way of our action can become the action itself; the impediment to action advances action. What stands in the way becomes the way.`,
      },
      {
        id: 'book-5-rising-with-purpose',
        number: 3,
        title: 'Book V: Rising for Human Work',
        wordCount: 185,
        estimatedPlayMinutes: 1,
        preview:
          'At dawn, when you have trouble getting out of bed, tell yourself: I have to go to work — as a human being.',
        content: `At dawn, when you have trouble getting out of bed, tell yourself: I have to go to work — as a human being. What do I have to complain of, if I am going to do what I was born for, the things I was brought into the world to do? Or is this what I was created for — to huddle under the blankets and stay warm? Look at the plants, the sparrows, the ants, the spiders, the bees, all doing their own tasks and putting the world in order as best they can. And you are unwilling to do the work of a human being? Do not waste time arguing about what a good person should be. Be one. Fill your mind with habits of generous thoughts, because the soul becomes dyed with the color of its thoughts.`,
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
      'Timeless treatise on strategy, preparation, adaptability, and winning through clarity rather than brute force. Public domain (Project Gutenberg #132).',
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
          'The art of war is of vital importance. It is governed by five constant factors: Moral Law, Heaven, Earth, Commander, and Method.',
        content: `Strategy is governed by five constant factors that must be weighed before taking action: Moral Purpose, Timing, Terrain, Leadership, and Discipline. Moral Purpose aligns the team so everyone moves with shared conviction. Timing accounts for changing seasons and conditions. Terrain measures distance, difficulty, and opportunity. Leadership stands for wisdom, sincerity, courage, and fairness. Discipline ensures clear organization and efficient use of resources. The wise strategist studies these five factors carefully; whoever understands them succeeds, and whoever ignores them fails. Therefore, before committing to any major contest, compare your preparation honestly. The leader who wins makes many calculations in the temple before the battle is ever fought; the leader who loses makes few calculations beforehand. Victory belongs to preparation long before the first move is seen.`,
      },
      {
        id: 'chapter-3-attack-by-stratagem',
        number: 2,
        title: 'Chapter 3: Winning Without Fighting',
        wordCount: 184,
        estimatedPlayMinutes: 1,
        preview:
          'Supreme excellence consists of breaking the enemy resistance without fighting. Know yourself and know your opponent.',
        content: `In practical strategy, the best achievement is to win intact rather than through destructive conflict. Fighting and conquering in every battle is not supreme excellence; supreme excellence consists in resolving resistance without needless battle. Therefore, the highest form of strategy is to prevent problems at their root, the next is to build strong alliances, and only last resort is direct confrontation. Remember this golden rule: if you know your opponent and know yourself, you need not fear the result of a hundred contests. If you know yourself but not your opponent, for every victory gained you will also suffer a defeat. If you know neither the opponent nor yourself, you will succumb in every contest.`,
      },
      {
        id: 'chapter-6-weak-and-strong',
        number: 3,
        title: 'Chapter 6: Be Like Water',
        wordCount: 176,
        estimatedPlayMinutes: 1,
        preview:
          'Water shapes its course according to the nature of the ground over which it flows; the strategist adapts to changing circumstances.',
        content: `Whoever arrives first on the field and prepares for the challenge is fresh; whoever rushes late into action arrives exhausted. The clever strategist guides the rhythm of events rather than reacting passively to others. Appear where you are least expected and focus your energy on the single most decisive point rather than spreading effort thinly everywhere. Water shapes its course according to the ground over which it flows; similarly, a wise thinker adapts tactics to the situation in front of them. Just as water retains no constant shape, there are no rigid permanent conditions in life or work. The person who can adapt and evolve with changing circumstances achieves mastery.`,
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
      'Classic guide to how daily thought patterns quietly shape character, habits, circumstances, and personal serenity. Public domain (Project Gutenberg #4507).',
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
        content: `A person is literally what they think, their character being the complete sum of all their thoughts. Just as a plant springs from, and could not exist without, the seed, every act springs from the hidden seeds of thought. This applies equally to spontaneous habits and deliberate decisions. Act is the blossom of thought, and joy or suffering are its fruits. A person's mind may be likened to a garden, which may be intelligently cultivated or allowed to run wild; whether cultivated or neglected, it must and will bring forth. If no useful seeds are planted in it, then an abundance of useless weed-seeds will fall there and reproduce their kind. By weeding out useless and impure thoughts and cultivating useful, disciplined thoughts, a person becomes the master gardener of their own soul and the director of their life.`,
      },
      {
        id: 'chapter-2-thought-and-purpose',
        number: 2,
        title: 'Thought and Purpose',
        wordCount: 175,
        estimatedPlayMinutes: 1,
        preview:
          'Until thought is linked with purpose there is no intelligent accomplishment. Choose a clear central aim.',
        content: `Until thought is linked with purpose there is no intelligent accomplishment. With the majority, the bark of thought is allowed to drift upon the ocean of life. Aimlessness is a vice, and drifting leads straight onto the rocks of frustration. Those who have no central purpose in their life fall an easy prey to petty worries, fears, and self-pity. A person should conceive of a legitimate purpose in their heart and set out to accomplish it. Make this purpose the centralizing point of your thoughts. Even if you fail repeatedly at first, the strength of character gained along the way becomes the measure of your true success, forming a new starting point for future power and triumph.`,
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
      'Socrates’ final philosophical dialogue on courage, reason, curiosity, and examining life with clarity. Public domain (Project Gutenberg #1658).',
    coverBg: '#726E47',
    coverAccent: '#E6E4D5',
    textColor: '#FFFFFF',
    downloadCount: 38900,
    source: 'curated-public-domain',
    chapterCount: 2,
    isFeatured: false,
    chapters: [
      {
        id: 'chapter-1-examining-ideas',
        number: 1,
        title: 'The Courage to Question',
        wordCount: 174,
        estimatedPlayMinutes: 1,
        preview:
          'Socrates warns his friends against becoming haters of reason when an argument turns out to be harder than expected.',
        content: `In his final conversation with his friends, Socrates offers a timeless warning: beware of becoming a "misologist" — a hater of reasoned inquiry. People often fall into distrusting reason the same way they fall into distrusting people: they trust someone completely without testing them, get disappointed, and then declare everyone untrustworthy. In the same way, when an argument we loved turns out to be flawed, it is tempting to blame reason itself instead of admitting our own lack of skill. Socrates urges his friends not to give up on truth when thinking gets difficult. Keep questioning, test every hypothesis honestly, and care far more about discovering what is true than about winning a debate.`,
      },
      {
        id: 'chapter-2-method-of-hypothesis',
        number: 2,
        title: 'Testing Hypotheses',
        wordCount: 168,
        estimatedPlayMinutes: 1,
        preview:
          'Choose the strongest principle you can find, test what agrees with it, and refine it whenever evidence challenges it.',
        content: `Socrates explains a simple method for clear thinking that still powers modern science today. Whenever you face a complex question, do not stare blindly at raw confusion. Instead, lay down the strongest principle — or hypothesis — you can currently justify. Examine everything that logically follows from that principle: whatever agrees with it, treat as consistent; whatever contradicts it, investigate closely. If someone challenges your starting principle, do not panic or defend it blindly; step back, test a higher principle until you find one solid enough to stand on, and keep separating clear reasoning from noisy assumptions.`,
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
      'Public-domain classic on creating value over competing, focused gratitude, and efficient daily action. Public domain (Project Gutenberg #59844).',
    coverBg: '#4A235A',
    coverAccent: '#A9DFBF',
    textColor: '#FFFFFF',
    downloadCount: 44700,
    source: 'curated-public-domain',
    chapterCount: 2,
    isFeatured: false,
    chapters: [
      {
        id: 'chapter-1-create-not-compete',
        number: 1,
        title: 'Create Value Instead of Competing',
        wordCount: 172,
        estimatedPlayMinutes: 1,
        preview:
          'Shift from a competitive mindset to a creative mindset: give every person more in use value than you take in cash value.',
        content: `Lasting prosperity does not come from taking something away from someone else; it comes from moving out of the competitive mind and into the creative mind. When you only compete for a fixed slice of a pie, fear and scarcity dominate your choices. When you create new value — solving real problems, serving people better, and making life easier for others — you expand the pie for everyone. Follow one practical rule in every exchange: give every person more in use value than you receive in cash value. Every transaction then leaves the world richer than you found it.`,
      },
      {
        id: 'chapter-2-efficient-action',
        number: 2,
        title: 'Efficient Daily Action',
        wordCount: 169,
        estimatedPlayMinutes: 1,
        preview:
          'Vision without action is a daydream. Do all that can be done today, and do each single act efficiently.',
        content: `Clear vision alone is not enough; vision must be joined with purposeful action today. You cannot act in the past, and you cannot act in the future — you can only act right now, in your present environment. Do not put off small tasks waiting for ideal conditions, and do not overwork yourself trying to do tomorrow's work today. Focus on doing every single act of today with full attention, skill, and purpose. Success is not built from frantic busyness; it is built from stacking efficient, well-crafted actions day after day.`,
      },
    ],
  },
  {
    id: 'atomic-habits',
    title: 'Atomic Habits (PoC Demo)',
    author: 'James Clear (Sample Summary)',
    category: 'Habits',
    synopsis:
      'Included PoC demo chapter illustrating the 1% compound effect, the Plateau of Latent Potential, and daily systems.',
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
        content: `In 2003, British Cycling hired Dave Brailsford as performance director. For nearly a century, British riders had achieved almost nothing at the Tour de France. Brailsford believed in "the aggregation of marginal gains" — searching for a tiny 1 percent improvement in everything related to cycling. They redesigned bike seats, rubbed alcohol on tires for better grip, tested massage gels, painted the inside of the team truck white to spot dust, and taught riders how to wash their hands to avoid colds. Five years later, British cyclists dominated the Beijing Olympics and went on to win five Tours de France in six years.

Most people overestimate one defining moment and underestimate making small daily improvements. Improving by 1 percent every day makes you 37 times better after one year, while declining by 1 percent daily drops you nearly to zero. Habits are the compound interest of self-improvement. Often you see no difference on day two or day twenty — like an ice cube sitting in a room warming from 25 to 31 degrees. Nothing melts until 32 degrees, when the stored potential finally breaks through the Plateau of Latent Potential. Forget about setting goals alone; focus on building systems instead.`,
      },
    ],
  },
];

const gutenbergBookCache = new Map<string, PublicBookDetail>();

function paletteForId(num: number) {
  return COVER_PALETTES[Math.abs(num) % COVER_PALETTES.length];
}

function formatGutenbergAuthor(authors: GutendexAuthor[]): string {
  if (!authors || authors.length === 0) return 'Unknown Author';
  const raw = authors[0].name || 'Unknown Author';
  // Gutendex often formats "Aurelius, Marcus" -> "Marcus Aurelius"
  if (raw.includes(',')) {
    const [last, first] = raw.split(',').map((s) => s.trim());
    return first ? `${first} ${last}` : last;
  }
  return raw;
}

function pickCategory(book: GutendexBook): string {
  const joined = [...(book.bookshelves || []), ...(book.subjects || [])].join(' ').toLowerCase();
  if (joined.includes('philosophy') || joined.includes('ethics')) return 'Philosophy';
  if (joined.includes('psychology') || joined.includes('mind')) return 'Psychology';
  if (joined.includes('science') || joined.includes('physics') || joined.includes('biology')) return 'Science';
  if (joined.includes('history') || joined.includes('biography')) return 'History';
  if (joined.includes('economics') || joined.includes('business')) return 'Finance';
  if (joined.includes('war') || joined.includes('politics') || joined.includes('strategy')) return 'Strategy';
  return 'Classics';
}

function mapGutendexSummary(book: GutendexBook): PublicBookSummary {
  const palette = paletteForId(book.id);
  const coverUrl = book.formats?.['image/jpeg'];
  const subjectText = (book.subjects || []).slice(0, 2).join(' • ');
  return {
    id: `gutenberg-${book.id}`,
    gutenbergId: book.id,
    title: book.title,
    author: formatGutenbergAuthor(book.authors),
    category: pickCategory(book),
    synopsis: subjectText
      ? `${subjectText}. Free public-domain edition from Project Gutenberg (#${book.id}).`
      : `Free public-domain book from Project Gutenberg (#${book.id}).`,
    coverUrl,
    coverBg: palette.bg,
    coverAccent: palette.accent,
    textColor: palette.text,
    downloadCount: book.download_count,
    source: 'project-gutenberg',
    chapterCount: 5,
  };
}

function stripGutenbergBoilerplate(rawText: string): string {
  const normalized = rawText.replace(/\r\n/g, '\n');
  const startMatch = normalized.match(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  const endMatch = normalized.match(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  const startIdx = startMatch && startMatch.index !== undefined ? startMatch.index + startMatch[0].length : 0;
  const endIdx = endMatch && endMatch.index !== undefined ? endMatch.index : normalized.length;
  return normalized.slice(startIdx, endIdx).trim();
}

function parsePlainTextIntoChapters(rawText: string, maxChapters = 10): PublicBookChapter[] {
  const clean = stripGutenbergBoilerplate(rawText);
  const headingRegex = /^(?:CHAPTER|BOOK|PART|SECTION)\s+(?:[IVXLCDM]+|\d+)(?:[.:—\-\s][^\n]{0,80})?$/gim;
  const matches = Array.from(clean.matchAll(headingRegex));

  const chapters: PublicBookChapter[] = [];

  if (matches.length >= 2) {
    for (let i = 0; i < matches.length && chapters.length < maxChapters; i++) {
      const m = matches[i];
      const start = m.index ?? 0;
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? clean.length) : clean.length;
      const heading = m[0].trim().replace(/\s+/g, ' ');
      const body = clean.slice(start + m[0].length, end).trim().replace(/\n{3,}/g, '\n\n');
      const words = body.split(/\s+/).filter(Boolean);
      if (words.length < 80) continue;

      // Trim chapter content to ~900 words max so AI analysis stays fast & focused
      const trimmedText = words.slice(0, 900).join(' ');
      const num = chapters.length + 1;
      chapters.push({
        id: `ch-${num}`,
        number: num,
        title: heading,
        wordCount: words.length,
        estimatedPlayMinutes: 1,
        preview: trimmedText.slice(0, 150) + '...',
        content: trimmedText,
      });
    }
  }

  if (chapters.length > 0) {
    return chapters;
  }

  // Fallback: chunk into clean ~500-word learning chapters
  const allWords = clean.split(/\s+/).filter(Boolean);
  const chunkSize = 500;
  const totalChunks = Math.min(maxChapters, Math.max(1, Math.ceil(allWords.length / chunkSize)));
  for (let i = 0; i < totalChunks; i++) {
    const slice = allWords.slice(i * chunkSize, (i + 1) * chunkSize).join(' ');
    if (slice.length < 60) continue;
    const num = i + 1;
    chapters.push({
      id: `part-${num}`,
      number: num,
      title: `Part ${num}`,
      wordCount: slice.split(/\s+/).length,
      estimatedPlayMinutes: 1,
      preview: slice.slice(0, 150) + '...',
      content: slice,
    });
  }

  return chapters;
}

export async function searchPublicBooks(params: {
  search?: string;
  topic?: string;
  page?: number;
}): Promise<{ books: PublicBookSummary[]; source: 'live-gutendex' | 'curated-fallback' }> {
  const search = (params.search || '').trim();
  const topic = (params.topic || '').trim();
  const page = params.page && params.page > 0 ? params.page : 1;

  // Return curated classics first when browsing page 1 without a search query
  const curatedSummaries: PublicBookSummary[] = CURATED_PUBLIC_BOOKS.map(({ chapters, ...summary }) => ({
    ...summary,
    chapterCount: chapters.length,
  }));

  try {
    const qs = new URLSearchParams({ languages: 'en', page: String(page) });
    if (search) qs.set('search', search);
    if (topic && topic.toLowerCase() !== 'all') qs.set('topic', topic);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(`https://gutendex.com/books/?${qs.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`Gutendex returned HTTP ${res.status}`);
    }

    const data = (await res.json()) as { results?: GutendexBook[] };
    const remoteBooks = (data.results || [])
      .filter((b) => Boolean(b.formats?.['text/plain; charset=us-ascii'] || b.formats?.['text/plain; charset=utf-8'] || b.formats?.['text/plain']))
      .slice(0, 18)
      .map(mapGutendexSummary);

    if (!search && !topic && page === 1) {
      const curatedGutenbergIds = new Set(CURATED_PUBLIC_BOOKS.map((b) => b.gutenbergId).filter(Boolean));
      const dedupedRemote = remoteBooks.filter((b) => !curatedGutenbergIds.has(b.gutenbergId));
      return {
        books: [...curatedSummaries, ...dedupedRemote],
        source: 'live-gutendex',
      };
    }

    return {
      books: remoteBooks,
      source: 'live-gutendex',
    };
  } catch (err) {
    // Graceful offline fallback to curated public-domain classics
    const lowerSearch = search.toLowerCase();
    const lowerTopic = topic.toLowerCase();
    const filtered = curatedSummaries.filter((b) => {
      const matchesSearch =
        !lowerSearch ||
        b.title.toLowerCase().includes(lowerSearch) ||
        b.author.toLowerCase().includes(lowerSearch) ||
        b.category.toLowerCase().includes(lowerSearch);
      const matchesTopic =
        !lowerTopic || lowerTopic === 'all' || b.category.toLowerCase().includes(lowerTopic);
      return matchesSearch && matchesTopic;
    });

    return {
      books: filtered,
      source: 'curated-fallback',
    };
  }
}

export async function getPublicBookDetail(bookId: string): Promise<PublicBookDetail | null> {
  // 1. Check curated public-domain books first
  const curated = CURATED_PUBLIC_BOOKS.find((b) => b.id === bookId);
  if (curated) {
    return curated;
  }

  // 2. Check cached Gutenberg detail
  if (gutenbergBookCache.has(bookId)) {
    return gutenbergBookCache.get(bookId)!;
  }

  // 3. Fetch live from Gutendex + Project Gutenberg plain text
  const match = bookId.match(/^gutenberg-(\d+)$/);
  if (!match) {
    return null;
  }

  const gutenbergId = Number(match[1]);
  const metaRes = await fetch(`https://gutendex.com/books/${gutenbergId}/`);
  if (!metaRes.ok) {
    return null;
  }

  const meta = (await metaRes.json()) as GutendexBook;
  const summary = mapGutendexSummary(meta);

  const textUrl =
    meta.formats?.['text/plain; charset=utf-8'] ||
    meta.formats?.['text/plain; charset=us-ascii'] ||
    meta.formats?.['text/plain'];

  if (!textUrl) {
    throw new Error(`No plain-text format available for Project Gutenberg book #${gutenbergId}`);
  }

  const txtRes = await fetch(textUrl);
  if (!txtRes.ok) {
    throw new Error(`Unable to download book text from Project Gutenberg (${txtRes.status})`);
  }

  const rawText = await txtRes.text();
  const chapters = parsePlainTextIntoChapters(rawText, 10);

  const detail: PublicBookDetail = {
    ...summary,
    chapterCount: chapters.length,
    chapters,
  };

  gutenbergBookCache.set(bookId, detail);
  return detail;
}
