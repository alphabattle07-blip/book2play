import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { env, WORKER_DIR } from '../config/env.js';
import { ensureAuthSchema, getSql, isDatabaseConfigured } from '../db/neon.js';
import { extractBookChaptersIntelligently } from '../services/chapterExtractionService.js';
import { getPublicBookDetail, PublicBookChapter } from '../services/publicLibraryService.js';

const execFileAsync = promisify(execFile);

function repeatProse(seed: string, count: number): string {
  const sentences = [
    `${seed} shapes the quiet architecture of human judgment across every season of life.`,
    `People rarely notice the subtle turning points until long after habits have hardened into destiny.`,
    `Observation without disciplined reflection produces motion without clarity or lasting purpose.`,
    `When a learner slows down to examine first principles, complex systems become remarkably navigable.`,
  ];
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(sentences[i % sentences.length]);
  }
  return out.join(' ');
}

async function testHtmlStructureAndToc(): Promise<void> {
  const html = `<!DOCTYPE html>
<html><body>
  <section class="pg-boilerplate"><p>Project Gutenberg Header</p></section>
  <h1>THE TEST CLASSIC</h1>
  <h2>CONTENTS</h2>
  <table>
    <tr><td><a href="#ch1">I. The Beginning</a></td></tr>
    <tr><td><a href="#ch2">II. The Turning Point</a></td></tr>
    <tr><td><a href="#ch3">III. Resolution</a></td></tr>
  </table>
  <div class="chapter" id="ch1">
    <h2>CHAPTER I</h2>
    <h3>The Beginning</h3>
    <p><span class="pagenum">[Pg 1]</span>${repeatProse('Chapter one opening', 12)}</p>
    <p>${repeatProse('Chapter one development', 10)}</p>
  </div>
  <div class="chapter" id="ch2">
    <h2>CHAPTER II</h2>
    <h3>The Turning Point</h3>
    <p><span class="pagenum">[Pg 14]</span>${repeatProse('Chapter two opening', 12)}</p>
    <p>${repeatProse('Chapter two development', 10)}</p>
  </div>
  <div class="chapter" id="ch3">
    <h2>CHAPTER III</h2>
    <h3>Resolution</h3>
    <p><span class="pagenum">[Pg 29]</span>${repeatProse('Chapter three opening', 12)}</p>
    <p>${repeatProse('Chapter three closing', 10)}</p>
  </div>
  <section class="pg-boilerplate"><p>End of Project Gutenberg</p></section>
</body></html>`;

  const res = await extractBookChaptersIntelligently({
    bookTitle: 'The Test Classic',
    rawHtml: html,
    allowAiBoundaryDetection: false,
  });

  assert.equal(res.chapters.length, 3, `Expected 3 HTML chapters, got ${res.chapters.length}`);
  assert.equal(res.primaryDetectionMethod, 'html_structure');
  assert.ok(res.chapters[0].title.includes('CHAPTER I') && res.chapters[0].title.includes('The Beginning'));
  assert.ok(!res.chapters[0].content.includes('[Pg 1]'), 'Page numbers should be stripped');
  assert.ok(res.chapters[2].content.includes('Chapter three closing'), 'Original wording must be preserved');
  console.log('  [PASS] Test 1: HTML structural extraction (<div class="chapter"> + merged subtitles + clean text)');
}

async function testStandaloneRomanNumeralsAndDialogueGuard(): Promise<void> {
  const text = `
THE ROMAN NOVEL

I

"I cannot believe it," she whispered. "CHAPTER IV is what he called it!"
${repeatProse('First Roman section', 12)}

"I will return before dusk," Marcus answered quietly.
${repeatProse('Dialogue continuation inside first section', 10)}

II

${repeatProse('Second Roman section', 14)}

III

${repeatProse('Third Roman section', 14)}

IV

${repeatProse('Fourth Roman section', 14)}
`;

  const res = await extractBookChaptersIntelligently({
    bookTitle: 'The Roman Novel',
    rawText: text,
    allowAiBoundaryDetection: false,
  });

  assert.equal(res.chapters.length, 4, `Expected 4 Roman numeral chapters, got ${res.chapters.length}`);
  assert.equal(res.primaryDetectionMethod, 'heading_pattern');
  assert.equal(res.chapters[0].number, 1);
  assert.equal(res.chapters[3].number, 4);
  assert.ok(
    res.chapters[0].content.includes('"I cannot believe it," she whispered.'),
    'Dialogue must remain intact inside Chapter 1 and not create a false chapter',
  );
  console.log('  [PASS] Test 2: Standalone Roman numerals (I..IV) with dialogue false-positive protection');
}

async function testTocAnchoredDescriptiveTitles(): Promise<void> {
  const text = `
AS A THINKER GROWS

CONTENTS

  Thought and Character
  Effect of Thought on Circumstances
  Effect of Thought on Health and the Body
  Visions and Ideals


THOUGHT AND CHARACTER

${repeatProse('Thought and Character', 14)}


EFFECT OF THOUGHT ON CIRCUMSTANCES

${repeatProse('Circumstances', 14)}


EFFECT OF THOUGHT ON HEALTH AND THE BODY

${repeatProse('Health and Body', 14)}


VISIONS AND IDEALS

${repeatProse('Visions and Ideals', 14)}
`;

  const res = await extractBookChaptersIntelligently({
    bookTitle: 'As a Thinker Grows',
    rawText: text,
    allowAiBoundaryDetection: false,
  });

  assert.equal(res.chapters.length, 4, `Expected 4 TOC-anchored descriptive chapters, got ${res.chapters.length}`);
  assert.equal(res.primaryDetectionMethod, 'toc_anchored');
  assert.equal(res.chapters[0].title, 'Thought and Character');
  assert.equal(res.chapters[3].title, 'Visions and Ideals');
  console.log('  [PASS] Test 3: TOC-anchored descriptive chapter titles (no "Chapter" keyword)');
}

async function testTocSpilloverAndOrderPreservation(): Promise<void> {
  const text = `
CONTENTS
Chapter 1: First Steps ..... 5
Chapter 2: Building Momentum ..... 19
Chapter 11: Final Mastery ..... 140

Chapter 1: First Steps

${repeatProse('Real chapter one body', 16)}

Chapter 2: Building Momentum

${repeatProse('Real chapter two body', 16)}

Chapter 3: Deep Practice

${repeatProse('Real chapter three body', 16)}
`;

  const res = await extractBookChaptersIntelligently({
    bookTitle: 'Order Preservation Test',
    rawText: text,
    allowAiBoundaryDetection: false,
  });

  assert.equal(res.chapters.length, 3);
  assert.ok(res.chapters[0].title.startsWith('Chapter 1'), `Expected Chapter 1 first, got "${res.chapters[0].title}"`);
  assert.ok(res.chapters[1].title.startsWith('Chapter 2'));
  assert.ok(res.chapters[2].title.startsWith('Chapter 3'));
  console.log('  [PASS] Test 4: TOC spillover filtered cleanly; chapters always start at Chapter 1 in order');
}

async function testNoArbitraryWordCountSlicing(): Promise<void> {
  // 2,500-word continuous essay with ZERO headings and ZERO dividers
  const paragraphs: string[] = [];
  for (let i = 0; i < 45; i++) {
    paragraphs.push(repeatProse(`Continuous reflection paragraph ${i + 1}`, 4));
  }
  const continuousEssay = paragraphs.join('\n\n');

  const resSingle = await extractBookChaptersIntelligently({
    bookTitle: 'Continuous Philosophical Essay',
    rawText: continuousEssay,
    allowAiBoundaryDetection: false,
  });

  assert.equal(
    resSingle.chapters.length,
    1,
    `Continuous unchaptered work must NOT be arbitrarily chopped by word count (got ${resSingle.chapters.length})`,
  );
  assert.equal(resSingle.primaryDetectionMethod, 'fallback_single_work');
  assert.ok(resSingle.chapters[0].wordCount > 2000);

  // Authorial divider fallback (* * *)
  const dividedText = [
    repeatProse('Movement One', 25),
    '* * *',
    repeatProse('Movement Two', 25),
    '* * *',
    repeatProse('Movement Three', 25),
  ].join('\n\n');

  const resDivided = await extractBookChaptersIntelligently({
    bookTitle: 'Three Movements',
    rawText: dividedText,
    allowAiBoundaryDetection: false,
  });

  assert.equal(resDivided.chapters.length, 3);
  assert.equal(resDivided.primaryDetectionMethod, 'fallback_thematic');

  // Numbered prose paragraphs (like Jowett's Plato commentary: "1. The doctrine... \nthe mind...")
  // must NEVER be mistaken for chapter headings!
  const numberedProse = [
    `1. The doctrine of the immortality of the soul has sunk deep into\nthe mind of humanity across centuries. ${repeatProse('First numbered argument', 10)}`,
    `2. In former ages there was a customary rather than a reasoned belief\nabout the nature of virtue. ${repeatProse('Second numbered argument', 10)}`,
    `3. At the outset of the discussion we may clear away a confusion. We\nmust examine every premise carefully. ${repeatProse('Third numbered argument', 10)}`,
  ].join('\n\n');

  const resNumberedProse = await extractBookChaptersIntelligently({
    bookTitle: 'Philosophical Commentary',
    rawText: numberedProse,
    allowAiBoundaryDetection: false,
  });
  assert.equal(
    resNumberedProse.chapters.length,
    1,
    `Numbered wrapped prose paragraphs must NOT be treated as chapters (got ${resNumberedProse.chapters.length})`,
  );
  console.log('  [PASS] Test 5: Principled fallback + numbered-paragraph guard (zero arbitrary word-count chopping)');
}

async function testEpubExtractorEndToEnd(): Promise<void> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'b2p-epub-test-'));
  const epubPath = path.join(tmpDir, 'sample.epub');
  const outJsonPath = path.join(tmpDir, 'out.json');

  // Create a genuine valid EPUB archive via Python stdlib zipfile
  const pyMakeEpub = `
import zipfile, sys
out = sys.argv[1]
p1 = "${repeatProse('Epub chapter one content', 14)}"
p2 = "${repeatProse('Epub chapter two content', 14)}"
p3 = "${repeatProse('Epub chapter three content', 14)}"
with zipfile.ZipFile(out, 'w') as zf:
    zf.writestr('mimetype', 'application/epub+zip')
    zf.writestr('META-INF/container.xml', '''<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>''')
    zf.writestr('OEBPS/content.opf', '''<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Sample EPUB Book</dc:title>
    <dc:creator>Test Author</dc:creator>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="c3" href="ch3.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/>
  </spine>
</package>''')
    zf.writestr('OEBPS/toc.ncx', '''<?xml version="1.0"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <navMap>
    <navPoint id="np1"><navLabel><text>First Awakening</text></navLabel><content src="ch1.xhtml"/></navPoint>
    <navPoint id="np2"><navLabel><text>The Hidden Path</text></navLabel><content src="ch2.xhtml"/></navPoint>
    <navPoint id="np3"><navLabel><text>Mastery</text></navLabel><content src="ch3.xhtml"/></navPoint>
  </navMap>
</ncx>''')
    zf.writestr('OEBPS/ch1.xhtml', f'<html><body><h2>First Awakening</h2><p>{p1}</p></body></html>')
    zf.writestr('OEBPS/ch2.xhtml', f'<html><body><h2>The Hidden Path</h2><p>{p2}</p></body></html>')
    zf.writestr('OEBPS/ch3.xhtml', f'<html><body><h2>Mastery</h2><p>{p3}</p></body></html>')
`;

  try {
    await execFileAsync(env.pythonBin, ['-c', pyMakeEpub, epubPath]);
    await execFileAsync(env.pythonBin, [
      path.join(WORKER_DIR, 'epub_extractor.py'),
      '--epub',
      epubPath,
      '--out',
      outJsonPath,
    ]);
    const extracted = JSON.parse(await fs.readFile(outJsonPath, 'utf-8'));
    const result = await extractBookChaptersIntelligently({
      bookTitle: extracted.title,
      author: extracted.author,
      rawHtml: extracted.rawHtml,
      rawText: extracted.rawText,
      epubSections: extracted.epubSections,
      allowAiBoundaryDetection: false,
    });

    assert.equal(result.chapters.length, 3);
    assert.equal(result.primaryDetectionMethod, 'epub_toc');
    assert.equal(result.chapters[0].title, 'First Awakening');
    assert.equal(result.chapters[1].title, 'The Hidden Path');
    assert.equal(result.chapters[2].title, 'Mastery');
    console.log('  [PASS] Test 6: EPUB OPF spine + NCX TOC structural extraction end-to-end');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function testLiveProjectGutenbergBooks(): Promise<void> {
  const cases: Array<{
    bookId: string;
    label: string;
    minChapters: number;
    maxChapters: number;
    mustMatchTitles?: RegExp[];
    forbidTitles?: RegExp[];
  }> = [
    {
      bookId: 'gutenberg-4507',
      label: 'As a Man Thinketh (descriptive titles)',
      minChapters: 7,
      maxChapters: 8,
      mustMatchTitles: [/THOUGHT AND CHARACTER/i, /SERENITY/i],
    },
    {
      bookId: 'gutenberg-132',
      label: 'The Art of War (13 Sun Tzu chapters + scholarly intro)',
      minChapters: 13,
      maxChapters: 20,
      mustMatchTitles: [/LAYING PLANS/i, /THE USE OF SPIES/i],
      forbidTitles: [/Project Gutenberg/i, /^Chapter \d+$/i],
    },
    {
      bookId: 'gutenberg-2680',
      label: 'Meditations (12 Books)',
      minChapters: 12,
      maxChapters: 15,
      mustMatchTitles: [/FIRST BOOK/i, /TWELFTH BOOK/i],
      forbidTitles: [/^Chapter \d+$/i, /GLOSSARY/i],
    },
    {
      bookId: 'gutenberg-1232',
      label: 'The Prince (26 chapters + historical intro)',
      minChapters: 26,
      maxChapters: 34,
      mustMatchTitles: [/CHAPTER I\b/i, /CHAPTER XXVI\b/i],
      forbidTitles: [/^Chapter \d+$/i],
    },
    {
      bookId: 'gutenberg-1342',
      label: 'Pride and Prejudice (61 chapters)',
      minChapters: 60,
      maxChapters: 63,
      mustMatchTitles: [/\bI\b/, /\bLXI\b/],
    },
    {
      bookId: 'gutenberg-1658',
      label: 'Phaedo (continuous dialogue — AI boundary detection or principled fallback)',
      minChapters: 2,
      maxChapters: 16,
      forbidTitles: [/Hermogenes has already appeared/i],
    },
  ];

  console.log('\nRunning LIVE Project Gutenberg extraction + Neon persistence tests...');
  for (const tc of cases) {
    const detail = await getPublicBookDetail(tc.bookId);
    assert.ok(detail, `Expected book detail for ${tc.bookId}`);
    assert.ok(
      detail.chapters.length >= tc.minChapters && detail.chapters.length <= tc.maxChapters,
      `${tc.label}: expected ${tc.minChapters}..${tc.maxChapters} chapters, got ${detail.chapters.length} (${detail.chapters.map((c) => c.title).slice(0, 6).join(' | ')})`,
    );

    for (const pat of tc.mustMatchTitles || []) {
      assert.ok(
        detail.chapters.some((c) => pat.test(c.title)),
        `${tc.label}: expected a chapter matching ${pat}, got [${detail.chapters.map((c) => c.title).join(', ')}]`,
      );
    }
    for (const pat of tc.forbidTitles || []) {
      assert.ok(
        !detail.chapters.some((c) => pat.test(c.title)),
        `${tc.label}: unexpected boilerplate/false-positive chapter matching ${pat}`,
      );
    }

    // Validate required stored fields on every chapter
    for (let i = 0; i < detail.chapters.length; i++) {
      const ch: PublicBookChapter = detail.chapters[i];
      assert.ok(ch.id, 'Missing chapter id');
      assert.equal(ch.number, i + 1, 'Chapter numbers must be sequential 1..N');
      assert.ok(ch.title && ch.title.length > 0, 'Missing chapter title');
      assert.ok(ch.content && ch.content.length > 100, `Chapter ${ch.number} content too short`);
      assert.ok(ch.wordCount > 20, `Chapter ${ch.number} wordCount invalid`);
      assert.ok(ch.detectionMethod, `Chapter ${ch.number} missing detectionMethod`);
    }

    const methods = Array.from(new Set(detail.chapters.map((c) => c.detectionMethod))).join(', ');
    const sampleTitles = detail.chapters
      .slice(0, 4)
      .map((c) => `${c.number}. ${c.title} (${c.wordCount}w)`)
      .join(' | ');
    console.log(`  [PASS] ${tc.label}: ${detail.chapters.length} chapters [${methods}]`);
    console.log(`         Sample: ${sampleTitles}`);
  }

  // Verify Neon database persistence of detection_method + independent chapters
  if (isDatabaseConfigured()) {
    await ensureAuthSchema();
    const sql = getSql();
    const rows = (await sql`
      SELECT chapter_id, chapter_order, title, word_count, detection_method
      FROM canonical_chapters
      WHERE canonical_book_id = 'gutenberg-4507'
      ORDER BY chapter_order ASC
    `) as any[];
    assert.ok(rows.length >= 6, `Expected >=6 persisted rows in Neon for gutenberg-4507, got ${rows.length}`);
    assert.ok(rows.every((r) => Boolean(r.detection_method)), 'Every Neon chapter must store detection_method');
    console.log(
      `  [PASS] Neon persistence verified: ${rows.length} independent chapters stored for gutenberg-4507 (method=${rows[0].detection_method})`,
    );
  }
}

async function main() {
  console.log('=== Book2Play Intelligent Chapter Detection & Extraction Test Suite ===\n');
  await testHtmlStructureAndToc();
  await testStandaloneRomanNumeralsAndDialogueGuard();
  await testTocAnchoredDescriptiveTitles();
  await testTocSpilloverAndOrderPreservation();
  await testNoArbitraryWordCountSlicing();
  await testEpubExtractorEndToEnd();

  if (process.argv.includes('--live')) {
    await testLiveProjectGutenbergBooks();
  }

  console.log('\nALL CHAPTER EXTRACTION TESTS PASSED!');
}

main().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
