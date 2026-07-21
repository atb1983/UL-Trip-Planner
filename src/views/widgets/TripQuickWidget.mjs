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

  var TEMPLATE =
    '<div class="widget featured trip-quick-widget" role="region" aria-labelledby="tq-title" style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'+
      '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">'+
        '<div style="display:flex;align-items:center;gap:8px;">'+
          '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">🧭</span>'+
          '<span class="w-title" id="tq-title" data-i18n="dashboard.widget.tripQuick.title" style="">Quick Access</span>'+
        '</div>'+
        '<span class="w-meta" data-i18n="dashboard.widget.tripPrep.departs" style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.1);padding:2px 7px;border-radius:999px;">Active Trip</span>'+
      '</div>'+
      '<div class="tp-quick-grid" style="display:grid;grid-template-columns:repeat(3,1fr);gap:7px;">'+
        '<button type="button" class="tp-quick" data-tp-link="itinerary" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px 6px;text-align:center;cursor:pointer;transition:all 0.15s;"><span class="tp-quick-ico" aria-hidden="true" style="display:block;font-size:20px;margin-bottom:4px;">🗺️</span><span class="tp-quick-label" style="display:block;font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);">Itinerary</span><span class="tp-quick-sub" style="display:block;font-size:10px;color:var(--text-secondary,#94a3b8);">Plan · map</span></button>'+
        '<button type="button" class="tp-quick" data-tp-link="gear" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px 6px;text-align:center;cursor:pointer;transition:all 0.15s;"><span class="tp-quick-ico" aria-hidden="true" style="display:block;font-size:20px;margin-bottom:4px;">🎒</span><span class="tp-quick-label" style="display:block;font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);">Gear list</span><span class="tp-quick-sub" style="display:block;font-size:10px;color:#10b981;">Packed</span></button>'+
        '<button type="button" class="tp-quick alert" data-tp-link="gearcheck" style="background:rgba(239,68,68,0.06);border:1px solid rgba(239,68,68,0.2);border-radius:10px;padding:10px 6px;text-align:center;cursor:pointer;transition:all 0.15s;"><span class="tp-quick-ico" aria-hidden="true" style="display:block;font-size:20px;margin-bottom:4px;">⚠️</span><span class="tp-quick-label" style="display:block;font-size:10px;font-weight:700;color:#ef4444;">Gear check</span><span class="tp-quick-sub" style="display:block;font-size:10px;color:#ef4444;">Attention!</span></button>'+
        '<button type="button" class="tp-quick" data-tp-link="journal" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px 6px;text-align:center;cursor:pointer;transition:all 0.15s;"><span class="tp-quick-ico" aria-hidden="true" style="display:block;font-size:20px;margin-bottom:4px;">📓</span><span class="tp-quick-label" style="display:block;font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);">Journal</span><span class="tp-quick-sub" style="display:block;font-size:10px;color:var(--text-secondary,#94a3b8);">Add note</span></button>'+
        '<button type="button" class="tp-quick" data-tp-link="crew" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px 6px;text-align:center;cursor:pointer;transition:all 0.15s;"><span class="tp-quick-ico" aria-hidden="true" style="display:block;font-size:20px;margin-bottom:4px;">🧥</span><span class="tp-quick-label" style="display:block;font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);">Crew</span><span class="tp-quick-sub" style="display:block;font-size:10px;color:var(--text-secondary,#94a3b8);">Solo</span></button>'+
        '<button type="button" class="tp-quick" data-tp-link="conditions" style="background:rgba(6,182,212,0.06);border:1px solid rgba(6,182,212,0.2);border-radius:10px;padding:10px 6px;text-align:center;cursor:pointer;transition:all 0.15s;"><span class="tp-quick-ico" aria-hidden="true" style="display:block;font-size:20px;margin-bottom:4px;">🌡️</span><span class="tp-quick-label" style="display:block;font-size:10px;font-weight:700;color:var(--accent,#06b6d4);">Conditions</span><span class="tp-quick-sub" style="display:block;font-size:10px;color:var(--text-secondary,#94a3b8);">Trailhead</span></button>'+
      '</div>'+
    '</div>';

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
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
