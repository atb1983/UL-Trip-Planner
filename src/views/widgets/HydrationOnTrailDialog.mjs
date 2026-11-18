/**
 * HydrationOnTrailDialog.mjs — the On-trail surface of the Hydration &
 * Nutrition card: ONE dialog to log what today eats and drinks.
 *
 * WHY A SECOND SURFACE
 * --------------------
 * The dashboard card is a plan reading: how much water and fuel to carry, how
 * far the meal plan has got. On the trail the question is the opposite one —
 * what has gone into the body today — and the card's only statement about that
 * is a read-only count. This dialog is that count made operable: the plan's
 * water carries and the picked meals, each one press to log, with a meal's
 * press also offering its step-by-step guide.
 *
 * WHAT IT IS NOT
 * --------------
 * It keeps no second opinion about what today contains: the rows are the
 * planner's own (`HydrationAndNutritionTrackerPanel.itemsFor`), the consumed
 * flags are the consumption store's (`td_hnp_consumption_state`), and the
 * step-by-step is the panel's own guide (`openMealGuide`). A water row also
 * mirrors its litres into the ONE intake log, exactly as the Nearby Trails
 * plan row does, so the timeline and the planner's coverage see the drink.
 *
 * Mount: none — `openOnTrailDialog()` is a call, not a slot.
 */

  'use strict';

  var CSS_ID = 'htot-css';
  var INTAKE_SOURCE = 'onTrail';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _t(key, fallback) {
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') {
        var locale = (typeof window !== 'undefined' && window.localStorage
          && window.localStorage.getItem('td_locale')) || 'en';
        return entry[locale] || entry.en || fallback || key;
      }
    } catch (_) {}
    return fallback || key;
  }

  /** Today's date, ISO, in the reader's own timezone. */
  function todayISO(d) {
    var now = d instanceof Date ? d : new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
      + '-' + String(now.getDate()).padStart(2, '0');
  }

  /**
   * The litres a row's own name states ("Water Carry 0.4L" -> 0.4,
   * "500ml" -> 0.5). 0 when it states none — nothing is invented.
   *
   * Same rule the Nearby Trails plan row uses: a row is logged as the amount it
   * names, never as a share of a budget that the reader has to work out.
   */
  function onTrailLitres(name) {
    var m = /(\d+(?:[.,]\d+)?)\s*(ml|l)\b/i.exec(String(name || ''));
    if (!m) return 0;
    var n = Number(String(m[1]).replace(',', '.'));
    if (!(isFinite(n) && n > 0)) return 0;
    return /^ml$/i.test(m[2]) ? n / 1000 : n;
  }

  var _GROUP_ORDER = ['water', 'meals', 'food', 'electrolytes'];

  /** The category the planner filed a row under, with a name fallback. */
  function onTrailCategory(item) {
    var cat = String((item && item.category) || '').toLowerCase();
    if (_GROUP_ORDER.indexOf(cat) !== -1) return cat;
    if (item && item.isMeal) return 'meals';
    var lower = String((item && item.name) || '').toLowerCase();
    if (lower.indexOf('electrolyte') !== -1 || lower.indexOf('tab') !== -1) return 'electrolytes';
    if (lower.indexOf('water') !== -1) return 'water';
    if (lower.indexOf('food') !== -1) return 'food';
    return 'meals';
  }

  /** The rows, bucketed the way the planner groups them. */
  function onTrailGroups(items) {
    var out = { water: [], meals: [], food: [], electrolytes: [] };
    var list = Array.isArray(items) ? items : [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || !it.name) continue;
      var cat = onTrailCategory(it);
      if (!out[cat]) out[cat] = [];
      out[cat].push(it);
    }
    return out;
  }

  /**
   * What the two limit bars state: the plan's water and meals against what has
   * been logged today. Water is counted in the litres its rows name, so a row
   * without a stated amount contributes to neither side (an unknown is not a
   * zero).
   */
  function onTrailTotals(items, state) {
    var list = Array.isArray(items) ? items : [];
    var day = state && typeof state === 'object' ? state : {};
    var totals = {
      waterLoggedL: 0, waterTotalL: 0,
      mealsLogged: 0, mealsTotal: 0,
      logged: 0, total: list.length
    };
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || !it.name) continue;
      var done = day[it.name] === true;
      if (done) totals.logged++;
      var cat = onTrailCategory(it);
      if (cat === 'water') {
        var litres = onTrailLitres(it.name);
        totals.waterTotalL += litres;
        if (done) totals.waterLoggedL += litres;
      } else if (cat === 'meals') {
        totals.mealsTotal++;
        if (done) totals.mealsLogged++;
      }
    }
    totals.waterLoggedL = Math.round(totals.waterLoggedL * 100) / 100;
    totals.waterTotalL = Math.round(totals.waterTotalL * 100) / 100;
    return totals;
  }

  var GROUP_ICON = { water: '💧', meals: '🍱', food: '🥫', electrolytes: '⚡' };
  var GROUP_LABEL = {
    water: ['widget.hydration.onTrailWater', 'Water carry'],
    meals: ['widget.hydration.onTrailMeals', 'Meals'],
    food: ['widget.hydration.onTrailFood', 'Food'],
    electrolytes: ['widget.hydration.onTrailElectrolytes', 'Electrolytes']
  };

  function _bar(key, usedTxt, totalTxt, pct, ariaLabel) {
    return '<div class="htot-limit" data-htot-limit="' + _esc(key) + '">'
      + '<span class="htot-limit-name"><span class="htot-limit-ico" aria-hidden="true">'
        + GROUP_ICON[key] + '</span>' + _esc(_t(GROUP_LABEL[key][0], GROUP_LABEL[key][1])) + '</span>'
      + '<span class="htot-limit-val">' + _esc(usedTxt + ' / ' + totalTxt) + '</span>'
      + '<div class="htot-track" role="img" aria-label="' + _esc(ariaLabel) + '">'
        + '<span class="htot-fill" style="--htot-pct:' + pct + '%"></span>'
      + '</div>'
    + '</div>';
  }

  function _fmt(n) {
    var v = Number(n);
    if (!isFinite(v)) return '0';
    return String(Math.round(v * 100) / 100);
  }

  /**
   * The dialog's body. One row per plan item; a meal's row carries the guide
   * door. Every user-derived string is escaped here — the caller never builds
   * row markup itself.
   */
  function onTrailBodyHtml(items, state) {
    var groups = onTrailGroups(items);
    var totals = onTrailTotals(items, state);
    var day = state && typeof state === 'object' ? state : {};
    var h = '<div class="htot" data-htot-body="1">';

    h += '<div class="htot-head">'
      + '<span class="htot-day">' + _esc(_t('widget.hydration.onTrailToday', 'Today')) + '</span>'
      + '<span class="htot-count" data-htot-count="1">'
        + _esc(_t('widget.hydration.onTrailLogged', '{done} of {total} logged')
          .replace('{done}', String(totals.logged)).replace('{total}', String(totals.total)))
      + '</span></div>';

    if (totals.waterTotalL > 0 || totals.mealsTotal > 0) {
      h += '<div class="htot-limits" role="group" aria-label="'
        + _esc(_t('widget.hydration.onTrailLimitsAria', 'What you have logged against the plan'))
        + '">';
      if (totals.waterTotalL > 0) {
        var wpct = Math.min(100, Math.round((totals.waterLoggedL / totals.waterTotalL) * 100));
        h += _bar('water', _fmt(totals.waterLoggedL) + ' L', _fmt(totals.waterTotalL) + ' L', wpct,
          _t('widget.hydration.onTrailWaterBar', '{used} of {total} L of the water you carry')
            .replace('{used}', _fmt(totals.waterLoggedL)).replace('{total}', _fmt(totals.waterTotalL))
            + ' (' + wpct + '%)');
      }
      if (totals.mealsTotal > 0) {
        var mpct = Math.round((totals.mealsLogged / totals.mealsTotal) * 100);
        h += _bar('meals', String(totals.mealsLogged), String(totals.mealsTotal), mpct,
          _t('widget.hydration.onTrailMealsBar', '{used} of {total} meals eaten')
            .replace('{used}', String(totals.mealsLogged)).replace('{total}', String(totals.mealsTotal))
            + ' (' + mpct + '%)');
      }
      h += '</div>';
    }

    if (!totals.total) {
      h += '<div class="htot-empty" role="status">'
        + _esc(_t('widget.hydration.onTrailEmpty', 'Nothing to log yet — pick meals in the planner and your water carries will appear here.'))
        + '</div>';
      return h + '</div>';
    }

    for (var g = 0; g < _GROUP_ORDER.length; g++) {
      var key = _GROUP_ORDER[g];
      var rows = groups[key] || [];
      if (!rows.length) continue;
      h += '<div class="htot-group" data-htot-group="' + _esc(key) + '">'
        + '<div class="htot-group-head"><span aria-hidden="true">' + GROUP_ICON[key] + '</span> '
          + _esc(_t(GROUP_LABEL[key][0], GROUP_LABEL[key][1])) + '</div>';
      for (var i = 0; i < rows.length; i++) {
        var it = rows[i];
        var on = day[it.name] === true;
        var aria = _t('widget.hydration.onTrailLogAria', 'Log {name} as consumed today')
          .replace('{name}', it.name);
        h += '<div class="htot-row">'
          + '<button type="button" class="htot-log" data-htot-log="' + _esc(it.name) + '"'
            + ' aria-pressed="' + (on ? 'true' : 'false') + '"'
            + ' aria-label="' + _esc((on ? '✓ ' : '') + aria) + '">'
            + '<span class="htot-tick" aria-hidden="true">' + (on ? '✓' : '') + '</span>'
            + '<span class="htot-name">' + _esc(it.name) + '</span>'
          + '</button>'
          + (it.isMeal
            ? '<button type="button" class="htot-cook" data-htot-cook="' + _esc(it.name) + '"'
              + ' aria-label="' + _esc(_t('widget.hydration.onTrailCookAria', 'Show the step-by-step for {name}')
                .replace('{name}', it.name)) + '"'
              + ' title="' + _esc(_t('widget.hydration.onTrailCook', 'Step by step')) + '">'
              + '<span aria-hidden="true">👣</span></button>'
            : '')
        + '</div>';
      }
      h += '</div>';
    }

    return h + '</div>';
  }

  function onTrailCss() {
    return ''
      + '.gconfirm-message .htot{text-align:left}'
      + '.htot{display:flex;flex-direction:column;gap:10px;max-height:min(60vh,520px);overflow:auto;padding:2px;text-align:left}'
      + '.htot-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;color:var(--text-secondary,#94a3b8);font:800 10px/1.3 Inter,system-ui,sans-serif;letter-spacing:.4px;text-transform:uppercase}'
      + '.htot-count{color:#6ee7b7;font-weight:800;text-transform:none;letter-spacing:0}'
      + '.htot-limits{display:grid;gap:8px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07)}'
      + '.htot-limit{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:3px 8px}'
      + '.htot-limit-name{display:flex;align-items:center;gap:5px;min-width:0;color:var(--text-secondary,#94a3b8);font:800 10px/1.2 Inter,system-ui,sans-serif}'
      + '.htot-limit-val{color:#e2e8f0;font:800 10px/1.2 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap}'
      + '.htot-track{grid-column:1/-1;height:5px;border-radius:999px;background:rgba(255,255,255,.09);overflow:hidden}'
      + '.htot-fill{display:block;height:100%;width:var(--htot-pct,0%);border-radius:inherit;background:linear-gradient(90deg,#38bdf8,#60a5fa);transition:width .25s ease}'
      + '.htot-group{display:grid;gap:6px}'
      + '.htot-group-head{display:flex;align-items:center;gap:5px;color:var(--text-tertiary,#64748b);font:850 9px/1.2 Inter,system-ui,sans-serif;letter-spacing:.8px;text-transform:uppercase}'
      + '.htot-row{display:flex;align-items:stretch;gap:6px}'
      + '.htot-log{flex:1;display:flex;align-items:center;gap:8px;min-height:44px;min-width:0;padding:8px 10px;border-radius:9px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);color:var(--text-secondary,#94a3b8);font:700 11px/1.3 Inter,system-ui,sans-serif;text-align:left;cursor:pointer;transition:background .15s ease,border-color .15s ease}'
      + '.htot-log:hover{background:rgba(255,255,255,.06)}'
      + '.htot-log:focus-visible,.htot-cook:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
      + '.htot-log[aria-pressed="true"]{background:rgba(16,185,129,.12);border-color:rgba(16,185,129,.42);color:#6ee7b7}'
      + '.htot-tick{flex:0 0 16px;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;border:1px solid rgba(255,255,255,.22);font-size:10px;line-height:1}'
      + '.htot-log[aria-pressed="true"] .htot-tick{background:rgba(16,185,129,.35);border-color:rgba(16,185,129,.7)}'
      + '.htot-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
      + '.htot-cook{flex:0 0 auto;min-width:44px;min-height:44px;display:inline-flex;align-items:center;justify-content:center;border-radius:9px;border:1px solid rgba(251,146,60,.32);background:rgba(251,146,60,.09);color:#fdba74;font-size:15px;line-height:1;cursor:pointer}'
      + '.htot-cook:hover{background:rgba(251,146,60,.18);border-color:rgba(251,146,60,.55)}'
      + '.htot-empty{padding:14px;border:1px dashed rgba(255,255,255,.14);border-radius:10px;color:var(--text-secondary,#94a3b8);font:600 11px/1.45 Inter,system-ui,sans-serif}'
      + '@media (prefers-reduced-motion:reduce){.htot-fill{transition:none}}';
  }

  function _ensureCss() {
    try {
      var doc = typeof document !== 'undefined' ? document : null;
      if (!doc || !doc.head) return;
      if (doc.getElementById(CSS_ID)) return;
      var style = doc.createElement('style');
      style.id = CSS_ID;
      style.textContent = onTrailCss();
      doc.head.appendChild(style);
    } catch (_) { /* a host without head styling still renders the list */ }
  }

  // ── The two data seams ────────────────────────────────────────────────────
  // Rows: the planner's own list (the consumption card groups them the same
  // way). A page without the panel has no plan to log, so the dialog says so
  // rather than inventing a list.
  function _items() {
    try {
      var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
      if (panel && typeof panel.itemsFor === 'function') return panel.itemsFor(todayISO()) || [];
    } catch (_) {}
    return [];
  }

  function _publishedStore() {
    try {
      return (typeof window !== 'undefined' && window.hnpConsumptionStore) || null;
    } catch (_) { return null; }
  }

  /** The day's flags, through the store seam (or its storage fallback). */
  function _dayState(day) {
    try {
      var store = _publishedStore();
      if (store && typeof store.getConsumption === 'function') return store.getConsumption(day) || {};
      var ls = (typeof window !== 'undefined') ? window.localStorage : null;
      var doc = ls ? JSON.parse(String(ls.getItem('td_hnp_consumption_state') || '') || '{}') : {};
      return (doc && doc[day] && typeof doc[day] === 'object') ? doc[day] : {};
    } catch (_) { return {}; }
  }

  function _announceConsumption() {
    try {
      if (typeof window === 'undefined' || typeof window.CustomEvent !== 'function') return;
      var detail = { source: INTAKE_SOURCE };
      if (typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('td:hnp-consumption-changed', { detail: detail }));
      }
      if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function') {
        document.dispatchEvent(new window.CustomEvent('td:hnp-consumption-changed', { detail: detail }));
      }
    } catch (_) { /* the dialog repaints from its own read anyway */ }
  }

  /**
   * Toggle one row for today. Water rows also move their litres in the ONE
   * intake log, so the timeline and the planner's coverage agree with the tick.
   * Returns the resulting flag.
   */
  function toggleOnTrailItem(name, day) {
    if (!name) return false;
    var key = day || todayISO();
    var wasOn = _dayState(key)[name] === true;
    var store = _publishedStore();
    if (store && typeof store.toggleConsumption === 'function') {
      store.toggleConsumption(key, name);
    } else {
      try {
        var ls = (typeof window !== 'undefined') ? window.localStorage : null;
        if (!ls) return wasOn;
        var doc = JSON.parse(String(ls.getItem('td_hnp_consumption_state') || '') || '{}');
        if (!doc || typeof doc !== 'object') doc = {};
        if (!doc[key] || typeof doc[key] !== 'object') doc[key] = {};
        doc[key][name] = !wasOn;
        ls.setItem('td_hnp_consumption_state', JSON.stringify(doc));
        _announceConsumption();
      } catch (_) { return wasOn; }
    }
    var nowOn = _dayState(key)[name] === true;
    if (nowOn !== wasOn && onTrailCategory({ name: name }) === 'water') {
      _mirrorWater(name, nowOn);
    }
    return nowOn;
  }

  /** Water in, water out — scoped to this row's amount, never the day's drinks. */
  function _mirrorWater(name, on) {
    var litres = onTrailLitres(name);
    if (!(litres > 0)) return;
    try {
      var J = (typeof window !== 'undefined') ? window.JournalService : null;
      if (!J) return;
      var ml = Math.round(litres * 1000);
      if (on && typeof J.appendIntake === 'function') {
        J.appendIntake({ kind: 'water', amountMl: ml, source: INTAKE_SOURCE });
      } else if (!on && typeof J.removeIntake === 'function') {
        J.removeIntake({ kind: 'water', amountMl: ml, source: INTAKE_SOURCE, limit: 1 });
      }
    } catch (_) { /* the tick still stands */ }
  }

  /**
   * Open a meal's step-by-step guide. The guide belongs to the HNP panel: its
   * mount publishes `openMealGuide`, so this door lands on the same pane, steps
   * and timers the panel's own 👣 does. The panel is opened first for a reader
   * who is logging from the dashboard; a second try covers its mount.
   */
  function _openCook(name) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('hydration-and-nutrition');
      }
    } catch (_) { /* the panel may already be open */ }
    var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
    var opened = false;
    try {
      if (panel && typeof panel.openMealGuide === 'function') opened = !!panel.openMealGuide(name);
    } catch (_) { opened = false; }
    if (!opened && typeof setTimeout === 'function') {
      setTimeout(function () {
        try {
          if (panel && typeof panel.openMealGuide === 'function') panel.openMealGuide(name);
        } catch (_) {}
      }, 150);
    }
    return opened;
  }

  /**
   * Show the On-trail dialog. Returns the dialog's control object (or null when
   * the shared dialog is not on the page, so a caller can fall back).
   */
  function openOnTrailDialog() {
    try {
      var show = (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function')
        ? window.globalShowConfirmDialogV2 : null;
      if (!show) return null;
      _ensureCss();
      var state = _dayState(todayISO());
      var api = show({
        title: _t('widget.hydration.onTrailTitle', 'On trail'),
        messageHtml: onTrailBodyHtml(_items(), state),
        closeOnly: true,
        confirmLabel: _t('widget.hydration.onTrailDone', 'Done'),
        confirmTone: 'positive',
        type: 'primary',
        onOpen: function (overlay) {
          if (!overlay || typeof overlay.addEventListener !== 'function') return;
          overlay.addEventListener('click', function (event) {
            var target = event && event.target;
            if (!target || typeof target.closest !== 'function') return;
            var cook = target.closest('[data-htot-cook]');
            if (cook) {
              var cookName = cook.getAttribute('data-htot-cook');
              if (cookName) {
                try { if (api && typeof api.close === 'function') api.close(); } catch (_) {}
                _openCook(cookName);
              }
              return;
            }
            var logBtn = target.closest('[data-htot-log]');
            if (!logBtn) return;
            var name = logBtn.getAttribute('data-htot-log');
            if (!name) return;
            if (event.preventDefault) event.preventDefault();
            if (event.stopPropagation) event.stopPropagation();
            toggleOnTrailItem(name, todayISO());
            var body = null;
            try { body = overlay.querySelector('[data-htot-body]'); } catch (_) { body = null; }
            if (body && typeof body.outerHTML === 'string' && body.parentNode) {
              // Repaint the LIST in place, so the count and the bars move with
              // the tick without the dialog closing under the reader's thumb.
              var holder = body.parentNode;
              var keep = body;
              var next = null;
              try {
                var tmp = document.createElement('div');
                tmp.innerHTML = onTrailBodyHtml(_items(), _dayState(todayISO()));
                next = tmp.firstChild;
              } catch (_) { next = null; }
              if (next && holder && typeof holder.replaceChild === 'function') {
                holder.replaceChild(next, keep);
              }
            }
          });
        }
      });
      return api || null;
    } catch (_) { return null; }
  }

export { openOnTrailDialog, onTrailBodyHtml, onTrailGroups, onTrailTotals, onTrailLitres, onTrailCategory, onTrailCss, todayISO, toggleOnTrailItem };
