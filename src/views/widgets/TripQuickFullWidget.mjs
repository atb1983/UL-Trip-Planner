/**
 * TripQuickFullWidget.mjs — Extended Quick Actions inspector panel.
 * Shows expanded action buttons for common trip tasks.
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="trip-quick" id="at-insp-trip-quick" role="region" aria-labelledby="at-insp-trip-quick-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\u26A1</span>' +
        '<span class="at-insp-panel-title" id="at-insp-trip-quick-title">Quick Actions</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-trip-quick-badge">-- actions</span>' +
      '</div>' +
      '<div class="at-insp-trip-quick-grid" id="at-insp-trip-quick-grid"></div>' +
    '</div>';

  function mountTripQuickFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;

    var actions = [
      { icon: '\uD83D\uDCCB', label: 'New Trip', desc: '\uD83D\uDE80 Plan New Trip' },
      { icon: '\uD83D\uDCCD', label: 'Set Home', desc: '\uD83D\uDCCD Set Location' },
      { icon: '\uD83D\uDEE0\uFE0F', label: 'Gear', desc: '\uD83C\uDF92 Open Gear' },
      { icon: '\uD83D\uDCDD', label: 'Journal', desc: '\uD83D\uDCDD Add Note' },
      { icon: '\uD83D\uDCCA', label: 'Stats', desc: '\uD83D\uDCCA View Stats' },
      { icon: '\uD83D\uDD0D', label: 'Explore', desc: '\uD83D\uDD0D Discover' },
    ];

    var badgeEl = slotEl.querySelector('[data-bind="at-insp-trip-quick-badge"]');
    if (badgeEl) badgeEl.textContent = actions.length + ' actions';

    var gridEl = slotEl.querySelector('#at-insp-trip-quick-grid');
    if (gridEl) {
      var gh = '';
      for (var ai = 0; ai < actions.length; ai++) {
        var a = actions[ai];
        gh += '<button type="button" class="at-insp-trip-quick-btn" data-idx="' + ai + '" title="' + a.label + '">' +
          '<span class="tq-icon">' + a.icon + '</span>' +
          '<span class="tq-label">' + a.label + '</span>' +
          '<span class="tq-action">' + a.desc + '</span>' +
        '</button>';
      }
      gridEl.innerHTML = gh;

      // Wire buttons via addEventListener (no inline onclick)
      var btns = gridEl.querySelectorAll('.at-insp-trip-quick-btn');
      var handlers = [
        function () {
          try { if (typeof window !== 'undefined' && window.globalShellMode) window.globalShellMode.set('designing'); } catch (_) {}
        },
        function () {
          try { if (typeof window !== 'undefined' && window.globalHandleLocationBadgeClick) window.globalHandleLocationBadgeClick(); } catch (_) {}
        },
        function () {
          try { if (typeof window !== 'undefined' && window.globalShowPanel) window.globalShowPanel('gear'); } catch (_) {}
        },
        function () {
          try { var inp = document.getElementById('at-journal-input'); if (inp) inp.focus(); } catch (_) {}
        },
        function () {
          try { if (typeof window !== 'undefined' && window.globalShowPanel) window.globalShowPanel('stats'); } catch (_) {}
        },
        function () {
          try { if (typeof window !== 'undefined' && window.globalShowPanel) window.globalShowPanel('favourites'); } catch (_) {}
        },
      ];
      for (var bi = 0; bi < btns.length && bi < handlers.length; bi++) {
        (function (btn, handler) {
          btn.addEventListener('click', function () { try { handler(); } catch (_) {} });
        })(btns[bi], handlers[bi]);
      }
    }
  }

  function unmountTripQuickFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TripQuickFullTemplate = TEMPLATE;
    window.mountTripQuickFull = mountTripQuickFull;
    window.unmountTripQuickFull = unmountTripQuickFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TripQuickFull', { mount: mountTripQuickFull, unmount: unmountTripQuickFull });
    }
  }
})();
