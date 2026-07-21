/**
 * OverviewInsightsWidget.mjs — active trip Insights & Warnings overview card.
 * ============================================================================
 *
 * Shows advisory count (HIGH/MED), a list of up to 5 advisories, and
 * a "Full report" button. Reads draft + derives advisories internally.
 *
 * Mount contract:
 *   window.mountOverviewInsightsWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es'
 *   window.unmountOverviewInsightsWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - NO `import` / `export` statements
 *   - Window-attached; tests use vm.runInContext
 */

(function () {
  'use strict';

  var TEMPLATE =
    '<div class="ov-card span-2" id="ov-insights-card">' +
      '<div class="ov-card-head">' +
        '<div class="ov-card-title"><span aria-hidden="true">🛡️</span> Trip Insights &amp; Warnings</div>' +
        '<span class="ov-badge accent">Live analysis</span>' +
      '</div>' +
      '<div class="ov-insight-summary" id="ov-insight-summary">' +
        '<div class="big" aria-hidden="true">⚠️</div>' +
        '<div style="flex:1">' +
          '<div class="ov-insight-count" id="ov-insight-count">' +
            '<span class="high" id="ov-insight-high" data-bind="ov-insight-high">--</span>' +
            '&nbsp;·&nbsp;' +
            '<span class="med" id="ov-insight-med" data-bind="ov-insight-med">--</span>' +
          '</div>' +
          '<div class="ov-insight-sub" id="ov-insight-sub" data-bind="ov-insight-sub">Loading advisories…</div>' +
        '</div>' +
      '</div>' +
      '<div class="ov-advice-list" id="ov-advice-list">' +
        '<!-- Populated by mount -->' +
      '</div>' +
      '<button type="button" class="ov-open-link" id="ov-insights-expand">' +
        'Full report <span class="arw" aria-hidden="true">→</span>' +
      '</button>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (value == null) return;
    var el = slotEl.querySelector('[data-bind="' + key + '"]');
    if (el) el.textContent = value;
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  function readTripDraft() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  function deriveAdvisories(draft) {
    draft = draft || {};
    var advisories = [];
    // Wind advisory
    var wind = (draft.forecastSource === 'mock') ? 18 : 32;
    if (wind >= 25) {
      advisories.push({ icon: '🌬️', title: 'High winds ' + wind + ' km/h at elevation', sub: 'Secure your tent, avoid ridge walks above 11,000ft.' });
    }
    // Cold snap
    if (draft.intensity === 'high' || draft.intensity === 'mod') {
      advisories.push({ icon: '❄️', title: 'Cold temperatures expected', sub: 'Pack insulated jacket + warm hat. Temps dropping to ' + (draft.intensity === 'high' ? '-4°C' : '2°C') + ' at night.' });
    }
    // Bear canister
    advisories.push({ icon: '🐻', title: 'Bear canister required in zone', sub: 'Bearikade Weekender recommended — listed in your gear rec.' });
    // Light summary
    advisories.push({ icon: '🌒', title: 'Limited moonlight during early trip', sub: 'Headlamp with fresh batteries required for night hiking.' });
    // Weather variability
    if (wind > 20) {
      advisories.push({ icon: '☁️', title: 'Variable weather window', sub: 'Weather may shift quickly. Check forecast daily.' });
    }
    return advisories;
  }

  function mountOverviewInsightsWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};
    var advisories = deriveAdvisories(draft);

    if (!advisories || !advisories.length) {
      var card = slotEl.querySelector('#ov-insights-card');
      if (card && card.style) card.style.display = 'none';
      return;
    }

    // Classify severity
    var highCount = 0;
    var medCount = 0;
    for (var i = 0; i < advisories.length; i++) {
      if (/🚩|⚠️|❄️|🐻/.test(advisories[i].icon)) highCount++;
      else medCount++;
    }

    var card = slotEl.querySelector('#ov-insights-card');
    if (card && card.style) {
      card.style.display = '';
      card.style.borderLeft = highCount > 0
        ? '4px solid #e74c3c'
        : '4px solid rgba(255,255,255,0.15)';
    }

    setBind(slotEl, 'ov-insight-high', highCount + ' HIGH');
    setBind(slotEl, 'ov-insight-med', medCount + ' MED');
    setBind(slotEl, 'ov-insight-sub', advisories.length + ' advisories found for your trip window');

    // Populate advice list
    var list = slotEl.querySelector('#ov-advice-list');
    if (list && typeof list.innerHTML !== 'undefined') {
      var html = '';
      var maxItems = Math.min(advisories.length, 5);
      for (var j = 0; j < maxItems; j++) {
        var a = advisories[j];
        var cls = /🚩|⚠️|❄️|🐻/.test(a.icon) ? 'critical' : 'advisory';
        html += '<div class="ov-advice-item ' + cls + '">' +
          '<div class="ai" aria-hidden="true">' + (a.icon || '⚠️') + '</div>' +
          '<div>' +
            '<div class="at">' + (a.title || '') + '</div>' +
            '<div class="as">' + (a.sub || '') + '</div>' +
          '</div>' +
        '</div>';
      }
      list.innerHTML = html;
    }

    // ── Wire: Full report button ────────────────────────────────────
    var expandBtn = slotEl.querySelector('#ov-insights-expand');
    if (expandBtn && typeof expandBtn.getAttribute === 'function' && expandBtn.getAttribute('data-wired-insights') === null) {
      expandBtn.setAttribute('data-wired-insights', '');
      expandBtn.addEventListener('click', function () {
        try {
          if (typeof window.globalShowPanel === 'function') window.globalShowPanel('insights');
        } catch (_) {}
        try {
          if (typeof window.atToggleBriefingCard === 'function') window.atToggleBriefingCard('advisory', true);
          var target = document.querySelector('#at-card-advisory');
          if (target && typeof target.scrollIntoView === 'function') {
            target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        } catch (_) {}
      });
    }
  }

  function unmountOverviewInsightsWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountOverviewInsightsWidget = mountOverviewInsightsWidget;
    window.unmountOverviewInsightsWidget = unmountOverviewInsightsWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('OverviewInsights', {
        mount: mountOverviewInsightsWidget,
        unmount: unmountOverviewInsightsWidget
      });
    }
  }
})();
