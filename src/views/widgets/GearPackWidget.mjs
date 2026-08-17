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
 *
 * Decomposition (PR): pure logic + data access + closet-drift moved to
 * GearPackCore.mjs; pure HTML builders moved to GearPackRender.mjs. This file
 * keeps the mount/event wiring, the swap drawer, undo, weight picker, mobile
 * bar, styles and the window-bridge attachment. The ESM imports below are
 * real in the shell module block; test sandboxes strip them and inject the
 * core/render sources so the same names resolve (MapWidget pattern).
 */

import { GP_LAYER_SUB, LAYERS, WORN_LAYER_CLS, _capturePackSnapshot, _catIcon, _catKey, _catLabel, _catOfItem, _detectMissingMandatory, _esc, _fmtWt, _getAllClosetItems, _getGearItems, _getGhostPacked, _getOwnedClosetItems, _getPackedState, _getWeather, _getWeightOverrides, _getWornState, _gk, _insertAtCategoryStart, _insertAtCategorySub, _invalidateGearConfirmation, _isCategoryAllowed, _layer, _persistConfirm, _readConfirmState, _readDraft, _setGhostPacked, _setWeightOverrides, _subCaption, _suggestForName, _tagItem, _thumb, _tripActivityKey, _triggerStrip, _typicalWeight, _weatherContext, _weatherDemoBadge, _writeChecklist, _wtType, gearPackCheckClosetDrift, gearPackSurfaceDriftToasts } from '/js/widgets/GearPackCore.mjs';
import { _buildDriftReviewHtml, _buildItems, _buildPackSummaryHtml, _buildQuickAddBar } from '/js/widgets/GearPackRender.mjs';

  'use strict';

  // Module-scope state for forecast fold
  // Weather banner fold — canonical collapsible head (label + rule + right
  // chevron, mirrors .ov-section-head). Persisted so reloads keep the
  // user's collapse choice; same namespace pattern as the other td_gear_* keys.
  var _gpWxBannerCollapsed = false;
  var GP_WX_BANNER_FOLD_KEY = 'td_gear_wx_banner_fold';
  var _closetSyncPrompted = {}; // one-time-per-item-per-session guard
  // Detail-popover hover state (user: hovering .gp-info shows the SAME
  // popover as the ⋯ button — Gear Optimizer cell-hover parity). Hover-open
  // popovers auto-close 180ms after the pointer leaves both the row and the
  // popover; click-open (⋯) popovers stay until ✕ / outside click.
  var _gpPopByHover = false;
  var _gpPopHideTimer = null;
  var _gpDetailDocWired = false;

  function _findOwnedClosetItem(name) {
    var owned = _getOwnedClosetItems();
    for (var i = 0; i < owned.length; i++) {
      if ((owned[i].name || owned[i].item || '') === name) return owned[i];
    }
    return null;
  }

  // Build the editGearItemServer payload shape (mirrors GearEditDialog's
  // updatedItem) from a closet item with a new weight — all other fields
  // preserved so the edit only touches the weight.
  function _closetPayloadForWeight(it, gramsC) {
    var wtType = it.markedAsWeightType != null ? it.markedAsWeightType : (it.weightType != null ? it.weightType : 0);
    return {
      brand: it.brand || '',
      category: it.category || '',
      subcategory: it.subcategory || '',
      description: it.desc || it.description || '',
      imageUrl: it.imgUrl || it.photo || '',
      item: it.name || it.item || '',
      listSubtitle: it.listSubtitle || it.displayName || '',
      listTitle: it.listTitle || '',
      markedAsWeightType: wtType,
      price: it.price || '',
      quantity: it.quantity != null ? it.quantity : 1,
      unit: it.unit || 'g',
      url: it.url || '',
      bestForTemp: it.bestForTemp != null ? it.bestForTemp : 'any',
      bestForActivity: it.bestForActivity != null ? it.bestForActivity : 'any',
      weight: Number(gramsC) || 0,
      tags: Array.isArray(it.tags) ? it.tags.slice() : []
    };
  }

  // Subtle one-time-per-item-per-session "Update closet too?" prompt after a
  // weight override confirm. Only fires for items that exist in the closet
  // (ghosts have nothing to sync) and only when the weights actually differ.
  function _offerClosetWeightSync(slotEl, props, wName, gramsC) {
    if (!wName || _closetSyncPrompted[wName]) return;
    var it = _findOwnedClosetItem(wName);
    if (!it) return;
    var closetWt = Number(it.weight || 0);
    if (closetWt === Number(gramsC)) return;
    _closetSyncPrompted[wName] = true;
    var doSync = function () {
      if (!window.API || typeof window.API.rpc !== 'function') {
        if (window.globalShowToast) window.globalShowToast('\u26A0\uFE0F Closet sync unavailable', wName + ' keeps the pack weight \u2014 the gear API isn\u2019t loaded.');
        return;
      }
      window.API.rpc('editGearItemServer', wName, _closetPayloadForWeight(it, gramsC))
        .then(function () {
          // Closet now matches the pack — drop the override so both sides
          // read the same value (no stale override to diverge again).
          try {
            var wOver = _getWeightOverrides();
            if (wOver[wName] != null) { delete wOver[wName]; _setWeightOverrides(wOver); }
          } catch (_) {}
          if (window.globalShowToast) {
            window.globalShowToast('\u2705 Closet updated', wName + ' now weighs ' + _fmtWt(Number(gramsC)) + ' in your gear closet too.');
          }
          try { mountGearPackWidget(slotEl, props); } catch (_) {}
          _refreshSideWidgets();
        })
        .catch(function (err) {
          if (window.globalShowToast) {
            window.globalShowToast('\u26A0\uFE0F Closet sync failed', (err && err.message) || 'Please try again.');
          }
        });
    };
    if (typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: 'Update closet too?',
        message: wName + ' weighs ' + _fmtWt(closetWt) + ' in your gear closet, but this pack says ' + _fmtWt(Number(gramsC)) + '. Update the closet to match?',
        confirmLabel: 'Update closet',
        cancelLabel: 'Pack only',
        type: 'primary',
        onConfirm: doSync
      });
    } else if (typeof window.globalShowConfirmDialog === 'function') {
      window.globalShowConfirmDialog('Update closet too?', wName + ' weighs ' + _fmtWt(closetWt) + ' in your gear closet, but this pack says ' + _fmtWt(Number(gramsC)) + '. Update the closet to match?', 'Update closet', 'Pack only', doSync);
    }
    // No dialog helper (test VM / pre-boot) → silently keep the override;
    // the prompt is a UX nicety, never a blocker.
  }

  // Shared weight-override commit: persist the override, close the picker,
  // re-render, then offer the closet sync. Used by BOTH weight-picker
  // confirm paths (canonical TripWeightPicker onConfirm + bespoke fallback)
  // so the two never drift apart.
  function _commitWeightOverride(slotEl, props, wName, gramsC) {
    if (!wName) return;
    var wOver = _getWeightOverrides();
    wOver[wName] = Number(gramsC) || 0;
    _setWeightOverrides(wOver);
    _closeWeightPicker(slotEl);
    mountGearPackWidget(slotEl, props);
    _refreshSideWidgets();
    _offerClosetWeightSync(slotEl, props, wName, Number(gramsC) || 0);
  }
  var _swapActiveItem = null;
  var _swapTriggerEl = null;
  var _gpSwapOv = null;     // live swap-dialog ref (teleported to <body> while open)
  var _gpSwapOvHome = null; // original parent (the card) — restore target on close
  var _gpSummaryOv = null;     // live summary-dialog ref (teleported to <body> while open)
  var _gpSummaryOvHome = null; // original parent (the card) — restore target on close
  var _gpDriftOv = null;     // live drift-dialog ref (teleported to <body> while open)
  var _gpDriftOvHome = null; // original parent (the card) — restore target on close
  // Gear Picker (V3 mockup parity) state — reset on every open.
  var _gpQuery = '';
  var _gpChipSub = true;
  var _gpChipCat = true;
  var _gpChipPacked = false;
  var _gpSort = 'weight';
  var _gpSortAsc = true;
  var _gpPicked = null;
  var _gpSourceWt = 0;
  var _gpSourceSub = '';
  var _gpSourceCat = '';
  var _gpTripMin = null;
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
  function _addGhostItemToPack(slotEl, props, name, cat, wt, seedItems, sub) {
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
          // The chip-prefill subcategory token ('<Cat>><Sub>') so the ghost
          // buckets under the chip's sub on render (_subCaption reads the
          // part after '>').
          subcategory: sub ? (cat || 'Essentials') + '>' + sub : undefined,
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
      ghostMap[name] = { cat: cat || 'Essentials', wt: Number(wt) || 0, sub: sub || undefined };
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
    // Packed items are excluded from the swap candidates ONLY while the
    // "🔎 Show already-packed" chip is OFF (the default) — the chip toggles
    // _gpChipPacked, and when it's ON already-packed items flow into the
    // picker (marked with the IN PACK micro + dimmed row) so the user can
    // swap in an item that is already packed for another layer. Before this
    // the exclude was unconditional, which made the chip a no-op and the
    // IN PACK micro unreachable (audit fix). Excluding before the slice(0,6)
    // also keeps the default list from being crowded out by packed rows.
    var includePacked = _gpChipPacked === true;
    var exclude = {};
    if (!includePacked) {
      try {
        var _packedExcl = _getPackedState();
        for (var pk in _packedExcl) { if (_packedExcl[pk]) exclude[pk] = true; }
      } catch (_) {}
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
        tempWarn: tempWarn,
        // Gear Picker parity: the temp column shows the item's rated band
        // (canonical GearKit vocabulary) or 'Any' when unrated.
        bestForTemp: c.bestForTemp != null ? c.bestForTemp : (c.temp || ''),
        brand: c.brand || ''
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

  // Gear Picker (mockup parity): canonical temp-badge vocabulary. The band
  // keys/labels/colors come from GearKit's TEMPS — the SAME grading the Gear
  // Optimizer matrix uses — so the picker's Temp column and the optimizer's
  // cells never disagree. Any-temp / unrated items get the gray neutral pill.
  function _gpTempInfo(it) {
    var t = it && (it.bestForTemp != null ? it.bestForTemp : (it.temp || ''));
    var any = !t || String(t).toLowerCase().indexOf('any') !== -1;
    if (any) {
      return { label: 'Any', icon: '🌤️', bg: 'rgba(148,163,184,0.10)', bd: 'rgba(148,163,184,0.25)', tx: '#94a3b8' };
    }
    var raw = String(t).split(';')[0].split(',')[0].trim();
    var gk = (typeof window !== 'undefined') ? window.GearKit : null;
    if (gk && typeof gk.normTempKey === 'function') {
      var key = gk.normTempKey(raw);
      var band = gk.tempByKey ? gk.tempByKey(key) : null;
      if (band) {
        return {
          label: band.label, icon: band.icon,
          bg: band.color + '22', bd: band.color + '55', tx: band.color
        };
      }
    }
    var label = String(raw).replace(/^range_/, '').replace(/_/g, '\u2013').replace('gt18', '>18\u00b0C');
    return { label: label, icon: '🌡️', bg: 'rgba(16,185,129,0.12)', bd: 'rgba(16,185,129,0.35)', tx: '#6ee7b7' };
  }

  // Cold-warning: the trip's forecast low is colder than this item is rated
  // for (mirrors the mockup's gpTempWarn — rated-only items that stop above
  // the trip min get the ⚠ pill). Any-temp items are always acceptable.
  function _gpTempWarn(it) {
    if (!_gpTripMin || _gpTripMin == null) return false;
    var t = it && (it.bestForTemp != null ? it.bestForTemp : (it.temp || ''));
    if (!t || String(t).toLowerCase().indexOf('any') !== -1) return false;
    var low = Number(_gpTripMin);
    if (isNaN(low)) return false;
    var gk = (typeof window !== 'undefined') ? window.GearKit : null;
    var bandLow = 0, bandHigh = 18;
    if (gk && typeof gk.normTempKey === 'function' && typeof gk.tempByKey === 'function') {
      var key = gk.normTempKey(String(t).split(';')[0].split(',')[0].trim());
      var band = gk.tempByKey(key);
      if (band) {
        var lbl = band.label;
        var m = lbl.match(/(-?\d+)\u2013(-?\d+)/);
        if (m) { bandLow = Number(m[1]); bandHigh = Number(m[2]); }
        else if (lbl.indexOf('<0') === 0) { bandLow = -99; bandHigh = 0; }
        else if (lbl.indexOf('>18') === 0) { bandLow = 18; bandHigh = 99; }
      }
    }
    return low < bandLow;
  }

  function _gpLightest(list) {
    if (!list || !list.length) return null;
    var li = list[0];
    for (var i = 1; i < list.length; i++) if ((list[i].weight || 0) < (li.weight || 0)) li = list[i];
    return li;
  }

  // Mockup-parity candidate list: apply the filter chips + sort to the
  // alternatives. Shared by the table renderer and the ✨ magic picker so
  // magic always picks from what the user can actually see.
  function _gpVisibleList(item, filtered, wxCtx) {
    var opts = _getSwapAlternatives(item, filtered, wxCtx);
    var q = _gpQuery.toLowerCase().trim();
    var curName = (item && (item._name || item.name)) || '';
    var out = [];
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      if (o.name === curName) continue;
      var oSub = String(o.subcategory || '').toLowerCase().trim();
      var srcSub = String(_gpSourceSub || '').toLowerCase().trim();
      if (_gpChipSub && srcSub && oSub && srcSub.indexOf(oSub) < 0 && oSub.indexOf(srcSub) < 0) continue;
      var oCat = String(o.category || '').toLowerCase().trim();
      var srcCat = String(_gpSourceCat || '').toLowerCase().trim();
      if (_gpChipCat && srcCat && oCat && oCat.indexOf(srcCat) < 0 && srcCat.indexOf(oCat) < 0) continue;
      var inPack = false;
      try { inPack = _getPackedState()[o.name] === true; } catch (_) {}
      if (!_gpChipPacked && inPack) continue;
      if (q && (String(o.name) + ' ' + String(o.brand || '') + ' ' + String(o.category || '') + ' ' + String(o.subcategory || '')).toLowerCase().indexOf(q) < 0) continue;
      out.push(o);
    }
    out.sort(function (a, b) {
      var va, vb;
      if (_gpSort === 'name') { va = String(a.name || '').toLowerCase(); vb = String(b.name || '').toLowerCase(); }
      else if (_gpSort === 'category') { va = String(a.category || ''); vb = String(b.category || ''); }
      else if (_gpSort === 'delta') { va = Number(a.weight || 0) - _gpSourceWt; vb = Number(b.weight || 0) - _gpSourceWt; }
      else { va = Number(a.weight || 0); vb = Number(b.weight || 0); }
      if (va < vb) return _gpSortAsc ? -1 : 1;
      if (va > vb) return _gpSortAsc ? 1 : -1;
      return 0;
    });
    return out;
  }

  function _gpUpdateSelected(slotEl, picked, curName) {
    var ov = _findSwapOverlay(slotEl);
    if (!ov) return;
    try {
      var selVal = ov.querySelector('[data-gp-sel-val]');
      if (selVal) { selVal.textContent = picked.name || ''; selVal.className = 'gp-cc-val'; }
      var selMeta = ov.querySelector('[data-gp-sel-meta]');
      if (selMeta) {
        var warn = _gpTempWarn(picked) ? ' <span class="gp-temp-warn" title="Not rated for the trip\u2019s low temp">\u26A0\uFE0F ' + _esc(String(_gpTripMin) + '\u00b0C') + '</span>' : '';
        selMeta.innerHTML = (picked.brand ? _esc(picked.brand) + ' \u00B7 ' : '') + _fmtWt(Number(picked.weight) || 0) + ' \u00B7 ' + _gpTempInfo(picked).label + warn;
      }
      var selIco = ov.querySelector('[data-gp-sel-ico]');
      if (selIco) selIco.textContent = _thumb(picked);
      var selCard = ov.querySelector('[data-gp-sel-card]');
      if (selCard) selCard.className = 'gp-cc picked';
      var d = Number(picked.weight || 0) - _gpSourceWt;
      var cls = d < 0 ? 'saved' : (d > 0 ? 'heavier' : 'neutral');
      var badge = ov.querySelector('[data-gp-delta-badge]');
      if (badge) badge.className = 'gp-delta ' + cls;
      var deltaVal = ov.querySelector('[data-gp-delta-val]');
      if (deltaVal) deltaVal.textContent = (d < 0 ? '\u2212' : '+') + _gpDeltaLabel(d) + (d === 0 ? '' : (d < 0 ? ' saved' : ' heavier'));
      var applyBtn = ov.querySelector('[data-gp-apply]');
      if (applyBtn) applyBtn.disabled = false;
    } catch (_) {}
  }

  function _renderSwapPicker(slotEl, ov, item, filtered, wxCtx) {
    var list = _gpVisibleList(item, filtered, wxCtx);
    var tbody = ov.querySelector ? ov.querySelector('[data-gp-tbody]') : null;
    var emptyEl = ov.querySelector ? ov.querySelector('[data-gp-empty]') : null;
    if (!tbody) return;
    if (!list.length) {
      tbody.innerHTML = '';
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    var lightest = _gpLightest(list);
    var h = '';
    for (var ri = 0; ri < list.length; ri++) {
      var it = list[ri];
      var d = Number(it.weight || 0) - _gpSourceWt;
      var dCls = d < 0 ? 'saved' : (d > 0 ? 'heavier' : 'neutral');
      var dArrow = d < 0 ? '\u25BC' : (d > 0 ? '\u25B2' : '\u2022');
      var tInfo = _gpTempInfo(it);
      var warnPill = _gpTempWarn(it) ? '<span class="gp-temp-warn" title="Not rated for the trip\u2019s low temp">\u26A0\uFE0F ' + _esc(String(_gpTripMin) + '\u00b0C') + '</span>' : '';
      var micros = '';
      var inPack = false;
      try { inPack = _getPackedState()[it.name] === true; } catch (_) {}
      if (inPack) micros += '<span class="gp-micro packed">IN PACK</span>';
      if (it === lightest) micros += '<span class="gp-micro best">\uD83E\uDEB6 LIGHTEST</span>';
      var picked = !!( _gpPicked && _gpPicked.name === it.name);
      h += '<tr class="gp-row' + (inPack ? ' dim' : '') + (picked ? ' picked' : '') + '" data-gp-pick="1" data-gp-pick-name="' + _esc(it.name) + '" data-gp-pick-cat="' + _esc(it.category || '') + '" data-gp-pick-wt="' + (Number(it.weight) || 0) + '" data-gp-pick-tempwarn="' + (it.tempWarn ? '1' : '0') + '">' +
        '<td><div class="gp-cell-item"><span class="thumb">' + (it.icon || '\uD83D\uDCE6') + '</span>' +
          '<span class="nm">' + (it.brand ? '<span class="brand">' + _esc(it.brand) + '</span>' : '') + '<span class="name">' + _esc(it.name) + ' ' + micros + '</span></span></div></td>' +
        '<td class="gp-cell-cat">' + _esc(it.category || '') + (it.subcategory ? ' \u00B7 ' + _esc(it.subcategory) : '') + '</td>' +
        '<td class="gp-cell-temp"><span class="gp-temp" style="background:' + tInfo.bg + ';border:1px solid ' + tInfo.bd + ';color:' + tInfo.tx + ';">' + tInfo.icon + ' ' + tInfo.label + '</span>' + warnPill + '</td>' +
        '<td class="gp-cell-wt">' + (it === lightest ? '<span class="feather">\uD83E\uDEB6</span>' : '') + _fmtWt(Number(it.weight) || 0) + '</td>' +
        '<td class="gp-cell-delta ' + dCls + '"><span class="d-arrow">' + dArrow + '</span> ' + (d < 0 ? '\u2212' : '+') + _gpDeltaLabel(d) + '</td>' +
      '</tr>';
    }
    tbody.innerHTML = h;
  }

  // Delta label in grams with sign already applied by the caller.
  function _gpDeltaLabel(d) {
    var abs = Math.abs(d);
    if (abs >= 1000) return (abs / 1000).toFixed(2) + ' kg';
    return Math.round(abs) + ' g';
  }

  // ── Pack strategy application (Gear Optimizer parity) ───────────────
  // The pack IS the optimizer filtered by weather, duration and activity, so
  // the strategy menu mirrors the optimizer's Optimization Mode and produces
  // the SAME selections the optimizer shows for the trip's band × activity
  // (shared GearKit vocabulary).
  //   · manual      — closet only, no auto-adjustments: the checklist stays
  //                   exactly as the user left it (optimizer manual).
  //   · recommended — trip-rated closet items + suggestions (MUST/rec) as
  //                   ghosts for required layers with no fitting pick
  //                   (optimizer recommended: hits + reuse + suggestions).
  //   · ultralight  — ONE lightest pick per layer; suggestions fill required
  //                   layers with nothing owned (optimizer ultralight).
  function _applyPackStrategy(slotEl, props, stratKey, allItems, filtered, missingItems, wxCtx) {
    var prevSnap = _createUndoSnapshot();
    var gk = _gk();
    var fitBand = null;
    var fitAct = 'any';
    if (wxCtx && wxCtx.tripTempKnown && gk && typeof gk.bandForTemp === 'function') {
      fitBand = wxCtx.tempHigh != null ? gk.bandForTemp(wxCtx.tempHigh)
        : (wxCtx.tempLow != null ? gk.bandForTemp(wxCtx.tempLow) : null);
      fitAct = _tripActivityKey();
    }

    if (stratKey === 'manual') {
      // Manual: no persistence changes — just feedback + re-render.
      if (window.globalShowToast) window.globalShowToast('\uD83D\uDD90\uFE0F Manual', 'Your closet only \u2014 pack items manually.');
      _capturePackSnapshot();
      mountGearPackWidget(slotEl, props);
      _refreshSideWidgets();
      return;
    }

    var state = _getPackedState();
    var worn = _getWornState();
    var ghostMap = _getGhostPacked();
    var packedLayers = {};

    // Same best-for matcher the optimizer uses at the trip's band × activity.
    function fitsTrip(it) {
      if (!fitBand || !gk || typeof gk.matchForBandActivity !== 'function') return true;
      var t = it.bestForTemp != null ? it.bestForTemp : (it.temp || '');
      if (!t || String(t).toLowerCase().indexOf('any') !== -1) return true;
      return !!gk.matchForBandActivity(it, fitBand, fitAct);
    }
    function markPacked(it) {
      var n = it._name || it.name;
      if (!n) return;
      state[n] = true;
      var lyr = _layer(it);
      if (lyr.cls === 'active' || lyr.cls === 'bottom' || lyr.cls === 'shoes' || lyr.cls === 'socks') worn[n] = true;
      if (lyr.cls) packedLayers[lyr.cls] = true;
    }
    // A missing recommendation (not in closet) packs as a ghost — same as its
    // row's Pack checkbox (td_gear_packed_missing), so it renders as a packed
    // row and the weight widget warns about the unowned item.
    function markGhost(m) {
      var n = m._name || m.name || '';
      if (!n) return;
      var wt = _typicalWeight(m);
      state[n] = true;
      var lyr = m._layer;
      // Persist the layer class so the reconstructed ghost buckets into the
      // SAME subcategory section as the missing row it replaces (user: "packing
      // a not in closet element changes the order — don't"). Without it the
      // name heuristic re-derives the layer and can land elsewhere (e.g.
      // 'Softshell Pants' contains 'shell' → shell instead of bottom).
      ghostMap[n] = { cat: m.category || 'Essentials', wt: wt, layer: (lyr && lyr.cls) || undefined };
      if (lyr && (lyr.cls === 'active' || lyr.cls === 'bottom' || lyr.cls === 'shoes' || lyr.cls === 'socks')) worn[n] = true;
      if (lyr && lyr.cls) packedLayers[lyr.cls] = true;
    }

    if (stratKey === 'recommended') {
      for (var ri = 0; ri < filtered.length; ri++) {
        var rIt = filtered[ri];
        if (!rIt || !(rIt._name || rIt.name)) continue;
        if (fitsTrip(rIt)) markPacked(rIt);
      }
      // Suggestions: every REQUIRED layer that still has no fitting owned
      // pick gets the MUST/rec recommendation as a ghost (optimizer
      // recommended adds suggestions for uncovered layers).
      for (var mi = 0; mi < (missingItems || []).length; mi++) {
        var m = missingItems[mi];
        if (!m || !m._layer || !m._layer.cls) continue;
        if (packedLayers[m._layer.cls]) continue;
        markGhost(m);
      }
    } else {
      // ultralight: one lightest pick per layer.
      var byLayer = {};
      for (var ui = 0; ui < filtered.length; ui++) {
        var uIt = filtered[ui];
        if (!uIt || !(uIt._name || uIt.name)) continue;
        var uKey = _layer(uIt).cls || 'other';
        if (!byLayer[uKey] || Number(uIt.weight || 0) < Number(byLayer[uKey].weight || 0)) byLayer[uKey] = uIt;
      }
      for (var lk in byLayer) {
        if (Object.prototype.hasOwnProperty.call(byLayer, lk)) markPacked(byLayer[lk]);
      }
      // Suggestions fill required layers with no owned pick.
      for (var mi2 = 0; mi2 < (missingItems || []).length; mi2++) {
        var m2 = missingItems[mi2];
        if (!m2 || !m2._layer || !m2._layer.cls) continue;
        if (packedLayers[m2._layer.cls]) continue;
        markGhost(m2);
      }
    }

    _writeChecklist(state);
    try { window.localStorage.setItem('td_gear_worn_state', JSON.stringify(worn)); } catch (_) {}
    _setGhostPacked(ghostMap);

    if (stratKey === 'recommended') {
      if (window.globalShowToast) window.globalShowToast('\u2728 Recommended', 'Trip-rated gear packed \u2014 suggestions added for missing layers.');
    } else {
      if (window.globalShowToast) window.globalShowToast('\uD83E\uDEB6 Ultralight', 'One lightest pick per layer.');
    }
    _capturePackSnapshot();
    mountGearPackWidget(slotEl, props);
    _refreshSideWidgets();
    _triggerUndoToast(stratKey === 'recommended' ? '\u2728 Recommended pack' : '\uD83E\uDEB6 Ultralight pack',
      stratKey === 'recommended' ? 'Trip-rated gear + suggestions' : 'One lightest pick per layer', prevSnap, slotEl, props);
  }

  function _findDriftOverlay(slotEl) {
    // Card first (closed state / fresh re-renders), body fallback (open state
    // after teleport). Refreshes _gpDriftOv so a re-rendered card never
    // serves a stale detached dialog.
    try {
      var inCard = slotEl.querySelector ? slotEl.querySelector('.gp-drift-overlay') : null;
      if (inCard) {
        _gpDriftOv = inCard;
        _gpDriftOvHome = inCard.parentNode || null;
        return inCard;
      }
    } catch (_) {}
    if (_gpDriftOv && _gpDriftOv.isConnected !== false) return _gpDriftOv;
    _gpDriftOv = null;
    return null;
  }

  function _findSummaryOverlay(slotEl) {
    // Card first (closed state / fresh re-renders), body fallback (open state
    // after teleport). Refreshes _gpSummaryOv so a re-rendered card never
    // serves a stale detached dialog.
    try {
      var inCard = slotEl.querySelector ? slotEl.querySelector('.gp-summary-overlay') : null;
      if (inCard) {
        _gpSummaryOv = inCard;
        _gpSummaryOvHome = inCard.parentNode || null;
        return inCard;
      }
    } catch (_) {}
    if (_gpSummaryOv && _gpSummaryOv.isConnected !== false) return _gpSummaryOv;
    _gpSummaryOv = null;
    return null;
  }

  function _findSwapOverlay(slotEl) {
    // Card first (closed state / fresh re-renders), body fallback (open state
    // after teleport). Refreshes _gpSwapOv so a re-rendered card never serves
    // a stale detached dialog.
    try {
      var inCard = slotEl.querySelector ? slotEl.querySelector('.gp-swap-overlay') : null;
      if (inCard) {
        _gpSwapOv = inCard;
        _gpSwapOvHome = inCard.parentNode || null;
        return inCard;
      }
    } catch (_) {}
    if (_gpSwapOv && _gpSwapOv.isConnected !== false) return _gpSwapOv;
    _gpSwapOv = null;
    return null;
  }

  function _openSwapDrawer(slotEl, item, filtered, wxCtx) {
    if (!item) return;
    _swapActiveItem = item;
    try { _swapTriggerEl = document.activeElement || null; } catch (_) { _swapTriggerEl = null; }
    var ov = _findSwapOverlay(slotEl);
    if (!ov) return;
    // True viewport modal: the .at-card backdrop-filter makes it a containing
    // block (fixed/absolute descendants can't escape the card), so teleport
    // the dialog to <body> while open and restore it on close.
    _gpSwapOvHome = ov.parentNode || null;
    try { if (ov.classList) ov.classList.add('gp-swap-overlay--modal'); } catch (_) {}
    if (typeof document !== 'undefined' && document.body && ov.parentNode !== document.body) {
      try { document.body.appendChild(ov); } catch (_) {}
    }
    // Reset picker state per open (mockup parity).
    _gpQuery = '';
    _gpChipSub = true;
    _gpChipCat = true;
    _gpChipPacked = false;
    _gpSort = 'weight';
    _gpSortAsc = true;
    _gpPicked = null;
    _gpSourceWt = Number((item.weight != null ? item.weight : 0) || 0);
    _gpSourceSub = _subCaption(item) || ((item && item.subcategory) ? String(item.subcategory) : '');
    _gpSourceCat = (item && item.category) || '';
    _gpTripMin = (wxCtx && (wxCtx.nightTemp || wxCtx.tempLow) != null)
      ? parseFloat(wxCtx.nightTemp || wxCtx.tempLow) : null;
    try {
      var curVal = ov.querySelector('[data-gp-cur-val]');
      if (curVal) curVal.textContent = item._name || item.name || '';
      var curIco = ov.querySelector('[data-gp-cur-ico]');
      if (curIco) curIco.textContent = _thumb(item);
      var curMeta = ov.querySelector('[data-gp-cur-meta]');
      if (curMeta) curMeta.textContent = _fmtWt(_gpSourceWt) + ' \u00B7 ' + (_gpSourceSub || _gpSourceCat || 'Gear');
      var selVal = ov.querySelector('[data-gp-sel-val]');
      if (selVal) { selVal.textContent = '\u2014'; selVal.className = 'gp-cc-val ph'; }
      var selMeta = ov.querySelector('[data-gp-sel-meta]');
      if (selMeta) selMeta.textContent = 'Pick an item below\u2026';
      var selIco = ov.querySelector('[data-gp-sel-ico]');
      if (selIco) selIco.textContent = '\uD83E\uDD14';
      var selCard = ov.querySelector('[data-gp-sel-card]');
      if (selCard) selCard.className = 'gp-cc';
      var badge = ov.querySelector('[data-gp-delta-badge]');
      if (badge) badge.className = 'gp-delta neutral';
      var deltaVal = ov.querySelector('[data-gp-delta-val]');
      if (deltaVal) deltaVal.textContent = '\u2014';
      var applyBtn = ov.querySelector('[data-gp-apply]');
      if (applyBtn) applyBtn.disabled = true;
      var ctxPill = ov.querySelector('[data-gp-context-pill]');
      if (ctxPill) {
        var cat = _gpSourceCat ? _gpSourceCat.toUpperCase() : 'GEAR';
        var sub = _gpSourceSub ? _gpSourceSub.toUpperCase() : '';
        var act = '';
        try {
          if (window.GearKit && typeof window.GearKit.actDisplay === 'function' && wxCtx && wxCtx.activity) {
            act = ' \u00B7 ' + String(window.GearKit.actDisplay(wxCtx.activity)).toUpperCase();
          }
        } catch (_) {}
        ctxPill.textContent = 'SAME CATEGORY \u00B7 ' + cat + (sub ? ' \u00B7 ' + sub : '') + (_gpTripMin != null && !isNaN(_gpTripMin) ? ' \u00B7 ' + Math.round(_gpTripMin) + '\u00B0C' : '') + act;
      }
      var searchInp = ov.querySelector('[data-gp-search]');
      if (searchInp) searchInp.value = '';
      var clearBtn = ov.querySelector('[data-gp-clear]');
      if (clearBtn) clearBtn.hidden = true;
      var chipSub = ov.querySelector('[data-gp-chip-sub]');
      if (chipSub) chipSub.className = 'gp-chip on';
      var chipCat = ov.querySelector('[data-gp-chip-cat]');
      if (chipCat) chipCat.className = 'gp-chip on';
      var chipPacked = ov.querySelector('[data-gp-chip-packed]');
      if (chipPacked) chipPacked.className = 'gp-chip';
      var sortBtns = ov.querySelectorAll ? ov.querySelectorAll('[data-gp-sort]') : [];
      for (var si = 0; si < sortBtns.length; si++) {
        var ind = sortBtns[si].querySelector ? sortBtns[si].querySelector('.gp-sort-ind') : null;
        if (ind) ind.textContent = (sortBtns[si].getAttribute('data-gp-sort') === _gpSort) ? (_gpSortAsc ? '\u2191' : '\u2193') : '\u21C5';
      }
    } catch (_) {}
    _renderSwapPicker(slotEl, ov, item, filtered, wxCtx);
    ov.hidden = false;
    // A11y: move focus into the dialog (search) for keyboard users.
    try {
      var sInp = ov.querySelector('[data-gp-search]');
      if (sInp && sInp.focus) sInp.focus();
      else {
        var closeBtn = ov.querySelector('[data-gp-swap-close]');
        if (closeBtn && closeBtn.focus) closeBtn.focus();
      }
    } catch (_) {}
  }

  function _closeSwapDrawer(slotEl) {
    try {
      var ov = _findSwapOverlay(slotEl);
      if (ov) {
        ov.hidden = true;
        try { if (ov.classList) ov.classList.remove('gp-swap-overlay--modal'); } catch (_) {}
        // Restore the dialog into the card so a later card re-render keeps
        // exactly one copy of the dialog markup.
        if (_gpSwapOvHome && ov.parentNode !== _gpSwapOvHome) {
          try { _gpSwapOvHome.appendChild(ov); } catch (_) {}
        }
      }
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
    // A swapped-out item's pack weight override is orphaned (the row is
    // renamed to the replacement) — clear it so it can't silently reapply if
    // that name ever returns to the pack (user review: "swap doesn't sync
    // back").
    try {
      var wOv = _getWeightOverrides();
      if (wOv[srcName]) { delete wOv[srcName]; _setWeightOverrides(wOv); }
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
    // Offer to sync the packed weight to the new item's CLOSET weight when a
    // stale pack override was in play (user review: swapping should not keep
    // the old override — the packed weight should match the closet).
    _offerSwapWeightSync(slotEl, props, newName, newWt);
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

  // Swap → closet weight sync (user review: "swap doesn't sync back").
  // When a packed item is swapped for a different closet item and a stale
  // weight override was in play for the replacement, offer to update the
  // packed weight to the new item's CLOSET weight instead of keeping the
  // old override. The swap already deleted the SOURCE's override above;
  // this catches the case where the replacement itself carried an override.
  function _offerSwapWeightSync(slotEl, props, newName, pickedWt) {
    if (!newName) return;
    var it = _findOwnedClosetItem(newName);
    if (!it) return;
    var closetWt = Number(it.weight || 0);
    if (closetWt <= 0) return;
    // The trigger is the OVERRIDE, not the picked weight: the picker already
    // uses the closet weight, but a stale pack override for the replacement's
    // name survives the swap and re-applies on the next mount — that's the
    // "old override" the swap would otherwise keep (user review). Only offer
    // when an override exists AND differs from the closet weight.
    var wOver = _getWeightOverrides();
    if (wOver[newName] == null) return; // no override in play → nothing to sync
    var overrideWt = Number(wOver[newName]) || 0;
    if (overrideWt === closetWt) return; // override matches the closet → in sync
    var doSync = function () {
      try {
        var wo = _getWeightOverrides();
        if (wo[newName] != null) { delete wo[newName]; _setWeightOverrides(wo); }
        // Also fix the packed row's weight so the re-render shows the closet
        // value (the override was what kept the old number alive).
        if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
          for (var i = 0; i < window.lastApiResult.totalList.length; i++) {
            var t = window.lastApiResult.totalList[i];
            if ((t.name || t.item || '') === newName) { t.weight = closetWt; break; }
          }
        }
      } catch (_) {}
      if (window.globalShowToast) {
        window.globalShowToast('\u2696\uFE0F Weight synced', newName + ' now uses its closet weight (' + _fmtWt(closetWt) + ').');
      }
      try { mountGearPackWidget(slotEl, props); } catch (_) {}
      _refreshSideWidgets();
    };
    if (typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: 'Use closet weight?',
        message: newName + ' weighs ' + _fmtWt(closetWt) + ' in your gear closet, but this pack kept an old override of ' + _fmtWt(overrideWt) + '. Update the packed weight to the closet weight?',
        confirmLabel: 'Use closet weight',
        cancelLabel: 'Keep override',
        type: 'primary',
        onConfirm: doSync
      });
    } else if (typeof window.globalShowConfirmDialog === 'function') {
      window.globalShowConfirmDialog('Use closet weight?', newName + ' weighs ' + _fmtWt(closetWt) + ' in your gear closet, but this pack kept an old override of ' + _fmtWt(overrideWt) + '. Update the packed weight to the closet weight?', 'Use closet weight', 'Keep override', doSync);
    }
    // No dialog helper (test VM / pre-boot) → keep the override; the offer is
    // a UX nicety, never a blocker.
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
            // Shared commit: persist the override, close, re-render, then
            // offer the one-time "Update closet too?" sync (user review:
            // weight overrides silently diverge from the closet).
            _commitWeightOverride(slotEl, _lastMountProps, _weightActiveName, Math.max(0, Math.round(g) || 0));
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

  // Resolve the AT "Gear Pack right panel" host for the progress wrap
  // (progress bar + Pack Summary + Clear packed). props.progressHost may be
  // an element or an id string; returns null when not configured (the wrap
  // then stays inside the widget card, the default for every other surface).
  function _resolveProgressHost(props) {
    if (!props || !props.progressHost) return null;
    var host = props.progressHost;
    if (typeof host === 'string') {
      try {
        if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
          host = document.getElementById(host);
        } else {
          host = null;
        }
      } catch (_) { host = null; }
    }
    return host || null;
  }

  // Open a row's detail popover — the SAME popover the ⋯ button toggles.
  // Shared by the ⋯ click and the .gp-info hover (user: hovering the row
  // info shows the same item details as the ⋯ button). byHover marks the
  // open as hover-driven so the document mouseout can auto-close it;
  // clicking ⋯ on an already-hover-open popover closes it (toggle parity).
  // hoverX (clientX of the mouseover) anchors a HOVER-open popover near the
  // pointer instead of the row's right edge where the ⋯ button sits (user:
  // the popover appeared at the ⋯ button, not at the cursor).
  function _openRowDetailPop(slotEl, rowEl, byHover, hoverX) {
    if (!slotEl || !rowEl) return false;
    var pop = rowEl.querySelector ? rowEl.querySelector('.gp-detail-pop') : null;
    var wasOpen = pop && !pop.hidden;
    // Hover over an ALREADY-open row (pointer gliding between name/sub/worn
    // spans fires repeated mouseover) must NOT flicker-close it — only a
    // fresh hover opens, and only the ⋯ click toggles a hover-open popover.
    if (byHover && wasOpen) return true;
    var allPops = slotEl.querySelectorAll ? slotEl.querySelectorAll('.gp-detail-pop') : [];
    for (var ppi = 0; ppi < allPops.length; ppi++) {
      if (allPops[ppi] && !allPops[ppi].hidden) allPops[ppi].hidden = true;
    }
    var allRows = slotEl.querySelectorAll ? slotEl.querySelectorAll('.gp-item') : [];
    for (var ri = 0; ri < allRows.length; ri++) {
      if (allRows[ri] && allRows[ri].classList) allRows[ri].classList.remove('popover-open');
    }
    // Only a FRESH hover open is hover-owned — re-hovering an already-open
    // (click-pinned) popover must not make it auto-close on mouseout.
    _gpPopByHover = !!(byHover && !wasOpen);
    if (!wasOpen && pop) {
      try {
        if (rowEl.getBoundingClientRect) {
          var rowRect = rowEl.getBoundingClientRect();
          if (window.innerHeight - rowRect.bottom < 220) {
            pop.style.top = 'auto';
            pop.style.bottom = 'calc(100% + 4px)';
          } else {
            pop.style.top = 'calc(100% + 4px)';
            pop.style.bottom = 'auto';
          }
          // Horizontal: the CSS default anchors the popover to the row's
          // RIGHT edge (right:4px — where the ⋯ button lives). Hover opens
          // shift it to the pointer X instead (clamped to the row box so it
          // never overflows); click-open keeps the right-anchored default.
          if (byHover && hoverX != null && rowRect.left != null) {
            var relX = hoverX - rowRect.left;
            var maxLeft = Math.max(0, (rowRect.width || 260) - 264);
            pop.style.left = Math.min(Math.max(relX - 24, 0), maxLeft) + 'px';
            pop.style.right = 'auto';
          } else {
            pop.style.left = 'auto';
            pop.style.right = '4px';
          }
        }
      } catch (_) {}
      pop.hidden = false;
      if (rowEl.classList) rowEl.classList.add('popover-open');
    }
    return wasOpen;
  }

  // Hide every open detail popover in this widget (used by the popover
  // actions — Swap / Edit / Full Details — so the item details disappear when
  // the user acts on them, same behavior the user asked for on swap as edit).
  function _closeDetailPopovers(slotEl) {
    var pops = slotEl.querySelectorAll ? slotEl.querySelectorAll('.gp-detail-pop') : [];
    for (var pi = 0; pi < pops.length; pi++) {
      if (pops[pi] && !pops[pi].hidden) pops[pi].hidden = true;
    }
    var rows = slotEl.querySelectorAll ? slotEl.querySelectorAll('.popover-open') : [];
    for (var rj = 0; rj < rows.length; rj++) {
      if (rows[rj] && rows[rj].classList) rows[rj].classList.remove('popover-open');
    }
    _gpPopByHover = false;
    clearTimeout(_gpPopHideTimer);
  }

  // Document-level mouseout: closes a HOVER-open detail popover 180ms after
  // the pointer leaves both the row and the popover (Gear Optimizer cell-hover
  // parity — the delay lets the cursor cross from the row into the popover).
  // Wired once per load; click-open popovers are untouched (flag is false).
  function _gpDetailDocMouseout(ev) {
    if (!_gpPopByHover) return;
    var to = ev && ev.relatedTarget;
    var intoPop = to && to.closest && to.closest('.gp-detail-pop');
    var intoRow = to && to.closest && to.closest('.gp-item');
    if (intoPop || intoRow) { clearTimeout(_gpPopHideTimer); return; }
    clearTimeout(_gpPopHideTimer);
    _gpPopHideTimer = setTimeout(function () {
      if (!_gpPopByHover) return;
      _gpPopByHover = false;
      if (typeof document !== 'undefined' && document.querySelectorAll) {
        var pops = document.querySelectorAll('.gp-detail-pop');
        for (var i = 0; i < pops.length; i++) {
          if (pops[i] && !pops[i].hidden) pops[i].hidden = true;
        }
        var rows = document.querySelectorAll('.popover-open');
        for (var j = 0; j < rows.length; j++) {
          if (rows[j] && rows[j].classList) rows[j].classList.remove('popover-open');
        }
      }
    }, 180);
  }

  function mountGearPackWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    _lastMountProps = props;
    // Quick-add context pill: when the search opens from an empty-sub chip or
    // a group ✚, a clearable pill carries the destination category (+ sub for
    // chips). It FILTERS the results to that category (the typed term narrows
    // further) and sets where a "Pack as new (not in closet)" ghost lands —
    // closet items keep their OWN category/subcategory (priority). Per-mount
    // so a stale pill can't leak across re-mounts into an unrelated search.
    var _qaPill = null;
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
    // Pack strategy — mirrors the Gear Optimizer's Optimization Mode exactly
    // (manual / recommended / ultralight), because the pack IS the optimizer
    // filtered by weather, duration and activity: same vocabulary, same
    // results. Legacy 'balanced' (the pre-alignment default) maps to
    // 'recommended' — its auto-pack behavior is the closest semantic.
    // Resolved EARLY (before missing detection) so manual mode can suppress
    // the suggestion/not-in-closet rows the way the optimizer does.
    var currentStrategy = 'recommended';
    try {
      var rawStrat = (window.localStorage && window.localStorage.getItem('td_gear_pack_strategy')) || 'recommended';
      currentStrategy = rawStrat === 'balanced' ? 'recommended' : rawStrat;
    } catch (_) {}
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
      var gLayer = (gd && gd.layer && LAYERS[gd.layer]) || null;
      _insertAtCategoryStart(allItems, {
        name: gk, item: gk, category: (gd && gd.cat) || 'Essentials',
        // Re-attach the chip-prefill subcategory so the ghost keeps bucketing
        // under the same sub across reloads.
        subcategory: (gd && gd.sub) ? String(gd.cat || 'Essentials') + '>' + gd.sub : undefined,
        weight: (gd && Number(gd.wt)) || 0, _name: gk, _ghost: true, packed: true,
        // Re-attach the missing row's essential flag (persisted on
        // ghost-pack) so the ghost keeps the MUST badge next to NOT IN
        // CLOSET across reloads, and its layer so the row strips + buckets
        // exactly like its recommendation row did.
        _must: (gd && gd.must) ? true : undefined,
        _layer: gLayer
      }, (gd && gd.cat) || 'Essentials');
    }

    // Detect missing mandatory gear. Manual mode = "your closet only" — the
    // Gear Optimizer shows NO suggestion chips in manual, so the pack must
    // not inject NOT-IN-CLOSET / MUST recommendation rows either (user
    // request: same behavior as the optimizer).
    var missingItems = currentStrategy === 'manual' ? [] : _detectMissingMandatory(allItems, wxCtx, draft);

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

    // ALWAYS render the canonical main categories (GearTaxonomy ORDER) even
    // when empty (user request: "always show all the main categories, no
    // rules to hide any of them for now"). Legacy category keys that carry
    // items (Footwear, Accessory, Carry, …) still render their own groups
    // because they land in `categorized` from the items themselves.
    var MAIN_CATS = ['Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other'];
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
    body += '<div class="gp-wx-body" id="gp-wx-body">';      body += _weatherContext(wxCtx, mustCount, autoCount, missingItems, hasWeather, currentStrategy === 'manual');
    // Trigger strip (user request): the CONDITIONS that drove the gear
    // recommendations — cold / very cold / hot, UV, windy, rainy, plus trip
    // structure (overnight / quick trip) — instead of a raw max/min/wind/
    // precip forecast. Always rendered (trip triggers need no weather); the
    // strip returns '' when nothing applies (the amber unavailable banner
    // covers that case).
    body += _triggerStrip(wxCtx, draft, hasWeather);

    body += '</div>';
    body += '</div>';

    // Progress wrap (progress bar + Pack Summary + Clear packed). Rendered
    // into the widget card by default; when the AT view passes
    // props.progressHost (the 🎒 Gear Pack right panel), the wrap is placed
    // in that host instead so the Focus-grid card shows just the checklist.
    // Progress bar + count stay on the first line; the action buttons (Pack
    // Summary / Pack vs. Closet / Clear packed) move to their OWN second row
    // below the bar (user request) so the progress strip doesn't crowd.
    var progressHtml = '<div class="gp-progress-wrap">' +
      '<div class="gp-progress-track"><div class="gp-progress-fill" style="width:' + pct + '%;"></div></div>' +
      '<span class="gp-progress-count">' + packedCount + '<span class="gp-progress-sep">/</span><span class="gp-progress-total">' + totalItems + '</span></span>' +
      '</div>' +
      '<div class="gp-progress-actions">' +
        '<button type="button" class="gp-action-btn gp-btn-summary" data-gp-summary="1" title="Quick summary of the packed items" aria-label="Pack summary">\uD83C\uDF92 Pack Summary</button>' +
        '<button type="button" class="gp-action-btn gp-btn-drift" data-gp-review-drift="1" title="Review pack vs. closet — weight changes, now-in-closet items, lighter alternatives in one place" aria-label="Review pack vs. closet">\uD83D\uDD0E Pack vs. Closet</button>' +
        '<button type="button" class="gp-action-btn gp-btn-clear" data-gp-clear-all="1" title="Uncheck all items">\u2715 Clear packed</button>' +
      '</div>';
    var progressHost = _resolveProgressHost(props);
    if (!progressHost) body += progressHtml;

    // Quick Add Search
    body += _buildQuickAddBar();

    // Gear items
    body += _buildItems(categorized, packed, wxCtx, missingItems, draft, currentStrategy === 'manual');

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
    // never overrides the shell's .at-card for other consumers). currentStrategy
    // was resolved early (above) so manual mode gates missing-detection.
    var html = '<div class="at-card widget gp-card">' +
      '<div class="gp-main-header w-h">' +
        '<div class="gp-main-left">' +
          '<h3 class="gp-main-title">&#127754; Gear Pack</h3>' +
        '</div>' +
        '<div class="gp-main-actions">' +
          // Canonical 🎭 DEMO badge — top-right of the widget, next to the
          // strategy menu, when the weather key is missing (same badge the
          // other plugin widgets carry; routes to Preferences → API Keys).
          _weatherDemoBadge() +
          '<div class="gp-strategy-wrap strategy-wrap">' +
            '<button type="button" class="gp-action-btn strategy-trigger gp-strategy-trigger" data-gp-strategy-btn="1" title="Pack strategy" aria-label="Pack strategy">&#8943;</button>' +
            '<div class="strategy-menu gp-strategy-menu" hidden data-gp-strategy-menu="1">' +
              '<button type="button" class="strategy-item' + (currentStrategy === 'manual' ? ' active' : '') + '" data-gp-strategy="manual">' +
                '<span class="s-ico">&#128076;&#65039;</span>' +
                '<div class="s-txt"><strong>Manual</strong><span class="s-desc">Your closet only &middot; no auto-adjustments</span></div>' +
                '<span class="s-check">&#10003;</span>' +
              '</button>' +
              '<button type="button" class="strategy-item' + (currentStrategy === 'recommended' ? ' active' : '') + '" data-gp-strategy="recommended">' +
                '<span class="s-ico">&#10024;</span>' +
                '<div class="s-txt"><strong>Recommended</strong><span class="s-desc">Adds suggestions + reuse</span></div>' +
                '<span class="s-check">&#10003;</span>' +
              '</button>' +
              '<button type="button" class="strategy-item' + (currentStrategy === 'ultralight' ? ' active' : '') + '" data-gp-strategy="ultralight">' +
                '<span class="s-ico">&#129693;</span>' +
                '<div class="s-txt"><strong>Ultralight</strong><span class="s-desc">One lightest pick per layer</span></div>' +
                '<span class="s-check">&#10003;</span>' +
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
        (mustCount > 0 ? '<span class="mp-badge must">' + mustCount + ' required</span>' : '') +
        (autoCount > 0 ? '<span class="mp-badge auto">' + autoCount + ' auto</span>' : '') +
      '</div>' +
      body +
      // V3 parity: Gear Picker swap dialog — card-scoped overlay (the
      // .at-card backdrop-filter makes it a containing block for fixed
      // descendants, so the overlay is absolute within the card). Mirrors
      // the gear_pack_concept_v3 mockup: compare cards, search + magic,
      // filter chips, sortable table, Replace footer.
      '<div class="gp-swap-overlay" hidden>' +
        '<div class="gp-swap-drawer gp-picker" role="dialog" aria-modal="true" aria-label="Swap item alternative">' +
          '<div class="gp-head">' +
            '<div class="gp-head-left">' +
              '<span class="gp-head-ico">&#128260;</span>' +
              '<div>' +
                '<div class="gp-title">Swap Item</div>' +
                '<div class="gp-title-sub">' +
                  '<span class="gp-pill" data-gp-mode-pill>GEAR PICKER &#183; SWAP</span>' +
                  '<span class="gp-pill ghost" data-gp-context-pill>SAME CATEGORY</span>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<button type="button" class="gp-close" data-gp-swap-close aria-label="Close">&#10005;</button>' +
          '</div>' +
          '<div class="gp-body">' +
            '<div class="gp-compare">' +
              '<div class="gp-cc">' +
                '<span class="gp-cc-ico" data-gp-cur-ico>&#129518;</span>' +
                '<div class="gp-cc-txt">' +
                  '<div class="gp-cc-lbl">Current</div>' +
                  '<div class="gp-cc-val" data-gp-cur-val>&mdash;</div>' +
                  '<div class="gp-cc-meta" data-gp-cur-meta></div>' +
                '</div>' +
              '</div>' +
              '<div class="gp-delta neutral" data-gp-delta-badge><span class="d-sub">Delta</span><span data-gp-delta-val>&mdash;</span></div>' +
              '<div class="gp-cc" data-gp-sel-card>' +
                '<span class="gp-cc-ico" data-gp-sel-ico>&#129300;</span>' +
                '<div class="gp-cc-txt">' +
                  '<div class="gp-cc-lbl">Selected</div>' +
                  '<div class="gp-cc-val ph" data-gp-sel-val>&mdash;</div>' +
                  '<div class="gp-cc-meta" data-gp-sel-meta>Pick an item below&#8230;</div>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="gp-search">' +
              '<div class="gp-search-wrap">' +
                '<span class="gp-search-ico">&#128269;</span>' +
                '<input type="text" class="gp-search-input" data-gp-search placeholder="Search your gear closet \u2014 name, brand, category\u2026" autocomplete="off" aria-label="Search your gear closet" />' +
                '<button type="button" class="gp-clear" data-gp-clear hidden>&#10005; Clear</button>' +
              '</div>' +
              '<button type="button" class="gp-magic" data-gp-magic title="Auto-select lightest item" aria-label="Auto-select lightest item">&#10024;</button>' +
            '</div>' +
            '<div class="gp-chips">' +
              '<button type="button" class="gp-chip on" data-gp-chip-sub>&#127919; Same subcategory</button>' +
              '<button type="button" class="gp-chip on" data-gp-chip-cat>&#128230; Same category</button>' +
              '<button type="button" class="gp-chip" data-gp-chip-packed>&#128270; Show already-packed</button>' +
            '</div>' +
            '<div class="gp-list">' +
              '<table class="gp-table">' +
                '<thead><tr>' +
                  '<th style="width:auto;"><button type="button" class="gp-sort" data-gp-sort="name">Item <span class="gp-sort-ind">&#8645;</span></button></th>' +
                  '<th style="width:96px;"><button type="button" class="gp-sort" data-gp-sort="category">Category <span class="gp-sort-ind">&#8645;</span></button></th>' +
                  '<th style="width:98px; text-align:center;">Temp</th>' +
                  '<th style="width:84px; text-align:right;"><button type="button" class="gp-sort" data-gp-sort="weight">Weight <span class="gp-sort-ind">&#8645;</span></button></th>' +
                  '<th style="width:96px; text-align:right;"><button type="button" class="gp-sort" data-gp-sort="delta">Delta <span class="gp-sort-ind">&#8645;</span></button></th>' +
                '</tr></thead>' +
                '<tbody data-gp-tbody></tbody>' +
              '</table>' +
              '<div class="gp-empty" data-gp-empty hidden>No matches \u2014 keep typing, or the item isn\u2019t in your closet.</div>' +
            '</div>' +
            '<div class="gp-foot">' +
              // 🪶 = the ULTRALIGHT feather (same icon the table marks the
              // lightest row with and the Ultralight Pack toast uses) — not
              // the 🦖 codepoint the numeric entity below would render.
              '<div class="gp-foot-hint">\uD83E\uDEB6 = lightest option \u00B7 \u25BC = lighter \u00B7 \u25B2 = heavier than current</div>' +
              '<div>' +
                '<button type="button" class="gp-btn cancel" data-gp-cancel>Cancel</button>' +
                '<button type="button" class="gp-btn primary" data-gp-apply disabled>Replace item</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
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
      // Quick packed-items summary (user request) — lists every packed item
      // with weight + role. Teleports to <body> while open (true viewport
      // modal, same as the swap dialog — the .at-card backdrop-filter is a
      // containing block).
      '<div class="gp-summary-overlay" hidden data-gp-summary-overlay>' +
        '<div class="gp-summary-modal" role="dialog" aria-modal="true" aria-label="Packed items summary">' +
          '<div class="gp-sm-header"><h3>&#127754; Packed Items Summary</h3>' +
            '<button type="button" class="gp-sd-close" data-gp-summary-close aria-label="Close">&#10005;</button></div>' +
          _buildPackSummaryHtml(filtered, packed) +
        '</div>' +
      '</div>' +
      // Review pack vs. closet (user review: drift checker runs passively —
      // this footer action shows the SAME diff — weight changes, ghosts now
      // in the closet, lighter alternatives — in ONE place instead of 3
      // separate toasts). Teleports to <body> while open (true viewport
      // modal, same as the swap/summary dialogs).
      '<div class="gp-drift-overlay" hidden data-gp-drift-overlay>' +
        '<div class="gp-drift-modal" role="dialog" aria-modal="true" aria-label="Review pack vs. closet">' +
          '<div class="gp-drift-head"><h3>&#128270; Pack vs. Closet</h3>' +
            '<button type="button" class="gp-sd-close" data-gp-drift-close aria-label="Close">&#10005;</button></div>' +
          '<div class="gp-drift-body" data-gp-drift-body></div>' +
        '</div>' +
      '</div>' +
    '</div>';

    slotEl.innerHTML = html;
    _updateMobileBar(packedCount, totalItems, carryWt, slotEl);

    // Progress wrap relocation: when the AT view passes progressHost (the
    // 🎒 Gear Pack right panel), render the wrap into that host instead of
    // the card body. The host persists across re-mounts, so the wrap is
    // re-rendered on every mount (each pack toggle re-mounts the widget).
    var progressHost = _resolveProgressHost(props);
    if (progressHost) {
      if (typeof progressHost.innerHTML !== 'undefined') progressHost.innerHTML = progressHtml;
    }

    // ── Wire event handlers ────────────────────────────────────────────
    var card = slotEl.querySelector('.at-card');
    if (!card) return;

    function handleCardClick(e) {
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
        // Outside click also closes a HOVER-open popover — drop the hover
        // ownership so a stale mouseout timer can't act later.
        _gpPopByHover = false;
        clearTimeout(_gpPopHideTimer);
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

      // Weight picker confirm → persist override and re-render (shared
      // commit also offers the one-time closet sync — user review: weight
      // overrides never promote to the closet).
      if (e.target.closest && e.target.closest('[data-gp-weight-confirm]')) {
        if (e.stopPropagation) e.stopPropagation();
        var ovC = slotEl.querySelector('[data-gp-weight-overlay]');
        var numC = ovC && ovC.querySelector ? ovC.querySelector('[data-gp-weight-num]') : null;
        var gramsC = parseInt(numC ? numC.value : '0', 10) || 0;
        _commitWeightOverride(slotEl, props, _weightActiveName, gramsC);
        return;
      }

      // Weight picker backdrop click (outside the popover card)
      if (e.target.closest && e.target.closest('[data-gp-weight-overlay]') && !e.target.closest('.gp-weight-popover')) {
        _closeWeightPicker(slotEl);
        return;
      }

      // Pack Summary open (the 🎒 button in the progress row). True viewport
      // modal: teleport to <body> so the .at-card containing block can't
      // clip it (same pattern as the swap dialog), restore on close.
      if (e.target.closest('[data-gp-summary]')) {
        var sumOv = _findSummaryOverlay(slotEl);
        if (sumOv) {
          _gpSummaryOvHome = sumOv.parentNode || null;
          try { if (sumOv.classList) sumOv.classList.add('gp-summary-overlay--modal'); } catch (_) {}
          if (typeof document !== 'undefined' && document.body && sumOv.parentNode !== document.body) {
            try { document.body.appendChild(sumOv); } catch (_) {}
          }
          sumOv.removeAttribute('hidden');
        }
        return;
      }
      // Pack Summary close (✕ button or backdrop click)
      if (e.target.closest('[data-gp-summary-close]') || (e.target.classList && e.target.classList.contains('gp-summary-overlay'))) {
        var sumOv2 = _findSummaryOverlay(slotEl);
        if (sumOv2) {
          sumOv2.setAttribute('hidden', '');
          try { if (sumOv2.classList) sumOv2.classList.remove('gp-summary-overlay--modal'); } catch (_) {}
          if (_gpSummaryOvHome && sumOv2.parentNode !== _gpSummaryOvHome) {
            try { _gpSummaryOvHome.appendChild(sumOv2); } catch (_) {}
          }
        }
        return;
      }

      // Review pack vs. closet (user review: drift checker runs passively —
      // this footer action shows the unified diff — weight changes, ghosts
      // now in the closet, lighter alternatives — in one place instead of 3
      // separate toasts). Runs the same check the passive toasts use.
      if (e.target.closest('[data-gp-review-drift]')) {
        var driftOv = _findDriftOverlay(slotEl);
        if (driftOv) {
          var driftBody = slotEl.querySelector ? slotEl.querySelector('[data-gp-drift-body]') : null;
          if (driftBody) driftBody.innerHTML = _buildDriftReviewHtml(gearPackCheckClosetDrift());
          // True viewport modal: teleport to <body> so the .at-card containing
          // block can't clip it (same pattern as the swap/summary dialogs).
          _gpDriftOvHome = driftOv.parentNode || null;
          try { if (driftOv.classList) driftOv.classList.add('gp-drift-overlay--modal'); } catch (_) {}
          if (typeof document !== 'undefined' && document.body && driftOv.parentNode !== document.body) {
            try { document.body.appendChild(driftOv); } catch (_) {}
          }
          driftOv.removeAttribute('hidden');
        }
        return;
      }
      // Review pack vs. closet close (✕ button or backdrop click)
      if (e.target.closest('[data-gp-drift-close]') || (e.target.classList && e.target.classList.contains('gp-drift-overlay'))) {
        var driftOv2 = _findDriftOverlay(slotEl);
        if (driftOv2) {
          driftOv2.setAttribute('hidden', '');
          try { if (driftOv2.classList) driftOv2.classList.remove('gp-drift-overlay--modal'); } catch (_) {}
          if (_gpDriftOvHome && driftOv2.parentNode !== _gpDriftOvHome) {
            try { _gpDriftOvHome.appendChild(driftOv2); } catch (_) {}
          }
        }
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

      // Strategy menu item chosen — the three modes mirror the Gear
      // Optimizer's Optimization Mode (manual / recommended / ultralight)
      // and apply the SAME selection logic the optimizer shows for this trip's
      // band × activity (the pack is the optimizer filtered by weather,
      // duration and activity).
      var stratItem = e.target.closest('[data-gp-strategy]');
      if (stratItem) {
        var stratKey = stratItem.getAttribute('data-gp-strategy') || 'recommended';
        try { window.localStorage.setItem('td_gear_pack_strategy', stratKey); } catch (_) {}
        var sMenu2 = slotEl.querySelector('[data-gp-strategy-menu]');
        if (sMenu2) sMenu2.hidden = true;
        _applyPackStrategy(slotEl, props, stratKey, allItems, filtered, missingItems, wxCtx);
        return;
      }

      // Manual-mode advisory shortcut → jump straight to an auto mode
      // (same persistence + selection path as the strategy menu item, so the
      // results are identical to choosing Recommended/Ultralight there).
      var advStratBtn = e.target.closest('[data-gp-advisory-strategy]');
      if (advStratBtn) {
        var advKey = advStratBtn.getAttribute('data-gp-advisory-strategy') || 'recommended';
        try { window.localStorage.setItem('td_gear_pack_strategy', advKey); } catch (_) {}
        _applyPackStrategy(slotEl, props, advKey, allItems, filtered, missingItems, wxCtx);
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
        // The ghost lands in the context pill's category + subcategory (the
        // destination picked from a sub-chip or group ✚) instead of 'Other' —
        // closet items keep their OWN category/subcategory (priority).
        var qaPillCtx = _qaPill || null;
        _addGhostItemToPack(slotEl, props,
          qaAddGhostBtn.getAttribute('data-gp-qa-add-ghost'),
          (qaPillCtx && qaPillCtx.cat) || 'Other', 0, allItems,
          (qaPillCtx && qaPillCtx.sub) || '');
        return;
      }

      // Quick add swap click → open the Gear Picker PRE-SEEDED with the
      // candidate (mockup parity: "clicking opens the Gear Picker pre-seeded
      // with that candidate") instead of swapping inline — the user confirms
      // the replacement in the full picker, with the candidate already
      // selected so Replace is armed.
      var qaSwapBtn = e.target.closest('[data-gp-qa-swap]');
      if (qaSwapBtn) {
        var oldItemName = qaSwapBtn.getAttribute('data-gp-qa-swap');
        var newItemName = qaSwapBtn.getAttribute('data-gp-qa-swap-new');
        var newCat = qaSwapBtn.getAttribute('data-gp-qa-cat') || 'Essentials';
        var newWt = Number(qaSwapBtn.getAttribute('data-gp-qa-wt') || 0);
        var oldItem = _findFilteredItem(oldItemName, filtered)
          || { name: oldItemName, _name: oldItemName, category: newCat, weight: 0 };
        _openSwapDrawer(slotEl, oldItem, allItems, wxCtx);
        var candidate = null;
        try {
          var closetQ = _getAllClosetItems();
          for (var qsi = 0; qsi < closetQ.length; qsi++) {
            if ((closetQ[qsi].name || closetQ[qsi].item || '') === newItemName) { candidate = closetQ[qsi]; break; }
          }
        } catch (_) {}
        if (!candidate) candidate = { name: newItemName, category: newCat, weight: newWt };
        _gpPicked = candidate;
        _gpUpdateSelected(slotEl, candidate, oldItemName);
        var ovQ = _findSwapOverlay(slotEl);
        if (ovQ) _renderSwapPicker(slotEl, ovQ, oldItem, allItems, wxCtx);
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

      // View summary button
      if (e.target.closest('[data-gp-action="view-summary"]')) {
        mountGearPackWidget(slotEl, Object.assign({}, props, { mode: 'summary' }));
        return;
      }

      // (Detail popover ✕ close is handled further down with the other
      // detail-pop branches: it must ALSO drop the row's .popover-open class
      // — hidden alone can't hide the pop, because the row-open rule uses
      // display:block !important which overrides the hidden attribute.)

      // Context pill ✕ (data-gp-qa-pill-clear) → drop the category/sub pill
      // AND the prefilled term, restoring the pristine unfiltered search.
      if (e.target.closest('[data-gp-qa-pill-clear]')) {
        _qaPill = null;
        _renderQaPill();
        var pillInp = slotEl.querySelector('.gp-qa-input');
        if (pillInp) {
          pillInp.value = '';
          if (pillInp.focus) pillInp.focus();
          if (typeof renderQaResults === 'function') renderQaResults('');
        }
        return;
      }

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

      // Counts-as cycle (user request): Carry → Worn → Consumed, mirroring
      // the pill labels. Persists the type on the item (weightType) and the
      // worn boolean for the Worn state; the Weight/Category side widgets
      // re-mount via _refreshSideWidgets and count it correctly.
      var wornBtn = e.target.closest('[data-gp-worn]');
      if (wornBtn) {
        e.stopPropagation();
        var wName = wornBtn.getAttribute('data-gp-worn');
        if (wName) {
          var curType = 'carry';
          try {
            if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
              for (var fi = 0; fi < window.lastApiResult.totalList.length; fi++) {
                var fIt = window.lastApiResult.totalList[fi];
                if ((fIt.name || fIt.item || '') === wName) { curType = _wtType(fIt) || 'carry'; break; }
              }
            }
          } catch (_) {}
          var nextType = curType === 'carry' ? 'worn' : (curType === 'worn' ? 'consumable' : 'carry');
          var wState = _getWornState();
          wState[wName] = nextType === 'worn';
          try { window.localStorage.setItem('td_gear_worn_state', JSON.stringify(wState)); } catch (_) {}
          try {
            if (window.lastApiResult && window.lastApiResult.totalList) {
              for (var wi = 0; wi < window.lastApiResult.totalList.length; wi++) {
                var itName = (window.lastApiResult.totalList[wi].name || window.lastApiResult.totalList[wi].item || '');
                if (itName === wName) {
                  window.lastApiResult.totalList[wi].weightType = nextType;
                  if (window.lastApiResult.totalList[wi].markedAsWeightType != null) {
                    window.lastApiResult.totalList[wi].markedAsWeightType = nextType;
                  }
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
        // A recommendation row with a CLOSET MATCH (the user owns a suitable
        // item) must pack the REAL owned item's name, not the recommendation
        // name: the mount-time promotion (packed[match.name] → the row moves
        // into the real checked list) and the pack count both key on the
        // owned name, and ghosting under the rec name would pack a phantom
        // (audit fix: the "Pack adidas t shirt blue" checkbox packed a
        // 'Merino Base Layer' ghost instead of the owned t-shirt).
        if (!cb && itemEl.getAttribute('data-gp-missing')) {
          for (var _rci = 0; _rci < _currentMissing.length; _rci++) {
            if (_currentMissing[_rci] && _currentMissing[_rci]._name === itemName
              && _currentMissing[_rci]._closetMatch) {
              itemName = _currentMissing[_rci]._closetMatch.name
                || _currentMissing[_rci]._closetMatch.item || itemName;
              break;
            }
          }
        }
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
                _gm[itemName] = {
                  // The missing row's OWN category (Companion / Sleep /
                  // Shelter / Cook & Hydration / Essentials / Other /
                  // Clothing), never a hardcoded 'Clothing' — a kit-category
                  // recommendation packed from its row checkbox must land in
                  // its real group on re-mount (audit fix: stove recs were
                  // ghosting into the Clothing group).
                  cat: (_mItem && _mItem.category) || 'Clothing',
                  wt: _gWt,
                  // Keep the missing row's layer so the ghost re-renders in
                  // the same subcategory section (see markGhost), and its
                  // essential flag so the ghost keeps the MUST badge next to
                  // NOT IN CLOSET (user request).
                  layer: (_mItem && _mItem._layer && _mItem._layer.cls) || undefined,
                  must: (_mItem && _mItem._must === true) ? true : undefined
                };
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
        // The swap button lives INSIDE the item-details popover — close it
        // before the drawer opens (user: swap must hide the item details).
        _closeDetailPopovers(slotEl);
        if (msItem) _openSwapDrawer(slotEl, msItem, filtered, wxCtx);
        return;
      }

      // ⚙️ Gear Optimizer (qa-panel button + strategy menu row): open the
      // matrix as a FULL panel over the view (opts.fullscreen expands the
      // inspector sheet to full width — user request: "open the gear
      // optimizer in full panel mode over the active trip").
      var optLink = e.target.closest('[data-gp-action="open-gear-optimizer"]');
      if (optLink) {
        if (typeof window !== 'undefined') {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            try { window.globalRightInspector.mountPanel('gear-optimizer', {}, { fullscreen: true }); return; } catch (_) {}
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
          // Ghost rows carry data-gp-item (not data-gp-missing): the ghost
          // row is a packed placeholder, and "+ Add to Closet" promotes it
          // to a real closet item — the name comes from data-gp-item (user
          // review: reuse the ghost name + delete the ghost map entry on
          // save, not on the next drift check).
          var missingName = missingRow.getAttribute('data-gp-missing') || missingRow.getAttribute('data-gp-item') || '';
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
              // Ghost context carry (user: chip → quick-add → ghost → closet):
              // a ghost created from a chip-prefilled search stored its sub
              // in the ghost map — keep it when prefilling the create dialog.
              if (!prefill.subcategory) {
                var ghostCtx = _getGhostPacked()[missingName];
                if (ghostCtx && ghostCtx.sub) prefill.subcategory = ghostCtx.sub;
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
                // Ghost reconciliation (user review): creating the closet item
                // from a ghost must drop the ghost map entry IMMEDIATELY (not
                // on the next drift check) — the ghost name is reused and the
                // placeholder row becomes the real closet row on re-mount.
                try {
                  var gmap = _getGhostPacked();
                  if (gmap[missingName]) { delete gmap[missingName]; _setGhostPacked(gmap); }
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
                // Legacy fallback: same auto-pack as the prefill helper path,
                // plus the immediate ghost-map reconciliation (user review:
                // a ghost promoted to the closet must leave the ghost map on
                // the spot, not on the next drift check).
                try {
                  var pkState2 = _getPackedState();
                  pkState2[missingName] = true;
                  _writeChecklist(pkState2);
                } catch (_) {}
                try {
                  var gmap2 = _getGhostPacked();
                  if (gmap2[missingName]) { delete gmap2[missingName]; _setGhostPacked(gmap2); }
                } catch (_) {}
                try { mountGearPackWidget(slotEl, props); } catch (_) {}
                _refreshSideWidgets();
              });
            } catch (_) {}
            return;
          }
        }
        // Plain "Open Gear Closet" (qa-panel 🛎 button + strategy menu row):
        // open the gear closet as a FULL panel over the view (opts.fullscreen
        // expands the inspector sheet to full width — user request: "open the
        // gear closet in full panel mode over the active trip"). Missing-row
        // / ghost "+ Add to Closet" buttons keep the prefilled create dialog
        // above — they never reach this branch.
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('gear', {}, { fullscreen: true });
          } else if (window.globalShowPanel && typeof window.globalShowPanel === 'function') {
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
        // Swap button lives inside the item-details popover — close the
        // popover before the drawer opens (user request, same as Edit).
        _closeDetailPopovers(slotEl);
        if (swItem) _openSwapDrawer(slotEl, swItem, filtered, wxCtx);
        return;
      }

      // Edit the packed item in the canonical GearEditDialog (user request:
      // the popover ✏️ Edit previously only opened the gear panel). Mirrors
      // GearClosetPanel._openEditForm — same item payload, and the widget
      // re-mounts on save so the pack reflects the edit.
      var editBtn = e.target.closest('[data-gp-edit]');
      if (editBtn) {
        // Edit leaves the popover behind (the modal opens over it) — close
        // the item details explicitly, same as Swap (user request).
        _closeDetailPopovers(slotEl);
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
        // Full Details opens the item modal — close the popover too.
        _closeDetailPopovers(slotEl);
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
          // Swap inside the item-details popover — close it first (user).
          _closeDetailPopovers(slotEl);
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
        // ✕ close of a hover-open popover: drop hover ownership + timer.
        _gpPopByHover = false;
        clearTimeout(_gpPopHideTimer);
        return;
      }

      // Gear Picker row → select candidate (mockup parity)
      var pickRow = e.target.closest && e.target.closest('[data-gp-pick]');
      if (pickRow) {
        var pcName = pickRow.getAttribute('data-gp-pick-name');
        var pc = null;
        var curName2 = (_swapActiveItem && (_swapActiveItem._name || _swapActiveItem.name)) || '';
        try {
          var closetAll = _getAllClosetItems();
          for (var pci = 0; pci < closetAll.length; pci++) {
            if ((closetAll[pci].name || closetAll[pci].item || '') === pcName) { pc = closetAll[pci]; break; }
          }
        } catch (_) {}
        if (!pc && pcName) pc = { name: pcName, category: pickRow.getAttribute('data-gp-pick-cat') || '', weight: Number(pickRow.getAttribute('data-gp-pick-wt') || 0) };
        if (pc) {
          _gpPicked = pc;
          _gpUpdateSelected(slotEl, pc, curName2);
          _renderSwapPicker(slotEl, _findSwapOverlay(slotEl), _swapActiveItem, filtered, wxCtx);
        }
        return;
      }

      // Sort column (name/category/weight/delta)
      var sortBtn = e.target.closest && e.target.closest('[data-gp-sort]');
      if (sortBtn) {
        var fld = sortBtn.getAttribute('data-gp-sort');
        if (_gpSort === fld) _gpSortAsc = !_gpSortAsc; else { _gpSort = fld; _gpSortAsc = fld === 'delta'; }
        var ovS = _findSwapOverlay(slotEl);
        if (ovS) {
          var sBtns = ovS.querySelectorAll ? ovS.querySelectorAll('[data-gp-sort]') : [];
          for (var si2 = 0; si2 < sBtns.length; si2++) {
            var ind2 = sBtns[si2].querySelector ? sBtns[si2].querySelector('.gp-sort-ind') : null;
            if (ind2) ind2.textContent = (sBtns[si2].getAttribute('data-gp-sort') === _gpSort) ? (_gpSortAsc ? '\u2191' : '\u2193') : '\u21C5';
          }
          _renderSwapPicker(slotEl, ovS, _swapActiveItem, filtered, wxCtx);
        }
        return;
      }

      // Filter chips
      var chipSub = e.target.closest && e.target.closest('[data-gp-chip-sub]');
      if (chipSub) {
        _gpChipSub = !_gpChipSub; chipSub.className = 'gp-chip' + (_gpChipSub ? ' on' : '');
        var ovC1 = _findSwapOverlay(slotEl);
        if (ovC1) _renderSwapPicker(slotEl, ovC1, _swapActiveItem, filtered, wxCtx);
        return;
      }
      var chipCat = e.target.closest && e.target.closest('[data-gp-chip-cat]');
      if (chipCat) {
        _gpChipCat = !_gpChipCat; chipCat.className = 'gp-chip' + (_gpChipCat ? ' on' : '');
        var ovC2 = _findSwapOverlay(slotEl);
        if (ovC2) _renderSwapPicker(slotEl, ovC2, _swapActiveItem, filtered, wxCtx);
        return;
      }
      var chipPacked = e.target.closest && e.target.closest('[data-gp-chip-packed]');
      if (chipPacked) {
        _gpChipPacked = !_gpChipPacked; chipPacked.className = 'gp-chip' + (_gpChipPacked ? ' on' : '');
        var ovC3 = _findSwapOverlay(slotEl);
        if (ovC3) _renderSwapPicker(slotEl, ovC3, _swapActiveItem, filtered, wxCtx);
        return;
      }

      // Magic ✨ → auto-select the lightest visible item
      var magicBtn = e.target.closest && e.target.closest('[data-gp-magic]');
      if (magicBtn) {
        var listM = _gpVisibleList(_swapActiveItem, filtered, wxCtx);
        var lt = _gpLightest(listM);
        if (lt) {
          _gpPicked = lt;
          _gpUpdateSelected(slotEl, lt, (_swapActiveItem && (_swapActiveItem._name || _swapActiveItem.name)) || '');
          var ovM = _findSwapOverlay(slotEl);
          if (ovM) _renderSwapPicker(slotEl, ovM, _swapActiveItem, filtered, wxCtx);
        }
        return;
      }

      // Clear search
      var clearBtn = e.target.closest && e.target.closest('[data-gp-clear]');
      if (clearBtn) {
        _gpQuery = '';
        var sInp2 = slotEl.querySelector('[data-gp-search]');
        if (sInp2) { sInp2.value = ''; if (sInp2.focus) { try { sInp2.focus(); } catch (_) {} } }
        clearBtn.hidden = true;
        var ovCl = _findSwapOverlay(slotEl);
        if (ovCl) _renderSwapPicker(slotEl, ovCl, _swapActiveItem, filtered, wxCtx);
        return;
      }

      // Cancel
      var cancelBtn = e.target.closest && e.target.closest('[data-gp-cancel]');
      if (cancelBtn) {
        _closeSwapDrawer(slotEl);
        return;
      }

      // Replace item → reuse the proven swap persistence (same contract as
      // the old option buttons: name/category/weight/temp-warn attrs).
      var applyBtn = e.target.closest && e.target.closest('[data-gp-apply]');
      if (applyBtn) {
        if (!_gpPicked) return;
        var syBtn = {
          getAttribute: function (a) {
            if (a === 'data-gp-swap-name') return _gpPicked.name;
            if (a === 'data-gp-swap-cat') return _gpPicked.category || (_swapActiveItem ? _swapActiveItem.category : 'Essentials');
            if (a === 'data-gp-swap-wt') return String(Number(_gpPicked.weight) || 0);
            if (a === 'data-gp-temp-warn') return _gpTempWarn(_gpPicked) ? '1' : '0';
            return null;
          }
        };
        _applySwap(slotEl, props, syBtn, filtered);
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

      // Detail popover toggle (⋯ button) — shared open/close logic with the
      // .gp-info hover (_openRowDetailPop). A click on the SAME row's ⋯ when
      // a hover already opened it closes it (toggle parity); click-open
      // popovers are NOT hover-owned, so they stay until ✕ / outside click.
      var detBtn = e.target.closest('[data-gp-detail]');
      if (detBtn) {
        if (e.stopPropagation) e.stopPropagation();
        var detRow = detBtn.closest ? (detBtn.closest('.gp-item') || detBtn.closest('[data-gp-item]')) : null;
        _openRowDetailPop(slotEl, detRow, false);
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

      // Subcategory add (data-gp-add-sub on an EMPTY sub's chip) → jump to
      // the quick-add-from-closet search prefilled with the subcategory, so
      // the user picks an existing closet item (or packs a new not-in-closet
      // placeholder) for the empty slot (user request: the chip should go to
      // the quick add and prefill the subcategory instead of opening the
      // create-new-item dialog).
      var addSubBtn = e.target.closest('[data-gp-add-sub]');
      if (addSubBtn) {
        var addSubLabel = addSubBtn.getAttribute('data-gp-add-sub') || '';
        var addSubGrp = addSubBtn.closest ? addSubBtn.closest('.gp-group') : null;
        var addSubCat = addSubGrp ? (addSubGrp.getAttribute('data-gp-cat') || '') : '';
        if (addSubLabel) {
          // The pill carries the chip's category + sub: it filters results to
          // that category, sets where a "Pack as new (not in closet)" ghost
          // lands (kept through reloads + the Add-to-Closet prefill), and is
          // clearable — closet items picked from the results keep their OWN
          // category/subcategory (priority).
          _qaPill = {
            cat: _catKey(addSubCat) || 'Other',
            sub: addSubLabel
          };
          _renderQaPill();
          var qaInp2 = slotEl.querySelector('.gp-qa-input');
          if (qaInp2) {
            qaInp2.value = addSubLabel;
            if (qaInp2.focus) qaInp2.focus();
            if (qaInp2.scrollIntoView) { try { qaInp2.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {} }
            if (typeof renderQaResults === 'function') renderQaResults(qaInp2.value);
          }
        }
        return;
      }

      // Empty-sub chip row background (data-gp-qa-jump) → scroll to and focus
      // the quick-add-from-gear search, so tapping the row (which sits at the
      // bottom of a long category) brings the search bar into view. The chips
      // inside the row matched [data-gp-add-sub] ABOVE and already opened the
      // create dialog, so this only fires for row-background taps.
      var qaJump = e.target.closest ? e.target.closest('[data-gp-qa-jump]') : null;
      if (qaJump) {
        var qaJumpInp = slotEl.querySelector('.gp-qa-input');
        if (qaJumpInp) {
          try { if (qaJumpInp.scrollIntoView) qaJumpInp.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
          if (qaJumpInp.focus) qaJumpInp.focus();
        }
        return;
      }

      // Group header add-icon (✚) → focus the quick-add search prefilled with
      // the group's category, so the user can pick a closet item to add there.
      var addIcon = e.target.closest('[data-gp-focus-qa]');
      if (addIcon) {
        var addGrp = addIcon.closest ? addIcon.closest('.gp-group') : null;
        var addCat = addGrp ? (addGrp.getAttribute('data-gp-cat') || '') : '';
        // Category pill: filters the results to this category. The input is
        // left EMPTY — the pill IS the filter — so every closet item in the
        // category is listed, the user can type to narrow, or clear the pill
        // to search everything.
        _qaPill = { cat: _catKey(addCat) || 'Other', sub: null };
        _renderQaPill();
        var qaInp = slotEl.querySelector('.gp-qa-input');
        if (qaInp) {
          qaInp.value = '';
          if (qaInp.focus) qaInp.focus();
          if (qaInp.scrollIntoView) { try { qaInp.scrollIntoView({ block: 'nearest' }); } catch (_) {} }
          if (typeof renderQaResults === 'function') renderQaResults(qaInp.value);
        }
        return;
      }
    }
    card.addEventListener('click', handleCardClick);
    // Hover over the row info column (.gp-info) shows the SAME detail
    // popover as the ⋯ button (user request) — delegated mouseover, Gear
    // Optimizer cell-hover parity. Hover-open popovers auto-close via the
    // document mouseout (_gpDetailDocMouseout); the ⋯ click still toggles.
    card.addEventListener('mouseover', function (e) {
      var infoEl = e.target && e.target.closest ? e.target.closest('.gp-info') : null;
      if (!infoEl) return;
      var rowEl = infoEl.closest ? infoEl.closest('.gp-item') : null;
      // Pass clientX so the hover-open popover anchors near the pointer (not
      // at the row's right edge where the ⋯ button sits — user request).
      if (rowEl) _openRowDetailPop(slotEl, rowEl, true, e && e.clientX);
    });
    // Wire the document-level hover-close listener ONCE per load (the widget
    // re-mounts on every pack change; the listener is mount-agnostic).
    if (typeof document !== 'undefined' && document.addEventListener && !_gpDetailDocWired) {
      _gpDetailDocWired = true;
      document.addEventListener('mouseout', _gpDetailDocMouseout);
    }
    // The relocated progress wrap's buttons (Pack Summary / Clear packed)
    // live OUTSIDE the card, so route their clicks through the same
    // delegated handler on the host. Attach ONCE per host — the AT panel
    // persists across re-mounts while the card is recreated each mount.
    if (progressHost && !progressHost.__gpClickWired && progressHost.addEventListener) {
      progressHost.__gpClickWired = true;
      progressHost.addEventListener('click', handleCardClick);
    }

    // Wire quick-add input searching
    var qaInput = slotEl.querySelector('.gp-qa-input');
    var qaResults = slotEl.querySelector('.gp-qa-results');
    var qaClear = slotEl.querySelector('.gp-qa-clear');
    var allCloset = _getAllClosetItems();

    // Renders the context pill into the quick-add bar (chip → cat+sub,
    // group ✚ → cat only; hidden when there is no context). The pill is a
    // button — clicking it (delegated data-gp-qa-pill-clear) clears it.
    function _renderQaPill() {
      var pillEl = slotEl.querySelector ? slotEl.querySelector('.gp-qa-pill') : null;
      if (!pillEl) return;
      if (_qaPill) {
        var pLabel = _catLabel(_qaPill.cat) + (_qaPill.sub ? ' \u203A ' + _qaPill.sub : '');
        pillEl.innerHTML = _catIcon(_qaPill.cat) + ' ' + _esc(pLabel) + ' <span class="gp-qa-pill-x" aria-hidden="true">\u2715</span>';
        pillEl.title = 'Adding to ' + pLabel + ' — click to clear';
        pillEl.setAttribute('aria-label', 'Filtering to ' + pLabel + ' — click to clear');
        pillEl.hidden = false;
      } else {
        pillEl.hidden = true;
        pillEl.innerHTML = '';
      }
    }

    function renderQaResults(term) {
      if (!qaResults) return;
      var rawTerm = (term || '').trim();
      term = rawTerm.toLowerCase();
      // Empty term only hides the dropdown when there is NO context pill —
      // with a pill (group ✚ / sub-chip) an empty term means "show everything
      // in this category".
      if (!term && !_qaPill) {
        qaResults.hidden = true;
        if (qaClear) qaClear.hidden = true;
        return;
      }
      var matches = allCloset.filter(function (it) {
        // Context pill filter (user request): when the search opened from a
        // sub-chip or group ✚, only items of that category are offered — the
        // typed term narrows further, and closet items keep their OWN
        // category/subcategory when added (priority).
        if (_qaPill && _catOfItem(it) !== _qaPill.cat) return false;
        var nm = (it.name || it.item || '').toLowerCase();
        var cat = (it.category || '').toLowerCase();
        // Subcategory match (user request: the empty-sub chip prefills the
        // search with the sub label, so results must match items by their
        // subcategory — the derived caption ('Camp Layer') or the raw
        // display token).
        var sub = (_subCaption(it) || (it.subcategory ? String(it.subcategory) : '')).toLowerCase();
        return nm.indexOf(term) >= 0 || cat.indexOf(term) >= 0 || sub.indexOf(term) >= 0;
      });
      if (qaClear) qaClear.hidden = !rawTerm;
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
        // item that isn't in the closet can still be packed. Label is explicit
        // (user review): the button must SAY it packs a provisional ghost so
        // the user knowingly acknowledges the not-in-closet state.
        qaResults.innerHTML = '<div class="gp-qa-empty">No matching items in your gear closet' +
          (rawTerm ? ' \u2014 you can still pack \u201C' + _esc(rawTerm) + '\u201D as new below, or add it to the closet first.' : (_qaPill ? ' in ' + _esc(_catLabel(_qaPill.cat)) + ' \u2014 nothing to add from the closet yet.' : ' \u2014 try a different search.')) + '</div>' +
          (rawTerm ? '<button type="button" class="gp-qa-add-new" data-gp-qa-add-ghost="' + _esc(rawTerm) + '" title="Packs this item as a placeholder — it is not in your gear closet yet">Pack "' + _esc(rawTerm) + '" as new (not in closet)</button>' : '');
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

    // Gear Picker search — live filter while the swap drawer is open.
    var gpSearch = slotEl.querySelector ? slotEl.querySelector('[data-gp-search]') : null;
    if (gpSearch && gpSearch.addEventListener) {
      gpSearch.addEventListener('input', function () {
        var ov = _findSwapOverlay(slotEl);
        if (!ov || ov.hidden) return;
        _gpQuery = gpSearch.value || '';
        var clr = slotEl.querySelector ? slotEl.querySelector('[data-gp-clear]') : null;
        if (clr) clr.hidden = !_gpQuery;
        _renderSwapPicker(slotEl, ov, _swapActiveItem, filtered, wxCtx);
      });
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
        var ovK = _findSwapOverlay(slotEl);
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
    // If the swap dialog is open (teleported to <body>), the card wipe above
    // can't reach it — detach it explicitly so no orphaned modal survives.
    if (_gpSwapOv && _gpSwapOv.parentNode) {
      try { _gpSwapOv.parentNode.removeChild(_gpSwapOv); } catch (_) {}
    }
    _gpSwapOv = null;
    _gpSwapOvHome = null;
    if (_gpSummaryOv && _gpSummaryOv.parentNode) {
      try { _gpSummaryOv.parentNode.removeChild(_gpSummaryOv); } catch (_) {}
    }
    _gpSummaryOv = null;
    _gpSummaryOvHome = null;
    if (_gpDriftOv && _gpDriftOv.parentNode) {
      try { _gpDriftOv.parentNode.removeChild(_gpDriftOv); } catch (_) {}
    }
    _gpDriftOv = null;
    _gpDriftOvHome = null;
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
      '.gp-main-left { display:flex; align-items:center; gap:8px; min-width:0; } ' +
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
      '.gp-btn-summary { color:#93c5fd; border-color:rgba(96,165,250,0.25); background:rgba(96,165,250,0.07); } ' +
      '.gp-btn-summary:hover { background:rgba(96,165,250,0.14); border-color:rgba(96,165,250,0.45); color:#93c5fd; } ' +
      // Packed-items summary overlay — teleported to <body> while open (the
      // .at-card backdrop-filter is a containing block, so in-card absolute
      // can't escape): a true viewport modal above the app shell.
      '.gp-summary-overlay { position:absolute; inset:0; z-index:80; display:flex; align-items:flex-start; justify-content:center; overflow-y:auto; padding:16px; background:rgba(0,0,0,0.5); border-radius:inherit; } ' +
      '.gp-summary-overlay--modal { position:fixed; inset:0; z-index:9999; border-radius:0; padding:24px; background:rgba(0,0,0,0.55); backdrop-filter:blur(3px); } ' +
      '.gp-summary-overlay[hidden] { display:none; } ' +
      '.gp-summary-modal { width:min(460px,100%); margin:auto; background:#0f1629; border:1px solid rgba(255,255,255,0.14); border-radius:14px; padding:18px; box-shadow:0 20px 50px rgba(0,0,0,0.7); max-height:82%; overflow-y:auto; } ' +
      '.gp-sm-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:12px; } ' +
      '.gp-sm-header h3 { font-family:Outfit,sans-serif; font-size:14px; font-weight:850; text-transform:uppercase; letter-spacing:0.8px; margin:0; } ' +
      // Summary close — the CANONICAL close-button treatment (same as the
      // swap picker's .gp-close and the shared dialog's .dh-close: bordered
      // centered ✕ with red hover). margin:0/padding:0/width:30px neutralize
      // the legacy `button { margin-top:25px; width:100%; padding:20px }`
      // leak (Styles.html _forms.css) that was pushing it down.
      '.gp-sm-header .gp-sd-close { margin:0; padding:0; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:#9aa7bd; width:30px; height:30px; border-radius:8px; cursor:pointer; font-size:13px; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.15s; font-family:inherit; line-height:1; } ' +
      '.gp-sm-header .gp-sd-close:hover { background:rgba(231,76,60,0.2); border-color:rgba(231,76,60,0.4); color:#ff7675; } ' +
      '.gp-sm-metrics { display:grid; grid-template-columns:repeat(4,1fr); gap:6px; margin-bottom:14px; } ' +
      '.gp-sm-metric { background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:8px; padding:8px 6px; text-align:center; } ' +
      '.gp-sm-metric .lbl { display:block; font-size:8px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; color:var(--text-tertiary,#64748b); } ' +
      '.gp-sm-metric .val { display:block; font-size:12px; font-weight:800; color:var(--text-primary,#f8fafc); margin-top:2px; font-family:Outfit,sans-serif; } ' +
      '.gp-sm-cat { margin-bottom:12px; } ' +
      '.gp-sm-cat-head { display:flex; align-items:center; justify-content:space-between; font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-secondary,#94a3b8); margin-bottom:6px; } ' +
      '.gp-sm-row { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 10px; border-radius:8px; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); margin-bottom:6px; } ' +
      '.gp-sm-row .nm { display:flex; align-items:center; gap:6px; min-width:0; font-size:11.5px; font-weight:600; color:var(--text-primary,#f8fafc); } ' +
      '.gp-sm-row .nm .ell { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      '.gp-sm-row .right { display:flex; align-items:center; gap:8px; flex:0 0 auto; } ' +
      '.gp-sm-row .wt { font-size:11px; font-weight:700; font-family:Outfit,sans-serif; color:var(--text-secondary,#94a3b8); white-space:nowrap; } ' +
      '.gp-sm-role { font-size:8px; font-weight:800; text-transform:uppercase; letter-spacing:0.4px; padding:2px 5px; border-radius:4px; } ' +
      '.gp-sm-role.role-worn { background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.35); } ' +
      '.gp-sm-role.role-packed { background:rgba(96,165,250,0.12); color:#93c5fd; border:1px solid rgba(96,165,250,0.35); } ' +
      '.gp-sm-role.role-consumable { background:rgba(245,158,11,0.14); color:#fcd34d; border:1px solid rgba(245,158,11,0.4); } ' +
      '.gp-sm-empty { font-size:11px; color:var(--text-secondary,#94a3b8); padding:14px; text-align:center; } ' +
      // Review pack vs. closet overlay — same card-scoped pattern as the
      // summary overlay; the unified drift diff (weight changes / now-in-
      // closet ghosts / lighter alternatives) replaces 3 separate toasts.
      '.gp-btn-drift { color:#a5b4fc; border-color:rgba(129,140,248,0.25); background:rgba(129,140,248,0.07); } ' +
      '.gp-btn-drift:hover { background:rgba(129,140,248,0.16); border-color:rgba(129,140,248,0.45); color:#c7d2fe; } ' +
      // Pack-vs-closet review overlay — teleported to <body> while open (the
      // .at-card backdrop-filter is a containing block): true viewport modal.
      '.gp-drift-overlay { position:absolute; inset:0; z-index:80; display:flex; align-items:flex-start; justify-content:center; overflow-y:auto; padding:16px; background:rgba(0,0,0,0.5); border-radius:inherit; } ' +
      '.gp-drift-overlay--modal { position:fixed; inset:0; z-index:9999; border-radius:0; padding:24px; background:rgba(0,0,0,0.55); backdrop-filter:blur(3px); } ' +
      '.gp-drift-overlay[hidden] { display:none; } ' +
      '.gp-drift-modal { width:min(460px,100%); margin:auto; background:#0f1629; border:1px solid rgba(255,255,255,0.14); border-radius:14px; padding:18px; box-shadow:0 20px 50px rgba(0,0,0,0.7); max-height:82%; overflow-y:auto; } ' +
      '.gp-drift-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:12px; } ' +
      '.gp-drift-head h3 { font-family:Outfit,sans-serif; font-size:14px; font-weight:850; text-transform:uppercase; letter-spacing:0.8px; margin:0; } ' +
      '.gp-drift-head .gp-sd-close { margin:0; padding:0; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:#9aa7bd; width:30px; height:30px; border-radius:8px; cursor:pointer; font-size:13px; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.15s; font-family:inherit; line-height:1; } ' +
      '.gp-drift-head .gp-sd-close:hover { background:rgba(231,76,60,0.2); border-color:rgba(231,76,60,0.4); color:#ff7675; } ' +
      '.gp-drift-sec { margin-bottom:14px; } ' +
      '.gp-drift-sec-h { font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-secondary,#94a3b8); margin-bottom:6px; } ' +
      '.gp-drift-row { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 10px; border-radius:8px; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); margin-bottom:6px; } ' +
      '.gp-drift-row .nm { min-width:0; font-size:11.5px; font-weight:600; color:var(--text-primary,#f8fafc); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      '.gp-drift-row .dl { font-size:11px; font-weight:700; font-family:Outfit,sans-serif; color:var(--text-secondary,#94a3b8); white-space:nowrap; flex:0 0 auto; } ' +
      '.gp-drift-row .tag { font-size:8px; font-weight:800; text-transform:uppercase; letter-spacing:0.4px; padding:2px 5px; border-radius:4px; background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.35); white-space:nowrap; flex:0 0 auto; } ' +
      '.gp-drift-empty { font-size:11px; color:var(--text-secondary,#94a3b8); padding:14px; text-align:center; } ' +
      '.gp-btn-balance { color:var(--accent,#06b6d4); border-color:rgba(6,182,212,0.2); background:rgba(6,182,212,0.06); } ' +
      '.gp-btn-balance:hover { background:rgba(6,182,212,0.14); border-color:rgba(6,182,212,0.4); color:var(--accent,#06b6d4); } ' +
      '.gp-strategy-wrap { position:relative; } ' +
      '.gp-strategy-trigger { font-size:14px; letter-spacing:1px; padding:2px 10px; line-height:1.6; } ' +
      '.gp-strategy-menu { position:absolute; right:0; top:calc(100% + 6px); min-width:230px; max-width:calc(100vw - 16px); z-index:120; background:#131d2f; border:1px solid rgba(255,255,255,0.14); border-radius:12px; padding:6px; box-shadow:0 16px 40px rgba(0,0,0,0.6); } ' +
      '.gp-strategy-menu[hidden] { display:none; } ' +
      '.strategy-item { display:flex; align-items:center; gap:9px; width:100%; padding:8px 9px; border-radius:8px; cursor:pointer; background:none; border:none; text-align:left; font-family:inherit; color:inherit; transition:background 0.15s; margin:0; } ' +
      '.strategy-item:hover { background:rgba(255,255,255,0.06); } ' +
      '.strategy-item.active { background:rgba(16,185,129,0.08); } ' +
      '.strategy-item .s-ico { font-size:14px; flex-shrink:0; } ' +
      '.strategy-item .s-txt { flex:1; min-width:0; } ' +
      '.strategy-item .s-txt strong { display:block; font-size:11px; font-weight:800; color:var(--text-primary,#f8fafc); } ' +
      '.strategy-item .s-desc { font-size:9.5px; color:var(--text-tertiary,#64748b); line-height:1.4; } ' +
      '.strategy-item .s-check { font-size:12px; font-weight:900; color:var(--success,#34d399); opacity:0; flex-shrink:0; } ' +
      '.strategy-item.active .s-check { opacity:1; } ' +
      '.gp-weight { cursor:pointer; border-bottom:1px dashed rgba(255,255,255,0.15); transition:all 0.15s; padding-bottom:1px; } ' +
      '.gp-weight:hover { border-bottom-color:var(--accent,#06b6d4); color:var(--text-primary,#f8fafc); } ' +
      '.gp-item-missing { animation:ghostPulse 2.5s ease-in-out infinite; } ' +
      '@keyframes ghostPulse { 0%, 100% { border-color:rgba(168,85,247,0.35); box-shadow:0 0 8px rgba(168,85,247,0.08); } 50% { border-color:rgba(168,85,247,0.55); box-shadow:0 0 16px rgba(168,85,247,0.2); } } ' +
      // The bar is a flex row: the canonical input grows (flex:1), then the
      // clear pill + the two panel-shortcut icons sit on the right. The
      // width:100% on the canonical class is neutralized with flex:1/min-width
      // so the icons never wrap under the input.
      '.gp-quick-add-bar { position:relative; margin-bottom:14px; display:flex; align-items:center; gap:6px; } ' +
      // The search component wraps icon + input + embedded clear ✕; it is the
      // flex item (flex:1), so the input fills it and the pill/panel icons
      // stay right. position:relative anchors the icon + clear to the input.
      '.gp-qa-wrap { position:relative; flex:1; min-width:0; display:flex; align-items:center; } ' +
      '.gp-qa-wrap .search-input-canonical { margin:0; flex:1; min-width:0; width:100%; } ' +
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
      // Clear pill: no longer absolutely over the input — it's a flex item
      // between the input and the panel icons (right edge). Keeps its hidden
      // toggle (only while typing) and the small pill surface.
      // Embedded in the search component: absolutely positioned over the
      // input's reserved right padding (canonical input pads right 40px), so
      // it hides under the input while typing and travels with the wrap.
      // No display rule here — the hidden attribute keeps working.
      '.gp-qa-clear { position:absolute; right:8px; top:50%; transform:translateY(-50%); width:auto; margin:0; background:rgba(255,255,255,0.06); border:none; color:var(--text-tertiary,#64748b); cursor:pointer; font-size:10px; font-weight:800; padding:4px 6px; border-radius:6px; font-family:inherit; line-height:1; } ' +
      '.gp-qa-clear:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.12); } ' +
      // Context pill (sub-chip / group ✚): compact filter chip with the
      // category icon + label (+ sub) and a ✕. Clicking it clears the filter
      // (data-gp-qa-pill-clear). Same legacy-leak neutralizers as the other
      // gp buttons (margin:0; width:auto vs the unscoped `button` rules).
      // The pill is a flex sibling of the canonical input — align-self:stretch
      // makes it exactly the input's height (the input is the tallest item in
      // the bar) instead of a hard-coded pixel that drifts with font/padding.
      // box-sizing:border-box keeps the 1px border inside that height.
      '.gp-qa-pill { width:auto; margin:0; flex:0 0 auto; align-self:stretch; box-sizing:border-box; display:inline-flex; align-items:center; gap:5px; font-size:9.5px; font-weight:800; letter-spacing:0.3px; color:#7dd3fc; background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.35); padding:4px 8px; border-radius:99px; cursor:pointer; font-family:inherit; line-height:1; white-space:nowrap; transition:all 0.15s; } ' +
      '.gp-qa-pill[hidden] { display:none !important; } /* display:inline-flex above would override the hidden attribute */ ' +
      '.gp-qa-pill:hover { background:rgba(6,182,212,0.22); border-color:rgba(6,182,212,0.6); color:#fff; } ' +
      '.gp-qa-pill-x { opacity:0.65; font-size:9px; margin-left:2px; } ' +
      '.gp-qa-pill:hover .gp-qa-pill-x { opacity:1; } ' +
      // Panel-shortcut icons (🧰 Gear Closet / ⚙️ Gear Optimizer): compact
      // square buttons matching the canonical search-input chrome, with the
      // same legacy-leak neutralizers as the other gp buttons (width:auto +
      // margin:0 vs the unscoped `button { width:100%; margin-top:25px }`).
      '.gp-qa-panel { width:auto; margin:0; flex:0 0 auto; display:flex; align-items:center; justify-content:center; width:34px; height:34px; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08); color:var(--text-tertiary,#64748b); cursor:pointer; font-size:14px; line-height:1; transition:all 0.12s; font-family:inherit; } ' +
      '.gp-qa-panel:hover { color:var(--text-primary,#f8fafc); border-color:rgba(6,182,212,0.4); background:rgba(6,182,212,0.12); } ' +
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
      '.gp-wx-manual-cta { margin-top:5px; padding-bottom:6px; display:flex; flex-wrap:wrap; gap:6px; align-items:center; font-size:11px; color:var(--text-secondary,#94a3b8); } ' +
      // width:auto + margin:0 + flex:0 0 auto + white-space:nowrap neutralize
      // the legacy unscoped `button { width:100%; margin-top:25px }` from
      // _forms.css — otherwise the two mode buttons stretch full-width and get
      // pushed down below the text instead of sitting beside it (same reset as
      // .gp-action-btn / .gp-qa-btn).
      '.gp-wx-mode-btn { font-size:10.5px; font-weight:800; padding:2px 9px; border-radius:99px; border:1px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.06); color:var(--text-primary,#f8fafc); cursor:pointer; font-family:inherit; width:auto; margin:0; flex:0 0 auto; white-space:nowrap; } ' +
      '.gp-wx-mode-btn:hover { background:rgba(255,255,255,0.12); border-color:rgba(6,182,212,0.45); } ' +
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
      // Demo/API-key badge lives in the widget's top-right header using the
      // canonical .plugin-demo-badge styles (static <style> block in
      // GlobalCore.html — one source of truth with every other widget). The
      // gp-wx-demo-link class is still used by the no-weather amber banner.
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
      // Forecast pills render directly (the collapsible 'Forecast Window'
      // header was removed — user request).
      '.gp-fc-strip { display:flex; gap:6px; margin-bottom:14px; } ' +
      '.gp-fc-pill { flex:1; display:flex; flex-direction:column; align-items:center; gap:2px; padding:6px 4px; background:rgba(0,0,0,0.22); border:1px solid rgba(255,255,255,0.05); border-radius:var(--radius-sm,8px); } ' +
      '.gp-fc-pill:hover { border-color:rgba(6,182,212,0.25); background:rgba(0,0,0,0.3); } ' +
      '.gp-fc-ico { font-size:16px; line-height:1.15; filter:drop-shadow(0 1px 2px rgba(0,0,0,0.35)); } ' +
      // Trigger pills (user request): the LABEL is the main message (Cold /
      // Hot / Windy / Rainy / Overnight…), the VALUE is the sublabel (the
      // temperature, wind speed, nights…). Swapped the emphasis: label is now
      // the bold primary, value the quiet secondary.
      '.gp-fc-l { font-size:9.5px; font-weight:850; text-transform:uppercase; letter-spacing:0.5px; color:var(--text-primary,#f8fafc); } ' +
      '.gp-fc-v { font-family:ui-monospace,monospace; font-weight:700; font-size:9.5px; color:var(--text-tertiary,#94a3b8); } ' +
      // Graded pills get their tint + value color inline (from the
      // canonical GearKit band or the local severity tier); the inline
      // styles intentionally beat the hover rule so graded pills keep
      // their weather color while neutral pills keep the hover feedback.
      // Progress bar row + a SECOND row for the action buttons (Pack
      // Summary / Pack vs. Closet / Clear packed) — user request: the
      // buttons get their own line below the bar instead of crowding it.
      '.gp-progress-wrap { display:flex; align-items:center; gap:12px; margin-bottom:8px; } ' +
      '.gp-progress-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:14px; } ' +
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
      // Canonical subcategory sections (user request: every subcategory is
      // visible even when empty, so manual-mode users can add gear to any
      // slot). Subs WITH rows render as sections (header = tiny uppercase
      // label + count + compact ✚ that opens the create dialog prefilled).
      // EMPTY subs collapse into ONE horizontal chip row — each chip is the
      // "+ Add gear" affordance itself (user: "everything pushed downwards…
      // with duplicates" — no stacked header+row per empty sub, no duplicate
      // buttons). width/margin resets on the chips neutralize the legacy
      // unscoped button leaks that would otherwise stretch/push them.
      '.gp-sub-sec { padding:4px 8px 2px; } ' +
      '.gp-sub-sec + .gp-sub-sec { border-top:1px dashed rgba(255,255,255,0.05); margin-top:4px; } ' +
      '.gp-sub-empty-row { display:flex; flex-wrap:wrap; align-items:center; gap:5px; padding:5px 10px 7px; } ' +
      '.gp-sub-chip { font-size:9px; font-weight:700; letter-spacing:0.3px; padding:3px 9px; border-radius:99px; border:1px dashed rgba(16,185,129,0.28); background:rgba(16,185,129,0.05); color:var(--success,#10b981); cursor:pointer; font-family:inherit; width:auto; margin:0; white-space:nowrap; } ' +
      '.gp-sub-chip:hover { background:rgba(16,185,129,0.14); border-style:solid; border-color:rgba(16,185,129,0.45); } ' +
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
      // Counts-as pill tints (user request): Carry = cyan (the weight
      // breakdown's base-weight hue), Consumed = amber (consumables hue),
      // Worn stays slate — the pill reads with the same palette as the
      // Weight Breakdown card it feeds.
      '.gp-worn-toggle--carry { background:rgba(6,182,212,0.12); border-color:rgba(6,182,212,0.3); color:#67e8f9; } ' +
      '.gp-worn-toggle--carry:hover { background:rgba(6,182,212,0.2); border-color:rgba(6,182,212,0.5); color:#7dd3fc; } ' +
      '.gp-worn-toggle--cons { background:rgba(245,158,11,0.12); border-color:rgba(245,158,11,0.32); color:#fbbf24; } ' +
      '.gp-worn-toggle--cons:hover { background:rgba(245,158,11,0.2); border-color:rgba(245,158,11,0.5); color:#fcd34d; } ' +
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
      // Position + open trigger for the pack's row popover. The dialog BODY
      // (dh-* / gp-badge / dla rules) is shared with the Gear Optimizer via
      // window.GearItemDetail.css() — appended at the end of this string — so
      // both surfaces render the identical dialog (user request).
      '.gp-detail-pop, .detail-hover { display:none; position:absolute; right:4px; top:calc(100% - 6px); width:260px; max-width:min(260px,calc(100vw - 24px)); background:#131d2f !important; border:1px solid rgba(255,255,255,0.22); border-radius:var(--radius,12px); padding:12px; box-shadow:0 20px 48px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.08); z-index:1000; opacity:1 !important; } ' +
      '.gp-item.popover-open .gp-detail-pop, .gp-item.popover-open .detail-hover { display:block !important; } ' +
      '.gp-qa-actions-multi { display:flex; gap:4px; align-items:center; } ' +
      '.gp-qa-btn-swap { background:rgba(245,158,11,0.14); border-color:rgba(245,158,11,0.35); color:var(--warning,#fbbf24); } ' +
      '.gp-qa-btn-swap:hover { background:rgba(245,158,11,0.28); color:#fff; } ' +
      '.gp-qa-btn-second { background:rgba(16,185,129,0.14); border-color:rgba(16,185,129,0.35); color:#34d399; } ' +
      '.gp-qa-btn-second:hover { background:rgba(16,185,129,0.28); color:#fff; } ' +
      '.gp-add-icon { width:24px; height:24px; display:inline-flex; align-items:center; justify-content:center; border-radius:5px; font-size:15px; color:var(--text-tertiary,#64748b); cursor:pointer; transition:all 0.15s; } ' +
      '.gp-add-icon:hover { color:var(--accent,#06b6d4); background:rgba(6,182,212,0.08); } ' +
      '.gp-swap-overlay { position:absolute; inset:0; z-index:80; display:flex; align-items:flex-start; justify-content:center; overflow-y:auto; padding:16px; background:rgba(0,0,0,0.5); border-radius:inherit; } ' +
      // Teleported to <body> while open (the .at-card backdrop-filter is a
      // containing block, so in-card fixed/absolute can't escape): a true
      // viewport modal above the app shell (app modals use z-index:9999).
      '.gp-swap-overlay--modal { position:fixed; inset:0; z-index:9999; border-radius:0; padding:24px; background:rgba(0,0,0,0.55); backdrop-filter:blur(3px); } ' +
      '.gp-swap-overlay[hidden] { display:none; } ' +
      // margin:auto keeps the drawer centered when it fits AND scrollable to
      // the top when the card is taller than the viewport (flex centering
      // alone would push the drawer off-screen mid-card).
      '.gp-swap-drawer { width:min(400px, 100%); margin:auto; background:#0f1629; border:1px solid rgba(255,255,255,0.14); border-radius:14px; padding:18px; box-shadow:0 20px 50px rgba(0,0,0,0.7); } ' +
      // ── Gear Picker (V3 mockup parity): swap dialog styles. Scoped under
      // .gp-swap-overlay .gp-picker so the table/chip/row classes never clash
      // with the pack's own .gp-* primitives. ───────────────────────────
      '.gp-swap-drawer { width:min(680px, 100%); max-height:92%; } ' +
      '.gp-swap-overlay .gp-picker { display:flex; flex-direction:column; background:linear-gradient(160deg,#181c2e,#111420); border:1px solid rgba(255,255,255,0.12); border-radius:20px; box-shadow:0 24px 60px rgba(0,0,0,0.8), 0 0 30px rgba(6,182,212,0.15); overflow:hidden; } ' +
      '.gp-swap-overlay .gp-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:14px 18px 12px; background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(155,89,182,0.07)); border-bottom:1px solid rgba(255,255,255,0.08); flex-shrink:0; } ' +
      '.gp-swap-overlay .gp-head-left { display:flex; align-items:center; gap:12px; min-width:0; } ' +
      '.gp-swap-overlay .gp-head-ico { width:40px; height:40px; flex-shrink:0; border-radius:11px; background:rgba(6,182,212,0.16); border:1px solid rgba(6,182,212,0.32); display:flex; align-items:center; justify-content:center; font-size:18px; } ' +
      '.gp-swap-overlay .gp-title { font-family:Outfit,sans-serif; font-weight:850; font-size:14px; letter-spacing:0.5px; text-transform:uppercase; color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-title-sub { display:flex; align-items:center; gap:6px; margin-top:3px; flex-wrap:wrap; } ' +
      '.gp-swap-overlay .gp-pill { background:linear-gradient(135deg,#06b6d4,#7c6ff0); color:#fff; font-size:8.5px; font-weight:900; letter-spacing:1px; padding:2px 8px; border-radius:100px; text-transform:uppercase; } ' +
      '.gp-swap-overlay .gp-pill.ghost { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); color:var(--text-secondary,#94a3b8); } ' +
      // The legacy unscoped `button { margin-top:25px; width:100%; padding:20px; font-size:20px }`
      // rule (Styles.html _forms.css) leaks into EVERY picker button — the
      // close ✕ and magic ✨ would otherwise be pushed down inside their rows
      // and stretched full-width. Neutralize it scoped to the picker, the
      // same way .gp-action-btn / .gp-qa-btn do (AGENTS.md §5.2 / §4.5).
      '.gp-swap-overlay button { margin-top:0; width:auto; padding:0; font-size:inherit; line-height:normal; } ' +
      '.gp-swap-overlay .gp-close { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:#9aa7bd; width:30px; height:30px; border-radius:8px; cursor:pointer; font-size:13px; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.15s; font-family:inherit; } ' +
      '.gp-swap-overlay .gp-close:hover { background:rgba(231,76,60,0.2); border-color:rgba(231,76,60,0.4); color:#ff7675; } ' +
      '.gp-swap-overlay .gp-body { padding:14px 18px 16px; display:flex; flex-direction:column; gap:12px; overflow-y:auto; } ' +
      '.gp-swap-overlay .gp-compare { display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:stretch; gap:10px; } ' +
      '.gp-swap-overlay .gp-cc { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:9px 12px; display:flex; align-items:center; gap:10px; min-width:0; overflow:hidden; } ' +
      '.gp-swap-overlay .gp-cc.picked { border-color:rgba(16,185,129,0.55); box-shadow:0 0 0 1px rgba(16,185,129,0.25), 0 0 16px rgba(16,185,129,0.12); } ' +
      '.gp-swap-overlay .gp-cc-ico { width:34px; height:34px; flex-shrink:0; border-radius:8px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); display:flex; align-items:center; justify-content:center; font-size:15px; } ' +
      '.gp-swap-overlay .gp-cc-txt { min-width:0; flex:1; overflow:hidden; } ' +
      '.gp-swap-overlay .gp-cc-lbl { font-size:8.5px; font-weight:800; letter-spacing:0.7px; text-transform:uppercase; color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-cc-val { font-size:12px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:2px; color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-cc-val.ph { color:var(--text-tertiary,#64748b); font-weight:500; font-style:italic; } ' +
      '.gp-swap-overlay .gp-cc-meta { font-size:9px; color:var(--text-tertiary,#64748b); margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } ' +
      '.gp-swap-overlay .gp-delta { align-self:center; justify-self:center; text-align:center; font-family:ui-monospace,monospace; font-size:10px; font-weight:700; padding:5px 10px; border-radius:8px; white-space:nowrap; line-height:1.2; flex-shrink:0; } ' +
      '.gp-swap-overlay .gp-delta .d-sub { display:block; font-size:7.5px; font-weight:800; letter-spacing:0.6px; text-transform:uppercase; color:var(--text-tertiary,#64748b); margin-bottom:2px; } ' +
      '.gp-swap-overlay .gp-delta.saved { color:var(--success,#10b981); background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.35); } ' +
      '.gp-swap-overlay .gp-delta.heavier { color:var(--warning,#f59e0b); background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); } ' +
      '.gp-swap-overlay .gp-delta.neutral { color:var(--text-tertiary,#64748b); background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.1); } ' +
      '.gp-swap-overlay .gp-search { display:flex; gap:8px; align-items:center; } ' +
      '.gp-swap-overlay .gp-search-wrap { flex:1; position:relative; } ' +
      '.gp-swap-overlay .gp-search-ico { position:absolute; left:11px; top:50%; transform:translateY(-50%); font-size:13px; pointer-events:none; opacity:0.75; } ' +
      '.gp-swap-overlay .gp-search-input { width:100%; height:38px; box-sizing:border-box; padding:0 84px 0 33px; margin:0; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.12); border-radius:10px; color:var(--text-primary,#f8fafc); font-family:inherit; font-size:12px; outline:none; transition:border-color 0.15s ease, box-shadow 0.15s ease; } ' +
      '.gp-swap-overlay .gp-search-input::placeholder { color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-search-input:focus { border-color:#06b6d4; box-shadow:0 0 0 3px rgba(6,182,212,0.18); } ' +
      '.gp-swap-overlay .gp-clear { position:absolute; right:9px; top:50%; transform:translateY(-50%); background:rgba(255,255,255,0.07); border:none; color:var(--text-tertiary,#64748b); cursor:pointer; font-size:10px; font-weight:800; padding:3px 8px; border-radius:6px; font-family:inherit; } ' +
      '.gp-swap-overlay .gp-clear:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.14); } ' +
      '.gp-swap-overlay .gp-magic { width:38px; height:38px; flex-shrink:0; border-radius:10px; font-size:14px; cursor:pointer; border:1px solid rgba(245,158,11,0.35); background:rgba(245,158,11,0.12); color:var(--warning,#f59e0b); display:flex; align-items:center; justify-content:center; transition:all 0.15s; } ' +
      '.gp-swap-overlay .gp-magic:hover { background:rgba(245,158,11,0.22); transform:translateY(-1px); } ' +
      // Chips stay in ONE horizontal row (user request — see AGENTS.md
      // responsive rules): nowrap + equal flex distribution, with a touch
      // scroll on very narrow cards instead of stacking.
      '.gp-swap-overlay .gp-chips { display:flex; flex-wrap:nowrap; gap:6px; overflow-x:auto; scrollbar-width:thin; padding-bottom:2px; } ' +
      '.gp-swap-overlay .gp-chips .gp-chip { flex:1 1 auto; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-chip { font-size:10px; font-weight:700; padding:4px 10px; border-radius:100px; cursor:pointer; border:1px solid rgba(255,255,255,0.1); background:rgba(255,255,255,0.04); color:var(--text-secondary,#94a3b8); font-family:inherit; transition:all 0.13s; } ' +
      '.gp-swap-overlay .gp-chip:hover { border-color:rgba(255,255,255,0.22); color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-chip.on { background:rgba(6,182,212,0.14); border-color:rgba(6,182,212,0.45); color:#06b6d4; } ' +
      '.gp-swap-overlay .gp-list { max-height:240px; overflow-y:auto; border:1px solid rgba(255,255,255,0.07); border-radius:12px; background:rgba(8,12,20,0.35); } ' +
      '.gp-swap-overlay .gp-table { width:100%; border-collapse:collapse; } ' +
      '.gp-swap-overlay .gp-table thead th { position:sticky; top:0; z-index:2; background:#141a2c; text-align:left; font-size:8.5px; font-weight:800; letter-spacing:0.7px; text-transform:uppercase; color:var(--text-tertiary,#64748b); padding:8px 11px; border-bottom:1px solid rgba(255,255,255,0.08); } ' +
      '.gp-swap-overlay .gp-table thead th .gp-sort { background:none; border:none; color:inherit; font:inherit; letter-spacing:inherit; cursor:pointer; padding:0; text-transform:inherit; font-weight:inherit; } ' +
      '.gp-swap-overlay .gp-table thead th .gp-sort:hover { color:var(--text-secondary,#94a3b8); } ' +
      '.gp-swap-overlay .gp-sort-ind { opacity:0.55; font-size:8px; } ' +
      '.gp-swap-overlay .gp-row { cursor:pointer; transition:background 0.12s ease; } ' +
      '.gp-swap-overlay .gp-row:hover { background:rgba(6,182,212,0.06); } ' +
      '.gp-swap-overlay .gp-row.picked { background:rgba(16,185,129,0.10); box-shadow:inset 3px 0 0 var(--success,#10b981); } ' +
      '.gp-swap-overlay .gp-row.dim { opacity:0.45; } ' +
      '.gp-swap-overlay .gp-row td { padding:7px 11px; border-bottom:1px solid rgba(255,255,255,0.045); vertical-align:middle; } ' +
      '.gp-swap-overlay .gp-row:last-child td { border-bottom:none; } ' +
      '.gp-swap-overlay .gp-cell-item { display:flex; align-items:center; gap:9px; min-width:0; } ' +
      '.gp-swap-overlay .gp-cell-item .thumb { width:28px; height:28px; flex-shrink:0; border-radius:7px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); display:flex; align-items:center; justify-content:center; font-size:13px; } ' +
      '.gp-swap-overlay .gp-cell-item .nm { min-width:0; } ' +
      '.gp-swap-overlay .gp-cell-item .brand { font-size:8.5px; color:var(--text-tertiary,#64748b); font-weight:600; display:block; } ' +
      '.gp-swap-overlay .gp-cell-item .name { font-size:11.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:flex; align-items:center; gap:5px; color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-micro { font-size:7px; font-weight:800; letter-spacing:0.3px; padding:1px 5px; border-radius:4px; flex-shrink:0; } ' +
      '.gp-swap-overlay .gp-micro.packed { background:rgba(6,182,212,0.14); color:#06b6d4; border:1px solid rgba(6,182,212,0.3); } ' +
      '.gp-swap-overlay .gp-micro.best { background:rgba(16,185,129,0.12); color:var(--success,#10b981); border:1px solid rgba(16,185,129,0.35); } ' +
      '.gp-swap-overlay .gp-cell-cat { font-size:10px; color:var(--text-secondary,#94a3b8); text-transform:capitalize; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-temp { text-align:center; } ' +
      '.gp-swap-overlay .gp-temp { font-size:8.5px; font-weight:800; padding:2px 6px; border-radius:4px; white-space:nowrap; display:inline-block; } ' +
      '.gp-swap-overlay .gp-temp-warn { font-size:7.5px; font-weight:800; color:#fca5a5; background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.3); padding:1px 4px; border-radius:4px; margin-left:4px; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-wt { text-align:right; font-family:ui-monospace,monospace; font-size:10px; font-weight:700; color:var(--text-secondary,#94a3b8); white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-wt .feather { margin-right:3px; font-size:10px; } ' +
      '.gp-swap-overlay .gp-cell-delta { text-align:right; font-family:ui-monospace,monospace; font-size:9.5px; font-weight:700; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-delta.saved { color:var(--success,#10b981); } ' +
      '.gp-swap-overlay .gp-cell-delta.heavier { color:var(--warning,#f59e0b); } ' +
      '.gp-swap-overlay .gp-cell-delta.neutral { color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-cell-delta .d-arrow { font-size:8px; } ' +
      '.gp-swap-overlay .gp-list .gp-empty { padding:22px 14px; text-align:center; font-size:11px; color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-foot { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-shrink:0; } ' +
      // The footer's button row (Cancel + Replace) sits in a plain <div> —
      // make it flex so the two buttons lay out HORIZONTALLY (mockup parity;
      // the block default stacked them).
      '.gp-swap-overlay .gp-foot > div:last-child { display:flex; align-items:center; gap:8px; } ' +
      '.gp-swap-overlay .gp-foot-hint { font-size:9.5px; color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-btn { padding:8px 16px; border-radius:9px; font-family:inherit; font-size:10.5px; font-weight:800; letter-spacing:0.4px; cursor:pointer; border:1px solid transparent; transition:all 0.15s ease; text-transform:uppercase; } ' +
      '.gp-swap-overlay .gp-btn.cancel { background:rgba(255,255,255,0.06); border-color:rgba(255,255,255,0.1); color:var(--text-secondary,#94a3b8); } ' +
      '.gp-swap-overlay .gp-btn.cancel:hover { background:rgba(255,255,255,0.11); color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-btn.primary { background:linear-gradient(135deg,#10b981,#059669); border-color:rgba(16,185,129,0.5); color:#fff; box-shadow:0 0 16px rgba(16,185,129,0.25); } ' +
      '.gp-swap-overlay .gp-btn.primary:hover { transform:translateY(-1px); box-shadow:0 0 22px rgba(16,185,129,0.4); } ' +
      '.gp-swap-overlay .gp-btn.primary:disabled { opacity:0.45; cursor:not-allowed; transform:none; box-shadow:none; } ' +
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
      '.gp-undo-btn:hover { background:rgba(6,182,212,0.3); color:#fff; } ' +
      // Shared gear-item detail popover styles (GearItemDetail.mjs) — the
      // same dialog the Gear Optimizer renders on cell hover.
      (window.GearItemDetail && typeof window.GearItemDetail.css === 'function' ? window.GearItemDetail.css() : '');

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

