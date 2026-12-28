/**
 * ProfilePanel — inspector-slot adapter for User Profile.
 * =========================================================================
 * Rewritten (2026-07-30): Matching user_profile_mockup.html design with
 * canon AGENTS.md patterns — no inline styles, uses design tokens,
 * i18n via S.t(), canon right inspector subpanel for editing.
 *
 * NO import statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  var S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };

  function _t(key, fallback) {
    if (typeof S.t === 'function') return S.t(key, fallback || key);
    return fallback || key;
  }

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }
  function _escAttr(s) {
    return String(s == null ? '' : s).replace(/\"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // The avatar is painted as a CSS background (`data-bg` → url(...)), and
  // `avatarUrl` is free text the user can type. A `file:///…` value makes the
  // browser refuse the subresource ("Content at http://… may not load or link
  // to file:///") and leaves an empty disc; http(s)/inline images are the only
  // sources that can load, so anything else falls back to the initial letter.
  function _safeAvatarUrl(u) {
    var s = String(u == null ? '' : u).trim();
    if (!s) return '';
    if (/^data:image\//i.test(s)) return s;
    if (/^https?:\/\//i.test(s)) return s;
    return '';
  }

  /** Dev-only extensions (Scenario Mocking) are hidden from non-developers
   *  — never shown or counted. Same seam as PluginsManager._isDevUser:
   *  globalIsUserDeveloper preferred, __userIdentity fallback, FAILS CLOSED
   *  (no dev proof → not dev). */
  function _profileIsDev() {
    try {
      if (typeof window.globalIsUserDeveloper === 'function' && window.globalIsUserDeveloper()) return true;
    } catch (_) { /* fall through */ }
    try {
      return !!(window.__userIdentity && window.__userIdentity.isDeveloper);
    } catch (_) { return false; }
  }

  function _readProfile() {
    var out = {
      displayName: '',
      initial: '?',
      avatarUrl: '',
      isPro: false,
      isDeveloper: false,
      email: '',
      authType: 'local',
      fivekVerdeRunnerId: '',
      fivekVerdeLinkedAt: null,
      bio: '',
      weight: 68, // body weight in kg (default matches the mission planner)
      // OPTIONAL stature — '' when unstated. Only the hydration planner reads
      // these, and only to refine its RESTING energy term; the bounds live in
      // the engine's OPTIONAL_FIELDS (src/services/HydrationScenario.mjs), which
      // the form's min/max attributes mirror.
      height: '',
      age: '',
      sex: '',
      emergencyName: '',
      emergencyPhone: '',
      level: _t('panel.profile.explorer', 'Explorer'),
      activity: _t('panel.profile.hiking', 'Hiking'),
      tripsCount: 0,
      totalKm: 0,
      elevationGain: 0,
      gearItems: 0,
      memberSince: new Date().getFullYear().toString()
    };

    try {
      if (typeof window === 'undefined') return out;
      var src = null;
      if (typeof window.__userIdentity === 'object' && window.__userIdentity) {
        src = window.__userIdentity;
      }
      if (src) {
        if (src.displayName || src.name) out.displayName = String(src.displayName || src.name);
        if (src.initial) out.initial = String(src.initial).charAt(0).toUpperCase();
        else if (out.displayName) out.initial = out.displayName.charAt(0).toUpperCase();
        out.avatarUrl = _safeAvatarUrl(src.avatarUrl || src.photoURL || src.photo || '');
        out.isPro = !!(src.isPro || src.tier === 'pro');
        out.isDeveloper = !!src.isDeveloper;
        if (src.email) out.email = String(src.email);
        if (src.authType) out.authType = String(src.authType);
        if (src.fivekVerdeRunnerId) out.fivekVerdeRunnerId = String(src.fivekVerdeRunnerId);
        if (src.fivekVerdeLinkedAt) out.fivekVerdeLinkedAt = src.fivekVerdeLinkedAt;
      }
      // Also check the auth/me payload shape if stored separately
      if (window.__tripDialedUser) {
        var u2 = window.__tripDialedUser;
        if (!out.fivekVerdeRunnerId && u2.fivekVerdeRunnerId) out.fivekVerdeRunnerId = String(u2.fivekVerdeRunnerId);
      }
      if (typeof window.globalGetUserTier === 'function' && window.globalGetUserTier() === 'pro') {
        out.isPro = true;
      }
      try {
        var raw = window.localStorage && window.localStorage.getItem('td_user_profile');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed) {
            if (parsed.name) { out.displayName = String(parsed.name); out.initial = out.displayName.charAt(0).toUpperCase(); }
            if (parsed.avatarUrl) out.avatarUrl = _safeAvatarUrl(String(parsed.avatarUrl));
            if (parsed.bio) out.bio = String(parsed.bio);
            var w = parseFloat(parsed.weight);
            if (!isNaN(w) && w > 0) out.weight = w;
            var h = parseFloat(parsed.height);
            if (!isNaN(h) && h >= 50 && h <= 250) out.height = h;
            var a = parseFloat(parsed.age);
            if (!isNaN(a) && a >= 1 && a <= 120) out.age = a;
            if (parsed.sex === 'male' || parsed.sex === 'female') out.sex = parsed.sex;
            if (parsed.emergencyName) out.emergencyName = String(parsed.emergencyName);
            if (parsed.emergencyPhone) out.emergencyPhone = String(parsed.emergencyPhone);
            if (parsed.level) out.level = String(parsed.level);
            if (parsed.email) out.email = String(parsed.email);
            if (parsed.activity) out.activity = String(parsed.activity);
          }
        }
      } catch (_) { }
      // Read stats from existing repositories
      if (window.UserStatsRepository) {
        try {
          var stats = window.UserStatsRepository.get();
          if (stats) {
            if (stats.tripsCount) out.tripsCount = stats.tripsCount;
            if (stats.totalKm || stats.totalDistance) out.totalKm = Math.round(stats.totalKm || stats.totalDistance);
            if (stats.totalElevation) out.elevationGain = stats.totalElevation;
          }
        } catch (_) { }
      }
    } catch (_) { }
    return out;
  }

  // Format the profile body weight for display: the canonical weight picker
  // formats kg/lb from the user's unit preference (oz preference → lb for
  // the kg system); fall back to plain kg when the picker isn't loaded.
  function _formatProfileWeight(kg) {
    var n = parseFloat(kg);
    if (isNaN(n) || n <= 0) n = 68;
    try {
      var unit = (typeof window._tripWeightPrefUnit === 'function' && window._tripWeightPrefUnit() === 'oz') ? 'lb' : 'kg';
      if (typeof window._tripWeightFormat === 'function') return window._tripWeightFormat(n, unit);
    } catch (_) { }
    return parseFloat(n.toFixed(1)) + ' kg';
  }

  function _profIcon(name) {
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    var inline = {
      svgLogOut: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><path d="M16 17l5-5-5-5"></path><path d="M21 12H9"></path></svg>',
      svgKey: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="8" cy="15" r="4"></circle><path d="M10.85 12.15L19 4"></path><path d="M18 5l2 2"></path><path d="M15 8l2 2"></path></svg>',
      svgChat: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"></path></svg>',
      svgExpand: icons.svgExpand || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15 3h6v6"></path><path d="M9 21H3v-6"></path><path d="M21 3l-7 7"></path><path d="M3 21l7-7"></path></svg>',
      svgCrown: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 7l4.5 4L12 4l4.5 7L21 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path></svg>'
    };
    return icons[name] || inline[name] || '';
  }

  function _saveProfile(data) {
    try {
      if (window.localStorage) {
        // MERGE into the stored profile instead of replacing it — unrelated
        // fields (emergency contact, level, activity) must survive a
        // partial save from any edit subpanel.
        var merged = {};
        try {
          var raw = window.localStorage.getItem('td_user_profile');
          if (raw) merged = JSON.parse(raw) || {};
        } catch (_) {}
        for (var k in data) {
          if (Object.prototype.hasOwnProperty.call(data, k)) merged[k] = data[k];
        }
        window.localStorage.setItem('td_user_profile', JSON.stringify(merged));
        // Same-tab localStorage writes NEVER fire the `storage` event — that
        // only reaches OTHER tabs. The Trip Dialer companion card (Briefing
        // panel + Trip Dialer widget) already listens for a `td_user_profile`
        // storage event, so it silently missed every save made here and kept
        // claiming "No emergency contact" / SOS "Not set" after the user had
        // just set one (user report). Announce the write the way every other
        // in-app state change already is (`notes:changed`, `journal:saved`),
        // so both hosts refresh in the tab that did the saving.
        try {
          if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
            window.dispatchEvent(new window.CustomEvent('td:user-profile-changed', {
              detail: { fields: Object.keys(data || {}) }
            }));
          }
        } catch (_) { /* announcing is best-effort */ }
      }
      if (typeof window.__userIdentity === 'object' && window.__userIdentity) {
        window.__userIdentity.displayName = data.name;
        window.__userIdentity.username = data.name;
        window.__userIdentity.email = data.email;
        window.__userIdentity.avatarUrl = data.avatarUrl || '';
      }
      // Sync topbar pill with updated avatar/name
      if (typeof window.globalRefreshTopbarData === 'function') {
        try {
          window.globalRefreshTopbarData({
            user: {
              name: data.name,
              email: data.email,
              avatarUrl: data.avatarUrl || ''
            }
          });
        } catch (_) { }
      }
      // Persist the single name concept server-side (POST /api/auth/profile)
      // so the name survives across devices and logins — the register flow
      // seeds username + displayName, and an edit here keeps both in sync.
      // Best-effort: the local caches above are already updated, so a failed
      // network call degrades to this-session-only persistence (the topbar
      // and profile stay correct; the next save retries).
      if (data && data.name && typeof window !== 'undefined' && window.API &&
          typeof window.API.apiRequest === 'function') {
        try {
          window.API.apiRequest('/auth/profile', 'POST', { name: String(data.name).trim() })
            .catch(function () { /* best-effort persistence */ });
        } catch (_) { /* ignore */ }
      }
    } catch (_) { }
  }

  // ── Home location helpers (canonical pattern — mirrors LunarForecastPanel) ──
  function _readHomeLocation() {
    try {
      if (typeof window === 'undefined') return {};
      // Try globalLocationStore first (canonical source)
      if (window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
        var loc = window.globalLocationStore.getHomeLocationFlat();
        if (loc && loc.lat != null) return { name: loc.name || '', lat: loc.lat, lon: loc.lon };
      }
      // Fallback: localStorage
      try {
        var raw = window.localStorage && window.localStorage.getItem('td_user_home_location');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && parsed.lat != null) return { name: parsed.name || '', lat: parsed.lat, lon: parsed.lon };
        }
      } catch (_) { }
    } catch (_) { }
    return {};
  }

  function _hasHomeLocation() {
    var h = _readHomeLocation();
    return h.lat != null && h.lon != null;
  }

  function _buildHtml(props) {
    var p = _readProfile();
    var tierLabel = p.isPro ? 'PRO' : (p.isDeveloper ? 'DEV' : 'Basic');
    var tierCls = p.isPro ? 'prof-tier-badge--pro' : (p.isDeveloper ? 'prof-tier-badge--dev' : 'prof-tier-badge--basic');

    // ── Condensed view ──
    // PR-N simplification: the condensed sheet is a read-only identity card.
    // Edit / Sign out are full-view actions (they were duplicated here and
    // made the small sheet cluttered); dummy placeholder data (default
    // level 'Explorer', default activity 'Hiking') is no longer rendered.
    var html = '<div class="sheet-condensed">';

    // Condensed avatar row — show photo or initial
    html += '<div class="prof-condensed-avatar-row">'
      + '<div class="prof-condensed-avatar' + (p.avatarUrl ? ' prof-avatar--has-bg' : '') + '" data-bg="' + (p.avatarUrl ? _escAttr(p.avatarUrl) : '') + '" aria-hidden="true">'
      + (p.avatarUrl ? '' : _esc(p.initial))
      + '<span class="prof-tier-badge ' + tierCls + '">' + _esc(tierLabel) + '</span>'
      + '</div>'
      + '<div class="prof-condensed-info">'
      + '<div class="prof-condensed-name">' + _esc(p.displayName) + '</div>'
      + '<div class="prof-condensed-email">' + _esc(p.email || _t('panel.profile.noEmail', 'No email linked')) + '</div>'
      + '</div>'
      + '</div>';

    // Mini Stats (real repository data — trips / distance / elevation) on the
    // shared 3-up primitive, so the identity card's numbers look like every
    // other drawer digest's numbers.
    html += '<div class="panel-mini-stats">'
      + '<div class="panel-mini-stat"><div class="v">' + p.tripsCount + '</div><div class="l">' + _t('panel.profile.trips', 'Trips') + '</div></div>'
      + '<div class="panel-mini-stat"><div class="v v--accent">' + p.totalKm + '</div><div class="l">' + _t('panel.profile.km', 'Total km') + '</div></div>'
      + '<div class="panel-mini-stat"><div class="v">' + Math.round(p.elevationGain / 1000) + 'k</div><div class="l">' + _t('panel.profile.elev', 'Elev m') + '</div></div>'
      + '</div>';

    // Bio
    if (p.bio) {
      html += '<div class="prof-condensed-bio">'
        + '<div class="prof-bio-label">' + _t('panel.profile.bio', 'Explorer Bio') + '</div>'
        + '<div class="prof-bio-text">' + _esc(p.bio) + '</div>'
        + '</div>';
    }

    // Open full profile — the ONLY action on the condensed sheet (Edit and
    // Sign out live in the full view / topbar instead).
    html += '<button type="button" class="panel-open-full-btn" id="profile-panel-open-full">'
      + '<span aria-hidden="true">' + _profIcon('svgExpand') + '</span> ' + _t('panel.profile.openFull', 'Edit Profile & Settings') + '</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only prof-full">';

    // Home location is read once up front so the handle (mockup parity:
    // `@handle · email · 📍 Lone Pine, CA`) and the CTA below share it.
    var home = _readHomeLocation();
    var hasHome = _hasHomeLocation();

    // Profile Header Card (mockup hero) — show photo or initial
    html += '<div class="prof-header-card">'
      + '<div class="prof-avatar-wrap">'
      + '<div class="prof-avatar-lg' + (p.avatarUrl ? ' prof-avatar-lg--has-bg' : '') + '" data-bg="' + (p.avatarUrl ? _escAttr(p.avatarUrl) : '') + '" aria-hidden="true">' + (p.avatarUrl ? '' : _esc(p.initial)) + '</div>'
      + '<div class="prof-tier-badge-lg prof-tier-badge-lg--' + (p.isPro ? 'pro' : (p.isDeveloper ? 'dev' : 'basic')) + '">' + _esc(tierLabel) + '</div>'
      + '</div>'
      + '<div class="prof-meta">'
      + '<div class="prof-name">' + _esc(p.displayName) + '</div>'
      + (p.displayName
        // `\s` is WHITESPACE. The pattern used to be written `/\\s+/g` in the
        // source, which is a backslash followed by a literal "s" — it matched
        // nothing, so the handle printed the raw display name ("@alejandro
        // franco núñez") instead of the mockup's slug ("@alejandro.franco.núñez").
        ? '<div class="prof-handle">@' + _esc(p.displayName.trim().toLowerCase().replace(/\s+/g, '.')) + ' · ' + _esc(p.email) + (hasHome && home.name ? ' · <span aria-hidden="true" style="display:inline-flex;vertical-align:-0.125em">' + _profIcon('svgPin') + '</span> ' + _esc(home.name) : '') + '</div>'
        : '<div class="prof-handle">' + _esc(p.email) + (hasHome && home.name ? ' · <span aria-hidden="true" style="display:inline-flex;vertical-align:-0.125em">' + _profIcon('svgPin') + '</span> ' + _esc(home.name) : '') + '</div>')
      + '<div class="prof-stats-row">'
      + '<div class="prof-stat-item"><span class="prof-stat-lbl">' + _t('panel.profile.trips', 'Trips') + '</span><span class="prof-stat-val">' + p.tripsCount + '</span></div>'
      + '<div class="prof-stat-item"><span class="prof-stat-lbl">' + _t('panel.profile.km', 'Total km') + '</span><span class="prof-stat-val">' + p.totalKm + '</span></div>'
      + '<div class="prof-stat-item"><span class="prof-stat-lbl">' + _t('panel.profile.elev', 'Elev m') + '</span><span class="prof-stat-val">' + Math.round(p.elevationGain / 1000) + 'k</span></div>'
      + '</div>'
      + (p.bio ? '<div class="prof-bio">' + _esc(p.bio) + '</div>' : '')
      + '</div>'
      + (p.isPro ? '' : '<div class="prof-actions">'
      + '<button class="prof-form-btn prof-form-btn--primary" id="profile-upgrade-btn" type="button"><span aria-hidden="true" style="display:inline-flex;align-items:center">' + _profIcon('svgCrown') + '</span> ' + _t('panel.profile.upgradePro', 'Switch to Advanced') + '</button>'
      + '</div>')
      + '</div>';

    // NOTE: the home-location CTA was removed (2026-08, user request) — the
    // handle line above still shows 📍 home.name read-only, and the home
    // location is managed from the location badge → set-location panel.

    function _isPluginEnabled(pid) {
      if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
        try { return !!window.globalIsPluginEnabled(pid); } catch (_) { /* fall through */ }
      }
      return true;
    }

    // Sections
    html += '<div class="prof-grid">';

    // ── Account Section ──
    html += '<div class="prof-section prof-section--account">'
      + '<div class="prof-section-h">'
      + '<div class="prof-section-title"><span class="prof-section-ico" aria-hidden="true">' + _profIcon('svgKey') + '</span>' + _t('panel.profile.account', 'Account') + '</div>'
      + '</div>'
      + '<div class="prof-field"><span class="prof-field-label">' + _t('panel.profile.email', 'Email') + '</span><span class="prof-field-value">' + _esc(p.email) + '</span></div>'
      + '<div class="prof-field"><span class="prof-field-label">' + _t('panel.profile.weight', 'Weight') + '</span><span class="prof-field-value">' + _esc(_formatProfileWeight(p.weight)) + '</span></div>'
      + (function () {
        var is5kOnly = p.authType === 'fivek_verde' && !p.email;
        if (is5kOnly) {
          return '<div class="prof-field"><span class="prof-field-label">' + _t('panel.profile.password', 'Password') + '</span><span class="prof-field-value"><span class="prof-pill">Solo 5K</span><span class="prof-link-desc" style="margin-left:8px">Añade email/contraseña para más opciones de acceso.</span></span></div>';
        }
        return '<div class="prof-field"><span class="prof-field-label">' + _t('panel.profile.password', 'Password') + '</span><span class="prof-field-value"><span class="prof-pw-dots">••••••••</span><span class="prof-pill prof-pill--success">' + _t('panel.profile.secure', 'Secure') + '</span><button class="prof-pill prof-pill--accent" id="profile-change-pw-trigger" type="button">' + _t('panel.profile.change', 'Change') + '</button></span></div>';
      })()
      + '<div class="prof-field" id="prof-fivek-row" hidden><span class="prof-field-label">5K La Vuelta Verde</span><span class="prof-field-value"><span id="prof-fivek-status">' + (p.fivekVerdeRunnerId ? ('<span class="prof-pill prof-pill--success">Vinculada @' + _esc(p.fivekVerdeRunnerId) + '</span>') : '<span class="prof-pill">No vinculada</span>') + '</span>' + (p.fivekVerdeRunnerId ? '<button class="prof-pill prof-pill--accent" id="profile-fivek-disconnect-btn" type="button">Desvincular</button>' : '<a class="prof-pill prof-pill--accent" id="profile-fivek-connect-btn" href="/api/auth/5kverde/start?mode=link&returnTo=/landing.html">Vincular</a>') + '</span></div>'
      + '<div class="prof-section-action-row" style="margin-top:10px"><button class="prof-form-btn prof-form-btn--ghost" id="profile-edit-btn" type="button"><span aria-hidden="true" style="display:inline-flex;align-items:center">' + _profIcon('svgPencil') + '</span> ' + _t('panel.profile.edit', 'Edit profile') + '</button></div>'
      + '</div>';

    // ── Emergency Contact Section (SOS — shown on the active trip card) ──
    if (_isPluginEnabled('travelHelper')) {
      html += '<div class="prof-section prof-section--emergency">'
      + '<div class="prof-section-h">'
      + '<div class="prof-section-title"><span class="prof-section-ico" aria-hidden="true">' + _profIcon('svgAlert') + '</span>' + _t('panel.profile.emergency', 'Emergency Contact') + '</div>'
      + '</div>'
      + '<div class="prof-link-row">'
      + '<div class="prof-link-icon prof-link-icon--emergency" aria-hidden="true">' + _profIcon('svgAlert') + '</div>'
      + '<div class="prof-link-info">'
      + '<div class="prof-link-name">' + (p.emergencyName ? _esc(p.emergencyName) : _t('panel.profile.emergencyNone', 'No emergency contact set')) + '</div>'
      + '<div class="prof-link-desc">' + (p.emergencyPhone ? _esc(p.emergencyPhone) : _t('panel.profile.emergencyHint', 'Shown on your active trip card for quick access.')) + '</div>'
      + '</div>'
      + '<button class="prof-form-btn prof-form-btn--ghost" id="profile-emergency-edit-btn" type="button"><span aria-hidden="true" style="display:inline-flex;align-items:center">' + _profIcon('svgPencil') + '</span> ' + _t('panel.profile.emergencyEdit', 'Edit') + '</button>'
      + '</div>'
      + '</div>';
    } else {
      html += '';
    }

    // ── Support & Feedback Section ──
    html += '<div class="prof-section prof-section--account">'
      + '<div class="prof-section-h">'
      + '<div class="prof-section-title"><span class="prof-section-ico" aria-hidden="true">' + _profIcon('svgChat') + '</span>' + _t('panel.profile.support', 'Support & Feedback') + '</div>'
      + '</div>'
      + '<div class="prof-link-row">'
      + '<div class="prof-link-icon prof-link-icon--export" aria-hidden="true">' + _profIcon('svgChat') + '</div>'
      + '<div class="prof-link-info">'
      + '<div class="prof-link-name">' + _t('panel.profile.feedback', 'Send Feedback') + '</div>'
      + '<div class="prof-link-desc">' + _t('panel.profile.feedbackDesc', 'Share your thoughts, report a bug, or suggest a new feature.') + '</div>'
      + '</div>'
      + '<button class="prof-form-btn prof-form-btn--ghost" id="profile-feedback-btn" type="button"><span aria-hidden="true" style="display:inline-flex;align-items:center">' + _profIcon('svgChat') + '</span> ' + _t('panel.profile.feedback', 'Send Feedback') + '</button>'
      + '</div>'
      + '</div>';

    // ── Danger Zone ──
    html += '<div class="prof-section prof-danger">'
      + '<div class="prof-section-h">'
      + '<div class="prof-section-title"><span class="prof-section-ico" aria-hidden="true">' + _profIcon('svgAlert') + '</span>' + _t('panel.profile.danger', 'Danger Zone') + '</div>'
      + '</div>'
      + '<div class="prof-link-row">'
      + '<div class="prof-link-icon prof-link-icon--export" aria-hidden="true">' + _profIcon('svgExport') + '</div>'
      + '<div class="prof-link-info">'
      + '<div class="prof-link-name">' + _t('panel.profile.exportAll', 'Export all data') + '</div>'
      + '<div class="prof-link-desc">' + _t('panel.profile.exportDesc', 'Download a complete archive of trips, gear, journal entries, and preferences as JSON') + '</div>'
      + '</div>'
      + '<button class="prof-form-btn prof-form-btn--ghost" id="profile-export-btn" type="button"><span aria-hidden="true" style="display:inline-flex;align-items:center">' + _profIcon('svgExport') + '</span> ' + _t('panel.profile.export', 'Export') + '</button>'
      + '</div>'
      + '<div class="prof-link-row">'
      + '<div class="prof-link-icon prof-link-icon--danger" aria-hidden="true">' + ((window.UL_ICONS || {}).svgTrash || _profIcon('svgTrash')) + '</div>'
      + '<div class="prof-link-info">'
      + '<div class="prof-link-name">' + _t('panel.profile.delete', 'Delete account') + '</div>'
      + '<div class="prof-link-desc">' + _t('panel.profile.deleteDesc', 'Permanently delete your account and all associated data. This action cannot be undone.') + '</div>'
      + '</div>'
      + '<button class="prof-form-btn prof-form-btn--danger" id="profile-delete-account-btn" type="button"><span aria-hidden="true" style="display:inline-flex;align-items:center">' + ((window.UL_ICONS || {}).svgTrash || _profIcon('svgTrash')) + '</span> ' + _t('panel.profile.delete', 'Delete Account') + '</button>'
      + '</div>'
      + '<div class="prof-link-row">'
      + '<div class="prof-link-icon prof-link-icon--danger" aria-hidden="true">' + _profIcon('svgLogOut') + '</div>'
      + '<div class="prof-link-info">'
      + '<div class="prof-link-name">' + _t('panel.profile.signOut', 'Sign out') + '</div>'
      + '<div class="prof-link-desc">' + _t('panel.profile.signOutDesc', 'Sign out of your account on this device.') + '</div>'
      + '</div>'
      + '<button class="prof-form-btn prof-form-btn--danger" id="profile-signout-btn" type="button"><span aria-hidden="true" style="display:inline-flex;align-items:center">' + _profIcon('svgLogOut') + '</span> ' + _t('panel.profile.signOut', 'Sign out') + '</button>'
      + '</div>'
      + '</div>';

    html += '</div>'; // end prof-grid
    html += '</div>'; // end sheet-full-only
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);

    // Hoisted helper — available even if edit button element is absent.
    // Prefers closeSubPanel() (dismisses just the stacked overlay and
    // reveals the sheet beneath — the save CTA must never leave a disabled
    // "Saving…" button stranded on a cleared sheet); falls back to closing
    // the whole inspector.
    function _closeSubPanel() {
      if (typeof window !== 'undefined' && window.globalRightInspector) {
        try {
          if (typeof window.globalRightInspector.closeSubPanel === 'function' && window.globalRightInspector.closeSubPanel()) {
            return;
          }
        } catch (_) { }
        try {
          if (typeof window.globalRightInspector.close === 'function') {
            window.globalRightInspector.close();
          }
        } catch (_) { }
      }
    }

    // Apply dynamic background images from data-bg attributes (AGENTS.md no-inline-styles)
    var bgEls = slotEl.querySelectorAll('[data-bg]');
    for (var bi = 0; bi < bgEls.length; bi++) {
      var url = bgEls[bi].getAttribute('data-bg');
      if (url) bgEls[bi].style.backgroundImage = 'url(' + url + ')';
    }

    // Open full btn (condensed)
    var cta = slotEl.querySelector('#profile-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // Condensed sheet is intentionally action-free (PR-N): Edit and
    // Sign out only live in the full view / topbar, so the condensed
    // identity card stays simple.

    // Shared: open edit subpanel
    function _openEditPanel() {
      var p = _readProfile();
      if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
        // Body weight via the canonical weight picker (user request): 'kg'
        // system (display follows the user's kg/lb unit preference), body
        // range 35–200 kg, no pack presets, no inline footer — the panel's
        // own Save commits. Falls back to a plain number input if the
        // picker isn't loaded (defensive; it ships with the shell).
        var _curWeight = (parseFloat(p.weight) > 0) ? parseFloat(p.weight) : 68;
        var weightControlHtml = '';
        try {
          if (typeof window.globalGetTripWeightPickerHtml === 'function') {
            weightControlHtml = window.globalGetTripWeightPickerHtml({
              prefix: 'prof-edit-weight',
              unitSystem: 'kg',
              value: _curWeight,
              min: 35, max: 200,
              hidePresets: true, hideFooter: true, hideLabel: true,
              label: _t('panel.profile.weight', 'Weight')
            });
          }
        } catch (_) { weightControlHtml = ''; }
        if (!weightControlHtml) {
          weightControlHtml = '<input type="number" id="prof-edit-weight-fallback" value="' + _curWeight + '" class="prof-edit-input" min="35" max="200" step="0.5" aria-label="' + _escAttr(_t('panel.profile.weight', 'Weight')) + '">';
        }
        var _editIcon = (icons.svgPencil || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>');
        var _saveIcon = (icons.svgCheck || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"></path></svg>');
        var editHtml = '<div class="sp-detail-wrap prof-edit-wrap">'
          + '<div class="sp-detail-body prof-edit-form">'
          + '<div class="prof-edit-field"><label for="prof-edit-name">' + _t('panel.profile.name', 'Name') + '</label><input type="text" id="prof-edit-name" value="' + _esc(p.displayName) + '" class="prof-edit-input" autocomplete="name" aria-required="true" required></div>'
          + '<div class="prof-edit-field"><label for="prof-edit-email">' + _t('panel.profile.email', 'Email') + '</label><input type="email" id="prof-edit-email" value="' + _esc(p.email) + '" class="prof-edit-input" autocomplete="email"></div>'
          + '<div class="prof-edit-field"><label for="prof-edit-avatar">' + _t('panel.profile.avatarUrl', 'Avatar URL') + '</label>'
          + '<input type="url" id="prof-edit-avatar" value="' + _esc(p.avatarUrl) + '" class="prof-edit-input" autocomplete="url" placeholder="' + _escAttr(_t('panel.profile.avatarUrlPlaceholder', 'https://...')) + '">'
          + '</div>'
          + '<div class="prof-edit-field"><label for="prof-edit-bio">' + _t('panel.profile.bio', 'Bio') + '</label><textarea id="prof-edit-bio" class="prof-edit-input prof-edit-textarea" rows="3">' + _esc(p.bio) + '</textarea></div>'
          // The picker's own inputs are already named; a <label> without `for`
          // labels nothing, so the heading is text and the note is a paragraph.
          + '<div class="prof-edit-field"><div class="prof-edit-label">' + _t('panel.profile.weight', 'Weight') + '</div>'
          + weightControlHtml
          + '<p class="prof-edit-hint">' + _t('panel.profile.weightHint', 'Used for hydration & nutrition estimates') + '</p>'
          + '</div>'
          // OPTIONAL, and collapsed by default: a plain <details> so it is a
          // real disclosure (keyboard + screen-reader semantics come free) and
          // so the three fields cost nothing to anyone who does not want them.
          // An unanswered field is a valid answer — the planner keeps its
          // average resting rate — which is exactly what the hint promises.
          + '<details class="prof-edit-optional">'
          + '<summary>' + _t('panel.profile.betterTitle', 'Better estimates (optional)') + '</summary>'
          + '<div class="prof-edit-optional-body">'
          + '<p class="prof-edit-hint">' + _t('panel.profile.betterHint', 'Height, age and sex let the planner use your own resting rate instead of an average. Leave them blank and your estimates stay as they are.') + '</p>'
          + '<div class="prof-edit-pair">'
          + '<div class="prof-edit-field"><label for="prof-edit-height">' + _t('panel.profile.height', 'Height') + '</label>'
          + '<div class="prof-edit-inline"><input type="number" id="prof-edit-height" class="prof-edit-input" min="50" max="250" step="1" inputmode="numeric" value="' + _esc(p.height) + '" placeholder="' + _escAttr(_t('panel.profile.heightPlaceholder', 'e.g. 175')) + '">'
          + '<span class="prof-edit-unit">' + _t('panel.profile.cm', 'cm') + '</span></div></div>'
          + '<div class="prof-edit-field"><label for="prof-edit-age">' + _t('panel.profile.age', 'Age') + '</label>'
          + '<div class="prof-edit-inline"><input type="number" id="prof-edit-age" class="prof-edit-input" min="1" max="120" step="1" inputmode="numeric" value="' + _esc(p.age) + '" placeholder="' + _escAttr(_t('panel.profile.agePlaceholder', 'e.g. 35')) + '">'
          + '<span class="prof-edit-unit">' + _t('panel.profile.years', 'years') + '</span></div></div>'
          + '</div>'
          + '<div class="prof-edit-field"><label for="prof-edit-sex">' + _t('panel.profile.sex', 'Sex') + '</label>'
          + '<select id="prof-edit-sex" class="prof-edit-input">'
          + '<option value=""' + (p.sex ? '' : ' selected') + '>' + _esc(_t('panel.profile.sexUnset', 'Not stated')) + '</option>'
          + '<option value="female"' + (p.sex === 'female' ? ' selected' : '') + '>' + _esc(_t('panel.profile.sexFemale', 'Female')) + '</option>'
          + '<option value="male"' + (p.sex === 'male' ? ' selected' : '') + '>' + _esc(_t('panel.profile.sexMale', 'Male')) + '</option>'
          + '</select></div>'
          + '</div></details>'
          + '</div>';
        // The Save row is NOT in the body. The sub-panel's transform and
        // backdrop-filter create a containing block, so `position: sticky`
        // cannot pin inside the scrolling body (see InspectorSlot.openSubPanel);
        // the footer slot is rendered outside it. Keeping the button — and the
        // error that explains a refused save — down there means they stay where
        // the user is looking however far the form has scrolled.
        window.globalRightInspector.openSubPanel('profile-edit', {
          title: _t('panel.profile.edit', 'Edit profile'),
          icon: '<span class="insp-subpanel-icon-tint insp-subpanel-icon-tint--accent">' + _editIcon + '</span>',
          footerActions: '<div class="prof-edit-actions">'
            + '<div class="prof-edit-error" id="prof-edit-error" role="alert" aria-live="polite"></div>'
            + '<button type="button" class="prof-form-btn prof-form-btn--primary prof-save-btn" id="prof-edit-save"><span class="prof-btn-icon" aria-hidden="true">' + _saveIcon + '</span> ' + _t('panel.common.save', 'Save') + '</button>'
            + '</div>',
          props: { html: editHtml }
        });
        // Wire save button after DOM injection + focus first input
        setTimeout(function () {
          var nameInput = document.getElementById('prof-edit-name');
          if (nameInput) nameInput.focus();
          // Initialize the canonical weight picker on the injected markup
          // and re-label its slider (the picker's default aria-label says
          // "Pack weight slider" — wrong for a body-weight field).
          var weightApi = null;
          try {
            if (typeof window.globalInitTripWeightPicker === 'function') {
              weightApi = window.globalInitTripWeightPicker('prof-edit-weight', {}, {
                unitSystem: 'kg',
                value: _curWeight,
                min: 35, max: 200,
                hidePresets: true, hideFooter: true, hideLabel: true
              });
              var wRange = document.getElementById('prof-edit-weight-range');
              if (wRange) wRange.setAttribute('aria-label', _t('panel.profile.weight', 'Weight'));
            }
          } catch (_) { weightApi = null; }
          var saveBtn = document.getElementById('prof-edit-save');
          if (saveBtn) {
            // '' → not stated, which is a VALID answer (the planner then keeps
            // its average resting rate). Anything typed must parse inside the
            // input's own min/max, or null tells the caller to keep the panel
            // open and say which field is wrong instead of silently dropping
            // the value the user just entered.
            function _readOptionalNumber(id) {
              var el = document.getElementById(id);
              if (!el) return '';
              var raw = String(el.value == null ? '' : el.value).trim();
              if (!raw) return '';
              var n = parseFloat(raw);
              var min = parseFloat(el.min);
              var max = parseFloat(el.max);
              return (!isNaN(n) && n >= min && n <= max) ? n : null;
            }
            saveBtn.addEventListener('click', function () {
              var newName = (document.getElementById('prof-edit-name') || {}).value || '';
              var newEmail = (document.getElementById('prof-edit-email') || {}).value || '';
              var newBio = (document.getElementById('prof-edit-bio') || {}).value || '';
              var nameInput = document.getElementById('prof-edit-name');
              var errEl = document.getElementById('prof-edit-error');
              if (newName.trim()) {
                if (errEl) { errEl.style.display = 'none'; }
                if (nameInput) nameInput.removeAttribute('aria-invalid');
                var heightNum = _readOptionalNumber('prof-edit-height');
                var ageNum = _readOptionalNumber('prof-edit-age');
                var sexEl = document.getElementById('prof-edit-sex');
                var sexVal = (sexEl && (sexEl.value === 'male' || sexEl.value === 'female')) ? sexEl.value : '';
                if (heightNum === null || ageNum === null) {
                  var badId = heightNum === null ? 'prof-edit-height' : 'prof-edit-age';
                  var badEl = document.getElementById(badId);
                  if (badEl) badEl.setAttribute('aria-invalid', 'true');
                  if (errEl) {
                    errEl.textContent = '⚠️ ' + (heightNum === null
                      ? _t('panel.profile.heightRange', 'Height must be between 50 and 250 cm')
                      : _t('panel.profile.ageRange', 'Age must be between 1 and 120'));
                    errEl.style.display = 'block';
                  }
                  return;
                }
                // Show loading state on save button
                saveBtn.disabled = true;
                saveBtn.innerHTML = '<span class="prof-btn-icon" aria-hidden="true">' + _saveIcon + '</span> ' + _esc(_t('panel.profile.saving', 'Saving…'));
                var newAvatar = (document.getElementById('prof-edit-avatar') || {}).value || '';
                // Read the picker's current value (kg — the API boundary of
                // the 'kg' system); fall back to the number input or the
                // previously stored weight.
                var weightKg = _curWeight;
                try {
                  if (weightApi && typeof weightApi.getValue === 'function') {
                    var wv = Number(weightApi.getValue());
                    if (!isNaN(wv) && wv > 0) weightKg = wv;
                  } else {
                    var wFallback = document.getElementById('prof-edit-weight-fallback');
                    var wfv = wFallback ? parseFloat(wFallback.value) : NaN;
                    if (!isNaN(wfv) && wfv >= 35 && wfv <= 200) weightKg = wfv;
                  }
                } catch (_) { /* keep the previous weight */ }
                _saveProfile({
                  name: newName.trim(), email: newEmail, bio: newBio, avatarUrl: newAvatar, weight: weightKg,
                  // The optional stature rides the SAME merge, so a blank field
                  // clears it — an unanswered question is a real answer.
                  height: heightNum, age: ageNum, sex: sexVal
                });
                if (typeof window.globalDestroyTripWeightPicker === 'function') {
                  try { window.globalDestroyTripWeightPicker('prof-edit-weight'); } catch (_) { }
                }
                _closeSubPanel();
                mount(slotEl, props);
                if (typeof window.globalShowToast === 'function') {
                  window.globalShowToast('✅ ' + _t('panel.profile.updated', 'Profile updated'), 'success');
                }
              } else {
                if (nameInput) nameInput.setAttribute('aria-invalid', 'true');
                if (errEl) {
                  errEl.textContent = '⚠️ ' + _t('panel.profile.nameRequired', 'Name is required');
                  errEl.style.display = 'block';
                }
              }
            });
          }
        }, 60);
      } else {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('⚠️ ' + _t('panel.profile.editUnavailable', 'Edit panel unavailable'), 'error');
        }
      }
    }

    // Wire edit buttons (full view + condensed)
    var editBtn = slotEl.querySelector('#profile-edit-btn');
    if (editBtn) editBtn.addEventListener('click', _openEditPanel);

    // Shared: sign out. globalLogout() owns the single branded confirmation
    // modal — this panel previously stacked its own generic confirm on top,
    // which made the user confirm twice before logout actually ran.
    function _signOut() {
      _doSignOut();
    }
    function _doSignOut() {
      if (typeof window.globalLogout === 'function') {
        window.globalLogout();
      } else {
        // Defensive fallback: land on the marketing landing page (the
        // server route '/' serves it for signed-out users).
        window.location.href = '/';
      }
    }

    // Sign Out buttons (full view + condensed)
    var signoutBtn = slotEl.querySelector('#profile-signout-btn');
    if (signoutBtn) signoutBtn.addEventListener('click', _signOut);

    // Upgrade to Pro (Basic users only) — uses the canonical in-app upsell
    // action, then re-renders the panel so the PRO badge replaces the CTA.
    var upgradeBtn = slotEl.querySelector('#profile-upgrade-btn');
    if (upgradeBtn) {
      upgradeBtn.addEventListener('click', function () {
        try {
          if (typeof window.__phase141DoUpsell === 'function') {
            window.__phase141DoUpsell('profile');
            mount(slotEl, props);
          }
        } catch (_) { /* best-effort */ }
      });
    }

    // The legacy profile shared modal is REMOVED, so the Account
    // section has no Manage action anymore (the fields are inline and the
    // canonical profile surface is this panel).

    // Change password via right inspector subpanel
    function _openChangePasswordPanel() {
      if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
        var _keyIcon = (icons.svgKey || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="8" cy="15" r="4"></circle><path d="M10.85 12.15L19 4"></path><path d="M18 5l2 2"></path><path d="M15 8l2 2"></path></svg>');
        var _saveIconPw = (icons.svgCheck || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"></path></svg>');
        var pwHtml = '<div class="sp-detail-wrap prof-edit-wrap">'
          + '<div class="sp-detail-body prof-edit-form">'
          + '<div class="prof-edit-field"><label for="prof-pw-current">' + _t('panel.profile.currentPw', 'Current Password') + '</label><input type="password" id="prof-pw-current" class="prof-edit-input" autocomplete="current-password" required></div>'
          + '<div class="prof-edit-field"><label for="prof-pw-new">' + _t('panel.profile.newPw', 'New Password') + '</label><input type="password" id="prof-pw-new" class="prof-edit-input" autocomplete="new-password" required></div>'
          + '<div class="prof-edit-field"><label for="prof-pw-confirm">' + _t('panel.profile.confirmPw', 'Confirm New Password') + '</label><input type="password" id="prof-pw-confirm" class="prof-edit-input" autocomplete="new-password" required></div>'
          + '</div>'
          + '</div>';
        window.globalRightInspector.openSubPanel('profile-change-password', {
          title: _t('panel.profile.changePassword', 'Change Password'),
          icon: '<span class="insp-subpanel-icon-tint insp-subpanel-icon-tint--accent">' + _keyIcon + '</span>',
          footerActions: '<div class="prof-edit-actions">'
            + '<div class="prof-edit-error" id="prof-pw-error" role="alert" aria-live="polite"></div>'
            + '<button type="button" class="prof-form-btn prof-form-btn--primary prof-save-btn" id="prof-pw-save"><span class="prof-btn-icon" aria-hidden="true">' + _saveIconPw + '</span> ' + _t('panel.profile.updatePassword', 'Update Password') + '</button>'
            + '</div>',
          props: { html: pwHtml }
        });
        setTimeout(function () {
          var currInput = document.getElementById('prof-pw-current');
          if (currInput) currInput.focus();
          var saveBtn = document.getElementById('prof-pw-save');
          if (saveBtn) {
            saveBtn.addEventListener('click', function () {
              var curr = (document.getElementById('prof-pw-current') || {}).value || '';
              var newPw = (document.getElementById('prof-pw-new') || {}).value || '';
              var conf = (document.getElementById('prof-pw-confirm') || {}).value || '';
              var errEl = document.getElementById('prof-pw-error');
              function _showErr(msg) {
                if (errEl) { errEl.textContent = '⚠️ ' + msg; errEl.style.display = 'block'; }
              }
              if (errEl) errEl.style.display = 'none';
              if (!curr) {
                _showErr(_t('panel.profile.currPwReq', 'Current password is required'));
                return;
              }
              if (newPw.length < 6) {
                _showErr(_t('panel.profile.pwMinLength', 'New password must be at least 6 characters'));
                return;
              }
              if (newPw !== conf) {
                _showErr(_t('panel.profile.pwMismatch', 'Passwords do not match'));
                return;
              }
              saveBtn.disabled = true;
              saveBtn.innerHTML = '<span class="prof-btn-icon" aria-hidden="true">' + _saveIconPw + '</span> ' + _esc(_t('panel.profile.updating', 'Updating…'));
              function _restore() {
                saveBtn.disabled = false;
                saveBtn.innerHTML = '<span class="prof-btn-icon" aria-hidden="true">' + _saveIconPw + '</span> ' + _esc(_t('panel.profile.updatePassword', 'Update Password'));
              }
              // Real change-password request (POST /api/auth/change-password,
              // CSRF + session-protected via the canonical API service).
              var reqFn = (typeof window.API !== 'undefined' && window.API && typeof window.API.apiRequest === 'function')
                ? function (body) { return window.API.apiRequest('/auth/change-password', 'POST', body); }
                : (typeof window.globalChangePassword === 'function'
                  ? function (body) { return window.globalChangePassword(body); }
                  : null);
              if (!reqFn) {
                _restore();
                _showErr(_t('panel.profile.pwUnavailable', 'Password change is unavailable right now'));
                return;
              }
              Promise.resolve()
                .then(function () { return reqFn({ oldPassword: curr, newPassword: newPw }); })
                .then(function () {
                  _closeSubPanel();
                  if (typeof window.globalShowToast === 'function') {
                    window.globalShowToast('✅ ' + _t('panel.profile.pwUpdated', 'Password updated successfully'), 'success');
                  }
                })
                .catch(function (err) {
                  _restore();
                  var msg = (err && err.message) ? err.message : _t('panel.profile.pwUpdateFailed', 'Could not update password');
                  _showErr(msg);
                });
            });
          }
        }, 60);
      } else if (typeof window.globalOpenAccountPasswordModal === 'function') {
        window.globalOpenAccountPasswordModal();
      }
    }

    var changePwBtn = slotEl.querySelector('#profile-change-pw-trigger');
    if (changePwBtn) {
      changePwBtn.addEventListener('click', _openChangePasswordPanel);
    }

    // 5K La Vuelta Verde account link (identity/login link)
    function _refreshFiveKStatus() {
      var statusEl = slotEl.querySelector('#prof-fivek-status');
      var row = slotEl.querySelector('#prof-fivek-row');
      // Row is hidden on request; skip the status request while it stays hidden.
      if (!statusEl || !row || row.hidden) return;
      fetch('/api/auth/5kverde/status', { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d || !d.ok) return;
          var linked = !!d.linked;
          var rid = String(d.runnerId || '');
          statusEl.innerHTML = linked
            ? '<span class="prof-pill prof-pill--success">Vinculada @' + _esc(rid) + '</span>'
            : '<span class="prof-pill">No vinculada</span>';
          var oldBtn = row.querySelector('#profile-fivek-disconnect-btn, #profile-fivek-connect-btn');
          if (oldBtn) oldBtn.remove();
          if (linked) {
            var btn = document.createElement('button');
            btn.className = 'prof-pill prof-pill--accent';
            btn.id = 'profile-fivek-disconnect-btn';
            btn.type = 'button';
            btn.textContent = 'Desvincular';
            btn.addEventListener('click', _disconnectFiveK);
            statusEl.parentNode.appendChild(btn);
          } else {
            var a = document.createElement('a');
            a.className = 'prof-pill prof-pill--accent';
            a.id = 'profile-fivek-connect-btn';
            a.href = '/api/auth/5kverde/start?mode=link&returnTo=/landing.html';
            a.textContent = 'Vincular';
            statusEl.parentNode.appendChild(a);
          }
        })
        .catch(function () {});
    }
    function _disconnectFiveK() {
      var btn = slotEl.querySelector('#profile-fivek-disconnect-btn');
      if (btn) { btn.disabled = true; btn.textContent = '...'; }
      fetch('/api/auth/csrf', { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          var token = d && (d.csrfToken || d.token) ? (d.csrfToken || d.token) : '';
          return fetch('/api/auth/5kverde/disconnect', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
            body: '{}'
          });
        })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (d) {
          if (d && d.success) {
            _refreshFiveKStatus();
          } else {
            if (btn) { btn.disabled = false; btn.textContent = 'Desvincular'; }
            if (d && d.error) alert(d.error);
          }
        })
        .catch(function () {
          if (btn) { btn.disabled = false; btn.textContent = 'Desvincular'; }
        });
    }
    var fivekDisconnectBtn = slotEl.querySelector('#profile-fivek-disconnect-btn');
    if (fivekDisconnectBtn) fivekDisconnectBtn.addEventListener('click', _disconnectFiveK);
    _refreshFiveKStatus();

    // Emergency contact — right inspector subpanel (name + phone). Saved via
    // the merge-aware _saveProfile, so the other profile fields survive.
    function _openEmergencyPanel() {
      var p = _readProfile();
      // Built before the markup string: the example number starts with '+', and
      // a bare `+` inside a concatenated attribute is what
      // `audit:attr-escaping` reads as an unescaped value.
      var emPhonePlaceholder = _t('panel.profile.emergencyPhonePlaceholder', '+34 600 123 456');
      if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
        var emHtml = '<div class="sp-detail-wrap">'
          + '<div class="sp-detail-hero">'
          + '<div class="sp-detail-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgAlert || _profIcon('svgAlert') || '🚨') + '</div>'
          + '<div>'
          + '<div class="sp-detail-name">' + _t('panel.profile.emergency', 'Emergency Contact') + '</div>'
          + '</div>'
          + '</div>'
          + '<div class="sp-detail-body">'
          + '<div class="prof-edit-field"><label for="prof-em-name">' + _t('panel.profile.emergencyName', 'Contact name') + '</label><input type="text" id="prof-em-name" value="' + _esc(p.emergencyName) + '" class="prof-edit-input" placeholder="' + _escAttr(_t('panel.profile.emergencyNamePlaceholder', 'e.g. Maria')) + '" autocomplete="off"></div>'
          + '<div class="prof-edit-field"><label for="prof-em-phone">' + _t('panel.profile.emergencyPhone', 'Phone number') + '</label><input type="tel" id="prof-em-phone" value="' + _esc(p.emergencyPhone) + '" class="prof-edit-input" placeholder="' + _escAttr(emPhonePlaceholder) + '" autocomplete="off" inputmode="tel" pattern="[0-9+\\(\\)\\s.\\-]*"></div>'
          + '<div class="prof-edit-field"><p class="prof-edit-hint">' + _t('panel.profile.emergencyHint2', 'Leave empty to clear. Shown on the active trip card.') + '</p></div>'
          + '<div class="prof-edit-field prof-edit-error" id="prof-em-error" role="alert" aria-live="polite"></div>'
          + '<button type="button" class="prof-form-btn prof-form-btn--primary prof-save-btn" id="prof-em-save"><span class="prof-btn-icon" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCheck || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"></path></svg>') + '</span> ' + _t('panel.common.save', 'Save') + '</button>'
          + '</div>'
          + '</div>';
        window.globalRightInspector.openSubPanel('profile-emergency', {
          title: _t('panel.profile.emergency', 'Emergency Contact'),
          icon: '🚨',
          props: { html: emHtml }
        });
        setTimeout(function () {
          var nameInput = document.getElementById('prof-em-name');
          if (nameInput) nameInput.focus();
          // A phone field takes a phone number, not prose (user report
          // 2026-11: "do not allow to type letters"): every keystroke and paste
          // is filtered to digits and the punctuation a number can carry, so the
          // stored contact is always dialable. `inputmode` + `pattern` on the
          // input give the same rule to the keyboard and to the browser.
          var phoneInput = document.getElementById('prof-em-phone');
          if (phoneInput) {
            var cleanPhone = function () {
              var raw = String(phoneInput.value || '');
              var next = raw.replace(/[^0-9+()\s.\-]/g, '');
              if (next !== raw) phoneInput.value = next;
            };
            phoneInput.addEventListener('input', cleanPhone);
            phoneInput.addEventListener('paste', function () { setTimeout(cleanPhone, 0); });
          }
          var saveBtn = document.getElementById('prof-em-save');
          if (saveBtn) {
            saveBtn.addEventListener('click', function () {
              var newName = (document.getElementById('prof-em-name') || {}).value || '';
              var newPhone = (document.getElementById('prof-em-phone') || {}).value || '';
              if (!newName.trim() && !newPhone.trim()) {
                var errEl = document.getElementById('prof-em-error');
                if (errEl) { errEl.textContent = '⚠️ ' + _t('panel.profile.emergencyRequired', 'Enter a contact name or phone'); errEl.style.display = 'block'; }
                return;
              }
              // The save is synchronous (localStorage) — the "Saving…"
              // state must never strand on the button: restore it if any
              // close/re-render step throws, so the CTA always returns to
              // a usable state (user-reported stuck "Saving…" bug).
              var _emSaveIcon = (window.UL_ICONS || {}).svgCheck || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"></path></svg>';
              try {
                saveBtn.disabled = true;
                saveBtn.innerHTML = '<span class="prof-btn-icon" aria-hidden="true">' + _emSaveIcon + '</span> ' + _esc(_t('panel.profile.saving', 'Saving…'));
                _saveProfile({ emergencyName: newName.trim(), emergencyPhone: newPhone.trim() });
                _closeSubPanel();
                // Re-mount WITHOUT the section:'emergency' flag so the
                // setup subpanel doesn't re-open after a successful save
                // (the SOS shortcut flow lands the user back on the panel).
                var remountProps = (props && props.section === 'emergency')
                  ? Object.assign({}, props, { section: undefined }) : props;
                mount(slotEl, remountProps);
                if (typeof window.globalShowToast === 'function') {
                  window.globalShowToast('🚨 ' + _t('panel.profile.emergencySaved', 'Emergency contact saved'), 'success');
                }
              } catch (_) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = '<span class="prof-btn-icon" aria-hidden="true">' + _emSaveIcon + '</span> ' + _esc(_t('panel.common.save', 'Save'));
              }
            });
          }
        }, 60);
      } else {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('⚠️ ' + _t('panel.profile.editUnavailable', 'Edit panel unavailable'), 'error');
        }
      }
    }

    var emEditBtn = slotEl.querySelector('#profile-emergency-edit-btn');
    if (emEditBtn) {
      emEditBtn.addEventListener('click', _openEmergencyPanel);
    }

    // User request: the Active Trip SOS button routes here with
    // section:'emergency' — mount the profile panel and open the Emergency
    // Contact subpanel directly, so the setup shortcut lands on the form.
    if (props && props.section === 'emergency') {
      setTimeout(function () { _openEmergencyPanel(); }, 0);
    }

    // Export data — server archive (trips, gear, crew …) merged with the
    // client-only data (profile, home location, plugin states, saved routes).
    var exportBtn = slotEl.querySelector('#profile-export-btn');
    if (exportBtn) {
      exportBtn.addEventListener('click', async function () {
        // Collect the client-only payload the server archive can never see.
        var plugins = {};
        var _pl = (typeof window !== 'undefined' && window.pluginList) || [];
        for (var ei = 0; ei < _pl.length; ei++) {
          if (!_pl[ei]) continue;
          // Dev-only extensions (Scenario Mocking) are not part of a
          // non-developer export — never shown or counted for them.
          if (_pl[ei].isDeveloper && !_profileIsDev()) continue;
          plugins[_pl[ei].id] = localStorage.getItem('plugin_' + _pl[ei].id) !== 'false';
        }
        var savedRoutes = JSON.parse(window.localStorage.getItem('td_saved_routes') || 'null');
        var clientData = {
          clientProfile: _readProfile(),
          homeLocation: _readHomeLocation(),
          savedProfile: JSON.parse(window.localStorage.getItem('td_user_profile') || 'null'),
          designerDraft: JSON.parse(window.localStorage.getItem('td_shell_designer_draft') || 'null'),
          savedRoutes: Array.isArray(savedRoutes) ? savedRoutes : (savedRoutes || undefined),
          plugins: plugins
        };

        try {
          // Fetch the authenticated server archive (trips, gear, crew, logs,
          // favourites, drafts …). Secrets are redacted server-side.
          var serverBundle = null;
          try {
            var res = await fetch('/api/export', {
              headers: { Accept: 'application/json' },
              credentials: 'same-origin'
            });
            if (res.ok) {
              serverBundle = await res.json();
            }
          } catch (_serverErr) {
            serverBundle = null;
          }

          var exportData = {
            exportedAt: new Date().toISOString(),
            format: 'ul-trip-planner-export-v1',
            archive: serverBundle || { error: 'Server archive unavailable', collections: {} },
            clientOnly: clientData
          };
          // Create downloadable blob
          var blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = 'ul-trip-planner-export-' + new Date().toISOString().slice(0, 10) + '.json';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          var exportedMsg = serverBundle
            ? _t('panel.profile.exported', 'Data exported successfully')
            : _t('panel.profile.exportPartial', 'Exported local data — cloud data unavailable');
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('📤 ' + exportedMsg, serverBundle ? 'success' : 'warning');
          }
        } catch (e) {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('⚠️ ' + _t('panel.profile.exportFailed', 'Export failed'), 'error');
          }
        }
      });
    }

    // Send feedback — opens the shared FEEDBACK & BUG REPORTS dialog
    // (globalOpenAccountFeedbackModal, ModalsController.html).
    var feedbackBtn = slotEl.querySelector('#profile-feedback-btn');
    if (feedbackBtn) {
      feedbackBtn.addEventListener('click', function () {
        if (typeof window.globalOpenAccountFeedbackModal === 'function') {
          window.globalOpenAccountFeedbackModal();
        } else if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('⚠️ ' + _t('panel.profile.feedbackUnavailable', 'Feedback dialog unavailable'), 'error');
        }
      });
    }

    // Delete account
    var deleteBtn = slotEl.querySelector('#profile-delete-account-btn');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', function () {
        if (typeof window.globalOpenAccountDeleteModal === 'function') {
          window.globalOpenAccountDeleteModal();
        } else if (typeof window.globalShowConfirmDialog === 'function') {
          window.globalShowConfirmDialog(
            _t('panel.profile.delete', 'Delete account'),
            _t('panel.profile.deleteDesc', 'Permanently delete your account and all associated data. This action cannot be undone.'),
            _t('panel.profile.delete', 'Delete'),
            _t('panel.common.cancel', 'Cancel'),
            function (confirmed) {
              if (confirmed && typeof window.globalShowToast === 'function') {
                window.globalShowToast('🗑️ ' + _t('panel.profile.deleted', 'Account deletion requested'), 'info');
              }
            }
          );
        }
      });
    }
  }

  function unmount() { }

  // Standalone Emergency Contact editor (user request): opens the emergency
  // name/phone form as a right-inspector SUB-PANEL without mounting the whole
  // Profile panel as the base — so a caller sitting on top of another sheet
  // (e.g. the Trip Dialer dashboard widget) can drill straight into the
  // emergency form and return to its own sheet when the sub-panel closes.
  // Shares the exact form HTML + save wiring of the in-panel editor above.
  // onSaved() fires after a successful save (after the sub-panel closes) so
  // the caller can refresh its own view of the contact.
  function openEmergencyEditor(onSaved) {
    var p = _readProfile();
    // Built before the markup string: the example number starts with '+', and a
    // bare `+` inside a concatenated attribute is what `audit:attr-escaping`
    // reads as an unescaped value.
    var emPhonePlaceholder = _t('panel.profile.emergencyPhonePlaceholder', '+34 600 123 456');
    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      var emHtml = '<div class="sp-detail-wrap">'
        + '<div class="sp-detail-hero">'
        + '<div class="sp-detail-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgAlert || _profIcon('svgAlert') || '🚨') + '</div>'
        + '<div>'
        + '<div class="sp-detail-name">' + _t('panel.profile.emergency', 'Emergency Contact') + '</div>'
        + '</div>'
        + '</div>'
        + '<div class="sp-detail-body">'
        + '<div class="prof-edit-field"><label for="prof-em-name">' + _t('panel.profile.emergencyName', 'Contact name') + '</label><input type="text" id="prof-em-name" value="' + _esc(p.emergencyName) + '" class="prof-edit-input" placeholder="' + _escAttr(_t('panel.profile.emergencyNamePlaceholder', 'e.g. Maria')) + '" autocomplete="off"></div>'
        + '<div class="prof-edit-field"><label for="prof-em-phone">' + _t('panel.profile.emergencyPhone', 'Phone number') + '</label><input type="tel" id="prof-em-phone" value="' + _esc(p.emergencyPhone) + '" class="prof-edit-input" placeholder="' + _escAttr(emPhonePlaceholder) + '" autocomplete="off" inputmode="tel" pattern="[0-9+\\(\\)\\s.\\-]*"></div>'
        + '<div class="prof-edit-field"><p class="prof-edit-hint">' + _t('panel.profile.emergencyHint2', 'Leave empty to clear. Shown on the active trip card.') + '</p></div>'
        + '<div class="prof-edit-field prof-edit-error" id="prof-em-error" role="alert" aria-live="polite"></div>'
        + '<button type="button" class="prof-form-btn prof-form-btn--primary prof-save-btn" id="prof-em-save"><span class="prof-btn-icon" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCheck || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"></path></svg>') + '</span> ' + _t('panel.common.save', 'Save') + '</button>'
        + '</div>'
        + '</div>';
      window.globalRightInspector.openSubPanel('profile-emergency', {
        title: _t('panel.profile.emergency', 'Emergency Contact'),
        icon: '🚨',
        props: { html: emHtml }
      });
      setTimeout(function () {
        var nameInput = document.getElementById('prof-em-name');
        if (nameInput) nameInput.focus();
        var saveBtn = document.getElementById('prof-em-save');
        if (saveBtn) {
          saveBtn.addEventListener('click', function () {
            var newName = (document.getElementById('prof-em-name') || {}).value || '';
            var newPhone = (document.getElementById('prof-em-phone') || {}).value || '';
            if (!newName.trim() && !newPhone.trim()) {
              var errEl = document.getElementById('prof-em-error');
              if (errEl) { errEl.textContent = '⚠️ ' + _t('panel.profile.emergencyRequired', 'Enter a contact name or phone'); errEl.style.display = 'block'; }
              return;
            }
            var _emSaveIcon = (window.UL_ICONS || {}).svgCheck || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"></path></svg>';
            try {
              saveBtn.disabled = true;
              saveBtn.innerHTML = '<span class="prof-btn-icon" aria-hidden="true">' + _emSaveIcon + '</span> ' + _esc(_t('panel.profile.saving', 'Saving…'));
              _saveProfile({ emergencyName: newName.trim(), emergencyPhone: newPhone.trim() });
              try {
                if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
                  window.globalRightInspector.closeSubPanel();
                }
              } catch (_) {}
              // Same phone rule as the setup flow: digits and the punctuation a
              // number can carry, nothing else (user report 2026-11: "do not
              // allow to type letters").
              if (typeof onSaved === 'function') {
                var _phoneEl = document.getElementById('prof-em-phone');
                if (_phoneEl && !_phoneEl.__profPhoneBound) {
                  _phoneEl.__profPhoneBound = true;
                  var _cleanPhone = function () {
                    var _raw = String(_phoneEl.value || '');
                    var _next = _raw.replace(/[^0-9+()\s.\-]/g, '');
                    if (_next !== _raw) _phoneEl.value = _next;
                  };
                  _phoneEl.addEventListener('input', _cleanPhone);
                  _phoneEl.addEventListener('paste', function () { setTimeout(_cleanPhone, 0); });
                }
                onSaved();
              }
              if (typeof window.globalShowToast === 'function') {
                window.globalShowToast('🚨 ' + _t('panel.profile.emergencySaved', 'Emergency contact saved'), 'success');
              }
            } catch (_) {
              saveBtn.disabled = false;
              saveBtn.innerHTML = '<span class="prof-btn-icon" aria-hidden="true">' + _emSaveIcon + '</span> ' + _esc(_t('panel.common.save', 'Save'));
            }
          });
        }
      }, 60);
    } else if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast('⚠️ ' + _t('panel.profile.editUnavailable', 'Edit panel unavailable'), 'error');
    }
  }

  var ProfilePanel = {
    mount: mount,
    unmount: unmount,
    refresh: mount,
    getContent: function (props) { return _buildHtml(props); },
    openEmergencyEditor: openEmergencyEditor
  };

  if (typeof window !== 'undefined') {
    window.ProfilePanel = ProfilePanel;
  }
})();
