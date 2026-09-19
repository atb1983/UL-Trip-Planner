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

function _formatBytes(bytes) {
  if (!bytes || typeof bytes !== 'number' || bytes <= 0) return '0 KB';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(2) + ' MB';
}

function _networkConfigBuildBodyHtml() {
  var Nm = window.NetworkMonitor;
  var mode = (Nm && typeof Nm.getMode === 'function') ? Nm.getMode() : { allowMobileData: true, offline: false, saveData: false };
  var snap = (Nm && typeof Nm.getSnapshot === 'function') ? Nm.getSnapshot() : {};
  var byCategory = (snap && snap.byCategory) || { map: 0, weather: 0, api: 0, media: 0, other: 0 };
  var exposesConn = !!(Nm && Nm.exposesConnectionInfo && Nm.exposesConnectionInfo());
  var isCellular = !!(Nm && Nm.isCellular && Nm.isCellular());
  var allowMobile = !!(mode.allowMobileData);
  var isOffline = !!(mode.offline || mode.offlineMode || mode.flightMode);
  var isSaveData = !!(mode.saveData);
  var allowOfflineSupport = mode.allowOfflineSupport !== false;

  var statusChart = isOffline
    ? '<span class="net-cfg-status net-cfg-err">✈️ Flight mode active — network requests blocked.</span>'
    : (!allowOfflineSupport
      ? '<span class="net-cfg-status net-cfg-warn">📱 Offline support disabled — app requires internet connection.</span>'
      : (!exposesConn
        ? '<span class="net-cfg-status net-cfg-warn" title="This browser doesn\'t reveal whether you\'re on WiFi or mobile data (Safari, Firefox private mode, some WebViews). The WiFi-only switch is a best-effort hint here — it may not always be enforced, so data can still load on cellular.">ℹ️ Can\'t detect your connection type here — WiFi-only is a best-effort hint.</span>'
        : (!allowMobile && isCellular)
          ? '<span class="net-cfg-status net-cfg-err">⚠️ On cellular — fetches blocked.</span>'
          : (!allowMobile)
            ? '<span class="net-cfg-status net-cfg-warn">🛑 WiFi-only mode active.</span>'
            : '<span class="net-cfg-status net-cfg-ok">✅ All networks allowed.</span>'));

  return ''
    + '<div class="net-cfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="net-cfg-head">'
    +     '<span class="net-cfg-head-icon" aria-hidden="true">📡</span>'
    +     '<div class="net-cfg-head-copy">'
    +       '<div class="net-cfg-head-kicker">Data &amp; Bandwidth</div>'
    +       '<div class="net-cfg-head-title">Network Control</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-intro">Gate data fetches to WiFi only, enable data compression, and review bandwidth. Changes apply immediately across the app.</div>'
    +   '<div class="net-cfg-status-row">' + statusChart + '</div>'
    +   '<div class="net-cfg-row">'
    +     '<button type="button" role="switch" class="pref-switch net-cfg-switch" data-net-mode="offline" aria-checked="' + (isOffline ? 'true' : 'false') + '" aria-label="Flight mode"></button>'
    +     '<div class="net-cfg-body">'
    +       '<div class="net-cfg-title">✈️ Flight mode</div>'
    +       '<div class="net-cfg-desc">Simulate offline conditions. All network requests are blocked.</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-row">'
    +     '<button type="button" role="switch" class="pref-switch net-cfg-switch" data-net-mode="allowMobileData" aria-checked="' + (allowMobile ? 'true' : 'false') + '" aria-label="Allow mobile data"></button>'
    +     '<div class="net-cfg-body">'
    +       '<div class="net-cfg-title">Allow mobile data</div>'
    +       '<div class="net-cfg-desc">When off, fetches are blocked on cellular connections and only run on WiFi.</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-row">'
    +     '<button type="button" role="switch" class="pref-switch net-cfg-switch" data-net-mode="saveData" aria-checked="' + (isSaveData ? 'true' : 'false') + '" aria-label="Data saver mode"></button>'
    +     '<div class="net-cfg-body">'
    +       '<div class="net-cfg-title">⚡ Data saver mode</div>'
    +       '<div class="net-cfg-desc">Sends Save-Data headers and minimizes bandwidth usage.</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-row">'
    +     '<button type="button" role="switch" class="pref-switch net-cfg-switch" data-net-mode="allowOfflineSupport" aria-checked="' + (allowOfflineSupport ? 'true' : 'false') + '" aria-label="Offline support"></button>'
    +     '<div class="net-cfg-body">'
    +       '<div class="net-cfg-title">📱 Offline support</div>'
    +       '<div class="net-cfg-desc">Allow the app to cache maps and work offline. When off, the app requires an internet connection.</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-breakdown">'
    +     '<div class="net-cfg-breakdown-title">Session Usage by Category</div>'
    +     '<div class="net-cfg-breakdown-grid">'
    +       '<div class="net-cfg-breakdown-item"><span class="net-cfg-cat-label">🗺️ Maps</span><span class="net-cfg-cat-val">' + _formatBytes(byCategory.map) + '</span></div>'
    +       '<div class="net-cfg-breakdown-item"><span class="net-cfg-cat-label">⛅ Weather</span><span class="net-cfg-cat-val">' + _formatBytes(byCategory.weather) + '</span></div>'
    +       '<div class="net-cfg-breakdown-item"><span class="net-cfg-cat-label">🔌 API / Sync</span><span class="net-cfg-cat-val">' + _formatBytes(byCategory.api) + '</span></div>'
    +       '<div class="net-cfg-breakdown-item"><span class="net-cfg-cat-label">🖼️ Media</span><span class="net-cfg-cat-val">' + _formatBytes(byCategory.media) + '</span></div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-actions">'
    +     '<button type="button" class="net-cfg-action" data-net-action="tracker">📊 Open Live Tracker</button>'
    +     '<button type="button" class="net-cfg-action" data-net-action="reset">↺ Reset session</button>'
    +   '</div>'
    + '</div>';
}

function networkConfigPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _networkConfigBuildBodyHtml();

  slotEl.querySelectorAll('.net-cfg-switch').forEach(function (switchEl) {
    switchEl.addEventListener('click', function () {
      var field = switchEl.getAttribute('data-net-mode');
      var wasOn = switchEl.getAttribute('aria-checked') === 'true';
      var desired = !wasOn;
      switchEl.setAttribute('aria-checked', desired ? 'true' : 'false');
      if (window.NetworkMonitor && typeof window.NetworkMonitor.setMode === 'function') {
        try {
          var patch = {};
          patch[field] = desired;
          window.NetworkMonitor.setMode(patch);
        } catch (_) {}
      }
      // When offline support is turned off while already offline, immediately
      // show the blocking modal so the user sees the new behavior.
      if (field === 'allowOfflineSupport' && !desired) {
        var cm = window.ConnectionMonitor;
        var snap = (cm && typeof cm.getSnapshot === 'function') ? cm.getSnapshot() : null;
        var realOffline = snap && snap.status === 'offline';
        if (realOffline && typeof window.showOfflineBlockedModal === 'function') {
          try { window.showOfflineBlockedModal(); } catch (_) {}
        } else if (typeof window.globalShowToast === 'function') {
          try {
            var toastMsg = 'Offline features disabled — the app will require a connection.';
            if (typeof window.globalT === 'function') {
              var translated = window.globalT('network.offlineSupport.toastDisabled');
              if (translated && translated !== 'network.offlineSupport.toastDisabled') toastMsg = translated;
            }
            window.globalShowToast(toastMsg, 'info');
          } catch (_) {}
        }
      }
      // Re-render status line in place.
      try { networkConfigPanelRefresh(slotEl); } catch (_) {}
      _networkConfigFlashSave(slotEl);
    });
  });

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
