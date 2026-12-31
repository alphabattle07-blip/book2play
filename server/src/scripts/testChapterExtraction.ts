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

async function testHtmlStructureAndFlatPartDividers(): Promise<void> {
  const html = `<!DOCTYPE html>
<html><body>
  <section class="pg-boilerplate"><p>Project Gutenberg Header</p></section>
  <h1>THE TEST CLASSIC</h1>
  <h2>CONTENTS</h2>
  <table>
    <tr><td><a href="#pref">Preface</a></td></tr>
    <tr><td><a href="#p1">PART ONE: Foundations</a></td></tr>
    <tr><td><a href="#ch1">CHAPTER I: The Beginning</a></td></tr>
    <tr><td><a href="#ch2">CHAPTER II: The Turning Point</a></td></tr>
    <tr><td><a href="#p2">PART TWO: Mastery</a></td></tr>
    <tr><td><a href="#ch3">CHAPTER III: Resolution</a></td></tr>
  </table>
  <div class="chapter" id="pref">
    <h2>Preface</h2>
    <p>${repeatProse('Author preface background', 12)}</p>
  </div>
  <div class="chapter" id="p1">
    <h2>PART ONE: Foundations</h2>
    <p>In which the core foundations are established.</p>
  </div>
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
  <div class="chapter" id="p2">
    <h2>PART TWO: Mastery</h2>
    <p>In which mastery is forged.</p>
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

  assert.equal(res.chapters.length, 3, `Expected 3 main chapters (excluding Preface & Part dividers), got ${res.chapters.length}`);
  assert.equal(res.supplementarySections.length, 1, 'Preface must be preserved in supplementarySections');
  assert.equal(res.supplementarySections[0].sectionKind, 'preface');
  assert.equal(res.primaryDetectionMethod, 'html_structure');
  assert.ok(res.chapters[0].title.includes('CHAPTER I') && res.chapters[0].title.includes('The Beginning'));
  assert.equal(res.chapters[0].parentPartTitle, 'PART ONE: Foundations');
  assert.equal(res.chapters[2].parentPartTitle, 'PART TWO: Mastery');
  assert.ok(!res.chapters[0].content.includes('[Pg 1]'), 'Page numbers should be stripped');
  assert.ok(res.chapters[2].content.includes('Chapter three closing'), 'Original wording must be preserved');
  console.log('  [PASS] Test 1: HTML structure + flat Part dividers + Preface separation');
}

async function testHowToWinFriendsMultiPartAndFrontMatter(): Promise<void> {
  // Models the exact real-world structure of How to Win Friends and Influence People:
  // Copyright + Preface to 1981 Edition + How This Book Was Written + Nine Suggestions +
  // PART ONE (3 chapters numbered 1..3) + PART TWO (3 chapters restarting at 1..3)!
  const text = `
HOW TO WIN FRIENDS AND INFLUENCE PEOPLE

Copyright

Copyright © 1936, 1981 by Dale Carnegie. All rights reserved.
No part of this publication may be reproduced in any form.
Published by Simon & Schuster / Pocket Books. ISBN 978-0-671-02703-2.
Library of Congress Cataloging-in-Publication Data. Printed in the United States.

Preface to 1981 Edition

${repeatProse('Dorothy Carnegie preface to the revised 1981 edition', 14)}

How This Book Was Written—and Why

${repeatProse('Dale Carnegie explains how and why this book was written over decades', 16)}

Nine Suggestions to Get the Most Out of This Book

${repeatProse('Practical reading instructions to study and apply each principle daily', 16)}

PART ONE: Fundamental Techniques in Handling People

1. "If You Want to Gather Honey, Don't Kick Over the Beehive"

${repeatProse('Criticism is futile because it puts a person on the defensive', 18)}

2. The Big Secret of Dealing with People

${repeatProse('The deepest urge in human nature is the desire to feel important and appreciated', 18)}

3. "He Who Can Do This Has the Whole World with Him"

${repeatProse('Arouse in the other person an eager want by seeing things from their point of view', 18)}

PART TWO: Six Ways to Make People Like You

1. Do This and You'll Be Welcome Anywhere

${repeatProse('Become genuinely interested in other people instead of trying to get them interested in you', 18)}

2. A Simple Way to Make a Good First Impression

${repeatProse('Actions speak louder than words and a sincere smile says I like you', 18)}

3. If You Don't Do This, You Are Headed for Trouble

${repeatProse('Remember that a person name is to that person the sweetest sound in any language', 18)}
`;

  const res = await extractBookChaptersIntelligently({
    bookTitle: 'How to Win Friends and Influence People',
    author: 'Dale Carnegie',
    rawText: text,
    allowAiBoundaryDetection: false,
  });

  // Main chapters MUST be the 6 real chapters inside Part One (3) & Part Two (3)!
  assert.equal(
    res.chapters.length,
    6,
    `Expected 6 expanded main chapters (3 in Part One + 3 in Part Two), got ${res.chapters.length}: [${res.chapters.map((c) => c.title).join(' | ')}]`,
  );
  assert.ok(res.chapters[0].title.includes('Gather Honey'), `Ch 1 should be Gather Honey, got "${res.chapters[0].title}"`);
  assert.ok(res.chapters[0].parentPartTitle?.includes('PART ONE'), 'Ch 1 must record PART ONE parentPartTitle');
  assert.ok(res.chapters[3].title.includes('Welcome Anywhere'), `Ch 4 should be Part Two's first chapter, got "${res.chapters[3].title}"`);
  assert.ok(res.chapters[3].parentPartTitle?.includes('PART TWO'), 'Ch 4 must record PART TWO parentPartTitle');
  assert.ok(
    res.chapters.every((c) => !/^(?:PART ONE|PART TWO|Preface|How This Book|Nine Suggestions)/i.test(c.title)),
    'Main chapters must NEVER include Preface, preliminary guides, or Part headers!',
  );

  // Supplementary sections MUST preserve Preface, How This Book Was Written, and Nine Suggestions!
  assert.equal(
    res.supplementarySections.length,
    3,
    `Expected 3 preserved supplementary sections, got ${res.supplementarySections.length}: [${res.supplementarySections.map((s) => s.title).join(' | ')}]`,
  );
  assert.equal(res.supplementarySections[0].sectionKind, 'preface');
  assert.equal(res.supplementarySections[1].sectionKind, 'authors_note');
  assert.equal(res.supplementarySections[2].sectionKind, 'preliminary_guide');
  assert.ok(res.supplementarySections[0].content.includes('Dorothy Carnegie'), 'Original supplementary wording preserved');

  console.log('  [PASS] Test 2: Multi-part book (How to Win Friends model) — Parts recursively expanded, Preface/Author Note/Nine Suggestions preserved in supplementary, Copyright excluded');
}

async function testHierarchicalPdfOutlineWithSubparts(): Promise<void> {
  const pages = [
    // p0: Copyright
    'Copyright © 2024 Example Press. All rights reserved. ISBN 978-1-234-56789-0. Printed in the United States. Library of Congress Cataloging-in-Publication Data.',
    // p1: Foreword
    `Foreword by Dr. Jane Smith\n\n${repeatProse('Foreword praising this work', 14)}`,
    // p2: Part One cover page
    'PART ONE: Strategic Thinking',
    // p3: Subpart A cover page
    'Subpart A: Mental Models',
    // p4: Chapter 1
    `Chapter 1: First Principles\n\n${repeatProse('First principles reasoning breaks problems down', 18)}`,
    // p5: Chapter 2
    `Chapter 2: Inversion\n\n${repeatProse('Inversion solves hard problems backward', 18)}`,
    // p6: Part Two cover page
    'PART TWO: Execution Systems',
    // p7: Chapter 3
    `Chapter 3: Daily Loops\n\n${repeatProse('Daily feedback loops compound skill', 18)}`,
    // p8: Chapter 4
    `Chapter 4: Measuring Progress\n\n${repeatProse('Leading indicators guide long-term outcomes', 18)}`,
    // p9: Appendix
    `Appendix: Worksheets\n\n${repeatProse('Additional reflection prompts and worksheets', 14)}`,
  ];

  const outline = [
    { title: 'Copyright', pageIndex: 0, depth: 0 },
    { title: 'Foreword', pageIndex: 1, depth: 0 },
    { title: 'PART ONE: Strategic Thinking', pageIndex: 2, depth: 0 },
    { title: 'Subpart A: Mental Models', pageIndex: 3, depth: 1 },
    { title: 'Chapter 1: First Principles', pageIndex: 4, depth: 2 },
    { title: 'Chapter 2: Inversion', pageIndex: 5, depth: 2 },
    { title: 'PART TWO: Execution Systems', pageIndex: 6, depth: 0 },
    { title: 'Chapter 3: Daily Loops', pageIndex: 7, depth: 1 },
    { title: 'Chapter 4: Measuring Progress', pageIndex: 8, depth: 1 },
    { title: 'Appendix: Worksheets', pageIndex: 9, depth: 0 },
  ];

  const res = await extractBookChaptersIntelligently({
    bookTitle: 'Systems of Clarity',
    pdfPages: pages,
    pdfOutline: outline,
    allowAiBoundaryDetection: false,
  });

  assert.equal(res.chapters.length, 4, `Expected 4 main chapters from nested PDF outline, got ${res.chapters.length}`);
  assert.equal(res.primaryDetectionMethod, 'pdf_outline');
  assert.equal(res.chapters[0].title, 'Chapter 1: First Principles');
  assert.ok(
    res.chapters[0].parentPartTitle?.includes('PART ONE') && res.chapters[0].parentPartTitle?.includes('Subpart A'),
    `Expected full Part › Subpart hierarchy on Ch 1, got "${res.chapters[0].parentPartTitle}"`,
  );
  assert.equal(res.chapters[2].parentPartTitle, 'PART TWO: Execution Systems');

  assert.equal(res.supplementarySections.length, 2, 'Foreword and Appendix must be preserved in supplementarySections');
  assert.equal(res.supplementarySections[0].sectionKind, 'foreword');
  assert.equal(res.supplementarySections[1].sectionKind, 'appendix');
  assert.ok(
    res.excludedPublicationSections.some((e) => e.sectionKind === 'copyright'),
    'Copyright page must be excluded as non_essential_publication',
  );
  console.log('  [PASS] Test 3: Hierarchical PDF outline (Parts -> Subparts -> Chapters) + Foreword/Appendix/Copyright classification');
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
  assert.ok(
    res.chapters[0].content.includes('"I cannot believe it," she whispered.'),
    'Dialogue must remain intact inside Chapter 1 and not create a false chapter',
  );
  console.log('  [PASS] Test 4: Standalone Roman numerals (I..IV) with dialogue false-positive protection');
}

async function testDescriptiveTitlesWithFrontMatterAndAmbiguousFallback(): Promise<void> {
  const text = `
AS A THINKER GROWS

CONTENTS

  Foreword by the Editor
  Thought and Character
  Effect of Thought on Circumstances
  Effect of Thought on Health and the Body
  Visions and Ideals
  Afterword


FOREWORD BY THE EDITOR

${repeatProse('Editor foreword explaining the historical context', 14)}


THOUGHT AND CHARACTER

${repeatProse('Thought and Character', 14)}


EFFECT OF THOUGHT ON CIRCUMSTANCES

${repeatProse('Circumstances', 14)}


EFFECT OF THOUGHT ON HEALTH AND THE BODY

${repeatProse('Health and Body', 14)}


VISIONS AND IDEALS

${repeatProse('Visions and Ideals', 14)}


AFTERWORD

${repeatProse('Brief closing reflection from the editor', 12)}
`;

  const res = await extractBookChaptersIntelligently({
    bookTitle: 'As a Thinker Grows',
    rawText: text,
    allowAiBoundaryDetection: false,
  });

  assert.equal(res.chapters.length, 4, `Expected 4 main descriptive chapters, got ${res.chapters.length}`);
  assert.equal(res.primaryDetectionMethod, 'toc_anchored');
  assert.equal(res.chapters[0].title, 'Thought and Character');
  assert.equal(res.chapters[3].title, 'Visions and Ideals');
  assert.equal(res.supplementarySections.length, 2, 'Foreword & Afterword must be preserved in supplementarySections');
  assert.equal(res.supplementarySections[0].sectionKind, 'foreword');
  assert.equal(res.supplementarySections[1].sectionKind, 'afterword');

  // Verify conservative human-readable fallback when an ambiguous title cannot be confidently classified
  const ambiguousText = `
THE UNUSUAL BOOK

CONTENTS

  A Note About Our Journey
  Building Better Systems
  Sustaining Long-Term Growth


A NOTE ABOUT OUR JOURNEY

${repeatProse('Substantive narrative with an ambiguous front title', 16)}


BUILDING BETTER SYSTEMS

${repeatProse('Core systems chapter content', 16)}


SUSTAINING LONG-TERM GROWTH

${repeatProse('Core growth chapter content', 16)}
`;

  const resAmb = await extractBookChaptersIntelligently({
    bookTitle: 'The Unusual Book',
    rawText: ambiguousText,
    allowAiBoundaryDetection: false,
  });
  assert.equal(resAmb.chapters.length, 3, 'Ambiguous front section must NOT be discarded when AI cannot confirm');
  assert.equal(resAmb.chapters[0].classificationConfidence, 'low');
  assert.ok(
    resAmb.chapters[0].classificationReason.toLowerCase().includes('fallback'),
    `Expected human-readable fallback reason, got "${resAmb.chapters[0].classificationReason}"`,
  );
  console.log('  [PASS] Test 5: Descriptive chapter titles + Foreword/Afterword separation + low-confidence fallback');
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
  assert.ok(res.chapters[0].title.startsWith('Chapter 1'));
  assert.ok(res.chapters[1].title.startsWith('Chapter 2'));
  assert.ok(res.chapters[2].title.startsWith('Chapter 3'));
  console.log('  [PASS] Test 6: TOC spillover filtered cleanly; chapters always start at Chapter 1 in order');
}

async function testNoArbitraryWordCountSlicingAndNonDeletionGuard(): Promise<void> {
  // 2,500-word continuous essay with ZERO headings
  const paragraphs: string[] = [];
  for (let i = 0; i < 45; i++) {
    paragraphs.push(repeatProse(`Continuous reflection paragraph ${i + 1}`, 4));
  }
  const resSingle = await extractBookChaptersIntelligently({
    bookTitle: 'Continuous Philosophical Essay',
    rawText: paragraphs.join('\n\n'),
    allowAiBoundaryDetection: false,
  });
  assert.equal(resSingle.chapters.length, 1);
  assert.equal(resSingle.primaryDetectionMethod, 'fallback_single_work');
  assert.ok(resSingle.chapters[0].wordCount > 2000);

  // Authorial * * * dividers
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

  // Numbered wrapped prose paragraphs (Jowett Plato commentary style) must NOT split as chapters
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
  assert.equal(resNumberedProse.chapters.length, 1);

  // Non-deletion guard: a short book consisting solely of an "Introduction" must NEVER end up with 0 main chapters!
  const introOnlyBook = await extractBookChaptersIntelligently({
    bookTitle: 'Introduction to Practical Logic',
    epubSections: [
      {
        title: 'Introduction',
        content: repeatProse('Substantive standalone introduction treatise', 20),
        detectionMethod: 'epub_toc',
      },
      {
        title: 'Preface',
        content: repeatProse('Brief author preface', 12),
        detectionMethod: 'epub_toc',
      },
    ],
    allowAiBoundaryDetection: false,
  });
  assert.ok(
    introOnlyBook.chapters.length >= 1,
    'Safety guard must never leave 0 main chapters when only supplementary-named sections exist',
  );

  console.log('  [PASS] Test 7: Principled fallback + numbered-paragraph guard + zero-main-chapters non-deletion guard');
}

async function testEpubExtractorEndToEnd(): Promise<void> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'b2p-epub-test-'));
  const epubPath = path.join(tmpDir, 'sample.epub');
  const outJsonPath = path.join(tmpDir, 'out.json');

  const pyMakeEpub = `
import zipfile, sys
out = sys.argv[1]
p0 = "${repeatProse('Author preface explaining motivation', 14)}"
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
    <item id="c0" href="preface.xhtml" media-type="application/xhtml+xml"/>
    <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="c3" href="ch3.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="c0"/><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/>
  </spine>
</package>''')
    zf.writestr('OEBPS/toc.ncx', '''<?xml version="1.0"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <navMap>
    <navPoint id="np0"><navLabel><text>Preface</text></navLabel><content src="preface.xhtml"/></navPoint>
    <navPoint id="np1"><navLabel><text>First Awakening</text></navLabel><content src="ch1.xhtml"/></navPoint>
    <navPoint id="np2"><navLabel><text>The Hidden Path</text></navLabel><content src="ch2.xhtml"/></navPoint>
    <navPoint id="np3"><navLabel><text>Mastery</text></navLabel><content src="ch3.xhtml"/></navPoint>
  </navMap>
</ncx>''')
    zf.writestr('OEBPS/preface.xhtml', f'<html><body><h2>Preface</h2><p>{p0}</p></body></html>')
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
    assert.equal(result.supplementarySections.length, 1);
    assert.equal(result.supplementarySections[0].title, 'Preface');
    assert.equal(result.primaryDetectionMethod, 'epub_toc');
    assert.equal(result.chapters[0].title, 'First Awakening');
    console.log('  [PASS] Test 8: EPUB OPF spine + NCX TOC structural extraction + Preface separation');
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
    minSupplementary?: number;
    firstChapterMustMatch?: RegExp;
    mustMatchTitles?: RegExp[];
    forbidMainTitles?: RegExp[];
  }> = [
    {
      bookId: 'gutenberg-4507',
      label: 'As a Man Thinketh (7 descriptive main chapters)',
      minChapters: 7,
      maxChapters: 7,
      firstChapterMustMatch: /THOUGHT AND CHARACTER/i,
      mustMatchTitles: [/SERENITY/i],
    },
    {
      bookId: 'gutenberg-132',
      label: 'The Art of War (13 main chapters; Giles Preface/Intro in supplementary)',
      minChapters: 13,
      maxChapters: 13,
      minSupplementary: 4,
      firstChapterMustMatch: /LAYING PLANS/i,
      mustMatchTitles: [/THE USE OF SPIES/i],
      forbidMainTitles: [/Preface/i, /INTRODUCTION/i, /Project Gutenberg/i],
    },
    {
      bookId: 'gutenberg-2680',
      label: 'Meditations (12 Books main; Intro & Appendix in supplementary)',
      minChapters: 12,
      maxChapters: 12,
      minSupplementary: 2,
      firstChapterMustMatch: /FIRST BOOK/i,
      mustMatchTitles: [/TWELFTH BOOK/i],
      forbidMainTitles: [/INTRODUCTION/i, /APPENDIX/i, /GLOSSARY/i],
    },
    {
      bookId: 'gutenberg-1232',
      label: 'The Prince (26 main chapters; Historical intro & Castruccio in supplementary)',
      minChapters: 26,
      maxChapters: 26,
      minSupplementary: 5,
      firstChapterMustMatch: /CHAPTER I\b/i,
      mustMatchTitles: [/CHAPTER XXVI\b/i],
      forbidMainTitles: [/INTRODUCTION/i, /YOUTH/i, /CASTRUCCIO/i],
    },
    {
      bookId: 'gutenberg-1342',
      label: 'Pride and Prejudice (61 main chapters; Preface in supplementary)',
      minChapters: 61,
      maxChapters: 61,
      minSupplementary: 1,
      firstChapterMustMatch: /\bI\b/,
      mustMatchTitles: [/\bLXI\b/],
      forbidMainTitles: [/PREFACE/i],
    },
    {
      bookId: 'gutenberg-1658',
      label: 'Phaedo (continuous dialogue without traditional chapters)',
      minChapters: 1,
      maxChapters: 16,
      forbidMainTitles: [/Hermogenes has already appeared/i],
    },
  ];

  console.log('\nRunning LIVE Project Gutenberg classification + Neon persistence tests...');
  for (const tc of cases) {
    const detail = await getPublicBookDetail(tc.bookId);
    assert.ok(detail, `Expected book detail for ${tc.bookId}`);
    assert.ok(
      detail.chapters.length >= tc.minChapters && detail.chapters.length <= tc.maxChapters,
      `${tc.label}: expected ${tc.minChapters}..${tc.maxChapters} main chapters, got ${detail.chapters.length} (${detail.chapters.map((c) => c.title).slice(0, 6).join(' | ')})`,
    );

    const suppCount = detail.supplementarySections?.length || 0;
    if (tc.minSupplementary !== undefined) {
      assert.ok(
        suppCount >= tc.minSupplementary,
        `${tc.label}: expected >=${tc.minSupplementary} preserved supplementary sections, got ${suppCount}`,
      );
    }

    if (tc.firstChapterMustMatch) {
      assert.ok(
        tc.firstChapterMustMatch.test(detail.chapters[0].title),
        `${tc.label}: expected Ch 1 to match ${tc.firstChapterMustMatch}, got "${detail.chapters[0].title}"`,
      );
    }

    for (const pat of tc.mustMatchTitles || []) {
      assert.ok(
        detail.chapters.some((c) => pat.test(c.title)),
        `${tc.label}: expected a main chapter matching ${pat}`,
      );
    }
    for (const pat of tc.forbidMainTitles || []) {
      assert.ok(
        !detail.chapters.some((c) => pat.test(c.title)),
        `${tc.label}: unexpected front-matter/boilerplate title matching ${pat} in main chapters`,
      );
    }

    for (let i = 0; i < detail.chapters.length; i++) {
      const ch: PublicBookChapter = detail.chapters[i];
      assert.ok(ch.id, 'Missing chapter id');
      assert.equal(ch.number, i + 1, 'Chapter numbers must be sequential 1..N');
      assert.ok(ch.title && ch.title.length > 0, 'Missing chapter title');
      assert.ok(ch.content && ch.content.length > 100, `Chapter ${ch.number} content too short`);
      assert.ok(ch.wordCount > 20, `Chapter ${ch.number} wordCount invalid`);
      assert.ok(ch.detectionMethod, `Chapter ${ch.number} missing detectionMethod`);
      assert.equal(ch.contentClass, 'main_chapter');
    }

    const methods = Array.from(new Set(detail.chapters.map((c) => c.detectionMethod))).join(', ');
    console.log(
      `  [PASS] ${tc.label}: ${detail.chapters.length} main ch + ${suppCount} supplementary [${methods}]`,
    );
    console.log(
      `         Ch 1: "${detail.chapters[0].title}" (${detail.chapters[0].wordCount}w) | Last: "${detail.chapters[detail.chapters.length - 1].title}"`,
    );
  }

  // Verify Neon persistence of BOTH main_chapter AND supplementary rows + classification metadata
  if (isDatabaseConfigured()) {
    await ensureAuthSchema();
    const sql = getSql();
    const rows = (await sql`
      SELECT chapter_id, chapter_order, title, content_class, section_kind, detection_method, classification_confidence
      FROM canonical_chapters
      WHERE canonical_book_id = 'gutenberg-132'
      ORDER BY content_class ASC, chapter_order ASC
    `) as any[];
    const mainRows = rows.filter((r) => r.content_class === 'main_chapter');
    const suppRows = rows.filter((r) => r.content_class === 'supplementary');
    assert.equal(mainRows.length, 13, `Expected 13 main_chapter rows in Neon for Art of War, got ${mainRows.length}`);
    assert.ok(suppRows.length >= 4, `Expected >=4 supplementary rows preserved in Neon for Art of War, got ${suppRows.length}`);
    console.log(
      `  [PASS] Neon persistence verified for gutenberg-132: ${mainRows.length} main_chapter + ${suppRows.length} supplementary rows stored with section_kind & confidence`,
    );
  }
}

async function testOcrCorruptedMultiPartBookNormalization(): Promise<void> {
  const ocrText = `
Preface to 1981 Edition

How to Win Friends and Influence People was first published in 1937. ${repeatProse('Preface background on edition history', 12)}

How This Book Was Written—and Why

During the first thirty-five years of the twentieth cen-

tury, the publishing houses of America printed thousands of books. ${repeatProse('Author origin story', 12)}

Nine Suggestions to Get the Most Out of This Book

${repeatProse('Practical reading instructions to study each principle daily', 12)}

Part O ne tt

m
§'
m

Fundamental Techniques in Handling People

1 "

s
m
i

“If You Want to Gather Honey, Don’t Kick Over the Beehive” O n M ay 7 , 1 9 3 1 , t h e m o s t s e n s a t i o n a l m a n h u n t N e w Y o r k C i t y had ever known rever\u00AD berated across the city. ${repeatProse('First chapter honey beehive', 16)}

How t o W i n F r i e n d s a nd I n f l u e n c e P e o p l e

P r in c iple 1
Don’t criticize, condemn or complain.

2 ® •& w

i
The Big Secret of Dealing with People There is only one way under high heaven to get anybody to do anything. ${repeatProse('Second chapter appreciation secret', 16)}

How t o W i n F r i e n d s a n d I n f l u e n c e P e o p l e

P r in c iple 2
Give honest and sincere appreciation.

3 m

“He Who Can Do This Has the Whole World with Him” ${repeatProse('Third chapter eager want', 16)}

How t o W i n F r i e n d s a n d I n f l u e n c e P e o p l e

P art T w o si!

m
.m

Six Ways to Make People Like You

1 m

i
Do This and You’ll Be Welcome Anywhere W h y r e a d t h is b o o k t o f i n d o u t h o w t o w in f r ie n d s ? ${repeatProse('Part two chapter one genuine interest', 16)}

How t o W i n F r i e n d s a n d I n f l u e n c e P e o p l e

2 m

A Simple Way to Make a Good First Impression ${repeatProse('Part two chapter two smile impression', 16)}

How t o W i n F r i e n d s a n d I n f l u e n c e P e o p l e

3 m

If You Don’t Do This, You Are Headed for Trouble ${repeatProse('Part two chapter three remember names', 16)}

How t o W i n F r i e n d s a n d I n f l u e n c e P e o p l e

1
Winn, Gerald H., 140 Winter, William, 46 Wolf, Mary Catherine, 183 Woodcock, Dean, 199 Adams, John, 12 Baker, James, 88
`;

  const res = await extractBookChaptersIntelligently({
    bookTitle: 'How to Win Friends and Influence People',
    author: 'Dale Carnegie',
    rawText: ocrText,
    allowAiBoundaryDetection: false,
  });

  assert.equal(
    res.chapters.length,
    6,
    `Expected 6 clean chapters (3 in Part One + 3 in Part Two), got ${res.chapters.length}: [${res.chapters.map((c) => c.title).join(' | ')}]`,
  );
  assert.equal(res.supplementarySections.length, 3, 'Preface, How This Book Was Written, and Nine Suggestions must be preserved');
  assert.ok(res.chapters[0].title.includes('Gather Honey'), `Expected Gather Honey title, got "${res.chapters[0].title}"`);
  assert.ok(res.chapters[0].parentPartTitle?.includes('Part One'), 'Ch 1 must map to Part One');
  assert.ok(res.chapters[0].content.includes('On May 7, 1931'), `OCR kerning should be repaired, got: "${res.chapters[0].preview}"`);
  assert.ok(res.chapters[0].content.includes('reverberated'), 'Soft-hyphen word break must be rejoined');
  assert.ok(!res.chapters[0].content.includes('How t o W i n'), 'Repeating OCR running headers must be stripped');
  assert.ok(res.chapters[1].title.includes('Big Secret'), `Expected Big Secret title, got "${res.chapters[1].title}"`);
  assert.ok(res.chapters[3].title.includes('Welcome Anywhere'), `Expected Welcome Anywhere title, got "${res.chapters[3].title}"`);
  assert.ok(res.chapters[3].parentPartTitle?.includes('Part Two'), 'Ch 4 must map to Part Two');
  assert.ok(res.chapters[3].content.includes('Why read this book to find out how to win friends?'), `OCR kerning should be repaired, got: "${res.chapters[3].preview}"`);
  assert.ok(
    res.chapters.every((c) => !/^Principle \d/i.test(c.title)),
    'End-of-chapter Principle summary callouts must NEVER become chapters',
  );
  console.log('  [PASS] Test 9: OCR-corrupted multi-part PDF normalization (spaced kerning, soft hyphens, ornaments, running headers, Part->Chapter hierarchy, Index exclusion)');
}

async function main() {
  console.log('=== Book2Play Intelligent Extraction & Content Classification Test Suite ===\n');
  await testHtmlStructureAndFlatPartDividers();
  await testHowToWinFriendsMultiPartAndFrontMatter();
  await testHierarchicalPdfOutlineWithSubparts();
  await testStandaloneRomanNumeralsAndDialogueGuard();
  await testDescriptiveTitlesWithFrontMatterAndAmbiguousFallback();
  await testTocSpilloverAndOrderPreservation();
  await testNoArbitraryWordCountSlicingAndNonDeletionGuard();
  await testEpubExtractorEndToEnd();
  await testOcrCorruptedMultiPartBookNormalization();

  if (process.argv.includes('--live')) {
    await testLiveProjectGutenbergBooks();
  }

  console.log('\nALL EXTRACTION & CLASSIFICATION TESTS PASSED!');
}

main().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
