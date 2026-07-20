/**
 * QuickActionWidget.mjs — P2.1 PR-N — dashboard Quick Action widget.
 * ==================================================================
 *
 * Single Responsibility: render the "Plan New Trip" CTA card.
 * Open/Closed: DashboardView.mjs orchestrates; this widget owns its
 * markup + click behavior. Adding/removing a widget doesn't touch
 * DashboardView beyond a one-line orchestrator call.
 *
 * Mount contract (per SRP, mirrors DashboardView):
 *   window.mountQuickActionWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountQuickActionWidget(slotEl)        → clears slot
 *   window.refreshQuickActionWidget(slotEl, data)  → live-update stats
 *
 * Click behavior:
 *   - Reads window.__tripDesignerReady === true at click time (deferred
 *     read; P2.1 ships before P3.1 ships the TripDesignerView so this
 *     is currently a no-op with a console.warn trace — same contract
 *     as DashboardView's PLAN NEW TRIP hero button).
 *   - On click, calls window.globalShellMode.set('designing') if ready.
 *
 * Service wiring (defensive — gracefully degrades when services aren't
 * registered yet):
 *   - Reads the real Trip Designer localStorage keys:
 *       td_shell_designer_draft     (in-progress trip draft, 0 or 1)
 *       td_shell_designer_presets  (saved presets array)
 *     for the "in progress" stat. Falls back to 0.
 *
 * Conventions (mirrors src/views/DashboardView.mjs + AGENTS.md):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - Auto-attaches to window at module init (no registry needed; the
 *     orchestrator in DashboardView.mjs calls mount directly).
 *
 * Tests: src/views/widgets/QuickActionWidget.tests.js
 */

(function () {
  'use strict';

  // ─── Template (JS string const for test mockability + vm.runInContext) ──
  // Mirrors the .qa-widget block in proposal/dashboard_mockup.html lines 369-388.
  // CSS for the .qa-widget / .qa-widget-cta / .qa-widget-stats classes lives
  // in src/views/DashboardView.html (the widget-grid CSS block).
  const QUICK_ACTION_TEMPLATE =
    '<div class="qa-widget" role="region" aria-labelledby="qa-widget-title" style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'+
      '<div class="w-h" style="display:flex;align-items:center;gap:8px;margin-bottom:12px;">'+
        '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">🚀</span>'+
        '<span class="w-title" id="qa-widget-title" data-i18n="dashboard.widget.quickAction.title" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;">Plan New Trip</span>'+
      '</div>'+
      '<div class="qa-widget-body">'+
        '<button type="button" class="qa-widget-cta" id="qa-widget-cta-start" '+
                'aria-label="Open Trip Designer to plan new adventure" style="width:100%;padding:14px;border-radius:10px;border:1px solid rgba(6,182,212,0.4);background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(59,130,246,0.1));color:var(--accent,#06b6d4);font-size:14px;font-weight:700;cursor:pointer;margin-bottom:12px;font-family:\'Outfit\',sans-serif;">'+
          '<span data-i18n="dashboard.widget.quickAction.cta">🧭 Start Planning</span>'+
        '</button>'+
        '<div class="qa-widget-stats" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">'+
          '<div class="qa-widget-stat" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:7px;text-align:center;"><strong data-bind="qa-stat-setup" style="display:block;font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);">~2 min</strong>'+
            '<span data-i18n="dashboard.widget.quickAction.stat.setupTime" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Setup</span></div>'+
          '<div class="qa-widget-stat" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:7px;text-align:center;"><strong data-bind="qa-stat-presets" style="display:block;font-size:14px;font-weight:800;color:var(--accent,#06b6d4);">4</strong>'+
            '<span data-i18n="dashboard.widget.quickAction.stat.presets" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Presets</span></div>'+
          '<div class="qa-widget-stat" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:7px;text-align:center;"><strong data-bind="qa-stat-in-progress" style="display:block;font-size:14px;font-weight:800;color:#10b981;">0</strong>'+
            '<span data-i18n="dashboard.widget.quickAction.stat.inProgress" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Drafts</span></div>'+
        '</div>'+
      '</div>'+
    '</div>';

  // ─── i18n walker (flat-only, mirrors DashboardView.applyI18n) ──────────
  // Same regex-based substring mutator. Sufficient because the widget
  // template is flat (no nested children inside data-i18n spans). If
  // QUICK_ACTION_TEMPLATE ever gains nested elements with data-i18n,
  // switch to a DOMParser-based walker here.
  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    const dict = window.i18nDict;
    let out = rootHtml;
    out = out.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_match, tag, attrsBefore, key, attrsAfter, inner) {
        const value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
      }
    );
    return out;
  }

  // ─── Locale detection (mirrors DashboardView.detectLocale) ────────────
  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      const stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'en' || stored === 'es') return stored;
    } catch (_) { /* localStorage unavailable */ }
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      const lang = String(navigator.language).slice(0, 2).toLowerCase();
      if (lang === 'en' || lang === 'es') return lang;
    }
    return 'en';
  }

  // ─── Service accessors (defensive — fall back to sensible defaults) ───
  // Count in-progress trips from the real Trip Designer localStorage keys:
  // an in-flight draft (td_shell_designer_draft) + any saved presets.
  function getDraftsCount() {
    if (typeof window === 'undefined') return 0;
    try {
      const ls = window.localStorage;
      if (!ls) return 0;
      let count = 0;
      const draftRaw = ls.getItem('td_shell_designer_draft');
      if (draftRaw) {
        try {
          const draft = JSON.parse(draftRaw);
          if (draft && typeof draft === 'object' && (draft.origin || draft.activity)) count += 1;
        } catch (_) { /* malformed draft — ignore */ }
      }
      const presetsRaw = ls.getItem('td_shell_designer_presets');
      if (presetsRaw) {
        try {
          const presets = JSON.parse(presetsRaw);
          if (Array.isArray(presets)) count += presets.length;
        } catch (_) { /* malformed presets — ignore */ }
      }
      return count;
    } catch (_) { /* fall through */ }
    return 0;
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountQuickActionWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    const locale = props.locale || detectLocale();
    // Prefer the orchestrator's prop override over the defensive repo read
    // (same pattern ConditionsWidget uses for homeLocation/weather). Without
    // this branch, the orchestrator's draftsCount prop is dead code and
    // every test that wants deterministic drafts has to mock
    // window.TripLogsRepository. With it, mount(slotEl, {draftsCount: 7})
    // works as documented.
    const draftsCount = (props && typeof props.draftsCount === 'number')
      ? props.draftsCount
      : getDraftsCount();

    const localized = applyI18n(QUICK_ACTION_TEMPLATE, locale);
    slotEl.innerHTML = localized;

    // Live-update the drafts-in-progress stat (the other 2 stats are
    // static copy and don't change at runtime).
    const inProgressEl = slotEl.querySelector('[data-bind="qa-stat-in-progress"]');
    if (inProgressEl) inProgressEl.textContent = String(draftsCount);

    // Wire the CTA click. Same gate as the hero's PLAN NEW TRIP button:
    // window.__tripDesignerReady === true flips the shell mode.
    const ctaBtn = slotEl.querySelector('#qa-widget-cta-start');
    if (ctaBtn && typeof ctaBtn.addEventListener === 'function') {
      ctaBtn.addEventListener('click', function () {
        if (typeof window === 'undefined') return;
        // P2.10-fix v3 — SINGLE SOURCE OF TRUTH: flip the shell mode.
        // The TripDesignerView.onChange listener handles the mount.
        // Stale-mode guard: if mode was already 'designing', mount
        // directly (the onChange listener was never invoked at init).
        var changed = false;
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          try { changed = window.globalShellMode.set('designing'); } catch (e) {
            if (window.console && window.console.warn) {
              window.console.warn('[QuickActionWidget] shellMode.set("designing") failed:', e && e.message);
            }
          }
        }
        if (!changed) {
          var canvasEl = (typeof document !== 'undefined' && typeof document.getElementById === 'function') ? document.getElementById('shell-canvas') : null;
          if (canvasEl && typeof window.globalMountTripDesignerView === 'function') {
            window.globalMountTripDesignerView(canvasEl);
          }
        }
      });
    }
  }

  function unmountQuickActionWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshQuickActionWidget(slotEl, _data) {
    // Deferred to P2.2: live-update when draft count changes. For now
    // re-mount to pick up fresh drafts count.
    if (slotEl) mountQuickActionWidget(slotEl);
  }

  // ─── Window-attachment + minimal i18n dict seed ───────────────────────
  // We do NOT seed the i18nDict here — the canonical seed lives in
  // DashboardView.html (per AGENTS.md inline i18nDict per-page merge).
  // Tests inject the dict via the buildSandbox override.
  if (typeof window !== 'undefined') {
    window.mountQuickActionWidget = mountQuickActionWidget;
    window.unmountQuickActionWidget = unmountQuickActionWidget;
    window.refreshQuickActionWidget = refreshQuickActionWidget;
  }
})();