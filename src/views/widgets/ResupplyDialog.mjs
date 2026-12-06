/**
 * ResupplyDialog.mjs — the resupply plan, as a dialog.
 * ====================================================
 *
 * Two surfaces only ever stated the FACT ("Resupply needed · 2.2 L water"): the
 * water card's resupply fuel tile and the hydration widget's carry-limit
 * advisory. This is the one explanation they both open (user request
 * 2026-12-06: "tapping here should open the same resupply dialog … we need the
 * same dialog too"), so neither surface has to grow its own copy.
 *
 * The BODY is the planner's own block — `resupplyPlanHtml` from
 * `HydrationScenarioBlocks.mjs`, the renderer the H&N panel and the full widget
 * already print — so the dialog cannot state a shortfall, a leg or a stop list
 * that disagrees with the planner. The figures come from `tripPlanResult`, the
 * canonical trip plan reader (never a re-derivation here).
 *
 * The single action is "Plan stops", the same door the advisory's own CTA
 * names: the route card OWNS resupply tagging (js/waypoint-checkins.mjs is its
 * store), so this dialog points AT it rather than offering a second place.
 */

import { tripPlanResult } from '/js/services/HydrationScenario.mjs';
import { resupplyPlanHtml } from '/js/widgets/HydrationScenarioBlocks.mjs';
// The leg row's door: the same ledger the water card's tile opens, so a
// shortfall explained here can be acted on in one press.
import { openOnTrailDialog } from '/js/widgets/HydrationOnTrailDialog.mjs';

var CSS_ID = 'td-resupply-dialog-css';

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// The shared `globalT` seam first, then the flat dict (both live in the shell);
// an English fallback keeps the dialog readable before i18n boots.
function _t(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* pre-boot / tests — keep the fallback */ }
  try {
    var dict = typeof window !== 'undefined' && window.i18nDict;
    var entry = dict && dict[key];
    if (entry && typeof entry === 'object') {
      var locale = (typeof window !== 'undefined' && window.localStorage
        && window.localStorage.getItem('td_locale')) || 'en';
      return entry[locale] || entry.en || fallback || key;
    }
  } catch (_) { /* no dict */ }
  return fallback || key;
}

/**
 * Does the plan have anything to say? The plan block renders '' when the engine
 * found no resupply point or no shortfall, and that is the same question here:
 * a dialog with no shortfall in it would be a warning with nothing to warn
 * about. Exported so a caller can decide BEFORE offering the door.
 *
 * @param {?Object} result — `tripPlanResult` output
 * @returns {boolean}
 */
export function resupplyDialogHasPlan(result) {
  return resupplyDialogBodyHtml(result) !== '';
}

/**
 * The dialog body: the planner's own plan block, with its in-panel settings
 * shortcut suppressed (that button belongs to the panel that owns the handler;
 * inside a modal it would be a dead control).
 *
 * @param {?Object} result — `tripPlanResult` output
 * @returns {string} markup, or '' when the plan states no shortfall
 */
export function resupplyDialogBodyHtml(result) {
  // `legAction` asks the block for pressable LEG rows — this is the host that
  // wires them (see `onOpen` in openResupplyDialog).
  return resupplyPlanHtml(result, _t, _esc, { hideConfig: true, legAction: true });
}

function _ensureCss() {
  try {
    var doc = typeof document !== 'undefined' ? document : null;
    if (!doc || !doc.head) return;
    if (doc.getElementById(CSS_ID)) return;
    var style = doc.createElement('style');
    style.id = CSS_ID;
    // The `.htfp-resupply*` rules are global (src/styles/styles/_hydration-blocks.css)
    // — this only drops the block's card margin so it sits inside the dialog
    // body instead of floating in it.
    style.textContent = '.td-rs-dlg .htfp-resupply{margin-top:0;padding:0;border:0;background:transparent}'
      + '.td-rs-dlg .htfp-section-label{display:none}';
    doc.head.appendChild(style);
  } catch (_) { /* a host without head styling still renders the lines */ }
}

/**
 * Open the trip route card — where resupply stops are tagged.
 *
 * Canonical opener first (`globalOpenWidgetFullPanel('TripRoute')` → the
 * TripRouteFull registry variant), the same call the hydration advisory's own
 * CTA makes, with a direct inspector mount as the pre-load fallback.
 */
function _openTripRouteCard() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      if (window.globalOpenWidgetFullPanel('TripRoute')) return;
    }
  } catch (_) { /* fall through to the direct mount */ }
  try {
    if (typeof window !== 'undefined' && window.globalRightInspector
        && typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('TripRouteFull');
    }
  } catch (_) { /* best-effort */ }
}

/**
 * The plan's trip, read through the canonical reader. `null` when there is no
 * plan to read (no trip draft yet, or a partial boot) — the caller then keeps
 * whatever door it already had rather than opening an empty dialog.
 *
 * @param {Object=} opts — `{ draft }` to state the plan for a given draft
 * @returns {?Object}
 */
function _planResult(opts) {
  try {
    var draft = (opts && opts.draft && typeof opts.draft === 'object') ? opts.draft : null;
    return draft ? tripPlanResult(draft) : tripPlanResult();
  } catch (_) {
    return null;
  }
}

/**
 * Show the resupply plan dialog.
 *
 * @param {Object=} opts — `{ draft }` (see `_planResult`), `{ onPlanStops }` to
 *   take over the action (the AT's own route tab, for instance)
 * @returns {?Object} the dialog handle (`{ close, confirm }`), or null when
 *   there is no plan to state or no dialog host on this shell
 */
export function openResupplyDialog(opts) {
  try {
    var show = (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function')
      ? window.globalShowConfirmDialogV2 : null;
    if (!show) return null;
    var body = resupplyDialogBodyHtml(_planResult(opts));
    if (!body) return null;
    _ensureCss();
    return show({
      title: _t('widget.hydration.resupplyAria', 'Resupply plan'),
      messageHtml: '<div class="td-rs-dlg">' + body + '</div>',
      // The action the block's own CTA names, in the dialog's own button row.
      confirmLabel: _t('widget.hydration.resupplyCtaShort', 'Plan stops'),
      cancelLabel: _t('common.close', 'Close'),
      type: 'warning',
      // A LEG ROW OPENS THE LEDGER ON THAT LEG (user request 2026-12-06, build
      // step 1): the row states the shortfall; this is where it is acted on.
      // Delegated from the overlay, so the rows survive a re-render, and the
      // figures travel on the button the block rendered.
      onOpen: function (overlay) {
        if (!overlay || typeof overlay.addEventListener !== 'function') return;
        overlay.addEventListener('click', function (ev) {
          var btn = null;
          try {
            var target = ev && ev.target;
            btn = (target && typeof target.closest === 'function')
              ? target.closest('[data-htfp-resupply-leg]') : null;
          } catch (_) { btn = null; }
          if (!btn) return;
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          var leg = {
            leg: Number(btn.getAttribute('data-resupply-leg')) || 0,
            days: Number(btn.getAttribute('data-resupply-days')) || 0,
            stop: String(btn.getAttribute('data-resupply-stop') || ''),
            waterShortfallL: Number(btn.getAttribute('data-resupply-water')) || 0,
            foodShortfallKg: Number(btn.getAttribute('data-resupply-food')) || 0
          };
          try {
            // The shared dialog is a singleton, so opening this one replaces the
            // plan the reader is looking at rather than stacking on it.
            if (typeof openOnTrailDialog === 'function') openOnTrailDialog({ group: 'supply', leg: leg });
          } catch (_) { /* no dialog host: the press is simply not carried out */ }
        });
      },
      onConfirm: function () {
        if (opts && typeof opts.onPlanStops === 'function') {
          try { opts.onPlanStops(); return; } catch (_) { /* fall through */ }
        }
        _openTripRouteCard();
      }
    });
  } catch (_) {
    return null;
  }
}

export default { openResupplyDialog: openResupplyDialog, resupplyDialogBodyHtml: resupplyDialogBodyHtml, resupplyDialogHasPlan: resupplyDialogHasPlan };
