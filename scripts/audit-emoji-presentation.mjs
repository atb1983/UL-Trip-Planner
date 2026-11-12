#!/usr/bin/env node
/**
 * scripts/audit-emoji-presentation.mjs
 * ------------------------------------
 * Blocks the "pictograph renders as a boxed hex code" bug class.
 *
 * WHY THIS EXISTS
 * A user reported the delete button drawing a strange boxed glyph instead of
 * the wastebasket, and said they saw it "a lot across the app". The glyph in
 * the screenshot was the two-line hex box that macOS/Windows draw for a
 * codepoint NO font on the machine can render — the OS's last-resort glyph.
 *
 * The cause is a Unicode detail, not a font bug: several pictographs are
 * Emoji_Presentation=No ("text-default"), so U+1F5D1 WASTEBASKET BARE asks the
 * engine for a TEXT glyph. Nothing in a normal text font carries that glyph
 * (title fonts cover letters, not bins), so the engine walks its whole fallback
 * chain and lands on the last-resort box. Appending U+FE0F VARIATION SELECTOR-16
 * — `'🗑️'` — changes the request to emoji presentation, which resolves to the
 * platform emoji font, and every platform that ships emoji has a wastebasket.
 *
 * This codebase already knows the rule: 200+ places write the selector. What it
 * had also accumulated was ~25 bare leftovers spread over 13 files (delete
 * buttons in Crew/Gear Closet/Profile/Notification Feed, the trip-discard menu
 * item, weather/terrain icons, a couple of toasts) — which is why the report was
 * "a lot across the app" rather than one bad button.
 *
 * WHAT IT CHECKS
 *   1. The selector set is DERIVED from the codebase itself: any codepoint the
 *      shipped code writes with U+FE0F somewhere is a codepoint this repo has
 *      decided needs it. Every other shipped occurrence of that codepoint must
 *      carry the selector too. Self-maintaining — add one `⛺️` and bare `⛺`
 *      usage becomes a finding.
 *   2. The rule is scoped to the PICTOGRAPHIC ranges (U+1F000+). For the symbol
 *      blocks (⚠ ⚙ ✈ ♻ ⏱ …) every platform ships a text glyph, the glyph often
 *      inherits the CSS colour of its container, and leaving them as text is a
 *      deliberate choice — so those are reported as warnings, never findings.
 *   3. Icon positions must not be a pictograph AT ALL. Rule 1 makes a glyph
 *      resolvable on this machine; it does not make it resolvable everywhere,
 *      and a text-default codepoint (see TEXT_DEFAULT_PICTOGRAPHS) still asks
 *      the font stack for a glyph no text font carries. Chrome — a control's
 *      own icon, a stat label's leading icon, an empty-state illustration —
 *      therefore draws inline SVG (`UL_ICONS.svg*`, `class="ul-ico-svg"`),
 *      which no font stack can substitute. This rule fires on the emoji sitting
 *      alone between `>` and `<` (an element's whole content), which is exactly
 *      the icon position; a glyph inside copy a user *reads* (a dictionary
 *      value like '🗑️ Clear route') is copy, not chrome, and stays in scope for
 *      rule 1 only. It is two-tier, deliberately: the MIGRATED_TO_SVG families
 *      (bins, eyes, thermometer, weather, mountain/camp/beach, map) are
 *      findings — that work is done and must not regress — while the remaining
 *      text-default glyphs (calendar, tag, shield, printer …) are reported as
 *      warnings with their file:line, so the debt is visible and shrinking
 *      instead of either ignored or blocked.
 *   4. The gate proves it is reading the tree: an empty/shrunken harvest, a
 *      collapsed selector set, or a tree with no inline-SVG chrome at all
 *      fails loudly instead of reporting a green zero-finding pass over nothing.
 *
 * LIMITS (documented, not hidden)
 *   • Comments are stripped before scanning (an explanatory `// bare 🗑` is
 *     prose, not shipped copy) and `*.tests.js` is skipped, so fixtures can
 *     still spell out the bare codepoint on purpose.
 *   • Only literal glyphs and `\uXXXX` / `\u{D83D}\u{DDD1}` escapes are seen. A
 *     codepoint assembled at runtime (`String.fromCodePoint(0x1F5D1)`) is out of
 *     scope for a source audit.
 *
 * Usage:  node scripts/audit-emoji-presentation.mjs   (exits 1 on any finding)
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');

/**
 * The gate owns the shipped app tree — the code whose strings a user reads.
 * Everything else is out on purpose: `scripts/` holds codepoint allowlists
 * (`'\uD83D\uDDFA'` in a comparison set is a table entry, never something drawn)
 * and this gate's own messages; `docs/`/`proposal/`/`doc/` are prose and
 * generated docs; `e2e/` specs and `*.tests.js` are fixtures that spell bare
 * glyphs deliberately; `desktop/`, `mobile/`, `public/` carry their own trees.
 */
export const APP_ROOTS = ['src', 'js', 'Utils', 'server'];

const VS16 = 0xFE0F;

/** Pictographic blocks: no ordinary text font carries these glyphs. */
export const PICTOGRAPH_MIN = 0x1F000;

/**
 * The derived selector set has to look like a real answer. The repo ships
 * hundreds of selected pictographs; anything near zero means the scan read
 * nothing (the failure mode the [hidden] gate shipped with once already).
 */
const MIN_SELECTED_CODEPOINTS = 10;
const MIN_SCANNED_FILES = 200;

/**
 * Inline-SVG chrome icons the harvest must contain for rule 3 to mean anything.
 * The app swapped ~90 glyph icons for `<svg class="ul-ico-svg">`; a handful is
 * a broken scan, zero is a broken rule.
 */
const MIN_INLINE_ICON_SVGS = 15;

/** `UL_ICONS.svg*` references the harvest must contain (same reasoning). */
const MIN_ICON_SCAFFOLDS = 40;

/**
 * The text-default families this app has already migrated to inline SVG. Their
 * icon positions are a FINDING; every other text-default glyph is a warning.
 * Keep in step with `UL_ICONS` in `src/utils/UiKit.html`.
 */
export const MIGRATED_TO_SVG = [
  [0x26F0, 0x26F0], // ⛰ mountain
  [0x1F321, 0x1F32C], // 🌡 thermometer … 🌬 wind face (weather)
  [0x1F3D4, 0x1F3D6], // 🏔 mountain, 🏕 camp, 🏖 beach
  [0x1F441, 0x1F441], // 👁 eye
  [0x1F5D1, 0x1F5D1], // 🗑 wastebasket
  [0x1F5FA, 0x1F5FA], // 🗺 world map
];

/**
 * Codepoints Unicode marks Emoji_Presentation=No inside the pictographic
 * blocks: their BARE form asks for a TEXT glyph, and no ordinary text font
 * carries one — the platform then answers with the boxed hex code the user
 * reported as "a weird icon". U+FE0F fixes the presentation on a machine that
 * has an emoji font (rule 1); using inline SVG fixes it on any machine (rule
 * 3). Derived from emoji-data.txt (Emoji_Presentation=No), listed here as
 * ranges so a future swap can see the family it belongs to.
 */
export const TEXT_DEFAULT_PICTOGRAPHS = [
  [0x26F0, 0x26F0], // ⛰ mountain
  [0x1F321, 0x1F32C], // 🌡 thermometer … 🌬 wind face
  [0x1F336, 0x1F336], // 🌶 hot pepper
  [0x1F37D, 0x1F37D], // 🍽 fork and knife with plate
  [0x1F396, 0x1F397], // 🎖 military medal, 🎗 reminder ribbon
  [0x1F399, 0x1F39B], // 🎙 studio microphone … 🎛 control knobs
  [0x1F39E, 0x1F39F], // 🎞 film frames, 🎟 admission tickets
  [0x1F3CB, 0x1F3CE], // 🏋 weight lifter … 🏎 racing car
  [0x1F3D4, 0x1F3DF], // 🏔 mountain … 🏟 stadium (incl. 🏕 camp, 🏖 beach)
  [0x1F3F3, 0x1F3F3], // 🏳 white flag
  [0x1F3F5, 0x1F3F5], // 🏵 rosette
  [0x1F3F7, 0x1F3F7], // 🏷 label
  [0x1F43F, 0x1F43F], // 🐿 chipmunk
  [0x1F441, 0x1F441], // 👁 eye
  [0x1F4FD, 0x1F4FD], // 📽 film projector
  [0x1F549, 0x1F54A], // 🕉 om, 🕊 dove
  [0x1F56F, 0x1F570], // 🕯 candle, 🕰 mantelpiece clock
  [0x1F573, 0x1F579], // 🕳 hole … 🕹 joystick
  [0x1F587, 0x1F587], // 🖇 linked paperclips
  [0x1F58A, 0x1F58D], // 🖊 pen … 🖍 crayon
  [0x1F590, 0x1F590], // 🖐 hand with fingers splayed
  [0x1F5A5, 0x1F5A5], // 🖥 desktop computer
  [0x1F5A8, 0x1F5A8], // 🖨 printer
  [0x1F5B1, 0x1F5B2], // 🖱 computer mouse, 🖲 trackball
  [0x1F5BC, 0x1F5BC], // 🖼 framed picture
  [0x1F5C2, 0x1F5C4], // 🗂 card index dividers … 🗄 file cabinet
  [0x1F5D1, 0x1F5D3], // 🗑 wastebasket, 🗒 spiral notepad, 🗓 spiral calendar
  [0x1F5DC, 0x1F5DE], // 🗜 compression, 🗝 old key, 🗞 rolled-up newspaper
  [0x1F5E1, 0x1F5E1], // 🗡 dagger
  [0x1F5E3, 0x1F5E3], // 🗣 speaking head
  [0x1F5E8, 0x1F5E8], // 🗨 left speech bubble
  [0x1F5EF, 0x1F5EF], // 🗯 right anger bubble
  [0x1F5F3, 0x1F5F3], // 🗳 ballot box with ballot
  [0x1F5FA, 0x1F5FA], // 🗺 world map
  [0x1F6CB, 0x1F6CB], // 🛋 couch and lamp
  [0x1F6CD, 0x1F6CF], // 🛍 shopping bags … 🛏 bed
  [0x1F6E0, 0x1F6E5], // 🛠 hammer and wrench … 🛥 motor boat
  [0x1F6E9, 0x1F6E9], // 🛩 small airplane
  [0x1F6F0, 0x1F6F0], // 🛰 satellite
  [0x1F6F3, 0x1F6F3], // 🛳 passenger ship
];

/** Is this codepoint one of the text-default pictographs? */
export function isTextDefaultPictograph(cp) {
  return TEXT_DEFAULT_PICTOGRAPHS.some(([lo, hi]) => cp >= lo && cp <= hi);
}

/** Has this codepoint's icon position already been migrated to inline SVG? */
export function isMigratedIcon(cp) {
  return MIGRATED_TO_SVG.some(([lo, hi]) => cp >= lo && cp <= hi);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    // Dot-entries are scratch/local state (`.freebuff`, `.env`), never shipped.
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (statSync(full).isFile()) out.push(full);
  }
  return out;
}

const LANG = /\.(mjs|js|html)$/;

/** Every shipped source file the gate reads (tests excluded on purpose). */
export function collectSources(root = projectRoot) {
  const files = [];
  for (const appRoot of APP_ROOTS) {
    const dir = join(root, appRoot);
    try {
      if (statSync(dir).isDirectory()) walk(dir, files);
    } catch {
      /* missing app root: the blindness floor catches a broken harvest */
    }
  }
  return files
    .filter((f) => LANG.test(f))
    .map((f) => relative(root, f).split('\\').join('/'))
    .filter((rel) => !/\.tests\./.test(rel) && !/\.spec\./.test(rel))
    .sort();
}

/**
 * Blank out comments while preserving line breaks and column positions, so
 * every reported line/column still points at the real file. Handles JS line and
 * block comments plus HTML comments.
 */
export function stripComments(text, isHtml) {
  let out = '';
  let i = 0;
  let inBlock = false;
  while (i < text.length) {
    const two = text.slice(i, i + 2);
    const four = text.slice(i, i + 4);
    if (inBlock) {
      if (two === '*/') { inBlock = false; out += '  '; i += 2; continue; }
      out += text[i] === '\n' ? '\n' : ' ';
      i++;
      continue;
    }
    if (two === '/*') { inBlock = true; out += '  '; i += 2; continue; }
    if (isHtml && four === '<!--') {
      const end = text.indexOf('-->', i);
      const stop = end === -1 ? text.length : end + 3;
      for (let k = i; k < stop; k++) out += text[k] === '\n' ? '\n' : ' ';
      i = stop;
      continue;
    }
    if (two === '//') {
      while (i < text.length && text[i] !== '\n') { out += ' '; i++; }
      continue;
    }
    out += text[i];
    i++;
  }
  return out;
}

/**
 * Decode JavaScript `\uXXXX` and `\u{...}` escapes so both spellings of a
 * pictograph are classified the same way (the icon registry uses escapes, the
 * panels mostly use literals). Decoding shifts columns within a line, which is
 * harmless: the gate reports the LINE, and newlines are never consumed. A
 * surrogate pair written as `\uD83D\uDDD1\uFE0F` therefore decodes to the
 * pictograph followed by the selector — the same shape as a literal `🗑️`.
 */
export function decodeEscapes(text) {
  return text
    .replace(/\\u\{([0-9a-fA-F]+)\}/g, (m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (m, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

/**
 * Blank out regular-expression literals. A pictograph inside `/\uD83C\uDF24/`
 * is being MATCHED against stored icon data, not drawn — and such a pattern must
 * stay bare, because it has to keep matching icons that carry no selector.
 * Uses the standard "a `/` starts a regex unless the previous meaningful
 * character can end an expression" heuristic.
 */
export function stripRegexLiterals(text) {
  const ANYTHING_ENDS_EXPR = /[)\]}\w$'"`]/;
  const out = [];
  let lastMeaningful = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch !== '/') {
      out.push(ch);
      if (!/\s/.test(ch)) lastMeaningful = ch;
      i++;
      continue;
    }
    if (lastMeaningful && ANYTHING_ENDS_EXPR.test(lastMeaningful)) {
      out.push('/');
      lastMeaningful = '/';
      i++;
      continue;
    }
    let j = i + 1;
    let closed = -1;
    let inClass = false;
    while (j < text.length && text[j] !== '\n') {
      if (text[j] === '\\') { j += 2; continue; }
      if (text[j] === '[') inClass = true;
      else if (text[j] === ']') inClass = false;
      else if (text[j] === '/' && !inClass) { closed = j; break; }
      j++;
    }
    if (closed === -1) { out.push('/'); lastMeaningful = '/'; i++; continue; }
    // Blank the pattern (and any flags after it stay put) so pictographs that
    // are compared rather than drawn are out of scope.
    for (let k = i; k <= closed; k++) out.push(text[k] === '\n' ? '\n' : ' ');
    lastMeaningful = '/';
    i = closed + 1;
    while (i < text.length && /[a-z]/.test(text[i])) { out.push(text[i]); i++; }
  }
  return out.join('');
}

/**
 * Scan one source file for pictograph occurrences. Returns
 * `{ cp, ch, selected, line }[]`, where `selected` says whether the occurrence
 * is followed by U+FE0F.
 */
export function scanSource(text, { isHtml = false } = {}) {
  const clean = stripRegexLiterals(decodeEscapes(stripComments(text, isHtml)));
  const hits = [];
  for (let i = 0; i < clean.length; i++) {
    const cp = clean.codePointAt(i);
    if (cp === VS16) continue;
    const ch = String.fromCodePoint(cp);
    const next = clean.codePointAt(i + ch.length);
    // Everything above the typographic blocks is recorded, so the audit can
    // also report the symbol-block occurrences it deliberately does not fail on.
    if (cp >= 0x2000) {
      hits.push({
        cp,
        ch,
        selected: next === VS16,
        line: clean.slice(0, i).split('\n').length,
      });
    }
    if (cp >= 0x10000) i++;
  }
  return hits;
}

/**
 * Rule 4: an ORPHAN U+FE0F — a variation selector that follows no pictograph.
 *
 * It selects the presentation of a character that is not there, so it renders
 * nothing and announces nothing… except in a name: one shipped straight after
 * an inline `<svg>` in the Active Trip stepper, whose span is not aria-hidden,
 * and was read out as a leading empty glyph on every announcement of that
 * button ("️ 01 Brief Review hazards").
 *
 * This loop used to `continue` on VS16 and therefore could not see this class
 * at all — and the measured consequence was that the U+26C5 warning family read
 * 0 both with and without the offending character, so "the audit did not
 * complain" was true and useless. A legitimate selector always follows a
 * pictograph, which is the same pairing rule 1 already uses (`selected` when the
 * NEXT codepoint is VS16), so "previous codepoint below U+2000" is the orphan
 * test and nothing else has to be classified.
 *
 * Comments are stripped first, so a selector inside a comment is invisible here
 * exactly as it is to the rendering — the sibling gap (a backtick inside an HTML
 * comment inside a `<script>`) belongs to `check:html-scripts`, and the two are
 * recorded together in the audit doc.
 *
 * @returns {Array<{line: number, after: string}>} orphan selectors, in order
 */
export function findOrphanSelectors(text, { isHtml = false } = {}) {
  const clean = stripRegexLiterals(decodeEscapes(stripComments(text, isHtml)));
  const orphans = [];
  let prevCp = -1;
  for (let i = 0; i < clean.length; i++) {
    const cp = clean.codePointAt(i);
    if (cp === VS16) {
      if (prevCp < 0x2000) {
        orphans.push({
          line: clean.slice(0, i).split('\n').length,
          after: prevCp < 0 ? '(nothing)' : `U+${prevCp.toString(16).toUpperCase()}`,
        });
      }
      prevCp = cp;
      continue;
    }
    if (cp >= 0x10000) i++;
    prevCp = cp;
  }
  return orphans;
}

/**
 * Selectors allowed to force `font-variant-emoji: text`.
 *
 * Text presentation is a request for a TEXT glyph, so it is only safe where the
 * character actually has one. A typographic arrow (`↻`, `→`) does; it is not an
 * emoji at all, so the declaration just stops an engine from swapping it for
 * one. Everything else in an icon slot is an EMOJI-ONLY codepoint (U+1F680
 * ROCKET, U+1F4C5 CALENDAR, U+23F0 ALARM CLOCK · Emoji_Presentation=Yes): no
 * font on the machine carries a text glyph, and the platform answers with the
 * two-line boxed hex code the user reported — the same box, reached from the
 * other direction. Quiet an emoji with `filter: grayscale(1)` instead, which
 * mutes the colour sticker without changing which glyph is requested.
 */
export const TEXT_PRESENTATION_ALLOWED = ['.td-suggested-refresh-ico'];

/**
 * Rule 5: a `font-variant-emoji: text` declaration outside the allowlist.
 *
 * This is the inverse of rule 1: rule 1 stops a text-default pictograph from
 * being asked for as TEXT, this stops an emoji-only pictograph from being asked
 * for as TEXT. Both end in the same boxed hex glyph. Returns
 * `{ line, selector }[]`; comments are stripped first, so a prose mention of the
 * property is not a finding.
 */
export function findForcedTextPresentation(text, { isHtml = false } = {}) {
  const clean = stripComments(text, isHtml);
  const out = [];
  const re = /font-variant-emoji\s*:\s*text\b/g;
  let m;
  while ((m = re.exec(clean))) {
    const line = clean.slice(0, m.index).split('\n').length;
    const brace = clean.lastIndexOf('{', m.index);
    let selector = '(unknown) ';
    if (brace !== -1) {
      const boundary = Math.max(
        clean.lastIndexOf('}', brace - 1),
        clean.lastIndexOf(';', brace - 1)
      );
      selector = clean.slice(boundary + 1, brace).trim().split('\n').pop().trim();
    }
    if (TEXT_PRESENTATION_ALLOWED.some((allowed) => selector.indexOf(allowed) !== -1)) continue;
    out.push({ line, selector });
  }
  return out;
}

/**
 * Rule 3: a text-default pictograph standing alone between `>` and `<` is an
 * icon position — it must be inline SVG, not a font glyph. Returns
 * `{ findings, inlineIconCount }`; the count is the blindness floor's evidence
 * that this rule is looking at a tree that actually ships SVG chrome.
 */
export function chromeIconProblems(sources, opts = {}) {
  const findings = [];
  const warnings = [];
  let inlineIconCount = 0;
  let scaffoldCount = 0;
  for (const { file, text } of sources) {
    const clean = stripRegexLiterals(decodeEscapes(stripComments(text, { isHtml: /\.html$/.test(file) })));
    inlineIconCount += (clean.match(/ul-ico-svg/g) || []).length;
    scaffoldCount += (clean.match(/UL_ICONS \|\| \{\}\)\.svg[A-Za-z]+/g) || []).length;
    for (let i = 0; i < clean.length; i++) {
      const cp = clean.codePointAt(i);
      if (cp < 0x2000 || !isTextDefaultPictograph(cp)) continue;
      const ch = String.fromCodePoint(cp);
      if (cp >= 0x10000) i++;
      // the element's whole content: whitespace, then `>` on one side and `<`
      // on the other. That is the icon slot; a glyph inside copy has letters
      // around it and is out of scope (rule 1 still covers its presentation).
      let a = i - ch.length;
      while (a >= 0 && /\s/.test(clean[a])) a--;
      let b = i + 1;
      if (clean.codePointAt(b) === VS16) b += 1;
      while (b < clean.length && /\s/.test(clean[b])) b++;
      if (clean[a] !== '>' || clean[b] !== '<') continue;
      const where = `${file}:${clean.slice(0, i).split('\n').length}`;
      const why = `${JSON.stringify(ch)} (U+${cp.toString(16).toUpperCase()}) is an element's only content — an icon position. It is text-default, so a text font cannot draw it; use inline SVG (UL_ICONS.svg*, class="ul-ico-svg") so no font stack can answer with a box.`;
      if (isMigratedIcon(cp)) findings.push({ kind: 'chrome-icon-emoji', message: `${where}: ${why}` });
      else warnings.push(`${where}: ${why} Not migrated yet (nothing blocks it) — swap it for an inline SVG when you touch this surface.`);
    }
  }
  const minSvgs = opts.minInlineIconSvgs === undefined ? MIN_INLINE_ICON_SVGS : opts.minInlineIconSvgs;
  const minScaffolds = opts.minIconScaffolds === undefined ? MIN_ICON_SCAFFOLDS : opts.minIconScaffolds;
  if (inlineIconCount < minSvgs || scaffoldCount < minScaffolds) {
    findings.push({
      kind: 'gate-blind',
      message: `the tree holds ${inlineIconCount} inline-SVG chrome icon(s) and ${scaffoldCount} UL_ICONS.svg* icon reference(s) (expected >= ${minSvgs} and >= ${minScaffolds}) — either the icon migration is gone or this scan is not reading the sources.`,
    });
  }
  return { findings, warnings, inlineIconCount, scaffoldCount };
}

/**
 * The audit's verdict over a set of sources.
 * `sources` = `{ file, text }[]` (shipped code, tests already excluded).
 * `opts.minFiles` / `opts.minSelectedCodepoints` / `opts.minInlineIconSvgs` are
 * the blindness floors; they default to the real repo's numbers and are lowered
 * only by synthetic fixtures.
 */
export function emojiPresentationProblems(sources, opts = {}) {
  const minFiles = opts.minFiles === undefined ? MIN_SCANNED_FILES : opts.minFiles;
  const minSelected = opts.minSelectedCodepoints === undefined
    ? MIN_SELECTED_CODEPOINTS : opts.minSelectedCodepoints;
  const findings = [];
  const warnings = [];

  const occurrenceList = sources.map(({ file, text }) => ({
    file,
    hits: scanSource(text, { isHtml: /\.html$/.test(file) }),
  }));

  // ── the derived set: codepoints this codebase selects on purpose ────────
  const selected = new Map(); // codepoint -> { ch, file, line }
  for (const { file, hits } of occurrenceList) {
    for (const hit of hits) {
      if (hit.selected && !selected.has(hit.cp)) {
        selected.set(hit.cp, { ch: hit.ch, file, line: hit.line });
      }
    }
  }

  // ── the gate must be reading the tree ──────────────────────────────────
  if (sources.length < minFiles) {
    findings.push({
      kind: 'gate-blind',
      message: `only ${sources.length} shipped source file(s) scanned (expected >= ${minFiles}) — the harvest is wrong, not the tree.`,
    });
  }
  const pictographicSelected = [...selected.keys()].filter((cp) => cp >= PICTOGRAPH_MIN);
  if (pictographicSelected.length < minSelected) {
    findings.push({
      kind: 'gate-blind',
      message: `the derived U+FE0F set holds ${pictographicSelected.length} pictographic codepoint(s) (expected >= ${minSelected}) — the scan is not seeing the codebase's selected emoji.`,
    });
  }

  // ── icon positions must be SVG, not a font glyph (rule 3) ──────────────
  const chrome = chromeIconProblems(sources, opts);
  findings.push(...chrome.findings);
  warnings.push(...chrome.warnings);

  // ── a U+FE0F that follows no pictograph is a no-op (rule 4) ────────────
  for (const { file, text } of sources) {
    for (const orphan of findOrphanSelectors(text, { isHtml: /\.html$/.test(file) })) {
      findings.push({
        kind: 'orphan-selector',
        message: `${file}:${orphan.line}: a U+FE0F variation selector follows ${orphan.after}, not a pictograph — `
          + `it selects the presentation of a character that is not there. In rendered copy it is invisible; in an `
          + `accessible name (a slot that is not aria-hidden) it is announced as an empty glyph. Delete it, or put it `
          + `on the pictograph it belongs to.`,
      });
    }
  }

  // ── forcing TEXT presentation on an emoji is a box generator (rule 5) ──
  for (const { file, text } of sources) {
    for (const hit of findForcedTextPresentation(text, { isHtml: /\.html$/.test(file) })) {
      findings.push({
        kind: 'forced-text-emoji',
        message: `${file}:${hit.line}: \`font-variant-emoji: text\` on ${JSON.stringify(hit.selector)} asks the font stack for a TEXT glyph. `
          + 'Emoji-only codepoints have no text glyph, so the platform draws the boxed hex code instead (user-reported). '
          + 'Quiet the glyph with `filter: grayscale(1)` — or use inline SVG — and keep text presentation only for typographic characters, '
          + `as ${TEXT_PRESENTATION_ALLOWED.join(', ')} does.`,
      });
    }
  }

  // ── bare occurrences of a deliberately-selected codepoint ──────────────
  for (const { file, hits } of occurrenceList) {
    for (const hit of hits) {
      if (hit.selected || !selected.has(hit.cp)) continue;
      const first = selected.get(hit.cp);
      const where = `${file}:${hit.line}`;
      const why = `${JSON.stringify(hit.ch)} (U+${hit.cp.toString(16).toUpperCase()}) is written with U+FE0F elsewhere (${first.file}:${first.line}), so this app has decided it needs emoji presentation.`;
      const fix = 'Append U+FE0F to the literal (or `\\uFE0F` to the escape).';
      if (hit.cp >= PICTOGRAPH_MIN) {
        findings.push({
          kind: 'bare-pictograph',
          message: `${where}: ${why} Bare, it asks for a TEXT glyph that no ordinary text font carries, and the platform answers with a boxed hex code (the user-reported "weird icon"). ${fix}`,
        });
      } else {
        warnings.push(
          `${where}: ${JSON.stringify(hit.ch)} (U+${hit.cp.toString(16).toUpperCase()}) is bare while ${first.file}:${first.line} selects it. The symbol blocks ship text glyphs, so this only costs presentation — select it too if the icon must be emoji, leave it if the text glyph (which inherits the CSS colour) is deliberate.`,
        );
      }
    }
  }

  return {
    findings,
    warnings,
    selected,
    inlineIconCount: chrome.inlineIconCount,
    iconScaffoldCount: chrome.scaffoldCount,
  };
}

/** Run the audit over the real repo. */
export function auditEmojiPresentation() {
  const rels = collectSources();
  const sources = [];
  for (const rel of rels) {
    try {
      sources.push({ file: rel, text: readFileSync(join(projectRoot, rel), 'utf8') });
    } catch {
      /* unreadable file: the gate-blind check covers a broken harvest */
    }
  }
  return emojiPresentationProblems(sources);
}

const IS_CLI_INVOCATION = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_CLI_INVOCATION) {
  const { findings, warnings, selected, inlineIconCount, iconScaffoldCount } = auditEmojiPresentation();
  const pictographic = [...selected.keys()].filter((cp) => cp >= PICTOGRAPH_MIN).length;
  if (findings.length === 0) {
    console.log(`\u2713 audit-emoji-presentation: every bare pictograph of a selected codepoint carries U+FE0F, and no migrated icon position ships a font glyph (${pictographic} selected pictographs tracked, ${inlineIconCount} inline-SVG chrome icons, ${iconScaffoldCount} UL_ICONS references, ${warnings.length} warning(s)).`);
    for (const w of warnings) console.log(`    [warn] ${w}`);
    process.exit(0);
  }
  console.error(`\u2717 audit-emoji-presentation: ${findings.length} finding(s):`);
  for (const f of findings) {
    console.error(`    [${f.kind}]`);
    console.error(`      ${f.message}`);
  }
  for (const w of warnings) console.error(`    [warn] ${w}`);
  process.exit(1);
}
