/**
 * InsightsFullWidget.mjs — Smart Insights inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_INSIGHTS_TEMPLATE + hydration.
 *
 * Mount contract:
 *   window.mountInsightsFull(slotEl, props) -> fills slot.innerHTML + hydrates
 *   window.unmountInsightsFull(slotEl) -> clears slot
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="insights" id="at-insp-insights" role="region" aria-labelledby="at-insp-insights-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDCA1</span>' +
        '<span class="at-insp-panel-title" id="at-insp-insights-title">Smart Insights</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-insights-badge">AI \u00B7 live</span>' +
      '</div>' +
      '<div id="at-insp-insights-list"></div>' +
    '</div>';
  function mountInsightsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft) return;
    var insightsList = slotEl.querySelector('#at-insp-insights-list');
    if (!insightsList) return;
    var adv = null;
    if (typeof window !== 'undefined' && window.atDeriveAdvisories) {
      try { adv = window.atDeriveAdvisories(draft); } catch (_) {}
    }
    if (adv && adv.length) {
      var html = '';
      for (var ai = 0; ai < adv.length; ai++) {
        var a = adv[ai];
        html += '<div class="insp-tip"><span>' + (a.icon || '\uD83D\uDCA1') + '</span><span><strong>' + (a.title || 'Tip') + ':</strong> ' + (a.sub || '') + '</span></div>';
      }
      insightsList.innerHTML = html;
    }
  }
  function unmountInsightsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }
  if (typeof window !== 'undefined') {
    window.InsightsFullTemplate = TEMPLATE;
    window.mountInsightsFull = mountInsightsFull;
    window.unmountInsightsFull = unmountInsightsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('InsightsFull', {
        mount: mountInsightsFull,
        unmount: unmountInsightsFull
      });
    }
  }
})();
