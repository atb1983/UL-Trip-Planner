/**
 * GearPackWidget.mjs — V3 Gear Pack main card (weather-driven recommendations).
 * =============================================================================
 *
 * Mounts into a Focus grid slot (slot-gearpack-at) on the Active Trip view. Shows ONLY
 * weather-relevant gear (Clothing + Sleep + Shelter), NOT the whole closet.
 *
 * Data cascade:
 *   1. window.lastApiResult.totalList — trip-specific gear with packed state
 *   2. window.__tdWeatherService — live weather for forecast pills
 *   3. Trip draft (td_shell_designer_draft) — temp/conditions for MUST/AUTO
 *   4. window.GearRepository.getAll() — fallback gear list
 *
 * MUST badge: item critical for safety at current temps (e.g. puffy at -4°C)
 * AUTO badge: item recommended as precaution (e.g. rain shell at 10% precip)
 *
 * Mount: window.mountGearPackWidget(slotEl, props)
 *   props.locale: 'en' | 'es'
 *
 * Window-attached; registered as 'GearPack' in WidgetRegistry.
 */

  'use strict';

  // Module-scope state for forecast fold
  var _gpFoldState = false;
  // Weather banner fold — canonical collapsible head (label + rule + right
  // chevron, mirrors .ov-section-head). Persisted so reloads keep the
  // user's collapse choice; same namespace pattern as the other td_gear_* keys.
  var _gpWxBannerCollapsed = false;
  var GP_WX_BANNER_FOLD_KEY = 'td_gear_wx_banner_fold';

  // ── Helpers ──────────────────────────────────────────────────────────

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Only allow http/https product URLs (no javascript: / data: schemes).
  function _safeUrl(value) {
    var url = String(value || '').trim();
    return /^https?:\/\//i.test(url) ? url : '';
  }

  // Render real gear tags as dh-tag chips, falling back to the subcategory
  // caption when the item has no tags. Handles array and comma-separated
  // string tag shapes (GearRepository stores a joined cell).
  function _tagChips(item, fallback) {
    var tags = (item && item.tags) || [];
    if (typeof tags === 'string') {
      tags = tags.split(/[,;]/).map(function (s) { return s.trim(); }).filter(Boolean);
    }
    if (!Array.isArray(tags)) tags = [];
    if (!tags.length) return '<span class="dh-tag">' + _esc(fallback) + '</span>';
    var out = '';
    for (var ti = 0; ti < tags.length && ti < 4; ti++) {
      out += '<span class="dh-tag">' + _esc(tags[ti]) + '</span>';
    }
    return out;
  }

  function _fmtWt(g) {
    // Shared weight formatter (GearKit — same as the Gear Optimizer).
    var gk = _gk();
    return gk ? gk.fmtWt(g) : '--';
  }

  // ── Data access ──────────────────────────────────────────────────────

  function _readDraft() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (raw) { var p = JSON.parse(raw); if (p && p.origin) return p; }
    } catch (_) {}
    return null;
  }

  // UX audit Rec 4: read the active-trip confirmation state
  // (td_active_trip_confirm_state — same key ActiveTripView uses) so the
  // confirm bar only shows in pre-deploy and hides once confirmed.
  function _readConfirmState() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_active_trip_confirm_state');
      if (raw) { var p = JSON.parse(raw); if (p && typeof p === 'object') return p; }
    } catch (_) {}
    return { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  }

  // Best-effort persistence fallback when globalFinishPacking isn't wired
  // yet (isolated context / early boot) — mirrors ActiveTripView's
  // atSaveConfirmState. Manual merge (ES5-style module, no Object.assign).
  function _persistConfirm(update) {
    try {
      var cur = _readConfirmState();
      var next = {};
      for (var k in cur) { if (cur.hasOwnProperty(k)) next[k] = cur[k]; }
      for (var uk in (update || {})) { if (update.hasOwnProperty(uk)) next[uk] = update[uk]; }
      window.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(next));
    } catch (_) {}
  }

  // Persist the live checklist AND invalidate the gear confirmation. Every
  // pack mutation funnels through here, so any change after "Gear checklist
  // confirmed" forces a re-confirmation (user request): clearing
  // packedComplete brings the widget's confirm bar back and re-enables the
  // AT gear-step CTA / stepper badge. Accepts an object or a raw JSON string
  // (the undo-restore path stores the checklist verbatim).
  function _writeChecklist(state) {
    try {
      window.localStorage.setItem('td_gear_checklist', typeof state === 'string' ? state : JSON.stringify(state));
    } catch (_) {}
    _invalidateGearConfirmation();
  }

  function _invalidateGearConfirmation() {
    try {
      var cs = _readConfirmState();
      if (!cs || !cs.packedComplete) return;
      _persistConfirm({ packedComplete: false });
      // Re-sync the Active Trip chrome (stepper badge, deploy-row confirm
      // CTA) so the invalidation is visible immediately. Guarded for
      // non-AT / early-boot contexts where the canvas isn't mounted yet.
      if (typeof window.globalUpdateTripUI === 'function') {
        var c = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('shell-canvas') : null;
        if (c) { try { window.globalUpdateTripUI(c); } catch (_) {} }
      }
    } catch (_) {}
  }

  function _isPluginEnabled(id) {
    try {
      if (typeof window !== 'undefined') {
        if (typeof window.globalIsPluginEnabled === 'function') {
          return !!window.globalIsPluginEnabled(id);
        }
        if (window.localStorage) {
          var val = window.localStorage.getItem('plugin_' + id);
          if (val === 'false') return false;
          if (val === 'true') return true;
        }
      }
    } catch (_) {}
    return true;
  }

  function _hasCompanionPet(draft) {
    try {
      if (draft) {
        if (draft.dogComing === true || draft.hasDog === true || draft.companionPet === true || draft.hasPet === true) return true;
        if (Number(draft.petCount) > 0 || Number(draft.pets) > 0) return true;
        if (draft.crew === 'dog' || draft.crew === 'pet' || draft.crew === 'pets') return true;
      }
      if (typeof window !== 'undefined') {
        if (window.lastApiResult && (window.lastApiResult.dogComing === true || Number(window.lastApiResult.petCount) > 0)) {
          return true;
        }
        if (typeof document !== 'undefined') {
          var dogCb = document.getElementById('dog-coming');
          if (dogCb && dogCb.checked) return true;
        }
        if (window.localStorage) {
          var rawDraft = window.localStorage.getItem('td_shell_designer_draft');
          if (rawDraft) {
            var pd = JSON.parse(rawDraft);
            if (pd && (pd.dogComing === true || pd.hasDog === true || pd.companionPet === true || Number(pd.petCount) > 0 || Number(pd.pets) > 0)) {
              return true;
            }
          }
          var rawPartners = window.localStorage.getItem('crew_partners_list');
          if (rawPartners) {
            var partners = JSON.parse(rawPartners);
            if (Array.isArray(partners) && partners.some(function (p) { return p && p.isActive !== false; })) {
              return true;
            }
          }
        }
      }
    } catch (_) {}
    return false;
  }

  function _isOvernightTrip(draft) {
    try {
      if (draft) {
        if (draft.isOvernight === true || draft.stayOvernight === true || draft.overnight === true) return true;
        if (draft.tripType === 'overnight' || draft.duration === 'overnight') return true;
        if (Number(draft.nights) > 0 || Number(draft.durationDays) > 1 || Number(draft.durationHours) >= 18) return true;
        if (typeof draft.duration === 'number' && draft.duration > 1) return true;
      }
      if (typeof window !== 'undefined') {
        if (window.lastApiResult) {
          var res = window.lastApiResult;
          if (res.isOvernight === true || res.duration === 'overnight' || Number(res.nights) > 0 || Number(res.durationDays) > 1 || Number(res.durationHours) >= 18) {
            return true;
          }
        }
        if (window.localStorage) {
          var rawDraft = window.localStorage.getItem('td_shell_designer_draft');
          if (rawDraft) {
            var p = JSON.parse(rawDraft);
            if (p && (p.tripType === 'overnight' || p.duration === 'overnight' || p.isOvernight || p.stayOvernight || Number(p.nights) > 0 || Number(p.durationDays) > 1 || Number(p.durationHours) >= 18 || (typeof p.duration === 'number' && p.duration > 1))) {
              return true;
            }
          }
        }
      }
    } catch (_) {}
    return false;
  }

  function _isCookHydrationPluginEnabled() {
    return _isPluginEnabled('nutrition') && _isPluginEnabled('hydration');
  }

  function _isCategoryAllowed(cat, draft) {
    var key = _catKey(cat);
    if (key === 'Companion') {
      return _isPluginEnabled('adventureTeam') && _hasCompanionPet(draft);
    }
    if (key === 'Sleep' || key === 'Shelter') {
      return _isOvernightTrip(draft);
    }
    if (key === 'Cook & Hydration' || key === 'Cook' || key === 'Nutrition' || key === 'Hydration') {
      return _isCookHydrationPluginEnabled();
    }
    return true;
  }

  function _getGearItems() {
    if (typeof window === 'undefined') return [];
    var tripItems = [];
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList) && window.lastApiResult.totalList.length > 0) {
        tripItems = window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    try {
      if (!tripItems.length && window.GearRepository && typeof window.GearRepository.getAll === 'function') {
        var all = window.GearRepository.getAll();
        if (Array.isArray(all) && all.length > 0) tripItems = all.slice();
      }
    } catch (_) {}

    if (tripItems.length) return tripItems;

    return _getOwnedClosetItems();
  }

  // Ghost-packed items: recommendations the user packed DIRECTLY without
  // creating them in the closet first ("allow me to pack not-in-closet items"
  // — done for speed so the user isn't stuck). Persisted as a name → {cat,wt}
  // map so the row survives reloads (the weight widget warns about these).
  function _getGhostPacked() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_packed_missing');
      if (raw) {
        var g = JSON.parse(raw);
        if (g && typeof g === 'object') return g;
      }
    } catch (_) {}
    return {};
  }
  function _setGhostPacked(map) {
    try { window.localStorage.setItem('td_gear_packed_missing', JSON.stringify(map)); } catch (_) {}
  }

  // Weight overrides from the inline weight picker — name → grams. Applied
  // on every mount (mirrors the ghost map) so in-place weight edits survive
  // re-mounts without mutating the closet/trip source of truth.
  function _getWeightOverrides() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_pack_weight_overrides');
      if (raw) {
        var w = JSON.parse(raw);
        if (w && typeof w === 'object') return w;
      }
    } catch (_) {}
    return {};
  }
  function _setWeightOverrides(map) {
    try { window.localStorage.setItem('td_gear_pack_weight_overrides', JSON.stringify(map)); } catch (_) {}
  }

  // ── Closet-drift alert (returning to an Active Trip) ─────────────────
  // While a trip is active the user may edit the gear closet (change a
  // weight, add a lighter alternative, or finally add a ghost-packed item).
  // The next Active Trip mount surfaces that as toasts. Baseline snapshot
  // `td_gear_pack_snapshot` records, at capture time, every packed item's
  // closet weight + layer and the lightest closet alternative per layer;
  // the check compares the CURRENT closet and refreshes the baseline, so a
  // given change toasts exactly once.
  var GP_SNAPSHOT_KEY = 'td_gear_pack_snapshot';

  function _readPackSnapshot() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(GP_SNAPSHOT_KEY);
      if (!raw) return null;
      var snap = JSON.parse(raw);
      if (snap && typeof snap === 'object' && snap.items) return snap;
    } catch (_) {}
    return null;
  }

  function _writePackSnapshot(snap) {
    try { window.localStorage.setItem(GP_SNAPSHOT_KEY, JSON.stringify(snap)); } catch (_) {}
  }

  function _closetByName() {
    var owned = _getOwnedClosetItems();
    var byName = {};
    for (var i = 0; i < owned.length; i++) {
      var o = owned[i];
      var on = (o && (o.name || o.item)) || '';
      if (on) byName[on] = o;
    }
    return byName;
  }

  // Lightest owned item satisfying a layer (the engine's notion of the best
  // candidate for that requirement), excluding already-packed names.
  function _bestAltForLayer(owned, layerCls, excludeNames) {
    var best = null;
    for (var i = 0; i < owned.length; i++) {
      var o = owned[i];
      var on = (o && (o.name || o.item)) || '';
      if (!on || (excludeNames && excludeNames[on])) continue;
      if (!_satisfiesLayer(o, layerCls)) continue;
      var w = Number(o.weight || 0);
      if (w <= 0) continue;
      if (!best || w < best.wt) best = { name: on, wt: w };
    }
    return best;
  }

  // Set of currently packed item names (used to exclude packed items from
  // the "lightest alternative" scan).
  function _packedNameSet() {
    var packed = _getPackedState();
    var names = {};
    for (var pn0 in packed) {
      if (Object.prototype.hasOwnProperty.call(packed, pn0) && packed[pn0]) names[pn0] = true;
    }
    return names;
  }

  function _capturePackSnapshot() {
    var packed = _getPackedState();
    var owned = _getOwnedClosetItems();
    var byName = _closetByName();
    var exclude = _packedNameSet();
    var items = {}, layers = {}, alts = {}, layerSeen = {};
    for (var pn in packed) {
      if (!Object.prototype.hasOwnProperty.call(packed, pn) || !packed[pn]) continue;
      var ow = byName[pn];
      var lyr = ow ? (_layer(ow).cls || '') : '';
      items[pn] = ow ? Number(ow.weight || 0) : 0;
      layers[pn] = lyr;
      if (lyr && !layerSeen[lyr]) {
        layerSeen[lyr] = true;
        var alt = _bestAltForLayer(owned, lyr, exclude);
        alts[lyr] = alt ? { name: alt.name, wt: alt.wt } : null;
      }
    }
    _writePackSnapshot({ v: 1, ts: Date.now(), items: items, layers: layers, alts: alts });
  }

  // Returns { weight:[{name,oldWt,newWt}], fit:[{layer,layerLabel,alt,
  // altWt,packed,packedWt}], ghosts:[name] }. Refreshes the baseline after
  // the check so each change toasts exactly once.
  function gearPackCheckClosetDrift() {
    var drift = { weight: [], fit: [], ghosts: [] };
    try {
      var snap = _readPackSnapshot();
      var packed = _getPackedState();
      var owned = _getOwnedClosetItems();
      var byName = _closetByName();
      var exclude = _packedNameSet();

      if (snap && snap.items) {
        // 1) Weight edits on packed items (closet weight != packed-at weight).
        for (var pn in packed) {
          if (!Object.prototype.hasOwnProperty.call(packed, pn) || !packed[pn]) continue;
          if (!Object.prototype.hasOwnProperty.call(snap.items, pn)) continue;
          var cur = byName[pn];
          if (!cur) continue;
          var oldWt = Number(snap.items[pn] || 0);
          var newWt = Number(cur.weight || 0);
          if (oldWt > 0 && newWt > 0 && oldWt !== newWt) {
            drift.weight.push({ name: pn, oldWt: oldWt, newWt: newWt });
          }
        }
        // 2) Better (lighter) closet fit per packed layer — fires when the
        //    lightest alternative changed vs the baseline (new lighter item
        //    added, or the alternative's weight edited) AND it's lighter
        //    than the item currently packed for that layer.
        var snapAlts = snap.alts || {};
        for (var lc in snapAlts) {
          if (!Object.prototype.hasOwnProperty.call(snapAlts, lc)) continue;
          var before = snapAlts[lc];
          var best = _bestAltForLayer(owned, lc, exclude);
          if (!best) continue;
          var changed = !before || !before.name || before.name !== best.name || before.wt !== best.wt;
          if (!changed) continue;
          var packedName = '';
          var packedWt = 0;
          var snapLayers = snap.layers || {};
          for (var pn2 in snapLayers) {
            if (!Object.prototype.hasOwnProperty.call(snapLayers, pn2)) continue;
            if (snapLayers[pn2] === lc && packed[pn2]) { packedName = pn2; break; }
          }
          if (packedName) {
            var pw = byName[packedName];
            packedWt = pw ? Number(pw.weight || 0) : 0;
          }
          if (packedWt > 0 && best.wt < packedWt) {
            drift.fit.push({
              layer: lc,
              layerLabel: (LAYERS[lc] && LAYERS[lc].label) || lc,
              alt: best.name,
              altWt: best.wt,
              packed: packedName,
              packedWt: packedWt
            });
          }
        }
      }

      // 3) Ghost-packed items the user has since added to the closet.
      var ghosts = _getGhostPacked();
      for (var gn in ghosts) {
        if (Object.prototype.hasOwnProperty.call(ghosts, gn) && byName[gn]) drift.ghosts.push(gn);
      }
      if (drift.ghosts.length) {
        var remaining = {};
        for (var gn2 in ghosts) {
          if (Object.prototype.hasOwnProperty.call(ghosts, gn2) && !byName[gn2]) remaining[gn2] = ghosts[gn2];
        }
        _setGhostPacked(remaining);
      }
    } catch (_) {
      return { weight: [], fit: [], ghosts: [] };
    }
    // Always refresh the baseline (first visit seeds it silently; later
    // visits re-baseline after surfacing any drift).
    _capturePackSnapshot();
    return drift;
  }

  // "Nice toast" surfacing: per-drift toasts (capped at 3) + a summary
  // toast when more changes remain.
  function gearPackSurfaceDriftToasts(drift) {
    if (!drift || typeof window.globalShowToast !== 'function') return;
    var w = drift.weight || [], f = drift.fit || [], g = drift.ghosts || [];
    var total = w.length + f.length + g.length;
    if (!total) return;
    var shown = 0;
    for (var wi = 0; wi < w.length && shown < 3; wi++, shown++) {
      window.globalShowToast('\u2696\uFE0F Weight updated', {
        message: w[wi].name + ' now weighs ' + _fmtWt(w[wi].newWt) + ' in your closet (was ' + _fmtWt(w[wi].oldWt) + ')',
        variant: 'info'
      });
    }
    for (var fi = 0; fi < f.length && shown < 3; fi++, shown++) {
      window.globalShowToast('\uD83C\uDF90 Better fit found', {
        message: f[fi].alt + ' (' + _fmtWt(f[fi].altWt) + ') is a lighter ' + f[fi].layerLabel +
          ' than ' + f[fi].packed + ' (' + _fmtWt(f[fi].packedWt) + ')',
        variant: 'success'
      });
    }
    for (var gi = 0; gi < g.length && shown < 3; gi++, shown++) {
      window.globalShowToast('\uD83C\uDF90 Now in your closet', {
        message: g[gi] + ' was packed for speed and is now in your gear closet.',
        variant: 'success'
      });
    }
    if (total > shown) {
      var rest = total - shown;
      window.globalShowToast('\uD83E\uDDEA Gear closet changed', {
        message: rest + ' more item' + (rest === 1 ? '' : 's') + ' changed \u2014 review the Gear Pack.',
        variant: 'info'
      });
    }
  }

  function _getPackedState() {
    // Authoritative packed state is the LIVE checklist (td_gear_checklist) —
    // the checkbox toggles write here. The key's PRESENCE wins even when it
    // is '{}' (Clear packed), so a cleared checklist can't be resurrected by
    // the plan-time snapshot below. Checking it FIRST fixes the shadowing
    // bug where MissionPlanner's lastApiResult.packedItems (an array, even
    // when empty — always truthy) hid the user's real checklist, so toggles
    // never persisted across reloads (user report: can't pack items).
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
      if (raw !== null && raw !== undefined) {
        var packedLive = JSON.parse(raw);
        // Heal legacy ARRAY-shaped checklists (written by the old toggle when
        // it stringified a raw array — JSON.stringify drops string-keyed
        // props, so the new entry never persisted). Normalize to {name:true}
        // so renders + toggles behave; the next toggle writes a proper object.
        if (Array.isArray(packedLive)) {
          var packedLiveMap = {};
          for (var pli = 0; pli < packedLive.length; pli++) {
            if (packedLive[pli]) packedLiveMap[packedLive[pli]] = true;
          }
          return packedLiveMap;
        }
        if (packedLive && typeof packedLive === 'object') return packedLive;
      }
    } catch (_) {}
    // Plan-time snapshot fallback (MissionPlanner output) — only consulted
    // when the user has never touched the checklist in this context.
    try {
      if (window.lastApiResult && typeof window.lastApiResult.getPackedItems === 'function') {
        var packedFnResult = window.lastApiResult.getPackedItems();
        if (packedFnResult && typeof packedFnResult === 'object') return packedFnResult;
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && window.lastApiResult.packedItems) {
        var packedList = window.lastApiResult.packedItems;
        if (Array.isArray(packedList)) {
          // Normalize array-of-names to { name: true } so toggles and render
          // treat it uniformly (mutating a raw array never serialized the
          // new key into JSON).
          var packedLookup = {};
          for (var pki = 0; pki < packedList.length; pki++) {
            if (packedList[pki]) packedLookup[packedList[pki]] = true;
          }
          return packedLookup;
        }
        if (packedList && typeof packedList === 'object') return packedList;
      }
    } catch (_) {}
    return {};
  }

  // ── Weather context ──────────────────────────────────────────────────

  function _getWeather(draft) {
    var ctx = { dayTemp: '--', nightTemp: '--', wind: '--', precip: '--', sky: '⛅',
                tempHigh: null, tempLow: null, rain: null, hasLive: false,
                tripTempKnown: false };

    try {
      if (window.__tdWeatherService && typeof window.__tdWeatherService.getWeatherData === 'function') {
        var origin = (draft && draft.origin) || '';
        var src = (draft && draft.forecastSource) || 'live';
        var w = window.__tdWeatherService.getWeatherData(origin, false, src);
        if (w && w.current) {
          ctx.hasLive = true;
          var c = w.current;
          if (typeof c.temp === 'number') { ctx.tempHigh = c.temp; ctx.dayTemp = Math.round(c.temp) + '°C'; }
          if (typeof c.lo === 'number') { ctx.tempLow = c.lo; ctx.nightTemp = Math.round(c.lo) + '°C'; }
          if (typeof c.wind === 'number') ctx.wind = c.wind + ' km/h';
          if (typeof c.rain === 'number') { ctx.rain = c.rain; ctx.precip = c.rain + '%'; }
          if (w.icon) ctx.sky = w.icon;
          if (w.condition) ctx.sky = w.condition;
          if (w.daily && w.daily.length > 0) {
            var d0 = w.daily[0];
            if (d0.low != null) { ctx.tempLow = d0.low; ctx.nightTemp = Math.round(d0.low) + '°C'; }
            if (d0.high != null) { ctx.tempHigh = d0.high; ctx.dayTemp = Math.round(d0.high) + '°C'; }
          }
          ctx.tripTempKnown = true;
          return ctx;
        }
      }
    } catch (_) {}

    if (draft) {
      ctx.tripTempKnown = true;
      var intensity = draft.intensity || 'mod';
      ctx.tempHigh = draft.tempHigh ? parseFloat(draft.tempHigh) : (intensity === 'low' ? 21 : intensity === 'high' ? 10 : 15);
      ctx.tempLow = draft.tempLow ? parseFloat(draft.tempLow) : (intensity === 'low' ? 10 : intensity === 'high' ? 0 : 5);
      ctx.dayTemp = ctx.tempHigh + '°C';
      ctx.nightTemp = ctx.tempLow + '°C';
      ctx.wind = draft.windMax ? draft.windMax + ' km/h' : '--';
      ctx.rain = draft.precipChance ? parseFloat(draft.precipChance) : 0;
      ctx.precip = ctx.rain + '%';
      ctx.sky = draft.weatherCondition || '⛅';
    }
    return ctx;
  }

  // ── MUST / AUTO tagging heuristics ──────────────────────────────────

  function _tagItem(item, wxCtx) {
    var name = ((item && (item.name || item.item)) || '').toLowerCase();
    var cat = ((item && item.category) || '').toLowerCase();
    var tags = (item && item.tags) || [];
    if (!Array.isArray(tags) && typeof tags === 'string') tags = tags.split(',').map(function (s) { return s.trim().toLowerCase(); });

    // Respect pre-existing tags from gear data
    if (tags.indexOf('must-pack') >= 0 || tags.indexOf('must') >= 0) return 'must';
    if (tags.indexOf('auto-recommend') >= 0 || tags.indexOf('auto') >= 0) return 'auto';

    var tempLow = wxCtx.tempLow;
    var tempHigh = wxCtx.tempHigh;
    var rain = wxCtx.rain;

    // MUST: critical insulation for sub-freezing
    if (tempLow != null && tempLow <= 0) {
      if (name.indexOf('puffy') >= 0 || name.indexOf('down') >= 0 ||
          name.indexOf('insulated') >= 0 || name.indexOf('quilt') >= 0 ||
          name.indexOf('sleeping bag') >= 0 || name.indexOf('20') >= 0 ||
          name.indexOf('glove') >= 0 || name.indexOf('mitten') >= 0) return 'must';
      if (cat.indexOf('sleep') >= 0 && (name.indexOf('bag') >= 0 || name.indexOf('quilt') >= 0)) return 'must';
    }

    // MUST: extreme cold (below -5°C) — base layers critical
    if (tempLow != null && tempLow <= -5) {
      if (name.indexOf('base layer') >= 0 || name.indexOf('merino') >= 0 ||
          name.indexOf('thermal') >= 0 || name.indexOf('fleece') >= 0) return 'must';
    }

    // AUTO: precautionary shell if rain > 20%
    if (rain != null && rain > 20) {
      if (name.indexOf('shell') >= 0 || name.indexOf('rain') >= 0 ||
          name.indexOf('hardshell') >= 0 || name.indexOf('waterproof') >= 0) return 'auto';
    }

    // AUTO: microspikes if sub-freezing nights
    if (tempLow != null && tempLow <= 2) {
      if (name.indexOf('microspik') >= 0 || name.indexOf('crampon') >= 0) return 'auto';
    }

    // AUTO: sun hoody if hot
    if (tempHigh != null && tempHigh >= 28) {
      if (name.indexOf('sun hoody') >= 0 || name.indexOf('sun hat') >= 0) return 'auto';
    }

    // Best-for recommendation — shared engine with the Gear Optimizer: an
    // item whose rated conditions (bestForTemp × bestForActivity) fit the
    // trip's temperature band × activity gets the RECOMMENDED badge. The SAME
    // item the optimizer shows at that band + activity row. Runs only when
    // the trip has real temperature context (live weather or a designed
    // draft) — never the bare defaults.
    if (wxCtx && wxCtx.tripTempKnown) {
      var gk = _gk();
      if (gk && typeof gk.matchForBandActivity === 'function') {
        var fitBand = tempHigh != null ? gk.bandForTemp(tempHigh)
          : (tempLow != null ? gk.bandForTemp(tempLow) : null);
        if (fitBand) {
          var fitAct = _tripActivityKey();
          if (gk.matchForBandActivity(item, fitBand, fitAct)) return 'auto';
        }
      }
    }

    return null;
  }

  // ── Item thumbnail mapping ──────────────────────────────────────────

  var THUMBS = {
    'sun hoody': '👕', 'shirt': '👕', 'base layer': '👕', 'merino': '👕',
    'puffy': '🧥', 'jacket': '🧥', 'insulated': '🧥', 'down': '🧥', 'fleece': '🧥',
    'shell': '🧥', 'rain': '🧥', 'hardshell': '🧥',
    'pants': '👖', 'hiking pants': '👖', 'bottom': '👖', 'leggings': '👖', 'shorts': '🩳',
    'microspikes': '🧊', 'crampons': '🧊',
    'socks': '🧦', 'merino socks': '🧦',
    'shoes': '🥾', 'boots': '🥾', 'trail': '🥾',
    'gloves': '🧤', 'mittens': '🧤',
    'hat': '🧢', 'beanie': '🧢', 'buff': '🧢',
    'sleeping pad': '🛌', 'neoair': '🛌', 'xlite': '🛌', 'xtherm': '🛌',
    'quilt': '🛌', 'sleeping bag': '🛌', 'aegismax': '🛌',
    'tent': '⛺', 'shelter': '⛺', 'tarptent': '⛺', 'tarp': '⛺', 'bivy': '⛺',
    'stake': '📍', 'groundhog': '📍', 'groundsheet': '📐', 'polycro': '📐',
    'stove': '🔥', 'pot': '🍳', 'cook': '🍳',
    'water filter': '💧', 'sawyer': '💧', 'hydration': '💧',
    'pack': '🎒', 'backpack': '🎒',
    'headlamp': '🔦', 'first aid': '🩹', 'knife': '🔪', 'trekking pole': '🥢',
    'pillow': '🛏️', 'sunglasses': '🕶️', 'battery': '🔋', 'food': '🍫',
  };

  function _thumb(item) {
    var name = ((item && (item.name || item.item)) || '').toLowerCase();
    for (var k in THUMBS) { if (name.indexOf(k) >= 0) return THUMBS[k]; }
    var cat = ((item && item.category) || '').toLowerCase();
    if (cat.indexOf('clothing') >= 0) return '👕';
    if (cat.indexOf('sleep') >= 0) return '🛌';
    if (cat.indexOf('shelter') >= 0) return '⛺';
    if (cat.indexOf('cook') >= 0) return '🍳';
    return '📦';
  }

  // ── Layer strip color ───────────────────────────────────────────────

  var LAYERS = {
    active:       { cls: 'active',      label: 'Active layer · Baselayer',        color: '#fdba74' },
    insulation:   { cls: 'insulation',  label: 'Insulation layer · Static',       color: '#fca5a5' },
    shell:        { cls: 'shell',       label: 'Shell layer · Weather protection', color: '#93c5fd' },
    bottom:       { cls: 'bottom',      label: 'Bottom layer · Legs',             color: '#6ee7b7' },
    socks:        { cls: 'socks',       label: 'Socks · Feet',                    color: '#c4b5fd' },
    shoes:        { cls: 'shoes',       label: 'Footwear · Traction',             color: '#fcd34d' },
    gloves:       { cls: 'gloves',      label: 'Gloves · Hands',                  color: '#fda4af' },
    pad:          { cls: 'pad',         label: 'Sleep pad · Insulation',          color: '#67e8f9' },
    bag:          { cls: 'bag',         label: 'Sleeping bag · Warmth',           color: '#fdba74' },
    tent:         { cls: 'tent',        label: 'Shelter · Tent',                  color: '#d8b4fe' },
    accessory:    { cls: 'accessory',   label: 'Accessory · Detail',              color: '#7dd3fc' },
    carry:        { cls: 'carry',       label: 'Pack · Carry system',             color: '#86efac' },
  };

  function _layer(item) {
    var name = ((item && (item.name || item.item)) || '').toLowerCase();
    if (name.indexOf('pad') >= 0 || name.indexOf('xlite') >= 0 || name.indexOf('neoair') >= 0) return LAYERS.pad;
    if (name.indexOf('quilt') >= 0 || name.indexOf('sleeping bag') >= 0 || name.indexOf('aegismax') >= 0) return LAYERS.bag;
    if (name.indexOf('tent') >= 0 || name.indexOf('shelter') >= 0 || name.indexOf('tarp') >= 0 || name.indexOf('bivy') >= 0) return LAYERS.tent;
    if (name.indexOf('sun hoody') >= 0 || name.indexOf('base') >= 0 || name.indexOf('merino') >= 0) return LAYERS.active;
    if (name.indexOf('puffy') >= 0 || name.indexOf('down') >= 0 || name.indexOf('insulated') >= 0 || name.indexOf('fleece') >= 0) return LAYERS.insulation;
    if (name.indexOf('shell') >= 0 || name.indexOf('rain') >= 0 || name.indexOf('hardshell') >= 0) return LAYERS.shell;
    if (name.indexOf('pants') >= 0 || name.indexOf('bottom') >= 0 || name.indexOf('short') >= 0) return LAYERS.bottom;
    if (name.indexOf('sock') >= 0) return LAYERS.socks;
    if (name.indexOf('shoe') >= 0 || name.indexOf('boot') >= 0 || name.indexOf('microspik') >= 0) return LAYERS.shoes;
    if (name.indexOf('glove') >= 0 || name.indexOf('mitten') >= 0) return LAYERS.gloves;
    if (name.indexOf('stake') >= 0 || name.indexOf('groundsheet') >= 0 || name.indexOf('polycro') >= 0) return LAYERS.accessory;
    if (name.indexOf('pack') >= 0 || name.indexOf('backpack') >= 0) return LAYERS.carry;
    return LAYERS.accessory;
  }

  // Typical weights + on-body status for MISSING mandatory recommendations:
  // the item isn't in the closet yet, so there is no real data — show an
  // honest "~N g" estimate and whether the layer is worn or carried so the
  // missing row reads like a real pack row (user report: missing rows showed
  // neither grams nor worn/carry).
  var TYPICAL_LAYER_WEIGHTS = {
    active: 150, bottom: 280, shoes: 350, socks: 45, gloves: 55,
    insulation: 350, shell: 300, pad: 450, bag: 700, tent: 1100, accessory: 60
  };
  var WORN_LAYER_CLS = { active: 1, bottom: 1, shoes: 1, socks: 1, gloves: 1, insulation: 1, shell: 1, accessory: 1 };

  function _typicalWeight(item) {
    var cls = (item && item._layer && item._layer.cls) || '';
    return TYPICAL_LAYER_WEIGHTS[cls] || 0;
  }

  // Does an owned closet item satisfy a mandatory layer recommendation? Mirrors
  // the same name/layer heuristics _detectMissingMandatory uses so "in closet"
  // matches agree with the requirement checks (user report: a valid t-shirt in
  // the closet was still flagged NOT IN CLOSET).
  // `band` (optional band rank, see BAND_RANK in _detectMissingMandatory) makes
  // the accessory match band-aware: sub-freezing (rank ≤ 1) needs a WARM hat —
  // a sun cap is NOT a warm beanie — while milder bands accept any headwear
  // (sun cap / buff / beanie), so a warm-band "Sun Hat / Cap" requirement is
  // satisfied by an owned Running Cap. When no band is passed (the closet-
  // drift snapshot scans), the strict warm-hat match is kept as the
  // conservative default.
  function _satisfiesLayer(it, cls, band) {
    if (!it) return false;
    var nm = ((it.name || it.item || '') + ' ' + (it.category || '')).toLowerCase();
    var lyr = _layer(it);
    // NOTE: stricter than the flag loop's heuristics on purpose — this match
    // surfaces a CONCRETE item as the answer to a requirement, so bare 'base'
    // ('tent base plate') and bare 'hat' ('sun hat') must not match. Keep this
    // in lockstep with the requirement checks in _detectMissingMandatory.
    if (cls === 'active') return lyr.cls === 'active' || nm.indexOf('shirt') >= 0 || nm.indexOf('hoody') >= 0 || nm.indexOf('base layer') >= 0 || nm.indexOf('baselayer') >= 0 || nm.indexOf('base-layer') >= 0 || nm.indexOf('merino') >= 0;
    if (cls === 'bottom') return lyr.cls === 'bottom' || nm.indexOf('pant') >= 0 || nm.indexOf('short') >= 0 || nm.indexOf('legging') >= 0 || nm.indexOf('trouser') >= 0;
    if (cls === 'shoes') return lyr.cls === 'shoes' || nm.indexOf('shoe') >= 0 || nm.indexOf('boot') >= 0 || nm.indexOf('runner') >= 0;
    if (cls === 'socks') return lyr.cls === 'socks' || nm.indexOf('sock') >= 0;
    if (cls === 'gloves') return lyr.cls === 'gloves' || nm.indexOf('glove') >= 0 || nm.indexOf('mitten') >= 0 || nm.indexOf('mitt') >= 0;
    if (cls === 'insulation') return lyr.cls === 'insulation' || nm.indexOf('puffy') >= 0 || nm.indexOf('down') >= 0 || nm.indexOf('fleece') >= 0;
    if (cls === 'shell') return lyr.cls === 'shell' || nm.indexOf('shell') >= 0 || nm.indexOf('rain') >= 0 || nm.indexOf('waterproof') >= 0;
    if (cls === 'pad') return lyr.cls === 'pad' || nm.indexOf('pad') >= 0 || nm.indexOf('mat') >= 0 || nm.indexOf('xlite') >= 0 || nm.indexOf('xtherm') >= 0;
    if (cls === 'bag') return lyr.cls === 'bag' || nm.indexOf('quilt') >= 0 || nm.indexOf('sleeping bag') >= 0;
    if (cls === 'tent') return lyr.cls === 'tent' || nm.indexOf('tent') >= 0 || nm.indexOf('tarp') >= 0 || nm.indexOf('bivy') >= 0 || nm.indexOf('shelter') >= 0;
    // Headwear classification is band-aware (see the band param doc above).
    // A sun cap is NOT a warm beanie — see the 'Sun hat does NOT satisfy the
    // beanie recommendation' test — so sub-freezing stays strict, but a warm
    // band's Sun Hat / Cap requirement accepts any owned headwear.
    if (cls === 'accessory') {
      if (lyr.cls !== 'accessory') return false;
      var isWarmHat = nm.indexOf('beanie') >= 0 || nm.indexOf('warm hat') >= 0 || nm.indexOf('toque') >= 0 || nm.indexOf('thermal hat') >= 0 || nm.indexOf('knit hat') >= 0 || nm.indexOf('winter hat') >= 0;
      if (band == null || band <= 1) return isWarmHat;
      return isWarmHat || nm.indexOf('sun hat') >= 0 || nm.indexOf('cap') >= 0 || nm.indexOf('buff') >= 0 || nm.indexOf('neck gaiter') >= 0;
    }
    return false;
  }

  // ── Category labels + icons (canonical GearTaxonomy) ──────────────
  // Single source of truth is src/services/GearTaxonomy.mjs, exposed to this
  // window-attached widget through the `window.GearTaxonomy` bridge (the
  // widget cannot `import` — the test contract asserts no import statements,
  // and classic surfaces reach it the same way). The bridge is loaded in the
  // shell module block before this widget mounts. `_tax()` returns the bridge
  // or null; when null (a test sandbox that has not injected the taxonomy, or
  // a failed load) the helpers degrade to a raw-label pass-through so the
  // widget never throws — the real enum is NOT duplicated here.
  function _tax() {
    try { return (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { return null; }
  }

  // GearKit — canonical gear recommendation vocabulary (src/services/GearKit.mjs)
  // shared with the Gear Optimizer: same temperature bands + grading, same
  // best-for matcher, same SUGGEST catalog, same weight formatting. The shell
  // module block imports it (side-effect) before this widget mounts; `_gk()`
  // returns the bridge or null so the widget degrades instead of throwing
  // (same contract as `_tax()` — the real vocabulary is NOT duplicated here).
  function _gk() {
    try { return (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null; } catch (_) { return null; }
  }

  // Clothing layer → taxonomy subcategory for the create-dialog prefill —
  // the same vocabulary the Gear Optimizer's LAYER_COLS uses, so "Add to
  // Closet" opens the dialog on the right subcategory row (e.g. a bottom
  // suggestion lands on 'Bottoms').
  var GP_LAYER_SUB = {
    active: 'Active Layer', static: 'Camp Layer', shell: 'Shell', bottom: 'Bottoms',
    socks: 'Socks', shoes: 'Shoes', gloves: 'Gloves', acc: 'Accessories',
    pad: 'Pad', bag: 'Bag', tent: 'Tent', tarp: 'Tarp', bivy: 'Bivy'
  };

  // Match a missing-row recommendation to its GearKit SUGGEST entry (exact
  // name, or catalog name as a prefix — the pack's rows like 'Trail Pants /
  // Shorts' are the catalog's own picks, a couple carry extra words e.g.
  // 'Rain Shell (Waterproof Jacket)'). Returns null for rows with no catalog
  // pick so the create dialog falls back to name + category only.
  function _suggestForName(name) {
    var gk = _gk();
    if (!gk || !gk.SUGGEST) return null;
    for (var c in gk.SUGGEST) {
      if (!Object.prototype.hasOwnProperty.call(gk.SUGGEST, c)) continue;
      var list = gk.SUGGEST[c];
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (e && e.name && (e.name === name || name.indexOf(e.name) === 0)) return e;
      }
    }
    return null;
  }

  // The trip's activity (draft → shared activity id) or 'any' when the draft
  // doesn't carry one — used to match the same best-for conditions the Gear
  // Optimizer's activity rows use.
  function _tripActivityKey() {
    var gk = _gk();
    try {
      var draft = _readDraft();
      var act = draft && draft.activity;
      if (act && gk) return gk.normActivityId(act);
      if (act) return String(act).toLowerCase();
    } catch (_) {}
    return 'any';
  }

  function _getWornState() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_worn_state');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  function _catKey(cat) {
    var tx = _tax();
    if (tx) return tx.normalizeCategory(cat);
    var raw = String(cat || '').trim();
    return raw || 'Other';
  }
  // Resolve an item's category (Sleep→Shelter reclassification included).
  function _catOfItem(item) {
    var tx = _tax();
    if (tx) return tx.resolveCategory(item);
    return String((item && item.category) || '').trim() || 'Other';
  }

  // Insert an entry at the START of its category so a packed ghost lands
  // where its missing row rendered (missing rows render first in the
  // category) instead of jumping to the end of the list (user: "packing a
  // not-in-closet element changes the order — don't"). Category matching
  // mirrors the categorize pass (_catOfItem).
  function _insertAtCategoryStart(list, entry, cat) {
    var key = _catKey(cat || 'Essentials');
    for (var ci = 0; ci < list.length; ci++) {
      var cit = list[ci];
      if (!cit || !cit.category) continue;
      if (_catOfItem(cit) === key) {
        list.splice(ci, 0, entry);
        return;
      }
    }
    list.push(entry);
  }

  function _insertAtCategorySub(list, entry, cat, sub) {
    var key = _catKey(cat || 'Essentials');
    var subLower = (sub || '').toLowerCase().trim();
    var lastSubIdx = -1;
    var firstCatIdx = -1;
    for (var ci = 0; ci < list.length; ci++) {
      var cit = list[ci];
      if (!cit || !cit.category) continue;
      if (_catOfItem(cit) === key) {
        if (firstCatIdx === -1) firstCatIdx = ci;
        var cSub = _subCaption(cit) || (cit.subcategory ? String(cit.subcategory) : '');
        if (subLower && cSub && (cSub.toLowerCase().indexOf(subLower) >= 0 || subLower.indexOf(cSub.toLowerCase()) >= 0)) {
          lastSubIdx = ci;
        }
      }
    }
    if (lastSubIdx !== -1) {
      list.splice(lastSubIdx + 1, 0, entry);
      return;
    }
    if (firstCatIdx !== -1) {
      list.splice(firstCatIdx, 0, entry);
      return;
    }
    list.push(entry);
  }
  function _catLabel(cat) {
    var tx = _tax();
    if (tx) return tx.label(cat);
    return String(cat || '');
  }
  function _catIcon(cat) {
    var tx = _tax();
    if (tx) return tx.icon(cat);
    return '📦';
  }
  function _catColor(cat) {
    var tx = _tax();
    if (tx) return tx.color(cat);
    return '#94a3b8';
  }

  // Subcategory caption for item rows (user: the gp-sub line showed the
  // layer heuristic label like 'Accessory · Detail' instead of the item's
  // actual taxonomy). Stored subcategory tokens are display-form
  // ('Clothing 🧥>Active Layer' — parent label > sub label, ';'-joined for
  // multiple, or an array). Returns the sub-parts of every token (';'-split,
  // deduped, joined with ' · ' — e.g. 'Active Layer'), or '' when the item
  // has no subcategory so the caller can fall back to the layer label. The
  // category name is NOT included: the group header already labels it, so a
  // sub of 'Clothing · Active Layer' would just repeat the header (user:
  // "the sub labels shouldn't show the category"). Never returns user text
  // unescaped — callers _esc() the result.
  function _subCaption(item) {
    if (!item) return '';
    var raw = item.subcategory;
    var tokens = Array.isArray(raw)
      ? raw.map(function (s) { return String(s).trim(); }).filter(Boolean)
      : (typeof raw === 'string' && raw.trim()
          ? raw.split(';').map(function (s) { return String(s).trim(); }).filter(Boolean)
          : []);
    if (!tokens.length) return '';
    var subs = [];
    for (var ti = 0; ti < tokens.length; ti++) {
      var parts = String(tokens[ti]).split('>');
      // Skip parent-only tokens (no '>' separator) so a bare 'Clothing 🧥'
      // never produces a duplicated 'Clothing · Clothing 🧥' caption — same
      // rule GearClosetPanel._subCatIcon uses for icon lookups.
      if (parts.length < 2) continue;
      var sub = parts[parts.length - 1].trim();
      if (sub && subs.indexOf(sub) === -1) subs.push(sub);
    }
    if (!subs.length) return '';
    return subs.join(' · ');
  }

  // Canonical weight-type resolver (gear closet semantics). The same flag
  // lives in three representations across the app:
  //   1. weightType STRING ('worn'/'carry'/'consumable') — trip-designer items
  //   2. markedAsWeightType NUMBER (0 = base, 1 = worn, 2 = consumable) —
  //      closet items (GearClosetPanel + server normalizeSheetWeightType)
  //   3. isWorn / isConsumable BOOLEANS — MissionPlanner plan output
  // Normalize all three so numeric 1 / isWorn read as worn here instead of
  // being lumped into carry (user request: align with the Gear Closet).
  function _wtType(item) {
    var t = ((item && (item.weightType || item.markedAsWeightType)) || '').toString().toLowerCase();
    if (t === '1') return 'worn';
    if (t === '2') return 'consumable';
    if (t) return t;
    if (item && item.isWorn === true) return 'worn';
    if (item && item.isConsumable === true) return 'consumable';
    return '';
  }

  // ── Build HTML ──────────────────────────────────────────────────────

  // One-line summary for the collapsed forecast header — keeps the essentials
  // visible (temps, precip, wind) without the 5-pill grid.
  function _forecastSummary(ctx) {
    var parts = [];
    if (ctx && ctx.dayTemp) parts.push('&#9650; ' + _esc(ctx.dayTemp));
    if (ctx && ctx.nightTemp) parts.push('&#9660; ' + _esc(ctx.nightTemp));
    if (ctx && ctx.precip) parts.push('&#127783; ' + _esc(ctx.precip));
    if (ctx && ctx.wind) parts.push('&#128168; ' + _esc(ctx.wind));
    return parts.length ? parts.join(' &middot; ') : 'Forecast';
  }

  function _forecastPills(ctx) {
    var nc = '', pv = ctx.nightTemp, pn = parseFloat(pv);
    if (!isNaN(pn) && pn < 0) nc = ' gp-fc-cold';
    var pc = '', pp = ctx.precip, ppn = parseFloat(pp);
    if (!isNaN(ppn) && ppn > 30) pc = ' gp-fc-wet';

    return '<div class="gp-fc-strip">' +
      '<div class="gp-fc-pill"><span class="gp-fc-l">&#9650; Max Temp</span><span class="gp-fc-v">' + _esc(ctx.dayTemp) + '</span></div>' +
      '<div class="gp-fc-pill"><span class="gp-fc-l">&#9660; Min Temp</span><span class="gp-fc-v' + nc + '">' + _esc(ctx.nightTemp) + '</span></div>' +
      '<div class="gp-fc-pill"><span class="gp-fc-l">&#128168; Wind</span><span class="gp-fc-v">' + _esc(ctx.wind) + '</span></div>' +
      '<div class="gp-fc-pill"><span class="gp-fc-l">&#127783; Precip</span><span class="gp-fc-v' + pc + '">' + _esc(ctx.precip) + '</span></div>' +
      '<div class="gp-fc-pill"><span class="gp-fc-l">&#9925; Sky</span><span class="gp-fc-v">' + _esc(ctx.sky) + '</span></div>' +
      '</div>';
  }

  // Missing-mandatory detection — band-scaled, shared GearKit model.
  // WHAT is required comes from GearKit.requiredLayers('Clothing', band) —
  // the exact band-scaled coverage model the Gear Optimizer matrix renders
  // (base active+bottom+acc always — sun hat when hot, beanie/buff when
  // cold; shoes from 12–15°C down; thin gloves from 8–12°C down; socks from
  // 5–8°C; shell+static from 0–2°C) — plus the same rain override the
  // optimizer applies (wet forces the shell; wet + cold also gloves/acc).
  // Whether the user HAS a layer stays name-based
  // (`_layer`/`_satisfiesLayer`): name matching is how we recognize items
  // that were never subcategorized, so it lives here, not in GearKit.
  function _detectMissingMandatory(allItems, wxCtx, draft) {
    var hasActive = false;
    var hasBottom = false;
    var hasShoes = false;
    var hasSocks = false;
    var hasGloves = false;
    var hasWarmHat = false; // beanie/toque/knit hat — required at sub-freezing
    var hasAcc = false;     // any headwear incl. sun cap/buff — counts when milder
    var hasInsulation = false;
    var hasShell = false;
    var hasPad = false;
    var hasBag = false;
    var hasTent = false;

    var hasSleepContext = false;
    var hasShelterContext = false;

    for (var i = 0; i < allItems.length; i++) {
      var it = allItems[i];
      if (!it) continue;
      var nm = ((it.name || it.item || '') + ' ' + (it.category || '')).toLowerCase();
      var lyr = _layer(it);

      if (lyr.cls === 'active' || nm.indexOf('shirt') >= 0 || nm.indexOf('hoody') >= 0 || nm.indexOf('base') >= 0 || nm.indexOf('merino') >= 0) hasActive = true;
      if (lyr.cls === 'bottom' || nm.indexOf('pant') >= 0 || nm.indexOf('short') >= 0 || nm.indexOf('legging') >= 0 || nm.indexOf('trouser') >= 0) hasBottom = true;
      if (lyr.cls === 'shoes' || nm.indexOf('shoe') >= 0 || nm.indexOf('boot') >= 0 || nm.indexOf('runner') >= 0) hasShoes = true;
      if (lyr.cls === 'socks' || nm.indexOf('sock') >= 0) hasSocks = true;
      if (lyr.cls === 'gloves' || nm.indexOf('glove') >= 0 || nm.indexOf('mitten') >= 0 || nm.indexOf('mitt') >= 0) hasGloves = true;
      var warmHat = nm.indexOf('beanie') >= 0 || nm.indexOf('warm hat') >= 0 || nm.indexOf('toque') >= 0 || nm.indexOf('thermal hat') >= 0 || nm.indexOf('knit hat') >= 0 || nm.indexOf('winter hat') >= 0;
      if (warmHat || nm.indexOf('sun hat') >= 0 || nm.indexOf('buff') >= 0 || /\bcap\b/.test(nm)) hasAcc = true;
      if (warmHat) hasWarmHat = true;
      if (lyr.cls === 'insulation' || nm.indexOf('puffy') >= 0 || nm.indexOf('down') >= 0 || nm.indexOf('fleece') >= 0) hasInsulation = true;
      if (lyr.cls === 'shell' || nm.indexOf('shell') >= 0 || nm.indexOf('rain') >= 0 || nm.indexOf('waterproof') >= 0) hasShell = true;
      if (lyr.cls === 'pad' || nm.indexOf('pad') >= 0 || nm.indexOf('mat') >= 0 || nm.indexOf('xlite') >= 0 || nm.indexOf('xtherm') >= 0) { hasPad = true; hasSleepContext = true; }
      if (lyr.cls === 'bag' || nm.indexOf('quilt') >= 0 || nm.indexOf('sleeping bag') >= 0) { hasBag = true; hasSleepContext = true; }
      if (lyr.cls === 'tent' || nm.indexOf('tent') >= 0 || nm.indexOf('tarp') >= 0 || nm.indexOf('bivy') >= 0 || nm.indexOf('shelter') >= 0) { hasTent = true; hasShelterContext = true; }
      if (nm.indexOf('sleep') >= 0) hasSleepContext = true;
      if (nm.indexOf('shelter') >= 0) hasShelterContext = true;
    }

    var tempLow = wxCtx && wxCtx.tempLow != null ? wxCtx.tempLow : null;
    var tempHigh = wxCtx && wxCtx.tempHigh != null ? wxCtx.tempHigh : null;
    var isCold = tempLow != null && tempLow <= 5;
    var isWet = (wxCtx && wxCtx.rain != null && wxCtx.rain > 20) || (tempLow != null && tempLow <= 8 && wxCtx && wxCtx.rain != null && wxCtx.rain > 10);

    // ── Shared band-scaled requirement set (GearKit) ────────────────────
    // The trip's coldest temp maps onto the matrix row: bandForTemp(5) ===
    // 'range2_5' → the SAME required set the optimizer's 2–5°C column shows.
    // Unknown temps → warm default (base layers only).
    var BAND_RANK = { 'lt0': 0, 'range0_2': 1, 'range2_5': 2, 'range5_8': 3, 'range8_12': 4, 'range12_15': 5, 'range15_18': 6, 'gt18': 7 };
    var reqSet = [];
    var rank = 7;
    var gk = _gk();
    if (gk && typeof gk.requiredLayers === 'function' && typeof gk.bandForTemp === 'function') {
      var bandKey = gk.bandForTemp(tempLow != null ? tempLow : (tempHigh != null ? tempHigh : 18));
      rank = BAND_RANK[bandKey] != null ? BAND_RANK[bandKey] : 7;
      var spec = gk.requiredLayers('Clothing', bandKey);
      reqSet = spec.req.slice();
      // Rain override — same as the optimizer's _requiredLayers: wet forces
      // the shell; wet + cold (≤ 2–5°C band) also gloves + acc.
      if (isWet) {
        if (reqSet.indexOf('shell') === -1) reqSet.push('shell');
        if (rank <= 2) {
          if (reqSet.indexOf('gloves') === -1) reqSet.push('gloves');
          if (reqSet.indexOf('acc') === -1) reqSet.push('acc');
        }
      }
    } else {
      // Degrade (no GearKit — early boot / exotic test): old always-on base
      // + wet shell, so the pack still flags the essentials it always did.
      reqSet = ['active', 'bottom', 'shoes'];
      if (isWet && reqSet.indexOf('shell') === -1) reqSet.push('shell');
    }

    var missing = [];

    function pushIfMissing(layerKey, row) {
      if (reqSet.indexOf(layerKey) === -1) return;
      if (layerKey === 'active' && hasActive) return;
      if (layerKey === 'bottom' && hasBottom) return;
      if (layerKey === 'shoes' && hasShoes) return;
      if (layerKey === 'socks' && hasSocks) return;
      if (layerKey === 'gloves' && hasGloves) return;
      // Band-aware headwear: sub-freezing needs a WARM hat (a sun cap won't
      // do at -2°C); milder bands accept any headwear (sun cap / buff).
      if (layerKey === 'acc' && (rank <= 1 ? hasWarmHat : hasAcc)) return;
      if (layerKey === 'static' && hasInsulation) return;
      if (layerKey === 'shell' && hasShell) return;
      missing.push(row);
    }

    // ── 🧥 CLOTHING CATEGORY ──────────────────────────────────────────
    // Row order follows the shared LAYER_SETS order (active, bottom, shoes,
    // socks, shell, static, gloves, acc) — the same order the optimizer's
    // coverage row lists them.
    pushIfMissing('active', {
      _name: 'Active Baselayer / Sun Hoody',
      name: 'Active Baselayer / Sun Hoody',
      category: 'Clothing',
      _reason: 'Mandatory Essential · You need to wear this',
      _isMissing: true,
      _thumb: '👕',
      _layer: LAYERS.active
    });
    pushIfMissing('bottom', {
      _name: 'Hiking Pants / Shorts',
      name: 'Hiking Pants / Shorts',
      category: 'Clothing',
      _reason: 'Mandatory Essential · Bottom layer required on body',
      _isMissing: true,
      _thumb: '👖',
      _layer: LAYERS.bottom
    });
    pushIfMissing('shoes', {
      _name: 'Trail Running Shoes / Boots',
      name: 'Trail Running Shoes / Boots',
      category: 'Clothing',
      _reason: 'Mandatory Essential · Trail traction & foot protection',
      _isMissing: true,
      _thumb: '🥾',
      _layer: LAYERS.shoes
    });
    pushIfMissing('socks', {
      _name: 'Merino Wool Hiking Socks',
      name: 'Merino Wool Hiking Socks',
      category: 'Clothing',
      _reason: (isCold ? 'Winter Essential' : 'Trail Essential') + ' · Thermal foot insulation & blister defense',
      _isMissing: true,
      _thumb: '🧦',
      _layer: LAYERS.socks
    });
    pushIfMissing('shell', {
      _name: 'Rain Shell (Waterproof Jacket)',
      name: 'Rain Shell (Waterproof Jacket)',
      category: 'Clothing',
      _reason: 'Weather Precaution · Rain chance ' + (wxCtx.precip || '--') + ' protection',
      _isMissing: true,
      _thumb: '🧥',
      _layer: LAYERS.shell
    });
    pushIfMissing('static', {
      _name: 'Insulation Layer (Puffy / Down Jacket)',
      name: 'Insulation Layer (Puffy / Down Jacket)',
      category: 'Clothing',
      _reason: 'Static Warmth Critical · Required for low temps (' + (wxCtx.nightTemp || '--') + ')',
      _isMissing: true,
      _thumb: '🧥',
      _layer: LAYERS.insulation
    });
    // Gloves + acc rows are band-aware: a warm trip needs a sun cap, a mild
    // one light gloves + buff, a freezing one insulated gloves + beanie —
    // the same picks the optimizer's SUGGEST catalog shows for the band.
    var glovesRow = { category: 'Clothing', _isMissing: true, _thumb: '🧤', _layer: LAYERS.gloves };
    if (rank >= 2) {
      glovesRow._name = 'Light Gloves / Liners';
      glovesRow.name = 'Light Gloves / Liners';
      glovesRow._reason = 'Trail Essential · Hand warmth & wind protection';
    } else {
      glovesRow._name = 'Thermal Gloves / Wind Mitts';
      glovesRow.name = 'Thermal Gloves / Wind Mitts';
      glovesRow._reason = 'Sub-Zero Safety · Hand frostbite protection for ' + (wxCtx.nightTemp || '--');
    }
    pushIfMissing('gloves', glovesRow);
    var accRow = { category: 'Clothing', _isMissing: true, _thumb: '🧢', _layer: LAYERS.accessory };
    if (rank >= 5) {
      accRow._name = 'Sun Hat / Cap';
      accRow.name = 'Sun Hat / Cap';
      accRow._reason = 'Sun Protection · UV protection for head & eyes';
    } else if (rank >= 3) {
      accRow._name = 'Buff / Neck Gaiter';
      accRow.name = 'Buff / Neck Gaiter';
      accRow._reason = 'Head Protection · wind & sun coverage';
    } else {
      accRow._name = 'Warm Beanie / Thermal Toque';
      accRow.name = 'Warm Beanie / Thermal Toque';
      accRow._reason = 'Cold Weather Safety · Head heat loss prevention for ' + (wxCtx.nightTemp || '--');
    }
    pushIfMissing('acc', accRow);

    // ── 🛌 SLEEP SYSTEM CATEGORY (If overnight/sleep gear present) ──────
    // Pad + bag are the shared Sleep base (required at every band); the tent
    // comes from the Shelter anyOf group (tent/tarp/bivy). Gated exactly as
    // before — only when the trip is overnight AND sleep/shelter context is
    // actually present.
    if (_isCategoryAllowed('Sleep', draft) && (hasSleepContext || hasShelterContext)) {
      var needPad = true;
      var needBag = true;
      var needTent = true;
      if (gk && typeof gk.requiredLayers === 'function') {
        var sleepSpec = gk.requiredLayers('Sleep', 'gt18');
        needPad = sleepSpec.req.indexOf('pad') !== -1;
        needBag = sleepSpec.req.indexOf('bag') !== -1;
        var shelterSpec = gk.requiredLayers('Shelter', 'gt18');
        needTent = !!(shelterSpec.anyOf && shelterSpec.anyOf[0] && shelterSpec.anyOf[0].indexOf('tent') !== -1);
      }
      if (needPad && !hasPad) {
        missing.push({
          _name: 'Insulated Sleeping Pad',
          name: 'Insulated Sleeping Pad',
          category: 'Sleep',
          _reason: 'Thermal Safety · Ground R-value insulation (ground draws 80% body heat)',
          _isMissing: true,
          _thumb: '🛌',
          _layer: LAYERS.pad
        });
      }
      if (needBag && !hasBag) {
        missing.push({
          _name: 'Sleeping Bag / Down Quilt',
          name: 'Sleeping Bag / Down Quilt',
          category: 'Sleep',
          _reason: 'Overnight Essential · Thermal sleep envelope for ' + (wxCtx.nightTemp || '--'),
          _isMissing: true,
          _thumb: '🛌',
          _layer: LAYERS.bag
        });
      }
      if (needTent && !hasTent) {
        missing.push({
          _name: 'Ultralight Shelter / Tent / Tarp',
          name: 'Ultralight Shelter / Tent / Tarp',
          category: 'Sleep',
          _reason: 'Overnight Essential · Wind, condensation & weather protection',
          _isMissing: true,
          _thumb: '⛺',
          _layer: LAYERS.tent
        });
      }
    }

    // A recommendation is only truly "NOT IN CLOSET" when the user owns NO
    // suitable item. Scan the owned closet (GearRepository + td_gear_closet)
    // and attach the first match so the row offers "Pack" instead of a false
    // "add to closet" claim (user report: a valid t-shirt in the closet was
    // still flagged NOT IN CLOSET).
    var owned = _getOwnedClosetItems();
    var inTrip = {};
    for (var ti = 0; ti < allItems.length; ti++) {
      if (allItems[ti]) inTrip[(allItems[ti].name || allItems[ti].item || '')] = true;
    }
    for (var mj = 0; mj < missing.length; mj++) {
      var mm = missing[mj];
      for (var oi = 0; oi < owned.length; oi++) {
        var oit = owned[oi];
        var oname = (oit.name || oit.item || '');
        if (!oname || inTrip[oname]) continue;
        // Band-aware accessory match: the same band rank that decided the
        // acc requirement (warm hat vs any headwear) decides what satisfies it.
        if (_satisfiesLayer(oit, mm._layer.cls, rank)) { mm._closetMatch = oit; break; }
      }
    }

    missing = missing.filter(function (m) {
      return _isCategoryAllowed(m.category, draft);
    });

    return missing;
  }

  // ── Demo / API-key notice (canonical demo strategy) ────────────────
  // When the weather plugin has no validated API key, the forecast pills +
  // advisory above are DEMO data, not the user's live conditions. Mirror
  // the canonical strategy from TripCommonCard._renderDemoBadgeIfWeatherDemo
  // and the fav-demo-banner: yellow DEMO notice that routes to
  // Preferences → API Keys via PluginKeyAvailability.getBadgeClickHandler().
  // Guarded like _isWeatherDemo (PKA exists? computeStatus exists? demo ===
  // true?) so early boot / test contexts simply render no notice.
  function _weatherDemoNotice() {
    var isDemo = false;
    try {
      var PKA = (typeof window !== 'undefined') ? window.PluginKeyAvailability : null;
      if (PKA && typeof PKA.computeStatus === 'function') {
        var st = PKA.computeStatus('weather');
        isDemo = !!(st && st.demo === true);
      }
    } catch (_) { /* helper or DTO unavailable — treat as not demo */ }
    if (!isDemo) return '';

    var onClickAttr = '';
    try {
      // User request: clicking the DEMO notice should open the right
      // inspector's API-keys sub-panel DIRECTLY and highlight the
      // OpenWeather card (the key this banner says is missing) — the same
      // flow as the topbar weather pill (globalOpenWeatherApiKeyConfig).
      // Fall back to the shared PluginKeyAvailability handler when the
      // shell chrome global isn't loaded yet (early boot / tests).
      if (typeof window !== 'undefined' && typeof window.globalOpenWeatherApiKeyConfig === 'function') {
        onClickAttr = ' onclick="event.stopPropagation(); event.preventDefault(); window.globalOpenWeatherApiKeyConfig();"';
      } else {
        var PKA2 = (typeof window !== 'undefined') ? window.PluginKeyAvailability : null;
        if (PKA2 && typeof PKA2.getBadgeClickHandler === 'function') {
          onClickAttr = ' onclick="' + String(PKA2.getBadgeClickHandler()).replace(/"/g, '&quot;') + '"';
        }
      }
    } catch (_) {}

    return '<div class="gp-wx-demo" data-gp-action="demo-api-keys" role="status"' + onClickAttr + '>' +
      '<span aria-hidden="true">&#127983;</span> ' +
      '<span><strong>DEMO data</strong> &middot; API key required for live forecast</span>' +
      '<span class="gp-wx-demo-link" aria-hidden="true">&#128273; ADD API KEY &rarr;</span>' +
      '</div>';
  }

  function _weatherContext(ctx, mustCount, autoCount, missingItems, hasWeather) {
    if (!ctx) return '';
    // V3 parity — Scenario B (gear_pack_concept_v3.html): when no live or
    // draft weather is available, surface an amber "weather unavailable"
    // banner instead of a misleading nominal-conditions copy.
    if (!hasWeather) {
      var demoNkAttr = '';
      try {
        if (typeof window !== 'undefined' && typeof window.globalOpenWeatherApiKeyConfig === 'function') {
          demoNkAttr = ' onclick="event.stopPropagation(); event.preventDefault(); window.globalOpenWeatherApiKeyConfig();"';
        } else {
          var PKA3 = (typeof window !== 'undefined') ? window.PluginKeyAvailability : null;
          if (PKA3 && typeof PKA3.getBadgeClickHandler === 'function') {
            demoNkAttr = ' onclick="' + String(PKA3.getBadgeClickHandler()).replace(/"/g, '&quot;') + '"';
          }
        }
      } catch (_) {}
      return '<div class="gp-wx-ctx gp-wx-ctx--nw"' + demoNkAttr + '>' +
        '<span class="gp-wx-ico">&#9888;&#65039;</span>' +
        '<div class="gp-wx-txt"><strong>Weather data unavailable</strong> &middot; The Detailed Forecast plugin is disabled or your API key is missing. ' +
        '<span class="gp-txt-missing">No auto-flags or weather-driven pins are applied.</span></div>' +
        '<span class="gp-wx-demo-link" aria-hidden="true">&#128273; ADD API KEY &rarr;</span>' +
        '</div>';
    }
    var tempLow = ctx.tempLow;
    var tempHigh = ctx.tempHigh;
    var wxIcon = '🌤️';
    var ruleDetail = '';
    var desc = '';
    if (tempLow != null && tempLow < 0) {
      wxIcon = '🌡️';
      ruleDetail = 'overnight warmth & rain protection';
      desc = 'Min temp <strong class="gp-hl-cold">' + ctx.nightTemp + '</strong>°C triggers sub-zero rules: ';
    } else if (tempHigh != null && tempHigh > 25) {
      wxIcon = '☀️';
      ruleDetail = 'sun protection';
      desc = 'Max temp <strong class="gp-hl-warm">' + ctx.dayTemp + '</strong>°C triggers heat rules: ';
    } else if (ctx.rain != null && ctx.rain > 30) {
      wxIcon = '🌧️';
      ruleDetail = 'rain protection';
      desc = 'Rain chance <strong class="gp-hl-rain">' + ctx.precip + '</strong>% triggers shell rules: ';
    } else {
      wxIcon = '🌤️';
      desc = 'Conditions nominal · ';
    }

    var notOwned = 0, inCloset = 0;
    for (var mi2 = 0; mi2 < (missingItems || []).length; mi2++) {
      if (missingItems[mi2] && missingItems[mi2]._closetMatch) inCloset++;
      else notOwned++;
    }
    var missingCount = notOwned + inCloset;
    var parts = [];
    if (notOwned > 0) parts.push('<span class="gp-txt-missing">' + notOwned + ' mandatory ' + (notOwned === 1 ? 'item' : 'items') + ' not in closet</span>');
    if (inCloset > 0) parts.push('<span class="gp-txt-incloset">' + inCloset + ' in closet — pack</span>');
    if (mustCount > 0) parts.push('<span class="gp-txt-must">' + mustCount + ' items auto-flagged</span>');
    if (autoCount > 0) parts.push('<span class="gp-txt-auto">' + autoCount + ' auto-recommended</span>');

    var summaryTxt = parts.join(' · ') || 'all gear ready';
    if (ruleDetail) {
      summaryTxt += ' for ' + ruleDetail;
    }

    return '<div class="gp-wx-ctx">' +
      '<span class="gp-wx-ico">' + wxIcon + '</span>' +
      '<div class="gp-wx-txt"><strong>Packing Advisory</strong> · ' + desc + summaryTxt + '</div>' +
      '</div>';
  }

  function _buildItems(categorized, packed, wxCtx, missingItems, draft) {
    var wornState = _getWornState();
    var html = '';
    var catNames = Object.keys(categorized).sort(function (a, b) {
      var order = (function () { var m = {}; var tx = _tax(); var ord = tx && tx.ORDER ? tx.ORDER : []; for (var oi = 0; oi < ord.length; oi++) m[ord[oi]] = oi; return m; })();
      var ak = _catKey(a);
      var bk = _catKey(b);
      return (order[ak] != null ? order[ak] : 99) - (order[bk] != null ? order[bk] : 99);
    });

    for (var ci = 0; ci < catNames.length; ci++) {
      var cn = catNames[ci];
      if (!_isCategoryAllowed(cn, draft)) continue;
      var items = categorized[cn] || [];
      var catMissing = (missingItems || []).filter(function(m) { return _catOfItem(m) === cn; });
      if (!items.length && !catMissing.length) continue;

      var catPacked = 0;
      for (var cii = 0; cii < items.length; cii++) {
        if (packed[items[cii]._name] === true) catPacked++;
      }
      var allDone = items.length > 0 && catPacked === items.length;
      var totalDisplayCount = items.length + catMissing.length;

      var catLabel = _catLabel(cn);
      html += '<div class="gp-group" data-gp-cat="' + _esc(cn) + '">' +
        '<div class="gp-group-h" data-gp-toggle="' + _esc(cn) + '">' +
          '<span class="gp-glabel"><span class="gp-gi">' + _catIcon(cn) + '</span>' + _esc(catLabel) +
            '<span class="gp-gcount">' + totalDisplayCount + ' item' + (totalDisplayCount > 1 ? 's' : '') + '</span></span>' +
          '<div class="gp-gright">' +
            (items.length > 0 ? '<span class="gp-pack-btn" data-gp-pack-cat="' + _esc(cn) + '">' + (allDone ? '&#128230; Unpack all' : '&#128230; Pack all') + '</span>' : '') +
            '<span class="gp-add-icon" data-gp-focus-qa title="Add item" role="button" aria-label="Add item to ' + _esc(catLabel) + '">&#10010;</span>' +
            '<span class="gp-chevron gp-chev-open">&#9654;</span>' +
          '</div>' +
        '</div>' +
        '<div class="gp-group-body">';

      // Render missing mandatory recommendations first in category. These
      // rows mirror the real item rows (grams, worn/carry, swap) so a
      // recommended item that isn't in the closet reads like a pack row, not
      // a dead link. A recommendation the user already OWNS (closet match)
      // becomes a green-dashed "Pack" row showing the real item's weight +
      // worn/carry state; only truly-unowned requirements keep the amber
      // dashed "+ Add to Closet" row. Both variants carry the same compact
      // "⚠ MUST" badge (reason as tooltip) — the in-closet vs missing state
      // is conveyed by the cb, row border, and action, not by a badge
      // (user report: a valid t-shirt in the closet was still flagged
      // NOT IN CLOSET).
      for (var mi = 0; mi < catMissing.length; mi++) {
        var m = catMissing[mi];
        var match = m._closetMatch || null;
        var mWornCls = WORN_LAYER_CLS[m._layer.cls] === 1;
        var mWt = match ? Number(match.weight || 0) : _typicalWeight(m);
        var _wo = _getWeightOverrides();
        if (_wo && _wo[m._name] != null) mWt = Number(_wo[m._name]) || 0;
        var mIsWorn = match
          ? ((wornState[(match.name || match.item || '')] === true) || (_wtType(match) === 'worn'))
          : mWornCls;
        var mTitle = match
          ? 'In your gear closet — not packed. Click Pack to add it.'
          : 'Not found in your gear closet. Click to add. (' + (mWornCls ? 'Worn on body' : 'Carried in pack') + (mWt ? ' · ~' + _fmtWt(mWt) + ' typical' : '') + ')';
        // Three-tier badges (user spec): red ⚠ MUST for mandatory items,
        // yellow ✦ RECOMMENDED for auto-recommended, purple NOT IN CLOSET
        // for items the user doesn't own. The row carries the matching tint
        // + border (gp-item-must / gp-item-rec / gp-item-missing). The
        // reason stays available as the badge tooltip.
        var badgeHtml = match
          ? '<span class="gp-badge gp-badge-must" title="' + _esc(m._reason) + '">&#9888; MUST</span>'
          : '<span class="gp-badge gp-badge-missing" title="' + _esc(m._reason) + '">NOT IN CLOSET</span>';
        // Speed path (user request): NOT-IN-CLOSET recommendations can be
        // packed DIRECTLY without creating the item first — the row packs the
        // ghost item (typical weight) and the weight widget warns. "+ Add to
         // Closet" stays as the secondary action for users who want to create
         // it properly.
         // The row carries a dedicated checkbox (data-gp-cb-pack) for packing;
        // tapping the row itself does NOT pack/unpack — only the checkbox does.
         var mSubTxt = _subCaption(match || m) || (m._layer && m._layer.label) || '';
        // Tier row class is exclusive: owned recs tint red (gp-item-must),
        // unowned tint purple (gp-item-missing) — never both, or the later
        // CSS rule would win and paint an owned row purple.
        html += '<div class="gp-item' + (match ? ' gp-item-must' : ' gp-item-missing') + '" data-gp-missing="' + _esc(m._name) + '" title="' + _esc(mTitle) + '">' +
          '<span class="gp-layer-strip gp-ls-' + m._layer.cls + '" style="background:' + m._layer.color + ';"></span>' +
          '<span class="gp-thumb">' + (match ? _thumb(match) : m._thumb) + '</span>' +
          // Uniform pack checkbox (mockup): white box that turns green + ✓
          // once packed. No data-gp-cb here — the tap bubbles to the row's
          // action (Pack the owned closet item / Pack the missing one), the
          // same path as clicking the row or its CTA button.
          '<div class="gp-cb" role="checkbox" aria-checked="false" tabindex="0" data-gp-cb-pack="1" aria-label="' + (match ? 'Pack ' + _esc(match.name || match.item) : 'Pack ' + _esc(m._name)) + ' — ' + _esc(m._reason) + '"></div>' +
          '<div class="gp-info">' +
            '<span class="gp-name"><span class="gp-name-txt">' + _esc(match ? (match.name || match.item) : m._name) + '</span> ' + badgeHtml + '</span>' +
             '<span class="gp-sub">' + _esc(mSubTxt) + '</span>' +
          '</div>' +
          '<span class="gp-worn-toggle is-worn gp-worn-hint" title="' + (mIsWorn ? 'Worn on body' : 'Carried in pack') + '" aria-hidden="true">' + (mIsWorn ? '&#128085; Worn' : '&#128146; Carry') + '</span>' +
           '<span class="gp-weight" data-gp-wt-name="' + _esc(m._name) + '" data-gp-wt="' + (Number(mWt || 0)) + '">' + (mWt ? (match ? _fmtWt(mWt) : '~' + _fmtWt(mWt)) : '--') + '</span>' +
          '<button type="button" class="row-more gp-row-more" data-gp-detail="' + _esc(match ? (match.name || match.item) : m._name) + '" title="More options" aria-label="More options for ' + _esc(match ? (match.name || match.item) : m._name) + '">&#8943;</button>' +
          '<div class="gp-detail-pop detail-hover" hidden>' +
            '<div class="dh-head"><div class="dt">' + _esc(match ? (match.name || match.item) : m._name) + ' ' + badgeHtml + '</div><button type="button" class="dh-close gp-dp-close" data-gp-detail-close aria-label="Close details">\u2715</button></div>' +
            '<div class="dh-photo" aria-hidden="true">' + (match ? _thumb(match) : m._thumb) + '</div>' +
            (match && _safeUrl(match.url) ? '<a class="dh-link" href="' + _esc(_safeUrl(match.url)) + '" target="_blank" rel="noopener noreferrer">&#128279; View product</a>' : '') +
            '<div class="dh-tags">' + (match ? _tagChips(match, 'In Closet') : '<span class="dh-tag">Recommendation</span><span class="dh-tag">' + _esc(mSubTxt) + '</span>') + '</div>' +
            '<div class="dh-meta dm gp-dp-meta">&#9878;&#65039; ' + (mWt ? (match ? _fmtWt(mWt) : '~' + _fmtWt(mWt)) : '--') + '<br>' + _esc(mSubTxt) + ' &middot; ' + _esc(m._reason || 'Auto-flagged') + '</div>' +
            '<div class="dla gp-dp-actions">' +
              '<button type="button" class="swap gp-dpa gp-dpa-swap" data-gp-missing-swap="' + _esc(m._name) + '">&#128260; Swap</button>' +
              (match ? '<button type="button" class="pack gp-dpa gp-dpa-pack" data-gp-pack="' + _esc(match.name || match.item) + '" data-gp-pack-cat="' + _esc(match.category || 'Clothing') + '" data-gp-pack-wt="' + (Number(match.weight || 0)) + '">&#128229; Pack</button>' : '<button type="button" class="add gp-dpa gp-dpa-add" data-gp-action="open-gear-closet">+ Add to Closet</button>') +
            '</div>' +
          '</div>' +
        '</div>';
      }

      for (var i3 = 0; i3 < items.length; i3++) {
        var g = items[i3];
        if (!g || !g._name) continue;
        var isPacked = packed[g._name] === true;
        var wtStr = (g.weight != null) ? _fmtWt(Number(g.weight)) : '--';
        // Three-tier badges (user spec): red MUST / yellow RECOMMENDED /
        // purple NOT IN CLOSET — the row tint + border matches the badge.
        var badgeHtml = '';
        var tierCls = '';
        if (g._badge === 'must') { badgeHtml = '<span class="gp-badge gp-badge-must">&#9888; MUST</span>'; tierCls = ' gp-item-must'; }
        else if (g._badge === 'auto') { badgeHtml = '<span class="gp-badge gp-badge-rec">&#10022; RECOMMENDED</span>'; tierCls = ' gp-item-rec'; }
        var thumb = _thumb(g);
        var lyr = _layer(g);
        // Real category · subcategory caption (user): the item's own
        // taxonomy beats the layer heuristic label (e.g. 'Clothing · Active
        // Layer' instead of 'Accessory · Detail'); layer label is the
        // fallback for items without a subcategory. Carries the category
        // tint (same canonical color as the Gear Category widgets).
         var subTxt = _subCaption(g) || lyr.label;
        // weightType / markedAsWeightType may be numeric (canonical closet
        // shape: 1 = worn, 2 = consumable) or strings ('worn'/'carry').
        // _wtType maps the numeric forms (1 → worn) matching the Gear Closet
        // and never crashes on a non-string flag (seen: WidgetRegistry
        // mountProfile threw on (1).toLowerCase).
        var isWorn = (wornState[g._name] === true) || (_wtType(g) === 'worn');
        var isWearable = (cn.toLowerCase().indexOf('cloth') >= 0 || lyr.cls === 'shoes' || lyr.cls === 'socks' || lyr.cls === 'active' || lyr.cls === 'bottom');

        var wornBtnHtml = isWearable ?
          '<span class="gp-worn-toggle' + (isWorn ? ' is-worn' : ' gp-worn-toggle--pack') + '" data-gp-worn="' + _esc(g._name) + '" title="Toggle Worn / Packed status">' +
            (isWorn ? '&#128085; Worn' : '&#128146; Pack') +
          '</span>' : '';

        html += '<div class="gp-item' + tierCls + (isPacked ? ' gp-checked' : '') + (isWorn ? ' is-worn' : '') + '" data-gp-item="' + _esc(g._name) + '">' +
          '<span class="gp-layer-strip gp-ls-' + lyr.cls + '" style="background:' + lyr.color + ';"></span>' +
          '<span class="gp-thumb">' + (g.photo ? '<img src="' + _esc(g.photo) + '" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;border-radius:4px;" />' : thumb) + '</span>' +
          '<div class="gp-cb" role="checkbox" aria-checked="' + (isPacked ? 'true' : 'false') + '" tabindex="0" data-gp-cb="">' +
            (isPacked ? '<span class="gp-cb-check">&#10003;</span>' : '') +
          '</div>' +
          '<div class="gp-info">' +
            '<span class="gp-name"><span class="gp-name-txt">' + _esc(g._name) + '</span> ' + badgeHtml + '</span>' +
             '<span class="gp-sub">' + _esc(subTxt) + '</span>' +
          '</div>' +
          wornBtnHtml +
          '<span class="gp-weight" data-gp-wt-name="' + _esc(g._name) + '" data-gp-wt="' + (Number(g.weight) || 0) + '">' + wtStr + '</span>' +
          '<button type="button" class="row-more gp-row-more" data-gp-detail="' + _esc(g._name) + '" title="More options" aria-label="More options for ' + _esc(g._name) + '">&#8943;</button>' +
          '<div class="gp-detail-pop detail-hover" hidden>' +
            '<div class="dh-head"><div class="dt">' + _esc(g._name) + ' ' + badgeHtml + '</div><button type="button" class="dh-close gp-dp-close" data-gp-detail-close aria-label="Close details">\u2715</button></div>' +
            '<div class="dh-photo" aria-hidden="true">' + thumb + '</div>' +
            (g.url ? '<a class="dh-link" href="' + _esc(_safeUrl(g.url)) + '" target="_blank" rel="noopener noreferrer">&#128279; View product</a>' : '') +
            '<div class="dh-tags">' + _tagChips(g, subTxt) + '</div>' +
            '<div class="dh-meta dm gp-dp-meta">&#9878;&#65039; ' + wtStr + (g.brand ? ' &middot; &#127991;&#65039; ' + _esc(g.brand) : '') + '<br>' + _esc(subTxt) + '</div>' +
            '<button type="button" class="dh-detail-btn" data-gp-detail-full="' + _esc(g._name) + '">&#128203; Full Details</button>' +
            '<div class="dla gp-dp-actions">' +
              '<button type="button" class="swap gp-dpa gp-dpa-swap" data-gp-swap="' + _esc(g._name) + '">&#128260; Swap</button>' +
              '<button type="button" class="edit gp-dpa gp-dpa-edit" data-gp-edit="' + _esc(g._name) + '">&#9999;&#65039; Edit</button>' +
              '<button type="button" class="unpin gp-dpa gp-dpa-remove" data-gp-delete="' + _esc(g._name) + '">&#10005; Remove</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      }

      html += '</div></div>';
    }
    return html || '<div class="gp-empty">No weather-relevant gear found. Add gear in the Gear Closet.</div>';
  }

  function _getOwnedClosetItems() {
    var closet = [];
    try {
      if (window.GearRepository && typeof window.GearRepository.getAll === 'function') {
        var all = window.GearRepository.getAll();
        if (Array.isArray(all) && all.length > 0) closet = all.slice();
      }
    } catch (_) {}
    if (!closet.length) {
      try {
        var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('td_all_gear'));
        if (raw) closet = JSON.parse(raw);
      } catch (_) {}
    }
    return closet;
  }

  function _getAllClosetItems() {
    return _getOwnedClosetItems();
  }

  function _buildQuickAddBar() {
    return '<div class="gp-quick-add-bar">' +
      '<span class="gp-qa-icon" aria-hidden="true">&#128269;</span>' +
      '<input type="text" class="gp-qa-input search-input-canonical" placeholder="Quick add from gear closet\u2026" autocomplete="off" aria-label="Quick add from gear closet" />' +
      '<button type="button" class="gp-qa-clear" hidden aria-label="Clear search">\u2715</button>' +
      '<div class="gp-qa-results" hidden>' +
        '<div class="gp-qa-empty" hidden>No matching items in your gear closet.</div>' +
      '</div>' +
    '</div>';
  }

  // ── V3 parity: swap drawer + mobile summary state ─────────────────────
  // The drawer is a SWAP surface (row 🔄 → replace an item). The group-header
  // ✚ focuses the quick-add search prefilled with the category instead.
  var _swapActiveItem = null;
  var _swapTriggerEl = null;
  var _mobileBarEl = null;
  var _mobileBarOwner = null;
  var _mobileBarSlot = null;

  var _undoTimer = null;
  function _createUndoSnapshot() {
    var snap = {
      checklist: null,
      worn: null,
      ghost: null,
      totalList: null
    };
    try { snap.checklist = window.localStorage.getItem('td_gear_checklist'); } catch (_) {}
    try { snap.worn = window.localStorage.getItem('td_gear_worn_state'); } catch (_) {}
    try { snap.ghost = window.localStorage.getItem('td_gear_packed_missing'); } catch (_) {}
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
        snap.totalList = JSON.stringify(window.lastApiResult.totalList);
      }
    } catch (_) {}
    return snap;
  }

  function _restorePackSnapshot(snap) {
    if (!snap) return;
    try {
      if (snap.checklist != null) _writeChecklist(snap.checklist);
      else {
        window.localStorage.removeItem('td_gear_checklist');
        _invalidateGearConfirmation();
      }
    } catch (_) {}
    try {
      if (snap.worn != null) window.localStorage.setItem('td_gear_worn_state', snap.worn);
      else window.localStorage.removeItem('td_gear_worn_state');
    } catch (_) {}
    try {
      if (snap.ghost != null) window.localStorage.setItem('td_gear_packed_missing', snap.ghost);
      else window.localStorage.removeItem('td_gear_packed_missing');
    } catch (_) {}
    try {
      if (snap.totalList != null && window.lastApiResult) {
        window.lastApiResult.totalList = JSON.parse(snap.totalList);
      }
    } catch (_) {}
  }

  function _triggerUndoToast(actionTitle, actionDesc, prevSnapshot, slotEl, props) {
    if (typeof document === 'undefined' || !document.body) return;
    var existing = document.getElementById('gp-undo-toast');
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    if (_undoTimer) { clearTimeout(_undoTimer); _undoTimer = null; }

    var toast = document.createElement('div');
    toast.id = 'gp-undo-toast';
    toast.className = 'gp-undo-toast';
    toast.innerHTML =
      '<div class="gp-undo-msg"><strong>' + _esc(actionTitle) + '</strong> <span>' + _esc(actionDesc) + '</span></div>' +
      '<button type="button" class="gp-undo-btn">Undo</button>';

    var undoBtn = toast.querySelector('.gp-undo-btn');
    if (undoBtn) {
      undoBtn.onclick = function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
        if (_undoTimer) { clearTimeout(_undoTimer); _undoTimer = null; }
        _restorePackSnapshot(prevSnapshot);
        mountGearPackWidget(slotEl, props);
        _refreshSideWidgets();
        if (window.globalShowToast) window.globalShowToast('\u21A9 Action undone', 'Restored previous gear pack state.');
      };
    }

    document.body.appendChild(toast);
    _undoTimer = setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
      _undoTimer = null;
    }, 3000);
  }

  // Shared add-to-pack helper for the quick-add results (single source of
  // truth for adding closet gear to the pack). seedItems = the mount's
  // currently displayed pack (the old quick-add seeded totalList with it);
  // passing it preserves the filtered trip view instead of falling back to
  // the WHOLE closet when totalList is missing.
  function _addItemToPack(slotEl, props, name, cat, wt, seedItems, sub) {
    if (!name) return;
    var prevSnap = _createUndoSnapshot();
    // Close the drawer BEFORE re-mounting: mount wipes slotEl.innerHTML,
    // destroying the overlay + the focused trigger element, which would turn
    // the post-mount close/focus-restore into no-ops on detached nodes.
    _closeSwapDrawer(slotEl);
    try {
      if (!window.lastApiResult) window.lastApiResult = {};
      if (!Array.isArray(window.lastApiResult.totalList)) {
        window.lastApiResult.totalList = (Array.isArray(seedItems) && seedItems.length) ? seedItems.slice() : [];
      }
      var found = false;
      for (var di = 0; di < window.lastApiResult.totalList.length; di++) {
        var dix = window.lastApiResult.totalList[di];
        if (dix && (dix.name || dix.item || '') === name) {
          found = true;
          if (dix.packed !== true) {
            dix.packed = true;
            dix.weight = Number(wt) || dix.weight;
            if (sub) dix.subcategory = sub;
          }
          break;
        }
      }
      if (!found) {
        _insertAtCategorySub(window.lastApiResult.totalList, {
          name: name, item: name, category: cat || 'Essentials', subcategory: sub || '',
          weight: Number(wt) || 0, packed: true
        }, cat, sub);
      }
    } catch (_) {}
    try {
      var curPackState = _getPackedState();
      curPackState[name] = true;
      _writeChecklist(curPackState);
    } catch (_) {}
    mountGearPackWidget(slotEl, props);
    _refreshSideWidgets();
    if (window.globalShowToast) window.globalShowToast('\u2713 Added to Pack', name + ' (' + _fmtWt(Number(wt) || 0) + ')');
    _triggerUndoToast('\u2795 Added: ' + name, _fmtWt(Number(wt) || 0) + ' to ' + _catLabel(cat), prevSnap, slotEl, props);
  }

  // Speed path: pack a NOT-IN-CLOSET recommendation directly. The item is
  // added to the pack with its typical weight and flagged in the ghost map
  // (td_gear_packed_missing) so it survives reloads AND the Gear Weight
  // widget can warn "packed but not in closet yet". No closet creation is
  // forced — the user isn't stuck waiting on a dialog.
  function _addGhostItemToPack(slotEl, props, name, cat, wt, seedItems) {
    if (!name) return;
    var prevSnap = _createUndoSnapshot();
    _closeSwapDrawer(slotEl);
    try {
      if (!window.lastApiResult) window.lastApiResult = {};
      if (!Array.isArray(window.lastApiResult.totalList)) {
        window.lastApiResult.totalList = (Array.isArray(seedItems) && seedItems.length) ? seedItems.slice() : [];
      }
      var found = false;
      for (var dgi = 0; dgi < window.lastApiResult.totalList.length; dgi++) {
        var dgx = window.lastApiResult.totalList[dgi];
        if (dgx && (dgx.name || dgx.item || '') === name) {
          found = true;
          if (dgx.packed !== true) {
            dgx.packed = true;
            dgx.weight = Number(wt) || dgx.weight;
            dgx._ghost = true;
          }
          break;
        }
      }
      if (!found) {
        _insertAtCategoryStart(window.lastApiResult.totalList, {
          name: name, item: name, category: cat || 'Essentials',
          weight: Number(wt) || 0, packed: true, _ghost: true
        }, cat);
      }
    } catch (_) {}
    try {
      var curPackState = _getPackedState();
      curPackState[name] = true;
      _writeChecklist(curPackState);
    } catch (_) {}
    try {
      var ghostMap = _getGhostPacked();
      ghostMap[name] = { cat: cat || 'Essentials', wt: Number(wt) || 0 };
      _setGhostPacked(ghostMap);
    } catch (_) {}
    mountGearPackWidget(slotEl, props);
    _refreshSideWidgets();
    _triggerUndoToast('\u2795 Packed Ghost: ' + name, _fmtWt(Number(wt) || 0) + ' (' + _catLabel(cat) + ')', prevSnap, slotEl, props);
    // User: "packing something that doesn't exist — the user should know."
    // A NOT-IN-CLOSET pack is a placeholder, so surface a WARNING toast (not
    // the success-styled one) that names the item and points to Add to
    // Closet.
    if (window.globalShowToast) {
      window.globalShowToast('\u26A0 Packed \u2014 not in your closet', {
        message: name + ' isn\u2019t in your gear closet (' + _fmtWt(Number(wt) || 0) + '). Add it there to track it properly.',
        variant: 'warn'
      });
    }
  }

  function _getSwapAlternatives(sourceItem, excludeNames, wxCtx) {
    var closet = _getAllClosetItems();
    var srcCat = ((sourceItem && sourceItem.category) || '').toLowerCase();
    var srcName = (sourceItem && sourceItem._name) || (sourceItem && sourceItem.name) || '';
    var srcSub = _subCaption(sourceItem) || ((sourceItem && sourceItem.subcategory) ? String(sourceItem.subcategory) : '');
    var srcSubLower = srcSub.toLowerCase().trim();
    // Best-for fit context — shared engine with the Gear Optimizer: when the
    // trip has real temperature context, alternatives whose rated conditions
    // fit the trip's band × activity rank FIRST (stable sort) so the swap
    // drawer recommends the SAME gear the optimizer shows at that row.
    var gk = _gk();
    var fitBand = null;
    var fitAct = null;
    if (gk && typeof gk.matchForBandActivity === 'function' && wxCtx && wxCtx.tripTempKnown) {
      fitBand = wxCtx.tempHigh != null ? gk.bandForTemp(wxCtx.tempHigh)
        : (wxCtx.tempLow != null ? gk.bandForTemp(wxCtx.tempLow) : null);
      if (fitBand) fitAct = _tripActivityKey();
    }
    var exclude = {};
    for (var xi = 0; xi < (excludeNames || []).length; xi++) {
      var xn = excludeNames[xi];
      if (xn && (xn._name || xn.name)) exclude[xn._name || xn.name] = true;
    }
    var sameSub = [];
    var sameCat = [];
    var anyCat = [];
    for (var i = 0; i < closet.length; i++) {
      var c = closet[i];
      var cName = c.name || c.item || '';
      if (!cName || cName === srcName || exclude[cName]) continue;
      var cCat = (c.category || '').toLowerCase();
      var cSub = _subCaption(c) || (c.subcategory ? String(c.subcategory) : '');
      var cSubLower = cSub.toLowerCase().trim();
      var subMatch = srcSubLower && cSubLower && (srcSubLower.indexOf(cSubLower) >= 0 || cSubLower.indexOf(srcSubLower) >= 0);

      var tempWarn = false;
      if (wxCtx && (wxCtx.nightTemp || wxCtx.tempMin)) {
        var nightT = parseFloat(wxCtx.nightTemp || wxCtx.tempMin);
        if (!isNaN(nightT) && nightT <= 0) {
          if (c.tempLimit != null && parseFloat(c.tempLimit) > nightT) tempWarn = true;
          else if (c.name && /summer|liner|thin|mesh|lightweight/i.test(c.name) && nightT < -2) tempWarn = true;
        }
      }

      var entry = {
        name: cName,
        category: c.category || (sourceItem ? sourceItem.category : 'Essentials'),
        subcategory: cSub,
        weight: Number(c.weight || 0),
        icon: _thumb(c),
        delta: Number(c.weight || 0) - Number((sourceItem && sourceItem.weight) || 0),
        tempWarn: tempWarn
      };
      if (fitBand) entry._fit = gk.matchForBandActivity(c, fitBand, fitAct) ? 1 : 0;
      // Prefix match both ways: missing recommendations carry bare keys
      // ('Clothing') while closet items carry emoji-suffixed ones
      // ('Clothing 🧥') — exact equality stranded those swaps into the
      // any-category fallback (user report: swap for a missing item offered
      // unrelated gear).
      var catMatch = srcCat && cCat && (cCat === srcCat || cCat.indexOf(srcCat) === 0 || srcCat.indexOf(cCat) === 0);
      if (subMatch) { sameSub.push(entry); }
      else if (catMatch) { sameCat.push(entry); }
      else { anyCat.push(entry); }
    }
    var out = sameSub.concat(sameCat).concat(anyCat);
    if (fitBand) {
      // Stable sort: fit-first, then the original group order (sub → cat → any).
      var fit = [], rest = [];
      for (var fi = 0; fi < out.length; fi++) (out[fi]._fit ? fit : rest).push(out[fi]);
      out = fit.concat(rest);
    }
    return out.slice(0, 6);
  }

  function _fmtDelta(d) {
    if (!d) return '&plusmn;0g';
    var abs = Math.abs(d);
    var label = abs >= 1000 ? (abs / 1000).toFixed(2) + ' kg' : Math.round(abs) + ' g';
    return (d > 0 ? '+' + label + ' heavier' : '-' + label + ' saved');
  }

  function _findFilteredItem(name, filtered) {
    for (var i = 0; i < filtered.length; i++) {
      if (filtered[i] && filtered[i]._name === name) return filtered[i];
    }
    return null;
  }

  // Normalize a pack item into the GearEditDialog payload shape (the dialog
  // reads item/name, brand, category, subcategory, weight, description,
  // imageUrl/photo, url, tags). Pack items carry the closet fields already;
  // the name fallback chain covers ghost-shaped entries (item + _name only).
  function _itemForDialog(it) {
    if (!it) return null;
    var n = it.name || it.item || it._name || '';
    return {
      name: n,
      item: it.item || it.name || n,
      brand: it.brand || '',
      category: it.category || '',
      subcategory: it.subcategory || '',
      weight: (it.weight != null) ? it.weight : (it.weightG || 0),
      desc: it.desc || it.description || '',
      description: it.description || it.desc || '',
      imgUrl: it.imgUrl || it.photo || '',
      photo: it.photo || it.imgUrl || '',
      url: it.url || '',
      tags: it.tags || [],
      quantity: it.quantity || 1,
      unit: it.unit || 'g'
    };
  }

  function _refreshSideWidgets() {
    try {
      var wSlot = document.getElementById('at-side-weight-content');
      if (wSlot && window.mountGearWeightWidget) window.mountGearWeightWidget(wSlot);
    } catch (_) {}
    try {
      var cSlot = document.getElementById('at-side-category-content');
      if (cSlot && window.mountGearCategoryWidget) window.mountGearCategoryWidget(cSlot);
    } catch (_) {}
  }

  function _renderSwapOptions(slotEl, ov, item, filtered, wxCtx) {
    var opts = _getSwapAlternatives(item, filtered, wxCtx);
    var box = ov.querySelector ? ov.querySelector('[data-gp-swap-options]') : null;
    if (!box) return;
    if (!opts.length) {
      box.innerHTML = '<div class="gp-swap-empty">No closet alternatives found for this category. Add gear in the Gear Closet.</div>';
      return;
    }
    var h = '';
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      var cls = o.delta <= 0 ? 'saved' : 'heavier';
      var warnBadge = o.tempWarn ? '<span class="gp-so-warn" title="May not be warm enough for forecasted low">\u26A0 Cold</span>' : '';
      // Shared best-for vocabulary with the Gear Optimizer: a swap option that
      // fits the trip's band × activity carries the same "fits" signal the
      // optimizer's matching cells show (cyan/rec semantics).
      var fitBadge = o._fit ? '<span class="gp-so-fit" title="Rated for your trip\u2019s conditions \u2014 same pick the Gear Optimizer shows">\u2726 Fits your trip</span>' : '';
      h += '<button type="button" class="gp-swap-opt' + (o._fit ? ' gp-swap-opt--fit' : '') + '" data-gp-swap-opt="1" data-gp-swap-name="' + _esc(o.name) + '" data-gp-swap-cat="' + _esc(o.category) + '" data-gp-swap-wt="' + o.weight + '" data-gp-temp-warn="' + (o.tempWarn ? '1' : '0') + '">' +
        '<span class="gp-so-info">' +
          '<span class="gp-so-name">' + o.icon + ' ' + _esc(o.name) + fitBadge + warnBadge + '</span>' +
          '<span class="gp-so-cat">' + _esc(o.subcategory || o.category) + '</span>' +
        '</span>' +
        '<span class="gp-so-delta ' + cls + '">' + _fmtDelta(o.delta) + '</span>' +
        '</button>';
    }
    box.innerHTML = h;
  }

  function _openSwapDrawer(slotEl, item, filtered, wxCtx) {
    if (!item) return;
    _swapActiveItem = item;
    try { _swapTriggerEl = document.activeElement || null; } catch (_) { _swapTriggerEl = null; }
    var ov = slotEl.querySelector ? slotEl.querySelector('.gp-swap-overlay') : null;
    if (!ov) return;
    try {
      var srcLine = ov.querySelector('.gp-sd-source');
      if (srcLine) srcLine.innerHTML = 'Replace <strong data-gp-swap-source>&mdash;</strong> with closet gear:';
      var src = ov.querySelector('[data-gp-swap-source]');
      if (src) src.textContent = item._name || item.name || '';
    } catch (_) {}
    try {
      var title = ov.querySelector('.gp-sd-header h3');
      if (title) title.textContent = '\uD83D\uDD04 Swap Item Alternative';
      var dlg = ov.querySelector('.gp-swap-drawer');
      if (dlg) dlg.setAttribute('aria-label', 'Swap item alternative');
    } catch (_) {}
    _renderSwapOptions(slotEl, ov, item, filtered, wxCtx);
    ov.hidden = false;
    // A11y: move focus into the dialog (close button) for keyboard users.
    try {
      var closeBtn = ov.querySelector('.gp-sd-close');
      if (closeBtn && closeBtn.focus) closeBtn.focus();
    } catch (_) {}
  }

  function _closeSwapDrawer(slotEl) {
    try {
      var ov = slotEl.querySelector('.gp-swap-overlay');
      if (ov) ov.hidden = true;
    } catch (_) {}
    if (_swapTriggerEl && _swapTriggerEl.focus) {
      try { _swapTriggerEl.focus(); } catch (_) {}
    }
    _swapTriggerEl = null;
    _swapActiveItem = null;
  }

  function _applySwap(slotEl, props, optBtn, seedItems) {
    var src = _swapActiveItem;
    if (!src) return;
    var newName = optBtn.getAttribute('data-gp-swap-name');
    var newCat = optBtn.getAttribute('data-gp-swap-cat') || src.category || 'Essentials';
    var newWt = Number(optBtn.getAttribute('data-gp-swap-wt') || 0);
    var isTempWarn = optBtn.getAttribute('data-gp-temp-warn') === '1';
    if (!newName) return;
    var prevSnap = _createUndoSnapshot();
    var srcName = src._name || src.name || '';
    var wasPacked = false;
    var srcMissing = false;
    try {
      // The Active-Trip context has no window.lastApiResult (it is a Plan-Trip
      // dashboard global). Initialize it — seeded with the currently displayed
      // pack — exactly like _addItemToPack, otherwise a swap into a missing
      // slot pushes nowhere and the item never renders despite the toast (user
      // report: "🔄 Swapped … but it never shows").
      if (!window.lastApiResult) window.lastApiResult = {};
      if (!Array.isArray(window.lastApiResult.totalList)) {
        window.lastApiResult.totalList = (Array.isArray(seedItems) && seedItems.length) ? seedItems.slice() : [];
      }
      var foundSrc = false;
      for (var i = 0; i < window.lastApiResult.totalList.length; i++) {
        var it = window.lastApiResult.totalList[i];
        if ((it.name || it.item || '') === srcName) {
          foundSrc = true;
          wasPacked = it.packed === true;
          it.name = newName; it.item = newName; it.category = newCat; it.weight = newWt;
          it._name = newName; it.packed = wasPacked;
          break;
        }
      }
      // Swapping a MISSING recommendation: the source was never in
      // totalList, so push the replacement or the re-mount can't render it.
      if (!foundSrc) {
        srcMissing = true;
        window.lastApiResult.totalList.push({
          name: newName, item: newName, category: newCat,
          weight: newWt, packed: true
        });
      }
    } catch (_) {}
    try {
      var p = _getPackedState();
      // A swap into a MISSING slot means "pack this instead" — the source
      // was never packed, so the replacement starts packed (user report:
      // recommended-but-missing items had no visible way to pack them).
      if (p[srcName] === true || wasPacked || srcMissing) p[newName] = true;
      delete p[srcName];
      _writeChecklist(p);
    } catch (_) {}
    // A swapped-out GHOST leaves a stale ghost-map entry behind — clear it so
    // the weight widget stops warning about a name the pack no longer holds.
    try {
      var gms = _getGhostPacked();
      if (gms[srcName]) { delete gms[srcName]; _setGhostPacked(gms); }
    } catch (_) {}
    try {
      var w = _getWornState();
      if (w[srcName] === true) w[newName] = true;
      // Swapped into a MISSING slot whose recommendation was an on-body layer
      // (active/bottom/shoes/socks/gloves/insulation/shell/beanie): start the
      // replacement as Worn so it matches the hint the missing row showed.
      else if (srcMissing && WORN_LAYER_CLS[((src._layer && src._layer.cls) || '')] === 1) w[newName] = true;
      delete w[srcName];
      window.localStorage.setItem('td_gear_worn_state', JSON.stringify(w));
    } catch (_) {}
    _closeSwapDrawer(slotEl);
    mountGearPackWidget(slotEl, props);
    _refreshSideWidgets();
    if (window.globalShowToast) window.globalShowToast('\uD83D\uDD04 Swapped', newName + ' (' + _fmtWt(newWt) + ')');
    if (isTempWarn && window.globalShowToast) {
      setTimeout(function () {
        window.globalShowToast('\u26A0 Temperature Warning', newName + ' is rated for warmer temps than the trip low.');
      }, 500);
    }
    _triggerUndoToast('\uD83D\uDD04 Swapped: ' + newName, 'Replaced ' + srcName, prevSnap, slotEl, props);
    // Flash highlight the swapped row (mock-safe: no rows → no-op).
    try {
      var rows = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-gp-item]') : [];
      for (var ri = 0; ri < rows.length; ri++) {
        if (rows[ri].getAttribute && rows[ri].getAttribute('data-gp-item') === newName) {
          (function (el) {
            if (el.classList) el.classList.add('gp-swapped');
            setTimeout(function () { if (el.classList) el.classList.remove('gp-swapped'); }, 900);
          })(rows[ri]);
          break;
        }
      }
    } catch (_) {}
  }

  function _deleteItemFromPack(slotEl, props, name) {
    if (!name) return;
    var doDelete = function () {
      try {
        if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
          window.lastApiResult.totalList = window.lastApiResult.totalList.filter(function (it) {
            return ((it.name || it.item || '') !== name);
          });
        }
      } catch (_) {}
      try {
        var p = _getPackedState();
        delete p[name];
        _writeChecklist(p);
      } catch (_) {}
      try {
        var w = _getWornState();
        delete w[name];
        window.localStorage.setItem('td_gear_worn_state', JSON.stringify(w));
      } catch (_) {}
      // Ghost cleanup: a packed-but-not-in-closet item that's removed from the
      // pack must leave the ghost map too, or the weight widget would keep
      // warning about an item that's no longer packed.
      try {
        var gm = _getGhostPacked();
        if (gm[name]) { delete gm[name]; _setGhostPacked(gm); }
      } catch (_) {}
      mountGearPackWidget(slotEl, props);
      _refreshSideWidgets();
      if (window.globalShowToast) window.globalShowToast('\u2715 Removed', name + ' removed from the pack.');
    };

    if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: 'Remove item?',
        message: 'Remove "' + name + '" from your trip pack?',
        confirmLabel: 'Remove',
        cancelLabel: 'Cancel',
        type: 'danger',
        onConfirm: doDelete
      });
    } else if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialog === 'function') {
      window.globalShowConfirmDialog('Remove item?', 'Remove "' + name + '" from your trip pack?', 'Remove', 'Cancel', doDelete);
    } else {
      doDelete();
    }
  }

  // V3 parity: mobile sticky summary bar (body-level so it survives the
  // widget's wholesale innerHTML re-renders; cleaned up on unmount).
  function _ensureMobileBar(slotEl) {
    if (typeof document === 'undefined' || !document.body) return null;
    if (_mobileBarEl && _mobileBarEl.parentNode && _mobileBarOwner === slotEl) return _mobileBarEl;
    // A bar exists but belongs to another mounted slot (dashboard + AT can
    // coexist): last mount wins — replace it rather than stacking duplicates.
    _removeMobileBar(slotEl);
    try {
      _mobileBarEl = document.createElement('div');
      _mobileBarEl.className = 'gp-mobile-summary';
      _mobileBarEl.setAttribute('data-gp-mobile-summary', '1');
      document.body.appendChild(_mobileBarEl);
      _mobileBarOwner = slotEl;
    } catch (_) { _mobileBarEl = null; _mobileBarOwner = null; }
    return _mobileBarEl;
  }

  function _removeMobileBar(slotEl) {
    // Ownership guard: only tear down the bar this slot created, so an
    // unrelated widget's unmount can't kill a sibling slot's summary bar.
    if (slotEl && _mobileBarOwner && _mobileBarOwner !== slotEl) return;
    if (_mobileBarEl && _mobileBarEl.parentNode) {
      try { _mobileBarEl.parentNode.removeChild(_mobileBarEl); } catch (_) {}
    }
    _mobileBarEl = null;
    _mobileBarOwner = null;
    _mobileBarSlot = null;
  }

  function _updateMobileBar(packedCount, totalItems, carryWt, slotEl) {
    if (typeof document === 'undefined') return;
    _mobileBarSlot = slotEl || _mobileBarSlot;
    var bar = _ensureMobileBar(slotEl);
    if (!bar) return;
    var bpw = carryWt > 0 ? (carryWt / 1000).toFixed(1) + ' kg' : '--';
    try {
      bar.innerHTML = '<span class="gp-mss-left">' +
        '<span class="gp-mss-bpw">&#127754; ' + bpw + ' BPW</span>' +
        '<span class="gp-mss-packed">' + packedCount + '/' + totalItems + ' Packed</span>' +
        '</span>' +
        '<button type="button" class="gp-mss-btn" data-gp-mss-top>Up &#8593;</button>';
      var btn = bar.querySelector('[data-gp-mss-top]');
      if (btn) btn.addEventListener('click', function () {
        var slot = _mobileBarSlot;
        if (slot && slot.scrollIntoView) { try { slot.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { slot.scrollIntoView(); } }
        else if (window.scrollTo) { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) { window.scrollTo(0, 0); } }
      });
    } catch (_) {}
  }

  // ── Mount ────────────────────────────────────────────────────────────

  // ── Inline weight picker (V3 parity) ────────────────────────────────
  var _weightActiveName = null;
  var _weightTriggerEl = null;
  var _weightPickerApi = null;
  var _lastMountProps = {};
  // Current missing recommendations — set each mount so the checkbox toggle
  // handler can look up layer/typical-weight for ghost packs.
  var _currentMissing = [];

  // The picker's DOM ids come from a prefix baked into the HTML at mount
  // time and reused at open/close, so every widget instance (AT slot +
  // secondary slot) owns distinct ids. Test VMs never load TripWeightPicker,
  // so _weightPickerBodyHtml falls back to the bespoke slider markup.
  function _weightPickerPrefix(slotEl) {
    return 'gpw' + (slotEl && slotEl.id ? '-' + String(slotEl.id).replace(/[^a-zA-Z0-9_-]/g, '') : 'main');
  }

  function _weightPickerBodyHtml(slotEl) {
    var prefix = _weightPickerPrefix(slotEl);
    if (typeof window !== 'undefined' && typeof window.globalGetTripWeightPickerHtml === 'function') {
      try {
        var h = window.globalGetTripWeightPickerHtml({
          prefix: prefix,
          unitSystem: 'g',
          value: 0,
          min: 0,
          max: 5000,
          hideLabel: true,
          showTicks: true,
          hideFooter: false,
          hidePresets: true
        });
         if (h) return '<div class="gwp-row">' +
           '<button type="button" class="gwp-step" data-gp-weight-step="-10" aria-label="Decrease 10 grams">&#8722;10</button>' +
           '<button type="button" class="gwp-step" data-gp-weight-step="10" aria-label="Increase 10 grams">+10</button>' +
         '</div>' +
         '<div class="gwp-num-wrap"><input type="number" class="gwp-num" data-gp-weight-num min="0" max="50000" step="1" inputmode="numeric" aria-label="Item weight in grams"><span class="gwp-num-unit">g</span></div>' +
         h;
      } catch (_) {}
    }
    // Bespoke fallback (test VMs / pre-boot): same slider + steppers + num
    // contract, wired through data-gp-weight-* selectors.
    return '<div class="gwp-display"><span class="gwp-value" data-gp-weight-val>0 g</span></div>' +
      '<div class="gwp-row">' +
        '<button type="button" class="gwp-step" data-gp-weight-step="-10" aria-label="Decrease 10 grams">-10</button>' +
        '<input type="range" class="gwp-slider" data-gp-weight-slider min="0" max="3000" step="10" aria-label="Item weight">' +
        '<button type="button" class="gwp-step" data-gp-weight-step="10" aria-label="Increase 10 grams">+10</button>' +
      '</div>' +
      '<div class="gwp-num-wrap"><input type="number" class="gwp-num" data-gp-weight-num min="0" max="50000" step="1" inputmode="numeric" aria-label="Item weight in grams"><span class="gwp-num-unit">g</span></div>' +
      '<div class="gwp-footer">' +
        '<button type="button" class="gwp-btn gwp-cancel" data-gp-weight-cancel>Cancel</button>' +
        '<button type="button" class="gwp-btn gwp-confirm" data-gp-weight-confirm>Confirm</button>' +
      '</div>';
  }

  function _setWeightPopoverValue(slotEl, grams) {
    var ov = slotEl.querySelector ? slotEl.querySelector('[data-gp-weight-overlay]') : null;
    if (!ov) return;
    var v = Math.max(0, Math.round(grams) || 0);
    var slider = ov.querySelector ? ov.querySelector('[data-gp-weight-slider]') : null;
    var num = ov.querySelector ? ov.querySelector('[data-gp-weight-num]') : null;
    var val = ov.querySelector ? ov.querySelector('[data-gp-weight-val]') : null;
    if (slider) slider.value = Math.min(3000, v);
    if (num) num.value = v;
     if (val) val.textContent = v >= 1000 ? (v/1000).toFixed(2) + ' kg' : v + ' g';
     if (_weightPickerApi && typeof _weightPickerApi.setValue === 'function') {
       try { _weightPickerApi.setValue(v); } catch (_) {}
     }
  }

  function _openWeightPicker(slotEl, name, grams) {
    var ov = slotEl.querySelector ? slotEl.querySelector('[data-gp-weight-overlay]') : null;
    if (!ov) return;
    _weightActiveName = name;
    try { _weightTriggerEl = document.activeElement || null; } catch (_) { _weightTriggerEl = null; }
    _setWeightPopoverValue(slotEl, grams);
    ov.hidden = false;
    // Canonical picker: init the instance so its slider/ticks show the item's
    // current weight and its own footer wires Cancel/Confirm to our handlers.
    var prefix = _weightPickerPrefix(slotEl);
    if (typeof window !== 'undefined' && typeof window.globalInitTripWeightPicker === 'function') {
      try {
        if (_weightPickerApi && typeof _weightPickerApi.destroy === 'function') _weightPickerApi.destroy();
         _weightPickerApi = window.globalInitTripWeightPicker(prefix, {
           onChange: function (g) {
             var ov2 = slotEl.querySelector ? slotEl.querySelector('[data-gp-weight-overlay]') : null;
             if (ov2) {
               var num2 = ov2.querySelector ? ov2.querySelector('[data-gp-weight-num]') : null;
               if (num2) num2.value = Math.max(0, Math.round(g) || 0);
             }
           },
           onCancel: function () { _closeWeightPicker(slotEl); },
          onConfirm: function (g) {
            var wName = _weightActiveName;
            if (wName) {
              var wOver = _getWeightOverrides();
              wOver[wName] = Math.max(0, Math.round(g) || 0);
              _setWeightOverrides(wOver);
            }
            _closeWeightPicker(slotEl);
            mountGearPackWidget(slotEl, _lastMountProps);
            _refreshSideWidgets();
          }
        }, { initial: Math.max(0, Math.round(grams) || 0), unitSystem: 'g', doc: ov.ownerDocument || document });
        var range = ov.querySelector ? ov.querySelector('#' + prefix + '-root .twt-slider') : null;
        if (range && range.focus) range.focus();
        return;
      } catch (_) { /* fall through to bespoke focus below */ }
    }
    var num = ov.querySelector ? ov.querySelector('[data-gp-weight-num]') : null;
    if (num && num.focus) num.focus();
  }

  function _closeWeightPicker(slotEl) {
    var ov = slotEl.querySelector ? slotEl.querySelector('[data-gp-weight-overlay]') : null;
    if (ov) ov.hidden = true;
    if (_weightPickerApi && typeof _weightPickerApi.destroy === 'function') {
      try { _weightPickerApi.destroy(); } catch (_) {}
    }
    _weightPickerApi = null;
    _weightActiveName = null;
    if (_weightTriggerEl && _weightTriggerEl.focus) { try { _weightTriggerEl.focus(); } catch (_) {} }
    _weightTriggerEl = null;
  }

  function _mountGearPackSummary(slotEl, props, allItems, packed, confirmState, draft, wxCtx, categorized) {
    var baseG = 0, wornG = 0, consG = 0, totalG = 0;
    var totalCount = 0, packedCount = 0;
    var wornState = _getWornState();
    for (var i = 0; i < (allItems || []).length; i++) {
      var it = allItems[i];
      if (!it) continue;
      var wt = Number(it.weight || it.weightG) || 0;
      var isPk = !!packed[it._name || it.name || it.item];
      var isWorn = (wornState[it._name || it.name || it.item] === true) || it.weightType === 'worn' || Number(it.weightType) === 1;
      var isCons = it.weightType === 'consumable' || Number(it.weightType) === 2;
      if (isPk) {
        packedCount++;
        if (isWorn) wornG += wt;
        else if (isCons) consG += wt;
        else baseG += wt;
      }
      totalCount++;
    }
    totalG = baseG + wornG + consG;

    var catChips = [];
    for (var cat in categorized) {
      if (!categorized.hasOwnProperty(cat)) continue;
      var list = categorized[cat] || [];
      if (list.length > 0) {
         catChips.push('<span class="gp-summary-cat-chip">' +
           _catIcon(cat) + ' ' + _esc(_catLabel(cat)) + ' <strong class="gp-summary-cat-count">(' + list.length + ')</strong>' +
           '</span>');
      }
    }

    var html = '<div class="at-card widget gp-card gp-summary-card">' +
      '<div class="gp-summary-head">' +
        '<div class="gp-summary-head-brand">' +
          '<span class="gp-summary-brand-ico">🎒</span>' +
          '<div>' +
            '<h3 class="gp-summary-title">Gear Pack</h3>' +
            '<span class="gp-summary-subtitle">' + (confirmState.packedComplete ? 'Packed &amp; Finalized' : 'Pack Summary') + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="gp-summary-actions">' +
          '<button type="button" class="gp-summary-edit-btn" data-gp-action="edit-pack" aria-label="Edit pack list">&#9999;&#65039; Edit Pack</button>' +
          '<span class="gp-summary-badge">✓ Packed</span>' +
        '</div>' +
      '</div>' +

      '<div class="gp-summary-metrics">' +
        '<div class="gp-summary-tile"><span class="gp-st-label">Total Pack</span><span class="gp-st-value gp-st-total">' + _fmtWt(totalG) + '</span></div>' +
        '<div class="gp-summary-tile"><span class="gp-st-label">Base Wt</span><span class="gp-st-value gp-st-base">' + _fmtWt(baseG) + '</span></div>' +
        '<div class="gp-summary-tile"><span class="gp-st-label">Worn Wt</span><span class="gp-st-value gp-st-worn">' + _fmtWt(wornG) + '</span></div>' +
        '<div class="gp-summary-tile"><span class="gp-st-label">Consumables</span><span class="gp-st-value gp-st-cons">' + _fmtWt(consG) + '</span></div>' +
      '</div>' +

      '<div class="gp-summary-cats">' +
        catChips.join('') +
      '</div>' +

      '<div class="gp-summary-actions gp-summary-actions--footer">' +
        '<button type="button" class="gp-summary-edit-btn" data-gp-action="edit-pack" aria-label="Edit pack list">&#9999;&#65039; Edit Pack</button>' +
        '<span class="gp-summary-badge">✓ Packed</span>' +
      '</div>' +
    '</div>';

    slotEl.innerHTML = html;

    var editBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-gp-action="edit-pack"]') : [];
    for (var eb = 0; eb < editBtns.length; eb++) {
      editBtns[eb].addEventListener('click', function(e) {
        if (e && e.stopPropagation) e.stopPropagation();
        mountGearPackWidget(slotEl, Object.assign({}, props, { forceEdit: true, mode: 'checklist' }));
      });
    }

    var sideBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-gp-action="open-gear-closet"]') : [];
    for (var sb = 0; sb < sideBtns.length; sb++) {
      sideBtns[sb].addEventListener('click', function(e) {
        if (e && e.stopPropagation) e.stopPropagation();
        if (typeof window !== 'undefined') {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            try { window.globalRightInspector.mountPanel('gear-checklist'); return; } catch (_) {}
          }
          if (window.globalShowPanel && typeof window.globalShowPanel === 'function') {
            try { window.globalShowPanel('gear'); return; } catch (_) {}
          }
        }
      });
    }
  }

  function mountGearPackWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    _lastMountProps = props;
    // Best-effort restore of the weather-banner fold state (guarded like the
    // other widget storage reads; '1' = collapsed).
    try {
      if (window.localStorage) {
        _gpWxBannerCollapsed = window.localStorage.getItem(GP_WX_BANNER_FOLD_KEY) === '1';
      }
    } catch (_) {}
    // A stale picker instance (open during a re-mount) would keep listeners
    // on detached DOM; destroy it up front. The overlay markup is rebuilt
    // below, so a fresh instance is inited on next open.
    if (_weightPickerApi && typeof _weightPickerApi.destroy === 'function') {
      try { _weightPickerApi.destroy(); } catch (_) {}
    }
    _weightPickerApi = null;
    var showConfirm = props.showConfirm === true
      || (slotEl && typeof slotEl.id === 'string' && slotEl.id === 'slot-gearpack-at')
      || (slotEl && typeof slotEl.closest === 'function' && !!slotEl.closest('#at-canvas-grid, #at-inspector-panels'));

    var draft = _readDraft();
    var wxCtx = _getWeather(draft);
    var allItems = _getGearItems();
    // Apply inline weight-picker overrides (name → grams) before any render
    // or weight math, so the overridden weight flows through rows, the
    // carry-weight summary, and the mobile bar.
    var _weightOverrides = _getWeightOverrides();
    for (var _woK in _weightOverrides) {
      if (!Object.prototype.hasOwnProperty.call(_weightOverrides, _woK) || _weightOverrides[_woK] == null) continue;
      for (var _woI = 0; _woI < allItems.length; _woI++) {
        if (allItems[_woI] && (allItems[_woI].name || allItems[_woI].item || '') === _woK) {
          allItems[_woI].weight = Number(_weightOverrides[_woK]) || 0;
        }
      }
    }
    var packed = _getPackedState();

    // Merge ghost-packed items back into the list so a recommendation packed
    // without creating it in the closet renders as a real packed row after
    // reloads (and satisfies the missing-detection so its rec row disappears).
    var ghosts = _getGhostPacked();
    for (var gk in ghosts) {
      if (!Object.prototype.hasOwnProperty.call(ghosts, gk) || !ghosts[gk]) continue;
      var dup = false;
      for (var gi2 = 0; gi2 < allItems.length; gi2++) {
        if (allItems[gi2] && (allItems[gi2].name || allItems[gi2].item || '') === gk) { dup = true; break; }
      }
      if (dup) continue;
      var gd = ghosts[gk];
      _insertAtCategoryStart(allItems, {
        name: gk, item: gk, category: (gd && gd.cat) || 'Essentials',
        weight: (gd && Number(gd.wt)) || 0, _name: gk, _ghost: true, packed: true
      }, (gd && gd.cat) || 'Essentials');
    }

    // Detect missing mandatory gear
    var missingItems = _detectMissingMandatory(allItems, wxCtx, draft);

    // Promote packed owned-match recommendations into the real item list so
    // they render as checked gp-item rows (data-gp-item) instead of staying as
    // missing rows. When the user packs their real closet item via the
    // recommendation checkbox, the row should move from "still need" to
    // "your gear – packed".
    var promoted = [];
    for (var pm = 0; pm < missingItems.length; pm++) {
      var mm = missingItems[pm];
      var match = mm._closetMatch;
      if (match && packed[(match.name || match.item || '')] === true) {
        var mcName = match.name || match.item || '';
        var alreadyInList = false;
        for (var ali = 0; ali < allItems.length; ali++) {
          if ((allItems[ali].name || allItems[ali].item || '') === mcName) { alreadyInList = true; break; }
        }
        if (!alreadyInList) promoted.push(match);
      }
    }
    for (var pi = 0; pi < promoted.length; pi++) {
      promoted[pi]._name = promoted[pi].name || promoted[pi].item;
      promoted[pi]._badge = _tagItem(promoted[pi], wxCtx);
      allItems.push(promoted[pi]);
    }
    missingItems = missingItems.filter(function (m) {
      var mt = m._closetMatch;
      return !(mt && packed[(mt.name || mt.item || '')] === true);
    });
    _currentMissing = missingItems;

    // Normalize names and keep EVERY gear item that belongs to an allowed category.
    var filtered = [];
    for (var i = 0; i < allItems.length; i++) {
      var item = allItems[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      var cat = _catOfItem(item);
      if (!_isCategoryAllowed(cat, draft)) continue;
      item._name = name;
      item._badge = _tagItem(item, wxCtx);
      filtered.push(item);
    }

    // Categorize — normalize ONLY canonical categories so emoji-suffixed item
    // keys ('Clothing 🧥') and bare missing-item keys ('Clothing') land in the
    // SAME group (one header, canonical label).
    var categorized = {};
    for (var fi = 0; fi < filtered.length; fi++) {
      var f = filtered[fi];
      var cat = _catOfItem(f);
      if (!categorized[cat]) categorized[cat] = [];
      categorized[cat].push(f);
    }

    for (var mi = 0; mi < missingItems.length; mi++) {
      var mcat = _catOfItem(missingItems[mi]);
      if (!_isCategoryAllowed(mcat, draft)) continue;
      if (!categorized[mcat]) categorized[mcat] = [];
    }

    // Ensure canonical main categories render even when empty (user request:
    // Essentials, Clothing, Sleep, Shelter, Cook & Hydration, Footwear, etc.).
    var MAIN_CATS = ['Essentials', 'Clothing', 'Sleep', 'Shelter', 'Cook & Hydration', 'Footwear', 'Accessory', 'Carry'];
    for (var mc = 0; mc < MAIN_CATS.length; mc++) {
      var mck = MAIN_CATS[mc];
      if (!_isCategoryAllowed(mck, draft)) continue;
      if (!categorized[mck]) categorized[mck] = [];
    }

    var mustCount = 0, autoCount = 0;
    for (var bi = 0; bi < filtered.length; bi++) {
      if (filtered[bi]._badge === 'must') mustCount++;
      else if (filtered[bi]._badge === 'auto') autoCount++;
    }

    var confirmState = _readConfirmState();
    // Read-only summary once packing is confirmed in the Active Trip
    // context (user request: the 3rd step shows Gear Pack as a summary).
    // forceEdit (the summary card's ✏️ Edit Pack escape) re-opens the
    // interactive checklist; the dashboard slot (showConfirm false) and the
    // unconfirmed gear step stay interactive.
    var isSummary = props.mode === 'summary' || props.readOnly === true ||
      (showConfirm === true && confirmState.packedComplete === true && !props.forceEdit);
    if (isSummary) {
      _mountGearPackSummary(slotEl, props, allItems, packed, confirmState, draft, wxCtx, categorized);
      return;
    }

    var totalItems = filtered.length;
    var packedCount = 0;
    for (var pi = 0; pi < filtered.length; pi++) {
      if (packed[filtered[pi]._name] === true) packedCount++;
    }
    var pct = totalItems > 0 ? Math.round((packedCount / totalItems) * 100) : 0;

    // V3 parity: mobile sticky summary needs a carry-weight (packed, non-worn)
    // figure mirroring GearWeightWidget's BPW line.
    var wornState = _getWornState();
    var carryWt = 0;
    for (var iw = 0; iw < filtered.length; iw++) {
      var itw = filtered[iw];
      if (!itw || packed[itw._name] !== true) continue;
      var itwType = _wtType(itw);
      if ((wornState[itw._name] === true) || itwType === 'worn') continue;
      carryWt += Number(itw.weight || 0);
    }
    // Weather is "available" when the live service answered OR any trip draft
    // exists (the draft carries intensity-default temps even before a full
    // forecast); only a truly draft-less/live-less mount is Scenario B.
    var hasWeather = wxCtx.hasLive === true || !!draft;

    // Build HTML
    var body = '';
    // Weather banner (V3 parity — mockup .unified-weather): the advisory,
    // the yellow demo/API-key notice, and the collapsible forecast fold into
    // ONE banner so the weather surface reads as a single unit instead of
    // three stacked boxes. No-weather Scenario B keeps the standalone amber
    // banner (gp-wx-banner--nw carries the amber chrome).
    body += '<div class="gp-wx-banner' + (hasWeather ? '' : ' gp-wx-banner--nw') + (_gpWxBannerCollapsed ? ' gp-wx-collapsed' : '') + '">';
    // Canonical collapsible head (mirrors .ov-section-head): label + flex
    // rule + chevron pinned to the RIGHT. Click / Enter / Space toggles the
    // banner body (advisory + demo notice + forecast fold) below.
    body += '<div class="gp-wx-head" data-gp-wx-toggle="1" role="button" tabindex="0" aria-controls="gp-wx-body" aria-expanded="' + (_gpWxBannerCollapsed ? 'false' : 'true') + '">' +
      '<span class="lbl"><span class="ic" aria-hidden="true">' + (hasWeather ? '🌤️' : '⚠️') + '</span>Weather Briefing</span>' +
      '<span class="rule" aria-hidden="true"></span>' +
      '<span class="gp-wx-chevron" aria-hidden="true">▾</span>' +
      '</div>';
    body += '<div class="gp-wx-body" id="gp-wx-body">';
    body += _weatherContext(wxCtx, mustCount, autoCount, missingItems, hasWeather);
    if (hasWeather) {
      body += _weatherDemoNotice();
      body += '<div class="gp-fc' + (_gpFoldState ? ' gp-fc-closed' : '') + '" data-gp-fc="1">' +
        '<div class="gp-fc-head" data-gp-fc-toggle="1" role="button" tabindex="0" aria-expanded="' + (_gpFoldState ? 'false' : 'true') + '">' +
          '<span class="gp-fc-summary">' + _esc((wxCtx && (wxCtx.summary || wxCtx.condition)) || 'Forecast Window') + '</span>' +
        '</div>' +
        '<div class="gp-fc-body" id="gp-fc-body">' + _forecastPills(wxCtx) + '</div>' +
      '</div>';
    }
    body += '</div>';
    body += '</div>';

    body += '<div class="gp-progress-wrap">' +
      '<div class="gp-progress-track"><div class="gp-progress-fill" style="width:' + pct + '%;"></div></div>' +
      '<span class="gp-progress-count">' + packedCount + '<span class="gp-progress-sep">/</span><span class="gp-progress-total">' + totalItems + '</span></span>' +
      '<button type="button" class="gp-action-btn gp-btn-clear" data-gp-clear-all="1" title="Uncheck all items">\u2715 Clear packed</button>' +
      '</div>';

    // Quick Add Search
    body += _buildQuickAddBar();

    // Gear items
    body += _buildItems(categorized, packed, wxCtx, missingItems, draft);

    var confirmState = _readConfirmState();
    var preDeploy = confirmState.tripState !== 'active' && confirmState.tripState !== 'complete';
    if (showConfirm && preDeploy && !confirmState.packedComplete && totalItems > 0) {
      // User request: confirming with NOTHING packed still works (it is
      // just a confirm), but the button carries an orange warning tint, a
      // ⚠️ icon, and a tooltip so the user knows why. Confirming clears the
      // warning (the wrap re-renders as .gp-confirm-done).
      var gearEmpty = packedCount === 0;
      body += '<div class="gp-confirm-wrap' + (gearEmpty ? ' warn-empty' : '') + '">' +
        '<button type="button" class="gp-confirm-btn" data-gp-confirm="1"' +
          (gearEmpty ? ' title="No gear items packed yet — mark items in the checklist, then confirm."' : ' title="Confirm gear packing"') + '>' +
          (gearEmpty ? '&#9888;&#65039;' : '&#10003;') + ' Confirm Gear Packed (' + packedCount + '/' + totalItems + ')' +
        '</button>' +
        '<div class="gp-confirm-hint">' + (gearEmpty ? 'Nothing packed yet — mark items above, then confirm.' : 'Locks in your checklist and unlocks &#128640; Start Trip.') + '</div>' +
      '</div>';
    } else if (showConfirm && confirmState.packedComplete) {
      body += '<div class="gp-confirm-done">&#10003; Gear checklist confirmed</div>';
    }

    // Card wrapper (gp-card = widget-scoped hook so injected position:relative
    // never overrides the shell's .at-card for other consumers)
    var currentStrategy = 'balanced';
    try {
      currentStrategy = (window.localStorage && window.localStorage.getItem('td_gear_pack_strategy')) || 'balanced';
    } catch (_) {}

    var html = '<div class="at-card widget gp-card">' +
      '<div class="gp-main-header w-h">' +
        '<div class="gp-main-left">' +
          '<h3 class="gp-main-title">&#127754; Gear Pack</h3>' +
        '</div>' +
        '<div class="gp-main-actions">' +
          '<div class="gp-strategy-wrap strategy-wrap">' +
            '<button type="button" class="gp-action-btn strategy-trigger gp-strategy-trigger" data-gp-strategy-btn="1" title="Pack strategy" aria-label="Pack strategy">&#8943;</button>' +
            '<div class="strategy-menu gp-strategy-menu" hidden data-gp-strategy-menu="1">' +
              '<button type="button" class="strategy-item' + (currentStrategy === 'balanced' ? ' active' : '') + '" data-gp-strategy="balanced">' +
                '<span class="s-ico">&#9878;&#65039;</span>' +
                '<div class="s-txt"><strong>Balanced Pack</strong><span class="s-desc">Optimal comfort &amp; safety</span></div>' +
                '<span class="s-check">&#10003;</span>' +
              '</button>' +
              '<button type="button" class="strategy-item' + (currentStrategy === 'ultralight' ? ' active' : '') + '" data-gp-strategy="ultralight">' +
                '<span class="s-ico">&#129693;</span>' +
                '<div class="s-txt"><strong>Ultralight (Sub-4.5kg)</strong><span class="s-desc">Minimalist base weight optimization</span></div>' +
                '<span class="s-check">&#10003;</span>' +
              '</button>' +
              '<button type="button" class="strategy-item' + (currentStrategy === 'manual' ? ' active' : '') + '" data-gp-strategy="manual">' +
                '<span class="s-ico">&#128203;</span>' +
                '<div class="s-txt"><strong>Manual Checklist</strong><span class="s-desc">Custom packing without auto-adjustments</span></div>' +
                '<span class="s-check">&#10003;</span>' +
              '</button>' +
              '<div class="gp-strategy-divider"></div>' +
              '<button type="button" class="gp-strategy-action" data-gp-action="open-gear-closet">' +
                '<span class="s-ico">&#128718;</span>' +
                '<div class="s-txt"><strong>Gear Closet</strong><span class="s-desc">Open your full gear closet</span></div>' +
              '</button>' +
              '<button type="button" class="gp-strategy-action" data-gp-action="open-gear-optimizer">' +
                '<span class="s-ico">&#9881;&#65039;</span>' +
                '<div class="s-txt"><strong>Gear Optimizer</strong><span class="s-desc">Open the full gear matrix</span></div>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      // Mini version (data-widget-state="mini") — compact stat row shown
      // when the widget is collapsed via the ⋯ menu. Hidden by default.
      '<div class="widget-mini-preview gearpack-mini" data-gp-mini="1">' +
        '<span class="mp-ico" aria-hidden="true">' + (wxCtx && wxCtx.icon ? wxCtx.icon : '&#127754;') + '</span>' +
        '<span class="mp-k">Packed</span>' +
        '<span class="mp-v mp-timer">' + packedCount + '<span class="mp-sep">/</span>' + totalItems + '</span>' +
        (mustCount > 0 ? '<span class="mp-badge must">' + mustCount + ' must</span>' : '') +
        (autoCount > 0 ? '<span class="mp-badge auto">' + autoCount + ' auto</span>' : '') +
      '</div>' +
      body +
      // V3 parity: Fast Swap drawer — card-scoped overlay (the .at-card
      // backdrop-filter makes it a containing block for fixed descendants,
      // so the overlay is absolute within the card).
      '<div class="gp-swap-overlay" hidden>' +
        '<div class="gp-swap-drawer" role="dialog" aria-modal="true" aria-label="Swap item alternative">' +
          '<div class="gp-sd-header"><h3>&#128260; Swap Item Alternative</h3>' +
            '<button type="button" class="gp-sd-close" data-gp-swap-close aria-label="Close">&#10005;</button></div>' +
          '<div class="gp-sd-source">Replace <strong data-gp-swap-source>&mdash;</strong> with closet gear:</div>' +
          '<div class="gp-sd-options" data-gp-swap-options></div>' +
        '</div>' +
      '</div>' +
      // Inline weight picker overlay (V3 parity) — card-scoped so it closes
      // cleanly on re-mount; edits persist via the weight-override map.
      // The popover body is the canonical TripWeightPicker when loaded
      // (per-instance prefix), else the bespoke slider+stepper fallback.
      '<div class="gp-weight-overlay" hidden data-gp-weight-overlay>' +
        '<div class="gp-weight-popover" role="dialog" aria-modal="true" aria-label="Edit item weight">' +
          '<div class="gwp-head"><span class="gwp-title">&#9878;&#65039; Item Weight</span>' +
            '<button type="button" class="gwp-close" data-gp-weight-cancel aria-label="Close">&#10005;</button></div>' +
          _weightPickerBodyHtml(slotEl) +
        '</div>' +
      '</div>' +
    '</div>';

    slotEl.innerHTML = html;
    _updateMobileBar(packedCount, totalItems, carryWt, slotEl);

    // ── Wire event handlers ────────────────────────────────────────────
    var card = slotEl.querySelector('.at-card');
    if (!card) return;

    card.addEventListener('click', function (e) {
      // Close any open detail popover when clicking elsewhere in the card
      if (e.target.closest && !e.target.closest('.gp-detail-pop') && !e.target.closest('[data-gp-detail]')) {
        var popList = slotEl.querySelectorAll ? slotEl.querySelectorAll('.gp-detail-pop') : [];
        for (var pci = 0; pci < popList.length; pci++) {
          if (popList[pci] && !popList[pci].hidden) popList[pci].hidden = true;
        }
        var rowList = slotEl.querySelectorAll ? slotEl.querySelectorAll('.popover-open') : [];
        for (var rli = 0; rli < rowList.length; rli++) {
          if (rowList[rli] && rowList[rli].classList) rowList[rli].classList.remove('popover-open');
        }
      }

      // Weight cell → open the inline weight picker (V3 parity)
      var wtEl = e.target.closest && e.target.closest('.gp-weight');
      if (wtEl) {
        if (e.stopPropagation) e.stopPropagation();
        var wtName = wtEl.getAttribute ? wtEl.getAttribute('data-gp-wt-name') : '';
        var wtGrams = Number((wtEl.getAttribute && wtEl.getAttribute('data-gp-wt')) || 0);
        if (wtName) _openWeightPicker(slotEl, wtName, wtGrams);
        return;
      }

      // Weight picker −10 / +10 steppers
      var wtStepEl = e.target.closest && e.target.closest('[data-gp-weight-step]');
      if (wtStepEl) {
        if (e.stopPropagation) e.stopPropagation();
        var ovS = slotEl.querySelector('[data-gp-weight-overlay]');
        var numS = ovS && ovS.querySelector ? ovS.querySelector('[data-gp-weight-num]') : null;
        if (numS) {
          var deltaS = Number(wtStepEl.getAttribute ? wtStepEl.getAttribute('data-gp-weight-step') : 0);
          _setWeightPopoverValue(slotEl, (parseInt(numS.value, 10) || 0) + deltaS);
        }
        return;
      }

      // Weight picker cancel / ✕ close
      if (e.target.closest && e.target.closest('[data-gp-weight-cancel]')) {
        if (e.stopPropagation) e.stopPropagation();
        _closeWeightPicker(slotEl);
        return;
      }

      // Weight picker confirm → persist override and re-render
      if (e.target.closest && e.target.closest('[data-gp-weight-confirm]')) {
        if (e.stopPropagation) e.stopPropagation();
        var ovC = slotEl.querySelector('[data-gp-weight-overlay]');
        var numC = ovC && ovC.querySelector ? ovC.querySelector('[data-gp-weight-num]') : null;
        var gramsC = parseInt(numC ? numC.value : '0', 10) || 0;
        var wName = _weightActiveName;
        if (wName) {
          var wOver = _getWeightOverrides();
          wOver[wName] = gramsC;
          _setWeightOverrides(wOver);
        }
        _closeWeightPicker(slotEl);
        mountGearPackWidget(slotEl, props);
        _refreshSideWidgets();
        return;
      }

      // Weight picker backdrop click (outside the popover card)
      if (e.target.closest && e.target.closest('[data-gp-weight-overlay]') && !e.target.closest('.gp-weight-popover')) {
        _closeWeightPicker(slotEl);
        return;
      }

      // Clear all packed button
      if (e.target.closest('[data-gp-clear-all]')) {
        _writeChecklist({});
        try {
          if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
            window.lastApiResult.totalList.forEach(function(it) { it.packed = false; });
          }
        } catch (_) {}
        _capturePackSnapshot();
        mountGearPackWidget(slotEl, props);
        _refreshSideWidgets();
        if (window.globalShowToast) window.globalShowToast('\u21BA Checklist cleared', 'All items unmarked.');
        return;
      }

      // Strategy menu trigger
      var stratBtn = e.target.closest('[data-gp-strategy-btn]');
      if (stratBtn) {
        if (e.stopPropagation) e.stopPropagation();
        var sMenu = slotEl.querySelector('[data-gp-strategy-menu]');
        if (sMenu) sMenu.hidden = !sMenu.hidden;
        return;
      }

      // Strategy menu item chosen
      var stratItem = e.target.closest('[data-gp-strategy]');
      if (stratItem) {
        var stratKey = stratItem.getAttribute('data-gp-strategy') || 'balanced';
        try { window.localStorage.setItem('td_gear_pack_strategy', stratKey); } catch (_) {}
        var sMenu2 = slotEl.querySelector('[data-gp-strategy-menu]');
        if (sMenu2) sMenu2.hidden = true;

        if (stratKey === 'balanced') {
          var autoState = _getPackedState();
          var autoWorn = _getWornState();
          for (var abi = 0; abi < filtered.length; abi++) {
            var abItem = filtered[abi];
            if (!abItem || !abItem._name) continue;
            autoState[abItem._name] = true;
            var abLyr = _layer(abItem);
            if (abLyr.cls === 'active' || abLyr.cls === 'bottom' || abLyr.cls === 'shoes' || abLyr.cls === 'socks') {
              autoWorn[abItem._name] = true;
              abItem.weightType = 'worn';
            }
            if (abItem.packed !== undefined) abItem.packed = true;
          }
          _writeChecklist(autoState);
          try { window.localStorage.setItem('td_gear_worn_state', JSON.stringify(autoWorn)); } catch (_) {}
          if (window.globalShowToast) window.globalShowToast('\u2696 Balanced Pack', 'Recommended gear packed and worn layers set.');
        } else if (stratKey === 'ultralight') {
          var ulState = {};
          var ulWorn = _getWornState();
          for (var uli = 0; uli < filtered.length; uli++) {
            var ulItem = filtered[uli];
            if (!ulItem || !ulItem._name) continue;
            if (ulItem._badge === 'must' || (ulItem.weight && Number(ulItem.weight) < 250)) {
              ulState[ulItem._name] = true;
            }
            var ulLyr = _layer(ulItem);
            if (ulLyr.cls === 'active' || ulLyr.cls === 'bottom' || ulLyr.cls === 'shoes' || ulLyr.cls === 'socks') {
              ulWorn[ulItem._name] = true;
            }
          }
          _writeChecklist(ulState);
          try { window.localStorage.setItem('td_gear_worn_state', JSON.stringify(ulWorn)); } catch (_) {}
          if (window.globalShowToast) window.globalShowToast('\uD83E\uDEB6 Ultralight Pack', 'Optimized for sub-4.5kg base weight.');
        } else {
          if (window.globalShowToast) window.globalShowToast('\uD83D\uDCCB Manual Checklist', 'Pack items manually with custom settings.');
        }

        _capturePackSnapshot();
        mountGearPackWidget(slotEl, props);
        _refreshSideWidgets();
        return;
      }

      // Close strategy menu when clicking outside
      if (e.target.closest && !e.target.closest('.gp-strategy-wrap')) {
        var sMenuClose = slotEl.querySelector('[data-gp-strategy-menu]');
        if (sMenuClose && !sMenuClose.hidden) sMenuClose.hidden = true;
      }

      // Quick add item click (shared add-to-pack helper)
      var qaAddBtn = e.target.closest('[data-gp-qa-add]');
      if (qaAddBtn) {
        _addItemToPack(slotEl, props,
          qaAddBtn.getAttribute('data-gp-qa-add'),
          qaAddBtn.getAttribute('data-gp-qa-cat') || 'Essentials',
          Number(qaAddBtn.getAttribute('data-gp-qa-wt') || 100),
          allItems,
          qaAddBtn.getAttribute('data-gp-qa-sub') || '');
        return;
      }

      // Quick add no-match "add as new" (not-in-closet ghost)
      var qaAddGhostBtn = e.target.closest('[data-gp-qa-add-ghost]');
      if (qaAddGhostBtn) {
        _addGhostItemToPack(slotEl, props,
          qaAddGhostBtn.getAttribute('data-gp-qa-add-ghost'),
          'Other', 0, allItems);
        return;
      }

      // Quick add swap click
      var qaSwapBtn = e.target.closest('[data-gp-qa-swap]');
      if (qaSwapBtn) {
        var oldItemName = qaSwapBtn.getAttribute('data-gp-qa-swap');
        var newItemName = qaSwapBtn.getAttribute('data-gp-qa-swap-new');
        var newCat = qaSwapBtn.getAttribute('data-gp-qa-cat') || 'Essentials';
        var newWt = Number(qaSwapBtn.getAttribute('data-gp-qa-wt') || 0);
        var oldItem = _findFilteredItem(oldItemName, filtered) || { name: oldItemName, category: newCat };
        _swapActiveItem = oldItem;
        var fakeOptBtn = {
          getAttribute: function (attr) {
            if (attr === 'data-gp-swap-name') return newItemName;
            if (attr === 'data-gp-swap-cat') return newCat;
            if (attr === 'data-gp-swap-wt') return newWt;
            return null;
          }
        };
        _applySwap(slotEl, props, fakeOptBtn, allItems);
        return;
      }

      // Weather banner fold — canonical head toggle (chevron on the right)
      var wxToggle = e.target.closest('[data-gp-wx-toggle]');
      if (wxToggle) {
        var wxBanner = wxToggle.closest('.gp-wx-banner');
        if (wxBanner) {
          var wxClosed = wxBanner.classList.toggle('gp-wx-collapsed');
          wxToggle.setAttribute('aria-expanded', wxClosed ? 'false' : 'true');
          _gpWxBannerCollapsed = wxClosed;
          try { window.localStorage.setItem(GP_WX_BANNER_FOLD_KEY, wxClosed ? '1' : '0'); } catch (_) {}
        }
        return;
      }

      // Forecast fold toggle
      var fcToggle = e.target.closest('[data-gp-fc-toggle]');
      if (fcToggle) {
        var fcWrap = fcToggle.closest('[data-gp-fc]');
        if (fcWrap) {
          var isClosed = fcWrap.classList.toggle('gp-fc-closed');
          fcToggle.setAttribute('aria-expanded', isClosed ? 'false' : 'true');
          _gpFoldState = isClosed;
        }
        return;
      }

      // View summary button
      if (e.target.closest('[data-gp-action="view-summary"]')) {
        mountGearPackWidget(slotEl, Object.assign({}, props, { mode: 'summary' }));
        return;
      }

      // (Detail popover ✕ close is handled further down with the other
      // detail-pop branches: it must ALSO drop the row's .popover-open class
      // — hidden alone can't hide the pop, because the row-open rule uses
      // display:block !important which overrides the hidden attribute.)

      // Quick add clear button
      if (e.target.closest('.gp-qa-clear')) {
        var qaInp = slotEl.querySelector('.gp-qa-input');
        if (qaInp) {
          qaInp.value = '';
          var resBox = slotEl.querySelector('.gp-qa-results');
          if (resBox) resBox.hidden = true;
          var clrBtn = slotEl.querySelector('.gp-qa-clear');
          if (clrBtn) clrBtn.hidden = true;
          qaInp.focus();
        }
        return;
      }

      // Worn toggle
      var wornBtn = e.target.closest('[data-gp-worn]');
      if (wornBtn) {
        e.stopPropagation();
        var wName = wornBtn.getAttribute('data-gp-worn');
        if (wName) {
          var wState = _getWornState();
          wState[wName] = !(wState[wName] === true);
          try { window.localStorage.setItem('td_gear_worn_state', JSON.stringify(wState)); } catch (_) {}
          // Also update weightType in lastApiResult
          try {
            if (window.lastApiResult && window.lastApiResult.totalList) {
              for (var wi = 0; wi < window.lastApiResult.totalList.length; wi++) {
                var itName = (window.lastApiResult.totalList[wi].name || window.lastApiResult.totalList[wi].item || '');
                if (itName === wName) {
                  window.lastApiResult.totalList[wi].weightType = wState[wName] ? 'worn' : 'carry';
                }
              }
            }
          } catch (_) {}
          mountGearPackWidget(slotEl, props);
          _refreshSideWidgets();
        }
        return;
      }

      // Accordion header toggle. The ✚ add-icon (data-gp-focus-qa) lives
      // INSIDE the group header, so exclude it here — otherwise clicking ✚
      // would collapse the group before the focus handler below runs.
      var headerToggle = e.target.closest('[data-gp-toggle]');
      if (headerToggle && !e.target.closest('[data-gp-pack-cat]') && !e.target.closest('[data-gp-focus-qa]')) {
        var groupEl = headerToggle.closest('.gp-group');
        if (groupEl) {
          groupEl.classList.toggle('gp-collapsed');
          var chev = groupEl.querySelector('.gp-chevron');
          if (chev) chev.classList.toggle('gp-chev-open', !groupEl.classList.contains('gp-collapsed'));
        }
        return;
      }

      // Checkbox toggle (standard items use data-gp-cb; missing-item
      // checkboxes use data-gp-cb-pack — both toggle pack state). Regular item
      // rows carry data-gp-item; missing/recommendation rows carry data-gp-missing.
      var cb = e.target.closest('[data-gp-cb]');
      var recCb = cb ? null : e.target.closest('[data-gp-cb-pack]');
      if (cb || recCb) {
        var itemEl = (cb || recCb).closest('[data-gp-item]');
        // Missing/recommendation rows use data-gp-missing instead of data-gp-item
        if (!itemEl) itemEl = (cb || recCb).closest('[data-gp-missing]');
        if (!itemEl) return;
        var itemName = itemEl.getAttribute('data-gp-item') || itemEl.getAttribute('data-gp-missing');
        if (!itemName) return;
        var state = _getPackedState();
        state[itemName] = !(state[itemName] === true);
        _writeChecklist(state);
        // Unpacking a ghost (packed-not-in-closet item) removes it from the
        // ghost map too, or it would re-merge as an unchecked row on every
        // reload until deleted (reviewer nit).
        if (state[itemName] !== true) {
          try {
            var gm2 = _getGhostPacked();
            if (gm2[itemName]) { delete gm2[itemName]; _setGhostPacked(gm2); }
          } catch (_) {}
        }
        // Packing a NOT-IN-CLOSET recommendation (no closet match): ghost-pack
        // it so the row survives reloads, surfaces a warning toast, and renders
        // as a real packed row. Owned-match rows (item IS in the closet) just
        // write the checklist entry — no ghost, no warning.
        if (recCb && state[itemName] === true) {
          try {
            var _closetItems = _getOwnedClosetItems();
            var _inCloset = false;
            for (var ci = 0; ci < _closetItems.length; ci++) {
              if ((_closetItems[ci].name || _closetItems[ci].item || '') === itemName) { _inCloset = true; break; }
            }
            if (!_inCloset) {
              var _gm = _getGhostPacked();
              if (!_gm[itemName]) {
                var _mItem = null;
                for (var mi = 0; mi < _currentMissing.length; mi++) {
                  if (_currentMissing[mi]._name === itemName) { _mItem = _currentMissing[mi]; break; }
                }
                var _gWt = _mItem ? _typicalWeight(_mItem) : 0;
                _gm[itemName] = { cat: 'Clothing', wt: _gWt };
                _setGhostPacked(_gm);
                if (window.globalShowToast) {
                  window.globalShowToast('\u26A0 Packed \u2014 not in your closet', {
                    message: itemName + ' isn\u2019t in your gear closet (' + _fmtWt(_gWt) + '). Add it there to track it properly.',
                    variant: 'warn'
                  });
                }
              }
            }
          } catch (_) {}
        }
        // Also update lastApiResult if available
        try {
          if (window.lastApiResult && window.lastApiResult.totalList) {
            for (var ui = 0; ui < window.lastApiResult.totalList.length; ui++) {
              var uiName = (window.lastApiResult.totalList[ui].name || window.lastApiResult.totalList[ui].item || '');
              if (uiName === itemName) {
                window.lastApiResult.totalList[ui].packed = state[itemName];
              }
            }
          }
        } catch (_) {}
        // Re-render
        mountGearPackWidget(slotEl, props);
        // Refresh side widgets
        _refreshSideWidgets();
        return;
      }

      // Pack-all button — ONLY the group-header button (.gp-pack-btn). The
      // missing/owned-match rows ALSO carry data-gp-pack-cat (rowPackAttr,
      // used by the group query to count missing items per category); exclude
      // them here so clicking a row doesn't trigger the whole-group pack.
      var packCatBtn = e.target.closest('.gp-pack-btn[data-gp-pack-cat]');
      if (packCatBtn) {
        var packCat = packCatBtn.getAttribute('data-gp-pack-cat');
        if (packCat) {
          var pState = _getPackedState();
          var pItems = categorized[packCat] || [];
          for (var pi2 = 0; pi2 < pItems.length; pi2++) {
            if (pItems[pi2] && pItems[pi2]._name) {
              pState[pItems[pi2]._name] = true;
              if (pItems[pi2].packed !== undefined) pItems[pi2].packed = true;
            }
          }
          _writeChecklist(pState);
          _capturePackSnapshot();
          mountGearPackWidget(slotEl, props);
          _refreshSideWidgets();
          if (window.globalShowToast) window.globalShowToast('\u2713 Category packed', 'All ' + _catLabel(packCat) + ' items marked packed.');
        }
        return;
      }

      // Pack single IN-CLOSET recommended item: updates checklist AND
      // totalList (if present), exactly like the missing-row Pack CTA.
      var packBtn = e.target.closest('[data-gp-pack]');
      if (packBtn) {
        _addItemToPack(slotEl, props,
          packBtn.getAttribute('data-gp-pack'),
          packBtn.getAttribute('data-gp-pack-cat') || 'Essentials',
          Number(packBtn.getAttribute('data-gp-pack-wt') || 100),
          allItems);
        return;
      }

      // Swap a MISSING recommended item with a closet alternative. Must run
      // before the open-gear-closet branch: the swap button lives inside the
      // missing row whose container also carries data-gp-action.
      var missSwapBtn = e.target.closest('[data-gp-missing-swap]');
      if (missSwapBtn) {
        var msName = missSwapBtn.getAttribute('data-gp-missing-swap') || '';
        var msItem = null;
        for (var msi = 0; msi < missingItems.length; msi++) {
          if (missingItems[msi] && missingItems[msi]._name === msName) { msItem = missingItems[msi]; break; }
        }
        if (msItem) _openSwapDrawer(slotEl, msItem, filtered);
        return;
      }

      // Strategy menu "Gear Optimizer" row: open the matrix full panel.
      var optLink = e.target.closest('[data-gp-action="open-gear-optimizer"]');
      if (optLink) {
        if (typeof window !== 'undefined') {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            try { window.globalRightInspector.mountPanel('gear-optimizer'); return; } catch (_) {}
          }
          if (window.globalShowPanel && typeof window.globalShowPanel === 'function') {
            try { window.globalShowPanel('gear-optimizer'); return; } catch (_) {}
          }
        }
        return;
      }

      // Open gear closet link in pin row
      var pinLink = e.target.closest('[data-gp-action="open-gear-closet"]');
      if (pinLink) {
        // + Add to Closet on a missing mandatory item: open the Add Gear
        // dialog PRE-FILLED with the item's name + category so the user only
        // fills in the weight and saves (dialog-based creation, same as the
        // Gear Closet toolbar). Plain "Open Gear Closet" links (pin row)
        // keep opening the gear panel below.
        var missingRow = pinLink.closest ? pinLink.closest('.gp-item-missing') : null;
        if (missingRow) {
          var missingName = missingRow.getAttribute('data-gp-missing') || '';
          var groupEl = missingRow.closest ? missingRow.closest('.gp-group') : null;
          var missingCat = groupEl ? groupEl.getAttribute('data-gp-cat') : '';
          // globalShowAddGearModalWithPrefilledItem opens the Add Gear dialog
          // in CREATE mode with the name + category pre-filled (_forceCreate
          // keeps the "➕ Create New Gear Item" chrome + add RPC even though a
          // name is present); _defaultGearSaveRefresh inside it invalidates the
          // gear cache before our callback, so the re-mount picks up the item.
          if (missingName && typeof window.globalShowAddGearModalWithPrefilledItem === 'function') {
            try {
              // Rich prefill: the missing row's SUGGEST entry (when the pick
              // matches the shared catalog) carries the recommended weight +
              // rated temp/activity span + layer, so the create dialog opens
              // fully populated — name, grams, subcategory, rated conditions.
              // Non-catalog rows (e.g. Active Baselayer) fall back to the
              // name + category only.
              var prefill = {
                name: missingName,
                category: missingCat || 'Essentials 🧭'
              };
              var sug = _suggestForName(missingName);
              if (sug) {
                var sg = parseFloat(String(sug.wt || '')) || 0;
                if (sg) prefill.weight = sg;
                if (sug.temp && sug.temp.length) {
                  var toks = [];
                  var gk2 = _gk();
                  for (var ti2 = 0; ti2 < sug.temp.length; ti2++) {
                    toks.push((gk2 && gk2.TEMP_TOKEN_BY_KEY && gk2.TEMP_TOKEN_BY_KEY[sug.temp[ti2]]) || sug.temp[ti2]);
                  }
                  prefill.bestForTemp = toks.join(';');
                }
                if (sug.act && sug.act.length) prefill.bestForActivity = sug.act.join(';');
                var sub = GP_LAYER_SUB[sug.layer];
                if (sub) prefill.subcategory = sub;
              }
              window.globalShowAddGearModalWithPrefilledItem(prefill, function () {
                // Auto-pack the item the user just created so the missing row
                // is resolved AND checked in one step ("how do I pack it?" —
                // add-to-closet now packs too).
                try {
                  var pkState = _getPackedState();
                  pkState[missingName] = true;
                  _writeChecklist(pkState);
                } catch (_) {}
                // Re-mount so the newly added item replaces its missing row.
                try { mountGearPackWidget(slotEl, props); } catch (_) {}
                _refreshSideWidgets();
              });
            } catch (_) {}
            return;
          }
          // Legacy fallback: the prefill helper isn't loaded yet.
          if (missingName && typeof window.globalShowEditGearModal === 'function') {
            try {
              window.globalShowEditGearModal({
                brand: '',
                name: missingName,
                displayName: '',
                category: missingCat || 'Essentials 🧭',
                weight: 0,
                price: '',
                desc: '',
                imgUrl: '',
                url: '',
                bestForTemp: 'any',
                bestForActivity: 'any',
                weightType: 0,
                quantity: 1,
                unit: 'g',
                tags: []
              }, function () {
                // Legacy fallback: same auto-pack as the prefill helper path.
                try {
                  var pkState2 = _getPackedState();
                  pkState2[missingName] = true;
                  _writeChecklist(pkState2);
                } catch (_) {}
                try { mountGearPackWidget(slotEl, props); } catch (_) {}
                _refreshSideWidgets();
              });
            } catch (_) {}
            return;
          }
        }
        try {
          if (window.globalShowPanel && typeof window.globalShowPanel === 'function') {
            window.globalShowPanel('gear');
          }
        } catch (_) {}
        return;
      }

      // UX audit Rec 4: Confirm Gear Packed
      if (e.target.closest('[data-gp-confirm]')) {
        if (window.globalFinishPacking && typeof window.globalFinishPacking === 'function') {
          try { window.globalFinishPacking(); } catch (_) {}
        } else {
          _persistConfirm({ packedComplete: true });
          try {
            if (window.globalShowToast) {
              window.globalShowToast('\u2713 Gear packed', 'All recommended gear is packed. You\u2019re ready to start!');
            }
          } catch (_) {}
        }
        // Baseline the pack for the closet-drift toasts on the next return.
        _capturePackSnapshot();
        mountGearPackWidget(slotEl, props);
        return;
      }

      // Swap item (detail-popover button): the rules-based LogicTuner is
      // retired (Gear Optimizer is now a matrix derived from the Gear Closet),
      // so swap always uses the in-widget swap drawer with closet alternatives.
      var swapBtn = e.target.closest('[data-gp-swap]');
      if (swapBtn) {
        var swName = swapBtn.getAttribute('data-gp-swap');
        var swItem = swName ? _findFilteredItem(swName, filtered) : null;
        if (swItem) _openSwapDrawer(slotEl, swItem, filtered, wxCtx);
        return;
      }

      // Edit the packed item in the canonical GearEditDialog (user request:
      // the popover ✏️ Edit previously only opened the gear panel). Mirrors
      // GearClosetPanel._openEditForm — same item payload, and the widget
      // re-mounts on save so the pack reflects the edit.
      var editBtn = e.target.closest('[data-gp-edit]');
      if (editBtn) {
        var editName = editBtn.getAttribute('data-gp-edit');
        var editItem = editName ? _findFilteredItem(editName, filtered) : null;
        if (editItem && typeof window.globalShowEditGearModal === 'function') {
          try {
            window.globalShowEditGearModal(_itemForDialog(editItem), function () {
              try { mountGearPackWidget(slotEl, props); } catch (_) {}
              _refreshSideWidgets();
            });
          } catch (_) {}
        }
        return;
      }

      // Full Details (detail-popover): open the canonical item modal — it
      // shows every field (photo, brand, category, weight, temp, tags, link).
      var fullBtn = e.target.closest('[data-gp-detail-full]');
      if (fullBtn) {
        var fullName = fullBtn.getAttribute('data-gp-detail-full');
        var fullItem = fullName ? _findFilteredItem(fullName, filtered) : null;
        if (fullItem && typeof window.globalShowEditGearModal === 'function') {
          try { window.globalShowEditGearModal(_itemForDialog(fullItem)); } catch (_) {}
        }
        return;
      }

      var missingSwapBtn = e.target.closest('[data-gp-missing-swap]');
      if (missingSwapBtn) {
        var msName = missingSwapBtn.getAttribute('data-gp-missing-swap');
        if (msName) {
          var msItem = null;
          for (var mi = 0; mi < (missingItems || []).length; mi++) {
            if (missingItems[mi] && missingItems[mi]._name === msName) {
              msItem = missingItems[mi];
              break;
            }
          }
          if (!msItem) msItem = { _name: msName, name: msName, category: 'Clothing' };
          _openSwapDrawer(slotEl, msItem, filtered, wxCtx);
        }
        return;
      }

      // Close detail popover button
      if (e.target.closest('[data-gp-detail-close]')) {
        if (e.stopPropagation) e.stopPropagation();
        var pRow = e.target.closest('.gp-item');
        if (pRow) {
          pRow.classList.remove('popover-open');
          var pPop = pRow.querySelector('.gp-detail-pop');
          if (pPop) pPop.hidden = true;
        }
        return;
      }

      // Swap option chosen
      var optBtn = e.target.closest('[data-gp-swap-opt]');
      if (optBtn) {
        _applySwap(slotEl, props, optBtn, filtered);
        return;
      }

      // Close swap drawer (✕ button or backdrop)
      if (e.target.closest('[data-gp-swap-close]') || (e.target.classList && e.target.classList.contains('gp-swap-overlay'))) {
        _closeSwapDrawer(slotEl);
        return;
      }

      // Delete item from pack
      var delBtn = e.target.closest('[data-gp-delete]');
      if (delBtn) {
        _deleteItemFromPack(slotEl, props, delBtn.getAttribute('data-gp-delete'));
        return;
      }

      // Detail popover toggle
      var detBtn = e.target.closest('[data-gp-detail]');
      if (detBtn) {
        if (e.stopPropagation) e.stopPropagation();
        var detRow = detBtn.closest ? (detBtn.closest('.gp-item') || detBtn.closest('[data-gp-item]')) : null;
        if (detRow) {
          var pop = detRow.querySelector ? detRow.querySelector('.gp-detail-pop') : null;
          var wasOpen = pop && !pop.hidden;
          var allPops = slotEl.querySelectorAll ? slotEl.querySelectorAll('.gp-detail-pop') : [];
          for (var ppi = 0; ppi < allPops.length; ppi++) {
            if (allPops[ppi] && !allPops[ppi].hidden) allPops[ppi].hidden = true;
          }
          var allRows = slotEl.querySelectorAll ? (slotEl.querySelectorAll('.gp-item') || slotEl.querySelectorAll('[data-gp-item]')) : [];
          for (var ri = 0; ri < allRows.length; ri++) {
            if (allRows[ri] && allRows[ri].classList) allRows[ri].classList.remove('popover-open');
          }
          if (!wasOpen && pop) {
            try {
              if (detRow.getBoundingClientRect) {
                var rowRect = detRow.getBoundingClientRect();
                if (window.innerHeight - rowRect.bottom < 220) {
                  pop.style.top = 'auto';
                  pop.style.bottom = 'calc(100% + 4px)';
                } else {
                  pop.style.top = 'calc(100% + 4px)';
                  pop.style.bottom = 'auto';
                }
              }
            } catch (_) {}
            pop.hidden = false;
            if (detRow.classList) detRow.classList.add('popover-open');
          }
        }
        return;
      }

      // Category group header click: toggle collapse AND trigger bidirectional side-panel highlight
      var grpH = e.target.closest('.gp-group-h');
      if (grpH && !e.target.closest('.gp-pack-btn') && !e.target.closest('[data-gp-focus-qa]')) {
        var grp = grpH.closest('.gp-group');
        if (grp) {
          var catKey = grp.getAttribute('data-gp-cat') || '';
          if (catKey && typeof document !== 'undefined') {
            try {
              var sideCatRow = document.querySelector('#at-side-category-content [data-gc-cat="' + catKey + '"]') ||
                               document.querySelector('#at-side-category-content [data-gc-cat^="' + catKey.split(' ')[0] + '"]');
              if (sideCatRow) {
                sideCatRow.classList.add('gc-row-highlight');
                setTimeout(function () { sideCatRow.classList.remove('gc-row-highlight'); }, 1400);
                if (typeof sideCatRow.scrollIntoView === 'function') {
                  sideCatRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
              }
            } catch (_) {}
          }
        }
      }

      // Group header add-icon (✚) → focus the quick-add search prefilled with
      // the group's category, so the user can pick a closet item to add there.
      var addIcon = e.target.closest('[data-gp-focus-qa]');
      if (addIcon) {
        var addGrp = addIcon.closest ? addIcon.closest('.gp-group') : null;
        var addCat = addGrp ? (addGrp.getAttribute('data-gp-cat') || '') : '';
        var qaInp = slotEl.querySelector('.gp-qa-input');
        if (qaInp) {
          qaInp.value = _catLabel(addCat);
          if (qaInp.focus) qaInp.focus();
          if (qaInp.scrollIntoView) { try { qaInp.scrollIntoView({ block: 'nearest' }); } catch (_) {} }
          if (typeof renderQaResults === 'function') renderQaResults(qaInp.value);
        }
        return;
      }
    });

    // Wire quick-add input searching
    var qaInput = slotEl.querySelector('.gp-qa-input');
    var qaResults = slotEl.querySelector('.gp-qa-results');
    var qaClear = slotEl.querySelector('.gp-qa-clear');
    var allCloset = _getAllClosetItems();

    function renderQaResults(term) {
      if (!qaResults) return;
      var rawTerm = (term || '').trim();
      term = rawTerm.toLowerCase();
      if (!term) {
        qaResults.hidden = true;
        if (qaClear) qaClear.hidden = true;
        return;
      }
      var matches = allCloset.filter(function (it) {
        var nm = (it.name || it.item || '').toLowerCase();
        var cat = (it.category || '').toLowerCase();
        return nm.indexOf(term) >= 0 || cat.indexOf(term) >= 0;
      });
      if (qaClear) qaClear.hidden = false;
      qaResults.hidden = false;
      if (qaInput && qaResults) {
        try {
          var rect = qaInput.getBoundingClientRect();
          if (window.innerHeight - rect.bottom < 240) {
            qaResults.style.top = 'auto';
            qaResults.style.bottom = 'calc(100% + 4px)';
          } else {
            qaResults.style.top = 'calc(100% + 4px)';
            qaResults.style.bottom = 'auto';
          }
        } catch (_) {}
      }
      if (!matches.length) {
        // No-match → offer an "add as new (not in closet)" action so a typed
        // item that isn't in the closet can still be packed.
        qaResults.innerHTML = '<div class="gp-qa-empty">No matching items in your gear closet.</div>' +
          (rawTerm ? '<button type="button" class="gp-qa-add-new" data-gp-qa-add-ghost="' + _esc(rawTerm) + '">＋ Add "' + _esc(rawTerm) + '" to pack</button>' : '');
        return;
      }
      var rHtml = '';
      matches.slice(0, 20).forEach(function (m) {
        var mName = m.name || m.item || '';
        var mCat = _catLabel(m.category || 'Essentials');
        var mSub = _subCaption(m) || (m.subcategory ? String(m.subcategory) : '');
        var mWt = Number(m.weight || 0);

        // Collision check with current pack items
        var collisionItem = null;
        var mSubLower = mSub.toLowerCase().trim();
        var mLyr = _layer(m);
        for (var fi = 0; fi < filtered.length; fi++) {
          var fItem = filtered[fi];
          if (!fItem) continue;
          var fSub = _subCaption(fItem) || (fItem.subcategory ? String(fItem.subcategory) : '');
          var fSubLower = fSub.toLowerCase().trim();
          if (mSubLower && fSubLower && (mSubLower.indexOf(fSubLower) >= 0 || fSubLower.indexOf(mSubLower) >= 0)) {
            collisionItem = fItem;
            break;
          } else if (mLyr && mLyr.cls !== 'accessory' && _layer(fItem).cls === mLyr.cls) {
            collisionItem = fItem;
            break;
          }
        }

        var actionBtns = '';
        if (collisionItem && collisionItem._name !== mName) {
          var colDelta = mWt - Number(collisionItem.weight || 0);
          var deltaLabel = _fmtDelta(colDelta);
          var deltaCls = colDelta <= 0 ? 'saved' : 'heavier';
          actionBtns = '<div class="gp-qa-actions-multi">' +
            '<button type="button" class="gp-qa-btn gp-qa-btn-swap ' + deltaCls + '" data-gp-qa-swap="' + _esc(collisionItem._name) + '" data-gp-qa-swap-new="' + _esc(mName) + '" data-gp-qa-cat="' + _esc(m.category || 'Essentials') + '" data-gp-qa-wt="' + mWt + '" title="Swap out ' + _esc(collisionItem._name) + ' (' + deltaLabel + ')">&#128260; Swap</button>' +
            '<button type="button" class="gp-qa-btn gp-qa-btn-second" data-gp-qa-add="' + _esc(mName) + '" data-gp-qa-cat="' + _esc(m.category || 'Essentials') + '" data-gp-qa-wt="' + mWt + '" data-gp-qa-sub="' + _esc(mSub) + '" title="Add as 2nd item of this subcategory">&#xFF0B; 2nd</button>' +
          '</div>';
        } else {
          actionBtns = '<button type="button" class="gp-qa-btn" data-gp-qa-add="' + _esc(mName) + '" data-gp-qa-cat="' + _esc(m.category || 'Essentials') + '" data-gp-qa-wt="' + mWt + '" data-gp-qa-sub="' + _esc(mSub) + '">\uFF0B Add</button>';
        }

        rHtml += '<div class="gp-item gp-qa-result">' +
          '<span class="gp-qa-ico">' + _thumb(m) + '</span>' +
          '<div class="gp-qa-info"><strong class="gp-qa-name">' + _esc(mName) + '</strong><span class="gp-qa-cat">' + _esc(mSub ? mSub + ' · ' + mCat : mCat) + '</span></div>' +
          '<span class="gp-qa-wt">' + _fmtWt(mWt) + '</span>' +
          actionBtns +
        '</div>';
      });
      qaResults.innerHTML = rHtml;
    }

    if (qaInput) {
      qaInput.addEventListener('input', function () { renderQaResults(qaInput.value); });
      qaInput.addEventListener('focus', function () { if (qaInput.value) renderQaResults(qaInput.value); });
    }

    // Weight picker slider + numeric input keep the popover value in sync.
    var wtSlider = slotEl.querySelector('[data-gp-weight-slider]');
    var wtNum = slotEl.querySelector('[data-gp-weight-num]');
    if (wtSlider && wtSlider.addEventListener) {
      wtSlider.addEventListener('input', function () { _setWeightPopoverValue(slotEl, parseInt(wtSlider.value, 10)); });
    }
    if (wtNum && wtNum.addEventListener) {
      wtNum.addEventListener('input', function () { _setWeightPopoverValue(slotEl, parseInt(wtNum.value, 10)); });
    }

    // Keyboard
    card.addEventListener('keydown', function (e) {
      // A11y: Esc closes the swap drawer and restores focus to the trigger.
      if (e.key === 'Escape') {
        var ovK = slotEl.querySelector ? slotEl.querySelector('.gp-swap-overlay') : null;
        if (ovK && !ovK.hidden) { _closeSwapDrawer(slotEl); return; }
      }
      if (e.key === 'Enter' || e.key === ' ') {
        // Weather banner head is a role=button — Enter/Space toggles the fold
        // via the same delegated click path (the click bubbles to the card).
        var wxHead = e.target.closest('[data-gp-wx-toggle]');
        if (wxHead) { e.preventDefault(); wxHead.click(); return; }
        var cb = e.target.closest('[data-gp-cb]');
        // Recommendation-row pack checkboxes (data-gp-cb-pack) behave like
        // the real ones: Enter/Space clicks them, and the click bubbles to
        // the row's action (Pack / Add to Closet).
        var recCb = cb ? null : e.target.closest('[data-gp-cb-pack]');
        if (cb || recCb) { e.preventDefault(); (cb || recCb).click(); }
      }
    });
  }

  function unmountGearPackWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
    _removeMobileBar(slotEl);
  }

  // ── Inject styles ────────────────────────────────────────────────────
  var STYLE_ID = 'gp-widget-styles';
  if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) {
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent =
      '.widget .w-h.gp-main-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:16px; gap:8px; flex-wrap:wrap; padding-bottom:0; border-bottom:none; position:relative; } ' +
      // V3 parity: the shell's .widget .w-h chrome (0,2,0) would beat the
      // plain .gp-main-header (0,1,0) and add a divider + bottom padding that
      // pushes the row's visual center off. Scoped under .widget .w-h so this
      // rule WINS the cascade; the ⋯ trigger centers via margin-left:auto.
      '.gp-main-left { display:flex; align-items:center; gap:10px; min-width:0; } ' +
      '.gp-main-title { font-family:Outfit,sans-serif; font-weight:850; font-size:15px; line-height:1.1; letter-spacing:0.8px; text-transform:uppercase; color:var(--text-primary,#f8fafc); margin:0; display:flex; align-items:center; gap:8px; } ' +
      // The actions row right-justifies (margin-left:auto absorbs the
      // header's free space). The SHARED .widget .w-h .wam-trigger rule also
      // sets margin-left:auto — neutralize it in this header scope, or the
      // ⋯ would steal the auto space and the buttons would hug the title
      // instead of the right edge. margin-top/bottom:0 too: the ⋯ is a
      // <button>, so the same legacy `button { margin-top:25px }` rule that
      // pushed the action buttons down would leave it misaligned against them.
      '.widget .w-h.gp-main-header .wam-trigger { margin-left:0; margin-top:0; margin-bottom:0; } ' +
      '.gp-main-actions { display:flex; align-items:center; gap:6px; flex-shrink:0; margin-left:auto; } ' +
      // width:auto + margin:0 + flex:0 0 auto + white-space:nowrap neutralize
      // the legacy unscoped `button { width:100%; margin-top:25px }` /
      // `input, select, button { width:100%; margin-top:10px; padding:20px;
      // font-size:20px }` from _forms.css — otherwise the buttons stretch
      // full-width and get pushed down inside the row (same pattern as the
      // .gp-qa-btn reset below).
      '.gp-action-btn { font-size:9.5px; font-weight:800; letter-spacing:0.5px; padding:5px 12px; border-radius:6px; border:1px solid rgba(255,255,255,0.06); background:rgba(255,255,255,0.04); color:var(--text-secondary,#94a3b8); cursor:pointer; transition:all 0.15s; text-transform:uppercase; user-select:none; width:auto; margin:0; flex:0 0 auto; white-space:nowrap; font-family:inherit; } ' +
      '.gp-action-btn:hover { background:rgba(255,255,255,0.08); color:var(--text-primary,#f8fafc); border-color:rgba(255,255,255,0.15); } ' +
      '.gp-btn-clear { color:#fca5a5; border-color:rgba(239,68,68,0.2); background:rgba(239,68,68,0.05); } ' +
      '.gp-btn-clear:hover { background:rgba(239,68,68,0.12); border-color:rgba(239,68,68,0.35); color:#fca5a5; } ' +
      '.gp-btn-balance { color:var(--accent,#06b6d4); border-color:rgba(6,182,212,0.2); background:rgba(6,182,212,0.06); } ' +
      '.gp-btn-balance:hover { background:rgba(6,182,212,0.14); border-color:rgba(6,182,212,0.4); color:var(--accent,#06b6d4); } ' +
      '.gp-strategy-wrap { position:relative; } ' +
      '.gp-strategy-trigger { font-size:14px; letter-spacing:1px; padding:2px 10px; line-height:1.6; } ' +
      '.gp-strategy-menu { position:absolute; right:0; top:calc(100% + 6px); min-width:230px; max-width:calc(100vw - 16px); z-index:120; background:#131d2f; border:1px solid rgba(255,255,255,0.14); border-radius:12px; padding:6px; box-shadow:0 16px 40px rgba(0,0,0,0.6); } ' +
      '.gp-strategy-menu[hidden] { display:none; } ' +
      // .gp-strategy-action (Gear Closet / Gear Optimizer rows) shares the
      // strategy-item structure — base + inner (s-ico / s-txt / s-desc)
      // rules are grouped so the action rows render with the same styling.
      '.strategy-item, .gp-strategy-action { display:flex; align-items:center; gap:9px; width:100%; padding:8px 9px; border-radius:8px; cursor:pointer; background:none; border:none; text-align:left; font-family:inherit; color:inherit; transition:background 0.15s; margin:0; } ' +
      '.strategy-item:hover, .gp-strategy-action:hover { background:rgba(255,255,255,0.06); } ' +
      '.strategy-item.active { background:rgba(16,185,129,0.08); } ' +
      '.strategy-item .s-ico, .gp-strategy-action .s-ico { font-size:14px; flex-shrink:0; } ' +
      '.strategy-item .s-txt, .gp-strategy-action .s-txt { flex:1; min-width:0; } ' +
      '.strategy-item .s-txt strong, .gp-strategy-action .s-txt strong { display:block; font-size:11px; font-weight:800; color:var(--text-primary,#f8fafc); } ' +
      '.strategy-item .s-desc, .gp-strategy-action .s-desc { font-size:9.5px; color:var(--text-tertiary,#64748b); line-height:1.4; } ' +
      '.strategy-item .s-check { font-size:12px; font-weight:900; color:var(--success,#34d399); opacity:0; flex-shrink:0; } ' +
      '.strategy-item.active .s-check { opacity:1; } ' +
      '.gp-strategy-divider { height:1px; background:rgba(255,255,255,0.06); margin:4px 0; } ' +
      '.gp-weight { cursor:pointer; border-bottom:1px dashed rgba(255,255,255,0.15); transition:all 0.15s; padding-bottom:1px; } ' +
      '.gp-weight:hover { border-bottom-color:var(--accent,#06b6d4); color:var(--text-primary,#f8fafc); } ' +
      '.gp-item-missing { animation:ghostPulse 2.5s ease-in-out infinite; } ' +
      '@keyframes ghostPulse { 0%, 100% { border-color:rgba(168,85,247,0.35); box-shadow:0 0 8px rgba(168,85,247,0.08); } 50% { border-color:rgba(168,85,247,0.55); box-shadow:0 0 16px rgba(168,85,247,0.2); } } ' +
      '.gp-quick-add-bar { position:relative; margin-bottom:14px; } ' +
      '.gp-qa-icon { position:absolute; left:12px; top:50%; transform:translateY(-50%); font-size:14px; opacity:0.7; flex-shrink:0; color:var(--accent,#06b6d4); line-height:1; pointer-events:none; } ' +
      // The quick-add input IS the canonical search input
      // (.search-input-canonical from _shared-ui.css), so it matches every
      // other search field in the app (icon left, clear right, focus ring).
      // .gp-qa-input stays as the JS/audit hook; margin:0 here neutralizes
      // the legacy unscoped `input, select, button { margin-top:10px }` from
      // _forms.css (the canonical class doesn't set margin — panels scope
      // the same neutralizer, e.g. .cel-full-toolbar input).
      // Audit note: `.quick-add-bar input` remains skipped in
      // audit-mockup-parity because the mockup renders the input as a
      // transparent flex-bar child while the real impl is the boxed
      // canonical input (deliberate technique deviation, same visual).
      '.gp-quick-add-bar .search-input-canonical { margin:0; } ' +
      // Clear button follows the canonical pill (mockup .qa-clear): subtle
      // surface bg, hover lift, absolutely positioned over the input's right
      // padding. Shown only while there is a search term (hidden attr).
      '.gp-qa-clear { position:absolute; right:10px; top:50%; transform:translateY(-50%); width:auto; margin:0; background:rgba(255,255,255,0.06); border:none; color:var(--text-tertiary,#64748b); cursor:pointer; font-size:10px; font-weight:800; padding:2px 8px; border-radius:6px; font-family:inherit; } ' +
      '.gp-qa-clear:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.12); } ' +
      '.gp-qa-results { position:absolute; top:calc(100% + 4px); left:0; right:0; background:#0f172a; border:1px solid rgba(6,182,212,0.25); border-radius:var(--radius-sm,8px); padding:6px; display:flex; flex-direction:column; gap:4px; z-index:40; box-shadow:0 12px 28px rgba(0,0,0,0.5); max-height:220px; overflow-y:auto; } ' +
      // display:flex above would override the `hidden` attribute (author CSS
      // beats the UA [hidden] rule), leaving a permanently visible blank box
      // before the user types. Explicit guard keeps `hidden` authoritative.
      '.gp-qa-results[hidden] { display:none; } ' +
      // gp-item provides the row layout (flex, centered, gap, padding,
      // hover/active); gp-qa-result keeps only its dropdown-specific
      // surface props (user request: all rows share the gp-item contract).
      '.gp-qa-result { border-radius:8px; background:rgba(255,255,255,0.02); transition:background 0.12s; } ' +
      '.gp-qa-result > * { margin-top:0; margin-bottom:0; } ' +
      '.gp-qa-result:hover { background:rgba(6,182,212,0.08); } ' +
      '.gp-qa-ico { width:30px; height:30px; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.06); display:flex; align-items:center; justify-content:center; font-size:14px; flex-shrink:0; } ' +
      '.gp-qa-info { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; } ' +
      '.gp-qa-name { display:block; font-size:12px; font-weight:600; color:var(--text-primary,#f8fafc); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } ' +
      '.gp-qa-cat { font-size:10px; font-weight:600; color:var(--text-tertiary,#64748b); text-transform:uppercase; letter-spacing:0.3px; } ' +
      '.gp-qa-wt { font-family:ui-monospace,monospace; font-size:10px; font-weight:700; color:var(--text-tertiary,#64748b); margin-right:4px; flex-shrink:0; } ' +
      '.gp-qa-btn { width:auto; margin:0; font-size:10px; font-weight:800; padding:5px 10px; border-radius:6px; border:1px solid rgba(6,182,212,0.3); background:rgba(6,182,212,0.12); color:var(--accent,#06b6d4); cursor:pointer; transition:all 0.12s; flex-shrink:0; white-space:nowrap; font-family:inherit; } ' +
      '.gp-qa-btn:hover { background:rgba(6,182,212,0.25); color:#fff; border-color:var(--accent,#06b6d4); } ' +
      '.gp-qa-empty { font-size:11px; color:var(--text-tertiary,#64748b); text-align:center; padding:10px 12px; } ' +
      '.gp-qa-add-new { display:block; width:100%; margin:4px 0 0; padding:8px 12px; border-radius:8px; font-size:11px; font-weight:800; cursor:pointer; background:rgba(168,85,247,0.12); border:1px dashed rgba(168,85,247,0.4); color:#c4b5fd; font-family:inherit; transition:all 0.15s; } ' +
      '.gp-qa-add-new:hover { background:rgba(168,85,247,0.22); border-color:rgba(168,85,247,0.6); color:#ddd6fe; } ' +
      '.gp-wx-banner { display:flex; flex-direction:column; gap:10px; margin-bottom:14px; padding:12px 14px; background:linear-gradient(135deg,rgba(6,182,212,0.08),rgba(15,23,42,0.6)); border:1px solid rgba(6,182,212,0.14); border-radius:var(--radius,12px); } ' +
      '.gp-wx-banner--nw { background:linear-gradient(135deg,rgba(245,158,11,0.06),transparent 100%); border:1px solid rgba(245,158,11,0.12); } ' +
      // Canonical collapsible head — mirrors the dashboard/AT .ov-section-head
      // (label + flex rule + chevron pinned right; collapsed rotates the chevron
      // and hides the body).
      '.gp-wx-head { display:flex; align-items:center; gap:8px; cursor:pointer; user-select:none; border-radius:8px; padding:2px 4px; margin:-4px -4px 0; transition:background 0.15s ease; } ' +
      '.gp-wx-head:hover { background:rgba(255,255,255,0.04); } ' +
      '.gp-wx-head:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.gp-wx-head .lbl { font-family:\'Sora\'; font-weight:850; font-size:10px; letter-spacing:0.8px; text-transform:uppercase; color:var(--text-secondary,#94a3b8); display:flex; align-items:center; gap:6px; white-space:nowrap; } ' +
      '.gp-wx-head .lbl .ic { font-size:13px; } ' +
      '.gp-wx-head .rule { flex:1; height:1px; background:linear-gradient(90deg,rgba(6,182,212,0.25),rgba(255,255,255,0.04)); } ' +
      '.gp-wx-head .gp-wx-chevron { font-size:10px; opacity:0.4; transition:transform 0.2s ease; } ' +
      '.gp-wx-banner.gp-wx-collapsed .gp-wx-chevron { transform:rotate(-90deg); } ' +
      '.gp-wx-banner.gp-wx-collapsed .gp-wx-body { display:none; } ' +
      // Inside the unified banner the advisory is a plain text row (the
      // banner owns the box chrome); it only needs flex spacing here.
      '.gp-wx-ctx { display:flex; gap:12px; align-items:flex-start; } ' +
      '.gp-summary-actions { display:flex; align-items:center; gap:8px; } ' +
      '.gp-summary-actions--footer { padding-top:8px; border-top:1px solid rgba(255,255,255,0.06); } ' +
      '.gp-summary-edit-btn { font-size:11px; padding:3px 10px; border-radius:99px; background:rgba(255,255,255,0.1); color:#fff; cursor:pointer; border:none; font-family:inherit; } ' +
      '.gp-summary-edit-btn:hover { background:rgba(255,255,255,0.15); } ' +
      '.gp-summary-badge { font-size:10.5px; font-weight:700; color:#10b981; background:rgba(16,185,129,0.15); border:1px solid rgba(16,185,129,0.3); padding:2px 8px; border-radius:99px; } ' +
      '.gp-summary-card { padding:14px; display:flex; flex-direction:column; gap:12px; } ' +
      '.gp-summary-head { display:flex; justify-content:space-between; align-items:center; } ' +
      '.gp-summary-head-brand { display:flex; align-items:center; gap:8px; } ' +
      '.gp-summary-brand-ico { font-size:18px; } ' +
      '.gp-summary-title { font-size:14px; font-weight:800; color:#f8fafc; margin:0; } ' +
      '.gp-summary-subtitle { font-size:10.5px; color:var(--text-secondary,#94a3b8); } ' +
      '.gp-summary-metrics { display:grid; grid-template-columns:repeat(4,1fr); gap:8px; } ' +
      '@media (max-width:480px) { .gp-summary-metrics { grid-template-columns:1fr; } } ' +
      '@media (max-width:640px) { .gp-summary-metrics { grid-template-columns:repeat(2,1fr); } } ' +
      '.gp-summary-tile { background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.06); border-radius:8px; padding:8px 6px; text-align:center; } ' +
      '.gp-st-label { font-size:9.5px; font-weight:700; color:#94a3b8; text-transform:uppercase; display:block; } ' +
      '.gp-st-value { font-size:13px; font-weight:800; margin-top:2px; } ' +
      '.gp-st-total { color:#06b6d4; } ' +
      '.gp-st-base { color:#10b981; } ' +
      '.gp-st-worn { color:#f59e0b; } ' +
      '.gp-st-cons { color:#a855f7; } ' +
      '.gp-summary-cats { display:flex; flex-wrap:wrap; gap:6px; } ' +
      '.gp-summary-cat-chip { display:inline-flex; align-items:center; gap:4px; font-size:11px; padding:4px 9px; border-radius:6px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#f8fafc; } ' +
      '.gp-summary-cat-count { color:#06b6d4; } ' +
      // Demo/API-key notice — canonical yellow treatment (mirrors the
      // fav-demo-banner + mission-card-demo-badge): user sees it when the
      // weather plugin has no validated key, and clicking routes to
      // Preferences → API Keys (PluginKeyAvailability.getBadgeClickHandler).
      '.gp-wx-demo { display:flex; align-items:center; gap:8px; margin:0; padding:8px 12px; background:rgba(241,196,15,0.10); border:1px solid rgba(241,196,15,0.35); border-left:3px solid #f1c40f; border-radius:8px; font-size:10px; font-weight:800; color:#f1c40f; text-transform:uppercase; letter-spacing:0.6px; cursor:pointer; user-select:none; transition:background 0.15s ease, transform 0.15s ease; } ' +
      '.gp-wx-demo:hover { background:rgba(241,196,15,0.18); border-color:rgba(241,196,15,0.55); transform:translateX(2px); } ' +
      '.gp-wx-demo-link { margin-left:auto; white-space:nowrap; } ' +
      '.gp-wx-ctx--nw { display:flex; align-items:center; gap:8px; padding:8px 12px; background:rgba(241,196,15,0.10); border:1px solid rgba(241,196,15,0.35); border-left:3px solid #f1c40f; border-radius:8px; font-size:10px; font-weight:800; color:#f1c40f; cursor:pointer; } ' +
      '.gp-wx-ico { font-size:22px; flex-shrink:0; margin-top:1px; } ' +
      '.gp-wx-txt { flex:1; font-size:11.5px; line-height:1.5; color:var(--text-secondary,#94a3b8); } ' +
      '.gp-wx-txt strong { color:var(--text-primary,#f8fafc); } ' +
      '.gp-txt-must { color:#ff7675; font-weight:700; } ' +
      '.gp-txt-auto { color:#67e8f9; font-weight:700; } ' +
      '.gp-hl-cold { color:#67e8f9; font-weight:700; } ' +
      '.gp-hl-warm { color:#fdba74; font-weight:700; } ' +
      '.gp-hl-rain { color:#93c5fd; font-weight:700; } ' +
      '.gp-fc { margin:0; } ' +
      // Forecast fold header — the clickable summary row that toggles the
      // pills. Styled as a subtle pill row (dark wash + border) with a
      // hover/focus state; the chevron was removed per UX (the header's
      // affordance reads from its box + cursor). The .gp-fc-closed rule
      // hides the pills so the toggle actually collapses the section.
      '.gp-fc-head { display:flex; align-items:center; gap:6px; padding:6px 8px; margin:0; border-radius:var(--radius-sm,8px); background:rgba(0,0,0,0.22); border:1px solid rgba(255,255,255,0.05); font-size:10px; font-weight:800; letter-spacing:0.4px; text-transform:uppercase; color:var(--text-secondary,#94a3b8); cursor:pointer; transition:all 0.15s; font-family:inherit; } ' +
      '.gp-fc-head:hover { border-color:rgba(6,182,212,0.25); background:rgba(0,0,0,0.3); color:var(--text-primary,#f8fafc); } ' +
      '.gp-fc-head:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:1px; } ' +
      '.gp-fc-head .gp-fc-summary { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      '.gp-fc-closed .gp-fc-body { display:none; } ' +
      '.gp-fc-body { display:flex; flex-direction:column; gap:6px; } ' +
      '.gp-fc .gp-fc-strip { margin-bottom:0; } ' +
      '.gp-fc-strip { display:flex; gap:6px; margin-bottom:14px; } ' +
      '.gp-fc-pill { flex:1; display:flex; flex-direction:column; align-items:center; gap:2px; padding:6px 4px; background:rgba(0,0,0,0.22); border:1px solid rgba(255,255,255,0.05); border-radius:var(--radius-sm,8px); } ' +
      '.gp-fc-pill:hover { border-color:rgba(6,182,212,0.25); background:rgba(0,0,0,0.3); } ' +
      '.gp-fc-l { font-size:7.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-tertiary,#64748b); } ' +
      '.gp-fc-v { font-family:Outfit,sans-serif; font-weight:850; font-size:13px; color:var(--text-primary); } ' +
      '.gp-fc-cold { color:#67e8f9; } ' +
      '.gp-fc-wet { color:#93c5fd; } ' +
      '.gp-progress-wrap { display:flex; align-items:center; gap:12px; margin-bottom:14px; } ' +
      '.gp-progress-track { flex:1; height:8px; background:rgba(255,255,255,0.04); border-radius:99px; position:relative; overflow:hidden; } ' +
      // V3 parity: fill matches the mockup's absolute-inset technique; the
      // inline width% on the element still drives the bar (left anchored).
      '.gp-progress-fill { position:absolute; inset:0; border-radius:99px; background:linear-gradient(90deg,var(--success,#10b981),#34d399); box-shadow:0 0 8px rgba(16,185,129,0.25); transition:width 0.4s cubic-bezier(0.34,1.56,0.64,1); } ' +
      '.gp-progress-count { font-family:Outfit,sans-serif; font-weight:850; font-size:15px; white-space:nowrap; } ' +
      '.gp-progress-sep { color:var(--text-tertiary,#64748b); font-weight:400; } ' +
      '.gp-progress-total { color:var(--text-tertiary,#64748b); } ' +
      '.gp-group { margin-bottom:8px; border-radius:var(--radius,12px); border:1px solid rgba(255,255,255,0.04); background:rgba(15,23,42,0.3); } ' +
      '.gp-group:hover { border-color:rgba(255,255,255,0.08); } ' +
      '.gp-group:last-child { margin-bottom:0; } ' +
      '.gp-group-h { display:flex; align-items:center; justify-content:space-between; padding:10px 12px; background:rgba(255,255,255,0.02); border-bottom:1px solid rgba(255,255,255,0.04); border-radius:var(--radius,12px) var(--radius,12px) 0 0; cursor:pointer; user-select:none; } ' +
      '.gp-group[data-gp-cat="Clothing"] .gp-group-h { background: linear-gradient(135deg, rgba(6,182,212,0.10), rgba(6,182,212,0.02)); border-left: 3px solid rgba(6,182,212,0.55); } ' +
      '.gp-group[data-gp-cat="Sleep"] .gp-group-h { background: linear-gradient(135deg, rgba(167,139,250,0.10), rgba(167,139,250,0.02)); border-left: 3px solid rgba(167,139,250,0.55); } ' +
      '.gp-group[data-gp-cat="Cook"] .gp-group-h, .gp-group[data-gp-cat="Nutrition"] .gp-group-h { background: linear-gradient(135deg, rgba(244,114,182,0.10), rgba(244,114,182,0.02)); border-left: 3px solid rgba(244,114,182,0.55); } ' +
      '.gp-group[data-gp-cat="Companion"] .gp-group-h { background: linear-gradient(135deg, rgba(52,211,153,0.10), rgba(52,211,153,0.02)); border-left: 3px solid rgba(52,211,153,0.55); } ' +
      '.gp-group[data-gp-cat="Essentials"] .gp-group-h { background: linear-gradient(135deg, rgba(245,158,11,0.10), rgba(245,158,11,0.02)); border-left: 3px solid rgba(245,158,11,0.55); } ' +
      '.gp-group[data-gp-cat="Other"] .gp-group-h { background: linear-gradient(135deg, rgba(148,163,184,0.10), rgba(148,163,184,0.02)); border-left: 3px solid rgba(148,163,184,0.55); } ' +
      '.gp-group { margin-bottom:8px; border-radius:var(--radius,12px); border:1px solid rgba(255,255,255,0.04); background:rgba(15,23,42,0.3); } ' +
      '.gp-group:hover { border-color:rgba(255,255,255,0.08); } ' +
      '.gp-group:last-child { margin-bottom:0; } ' +
      '.gp-group-h { display:flex; align-items:center; justify-content:space-between; padding:10px 12px; background:rgba(255,255,255,0.02); border-bottom:1px solid rgba(255,255,255,0.04); border-radius:var(--radius,12px) var(--radius,12px) 0 0; cursor:pointer; user-select:none; } ' +
      '.gp-group-h:hover { background:rgba(255,255,255,0.03); } ' +
      '.gp-group.gp-collapsed .gp-group-h { border-bottom:none; border-radius:var(--radius,12px); } ' +
      '.gp-glabel { font-family:Outfit,sans-serif; font-weight:800; font-size:11px; letter-spacing:1.2px; text-transform:uppercase; display:flex; align-items:center; gap:8px; } ' +
      '.gp-gi { font-size:15px; } ' +
      '.gp-gcount { font-size:8px; font-weight:700; letter-spacing:0.5px; padding:1px 6px; border-radius:99px; background:rgba(255,255,255,0.04); color:var(--text-tertiary,#64748b); } ' +
      '.gp-gright { display:flex; align-items:center; gap:8px; } ' +
      '.gp-pack-btn { font-size:9px; font-weight:700; letter-spacing:0.3px; padding:3px 8px; border-radius:5px; background:rgba(255,255,255,0.03); color:var(--text-tertiary,#64748b); cursor:pointer; border:1px solid rgba(255,255,255,0.04); } ' +
      '.gp-pack-btn:hover { background:rgba(16,185,129,0.10); color:var(--success,#10b981); border-color:rgba(16,185,129,0.15); } ' +
      '.gp-chevron { font-size:8px; color:var(--text-tertiary,#64748b); transition:transform 0.2s ease; display:inline-block; } ' +
      '.gp-chevron.gp-chev-open { transform:rotate(90deg); } ' +
      '.gp-group.gp-collapsed .gp-chevron { transform:rotate(0deg); } ' +
      '.gp-group-body { padding:4px 0; } ' +
      '.gp-group.gp-collapsed .gp-group-body { display:none; } ' +
      '.gp-item { display:flex; align-items:center; gap:8px; padding:7px 12px; min-height:38px; margin:1px 4px; border-radius:var(--radius-sm,8px); cursor:pointer; transition:all 0.15s ease; position:relative; } ' +
      '.gp-item:hover { background:rgba(6,182,212,0.04); } ' +
      '.gp-item:active { background:rgba(6,182,212,0.06); } ' +
      '.gp-layer-strip { width:3px; height:28px; border-radius:99px; flex-shrink:0; opacity:0.6; align-self:center; } ' +
      '.gp-thumb { width:28px; height:28px; border-radius:7px; display:flex; align-items:center; justify-content:center; font-size:13px; flex-shrink:0; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.04); overflow:hidden; } ' +
      '.gp-thumb img { display:block; width:100%; height:100%; object-fit:cover; border-radius:7px; } ' +
      '.gp-cb { order:-1; width:20px; height:20px; border-radius:6px; border:2px solid rgba(255,255,255,0.12); display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.2s cubic-bezier(0.34,1.56,0.64,1); background:transparent; cursor:pointer; } ' +
      '.gp-cb:hover { border-color:rgba(255,255,255,0.25); } ' +
      '.gp-item.gp-checked .gp-cb { background:linear-gradient(135deg,#10b981,#059669); border-color:#10b981; box-shadow:0 0 12px rgba(16,185,129,0.35); } ' +
      '.gp-cb-check { color:#fff; font-size:12px; font-weight:900; } ' +
      '.gp-info { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; } ' +
      '.gp-name { font-size:12px; font-weight:600; color:var(--text-primary); display:flex; align-items:center; gap:6px; flex-wrap:nowrap; min-width:0; } ' +
      '.gp-name-txt { flex:0 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      '.gp-item.gp-checked { color:var(--text-secondary); } ' +
      '.gp-item.gp-checked .gp-name, .gp-item.gp-checked .gp-sub, .gp-item.gp-checked .gp-weight, .gp-item.gp-checked .gp-worn-toggle { text-decoration:line-through; text-decoration-color:rgba(148,163,184,0.55); } ' +
      '.gp-sub { font-size:8.5px; font-weight:600; letter-spacing:0.4px; text-transform:uppercase; color:var(--text-tertiary); } ' +
      '.gp-layer-strip.gp-ls-active ~ .gp-info .gp-sub { color:#fdba74; } ' +
      '.gp-layer-strip.gp-ls-bottom ~ .gp-info .gp-sub { color:#6ee7b7; } ' +
      '.gp-layer-strip.gp-ls-shoes ~ .gp-info .gp-sub { color:#fcd34d; } ' +
      '.gp-layer-strip.gp-ls-socks ~ .gp-info .gp-sub { color:#c4b5fd; } ' +
      '.gp-layer-strip.gp-ls-gloves ~ .gp-info .gp-sub { color:#93c5fd; } ' +
      '.gp-layer-strip.gp-ls-insulation ~ .gp-info .gp-sub { color:#fca5a5; } ' +
      '.gp-layer-strip.gp-ls-shell ~ .gp-info .gp-sub { color:#93c5fd; } ' +
      '.gp-layer-strip.gp-ls-pad ~ .gp-info .gp-sub { color:#67e8f9; } ' +
      '.gp-layer-strip.gp-ls-bag ~ .gp-info .gp-sub { color:#fdba74; } ' +
      '.gp-layer-strip.gp-ls-tent ~ .gp-info .gp-sub { color:#d8b4fe; } ' +
      '.gp-layer-strip.gp-ls-accessory ~ .gp-info .gp-sub { color:#7dd3fc; } ' +
      '.gp-layer-strip.gp-ls-cook ~ .gp-info .gp-sub { color:#f472b6; } ' +
      '.gp-layer-strip.gp-ls-companion ~ .gp-info .gp-sub { color:#5eead4; } ' +
      '.gp-worn-toggle { width:56px; font-size:8px; font-weight:800; letter-spacing:0.4px; padding:2px 6px; border-radius:4px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.07); color:var(--text-tertiary); cursor:pointer; transition:all 0.15s; flex-shrink:0; user-select:none; text-align:center; display:inline-flex; align-items:center; justify-content:center; } ' +
      '.gp-worn-toggle:hover { background:rgba(6,182,212,0.12); border-color:rgba(6,182,212,0.25); color:var(--accent,#06b6d4); } ' +
      '.gp-worn-toggle.is-worn { background:rgba(148,163,184,0.15); border-color:rgba(148,163,184,0.3); color:#cbd5e1; } ' +
      // V3 parity: the Carry state shows a red backpack — the toggle reads as
      // "this goes in the pack" (red) vs "worn on body" (gray). Declared
      // after the generic hover so the red treatment wins the cascade.
      '.gp-worn-toggle--pack { background:rgba(239,68,68,0.12); border-color:rgba(239,68,68,0.32); color:#f87171; } ' +
      '.gp-worn-toggle--pack:hover { background:rgba(239,68,68,0.2); border-color:rgba(239,68,68,0.5); color:#fca5a5; } ' +
      '.gp-worn-hint { cursor:default; pointer-events:none; } ' +
      '.gp-item.is-worn .gp-weight { text-decoration:underline dotted; color:#94a3b8; } ' +
      '.gp-item.gp-checked.is-worn .gp-weight { text-decoration:line-through dotted; text-decoration-color:rgba(148,163,184,0.55); } ' +
      '.gp-weight { width:48px; font-family:ui-monospace,monospace; font-size:10px; color:var(--text-tertiary); flex-shrink:0; text-align:right; cursor:pointer; } ' +
      '.gp-weight:hover { color:var(--text-primary,#f8fafc); } ' +
      '.row-more, .gp-row-more, .gp-ra { width:26px; height:26px; border-radius:7px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.10); color:var(--text-tertiary,#64748b); font-size:13px; font-weight:800; line-height:1; display:flex; align-items:center; justify-content:center; cursor:pointer; opacity:0.55; transition:opacity 0.15s, background 0.15s, color 0.15s, border-color 0.15s; padding:0; margin:0; flex-shrink:0; } ' +
      '.gp-item:hover .row-more, .gp-item:hover .gp-row-more, .gp-item .row-more:focus-visible, .gp-item .gp-row-more:focus-visible { opacity:1; color:var(--text-secondary,#94a3b8); border-color:rgba(255,255,255,0.22); } ' +
      '.gp-item .row-more:hover, .gp-item .gp-row-more:hover { background:rgba(6,182,212,0.12); color:var(--accent,#06b6d4); border-color:rgba(6,182,212,0.30); } ' +
      '.gp-item.popover-open .row-more, .gp-item.popover-open .gp-row-more { opacity:1; background:rgba(6,182,212,0.16); color:var(--accent,#06b6d4); border-color:rgba(6,182,212,0.4); } ' +
      '@media (max-width:520px) { .gp-item { gap:6px; padding:7px 8px; } .gp-worn-toggle { width:50px; } .gp-weight { width:42px; } .row-more, .gp-row-more { width:24px; height:24px; } } ' +
      '.gp-badge { font-size:7.5px; font-weight:800; letter-spacing:0.3px; padding:2px 6px; border-radius:4px; flex-shrink:0; } ' +
      '.gp-badge[title] { cursor:help; } ' +
      '.gp-badge-must { background:rgba(239,68,68,0.12); color:#fca5a5; border:1px solid rgba(239,68,68,0.15); } ' +
      '.gp-badge-rec { background:rgba(245,158,11,0.12); color:#fbbf24; border:1px solid rgba(245,158,11,0.25); } ' +
      '.gp-badge-missing { background:rgba(168,85,247,0.15); color:#c4b5fd; border:1px solid rgba(168,85,247,0.35); } ' +
      '.gp-item-must { background:rgba(239,68,68,0.05); border:1px solid rgba(239,68,68,0.25); border-radius:var(--radius-sm,8px); } ' +
      '.gp-item-must:hover { background:rgba(239,68,68,0.1); border-color:rgba(239,68,68,0.45); } ' +
      '.gp-item-rec { background:rgba(245,158,11,0.05); border:1px solid rgba(245,158,11,0.25); border-radius:var(--radius-sm,8px); } ' +
      '.gp-item-rec:hover { background:rgba(245,158,11,0.1); border-color:rgba(245,158,11,0.45); } ' +
      '.gp-act-pack { color:#4ade80 !important; background:rgba(34,197,94,0.12) !important; border-color:rgba(34,197,94,0.3) !important; } ' +
      '.gp-txt-incloset { color:#4ade80; font-weight:700; } ' +
      '.gp-item-missing { background:rgba(168,85,247,0.06); border:1px dashed rgba(168,85,247,0.35); border-radius:var(--radius-sm,8px); } ' +
      '.gp-item-missing:hover { background:rgba(168,85,247,0.12); border-color:rgba(168,85,247,0.55); } ' +
      '.gp-missing-act { font-size:9px; font-weight:800; color:var(--accent,#06b6d4); padding:3px 8px; margin:0; line-height:1; border-radius:5px; background:rgba(6,182,212,0.1); border:1px solid rgba(6,182,212,0.2); cursor:pointer; white-space:nowrap; flex-shrink:0; display:inline-flex; align-items:center; } ' +
      '.gp-missing-act:hover { background:rgba(6,182,212,0.2); } ' +
      '.gp-txt-missing { color:#fbbf24; font-weight:700; } ' +
      '.gp-empty { text-align:center; padding:20px; font-size:12px; color:var(--text-tertiary); } ' +
      '.gp-confirm-wrap { display:flex; flex-direction:column; gap:6px; margin-top:14px; padding:12px 14px; background:linear-gradient(135deg,rgba(16,185,129,0.10),rgba(16,185,129,0.04)); border:1px solid rgba(16,185,129,0.25); border-radius:var(--radius,12px); } ' +
      '.gp-confirm-btn { width:100%; height:40px; display:inline-flex; align-items:center; justify-content:center; gap:8px; margin:0; padding:0 16px; border-radius:10px; border:1px solid rgba(16,185,129,0.5); background:linear-gradient(135deg,#10b981,#059669); color:#fff; font-family:Sora,sans-serif; font-size:11px; font-weight:850; letter-spacing:0.5px; cursor:pointer; box-shadow:0 0 16px rgba(16,185,129,0.25); transition:all .18s ease; } ' +
      '.gp-confirm-btn:hover { transform:translateY(-1px); box-shadow:0 0 22px rgba(16,185,129,0.4); } ' +
      '.gp-confirm-btn:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      // Nothing packed — the confirm button warns in amber (icon + tint +
      // tooltip) but still confirms; the warning clears once packed.
      '.gp-confirm-wrap.warn-empty { background:linear-gradient(135deg,rgba(245,158,11,0.12),rgba(245,158,11,0.04)); border-color:rgba(245,158,11,0.4); } ' +
      '.gp-confirm-wrap.warn-empty .gp-confirm-btn { border:1px solid rgba(245,158,11,0.55); background:linear-gradient(135deg,#f59e0b,#d97706); box-shadow:0 0 16px rgba(245,158,11,0.3); } ' +
      '.gp-confirm-wrap.warn-empty .gp-confirm-btn:hover { box-shadow:0 0 22px rgba(245,158,11,0.45); } ' +
      '.gp-confirm-wrap.warn-empty .gp-confirm-hint { color:#f59e0b; font-weight:700; } ' +
      '.gp-confirm-hint { font-size:9.5px; color:var(--text-tertiary,#64748b); text-align:center; } ' +
      '.gp-confirm-done { margin-top:14px; padding:10px 14px; text-align:center; font-size:11px; font-weight:700; color:var(--success,#34d399); background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.15); border-radius:var(--radius-sm,8px); } ' +
      '.gp-card { position:relative; } ' +
      '.gp-detail-pop, .detail-hover { display:none; position:absolute; right:4px; top:calc(100% - 6px); width:260px; max-width:min(260px,calc(100vw - 24px)); background:#131d2f !important; border:1px solid rgba(255,255,255,0.22); border-radius:var(--radius,12px); padding:12px; box-shadow:0 20px 48px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.08); z-index:1000; opacity:1 !important; } ' +
      '.gp-item.popover-open .gp-detail-pop, .gp-item.popover-open .detail-hover { display:block !important; } ' +
      '.detail-hover .dh-head, .gp-detail-pop .dh-head { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; margin-bottom:4px; } ' +
      '.detail-hover .dt, .gp-detail-pop .dt { font-family:Outfit,sans-serif; font-weight:850; font-size:12.5px; color:var(--text-primary,#f8fafc); line-height:1.3; flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; } ' +
      '.detail-hover .dh-close, .gp-detail-pop .dh-close { margin:0; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); color:var(--text-tertiary,#94a3b8); width:20px; height:20px; border-radius:6px; cursor:pointer; font-size:10px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.15s; padding:0; line-height:1; font-family:inherit; } ' +
      '.detail-hover .dh-close:hover, .gp-detail-pop .dh-close:hover { background:rgba(239,68,68,0.25); border-color:rgba(239,68,68,0.45); color:#ff7675; } ' +
      '.detail-hover .dh-photo, .gp-detail-pop .dh-photo { width:100%; height:75px; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.06); margin-bottom:8px; display:flex; align-items:center; justify-content:center; font-size:28px; color:var(--text-tertiary,#64748b); } ' +
      '.detail-hover .dh-link, .gp-detail-pop .dh-link { display:inline-flex; align-items:center; gap:4px; font-size:10px; font-weight:700; color:var(--accent,#06b6d4); text-decoration:none; margin-bottom:6px; } ' +
      '.detail-hover .dh-link:hover, .gp-detail-pop .dh-link:hover { text-decoration:underline; } ' +
      '.detail-hover .dh-tags, .gp-detail-pop .dh-tags { display:flex; gap:4px; flex-wrap:wrap; margin-bottom:6px; } ' +
      '.detail-hover .dh-tag, .gp-detail-pop .dh-tag { font-size:7.5px; font-weight:800; padding:2px 6px; border-radius:4px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.10); color:var(--text-secondary,#94a3b8); } ' +
      '.detail-hover .dm, .gp-detail-pop .dm { font-size:10px; color:var(--text-secondary,#94a3b8); line-height:1.5; margin-bottom:6px; } ' +
      '.detail-hover .dh-detail-btn, .gp-detail-pop .dh-detail-btn { width:100%; padding:7px 10px; border-radius:6px; font-size:9px; font-weight:800; text-transform:uppercase; letter-spacing:0.3px; cursor:pointer; margin-top:6px; background:rgba(96,165,250,0.10); border:1px solid rgba(96,165,250,0.25); color:#93c5fd; font-family:inherit; } ' +
      '.detail-hover .dh-detail-btn:hover, .gp-detail-pop .dh-detail-btn:hover { background:rgba(96,165,250,0.20); border-color:rgba(96,165,250,0.40); } ' +
      '.detail-hover .dla, .gp-detail-pop .dla { display:flex; gap:6px; margin-top:8px; } ' +
      '.detail-hover .dla button, .gp-detail-pop .dla button { flex:1; margin:0; padding:7px 8px; border-radius:6px; font-size:9px; font-weight:800; text-transform:uppercase; letter-spacing:0.3px; cursor:pointer; border:none; transition:filter 0.15s, background 0.15s; font-family:inherit; } ' +
      '.detail-hover .dla .swap, .gp-detail-pop .dla .swap { background:rgba(6,182,212,0.12); color:var(--accent,#06b6d4); } ' +
      '.detail-hover .dla .swap:hover, .gp-detail-pop .dla .swap:hover { filter:brightness(1.3); background:rgba(6,182,212,0.22); } ' +
      '.detail-hover .dla .edit, .gp-detail-pop .dla .edit { background:rgba(96,165,250,0.10); color:#93c5fd; } ' +
      '.detail-hover .dla .edit:hover, .gp-detail-pop .dla .edit:hover { filter:brightness(1.3); background:rgba(96,165,250,0.20); } ' +
      '.detail-hover .dla .unpin, .gp-detail-pop .dla .unpin { background:rgba(239,68,68,0.08); color:#fca5a5; } ' +
      '.detail-hover .dla .unpin:hover, .gp-detail-pop .dla .unpin:hover { filter:brightness(1.3); background:rgba(239,68,68,0.16); } ' +
      '.detail-hover .dla .add, .gp-detail-pop .dla .add { background:rgba(52,211,153,0.10); color:#6ee7b7; } ' +
      '.detail-hover .dla .add:hover, .gp-detail-pop .dla .add:hover { filter:brightness(1.3); background:rgba(52,211,153,0.20); } ' +
      '.detail-hover .dla .pack, .gp-detail-pop .dla .pack { background:rgba(16,185,129,0.12); color:#34d399; } ' +
      '.detail-hover .dla .pack:hover, .gp-detail-pop .dla .pack:hover { filter:brightness(1.3); background:rgba(16,185,129,0.22); } ' +
      '.gp-qa-actions-multi { display:flex; gap:4px; align-items:center; } ' +
      '.gp-qa-btn-swap { background:rgba(245,158,11,0.14); border-color:rgba(245,158,11,0.35); color:var(--warning,#fbbf24); } ' +
      '.gp-qa-btn-swap:hover { background:rgba(245,158,11,0.28); color:#fff; } ' +
      '.gp-qa-btn-second { background:rgba(16,185,129,0.14); border-color:rgba(16,185,129,0.35); color:#34d399; } ' +
      '.gp-qa-btn-second:hover { background:rgba(16,185,129,0.28); color:#fff; } ' +
      '.gp-so-warn { background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.35); color:#fca5a5; font-size:8.5px; padding:1px 5px; border-radius:4px; margin-left:6px; font-weight:700; } ' +
      '.gp-swap-opt--fit { border-color:rgba(34,211,238,0.4); } ' +
      '.gp-so-fit { background:rgba(34,211,238,0.14); border:1px solid rgba(34,211,238,0.35); color:#67e8f9; font-size:8.5px; padding:1px 5px; border-radius:4px; margin-left:6px; font-weight:700; } ' +
      '.gp-add-icon { width:24px; height:24px; display:inline-flex; align-items:center; justify-content:center; border-radius:5px; font-size:15px; color:var(--text-tertiary,#64748b); cursor:pointer; transition:all 0.15s; } ' +
      '.gp-add-icon:hover { color:var(--accent,#06b6d4); background:rgba(6,182,212,0.08); } ' +
      '.gp-swap-overlay { position:absolute; inset:0; z-index:80; display:flex; align-items:flex-start; justify-content:center; overflow-y:auto; padding:16px; background:rgba(0,0,0,0.5); border-radius:inherit; } ' +
      '.gp-swap-overlay[hidden] { display:none; } ' +
      // margin:auto keeps the drawer centered when it fits AND scrollable to
      // the top when the card is taller than the viewport (flex centering
      // alone would push the drawer off-screen mid-card).
      '.gp-swap-drawer { width:min(400px, 100%); margin:auto; background:#0f1629; border:1px solid rgba(255,255,255,0.14); border-radius:14px; padding:18px; box-shadow:0 20px 50px rgba(0,0,0,0.7); } ' +
      '.gp-sd-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:12px; } ' +
      '.gp-sd-header h3 { font-family:Outfit,sans-serif; font-size:14px; font-weight:850; text-transform:uppercase; letter-spacing:0.8px; margin:0; } ' +
      '.gp-sd-close { background:none; border:none; color:var(--text-tertiary,#64748b); font-size:16px; cursor:pointer; padding:2px 6px; border-radius:6px; } ' +
      '.gp-sd-close:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.06); } ' +
      '.gp-sd-source { font-size:11px; color:var(--text-tertiary,#64748b); margin-bottom:12px; } ' +
      '.gp-sd-source strong { color:var(--text-primary,#f8fafc); } ' +
      // V3 parity: spacing via per-option margin (mockup) instead of container gap.
      '.gp-sd-options { display:flex; flex-direction:column; gap:0; max-height:280px; overflow-y:auto; } ' +
      '.gp-swap-opt { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:10px 12px; border-radius:8px; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); margin-bottom:8px; cursor:pointer; transition:all 0.15s; text-align:left; width:100%; font-family:inherit; color:inherit; } ' +
      '.gp-swap-opt:hover { background:rgba(6,182,212,0.08); border-color:rgba(6,182,212,0.25); } ' +
      '.gp-swap-opt .gp-so-info { min-width:0; } ' +
      '.gp-swap-opt .gp-so-name { font-size:12px; font-weight:600; color:var(--text-primary,#f8fafc); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:flex; align-items:center; } ' +
      '.gp-swap-opt .gp-so-cat { font-size:9px; color:var(--text-tertiary,#64748b); } ' +
      '.gp-so-delta { font-size:10px; font-weight:800; font-family:ui-monospace,monospace; flex-shrink:0; } ' +
      '.gp-so-delta.saved { color:var(--success,#10b981); } ' +
      '.gp-so-delta.heavier { color:var(--warning,#f59e0b); } ' +
      '.gp-swap-empty { padding:12px; text-align:center; font-size:11px; color:var(--text-tertiary,#64748b); } ' +
      // Inline weight picker (V3 parity): small centered popover over the
      // card, matching the mockup's slider + numeric + stepper controls.
      '.gp-weight-overlay { position:absolute; inset:0; z-index:90; display:flex; align-items:center; justify-content:center; padding:16px; background:rgba(0,0,0,0.5); border-radius:inherit; } ' +
      '.gp-weight-overlay[hidden] { display:none; } ' +
      '.gp-weight-popover { width:min(300px, 100%); margin:auto; background:#131d2f; border:1px solid rgba(255,255,255,0.15); border-radius:14px; padding:16px; box-shadow:0 20px 50px rgba(0,0,0,0.7); } ' +
      '.gwp-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; } ' +
      '.gwp-title { font-family:Outfit,sans-serif; font-size:13px; font-weight:850; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-primary,#f8fafc); } ' +
      '.gwp-close { background:none; border:none; color:var(--text-tertiary,#64748b); font-size:15px; cursor:pointer; padding:2px 6px; border-radius:6px; flex-shrink:0; font-family:inherit; line-height:1; } ' +
      '.gwp-close:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.06); } ' +
      '.gwp-display { text-align:center; margin-bottom:10px; } ' +
      '.gwp-value { font-family:Outfit,sans-serif; font-size:26px; font-weight:800; letter-spacing:-0.5px; color:var(--text-primary,#f8fafc); } ' +
      '.gwp-row { display:flex; align-items:center; gap:8px; margin-bottom:8px; } ' +
      '.gwp-step { width:36px; height:26px; border-radius:6px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:var(--text-secondary,#94a3b8); font-size:10px; font-weight:800; cursor:pointer; font-family:inherit; flex-shrink:0; margin:0; padding:0; } ' +
      '.gwp-step:hover { background:rgba(255,255,255,0.12); color:var(--text-primary,#f8fafc); } ' +
      '.gwp-slider { flex:1; min-width:0; -webkit-appearance:none; appearance:none; height:6px; border-radius:3px; background:rgba(255,255,255,0.08); outline:none; margin:0; } ' +
      '.gwp-slider::-webkit-slider-thumb { -webkit-appearance:none; appearance:none; width:18px; height:18px; border-radius:50%; background:#f59e0b; cursor:pointer; box-shadow:0 0 10px rgba(245,158,11,0.3); border:2px solid #fff; } ' +
      '.gwp-slider::-moz-range-thumb { width:18px; height:18px; border-radius:50%; background:#f59e0b; cursor:pointer; box-shadow:0 0 10px rgba(245,158,11,0.3); border:2px solid #fff; } ' +
      '.gwp-num-wrap { display:flex; align-items:center; gap:6px; margin-bottom:10px; } ' +
      '.gwp-num { flex:1; min-width:0; padding:6px 10px; border-radius:8px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:var(--text-primary,#f8fafc); font-family:ui-monospace,monospace; font-size:13px; font-weight:700; text-align:center; outline:none; margin:0; box-sizing:border-box; } ' +
      '.gwp-num:focus { border-color:rgba(6,182,212,0.45); } ' +
      '.gwp-num-unit { font-size:11px; font-weight:700; color:var(--text-tertiary,#64748b); flex-shrink:0; } ' +
      '.gwp-footer { display:flex; gap:8px; justify-content:flex-end; margin-top:4px; } ' +
      '.gwp-btn { padding:6px 14px; border-radius:6px; font-size:10px; font-weight:800; cursor:pointer; border:1px solid transparent; font-family:inherit; margin:0; } ' +
      '.gwp-cancel { background:rgba(255,255,255,0.06); border-color:rgba(255,255,255,0.1); color:var(--text-secondary,#94a3b8); } ' +
      '.gwp-cancel:hover { background:rgba(255,255,255,0.11); color:var(--text-primary,#f8fafc); } ' +
      '.gwp-confirm { background:rgba(6,182,212,0.15); border-color:rgba(6,182,212,0.35); color:var(--accent,#06b6d4); } ' +
      '.gwp-confirm:hover { background:rgba(6,182,212,0.28); } ' +
      '.gp-item.gp-swapped { background:rgba(6,182,212,0.16); transition:background 0.4s ease; } ' +
      '.gp-wx-ctx--nw .gp-wx-ico { color:var(--warning,#f59e0b); } ' +
      '.gp-mobile-summary { display:none; position:fixed; left:0; right:0; bottom:0; z-index:1200; align-items:center; justify-content:space-between; gap:10px; padding:10px 16px; padding-bottom:calc(10px + env(safe-area-inset-bottom)); background:rgba(15,23,42,0.94); border-top:1px solid rgba(255,255,255,0.1); backdrop-filter:blur(16px); -webkit-backdrop-filter:blur(16px); } ' +
      '.gp-mss-left { display:flex; align-items:center; gap:10px; min-width:0; } ' +
      '.gp-mss-bpw { font-family:Outfit,sans-serif; font-weight:850; font-size:14px; color:var(--accent,#06b6d4); white-space:nowrap; } ' +
      '.gp-mss-packed { font-size:10px; font-weight:700; color:var(--text-secondary,#94a3b8); white-space:nowrap; } ' +
      '.gp-mss-btn { padding:5px 10px; border-radius:6px; font-size:9px; font-weight:800; background:rgba(6,182,212,0.14); border:1px solid rgba(6,182,212,0.28); color:var(--accent,#06b6d4); cursor:pointer; flex-shrink:0; } ' +
      '@media (max-width:768px) { .gp-mobile-summary { display:flex; } } ' +
      '.gp-undo-toast { position:fixed; bottom:24px; right:24px; z-index:9999; display:flex; align-items:center; gap:12px; padding:10px 16px; background:#0f172a; border:1px solid rgba(6,182,212,0.4); border-radius:10px; box-shadow:0 12px 32px rgba(0,0,0,0.75); color:#f8fafc; font-family:inherit; font-size:12px; } ' +
      '.gp-undo-msg { display:flex; flex-direction:column; gap:2px; } ' +
      '.gp-undo-msg strong { color:var(--accent,#06b6d4); font-size:12px; } ' +
      '.gp-undo-msg span { color:#94a3b8; font-size:11px; } ' +
      '.gp-undo-btn { margin:0; padding:4px 10px; background:rgba(6,182,212,0.15); border:1px solid rgba(6,182,212,0.35); border-radius:6px; color:var(--accent,#06b6d4); font-weight:800; font-size:11px; cursor:pointer; transition:all 0.15s; } ' +
      '.gp-undo-btn:hover { background:rgba(6,182,212,0.3); color:#fff; } ';

    document.head.appendChild(style);
  }

  if (typeof window !== 'undefined') {
    window.mountGearPackWidget = mountGearPackWidget;
    window.unmountGearPackWidget = unmountGearPackWidget;
    // Closet-drift alert surface (Active Trip mount calls both).
    window.gearPackCheckClosetDrift = gearPackCheckClosetDrift;
    window.gearPackSurfaceDriftToasts = gearPackSurfaceDriftToasts;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearPack', {
        mount: mountGearPackWidget,
        unmount: unmountGearPackWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearPackWidget, unmountGearPackWidget };
