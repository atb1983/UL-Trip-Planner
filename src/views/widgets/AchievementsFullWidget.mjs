/**
 * AchievementsFullWidget.mjs — Extended Achievements inspector panel.
 * Shows full achievement board with earned and locked badges.
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="achievements" id="at-insp-achievements" role="region" aria-labelledby="at-insp-achievements-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDFC6</span>' +
        '<span class="at-insp-panel-title" id="at-insp-achievements-title">Achievements</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-achievements-badge">--/--</span>' +
      '</div>' +
      '<div class="at-insp-achievements-summary">' +
        '<div class="at-insp-achievements-stat"><span class="k">Earned</span><span class="v" data-bind="at-insp-achievements-earned">--</span></div>' +
        '<div class="at-insp-achievements-stat"><span class="k">Total</span><span class="v" data-bind="at-insp-achievements-total">--</span></div>' +
        '<div class="at-insp-achievements-stat"><span class="k">Progress</span><span class="v" data-bind="at-insp-achievements-pct">--</span></div>' +
      '</div>' +
      '<div class="at-insp-achievements-grid" id="at-insp-achievements-grid"></div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '\"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountAchievementsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var badges = null;
    try {
      if (typeof window !== 'undefined' && window.AchievementsService && typeof window.AchievementsService.list === 'function') {
        badges = window.AchievementsService.list();
      }
    } catch (_) {}
    var gridEl = slotEl.querySelector('#at-insp-achievements-grid');
    if (!badges || !badges.length) {
      setBind(slotEl, 'at-insp-achievements-badge', '0/0');
      setBind(slotEl, 'at-insp-achievements-earned', '0');
      setBind(slotEl, 'at-insp-achievements-total', '0');
      setBind(slotEl, 'at-insp-achievements-pct', '0%');
      if (gridEl) gridEl.innerHTML = '<div class="at-insp-achievements-empty">No achievements yet. Complete trips to earn badges.</div>';
      return;
    }
    var earned = 0;
    for (var bi = 0; bi < badges.length; bi++) {
      if (badges[bi].earned) earned++;
    }
    setBind(slotEl, 'at-insp-achievements-badge', earned + '/' + badges.length);
    setBind(slotEl, 'at-insp-achievements-earned', String(earned));
    setBind(slotEl, 'at-insp-achievements-total', String(badges.length));
    setBind(slotEl, 'at-insp-achievements-pct', Math.round(earned / badges.length * 100) + '%');
    if (gridEl) {
      var gh = '';
      for (var ai = 0; ai < badges.length; ai++) {
        var b = badges[ai];
        var earnedCls = b.earned ? ' earned' : '';
        gh += '<div class="at-insp-achievement-badge' + earnedCls + '">' +
          '<span class="ab-icon">' + (b.icon || '\uD83C\uDFC6') + '</span>' +
          '<span class="ab-name">' + (b.name || 'Badge') + '</span>' +
          '<span class="ab-desc">' + (b.description || '') + '</span>' +
        '</div>';
      }
      gridEl.innerHTML = gh;
    }
  }

  function unmountAchievementsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.AchievementsFullTemplate = TEMPLATE;
    window.mountAchievementsFull = mountAchievementsFull;
    window.unmountAchievementsFull = unmountAchievementsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('AchievementsFull', { mount: mountAchievementsFull, unmount: unmountAchievementsFull });
    }
  }
})();
