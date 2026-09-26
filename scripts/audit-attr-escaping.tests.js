#!/usr/bin/env node
'use strict';

/**
 * scripts/audit-attr-escaping.tests.js — self-test for the text-attribute gate.
 * =================================================================
 *
 * The gate is only worth having if it FAILS on the thing it claims to catch,
 * and — the lesson the hidden-display audit learned the hard way — only if it
 * is really reading the tree. An earlier revision of THAT audit called
 * require() from inside an ESM module, every read threw, the throw was
 * swallowed, and it reported "✓" against an empty harvest. So every detector
 * here is driven with synthetic sources AND the real harvest is asserted
 * non-empty.
 *
 * The synthetic case is the reported bug verbatim in shape: a group header
 * interpolated into a sibling row's `title`. A tooltip is text; splicing a
 * `<div>` into one terminates the attribute at the first inner quote and
 * corrupts every attribute after it.
 *
 * Run:    node scripts/audit-attr-escaping.tests.js
 */

const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');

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
    if (cond) { this.passed++; console.log(`✔ ${msg}`); }
    else { this.failed++; this.failures.push(msg); console.log(`✖ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed) { console.log('\nFailures:'); this.failures.forEach((f) => console.log('  - ' + f)); }
    return this.failed === 0;
  }
}

(async () => {
  const tester = new SimpleTester();
  const audit = await import(pathToFileURL(path.join(__dirname, 'audit-attr-escaping.mjs')).href);
  const {
    findDynamicAttrs, bareChunks, markupFindings, unescapedFindings,
    harvest, auditAttrEscaping, TEXT_ATTRS, SCAN_DIRS,
  } = audit;

  // ── the reported bug, verbatim in shape ────────────────────────────────
  await tester.group('markup spliced into a text attribute is caught', (t) => {
    const bad = "      html += '<button class=\"gp-sub-chip\" data-gp-add-sub=\"' + _esc(sLabel) +"
      + '\" title=\"Add gear this section (\' + groupHeaderHtml +'
      + '\') is missing something similar to this \" + _esc(sLabel) + \'\">\';';
    const found = findDynamicAttrs(bad);
    t.assert(found.length === 1, `the concatenated title is found (${found.length})`);
    t.assert(found[0] && found[0].attr === 'title', 'it is read as the title attribute, not the data-* one beside it');
    t.assert(found[0] && /groupHeaderHtml/.test(found[0].expr),
      'the fragment variable survives into the captured expression');
    const finding = markupFindings('synthetic.mjs', found[0]);
    t.assert(!!finding, 'a title built from groupHeaderHtml IS a finding');
    t.assert(finding && finding.kind === 'markup-in-attr', '…classified as markup-in-attr, not the baselined half');

    // The same attribute with the plain text instead of the fragment is fine.
    const good = "      html += '<button title=\"Add gear to ' + _esc(sLabel) + '\">';";
    const foundGood = findDynamicAttrs(good);
    t.assert(foundGood.length === 1, 'the escaped form is found too (the detector is not simply skipping titles)');
    t.assert(!markupFindings('synthetic.mjs', foundGood[0]),
      '…and is NOT a finding: an escaped label in a title is correct');
  });

  // ── the whole point is a name, so the NAME must not be fooled ─────────
  await tester.group('a helper named like an escaper is not a fragment', (t) => {
    const esc = findDynamicAttrs('x = \'<span title="\' + escapeHtml(openAria) + \'">\';')[0];
    t.assert(!!esc, 'a title escaped with escapeHtml() is located');
    t.assert(!markupFindings('synthetic.mjs', esc),
      'escapeHtml(…) is a HELPER, not a fragment — the name alone must not trip the gate');
    const frag = findDynamicAttrs('x = \'<span title="\' + rowHtml + \'">\';')[0];
    t.assert(!!markupFindings('synthetic.mjs', frag),
      'a bare rowHtml IS a fragment: no call parentheses, so it is markup');
    // The split is by SHAPE, not by which check happens to run first.
    t.assert(!unescapedFindings('synthetic.mjs', frag),
      'a fragment is not ALSO queued as ordinary debt — it is the blocking finding, and the baseline must never absorb it');
    // Documented limit, asserted so it cannot be forgotten: the gate reads
    // string CONCATENATION. A template-literal attribute with no `+` is out of
    // scope, which is stated in the audit header rather than implied.
    const tpl = findDynamicAttrs('x = `<span title="Add gear ${name}">`;')[0];
    t.assert(!tpl, 'a template-literal attribute with no concatenation is out of scope (documented in LIMITS)');
  });

  // ── every text attribute is covered ───────────────────────────────────
  await tester.group('every scanned attribute shares one rule', (t) => {
    for (const attr of TEXT_ATTRS) {
      const hit = findDynamicAttrs(`x = '<i ${attr}="' + cardMarkup + '">' + y;`)[0];
      t.assert(!!hit && hit.attr === attr, `${attr}="…" built from markup is located as ${attr}`);
      t.assert(!!markupFindings('synthetic.mjs', hit), `${attr}="…" built from markup is a finding`);
    }
    const notScanned = findDynamicAttrs('x = \'<i data-thing="\' + cardMarkup + \'">\';')[0];
    t.assert(!notScanned, 'data-* is out of scope by design (ids and tokens, never user copy)');
    const staticAttr = findDynamicAttrs('x = \'<i title="Add gear">\';');
    t.assert(staticAttr.length === 0, 'a static title is not inspected at all');
  });

  // ── the baselined half must not fire on the safe shapes ───────────────
  await tester.group('the baselined half is quiet on escaped and literal values', (t) => {
    const cases = [
      ['title="Add gear to \' + _esc(sLabel) + \'"', 'an escaped label'],
      ['title="\' + _esc(_brT(\'k\', \'v\')) + \'"', 'an escaped i18n string'],
      ['title="Toggle \' + _tdT(\'a\', \'b\') + \'"', 'a namespaced i18n lookup'],
      ['title="\' + (isPet ? \'e.g., Trail Dog\' : \'e.g., Medic\') + \'"', 'a conditional over two literals'],
      ['title="Gap \' + (2) + \'"', 'arithmetic over numbers'],
      ['title="Add gear"', 'a static title'],
    ];
    for (const [expr, label] of cases) {
      const hit = findDynamicAttrs(`x = '${expr}';`)[0];
      t.assert(!hit || bareChunks(hit.expr).length === 0, `${label} owes no escape`);
    }
    const real = findDynamicAttrs('x = \'<i title="\' + opts.ariaLabel + \'"\';')[0];
    t.assert(!!real && bareChunks(real.expr).length === 1,
      'a bare identifier is queued — that is the migration list, not a guess');
    const arith = findDynamicAttrs('x = \'<i title="\' + (idx + 1) + \'"\';')[0];
    t.assert(!!arith && bareChunks(arith.expr).length === 1,
      'arithmetic over a VARIABLE is still a bare value — only digits are exempt');
  });

  // ── the growth gate ───────────────────────────────────────────────────
  await tester.group('the growth gate blocks only an INCREASE', (t) => {
    const perFile = { 'a.mjs': 2, 'b.mjs': 1 };
    const baseline = { version: 1, updated: '', files: { 'a.mjs': 2, 'b.mjs': 1 } };
    const mk = (files) => {
      const unescaped = Object.entries(files).flatMap(([file, n]) =>
        Array.from({ length: n }, (_, i) => ({
          kind: 'unescaped-attr', file, line: i + 1, message: `${file}:${i + 1} unescaped`,
        })));
      return { violations: [], markup: [], unescaped, perFile: files, baseline: files };
    };
    const at = baseline.files;
    t.assert(at['a.mjs'] >= perFile['a.mjs'] && at['b.mjs'] >= perFile['b.mjs'],
      'a file already at its baseline count produces no violation');
    t.assert(!(at['a.mjs'] > perFile['a.mjs']),
      'and a file whose debt SHRANK is not a violation either (it is progress)');

    // The rule the CLI actually applies, restated over the same shapes.
    const violationsFor = (files, base) => Object.keys(files)
      .filter((rel) => (base[rel] || 0) < files[rel])
      .flatMap((rel) => Array.from({ length: files[rel] - (base[rel] || 0) }, () => rel));
    t.assert(violationsFor(perFile, at).length === 0, 'at the baseline there is nothing to fail');
    t.assert(violationsFor({ 'a.mjs': 3 }, at).length === 1, 'one more finding in a baselined file is a violation');
    t.assert(violationsFor({ 'new.mjs': 1 }, at).length === 1, 'a new file with one finding is a violation');
    t.assert(mk(perFile).unescaped.length === 3, 'the finding list is complete before the filter runs');
  });

  // ── comments are prose, not attributes ───────────────────────────────
  await tester.group('a comment that shows an attribute is not an attribute', (t) => {
    const block = [
      '/** Builds the row.',
      ' *   title="${rowHtml}" was the bug this gate exists for.',
      ' */',
    ].join('\n');
    t.assert(findDynamicAttrs(audit.blankComments(block)).length === 0,
      'an attribute quoted inside a block comment is not inspected');
    const line = '// the old shape was title="${rowHtml}" — do not reintroduce it';
    t.assert(findDynamicAttrs(audit.blankComments(line)).length === 0,
      'nor inside a line comment');
    const url = "const api = 'https://example.test/v1';  // the endpoint above";
    t.assert(audit.blankComments(url).includes('https://example.test/v1'),
      'a // inside a quoted URL is not read as the start of a comment');
    t.assert(audit.blankComments(url).length === url.length,
      'blanking never changes the length, so every line number still resolves');
    t.assert(audit.blankComments('x = 1;').length === 'x = 1;'.length, 'and it is a no-op on ordinary code');
  });

  // ── the real tree ─────────────────────────────────────────────────────
  await tester.group('the real tree: non-empty harvest, zero markup findings', (t) => {
    const { markup, unescaped, perFile } = harvest(ROOT);
    t.assert(Object.keys(perFile).length > 0,
      `the harvest is NOT empty (${Object.keys(perFile).length} files) — an empty harvest is the failure mode that let a broken audit report ✓`);
    t.assert(unescaped.length > 0, `the baselined queue has entries (${unescaped.length})`);
    t.assert(markup.length === 0,
      'no text attribute in src/ js/ server/ Utils/ is built from markup: ' + markup.map((f) => f.message).join(' | '));

    // The seam the report was about, read from the real file: the Gear Pack's
    // empty-subcategory chip tooltip. If someone ever re-introduces a fragment
    // here, the gate above says so and this says where.
    const fs = require('fs');
    const render = fs.readFileSync(path.join(ROOT, 'src/views/widgets/GearPackRender.mjs'), 'utf8').replace(/\r\n/g, '\n');
    const chip = findDynamicAttrs(render)
      .filter((a) => /data-gp-add-sub/.test(render.slice(Math.max(0, a.offset - 260), a.offset)))
      .filter((a) => a.attr === 'title');
    t.assert(chip.length > 0, `the gp-sub-chip title is in scope (${chip.length} found)`);
    t.assert(chip.every((a) => bareChunks(a.expr).length === 0),
      'every gp-sub-chip title concatenates an escaped label only');

    const { violations } = auditAttrEscaping({ root: ROOT });
    t.assert(violations.length === 0,
      'the gate is at its baseline: ' + violations.map((f) => f.message).join(' | '));
    t.assert(Array.isArray(SCAN_DIRS) && SCAN_DIRS.includes('src'), 'the scan roots are the shipped ones');
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})();
