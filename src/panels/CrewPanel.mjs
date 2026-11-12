/**
 * CrewPanel — Adventure Crew & Roster (v2 mockup-based redesign).
 * ==================================================================
 * Phase 138 PR-N: Full rewrite based on crew_manager_full_mockup.html.
 *
 * Features:
 *   - Grid view (big cards like mockup)
 *   - Arrow buttons (↑ ↓) for reordering
 *   - Weight slider for body weight (1–300 kg)
 *   - Pet size chips (small/medium/large) + slider
 *   - No pack weight (removed per user request)
 *   - Image URL input + "🎲 Random" button (Unsplash → initials fallback)
 *   - Emoji badge picker
 *   - Slide-in edit sub-panel via globalRightInspector
 *   - MongoDB persistence (API.rpc) with localStorage fallback
 *   - No import roster (removed per user request)
 *
 * Mount contract:
 *   CrewPanel = { mount(slotEl, props), unmount(slotEl) }
 *   Registered as 'crew' in index-shell.html → InspectorSlot
 */

(function () {
  'use strict';

  var S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };

  function _t(key, fallback) {
    if (typeof S.t === 'function') return S.t(key, fallback || key);
    return fallback || key;
  }

  // ═══ Constants ═════════════════════════════════════════════════════════

  var STORAGE_KEY_EXPLORERS = 'crew_explorers_list';
  var STORAGE_KEY_PARTNERS = 'crew_partners_list';
  var USER_MEMBER_ID = '__self__';

  // Editor callback hook: the Trip Designer (and any other caller) opens
  // this panel's full add/edit form through window.globalOpenCrewMemberEditor
  // and registers an onSaved callback so it can refresh after the member is
  // persisted. Cleared once consumed (a member added, not per keystroke).
  var _pendingEditorCallback = null;

  // Canonical fine-tune body-weight picker (twt-steppers) — the same picker
  // the profile panel uses (user request). Kept at module scope so the
  // type-switch re-render and save path can read/destroy the active instance.
  var _crewWeightApi = null;
  var _crewPetWeightApi = null;

  var PET_SIZES = ['small', 'medium', 'large'];
  var PET_WEIGHT_PRESETS = { small: 8, medium: 25, large: 50 };
  function _derivePetSize(weight) {
    if (weight < PET_SIZE_THRESHOLDS.small) return 'small';
    if (weight < PET_SIZE_THRESHOLDS.medium) return 'medium';
    return 'large';
  }
  var PET_SIZE_THRESHOLDS = { small: 15, medium: 40 }; // small <15, medium <40, large >=40

  // Local Adventure Crew artwork is the source for generated avatar choices.
  // Keep these as browser-resolvable source paths; the build copies src/assets
  // into the public asset tree.
  var RANDOM_IMAGES = [
    '/assets/svg/adventure crew/adventure crew - robot and pet.svg',
    '/assets/svg/adventure crew/robot/adventure crew - robot 2.svg',
    '/assets/svg/adventure crew/robot/adventure crew - robot 3.svg',
    '/assets/svg/adventure crew/robot/adventure crew - robot 4.svg',
    '/assets/svg/adventure crew/robot/adventure crew - robot 5.svg',
    '/assets/svg/adventure crew/robot/adventure crew - robot 6.svg',
    '/assets/svg/adventure crew/robot/adventure crew - robot 7.svg',
    '/assets/svg/adventure crew/robot/adventure crew - robot 8.svg',
    '/assets/svg/adventure crew/robot/adventure crew - robot 9.svg',
    '/assets/svg/adventure crew/robot/adventure crew - robot 10.svg'
  ];

  var RANDOM_DOGS = [
    '/assets/svg/adventure crew/pet/adventure crew - full pet.svg',
    '/assets/svg/adventure crew/pet/adventure crew - full pet2.svg',
    '/assets/svg/adventure crew/pet/adventure crew - full pet 3.svg',
    '/assets/svg/adventure crew/pet/adventure crew - full pet 4.svg',
    '/assets/svg/adventure crew/pet/adventure crew - full pet 5.svg',
    '/assets/svg/adventure crew/pet/adventure crew - full pet 6.svg'
  ];

  var EMOJI_OPTIONS = ['👤','👑','🧭','⛑️','📷','🎒','🏕️','🔥','🧗','🚵','🎣','🌍','🩺','🔧','📡','🐕','🐕‍🦺','🐩','🐾','🐶','🦮'];

  // Role presets, sorted A-Z by display name (user request) so the popover
  // list is predictable. Safe to add presets — keep this order at author time.
  var ROLE_PRESETS = {
    explorer: [
      { icon: '🍳', name: 'Cook' },
      { icon: '🚐', name: 'Driver' },
      { icon: '🎒', name: 'Gear Master' },
      { icon: '⛑️', name: 'Medic' },
      { icon: '🧭', name: 'Navigator' },
      { icon: '🏃', name: 'Pacer' },
      { icon: '📷', name: 'Photographer' },
      { icon: '🦺', name: 'Safety Officer' },
      { icon: '🔭', name: 'Scout' },
      { icon: '🧹', name: 'Sweep' },
      { icon: '👑', name: 'Trip Leader' },
      { icon: '🌲', name: 'Wilderness Guide' },
    ],
    partner: [
      { icon: '🛡️', name: 'Guardian' },
      { icon: '🐾', name: 'Mascot' },
      { icon: '📦', name: 'Pack Animal' },
      { icon: '👃', name: 'Scent Hound' },
      { icon: '🦮', name: 'Service Animal' },
      { icon: '🐕', name: 'Trail Dog' },
      { icon: '🐕‍🦺', name: 'Tracking Dog' },
    ]
  };

  // ═══ Helpers ════════════════════════════════════════════════════════════

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _escAttr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function _assetUrl(url) {
    var value = String(url || '').trim();
    if (!value) return value;
    if (/^(?:data:|blob:)/i.test(value)) return value;
    if (/^https?:/i.test(value)) {
      // The random-photo picker fills the URL field with a fully-qualified
      // URL; normalize same-origin ones back to a root-relative path so
      // stored avatars stay portable across environments (localhost vs.
      // deployed origin). External URLs pass through untouched.
      if (typeof window !== 'undefined' && window.location && window.location.origin) {
        try {
          var parsed = new URL(value);
          if (parsed.origin === window.location.origin) {
            // pathname is already percent-encoded; do NOT re-encode or
            // %20 becomes %2520 and the asset no longer resolves.
            return parsed.pathname + parsed.search;
          }
        } catch (_) {}
      }
      return value;
    }
    if (value.charAt(0) !== '/') value = '/' + value;
    // Percent-encode only what isn't already encoded so _assetUrl is
    // idempotent: re-rendering a saved avatar (whose path was already
    // encoded at save time) must not turn %20 into %2520.
    return value.replace(/%(?![0-9a-fA-F]{2})|[^a-zA-Z0-9\-._~!$&'()*+,;=:@/?%]/g, function (ch) {
      return ch === '%' ? '%25' : encodeURIComponent(ch);
    });
  }

  // Fully-qualify a local asset path so the URL field holds a real,
  // clickable URL (e.g. after clicking the 🎲 random button). Values are
  // normalized back to root-relative paths by _assetUrl on save.
  function _toAbsoluteAssetUrl(path) {
    var value = String(path || '').trim();
    if (!value || /^(?:https?:|data:|blob:)/i.test(value)) return value;
    if (typeof window === 'undefined' || !window.location || !window.location.origin) return value;
    try {
      return new URL(value, window.location.origin).href;
    } catch (_) {
      return value;
    }
  }

  function _initials(name) {
    if (!name) return '?';
    var parts = String(name).trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function _uid(prefix) {
    return (prefix || 'exp-') + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
  }

  // Canonical body-weight field for the crew edit form: the fine-tune
  // weight picker (twt-steppers) also used by the profile panel, with a
  // fixed "kg" domain so crew members carry a canonical body weight. Falls
  // back to the legacy range slider if the picker isn't loaded (defensive).
  // Returns the full form-field HTML so callers can keep their label/wire
  // contract (edit-weight-val mirrors the readout for a11y tests).
  /**
   * The OPTIONAL refinement fields from the edit form, bounded.
   *
   * A person answers height + age + sex, an animal answers a life stage. Blank
   * is a valid answer for every one of them — it means "not stated", and the
   * planner then keeps its standard resting rate for that member (see
   * `_humanRestRate` / `_dogRestRate` in src/services/HydrationScenario.mjs,
   * whose OPTIONAL_FIELDS these min/max attributes mirror).
   *
   * A TYPED value that cannot be used is reported instead of silently dropped:
   * `invalid` carries the message for the caller to surface, and the caller
   * must not save.
   *
   * @param {boolean} isPet — which field set the form is showing
   * @returns {{height:(number|string), age:(number|string), sex:string, lifeStage:string, invalid:string}}
   */
  function _readCrewStatureForm(isPet) {
    var blank = { height: '', age: '', sex: '', lifeStage: '', invalid: '' };
    if (isPet) {
      var stageEl = document.getElementById('edit-life-stage');
      var stage = stageEl ? String(stageEl.value) : '';
      blank.lifeStage = (stage === 'puppy' || stage === 'adult' || stage === 'senior') ? stage : '';
      return blank;
    }
    var out = { height: '', age: '', sex: '', lifeStage: '', invalid: '' };
    var fields = [
      { id: 'edit-height', key: 'height', message: _t('panel.profile.heightRange', 'Height must be between 50 and 250 cm') },
      { id: 'edit-age', key: 'age', message: _t('panel.profile.ageRange', 'Age must be between 1 and 120') }
    ];
    for (var i = 0; i < fields.length; i++) {
      var el = document.getElementById(fields[i].id);
      if (!el) continue;
      var raw = String(el.value == null ? '' : el.value).trim();
      if (!raw) continue;
      var n = parseFloat(raw);
      var min = parseFloat(el.min);
      var max = parseFloat(el.max);
      if (isNaN(n) || !(n >= min && n <= max)) {
        return { height: '', age: '', sex: '', lifeStage: '', invalid: fields[i].message };
      }
      out[fields[i].key] = n;
    }
    var sexEl = document.getElementById('edit-sex');
    if (sexEl && (sexEl.value === 'male' || sexEl.value === 'female')) out.sex = sexEl.value;
    return out;
  }

  function _buildWeightControl(weightKg) {
    var w = (parseFloat(weightKg) > 0) ? parseFloat(weightKg) : 75;
    // A heading, not a <label> with no `for` — the picker names its own inputs.
    var label = '<div class="cv2-form-label">' + _t('panel.crew.weight', 'Body Weight') + '</div>';
    var pickerHtml = label;
    if (typeof window !== 'undefined' && typeof window.globalGetTripWeightPickerHtml === 'function') {
      try {
        pickerHtml = label + window.globalGetTripWeightPickerHtml({
          prefix: 'crew-edit-weight',
          unitSystem: 'kg',
          value: w,
          min: 1, max: 300,
          hidePresets: true, hideFooter: true, hideLabel: true,
          label: _t('panel.crew.weight', 'Body Weight')
        });
      } catch (_) { pickerHtml = label; }
    }
    // If the picker didn't render (not loaded), fall back to the legacy
    // slider — it keeps the edit-weight / edit-weight-val ids the wiring
    // and save path rely on.
    if (!pickerHtml || pickerHtml === label) {
      pickerHtml = label
        + '<span id="edit-weight-val" class="cv2-edit-weight-val">' + w + ' kg</span>'
        + '<input type="range" id="edit-weight" min="1" max="300" value="' + w + '" step="0.5" class="cv2-form-slider cv2-form-slider--body">';
    }
    return '<div class="cv2-form-field">' + pickerHtml + '</div>';
  }

  function _buildWeightControlPet(weightKg) {
    var w = (parseFloat(weightKg) > 0) ? parseFloat(weightKg) : 25;
    var label = '<div class="cv2-form-label">' + _t('panel.crew.size', 'Size') + '</div>';
    var pickerHtml = label;
    if (typeof window !== 'undefined' && typeof window.globalGetTripWeightPickerHtml === 'function') {
      try {
        pickerHtml = label + window.globalGetTripWeightPickerHtml({
          prefix: 'crew-edit-pet',
          unitSystem: 'kg',
          value: w,
          min: 1, max: 100,
          hidePresets: true, hideFooter: true, hideLabel: true,
          label: _t('panel.crew.size', 'Size')
        });
      } catch (_) { pickerHtml = label; }
    }
    if (!pickerHtml || pickerHtml === label) {
      pickerHtml = label
        + '<span id="edit-pet-weight-val" class="cv2-edit-weight-val">' + w.toFixed(1) + ' kg</span>'
        + '<input type="range" id="edit-pet-size-slider" min="1" max="100" value="' + w + '" step="0.5" class="cv2-form-slider cv2-form-slider--purple">';
    }
    return pickerHtml;
  }

  function _destroyCrewWeightPicker() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalDestroyTripWeightPicker === 'function') {
        window.globalDestroyTripWeightPicker('crew-edit-weight');
      }
    } catch (_) {}
    _crewWeightApi = null;
  }

  function _destroyCrewPetWeightPicker() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalDestroyTripWeightPicker === 'function') {
        window.globalDestroyTripWeightPicker('crew-edit-pet');
      }
    } catch (_) {}
    _crewPetWeightApi = null;
  }

  function _readCrewWeightKg() {
    try {
      if (_crewWeightApi && typeof _crewWeightApi.getValue === 'function') {
        var v = Number(_crewWeightApi.getValue());
        if (!isNaN(v) && v > 0) return v;
      }
    } catch (_) {}
    var sl = document.getElementById('edit-weight');
    var v2 = sl ? parseFloat(sl.value) : NaN;
    return (!isNaN(v2) && v2 > 0) ? v2 : 75;
  }

  function _readCrewPetWeightKg() {
    try {
      if (_crewPetWeightApi && typeof _crewPetWeightApi.getValue === 'function') {
        var v = Number(_crewPetWeightApi.getValue());
        if (!isNaN(v) && v > 0) return v;
      }
    } catch (_) {}
    var sl = document.getElementById('edit-pet-size-slider');
    var v2 = sl ? parseFloat(sl.value) : NaN;
    return (!isNaN(v2) && v2 > 0) ? v2 : 25;
  }

  // Pet size is stored as an enum value ('small'|'medium'|'large'); display
  // a localized label while keeping the stored value untouched.
  function _petSizeLabel(size) {
    if (size === 'small') return _t('panel.crew.sizeSmall', 'Small');
    if (size === 'large') return _t('panel.crew.sizeLarge', 'Large');
    return _t('panel.crew.sizeMedium', 'Medium');
  }

  function _getSelfProfile() {
    // Canonical identity for the crew "You" leader. Always mirrors the live
    // user profile (name, avatar, weight, email) so the leader never drifts
    // into a separate, out-of-sync identity. Reads window.__userIdentity /
    // currentUser first (auth cache), then the persisted td_user_profile for
    // fields the cache doesn't carry (body weight). Falls back to 'You'.
    // height / age / sex are the OPTIONAL hydration-refinement fields (see the
    // "Better estimates" disclosure in the edit form), null when unstated.
    var out = { name: '', avatarUrl: '', weight: null, email: '', height: null, age: null, sex: '' };
    try {
      if (typeof window === 'undefined') return { name: 'You', avatarUrl: '', weight: null, email: '' };
      // window.currentUser is retired (PR-A4); canonical identity is window.__userIdentity
      var src = window.__userIdentity;
      if (src) {
        out.name = (src.displayName || src.name || src.email || '').trim();
        out.avatarUrl = src.avatarUrl || src.photoURL || src.photo || '';
        out.email = src.email || '';
      }
      var stored = window.localStorage && window.localStorage.getItem('td_user_profile');
      if (stored) {
        var parsed = JSON.parse(stored);
        if (parsed) {
          if (!out.name && parsed.name) out.name = String(parsed.name).trim();
          if (!out.avatarUrl && parsed.avatarUrl) out.avatarUrl = String(parsed.avatarUrl);
          if (!out.email && parsed.email) out.email = String(parsed.email);
          if (parsed.weight != null) {
            var w = parseFloat(parsed.weight);
            if (!isNaN(w) && w > 0) out.weight = w;
          }
          var ph = parseFloat(parsed.height);
          if (!isNaN(ph) && ph >= 50 && ph <= 250) out.height = ph;
          var pa = parseFloat(parsed.age);
          if (!isNaN(pa) && pa >= 1 && pa <= 120) out.age = pa;
          if (parsed.sex === 'male' || parsed.sex === 'female') out.sex = parsed.sex;
        }
      }
    } catch (_) {}
    if (!out.name) out.name = 'You';
    return out;
  }

  // ═══ Data layer ════════════════════════════════════════════════════════

  var _allMembers = [];
  var _slotEl = null;
  var _props = null;
  var _initialLoadDone = false;

  function _readLocalExplorers() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(STORAGE_KEY_EXPLORERS);
      if (raw) { var parsed = JSON.parse(raw); if (Array.isArray(parsed)) return parsed; }
    } catch (_) {}
    return [];
  }

  function _readLocalPartners() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(STORAGE_KEY_PARTNERS);
      if (raw) { var parsed = JSON.parse(raw); if (Array.isArray(parsed)) return parsed; }
    } catch (_) {}
    return [];
  }

  function _saveLocal(explorers, partners) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY_EXPLORERS, JSON.stringify(explorers));
        window.localStorage.setItem(STORAGE_KEY_PARTNERS, JSON.stringify(partners));
      }
    } catch (_) {}
  }

  function _ensureDefaultUser(members) {
    // Always ensure the default user ("You") is present at index 0
    var hasSelf = false;
    for (var si = 0; si < members.length; si++) {
      if (members[si].memberId === USER_MEMBER_ID) { hasSelf = true; break; }
    }
    if (!hasSelf) {
      var identity = _getSelfProfile();
      members.unshift({
        memberId: USER_MEMBER_ID,
        type: 'explorer',
        name: identity.name,
        imgUrl: identity.avatarUrl,
        email: identity.email,
        role: 'Trip Leader',
        emoji: '👤',
        weight: (identity.weight != null) ? identity.weight : 75,
        isActive: true,
        sortOrder: 0
      });
    }
    return members;
  }

  // Re-sync the persisted "You" crew member with the live user profile so
  // profile edits (name, avatar, weight, email) are reflected in the crew
  // leader instead of it lingering as a stale, separate identity. The crew
  // record keeps its trip-specific fields (role, emoji, isActive, notes,
  // sortOrder); only the shared identity fields are overwritten.
  function _syncSelfMember(members) {
    var self = null;
    for (var i = 0; i < members.length; i++) {
      if (members[i].memberId === USER_MEMBER_ID) { self = members[i]; break; }
    }
    if (!self) return members;
    var prof = _getSelfProfile();
    if (prof.name) self.name = prof.name;
    if (prof.email) self.email = prof.email;
    self.imgUrl = prof.avatarUrl || '';
    if (prof.weight != null) self.weight = prof.weight;
    // The leader's optional stature mirrors the profile too, so the "You" row
    // and the Profile panel are one record rather than two that drift.
    if (prof.height != null) self.height = prof.height;
    if (prof.age != null) self.age = prof.age;
    if (prof.sex) self.sex = prof.sex;
    return members;
  }

  function _loadFromLocal() {
    var explorers = _readLocalExplorers();
    var partners = _readLocalPartners();

    // One-time migration: clear stale hardcoded default data that was
    // saved to localStorage before the dummy-data fix. Old defaults
    // used memberIds exp-1..exp-4 and prt-1. Any member matching these
    // IDs is stale and should be removed so the panel starts fresh.
    var STALE_IDS = ['exp-1','exp-2','exp-3','exp-4','prt-1'];
    explorers = explorers.filter(function (m) { return STALE_IDS.indexOf(m.memberId) === -1; });
    partners = partners.filter(function (m) { return STALE_IDS.indexOf(m.memberId) === -1; });

    explorers = _ensureDefaultUser(explorers);
    explorers = _syncSelfMember(explorers);

    // Sort within each group, then keep explorers before partners (never interleave).
    explorers.sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
    partners.sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
    _allMembers = explorers.concat(partners);
    _initialLoadDone = true;

    // If any stale data was removed, write the clean state back to localStorage
    _saveLocal(explorers, partners);
  }

  /** Navigate to trip designer with the crew context. */
  function _planCrewTrip() {
    if (typeof window === 'undefined') return;
    var doPlan = function () {
      if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
        try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
      }
      if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
        try { window.globalRightInspector.close(); } catch (_) {}
      }
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.crew.toast.planningTrip', '🧭 Opening trip designer with your crew…'), 'info');
      }
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
        setTimeout(function () {
          var canvas = document.getElementById('shell-canvas');
          if (canvas && typeof window.globalMountTripDesignerView === 'function') {
            window.globalMountTripDesignerView(canvas, {});
          }
        }, 50);
      }
    };
    // Shared create-trip gate: confirm discard of an active trip first.
    if (typeof window.globalConfirmTripCreation === 'function') {
      window.globalConfirmTripCreation(doPlan);
    } else {
      doPlan();
    }
  }

  /**
   * Apply a server roster through the ONE normalization + cache path. Used by
   * the mount loader and by the session-revalidation domain below, so a crew
   * change made on another device lands with the same ordering, self-member
   * sync and local-cache write as a normal mount.
   */
  function _applyServerMembers(members) {
    if (!Array.isArray(members) || !members.length) return false;
    _allMembers = members;
    // Ensure the default user is always present
    var explorers = _ensureDefaultUser(_allMembers.filter(function (m) { return m.type === 'explorer'; }));
    explorers = _syncSelfMember(explorers);
    var partners = _allMembers.filter(function (m) { return m.type === 'partner'; });
    // Sort within each group, then keep explorers before partners.
    explorers.sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
    partners.sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
    _allMembers = explorers.concat(partners);
    // Persist server data to localStorage as cache
    _saveLocal(explorers, partners);
    _initialLoadDone = true;
    // The panel may not be mounted (boot/foreground revalidation): the badge
    // and the store still get the fresh roster, while _softRefresh no-ops.
    _softRefresh();
    _updateCrewBadge();
    return true;
  }

  /**
   * Session revalidation (appDataStore domain `crew`). Without this, the only
   * `getCrewMembers` caller was a CrewPanel mount, so a member added on the
   * phone or another computer stayed invisible until the panel was opened.
   */
  function syncFromServer() {
    if (!window.API || typeof window.API.rpc !== 'function') return Promise.resolve(false);
    return window.API.rpc('getCrewMembers').then(function (members) {
      return _applyServerMembers(members);
    }).catch(function () { return false; });
  }

  function _loadMembers(callback) {
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('getCrewMembers').then(function (members) {
        if (_applyServerMembers(members)) {
          if (callback) callback();
        } else {
          // An empty server answer keeps the local roster (it may hold a
          // member created before the account copy existed).
          _loadFromLocal();
          if (callback) callback();
        }
      }).catch(function () {
        _loadFromLocal();
        if (callback) callback();
      });
    } else {
      _loadFromLocal();
      if (callback) callback();
    }
  }

  // ── The write reports (audit D19, PR-SEP-12) ────────────────────────
  //
  // Every writer below used to answer `true` from BOTH branches, so a write
  // the server refused was announced as saved and then replaced by the
  // server's answer on the next load — the loss was invisible by
  // construction. The contract now is: the callback receives the OUTCOME
  // (`{ ok: true }` or `{ ok: false, reason }`), never a constant, and the
  // local cache is a READ CACHE — it keeps the write-through so an offline
  // edit survives a reload, but it is no longer the success oracle.
  //
  // `reason` is one of:
  //   'offline'        — no connection; queued in the offline outbox
  //   'server-rejected'— the server answered, and the answer was not a success
  //   'unavailable'    — no API bridge at all (nothing was even attempted)
  // and is what picks the message the user reads.

  function _writeOutcome(ok, reason) {
    return { ok: !!ok, reason: reason || null };
  }

  function _queueCrewWrite(kind, payload, idempotencyKey) {
    // The crew family is queueable because each write is an UPSERT BY ID
    // (`saveCrewMember` / `deleteCrewMember` keyed on memberId), so replaying
    // a queued item can never duplicate. A rejected delete is the case that
    // needs it most: the row is gone locally but still on the server.
    try {
      if (typeof window === 'undefined' || !window.OfflineOutbox) return false;
      if (typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) return false;
      window.OfflineOutbox.enqueue(kind, payload, { idempotencyKey: idempotencyKey });
      return true;
    } catch (_) { return false; }
  }

  function _persistMember(member, callback) {
    _saveToLocal(member);  // write-through cache — an offline edit must survive a reload
    var done = function (outcome) { if (callback) callback(outcome); };
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('saveCrewMember', member).then(function () {
        done(_writeOutcome(true));
      }).catch(function () {
        var queued = _queueCrewWrite('crew.save', [member], 'crew.save::' + member.memberId);
        done(_writeOutcome(false, queued ? 'offline' : 'server-rejected'));
      });
    } else {
      var queued2 = _queueCrewWrite('crew.save', [member], 'crew.save::' + member.memberId);
      done(_writeOutcome(false, queued2 ? 'offline' : 'unavailable'));
    }
  }

  function _deleteServerMember(memberId, callback) {
    var done = function (outcome) { if (callback) callback(outcome); };
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('deleteCrewMember', memberId).then(function () {
        done(_writeOutcome(true));
      }).catch(function () {
        var queued = _queueCrewWrite('crew.delete', [memberId], 'crew.delete::' + memberId);
        done(_writeOutcome(false, queued ? 'offline' : 'server-rejected'));
      });
    } else {
      var queued2 = _queueCrewWrite('crew.delete', [memberId], 'crew.delete::' + memberId);
      done(_writeOutcome(false, queued2 ? 'offline' : 'unavailable'));
    }
  }

  function _persistOrder(callback) {
    var ids = _allMembers.map(function (m) { return m.memberId; });
    var done = function (outcome) { if (callback) callback(outcome); };
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('reorderCrewMembers', ids).then(function () {
        done(_writeOutcome(true));
      }).catch(function () {
        var queued = _queueCrewWrite('crew.reorder', [ids], 'crew.reorder::' + ids.join('|'));
        done(_writeOutcome(false, queued ? 'offline' : 'server-rejected'));
      });
    } else {
      var queued2 = _queueCrewWrite('crew.reorder', [ids], 'crew.reorder::' + ids.join('|'));
      done(_writeOutcome(false, queued2 ? 'offline' : 'unavailable'));
    }
  }

  function _saveToLocal(member) {
    var explorers = _readLocalExplorers();
    var partners = _readLocalPartners();
    var id = member && member.memberId;
    // Drop any previous copy from BOTH lists first: the editor can switch a
    // member between human and pet, and an upsert into only the new list would
    // leave the old row behind (the same person rendered twice). Filtering by
    // id is also what makes this safe when the panel was never mounted — it
    // edits the persisted lists rather than rebuilding them from `_allMembers`,
    // which is empty or partial in that case.
    var keep = function (m) { return !m || m.memberId !== id; };
    explorers = explorers.filter(keep);
    partners = partners.filter(keep);
    if (member.type === 'partner') partners.push(member);
    else explorers.push(member);
    _saveLocal(explorers, partners);
  }

  // A member is a PET when it says so, or when its id carries the pet prefix.
  //
  // This used to be `m.type === 'partner'` / `m.type === 'explorer'` in two
  // filters, and anything whose `type` was absent matched NEITHER — so it fell
  // out of both lists and the next `_saveLocal(_explorers(), _partners())`
  // deleted it from storage. That is exactly the report "I had my main member,
  // then I added a new pet and only the pet is left": the seeded self member
  // (`crew_explorers_list`) can arrive without a `type`, and adding a pet
  // rewrote the explorers list from a filter that no longer matched it. An
  // untyped member is a PERSON, and a `prt-` id is a pet, so every member lands
  // in exactly one list and a save can never drop one.
  function _isPetMember(m) {
    if (!m) return false;
    var t = String(m.type || '').toLowerCase();
    if (t === 'partner') return true;
    if (t === 'explorer') return false;
    return /^prt-/.test(String(m.memberId || m.id || ''));
  }

  function _explorers() { return _allMembers.filter(function (m) { return !_isPetMember(m); }); }
  function _partners() { return _allMembers.filter(_isPetMember); }
  function _activeCount() { return _allMembers.filter(function (m) { return m.isActive !== false; }).length; }

  function _injectCss() {
    // CSS is now loaded via src/panels/CrewPanel.css (inlined in index-shell.html)
    // The CSS file includes all cv2-* classes, @keyframes, and media queries
  }

  // ═══ Build HTML ═════════════════════════════════════════════════════════

  function _isSelf(member) { return member && member.memberId === USER_MEMBER_ID; }

  /**
   * ONE person, ONE card.
   *
   * ModalsController seeds the account as an ordinary explorer while this
   * panel inserts the same person as the '__self__' Trip Leader placeholder,
   * so a brand-new account rendered the user TWICE (user report 2026-11): the
   * leader card with the crown and "(You)", and a second bare "Explorer"
   * card with the same name. The placeholder is the canonical self card, so
   * when it exists any other explorer carrying the same normalized name is
   * the seed and is dropped here — the same rule appDataStore._dedupeCrewSelf
   * already applies to counts, now applied to the panel that renders them.
   */
  function _dedupeSelfMembers(explorers) {
    var list = Array.isArray(explorers) ? explorers : [];
    var self = null;
    for (var i = 0; i < list.length; i++) {
      if (_isSelf(list[i])) { self = list[i]; break; }
    }
    if (!self) return list;
    var selfName = String(self.name || '').trim().toLowerCase();
    if (!selfName) return list;
    var out = [];
    for (var j = 0; j < list.length; j++) {
      var m = list[j];
      if (m !== self && !_isSelf(m) &&
          String(m.name || '').trim().toLowerCase() === selfName) continue;
      out.push(m);
    }
    return out;
  }

  function _buildCardHtml(member, explorerIdx) {
    var isPet = member.type === 'partner';
    // BUGFIX: use explorer sub-array index so leader badge survives reordering
    var isLeader = !isPet && explorerIdx === 0;
    var isSelf = _isSelf(member);
    var isActive = member.isActive !== false;
    var avatarUrl = member.imgUrl || '';
    var avatarStyle = avatarUrl
      // Single quotes in CSS url(): using double quotes would break the
      // outer HTML style="..." attribute (the reported blank-avatar bug).
      ? 'background-image:url(\'' + _assetUrl(_escAttr(avatarUrl)) + '\');background-size:cover;background-position:center'
      : 'background:linear-gradient(135deg,' + (isPet ? 'var(--accent-purple,#a78bfa),var(--cv2-pet, #7c3aed)' : 'var(--accent,#06b6d4),var(--accent-blue,#3b82f6)') + ')';
    var initials = avatarUrl ? '' : _initials(member.name);
    var idx = _allMembers.indexOf(member);

    return '<div class="cv2-card' + (isPet ? ' is-pet' : '') + (isLeader ? ' is-leader' : '') + (isActive ? '' : ' is-inactive') + (isSelf ? ' is-self' : '') + ' cv2-card-delay-' + (idx % 12) + '" data-idx="' + idx + '" data-member-id="' + _escAttr(member.memberId) + '">' +
      (isLeader ? '<div class="cv2-crown" aria-hidden="true">👑</div>' : '') +
      (isSelf ? '<div class="cv2-self-label" aria-hidden="true">' + _t('panel.crew.you', 'You').toUpperCase() + '</div>' : '') +
      '<div class="cv2-pos-badge" title="Position #' + (idx + 1) + ' in _allMembers (sortOrder: ' + (member.sortOrder != null ? member.sortOrder : '?') + ')">#' + (idx + 1) + '</div>' +
      '<div class="cv2-active-ring' + (isActive ? ' on' : '') + '" title="' + (isActive ? _t('panel.crew.active', 'Active') : _t('panel.crew.inactive', 'Away')) + '" role="switch" aria-checked="' + isActive + '" data-action="toggle" data-member-id="' + _escAttr(member.memberId) + '" tabindex="0"></div>' +
      '<div class="cv2-avatar cv2-avatar-' + (isPet ? 'pet' : 'human') + '-grad" style="' + avatarStyle + '" data-action="view-details" data-idx="' + idx + '">' +
        (avatarUrl ? '' : '<span>' + _esc(initials) + '</span>') +
        '<div class="cv2-emoji-badge" aria-hidden="true">' + _esc(member.emoji || (isPet ? '🐕' : '👤')) + '</div>' +
      '</div>' +
      '<div class="cv2-name">' + _esc(member.name) + '</div>' +
      '<div class="cv2-role">' + _esc(isLeader ? _t('panel.crew.tripLeader', 'Trip Leader') : (member.role || (isPet ? _t('panel.crew.partner', 'Trail Partner') : _t('panel.crew.explorer', 'Explorer')))) + '</div>' +
      (isPet && member.petSize ? '<div class="cv2-pet-size">' + _esc(_petSizeLabel(member.petSize)) + '</div>' : '') +
      '<div class="cv2-weight">' + (member.weight || 75).toFixed(1) + ' kg</div>' +
      // Reorder arrows: show left arrow only if member can move left within their group,
      // show right arrow only if member can move right within their group.
      // Explorers stay within explorer section, partners within partner section.
      (function () {
        var canLeft = false, canRight = false;
        var expCount = _explorers().length;
        var lastExpIdx = expCount - 1;
        var firstPtnIdx = expCount;
        if (isPet) {
          // Partner can move left within partner section (not into explorers)
          canLeft = idx > firstPtnIdx;
          canRight = idx < _allMembers.length - 1;
        } else {
          // Explorer can move left if not first/self, right if not last explorer or self
          canLeft = idx > 0 && !isSelf;
          canRight = idx < lastExpIdx && !isSelf;
        }
        return (canLeft ? '<div class="cv2-reorder-left"><button class="cv2-arrow" data-action="left" data-idx="' + idx + '" title="' + _t('panel.crew.moveLeft', 'Move left') + '">←</button></div>' : '')
          + (canRight ? '<div class="cv2-reorder"><button class="cv2-arrow" data-action="right" data-idx="' + idx + '" title="' + _t('panel.crew.moveRight', 'Move right') + '">→</button></div>' : '');
      })() +
      (isSelf ? '' : '<button class="cv2-delete-btn" data-action="delete" data-idx="' + idx + '" title="' + _t('panel.crew.delete', 'Remove') + '">' + ((window.UL_ICONS || {}).svgTrash || '') + '</button>') +
      '</div>';
  }

  function _buildAddCard() {
    return '<div class="cv2-add-card" data-action="add-menu" role="button" tabindex="0" aria-label="' + _t('panel.crew.addMember', 'Add Member') + '" title="' + _t('panel.crew.addMember', 'Add Member') + '">' +
      '<div class="cv2-add-card-title">' + _t('panel.crew.addMember', 'Add Member') + '</div>' +
      '<div class="cv2-add-card-btns">' +
        '<button class="cv2-add-btn" data-action="add-human" type="button">' +
          '<span class="cv2-add-btn-ico" aria-hidden="true">🧍</span>' +
          '<span class="cv2-add-btn-lbl">' + _t('panel.crew.human', 'Human') + '</span>' +
        '</button>' +
        '<button class="cv2-add-btn cv2-add-btn--pet" data-action="add-pet" type="button">' +
          '<span class="cv2-add-btn-ico" aria-hidden="true">🐾</span>' +
          '<span class="cv2-add-btn-lbl">' + _t('panel.crew.pet', 'Pet') + '</span>' +
        '</button>' +
      '</div>' +
      '</div>';
  }

  function _buildCondensedMembersStrip() {
    var explorers = _explorers();
    var partners = _partners();
    var total = explorers.length + partners.length;
    if (!total) return '';
    var html = '<div class="cv2-condensed-strip" id="crew-condensed-strip">';
    var maxShow = 6;
    var shown = 0;
    // Show explorers first, then partners — matching the full grid view order
    function _renderCSCard(m, idx) {
      var isPet = m.type === 'partner';
      var isSelf = _isSelf(m);
      var isActive = m.isActive !== false;
      var isLeader = !isPet && idx === 0;
      var avatarUrl = m.imgUrl || '';
      var bg = avatarUrl
        // Single quotes in CSS url(): double quotes would break the outer
        // HTML style="..." attribute (the reported blank-avatar bug).
        ? 'background-image:url(\'' + _assetUrl(_escAttr(avatarUrl)) + '\');background-size:cover;background-position:center'
        : 'background:linear-gradient(135deg,' + (isPet ? 'var(--accent-purple,#a78bfa),var(--cv2-pet, #7c3aed)' : 'var(--accent,#06b6d4),var(--accent-blue,#3b82f6)') + ')';
      var initials = avatarUrl ? '' : _initials(m.name);
      var roleDisplay = isLeader ? _t('panel.crew.tripLeader', 'Trip Leader') : (m.role || (isPet ? _t('panel.crew.partner', 'Trail Partner') : _t('panel.crew.explorer', 'Explorer')));
      // Condensed cards should only open the full panel, not trigger edit/details
      html += '<div class="cv2-cs-card' + (isActive ? '' : ' cv2-cs-card--inactive') + (isPet ? ' cv2-cs-card--pet' : '') + '" data-idx="' + idx + '" data-member-id="' + _escAttr(m.memberId) + '" data-action="open-full" title="' + _escAttr(m.name) + ' · ' + roleDisplay + '">' +
        '<div class="cv2-cs-avatar-wrap">' +
          '<div class="cv2-cs-avatar" style="' + bg + '">' +
            (avatarUrl ? '' : '<span class="cv2-cs-initials">' + _esc(initials) + '</span>') +
          '</div>' +
          '<div class="cv2-cs-dot' + (isActive ? ' on' : '') + '"></div>' +
          (isLeader ? '<div class="cv2-cs-crown" aria-hidden="true">👑</div>' : '') +
        '</div>' +
        '<div class="cv2-cs-info">' +
          '<div class="cv2-cs-name">' + (isSelf ? _esc(m.name) + ' <span class="cv2-cs-you">(' + _esc(_t('panel.crew.you', 'You')) + ')</span>' : _esc(m.name)) + '</div>' +
          '<div class="cv2-cs-role-trunc">' + _esc(roleDisplay) + '</div>' +
        '</div>' +
        '<div class="cv2-cs-status">' +
          '<span class="cv2-cs-status-pill ' + (isActive ? 'active' : 'away') + '">' + (isActive ? '●' : '○') + '</span>' +
        '</div>' +
        '</div>';
    }
    // Iterate explorers first, then partners (matches full grid order)
    for (var ei = 0; ei < explorers.length && shown < maxShow; ei++) { _renderCSCard(explorers[ei], ei); shown++; }
    for (var pj = 0; pj < partners.length && shown < maxShow; pj++) { _renderCSCard(partners[pj], -1); shown++; }
    // "More" card only if we couldn't show everyone
    var remaining = total - shown;
    if (remaining > 0) {
      html += '<div class="cv2-cs-card cv2-cs-card--more" data-action="open-full" title="' + _t('panel.crew.moreMembers', '{n} more crew members').replace('{n}', remaining) + '">' +
        '<div class="cv2-cs-more-icon">+' + remaining + '</div>' +
        '<div class="cv2-cs-info"><div class="cv2-cs-role-trunc">' + _t('panel.crew.more', 'More') + '</div></div>' +
        '</div>';
    }
    html += '</div>';
    return html;
  }

  function _buildGridView() {
    var explorers = _explorers();
    var partners = _partners();
    var html = '';

    // Single combined row — all members + one add card at the end
    html += '<div class="crew-v2-grid crew-v2-grid-all">';
    for (var i = 0; i < explorers.length; i++) {
      html += _buildCardHtml(explorers[i], i);
    }
    for (var j = 0; j < partners.length; j++) {
      html += _buildCardHtml(partners[j], -1);
    }
    html += _buildAddCard();
    html += '</div>';

    return html;
  }



  function _buildHtml(props) {
    _injectCss();
    // Safety sort: ensure _allMembers is always in correct sortOrder
    // before rendering either condensed or full view. This prevents
    // stale or drift-caused ordering mismatches between the two views.
    // Sort within each group first, then keep explorers before partners.
    // Sorting globally by sortOrder can interleave explorers with partners
    // if their sortOrders overlap (e.g., a pet added before an explorer).
    var _ex = _dedupeSelfMembers(_explorers().sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); }));
    var _pt = _partners().sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
    _allMembers = _ex.concat(_pt);
    var activeCount = _activeCount();
    var totalWeight = 0;
    for (var i = 0; i < _allMembers.length; i++) {
      if (_allMembers[i].isActive !== false) totalWeight += (_allMembers[i].weight || 75);
    }
    var leader = _explorers()[0];

    var html = '<div class="crew-v2-root">';

    // ═══ CONDENSED VIEW ══════════════════════════════════════════════
    html += '<div class="sheet-condensed">'
      + '<div class="panel-data-status cv2-data-status" role="status" aria-live="polite">' + _esc(_t('panel.crew.offlineReady', 'Crew available offline from this device')) + '</div>';

    // Hero card — CONDENSED DIGEST. The full hero keeps the glyph, subtitle,
    // divider and one pill per fact; the narrow rail sheet only has room for
    // the three numbers that answer "who is coming, how much does it weigh":
    // active / explorers / pets + total weight as one quiet stat line, with
    // Plan Trip beside the title. The leader is already the crowned first card
    // in the strip directly below, so repeating the name here was redundant.
    // This keeps every fact readable without five competing capsules or a
    // horizontally scrolling stats row (user: "the condensed version is a
    // bit busy (the hero banner)").
    html += '<div class="cv2-hero cv2-hero--condensed panel-hero-tinted panel-hero-tint--navy">' +
      '<div class="cv2-hero-top">' +
      '<div class="cv2-hero-heading">' +
      '<div class="cv2-hero-glyph" aria-hidden="true"><img src="assets/svg/adventure crew/adventure crew - robot and pet.svg" alt="" /></div>' +
      '<div class="cv2-hero-title">' + _t('panel.crew.title', 'Adventure Crew') + '</div>' +
      '</div>' +
      '<button type="button" class="cv2-plan-btn" id="crew-condensed-plan-trip">🧭 ' + _t('panel.crew.planTrip', 'Plan Trip') + '</button>' +
      '</div>' +
      '<div class="cv2-hero-stats">' +
      // Keep the first pill + the --weight hook: both are updated in place by
      // _syncHeroCounts after a membership change.
      '<span class="cv2-hero-pill"><strong>' + activeCount + '</strong> ' + _t('panel.crew.active', 'active').toLowerCase() + '</span>' +
      '<span class="cv2-hero-pill"><strong>' + _explorers().length + '</strong> ' + _t('panel.crew.explorers', 'Explorers').toLowerCase() + '</span>' +
      '<span class="cv2-hero-pill"><strong>' + _partners().length + '</strong> ' + _t('panel.crew.pets', 'Pets').toLowerCase() + '</span>' +
      '<span class="cv2-hero-pill cv2-hero-pill--meta cv2-hero-pill--weight">' + _t('panel.crew.totalWeight', 'Total weight') + ' <strong>' + totalWeight.toFixed(1) + ' kg</strong></span>' +
      '</div>' +
      '</div>'

    // Members strip
    html += _buildCondensedMembersStrip();

    html += '<button type="button" class="panel-open-full-btn" id="crew-panel-open-full">' +
      '<span aria-hidden="true">⛶</span> ' + _t('panel.crew.openFull', 'Open Crew Manager') + '</button>';

    html += '</div>';

    // ═══ FULL VIEW ═════════════════════════════════════════════════
    html += '<div class="sheet-full-only cv2-full-view-pad">';

    // Hero card
    html += '<div class="cv2-hero cv2-hero--full panel-hero-tinted panel-hero-tint--navy">' +
      '<div class="cv2-hero-glyph" aria-hidden="true"><img src="assets/svg/adventure crew/adventure crew - robot and pet.svg" alt="" /></div>' +
      '<div class="cv2-hero-body">' +
      '<div class="cv2-hero-title">' + _t('panel.crew.title', 'Adventure Crew') + '</div>' +
      '<div class="cv2-hero-subtitle">' + _t('panel.crew.subtitle', 'Your trusted team for every adventure') + '</div>' +
      '<div class="cv2-hero-divider" role="separator"></div>' +
      '<div class="cv2-hero-stats">' +
      '<span class="cv2-hero-pill"><strong>' + activeCount + '</strong> ' + _t('panel.crew.active', 'active').toLowerCase() + '</span>' +
      '<span class="cv2-hero-pill"><strong>' + _explorers().length + '</strong> ' + _t('panel.crew.explorers', 'Explorers').toLowerCase() + '</span>' +
      // Count term = the Pet type-toggle label (user terminology consistency
      // request: pill previously said "Trail Partners", add button said "Pet").
      '<span class="cv2-hero-pill"><strong>' + _partners().length + '</strong> ' + _t('panel.crew.pets', 'Pets').toLowerCase() + '</span>' +
      '<span class="cv2-hero-pill cv2-hero-pill--meta cv2-hero-pill--weight">' + _t('panel.crew.totalWeight', 'Total weight') + ' <strong>' + totalWeight.toFixed(1) + ' kg</strong></span>' +
      '<span class="cv2-hero-pill cv2-hero-pill--meta">' + _t('panel.crew.leader', 'Leader') + ' ' + (leader ? '<strong>👑 ' + _esc(leader.name) + '</strong>' : '<strong>—</strong>') + '</span>' +
      '</div>' +
      '<button type="button" class="cv2-plan-btn" id="crew-full-plan-trip">🧭 ' + _t('panel.crew.planTrip', 'Plan Trip') + '</button>' +
      '</div>' +
      '<div class="cv2-hero-ring" aria-label="' + activeCount + ' ' + _t('panel.crew.active', 'active') + ' ' + _t('panel.crew.members', 'members') + '">' +
      '<svg viewBox="0 0 56 56">' +
      '<circle cx="28" cy="28" r="24" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4"/>' +
      '<circle cx="28" cy="28" r="24" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="4" stroke-linecap="round" stroke-dasharray="150.72" stroke-dashoffset="' + (150.72 - (activeCount / Math.max(_allMembers.length, 1)) * 150.72) + '" style="transition:stroke-dashoffset 1s ease-out"/>' +
      '</svg>' +
      '<div class="cv2-hero-ring-val">' + activeCount + '/' + _allMembers.length + '</div>' +
      '</div>' +
      '</div>';

    html += _buildGridView();

    html += '</div>';
    html += '</div>';

    return html;
  }

  // ═══ Edit form ═════════════════════════════════════════════════════════

  function _buildEditForm(member) {
    var isNew = !member || !member.memberId;
    var m = member || { type: 'explorer', memberId: '', name: '', role: '', emoji: '👤', imgUrl: '', weight: 75, petSize: 'medium', notes: '', isActive: true };
    var isPet = m.type === 'partner';
    var avatarUrl = m.imgUrl || '';
    // Use single quotes inside CSS url('...') because this string is inlined
    // into an HTML style="..." attribute — a double-quoted URL would close
    // the attribute early and render a blank avatar (the reported bug).
    var avatarStyle = avatarUrl
      ? 'background-image:url(\'' + _assetUrl(_escAttr(avatarUrl)) + '\');background-size:cover;background-position:center;'
      : 'background:linear-gradient(135deg,' + (isPet ? 'var(--accent-purple,#a78bfa),var(--cv2-pet, #7c3aed)' : 'var(--accent,#06b6d4),var(--accent-blue,#3b82f6)') + ');';
    var initials = avatarUrl ? '' : _initials(m.name || '?');

    var html = '<div class="cv2-form-root"><div class="cv2-form-scroll">' +

      // Type toggle — segmented Human/Pet control (role=radio + aria-checked
      // announce the selected type; the class drives the visual state).
      '<div class="cv2-form-type-grid" role="radiogroup" aria-label="' + _t('panel.crew.memberType', 'Member type') + '">' +
        '<button id="edit-type-explorer" data-edit-type="explorer" role="radio" aria-checked="' + !isPet + '" class="cv2-form-type-btn ' + (isPet ? 'cv2-form-type-btn--inactive' : 'cv2-form-type-btn--active') + '">🧍 ' + _t('panel.crew.human', 'Human') + '</button>' +
        '<button id="edit-type-partner" data-edit-type="partner" role="radio" aria-checked="' + isPet + '" class="cv2-form-type-btn ' + (isPet ? 'cv2-form-type-btn--pet-active' : 'cv2-form-type-btn--inactive') + '">🐾 ' + _t('panel.crew.pet', 'Pet') + '</button>' +
      '</div>' +

      // Identity: one face, one name. The avatar IS the photo button and the
      // emoji is a badge on its corner — the same pairing the read-only detail
      // view shows — instead of two stacked, centred blocks that each carried
      // a tiny pencil hovering over the thing it edited. Both triggers are
      // real buttons, so the keyboard reaches them.
      '<div class="cv2-edit-identity">' +
        '<div class="cv2-avatar-edit-wrap">' +
          '<button type="button" id="edit-avatar-preview" class="cv2-edit-avatar-preview cv2-edit-avatar-preview--' + (isPet ? 'pet' : 'human') + '" aria-label="' + _t('panel.crew.changeImage', 'Change image') + '" aria-haspopup="dialog" aria-expanded="false" style="' + avatarStyle + '">' +
            (avatarUrl ? '' : '<span>' + _esc(initials) + '</span>') +
          '</button>' +
          '<button type="button" class="cv2-edit-emoji-badge" id="cv2-emoji-pencil-btn" aria-label="' + _t('panel.crew.changeEmoji', 'Change emoji') + '" aria-haspopup="dialog" aria-expanded="false">' +
            '<span id="edit-emoji-display" class="cv2-emoji-display">' + (m.emoji || '😀') + '</span>' +
          '</button>' +
          // Image URL popover, anchored on the avatar it edits.
          '<div class="cv2-avatar-popover" id="cv2-avatar-popover">' +
            '<div class="cv2-popover-arrow"></div>' +
            '<div class="cv2-popover-label">' + _t('panel.crew.imageUrl', 'Image URL') + '</div>' +
            '<div class="cv2-form-input-wrap">' +
              '<input type="text" id="edit-img-url" value="' + _escAttr(m.imgUrl || '') + '" placeholder="https://..." class="cv2-popover-input" spellcheck="false" autocomplete="off">' +
              '<button id="edit-random-img" class="cv2-popover-rand-btn" type="button" title="' + _t('panel.crew.random', 'Random') + '">🎲</button>' +
            '</div>' +
            '<div class="cv2-popover-hint">' + _t('panel.crew.imageHint', 'Paste an image URL or click 🎲 for a random photo') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="cv2-form-field cv2-edit-identity-name"><label class="cv2-form-label" for="edit-name">' + _t('panel.crew.name', 'Name') + '</label>' +
          '<input type="text" id="edit-name" value="' + _escAttr(m.name) + '" placeholder="' + _escAttr(_t('panel.crew.namePlaceholder', 'e.g., Jordan Smith')) + '" class="cv2-form-input" autocomplete="name"></div>' +
        // The picker hangs off the ROW, not the 44px badge, so its grid can
        // never be clipped by the panel edge.
        '<div class="cv2-emoji-popover" id="cv2-emoji-popover">' +
          '<div class="cv2-popover-arrow"></div>' +
          '<div class="cv2-popover-label">' + _t('panel.crew.changeEmoji', 'Choose Emoji') + '</div>' +
          '<div class="cv2-emoji-picker" id="edit-emoji-picker">' +
            EMOJI_OPTIONS.map(function (e) { return '<button class="cv2-emoji-opt' + (m.emoji === e ? ' cv2-emoji-sel' : '') + '" data-emoji="' + e + '" type="button">' + e + '</button>'; }).join('') +
          '</div>' +
        '</div>' +
      '</div>' +

      // Active/Away is a property of the member, not a footnote to the notes,
      // so it sits with the identity instead of at the very bottom.
      '<div class="cv2-form-toggle-row">' +
        '<div class="cv2-form-toggle-label">' + (m.isActive !== false ? '🟢 ' : '⚪ ') + (m.isActive !== false ? _t('panel.crew.active', 'Active') : _t('panel.crew.inactive', 'Away')) + '</div>' +
        '<button type="button" id="edit-active-toggle" role="switch" aria-checked="' + (m.isActive !== false) + '" class="cv2-form-toggle-btn' + (m.isActive !== false ? ' on' : '') + '" aria-label="' + _t('panel.crew.toggleActive', 'Toggle active status') + '">' +
          '<span class="cv2-form-toggle-knob"></span>' +
        '</button>' +
      '</div>' +

      // Role — pill + popover with presets
      '<div class="cv2-form-field">' +
        '<div class="cv2-form-label">' + _t('panel.crew.role', 'Role') + '</div>' +
        '<div class="cv2-role-edit-wrap">' +
          '<button id="cv2-role-pill" class="cv2-role-pill" type="button">' +
            '<span id="edit-role-display">' + (function () {
              var _roleName = m.role || (isPet ? _t('panel.crew.partner', 'Trail Partner') : _t('panel.crew.explorer', 'Explorer'));
              var _presets = isPet ? ROLE_PRESETS.partner : ROLE_PRESETS.explorer;
              var _found = (_presets || []).find(function (r) { return r.name === _roleName; });
              return _found ? '<span class="cv2-role-chip-icon">' + _found.icon + '</span> ' + _esc(_roleName) : _esc(_roleName);
            })() + '</span>' +
            '<span class="cv2-role-chevron">▾</span>' +
          '</button>' +
          // Popover with role presets
          '<div class="cv2-role-popover" id="cv2-role-popover">' +
            '<div class="cv2-popover-arrow"></div>' +
            '<div class="cv2-popover-label">' + _t('panel.crew.chooseRole', 'Choose a role') + '</div>' +
            '<div class="cv2-role-presets" id="edit-role-presets">' +
              (isPet ? ROLE_PRESETS.partner : ROLE_PRESETS.explorer).map(function (r) { return '<button class="cv2-role-chip' + (m.role === r.name ? ' cv2-role-chip--sel' : '') + '" data-role="' + _escAttr(r.name) + '" type="button"><span class="cv2-role-chip-icon">' + r.icon + '</span>' + _esc(r.name) + '</button>'; }).join('') +
            '</div>' +
            '<div class="cv2-role-custom-wrap">' +
              '<span class="cv2-role-custom-label">' + _t('panel.crew.customRole', 'Or type a custom role') + '</span>' +
              '<input type="text" id="edit-role" value="' + _escAttr(m.role || '') + '" placeholder="' + _escAttr(_t(isPet ? 'panel.crew.rolePlaceholderPet' : 'panel.crew.rolePlaceholderHuman', isPet ? 'e.g., Trail Dog' : 'e.g., Medic · Navigator')) + '" class="cv2-role-input" spellcheck="false">' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // Weight — hidden for pets (size slider covers body weight), shown for humans.
      // Uses the canonical fine-tune picker (twt-steppers), same as the profile
      // panel (user request); falls back to the legacy slider if not loaded.
      '<div id="edit-weight-section"' + (isPet ? ' class="cv2-hidden"' : '') + '>' + _buildWeightControl(m.weight || 75) +
      '</div>' +

      // Pet Size — shown directly for pets, hidden for humans
      '<div id="edit-pet-section" class="cv2-edit-pet-section' + (isPet ? '' : ' cv2-hidden') + '">' +
        '<div class="cv2-form-field">' + _buildWeightControlPet(m.weight || 25) + '</div>' +
      '</div>' +

      // OPTIONAL refinement for the hydration planner's resting rate: a life
      // stage for an animal, height + age + sex for a person. Collapsed by
      // default — a plain <details>, so the disclosure is keyboard- and
      // screen-reader-native — and every field is answerable with "nothing",
      // which leaves that member's estimate exactly as it is today.
      '<details class="cv2-form-optional" id="edit-optional-section">' +
        '<summary>' + _t('panel.crew.betterTitle', 'Better estimates (optional)') + '</summary>' +
        '<div class="cv2-form-optional-body">' +
          '<p class="cv2-form-hint">' + (isPet
            ? _t('panel.crew.petBetterHint', 'A life stage changes how much food and water the planner packs for this animal. No answer keeps the standard estimate.')
            : _t('panel.crew.personBetterHint', 'Height, age and sex let the planner use this person\u2019s own resting rate instead of an average. No answer keeps the standard estimate.')) + '</p>' +
          (isPet
            ? '<div class="cv2-form-field"><label class="cv2-form-label" for="edit-life-stage">' + _t('panel.crew.lifeStage', 'Life stage') + '</label>' +
              '<select id="edit-life-stage" class="cv2-form-select">' +
                '<option value=""' + (m.lifeStage ? '' : ' selected') + '>' + _esc(_t('panel.crew.lifeStageUnset', 'Not stated')) + '</option>' +
                '<option value="puppy"' + (m.lifeStage === 'puppy' ? ' selected' : '') + '>' + _esc(_t('panel.crew.lifeStagePuppy', 'Puppy')) + '</option>' +
                '<option value="adult"' + (m.lifeStage === 'adult' ? ' selected' : '') + '>' + _esc(_t('panel.crew.lifeStageAdult', 'Adult')) + '</option>' +
                '<option value="senior"' + (m.lifeStage === 'senior' ? ' selected' : '') + '>' + _esc(_t('panel.crew.lifeStageSenior', 'Senior')) + '</option>' +
              '</select></div>'
            : '<div class="cv2-form-field"><label class="cv2-form-label" for="edit-height">' + _t('panel.profile.height', 'Height') + '</label>' +
                '<div class="cv2-form-inline"><input type="number" id="edit-height" class="cv2-form-input" min="50" max="250" step="1" inputmode="numeric" value="' + _escAttr(m.height == null ? '' : m.height) + '" placeholder="' + _escAttr(_t('panel.profile.heightPlaceholder', 'e.g. 175')) + '">' +
                '<span class="cv2-form-unit">' + _t('panel.profile.cm', 'cm') + '</span></div></div>' +
              '<div class="cv2-form-field"><label class="cv2-form-label" for="edit-age">' + _t('panel.profile.age', 'Age') + '</label>' +
                '<div class="cv2-form-inline"><input type="number" id="edit-age" class="cv2-form-input" min="1" max="120" step="1" inputmode="numeric" value="' + _escAttr(m.age == null ? '' : m.age) + '" placeholder="' + _escAttr(_t('panel.profile.agePlaceholder', 'e.g. 35')) + '">' +
                '<span class="cv2-form-unit">' + _t('panel.profile.years', 'years') + '</span></div></div>' +
              '<div class="cv2-form-field"><label class="cv2-form-label" for="edit-sex">' + _t('panel.profile.sex', 'Sex') + '</label>' +
                '<select id="edit-sex" class="cv2-form-select">' +
                  '<option value=""' + (m.sex ? '' : ' selected') + '>' + _esc(_t('panel.profile.sexUnset', 'Not stated')) + '</option>' +
                  '<option value="female"' + (m.sex === 'female' ? ' selected' : '') + '>' + _esc(_t('panel.profile.sexFemale', 'Female')) + '</option>' +
                  '<option value="male"' + (m.sex === 'male' ? ' selected' : '') + '>' + _esc(_t('panel.profile.sexMale', 'Male')) + '</option>' +
                '</select></div>') +
        '</div>' +
      '</details>' +

      // Notes — the label belongs to the field; the old
      // #edit-notes-section/#edit-notes-body wrappers outlived the collapsible
      // sections they were built for and only added two divs to the DOM.
      '<div class="cv2-form-field"><label class="cv2-form-label" for="edit-notes">' + _t('panel.crew.notes', 'Notes') + '</label>' +
        '<textarea id="edit-notes" rows="2" placeholder="' + _t('panel.crew.notesPlaceholder', 'Dietary needs, gear sharing, favorites...') + '" class="cv2-form-textarea">' + _esc(m.notes || '') + '</textarea></div>' +

      '</div>' +

      // Actions sit OUTSIDE the scroller as the second child of the flex
      // column, so they are pinned by the layout itself (no position: sticky).
      '<div class="cv2-form-actions">' +
        '<button id="edit-cancel-btn" class="cv2-form-btn cv2-form-btn--secondary" type="button">' + _t('panel.common.cancel', 'Cancel') + '</button>' +
        '<button id="edit-save-btn" class="cv2-form-btn cv2-form-btn--primary" type="button">' + (isNew ? '＋ ' + _t('panel.crew.add', 'Add') : '✓ ' + _t('panel.common.save', 'Save')) + '</button>' +
      '</div>' +

      '</div>';
    return html;
  }

  function _openEditPanel(member, preferredType, onSaved) {
    if (typeof window === 'undefined' || !window.globalRightInspector || typeof window.globalRightInspector.openSubPanel !== 'function') {
      if (typeof window !== 'undefined' && window.globalShowToast) window.globalShowToast(_t('panel.crew.toast.editUnavailable', 'Edit panel unavailable.'), 'error');
      return;
    }
    _pendingEditorCallback = (typeof onSaved === 'function') ? onSaved : null;
    var returnToDetail = !!(member && member.memberId);
    var isNew = !member;
    if (isNew) {
      // Pre-fill new member data so adding is quicker: random image,
      // sequential name ("Member 1", "Member 2"...), random role + emoji.
      var isPet = preferredType === 'partner';
      var existingCount = _allMembers.length + 1;
      var images = isPet ? RANDOM_DOGS : RANDOM_IMAGES;
      var rolePresets = isPet ? ROLE_PRESETS.partner : ROLE_PRESETS.explorer;
      var memberNum = existingCount;
      // Pick sequential name / unique number
      var usedNames = {};
      for (var ni = 0; ni < _allMembers.length; ni++) {
        var nm = _allMembers[ni].name || '';
        var match = nm.match(/^(Member|Miembro) (\d+)$/);
        if (match) usedNames[parseInt(match[1], 10)] = true;
      }
      while (usedNames[memberNum]) memberNum++;
      member = {
        type: isPet ? 'partner' : 'explorer',
        memberId: null,
        name: _t('panel.crew.defaultName', 'Member {n}').replace('{n}', memberNum),
        role: rolePresets[Math.floor(Math.random() * rolePresets.length)].name,
        emoji: EMOJI_OPTIONS[Math.floor(Math.random() * EMOJI_OPTIONS.length)],
        imgUrl: _toAbsoluteAssetUrl(images[Math.floor(Math.random() * images.length)]),
        weight: isPet ? 25 : 75,
        petSize: 'medium',
        notes: '',
        isActive: true
      };
    }
    var html = _buildEditForm(member);

    window.globalRightInspector.openSubPanel('crew-edit', {
      title: isNew ? _t('panel.crew.addMember', 'Add Member') : _t('panel.crew.editMemberTitle', 'Edit {name}').replace('{name}', member.name || _t('panel.crew.member', 'Member')),
      icon: '✏️',
      props: { html: html, member: member }
    });

    setTimeout(function () {
      _wireEditForm(member, returnToDetail);
    }, 60);
  }

  function _showMemberDetails(member) {
    if (!member || typeof window === 'undefined' || !window.globalRightInspector || typeof window.globalRightInspector.openSubPanel !== 'function') {
      return;
    }
    var isPet = member.type === 'partner';
    var avatarUrl = member.imgUrl || '';
    var bg = avatarUrl
      // Single quotes (see above): a double-quoted url() inside the detail
      // avatar's HTML style attribute renders blank — the same reported bug.
      ? 'background-image:url(\'' + _assetUrl(_escAttr(avatarUrl)) + '\');background-size:cover;background-position:center;'
      : 'background:linear-gradient(135deg,' + (isPet ? 'var(--accent-purple,#a78bfa),var(--cv2-pet, #7c3aed)' : 'var(--accent,#06b6d4),var(--accent-blue,#3b82f6)') + ');';
    var initials = avatarUrl ? '' : _initials(member.name);
    var isActive = member.isActive !== false;
    var isSelf = _isSelf(member);
    var isLeader = !isPet && _explorers().length > 0 && _explorers()[0].memberId === member.memberId;

    // Compute some display stats from available data
    var crewRank = _allMembers.filter(function (m) { return (m.weight || 75) > (member.weight || 75); }).length + 1;

    // The OPTIONAL hydration-refinement inputs this member stated (user request:
    // the detail states them too, not only the edit form). Only what is STATED
    // renders — an unanswered question keeps the standard estimate and is not
    // nagged about here. The wording comes from the same dictionary keys the
    // shared service helper uses (`memberStatureLabel`), and the VALUE is
    // rebuilt here rather than imported because this panel is a classic script
    // with no ESM imports; only the join order is repeated.
    var statureBits = [];
    if (isPet) {
      if (member.lifeStage === 'puppy') statureBits.push(_t('panel.crew.lifeStagePuppy', 'Puppy'));
      else if (member.lifeStage === 'adult') statureBits.push(_t('panel.crew.lifeStageAdult', 'Adult'));
      else if (member.lifeStage === 'senior') statureBits.push(_t('panel.crew.lifeStageSenior', 'Senior'));
    } else {
      var statedHeight = parseFloat(member.height);
      if (isFinite(statedHeight) && statedHeight > 0) statureBits.push(Math.round(statedHeight) + ' ' + _t('panel.profile.cm', 'cm'));
      var statedAge = parseFloat(member.age);
      if (isFinite(statedAge) && statedAge > 0) statureBits.push(Math.round(statedAge) + ' ' + _t('panel.profile.years', 'years'));
      if (member.sex === 'female') statureBits.push(_t('panel.profile.sexFemale', 'Female'));
      else if (member.sex === 'male') statureBits.push(_t('panel.profile.sexMale', 'Male'));
    }

    var html = '<div class="cv2-detail-root">' +

      // ═══ Scrollable content ═════════════════════════════════════
      '<div class="cv2-detail-scroll">' +

      // Avatar section
      '<div class="cv2-detail-avatar-section">' +
        '<div class="cv2-detail-avatar" style="' + bg + '">' +
          (avatarUrl ? '' : '<span>' + _esc(initials) + '</span>') +
          '<div class="cv2-detail-emoji-badge">' + _esc(member.emoji || (isPet ? '🐕' : '👤')) + '</div>' +
        '</div>' +
        '<div class="cv2-detail-name">' + _esc(member.name) + '</div>' +
        '<div class="cv2-detail-role">' + _esc(isLeader ? _t('panel.crew.tripLeader', 'Trip Leader') : (member.role || (isPet ? _t('panel.crew.partner', 'Trail Partner') : _t('panel.crew.explorer', 'Explorer')))) + '</div>' +

        // Status badge
        '<div class="cv2-detail-status ' + (isActive ? 'active' : 'away') + '">' +
          '<span class="cv2-detail-status-dot"></span>' +
          (isActive ? _t('panel.crew.active', 'Active') : _t('panel.crew.inactive', 'Away')) +
        '</div>' +
      '</div>' +

      // ═══ Stats grid ═════════════════════════════════════════════
      '<div class="cv2-detail-stats-grid">' +

        '<div class="cv2-detail-stat">' +
          '<div class="cv2-detail-stat-val accent">' + (member.weight || 75).toFixed(1) + '</div>' +
          '<div class="cv2-detail-stat-lbl">' + _t('panel.crew.weight', 'Weight') + ' (kg)</div>' +
        '</div>' +

        '<div class="cv2-detail-stat">' +
          '<div class="cv2-detail-stat-val purple">#' + crewRank + '</div>' +
          '<div class="cv2-detail-stat-lbl">' + _t('panel.crew.rank', 'Crew Rank') + '</div>' +
        '</div>' +

        '<div class="cv2-detail-stat">' +
          '<div class="cv2-detail-stat-val substr">' + _esc(member.role || (isPet ? _t('panel.crew.partner', 'Trail Partner') : _t('panel.crew.explorer', 'Explorer'))) + '</div>' +
          '<div class="cv2-detail-stat-lbl">' + _t('panel.crew.role', 'Role') + '</div>' +
        '</div>' +
      '</div>' +


      // ═══ Pet size section (if partner) ══════════════════════════
      (isPet && member.petSize ? '<div class="cv2-detail-section">' +
        '<div class="cv2-detail-section-label">' + _t('panel.crew.size', 'Size') + '</div>' +
        '<div class="cv2-detail-section-value purple">' + _esc(_petSizeLabel(member.petSize)) + '</div>' +
      '</div>' : '') +

      // ═══ Estimate inputs, when the member stated any ═════════════
      // Label + stated values on one line; nothing renders for a member who
      // stated nothing, so the detail never reads as a form to fill in.
      (statureBits.length ? '<div class="cv2-detail-section">' +
        '<div class="cv2-detail-section-label">' + (isPet ? _t('panel.crew.lifeStage', 'Life stage') : _t('panel.crew.bodyStats', 'Body stats')) + '</div>' +
        '<div class="cv2-detail-section-value">' + _esc(statureBits.join(' · ')) + '</div>' +
      '</div>' : '') +

      // ═══ Notes section ══════════════════════════════════════════
      (member.notes ? '<div class="cv2-detail-notes">' +
        '<div class="cv2-detail-section-label">' + _t('panel.crew.notes', 'Notes') + '</div>' +
        '<div class="cv2-detail-notes-text">' + _esc(member.notes) + '</div>' +
      '</div>' : '') +

      // Leader badge for Trip Leader
      (isLeader ? '<div class="cv2-detail-leader-badge">👑 ' + _t('panel.crew.tripLeader', 'Trip Leader') + '</div>' : '') +

      '</div>' +

      // ═══ Active/Away toggle — one-tap from detail view ══════════
      '<div class="cv2-detail-toggle-row">' +
        '<div class="cv2-detail-toggle-label">' + (isActive ? '🟢 ' : '⚪ ') + (isActive ? _t('panel.crew.active', 'Active') : _t('panel.crew.inactive', 'Away')) + '</div>' +
        '<button type="button" class="cv2-detail-toggle-btn' + (isActive ? ' on' : '') + '" data-action="toggle-active" data-member-id="' + _escAttr(member.memberId) + '" aria-label="' + _t('panel.crew.toggleActive', 'Toggle active status') + '" aria-pressed="' + isActive + '">' +
          '<span class="cv2-detail-toggle-knob"></span>' +
        '</button>' +
      '</div>' +

      '</div>' +  // end scrollable

      // ═══ Sticky footer ══════════════════════════════════════════
      '<div class="cv2-detail-footer">' +
        '<button class="cv2-form-btn cv2-form-btn--primary cv2-plan-trip-btn" data-action="plan-trip" type="button">🧭 ' + _t('panel.crew.planTrip', 'Plan Trip') + '</button>' +
        '<button class="cv2-form-btn cv2-form-btn--primary" id="detail-edit-btn" type="button">✏️ ' + _t('panel.common.edit', 'Edit') + '</button>' +
        (!isSelf ? '<button class="cv2-form-btn cv2-form-btn--danger" id="detail-delete-btn" type="button">🗑️ ' + _t('panel.crew.delete', 'Delete') + '</button>' : '') +
      '</div>' +

      '</div>';  // end root

    window.globalRightInspector.openSubPanel('crew-detail', {
      title: member.name || _t('panel.crew.member', 'Member'),
      icon: member.emoji || (isPet ? '🐕' : '👤'),
      props: { html: html }
    });

    // Wire buttons after DOM injection
    setTimeout(function () {
      var editBtn = document.getElementById('detail-edit-btn');
      if (editBtn) {
        editBtn.addEventListener('click', function () {
          _openEditPanel(member);
        });
      }
      var delBtn = document.getElementById('detail-delete-btn');
      if (delBtn) {
        delBtn.addEventListener('click', function () {
          var memberName = member.name || _t('panel.crew.thisMember', 'this member');
          var crewConfirmMsg = _t('panel.crew.confirmRemoveMsg', 'This will permanently remove {name} from your crew.').replace('{name}', memberName) + ' ' + _t('panel.crew.confirmRemoveMsgDetail', 'Their stats and gear assignments will be lost.');
          var crewConfirmTitle = _t('panel.crew.confirmRemoveTitle', 'Remove') + ' ' + memberName + '?';
          var crewConfirmLabel = '🗑️ ' + _t('panel.crew.confirmRemove', 'Remove');
          var crewCancelLabel = _t('panel.crew.confirmCancel', 'Keep');
          function _crewDeleteConfirm() {
            var idx = _allMembers.indexOf(member);
            if (idx >= 0) {
              _deleteMember(idx);
                  // Close ONLY the member-detail subpanel — _deleteMember already
              // re-renders the crew panel via _softRefresh. Closing the whole
              // inspector here would tear down the Adventure Crew panel too.
              if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
                window.globalRightInspector.closeSubPanel();
              } else if (window.globalRightInspector && window.globalRightInspector.close) {
                setTimeout(function () { try { window.globalRightInspector.close(); } catch (_) {} }, 100);
              }
            }
          }
          if (typeof window.globalShowDeleteConfirmModal === 'function') {
            window.globalShowDeleteConfirmModal({
              title: crewConfirmTitle,
              message: crewConfirmMsg,
              confirmText: crewConfirmLabel,
              cancelText: crewCancelLabel,
              onConfirm: function () { _crewDeleteConfirm(); }
            });
          } else if (typeof window.globalShowConfirmDialogV2 === 'function') {
            window.globalShowConfirmDialogV2({
              title: crewConfirmTitle,
              message: crewConfirmMsg,
              confirmLabel: crewConfirmLabel,
              cancelLabel: crewCancelLabel,
              onConfirm: function () { _crewDeleteConfirm(); }
            });
          } else if (window.globalShowToast) {
            window.globalShowToast(_t('panel.crew.toast.deleteUnavailable', 'Delete confirmation unavailable.'), 'error');
          }
        });
      }

      // Tappable avatar — open edit panel to change image
      var detailAvatar = document.querySelector('[data-subpanel="crew-detail"] .cv2-detail-avatar');
      if (detailAvatar && !detailAvatar.dataset.avatarWired) {
        detailAvatar.dataset.avatarWired = '1';
        detailAvatar.setAttribute('tabindex', '0');
        detailAvatar.setAttribute('role', 'button');
        detailAvatar.setAttribute('aria-label', _t('panel.crew.changeImage', 'Change image'));
        detailAvatar.addEventListener('click', function () { _openEditPanel(member); });
        detailAvatar.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _openEditPanel(member); }
        });
      }

      // Active toggle from detail view
      var toggleBtn = document.querySelector('[data-subpanel="crew-detail"] [data-action="toggle-active"]');
      if (toggleBtn && !toggleBtn.dataset.toggleWired) {
        toggleBtn.dataset.toggleWired = '1';
        toggleBtn.addEventListener('click', function () {
          var memberId = this.getAttribute('data-member-id');
          if (memberId) _toggleActive(memberId);
        });
      }

      // Plan trip with this crew
      var planBtn = document.querySelector('[data-subpanel="crew-detail"] [data-action="plan-trip"]');
      if (planBtn && !planBtn.dataset.planWired) {
        planBtn.dataset.planWired = '1';
        planBtn.addEventListener('click', function () {
          _planCrewTrip();
        });
      }
    }, 60);
  }

  function _wireEditForm(member, returnToDetail) {
    // Capture edit identity at mount time. The form is re-rendered when the
    // type changes, so relying on a transient form object can otherwise turn
    // an edit into an insert.
    var editMemberId = member && member.memberId ? member.memberId : null;
    var editSortOrder = member && member.sortOrder != null ? member.sortOrder : null;
    var isNew = !editMemberId;
    var currentType = member ? member.type : 'explorer';

    function _updatePreview() {
      var preview = document.getElementById('edit-avatar-preview');
      if (!preview) return;
      var urlEl = document.getElementById('edit-img-url');
      var nameEl = document.getElementById('edit-name');
      var imgUrl = urlEl ? urlEl.value.trim() : '';
      if (imgUrl) imgUrl = _assetUrl(imgUrl);
      var name = nameEl ? nameEl.value.trim() : '';
      var initials = imgUrl ? '' : _initials(name);
      var isPet = currentType === 'partner';
      // Single quotes (see _buildEditForm): this is assigned via cssText but
      // keep consistent so the URL fragment never carries an inner double quote.
      var bg = imgUrl
        ? 'background-image:url(\'' + _assetUrl(imgUrl) + '\');background-size:cover;background-position:center;'
        : 'background:linear-gradient(135deg,' + (isPet ? 'var(--accent-purple,#a78bfa),var(--cv2-pet, #7c3aed)' : 'var(--accent,#06b6d4),var(--accent-blue,#3b82f6)') + ');';
      // It is a <button> now, so the inline style also has to zero the UA
      // padding and keep the pointer affordance the pencil used to carry.
      preview.style.cssText = 'width:80px;height:80px;padding:0;border-radius:50%;margin:0;cursor:pointer;font-family:inherit;color:inherit;' + bg + 'border:2px solid ' + (isPet ? 'rgba(167,139,250,0.40)' : 'rgba(6,182,212,0.35)') + ';box-shadow:0 10px 24px rgba(0,0,0,0.45),0 0 24px rgba(6,182,212,0.08);display:grid;place-items:center;font-size:30px';
      preview.innerHTML = imgUrl ? '' : '<span>' + _esc(initials) + '</span>';
    }

    // BUGFIX: type toggle now re-renders the entire form so pet controls appear
    var typeBtns = document.querySelectorAll('[data-edit-type]');
    for (var t = 0; t < typeBtns.length; t++) {
      typeBtns[t].addEventListener('click', function () {
        currentType = this.getAttribute('data-edit-type');
        // Keep shared text fields, but reset type-specific fields. An avatar
        // chosen for a pet must not leak into the Human form (or vice versa).
        var currentName = (document.getElementById('edit-name') || {}).value || '';
        var targetIsPet = currentType === 'partner';
        var targetImages = targetIsPet ? RANDOM_DOGS : RANDOM_IMAGES;
        var currentImg = _toAbsoluteAssetUrl(targetImages[Math.floor(Math.random() * targetImages.length)]);
        // Weight comes from the ACTIVE control for the TARGET type: the
        // pet size slider when switching to a pet, the body-weight slider
        // when switching to a human (each clamped to its range). When the
        // target control isn't rendered yet (first human→pet switch), carry
        // the human weight over (clamped to the pet range) instead of
        // silently resetting it.
        var rawHumanWeight = _readCrewWeightKg();
        var rawPetWeight = _readCrewPetWeightKg();
        var currentWeight = currentType === 'partner'
          ? Math.min(100, Math.max(1, isNaN(rawPetWeight) ? rawHumanWeight : rawPetWeight))
          : Math.min(300, Math.max(1, rawHumanWeight));
        var currentNotes = (document.getElementById('edit-notes') || {}).value || '';
        var selEmoji = document.querySelector('.cv2-emoji-sel');
        var currentEmoji = targetIsPet ? '🐕' : '👤';
        // Reset the role to a random TARGET-type preset on switch (user
        // report: a pet role like "Service Animal" leaked into the Human
        // form). The avatar + emoji already reset to type-appropriate
        // values; the role must not carry across Human↔Pet.
        var targetPresets = (targetIsPet ? ROLE_PRESETS.partner : ROLE_PRESETS.explorer);
        var resetRole = targetPresets[Math.floor(Math.random() * targetPresets.length)].name;
        // Build a temp member with shared values and fresh type defaults.
        var tmpMember = {
          type: currentType,
          name: currentName || (member ? member.name : ''),
          role: resetRole,
          emoji: currentEmoji,
          imgUrl: currentImg || (member ? member.imgUrl : ''),
          weight: currentWeight,
          petSize: targetIsPet ? 'medium' : '',
          notes: currentNotes,
          isActive: (document.getElementById('edit-active-toggle') || {}).getAttribute === 'function' ? (document.getElementById('edit-active-toggle').getAttribute('aria-checked') === 'true') : (member ? member.isActive !== false : true)
        };
        if (member) { tmpMember.memberId = member.memberId; tmpMember.sortOrder = member.sortOrder; }
        // Re-render the edit form — pass tmpMember so isPet/isNew are correct.
        var newHtml = _buildEditForm(tmpMember);
        // BUGFIX: the old `.inspector-subpanel-content` selector matched
        // nothing (the sub-panel body is `.insp-subpanel-body`), so
        // switching Human↔Pet was a silent no-op. Target the actual
        // crew-edit overlay body and keep the switch smooth: preserve the
        // scroll position and refocus the chosen type button so the user
        // isn't kicked out of their place in the form.
        var subpanelContent = document.querySelector('[data-subpanel="crew-edit"] .insp-subpanel-body') ||
                              document.getElementById('crew-edit-content');
        if (subpanelContent) {
          var prevScroll = 0;
          var prevScrollEl = subpanelContent.querySelector('.cv2-form-scroll') || subpanelContent;
          if (prevScrollEl && typeof prevScrollEl.scrollTop === 'number') prevScroll = prevScrollEl.scrollTop;
          subpanelContent.innerHTML = newHtml;
          var scrollEl = subpanelContent.querySelector('.cv2-form-scroll') || subpanelContent;
          if (scrollEl && typeof scrollEl.scrollTop === 'number') scrollEl.scrollTop = prevScroll;
          _wireEditForm(tmpMember, returnToDetail);
          var chosenBtn = subpanelContent.querySelector('[data-edit-type="' + currentType + '"]');
          if (chosenBtn && typeof chosenBtn.focus === 'function') chosenBtn.focus();
        }
      });
    }

    // ── Avatar popover toggle (guarded: only wire once per form mount) ──
    var popoverRoot = document.querySelector('#cv2-avatar-popover');
    if (popoverRoot && !popoverRoot.dataset.popoverWired) {
      popoverRoot.dataset.popoverWired = '1';        // The avatar preview IS the trigger now (it is a <button>), so there
      // is no overlapping pencil to keep in sync.
      var avatarBtn = document.getElementById('edit-avatar-preview');
      var popover = popoverRoot;
      if (avatarBtn && popover) {
        function _togglePopover(e) {
          e.stopPropagation();
          var isOpen = popover.classList.contains('open');
          if (isOpen) {
            popover.classList.remove('open');
          } else {
            popover.classList.add('open');
            setTimeout(function () {
              var input = document.getElementById('edit-img-url');
              if (input) input.focus();
            }, 100);
          }
          avatarBtn.setAttribute('aria-expanded', String(!isOpen));
        }
        avatarBtn.addEventListener('click', _togglePopover);
        // Close popover when clicking outside
        var _closeHandler = function (e) {
          if (!popover.classList.contains('open')) return;
          if (popover.contains(e.target) || avatarBtn.contains(e.target)) return;
          popover.classList.remove('open');
          avatarBtn.setAttribute('aria-expanded', 'false');
        };
        var _escHandler = function (e) {
          if (e.key === 'Escape' && popover.classList.contains('open')) {
            popover.classList.remove('open');
            avatarBtn.setAttribute('aria-expanded', 'false');
          }
        };
        document.addEventListener('click', _closeHandler);
        document.addEventListener('keydown', _escHandler);
        // Clean up on disconnect
        var observer = new MutationObserver(function () {
          if (!document.body.contains(popover)) {
            document.removeEventListener('click', _closeHandler);
            document.removeEventListener('keydown', _escHandler);
            observer.disconnect();
          }
        });
        if (popover.parentNode) observer.observe(popover.parentNode, { childList: true });
      }
    }

    // ── Emoji popover toggle (guarded: only wire once per form mount) ──
    var emojiPopoverRoot = document.querySelector('#cv2-emoji-popover');
    if (emojiPopoverRoot && !emojiPopoverRoot.dataset.popoverWired) {
      emojiPopoverRoot.dataset.popoverWired = '1';
      var emojiPencilBtn = document.getElementById('cv2-emoji-pencil-btn');
      var emojiPopover = emojiPopoverRoot;
      var emojiDisplay = document.getElementById('edit-emoji-display');
      if (emojiPencilBtn && emojiPopover) {
        function _toggleEmojiPopover(e) {
          e.stopPropagation();
          var isOpen = emojiPopover.classList.contains('open');
          if (isOpen) {
            emojiPopover.classList.remove('open');
          } else {
            emojiPopover.classList.add('open');
          }
          emojiPencilBtn.setAttribute('aria-expanded', String(!isOpen));
        }
        // The badge button contains the display span, so one listener is
        // enough — a second one on the span would toggle twice per click.
        emojiPencilBtn.addEventListener('click', _toggleEmojiPopover);
        // Close popover when clicking outside
        var _emojiCloseHandler = function (e) {
          if (!emojiPopover.classList.contains('open')) return;
          if (emojiPopover.contains(e.target) || emojiPencilBtn.contains(e.target) || (emojiDisplay && emojiDisplay.contains(e.target))) return;
          emojiPopover.classList.remove('open');
          emojiPencilBtn.setAttribute('aria-expanded', 'false');
        };
        var _emojiEscHandler = function (e) {
          if (e.key === 'Escape' && emojiPopover.classList.contains('open')) {
            emojiPopover.classList.remove('open');
            emojiPencilBtn.setAttribute('aria-expanded', 'false');
          }
        };
        document.addEventListener('click', _emojiCloseHandler);
        document.addEventListener('keydown', _emojiEscHandler);
        // Select an emoji → update display + close popover
        var emojiOpts = emojiPopover.querySelectorAll('.cv2-emoji-opt');
        for (var eo = 0; eo < emojiOpts.length; eo++) {
          emojiOpts[eo].addEventListener('click', function () {
            for (var ei = 0; ei < emojiOpts.length; ei++) emojiOpts[ei].classList.remove('cv2-emoji-sel');
            this.classList.add('cv2-emoji-sel');
            if (emojiDisplay) emojiDisplay.textContent = this.getAttribute('data-emoji');
            emojiPopover.classList.remove('open');
          });
        }
        // Clean up on disconnect
        var emojiObserver = new MutationObserver(function () {
          if (!document.body.contains(emojiPopover)) {
            document.removeEventListener('click', _emojiCloseHandler);
            document.removeEventListener('keydown', _emojiEscHandler);
            emojiObserver.disconnect();
          }
        });
        if (emojiPopover.parentNode) emojiObserver.observe(emojiPopover.parentNode, { childList: true });
      }
    }

    // ── Role popover toggle (guarded: only wire once per form mount) ──
    var rolePopoverRoot = document.querySelector('#cv2-role-popover');
    if (rolePopoverRoot && !rolePopoverRoot.dataset.popoverWired) {
      rolePopoverRoot.dataset.popoverWired = '1';
      var rolePillBtn = document.getElementById('cv2-role-pill');
      var rolePopover = rolePopoverRoot;
      var roleDisplay = document.getElementById('edit-role-display');
      var roleInput = document.getElementById('edit-role');
      if (rolePillBtn && rolePopover) {
        function _toggleRolePopover(e) {
          e.stopPropagation();
          var isOpen = rolePopover.classList.contains('open');
          rolePopover.classList.toggle('open', !isOpen);
          var chevron = rolePillBtn.querySelector('.cv2-role-chevron');
          if (chevron) chevron.classList.toggle('open', !isOpen);
          if (!isOpen && roleInput) {
            setTimeout(function () { roleInput.focus(); }, 100);
          }
        }
        rolePillBtn.addEventListener('click', _toggleRolePopover);
        // Close popover when clicking outside
        var _roleCloseHandler = function (e) {
          if (!rolePopover.classList.contains('open')) return;
          if (rolePopover.contains(e.target) || rolePillBtn.contains(e.target)) return;
          rolePopover.classList.remove('open');
        };
        var _roleEscHandler = function (e) {
          if (e.key === 'Escape' && rolePopover.classList.contains('open')) {
            rolePopover.classList.remove('open');
          }
        };
        document.addEventListener('click', _roleCloseHandler);
        document.addEventListener('keydown', _roleEscHandler);
        // Select a role chip → update display + hidden input + close
        var roleChips = rolePopover.querySelectorAll('.cv2-role-chip');
        var _allRoles = (ROLE_PRESETS.explorer || []).concat(ROLE_PRESETS.partner || []);
        for (var rc = 0; rc < roleChips.length; rc++) {
          roleChips[rc].addEventListener('click', function () {
            var role = this.getAttribute('data-role');
            for (var rci = 0; rci < roleChips.length; rci++) roleChips[rci].classList.remove('cv2-role-chip--sel');
            this.classList.add('cv2-role-chip--sel');
            var _matchedRole = _allRoles.find(function (r) { return r.name === role; });
            var _iconHtml = _matchedRole ? '<span class="cv2-role-chip-icon">' + _matchedRole.icon + '</span> ' : '';
            if (roleDisplay) roleDisplay.innerHTML = _iconHtml + _esc(role);
            if (roleInput) { roleInput.value = role; }
            rolePopover.classList.remove('open');
          });
        }
        // Typing in custom input updates the pill display
        if (roleInput) {
          roleInput.addEventListener('input', function () {
            var _val = this.value.trim();
            var _matchedCustom = _allRoles.find(function (r) { return r.name === _val; });
            var _iconHtml2 = _matchedCustom ? '<span class="cv2-role-chip-icon">' + _matchedCustom.icon + '</span> ' : '';
            if (roleDisplay) roleDisplay.innerHTML = _iconHtml2 + _esc(_val || (currentType === 'partner' ? _t('panel.crew.partner', 'Trail Partner') : _t('panel.crew.explorer', 'Explorer')));
            // Deselect any selected chip
            for (var rci2 = 0; rci2 < roleChips.length; rci2++) roleChips[rci2].classList.remove('cv2-role-chip--sel');
          });
        }
        // Clean up on disconnect
        var roleObserver = new MutationObserver(function () {
          if (!document.body.contains(rolePopover)) {
            document.removeEventListener('click', _roleCloseHandler);
            document.removeEventListener('keydown', _roleEscHandler);
            roleObserver.disconnect();
          }
        });
        if (rolePopover.parentNode) roleObserver.observe(rolePopover.parentNode, { childList: true });
      }
    }

    // Random image
    var randomBtn = document.getElementById('edit-random-img');
    var urlInput = document.getElementById('edit-img-url');
    if (randomBtn && urlInput) {
      randomBtn.addEventListener('click', function () {
        var arr = currentType === 'partner' ? RANDOM_DOGS : RANDOM_IMAGES;
        urlInput.value = _toAbsoluteAssetUrl(arr[Math.floor(Math.random() * arr.length)]);
        _updatePreview();
      });
    }

    if (urlInput) urlInput.addEventListener('input', _updatePreview);
    var nameInput = document.getElementById('edit-name');
    if (nameInput) nameInput.addEventListener('input', _updatePreview);

    // Active/Away toggle — updates isActive state on member before save
    var activeToggle = document.getElementById('edit-active-toggle');
    var toggleLabel = document.querySelector('.cv2-form-toggle-label');
    if (activeToggle) {
      activeToggle.addEventListener('click', function () {
        // Respect the "at least one active" guard
        var currentlyActive = activeToggle.getAttribute('aria-checked') === 'true';
        if (currentlyActive && _activeCount() <= 1) {
          if (window.globalShowToast) window.globalShowToast(_t('panel.crew.toast.needActive', 'At least one crew member must remain active.'), 'warning');
          return;
        }
        // Toggle the visual and aria state
        var newState = !currentlyActive;
        activeToggle.setAttribute('aria-checked', newState);
        activeToggle.classList.toggle('on', newState);
        if (toggleLabel) {
          toggleLabel.innerHTML = (newState ? '🟢 ' : '⚪ ') + (newState ? _t('panel.crew.active', 'Active') : _t('panel.crew.inactive', 'Away'));
        }
      });
    }

    // Human body weight — canonical fine-tune picker (twt-steppers), same as
    // the profile panel. Initialized against the inject root; the legacy
    // slider fallback sets edit-weight-val purely for parity + tests.
    _destroyCrewWeightPicker();
    if (currentType !== 'partner' && typeof window !== 'undefined' && typeof window.globalInitTripWeightPicker === 'function') {
      try {
        _crewWeightApi = window.globalInitTripWeightPicker('crew-edit-weight', {}, {
          unitSystem: 'kg',
          value: _readCrewWeightKg(),
          min: 1, max: 300,
          hidePresets: true, hideFooter: true, hideLabel: true,
          label: _t('panel.crew.weight', 'Body Weight')
        });
      } catch (_) { _crewWeightApi = null; }
    }
    var weightSlider = document.getElementById('edit-weight');
    var weightVal = document.getElementById('edit-weight-val');
    if (weightSlider && weightVal) {
      weightSlider.addEventListener('input', function () {
        weightVal.textContent = this.value + ' kg';
      });
    }

    // Pet weight — same twt-steppers picker as human, 1–100 kg range.
    _destroyCrewPetWeightPicker();
    if (currentType === 'partner' && typeof window !== 'undefined' && typeof window.globalInitTripWeightPicker === 'function') {
      try {
        _crewPetWeightApi = window.globalInitTripWeightPicker('crew-edit-pet', {}, {
          unitSystem: 'kg',
          value: _readCrewPetWeightKg(),
          min: 1, max: 100,
          hidePresets: true, hideFooter: true, hideLabel: true,
          label: _t('panel.crew.size', 'Size')
        });
      } catch (_) { _crewPetWeightApi = null; }
    }
    var petSlider = document.getElementById('edit-pet-size-slider');
    var petWeightVal = document.getElementById('edit-pet-weight-val');
    if (petSlider && petWeightVal) {
      petSlider.addEventListener('input', function () {
        petWeightVal.textContent = parseFloat(this.value).toFixed(1) + ' kg';
      });
    }

    // Cancel — discard form changes and dismiss the edit overlay. When
    // editing from Crew Details the overlay beneath is the detail view
    // (re-opening 'crew-detail' here would be a no-op — openSubPanel is
    // idempotent per panelId — so closeSubPanel dismisses the edit overlay
    // instead); when adding, it reveals the crew panel. Either way the full
    // panel stays open. Fall back to closing the inspector if the overlay
    // API is unavailable.
    var cancelBtn = document.getElementById('edit-cancel-btn');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', function () {
        _destroyCrewWeightPicker();
        _destroyCrewPetWeightPicker();
        if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
          window.globalRightInspector.closeSubPanel();
        } else if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
          window.globalRightInspector.close();
        }
      });
    }

    // Save
    var saveBtn = document.getElementById('edit-save-btn');
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        var nameEl = document.getElementById('edit-name');
        var roleEl = document.getElementById('edit-role');
        var imgEl = document.getElementById('edit-img-url');
        var weightEl = document.getElementById('edit-weight');
        var notesEl = document.getElementById('edit-notes');
        var selEmoji = document.querySelector('.cv2-emoji-sel');
        var name = nameEl ? nameEl.value.trim() : '';
        if (!name) {
          if (window.globalShowToast) window.globalShowToast(_t('panel.crew.toast.nameRequired', 'Name is required.'), 'error');
          return;
        }

        var stature = _readCrewStatureForm(currentType === 'partner');
        if (stature.invalid) {
          if (window.globalShowToast) window.globalShowToast(stature.invalid, 'error');
          return;
        }

        var saved = {
          // Keep the original ID for edits, including after a Human↔Pet
          // type switch. Only new members receive a generated ID.
          memberId: isNew ? _uid(currentType === 'partner' ? 'prt-' : 'exp-') : editMemberId,
          type: currentType,
          name: name,
          role: roleEl ? roleEl.value.trim() : '',
          emoji: selEmoji ? selEmoji.getAttribute('data-emoji') : (member ? member.emoji : (currentType === 'partner' ? '🐕' : '👤')),
          imgUrl: imgEl ? _assetUrl(imgEl.value) : '',
          weight: (function () {
            if (currentType === 'partner') {
              return _readCrewPetWeightKg();
            }
            return _readCrewWeightKg();
          })(),
          petSize: currentType === 'partner' ? _derivePetSize(_readCrewPetWeightKg()) : '',
          // OPTIONAL hydration-refinement fields; '' = not stated, which keeps
          // this member on the standard resting rate.
          height: stature.height,
          age: stature.age,
          sex: stature.sex,
          lifeStage: stature.lifeStage,
          notes: notesEl ? notesEl.value.trim() : '',
          isActive: (document.getElementById('edit-active-toggle') || {}).getAttribute === 'function' ? (document.getElementById('edit-active-toggle').getAttribute('aria-checked') === 'true') : (member ? member.isActive !== false : true),
          sortOrder: editSortOrder != null ? editSortOrder : _allMembers.length
        };

        if (isNew) {
          _allMembers.push(saved);
        } else {
          for (var i = 0; i < _allMembers.length; i++) {
            if (_allMembers[i].memberId === saved.memberId) { _allMembers[i] = saved; break; }
          }
        }

        _persistMember(saved, function (outcome) {
          // Upsert this ONE member into the persisted lists (never rebuild them
          // from `_allMembers`): the editor can be opened from the Trip
          // Designer before this panel has ever mounted, and a whole-list write
          // from the empty in-memory roster erased the seeded self member —
          // only the new pet survived (user report: "only the pet is left",
          // and the rail badge stayed at 1 until the Crew tab was opened).
          _saveToLocal(saved);
          // The rail badge is announced from here too, so a save made through
          // the designer's Add tile updates it without opening this panel.
          _updateCrewBadge();
          var _notSaved = !!(outcome && outcome.ok === false);
          if (window.globalShowToast) {
            // A write the server refused must never be announced as saved
            // (audit D19). The member IS on this device — the queue owns
            // getting it there — so the message says "queued", not "failed".
            window.globalShowToast(_notSaved
              ? _t('panel.crew.toast.saveQueued',
                  '{name} is saved on this device only — it will be sent when you are back online.')
                  .replace('{name}', saved.name || _t('panel.crew.member', 'Member'))
              : (isNew ? _t('panel.crew.toast.memberAdded', 'Member added.') : _t('panel.crew.toast.memberUpdated', 'Member updated.')),
              _notSaved ? 'warning' : undefined);
          }
          // Sync the topbar + canonical profile store when the self member is
          // edited, so the crew leader and the user profile stay in sync in
          // BOTH directions. (Profile → crew is handled on every load via
          // _syncSelfMember; this is the crew → profile leg.)
          if (_isSelf(saved) && typeof window !== 'undefined') {
            var identity = window.__userIdentity;
            if (identity) {
              if (saved.name) identity.displayName = saved.name;
              if (saved.imgUrl) identity.avatarUrl = saved.imgUrl;
            }
            try {
              var _prof = {};
              try {
                var _raw = window.localStorage.getItem('td_user_profile');
                if (_raw) _prof = JSON.parse(_raw) || {};
              } catch (_) {}
              if (saved.name) _prof.name = saved.name;
              if (saved.imgUrl) _prof.avatarUrl = saved.imgUrl;
              if (saved.weight != null) _prof.weight = saved.weight;
              // The leader IS the user profile: assigning (rather than only
              // setting when present) keeps clearing a field working here too.
              _prof.height = saved.height;
              _prof.age = saved.age;
              _prof.sex = saved.sex;
              window.localStorage.setItem('td_user_profile', JSON.stringify(_prof));
            } catch (_) {}
            if (typeof window.globalRefreshTopbarData === 'function') {
              try {
                window.globalRefreshTopbarData({
                  user: {
                    name: saved.name,
                    avatarUrl: saved.imgUrl || '',
                    email: (identity && identity.email) || ''
                  }
                });
              } catch (_) {}
            }
          }
          _softRefresh();
          // Fire the caller hook (e.g. Trip Designer refresh) once the member
          // is persisted, then clear it — the callback is a one-shot.
          // Release the human-weight picker before tearing down the edit overlay.
          _destroyCrewWeightPicker();
          if (_pendingEditorCallback) {
            var cb = _pendingEditorCallback;
            _pendingEditorCallback = null;
            try { cb(saved); } catch (_) {}
          }
          // Close the edit subpanel after save/add and show a brief toast.
          // Suppressed when the write did not reach the server: the outcome
          // toast above already said "saved on this device only", and a
          // 'success' toast right after it would claim the opposite (audit D19).
          if (window.globalShowToast && !_notSaved) {
            window.globalShowToast(isNew
              ? _t('panel.crew.toast.addedToCrew', '＋ {name} added to crew!').replace('{name}', saved.name || _t('panel.crew.member', 'Member'))
              : '✓ ' + _t('panel.crew.toast.memberUpdated', 'Member updated.'), 'success');
          }
          // Dismiss the edit overlay instead of closing the whole inspector
          // (same fix as Cancel): the crew full panel stays open. When
          // editing from Crew Details, also dismiss the now-stale detail
          // overlay and re-open it with the saved member.
          if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
            window.globalRightInspector.closeSubPanel();
            if (returnToDetail) {
              window.globalRightInspector.closeSubPanel();
              _showMemberDetails(saved);
            }
          } else if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
            window.globalRightInspector.close();
          }
        });
      });
    }
  }

  // ═══ Event binding ═════════════════════════════════════════════════════

  function _updateCrewBadge() {
    // The shared editor is reachable WITHOUT this panel ever mounting (the Trip
    // Designer's Add tile opens it directly), so on a save from there
    // `_allMembers` holds only what that one save pushed. Announcing that list
    // would tell the rail there is nobody but a pet. Until the first load has
    // run, answer from the persisted lists instead — the same roster every
    // other reader would get — and never swap a partial list into the store.
    var roster = _initialLoadDone ? _allMembers : _readLocalExplorers().concat(_readLocalPartners());
    // Phase 1 (reactive badge system): announce on the app event bus —
    // the rail subscribes to crew:changed and re-syncs its badge.
    if (typeof window !== 'undefined' && window.globalAppEventBus &&
        typeof window.globalAppEventBus.emit === 'function') {
      try {
        window.globalAppEventBus.emit('crew:changed', { tabId: 'crew', count: roster.length });
      } catch (_) { /* best-effort */ }
    }
    // Phase 3 (reactive badge system): also announce the keyed store
    // notification so store subscribers (widgets, future badges) refresh
    // without knowing about the bus. All crew mutations funnel through
    // _updateCrewBadge, so this covers add/edit/toggle/remove/reorder.
    // Array-swap first: push the fresh in-memory list into the store so a
    // subscriber re-reading getCrewMembers() never sees a stale cache.
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.setCrewMembers === 'function') {
      try { window.appDataStore.setCrewMembers(roster); } catch (_) { /* best-effort */ }
    }
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.notify === 'function') {
      try { window.appDataStore.notify('crew'); } catch (_) { /* best-effort */ }
    }
  }

  /** Targeted UI refresh — updates only the card class + hero badge instead of
   *  rebuilding the entire DOM. Eliminates the flicker caused by innerHTML swap. */
  function _refreshActiveUI(memberId) {
    if (!_slotEl || !_slotEl.isConnected) return;
    var member = null;
    var memberIdx = -1;
    for (var ri = 0; ri < _allMembers.length; ri++) {
      if (_allMembers[ri].memberId === memberId) { member = _allMembers[ri]; memberIdx = ri; break; }
    }
    if (!member) return;
    var isActive = member.isActive !== false;

    // Update the grid card class + ring via precise data-member-id selector
    var card = _slotEl.querySelector('.cv2-card[data-member-id="' + memberId + '"]');
    if (card) {
      card.classList.toggle('is-inactive', !isActive);
      var ring = card.querySelector('.cv2-active-ring');
      if (ring) {
        ring.classList.toggle('on', isActive);
        ring.setAttribute('aria-checked', isActive);
        ring.setAttribute('title', isActive ? _t('panel.crew.active', 'Active') : _t('panel.crew.inactive', 'Away'));
      }
    }

    // Update the condensed strip card via precise data-member-id selector
    var csCard = _slotEl.querySelector('.cv2-cs-card[data-member-id="' + memberId + '"]');
    if (csCard) {
      csCard.classList.toggle('cv2-cs-card--inactive', !isActive);
      var dot = csCard.querySelector('.cv2-cs-dot');
      if (dot) dot.classList.toggle('on', isActive);
      var pill = csCard.querySelector('.cv2-cs-status-pill');
      if (pill) {
        pill.className = 'cv2-cs-status-pill ' + (isActive ? 'active' : 'away');
        pill.textContent = isActive ? '●' : '○';
      }
    }

    // Update the detail view toggle (if open)
    var detailToggle = document.querySelector('[data-subpanel="crew-detail"] .cv2-detail-toggle-btn[data-member-id="' + memberId + '"]');
    if (detailToggle) {
      detailToggle.classList.toggle('on', isActive);
      detailToggle.setAttribute('aria-pressed', String(isActive));
      var toggleLabel = detailToggle.parentElement && detailToggle.parentElement.querySelector('.cv2-detail-toggle-label');
      if (toggleLabel) {
        toggleLabel.innerHTML = (isActive ? '🟢 ' : '⚪ ') + (isActive ? _t('panel.crew.active', 'Active') : _t('panel.crew.inactive', 'Away'));
      }
    }

    // Recalculate activeCount + totalWeight from active members
    var activeCount = _activeCount();
    var totalWeight = 0;
    for (var wi = 0; wi < _allMembers.length; wi++) {
      if (_allMembers[wi].isActive !== false) totalWeight += (_allMembers[wi].weight || 75);
    }

    // Update hero activeCount (both condensed and full — first span)
    var heroStats = _slotEl.querySelectorAll('.cv2-hero-stats');
    for (var hs = 0; hs < heroStats.length; hs++) {
      var firstSpan = heroStats[hs].querySelector('span:first-child');
      if (firstSpan) firstSpan.innerHTML = '<strong>' + activeCount + '</strong> ' + _t('panel.crew.active', 'active').toLowerCase();
    }

    // Update total-weight pills (both condensed + full heroes share the same
    // merged stats row — the .cv2-hero-pill--weight hook covers both).
    var weightPills = _slotEl.querySelectorAll('.cv2-hero-pill--weight');
    for (var wp = 0; wp < weightPills.length; wp++) {
      weightPills[wp].innerHTML = _t('panel.crew.totalWeight', 'Total weight') + ' <strong>' + totalWeight.toFixed(1) + ' kg</strong>';
    }

    // Update the hero ring (SVG + text)
    var rings = _slotEl.querySelectorAll('.cv2-hero-ring');
    var total = _allMembers.length;
    for (var hri = 0; hri < rings.length; hri++) {
      var svgCircle = rings[hri].querySelector('circle:last-child');
      if (svgCircle) {
        var dashoffset = 150.72 - (activeCount / Math.max(total, 1)) * 150.72;
        svgCircle.setAttribute('stroke-dashoffset', dashoffset);
      }
      var ringVal = rings[hri].querySelector('.cv2-hero-ring-val');
      if (ringVal) ringVal.textContent = activeCount + '/' + total;
    }

    _updateCrewBadge();

    // Brief success toast so user knows the toggle worked
    if (typeof window !== 'undefined' && window.globalShowToast) {
      var status = isActive ? _t('panel.crew.active', 'Active') : _t('panel.crew.inactive', 'Away');
      window.globalShowToast(_t('panel.crew.toast.nowStatus', '{name} is now {status}').replace('{name}', member.name).replace('{status}', status), 'success');
    }
  }

  function _softRefresh() {
    if (!_slotEl || !_slotEl.isConnected) return;
    var root = _slotEl.querySelector('.crew-v2-root') || _slotEl;
    root.innerHTML = _buildHtml(_props);
    _bindEvents(_slotEl, _props);
    _updateCrewBadge();
  }

  function _moveMember(idx, direction) {
    if (idx < 0 || idx >= _allMembers.length) return;
    var member = _allMembers[idx];
    // Self member (the user) cannot be moved
    if (member.memberId === USER_MEMBER_ID) return;
    var isPet = member.type === 'partner';
    var newIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (newIdx < 0 || newIdx >= _allMembers.length) return;
    var expCount = _explorers().length;
    var lastExpIdx = expCount - 1;
    // Prevent cross-boundary moves: explorers can't move past the last explorer,
    // partners can't move before the first partner.
    if (!isPet && newIdx > lastExpIdx) return;
    if (isPet && newIdx < expCount) return;
    var tmp = _allMembers[idx];
    _allMembers[idx] = _allMembers[newIdx];
    _allMembers[newIdx] = tmp;
    for (var i = 0; i < _allMembers.length; i++) _allMembers[i].sortOrder = i;
    // Refresh immediately so arrows update for the new positions
    _softRefresh();
    // Persist asynchronously in the background. A rejected order is reported
    // (the arrows stay where the user put them and the queue replays the
    // order on reconnect) rather than being silently accepted (audit D19).
    _persistOrder(function (outcome) {
      _saveLocal(_explorers(), _partners());
      if (outcome && outcome.ok === false && window.globalShowToast) {
        window.globalShowToast(
          _t('panel.crew.toast.orderQueued',
            'The new order is saved on this device only — it will be sent when you are back online.'),
          'warning'
        );
      }
    });
  }

  function _toggleActive(memberId) {
    for (var i = 0; i < _allMembers.length; i++) {
      if (_allMembers[i].memberId === memberId) {
        // Don't allow deactivating the last active member — at least one
        // crew member must always be active (e.g. the user themselves).
        if (_allMembers[i].isActive !== false && _activeCount() <= 1) {
          if (window.globalShowToast) window.globalShowToast(_t('panel.crew.toast.needActive', 'At least one crew member must remain active.'), 'warning');
          return;
        }
        var _wasActive = _allMembers[i].isActive;
        _allMembers[i].isActive = !_allMembers[i].isActive;
        // Update UI instantly — no full DOM rebuild, no flickering.
        _refreshActiveUI(memberId);
        _persistMember(_allMembers[i], function (outcome) {
          _saveLocal(_explorers(), _partners());
          if (outcome && outcome.ok === false) {
            // The optimistic toggle is rolled back so the ring cannot keep
            // showing a state the server refused — and the success toast
            // `_refreshActiveUI` already raised is corrected, not compounded.
            var _row = _allMembers[i];
            if (_row && _row.memberId === memberId) {
              _row.isActive = _wasActive;
              _saveLocal(_explorers(), _partners());
              _refreshActiveUI(memberId);
            }
            if (window.globalShowToast) {
              window.globalShowToast(
                _t('panel.crew.toast.toggleQueued',
                  'That change is saved on this device only — it will be sent when you are back online.'),
                'warning'
              );
            }
          }
        });
        break;
      }
    }
  }

  function _deleteMember(idx) {
    if (idx < 0 || idx >= _allMembers.length) return;
    var member = _allMembers[idx];
    // Prevent deleting the default user ("You")
    if (_isSelf(member)) {
      if (window.globalShowToast) window.globalShowToast(_t('panel.crew.toast.cannotRemoveSelf', 'You cannot remove yourself from the crew.'), 'error');
      return;
    }
    var removedAt = idx;
    _allMembers.splice(idx, 1);
    for (var i = 0; i < _allMembers.length; i++) _allMembers[i].sortOrder = i;
    _deleteServerMember(member.memberId, function (outcome) {
      _saveLocal(_explorers(), _partners());
      _softRefresh();
      if (outcome && outcome.ok === false) {
        // The row is gone locally but the server still has it, and this is
        // exactly the invisible-loss case: restore the member so the roster
        // keeps agreeing with the server, and say why. A delete is NOT queued
        // as "done" — `_queueCrewWrite` recorded the intent for replay.
        _allMembers.splice(Math.min(removedAt, _allMembers.length), 0, member);
        for (var j = 0; j < _allMembers.length; j++) _allMembers[j].sortOrder = j;
        _saveLocal(_explorers(), _partners());
        _softRefresh();
        if (window.globalShowToast) {
          window.globalShowToast(
            _t('panel.crew.toast.removeQueued',
              '{name} was not removed — the change is saved on this device and will be sent when you are back online.')
              .replace('{name}', member.name || _t('panel.crew.member', 'Member')),
            'warning'
          );
        }
        return;
      }
      if (window.globalShowToast) window.globalShowToast(_t('panel.crew.toast.memberRemoved', 'Member removed.'));
    });
  }

  function _bindEvents(slotEl, props) {
    var openFullBtn = slotEl.querySelector('#crew-panel-open-full');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // Wire Plan Trip buttons (condensed + full hero)
    var planTripBtns = slotEl.querySelectorAll('#crew-condensed-plan-trip, #crew-full-plan-trip');
    for (var ptb = 0; ptb < planTripBtns.length; ptb++) {
      planTripBtns[ptb].addEventListener('click', function (ev) {
        ev.stopPropagation();
        _planCrewTrip();
      });
    }

    // Wire the condensed strip "⛶ All" and "+N more" cards
    var openFullCards = slotEl.querySelectorAll('[data-action="open-full"]');
    for (var ofc = 0; ofc < openFullCards.length; ofc++) {
      openFullCards[ofc].addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // Keyboard: the active-ring is a custom switch (role="switch",
    // tabindex="0") — Enter/Space must toggle it like a native control.
    var activeRings = slotEl.querySelectorAll('.cv2-active-ring');
    for (var ar = 0; ar < activeRings.length; ar++) {
      activeRings[ar].addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        var ringMemberId = this.getAttribute('data-member-id');
        if (ringMemberId) _toggleActive(ringMemberId);
      });
    }

    // Wire the + Add Member card clicks — Human and Pet versions
    var addHumanBtns = slotEl.querySelectorAll('[data-action="add-human"]');
    for (var ah = 0; ah < addHumanBtns.length; ah++) {
      addHumanBtns[ah].addEventListener('click', function (e) {
        e.stopPropagation();
        _openEditPanel(null);  // default type is explorer
      });
    }
    var addPetBtns = slotEl.querySelectorAll('[data-action="add-pet"]');
    for (var ap = 0; ap < addPetBtns.length; ap++) {
      addPetBtns[ap].addEventListener('click', function (e) {
        e.stopPropagation();
        _openEditPanel(null, 'partner');
      });
    }
    // Keyboard: Enter/Space on the add card opens the Human option
    var addCards = slotEl.querySelectorAll('[data-action="add-menu"]');
    for (var ac = 0; ac < addCards.length; ac++) {
      addCards[ac].addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          _openEditPanel(null);
        }
      });
    }

    slotEl.addEventListener('click', function (e) {
      var target = e.target;
      var action = target.getAttribute('data-action');
      if (!action && target.closest) {
        var actionEl = target.closest('[data-action]');
        action = actionEl ? actionEl.getAttribute('data-action') : null;
      }
      if (!action) {
        var cardEl = target.closest ? target.closest('.cv2-card') : null;
        if (cardEl && !target.closest('button, [role="switch"], .cv2-delete-btn, .cv2-arrow, .cv2-reorder, .cv2-active-ring')) {
          action = 'view-details';
        }
      }
      if (!action) return;

      var idxAttr = target.getAttribute('data-idx');
      if (idxAttr === null && target.closest) {
        var el = target.closest('[data-idx]');
        idxAttr = el ? el.getAttribute('data-idx') : null;
      }
      var memberId = target.getAttribute('data-member-id');

      e.stopPropagation();

      switch (action) {
        case 'view-details':
          var vdx = parseInt(idxAttr, 10);
          if (!isNaN(vdx) && vdx >= 0 && vdx < _allMembers.length) _showMemberDetails(_allMembers[vdx]);
          break;
        case 'toggle':
          if (memberId) _toggleActive(memberId);
          break;
        case 'left':
          _moveMember(parseInt(idxAttr, 10), 'up');
          break;
        case 'right':
          _moveMember(parseInt(idxAttr, 10), 'down');
          break;
        case 'delete':
          var delIdx = parseInt(idxAttr, 10);
          if (isNaN(delIdx) || delIdx < 0 || delIdx >= _allMembers.length) break;
          var delMember = _allMembers[delIdx];
          var delName = delMember ? (delMember.name || _t('panel.crew.thisMember', 'this member')) : _t('panel.crew.thisMember', 'this member');
          var delTitle = _t('panel.crew.confirmRemoveTitle', 'Remove') + ' ' + delName + '?';
          var delMsg = _t('panel.crew.confirmRemoveMsg', 'This will permanently remove {name} from your crew.').replace('{name}', delName);
          var delLabel = '🗑️ ' + _t('panel.crew.confirmRemove', 'Remove');
          var delCancel = _t('panel.crew.confirmCancel', 'Keep');
          if (typeof window.globalShowDeleteConfirmModal === 'function') {
            window.globalShowDeleteConfirmModal({
              title: delTitle,
              message: delMsg,
              confirmText: delLabel,
              cancelText: delCancel,
              onConfirm: function () { _deleteMember(delIdx); }
            });
          } else if (typeof window.globalShowConfirmDialogV2 === 'function') {
            // Modern fallback: the canonical dialog (ModalsController) is
            // always available; use it when the legacy gears fragment isn't.
            window.globalShowConfirmDialogV2({
              title: delTitle,
              message: delMsg,
              confirmLabel: delLabel,
              cancelLabel: delCancel,
              onConfirm: function () { _deleteMember(delIdx); }
            });
          } else if (window.globalShowToast) {
            // Fail closed: never delete without a confirmation dialog.
            window.globalShowToast(_t('panel.crew.toast.deleteUnavailable', 'Delete confirmation unavailable.'), 'error');
          }
          break;
      }
    });
  }

  // ═══ Shared editor entry point ═══════════════════════════════════════
  // The Trip Designer's "Add" tile and any other surface reuse THIS panel's
  // full add/edit form (role, image, pet size, notes) so every writer emits
  // the same member shape ({ memberId, type, name, role, emoji, imgUrl,
  // weight, petSize, notes, isActive, sortOrder }) into the same stores
  // (crew_explorers_list / crew_partners_list + saveCrewMember RPC).
  // opts.onSaved(member) fires once after the member is persisted.
  function globalOpenCrewMemberEditor(preferredType, opts) {
    opts = opts || {};
    _openEditPanel(null, preferredType || 'explorer', opts.onSaved);
  }

  // ═══ Mount / Unmount ═══════════════════════════════════════════════════

  function mount(slotEl, props) {
    _slotEl = slotEl;
    _props = props;
    if (!slotEl) return;

    _injectCss();
    _loadMembers(function () {
      // After initial load completes, render (empty state if no members)
      slotEl.innerHTML = _buildHtml(props);
      _bindEvents(slotEl, props);
      _updateCrewBadge();
    });
  }

  function unmount(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
    _slotEl = null;
    _props = null;
  }

  var CrewPanel = { mount: mount, unmount: unmount };
  if (typeof window !== 'undefined') {
    window.CrewPanel = CrewPanel;
    window.globalOpenCrewMemberEditor = globalOpenCrewMemberEditor;
    // Register the roster as a server-owned domain: boot + foreground passes
    // re-read it, and the revision check keeps a no-op pass to one tiny RPC.
    try {
      if (window.appDataStore && typeof window.appDataStore.registerDomain === 'function') {
        window.appDataStore.registerDomain({
          id: 'crew',
          revisionKey: 'crew',
          hydrate: syncFromServer
        });
      }
    } catch (_) { /* the panel still loads the roster on mount */ }
  }
})();
