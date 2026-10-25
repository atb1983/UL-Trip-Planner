/**
 * TipsWidget.mjs — dashboard "Today's Tips" widget.
 * =================================================
 * Shows ONE contextual tip at a time (Trail Tips pattern):
 *   - Big emoji + title + body
 *   - Auto-rotate every 8s with pause on hover
 *   - Mini (collapsed) preview shows the current tip
 *
 * The tip pool is much larger than the old 3 static cards and is
 * CONTEXT-AWARE: tips are filtered by the user's app state so they are
 * relevant — Basic users see the Pro upgrade + locked-extensions tips,
 * users with a default theme see the theme tip, missing weather key sees
 * the API-key tip, plus evergreen safety/planning tips.
 *
 * Context is read defensively at mount time through the canonical seams:
 *   globalGetUserTier() / globalIsPluginEnabled() / globalGetPluginCatalog()
 *   localStorage (pref_color_tint, user_location_coords)
 *   window.__apiKeyStatus (server DTO — masked status only)
 *
 * Deep-links route through the canonical globalOpenPreferencesModal(section)
 * seam (same as Insights/Pitch/Forecast widgets), falling back to the right
 * inspector mountPanel.
 *
 * Mount contract:
 *   window.mountTipsWidget(slotEl, props)
 *   window.unmountTipsWidget(slotEl)
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  // Tip pool + context filtering live in the shared tipsData.mjs module so
  // the dashboard widget and the full inspector panel (TipsFullWidget)
  // always show the same tips.
  import { resolveTipsContext, getRelevantTips, tipText, detectLocale } from './tipsData.mjs';
  // Audit D14 (PR-SEP-10): the dialer's `tips_not_started` rule reads
  // `td_tips_viewed`, and nothing in the tree had ever written it — so the
  // "Haven't checked the travel tips yet?" nudge could never clear except by
  // being dismissed. This surface records the tips it shows; the shared owner
  // of the store is trip-dialer-facts.mjs, which the dialer reads.
  import { markTipViewed } from './trip-dialer-facts.mjs';

  // ── Self-contained widget CSS ───────────────────────────────────────
  var TIPS_CSS = ''
    + '.widget.tips-widget .w-h .w-title{color:var(--palette-purple,#a78bfa)}'
    + '.tp-card{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;cursor:default;transition:background 0.15s ease,border-color 0.15s ease}'
    + '.tp-card:hover{background:rgba(255,255,255,0.05);border-color:rgba(255,255,255,0.12)}'
    + '.tp-emoji{font-size:22px;line-height:1;flex-shrink:0;margin-top:1px}'
    + '.tp-body{flex:1;min-width:0}'
    + '.tp-title{font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.25;margin-bottom:2px}'
    + '.tp-text{font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.45}'
    + '.tips-mini{display:flex;align-items:center;gap:8px;min-width:0}'
    + '.tips-mini-ico{font-size:15px;flex-shrink:0}'
    + '.tips-mini-txt{flex:1;min-width:0;font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}';

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('💡', 'Today\'s Tips', null,
      { titleId: 'tips-widget-title',
        i18nKey: 'widget.title.todaysTips' });
    return '<style>' + TIPS_CSS + '</style>' + window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview tips-mini">' +
        '<span class="tips-mini-ico" data-bind="tips-mini-ico" aria-hidden="true">👑</span>' +
        '<span class="tips-mini-txt" data-bind="tips-mini-txt">Go Pro</span>' +
      '</div>' +
      '<div class="tp-card" data-bind="tp-card">' +
        '<span class="tp-emoji" data-bind="tp-emoji" aria-hidden="true">👑</span>' +
          '<div class="tp-body">' +
          '<div class="tp-title" data-bind="tp-title">Go Pro</div>' +
          '<div class="tp-text" data-bind="tp-text">Body</div>' +
        '</div>' +
      '</div>',
      'tips-widget',
      { labelledBy: 'tips-widget-title' }
    );
  })();

  // ── Context resolution ────────────────────────────────────────────
  // resolveTipsContext() + getRelevantTips() + tipText() are imported from
  // the shared tipsData.mjs module (single source of truth shared with the
  // full inspector panel).

  function _applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
  }

  function _shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  // ONE rotation per page session, not one per mount.
  //
  // The dashboard mounts its widget grid several times while the first screen
  // settles (profile swap, reconcile passes, hero hydration), and each mount
  // rebuilt the card from a fresh shuffle — so the visible tip changed on every
  // pass and the card appeared to race through the pool on load (user report:
  // "when loading the first time this widget gets updated many times, so I see
  // tips changing very fast"). A re-mount now RESUMES the tip that is on screen
  // (its key survives a reshuffle, and the rotation interval is the only thing
  // that advances it). A page revisited much later is a new reading of "today's
  // tips", so the pool is reshuffled once that window has passed.
  var TIPS_RESUME_MS = 30000;
  var _rotation = null; // { key: tipKey, ts: mountTime }


  function mountTipsWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    // Defensive: a re-mount on a slot that was never unmounted (dashboard
    // arrange/detach flows) must not leak the previous rotation interval.
    if (slotEl.__tipsInterval) {
      clearInterval(slotEl.__tipsInterval);
      slotEl.__tipsInterval = null;
    }
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = _applyI18n(TEMPLATE, locale);

    var dict = (typeof window !== 'undefined' && window.i18nDict) ? window.i18nDict : null;
    var ctx = resolveTipsContext();
    var tips = getRelevantTips(ctx);
    tips = _shuffle(tips);
    // Resume the tip already on screen when this is a re-mount of the same
    // screen (see _rotation): the card must not change its mind about which tip
    // is showing just because the grid re-rendered underneath it.
    var resumeIdx = 0;
    if (_rotation && _rotation.key && (Date.now() - _rotation.ts) < TIPS_RESUME_MS) {
      for (var ri = 0; ri < tips.length; ri++) {
        if (tips[ri] && tips[ri].key === _rotation.key) { resumeIdx = ri; break; }
      }
    }

    var currentIdx = resumeIdx;
    var intervalId = null;
    var paused = false;

    var emojiEl = slotEl.querySelector('[data-bind="tp-emoji"]');
    var titleEl = slotEl.querySelector('[data-bind="tp-title"]');
    var textEl = slotEl.querySelector('[data-bind="tp-text"]');
    var cardEl = slotEl.querySelector('[data-bind="tp-card"]');
    var miniIcoEl = slotEl.querySelector('[data-bind="tips-mini-ico"]');
    var miniTxtEl = slotEl.querySelector('[data-bind="tips-mini-txt"]');

    function showTip(idx) {
      idx = ((idx % tips.length) + tips.length) % tips.length;
      currentIdx = idx;
      var tip = tips[idx];
      // Remembered for the next mount (stamped only when the tip CHANGES, so
      // the resume window measures how long this tip has been on screen: a
      // screen re-rendered a second later resumes it, a page revisited minutes
      // later starts from a fresh shuffle).
      if (tip && tip.key && (!_rotation || _rotation.key !== tip.key)) {
        _rotation = { key: tip.key, ts: Date.now() };
      }
      var txt = tipText(tip, locale, dict);
      if (emojiEl) emojiEl.textContent = tip.emoji;
      if (titleEl) titleEl.textContent = txt.title;
      if (textEl) textEl.textContent = txt.body;
      if (miniIcoEl) miniIcoEl.textContent = tip.emoji;
      if (miniTxtEl) miniTxtEl.textContent = txt.title;
    }

    function nextTip() {
      if (!paused) showTip(currentIdx + 1);
    }

    showTip(currentIdx);
    intervalId = setInterval(nextTip, 8000);

    if (cardEl) {
      cardEl.addEventListener('mouseenter', function () { paused = true; });
      cardEl.addEventListener('mouseleave', function () { paused = false; });
      // Audit D14: the engagement signal, not the mount. This widget is
      // visible by DEFAULT — `RailMounts` treats a catalogue entry with no
      // `hideDefault` as active, and `registerMeta('Tips')` sets none — so it
      // mounts on every dashboard visit. Writing on mount would clear the
      // nudge for every user on their first page load, which is the same dead
      // rule wearing a different hat. The pointer entering the card is the
      // user actually being there; it is also the handler that already pauses
      // the rotation, so it is not new machinery.
      cardEl.addEventListener('mouseenter', function () {
        var shown = tips[currentIdx];
        if (shown && shown.key) markTipViewed(shown.key);
      });
    }

    slotEl.__tipsInterval = intervalId;
  }

  function unmountTipsWidget(slotEl) {
    if (!slotEl) return;
    if (slotEl.__tipsInterval) {
      clearInterval(slotEl.__tipsInterval);
      slotEl.__tipsInterval = null;
    }
    slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountTipsWidget = mountTipsWidget;
    window.unmountTipsWidget = unmountTipsWidget;
    // Test seams: pure, dependency-light so unit tests can exercise the
    // contextual pool without mounting into a real DOM.
    window._tipsResolveText = tipText;
    window._tipsResolveContext = resolveTipsContext;
    window._tipsFilterPool = function (ctx) {
      return getRelevantTips(ctx);
    };
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Tips', {
        mount: mountTipsWidget,
        unmount: unmountTipsWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTipsWidget, unmountTipsWidget };
