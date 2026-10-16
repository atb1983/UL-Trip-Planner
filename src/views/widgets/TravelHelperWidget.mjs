/**
 * TravelHelperWidget.mjs — dashboard Travel Helper widget (basic `travelHelper`).
 * =============================================================================
 *
 * The compact view of the Travel Helper panel: what needs attention on the
 * trip you are on — the EMERGENCY advice first (🔴 rows), then the leading tips
 * — with the counts in the header and one tap through to the panel, where the
 * whole list, the category pills, the search and the pinned SOS button live.
 *
 * WHERE THE DATA COMES FROM — the panel, on purpose. This widget does not
 * re-read the draft/weather and re-pick the advice; it asks
 * `window.TravelHelperPanel.readAdvice()` for `{ ctx, tips, emergency }` and
 * `describe(rec)` for the locale-resolved title/summary/emoji. Two readers over
 * the same catalogue is how a dashboard card and its panel start disagreeing
 * about what applies (AGENTS.md §4.3, one owner per question). With no panel
 * loaded the widget degrades to its empty state — it never invents a second
 * reading of the catalogue.
 *
 * NO SOS BUTTON HERE. The safety ACTION is pinned in the panel's hero (it must
 * survive every filter state); a second SOS button on a dashboard card would be
 * a second path to the same flow, in a surface that is not a safety surface.
 * The 🔴 emergency rows link to the panel in ONE tap.
 *
 * TWO EMPTY STATES, ONE PER REASON. An empty list means either "this trip
 * needs nothing" or "the catalogue has not loaded", and the panel reports
 * which (`readAdvice().available`). The card says
 * "No advice for this trip yet." for the first and "Advice is unavailable
 * right now." for the second — answering the second with the first is a claim
 * about the user's trip made out of missing data.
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
 *     (`.w-emoji`/`.w-title`/`.w-meta`) and a `.widget-mini-preview` as a DIRECT
 *     child, so WidgetRegistry collapses the card correctly.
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
 *  `available` is NOT decoration: an empty list means either "this trip needs
 *  nothing" or "the catalogue never loaded", and the card must not answer the
 *  second with the first sentence (that is a claim about the user's trip made
 *  out of missing data). The panel reports it; this widget only passes it on,
 *  so it still never reads the catalogue itself. A panel that does not report
 *  it at all counts as unavailable — unknown is not the same as none. */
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

/** The two sentences the card can say about an empty list — one per reason. */
function _emptyCopy(available) {
  if (available) {
    return {
      title: _t('travelHelper.widget.empty', 'No advice for this trip yet.'),
      hint: _t('travelHelper.widget.emptyHint', 'Plan a trip and its conditions pick the advice.'),
      titleKey: 'travelHelper.widget.empty',
      hintKey: 'travelHelper.widget.emptyHint'
    };
  }
  return {
    title: _t('travelHelper.widget.unavailable', 'Advice is unavailable right now.'),
    hint: _t('travelHelper.widget.unavailableHint', 'The advice catalogue has not loaded yet.'),
    titleKey: 'travelHelper.widget.unavailable',
    hintKey: 'travelHelper.widget.unavailableHint'
  };
}

/** Locale-resolved text for one record, through the panel's own resolver. */
function _text(rec) {
  var p = _panel();
  if (p && typeof p.describe === 'function') {
    try { return p.describe(rec) || {}; } catch (_) { /* fall through */ }
  }
  return { title: '', summary: '', emoji: '📄', steps: [] };
}

/** How many rows the card lists before it says "+N more". */
var MAX_EMERGENCY_ROWS = 2;
var MAX_TIP_ROWS = 3;

function _rowHtml(rec, kind) {
  var txt = _text(rec);
  var summary = txt.summary || '';
  return '<button type="button" class="tvhw-row tvhw-row--' + kind + '" data-tvhw-action="open">'
    + '<span class="tvhw-row-emoji" aria-hidden="true">' + txt.emoji + '</span>'
    + '<span class="tvhw-row-body">'
    + '<span class="tvhw-row-title">' + _esc(txt.title) + '</span>'
    + (summary ? '<span class="tvhw-row-summary">' + _esc(summary) + '</span>' : '')
    + '</span>'
    + '</button>';
}

function _countsBadge(tips, emergency) {
  // The panel's own two stat words, so the card and the hero count the same
  // way. Emergency leads when there is any — it is the fact worth seeing first.
  var t = _t('travelHelper.panel.statTips', 'tips');
  var e = _t('travelHelper.panel.statEmergency', 'emergency');
  if (emergency > 0) return emergency + ' ' + e + ' · ' + tips + ' ' + t;
  return tips + ' ' + t;
}

function buildWidgetHtml(props) {
  void props;
  var data = _advice();
  var emergency = data.emergency;
  var tips = data.tips;
  var available = data.available;
  var total = emergency.length + tips.length;
  var empty = _emptyCopy(available);

  var head = '<div class="w-h">'
    + '<span class="w-emoji" aria-hidden="true">' + _iconHtml('w-emoji-img') + '</span>'
    + '<span class="w-title" id="tvhw-title" data-i18n="travelHelper.panel.title">'
    + _esc(_t('travelHelper.panel.title', 'Travel Helper')) + '</span>'
    + '<span class="w-meta">' + _esc(_countsBadge(tips.length, emergency.length)) + '</span>'
    + '</div>';

  // The collapsed reading: the top item (emergency first) in one line — the same
  // first fact the expanded card leads with.
  var lead = emergency[0] || tips[0] || null;
  var miniTxt = lead
    ? ((emergency[0] ? '🔴 ' : '') + (_text(lead).title || ''))
    : empty.title;
  var mini = '<div class="widget-mini-preview tvhw-mini">'
    + '<span class="mp-ico" aria-hidden="true">' + _iconHtml('mp-ico-img') + '</span>'
    + '<span class="tvhw-mini-txt">' + _esc(miniTxt) + '</span>'
    + '</div>';

  var body;
  if (!total) {
    // Honest empty state, and TWO of them: either the trip needs nothing, or
    // the catalogue has not loaded. Neither invents advice, and neither
    // borrows the other's sentence.
    body = '<div class="tvhw-empty">'
      + '<p class="tvhw-empty-txt" data-i18n="' + empty.titleKey + '">' + _esc(empty.title) + '</p>'
      + '<p class="tvhw-empty-hint" data-i18n="' + empty.hintKey + '">' + _esc(empty.hint) + '</p>'
      + '</div>';
  } else {
    body = '';
    if (emergency.length) {
      body += '<div class="tvhw-group">';
      body += '<div class="tvhw-group-title">🔴 ' + _esc(_t('travelHelper.panel.emergency', 'Emergency')) + '</div>';
      for (var e = 0; e < emergency.length && e < MAX_EMERGENCY_ROWS; e++) {
        body += _rowHtml(emergency[e], 'emergency');
      }
      body += '</div>';
    }
    if (tips.length) {
      body += '<div class="tvhw-group">';
      body += '<div class="tvhw-group-title">💡 ' + _esc(_t('travelHelper.panel.tipsSection', 'Tips')) + '</div>';
      for (var i = 0; i < tips.length && i < MAX_TIP_ROWS; i++) {
        body += _rowHtml(tips[i], 'tip');
      }
      body += '</div>';
    }
    var more = total - Math.min(emergency.length, MAX_EMERGENCY_ROWS) - Math.min(tips.length, MAX_TIP_ROWS);
    if (more > 0) {
      body += '<div class="tvhw-more">'
        + _esc(_t('travelHelper.widget.more', '+{n} more in Travel Helper').replace('{n}', String(more)))
        + '</div>';
    }
    body += '<button type="button" class="tvhw-cta" data-tvhw-action="open" data-i18n="travelHelper.widget.open">'
      + _esc(_t('travelHelper.widget.open', 'Open Travel Helper')) + '</button>';
  }

  return '<div class="widget widget-travel-helper" data-panel-name="travelHelper" role="region" aria-labelledby="tvhw-title">'
    + head + mini + '<div class="tvhw-body">' + body + '</div>'
    + '</div>';
}

function _openPanel() {
  try {
    if (typeof window !== 'undefined' && window.globalRightInspector &&
        typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('travelHelper');
    }
  } catch (_) { /* the inspector reports its own failures */ }
}

function mountTravelHelperWidget(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = buildWidgetHtml(props);
  // ONE delegated listener on the slot: every row and the CTA route through it,
  // so a re-render cannot leave a stale handler behind (the slot outlives the
  // markup).
  if (!slotEl._tvhwWired && typeof slotEl.addEventListener === 'function') {
    slotEl._tvhwWired = true;
    slotEl._tvhwOnClick = function (e) {
      var target = (e && e.target) || null;
      if (!target || typeof target.closest !== 'function') return;
      var el = target.closest('[data-tvhw-action]');
      if (!el) return;
      _openPanel();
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
