/**
 * TripQuickWidget.mjs — active-trip dashboard widget.
 * =====================================================================
 *
 * Shows quick-link tiles that jump back into the active trip workspace
 * (proposal/dashboard_mockup.html .trip-quick-widget): Itinerary, Gear,
 * Journal, Crew, Conditions. Each tile flips the shell to the relevant
 * mode/panel.
 *
 * Mount contract (SRP, mirrors sibling widgets + DashboardView.mjs):
 *   window.mountTripQuickWidget(slotEl, props) → fills slot.innerHTML
 *     props.draft:  the active designer draft object (or null)
 *     props.canvas: the #shell-canvas root (for class scoping)
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountTripQuickWidget(slotEl)     → clears slot
 *
 * Conventions (mirrors sibling widgets + AGENTS.md):
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Window-attached; tests use vm.runInContext.
 */

(function () {
  'use strict';

  var EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🧭', 'Quick Access', null, { titleId: 'tq-title', i18nKey: 'widget.title.quickAccess' });
    return window.BaseWidget.container(
      h +
      '<div class="widget-body" style="text-align:center;padding:10px 4px;">' +
        '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.5;">Plan a trip to see quick access tiles here.</div>' +
      '</div>',
      'trip-quick-widget empty',
      { labelledBy: 'tq-title' }
    );
  })();

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('🧭', 'Quick Access',
      '<span data-i18n="dashboard.widget.tripPrep.departs" style="color:var(--accent,#06b6d4);background:rgba(6,182,212,0.1);white-space:nowrap;">Active Trip</span>',
      { titleId: 'tq-title', i18nKey: 'widget.title.quickAccess' });
    return window.BaseWidget.container(
      h +
      '<div class="tp-quick-grid">'+
        '<button type="button" class="tp-quick" data-tp-link="itinerary"><span class="tp-quick-ico" aria-hidden="true">🗺️</span><span class="tp-quick-label">Itinerary</span><span class="tp-quick-sub">Plan · map</span></button>'+
        '<button type="button" class="tp-quick" data-tp-link="gear"><span class="tp-quick-ico" aria-hidden="true">🎒</span><span class="tp-quick-label">Gear list</span><span class="tp-quick-sub" style="color:#10b981;">Packed</span></button>'+
        '<button type="button" class="tp-quick alert" data-tp-link="gearcheck"><span class="tp-quick-ico" aria-hidden="true">⚠️</span><span class="tp-quick-label" style="color:#ef4444;">Gear check</span><span class="tp-quick-sub" style="color:#ef4444;">Attention!</span></button>'+
        '<button type="button" class="tp-quick" data-tp-link="journal"><span class="tp-quick-ico" aria-hidden="true">📓</span><span class="tp-quick-label">Journal</span><span class="tp-quick-sub">Add note</span></button>'+
        '<button type="button" class="tp-quick" data-tp-link="crew"><span class="tp-quick-ico" aria-hidden="true">🧥</span><span class="tp-quick-label">Crew</span><span class="tp-quick-sub">Solo</span></button>'+
        '<button type="button" class="tp-quick" data-tp-link="conditions"><span class="tp-quick-ico" aria-hidden="true">🌡️</span><span class="tp-quick-label" style="color:var(--accent,#06b6d4);">Conditions</span><span class="tp-quick-sub">Trailhead</span></button>'+
      '</div>',
      'featured trip-quick-widget',
      { labelledBy: 'tq-title' }
    );
  })();

  function applyI18n(rootHtml, locale) {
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

  function mountTripQuickWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();

    // Check if there's an active trip draft — hide this widget entirely
    // when no trip is in progress. Reads from localStorage as fallback
    // since the profile system's mountSlots() doesn't pass props.draft.
    var _hasDraft = false;
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        var _raw = window.localStorage.getItem('td_shell_designer_draft');
        if (_raw) {
          var _parsed = JSON.parse(_raw);
          _hasDraft = !!(_parsed && typeof _parsed === 'object' && (_parsed.origin || _parsed.activity));
        }
      } catch (_) {}
    }
    if (!_hasDraft) {
      slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale);
      return;
    }

    slotEl.innerHTML = applyI18n(TEMPLATE, locale);

    var grid = slotEl.querySelector('.tp-quick-grid');
    if (grid && typeof grid.addEventListener === 'function') {
      grid.addEventListener('click', function (ev) {
        var tile = ev.target.closest ? ev.target.closest('.tp-quick') : null;
        if (!tile) return;
        var link = tile.getAttribute('data-tp-link');
        if (!link) return;
        if (typeof window === 'undefined') return;
        if (link === 'gear' || link === 'gearcheck') {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            try { window.globalRightInspector.mountPanel('gear-closet'); } catch (_) {}
          }
        } else if (link === 'crew') {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            try { window.globalRightInspector.mountPanel('crew'); } catch (_) {}
          }
        } else if (link === 'itinerary') {
          // Deep-link to the Today's Plan panel in the deployed workspace.
          try { window.localStorage.setItem('last_active_tab', 'today'); } catch (_) {}
          if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
            try { window.globalShellMode.set('deployed'); } catch (_) {}
          }
        } else if (link === 'conditions') {
          // Deep-link to the Weather Detail panel in the deployed workspace.
          try { window.localStorage.setItem('last_active_tab', 'weather'); } catch (_) {}
          if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
            try { window.globalShellMode.set('deployed'); } catch (_) {}
          }
        } else if (link === 'journal') {
          // Deep-link to the Journal panel in the deployed workspace.
          try { window.localStorage.setItem('last_active_tab', 'journal'); } catch (_) {}
          if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
            try { window.globalShellMode.set('deployed'); } catch (_) {}
          }
        }
      });
    }
  }

  function unmountTripQuickWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountTripQuickWidget = mountTripQuickWidget;
    window.unmountTripQuickWidget = unmountTripQuickWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TripQuick', {
        mount: mountTripQuickWidget,
        unmount: unmountTripQuickWidget
      });
    }
  }
})();
