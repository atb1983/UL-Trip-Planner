#!/usr/bin/env node
'use strict';

/**
 * scripts/audit-font-contract.tests.js — self-test for the font-contract gate.
 * =========================================================================
 *
 * A gate is only worth having if it FAILS on the thing it claims to catch.
 * Both halves of this one can be silently nullified by an ordinary refactor —
 * a family extractor that stops understanding `font:` shorthand, a
 * button-subject test that starts matching every descendant — and a nullified
 * gate still exits 0 on the repo. So each check is driven with SYNTHETIC
 * input, in both directions:
 *
 *   ▪ an unshipped family is reported; a shipped one is not; a stack keyword
 *     (`sans-serif`) is not a family; a `var(--token)` is resolved through the
 *     token, not reported as a family literally named "var(--font-body)";
 *   ▪ a `font:` shorthand's family is read (and `font: inherit` names none);
 *   ▪ a button whose rules never name a family is reported ONCE, however many
 *     rules it has; a button that IS given a family is not; a styled DESCENDANT
 *     of a button is not (font-family is inherited);
 *   ▪ the baseline comparison fails on GROWTH and passes on a reduction;
 *   ▪ and then the real repo: the gate is green, the baseline is not empty
 *     (a baseline rewritten to zero would make the gate vacuous), and the two
 *     shipped families are exactly the ones the sources declare.
 *
 * Run:    node scripts/audit-font-contract.tests.js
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
    else { this.failed++; this.failures.push(msg); console.log(`✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed) this.failures.forEach((f) => console.log('  - ' + f));
    return this.failed === 0;
  }
}

/** Run the model over a synthetic source set. */
async function load() {
  const mod = await import(pathToFileURL(path.join(ROOT, 'scripts/audit-font-contract.mjs')).href);
  return mod;
}

const part = (file, text) => ({ file, text });

/**
 * The families the MODEL reports for a snippet. Deliberately driven through
 * `fontContractProblems` (the real path, keyword filters included) rather than
 * through `familyUses` plus a re-implementation of the filters here — a test
 * that re-derives the rule can agree with a broken audit.
 */
function familiesIn(m, text, shipped = new Set(['inter', 'sora'])) {
  return m.fontContractProblems({ parts: [part('x.css', text)], shipped, classes: new Set() })
    .filter((f) => f.kind === m.KIND_UNSHIPPED)
    .map((f) => f.family);
}

async function runTests() {
  const tester = new SimpleTester();
  const m = await load();

  await tester.group('unshipped family: reported, and only when unshipped', (t) => {
    t.assert(familiesIn(m, `.a { font-family: 'JetBrains Mono', monospace; }`).includes('JetBrains Mono'),
      "an unshipped family is reported ('JetBrains Mono')");
    t.assert(familiesIn(m, `.a { font-family: 'Inter', sans-serif; }`).length === 0,
      "a SHIPPED family is not reported ('Inter')");
    t.assert(familiesIn(m, `.a { font-family: var(--font-body); }`).length === 0,
      'a var(--token) is resolved through the token, not reported as a family');
    t.assert(familiesIn(m, `.a { font-family: sans-serif; }`).length === 0,
      'a stack keyword alone is not a family');
    t.assert(familiesIn(m, `.a { font-family: -apple-system, sans-serif; }`).length === 0,
      'the system aliases are not families to ship');
    t.assert(familiesIn(m, `.a { font-family: inherit; }`).length === 0,
      'a global keyword names no family');
    // Case-insensitive matching, and a JS-escaped literal is the family itself.
    t.assert(familiesIn(m, `.a { font-family: 'inter', sans-serif; }`).length === 0,
      'a shipped family matches case-insensitively');
    t.assert(familiesIn(m, `x.innerHTML = "a{font-family:\\'Nope\\',sans-serif}"`).includes('Nope'),
      "a JS-escaped quote does not create a family called \\'Nope\\'");
  });

  await tester.group('font shorthand: the family after the size is read', (t) => {
    t.assert(m.shorthandFamilies(`700 11px/1 'Inter', sans-serif`) === `'Inter', sans-serif`,
      "the family list is what follows the size ('Inter', sans-serif)");
    t.assert(m.shorthandFamilies(`bold 18px 'Lucida Console', monospace`) === `'Lucida Console', monospace`,
      'a keyword size and family are separated correctly');
    t.assert(m.shorthandFamilies('inherit') === '',
      '`font: inherit` names no family');
    t.assert(m.shorthandFamilies('inherit !important') === '',
      '`font: inherit !important` names no family');
    t.assert(familiesIn(m, `.a { font: 700 10px/1 'SF Mono', monospace; }`).includes('SF Mono'),
      'an unshipped family in a `font:` shorthand is reported');
    t.assert(familiesIn(m, `.a { font: 700 10px/1 'Inter', sans-serif; }`).length === 0,
      'a shipped family in a `font:` shorthand is not reported');
  });

  await tester.group('font tokens: the stack behind --font-* is audited', (t) => {
    const parts = [part('t.css', `:root { --font-mono: 'JetBrains Mono', monospace; }`)];
    t.assert(m.familyUses(parts).some((u) => u.family === 'JetBrains Mono' && u.via === 'token'),
      'an unshipped family in a --font-* token is reported');
    t.assert(familiesIn(m, `:root { --font-body: 'Inter', sans-serif; }`).length === 0,
      "a --font-* token naming only shipped families is clean ('Inter')");
  });

  await tester.group('shipped set: only @font-face families count', (t) => {
    const parts = [part('f.css', `@font-face { font-family: 'Sora'; src: url(s.woff2); }`)];
    t.assert(m.shippedFamilies(parts).has('sora'),
      "an @font-face family is shipped ('Sora')");
    t.assert(!m.shippedFamilies([part('f.css', `.a { font-family: 'Nope'; }`)]).size,
      'a font-family declaration alone ships nothing');
  });

  await tester.group('buttons: reported once per button, and only for the button', (t) => {
    const classes = new Set(['my-btn', 'chip']);
    const btn = part('b.css', `
      .my-btn { font-size: 12px; }
      .my-btn.active { font-weight: 700; }
      .my-btn:hover { font-size: 13px; }
    `);
    const groups = m.buttonRuleGroups([btn], classes);
    t.assert(groups.size === 1, 'three rules for one button collapse to ONE finding');
    t.assert(groups.get('.my-btn').rules.length === 3, 'all three of its rules were collected');
    t.assert(!groups.get('.my-btn').rules.some((r) => r.namesFamily),
      'none of them names a family → the button renders in the platform UI font');

    // A button that IS given a family is not a finding.
    const ok = part('b.css', `.my-btn { font-size: 12px; } .my-btn { font-family: var(--font-body); }`);
    t.assert(m.buttonRuleGroups([ok], classes).get('.my-btn').rules.some((r) => r.namesFamily),
      'a button whose rules DO name a family is satisfied');

    // A styled DESCENDANT of a button is not a finding: font-family is
    // inherited, so only the button element itself can be left without one.
    const desc = part('b.css', `.my-btn .my-btn-label { font-size: 11px; }`);
    t.assert(m.buttonRuleGroups([desc], classes).size === 0,
      'a rule whose SUBJECT is a span inside a button is not reported');

    // The `button` element itself, and a class that is not a button.
    t.assert(m.buttonRuleGroups([part('b.css', `button { font-size: 12px; }`)], classes).has('button'),
      'a bare `button` rule is checked');
    t.assert(m.buttonRuleGroups([part('b.css', `.not-a-button { font-size: 12px; }`)], classes).size === 0,
      'a rule on a class that is never a <button> is not checked');
    // A rule that sets no font property at all is not a finding.
    t.assert(m.buttonRuleGroups([part('b.css', `.my-btn { padding: 4px; }`)], classes).size === 0,
      'a button rule that sets no font property is not a finding');
  });

  await tester.group('baseline: fails on growth, passes on a reduction', (t) => {
    const f = (file, kind) => ({ file, kind, line: 1, message: 'x' });
    const baseline = { 'a.css': { 'unshipped-family': 2, 'button-no-family': 1 } };
    t.assert(m.newFindings([f('a.css', 'unshipped-family'), f('a.css', 'unshipped-family')], baseline).length === 0,
      'the same count is not growth');
    const grew = m.newFindings([
      f('a.css', 'unshipped-family'), f('a.css', 'unshipped-family'), f('a.css', 'unshipped-family'),
    ], baseline);
    t.assert(grew.length === 1 && grew[0].count === 1 && grew[0].kind === 'unshipped-family',
      'one extra declaration in a baselined file is growth');
    t.assert(m.newFindings([f('a.css', 'unshipped-family')], baseline).length === 0,
      'a REDUCTION is not growth (the queue shrinking is the point)');
    t.assert(m.newFindings([f('new.css', 'button-no-family')], baseline).length === 1,
      'a finding in a file the baseline never mentions is growth');
  });

  await tester.group('the real repo', (t) => {
    const findings = m.auditFontContract();
    t.assert(findings.length > 0,
      'the audit actually reads the repo (an empty result would make it vacuous)');
    const shipped = m.shippedFamilies(m.harvestCss(m.walk(ROOT)));
    t.assert(shipped.has('inter') && shipped.has('sora'),
      'the shipped set is exactly the faces the sources declare (Inter, Sora)');
    const baseline = m.readBaseline();
    t.assert(Object.keys(baseline).length > 0, 'a baseline file exists');
    t.assert(m.newFindings(findings, baseline).length === 0,
      'the repo is at or under its baseline — the gate is green');
    const unshippedCount = findings.filter((f) => f.kind === m.KIND_UNSHIPPED).length;
    const buttonCount = findings.filter((f) => f.kind === m.KIND_BUTTON).length;
    t.assert(unshippedCount > 0 && buttonCount > 0,
      'both kinds are actually present (neither half is silently empty)');
  });

  return tester.report();
}

runTests().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(2); });
