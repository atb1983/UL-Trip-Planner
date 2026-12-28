#!/usr/bin/env node
'use strict';

/**
 * audit-hidden-display.tests.js — self-test for the `[hidden]` gate.
 * =================================================================
 *
 * The gate is only worth having if it FAILS on the things it claims to catch,
 * and — learned the hard way — only if it is actually reading the tree. An
 * earlier revision called `require()` from inside the ESM module; every file
 * read threw, the throw was swallowed, and the gate reported "✓" against an
 * empty harvest. So this suite drives each detector with synthetic sources AND
 * asserts the real harvest is non-empty.
 *
 * Run:    node scripts/audit-hidden-display.tests.js
 */

const fs = require('fs');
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
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const BASELINE = '[hidden] { display: none !important; }';

const parts = (text, file = 'synthetic.css') => [{ file, text }];
const sources = (text, file = 'synthetic.mjs') => [{ file, text }];
const kinds = (findings) => findings.map((f) => f.kind);

(async () => {
  // A raw absolute path is rejected by Node's ESM loader on Windows
  // (ERR_UNSUPPORTED_ESM_URL_SCHEME) — go through the URL form.
  const audit = await import(pathToFileURL(path.join(__dirname, 'audit-hidden-display.mjs')).href);
  const { hiddenDisplayProblems, collectRules, collectTargets, harvestCss, auditHiddenDisplay } = audit;
  const tester = new SimpleTester();

  // ── the harvest actually reads the tree ──────────────────────────────────
  await tester.group('the gate reads real source (not an empty harvest)', (t) => {
    const files = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (['public', 'node_modules', '.git', '.freebuff', 'desktop', 'mobile', 'proposal', 'docs', 'fixtures', 'assets'].includes(e.name)) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else files.push(full);
      }
    };
    walk(ROOT);
    const rules = collectRules(harvestCss(files));
    const srcs = files
      .filter((f) => /\.(mjs|js|html)$/.test(f))
      .map((f) => ({ file: path.relative(ROOT, f), text: fs.readFileSync(f, 'utf8') }));
    const targets = collectTargets(srcs);
    t.assert(rules.length > 1000, `harvested ${rules.length} display rules (expected > 1000)`);
    t.assert(targets.size > 100, `found ${targets.size} JS hidden-toggle targets (expected > 100)`);
    // The tokens that motivated the contract must be tracked, or the
    // gate is silently blind to the very elements this change fixed.
    // (topbar-mock-select was removed with the topbar mock scenario select.)
    for (const tok of ['sr-title-rename', 'gp-detail-pop']) {
      t.assert(targets.has(tok), `tracks the ${tok} toggle target`);
    }
  });

  // ── detector 1: the baseline contract ────────────────────────────────────
  await tester.group('baseline — the one owner of the contract', (t) => {
    const clean = hiddenDisplayProblems({ preamble: BASELINE, rules: [], targets: new Map() });
    t.assert(clean.length === 0, 'a preamble carrying the contract produces no finding');

    for (const [label, preamble] of [
      ['no rule at all', 'button { margin: 0; }'],
      ['non-important', '[hidden] { display: none; }'],
      ['wrong value', '[hidden] { display: block !important; }'],
    ]) {
      const findings = hiddenDisplayProblems({ preamble, rules: [], targets: new Map() });
      t.assert(kinds(findings).includes('baseline-missing'),
        `a ${label} preamble is reported (got: ${kinds(findings).join(',') || 'nothing'})`);
    }

    const realPreamble = fs.readFileSync(path.join(ROOT, audit.PREAMBLE_PATH), 'utf8');
    t.assert(audit.BASELINE_RE.test(realPreamble),
      `${audit.PREAMBLE_PATH} carries \`[hidden] { display: none !important }\``);
  });

  // ── detector 2: no rule may DISPLAY a [hidden] element ───────────────────
  await tester.group('no rule may display a [hidden] element', (t) => {
    const shown = hiddenDisplayProblems({
      preamble: BASELINE,
      rules: collectRules(parts('[hidden] { display: flex; }')),
      targets: new Map(),
    });
    t.assert(kinds(shown).includes('hidden-shown'), '`[hidden] { display: flex }` is reported');

    const guarded = hiddenDisplayProblems({
      preamble: BASELINE,
      rules: collectRules(parts('.x[hidden] { display: none !important; }')),
      targets: new Map(),
    });
    t.assert(guarded.length === 0, 'a `[hidden] { display: none }` guard is not a finding');

    // `:not([hidden])` is the opposite contract — styling the SHOWN state.
    const negation = hiddenDisplayProblems({
      preamble: BASELINE,
      rules: collectRules(parts('.x:not([hidden]) { display: flex; }')),
      targets: new Map(),
    });
    t.assert(negation.length === 0, '`:not([hidden])` (the shown state) is not a finding');
  });

  // ── detector 3: nothing may outrank the baseline ─────────────────────────
  await tester.group('nothing may outrank the baseline on a JS-hidden element', (t) => {
    const js = sources('const el = document.getElementById("x");\nel.hidden = true;\n');

    const decide = (css, src = js) => hiddenDisplayProblems({
      preamble: BASELINE,
      rules: collectRules(parts(css)),
      targets: collectTargets(src),
    });

    // A plain display rule cannot beat `!important` — resolved by the baseline.
    t.assert(decide('#x { display: flex; }').length === 0,
      'a non-important display rule is resolved by the baseline');

    // `!important` + specificity >= [hidden] beats the baseline → finding.
    const strong = decide('#x { display: flex !important; }');
    t.assert(kinds(strong).includes('hidden-ineffective'),
      '`#x { display: flex !important }` on a JS-hidden element is reported');

    // A guard that is merely present is not enough: it must be !important AND
    // at least as specific as the rule it has to beat.
    t.assert(kinds(decide('#x { display: flex !important; } .x[hidden] { display: none !important; }'))
      .includes('hidden-ineffective'),
      'a LESS specific guard does not count as a guard');

    const weakGuard = decide('#x { display: flex !important; } .x[hidden] { display: none; }');
    t.assert(kinds(weakGuard).includes('hidden-ineffective'),
      'a non-important guard cannot neutralize an !important rule (still reported)');

    // A guard at least as specific and !important neutralizes it.
    t.assert(decide('#x { display: flex !important; } #x[hidden] { display: none !important; }').length === 0,
      'a guard as specific as the winning rule clears the finding');

    // Compound/descendant rules (the real topbar + GearPack cases).
    const descendant = sources('const el = document.querySelector(".popover-open .pop");\nel.hidden = true;\n');
    t.assert(kinds(decide('.item.open .pop { display: block !important; }', descendant))
      .includes('hidden-ineffective'), 'a descendant !important rule is reported');
    t.assert(decide('.item.open .pop { display: block !important; } .item.open .pop[hidden] { display: none !important; }', descendant).length === 0,
      'the matching descendant guard clears it');

    // A selector LIST shares one declaration, but specificity is per selector:
    // summing the list's ids/classes would overstate it and defeat the guard.
    const listCss = '#a .b .c, #a .b .d { display: flex !important; } #a .b[hidden] { display: none !important; }';
    t.assert(decide(listCss, sources('document.getElementById("b").hidden = true;')).length === 0,
      'a selector-list declaration is scored per selector');

    // A toggle with no display rule at all is not a finding (nothing to beat).
    t.assert(decide('.other { display: flex !important; }').length === 0,
      'a display rule on an unrelated element is not a finding');
  });

  // ── the real repo ────────────────────────────────────────────────────────
  await tester.group('the real repo is clean, and the fixed elements stay fixed', (t) => {
    const findings = auditHiddenDisplay();
    t.assert(findings.length === 0,
      'no findings: ' + findings.map((f) => `${f.kind} ${f.message}`).join(' | '));

    // The 11 elements whose `hidden` was a no-op before the baseline (plus the
    // two that only worked because the JS toggled a helper class) must not come
    // back — they are the regression this gate exists for.
    const previouslyUnprotected = [
      'td-picker-panel', 'td-env-demo-badge', 'anatomy-modal', 'pack-summary-modal',
      'sim-popover-picker', 'gop-filter-pill', 'sr-title-rename', 'rm-weather-badge',
      'plan-warn-ico', 'fcf-stack', 'fc-hourly-scroll',
    ];
    const reported = new Set(findings.map((f) => (/hides `([^`]+)`/.exec(f.message) || [])[1]));
    for (const token of previouslyUnprotected) {
      t.assert(!reported.has(token), `${token} is not reported as leaking`);
    }
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})();
