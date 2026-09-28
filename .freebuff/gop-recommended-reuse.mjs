// Scratch tool (local, never a product change): applies / repairs the two
// GearOptimizerPanel hunks this pass needed, and can emit a pre-fix mutant so
// the pin can be mutation-proved.
//
// WHY this is a script and not a one-shot edit: another process keeps
// rewriting src/panels/GearOptimizerPanel.mjs from a stale buffer, which
// silently reverts a direct edit. This re-applies the hunks idempotently and
// exits non-zero when the target text is not what it expects, so a drifted file
// is reported instead of being rewritten blindly.
//
// FIX 1 — the sibling answer: in `_tablePackItems`, mode 'recommended' used to
// drop `reuse` entirely and name the NOT-IN-CLOSET catalog pick, while the
// matrix cell (`_cellHtml`) keeps the same reuse as a dashed chip and the Gear
// Pack shows the user's own item. Same weather, two answers — the reported
// Down Parka / Camp Layer drift. Pinned by
// src/panels/GearOptimizerPanel.recommended-reuse.tests.js.
//
// FIX 2 — the phantom cross-category reuse: `xReuse = _bestItem(...) || []`
// followed by `xReuse = xReuse ? [xReuse] : []` wrapped an EMPTY ARRAY (which
// is truthy) into `xReuse`, so the cell drew a blank reuse chip
// (`data-chip-id="undefined"`, tooltip "no Sleep > undefined") and counted the
// layer as COVERED by nothing. Surfaced by the sibling reader in
// scripts/audit-gear-parity.mjs.
import { readFileSync, writeFileSync } from 'node:fs';

const PATH = 'src/panels/GearOptimizerPanel.mjs';
const src = readFileSync(PATH, 'utf8');

const OLD_BRANCH = `      var sugArr = cellR.sugs;
      // Recommended: ONE closet item per layer (same _bestItem + collapse
      // as the matrix cells / compact rows — pack summary must not stack a
      // hit beside a reuse of the same layer, nor double-count two shirts).
      // Priority: hit > same-category reuse > cross-category sleep reuse.
      if (mode === 'recommended') {
        var bestHitP = _bestItem(hits);
        hits = bestHitP ? [bestHitP] : [];
        // Recommended is a direct-hit + suggestion projection; it never adds
        // a same-category or cross-category reuse. Ultralight owns reuse.
        reuse = [];
        xReuse = [];
      }`;

const NEW_BRANCH = `      var sugArr = cellR.sugs;
      var reuseBlockP = false;
      // Recommended: ONE closet item per layer (same _bestItem + collapse
      // as the matrix cells / compact rows — pack summary must not stack a
      // hit beside a reuse of the same layer, nor double-count two shirts).
      // Priority: hit > same-category reuse > cross-category sleep reuse.
      if (mode === 'recommended') {
        var bestHitP = _bestItem(hits);
        hits = bestHitP ? [bestHitP] : [];
        // Recommended KEEPS its ONE reuse — the same-activity off-band pick
        // the matrix cell draws as a dashed chip (see \`_cellHtml\`), the one
        // the requirement scope admits for a REQUIRED layer and that BLOCKS
        // the catalog suggestion while it is safe. Dropping it here is how
        // THIS projection (the rail badge + weight, the Pack Summary and the
        // compare column all read it) named the NOT-IN-CLOSET catalog pick
        // for a layer the user's own closet answers: the Gear Pack showed the
        // owned Down Parka for the Camp Layer while the simulator reported
        // "Light Fleece / Grid Layer" — one weather, two answers.
        //
        // \`xReuse\` stays Ultralight-only — borrowing another category's
        // clothing is a weight-first decision, not a Recommended one.
        //
        // The reuse RULE lives with the LIVE \`_mode\` (\`_reuseInfo\` reads it),
        // so a projected mode — the Ultralight ⇄ Recommended comparison asks
        // for a strategy that is not the live one — borrows a reuse only when
        // the live run computed it under these same semantics.
        var bestReuseP = (mode === _mode) ? _bestItem(reuse) : null;
        reuse = bestReuseP ? [bestReuseP] : [];
        reuseBlockP = reuse.length > 0 && !cellR.reuseRisky;
        xReuse = [];
      }`;

const OLD_ADD = `        if (mode === 'recommended') {
          // Purchase suggestions fill a layer only when no direct hit exists.
          if (!hits.length) for (var s2 = 0; s2 < sugArr.length; s2++) add(sugArr[s2]);
        }`;

const NEW_ADD = `        if (mode === 'recommended') {
          // The cell's own order for a gap (see the recommended branch of
          // \`_cellHtml\`): the user's own off-band item for this REQUIRED layer
          // first, then — only when that reuse is RISKY, and so may
          // underperform — the catalog's purchase advice. A SAFE reuse is the
          // better answer and blocks the suggestion there, so it must not be
          // outranked by a NOT-IN-CLOSET chip here either.
          if (!hits.length) {
            if (reuse.length) add(reuse[0]);
            if (!reuseBlockP) for (var s2 = 0; s2 < sugArr.length; s2++) add(sugArr[s2]);
          }
        }`;

const OLD_XREUSE = `    var xReuse = [];
    if (catKey === 'Sleep' && _mode === 'ultralight' && !hits.length && scopeAdmits) {
      xReuse = _bestItem(_sleepReuseCandidates(catKey, layer, tempKey,
        _searchFiltered(CATS['Clothing'] ? CATS['Clothing'].items : []))) || [];
      xReuse = xReuse ? [xReuse] : [];
    }`;

const NEW_XREUSE = `    var xReuse = [];
    if (catKey === 'Sleep' && _mode === 'ultralight' && !hits.length && scopeAdmits) {
      // \`_bestItem\` answers null when the closet has no candidate, and an
      // empty ARRAY is TRUTHY — so wrapping its result unconditionally put
      // \`[]\` INSIDE \`xReuse\`. The cell then drew a phantom reuse chip with no
      // name and no weight (\`data-chip-id="undefined"\`, tooltip "no Sleep >
      // undefined"), and because \`covered\` counts \`xReuse.length\` the required
      // layer looked met by nothing (measured: Ultralight · Sleep · -2 °C ·
      // overnight — \`npm run audit:gear-parity\` reads every owned chip, which is
      // how it surfaced).
      var bestX = _bestItem(_sleepReuseCandidates(catKey, layer, tempKey,
        _searchFiltered(CATS['Clothing'] ? CATS['Clothing'].items : [])));
      xReuse = bestX ? [bestX] : [];
    }`;

const FIX1 = [
  [OLD_BRANCH, NEW_BRANCH, 'recommended branch'],
  [OLD_ADD, NEW_ADD, 'gap fill'],
];
const FIX2 = [[OLD_XREUSE, NEW_XREUSE, 'the phantom xReuse wrap']];

/** Invert a fix's hunks, refusing when a hunk is not there to invert. */
function invert(source, hunks) {
  let out = source;
  for (const [oldText, newText, label] of hunks) {
    if (!out.includes(newText)) {
      console.error('MISS: ' + label + ' is not applied — refusing to build from it.');
      process.exit(2);
    }
    out = out.replace(newText, oldText);
  }
  return out;
}

/** Apply a fix's hunks, skipping the ones already applied. */
function apply(source, hunks) {
  let out = source;
  let applied = 0;
  for (const [oldText, newText, label] of hunks) {
    if (out.includes(newText)) continue;
    if (!out.includes(oldText)) {
      console.error('MISS: ' + label + ' — the source no longer matches; refusing to guess.');
      process.exit(2);
    }
    out = out.replace(oldText, newText);
    applied++;
  }
  return { out, applied };
}

// `--mutant <out>` writes a copy with FIX 1 inverted, so the shipped pin must
// FAIL against it. A pin that cannot fail is not a pin.
const mutantAt = process.argv.indexOf('--mutant');
if (mutantAt !== -1) {
  const out = process.argv[mutantAt + 1];
  if (!out) { console.error('--mutant needs an output path'); process.exit(2); }
  writeFileSync(out, invert(src, FIX1));
  console.log('wrote pre-fix mutant: ' + out);
  process.exit(0);
}

const one = apply(src, FIX1);
const two = apply(one.out, FIX2);
console.log('fix 1 (sibling answer): ' + (one.applied ? 'applied ' + one.applied + ' hunk(s)' : 'already in place'));
console.log('fix 2 (phantom xReuse): ' + (two.applied ? 'applied ' + two.applied + ' hunk(s)' : 'already in place'));
if (one.applied || two.applied) {
  writeFileSync(PATH, two.out);
  console.log('wrote ' + PATH);
} else {
  console.log('nothing to apply');
}
