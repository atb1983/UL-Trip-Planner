/**
 * GearWidget.mjs — active trip Gear Progress overview card.
 * ===================================================================
 *
 * Shows packing progress ring, total weight, category bars, and
 * a "Mark remaining as packed" button. Reads gear data from
 * window.appDataStore and trip draft from localStorage.
 *
 * Mount contract:
 *   window.mountGearWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountGearWidget(slotEl) → clears slot
 *
 * Conventions:
   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext
 */

  'use strict';

  var TEMPLATE =
    window.BaseWidget.container(
      window.BaseWidget.header('🎒', 'Gear Progress', null, {
        titleId: 'gear-title',
        metaHtml: '<span class="w-meta warning" id="ov-gear-badge" data-bind="ov-gear-badge">--</span>',
        i18nKey: 'widget.title.gearProgress'
      }) +
      '<div class="ov-gear-top">' +
        '<div class="ov-gear-ring" id="ov-gear-ring">' +
          '<span class="gv"><b><span id="ov-gear-packed" data-bind="ov-gear-packed">--</span>/<span id="ov-gear-total" data-bind="ov-gear-total">--</span></b><span class="gu">packed</span></span>' +
        '</div>' +
        '<div class="ov-gear-info">' +
          '<div class="ov-gear-weight" style="font-family:\'Sora\';font-weight:850;font-size:18px;color:var(--text-primary);"><span id="ov-gear-weight" data-bind="ov-gear-weight">--</span><span class="u" style="font-size:11px;color:var(--text-tertiary);"> kg</span></div>' +
          '<div class="ov-progress" style="margin-top:8px;"><div class="fill warning" id="ov-gear-fill" style="width:0%;"></div></div>' +
          '<div class="ov-progress-cap" id="ov-gear-cap" data-bind="ov-gear-cap">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="ov-catbars" id="ov-catbars">' +
        '<div class="ov-catbar"><span class="cat-name">⛺ Shelter</span><div class="cat-track"><div class="cat-fill full" id="ov-cat-shelter-fill" style="width:0%;"></div></div><span class="cat-count" id="ov-cat-shelter-count" data-bind="ov-cat-shelter-count">--</span></div>' +
        '<div class="ov-catbar"><span class="cat-name">🛌 Sleep</span><div class="cat-track"><div class="cat-fill" id="ov-cat-sleep-fill" style="width:0%;"></div></div><span class="cat-count" id="ov-cat-sleep-count" data-bind="ov-cat-sleep-count">--</span></div>' +
        '<div class="ov-catbar"><span class="cat-name">🍳 Kitchen</span><div class="cat-track"><div class="cat-fill" id="ov-cat-kitchen-fill" style="width:0%;"></div></div><span class="cat-count" id="ov-cat-kitchen-count" data-bind="ov-cat-kitchen-count">--</span></div>' +
        '<div class="ov-catbar"><span class="cat-name">🧥 Clothing</span><div class="cat-track"><div class="cat-fill" id="ov-cat-clothing-fill" style="width:0%;"></div></div><span class="cat-count" id="ov-cat-clothing-count" data-bind="ov-cat-clothing-count">--</span></div>' +
      '</div>' +
      '<button type="button" id="ov-finish-packing" class="ov-finish-btn" data-bind="ov-finish-packing">✓ Mark remaining as packed</button>' +
      '<button type="button" class="ov-open-link" id="ov-gear-expand">' + ((window.globalT && window.globalT('widget.gear.openList', 'Open gear list')) || 'Open gear list') + ' <span class="arw" aria-hidden="true">→</span></button>',
      'gear-widget',
      { labelledBy: 'gear-title' }
    );

  function setBind(slotEl, key, value) {
    if (value == null) return;
    var el = slotEl.querySelector('[data-bind="' + key + '"]');
    if (el) el.textContent = value;
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  // Canonical trip-draft key. TripDesignerView pins the key at
  // window.__tdDesignerDraftKey (js/views/trip-designer/mount.mjs) and
  // ActiveTripView adopts + mirrors it as window.AT_DRAFT_KEY, so both are
  // honoured before the literal fallback — a keyed/versioned draft key can
  // never leave this widget reading a stale literal (same resolution as
  // TripDialerWidget). Never hardcode the key on a new read.
  function readTripDraft() {
    try {
      var dsKey = (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : (window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft');
      var raw = window.localStorage && window.localStorage.getItem(dsKey);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  /** Re-read gear data + trip draft and re-apply every count/weight/category
   *  bind WITHOUT touching innerHTML — keeps DOM listeners and the mini/
   *  expanded state intact. Shared by mount() and the Phase 3 keyed-store
   *  subscription callback (reactive badge system). */
  function _renderGearData(slotEl, draft) {
    draft = draft || {};

    // Read gear data from appDataStore
    var gearTotal = 14;
    var gearPacked = 0;
    var gearWeight = 0;
    var categories = [
      { id: 'shelter', label: 'Shelter', packed: 0, total: 0 },
      { id: 'sleep', label: 'Sleep', packed: 0, total: 0 },
      { id: 'kitchen', label: 'Kitchen', packed: 0, total: 0 },
      { id: 'clothing', label: 'Clothing', packed: 0, total: 0 }
    ];

    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getGearList === 'function') {
        var gearList = window.appDataStore.getGearList();
        if (Array.isArray(gearList) && gearList.length > 0) {
          gearTotal = gearList.length;
          for (var g = 0; g < gearList.length; g++) {
            var item = gearList[g];
            if (item.packed) gearPacked++;
            if (typeof item.weight === 'number') gearWeight += item.weight;
            var cat = (item.category || '').toLowerCase();
            for (var c = 0; c < categories.length; c++) {
              if (categories[c].id === cat || cat.indexOf(categories[c].id) !== -1) {
                categories[c].total++;
                if (item.packed) categories[c].packed++;
              }
            }
          }
        }
      }
    } catch (_) {}

    var leftCount = gearTotal - gearPacked;
    var pct = gearTotal > 0 ? Math.round((gearPacked / gearTotal) * 100) : 0;

    // Ring + badge
    setBind(slotEl, 'ov-gear-packed', gearPacked);
    setBind(slotEl, 'ov-gear-total', gearTotal);
    setBind(slotEl, 'ov-gear-badge', leftCount > 0 ? leftCount + ' left' : 'Done');
    var ring = slotEl.querySelector('#ov-gear-ring');
    if (ring && ring.style) {
      ring.style.setProperty('--gp', pct);
      ring.style.setProperty('--gc', pct >= 100 ? '#10b981' : '#f59e0b');
    }

    // Weight
    setBind(slotEl, 'ov-gear-weight', gearWeight > 0 ? gearWeight.toFixed(1) : '--');

    // Progress bar
    var fillEl = slotEl.querySelector('#ov-gear-fill');
    if (fillEl && fillEl.style) fillEl.style.width = pct + '%';

    // Cap text
    setBind(slotEl, 'ov-gear-cap', leftCount > 0 ? leftCount + ' items remaining' : 'All gear packed');

    // Category bars
    for (var c2 = 0; c2 < categories.length; c2++) {
      var cat = categories[c2];
      var catPct = cat.total > 0 ? Math.round((cat.packed / cat.total) * 100) : 0;
      setBind(slotEl, 'ov-cat-' + cat.id + '-count', cat.packed + '/' + cat.total);
      var catFill = slotEl.querySelector('#ov-cat-' + cat.id + '-fill');
      if (catFill && catFill.style) catFill.style.width = catPct + '%';
      if (catFill && catFill.classList && catPct >= 100) catFill.classList.add('full');
    }

    // Finish button visibility + label (UX audit Rec 4): only shown while
    // items remain, labeled with the live count so the action is explicit.
    var finishBtn = slotEl.querySelector('#ov-finish-packing');
    if (finishBtn && finishBtn.style) {
      finishBtn.style.display = leftCount > 0 ? '' : 'none';
    }
    if (finishBtn) {
      finishBtn.textContent = '\u2713 Confirm Gear Packed (' + gearPacked + '/' + gearTotal + ')';
    }
  }

  function mountGearWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};
    locale = locale || 'en'; // ensure locale is set

    _renderGearData(slotEl, draft);

    // ── Wire: Finish packing button ─────────────────────────────────
    // (re-queried here: the var lives inside _renderGearData for the
    //  reactive path; the wiring needs its own DOM reference.)
    var finishBtn = slotEl.querySelector('#ov-finish-packing');
    if (finishBtn && typeof finishBtn.getAttribute === 'function' && finishBtn.getAttribute('data-wired-gear-finish') === null) {
      finishBtn.setAttribute('data-wired-gear-finish', '');
      finishBtn.addEventListener('click', function () {
        // UX audit Rec 4: the canonical seam is globalFinishPacking
        // (sets packedComplete, persists, updates the workspace stepper +
        // CTA). The old globalMarkAllPacked call targeted a helper that
        // never existed — the button was a silent no-op.
        if (typeof window.globalFinishPacking === 'function') {
          try { window.globalFinishPacking(); } catch (_) {}
        } else {
          try {
            if (window.globalShowToast) {
              window.globalShowToast(((window.globalT&&window.globalT('widget.gear.toast.packed','✓ Gear packed'))||'✓ Gear packed'), ((window.globalT&&window.globalT('widget.gear.toast.allPackedReady','All recommended gear is packed. You’re ready to start!'))||'All recommended gear is packed. You’re ready to start!'));
            }
          } catch (_) {}
        }
      });
    }

    // ── Wire: Open gear list button ─────────────────────────────────
    var expandBtn = slotEl.querySelector('#ov-gear-expand');
    if (expandBtn && typeof expandBtn.getAttribute === 'function' && expandBtn.getAttribute('data-wired-gear-detail') === null) {
      expandBtn.setAttribute('data-wired-gear-detail', '');
      expandBtn.addEventListener('click', function () {
        try {
          if (typeof window.globalShowPanel === 'function') window.globalShowPanel('gear');
        } catch (_) {}
      });
    }

    // ── Phase 3 (reactive badge system): reactive gear counts ─────
    // When gear data changes (closet add/import/delete, optimizer), the
    // store announces 'gear' and we re-apply every count bind without a
    // re-render (keeps listeners + mini state). Subscribed once per slot;
    // unmount detaches.
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.subscribe === 'function' && !slotEl._storeUnsub) {
      try {
        slotEl._storeUnsub = window.appDataStore.subscribe('gear', function () {
          var d = readTripDraft() || {};
          _renderGearData(slotEl, d);
        });
      } catch (_) { /* best-effort */ }
    }
  }

  function unmountGearWidget(slotEl) {
    if (slotEl) {
      if (slotEl._storeUnsub && typeof slotEl._storeUnsub === 'function') {
        try { slotEl._storeUnsub(); } catch (_) { /* best-effort */ }
        slotEl._storeUnsub = null;
      }
      slotEl.innerHTML = '';
    }
  }

  if (typeof window !== 'undefined') {
    window.mountGearWidget = mountGearWidget;
    window.unmountGearWidget = unmountGearWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Gear', {
        mount: mountGearWidget,
        unmount: unmountGearWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearWidget, unmountGearWidget };
