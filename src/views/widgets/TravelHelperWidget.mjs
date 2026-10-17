/**
 * TravelHelperWidget.mjs — dashboard/Active-Trip Travel Helper card.
 * =============================================================================
 *
 * TWO ACTIONS, NOT A LIST (user request 2026-10-17: "we need to make it more
 * condensed, let's have just the emergency SOS button and the I have a problem
 * feature there"). The card used to be a digest — two emergency rows, three
 * tips, a "+N more" line and an "Open Travel Helper" CTA. That digest could not
 * answer the two questions a reader actually has on a card they glance at,
 * while costing ~5 rows of vertical space: 🆘 someone is hurt, and 🩺 something
 * is wrong and I cannot name it. Both now sit ON the card, and the advice LIST
 * stays where it is readable — the panel (rail tab) and the full widget (⛶).
 *
 * WHERE THE DATA COMES FROM — the panel, on purpose. This widget does not
 * re-read the draft/weather and re-pick the advice; it asks
 * `window.TravelHelperPanel.readAdvice()` for `{ ctx, tips, emergency,
 * available }` and reports the counts in the header. Two readers over the same
 * catalogue is how a dashboard card and its panel start disagreeing about what
 * applies (AGENTS.md §4.3, one owner per question). It never reads the
 * catalogue itself.
 *
 * BOTH ACTIONS RUN THE PANEL'S OWN FLOWS, through `TravelHelperPanel.runAction`
 * (added with this change): the SOS chain and the triage questionnaire have ONE
 * owner, and a second copy on the card is exactly how two "Emergency SOS"
 * buttons start meaning different things. The panel module is the only optional
 * part — SOS falls back to the same app globals when it is absent (a safety
 * action must never be dead), while the triage button is not rendered at all
 * when the catalogue is missing, because a questionnaire with no questions is a
 * dead end.
 *
 * THE COUNTS META STAYS (one line in the header): it says how much advice is
 * behind the panel without occupying the body, and it is omitted when the
 * catalogue has not loaded rather than printing "0 tips" — a count of nothing
 * is not a fact about the user's trip.
 *
 * Mount contract:
 *   window.mountTravelHelperWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountTravelHelperWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - Real ESM module: explicit `export`s; window bridge for legacy callers.
 *   - `data-panel-name="travelHelper"` on the root — the inspector-mount
 *     contract (AGENTS.md §9.3).
 *   - Canonical widget chrome: `.widget` root, `.w-h` header
 *     (`.w-emoji`/`.w-title`/`.w-meta`/`.widget-actions`) and a
 *     `.widget-mini-preview` as a DIRECT child, so WidgetRegistry collapses the
 *     card correctly.
 *   - Icon: the plugin's brand SVG (`assets/svg/plugins/travel tips.svg`) — the
 *     same asset the rail tab, the gallery, the panel hero and the Full widget
 *     draw, so all five show one mark.
 *   - Strings: `_t()` with `data-i18n` keys on static labels; the reused
 *     `travelHelper.panel.*` keys are deliberately shared with the panel (same
 *     words, one entry — AGENTS.md §9.7).
 */

'use strict';

// ═══ i18n ═════════════════════════════════════════════════════════════════
// `v !== key` is the missing-key guard, not a formality: window.globalT echoes
// an undeclared key rather than returning undefined (js/i18n-bridge.mjs), so an
// unguarded lookup paints the key itself into the card.
function _t(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* fall through to the literal */ }
  return fallback || key;
}

function _esc(s) {
  if (typeof s !== 'string') return String(s == null ? '' : s);
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

var BRAND_ICON = 'assets/svg/plugins/travel tips.svg';
function _iconHtml(cls) {
  return '<img class="' + cls + '" src="' + BRAND_ICON.replace(/ /g, '%20') + '" alt="" aria-hidden="true" draggable="false">';
}

/** The panel, or null. The seam the whole widget reads through. */
function _panel() {
  try { return (typeof window !== 'undefined' && window.TravelHelperPanel) || null; } catch (_) { return null; }
}

/** `{ ctx, tips, emergency, available }`.
 *
 *  `available` is NOT decoration: it decides whether this card can offer the
 *  triage flow at all, and the header must not print a count of zero for a
 *  catalogue that never loaded (that is a claim about the user's trip made out
 *  of missing data). The panel reports it; this widget only passes it on, so it
 *  still never reads the catalogue itself. A panel that does not report it at
 *  all counts as unavailable — unknown is not the same as none. */
function _advice() {
  var p = _panel();
  if (!p || typeof p.readAdvice !== 'function') {
    return { ctx: {}, tips: [], emergency: [], available: false };
  }
  try {
    var data = p.readAdvice() || {};
    return {
      ctx: data.ctx || {},
      tips: data.tips || [],
      emergency: data.emergency || [],
      available: data.available === true
    };
  } catch (_) { return { ctx: {}, tips: [], emergency: [], available: false }; }
}

/** The header badge: the panel's own two stat words, so the card and the hero
 *  count the same way. Emergency leads when there is any — it is the fact worth
 *  seeing first. `''` when the card cannot read the list. */
function _countsBadge(tips, emergency, available) {
  if (!available) return '';
  var t = _t('travelHelper.panel.statTips', 'tips');
  var e = _t('travelHelper.panel.statEmergency', 'emergency');
  if (emergency > 0) return emergency + ' ' + e + ' · ' + tips + ' ' + t;
  return tips + ' ' + t;
}

/** The collapsed reading (`.widget-mini-preview`, shown by the registry in the
 *  mini state): the counts, or the honest "unavailable" sentence. The lead
 *  ADVICE row used to be the mini text; with the rows gone there is nothing
 *  per-trip to quote, and a fabricated summary is worse than a count. */
function _miniText(tips, emergency, available) {
  if (!available) return _t('travelHelper.widget.unavailable', 'Advice is unavailable right now.');
  return _countsBadge(tips, emergency, available);
}

/** The card's expand button, through the canonical pair the shell exposes:
 *  `globalHasWidgetFullPanel` (a pure question) decides whether the button is
 *  rendered at all, and `globalOpenWidgetFullPanel` opens it. A card whose ⛶
 *  cannot open anything never shows one — the shell's rule, asked here rather
 *  than duplicated (src/views/DashboardView.mjs). */
function _fullButtonHtml() {
  try {
    if (typeof window.globalHasWidgetFullPanel !== 'function') return '';
    if (!window.globalHasWidgetFullPanel('TravelHelper')) return '';
  } catch (_) { return ''; }
  var label = _t('travelHelper.widget.open', 'Open Travel Helper');
  return '<span class="widget-actions">' +
    '<button type="button" class="widget-action-btn tvhw-expand" data-tvhw-action="full"' +
    ' data-i18n-title="travelHelper.widget.open"' +
    ' aria-label="' + _esc(label) + '" title="' + _esc(label) + '">' +
    '<span aria-hidden="true">\u26f6</span>' +
    '</button></span>';
}

/** One action. `kind` is `sos` or `triage` — the value the delegated listener
 *  dispatches on, and the only difference between the two buttons' chrome. */
function _actionHtml(kind, glyph, label, a11y) {
  return '<button type="button" class="tvhw-action tvhw-action--' + kind + '"' +
    ' data-tvhw-action="' + kind + '"' +
    ' aria-label="' + _esc(a11y || label) + '">' +
    '<span class="tvhw-action-ico" aria-hidden="true">' + glyph + '</span>' +
    '<span class="tvhw-action-txt">' + _esc(label) + '</span>' +
    '</button>';
}

function buildWidgetHtml(props) {
  void props;
  var data = _advice();
  var emergency = data.emergency;
  var tips = data.tips;
  var available = data.available;
  var meta = _countsBadge(tips.length, emergency.length, available);

  var head = '<div class="w-h">'
    + '<span class="w-emoji" aria-hidden="true">' + _iconHtml('w-emoji-img') + '</span>'
    + '<span class="w-title" id="tvhw-title" data-i18n="travelHelper.panel.title">'
    + _esc(_t('travelHelper.panel.title', 'Travel Helper')) + '</span>'
    + (meta ? '<span class="w-meta">' + _esc(meta) + '</span>' : '')
    + _fullButtonHtml()
    + '</div>';

  var mini = '<div class="widget-mini-preview tvhw-mini">'
    + '<span class="mp-ico" aria-hidden="true">' + _iconHtml('mp-ico-img') + '</span>'
    // No `data-i18n` here on purpose: the mini text is a live count (or the
    // unavailable sentence), and a hook would let the locale walker overwrite
    // the data with the key's static string on the next pass.
    + '<span class="tvhw-mini-txt">'
    + _esc(_miniText(tips.length, emergency.length, available)) + '</span>'
    + '</div>';

  // The body: the two actions, SOS always. Triage only when the panel can ask
  // its questions — `available` is the panel's answer about its catalogue.
  var body = '<div class="tvhw-body">';
  if (available) {
    body += _actionHtml('triage', '\ud83e\ude7a',
      _t('travelHelper.panel.triageStart', 'I have a problem'),
      _t('travelHelper.panel.triageStartA11y', 'I have a problem — answer two or three questions and we will show you what to do'));
  }
  body += _actionHtml('sos', '\ud83d\udea8',
    _t('travelHelper.panel.sos_button', 'Emergency SOS'));
  if (!available) {
    body += '<div class="tvhw-empty">'
      + '<p class="tvhw-empty-txt" data-i18n="travelHelper.widget.unavailable">'
      + _esc(_t('travelHelper.widget.unavailable', 'Advice is unavailable right now.')) + '</p>'
      + '<p class="tvhw-empty-hint" data-i18n="travelHelper.widget.unavailableHint">'
      + _esc(_t('travelHelper.widget.unavailableHint', 'The advice catalogue has not loaded yet.')) + '</p>'
      + '</div>';
  }
  body += '</div>';

  return '<div class="widget widget-travel-helper" data-panel-name="travelHelper" role="region" aria-labelledby="tvhw-title">'
    + head + mini + body
    + '</div>';
}

/** The app-level SOS chain, reached directly ONLY when the panel module is not
 *  loaded (the panel's `runAction('sos')` is the owner and the normal path).
 *  A safety action that silently does nothing because one optional module is
 *  missing is the one failure this card must not have. */
function _sosFallback() {
  try {
    if (typeof window.runEmergencySosAction === 'function') { window.runEmergencySosAction(); return; }
    if (typeof window.atOpenEmergencySetup === 'function') { window.atOpenEmergencySetup(); return; }
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast(_t('travelHelper.panel.sosUnavailable', 'SOS unavailable in this view'), 'error');
    }
  } catch (_) { /* best-effort — never throw at the click site */ }
}

/** Open the panel (the rail sheet the SOS/triage flows live in). */
function _openPanel() {
  try {
    if (typeof window !== 'undefined' && window.globalRightInspector &&
        typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('travelHelper');
    }
  } catch (_) { /* the inspector reports its own failures */ }
}

/** The ⛶: the widget's FULL surface in the inspector, through the shell's
 *  canonical opener, with the panel as the fallback for a host that has no Full
 *  variant mounted. */
function _openFull() {
  try {
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      if (window.globalOpenWidgetFullPanel('TravelHelper')) return;
    }
  } catch (_) { /* fall through to the panel */ }
  _openPanel();
}

function _runAction(action) {
  var p = _panel();
  if (action === 'sos') {
    if (p && typeof p.runAction === 'function') {
      try { if (p.runAction('sos')) return; } catch (_) { /* fall through */ }
    }
    _sosFallback();
    return;
  }
  if (action === 'triage') {
    // The panel owns the flow: it holds the questionnaire state and renders it
    // on the next mount, so the card only has to ask for it and then show it.
    if (p && typeof p.runAction === 'function') {
      try { p.runAction('triage'); } catch (_) { /* best-effort */ }
    }
    _openPanel();
    return;
  }
  if (action === 'full') _openFull();
}

function mountTravelHelperWidget(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = buildWidgetHtml(props);
  // ONE delegated listener on the slot: both actions and the ⛶ route through
  // it, so a re-render cannot leave a stale handler behind (the slot outlives
  // the markup).
  if (!slotEl._tvhwWired && typeof slotEl.addEventListener === 'function') {
    slotEl._tvhwWired = true;
    slotEl._tvhwOnClick = function (e) {
      var target = (e && e.target) || null;
      if (!target || typeof target.closest !== 'function') return;
      var el = target.closest('[data-tvhw-action]');
      if (!el) return;
      var action = el.getAttribute ? el.getAttribute('data-tvhw-action') : null;
      if (action) _runAction(action);
    };
    slotEl.addEventListener('click', slotEl._tvhwOnClick);
  }
}

function unmountTravelHelperWidget(slotEl) {
  if (!slotEl) return;
  if (slotEl._tvhwOnClick && typeof slotEl.removeEventListener === 'function') {
    try { slotEl.removeEventListener('click', slotEl._tvhwOnClick); } catch (_) { /* best-effort */ }
  }
  slotEl._tvhwWired = false;
  slotEl._tvhwOnClick = null;
  slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  window.mountTravelHelperWidget = mountTravelHelperWidget;
  window.unmountTravelHelperWidget = unmountTravelHelperWidget;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('TravelHelper', {
      mount: mountTravelHelperWidget,
      unmount: unmountTravelHelperWidget
    });
  }
}

// Real ESM module: the exports are the canonical API; the window assignments
// above are the compatibility bridge for legacy consumers.
export { buildWidgetHtml, mountTravelHelperWidget, unmountTravelHelperWidget };
