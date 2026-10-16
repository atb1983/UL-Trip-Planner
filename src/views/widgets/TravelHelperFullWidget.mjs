/**
 * TravelHelperFullWidget.mjs — the expanded Travel Helper surface.
 * ==================================================================
 *
 * The inspector's own Travel Helper: the SAME filtered advice list the panel's
 * expanded sheet shows — the category pills, the search field, the emergency
 * block and the tip list under their section headers — inside the
 * `at-insp-panel` chrome, with the counts in the head badge.
 *
 * ONE RENDERER, ONE FILTER STATE. The list is rendered by
 * `window.TravelHelperPanel.renderAdviceList()`, not re-implemented here: the
 * markup carries the panel's own classes and `data-tvh-*` hooks, so the panel's
 * document-level delegated listener drives this widget's pills and search field
 * too, and a category picked here is the category the sheet opens on. A second
 * list would be a second place to get the filter, the locale and the emergency
 * rule wrong (AGENTS.md §4.3).
 *
 * It exists for the hosts that want the advice CONTENT inside the inspector
 * chrome rather than the rail sheet — the same relationship CalendarFullWidget
 * has to CalendarPanel.
 *
 * Mount contract:
 *   window.mountTravelHelperFull(slotEl, props) → fills slot.innerHTML
 *   window.unmountTravelHelperFull(slotEl) → clears slot
 *
 * Conventions:
 *   - Real ESM module: explicit `exports`; window bridge for legacy callers.
 *   - `data-panel-name="travelHelper"` + `at-insp-panel` chrome — the FullWidget
 *     inspector-mount contract (AGENTS.md §9.3).
 *   - Reuses the panel's stylesheet (`travel-helper-css`, included by
 *     index-shell.html) — no injected `<style>` block (AGENTS.md §1.3).
 */

'use strict';

var BRAND_ICON = 'assets/svg/plugins/travel tips.svg';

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

function _panel() {
  try { return (typeof window !== 'undefined' && window.TravelHelperPanel) || null; } catch (_) { return null; }
}

/** The counts for the head badge, in the panel's own two stat words. */
function _badge() {
  var p = _panel();
  if (!p || typeof p.readAdvice !== 'function') return '';
  var data = null;
  try { data = p.readAdvice(); } catch (_) { return ''; }
  var emergency = (data && data.emergency ? data.emergency.length : 0);
  var tips = (data && data.tips ? data.tips.length : 0);
  var t = _t('travelHelper.panel.statTips', 'tips');
  var e = _t('travelHelper.panel.statEmergency', 'emergency');
  if (!emergency && !tips) return '';
  return emergency > 0 ? emergency + ' ' + e + ' · ' + tips + ' ' + t : tips + ' ' + t;
}

function template() {
  return '<div class="at-insp-panel" data-panel-name="travelHelper" id="at-insp-travel-helper" role="region" aria-labelledby="at-insp-travel-helper-title">'
    + '<div class="at-insp-panel-head">'
    + '<span class="at-insp-panel-icon" aria-hidden="true">'
    + '<img class="panel-icon-img" src="' + BRAND_ICON.replace(/ /g, '%20') + '" alt="" draggable="false">'
    + '</span>'
    + '<span class="at-insp-panel-title" id="at-insp-travel-helper-title" data-i18n="travelHelper.panel.title">'
    + _esc(_t('travelHelper.panel.title', 'Travel Helper')) + '</span>'
    + '<span class="at-insp-panel-badge" data-bind="at-insp-travel-helper-badge">'
    + _esc(_badge()) + '</span>'
    + '</div>'
    + '<div class="tvhf-body" data-bind="at-insp-travel-helper-body"></div>'
    + '</div>';
}

/** The list itself, from the panel's renderer. Returns '' when the panel is not
 *  loaded — the head stays visible with an empty body rather than a fabricated
 *  list. */
function _listHtml() {
  var p = _panel();
  if (!p || typeof p.renderAdviceList !== 'function') return '';
  try { return p.renderAdviceList() || ''; } catch (_) { return ''; }
}

function renderTravelHelperFull(slotEl) {
  if (!slotEl) return;
  try {
    var body = slotEl.querySelector('[data-bind="at-insp-travel-helper-body"]');
    if (body) body.innerHTML = _listHtml();
    var badge = slotEl.querySelector('[data-bind="at-insp-travel-helper-badge"]');
    if (badge) badge.textContent = _badge();
  } catch (_) { /* an unqueryable slot leaves the template in place */ }
}

function mountTravelHelperFull(slotEl, props) {
  void props;
  if (!slotEl) return;
  slotEl.innerHTML = template();
  renderTravelHelperFull(slotEl);
}

function unmountTravelHelperFull(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  window.mountTravelHelperFull = mountTravelHelperFull;
  window.unmountTravelHelperFull = unmountTravelHelperFull;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('TravelHelperFull', {
      mount: mountTravelHelperFull,
      unmount: unmountTravelHelperFull
    });
  }
}

export { template, renderTravelHelperFull, mountTravelHelperFull, unmountTravelHelperFull };
