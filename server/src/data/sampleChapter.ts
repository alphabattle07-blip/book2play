import { ChapterPlay } from '../schemas/chapterPlaySchema.js';

export const SAMPLE_CHAPTER_INPUT = {
  bookId: 'atomic-habits',
  chapterId: 'chapter-1',
  bookTitle: 'Atomic Habits',
  chapterTitle: 'The Surprising Power of Atomic Habits',
  chapterContent: `In 2003, British Cycling hired Dave Brailsford as performance director. For nearly a century, British riders had achieved almost nothing at the Tour de France. Brailsford believed in "the aggregation of marginal gains" — searching for a tiny 1 percent improvement in everything related to cycling. They redesigned bike seats, rubbed alcohol on tires for better grip, tested massage gels, painted the inside of the team truck white to spot dust, and taught riders how to wash their hands to avoid colds. Five years later, British cyclists dominated the Beijing Olympics and went on to win five Tours de France in six years.

Most people overestimate one defining moment and underestimate making small daily improvements. Improving by 1 percent every day makes you 37 times better after one year, while declining by 1 percent daily drops you nearly to zero. Habits are the compound interest of self-improvement. Often you see no difference on day two or day twenty — like an ice cube sitting in a room warming from 25 to 31 degrees. Nothing melts until 32 degrees, when the stored potential finally breaks through the Plateau of Latent Potential. Forget about setting goals alone; focus on building systems instead.`,
};

export const SAMPLE_CHAPTER_PLAY: ChapterPlay = {
  bookTitle: 'Atomic Habits',
  chapterTitle: 'The Surprising Power of Atomic Habits',
  chapterExplanation:
    'Big transformations rarely come from one dramatic breakthrough; they grow from tiny 1 percent daily improvements compounded over time. Like warming an ice cube from 25 to 32 degrees, early progress stays invisible until you cross the Plateau of Latent Potential. Real success comes from designing reliable daily systems rather than obsessing over goals alone.',
  coreMessage:
    'Small 1% daily habits compound invisibly until they create remarkable, unstoppable breakthroughs.',
  characters: [
    {
      name: 'Maya',
      role: 'Curious learner trying to improve her daily routine',
      visualDescription:
        'Young woman in simple black-and-white sketch style with shoulder-length hair, round glasses, and a notebook in hand',
      personality: 'Eager, occasionally impatient, thoughtful and relatable',
      voiceProfile: 'female_bright',
    },
    {
      name: 'Coach Leo',
      role: 'Calm mentor illustrating how habits compound',
      visualDescription:
        'Expressive mentor with short spiky hair, neat beard outline, rolled-up sleeves, holding a piece of chalk',
      personality: 'Encouraging, witty, practical, and observant',
      voiceProfile: 'male_energetic',
    },
  ],
  scenes: [
    {
      sceneNumber: 1,
      title: 'The 1% Breakthrough',
      durationSeconds: 18,
      backgroundDescription:
        'Clean white canvas with a simple hand-drawn bicycle outline and a small calendar sketch on the right',
      charactersPresent: ['Maya', 'Coach Leo'],
      visualActions: [
        'Maya stares at a giant mountain drawn in black ink and sighs',
        'Coach Leo sketches a simple bicycle and circles small 1% arrows around it',
      ],
      cameraDirection: 'zoom_in',
      narration:
        'For almost a century, British Cycling barely won a race. Then Coach Dave Brailsford tried something radical: improving everything by just one percent.',
      dialogue: [
        {
          character: 'Maya',
          line: 'Wait—just one percent? How can tiny changes win championships?',
          emotion: 'curious',
          pauseAfterSeconds: 0.4,
        },
        {
          character: 'Coach Leo',
          line: 'One percent better every day makes you thirty-seven times stronger in a year!',
          emotion: 'excited',
          pauseAfterSeconds: 0.45,
        },
      ],
      animationInstructions: [
        'Draw bicycle outline progressively in black ink strokes',
        'Pop up hand-drawn "+1%" doodle callouts around the wheels',
      ],
    },
    {
      sceneNumber: 2,
      title: 'Compound Interest of Habits',
      durationSeconds: 18,
      backgroundDescription:
        'Clean white whiteboard with a hand-drawn upward exponential curve chart on the right side',
      charactersPresent: ['Coach Leo', 'Maya'],
      visualActions: [
        'Coach Leo points at an upward-curving graph labeled 1.01 to the 365th power',
        'Maya sketches a downward line showing how tiny bad habits also compound',
      ],
      cameraDirection: 'pan_right',
      narration:
        'Habits work like compound interest. On day one, a tiny good choice and a tiny bad choice look identical. Over months, the gap becomes enormous.',
      dialogue: [
        {
          character: 'Maya',
          line: 'So skipping one workout feels harmless today, until months slip by.',
          emotion: 'thoughtful',
          pauseAfterSeconds: 0.4,
        },
        {
          character: 'Coach Leo',
          line: 'Exactly. Time magnifies whatever habits you feed it.',
          emotion: 'confident',
          pauseAfterSeconds: 0.45,
        },
      ],
      animationInstructions: [
        'Draw clean X and Y axes with rising curve labeled "37x"',
        'Highlight divergence point with a simple hand-drawn star',
      ],
    },
    {
      sceneNumber: 3,
      title: 'The Melting Ice Cube',
      durationSeconds: 19,
      backgroundDescription:
        'Clean white table outline with a sketched ice cube and a simple thermometer rising from 25 to 32 degrees',
      charactersPresent: ['Maya', 'Coach Leo'],
      visualActions: [
        'Maya taps the solid ice cube looking frustrated while thermometer reads 30 degrees',
        'Thermometer ticks to 32 degrees and simple ink water droplets appear as the ice begins to melt',
      ],
      cameraDirection: 'zoom_in',
      narration:
        'Why do people quit too early? Imagine warming an ice cube from twenty-five to thirty-one degrees. Nothing moves—until thirty-two degrees, when all that stored work finally breaks through.',
      dialogue: [
        {
          character: 'Maya',
          line: 'My effort was never wasted—it was just being stored!',
          emotion: 'excited',
          pauseAfterSeconds: 0.4,
        },
        {
          character: 'Coach Leo',
          line: 'That is the Plateau of Latent Potential. Keep warming the room.',
          emotion: 'confident',
          pauseAfterSeconds: 0.45,
        },
      ],
      animationInstructions: [
        'Draw thermometer mercury rising tick by tick',
        'Animate simple puddle rings expanding under the sketched ice cube',
      ],
    },
    {
      sceneNumber: 4,
      title: 'Fall in Love With Systems',
      durationSeconds: 18,
      backgroundDescription:
        'Clean white canvas showing a simple trophy icon crossed out next to a rotating checklist gear sketch',
      charactersPresent: ['Maya', 'Coach Leo'],
      visualActions: [
        'Maya closes her giant goal poster and draws a small daily checklist in her notebook',
        'Both characters give a confident thumbs-up beside the core takeaway banner',
      ],
      cameraDirection: 'zoom_out',
      narration:
        'Winners and losers share the same goals. What separates them is their daily system. Forget chasing one lucky day—build a process you can repeat tomorrow.',
      dialogue: [
        {
          character: 'Maya',
          line: 'No more giant leaps—starting tonight, I am designing my one-percent system.',
          emotion: 'confident',
          pauseAfterSeconds: 0.45,
        },
      ],
      animationInstructions: [
        'Draw simple checklist ticks appearing one by one',
        'Frame closing core message in a clean hand-drawn border',
      ],
    },
  ],
  importantLessons: [
    'Tiny 1% daily improvements compound into a 37x gain over a single year.',
    'Early effort is stored rather than wasted; breakthroughs happen only after crossing the Plateau of Latent Potential.',
    'Goals set direction, but repeatable daily systems are what actually produce lasting results.',
  ],
  practicalActions: [
    'Pick one skill or habit and define a 2-minute daily version you cannot fail to start.',
    'Track your daily habit streaks on a visible wall calendar instead of waiting for dramatic results.',
    'Audit one tiny daily friction (like phone placement) and improve your environment by 1%.',
    'Replace one outcome goal ("lose 10kg") with a daily system ("walk 15 minutes after lunch").',
    'Review your weekly system every Sunday to spot one small process tweak for the coming week.',
  ],
  sevenDayPlan: [
    {
      day: 1,
      title: 'Spot Your 1% Lever',
      task: 'Write down one area of life and identify a tiny 2-minute daily action that improves it by 1%.',
    },
    {
      day: 2,
      title: 'Design the Cue',
      task: 'Attach your 2-minute habit to an existing daily anchor (e.g., right after brushing your teeth).',
    },
    {
      day: 3,
      title: 'Remove One Friction',
      task: 'Prepare your tools the night before so starting tomorrow takes less than 20 seconds.',
    },
    {
      day: 4,
      title: 'Track the Streak',
      task: 'Mark an X on paper or your tracker immediately after finishing your habit to make progress visible.',
    },
    {
      day: 5,
      title: 'Expect the Ice Cube Phase',
      task: 'Notice if results feel slow today and write one reminder that your effort is being stored.',
    },
    {
      day: 6,
      title: 'Never Miss Twice',
      task: 'Create a 60-second emergency fallback version of your habit for busy or low-energy days.',
    },
    {
      day: 7,
      title: 'Upgrade the System',
      task: 'Review your 7-day log, celebrate consistency, and tweak one small detail for Week 2.',
    },
  ],
};
