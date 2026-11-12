#!/usr/bin/env node
'use strict';

/**
 * audit-emoji-presentation.tests.js — self-test for the U+FE0F gate.
 * =================================================================
 *
 * The gate exists because a bare U+1F5D1 drew a boxed hex code instead of a bin.
 * That makes two things worth pinning: the classifier must actually FAIL on a
 * bare pictograph (otherwise it is decoration), and it must not fail on the
 * shapes it deliberately ignores — comments, regex matchers, and the
 * symbol-block glyphs that legitimately render as text. The last assertion is
 * the real tree: this file's own repo must pass its own gate.
 *
 * Run:    node scripts/audit-emoji-presentation.tests.js
 */

const path = require('path');
const { pathToFileURL } = require('url');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  equal(actual, expected, msg) {
    this.assert(actual === expected, `${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const BIN = '\u{1F5D1}';
const BIN_SELECTED = '\u{1F5D1}\uFE0F';
const EYE = '\u{1F441}';
const EYE_SELECTED = '\u{1F441}\uFE0F';
const WARN = '\u26A0';
const WARN_SELECTED = '\u26A0\uFE0F';

/** Enough sources to satisfy the gate-blind floor, all copies of one fixture. */
const filler = (n) => Array.from({ length: n }, (_, i) => `// filler ${i}\n`);

/** Synthetic fixtures are small on purpose: drop the blind-harvest floors. */
const SMALL = { minFiles: 1, minSelectedCodepoints: 1, minInlineIconSvgs: 0, minIconScaffolds: 0 };

(async () => {
  const audit = await import(pathToFileURL(path.join(__dirname, 'audit-emoji-presentation.mjs')).href);
  const {
    emojiPresentationProblems, scanSource, stripComments, decodeEscapes,
    stripRegexLiterals, collectSources, auditEmojiPresentation, APP_ROOTS,
    chromeIconProblems, isTextDefaultPictograph, isMigratedIcon,
    TEXT_DEFAULT_PICTOGRAPHS, MIGRATED_TO_SVG, findOrphanSelectors,
    findForcedTextPresentation, TEXT_PRESENTATION_ALLOWED,
  } = audit;
  const tester = new SimpleTester();

  // ── the classifier fails on a bare pictograph ────────────────────────────
  await tester.group('a bare pictograph is a finding when the codebase selects it', (t) => {
    const sources = [
      { file: 'a.mjs', text: `var label = '${BIN_SELECTED} Delete';` },
      { file: 'b.mjs', text: `var label = '${BIN} Delete';` },
      ...filler(230).map((text, i) => ({ file: `f${i}.mjs`, text: `var x = '${EYE_SELECTED}';` })),
    ];
    const { findings } = emojiPresentationProblems(sources, SMALL);
    t.equal(findings.length, 1, 'exactly one finding');
    t.assert(/b\.mjs:1/.test(findings[0].message), 'the bare file/line is reported');
    t.assert(/U\+1F5D1/.test(findings[0].message), 'the codepoint is named');
  });

  // ── selected occurrences pass ───────────────────────────────────────────
  await tester.group('the selected form is clean', (t) => {
    const sources = [
      { file: 'a.mjs', text: `var a = '${BIN_SELECTED}'; var b = '${EYE_SELECTED}';` },
      ...filler(230).map((text, i) => ({ file: `f${i}.mjs`, text: `var x = '${EYE_SELECTED}';` })),
    ];
    const { findings } = emojiPresentationProblems(sources, SMALL);
    t.equal(findings.length, 0, 'no findings');
  });

  // ── comments are prose, not shipped copy ────────────────────────────────
  await tester.group('comments do not count', (t) => {
    const sources = [
      { file: 'a.mjs', text: `var x = '${BIN_SELECTED}';\n// the bare ${BIN} once drew a box\n/* ${BIN} also here */\nvar y = 1; // ${BIN} trailing` },
      { file: 'b.html', text: `<!-- ${BIN} --><div>${BIN}</div>` },
    ];
    const { findings } = emojiPresentationProblems(sources, SMALL);
    // Findings are attributed by their own site prefix — the message also cites
    // where the codepoint IS selected, so a plain `a.mjs` search would match the
    // cross-reference rather than a finding in that file.
    t.equal(findings.filter((f) => f.message.startsWith('a.mjs:')).length, 0, 'JS comments are ignored');
    // The real markup breaks BOTH rules: it is a bare pictograph (rule 1) and it
    // is an icon position holding a font glyph (rule 3). The comment above it
    // breaks neither.
    t.equal(findings.filter((f) => f.message.startsWith('b.html:')).length, 2, 'an HTML comment is ignored, but real markup is not');
    t.assert(/^b\.html:1/.test(findings[0].message), 'the HTML finding is the markup, on line 1');
    t.assert(findings.some((f) => f.kind === 'chrome-icon-emoji'), '...and the icon-position rule sees it too');
  });

  // ── a regex matcher is not a render site ────────────────────────────────
  await tester.group('pictographs inside regex literals are out of scope', (t) => {
    const sources = [
      { file: 'a.mjs', text: `if (/${BIN}/.test(icon)) return 'x';\nvar y = '${BIN}';` },
      { file: 'z.mjs', text: `var s = '${BIN_SELECTED}';` },
    ];
    const { findings } = emojiPresentationProblems(sources, SMALL);
    t.equal(findings.length, 1, 'only the literal is reported');
    t.assert(/a\.mjs:2/.test(findings[0].message), 'the regex on line 1 is excluded');
  });

  // ── escape forms are decoded ────────────────────────────────────────────
  await tester.group('\\uXXXX and \\u{...} escapes are decoded', (t) => {
    t.equal(scanSource(`var x = '\\uD83D\\uDDD1';`)[0].selected, false, 'surrogate-pair escape is seen as bare');
    t.equal(scanSource(`var x = '\\uD83D\\uDDD1\\uFE0F';`)[0].selected, true, '...and as selected with U+FE0F');
    t.equal(scanSource(`var x = '\\u{1F5D1}';`)[0].selected, false, 'braced escape is seen as bare');
    t.equal(scanSource(`var x = '\\u{1F5D1}\\uFE0F';`)[0].selected, true, '...and as selected with U+FE0F');
    t.equal(decodeEscapes('\\u{1F5D1}').codePointAt(0), 0x1F5D1, 'decodeEscapes produces the codepoint');
    t.equal(stripComments("a // b\nc", false).split('\n').length, 2, 'comment stripping preserves line count');
    t.equal(scanSource(`if (/${BIN}/.test(icon)) {}`).length, 0, 'a pictograph inside a regex yields no hits');
    t.equal(scanSource(`if (/x\\/y/.test('${BIN}')) {}`).length, 1, 'a regex with an escaped slash still ends before the literal');
  });

  // ── symbol blocks warn, never fail ─────────────────────────────────────
  await tester.group('symbol-block glyphs are warnings, not findings', (t) => {
    const sources = [
      { file: 'a.mjs', text: `var x = '${WARN_SELECTED}' + '${EYE_SELECTED}';` },
      { file: 'b.mjs', text: `var y = '${WARN}';` },
    ];
    const { findings, warnings } = emojiPresentationProblems(sources, SMALL);
    t.equal(findings.length, 0, 'a bare ⚠ is not a finding (every platform ships the text glyph)');
    t.equal(warnings.length, 1, '...but it is reported');
    t.assert(/b\.mjs:1/.test(warnings[0]), 'the warning names the file/line');
  });

  // ── icon positions are SVG, not a glyph ───────────────────────────────
  await tester.group('an icon position of a migrated family is a finding', (t) => {
    const SVG = '<svg class="ul-ico-svg" viewBox="0 0 24 24"></svg>';
    const emoji = [
      { file: 'a.mjs', text: `var h = '<span aria-hidden="true">${BIN_SELECTED}</span>';` },
      { file: 'b.mjs', text: `var h = '<div>${SVG}</div>';` }, // already SVG
      { file: 'c.mjs', text: `var label = '${BIN_SELECTED} Clear route';` }, // copy, not chrome
      { file: 'd.mjs', text: `<!-- <span>${BIN_SELECTED}</span> -->\nvar x = 1;` }, // prose
    ];
    const { findings } = emojiPresentationProblems(emoji, SMALL);
    t.equal(findings.filter((f) => f.kind === 'chrome-icon-emoji').length, 1, 'only the glyph icon position fails');
    t.assert(/^a\.mjs:1/.test(findings[0].message), 'the finding names the file/line');
    t.assert(/icon position/.test(findings[0].message), 'and explains it is an icon position');
    const { findings: escaped } = emojiPresentationProblems(
      [{ file: 'e.mjs', text: "var h = '<span>\\u{1F321}\\uFE0F</span>';" }], SMALL,
    );
    t.equal(escaped.filter((f) => f.kind === 'chrome-icon-emoji').length, 1,
      'the escape spelling (\\u{1F321} + \\uFE0F) is an icon position too');
    t.assert(/U\+1F321/.test(escaped[0].message), 'the escaped codepoint is named in the finding');
  });

  await tester.group('leftover text-default chrome warns instead of blocking', (t) => {
    const SHIELD = '\u{1F6E1}\uFE0F';
    const { findings, warnings } = emojiPresentationProblems(
      [{ file: 'a.mjs', text: `var h = '<span aria-hidden="true">${SHIELD}</span>';` }], SMALL,
    );
    t.equal(findings.filter((f) => f.kind === 'chrome-icon-emoji').length, 0, 'a non-migrated family does not block');
    t.equal(warnings.filter((w) => /Not migrated yet/.test(w)).length, 1, '...but it is reported with its file/line');
    t.assert(isTextDefaultPictograph(0x1F6E1), 'the shield is a text-default pictograph');
    t.equal(isMigratedIcon(0x1F6E1), false, 'and is not in the migrated set');
    t.assert(TEXT_DEFAULT_PICTOGRAPHS.some(([lo, hi]) => 0x1F5D1 >= lo && 0x1F5D1 <= hi), 'the bin is in the family list');
    t.assert(MIGRATED_TO_SVG.some(([lo, hi]) => 0x1F441 >= lo && 0x1F441 <= hi), 'the eye is in the migrated set');
    t.assert(MIGRATED_TO_SVG.every(([lo, hi]) => TEXT_DEFAULT_PICTOGRAPHS
      .some(([lo2, hi2]) => lo >= lo2 && hi <= hi2)), 'every migrated range is a text-default range');
  });

  // ── the gate proves it is reading the tree ─────────────────────────────
  await tester.group('a blind harvest fails loudly', (t) => {
    const { findings: svgBlind } = chromeIconProblems(
      [{ file: 'a.mjs', text: 'var x = 1;' }], { minInlineIconSvgs: 5, minIconScaffolds: 0 },
    );
    t.assert(svgBlind.some((f) => f.kind === 'gate-blind'), 'a tree with no inline-SVG chrome fails');
    const { findings: scaffoldBlind } = chromeIconProblems(
      [{ file: 'a.mjs', text: 'var x = 1;' }], { minInlineIconSvgs: 0, minIconScaffolds: 5 },
    );
    t.assert(scaffoldBlind.some((f) => f.kind === 'gate-blind'), 'a tree with no UL_ICONS references fails');
    const { inlineIconCount, scaffoldCount, findings: clean } = chromeIconProblems(
      [{ file: 'a.mjs', text: 'var x = UL_ICONS.svgTrash; var y = "ul-ico-svg";' }],
      { minInlineIconSvgs: 1, minIconScaffolds: 0 },
    );
    t.equal(inlineIconCount, 1, 'inline SVG literals are counted');
    t.equal(scaffoldCount, 0, 'a bare `UL_ICONS.svgTrash` (no `|| {}` guard) is not counted as a scaffold');
    t.equal(clean.length, 0, 'and small floors of 1 pass');
  });

  await tester.group('the floor is measured on the real tree', (t) => {
    const { inlineIconCount, iconScaffoldCount, findings } = auditEmojiPresentation();
    t.assert(inlineIconCount >= 15, `inline-SVG chrome icons present (${inlineIconCount})`);
    t.assert(iconScaffoldCount >= 40, `UL_ICONS icon references present (${iconScaffoldCount})`);
    t.assert(!findings.some((f) => f.kind === 'gate-blind'), '...so the blindness floor passes');
  });

  await tester.group('the real repo ships no glyph in a migrated icon position', (t) => {
    const one = [{ file: 'a.mjs', text: `var x = '${BIN_SELECTED}';` }];
    t.assert(emojiPresentationProblems(one, { minFiles: 5, minSelectedCodepoints: 1 })
      .findings.some((f) => f.kind === 'gate-blind'), 'too few files is a finding');
    t.assert(emojiPresentationProblems(one, { minFiles: 1, minSelectedCodepoints: 10 })
      .findings.some((f) => f.kind === 'gate-blind'), 'an under-populated selector set is a finding');
    t.equal(emojiPresentationProblems(one, SMALL).findings.length, 0,
      'the same fixture passes once the floors are lifted');
  });

  // ── rule 4: an ORPHAN selector (2026-10-02) ────────────────────────────
  // The defect it exists for: `rm-step-icon-weather` rendered
  // `${svgCloudSun || ''}` followed by a leftover U+FE0F, and because the slot
  // is not aria-hidden it was announced as a leading empty glyph on every
  // reading of that step's accessible name. The scan could not see it: the
  // occurrence loop did `continue` on VS16, and an orphan selector is not a
  // pictograph occurrence to begin with. Measured then: the U+26C5 warning
  // family read 0 with the character present AND 0 with it removed, so "the
  // audit said nothing" was true and useless.
  await tester.group('a U+FE0F that follows no pictograph is a finding', (t) => {
    const orphan = (text) => emojiPresentationProblems([{ file: 'a.mjs', text }], SMALL)
      .findings.filter((f) => f.kind === 'orphan-selector');

    t.equal(findOrphanSelectors(`var s = svg || '';\uFE0F;`).length, 1,
      'an escape-form selector after an interpolation is an orphan');
    t.equal(findOrphanSelectors(`var s = '<b>' + svg + '\uFE0F' + '</b>';`).length, 1,
      '…and so is a literal one');
    t.equal(findOrphanSelectors(`var s = '${BIN_SELECTED}';`).length, 0,
      'a pictograph WITH its selector is not an orphan (this is the whole point of the rule)');
    t.equal(findOrphanSelectors(`var s = '\u{1F5D1}\uFE0F';`).length, 0,
      '…including in braced-escape form');
    t.equal(findOrphanSelectors(`var s = '\uD83D\uDDD1\uFE0F';`).length, 0,
      '…and in surrogate-pair form');
    t.equal(findOrphanSelectors('// a selector in a comment \uFE0F\nvar x = 1;').length, 0,
      'a selector inside a comment is not scanned — it renders nothing, exactly as here');
    t.equal(findOrphanSelectors(`var s = '\uFE0F';`).length, 1,
      'a selector at the very start of a literal is an orphan (nothing precedes it)');
    t.equal(findOrphanSelectors(`var s = '\uD83D\uDCCd\uD83C\uDFE0';`).length, 0,
      'an ASTRAL pictograph before the selector is still a base — surrogate pairs must not read as two units');

    t.equal(orphan(`var s = svg || '';\uFE0F;`).length, 1,
      'the orphan reaches the audit as a finding');
    t.equal(orphan(`var s = '<b>' + svg + '\uFE0F' + '</b>';`).length, 1,
      '…in both spellings');
    t.equal(orphan(`var s = '${BIN_SELECTED}';`).length, 0,
      '…and a correctly paired emoji is not a finding');
    const msg = orphan(`var s = svg || '';\uFE0F;`)[0] ? orphan(`var s = svg || '';\uFE0F;`)[0].message : '';
    t.assert(msg.includes('a.mjs:1'), 'the finding names the file and line');
    t.assert(/U\+FE0F/.test(msg), '…and says what the character is');
  });

  // ── rule 5: forcing TEXT presentation on an emoji (2026-11-12) ─────────
  // The defect: the Trip Designer's suggested row muted its category emoji with
  // `font-variant-emoji: text`, which asks for a TEXT glyph. 1F3D4 (mountain)
  // has one, so it survived as a grey triangle; 1F680 (rocket) does not, and
  // macOS drew the two-line boxed hex code — two chips broken, one looking
  // intentional, which is why the cause stayed hidden. Same box as rule 1, from
  // the other direction: grayscale() mutes an emoji without changing the glyph
  // requested.
  await tester.group('forcing text presentation on an emoji is a finding', (t) => {
    const forced = (text) => emojiPresentationProblems([{ file: 'a.html', text }], SMALL)
      .findings.filter((f) => f.kind === 'forced-text-emoji');

    t.equal(forced('.pi { font-variant-emoji: text; }').length, 1,
      'a plain declaration is a finding');
    t.equal(forced('.pi { font-variant-emoji:text; }').length, 1,
      '…whitespace around the colon does not hide it');
    t.equal(forced('/* font-variant-emoji: text; */ .pi { color: red; }').length, 0,
      'a mention in a comment is prose, not a declaration');
    t.equal(forced(`${TEXT_PRESENTATION_ALLOWED[0]} { font-variant-emoji: text; }`).length, 0,
      'the typographic-arrow exception passes');
    t.equal(forced('#a .pi { font-size: 13px; filter: grayscale(1); }').length, 0,
      'grayscale — the intended way to quiet an emoji — is not a finding');
    const f = forced('.pi { font-variant-emoji: text; }')[0];
    t.assert(f && /a\.html:1/.test(f.message), 'the finding names the file and line');
    t.assert(f && /\.pi/.test(f.message), '…and the selector it applies to');
    t.equal(findForcedTextPresentation('.a { color: red; }\n.b { font-variant-emoji: text; }')[0].line, 2,
      'the reported line is the declaration, not the file start');
  });

  // ── the real tree ──────────────────────────────────────────────────────
  await tester.group('the real repo passes its own gate', (t) => {
    const rels = collectSources();
    t.assert(rels.length > 200, `the harvest reads the tree (${rels.length} shipped files)`);
    const roots = new Set(rels.map((rel) => rel.split('/')[0]));
    t.assert([...roots].every((r) => APP_ROOTS.includes(r)),
      `the harvest is rooted in the app tree (saw ${[...roots].join(', ')})`);
    t.assert(rels.every((rel) => !/\.tests\./.test(rel)), 'test fixtures are excluded from the gate');
    const { findings, selected } = auditEmojiPresentation();
    t.assert(findings.length === 0,
      `no bare pictograph of a selected codepoint ships: ${findings.slice(0, 3).map((f) => f.message).join(' | ')}`);
    t.assert([...selected.keys()].filter((cp) => cp >= 0x1F000).length >= 10,
      'the derived selector set is populated from real usage');
  });

  process.exit(tester.report() ? 0 : 1);
})();
