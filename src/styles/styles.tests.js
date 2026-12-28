/**
 * styles.tests.js — canonical stylesheet cascade guards.
 * ======================================================
 * The partials in src/styles/styles/ are the CANONICAL CSS source; they are
 * concatenated into src/styles/Styles.html by scripts/rebuild-styles.mjs and
 * inlined into the app shell. Because every partial lands in one global
 * cascade, a single unscoped element rule becomes a default for the WHOLE app.
 *
 * That is how the retired setup screen's stylesheet leaked: `button { margin-top:
 * 25px }` (plus input/select/label spacing) silently applied to every control in
 * every panel, so each new surface had to spend its own `margin: 0` on it. Those
 * rules are now scoped to `#setup-view` (the screen they belong to, permanently
 * hidden), and the per-surface `margin: 0` neutralizers that only ever existed to
 * fight the leak have been retired — the global form-control reset in
 * _preamble.css is what zeroes them now (rule 6). This suite pins that contract:
 *
 *   1. No partial may give an unscoped form-control element selector a
 *      non-zero margin — the exact shape of the leak.
 *   2. src/styles/styles/_forms.css stays scoped to #setup-view, with no bare
 *      `button`/`input`/`label` rule left behind.
 *   3. The COMPOSED Styles.html carries the scoped rules and no unscoped
 *      button margin (composition can't smuggle the leak back).
 *   4. `.hidden` still has a global definition (the legacy fragment's copy was
 *      dropped as a duplicate — `display: none` must still exist somewhere).
 *   5. The reason rule 2 is safe: the shell still permanently hides
 *      `#setup-view`.
 *   6. `_preamble.css` still declares the GLOBAL form-control `margin: 0`
 *      reset. Measured in Chromium against real markup, that reset alone makes
 *      the retired per-surface neutralizers no-ops — so it is now the single
 *      owner of those zero margins and must not be dropped.
 *   7. No partial passes a fallback-less font token to the `font` SHORTHAND.
 *      `--font-body` / `--font-mono` are not defined by any stylesheet in the
 *      app, and an undefined var() in a shorthand is invalid at
 *      computed-value time — the WHOLE shorthand is dropped, silently, with no
 *      console error. A panel shipping `font: 700 10px/1 var(--font-body)`
 *      lost its size, weight, line-height and family at once and rendered its
 *      micro-labels at the inherited 13px.
 *   8. The collapsed widget card is ONE box with ONE owner. `_widgets.css`
 *      states it (84px = 1px border + 12px padding + 30px header + 28px row +
 *      12px padding + 1px border) and NO other source may restate a box
 *      property on the collapsed card, its header band or its preview row —
 *      that is how the same 84px card still put its title at four different
 *      heights, and how one card sat at 175px (a widget `min-height` beats a
 *      fixed `height`). Widgets style their preview CONTENTS only.
 *      The row is recognised by its content classes, not only by the shared
 *      `widget-mini-preview` name: a widget's own alias class (the
 *      `ep-mini-preview` in `class="widget-mini-preview ep-mini-preview"`) sits
 *      on the very same element, so a box property there is the same second
 *      owner. A preview whose contents are taller than the 28px band is
 *      clipped, not a reason to reopen the box — the fix belongs in that
 *      widget's own preview markup.
 *
 *   9. Every partial is brace-balanced, and the SHARED primitives (`.trip-chip`,
 *      `.ul-ico`, `.hero-icon`, `.prep-steps`) are declared at TOP LEVEL. A
 *      deletion in `_shared-ui.css` left an unclosed `@media (prefers-reduced-
 *      motion: reduce) {` behind; braces still looked plausible, but every rule
 *      after the leak parsed as reduced-motion only, so the dashboard hero
 *      pills computed `display: block` with no pill chrome for everyone else.
 *
 * Run: node src/styles/styles.tests.js
 */

const fs = require('fs');
const path = require('path');

const STYLES_DIR = path.join(__dirname, 'styles');
const COMPOSED = path.join(__dirname, 'Styles.html');
const SHELL = path.join(__dirname, '..', 'shell', 'chrome', 'Shell.html');

const FORM_ELEMENTS = 'button|input|select|textarea|label|form';
const ELEMENT_ONLY = new RegExp(`^\\s*(?:${FORM_ELEMENTS})(?:\\s*,\\s*(?:${FORM_ELEMENTS}))*\\s*$`);

let pass = 0;
let fail = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) { pass++; return; }
  fail++;
  failures.push(msg);
}

/** Every `selector { body }` pair in a stylesheet, comments stripped. */
function rules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.push({ sel: m[1].trim(), body: m[2] });
  return out;
}

const partialNames = fs.readdirSync(STYLES_DIR).filter((f) => f.endsWith('.css'));
const partials = partialNames.map((name) => ({ name, css: fs.readFileSync(path.join(STYLES_DIR, name), 'utf8') }));

// ── 9. Partials must be brace-balanced, and the shared primitives top level ──
// A stylesheet deletion can leave an OPEN at-rule behind. The file can still
// "look" balanced, but every rule after the leak is nested inside it: the
// reduced-motion leak in `_shared-ui.css` scoped `.ul-ico`, `.hero-icon`,
// `.trip-chip` and `.prep-steps` to motion-reduced users, so the trip-summary
// pill chrome was dead for everyone else (measured in Chromium on the built
// app: dashboard hero pills computed `display: block`, no border, no radius,
// no background, and the rendered text sat at 36.8px tall inside a 22px strip).
const TOP_LEVEL_PRIMITIVES = ['.ul-ico', '.hero-icon', '.trip-chip', '.prep-steps'];
const unbalanced = [];
const seenPrimitives = new Set();
const topLevelPrimitives = new Set();
for (const { name, css } of partials) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  let minDepth = 0;
  for (const rawLine of clean.split('\n')) {
    const line = rawLine.trim();
    const head = line.split('{')[0].trim();
    if (TOP_LEVEL_PRIMITIVES.includes(head)) {
      seenPrimitives.add(head);
      if (depth === 0) topLevelPrimitives.add(head);
    }
    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      if (depth < minDepth) minDepth = depth;
    }
  }
  if (depth !== 0 || minDepth < 0) unbalanced.push(`${name}: final depth ${depth}, min ${minDepth}`);
}
assert(unbalanced.length === 0,
  `partials must be brace-balanced (a leak nests every rule after it): ${unbalanced.join(' | ')}`);
// A media-scoped OVERRIDE of a primitive is legitimate (`.prep-steps` tightens
// inside `@media (max-width: 420px)`); what must exist is the BASE declaration
// at top level. That is the half the leak took away.
const missingBase = [...seenPrimitives].filter((p) => !topLevelPrimitives.has(p));
assert(missingBase.length === 0,
  `shared primitives need a top-level declaration (a leaked at-rule scopes them away): ${missingBase.join(' | ')}`);

// ── 10. The stacks the app OWNS name the system emoji fonts ──
// Inter and Sora are self-hosted and now actually load (the WOFF2 format fix),
// so they are asked for every glyph first. When neither carries a pictograph
// the engine walks the rest of the list, and a generic `sans-serif` tail can
// resolve to a TEXT font and draw the platform's boxed-hex last resort — the
// emoji users reported as "wrong, it didn't happen before". Naming the emoji
// families keeps emoji rendering through the emoji font whatever the text
// family does. Two stacks need it: the body (everything inherits it) and the
// shared modal card, which sets its OWN family and so cannot inherit the body
// fallback — which is why dialogs boxed the glyph while the page behind them
// drew it.
const bodyRule = (rules((partials.find((p) => p.name === '_base.css') || {}).css || '')
  .find((r) => r.sel === 'body') || {}).body || '';
assert(/'Apple Color Emoji'/.test(bodyRule),
  'the body font stack names the system emoji families after the text families');
const modalRule = (rules((partials.find((p) => p.name === '_overrides.css') || {}).css || '')
  .filter((r) => r.sel === '.shared-modal-card')
  .map((r) => r.body)
  .find((b) => /font-family/.test(b)) || '');
assert(/'Apple Color Emoji'/.test(modalRule),
  'the shared modal card stack names them too (it sets its own family)');
// The shell chrome is the other half of that story: it sets its OWN Inter/Sora
// stacks (several with !important), so it cannot inherit the body's fallback and
// drew pictographs from a text font instead of the platform's emoji font. Every
// chrome stack that names a text family must name the emoji families too.
const chromeGaps = [];
for (const name of ['Shell.html', 'Rail.html', 'Topbar.html', 'Footer.html']) {
  const file = path.join(__dirname, '..', 'shell', 'chrome', name);
  fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    const m = /font-family\s*:\s*([^;{}]+)/.exec(line);
    if (!m) return;
    // monospace / inherit / var() stacks carry no text family to outrank.
    if (!/(?:'Inter'|'Sora'|\bInter\b|\bSora\b)/.test(m[1])) return;
    if (/'Apple Color Emoji'/.test(m[1])) return;
    chromeGaps.push(name + ':' + (i + 1));
  });
}
assert(chromeGaps.length === 0,
  `shell chrome stacks must name the system emoji families (they set their own family and cannot inherit the body's): ${chromeGaps.join(' | ')}`);

// ── 1. No unscoped form-control element rule may set a non-zero margin ──
const marginLeaks = [];
for (const { name, css } of partials) {
  for (const r of rules(css)) {
    if (!ELEMENT_ONLY.test(r.sel)) continue;
    for (const decl of r.body.matchAll(/(?:^|;)\s*margin(?:-(?:top|right|bottom|left))?\s*:\s*([^;]+)/g)) {
      const value = decl[1].trim().replace(/!important/gi, '').trim();
      if (!/^(0|0px|0%|none)$/.test(value)) marginLeaks.push(`${name}: ${r.sel} { margin…: ${value} }`);
    }
  }
}
assert(marginLeaks.length === 0,
  `unscoped form-control margins (a legacy leak): ${marginLeaks.join(' | ')}`);

// ── 1b. No unscoped form-control element rule may set width, padding,
//        font-size, or color defaults — the same cascade-leak class as
//        margins. A single `button { width: 100% }` or `select { color: #fff }`
//        in a partial silently becomes the app-wide default.
const CASCADE_PROPS = [
  { prop: 'width',        re: /(?:^|;)\s*width\s*:\s*([^;]+)/g,              label: 'width' },
  { prop: 'padding',      re: /(?:^|;)\s*padding(?:-(?:top|right|bottom|left))?\s*:\s*([^;]+)/g, label: 'padding' },
  { prop: 'font-size',    re: /(?:^|;)\s*font-size\s*:\s*([^;]+)/g,         label: 'font-size' },
  { prop: 'color',        re: /(?:^|;)\s*color\s*:\s*([^;]+)/g,             label: 'color' },
];
const cascadeLeaks = [];
for (const { name, css } of partials) {
  for (const r of rules(css)) {
    if (!ELEMENT_ONLY.test(r.sel)) continue;
    for (const { re, label } of CASCADE_PROPS) {
      const localRe = new RegExp(re.source, re.flags);
      for (const m of r.body.matchAll(localRe)) {
        const value = m[1].trim().replace(/!important/gi, '').trim();
        // width: auto is benign; padding: 0 is the reset; font-size/colour
        // are never zero-safe — any declaration on a bare element leaks.
        if (label === 'width' && /^(auto|100%)$/.test(value)) {
          cascadeLeaks.push(`${name}: ${r.sel} { ${label}: ${value} }`);
        } else if (label === 'padding' && /^(0|0px|0\s+0|0px\s+0px|0\s+0\s+0|0px\s+0px\s+0px|0\s+0\s+0\s+0|0px\s+0px\s+0px\s+0px)$/.test(value)) {
          // padding: 0 is benign — the preamble reset owns it
        } else if (label !== 'width' && label !== 'padding') {
          // font-size and color: ANY declaration on a bare element leaks
          cascadeLeaks.push(`${name}: ${r.sel} { ${label}: ${value} }`);
        } else if (label === 'padding') {
          cascadeLeaks.push(`${name}: ${r.sel} { ${label}: ${value} }`);
        }
      }
    }
  }
}
assert(cascadeLeaks.length === 0,
  `unscoped form-control cascade leaks (width/padding/font-size/color): ${cascadeLeaks.join(' | ')}`);

// ── 2. _forms.css is scoped to the retired setup screen ──
const forms = partials.find((p) => p.name === '_forms.css');
assert(!!forms, '_forms.css exists');
if (forms) {
  const unscoped = rules(forms.css).filter((r) => !/^#setup-view(\s|$)/.test(r.sel));
  assert(unscoped.length === 0,
    `_forms.css rules outside #setup-view: ${unscoped.map((r) => r.sel).join(' | ')}`);
  assert(!/(^|\n)\s*(button|input|select|label|textarea)\s*\{/.test(forms.css.replace(/\/\*[\s\S]*?\*\//g, '')),
    '_forms.css has no bare button/input/select/label rule');
  assert(/#setup-view button \{[\s\S]{0,200}?margin-top: 25px/.test(forms.css),
    'the legacy 25px CTA spacing survives, scoped to the screen that wanted it');
}

// ── 3. The composed stylesheet (src/styles/Styles.html) carries it ──
const composed = fs.readFileSync(COMPOSED, 'utf8');
const composedClean = composed.replace(/\/\*[\s\S]*?\*\//g, '');
assert(/#setup-view button \{/.test(composedClean),
  'composed Styles.html keeps the scoped legacy button rule');
assert(!/(^|\n)\s*button\s*\{[^}]*margin-top:\s*25px/.test(composedClean),
  'composed Styles.html has no unscoped button margin-top: 25px');
// Every scoped legacy rule reached the composition (a missing one means
// `npm run sync:styles` was not run after the partial changed).
const scopedInPartial = rules(forms.css).filter((r) => /^#setup-view/.test(r.sel)).length;
const scopedInComposed = (composedClean.match(/#setup-view /g) || []).length;
assert(scopedInComposed >= scopedInPartial,
  `composed Styles.html carries all ${scopedInPartial} scoped legacy rules (run: npm run sync:styles)`);

// ── 4. `.hidden` still has a global definition ──
const hiddenOwners = partials.filter((p) => /(^|\n)\s*\.hidden\s*\{[\s\S]{0,80}?display:\s*none/.test(p.css));
assert(hiddenOwners.length > 0,
  '.hidden still defined globally (dropping the legacy duplicate must not remove it)');

// ── 5. Why the scoped block is inert: the shell hides the screen ──
const shell = fs.readFileSync(SHELL, 'utf8');
assert(/#setup-view\s*\{[\s\S]{0,120}?display:\s*none\s*!important/.test(shell),
  'Shell.html still permanently hides #setup-view (the scoped block stays inert)');

// ── 6. The global form-control reset the retired neutralizers depend on ──
const preamble = partials.find((p) => p.name === '_preamble.css');
assert(!!preamble, '_preamble.css exists');
if (preamble) {
  const reset = rules(preamble.css).find((r) => ELEMENT_ONLY.test(r.sel));
  assert(!!reset, '_preamble.css declares the global form-control reset');
  assert(!!reset && /(?:^|;)\s*margin\s*:\s*0\s*($|;)/.test(reset.body),
    'the global form-control reset sets `margin: 0` — the retired per-surface neutralizers depend on it');
}

// ── 7. No fallback-less font token in a `font` shorthand ──
// A var() with no fallback that resolves to nothing makes the declaration
// invalid at computed-value time: every longhand the shorthand would set
// reverts to inherited, so the surface silently renders at the wrong size —
// the failure is invisible (no console warning, no parse error).
// The boundary matters: a rule's FIRST declaration is preceded by `{`, not `;`,
// and that is exactly where the Map panel's `font: 800 8px/1 var(--font-body)`
// sat — a `(?:^|;)`-only lookbehind would have missed the bug it exists for.
const BARE_FONT_TOKEN = /(?:^|[;{])\s*font\s*:[^;{}]*var\(\s*--font-[a-z-]+\s*\)/;
const shorthandOffenders = partials
  .filter((p) => BARE_FONT_TOKEN.test(p.css))
  .map((p) => p.name);
assert(shorthandOffenders.length === 0,
  'no font shorthand uses a fallback-less font token (the whole shorthand is dropped): '
  + shorthandOffenders.join(', '));

// Longhand `font-family` is more forgiving (it degrades to the inherited
// family) but the same trap silently discards the intended stack, so it needs
// the fallback too — the app's own convention uses one everywhere else
// (e.g. BriefingPanel's `var(--font-mono, 'JetBrains Mono', monospace)`).
const BARE_FONT_FAMILY = /(?:^|[;{])\s*font-family\s*:\s*var\(\s*--font-[a-z-]+\s*\)\s*(?:;|}|$)/;
const familyOffenders = partials
  .filter((p) => BARE_FONT_FAMILY.test(p.css))
  .map((p) => p.name);
assert(familyOffenders.length === 0,
  'no font-family uses a fallback-less font token: ' + familyOffenders.join(', '));

// ── 8. The collapsed card is ONE box, with ONE owner ───────────────────────
// User request: every collapsed dashboard card the exact same height,
// including the widgets that override it for their own reasons, and no offset
// between the mini versions. Equal height was never enough — the same 84px
// card could still put its title at four different heights (headers measured
// 14 / 18 / 23 / 26px) because the header and the preview row were both
// content-sized and traded space, and one card sat at 175px because a
// widget's own `min-height` beats a fixed `height`.
//
// So the box is stated once, in numbers, in _widgets.css:
//   84px = 1px border + 12px padding + 30px header + 28px row + 12px padding + 1px border.
// This rule pins the numbers AND the ownership: a widget may style its own
// preview CONTENTS, but a selector that targets the collapsed CARD (or the
// preview ROW's box) and restates a box property is a second owner, and the
// next widget to do it re-opens exactly the bug this closed. Measured on the
// built app (see .freebuff/mini-uniform-heights.cjs): 4/8 before, 8/8 after.
// A selector that resolves to the collapsed CARD, its HEADER, or its preview
// ROW — and is immediately followed by its declaration block. Requiring the
// `{` right after the compound is what separates "restyles the card" from
// "styles something inside it" (the latter is content and is fine). The
// attribute quotes are backslash-escaped when the CSS lives in a .mjs string.
const MINI_ATTR = '\\[data-widget-state=\\\\?"mini\\\\?"\\]';
const MINI_SCOPE = '(?:\\.widget)?' + MINI_ATTR + '(?::has\\([^)]*\\))?';
const BOX_PROPS = 'height|min-height|max-height|padding|padding-top|padding-right|padding-bottom|padding-left'
  + '|margin|margin-top|margin-right|margin-bottom|margin-left|gap|row-gap|column-gap|box-sizing|flex|flex-direction';
const BOX_DECL = new RegExp('(?:^|;)\\s*(' + BOX_PROPS + ')\\s*:', 'g');
const MINI_TARGETS = [
  { what: 'card', re: new RegExp(MINI_SCOPE + '\\s*\\{', 'g') },
  { what: 'header', re: new RegExp(MINI_SCOPE + '\\s+>?\\s*\\.w-h\\s*\\{', 'g') },
  { what: 'preview row', re: new RegExp(MINI_SCOPE + '\\s+>?\\s*\\.widget-mini-preview\\s*\\{', 'g') },
];
// Every source that may ship a widget's own CSS: the partials, the standalone
// stylesheets, the widget modules (their CSS lives in string literals) and the
// widget gallery.
const WIDGET_DIR = path.join(__dirname, '..', 'views', 'widgets');
const CSS_SOURCES = []
  .concat(partials.map((p) => ({ name: p.name, css: p.css })))
  .concat(fs.readdirSync(__dirname)
    .filter((f) => f.endsWith('.css'))
    .map((f) => ({ name: f, css: fs.readFileSync(path.join(__dirname, f), 'utf8') })))
  .concat(fs.readdirSync(WIDGET_DIR)
    .filter((f) => f.endsWith('.mjs') && !f.endsWith('.tests.js'))
    .map((f) => ({ name: 'widgets/' + f, css: fs.readFileSync(path.join(WIDGET_DIR, f), 'utf8') })))
  .concat([{ name: 'WidgetsPanel.html', css: fs.readFileSync(path.join(__dirname, '..', 'components', 'WidgetsPanel.html'), 'utf8') }]);

const boxOverrides = [];
for (const { name, css } of CSS_SOURCES) {
  if (name === '_widgets.css') continue; // the owner
  for (const { what, re } of MINI_TARGETS) {
    const local = new RegExp(re.source, re.flags);
    let m;
    while ((m = local.exec(css))) {
      const end = css.indexOf('}', m.index + m[0].length);
      if (end === -1) break;
      const body = css.slice(m.index + m[0].length, end);
      for (const decl of body.matchAll(BOX_DECL)) {
        boxOverrides.push(`${name}: collapsed ${what} restyles ${decl[1].trim()} (${m[0].trim()})`);
      }
    }
  }
}
assert(boxOverrides.length === 0,
  'the collapsed box has ONE owner (_widgets.css) — no widget may restyle the card, its'
  + ' header band or the preview row box: ' + boxOverrides.join(' | '));

// The row is identified by its CONTENT classes, not only by the shared name. A
// widget ships `<div class="widget-mini-preview ep-mini-preview">`, so a rule
// whose target compound is the widget's OWN alias targets that exact element —
// and the name-keyed scan above cannot see it. Elevation Profile shipped
// `.ep-mini-preview{padding:4px 2px 4px}` under a comment claiming that 4px
// padding was what kept the collapsed card uniform: a second owner of the row's
// box, saved from mattering only by the stylesheet's higher specificity, and
// paired (unnoticed) with a 32px icon that overflowed the 28px band by 2px at
// the top and 2px at the bottom. Derive each source's aliases from its own
// markup: any class sharing an element with `widget-mini-preview` IS the row.
const aliasOverrides = [];
for (const { name, css } of CSS_SOURCES) {
  if (name === '_widgets.css') continue;
  const aliases = new Set();
  for (const m of css.matchAll(/class=(["'])([^"']*widget-mini-preview[^"']*)\1/g)) {
    for (const cls of m[2].split(/\s+/)) {
      if (cls && cls !== 'widget-mini-preview') aliases.add(cls);
    }
  }
  for (const alias of aliases) {
    const re = new RegExp(MINI_SCOPE + '\\s+>?\\s*\\.' + alias + '\\s*\\{', 'g');
    let m;
    while ((m = re.exec(css))) {
      const end = css.indexOf('}', m.index + m[0].length);
      if (end === -1) break;
      const body = css.slice(m.index + m[0].length, end);
      for (const decl of body.matchAll(BOX_DECL)) {
        aliasOverrides.push(`${name}: collapsed preview row (alias .${alias}) restyles ${decl[1].trim()}`);
      }
    }
  }
}
assert(aliasOverrides.length === 0,
  'a widget\'s own preview-row class names the SAME row box — it may not restyle it either: '
  + aliasOverrides.join(' | '));

const owner = partials.find((p) => p.name === '_widgets.css');
assert(!!owner, '_widgets.css exists');
if (owner) {
  const cardRule = (() => {
    const re = new RegExp('(?:^|\\n)' + MINI_SCOPE + '\\s*\\{', 'g');
    const m = re.exec(owner.css);
    if (!m) return null;
    const end = owner.css.indexOf('}', m.index + m[0].length);
    return { sel: m[0].trim(), body: owner.css.slice(m.index + m[0].length, end) };
  })();
  assert(!!cardRule, '_widgets.css declares the collapsed card box');
  const card = cardRule || { body: '' };
  assert(/height:\s*84px/.test(card.body) && /min-height:\s*84px/.test(card.body),
    'the collapsed card is 84px — with `min-height` repeated, because it beats `height`'
    + ' (a widget min-height once held one card at 175px)');
  assert(/padding:\s*12px\s+14px/.test(card.body),
    'the collapsed card keeps its 12px/14px padding (part of the 84px arithmetic)');
  const headRule = rules(owner.css)
    .find((r) => /\[data-widget-state="mini"\]/.test(r.sel) && /(^|\s|>)\.w-h\s*$/.test(r.sel));
  assert(!!headRule && /height:\s*30px/.test(headRule.body),
    'the header is a FIXED 30px band in the collapsed card — the tallest header chrome'
    + ' (the 28px ⋯ trigger, 30px action buttons) fits it, and the row can no longer squeeze it');
  const rowRule = rules(owner.css)
    .find((r) => /\[data-widget-state="mini"\]\s*>\s*\.widget-mini-preview/.test(r.sel));
  assert(!!rowRule && /flex:\s*1 1 auto/.test(rowRule.body) && /padding:\s*0/.test(rowRule.body),
    'the preview row owns the remaining 28px (flex: 1 1 auto, no padding of its own)');
}
// The composition is a build artifact: a partial edited without `sync:styles`
// would leave the served card on the old numbers.
assert(/\[data-widget-state="mini"\][^{}]{0,40}\{[^{}]{0,300}?min-height:\s*84px/.test(composedClean),
  'composed Styles.html carries the 84px collapsed box (run: npm run sync:styles)');

// ── 9. Emergency SOS dialog body ships globally ───────────────────────────
// The dashboard/AT hero SOS chip falls back to the same gconfirm body with
// NO ActiveTripFullWidget mounted, so `.atf-sos-*` must be in the composed
// cascade — not only in the widget's mount-time style injector.
const sosPartial = partials.find((p) => p.name === '_active-trip-sos.css');
assert(!!sosPartial, '_active-trip-sos.css exists (SOS dialog body partial)');
if (sosPartial) {
  assert(/\.atf-sos-body\s*\{/.test(sosPartial.css),
    'the partial declares .atf-sos-body');
  assert(/\.atf-sos-body\s*\{/.test(composedClean),
    'composed Styles.html carries .atf-sos-body (run: npm run sync:styles)');
  assert(/\.atf-sos-protocol\s*\{/.test(composedClean),
    'composed Styles.html carries .atf-sos-protocol');
  const rebuild = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'rebuild-styles.mjs'), 'utf8');
  assert(rebuild.indexOf("'_active-trip-sos.css'") !== -1,
    'rebuild-styles IMPORT_ORDER includes _active-trip-sos.css');
}

// ── 10. The collapsible-card switch has ONE rule set ──────────────────────
// `.br-card-toggle` is the canonical card collapse control (js/card-toggle.mjs
// owns the logic). Its rules used to live only in src/panels/BriefingPanel.css,
// so the Active Trip cards — and now the pack advisory and the weight-breakdown
// card — shipped the class UNSTYLED on every surface that never loaded that
// one panel's stylesheet. One owner, one rule set, in the shared primitives
// partial, composed into the served cascade.
const toggleOwners = partials
  .filter((p) => /\.br-card-toggle\s*(?:,|\{)/.test(p.css.replace(/\/\*[\s\S]*?\*\//g, '')))
  .map((p) => p.name);
assert(toggleOwners.length === 1 && toggleOwners[0] === '_panel-primitives.css',
  `exactly one partial declares .br-card-toggle (found: ${toggleOwners.join(', ') || 'none'}) — `
  + 'one owner, one rule set');
const primitives = partials.find((p) => p.name === '_panel-primitives.css');
if (primitives) {
  assert(/\.br-card-toggle,\s*\.td-sec-chevron\s*\{/.test(primitives.css),
    '_panel-primitives.css declares ONE base shared by .br-card-toggle and the decorative .td-sec-chevron');
  // `\s*\{` matters: a bare `/\.br-card-toggle:hover/` also matches
  // `.br-card-toggle:hover-DISABLED`, so the prefix form could not tell the
  // state from its own deletion.
  assert(/\.br-card-toggle:hover\s*\{/.test(primitives.css) && /\.br-card-toggle:focus-visible\s*\{/.test(primitives.css),
    'the shared rule set keeps its hover + :focus-visible states (a focusable control must show focus)');
  assert(/pointer:\s*coarse/.test(primitives.css),
    'the 22px control carries a 44px coarse-pointer hit area (AGENTS.md §5.2)');
  // The Briefing panel stylesheet must not re-declare it: a local copy is
  // exactly how the control ended up unstyled everywhere else.
  const briefingCss = fs.readFileSync(path.join(__dirname, '..', 'panels', 'BriefingPanel.css'), 'utf8');
  assert(!/\.br-card-toggle\s*\{/.test(briefingCss.replace(/\/\*[\s\S]*?\*\//g, '')),
    'BriefingPanel.css does NOT re-declare .br-card-toggle (it says where the rules live instead)');
}
assert(/\.br-card-toggle,\s*\.td-sec-chevron\s*\{/.test(composedClean),
  'composed Styles.html carries the shared collapse-control rule (run: npm run sync:styles)');

// ── A trip chip's icon and its label share ONE optical centre ────────────────
// User report: the hero's Journal tool chip and the `1/16 packed` gear chip are
// "both should be vertically centered". Two different causes, two different
// owners, and both are invisible to a cascade check that only looks for
// duplicates — so they are pinned here by the property that fixes them.
{
  // (a) The hero's `.ha-tool-chip` (Gear / Journal) was REMOVED — user request:
  //     "we have them already in the sidebar". Its single-row flex contract and
  //     its icon sizing went with it, so what this half pins now is that the
  //     cascade carries no rule for a chip the markup no longer has (a dead
  //     `.ha-tool-chip` block is the next reader's puzzle).
  const atv = fs.readFileSync(path.join(__dirname, '..', 'views', 'ActiveTripView.html'), 'utf8');
  assert(!/\.ha-tool-chip\b/.test(atv),
    'the removed hero tool chip keeps no rule in the Active Trip cascade');
  assert(atv.indexOf('ha-tool-cluster') === -1 && atv.indexOf('hf-tool-sep') === -1,
    'and neither does its cluster or the separator that shared its row');

  // (b) The shared `.trip-chip` icon is a text-default pictograph. In a
  //     `line-height: 1` box its ink overflows (~1.2em) and NOT symmetrically, so
  //     the glyph reads low next to the label even though `align-items: center`
  //     has centred both boxes. The icon therefore gets a real box matching the
  //     row's line box, with the glyph centred inside it — owned ONCE here, for
  //     every chip in the app, rather than overridden per hero.
  const shared = partials.find((p) => p.name === '_shared-ui.css');
  const sharedCss = shared ? shared.css : '';
  const icoRule = (sharedCss.match(/\.trip-chip \.trip-chip-ico\s*\{[\s\S]*?\n\s*\}/) || [''])[0];
  assert(/display:\s*flex/.test(icoRule) && /align-items:\s*center/.test(icoRule),
    'the shared .trip-chip icon centres its glyph in a real box (emoji ink overflows a line-height:1 box '
      + 'unevenly, so the label and the pictograph land on different optical centres)');
  assert(/height:\s*1\.2em/.test(icoRule),
    '…and that box is sized to the row (1.2em), not left to the glyph font-size');
  // One owner: no surface may re-declare the shared icon.
  const reDeclarers = partials.filter((p) => p.name !== '_shared-ui.css'
    && /\.trip-chip \.trip-chip-ico\s*\{/.test(p.css.replace(/\/\*[\s\S]*?\*\//g, '')));
  assert(reDeclarers.length === 0,
    'no partial re-declares .trip-chip .trip-chip-ico (found: '
      + reDeclarers.map((p) => p.name).join(', ') + ') — one owner, one rule set');


// Audit 9.1q: the canonical search field's border measured 1.42:1 against its
// own surface, and an input has no other affordance, so 1.4.11 applies to it
// directly. The raise is on THIS rule and not on `--border-strong`, which toasts
// and widgets also read.
{
  const rule = (sharedCss.match(/\.search-input-canonical\s*\{[\s\S]*?\n\}/) || [''])[0];
  assert(/border:\s*1px solid rgba\(255,\s*255,\s*255,\s*0\.34\)/.test(rule),
    'the canonical search input border clears 3:1 against its own surface');
  assert(!/border:[^;]*var\(--border-strong/.test(rule),
    '…and does not go back through --border-strong, which toasts and widgets also read');
}
}

console.log(`\nstyles (cascade guards): ${pass} passed, ${fail} failed`);
for (const f of failures) console.log('  ✗ ' + f);
process.exitCode = fail ? 1 : 0;
