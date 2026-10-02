#!/usr/bin/env node
/**
 * scripts/audit-injected-styles.tests.js
 * --------------------------------------
 * Self-test for the injected-styles gate.
 *
 * It runs against FIXTURES, never the live tree (§6.5): the live tree's verdict
 * belongs to the gate, because a suite that asserted on it would fire on a
 * colleague's keystroke. What is asserted here is the gate's MACHINERY — and,
 * above all, that the shapes it claims to catch are the ones it actually
 * catches.
 *
 * The history matters here. This gate shipped broken twice before it worked:
 *   1. unscoped, it reported 40+ false positives on HTML markup chains;
 *   2. scoped to a pattern anchored on the line's FIRST character, it matched
 *      NOTHING (the line starts with a quote, not a selector) — a detector that
 *      reports a clean tree forever.
 * Both looked identical from the outside: exit 0. So every case below is a
 * shape the detector must get RIGHT, in both directions.
 */
import { findSeveredChains, auditInjectedStyles } from './audit-injected-styles.mjs';

let passed = 0;
let failed = 0;
const fails = [];

function ok(cond, name, detail) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; fails.push(name + (detail ? ' — ' + detail : '')); console.log('  ✗ ' + name + (detail ? ' — ' + detail : '')); }
}

console.log('audit-injected-styles: the severed chain (the shipped defect)');
{
  /* The EXACT shape that shipped: a chain that ends without `+`, with more CSS
     rules after it that therefore never reach the stylesheet. */
  const broken = [
    "    style.textContent =",
    "      '.gp-strat-pop { position:absolute; z-index:61; } ' +",
    "      // The heading used to sit flush with the ROW EDGE.",
    "      '.gp-strat-pop-h { padding:0 4px 8px; } '",
    "      '.gp-strat-group { display:flex; flex-direction:column; } ' +",
    "      '.gp-strat-radio { display:flex; } ' +",
  ].join('\n');
  const found = findSeveredChains('X.mjs', broken);
  ok(found.length === 1, 'a severed chain is found (1 finding)', 'got ' + found.length);
  ok(found[0] && found[0].line === 2, 'it names the line that CONTINUED the chain', JSON.stringify(found[0]));
  ok(found[0] && found[0].orphanLine === 4, 'and the orphaned rule that lost its "+"');
}

console.log('\naudit-injected-styles: the shapes it must NOT report');
{
  /* A chain that legitimately ENDS on its last rule. This is the shape that
     made the scoped-but-too-eager version report 3 real files. */
  const endsCleanly = [
    "    style.textContent =",
    "      '.atf-cc-review { margin:0; padding:3px 10px; } ' +",
    "      '.atf-cc-review:hover { filter:brightness(1.15); }';",
    "  var el = document.createElement('style');",
  ].join('\n');
  ok(findSeveredChains('X.mjs', endsCleanly).length === 0,
    'a stylesheet that ENDS on its last rule is not a defect');

  /* HTML markup chains end without `+` constantly and are correct. */
  const html = [
    "    out += '<div class=\"a\">'",
    "      + '<span>hi</span>'",
    "      + '</div>';",
  ].join('\n');
  ok(findSeveredChains('X.mjs', html).length === 0,
    'HTML markup chains that end without "+" are not reported');

  /* A severed chain with nothing after it is indistinguishable from a clean
     end, and must stay quiet rather than cry wolf. */
  const endsAfterBreak = [
    "    style.textContent =",
    "      '.a { color:red; } ' +",
    "      '.b { color:blue; } '",
  ].join('\n');
  ok(findSeveredChains('X.mjs', endsAfterBreak).length === 0,
    'a break with no CSS after it is not reported (nothing is lost)');

  /* Comments between the chain and the orphan must be skipped, not counted. */
  const withComments = [
    "    style.textContent =",
    "      '.a { color:red; } ' +",
    "      // a comment",
    "      // another comment",
    "      '.b { color:blue; } '",
    "      '.c { color:green; } ' +",
  ].join('\n');
  ok(findSeveredChains('X.mjs', withComments).length === 1,
    'comments between the chain and the orphan are skipped');
}

console.log('\naudit-injected-styles: the rule is read, not skipped');
{
  /* The anti-no-op floor: a detector that reads nothing reports a clean tree,
     which is exactly how the second broken version of this gate looked. */
  const { floor } = auditInjectedStyles();
  ok(floor.continued > 200,
    'the sweep reads a real corpus (' + floor.continued + ' stylesheet continuation lines)',
    'got ' + floor.continued);
  ok(floor.files >= 10, 'across many source files (' + floor.files + ')');
}

console.log('\naudit-injected-styles: the live tree is not this suite\u2019s to rule on');
{
  const { findings } = auditInjectedStyles();
  ok(Array.isArray(findings), 'the gate returns a findings array (shape only, not a verdict on the tree)');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (fails.length) { console.log('FAILURES:'); fails.forEach((f) => console.log('  - ' + f)); }
process.exit(failed ? 1 : 0);