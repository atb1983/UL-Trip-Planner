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
    +   '<style>'
    +     '.net-cfg { padding: 4px 2px 8px; color: var(--text-primary, #f8fafc); }'
    +     '.cfg-save-badge { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 10px; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: rgba(245,158,11,0.15); color: #f59e0b; border: 1px solid rgba(245,158,11,0.3); transition: opacity 0.25s; }'
    +     '.cfg-save-badge[data-state="saved"] { background: rgba(16,185,129,0.15); color: #10b981; border-color: rgba(16,185,129,0.3); }'
    +     '.cfg-save-badge[hidden] { display: none; }'
    +     '.net-cfg-intro { font-size: 11px; color: #94a3b8; line-height: 1.5; margin-bottom: 12px; }'
    +     '.net-cfg-status-row { margin-bottom: 12px; }'
    +     '.net-cfg-status { font-size: 11px; font-weight: 700; }'
    +     '.net-cfg-ok { color: #10b981; }'
    +     '.net-cfg-warn { color: #f59e0b; }'
    +     '.net-cfg-err { color: #ff7675; }'
    +     '.net-cfg-row { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; background: linear-gradient(135deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.01) 100%); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; margin-bottom: 8px; }'
    +     '.net-cfg-body { flex: 1; min-width: 0; }'
    +     '.net-cfg-title { font-family: \'Outfit\', sans-serif; font-size: 13px; font-weight: 800; color: var(--text-primary, #f8fafc); }'
    +     '.net-cfg-desc { font-size: 10.5px; color: var(--text-secondary, #94a3b8); line-height: 1.45; margin-top: 2px; }'
    +     '.net-cfg-actions { display: flex; gap: 8px; margin-top: 12px; }'
    +     '.net-cfg-action { flex: 1; background: rgba(6,182,212,0.12); border: 1px solid rgba(6,182,212,0.25); color: #22d3ee; padding: 10px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 11px; transition: background 0.15s; }'
    +     '.net-cfg-action:hover { background: rgba(6,182,212,0.22); }'
    +     '.pref-switch { position: relative; display: inline-block; width: 44px; height: 24px; border-radius: 999px; padding: 0; margin: 0; flex-shrink: 0; background: rgba(255,255,255,0.06); border: 1px solid var(--border-strong, rgba(255,255,255,0.12)); cursor: pointer; outline: none; vertical-align: middle; transition: background-color 0.25s, border-color 0.25s, opacity 0.2s, filter 0.2s; margin-top: 2px; }'
    +     '.pref-switch:hover { border-color: rgba(255,255,255,0.22); }'
    +     '.pref-switch::after { content: \'\'; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #94a3b8; transition: transform 0.25s cubic-bezier(0.4,0,0.2,1), background-color 0.25s, box-shadow 0.25s; pointer-events: none; }'
    +     '.pref-switch[aria-checked="true"] { background: rgba(16,185,129,0.18); border-color: rgba(16,185,129,0.6); }'
    +     '.pref-switch[aria-checked="true"]::after { background: #10b981; transform: translateX(20px); box-shadow: 0 0 8px rgba(16,185,129,0.5); }'
    +     '.pref-switch[aria-checked="true"]::after { content: \'✓\'; color: #0f1225; font-size: 13px; font-weight: 900; line-height: 18px; text-align: center; display: flex; align-items: center; justify-content: center; }'
    +     '.pref-switch:focus-visible { outline: 2px solid rgba(6,182,212,0.55); outline-offset: 2px; }'
    +   '</style>'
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
