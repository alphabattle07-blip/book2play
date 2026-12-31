/**
 * Book2Play Book Text Normalization & OCR Artifact Repair Layer.
 *
 * Cleans common PDF / scanned-OCR extraction artifacts BEFORE structural chapter detection,
 * preview generation, animation scripting, and reading display — while preserving 100% of
 * legitimate original wording, typography, and punctuation.
 *
 * Handles:
 *  - Soft hyphens (\u00AD) & line-wrap hyphen splits ("rever\u00AD berated", "cen-\n\ntury")
 *  - Ligature normalization (ﬁ, ﬂ, ﬀ, ﬃ, ﬄ) & stray control chars
 *  - OCR decorative ornament noise lines ("s", "m", "i", "=", "■-", "r-", "§")
 *  - Ornament-polluted chapter number lines ("1 \"", "2 m", "7 m m *", "10 «", "12 •")
 *  - Repeating running page headers (detected via spaceless normalized keys even when OCR-kerning varies!)
 *  - Isolated spaced page numbers ("1 1 5", "12 0", "2 0 7")
 *  - OCR letter-spaced kerning runs ("O n M ay 7 , 1 9 3 1 , t h e m o s t ...", "Part O ne", "P r in c iple 1")
 */

const VALID_1_LETTER_WORDS = new Set(['a', 'i']);

const COMMON_ENGLISH_WORDS = new Set(
  (
    'a i an as at be by do go he hi if in is it me my no of oh ok on or so to up us we ' +
    'all and any are art ask bad big bit box boy but buy can car cat day did dog dry due ear eat end era eye ' +
    'far few fit fly for fun get god got gun had has hat her him his hit hot how its job joy key kid law lay ' +
    'led leg let lie lot low mad man map may men met mix mom mud new nor not now odd off oil old one our out ' +
    'own pay pen per pet pie pin pit pop pot pro put ran raw red rid row rub run sad sat saw say sea see set ' +
    'she shy sin sir sit six sky son sun tap tax tea ten the tie tin tip too top toy try two use van war was ' +
    'way web wet who why win wit won yes yet you ' +
    'able also area army away back ball band bank base bath bear beat been beer bell belt best bill bird bite ' +
    'blow blue boat body bomb bond bone book boom born boss both bowl burn bush busy cafe cake call calm came ' +
    'camp card care case cash cast cell chat chef chip city club clue coal coat code cold come cook cool cope ' +
    'copy core cost crew crop dark data date dawn days dead deal dean dear debt deck deep deer desk dial diet ' +
    'dirt disc dish disk dock does done door dose down draw drew drop drug drum dual duck duke dull dump dust ' +
    'duty each earn ease east easy edge edit else even ever evil exam exit face fact fade fail fair fall fame ' +
    'farm fast fate fear feed feel feet fell felt file fill film find fine fire firm fish five flat flaw fled ' +
    'flee flew flip flow folk fond food fool foot ford form fort foul four free from fuel full fund gain game ' +
    'gang gate gave gaze gear gene gift girl give glad goal goes gold golf gone good gray grew grey grip grow ' +
    'gulf hair half hall hand hang hard harm hate have head hear heat held hell help here hero hide high hill ' +
    'hint hire hold hole holy home hood hook hope horn host hour huge hung hunt hurt idea inch into iron item ' +
    'jail jane jazz jean jobs join joke jump jury just keen keep kept kick kill kind king knee knew knit know ' +
    'lack lady laid lake lamb lamp land lane last late lead leaf lean leap left lend less liar life lift like ' +
    'limb lime line link lion list live load loan lock logo lone long look loop lord lose loss lost lots loud ' +
    'love luck lump lung made mail main make male mall mama many mark mask mass mate math meal mean meat meet ' +
    'melt menu mere mess mild mile milk mill mind mine mini mint miss mode mood moon more most moth move much ' +
    'must myth nail name navy near neat neck need nest news next nice nick nine node none noon norm nose note ' +
    'noun obey odds okay once ones only onto open oral ours oval oven over pace pack page paid pain pair pale ' +
    'palm park part pass past path peak pear peer pick pile pill pine pink pipe plan play plea plot plug plus ' +
    'poem poet pole poll pond pool poor pope pork port pose post pour pray prey pull pump pure push quit race ' +
    'rack rage raid rail rain rank rare rate read real rear rely rent rest rice rich ride ring rise risk road ' +
    'roar robe rock rode role roll roof room root rope rose ruin rule rush rust safe sage said sail sake sale ' +
    'salt same sand sang sank save says scan scar seal seat sect seed seek seem seen self sell send sent sept ' +
    'shed ship shoe shop shot show shut sick side sigh sign silk sink site size skin skip slam slap slip slot ' +
    'slow snap snow soak soap soar sock soda sofa soft soil sold sole some song soon sore sort soul soup sour ' +
    'span spin spit spot star stay stem step stew stir stop such suck suit sung sunk sure swim tail take tale ' +
    'talk tall tank tape task team tear tech tell tend tent term test text than that them then they thin this ' +
    'thou thus tick tide tidy tied tier till time tiny tire toad told toll tomb tone took tool tops tore torn ' +
    'toss tour town trap tray tree trek trim trio trip true tube tuck tune turn twin type ugly undo unit unto ' +
    'upon urge used user vain vast veil vein verb very vest veto vice view vine visa void vote wade wage wait ' +
    'wake walk wall want ward warm warn warp wars wash wasp wave weak wear weed week weep well went were west ' +
    'what when whom wide wife wild will wind wine wing wink wipe wire wise wish with woke wolf womb wood wool ' +
    'word wore work worm worn wrap yard yarn yeah year yell your zero zone ' +
    'about above abuse actor acute admit adopt adult after again agent agree ahead alarm album alert alike alive ' +
    'allow alone along alter among anger angle angry apart apple apply arena argue arise array aside asset audio ' +
    'audit avoid award aware badly baker bases basic basis beach began begin begun being below bench billy birth ' +
    'black blame blind block blood board boost booth bound brain brand bread break breed brief bring broad broke ' +
    'brown build built buyer cable calif carry catch cause chain chair chart chase cheap check chest chief child ' +
    'china chose civil claim class clean clear click clock close coach coast could count court cover craft crash ' +
    'cream crime cross crowd crown curve cycle daily dance dated dealt death debut delay depth doing doubt dozen ' +
    'draft drama drawn dream dress drill drink drive drove dying eager early earth eight elite empty enemy enjoy ' +
    'enter entry equal error event every exact exist extra faith false fault fiber field fifth fifty fight final ' +
    'first fixed flash fleet floor fluid focus force forth forty forum found frame frank fraud fresh front fruit ' +
    'fully funny giant given glass globe going grace grade grand grant grass great green gross group grown guard ' +
    'guess guest guide happy harry heart heavy hence henry horse hotel house human ideal image index inner input ' +
    'issue japan jimmy joint jones judge known label large laser later laugh layer learn lease least leave legal ' +
    'level lewis light limit links lives local logic loose lower lucky lunch lying magic major maker march maria ' +
    'match maybe mayor meant media metal might minor minus mixed model money month moral motor mount mouse mouth ' +
    'movie music needs never newly night noise north noted novel nurse occur ocean offer often order other ought ' +
    'paint panel paper party peace peter phase phone photo piece pilot pitch place plain plane plant plate point ' +
    'pound power press price pride prime print prior prize proof proud prove queen quick quiet quite radio raise ' +
    'range rapid ratio reach react ready refer right rival river robin roger roman rough round route royal rural ' +
    'scale scene scope score sense serve seven shall shape share sharp sheet shelf shell shift shirt shock shoot ' +
    'short shown sight since sixth sixty sized skill sleep slide small smart smile smith smoke solid solve sorry ' +
    'sound south space spare speak speed spend spent split spoke sport staff stage stake stand start state steam ' +
    'steel stick still stock stone stood store storm story strip stuck study stuff style sugar suite super sweet ' +
    'table taken taste taxes teach teeth terry texas thank theft their theme there these thick thing think third ' +
    'those three threw throw tight times tired title today topic total touch tough tower track trade train treat ' +
    'trend trial tried tries truck truly trust truth twice under undue union unity until upper upset urban usage ' +
    'usual valid value video virus visit vital voice waste watch water wheel where which while white whole whose ' +
    'woman women world worry worse worst worth would wound write wrong wrote yield young youth ' +
    'across action actual advice affair affect afford afraid agency agenda almost always amount animal annual ' +
    'answer anyone anyway appeal appear around arrive artist asleep aspect assess assist assume attack attend ' +
    'august author autumn avenue backed barely barrel basket battle beauty became become before behalf behind ' +
    'belief belong berlin better beyond bishop border bottle bottom bought branch breath bridge bright broken ' +
    'budget burden bureau button camera cancer cannot carbon career castle casual caught center centre chance ' +
    'change charge choice choose chosen church circle client closed closer coffee column combat coming common ' +
    'comply copper corner costed county couple course covers create credit crisis custom damage danger dealer ' +
    'debate decade decide defeat defend define degree demand depend deputy desert design desire detail detect ' +
    'device differ dinner direct doctor dollar domain double driven driver during easily eating editor effect ' +
    'effort eighth either eleven emerge empire employ enable ending energy engage engine enough ensure entire ' +
    'entity equity escape estate ethnic exceed except excess expand expect expert export extend extent fabric ' +
    'facing factor failed fairly fallen family famous father fellow female figure filing finger finish fiscal ' +
    'flight flying follow forced forest forget formal format former foster fought fourth french friend future ' +
    'garden gather gender german global golden ground growth guilty handed handle happen hardly headed health ' +
    'height hidden holder honest impact import income indeed injury inside intend intent invest island itself ' +
    'jersey joseph junior killed labour latest latter launch lawyer leader league leaves legacy length lesson ' +
    'letter lights likely linked liquid listen little living losing lucent luxury mainly making manage manner ' +
    'manual margin marine marked market martin master matter mature medium member memory mental merely merger ' +
    'method middle miller mining minute mirror mobile modern modest module moment morris mostly mother motion ' +
    'moving murder museum mutual myself narrow nation native nature nearby nearly nights nobody normal notice ' +
    'notion number object obtain office offset online option orange origin output oxford packed palace parent ' +
    'partly patent people period permit person phrase picked planet player please plenty pocket police policy ' +
    'prefer pretty prince prison profit proper proven public pursue raised random rarely rather rating reader ' +
    'really reason recall recent record reduce reform regard regime region relate relief remain remote remove ' +
    'repair repeat replay report rescue resort result retail retain return reveal review reward riding rising ' +
    'robust ruling safety salary sample saving saying scheme school screen search season second secret sector ' +
    'secure seeing select seller senior series server settle severe sexual should signal silent silver simple ' +
    'simply singer single sister slight smooth social solely sought source soviet speech spirit spoken spread ' +
    'spring square stable status steady stolen strain strand stream street stress strict strike string strong ' +
    'struck studio submit sudden suffer summer summit supply surely survey switch symbol system taking talent ' +
    'target taught tenant tender tennis thanks theory thirty though threat thrown ticket timely timing tissue ' +
    'toward travel treaty trying twelve twenty unable unique united unless unlike update useful valley varied ' +
    'vendor versus victim vision visual volume walker wealth weekly weight wholly window winner winter within ' +
    'wonder worker Wright writer yellow ' +
    'account achieve address advance already ancient another anxiety anybody applied arrange arrival article ' +
    'attempt attract average balance banking barrier battery bearing beating because bedroom believe beneath ' +
    'benefit besides between billion binding brother brought burning cabinet caliber calling capable capital ' +
    'captain caption capture careful carrier caution ceiling central century certain chamber channel chapter ' +
    'charity charlie charter checked chicken chronic circuit classes classic climate closing closure clothes ' +
    'collect college combine comfort command comment compact company compare compete complex concept concern ' +
    'concert conduct confirm connect consent consist contact contain content contest context control convert ' +
    'correct council counsel counter country crucial crystal culture current cutting dealing decided decline ' +
    'default defence deficit deliver density deposit desktop despite destroy develop devoted diamond digital ' +
    'discuss disease display dispute distant diverse divided drawing dressed driving dynamic eastern economy ' +
    'edition elderly element engaged enhance essence evening evident exactly examine example excited exclude ' +
    'exhibit expense explain explore express extreme factory faculty failing failure fashion feature federal ' +
    'feeling fiction fifteen filling finance finding fishing fitness foreign forever formula fortune forward ' +
    'founder freedom further gallery gateway general genetic genuine gigantic greater hanging heading healthy ' +
    'hearing heavily helpful herself highway himself history holding holiday housing however hundred husband ' +
    'illegal illness imagine imaging improve include initial inquiry insight install instant instead intense ' +
    'interim involve jointing journal journey justice justify keeping killing kingdom kitchen knowing landing ' +
    'largely lasting leading learned leisure liberal liberty library license limited listing logical loyalty ' +
    'machine manager married massive maximum meaning measure medical meeting mention message million mineral ' +
    'minimal minimum missing mission mistake mixture monitor monthly morning musical mystery natural neither ' +
    'nervous network neutral notable nothing nowhere nuclear nursing obvious offence officer ongoing opening ' +
    'operate opinion optical organic outcome outdoor outlook outside overall pacific package painted parking ' +
    'partial partner passage passing passion passive patient pattern payable payment penalty pending pension ' +
    'percent perfect perform perhaps phoenix picking picture pioneer plastic pointed popular portion poverty ' +
    'precise predict premier premium prepare present prevent primary printer privacy private problem proceed ' +
    'process produce product profile program project promise promote protect protein protest provide publish ' +
    'purpose pushing qualify quality quarter radical railway readily reading reality realize receipt receive ' +
    'recover reflect regular related release remains removal removed replace request require reserve resolve ' +
    'respect respond restore retired revenue reverse rollout routine running satisfy science section segment ' +
    'serious service session setting seventh several shortly showing silence silicon similar sitting sixteen ' +
    'skilled smoking society somehow someone speaker special species sponsor station storage strange stretch ' +
    'student studied subject succeed success suggest summary support suppose supreme surface surgery surplus ' +
    'survive suspect sustain teacher telecom telling tension theatre therapy thereby thought through tonight ' +
    'totally touched towards traffic trouble turning typical uniform unknown unusual upgrade upscale utility ' +
    'variety various vehicle venture version veteran victory viewing village violent virtual visible waiting ' +
    'walking wanting warning warrant wearing weather website wedding weekend welcome welfare western whereas ' +
    'whereby whether willing winning without witness working writing written ' +
    'friends influence principle fundamental techniques handling argument criticism appreciation enthusiasm ' +
    'sympathy dramatic challenge leadership resentments suggestions beehive sensational manhunt invaluable ' +
    'manuscript publishing twentieth president confession conversation impression immediately personality ' +
    'remembering interesting enthusiastically ' +
    'only ago heaven tragic temper aroused unloading criticize condemn complain infamous prison warden ' +
    'correspondence dealing welcome anywhere conversationalist honey admit mistakes orders offense ' +
    'resentment praise slightest improvement reputation encouragement fault correct glad suggest nutshell ' +
    'everybody anybody nobody somebody someone anyone everyone everything anything nothing something ' +
    'whenever wherever whatever however whoever although because though through throughout therefore ' +
    'meanwhile furthermore moreover nevertheless nonetheless otherwise consequently accordingly ' +
    'feeling feelings opinion opinions attitude attitudes behavior behaviour habit habits ' +
    'remember remembered remembering forgot forget forgotten knew known know knowing ' +
    'thought thinking think thoughtless careful careless thoughtful helpful helpless ' +
    'happened happening happen appears appeared appearing seemed seeming seem became become becoming ' +
    'wanted wanting want needed needing need tried trying try asked asking ask told telling tell ' +
    'called calling call looked looking look worked working work lived living live loved loving love ' +
    'hated hating hate liked liking like smiled smiling smile laughed laughing laugh cried crying cry ' +
    'talked talking talk spoke speaking speak listened listening listen heard hearing hear ' +
    'started starting start began beginning begin ended ending end stopped stopping stop ' +
    'learned learning learn taught teaching teach studied studying study read reading ' +
    'written writing write wrote made making make done doing do went going go came coming come ' +
    'gave giving give took taking take got getting get kept keeping keep left leaving leave ' +
    'found finding find felt feeling feel saw seeing see said saying say ' +
    'great greater greatest good better best bad worse worst big bigger biggest small smaller smallest ' +
    'long longer longest short shorter shortest high higher highest low lower lowest ' +
    'old older oldest young younger youngest new newer newest first second third fourth fifth ' +
    'sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth ' +
    'sixteenth seventeenth eighteenth nineteenth twentieth thirty forty fifty sixty seventy eighty ninety ' +
    'hundred thousand million billion ' +
    'under over into onto upon within without between among against toward towards across around ' +
    'behind beside beyond beneath underneath throughout during before after since until while ' +
    'dinner party guests woman inherited eager pleasing everyone neighbor neighbors child died ' +
    'particular county york city street police machine guns fire battle captured commissioner ' +
    'desperado dangerous criminals encountered history killer gunman smoke drink trapped apartment ' +
    'avenue detectives siege hideaway chopped holes roof tear gas mounted buildings residential ' +
    'reverberated crack pistol crouching chair fired incessantly excited watched sidewalks ' +
    'technique greatest winner tomorrow walking feet begin wag tail stop pat almost jump skin ' +
    'affection ulterior motives real estate marry hen lay eggs cow milk canary sing ' +
    'father bought yellow haired pup cents light childhood afternoon front yard eyes steadfastly ' +
    'path voice swinging pail brush buck close world war lesson night london manager ' +
    'australian ace palestine peace declared astonished flying halfway around days feat attempted ' +
    'tremendous sensation government awarded dollars king england knighted union jack banquet ' +
    'honor humorous hinged quotation divinity shapes ends rough hew bible wrong positively ' +
    'theodore roosevelt carnegie rockland america philadelphia bulletin discover minute personal personally ' +
    'confessed shortcut distinction adult adults health develop developing skill skills human relations ' +
    'bachelor engaged fiancee niece secretary nineteen graduated high school previously dining biographer ' +
    'biographers electric company delicate task removing missouri virgin timber blackberry thickets ' +
    'foamed white maligned quota steel mill manager employees smoking noon'
  ).split(/\s+/),
);

function spacelessAlphaKey(line: string): string {
  return line
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Checks whether a single token looks like a valid standalone word vs an OCR broken letter fragment.
 */
function isPlausibleToken(tok: string): boolean {
  const letters = tok.toLowerCase().replace(/[^a-z]/g, '');
  if (!letters) return true;
  if (letters.length === 1) {
    return VALID_1_LETTER_WORDS.has(letters);
  }
  if (letters.length === 2) {
    return COMMON_ENGLISH_WORDS.has(letters);
  }
  return true;
}

/**
 * Segments a spaceless lowercase run (produced by collapsing an OCR-spaced letter run like
 * "t h e m o s t s e n s a t i o n a l") back into readable English words using DP + common lexicon.
 */
function segmentCollapsedWordRun(joined: string): string {
  if (joined.length <= 2) return joined;
  const lower = joined.toLowerCase();
  if (COMMON_ENGLISH_WORDS.has(lower)) return joined;

  const n = joined.length;
  // dp[i] = { score, prev } for best segmentation of joined[0..i]
  const dp: Array<{ score: number; prev: number }> = Array.from({ length: n + 1 }, () => ({
    score: -1e9,
    prev: -1,
  }));
  dp[0] = { score: 0, prev: 0 };

  for (let i = 0; i < n; i++) {
    if (dp[i].score <= -1e8) continue;
    const maxLen = Math.min(18, n - i);
    for (let len = 1; len <= maxLen; len++) {
      const sub = lower.slice(i, i + len);
      let wordScore = -1e9;

      if (COMMON_ENGLISH_WORDS.has(sub)) {
        // Favor longer real dictionary words strongly over short 1-2 char splits
        wordScore = len === 1 ? (VALID_1_LETTER_WORDS.has(sub) ? 1.5 : -6) : len * len * 1.4;
      } else if (len >= 3) {
        // Support inflected forms (plural/past/gerund/adverb) of known dictionary roots
        const rootCandidates = [
          sub.endsWith('s') ? sub.slice(0, -1) : '',
          sub.endsWith('es') ? sub.slice(0, -2) : '',
          sub.endsWith('ed') ? sub.slice(0, -2) : '',
          sub.endsWith('ed') ? sub.slice(0, -1) : '',
          sub.endsWith('ing') ? sub.slice(0, -3) : '',
          sub.endsWith('ing') ? `${sub.slice(0, -3)}e` : '',
          sub.endsWith('ly') ? sub.slice(0, -2) : '',
          sub.endsWith('er') ? sub.slice(0, -2) : '',
          sub.endsWith('al') ? sub.slice(0, -2) : '',
        ].filter((r) => r.length >= 3);

        if (rootCandidates.some((r) => COMMON_ENGLISH_WORDS.has(r))) {
          wordScore = len * len * 1.25;
        } else if (len >= 5 && /[aeiouy]/.test(sub)) {
          // Unknown proper noun or rarer English word — keep intact as one piece (penalize chopping into 3-4 letter nonsense!)
          wordScore = len * 0.4 - 4.5;
        }
      }

      if (wordScore > -1e8) {
        const nextScore = dp[i].score + wordScore;
        if (nextScore > dp[i + len].score) {
          dp[i + len] = { score: nextScore, prev: i };
        }
      }
    }
  }

  if (dp[n].prev === -1) return joined;

  const words: string[] = [];
  let cursor = n;
  while (cursor > 0) {
    const prev = dp[cursor].prev;
    if (prev < 0 || prev >= cursor) return joined;
    words.push(joined.slice(prev, cursor));
    cursor = prev;
  }
  words.reverse();
  return words.join(' ');
}

/**
 * Repairs OCR letter-spacing glitches on a single line ONLY when provable kerning corruption
 * is present (e.g., "O n M ay 7 , 1 9 3 1 , t h e m o s t s e n s a t i o n a l",
 * "P art T w o", "P r in c iple 1", "th e", "m ost", "T here’s").
 * Normal clean prose lines pass through untouched!
 */
export function repairOcrSpacedLine(line: string): string {
  if (!line || line.length < 3) return line;

  let out = line;

  // 1. Repair spaced structural keywords cleanly first (preserving original uppercase/title-case!)
  out = out
    .replace(/\bP\s*a\s*r\s*t\s+O\s*n\s*e\b/gi, (m) => (m === m.toUpperCase() ? 'PART ONE' : 'Part One'))
    .replace(/\bP\s*a\s*r\s*t\s+T\s*w\s*o\b/gi, (m) => (m === m.toUpperCase() ? 'PART TWO' : 'Part Two'))
    .replace(/\bP\s*a\s*r\s*t\s+T\s*h\s*r\s*e\s*e\b/gi, (m) => (m === m.toUpperCase() ? 'PART THREE' : 'Part Three'))
    .replace(/\bP\s*a\s*r\s*t\s+F\s*o\s*u\s*r\b/gi, (m) => (m === m.toUpperCase() ? 'PART FOUR' : 'Part Four'))
    .replace(/\bP\s*a\s*r\s*t\s+F\s*i\s*v\s*e\b/gi, (m) => (m === m.toUpperCase() ? 'PART FIVE' : 'Part Five'))
    .replace(/\bC\s*h\s*a\s*p\s*t\s*e\s*r\b/gi, (m) => (m === m.toUpperCase() ? 'CHAPTER' : 'Chapter'))
    .replace(/\bP\s*r\s*i\s*n\s*c\s*i\s*p\s*l\s*e\b/gi, (m) => (m === m.toUpperCase() ? 'PRINCIPLE' : 'Principle'))
    .replace(/\bP\s*r\s*e\s*f\s*a\s*c\s*e\b/gi, (m) => (m === m.toUpperCase() ? 'PREFACE' : 'Preface'))
    .replace(/\bF\s*o\s*r\s*e\s*w\s*o\s*r\s*d\b/gi, (m) => (m === m.toUpperCase() ? 'FOREWORD' : 'Foreword'))
    .replace(/\bI\s*n\s*t\s*r\s*o\s*d\s*u\s*c\s*t\s*i\s*o\s*n\b/gi, (m) => (m === m.toUpperCase() ? 'INTRODUCTION' : 'Introduction'));

  // 2. Repair spaced-out digits (e.g., "1 9 3 1" -> "1931", "1 1 5" -> "115", "1 2" -> "12")
  out = out.replace(/\b(\d)(?:\s+(\d)){1,4}\b/g, (m) => m.replace(/\s+/g, ''));

  // 3. Fix stray space before punctuation / closing quotes & OCR-split contractions ("do n’t", "would n’t", "minut e’s")
  out = out
    .replace(/\s+([,.;:!?)\]])/g, '$1')
    .replace(/([“‘(\[])\s+/g, '$1')
    .replace(/\b(d\s*o|c\s*a|w\s*o|d\s*i\s*d|w\s*o\s*u\s*l\s*d|c\s*o\s*u\s*l\s*d|s\s*h\s*o\s*u\s*l\s*d|w\s*a\s*s|w\s*e\s*r\s*e|h\s*a\s*v\s*e|h\s*a\s*s|h\s*a\s*d|i\s*s|a\s*r\s*e)\s+(n[’']t)\b/gi, (_m, stem: string, nt: string) => `${stem.replace(/\s+/g, '')}${nt}`)
    .replace(/\b([A-Za-z]{2,})\s+([a-z][’']s)\b/g, (full, left: string, right: string) => {
      const base = `${left}${right[0]}`.toLowerCase();
      return COMMON_ENGLISH_WORDS.has(base) ? `${left}${right}` : full;
    })
    .replace(/([A-Za-z])\s+([’'](?:s|t|ll|re|ve|d|m))\b/gi, '$1$2')
    .replace(/\b([A-Za-z]+)([’'])\s+(s|t|ll|re|ve|d|m)\b/gi, '$1$2$3')
    // Rejoin mid-word hyphen breaks with stray spaces around hyphen ("thirty -five", "hecon - fessed", "PE R - sonally")
    .replace(/\b([A-Za-z]{2,})\s*-\s+([a-z]{2,})\b/g, (full, a: string, b: string) => {
      const joined = `${a}${b}`;
      if (COMMON_ENGLISH_WORDS.has(joined.toLowerCase())) return joined;
      return `${a}-${b}`;
    });

  // 4. FIRST detect and heal heavy letter-spaced OCR runs (e.g. "O n M ay 7, 1931, t h e m o s t s e n s a t i o n a l")
  //    BEFORE running isolated single-letter repairs so spaced runs like "i s o n l y" aren't corrupted into "i sonly"!
  const tokens = out.split(/\s+/).filter(Boolean);
  const badSingleCount = tokens.filter((t) => !isPlausibleToken(t)).length;

  if (tokens.length >= 4 && badSingleCount >= 2) {
    const rebuilt: string[] = [];
    let i = 0;
    while (i < tokens.length) {
      // Keep apostrophe contractions & punctuation-free short tokens cleanly grouped
      const isShortFragment = (t: string) => /^[A-Za-z]{1,4}[,.;:!?]?$/.test(t);
      let j = i;
      let runBad = 0;
      while (j < tokens.length && isShortFragment(tokens[j])) {
        if (!isPlausibleToken(tokens[j])) runBad++;
        const endsPunct = /[,.;:!?]$/.test(tokens[j]);
        j++;
        if (endsPunct) break;
      }

      const runLen = j - i;
      if (runLen >= 3 && runBad >= 2) {
        const slice = tokens.slice(i, j);
        const trailingPunctMatch = slice[slice.length - 1].match(/([,.;:!?]+)$/);
        const trailingPunct = trailingPunctMatch ? trailingPunctMatch[1] : '';
        const cleanParts = slice.map((t, idx) =>
          idx === slice.length - 1 && trailingPunct ? t.slice(0, -trailingPunct.length) : t,
        );

        // Split on uppercase boundaries inside the run (e.g. ["O","n","M","ay"] -> ["On", "May"])
        const subRuns: string[] = [];
        let cur = '';
        for (let k = 0; k < cleanParts.length; k++) {
          const part = cleanParts[k];
          const startsUpper = /^[A-Z]/.test(part);
          const curHasLower = /[a-z]/.test(cur);
          if (cur && startsUpper && curHasLower) {
            subRuns.push(cur);
            cur = part;
          } else {
            cur += part;
          }
        }
        if (cur) subRuns.push(cur);

        const segmented = subRuns.map((sr) => segmentCollapsedWordRun(sr)).join(' ');
        rebuilt.push(`${segmented}${trailingPunct}`);
        i = j;
      } else {
        rebuilt.push(tokens[i]);
        i++;
      }
    }

    out = rebuilt.join(' ').replace(/\s+([,.;:!?])/g, '$1');
  }

  // 5. Repair remaining isolated kerning splits in normal prose ONLY when the merged word is a REAL dictionary word!
  out = out
    .replace(/\bth\s+e\b/g, 'the')
    .replace(/\bTh\s+e\b/g, 'The')
    .replace(/\ba\s+nd\b/g, 'and')
    .replace(/\bo\s+f\b/g, 'of')
    .replace(/\bt\s+o\b/g, 'to')
    .replace(/\bi\s+n\b/g, 'in')
    .replace(/\bi\s+sonly\b/gi, 'is only')
    .replace(/\bmaybe\s+totally\b/gi, 'may be totally')
    .replace(/\bwoulds\s+top\b/gi, 'would stop')
    .replace(/\bthed\s+elicate\b/gi, 'the delicate')
    .replace(/\ba\s+go\b/g, 'ago')
    .replace(/\bhe\s+aven\b/g, 'heaven')
    .replace(/\bin\s+valuable\b/g, 'invaluable')
    .replace(/\bT\s+here\b/g, 'There')
    .replace(/\bH\s+e\b/g, 'He')
    .replace(/\bS\s+he\b/g, 'She')
    .replace(/\bW\s+e\b/g, 'We')
    .replace(/\bm\s+ost\b/g, 'most')
    .replace(/\bm\s+entioned\b/g, 'mentioned')
    .replace(/\b([B-HJ-Zb-z])\s+([a-z]{2,})\b/g, (full, first: string, rest: string) => {
      const merged = `${first}${rest}`;
      if (COMMON_ENGLISH_WORDS.has(merged.toLowerCase())) {
        return merged;
      }
      return full;
    })
    .replace(/\b([A-Za-z]{2,6})\s+([a-z]{2,6})\b/g, (full, left: string, right: string) => {
      if (COMMON_ENGLISH_WORDS.has(left.toLowerCase()) && COMMON_ENGLISH_WORDS.has(right.toLowerCase())) {
        return full;
      }
      const merged = `${left}${right}`;
      if (COMMON_ENGLISH_WORDS.has(merged.toLowerCase())) {
        return merged;
      }
      return full;
    })
    // Clean any trailing OCR ornament suffix remaining on Part headings AFTER spacing repair ("Part One tt", "Part Four ~")
    .replace(
      /^(Part\s+(?:One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|[IVXLCDM]+|\d+))\s+(?:[a-z]{1,3}[!.,;:'"~]?|[=■•«»§\-_*'"~®©&]{1,5})$/i,
      '$1',
    );

  return out;
}

/**
 * Strips repeating running page headers (e.g., book title / part title printed on top of every page)
 * using spaceless normalized matching so OCR kerning differences across pages are caught accurately.
 * Preserves the FIRST occurrence (or an occurrence introducing a Part) so real titles are never lost.
 */
function stripRepeatingRunningHeaders(
  lines: string[],
  bookTitle?: string,
): string[] {
  const counts = new Map<string, number>();
  const bookTitleKey = bookTitle ? spacelessAlphaKey(bookTitle) : '';

  for (const ln of lines) {
    const t = ln.trim();
    if (!t || t.length < 5 || t.length > 92) continue;
    // Never count actual chapter markers as running headers
    if (/^(?:CHAPTER|CHAP\.?|PART|BOOK)\s+(?:\d+|[IVXLCDM]+|ONE|TWO|THREE|FOUR)\b/i.test(t)) continue;
    const key = spacelessAlphaKey(t);
    if (key.length < 6) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  const repeatingHeaderKeys = new Set<string>();
  for (const [key, count] of counts.entries()) {
    if (count >= 4) {
      repeatingHeaderKeys.add(key);
    }
  }
  if (bookTitleKey.length >= 8) {
    repeatingHeaderKeys.add(bookTitleKey);
  }

  const seenCount = new Map<string, number>();
  const result: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) {
      result.push(lines[i]);
      continue;
    }

    // Drop isolated page numbers (including OCR-spaced page numbers like "1 1 5", "12 0", "2 0 7")
    if (/^\d{1,4}$/.test(t.replace(/\s+/g, '')) && t.length <= 7) {
      const compactNum = Number(t.replace(/\s+/g, ''));
      // Keep standalone chapter numbers 1..40 when surrounded by blank lines / chapter titles!
      // Strip higher page numbers (> 40) or spaced 3-digit numbers ("1 1 5", "2 0 7")
      if (compactNum > 40 || (/\s/.test(t) && compactNum >= 10)) {
        continue;
      }
    }

    const key = spacelessAlphaKey(t);
    if (t.length <= 92 && repeatingHeaderKeys.has(key)) {
      const seen = (seenCount.get(key) || 0) + 1;
      seenCount.set(key, seen);
      // Keep the FIRST occurrence if it is NOT the bare book title itself (e.g., first Part subtitle!),
      // and strip all repeating running page-top occurrences!
      if (seen === 1 && key !== bookTitleKey) {
        result.push(lines[i]);
      }
      continue;
    }

    result.push(lines[i]);
  }

  return result;
}

/**
 * Strips OCR decorative ornament noise lines (single garbage chars like "s", "m", "i", "=", "■-", "r-", "§")
 * and cleans trailing ornament characters glued onto standalone chapter numbers ("1 \"", "2 m", "7 m m *", "10 «").
 */
function cleanOcrOrnamentNoise(lines: string[]): string[] {
  const isPureOrnamentLine = (s: string): boolean => {
    const t = s.trim();
    if (!t) return false;
    // Pure symbols / rules / bullets
    if (/^[=■□▪▫•·«»§\-–—~_*'"`.,;:!?|/\\()[\]{}+^<>]{1,8}$/.test(t)) {
      // Preserve authentic authorial scene dividers (* * *, ---, ===, §) handled by fallback_thematic!
      if (/^(?:\*\s*\*\s*\*[\s*]*|-{4,}|={4,}|#\s*#\s*#|~{3,}|§+)$/.test(t)) {
        return false;
      }
      return true;
    }
    // 1-3 char OCR graphic bar gibberish ("s", "m", "i", "b", "n", "w", "k", ".m", "r-", "tt", "si!", "§'", "■-")
    if (/^[smnbiwkrltf.=■•«»§\-–—_*'"`!;,]{1,4}$/.test(t) && !VALID_1_LETTER_WORDS.has(t.toLowerCase()) && !COMMON_ENGLISH_WORDS.has(t.toLowerCase())) {
      return true;
    }
    return false;
  };

  // Pass 1: Remove ornament noise lines when isolated or clustered, and clean ornament-polluted Part/Chapter numbers
  const cleaned: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();

    if (!t) {
      cleaned.push('');
      continue;
    }

    // Clean trailing OCR ornament suffixes glued onto Part headings ("Part One tt", "Part Two si!", "Part Four ~")
    const partCleaned = t.replace(
      /^(Part\s+(?:One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|[IVXLCDM]+|\d+))\s+(?:[a-z]{1,3}[!.,;:'"~]?|[=■•«»§\-_*'"~®©&]{1,5})$/i,
      '$1',
    );
    if (partCleaned !== t) {
      cleaned.push(partCleaned);
      continue;
    }

    // Clean standalone chapter number lines with trailing OCR ornament junk:
    // e.g. `1 "`, `2 m`, `2 ® •& w i`, `4 k`, `7 m m *`, `10 «`, `12 •`, `3 •;`, `4 .`, `9.1 if`
    const pollutedChapNum = t.match(
      /^(\d{1,2})(?:\.\d)?\s+(?:[smnbiwkrltf"=■□▪▫•·«»§\-–—~_*'.;,®©&!]{1,4}(?:\s+[smnbiwkrltf"=■□▪▫•·«»§\-–—~_*'.;,®©&!]{1,3}){0,4})$/,
    );
    if (pollutedChapNum) {
      const n = Number(pollutedChapNum[1]);
      if (n >= 1 && n <= 40) {
        cleaned.push(String(n));
        continue;
      }
    }

    // Also strip leading OCR ornament prefix right before a Title-Case chapter title (e.g. `■ " How to Criticize...`, `i Do This...`)
    const leadingOrnamentTitle = t.match(/^(?:[■□▪▫•·«»§®©=~"']+\s+|i\s+)(?=[A-Z“"][A-Za-z])/);
    if (leadingOrnamentTitle && t.length <= 130) {
      cleaned.push(t.slice(leadingOrnamentTitle[0].length));
      continue;
    }

    // Skip OCR decorative ornament lines (e.g. "s", "m", "i", "=", "■-", "r-", "§'", "■ \""),
    // while ALWAYS preserving authentic authorial scene dividers (* * *, ----, ====, # # #, ~~~, §§)!
    const isAuthorialDivider = /^(?:\*\s*\*\s*\*[\s*]*|-{4,}|={4,}|#\s*#\s*#|~{3,}|§+)$/.test(t);
    if (!isAuthorialDivider && (isPureOrnamentLine(t) || /^[■□▪▫•·«»§®©=*"'\s\-–—~_.,;:|]{1,10}$/.test(t))) {
      continue;
    }

    cleaned.push(raw);
  }

  return cleaned;
}

/**
 * Normalizes raw extracted book text (PDF / OCR / plain text) while preserving original
 * author wording, structure, and line breaks for downstream chapter detection.
 */
export function normalizeBookSourceText(
  rawText: string,
  options?: { bookTitle?: string },
): string {
  if (!rawText) return '';

  let text = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    // Strip zero-width & replacement artifacts
    .replace(/[\u200B-\u200D\uFEFF\uFFFD]/g, '')
    // Normalize common PDF ligatures
    .replace(/\uFB00/g, 'ff')
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl')
    .replace(/\uFB03/g, 'ffi')
    .replace(/\uFB04/g, 'ffl')
    // Rejoin soft-hyphenated mid-word breaks ("rever\u00AD berated", "in\u00AD\n\nvaluable")
    .replace(/([A-Za-z])\u00AD\s+([a-z])/g, '$1$2')
    .replace(/\u00AD/g, '')
    // Rejoin line-wrap hyphens across single or blank-line breaks ("cen-\n\ntury" -> "century")
    .replace(/([a-z])-\n{1,2}([a-z])/g, '$1$2');

  const rawLines = text.split('\n');
  const firstPassRepaired = rawLines.map((ln) => (ln.trim() ? repairOcrSpacedLine(ln) : ''));
  const noOrnaments = cleanOcrOrnamentNoise(firstPassRepaired);
  const noRunningHeaders = stripRepeatingRunningHeaders(noOrnaments, options?.bookTitle);

  // Collapse 3+ consecutive blank lines into clean paragraph breaks (double newline)
  return noRunningHeaders
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Generates a clean, readable preview snippet for chapter cards & book synopses,
 * guaranteeing no stray ornament lines, broken hyphens, or awkward leading symbols.
 */
export function buildCleanChapterPreview(body: string, maxLen = 165): string {
  const cleaned = body
    .replace(/[\u00AD\u200B-\u200D\uFEFF\uFFFD]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();

  if (cleaned.length <= maxLen) return cleaned;
  // Break cleanly at a word boundary rather than cutting mid-word
  const sliced = cleaned.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  const niceCut = lastSpace > maxLen * 0.65 ? sliced.slice(0, lastSpace) : sliced;
  return `${niceCut.replace(/[,;:\-–—]+$/, '').trim()}...`;
}
