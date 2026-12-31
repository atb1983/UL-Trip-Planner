(function () {
  'use strict';

  // GearKit — canonical gear recommendation vocabulary (src/services/GearKit.mjs,
  // bridged as window.GearKit by the shell module block before this include
  // runs; the test harness injects it the same way). Every piece of shared
  // vocabulary below (bands, matcher, SUGGEST, weights, escapes) delegates to
  // it — no parallel copies. `GK` is read once at module definition time; if
  // the service is absent the surface degrades instead of throwing (the same
  // contract as the window.GearTaxonomy bridge).
  var GK = (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null;

  // ── Shared gear-item detail popover styles ────────────────────────────
  // The cell-hover dialog is the SAME dialog the Gear Pack shows on row hover
  // (src/components/GearItemDetail.mjs — user request: "make this shareable").
  // Inject the shared css once (id 'gid-styles'); the pack reuses it when
  // present instead of duplicating. Injected at module init like the pack's
  // own style element; absent (test sandbox without the include) → the
  // popover falls back to its compact markup.
  (function _injectGidStyles() {
    try {
      if (typeof document === 'undefined') return;
      if (document.getElementById('gid-styles')) return;
      if (typeof window === 'undefined' || !window.GearItemDetail || typeof window.GearItemDetail.css !== 'function') return;
      var st = document.createElement('style');
      st.id = 'gid-styles';
      st.textContent = window.GearItemDetail.css();
      (document.head || document.documentElement).appendChild(st);
    } catch (_) { /* best-effort */ }
  })();
  // Shared gear swap drawer styles (GearSwapDialog.mjs) — the SAME drawer
  // the Gear Pack shows on row swap (user request: "we want class=gp-swap-
  // overlay gp-swap-overlay--modal instead"). Single source of truth: the
  // optimizer injects the shared css() once, the pack appends it to its own
  // style element. Same gid-styles pattern.
  (function _injectSwapStyles() {
    try {
      if (typeof document === 'undefined') return;
      if (document.getElementById('gop-swap-styles')) return;
      if (typeof window === 'undefined' || !window.GearSwapDialog || typeof window.GearSwapDialog.css !== 'function') return;
      var st2 = document.createElement('style');
      st2.id = 'gop-swap-styles';
      st2.textContent = window.GearSwapDialog.css();
      (document.head || document.documentElement).appendChild(st2);
    } catch (_) { /* best-effort */ }
  })();

  // ═══ Gear Optimizer v2 — Gear Matrix ═══════════════════════════════════
  // 1:1 port of proposal/gear-optimizer-v2-mockup.html into the real panel.
  // The optimizer is a matrix derived LIVE from the Gear Closet — the single
  // source of truth. Every (category × temperature × activity) combination
  // always renders; cells show the closet items whose bestForTemp /
  // bestForActivity match (wildcard 'any' spreads across the matching axis).
  // Assigning gear to a cell EDITS the closet item's best-for fields
  // (editGearItemServer); swap exchanges two items' best-for; remove deletes
  // the item (deleteGearItemServer). The matrix re-derives instantly.

  // ═══ Module state ═══════════════════════════════════════════════════════
  var _activeCat = 'Clothing';     // canonical category key (Taxonomy order)
  var _compactAll = false;         // Compact Spans only: show every category
  var _activeAct = 'hiking';       // 'all' | activity key (hiking is the default landing activity)
  var _viewMode = 'table';         // 'table' | 'compact' (table is the default landing view)
  var _mode = 'recommended';       // 'manual' | 'recommended' | 'ultralight'
  var _searchQ = '';
  var _expandedCells = {};         // matrix cell keys the user expanded past +N
  var _matrixCtx = [];             // { layer, tempKey, actKey, cellKey } per add-button
  var _uidCounter = 0;
  var _idByName = {};              // item name → stable synthetic id
  var _ACTS = [];                  // activity axis (recomputed per build)
  var _mountedSlot = null;
  var _docWired = false;
  var _chipPopItem = null;         // { id } (closet item) | { sug } (suggestion)
  // (the hover-dismiss `_popHideTimer` is gone: the popover is click-opened
  // and closes on an outside click / Escape, so nothing defers it any more)

  // ── v3 Simulator & Guides State ──
  // ON by default (user request 2026-11): the optimizer opens against a live
  // scenario instead of an abstract ladder, so the matrix grades the trip the
  // user is actually packing for. The DRAWER BODY still starts collapsed (see
  // `_simCollapsed`) — the simulator is on, its cockpit is parked.
  var _simEnabled = true;
  // The drawer's PREVIOUS visibility, so the entry fade can be tied to a real
  // hidden -> shown transition instead of replaying on every panel rebuild.
  // `null` = not yet rendered, so the first paint of an enabled drawer still
  // fades in (that appearance is real); a rebuild while it stays open does not.
  var _simWasOn = null;
  var _simTemp = 5;
  // The simulator's weather KEY. `clear`/`rain`/`wind`/`snow` are the classic
  // TOKENS — a bare token is advisory BY CONTRACT, because GearKit has no
  // number to compare against a threshold. `downpour`/`gale`/`storm` are the
  // SEVERITY picks (user decision: the simulator must be able to say how bad
  // the weather is, not only which kind it is), and they hand the CATALOG the
  // same structured forecast a real one supplies — 65% rain, 45 km/h wind.
  // The KIND of weather is still a token (`_simWeatherToken`) for every label
  // and bucket, but the MAGNITUDE travels with the requirement too: the engine
  // gates a few roles on severity (the pack liner under critical
  // precipitation), and handing the ladder a bare token silently retired them.
  // That is how a 0 °C storm asked for no rain protection beyond the cold kit:
  // at freezing bands the temperature ladder ALREADY requires the shell, the
  // gloves and the headwear, so the rain token added no role and the readiness
  // review had nothing weather-shaped to name (user report). Severity still
  // never changes the weather KIND — only the roles the engine marks
  // severity-gated.
  var _simWeather = 'clear';       // 'clear' | 'rain' | 'downpour' | 'wind' | 'gale' | 'snow' | 'storm'
  var _simWeatherKeys = ['clear', 'rain', 'downpour', 'wind', 'gale', 'snow', 'storm'];
  var _simWeatherSeverity = {
    downpour: { rainPercent: 65 },
    gale: { windKmh: 45 },
    storm: { rainPercent: 65, windKmh: 45 }
  };
  // ── The sun condition, as its OWN axis ────────────────────────────────
  // UV is not a KIND of weather: a clear sky can be UV 2 in December or UV 10
  // in July, which is why the engine takes it as its own reading (the 7th
  // argument of `requiredLayersForMode`, and `sunProtectionFires` behind it)
  // rather than folding it into a weather token. `null` is the fail-closed
  // default and the honest one: a trip that states no index states no
  // eye-protection requirement, because heat alone must not move the ladder.
  //
  // The simulator never states one: its Sun pill is hidden (user request) and
  // the persisted `td_gop_uvi` is retired, so this stays null for every
  // scenario. The plumbing is kept because the engine reads it in three places
  // and a future control would need exactly this seam.
  var _simUvi = null;              // always null while the Sun pill is hidden
  // WHAT THE CATALOG SEES: the structured input GearKit's `weatherSeverity`
  // compares against the 40% / 30 km/h thresholds — the same shape the Gear
  // Pack passes from a real forecast. A classic token stays a bare string, so
  // "Active Rain" remains advisory exactly as it always was.
  function _simWeatherInput() {
    return _simWeatherSeverity[_simWeather] || _simWeather;
  }
  // WHAT THE LADDER SEES: the engine's own normalizer, so the severity picks
  // speak the shared token vocabulary and the panel invents no fourth weather
  // word. A storm's precedence (rain over wind) is the engine's, not ours.
  function _simWeatherToken() {
    var input = _simWeatherInput();
    if (GK && typeof GK.normWeather === 'function') return GK.normWeather(input);
    if (typeof input === 'string') return input;
    return input.rainPercent != null ? 'rain' : 'wind';
  }
  // The sun condition the CATALOG sees: the same structured input above with
  // the simulated UV index ON it. GearKit's `sunOnly` gate reads `weather.uvi`
  // off the STRUCTURED forecast, so a token-only caller states no reading and
  // its sunglasses row is never offered — which is what left the optimizer
  // with no eye protection at any setting.
  function _simWeatherCatalogInput() {
    var input = _simWeatherInput();
    if (_simUvi == null) return input;
    var out = (input != null && typeof input === 'object') ? Object.assign({}, input) : {};
    out.uvi = _simUvi;
    return out;
  }
  // ONE label per weather key, for the pill and every summary badge.
  function _simWeatherLabel() {
    var labels = {
      clear: _t('panel.gearOptimizer.wxClear', 'Clear Sky'),
      rain: _t('panel.gearOptimizer.wxRain', 'Rain / Deluge'),
      downpour: _t('panel.gearOptimizer.wxDownpour', 'Heavy Rain / Downpour'),
      wind: _t('panel.gearOptimizer.wxWind', 'High Wind'),
      gale: _t('panel.gearOptimizer.wxGale', 'Gale / Strong Wind'),
      snow: _t('panel.gearOptimizer.wxSnow', 'Freezing Snow'),
      storm: _t('panel.gearOptimizer.wxStorm', 'Storm (rain + gale)')
    };
    return labels[_simWeather] || 'Clear Sky';
  }
  var _simTripStyle = 'overnight'; // 'overnight' | 'day' | 'multi'
  // Is a COMPANION on this trip? A fact about the trip, not a matrix filter:
  // the Companion column keeps its place (the gear is in the closet and still
  // has a temperature band), but a trip nobody is coming on does not PACK it —
  // `_catInShape(catKey, true)` refuses the category, and the pack rows, the
  // weight totals and the gap scan all read that ONE predicate.
  // Default ON, so an existing user's scenario does not change until they say
  // so; persisted as `td_gop_companion`.
  var _companionComing = true;
  var _modeNoteDismissed = false;   // ✕ on the mode note — dismissed forever
  // The cockpit body is parked, not the simulator: `_simEnabled` stays true so
  // the drawer (and its scenario) survives a collapse/expand round trip. The
  // body starts COLLAPSED (user request 2026-11): the panel opens on the whole
  // matrix, and the scenario controls are one caret away.
  //
  // PARKED MEANS PARKED: `_simActive()` (below) is what grades the matrix, and
  // a collapsed cockpit does not — otherwise opening the panel would silently
  // narrow eight bands to the stored 5 °C one while the control that explains
  // why is folded away. Expanding applies the scenario; collapsing parks it
  // again without losing any of it.
  var _simCollapsed = true;
  // The right-side simulator drawer can auto-hide to a narrow rail when the
  // pointer/focus leaves it (user request: collapse/expand + auto-hide).
  // Explicit toggle, persisted beside the other simulator settings.
  var _simAutoHide = false;
  // ONE Matrix Guides toggle (user: "remove required slot badges option, show
  // the gaps and the required-slot badges all in 1"): Show Gaps controls the
  // gold required-cell wash, the coverage badges, the compact missing labels
  // AND the ✓/⚠️ required-slot cell indicators — the old separate
  // "Required Slot Badges" option (td_gop_req) is retired. OFF by default
  // (user request 2026-11): the matrix opens clean and the gap indicators are
  // asked for, rather than every empty required slot shouting on first paint.
  var _showGaps = false;
  // SUGGEST GEAR I DON'T OWN — ON by default (user request 2026-12-01: a
  // config option "show recommendations even if the item is not in my closet").
  // ON is what makes the matrix a PLANNING surface: a gap cell names the
  // catalogue row that answers it, badged NOT IN CLOSET. OFF is the "only my
  // gear" lens — every catalogue suggestion list comes back empty, so a cell
  // states what the closet lacks instead of what to buy. Coverage follows, on
  // purpose: a purchase is not an answer to "what can I pack", and a cell that
  // counted a suggestion it refuses to draw is the "no gear assigned beside
  // covered 7/7" contradiction this panel already fixed once.
  // RETIRED as a control, always ON: see `_sugsFor`. Kept out of storage so a
  // reader who once turned the old option off is not still silenced by it.
  // REUSE IS REQUIREMENT-SCOPED, and it is not a preference any more. A
  // reusable item answers a question the trip actually asks — a REQUIRED
  // layer that would otherwise be uncovered — so the off-band fill never
  // decorates an optional column (user rule: "reusable items can be only
  // used if the user has a required gap cell"; a 30 °C clear day walk leaves
  // the optional gloves / static / shell columns empty). The scope lives in
  // `_resolveCell`, so the matrix, the compact card, the coverage count, the
  // column badges and the pack projection all read the same verdict. The
  // retired `td_gop_reuse` switch is neither read nor written.
  var _anatomyTemp = 'range5_8';
  var _anatomyAct = 'hiking';
  // `weightless` is the fourth quick filter: the rows whose weight is 0 or
  // empty, which every total has to skip (user request 2026-11-25: "do the
  // same here", on the closet's own No weight lens). It has no limit to edit —
  // "nothing recorded" is the whole rule.
  var _activeFilters = { lightweight: false, heavy: false, cold: false, weightless: false };
  // ONE count for the badge, the pill's hidden state and the "is the view
  // narrowed" checks below, so a fifth filter cannot update three of them.
  function _activeFilterCount() {
    return Number(!!_activeFilters.lightweight) + Number(!!_activeFilters.heavy)
      + Number(!!_activeFilters.cold) + Number(!!_activeFilters.weightless);
  }
  // The limits those three filters compare against. They are USER-EDITABLE
  // (the number in each menu row) and shared with the Gear Closet through one
  // key, so "heavy" means the same weight on both surfaces. Clamped on read;
  // an unreadable value falls back to the defaults and is never written back.
  var _filterThresholds = { lightMax: 100, heavyMin: 200, coldMax: 8 };
  function _clampThr(key, n) {
    var fallback = key === 'coldMax' ? 8 : (key === 'lightMax' ? 100 : 200);
    var v = Number(n);
    if (!isFinite(v)) return fallback;
    if (key === 'coldMax') return Math.min(20, Math.max(-30, Math.round(v)));
    return Math.min(5000, Math.max(0, Math.round(v)));
  }
  // `_simShowAllTemps` and its `td_gop_all_temps` key are RETIRED. The banner's
  // "Show all bands" / "Filter to <temp>" CTAs were removed (they could not be
  // clicked in the normal sheet, since the whole matrix lives inside
  // `.sheet-full-only`), which left the flag with no writer but one: visiting
  // Manual mode set it to true and persisted it, and with no control left to
  // change it back, every later Recommended/Ultralight session rendered all 8
  // bands with the Active Trip Simulator on — "Showing all 8 temperature bands · Live
  // Forecast: 18°C" while the forecast pointed at exactly one of them (user
  // report). An Active Trip Simulator that filters by a temperature range now displays
  // THAT band, always. Any stored `all_temps` value is ignored, never
  // reinterpreted — the same treatment the retired `td_gop_reuse` /
  // `td_gop_pack` keys get.

  // ── Full Matrix row sort (table view) ──
  // Temperature bands: 'asc' = coldest first, 'desc' = warmest first (default
  // for new users). Activities within each band: 'order' = canonical default,
  // 'asc' = A–Z, 'desc' = Z–A. Only the Full Matrix (table) view consumes
  // these; compact/kit views keep their own canonical order.
  var _sortTempDir = 'desc';  // 'asc' | 'desc'
  var _sortActDir = 'order';  // 'order' | 'asc' | 'desc'

  // ═══ Persistence keys ═══════════════════════════════════════════════════
  var STORAGE_PREFIX = 'td_gop_';

  function _clearManualViewFilters() {
    _activeAct = 'all';
    _compactAll = false;
    _activeFilters = { lightweight: false, heavy: false, cold: false, weightless: false };
    _searchQ = '';
  }

  function _loadState() {
    try {
      var ls = window.localStorage;
      if (!ls) return;
      var v = ls.getItem(STORAGE_PREFIX + 'view');
      if (v === 'compact') _viewMode = 'compact';
      else if (v === 'table' || v === 'grid') _viewMode = 'table'; // grid retired → table
      var c = ls.getItem(STORAGE_PREFIX + 'cat');
      if (c && TAXONOMY.CATEGORIES[c]) {
        _activeCat = c;
      } else {
        var t = ls.getItem(STORAGE_PREFIX + 'tab'); // legacy key
        if (t === 'sleep') _activeCat = 'Sleep';
        else if (t === 'clothing') _activeCat = 'Clothing';
      }
      // THE STORE OWNS THE FILTER, MEMORY DOES NOT. A mount that finds no
      // stored activity starts at Hiking instead of inheriting whatever the
      // last mount left in module state: one surface's filter used to follow
      // the reader into the next mount (and into every later one in a test run),
      // which reads as a category that quietly hides rows.
      var a = ls.getItem(STORAGE_PREFIX + 'act');
      _activeAct = a || 'hiking';
      var m = ls.getItem(STORAGE_PREFIX + 'mode');
      if (m === 'manual' || m === 'recommended' || m === 'ultralight') _mode = m;
      // The simulator defaults ON (collapsed) — see the state declarations.
      // A stored '1' means the user was USING the scenario, so that mount opens
      // the cockpit expanded; a stored collapse state then wins, because it is
      // the more specific answer to "was it parked".
      var sim = ls.getItem(STORAGE_PREFIX + 'sim');
      if (sim === '0' || sim === 'false') _simEnabled = false;
      else if (sim === '1' || sim === 'true') _simCollapsed = false;
      var sd = (typeof window !== 'undefined' && window.SideDrawer) ? window.SideDrawer : null;
      if (sd && typeof sd.readState === 'function') {
        var sdState = sd.readState({
          storage: ls,
          collapsedKey: STORAGE_PREFIX + 'simcollapsed',
          autoHideKey: STORAGE_PREFIX + 'simautohide',
          defaultCollapsed: _simCollapsed,
          defaultAutoHide: _simAutoHide
        });
        _simCollapsed = sdState.collapsed;
        _simAutoHide = sdState.autoHide;
      } else {
        var sc = ls.getItem(STORAGE_PREFIX + 'simcollapsed');
        if (sc === '0' || sc === 'false') _simCollapsed = false;
        else if (sc === '1' || sc === 'true') _simCollapsed = true;
        var sah = ls.getItem(STORAGE_PREFIX + 'simautohide');
        if (sah === '1' || sah === 'true') _simAutoHide = true;
      }
      var st = ls.getItem(STORAGE_PREFIX + 'temp');
      if (st && !isNaN(Number(st))) _simTemp = Number(st);
      var sw = ls.getItem(STORAGE_PREFIX + 'weather');
      // Only a known key is restored: the vocabulary grew (severity picks),
      // and an unknown persisted value would fall through every label map and
      // normalize to clear — a weather the user never chose.
      if (sw && _simWeatherKeys.indexOf(sw) !== -1) _simWeather = sw;
      // `td_gop_uvi` is RETIRED with the Sun pill: with no control to state a
      // reading, restoring one would apply an eye-protection requirement the
      // user cannot see or clear. Any stored value is ignored, never
      // reinterpreted.
      var ss = ls.getItem(STORAGE_PREFIX + 'style');
      if (ss) _simTripStyle = ss;
      // Only the two answers the pill can state are restored; anything else
      // (an older value, a hand-edited string) leaves the default, which is
      // the same fail-open answer the simulator gives when nothing is stored.
      var comp = ls.getItem(STORAGE_PREFIX + 'companion');
      if (comp === '0' || comp === 'false') _companionComing = false;
      else if (comp === '1' || comp === 'true') _companionComing = true;
      // A PARKED SIMULATOR IS AN OVERNIGHT TRIP WITH THE COMPANION COMING.
      // `_resetSimScenario` states that when the drawer closes; this normalizes
      // a state filed before that rule existed (a stored "solo" sitting beside
      // `td_gop_sim=0`), so a reload cannot reopen the parked panel on a
      // scenario the closed simulator is no longer displaying.
      if (!_simEnabled) _companionComing = true;
      // `td_gop_pack` (the simulator's selected backpack) is RETIRED and no
      // longer read: the reference pack is now DERIVED from the closet and the
      // current load, so there is no user choice left to persist. Any value
      // left in an existing browser's storage is ignored, never reinterpreted.
      var flt = ls.getItem(STORAGE_PREFIX + 'filters');
      if (flt) {
        // ONE PREFERENCE MUST NOT COST THE OTHERS: the outer try wraps the whole
        // hydration, so an unparseable `td_gop_filters` (hand-edited, truncated
        // write) used to abort the reads below it — Show Gaps, the mode note and
        // both sort directions silently fell back to their defaults.
        try {
          var parsed = JSON.parse(flt);
          if (parsed && typeof parsed === 'object') {
            // `gaps` moved to ⋯ as Show Gaps; `wildcards` was retired from the
            // toolbar. Ignore either legacy value so an old persisted filter
            // cannot keep hiding items after its control is gone.
            _activeFilters = {
              lightweight: !!parsed.lightweight,
              heavy: !!parsed.heavy,
              cold: !!parsed.cold,
              weightless: !!parsed.weightless
            };
          }
        } catch (_) { /* a corrupt filter falls back to the defaults */ }
      }
      // Quick-filter limits — ONE key shared with the Gear Closet.
      var thrRaw = ls.getItem('td_gear_filter_thresholds');
      if (thrRaw) {
        try {
          var tp = JSON.parse(thrRaw);
          if (tp && typeof tp === 'object') {
            if ('lightMax' in tp) _filterThresholds.lightMax = _clampThr('lightMax', tp.lightMax);
            if ('heavyMin' in tp) _filterThresholds.heavyMin = _clampThr('heavyMin', tp.heavyMin);
            if ('coldMax' in tp) _filterThresholds.coldMax = _clampThr('coldMax', tp.coldMax);
          }
        } catch (_) { }
      }
      // Show Gaps defaults OFF, so only an explicit ON is restored.
      var gp = ls.getItem(STORAGE_PREFIX + 'gaps');
      if (gp === '1' || gp === 'true') _showGaps = true;
      // `td_gop_suggest_unowned` is RETIRED: catalogue advice is part of the
      // answer, so there is no preference left to restore. A stored value is
      // ignored, never reinterpreted (see `_sugsFor`).
      // `td_gop_reuse` is RETIRED: reuse is now unconditionally offered, so
      // there is no preference left to restore. A stored value is ignored,
      // never reinterpreted.
      var nd = ls.getItem(STORAGE_PREFIX + 'noted');
      if (nd === '1' || nd === 'true') _modeNoteDismissed = true;
      // Distinct name from the temperature read above, which re-declared `st`
      // in this same scope (harmless to `var`, confusing to a reader).
      var stSort = ls.getItem(STORAGE_PREFIX + 'sorttemp');
      if (stSort === 'asc' || stSort === 'desc') _sortTempDir = stSort;
      var sa = ls.getItem(STORAGE_PREFIX + 'sortact');
      if (sa === 'order' || sa === 'asc' || sa === 'desc') _sortActDir = sa;
    } catch (_) { }
    // Manual mode is the closet as-is. Do not inherit activity, quick-filter or
    // search narrowing from a prior Recommended/Ultralight session. The
    // forecast BAND is deliberately not cleared: it is the temperature pill's
    // value, and Manual narrows the table to it like every other mode
    // (`_visibleTempKeys`).
    if (_mode === 'manual') _clearManualViewFilters();
  }

  function _saveState() {
    try {
      var ls = window.localStorage;
      if (!ls) return;
      ls.setItem(STORAGE_PREFIX + 'view', _viewMode);
      ls.setItem(STORAGE_PREFIX + 'cat', _activeCat);
      ls.setItem(STORAGE_PREFIX + 'act', _activeAct);
      ls.setItem(STORAGE_PREFIX + 'mode', _mode);
      ls.setItem(STORAGE_PREFIX + 'sim', _simEnabled ? '1' : '0');
      var sd = (typeof window !== 'undefined' && window.SideDrawer) ? window.SideDrawer : null;
      if (sd && typeof sd.writeState === 'function') {
        sd.writeState({
          storage: ls,
          collapsedKey: STORAGE_PREFIX + 'simcollapsed',
          autoHideKey: STORAGE_PREFIX + 'simautohide'
        }, { collapsed: _simCollapsed, autoHide: _simAutoHide });
      } else {
        ls.setItem(STORAGE_PREFIX + 'simcollapsed', _simCollapsed ? '1' : '0');
        ls.setItem(STORAGE_PREFIX + 'simautohide', _simAutoHide ? '1' : '0');
      }
      ls.setItem(STORAGE_PREFIX + 'temp', String(_simTemp));
      ls.setItem(STORAGE_PREFIX + 'weather', _simWeather);
      ls.setItem(STORAGE_PREFIX + 'style', _simTripStyle);
      ls.setItem(STORAGE_PREFIX + 'companion', _companionComing ? '1' : '0');
      ls.setItem(STORAGE_PREFIX + 'gaps', _showGaps ? '1' : '0');
      ls.setItem(STORAGE_PREFIX + 'noted', _modeNoteDismissed ? '1' : '0');
      ls.setItem(STORAGE_PREFIX + 'filters', JSON.stringify(_activeFilters));
      ls.setItem(STORAGE_PREFIX + 'sorttemp', _sortTempDir);
      ls.setItem(STORAGE_PREFIX + 'sortact', _sortActDir);
    } catch (_) { }
  }

  // ═══ Escaping ════════════════════════════════════════════════════════════
  function _esc(s) {
    // Shared escape (GearKit), with the same safe degradation as _escAttr so
    // an early-boot/test environment cannot emit raw item-controlled markup.
    if (GK && typeof GK.esc === 'function') return GK.esc(s);
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _escAttr(s) {
    if (GK && typeof GK.escAttr === 'function') return GK.escAttr(s);
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function _gopSvg(name, fallback) {
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    var paths = {
      zap: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"></path>',
      box: '<path d="M12 3 3 8l9 5 9-5-9-5z"></path><path d="M3 13l9 5 9-5"></path><path d="M12 8v10"></path>',
      grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect>',
      ruler: '<path d="M3 5h18v4H3z"></path><path d="M7 5v2"></path><path d="M11 5v3"></path><path d="M15 5v2"></path><path d="M19 5v3"></path><path d="M5 14h14"></path><path d="M5 18h10"></path>',
      target: '<circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="5"></circle><circle cx="12" cy="12" r="1.5"></circle>',
      thermometer: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"></path>',
      chart: '<path d="M4 19V5"></path><path d="M4 19h16"></path><path d="M8 16v-4"></path><path d="M12 16V8"></path><path d="M16 16v-6"></path>',
      shield: '<path d="M12 3 5 6v6c0 5 3.5 7.5 7 9 3.5-1.5 7-4 7-9V6l-7-3z"></path><path d="m9 12 2 2 4-4"></path>',
      scale: '<path d="M12 4v16"></path><path d="M5 8h14"></path><path d="M7 8 4 14h6L7 8z"></path><path d="M17 8 14 14h6l-3-6z"></path>',
      search: '<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>',
      lab: '<path d="M9 3h6"></path><path d="M10 3v6L5 18a2 2 0 0 0 1.7 3h10.6A2 2 0 0 0 19 18l-5-9V3"></path><path d="M8 14h8"></path>',
      backpack: '<path d="M9 5a3 3 0 0 1 6 0"></path><rect x="5" y="6" width="14" height="14" rx="3"></rect><path d="M9 13h6"></path><path d="M5 11h14"></path>',
      chevronDown: '<path d="m6 9 6 6 6-6"></path>',
      chevronLeft: '<path d="m15 18-6-6 6-6"></path>',
      chevronRight: '<path d="m9 18 6-6-6-6"></path>',
      x: '<path d="M18 6 6 18"></path><path d="M6 6l12 12"></path>',
      bulb: '<path d="M9 18h6"></path><path d="M10 22h4"></path><path d="M12 2a7 7 0 0 0-4 12c.6.6 1 1.3 1 2h6c0-.7.4-1.4 1-2A7 7 0 0 0 12 2z"></path>',
      sparkles: '<path d="M12 3v4"></path><path d="M12 17v4"></path><path d="M4.9 4.9l2.8 2.8"></path><path d="M16.3 16.3l2.8 2.8"></path><path d="M3 12h4"></path><path d="M17 12h4"></path><path d="M4.9 19.1l2.8-2.8"></path><path d="M16.3 7.7l2.8-2.8"></path>',
      feather: '<path d="M20 4c-5 0-9 3-11 8l-2 5 5-2c5-2 8-6 8-11z"></path><path d="M7 17 4 20"></path><path d="M10 14h4"></path>',
      hand: '<path d="M18 11V7a2 2 0 1 0-4 0"></path><path d="M14 10V6a2 2 0 1 0-4 0v8"></path><path d="M10 9.5V5a2 2 0 1 0-4 0v10"></path><path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2c-3 0-4.5-1.5-6.4-4.2L3 14"></path>',
      pin: '<path d="M12 17v5"></path><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"></path>',
      panelRight: '<rect x="3" y="4" width="18" height="16" rx="2"></rect><path d="M15 4v16"></path><path d="m10 9-3 3 3 3"></path>',
      edit: '<path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path>',
      trash: '<path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M19 6l-1 14H6L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path>',
      copy: '<rect x="9" y="9" width="11" height="11" rx="2"></rect><rect x="4" y="4" width="11" height="11" rx="2"></rect>',
      export: '<path d="M12 3v12"></path><path d="m7 8 5-5 5 5"></path><path d="M5 21h14"></path>',
      list: '<path d="M8 6h13"></path><path d="M8 12h13"></path><path d="M8 18h13"></path><path d="M3 6h.01"></path><path d="M3 12h.01"></path><path d="M3 18h.01"></path>',
      // The brand caption's mark (the Gear Pack's popover draws the same tag).
      tag: '<path d="M20.6 13.4 12 22l-9-9V4h9l8.6 8.6a1.4 1.4 0 0 1 0 2z"></path><circle cx="7.5" cy="7.5" r="1.5"></circle>'
    };
    var ul = icons['svg' + name.charAt(0).toUpperCase() + name.slice(1)];
    if (name === 'pin') ul = null; // use local thumbtack/chincheta, not map-pin UL_ICONS override
    if (name === 'box' && icons.svgBox) ul = icons.svgBox;
    if (name === 'layers' && icons.svgLayers) ul = icons.svgLayers;
    if (name === 'thermometer' && icons.svgThermometer) ul = icons.svgThermometer;
    if (name === 'eye' && icons.svgEye) ul = icons.svgEye;
    if (name === 'scale' && icons.svgScale) ul = icons.svgScale;
    if (name === 'chart' && icons.svgChart) ul = icons.svgChart;
    if (name === 'target' && icons.svgTarget) ul = icons.svgTarget;
    if (ul) return ul;
    var p = paths[name];
    if (!p) return fallback != null ? String(fallback) : '';
    return '<svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
  }
  function _gopStripLeadEmoji(s) {
    return String(s == null ? '' : s).replace(/^[\s\u2600-\u27BF\ud83c-\ud83f\ufe0f\u200d\u2b50\u23f0-\u23ff\u2190-\u21ff]+/, '').trim();
  }


  // i18n — the established classic-include pattern (GearClosetPanel /
  // CrewPanel + widget renderers): window._sharedPanel.t wraps globalT
  // against the EN+ES bridge dict with an English fallback; absent the
  // bridge (early boot, tests) the English fallback renders. Every
  // user-facing string goes through _t with a stable flat key + English
  // value so the optimizer translates like the rest of the app.
  var _S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };
  function _t(key, fallback) {
    if (typeof _S.t === 'function') return _S.t(key, fallback || key);
    return fallback || key;
  }

  // Focus traps for the five dialogs (score details, anatomy, pack summary,
  // assign picker, shared swap drawer) — the shared FocusTrap (js/focus-trap.mjs, exposed
  // as window.FocusTrap) keeps Tab inside the dialog and restores focus to
  // the trigger on close. Absent the bridge (test sandbox) the dialogs
  // still open/close; keyboard focus just isn't trapped.
  var _focusTraps = {};
  function _trapActivate(key, el) {
    if (typeof window === 'undefined' || !window.FocusTrap || !el) return;
    if (!_focusTraps[key]) {
      try { _focusTraps[key] = new window.FocusTrap(el); } catch (_) { return; }
    }
    var tr = _focusTraps[key];
    if (tr && !tr.isActive()) tr.activate();
  }
  function _trapDeactivate(key) {
    var tr = _focusTraps[key];
    if (tr && tr.isActive()) tr.deactivate();
  }
  function _trapReset() {
    for (var k in _focusTraps) if (Object.prototype.hasOwnProperty.call(_focusTraps, k)) _trapDeactivate(k);
    _focusTraps = {};
  }

  // The trip draft's key has ONE reader (`tdDraftKey`, js/views/trip-designer/
  // mount.mjs). Three reads in this panel used the literal instead, which is
  // exactly what the seam exists to prevent (AGENTS.md §9.1/§9.3): a renamed
  // draft key would have left the optimizer planning a trip nobody else sees.
  function _draftStorageKey() {
    return (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
      ? window.tdDraftKey() : 'td_shell_designer_draft';
  }
  // The live draft, from the shell's published global when it exists and from
  // the seam's key otherwise — ONE reader for every call site below.
  function _readTripDraft() {
    try {
      if (typeof window === 'undefined') return null;
      if (window.draftTripData) return window.draftTripData;
      if (!window.localStorage) return null;
      var raw = window.localStorage.getItem(_draftStorageKey());
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  function _getTripWeather() {
    try {
      var d = _readTripDraft();
      if (!d) return null;
      // ONLY WHAT THE DRAFT STATES. This used to default an absent temperature
      // to 10 °C and an absent condition to "Clear", so a trip that named rain
      // but no number offered "Use Active Trip (10°C · Rain)" and the press
      // wrote a fabricated 10 °C into the simulator — the same class of lie the
      // readiness score had (a number the user never gave). An absent half now
      // stays absent: the button labels only the facts that exist, and the
      // click applies only the attributes the button actually carries.
      var rawTemp = d.lowTemp != null ? d.lowTemp : (d.temperature != null ? d.temperature : d.temp);
      var temp = (rawTemp != null && rawTemp !== '' && isFinite(Number(rawTemp)))
        ? Math.round(Number(rawTemp)) : null;
      var rawCond = d.weatherCondition || d.weather;
      var cond = rawCond == null ? '' : String(rawCond).toLowerCase();
      var wx = cond.indexOf('rain') !== -1 ? 'rain'
        : cond.indexOf('snow') !== -1 ? 'snow'
          : cond.indexOf('wind') !== -1 ? 'wind'
            : (cond.indexOf('clear') !== -1 || cond.indexOf('sun') !== -1 || cond.indexOf('dry') !== -1) ? 'clear'
              : null;
      if (temp == null && wx == null) return null;
      var parts = [];
      if (temp != null) parts.push(temp + '°C');
      if (wx != null) parts.push(wx.charAt(0).toUpperCase() + wx.slice(1));
      return { temp: temp, weather: wx, label: parts.join(' · ') };
    } catch (_) { }
    return null;
  }

  // ═══ Canonical taxonomy + layer columns ══════════════════════════════════
  // Mirrors src/services/GearTaxonomy.mjs exactly (same order, same
  // categories, same subcategory lists) — the canonical taxonomy IS the
  // single source of truth for the category/subcategory order, including
  // Clothing's body-part progression (head → torso → legs → bottom/feet).
  // Column keys are the display abbreviation; each maps to exactly one
  // taxonomy subcategory.
  //
  // DELIBERATE DIVERGENCE from GearTaxonomy: this list is the MATRIX COLUMN
  // vocabulary (one column per engine layer key), not the filing vocabulary.
  // 'Hydration' and 'Nutrition' are Cook & Hydration FILING subs added for
  // the plan-derived AUTO rows, and GearKit.layerFor maps them onto the
  // existing `bottle` / `food` columns — listing them here too would put two
  // columns on one key and double-list every item filed under it.
  //
  // DELIBERATE LOCAL EXTENSION: 'Backpack' leads the rail. The canonical
  // taxonomy keeps packs under Essentials>Pack (docs/backpack-gear-feature.md)
  // — this rail surfaces the owned pack as its own main category so the pack
  // filter sits FIRST, before Clothing (user request), mirroring the Gear
  // Closet's backpack-first category chips. _catKeyFor routes backpack items
  // here before the canonical checks.
  // The pack's four facts are read from the taxonomy's own `BACKPACK` descriptor
  // (GearTaxonomy, reached through the sanctioned window bridge) rather than
  // restated here. The backpack is a PLANNED category whose key, label, icon,
  // colour and storage id all have one owner, and this rail used to be a second
  // copy of four of them — so a change to the descriptor could leave this rail
  // painting a different glyph than the closet chip and the filter beside it.
  // With no bridge (an early boot or an isolated test) the local literals stand
  // in, which is the same degradation every other taxonomy read here allows.
  var GTX = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
  var GTX_PACK = (GTX && GTX.BACKPACK) || { key: 'Backpack', label: 'Backpack', icon: '🎒', color: '#2dd4bf' };
  // The matrix builds one column per taxonomy SUB, and the pack's descriptor
  // owns Pack / Pack Liner / Waterproof Cover / Other. 'Other' is a real filing
  // target — a hip belt and the worn bags are stored as `Backpack 🎒>Other`
  // (GearTaxonomy's hip-belt rule) — so it gets its own column here. Dropping
  // it left the Backpack rail with no place for those rows: the matrix showed
  // Pack and Waterproof Cover under a category the closet files three subs of
  // (user report 2026-11-22: "backpack is missing the subcategories (i.e.
  // others)").
  var GTX_PACK_SUBS = (GTX_PACK && Array.isArray(GTX_PACK.subs))
    ? GTX_PACK.subs.slice()
    : ['Pack', 'Pack Liner', 'Waterproof Cover', 'Other'];
  // Canonical chrome marks, resolved through the taxonomy's shared stroke map.
  // The category literals below stay as the early-boot fallback, exactly like
  // the emoji-suffixed storage ids they come from.
  function _taxCatIco(key, fallback) {
    try {
      var svg = (GTX && typeof GTX.iconSvg === 'function') ? GTX.iconSvg(key) : '';
      return svg || fallback;
    } catch (_) { return fallback; }
  }
  function _taxSubIco(parent, sub, fallback) {
    try {
      var svg = (GTX && typeof GTX.subIconSvg === 'function') ? GTX.subIconSvg(parent, sub) : '';
      return svg || fallback;
    } catch (_) { return fallback; }
  }
  // Every `subs` list below is READ from GearTaxonomy — the ONE owner of the
  // subcategory enum — with the literals kept only as the early-boot fallback.
  // This rail used to restate all eight Clothing subs (and every other
  // category's) beside the closet, the edit dialog and the importer, so adding
  // Hygiene or Electronics meant editing each copy and hoping they matched.
  // `extra` appends a column the taxonomy deliberately does not publish (Other
  // > Other is a stored catch-all, not a filing target).
  function _taxSubs(key, fallback, extra) {
    var list = null;
    try {
      if (GTX && typeof GTX.subs === 'function') list = GTX.subs(key);
    } catch (_) { list = null; }
    if (!Array.isArray(list) || !list.length) list = (fallback || []).slice();
    if (Array.isArray(extra)) {
      for (var i = 0; i < extra.length; i++) {
        if (list.indexOf(extra[i]) === -1) list.push(extra[i]);
      }
    }
    return list;
  }
  var TAXONOMY = {
    // A–Z, mirroring GearTaxonomy.ORDER (the runtime list, when present, is the
    // owner; this literal only covers the no-taxonomy degradation).
    ORDER: [GTX_PACK.key, 'Clothing', 'Companion', 'Cook & Hydration', 'Essentials', 'Other', 'Shelter', 'Sleep'],
    CATEGORIES: {
      'Backpack': { label: GTX_PACK.label, icon: GTX_PACK.icon, color: GTX_PACK.color,
        subs: GTX_PACK_SUBS },
      'Clothing': { label: 'Clothing', icon: '🧥', color: '#38bdf8',
        // One column per taxonomy sub, read straight from the owner. Head and
        // Neck are the accessory role's two other FILING subs; each gets its
        // own column and `_chipInColumn` keeps each chip in the column it is
        // filed under — the old `.filter(...)` here is what made a new
        // subcategory invisible in the matrix (user report 2026-11-24: "we are
        // missing the new subcategories … it should get them from 1 single
        // source of truth"). Columns are A–Z (user request 2026-11-25), like
        // the taxonomy list they are read from.
        // 'Others' is a FILING sub, not a body-region column. A row filed there
        // still paints in the column its NAME classifies into (`layerFor`), so
        // underwear filed Others shows in Bottoms rather than vanishing.
        subs: _taxSubs('Clothing', ['Active Layer', 'Bottoms', 'Gloves', 'Head', 'Neck', 'Shell', 'Shoes', 'Socks', 'Static'])
          .filter(function (s) { return s !== 'Others'; }) },
      'Companion': { label: 'Companion', icon: '🐕', color: '#52d399',
        subs: _taxSubs('Companion', ['Dog Clothing', 'Dog First Aid', 'Dog Food', 'Dog Gear', 'Dog Hydration', 'Dog Sleep']) },
      'Sleep': { label: 'Sleep', icon: '🛌', color: '#a78bfa',
        // The canonical ladder, not A–Z: see GearTaxonomy's Sleep entry (pad →
        // bag → top → bottoms → accessories). The fallback states the same
        // order so a taxonomy-less boot cannot draw the columns differently.
        subs: _taxSubs('Sleep', ['Pad', 'Bag', 'Top', 'Bottoms', 'Accessories']) },
      'Shelter': { label: 'Shelter', icon: '⛺', color: '#60a5fa',
        // ONE ground column, not two. A groundsheet and a tent footprint are
        // the same job and the engine has always classified both as `ground`
        // (`foot` was a dead key); two adjacent columns for one role read as
        // two separate requirements. The Groundsheet column answers for either.
        // …and 'Others' is a filing target with no column, the same rule Clothing
        // follows: no layer key answers it, so a column here would render empty
        // beside the six roles the matrix actually advises.
        subs: _taxSubs('Shelter', ['Bivy', 'Groundsheet', 'Others', 'Stakes', 'Tarp', 'Tent'])
          .filter(function (s) { return s !== 'Others'; }) },
      'Cook & Hydration': { label: 'Cook & Hydration', icon: '🍳', color: '#f472b6',
        // One column per FILING role, and 'Food' is the only one for eating —
        // the taxonomy publishes no 'Nutrition' sub any more (user request),
        // so this list is not extended. 'Hydration' is a taxonomy sub with no
        // column here on purpose: `layerFor` answers `bottle` for it, and a
        // second column on an existing key would list every water item twice.
        subs: _taxSubs('Cook & Hydration', ['Bottle', 'Cookware', 'Filter', 'Food', 'Stove', 'Winter Fuel']) },
      'Essentials': { label: 'Essentials', icon: '🧭', color: '#f59e0b',
        subs: _taxSubs('Essentials', ['Documents', 'Emergency', 'Fire', 'First Aid', 'Headlamp', 'Mobile', 'Navigation', 'Poles', 'Repair', 'Sun Protection', 'Tools']) },
      // 'Electronics' is the personal-electronics filing (speaker, earbuds,
      // e-reader) and 'Other' the catch-all bucket — both are subcategories a
      // row can actually be saved under, so both need a column or those chips
      // render nowhere.
      // 'Hygiene' moved here from Essentials (user request 2026-11-26); its
      // `hygiene` layer key and column are unchanged, only the category that
      // owns them. 'Any', 'Comfort' and 'Waste' are FILING targets only: a
      // row filed there classifies to the `Other` role (`layerFor`), so a
      // column for each would be permanently empty beside the role they
      // actually feed — the same reason Shelter hides its 'Others' filing.
      'Other': { label: 'Other', icon: '📦', color: '#94a3b8',
        subs: _taxSubs('Other', ['Any', 'Comfort', 'Electronics', 'Hygiene', 'Waste'], ['Other'])
          .filter(function (s) { return s !== 'Any' && s !== 'Comfort' && s !== 'Waste'; }) }
    }
  };

  var LAYER_COLS = {
    // The Backpack category's only column. Its KEY is the engine's `carry`
    // layer — the token `SUGGEST.Backpack` publishes, `layerFor` answers for
    // every Backpack item, and `GearKit.estimatedWeight` weights. It used to
    // read 'pack', a second name for one role that no other surface used, so
    // nothing could meet the catalog on it.
    'Pack':             { key: 'carry', ico: '🎒', label: 'Pack' },
    // The pack's waterproofing columns (user request: the Backpack category
    // owns Pack / Pack Liner / Waterproof Cover). Their keys are the engine's
    // own roles, so `layerFor(item, 'Backpack')` and this column agree.
    'Pack Liner':       { key: 'liner', ico: '🧳', label: 'Pack Liner' },
    'Waterproof Cover': { key: 'cover', ico: '🌧️', label: 'Waterproof Cover' },
    // The pack's third filing sub. Its key is the engine's lowercase `other`
    // role — `layerFor` answers `other` for a hip belt, so a capitalised key
    // would give the column a header with no chips under it.
    'Other':            { key: 'other', ico: '📦', label: 'Other' },
    // The two sections the taxonomy gained for imported rows (see
    // GearTaxonomy.CATEGORIES): a dental/wash kit and personal electronics. The
    // keys are the engine's own layer roles, so `layerFor` and the column agree.
    'Hygiene':          { key: 'hygiene', ico: '🪥', label: 'Hygiene' },
    'Electronics':      { key: 'electronics', ico: '🎧', label: 'Electronics' },
    'Active Layer':     { key: 'active', ico: '👕', label: 'Active' },
    // The Clothing static role's DISPLAY label comes from the engine
    // (GearKit.layerLabel → 'Static'), so the matrix header and the Gear
    // Pack's row captions name the same layer identically (user report). The
    // taxonomy subcategory is the same word — the pre-rename 'Camp Layer' a
    // stored item still carries folds onto this column through
    // GearTaxonomy.SUBCATEGORY_ALIASES (see LAYER_COLS lookups).
    'Static':           { key: 'static', ico: '🧥', label: (GK && GK.layerLabel) ? GK.layerLabel('static') : 'Static' },
    // Legacy stored taxonomy value — accepted for a gear item the one-pass
    // store migration has not rewritten yet, so its row still lands in the
    // Static column instead of an orphaned 'Camp Layer' one.
    'Camp Layer':       { key: 'static', ico: '🧥', label: (GK && GK.layerLabel) ? GK.layerLabel('static') : 'Static' },
    'Shell':            { key: 'shell',  ico: '🛡️', label: 'Shell' },
    'Bottoms':          { key: 'bottom', ico: '👖', label: 'Bottom' },
    'Socks':            { key: 'socks',  ico: '🧦', label: 'Socks' },
    'Shoes':            { key: 'shoes',  ico: '🥾', label: 'Shoes' },
    'Gloves':           { key: 'gloves', ico: '🧤', label: 'Gloves' },
    // The accessory role has TWO filing subs in the taxonomy. They share the
    // engine's one `acc` role (so the requirement, the ladder and the pack are
    // unchanged), and the column carries the SUB so the matrix shows headwear
    // and neckwear apart; `_chipInColumn` is what stops one beanie painting in
    // both columns. Sunglasses and goggles are Head — the general 'Accessories'
    // bucket was retired because nothing in the catalog could fill it
    // (2026-11-30).
    'Head':             { key: 'acc',    ico: '🧢', label: 'Head' },
    'Neck':             { key: 'acc',    ico: '🧣', label: 'Neck' },
    // SLEEP's accessory column only. Clothing used to share it; the sub is
    // retired there (2026-11-30) but this map is keyed by SUB, not by category,
    // so removing it here would also delete the Sleep column — which is why the
    // Clothing column list comes from `subs` (the taxonomy) instead.
    'Accessories':      { key: 'acc',    ico: '🧣', label: 'Accessories' },
    'Dog Gear':         { key: 'dog',    ico: '🦴', label: 'Dog Gear' },
    'Dog Sleep':        { key: 'dog-sleep', ico: '🐾', label: 'Dog Sleep' },
    'Pad':              { key: 'pad',    ico: '🛌', label: 'Pad' },
    'Bag':              { key: 'bag',    ico: '😴', label: 'Bag' },
    'Top':              { key: 'top',    ico: '👕', label: 'Top' },
    'Tent':             { key: 'tent',   ico: '⛺', label: 'Tent' },
    'Tarp':             { key: 'tarp',   ico: '🎪', label: 'Tarp' },
    'Bivy':             { key: 'bivy',   ico: '🛏️', label: 'Bivy' },
    'Groundsheet':      { key: 'ground', ico: '🧶', label: 'Ground' },
    'Stakes':           { key: 'stakes', ico: '📌', label: 'Stakes' },
    'Stove':            { key: 'stove',  ico: '🔥', label: 'Stove' },
    'Winter Fuel':      { key: 'winter-fuel', ico: '⛽', label: 'Winter Fuel' },
    'Cookware':         { key: 'cookware', ico: '🍲', label: 'Cookware' },
    'Filter':           { key: 'filter', ico: '💧', label: 'Filter' },
    'Bottle':           { key: 'bottle', ico: '🧴', label: 'Bottle' },
    'Food':             { key: 'food',   ico: '🥣', label: 'Food' },
    'Navigation':       { key: 'nav',    ico: '🧭', label: 'Navigation' },
    // The phone gets its own column because it is its own taxonomy sub (see
    // `GearTaxonomy.CATEGORIES.Essentials.subs`). The matrix builds one column
    // per sub and looks the layer up BY SUB NAME, so without this row the phone
    // would have had no column to sit in and its chip would have nowhere to
    // render in the optimizer at all. The sub is called 'Mobile' (user request:
    // "add a mobile sub category"); the layer KEY stays `phone`, which is the
    // role the engine's ladder requires and `GearKit.layerFor` answers.
    'Mobile':           { key: 'phone', ico: '📱', label: 'Mobile' },
    'First Aid':        { key: 'first',  ico: '⛑️', label: 'First Aid' },
    'Headlamp':         { key: 'light',  ico: '🔦', label: 'Headlamp' },
    'Poles':            { key: 'poles',  ico: '🥾', label: 'Poles' },
    'Repair':           { key: 'repair', ico: '🩹', label: 'Repair' },
    // Sun Protection carries the sunscreen icon. Sunglasses are now filed
    // under Clothing > Head (layer 'acc'), not as a separate column.
    'Sun Protection':   { key: 'sun',    ico: '🧴', label: 'Sun' }
  };

  // ═══ Role columns the taxonomy has no SUB for ═══════════════════════════
  // The matrix draws one column per taxonomy sub; the engine's ladder has no
  // role without a sub today. It used to: `eyewear` was an Essentials role
  // added by a stated UV index, and this map carried a column for it. The role
  // is RETIRED — sunglasses, goggles and eye protection are Clothing > Head
  // (`acc`), the column they belong to, and the high-UV answer is the
  // sun-gated `Sunglasses` catalog row on that same column. The empty seam
  // stays so a future role has ONE declared home instead of a second map.
  //
  // Kept OUT of LAYER_COLS on purpose. That map is the taxonomy's reverse index
  // (`_taxonomySubFor` resolves a column back to the sub a NEW item is created
  // with), so a sub name no taxonomy lists would let the create dialog prefill
  // a subcategory no surface can render. A role column carries no filing
  // target: `_taxonomySubFor` returns null for it.
  var ROLE_COLS = {};
  

  // Category configs from the taxonomy. `Other` has no subs → a single
  // generic column so the matrix is never empty.
  var CATS = {};
  // Shared fallback for optional indexed-table lookups below. Indexed access
  // (CATS[catKey]) is not one of the documented empty-object guard forms in
  // shell.tests.js P5, so use a named constant instead of a bare one.
  var NO_ENTRY = {};
  (function _buildCats() {
    for (var k = 0; k < TAXONOMY.ORDER.length; k++) {
      var key = TAXONOMY.ORDER[k];
      var meta = TAXONOMY.CATEGORIES[key];
      var subs = meta.subs.length ? meta.subs : ['Other'];
      var cols = [];
      for (var s = 0; s < subs.length; s++) {
        // Clone the column descriptor so the shared LAYER_COLS entry keeps its
        // emoji fallback while this category's column carries the stroke mark.
        var subColMeta = LAYER_COLS[subs[s]] || { key: subs[s], ico: '📦', label: subs[s] };
        cols.push(Object.assign({}, subColMeta, {
          ico: _taxSubIco(key, subs[s], subColMeta.ico),
          // The taxonomy sub this column FILES. It is what lets two columns
          // share one engine role without showing the same chip twice.
          sub: subs[s],
        }));
      }
      // Role columns (see ROLE_COLS) land beside the sub they extend.
      var extras = Object.prototype.hasOwnProperty.call(ROLE_COLS, key) ? ROLE_COLS[key] : [];
      for (var x = 0; x < extras.length; x++) {
        var at = -1;
        for (var c2 = 0; c2 < cols.length; c2++) if (cols[c2].key === extras[x].after) { at = c2; break; }
        if (at === -1) cols.push(extras[x]);
        else cols.splice(at + 1, 0, extras[x]);
      }
      // A role with more than one FILING column (Clothing's accessory role is
      // Head / Neck) splits its chips by sub, or the same beanie would be
      // drawn in both. Every other column owns its whole layer,
      // so nothing else is filtered — this is the one place the split is
      // decided, and `_chipInColumn` reads the flag rather than restating it.
      var keyCount = {};
      for (var kc = 0; kc < cols.length; kc++) {
        keyCount[cols[kc].key] = (keyCount[cols[kc].key] || 0) + 1;
      }
      for (var kd = 0; kd < cols.length; kd++) {
        cols[kd].splitBySub = !!cols[kd].sub && keyCount[cols[kd].key] > 1;
      }
      CATS[key] = { key: key, icon: _taxCatIco(key, meta.icon), color: meta.color, cols: cols, items: [] };
    }
  })();

  _loadState();

  // Suggested gear — NOT in the closet. Shown in Recommended / Ultralight
  // modes so gaps stay actionable. `must` = essential for the temp range
  // (e.g. insulation below 0°C) → red MUST badge.
  // Expert gap-fill catalog — shared with the Gear Pack (GearKit).
  var SUGGEST = GK ? GK.SUGGEST : {};

  // ═══ Temperature + activity axes ════════════════════════════════════════
  // Canonical grading (matches the app): lt0 → red, 0–5 → purple, 5–15 →
  // cyan, 15+ → gold. Same tone spans multiple ranges on purpose.
  // Shared with the Gear Pack via GearKit — same bands, same colors.
  var TEMPS = GK ? GK.TEMPS : [];
  var TEMP_IDX = {};
  // How much of a covered layer's credit a reuse-met layer gives up. Sized so
  // a fully-reused six-layer set reads 75% — visibly short of "Dialed" — while
  // a single reuse among six costs only ~4 points.
  var REUSE_CREDIT_PENALTY = 0.25;
  (function () { for (var i = 0; i < TEMPS.length; i++) TEMP_IDX[TEMPS[i].key] = i; })();

  var ACT_BASE_ICONS = GK ? GK.ACT_BASE_ICONS : {};
  var ACT_BASE_CLS = GK ? GK.ACT_BASE_CLS : {};
  var ACT_BASE_COLORS = GK ? GK.ACT_BASE_COLORS : {};
  var ACT_ID_LABELS = GK ? GK.ACT_ID_LABELS : {};
  var TEMP_TOKEN_BY_KEY = GK ? GK.TEMP_TOKEN_BY_KEY : {};
  var ACT_TOKEN_BY_KEY = GK ? GK.ACT_TOKEN_BY_KEY : {};

  // ═══ Gear Closet — the single source of truth ═══════════════════════════
  function _readClosetItems() {
    // THE canonical closet store first (the same list the Gear Pack reads), so
    // both surfaces classify the same rows. Direct globals/storage remain the
    // fallback for harnesses with no store.
    try {
      var store = window.gearClosetStore;
      if (store && typeof store.read === 'function') {
        var stored = store.read();
        if (Array.isArray(stored) && stored.length) return stored;
      }
    } catch (_) { }
    try {
      if (Array.isArray(window.cachedGearItems)) return window.cachedGearItems;
    } catch (_) { }
    try {
      var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
      if (raw) {
        var p = JSON.parse(raw);
        if (Array.isArray(p)) return p;
      }
    } catch (_) { }
    try {
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all)) return all;
      }
    } catch (_) { }
    return [];
  }

  function _splitMulti(v) {
    return GK ? GK.splitMulti(v) : (v == null ? ['any'] : String(v).trim() ? String(v).trim().split(/[;|]/).map(function (x) { return x.trim(); }).filter(Boolean) : ['any']);
  }

  function _normTempKey(key) {
    return GK ? GK.normTempKey(key) : 'any';
  }

  // Activities are a core feature (the Activities Customisation extension was
  // retired), so the activity axis is always available. Kept as one named seam
  // so every axis decision still asks the same question.
  function _activitiesPluginEnabled() {
    return true;
  }

  // THE engine profile for a category (docs §14.4), or null when the ladder does
  // not know the category or GearKit is not loaded. ONE reader: the activity gate
  // below and the rail's profile marker both ask here, so the panel cannot grow
  // a second reading of the same profile.
  function _catProfile(catKey) {
    var cat = catKey != null ? catKey : _activeCat;
    if (!GK || typeof GK.categoryAxisProfile !== 'function') return null;
    return GK.categoryAxisProfile(cat);
  }

  // Does this category have an activity axis? The ENGINE answers it
  // (`GearKit.categoryAxisProfile(...).actVaries`, through `_catProfile` above),
  // derived from `LAYER_SETS` and the catalog's own `act` arrays — this panel
  // keeps no list (docs §14.4: the profile replaces `_categoryHasActivities`,
  // which was the second hand-kept list and the one that was wrong). A category
  // with no axis collapses to the single 'any' pseudo-activity (like the
  // plugin-off path): no per-activity chips, no Activity column, one row per
  // temperature.
  //
  // The gate is `actVaries`, NOT `isKit`. `isKit` is the projection contract
  // the parity gate's kit half reads (§13) and it is NOT a rendering switch: a
  // matrix category can have no activity axis (Sleep — the axis it never had)
  // and a kit category can have one the day its catalog gains an activity-pinned
  // row. Deriving the axis from `isKit` is the spelling this repo already
  // watched fail, which is why `gear-axis-profile.tests.js` forbids it.
  //
  // An unknown category, or a load with no GearKit at all, keeps the historical
  // default (an axis): the engine's profile is the authority, and its absence is
  // not evidence of a collapsed catalog.
  // Does this item work for this ACTIVITY? The matrix matcher already answers
  // this (an `any` item fits every activity), and the kit lists now ask the same
  // question instead of ignoring the ribbon (user report 2026-11-23: the
  // activity chips were missing on Other / Cook & Hydration / Essentials /
  // Companion).
  function _itemFitsAct(item, actKey) {
    if (!actKey || actKey === 'all' || actKey === 'any') return true;
    var act = (item && item.act) || [];
    return act.indexOf('any') !== -1 || act.indexOf(actKey) !== -1;
  }

  function _catHasActivityAxis(catKey) {
    var profile = _catProfile(catKey);
    if (!profile) return true;
    return !!profile.actVaries;
  }

  function _normActivityId(label) {
    return GK ? GK.normActivityId(label) : String(label == null ? '' : label).toLowerCase().trim().replace(/[^a-z0-9]/g, '');
  }

  function _actDisplay(id) {
    var raw = GK ? GK.actDisplay(id) : String(id == null ? '' : id);
    var key = _normActivityId(id);
    var map = {
      walk: 'route.activity.walking',
      hiking: 'route.activity.hiking',
      cycling: 'route.activity.cycling',
      running: 'route.activity.running'
    };
    return map[key] ? _t(map[key], raw) : raw;
  }

  // ONE label for ONE `_activeAct`, and this is the ONLY place it is computed.
  //
  // The simulator pill and the pack summary each derived it themselves from the
  // same state, and disagreed on its most common value: with `all` selected —
  // the default, and what a category change leaves behind — the pill read "All
  // Activities" while the summary badge beside it read "Hiking", on the same
  // screen. One of those is a lie about the user's own filter, and it is the
  // concrete-looking one: `all` means every activity, so it says so in both
  // places. (doc §14.3 D2 / `scripts/gear-axis-profile.tests.js` D3.)
  //
  // A build with the activities plugin OFF has no activity axis at all, so it
  // says that instead — the same `Any Activity` pseudo-activity `_activityAxis`
  // answers with.
  function _activeActLabel() {
    if (!_activitiesPluginEnabled()) return _t('panel.gearOptimizer.anyActivity', 'Any Activity');
    return _activeAct === 'all'
      ? _t('panel.gearOptimizer.allActivities', 'All Activities')
      : _actDisplay(_activeAct);
  }

  // The user's custom-activity name, through the ONE owner (js/custom-activity.mjs)
  // via its frozen bridge — this panel is an INLINED include and cannot `import`
  // (PR-SEP-91). Read at CALL TIME.
  //
  // This function read the FLAT key first and the JSON second, while
  // HistoryPanel's equivalent read them in the OPPOSITE order — so the same user saw
  // the old name in the optimizer and the new one in history, from one save. The
  // precedence now lives with the owner instead of being re-decided per caller, and
  // no caller has a legacy fallback: that fallback is what let the two stores drift
  // apart in the first place.
  function _customActivityName() {
    if (typeof window === 'undefined' || !window.CustomActivity
        || typeof window.CustomActivity.read !== 'function') return '';
    try {
      var custom = window.CustomActivity.read();
      return custom ? String(custom.name || '').trim() : '';
    } catch (_) { return ''; }
  }

  // The activity columns: the canonical set (Hiking / Walk / Running /
  // Cycling) plus any custom activity configured and any activity tokens
  // actually present on the user's items — nothing silently drops. `catKey`
  // defaults to the mounted category; the category rail asks per tab (it
  // counts every category, not just the active one).
  function _activityAxis(catKey) {
    // Plugin disabled OR a category the engine profiles with NO activity axis
    // → single 'any' pseudo-activity; items match on temp only. Which
    // categories those are is `GearKit.categoryAxisProfile(...).actVaries`
    // (Sleep today, and every kit category whose catalog is uniformly
    // `act: ['any']`), never a list kept here.
    var cat = catKey != null ? catKey : _activeCat;
    if (!_activitiesPluginEnabled() || !_catHasActivityAxis(cat)) {
      return [{ key: 'any', label: 'Any Activity', icon: '✨', cls: 'any', color: '#10b981' }];
    }
    var seen = {};
    var out = [];
    function push(key, label) {
      var nk = _normActivityId(key);
      if (nk === 'any' || seen[nk]) return;
      seen[nk] = true;
      out.push({
        key: nk,
        label: label || _actDisplay(nk),
        icon: ACT_BASE_ICONS[nk] || '📍',
        cls: ACT_BASE_CLS[nk] || 'oth',
        color: ACT_BASE_COLORS[nk] || ''
      });
    }
    // Canonical built-in activity order (GearKit vocabulary), so optimizer
    // surfaces match the rest of the app. Custom and closet-discovered
    // activity tokens are appended after these.
    var baseOrder = (GK && GK.ACT_BASE_COLORS) ? Object.keys(GK.ACT_BASE_COLORS) : ['hiking', 'walk', 'running', 'cycling'];
    for (var bo = 0; bo < baseOrder.length; bo++) push(baseOrder[bo], _actDisplay(baseOrder[bo]));
    var custom = _customActivityName();
    if (custom) push(custom);
    var items = _readClosetItems();
    for (var i = 0; i < items.length; i++) {
      var acts = _splitMulti(items[i].bestForActivity);
      for (var a = 0; a < acts.length; a++) push(acts[a]);
    }
    return out;
  }

  // Per-activity counts for the ribbon. The closet renders these beside each
  // activity; the optimizer reads the same closet items so both ribbons state
  // the same counts. An item tagged 'any' (or with no activity) is reachable
  // through All Activities but is not counted under a specific activity.
  // ONE canonical activity chip, whether or not the ACTIVE category has an
  // activity axis. `_ACTS` is the category's axis, so on Other / Cook &
  // Hydration / Essentials / Companion (engine profile: no axis) it holds a
  // single 'any' entry and the ribbon had nothing to offer — which is why those
  // tabs showed "All Activities" alone. The vocabulary is the engine's, so a
  // synthesized chip is the SAME control the Clothing tab draws.
  function _canonicalActEntry(key) {
    var nk = _normActivityId(key);
    for (var i = 0; i < ((_ACTS && _ACTS.length) || 0); i++) {
      if (_ACTS[i] && _ACTS[i].key === nk) return _ACTS[i];
    }
    return {
      key: nk,
      label: _actDisplay(nk),
      icon: ACT_BASE_ICONS[nk] || '\uD83D\uDCCD',
      cls: ACT_BASE_CLS[nk] || 'oth',
      color: ACT_BASE_COLORS[nk] || ''
    };
  }

  // The CLOSET's own figure — every owned row in the active category, counted
  // by the activities it is tagged for. This is Manual mode's answer, because
  // Manual draws nothing but the closet (and it keeps the ribbon's count equal
  // to the Gear Closet's).
  function _closetActivityCounts() {
    var items = _readClosetItems();
    var buckets = {};
    for (var i = 0; i < items.length; i++) {
      var tokens = _splitMulti(items[i].bestForActivity);
      var counted = {};
      for (var t = 0; t < tokens.length; t++) {
        var key = _normActivityId(tokens[t]);
        if (!key || key === 'any' || counted[key]) continue;
        counted[key] = true;
        buckets[key] = (buckets[key] || 0) + 1;
      }
    }
    return { total: items.length, buckets: buckets };
  }

  // Per-activity counts for the ribbon — WHAT THE CURRENT VIEW WOULD LIST for
  // that activity, not merely what the closet is tagged with. Recommended and
  // Ultralight draw catalog answers beside (or instead of) owned rows, so a
  // badge that counted the closet alone read `0` above a column of
  // recommendations, which made the activity filter look inert (user request
  // 2026-12-02: "make those badge work with the recommendations or ultralight
  // mode too"). The catalog rows come from the SAME seam the cells ask (`the
  // complete answer` with the simulator off, the live band/activity with it
  // on), and a row's own activity pins decide which chip can reach it — an
  // any-activity row is reachable from All Activities only, exactly as the
  // closet's untagged rows are.
  function _activityCounts() {
    if (_mode === 'manual') return _closetActivityCounts();
    var catKey = _activeCat;
    var buckets = {};
    var order = (GK && Array.isArray(GK.ACT_DISPLAY_ORDER) && GK.ACT_DISPLAY_ORDER.length)
      ? GK.ACT_DISPLAY_ORDER
      : ['walk', 'hiking', 'cycling', 'running'];
    for (var i = 0; i < order.length; i++) {
      var key = _normActivityId(order[i]);
      if (!key || key === 'any') continue;
      buckets[key] = _railViewItems(catKey, [{ key: key }], { ignoreActiveAct: true }).length;
    }
    // "All Activities" is no narrowing at all: the union over the axis the
    // category's matrix draws, which is the same set its rail tab states.
    var total = _railViewItems(catKey, _activityAxis(catKey), { ignoreActiveAct: true }).length;
    return { total: total, buckets: buckets };
  }

  // Backpack-as-gear detection — mirrors GearClosetPanel's _isBackpackCat +
  // _isCarryName (same name/subcategory heuristics) so the optimizer buckets
  // the same items into its Backpack main category: the explicit isBackpack
  // flag, a legacy standalone 'Backpack 🎒' category, a carry name, or the
  // canonical Essentials>Pack subcategory token.
  function _isBackpackItem(item) {
    // THE SUB DECIDES THE PACK (user report 2026-12-13: "don't treat this as a
    // backpack, as it is just an 'other' subcategory — the real backpack is the
    // one that has the pack subcategory"). A row that states a subcategory and
    // it is not the pack token is a carry item, so a Backpack › Other accessory
    // never answers the pack's figure or its projection.
    var subStated = Array.isArray(item && item.subcategory)
      ? item.subcategory.join(' ').trim()
      : String((item && item.subcategory) || '').trim();
    if (subStated) {
      var tax = null;
      try { tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { tax = null; }
      var saysPack = (tax && typeof tax.isBackpackSubcategory === 'function')
        ? !!tax.isBackpackSubcategory(item.subcategory)
        : /(^|>|;)\s*pack\s*$/i.test(subStated);
      if (!saysPack) return false;
    }
    if (item && item.isBackpack === true) return true;
    var cat = String(item && item.category || '').toLowerCase();
    if (cat.indexOf('🎒') !== -1 || cat.indexOf('backpack') !== -1
      || cat.indexOf('daypack') !== -1 || cat.indexOf('rucksack') !== -1) return true;
    var nm = String(item && (item.name || item.item || '') || '').toLowerCase();
    if (/\b(backpack|daypack|rucksack|fastpack|framepack|haul pack|hiking pack|day pack|trekking pack|overnight pack)\b/.test(nm)
      && !/(pack liner|packable|packing)/.test(nm)) return true;
    var subs = Array.isArray(item && item.subcategory)
      ? item.subcategory.join(' ')
      : String(item && item.subcategory || '');
    // The pack token must be its OWN subcategory ('Pack' or 'Essentials>Pack'),
    // not a trailing word — so a 'Dog Pack' (Companion gear) is never stolen
    // into the human Backpack category.
    return /(^|>)\s*pack(\s|$)/i.test(subs);
  }

  function _catKeyFor(item) {
    // Backpack items lead: they route to the Backpack main category before
    // any canonical check (user request: the pack is a first-class carry).
    if (_isBackpackItem(item)) return 'Backpack';
    // ONE owner for "which category is this row": GearTaxonomy
    // `resolveCategory`. This used to be a private copy of the same question,
    // and the copies drifted: this one also matched the SUBCATEGORY string
    // for 'clothing', so an item stored as `Clothing 🧥 > Sun Protection`
    // stayed here in the Clothing column while the pack rendered it under
    // Essentials — one row, two columns, and the optimizer's category rail
    // disagreed with both the closet and the checklist (user report: "in the
    // gear checklist some elements aren't shown in their right sections …
    // after ankle liner socks the rest are still showing under clothing …
    // i.e. sunscreen"). The hand-rolled list below is the DEGRADE path for a
    // missing taxonomy bridge, not a second rule.
    var tax = null;
    try { tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { tax = null; }
    if (tax && typeof tax.resolveCategory === 'function' && tax.CATEGORIES) {
      var resolved = tax.resolveCategory(item);
      // Only a CANONICAL key answers here. `resolveCategory` deliberately
      // passes an unknown label through as its raw text ('Footwear', so
      // distinct legacy groups keep their own header), and this function's
      // callers index `CATS[key].cols` with the result — a non-canonical key
      // would render the row NOWHERE instead of in 'Other'. The legacy string
      // list below stays the answer for that case.
      if (resolved && Object.prototype.hasOwnProperty.call(tax.CATEGORIES, resolved)) return resolved;
    }
    var cat = String(item.category || '').toLowerCase();
    var sub = String(item.subcategory || '').toLowerCase();
    if (cat.indexOf('clothing') !== -1 || sub.indexOf('clothing') !== -1) return 'Clothing';
    if (cat.indexOf('companion') !== -1 || cat.indexOf('dog') !== -1) return 'Companion';
    if (cat.indexOf('sleep') !== -1) return 'Sleep';
    if (cat.indexOf('shelter') !== -1) return 'Shelter';
    if (cat.indexOf('cook') !== -1 || cat.indexOf('hydration') !== -1 || cat.indexOf('water') !== -1) return 'Cook & Hydration';
    if (cat.indexOf('essential') !== -1) return 'Essentials';
    return 'Other';
  }

  // Subcategory → layer column key. Tolerates prefixed values like
  // 'Clothing 🧥>Active Layer'; plain 'Active Layer' works too.
  function _layerFor(item, catKey) {
    // Shared canonical layer classifier (GearKit) — same recognition both
    // surfaces use (subcategory token → layer column).
    var layer = GK ? GK.layerFor(item, catKey) : '';
    // The engine's Other role is capitalised (`layerFor` and SUGGEST both say
    // 'Other'); this matrix column's key is the lowercase 'other'. Normalising
    // here and on catalog matching keeps owned Other rows and the Multi-tool
    // recommendation visible instead of silently orphaned.
    return (catKey === 'Other' && layer === 'Other') ? 'other' : layer;
  }

  // ═══ Filing sub within a shared role ════════════
  // The taxonomy files Clothing accessories under TWO subs (Head, Neck) that
  // both answer the engine's one `acc` role. A column shows the sub it is
  // labelled with, so this answers "which of those two is this row filed
  // under":
  //   • the taxonomy's own accessory split, read from the item's NAME
  //     (`accessorySubForName` — the same owner the import table and the
  //     panel's channel use), then
  //   • the stored subcategory token (a row saved under Head/Neck directly),
  //   • and 'Head' when neither names one — the accessory role has no general
  //     column any more, and Head is where an unclassifiable accessory (the
  //     eyewear the rule already knows, a saved pre-split row) belongs.
  // Everything else (every role with a single column) never asks.
  function _filingSubFor(raw, catKey, layer) {
    if (catKey !== 'Clothing' || layer !== 'acc') return '';
    var byName = '';
    try {
      if (GTX && typeof GTX.accessorySubForName === 'function') {
        byName = GTX.accessorySubForName(raw && (raw.name || raw.item || raw.displayName)) || '';
      }
    } catch (_) { byName = ''; }
    if (byName) return byName;
    var sub = raw && raw.subcategory;
    var tokens = Array.isArray(sub) ? sub : String(sub == null ? '' : sub).split(';');
    for (var i = 0; i < tokens.length; i++) {
      var tail = String(tokens[i] == null ? '' : tokens[i]).split('>').pop().trim().toLowerCase();
      if (tail === 'head') return 'Head';
      if (tail === 'neck') return 'Neck';
    }
    return 'Head';
  }

  // The cell-key suffix a split column needs: the two accessory columns share
  // one layer key, and `data-gop-cell` / the "+N more" expansion state are
  // keyed by that string, so without the sub they would collapse into one.
  function _colKeySuffix(col) {
    return (col && col.splitBySub && col.sub) ? (':' + col.sub) : '';
  }

  // Is this chip drawn in THIS column? True for every column that owns its
  // whole layer; for a role split across filing subs, only the chip filed under
  // the column's own sub. Mapped closet rows carry `filingSub`; catalog
  // suggestions do not, so they are answered from their name by the same
  // taxonomy rule.
  function _chipInColumn(item, col) {
    if (!col || !col.splitBySub) return true;
    var sub = item && item.filingSub;
    if (!sub) {
      var catKey = (item && item.category) || 'Clothing';
      sub = _filingSubFor(item, catKey, col.key);
    }
    return sub === col.sub;
  }

  function _wtLabel(raw) {
    return GK ? GK.wtLabel(raw) : '';
  }

  function _wtNum(item) {
    return GK ? GK.wtNum(item) : Number(item && item.weightNum) || 0;
  }

  function _idFor(name) {
    if (!_idByName[name]) _idByName[name] = ++_uidCounter;
    return _idByName[name];
  }

  function _safeGearImageUrl(raw) {
    var value = raw && (raw.imgUrl || raw.imageUrl || raw.photoUrl || raw.image || raw.photo);
    if (typeof value !== 'string') return '';
    value = value.trim();
    return /^https?:\/\//i.test(value) ? value : '';
  }

  function _detectedGearEmoji(raw) {
    if (!raw) return '';
    if (raw.emoji) return String(raw.emoji);
    if (raw.icon) return String(raw.icon);
    try {
      if (typeof window !== 'undefined' && typeof window.globalGetGearIcon === 'function') {
        return String(window.globalGetGearIcon(raw.name || raw.item || raw.displayName || '', raw.category || '') || '');
      }
    } catch (_) { }
    return '';
  }

  // Map the real closet into the mockup item model per category.
  function _mapCloset() {
    _ownedNameIndex = null;
    for (var c = 0; c < TAXONOMY.ORDER.length; c++) CATS[TAXONOMY.ORDER[c]].items = [];
    var items = _readClosetItems();
    for (var i = 0; i < items.length; i++) {
      var raw = items[i];
      var name = String(raw.name || raw.item || raw.displayName || '').trim();
      if (!name) continue;
      var catKey = _catKeyFor(raw);
      var layer = _layerFor(raw, catKey);
      if (!layer) continue;
      // THE shared axes reader (`GearKit.itemAxes`) — it prefers an item's
      // stored `temp`/`act` arrays over the bestFor strings exactly as the Gear
      // Pack's matcher does, so one item cannot be rated differently here.
      var rawAxes = (GK && typeof GK.itemAxes === 'function') ? GK.itemAxes(raw) : null;
      var temps = (rawAxes ? rawAxes.temps : _splitMulti(raw.bestForTemp)).map(_normTempKey);
      if (!temps.length) temps = ['any'];
      var acts = (rawAxes ? rawAxes.acts : _splitMulti(raw.bestForActivity)).map(_normActivityId);
      if (!acts.length) acts = ['any'];
      var mapped = {
        id: _idFor(name),
        name: name,
        category: catKey,
        raw: raw,
        layer: layer,
        // Which filing sub inside a shared role this row belongs to (only the
        // Clothing accessory role has more than one); see `_chipInColumn`.
        filingSub: _filingSubFor(raw, catKey, layer),
        wt: _wtLabel(raw),
        weightNum: raw.weight != null ? Number(raw.weight) : 0,
        temp: temps,
        act: acts,
        icon: (LAYER_COLS[layer] || NO_ENTRY).ico || '',
        photo: _safeGearImageUrl(raw),
        emoji: _detectedGearEmoji(raw),
        brand: String(raw.brand || ''),
        cold: false,
        isBackpack: raw.isBackpack === true,
        capacityL: raw.capacityL != null && !isNaN(Number(raw.capacityL)) ? Number(raw.capacityL) : null,
        comfortWeightG: raw.comfortWeightG != null && !isNaN(Number(raw.comfortWeightG)) ? Number(raw.comfortWeightG) : null
      };
      CATS[catKey].items.push(mapped);
    }
  }

  // ═══ Catalog vs closet identity ════════════════════════════════════════
  // A catalog suggestion that names an item the user already OWNS must never
  // be offered with the purple NOT-IN-CLOSET badge: that is the reported bug
  // where an owned "Sleep Mask / Earplugs" chip sat in the pinned Any row while
  // every temperature row still recommended the same product as a purchase
  // (the cell deliberately hides any-temp owned items from normal rows, so the
  // owned copy and the catalog copy were never compared).
  // Identity is the canonical gear name key — GearLogicCore.gearNameKey
  // (lowercase, drop every non-alphanumeric) — mirrored here because this panel
  // stays inside the legacy window boundary and cannot import the service.
  // Matching is EXACT after folding (no fuzzy synonyms/stems) and scoped to
  // the category being rendered: the same product name in another category is
  // not this item.
  function _nameKey(name) {
    return String(name == null ? '' : name).toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  var _EMPTY_NAME_SET = {};
  // { [catKey]: { [nameKey]: true } }, built lazily from CATS and dropped
  // whenever the closet is re-mapped (CATS is only rewritten there).
  var _ownedNameIndex = null;
  function _ownedNames(catKey) {
    if (!_ownedNameIndex) {
      _ownedNameIndex = {};
      // Catalogue aliases are collected while the buckets are built and applied
      // afterwards: an alias lands in the CATALOGUE's category bucket, which
      // may not exist yet at the moment the owned row is walked.
      var aliases = [];
      for (var c = 0; c < TAXONOMY.ORDER.length; c++) {
        var key = TAXONOMY.ORDER[c];
        var bucket = CATS[key] && CATS[key].items;
        if (!bucket) continue;
        var set = {};
        for (var i = 0; i < bucket.length; i++) {
          var nk = _nameKey(bucket[i].name);
          if (nk) set[nk] = true;
          // A row imported under the reader's language ('Botines para perro')
          // IS the catalogue row 'Dog Booties'. Without its catalogue key the
          // suggestion that names that product looks UNOWNED, so a Spanish
          // starter closet was handed every one of its own items back as a
          // purchase recommendation marked NOT IN CLOSET.
          if (GK && typeof GK.catalogEntryForName === 'function') {
            var hit = GK.catalogEntryForName(bucket[i].name, { prefix: true });
            if (hit && hit.catKey && hit.entry) {
              var aliasKey = _nameKey(hit.entry.name);
              if (aliasKey) aliases.push([hit.catKey, aliasKey]);
            }
          }
        }
        _ownedNameIndex[key] = set;
      }
      for (var a = 0; a < aliases.length; a++) {
        var target = _ownedNameIndex[aliases[a][0]];
        if (target) target[aliases[a][1]] = true;
      }
    }
    return _ownedNameIndex[catKey] || _EMPTY_NAME_SET;
  }

  // Drop catalog entries the closet already answers for, so the matrix, the
  // column counts, the kit/compact rows, the pack summary and the assign /
  // swap drawer cannot disagree about what is missing. (The drawer always
  // renders for an empty cell — id -1 — so its closet candidate list still
  // carries the owned item; nothing is stranded by dropping the catalog twin.)
  function _dropOwnedSugs(catKey, list) {
    var owned = _ownedNames(catKey);
    var out = [];
    for (var i = 0; i < list.length; i++) if (owned[_nameKey(list[i].name)] !== true) out.push(list[i]);
    return out;
  }

  // The ONE seam for catalogue suggestions. It used to hold the "Suggest gear I
  // don't own" option; that option is RETIRED and always ON (user request
  // 2026-12-10: "hide this. and leave it always ON") — turning it off emptied
  // columns the trip itself requires, so a reader with an empty closet saw no
  // Sleep Top or Bottom at all. The seam stays: every surface that offers gear
  // the closet does not have asks it here, so a future rule has one place to
  // live instead of six.
  function _sugsFor(list) {
    return list || [];
  }

  // ═══ Cross-category reuse: Clothing → Sleep ═════════════════════════════
  // You sleep in your hiking clothes (user request): when the Sleep category
  // has no direct item for a layer, matching Clothing body-wear is offered as
  // a reuse fill. Curated pair table — NOT blanket layer-key equality: a rain
  // shell (shell) is never a sleep top, and gloves/socks/shoes have no Sleep
  // counterpart. Clothing layer → Sleep layers it can serve as.
  var SLEEP_REUSE_FROM = {};
  (function _buildSleepReuse() {
    var pairs = { bottom: ['bottom'], active: ['top'], static: ['top'], acc: ['acc'] };
    for (var cl in pairs) {
      for (var i = 0; i < pairs[cl].length; i++) {
        (SLEEP_REUSE_FROM[pairs[cl][i]] = SLEEP_REUSE_FROM[pairs[cl][i]] || []).push(cl);
      }
    }
  })();

  // Clothing items that could serve as this Sleep layer — temp-compatible
  // with the cell band (Sleep is activity-independent, so temp is the only
  // gate). `pool` is the (search-filtered) Clothing item list; defaults to
  // the full Clothing bucket. Shared by the matrix cells, compact rows, and
  // the pack summary so all three surfaces agree.
  function _sleepReuseCandidates(catKey, layer, tempKey, pool) {
    if (catKey !== 'Sleep') return [];
    var fromLayers = SLEEP_REUSE_FROM[layer] || [];
    if (!fromLayers.length) return [];
    var clothing = pool || (CATS['Clothing'] && CATS['Clothing'].items) || [];
    var out = [];
    for (var i = 0; i < clothing.length; i++) {
      var it = clothing[i];
      if (fromLayers.indexOf(it.layer) === -1) continue;
      if (it.temp.indexOf('any') !== -1 || it.temp.indexOf(tempKey) !== -1) out.push(it);
    }
    return out;
  }

  // Human label for a Sleep layer key (chip tooltip copy): Bottom / Top /
  // Accessories — the Sleep column labels, not the Clothing ones. LAYER_COLS
  // is keyed by subcategory label ('Bottoms'), not layer key ('bottom'), so
  // the map is explicit.
  function _sleepLayerLabel(layer) {
    var labels = { bottom: 'Bottom', top: 'Top', acc: 'Accessories' };
    return labels[layer] || layer;
  }

  // ═══ Coverage model ═════════════════════════════════════════════════════
  // "Covered" = the essential layers for the category are present at that
  // temperature × activity. The required set scales with cold: a warm trip
  // needs a light base, freezing needs the full layering system. anyOf
  // groups count as covered if any member matches. Coverage is always per
  // (category, temperature, activity).
  function _isKit(catKey) { return GK ? GK.isKit(catKey) : false; }

  // Does this category actually USE the temperature axis?
  //
  // A kit category (Backpack, Essentials, Other, ...) is projected as a flat
  // role list, which is right while every item in it is rated `any`: there is no
  // band difference for the list to hide. The moment one item carries a band
  // rating, the flat list paints a 25 degC-rated pack and an all-band pack the
  // same way, and the reader cannot see the difference the rating exists to
  // express (user report: "if detecting that there are items that got different
  // temp to ANY, we then need to show the matrix view, as that one has the
  // temperature groupings"). So the category's own data decides the view.
  function _kitUsesTempAxis(catKey) {
    var cat = CATS[catKey];
    if (!cat || !cat.items || !cat.items.length) return false;
    for (var i = 0; i < cat.items.length; i++) {
      var temp = cat.items[i] && cat.items[i].temp;
      if (!temp || typeof temp.indexOf !== 'function') continue;
      for (var j = 0; j < temp.length; j++) {
        if (temp[j] && temp[j] !== 'any') return true;
      }
    }
    return false;
  }

  // Coverage model — shared with the Gear Pack (GearKit). The weather and
  // trip-shape adjustments are applied by the ENGINE (requiredLayersForMode);
  // nothing re-derives them here.
  var LAYER_SETS = GK ? GK.LAYER_SETS : {};

  // One-time marker for the missing-engine branch in `_requiredLayers`, so a
  // broken GearKit load is loud exactly once instead of silently degrading on
  // every cell of the matrix.
  var _warnedNoEngine = false;

  var STATE_MARK = { covered: '✓', partial: '~', gap: '✗', any: '✳' };
  var STATE_LABEL = { covered: 'covered', partial: 'partial', gap: 'no gear', any: 'not band-specific' };

  // Inline background declaration for a chip's temperature micro-bar — the
  // colors come ONLY from GearKit's canonical TEMPS palette (tempGradient),
  // never a parallel hex set in CSS. Compact degrade: same canonical colors.
  function _tempBarStyle(tempArr) {
    if (GK && typeof GK.tempGradient === 'function') return GK.tempGradient(tempArr);
    if (!tempArr || tempArr.indexOf('any') !== -1 || tempArr.length > 3) {
      return 'background:linear-gradient(90deg,#fca5a5,#c4b5fd,#67e8f9,#fcd34d);';
    }
    var cold = tempArr.indexOf('lt0') !== -1 || tempArr.indexOf('range0_2') !== -1 || tempArr.indexOf('range2_5') !== -1;
    if (cold) return 'background:linear-gradient(90deg,#fca5a5,#c4b5fd);';
    var mild = tempArr.indexOf('range5_8') !== -1 || tempArr.indexOf('range8_12') !== -1;
    if (mild) return 'background:#67e8f9;';
    return 'background:#fcd34d;';
  }

  // Is the scenario GRADING the matrix? `_simEnabled` is the drawer's
  // existence + remembered scenario; a collapsed cockpit parks it (see
  // `_simCollapsed`). Every filtering/derivation seam reads THIS, while the
  // drawer render reads the two raw flags.
  function _simActive() { return _simEnabled && !_simCollapsed; }

  // Trip SHAPE for the strategy seam. The simulator's own trip style is the
  // only place the panel can know it (a planning tool has no trip), and it is
  // ALSO the answer with the drawer parked: closing the simulator resets the
  // scenario to an OVERNIGHT trip (`_resetSimScenario`), so the closed table is
  // no longer a day hike by default — it projects the night out the panel
  // simulates, which is what puts the 45–65 L pack, the headlamp, the static
  // layer and the pet's bed in front of a user who has the simulator off (user
  // request 2026-12-02: "when the live simulator is off we simulate overnight
  // and companion coming"). 'multi' spends nights too, so it is the overnight
  // shape.
  function _simShape() {
    return _simTripStyle === 'day' ? 'day' : 'overnight';
  }

  // The trip style the panel is actually REASONING ABOUT. It used to answer a
  // DAY FASTPACK whenever the simulator was off, on the argument that a tool
  // with no live scenario has no trip — which made the state the panel spends
  // most of its life in the NARROWEST answer in the app: the ladder dropped the
  // headlamp and the kitchen, the pack rollup dropped every overnight role, and
  // the tables beside them were simultaneously being asked to list the whole
  // catalogue. Closing the simulator now leaves an OVERNIGHT scenario with the
  // companion coming (`_resetSimScenario`), so the parked panel plans the night
  // out it simulates. Every surface that DERIVES a pack reads this; only the
  // drawer control that SETS the style reads the raw value.
  function _tripStyle() {
    return _simTripStyle;
  }

  // CLOSING THE SIMULATOR LEAVES NO SCENARIO BEHIND (user request). The
  // weather, sun, trip-style, activity and companion controls all live inside
  // the drawer, and the drawer only opens while the simulator is on — so a
  // stored scenario could only ever reappear as a surprise on the next open
  // (reopen the optimizer tomorrow and it was still raining, still high-UV,
  // still on a trip style nobody re-chose). Closing ends that scenario, so
  // those inputs return to the panel's own defaults; the temperature is NOT
  // reset, because it is the band the closed table still projects. THE DEFAULTS
  // ARE THE OVERNIGHT TRIP WITH THE COMPANION COMING: that is what the parked
  // panel simulates, so the closed tables keep listing the overnight roles
  // (user request 2026-12-02). Callers must `_saveState()` after this so the
  // reset survives a reload.
  function _resetSimScenario() {
    _simWeather = 'clear';
    _simUvi = null;
    _simTripStyle = 'overnight';
    _activeAct = 'all';
    // The COMPANION axis is part of the scenario too: a parked simulator
    // simulates the overnight trip WITH the companion (`_catInShape(_, true)`
    // reads this for the pack, its weight and its gaps), so "solo" cannot be
    // the answer a closed drawer keeps handing to the tables (user request
    // 2026-12-02).
    _companionComing = true;
  }

  // Does this catalog entry belong to the simulated trip at all? A `shapes`
  // entry (the static layer a night out carries) is invisible to a day trip.
  // Canonical rule lives in GearKit; mirrored here only for the degraded
  // no-GearKit path and for the surfaces that read the raw SUGGEST table.
  function _shapeOk(sug) {
    if (GK && typeof GK.suggestMatchesShape === 'function') return GK.suggestMatchesShape(sug, _simShape());
    if (!sug || !sug.shapes || !sug.shapes.length) return true;
    return sug.shapes.indexOf(_simShape()) !== -1;
  }

  // The catalog lookup's OPTIONS, in one place. WITH the simulator on, the
  // panel is projecting a real trip, so the engine's category-level shape
  // gate applies (a day trip has no Sleep/Shelter picks — `suggestFor` owns
  // that verdict). With it off, every CATEGORY stays listed: the rail offers
  // them and a rail that hid a category its own matrix still renders would be
  // the one surface lying.
  //
  // What this opt-out is NOT is an exemption from the shape's per-ROLE trim.
  // The parked panel is an overnight trip now (`_tripStyle()`), and overnight
  // declares no trim — but the opt-out still has to be stated, because a user
  // can park the simulator on a DAY style and the catalogue must then keep
  // listing the categories the matrix still draws while the day trim keeps
  // dropping the roles that trip does not carry (user: "if its a day fastpac
  // we don't really need to cook"). The engine's `completeCatalog` escape
  // hatch is per-LAYER, not per-category, so "every category, the shape's own
  // roles" has to be asked for here, by name.
  function _catalogOpts() {
    return _simActive() ? null : { completeCatalog: true };
  }

  function _requiredLayers(catKey, tempKey, actKey) {
    // Requirement spec — the ENGINE owns this answer, whole. The same canonical
    // function the Gear Pack's missing-mandatory detection calls (GearKit
    // requiredLayersForMode with the same normalized weather token), so both
    // surfaces flag the SAME required layers — weather overrides and trip-shape
    // adds included. Previously each surface hand-rolled its own override with
    // subtly different triggers.
    if (GK && typeof GK.requiredLayersForMode === 'function') {
      // The trip's SHAPE and ACTIVITY travel with the requirement, because the
      // day shape's kitchen trim is the one role that depends on both: a day
      // hiker still boils water at the trailhead, a day run does not.
      //
      // The GENERIC trip is HIKING, not 'any' — the pack's documented default
      // (`GearPackCore:2778-2779`: "the catalog cannot mix cycling + trail
      // picks on a generic trip"). This used to answer 'any' while the panel's
      // own pack projection (`_simWeightTotals`, the strategy compare, the
      // weight totals, the clipboard export) answered 'hiking', so one panel
      // planned the same trip two ways — and 'any' matches every catalog row
      // on the activity axis, which is the cycling + trail mix the checklist
      // deliberately refuses.
      //
      // The shape is passed UNCONDITIONALLY. It used to be `null` with the
      // simulator off, on the reasoning that "no trip to project" means no
      // per-role trim — but the panel had already decided the trip IS a day
      // fastpack everywhere else, so the ladder was the one surface still
      // answering for a night out. A checklist that lists a kitchen the
      // weight rollup has not packed is the two answers, not one.
      // A ROW has its own activity when the matrix shows all activities: the
      // generic hiking default is only for a surface that has no row activity.
      // Without this an Essentials row asked for hiking (poles required) even
      // on Walking / Cycling / Running, painting Poles MISSING in all three.
      var rowAct = (actKey && actKey !== 'any' && actKey !== 'all') ? actKey : '';
      var act = rowAct || (_activeAct === 'all' ? 'hiking' : _activeAct);
      // The STRUCTURED forecast, not the token: `requiredLayersForBand` reads
      // the magnitude for the severity-gated roles (the pack liner at critical
      // precipitation), and a bare 'rain' carries none. The SAME input the
      // catalog is handed below, so the requirement and the advice cannot
      // disagree about how bad the weather is. The UV reading is its own axis
      // and travels to the CATALOG (the sun-gated sunglasses row) — it adds no
      // required layer, because eyewear is Clothing > Head.
      return GK.requiredLayersForMode(catKey, tempKey, _simWeatherInput(), _mode,
        _simShape(), act);
    }
    if (GK && typeof GK.requiredLayersForBand === 'function') {
      return GK.requiredLayersForBand(catKey, tempKey, _simWeatherInput(), _simUvi);
    }
    // No engine at all (a broken GearKit module load, not a supported mode):
    // claim NOTHING rather than mirror the fixture's weather + shape tables
    // here. That mirror was a second implementation of a declared table which
    // no harness could pin — the panel captures GK at module scope, so the
    // branch was unreachable and untestable, i.e. free to drift silently. An
    // empty spec states ignorance, which every caller already renders as "no
    // requirement"; a mirrored table states a ladder nobody can verify.
    if (!_warnedNoEngine) {
      _warnedNoEngine = true;
      console.warn('[GearOptimizer] GearKit unavailable — requirement sets are empty for every band.');
    }
    return { req: [], anyOf: [] };
  }

  // ═══ WHY the scenario asks for more than the temperature does ═══
  //
  // The requirement ladder is NOT a function of temperature alone: the WEATHER
  // and the TRIP SHAPE stack layers on top of it (a waterproof shell for
  // rain/snow, a windbreaker for wind, the static layer a night out carries,
  // sleep layers and a groundsheet). `requiredLayersForMode` already attributes
  // every required layer to the trigger that required it — 'base' | 'temp' |
  // 'weather' | 'shape' — and NOTHING rendered that attribution, so a warm +
  // rainy scenario put a shell in the matrix with no visible reason for it
  // (user report: "we are recommending some extra piece of clothing and the
  // user does not know why").
  //
  // ONE resolver, TWO consumers: the readiness summary names the triggers and
  // carries the whole layer list in its tooltip, and every matrix cell whose
  // OWN layer carries a non-temperature reason says the same thing locally.
  // Neither re-guesses which weather token produced which layer — `reasons` IS
  // the engine's answer, and `_simWeather` / `_simShape()` / `_mode` are the
  // only state it was computed from, so the note cannot drift from the
  // requirements it explains.
  //
  // Deliberately NOT gated on `_simEnabled`: the engine still applies the
  // stored weather when the simulator is off, and the parked shape is the
  // overnight trip the closed drawer simulates, so a checklist view over that
  // scenario needs the same explanation the live drawer does. Gating on the
  // simulator would hide a real requirement the matrix is already drawing.
  //
  // The glyphs are the panel's OWN weather/trip-style icons (see the pill maps
  // in `_renderSimulatorDrawer`) — the note must not invent a second icon set
  // for a condition the picker already draws.
  function _extraWeatherMeta() {
    // The LADDER's token explains the layer, so the note names that trigger:
    // a downpour is rain, a gale is wind, and a storm is rain (the engine's
    // own precedence) — the same token the requirement spec was computed
    // with, so the note cannot claim a trigger the ladder never used.
    var wxToken = _simWeatherToken();
    if (wxToken === 'rain') return { ico: '🌧️', key: 'panel.gearOptimizer.extraTriggerRain', fallback: 'Rain' };
    if (wxToken === 'snow') return { ico: '❄️', key: 'panel.gearOptimizer.extraTriggerSnow', fallback: 'Snow' };
    if (wxToken === 'wind') return { ico: '💨', key: 'panel.gearOptimizer.extraTriggerWind', fallback: 'Wind' };
    // 'clear' is the only token that adds no weather layer. An unknown token
    // claims nothing either — state ignorance rather than guess a trigger.
    return null;
  }

  function _extraShapeMeta() {
    // The shape trigger only exists for a night out — a day trip claims
    // nothing. The PARKED panel is an overnight trip too (`_resetSimScenario`),
    // so a layer the shape asked for is explained with the simulator off as
    // well. (Ultralight is exempt in the engine itself — see
    // requiredLayersForMode — so a mode that drops the layer drops the note.)
    if (_simShape() !== 'overnight') return null;
    return { ico: '⛺', key: 'panel.gearOptimizer.extraTriggerOvernight', fallback: 'Overnight' };
  }

  // The layer's own human name, from the ENGINE (`layerLabel`), so the note
  // calls Sleep's `bottom` "Sleep Bottom" and Clothing's "Bottom" — the one key
  // that means two things is disambiguated by its category, not by a second
  // label table here.
  function _extraLayerLabel(layer, catKey) {
    if (GK && typeof GK.layerLabel === 'function') return GK.layerLabel(layer, catKey);
    return layer;
  }

  // Every scenario-added layer for ONE band, grouped by the trigger that added
  // it. Walks the whole taxonomy because a night out also adds Sleep layers and
  // a groundsheet — the note is about the PLAN, not only the clothing column.
  // Returns `[]` when the scenario adds nothing, which is what keeps the line
  // (and every cell icon) out of the markup for a plain temperature kit.
  function _scenarioExtraTriggers(tempKey) {
    if (!GK) return [];
    var buckets = [
      { reason: 'weather', meta: _extraWeatherMeta(), layers: [] },
      { reason: 'shape', meta: _extraShapeMeta(), layers: [] }
    ];
    var order = TAXONOMY.ORDER;
    for (var c = 0; c < order.length; c++) {
      var catKey = order[c];
      var reasons = _requiredLayers(catKey, tempKey).reasons;
      if (!reasons) continue;
      for (var b = 0; b < buckets.length; b++) {
        if (!buckets[b].meta) continue;
        for (var lk in reasons) {
          if (!Object.prototype.hasOwnProperty.call(reasons, lk)) continue;
          if (reasons[lk] !== buckets[b].reason) continue;
          buckets[b].layers.push({ layer: lk, cat: catKey, label: _extraLayerLabel(lk, catKey) });
        }
      }
    }
    // A trip style also decides WHICH CATEGORIES the trip has at all, and the
    // per-layer reasons above can only speak for roles a category's ladder
    // states. A Day Fastpack has no Sleep and no Shelter, so neither their base
    // roles (pad, bag, stakes) nor the tent/tarp/bivy choice carries a reason —
    // and the note answered "Overnight" with a groundsheet and no tent (user
    // report: "if overnight . where is the tent ?"). Any category the DAY shape
    // excludes and this shape keeps belongs to the shape bucket with everything
    // its ladder asks for at this band.
    var shapeBucket = buckets[1];
    if (shapeBucket.meta) {
      var seen = {};
      for (var s = 0; s < shapeBucket.layers.length; s++) {
        seen[shapeBucket.layers[s].cat + '|' + shapeBucket.layers[s].layer] = true;
      }
      for (var sc = 0; sc < order.length; sc++) {
        var scat = order[sc];
        var kept = GK && typeof GK.categoryInShape === 'function'
          ? !!GK.categoryInShape(scat, _simShape()) : true;
        var inDay = GK && typeof GK.categoryInShape === 'function'
          ? !!GK.categoryInShape(scat, 'day') : true;
        if (!kept || inDay) continue;
        var spec = _requiredLayers(scat, tempKey);
        var reqs = (spec && spec.req) || [];
        for (var rq = 0; rq < reqs.length; rq++) {
          if (seen[scat + '|' + reqs[rq]]) continue;
          seen[scat + '|' + reqs[rq]] = true;
          shapeBucket.layers.push({ layer: reqs[rq], cat: scat, label: _extraLayerLabel(reqs[rq], scat) });
        }
        // An alternative group is ONE answer (tent / tarp / bivy), so it is
        // listed as one choice rather than as three layers the trip needs.
        var groups = (spec && spec.anyOf) || [];
        for (var g = 0; g < groups.length; g++) {
          var grp = groups[g];
          if (!grp || !grp.length) continue;
          var gkey = scat + '|' + grp.join('+');
          if (seen[gkey]) continue;
          seen[gkey] = true;
          shapeBucket.layers.push({
            layer: grp[0], anyOf: grp.slice(), cat: scat,
            label: grp.map(function (ly) { return _extraLayerLabel(ly, scat); }).join(' / ')
          });
        }
      }
    }
    var out = [];
    for (var i = 0; i < buckets.length; i++) {
      var bk = buckets[i];
      if (!bk.meta || !bk.layers.length) continue;
      out.push({
        key: bk.reason, ico: bk.meta.ico, label: _t(bk.meta.key, bk.meta.fallback),
        reason: bk.reason, layers: bk.layers
      });
    }
    return out;
  }

  // ONE descriptor per trip style — icon, label and the sentence that says what
  // the style plans. TWO readers: the style picker renders the descriptor, and
  // so does the "not planned for a {style}" line, so the card cannot explain a
  // style differently from the control that chooses it. It is a FUNCTION (not a
  // module-level literal) because the two readers live in different render
  // functions and the dictionary must be read per render, not frozen at load.
  function _styleMeta() {
    return {
      overnight: {
        ico: '⛺',
        label: _t('panel.gearOptimizer.styleOvernight', 'Overnight'),
        desc: _t('panel.gearOptimizer.styleDescOvernight', 'Standard pack — sleep & shelter included')
      },
      day: {
        ico: '🎒',
        label: _t('panel.gearOptimizer.styleDay', 'Day Fastpack'),
        desc: _t('panel.gearOptimizer.styleDescDay', 'No sleep/shelter or kitchen — water kit included')
      },
      multi: {
        ico: '🏔️',
        label: _t('panel.gearOptimizer.styleMulti', 'Multi-Day Trek'),
        desc: _t('panel.gearOptimizer.styleDescMulti', 'Extra food & fuel for longer routes')
      }
    };
  }

  // WHAT THE TRIP STYLE LEAVES OUT — the mirror of `_scenarioExtraTriggers`.
  //
  // That resolver answers "what does this scenario ADD"; this one answers "what
  // does the trip STYLE take away", which the card used to be silent about: a
  // Day Fastpack read "All required layers covered" directly above a rail that
  // had quietly dropped Sleep and Shelter, and a user could not tell the
  // difference between a category the app does not plan and one it forgot.
  //
  // THE ENGINE OWNS THE LIST, both halves of it:
  //   · WHICH categories are gone is `categoryInShape` — the same call
  //     `_catInShape` hides a rail tab with, so a category can never be offered
  //     in one place and reported as hidden in another;
  //   · WHICH roles a KEPT category loses is `shapeTrimmedLayers` — the day
  //     kitchen keeps its tab and drops its stove, so no tab can ever state it.
  // A panel-side "day = no sleep/shelter" table would ignore both and pass
  // every assertion that follows.
  function _styleHiddenList(shape) {
    if (!GK || !shape) return [];
    var out = [];
    var order = TAXONOMY.ORDER;
    for (var c = 0; c < order.length; c++) {
      var catKey = order[c];
      var inShape = false;
      try {
        inShape = typeof GK.categoryInShape === 'function' ? !!GK.categoryInShape(catKey, shape) : true;
      } catch (_) { inShape = true; }
      if (!inShape) {
        var cat = CATS[catKey];
        // Hidden categories are "not planned for this style" — the same 🚫 the
        // trimmed-role pills already carry, so a whole category dropped by the
        // style (Sleep / Shelter on a Day Fastpack) reads as excluded rather
        // than as its own category icon (user report: the 🚫 was missing on
        // the shelter and sleep pills).
        out.push({ kind: 'category', key: catKey, label: (cat && cat.label) || catKey, ico: '🚫' });
        continue;
      }
      // A category the style KEEPS can still lose roles, and those are the half
      // no tab can show.
      var trimmed = [];
      try {
        trimmed = typeof GK.shapeTrimmedLayers === 'function' ? (GK.shapeTrimmedLayers(shape, catKey) || []) : [];
      } catch (_) { trimmed = []; }
      for (var t = 0; t < trimmed.length; t++) {
        var token = trimmed[t];
        var roleLabel = (GK && typeof GK.layerLabel === 'function') ? GK.layerLabel(token, catKey) : token;
        out.push({ kind: 'role', key: catKey + '/' + token, cat: catKey, label: roleLabel, ico: '🚫' });
      }
    }
    return out;
  }

  // The cell-local half of the same answer: one small control that names the
  // trigger responsible for THIS layer, so the user never has to widen the
  // search from a matrix cell back up to the summary to learn why a shell is
  // required at 25 °C.
  //
  // OWNERSHIP mirrors `.cell-req-indicator` exactly (see its CSS block): a
  // DIRECT CHILD of `.gop-cell`, a SIBLING of `.gop-cell-chips`, absolutely
  // positioned. It is a `<button>`, not the indicator's `<span>`, because a
  // tooltip the keyboard cannot reach is not an explanation — a11y baseline
  // (accessible name + focus-visible) over a decorative glyph.
  // The mark itself, ONCE. The cell control and the legend swatch both render
  // this, so the key in the legend is the same glyph the matrix uses rather
  // than a second drawing that can drift from it.
  function _whyIconSvg() {
    return '<svg viewBox="0 0 14 14" aria-hidden="true">' +
      '<circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" stroke-width="1.3"/>' +
      '<path d="M7 6.3v3.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
      '<circle cx="7" cy="4.3" r="0.8" fill="currentColor"/></svg>';
  }

  function _cellWhyIcon(reason) {
    var meta = reason === 'weather' ? _extraWeatherMeta() : reason === 'shape' ? _extraShapeMeta() : null;
    // 'optional' is a MODE's just-in-case layer (Recommended's hot-band
    // windbreaker), so it has no trigger icon to borrow — the whole point of the
    // note is that the temperature did not ask for it, the mode offered it, and
    // that is a DIFFERENT sentence from the weather and shape ones. Without a case
    // here the layer would appear in the plan with no explanation at all, which is
    // the silent half of the same defect this note exists to prevent.
    if (reason === 'optional') {
      var optWhy = _t('panel.gearOptimizer.extraCellWhyOptional',
        'Extra layer: a just-in-case layer for these temperatures.');
      return '<button type="button" class="cell-why-icon" data-gop-why="optional"' +
        ' aria-label="' + _escAttr(optWhy) + '" title="' + _escAttr(optWhy) + '">' + _whyIconSvg() + '</button>';
    }
    if (!meta) return '';
    var label = _t(meta.key, meta.fallback);
    var why = reason === 'weather'
      ? _t('panel.gearOptimizer.extraCellWhy', 'Extra layer: added by the {trigger} scenario, not by the temperature.').replace('{trigger}', label)
      : _t('panel.gearOptimizer.extraCellWhyShape', 'Extra layer: added by the {trigger} trip style.').replace('{trigger}', label);
    return '<button type="button" class="cell-why-icon" data-gop-why="' + reason + '"' +
      ' aria-label="' + _escAttr(why) + '" title="' + _escAttr(why) + '">' + _whyIconSvg() + '</button>';
  }

  function _matches(item, tempKey, actKey) {
    // Shared best-for matcher (GearKit) — same engine the Gear Pack uses.
    return GK ? GK.matchForBandActivity(item, tempKey, actKey)
      : (item.temp.indexOf('any') !== -1 || item.temp.indexOf(tempKey) !== -1)
        && (actKey === 'any' || item.act.indexOf('any') !== -1 || item.act.indexOf(actKey) !== -1);
  }

  function _matchesSug(s, tempKey, actKey) {
    return GK ? GK.matchForBandActivity(s, tempKey, actKey) : _matches(s, tempKey, actKey);
  }

  // Ultralight's temperature reach: at most ONE band away from the trip band
  // (either colder or warmer). A 9–12 °C item is an acceptable ⚠ stretch for a
  // 5–8 °C trip; a 13–16 / 17–20 / 21 °C+ item on a ≤−5 °C trip is not — that
  // is the wrong gear, not a light pick (user request 2026-12-16). The engine
  // owns the distance table (`GearKit.withinBandReach`); the local fallback
  // only exists for a GearKit-less harness.
  var _BAND_REACH_ORDER = ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'];
  var _BAND_REACH_ALIAS = {
    range_lt0: 'lt0', range_gt18: 'gt18', cold: 'lt0', cool: 'range0_2',
    moderate: 'range5_8', mild: 'range8_12', warm: 'range15_18', hot: 'gt18'
  };
  function _tempWithinBandReach(item, tempKey) {
    if (GK && typeof GK.withinBandReach === 'function') return GK.withinBandReach(item, tempKey, 1);
    var cellKey = _BAND_REACH_ALIAS[tempKey] || tempKey;
    var cellIdx = _BAND_REACH_ORDER.indexOf(cellKey);
    if (cellIdx === -1) return true;
    var temps = item && Array.isArray(item.temp) ? item.temp : [];
    if (!temps.length) {
      temps = String(item && item.bestForTemp != null ? item.bestForTemp : 'any')
        .split(/[;|]/).map(function (x) { return x.trim(); }).filter(Boolean);
    }
    if (!temps.length) return true;
    for (var i = 0; i < temps.length; i++) {
      var k = String(temps[i] || '').trim().toLowerCase();
      k = _BAND_REACH_ALIAS[k] || k;
      if (k === 'any') return true;
      var idx = _BAND_REACH_ORDER.indexOf(k);
      if (idx !== -1 && Math.abs(idx - cellIdx) <= 1) return true;
    }
    return false;
  }

  // WHY a pick is risky, per axis. `_matches` answers a boolean, and every
  // surface that explained a risky pick through it told the user the SAME
  // story: "rated for warmer temperatures". That is not always the reason — a
  // Cycling Cap reused for a hike fails the identical boolean while having
  // nothing to do with temperature, so the tooltip named a problem the item
  // did not have and stayed silent about the one it did (user report, on a
  // cell whose column was a covered temperature).
  //
  // The engine owns the two verdicts (`GearKit.matchAxes`); this only NAMES
  // them, so the copy cannot disagree with the matcher that produced the ⚠.
  // Returns 'temp' | 'activity' | 'both' | '' (no risk).
  function _riskAxes(item, tempKey, actKey) {
    if (!item) return '';
    var ax = GK && typeof GK.matchAxes === 'function'
      ? GK.matchAxes(item, tempKey, actKey)
      : (function () {
        var t = _matches(item, tempKey, 'any');
        var a = _matches(item, 'any', actKey);
        return { temp: t, act: a, covers: t && a };
      })();
    if (ax.covers) return '';
    if (!ax.temp && !ax.act) return 'both';
    // 'both' is not reachable from any caller TODAY, and that is checked, not
    // assumed: `cellCands` admits on the ACTIVITY, ultralight `reuse` and
    // `xReuse` admit on the TEMPERATURE, and `sugs` are filtered by a match
    // that already covers both — so every item handed here passed at least
    // one axis. The branch stays because collapsing it to 'temp' is the
    // original defect: a decomposition that cannot say "both" will name
    // whichever axis it checks first, which is how a warm-rated item got
    // blamed for temperature and a wrong-activity item for warmth. `matchAxes`
    // is the unit-tested owner of the three verdicts.
    // The temp axis PASSES but the pair fails → the activity is the mismatch.
    // Inverting this is the whole bug: naming the axis that passed is what
    // produced a "rated for warmer temperatures" tooltip on warm-rated gear.
    return ax.temp ? 'activity' : 'temp';
  }

  // The reason, as ONE predicate phrase that reads correctly after "is",
  // "but" and ", and it is" — so all six tooltips share the only part that
  // actually varies, and none of them can grow its own story. Deliberately
  // carries no band/activity interpolation: these land in `title`
  // attributes that are already long, and the column/row the user is reading
  // names the band and the activity for them.
  function _riskWhy(axes) {
    if (axes === 'activity') {
      return _t('panel.gearOptimizer.riskWhyAct', 'rated for another activity than this trip');
    }
    if (axes === 'both') {
      return _t('panel.gearOptimizer.riskWhyBoth', 'rated for different conditions than this trip');
    }
    return _t('panel.gearOptimizer.riskWhyTemp', 'rated for warmer temperatures than this trip');
  }

  // Fill a site template's `{why}` and return an attribute-safe value. A site
  // passes its i18n template, so each keeps its own key and its own framing
  // ("Ultralight pick —", "Reuse —", "Required layer —") while the REASON is
  // chosen in exactly one place.
  function _riskTitleEsc(template, axes) {
    return _escAttr(String(template == null ? '' : template).replace('{why}', _riskWhy(axes)));
  }
  // Does the cell for (tempKey × actKey) show gear for this layer? Closet
  // items always count; in Recommended / Ultralight the mode ALSO fills
  // empty required layers with SUGGEST chips (the same catalog the cells
  // render), so those count toward coverage too — otherwise the row badge
  // would keep screaming "gap" while the cell shows a suggestion chip
  // (user: "I see the rows all the same" — badges contradicted the cells).
  // Manual mode stays closet-only (it recommends nothing, optimizer parity).
  // REUSE — the ONE rule, evaluated once and consumed by BOTH the cell
  // renderer and `_layerCoverage` (which feeds the row badge and the
  // readiness score). These were separate implementations that disagreed,
  // which is how a row could read "covered 6/6" and the gauge "100% Dialed"
  // right beside a cell painting its own missing-layer warning.
  //
  // Returns null when the item is not reuse for this cell, else `{ risk }` —
  // `risk` means the item is rated for WARMER temperatures than this trip,
  // i.e. it can leave you under-insulated, so the cell must say so.
  //
  // The two modes deliberately ask different questions:
  //   Ultralight  — "what is the lightest thing I own that works here?" →
  //                 a temperature-compatible item from ANOTHER activity.
  //   Recommended — "do I own this layer at all, even off-band?" → an item
  //                 from the SAME activity whose rating misses this band.
  //                 Never a cross-activity borrow in Recommended: that is
  //                 how a cycling shell came to read as a hiking layer.
  //
  // CALLED ONLY for a cell the requirement scope admits (`scopeAdmits` in
  // `_resolveCell`): a required layer, or a member of a required any-of
  // group. An optional column never reaches this function, so it can never
  // be decorated with a stretch answer the trip did not ask for.
  function _reuseInfo(item, tempKey, actKey, anyOnly) {
    if (!item || !item.layer) return null;
    // The CARRY layer IS answered by an owned pack even when its rated bands do
    // not include this one (user report 2026-11-23: an owned 18 L running
    // fastpack rated 8-20+ C was ignored at 2-5 C and the cell told the user to
    // BUY a 450 g daypack — "we could reuse it"). A pack is one physical object
    // chosen by capacity, not by insulation: it cannot under-insulate, so an
    // off-band pack is a SAFE reuse, and a safe reuse is what suppresses the
    // purchase advice. The ghost the old exclusion was added for (a "Cold Pack"
    // reuse chip beside a badge counting the any-temp pack) cannot return
    // through this door — an any-temp or band-matched pack is a DIRECT HIT and
    // returns at the band check below, exactly as before.
    var carryLayer = item.layer === 'carry';
    var actOf = item.act || [];
    var tempOf = item.temp || [];
    var hasAny = tempOf.indexOf('any') !== -1;
    if (_mode === 'ultralight') {
      // Ultralight keeps its band rule for carry: that mode trades band fit for
      // grams on every layer, and a borrowed pack is not the layer it buys.
      if (carryLayer) return null;
      var tCompatible = anyOnly ? hasAny : (hasAny || tempOf.indexOf(tempKey) !== -1);
      if (!tCompatible) return null;
      if (actOf.indexOf('any') === -1 && actOf.indexOf(actKey) === -1) return { risk: false };
      return null;
    }
    if (_mode !== 'recommended') return null;
    // Recommended is the SAFE mode (user direction 2026-12-16): off-band and
    // wrong-activity reuse are not offered; only an owned pack (capacity, not
    // insulation) may still answer a slot off-band.
    if (!carryLayer) return null;
    // The pinned any-temperature row is the wildcard row; reuse there would
    // be meaningless (a 'any' item is already a direct hit).
    if (anyOnly) return null;
    // Same activity (or an activity wildcard) is the whole premise here.
    if (actOf.indexOf(actKey) === -1 && actOf.indexOf('any') === -1) return null;
    // A band match is an ordinary direct hit, never a reuse.
    if (hasAny || tempOf.indexOf(tempKey) !== -1) return null;
    // A pack cannot under-insulate, so its off-band reuse is never a risk.
    // Non-carry layers return null above: Recommended is strict now and only
    // the carry layer keeps its off-band same-activity reuse.
    return { risk: false };
  }

  // ═══ A BAND-MATCHED REUSE — the other direction of a stretch ═══════════
  //
  // `_reuseInfo` above owns "right activity, wrong band". This owns the mirror:
  // the TEMPERATURE is right and the ACTIVITY rating is not — a 51 g trekking
  // cap rated Hiking/Walking, reused for the run the simulator is planning.
  //
  // Why the band wins the tie: temperature is the physical constraint this
  // matrix is about, and an activity rating is a comfort preference — a cap
  // does not stop working because it was filed under Walking. Before this, the
  // cell could only borrow activity-matching gear, so it reused a merino beanie
  // rated 15-18/18-20 for a 20 degC run while the cap rated >20 sat in the
  // closet (user report 2026-11-23: "why is it trying to reuse this in this
  // case? at 20 degrees wouldn't be better to reuse Cap Trekking Gray").
  //
  // A BETTER STRETCH, NEVER A NEW ONE. This candidate is only consulted when
  // the layer ALREADY has a canonical reuse (`_reuseInfo`), so no cell gains
  // coverage it did not have and the drawn chip and `covered` cannot disagree.
  // A wrong-activity item standing alone (a Cycling Shell for a hike) stays
  // purchase advice, which is the contract the snow fixture pins.
  function _bandReuseInfo() {
    // Recommended is the safe mode now: a wrong-activity item never answers a
    // layer there (user direction 2026-12-16). Ultralight still admits its
    // own wrong-activity/adjacent-band picks through `ultraCands`.
    return null;
  }

  // ═══ THE cell resolver ═══════════════════════════════════════════════
  // ONE function answers "what covers this (category × layer × band ×
  // activity) cell, and how?" — and EVERY surface reads that one answer:
  // the matrix cell, the compact card, the category rail, the readiness
  // score and the hero line. They cannot disagree about a cell because
  // there is only one cell answer to disagree with.
  //
  // WHY this exists: the decision was previously re-implemented FOUR times,
  // each with its own idea of what a "hit" is —
  //   • the matrix cell   — a direct hit must match the band, and an
  //                        any-temperature item is EXCLUDED (it lives in the
  //                        pinned Any row) unless the socks rule promotes it;
  //   • `_layerCoverage`  — any hit at all, so an any-temperature item
  //                        counted as covering the band;
  //   • the compact card  — activity only, ignoring the band entirely;
  //   • the rail / pack   — any-temperature items matched against 'any'.
  // Those four answers are why a cell could paint "Required layer — no gear
  // assigned" while the row badge beside it read "covered 7/7": the cell
  // withheld a wildcard sock the coverage count had already credited.
  //
  // The contract, in one place:
  //   • `hits`   — direct, condition-appropriate closet gear. An
  //                any-temperature item IS a hit for every band (that is
  //                what "any" means), so it is included here.
  //   • `reuse`  — gear that covers the layer only by stretching (same
  //                category, wrong band or wrong activity), per `_reuseInfo`,
  //                and ONLY for a cell the requirement scope admits
  //                (`scopeAdmits` below): a required layer, or a member of a
  //                required any-of group.
  //   • `xReuse` — cross-category (Sleep borrowing Clothing) — the same scope.
  //   • `sugs`   — the curated catalog, for a genuine gap in a cell the scope
  //                admits. `reuse` and `sugs` are the two OFF-CLOSET answers
  //                ("something that would fill this slot"), so they are ONE
  //                offer and share ONE scope: an optional column gets
  //                NEITHER. A catalog chip is not inventory — it is a
  //                purchase suggestion for a question the trip never asked
  //                (user rule: "an optional layer offers neither reuse nor a
  //                purchase suggestion"), and painting it is how an optional
  //                column silently refilled itself the moment reuse stopped.
  //                `isReq` decides the risk ⚠ on top of the scope. (An
  //                alternative-group role — Shelter's tent/tarp/bivy — is not
  //                `req`. Shelter's group is the same idea, and Shelter DOES
  //                reach this resolver's matrix columns once its rows carry
  //                band ratings — so the one-system-per-row gate below speaks
  //                for it (see `shelterPick`).
  //   • `covered`— the ONE boolean every surface states. A cell that renders
  //                no chip still reports covered when a wildcard or a reuse
  //                satisfies the layer, so the badge can never contradict
  //                the row.
  // `renderInCell` says whether a given hit is one the CELL should draw.
  // That is a presentation decision (don't duplicate a wildcard that already
  // has a pinned row) and it is deliberately SEPARATE from `covered` — which
  // is precisely the distinction the four old implementations conflated.
  function _resolveCell(catKey, layer, tempKey, actKey, opts) {
    opts = opts || {};
    var anyOnly = !!opts.anyOnly;
    // A role split across filing subs (Clothing acc → Head / Neck) answers
    // EACH column on its own sub. Without this filter the layer-global answer
    // was a Head hat, which suppressed every Neck reuse/suggestion and left
    // the Neck column empty on the cold bands that ask for a neck item.
    var columnSub = opts.sub ? String(opts.sub) : '';
    var cat = CATS[catKey] || NO_ENTRY;
    var pool = opts.pool || _searchFiltered(cat.items);
    // ═══ ONE SHELTER SYSTEM PER ROW ═══
    // A tent, a tarp and a bivy are ONE role with three answers, and the row's
    // band is the condition that picks between them — that is what
    // `GearKit.shelterSystemForBand(band, mode)` answers (Tent through the mild
    // bands, Tarp for Ultralight at 15–18 °C, Bivy above 18 °C), and it is what
    // the kit card and the Active Trip list already read. The matrix ignored it:
    // because the three layers are an any-of GROUP, every member admitted a
    // reuse/suggestion, so Recommended and Ultralight drew a bivy AND a tarp AND
    // a tent at every band — "we cannot recommend a bivvy, a tarp and a tent at
    // the same time ! depending on the weather conditions we can recommend the
    // best fit" (user report 2026-12-10). The losing columns answer nothing
    // here: no chip, no catalogue advice, and no coverage credit — the row's
    // chosen system is the trip's shelter answer, and an owned tarp does not
    // cover the band that asks for a tent.
    //
    // The pinned ANY-temperature row is exempt: it is the wildcard row, so a
    // system's rating is not a band question there and an any-temp tarp is real
    // information. Manual is exempt too — that mode is the closet itself, not
    // advice, so nothing may be hidden from it. And with no GearKit loaded there
    // is no table to read, so the gate stands down rather than guess a system.
    if (!anyOnly && catKey === 'Shelter' && _mode !== 'manual'
        && (layer === 'tent' || layer === 'tarp' || layer === 'bivy')
        && GK && typeof GK.shelterSystemForBand === 'function') {
      var shelterPick = GK.shelterSystemForBand(tempKey, _mode);
      if (shelterPick && layer !== shelterPick) {
        return {
          catKey: catKey, layer: layer, tempKey: tempKey, actKey: actKey, anyOnly: false,
          hits: [], reuse: [], xReuse: [], sugs: [],
          ultraCands: [], cellCands: [],
          reuseRisky: false, reuseRiskAxes: '', blockingReuse: false,
          anyCovered: false, promotedSocks: null, suppressedWildcard: null,
          isReq: false, reqTier: _tierRec(), reqReason: null,
          scopeAdmits: false, covered: false,
          renderInCell: function () { return false; },
        };
      }
    }
    // SUN-ONLY OWNED GEAR — the owned half of the catalog's `sunOnly` gate.
    // An owned pair of sunglasses classifies into the ALWAYS-required `acc`
    // role, so without this the closet out-voted the forecast: a cold, clear
    // trip that states no UV was still told to pack sunglasses (user report:
    // "the app is still recommending me sunglasses"). GearKit's `suggestFor`
    // already gates the catalog row; `isSunOnlyItem` is the SAME name rule,
    // applied here to the owned pool, and `_simUvi` is the same reading this
    // surface hands the ladder and the catalog — so the two halves cannot
    // disagree about the same trip.
    var sunFires = !!(GK && typeof GK.sunProtectionFires === 'function'
      && GK.sunProtectionFires(_simUvi, null));
    if (!sunFires && GK && typeof GK.isSunOnlyItem === 'function') {
      pool = pool.filter(function (it) { return !GK.isSunOnlyItem(it); });
    }
    if (columnSub && catKey === 'Clothing' && layer === 'acc') {
      var colGate = { key: layer, splitBySub: true, sub: columnSub };
      pool = pool.filter(function (it) {
        return !it || it.layer !== layer || _chipInColumn(it, colGate);
      });
    }
    // WHAT THE SCENARIO ASKS FOR — decided before any gear is looked at, so
    // it can scope what kind of help a cell is even allowed to offer. Weather
    // is folded into this spec (rain/snow force the shell, wind forces it at
    // every band, an overnight adds the static layer), so "required" already
    // means "required for THIS trip", not "required when it is cold".
    // For the any-temperature row, compute `spec` from the actual temperature key
    // (passed here as `tempKey`) so `spec.req` reflects the scenario's requirements
    // for the selected temperature band — used to decide whether an any-temp item
    // earns a cell in that row. When the caller passes "any" (no specific
    // temperature chosen), fall back to the empty spec so the row keeps its old
    // "show every any-temp item" behaviour.
    var spec = anyOnly && tempKey !== 'any'
      ? _requiredLayers(catKey, tempKey, actKey)
      : anyOnly
        ? { req: [], anyOf: [], tiers: {}, optional: [] }
        : _requiredLayers(catKey, tempKey, actKey);
    var isReq = spec.req.indexOf(layer) !== -1;
    // A chosen alternative-group member (Shelter's tent/tarp/bivy) is the
    // trip's REQUIRED shelter body, not just an optional column: mark its
    // selected system so an unowned suggestion carries the same missing
    // indicator as Ground and Stakes.
    if (!isReq) {
      for (var ag = 0; ag < spec.anyOf.length; ag++) {
        if ((spec.anyOf[ag] || []).indexOf(layer) !== -1) { isReq = true; break; }
      }
    }
    // A layer the MODE OFFERS (Recommended's just-in-case windbreaker) is not a
    // requirement — it must not be counted, scored or reported as missing — but
    // it IS something this cell has something to say about, so it paints with
    // the offered treatment and the "why" control that names the offer. The two
    // lists are separate in the engine precisely so this distinction is a
    // decision here rather than a filter every reader has to remember.
    var isOffered = !anyOnly && !isReq
      && Array.isArray(spec.optional) && spec.optional.indexOf(layer) !== -1;
    // HOW required: the engine's tier for this layer, from the trigger that
    // put it on the list. ONE vocabulary, owned by GearKit: the ladder's and
    // weather's layers are 'recommended' and get the ⚠/gold missing-slot
    // treatment; the shape-triggered ones are 'optional' — the plan's
    // suggestion, so they must not be painted as hard requirements. That is
    // the same tier the Gear Pack's row badge renders.
    var reqTier = isOffered ? _tierOpt()
      : ((isReq && spec.tiers && spec.tiers[layer] === _tierOpt()) ? _tierOpt() : _tierRec());
    // WHICH TRIGGER asked for this layer ('weather' | 'shape' | …), straight
    // from the engine's `reasons`. Null for a layer the temperature asked for
    // (or for none at all) — and the cells render the "why" control from this
    // one field, so a cell can never claim a trigger the requirements do not
    // carry.
    // The ⓘ control's trigger. An OFFERED layer has no trigger in `reasons` —
    // it was not asked for — so it gets the offer's own reason, which is what
    // makes the note say "a just-in-case layer for these temperatures" instead
    // of borrowing the weather's or the trip style's.
    var reqReason = isOffered ? 'optional'
      : ((isReq && spec.reasons) ? (spec.reasons[layer] || null) : null);
    // ═══ THE REQUIREMENT SCOPE — what a stretch answer is even allowed to
    // answer ═══
    // Reuse is a GAP FILLER for a question this trip asks, not decoration for
    // every column. Only a layer the scenario REQUIRES (weather and trip
    // shape included, per the spec above) — or a member of a required any-of
    // group, whose members are not individually `req` but whose group still
    // must be satisfied — is admitted to the off-band fill; an optional
    // column stays inventory. Direct, band-appropriate hits are untouched:
    // your own gear for THIS band is the closet's answer and always shows.
    //
    // This is the rule the ⋯ menu's retired "Reuse items where possible"
    // switch used to gate behind its default, now unconditional in both
    // directions: reuse is offered for every REQUIRED gap (the switch's ON
    // behaviour, applied to the layers that matter) and no longer pads an
    // optional column (the switch's OFF behaviour, restored). 30 °C clear
    // leaves gloves / static / shell empty; 30 °C in the RAIN requires a
    // shell, so that cell keeps its reuse chip — weather is part of the spec
    // above, not a separate check here. `td_gop_reuse` is never read or
    // written.
    //
    // For an any-temperature row, admit an item only when its layer is not
    // shape-trimmed for this category (e.g. a dog-sleep item kept off a day
    // trip's Any row). For a band row the shape trim is already folded into
    // `_requiredLayers` above, so `shapeExcluded` is false there and this check
    // is a no-op. Read `td_gop_style` from storage (mirrors `_loadState`'s
    // `ss` — same key, same value).
    var stStyle = (window.localStorage || {}).getItem(STORAGE_PREFIX + 'style');
    var shapeTrim = (GK && typeof GK.shapeTrimmedLayers === 'function')
      ? (GK.shapeTrimmedLayers(stStyle, catKey) || [])
      : [];
    var shapeExcluded = shapeTrim.indexOf(layer) !== -1;
    var isRequired = anyOnly ? (tempKey === 'any' ? true : isReq) : isReq;
    var scopeAdmits = isRequired && !shapeExcluded;
    for (var rg = 0; !scopeAdmits && rg < spec.anyOf.length; rg++) {
      if ((spec.anyOf[rg] || []).indexOf(layer) !== -1) scopeAdmits = true;
    }
    // A SPLIT SUBCOLUMN is only asked for where the catalog itself asks for
    // that sub at this band × activity (the Head beanie/sun cap, the Neck
    // buff/cycling buff). The `acc` ladder names one role, so without this a
    // cold-rated neck warmer would be "reused" in sunny weather where no neck
    // answer exists. Outside those bands the column stays inventory-only.
    if (columnSub && catKey === 'Clothing' && layer === 'acc' && !anyOnly
        && _mode === 'recommended') {
      var subEveryShape = !_simActive() && GK && typeof GK.suggestForEveryShape === 'function';
      var subCatalog = (GK && typeof GK.suggestFor === 'function')
        ? (subEveryShape
          ? GK.suggestForEveryShape(catKey, tempKey, actKey, _mode, _simShape(), _simWeatherCatalogInput(), _catalogOpts())
          : GK.suggestFor(catKey, tempKey, actKey, _mode, _simShape(), _simWeatherCatalogInput(), _catalogOpts()))
        : (SUGGEST[catKey] || []);
      var subAsked = false;
      for (var sa = 0; sa < subCatalog.length; sa++) {
        var subRow = subCatalog[sa];
        if (!subRow || subRow.layer !== layer) continue;
        if (_filingSubFor(subRow, catKey, layer) !== columnSub) continue;
        if (!_matchesSug(subRow, tempKey, actKey)) continue;
        subAsked = true;
        break;
      }
      if (!subAsked) scopeAdmits = false;
    }
    //
    // BOTH off-closet answers read that ONE scope — the stretch reuse AND the
    // purchase suggestion (see the `sugs` gate below). They are the same offer
    // to the user ("something that would fill this slot"), so a column the
    // trip never asks for gets neither: the catalog's band-curated advice is
    // still advice, and an optional column that fills itself with a
    // NOT-IN-CLOSET chip is the same false gap the off-band reuse pick was.
    //
    // Sleep clothing is NOT an exception, and needs none: the OVERNIGHT shape
    // requires `top`/`bottom`/`acc` at every band (GearKit's shape policy), so
    // the layers the user asked to be advised are `req` whenever the trip is a
    // night out, and a day trip is not advised to buy sleep clothes at all. The
    // TRIGGER admits the layer; its position in the column list does not.
    var hits = [];
    var reuse = [];
    // Right temperature, wrong activity rating — collected separately so the ONE
    // pick can prefer it over an activity-matched off-band item (see
    // `_bandReuseInfo`).
    var bandReuse = [];
    var reuseRisky = false;
    // WHY the reuse is risky, not just THAT it is. The badge is painted from
    // a boolean, and a boolean has no axis to name — so every risk tooltip
    // reached for temperature and the activity mismatches were described in
    // temperature words (user report). Captured here, from the SAME item that
    // set the flag, so the explanation cannot drift onto a different item.
    var reuseRiskAxes = '';
    var anyCovered = false;     // a wildcard satisfied this layer
    var promotedSocks = null;  // the ONE wildcard sock the cell may draw
    var suppressedWildcard = null; // a wildcard covered but NOT drawn here
    for (var i = 0; i < pool.length; i++) {
      var it = pool[i];
      if (!it || it.layer !== layer) continue;
      var isAnyTemp = it.temp.indexOf('any') !== -1;
      if (anyOnly) {
        // The any-temperature row still respects the requirement scope: a
        // layer the trip's SHAPE excludes (a day trip has no Sleep, no Shelter,
        // no dog-sleep) must not paint an any-temperature closet item as if it
        // were advised. That is the same question the band rows ask — scopeAdmits
        // — so a day simulation cannot show a sleeping pad it has already decided
        // the trip does not need.
        if (scopeAdmits && isAnyTemp && _matches(it, 'any', actKey)) hits.push(it);
        continue;
      }
      if (_matches(it, tempKey, actKey)) {
        // A wildcard IS a hit at every band — that is its meaning, so it
        // counts as coverage here. Whether the CELL draws it is a separate,
        // presentational question answered by `renderInCell` below.
        hits.push(it);
        if (isAnyTemp) {
          anyCovered = true;
          // The socks exception: a wildcard sock competes with a same-band
          // lighter sock, and only the lighter one is promoted into the cell.
          if (_isPromotedAnySocks(it, tempKey, actKey, pool)) promotedSocks = it;
          else suppressedWildcard = it;
        }
        continue;
      }
      var info = scopeAdmits ? _reuseInfo(it, tempKey, actKey, false) : null;
      if (info) {
        reuse.push(it);
        if (info.risk) { reuseRisky = true; reuseRiskAxes = _riskAxes(it, tempKey, actKey) || 'temp'; }
        continue;
      }
      if (scopeAdmits && _bandReuseInfo(it, tempKey, actKey)) bandReuse.push(it);
    }
    // ONE best reuse per layer (same subcategory, don't stack two Walk tees).
    //
    // Among the stretches the closet already qualifies for, the BAND wins: the
    // temperature is the physical constraint, the activity rating is a
    // preference. The extra candidates are consulted only when a canonical reuse
    // exists — a wrong-activity item alone is still purchase advice, never a
    // reuse, so coverage cannot appear where the engine did not grant it.
    // The risk flag is read from the CHOSEN item's own rule, never inherited
    // from a candidate the cell did not pick.
    if (_mode === 'recommended' && !anyOnly && GK && typeof GK.ownedSlotAnswer === 'function') {
      // THE ONE OWNED-SLOT RULE, shared with the Gear Pack's strategy picks:
      // direct hits (including an any-temp wildcard that lives in the pinned
      // Any row) win outright; a required layer without a hit takes the
      // canonical reuse, and prefers a band-matched wrong-activity item only
      // when a canonical reuse already exists; footwear refuses a warm-rated
      // off-band stretch. The pack reads this same answer, so the two surfaces
      // cannot name different items for one band × activity.
      var slotCands = [];
      for (var sc = 0; sc < pool.length; sc++) {
        if (pool[sc] && pool[sc].layer === layer) slotCands.push(pool[sc]);
      }
      var ownedAns = GK.ownedSlotAnswer(slotCands, {
        tempKey: tempKey, actKey: actKey, mode: _mode,
        required: scopeAdmits, layer: layer
      });
      reuse = (ownedAns && ownedAns.reuse) ? [ownedAns.item] : [];
      reuseRisky = !!(ownedAns && ownedAns.reuse && ownedAns.risk);
      reuseRiskAxes = reuseRisky ? (_riskAxes(ownedAns.item, tempKey, actKey) || 'temp') : '';
    } else {
      var bestReuse = (reuse.length && bandReuse.length) ? _bestItem(bandReuse) : _bestItem(reuse);
      reuse = bestReuse ? [bestReuse] : [];
      reuseRisky = false;
      reuseRiskAxes = '';
      if (bestReuse && bandReuse.indexOf(bestReuse) === -1) {
        var bestInfo = _reuseInfo(bestReuse, tempKey, actKey, false);
        if (bestInfo && bestInfo.risk) {
          reuseRisky = true;
          reuseRiskAxes = _riskAxes(bestReuse, tempKey, actKey) || 'temp';
        }
      }
      // FOOTWEAR IS NOT A BAND STRETCH (user request 2026-11-24: "still showing
      // 2 ... in this case the latter is the correct one. don't allow to reuse
      // clothing->shoes"). A warm-rated shoe reused on a cold trip is not the
      // layer's answer the way a warm-rated shell is a wearable stretch: the
      // walking sandals are a different piece of footwear for this trip, not the
      // same shoe worn thin. Reuse stays same-activity (it always was), and only
      // an in-band shoe may answer `shoes` — the band-matched reuse still does;
      // an off-band one hands the cell to the catalog suggestion instead of
      // standing beside it as a second, contradictory answer.
      if (layer === 'shoes' && reuseRisky) {
        reuse = [];
        reuseRisky = false;
        reuseRiskAxes = '';
      }
    }
    // Cross-category reuse: Ultralight-only, and only when the layer has
    // nothing of its own.
    var xReuse = [];
    if (catKey === 'Sleep' && _mode === 'ultralight' && !hits.length && scopeAdmits) {
      // `_bestItem` answers null when the closet has no candidate, and an
      // empty ARRAY is TRUTHY — so wrapping its result unconditionally put
      // `[]` INSIDE `xReuse`. The cell then drew a phantom reuse chip with no
      // name and no weight (`data-chip-id="undefined"`, tooltip "no Sleep >
      // undefined"), and because `covered` counts `xReuse.length` the required
      // layer looked met by nothing (measured: Ultralight · Sleep · -2 °C ·
      // overnight — `npm run audit:gear-parity` reads every owned chip, which is
      // how it surfaced).
      var bestX = _bestItem(_sleepReuseCandidates(catKey, layer, tempKey,
        _searchFiltered(CATS['Clothing'] ? CATS['Clothing'].items : [])));
      xReuse = bestX ? [bestX] : [];
    }
    // Curated suggestions for a genuine gap — the same gates the cells apply,
    // so a suggestion the cell would NOT render is not coverage either, and
    // the SAME requirement scope the reuse fill above reads.
    var sugs = [];
    // A KIT CATEGORY HAS NO REQUIRED-LAYER LADDER. Its catalog suggestions are
    // keyed by the trip's weather / shape / activity instead (Backpack's wet
    // pack liner and cover, the shelter systems, the optional poles), so the
    // requirement scope must not empty those columns now that every category
    // renders the matrix. Only the shape trim still applies.
    if ((scopeAdmits || (_isKit(catKey) && !shapeExcluded)) && (_mode === 'recommended' || _mode === 'ultralight')) {
      // With the simulator OFF the cell still asks for ITS band × activity, but
      // across the shape axis too: a row that names the trip needing it (the
      // 45–65 L pack, the overnight fleece, the UL sleeping bag's cold bands)
      // is a recommendation this surface has no trip to rule out, and the closed
      // drawer's day default used to hide every one of them from the tables
      // (user request 2026-12-02: "if recommended or ultralight but no live
      // simulator, we do show alllll the recommended items for all categories and
      // activities in the tables"). A live scenario keeps the single-shape,
      // single-band, single-activity question — that is what it asks.
      var everyShape = !_simActive() && GK && typeof GK.suggestForEveryShape === 'function';
      var catalog = (GK && typeof GK.suggestFor === 'function')
        ? (everyShape
          ? GK.suggestForEveryShape(catKey, tempKey, actKey, _mode, _simShape(), _simWeatherCatalogInput(), _catalogOpts())
          : GK.suggestFor(catKey, tempKey, actKey, _mode, _simShape(), _simWeatherCatalogInput(), _catalogOpts()))
        : (SUGGEST[catKey] || []);
      for (var s = 0; s < catalog.length; s++) {
        var sugLayer = (catKey === 'Other' && catalog[s].layer === 'Other') ? 'other' : catalog[s].layer;
        if (sugLayer !== layer) continue;
        if (columnSub && _filingSubFor(catalog[s], catKey, layer) !== columnSub) continue;
        if (!_searchOk(catalog[s])) continue;
        if (_ownedNames(catKey)[_nameKey(catalog[s].name)] === true) continue;
        if (anyOnly ? catalog[s].temp.indexOf('any') !== -1 : !_matchesSug(catalog[s], tempKey, actKey)) continue;
        // The TIER follows the LAYER, not the catalog flag. This layer is a
        // requirement (`scopeAdmits`), so its answer is recommended even when
        // the row has no `recommended: true` flag — the flag says "this is the
        // catalogue's favourite", not "this garment is optional". Reading the
        // flag made a required active layer (Sun Hoody) display as optional on
        // a walk, which is never true.
        sugs.push(Object.assign({}, catalog[s], { required: isReq }));
      }
    }
    // Catalogue advice is ALWAYS shown (the old "Suggest gear I don't own"
    // option is retired — see `_sugsFor`). It is not decoration: with the option
    // off, a cold overnight's Sleep Top and Sleep Bottom sat empty while the
    // simulator drawer named them (user reports 2026-12-10: "we are missing the
    // recommendations for the sleep category …, i.e. bottom, top and pad", then
    // "still not see bottom or top sleep elements").
    // ONE PICK PER WEATHER ROLE (user report, 2026-11-23: the 2-5 C Running
    // carry cell recommended TWO items from the same category — "Daypack
    // 20-25 L" AND "Running Belt 1 L"). A cell asks one question ("what
    // answers this layer here?"), so rows that play the SAME weather role are
    // alternatives and it names one of them.
    //
    // The role is the pair of severity flags, and that distinction is load
    // bearing: the catalog deliberately offers an ordinary row BESIDE its
    // severe twin (Rain Shell next to Full Technical Shell — `suggestFor`
    // documents why it must not filter them, and the panel's weather cases
    // pin that both are offered while a bare token states no magnitude). Those
    // two are different ANSWERS for different forecasts; the daypack and the
    // running belt are two answers to the same one. Collapsing on the layer
    // alone would have deleted the promoted shell.
    //
    // WHICH alternative wins is the engine's own consumer projection
    // (`pickLayerItem`: the flagged row, else the row that names this
    // activity, else the lighter pick) — so the running_cell names the belt,
    // while hiking keeps the daypack — and no candidate is lost: the chip's
    // dialog is the picker that still lists every row for the layer.
    // …and the collapse is NOT a simulator filter: a parked cell still asks one
    // question ("what answers this layer here?"), so it names one answer per
    // role too. Listing every role mate beside it is not "showing all the
    // recommendations" — the complete catalogue answer sold a Down Quilt AND a
    // Synthetic Quilt for the same 5–15 °C night, two purchases answering one
    // requirement (user report 2026-12-02: "down quilt and syntethic quilt
    // shouldn't be shown recommended at the same time"… "as this are
    // recommended items generated by the gear engine").
    //
    // THE SHAPE IS PART OF THE ROLE, and that is what keeps the parked tables
    // complete while they collapse. Those tables walk the shape axis, so a DAY
    // row and an OVERNIGHT row for one layer are two different ANSWERS for two
    // different trips (the daypack beside the 45–65 L pack, the day fleece
    // beside the night one); collapsing them would delete the night pack the
    // shape walk exists to show. A row that declares no shape answers every trip
    // and so collapses with its ungated mates — which is exactly the quilt pair.
    if (sugs.length > 1) {
      var byRole = {};
      var keptSugs = [];
      for (var srole = 0; srole < sugs.length; srole++) {
        var roleKey = (sugs[srole].severeOnly ? 'severe' : 'ordinary')
          + (sugs[srole].replaceOnSevere ? '+retiring' : '');
        roleKey += '|' + (Array.isArray(sugs[srole].shapes)
          ? sugs[srole].shapes.slice().sort().join(',') : '');
        // A role split across FILING SUBS asks one question per sub. Clothing's
        // accessory role has two columns (Head / Neck), and
        // collapsing them as one role kept the beanie and silently dropped the
        // buff — so the required Neck column sat empty on every cold band even
        // though the catalog had a neck answer (user report 2026-11-25). The sub
        // comes from the same owner `_chipInColumn` uses to draw the chip in its
        // column, so drawing and surviving the collapse cannot disagree.
        var roleSub = (catKey === 'Clothing' && layer === 'acc')
          ? _filingSubFor(sugs[srole], catKey, layer) : '';
        if (roleSub) roleKey += '|' + roleSub;
        var prevSug = byRole[roleKey];
        if (!prevSug) { byRole[roleKey] = sugs[srole]; keptSugs.push(sugs[srole]); continue; }
        // WHICH alternative wins is the mode's own projection: Ultralight is
        // weight-first and keeps the lightest row (its UL pair — `_bestItem`
        // ranks by flags, and that is how a parked Ultralight cell answered
        // `Down Sleeping Bag` for the 0–5 °C night), Recommended keeps the
        // flagged row.
        var betterSug = (_mode === 'ultralight'
          ? _lightestOf([prevSug, sugs[srole]])
          : _bestItem([prevSug, sugs[srole]])) || sugs[srole];
        if (betterSug !== prevSug) {
          byRole[roleKey] = betterSug;
          keptSugs[keptSugs.indexOf(prevSug)] = betterSug;
        }
      }
      sugs = keptSugs;
    }
    // An owned reuse (safe OR risky) answers the layer, so it suppresses the
    // catalog suggestion: the placeholder is for a gap, and a reusable item
    // means the slot is not empty (user request 2026-12-16: "if we have the
    // reusable item, don't show the placeholder one"). The reuse keeps its ⚠
    // risk flag when it is risky; it just stands alone.
    var blockingReuse = reuse.length > 0;
    // ULTRALIGHT candidates — the weight-first pick pool, bounded to ONE band
    // of temperature reach. Ultralight takes the lightest compatible layer
    // even when it is rated for an adjacent band, and the cell WARNS about that
    // one-band mismatch. It no longer admits a pick rated four bands away (a
    // 13–16 °C+ item on a ≤−5 °C trip — user request 2026-12-16): that is the
    // wrong gear, not a light pick, so the band-appropriate answer wins.
    // Answered here, once, for both the cells and the rail/pack projection.
    // Folding it into `hits` would quietly change which items Ultralight
    // picks — the rail totals and the pack summary are pinned on it.
    var ultraCands = [];
    // The CELL's Ultralight pool is subtly different from the rail's, and has
    // been since before this resolver: the cell gates on the ACTIVITY axis
    // (or a temp wildcard in the pinned Any row), the rail also admits any
    // temp wildcard. Both are two named projections of one question, computed
    // here rather than inlined at each call site — a third copy is what let
    // them drift.
    //
    // AND both read the SAME requirement scope: the one-band (or closer) pick
    // is Ultralight's stated trade, so it is admitted for a REQUIRED layer (the
    // cells and the rail/pack totals scope together), while an optional
    // column offers only what is rated for this cell — inventory, not a
    // risk. Optional columns are therefore left honestly empty when the
    // closet has nothing for them.
    var cellCands = [];
    for (var cc0 = 0; cc0 < pool.length; cc0++) {
      var cci = pool[cc0];
      if (!cci || cci.layer !== layer) continue;
      if (anyOnly) {
        if (cci.temp.indexOf('any') !== -1) cellCands.push(cci);
        continue;
      }
      var ccAct = cci.act.indexOf('any') !== -1 || cci.act.indexOf(actKey) !== -1;
      if (ccAct && (scopeAdmits
        ? _tempWithinBandReach(cci, tempKey)
        : _matches(cci, tempKey, actKey))) cellCands.push(cci);
    }
    if (!anyOnly) {
      for (var uc = 0; uc < pool.length; uc++) {
        var uci = pool[uc];
        if (!uci || uci.layer !== layer) continue;
        var uTemp = uci.temp.indexOf('any') !== -1 || uci.temp.indexOf(tempKey) !== -1;
        var uAct = uci.act.indexOf('any') !== -1 || uci.act.indexOf(actKey) !== -1;
        // The off-band stretch is at most ONE band (see `_tempWithinBandReach`).
        var uReach = _tempWithinBandReach(uci, tempKey);
        if (scopeAdmits ? (uReach && (uTemp || uAct)) : (uTemp && uAct)) ultraCands.push(uci);
      }
    }
    // WILDCARD PROMOTION when the band has NO rated answer of its own (see
    // `renderInCell`). A wildcard normally lives in the pinned Any row, but a
    // required SHOES layer whose only answer is that wildcard (the owned
    // any-temp Running Shoes in the cold bands) must state it in the band cell
    // — the pack and the live simulator both answer that slot with it, while
    // the table's required cell sat empty. With ONE band on screen the
    // wildcard moves in for every required layer (there is no Any row to carry
    // it), so a 25 degC clear trip still draws its wildcard sun hoody and no
    // gloves.
    var singleBand = _visibleTempKeys().length === 1;
    var hasBandHit = false;
    for (var hb = 0; hb < hits.length; hb++) {
      if (hits[hb].temp.indexOf('any') === -1) { hasBandHit = true; break; }
    }
    // COVERED: a direct hit, a reuse, a cross-category reuse, or a suggestion
    // the cell will actually draw. A wildcard the cell declines to redraw
    // still counts (that was the reported bug).
    var covered = hits.length > 0 || reuse.length > 0 || xReuse.length > 0 || sugs.length > 0;
    return {
      catKey: catKey, layer: layer, tempKey: anyOnly ? 'any' : tempKey,
      actKey: actKey, anyOnly: anyOnly,
      hits: hits, reuse: reuse, xReuse: xReuse, sugs: sugs,
      ultraCands: ultraCands, cellCands: cellCands,
      reuseRisky: reuseRisky, reuseRiskAxes: reuseRiskAxes, blockingReuse: blockingReuse,
      anyCovered: anyCovered, promotedSocks: promotedSocks,
      suppressedWildcard: suppressedWildcard,
      isReq: isReq, reqTier: reqTier, reqReason: reqReason,
      scopeAdmits: scopeAdmits, covered: covered,
      // The chips THIS cell DRAWS. Unchanged from the pre-resolver rule, and
      // deliberately NOT the same question as `covered`: an any-temperature
      // item lives in the pinned Any row, so a normal band does not redraw it
      // — except the one wildcard sock that wins the lighter-sock contest.
      // It still COUNTS as coverage either way; conflating the two is what
      // produced "no gear assigned" beside a "covered 7/7" row badge.
      renderInCell: function (item) {
        if (!anyOnly && item.temp.indexOf('any') !== -1) {
          if (item === promotedSocks) return true;
          // The wildcard IS this band's answer when nothing rated for the band
          // exists and the trip asks for the layer. Listed only in the Any row
          // instead, it left a required SHOES cell empty beside a covered row
          // badge and the pack carrying the wildcard shoe (the multi-band
          // table keeps every other wildcard in its pinned Any row). With one
          // band on screen there is no Any row, so the rule covers every
          // required layer; a KIT has no required-layer ladder, so
          // `scopeAdmits` is not the question there — the layer is carried or
          // it is not.
          if (singleBand) return !!(!hasBandHit && (scopeAdmits || _isKit(catKey)));
          return !!(catKey === 'Clothing' && layer === 'shoes' && !hasBandHit && scopeAdmits);
        }
        return true;
      },
    };
  }

  // ONE verdict per layer: is it covered, and was that coverage a reuse?
  // The cell, the row badge and the readiness score all read this, so they
  // cannot disagree about the same cell again.
  //
  // A thin READ over `_resolveCell` — the resolver owns the decision, this
  // only projects it into the { ok, reuse, risk } shape the badges and the
  // score consume. It used to re-scan the pool with its own hit rule, which
  // is how the row badge came to credit a wildcard sock the cell refused to
  // draw: the cell said "no gear assigned" and this said "covered".
  function _layerCoverage(catKey, layerKey, tempKey, actKey) {
    var NONE = { ok: false, reuse: false, risk: false };
    if (!CATS[catKey]) return NONE;
    // Same search-filtered pool the cells render from (the table passes
    // `viewItems` = `_searchFiltered(cat.items)` into `_cellHtml`).
    var cell = _resolveCell(catKey, layerKey, tempKey, actKey, { anyOnly: false });
    if (cell.hits.length) return { ok: true, reuse: false, risk: false };
    if (cell.reuse.length || cell.xReuse.length) {
      return { ok: true, reuse: true, risk: cell.reuseRisky };
    }
    // A layer the catalog can ANSWER but the user does not OWN is a GHOST, not
    // coverage. It used to return `ok: true`, so with an empty closet every layer
    // fell through to "has a suggestion" and the readiness dial read 100% for a
    // closet holding nothing (user report). The dial's question is "of what the
    // system recommends, how much do I actually own", so the score excludes it
    // (see `_coverageFraction`).
    //
    // `ok` stays TRUE here on purpose: it also drives the row badge and the
    // per-layer coverage STATE, where "the engine answers this layer" is the
    // right thing to say. Only the SCORE is about ownership. The `ghost` flag is
    // what lets the two questions be told apart instead of one flag answering
    // both.
    if (cell.sugs.length) return { ok: true, reuse: false, risk: false, ghost: true };
    return NONE;
  }

  function _layerHasItem(catKey, layerKey, tempKey, actKey) {
    return _layerCoverage(catKey, layerKey, tempKey, actKey).ok;
  }

  function _coverageState(catKey, tempKey, actKey) {
    var spec = _requiredLayers(catKey, tempKey, actKey);
    var present = 0;
    for (var i = 0; i < spec.req.length; i++) if (_layerHasItem(catKey, spec.req[i], tempKey, actKey)) present++;
    var anyOk = 0;
    for (var g = 0; g < spec.anyOf.length; g++) {
      var grp = spec.anyOf[g];
      for (var m = 0; m < grp.length; m++) {
        if (_layerHasItem(catKey, grp[m], tempKey, actKey)) { anyOk++; break; }
      }
    }
    var total = spec.req.length + spec.anyOf.length;
    // A category can require NOTHING at a band, and that is not a gap. The
    // shipped case is Backpack/Pack: the engine declares no layer set for it
    // at all, because a pack is not a temperature-rated garment. `total === 0`
    // used to answer 'gap', so an any-temperature backpack produced "✗ no gear
    // — 0 of 0 layers" on every one of the eight heatstrip bands and a red
    // row badge, while the hero line three elements above it said "fully
    // covered … nothing to add" — the panel contradicting itself, and hiding
    // the very fact the user needed ("the any-temperature item DOES cover
    // this"). The verdict is answered HERE, once, so every surface that reads
    // `_coverageState` inherits it; three renderers had each grown their own
    // (or missing) guard for the same question, which is how two of them
    // disagreed with the hero.
    //
    // 'any' is not a fourth colour invented for this: the panel already had an
    // "any-temperature item" state (`gop-row-state--any`, ✳, and a legend
    // entry), and it is exactly the right claim — the item is not band-specific
    // and therefore counts at every band.
    if (total === 0) return 'any';
    // TWO QUESTIONS, ONE MARK each, and this is the documented split (see
    // `_layerCoverage`): the STATE asks "does the engine answer every layer this
    // trip asks for", so a catalog suggestion the user does not own still
    // answers it; the FRACTION beside it asks "how much do I own", so it does
    // not count. They can therefore read "covered · 2/8" on one line, which
    // looks like a lie until you know the rule — so the mark's own tooltip
    // states both numbers, and the fixtures below pin the pair rather than
    // pretending the two are the same question.
    var satisfied = present + anyOk;
    if (satisfied === total) return 'covered';
    if (satisfied > 0) return 'partial';
    return 'gap';
  }

  // Does this category hold an ANY-temperature item? That is the item which
  // makes "not band-specific" a reassuring answer rather than an empty one:
  // the thing that covers every band is right there, it simply is not
  // band-rated. Read from the category's own items, not from the requirement
  // spec — the spec is empty by definition in this case.
  function _anyTempItemExists(catKey) {
    var cat = CATS[catKey];
    if (!cat || !cat.items) return false;
    for (var i = 0; i < cat.items.length; i++) {
      var it = cat.items[i];
      if (it && it.temp && it.temp.indexOf('any') !== -1) return true;
    }
    return false;
  }

  // The ONE sentence for "this category requires nothing here", so the
  // heatstrip and the row badge cannot word the same fact two ways. It names
  // the any-temperature item when there is one, because that is the answer the
  // user was actually missing; when the category is simply empty it says that
  // instead, so a blank category is never described as "your any-temperature
  // item covers this".
  function _noRequirementNote(catKey) {
    return _anyTempItemExists(catKey)
      ? _t('panel.gearOptimizer.covNoReqAny', 'nothing required here — your any-temperature item covers this band')
      : _t('panel.gearOptimizer.covNoReqNone', 'nothing required here — this category needs no gear for any band');
  }

  // Fractional coverage — n of the required layers present (1-of-6 missing
  // vs 5-of-6 missing are no longer the same amber warning).
  function _coverageFraction(catKey, tempKey, actKey) {
    var spec = _requiredLayers(catKey, tempKey, actKey);
    var satisfied = 0;
    var byReuse = 0;
    for (var i = 0; i < spec.req.length; i++) {
      var cov = _layerCoverage(catKey, spec.req[i], tempKey, actKey);
      // A ghost (a catalog suggestion the user does not own) is NOT coverage.
      if (cov.ok && !cov.ghost) satisfied++;
      if (cov.reuse) byReuse++;
    }
    for (var g = 0; g < spec.anyOf.length; g++) {
      var grp = spec.anyOf[g];
      for (var m = 0; m < grp.length; m++) {
        var gcov = _layerCoverage(catKey, grp[m], tempKey, actKey);
        if (gcov.ok && !gcov.ghost) { satisfied++; if (gcov.reuse) byReuse++; break; }
      }
    }
    return { satisfied: satisfied, total: spec.req.length + spec.anyOf.length, reuse: byReuse };
  }

  // Strip state for the selected activity; under "All" show the best
  // (union) state per temp — the per-activity chips carry the breakdown.
  function _stripState(catKey, tempKey) {
    if (_activeAct !== 'all') return _coverageState(catKey, tempKey, _activeAct);
    var sawPartial = false;
    for (var a = 0; a < _ACTS.length; a++) {
      var s = _coverageState(catKey, tempKey, _ACTS[a].key);
      if (s === 'covered') return 'covered';
      if (s === 'partial') sawPartial = true;
    }
    return sawPartial ? 'partial' : 'gap';
  }

  // ── OWNERSHIP VIEW OF THE STRIP ────────────────────────────────────────
  //
  // `_coverageState` answers "does the engine answer every layer this trip asks
  // for" — a catalog suggestion the user does not own still counts, which is
  // what the row badges want. The hero heatstrip and its 💡 line are claims
  // about the user's KIT, so they must not read it (user report: the strip
  // painted every band covered and the line said "nothing to add" over a 0%
  // readiness dial, because 14 recommended-not-in-closet items were answering
  // for the closet). They read `_coverageFraction`, whose ghost exclusion the
  // digest and the score model already use, so all three surfaces agree.
  function _ownedCoverageState(catKey, tempKey, actKey) {
    var spec = _requiredLayers(catKey, tempKey, actKey);
    if (spec.req.length + spec.anyOf.length === 0) return 'any';
    var fr = _coverageFraction(catKey, tempKey, actKey);
    if (fr.satisfied === fr.total) return 'covered';
    if (fr.satisfied > 0) return 'partial';
    return 'gap';
  }

  function _ownedStripState(catKey, tempKey) {
    if (_activeAct !== 'all') return _ownedCoverageState(catKey, tempKey, _activeAct);
    var sawPartial = false;
    for (var a = 0; a < _ACTS.length; a++) {
      var s = _ownedCoverageState(catKey, tempKey, _ACTS[a].key);
      if (s === 'covered') return 'covered';
      if (s === 'partial') sawPartial = true;
    }
    return sawPartial ? 'partial' : 'gap';
  }

  function _layerLabel(catKey, key) {
    var cat = CATS[catKey];
    for (var c = 0; c < cat.cols.length; c++) if (cat.cols[c].key === key) return cat.cols[c].label;
    // A role with NO column of its own still needs a name: `liner` is required
    // by Essentials under critical precipitation and it has no sub of its own, so
    // falling through to the token printed the engine's own
    // spelling ("add missing kit: liner") in user copy and in both locales.
    // The engine's label table is the same one the matrix and the pack read.
    if (GK && typeof GK.layerLabel === 'function') {
      var engineLabel = GK.layerLabel(key, catKey);
      if (engineLabel && engineLabel !== key) return engineLabel;
    }
    return key;
  }

  // The required roles as the USER reads them, for tooltips. This used to be
  // `req.join(', ')` — engine tokens ("active, bottom, shoes, socks, acc") in a
  // `title`, which is neither a translated word nor the label the column above
  // it renders. One helper, so the two badges that state the list cannot drift.
  function _reqLayerLabels(catKey, tempKey) {
    var req = _requiredLayers(catKey, tempKey).req;
    var out = [];
    for (var i = 0; i < req.length; i++) out.push(_layerLabel(catKey, req[i]));
    return out.join(', ');
  }

  // An ALTERNATIVE-GROUP role is not a required layer, but it is still part
  // of what the scenario asks for, and the compact row's gap line used to
  // speak only about `req`: `needsLayer` was `isReq`, so a member of an
  // `anyOf` group could never warn — and the day the first non-kit category
  // grew a group, a closet holding ONLY a tarp would still have been told it
  // was "missing gear for Tent" while its sibling row stayed silent about
  // the same unsatisfied requirement. The group's verdict is the truth, so
  // ask for it here: the ONE resolver per alternative, and the label names
  // the whole group rather than blaming the first member for it.
  // Shelter's tent/tarp/bivy is the only group in the model today, and it is
  // a kit category rendered by `_kitHtml`, so nothing reaches here yet — this
  // is the contract for the first category that does.
  function _altGroupState(catKey, layerKey, tempKey, actKey) {
    var spec = _requiredLayers(catKey, tempKey, actKey);
    for (var g = 0; g < spec.anyOf.length; g++) {
      var grp = spec.anyOf[g] || [];
      if (grp.indexOf(layerKey) === -1) continue;
      var satisfied = false;
      for (var m = 0; m < grp.length; m++) {
        var cov = _layerCoverage(catKey, grp[m], tempKey, actKey);
        // A curated SUGGESTION the user does not own is not the group being
        // satisfied. `_layerCoverage` deliberately keeps `ok` true for a ghost
        // so the row badge and the coverage STATE can still say "the engine
        // answers this layer" — the `ghost` flag is what lets THIS question,
        // which is about what gear the closet actually has, tell the two apart.
        // Reading plain `ok` here meant any catalog answer for the shell column
        // (a Packable Windbreaker, a Light Rain Shell) silenced the warning for
        // the WHOLE group, so a closet owning neither the static layer nor a
        // shell read as complete.
        if (cov.ok && !cov.ghost) { satisfied = true; break; }
      }
      var names = [];
      for (var n = 0; n < grp.length; n++) names.push(_layerLabel(catKey, grp[n]));
      // Only the FIRST member speaks for the group, so an unsatisfied group
      // produces one warning naming all of it rather than one per member.
      return { inGroup: true, satisfied: satisfied, lead: satisfied ? null : grp[0], label: names.join(' / ') };
    }
    return { inGroup: false, satisfied: false, lead: null, label: '' };
  }

  // Layer column object (icon + label) for the item-details taxonomy badge.
  function _layerCol(catKey, key) {
    var cat = CATS[catKey] || NO_ENTRY;
    for (var c = 0; c < cat.cols.length; c++) if (cat.cols[c].key === key) return cat.cols[c];
    return null;
  }

  // Hex → rgba() for inline badge tints (canonical category color + alpha).
  function _hexA(hex, a) {
    var h = String(hex || '').replace('#', '');
    if (h.length !== 6) return 'rgba(148,163,184,' + a + ')';
    var n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function _tempByKey(k) {
    return GK ? GK.tempByKey(k) : null;
  }

  // Activity badge chips for the item-details popover (user: the meta line
  // showed "any activity &middot; 15–18°C" — the escaped entity rendered
  // literally). Reuses the canonical gop-act-badge palette (hike green / run
  // red / cycling cyan / walk blue / any purple) so the popover matches the
  // matrix activity badges. Returns '' when the item has no activity.
  function _actBadgeChips(actArr) {
    if (!Array.isArray(actArr) || !actArr.length) return '';
    var out = [];
    for (var i = 0; i < actArr.length; i++) {
      var key = _normActivityId(actArr[i]);
      if (!key) continue;
      if (key === 'any') {
        out.push('<span class="gop-act-badge gop-ab-any">\u2728 Any</span>');
        continue;
      }
      var label = _actDisplay(key);
      var ico = ACT_BASE_ICONS[key] || '\uD83D\uDCCD';
      var cls = ACT_BASE_CLS[key] || 'oth';
      out.push('<span class="gop-act-badge gop-ab-' + cls + '">' + ico + ' ' + _esc(label) + '</span>');
    }
    return out.join('');
  }

  // Temperature range chip for the item-details popover (user request:
  // "item details, show the temperature range for that item") — canonical
  // GearKit gradient strip + band labels, identical to the pack's chip.
  function _tempChipHtml(tempArr) {
    var keys = Array.isArray(tempArr) && tempArr.length ? tempArr.slice() : ['any'];
    if (keys.indexOf('any') === -1 && GK && typeof GK.sortTempKeys === 'function') {
      keys = GK.sortTempKeys(keys);
    }
    var grad = _tempBarStyle(keys);
    if (!grad) grad = 'background:linear-gradient(90deg,#fca5a5,#c4b5fd,#67e8f9,#fcd34d);';
    var lbl = 'Any temp';
    if (keys.indexOf('any') === -1) {
      var labels = [];
      for (var i = 0; i < keys.length; i++) {
        var band = _tempByKey(keys[i])
          || (GK && typeof GK.normTempKey === 'function' ? _tempByKey(GK.normTempKey(keys[i])) : null);
        labels.push(band && band.label ? band.label : keys[i]);
      }
      lbl = labels.join(' \u00B7 ');
    }
    return '<span class="dh-temp-bar" style="' + grad + '" aria-hidden="true"></span>' +
      '<span class="dh-temp-lbl"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('thermometer', '') + '</span> ' + _esc(lbl) + '</span>';
  }

  // Temperature band containing a live temperature — drives the simulator's
  // Auto-Optimize, Pack Summary and compact anatomy preview (they must follow
  // the slider, not the last anatomy band the user happened to open).
  function _bandForTemp(temp) {
    // Shared band mapping (GearKit) — the pack's trip forecast lands on the
    // exact same row the matrix renders.
    return GK ? GK.bandForTemp(temp) : 'range5_8';
  }

  // Coldest temp the active category can't fully cover (per selected
  // activity / union under All) with the specific missing layers — drives
  // the hero's "to cover X, add" line.
  // The activities a hero verdict covers: the selected one, or all four under
  // "All" (the same set the heatstrip intersects).
  function _actsForHero() {
    if (_activeAct !== 'all') {
      var one = [];
      for (var a = 0; a < _ACTS.length; a++) if (_ACTS[a].key === _activeAct) one.push(_ACTS[a]);
      return one;
    }
    return _ACTS;
  }

  // Layers a band still needs from the user's OWN closet. OWNED, not "the
  // catalog can answer it": a suggested-but-unowned layer is exactly the gap
  // this names (the hero said "nothing to add" over a 0% dial before this read
  // ownership). Shared by the 💡 line and the coverage dialog so the two can
  // never name different gaps for the same band.
  function _bandOwnedMissing(catKey, tempKey, acts) {
    var spec = _requiredLayers(catKey, tempKey);
    var missing = [];
    function has(l) {
      for (var a = 0; a < acts.length; a++) {
        var cov = _layerCoverage(catKey, l, tempKey, acts[a].key);
        if (cov.ok && !cov.ghost) return true;
      }
      return false;
    }
    for (var i = 0; i < spec.req.length; i++) {
      if (!has(spec.req[i])) missing.push(_layerLabel(catKey, spec.req[i]));
    }
    for (var g = 0; g < spec.anyOf.length; g++) {
      var grpOk = false;
      for (var m = 0; m < spec.anyOf[g].length; m++) if (has(spec.anyOf[g][m])) { grpOk = true; break; }
      if (!grpOk) {
        var names = [];
        for (var m2 = 0; m2 < spec.anyOf[g].length; m2++) names.push(_layerLabel(catKey, spec.anyOf[g][m2]));
        missing.push(names.join('/'));
      }
    }
    return missing;
  }

  // The bands the 💡 verdict speaks about. With the Active Trip Simulator ON the
  // panel shows ONE band, so the verdict is about that band — scanning all eight
  // told a 25 °C trip "fully covered down to <0 °C" while the pill beside it said
  // 25 °C (user report 2026-11-23). `single` tells the caller which phrasing to
  // use ("at >20°C", not "down to >20°C").
  function _heroNextBands() {
    if (_simActive()) {
      var simKey = _bandForTemp(_simTemp);
      for (var s = 0; s < TEMPS.length; s++) {
        if (TEMPS[s].key === simKey) return { bands: [TEMPS[s]], single: true };
      }
    }
    return { bands: TEMPS, single: false };
  }

  function _heroNextLine(catKey) {
    var acts = _actsForHero();
    var scan = _heroNextBands();
    for (var t = 0; t < scan.bands.length; t++) {
      if (_ownedStripState(catKey, scan.bands[t].key) === 'covered') continue;
      return { temp: scan.bands[t], missing: _bandOwnedMissing(catKey, scan.bands[t].key, acts), single: scan.single };
    }
    return { temp: scan.bands[0], missing: [], single: scan.single };
  }

  // Base kit layers with no item at all.
  function _kitMissing(catKey, bandKey) {
    // The BAND is the live scenario's, not the warmest one. A kit is still a
    // checklist, but the engine puts cold roles in it — Cook's winter fuel is a
    // tier at the freezing bands and nothing else in the plan adds it — so
    // reading `gt18` unconditionally told a 0 °C kitchen it was complete
    // without the fuel its stove needs, and the readiness dial (which counts a
    // kit as one role) inherited the over-claim. `_bandForTemp(_simTemp)` is
    // the same band the weight rollup and the matrix already project.
    var spec = _requiredLayers(catKey, bandKey || _bandForTemp(_simTemp));
    var cat = CATS[catKey];
    var missing = [];
    for (var i = 0; i < spec.req.length; i++) {
      var has = false;
      for (var j = 0; j < cat.items.length; j++) if (cat.items[j].layer === spec.req[i]) { has = true; break; }
      if (!has) missing.push(_layerLabel(catKey, spec.req[i]));
    }
    for (var g = 0; g < spec.anyOf.length; g++) {
      var grpHas = false;
      for (var m = 0; m < spec.anyOf[g].length; m++) {
        for (var j2 = 0; j2 < cat.items.length; j2++) {
          if (cat.items[j2].layer === spec.anyOf[g][m]) { grpHas = true; break; }
        }
        if (grpHas) break;
      }
      if (!grpHas) {
        var names = [];
        for (var m2 = 0; m2 < spec.anyOf[g].length; m2++) names.push(_layerLabel(catKey, spec.anyOf[g][m2]));
        missing.push(names.join('/'));
      }
    }
    return missing;
  }

  // The DENOMINATOR `_kitMissing` is read against. A kit is a checklist, so the
  // digest's one cell per kit category is `owned / required` roles — the same
  // spec the readiness dial scores.
  function _kitRoleCount(catKey, bandKey) {
    var spec = _requiredLayers(catKey, bandKey || _bandForTemp(_simTemp));
    return spec.req.length + spec.anyOf.length;
  }

  // Per-activity coverage span — coldest/warmest temp that isn't a gap.
  function _spanFor(catKey, actKey) {
    var min = null, max = null;
    for (var t = 0; t < TEMPS.length; t++) {
      var s = _coverageState(catKey, TEMPS[t].key, actKey);
      if (s === 'gap') continue;
      if (!min) min = TEMPS[t];
      max = TEMPS[t];
    }
    return { min: min, max: max };
  }

  // A category with no required layers (notably Backpack) can still have a
  // visible any-temperature item. That item is valid across the complete
  // compact span; do not let the absence of a system requirement turn its
  // real coverage into the misleading "no coverage" state.
  function _hasAnyTemperatureItem(items, actKey) {
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || item.temp.indexOf('any') === -1) continue;
      if (actKey === 'any' || item.act.indexOf('any') !== -1 || item.act.indexOf(actKey) !== -1) return true;
    }
    return false;
  }

  // The temperature bands the matrix ACTUALLY renders. With the Active Trip
  // Simulator ON, the table narrows to the one band its forecast names — in
  // EVERY mode, Manual included (user: "Active Trip Simulator in manual mode is
  // not filtering the elements of the table … we filter by pill-temp but the
  // table still shows all the temperatures"). The band is the FORECAST, not a
  // planning rule: Manual's exemptions (`_simShapeFilters`, the cleared view
  // filters) are about the trip's shape and the user's search, never about
  // which forecast the table is showing. One owner: the matrix, the column
  // badges and the rail read this, so their counts and weight describe the rows
  // on screen instead of a union of all eight bands (user: "we are filtering
  // and showing 1 row, why are we counting the weight of all the temperatures?").
  function _visibleTempKeys() {
    if (_simActive()) {
      var simBandKey = _bandForTemp(_simTemp);
      return TEMPS.filter(function (t) { return t.key === simBandKey; }).map(function (t) { return t.key; });
    }
    return TEMPS.map(function (t) { return t.key; });
  }

  // WHICH temperature the pinned Any row is ASKED about.
  //
  // The column badge and the cell have to be asked the same question. The badge
  // used `any` while the cell was handed the RAW stored number ('25'), and
  // `_requiredLayers` has no such band — so a 25 degC trip painted an empty
  // Gloves cell beside a "1" badge (user report: "why is it recommending me
  // gloves at 25 degrees and clear sky"). One band visible => that band decides
  // whether a wildcard earns a cell; several bands visible => `any`, because the
  // wildcard really does apply at every one of them.
  function _anyRowTempKey() {
    var visible = _visibleTempKeys();
    return visible.length === 1 ? visible[0] : 'any';
  }

  // Is the pinned Any row ON SCREEN AT ALL? Its one condition — Ultralight folds
  // wildcards into the row pick, and a matrix narrowed to a single band has no
  // second row to pin. Callers that need a wildcard without a drawn Any row have
  // to promote it into the band cell instead (see `renderInCell`), so the pack
  // projection asks THIS predicate rather than inventing a second rule.
  function _anyGroupShown() {
    return _mode !== 'ultralight' && _visibleTempKeys().length > 1;
  }

  function _countFilled(catKey, actKey, tempKeys) {
    var cat = CATS[catKey];
    var bands = tempKeys || TEMPS.map(function (t) { return t.key; });
    var n = 0;
    for (var t = 0; t < bands.length; t++) {
      for (var a = 0; a < _ACTS.length; a++) {
        if (actKey !== 'all' && _ACTS[a].key !== actKey) continue;
        for (var c = 0; c < cat.cols.length; c++) {
          for (var i = 0; i < cat.items.length; i++) {
            if (cat.items[i].layer === cat.cols[c].key && _matches(cat.items[i], bands[t], _ACTS[a].key)) { n++; break; }
          }
        }
      }
    }
    return n;
  }

  // ═══ Search + small helpers ═════════════════════════════════════════════
  // Accent-/case-insensitive matching (user request 2026-11-30: "when filtering
  // ignore accents … any search input"): "penon" finds "Peñón". The rule lives
  // on `window._sharedPanel`; the inline copy keeps a harness without the shell
  // bridge searching too, because a classic include cannot import it.
  function _foldSearch(value) {
    var S = (typeof window !== 'undefined') ? window._sharedPanel : null;
    if (S && typeof S.foldSearch === 'function') return S.foldSearch(value);
    var s = String(value == null ? '' : value);
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* raw */ }
    return s.toLowerCase().trim();
  }
  function _searchOk(item) {
    if (!_searchQ) return true;
    return _foldSearch(item.name || '').indexOf(_foldSearch(_searchQ)) !== -1;
  }

  function _searchFiltered(items) {
    if (!_searchQ && !_activeFilterCount()) return items;
    var q = _searchQ.toLowerCase();
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (_activeFilters.lightweight && (!it.raw || it.raw.weight == null || _wtG(it) > _filterThresholds.lightMax)) continue;
      // Heavy HIDES gear above the limit in this panel (the closet's Heavy
      // keeps it — two surfaces, two directions, both pinned). Only the limit
      // is shared; the direction is this panel's.
      if (_activeFilters.heavy && _wtG(it) > _filterThresholds.heavyMin) continue;
      if (_activeFilters.cold && !_isColdRated(it)) continue;
      // No weight keeps ONLY the rows with nothing recorded: `_wtG` answers 0
      // for a missing weight and for a stored 0 alike, which are the same fact
      // to every total.
      if (_activeFilters.weightless && _wtG(it) > 0) continue;
      if (q && _foldSearch(it.name || '').indexOf(_foldSearch(q)) === -1) continue;
      out.push(it);
    }
    return out;
  }

  function _wtG(item) {
    // ONE weight parser (GearKit's), because the local one stripped every
    // non-digit: `'1.2 kg'` became 12 g, i.e. a two-person tent lighter than a
    // headlamp. The catalog is written in grams today, so nothing measured is
    // wrong — the divergence was one `kg` row away from picking the heaviest
    // item and calling it the lightest. The wrapper keeps `_wtG`'s input shape
    // (a catalog/pack row's `wt`), since callers pass rows, not DTOs.
    return GK && typeof GK.wtNum === 'function' ? GK.wtNum({ wt: item && item.wt }) : 0;
  }

  // Upper °C bound per temperature band. Cold-rated compares the band's bound
  // against the user's `coldMax` (default 8°C = through range5_8) instead of a
  // hardcoded rank, so moving the limit moves the band set with it.
  var _BAND_UPPER = {
    lt0: -4, range_lt0: -4, range0_2: 0, range2_5: 4, range5_8: 8,
    range8_12: 12, range12_15: 16, range15_18: 20, gt18: 99, range_gt18: 99
  };
  // Cold-weather filter: keep gear rated at the threshold or colder. An Any-
  // temperature item stays because its rating explicitly covers cold bands.
  function _isColdRated(item) {
    if (!item || !item.temp || item.temp.indexOf('any') !== -1) return true;
    for (var i = 0; i < item.temp.length; i++) {
      var upper = _BAND_UPPER[item.temp[i]];
      if (upper != null && upper <= _filterThresholds.coldMax) return true;
    }
    return false;
  }

  // Editable limit beside a quick filter's label. The row's click/keydown
  // handlers ignore events from inside this wrap, so typing never toggles it.
  function _gopThrHtml(thrKey, cmp, unit, label) {
    var min = thrKey === 'coldMax' ? -30 : 0;
    var max = thrKey === 'coldMax' ? 20 : 5000;
    var aria = _esc(_t('panel.gearFilters.thresholdAria', 'Quick-filter threshold')) + ' · ' + _esc(label);
    return '<span class="gop-filter-thr-wrap"><span aria-hidden="true">' + cmp + '</span>'
      + '<input type="number" class="gop-filter-thr" data-thr="' + thrKey + '" value="' + _filterThresholds[thrKey] + '" min="' + min + '" max="' + max + '" step="' + (thrKey === 'coldMax' ? 1 : 10) + '" inputmode="numeric" aria-label="' + aria + '" />'
      + '<span class="gop-filter-unit">' + _esc(unit) + '</span></span>';
  }

  // Both pickers delegate to the engine's ONE rule (`GearKit.pickLayerItem`).
  // They used to be a second implementation of it — same ranking, same weight
  // tiebreak — which is how the matrix, the checklist and the strategy weights
  // could each answer "which item wins this layer" differently after one edit.
  // `_lightestOf` is the Ultralight ranking (weight only); `_bestItem` is the
  // Recommended one (most specific, then lightest).
  function _lightestOf(list) {
    return GK && typeof GK.pickLayerItem === 'function' ? GK.pickLayerItem(list, 'ultralight') : null;
  }

  function _bestItem(list) {
    return GK && typeof GK.pickLayerItem === 'function' ? GK.pickLayerItem(list, 'recommended') : null;
  }

  // ONE ANSWER PER CELL. A cell asks one question ("what answers this layer
  // here?"), so it names ONE catalogue pick — not every row that survived the
  // resolver's one-pick-per-ROLE collapse. The carry cell drew three at once
  // (user report 2026-12-13: "it is recommending me 3 backpack->pack items at
  // the same time": Running Belt 1 L + Backpack 45–65 L + Daypack 20–25 L), a
  // trio the LEGAL role split produced: with the simulator off the resolver
  // walks every SHAPE, and one pack per shape is one role each — three
  // different trips' answers, side by side in one trip-less cell.
  //
  // WHICH one is the answer is the ENGINE's question (`pickLayerItem`): the
  // forecast's own/severe row first, then the `recommended` flag, specificity
  // and weight. This cell used to keep a second copy of the weather rule here,
  // which is how the pack packed a Softshell at a downpour while the matrix
  // answered Full Technical Shell. The only local step is the SHAPE filter: a
  // closed panel adds every shape's answers to the cell, and the daypack is
  // lighter than the 45–65 L pack, so an overnight trip would be offered it.
  // No candidate is lost: the chip's dialog is the picker that still lists
  // every row for the layer.
  function _sugPick(list) {
    if (!list || !list.length) return null;
    if (list.length === 1) return list[0];
    if (GK && typeof GK.suggestMatchesShape === 'function' && typeof _simShape === 'function') {
      var shape = _simShape();
      var shapeFit = [];
      for (var sk = 0; sk < list.length; sk++) {
        if (GK.suggestMatchesShape(list[sk], shape)) shapeFit.push(list[sk]);
      }
      if (shapeFit.length) list = shapeFit;
    }
    return _bestItem(list) || list[0];
  }

  // Which axis is the wildcard? "any temp" vs "any act" have very different
  // coverage implications, so the pill names the axis instead of a bare "any".
  function _anyLabel(item) {
    var raw = GK ? GK.anyLabel(item) : 'any';
    if (raw === 'any temp') return _t('panel.gearOptimizer.tierAny', 'any temp');
    if (raw === 'any activity') return _t('panel.gearOptimizer.anyActivity', 'any activity');
    if (raw === 'any') return _t('panel.gearOptimizer.anyWildcard', 'any');
    return raw;
  }

  function _actLabels(item) {
    return GK ? GK.actLabels(item.act) : '';
  }

  // ═══ Chip renderers ═════════════════════════════════════════════════════
  function _itemVisual(item, fallbackIco, cls) {
    // EVERY KEY THE CLOSET STORES (user report 2026-12-14: "it is not showing
    // the real images or stroke svg of the gear items"). This read `item.photo`
    // alone, so an item whose picture lives under `imgUrl` / `imageUrl` / `image`
    // — the closet's own spellings — fell through to an emoji on the swap
    // dialog the pack shows its photo on. `raw` is the closet record behind a
    // matrix item, and it is read too.
    var raw = (item && item.raw) || {};
    var photo = (item && (item.photo || item.imgUrl || item.imageUrl || item.image))
      || raw.photo || raw.imgUrl || raw.imageUrl || raw.image || '';
    var fallback = _esc((item && item.emoji) || (item && item.icon) || raw.emoji || raw.icon || fallbackIco || '📦');
    if (photo) {
      return '<img class="' + (cls || 'gop-c-img') + '" src="' + _escAttr(photo) + '" data-gop-visual-fallback="' + _escAttr(fallback) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />';
    }
    return fallback;
  }

  function _chipHtml(item, tempKey, actKey, fallbackIco) {
    var isAny = item.temp.indexOf('any') !== -1 || item.act.indexOf('any') !== -1;
    var barCls = _tempBarStyle(item.temp);
    // Chips are keyboard-operable: tabindex + role=button + Enter/Space in
    // _bindEvents opens the same item popover the mouse click does. There is
    // NO inline ✕ anymore (user request: "remove the ✕ from the matrix") —
    // removal lives in that popover's Remove action (same confirm + delete
    // seam), so nothing nested needs its own focus handling here.
    return '<span class="gop-chip' + (isAny ? ' gop-chip-any' : '') + '" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" title="' + _esc(item.name) + ' ' + _t('panel.gearOptimizer.clickForOptions', '· click for item options') + '">' +

      (isAny ? '<span class="gop-any-tag">' + _esc(_anyLabel(item)) + '</span>' : '') +
      '<span class="gop-c-ico">' + _itemVisual(item, fallbackIco) + '</span>' +
      // gop-c-main: icon left, vertically centred; name on top, weight as
      // the sublabel below (user request — chip text no longer runs flat).
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      '</span>' +
    '</span>';
  }

  function _sugChipHtml(s, catIcon) {
    var barCls = _tempBarStyle(s.temp);
    return '<span class="gop-chip gop-chip-sug" data-chip-sug="' + _esc(s.name) + '" data-chip-layer="' + _esc(s.layer) + '" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" title="' + _esc(s.name) + ' · recommended — not in your closet ' + _t('panel.gearOptimizer.clickForOptions', '· click for item options') + '">' +

      // Badges first, then the icon — same order as the ANY-group chips
      // (user request: badges before icon everywhere). Suggestions are by
      // definition NOT in the closet, so the purple NOT-IN-CLOSET badge
      // rides ALONGSIDE the MUST/rec badge (user: "if not in closet we need
      // to show it, even if we have a MUST or recommended badge").
      // Icon-only badges (user: text badges take too much space): MUST ⚠ /
      // rec ✦ / NOT-IN-CLOSET 🚫 as single glyphs with their badge color;
      // the title (and the hover item-detail overlay) carries the full text.
      '<span class="gop-c-badge gop-b-ico ' + ((s.required || s.recommended) ? 'gop-b-must' : 'gop-b-rec') + '" title="' + _t('panel.gearOptimizer.recSuggested', 'RECOMMENDED') + '">' + ((s.required || s.recommended) ? '&#9888;' : '&#10022;') + '</span>' +
      // NOT-IN-CLOSET badge: CSS-drawn closet + ✕ (user: the 🚫 emoji
      // rendered RED — it ignores the badge color; the drawn icon uses
      // currentColor so it always reads purple like the legend).
      '<span class="gop-c-badge gop-b-ico gop-b-missing" title="' + _t('panel.gearOptimizer.notInCloset', 'NOT IN CLOSET') + '"><span class="gop-b-miss-ico" aria-hidden="true"></span></span>' +
      '<span class="gop-c-ico">' + (s.icon || catIcon) + '</span>' +
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(s.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(s.wt) + '</span>' +
      '</span>' +
    '</span>';
  }

  // Reuse chip — already in your closet, temperature-compatible, just not
  // officially rated for this activity. Cheaper than buying. crossCat marks
  // the Clothing → Sleep variant (no Sleep item in the closet, sleep in your
  // hiking clothes) with its own badge + tooltip.
  function _reuseChipHtml(item, catIcon, crossCat, sleepLabel) {
    var barCls = _tempBarStyle(item.temp);
    var title = crossCat
      ? _esc(item.name) + ' · no Sleep > ' + _esc(sleepLabel || item.layer) + ' in your closet — wear these to sleep ' + _t('panel.gearOptimizer.clickForOptions', '· click for item options')
      : _esc(item.name) + ' · already in your closet — rated for ' + _esc(_actLabels(item)) + ', works here too ' + _t('panel.gearOptimizer.clickForOptions', '· click for item options');
    return '<span class="gop-chip gop-chip-reuse" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" title="' + title + '">' +

      '<span class="gop-c-badge gop-b-reuse">' + (crossCat ? '🛌 ' + _t('panel.gearOptimizer.sleepBadge', 'sleep') : _t('panel.gearOptimizer.reuseBadge', 'reuse')) + '</span>' +
      '<span class="gop-c-ico">' + _itemVisual(item, catIcon) + '</span>' +
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      '</span>' +
    '</span>';
  }

  // Kit checklist chip — no temp/any tags, optional cold flag.
  function _kitChipHtml(item, catIcon) {
    var barCls = _tempBarStyle(item.temp);
    return '<span class="gop-chip" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" title="' + _esc(item.name) + ' ' + _t('panel.gearOptimizer.clickForOptions', '· click for item options') + '">' +

      '<span class="gop-c-ico">' + _itemVisual(item, catIcon) + '</span>' +
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      '</span>' +
    '</span>';
  }

  // `riskAxes` is the DECOMPOSED verdict ('' | 'temp' | 'activity' | 'both')
  // rather than a boolean: this chip states the reason, and a boolean only
  // says there is one.
  function _ultraChipHtml(item, catIcon, isSug, riskAxes, crossCat, isReuse) {
    var risk = !!riskAxes;
    var chipData = isSug
      ? 'data-chip-sug="' + _esc(item.name) + '" data-chip-layer="' + _esc(item.layer) + '"'
      : 'data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '"';
    var barCls = _tempBarStyle(item.temp);
    var title = _esc(item.name)
      + (crossCat
        ? ' · no Sleep > ' + _sleepLayerLabel(item.layer) + ' ' + _t('panel.gearOptimizer.sleepInThese', '— no Sleep item in your closet, wear these to sleep')
        : (risk ? ' ' + _riskTitleEsc(_t('panel.gearOptimizer.lightestRisk', '· lightest pick, but {why}'), riskAxes) : ' ' + _t('panel.gearOptimizer.lightest', '· lightest pick')))
      + (isReuse && !crossCat ? ' ' + _t('panel.gearOptimizer.reuseBadge', '· reuse — already in your closet') : '')
      + ' ' + _t('panel.gearOptimizer.clickForOptions', '· click for item options');
    return '<span class="gop-chip' + (isSug ? ' gop-chip-sug' : '') + (isReuse ? ' gop-chip-reuse' : '') + '" ' + chipData + ' tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" title="' + title + '">' +

      // NO per-chip feather (user request). In Ultralight EVERY chip is the
      // lightest pick, so the badge carried no information the mode did not
      // already state — and it spent the scarce horizontal room in a chips row
      // that scrolls, ahead of the badges that DO differ per chip: `reuse`,
      // `⚠` risk, `✦` recommended, not-in-closet. The mode is announced by the
      // mode control, the mode note and the savings banner, which is where a
      // constant belongs. The "lightest pick" legend entry is derived from this
      // very class, so it disappears with it rather than lying about a badge
      // that is no longer there.
      (isReuse ? '<span class="gop-c-badge gop-b-reuse">' + (crossCat ? '🛌 ' + _t('panel.gearOptimizer.sleepBadge', 'sleep') : _t('panel.gearOptimizer.reuseBadge', 'reuse')) + '</span>' : '') +
      (isSug ? '<span class="gop-c-badge gop-b-ico gop-b-rec" title="' + _t('panel.gearOptimizer.recSuggested', 'RECOMMENDED') + '">&#10022;</span>' : '') +
      // Ultralight suggestion chips are NOT in the closet — keep the purple
      // NOT-IN-CLOSET badge alongside the rec/feather (same rule as the
      // matrix suggestion chips).
      (isSug ? '<span class="gop-c-badge gop-b-ico gop-b-missing" title="' + _esc(_t('panel.gearOptimizer.notInCloset', 'NOT IN CLOSET')) + '" data-i18n-title="panel.gearOptimizer.notInCloset"><span class="gop-b-miss-ico" aria-hidden="true"></span></span>' : '') +
      (risk ? '<span class="gop-c-badge gop-b-ico gop-b-risk" title="' + _riskTitleEsc(_t('panel.gearOptimizer.riskBadgeTitle', 'Risky here — {why}'), riskAxes) + '">&#9888;&#65039;</span>' : '') +
      '<span class="gop-c-ico">' + _itemVisual(item, catIcon) + '</span>' +
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      '</span>' +
    '</span>';
  }

  function _compactChipHtml(item, catIcon) {
    var isAny = item.temp.indexOf('any') !== -1 || item.act.indexOf('any') !== -1;
    var barCls = _tempBarStyle(item.temp);
    return '<span class="gop-chip' + (isAny ? ' gop-chip-any' : '') + '" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" title="' + _esc(item.name) + (isAny ? ' · ' + _anyLabel(item) + ' — counts everywhere ' + _t('panel.gearOptimizer.clickForOptions', '· click for item options') : ' ' + _t('panel.gearOptimizer.clickForOptions', '· click for item options')) + '">' +

      (isAny ? '<span class="gop-any-tag">' + _esc(_anyLabel(item)) + '</span>' : '') +
      '<span class="gop-c-ico">' + _itemVisual(item, catIcon) + '</span>' +
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      '</span>' +
    '</span>';
  }

  // ═══ Matrix cells ══════════════════════════════════════════════════════
  function _emptyCell(ctxIdx) {
    var ctx = _matrixCtx[ctxIdx];
    return '<div class="gop-cell gop-cell-empty" data-heat="0" data-gop-cell="' + _escAttr(ctx.cellKey) + '">' +
      '<button type="button" class="gop-cell-add" data-m-add="' + ctxIdx + '" title="' + _t('panel.gearOptimizer.createForLayer', 'Create a new gear item for this layer') + '" aria-label="' + _t('panel.gearOptimizer.createForLayer', 'Create a new gear item for this layer') + '">' +
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
      '</button></div>';
  }

  function _cellHtml(catKey, items, col, tempKey, actKey, anyOnly) {
    var cat = CATS[catKey] || NO_ENTRY;
    var layer = col.key;
    var cellKey = (anyOnly ? 'any' : tempKey) + '|' + actKey + '|' + layer + _colKeySuffix(col);
    var cellCtx = { layer: layer, sub: col.sub, tempKey: anyOnly ? 'any' : tempKey, actKey: actKey, cellKey: cellKey };
    // THE resolver answers this cell once; everything below is presentation
    // of its verdict. `items` is the caller's already-search-filtered pool,
    // so the cell and the coverage count read the same list.
    var colSub = (col && col.splitBySub && col.sub) ? col.sub : '';
    var resolved = _resolveCell(catKey, layer, tempKey, actKey, { anyOnly: anyOnly, pool: items, sub: colSub });
    // Split role columns share one requirement: an empty Neck cell at a warm
    // band is not a missing required slot while its Head sibling answers `acc`.
    var layerCovered = resolved.covered;
    if (colSub) {
      layerCovered = _resolveCell(catKey, layer, tempKey, actKey, { anyOnly: anyOnly, pool: items }).covered;
    }
    var isReq = resolved.isReq;
    function empty() {
      var mIdx = _matrixCtx.length;
      _matrixCtx.push(cellCtx);
      // A cell is a "missing required slot" ONLY when the layer is essential
      // here AND the resolver says nothing covers it. It used to key off
      // "this cell drew no chip" alone, which is not the same question: a
      // wildcard sock the cell declines to redraw (its pinned Any row already
      // shows it) left an empty cell claiming "Required layer — no gear
      // assigned" directly beside a row badge reading "covered — 7/7". The
      // verdict is the single answer, so the two cannot diverge.
      // The TIER gates the treatment too: a weather/shape-triggered layer is
      // the plan's suggestion (the Gear Pack badges the same layer ✦
      // RECOMMENDED), so it carries no "required layer" chrome.
      var hardReq = isReq && resolved.reqTier === _tierRec();
      var missingReq = _showGaps && hardReq && !anyOnly && !layerCovered;
      // Required-slot indicators follow the SINGLE Show Gaps toggle (the
      // old separate "Required Slot Badges" option is retired — user
      // request). Gold wash + ⚠️ badge appear/clear together.
      var reqBadge = (_showGaps && hardReq && !anyOnly && !layerCovered)
        ? '<span class="cell-req-indicator req-missing" title="' + _t('panel.gearOptimizer.reqMissing', 'Required layer — missing') + '">\u26A0\uFE0F</span>'
        : '';
      // ONE `data-why` attribute per cell, from the ONE resolver field. The CSS
      // keys the chips-row clearance off it, so the icon and the space
      // reserved for it can never disagree (an icon with no clearance slides
      // under the first chip; clearance with no icon indents every cell).
      var whyIcon = _cellWhyIcon(resolved.reqReason);
      var whyAttr = whyIcon ? ' data-why="' + _escAttr(resolved.reqReason) + '"' : '';
      // An empty cell offers the plain ✚: there is no withheld advice left to
      // reveal, because the catalogue answer for every column is drawn.
      var addBtn = '<button type="button" class="gop-cell-add" data-m-add="' + mIdx + '" title="' + _t('panel.gearOptimizer.createForLayer', 'Create a new gear item for this layer') + '" aria-label="' + _t('panel.gearOptimizer.createForLayer', 'Create a new gear item for this layer') + '">' +
          '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
          '</button>';
      return '<div class="gop-cell gop-cell-empty' + (missingReq ? ' cell-req-missing-slot' : '') + '"' + (missingReq ? ' title="' + _t('panel.gearOptimizer.reqNoGear', 'Required layer — no gear assigned') + '"' : '') + whyAttr + ' data-heat="0" data-gop-cell="' + _escAttr(cellKey) + '">' +
        whyIcon + reqBadge + addBtn +
        '</div>';
    }
    // The chips this cell DRAWS — `renderInCell` keeps the pre-resolver rule
    // (a wildcard lives in the pinned Any row, except the promoted sock),
    // while `resolved.covered` still counts it. Drawing and covering are
    // separate questions, and the badge below now asks the covering one.
    // …and the SUB the column files: a role split across Head / Neck
    // shows each chip once, in the column it is filed under. The
    // resolver's verdict (`covered`, `isReq`) stays per LAYER on purpose — the
    // beanie still covers the accessory requirement wherever it is drawn.
    var inColumn = function (it) { return _chipInColumn(it, col); };
    var hits = resolved.hits.filter(resolved.renderInCell).filter(inColumn);
    // Suggestions + reuse + cross-category reuse all come from the resolver,
    // under the SAME gates the coverage count applies (owned-name drop,
    // search filter, band × activity match) — so a suggestion that is not
    // coverage can no longer be drawn as if it were.
    var sugArr = resolved.sugs.filter(inColumn);
    var reuse = resolved.reuse.filter(inColumn);
    var reuseRisky = resolved.reuseRisky;
    // The axis the risky reuse actually missed, resolved by the same helper
    // the matrix's ultralight cell uses. Recommended reuse is same-activity by
    // admission, so this normally reads 'temp' — it is asked anyway so the
    // tooltip reports what the ENGINE says rather than what this mode's
    // admission rule was assumed to guarantee.
    var reuseRiskAxes = resolved.reuseRiskAxes;
    // Cross-category reuse (Ultralight-only) is the resolver's call too.
    var xReuse = resolved.xReuse.filter(inColumn);

    if (_mode === 'ultralight') {
      // One pick per column — the lightest closet item for this layer, even if
      // it's rated for warmer temps; a cross-category sleep reuse (hiking
      // clothes you sleep in) beats a purchase suggestion; suggestions only
      // fill layers with nothing.
      var closetCands = resolved.cellCands.filter(inColumn);
      var reuseCands = reuse.slice();
      var best = _lightestOf(closetCands.concat(reuseCands)) || _lightestOf(xReuse) || _lightestOf(sugArr);
      if (!best) return empty();
      var isSug = closetCands.indexOf(best) === -1 && reuseCands.indexOf(best) === -1 && xReuse.indexOf(best) === -1;
      var xPick = xReuse.indexOf(best) !== -1;
      var reusePick = xReuse.indexOf(best) !== -1 || reuseCands.indexOf(best) !== -1;
      var covers = isSug ? _matchesSug(best, tempKey, actKey) : _matches(best, tempKey, actKey);
      // The ultralight pick is "risky" when it fails the cell's (band ×
      // activity) pair — which axis it failed is what the copy must name.
      // `covers` is the pair verdict; `_riskAxes` decomposes it. Ultralight
      // deliberately takes a lighter item from ANOTHER activity (a Cycling Cap
      // standing in for a hiking layer), so the activity axis fails here
      // routinely, with the temperature perfectly covered.
      var riskAxes = anyOnly ? '' : _riskAxes(best, tempKey, actKey);
      var risk = !covers && !anyOnly;
      // Same rule as the Recommended branch below: a required layer answered
      // only by a CATALOG suggestion is not equipped. Ultralight's one pick per
      // layer is usually a suggestion (that is what makes it light), so ticking
      // ✓ here while the chip around it says "NOT IN CLOSET" was the same
      // contradiction the Recommended cell already fixes with `req-missing`.
      var reqBadgeUl = (_showGaps && isReq && resolved.reqTier === _tierRec() && !anyOnly)
        ? (isSug
          ? '<span class="cell-req-indicator req-missing" title="' + _t('panel.gearOptimizer.reqNotInCloset', 'Required layer — not in your closet') + '">\u26A0\uFE0F</span>'
          : (risk
            ? '<span class="cell-req-indicator req-risk" title="' + _riskTitleEsc(_t('panel.gearOptimizer.reuseRiskTitle', 'Required layer — only reused gear, and it is {why}'), riskAxes) + '">\u267B</span>'
            : '<span class="cell-req-indicator req-filled" title="' + _t('panel.gearOptimizer.reqEquipped', 'Required layer (Equipped)') + '">\u2713</span>'))
        : '';
      // Cell-level ultralight risk warning (user: when the lightest pick is
      // rated for warmer temps and we're "risking" it, warn on the cell —
      // not just the tiny ⚠ chip badge).
      var whyIconUl = _cellWhyIcon(resolved.reqReason);
      // NOTHING OWNED AND NO SCENARIO TO PROJECT = LIST THE CATALOGUE. Ultralight
      // picks the lightest ROLE answer for a live trip; with the simulator off
      // there is no condition to pick one from, so a layer with nothing owned
      // names every ultralight row the cell offers instead of silently dropping
      // all but the lightest (user request 2026-12-02: with no live simulator the
      // tables show ALL the recommended items — "if ultralight is selected we do
      // the same but ultralight focus"). Owned gear keeps the single pick: that
      // is the strategy acting on a real closet, not a catalogue.
      if (!_simActive() && !closetCands.length && !reuseCands.length && !xReuse.length && sugArr.length > 1) {
        var allUlChips = '';
        for (var sAll = 0; sAll < sugArr.length; sAll++) {
          allUlChips += _ultraChipHtml(sugArr[sAll], cat.icon, true, '', false, false);
        }
        return '<div class="gop-cell"' + (whyIconUl ? ' data-why="' + _escAttr(resolved.reqReason) + '"' : '') + ' data-heat="1">' +
          whyIconUl + reqBadgeUl + '<div class="gop-cell-chips">' + allUlChips + '</div></div>';
      }
      return '<div class="gop-cell' + (risk ? ' gop-cell-risk' : '') + '"' + (whyIconUl ? ' data-why="' + _escAttr(resolved.reqReason) + '"' : '') + ' data-heat="1"' + (risk ? ' title="' + _riskTitleEsc(_t('panel.gearOptimizer.riskCell', 'Ultralight pick — the lightest option is {why}, so it may underperform here'), riskAxes) + '"' : '') + '>' +
        whyIconUl + reqBadgeUl + '<div class="gop-cell-chips">' +
        _ultraChipHtml(best, cat.icon, isSug, riskAxes, xPick, reusePick) + '</div></div>';
    }

    // Recommended mode: ONE direct condition-appropriate closet item per layer;
    // no wrong-activity or cross-category reuse. Suggestions fill the layer
    // only when the closet has no direct hit.
    if (_mode === 'recommended') {
      var bestHit = _bestItem(hits);
      hits = bestHit ? [bestHit] : [];
      // Recommended NEVER reuses off-band or wrong-activity owned gear (user
      // direction 2026-12-16, reiterated with the ≤−5 °C Running row: warm-rated
      // shorts/socks/neckwear and cycling-rated gloves must not answer required
      // layers as reuse). The resolver already enforces this; filter again at
      // this output boundary so a stale or partial resolver can never paint the
      // reuse chip or its risk marker in Recommended. A pack (`carry`) keeps
      // its capacity-based off-band reuse.
      reuse = reuse.filter(function (it) { return it && it.layer === 'carry'; });
      if (!reuse.length) { reuseRisky = false; reuseRiskAxes = ''; }
      // `xReuse` stays Ultralight-only — borrowing another category's clothing
      // is a weight-first decision, not a Recommended one.
      xReuse = [];
      // A direct condition-appropriate hit is the RIGHT answer, so reuse
      // never competes with it: one closet chip per layer, and a hit is
      // never stacked beside a reuse of the same layer.
      if (hits.length) { reuse = []; reuseRisky = false; reuseRiskAxes = ''; }
    }

    // An owned reuse (safe OR risky) is the cell's answer, so it suppresses
    // the catalog placeholder. A risky reuse keeps its ⚠ risk flag and red
    // wash, but the NOT-IN-CLOSET suggestion is not drawn beside it (user
    // request 2026-12-16: the blue neck warmer answers Neck, so the Buff / Neck
    // Gaiter placeholder must not appear too).
    var blockingReuse = reuse.length > 0;
    // A DIRECT HIT HIDDEN FROM THIS CELL (an any-temp wildcard that lives in
    // the pinned Any row) still answers the layer: the band cell must not fall
    // through to a reuse chip or purchase advice the other surface does not
    // give. `resolved.hits.length` is the resolver's own hit verdict.
    var hiddenHit = !hits.length && resolved.hits.length > 0;
    if (!hits.length && !reuse.length && !xReuse.length && (_mode !== 'recommended' || !sugArr.length || hiddenHit)) return empty();
    // The cell names ONE purchase per layer (`_sugPick` explains which); the
    // rest stay in the picker behind the chip.
    var sugPick = (_mode === 'recommended' && !resolved.hits.length && !blockingReuse && !xReuse.length)
      ? _sugPick(sugArr) : null;
    var sugShown = sugPick ? [sugPick] : [];
    if (!hits.length && !reuse.length && !xReuse.length && !sugShown.length) return empty();
    var totalChips = hits.length + reuse.length + xReuse.length + sugShown.length;
    // Cap at 3 chips + a "+N more" pill (expand on click) instead of scrolling
    // horizontally inside the already-scrolling table.
    var moreKey = layer + '|' + (anyOnly ? 'any' : tempKey) + '|' + actKey + _colKeySuffix(col);
    var expanded = !!_expandedCells[moreKey];
    var cap = expanded ? totalChips : Math.min(totalChips, 3);
    var heat = (!expanded && totalChips > 3) ? 1 : totalChips >= 2 ? 2 : 1;
    var reqBadgeNorm = '';
    if (_showGaps && isReq && resolved.reqTier === _tierRec() && !anyOnly) {
      // A PURCHASE SUGGESTION IS NOT COVERAGE (user report: a cell drew the
      // "✓ Equipped" badge directly beside a chip marked NOT IN CLOSET — a
      // GAP wearing the equipped tick). `hits`/`reuse`/`xReuse` are gear the
      // user owns; when the layer is answered by `sugArr` alone there is
      // nothing equipped, so the badge states the gap instead.
      var onlySuggestion = !resolved.hits.length && !reuse.length && !xReuse.length && sugArr.length > 0;
      // A required layer met only by gear rated for WARMER temperatures than
      // this trip is not "Equipped" — it is the warning state, and it must say
      // so here or the cell claims a green ✓ the row badge and the score are
      // both discounting.
      reqBadgeNorm = onlySuggestion
        ? '<span class="cell-req-indicator req-missing" title="' + _t('panel.gearOptimizer.reqNotInCloset', 'Required layer — not in your closet') + '">\u26A0\uFE0F</span>'
        : ((_mode === 'recommended' && reuseRisky)
          ? '<span class="cell-req-indicator req-risk" title="' + _riskTitleEsc(_t('panel.gearOptimizer.reuseRiskTitle', 'Required layer — only reused gear, and it is {why}'), reuseRiskAxes) + '">\u267B</span>'
          : '<span class="cell-req-indicator req-filled" title="' + _t('panel.gearOptimizer.reqEquipped', 'Required layer (Equipped)') + '">\u2713</span>');
    }
    var whyIconNorm = _cellWhyIcon(resolved.reqReason);
    var html = '<div class="gop-cell' + (reuseRisky ? ' gop-cell-risk' : '') + '"' + (whyIconNorm ? ' data-why="' + _escAttr(resolved.reqReason) + '"' : '') + ' data-heat="' + heat + '"'
      + (reuseRisky ? ' title="' + _riskTitleEsc(_t('panel.gearOptimizer.reuseRiskCell', 'Reuse — this layer is covered by gear that is {why}, so it may underperform here'), reuseRiskAxes) + '"' : '')
      + '>' + whyIconNorm + reqBadgeNorm + '<div class="gop-cell-chips">';
    var rendered = 0;
    function pushChip(h) { if (rendered < cap) { html += h; rendered++; } }
    for (var h2 = 0; h2 < hits.length; h2++) pushChip(_chipHtml(hits[h2], tempKey, actKey, cat.icon));
    if (_mode === 'recommended') {
      for (var r2 = 0; r2 < reuse.length; r2++) pushChip(_reuseChipHtml(reuse[r2], cat.icon));
      for (var x2 = 0; x2 < xReuse.length; x2++) pushChip(_reuseChipHtml(xReuse[x2], cat.icon, true, _sleepLayerLabel(layer)));
      // Purchase suggestions only when there's nothing to match — an owned
      // reuse, risky or not, suppresses the placeholder (see `blockingReuse`).
      for (var s2 = 0; s2 < sugShown.length; s2++) pushChip(_sugChipHtml(sugShown[s2], cat.icon));
    }
    if (!expanded && totalChips > 3) {
      html += '<button type="button" class="gop-cell-more" data-m-more="' + _escAttr(moreKey) + '" title="' + _t('panel.gearOptimizer.showAll', 'Show all') + ' ' + totalChips + ' ' + _t('panel.gearOptimizer.items', 'items') + '">+' + (totalChips - cap) + '</button>';
    }
    html += '</div></div>';
    return html;
  }

  // ═══ Category rail ══════════════════════════════════════════════════════
  // The rail's counter + weight describe the table's FILTERED view — the
  // same optimization-mode rules the cells / kit cards use (user: "badge
  // counter and weight should take into consideration if we are filtering
  // the tables … using the optimization mode"). One union over every
  // band × activity the table can RENDER right now, deduped by name: an item
  // shown in five cells counts once, and a purple NOT-IN-CLOSET suggestion
  // chip counts too ("everything on the table", the same rule the Pack
  // Summary packs). Search + quick filters still gate the closet pool;
  // suggestions keep their own _searchOk gate inside the shared helpers.
  //
  // "Can render right now" is the Active Trip Simulator's single band and the
  // Activity chip, NOT the union of all eight bands the rail used to project
  // (user: "we are filtering and showing 1 row, why are we counting the weight
  // of all the temperatures? … we are counting more than we should"). The
  // column badges already counted this way; the badge, the weight and the
  // coverage bar now describe the same view. With the simulator off the table
  // shows every band, so the union is unchanged there.
  // `acts` is the activity axis to project over (the rail computes it
  // once — it is category-independent once a category HAS activities).
  function _railViewItems(catKey, acts, opts) {
    var cat = CATS[catKey] || NO_ENTRY;
    var pool = _searchFiltered(cat.items);
    // `ignoreActiveAct` asks the question WITHOUT the chip's own narrowing — the
    // per-chip badges count "what would this chip draw", and a projection that
    // first dropped every other activity's rows could not answer that.
    var respectAct = !(opts && opts.ignoreActiveAct);
    // The unit of filtering is the ITEM, not the category's axis: a kit list
    // answers the activity chip the same way a matrix column does.
    if (respectAct && _activeAct !== 'all') pool = pool.filter(function (it) { return _itemFitsAct(it, _activeAct); });
    var seen = {};
    var out = [];
    function add(it) { if (it && !seen[it.name]) { seen[it.name] = true; out.push(it); } }
    if (_isKit(catKey)) {
      // Kit checklists have no temperature matrix — mirror _kitHtml's cards.
      for (var c = 0; c < cat.cols.length; c++) {
        var p = _kitLayerPicks(catKey, cat.cols[c].key, pool);
        if (!p) continue;
        if (p.pick) { add(p.pick); continue; }
        for (var i = 0; i < p.items.length; i++) add(p.items[i]);
        for (var s = 0; s < p.suggs.length; s++) add(p.suggs[s]);
      }
      return out;
    }
    var axis = acts || [{ key: 'any' }];
    // The Activity chip narrows the rows the same way it narrows this badge.
    // A category with no activity axis of its own is projected on its single
    // 'any' pseudo-row, which is what its cells render.
    if (respectAct && _activeAct !== 'all' && (_catHasActivityAxis(catKey) || _isKit(catKey))) {
      // Even a kit category with no axis of its own is projected on the chosen
      // activity when the user picked one, so the badge narrows with the list.
      axis = [{ key: _activeAct }];
    }
    var bandKeys = _visibleTempKeys();
    for (var t = 0; t < bandKeys.length; t++) {
      for (var a = 0; a < axis.length; a++) {
        // _tablePackItems shares `seen`, so a cell pool already in `out`
        // dedupes itself — push what it newly returns.
        var picked = _tablePackItems(catKey, bandKeys[t], axis[a].key, seen, pool);
        for (var k = 0; k < picked.length; k++) out.push(picked[k]);
      }
    }
    return out;
  }

  // Is this category part of the trip at hand? The engine already answers
  // exactly that (`categoryInShape`, the same verdict `strategyPlan` reports as
  // `inShape` and the same one that drops Sleep and Shelter from a day trip's
  // requirements) — the panel simply never asked it, which is how a
  // "No sleep/shelter or kitchen" card sat directly above a rail offering
  // Sleep, Shelter and Cook & Hydration. One engine, two callers, no private
  // copy of the policy table.
  //
  // `forPack` selects which of the app's two legitimate questions is being
  // asked, because the engine's category gate has no "no trip" case: an absent
  // shape folds to `day` inside `normTripShape`, and the engine's
  // `completeCatalog` escape hatch is per-LAYER, not per-category. So the
  // CATALOG question's opt-out has to be stated here, by name, the same way
  // `_catalogOpts()` states it for the engine's layer lookups.
  //  - the CATALOG question (the rail): with the simulator off there is no trip
  //    to project, and this view is a whole-catalog checklist BY NAME.
  //    Filtering here would make the rail the one surface hiding a category its
  //    own matrix still renders in full.
  //  - the PACK question (the weight rollup, the pack summary): with the
  //    simulator off the effective trip IS the overnight one the parked panel
  //    simulates, which is exactly what `_tripStyle()` answers there.
  // The engine's two tier words, read from the engine. A panel-local literal
  // here is how 'must' and 'auto' ended up as a second vocabulary in the first
  // place; every tier comparison below goes through this.
  function _tierRec() { return (GK && GK.TIER && GK.TIER.RECOMMENDED) || 'recommended'; }
  function _tierOpt() { return (GK && GK.TIER && GK.TIER.OPTIONAL) || 'optional'; }

  // MANUAL IS THE CLOSET AS-IS. The simulator is locked in Manual mode (its
  // control renders as a `gop-sim-primary--locked` badge), so whatever it was
  // left set to describes a trip the user is not planning — and it may not
  // delete a category or a role from their own pack (user request: "if manual
  // mode (your pack) the live simulator filters shouldn't be applied. i.e.
  // shelter or sleep should be showing in manual mode, always"). Recommended
  // and Ultralight are planning surfaces and keep the shape: a day fastpack
  // there genuinely carries no sleep or shelter.
  //
  // The BAND is a different question and is the simulator's in every mode: it
  // is the forecast the user picked and only narrows WHICH band the table
  // shows. Manual is exempt from the SHAPE, never from the band —
  // `_visibleTempKeys()` narrows the table for every mode.
  function _simShapeFilters() { return _simActive() && _mode !== 'manual'; }

  function _catInShape(catKey, forPack) {
    if (!GK || typeof GK.categoryInShape !== 'function') return true;
    // Pack-scoped only: the matrix still has to draw Companion gear (it is in
    // the closet, it has a band, and the user may be comparing dog gear), but a
    // trip with no companion plans none of it. `forPack` is exactly "the pack,
    // its weight and its gaps", so one predicate keeps those three consistent.
    if (forPack && catKey === 'Companion' && !_companionComing) return false;
    if (!forPack && !_simShapeFilters()) return true;
    var shape = forPack ? _tripStyle() : _simTripStyle;
    try { return !!GK.categoryInShape(catKey, shape); } catch (_) { return true; }
  }

  // What the RAIL is allowed to OFFER, which is narrower than what the matrix
  // can DRAW. No companion coming => no Companion tab: it opened a column whose
  // pack, weight and gaps all refuse the category, so it was a tab to a trip
  // that is not happening (user report: "hide [the Companion tab] — companion is
  // not coming"). The matrix keeps its Companion column for the trip that IS
  // bringing one, which is why `_catInShape` itself stays untouched.
  function _catInRail(catKey) {
    if (!_catInShape(catKey)) return false;
    if (catKey === 'Companion' && !_companionComing) return false;
    return true;
  }

  // A hidden category must not stay SELECTED: the matrix would keep showing a
  // Sleep column with no tab left to switch away from. Falls back to a category
  // the trip actually has, so the selection is always reachable.
  //
  // NOT simply "the first in-shape category in ORDER". Backpack leads that
  // order for DISPLAY precedence — the pack is the primary carry, so its rail
  // entry comes first — and inheriting that as a LANDING priority meant a stale
  // selection (a persisted Shelter tab on a day trip, which plans no shelter)
  // opened the panel on the narrowest card in the app instead of the widest one
  // the trip certainly has. The pack is skipped as a fallback, not demoted in
  // the rail: the two orders answer different questions.
  function _ensureCatInShape() {
    if (_catInRail(_activeCat)) return;
    for (var i = 0; i < TAXONOMY.ORDER.length; i++) {
      var key = TAXONOMY.ORDER[i];
      if (key === 'Backpack') continue;
      if (_catInRail(key)) { _activeCat = key; return; }
    }
    for (var j = 0; j < TAXONOMY.ORDER.length; j++) {
      if (_catInRail(TAXONOMY.ORDER[j])) { _activeCat = TAXONOMY.ORDER[j]; return; }
    }
    _activeCat = 'Clothing';
  }

  // ═══ The rail's PROFILE MARKER (docs §14.5) ═════════════════════════════
  // The rail STATES the category's structure where the category is chosen, so a
  // simplification is a declared property rather than something the user finds
  // after clicking: one temperature tier renders as `1 tier`, two as
  // `2 tiers`, and none at all as `any temp` — the flat any-temperature list a
  // category with no tiers actually renders.
  //
  // Only the profile's STATIC half is read here (`tempTiers` plus the tier text)
  // and `actVaries`, the same gate `_catHasActivityAxis` asks. `planVariesByTemp`
  // and `weatherVaries` are deliberately NOT read: they are lazy MEASURED fields
  // whose first read runs the full sweep (§14.4), and a rail that is rebuilt on
  // every filter change must not pay for one.
  //
  // The title is plain text (never markup — AGENTS.md §3.6: a text attribute is
  // TEXT) and states both the tiers with their triggers and whether the
  // category's picks move with the activity.
  function _catLabel(key) {
    var map = {
      'Backpack': 'gear.category.backpack',
      'Clothing': 'gear.category.clothing',
      'Companion': 'gear.category.companion',
      'Sleep': 'gear.category.sleep',
      'Shelter': 'gear.category.shelter',
      'Cook & Hydration': 'gear.category.cook_hydration',
      'Essentials': 'gear.category.essentials',
      'Other': 'gear.category.other'
    };
    var k = map[key];
    return k ? _t(k, key) : key;
  }

  function _catRailAxisHtml(catKey) {
    var profile = _catProfile(catKey);
    if (!profile) return '';
    var tiers = profile.tempTiers;
    var marker = tiers === 1 ? _t('panel.gearOptimizer.tierOne', '1 tier')
      : tiers > 1 ? _t('panel.gearOptimizer.tierMany', '{n} tiers').replace('{n}', String(tiers))
        : _t('panel.gearOptimizer.tierAny', 'any temp');
    var detail = tiers
      ? profile.tierTriggers.map(function (trig, i) {
        var adds = profile.tierAdds[i];
        return adds ? trig + ' \u2192 ' + adds : trig;
      }).join('; ')
      : '';
    var title = detail
      ? _t('panel.gearOptimizer.railTierLine', 'Temperature tiers: {detail}').replace('{detail}', detail)
      : _t('panel.gearOptimizer.railTierAny', 'No temperature tiers \u2014 every role is rated for any temperature');
    title += ' \u00B7 ' + (profile.actVaries
      ? _t('panel.gearOptimizer.railActVaries', 'Varies by activity')
      : _t('panel.gearOptimizer.railActSame', 'Same for every activity'));
    return '<span class="gop-cat-axis" title="' + _escAttr(title) + '">' + _esc(marker) + '</span>';
  }

  function _catRailHtml() {
    var html = '';
    if (_viewMode === 'compact') {
      html += '<button type="button" class="gop-cat-tab' + (_compactAll ? ' active' : '') + '" data-gop-cat="all" style="--cat-c:var(--gop-purple)">' +
        '<span class="gop-ico">✨</span>' +
        '<div class="gop-cat-body"><span class="gop-nm">' + _esc(_t('panel.gearOptimizer.all', 'ALL')) + '</span>' +
          '<div class="gop-cat-meta"><span class="gop-cnt">' + _t('panel.gearOptimizer.allCategories', 'all categories') + '</span></div>' +
        '</div></button>';
    }
    // One full activity axis for the mode projection. _railActsFor shares the
    // same rule with the kit header's duplicate check.
    var actsFor = _railActsFor;
    // The coverage bar is part of the same rail row, so it is measured over
    // the same view the counter and the weight describe (the visible bands ×
    // the selected activity), not over a season-wide audit the table does not
    // show.
    var railBandKeys = _visibleTempKeys();
    var railAct = _activeAct === 'all' ? 'all' : _activeAct;
    var railActCount = _activeAct === 'all' ? _ACTS.length : 1;
    for (var o = 0; o < TAXONOMY.ORDER.length; o++) {
      var key = TAXONOMY.ORDER[o];
      // A category the selected style does not carry is not offered at all —
      // the style card has already said what is in the pack, and a tab for a
      // column that column's requirement path has already emptied is a tab to
      // nothing. `_catInRail` adds the one trip FACT on top of the shape: no
      // companion coming, no Companion tab.
      if (!_catInRail(key)) continue;
      var cat = CATS[key];
      var filled = _countFilled(key, railAct, railBandKeys);
      var total = railBandKeys.length * railActCount * cat.cols.length;
      var pct = total ? Math.round((filled / total) * 100) : 0;
      // Badge counters follow the active search + quick filters AND the
      // optimization mode — the rail states what the matrix is actually
      // showing (the mode-filtered table view), not the raw closet total.
      var viewItems = _railViewItems(key, actsFor(key));
      var totalWt = 0;
      for (var w = 0; w < viewItems.length; w++) totalWt += _wtNum(viewItems[w]) || _wtG(viewItems[w]);
      var wtLabel = totalWt >= 1000 ? (totalWt / 1000).toFixed(2) + ' kg' : Math.round(totalWt) + ' g';
      html += '<button type="button" class="gop-cat-tab' + (key === _activeCat ? ' active' : '') + '" data-gop-cat="' + _esc(key) + '" style="--cat-c:' + cat.color + '">' +
        '<span class="gop-ico">' + cat.icon + '</span>' +
        '<div class="gop-cat-body">' +
            '<span class="gop-nm">' + _esc(_catLabel(key)) + '</span>' +
          '<div class="gop-cat-meta">' +
            '<span class="gop-cnt">' + viewItems.length + ' ' + _t('panel.gearOptimizer.items', 'items') + '</span>' +
            _catRailAxisHtml(key) +
            '<span class="gop-cat-wt">' + wtLabel + '</span>' +
          '</div>' +
        '</div>' +
        '<span class="gop-fill" style="width:' + Math.max(pct, 2) + '%"></span>' +
      '</button>';
    }
    return html;
  }

  // In a filtered simulator view, compare the wildcard sock with the best
  // same-band activity-mismatch reuse. Whichever is lighter is the one sock
  // shown in the live cell; the wildcard is not left in a separate Any row.
  // This keeps the matrix to one visible sock instead of showing a wildcard
  // beside a heavier reuse (or the reverse). Keep the rule scoped to an
  // explicitly selected activity + simulator band; an All-activity matrix
  // still needs each wildcard item for activities without a compatible reuse.
  function _bestSocksReuse(items, simBand, actKey) {
    var bestReuse = null;
    for (var j = 0; j < items.length; j++) {
      var candidate = items[j];
      if (!candidate || candidate.layer !== 'socks') continue;
      if (candidate.temp.indexOf('any') !== -1 || candidate.temp.indexOf(simBand) === -1) continue;
      if (candidate.act.indexOf('any') !== -1 || candidate.act.indexOf(actKey) !== -1) continue;
      if (!bestReuse || _wtG(candidate) < _wtG(bestReuse)) bestReuse = candidate;
    }
    return bestReuse;
  }

  function _isPromotedAnySocks(item, tempKey, actKey, items) {
    if (_activeCat !== 'Clothing' || _activeAct === 'all' || _mode !== 'ultralight') return false;
    if (!item || item.layer !== 'socks' || item.temp.indexOf('any') === -1) return false;
    if (tempKey !== _bandForTemp(_simTemp) || actKey !== _activeAct) return false;
    if (!_matches(item, tempKey, actKey)) return false;
    var bestReuse = _bestSocksReuse(items, tempKey, actKey);
    return !!bestReuse && _wtG(item) < _wtG(bestReuse);
  }

  function _preferLighterSocksReuse(items, simBand, actKey, strategyMode) {
    var mode = strategyMode || _mode;
    if (_activeCat !== 'Clothing' || _activeAct === 'all' || mode !== 'ultralight') return items;
    var out = items.slice();
    for (var i = out.length - 1; i >= 0; i--) {
      var anySocks = out[i];
      if (!anySocks || anySocks.layer !== 'socks' || anySocks.temp.indexOf('any') === -1) continue;
      var bestReuse = _bestSocksReuse(out, simBand, actKey);
      if (bestReuse && _wtG(bestReuse) < _wtG(anySocks)) out.splice(i, 1);
    }
    return out;
  }

  // ═══ Matrix view ════════════════════════════════════════════════════════
  function _matrixHtml() {
    var cat = CATS[_activeCat];
    var viewItems = _searchFiltered(cat.items);
    _matrixCtx = [];
    // Row sort (Full Matrix): temperature bands run coldest→warmest by
    // default ('asc'); Warmest first reverses them. Activities inside each
    // band keep the canonical axis order unless the user picks A–Z / Z–A
    // (label sort). Only row EMISSION is affected — coverage math stays on
    // the full _ACTS axis (it is order-independent).
    var temps = TEMPS.slice();
    // The Active Trip Simulator narrows the matrix to the one band its forecast
    // names — in every mode, so Manual's temperature pill filters the same rows
    // the other modes do. Manual's exemption is the trip SHAPE
    // (`_simShapeFilters`), never the forecast.
    var isSimFiltered = _simActive();
    if (isSimFiltered) {
      var curSimBandKey = _bandForTemp(_simTemp);
      temps = temps.filter(function (t) { return t.key === curSimBandKey; });
      if (_activeCat === 'Clothing' && _activeAct !== 'all') {
        viewItems = _preferLighterSocksReuse(viewItems, curSimBandKey, _activeAct);
      }
    }
    if (_sortTempDir === 'desc') temps.reverse();
    var acts = _ACTS;
    if (_sortActDir !== 'order') {
      acts = _ACTS.slice();
      var actDir = _sortActDir === 'desc' ? -1 : 1;
      acts.sort(function (a, b) { return actDir * String(a.label).localeCompare(String(b.label)); });
    }
    // When filtering by a single activity the Activity column is redundant
    // (every row shows the same activity) — hide it. A category with no
    // activity axis collapses to one 'any' row per temperature, so the column
    // is redundant there too.
    var showAct = _activeAct === 'all' && _catHasActivityAxis(_activeCat);
    // Coverage states come from the full closet; during a search they would
    // contradict what the cells show, so hide them (search = pure lookup).
    var showState = !_searchQ;
    var nCols = cat.cols.length + (showAct ? 2 : 1);
    // Project the pinned Any group through the same activity axis as its
    // cells. An any-temperature item for another activity must not create a
    // synthetic header/row full of empty create buttons.
    var anyItems = [];
    var simBandKey = curSimBandKey || '';
    for (var anyItemIdx = 0; anyItemIdx < viewItems.length; anyItemIdx++) {
      var anyItem = viewItems[anyItemIdx];
      if (!anyItem || anyItem.temp.indexOf('any') === -1) continue;
      var visibleForAct = false;
      for (var anyActIdx = 0; anyActIdx < acts.length; anyActIdx++) {
        if (_activeAct !== 'all' && acts[anyActIdx].key !== _activeAct && acts[anyActIdx].key !== 'any') continue;
        if (_isPromotedAnySocks(anyItem, simBandKey, acts[anyActIdx].key, viewItems)) continue;
        if (!_matches(anyItem, 'any', acts[anyActIdx].key)) continue;
        visibleForAct = true;
        break;
      }
      if (visibleForAct) anyItems.push(anyItem);
    }
    // Row-sort controls live on the headers: Temperature toggles
    // coldest-first ⇄ warmest-first (▲/▼), Activity cycles canonical order
    // → A–Z → Z–A. Only row EMISSION is affected — coverage math stays on
    // the canonical axes (order-independent).
    var tempArrow = _sortTempDir === 'asc' ? '▲' : '▼';
    var tempSortTxt = _sortTempDir === 'asc' ? _t('panel.gearOptimizer.sortColdest', 'Coldest first — click to sort warmest first') : _t('panel.gearOptimizer.sortWarmest', 'Warmest first — click to sort coldest first');
    var actArrow = _sortActDir === 'order' ? '⇅' : (_sortActDir === 'asc' ? '▲' : '▼');
    var actSortTxt = _sortActDir === 'order' ? _t('panel.gearOptimizer.sortCanonical', 'Canonical order — click for A–Z') : (_sortActDir === 'asc' ? _t('panel.gearOptimizer.sortAz', 'A–Z — click for Z–A') : _t('panel.gearOptimizer.sortZa', 'Z–A — click to restore canonical order'));
    // ONE BAND VISIBLE => NO PINNED ANY GROUP (user report: "if we have an any
    // temp element and a specially best at item, we are showing both instead of
    // picking 1" — a long sleeve in the Any row beside a tee in the >20 row).
    // The band row already answers "what do I pack at this temperature": it
    // prefers the band-rated item and promotes a wildcard only when that is the
    // layer's only answer. The pinned group earns its place only when the matrix
    // shows more than one band, where "any temperature" is real information.
    // The column counts read this too, so a badge cannot promise a chip from a
    // row that is not on screen.
    var showAnyGroup = _anyGroupShown() && anyItems.length > 0;
    var html = '<thead><tr>' +
      '<th aria-sort="' + (_sortTempDir === 'asc' ? 'ascending' : 'descending') + '"><button type="button" class="gop-th-sort" data-sort-temp="1" title="' + _t('panel.gearOptimizer.sortRowsByTemp', 'Sort rows by temperature —') + ' ' + tempSortTxt + '">' + _t('panel.gearOptimizer.temperature', 'Temperature') + ' <span class="gop-th-sort-arrow" aria-hidden="true">' + tempArrow + '</span></button></th>' +
      (showAct ? '<th aria-sort="' + (_sortActDir === 'order' ? 'none' : (_sortActDir === 'asc' ? 'ascending' : 'descending')) + '" style="min-width:92px"><button type="button" class="gop-th-sort" data-sort-act="1" title="' + _t('panel.gearOptimizer.sortActivities', 'Sort activities —') + ' ' + actSortTxt + '">' + _t('panel.gearOptimizer.activity', 'Activity') + ' <span class="gop-th-sort-arrow" aria-hidden="true">' + actArrow + '</span></button></th>' : '');
    for (var c = 0; c < cat.cols.length; c++) {
      var col = cat.cols[c];
      // Count the distinct items this matrix can actually display, not every
      // closet item carrying the layer. The simulator may show only one
      // temperature band, so a second pack that only matches a hidden band
      // must not inflate the column badge.
      var n = 0;
      var counted = {};
      var addCounted = function (item) {
        var countName = item && (item.name || item.item || '');
        if (countName && !counted[countName]) { counted[countName] = true; n++; }
      };
      // Count the chips the selected cells can actually render. The verdict
      // for each cell comes from THE resolver, never from a sixth private scan
      // of the hit/reuse rule: that is the only way a badge can agree with a
      // cell that is empty because the layer is OPTIONAL (reuse is
      // requirement-scoped) while its neighbour shows the reuse chip of a
      // required gap, and it is why a column badge can no longer promise chips
      // its cells do not draw.
      var countCells = [];
      var anyRow = showAnyGroup;
      if (anyRow) {
        for (var ac = 0; ac < acts.length; ac++) {
          if (_activeAct !== 'all' && acts[ac].key !== _activeAct && acts[ac].key !== 'any') continue;
          countCells.push({ tempKey: _anyRowTempKey(), actKey: acts[ac].key, anyOnly: true });
        }
      }
      for (var ct0 = 0; ct0 < temps.length; ct0++) {
        for (var ac0 = 0; ac0 < acts.length; ac0++) {
          if (_activeAct !== 'all' && acts[ac0].key !== _activeAct && acts[ac0].key !== 'any') continue;
          countCells.push({ tempKey: temps[ct0].key, actKey: acts[ac0].key, anyOnly: false });
        }
      }
      for (var cc = 0; cc < countCells.length; cc++) {
        var cell = countCells[cc];
        var resolvedCell = _resolveCell(_activeCat, col.key,
          cell.anyOnly ? 'any' : cell.tempKey, cell.actKey,
          { anyOnly: cell.anyOnly, pool: viewItems, sub: (col.splitBySub && col.sub) ? col.sub : '' });
        if (_mode === 'ultralight') {
          // The exact pick chain its cell uses: scoped candidates first, then
          // the scoped reuse, the cross-category fill and a suggestion.
          var bestUl = _lightestOf(resolvedCell.cellCands.concat(resolvedCell.reuse))
            || _lightestOf(resolvedCell.xReuse) || _lightestOf(resolvedCell.sugs);
          // A split column counts only the chips it draws.
          if (bestUl && _chipInColumn(bestUl, col)) addCounted(bestUl);
        } else if (_mode === 'recommended') {
          // What the cell DRAWS: a direct hit, else the reuse chip; the
          // curated suggestion appears only when no owned item answers the
          // layer (a risky reuse suppresses it too).
          var bestCell = _bestItem(resolvedCell.hits.filter(resolvedCell.renderInCell));
          if (bestCell) addCounted(bestCell);
          else {
            if (resolvedCell.reuse.length) addCounted(resolvedCell.reuse[0]);
            if (!resolvedCell.blockingReuse) {
              for (var cs = 0; cs < resolvedCell.sugs.length; cs++) addCounted(resolvedCell.sugs[cs]);
            }
          }
        } else {
          var drawnHits = resolvedCell.hits.filter(resolvedCell.renderInCell);
          for (var mh = 0; mh < drawnHits.length; mh++) addCounted(drawnHits[mh]);
        }
      }
      html += '<th><span class="gop-layer-ico">' + col.ico + '</span>' + _esc(col.label) + '<span class="gop-col-count">' + n + '</span></th>';
    }
    html += '</tr></thead><tbody>';

    // Pinned "Any temperature" group — wildcard items apply to every temp,
    // so render them once instead of repeating them in all 8 temp rows.
    // In ultralight the lightest pick already surfaces any-temp items in every
    // row, so the pinned wildcard group is redundant — hide it.
    if (showAnyGroup) {
      html += '<tr class="gop-temp-group gop-tg-any"><td colspan="' + nCols + '">' +
        '<span class="gop-tg-left">' +
          '<span class="gop-tg-ico">✨</span>' +
          '<span class="gop-tg-name" style="color:var(--gop-purple)">' + _esc(_t('panel.gearOptimizer.anyTemperature', 'Any °C')) + '</span>' +
        '</span></td></tr>';
      for (var a = 0; a < acts.length; a++) {
        if (_activeAct !== 'all' && acts[a].key !== _activeAct && acts[a].key !== 'any') continue;
        var ar = acts[a];
        html += '<tr class="gop-rule-row gop-tg-any-row">' +
          '<td><div class="gop-cell-combo">' +
            '<span class="gop-row-state gop-row-state--any" title="' + _escAttr(_t('panel.gearOptimizer.anyTempRowTitle', 'Any-temperature item — counts as covered at every temperature')) + '">✳</span>' +
            (showAct ? '' : '<span class="gop-combo-temp" style="color:var(--gop-purple)">✨ ' + _esc(_t('panel.gearOptimizer.anyShort', 'Any')) + '</span>') +
          '</div></td>' +
          (showAct ? '<td><div class="gop-cell-combo gop-cell-combo--act">' +
            '<span class="gop-combo-act"><span class="gop-act-badge gop-ab-' + ar.cls + '">' + ar.icon + ' ' + _esc(_actDisplay(ar.key)) + '</span></span>' +
          '</div></td>' : '');
        for (var c1 = 0; c1 < cat.cols.length; c1++) {
          html += '<td>' + _cellHtml(_activeCat, viewItems, cat.cols[c1], _anyRowTempKey(), ar.key, true) + '</td>';
        }
        html += '</tr>';
      }
    }

    for (var t = 0; t < temps.length; t++) {
      var tr = temps[t];
      // Group headers only make sense when all activities are shown — when
      // filtering by a single activity the row header already carries the
      // temperature, so skip the redundant group row. A category with no
      // activity axis has ONE row per temperature (the row itself states the
      // temperature), so the header is redundant there too (user request
      // 2026-12-15: "if there is only one row per temperature, we can hide
      // <tr class="gop-temp-group"> as it is redundant").
      if (_activeAct === 'all' && acts.length > 1) {
        html += '<tr class="gop-temp-group" style="--tg-c:' + tr.color + '"><td class="gop-tg-label-cell">' +
          '<span class="gop-tg-left">' +
            '<span class="gop-tg-ico">' + tr.icon + '</span>' +
            '<span class="gop-tg-name" style="color:' + tr.color + '">' + _esc(tr.label) + '</span>' +
          '</span></td>' +
          (showAct ? '<td class="gop-tg-spacer-cell"></td>' : '');
        // One empty cell per layer column keeps the header row aligned with
        // the data rows below (the essential-layer ★ markers were removed).
        for (var c3 = 0; c3 < cat.cols.length; c3++) {
          html += '<td class="gop-tg-ess-cell"></td>';
        }
        html += '</tr>';
      }
      for (var a2 = 0; a2 < acts.length; a2++) {
        if (_activeAct !== 'all' && acts[a2].key !== _activeAct && acts[a2].key !== 'any') continue;
        var ar2 = acts[a2];
        var st = _coverageState(_activeCat, tr.key, ar2.key);
        var frac = showState ? _coverageFraction(_activeCat, tr.key, ar2.key) : null;
        // Show Gaps off → drop ALL row state badges, including the ✓ covered
        // one (user request: the covered mark is part of the gap indicators,
        // so it only appears when Show Gaps is on).
        var showBadge = showState && _showGaps;
        html += '<tr class="gop-rule-row" style="--tg-c:' + tr.color + '">' +
          '<td><div class="gop-row-meta">' +
            '<div class="gop-cell-combo' + (showAct ? ' gop-cell-combo--state' : '') + '">' +
              (showBadge
                ? '<span class="gop-row-state gop-row-state--' + st + '" title="'
                  // "0/0 layers ()" is a fraction with an empty denominator
                  // and an empty parenthetical — it reads as a broken claim.
                  // A category that requires nothing gets the honest sentence
                  // instead, which is also the answer to "but my any-temp pack
                  // does cover this".
                  + (frac.total
                    ? STATE_LABEL[st] + ' — ' + frac.satisfied + '/' + frac.total + ' layers'
                      + (frac.reuse ? ' (' + _esc(_t('panel.gearOptimizer.reuseByCount', '{n} by reuse').replace('{n}', frac.reuse)) + ')' : '')
                      + ' (' + _esc(_reqLayerLabels(_activeCat, tr.key)) + ')'
                    : _esc(_noRequirementNote(_activeCat)))
                  + '">' + STATE_MARK[st] + '</span>'
                : '') +
              (showAct ? '' : '<span class="gop-combo-temp">' + tr.icon + ' ' + _esc(tr.label) + '</span>') +
            '</div>' +
            '<button type="button" class="btn-row-preview" data-open-anatomy-temp="' + tr.key + '" data-open-anatomy-act="' + ar2.key + '" title="' + _t('panel.gearOptimizer.previewAnatomy', 'Preview Layering Anatomy for') + ' ' + _esc(tr.label) + ' ' + _esc(ar2.label) + '" aria-label="' + _t('panel.gearOptimizer.previewAnatomy', 'Preview Layering Anatomy for') + ' ' + _esc(tr.label) + ' ' + _esc(ar2.label) + '"><span aria-hidden="true">🥼</span></button>' +
          '</div></td>' +
          (showAct ? '<td><div class="gop-cell-combo gop-cell-combo--act">' +
            '<span class="gop-combo-act"><span class="gop-act-badge gop-ab-' + ar2.cls + '">' + ar2.icon + ' ' + _esc(ar2.label) + '</span></span>' +
          '</div></td>' : '');
        for (var c4 = 0; c4 < cat.cols.length; c4++) {
          html += '<td>' + _cellHtml(_activeCat, viewItems, cat.cols[c4], tr.key, ar2.key, false) + '</td>';
        }
        html += '</tr>';
      }
    }
    html += '</tbody>';
    return html;
  }

  // ═══ Kit checklist view (Shelter / Cook / Essentials / Other) ════════════
  // Which items does this kit layer's card SHOW? Shared by _kitHtml
  // (render) and _railViewItems (the rail badge), so the two surfaces can
  // never disagree about the optimization-mode rules: manual = closet
  // only; recommended = closet first, with search-ok suggestions filling
  // ONLY layers the closet cannot cover; ultralight = one lightest pick
  // (closet first, suggestion only when the layer has nothing). A kit
  // layer is the compatibility boundary: once the closet has an item in
  // that layer, the catalog recommendation is the same usable role, not a
  // missing purchase. Returns null when the card is skipped (manual with
  // no closet item, or nothing at all to show).
  function _kitLayerPicks(catKey, layer, pool) {
    // Active Trip Simulator is the only source of the condition-alternative gate.
    // With it OFF, the kit is a complete catalog/checklist: all shelter
    // systems and all available layers remain visible. With it ON, the
    // simulator's band + the active strategy pick the shelter system (Tent
    // throughout the mild bands, Tarp for Ultralight at 15–18 °C, Bivy above
    // 18 °C) and the shared GearKit lookup filters the remaining suggestions
    // to that live condition.
    var simFiltersActive = _simActive() && _mode !== 'manual';
    var kitBand = simFiltersActive ? _bandForTemp(_simTemp) : null;
    var shelterSystem = null;
    if (simFiltersActive && catKey === 'Shelter' && ['tent', 'tarp', 'bivy'].indexOf(layer) !== -1) {
      // The band AND the mode choose the system, through the SAME engine seam
      // the Active Trip list uses. This used to restate a mode-only ternary
      // with Recommended pinned to 'tent', so a warm simulated trip was
      // offered a tent the catalog has no answer for at that band while the
      // pack said bivy — and a GearKit-less load would additionally show a
      // shelter card the engine selects nothing from. The fallback mirrors the
      // same table, kept for that load only.
      shelterSystem = (GK && typeof GK.shelterSystemForBand === 'function')
        ? GK.shelterSystemForBand(kitBand, _mode)
        : (kitBand === 'gt18') ? 'bivy'
        : (kitBand === 'range15_18' && _mode === 'ultralight') ? 'tarp'
        : 'tent';
      if (layer !== shelterSystem) return null;
    }

    // SUN-ONLY OWNED GEAR — the same owned half of GearKit's `sunOnly` gate the
    // matrix cells apply (see `_resolveCell`): an owned pair of sunglasses must
    // not fill the always-required accessory role on a trip that states no UV.
    var sunFires = !!(GK && typeof GK.sunProtectionFires === 'function'
      && GK.sunProtectionFires(_simUvi, null));
    if (!sunFires && GK && typeof GK.isSunOnlyItem === 'function') {
      pool = pool.filter(function (it) { return !GK.isSunOnlyItem(it); });
    }
    // The activity chip narrows the whole pool (owned + catalog), so the card
    // and the advice it carries answer the same question.
    if (_activeAct !== 'all') pool = pool.filter(function (it) { return _itemFitsAct(it, _activeAct); });
    var items = [];
    for (var i = 0; i < pool.length; i++) if (pool[i].layer === layer) items.push(pool[i]);
    // OWNED gear is trimmed by the trip's shape too, and this is the seam that
    // decides it. The catalog lookup already refused to SUGGEST a role the
    // shape drops, but a suggestion is only ever a purchase — the role comes
    // back the moment the user owns one, because `items` is built straight off
    // the closet pool with no shape question asked. That is exactly how a
    // day fastpack's checklist carried a `🔦 Headlamp` card: `light` is not a
    // catalog suggestion at all (it never appears in `suggestFor`), so no
    // amount of catalog trimming could ever have removed it, and a `null` shape
    // would have let a stove through the same way. The card is the TRIP's
    // planned kit and its header counts a weight, so a role this trip does not
    // carry is not in it — owned or bought. `_railViewItems` reads the same
    // picks, so the rail badge cannot disagree.
    // …and the Manual exemption above (`_simShapeFilters`) reaches the ROLE
    // half too: a tab we just stopped hiding must not open onto a card whose
    // roles were trimmed for a trip the user is not planning. Only the live
    // simulator's shape is exempt — with it OFF the panel still plans a day
    // fastpack everywhere else, so the trim stays (unchanged behavior).
    var shapeTrim = [];
    if (!(_simActive() && _mode === 'manual')) {
      shapeTrim = (GK && typeof GK.shapeTrimmedLayers === 'function')
        ? GK.shapeTrimmedLayers(_simShape(), catKey)
        : [];
    }
    if (shapeTrim.length) {
      items = items.filter(function (it) { return shapeTrim.indexOf(it.layer) === -1; });
    }
    var suggs = [];
    // THE SIMULATOR IS THE FILTER (user direction 2026-12-02: "if live simulator
    // is disabled, we need to show ALL the recommendations. the live simulator
    // is just a filter"). WITH it OFF there is no scenario to project, so the
    // card asks the engine for the COMPLETE catalogue answer — every band and
    // every activity — instead of the one band + one activity the closed drawer
    // still remembers. That used to lose the answer twice over: `suggestFor(…,
    // 'any', …)` reads 'any' as the literal any-temperature AXIS (so no
    // band-rated row could appear at all), and the ACTIVE activity narrowed the
    // rest — a closed simulator resets it to 'all', i.e. the hiking default,
    // which is how the Pack row lost its `Running Belt 1 L` and answered with
    // the daypack. Shelter was the one category with a whole-catalogue escape;
    // every kit category asks the same question now.
    var kitAct = _activeAct === 'all' ? 'hiking' : _activeAct;
    // The SHAPE goes to the engine with the mode + weather: an omitted shape
    // is the day default, which is how this call silently dropped the
    // overnight-only catalog entries (the carry layer's Backpack) from every
    // simulated trip. `_simShape()` is the simulator's own trip style — the
    // same value the requirement spec above is computed with.
    var ss;
    if (!simFiltersActive && GK && typeof GK.suggestForComplete === 'function') {
      ss = GK.suggestForComplete(catKey, kitAct, _mode, _simShape(), _simWeatherCatalogInput(), _catalogOpts());
    } else if (GK && typeof GK.suggestFor === 'function') {
      ss = GK.suggestFor(catKey, simFiltersActive ? kitBand : 'any', kitAct, _mode, _simShape(), _simWeatherCatalogInput(), _catalogOpts());
    } else {
      ss = SUGGEST[catKey] || [];
    }
    // WITH the simulator ON, a category the trip's SHAPE leaves out has no
    // picks at all — that verdict is the ENGINE's (`suggestFor` gates on
    // `categoryInShape`, and `_catalogOpts()` only opts out when there is no
    // trip to project), so nothing is re-decided here.
    for (var s = 0; s < ss.length; s++) if (ss[s].layer === layer && _searchOk(ss[s])) suggs.push(ss[s]);
    // Kit cards follow the same owned-name contract as the matrix cells.
    suggs = _sugsFor(_dropOwnedSugs(catKey, suggs));
    if (!items.length && (_mode === 'manual' || !suggs.length)) return null;
    if (_mode !== 'manual' && GK && typeof GK.selectStrategyItems === 'function') {
      // The optimizer does not own a second recommendation policy. Every kit
      // layer — not only stove — goes through the same declarative cardinality
      // projection as the Active Trip list. With the simulator off this still
      // chooses one item per visible role, but leaves the complete Tent/Tarp/
      // Bivy catalog visible because there is no live condition to choose one.
      var policyOpts = {
        mode: _mode,
        tempKey: kitBand || 'any',
        actKey: kitAct,
        matchBand: simFiltersActive,
        applyShelterStrategy: simFiltersActive
      };
      var selectedItems = GK.selectStrategyItems(Object.assign({}, policyOpts, { closetItems: items }));
      items = items.filter(function (item) { return selectedItems.indexOf(item) !== -1; });
      // …and the SUGGESTIONS keep their cardinality with the simulator ON only.
      // With it OFF a role lists the WHOLE catalogue answer — "ALL the
      // recommendations" — so collapsing `carry` to one pick is exactly the
      // loss this seam exists to stop (the running belt beside the daypack).
      if (simFiltersActive) {
        var suggestionCandidates = suggs.map(function (item) {
          return Object.assign({}, item, { category: catKey });
        });
        var selectedSuggestions = GK.selectStrategyItems(Object.assign({}, policyOpts, { closetItems: suggestionCandidates }));
        var selectedSuggestionNames = {};
        for (var spi = 0; spi < selectedSuggestions.length; spi++) {
          selectedSuggestionNames[selectedSuggestions[spi].name] = true;
        }
        suggs = suggs.filter(function (item) { return selectedSuggestionNames[item.name]; });
      }
    }
    // Ultralight is a WEIGHT-FIRST strategy, and with a live scenario that is a
    // single pick per role. With the simulator OFF it is a FILTER on the
    // catalogue, not a pick: the card lists every ultralight recommendation the
    // engine answers with (its own mode policy already chose the UL rows —
    // Trash Bag Liner, UL Sleeping Bag, UL Insulated Pants), instead of
    // collapsing them to the lightest one and dropping the rest (user request
    // 2026-12-02: "or if ultralight is selected we do the same but ultralight
    // focus"). The lightest pick is still what a live trip projects.
    if (_mode === 'ultralight' && simFiltersActive) {
      var best = _lightestOf(items) || _lightestOf(suggs);
      if (!best) return null;
      return { items: [], suggs: [], pick: best, pickIsSug: items.indexOf(best) === -1 };
    }
    if (_mode === 'ultralight') {
      if (!items.length && !suggs.length) return null;
      return { items: items, suggs: items.length ? [] : suggs, pick: null, pickIsSug: false };
    }
    return {
      items: items,
      // Recommendations fill genuine gaps only. Without this gate every
      // owned Map/First Aid/Headlamp/Repair/Sun item was rendered beside
      // the identically named catalog suggestion and falsely marked NOT
      // IN CLOSET (user report).
      suggs: _mode === 'recommended' && !items.length ? suggs : [],
      pick: null,
      pickIsSug: false
    };
  }

  // The category rail and the kit header answer the same question with two
  // different projections: the rail counts the category's view inventory, the
  // kit header counts the items the kit projection actually shows. Share the
  // activity axis rule, then let the kit header stand only when it adds a
  // different count/weight; when both say the same thing, the rail is enough.
  function _railActsFor(key) {
    if (!_activitiesPluginEnabled()) return [{ key: 'any' }];
    // THE MATRIX'S OWN AXIS. Each tab is projected on exactly the axis its cells
    // would be drawn on — `_activityAxis` is the one function that builds it
    // (the active category's copy is `_ACTS`), so the count and the weight can
    // no longer describe a different set of rows than the table below them.
    //
    // This used to fall back to a single 'any' pseudo-row for every category
    // whose ENGINE PROFILE has no activity axis, while the matrix still drew a
    // row per activity: the rail then dropped every band-rated row the table
    // showed (user report 2026-12-13: "the pills badge counters and weight are
    // wrong, don't match the table info or data" — Pack read 150 g over 4 items
    // above a matrix carrying eight).
    return _activityAxis(key);
  }

  function _kitHtml() {
    var cat = CATS[_activeCat];
    var viewItems = _searchFiltered(cat.items);
    var picks = [];
    var visible = {};
    var visibleItems = [];
    var totalWt = 0;
    for (var c = 0; c < cat.cols.length; c++) {
      var p = _kitLayerPicks(_activeCat, cat.cols[c].key, viewItems);
      if (!p) continue;
      picks.push({ col: cat.cols[c], pick: p });
      var entries = p.pick ? [p.pick] : p.items.concat(p.suggs);
      for (var e = 0; e < entries.length; e++) {
        var item = entries[e];
        var name = String(item && item.name || '');
        if (!name || visible[name]) continue;
        visible[name] = true;
        visibleItems.push(item);
        totalWt += _wtNum(item) || _wtG(item);
      }
    }
    var railItems = _railViewItems(_activeCat, _railActsFor(_activeCat));
    var railWt = 0;
    for (var rw = 0; rw < railItems.length; rw++) railWt += _wtNum(railItems[rw]) || _wtG(railItems[rw]);
    var sameSummary = railItems.length === visibleItems.length
      && Math.round(railWt) === Math.round(totalWt);
    // EMPTY KIT. The kit projection advises roles, so an empty closet is
    // normally still an answer (an Essentials pick renders as a suggestion).
    // But a category with no gear and no role to advise draws nothing at all:
    // the shipped case is Other, 0 items in a fresh trip, where the panel
    // rendered the rail, a blank kit view and no explanation — it read as a
    // broken panel rather than an empty category (user report 2026-11-25: "if 0
    // we need an empty state in the gop-kit-view"). The copy and the way out
    // are the matrix empty view's own (`#gop-empty-clear` is wired once), so
    // the two views cannot disagree about what an empty view says.
    if (!picks.length) {
      // "No gear matches this view" is only true when the category HAS gear to
      // narrow: a category that holds nothing says that, whatever the activity.
      var narrowedKit = cat.items.length > 0 && (_searchQ !== '' || _activeAct !== 'all'
        || _activeFilterCount());
      return '<div class="gop-empty" id="gop-kit-empty" role="status">' +
        '<strong>' + _esc(narrowedKit
          ? _t('panel.gearOptimizer.emptyFilteredTitle', 'No gear matches this view')
          : _t('panel.gearOptimizer.emptyCategoryTitle', 'This category has no gear yet')) + '</strong>' +
        (narrowedKit
          ? '<button type="button" class="gop-empty-clear" id="gop-empty-clear">' + _t('panel.gearOptimizer.emptyClear', 'Clear filters') + '</button>'
          : '<span>' + _t('panel.gearOptimizer.emptyAddGear', 'Add gear from the Gear Closet to fill this category.') + '</span>') +
        '</div>';
    }
    var html = '';
    if (!sameSummary) {
      html += '<div class="gop-kit-head">' +
        '<span class="gop-kit-ico">' + cat.icon + '</span>' +
        '<span class="gop-kit-name">' + _esc(_activeCat) + '</span>' +
        '<span class="gop-kit-meta">' + visibleItems.length + ' ' + _t('panel.gearOptimizer.item', 'item') + (visibleItems.length === 1 ? '' : 's') + ' · ' + totalWt + ' g ' + _t('panel.gearOptimizer.total', 'total') + '</span>' +
      '</div>';
    }
    html += '<div class="gop-role-list">';
    for (var pi = 0; pi < picks.length; pi++) {
      var col = picks[pi].col;
      var pick = picks[pi].pick;
      var rowChips = '';
      if (pick.pick) {
        rowChips += _ultraChipHtml(pick.pick, cat.icon, pick.pickIsSug, '');
      } else {
        for (var k = 0; k < pick.items.length; k++) rowChips += _kitChipHtml(pick.items[k], cat.icon);
        for (var s2 = 0; s2 < pick.suggs.length; s2++) rowChips += _sugChipHtml(pick.suggs[s2], cat.icon);
      }
      html += _roleRowHtml(_activeCat, col, rowChips);
    }
    html += '</div>';
    return html;
  }

  // ═══ ONE role row (docs §14.5) ══════════════════════════════════════════
  // The kit categories rendered a CARD per column while the matrix rendered
  // ROWS, so the same category answered "what is this role" two ways. One builder
  // emits the row now.
  //
  // A kit row carries NO band cells, and that is deliberate rather than
  // unfinished: a kit role is projected at ONE band, so a per-band cell would be
  // a second answer to a question already answered. Because the cells are absent,
  // the row states WHY — and the reason is the engine's profile (§14.4), never a
  // guess:
  //   • a TIER adds it → the tier's own trigger IS its line, so Shelter's ground
  //     and Cook's winter-fuel keep "≤ 1 °C" instead of being flattened into
  //     "always carried";
  //   • it is a member of an `anyOf` group → one of N systems the trip picks from;
  //   • it is a BASE role → required at every band the shape keeps: always carried;
  //   • none of the above → the ladder never requires it here, which is the
  //     engine's own second tier word (`TIER.OPTIONAL`) and not a fourth label.
  function _roleWhyHtml(catKey, layer) {
    var profile = _catProfile(catKey);
    if (!profile) return null;
    for (var i = 0; i < profile.tierAdds.length; i++) {
      if (String(profile.tierAdds[i] || '').split(' + ').indexOf(layer) === -1) continue;
      var trigger = profile.tierTriggers[i];
      return { text: trigger, title: _t('panel.gearOptimizer.rowTierTitle', 'Required from {trigger}').replace('{trigger}', trigger) };
    }
    for (var g = 0; g < profile.anyOfGroups.length; g++) {
      var group = profile.anyOfGroups[g];
      if (group.indexOf(layer) === -1) continue;
      return {
        text: _t('panel.gearOptimizer.rowAlt', 'one of {n} systems').replace('{n}', String(group.length)),
        title: _t('panel.gearOptimizer.rowAltTitle', 'One of {n} alternatives — the trip takes one').replace('{n}', String(group.length))
      };
    }
    if (profile.baseLayers.indexOf(layer) !== -1) {
      return {
        text: _t('panel.gearOptimizer.rowAlways', 'always carried'),
        title: _t('panel.gearOptimizer.rowAlwaysTitle', 'Required at every temperature band')
      };
    }
    return {
      text: _t('panel.gearOptimizer.rowOptional', 'optional'),
      title: _t('panel.gearOptimizer.rowOptionalTitle', 'Not required — carried when the trip asks for it')
    };
  }

  function _roleRowHtml(catKey, col, chipsHtml) {
    var why = _roleWhyHtml(catKey, col.key);
    return '<div class="gop-role-row" data-gop-role="' + _escAttr(col.key) + '">' +
      '<div class="gop-role-label">' + col.ico + ' ' + _esc(col.label) + '</div>' +
      '<div class="gop-role-items"><div class="gop-cell-chips">' + chipsHtml + '</div></div>' +
      (why ? '<div class="gop-role-why" title="' + _escAttr(why.title) + '">' + _esc(why.text) + '</div>' : '') +
      '</div>';
  }

  // The Compact Spans card's COVERAGE badge — the SAME vocabulary the matrix
  // row badge uses (`_coverageState` + STATE_MARK/STATE_LABEL + the
  // `gop-row-state` classes), so a card says "covered / partial / no gear" the
  // same way a row does and no second indicator had to be invented.
  //
  // Why it is needed: Compact Spans had no state badge at all. A card whose
  // required layers were all present and a card missing two of them looked
  // identical unless you read every row's ⚠️ line, and the hero's coverage
  // figures — which count `gop-row-state--*` occurrences in the rendered view
  // — were structurally always empty in this view. One badge fixes both.
  //
  // Gated on Show Gaps for the same reason the matrix badge is (the covered
  // mark is part of the gap indicators), and on there being no search, because
  // a filtered card is not the whole category and its coverage fraction would
  // be a statement about the filter rather than about the trip.
  //
  // No badge when the category requires NOTHING here (`total === 0`): there is
  // no coverage question to answer, and "✗ no gear — 0/0 layers" would be a red
  // claim about a layer set that does not exist. The matrix has no such
  // category × band pairing today, which is why this guard is stated here.
  function compactStateBadge(catKey, tempKey, actKey) {
    if (!_showGaps || _searchQ) return '';
    var frac = _coverageFraction(catKey, tempKey, actKey);
    if (!frac.total) return '';
    var st = _coverageState(catKey, tempKey, actKey);
    return '<span class="gop-row-state gop-row-state--' + st + '" title="' + STATE_LABEL[st] + ' — ' + frac.satisfied + '/' + frac.total + ' layers'
      + (frac.reuse ? ' (' + _esc(_t('panel.gearOptimizer.reuseByCount', '{n} by reuse').replace('{n}', frac.reuse)) + ')' : '')
      + ' (' + _esc(_reqLayerLabels(catKey, tempKey)) + ')">' + STATE_MARK[st] + '</span>';
  }

  // ═══ Compact view ═══════════════════════════════════════════════════════
  function _compactHtml() {
    // ALL is a compact-only projection. Keep the canonical active category
    // underneath so selecting a real category again does not require a
    // special "all" branch everywhere else (kit checks, coverage, persistence).
    if (_compactAll) {
      var allHtml = '';
      var previousCat = _activeCat;
      _compactAll = false;
      for (var allIndex = 0; allIndex < TAXONOMY.ORDER.length; allIndex++) {
        _activeCat = TAXONOMY.ORDER[allIndex];
        allHtml += _compactHtml();
      }
      _activeCat = previousCat;
      _compactAll = true;
      return allHtml;
    }
    var cat = CATS[_activeCat];
    var viewItems = _searchFiltered(cat.items);
    _matrixCtx = [];
    var html = '';
    var simBand = _bandForTemp(_simTemp);
    for (var a = 0; a < _ACTS.length; a++) {
      var ar = _ACTS[a];
      if (_activeAct !== 'all' && ar.key !== _activeAct) continue;
      var span = _spanFor(_activeCat, ar.key);
      if (!span.min && _hasAnyTemperatureItem(viewItems, ar.key)) {
        span = { min: TEMPS[0], max: TEMPS[TEMPS.length - 1] };
      }
      var spanLabel;
      if (span.min && span.max) {
        if (span.min === span.max) {
          spanLabel = '<span class="span-t-point span-cold">' + _esc(span.min.label) + '</span>';
        } else {
          spanLabel = '<span class="span-t-point span-cold">' + _esc(span.min.label) + '</span> <span class="span-arrow">→</span> <span class="span-t-point span-warm">' + _esc(span.max.label) + '</span>';
        }
      } else {
        spanLabel = '<span class="span-none">' + _t('panel.gearOptimizer.noCoverage', 'no coverage') + '</span>';
      }
      html += '<div class="gop-compact-card">' +
        '<div class="gop-compact-head">' +
          '<div class="gop-compact-act-id">' +
            (compactStateBadge(_activeCat, simBand, ar.key)) +
            '<span class="gop-compact-cat-id"><span aria-hidden="true">' + cat.icon + '</span> ' + _esc(_activeCat) + '</span>' +
            '<span class="gop-act-badge gop-ab-lg gop-ab-' + ar.cls + '">' + ar.icon + ' ' + _esc(ar.label) + ' ' + _t('panel.gearOptimizer.system', 'System') + '</span>' +
            '<button type="button" class="btn-row-preview" data-open-anatomy-temp="' + simBand + '" data-open-anatomy-act="' + ar.key + '" title="' + _t('panel.gearOptimizer.previewAnatomy', 'Preview Layering Anatomy for') + ' ' + _esc(ar.label) + '" aria-label="' + _t('panel.gearOptimizer.previewAnatomy', 'Preview Layering Anatomy for') + ' ' + _esc(ar.label) + '"><span aria-hidden="true">🥼</span></button>' +
          '</div>' +
          '<div class="compact-span-badge"><span class="span-lbl">' + _t('panel.gearOptimizer.span', 'Span:') + '</span><span class="span-gradient-track">' + spanLabel + '</span></div>' +
        '</div>' +
        '<div class="gop-compact-layers">';
      for (var c = 0; c < cat.cols.length; c++) {
        var col = cat.cols[c];
        var items = [];
        for (var i = 0; i < viewItems.length; i++) {
          var vi = viewItems[i];
          if (vi.layer === col.key && _chipInColumn(vi, col)
              && (ar.key === 'any' || vi.act.indexOf('any') !== -1 || vi.act.indexOf(ar.key) !== -1)) items.push(vi);
        }
        // The row's COVERAGE claim comes from the resolver, not from "did this
        // row happen to draw a chip". The compact card is a SPAN projection
        // (its chips deliberately ignore the band, because the card states a
        // temperature range), so its chips can be empty while a wildcard item
        // still covers the layer — which is exactly when a "Missing gear for
        // …" line used to appear beside a matrix cell reading the same layer
        // as equipped. Ask the one resolver; state what it says.
        //
        // Its SUGGESTIONS come from there too, and that is the second reason
        // the resolver is asked first: this card used to rebuild the catalog
        // list from `GK.suggestFor` itself and quietly dropped the WEATHER
        // scope, so a wind-only Windbreaker (and, once the storm shell
        // existed, a rain-only 450 g Full Technical Shell) was offered on a
        // clear 30 °C day — the one surface where "only in this weather"
        // meant nothing. A second copy of a scoped question is also how an
        // OPTIONAL column kept a purchase chip after the reuse fill was
        // scoped: the resolver's `sugs` carries the one requirement scope
        // (`scopeAdmits`), the search + owned-name contract, and the band
        // filter (the row lives at the simulator band, so a warm row suggests
        // warm gear — Sun Hoody — not the cold catalog).
        var compactCell = _resolveCell(_activeCat, col.key, simBand, ar.key, { pool: viewItems, sub: (col.splitBySub && col.sub) ? col.sub : '' });
        // A role split across filing subs draws only its own sub's chips; the
        // coverage verdict below stays per LAYER, exactly like the matrix cell.
        var compactCovered = compactCell.covered;
        if (col.splitBySub) {
          compactCovered = _resolveCell(_activeCat, col.key, simBand, ar.key, { pool: viewItems }).covered;
        }
        var inColumn = function (it) { return _chipInColumn(it, col); };
        var suggs = compactCell.sugs.filter(inColumn);
        var chipsHtml = '';
        var rowRisk = false;
        var rowRiskAxes = '';
        if (_mode === 'ultralight') {
          // Compact rows live at the simulator band (simBand) and read the
          // resolver's SCOPED pools — the same ones the matrix cell uses, so
          // the two views cannot name different picks for the same layer.
          // The one-band (or closer) pick is admitted for a REQUIRED layer
          // (where the ⚠ risk badge + amber row wash must show — user: warn on
          // the cells in ultralight mode); an optional row offers only what is
          // rated for this band, which is inventory rather than a risk.
          var ultraPool = compactCell.cellCands.concat(compactCell.reuse).filter(inColumn);
          var ultraX = compactCell.xReuse.filter(inColumn);
          var best = _lightestOf(ultraPool) || _lightestOf(ultraX) || _lightestOf(suggs);
          if (best) {
            var isSugUl = ultraPool.indexOf(best) === -1 && ultraX.indexOf(best) === -1;
            var reuseUl = compactCell.reuse.indexOf(best) !== -1 || ultraX.indexOf(best) !== -1;
            var coversUl = isSugUl ? _matchesSug(best, simBand, ar.key) : _matches(best, simBand, ar.key);
            rowRisk = !coversUl;
            // Same per-axis reason the matrix cell states for this same pick.
            rowRiskAxes = rowRisk ? _riskAxes(best, simBand, ar.key) : '';
            chipsHtml = _ultraChipHtml(best, cat.icon, isSugUl, rowRiskAxes, compactCell.xReuse.indexOf(best) !== -1, reuseUl);
          }
        } else {
          // Recommended / Manual: ONE span item per layer — the compact card
          // states a temperature RANGE, so its chips deliberately ignore the
          // band (that is this projection's meaning, not a reuse claim; the
          // requirement-scoped reuse chips are the MATRIX's vocabulary).
          // Suggestions fill only a genuine gap.
          var showItems = items;
          if (_mode === 'recommended') {
            var bestHitC = _bestItem(items);
            showItems = bestHitC ? [bestHitC] : [];
          }
          for (var k = 0; k < showItems.length; k++) chipsHtml += _compactChipHtml(showItems[k], cat.icon);
          if (_mode === 'recommended' && !showItems.length) {
            for (var s2 = 0; s2 < suggs.length; s2++) chipsHtml += _sugChipHtml(suggs[s2], cat.icon);
          }
        }
        // Keep the matrix-compatible cell anchor on the row even though the
        // compact view no longer renders a per-row create button. A split role
        // adds its filing sub so the three accessory columns are three cells,
        // not one anchor painted three times.
        var cellKey = simBand + '|' + ar.key + '|' + col.key + _colKeySuffix(col);
        // Show Gaps off → no red missing tint and no ⚠️ label (gap info hidden).
        // Gap styling keys off the RESOLVER's verdict, not off this row's own
        // chip list — the two were different questions, which is how a compact
        // row could wash red for a layer the matrix counted as covered.
        //
        // AND it keys off whether the scenario NEEDS the layer at all. The
        // card lists every column of the category, so warning about one the
        // trip does not need is the same mistake as recommending it: at
        // 30 °C clear the gloves column is optional, and "⚠️ Missing gear for
        // Gloves" is not a gap, it is noise (user: "it is not a missing
        // layer. right?"). Same `isReq` the cells draw their ✓/⚠️ from.
        //
        // An ALTERNATIVE group is the one thing `isReq` cannot answer: its
        // members are not required, yet the group as a whole is. So a member
        // speaks only when the WHOLE group is unsatisfied, and then it names
        // the group (see `_altGroupState`).
        var grpState = _altGroupState(_activeCat, col.key, simBand, ar.key);
        var leadsGroup = grpState.inGroup && !grpState.satisfied && grpState.lead === col.key;
        var needsLayer = compactCell.isReq || leadsGroup;
        var missingLabel = leadsGroup ? grpState.label : col.label;
        var rowStyle = (!_showGaps || !needsLayer || compactCovered) ? '' : ' style="--row-color:var(--gop-red)"';
        var rowTitle = rowRisk && _mode === 'recommended'
          ? _riskTitleEsc(_t('panel.gearOptimizer.reuseRiskCell', 'Reuse — this layer is covered by gear that is {why}, so it may underperform here'), rowRiskAxes)
          : (rowRisk ? _riskTitleEsc(_t('panel.gearOptimizer.riskCell', 'Ultralight pick — the lightest option is {why}, so it may underperform here'), rowRiskAxes) : '');
        html += '<div class="gop-compact-layer-row' + (rowRisk ? ' gop-cell-risk' : '') + '" data-gop-cell="' + _escAttr(cellKey) + '"' + rowStyle + (rowTitle ? ' title="' + rowTitle + '"' : '') + '>' +
          '<div class="gop-compact-layer-lead"><span class="gop-layer-ico">' + col.ico + '</span><span>' + _esc(col.label) + '</span></div>' +
          '<div class="gop-compact-layer-chips">' +
            (chipsHtml ? '<span class="gop-cell-chips">' + chipsHtml + '</span>' : '') +
            (_showGaps && needsLayer && !compactCovered ? '<span class="gop-compact-missing">⚠️ ' + _t('panel.gearOptimizer.missingGearFor', 'Missing gear for') + ' ' + _esc(missingLabel) + '</span>' : '') +
          '</div>' +
        '</div>';
      }
      html += '</div></div>';
    }
    return html;
  }

  // TRUE when this category asks for the SAME roles at every band, and asks for
  // at least one. The empty case is deliberately excluded: a category that
  // requires nothing keeps its strip, because that strip's `any` state is the
  // surfaced answer to "why is nothing required?" (Backpack contract).
  function _coverageBandInvariant(catKey) {
    function rolesAt(bandKey) {
      var spec = _requiredLayers(catKey, bandKey) || { req: [], anyOf: [] };
      return spec.req.join('|') + '::' + (spec.anyOf || []).map(function (g) { return g.join('/'); }).join('|');
    }
    var first = rolesAt(TEMPS[0].key);
    if (first === '::') return false;
    for (var t = 1; t < TEMPS.length; t++) if (rolesAt(TEMPS[t].key) !== first) return false;
    return true;
  }

  function _coverageParts() {
    var catKey = _activeCat;
    var filtered = _activeAct !== 'all';
    var actLbl = filtered ? _actDisplay(_activeAct) : '';
    var actIcon = ACT_BASE_ICONS[_activeAct] || '📍';
    var out = { strip: '', next: '' };

    if (_isKit(catKey)) {
      var missing = _kitMissing(catKey);
      out.next = missing.length
        ? '⚡ <strong>' + _esc(catKey) + '</strong> ' + _t('panel.gearOptimizer.addMissingKit', '— add missing kit:') + ' <strong class="gop-next-missing">' + _esc(missing.join(' · ')) + '</strong>'
        : '✓ <strong>' + _esc(catKey) + '</strong> ' + _t('panel.gearOptimizer.kitComplete', 'kit complete — nothing to add.');
      return out;
    }

    // A CATEGORY WHOSE ROLES NEVER CHANGE BY BAND NEEDS NO BAND STRIP. The strip
    // exists to show how coverage moves with temperature; when the required layer
    // set is identical at all eight bands (Companion: `dog` + `dog-sleep`, no
    // tiers) it can only paint the same fact eight times, and its denominator —
    // "n of 4 activities dialed" — counts the CATALOG's activity pins, not
    // anything the trip asks for (user report: a dog harness was read as "0 of 4
    // activities dialed" on every band while the 💡 line beside it named the same
    // two roles). Such a category gets the KIT sentence instead: it is a
    // checklist of roles, not a thermometer.
    if (_coverageBandInvariant(catKey)) {
      var invMissing = _kitMissing(catKey);
      out.next = invMissing.length
        ? '⚡ <strong>' + _esc(catKey) + '</strong> ' + _t('panel.gearOptimizer.addMissingKit', '— add missing kit:') + ' <strong class="gop-next-missing">' + _esc(invMissing.join(' · ')) + '</strong>'
        : '✓ <strong>' + _esc(catKey) + '</strong> ' + _t('panel.gearOptimizer.kitComplete', 'kit complete — nothing to add.');
      return out;
    }

    var stripHtml = '';
    for (var t = 0; t < TEMPS.length; t++) {
      var tr = TEMPS[t];
      var st, mark, hint;
      // Decided ONCE per band, before either branch below: a category that
      // requires nothing is 'any' for every band, and the worst-case
      // intersection below would otherwise count zero 'covered' activities
      // and land on 'gap' anyway.
      var noReq = !_coverageFraction(catKey, tr.key, filtered ? _activeAct : _ACTS[0].key).total;
      if (noReq) {
        st = 'any';
        mark = STATE_MARK.any;
        hint = _noRequirementNote(catKey);
      } else if (filtered || !_catHasActivityAxis(catKey)) {
        // ONE activity, ONE band, a FRACTION: a category with no activity axis
        // has nothing for "n of 4 activities dialed" to count — the n/N line
        // belongs to categories the catalog pins per activity. `_ACTS` is the
        // collapsed axis for such a category (`[{ key: 'any' }]`), so its own
        // single key is the activity to ask about. Sleep keeps its strip here,
        // because a bag and a pad ARE rated by temperature; it just stops
        // claiming four activities it never had.
        var actForBand = filtered ? _activeAct : _ACTS[0].key;
        var fr = _coverageFraction(catKey, tr.key, actForBand);
        st = _ownedCoverageState(catKey, tr.key, actForBand);
        mark = STATE_MARK[st];
        hint = _t('panel.gearOptimizer.layersPresent', '{n} of {total} layers present').replace('{n}', fr.satisfied).replace('{total}', fr.total);
      } else {
        // Worst-case intersection (v3 mockup semantics): a band is only
        // "covered" when EVERY activity has a full set; the mark shows the
        // n/4 count so hikers don't read cycling kit as winter-ready.
        var        covCount = 0;
        for (var a = 0; a < _ACTS.length; a++) if (_ownedCoverageState(catKey, tr.key, _ACTS[a].key) === 'covered') covCount++;
        st = covCount === _ACTS.length ? 'covered' : covCount > 0 ? 'partial' : 'gap';
        mark = covCount + '/' + _ACTS.length;
        hint = _t('panel.gearOptimizer.activitiesDialed', '{n} of {total} activities dialed').replace('{n}', covCount).replace('{total}', _ACTS.length);
      }
      // `hint` is a translated string interpolated into a TEXT attribute, so
      // it is escaped like one: an apostrophe in any locale would otherwise
      // terminate the attribute and corrupt everything after it.
      stripHtml += '<span class="gop-heat-seg gop-heat-seg--' + st + '" title="' + _esc(tr.label) + ' — ' + STATE_LABEL[st] + ' — ' + _esc(hint) + '">' +
        '<span class="gop-heat-seg-lbl">' + _esc(tr.label) + '</span>' +
        '<span class="gop-heat-seg-mark">' + mark + '</span></span>';
    }
    out.strip = stripHtml;

    var n = _heroNextLine(catKey);
    var scope = filtered ? (actIcon + ' ' + actLbl).trim() : catKey;
    if (n.missing.length) {
      out.next = '⚡ <strong>' + _esc(scope) + '</strong> ' + _t('panel.gearOptimizer.toCover', '— to cover') + ' <strong>' + _esc(n.temp.label) + '</strong>' + _t('panel.gearOptimizer.addColon', ', add:') + ' <strong class="gop-next-missing">' + _esc(n.missing.join(' · ')) + '</strong>';
    } else {
      // One band on screen reads "at"; the whole range reads "down to" — the
      // coldest extent is only a claim worth making when the range is the range.
      var coveredCopy = n.single
        ? _t('panel.gearOptimizer.fullyCoveredAt', 'fully covered at')
        : _t('panel.gearOptimizer.fullyCovered', 'fully covered down to');
      out.next = '✓ <strong>' + _esc(scope) + '</strong> ' + coveredCopy + ' <strong>' + _esc(n.temp.label) + '</strong> ' + _t('panel.gearOptimizer.nothingToAdd', '— nothing to add.');
    }
    return out;
  }

  // ── COVERAGE DETAILS DIALOG (user request: "if I click here … we need to show
  // something similar to" the score dialog) ───────────────────────────────
  // The heatstrip gives each band a 38px verdict; that is the right density for
  // a strip and the wrong place to answer "why is 12–15 °C partial". The
  // overlay reuses the score modal's classes deliberately — one dialog visual
  // system per panel — and lists, per band, the layers the user's OWN closet
  // still needs (`_bandOwnedMissing`, the same reader the 💡 line uses).
  function _coverageDetailsModalHtml() {
    var catKey = _activeCat;
    var catLabel = (CATS[catKey] && CATS[catKey].label) || catKey;
    var kit = _isKit(catKey);
    var covered = 0, partial = 0, gaps = 0, total = 0;
    var rows = '';
    var needsHead = '';
    var needsLabel = _t('panel.gearOptimizer.scoreNeeds', 'Needs');
    var coveredWord = _t('panel.gearOptimizer.scoreStatCovered', 'covered');
    var partialWord = _t('panel.gearOptimizer.scoreStatPartial', 'partial');
    var gapWord = _t('panel.gearOptimizer.scoreStatGaps', 'no coverage');
    if (kit) {
      var kitMissing = _kitMissing(catKey);
      total = 1;
      covered = kitMissing.length ? 0 : 1;
      gaps = kitMissing.length ? 1 : 0;
      if (kitMissing.length) {
        var kchips = '';
        for (var km = 0; km < kitMissing.length; km++) kchips += '<span class="gop-score-need-chip">' + _esc(kitMissing[km]) + '</span>';
        rows = '<div class="gop-score-gap">'
          + '<div class="gop-score-detail-row" data-state="gap">'
            + '<div class="gop-score-detail-head"><span class="gop-score-detail-condition">' + _esc(_t('panel.gearOptimizer.coverageKit', 'Kit checklist')) + '</span>'
            + '<span class="gop-score-detail-state">' + _esc(gapWord) + '</span></div>'
          + '</div>'
          + '<div class="gop-score-detail-needs"><span class="gop-score-needs-lead">' + needsLabel + '</span>' + kchips + '</div>'
          + '</div>';
      } else {
        rows = '<div class="gop-score-complete"><strong><span class="gop-ui-ico" aria-hidden="true">' + '<svg class=\"ul-ico-svg gop-ui-svg\" viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M20 6 9 17l-5-5\"></path></svg>' + '</span> ' + _esc(_t('panel.gearOptimizer.coverageKitComplete', 'Kit complete — nothing to add.')) + '</strong></div>';
      }
      if (kitMissing.length) {
        needsHead = '<div class="gop-score-list-head"><h3>' + _t('panel.gearOptimizer.coverageGapsTitle', 'What each band still needs') + '</h3></div>';
      }
    } else {
      var acts = _actsForHero();
      // Build in inverted temp order (warm → cold) so the list reads top-down
      // from mildest to most demanding; group contiguous bands with identical
      // state + missing needs to keep the dialog compact.
      var bandEntries = [];
      for (var t = TEMPS.length - 1; t >= 0; t--) {
        var tr = TEMPS[t];
        var st = _ownedStripState(catKey, tr.key);
        total++;
        if (st === 'covered') covered++;
        else if (st === 'partial') partial++;
        else gaps++;
        var miss = _bandOwnedMissing(catKey, tr.key, acts);
        bandEntries.push({ label: tr.label, st: st, miss: miss, missKey: miss.join('|') });
      }
      var groups = [];
      for (var bi = 0; bi < bandEntries.length; bi++) {
        var be = bandEntries[bi];
        var prev = groups[groups.length - 1];
        if (prev && prev.st === be.st && prev.missKey === be.missKey) {
          prev.endLabel = be.label;
          prev.count++;
        } else {
          groups.push({ startLabel: be.label, endLabel: be.label, st: be.st, miss: be.miss, missKey: be.missKey, count: 1 });
        }
      }
      for (var gi = 0; gi < groups.length; gi++) {
        var gr = groups[gi];
        var stLabel = gr.st === 'covered' ? coveredWord : (gr.st === 'partial' ? partialWord : gapWord);
        var condLabel = gr.count > 1 ? (gr.startLabel + ' – ' + gr.endLabel) : gr.startLabel;
        var chips = '';
        for (var mi = 0; mi < gr.miss.length; mi++) chips += '<span class="gop-score-need-chip">' + _esc(gr.miss[mi]) + '</span>';
        rows += '<div class="gop-score-gap">'
          + '<div class="gop-score-detail-row" data-state="' + _escAttr(gr.st === 'any' ? 'covered' : gr.st) + '">'
            + '<div class="gop-score-detail-head">'
              + '<span class="gop-score-detail-condition">' + _esc(condLabel) + '</span>'
              + '<span class="gop-score-detail-state">' + STATE_MARK[gr.st] + ' ' + _esc(stLabel) + '</span>'
            + '</div>'
          + '</div>'
          + (chips ? '<div class="gop-score-detail-needs"><span class="gop-score-needs-lead">' + needsLabel + '</span>' + chips + '</div>' : '')
          + '</div>';
      }
      // Nothing needs adding: one statement replaces the repeated covered rows.
      if (!partial && !gaps) {
        rows = '<div class="gop-score-complete"><strong><span class="gop-ui-ico" aria-hidden="true">' + '<svg class=\"ul-ico-svg gop-ui-svg\" viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M20 6 9 17l-5-5\"></path></svg>' + '</span> ' + _esc(_t('panel.gearOptimizer.coverageAllBands', 'All {n} bands covered — nothing to add.').replace('{n}', total)) + '</strong></div>';
      }
      if (partial || gaps) {
        needsHead = '<div class="gop-score-list-head"><h3>' + _t('panel.gearOptimizer.coverageGapsTitle', 'What each band still needs') + '</h3></div>';
      }
    }
    var verdictTxt = kit
      ? (gaps ? _t('panel.gearOptimizer.scoreGaps', 'Gaps') : _t('panel.gearOptimizer.scoreDialed', 'Dialed'))
      : _t('panel.gearOptimizer.coverageBands', '{covered} of {total} bands covered')
          .replace('{covered}', covered).replace('{total}', total);
    return '<div class="gop-score-modal-overlay" id="gop-coverage-details-modal" hidden>'
      + '<div class="gop-score-modal" role="dialog" aria-modal="true" aria-labelledby="gop-coverage-details-title">'
        + '<div class="gop-score-modal-header">'
          + '<div><span class="gop-score-modal-eyebrow">' + _t('panel.gearOptimizer.coverageEyebrow', 'Coverage') + '</span>'
            + '<h2 class="gop-score-modal-title" id="gop-coverage-details-title">' + _esc(_t('panel.gearOptimizer.coverageTitle', '{cat} coverage').replace('{cat}', catLabel)) + '</h2></div>'
          + '<span class="gop-score-modal-verdict">' + _esc(verdictTxt) + '</span>'
          + '<button type="button" class="gop-mcp-close" id="btn-close-coverage-details" aria-label="' + _t('panel.gearOptimizer.close', 'Close') + '">✕</button>'
        + '</div>'
        + '<div class="gop-score-modal-body">'
          + '<div class="gop-score-stats">'
            + '<span class="gop-score-stat" data-state="covered"><b>' + covered + '</b>' + coveredWord + '</span>'
            + '<span class="gop-score-stat" data-state="partial"><b>' + partial + '</b>' + partialWord + '</span>'
            + '<span class="gop-score-stat" data-state="gap"><b>' + gaps + '</b>' + gapWord + '</span>'
          + '</div>'
          + '<section class="gop-score-detail-list">'
            + needsHead
            + rows
          + '</section>'
          + '<div class="gop-score-notes"><p><b>' + _t('panel.gearOptimizer.scoreHowLead', 'How it counts') + '</b> '
            + _t('panel.gearOptimizer.coverageFooter', 'Counts gear you own in your closet — a suggested item you do not own is a gap.') + '</p></div>'
        + '</div>'
        + '<div class="gop-score-modal-footer">'
          + '<span>' + _t('panel.gearOptimizer.coverageScope', 'The active category and activity.') + '</span>'
          + '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" id="btn-done-coverage-details">' + _t('panel.gearOptimizer.done', 'Done') + '</button>'
        + '</div>'
      + '</div>'
    + '</div>';
  }

  // ═══ Condensed digest ══════════════════════════════════════════════════
  // Overall coverage model for the condensed view's headline stats. Matrix
  // categories (Clothing, Sleep, Companion, …) count one cell per
  // temperature × activity; kit categories (Shelter / Cook / Essentials /
  // Other) are checklists with a single state, so they count once each.
  // Scoring mirrors the simulator: covered = 1.0, partial = 0.5 — the ring,
  // the hero strip and the full view's simulator all agree.
  //
  // OWNERSHIP, not answers. Every cell is scored through `_coverageFraction`
  // (and a kit through `_kitMissing`), which exclude GHOSTS — a catalog
  // suggestion the user does not own. The digest used to read
  // `_coverageState`, which deliberately counts a suggestion as "the engine
  // answers this layer" for the row badges; scored here, an empty closet with a
  // catalog behind it read 100% coverage / 0 gaps (user: "this is still showing
  // fake coverage. the coverage should be based on the real gear closet items
  // the user has"). Two questions, two readers: the badge may say "the engine
  // answers this", the digest must say "you own this".
  function _matrixDigest() {
    var covered = 0, partial = 0, gap = 0, total = 0;
    var perCat = [];
    var weakest = null, weakestGaps = -1;
    for (var o = 0; o < TAXONOMY.ORDER.length; o++) {
      var catKey = TAXONOMY.ORDER[o];
      // The digest describes the SAME trip the rail does. The rail omits a
      // category the active trip shape does not carry, but this loop used to
      // score every TAXONOMY category anyway — so a day fastpack's condensed
      // card charged the user for Sleep/Shelter gaps in categories with no tab
      // and no planned role (user: "coverage is false … hence the 33 gaps").
      // Same predicate, same shape; with the simulator off `_catInShape` keeps
      // every category, so the whole-catalog projection is unchanged.
      if (!_catInRail(catKey)) continue;
      var cCov = 0, cPar = 0, cGap = 0;
      if (_isKit(catKey)) {
        // A kit is a checklist with ONE state: owned roles out of required
        // roles, read from `_kitMissing` — the same ownership answer the
        // readiness dial uses, so the two surfaces cannot disagree.
        var kitTotal = _kitRoleCount(catKey);
        var kitOwned = Math.max(0, kitTotal - _kitMissing(catKey).length);
        if (!kitTotal || kitOwned >= kitTotal) cCov = 1;
        else if (kitOwned > 0) cPar = 1;
        else cGap = 1;
      } else {
        for (var t = 0; t < TEMPS.length; t++) {
          for (var a = 0; a < _ACTS.length; a++) {
            var fr = _coverageFraction(catKey, TEMPS[t].key, _ACTS[a].key);
            // A band that requires nothing is not a gap and not a suggestion
            // the user failed to own — there is simply nothing to own.
            if (!fr.total || fr.satisfied >= fr.total) cCov++;
            else if (fr.satisfied > 0) cPar++;
            else cGap++;
          }
        }
      }
      covered += cCov; partial += cPar; gap += cGap;
      var cTotal = cCov + cPar + cGap;
      total += cTotal;
      perCat.push({ key: catKey, covered: cCov, partial: cPar, gap: cGap, total: cTotal });
      if (cGap > weakestGaps) { weakestGaps = cGap; weakest = catKey; }
    }
    var score = total ? Math.round(((covered + partial * 0.5) / total) * 100) : 100;
    return { covered: covered, partial: partial, gap: gap, total: total, score: score, perCat: perCat, weakest: weakest, weakestGaps: weakestGaps };
  }

  function _condensedHtml() {
    // Glanceable digest of the full panel — mirrors the Gear Closet's
    // condensed digest: hero stats, a coverage donut, per-category coverage
    // bars (tappable to switch the active category), the live insight +
    // heatstrip for the active category, and the open-full CTA.
    var cov = _coverageParts();
    var digest = _matrixDigest();
    // Hero stats strip — the digest's ONE numeric summary (user request: the
    // card was repeating itself; the donut's `✓ covered / ◐ partial / ✕ gaps`
    // line restated two of these three numbers verbatim and was removed).
    // It now carries ALL THREE states, because the score is
    // `covered + 0.5 × partial` and a reader could not reconcile 76% from
    // covered+gaps alone — the partial count is what makes the score legible.
    // ◐ matches the ring's own amber "partial" segment.
    var stats = '<div class="gop-cond-stats">' +
      // The SCOPE rides on the number (audit finding: the digest and the
      // simulator both said "coverage" over different denominators — every band
      // × every activity here, one band in the drawer).
      '<span class="gop-cond-stat">🔥 <strong>' + digest.score + '%</strong> ' + _t('panel.gearOptimizer.coverage', 'coverage') +
        ' <em class="gop-cond-scope">' + _t('panel.gearOptimizer.digestScope', 'all bands · all activities') + '</em></span>' +
      '<span class="gop-cond-stat gop-cond-cells">' + digest.total + ' ' + _t('panel.gearOptimizer.cellsChecked', 'cells checked') + '</span>' +
      '<span class="gop-cond-stat">✓ <strong>' + digest.covered + '</strong> ' + _t('panel.gearOptimizer.covered', 'covered') + '</span>' +
      '<span class="gop-cond-stat">◐ <strong>' + digest.partial + '</strong> ' + _t('panel.gearOptimizer.partial', 'partial') + '</span>' +
      '<span class="gop-cond-stat">⚠️ <strong>' + digest.gap + '</strong> ' + _t('panel.gearOptimizer.gap', 'gap') + (digest.gap === 1 ? '' : 's') + '</span>' +
    '</div>';

    // The condensed card used to repeat the score three ways: stats strip,
    // donut centre, and the ring's accessible name — plus an 8-row bar list
    // under it. The ring is gone (user: "a bit dense"); its one unique fact,
    // the cells-checked total, rides on the stats line, and the bars stay
    // because their ⚠ counts are the only per-category signal.

    // Per-category coverage bars, in CANONICAL category order — the same
    // `TAXONOMY.ORDER` that lays out the rail beneath and that
    // `GearTaxonomy.ORDER` owns (Backpack first, then the taxonomy's own
    // sequence). The bars used to sort by gap count and then ALPHABETICALLY,
    // so the strip read `Companion, Cook & Hydration, Essentials, Other, …`
    // while the rail it summarises read `Backpack, Clothing, Companion, …`: two
    // orders for one list, and the bar you tap to switch category is not the
    // category you were just reading (user: "should show the same order as canon
    // categories").
    //
    // The bars were also sorted WEAKEST FIRST, which was a real intent and is
    // not thrown away: every bar already carries its own `⚠ n gaps` marker, so
    // urgency is stated per row rather than by row order. A category the
    // taxonomy does not know keeps its alphabetical position at the end, so an
    // unrecognised key is still rendered and still tappable.
    var CAT_RANK = {};
    for (var _ri = 0; _ri < TAXONOMY.ORDER.length; _ri++) CAT_RANK[TAXONOMY.ORDER[_ri]] = _ri;
    var bars = '';
    var sorted = digest.perCat.slice().sort(function (x, y) {
      var rx = CAT_RANK[x.key];
      var ry = CAT_RANK[y.key];
      if (rx == null && ry != null) return 1;
      if (ry == null && rx != null) return -1;
      if (rx != null && ry != null && rx !== ry) return rx - ry;
      if (x.key < y.key) return -1;
      return x.key > y.key ? 1 : 0;
    });
    for (var b = 0; b < sorted.length; b++) {
      var c = sorted[b];
      var cat = CATS[c.key];
      var cScore = c.total ? Math.round(((c.covered + c.partial * 0.5) / c.total) * 100) : 0;
      var _barCatLabel = _catLabel(c.key);
      bars += '<div class="gop-cond-bar" data-gop-bar-cat="' + _esc(c.key) + '" style="--cat-c:' + cat.color + '" title="' + _escAttr(_barCatLabel + ' — ' + cScore + '% ' + _t('panel.gearOptimizer.coverage', 'coverage') + (c.gap ? ' — ' + c.gap + ' ' + _t('panel.gearOptimizer.gap', 'gap') + (c.gap === 1 ? '' : 's') : '')) + '">' +
        '<span class="gop-cond-bar-label">' + cat.icon + ' ' + _esc(_barCatLabel) + '</span>' +
        '<span class="gop-cond-bar-track"><span class="gop-cond-bar-fill" style="width:' + Math.max(cScore, 2) + '%"></span></span>' +
        '<span class="gop-cond-bar-val">' + cScore + '%' + (c.gap ? '<span class="gop-cond-bar-gap"> ⚠' + c.gap + '</span>' : '') + '</span>' +
      '</div>';
    }

    var covBlock = '';
    if (_showGaps) {
      covBlock = '<div class="gop-cond-cov">' +
        '<div class="gop-cond-insight">💡 <span id="gop-cond-next">' + cov.next + '</span></div>' +
        '<div class="gop-cond-heatstrip"' + (!cov.strip ? ' hidden' : '') + '>' + cov.strip + '</div>' +
      '</div>';
    }
    return '<div class="gop-condensed">' +
      '<div class="gop-cond-head panel-hero-tinted panel-hero-tint--red">' +
        '<div class="gop-cond-ico" aria-hidden="true">⚡</div>' +
        '<div class="gop-cond-title-group">' +
          '<div class="gop-cond-title">' + _t('panel.gearOptimizer.title', 'Gear Optimizer') + '</div>' +
          '<div class="gop-cond-sub">' + _t('panel.gearOptimizer.condSub', 'Temperature × activity matrix, derived live from your Gear Closet') + '</div>' +
        '</div>' +
      '</div>' +
      stats +
      covBlock +
      '<div class="gop-cond-bars">' + bars + '</div>' +
      // Icon sits LEFT of the label (user request). It is a separate aria-hidden
      // span rather than a glyph inside the i18n value so both locales render
      // the same mark in the same place and the label stays pure text.
      '<button type="button" id="gop-open-full" class="gop-cond-open">' +
        '<span class="gop-cond-open-ico" aria-hidden="true">⛶</span>' +
        '<span class="gop-cond-open-lbl">' + _t('panel.gearOptimizer.openFull', 'Open Gear Optimizer') + '</span>' +
      '</button>' +
    '</div>';
  }

  // One simulator picker option — icon + title + description column, matching
  // the v3 mockup's sim-opt-card hierarchy (the flat two-span version was
  // unstyled). extraAttrs carries the data-weather-opt / data-style-opt /
  // data-act-opt wiring attributes.
  function _simOptHtml(extraAttrs, ico, title, desc, active) {
    // The option rows follow their pill: with the simulator off the picker can
    // never open, and if one is on screen it must not be operable either.
    return '<button type="button" class="sim-opt-card' + (active ? ' active' : '') + '"' + (_simEnabled ? '' : ' disabled') + ' ' + extraAttrs + '>' +
      '<span class="sim-opt-ico" aria-hidden="true">' + ico + '</span>' +
      '<span class="sim-opt-body"><strong class="sim-opt-title">' + _esc(title) + '</strong><span class="sim-opt-desc">' + _esc(desc) + '</span></span>' +
    '</button>';
  }

  // The capacity-constraint reference pack, DERIVED from the closet and the
  // load the scenario actually produces (user request: the simulator names the
  // pack you would take, so the "Your backpacks" picker — and the selection it
  // owned — are gone; the information is the same, minus the choice).
  //
  // Candidates: closet backpacks carrying at least one usable bound
  // (comfortWeightG or capacityL). A pack with neither can never constrain
  // anything, so it is not a candidate at all.
  //
  // Rule: the SMALLEST pack that FITS the load wins — least overkill is what a
  // pack recommendation means, and it is the answer a user expects ("tell me
  // the pack for this trip", not "tell me my biggest pack"). It fits when the
  // load stays inside every bound it declares: loadG ≤ comfortWeightG and the
  // ~100 g/L volume estimate ≤ capacityL. (U+2264 rather than the ASCII
  // two-character less-than/equals spelling, which is a hit for
  // audit:parse5-fragile whenever it appears in a comment.)
  //
  // When NOTHING fits, this returns null on purpose. It used to fall back to
  // the LEAST-over pack so the warning could name the mildest true thing
  // rather than the worst case — but that made the warning name a pack the
  // user never chose, and it made an upgrade suggestion impossible: with
  // "least over" as the reference, the biggest pack the user owns is almost
  // always the reference too, so there was nothing left to suggest (measured:
  // a 60 L reference "upgraded" to a 30 L pack). The user asked for the
  // opposite: when nothing fits, SUGGEST THE BIGGEST PACK THEY OWN. So the
  // over-capacity case now splits into two sentences — one about the LOAD, one
  // about the best pack available — and this function answers only "does a pack
  // fit?", which is the one question that has a single right answer.
  //
  // Overload is measured in grams on both axes (a litre of estimated volume
  // counts as the same 100 g the volume estimate itself assumes) so the two
  // bounds stay comparable. Ties keep closet order, so the answer is stable,
  // not random. The candidate filter and the normalized size key live in
  // `_packBounds` / `_simOwnedPacks` and are not re-derived per ranking, so
  // "biggest" and "smallest that fits" can never disagree about which pack is
  // larger. A pack with neither bound is not a candidate at all — it can never
  // constrain anything, so it can neither be recommended nor suggested.
  function _packBounds(p) {
    var hasW = !!(p && p.comfortWeightG != null && p.comfortWeightG > 0);
    var hasV = !!(p && p.capacityL != null && p.capacityL > 0);
    // Rank on the SMALLEST declared bound, so a volume-only pack and a
    // weight-only pack of the same real size compare sanely, and a pack that
    // declares one bound ranks on that bound. (L is compared with kg/100.)
    var key = hasV && hasW ? Math.min(p.capacityL, p.comfortWeightG / 100)
      : (hasV ? p.capacityL : p.comfortWeightG / 100);
    return { hasW: hasW, hasV: hasV, key: key };
  }

  function _simOwnedPacks() {
    var out = [];
    var packs = CATS['Backpack'] ? CATS['Backpack'].items : [];
    for (var i = 0; i < packs.length; i++) {
      var b = _packBounds(packs[i]);
      if (!b.hasW && !b.hasV) continue;                // declares no bound
      out.push({ pack: packs[i], hasW: b.hasW, hasV: b.hasV, key: b.key });
    }
    return out;
  }

  function _simRecommendedPack(loadG, estVolL) {
    var cands = _simOwnedPacks();
    var volG = (estVolL || 0) * 100;
    var best = null;
    var bestKey = null;
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      var overW = c.hasW ? Math.max(0, loadG - c.pack.comfortWeightG) : 0;
      var overV = c.hasV ? Math.max(0, volG - c.pack.capacityL * 100) : 0;
      if (overW > 0 || overV > 0) continue;           // does not fit — keep looking
      if (best === null || c.key < bestKey) { best = c.pack; bestKey = c.key; }
    }
    return best;   // null when nothing the user owns fits this load
  }

  // The BIGGEST pack the user actually owns. This is the answer to "which pack
  // should I take?" when the load overruns everything they own (user request:
  // "why is it not recommending me a bigger but heavier backpack if available?"
  // — and, when none is big enough, "at least suggest the biggest we own").
  // Ranked on the same normalized key as the recommendation above, so "biggest"
  // and "smallest that fits" can never disagree about which pack is larger.
  function _simBiggestOwnedPack() {
    var cands = _simOwnedPacks();
    var top = null;
    var topKey = null;
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      if (top === null || c.key > topKey) { top = c.pack; topKey = c.key; }
    }
    return top;
  }

  // Activity picker rows — derived from the CANONICAL GearKit activity
  // vocabulary (actMeta: icon + label + sub-activity name + description),
  // so the picker can never drift from the pack's activity handling or the
  // closet's chips. Previously each row's icon/label/sub/desc were hardcoded
  // inline here. Falls back to the legacy literals when GearKit is absent.
  function _activityOptionsHtml() {
    var out = '';
    var order = (GK && GK.ACT_BASE_COLORS) ? Object.keys(GK.ACT_BASE_COLORS) : ['hiking', 'walk', 'running', 'cycling'];
    // Canonical display order lives in GearKit (keep any others after).
    var _pickerOrder = (GK && Array.isArray(GK.ACT_DISPLAY_ORDER) && GK.ACT_DISPLAY_ORDER.length)
      ? GK.ACT_DISPLAY_ORDER.slice()
      : ['walk', 'hiking', 'cycling', 'running'];
    var _pickerOrdered = [];
    for (var _po = 0; _po < _pickerOrder.length; _po++) {
      if (order.indexOf(_pickerOrder[_po]) !== -1) _pickerOrdered.push(_pickerOrder[_po]);
    }
    for (var _pr = 0; _pr < order.length; _pr++) {
      if (_pickerOrdered.indexOf(order[_pr]) === -1) _pickerOrdered.push(order[_pr]);
    }
    order = _pickerOrdered;
    for (var a = 0; a < order.length; a++) {
      var meta = (GK && typeof GK.actMeta === 'function') ? GK.actMeta(order[a]) : null;
      if (!meta) {
        // No GearKit — legacy literals (same content as before).
        var legacy = {
          walk: { ico: '🚶', label: 'Walking', sub: 'Casual Walking', desc: 'Easy day walks & town strolls' },
          hiking: { ico: '🏔️', label: 'Hiking', sub: 'Hiking / Trek', desc: 'Multi-day trails & mountain routes' },
          cycling: { ico: '🚴', label: 'Cycling', sub: 'Bikepacking / Cycle', desc: 'Bike touring & commuting' },
          running: { ico: '🏃', label: 'Running', sub: 'Trail Running', desc: 'Fast light running kits' }
        }[order[a]] || { ico: '📍', label: order[a], sub: order[a], desc: '' };
        meta = { key: order[a], icon: legacy.ico, label: legacy.label, sub: legacy.sub, desc: legacy.desc, color: '' };
      }
      var tintAttr = meta.color ? ' style="--act-c:' + meta.color + ';"' : '';
      out += _simOptHtml('data-act-opt="' + _escAttr(meta.key) + '" data-act-ico="' + _escAttr(meta.icon) + '" data-act-label="' + _escAttr(meta.label) + '"' + tintAttr,
        // Checked = the activity the SIMULATOR runs, which is hiking while the
        // coverage filter sits on All — otherwise the pill reads Hiking and the
        // open menu marks nothing.
        meta.icon, meta.sub || meta.label, meta.desc,
        (_activeAct === 'all' ? 'hiking' : _activeAct) === meta.key);
    }
    return out;
  }

  // ═══ Shared simulated-trip weight model ════════════════════════════════
  // ONE classification + consumable estimate so the simulator drawer and
  // the Pack Summary report the SAME totals for the SAME simulated trip
  // (they previously disagreed: the drawer counted food/bottles as packed
  // while the summary counted them as consumables on top of the estimate).
  // worn = the garment is ON your body for these conditions; consumable =
  // food & bottles — owned items ADD to the baseline Food/Water estimate
  // (the estimate covers consumables you don't own; never double-counted
  // within one surface); everything else is packed in the bag.
  //
  // WORN IS THE BODY COLUMNS, not a weather guess. Head, neck, gloves, active,
  // shell, bottom, socks and shoes are the matrix's own rows: a garment the
  // table picked for these conditions is being worn, and the pack exists to
  // carry the SPARES (the static insulation layer and the Accessories
  // catch-all). Only active/socks/shoes used to answer `worn` — bottoms needed
  // >10 °C and a shell needed rain/snow — so a 5–7 °C walking kit drew its
  // beanie, buff, gloves, windbreaker and trousers inside the bag while the
  // Load Map, which reads these roles verbatim, listed them as worn on the
  // body nowhere (user report 2026-11-25: "the shell category should be
  // counted as worn in body, head and neck, gloves, bottom, socks, and
  // shoes").
  // Is this accessory ON THE BODY for these conditions?
  //
  // Only a filing that NAMES Head or Neck is. `filingSub` cannot answer: it is
  // `_filingSubFor`, whose 'Head' fallback is a LAYOUT answer (the accessory
  // role has no general column, so every unclassifiable accessory is painted in
  // Head) — reading it as a wear question put a Packing Towel on the user's
  // body and moved its grams into "Worn" (user report pin, worn-layers suite).
  // The stored filing is the user's own statement, so it is read first: a row
  // filed under a general accessory sub is CARRIED even though the matrix
  // paints it in Head. A catalog suggestion has no stored filing, so its NAME
  // answers through the taxonomy's own accessory split.
  function _accWornOnBody(it) {
    // An item with no filing at all is a possibility the caller may hand over:
    // state it, rather than masking it behind an empty-object default.
    var raw = (it && it.raw) || it;
    if (raw == null) raw = {};
    var sub = raw.subcategory;
    var tokens = Array.isArray(sub) ? sub : String(sub == null ? '' : sub).split(';');
    for (var t = 0; t < tokens.length; t++) {
      var tail = String(tokens[t] == null ? '' : tokens[t]).split('>').pop().trim().toLowerCase();
      if (!tail) continue;
      return tail === 'head' || tail === 'neck';
    }
    try {
      if (GTX && typeof GTX.accessorySubForName === 'function') {
        var byName = String(GTX.accessorySubForName(raw.name || raw.item || it.name) || '').trim();
        return byName === 'Head' || byName === 'Neck';
      }
    } catch (_) { /* no taxonomy bridge → nothing names the body */ }
    return false;
  }

  function _simRole(it, catKey) {
    if (catKey === 'Clothing') {
      /* Head and Neck share the engine's one `acc` role and are told apart by
         their filing sub — the same question `_chipInColumn` asks to decide
         which column a chip is painted in. Catalog picks carry no stored sub,
         so they are resolved from their name by the same taxonomy rule. */
      if (it.layer === 'acc') return _accWornOnBody(it) ? 'worn' : 'packed';
      if (['gloves', 'active', 'shell', 'bottom', 'socks', 'shoes'].indexOf(it.layer) !== -1) return 'worn';
      return 'packed';
    }
    // A BOTTLE is a vessel, not a consumable: it is gear you carry, and the
    // water inside it is the trip requirement below. Treating it as a
    // consumable put a 90 g flask in the "Consumables" bucket and left the
    // water it would hold unaccounted for.
    if (catKey === 'Cook & Hydration' && it.layer === 'food') return 'consumable';
    if (catKey === 'Essentials' && (it.layer === 'sun' || String(it.name || '').toLowerCase().indexOf('inreach') !== -1)) return 'worn';
    return 'packed';
  }

  // Consumables for the simulated trip: WATER + FOOD, scaled by how long the
  // trip actually is. The engine owns the rates (`consumableLoad`, mirroring
  // `consumableModel` in the fixture); this supplies the length, which is the
  // only thing a panel can know that the engine cannot.
  //
  // The rule that matters is the one in the last two lines. Water is always
  // the REQUIREMENT — no closet item provides water mass. Food is the GREATER
  // of the requirement and the food you own. The old code added a flat lump
  // ON TOP of the closet's own food weights, which counted a single meal twice
  // and inflated every pack total, capacity warning and Ultralight comparison;
  // taking the max makes the double-count structurally impossible.
  // ── THE SIMULATOR IS A GEAR ESTIMATOR, NOT A PACKING LIST ──────────────
  //
  // Food and water intake are EXCLUDED from every number this drawer states:
  // the weight breakdown, the total, the pack-capacity check, and the Pack
  // Summary opened from it. The user asked for this explicitly — the card was
  // answering "what does my GEAR weigh", and roughly half of it was calories
  // and litres the closet has no opinion about.
  //
  // The engine's `consumableLoad` is still the thing that computes them, and it
  // is still correct: the Active Trip needs them, and the Gear Pack widget
  // computes its own from the user's real `weightType: 'consumable'` items.
  // Neither of those routes through here — this module is the ONLY caller of
  // `consumableLoad` in the app — so excluding the masses from THIS projection
  // cannot change what the Active Trip carries.
  //
  // What is deliberately NOT changed: the closet food items a user owns are
  // still collected (`closetFoodG`) and still passed to the engine, so the
  // rates a trip would need stay inspectable. Only the SIMULATOR's reported
  // mass drops them.
  var SIM_COUNTS_CONSUMABLES = false;
  // "2 days" / "1 day". Built here rather than interpolated raw, because a bare
  // `{days}` reads as "2 of planned food and water" — the number lands where a
  // unit belongs and the sentence stops being a sentence.
  function _simDaysPhrase(days) {
    var n = Math.max(1, Math.round(Number(days) || 1));
    var unit = n === 1
      ? _t('panel.gearOptimizer.dayUnit', 'day')
      : _t('panel.gearOptimizer.daysUnit', 'days');
    return n + ' ' + unit;
  }
  function _simConsumables(closetFoodG) {
    var tripDays = 1;
    try {
      var d = _readTripDraft();
      if (d && d.durationDays) tripDays = Math.max(1, Number(d.durationDays));
    } catch (_) { }
    // No engine → a stated conservative load plus ONE warning. Not silence: a
    // zero-consumable pack total would look like a precise answer.
    var load = (GK && typeof GK.consumableLoad === 'function')
      ? GK.consumableLoad({ tempC: _simTemp, shape: _tripStyle(), days: tripDays })
      : (function () {
        _warnNoConsumableEngine();
        var days = _tripStyle() === 'day' ? tripDays : Math.max(2, tripDays);
        return { days: days, waterG: 3000 * days, foodG: 800 * days, totalG: 3800 * days };
      })();
    var foodG = Math.max(load.foodG, closetFoodG || 0);
    return {
      days: load.days,
      waterG: load.waterG,
      waterRequiredG: load.waterG,
      foodG: foodG,
      foodRequiredG: load.foodG,
      closetFoodG: closetFoodG || 0,
      foodFromCloset: (closetFoodG || 0) > load.foodG,
      totalG: load.waterG + foodG
    };
  }

  var _warnedNoConsumableEngine = false;
  function _warnNoConsumableEngine() {
    if (_warnedNoConsumableEngine) return;
    _warnedNoConsumableEngine = true;
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      console.warn('[GearOptimizer] GearKit.consumableLoad unavailable — using the documented fallback consumable rates.');
    }
  }

  // Project the live simulator's total skin-out weight for one strategy.
  // The strategy is passed explicitly so the Ultralight notice can compare
  // it with Recommended without temporarily changing the panel's global mode.
  // `knownWeights` keeps a missing item weight from becoming a precise-looking
  // zero in the comparison UI.
  function _simWeightTotals(strategyMode) {
    var matchedTemp = _tempByKey(_bandForTemp(_simTemp)) || TEMPS[3];
    var targetAct = !_activitiesPluginEnabled() ? 'any'
      : (_activeAct === 'all' ? 'hiking' : _activeAct);
    var packedWt = 0, wornWt = 0;
    // Food in the closet is COLLECTED here and fed to `_simConsumables` after
    // the loop, so the total can take the greater of requirement and what you
    // own. Adding it inline is the bug this replaced.
    var closetFoodG = 0;
    var knownWeights = true;
    var totalItemsCount = 0;
    var seen = {};
    for (var k = 0; k < TAXONOMY.ORDER.length; k++) {
      var catKey = TAXONOMY.ORDER[k];
      if (!_catInShape(catKey, true)) continue;
      var catAct = _catHasActivityAxis(catKey) ? targetAct : 'any';
      var catItems = _tablePackItems(catKey, matchedTemp.key, catAct, seen, null, strategyMode);
      for (var i = 0; i < catItems.length; i++) {
        var it = catItems[i];
        var role = _simRole(it, catKey);
        var wt = _wtG(it);
        if (wt <= 0) knownWeights = false;
        if (role === 'consumable') closetFoodG += wt;
        else if (role === 'packed') packedWt += wt;
        else if (role === 'worn') wornWt += wt;
        totalItemsCount++;
      }
    }
    var cons = _simConsumables(closetFoodG);
    // The one place the food/water mass is EXCLUDED (see SIM_COUNTS_CONSUMABLES).
    // `cons` still travels with the result so a caller that genuinely wants the
    // requirement can read it — the total is what the drawer states, and the
    // total is gear.
    var consWt = SIM_COUNTS_CONSUMABLES ? cons.totalG : 0;
    return {
      packedWt: packedWt,
      wornWt: wornWt,
      consWt: consWt,
      cons: cons,
      totalWt: packedWt + wornWt + consWt,
      totalItemsCount: totalItemsCount,
      knownWeights: knownWeights
    };
  }

  function _simCoverageScoreModel() {
    // The simulator is a live trip, not a season-wide matrix audit. Score the
    // temperature band currently selected in the simulator and only the
    // activity currently selected there (All Activities still means all
    // activities at that one temperature). This keeps a complete -5°C
    // cycling load at 100% instead of charging it for gaps in unrelated
    // temperature rows.
    var temp = _tempByKey(_bandForTemp(_simTemp)) || TEMPS[3];
    var actsToCheck = _activeAct === 'all' ? _ACTS : [{ key: _activeAct }];
    var model = {
      total: 0, covered: 0, partial: 0, gaps: 0, reuseLayers: 0,
      points: 0, score: 100, entries: []
    };
    /* EVERY category this trip plans, not Clothing alone (audit finding: the
       dial read "All required layers covered" over an overnight trip with no
       bag, pad or tent, while the condensed digest two views away scored all
       eight categories — two dials, one word). The membership is
       `_catInShape(catKey, true)`, the same set `_simWeightTotals` packs from,
       so the verdict and the pack it describes cannot be about different trips. */
    var cats = [];
    for (var ci = 0; ci < TAXONOMY.ORDER.length; ci++) {
      if (_catInShape(TAXONOMY.ORDER[ci], true)) cats.push(TAXONOMY.ORDER[ci]);
    }
    for (var a = 0; a < actsToCheck.length; a++) {
      var actKey = actsToCheck[a].key;
      var missing = [];
      var reuseHere = 0;
      // ROLE-level accounting for this activity: `requiredHere` is the number of
      // roles every in-shape category asks for at this band, `coveredHere` the
      // ones actually owned. The score is that fraction — not "one point per
      // activity", which made a clothing-complete pack read a flat 50% (one
      // activity, some category missing, always "partial").
      var requiredHere = 0;
      var coveredHere = 0;
      var ri;
      // `cov.ok` is TRUE for a GHOST (a catalog suggestion the user does not
      // own) — the split `_layerCoverage` documents, where the STATE asks "does
      // the engine answer this layer" and the SCORE asks "do I own it". The
      // score was reading the state's answer, so a required layer with nothing
      // but a suggestion behind it counted as covered: the dial read "100% ·
      // Dialed · all required layers covered" while the cell beside it painted
      // its own "required layer missing" warning, and the details modal listed
      // no missing layer at all. `_coverageFraction` already excludes ghosts for
      // exactly this reason (the reported symptom: the dial read 100% for a
      // closet holding nothing) — the fix never reached this function.
      for (var c = 0; c < cats.length; c++) {
        var catKey = cats[c];
        /* A kit category is a checklist with ONE state, and its own gap answer is
           `_kitMissing` — the list the coverage strip's "add missing kit" line
           names. Counting it here is what stops a shelter-less overnight trip
           from scoring full readiness. */
        if (_isKit(catKey)) {
          // A kit counts as ONE role, covered when none of its roles is missing.
          //
          // A KIT WITH NO ROLES IS NOT A COVERED ROLE. `_kitMissing` is empty
          // when the band asks the kit for nothing (a day trip's Companion, a
          // warm band's winter fuel), so scoring it 1/1 handed an EMPTY CLOSET
          // a point: the dial read 8% while the details modal listed every
          // layer missing (user report 2026-11-25: "why 17% gap if I don't have
          // gear closet items at all?"). Nothing to own is not something
          // covered — the same rule the digest already states for an empty
          // requirement set.
          if (!_kitRoleCount(catKey)) continue;
          requiredHere += 1;
          var kitGaps = _kitMissing(catKey);
          if (!kitGaps.length) coveredHere += 1;
          for (var kg = 0; kg < kitGaps.length; kg++) missing.push(kitGaps[kg]);
          continue;
        }
        var spec = _requiredLayers(catKey, temp.key);
        for (ri = 0; ri < spec.req.length; ri++) {
          requiredHere += 1;
          var cov = _layerCoverage(catKey, spec.req[ri], temp.key, actKey);
          if (!cov.ok || cov.ghost) {
            missing.push(_layerLabel(catKey, spec.req[ri]));
          } else {
            coveredHere += 1;
            if (cov.reuse && _mode === 'recommended') reuseHere++;
          }
        }
        for (var gi = 0; gi < spec.anyOf.length; gi++) {
          var group = spec.anyOf[gi] || [];
          var groupHasItem = false;
          for (var mi = 0; mi < group.length; mi++) {
            var gcov = _layerCoverage(catKey, group[mi], temp.key, actKey);
            if (gcov.ok && !gcov.ghost) {
              groupHasItem = true;
              if (gcov.reuse && _mode === 'recommended') reuseHere++;
              break;
            }
          }
          requiredHere += 1;
          if (!groupHasItem) {
            var groupLabels = [];
            for (var li = 0; li < group.length; li++) {
              groupLabels.push(_layerLabel(catKey, group[li]));
            }
            if (groupLabels.length) missing.push(groupLabels.join(' / '));
          } else {
            coveredHere += 1;
          }
        }
      }

      // A CONDITION WITH NOTHING TO OWN IS NOT A CHECK. Scoring it 1.0 is the
      // other half of the empty-closet score: a row the trip asks nothing of
      // must leave the denominator alone rather than add a full point — with no
      // required roles the fraction below defaults to 1.
      if (!requiredHere) continue;
      model.total++;
      model.reuseLayers += reuseHere;
      // The verdict comes from the OWNERSHIP read above, not from
      // `_coverageState` (which counts a ghost as an answer, by design). Two
      // questions, one dial: the badge beside the matrix may say "the engine
      // answers this", the dial must say "you own this".
      var state = missing.length === 0 ? 'covered' : (coveredHere > 0 ? 'partial' : 'gap');
      if (state === 'covered') model.covered++;
      else if (state === 'partial') model.partial++;
      else model.gaps++;
      if (missing.length) {
        model.entries.push({
          tempLabel: temp.label,
          tempIcon: temp.icon,
          actLabel: actKey === 'any' ? _t('panel.gearOptimizer.anyActivity', 'Any activity') : _actDisplay(actKey),
          state: state,
          missing: missing
        });
      }
      // Reuse earns PARTIAL credit, so a pack built from off-band gear tops out
      // below 100% and the gauge can never claim "Dialed" while the cells are
      // showing reuse warnings. The fraction is per ROLE, so one reused layer of
      // twenty moves the number by one twentieth — visible without dominating.
      var roleFraction = requiredHere ? (coveredHere / requiredHere) : 1;
      var reusePenalty = reuseHere ? REUSE_CREDIT_PENALTY * (reuseHere / Math.max(1, requiredHere)) : 0;
      model.points += Math.max(0, roleFraction - reusePenalty);
    }
    model.score = model.total > 0 ? Math.round((model.points / model.total) * 100) : 100;
    return model;
  }

  function _scoreDetailsModalHtml(model, scoreText, scoreColor, readiness) {
    var title = _t('panel.gearOptimizer.scoreDetailsTitle', 'Why {score}?').replace('{score}', model.score + '%');
    // ONE NEEDS LIST PER DISTINCT SET, NOT ONE PER ROW (user request: "simplify
    // this, it is a bit verbose"). Every temperature × activity row demanded the
    // same fourteen layers, so the dialog printed that chip row four times — 56
    // chips for one finding. Conditions are grouped by their missing-layer
    // signature: each list is stated once, with the conditions that share it as
    // compact lines inside the same card.
    var groupOrder = [];
    var groupsBySig = {};
    for (var gi = 0; gi < model.entries.length; gi++) {
      var gEntry = model.entries[gi];
      var sig = (gEntry.missing || []).join('\u0000');
      if (!groupsBySig[sig]) {
        groupsBySig[sig] = { missing: gEntry.missing || [], conditions: [] };
        groupOrder.push(sig);
      }
      groupsBySig[sig].conditions.push(gEntry);
    }
    var rows = '';
    for (var g = 0; g < groupOrder.length; g++) {
      var group = groupsBySig[groupOrder[g]];
      var conds = '';
      for (var c = 0; c < group.conditions.length; c++) {
        var cond = group.conditions[c];
        var stateLabel = cond.state === 'partial'
          ? _t('panel.gearOptimizer.partial', 'partial')
          : _t('panel.gearOptimizer.gap', 'gap');
        conds += '<div class="gop-score-detail-row" data-state="' + _escAttr(cond.state) + '">' +
          '<div class="gop-score-detail-head">' +
            '<span class="gop-score-detail-condition">' + (cond.tempIcon || '') + ' ' + _esc(cond.tempLabel) + ' · ' + _esc(cond.actLabel) + '</span>' +
            '<span class="gop-score-detail-state">' + _esc(stateLabel) + '</span>' +
          '</div>' +
        '</div>';
      }
      var chips = '';
      for (var m = 0; m < group.missing.length; m++) {
        chips += '<span class="gop-score-need-chip">' + _esc(group.missing[m]) + '</span>';
      }
      rows += '<div class="gop-score-gap">' + conds +
        (chips
          ? '<div class="gop-score-detail-needs"><span class="gop-score-needs-lead">'
            + _t('panel.gearOptimizer.scoreNeeds', 'Needs') + '</span>' + chips + '</div>'
          : '') +
      '</div>';
    }
    // MOST OF THE READINESS CARD'S EXPLANATION LIVES HERE (user request: move
    // the missing-gear detail into this dialog). The card states the verdict;
    // this dialog carries the context that made it — the trip's dark window,
    // what the score counts, and what the selected trip style leaves out.
    var detailInfo = readiness || {};
    var darkLine = detailInfo.darkLine || '';
    var hidden = detailInfo.hidden || [];
    var styleLabel = detailInfo.styleLabel || '';
    var styleDesc = detailInfo.styleDesc || '';
    var hiddenHtml = '';
    if (hidden.length) {
      var hidePills = '';
      for (var hx = 0; hx < hidden.length; hx++) {
        hidePills += '<span class="sim-hide-pill"><span class="sim-hide-ico" aria-hidden="true">'
          + hidden[hx].ico + '</span>' + _esc(hidden[hx].label) + '</span>';
      }
      var hideLead = _t('panel.gearOptimizer.hideLead', 'Not planned for a {style}:')
        .replace('{style}', styleLabel);
      // One quiet strip, not a card inside a card: this is a STATEMENT about the
      // plan (nothing to open, nothing to dismiss), so it gets the least chrome
      // in the dialog. The WHY is the style picker's own sentence — one
      // descriptor, two readers, so this cannot explain a style the control does
      // not.
      // The wrapper keeps EXACTLY the shared `sim-readiness-hide` class: it is
      // the hook the readiness pins read to find the left-out list, and this
      // dialog is where that list now lives. The dialog's own styling targets it
      // from `.gop-score-modal-body` rather than adding a second class name.
      hiddenHtml = '<div class="sim-readiness-hide">' +
        '<span class="sim-readiness-hide-lead">' + _esc(hideLead) + '</span>' +
        hidePills +
        (styleDesc ? '<span class="sim-readiness-hide-why">' + _esc(styleDesc) + '</span>' : '') +
      '</div>';
    }
    if (!rows) {
      // Every required layer is met, but some are met only by reuse — so the
      // score is below 100% and saying plain "covered" here would repeat the
      // lie the gauge just stopped telling.
      rows = model.reuseLayers > 0
        ? '<div class="gop-score-complete gop-score-complete--reuse">' +
          '<strong><span class="gop-ui-ico" aria-hidden="true">' + '<svg class=\"ul-ico-svg gop-ui-svg\" viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M20 6 9 17l-5-5\"></path></svg>' + '</span> ' + _esc(_t('panel.gearOptimizer.scoreReuseTitle', 'Covered, but partly by reuse')) + '</strong>' +
          '<span>' + _t('panel.gearOptimizer.scoreReuseBody', 'No layer is missing, but {n} are met only by gear rated for other temperatures, so the score stays below 100%. Add temperature-appropriate gear to reach full readiness.').replace('{n}', model.reuseLayers) + '</span>' +
        '</div>'
        : '<div class="gop-score-complete">' +
          '<strong><span class="gop-ui-ico" aria-hidden="true">' + '<svg class=\"ul-ico-svg gop-ui-svg\" viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M20 6 9 17l-5-5\"></path></svg>' + '</span> ' + _esc(_t('panel.gearOptimizer.scoreCompleteTitle', 'Current simulator condition is covered')) + '</strong>' +
          '<span>' + _t('panel.gearOptimizer.scoreCompleteBody', 'No required clothing layer is missing from the live simulator temperature and activity.') + '</span>' +
        '</div>';
    }

    return '<div class="gop-score-modal-overlay" id="gop-score-details-modal" hidden>' +
      '<div class="gop-score-modal" role="dialog" aria-modal="true" aria-labelledby="gop-score-details-title">' +
        '<div class="gop-score-modal-header">' +
          '<div><span class="gop-score-modal-eyebrow">' + _t('panel.gearOptimizer.scoreReadiness', 'Gear readiness') + '</span>' +
            '<h2 class="gop-score-modal-title" id="gop-score-details-title">' + _esc(title) + '</h2></div>' +
          '<span class="gop-score-modal-verdict" style="color:' + scoreColor + ';">' + _esc(scoreText) + '</span>' +
          '<button type="button" class="gop-mcp-close" id="btn-close-score-details" aria-label="' + _t('panel.gearOptimizer.close', 'Close') + '">✕</button>' +
        '</div>' +
        '<div class="gop-score-modal-body">' +
          // The three counts as a STAT ROW: a sentence of numbers was the dullest
          // way to state them, and each number now owns its colour so “4 with no
          // coverage” reads before the words do.
          '<div class="gop-score-stats">' +
            '<span class="gop-score-stat" data-state="covered"><b>' + model.covered + '</b>'
              + _t('panel.gearOptimizer.scoreStatCovered', 'covered') + '</span>' +
            '<span class="gop-score-stat" data-state="partial"><b>' + model.partial + '</b>'
              + _t('panel.gearOptimizer.scoreStatPartial', 'partial') + '</span>' +
            '<span class="gop-score-stat" data-state="gap"><b>' + model.gaps + '</b>'
              + _t('panel.gearOptimizer.scoreStatGaps', 'no coverage') + '</span>' +
          '</div>' +
          '<p class="gop-score-note">' +
            (darkLine ? _esc(darkLine) + ' · ' : '') +
            _esc(_t('panel.gearOptimizer.dialScope', 'Counts every category this trip plans.')) +
          '</p>' +
          hiddenHtml +
          '<section class="gop-score-detail-list">' +
            // The head labels a list of SHORTFALLS. With none, `rows` is already
            // the verdict, so a heading carrying the same sentence above it said
            // it twice; the completion card is the statement.
            (model.entries.length
              ? '<div class="gop-score-list-head">' +
                  '<h3>' + _t('panel.gearOptimizer.scoreGapsShort', 'Where it falls short') + '</h3>' +
                  '<span class="gop-score-list-meta">' + model.entries.length + '</span>' +
                '</div>'
              : '') +
            rows +
          '</section>' +
          // Two essays became two sentences: the dialog's question is "why this
          // score", and the mechanism is a clause, not a section.
          '<div class="gop-score-notes">' +
            '<p><b>' + _t('panel.gearOptimizer.scoreHowLead', 'How it counts') + '</b> '
              + _t('panel.gearOptimizer.scoreHowShort', 'Every required layer for the live temperature and activity — the score is the share of them covered.') + '</p>' +
            '<p><b>' + _t('panel.gearOptimizer.score100Lead', 'Reaching 100%') + '</b> '
              + _t('panel.gearOptimizer.score100Short', 'Cover every one. Compatible, reusable or suggested gear all count.') + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="gop-score-modal-footer">' +
          '<span>' + _t('panel.gearOptimizer.scoreFooterShort', 'Updates with the live condition and your closet.') + '</span>' +
          '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" id="btn-done-score-details">' + _t('panel.gearOptimizer.done', 'Done') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  // The SAME resolver the inline summary line and the per-cell ⓘ read, turned
  // into a list the user can actually read. A tooltip cannot hold it: the rain
  // scenario adds a Shell to four categories, and a title attribute truncated by
  // the OS is not an explanation. This overlay is the ONE full breakdown, and
  // the summary text and the inline ⓘ both open it rather than each carrying
  // their own copy of the answer.
  //
  // It reuses the score modal's classes deliberately — a second dialog visual
  // system in one panel is how two dialogs stop looking like siblings.
  function _scenarioExtraModalHtml(extraTriggers) {
    if (!extraTriggers || !extraTriggers.length) return '';
    var groups = '';
    for (var i = 0; i < extraTriggers.length; i++) {
      var tr = extraTriggers[i];
      var rows = '';
      for (var j = 0; j < tr.layers.length; j++) {
        var l = tr.layers[j];
        // The LAYER NAME leads and the category is the right-hand qualifier.
        // Name-first because the name is the subject of the question ("what
        // extra clothing did this add?") and the category is only there to say
        // which column it belongs to. The category NAME and ICON come from the
        // taxonomy, the same source the matrix row headers read — a second
        // spelling of "Clothing" here would drift from the column in view.
        var catMeta = TAXONOMY.CATEGORIES[l.cat] || null;
        rows += '<li class="gop-extra-layer">'
          + '<span class="gop-extra-layer-name">' + _esc(l.label) + '</span>'
          + '<span class="gop-extra-layer-cat">' + (catMeta ? '<span aria-hidden="true">' + _taxCatIco(l.cat, catMeta.icon) + '</span> ' + _esc(catMeta.label) : '') + '</span></li>';
      }
      groups += '<section class="gop-extra-group">'
        + '<h3 class="gop-extra-group-head">'
        + '<span class="gop-extra-ico" aria-hidden="true">' + tr.ico + '</span>'
        + _esc(tr.label) + '</h3>'
        + '<ul class="gop-extra-layer-list">' + rows + '</ul>'
        + '</section>';
    }
    return '<div class="gop-score-modal-overlay" id="gop-scenario-extra-modal" hidden>'
      + '<div class="gop-score-modal" role="dialog" aria-modal="true" aria-labelledby="gop-scenario-extra-title">'
      + '<div class="gop-score-modal-header">'
      + '<div><span class="gop-score-modal-eyebrow">'
      + _t('panel.gearOptimizer.extraModalEyebrow', 'Gear readiness') + '</span>'
      + '<h2 class="gop-score-modal-title" id="gop-scenario-extra-title">'
      + _esc(_t('panel.gearOptimizer.extraModalTitle', 'What this scenario adds')) + '</h2></div>'
      + '<button type="button" class="gop-mcp-close" id="btn-close-scenario-extra" aria-label="'
      + _t('panel.gearOptimizer.close', 'Close') + '">✕</button>'
      + '</div>'
      + '<div class="gop-score-modal-body">'
      + '<div class="gop-score-summary">'
      + _esc(_t('panel.gearOptimizer.extraModalBody',
        'These layers are added by the weather and trip style in the scenario above — not by the temperature. Drop the layer, keep it as a suggestion, or close this to go back to the matrix.'))
      + '</div>'
      + '<section class="gop-score-detail-list">' + groups + '</section>'
      + '</div>'
      + '<div class="gop-score-modal-footer">'
      + '<span>' + _esc(_t('panel.gearOptimizer.extraModalFooter',
        'The list follows the scenario above: change the weather or trip style and it changes with them.')) + '</span>'
      + '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" id="btn-done-scenario-extra">'
      + _t('panel.gearOptimizer.done', 'Done') + '</button>'
      + '</div>'
      + '</div></div>';
  }

  function _renderSimulatorDrawer() {
    var scoreModel = _simCoverageScoreModel();
    var scoreVal = scoreModel.score;
    var scoreText = scoreVal >= 90 ? _t('panel.gearOptimizer.scoreDialed', 'Dialed') : scoreVal >= 75 ? _t('panel.gearOptimizer.scoreGood', 'Good') : scoreVal >= 50 ? _t('panel.gearOptimizer.scorePartial', 'Partial') : _t('panel.gearOptimizer.scoreGaps', 'Gaps');
    var scoreColor = scoreVal >= 90 ? '#34d399' : scoreVal >= 75 ? '#38bdf8' : scoreVal >= 50 ? '#fbbf24' : '#f87171';
    var readinessMessage = scoreVal >= 90
      ? _t('panel.gearOptimizer.simReadinessCovered', 'All required layers covered')
      : _t('panel.gearOptimizer.simReadinessReview', 'Review the missing layers below');
    // The day's DARK WINDOW (user request): a trip that sets off before first
    // light or finishes after last light needs a lamp, and the simulator's own
    // scenario cannot see the trip's clock — it has a temperature, a weather and
    // a length, but no hour. So the clock is stated BESIDE the readiness verdict
    // (read from the ONE rule in GearKit, the same one the gear checklist's
    // advice card states) rather than folded into the simulated requirement set:
    // the scenario is hypothetical, the trip's departure time is not.
    var darkWindow = null;
    try { darkWindow = (GK && typeof GK.readTripDarkWindow === 'function') ? GK.readTripDarkWindow() : null; } catch (_) { darkWindow = null; }
    var darkLine = '';
    if (darkWindow && darkWindow.dark === true) {
      var darkBits = [];
      if (darkWindow.startsDark) {
        darkBits.push(_t('panel.gearOptimizer.darkStarts', 'starts {time}').replace('{time}', GK.minutesToHhmm(darkWindow.startMin)));
      }
      if (darkWindow.endsDark) {
        darkBits.push(_t('panel.gearOptimizer.darkEnds', 'finishes {time}').replace('{time}', GK.minutesToHhmm(darkWindow.endMin)));
      }
      darkLine = '🔦 ' + _t('panel.gearOptimizer.darkWindowNote', '{when} \u2014 after dark. A headlamp is required.')
        .replace('{when}', darkBits.join(' \u00b7 '));
    }

    // WHY the scenario asks for more than the temperature does. The score and
    // the "All required layers covered" line answer "is the kit complete?" — a
    // complete kit can still contain a layer the temperature never asked for, and
    // nothing said so (user report). This line names the triggers; the tooltip
    // carries the whole layer list. Both come from `_scenarioExtraTriggers`, the
    // SAME resolver the per-cell ⓘ reads, so the summary and the matrix cannot
    // tell two different stories about the same requirement.
    var extraTriggers = _scenarioExtraTriggers(_bandForTemp(_simTemp));
    var extraWhyHtml = '';
    if (extraTriggers.length) {
      var whySentences = [];
      var whyLabels = [];
      var whyPills = '';
      for (var e = 0; e < extraTriggers.length; e++) {
        var xTr = extraTriggers[e];
        var xLayerNames = [];
        for (var xq = 0; xq < xTr.layers.length; xq++) xLayerNames.push(xTr.layers[xq].label);
        whySentences.push(_t('panel.gearOptimizer.extraWhyEach', '{trigger} adds {layers}.').replace('{trigger}', xTr.label).replace('{layers}', xLayerNames.join(', ')));
        whyLabels.push(xTr.label);
        whyPills += '<span class="sim-why-pill"><span class="sim-why-ico" aria-hidden="true">' + xTr.ico + '</span>' + _esc(xTr.label) + '</span>';
      }
      var extraLead = _t('panel.gearOptimizer.extraWhyLead', 'Extra for this scenario:');
      var extraBody = _t('panel.gearOptimizer.extraWhyBody', '{list} These come from the weather and trip style in the scenario above, not from the temperature.').replace('{list}', whySentences.join(' '));
      var extraAria = _t('panel.gearOptimizer.extraWhyAria', 'Why are these extra layers here?') + ' ' + whyLabels.join(', ') + '. ' + extraBody;
      extraWhyHtml = '<div class="sim-readiness-why">' +
        '<span class="sim-readiness-why-lead">' + _esc(extraLead) + '</span>' +
        whyPills +
        // A real <button>, like the score gauge beside it: the explanation has
        // to be reachable by keyboard and announced, not hover-only. It opens
        // the SAME overlay the summary text does — the tooltip stays as the
        // hover preview, but there is now ONE full breakdown rather than two
        // independent copies of the answer that can disagree.
        '<button type="button" id="btn-readiness-extra-why" class="sim-readiness-why-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="gop-scenario-extra-modal" aria-label="' + _escAttr(extraAria) + '" title="' + _escAttr(extraBody) + '">' +
        _whyIconSvg() + '</button>' +
        '</div>';
    }

    // WHAT THIS TRIP STYLE LEAVES OUT, under the "what this scenario adds" line
    // — the two halves of the same sentence about one plan. It is a STATEMENT,
    // not a control (nothing to open, nothing to dismiss): the list is short, it
    // is a fact about the style rather than an action, and the reason is already
    // on screen in the style picker.
    //
    // Gated on the simulator, because with it off there is no trip to project —
    // that view is a whole-catalogue checklist and no style is in force, so
    // claiming anything is hidden there would be inventing a fact.
    // Read here because the readiness line below is its FIRST reader in this
    // function; the labels further down read the same table.
    var styleMeta = _styleMeta();
    // The style's exclusions are collected here and rendered INSIDE the gear
    // readiness dialog (user request). The card only keeps the verdict and the
    // scenario-extra pills; the exclusions and their reason are detail.
    var hideItems = [];
    var hideStyle = null;
    if (_simActive()) {
      hideItems = _styleHiddenList(_simTripStyle);
      if (hideItems.length) hideStyle = styleMeta[_simTripStyle] || styleMeta.overnight;
    }

    var totalClosetWt = 0;
    for (var k = 0; k < TAXONOMY.ORDER.length; k++) {
      var cat = CATS[TAXONOMY.ORDER[k]];
      for (var i = 0; i < cat.items.length; i++) totalClosetWt += _wtNum(cat.items[i]);
    }

    var weatherIcons = {
      clear: '<svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"></path></svg>',
      rain: '<svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 18a4 4 0 0 1 0-8 5 5 0 0 1 9.7-1.2A3.5 3.5 0 0 1 17.5 15H17"></path><path d="M8 20l1-2M12 21l1-3M16 20l1-2"></path></svg>',
      downpour: '<svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 17a4 4 0 0 1 0-8 5 5 0 0 1 9.7-1.2A3.5 3.5 0 0 1 17.5 14H17"></path><path d="M8 21l1.5-4M12 22l1.5-5M16 21l1.5-4"></path></svg>',
      wind: '<svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 14h11a2 2 0 1 0-2-2"></path><path d="M3 10h13a2 2 0 1 0-2-2"></path><path d="M5 18h8a2 2 0 1 1-2 2"></path></svg>',
      gale: '<svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 14h12a2.5 2.5 0 1 0-2.5-2.5"></path><path d="M2 10h14a2.5 2.5 0 1 0-2.5-2.5"></path><path d="M4 18h9a2.5 2.5 0 1 1-2.5 2.5"></path></svg>',
      snow: '<svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2v20M4.9 4.9l14.2 14.2M19.1 4.9 4.9 19.1M2 12h20"></path></svg>',
      storm: '<svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 16a4 4 0 0 1 0-8 5 5 0 0 1 9.7-1.2A3.5 3.5 0 0 1 17.5 13H17"></path><path d="M13 13l-2 4h4l-2 4"></path></svg>'
    };
    var weatherLabels = {
      clear: _t('panel.gearOptimizer.wxClear', 'Clear Sky'),
      rain: _t('panel.gearOptimizer.wxRain', 'Rain / Deluge'),
      downpour: _t('panel.gearOptimizer.wxDownpour', 'Heavy Rain / Downpour'),
      wind: _t('panel.gearOptimizer.wxWind', 'High Wind'),
      gale: _t('panel.gearOptimizer.wxGale', 'Gale / Strong Wind'),
      snow: _t('panel.gearOptimizer.wxSnow', 'Freezing Snow'),
      storm: _t('panel.gearOptimizer.wxStorm', 'Storm (rain + gale)')
    };
    var styleIcons = { overnight: styleMeta.overnight.ico, day: styleMeta.day.ico, multi: styleMeta.multi.ico };
    var styleLabels = {
      overnight: styleMeta.overnight.label,
      day: styleMeta.day.label,
      multi: styleMeta.multi.label
    };
    // The pill states the TRIP STYLE, always (user report: it used to show the
    // selected backpack's name under a "Trip Style:" label — one control, two
    // subjects, and the label lied). Nothing is selected here any more: the
    // backpack reference is derived from the closet and the load (see
    // `_simRecommendedPack`), so the popover holds the three styles and
    // nothing else. The Trip Style is the picker's only subject again.
    var pillStyleIco = styleIcons[_simTripStyle] || '⛺';
    var pillStyleVal = styleLabels[_simTripStyle] || 'Overnight';

    // The activity the SIMULATOR is running. 'all' is the coverage filter — the
    // whole drawer already plans with `hiking` when it is selected (`_simShape`,
    // the pack projection, the HUD line) — so the pill states that activity
    // instead of a filter it cannot select, and the menu has no option that
    // leaves it unanswerable (user request 2026-11-23).
    var simAct = _activeAct === 'all' ? 'hiking' : _activeAct;
    var actLabel = _actDisplay(simAct);
    var actIcon = ACT_BASE_ICONS[simAct] || '🏃';
    var tempDesc = _simTemp <= 0 ? _t('panel.gearOptimizer.freezing', 'Freezing') : _simTemp <= 8 ? _t('panel.gearOptimizer.chilly', 'Chilly') : _simTemp <= 15 ? _t('panel.gearOptimizer.mild', 'Mild') : _t('panel.gearOptimizer.warm', 'Warm');

    var strokeDashoffset = Math.round(94.25 * (1 - scoreVal / 100));

    // Live Pack Weight breakdown calculation. The same strategy-aware model
    // powers the Ultralight-vs-Recommended notice below the matrix.
    var simTotals = _simWeightTotals(_mode);
    var simPackedWt = simTotals.packedWt;
    var simWornWt = simTotals.wornWt;
    var simConsWt = simTotals.consWt;
    var totalItemsCount = simTotals.totalItemsCount;
    var simTotalTripWt = simTotals.totalWt;

    // WHICH PACK, stated — not only when it is too small.
    //
    // The user asked whether the engine recommends the bigger pack when the
    // load needs one, and the honest answer had been "it never recommends a
    // pack at all": Backpack is not one of the seven categories
    // `strategyPlan` plans, so the gear list was byte-identical whatever was in
    // the closet. It still is — changing WHICH gear you carry because your
    // pack is small is a different decision, and not one to make silently.
    //
    // What is missing, and is fixed here, is the ANSWER. The pack that suits
    // this load is derived (`_simRecommendedPack`: the smallest that fits, the
    // least-over one when none does) and now NAMES itself, with the load it
    // was measured against. The over-capacity case remains the exception: the
    // same line, prefixed as a warning, because then it is bad news.
    //
    // Load in the pack = the gear you pack (worn stays on the body). Volume
    // heuristic: packed gear ≈ 100 g/L, the documented estimate the whole
    // capacity model rests on. No pack in the closet → nothing to measure and
    // nothing said, which is a statement about the closet rather than the trip.
    //
    // Consumables are NOT in this figure, by the same decision as the weight
    // card above (SIM_COUNTS_CONSUMABLES): the user asked for the simulator's
    // capacity verdict to drop food and water too. `simConsWt` is 0, so the
    // line below is written as packed-only rather than packed + consumables —
    // say what the number is, not what it used to include.
    var packCapWarn = '';
    var loadG = simPackedWt;
    var estVolL = Math.round(loadG / 100);
    var selPack = _simRecommendedPack(loadG, estVolL);
    if (selPack) {
      var capBits = [];
      if (selPack.capacityL != null) capBits.push(selPack.capacityL + ' L');
      if (selPack.comfortWeightG != null) capBits.push((selPack.comfortWeightG / 1000).toFixed(1) + ' kg');
      // The good case, and the only one: `selPack` is the SMALLEST pack that
      // fits, so a load that fits is already matched to the least overkill the
      // closet can offer. Named, not implied — a load with no pack named
      // against it cannot be checked against anything.
      packCapWarn = '<div class="sim-cap-ok" role="status">' +
        '🎒 ' + _t('panel.gearOptimizer.packForTrip', 'Pack for this trip') +
        ': ' + _esc(selPack.name) +
        ' — ' + (loadG / 1000).toFixed(1) + ' kg · ~' + estVolL + ' L' +
        (capBits.length ? ' ' + _t('panel.gearOptimizer.of', 'of') + ' ' + capBits.join(' / ') : '') +
        '</div>';
    } else if (_simOwnedPacks().length) {
      // Nothing the user owns fits. Two sentences, two subjects, because a
      // single line cannot say both "this load is too big" and "here is the
      // best pack you have" without conflating the problem with the remedy:
      //   1. the LOAD is over capacity — stated about the load, naming no pack,
      //      because no pack in the closet can be the one you are told to fail.
      //   2. the BIGGEST pack owned is what to take, with how far short it still
      //      is. Never a promise it cannot keep: reaching this branch means it
      //      does not fit, so "still short by" is always present.
      // Ultralight mode gets the warning and NOT the suggestion (user request):
      // recommending a heavier pack is the opposite of what that mode is for.
      packCapWarn = '<div class="sim-cap-warn" role="status">' +
        '⚠️ ' + _t('panel.gearOptimizer.packOverCapacity', 'Over pack capacity') +
        ' — ' + (loadG / 1000).toFixed(1) + ' kg · ~' + estVolL + ' L' +
        '</div>';
      var upgrade = _mode === 'ultralight' ? null : _simBiggestOwnedPack();
      if (upgrade) {
        var uB = _packBounds(upgrade);
        var upBits = [];
        if (uB.hasV) upBits.push(upgrade.capacityL + ' L');
        if (uB.hasW) upBits.push((upgrade.comfortWeightG / 1000).toFixed(1) + ' kg');
        var uOverW = uB.hasW ? Math.max(0, loadG - upgrade.comfortWeightG) : 0;
        var uOverV = uB.hasV ? Math.max(0, estVolL - upgrade.capacityL) : 0;
        var shortBits = [];
        if (uOverW > 0) shortBits.push('~' + (uOverW / 1000).toFixed(1) + ' kg');
        if (uOverV > 0) shortBits.push('~' + uOverV + ' L');
        packCapWarn += '<div class="sim-cap-up" role="status">' +
          '↗ ' + _t('panel.gearOptimizer.packBiggerOwned', 'Biggest pack in your closet') +
          ': ' + _esc(upgrade.name) +
          (upBits.length ? ' (' + upBits.join(' / ') + ')' : '') +
          (shortBits.length
            ? ' — ' + _t('panel.gearOptimizer.packStillShort', 'still short by') + ' ' + shortBits.join(' / ')
            : '') +
          '</div>';
      }
    }

    // The bar has TWO segments: the gear you pack and the gear you wear. The
    // third (Food/Water) is gone with the consumable mass — a segment kept at
    // zero width would still draw a legend row claiming a weight nobody can
    // see, which is the same lie in a different shape.
    var basePct = Math.max(12, Math.min(88, Math.round((simPackedWt / (simTotalTripWt || 1)) * 100)));
    var wornPct = Math.max(8, 100 - basePct);

    // The drawer is available in EVERY mode (user request: "make it available
    // for manual mode too" — the ⋯ control used to be a 🔒 locked badge there).
    // Manual is still the closet as-is for the SHAPE (`_simShapeFilters`), so a
    // scenario set there drives the band requirements and the weather/style it
    // names without deleting a category from the user's own pack.
    var simOn = _simEnabled;
    var simCollapsed = _simCollapsed === true;
    // COLLAPSED PEEK. A parked drawer used to state only "Active Trip Simulator",
    // so the one thing the user opened it for — which trip am I packing for, and
    // how does my kit score against it — vanished with the body (user request
    // 2026-11-23). The header keeps the scenario's four inputs and the two
    // verdicts, in the same words the pills and HUD cards use.
    var peekHtml = '';
    if (simCollapsed && simOn) {
      peekHtml =
        '<button type="button" class="sim-peek td-side-drawer__peek" id="gop-sim-peek" data-td-side-drawer="expand" title="' + _escAttr(_t('panel.gearOptimizer.expandSim', 'Expand simulator')) + '" aria-label="' + _escAttr(_t('panel.gearOptimizer.expandSim', 'Expand simulator')) + '">' +
          // TEXT, not icon spans: a chip whose only content is a text-default
          // pictograph (🌡️ U+1F321) is an icon position the audit refuses — an
          // emoji font stack can answer it with a box. The peek is text.
          '<span class="sim-peek-chip">' + _esc(_simTemp + '°C (' + tempDesc + ')') + '</span>' +
          '<span class="sim-peek-chip">' + _esc(weatherLabels[_simWeather] || '') + '</span>' +
          '<span class="sim-peek-chip">' + _esc(pillStyleVal) + '</span>' +
          '<span class="sim-peek-chip">' + _esc(actLabel) + '</span>' +
          '<span class="sim-peek-metric" style="color:' + scoreColor + ';">' + scoreVal + '% ' + _esc(scoreText) + '</span>' +
          '<span class="sim-peek-metric">' + (simTotalTripWt / 1000).toFixed(2) + ' kg</span>' +
        '</button>';
    }
    // With the simulator OFF its scenario controls are INERT. They used to
    // render enabled regardless, so a drawer that was on screen with the
    // simulator off still offered a temperature/weather/sun/style/activity
    // picker that filtered nothing (user: "if active live simulator is off we
    // need to disable the filters associated with the active live simulator").
    // Native `disabled` is the whole contract: out of the tab order, no click
    // target, and it cannot disagree with `_simEnabled` because both are read
    // from the same value in this one render.
    var simDisabled = _simEnabled ? '' : ' disabled';

    // The entry fade fires ONLY on a hidden -> shown transition, never on a
    // plain rebuild. `_softRefreshAll()` replaces the whole panel with
    // `slot.innerHTML = _buildHtml(...)` on every search keystroke, so an
    // animation declared on the drawer's own rule replayed on each character
    // and the open drawer visibly re-faded while the user typed (user report).
    // The drawer is not "appearing" on a rebuild - it is already open - so the
    // animation is driven by the visibility change, not by DOM insertion.
    var simEnter = simOn && _simWasOn !== true;
    _simWasOn = simOn;

    // The trigger-badge strip that used to sit here (the Gear Pack's forecast
    // badges, projected onto the simulator's weather token) is GONE by user
    // request: the drawer states enough, and the strip needed a token→reading
    // projection to speak about rules the simulator does not actually apply.
    // The badges themselves are unchanged and still owned by GearKit — the
    // Gear Pack's forecast strip is their only consumer now, and it is a
    // forecast, not a token.

    var sideDrawer = (typeof window !== 'undefined' && window.SideDrawer) ? window.SideDrawer : null;
    var drawerCls = (sideDrawer && typeof sideDrawer.drawerClass === 'function')
      ? sideDrawer.drawerClass({ enter: simEnter, collapsed: simCollapsed })
      : 'td-side-drawer' + (simEnter ? ' td-side-drawer--enter' : '') + (simCollapsed ? ' td-side-drawer--collapsed' : '');
    return '<div class="gop-sim-drawer gop-sim-v2 ' + drawerCls + '" id="trip-simulator-drawer"' + (simOn ? '' : ' hidden') + '>' +
      // The auto-hidden rail is a quiet arrow pointing right. Activating it
      // opens and pins the drawer (turning auto-hide off).
      '<button type="button" class="td-side-drawer__reveal" id="btn-reveal-sim-drawer" data-td-side-drawer="reveal" title="' + _escAttr(_t('panel.gearOptimizer.expandSim', 'Expand simulator')) + '" aria-label="' + _escAttr(_t('panel.gearOptimizer.expandSim', 'Expand simulator')) + '">' + _gopSvg('chevronRight', '›') + '</button>' +
      '<div class="td-side-drawer__top sim-cockpit-top">' +
        '<div class="td-side-drawer__title-wrap sim-cockpit-title-wrap">' +
          '<span class="sim-pulse-dot" aria-hidden="true"></span>' +
          // The 🎯 lives in the dictionary value — the inline duplicate that
          // used to sit here rendered "🎯 🎯 Live Trip Simulator" (user report).
          '<span class="td-side-drawer__title sim-cockpit-title">' + _t('panel.gearOptimizer.activeTripSimTitle', 'Active Trip Simulator') + '</span>' +
        '</div>' +
        '<div class="td-side-drawer__actions sim-cockpit-top-actions">' +
          // Collapse/expand (user request). The drawer states a whole scenario;
          // a reader who has set it should be able to park the body without
          // CLOSING the simulator and losing its ON state. A real button with
          // `aria-expanded` + `aria-controls`, and a decorative caret — the
          // button's own name says what it does.
          '<button type="button" class="gop-mcp-close td-side-drawer__action td-side-drawer__action--collapse gop-sim-collapse" id="btn-collapse-sim-drawer" data-td-side-drawer="collapse" aria-expanded="' + (simCollapsed ? 'false' : 'true') + '" aria-controls="gop-sim-body" title="' + _escAttr(simCollapsed ? _t('panel.gearOptimizer.expandSim', 'Expand simulator') : _t('panel.gearOptimizer.collapseSim', 'Collapse simulator')) + '" aria-label="' + _escAttr(simCollapsed ? _t('panel.gearOptimizer.expandSim', 'Expand simulator') : _t('panel.gearOptimizer.collapseSim', 'Collapse simulator')) + '"><span aria-hidden="true">' + _gopSvg(simCollapsed ? 'chevronRight' : 'chevronLeft', simCollapsed ? '▸' : '◀') + '</span></button>' +
          '<button type="button" class="gop-mcp-close td-side-drawer__action td-side-drawer__action--autohide gop-sim-autohide-btn' + (_simAutoHide ? ' is-on' : '') + '" id="btn-autohide-sim-drawer" data-td-side-drawer="autohide" aria-pressed="' + (_simAutoHide ? 'true' : 'false') + '" title="' + _escAttr(_t('panel.gearOptimizer.autoHideSim', 'Auto-hide drawer')) + '" aria-label="' + _escAttr(_t('panel.gearOptimizer.autoHideSim', 'Auto-hide drawer')) + '">' + _gopSvg('pin', '📌') + '</button>' +
          '<button type="button" class="gop-mcp-close td-side-drawer__action td-side-drawer__action--close" id="btn-close-sim-drawer" data-td-side-drawer="close" title="' + _escAttr(_t('panel.gearOptimizer.closeSim', 'Close Simulator')) + '" aria-label="' + _escAttr(_t('panel.gearOptimizer.close', 'Close')) + '">' + _gopSvg('x','✕') + '</button>' +
        '</div>' +
      '</div>' +
      peekHtml +
      '<div class="td-side-drawer__body gop-sim-body" id="gop-sim-body"' + (simCollapsed ? ' hidden' : '') + '>' +
      (simOn ? '' : '<div class="sim-off-note" role="status">' + _t('panel.gearOptimizer.simOffNotice', 'The Active Trip Simulator is off — these filters only apply while it is on.') + '</div>') +
      '<p class="gop-sim-hint">' + _esc(_t('panel.gearOptimizer.simHint', 'Adjust the scenario and your readiness, pack weight, and recommendations update live.')) + '</p>' +
      '<div class="sim-pills-row">' +
        '<div class="sim-pill-wrap">' +
          // The slider is the COLD bound the whole simulation is graded
          // against, so the pill says so (user request: "we should say what
          // the min temperature (coldest)"). `panel.gearOptimizer.temp` stays
          // in the dictionary for the compact summary's own use.
          '<button type="button" class="sim-param-pill" id="pill-temp"' + simDisabled + '><span class="pill-ico">' + ((window.UL_ICONS || {}).svgThermometer || '') + '</span><span class="pill-lbl">' + _t('panel.gearOptimizer.coldest', 'Coldest:') + '</span><span class="pill-val" id="pill-temp-val">' + _simTemp + '°C (' + tempDesc + ')</span><span class="pill-caret" aria-hidden="true"><svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"></path></svg></span></button>' +
          '<div class="sim-popover-picker" id="picker-temp">' +
            '<div class="sim-pop-head"><span>' + _t('panel.gearOptimizer.setForecastTemp', 'Set the coldest forecast temperature') + '</span><span class="sim-temp-display" id="picker-temp-display">' + _simTemp + '°C (' + tempDesc + ')</span></div>' +
            '<div class="sim-slider-wrap"><input type="range" class="sim-slider" id="sim-temp-slider" min="-10" max="30" value="' + _simTemp + '" step="1"' + simDisabled + '/></div>' +
            '<div class="pop-quick-presets">' +
              (function () {
                var tw = _getTripWeather();
                if (!tw) return '';
                // ONE ATTRIBUTE PER FACT that exists: a missing temperature is
                // not `data-trip-temp="null"` (Number(null) is 0, so the press
                // would apply 0 °C) and a missing condition is not a weather
                // the trip never stated.
                var twTempAttr = tw.temp != null ? ' data-trip-temp="' + tw.temp + '"' : '';
                var twWxAttr = tw.weather ? ' data-trip-weather="' + tw.weather + '"' : '';
                var twLabel = tw.label ? ' (' + _esc(tw.label) + ')' : '';
                return '<button type="button" class="preset-btn preset-btn--trip" id="btn-sync-trip-weather"' + twTempAttr + twWxAttr + '>📍 ' + _t('panel.gearOptimizer.useActiveTrip', 'Use Active Trip') + twLabel + '</button>';
              })() +
              '<button type="button" class="preset-btn" data-preset-temp="-5">🏔️ ' + _t('panel.gearOptimizer.deepFreeze', '-5°C Deep Freeze') + '</button>' +
              '<button type="button" class="preset-btn" data-preset-temp="0">🧊 ' + _t('panel.gearOptimizer.freezing0', '0°C Freezing') + '</button>' +
              '<button type="button" class="preset-btn" data-preset-temp="5">🥶 ' + _t('panel.gearOptimizer.chillySpring', '5°C Chilly Spring') + '</button>' +
              '<button type="button" class="preset-btn" data-preset-temp="10">🌤️ ' + _t('panel.gearOptimizer.mildAlpine', '10°C Mild Alpine') + '</button>' +
              '<button type="button" class="preset-btn" data-preset-temp="18">☀️ ' + _t('panel.gearOptimizer.warmSummer', '18°C Warm Summer') + '</button>' +
              '<button type="button" class="preset-btn" data-preset-temp="25">🔥 ' + _t('panel.gearOptimizer.heatwave', '25°C Heatwave') + '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="sim-pill-wrap">' +
          '<button type="button" class="sim-param-pill" id="pill-weather"' + simDisabled + '><span class="pill-ico" id="pill-weather-ico">' + (weatherIcons[_simWeather] || '☀️') + '</span><span class="pill-lbl">' + _t('panel.gearOptimizer.weather', 'Weather:') + '</span><span class="pill-val" id="pill-weather-val">' + (weatherLabels[_simWeather] || 'Clear') + '</span><span class="pill-caret" aria-hidden="true"><svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"></path></svg></span></button>' +
          '<div class="sim-popover-picker" id="picker-weather">' +
            '<div class="sim-pop-head"><span>' + _t('panel.gearOptimizer.forecastWeather', 'Forecast Weather') + '</span></div>' +
            '<div class="sim-picker-options">' +
              _simOptHtml('data-weather-opt="clear" data-weather-ico="☀️" data-weather-label="Clear Sky"', weatherIcons.clear, _t('panel.gearOptimizer.wxOptClear', 'Clear & Dry'), _t('panel.gearOptimizer.wxDescClear', 'Standard base + sun protection'), _simWeather === 'clear') +
              _simOptHtml('data-weather-opt="rain" data-weather-ico="🌧️" data-weather-label="Rain / Deluge"', weatherIcons.rain, _t('panel.gearOptimizer.wxOptRain', 'Active Rain / Wet'), _t('panel.gearOptimizer.wxDescRain', 'Requires a waterproof shell & pack liner'), _simWeather === 'rain') +
              _simOptHtml('data-weather-opt="downpour" data-weather-ico="🌧️" data-weather-label="Heavy Rain"', weatherIcons.downpour, _t('panel.gearOptimizer.wxOptDownpour', 'Heavy Rain / Downpour'), _t('panel.gearOptimizer.wxDescDownpour', 'Driving rain (65%) — the severe shell is advised'), _simWeather === 'downpour') +
              _simOptHtml('data-weather-opt="wind" data-weather-ico="💨" data-weather-label="High Wind"', weatherIcons.wind, _t('panel.gearOptimizer.wxOptWind', 'High Wind (>35 km/h)'), _t('panel.gearOptimizer.wxDescWind', 'Requires a breathable windshell & buff'), _simWeather === 'wind') +
              _simOptHtml('data-weather-opt="gale" data-weather-ico="💨" data-weather-label="Gale"', weatherIcons.gale, _t('panel.gearOptimizer.wxOptGale', 'Gale / Strong Wind'), _t('panel.gearOptimizer.wxDescGale', 'Sustained gale (45 km/h) — the severe shell is advised'), _simWeather === 'gale') +
              _simOptHtml('data-weather-opt="snow" data-weather-ico="❄️" data-weather-label="Freezing Snow"', weatherIcons.snow, _t('panel.gearOptimizer.wxOptSnow', 'Snow & Frost'), _t('panel.gearOptimizer.wxDescSnow', 'Requires a high-loft puffy & gloves'), _simWeather === 'snow') +
              _simOptHtml('data-weather-opt="storm" data-weather-ico="⛈️" data-weather-label="Storm"', weatherIcons.storm, _t('panel.gearOptimizer.wxOptStorm', 'Storm (rain + gale)'), _t('panel.gearOptimizer.wxDescStorm', 'Driving rain and gale at once — full protection'), _simWeather === 'storm') +
            '</div>' +
          '</div>' +
        '</div>' +
        // The SUN pill is HIDDEN (user request), and with no control to
        // state a reading the panel states none: `_simUvi` stays null, so the
        // engine's sun gate never fires from the simulator. A REAL forecast
        // still carries UV into the pack, which is where eye protection
        // belongs; `td_gop_uvi` is no longer read or written, so a value left
        // in an existing browser cannot add a layer with no control to clear
        // it.
        '<div class="sim-pill-wrap">' +
          '<button type="button" class="sim-param-pill" id="pill-style"' + simDisabled + '><span class="pill-ico" id="pill-style-ico">' + pillStyleIco + '</span><span class="pill-lbl">' + _t('panel.gearOptimizer.tripStyle', 'Trip Style:') + '</span><span class="pill-val" id="pill-style-val">' + _esc(pillStyleVal) + '</span><span class="pill-caret" aria-hidden="true"><svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"></path></svg></span></button>' +
          '<div class="sim-popover-picker" id="picker-style">' +
            '<div class="sim-pop-head"><span>' + _t('panel.gearOptimizer.selectTripStyle', 'Select Trip Style') + '</span></div>' +
            '<div class="sim-picker-options">' +
              // Ordered by TIME ON TRAIL (user request): the shortest trip
              // leads and the longest trails, so the list reads like the trips
              // it describes. Presentation only — `_simTripStyle` keeps its
              // own default and persisted value. The three styles are the
              // picker's ONLY rows: the backpack reference is derived
              // (`_simRecommendedPack`), so there is nothing to select here.
              // The day style trims the KITCHEN as well as sleep and shelter
              // (GearKit STRATEGY_SHAPE_POLICY.day), and it keeps the water kit
              // — so the copy names all three. "No cook" reads as "no water" to
              // anyone who has not read the engine spec, and the filter and
              // bottle are exactly the roles a fastpacker keeps.
              _simOptHtml('data-style-opt="day" data-style-ico="' + styleMeta.day.ico + '" data-style-label="' + _esc(styleMeta.day.label) + '"', styleMeta.day.ico, styleMeta.day.label, styleMeta.day.desc, _simTripStyle === 'day') +
              _simOptHtml('data-style-opt="overnight" data-style-ico="⛺" data-style-label="Overnight"', '⛺', _t('panel.gearOptimizer.styleOvernight', 'Overnight'), _t('panel.gearOptimizer.styleDescOvernight', 'Standard pack — sleep & shelter included'), _simTripStyle === 'overnight') +
              _simOptHtml('data-style-opt="multi" data-style-ico="🏔️" data-style-label="Multi-Day Trek"', '🏔️', _t('panel.gearOptimizer.styleMulti', 'Multi-Day Trek'), _t('panel.gearOptimizer.styleDescMulti', 'Extra food & fuel for longer routes'), _simTripStyle === 'multi') +
            '</div>' +
          '</div>' +
        '</div>' +
        // ── The COMPANION axis, its own pill ───────────────────────────
        // Whether a companion is coming is not a filter of the matrix: the
        // Companion column stays, because the gear is still in the closet and
        // still needs a temperature band. What it decides is what the trip
        // PLANS — see `_catInShape(catKey, true)`, which the pack rows, the
        // weight totals and the gap scan share, so those three cannot disagree
        // about whether the dog is coming.
        '<div class="sim-pill-wrap">' +
          '<button type="button" class="sim-param-pill" id="pill-companion"' + simDisabled + '><span class="pill-ico" id="pill-companion-ico">' + (_companionComing ? '<svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="8.5" cy="8.5" r="2"></circle><circle cx="15.5" cy="8.5" r="2"></circle><path d="M12 20c-3 0-5.5-2-5.5-4.5 0-1.8 1.4-3 2.8-3.6 1-.5 1.9-1 2.7-1s1.7.5 2.7 1c1.4.6 2.8 1.8 2.8 3.6 0 2.5-2.5 4.5-5.5 4.5z"></path></svg>' : '<svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="7" r="3"></circle><path d="M4.5 19a7.5 7.5 0 0 1 15 0"></path></svg>') + '</span><span class="pill-lbl">' + _t('panel.gearOptimizer.companion', 'Companion:') + '</span><span class="pill-val" id="pill-companion-val">' + _esc(_companionComing ? _t('panel.gearOptimizer.companionComing', 'Coming') : _t('panel.gearOptimizer.companionSolo', 'Not coming')) + '</span><span class="pill-caret" aria-hidden="true"><svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"></path></svg></span></button>' +
          '<div class="sim-popover-picker" id="picker-companion">' +
            '<div class="sim-pop-head"><span>' + _t('panel.gearOptimizer.selectCompanion', 'Is a companion coming?') + '</span></div>' +
            '<div class="sim-picker-options">' +
              _simOptHtml('data-companion-opt="coming" data-companion-ico="🐕" data-companion-label="' + _escAttr(_t('panel.gearOptimizer.companionOptComing', 'Companion coming')) + '"', '🐕', _t('panel.gearOptimizer.companionOptComing', 'Companion coming'), _t('panel.gearOptimizer.companionDescComing', 'Counts the Companion gear this trip needs'), _companionComing) +
              _simOptHtml('data-companion-opt="solo" data-companion-ico="👤" data-companion-label="' + _escAttr(_t('panel.gearOptimizer.companionOptSolo', 'No companion')) + '"', '👤', _t('panel.gearOptimizer.companionOptSolo', 'No companion'), _t('panel.gearOptimizer.companionDescSolo', 'Leaves Companion gear out of the pack, the weight and the gaps'), !_companionComing) +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="sim-pill-wrap"' + (_activitiesPluginEnabled() ? '' : ' hidden') + '>' +
          '<button type="button" class="sim-param-pill" id="pill-act"' + simDisabled + '><span class="pill-ico" id="pill-act-ico">' + actIcon + '</span><span class="pill-lbl">' + _t('panel.gearOptimizer.activity', 'Activity:') + '</span><span class="pill-val" id="pill-act-val">' + _esc(actLabel) + '</span><span class="pill-caret" aria-hidden="true"><svg class="ul-ico-svg gop-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"></path></svg></span></button>' +
          '<div class="sim-popover-picker" id="picker-act">' +
            '<div class="sim-pop-head"><span>' + _t('panel.gearOptimizer.selectActivity', 'Select Activity') + '</span></div>' +
            '<div class="sim-picker-options">' +
              // NO "All Activities": the live simulator always simulates ONE
              // activity (user request 2026-11-23 — "it is mandatory to select an
              // activity"). 'all' is the coverage filter, not a trip, and the rest
              // of this drawer already plans with `hiking` for it.
              (_activitiesPluginEnabled()
                ? _activityOptionsHtml()
                : '') +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="sim-cockpit-grid">' +
        '<div class="sim-hud-card sim-hud-env">' +
          '<div class="sim-hud-head">' +
            '<span class="sim-hud-title"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('shield','🛡️') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.scoreReadiness', 'Gear readiness'))) + '</span>' +
            // Score is ONE unit in the head: ring + label side-by-side, so
            // the gauge can never collide with a body meta row.
            '<button type="button" class="sim-hud-score" id="btn-score-details" aria-haspopup="dialog" aria-expanded="false" aria-controls="gop-score-details-modal" aria-label="' + _t('panel.gearOptimizer.scoreDetailsAria', 'View why the gear readiness score is {score}').replace('{score}', scoreVal + '%') + '" title="' + _t('panel.gearOptimizer.scoreDetailsHint', 'See the score breakdown and how to reach 100%') + '">' +
              '<span class="metric-gauge">' +
                '<svg viewBox="0 0 36 36" aria-hidden="true"><circle class="bg-circle" cx="18" cy="18" r="15"/><circle class="val-circle" id="radial-gauge-circle" cx="18" cy="18" r="15" style="stroke:' + scoreColor + '; stroke-dashoffset:' + strokeDashoffset + ';"/></svg>' +
                '<span class="metric-gauge-text" id="radial-gauge-val" style="color:' + scoreColor + ';">' + scoreVal + '%</span>' +
              '</span>' +
              '<span class="sim-env-meta-item">' +
                '<span class="sem-ico"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l7 3v6c0 4-3 7.5-7 9-4-1.5-7-5-7-9V6z"></path><path d="M9 12l2 2 4-4"></path></svg></span>' +
                '<span class="sem-val" id="metric-score-text" style="color:' + scoreColor + ';">' + scoreText + '</span>' +
              '</span>' +
            '</button>' +
          '</div>' +
          '<div class="sim-readiness-summary">' +
            // A control ONLY when the scenario actually adds something: an
            // affordance that opens an empty dialog is worse than no
            // affordance. It is the text — not the whole summary — because the
            // summary also holds the inline ⓘ, and a <button> may not contain
            // another <button>.
            (extraTriggers.length
              ? '<button type="button" id="btn-readiness-extra" class="sim-readiness-summary-text sim-readiness-summary-btn"'
                + ' aria-haspopup="dialog" aria-expanded="false" aria-controls="gop-scenario-extra-modal"'
                + ' aria-label="' + _escAttr(_t('panel.gearOptimizer.extraSummaryAria', '{message}. See what this scenario adds beyond the temperature').replace('{message}', readinessMessage)) + '"'
                + ' title="' + _escAttr(_t('panel.gearOptimizer.extraSummaryHint', 'See what the weather and trip style add')) + '">' + _esc(readinessMessage) + '</button>'
              : '<span class="sim-readiness-summary-text">' + _esc(readinessMessage) + '</span>') +
            '<span class="sim-readiness-summary-hint">' + _t('panel.gearOptimizer.simReadinessHint', 'Change the scenario above to explore other conditions.') + '</span>' +
            extraWhyHtml +
          '</div>' +
        '</div>' +
        '<div class="sim-hud-card sim-hud-pack">' +
          '<div class="sim-hud-head">' +
            '<span class="sim-hud-title"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('scale','⚖️') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.packWeight', 'Pack Weight & Breakdown'))) + '</span>' +
          '</div>' +
          '<div class="sim-pack-body">' +
            '<div class="sim-weight-bar-wrap">' +
              '<div class="sim-weight-bar">' +
                '<div class="swb-seg swb-base" style="width:' + basePct + '%;" title="' + _t('panel.gearOptimizer.basePackInBag', 'Base Pack in bag:') + ' ' + (simPackedWt / 1000).toFixed(2) + 'kg"></div>' +
                '<div class="swb-seg swb-worn" style="width:' + wornPct + '%;" title="' + _t('panel.gearOptimizer.wornActive', 'Worn Active:') + ' ' + (simWornWt / 1000).toFixed(2) + 'kg"></div>' +
              '</div>' +
            '</div>' +
            '<div class="sim-weight-legend">' +
              '<div class="swb-leg-item"><span class="swb-dot swb-base"></span><span>' + _t('panel.gearOptimizer.pack', 'Pack:') + ' <strong>' + (simPackedWt / 1000).toFixed(2) + 'kg</strong></span></div>' +
              '<div class="swb-leg-item"><span class="swb-dot swb-worn"></span><span>' + _t('panel.gearOptimizer.worn', 'Worn:') + ' <strong>' + (simWornWt / 1000).toFixed(2) + 'kg</strong></span></div>' +
            '</div>' +
            '<div class="sim-total-load-line">' +
              '<span class="stll-lbl">' + _t('panel.gearOptimizer.totalGearWeight', 'Total Gear Weight:') + '</span>' +
              '<span class="stll-val" id="sim-pack-weight">' + (simTotalTripWt / 1000).toFixed(2) + ' kg</span>' +
            '</div>' +
            // Say what the number is NOT, once, where the number is. A reader
            // comparing this against a pack they weighed at home would find
            // several kilos missing and no explanation here.
            //
            // It also carries the LENGTH, and that is load-bearing rather than
            // decoration: with intake out of the total, the trip-style filter's
            // only remaining difference IS the number of days planned, and a
            // Multi-Day Trek that printed the same total as a night out would
            // be an inert control all over again. The day count keeps the
            // filter honest without putting the mass back.
            '<div class="sim-weight-note">'
              + _t('panel.gearOptimizer.gearWeightNote',
                'Gear only — food and water for {days} are not counted here.')
                .replace('{days}', _simDaysPhrase(simTotals.cons.days))
            + '</div>' +
            packCapWarn +
          '</div>' +
        '</div>' +
        '<div class="sim-hud-card sim-hud-actions">' +
          '<div class="sim-hud-head">' +
            '<span class="sim-hud-title"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('search','🔍') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.deepDives', 'Explore'))) + '</span>' +
          '</div>' +
          '<div class="sim-actions-body">' +
            '<button type="button" class="sim-cockpit-action-btn btn-anatomy-preview" id="btn-open-sim-anatomy">' +
              '<div class="scab-ico" aria-hidden="true">' + _gopSvg('lab','🥼') + '</div>' +
              '<div class="scab-body">' +
                '<span class="scab-title">' + _t('panel.gearOptimizer.layeringAnatomy', 'Layering Anatomy') + '</span>' +
                '<span class="scab-sub">' + _t('panel.gearOptimizer.mannequinInspection', 'Visual inspection') + '</span>' +
              '</div>' +
              '<span class="scab-arrow">→</span>' +
            '</button>' +
            // The Pack Load Map — a THIRD way into the same pack, and the only one
            // that answers "where does each item GO". The Pack Summary below answers
            // what is in it and how much it weighs; this answers the placement.
            // The icon is `UL_ICONS.svgLayers` inline SVG, not a glyph: a control's
            // own icon is chrome, and chrome icons never ride a platform font
            // (AGENTS.md §5) — the two glyph siblings still carry their
            // 🎒/🥼 glyphs, which is a migration this card does not own.
            //
            // svgLayers (stacked plates), not svgBox (a sealed parcel): this button opens
            // WHERE each item goes — main body, lid, hip belt, bottom/centre/top — so the
            // mark has to say "arrangement". svgBox reads as shipping, which is the wrong
            // domain entirely.
            '<button type="button" class="sim-cockpit-action-btn btn-load-map" id="btn-open-sim-loadmap">' +
              '<div class="scab-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgLayers || '') + '</div>' +
              '<div class="scab-body">' +
                '<span class="scab-title">' + _t('panel.gearOptimizer.loadMap', 'Pack Load Map') + '</span>' +
                '<span class="scab-sub">' + _t('panel.gearOptimizer.loadMapSub', 'Where each item goes') + '</span>' +
              '</div>' +
              '<span class="scab-arrow" aria-hidden="true">→</span>' +
            '</button>' +
            '<button type="button" class="sim-cockpit-action-btn btn-pack-summary" id="btn-open-sim-pack">' +
              '<div class="scab-ico" aria-hidden="true">' + _gopSvg('backpack','🎒') + '</div>' +
              '<div class="scab-body">' +
                '<span class="scab-title">' + _t('panel.gearOptimizer.packSummary', 'Pack Summary &amp; Checklist') + '</span>' +
                '<span class="scab-sub">' + totalItemsCount + ' ' + _t('panel.gearOptimizer.items', 'Items') + ' · PDF / ' + _t('panel.gearOptimizer.copy', 'Copy') + '</span>' +
              '</div>' +
              '<span class="scab-arrow">→</span>' +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '</div>' +
    '</div>' + _scoreDetailsModalHtml(scoreModel, scoreText, scoreColor, {
      darkLine: darkLine,
      hidden: hideItems,
      styleLabel: hideStyle ? hideStyle.label : '',
      styleDesc: hideStyle ? hideStyle.desc : ''
    }) + _coverageDetailsModalHtml() + _scenarioExtraModalHtml(extraTriggers);
  }

  // Ultralight-only comparison beside the live simulator matrix notice. It
  // deliberately uses the same selected-temperature/activity projection as
  // the drawer, but makes the strategy override explicit rather than changing
  // the global mode while rendering. The comparison remains available when
  // the simulator drawer is closed; its persisted temperature/activity still
  // describe the strategy being compared.
  function _ultralightSavingsHtml() {
    if (_mode !== 'ultralight') return '';
    // ONLY with the live simulator showing (user request). The line weighs two
    // strategies under the drawer's scenario; with the simulator off there is no
    // live trip to compare and the claim would be about a scenario that is not
    // on screen.
    if (!_simActive()) return '';
    var ultra = _simWeightTotals('ultralight');
    var recommended = _simWeightTotals('recommended');
    if (!ultra.knownWeights || !recommended.knownWeights) {
      // Nothing to open, so this stays a plain live STATUS rather than a
      // button: a control that opens nothing is worse than no control.
      return '<div class="gop-ultralight-savings gop-ultralight-savings--unknown" role="status">' +
        '<span class="gop-ultralight-savings-ico" aria-hidden="true">🪶</span>' +
        '<span>' + _t('panel.gearOptimizer.ultralightSavingsUnknown', 'Weight comparison unavailable — add weights to the selected gear to compare Ultralight with Recommended.') + '</span>' +
        '</div>';
    }
    var delta = recommended.totalWt - ultra.totalWt;
    var cls = delta > 0 ? 'positive' : delta < 0 ? 'negative' : 'neutral';
    var text;
    if (delta > 0) {
      text = _t('panel.gearOptimizer.ultralightSavingsPositive', 'Weight saved vs Recommended: {saving} · Total skin-out: {ultra} vs {recommended}.')
        .replace('{saving}', _formatSimWeight(delta))
        .replace('{ultra}', _formatSimWeight(ultra.totalWt))
        .replace('{recommended}', _formatSimWeight(recommended.totalWt));
    } else if (delta < 0) {
      text = _t('panel.gearOptimizer.ultralightSavingsHeavier', 'Ultralight is {difference} heavier than Recommended · Total skin-out: {ultra} vs {recommended}.')
        .replace('{difference}', _formatSimWeight(Math.abs(delta)))
        .replace('{ultra}', _formatSimWeight(ultra.totalWt))
        .replace('{recommended}', _formatSimWeight(recommended.totalWt));
    } else {
      text = _t('panel.gearOptimizer.ultralightSavingsEqual', 'Same total skin-out weight as Recommended: {ultra}.')
        .replace('{ultra}', _formatSimWeight(ultra.totalWt));
    }
    // The headline becomes a real control: it states a number, and the number
    // is a CLAIM about a trade. `role="status"` is deliberately dropped here —
    // a live region that is also a control claims two roles at once, and the
    // same information is the dialog this button opens. (The un-openable
    // "weights unknown" variant above keeps its live region.)
    return '<button type="button" class="gop-ultralight-savings gop-ultralight-savings--' + cls + '" id="btn-compare-strategies"' +
      ' aria-haspopup="dialog" aria-expanded="false" aria-controls="gop-compare-modal"' +
      ' aria-label="' + _escAttr(_t('panel.gearOptimizer.compareBannerAria', 'Weight comparison: {text} See which items Ultralight swaps, and what the risks are.')
        .replace('{text}', text)) + '"' +
      ' title="' + _escAttr(_t('panel.gearOptimizer.compareBannerHint', 'See the item-by-item comparison, why it is lighter, and what it costs you')) + '">' +
      '<span class="gop-ultralight-savings-ico" aria-hidden="true">🪶</span>' +
      '<span class="gop-ultralight-savings-text"><strong>' + _t('panel.gearOptimizer.ultralightSavingsTitle', 'Weight comparison') + '</strong> · ' + text + '</span>' +
      '<span class="gop-ultralight-savings-cue" aria-hidden="true">→</span>' +
      '</button>' +
      _strategyCompareModalHtml(_strategyCompareModel(), ultra, recommended);
  }

  // The comparison dialog. It reuses the score-details SHELL classes on
  // purpose: the panel has ONE modal (header / body / footer / close /
  // focus-trap) and duplicating ~90 lines of shell CSS for a second subject
  // would be a second owner for the same primitives. `gop-compare-modal` adds
  // only what is specific to a comparison (the swap table); it does not
  // re-style the shell.
  //
  // The three answers the banner could not give, in the order a reader wants
  // them: WHAT changed (the table), WHY it is lighter (the rule), and WHAT IT
  // COSTS YOU (the risk block — stated before the table, because a risk the
  // reader has to scroll to find is a risk they will not find).
  function _strategyCompareModalHtml(model, ultra, recommended) {
    var delta = recommended.totalWt - ultra.totalWt;
    var verdictColor = delta > 0 ? '#6ee7b7' : delta < 0 ? '#fbbf24' : '#cbd5e1';
    var verdictText = delta > 0
      ? _t('panel.gearOptimizer.compareVerdictSaved', '{saving} lighter').replace('{saving}', _formatSimWeight(delta))
      : delta < 0
        ? _t('panel.gearOptimizer.compareVerdictHeavier', '{saving} heavier').replace('{saving}', _formatSimWeight(Math.abs(delta)))
        : _t('panel.gearOptimizer.compareVerdictSame', 'Same weight');

    // NO "YOUR CHECKLIST" TOTAL (user report 2026-11-29: "the gear closet
    // totals kgs are irrelevant those 31.73kg"). The line quoted the pack
    // owner's `packWeightKg`, which sums the whole checklist — every closet row
    // ticked or not — so it read as a 31.73 kg pack beside a 1.96 kg comparison
    // of the same trip, and the dialog appeared to argue with itself. The two
    // columns below are the comparison; a third total that is not either of them
    // had nothing to say. Removed rather than re-based: the number a reader
    // wants here is already the Δ column and the verdict chip.

    function sideCell(items, emptyLabel) {
      if (!items.length) return '<span class="gop-compare-empty">' + _esc(emptyLabel) + '</span>';
      var out = '';
      for (var i = 0; i < items.length; i++) {
        var p = items[i];
        out += '<span class="gop-compare-item' + (p.notOwned ? ' gop-compare-item--buy' : '') + '">' +
          _esc(p.item.name) +
          (p.notOwned ? ' <span class="gop-compare-tag">' + _t('panel.gearOptimizer.compareTagBuy', 'Not in closet') + '</span>' : '') +
          ' <span class="gop-compare-wt">' + _formatSimWeight(p.wt) + '</span></span>';
      }
      return out;
    }

    var rows = '';
    for (var r = 0; r < model.rows.length; r++) {
      var row = model.rows[r];
      var d = row.delta;
      var dTxt = d === 0 ? '—' : (d < 0 ? '−' : '+') + _formatSimWeight(Math.abs(d));
      var dCls = d === 0 ? '' : d < 0 ? 'gop-compare-delta--down' : 'gop-compare-delta--up';
      var riskCell = '';
      if (row.risk === 'buy') {
        riskCell = '<span class="gop-compare-risk gop-compare-risk--buy">' + _t('panel.gearOptimizer.compareRiskBuy', 'Not in your closet — Ultralight is advising this pick, so you would have to buy it.') + '</span>';
      } else if (row.risk === 'stretch') {
        // The activity is a UI word here too: `model.act` is the key ('walk'),
        // so a Spanish dialog printed "No previsto para 1–4°C walk".
        riskCell = '<span class="gop-compare-risk gop-compare-risk--stretch">' + _t('panel.gearOptimizer.compareRiskStretch', 'Not rated for {band} {act} — may be too light here.').replace('{band}', _esc(model.bandLabel)).replace('{act}', _esc(_actDisplay(model.act))) + '</span>';
      }
      rows += '<tr class="gop-compare-row' + (row.risk ? ' gop-compare-row--risk' : '') + '">' +
        '<th scope="row"><span class="gop-compare-layer">' + _esc(row.label) + '</span>' +
        '<span class="gop-compare-cat">' + _esc(row.catKey) + '</span></th>' +
        // Recommended FIRST, then Ultralight (user request): the baseline the
        // reader already trusts leads, so the delta reads right-minus-left —
        // "what going Ultralight costs you" — which is the trade this modal
        // exists to state. The Δ VALUE and its sign are unchanged (still
        // Ultralight − Recommended), so a lighter Ultralight pick still reads
        // as a negative saving rather than flipping meaning with the columns.
        '<td>' + sideCell(row.recItems, _t('panel.gearOptimizer.compareNone', 'nothing')) + '</td>' +
        '<td>' + sideCell(row.ultraItems, _t('panel.gearOptimizer.compareNone', 'nothing')) + '</td>' +
        '<td class="gop-compare-delta ' + dCls + '">' + dTxt + '</td>' +
        '<td>' + (riskCell || '<span class="gop-compare-none">—</span>') + '</td>' +
        '</tr>';
    }

    var riskBlock = '';
    if (model.risks) {
      riskBlock = '<section class="gop-compare-risks">' +
        '<h3>' + _t('panel.gearOptimizer.compareRisksTitle', 'Not rated for these conditions ({n})').replace('{n}', model.risks) + '</h3>' +
        '<p>' + (model.risks === 1
          ? _t('panel.gearOptimizer.compareRisksOne', 'One Ultralight pick is the lightest thing for its layer, not rated for these conditions — that is the trade this mode makes.')
          : _t('panel.gearOptimizer.compareRisksMany', '{n} Ultralight picks are the lightest thing per layer, not rated for these conditions — that is the trade this mode makes.')
            .replace('{n}', model.risks)) + '</p>' +
        '</section>';
    }

    var tableBlock = model.rows.length
      ? '<section class="gop-compare-list">' +
          '<h3>' + _t('panel.gearOptimizer.compareTableTitle', 'Swaps ({n})').replace('{n}', model.swaps) + '</h3>' +
          '<table class="gop-compare-table">' +
            '<thead><tr>' +
              '<th scope="col">' + _t('panel.gearOptimizer.compareColLayer', 'Layer') + '</th>' +
              '<th scope="col">' + _t('panel.gearOptimizer.compareColRec', 'Recommended') + '</th>' +
              '<th scope="col">' + _t('panel.gearOptimizer.compareColUltra', 'Ultralight') + '</th>' +
              '<th scope="col">' + 'Δ</th>' +
              '<th scope="col">' + _t('panel.gearOptimizer.compareColRisk', 'Risk') + '</th>' +
            '</tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
          '</table>' +
        '</section>'
      : '<section class="gop-compare-list"><h3>' + _t('panel.gearOptimizer.compareNoSwaps', 'No layer changed') + '</h3>' +
        '<p>' + _t('panel.gearOptimizer.compareNoSwapsBody', 'For this temperature and activity, both strategies pick the same gear — the totals differ only in how the load is worn, not in what is carried.') + '</p></section>';

    return '<div class="gop-score-modal-overlay" id="gop-compare-modal" hidden>' +
      '<div class="gop-score-modal gop-compare-modal" role="dialog" aria-modal="true" aria-labelledby="gop-compare-title">' +
        '<div class="gop-score-modal-header">' +
          '<div><span class="gop-score-modal-eyebrow">' + _t('panel.gearOptimizer.compareEyebrow', 'Strategy comparison') + '</span>' +
            '<h2 class="gop-score-modal-title" id="gop-compare-title">' + _t('panel.gearOptimizer.compareTitle', 'Recommended vs Ultralight') + '</h2></div>' +
          '<span class="gop-score-modal-verdict" style="color:' + verdictColor + ';">' + _esc(verdictText) + '</span>' +
          '<button type="button" class="gop-mcp-close" id="btn-close-compare" aria-label="' + _t('panel.gearOptimizer.close', 'Close') + '">✕</button>' +
        '</div>' +
        '<div class="gop-score-modal-body">' +
          '<div class="gop-score-summary">' + _esc(_t('panel.gearOptimizer.compareSummary', 'Skin-out: {rec} (Recommended) vs {ultra} (Ultralight) at {band}, {act}.')
            .replace('{ultra}', _formatSimWeight(ultra.totalWt))
            .replace('{rec}', _formatSimWeight(recommended.totalWt))
            .replace('{band}', model.bandLabel)
            // The activity is a UI word, not an id: `hiking` inside a Spanish
            // sentence read as an English token in the middle of the summary.
            .replace('{act}', _actDisplay(model.act))) + '</div>' +
          riskBlock +
          tableBlock +
          (function () {
            var dismissed = false;
            try { dismissed = localStorage.getItem('td_gop_compare_how_dismissed') === '1'; } catch (_) {}
            if (dismissed) return '';
            return '<section class="gop-score-explain">' +
              '<button type="button" class="gop-score-explain-dismiss" id="btn-dismiss-compare-how" aria-label="' + _esc(_t('common.dismiss', 'Dismiss')) + '">✕</button>' +
              '<h3>' + _t('panel.gearOptimizer.compareHowTitle', 'Why Ultralight is lighter') + '</h3>' +
              '<p>' + _t('panel.gearOptimizer.compareHowBody', 'Ultralight takes the lightest single item per layer and will borrow across activities; Recommended takes the item actually rated for this temperature and activity. The saving is therefore real, but it is bought with fit — the Risk column is what you give up for it.') + '</p>' +
            '</section>';
          })() +
        '</div>' +
        '<div class="gop-score-modal-footer">' +
          '<span>' + _t('panel.gearOptimizer.compareFooter', 'The comparison follows the simulator temperature, weather, activity and trip style above.') + '</span>' +
          '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" id="btn-done-compare">' + _t('panel.gearOptimizer.done', 'Done') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function _formatSimWeight(grams) {
    return (Number(grams || 0) / 1000).toFixed(2) + ' kg';
  }

  // ── The comparison dialog, SHAREABLE ──────────────────────────────────────
  // The pack's delta chip states a number that is a claim about a trade; the
  // dialog that shows the trade used to be reachable only by leaving the pack,
  // opening this panel and finding its savings banner (user request: "can this
  // … show the directly? perhaps make the modal shareable so we don't need to
  // open the gear optimizer").
  //
  // This is the SAME model, markup and wiring the panel's own copy uses — one
  // builder, one string — so the rows a reader opens from the pack cannot
  // disagree with the rows this panel shows. It is teleported to <body>, which
  // is what makes it callable by a surface that never mounts the panel.
  //
  // The ids are suffixed because a mounted panel may still be behind it with its
  // own copy of this dialog, and two elements sharing `id="gop-compare-title"`
  // would break the shared dialog's accessible name.
  var _sharedCompareOverlay = null;
  var _sharedComparePrevFocus = null;

  // `opts` speaks for the CALLER's scenario (a pack showing a 12 °C trip), and
  // is borrowed for the build and given back in `finally`: opening a dialog must
  // never re-point the panel's own simulator.
  function planComparisonHtml(opts) {
    var o = opts || {};
    var prevTemp = _simTemp;
    var prevAct = _activeAct;
    var prevEnabled = _simEnabled;
    var prevMode = _mode;
    try {
      if (o.simTemp != null && isFinite(Number(o.simTemp))) _simTemp = Number(o.simTemp);
      if (o.act) _activeAct = String(o.act);
      if (o.simEnabled != null) _simEnabled = !!o.simEnabled;
      if (o.mode === 'manual' || o.mode === 'recommended' || o.mode === 'ultralight') _mode = o.mode;
      var ultra = _simWeightTotals('ultralight');
      var recommended = _simWeightTotals('recommended');
      // Two unknown numbers are not a comparison: no markup, so the caller keeps
      // its own door instead of showing 0.00 kg as if it were a finding.
      if (!ultra.knownWeights || !recommended.knownWeights) return '';
      return _strategyCompareModalHtml(_strategyCompareModel(), ultra, recommended)
        .replace(/id="gop-compare-modal"/g, 'id="gop-compare-modal-shared"')
        .replace(/id="gop-compare-title"/g, 'id="gop-compare-title-shared"')
        .replace(/aria-labelledby="gop-compare-title"/g, 'aria-labelledby="gop-compare-title-shared"')
        .replace(/id="btn-close-compare"/g, 'id="btn-close-compare-shared"')
        .replace(/id="btn-done-compare"/g, 'id="btn-done-compare-shared"')
        .replace(/id="btn-dismiss-compare-how"/g, 'id="btn-dismiss-compare-how-shared"');
    } catch (_) {
      return '';
    } finally {
      _simTemp = prevTemp;
      _activeAct = prevAct;
      _simEnabled = prevEnabled;
      _mode = prevMode;
    }
  }

  function _sharedCompareClose(restoreFocus) {
    var ov = _sharedCompareOverlay;
    var prev = _sharedComparePrevFocus;
    _sharedCompareOverlay = null;
    _sharedComparePrevFocus = null;
    if (ov) {
      try { ov.removeEventListener('keydown', _sharedCompareKeydown); } catch (_) {}
      try {
        if (ov.parentNode && ov.parentNode.removeChild) ov.parentNode.removeChild(ov);
        else if (typeof ov.remove === 'function') ov.remove();
      } catch (_) {}
    }
    _trapDeactivate('compareShared');
    // The trap restores its own trigger when it is the one that took focus;
    // this is the fallback for a DOM without the FocusTrap bridge, so the reader
    // lands back on the chip they came from rather than at the top of the page.
    if (restoreFocus !== false && prev && typeof prev.focus === 'function') {
      try { prev.focus(); } catch (_) {}
    }
    return false;
  }

  function _sharedCompareKeydown(e) {
    if (!e || (e.key !== 'Escape' && e.key !== 'Esc')) return;
    // Escape closes the COMPARISON only: the pack dialog underneath is still
    // open, and its own document-level Escape handler must not take this one
    // keypress as a request to close both.
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
    _sharedCompareClose();
  }

  function openPlanComparison(opts) {
    if (typeof document === 'undefined' || !document.createElement) return false;
    var html = planComparisonHtml(opts);
    if (!html) return false;
    _sharedCompareClose(false);
    var host = document.createElement('div');
    host.innerHTML = html;
    var overlay = host.querySelector ? host.querySelector('#gop-compare-modal-shared') : null;
    if (!overlay || !document.body || typeof document.body.appendChild !== 'function') return false;
    // Above the pack dialog (z-index 9990): the comparison is opened FROM the
    // pack, so it has to stack above it rather than behind it.
    var z = (opts && opts.zIndex != null) ? Number(opts.zIndex) : 9998;
    try { if (isFinite(z) && overlay.style) overlay.style.zIndex = String(z); } catch (_) {}
    var active = (document.activeElement && typeof document.activeElement.focus === 'function')
      ? document.activeElement : null;
    document.body.appendChild(overlay);
    overlay.removeAttribute('hidden');
    _sharedCompareOverlay = overlay;
    _sharedComparePrevFocus = active;
    var dialog = overlay.querySelector ? overlay.querySelector('.gop-score-modal') : null;
    _trapActivate('compareShared', dialog || overlay);
    try {
      var closeBtn = overlay.querySelector('#btn-close-compare-shared');
      var doneBtn = overlay.querySelector('#btn-done-compare-shared');
      var dismissHowBtn = overlay.querySelector('#btn-dismiss-compare-how-shared');
      if (closeBtn && closeBtn.addEventListener) closeBtn.addEventListener('click', function () { _sharedCompareClose(); });
      if (doneBtn && doneBtn.addEventListener) doneBtn.addEventListener('click', function () { _sharedCompareClose(); });
      if (dismissHowBtn && dismissHowBtn.addEventListener) dismissHowBtn.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        try { localStorage.setItem('td_gop_compare_how_dismissed', '1'); } catch (_) {}
        var sec = dismissHowBtn.closest ? dismissHowBtn.closest('.gop-score-explain') : null;
        if (sec && sec.parentNode) sec.parentNode.removeChild(sec);
      });
      overlay.addEventListener('click', function (e) {
        if (e && e.target === overlay) _sharedCompareClose();
      });
      overlay.addEventListener('keydown', _sharedCompareKeydown);
      var first = doneBtn || closeBtn;
      if (first && typeof first.focus === 'function') first.focus();
    } catch (_) {
      // A stub DOM without listeners still gets the markup; the dialog just has
      // no handlers, the same contract the panel's own modal has when unwired.
    }
    return true;
  }

  // ═══ The strategy comparison — WHY Ultralight is lighter ═══
  //
  // The savings banner states a number ("1.23 kg saved") and nothing else, so
  // the user has to either trust it or guess (user request: "the user could
  // click on this and see a comparison between the selected items … and we
  // explain why and if there is any risks"). A lighter pack is a TRADE, and
  // the interesting half of a trade is what you gave up.
  //
  // ONE resolver, two consumers: the banner's headline and the modal's table
  // both read `_strategyCompareModel`, so the number the user clicks on and
  // the rows they read can never disagree.
  //
  // It deliberately reuses `_tablePackItems` — the SAME per-category picker
  // `_simWeightTotals` sums for the banner — with a FRESH cross-category dedupe
  // per strategy. That is what makes the table reconcile: every row is a real
  // member of the pack whose weight the headline already counted, so a swap
  // that does not appear in the table cannot be the reason for the saving, and
  // the per-layer deltas add up to the headline delta.
  //
  // A layer is reported ONLY when the two strategies actually differ, or when
  // the Ultralight pick carries a risk. A layer both modes fill identically is
  // not part of the comparison, and listing thirty of those buries the four
  // that explain the number.
  function _strategyCompareModel() {
    var matchedTemp = _tempByKey(_bandForTemp(_simTemp)) || TEMPS[3];
    var targetAct = !_activitiesPluginEnabled() ? 'any'
      : (_activeAct === 'all' ? 'hiking' : _activeAct);

    // The per-(category, layer) pick list for ONE strategy, keyed for diffing.
    function collect(strategyMode) {
      var map = {};
      var order = [];
      var seen = {};
      for (var k = 0; k < TAXONOMY.ORDER.length; k++) {
        var catKey = TAXONOMY.ORDER[k];
        if (!_catInShape(catKey, true)) continue;
        var catAct = _catHasActivityAxis(catKey) ? targetAct : 'any';
        var items = _tablePackItems(catKey, matchedTemp.key, catAct, seen, null, strategyMode);
        var owned = _ownedNames(catKey);
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          if (!it || !it.layer) continue;
          var gk = catKey + '::' + it.layer;
          // Clothing accessories split into Head/Neck filing subs — compare
          // and swap within the same subcategory, never across them.
          if (catKey === 'Clothing' && it.layer === 'acc') {
            var _accSubKey = _filingSubFor(it, catKey, it.layer) || 'Head';
            gk += '::' + _accSubKey;
          }
          if (!map[gk]) {
            map[gk] = { catKey: catKey, layer: it.layer, items: [] };
            order.push(gk);
          }
          // WHY a pick is a risk, resolved from the same two facts the matrix
          // cell uses: do you OWN it, and does it cover this band × activity.
          // A catalog pick you do not own is a purchase, which is a different
          // (and larger) commitment than a lighter existing item — saying
          // "reuse" for it would be the reassuring half of the truth.
          var notOwned = owned[_nameKey(it.name)] !== true;
          var covers = _matches(it, matchedTemp.key, catAct);
          map[gk].items.push({
            item: it, wt: _wtG(it), notOwned: notOwned, covers: covers,
            role: _simRole(it, catKey),
          });
        }
      }
      return { map: map, order: order };
    }

    var ultra = collect('ultralight');
    var rec = collect('recommended');
    var rows = [];
    var swaps = 0;
    var risks = 0;
    var seenKeys = {};
    var kk;
    for (var u = 0; u < ultra.order.length; u++) seenKeys[ultra.order[u]] = true;
    for (var r = 0; r < rec.order.length; r++) seenKeys[rec.order[r]] = true;
    var allKeys = [];
    for (kk in seenKeys) if (Object.prototype.hasOwnProperty.call(seenKeys, kk)) allKeys.push(kk);

    for (var a = 0; a < allKeys.length; a++) {
      var key = allKeys[a];
      var uSide = ultra.map[key] || null;
      var rSide = rec.map[key] || null;
      var uItems = uSide ? uSide.items : [];
      var rItems = rSide ? rSide.items : [];
      // Same NAMES on both sides = the same pick; the weight cannot differ, so
      // it is not part of the comparison.
      var uNames = uItems.map(function (x) { return _nameKey(x.item.name); }).sort().join('|');
      var rNames = rItems.map(function (x) { return _nameKey(x.item.name); }).sort().join('|');
      var differs = uNames !== rNames;

      // The risk belongs to the ULTRALIGHT side — it is the pick the user is
      // being asked to accept, and Recommended is the baseline they already
      // had. A risk on the Recommended pick is not this dialog's business.
      function riskFor(items) {
        for (var q = 0; q < items.length; q++) {
          if (items[q].notOwned) return 'buy';
          if (!items[q].covers) return 'stretch';
        }
        return null;
      }
      var uRisk = riskFor(uItems);
      var rRisk = riskFor(rItems);
      // A risk belongs to the TRADE, not to the pack. A layer both strategies
      // fill the same way is not a comparison at all — and when that shared
      // pick is one you do not own, the readiness score ALREADY says so.
      // Reporting it here as "what Ultralight asks you to accept" blames the
      // mode for a gap it did not create, and buries the real trade under a
      // wall of identical "not owned" rows (measured: 12 of 14 rows).
      var risk = (uRisk && uRisk !== rRisk) ? uRisk : null;
      if (!differs && !risk) continue;

      var uWt = 0;
      for (var w1 = 0; w1 < uItems.length; w1++) uWt += uItems[w1].wt;
      var rWt = 0;
      for (var w2 = 0; w2 < rItems.length; w2++) rWt += rItems[w2].wt;
      if (differs) swaps++;
      if (risk) risks++;
      var rowCat = (uSide || rSide).catKey;
      var rowLayer = (uSide || rSide).layer;
      var rowLabel = _extraLayerLabel(rowLayer, rowCat);
      // Split accessory layers (Clothing acc = Head/Neck): show the actual
      // filing sub(s) instead of the generic role label.
      if (rowCat === 'Clothing' && rowLayer === 'acc') {
        var _subSet = {};
        var _allRowItems = uItems.concat(rItems);
        for (var _si = 0; _si < _allRowItems.length; _si++) {
          var _fs = _filingSubFor(_allRowItems[_si].item, rowCat, rowLayer);
          if (_fs) _subSet[_fs] = true;
        }
        var _subs = Object.keys(_subSet);
        if (_subs.length === 1) rowLabel = _subs[0];
        else if (_subs.length > 1) rowLabel = _subs.sort().join(' / ');
      }
      rows.push({
        catKey: rowCat,
        layer: rowLayer,
        label: rowLabel,
        ultraItems: uItems, recItems: rItems,
        ultraWt: uWt, recWt: rWt, delta: uWt - rWt,
        differs: differs, risk: risk,
      });
    }
    // Risks first, then the swaps that moved the most weight. The headline
    // number is explained by the top of this order.
    rows.sort(function (x, y) {
      if (!!x.risk !== !!y.risk) return x.risk ? -1 : 1;
      return Math.abs(y.delta) - Math.abs(x.delta);
    });
    return {
      rows: rows, swaps: swaps, risks: risks,
      bandKey: matchedTemp.key, bandLabel: matchedTemp.label, act: targetAct,
    };
  }

  function _renderAnatomyModal() {
    // Overlay + dialog shell only — _anatomyModalCardHtml() returns the
    // card's INNER (header/body/footer) so both the initial embed and the
    // in-place band refresh write into the same .anatomy-modal node.
    return '<div class="gop-anatomy-modal-overlay" id="anatomy-modal" hidden>' +
      '<div class="anatomy-modal" role="dialog" aria-modal="true" aria-label="' + _t('panel.gearOptimizer.anatomyTitle', 'Simulated Layering Anatomy') + '">' +
      _anatomyModalCardHtml() +
      '</div></div>';
  }

  // Per-zone weight for the anatomy mannequin chips (grams → readable).
  function _anaWtList(items) {
    var w = 0;
    for (var i = 0; i < items.length; i++) w += _wtNum(items[i]);
    if (!w) return '';
    return w >= 1000 ? (w / 1000).toFixed(1) + ' kg' : Math.round(w) + ' g';
  }

  // One layer chip (escaped name). Colour comes from the layer class so a
  // zone/stack reads as a coloured stack, not a comma list.
  //
  // `notOwned` is the SAME fact the matrix chip's purple badge and the Pack
  // Summary's NOT IN CLOSET marker carry (`!item.raw`): the layer is answered by
  // the CATALOG, not the closet. Without it the mannequin read as though every
  // chip on it was something the user owned. It is not colour-only — the shared
  // miss icon plus the title carry the state (`panel.gearOptimizer
  // .notInClosetTitle`), exactly like the matrix's compact badge.
  function _anaChip(name, layerCls, notOwned) {
    var miss = notOwned
      ? '<span class="gop-b-miss-ico" aria-hidden="true"></span> '
      : '';
    var attr = notOwned
      ? ' title="' + _escAttr(_t('panel.gearOptimizer.notInClosetTitle', 'Not in your closet — suggested for this trip')) + '"'
      : '';
    return '<span class="ana-chip ' + layerCls + (notOwned ? ' ana-chip--ghost' : '') + '"' + attr + '>' +
      miss + _esc(name) + '</span>';
  }

  function _anaChipList(items, layerCls) {
    var out = '';
    for (var i = 0; i < items.length; i++) out += _anaChip(items[i].name, layerCls, !items[i].raw);
    return out;
  }

  // Chips for a list, or a single none/gap chip when empty.
  function _anaChipOrEmpty(items, layerCls, emptyLabel, emptyCls) {
    if (items.length) return _anaChipList(items, layerCls);
    return _anaChip(emptyLabel, emptyCls || 'ana-chip--none');
  }

  // The modal CARD (header + body + footer) only — band-chip switching
  // re-renders this in place so the overlay stays mounted and its entrance
  // animation never replays (the old full-panel refresh destroyed + rebuilt
  // the whole modal on every band change, which flickered).
  function _anatomyModalCardHtml() {
    var matchedTemp = _tempByKey(_anatomyTemp) || TEMPS[3];
    var targetAct = _activitiesPluginEnabled() ? (_anatomyAct || 'hiking') : 'any';
    var weatherLabel = _simWeatherLabel().toUpperCase();
    // The mannequin dresses from the LIVE SIMULATOR's own projection for the
    // selected band — the same walk the table cell, the Pack Summary and the
    // Load Map read (`_tablePackItems`). Reading `CATS['Clothing'].items`
    // directly was the CLOSET only, so a layer the closet cannot answer
    // rendered as an empty zone or a "Missing" gap while the cell beside it
    // showed the recommended purchase, and the anatomy could never show a
    // NOT-IN-CLOSET element at all (user report: the Simulated Layering
    // Anatomy "is not able to show Not in closet elements … it should (live
    // simulator)"). One projection, so the chips, the gap callout and the
    // matrix cannot name three different sets of items for one band.
    var items = _tablePackItems('Clothing', matchedTemp.key, targetAct, {});
    var baseItems = items.filter(function (i) { return i.layer === 'active'; });
    var midItems = items.filter(function (i) { return i.layer === 'static'; });
    var shellItems = items.filter(function (i) { return i.layer === 'shell'; });
    var bottomItems = items.filter(function (i) { return i.layer === 'bottom'; });
    var sockItems = items.filter(function (i) { return i.layer === 'socks'; });
    var shoeItems = items.filter(function (i) { return i.layer === 'shoes'; });
    // Head is headwear ONLY. Gloves are hand wear shown with the torso/core
    // kit (user: "gloves should be part of the Torso & Core") — they used to
    // ride the same acc|gloves filter into Head & Neck.
    var accItems = items.filter(function (i) { return i.layer === 'acc'; });
    var gloveItems = items.filter(function (i) { return i.layer === 'gloves'; });
    var noneEq = _t('panel.gearOptimizer.noneEquipped', 'None equipped');
    var notNeeded = _t('panel.gearOptimizer.notNeeded', 'Not needed');
    var midGap = _t('panel.gearOptimizer.missingMidlayer', 'Missing Midlayer!');
    // One gap message per cause: a windy torso is missing a WIND shell, not a
    // 20k hardshell (quoting the waterproof-layer number on a windy day was
    // the wrong requirement and is why wind looked like "no warning at all").
    var shellGap = isWind
      ? _t('panel.gearOptimizer.missingWindshell', '⚠️ Missing windshell!')
      : _t('panel.gearOptimizer.missingHardshell', '⚠️ Missing 20k Hardshell!');
    // The LADDER's token, not the raw key: a downpour is rain and a storm is
    // rain plus a gale (the engine's own precedence), so the anatomy keeps
    // naming the same shell it always did while the catalog answer promotes
    // to the severe one.
    var wxToken = _simWeatherToken();
    var isRain = wxToken === 'rain' || wxToken === 'snow';
    var isWind = wxToken === 'wind';
    var torsoHighlight = isRain || isWind ? ' weather-highlight' : '';

    // Zone content as colour-coded layer chips (not comma text).
    var headInner = _anaChipOrEmpty(accItems, 'ana-chip--acc',
      _t('panel.gearOptimizer.buffBeanie', 'Standard Buff / Beanie'));
    var midInner = _anaChipOrEmpty(midItems, 'ana-chip--mid',
      _simTemp <= 8 ? midGap : notNeeded,
      _simTemp <= 8 ? 'ana-chip--gap' : 'ana-chip--none');
    var shellInner = _anaChipOrEmpty(shellItems, 'ana-chip--shell',
      (isRain || isWind) ? shellGap : notNeeded,
      (isRain || isWind) ? 'ana-chip--gap' : 'ana-chip--none');
    var baseInner = _anaChipOrEmpty(baseItems, 'ana-chip--base', noneEq);
    var gloveInner = gloveItems.length
      ? '<span class="ana-dot">·</span>' + _anaChipList(gloveItems, 'ana-chip--gloves')
      : '';
    var bottomInner = _anaChipOrEmpty(bottomItems, 'ana-chip--bottom', noneEq);
    var feetInner = sockItems.concat(shoeItems).length
      ? _anaChipList(sockItems.concat(shoeItems), 'ana-chip--feet')
      : _anaChip(noneEq, 'ana-chip--none');

    // Stack chain: base ➔ mid ➔ shell · gloves (torso owns gloves).
    var torsoInner = baseInner +
      ' <span class="ana-arrow" aria-hidden="true">➔</span> ' + midInner +
      ' <span class="ana-arrow" aria-hidden="true">➔</span> ' + shellInner +
      gloveInner;

    // Weather badge row under the band chips (requirement + band).
    var wxIcons = { clear: '☀️', rain: '🌧️', downpour: '🌧️', wind: '💨', gale: '💨', snow: '❄️', storm: '⛈️' };
    var wxNames = {
      clear: _t('panel.gearOptimizer.wxClear', 'Clear Sky'),
      rain: _t('panel.gearOptimizer.wxRain', 'Rain / Deluge'),
      downpour: _t('panel.gearOptimizer.wxDownpour', 'Heavy Rain / Downpour'),
      wind: _t('panel.gearOptimizer.wxWind', 'High Wind'),
      gale: _t('panel.gearOptimizer.wxGale', 'Gale / Strong Wind'),
      snow: _t('panel.gearOptimizer.wxSnow', 'Freezing Snow'),
      storm: _t('panel.gearOptimizer.wxStorm', 'Storm (rain + gale)')
    };
    var wxNeeds = {
      clear: _t('panel.gearOptimizer.wxDescClear', 'Standard base + sun protection'),
      rain: _t('panel.gearOptimizer.wxDescRain', 'Requires a waterproof shell & pack liner'),
      downpour: _t('panel.gearOptimizer.wxDescDownpour', 'Driving rain (65%) — the severe shell is advised'),
      wind: _t('panel.gearOptimizer.wxDescWind', 'Requires a breathable windshell & buff'),
      gale: _t('panel.gearOptimizer.wxDescGale', 'Sustained gale (45 km/h) — the severe shell is advised'),
      snow: _t('panel.gearOptimizer.wxDescSnow', 'Requires a high-loft puffy & gloves'),
      storm: _t('panel.gearOptimizer.wxDescStorm', 'Driving rain and gale at once — full protection')
    };
    // Weather/temp are already shown in the header + selected band; keep only the guidance.
    var wxRow = '<div class="anatomy-wx-row">' +
      '<span class="ana-wx-need">' + (wxNeeds[_simWeather] || wxNeeds.clear) + '</span>' +
      '</div>';

    // Gap callout in the header: icons + count when a required layer is missing.
    // The warning is about the user's OWN kit, so it counts OWNED items: the
    // mannequin now also wears the catalog's pick for a layer the closet cannot
    // answer, and a layer answered only by that suggestion is still a gap — the
    // ghost chip names the purchase while the badge says the kit lacks it.
    // Counting every chip would let the catalog silence a real warning, and
    // counting owned-only everywhere would hide the suggestion.
    var ownedMid = midItems.filter(function (i) { return i.raw; });
    var ownedShell = shellItems.filter(function (i) { return i.raw; });
    var gapIcos = [];
    var gapTitles = [];
    if (!ownedMid.length && _simTemp <= 8) { gapIcos.push('🧥'); gapTitles.push(midGap); }
    if (!ownedShell.length && isRain) { gapIcos.push('🛡️'); gapTitles.push(shellGap); }
    var gapBadge = gapIcos.length
      ? '<span class="ana-gap-badge" title="' + _esc(gapTitles.join(' · ')) + '">' +
        gapIcos.join('') + ' ' +
        _t('panel.gearOptimizer.gapsFound', '{n} gaps').replace('{n}', gapIcos.length) +
        '</span>'
      : '';

    // Per-zone weight (grams) as a muted sub-line under each zone.
    function wtLine(list) {
      var lbl = _anaWtList(list);
      if (!lbl) return '';
      return '<span class="body-zone-wt" title="' + _t('panel.gearOptimizer.anaZoneWt', 'Zone weight') + '">' + lbl + '</span>';
    }

    var bandChips = '';
    for (var t = 0; t < TEMPS.length; t++) {
      var isActive = TEMPS[t].key === matchedTemp.key;
      // aria-pressed + .active: the selected band must be visible without
      // relying on hover (user: the Switch Temperature Band row must show
      // which element is selected).
      bandChips += '<button type="button" class="preset-btn' + (isActive ? ' active' : '') + '" data-anatomy-band="' + TEMPS[t].key + '" aria-pressed="' + (isActive ? 'true' : 'false') + '">' + TEMPS[t].icon + ' ' + _esc(TEMPS[t].label) + '</button>';
    }

    // A slot's TITLE names the ROLE, never a garment. The thermal stack used
    // to label its third row "Static Parka / Outer Shield" over the SHELL
    // items — a private, unbanded copy of the vocabulary, so a 17 °C preview
    // headlined a down parka while the engine's answer for that band (and the
    // matrix column beside it) is a reusable Fleece / Grid Jacket on the static
    // layer and a shell in this slot (user: "it is recommending a down parka
    // for 17º min, which is not what the live simulator recommends"). The
    // engine's own layer label is the title, so the preview, the matrix column
    // and the cells cannot name three different things.
    function anaLayerTitle(layerKey, fallbackTxt) {
      if (GK && typeof GK.layerLabel === 'function') {
        var lbl = GK.layerLabel(layerKey, 'Clothing', '');
        if (lbl) return _esc(lbl);
      }
      return fallbackTxt;
    }

    // Header + body + footer only (lives inside .anatomy-modal). Returning
    // the outer .anatomy-modal wrapper here nested a second dialog inside
    // itself on every in-place refresh.
    return '' +
      '<div class="anatomy-modal-header">' +
        '<div class="anatomy-modal-title">' +
          '<span>🥼 ' + _t('panel.gearOptimizer.anatomyTitle', 'Simulated Layering Anatomy') + '</span>' +
          '<span class="summary-condition-badge">' + matchedTemp.label + ' · ' + _actDisplay(targetAct) + ' · ' + weatherLabel + '</span>' +
          gapBadge +
        '</div>' +
        '<button type="button" class="gop-mcp-close" id="btn-close-anatomy-modal" aria-label="' + _t('panel.gearOptimizer.close', 'Close') + '">✕</button>' +
      '</div>' +
      '<div class="anatomy-modal-body">' +
        '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
          '<span style="font-size:10.5px; font-weight:800; text-transform:uppercase; color:var(--text-secondary,#94a3b8);">' + _t('panel.gearOptimizer.switchTempBand', 'Switch Temperature Band:') + '</span>' +
          bandChips +
        '</div>' +
        wxRow +
        '<div class="anatomy-mannequin-grid">' +
          '<div class="mannequin-column">' +
            '<div class="mannequin-diagram">' +
              '<div class="body-zone zone-head"><span class="body-zone-title">' + _t('panel.gearOptimizer.zoneHead', 'Head &amp; Neck') + '</span><span class="body-zone-items">' + headInner + '</span>' + wtLine(accItems) + '</div>' +
              '<div class="body-zone zone-torso' + torsoHighlight + '">' +
                '<span class="body-zone-title">' + _t('panel.gearOptimizer.zoneTorso', 'Torso &amp; Core') + (isRain ? ' (🌧️ 20,000mm DWR)' : isWind ? ' (💨 0 CFM Windblock)' : '') + '</span>' +
                '<span class="body-zone-items">' + torsoInner + '</span>' +
                wtLine(baseItems.concat(midItems, shellItems, gloveItems)) +
              '</div>' +
              '<div class="body-zone zone-legs"><span class="body-zone-title">' + _t('panel.gearOptimizer.zoneLegs', 'Lower Body') + '</span><span class="body-zone-items">' + bottomInner + '</span>' + wtLine(bottomItems) + '</div>' +
              '<div class="body-zone zone-feet"><span class="body-zone-title">' + _t('panel.gearOptimizer.zoneFeet', 'Feet &amp; Trail') + '</span><span class="body-zone-items">' + feetInner + '</span>' + wtLine(sockItems.concat(shoeItems)) + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="thermal-prog-stack">' +
            '<div class="thermal-layer-row"><div style="display:flex; align-items:center; gap:10px;"><span class="thermal-order-badge">1</span><div><div style="font-weight:800; color:#fff;">' + _t('panel.gearOptimizer.layerBase', 'Active Base Layer') + '</div><div class="body-zone-items" style="text-align:left; justify-content:flex-start;">' + baseInner + '</div></div></div><span style="font-size:10px; font-weight:800; color:#34d399;">' + _t('panel.gearOptimizer.moistureWicking', 'Moisture Wicking') + '</span></div>' +
            '<div class="thermal-layer-row"><div style="display:flex; align-items:center; gap:10px;"><span class="thermal-order-badge">2</span><div><div style="font-weight:800; color:#fff;">' + anaLayerTitle('static', _t('panel.gearOptimizer.layerStatic', 'Static / Carry')) + '</div><div class="body-zone-items" style="text-align:left; justify-content:flex-start;">' + midInner + '</div></div></div><span style="font-size:10px; font-weight:800; color:#fbbf24;">' + _t('panel.gearOptimizer.thermalLoft', 'Thermal Loft') + '</span></div>' +
            '<div class="thermal-layer-row"><div style="display:flex; align-items:center; gap:10px;"><span class="thermal-order-badge">3</span><div><div style="font-weight:800; color:#fff;">' + anaLayerTitle('shell', _t('panel.gearOptimizer.layerShell', 'Shell / Weather Barrier')) + '</div><div class="body-zone-items" style="text-align:left; justify-content:flex-start;">' + shellInner + '</div></div></div><span style="font-size:10px; font-weight:800; color:#38bdf8;">' + (isRain ? '🌧️ 20k Hardshell' : isWind ? '💨 0 CFM Windblock' : _t('panel.gearOptimizer.weatherBarrier', 'Weather Barrier')) + '</span></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="summary-modal-footer">' +
        '<span style="font-size:11px; color:var(--text-secondary,#94a3b8);">' + _t('panel.gearOptimizer.mannequinNote', 'Mannequin actively adapts to weather and temperature.') + '</span>' +
        '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" id="btn-done-anatomy-modal" style="max-width:120px;">' + _t('panel.gearOptimizer.done', 'Done') + '</button>' +
      '</div>';
  }

  // Swap the modal card's content in place for a new band/activity — keeps
  // the overlay + card elements mounted so neither entrance animation
  // replays and the dialog never flickers (user report). Re-binds the card's
  // buttons since they were recreated.
  function _refreshAnatomyModal() {
    if (!_mountedSlot || !_mountedSlot.querySelector) return;
    var overlay = _mountedSlot.querySelector('#anatomy-modal');
    if (!overlay) return;
    var wasOpen = !overlay.hasAttribute('hidden');
    var card = overlay.querySelector('.anatomy-modal');
    if (!card) return;
    card.innerHTML = _anatomyModalCardHtml();
    if (wasOpen) overlay.removeAttribute('hidden');
    _bindAnatomyModal(overlay);
  }

  // Bind the anatomy modal's internal controls (close / done / band chips).
  // Called on every render AND after each in-place card refresh, because
  // _refreshAnatomyModal re-creates the card's buttons. Band clicks update
  // the modal in place — the dialog stays open, nothing else refreshes.
  function _bindAnatomyModal(overlay) {
    if (!overlay || !overlay.querySelector) return;
    var closeBtn = overlay.querySelector('#btn-close-anatomy-modal');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () { overlay.setAttribute('hidden', ''); _trapDeactivate('anatomy'); });
    }
    var doneBtn = overlay.querySelector('#btn-done-anatomy-modal');
    if (doneBtn) {
      doneBtn.addEventListener('click', function () { overlay.setAttribute('hidden', ''); _trapDeactivate('anatomy'); });
    }
    var bandBtns = overlay.querySelectorAll('[data-anatomy-band]');
    for (var bb = 0; bb < bandBtns.length; bb++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _anatomyTemp = btn.getAttribute('data-anatomy-band');
          _refreshAnatomyModal();
        });
      })(bandBtns[bb]);
    }
  }

  // The items the matrix table actually SHOWS for a category at the
  // simulated conditions — mirrors _cellHtml's per-cell selection (closet
  // hits + reuse + suggestions per mode), so the Pack Summary assumes
  // "everything on the table will be checked as packed" (user request).
  // Suggestions carry their display weight (wt: '150 g'), which _wtNum
  // can't see (no weightNum) — the summary reads weights via _wtG.
  // `itemsOpt` injects an already search-filtered pool (the category rail
  // passes its own; existing callers pass nothing and get cat.items).
  function _tablePackItems(catKey, tempKey, actKey, sharedSeen, itemsOpt, strategyMode) {
    var mode = strategyMode || _mode;
    var cat = CATS[catKey] || NO_ENTRY;
    var items = itemsOpt || cat.items;
    // The matrix promotes the lighter wildcard sock and removes the other
    // sock from the Any row. Apply the same selection before building the
    // summary, otherwise the dialog can disagree with the visible cell.
    items = _preferLighterSocksReuse(items, tempKey, actKey, mode);
    var out = [];
    // `sharedSeen` dedupes ACROSS categories (user request): a Clothing item
    // cross-reused into Sleep must not appear twice or double its weight in
    // the pack summary — the first category to pack it owns it (Clothing
    // packs before Sleep in the taxonomy order).
    var seen = sharedSeen || {};
    function add(it) { if (it && !seen[it.name]) { seen[it.name] = true; out.push(it); } }
    for (var c = 0; c < cat.cols.length; c++) {
      var layer = cat.cols[c].key;
      var packColSub = (cat.cols[c].splitBySub && cat.cols[c].sub) ? cat.cols[c].sub : '';
      // THE resolver, same as the matrix cell / compact row / coverage count.
      // This loop used to be a FOURTH copy of the hit rule (any-temp matched
      // against 'any', reuse rebuilt from scratch, xReuse re-derived), which
      // is how the rail's weight and the pack summary could total a different
      // set of items than the table displayed.
      var cellR = _resolveCell(catKey, layer, tempKey, actKey, { pool: items, sub: packColSub });
      // WHAT THE CELL DRAWS — the same one-answer-per-layer rule the matrix
      // applies (user report 2026-11-23: "make sure this is the same for the
      // gear engine, we need 1 source of truth regarding recommended gear
      // elements"). A band cell refuses a wildcard when the band has its own
      // rated answer, and at one visible band there is no Any row to carry it
      // either; this projection used to pack `cellR.hits` regardless, so the
      // Pack Summary, the rail weight and the Ultralight comparison could all
      // carry an item that no cell on screen showed. The wildcard still reaches
      // the pack when it IS the drawn answer — either promoted into the band
      // cell (`renderInCell`) or carried by a visible Any row.
      var hits = cellR.hits.filter(cellR.renderInCell);
      if (!hits.length && _anyGroupShown()) {
        var anyCellR = _resolveCell(catKey, layer, 'any', actKey, { anyOnly: true, pool: items, sub: packColSub });
        hits = anyCellR.hits.filter(anyCellR.renderInCell);
      }
      var reuse = cellR.reuse;
      var xReuse = cellR.xReuse;
      var sugArr = cellR.sugs;
      var reuseBlockP = false;
      // Recommended: ONE closet item per layer (same _bestItem + collapse
      // as the matrix cells / compact rows — pack summary must not stack a
      // hit beside a reuse of the same layer, nor double-count two shirts).
      // Priority: hit > same-category reuse > cross-category sleep reuse.
      if (mode === 'recommended') {
        var bestHitP = _bestItem(hits);
        hits = bestHitP ? [bestHitP] : [];
        // Recommended KEEPS its ONE reuse — the same-activity off-band pick
        // the matrix cell draws as a dashed chip (see `_cellHtml`), the one
        // the requirement scope admits for a REQUIRED layer and that BLOCKS
        // the catalog suggestion while it is safe. Dropping it here is how
        // THIS projection (the rail badge + weight, the Pack Summary and the
        // compare column all read it) named the NOT-IN-CLOSET catalog pick
        // for a layer the user's own closet answers: the Gear Pack showed the
        // owned Down Parka for the Static layer while the simulator reported
        // "Light Fleece / Grid Layer" — one weather, two answers.
        //
        // `xReuse` stays Ultralight-only — borrowing another category's
        // clothing is a weight-first decision, not a Recommended one.
        //
        // The reuse RULE lives with the LIVE `_mode` (`_reuseInfo` reads it),
        // so a projected mode — the Ultralight ⇄ Recommended comparison asks
        // for a strategy that is not the live one — borrows a reuse only when
        // the live run computed it under these same semantics.
        var bestReuseP = (mode === _mode) ? _bestItem(reuse) : null;
        // Recommended answers only its capacity-based pack reuse here; any
        // other reuse would contradict the matrix cell's strict rule.
        if (bestReuseP && bestReuseP.layer !== 'carry') bestReuseP = null;
        reuse = bestReuseP ? [bestReuseP] : [];
        reuseBlockP = reuse.length > 0;
        xReuse = [];
      }
      if (mode === 'ultralight') {
        // One lightest pick per layer — the resolver's candidate pool (bounded
        // to one band of reach) first, then a same-category reuse, a
        // cross-category sleep reuse, and a suggestion only when the layer has
        // nothing.
        var cands = cellR.ultraCands.concat(reuse);
        add(_lightestOf(cands) || _lightestOf(xReuse) || _lightestOf(sugArr));
      } else {
        for (var h = 0; h < hits.length; h++) add(hits[h]);
        if (mode === 'recommended') {
          // The cell's own order for a gap (see the recommended branch of
          // `_cellHtml`): the user's own off-band item for this REQUIRED layer
          // answers the slot, so the catalog's purchase advice is not added
          // beside it — any reuse (safe or risky) suppresses the placeholder.
          if (!hits.length) {
            if (reuse.length) add(reuse[0]);
            if (!reuseBlockP) for (var s2 = 0; s2 < sugArr.length; s2++) add(sugArr[s2]);
          }
        }
      }
    }
    // Apply the shared declarative cardinality policy to every automatic
    // strategy, not only Shelter. The matrix already chose visible cells, while
    // this pass makes the Pack Summary consume the same one-item-per-role
    // projection as the kit cards and Active Trip list.
    //
    // The table projection is authoritative here. In particular, Ultralight
    // deliberately keeps its lightest wrong-activity reuse and warmer-rated
    // risk picks (the cell warns that they may underperform). Re-applying
    // GearKit's normal band/activity match would silently remove exactly those
    // visible picks, so this final policy pass only enforces cardinality.
    if (mode !== 'manual' && GK && typeof GK.selectStrategyItems === 'function') {
      out = GK.selectStrategyItems({
        mode: mode,
        tempKey: tempKey,
        actKey: actKey,
        matchBand: false,
        closetItems: out.map(function (item) { return Object.assign({}, item, { category: catKey }); })
      });
    }
    return out;
  }

  // ONE pass over the simulated table: the section rows AND the weight
  // totals the metrics ribbon reads — roles are decided in the same loop
  // that renders them, so the body and the ribbon can never disagree. The
  // The three pack roles have ONE label, read from the same
  // `panel.gearOptimizer.role*` keys the checklist summary reads (see
  // `_roleLabel` in GearPackRender.mjs) so the two summaries can never state
  // different words for the same role. These literals are the no-dict
  // fallback, not a second copy of the wording; the bare id stays what the
  // `role-*` class and the weight sums are keyed on.
  var SUM_ROLE_FALLBACK = { packed: 'carried', worn: 'worn', consumable: 'consumable' };
  function _sumRoleLabel(role) {
    var id = String(role || '');
    return _t('panel.gearOptimizer.role' + id.charAt(0).toUpperCase() + id.slice(1), SUM_ROLE_FALLBACK[id] || id);
  }

  // pack list follows the LIVE simulator temperature, not the anatomy band.
  //
  // Same decision as the weight card above (SIM_COUNS_CONSUMABLES), applied by
  // ROLE and not by hiding rows: the Pack Summary opened from the simulator
  // separates food from gear in the ARITHMETIC (packed/worn totals take only
  // the packed/worn roles, the intake mass is stated once in the ribbon's
  // Consumables tile, the section head counts gear and food separately) but it
  // LISTS the food rows (user: the summary "was not showing the Cook &
  // Hydration's food section"). Nothing is withheld from the reader to make a
  // total come out.
  function _simPackRows() {
    var matchedTemp = _tempByKey(_bandForTemp(_simTemp)) || TEMPS[3];
    // The simulated trip commits to ONE activity (the badge shows it):
    // Hiking when 'all' is selected, otherwise the active filter; 'any' for a
    // category with no activity axis and for plugin-off.
    var targetAct = !_activitiesPluginEnabled() ? 'any'
      : (_activeAct === 'all' ? 'hiking' : _activeAct);

    var packedWt = 0, wornWt = 0;
    var closetFoodG = 0;
    var rows = [];
    // Shared seen-set: a Clothing item cross-reused into Sleep is packed
    // once (weight counted once) across the whole pack summary.
    var packSeen = {};
    for (var k = 0; k < TAXONOMY.ORDER.length; k++) {
      var catKey = TAXONOMY.ORDER[k];
      if (!_catInShape(catKey, true)) continue;
      var cat = CATS[catKey];
      // Everything the table would show for the simulated conditions gets
      // packed (user request) — closet hits, reuse AND suggestions, deduped
      // per category. Activity-independent categories match on 'any'.
      var catAct = _catHasActivityAxis(catKey) ? targetAct : 'any';
      var catItems = _tablePackItems(catKey, matchedTemp.key, catAct, packSeen);
      if (!catItems.length) continue;
      for (var ri = 0; ri < catItems.length; ri++) {
        var rit = catItems[ri];
        var rRole = _simRole(rit, catKey);
        // _wtG parses the display weight ('150 g' / '124 g') — suggestions
        // carry only wt, so _wtNum (weightNum-based) would count them as 0.
        var rWt = _wtG(rit);
        if (rRole === 'packed') packedWt += rWt;
        else if (rRole === 'worn') wornWt += rWt;
        else if (rRole === 'consumable') closetFoodG += rWt;
        rows.push({
          item: rit, cat: catKey, catIcon: cat.icon, role: rRole, wtG: rWt,
          col: (LAYER_COLS[rit.layer] || NO_ENTRY).label || rit.layer,
          // Suggestions are NOT in the closet — the summary assumes everything
          // on the table is packed (user request), but the purple NOT-IN-CLOSET
          // marker keeps the identity honest (same signal as the matrix chips).
          isSug: !rit.raw,
          brand: String(rit.brand || '').trim()
        });
      }
    }
    return { rows: rows, packedWt: packedWt, wornWt: wornWt, closetFoodG: closetFoodG };
  }

  // The projected pack, ROWS FIRST and markup second. The Pack Summary dialog
  // and the Pack Load Map used to be two independent walks over the simulated
  // table, and they disagreed: the summary listed what the temperature called
  // for while the map read the ticked checklist, so opening the map from here
  // showed an empty bag beside a full set of recommendations (user report). One
  // projection, two renderers — and the map takes these rows verbatim rather
  // than re-deriving a pack the table had already decided.
  //
  // `pack` is the Backpack row the projection chose, handed over so the map can
  // name the bag without running its own carry-item search over a list that does
  // not contain closet records.
  function _simLoadMapPopulation() {
    var proj = _simPackRows();
    var pack = null;
    for (var i = 0; i < proj.rows.length; i++) {
      var r = proj.rows[i];
      /* THE PACK ROW. Tested by CATEGORY, against the taxonomy's own
         descriptor: `_isBackpackItem` routes a pack here (flag, name, or the
         `>Pack` subcategory token) and the Backpack category has exactly one
         column. Testing the layer key instead was measured to find nothing on a
         populated fixture, because a CATALOG pack row carries no `layer` field —
         so the map was handed rows and no bag, and the dialog fell back to
         reading the checklist for a pack. */
      if (pack || r.cat !== GTX_PACK.key) continue;
      pack = {
        name: r.item.name,
        // A projected pack is a CATALOG row unless the user owns one, and a
        // catalog row carries neither a capacity nor a comfort load. The map
        // treats both as absent (its documented "state C"), so passing them
        // through keeps it from inventing a verdict.
        capacityL: r.item.capacityL != null ? r.item.capacityL : null,
        comfortWeightG: r.item.comfortWeightG != null ? r.item.comfortWeightG : null
      };
    }
    return {
      rows: proj.rows.map(function (r) {
        return {
          name: r.item.name,
          cat: r.cat,
          // The map asks its own vocabulary for a weight only when it has to
          // estimate one; a projected row has already been measured here, so
          // the number travels rather than being derived a second time.
          weightG: r.wtG,
          layer: r.item.layer,
          packZone: (r.item.raw && r.item.raw.packZone) || '',
          role: r.role,
          ghost: r.isSug
        };
      }),
      pack: pack
    };
  }

  function _packSummaryModel() {
    var proj = _simPackRows();
    var packedWt = proj.packedWt, wornWt = proj.wornWt, closetFoodG = proj.closetFoodG;
    var sectionsHtml = '';
    // Grouped for DISPLAY only, over the one projection's rows. Taxonomy order
    // is the order `_simPackRows` already walked, so the sections come out in
    // the same sequence this loop used to produce them.
    var byCat = {};
    for (var bi = 0; bi < proj.rows.length; bi++) {
      var ck = proj.rows[bi].cat;
      if (!byCat[ck]) byCat[ck] = [];
      byCat[ck].push(proj.rows[bi]);
    }
    for (var ci = 0; ci < TAXONOMY.ORDER.length; ci++) {
      var catKey = TAXONOMY.ORDER[ci];
      var catRows = byCat[catKey];
      if (!catRows || !catRows.length) continue;
      var cat = CATS[catKey];
      var catItems = catRows;
      // FOOD is a row of the kitchen, and it is SHOWN as one (user: the
      // Simulated Trip Pack Summary was "not showing the Cook & Hydration's
      // food section"). It used to be filtered out here on the argument that
      // food is intake rather than a thing you pack — and that filter also
      // made the `closetFoodG` accumulator below unreachable, so the
      // "you own more food than this trip needs" rule in `_simConsumables`
      // could never fire from this model.
      //
      // What is still separated is the GEAR arithmetic, and it is separated by
      // ROLE, not by hiding a row: `packedWt` / `wornWt` only ever take the
      // `packed` and `worn` roles, and the intake mass is stated once in the
      // ribbon's Consumables tile. The section header therefore counts the
      // gear it lists and says how much food is riding along, so the number on
      // screen and the rows on screen cannot quietly disagree.
      //
      // The roles and weights are READ here rather than recomputed: they are the
      // projection's, and recomputing them was how this dialog and the Load Map
      // came to describe different packs out of the same table.
      var gearCount = 0, foodCount = 0;
      for (var gc = 0; gc < catItems.length; gc++) {
        if (catItems[gc].role === 'consumable') foodCount++;
        else gearCount++;
      }

      sectionsHtml += '<div class="summary-cat-section">' +
        '<div class="summary-cat-head">' +
          '<span>' + cat.icon + ' ' + _esc(catKey) + '</span>' +
          '<span style="font-size:10px; color:var(--text-secondary,#94a3b8); font-family:var(--font-mono, monospace);">' + gearCount + ' ' + _t('panel.gearOptimizer.items', 'items') +
          (foodCount ? ' &middot; <span class="sum-food-count">&#127827; ' + foodCount + ' ' + _t('panel.gearOptimizer.foodItems', 'food') + '</span>' : '') + '</span>' +
        '</div>' +
        '<div class="summary-cat-items">';

      for (var i = 0; i < catItems.length; i++) {
        var r = catItems[i];
        var it = r.item;
        var role = r.role;

        sectionsHtml += '<div class="summary-item-row">' +
          '<div class="sum-item-left">' +
            '<span class="summary-item-visual" aria-hidden="true">' + _itemVisual(it, cat.icon) + '</span>' +
            '<div class="summary-item-copy">' +
              '<span class="summary-item-name">' + _esc(it.name) + '</span>' +
              '<span class="summary-item-meta">(' + _esc(r.col) + ')' +
              (r.brand ? ' <span class="summary-item-brand">' + _esc(r.brand) + '</span>' : '') +
              (r.isSug ? ' <span class="sum-not-closet" title="' + _t('panel.gearOptimizer.notInClosetTitle', 'Not in your closet — suggested for this trip') + '">' + _t('panel.gearOptimizer.notInCloset', 'NOT IN CLOSET') + '</span>' : '') +
              '</span>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; align-items:center; gap:8px;">' +
            '<span class="sum-role-badge role-' + role + '">' + _esc(_sumRoleLabel(role)) + '</span>' +
            '<span style="font-family:var(--font-mono, monospace); font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8); min-width:45px; text-align:right;">' + _esc(it.wt) + '</span>' +
          '</div>' +
        '</div>';
      }

      sectionsHtml += '</div></div>';
    }

    var cons = _simConsumables(closetFoodG);
    return {
      sectionsHtml: sectionsHtml,
      packedWt: packedWt,
      wornWt: wornWt,
      // Gear only, like the weight card — the intake mass is not stated here.
      // `cons` still travels so the requirement stays inspectable.
      consWt: SIM_COUNTS_CONSUMABLES ? cons.totalG : 0,
      cons: cons
    };
  }

  // Shareable body (user: "make the summary modal body shareable … so I can
  // call it from other places"): the .summary-modal-body block alone, for
  // embedding outside this dialog. No id unless the caller asks for one, so
  // an embed can never collide with the modal's own list id.
  function _packSummaryBodyHtml(model, listId) {
    var m = model || _packSummaryModel();
    return '<div class="summary-modal-body"' + (listId ? ' id="' + _escAttr(listId) + '"' : '') + '>' + m.sectionsHtml + '</div>';
  }

  // Shareable Print / PDF control — the SAME markup in the modal footer and
  // in any external host. data-gop-print-summary is the wiring hook (several
  // instances can coexist — no duplicate-id collisions); the modal's own
  // instance keeps the canonical #btn-print-pack-summary id.
  function _printPackSummaryButtonHtml(opts) {
    opts = opts || {};
    return '<button type="button" class="gop-mcp-btn gop-print-pack-summary"' +
      (opts.id ? ' id="' + _escAttr(opts.id) + '"' : '') +
      ' data-gop-print-summary style="max-width:130px;">🖨️ ' +
      _t('panel.gearOptimizer.printPdf', 'Print / PDF') + '</button>';
  }

  // Build a standalone print document from the CURRENT model. Printing the
  // live app overlay is fragile: the modal is intentionally viewport-bound
  // and scrollable, so print engines can capture only the visible slice of a
  // long pack. A dedicated document removes that layout constraint and makes
  // the PDF contain the same complete projection as the summary body.
  function _packSummaryPrintDocumentHtml() {
    var overlay = _renderPackSummaryModal({ visible: true });
    /* THE PACK LOAD MAP, appended as its own pages (user request 2026-10: the
       map "needs to be exportable to PDF … i.e. … when we export the gear summary
       pdf"). The payload comes from the map's OWN module through the
       `window.GearLoadMap` bridge — this panel is an inlined include, so that
       bridge is the only way back to the widget — and the payload is handed the
       SAME `_simLoadMapPopulation()` the Load Map button passes, so the printed
       map and the dialog describe one pack rather than two projections.

       Resolved at CALL time like the button's own bridge read: a module script
       has no defined order against an inlined include. Resolved defensively, too:
       no bridge, no payload, or nothing projected all leave the summary document
       exactly as it was. */
    var lm = null;
    try {
      var lmBridge = (typeof window !== 'undefined' && window.GearLoadMap) || null;
      if (lmBridge && typeof lmBridge.printPayload === 'function') lm = lmBridge.printPayload(_simLoadMapPopulation());
    } catch (_) { lm = null; }
    /* The map page's sheet is the map's own; a `</style` in it would end the
       style element early, so it is dropped rather than injected. */
    var lmCss = (lm && typeof lm.css === 'string' && lm.css.indexOf('</style') === -1) ? lm.css : '';
    var lmHtml = (lm && lm.empty !== true && typeof lm.html === 'string') ? lm.html : '';
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      '<title>Simulated Trip Pack Summary</title>' +
      '<style>' +
      '@page{size:A4;margin:11mm}' +
      'html,body{margin:0;padding:0;background:#eef3f8;color:#172033}' +
      'body{font-family:Inter,system-ui,-apple-system,sans-serif;padding:0}' +
      '.gop-pack-summary-overlay{position:static!important;display:block!important;inset:auto!important;padding:0!important;background:#eef3f8!important;backdrop-filter:none!important;animation:none!important}' +
      '.pack-summary-modal{display:block!important;width:100%!important;max-width:none!important;height:auto!important;max-height:none!important;overflow:visible!important;border:0!important;border-radius:0!important;box-shadow:0 10px 30px rgba(15,39,66,.12)!important;background:#fff!important;color:#172033!important;animation:none!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      // The `[hidden]` guard the print document owes its own display rule
      // (audit:hidden-display pairs this selector with the live page's
      // `#pack-summary-modal` hide by token; the print window strips the
      // attribute deliberately, so this is inert there — and honest if it is
      // ever left on). Same remedy the gate's own message prescribes.
      '.pack-summary-modal[hidden]{display:none!important}' +
      '.summary-modal-header{padding:26px 34px!important;background:linear-gradient(135deg,#102a43,#164e63)!important;border:0!important;display:flex!important;align-items:flex-start!important}' +
      '.summary-modal-title{color:#fff!important;font-size:21px!important;line-height:1.25!important;display:flex!important;flex-direction:column!important;gap:12px!important}' +
      '.summary-modal-title>span:first-child{font-family:Sora,Inter,system-ui,sans-serif;font-size:22px!important;font-weight:900!important;letter-spacing:-.02em!important}' +
      '.summary-condition-badge,.summary-strategy-badge{color:#e6f7f5!important;background:rgba(255,255,255,.14)!important;border:1px solid rgba(255,255,255,.28)!important;font-size:10px!important;width:fit-content!important}' +
      '.summary-metrics-ribbon{padding:16px 34px!important;background:#f5f8fc!important;border-bottom:1px solid #d8e2ef!important;display:grid!important;grid-template-columns:repeat(4,1fr)!important;gap:10px!important}' +
      '.summary-metric-box{background:#fff!important;border:1px solid #d8e2ef!important;border-radius:10px!important;padding:10px 12px!important;min-height:54px!important}' +
      '.summary-metric-box:last-child{background:#e8f7f4!important;border-color:#9bd8cf!important}' +
      '.sum-metric-lbl{color:#526274!important;font-size:8px!important;letter-spacing:.08em!important}.sum-metric-val{color:#172033!important;font-size:16px!important;font-weight:900!important}' +
      '.summary-modal-body{display:flex!important;flex-direction:column!important;gap:14px!important;padding:22px 34px 30px!important;overflow:visible!important;max-height:none!important;color:#172033!important}' +
      '.summary-cat-section{background:#fff!important;border:1px solid #d8e2ef!important;border-radius:12px!important;break-inside:avoid;page-break-inside:avoid;margin:0!important;overflow:hidden!important}' +
      '.summary-cat-head{padding:10px 14px!important;background:#edf5f7!important;border-bottom:1px solid #d8e2ef!important;color:#164e63!important;font-size:12px!important}' +
      '.summary-cat-items{padding:7px 14px!important;display:flex!important;flex-direction:column!important;gap:0!important}' +
      '.summary-item-row{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:14px!important;padding:8px 0!important;border-bottom:1px solid #e8eef4!important;break-inside:avoid;page-break-inside:avoid;color:#172033!important}' +
      '.summary-item-row:last-child{border-bottom:0!important}.sum-item-left{gap:10px!important}.summary-item-visual{width:30px!important;height:30px!important;flex-basis:30px!important;border-radius:7px!important;background:#eef5f7!important}' +
      '.summary-item-name{color:#172033!important;font-weight:800!important;font-size:11.5px!important}.summary-item-meta{color:#526274!important;font-size:9.5px!important}.summary-item-brand{color:#087f8c!important;font-weight:800!important}' +
      '.summary-item-row>div:last-child{color:#172033!important}.sum-role-badge{font-size:8px!important}.sum-not-closet{color:#7c3aed!important;background:#f3e8ff!important;border-color:#c4b5fd!important}' +
      '.summary-modal-footer{display:none!important}' +
      lmCss +
      /* The map breaks to its own page and brings its own break between its two
         views (`.glm-plate + .glm-plate`), so the summary stays one sheet. */
      '</style></head><body>' + overlay +
      (lmHtml ? '<div class="loadmap-page loadmap-break">' + lmHtml + '</div>' : '') +
      '</body></html>';
  }

  // The print action itself, callable from anywhere. Prefer a standalone
  // print document so the full pack is never clipped by the live modal's
  // viewport/scroll layout. If pop-ups are blocked, fall back to the live
  // overlay + the app print stylesheet.
  function _printPackSummary() {
    if (typeof window === 'undefined' || typeof window.print !== 'function') return;
    var printWindow = null;
    if (typeof window.open === 'function') {
      try { printWindow = window.open('', '_blank', 'width=900,height=1200'); } catch (_) { printWindow = null; }
    }
    if (printWindow && printWindow.document && typeof printWindow.document.write === 'function') {
      try {
        printWindow.document.open();
        printWindow.document.write(_packSummaryPrintDocumentHtml());
        printWindow.document.close();
        if (typeof printWindow.focus === 'function') printWindow.focus();
        printWindow.print();
        return;
      } catch (_) {
        try { if (printWindow.close) printWindow.close(); } catch (_) {}
      }
    }
    var doc = window.document;
    var overlay = doc && typeof doc.getElementById === 'function' ? doc.getElementById('pack-summary-modal') : null;
    var injected = false;
    if (!overlay && doc && typeof doc.createElement === 'function' && doc.body && typeof doc.body.appendChild === 'function') {
      var host = doc.createElement('div');
      host.innerHTML = _renderPackSummaryModal();
      overlay = host.children && host.children[0];
      if (!overlay) { window.print(); return; }
      doc.body.appendChild(overlay);
      injected = true;
    }
    if (!overlay) { window.print(); return; }
    var wasHidden = overlay.hasAttribute('hidden');
    overlay.removeAttribute('hidden');
    var restored = false;
    var cleanup = function () {
      if (restored) return;
      restored = true;
      if (typeof window.removeEventListener === 'function') window.removeEventListener('afterprint', cleanup);
      if (injected) {
        if (overlay.parentElement && typeof overlay.parentElement.removeChild === 'function') overlay.parentElement.removeChild(overlay);
        else if (typeof overlay.remove === 'function') overlay.remove();
      } else if (wasHidden) {
        overlay.setAttribute('hidden', '');
      }
    };
    if (injected) {
      // The injected copy's ✕/Done dismiss it even if afterprint never fires.
      var closeB = overlay.querySelector('#btn-close-pack-summary');
      var doneB = overlay.querySelector('#btn-done-pack-summary');
      if (closeB) closeB.addEventListener('click', cleanup);
      if (doneB) doneB.addEventListener('click', cleanup);
    }
    if (typeof window.addEventListener === 'function') window.addEventListener('afterprint', cleanup);
    try { window.print(); } catch (_) { cleanup(); return; }
    // Browsers without afterprint: print() has returned — restore now.
    if (typeof window.addEventListener !== 'function') cleanup();
  }

  // Bind every Print / PDF control under `root` — the modal footer's own
  // button and any external embed — to the shared print action.
  function _wirePackSummaryPrint(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    var btns = root.querySelectorAll('[data-gop-print-summary]');
    for (var b = 0; b < btns.length; b++) {
      btns[b].addEventListener('click', function (e) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        _printPackSummary();
      });
    }
  }

  function _renderPackSummaryModal(opts) {
    // `visible` exists because the PRINT document needs this same markup without
    // the live overlay's `hidden` attribute. It used to achieve that with a
    // string replace on this function's output, which would silently produce a
    // hidden (blank) page the day the attribute order changed.
    var visible = !!(opts && opts.visible);
    // The pack list follows the LIVE simulator temperature, not the anatomy
    // band — otherwise the badge (simTemp) and the listed items disagree.
    var effStyle = _tripStyle();
    var styleDesc = effStyle === 'day' ? _t('panel.gearOptimizer.styleDay', 'Day Fastpack') : effStyle === 'multi' ? _t('panel.gearOptimizer.styleMulti', 'Multi-Day Trek') : _t('panel.gearOptimizer.styleOvernight', 'Overnight');
    var weatherLabel = _simWeatherLabel().toUpperCase();
    var strategyIcon = _mode === 'manual' ? '🖐️' : _mode === 'recommended' ? '✨' : '🪶';
    var strategyModeKey = 'panel.gearOptimizer.mode' + _mode.charAt(0).toUpperCase() + _mode.slice(1);
    var strategyModeFallback = _mode === 'manual' ? 'Manual' : _mode === 'recommended' ? 'Best fit' : 'Ultralight';
    var strategyLabel = _t('panel.gearOptimizer.strategyUsed', 'Strategy: {mode}')
      .replace('{mode}', _t(strategyModeKey, strategyModeFallback));
    // The SAME label the simulator pill states — one owner, two consumers (see
    // `_activeActLabel`). This badge used to hand-roll its own and call `all`
    // "Hiking".
    var actLabel = _activeActLabel();
    var model = _packSummaryModel();
    var packedWt = model.packedWt;
    var wornWt = model.wornWt;
    var consWt = model.consWt;
    // Multi-day label duration — same draft-driven value the estimate uses
    // (only the label needs it here; the weight math lives in the helper).
    var multiDays = 4;
    try {
      var dLbl = _readTripDraft();
      if (dLbl && dLbl.durationDays) multiDays = Math.max(2, Number(dLbl.durationDays));
    } catch (_) { }
    var consLabel = effStyle === 'multi' ? '💧 ' + _t('panel.gearOptimizer.consumables', 'Consumables') + ' (' + multiDays + 'd)' : '💧 ' + _t('panel.gearOptimizer.consumables', 'Consumables');
    var totalWt = packedWt + wornWt + consWt;

    return '<div class="gop-pack-summary-overlay" id="pack-summary-modal"' + (visible ? '' : ' hidden') + '>' +
      '<div class="pack-summary-modal" role="dialog" aria-modal="true" aria-label="' + _esc(_t('panel.gearOptimizer.packSummaryTitle', 'Simulated Trip Pack Summary')) + '">' +
        '<div class="summary-modal-header">' +
          '<div class="summary-modal-title">' +
            '<span>🎒 ' + _t('panel.gearOptimizer.packSummaryTitle', 'Simulated Trip Pack Summary') + '</span>' +
            '<span class="summary-condition-badge" id="sum-modal-condition">' + _simTemp + '°C · ' + _esc(actLabel) + ' · ' + weatherLabel + ' · ' + styleDesc + '</span>' +
            '<span class="summary-strategy-badge" id="sum-modal-strategy">' + strategyIcon + ' ' + _esc(strategyLabel) + '</span>' +
          '</div>' +
          '<button type="button" class="gop-mcp-close" id="btn-close-pack-summary" aria-label="' + _t('panel.gearOptimizer.close', 'Close') + '">✕</button>' +
        '</div>' +
        '<div class="summary-metrics-ribbon">' +
          '<div class="summary-metric-box"><span class="sum-metric-lbl">🎒 ' + _t('panel.gearOptimizer.packedInBag', 'Packed in Bag') + '</span><span class="sum-metric-val" id="sum-modal-packed-wt">' + (packedWt / 1000).toFixed(2) + ' kg</span></div>' +
          '<div class="summary-metric-box"><span class="sum-metric-lbl">👕 ' + _t('panel.gearOptimizer.wornActive', 'Worn Active') + '</span><span class="sum-metric-val" id="sum-modal-worn-wt">' + (wornWt / 1000).toFixed(2) + ' kg</span></div>' +
          '<div class="summary-metric-box"><span class="sum-metric-lbl">' + consLabel + '</span><span class="sum-metric-val" id="sum-modal-cons-wt">' + (consWt / 1000).toFixed(2) + ' kg</span></div>' +
          '<div class="summary-metric-box" style="background:rgba(34,211,238,0.1); border-color:rgba(34,211,238,0.3);"><span class="sum-metric-lbl" style="color:var(--accent,#22d3ee);">⚖️ ' + _t('panel.gearOptimizer.totalTripWeight', 'Total Trip Weight') + '</span><span class="sum-metric-val" id="sum-modal-total-wt" style="color:var(--accent,#22d3ee);">' + (totalWt / 1000).toFixed(2) + ' kg</span></div>' +
        '</div>' +
        _packSummaryBodyHtml(model, 'summary-modal-items-list') +
        '<div class="summary-modal-footer">' +
          '<div style="display:flex; gap:8px;">' +
            _printPackSummaryButtonHtml({ id: 'btn-print-pack-summary' }) +
            '<button type="button" class="gop-mcp-btn" id="btn-copy-checklist" style="max-width:140px;">📋 ' + _t('panel.gearOptimizer.copyChecklist', 'Copy Checklist') + '</button>' +
          '</div>' +
          '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" id="btn-done-pack-summary" style="max-width:100px;">' + _t('panel.gearOptimizer.done', 'Done') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function _legendHtml(viewHtml) {
    viewHtml = String(viewHtml || '');
    var hasMust = viewHtml.indexOf('gop-b-must') !== -1 || viewHtml.indexOf('req-missing') !== -1;
    var hasRecommended = viewHtml.indexOf('gop-b-rec') !== -1 || viewHtml.indexOf('data-chip-sug=') !== -1;
    var hasAny = viewHtml.indexOf('gop-any-tag') !== -1 || viewHtml.indexOf('gop-row-state--any') !== -1;
    var hasMissing = viewHtml.indexOf('gop-b-missing') !== -1;
    var hasReuse = viewHtml.indexOf('gop-chip-reuse') !== -1 || viewHtml.indexOf('gop-b-reuse') !== -1;
    var hasCovered = viewHtml.indexOf('gop-row-state--covered') !== -1;
    var hasPartial = viewHtml.indexOf('gop-row-state--partial') !== -1;
    var hasGap = viewHtml.indexOf('gop-row-state--gap') !== -1;
    var hasActions = viewHtml.indexOf('data-m-add=') !== -1
      || viewHtml.indexOf('data-chip-id=') !== -1
      || viewHtml.indexOf('data-chip-sug=') !== -1
      || viewHtml.indexOf('gop-compact-pick') !== -1;
    var hasLightest = viewHtml.indexOf('gop-b-feather') !== -1;
    // The legend must say what the ⓘ means FOR THE ITEM, not just that it is
    // there: an unlabelled mark in a cell is a mystery glyph, and the tooltip
    // that explains it is invisible until hovered. One entry per REASON
    // actually present, so the key is never wider than the marks it explains —
    // the copy states the consequence ("a suggestion, not a requirement"),
    // which is the part a user cannot infer from the icon.
    var hasWhyShape = viewHtml.indexOf('data-why="shape"') !== -1;
    var hasWhyWeather = viewHtml.indexOf('data-why="weather"') !== -1;
    var parts = [];

    // ONE recommendation key: required gear and ordinary picks are both
    // "recommended" now. "essential" and "suggested" were two verdicts on
    // the same answer, and a required layer could read as a suggestion.
    if (hasMust || hasRecommended) {
      // A manual matrix with only required gaps keeps the must-only key; the
      // extra class is present only when a recommended (non-required) chip is
      // actually drawn, so the legend never advertises a meaning it lacks.
      var recLegendCls = hasRecommended ? ' gop-bl-rec' : '';
      parts.push('<span class="gop-bl-item gop-bl-must' + recLegendCls + '">&#9888; ' + _t('panel.gearOptimizer.lgRequired', 'RECOMMENDED') + '</span>');
    }
    if (hasAny) parts.push('<span class="gop-bl-item gop-bl-any">🔵 ' + _t('panel.gearOptimizer.lgAny', 'any — counts everywhere') + '</span>');
    if (hasMissing) parts.push('<span class="gop-bl-item gop-bl-missing"><span class="gop-b-miss-ico" aria-hidden="true"></span> ' + _t('panel.gearOptimizer.lgNotInCloset', 'not in closet') + '</span>');
    if (hasReuse) parts.push('<span class="gop-bl-item gop-bl-reuse">🟢 ' + _t('panel.gearOptimizer.lgReuse', 'reuse — in closet, works here') + '</span>');
    if (hasCovered) parts.push('<span class="gop-lg"><span class="gop-sw gop-sw-ok"></span> ' + _t('panel.gearOptimizer.covered', 'covered') + '</span>');
    if (hasPartial) parts.push('<span class="gop-lg"><span class="gop-sw gop-sw-par"></span> ' + _t('panel.gearOptimizer.partial', 'partial') + '</span>');
    if (hasGap) parts.push('<span class="gop-lg"><span class="gop-sw gop-sw-gap"></span> ' + _t('panel.gearOptimizer.gap', 'gap') + '</span>');
    if (hasActions) parts.push('<span class="gop-lg">➕ ' + _t('panel.gearOptimizer.lgActions', 'select an item to edit or inspect it') + '</span>');
    if (hasLightest) parts.push('<span class="gop-lg">🪶 ' + _t('panel.gearOptimizer.lgLightest', 'lightest pick') + '</span>');
    if (hasWhyShape) parts.push('<span class="gop-lg gop-lg-why"><span class="gop-why-swatch" aria-hidden="true">' + _whyIconSvg() + '</span> ' + _t('panel.gearOptimizer.lgWhyShape', 'extra layer — added by the trip style') + '</span>');
    if (hasWhyWeather) parts.push('<span class="gop-lg gop-lg-why"><span class="gop-why-swatch" aria-hidden="true">' + _whyIconSvg() + '</span> ' + _t('panel.gearOptimizer.lgWhyWeather', 'extra layer — added by the weather scenario, not the temperature') + '</span>');
    if (!parts.length) return '';

    return '<div class="gop-badge-legend" id="gop-badge-legend" aria-label="' + _t('panel.gearOptimizer.legend', 'Legend') + '">' + parts.join('') + '</div>';
  }

  function _fullHtml() {
    // EVERY category renders the matrix (user request 2026-12-15: the kit role
    // list shown on Essentials is retired — "use the normal gop-matrix-view,
    // and use the matrix for any category").
    var kit = false;
    var filtered = _activeAct !== 'all';
    var cov = _coverageParts();

    var actCounts = _activityCounts();
    var actsChips = '';
    // The optimizer uses the closet's activity-pill markup and counts so the
    // two filter ribbons read as one control. Each activity chip carries its
    // OWN hue (--act-c from GearKit's ACT_BASE_COLORS); "All Activities" stays
    // green (the established active-all look).
    actsChips += '<button type="button" class="gc-chip' + (_activeAct === 'all' ? ' active' : '') + '" data-gop-act="all" style="--act-c:#10b981">' + _t('panel.gearOptimizer.allActivities', 'All Activities') + ' <span class="gc-chip-cnt">' + actCounts.total + '</span></button>';
    // A single 'any' pseudo-activity is NOT a filter, so it is not offered as
    // one. Both producers of it - the Activities Customisation plugin disabled,
    // and a category whose engine profile has no activity axis - collapse
    // _activityAxis to exactly [{key:'any'}] and _refresh already forces
    // _activeAct back to 'all' for either, so the chip could never be selected:
    // it sat beside "All" offering a control that changes nothing. "All" is
    // also the only chip that then remains, and it is the active one. This is
    // the contract the engine's activity axis already states for this category
    // ("no activity chips") — the gate is read, not restated.
    // Gated on the PLUGIN only. The category's engine axis decides the MATRIX
    // geometry (how many rows), not whether the user may filter: an imported
    // headlamp rated for hiking and a bottle rated for cycling are both real
    // answers on Essentials, so the filter has to be able to say so.
    // Gated on the PLUGIN, plus the engine axis for a category that RENDERS that
    // axis. A kit category (Other / Cook & Hydration / Essentials / Companion /
    // Shelter) draws a role list and never a matrix, so its engine axis is not a
    // control the user can affect — the ribbon was empty there and those tabs
    // showed "All Activities" alone, which is the reported bug (2026-11-23). A
    // matrix category (Sleep) keeps the axis gate: its rows ARE the axis, so a
    // filter that adds none would be a control that changes nothing.
    // THE RIBBON IS THE USER'S FILTER, SO IT IS OFFERED WHENEVER THE PLUGIN IS
    // ON (user report 2026-12-13: "I cannot select the running pill anymore, if
    // I'm in the sleep category … it happens with other categories too"). This
    // used to answer with `_activeAct` where it meant the CATEGORY, and the
    // rebuild in `_buildHtml` forced `_activeAct` back to 'all' for every
    // category whose engine axis does not vary by activity (Sleep, Other, …).
    // A click set Running and the next paint took it away, so the pill read as
    // dead. The engine axis still decides the MATRIX geometry; it no longer
    // decides whether the reader may filter the rows by activity.
    var actAxisTrivial = !_activitiesPluginEnabled();
    // ONLY CANONICAL ACTIVITIES GET A CHIP. The engine's vocabulary recognises
    // more words than the app OFFERS as activities (it maps 'mountaineering' →
    // climbing and 'wild-camping' → camping for its own axis), and the ribbon
    // was built from whatever tags stored rows happened to carry — so Camping
    // and Climbing appeared with a placeholder 📍 after a CSV import (user
    // report 2026-11-22: "it is showing made up activities … we have our
    // canonical activities"). The ribbon is the canonical display order
    // (`GearKit.ACT_DISPLAY_ORDER` — Walking, Hiking, Cycling, Running), and a
    // stored filter that no chip offers falls back to All Activities instead of
    // filtering the matrix with a control nobody can see or clear.
    var _gopActChipOrder = (GK && Array.isArray(GK.ACT_DISPLAY_ORDER) && GK.ACT_DISPLAY_ORDER.length)
      ? GK.ACT_DISPLAY_ORDER.slice()
      : ['walk', 'hiking', 'cycling', 'running'];
    var _actsForChips = [];
    if (!actAxisTrivial) {
      for (var _gao = 0; _gao < _gopActChipOrder.length; _gao++) {
        _actsForChips.push(_canonicalActEntry(_gopActChipOrder[_gao]));
      }
      if (_activeAct !== 'all') {
        var _gopActKept = false;
        for (var _gak = 0; _gak < _actsForChips.length; _gak++) {
          if (_actsForChips[_gak] && _actsForChips[_gak].key === _activeAct) { _gopActKept = true; break; }
        }
        if (!_gopActKept) { _activeAct = 'all'; filtered = false; }
      }
    }
    for (var a = 0; !actAxisTrivial && a < _actsForChips.length; a++) {
      var ar = _actsForChips[a];
      var arStyle = ar.color ? ' style="--act-c:' + _escAttr(ar.color) + '"' : '';
      var _actLabelKey = { walk: 'route.activity.walking', hiking: 'route.activity.hiking', cycling: 'route.activity.cycling', running: 'route.activity.running' }[ar.key];
      var _actLabel = _actLabelKey ? _t(_actLabelKey, ar.label) : ar.label;
      actsChips += '<button type="button" class="gc-chip' + (_activeAct === ar.key ? ' active' : '') + '" data-gop-act="' + _escAttr(ar.key) + '"' + arStyle + '>' + ar.icon + ' ' + _esc(_actLabel) + ' <span class="gc-chip-cnt">' + (actCounts.buckets[ar.key] || 0) + '</span></button>';
    }

    // The three modes are ONE control: a real segmented switch in the hero.
    // The container keeps #gop-mode-switch and the selected button keeps
    // #gop-mode-now — the ids the panel's state readers already use — and the
    // ⋯ popover no longer carries a second copy of the same choice. The hero
    // used to state the mode in a chip that rotated on tap beside that copy
    // (user request: merge them). _softRefreshAll rebuilds it after a pick.
    var modeButtonsHtml = '';
    var modeOptions = [
      // Named for what the mode SHOWS — the user's own pack — not for the
      // algorithm word it used to carry (user request: "rename this to 'Your
      // Pack'"). The internal mode key stays 'manual': it is persisted state.
      { key: 'manual', icon: _gopSvg('hand','🖐️'), label: _t('panel.gearOptimizer.modeManual', 'Your Pack') },
      { key: 'recommended', icon: _gopSvg('sparkles','✨'), label: _t('panel.gearOptimizer.modeRecommended', 'Best fit') },
      { key: 'ultralight', icon: _gopSvg('feather','🪶'), label: _t('panel.gearOptimizer.modeUltralight', 'Ultralight') },
    ];
    for (var mo = 0; mo < modeOptions.length; mo++) {
      var modeOption = modeOptions[mo];
      var modeActive = _mode === modeOption.key;
      modeButtonsHtml += '<button type="button" class="gop-mode-btn gop-mode-now gop-mode-now--' + modeOption.key + (modeActive ? ' active' : '') + '"' +
        (modeActive ? ' id="gop-mode-now" aria-pressed="true"' : ' aria-pressed="false"') +
        ' data-mode="' + modeOption.key + '">' + modeOption.icon + ' ' + _esc(modeOption.label) + '</button>';
    }

    // Mode explanation banner — one note per mode (manual/recommended/ultralight),
    // dismissible forever via the ✕. Sits directly below the mode switch in the
    // hero (user request), not further down the panel. The any-temp relocation
    // is explained here.
    var modeNoteHtml = '';
    if (!_modeNoteDismissed && !_searchQ) {
      var noteTxt = _mode === 'recommended'
        ? '✨ <strong>' + _t('panel.gearOptimizer.modeRecommended', 'Best fit') + '</strong> ' + _t('panel.gearOptimizer.noteRecommended', '— auto-fills temperature gaps with comfortable, condition-appropriate suggestions; reuse is reserved for Ultralight.')
        : _mode === 'ultralight'
          ? '🪶 <strong>' + _t('panel.gearOptimizer.modeUltralight', 'Ultralight') + '</strong> ' + _t('panel.gearOptimizer.noteUltralight', '— one lightest pick per layer; any-temp items appear in every row, so the “Any temperature” group is hidden.')
          : '🖐️ <strong>' + _t('panel.gearOptimizer.modeManual', 'Your Pack') + '</strong> ' + _t('panel.gearOptimizer.noteManual', '— your closet only. No suggestions or reuse; every cell shows exactly what you own.');
      modeNoteHtml = '<div class="gop-mode-note" id="gop-mode-note">' + noteTxt +
        '<button type="button" class="gop-note-dismiss" id="gop-note-dismiss" title="' + _t('panel.gearOptimizer.noModeTips', 'Don’t show mode tips again') + '" aria-label="' + _t('panel.gearOptimizer.dismissModeTips', 'Dismiss mode tips') + '">✕</button></div>';
    }

    var viewControlsHtml = kit ? '' :
      '<div class="gop-segmented" id="gop-view-switch">' +
          '<button type="button" class="gop-segment' + (_viewMode === 'table' ? ' active' : '') + '" data-view="table" aria-pressed="' + (_viewMode === 'table') + '"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('grid','📋') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.viewFullMatrix', 'Full Matrix'))) + '</button>' +
        '<button type="button" class="gop-segment' + (_viewMode === 'compact' ? ' active' : '') + '" data-view="compact" aria-pressed="' + (_viewMode === 'compact') + '"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('ruler','📏') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.viewCompact', 'Compact Spans'))) + '</button>' +
      '</div>';

    // The feature is named ONE way everywhere (user request: "rename the Live
    // trip simulator to active trip simulator") — the cockpit title, the
    // toggle, the locked badge and the locked tooltip all read the same name,
    // so no surface states "Live Simulator" while another states "Active Trip
    // Simulator". The dictionary owns every one of them, EN and ES.
    // ONE control in EVERY mode (user request: "make it available for manual
    // mode too"): Manual used to render a 🔒 badge here. What makes it safe to
    // offer there is the shape exemption in `_simShapeFilters` — the scenario
    // can set the band, the weather and the trip style, but it cannot delete a
    // category or role from the user's own pack.
    var simControlHtml = '<button type="button" class="gop-sim-primary' + (_simEnabled ? ' active' : '') + '" id="gop-sim-toggle">' +
      '<span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('target','🎯') + '</span><span>' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.activeTripSim', 'Active Trip Simulator'))) + '</span>' +
      '<span class="gop-control-state">' + (_simEnabled ? _t('panel.gearOptimizer.on', 'ON') : _t('panel.gearOptimizer.off', 'OFF')) + '</span>' +
    '</button>';

    // View layout and the simulator live INSIDE the "View options" popover,
    // not in a visible toolbar (user request: the panel states a lot and the
    // chrome should stay clean; the discovery cost is accepted). The MODE
    // switch is the one exception: it moved into the hero, where the rotating
    // strategy chip used to state the same thing (user request: merge them), so
    // the popover now reads as two scenario controls plus the analysis tools.
    var scenarioSectionsHtml =
      (viewControlsHtml
        ? '<div class="gop-ov-section">' +
            '<div class="gop-ov-section-label">' + _t('panel.gearOptimizer.viewLayout', 'View Layout') + '</div>' +
            viewControlsHtml +
          '</div>'
        : '') +
      '<div class="gop-ov-section">' +
        '<div class="gop-ov-section-label">' + _t('panel.gearOptimizer.tripSim', 'Active Trip Simulation') + '</div>' +
        simControlHtml +
      '</div>';

    var overflowHtml = '<div class="gop-overflow-wrap" id="gop-overflow-wrap">' +
      '<button type="button" class="gop-overflow-btn" id="gop-overflow-btn" aria-expanded="false" title="' + _t('panel.gearOptimizer.viewOptions', 'View options') + '" aria-label="' + _t('panel.gearOptimizer.viewOptions', 'View options') + '">⋯</button>' +
      // role=group, not role=menu: the popover now holds grouped CONTROLS
      // (segmented switches + toggles), which are not menu items, and the
      // trigger therefore keeps aria-expanded as a plain disclosure rather
      // than promising a menu it no longer is.
      '<div class="gop-overflow-popover" id="gop-overflow-popover" role="group" aria-label="' + _escAttr(_t('panel.gearOptimizer.viewOptions', 'View options')) + '" hidden>' +
        '<div class="gop-overflow-title">' + _t('panel.gearOptimizer.viewOptions', 'View options') + '</div>' +
        scenarioSectionsHtml +
        // "Suggest gear I don't own" is RETIRED as a control, and always ON
        // (user request 2026-12-10: "hide this. and leave it always ON").
        // Catalogue advice is part of the optimizer's answer — turning it off
        // emptied columns the trip itself requires — so there is no preference
        // for this popover to hold. `_sugsFor` is the one seam it left behind.
        // Analysis tools share one intent: understand what the closet is
        // missing before changing the matrix.
        '<div class="gop-ov-section">' +
          '<div class="gop-ov-section-label">' + _t('panel.gearOptimizer.closetInsights', 'Closet Insights') + '</div>' +
          '<div class="gop-ov-row">' +
            '<button type="button" class="gop-ov-chk' + (_showGaps ? ' active' : '') + '" id="gop-gaps-toggle">' + ((window.UL_ICONS || {}).svgEye || '') + ' ' + _t('panel.gearOptimizer.showGaps', 'Show Gaps') + ' (' + (_showGaps ? _t('panel.gearOptimizer.on', 'ON') : _t('panel.gearOptimizer.off', 'OFF')) + ')</button>' +
          '</div>' +
          '<div class="gop-ov-row">' +
            '<button type="button" class="gop-ov-chk" id="gop-reco-action" title="' + _escAttr(_t('panel.gearOptimizer.recoTitle', 'Open the shared Trip Dialed Recommendations digest — coverage, gaps, duplicates & things to sell')) + '"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('chart','📊') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.closetRecs', 'Closet Recommendations'))) + '</button>' +
          '</div>' +
          // The reuse-anywhere switch is retired: reuse is now offered for
          // every layer unconditionally, so there is no preference left for a
          // control to hold (see the `reuse` contract above).
        '</div>' +
      '</div>' +
    '</div>';

    var html = '<div class="gop-hero-zone">' +
      '<div class="gop-hero panel-hero-tinted panel-hero-tint--red">' +
        '<div class="gop-hero-top">' +
          '<div class="gop-hero-brand">' +
            '<div class="gop-hero-ico" aria-hidden="true">' + _gopSvg('zap','⚡') + '</div>' +
            '<div class="gop-hero-title-group">' +
              '<div class="gop-hero-title">' + _t('panel.gearOptimizer.title', 'Gear Optimizer') + '</div>' +
              '<div class="gop-hero-subtitle">' + _t('panel.gearOptimizer.subtitle', 'Multi-season layering matrix &amp; adaptive gap solver') + '</div>' +
              // The mode switch itself, in the hero. Three toggle buttons in
              // one labelled group: the active one carries aria-pressed="true"
              // and #gop-mode-now, so the panel's state readers and a screen
              // reader agree about which list is in force. Real buttons —
              // Enter/Space already dispatch click, so there is no keydown
              // twin to double-fire.
              '<div class="gop-segmented gop-hero-segmented" id="gop-mode-switch" role="group" aria-label="' + _escAttr(_t('panel.gearOptimizer.optMode', 'Optimization Mode')) + '">' + modeButtonsHtml + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="gop-hero-actions">' +
            '<button type="button" class="gop-closet-switch" id="gop-closet-switch" title="' + _escAttr(_t('panel.gearOptimizer.openCloset', 'Open the Gear Closet')) + '"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('backpack','📦') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.closet', 'Closet'))) + '</button>' +
            overflowHtml +
          '</div>' +
        '</div>' +
        modeNoteHtml +
        '<div class="gop-hero-cov" id="gop-hero-cov"' + ((_searchQ || !_showGaps) ? ' hidden' : '') + '>' +
          // The WHOLE bar is one dialog trigger (user request: "if I click here …").
          // A real <button> so Enter/Space and the focus ring are the platform's,
          // not a keydown twin's; the heatstrip is its content, not a second
          // control.
          '<button type="button" class="gop-cov-btn" id="btn-coverage-details" aria-haspopup="dialog" aria-expanded="false" aria-controls="gop-coverage-details-modal" aria-label="' + _escAttr(_t('panel.gearOptimizer.coverageAria', 'View coverage details for {cat}').replace('{cat}', (CATS[_activeCat] && CATS[_activeCat].label) || _activeCat)) + '">' +
          '<span class="gop-cov-left">' +
            '<span class="gop-cov-bulb" aria-hidden="true">' + _gopSvg('bulb','💡') + '</span>' +
            '<span class="gop-cov-insight" id="gop-hero-next">' + cov.next + '</span>' +
          '</span>' +
          '<span class="gop-cov-heatstrip" id="gop-cov-heatstrip"' + (!cov.strip ? ' hidden' : '') + '>' + cov.strip + '</span>' +
          '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

    html += '<div class="gop-act-row">' +
      // The activity row is NOT matrix-only. Kit categories can carry activity-
      // rated rows too (Backpack's running belt), and switching tabs must not
      // make the filter disappear. A kit category with no engine activity axis
      // still renders the row, honestly, with All Activities alone.
      '<div class="gc-chips gc-chips--activity" id="gop-act-chips">' + actsChips + '</div>' +
      '<div class="gop-search-wrap">' +
        // The 🔍 lives in the dictionary value (the inline duplicate rendered
        // "🔍 🔍 Search gear…" — user report).
        '<input type="search" class="gop-search" id="gop-search" placeholder="' + _t('panel.gearOptimizer.searchPlaceholder', 'Search gear…') + '" aria-label="' + _t('panel.gearOptimizer.searchAria', 'Search gear') + '" value="' + _escAttr(_searchQ) + '" />' +
        '<button type="button" class="gop-search-clear" id="gop-search-clear" aria-label="' + _escAttr(_t('panel.gearOptimizer.clearSearch', 'Clear search')) + '" title="' + _escAttr(_t('panel.gearOptimizer.clearSearch', 'Clear search')) + '"' + (_searchQ ? '' : ' hidden') + '>' + _gopSvg('x','✕') + '</button>' +
      '</div>' +
      '<div class="gop-filter-wrap" id="gop-filter-wrap">' +
        '<button type="button" class="gop-filter-pill" id="gop-filter-pill" aria-haspopup="true" aria-expanded="false" title="' + _escAttr(_t('panel.gearOptimizer.quickFilters', 'Quick filters')) + '" aria-label="' + _escAttr(_t('panel.gearOptimizer.quickFilters', 'Quick filters')) + '"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('zap','⚡') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.filters', 'Filters'))) + '<span class="gop-filter-badge" id="gop-filter-badge"' + (_activeFilterCount() ? '' : ' hidden') + '>' +
          _activeFilterCount() + '</span></button>' +
        '<div class="gop-filter-menu" id="gop-filter-menu" role="group" aria-label="' + _t('panel.gearOptimizer.quickFilters', 'Quick filters') + '" hidden>' +
          '<div class="gop-filter-item' + (_activeFilters.lightweight ? ' active' : '') + '" data-filter="lightweight" role="checkbox" aria-checked="' + (_activeFilters.lightweight) + '" tabindex="0"><span class="gop-filter-name">🪶 ' + _t('panel.gearOptimizer.filterLightweight', 'Lightweight') + '</span>' + _gopThrHtml('lightMax', '≤', _t('panel.gearFilters.grams', 'g'), _t('panel.gearOptimizer.filterLightweight', 'Lightweight')) + '<span class="gop-filter-chk">' + (_activeFilters.lightweight ? '☑' : '◻') + '</span></div>' +
          '<div class="gop-filter-item' + (_activeFilters.heavy ? ' active' : '') + '" data-filter="heavy" role="checkbox" aria-checked="' + (_activeFilters.heavy) + '" tabindex="0"><span class="gop-filter-name">⚖️ ' + _t('panel.gearOptimizer.filterHeavy', 'Heavy') + '</span>' + _gopThrHtml('heavyMin', '>', _t('panel.gearFilters.grams', 'g'), _t('panel.gearOptimizer.filterHeavy', 'Heavy')) + '<span class="gop-filter-chk">' + (_activeFilters.heavy ? '☑' : '◻') + '</span></div>' +
          '<div class="gop-filter-item' + (_activeFilters.cold ? ' active' : '') + '" data-filter="cold" role="checkbox" aria-checked="' + (_activeFilters.cold) + '" tabindex="0"><span class="gop-filter-name">🥶 ' + _t('panel.gearOptimizer.filterCold', 'Cold-rated') + '</span>' + _gopThrHtml('coldMax', '≤', _t('panel.gearFilters.celsius', '°C'), _t('panel.gearOptimizer.filterCold', 'Cold-rated')) + '<span class="gop-filter-chk">' + (_activeFilters.cold ? '☑' : '◻') + '</span></div>' +
          '<div class="gop-filter-item' + (_activeFilters.weightless ? ' active' : '') + '" data-filter="weightless" role="checkbox" aria-checked="' + (_activeFilters.weightless) + '" tabindex="0"><span class="gop-filter-name"><span aria-hidden="true">' + _gopSvg('svgScale', '⚖️') + '</span><span>' + _t('panel.gearOptimizer.filterNoWeight', 'No weight') + '</span></span><span class="gop-filter-chk">' + (_activeFilters.weightless ? '☑' : '◻') + '</span></div>' +
        '</div>' +
      '</div>' +
    '</div>';

    // ONE warning banner, not two (user request): a search while the Live
    // Simulator filtered the matrix used to stack the top search-mode strip
    // (#gop-ctx-search) above this notice — two rows for one "the view is
    // narrowed" message. When the matrix is on screen (table view, non-kit)
    // AND this notice renders, the search sentence folds into its row ('·'
    // separated) and the top strip stays hidden — same copy, one row of
    // height. Each notice ALONE renders exactly where it always did; kit /
    // compact views keep the search strip (the notice lives inside the
    // hidden matrix wrap there, so folding would delete it outright). The
    // searchMode 🔍 belongs to the dictionary value — the markup must not
    // repeat it (same rule as the search placeholder: "🔍 🔍 Search gear…").
    var matrixOnScreen = !kit && _viewMode === 'table';
    var searchModeTxt = _t('panel.gearOptimizer.searchMode', '🔍 Search mode — showing matching items only; coverage summary hidden.');
    var simNoticeHtml = '';
    if (_simActive()) {
      var searchSeg = (_searchQ && matrixOnScreen) ? searchModeTxt + ' · ' : '';
      // PARKED (user: "hide this, it is not useful for now"). The row is not
      // rendered away: an active search folds its sentence INTO this element
      // (one banner instead of two), so with no search it now carries `hidden`
      // and takes no height, and the search state still finds it. The CSS rule
      // `.gop-sim-filter-notice[hidden]` exists because this block's own
      // `display:flex` would otherwise beat the attribute.
      //
      // This banner is INFORMATION ONLY — no CTA, and no second state. It
      // used to carry a "Show all bands" / "Filter to 17°C" button, but the
      // whole matrix (this banner included) renders inside `.sheet-full-only`,
      // so that control only had a hit box once the sheet was already
      // fullscreen — in the normal sheet it measured 0×0 and could not be
      // clicked at all (user report: "don't allow to click and see all
      // bands"). The matrix kept the single band it was filtered to, so the
      // honest sentence is the filtered one. The "Showing all 8 temperature
      // bands · Live Forecast: …" variant is gone with the flag that fed it:
      // an Active Trip Simulator filtering by a temperature range displays THAT band
      // (user request), and a stored `all_temps` value no longer resurrects
      // the 8-band view. Do NOT re-add a button here without also moving the
      // matrix out of the full-only pane.
      var simBandObj = _tempByKey(_bandForTemp(_simTemp));
      simNoticeHtml = '<div class="gop-sim-filter-notice"' + (searchSeg ? '' : ' hidden') + '>' +
        '<span>' + searchSeg + '🎯 ' + _t('panel.gearOptimizer.matrixFilteredTo', 'Matrix filtered to') + ' <strong>' + _esc((simBandObj && simBandObj.label) || _simTemp + '°C') + '</strong> ' + _t('panel.gearOptimizer.band', 'band') + ' (' + _simTemp + '°C ' + _t('panel.gearOptimizer.forecast', 'Forecast') + ')</span>' +
      '</div>';
    }
    var ultralightSavingsHtml = _ultralightSavingsHtml();
    var ctxSearchHidden = !_searchQ || (matrixOnScreen && simNoticeHtml !== '');
    html += '<div class="gop-ctx-search" id="gop-ctx-search"' + (ctxSearchHidden ? ' hidden' : '') + '>' + searchModeTxt + '</div>';

    html += '<div class="gop-cat-rail" id="gop-cat-rail">' + _catRailHtml() + '</div>';
    // This comparison is strategy status, not a matrix-only filter: keep it
    // visible in Compact and Kit layouts too, where the simulator band notice
    // itself is inside a hidden matrix wrapper.
    html += ultralightSavingsHtml;

    var activeViewHtml = '';
    if (_viewMode === 'compact') {
      activeViewHtml = '<div class="gop-matrix-wrap" id="gop-matrix-view" hidden>' + simNoticeHtml + '<table class="gop-matrix" id="gop-matrix"></table></div>' +
        '<div class="gop-compact" id="gop-compact-view">' + _compactHtml() + '</div>';
    } else {
      activeViewHtml = '<div class="gop-matrix-wrap" id="gop-matrix-view">' + simNoticeHtml + '<table class="gop-matrix" id="gop-matrix">' + _matrixHtml() + '</table></div>' +
        '<div class="gop-compact" id="gop-compact-view" hidden></div>';
    }
    // EMPTY VIEW. A search, a quick filter or an activity selection can leave
    // nothing to draw; the table then renders headers over empty cells and says
    // nothing, which reads as "this category is empty" rather than "this filter
    // matches nothing" (audit 2026-11-23). Kit lists are excluded: they advise
    // roles, so an empty closet is still an answer there.
    var emptyViewHtml = '';
    // A kit category whose matrix already draws catalog advice (Essentials with
    // an empty closet) is not "empty": it is the catalogue answering. Only a
    // matrix with nothing to draw gets the empty state.
    var kitCatEmpty = _isKit(_activeCat);
    if (!kitCatEmpty || activeViewHtml.indexOf('data-chip-') === -1) {
      var viewPool = _searchFiltered((CATS[_activeCat] || NO_ENTRY).items || []);
      if (!viewPool.length) {
        var narrowedView = _searchQ !== '' || _activeAct !== 'all'
          || _activeFilterCount() > 0;
        emptyViewHtml = '<div class="gop-empty" id="gop-empty-view" role="status">' +
          '<strong>' + _esc(narrowedView
            ? _t('panel.gearOptimizer.emptyFilteredTitle', 'No gear matches this view')
            : _t('panel.gearOptimizer.emptyCategoryTitle', 'This category has no gear yet')) + '</strong>' +
          (narrowedView
            ? '<button type="button" class="gop-empty-clear" id="gop-empty-clear">' + _t('panel.gearOptimizer.emptyClear', 'Clear filters') + '</button>'
            : '<span>' + _t('panel.gearOptimizer.emptyAddGear', 'Add gear from the Gear Closet to fill this category.') + '</span>') +
          '</div>';
      }
    }
    html += emptyViewHtml;
    html += activeViewHtml;

    // The simulator is a right-side drawer beside the matrix (user request:
    // move it to a right drawer that collapses, expands and auto-hides). The
    // drawer renders first in the DOM so narrow screens keep it above the
    // content; the desktop grid places it in the right column.
    var fullSimOn = _simEnabled;
    var sideDrawer = (typeof window !== 'undefined' && window.SideDrawer) ? window.SideDrawer : null;
    var fullLayoutCls = 'gop-layout ' + ((sideDrawer && typeof sideDrawer.layoutClass === 'function')
      ? sideDrawer.layoutClass({ open: fullSimOn, collapsed: _simCollapsed, autoHide: _simAutoHide })
      : 'td-side-drawer-layout'
        + (fullSimOn ? (_simCollapsed ? ' td-side-drawer-layout--collapsed' : ' td-side-drawer-layout--open') : ' td-side-drawer-layout--off')
        + ((_simAutoHide && fullSimOn) ? ' td-side-drawer-layout--autohide' : ''));
    html = '<div class="' + fullLayoutCls + '">' +
      _renderSimulatorDrawer() +
      '<div class="gop-main td-side-drawer-main">' + html + '</div>' +
      '</div>';

    html += _renderAnatomyModal();
    html += _renderPackSummaryModal();

    // Footer: explain only the badge meanings represented by the active view.
    // A compact card without a reuse chip must not advertise reuse, and a
    // matrix without suggestions must not advertise suggestions/not-in-closet.
    var legendHtml = _legendHtml(activeViewHtml);
    if (legendHtml) html += '<div class="gop-foot-note">' + legendHtml + '</div>';
    return html;
  }

  function _buildHtml(props) {
    _mapCloset();
    // Before anything reads the selection: a persisted category the current
    // trip does not carry must not drive the render.
    _ensureCatInShape();
    _ACTS = _activityAxis();
    // No activity axis (plugin off or activity-independent category) → a
    // stale saved activity must not filter the collapsed 'any' matrix down
    // to nothing.
    // Only the PLUGIN being off clears the choice: the chips are not offered
    // then, so a stored filter would be a control nobody can see or clear. A
    // category whose own axis does not vary by activity keeps the filter the
    // reader chose — the chips are still drawn there (see `actAxisTrivial`).
    if (!_activitiesPluginEnabled()) _activeAct = 'all';
    return '<div class="gop-root">' +
      '<div class="sheet-condensed">' + _condensedHtml() + '</div>' +
      '<div class="sheet-full-only">' + _fullHtml() + '</div>' +
      '</div>';
  }

  function _clearGearLibraryCache() {
    try {
      if (typeof window.AppCache !== 'undefined' && window.AppCache && typeof window.AppCache.clear === 'function') {
        window.AppCache.clear('getGearLibraryFull');
      }
    } catch (_) { }
  }

  function _persistItem(item, fields) {
    var origName = String(item.name || item.item || item.displayName || '').trim();
    var payload = {
      name: (fields && fields.name != null) ? fields.name : origName,
      brand: item.brand || '',
      category: item.category || '',
      subcategory: Array.isArray(item.subcategory) ? item.subcategory.join(';') : (item.subcategory || ''),
      description: item.description || item.desc || '',
      imageUrl: item.imageUrl || item.imgUrl || '',
      weight: (fields && fields.weight != null) ? fields.weight : (item.weight != null ? item.weight : 0),
      price: item.price || '',
      url: item.url || '',
      markedAsWeightType: item.markedAsWeightType != null ? item.markedAsWeightType : (item.isWorn ? 1 : (item.isConsumable ? 2 : 0)),
      quantity: item.quantity != null ? item.quantity : 1,
      unit: (fields && fields.unit != null) ? fields.unit : (item.unit || 'g'),
      tags: Array.isArray(item.tags) ? item.tags : [],
      bestForTemp: (fields && fields.bestForTemp != null) ? fields.bestForTemp : item.bestForTemp,
      bestForActivity: (fields && fields.bestForActivity != null) ? fields.bestForActivity : item.bestForActivity
    };
    var applyLocal = function () {
      if (Array.isArray(window.cachedGearItems)) {
        for (var i = 0; i < window.cachedGearItems.length; i++) {
          var it = window.cachedGearItems[i];
          if ((it.name || it.item || it.displayName) === origName) {
            it.name = payload.name;
            it.weight = payload.weight;
            it.unit = payload.unit;
            it.bestForTemp = payload.bestForTemp;
            it.bestForActivity = payload.bestForActivity;
          }
        }
      }
    };
    if (!window.API || typeof window.API.rpc !== 'function') {
      if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
        try { window.OfflineQueueService.enqueue('gear_item_edit', { origName: origName, payload: payload }); } catch (_) {}
      }
      applyLocal();
      _softRefreshAll();
      return;
    }
    window.API.rpc('editGearItemServer', origName, payload).then(function () {
      _clearGearLibraryCache();
      applyLocal();
      if (typeof window.globalShowToast === 'function' && !(fields && fields.silent)) {
        window.globalShowToast(_t('panel.gearOptimizer.toastUpdated', '✓ "{a}" updated in your Gear Closet.').replace('{a}', payload.name));
      }
      _softRefreshAll();
    }).catch(function (err) {
      if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
        try { window.OfflineQueueService.enqueue('gear_item_edit', { origName: origName, payload: payload }); } catch (_) {}
      }
      applyLocal();
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('✓ ' + _t('panel.gearOptimizer.toastSavedLocal', 'Saved locally (queued for reconnect):') + ' ' + ((err && err.message) || err));
      }
      _softRefreshAll();
    });
  }

  function _assignItemToCell(mapped, tempKey, actKey) {
    if (!mapped || !mapped.raw) return;
    var temps = _splitMulti(mapped.raw.bestForTemp).map(_normTempKey);
    var acts = _splitMulti(mapped.raw.bestForActivity).map(_normActivityId);
    if (temps.indexOf(tempKey) === -1) temps.push(tempKey);
    if (acts.indexOf(actKey) === -1) acts.push(actKey);
    var tempTokens = [];
    for (var i = 0; i < temps.length; i++) tempTokens.push(TEMP_TOKEN_BY_KEY[temps[i]] || temps[i]);
    var actTokens = [];
    for (var j = 0; j < acts.length; j++) actTokens.push(ACT_TOKEN_BY_KEY[acts[j]] || acts[j]);
    _persistItem(mapped.raw, { bestForTemp: tempTokens.join(';'), bestForActivity: actTokens.join(';') });
  }

  function _swapBestFor(cur, src) {
    var curT = cur.raw.bestForTemp, curA = cur.raw.bestForActivity;
    var srcT = src.raw.bestForTemp, srcA = src.raw.bestForActivity;
    _persistItem(src.raw, { bestForTemp: curT, bestForActivity: curA, silent: true });
    _persistItem(cur.raw, { bestForTemp: srcT, bestForActivity: srcA, silent: true });
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast(_t('panel.gearOptimizer.toastSwapped', '🔄 Swapped "{a}" and "{b}" conditions.').replace('{a}', src.name).replace('{b}', cur.name));
    }
  }

  function _deleteItemFromCloset(mapped) {
    if (!mapped || !mapped.raw) return;
    var name = mapped.name;
    var removeLocal = function () {
      if (Array.isArray(window.cachedGearItems)) {
        window.cachedGearItems = window.cachedGearItems.filter(function (it) {
          return (it.name || it.item || it.displayName) !== name;
        });
      }
    };
    var doDelete = function () {
      if (!window.API || typeof window.API.rpc !== 'function') {
        removeLocal();
        _softRefreshAll();
        return;
      }
      window.API.rpc('deleteGearItemServer', name).then(function () {
        removeLocal();
        _clearGearLibraryCache();
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t('panel.gearOptimizer.toastRemoved', '🗑️ "{a}" removed from your Gear Closet.').replace('{a}', name));
        }
        _softRefreshAll();
      }).catch(function (err) {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t('panel.gearOptimizer.toastRemoveFailed', 'Could not remove item:') + ' ' + ((err && err.message) || err), 'error');
        }
      });
    };
    if (typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: _t('panel.gearOptimizer.confirmRemoveTitle', 'Remove "{a}"?').replace('{a}', name),
        message: _t('panel.gearOptimizer.confirmRemoveMsg', 'This deletes the item from your Gear Closet — it will no longer appear in the pack list or the optimizer either.'),
        // Opt-in rich message — highlights the affected surface. Static
        // app text only (no user-controlled values interpolated here).
        messageHtml: _t('panel.gearOptimizer.confirmRemoveMsgHtml', 'This deletes the item from your <strong>Gear Closet</strong> — it will no longer appear in the pack list or the optimizer either.'),
        confirmLabel: _t('panel.gearOptimizer.remove', 'Remove'),
        cancelLabel: _t('panel.gearOptimizer.cancel', 'Cancel'),
        iconHtml: '🗑️',
        type: 'warning',
        onConfirm: doDelete
      });
    } else {
      doDelete();
    }
  }

  function _openEditItemModal(raw) {
    if (!raw) return;
    if (typeof window.globalShowEditGearModal !== 'function') {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.gearOptimizer.editorUnavailable', 'Gear editor unavailable right now.'), 'warning');
      }
      return;
    }
    // Pass the full closet item WITHOUT _forceCreate so the dialog opens in
    // "Edit Gear Item" mode (the same modal as Create New Gear Item, prefilled
    // with the item's data, saving back to the same item).
    window.globalShowEditGearModal(raw, function () {
      _clearGearLibraryCache();
      _refetchClosetAndRefresh();
    });
  }

  // Canonical taxonomy subcategory name for a layer column key (LAYER_COLS
  // maps taxonomy sub → layer key; reverse it so the create-dialog prefill
  // lands on the real subcategory row, e.g. 'socks' → 'Socks').
  //
  // A layer key can have more than one LAYER_COLS entry while a legacy value is
  // still accepted ('static' answers both 'Static' and the pre-rename 'Camp
  // Layer'), so the winner is the sub the TAXONOMY actually lists — never the
  // iteration order, which would let a legacy alias become the value a new
  // item is created with.
  function _taxonomySubFor(layerKey) {
    var cand = [];
    for (var k in LAYER_COLS) {
      if (Object.prototype.hasOwnProperty.call(LAYER_COLS, k) && LAYER_COLS[k].key === layerKey) cand.push(k);
    }
    if (!cand.length) return null;
    for (var i = 0; i < cand.length; i++) {
      for (var c = 0; c < TAXONOMY.ORDER.length; c++) {
        var meta = TAXONOMY.CATEGORIES[TAXONOMY.ORDER[c]];
        if (meta && meta.subs && meta.subs.indexOf(cand[i]) !== -1) return cand[i];
      }
    }
    return cand[0];
  }

  function _openNewItemFlow(catKey, tempKey, actKey, layerKey, extra, subHint) {
    if (typeof window.globalShowAddGearModalWithPrefilledItem !== 'function') {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.gearOptimizer.editorUnavailable', 'Gear editor unavailable right now.'), 'warning');
      }
      return;
    }
    var prefill = {
      category: catKey,
      bestForTemp: TEMP_TOKEN_BY_KEY[tempKey] || tempKey,
      bestForActivity: ACT_TOKEN_BY_KEY[actKey] || actKey
    };
    // Suggested-item prefill (a missing-cell suggestion's "Add to Closet"):
    // carry the recommendation's name + typical weight AND its full rated
    // temp/activity span, so the create dialog opens fully populated — the
    // user only reviews and saves. Slot-based "create anything" flows pass
    // no extra and keep the blank-name behavior.
    if (extra) {
      if (extra.name) prefill.name = extra.name;
      if (extra.weight) prefill.weight = extra.weight;
      if (extra.bestForTemp) prefill.bestForTemp = extra.bestForTemp;
      if (extra.bestForActivity) prefill.bestForActivity = extra.bestForActivity;
      // …and a PACK recommendation's capacity + comfort weight, so the dialog
      // opens on the Backpack Specs drawer with both figures already stated
      // (user request 2026-12-02). The dialog reads these three keys on a
      // prefill (`GearEditDialog` newItemData), which is why they travel as a
      // whitelist entry here rather than being dropped with the rest of `extra`.
      if (extra.isBackpack) prefill.isBackpack = true;
      if (extra.capacityL != null) prefill.capacityL = extra.capacityL;
      if (extra.comfortWeightG != null) prefill.comfortWeightG = extra.comfortWeightG;
    }
    // Prefill the layer column too (e.g. create a Socks item right from the
    // Socks column) — the dialog opens with category + subcategory + rated
    // conditions already set.
    // A column that names its own filing sub wins (the Head column creates a
    // Head item, not whichever sub the reverse lookup happens to reach first).
    // A create launched from a suggestion has no column, so its NAME answers
    // through the same taxonomy rule — a suggested buff prefills Neck, not
    // whichever accessory sub the reverse lookup reaches first.
    var sub = subHint
      || _filingSubFor({ name: extra && extra.name }, catKey, layerKey)
      || _taxonomySubFor(layerKey);
    if (sub) prefill.subcategory = sub;
    window.globalShowAddGearModalWithPrefilledItem(prefill, function () {
      _clearGearLibraryCache();
      _refetchClosetAndRefresh();
    });
  }

  // Best-effort create-dialog prefill from a SUGGEST entry: the suggested
  // name + its typical grams, plus the full rated temperature/activity span
  // converted to the dialog's token form and ';'-joined so EVERY matching
  // pill lights up (e.g. Trail Pants rated 12–15/15–18/>18 → all three).
  function _suggestPrefill(sug) {
    if (!sug) return {};
    var p = { name: sug.name, weight: parseFloat(String(sug.wt || '')) || 0 };
    if (sug.temp && sug.temp.length) {
      var t = [];
      for (var i = 0; i < sug.temp.length; i++) t.push(TEMP_TOKEN_BY_KEY[sug.temp[i]] || sug.temp[i]);
      p.bestForTemp = t.join(';');
    }
    if (sug.act && sug.act.length) p.bestForActivity = sug.act.join(';');
    // A PACK recommendation also states what it holds (liters + comfort load),
    // through the engine's one reader — see `GearKit.packSpecFor`. Without it
    // "Add to Closet" on a recommended pack opened the dialog with an empty
    // Capacity and an empty Comfort weight (user report 2026-12-02).
    var packSpec = (GK && typeof GK.packSpecFor === 'function') ? GK.packSpecFor(sug) : null;
    if (packSpec) {
      if (packSpec.isBackpack) p.isBackpack = true;
      if (packSpec.capacityL != null) p.capacityL = packSpec.capacityL;
      if (packSpec.comfortWeightG != null) p.comfortWeightG = packSpec.comfortWeightG;
    }
    return p;
  }

  function _findMappedById(id) {
    var items = CATS[_activeCat].items;
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    return null;
  }

  function _refetchClosetAndRefresh() {
    if (!window.API || typeof window.API.rpc !== 'function') { _softRefreshAll(); return; }
    // The mutation epoch, captured before the request: a closet mutation that
    // lands while this is in flight makes the answer stale, and applying it put
    // deleted items straight back (gearClosetStore's epoch note has the whole
    // sequence). The write also goes through the store now rather than poking
    // `window.cachedGearItems` — that raw assignment was a SECOND owner of the
    // closet's global, which is the exact class the store exists to remove.
    var closetToken = (window.gearClosetStore && typeof window.gearClosetStore.mutationToken === 'function')
      ? window.gearClosetStore.mutationToken() : null;
    window.API.rpc('getGearLibraryFull').then(function (data) {
      if (Array.isArray(data)) {
        if (closetToken !== null && window.gearClosetStore &&
            typeof window.gearClosetStore.isTokenCurrent === 'function' &&
            !window.gearClosetStore.isTokenCurrent(closetToken)) {
          _softRefreshAll();
          return;
        }
        if (window.gearClosetStore && typeof window.gearClosetStore.write === 'function') {
          window.gearClosetStore.write(data);
        } else {
          try { window.cachedGearItems = data; } catch (_) { }
        }
      }
      _softRefreshAll();
    }).catch(function () { _softRefreshAll(); });
  }

  function _popEl() {
    if (!_mountedSlot || !_mountedSlot.querySelector) return null;
    return _mountedSlot.querySelector('.gop-chip-pop');
  }

  function _chipPopPos(pop, chip) {
    if (!chip || typeof chip.getBoundingClientRect !== 'function') return;
    var r = chip.getBoundingClientRect();
    var w = pop.offsetWidth || 272;
    var h = pop.offsetHeight || 240;
    var vw = (window.innerWidth || 1200);
    var vh = (window.innerHeight || 800);
    var left = Math.max(8, Math.min(r.left, vw - w - 8));
    var top = r.bottom + 8;
    if (top + h > vh - 8) top = Math.max(8, r.top - h - 8);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }

  function _chipPopFind() {
    var cat = CATS[_activeCat];
    if (!cat) return null;
    if (_chipPopItem && _chipPopItem.id) {
      for (var i = 0; i < cat.items.length; i++) if (cat.items[i].id === _chipPopItem.id) return cat.items[i];
      return null;
    }
    if (_chipPopItem && _chipPopItem.sug) {
      var sugs = SUGGEST[_activeCat] || [];
      for (var j = 0; j < sugs.length; j++) if (sugs[j].name === _chipPopItem.sug) return sugs[j];
      return null;
    }
    return null;
  }

  // ── Counts-As for the item popover's type badge ────────────────────────
  // (user: "we need to add if the item is worn, carry or consumable type").
  // ONE answer, asked in the order the pack asks it:
  //   1. the canonical ITEM-ONLY classifier in the services layer
  //      (`GearLogicCore.itemCountsAs`) — reached through its window bridge,
  //      because this panel is a classic include that cannot import;
  //   2. GearKit's own role vocabulary — `consumedRoleByName` /
  //      `wornRoleByName`, the SAME two predicates the pack's layer+name
  //      heuristic delegates to, so the two surfaces share one set of words;
  //   3. Carry — a row that states nothing and reads as nothing is carried.
  // The pack's stored per-row override (`td_gear_worn_state`) is deliberately
  // NOT read: that key belongs to GearPackCore alone
  // (`npm run audit:gear-storage-ownership`), and this popover describes the
  // CLOSET item, not a packed checklist row.
  var COUNTS_AS_BADGE = {
    carry: { k: 'panel.gearOptimizer.countsAsCarry', fb: 'Carry', ico: '&#127890;', color: '#38bdf8' },
    worn: { k: 'panel.gearOptimizer.countsAsWorn', fb: 'Worn', ico: '&#128085;', color: '#fbbf24' },
    consumable: { k: 'panel.gearOptimizer.countsAsConsumable', fb: 'Consumable', ico: '&#127861;', color: '#34d399' }
  };

  function _countsAsWord(it) {
    var raw = (it && it.raw) || null;
    var name = String((it && it.name) || (raw && raw.name) || '');
    try {
      var GLC = (typeof window !== 'undefined') ? window.GearLogicCore : null;
      var probe = (raw || it) || {}; /* documented `) || {}` call-result guard */
      var said = (GLC && typeof GLC.itemCountsAs === 'function') ? GLC.itemCountsAs(probe) : '';
      if (said === 'worn' || said === 'consumable' || said === 'carry') return said;
    } catch (_) { /* no services bridge → vocabulary below */ }
    try {
      var gk = (typeof window !== 'undefined') ? window.GearKit : null;
      if (gk && typeof gk.consumedRoleByName === 'function' && gk.consumedRoleByName(name)) return 'consumable';
      if (gk && typeof gk.wornRoleByName === 'function' && gk.wornRoleByName(name)) return 'worn';
    } catch (_) { /* no vocabulary bridge → carry */ }
    return 'carry';
  }

  /** The Counts-As badge — icon + word, tinted like the category badge. */
  function _countsAsBadge(it) {
    var meta = COUNTS_AS_BADGE[_countsAsWord(it)] || COUNTS_AS_BADGE.carry;
    var word = _t(meta.k, meta.fb);
    return '<span class="gid-badge gid-badge-type" style="color:' + meta.color + ';background:'
      + _hexA(meta.color, 0.12) + ';border-color:' + _hexA(meta.color, 0.35) + ';" title="'
      + _esc(word) + '">' + meta.ico + ' ' + _esc(word) + '</span>';
  }

  function _chipPopRenderMain(pop) {
    var cat = CATS[_activeCat];
    var cur = _chipPopFind();
    if (!cur) { _chipPopClose(); return; }
    var isSug = !cur.raw;
    var name = cur.name;
    // The photo well carries the ITEM'S OWN visual, through the SAME seam the
    // matrix chips use (`_itemVisual`): the saved photo when the closet has
    // one, else the emoji detected for the item, else the layer icon, else the
    // category icon. It used to be the bare layer/category glyph, so a closet
    // item WITH a photo opened its popover showing a generic layer emoji while
    // the chip beside it showed the real photo — the same item wore two faces
    // in one view (user report: "item detail is not loading the image (or
    // emoji) of the item if available").
    var visual = _itemVisual(cur, cat.icon);
    // Taxonomy badges (user: "the ACTIVE could be a badge with an icon
    // (subcategory) we need the category (clothing) as well before the
    // active"): category icon + label in the canonical category color, then
    // the subcategory icon + label. The sub no longer renders as a dh-tag
    // chip in the tags row (it would repeat the badge — the same dedupe the
    // pack's popover does).
    var catMeta = TAXONOMY.CATEGORIES[_activeCat] || { label: _activeCat, icon: '📦', color: '#94a3b8' };
    var subCol = _layerCol(_activeCat, cur.layer);
    var subLbl = subCol ? subCol.label : (_layerLabel(_activeCat, cur.layer) || '');
    var subIco = subCol ? (subCol.ico || '') : '';
    var catClr = catMeta.color || '#94a3b8';
    var catBadge = '<span class="gid-badge gid-badge-cat" style="color:' + catClr + ';background:' + _hexA(catClr, 0.12) + ';border-color:' + _hexA(catClr, 0.35) + ';">' + _taxCatIco(_activeCat, catMeta.icon || '📦') + ' ' + _esc(catMeta.label || _activeCat) + '</span>';
    var subBadge = subLbl ? '<span class="gid-badge gid-badge-sub">' + _taxSubIco(_activeCat, subLbl, subIco || '📦') + ' ' + _esc(subLbl) + '</span>' : '';
    // Third badge: what the item COUNTS AS (worn · carry · consumable) — the
    // request that came with the popover markup itself.
    var typeBadge = _countsAsBadge(cur);
    var taxHtml = '<div class="gid-tax">' + catBadge + subBadge + typeBadge + '</div>';
    // The cell-hover dialog is the SAME dialog the Gear Pack shows on row
    // hover (user request: "make this shareable") — shared body markup +
    // styles from window.GearItemDetail. Tier badges use the pack's
    // gp-badge classes (unified palette: MUST red, rec yellow, NOT IN CLOSET
    // purple, any blue); the dh-tags row carries the item's real tags (like
    // the pack) or the Recommendation chip. The ❄️ cold-relevant badge was
    // removed (user: "we don't use it") — cold relevance reads from the
    // chip temp-bar gradient instead.
    var badgeHtml = '';
    var chips = [];
    if (isSug) {
      // Badges carry the same icon vocabulary as the matrix chips (user:
      // "RECOMMENDED — suggested and similar should have their icon"): ⚠
      // RECOMMENDED, ✦ OPTIONAL, drawn closet ✕ NOT IN CLOSET. The two tier
      // words are the engine's, and the badge shows the tier it is in.
      badgeHtml += (cur.required || cur.recommended)
        ? '<span class="gp-badge gp-badge-must">&#9888; ' + _t('panel.gearOptimizer.recSuggested', 'RECOMMENDED') + '</span>'
        : '<span class="gp-badge gp-badge-rec">&#10022; ' + _t('panel.gearOptimizer.recSuggested', 'RECOMMENDED') + '</span>';
      // Suggestions are by definition not in the closet — first-class purple
      // badge (same as the pack's missing rows).
      badgeHtml += '<span class="gp-badge gp-badge-missing"><span class="gop-b-miss-ico" aria-hidden="true"></span> ' + _t('panel.gearOptimizer.notInCloset', 'NOT IN CLOSET') + '</span>';
    } else {
      // NO blue "any" badge here (user: "remove the first any — duplicated
      // data") — the wildcard already reads from the dh-temp chip ("Any
      // temp") and the ✨ Any activity chip below; a third badge repeated it.
      // Real item tags as dh-tag chips (same as the pack's popover); the
      // subcategory reads from the taxonomy badge in the meta, so it is NOT
      // repeated here (same dedupe the pack's popover does).
      var rawTags = cur.raw && cur.raw.tags;
      if (rawTags) {
        var tArr = Array.isArray(rawTags) ? rawTags : String(rawTags).split(/[,;]/);
        for (var ti = 0; ti < tArr.length && ti < 4; ti++) {
          var tVal = String(tArr[ti] || '').trim();
          if (tVal) chips.push('<span class="dh-tag">' + _esc(tVal) + '</span>');
        }
      }
    }
    var tagsHtml = chips.join('');
    // Meta: taxonomy badges first, then a fill-width row with the weight
    // right-aligned in a bigger display font (user: "all the details text
    // seem to be shown to the left, leaving a lot of empty space to the
    // right — maybe the weight could be on the right and in a bigger text
    // font"), then the closet status badge.
    //
    // THE BRAND IS PART OF WHAT THE ITEM IS (user request 2026-12-13: "include
    // the brand"). It reads as the quiet caption row the Gear Pack's popover
    // already draws (same `.gid-meta-row--plain` + tag mark), directly under
    // the taxonomy badges — so one closet item describes itself the same way on
    // both surfaces. A suggestion has no brand of its own yet, so it is drawn
    // only for a closet row, and an item with no brand draws nothing.
    var brandHtml = (cur.raw && cur.raw.brand)
      ? '<div class="gid-meta-row gid-meta-row--plain gid-brand"><span class="gid-meta-left">'
        + _gopSvg('tag', '&#127991;') + ' ' + _esc(String(cur.raw.brand)) + '</span></div>'
      : '';
    var metaHtml = taxHtml + brandHtml;
    if (isSug) {
      // Purple NOT-IN-CLOSET marker — same signal the pack's missing rows
      // carry, so the popover's missing status reads at a glance.
      metaHtml += '<div class="gid-meta-row">' +
        '<span class="gid-meta-left gop-mcp-meta-missing">' + _t('panel.gearOptimizer.addToUseIt', 'Not in your closet — add it to use it') + '</span>' +
        (cur.wt ? '<span class="gid-wt">' + _esc(cur.wt) + '</span>' : '') +
        '</div>';
    } else {
      var actChips = _actBadgeChips(cur.act);
      var leftHtml = actChips ? '<span class="gid-meta-left"><span class="gop-dp-actchips">' + actChips + '</span></span>' : '';
      var wtHtml = cur.wt ? '<span class="gid-wt">' + _esc(cur.wt) + '</span>' : '';
      if (leftHtml || wtHtml) metaHtml += '<div class="gid-meta-row">' + leftHtml + wtHtml + '</div>';
      // In-your-closet badge (user): green with the CSS-drawn wardrobe ✓ —
      // the mirror of the purple NOT-IN-CLOSET wardrobe ✕.
      metaHtml += '<span class="gid-closet"><span class="gid-closet-ico" aria-hidden="true"></span> ' + _t('panel.gearOptimizer.inYourCloset', 'In your closet') + '</span>';
    }
    // A PACK states what it HOLDS, in the same dialog the Gear Pack shows:
    // capacity (liters) and comfort load (kg) sit under the weight row, read
    // from the engine's one owner (`GearKit.packSpecFor`) — the item's own
    // closet fields when it has them, the catalogue row otherwise, so a
    // suggestion and the same item once owned describe themselves identically
    // (user request 2026-12-02: "include the capacity and confort weight if
    // PACK"). A non-pack gets no block at all.
    var specHtml = '';
    if (GK && typeof GK.packSpecFor === 'function') {
      var packSpec = null;
      try { packSpec = GK.packSpecFor(cur.raw || { name: name }); } catch (_) { packSpec = null; }
      if (packSpec) {
        var specCells = '';
        if (packSpec.capacityL != null) {
          specCells += '<div class="gid-spec-cell">' +
            '<span class="gid-spec-lbl"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('backpack', '🎒') + '</span> ' + _esc(_t('panel.gearCloset.capacityLabel', 'Capacity')) + '</span>' +
            '<span class="gid-spec-val">' + _esc(String(packSpec.capacityL)) + '<span class="gid-spec-unit"> L</span></span>' +
            '</div>';
        }
        if (packSpec.comfortWeightG != null && Number(packSpec.comfortWeightG) > 0) {
          var comfortKg = Math.round((Number(packSpec.comfortWeightG) / 1000) * 10) / 10;
          specCells += '<div class="gid-spec-cell">' +
            '<span class="gid-spec-lbl"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('scale', '🏋️') + '</span> ' + _esc(_t('gear.edit.comfortWeight', 'Comfort weight')) + '</span>' +
            '<span class="gid-spec-val">' + _esc(String(comfortKg)) + '<span class="gid-spec-unit"> kg</span></span>' +
            '</div>';
        }
        if (specCells) specHtml = '<div class="gid-spec">' + specCells + '</div>';
      }
    }
    // Swap is a Full Matrix power action — the compact/condensed view is a
    // glanceable packing surface and must NOT open the Swap Item dialog
    // (user request). Edit/Remove stay available in both views. Buttons use
    // the shared pack-style classes (dla/.swap/.edit/.unpin/.add) so the
    // dialog looks identical; data-pop-action keeps the existing delegation.
    var actions = isSug
      ? '<button type="button" class="add gp-dpa gp-dpa-add" data-pop-action="add"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('box','🛒') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.addToCloset', 'Add to Closet'))) + '</button>'
      : '<button type="button" class="edit gp-dpa gp-dpa-edit" data-pop-action="edit"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('edit','✏️') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.edit', 'Edit'))) + '</button>' +
        '<button type="button" class="unpin gp-dpa gp-dpa-remove" data-pop-action="remove"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('x','✕') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.remove', 'Remove'))) + '</button>';
    // Full Details opens the item's full Gear Item dialog — the pack's
    // popover carries the same button; here it reuses the Edit flow.
    var fullHtml = isSug ? '' : '<button type="button" class="dh-detail-btn" data-pop-action="full"><span class="gop-ui-ico" aria-hidden="true">' + _gopSvg('list','📋') + '</span> ' + _esc(_gopStripLeadEmoji(_t('panel.gearOptimizer.fullDetails', 'Full Details'))) + '</button>';
    var closeHtml = '<button type="button" class="dh-close gp-dp-close" data-pop-action="close" aria-label="' + _escAttr(_t('panel.gearOptimizer.close', 'Close')) + '">' + _gopSvg('x','✕') + '</button>';
    var body = (typeof window !== 'undefined' && window.GearItemDetail && typeof window.GearItemDetail.render === 'function')
      ? window.GearItemDetail.render({
          name: name,
          badgeHtml: badgeHtml,
          closeHtml: closeHtml,
          photoHtml: visual,
          url: cur.raw ? (cur.raw.url || cur.raw.imgUrl || '') : '',
          tagsHtml: tagsHtml,
          tempHtml: _tempChipHtml(isSug ? ['any'] : cur.temp),
          metaHtml: metaHtml,
          specHtml: specHtml,
          fullHtml: fullHtml,
          actionsHtml: actions,
        })
      : // Fallback (shared module absent — test sandbox): compact summary.
        '<div class="gop-mcp-head">' +
          '<span class="gop-mcp-title"><span class="gop-mcp-ico">' + visual + '</span><span class="gop-mcp-name">' + _esc(name) + '</span></span>' +
          closeHtml +
        '</div>' +
        '<div class="gop-mcp-tags">' + badgeHtml + '</div>' +
        '<div class="gop-mcp-meta">' + metaHtml.replace(/<br>/g, ' ') + '</div>' +
        (specHtml ? '<div class="gop-mcp-spec">' + specHtml + '</div>' : '') +
        (fullHtml ? '<div class="gop-mcp-full">' + fullHtml + '</div>' : '') +
        '<div class="gop-mcp-actions">' + actions + '</div>';
    pop.innerHTML = body;
    _chipPopBind(pop);
  }

  // ═══ Swap Item dialog — modal overlay with closet alternatives ══════════
  // Swap Item drawer — SHARED Gear Picker (GearSwapDialog.mjs, user: "we
  // want class=gp-swap-overlay gp-swap-overlay--modal instead"). The SAME
  // drawer the Gear Pack shows on row swap, always modal. The drawer markup
  // + CSS come from the shared module (single source of truth); the
  // optimizer fills the dynamic cells (compare cards, context pill, tbody
  // rows) and binds its own interactions. Picking a same-layer closet
  // alternative + Replace exchanges the two items' RATED CONDITIONS
  // (bestForTemp / bestForActivity) via _swapBestFor — both stay in the
  // closet, nothing is lost. The legacy Logic Tuner bridge is retired.
  var _gpSwapCur = null;      // mapped item being swapped
  var _gpSwapQ = '';          // drawer search query
  var _gpSwapSort = 'weight'; // 'name' | 'category' | 'weight' | 'delta'
  var _gpSwapSortAsc = true;
  var _gpSwapPicked = null;   // mapped picked alternative
  var _gpSwapOv = null;       // the gp-swap-overlay element

  function _gpSwapOverlay() {
    if (!_mountedSlot || !_mountedSlot.querySelector) return null;
    return _mountedSlot.querySelector('.gp-swap-overlay') || null;
  }

  // Create the shared drawer overlay once (static shell + events). Always
  // modal: the optimizer is a full panel, not a card, so the drawer is
  // created with the --modal class (position:fixed viewport overlay) and
  // never teleported.
  function _ensureGpSwapDrawer(slot) {
    if (!slot || typeof document === 'undefined') return null;
    var existing = _gpSwapOverlay();
    if (existing) return existing;
    if (typeof window === 'undefined' || !window.GearSwapDialog || typeof window.GearSwapDialog.shell !== 'function') return null;
    var ov = document.createElement('div');
    ov.innerHTML = window.GearSwapDialog.shell({ chips: false });
    var root = ov.children && ov.children[0] ? ov.children[0] : ov;
    if (root.classList) root.classList.add('gp-swap-overlay--modal');
    _gpSwapOv = root;
    slot.appendChild(root);
    _gpSwapBindStatic(root);
    return root;
  }

  function _gpSwapFind(ov, sel) {
    return ov && ov.querySelector ? ov.querySelector(sel) : null;
  }

  // Static drawer controls bound ONCE at creation (close/backdrop/cancel/
  // apply/search/clear/magic/sort) — per-open row bindings live in
  // _gpSwapRenderRows. Mirrors the pack's drawer wiring.
  function _gpSwapBindStatic(ov) {
    if (!ov) return;
    var closeBtn = _gpSwapFind(ov, '[data-gp-swap-close]');
    if (closeBtn) {
      closeBtn.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        _closeGpSwapDrawer();
      });
    }
    var cancelBtn = _gpSwapFind(ov, '[data-gp-cancel]');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        _closeGpSwapDrawer();
      });
    }
    if (typeof ov.addEventListener === 'function') {
      ov.addEventListener('click', function (e) {
        if (e && e.target === ov) _closeGpSwapDrawer();
      });
    }
    var applyBtn = _gpSwapFind(ov, '[data-gp-apply]');
    if (applyBtn) {
      applyBtn.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        _gpSwapApply();
      });
    }
    var searchInp = _gpSwapFind(ov, '[data-gp-search]');
    if (searchInp) {
      searchInp.addEventListener('input', function () {
        _gpSwapQ = String(searchInp.value || '');
        var clearBtn = _gpSwapFind(ov, '[data-gp-clear]');
        if (clearBtn) clearBtn.hidden = !_gpSwapQ;
        _gpSwapRenderRows(ov);
      });
    }
    var clearBtn2 = _gpSwapFind(ov, '[data-gp-clear]');
    if (clearBtn2) {
      clearBtn2.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        _gpSwapQ = '';
        var sInp = _gpSwapFind(ov, '[data-gp-search]');
        if (sInp) { sInp.value = ''; if (sInp.focus) { try { sInp.focus(); } catch (_) {} } }
        clearBtn2.hidden = true;
        _gpSwapRenderRows(ov);
      });
    }
    var magicBtn = _gpSwapFind(ov, '[data-gp-magic]');
    if (magicBtn) {
      magicBtn.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        var list = _gpSwapVisibleList();
        var lt = _lightestOf(list);
        if (lt) {
          _gpSwapPicked = lt;
          _gpSwapUpdateSelected(ov);
          _gpSwapRenderRows(ov);
        }
      });
    }
    // Empty state "Add new gear item" → the GEAR CLOSET create dialog
    // (canonical create surface), prefilled with the swapped item's
    // category. The drawer stays open; after save the closet is re-mapped so
    // the fresh item appears in the candidates and can be picked (pack
    // parity — the button was dead markup before).
    var addItemBtn = _gpSwapFind(ov, '[data-gp-add-item]');
    if (addItemBtn) {
      addItemBtn.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        var cat = (_gpSwapCur && _gpSwapCur.raw && _gpSwapCur.raw.category) || '';
        function _afterCreate() {
          var ovA = _gpSwapOverlay();
          if (!ovA) return;
          _mapCloset();
          _gpSwapQ = '';
          var sInpA = _gpSwapFind(ovA, '[data-gp-search]');
          if (sInpA) sInpA.value = '';
          var clrA = _gpSwapFind(ovA, '[data-gp-clear]');
          if (clrA) clrA.hidden = true;
          _gpSwapRenderRows(ovA);
        }
        if (typeof window.globalShowAddGearModalWithPrefilledCategory === 'function') {
          window.globalShowAddGearModalWithPrefilledCategory(cat, _afterCreate);
        } else if (typeof window.globalShowAddGearModal === 'function') {
          window.globalShowAddGearModal(_afterCreate);
        }
      });
    }
    if (ov.querySelectorAll) {
      var sorts = ov.querySelectorAll('[data-gp-sort]');
      for (var i = 0; i < sorts.length; i++) {
        (function (btn) {
          btn.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            var fld = btn.getAttribute('data-gp-sort');
            if (_gpSwapSort === fld) _gpSwapSortAsc = !_gpSwapSortAsc;
            else { _gpSwapSort = fld; _gpSwapSortAsc = fld === 'delta'; }
            _gpSwapRenderSortIndicators(ov);
            _gpSwapRenderRows(ov);
          });
        })(sorts[i]);
      }
    }
  }

  function _gpSwapRenderSortIndicators(ov) {
    if (!ov || !ov.querySelectorAll) return;
    var sBtns = ov.querySelectorAll('[data-gp-sort]');
    for (var i = 0; i < sBtns.length; i++) {
      var ind = sBtns[i].querySelector ? sBtns[i].querySelector('.gp-sort-ind') : null;
      if (ind) ind.textContent = (sBtns[i].getAttribute('data-gp-sort') === _gpSwapSort)
        ? (_gpSwapSortAsc ? '\u2191' : '\u2193') : '\u21C5';
    }
  }

  // Same-layer closet candidates (exclude the swapped item), filtered by the
  // drawer search query, sorted by the active column. Weight = _wtG grams;
  // delta = weight difference vs the current item.
  function _gpSwapVisibleList() {
    var cat = CATS[_activeCat];
    if (!cat || !_gpSwapCur) return [];
    var source = cat.items || [];
    var q = _gpSwapQ.toLowerCase().trim();
    var out = [];
    for (var i = 0; i < source.length; i++) {
      var m = source[i];
      if (m.layer !== _gpSwapCur.layer || m.id === _gpSwapCur.id) continue;
      if (q && _foldSearch(m.name || '').indexOf(_foldSearch(q)) < 0) continue;
      out.push(m);
    }
    var srcWt = _wtG(_gpSwapCur);
    out.sort(function (a, b) {
      var va, vb;
      if (_gpSwapSort === 'name') { va = String(a.name || '').toLowerCase(); vb = String(b.name || '').toLowerCase(); }
      else if (_gpSwapSort === 'category') { va = String(a.layer || ''); vb = String(b.layer || ''); }
      else if (_gpSwapSort === 'delta') { va = _wtG(a) - srcWt; vb = _wtG(b) - srcWt; }
      else { va = _wtG(a); vb = _wtG(b); }
      if (va < vb) return _gpSwapSortAsc ? -1 : 1;
      if (va > vb) return _gpSwapSortAsc ? 1 : -1;
      return 0;
    });
    return out;
  }

  // Canonical temp pill (GearKit band) for a candidate row — same colors the
  // pack's picker and the matrix cells use, so the drawer never disagrees.
  function _gpSwapTempInfo(m) {
    var tKeys = m && m.temp && m.temp.length ? m.temp : ['any'];
    var any = tKeys.indexOf('any') !== -1;
    if (any) {
      return { label: 'Any', icon: '\uD83C\uDF24\uFE0F', bg: 'rgba(148,163,184,0.10)', bd: 'rgba(148,163,184,0.25)', tx: '#94a3b8' };
    }
    var band = _tempByKey(tKeys[0]);
    if (band) {
      return { label: band.label, icon: band.icon, bg: band.color + '22', bd: band.color + '55', tx: band.color };
    }
    return { label: tKeys[0], icon: '\uD83C\uDF21\uFE0F', bg: 'rgba(16,185,129,0.12)', bd: 'rgba(16,185,129,0.35)', tx: '#6ee7b7' };
  }

  // Delta label in grams with sign handled by the caller (pack parity).
  function _gpSwapDeltaLabel(d) {
    var abs = Math.abs(d);
    if (abs >= 1000) return (abs / 1000).toFixed(2) + ' kg';
    return Math.round(abs) + ' g';
  }

  function _gpSwapRenderRows(ov) {
    if (!ov) return;
    var tbody = _gpSwapFind(ov, '[data-gp-tbody]');
    var emptyEl = _gpSwapFind(ov, '[data-gp-empty]');
    if (!tbody) return;
    var list = _gpSwapVisibleList();
    if (!list.length) {
      tbody.innerHTML = '';
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;
    var srcWt = _wtG(_gpSwapCur);
    var h = '';
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var d = _wtG(m) - srcWt;
      var dCls = d < 0 ? 'saved' : (d > 0 ? 'heavier' : 'neutral');
      var dArrow = d < 0 ? '\u25BC' : (d > 0 ? '\u25B2' : '\u2022');
      var tInfo = _gpSwapTempInfo(m);
      var picked = !!(_gpSwapPicked && _gpSwapPicked.id === m.id);
      h += '<tr class="gp-row' + (picked ? ' picked' : '') + '" data-gp-pick="1" data-gp-pick-id="' + m.id + '" data-gp-pick-name="' + _esc(m.name) + '" data-gp-pick-cat="' + _esc(_layerLabel(_activeCat, m.layer)) + '" data-gp-pick-wt="' + _wtG(m) + '">' +
        '<td><div class="gp-cell-item"><span class="thumb">' + _itemVisual(m, '\uD83D\uDCE6', 'gp-swap-thumb-img') + '</span>' +
          '<span class="nm">' + (m.brand ? '<span class="brand">' + _esc(m.brand) + '</span>' : '') + '<span class="name">' + _esc(m.name) + '</span></span></div></td>' +
        '<td class="gp-cell-cat">' + _esc(_layerLabel(_activeCat, m.layer)) + '</td>' +
        '<td class="gp-cell-temp"><span class="gp-temp" style="background:' + tInfo.bg + ';border:1px solid ' + tInfo.bd + ';color:' + tInfo.tx + ';">' + tInfo.icon + ' ' + tInfo.label + '</span></td>' +
        '<td class="gp-cell-wt">' + _esc(m.wt || '') + '</td>' +
        '<td class="gp-cell-delta ' + dCls + '"><span class="d-arrow">' + dArrow + '</span> ' + (d < 0 ? '\u2212' : '+') + _gpSwapDeltaLabel(d) + '</td>' +
      '</tr>';
    }
    tbody.innerHTML = h;
    _gpSwapBindRowPicks(ov);
  }

  function _gpSwapBindRowPicks(ov) {
    if (!ov || !ov.querySelectorAll) return;
    var rows = ov.querySelectorAll('[data-gp-pick]');
    for (var i = 0; i < rows.length; i++) {
      (function (row) {
        row.addEventListener('click', function (e) {
          if (e) { e.preventDefault(); e.stopPropagation(); }
          var id = Number(row.getAttribute('data-gp-pick-id'));
          var m = _findMappedById(id);
          if (!m) return;
          _gpSwapPicked = m;
          _gpSwapUpdateSelected(ov);
          _gpSwapRenderRows(ov);
        });
      })(rows[i]);
    }
  }

  // Fill the compare cards + delta badge + enable Replace after a pick.
  function _gpSwapUpdateSelected(ov) {
    if (!ov) return;
    var p = _gpSwapPicked;
    var srcWt = _wtG(_gpSwapCur);
    var selVal = _gpSwapFind(ov, '[data-gp-sel-val]');
    if (selVal) { selVal.textContent = p ? p.name : '\u2014'; selVal.className = 'gp-cc-val' + (p ? '' : ' ph'); }
    var selMeta = _gpSwapFind(ov, '[data-gp-sel-meta]');
    if (selMeta) selMeta.textContent = p ? (_wtLabel(p) + ' \u00B7 ' + _layerLabel(_activeCat, p.layer)) : 'Pick an item below\u2026';
    var selIco = _gpSwapFind(ov, '[data-gp-sel-ico]');
    if (selIco) {
      selIco.innerHTML = p
        ? _itemVisual(p, (CATS[_activeCat] && CATS[_activeCat].icon) || '📦', 'gp-cc-img')
        : '\uD83E\uDD14';
    }
    var selCard = _gpSwapFind(ov, '[data-gp-sel-card]');
    if (selCard) selCard.className = 'gp-cc' + (p ? ' picked' : '');
    var d = p ? (_wtG(p) - srcWt) : 0;
    var cls = p ? (d < 0 ? 'saved' : (d > 0 ? 'heavier' : 'neutral')) : 'neutral';
    var badge = _gpSwapFind(ov, '[data-gp-delta-badge]');
    if (badge) badge.className = 'gp-delta ' + cls;
    var deltaVal = _gpSwapFind(ov, '[data-gp-delta-val]');
    if (deltaVal) deltaVal.textContent = p ? ((d < 0 ? '\u2212' : '+') + _gpSwapDeltaLabel(d) + (d === 0 ? '' : (d < 0 ? ' saved' : ' heavier'))) : '\u2014';
    var applyBtn = _gpSwapFind(ov, '[data-gp-apply]');
    if (applyBtn) applyBtn.disabled = !p;
  }

  function _gpSwapApply() {
    var cur = _gpSwapCur;
    var picked = _gpSwapPicked;
    _closeGpSwapDrawer();
    if (cur && cur.raw && picked && picked.raw && cur.id !== picked.id) _swapBestFor(cur, picked);
  }

  function _openSwapDialog(cur) {
    var slot = _mountedSlot;
    if (!slot || !cur || !cur.raw) return;
    _gpSwapCur = cur;
    _gpSwapQ = '';
    _gpSwapSort = 'weight';
    _gpSwapSortAsc = true;
    _gpSwapPicked = null;
    var ov = _ensureGpSwapDrawer(slot);
    if (!ov) return; // no shared drawer bridge (early boot / exotic test)
    // Context pill: SAME LAYER · <cat> · <layer> · <temp> · <activity>.
    var ctxPill = _gpSwapFind(ov, '[data-gp-context-pill]');
    if (ctxPill) {
      var simBand = _tempByKey(_bandForTemp(_simTemp));
      ctxPill.textContent = _t('panel.gearOptimizer.sameLayer', 'SAME LAYER') + ' \u00B7 ' + String((CATS[_activeCat] && CATS[_activeCat].label) || _activeCat).toUpperCase()
        + ' \u00B7 ' + String(_layerLabel(_activeCat, cur.layer)).toUpperCase()
        + (_simActive() ? ' \u00B7 ' + ((simBand && simBand.label) || _simTemp + '\u00B0C') + ' \u00B7 ' + String(_actDisplay(_activeAct === 'all' ? 'hiking' : _activeAct)).toUpperCase() : '');
    }
    // Current compare card.
    var curVal = _gpSwapFind(ov, '[data-gp-cur-val]');
    if (curVal) curVal.textContent = cur.name;
    var curIco = _gpSwapFind(ov, '[data-gp-cur-ico]');
    if (curIco) curIco.innerHTML = _itemVisual(cur, '\uD83D\uDCE6', 'gp-cc-img');
    var curMeta = _gpSwapFind(ov, '[data-gp-cur-meta]');
    if (curMeta) curMeta.textContent = _wtLabel(cur) + ' \u00B7 ' + _layerLabel(_activeCat, cur.layer);
    // Reset search + sort indicators + selected card.
    var sInp = _gpSwapFind(ov, '[data-gp-search]');
    if (sInp) sInp.value = '';
    var clearBtn = _gpSwapFind(ov, '[data-gp-clear]');
    if (clearBtn) clearBtn.hidden = true;
    _gpSwapRenderSortIndicators(ov);
    _gpSwapUpdateSelected(ov);
    _gpSwapRenderRows(ov);
    ov.removeAttribute('hidden');
    // The drawer is always modal: hold the page still behind it (same body
    // class the Gear Pack's teleported drawer uses).
    try { if (window.GearSwapDialog && window.GearSwapDialog.lockScroll) window.GearSwapDialog.lockScroll(true); } catch (_) {}
    _trapActivate('swap', ov.querySelector ? (ov.querySelector('.gp-swap-drawer') || ov) : ov);
    try {
      var search = _gpSwapFind(ov, '[data-gp-search]');
      if (search && search.focus) search.focus();
      else {
        var close = _gpSwapFind(ov, '[data-gp-swap-close]');
        if (close && close.focus) close.focus();
      }
    } catch (_) {}
  }

  function _closeGpSwapDrawer() {
    _trapDeactivate('swap');
    var ov = _gpSwapOverlay();
    if (ov) ov.setAttribute('hidden', '');
    try { if (window.GearSwapDialog && window.GearSwapDialog.lockScroll) window.GearSwapDialog.lockScroll(false); } catch (_) {}
    _gpSwapCur = null;
    _gpSwapPicked = null;
  }
  // Assign dialog target: picks gear for an EMPTY cell — closet items +
  // suggestions for the layer; picking assigns (or creates) instead of
  // swapping. The .gop-swap-overlay modal hosts ONLY this assign flow —
  // the Swap Item action uses the SHARED gp-swap-overlay drawer
  // (GearSwapDialog.mjs, always modal).
  var _swapAssignCtx = null;

  function _ensureSwapDialog(slot) {
    if (!slot || typeof document === 'undefined') return;
    if (slot.querySelector && slot.querySelector('.gop-swap-overlay')) return;
    var ov = document.createElement('div');
    if (typeof ov.classList.add === 'function') ov.classList.add('gop-swap-overlay');
    else ov.className = 'gop-swap-overlay';
    ov.setAttribute('hidden', '');
    ov.innerHTML =
      '<div class="gop-swap-drawer" role="dialog" aria-modal="true" aria-label="' + _t('panel.gearOptimizer.gearPicker', 'Gear picker') + '">' +
        '<div class="gop-swap-head">' +
          '<span class="gop-swap-title" data-gop-swap-title=""><span class="gop-swap-ico" aria-hidden="true">➕</span>Gear Picker</span>' +
          '<button type="button" class="gop-swap-close" data-gop-swap-close="" aria-label="' + _t('common.close', 'Close') + '" title="' + _t('common.close', 'Close') + '">✕</button>' +
        '</div>' +
        // Source line is rebuilt per open (assign vs swap) — one container
        // the mode functions fill with textContent / escaped innerHTML.
        '<div class="gop-swap-source" data-gop-swap-source-line=""></div>' +
        '<div class="gop-swap-options" data-gop-swap-options=""></div>' +
      '</div>';
    // Bind the STATIC close/backdrop handlers exactly once, here at creation:
    // the overlay persists for the panel lifetime, so re-adding them on every
    // open (_bindSwapOptions) would stack duplicate listeners. Only the
    // freshly-rendered option buttons get re-bound per open.
    var closeBtn = ov.querySelector ? ov.querySelector('[data-gop-swap-close]') : null;
    if (closeBtn) {
      closeBtn.addEventListener('click', function (e) {
        if (e) e.preventDefault();
        if (e) e.stopPropagation();
        _closeSwapDialog();
      });
    }
    if (typeof ov.addEventListener === 'function') {
      // Backdrop click closes the dialog (clicks on the drawer bubble up but
      // target !== the overlay element).
      ov.addEventListener('click', function (e) {
        if (e && e.target === ov) _closeSwapDialog();
      });
    }
    slot.appendChild(ov);
  }

  // Empty-cell assign flow: the header reads "Assign gear…", the source line
  // shows the cell's band × activity × layer, and picking a closet item
  // ASSIGNS it to that cell (merges the band × activity into its ratings).
  function _openAssignDialog(ctx) {
    var slot = _mountedSlot;
    if (!slot || !ctx) return;
    _swapAssignCtx = ctx;
    var ov = slot.querySelector ? slot.querySelector('.gop-swap-overlay') : null;
    if (!ov) { _ensureSwapDialog(slot); ov = slot.querySelector ? slot.querySelector('.gop-swap-overlay') : null; }
    if (!ov) return;
    var titleEl = ov.querySelector('[data-gop-swap-title]');
    if (titleEl) titleEl.innerHTML = '<span class="gop-swap-ico" aria-hidden="true">➕</span>' + _t('panel.gearOptimizer.assignGearEllipsis', 'Assign gear&hellip;');
    var dlg = ov.querySelector ? ov.querySelector('[role="dialog"]') : null;
    if (dlg) dlg.setAttribute('aria-label', _t('panel.gearOptimizer.assignGear', 'Assign gear'));
    var srcEl = ov.querySelector('[data-gop-swap-source-line]');
    var tempLbl = _tempByKey(ctx.tempKey);
    if (srcEl) srcEl.textContent = _t('panel.gearOptimizer.pickGearFor', 'Pick gear for') + ' ' + (tempLbl ? tempLbl.label : ctx.tempKey) + ' · ' + _actDisplay(ctx.actKey) + ' · ' + (_layerLabel(_activeCat, ctx.layer) || ctx.layer);
    ov.removeAttribute('hidden');
    _trapActivate('assign', ov.querySelector ? ov.querySelector('.gop-swap-drawer') : null);
    _renderSwapOptions(ov, { layer: ctx.layer, id: -1, name: '—' });
    try {
      var closeBtn = ov.querySelector('.gop-swap-close');
      if (closeBtn && closeBtn.focus) closeBtn.focus();
    } catch (_) {}
  }

  function _renderSwapOptions(ov, cur) {
    var cat = CATS[_activeCat];
    var layer = cur.layer;
    var closetSource = _searchQ ? _searchFiltered(cat.items) : cat.items;
    var cands = [];
    for (var i = 0; i < closetSource.length; i++) {
      if (closetSource[i].layer === layer && closetSource[i].id !== cur.id) cands.push(closetSource[i]);
    }
    var sugArr = [];
    var sugs = SUGGEST[_activeCat] || [];
    for (var s = 0; s < sugs.length; s++) if (sugs[s].layer === layer && _shapeOk(sugs[s]) && _searchOk(sugs[s])) sugArr.push(sugs[s]);
    // Swap options list the closet candidates above; re-offering an owned item
    // here as a NOT-IN-CLOSET catalog pick would be the same contradiction.
    sugArr = _sugsFor(_dropOwnedSugs(_activeCat, sugArr));
    var list = '';
    for (var c = 0; c < cands.length; c++) {
      list += '<button type="button" class="gop-compact-pick" data-gop-swap-id="' + cands[c].id + '">' +
        '<span class="gop-c-ico">' + (cands[c].icon || cat.icon) + '</span><span class="gop-c-name">' + _esc(cands[c].name) + '</span><span class="gop-c-wt">' + _esc(cands[c].wt) + '</span></button>';
    }
    for (var s2 = 0; s2 < sugArr.length; s2++) {
      // Suggestions are by definition NOT in the closet — carry the purple
      // NOT-IN-CLOSET badge next to the must/rec badge (user request),
      // mirroring the chip popover.
      list += '<button type="button" class="gop-compact-pick gop-compact-pick--sug" data-gop-swap-sug="' + _esc(sugArr[s2].name) + '">' +
        '<span class="gop-c-badge gop-b-ico ' + ((sugArr[s2].required || sugArr[s2].recommended) ? 'gop-b-must' : 'gop-b-rec') + '" title="' + _t('panel.gearOptimizer.recSuggested', 'RECOMMENDED') + '">' + ((sugArr[s2].required || sugArr[s2].recommended) ? '&#9888;' : '&#10022;') + '</span>' +
        '<span class="gop-c-badge gop-b-ico gop-b-missing" title="' + _esc(_t('panel.gearOptimizer.notInCloset', 'NOT IN CLOSET')) + '" data-i18n-title="panel.gearOptimizer.notInCloset"><span class="gop-b-miss-ico" aria-hidden="true"></span></span>' +
        '<span class="gop-c-ico">' + (sugArr[s2].icon || cat.icon) + '</span><span class="gop-c-name">' + _esc(sugArr[s2].name) + '</span><span class="gop-c-wt">' + _esc(sugArr[s2].wt) + '</span></button>';
    }
    if (!list) list = '<span class="gop-compact-pick-title">' + _t('panel.gearOptimizer.nothingToSwap', 'Nothing to swap in — create it in the Gear Closet') + '</span>';
    var box = ov.querySelector ? ov.querySelector('[data-gop-swap-options]') : null;
    if (box) box.innerHTML = list;
    _bindSwapOptions(ov);
  }

  function _bindSwapOptions(ov) {
    // Static close/backdrop handlers are bound once in _ensureSwapDialog —
    // this only re-binds the option buttons freshly rendered per open.
    if (!ov || !ov.querySelectorAll) return;
    var opts = ov.querySelectorAll('[data-gop-swap-id]');
    for (var j = 0; j < opts.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          var ctx = _swapAssignCtx;
          var src = _findMappedById(Number(btn.getAttribute('data-gop-swap-id')));
          _closeSwapDialog();
          if (ctx && src) _assignItemToCell(src, ctx.tempKey, ctx.actKey);
        });
      })(opts[j]);
    }
    var sugOpts = ov.querySelectorAll('[data-gop-swap-sug]');
    for (var k = 0; k < sugOpts.length; k++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          var ctx = _swapAssignCtx;
          var sname = btn.getAttribute('data-gop-swap-sug');
          var sug = null;
          var sugs = SUGGEST[_activeCat] || [];
          for (var i = 0; i < sugs.length; i++) if (sugs[i].name === sname) { sug = sugs[i]; break; }
          _closeSwapDialog();
          if (sug && ctx) {
            // Empty-cell suggestion: create prefilled with the CELL context
            // (band × activity × layer) + the suggestion's name/weight span.
            _openNewItemFlow(_activeCat, ctx.tempKey, ctx.actKey, ctx.layer, _suggestPrefill(sug));
          }
        });
      })(sugOpts[k]);
    }
  }

  function _closeSwapDialog() {
    _trapDeactivate('assign');
    if (!_mountedSlot || !_mountedSlot.querySelector) return;
    var ov = _mountedSlot.querySelector('.gop-swap-overlay');
    if (ov) ov.setAttribute('hidden', '');
  }

  function _chipPopOpen(chip) {
    var pop = _popEl();
    if (!pop) return;
    var id = chip.getAttribute('data-chip-id');
    var sug = chip.getAttribute('data-chip-sug');
    if (!id && !sug) return;
    _chipPopItem = id ? { id: Number(id) } : { sug: sug };
    if (_mountedSlot && _mountedSlot.querySelectorAll) {
      var opens = _mountedSlot.querySelectorAll('.gop-chip-pop-open');
      for (var i = 0; i < opens.length; i++) {
        opens[i].classList.remove('gop-chip-pop-open');
        if (opens[i].setAttribute) opens[i].setAttribute('aria-expanded', 'false');
      }
    }
    chip.classList.add('gop-chip-pop-open');
    // The chip is a `role=button` dialog trigger, so it states its own state.
    // It ships `aria-expanded="false"` in the markup, so this only ever moves
    // it to true — a screen reader hears the toggle rather than a silent
    // appearance.
    if (chip.setAttribute) chip.setAttribute('aria-expanded', 'true');
    pop.classList.add('gop-open');
    _chipPopRenderMain(pop);
    _chipPopPos(pop, chip);
  }

  function _chipPopClose() {
    var pop = _popEl();
    if (pop) {
      pop.classList.remove('gop-open');
      pop.innerHTML = '';
    }
    _chipPopItem = null;
    if (_mountedSlot && _mountedSlot.querySelectorAll) {
      var opens = _mountedSlot.querySelectorAll('.gop-chip-pop-open');
      for (var i = 0; i < opens.length; i++) {
        opens[i].classList.remove('gop-chip-pop-open');
        if (opens[i].setAttribute) opens[i].setAttribute('aria-expanded', 'false');
      }
    }
  }

  // True when `target` is inside the chip popover OR inside the chip that owns
  // it. Clicks INSIDE either must not dismiss (the popover's own actions live
  // there); anything else does.
  function _chipPopOwns(target) {
    if (!target || typeof target.closest !== 'function') return false;
    if (target.closest('.gop-chip-pop')) return true;
    var pop = _popEl();
    var owner = pop && pop.classList.contains('gop-open')
      ? _mountedSlot && _mountedSlot.querySelector('.gop-chip-pop-open')
      : null;
    return !!(owner && (target === owner || owner.contains(target)));
  }

  function _chipPopOnAction(pop, a) {
    if (a === 'close') { _chipPopClose(); return; }
    if (a === 'back') { _chipPopRenderMain(pop); return; }
    if (a === 'remove') {
      var curR = _chipPopFind();
      _chipPopClose();
      if (curR && curR.raw) _deleteItemFromCloset(curR);
      return;
    }
    if (a === 'add') {
      var curA = _chipPopFind();
      if (curA && !curA.raw) _openNewItemFlow(_activeCat, curA.temp[0] || 'gt18', curA.act[0] || 'hiking', curA.layer, _suggestPrefill(curA));
      _chipPopClose();
      return;
    }
    if (a === 'swap') {
      // Swap is gated to the Full Matrix (table) view — the compact view
      // never renders the button, so a stale click can't open the dialog.
      if (_viewMode !== 'table') { _chipPopClose(); return; }
      // Swap Item dialog (user: the legacy Logic Tuner / "Tune Gear
      // Suggestion" is gone — Swap opens the same modal swap-item dialog
      // the Gear Pack shows; picking a same-layer alternative exchanges the
      // two items' rated conditions in the CLOSET).
      var curS = _chipPopFind();
      _chipPopClose();
      if (curS && curS.raw) _openSwapDialog(curS);
      return;
    }
    if (a === 'edit' || a === 'full') {
      // Edit opens the full Gear Item dialog in edit mode (the same modal as
      // Create New Gear Item, prefilled + saving back to the same item).
      // 'full' is the popover's Full Details button — it opens the SAME
      // read-only item-detail subpanel the Gear Closet uses (right
      // inspector), not the edit dialog; it falls back to the edit dialog
      // only when the closet seam is unavailable (early boot / test sandbox)
      // or the item is no longer in the closet.
      var curE = _chipPopFind();
      _chipPopClose();
      if (!curE || !curE.raw) return;
      if (a === 'full' && typeof window.globalOpenGearItemDetail === 'function'
          && window.globalOpenGearItemDetail(curE.raw) !== false) {
        return;
      }
      _openEditItemModal(curE.raw);
      return;
    }
  }

  function _chipPopBind(pop) {
    if (!pop || !pop.querySelectorAll) return;
    var actions = pop.querySelectorAll('[data-pop-action]');
    for (var i = 0; i < actions.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          _chipPopOnAction(pop, btn.getAttribute('data-pop-action'));
        });
      })(actions[i]);
    }
  }

  function _ensureChipPop(slot) {
    if (!slot || typeof document === 'undefined') return;
    var pop = document.createElement('div');
    // gid-pop scopes the SHARED detail-popover styles (GearItemDetail.css())
    // — the same dialog the Gear Pack shows on row hover.
    if (typeof pop.classList.add === 'function') { pop.classList.add('gop-chip-pop'); pop.classList.add('gid-pop'); }
    else pop.className = 'gop-chip-pop gid-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Item options');
    slot.appendChild(pop);
  }

  function _bindEvents(container, props) {
    // A remote closet photo can disappear after it was saved. Keep the table
    // useful in that case by revealing the same item emoji/subcategory icon
    // that photo rendering replaced. `error` does not bubble, so this is a
    // capture-phase listener and no inline onerror handler is introduced.
    container.addEventListener('error', function (ev) {
      var img = ev && ev.target;
      if (!img || !img.getAttribute || img.getAttribute('data-gop-visual-fallback') == null) return;
      var fallback = img.getAttribute('data-gop-visual-fallback') || '📦';
      var host = img.parentNode;
      if (!host) return;
      if (typeof img.remove === 'function') img.remove();
      else if (typeof host.removeChild === 'function') host.removeChild(img);
      host.textContent = fallback;
    }, true);

    var openFullBtn = container.querySelector('#gop-open-full');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', function () {
        var wrapper = container.closest ? container.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Switch to the Gear Closet full panel (user request) ─────────
    // Reciprocal of the Gear Closet's ⚖️ Optimizer switch: mountPanel
    // unmounts the current panel (closes the optimizer full panel) and
    // opts.fullscreen keeps the sheet full for the closet. designingContext
    // only when the shell is actually designing (mirrors the rail tab open).
    var closetSwitchBtn = container.querySelector('#gop-closet-switch');
    if (closetSwitchBtn) {
      closetSwitchBtn.addEventListener('click', function () {
        var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
        if (insp && typeof insp.mountPanel === 'function') {
          var designing = !!(window.globalShellMode && window.globalShellMode.currentMode === 'designing');
          insp.mountPanel('gear-closet', designing ? { designingContext: true } : {}, { fullscreen: true });
          return;
        }
        if (typeof window.globalShowPanel === 'function') window.globalShowPanel('gear-closet');
      });
    }

    var catTabs = container.querySelectorAll('[data-gop-cat]');
    for (var ct = 0; ct < catTabs.length; ct++) {
      (function (tab) {
        tab.addEventListener('click', function () {
          var nextCat = tab.getAttribute('data-gop-cat');
          if (nextCat === 'all' && _viewMode === 'compact') {
            _compactAll = true;
          } else {
            _compactAll = false;
            _activeCat = nextCat;
          }
          _expandedCells = {};
          _saveState();
          _softRefreshAll();
        });
      })(catTabs[ct]);
    }

    var actChips = container.querySelectorAll('[data-gop-act]');
    for (var ac = 0; ac < actChips.length; ac++) {
      (function (chip) {
        chip.addEventListener('click', function () {
          _activeAct = chip.getAttribute('data-gop-act') || 'all';
          _saveState();
          _softRefreshAll();
        });
      })(actChips[ac]);
    }

    var searchInput = container.querySelector('#gop-search');
    var searchClear = container.querySelector('#gop-search-clear');
    function syncSearchClear() {
      if (searchClear) {
        if (searchInput && searchInput.value && String(searchInput.value).trim()) searchClear.removeAttribute('hidden');
        else searchClear.setAttribute('hidden', '');
      }
    }
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        _searchQ = String(searchInput.value || '').trim();
        syncSearchClear();
        _softRefreshAll();
      });
    }
    if (searchClear) {
      searchClear.addEventListener('click', function () {
        if (searchInput) searchInput.value = '';
        _searchQ = '';
        syncSearchClear();
        _softRefreshAll();
        if (searchInput && typeof searchInput.focus === 'function') searchInput.focus();
      });
    }
    // ESCAPE runs the SAME clear the ✕ runs (user request: "escape to close and
    // unify search close"): one behaviour for every gear search, not a different
    // one per surface. Focus leaves the field so the panel's own shortcuts work
    // again immediately.
    if (searchInput) {
      searchInput.addEventListener('keydown', function (e) {
        if (!e || e.key !== 'Escape') return;
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
        searchInput.value = '';
        _searchQ = '';
        syncSearchClear();
        _softRefreshAll();
        if (typeof searchInput.blur === 'function') searchInput.blur();
      });
    }
    // The empty view's own way out: it is the only clear action on screen when
    // the filter menu is closed and the search box looks empty (an activity or a
    // quick filter is what emptied it).
    var emptyClearBtn = container.querySelector('#gop-empty-clear');
    if (emptyClearBtn) {
      emptyClearBtn.addEventListener('click', function () {
        if (searchInput) searchInput.value = '';
        _searchQ = '';
        _activeFilters = { lightweight: false, heavy: false, cold: false, weightless: false };
        _activeAct = 'all';
        syncSearchClear();
        _softRefreshAll();
      });
    }

    // Quick Filters pill (Lightweight / Heavy / Cold-rated) — Gaps Only
    // lives in ⋯ as Show Gaps; the former Wildcards filter is retired.
    var filterPill = container.querySelector('#gop-filter-pill');
    var filterMenu = container.querySelector('#gop-filter-menu');
    var filterBadge = container.querySelector('#gop-filter-badge');
    function syncFilterBadge() {
      var n = _activeFilterCount();
      if (filterBadge) {
        if (n > 0) { filterBadge.removeAttribute('hidden'); filterBadge.textContent = n; }
        else filterBadge.setAttribute('hidden', '');
      }
    }
    if (filterPill && filterMenu) {
      filterPill.addEventListener('click', function (e) {
        e.stopPropagation();
        var hidden = filterMenu.hasAttribute('hidden');
        if (hidden) filterMenu.removeAttribute('hidden'); else filterMenu.setAttribute('hidden', '');
        filterPill.setAttribute('aria-expanded', hidden ? 'true' : 'false');
      });
      var filterItems = filterMenu.querySelectorAll('[data-filter]');
      for (var fi = 0; fi < filterItems.length; fi++) {
        (function (item) {
          function toggleFilter() {
            var key = item.getAttribute('data-filter');
            _activeFilters[key] = !_activeFilters[key];
            item.classList.toggle('active', _activeFilters[key]);
            item.setAttribute('aria-checked', String(_activeFilters[key]));
            var chk = item.querySelector('.gop-filter-chk');
            if (chk) chk.textContent = _activeFilters[key] ? '☑' : '◻';
            syncFilterBadge();
            _saveState();
            _softRefreshAll();
          }
          // The row is a checkbox AND hosts a number input: events from the
          // input belong to the input, not to the toggle.
          function fromThresholdInput(e) {
            var t = e && e.target;
            return !!(t && t.classList && t.classList.contains('gop-filter-thr'));
          }
          item.addEventListener('click', function (e) {
            if (fromThresholdInput(e)) return;
            e.stopPropagation();
            toggleFilter();
          });
          item.addEventListener('keydown', function (e) {
            if (fromThresholdInput(e)) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              toggleFilter();
            }
          });
        })(filterItems[fi]);
      }
      // Editable limits: clamp, persist to the shared key, re-filter.
      var thrInputs = filterMenu.querySelectorAll('.gop-filter-thr');
      for (var ti = 0; ti < thrInputs.length; ti++) {
        (function (inp) {
          inp.addEventListener('click', function (e) { e.stopPropagation(); });
          inp.addEventListener('change', function () {
            var key = inp.getAttribute('data-thr');
            if (!(key in _filterThresholds)) return;
            _filterThresholds[key] = _clampThr(key, inp.value);
            inp.value = String(_filterThresholds[key]);
            try { window.localStorage.setItem('td_gear_filter_thresholds', JSON.stringify(_filterThresholds)); } catch (_) { }
            _softRefreshAll();
          });
        })(thrInputs[ti]);
      }
    }

    var viewBtns = container.querySelectorAll('[data-view]');
    for (var vb = 0; vb < viewBtns.length; vb++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _viewMode = btn.getAttribute('data-view') === 'compact' ? 'compact' : 'table';
          if (_viewMode !== 'compact') _compactAll = false;
          _saveState();
          // The view switch now lives INSIDE the options popover, so a pick
          // closes the popover it was made in — the same one-shot behaviour
          // the mode buttons already had.
          var openPop = container.querySelector('#gop-overflow-popover');
          var openPopBtn = container.querySelector('#gop-overflow-btn');
          if (openPop) openPop.setAttribute('hidden', '');
          if (openPopBtn) openPopBtn.setAttribute('aria-expanded', 'false');
          _softRefreshAll();
        });
      })(viewBtns[vb]);
    }

    // The mode switch is the HERO control, so its wiring does not depend on
    // the ⋯ popover existing at all. One write path per pick (_mode → filters
    // → save → soft refresh), and deliberately no popover bookkeeping: the
    // popover is not part of this choice any more.
    var modeBtns = container.querySelectorAll('[data-mode]');
    for (var mb = 0; mb < modeBtns.length; mb++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _mode = btn.getAttribute('data-mode');
          if (_mode === 'manual') _clearManualViewFilters();
          _saveState();
          _softRefreshAll();
        });
      })(modeBtns[mb]);
    }

    var ovBtn = container.querySelector('#gop-overflow-btn');
    var ovPop = container.querySelector('#gop-overflow-popover');
    if (ovBtn && ovPop) {
      ovBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var hidden = ovPop.hasAttribute('hidden');
        if (hidden) ovPop.removeAttribute('hidden'); else ovPop.setAttribute('hidden', '');
        ovBtn.setAttribute('aria-expanded', hidden ? 'true' : 'false');
      });
      // The simulator entry point is visible in the primary toolbar. Keeping
      // the lookup on the container also means the old id remains a stable
      // seam for the simulator's existing state readers.
      var simToggleBtn = container.querySelector('#gop-sim-toggle');
      if (simToggleBtn) {
        simToggleBtn.addEventListener('click', function () {
          // Manual mode is a supported surface for the simulator now (see
          // `simControlHtml`), so there is no mode guard here any more.
          _simEnabled = !_simEnabled;
          if (!_simEnabled) _resetSimScenario();
          _saveState();
          ovPop.setAttribute('hidden', '');
          ovBtn.setAttribute('aria-expanded', 'false');
          _softRefreshAll();
        });
      }
      var gapsToggleBtn = ovPop.querySelector('#gop-gaps-toggle');
      if (gapsToggleBtn) {
        gapsToggleBtn.addEventListener('click', function () {
          _showGaps = !_showGaps;
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_showGaps
              ? _t('panel.gearOptimizer.toastGapsOn', '👁️ Gap indicators shown — coverage bar, gap states, missing-gear labels and the ✓/⚠️ required-slot badges are visible again.')
              : _t('panel.gearOptimizer.toastGapsOff', '👁️ Gap indicators hidden — the optimizer now shows only what you have.'));
          }
          _saveState();
          ovPop.setAttribute('hidden', '');
          ovBtn.setAttribute('aria-expanded', 'false');
          _softRefreshAll();
        });
      }
      // Closet Recommendations — opens the SAME Trip Dialed Recommendations
      // modal the Gear Closet's ⋯ menu opens (shared share view). Pass no
      // slot/updater: the modal reads the same closet cache and its
      // select-in-closet action simply has no checkboxes to target here.
      var recoActionBtn = ovPop.querySelector('#gop-reco-action');
      if (recoActionBtn) {
        recoActionBtn.addEventListener('click', function () {
          ovPop.setAttribute('hidden', '');
          ovBtn.setAttribute('aria-expanded', 'false');
          if (typeof window !== 'undefined' && window.GearClosetPanel
            && typeof window.GearClosetPanel.openRecommendations === 'function') {
            try { window.GearClosetPanel.openRecommendations(null, null); } catch (_) {}
          } else if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('panel.gearOptimizer.toastReco', '📊 Open the Gear Closet and use ⋯ → Trip Dialed Recommendations.'));
          }
        });
      }
    }

    var noteDismissBtn = container.querySelector('#gop-note-dismiss');
    if (noteDismissBtn) {
      noteDismissBtn.addEventListener('click', function () {
        _modeNoteDismissed = true;
        _saveState();
        _softRefreshAll();
      });
    }

    function onSimClose() {
      _simEnabled = false;
      _resetSimScenario();
      _saveState();
      _softRefreshAll();
    }
    // Collapse parks the cockpit BODY only: the drawer stays rendered and
    // `_simEnabled` is untouched, so expanding restores the same scenario.
    function onSimCollapse() {
      _simCollapsed = !_simCollapsed;
      _saveState();
      _softRefreshAll();
    }
    function onSimAutoHide() {
      _simAutoHide = !_simAutoHide;
      _saveState();
      _softRefreshAll();
    }
    function onSimReveal() {
      _simAutoHide = false;
      _simCollapsed = false;
      _saveState();
      _softRefreshAll();
    }
    // The peek is the header's summary and the header's second way back: tapping
    // it expands the body, so a parked drawer is one tap from the pills.
    function onSimExpand() {
      _simCollapsed = false;
      _saveState();
      _softRefreshAll();
    }
    var simSideDrawer = (typeof window !== 'undefined' && window.SideDrawer) ? window.SideDrawer : null;
    var simBound = !!(simSideDrawer && typeof simSideDrawer.bind === 'function'
      && simSideDrawer.bind(container, {
        onClose: onSimClose,
        onCollapse: onSimCollapse,
        onAutoHide: onSimAutoHide,
        onExpand: onSimExpand,
        onReveal: onSimReveal
      }));
    if (!simBound) {
      var closeSimBtn = container.querySelector('#btn-close-sim-drawer');
      if (closeSimBtn) closeSimBtn.addEventListener('click', onSimClose);
      var simCollapseBtn = container.querySelector('#btn-collapse-sim-drawer');
      if (simCollapseBtn) simCollapseBtn.addEventListener('click', onSimCollapse);
      var simAutoHideBtn = container.querySelector('#btn-autohide-sim-drawer');
      if (simAutoHideBtn) simAutoHideBtn.addEventListener('click', onSimAutoHide);
      var simPeekBtn = container.querySelector('#gop-sim-peek');
      if (simPeekBtn) simPeekBtn.addEventListener('click', onSimExpand);
      var simRevealBtn = container.querySelector('#btn-reveal-sim-drawer');
      if (simRevealBtn) simRevealBtn.addEventListener('click', onSimReveal);
    }

    function wireSimPill(pillId, pickerId) {
      var pill = container.querySelector(pillId);
      var picker = container.querySelector(pickerId);
      if (pill && picker) {
        pill.addEventListener('click', function (e) {
          e.stopPropagation();
          var isOpen = picker.classList.contains('open');
          var allPicks = container.querySelectorAll('.sim-popover-picker');
          for (var p = 0; p < allPicks.length; p++) allPicks[p].classList.remove('open');
          if (!isOpen) picker.classList.add('open');
        });
      }
    }
    wireSimPill('#pill-temp', '#picker-temp');
    wireSimPill('#pill-weather', '#picker-weather');
    wireSimPill('#pill-style', '#picker-style');
    wireSimPill('#pill-companion', '#picker-companion');
    wireSimPill('#pill-act', '#picker-act');

    var tempSlider = container.querySelector('#sim-temp-slider');
    if (tempSlider) {
      tempSlider.addEventListener('input', function () {
        _simTemp = Number(tempSlider.value);
        var simDesc = _simTemp <= 0 ? 'Freezing' : _simTemp <= 8 ? 'Chilly' : _simTemp <= 15 ? 'Mild' : 'Warm';
        var disp = container.querySelector('#picker-temp-display');
        if (disp) disp.textContent = _simTemp + '°C (' + simDesc + ')';
        var pval = container.querySelector('#pill-temp-val');
        if (pval) pval.textContent = _simTemp + '°C (' + simDesc + ')';
      });
      tempSlider.addEventListener('change', function () {
        _simTemp = Number(tempSlider.value);
        _saveState();
        _softRefreshAll('#picker-temp');
      });
    }

    var tripSyncBtn = container.querySelector('#btn-sync-trip-weather');
    if (tripSyncBtn) {
      tripSyncBtn.addEventListener('click', function () {
        var tRaw = tripSyncBtn.getAttribute('data-trip-temp');
        var w = tripSyncBtn.getAttribute('data-trip-weather');
        // ABSENT is not 0: `Number(null)` and `Number('')` are both 0, so a
        // trip with no stated temperature would have written 0 °C on the press.
        if (tRaw != null && tRaw !== '') {
          var t = Number(tRaw);
          if (isFinite(t)) _simTemp = t;
        }
        // A trip's weather is one of the known keys (or nothing is set at all):
        // an unknown value would normalize to clear and silently mislabel it.
        if (w && _simWeatherKeys.indexOf(w) !== -1) _simWeather = w;
        _saveState();
        _softRefreshAll('#picker-temp');
      });
    }

    // The band banner is information-only (see `_buildHtml`): its "Show all
    // bands" and "Filter to <temp>" buttons were removed from the markup, so
    // their wiring goes with them — and with them the `_simShowAllTemps` flag
    // and its `td_gop_all_temps` key, which had no writer left but Manual mode
    // itself. The banner now has one sentence, and the matrix behind it always
    // shows the single band the Active Trip Simulator's forecast names.

    var presets = container.querySelectorAll('[data-preset-temp]');
    for (var ps = 0; ps < presets.length; ps++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _simTemp = Number(btn.getAttribute('data-preset-temp'));
          _saveState();
          _softRefreshAll('#picker-temp');
        });
      })(presets[ps]);
    }

    var wopts = container.querySelectorAll('[data-weather-opt]');
    for (var wo = 0; wo < wopts.length; wo++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _simWeather = btn.getAttribute('data-weather-opt');
          _saveState();
          _softRefreshAll();
        });
      })(wopts[wo]);
    }

    var sopts = container.querySelectorAll('[data-style-opt]');
    for (var so = 0; so < sopts.length; so++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _simTripStyle = btn.getAttribute('data-style-opt');
          // Order matters: dropping a tab makes the selection unreachable, so
          // the category is repaired BEFORE the state is written — persisting
          // first would store a tab the new style no longer offers and put the
          // repair on a later visit instead of this click.
          _ensureCatInShape();
          _saveState();
          _softRefreshAll();
        });
      })(sopts[so]);
    }


    var copts = container.querySelectorAll('[data-companion-opt]');
    for (var co = 0; co < copts.length; co++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          // Anything but the explicit "solo" answer keeps the companion on the
          // trip: an unknown attribute value must not silently drop their gear.
          _companionComing = btn.getAttribute('data-companion-opt') !== 'solo';
          _saveState();
          _softRefreshAll();
        });
      })(copts[co]);
    }

    var aopts = container.querySelectorAll('[data-act-opt]');
    for (var ao = 0; ao < aopts.length; ao++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _activeAct = btn.getAttribute('data-act-opt');
          _saveState();
          _softRefreshAll();
        });
      })(aopts[ao]);
    }

    var autoOptBtn = container.querySelector('#btn-auto-optimize');
    if (autoOptBtn) {
      autoOptBtn.addEventListener('click', function () {
        var sugs = SUGGEST['Clothing'] || [];
        var targetAct = _activeAct === 'all' ? 'hiking' : _activeAct;
        // Plan against the LIVE simulator temperature (matches the mockup's
        // getAutoOptimizePlan) — the old code used the last anatomy band.
        var matchedTemp = _tempByKey(_bandForTemp(_simTemp)) || TEMPS[3];
        var found = null;
        for (var s = 0; s < sugs.length; s++) {
          var sg = sugs[s];
          if (_matchesSug(sg, matchedTemp.key, targetAct) && _shapeOk(sg)) {
            var sgKey = _nameKey(sg.name);
            var exists = CATS['Clothing'].items.some(function (it) { return _nameKey(it.name) === sgKey; });
            if (exists) continue;
            // Skip suggestions whose layer is already filled at this band —
            // mirrors the mockup's plan logic (don't add a base layer when
            // the user already owns one that fits).
            var layerFilled = CATS['Clothing'].items.some(function (it) {
              return it.layer === sg.layer && _matches(it, matchedTemp.key, targetAct);
            });
            if (layerFilled) continue;
            found = sg;
            break;
          }
        }
        if (found) {
          // Auto-Optimize ADDS the recommended gear directly — it must not
          // open the create-item dialog (user: "btn-auto-optimize opens the
          // create item gear. which is incorrect"). The suggestion lands in
          // the closet with its canonical subcategory + full rated
          // temp/activity span, and the matrix refreshes to show it.
          var grams = parseFloat(String(found.wt || '').replace(/[^0-9.]/g, '')) || 0;
          var subName = _taxonomySubFor(found.layer);
          var tToks = [];
          for (var ti = 0; ti < (found.temp || []).length; ti++) tToks.push(TEMP_TOKEN_BY_KEY[found.temp[ti]] || found.temp[ti]);
          var aToks = [];
          for (var ai = 0; ai < (found.act || []).length; ai++) aToks.push(ACT_TOKEN_BY_KEY[found.act[ai]] || found.act[ai]);
          var newItem = {
            name: found.name,
            brand: '',
            category: 'Clothing 🧥',
            subcategory: 'Clothing 🧥>' + (subName || 'Active Layer'),
            weight: grams,
            unit: 'g',
            quantity: 1,
            markedAsWeightType: 0,
            price: '',
            description: '',
            imageUrl: '',
            url: '',
            tags: [],
            bestForTemp: tToks.join(';') || 'any',
            bestForActivity: aToks.join(';') || 'any'
          };
          var closet = window.cachedGearItems;
          if (!Array.isArray(closet)) closet = [];
          closet.push(newItem);
          window.cachedGearItems = closet;
          try {
            if (window.localStorage) {
// PR-SEP-6d (audit D7): through the ONE writer. Every hand-written copy of
// `td_gear_closet` + `trip_dialed_master_gear_cache` is a second owner of two
// keys that must stay in lockstep - which is how a confirmed delete came
// back (67 deleted, 53 on the next open). The store is preferred; the raw
// pair remains only as a load-order fallback, so a caller that runs before
// it still persists rather than dropping the write.

              var _gcs = window.gearClosetStore;
              if (_gcs && typeof _gcs.write === 'function') { _gcs.write(closet); }
              else {
                window.localStorage.setItem('td_gear_closet', JSON.stringify(closet));
                window.localStorage.setItem('trip_dialed_master_gear_cache', JSON.stringify(closet));
              }
            }
          } catch (_) { }
          if (window.GearRepository && typeof window.GearRepository.createItem === 'function') {
            window.GearRepository.createItem(newItem);
            if (typeof window.GearRepository.save === 'function') window.GearRepository.save();
          }
          if (window.API && typeof window.API.rpc === 'function') {
            // Same best-effort server contract as the Gear Closet's add path
            // (addGearItemServer mirrors into the sheets Master Gear).
            window.API.rpc('addGearItemServer', newItem).catch(function () { });
          }
          _clearGearLibraryCache();
          _softRefreshAll();
          // The refresh re-renders the delta card hidden — surface it again
          // on the fresh DOM with the real added weight.
          var deltaBox2 = container.querySelector('#auto-opt-delta-box');
          if (deltaBox2) {
            deltaBox2.removeAttribute('hidden');
            var deltaVal2 = container.querySelector('#auto-opt-delta-val');
            if (deltaVal2) deltaVal2.textContent = _t('panel.gearOptimizer.deltaAdded', 'Added {name} ({wt}) · +{grams} g dialed').replace('{name}', found.name).replace('{wt}', found.wt).replace('{grams}', String(grams));
          }
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('panel.gearOptimizer.toastAdded', '⚡ Added "{a}" ({b}) to your Gear Closet for {c}.').replace('{a}', found.name).replace('{b}', found.wt).replace('{c}', matchedTemp.label));
          }
        } else if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t('panel.gearOptimizer.toastAlreadyDialed', '✅ Layering kit already dialed for {temp}°C {weather}!').replace('{temp}', _simTemp).replace('{weather}', _simWeatherLabel()));
        }
      });
    }

    var openAnatomyBtn = container.querySelector('#btn-open-sim-anatomy');
    var anatomyModal = container.querySelector('#anatomy-modal');

    function openAnatomy(tempK, actK) {
      if (tempK) _anatomyTemp = tempK;
      if (actK) _anatomyAct = actK;
      // Render the card for the requested band/activity BEFORE showing it
      // (the modal is built with the default band at panel render) — an
      // in-place card swap keeps the overlay mounted, so no flicker.
      _refreshAnatomyModal();
      if (anatomyModal) {
        anatomyModal.removeAttribute('hidden');
        _trapActivate('anatomy', anatomyModal.querySelector('.anatomy-modal'));
      }
    }
    if (openAnatomyBtn) {
      // From the simulator drawer, preview the LIVE sim band + activity.
      openAnatomyBtn.addEventListener('click', function () {
        openAnatomy(_bandForTemp(_simTemp), _activeAct === 'all' ? 'hiking' : _activeAct);
      });
    }

    var rowPrevs = container.querySelectorAll('[data-open-anatomy-temp]');
    for (var rp = 0; rp < rowPrevs.length; rp++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          openAnatomy(btn.getAttribute('data-open-anatomy-temp'), btn.getAttribute('data-open-anatomy-act'));
        });
      })(rowPrevs[rp]);
    }

    // Row Sort lives on the matrix HEADERS (Full Matrix only): the
    // Temperature header toggles coldest-first ⇄ warmest-first, the Activity
    // header cycles canonical order → A–Z → Z–A. The ⋯ overflow's Row Sort
    // section is gone — the header buttons ARE the control (user request).
    var thSortTemps = container.querySelectorAll('[data-sort-temp="1"]');
    for (var tst = 0; tst < thSortTemps.length; tst++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          _sortTempDir = _sortTempDir === 'asc' ? 'desc' : 'asc';
          _saveState();
          _softRefreshAll();
        });
      })(thSortTemps[tst]);
    }
    var thSortActs = container.querySelectorAll('[data-sort-act="1"]');
    for (var tsa = 0; tsa < thSortActs.length; tsa++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          _sortActDir = _sortActDir === 'order' ? 'asc' : (_sortActDir === 'asc' ? 'desc' : 'order');
          _saveState();
          _softRefreshAll();
        });
      })(thSortActs[tsa]);
    }

    // Anatomy modal internal controls (close / done / band chips). Shared by
    // the initial render and _refreshAnatomyModal — band switching re-creates
    // the card, so its buttons must be re-bound there (user report: switching
    // bands rebuilt the whole panel and the dialog flickered).
    if (anatomyModal) _bindAnatomyModal(anatomyModal);

    var scoreBtn = container.querySelector('#btn-score-details');
    var scoreModal = container.querySelector('#gop-score-details-modal');
    var closeScoreBtn = container.querySelector('#btn-close-score-details');
    var doneScoreBtn = container.querySelector('#btn-done-score-details');
    function closeScoreDetails() {
      if (scoreModal) scoreModal.setAttribute('hidden', '');
      if (scoreBtn) scoreBtn.setAttribute('aria-expanded', 'false');
      _trapDeactivate('score');
    }
    if (scoreBtn && scoreModal) {
      scoreBtn.addEventListener('click', function () {
        scoreModal.removeAttribute('hidden');
        scoreBtn.setAttribute('aria-expanded', 'true');
        _trapActivate('score', scoreModal.querySelector('.gop-score-modal'));
      });
      if (closeScoreBtn) closeScoreBtn.addEventListener('click', closeScoreDetails);
      if (doneScoreBtn) doneScoreBtn.addEventListener('click', closeScoreDetails);      scoreModal.addEventListener('click', function (e) {
        if (e && e.target === scoreModal) closeScoreDetails();
      });

    }

    // COVERAGE DETAILS: the hero bar answers "why this band", so it follows the
    // score modal's contract exactly (hidden overlay, backdrop click, ✕/Done,
    // focus trap keyed 'coverage').
    var covBtn = container.querySelector('#btn-coverage-details');
    var covModal = container.querySelector('#gop-coverage-details-modal');
    var closeCovBtn = container.querySelector('#btn-close-coverage-details');
    var doneCovBtn = container.querySelector('#btn-done-coverage-details');
    function closeCoverageDetails() {
      if (covModal) covModal.setAttribute('hidden', '');
      if (covBtn) covBtn.setAttribute('aria-expanded', 'false');
      _trapDeactivate('coverage');
    }
    if (covBtn && covModal) {
      covBtn.addEventListener('click', function () {
        covModal.removeAttribute('hidden');
        covBtn.setAttribute('aria-expanded', 'true');
        _trapActivate('coverage', covModal.querySelector('.gop-score-modal'));
      });
      if (closeCovBtn) closeCovBtn.addEventListener('click', closeCoverageDetails);
      if (doneCovBtn) doneCovBtn.addEventListener('click', closeCoverageDetails);
      covModal.addEventListener('click', function (e) {
        if (e && e.target === covModal) closeCoverageDetails();
      });
    }

    // "What this scenario adds" — opened by the readiness SUMMARY TEXT and by
    // the inline ⓘ beside it. Both triggers drive the SAME overlay and both
    // carry `aria-expanded`, so whichever opened it is the one that reads true
    // and the one focus returns to. Follows the score modal's contract exactly
    // (hidden overlay, backdrop-click, ✕/Done, trap keyed 'scenario'), and is
    // wired HERE rather than at first render because the HUD re-renders on every
    // matrix change — a trigger bound once stops opening, the failure the
    // anatomy modal already records once.
    var extraModal = container.querySelector('#gop-scenario-extra-modal');
    var extraTriggers = [
      { el: container.querySelector('#btn-readiness-extra') },
      { el: container.querySelector('#btn-readiness-extra-why') }
    ];
    if (extraModal) {
      // Remember WHICH trigger opened it: with two of them, a close that only
      // hides the overlay leaves the button that opened it reading
      // aria-expanded="true" forever — the button then lies about its own state.
      var extraOpenedBy = null;
      var closeScenarioExtra = function () {
        extraModal.setAttribute('hidden', '');
        if (extraOpenedBy) extraOpenedBy.setAttribute('aria-expanded', 'false');
        extraOpenedBy = null;
        _trapDeactivate('scenario');
      };
      var openScenarioExtra = function (trigger) {
        extraOpenedBy = trigger;
        extraModal.removeAttribute('hidden');
        if (trigger) trigger.setAttribute('aria-expanded', 'true');
        _trapActivate('scenario', extraModal.querySelector('.gop-score-modal'));
      };
      for (var xt = 0; xt < extraTriggers.length; xt++) {
        (function (trigger) {
          if (!trigger || !trigger.addEventListener) return;
          trigger.addEventListener('click', function () { openScenarioExtra(trigger); });
        })(extraTriggers[xt].el);
      }
      var closeExtraBtn = container.querySelector('#btn-close-scenario-extra');
      var doneExtraBtn = container.querySelector('#btn-done-scenario-extra');
      if (closeExtraBtn) closeExtraBtn.addEventListener('click', closeScenarioExtra);
      if (doneExtraBtn) doneExtraBtn.addEventListener('click', closeScenarioExtra);
      extraModal.addEventListener('click', function (e) {
        if (e && e.target === extraModal) closeScenarioExtra();
      });
    }

    // The strategy comparison opens from the savings banner, and follows the
    // score modal's contract exactly: aria-expanded on the trigger, `hidden` on
    // the overlay, backdrop-click and ✕/Done to close, and a focus trap keyed
    // 'compare'. It is wired HERE rather than at first render because the
    // banner is re-rendered on every matrix change — a banner bound once is a
    // banner that stops opening, the same failure the anatomy modal records.
    var compareBtn = container.querySelector('#btn-compare-strategies');
    var compareModal = container.querySelector('#gop-compare-modal');
    var closeCompareBtn = container.querySelector('#btn-close-compare');
    var doneCompareBtn = container.querySelector('#btn-done-compare');
    var dismissCompareHowBtn = container.querySelector('#btn-dismiss-compare-how');
    function closeStrategyCompare() {
      if (compareModal) compareModal.setAttribute('hidden', '');
      if (compareBtn) compareBtn.setAttribute('aria-expanded', 'false');
      _trapDeactivate('compare');
    }
    if (compareBtn && compareModal) {
      compareBtn.addEventListener('click', function () {
        compareModal.removeAttribute('hidden');
        compareBtn.setAttribute('aria-expanded', 'true');
        _trapActivate('compare', compareModal.querySelector('.gop-score-modal'));
      });
      if (closeCompareBtn) closeCompareBtn.addEventListener('click', closeStrategyCompare);
      if (doneCompareBtn) doneCompareBtn.addEventListener('click', closeStrategyCompare);
      if (dismissCompareHowBtn) dismissCompareHowBtn.addEventListener('click', function (e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        try { localStorage.setItem('td_gop_compare_how_dismissed', '1'); } catch (_) {}
        var sec = dismissCompareHowBtn.closest ? dismissCompareHowBtn.closest('.gop-score-explain') : null;
        if (sec && sec.parentNode) sec.parentNode.removeChild(sec);
      });
      compareModal.addEventListener('click', function (e) {
        if (e && e.target === compareModal) closeStrategyCompare();
      });
    }

    var openPackBtn = container.querySelector('#btn-open-sim-pack');
    var packModal = container.querySelector('#pack-summary-modal');
    var closePackBtn = container.querySelector('#btn-close-pack-summary');
    var donePackBtn = container.querySelector('#btn-done-pack-summary');
    var copyChecklistBtn = container.querySelector('#btn-copy-checklist');

    if (openPackBtn && packModal) {
      openPackBtn.addEventListener('click', function () {
        packModal.removeAttribute('hidden');
        _trapActivate('pack', packModal.querySelector('.pack-summary-modal'));
      });
    }
    // The Pack Load Map opens its OWN shared fullscreen modal through the
    // `window.GearLoadMap` bridge (this panel is an inlined include and cannot
    // import the module). Resolved at CALL TIME, not captured here, because a
    // module script has no defined order against an inlined include. Read-only:
    // it never writes to the pack, so there is no refresh to run afterwards.
    //
    // The projected pack TRAVELS with the call. The map's own default population
    // is the ticked `td_gear_checklist`, and a live simulator's recommendations
    // are in this panel's in-memory state and never reach that key — so opening
    // the map from here without an argument showed an empty bag beside a full set
    // of recommendations (user report). `_simLoadMapPopulation()` is the SAME
    // projection the Pack Summary renders, so the two surfaces cannot now
    // describe different packs.
    var openLoadMapBtn = container.querySelector('#btn-open-sim-loadmap');
    if (openLoadMapBtn) {
      openLoadMapBtn.addEventListener('click', function () {
        var bridge = (typeof window !== 'undefined' && window.GearLoadMap) || null;
        if (!bridge || typeof bridge.open !== 'function') return;
        var population = null;
        try { population = _simLoadMapPopulation(); } catch (_) { population = null; }
        if (!population || !population.rows.length) return;
        try { bridge.open(population); } catch (_) { /* no modal host — stay put */ }
      });
    }
    if (closePackBtn && packModal) {
      closePackBtn.addEventListener('click', function () { packModal.setAttribute('hidden', ''); _trapDeactivate('pack'); });
    }
    if (donePackBtn && packModal) {
      donePackBtn.addEventListener('click', function () { packModal.setAttribute('hidden', ''); _trapDeactivate('pack'); });
    }
    // Shared Print / PDF wiring — the footer's own button AND any external
    // [data-gop-print-summary] embed under this container.
    _wirePackSummaryPrint(container);
    if (copyChecklistBtn) {
      copyChecklistBtn.addEventListener('click', function () {
        var lines = [_t('panel.gearOptimizer.packListHeader', '--- UL TRIP PLANNER PACK LIST ---')];
        lines.push(_t('panel.gearOptimizer.conditions', 'Conditions:') + ' ' + _simTemp + '°C · ' + _simWeatherLabel() + ' · ' + _tripStyle());
        var matchedTemp = _tempByKey(_bandForTemp(_simTemp)) || TEMPS[3];
        var targetAct = !_activitiesPluginEnabled() ? 'any'
          : (_activeAct === 'all' ? 'hiking' : _activeAct);
        for (var k = 0; k < TAXONOMY.ORDER.length; k++) {
          var cKey = TAXONOMY.ORDER[k];
          if (!_catInShape(cKey, true)) continue;
          var catAct = _catHasActivityAxis(cKey) ? targetAct : 'any';
          var catItems = _tablePackItems(cKey, matchedTemp.key, catAct);
          if (catItems.length) {
            lines.push('\n[' + cKey.toUpperCase() + ']');
            for (var i = 0; i < catItems.length; i++) {
              lines.push('[ ] ' + catItems[i].name + ' (' + catItems[i].wt + ')');
            }
          }
        }
        var text = lines.join('\n');
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text);
          if (typeof window.globalShowToast === 'function') window.globalShowToast(_t('panel.gearOptimizer.toastChecklistCopied', '📋 Checklist copied to clipboard!'));
        } else {
          if (typeof window.globalShowToast === 'function') window.globalShowToast(_t('panel.gearOptimizer.toastChecklistCopied2', 'Checklist copied!'));
        }
      });
    }

    var more = container.querySelectorAll('[data-m-more]');
    for (var mi = 0; mi < more.length; mi++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          _expandedCells[btn.getAttribute('data-m-more')] = true;
          _softRefreshAll();
        });
      })(more[mi]);
    }
    var addBtns = container.querySelectorAll('[data-m-add]');
    for (var ai = 0; ai < addBtns.length; ai++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          // The + button opens the CREATE-ITEM dialog prefilled with the
          // cell's context — category, temperature band, activity and layer
          // subcategory (user request: "+ assign gear from closet should open
          // the create item dialog"). The user types a name and saves.
          var ctx = _matrixCtx[Number(btn.getAttribute('data-m-add'))];
          _openNewItemFlow(_activeCat, ctx.tempKey, ctx.actKey, ctx.layer, null, ctx.sub);
        });
      })(addBtns[ai]);
    }

    var chips = container.querySelectorAll('.gop-chip');
    for (var ch = 0; ch < chips.length; ch++) {
      (function (chip) {
        // CLICK opens the item popover. There is deliberately NO hover
        // trigger: a matrix cell is a moving target under the pointer, so
        // opening on `mouseover` meant the dialog appeared and vanished as
        // the cursor crossed adjacent cells, and the user could never rest
        // on one to read it (user request: "don't show the item details when
        // hovering over cells anymore. the user needs to click on them").
        // The chip is `role=button` + `tabindex=0`, so this and the
        // keydown below are the same action for mouse and keyboard.
        chip.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          var cid = chip.getAttribute('data-chip-id');
          var csug = chip.getAttribute('data-chip-sug');
          var sameOpen = _chipPopItem &&
            ((cid && _chipPopItem.id === Number(cid)) || (csug && _chipPopItem.sug === csug));
          if (sameOpen) _chipPopClose(); else _chipPopOpen(chip);
        });
        // Keyboard activation (chips are role=button + tabindex=0): Enter /
        // Space open the same item popover.
        chip.addEventListener('keydown', function (e) {
          if (e.target !== chip) return;
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          var cid3 = chip.getAttribute('data-chip-id');
          var csug3 = chip.getAttribute('data-chip-sug');
          var sameOpenK = _chipPopItem && ((cid3 && _chipPopItem.id === Number(cid3)) || (csug3 && _chipPopItem.sug === csug3));
          if (sameOpenK) _chipPopClose(); else _chipPopOpen(chip);
        });
      })(chips[ch]);
    }
  }

  function _wireDocListeners() {
    if (_docWired || typeof document === 'undefined') return;
    _docWired = true;
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        _chipPopClose();
        _closeSwapDialog();
        _trapDeactivate('score');
        _trapDeactivate('coverage');
        _trapDeactivate('scenario');
        _trapDeactivate('anatomy');
        _trapDeactivate('pack');
        _trapDeactivate('swap');
        var slot = window.__gopSlotEl;
        if (slot && slot.querySelector) {
          var op = slot.querySelector('#gop-overflow-popover');
          var ob = slot.querySelector('#gop-overflow-btn');
          if (op) op.setAttribute('hidden', '');
          if (ob) ob.setAttribute('aria-expanded', 'false');
          var scoreM = slot.querySelector('#gop-score-details-modal');
          if (scoreM) scoreM.setAttribute('hidden', '');
          var scoreTrigger = slot.querySelector('#btn-score-details');
          if (scoreTrigger) scoreTrigger.setAttribute('aria-expanded', 'false');
          var covM = slot.querySelector('#gop-coverage-details-modal');
          if (covM) covM.setAttribute('hidden', '');
          var covTrigger = slot.querySelector('#btn-coverage-details');
          if (covTrigger) covTrigger.setAttribute('aria-expanded', 'false');
          var extraM = slot.querySelector('#gop-scenario-extra-modal');
          if (extraM) extraM.setAttribute('hidden', '');
          var extraTrigs = slot.querySelectorAll('#btn-readiness-extra, #btn-readiness-extra-why');
          for (var et = 0; et < extraTrigs.length; et++) extraTrigs[et].setAttribute('aria-expanded', 'false');
          var compareM = slot.querySelector('#gop-compare-modal');
          if (compareM) compareM.setAttribute('hidden', '');
          var compareTrigger = slot.querySelector('#btn-compare-strategies');
          if (compareTrigger) compareTrigger.setAttribute('aria-expanded', 'false');
          var anatomyM = slot.querySelector('#anatomy-modal');
          if (anatomyM) anatomyM.setAttribute('hidden', '');
          var packM = slot.querySelector('#pack-summary-modal');
          if (packM) packM.setAttribute('hidden', '');
          var pickers = slot.querySelectorAll('.sim-popover-picker');
          for (var p = 0; p < pickers.length; p++) pickers[p].classList.remove('open');
          var fmEsc = slot.querySelector('#gop-filter-menu');
          if (fmEsc) fmEsc.setAttribute('hidden', '');
          var fpbEsc = slot.querySelector('#gop-filter-pill');
          if (fpbEsc) fpbEsc.setAttribute('aria-expanded', 'false');
        }
      }
    });
    document.addEventListener('click', function (ev) {
      var slot = window.__gopSlotEl;
      if (!slot || !slot.querySelector) return;
      var op = slot.querySelector('#gop-overflow-popover');
      var ow = slot.querySelector('#gop-overflow-wrap');
      var ob = slot.querySelector('#gop-overflow-btn');
      if (op && !op.hasAttribute('hidden') && ow && ev && ev.target &&
          typeof ev.target.closest === 'function' && typeof ow.contains === 'function') {
        if (!ow.contains(ev.target)) {
          op.setAttribute('hidden', '');
          if (ob) ob.setAttribute('aria-expanded', 'false');
        }
      }
      var fm = slot.querySelector('#gop-filter-menu');
      var fw = slot.querySelector('#gop-filter-wrap');
      var fpb = slot.querySelector('#gop-filter-pill');
      if (fm && !fm.hasAttribute('hidden') && fw && ev && ev.target &&
          typeof ev.target.closest === 'function' && typeof fw.contains === 'function') {
        if (!fw.contains(ev.target)) {
          fm.setAttribute('hidden', '');
          if (fpb) fpb.setAttribute('aria-expanded', 'false');
        }
      }
      var pickers = slot.querySelectorAll('.sim-popover-picker.open');
      for (var pi = 0; pi < pickers.length; pi++) {
        var pickerEl = pickers[pi];
        var parentPill = pickerEl.parentElement;
        if (parentPill && typeof parentPill.contains === 'function' && ev && ev.target) {
          if (!parentPill.contains(ev.target)) {
            pickerEl.classList.remove('open');
          }
        }
      }
    });
    // The popover is CLICK-opened, so it is dismissed like a dialog: a click
    // outside it, Escape, the owning chip again, or one of its own actions.
    // It used to close on `mouseout` 180ms after the pointer left the chip,
    // which is right for a hover card and actively wrong for a click-opened
    // one — the dialog vanished the instant the user moved the mouse to
    // read it or reach its buttons.
    document.addEventListener('click', function (ev) {
      var pop = _popEl();
      if (!pop || !pop.classList.contains('gop-open')) return;
      if (_chipPopOwns(ev && ev.target)) return;
      _chipPopClose();
    });
  }

  // ═══ Refresh / Mount / Unmount / GetContent ═════════════════════════════
  function _updateGearBadge() {
    // Counted from the SAME list the panel renders (the closet), not from the
    // app store's own copy: two owners of one count let the badge say 31 over a
    // 29-row list.
    var count = 0;
    try {
      var items = _readClosetItems();
      count = Array.isArray(items) ? items.length : 0;
    } catch (_) { count = 0; }
    if (typeof window !== 'undefined' && window.globalAppEventBus &&
      typeof window.globalAppEventBus.emit === 'function') {
      try {
        window.globalAppEventBus.emit('gear:updated', { tabId: 'gear-optimizer', count: count });
      } catch (_) { }
    }
    if (typeof window !== 'undefined' && window.appDataStore &&
      typeof window.appDataStore.notify === 'function') {
      try { window.appDataStore.notify('gear'); } catch (_) { }
    }
  }

  function _softRefreshAll(keepPickerId) {
    if (!_mountedSlot) return;
    var slot = _mountedSlot;
    // Preserve search focus across the full rebuild: the input is destroyed
    // and recreated on every keystroke, so without this the user would lose
    // focus after the FIRST character (search would only ever capture one).
    var wasSearch = false;
    try {
      var ae = typeof document !== 'undefined' ? document.activeElement : null;
      wasSearch = !!(ae && ae.id === 'gop-search');
    } catch (_) { }
    // A rebuild replaces the panel's scroll regions (the matrix's horizontal
    // track, the scenario drawer's list), so editing or re-filtering a row
    // snapped the reader back to the first column / row. The sheet body itself
    // survives, so `_sharedPanel` restores each scroller by its PATH from the
    // slot (see `keepScroll` there) — rows change inside a scroller, never
    // above it.
    var scrollKeep = (typeof _S.captureScroll === 'function') ? _S : null;
    var savedScroll = scrollKeep ? scrollKeep.captureScroll(slot) : null;
    _chipPopClose();
    _trapReset(); // dialogs are re-rendered hidden — drop any stale traps
    slot.innerHTML = _buildHtml(window.__gopProps || {});
    _ensureChipPop(slot);
    _ensureSwapDialog(slot);
    _bindEvents(slot, window.__gopProps || {});
    _updateGearBadge();
    if (wasSearch) {
      var ni = slot.querySelector('#gop-search');
      if (ni && typeof ni.focus === 'function') {
        // `preventScroll` matters here: focusing an input scrolls it into
        // view, and the search bar sits at the TOP of the panel — so a refresh
        // fired while it had focus jumped the table back to row 1 even when no
        // scroller had been replaced.
        try { ni.focus({ preventScroll: true }); } catch (_) { try { ni.focus(); } catch (_) { } }
        try {
          var len = (ni.value || '').length;
          ni.setSelectionRange(len, len);
        } catch (_) { }
      }
    }
    if (scrollKeep && savedScroll) scrollKeep.restoreScroll(slot, savedScroll);
    if (keepPickerId) {
      var picker = slot.querySelector(keepPickerId);
      if (picker) picker.classList.add('open');
    }
  }

  // `_closetFetchDone` records a SUCCESS, not an attempt. It used to be set to
  // true BEFORE the RPC, so a first fetch that failed (offline, expired session)
  // marked the closet loaded forever: the panel stayed empty for the rest of the
  // session with no retry and nothing said. `unmount` clears it as well, so a
  // remount — including after an account switch — asks again. A closet already
  // in hand still short-circuits, so a remount costs no RPC.
  var _closetFetchDone = false;
  var _closetFetchInFlight = false;
  function _ensureClosetLoaded(slotEl, props) {
    if (_closetFetchDone || _closetFetchInFlight) return;
    var items = _readClosetItems();
    if (items && items.length) { _closetFetchDone = true; return; }
    if (!window.API || typeof window.API.rpc !== 'function') return;
    _closetFetchInFlight = true;
    // Same epoch guard and same single-writer rule as the refresh above: a
    // fetch that a mutation overtook is dropped, and a fetch that survives
    // writes through the store instead of the raw global.
    var closetToken2 = (window.gearClosetStore && typeof window.gearClosetStore.mutationToken === 'function')
      ? window.gearClosetStore.mutationToken() : null;
    window.API.rpc('getGearLibraryFull').then(function (data) {
      _closetFetchInFlight = false;
      // AN EMPTY ARRAY IS A SUCCESS, and it is also an ANSWER: the closet really
      // holds nothing. `data.length` made the panel ignore that answer (so the
      // last deleted item stayed on screen from the cached global) and left the
      // success latch unset (so every remount re-asked). Latching `[]` and
      // writing it clears the stale cache through the store.
      if (!Array.isArray(data)) return;
      if (closetToken2 !== null && window.gearClosetStore &&
          typeof window.gearClosetStore.isTokenCurrent === 'function' &&
          !window.gearClosetStore.isTokenCurrent(closetToken2)) return;
      if (window.gearClosetStore && typeof window.gearClosetStore.write === 'function') {
        window.gearClosetStore.write(data);
      } else {
        try { window.cachedGearItems = data; } catch (_) { }
      }
      _closetFetchDone = true;
      if (_mountedSlot) _softRefreshAll();
    }).catch(function () {
      // Stay UNLATCHED: the next mount retries instead of the panel reporting an
      // empty closet it never managed to read.
      _closetFetchInFlight = false;
    });
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    window.__gopSlotEl = slotEl;
    window.__gopProps = props;
    _mountedSlot = slotEl;
    _wireDocListeners();
    _ensureClosetLoaded(slotEl, props);
    slotEl.innerHTML = _buildHtml(props);
    _ensureChipPop(slotEl);
    _ensureSwapDialog(slotEl);
    _bindEvents(slotEl, props);
    _updateGearBadge();
    // A caller can ask for the strategy comparison directly (the gear card's
    // plan note does), so the panel opens on the answer it was opened for
    // instead of on the matrix behind it. The flag is consumed once, so a
    // later refresh for an unrelated reason does not re-open a dialog the
    // reader closed.
    if (props && props.openCompare) {
      try {
        var compareModalEl = slotEl.querySelector('#gop-compare-modal');
        var compareBtnEl = slotEl.querySelector('#btn-compare-strategies');
        if (compareModalEl) {
          compareModalEl.removeAttribute('hidden');
          if (compareBtnEl) compareBtnEl.setAttribute('aria-expanded', 'true');
          _trapActivate('compare', compareModalEl.querySelector('.gop-score-modal'));
        }
      } catch (_) { /* the panel still opens; the dialog is the optional part */ }
      try { props.openCompare = false; } catch (_) {}
    }
  }

  function unmount() {
    window.__gopSlotEl = null;
    window.__gopProps = null;
    _mountedSlot = null;
    // The next mount re-asks (a closet in hand still short-circuits, so this is
    // free) — a failed fetch or a different session must not inherit the last
    // mount's latch.
    _closetFetchDone = false;
    _chipPopClose();
    // A comparison opened from ANOTHER surface is not this mount's to outlive:
    // the panel going away must not leave an overlay on <body>.
    if (_sharedCompareOverlay) _sharedCompareClose(false);
    // Same for the scroll lock the swap drawer owns: a panel that unmounts
    // while its dialog is open must not leave the page frozen behind it.
    _closeGpSwapDrawer();
    _trapReset();
  }

  function refresh(slotEl, props) {
    // A refresh is not a navigation: rebuild, then put the reader's scroll
    // back (`_sharedPanel.captureScroll`). `_softRefreshAll` does the same for
    // in-place rebuilds; this covers the shell's refreshActive path.
    var keep = (typeof _S.captureScroll === 'function') ? _S.captureScroll(slotEl) : null;
    mount(slotEl, props);
    if (keep) _S.restoreScroll(slotEl, keep);
  }

  var GearOptimizerPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (props) { return _buildHtml(props); },
    // The companion pill's effect as ONE answer — does the trip this scenario
    // describes pack Companion gear? Other surfaces (and the tests) ask this
    // rather than re-deriving the rule the pill owns.
    companionInPack: function () { return _catInShape('Companion', true); },
    // Shareable pack-summary seams (user: "so I can call it from other
    // places") — the SAME builders/wiring the modal itself uses:
    //   getPackSummaryBodyHtml({ listId? })    → .summary-modal-body HTML
    //   getPrintPackSummaryButtonHtml({ id? }) → Print / PDF button HTML
    //   wirePackSummaryPrint(root)             → bind [data-gop-print-summary]
    //   printPackSummary()                     → print it from anywhere
    getPackSummaryBodyHtml: function (opts) { return _packSummaryBodyHtml(null, opts && opts.listId); },
    getPrintPackSummaryButtonHtml: function (opts) { return _printPackSummaryButtonHtml(opts); },
    wirePackSummaryPrint: function (root) { _wirePackSummaryPrint(root); },
    printPackSummary: function () { _printPackSummary(); },
    // Shareable strategy comparison (user request: "make the modal shareable so
    // we don't need to open the gear optimizer") — the SAME model, markup and
    // wiring as the panel's own dialog:
    //   planComparisonHtml(opts?) → overlay markup, '' when weights are unknown
    //   openPlanComparison(opts?) → teleport it over any surface; false if none
    //   closePlanComparison()     → close it from the surface that opened it
    planComparisonHtml: function (opts) { return planComparisonHtml(opts); },
    openPlanComparison: function (opts) { return openPlanComparison(opts); },
    closePlanComparison: function () { return _sharedCompareClose(); }
  };

  if (typeof window !== 'undefined') {
    window.GearOptimizerPanel = GearOptimizerPanel;
    // Global soft-refresh trigger — external callers (e.g. the gear dialog's
    // post-save callback) re-render the mounted panel.
    window._triggerGopRefresh = function () {
      _softRefreshAll();
    };
  }

  try {
    if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.registerHandler === 'function') {
      window.OfflineQueueService.registerHandler('gear_item_edit', function (payload) {
        var api = (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') ? window.API : (typeof window !== 'undefined' && window.parent && window.parent.API && typeof window.parent.API.rpc === 'function' ? window.parent.API : null);
        if (api && payload && payload.origName && payload.payload) {
          return api.rpc('editGearItemServer', payload.origName, payload.payload);
        }
        return Promise.resolve();
      });
    }
  } catch (_) {}
})();

