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

function _netCfgText(key, fallback, vars) {
  var text = fallback;
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var translated = window.globalT(key);
      if (translated && translated !== key) text = translated;
    }
  } catch (_) { /* best-effort */ }
  if (vars) {
    Object.keys(vars).forEach(function (name) {
      text = String(text).split('{' + name + '}').join(String(vars[name]));
    });
  }
  return text;
}

function _netCfgEsc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function _netCfgSyncError(raw) {
  var err = raw && (raw.lastError || raw.error);
  if (err && typeof err === 'object') err = err.message || err.code || '';
  return String(err == null ? '' : err).trim();
}

function _netCfgSyncWhen(value) {
  if (!value) return '';
  try {
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString();
  } catch (_) { return ''; }
}

function _netCfgSyncRowHtml(record) {
  var rec = record || {};
  var type = rec.type ? String(rec.type) : _netCfgText('shell.network.syncUnknown', 'Unknown change');
  var status = rec.source === 'outbox'
    ? _netCfgText('shell.network.syncRetrying', 'Retry pending')
    : _netCfgText('shell.network.syncFailed', 'Failed');
  var attempts = Math.max(0, Number(rec.attempts) || 0);
  var when = _netCfgSyncWhen(rec.at);
  var error = _netCfgSyncError(rec);
  var attemptsLabel = _netCfgText('shell.network.syncAttemptsLabel', 'Attempts');
  return '<li class="net-cfg-sync-row" data-net-sync-source="' + _netCfgEsc(rec.source || '') + '">'
    + '<div class="net-cfg-sync-row-head">'
    +   '<span class="net-cfg-sync-kind">' + _netCfgEsc(type) + '</span>'
    +   '<span class="net-cfg-sync-status">' + _netCfgEsc(status) + '</span>'
    + '</div>'
    + '<div class="net-cfg-sync-meta">'
    +   (when ? '<span>' + _netCfgEsc(when) + '</span>' : '')
    +   '<span>' + _netCfgEsc(attemptsLabel) + ' ' + attempts + '</span>'
    + '</div>'
    + '<div class="net-cfg-sync-error">' + _netCfgEsc(error || _netCfgText('shell.network.syncErrorFallback', 'No error details recorded')) + '</div>'
    + '</li>';
}

function _netCfgSyncListHtml(records) {
  if (!records || !records.length) {
    return '<li class="net-cfg-sync-empty">' + _netCfgEsc(_netCfgText('shell.network.syncEmpty', 'No failed syncs — queued work retries automatically.')) + '</li>';
  }
  return records.map(_netCfgSyncRowHtml).join('');
}

function _netCfgSyncFocus(scope) {
  var heading = scope && scope.querySelector ? scope.querySelector('[data-net-sync-heading]') : null;
  if (!heading) return;
  try { heading.focus({ preventScroll: true }); } catch (_) { try { heading.focus(); } catch (__) {} }
  try {
    if (typeof heading.scrollIntoView === 'function') {
      var reduce = false;
      try {
        reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      } catch (_) { /* best-effort */ }
      heading.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    }
  } catch (_) { /* best-effort */ }
}

/**
 * Read BOTH queues that feed the popover's failed count: the mutation queue's
 * abandoned records and the trip outbox's items that have already failed a
 * replay. Payloads are deliberately NOT rendered — the log shows the type,
 * attempt count, timestamp and error only.
 */
function _networkConfigPaintSync(scope, focus) {
  var summaryEl = scope && scope.querySelector ? scope.querySelector('[data-net-sync-summary]') : null;
  var listEl = scope && scope.querySelector ? scope.querySelector('[data-net-sync-list]') : null;
  if (!summaryEl || !listEl) return Promise.resolve();

  var queueFailed = [];
  var queuePending = 0;
  try {
    var q = window.OfflineQueueService;
    queueFailed = (q && typeof q.getFailed === 'function') ? (q.getFailed() || []) : [];
    queuePending = (q && typeof q.getPendingCount === 'function') ? (q.getPendingCount() || 0) : 0;
  } catch (_) { queueFailed = []; queuePending = 0; }

  // PENDING and BLOCKED are one queue to the user: an item that stopped
  // retrying is still unsent work, and hiding it here (because it is no longer
  // pending) is how queued trip saves went missing from this list.
  var outboxRead = (window.OfflineOutbox && typeof window.OfflineOutbox.pending === 'function')
    ? Promise.all([
      window.OfflineOutbox.pending().catch(function () { return []; }),
      (typeof window.OfflineOutbox.blocked === 'function')
        ? window.OfflineOutbox.blocked().catch(function () { return []; })
        : Promise.resolve([]),
    ]).then(function (lists) {
      return (lists[0] || []).concat(lists[1] || []);
    }).catch(function () { return []; })
    : Promise.resolve([]);

  return outboxRead.then(function (outboxItems) {
    outboxItems = Array.isArray(outboxItems) ? outboxItems : [];
    var outboxFailed = outboxItems.filter(function (item) {
      return item && ((Number(item.attempts) || 0) > 0 || item.status === 'blocked');
    });
    var records = [];
    queueFailed.forEach(function (item) {
      records.push({
        source: 'queue',
        type: item && item.type,
        attempts: item && item.attempts,
        lastError: item && item.lastError,
        at: item && (item.failedAt || item.updatedAt || item.createdAt),
      });
    });
    outboxFailed.forEach(function (item) {
      records.push({
        source: 'outbox',
        type: item && item.kind,
        attempts: item && item.attempts,
        error: item && item.error,
        at: item && item.createdAt,
      });
    });
    records.sort(function (a, b) { return (Number(b.at) || 0) - (Number(a.at) || 0); });

    var failed = queueFailed.length + outboxFailed.length;
    var pending = queuePending + outboxItems.length;
    summaryEl.textContent = _netCfgText('shell.network.syncSummary',
      '{failed} failed · {pending} queued', { failed: failed, pending: pending });
    listEl.innerHTML = _netCfgSyncListHtml(records);
    if (focus === 'sync') _netCfgSyncFocus(scope);
  }).catch(function () {
    summaryEl.textContent = _netCfgText('shell.network.syncUnavailable', 'Sync activity unavailable.');
    listEl.innerHTML = '';
  });
}


// Inline stroke SVG chrome icons (UI only). Decorative; keep text labels.
function _netSvg(name, fallback) {
  var paths = {
    antenna: '<path d="M12 20v-7"></path><path d="M8 17a5.7 5.7 0 0 1 8 0"></path><path d="M5 14a10 10 0 0 1 14 0"></path><path d="M12 10.5a1.5 1.5 0 1 0 0 .01"></path>',
    plane: '<path d="M17.8 19.2 16 11l3.5-3.5a1.4 1.4 0 0 0-2-2L14 9 5.8 7.2a1 1 0 0 0-1 1.7L8 12l-2 2-2.5-.5L2 15l3.5 1.5L7 20l1.5-1.5L8 16l2-2 3.1 3.2a1 1 0 0 0 1.7-1z"></path>',
    info: '<circle cx="12" cy="12" r="9"></circle><path d="M12 10v6"></path><path d="M12 7h.01"></path>',
    warn: '<path d="M12 4 3 20h18L12 4z"></path><path d="M12 9v4"></path><path d="M12 16h.01"></path>',
    block: '<circle cx="12" cy="12" r="9"></circle><path d="m5.7 5.7 12.6 12.6"></path>',
    check: '<circle cx="12" cy="12" r="9"></circle><path d="m8.5 12.5 2.3 2.3 4.7-5.3"></path>',
    phone: '<rect x="7" y="3.5" width="10" height="17" rx="2"></rect><path d="M11 17h2"></path>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"></path>',
    map: '<path d="M3 6.5 9 4l6 2.5 6-2.5v13L15 19.5 9 17 3 19.5z"></path><path d="M9 4v13"></path><path d="M15 6.5v13"></path>',
    cloud: '<path d="M7 18h9a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.7 1.5A3.5 3.5 0 0 0 7 18z"></path>',
    plug: '<path d="M9 3v5"></path><path d="M15 3v5"></path><path d="M7 8h10v3a5 5 0 0 1-5 5h0a5 5 0 0 1-5-5V8z"></path><path d="M12 16v5"></path>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2"></rect><circle cx="9" cy="10" r="1.5"></circle><path d="m6 16 4-4 3 3 2-2 3 3"></path>',
    chart: '<path d="M4 20h16"></path><rect x="6" y="11" width="3" height="6" rx="1"></rect><rect x="11" y="8" width="3" height="9" rx="1"></rect><rect x="16" y="5" width="3" height="12" rx="1"></rect>',
    reset: '<path d="M20 11a8 8 0 1 0-2.2 5.5"></path><path d="M20 4v7h-7"></path>',
    clock: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>',
    save: '<path d="M5 4h11l3 3v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"></path><path d="M8 4v5h7V4"></path><path d="M9 20v-5h6v5"></path>'
  };
  var p = paths[name] || paths.info;
  var fb = fallback ? String(fallback) : '';
  return '<span class="net-svg-wrap" aria-hidden="true"><svg class="net-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">' + p + '</svg>' + (fb ? '<span class="sr-only">' + fb + '</span>' : '') + '</span>';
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
    ? '<span class="net-cfg-status net-cfg-err">' + _netSvg('plane','') + ' ' + _netCfgEsc(_netCfgText('network.config.status.flight', 'Flight mode active — network requests blocked.')) + '</span>'
    : (!allowOfflineSupport
      ? '<span class="net-cfg-status net-cfg-warn">' + _netSvg('phone','') + ' ' + _netCfgEsc(_netCfgText('network.config.status.offlineDisabled', 'Offline support disabled — app requires internet connection.')) + '</span>'
      : (!exposesConn
        ? '<span class="net-cfg-status net-cfg-warn" title="' + _netCfgEsc(_netCfgText('network.config.status.unknownTypeTitle', 'This browser doesn\'t reveal whether you\'re on WiFi or mobile data. The WiFi-only switch is a best-effort hint here.')) + '">' + _netSvg('info','') + ' ' + _netCfgEsc(_netCfgText('network.config.status.unknownType', 'Can\'t detect your connection type here — WiFi-only is a best-effort hint.')) + '</span>'
        : (!allowMobile && isCellular)
          ? '<span class="net-cfg-status net-cfg-err">' + _netSvg('warn','') + ' ' + _netCfgEsc(_netCfgText('network.config.status.cellularBlocked', 'On cellular — fetches blocked.')) + '</span>'
          : (!allowMobile)
            ? '<span class="net-cfg-status net-cfg-warn">' + _netSvg('block','') + ' ' + _netCfgEsc(_netCfgText('network.config.status.wifiOnly', 'WiFi-only mode active.')) + '</span>'
            : '<span class="net-cfg-status net-cfg-ok">' + _netSvg('check','') + ' ' + _netCfgEsc(_netCfgText('network.config.status.allAllowed', 'All networks allowed.')) + '</span>'));

  return ''
    + '<div class="net-cfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="net-cfg-head">'
    +     '<span class="net-cfg-head-icon" aria-hidden="true">' + _netSvg('antenna','') + '</span>'
    +     '<div class="net-cfg-head-copy">'
    +       '<div class="net-cfg-head-kicker">' + _netCfgEsc(_netCfgText('network.config.kicker', 'Data & Bandwidth')) + '</div>'
    +       '<div class="net-cfg-head-title">' + _netCfgEsc(_netCfgText('network.config.title', 'Network Control')) + '</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-intro">' + _netCfgEsc(_netCfgText('network.config.intro', 'Gate data fetches to WiFi only, enable data compression, and review bandwidth. Changes apply immediately across the app.')) + '</div>'
    +   '<div class="net-cfg-status-row">' + statusChart + '</div>'
    +   '<div class="net-cfg-sync" data-net-sync-activity>'
    +     '<div class="net-cfg-breakdown-title" data-net-sync-heading role="heading" aria-level="3" tabindex="-1">' + _netCfgEsc(_netCfgText('shell.network.syncActivity', 'Sync activity')) + '</div>'
    +     '<div class="net-cfg-sync-summary" data-net-sync-summary role="status" aria-live="polite">…</div>'
    +     '<ul class="net-cfg-sync-list" data-net-sync-list aria-label="' + _netCfgEsc(_netCfgText('shell.network.syncActivity', 'Sync activity')) + '"></ul>'
    +   '</div>'
    +   '<div class="net-cfg-row">'
    +     '<button type="button" role="switch" class="pref-switch net-cfg-switch" data-net-mode="offline" aria-checked="' + (isOffline ? 'true' : 'false') + '" aria-label="' + _netCfgEsc(_netCfgText('network.config.flightMode', 'Flight mode')) + '"></button>'
    +     '<div class="net-cfg-body">'
    +       '<div class="net-cfg-title">' + _netSvg('plane','✈️') + ' ' + _netCfgEsc(_netCfgText('network.config.flightMode', 'Flight mode')) + '</div>'
    +       '<div class="net-cfg-desc">' + _netCfgEsc(_netCfgText('network.config.flightModeDesc', 'Simulate offline conditions. All network requests are blocked.')) + '</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-row">'
    +     '<button type="button" role="switch" class="pref-switch net-cfg-switch" data-net-mode="allowMobileData" aria-checked="' + (allowMobile ? 'true' : 'false') + '" aria-label="' + _netCfgEsc(_netCfgText('network.config.allowMobileData', 'Allow mobile data')) + '"></button>'
    +     '<div class="net-cfg-body">'
    +       '<div class="net-cfg-title">' + _netCfgEsc(_netCfgText('network.config.allowMobileData', 'Allow mobile data')) + '</div>'
    +       '<div class="net-cfg-desc">' + _netCfgEsc(_netCfgText('network.config.allowMobileDataDesc', 'When off, fetches are blocked on cellular connections and only run on WiFi.')) + '</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-row">'
    +     '<button type="button" role="switch" class="pref-switch net-cfg-switch" data-net-mode="saveData" aria-checked="' + (isSaveData ? 'true' : 'false') + '" aria-label="' + _netCfgEsc(_netCfgText('network.config.dataSaver', 'Data saver mode')) + '"></button>'
    +     '<div class="net-cfg-body">'
    +       '<div class="net-cfg-title">' + _netSvg('bolt','⚡') + ' ' + _netCfgEsc(_netCfgText('network.config.dataSaver', 'Data saver mode')) + '</div>'
    +       '<div class="net-cfg-desc">' + _netCfgEsc(_netCfgText('network.config.dataSaverDesc', 'Sends Save-Data headers and minimizes bandwidth usage.')) + '</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-row">'
    +     '<button type="button" role="switch" class="pref-switch net-cfg-switch" data-net-mode="allowOfflineSupport" aria-checked="' + (allowOfflineSupport ? 'true' : 'false') + '" aria-label="' + _netCfgEsc(_netCfgText('network.config.offlineSupport', 'Offline support')) + '"></button>'
    +     '<div class="net-cfg-body">'
    +       '<div class="net-cfg-title">' + _netSvg('phone','📱') + ' ' + _netCfgEsc(_netCfgText('network.config.offlineSupport', 'Offline support')) + '</div>'
    +       '<div class="net-cfg-desc">' + _netCfgEsc(_netCfgText('network.config.offlineSupportDesc', 'Allow the app to cache maps and work offline. When off, the app requires an internet connection.')) + '</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-breakdown">'
    +     '<div class="net-cfg-breakdown-title">' + _netCfgEsc(_netCfgText('network.config.usageTitle', 'Session Usage by Category')) + '</div>'
    +     '<div class="net-cfg-breakdown-grid">'
    +       '<div class="net-cfg-breakdown-item"><span class="net-cfg-cat-label">' + _netSvg('map','') + ' ' + _netCfgEsc(_netCfgText('network.config.cat.maps', 'Maps')) + '</span><span class="net-cfg-cat-val">' + _formatBytes(byCategory.map) + '</span></div>'
    +       '<div class="net-cfg-breakdown-item"><span class="net-cfg-cat-label">' + _netSvg('cloud','') + ' ' + _netCfgEsc(_netCfgText('network.config.cat.weather', 'Weather')) + '</span><span class="net-cfg-cat-val">' + _formatBytes(byCategory.weather) + '</span></div>'
    +       '<div class="net-cfg-breakdown-item"><span class="net-cfg-cat-label">' + _netSvg('plug','') + ' ' + _netCfgEsc(_netCfgText('network.config.cat.apiSync', 'API / Sync')) + '</span><span class="net-cfg-cat-val">' + _formatBytes(byCategory.api) + '</span></div>'
    +       '<div class="net-cfg-breakdown-item"><span class="net-cfg-cat-label">' + _netSvg('image','') + ' ' + _netCfgEsc(_netCfgText('network.config.cat.media', 'Media')) + '</span><span class="net-cfg-cat-val">' + _formatBytes(byCategory.media) + '</span></div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="net-cfg-actions">'
    +     '<button type="button" class="net-cfg-action" data-net-action="tracker">' + _netSvg('chart','') + ' ' + _netCfgEsc(_netCfgText('network.config.openTracker', 'Open Live Tracker')) + '</button>'
    +     '<button type="button" class="net-cfg-action" data-net-action="reset">' + _netSvg('reset','') + ' ' + _netCfgEsc(_netCfgText('network.config.resetSession', 'Reset session')) + '</button>'
    +   '</div>'
    + '</div>';
}

function networkConfigPanelMount(slotEl, props) {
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
            window.globalShowToast(_netCfgText('network.offlineSupport.toastDisabled', 'Offline features disabled — the app will require a connection.'), 'info');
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

  // The popover's failed-sync row opens this panel with { focus: 'sync' }.
  // Paint the live queue log after the controls exist, then focus the section
  // so the tapped diagnostic lands on the thing that was tapped.
  try { _networkConfigPaintSync(slotEl, props && props.focus); } catch (_) {}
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
  badge.innerHTML = _netSvg('clock','') + ' ' + _netCfgEsc(_netCfgText('network.config.saving', 'Saving…'));
  badge._cfgSaveTimer = setTimeout(function () {
    badge.setAttribute('data-state', 'saved');
    badge.innerHTML = _netSvg('check','') + ' ' + _netCfgEsc(_netCfgText('network.config.saved', 'Saved'));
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
