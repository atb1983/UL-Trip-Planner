/**
 * NetworkConfigPanel — inspector-slot config for the Network extension.
 * =================================================================================
 *
 * Network used to be a flat inline section in the Preferences dialog (a
 * WiFi/Mobile segmented switcher + Open Live Tracker / Reset buttons). Per the
 * contextual-settings redesign it is now a Pro extension whose controls live
 * in a dedicated right-side config panel opened from the Network tile's
 * "Configure" button.
 *
 * The mode toggle writes through window.NetworkMonitor.setMode(...) — the same
 * singleton the Live Tracker (NetworkStats.html) and the rest of the app read
 * via NetworkMonitor.getMode() — so no callers elsewhere need to change.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var NETWORK_CONFIG_PANEL_ID = 'network-config';

function _networkConfigBuildBodyHtml() {
  var Nm = window.NetworkMonitor;
  var mode = (Nm && typeof Nm.getMode === 'function') ? Nm.getMode() : { allowMobileData: true };
  var exposesConn = !!(Nm && Nm.exposesConnectionInfo && Nm.exposesConnectionInfo());
  var isCellular = !!(Nm && Nm.isCellular && Nm.isCellular());
  var allowMobile = !!(mode.allowMobileData);

  var statusChart = !exposesConn
    ? '<span class="net-cfg-status net-cfg-warn">Browser doesn’t expose connection info — gate is best-effort.</span>'
    : (!allowMobile && isCellular)
      ? '<span class="net-cfg-status net-cfg-err">⚠️ On cellular — fetches blocked.</span>'
      : (!allowMobile)
        ? '<span class="net-cfg-status net-cfg-warn">🛑 WiFi-only mode active.</span>'
        : '<span class="net-cfg-status net-cfg-ok">✅ All networks allowed.</span>';

  return ''
    + '<div class="net-cfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="net-cfg-intro">Gate data fetches to WiFi only and review your live bandwidth. Changes apply immediately across the app.</div>'
    +   '<div class="net-cfg-status-row">' + statusChart + '</div>'
    +   '<div class="net-cfg-row">'
    +     '<button type="button" role="switch" class="pref-switch net-cfg-switch" data-net-mode="allowMobileData" aria-checked="' + (allowMobile ? 'true' : 'false') + '"></button>'
    +     '<div class="net-cfg-body">'
    +       '<div class="net-cfg-title">📶 Allow mobile data</div>'
    +       '<div class="net-cfg-desc">When off, fetches are blocked on cellular connections and only run on WiFi.</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-actions">'
    +     '<button type="button" class="net-cfg-action" data-net-action="tracker">📊 Open Live Tracker…</button>'
    +     '<button type="button" class="net-cfg-action" data-net-action="reset">↺ Reset session</button>'
    +   '</div>'
  
    + '</div>';
}

function networkConfigPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _networkConfigBuildBodyHtml();

  var switchEl = slotEl.querySelector('.net-cfg-switch');
  if (switchEl) {
    switchEl.addEventListener('click', function () {
      var wasOn = switchEl.getAttribute('aria-checked') === 'true';
      var desired = !wasOn;
      switchEl.setAttribute('aria-checked', desired ? 'true' : 'false');
      if (window.NetworkMonitor && typeof window.NetworkMonitor.setMode === 'function') {
        try { window.NetworkMonitor.setMode({ allowMobileData: desired }); } catch (_) {}
      }
      // Re-render status line in place.
      try { networkConfigPanelRefresh(slotEl); } catch (_) {}
      _networkConfigFlashSave(slotEl);
    });
  }

  slotEl.querySelectorAll('.net-cfg-action').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var action = btn.getAttribute('data-net-action');
      if (action === 'reset' && window.NetworkMonitor && typeof window.NetworkMonitor.resetSession === 'function') {
        try { window.NetworkMonitor.resetSession(); window.networkConfigPanelRefresh(slotEl); } catch (_) {}
      } else if (action === 'tracker') {
        if (typeof window.globalCloseSharedModal === 'function') {
          try { window.globalCloseSharedModal('smc-preferences'); } catch (_) {}
        }
        setTimeout(function () {
          if (typeof window.globalOpenNetworkStatsModal === 'function') {
            try { window.globalOpenNetworkStatsModal(); } catch (_) {}
          }
        }, 100);
      }
    });
  });
}

function networkConfigPanelUnmount() { /* no-op */ }
function networkConfigPanelRefresh(slotEl) {
  // Preserve focus on the switch if present, then rebuild.
  networkConfigPanelMount(slotEl);
}

// Show a "Saving…" → "Saved ✓" badge inside the panel after each toggle.
function _networkConfigFlashSave(scope) {
  var badge = scope && scope.querySelector ? scope.querySelector('[data-cfg-save-badge]') : null;
  if (!badge) return;
  if (badge._cfgSaveTimer) { clearTimeout(badge._cfgSaveTimer); badge._cfgSaveTimer = null; }
  badge.hidden = false;
  badge.setAttribute('data-state', 'saving');
  badge.textContent = '⏳ Saving…';
  badge._cfgSaveTimer = setTimeout(function () {
    badge.setAttribute('data-state', 'saved');
    badge.textContent = '✓ Saved';
    badge._cfgSaveTimer = setTimeout(function () { badge.hidden = true; }, 1400);
  }, 250);
}

var NetworkConfigPanel = {
  mount: networkConfigPanelMount,
  unmount: networkConfigPanelUnmount,
  refresh: networkConfigPanelRefresh,
  getContent: function () { return _networkConfigBuildBodyHtml(); }
};

if (typeof window !== 'undefined') {
  window.NetworkConfigPanel = NetworkConfigPanel;
}
