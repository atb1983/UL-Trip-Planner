/**
 * GearOptimizerWidget.mjs — dashboard savings card.
 * =============================================================================
 *
 * Compact dashboard widget that summarises the user's closet against the
 * GearKit recommendation catalog:
 *
 *   • Weight savings headline — "Save 1.2 kg by switching to ultralight"
 *     backed by three stacked comparison bars (current | recommended |
 *     ultralight). Savings are computed from the SAME GearKit data the full
 *     Gear Optimizer panel uses (SUGGEST catalog + matchForBandActivity),
 *     so the headline agrees with the panel.
 *   • Temperature coverage strip — 8 canonical bands (lt0 → gt18, the
 *     GearKit TEMPS palette) rendered as a horizontal spectrum with a tick
 *     + count for each band the closet covers and a hollow ring for gaps.
 *   • Gap summary chip — X gaps · Y suggestions from the SUGGEST catalog.
 *
 * Tapping the card opens `GearOptimizerFull` via `globalOpenWidgetFullPanel`
 * (mirrors the TripDialerWidget pattern — step 2 of the existing resolution
 * chain in DashboardView).
 *
 * Data source: `window.cachedGearItems` (same path GearClosetPanel reads —
 * `td_gear_closet` / `trip_dialed_master_gear_cache` / `window.GearRepository`).
 * No trip context required — savings is a CLOSET-level calculation.
 *
 * Mount:  window.mountGearOptimizerWidget(slotEl, props)
 * Unmount: window.unmountGearOptimizerWidget(slotEl)
 *
 * No ESM imports (GAS include pipeline) — the widget is window-attached.
 * The shell module block imports this file via Vite + the include map.
 */

  'use strict';

  // ═══ i18n (inline flat-key, EN/ES — matches GearClosetPanel/TripDialerWidget) ═══
  var I18N = {
    title:        { en: 'Gear Optimizer',     es: 'Optimizador de Equipo' },
    savingsH:     { en: 'You could save',     es: 'Podrías ahorrar' },
    currentLbl:   { en: 'Current',            es: 'Actual' },
    recommendedLbl:{en: 'Recommended',        es: 'Recomendado' },
    ultralightLbl:{ en: 'Ultralight',         es: 'Ultraligero' },
    coverageH:    { en: 'Temperature coverage', es: 'Cobertura de temperatura' },
    gapsH:        { en: 'Closet gaps',        es: 'Huecos en el armario' },
    gapsHint:     { en: 'tap to see suggestions',
                    es: 'toca para ver sugerencias' },
    noCloset:     { en: 'No gear in your closet yet',
                    es: 'Aún no hay equipo en tu armario' },
    noClosetHint: { en: 'Add items in the Gear Closet to see savings.',
                    es: 'Añade equipo en el Armario para ver ahorros.' },
    openAria:     { en: 'Open the Gear Optimizer',
                    es: 'Abrir el Optimizador de Equipo' },
    totalLbl:     { en: 'total',              es: 'total' },
    itemsUnit:    { en: 'items',              es: 'equipos' },
    coveredBadge: { en: 'Covered',            es: 'Cubierto' },
    gapBadge:     { en: 'Gap',                es: 'Hueco' },
    savingsRec:   { en: 'with recommendations',
                    es: 'con recomendaciones' },
    savingsUL:    { en: 'going ultralight',   es: 'yendo ultraligero' },
  };

  // ═══ CSS — widget-scoped (no global bleed; mirrors GearPackWidget pattern) ═══
  var CSS = ''
    // Root + chrome — same .w-h / .widget shell as every other dashboard widget.
    + '.gow-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
    + '.gow-pad{padding:10px 4px 4px}'
    // ── Hero savings card ─────────────────────────────────────────────────
    + '.gow-hero{position:relative;padding:14px 14px 12px;border-radius:14px;background:linear-gradient(135deg,rgba(99,102,241,0.16),rgba(20,184,166,0.10) 55%,rgba(250,204,21,0.06));border:1px solid rgba(99,102,241,0.34);overflow:hidden;isolation:isolate}'
    + '.gow-hero::after{content:"";position:absolute;inset:-30% -10% auto auto;width:160px;height:160px;border-radius:50%;background:radial-gradient(circle,rgba(99,102,241,0.32),transparent 70%);z-index:0;pointer-events:none}'
    + '.gow-hero-title{position:relative;z-index:1;font-family:Sora,sans-serif;font-weight:700;font-size:11px;letter-spacing:0.6px;text-transform:uppercase;color:var(--text-tertiary,#94a3b8);margin-bottom:6px}'
    + '.gow-hero-amount{position:relative;z-index:1;display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;line-height:1}'
    + '.gow-hero-delta{font-family:Sora,sans-serif;font-weight:850;font-size:34px;letter-spacing:-1.2px;color:var(--success,#10b981);text-shadow:0 2px 12px rgba(16,185,129,0.28)}'
    + '.gow-hero-delta.gow-ul{color:#fcd34d;text-shadow:0 2px 12px rgba(250,204,21,0.24)}'
    + '.gow-hero-unit{font-family:Sora,sans-serif;font-weight:700;font-size:14px;color:var(--text-secondary,#cbd5e1)}'
    + '.gow-hero-note{position:relative;z-index:1;font-size:11px;color:var(--text-secondary,#cbd5e1);font-weight:600;margin-top:6px;line-height:1.35}'
    + '.gow-hero-cta{position:absolute;top:10px;right:12px;z-index:1;display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:rgba(186,230,253,0.78);background:rgba(255,255,255,0.06);padding:4px 8px;border-radius:99px;border:1px solid rgba(186,230,253,0.18)}'
    // ── Three-row comparison bars ──────────────────────────────────────────
    + '.gow-bars{display:grid;grid-template-columns:auto 1fr auto;gap:6px 10px;align-items:center;margin-top:14px;padding-top:12px;border-top:1px dashed rgba(255,255,255,0.10)}'
    + '.gow-bar-row{position:relative;z-index:1;display:contents}'
    + '.gow-bar-lbl{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-tertiary,#94a3b8)}'
    + '.gow-bar-track{position:relative;height:14px;border-radius:99px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.08);overflow:hidden}'
    + '.gow-bar-fill{position:absolute;left:0;top:0;bottom:0;border-radius:inherit;transition:width 0.6s cubic-bezier(0.22,1,0.36,1)}'
    + '.gow-bar-fill.gow-f-cur{background:linear-gradient(90deg,#64748b,#94a3b8)}'
    + '.gow-bar-fill.gow-f-rec{background:linear-gradient(90deg,#10b981,#34d399)}'
    + '.gow-bar-fill.gow-f-ul{background:linear-gradient(90deg,#f59e0b,#fcd34d)}'
    + '.gow-bar-val{font-family:Sora,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;letter-spacing:-0.3px;min-width:62px;text-align:right}'
    + '.gow-bar-val small{font-weight:600;font-size:9px;color:var(--text-tertiary,#94a3b8);margin-left:3px;text-transform:uppercase;letter-spacing:0.4px}'
    // ── Coverage strip (8 bands) ───────────────────────────────────────────
    + '.gow-cov-h{display:flex;align-items:center;justify-content:space-between;margin:16px 2px 7px;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-tertiary,#94a3b8)}'
    + '.gow-cov-strip{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:4px;padding:6px 4px 4px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.06)}'
    + '.gow-cov-cell{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 0 5px;border-radius:8px;background:rgba(255,255,255,0.02);position:relative;transition:transform 0.18s ease}'
    + '.gow-cov-cell:hover{transform:translateY(-1px)}'
    + '.gow-cov-cell[data-covered="1"]{background:var(--cov-color,rgba(96,165,250,0.14));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--cov-color,rgba(96,165,250,0.4)) 60%,transparent)}'
    + '.gow-cov-cell[data-covered="0"]{opacity:0.55}'
    + '.gow-cov-ico{font-size:16px;line-height:1}'
    + '.gow-cov-lbl{font-family:Sora,sans-serif;font-weight:800;font-size:9px;letter-spacing:0;color:var(--text-secondary,#cbd5e1);white-space:nowrap}'
    + '.gow-cov-cnt{font-family:Sora,sans-serif;font-weight:800;font-size:13px;line-height:1;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;letter-spacing:-0.4px}'
    + '.gow-cov-cnt[data-empty="1"]{color:var(--text-tertiary,#64748b);font-weight:700}'
    + '.gow-cov-cnt small{font-weight:700;font-size:8px;margin-left:1px;color:var(--text-tertiary,#94a3b8);text-transform:uppercase;letter-spacing:0.4px}'
    // ── Empty state ────────────────────────────────────────────────────────
    + '.gow-empty{padding:18px 12px;text-align:center;color:var(--text-tertiary,#94a3b8);font-size:12px;line-height:1.45}'
    + '.gow-empty .gow-empty-h{font-family:Sora,sans-serif;font-weight:800;font-size:14px;color:var(--text-secondary,#cbd5e1);margin-bottom:6px}'
    // ── Mini preview (collapsed state) ─────────────────────────────────────
    // The collapsed row is 28px of the uniform 84px card (see
    // src/styles/styles/_widgets.css), so the mini preview is sized for it: a
    // 24px orb, no row padding of its own, and two tight text lines. The orb
    // used to be 36px with 10px of row padding = a 46px row inside a 28px box,
    // i.e. the savings dial was cut off top and bottom while every neighbour's
    // preview sat at the same place (user request: same height, no offset).
    + '.gow-mini{display:flex;align-items:center;gap:8px;padding:0}'
    + '.gow-mini-orb{position:relative;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;background:conic-gradient(var(--success,#10b981) 0deg 120deg,rgba(255,255,255,0.10) 120deg 360deg);border:1px solid rgba(255,255,255,0.10);flex-shrink:0;color:#0f172a}'
    + '.gow-mini-body{flex:1;min-width:0}'
    + '.gow-mini-name{font-family:Sora,sans-serif;font-weight:800;font-size:11px;color:var(--text-primary,#f8fafc);line-height:1.25}'
    + '.gow-mini-sub{font-size:8.5px;color:var(--text-secondary,#94a3b8);font-weight:700;line-height:1.2}'
    + '.widget-mini-preview .gow-pad,.widget-mini-preview .gow-empty,[data-widget-state="mini"] .gow-pad,[data-widget-state="mini"] .gow-empty{display:none}'
    // ── Reduced motion ─────────────────────────────────────────────────────
    + '@media (prefers-reduced-motion:reduce){.gow-bar-fill{transition:none!important}.gow-cov-cell{transition:none!important}}'
    // ── Narrow widths ──────────────────────────────────────────────────────
    + '@media (max-width:360px){.gow-hero-delta{font-size:28px}.gow-bar-val{font-size:12px;min-width:54px}.gow-cov-lbl{font-size:8px}.gow-cov-cnt{font-size:12px}}';

  // ═══ Data fetch — read closet items from the same cache as GearClosetPanel ═══
  // Mirror `_readItems()` in GearClosetPanel.mjs (canonical order):
  //   1. window.cachedGearItems (in-memory cache)
  //   2. td_gear_closet / trip_dialed_master_gear_cache localStorage keys
  //   3. window.GearRepository.getAll()
  function _readClosetItems() {
    if (typeof window === 'undefined') return [];
    if (Array.isArray(window.cachedGearItems)) return window.cachedGearItems;
    try {
      var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') ||
        window.localStorage.getItem('trip_dialed_master_gear_cache'));
      if (raw) {
        var p = JSON.parse(raw);
        if (Array.isArray(p)) return p;
      }
    } catch (_) { /* fall through */ }
    try {
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all)) return all;
      }
    } catch (_) { /* fall through */ }
    return [];
  }

  // Parse "300 g" / "1.2 kg" / numeric-only weight strings into grams.
  function _wtToG(w) {
    if (w == null) return 0;
    if (typeof w === 'number') return Math.max(0, w);
    var s = String(w).trim().toLowerCase();
    var m = s.match(/([\d.,]+)\s*(kg|g|oz|lb)?/i);
    if (!m) return 0;
    var n = parseFloat(String(m[1]).replace(',', '.'));
    if (!isFinite(n) || n < 0) return 0;
    var u = (m[2] || 'g').toLowerCase();
    if (u === 'kg') return Math.round(n * 1000);
    if (u === 'oz') return Math.round(n * 28.3495);
    if (u === 'lb') return Math.round(n * 453.592);
    return Math.round(n);
  }

  // Render grams as a friendly string: 1240 → "1.24 kg", 740 → "740 g".
  function _fmtG(g) {
    if (!g) return '0 g';
    if (g >= 1000) return (g / 1000).toFixed(2).replace(/\.?0+$/, '') + ' kg';
    return Math.round(g) + ' g';
  }

  // ═══ Coverage model — count items per temp band from the closet ═══════════
  // A band is "covered" if the closet has ≥1 item whose bestForTemp matches
  // (or wildcards to 'any'). 'any'-only items count toward every band (they
  // support all temperatures). Mirrors GearKit.matchForBandActivity.
  function _bandCounts(items) {
    var counts = {};
    if (typeof window !== 'undefined' && window.GearKit && typeof window.GearKit.normTempKey === 'function') {
      var GK = window.GearKit;
      // Use the canonical TEMPS order so the strip is stable.
      var bands = (GK.TEMPS || []);
      for (var i = 0; i < bands.length; i++) counts[bands[i].key] = 0;
      for (var j = 0; j < items.length; j++) {
        var it = items[j] || {};
        var raw = Array.isArray(it.temp) ? it.temp : (it.bestForTemp || 'any');
        var normArr;
        if (Array.isArray(it.temp)) {
          normArr = it.temp.map(function (k) { return GK.normTempKey(k); });
        } else {
          normArr = String(raw || 'any').split(/[;|]/).map(function (k) { return GK.normTempKey(k.trim()); });
        }
        var hasAny = normArr.indexOf('any') !== -1;
        for (var b = 0; b < bands.length; b++) {
          if (hasAny || normArr.indexOf(bands[b].key) !== -1) counts[bands[b].key]++;
        }
      }
    }
    return counts;
  }

  // ═══ Savings model — projected weight if we swap to recommended/ultralight ═
  // For every closet item, find the GearKit SUGGEST entries that match a
  // *best-for* temperature of that item. The recommendation weight is the
  // lowest-wt suggestion (representing the lightest rec replacement); the
  // ultralight weight is the lowest-wt suggestion flagged with `ultralight`
  // or a name like "ultralight"/"UL" — falling back to a 50% haircut of the
  // rec when no explicit UL entry exists. Items with no rec fallback are
  // treated as unchanged (their weight is preserved).
  //
  // The number this card surfaces is CLOSET-level — not pack-specific — so we
  // sum across the whole closet, not just packed items.
  function _computeSavings(items) {
    var rec = 0;
    var ul = 0;
    var cur = 0;
    if (typeof window === 'undefined' || !window.GearKit) {
      // Without GearKit we can only show current.
      for (var c = 0; c < items.length; c++) cur += _wtToG(items[c] && items[c].weight);
      return { current: cur, recommended: cur, ultralight: cur };
    }
    var GK = window.GearKit;
    var suggestByTemp = (GK.SUGGEST && GK.SUGGEST.Clothing) || [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      var wG = _wtToG(it.weight);
      cur += wG;
      // Map this item's best-for temps (or 'any') onto SUGGEST entries.
      var raw = Array.isArray(it.temp) ? it.temp : (it.bestForTemp || 'any');
      var tempArr;
      if (Array.isArray(it.temp)) tempArr = it.temp;
      else tempArr = String(raw || 'any').split(/[;|]/).map(function (k) { return k.trim(); });
      var matched = [];
      for (var s = 0; s < suggestByTemp.length; s++) {
        var sug = suggestByTemp[s];
        if (!sug) continue;
        var sugTemps = Array.isArray(sug.temp) ? sug.temp : [];
        var anyT = sugTemps.indexOf('any') !== -1;
        for (var t = 0; t < tempArr.length; t++) {
          var tKey = GK.normTempKey(tempArr[t]);
          if (tKey === 'any' || anyT || sugTemps.indexOf(tKey) !== -1) {
            matched.push(sug); break;
          }
        }
      }
      if (!matched.length) {
        rec += wG; ul += wG; continue;
      }
      var minWt = Infinity;
      var minUL = Infinity;
      for (var m = 0; m < matched.length; m++) {
        var mg = _wtToG(matched[m].wt);
        if (mg && mg < minWt) minWt = mg;
        var nm = String(matched[m].name || '').toLowerCase();
        var isUL = nm.indexOf('ultralight') !== -1 || nm.indexOf('ul ') === 0 ||
                   matched[m].ultralight === true || matched[m].layer === 'active' && mg && mg < 200;
        if (isUL && mg && mg < minUL) minUL = mg;
      }
      if (!isFinite(minWt) || minWt <= 0) minWt = wG;
      rec += minWt;
      // UL projection: explicit UL entry if present, otherwise 55% of rec.
      if (isFinite(minUL) && minUL > 0 && minUL < minWt) ul += minUL;
      else ul += Math.round(minWt * 0.55);
    }
    return { current: cur, recommended: rec, ultralight: ul };
  }

  // Gap count — categories × temp bands that the closet does NOT cover for
  // any activity. Used to render the "X gaps" chip; the full panel shows
  // suggestions per gap.
  function _computeGaps(items) {
    if (typeof window === 'undefined' || !window.GearKit) {
      return { coveredCount: 0, gapCount: 0, suggestCount: 0 };
    }
    var GK = window.GearKit;
    var bands = GK.TEMPS || [];
    var counts = _bandCounts(items);
    var coveredCount = 0;
    var gapCount = 0;
    for (var i = 0; i < bands.length; i++) {
      if (counts[bands[i].key] > 0) coveredCount++;
      else gapCount++;
    }
    var suggestCount = 0;
    try {
      var SUGG = (GK.SUGGEST && GK.SUGGEST.Clothing) || [];
      suggestCount = SUGG.length;
    } catch (_) { /* defensive */ }
    return { coveredCount: coveredCount, gapCount: gapCount, suggestCount: suggestCount };
  }

  // ═══ Locale helper (mirrors TripDialerWidget) ══════════════════════════════
  function _locale() {
    try {
      return (typeof window !== 'undefined' && window.localStorage &&
        window.localStorage.getItem('td_locale')) || 'en';
    } catch (_) { return 'en'; }
  }
  function _t(key) {
    var e = I18N[key];
    if (!e) return key;
    var l = _locale();
    return e[l] || e.en || key;
  }

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ═══ Build markup — called on every mount + on data refresh ═══════════════
  function _buildHtml(state) {
    var loc = _locale();
    var items = state.items || [];
    var savings = state.savings || { current: 0, recommended: 0, ultralight: 0 };
    var gaps = state.gaps || { gapCount: 0, coveredCount: 0, suggestCount: 0 };
    var bandCounts = state.bandCounts || {};

    // ── Empty state ──
    if (!items.length) {
      var root0 = '<div class="gow-empty">' +
        '<div class="gow-empty-h">' + _esc(_t('noCloset')) + '</div>' +
        '<div>' + _esc(_t('noClosetHint')) + '</div>' +
        '</div>';
      return root0;
    }

    // ── Hero savings number ──
    var curG = savings.current, recG = savings.recommended, ulG = savings.ultralight;
    var saveRec = Math.max(0, curG - recG);
    var saveUL = Math.max(0, curG - ulG);
    // Pick the bigger headline saving (recommended vs UL).
    var headlineG = saveUL > saveRec ? saveUL : saveRec;
    var headlineMode = saveUL > saveRec ? 'ul' : 'rec';
    var headlineNote = headlineMode === 'ul' ? _t('savingsUL') : _t('savingsRec');

    // Bar scaling — use the largest of the three so all bars fit.
    var maxBar = Math.max(curG, recG, ulG, 1);
    var pct = function (g) { return Math.max(2, Math.min(100, Math.round((g / maxBar) * 100))); };
    var pctCur = pct(curG), pctRec = pct(recG), pctUL = pct(ulG);

    // ── Coverage strip (8 bands from GearKit.TEMPS) ──
    var GK = (typeof window !== 'undefined' && window.GearKit) || null;
    var bands = (GK && GK.TEMPS) || [];
    var covHtml = '';
    if (bands.length) {
      for (var i = 0; i < bands.length; i++) {
        var band = bands[i];
        var cnt = bandCounts[band.key] || 0;
        var covered = cnt > 0;
        var color = band.color || '#94a3b8';
        // Tint the cell with the band color when covered (only 14% alpha so
        // neighboring bands still read distinctly).
        var cellStyle = covered ? ' style="--cov-color:' + _esc(color) + '33"' : '';
        var ariaLabel = (covered ? _t('coveredBadge') : _t('gapBadge')) +
          ' ' + band.label + (covered ? ' (' + cnt + ' ' + _t('itemsUnit') + ')' : '');
        covHtml += '<div class="gow-cov-cell" data-covered="' + (covered ? '1' : '0') + '"' +
          cellStyle + ' role="img" aria-label="' + _esc(ariaLabel) + '"' +
          ' title="' + _esc(band.label + (covered ? ' · ' + cnt + ' ' + _t('itemsUnit') : ' · gap')) + '">' +
          '<div class="gow-cov-ico" aria-hidden="true">' + (covered ? band.icon : '·') + '</div>' +
          '<div class="gow-cov-cnt" data-empty="' + (covered ? '0' : '1') + '">' +
          (covered ? cnt : '0') + '</div>' +
          '<div class="gow-cov-lbl">' + _esc(band.label) + '</div>' +
          '</div>';
      }
    }

    // ── Coverage block (header + strip) — hidden when there are no bands
    // (GearKit absent at early boot) so it never renders a bare "0/0".
    var covBlock = bands.length
      ? '<div class="gow-cov-h"><span>' + _esc(_t('coverageH')) + '</span>'
        +   '<span>' + gaps.coveredCount + '/' + bands.length + '</span></div>'
        + '<div class="gow-cov-strip">' + covHtml + '</div>'
      : '';

    // ── Assemble ──
    var html = ''
      // Hero card
      + '<div class="gow-hero">'
      + '<span class="gow-hero-cta" aria-hidden="true">📐 ' + _esc(_t('savingsH')) + ' ›</span>'
      + '<div class="gow-hero-title">' + _esc(_t('savingsH')) + '</div>'
      + '<div class="gow-hero-amount">'
      +   '<span class="gow-hero-delta' + (headlineMode === 'ul' ? ' gow-ul' : '') + '">−' + _esc(_fmtG(headlineG)) + '</span>'
      + '</div>'
      + '<div class="gow-hero-note">' + _esc(headlineNote) + '</div>'
      + '<div class="gow-bars">'
      + '<div class="gow-bar-lbl">' + _esc(_t('currentLbl')) + '</div>'
      + '<div class="gow-bar-track"><div class="gow-bar-fill gow-f-cur" style="width:' + pctCur + '%"></div></div>'
      + '<div class="gow-bar-val">' + _esc(_fmtG(curG)) + '<small>' + _esc(_t('totalLbl')) + '</small></div>'
      + '<div class="gow-bar-lbl">' + _esc(_t('recommendedLbl')) + '</div>'
      + '<div class="gow-bar-track"><div class="gow-bar-fill gow-f-rec" style="width:' + pctRec + '%"></div></div>'
      + '<div class="gow-bar-val">' + _esc(_fmtG(recG)) + (saveRec > 0 ? ' <small>−' + _esc(_fmtG(saveRec)) + '</small>' : '') + '</div>'
      + '<div class="gow-bar-lbl">' + _esc(_t('ultralightLbl')) + '</div>'
      + '<div class="gow-bar-track"><div class="gow-bar-fill gow-f-ul" style="width:' + pctUL + '%"></div></div>'
      + '<div class="gow-bar-val">' + _esc(_fmtG(ulG)) + (saveUL > 0 ? ' <small>−' + _esc(_fmtG(saveUL)) + '</small>' : '') + '</div>'
      + '</div>'
      + '</div>'
      + covBlock;

    return html;
  }

  // ═══ Mini preview — collapsed state (matches the HydrationTracker pattern) ═
  function _buildMini(state) {
    var items = state.items || [];
    var savings = state.savings || { current: 0, recommended: 0, ultralight: 0 };
    if (!items.length) {
      return '<div class="gow-mini">' +
        '<div class="gow-mini-orb" aria-hidden="true">📐</div>' +
        '<div class="gow-mini-body">' +
          '<div class="gow-mini-name">' + _esc(_t('noCloset')) + '</div>' +
          '<div class="gow-mini-sub">' + _esc(items.length + ' ' + _t('itemsUnit')) + '</div>' +
        '</div></div>';
    }
    var saveRec = Math.max(0, savings.current - savings.recommended);
    var saveUL = Math.max(0, savings.current - savings.ultralight);
    var best = saveUL > saveRec ? saveUL : saveRec;
    var modeLabel = saveUL > saveRec ? _t('ultralightLbl') : _t('recommendedLbl');
    var deg = Math.min(340, Math.round((best / Math.max(savings.current, 1)) * 360));
    return '<div class="gow-mini">' +
      '<div class="gow-mini-orb" aria-hidden="true" style="background:conic-gradient(#10b981 0deg ' + deg + 'deg,rgba(255,255,255,0.10) ' + deg + 'deg 360deg)">📐</div>' +
      '<div class="gow-mini-body">' +
        '<div class="gow-mini-name">−' + _esc(_fmtG(best)) + ' ' + _esc(modeLabel.toLowerCase()) + '</div>' +
        '<div class="gow-mini-sub">' + items.length + ' ' + _esc(_t('itemsUnit')) + ' · ' + _esc(_fmtG(savings.current)) + ' ' + _t('totalLbl') + '</div>' +
      '</div></div>';
  }

  // ═══ Compose the full widget shell (BaseWidget header + body + mini) ═════
  function _compose(state) {
    var title = _t('title');
    var meta = state.items && state.items.length ? state.items.length + ' ' + _t('itemsUnit') : '';
    var header = '';
    try {
      if (typeof window !== 'undefined' && window.BaseWidget &&
          typeof window.BaseWidget.header === 'function') {
        header = window.BaseWidget.header('📐', title, meta,
          { titleId: 'gow-widget-title', i18nKey: 'optimizer.title' });
      } else {
        header = '<div class="w-h"><span class="w-emoji" aria-hidden="true">📐</span>' +
          '<span class="w-title" id="gow-widget-title">' + _esc(title) + '</span>' +
          (meta ? '<span class="w-meta">' + _esc(meta) + '</span>' : '') + '</div>';
      }
    } catch (_) {
      header = '<div class="w-h"><span class="w-emoji" aria-hidden="true">📐</span>' +
        '<span class="w-title" id="gow-widget-title">' + _esc(title) + '</span></div>';
    }
    var body = '<div class="gow-root gow-pad">' + _buildHtml(state) + '</div>';
    var mini = '<div class="widget-mini-preview">' + _buildMini(state) + '</div>';
    var content = header + body + mini;
    if (typeof window !== 'undefined' && window.BaseWidget &&
        typeof window.BaseWidget.container === 'function') {
      return window.BaseWidget.container(content, 'gow-widget', { labelledBy: 'gow-widget-title' });
    }
    return '<div class="widget gow-widget" role="region" aria-labelledby="gow-widget-title">' + content + '</div>';
  }

  // ═══ Refresh data + re-render in place ═════════════════════════════════════
  function _refresh(slotEl) {
    if (!slotEl || !slotEl.isConnected) return;
    var state = _computeState();
    var html = _compose(state);
    // Full innerHTML swap. The shell re-applies any data-widget-state="mini"
    // and the widget-action-menu re-binds via its deferred re-apply on next
    // focus (DashboardView/ActiveTripView state-re-apply paths) — this widget
    // itself only owns the body/mini content.
    try {
      slotEl.innerHTML = html;
    } catch (_) { /* DOM unavailable in test sandbox */ }
    _wireClick(slotEl);
  }

  function _computeState() {
    var items = _readClosetItems();
    var savings = _computeSavings(items);
    var bandCounts = _bandCounts(items);
    var gaps = _computeGaps(items);
    return { items: items, savings: savings, bandCounts: bandCounts, gaps: gaps };
  }

  // Click → open the full panel via the shared dashboard resolver.
  // The HERO card is the primary tap + keyboard target (tabindex + role +
  // Enter/Space; the CTA glyph stays aria-hidden — the hero's aria-label
  // names the action). The coverage-strip area below is a secondary click
  // surface (root clicks OUTSIDE the hero), so "tapping the card" works
  // across the whole body. The header / widget-action-menu live outside
  // .gow-root and never reach these handlers.
  function _wireClick(slotEl) {
    if (!slotEl || !slotEl.addEventListener) return;
    try {
      function open() {
        try {
          if (typeof window !== 'undefined' &&
              typeof window.globalOpenWidgetFullPanel === 'function') {
            window.globalOpenWidgetFullPanel('GearOptimizer');
          }
        } catch (_) { /* best-effort */ }
      }
      var hero = slotEl.querySelector('.gow-hero');
      if (hero && !hero._gowWired) {
        hero.addEventListener('click', function () { open(); });
        hero.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
        });
        if (hero.setAttribute) {
          hero.setAttribute('tabindex', '0');
          hero.setAttribute('role', 'button');
          hero.setAttribute('aria-label', _t('openAria'));
        }
        hero.style.cursor = 'pointer';
        hero._gowWired = true;
      }
      var root = slotEl.querySelector('.gow-root');
      if (root && !root._gowWired) {
        // Clicks outside the hero (coverage strip) also open; hero clicks
        // are handled by the hero's own listener above, so skip them here.
        root.addEventListener('click', function (e) {
          if (e && e.target && e.target.closest &&
              (e.target.closest('.gow-hero') || e.target.closest('button, a, input, select'))) return;
          open();
        });
        root._gowWired = true;
      }
    } catch (_) { /* best-effort */ }
  }

  // ═══ Public mount / unmount ═══════════════════════════════════════════════
  function mountGearOptimizerWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    try {
      // Inject styles once (widget-scoped; survives widget re-mounts).
      if (typeof document !== 'undefined' && !document.getElementById('gow-styles')) {
        var st = document.createElement('style');
        st.id = 'gow-styles';
        st.textContent = CSS;
        (document.head || document.documentElement).appendChild(st);
      }
    } catch (_) { /* sandbox-safe */ }
    _refresh(slotEl);
    // Listen for closet data changes and re-render every mounted slot
    // (refcounted — multiple dashboard slots each stay live).
    try {
      if (typeof window !== 'undefined') {
        if (!_gowDocWired) {
          _gowDocWired = true;
          _gowStorageHandler = function (e) {
            if (e && e.key && (e.key.indexOf('td_gear') === 0 ||
                e.key.indexOf('trip_dialed_master_gear') === 0)) {
              _gowRefreshAll();
            }
          };
          _gowClosetHandler = function () {
            _gowRefreshAll();
          };
          window.addEventListener('storage', _gowStorageHandler);
          window.addEventListener('td:gear-closet-changed', _gowClosetHandler);
        }
        if (_gowSlots.indexOf(slotEl) === -1) _gowSlots.push(slotEl);
      }
    } catch (_) { /* sandbox-safe */ }
  }

  function _gowRefreshAll() {
    for (var i = 0; i < _gowSlots.length; i++) _refresh(_gowSlots[i]);
  }

  function unmountGearOptimizerWidget(slotEl) {
    if (!slotEl) return;
    var idx = _gowSlots.indexOf(slotEl);
    if (idx !== -1) _gowSlots.splice(idx, 1);
    try {
      // Keep the style element so concurrent re-mounts don't re-inject.
      // Each individual slot just clears its DOM.
      slotEl.innerHTML = '';
    } catch (_) { /* best-effort */ }
    // Remove global listeners only when the LAST mounted slot leaves.
    if (_gowDocWired && !_gowSlots.length && typeof window !== 'undefined') {
      if (_gowStorageHandler) {
        try { window.removeEventListener('storage', _gowStorageHandler); } catch (_) {}
      }
      if (_gowClosetHandler) {
        try { window.removeEventListener('td:gear-closet-changed', _gowClosetHandler); } catch (_) {}
      }
      _gowDocWired = false;
      _gowStorageHandler = null;
      _gowClosetHandler = null;
    }
  }

  var _gowDocWired = false;
  var _gowSlots = [];
  var _gowStorageHandler = null;
  var _gowClosetHandler = null;

  // ═══ Window attachment (sanctioned pattern — TripDialerWidget/HydrationTracker) ═
  if (typeof window !== 'undefined') {
    window.mountGearOptimizerWidget = mountGearOptimizerWidget;
    window.unmountGearOptimizerWidget = unmountGearOptimizerWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      try {
        window.WidgetRegistry.register('GearOptimizer', {
          mount: mountGearOptimizerWidget,
          unmount: unmountGearOptimizerWidget
        });
      } catch (_) { /* re-register is harmless */ }
    }
  }