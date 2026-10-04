#!/usr/bin/env node
/**
 * scripts/audit-plugin-domain-gate.mjs
 * ===========================================================================
 * Finds every UI SURFACE that derives content from a plugin's domain without
 * consulting that plugin's enabled check.
 *
 * WHY THIS IS A GATE. A plugin toggle is a promise: "turn this off and its
 * capability stops showing up anywhere". The surfaces that break that promise
 * are never the plugin's own panel — a panel only mounts when the plugin is on.
 * They are the OTHER surfaces that borrow the plugin's content: an insights
 * card that prints a Starlink pass, a trip score that reads the lunar phase, a
 * gear card that reads the custom activity.
 *
 * That borrowing is exactly where the bug class lives, and the measured
 * instance is in src/views/widgets/InsightsWidget.mjs. That file carries a
 * plugin seam for every domain it borrows — `isWeatherPluginEnabled()`,
 * `isCelestialPluginEnabled()`, `isPitchPluginEnabled()` — and one call site
 * (the Starlink pass advisory) shipped without asking the celestial seam while
 * its two neighbours asked theirs. Nothing reported it: the file consulted the
 * gate, so every file-level check read clean, and the one advisory that ignored
 * the toggle kept rendering for a user who had switched the plugin off.
 *
 * WHICH IS WHY THERE ARE TWO FINDING KINDS, not one:
 *
 *   ungated-file   the surface reads a plugin's domain provider and NEVER asks
 *                  that plugin's gate anywhere. Simple, and the old defect.
 *   ungated-region the surface DOES ask the gate — but the enclosing function
 *                  that reads the provider does not. THIS IS THE STARLINK BUG.
 *                  A file-level rule cannot see it by construction: the seam's
 *                  mere existence makes the file look compliant.
 *
 * WHAT COUNTS AS "DERIVING FROM A PLUGIN'S DOMAIN". The declared
 * DOMAIN_PROVIDERS table below, and nothing inferred. A provider is a global
 * (or module path) that produces that plugin's *content*. Deriving it from the
 * catalogue instead was measured and rejected: the catalogue names each
 * plugin's own SURFACE, so "references a plugin's vocabulary" resolves to
 * `MapPanel`, `GearClosetPanel`, `openFavouriteDetail` — panel openers, which
 * InspectorSlot already gates once via `globalGetPluginForPanel`. That
 * derivation produced ~90 findings that were nearly all legitimate.
 *
 * Every provider therefore DECLARES ITS PUBLISHER, and the audit re-reads that
 * file every run: a provider whose publisher moved, vanished or was renamed
 * FAILS ("provider no longer resolves") instead of quietly matching nothing. A
 * rule table that silently stops matching is a green gate that measures
 * nothing, which is the one outcome worse than a red one.
 *
 * WHY OWNERSHIP IS NOT RE-DERIVED HERE. A plugin's own files do not need to ask
 * their own gate, so "is this file the plugin?" must be answered by the
 * DECLARED authorities, not by a path guess. Those are `surfaces.inspector[]`
 * (panels), `surfaces.widget[]` (slots) and the WidgetRegistry meta table, and
 * scripts/audit-plugin-debt.mjs already resolves exactly that from
 * fixtures/plugin-surfaces.json5. This audit IMPORTS that resolver rather than
 * keeping a second owner map that could disagree with the first.
 *
 * SCOPE, STATED RATHER THAN IMPLIED. "UI surface" means the rendering roots
 * below. src/services, src/stores, src/repositories and server/ are OUT of
 * scope by design and the list is printed on every run: a service that reads
 * five domains while computing one answer is not a surface that can show a
 * user the wrong thing, and including it would bury the panels in noise. That
 * is a real limit of this audit, not a claim that those trees are clean.
 *
 * MODE
 *   default    growth gate: fails only on a NEW (file, plugin) offender, or a
 *              known one that starts reading a provider it did not read before.
 *              Lets the debt be paid down without freezing it — the repo
 *              convention (mirrors scripts/gear-storage-ownership-baseline.json).
 *   --strict   zero tolerance. The target state; red until the debt is paid.
 *   --update   re-record the baseline, after a deliberate migration only.
 *   --json     machine-readable findings.
 */
import fs from 'node:fs';
import path from 'node:path';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveOwners, parseRegistryMetas } from './audit-plugin-debt.mjs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = path.join(PROJECT_ROOT, 'scripts', 'plugin-domain-gate-baseline.json');
const SURFACES_FIXTURE = path.join(PROJECT_ROOT, 'fixtures', 'plugin-surfaces.json5');
const META_CATALOGUE = path.join(PROJECT_ROOT, 'src', 'views', 'widgets', 'WidgetCatalogue.mjs');
const WIDGET_DIR = path.join(PROJECT_ROOT, 'src', 'views', 'widgets');

/**
 * The declared domain providers. Curated BY EVIDENCE, not by intuition: each
 * entry names the file that publishes the global, and the audit re-reads that
 * file every run (see verifyProviders). `why` is the justification a reviewer
 * reads before adding the next one — a provider with no defensible `why` does
 * not belong in the table, because an unjustified entry is an unbounded source
 * of false findings.
 *
 * Attribution notes that are NOT obvious from the names:
 *   - The lunar-phase providers are attributed to `celestial`, not to the
 *     separate `lunar` plugin. That is the app's own convention, not this
 *     audit's: the surfaces that borrow them gate on `celestial`
 *     (InsightsWidget.mjs:274 asks `isCelestialPluginEnabled()` before reading
 *     `atComputeLunarPhase`). A table that disagreed with the code's own
 *     convention would demand a gate that does not exist.
 */
export const DOMAIN_PROVIDERS = [
  {
    plugin: 'weather',
    owners: ["weather"],
    provider: 'WeatherHazards',
    publisher: 'src/services/WeatherHazards.mjs',
    why: 'The hazard/hazard-window engine. It is what turns a forecast into the "heavy rain / high gusts / freeze" advisories that non-weather surfaces print (13 readers, of which only ForecastWidget, ForecastFullWidget and ActiveTripFullWidget are weather-owned).',
  },
  {
    plugin: 'weather',
    owners: ["weather"],
    provider: 'WeatherInteractor',
    publisher: 'src/services/WeatherService.mjs',
    why: 'The live fetch seam behind every weather reading. A surface that renders weather numbers through it is rendering the weather plugin\'s domain.',
  },
  {
    plugin: 'celestial',
    owners: ["celestial"],
    provider: 'StarlinkDataService',
    publisher: 'src/services/StarlinkDataService.mjs',
    why: 'Satellite-pass data. The measured defect: InsightsWidget.mjs printed a Starlink pass advisory while its own celestial seam sat unused one block above.',
  },
  {
    plugin: 'celestial',
    owners: ['celestial', 'lunar'],
    provider: 'atComputeLunarPhase',
    publisher: 'src/views/ActiveTripView.mjs',
    why: 'The lunar phase the tree uses as its single moon-phase entry point (14 readers). Readers gate on `celestial`.',
  },
  {
    plugin: 'celestial',
    owners: ['celestial', 'lunar'],
    provider: 'LunarUtils',
    publisher: 'src/utils/LunarUtils.mjs',
    why: 'Moon illumination / phase helpers behind `atComputeLunarPhase`; same domain, same gate.',
  },
  {
    plugin: 'pitch',
    owners: ["pitch"],
    provider: 'insightsPitchScoring',
    // A MODULE provider, not a global: consumers reach it through
    // `import … from '/js/widgets/insightsPitchScoring.mjs'`, which the build
    // serves from src/views/widgets/. `kind` tells verifyProviders which
    // existence test applies — asking a module for `window.X =` would have
    // failed forever, and the first run of this floor did exactly that.
    kind: 'module',
    publisher: 'src/views/widgets/insightsPitchScoring.mjs',
    why: 'The pitch scorers, moved out of InsightsWidget so both insight surfaces share one copy. Pitch scores are the pitch plugin\'s product; InsightsWidget gates them with `isPitchPluginEnabled()`.',
  },
  {
    plugin: 'activities',
    owners: ["activities"],
    provider: 'CustomActivity',
    publisher: 'js/custom-activity.mjs',
    why: 'The one store/bridge for the user\'s custom activity (7 readers outside the activities panels: gear, history, map, route importer, designer).',
  },
  {
    plugin: 'activities',
    owners: ["activities"],
    provider: 'EffortGrade',
    publisher: 'src/services/EffortGrade.mjs',
    why: 'Owns the intensity aliases (see docs: customActivityIntensity aliases belong to EffortGrade.GRADE_ALIASES), so a surface reading it is reading the activities domain.',
  },
  {
    plugin: 'map',
    owners: ["map"],
    provider: 'RouteUiHelpers',
    publisher: 'js/route-ui-helpers.mjs',
    why: 'The coordinate-pair parser and route formatters (44 readers) — route/elevation presentation is the map plugin\'s product.',
  },
  {
    plugin: 'gearManager',
    owners: ["gearManager"],
    provider: 'GearKit',
    publisher: 'src/services/GearKit.mjs',
    why: 'The gear normalisation/lookup layer (33 readers). Gear content shown outside the gear panels is gearManager\'s domain.',
  },
  {
    plugin: 'insights',
    owners: ["insights"],
    provider: 'TripOpportunityEngine',
    publisher: 'src/services/TripOpportunityEngine.mjs',
    why: 'Opportunity/advisory scoring. Its output IS the insights plugin\'s content.',
  },
];

/**
 * Roots that RENDER. A provider read in one of these can put a disabled
 * plugin's content on screen; a read in src/services cannot, on its own.
 */
export const UI_SCAN_ROOTS = ['src/panels', 'src/views', 'src/components', 'src/controllers', 'src/onboarding', 'js'];

/** Stated, printed every run — the audit's coverage limit, not an implication. */
export const OUT_OF_SCOPE_ROOTS = ['src/services', 'src/stores', 'src/repositories', 'server'];

const SKIP_DIRS = new Set(['node_modules', '.git', 'public', 'dist', 'scripts', 'fixtures', '.freebuff', 'mobile', 'desktop']);
const SCAN_EXT = /\.(mjs|js|html)$/;
const TEST_RE = /\.tests\.[cm]?js$/;

// ---------------------------------------------------------------------------
// Code masking + region extraction
// ---------------------------------------------------------------------------

/**
 * Blank comments and string/template literals, preserving offsets and
 * newlines, and return TWO views of the same file:
 *
 *   code  comments + strings blanked — for brace matching. Matching over raw
 *         source counts braces inside strings (`'{'`), inside regexes (`/[{]/`)
 *         and inside prose comments, which is how a naive scanner loses its
 *         place and reports a function that never was. A regex literal is only
 *         a hazard where `/` opens one rather than divides, so the previous
 *         significant character decides.
 *   text  comments blanked, STRINGS KEPT — for gate detection. The evidence
 *         that a surface asks about a plugin is a string argument
 *         (`globalIsPluginEnabled('celestial')`), so a code-only view deletes
 *         the answer and reports every correctly-gated surface as an offender.
 *
 * One pass produces both, because deciding "is this `/` a comment?" requires
 * knowing whether we are already inside a string.
 */
export function maskCode(src) {
  const out = src.split('');
  // `text` blanks COMMENTS ONLY. It exists because the gate evidence lives in
  // string literals — `globalIsPluginEnabled('celestial')` — and masking strings
  // deletes the very argument the audit is looking for. Masking them turned
  // every correctly-gated surface into an offender on the first run.
  const text = src.split('');
  // `isCode[i]` is 1 where src[i] is real code (outside strings/comments) and 0
  // where it is not. Brace pairing MUST consult this rather than the masked
  // text: a string holding a lone `{` deletes one brace and pairing silently
  // shifts for the rest of the file. Measured on InsightsWidget.mjs, a string
  // containing an unbalanced brace closed fetchWeatherData's body 80 lines
  // early, so every guard above line 265 became invisible and a correctly-gated
  // weather read was reported as ungated.
  const isCode = new Uint8Array(src.length).fill(1);
  const blankCode = (i) => { isCode[i] = 0; if (out[i] !== '\n') out[i] = ' '; };
  const blankBoth = (i) => { isCode[i] = 0; if (out[i] !== '\n') { out[i] = ' '; text[i] = ' '; } };
  let i = 0;
  let prevSig = '';
  const n = src.length;
  // A hard iteration bound: every branch must advance `i`. A branch that
  // consumed nothing (an empty `${}` interpolation, whose matching brace is the
  // very next character) spins forever, and a gate that hangs is worse than one
  // that fails.
  const MAX_PASSES = n * 4 + 16;
  let passes = 0;
  while (i < n) {
    if (++passes > MAX_PASSES) throw new Error('maskCode: no forward progress (template interpolation)');
    const ch = src[i];
    const next = src[i + 1];
    if (ch === '/' && next === '/') {
      while (i < n && src[i] !== '\n') { blankBoth(i); i += 1; }
      continue;
    }
    if (ch === '/' && next === '*') {
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { blankBoth(i); i += 1; }
      blankBoth(i); blankBoth(i + 1); i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      blankCode(i); i += 1;
      while (i < n) {
        if (src[i] === '\\') { blankCode(i); blankCode(i + 1); i += 2; continue; }
        if (src[i] === quote) { blankCode(i); i += 1; break; }
        blankCode(i); i += 1;
      }
      continue;
    }
    if (ch === '`') {
      // Template literal, handled in ONE pass. The interpolation is REAL CODE
      // and its braces must pair, so `${ … }` is skipped with a local depth
      // counter rather than blanked.
      //
      // An earlier draft recursed into maskCode() for each interpolation, and
      // that is what a recursive call on the REMAINDER of the file costs: one
      // full re-mask per `${`, i.e. quadratic on a 969-line widget with dozens
      // of templates. It hung the suite rather than failing it. STATED LIMIT:
      // a comment inside an interpolation is treated as code, so an unbalanced
      // brace in such a comment would shift pairing below it.
      blankCode(i); i += 1;
      while (i < n) {
        if (src[i] === '\\') { blankCode(i); blankCode(i + 1); i += 2; continue; }
        if (src[i] === '`') { blankCode(i); i += 1; break; }
        if (src[i] === '$' && src[i + 1] === '{') {
          i += 2;
          let depth = 1;
          while (i < n && depth > 0) {
            const c = src[i];
            if (c === '\\') { i += 2; continue; }
            if (c === '"' || c === "'") {
              const q = c; i += 1;
              while (i < n && src[i] !== q) { if (src[i] === '\\') i += 1; i += 1; }
              i += 1;
              continue;
            }
            if (c === '`') {                       // a nested template
              i += 1;
              while (i < n && src[i] !== '`') { if (src[i] === '\\') i += 1; i += 1; }
              i += 1;
              continue;
            }
            if (c === '{') depth += 1;
            else if (c === '}') { depth -= 1; if (depth === 0) { i += 1; break; } }
            i += 1;
          }
          continue;
        }
        blankCode(i); i += 1;
      }
      continue;
    }
    if (ch === '/' && (prevSig === '' || '(,=:[!&|?{};+-*%~^<>'.includes(prevSig) || /\b(return|typeof|case|in|of|new|do|else)$/.test(prevSig))) {
      let j = i + 1; let inClass = false; let closed = false;
      while (j < n) {
        const c = src[j];
        if (c === '\n') break;                 // not a regex after all
        if (c === '\\') { j += 2; continue; }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) { closed = true; break; }
        j += 1;
      }
      if (closed) {
        while (i <= j) { blankBoth(i); i += 1; }
        prevSig = '/';
        continue;
      }
    }
    if (!/\s/.test(ch)) prevSig = ch;
    i += 1;
  }
  return { code: out.join(''), text: text.join(''), isCode };
}

/**
 * Brace-matched function regions. A region is the body of a named function,
 * a named arrow/function expression, or an object/class method — the unit in
 * which "asks the gate" is meaningful. Without it the audit can only ask
 * whether the FILE asks, which the Starlink defect passes by construction.
 *
 * @returns {{ name: string, head: number, start: number, end: number }[]} innermost-last
 *   `head` is the start of the declaration, `start` the body's opening brace.
 *   A seam's NAME lives between them, so anything that blanks a seam to remove
 *   its own gate evidence must span `head`, not `start`.
 */
export function functionRegions(structure, src, isCode) {
  const header = /\b(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)?\s*\(|\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\()|(?:^|[{;,]\s*)([A-Za-z_$][\w$]*)\s*:\s*(?:async\s*)?(?:function\b|\()/g;
  const real = isCode || new Uint8Array(src.length).fill(1);
  const regions = [];
  let m;
  while ((m = header.exec(structure)) !== null) {
    const name = m[1] || m[2] || m[3] || '(anonymous)';
    // Walk from the START of the header to the body's opening brace, skipping
    // the parameter list (which may itself contain braces, e.g. a destructured
    // default). Starting after the header would begin with the parameter list's
    // CLOSING paren, driving the depth to -1 so the body's `{` is never seen at
    // depth 0 — which silently dropped `function isCelestialPluginEnabled()`
    // and its two siblings from the region list, leaving the seam bodies
    // unblanked and every celestial consumer looking compliant.
    let i = m.index;
    let paren = 0;
    let open = -1;
    const limit = Math.min(src.length, m.index + 4000);
    while (i < limit) {
      if (!real[i]) { i += 1; continue; }
      const c = src[i];
      if (c === '(' || c === '[') paren += 1;
      else if (c === ')' || c === ']') paren -= 1;
      else if (c === '{' && paren === 0) { open = i; break; }
      else if (c === ';' && paren === 0) break;   // declaration with no body
      i += 1;
    }
    if (open < 0) continue;
    // Pair on the RAW source, skipping masked positions — see braceBlocks.
    let depth = 0;
    let j = open;
    const end = Math.min(src.length, open + 200000);
    for (; j < end; j += 1) {
      if (!real[j]) continue;
      if (src[j] === '{') depth += 1;
      else if (src[j] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    if (depth !== 0) continue;   // unterminated: no region claimed, fail closed upward
    regions.push({ name, head: m.index, start: open, end: j });
  }
  return regions;
}

/** The innermost region containing `offset`, or null at file scope. */
export function innermostRegion(regions, offset) {
  let best = null;
  for (const r of regions) {
    if (offset >= r.start && offset <= r.end) {
      if (!best || (r.end - r.start) < (best.end - best.start)) best = r;
    }
  }
  return best;
}

/**
 * Every brace-matched block in the file, innermost by construction.
 *
 * This exists because FUNCTION granularity was measured and rejected: in
 * src/views/widgets/InsightsWidget.mjs the Starlink block and a perfectly
 * correct `isCelestialEnabled: isCelestialPluginEnabled()` field both live in
 * deriveAdvisories, so "does the enclosing function ask the gate?" answered YES
 * for the defective file. The mutation prover caught exactly that
 * (M0 was not detected), which is why the rule is stated at the GUARD rather
 * than at the enclosing scope.
 */
export function braceBlocks(src, isCode) {
  const stack = [];
  const blocks = [];
  const real = isCode || new Uint8Array(src.length).fill(1);
  for (let i = 0; i < src.length; i += 1) {
    if (!real[i]) continue;
    if (src[i] === '{') stack.push(i);
    else if (src[i] === '}') {
      const start = stack.pop();
      if (start !== undefined) blocks.push({ start, end: i });
    }
  }
  return blocks;
}

/**
 * The conditional expression that governs a block, or null when the block is
 * not conditional.
 *
 *   if (GATE && x) { … }   → "GATE && x"
 *   while (GATE) { … }     → "GATE"
 *   … ? GATE ? { … }       → the ternary condition, best-effort
 *   else { … }             → null  (an `else` is the ABSENCE of the guard)
 *   { … }                  → null  (a plain block)
 *
 * Matching back from `)` to its `(` is what makes this decidable rather than a
 * guess: the block's `{` is either immediately preceded by a condition's
 * closing paren or it is not, and there is no third case.
 */
export function governingCondition(masked, blockStart) {
  let j = blockStart - 1;
  while (j >= 0 && /\s/.test(masked[j])) j -= 1;
  if (j < 0) return null;
  if (masked[j] !== ')') {
    // `else {`, a plain `{`, an arrow body — none of these guard anything.
    return null;
  }
  let depth = 0;
  let k = j;
  for (; k >= 0; k -= 1) {
    if (masked[k] === ')') depth += 1;
    else if (masked[k] === '(') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  if (k < 0) return null;
  let head = k - 1;
  while (head >= 0 && /\s/.test(masked[head])) head -= 1;
  const keyword = /([A-Za-z_$][\w$]*)$/.exec(masked.slice(Math.max(0, head - 12), head + 1));
  const word = keyword ? keyword[1] : '';
  // `for (…)` and `catch (…)` are loops, not gates; `switch` does not guard
  // its body either (a case can fall through), so only if/while count.
  if (word !== 'if' && word !== 'while') return null;
  return { start: k + 1, end: j };
}

/**
 * Import-specifier spans. A module provider (`insightsPitchScoring`) is
 * necessarily named in an `import … from '/js/widgets/…'` statement, and an
 * import is a DEPENDENCY DECLARATION, not a rendered derivation: it runs
 * whatever the plugin toggle says at the point of use. Counting it as an
 * ungated derivation flagged every module consumer on every run.
 */
export function importSpans(maskedText) {
  const spans = [];
  // Bounded across newlines: the pitch import in InsightsWidget.mjs spans
  // seven lines (`import {\n a,\n b,\n} from '/js/widgets/…';`), and a
  // newline-bounded pattern missed it and reported the dependency declaration
  // as an ungated derivation. The bound stops a stray `import` word from
  // swallowing the rest of the file.
  const re = /(^|\n)[ \t]*import\b[^;]{0,4000};/g;
  let m;
  while ((m = re.exec(maskedText)) !== null) spans.push([m.index, m.index + m[0].length]);
  return spans;
}

/**
 * Is the read at `offset` protected by a gate reference?
 *
 * Two guard forms, both lexical:
 *   (a) a governing conditional whose condition names the gate — the shape the
 *       Starlink block uses, and the shape the fix restores;
 *   (b) an early exit in the enclosing block, BEFORE the read: `if (GATE) return;`
 *       The common guard-clause idiom.
 *
 * STATED LIMIT (a limit is a limit; an implied one is a claim): a guard that is
 * neither lexically enclosing nor an early exit — a boolean computed a hundred
 * lines earlier and consulted through a differently-named local, or a
 * `return`-less bail — is NOT seen as a guard, and is reported. That direction
 * is deliberate: a false finding is a comment, a missed leak is a user seeing a
 * disabled plugin's content.
 */
export function guardVerdict(blocks, conds, structure, text, offset, gateRe) {
  // The read may sit INSIDE a condition rather than inside a body:
  // `if (isCelestialPluginEnabled() && window.StarlinkDataService)`. That is
  // the guard's own availability check, and treating it as an unguarded
  // derivation reported every correctly-gated site — including the very line
  // this audit was written to protect. The condition's text is NOT inside its
  // own block, so this has to be checked against every condition in the file.
  for (const c of conds) {
    if (offset >= c.start && offset <= c.end && gateRe.test(c.text)) {
      return { guarded: true, via: 'condition-self' };
    }
  }
  const enclosing = blocks
    .filter((b) => offset >= b.start && offset <= b.end)
    .sort((a, b) => (b.end - b.start) - (a.end - a.start));   // outermost first
  for (const b of enclosing) {
    const cond = conds.find((c) => c.blockStart === b.start);
    if (cond && gateRe.test(cond.text)) return { guarded: true, via: 'condition' };
  }
  // `if (GATE) return;` / `continue;` / `throw` — the guard-clause idiom.
  //
  // The scan walks OUTWARD through the enclosing blocks, innermost first. It
  // must: in InsightsWidget the guard sits at the top of fetchWeatherData while
  // the read is deep inside a `try` block, so scanning only the innermost block
  // reported a correctly-gated weather read as ungated. An exit at the top of
  // an enclosing block genuinely guards everything after it, nested blocks
  // included, which is why outward is the truthful direction.
  const exits = /\b(?:return|continue|throw)\b/g;
  for (let b = enclosing.length - 1; b >= 0; b -= 1) {
    exits.lastIndex = enclosing[b].start;
    let m;
    while ((m = exits.exec(structure)) !== null && m.index < offset) {
      const cond = governingCondition(structure, m.index);
      if (cond && gateRe.test(text.slice(cond.start, cond.end))) return { guarded: true, via: 'early-exit' };
    }
  }
  return { guarded: false, via: 'none' };
}

// ---------------------------------------------------------------------------
// Gate detection
// ---------------------------------------------------------------------------

/**
 * Every shape the tree uses to ask "is plugin P on?". Derived from the plugin
 * id, so a new plugin is covered without editing this function:
 *   globalIsPluginEnabled('P')   the shared effective gate (PluginsManager)
 *   tdIsPluginEnabled('P')       the designer copy of it
 *   'plugin_P'                   the persisted key every private seam reads
 *   <anything>Enabled('P')       a local seam called with the id literal
 *   pluginId: 'P'                the registry meta, which gates a whole widget
 */
export function gateRefFor(pluginId) {
  const id = pluginId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const camel = pluginId.charAt(0).toUpperCase() + pluginId.slice(1);
  return new RegExp(
    "(?:global|td)?IsPluginEnabled\\(\\s*['\"]" + id + "['\"]"
    + "|\\b\\w*Enabled\\(\\s*['\"]" + id + "['\"]"
    + "|['\"`]plugin_" + id + "['\"`]"
    + "|\\bplugin_" + id + "\\b"
    + "|pluginId:\\s*['\"]" + id + "['\"]"
    // A LOCAL seam takes no id argument — `isCelestialPluginEnabled()`,
    // `_isCelestialEnabled()`, `_activitiesPluginEnabled()`. Matching only the
    // call-with-a-literal forms missed every one of them, and the gate-clause
    // idiom (`if (!isWeatherPluginEnabled()) return null;`) is the commonest
    // shape in the tree. Naming the plugin in the predicate's own identifier is
    // what makes it decidable.
    + "|\\b\\w*" + camel + "\\w*Enabled\\s*\\(",
  );
}

// ---------------------------------------------------------------------------
// Ownership (reused, never re-derived)
// ---------------------------------------------------------------------------

export function loadPluginSurfaces(file = SURFACES_FIXTURE) {
  let raw = fs.readFileSync(file, 'utf8');
  raw = raw.replace(/\/\*[\s\S]*?\*\//g, '');
  raw = raw.replace(/^\s*\/\/.*$/gm, '');
  raw = raw.replace(/,(\s*[}\]])/g, '$1');
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start < 0 || end < 0) throw new Error('plugin-surfaces.json5: no top-level [ … ] array found');
  return JSON.parse(JSON.stringify(new Function('return (' + raw.slice(start, end + 1) + ')')()));
}

/** file → owning plugin id, from the catalogue's declared authorities. */
export function resolveOwnerMap(root = PROJECT_ROOT) {
  const plugins = loadPluginSurfaces(path.join(root, 'fixtures', 'plugin-surfaces.json5'));
  const metaTable = parseRegistryMetas(
    fs.readFileSync(path.join(root, 'src', 'views', 'widgets', 'WidgetCatalogue.mjs'), 'utf8'),
  ).metas;
  return resolveOwners({ plugins, metaTable, widgetDir: path.join(root, 'src', 'views', 'widgets') });
}

// ---------------------------------------------------------------------------
// Provider verification — a moved subject fails loudly
// ---------------------------------------------------------------------------

/**
 * Re-read each provider's declared publisher. A provider whose publisher is
 * gone, or no longer publishes that global, is a FINDING, not a silent zero:
 * it means the rule table has stopped describing the tree, and every count
 * derived from it is now measuring nothing.
 */
export function verifyProviders(providers = DOMAIN_PROVIDERS, root = PROJECT_ROOT) {
  const problems = [];
  for (const p of providers) {
    const abs = path.join(root, p.publisher);
    if (!fs.existsSync(abs)) {
      problems.push({ plugin: p.plugin, provider: p.provider, reason: 'publisher missing', publisher: p.publisher });
      continue;
    }
    const src = fs.readFileSync(abs, 'utf8');
    if (p.kind === 'module') {
      if (!/^\s*export\s/m.test(src)) {
        problems.push({ plugin: p.plugin, provider: p.provider, reason: 'module publisher exports nothing', publisher: p.publisher });
      }
      continue;
    }
    const re = new RegExp('(?:window|globalThis)\\s*\\.\\s*' + p.provider.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*=[^=]');
    if (!re.test(src)) {
      problems.push({ plugin: p.plugin, provider: p.provider, reason: 'publisher no longer publishes the global', publisher: p.publisher });
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Collection
// ---------------------------------------------------------------------------

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (SCAN_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

/**
 * @returns {{ findings: object, scanned: number, skippedTests: number }}
 *   findings maps rel → { [pluginId]: { ungatedFile: {...}|null, ungatedRegions: {...} } }
 */
export function collectDomainUse({
  root = PROJECT_ROOT,
  providers = DOMAIN_PROVIDERS,
  owners = null,
  scanRoots = UI_SCAN_ROOTS,
} = {}) {
  const ownerMap = owners || resolveOwnerMap(root).owner;
  const files = [];
  for (const relRoot of scanRoots) walk(path.join(root, relRoot), files);
  files.sort();

  const findings = {};
  const consumption = Object.fromEntries(providers.map((p) => [p.provider, []]));
  let skippedTests = 0;

  for (const abs of files) {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    if (TEST_RE.test(rel)) { skippedTests += 1; continue; }
    let src;
    try { src = fs.readFileSync(abs, 'utf8'); } catch { continue; }
    const masked = maskCode(src);
    const regions = functionRegions(masked.code, src, masked.isCode);
    const blocks = braceBlocks(src, masked.isCode);
    const imports = importSpans(masked.text);
    const conds = blocks
      .map((b) => {
        const c = governingCondition(masked.code, b.start);
        return c ? { blockStart: b.start, start: c.start, end: c.end, text: masked.text.slice(c.start, c.end) } : null;
      })
      .filter(Boolean);
    // A seam's own DEFINITION is not a consultation of it. InsightsWidget
    // defines `isCelestialPluginEnabled()`, whose body necessarily reads the
    // gate, so counting that body made every file that merely OWNS a seam look
    // compliant — and a file whose only celestial use had been deleted passed.
    // Seam bodies are therefore removed before asking whether the file asks.
    const seamSpans = regions
      .filter((r) => /enabled/i.test(r.name))
      .map((r) => [r.head, r.end]);
    const inAny = (off, spans) => spans.some(([a, b]) => off >= a && off <= b);
    const withoutSeams = (re) => {
      let t = masked.text;
      for (const [a, b] of seamSpans) t = t.slice(0, a) + ' '.repeat(b - a) + t.slice(b + 1);
      return re.test(t);
    };
    const perPlugin = new Map();
    for (const entry of providers) {
      const re = new RegExp('\\b' + entry.provider.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g');
      // Reference detection runs on the TEXT view: a global's name is an
      // identifier there, and a MODULE provider's name only ever appears
      // inside the import specifier string — `from '/js/widgets/x.mjs'`. Both
      // views keep identical offsets, so the region lookup below still works.
      const hits = [];
      for (const m of masked.text.matchAll(re)) hits.push(m.index);
      // Consumption is counted BEFORE any exemption: it answers "does this
      // rule table still match the tree at all", which is a different question
      // from "is this surface in violation". A provider that every consumer
      // gates correctly is still consumed — and its absence from the findings
      // list is the gate WORKING, not the provider going stale.
      if (hits.length) consumption[entry.provider].push(rel);
      // The plugin's OWN surfaces never ask their own gate. `owners` also
      // names a sibling plugin whose surfaces legitimately share the provider —
      // the lunar plugin's own widgets read the lunar-phase providers without
      // a celestial gate, because they mount only when LUNAR is on.
      if (entry.owners.includes(ownerMap.get(rel))) continue;
      if (rel === entry.publisher) continue;                 // the provider itself
      // Import specifiers are removed BEFORE the ungated-file verdict, not only
      // inside the per-site check: a file whose only mention of a module
      // provider is its `import` was reported as an ungated-file whenever it
      // had no seam at all, which is every module consumer in the tree.
      const liveHits = hits.filter((off) => !inAny(off, imports));
      if (!liveHits.length) continue;
      const asksGate = withoutSeams(gateRefFor(entry.plugin));
      const acc = perPlugin.get(entry.plugin) || { asksGate, providers: new Set(), sites: new Map() };
      acc.asksGate = acc.asksGate || asksGate;
      acc.providers.add(entry.provider);
      if (asksGate) {
        // The file knows the rule. Now: is the READ that renders the content
        // actually protected by it? This is the finding kind the Starlink
        // defect needs, and it is stated per SITE, not per file or per
        // function — see guardVerdict for why the coarser scopes were measured
        // and rejected.
        for (const off of liveHits) {
          const verdict = guardVerdict(blocks, conds, masked.code, masked.text, off, gateRefFor(entry.plugin));
          if (verdict.guarded) continue;
          const region = innermostRegion(regions, off);
          const label = region ? region.name : '(file scope)';
          const line = masked.code.slice(0, off).split('\n').length;
          const rec = acc.sites.get(label) || { region: label, line, providers: new Set() };
          rec.line = Math.min(rec.line, line);
          rec.providers.add(entry.provider);
          acc.sites.set(label, rec);
        }
      }
      perPlugin.set(entry.plugin, acc);
    }
    if (perPlugin.size) findings[rel] = Object.fromEntries(perPlugin);
  }
  return { findings, consumption, scanned: files.length - skippedTests, skippedTests };
}

/** Flatten to a sorted, reportable list. */
export function listFindings(findings) {
  const rows = [];
  for (const [file, byPlugin] of Object.entries(findings)) {
    for (const [plugin, info] of Object.entries(byPlugin)) {
      const providers = [...info.providers].sort();
      if (!info.asksGate) {
        rows.push({ file, plugin, kind: 'ungated-file', providers, sites: [] });
      } else if (info.sites.size) {
        const sites = [...info.sites.values()]
          .map((r) => ({ region: r.region, line: r.line, providers: [...r.providers].sort() }))
          .sort((a, b) => a.line - b.line);
        rows.push({ file, plugin, kind: 'ungated-site', providers, sites });
      }
    }
  }
  return rows.sort((a, b) => a.file.localeCompare(b.file) || a.plugin.localeCompare(b.plugin) || a.kind.localeCompare(b.kind));
}

const keyOf = (r) => `${r.file}|${r.plugin}|${r.kind}`;

export function runStrictGate(rows) {
  return rows;
}

/**
 * Growth gate: a NEW (file, plugin, kind) triple, or a known offender that
 * starts reading a provider it did not read at record time. Paying a finding
 * down never fails; widening one does.
 */
export function runGrowthGate(rows, baseline) {
  const known = new Set((baseline.entries || []).map(keyOf));
  const providersByKey = new Map((baseline.entries || []).map((e) => [keyOf(e), e.providers || []]));
  const violations = [];
  for (const r of rows) {
    const k = keyOf(r);
    if (!known.has(k)) {
      violations.push({ ...r, reason: 'new offender' });
      continue;
    }
    const was = providersByKey.get(k) || [];
    const added = r.providers.filter((p) => !was.includes(p));
    if (added.length) violations.push({ ...r, providers: added, reason: 'new provider on a known offender' });
  }
  return violations;
}

// ---------------------------------------------------------------------------
// Anti-no-op floor
// ---------------------------------------------------------------------------

/**
 * The properties that make a CLEAN result meaningful. Without them a detector
 * that stopped matching anything would report a perfect tree forever:
 *
 *   - the catalogue must still resolve owners (else everything looks foreign);
 *   - every declared provider must still resolve its publisher;
 *   - the scan must actually visit surfaces;
 *   - every declared provider must be CONSUMED by at least one surface, so a
 *     provider nobody reads (renamed, or dead) fails rather than idles. This is
 *     measured from consumption, NOT from the findings list: a provider every
 *     consumer gates correctly is still consumed, and its absence from the
 *     findings is the gate working. Counting findings here made the pitch
 *     provider look stale and failed the floor on the first run;
 *   - at least `minFindings` offenders must still exist, so a detector that
 *     silently stopped reporting is a FAILURE rather than a pass.
 *
 * `floors` is injectable so the gate tests can lower it deliberately.
 */
export function checkFloors({ rows, providers, scanned, providerProblems, owners, consumption = {}, floors }) {
  const f = Object.assign({ minScanned: 100, minFindings: 1, minOwners: 20, minConsumers: 1 }, floors);
  const problems = [];
  if (scanned < f.minScanned) problems.push(`scan visited only ${scanned} surface file(s), floor is ${f.minScanned}`);
  if (owners < f.minOwners) problems.push(`catalogue resolved only ${owners} owning file(s), floor is ${f.minOwners} — the owner map has collapsed, so every surface would look foreign`);
  for (const p of providerProblems) {
    problems.push(`provider ${p.provider} (${p.plugin}): ${p.reason} — ${p.publisher}`);
  }
  for (const entry of providers) {
    const n = (consumption[entry.provider] || []).length;
    if (n < f.minConsumers) {
      problems.push(`provider ${entry.provider} (${entry.plugin}) is referenced by ${n} surface file(s), floor is ${f.minConsumers} — the rule table has stopped matching the tree`);
    }
  }
  if (rows.length < f.minFindings) {
    problems.push(`only ${rows.length} offender(s) found, floor is ${f.minFindings} — a detector that reports nothing is indistinguishable from a clean tree`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Baseline + CLI
// ---------------------------------------------------------------------------

function readBaseline() {
  if (!fs.existsSync(BASELINE_PATH)) return { version: 1, entries: [] };
  try { return JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')); } catch { return { version: 1, entries: [] }; }
}

function writeBaseline(rows) {
  const entries = rows.map((r) => ({
    file: r.file, plugin: r.plugin, kind: r.kind, providers: [...r.providers].sort(),
  }));
  fs.writeFileSync(BASELINE_PATH, JSON.stringify({
    version: 1,
    updated: new Date().toISOString(),
    note: 'UI surfaces that derive content from a plugin\'s domain without consulting that plugin\'s enabled check. '
      + 'Regenerate with `node scripts/audit-plugin-domain-gate.mjs --update` only after a deliberate migration. '
      + 'The growth gate fails on any NEW offender or any NEW provider on a listed one.',
    entries,
  }, null, 2) + '\n');
  return entries;
}

function main() {
  const argv = process.argv.slice(2);
  const providerProblems = verifyProviders();
  const { owner } = resolveOwnerMap();
  const { findings, consumption, scanned, skippedTests } = collectDomainUse({ owners: owner });
  const rows = listFindings(findings);
  const floors = checkFloors({ rows, providers: DOMAIN_PROVIDERS, scanned, providerProblems, owners: owner.size, consumption });

  if (argv.includes('--json')) {
    // --json reports the SAME verdict the gate reaches, including the exit
    // code. Reporting findings while exiting 0 is how a machine-readable mode
    // becomes a way to ask the audit questions without ever hearing its answer
    // — the mutation prover measured exactly that hole.
    const strict = argv.includes('--strict');
    const violations = strict ? runStrictGate(rows) : runGrowthGate(rows, readBaseline());
    const payload = {
      findings: rows,
      scanned,
      owners: owner.size,
      providerProblems,
      floors,
      consumption,
      strict,
      violations,
    };
    console.log(JSON.stringify(payload, null, 2));
    process.exit(floors.length || violations.length ? 1 : 0);
  }

  console.log('[audit-plugin-domain-gate] UI roots:      ' + UI_SCAN_ROOTS.join(', '));
  console.log('[audit-plugin-domain-gate] OUT of scope:  ' + OUT_OF_SCOPE_ROOTS.join(', ') + '  (stated limit, not a clean claim)');
  console.log(`[audit-plugin-domain-gate] scanned ${scanned} surface file(s) (${skippedTests} test file(s) skipped), ${owner.size} owner file(s) from the catalogue`);
  console.log(`[audit-plugin-domain-gate] providers: ${DOMAIN_PROVIDERS.length} declared across ${new Set(DOMAIN_PROVIDERS.map((p) => p.plugin)).size} plugin domain(s)`);
  console.log(`[audit-plugin-domain-gate] offenders: ${rows.length}`);
  for (const r of rows) {
    const where = r.sites.length ? `  [${r.sites.map((s) => s.region + '@L' + s.line).join(', ')}]` : '';
    console.log(`  - ${r.kind.padEnd(15)} ${r.plugin.padEnd(12)} ${r.file}  <- ${r.providers.join(', ')}${where}`);
  }

  if (floors.length) {
    console.error('');
    console.error('✗ audit-plugin-domain-gate: FLOOR VIOLATION — this result cannot be read as "clean":');
    for (const p of floors) console.error('  - ' + p);
    process.exit(1);
  }

  if (argv.includes('--update')) {
    const entries = writeBaseline(rows);
    console.log(`\n[audit-plugin-domain-gate] baseline recorded — ${entries.length} offender(s)`);
    process.exit(0);
  }

  if (argv.includes('--strict')) {
    if (rows.length) {
      console.error('');
      console.error(`✗ audit-plugin-domain-gate: ${rows.length} surface(s) derive a plugin's content without asking its enabled check.`);
      console.error('  Either gate the derivation, or — if the borrow is intended — record why in the gate\'s DOMAIN_PROVIDERS table.');
      process.exit(1);
    }
    console.log('✓ audit-plugin-domain-gate: every cross-plugin derivation consults its plugin gate');
    process.exit(0);
  }

  const violations = runGrowthGate(rows, readBaseline());
  if (violations.length) {
    console.error('');
    console.error(`✗ audit-plugin-domain-gate: ${violations.length} NEW offender(s) since the baseline:`);
    for (const v of violations) console.error(`  - ${v.file}: ${v.reason} — ${v.kind} / ${v.plugin} (${v.providers.join(', ')})`);
    process.exit(1);
  }
  console.log('✓ audit-plugin-domain-gate: no new ungated plugin derivation (baseline holds)');
  process.exit(0);
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) main();