/**
 * ChromeMounts.mjs — P1.2 PR-N — Topbar + Footer mount functions.
 * ================================================================
 *
 * Registers the topbar + footer chrome with the shell registry. Each
 * mount function:
 *   1. Sets the slot's innerHTML to its chrome markup (string template
 *      so the DOM is greppable + testable).
 *   2. Populates mode-dependent content via globalShellMode.label().
 *   3. Subscribes to mode changes so the chrome re-renders when the
 *      mode flips via `globalShellMode.set()`.
 *
 * The DOM construction is intentionally inline (string templates) so
 * the chrome is testable + greppable. Future chrome (rail, inspector
 * panel header) follows the same pattern. The DOM strings are scoped
 * to `#shell-topbar` / `#shell-footer` via the styles in Topbar.html +
 * Footer.html.
 *
 * NO `import` statements — references to globalShellRegistry +
 * globalShellMode go via `window.*` because the GAS include pipeline
 * inlines this module into a single `<script type="module">` block in
 * src/views/index-shell.html. Module imports survive the include as
 * literal `import` statements that the browser tries to resolve
 * relative to public/index.html, returning text/html from the Express
 * SPA fallback (P1.1 dev-mode fix).
 *
 * Tests: src/shell/shell.tests.js (groups 14–16)
 */

/**
 * A.1 helper — resolve the user's home coords + name from the canonical
 * Phase 104 PR-N localStorage pair (`user_location_coords`, `user_location_name`).
 * Falls back to the legacy `td_home_location` shape `{lat, lon, city, name}`
 * so users with cached legacy data see real values until they next hit
 * the Set-Location CTA. Returns `{ lat, lon, name }` (any field may be null/empty).
 * Pure / defensive — try/catch on every read.
 */
function _resolveHomeCoords() {
  var out = { lat: null, lon: null, name: '' };
  if (typeof window === 'undefined' || !window.localStorage) return out;
  try {
    var coordRaw = window.localStorage.getItem('user_location_coords');
    if (coordRaw) {
      var coord = JSON.parse(coordRaw);
      if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
        out.lat = coord.lat;
        out.lon = coord.lon;
      }
    }
    var nameRaw = window.localStorage.getItem('user_location_name');
    if (nameRaw) out.name = String(nameRaw);
    if (out.lat !== null && out.name) return out;
  } catch (_) { /* fall through to legacy */ }
  if (out.lat === null) {
    try {
      var locRaw = window.localStorage.getItem('td_home_location');
      if (locRaw) {
        var loc = JSON.parse(locRaw);
        if (loc && typeof loc.lat === 'number' && typeof loc.lon === 'number') {
          out.lat = loc.lat;
          out.lon = loc.lon;
          if (!out.name) out.name = loc.city || loc.name || '';
        }
      }
    } catch (_) { /* swallow */ }
  }
  return out;
}

/**
 * D.1 PR-N — Compute sunrise/sunset from lat/lon using the NOAA
 * solar declination algorithm. Self-contained, no API needed.
 * Returns { sunrise: 'HH:MM AM', sunset: 'HH:MM PM' } or nulls
 * for polar edge cases.
 */
function _computeSunTimes(lat, lon) {
  try {
    var now = new Date();
    var rad = Math.PI / 180;
    var start = new Date(now.getFullYear(), 0, 0);
    var dayOfYear = Math.floor((now - start) / 86400000);
    // Solar declination
    var decl = -23.45 * Math.cos(rad * 360 / 365 * (dayOfYear + 10));
    var latRad = lat * rad;
    var declRad = decl * rad;
    var cosHA = -Math.tan(latRad) * Math.tan(declRad);
    if (cosHA < -1) return { sunrise: null, sunset: null, polarDay: true };
    if (cosHA > 1)  return { sunrise: null, sunset: null, polarNight: true };
    var ha = Math.acos(cosHA) / rad; // degrees
    var haHours = ha / 15;
    var tzOffset = -now.getTimezoneOffset() / 60;
    var sunriseH = 12 - haHours + (tzOffset - lon / 15);
    var sunsetH  = 12 + haHours + (tzOffset - lon / 15);
    function fmt(h) {
      if (h < 0) h += 24;
      if (h >= 24) h -= 24;
      var hrs = Math.floor(h);
      var mins = Math.floor((h - hrs) * 60);
      var ampm = hrs >= 12 ? 'PM' : 'AM';
      var h12 = hrs % 12 || 12;
      return h12 + ':' + (mins < 10 ? '0' : '') + mins + ' ' + ampm;
    }
    return { sunrise: fmt(sunriseH), sunset: fmt(sunsetH) };
  } catch (_) { return { sunrise: null, sunset: null }; }
}

/**
 * D.1 + D.2 PR-N — Refresh topbar weather + user data.
 * Called by other modules when weather data or auth state changes.
 * All parameters optional — only updates what's provided.
 */
function globalRefreshTopbarData(cfg) {
  if (!cfg) return;
  try {
    if (cfg.temperature != null) {
      var tempEl = document.querySelector('#topbar-temp span:last-child');
      if (tempEl) tempEl.textContent = cfg.temperature;
    }
    if (cfg.syncTime != null) {
      window.__topbarLastSync = cfg.syncTime;
    }
    // Refresh the relative sync label from persisted or in-memory timestamp.
    var syncSpan = document.querySelector('#topbar-sync span:last-child');
    if (syncSpan) {
      var lastSync = window.__topbarLastSync || 0;
      // Persist to localStorage so returning users see a real value
      if (lastSync) {
        try { localStorage.setItem('td_last_weather_sync', String(lastSync)); } catch (_) {}
      } else {
        // Read persisted sync time on first call
        try { lastSync = parseInt(localStorage.getItem('td_last_weather_sync') || '0', 10) || 0; } catch (_) {}
      }
      if (lastSync) {
        var ago = Math.round((Date.now() - lastSync) / 1000);
        if (ago < 60) syncSpan.textContent = 'just now';
        else if (ago < 3600) syncSpan.textContent = Math.round(ago / 60) + 'm ago';
        else if (ago < 86400) syncSpan.textContent = Math.round(ago / 3600) + 'h ago';
        else syncSpan.textContent = Math.round(ago / 86400) + 'd ago';
      }
    }
    // Refresh user from auth (avatar image + initial + Pro/Dev pills).
    // Delegates to _renderTopbarUserPill so the refresh path and the
    // mount path produce identical DOM. Falls back to reading the live
    // identity cache when cfg.user is missing required fields.
    if (cfg.user) {
      var id = _resolveUserIdentity();
      if (cfg.user.name) id.displayName = cfg.user.name;
      if (cfg.user.initial) id.initial = cfg.user.initial;
      if (cfg.user.avatarUrl) id.avatarUrl = cfg.user.avatarUrl;
      if (typeof cfg.user.isPro === 'boolean') id.isPro = cfg.user.isPro;
      if (typeof cfg.user.isDeveloper === 'boolean') id.isDeveloper = cfg.user.isDeveloper;
      var refreshUserEl = document.getElementById('topbar-user');
      if (refreshUserEl) _renderTopbarUserPill(refreshUserEl, id);
    }
  } catch (_) { /* best-effort */ }
}

/**
 * Apply the tier CSS classes (mode-pro/mode-basic) to body and shell elements
 * based on mock scenario override or stored user tier settings.
 */
window.globalApplyTierClasses = function () {
  if (typeof document === 'undefined') return;
  const currentTier = (typeof window.globalGetUserTier === 'function') ? window.globalGetUserTier() : 'basic';
  const savedScenario = (window.localStorage && window.localStorage.getItem('mock_scenario')) || 'none';
  const resolvedPro = (savedScenario === 'pro-tier') || (savedScenario !== 'basic-tier' && currentTier === 'pro');
  if (document.body && document.body.classList && typeof document.body.classList.toggle === 'function') {
    document.body.classList.toggle('mode-pro', resolvedPro);
    document.body.classList.toggle('mode-basic', !resolvedPro);
  }
  const shellNode = document.getElementById('shell');
  if (shellNode && shellNode.classList && typeof shellNode.classList.toggle === 'function') {
    shellNode.classList.toggle('mode-pro', resolvedPro);
    shellNode.classList.toggle('mode-basic', !resolvedPro);
  }
};

/**
 * Dynamically render setup and warning banners based on active scenario/state.
 * Positioned inside the hero/header section of the current active canvas view.
 */
window.globalRenderScenarioBanners = function (canvasEl, heroSelector, viewType) {
  if (!canvasEl) return;
  const heroCard = canvasEl.querySelector(heroSelector);
  if (!heroCard || !heroCard.parentNode) return;

  // Clear existing banners
  canvasEl.querySelectorAll('.dashboard-active-trip-banner, .setup-banner, .active-trip-banner-shared').forEach(function (n) {
    if (n && n.parentNode) n.parentNode.removeChild(n);
  });

  const mockScenario = (window.localStorage && window.localStorage.getItem('mock_scenario')) || 'none';

  const _getDesignerDraft = function () {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
      const raw = window.localStorage.getItem('td_shell_designer_draft');
      if (!raw) return null;
      const draft = JSON.parse(raw);
      return (draft && typeof draft === 'object' && (draft.origin || draft.activity)) ? draft : null;
    } catch (_) { return null; }
  };

  const _resolveHomeCoordsName = function () {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    try {
      var coordRaw = window.localStorage.getItem('user_location_coords');
      if (coordRaw) {
        var coord = JSON.parse(coordRaw);
        if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
          var nameRaw = window.localStorage.getItem('user_location_name');
          if (nameRaw) return String(nameRaw);
        }
      }
    } catch (_) {}
    try {
      var locRaw = window.localStorage.getItem('td_home_location');
      if (locRaw) {
        var loc = JSON.parse(locRaw);
        if (loc && typeof loc.lat === 'number' && typeof loc.lon === 'number') {
          return loc.city || loc.name || '';
        }
      }
    } catch (_) {}
    return '';
  };

  let tripsCount = 0;
  if (typeof window !== 'undefined' && window.UserStatsRepository && typeof window.UserStatsRepository.get === 'function') {
    try {
      const stats = window.UserStatsRepository.get();
      if (stats && typeof stats.tripsCount === 'number') {
        tripsCount = stats.tripsCount;
      }
    } catch (_) {}
  }

  let showActiveTrip = (mockScenario === 'active-trip') || (mockScenario === 'none' && _getDesignerDraft());
  let showNoLocation = (mockScenario === 'no-location') || (mockScenario === 'none' && !_resolveHomeCoordsName());
  let showApiKey = (mockScenario === 'missing-key') || (mockScenario === 'none' && window.localStorage && !window.localStorage.getItem('pref_apikey_openweather'));
  let showNewUser = (mockScenario === 'new-user') || (mockScenario === 'none' && tripsCount === 0);

  if (mockScenario !== 'none') {
    showActiveTrip = (mockScenario === 'active-trip');
    showNoLocation = (mockScenario === 'no-location');
    showApiKey = (mockScenario === 'missing-key');
    showNewUser = (mockScenario === 'new-user');
  }

  let locale = 'en';
  if (typeof window !== 'undefined') {
    locale = window.__tripDesignerLocale || (window.globalUserPreferencesStore && window.globalUserPreferencesStore.getLocale()) || 'en';
  }

  const t = function (key, enVal) {
    if (window.i18nDict && window.i18nDict[key]) {
      return window.i18nDict[key][locale] || window.i18nDict[key].en || enVal;
    }
    return enVal;
  };

  if (showActiveTrip && viewType !== 'deployed') {
    const banner = document.createElement('div');
    banner.className = 'dashboard-active-trip-banner active-trip-banner-shared';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    
    let titleText = t('dashboard.activeTrip.title', 'Trip in progress');
    let subText = t('dashboard.activeTrip.sub', 'Your trip is active — check the briefing, pack your gear, or add journal entries.');
    let ctaText = t('dashboard.activeTrip.cta', 'Resume Trip');

    banner.innerHTML = '<span class="atb-emoji" aria-hidden="true">🗺️</span>' +
      '<div class="atb-body"><div class="atb-title">' + titleText + '</div>' +
      '<div class="atb-sub">' + subText + '</div></div>' +
      '<button type="button" class="atb-cta">' + ctaText + '</button>';
      
    const ctaBtn = banner.querySelector('.atb-cta');
    if (ctaBtn) {
      ctaBtn.addEventListener('click', function () {
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('deployed');
        }
      });
    }
    heroCard.parentNode.insertBefore(banner, heroCard.nextSibling);
  }

  if (showNoLocation) {
    const banner = document.createElement('div');
    banner.className = 'setup-banner setup-banner--loc';
    banner.id = 'no-location-banner';
    banner.setAttribute('role', 'status');
    banner.style.display = 'flex';
    banner.style.alignItems = 'center';
    banner.style.gap = '14px';
    banner.style.padding = '14px 20px';
    banner.style.borderRadius = '12px';
    banner.style.marginTop = '10px';
    banner.style.background = 'linear-gradient(135deg, rgba(251,191,36,0.10) 0%, rgba(245,158,11,0.05) 100%)';
    banner.style.border = '1px solid rgba(251,191,36,0.28)';

    banner.innerHTML = '<div class="setup-banner-icon" style="font-size:20px;">📍</div>' +
      '<div class="setup-banner-body" style="flex:1; min-width:0;"><div class="setup-banner-title" style="font-family:\'Outfit\'; font-weight:800; font-size:13px; color:#fff;">Set your home base to unlock local forecasts</div>' +
      '<div class="setup-banner-sub" style="font-size:11px; color:var(--text-mute, #888); margin-top:1px;">We use it for sunrise/sunset, nearby trailheads, and weather on this dashboard.</div></div>' +
      '<div class="setup-banner-actions" style="display:flex; gap:8px; align-items:center;">' +
      '<button type="button" class="setup-banner-btn" style="background: linear-gradient(135deg, #f1c40f 0%, #d35400 100%); color:#fff; border:none; padding:6px 12px; border-radius:6px; font-weight:700; cursor:pointer;">📍 Set Location</button>' +
      '<button type="button" class="setup-banner-dismiss" style="background:transparent; border:none; color:var(--text-mute, #888); cursor:pointer; font-size:14px; margin-left:10px;">✕</button></div>';

    const ctaBtn = banner.querySelector('.setup-banner-btn');
    if (ctaBtn) {
      ctaBtn.addEventListener('click', function () {
        if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('set-location');
        }
      });
    }
    const dismissBtn = banner.querySelector('.setup-banner-dismiss');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () { banner.style.display = 'none'; });
    }
    heroCard.parentNode.insertBefore(banner, heroCard.nextSibling);
  }

  if (showApiKey) {
    const banner = document.createElement('div');
    banner.className = 'setup-banner setup-banner--key';
    banner.id = 'apikey-banner';
    banner.setAttribute('role', 'status');
    banner.style.display = 'flex';
    banner.style.alignItems = 'center';
    banner.style.gap = '14px';
    banner.style.padding = '14px 20px';
    banner.style.borderRadius = '12px';
    banner.style.marginTop = '10px';
    banner.style.background = 'linear-gradient(135deg, rgba(239,68,68,0.10) 0%, rgba(251,146,60,0.05) 100%)';
    banner.style.border = '1px solid rgba(239,68,68,0.28)';

    banner.innerHTML = '<div class="setup-banner-icon" style="font-size:20px;">🔑</div>' +
      '<div class="setup-banner-body" style="flex:1; min-width:0;"><div class="setup-banner-title" style="font-family:\'Outfit\'; font-weight:800; font-size:13px; color:#fff;">Weather Forecast plugin needs an OpenWeather API key</div>' +
      '<div class="setup-banner-sub" style="font-size:11px; color:var(--text-mute, #888); margin-top:1px;">Add a key in Preferences → Integrations to unlock live temperatures and condition updates.</div></div>' +
      '<div class="setup-banner-actions" style="display:flex; gap:8px; align-items:center;">' +
      '<button type="button" class="setup-banner-btn" style="background: linear-gradient(135deg, #f87171 0%, #ef4444 100%); color:#fff; border:none; padding:6px 12px; border-radius:6px; font-weight:700; cursor:pointer;">🔑 Add API key</button>' +
      '<button type="button" class="setup-banner-dismiss" style="background:transparent; border:none; color:var(--text-mute, #888); cursor:pointer; font-size:14px; margin-left:10px;">✕</button></div>';

    const ctaBtn = banner.querySelector('.setup-banner-btn');
    if (ctaBtn) {
      ctaBtn.addEventListener('click', function () {
        if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('preferences', { section: 'sec-network' });
        }
      });
    }
    const dismissBtn = banner.querySelector('.setup-banner-dismiss');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () { banner.style.display = 'none'; });
    }
    heroCard.parentNode.insertBefore(banner, heroCard.nextSibling);
  }

  if (showNewUser && viewType === 'dashboard') {
    const banner = document.createElement('div');
    banner.className = 'setup-banner setup-banner--new';
    banner.id = 'new-user-banner';
    banner.setAttribute('role', 'status');
    banner.style.display = 'flex';
    banner.style.alignItems = 'center';
    banner.style.gap = '14px';
    banner.style.padding = '14px 20px';
    banner.style.borderRadius = '12px';
    banner.style.marginTop = '10px';
    banner.style.background = 'linear-gradient(135deg, rgba(6,182,212,0.1) 0%, rgba(16,185,129,0.05) 100%)';
    banner.style.border = '1px solid rgba(6,182,212,0.28)';

    banner.innerHTML = '<div class="setup-banner-icon" style="font-size:20px;">👋</div>' +
      '<div class="setup-banner-body" style="flex:1; min-width:0;"><div class="setup-banner-title" style="font-family:\'Outfit\'; font-weight:800; font-size:13px; color:#fff;">Welcome to Trip Dialed!</div>' +
      '<div class="setup-banner-sub" style="font-size:11px; color:var(--text-mute, #888); margin-top:1px;">Get started by customizing your gear closet, adding your adventure partners, or creating a trip.</div></div>' +
      '<div class="setup-banner-actions" style="display:flex; gap:8px; align-items:center;">' +
      '<button type="button" class="setup-banner-btn" style="background: linear-gradient(135deg, #06b6d4 0%, #0891b2 100%); color:#fff; border:none; padding:6px 12px; border-radius:6px; font-weight:700; cursor:pointer;">🗺️ Plan a Trip</button>' +
      '<button type="button" class="setup-banner-dismiss" style="background:transparent; border:none; color:var(--text-mute, #888); cursor:pointer; font-size:14px; margin-left:10px;">✕</button></div>';

    const ctaBtn = banner.querySelector('.setup-banner-btn');
    if (ctaBtn) {
      ctaBtn.addEventListener('click', function () {
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('designing');
        }
      });
    }
    const dismissBtn = banner.querySelector('.setup-banner-dismiss');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () { banner.style.display = 'none'; });
    }
    heroCard.parentNode.insertBefore(banner, heroCard.nextSibling);
  }
};

/**
 * Topbar mount: brand on the left, mode badge in the center, status
 * dot on the right. All three zones are read-only (no interactive
 * elements) — the 28px chrome strip has no room for 44×44px touch
 * targets per AGENTS.md §6.2 / WCAG 2.5.5.
 */
function globalMountTopbar(container) {
  if (!container) return;
  container.innerHTML = `
    <div class="topbar-inner">
      <div class="topbar-left">
        <span class="topbar-brand">
          <span class="topbar-brand-icon" aria-hidden="true">🏔️</span>
          <span class="topbar-brand-text">TRIP DIALED</span>
        </span>
        <span class="topbar-shell-version" data-shell-version="v2" aria-label="Workspace shell version 2" title="New workspace shell — default since P1.5">SHELL v2</span>
        <select id="scenario-switcher" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #fff; font-size: 10px; border-radius: 4px; padding: 1px 4px; margin-left: 10px; outline: none; cursor: pointer; height: 18px; vertical-align: middle;">
          <option value="none">-- Select Scenario --</option>
          <option value="active-trip">Active Trip</option>
          <option value="no-location">No Location Set</option>
          <option value="missing-key">Missing API Key</option>
          <option value="new-user">New User</option>
          <option value="basic-tier">Basic Tier</option>
          <option value="pro-tier">Pro Tier</option>
        </select>
      </div>
      <span id="topbar-mode-badge" class="topbar-mode-badge" role="status" aria-live="polite" aria-atomic="true"></span>
      <div class="topbar-right">
        <span class="topbar-draft-pill" id="topbar-draft-pill" role="status" aria-live="polite" aria-atomic="true" style="display: none;" title="Draft auto-saved">
          <span aria-hidden="true">📝</span> <span id="topbar-draft-pill-text">Draft auto-saved</span>
        </span>
        <span class="topbar-status-dot" role="status" aria-live="polite" aria-atomic="true">
          <span class="topbar-status-dot-led" aria-hidden="true"></span>
          <span class="topbar-status-dot-label">ONLINE</span>
        </span>
        <span class="topbar-context-chip" id="topbar-sunrise" title="Sunrise time">
          <span aria-hidden="true">☀️</span> <span data-i18n="shell.topbar.sunrise">--:--</span>
        </span>
        <span class="topbar-context-chip" id="topbar-sunset" title="Sunset time">
          <span aria-hidden="true">🌅</span> <span data-i18n="shell.topbar.sunset">--:--</span>
        </span>
        <span class="topbar-context-chip" id="topbar-temp" title="Temperature">
          <span aria-hidden="true">🌡️</span> <span data-i18n="shell.topbar.temp">—°</span>
        </span>
        <span class="topbar-context-chip" id="topbar-location" title="Current location">
          <span aria-hidden="true">📍</span> <span data-i18n="shell.topbar.location">Location</span>
        </span>
        <span class="topbar-sync" id="topbar-sync" title="Last sync">
          <span data-i18n="shell.topbar.synced">synced</span> <span data-i18n="shell.topbar.justNow">just now</span>
        </span>
        <span class="topbar-user-pill" id="topbar-user" title="User profile">
          <span class="topbar-user-avatar" aria-hidden="true"><span class="topbar-user-avatar-initial">?</span></span>
          <span class="topbar-user-name" data-i18n="shell.topbar.guest">Guest</span>
        </span>
      </div>
    </div>
  `;
  const badge = container.querySelector('#topbar-mode-badge');
  if (!badge) return;
  const render = (mode) => {
    if (typeof window === 'undefined' || !window.globalShellMode) return;
    badge.textContent = window.globalShellMode.label(mode);
    badge.dataset.mode = mode;
  };
  const initial = (window.globalShellMode && window.globalShellMode.currentMode) || 'dashboard';
  render(initial);
  if (window.globalShellMode && typeof window.globalShellMode.onChange === 'function') {
    window.globalShellMode.onChange(render);
  }

  // Set initial body tier class based on current state
  if (typeof window.globalApplyTierClasses === 'function') {
    window.globalApplyTierClasses();
  }

  const savedScenario = (window.localStorage && window.localStorage.getItem('mock_scenario')) || 'none';
  const switcher = container.querySelector('#scenario-switcher');
  if (switcher && typeof switcher.addEventListener === 'function') {
    switcher.value = savedScenario;
    switcher.addEventListener('change', function () {
      const val = switcher.value;
      if (window.localStorage) window.localStorage.setItem('mock_scenario', val);

      if (val === 'basic-tier') {
        if (typeof window.globalSetUserTierPersist === 'function') {
          window.globalSetUserTierPersist('basic');
        }
      } else if (val === 'pro-tier') {
        if (typeof window.globalSetUserTierPersist === 'function') {
          window.globalSetUserTierPersist('pro');
        }
      }

      if (typeof window.globalApplyTierClasses === 'function') {
        window.globalApplyTierClasses();
      }

      // Re-trigger topbar updates
      const userPillEl = container.querySelector('#topbar-user');
      if (userPillEl) {
        _renderTopbarUserPill(userPillEl, _resolveUserIdentity());
      }

      // Re-mount the active canvas view to reflect updated scenarios
      const canvasEl = document.getElementById('shell-canvas');
      if (canvasEl) {
        const activeMode = (window.globalShellMode && window.globalShellMode.currentMode) || 'dashboard';
        if (activeMode === 'dashboard' && typeof window.globalMountDashboardView === 'function') {
          window.globalMountDashboardView(canvasEl);
        } else if (activeMode === 'designing' && typeof window.globalMountTripDesignerView === 'function') {
          window.globalMountTripDesignerView(canvasEl);
        } else if (activeMode === 'deployed' && typeof window.globalMountActiveTripView === 'function') {
          window.globalMountActiveTripView(canvasEl);
        }
      }
    });
  }

  // --- D.1 PR-N: Populate topbar data from real sources ---
  // Sunrise + sunset: compute from lat/lon using NOAA solar calculator.
  // Temperature + synced: populated when weather data becomes available
  // via globalRefreshTopbarData().
  // A.1 fix — localStorage key unification. EVERY setter in the codebase
  // (Phase 104 PR-N location prompt, MapView select, TripDesignerView
  // location validator, ModalsController handlers, DialogSavedLocation,
  // Login onboarding, FloatingWeatherWidget) writes to the canonical
  // `user_location_coords` + `user_location_name` pair. The topbar was the
  // only consumer to read the orphan `td_home_location` key, so the sun
  // + location chips stayed stuck at `--:--`/fallback forever for real
  // users. Read canonical first, fall back to legacy for cached users.
  try {
    let lat = null, lon = null;
    try {
      var homed = _resolveHomeCoords();
      if (homed && typeof homed.lat === 'number' && typeof homed.lon === 'number') {
        lat = homed.lat; lon = homed.lon;
      }
    } catch (_) { /* best-effort */ }
    if (lat != null && lon != null) {
      const times = _computeSunTimes(lat, lon);
      // Compute-and-write the sun chips + location chip on every topbar mount.
      // Earlier the topbar mount only wrote these on a later `globalRefreshTopbarData`
      // call (which never fired for users without OpenWeather key). Computing
      // directly here keeps the chips in sync with whatever canonical location
      // the user has set, even on cold-start.
      const sunEl = container.querySelector('#topbar-sunrise');
      const setEl = container.querySelector('#topbar-sunset');
      if (sunEl && times.sunrise) {
        const span = sunEl.querySelector('span:last-child');
        if (span) span.textContent = times.sunrise;
      }
      if (setEl && times.sunset) {
        const span = setEl.querySelector('span:last-child');
        if (span) span.textContent = times.sunset;
      }
    }
  } catch (_) { /* swallow */ }
  try {
    // Location chip — same canonical-keys fix as the sun chips above.
    // Falls back to coordinates (lat,lon) so the user always sees
    // SOMETHING matching their set location, not the orphan-key default.
    const locEl = container.querySelector('#topbar-location');
    if (locEl) {
      const span = locEl.querySelector('span:last-child');
      if (span) {
        let loc = '\u2014';
        try {
          var homedLoc = _resolveHomeCoords();
          if (homedLoc && homedLoc.name) loc = homedLoc.name;
          else if (homedLoc && typeof homedLoc.lat === 'number' && typeof homedLoc.lon === 'number') {
            loc = homedLoc.lat.toFixed(2) + ', ' + homedLoc.lon.toFixed(2);
          }
        } catch (_) { /* best-effort */ }
        span.textContent = loc;
      }
    }
  } catch (_) { /* swallow */ }
  try {
    const syncEl = container.querySelector('#topbar-sync');
    if (syncEl) {
      const span = syncEl.querySelector('span:last-child');
      if (span) span.textContent = 'just now';
    }
  } catch (_) { /* swallow */ }
  // D.2 PR-N — Real user identity wiring. Tries multiple sources in
  // priority order and renders the avatar image + initial letter +
  // Pro/Dev pills into the topbar user pill. Also subscribes to
  // globalUpdateUserInfo() so a cold-start load (auth resolves AFTER
  // topbar mount) re-renders with the real values without requiring
  // a page reload.
  try {
    const userPillEl = container.querySelector('#topbar-user');
    if (userPillEl) {
      _renderTopbarUserPill(userPillEl, _resolveUserIdentity());
      // Cold-start subscription: if no identity cache is populated,
      // fire globalUpdateUserInfo() and re-render on resolve.
      try {
        const cached = (typeof window.__userIdentity === 'object' && window.__userIdentity) ||
                       window.currentUser || null;
        if (!cached && typeof window.globalUpdateUserInfo === 'function') {
          try {
            const maybePromise = window.globalUpdateUserInfo();
            Promise.resolve(maybePromise).then(function () {
              try { _renderTopbarUserPill(userPillEl, _resolveUserIdentity()); } catch (_) {}
            }).catch(function () { /* best-effort */ });
          } catch (_) { /* best-effort */ }
        }
      } catch (_) { /* best-effort */ }
      // UX polish — make the user pill a click target that opens the
      // existing `globalOpenProfileModal` so the user can set their
      // displayName / initial instead of being stuck on "Guest" until
      // they discover the Profile dialog manually. Mirrors the
      // MainHeader.html + Onboarding_Home.html patterns that already
      // attach `globalOpenProfileModal()` to the legacy user pill.
      // Defensive: typeof guard so a missing opener (test sandbox) doesn't
      // throw — silently not-clickable is preferable to a hard error.
      try {
        var alreadyWired = userPillEl.getAttribute('data-td-profile-wired') === 'true';
        if (!alreadyWired) {
          userPillEl.setAttribute('role', 'button');
          userPillEl.setAttribute('tabindex', '0');
          userPillEl.setAttribute('title', 'Open profile');
          if (typeof window !== 'undefined' && typeof window.globalOpenProfileModal === 'function') {
            userPillEl.addEventListener('click', function () {
              try { window.globalOpenProfileModal(); } catch (_) { /* best-effort */ }
            });
            userPillEl.addEventListener('keydown', function (ev) {
              if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
              ev.preventDefault();
              try { window.globalOpenProfileModal(); } catch (_) {}
            });
          }
          userPillEl.setAttribute('data-td-profile-wired', 'true');
        }
      } catch (_) { /* best-effort: don't break mount if DOM odd */ }
    }
  } catch (_) { /* swallow */ }
}

/**
 * D.2 PR-N — Resolve the topbar user's identity from the canonical
 * auth caches. Returns `{ displayName, initial, avatarUrl, isPro,
 * isDeveloper }`. Any field may be empty/false when no user is loaded.
 *
 * Priority chain (mirrors Preferences.html#globalResolveAvatarUrl +
 * src/controllers/ModalsController.html#globalUpdateUserInfo):
 *   1. window.__userIdentity (auth check cache — has avatarUrl,
 *      isDeveloper, isPro, tier)
 *   2. window.currentUser (legacy auth shape — has photoURL, isPro,
 *      isDeveloper)
 *   3. localStorage.td_user_profile.name (displayName fallback only)
 *   4. 'Guest' / '?' defaults
 *
 * Tier check uses window.globalGetUserTier() (canonical Pro gate) +
 * window.globalIsUserDeveloper() (canonical Dev gate) so any source
 * that flips tier/dev (auth check, profile edit, plugin toggle)
 * automatically updates on the next topbar re-render.
 */
function _resolveUserIdentity() {
  var out = {
    displayName: 'Guest',
    initial: '?',
    avatarUrl: '',
    isPro: false,
    isDeveloper: false
  };
  try {
    if (typeof window === 'undefined') return out;
    var src = null;
    // Priority 1: __userIdentity (canonical auth cache, populated by
    // globalUpdateUserInfo in ModalsController.html).
    if (typeof window.__userIdentity === 'object' && window.__userIdentity) {
      src = window.__userIdentity;
    } else if (window.currentUser) {
      // Priority 2: legacy currentUser (set by /api/rpc dispatcher).
      src = window.currentUser;
    }
    if (src) {
      var name = src.displayName || src.name || src.email || '';
      if (name) out.displayName = String(name);
      if (src.initial) {
        out.initial = String(src.initial).charAt(0).toUpperCase();
      } else if (out.displayName && out.displayName !== 'Guest') {
        out.initial = out.displayName.charAt(0).toUpperCase();
      }
      out.avatarUrl = src.avatarUrl || src.photoURL || src.photo || '';
      out.isPro = !!(src.isPro || src.tier === 'pro');
      out.isDeveloper = !!src.isDeveloper;
    }
    // Tier / Dev canonical overrides — wins even if the cache disagrees
    // (the canonical helpers handle the undefined-isDeveloper case).
    if (typeof window.globalGetUserTier === 'function' &&
        window.globalGetUserTier() === 'pro') {
      out.isPro = true;
    }
    if (typeof window.globalIsUserDeveloper === 'function' &&
        window.globalIsUserDeveloper()) {
      out.isDeveloper = true;
    }
    // Priority 3: localStorage fallback for displayName only.
    if (out.displayName === 'Guest') {
      try {
        var raw = window.localStorage && window.localStorage.getItem('td_user_profile');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && parsed.name) {
            out.displayName = String(parsed.name);
            out.initial = out.displayName.charAt(0).toUpperCase();
          }
        }
      } catch (_) { /* fall through */ }
    }
  } catch (_) { /* best-effort */ }
  return out;
}

/**
 * D.2 PR-N — Render the topbar user pill (avatar image + initial
 * fallback + Pro/Dev pills + display name). Pure DOM mutation against
 * the `#topbar-user` element passed in. Idempotent — safe to call
 * multiple times for live updates (e.g. tier change).
 *
 * Pill layout (matches ModalsController.html pattern at L3080):
 *   <span class="topbar-user-avatar">
 *     <img class="topbar-user-avatar-pic">      (only if avatarUrl)
 *     <span class="topbar-user-avatar-initial">?</span>
 *     <span class="user-avatar-pro-pill">PRO</span>   (only if isPro)
 *     <span class="user-avatar-dev-pill">DEV</span>   (only if isDeveloper)
 *   </span>
 *
 * The Pro/Dev pills are direct children of the avatar element so the
 * existing `:scope > .user-avatar-pro-pill` query in ModalsController's
 * globalUpdateProDevPills() also picks them up when those badges are
 * toggled by other flows (subscription change, dev flag flip).
 */
function _renderTopbarUserPill(userPillEl, identity) {
  if (!userPillEl || !identity) return;
  try {
    var name = userPillEl.querySelector('.topbar-user-name');
    if (name) name.textContent = identity.displayName || 'Guest';
    var avatar = userPillEl.querySelector('.topbar-user-avatar');
    if (avatar) {
      // Reset children so we don't accumulate across re-renders.
      avatar.replaceChildren();
      if (identity.avatarUrl) {
        var img = document.createElement('img');
        img.className = 'topbar-user-avatar-img';
        img.src = identity.avatarUrl;
        img.alt = '';
        img.setAttribute('aria-hidden', 'true');
        img.onerror = function () { this.style.display = 'none'; };
        avatar.appendChild(img);
      }
      var initialSpan = document.createElement('span');
      initialSpan.className = 'topbar-user-avatar-initial';
      initialSpan.textContent = identity.initial || '?';
      avatar.appendChild(initialSpan);
      if (identity.isPro) {
        var proPill = document.createElement('span');
        proPill.className = 'user-avatar-pro-pill';
        proPill.textContent = 'PRO';
        avatar.appendChild(proPill);
      }
      if (identity.isDeveloper) {
        var devPill = document.createElement('span');
        devPill.className = 'user-avatar-dev-pill';
        devPill.textContent = 'DEV';
        avatar.appendChild(devPill);
      }
    }
  } catch (_) { /* best-effort */ }
}

/**
 * Footer mount: mode pulse on the left, mode-aware shortcuts in the
 * center, build version on the right. Shortcuts mirror the mockups:
 *   - Dashboard: ⌘N New Trip · ⌘D Trip Designer · ⌘F Favourites · ⌘, Preferences
 *   - Designing: (left) ⌘S Save preset | (right) ⌘1 Where · ⌘2 What · ⌘3 When · ⌘4 Conditions · ⌘↩ Deploy
 *   - Deployed:  ⌘G Gear · ⌘J Journal · ⌘B Briefing · ⌘D Deploy
 */
function globalMountFooter(container) {
  if (!container) return;

  function shortcutsHtml(mode) {
    if (mode === 'designing') {
      return `
        <span class="footer-shortcuts" id="footer-shortcuts">
          <span class="footer-shortcut" style="margin-right:auto;">⌘S Save preset</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘1 Where</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘2 What</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘3 When</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘4 Conditions</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘↩ Deploy</span>
        </span>
      `;
    }
    if (mode === 'deployed') {
      return `
        <span class="footer-shortcuts" id="footer-shortcuts">
          <span class="footer-shortcut">⌘G Gear</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘J Journal</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘B Briefing</span>
          <span class="footer-shortcut-sep" aria-hidden="true">·</span>
          <span class="footer-shortcut">⌘D Deploy</span>
        </span>
      `;
    }
    // dashboard (default)
    return `
      <span class="footer-shortcuts" id="footer-shortcuts">
        <span class="footer-shortcut">⌘N New Trip</span>
        <span class="footer-shortcut-sep" aria-hidden="true">·</span>
        <span class="footer-shortcut">⌘D Trip Designer</span>
        <span class="footer-shortcut-sep" aria-hidden="true">·</span>
        <span class="footer-shortcut">⌘F Favourites</span>
        <span class="footer-shortcut-sep" aria-hidden="true">·</span>
        <span class="footer-shortcut">⌘, Preferences</span>
      </span>
    `;
  }

  function render(mode) {
    container.innerHTML = `
      <div class="footer-inner">
        <span id="footer-mode-pulse" class="footer-mode-pulse" role="status" aria-live="polite" aria-atomic="true"></span>
        ${shortcutsHtml(mode)}
        <span class="footer-build-info">
          <span class="footer-build-label">BUILD</span>
          <span class="footer-build-version">local-dev</span>
        </span>
      </div>
    `;
    const pulse = container.querySelector('#footer-mode-pulse');
    if (pulse && window.globalShellMode) {
      pulse.textContent = window.globalShellMode.label(mode);
      pulse.dataset.mode = mode;
    }
  }

  const initial = (window.globalShellMode && window.globalShellMode.currentMode) || 'dashboard';
  render(initial);
  if (window.globalShellMode && typeof window.globalShellMode.onChange === 'function') {
    window.globalShellMode.onChange(render);
  }
}

// A.9 PR-N — topbar "Draft auto-saved Xs ago" pill. Polls
// window.__tdDraftLastSavedAt every 1s; when non-null + recent (within
// 24h), renders the pill with the elapsed-time text. When stale or
// null, hides the pill. Cheap poll (1 DOM textContent update) — no
// event coupling to TripDesignerView.mjs.
(function globalMountDraftPill() {
  if (typeof window === 'undefined') return;
  function tick() {
    const pill = document.getElementById('topbar-draft-pill');
    const text = document.getElementById('topbar-draft-pill-text');
    if (!pill || !text) return;
    const last = window.__tdDraftLastSavedAt || 0;
    if (!last) { pill.style.display = 'none'; return; }
    const agoSec = Math.floor((Date.now() - last) / 1000);
    if (agoSec > 86400) { pill.style.display = 'none'; return; }
    let agoText;
    if (agoSec < 60) agoText = agoSec + 's ago';
    else if (agoSec < 3600) agoText = Math.floor(agoSec / 60) + 'm ago';
    else agoText = Math.floor(agoSec / 3600) + 'h ago';
    text.textContent = 'Draft auto-saved ' + agoText;
    pill.style.display = '';
  }
  tick();
  setInterval(tick, 1000);
})();

// A.9 PR-N — keyboard shortcuts for Trip Designer mode. Fires only when
// shell mode === 'designing'. Maps:
//   ⌘S  → Save as Preset (click #td-btn-preset)
//   ⌘↩  → Deploy (click #td-btn-create, only when not aria-disabled)
//   ⌘1-4 → Scroll + focus the section heading
// Shortcuts are chrome (per the A.7 / A.8 reviewer recommendation that
// chrome owns chrome); TripDesignerView.mjs doesn't need to know about
// them.
function globalMountKeyboardShortcuts() {
  if (typeof document === 'undefined') return;
  document.addEventListener('keydown', function (ev) {
    if (!ev || (!ev.metaKey && !ev.ctrlKey)) return;
    if (!window.globalShellMode || window.globalShellMode.currentMode !== 'designing') return;
    const key = (ev.key || '').toLowerCase();
    try {
      if (key === 's') {
        ev.preventDefault();
        const btn = document.getElementById('td-btn-preset');
        if (btn) btn.click();
      } else if (key === 'enter') {
        ev.preventDefault();
        const createBtn = document.getElementById('td-btn-create');
        if (createBtn && createBtn.getAttribute('aria-disabled') !== 'true') createBtn.click();
      } else if (key === '1' || key === '2' || key === '3' || key === '4') {
        ev.preventDefault();
        const map = { '1': 'td-sec-where', '2': 'td-sec-what', '3': 'td-sec-when', '4': 'td-sec-cond' };
        const sec = document.getElementById(map[key]);
        if (sec) {
          sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
          const heading = sec.querySelector('.title');
          if (heading && typeof heading.focus === 'function') heading.focus();
        }
      }
    } catch (err) { console.warn('[ChromeMounts] shortcut handler threw:', err); }
  });
}

// Auto-register with the shell registry when this module evaluates.
// Both window globals must exist BEFORE this module runs — the include
// order in src/views/index-shell.html places registry.mjs + shellMode.mjs
// BEFORE ChromeMounts.mjs so the order is: registry singleton → mode
// singleton → mount registration.
if (typeof window !== 'undefined') {
  if (window.globalShellRegistry) {
    window.globalShellRegistry.register('topbar', globalMountTopbar);
    window.globalShellRegistry.register('footer', globalMountFooter);
  }
  window.globalMountTopbar = globalMountTopbar;
  window.globalMountFooter = globalMountFooter;
  window.globalRefreshTopbarData = globalRefreshTopbarData;
}
