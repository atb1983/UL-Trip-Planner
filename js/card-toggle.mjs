// js/card-toggle.mjs
// =====================================================================
// The canonical collapsible-card toggle — ONE owner for the ▾/▸ switch.
//
// This control was already "canonical" by name (`.br-card-toggle`, the
// Briefing summary-card switch) but it had no owner: BriefingPanel carried
// `_wireBrCardToggle`, ActiveTripFullWidget carried a near-identical
// `_wireAtfCardToggle`, and the two differed only in which head class they
// spared. A third and fourth copy is what a new card surface always ends up
// writing, so the logic lives here and every surface imports it.
//
// The contract, unchanged from the two implementations it replaces:
//   • the button sits in the card's HEAD and hides every other direct child;
//   • `aria-expanded` tracks the state and the glyph flips ▾ (expanded) / ▸
//     (collapsed);
//   • state persists per card under its own storage key, and a MISSING key
//     means EXPANDED — a first-time visitor never opens onto a collapsed card;
//   • the click stops propagation, because these cards are also tap targets
//     that navigate to their full panel;
//   • storage is best-effort: an unavailable localStorage still applies the
//     state in memory.
//
// The `br-` class prefix is historical (it shipped on the Briefing card first)
// and is deliberately kept: it is the selector the existing stylesheet and
// every existing emitter already use, and renaming it would touch four
// surfaces for no behaviour.
//
// ONE owner, one rule set. The stylesheet rule for this control lives in
// src/styles/styles/_panel-primitives.css — it used to live only in
// src/panels/BriefingPanel.css, which meant the Active Trip cards shipped the
// class with no styles at all on any surface that never loads that panel.
//
// The excuse that used to sit here was false, but the CONCLUSION it reached
// ("delete the copies, the panel can import") was wrong for a reason nobody
// checked. It read: "BriefingPanel.mjs is a classic GAS include whose header
// forbids `import` statements outright, so it cannot reach this module without
// adding a `window.*` bridge and a load-order dependency."
//
// The premise is right and the refutation is wrong. An `.mjs` file inlined by an
// include directive DOES lose its imports: `server/build-legacy-pipeline.js`
// strips every `import` line out of an inlined include (it must — some included
// files carry Node built-ins that would crash the browser). Measured by trying
// it: adding `import { wireCardToggle } from '/js/card-toggle.mjs'` to
// `BriefingPanel.mjs` passed its whole suite (121/0) and `npm run build` exited
// 0, and produced a bundle in which `wireCardToggle` does not exist. The import
// vanished; the call sites stayed.
//
// What refuted the premise before — "MapPanel.mjs in the same block already has
// three imports" — does not hold either, because MapPanel is NOT inlined: it is
// a real `<script type="module" src="/js/panels/MapPanel.mjs">`. An inlined
// include and a module script can sit in the same document and load by
// completely different mechanisms. `npm run audit:inlined-imports` now measures
// which files are which, from `index-shell.html` itself, so this is checked
// rather than argued.
//
// So `BriefingPanel.mjs` keeps ONE private copy, and it is a real gap rather
// than dead code: the copy does not persist its state, so collapsing the Trip
// Prep card is undone by the next signal-driven re-render. Migrating it means
// giving the file a module-script load or a window bridge — a deliberate
// change, not a cleanup. Do not add a second copy, and do not "fix" this one
// by adding an import.

// =====================================================================

// A deliberately tiny escaper: the toggle's only interpolated values are its
// two attribute strings, and each surface has its own (differently named)
// escaper, so this module escapes its own rather than trusting five call
// sites to remember. A missing label renders an empty attribute, never
// unescaped markup.
function _attr(value) {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * The toggle's markup. Emitted into the card's head by the card's own
 * renderer; `wireCardToggle` then finds it.
 *
 * @param {{ariaLabel?: string, title?: string, className?: string}} [opts]
 * @returns {string} the <button>, or '' when there is nothing to label (an
 *   unlabelled control would be an a11y regression, so callers should always
 *   pass both strings).
 */
export function cardToggleButtonHtml(opts) {
  opts = opts || {};
  var cls = 'br-card-toggle' + (opts.className ? ' ' + opts.className : '');
  return '<button type="button" class="' + _attr(cls) + '" aria-expanded="true"'
    + ' aria-label="' + _attr(opts.ariaLabel) + '"'
    + ' title="' + _attr(opts.title) + '">▾</button>';
}

/**
 * Wire one card's toggle: read the persisted state, apply it, and bind the
 * click.
 *
 * @param {Element|Document} root      the subtree to search
 * @param {object} opts
 * @param {string|Element} opts.card   card selector, or the card element
 * @param {string} opts.key            storage key for this card's state
 * @param {string} [opts.keep]         selector matching the direct children
 *   that stay visible while collapsed — the head (and any separator). Every
 *   other direct child is hidden. Defaults to the Briefing head pair.
 * @param {string} [opts.btn]          selector for the toggle itself
 * @returns {boolean} true when a card + button were found and wired.
 */
export function wireCardToggle(root, opts) {
  opts = opts || {};
  try {
    if (!root || typeof root.querySelector !== 'function') return false;
    var card = typeof opts.card === 'string' ? root.querySelector(opts.card) : opts.card;
    if (!card) return false;
    var btn = typeof opts.btn === 'string' ? card.querySelector(opts.btn) : opts.btn;
    if (!btn && typeof card.querySelector === 'function') btn = card.querySelector('.br-card-toggle');
    if (!card || !btn) return false;
    var keep = opts.keep || '.br-card-head, .br-card-sep';
    var key = opts.key;
    var expanded = true;
    try {
      if (key && typeof window !== 'undefined' && window.localStorage) {
        var stored = window.localStorage.getItem(key);
        if (stored !== null) expanded = stored !== '0';
      }
    } catch (_) { /* storage unavailable — default to expanded */ }
    var apply = function (exp) {
      if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', exp ? 'true' : 'false');
      btn.textContent = exp ? '▾' : '▸';
      var children = card.children;
      for (var i = 0; i < children.length; i++) {
        var child = children[i];
        if (child === btn || child.contains && child.contains(btn)) continue;
        if (typeof child.matches === 'function' && child.matches(keep)) continue;
        if (child.style) child.style.display = exp ? '' : 'none';
      }
    };
    apply(expanded);
    if (typeof btn.addEventListener === 'function') {
      btn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        expanded = !expanded;
        try {
          if (key && typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(key, expanded ? '1' : '0');
          }
        } catch (_) { /* storage unavailable — state still applies in-memory */ }
        apply(expanded);
      });
    }
    return true;
  } catch (_) { return false; }
}

// ── The bridge for INLINED consumers ───────────────────────────────────────
// A file that is INLINED by an include directive cannot `import` (the build
// strips those lines — `npm run audit:inlined-imports`), so an inlined panel has
// no way to reach this module except through `window`. This is the same
// sanctioned pattern the other shared modules use (API, GearKit, ConditionsPreview…),
// registered in `scripts/window-namespace-repo-baseline.json`.
//
// The object is FROZEN and carries the same function references as the exports,
// so a bridged consumer and an importing one cannot diverge — there is one
// implementation, two ways to reach it.
//
// Assigned unconditionally (not guarded on the module having run) because the
// consumer must resolve it AT CALL TIME: an inlined panel's mount can precede
// this module's evaluation, and a guard read once at include time is exactly the
// evaluation-time coupling `audit:include-order` measures.
if (typeof window !== 'undefined') {
  window.CardToggle = Object.freeze({
    cardToggleButtonHtml: cardToggleButtonHtml,
    wireCardToggle: wireCardToggle,
  });
}


