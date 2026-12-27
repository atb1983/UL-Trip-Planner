/**
 * DemoDataDialog.mjs — shared "Demo data" explainer dialog + API-key deep link.
 * =============================================================================
 *
 * Generic, visual alternative to the per-widget demo copy that used to live
 * in ScoreWidget (smc-score-demo), InsightsWidget, ForecastWidget, PitchWidget
 * and the *FullWidget banners. Any widget that renders estimated/demo content
 * while a provider key is missing can open the same dialog and land the user
 * directly on the relevant API-key configuration:
 *
 *   window.DemoDataDialog.open({
 *     providerKey: 'openweather',   // focused provider in the API-keys panel
 *     icon: '🎯',
 *     accent / accent2 / accentSoft / accentBorder,   // brand tint (default amber)
 *     titleKey / bodyKey / actionKey / dismissKey,    // i18n keys (globalT)
 *     titleFallback / bodyFallback / ...              // non-i18n fallbacks
 *     customAction: fn              // optional: replace the API-key deep link
 *                                   // with a caller-owned action (e.g. "Set
 *                                   // location" → open the Set Location panel)
 *   });
 *
 *   window.DemoDataDialog.openApiKeyConfig('openweather');
 *     → Preferences (right panel) → API Keys section, then the api-keys
 *       sub-panel focused on the provider's key input (fallback: the
 *       Preferences modal at the API Keys section + card highlight).
 *
 * The dialog uses the shared-modal runtime (globalShowSharedModal) with the
 * stable id `smc-demo-data`. The primary button closes the dialog and runs
 * the deep link: "Add API key" → API-key configuration by default, or a
 * caller-supplied `customAction` (button label via `actionKey`/
 * `actionFallback`) when the demo state is not about a missing key (e.g.
 * missing home location). "Got it" just dismisses.
 *
 * Loaded before the widget modules in index-shell.html via
 *   <?!= include('src/components/DemoDataDialog.mjs'); ?>
 *
 * Attaches ONE documented global: window.DemoDataDialog (registered in
 * scripts/window-namespace-repo-baseline.json). ESM exports kept for the
 * module-block include path.
 *
 * Tests: src/components/DemoDataDialog.tests.js
 */

  'use strict';

  // ── Tiny shared helpers ────────────────────────────────────────────────

  function _dmdEsc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function _dmdT(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      try { return window.globalT(key) || fallback || key; } catch (_) {}
    }
    return fallback || key;
  }

  // ── Dialog CSS (scoped .dmd-*, design tokens) ─────────────────────────
  // Injected once into document.head — mirrors the widget-inline-style
  // pattern (ActiveTripFullWidget etc.). Guarded for test sandboxes without
  // a real DOM.
  var _dmdCssInjected = false;

  function _injectDmdCss() {
    if (_dmdCssInjected) return;
    _dmdCssInjected = true;
    if (typeof document === 'undefined' || !document.head ||
        typeof document.head.appendChild !== 'function') return;
    var css =
      '.dmd{display:flex;flex-direction:column;gap:14px;}' +
      '.dmd-hero{position:relative;overflow:hidden;display:flex;align-items:flex-start;gap:14px;padding:16px;border-radius:14px;' +
        'background:linear-gradient(135deg,var(--dmd-accent-soft,rgba(245,158,11,0.16)) 0%,rgba(15,23,42,0.55) 100%);' +
        'border:1px solid var(--dmd-accent-border,rgba(245,158,11,0.35));}' +
      '.dmd-hero::before{content:"";position:absolute;inset:0;background:radial-gradient(120% 120% at 0% 0%,var(--dmd-accent-soft,rgba(245,158,11,0.22)) 0%,transparent 55%);pointer-events:none;}' +
      '.dmd-hero-ic{position:relative;font-size:32px;line-height:1;filter:drop-shadow(0 4px 12px rgba(0,0,0,0.45));animation:dmdFloat 3.2s ease-in-out infinite;}' +
      '@keyframes dmdFloat{0%,100%{transform:translateY(0);}50%{transform:translateY(-3px);}}' +
      '@media (prefers-reduced-motion:reduce){.dmd-hero-ic{animation:none;}}' +
      '.dmd-hero-copy{position:relative;min-width:0;}' +
      '.dmd-hero-copy strong{display:block;font-family:var(--font-display,"Sora",sans-serif);font-size:15px;font-weight:800;letter-spacing:-0.01em;color:var(--text-primary,#f8fafc);margin-bottom:5px;}' +
      '.dmd-hero-copy p{margin:0;font-size:12px;line-height:1.6;color:var(--text-secondary,#cbd5e1);}' +
      '.dmd-benefits{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}' +
      /* Plain benefit labels — NO border/background/radius so they read as
         informational chips, not clickable buttons (user request). */
      '.dmd-chip{display:flex;align-items:center;gap:6px;padding:4px 2px;font-size:10.5px;font-weight:600;color:var(--text-secondary,#cbd5e1);min-width:0;line-height:1.35;}' +
      '.dmd-chip-ic{font-size:13px;flex:0 0 auto;}' +
      '.dmd-cta-row{display:flex;gap:8px;}' +
      '.dmd-btn{flex:1;min-height:44px;padding:10px 14px;border-radius:10px;font-family:inherit;font-size:12px;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:filter 0.15s ease,transform 0.15s ease,background 0.15s ease;}' +
      '.dmd-btn-primary{color:#fff;background:linear-gradient(135deg,var(--dmd-accent,#f59e0b) 0%,var(--dmd-accent-2,#d97706) 100%);border:1px solid var(--dmd-accent-border,rgba(245,158,11,0.55));box-shadow:0 4px 16px rgba(0,0,0,0.28);}' +
      '.dmd-btn-primary:hover{filter:brightness(1.1);transform:translateY(-1px);}' +
      '.dmd-btn-ghost{background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.14);color:var(--text-secondary,#94a3b8);}' +
      '.dmd-btn-ghost:hover{background:rgba(255,255,255,0.1);color:#fff;}' +
      '.dmd-note{display:flex;align-items:center;gap:6px;margin:0;font-size:10px;color:var(--text-tertiary,#64748b);}';
    var styleEl = document.createElement('style');
    styleEl.textContent = css;
    styleEl.setAttribute('data-dmd-css', '');
    document.head.appendChild(styleEl);
  }

  // ── API-key deep link (Preferences → API Keys → provider form) ────────
  // User request: "Add API key" must open the relevant API-key configuration
  // right panel directly, not just scroll a dialog. Primary path mounts the
  // Preferences full panel at the API Keys section in the right inspector and
  // then opens the api-keys sub-panel focused on the provider's key input
  // (mirrors the setup-card weather CTA in ChromeMounts). Modal fallback for
  // contexts without the right inspector.
  function openApiKeyConfig(providerKey, opts) {
    opts = opts || {};
    providerKey = String(providerKey || 'openweather');
    var inspector = (typeof window !== 'undefined' && window.globalRightInspector) ? window.globalRightInspector : null;
    if (inspector && typeof inspector.openSubPanel === 'function') {
      // Open the API Keys config as a STANDALONE sub-panel: no Preferences
      // sheet mounted behind it (user request: the key panel should show in
      // isolation, not over the full Preferences panel).
      try {
        inspector.openSubPanel('api-keys', {
          title: 'API Keys',
          icon: '🔑',
          props: { focusKey: providerKey },
          standalone: true
        });
        return;
      } catch (_) { /* fall through to the modal fallback */ }
    }
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('apikeys');
        if (typeof window.globalHighlightApiKeyCard === 'function') {
          setTimeout(function () {
            try { window.globalHighlightApiKeyCard(providerKey); } catch (_) {}
          }, 100);
        }
      }
    } catch (_) { /* best-effort */ }
  }

  // ── The visual demo-data dialog ───────────────────────────────────────
  function openDemoDataDialog(opts) {
    opts = opts || {};
    if (typeof window === 'undefined') return;
    // A caller-supplied customAction replaces the API-key deep link (e.g.
    // "Set location" when the demo state is a missing home base). Default
    // (no customAction) keeps the canonical "Add API key" behaviour.
    var actionKind = (opts.customAction && typeof opts.customAction === 'function') ? 'custom' : 'apikeys';
    if (typeof window.globalShowSharedModal !== 'function') {
      // No shared-modal runtime → jump straight to the action.
      if (actionKind === 'custom') {
        try { opts.customAction(); } catch (_) { /* best-effort */ }
        return;
      }
      openApiKeyConfig(opts.providerKey || 'openweather');
      return;
    }
    _injectDmdCss();

    var providerKey = String(opts.providerKey || 'openweather');
    var icon = _dmdEsc(opts.icon || '🎭');
    var title = _dmdT(opts.titleKey || 'widget.demoData.dialog.title', opts.titleFallback || 'Demo data');
    var body = _dmdT(opts.bodyKey || 'widget.demoData.dialog.body',
      opts.bodyFallback || 'This is a preview, not live data, because an API key isn\u2019t connected yet. Add your free key to unlock real conditions at your destination.');
    var actionLabel = _dmdT(opts.actionKey || 'widget.demoData.dialog.action.apiKey',
      opts.actionFallback || (actionKind === 'custom' ? 'Continue' : 'Add API key'));
    var dismissLabel = _dmdT(opts.dismissKey || 'widget.demoData.dialog.dismiss', opts.dismissFallback || 'Maybe later');
    var note = _dmdT(opts.noteKey || 'widget.demoData.dialog.note', opts.noteFallback || 'Keys are stored encrypted and never shown in plaintext.');

    var chips = (opts.chips && opts.chips.length) ? opts.chips : [
      { icon: '🌤️', label: _dmdT('widget.demoData.benefit.live', 'Live conditions') },
      { icon: '📊', label: _dmdT('widget.demoData.benefit.accurate', 'Accurate results') },
      { icon: '🔑', label: _dmdT('widget.demoData.benefit.free', 'Free API key') }
    ];
    var chipsHtml = '';
    for (var ci = 0; ci < chips.length; ci++) {
      chipsHtml += '<span class="dmd-chip"><span class="dmd-chip-ic" aria-hidden="true">' + _dmdEsc(chips[ci].icon || '✨') + '</span>' + _dmdEsc(chips[ci].label) + '</span>';
    }

    var accentVars = '--dmd-accent:' + _dmdEsc(opts.accent || '#f59e0b') + ';'
      + '--dmd-accent-2:' + _dmdEsc(opts.accent2 || '#d97706') + ';'
      + '--dmd-accent-soft:' + _dmdEsc(opts.accentSoft || 'rgba(245,158,11,0.16)') + ';'
      + '--dmd-accent-border:' + _dmdEsc(opts.accentBorder || 'rgba(245,158,11,0.35)') + ';';

    var bodyHtml =
      '<div class="dmd">' +
        '<div class="dmd-hero" style="' + accentVars + '">' +
          '<span class="dmd-hero-ic" aria-hidden="true">' + icon + '</span>' +
          '<div class="dmd-hero-copy"><strong>' + _dmdEsc(title) + '</strong><p>' + _dmdEsc(body) + '</p></div>' +
        '</div>' +
        '<div class="dmd-benefits">' + chipsHtml + '</div>' +
        '<div class="dmd-cta-row">' +
          // Dismiss first, primary action LAST (lands on the right — user
          // request). No key emoji on the action: the hero + benefit chips
          // already carry the icons (duplication cleanup).
          '<button type="button" class="dmd-btn dmd-btn-ghost" data-dmd-action="dismiss">' + _dmdEsc(dismissLabel) + '</button>' +
          '<button type="button" class="dmd-btn dmd-btn-primary" data-dmd-action="' + actionKind + '">' + _dmdEsc(actionLabel) + '</button>' +
        '</div>' +
        '<p class="dmd-note"><span aria-hidden="true">🔒</span> ' + _dmdEsc(note) + '</p>' +
      '</div>';

    // No `icon` in the modal opts: the shared-modal header would duplicate
    // the hero icon (user request).
    var overlay = window.globalShowSharedModal({
      id: 'smc-demo-data',
      title: title,
      bodyHtml: bodyHtml
    });
    if (!overlay || typeof overlay.querySelector !== 'function') return;

    var actionBtn = overlay.querySelector('[data-dmd-action="' + actionKind + '"]');
    if (actionBtn && typeof actionBtn.addEventListener === 'function') {
      actionBtn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (typeof window.globalCloseTopmostModal === 'function') window.globalCloseTopmostModal();
        setTimeout(function () {
          if (actionKind === 'custom') {
            try { opts.customAction(); } catch (_) { /* best-effort */ }
          } else {
            openApiKeyConfig(providerKey);
          }
        }, 60);
      });
    }
    var gotItBtn = overlay.querySelector('[data-dmd-action="dismiss"]');
    if (gotItBtn && typeof gotItBtn.addEventListener === 'function') {
      gotItBtn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (typeof window.globalCloseTopmostModal === 'function') window.globalCloseTopmostModal();
      });
    }
  }

  var DemoDataDialog = {
    open: openDemoDataDialog,
    openApiKeyConfig: openApiKeyConfig
  };

  if (typeof window !== 'undefined') {
    window.DemoDataDialog = DemoDataDialog;
  }

// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { DemoDataDialog, openDemoDataDialog, openApiKeyConfig };
