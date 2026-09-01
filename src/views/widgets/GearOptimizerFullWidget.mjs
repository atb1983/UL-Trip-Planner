/**
 * GearOptimizerFullWidget.mjs — full savings inspector panel.
 * =============================================================================
 *
 * Companion to `GearOptimizerWidget.mjs`. Opens when the user taps the
 * dashboard savings card; renders the same savings data with more depth:
 *
 *   • Hero savings card (matches the compact widget exactly so the panel
 *     is a strict superset of the dashboard card).
 *   • Per-mode weight comparison — three large stat tiles with current /
 *     recommended / ultralight, deltas, and percent saved.
 *   • Temperature coverage matrix — 8 bands × categories, with a check for
 *     each (band × category) cell the closet covers.
 *   • Gap-fill recommendations — the GearKit SUGGEST catalog entries for
 *     each uncovered band, so the user can see what to add.
 *   • Footer CTA to the existing full Gear Optimizer panel.
 *
 * No ESM imports — GAS include pipeline. The shell module block imports
 * this file via Vite + the include map, mirroring TripDialerFullWidget.
 */

  'use strict';

  // ═══ i18n ══════════════════════════════════════════════════════════════════
  var I18N = {
    title:        { en: 'Gear Optimizer — Savings', es: 'Optimizador de Equipo — Ahorros' },
    sub:          { en: 'See how much you could save by switching to recommended or ultralight picks.',
                    es: 'Ve cuánto podrías ahorrar cambiando a las recomendaciones o ultraligero.' },
    currentLbl:   { en: 'Current Closet',        es: 'Armario Actual' },
    recommendedLbl:{en: 'Recommended',           es: 'Recomendado' },
    ultralightLbl:{ en: 'Ultralight',            es: 'Ultraligero' },
    youSave:      { en: 'you save',              es: 'ahorras' },
    coverageH:    { en: 'Per-band coverage',     es: 'Cobertura por banda' },
    gapsH:        { en: 'Closet gaps & suggestions', es: 'Huecos y sugerencias' },
    addToCloset:  { en: 'Add this to your closet',
                    es: 'Añade esto a tu armario' },
    openFull:     { en: 'Open full Gear Optimizer →',
                    es: 'Abrir el Optimizador completo →' },
    covered:      { en: 'covered',               es: 'cubierto' },
    gap:          { en: 'gap',                   es: 'hueco' },
    must:         { en: 'MUST',                  es: 'IMPRESCINDIBLE' },
    rec:          { en: 'rec',                   es: 'rec' },
    savingsRec:   { en: 'with recommendations',  es: 'con recomendaciones' },
    savingsUL:    { en: 'going ultralight',      es: 'yendo ultraligero' },
    totalItems:   { en: 'items in closet',       es: 'equipos en el armario' },
    nothingToSave:{ en: 'Nothing to save — your closet is already dialed in.',
                    es: 'Nada que ahorrar — tu armario ya está optimizado.' },
  };

  // ═══ CSS — widget-scoped ═══════════════════════════════════════════════════
  var CSS = ''
    + '.goful-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
    + '.goful-pad{padding:6px 4px 18px}'
    // ── Hero (mirrors the compact widget exactly) ───────────────────────────
    + '.goful-hero{position:relative;padding:18px 18px 14px;border-radius:16px;background:linear-gradient(135deg,rgba(99,102,241,0.18),rgba(20,184,166,0.12) 55%,rgba(250,204,21,0.08));border:1px solid rgba(99,102,241,0.36);overflow:hidden;isolation:isolate}'
    + '.goful-hero::after{content:"";position:absolute;inset:-30% -10% auto auto;width:200px;height:200px;border-radius:50%;background:radial-gradient(circle,rgba(99,102,241,0.34),transparent 70%);z-index:0;pointer-events:none}'
    + '.goful-hero-h{position:relative;z-index:1;font-family:Sora,sans-serif;font-weight:800;font-size:18px;letter-spacing:-0.4px;color:var(--text-primary,#f8fafc);margin-bottom:4px}'
    + '.goful-hero-sub{position:relative;z-index:1;font-size:12px;color:var(--text-secondary,#cbd5e1);line-height:1.45;margin-bottom:14px}'
    + '.goful-hero-amount{position:relative;z-index:1;display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;line-height:1}'
    + '.goful-hero-delta{font-family:Sora,sans-serif;font-weight:850;font-size:46px;letter-spacing:-1.6px;color:var(--success,#10b981);text-shadow:0 2px 18px rgba(16,185,129,0.32)}'
    + '.goful-hero-delta.gow-ul{color:#fcd34d;text-shadow:0 2px 18px rgba(250,204,21,0.28)}'
    + '.goful-hero-unit{font-family:Sora,sans-serif;font-weight:700;font-size:18px;color:var(--text-secondary,#cbd5e1)}'
    + '.goful-hero-note{position:relative;z-index:1;font-size:12px;color:var(--text-secondary,#cbd5e1);font-weight:600;margin-top:8px;line-height:1.35}'
    // ── Stat tile trio ──────────────────────────────────────────────────────
    + '.goful-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:18px;position:relative;z-index:1}'
    + '.goful-stat{padding:11px 12px;border-radius:12px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.10);display:flex;flex-direction:column;gap:3px}'
    + '.goful-stat[data-mode="rec"]{background:rgba(16,185,129,0.12);border-color:rgba(16,185,129,0.34)}'
    + '.goful-stat[data-mode="ul"]{background:rgba(250,204,21,0.12);border-color:rgba(250,204,21,0.34)}'
    + '.goful-stat-lbl{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.6px;color:var(--text-tertiary,#94a3b8)}'
    + '.goful-stat-val{font-family:Sora,sans-serif;font-weight:850;font-size:22px;letter-spacing:-0.6px;color:var(--text-primary,#f8fafc);line-height:1.05}'
    + '.goful-stat-delta{font-size:11px;font-weight:700;color:var(--text-secondary,#cbd5e1)}'
    + '.goful-stat-delta strong{color:#6ee7b7;font-family:Sora,sans-serif;font-weight:800}'
    + '.goful-stat-delta[data-strong-gold="1"] strong{color:#fcd34d}'
    // ── Coverage matrix ─────────────────────────────────────────────────────
    + '.goful-section-h{display:flex;align-items:center;justify-content:space-between;margin:24px 4px 10px;font-family:Sora,sans-serif;font-weight:800;font-size:14px;letter-spacing:-0.3px;color:var(--text-primary,#f8fafc)}'
    + '.goful-cov{display:grid;grid-template-columns:30px repeat(8,minmax(0,1fr));gap:4px;padding:10px;border-radius:14px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.07)}'
    + '.goful-cov-hcell{font-size:10px;font-weight:800;color:var(--text-tertiary,#94a3b8);text-align:center;padding:4px 0;font-family:Sora,sans-serif;line-height:1}'
    + '.goful-cov-rowlbl{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-tertiary,#94a3b8);display:flex;align-items:center;padding:6px 0}'
    + '.goful-cov-cell{display:flex;align-items:center;justify-content:center;height:30px;border-radius:7px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);color:var(--text-tertiary,#64748b);font-size:14px;font-weight:800;font-family:Sora,sans-serif}'
    + '.goful-cov-cell[data-covered="1"]{background:var(--cov-color,rgba(96,165,250,0.18));border-color:color-mix(in srgb,var(--cov-color,rgba(96,165,250,0.4)) 50%,transparent);color:#0f172a;font-size:13px}'
    // ── Gap recommendations ─────────────────────────────────────────────────
    + '.goful-gaps{display:grid;gap:8px;margin-top:4px}'
    + '.goful-gap{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:center;padding:10px 12px;border-radius:12px;background:rgba(245,158,11,0.10);border:1px solid rgba(245,158,11,0.28)}'
    + '.goful-gap--ok{display:flex;grid-column:1/-1;background:rgba(16,185,129,0.10);border-color:rgba(16,185,129,0.28);color:#6ee7b7;justify-content:center;font-weight:800}'
    + '.goful-gap-band{font-family:Sora,sans-serif;font-weight:850;font-size:16px;color:#fcd34d;letter-spacing:-0.3px;display:flex;align-items:center;gap:6px}'
    + '.goful-gap-band-band{font-size:10px;font-weight:800;color:var(--text-tertiary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px}'
    + '.goful-gap-list{display:flex;flex-wrap:wrap;gap:6px;min-width:0}'
    + '.goful-gap-sug{display:inline-flex;align-items:center;gap:6px;padding:5px 9px;border-radius:99px;background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.12);font-size:11px;color:var(--text-primary,#f8fafc);font-weight:600}'
    + '.goful-gap-sug[data-must="1"]{background:rgba(239,68,68,0.18);border-color:rgba(239,68,68,0.40);color:#fca5a5;font-weight:800}'
    + '.goful-gap-sug-wt{font-family:Sora,sans-serif;font-weight:800;color:var(--text-tertiary,#cbd5e1);font-size:10px}'
    // ── Footer ──────────────────────────────────────────────────────────────
    + '.goful-cta{display:flex;justify-content:center;margin-top:20px;padding-top:16px;border-top:1px dashed rgba(255,255,255,0.10)}'
    + '.goful-cta-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:9px 16px;border-radius:99px;background:linear-gradient(90deg,var(--accent,#06b6d4),#818cf8);color:#0f172a;font-family:Sora,sans-serif;font-weight:800;font-size:12px;border:none;cursor:pointer;text-decoration:none;transition:transform 0.15s ease,box-shadow 0.15s ease}'
    + '.goful-cta-btn:hover{transform:translateY(-1px);box-shadow:0 6px 18px rgba(99,102,241,0.28)}'
    + '@media (max-width:560px){.goful-cov{grid-template-columns:24px repeat(8,minmax(0,1fr));gap:3px;padding:8px}.goful-hero-delta{font-size:36px}.goful-stat-val{font-size:18px}}'
    + '@media (prefers-reduced-motion:reduce){.goful-cta-btn{transition:none!important}.goful-cta-btn:hover{transform:none}}';

  // ═══ Same data helpers as the compact widget (shared vocabulary) ═══════════
  function _readClosetItems() {
    if (typeof window === 'undefined') return [];
    if (Array.isArray(window.cachedGearItems)) return window.cachedGearItems;
    try {
      var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') ||
        window.localStorage.getItem('trip_dialed_master_gear_cache'));
      if (raw) { var p = JSON.parse(raw); if (Array.isArray(p)) return p; }
    } catch (_) {}
    try {
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all)) return all;
      }
    } catch (_) {}
    return [];
  }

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

  function _fmtG(g) {
    if (!g) return '0 g';
    if (g >= 1000) return (g / 1000).toFixed(2).replace(/\.?0+$/, '') + ' kg';
    return Math.round(g) + ' g';
  }

  function _bandCounts(items) {
    var counts = {};
    if (typeof window === 'undefined' || !window.GearKit) return counts;
    var GK = window.GearKit;
    var bands = (GK.TEMPS || []);
    for (var i = 0; i < bands.length; i++) counts[bands[i].key] = 0;
    for (var j = 0; j < items.length; j++) {
      var it = items[j] || {};
      var tempArr;
      if (Array.isArray(it.temp)) tempArr = it.temp;
      else {
        var raw = it.bestForTemp || 'any';
        tempArr = String(raw).split(/[;|]/).map(function (k) { return k.trim(); });
      }
      var normArr = tempArr.map(function (k) { return GK.normTempKey(k); });
      var hasAny = normArr.indexOf('any') !== -1;
      for (var b = 0; b < bands.length; b++) {
        if (hasAny || normArr.indexOf(bands[b].key) !== -1) counts[bands[b].key]++;
      }
    }
    return counts;
  }

  function _computeSavings(items) {
    var rec = 0, ul = 0, cur = 0;
    if (typeof window === 'undefined' || !window.GearKit) {
      for (var c = 0; c < items.length; c++) cur += _wtToG(items[c] && items[c].weight);
      return { current: cur, recommended: cur, ultralight: cur };
    }
    var GK = window.GearKit;
    var suggestByTemp = (GK.SUGGEST && GK.SUGGEST.Clothing) || [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      var wG = _wtToG(it.weight);
      cur += wG;
      var tempArr;
      if (Array.isArray(it.temp)) tempArr = it.temp;
      else {
        var raw2 = it.bestForTemp || 'any';
        tempArr = String(raw2).split(/[;|]/).map(function (k) { return k.trim(); });
      }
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
      if (!matched.length) { rec += wG; ul += wG; continue; }
      var minWt = Infinity, minUL = Infinity;
      for (var m = 0; m < matched.length; m++) {
        var mg = _wtToG(matched[m].wt);
        if (mg && mg < minWt) minWt = mg;
        var nm = String(matched[m].name || '').toLowerCase();
        var isUL = nm.indexOf('ultralight') !== -1 || nm.indexOf('ul ') === 0 ||
                   matched[m].ultralight === true || (matched[m].layer === 'active' && mg && mg < 200);
        if (isUL && mg && mg < minUL) minUL = mg;
      }
      if (!isFinite(minWt) || minWt <= 0) minWt = wG;
      rec += minWt;
      if (isFinite(minUL) && minUL > 0 && minUL < minWt) ul += minUL;
      else ul += Math.round(minWt * 0.55);
    }
    return { current: cur, recommended: rec, ultralight: ul };
  }

  // Per-category coverage — does the closet have ≥1 item per (category × band)?
  function _categoryCoverage(items) {
    var GK = typeof window !== 'undefined' ? window.GearKit : null;
    var bands = (GK && GK.TEMPS) || [];
    var categories = GK && GK.CATEGORY_ORDER ? GK.CATEGORY_ORDER : ['Clothing', 'Shelter', 'Sleep', 'Cook & Hydration', 'Essentials', 'Other'];
    var grid = {};
    for (var c = 0; c < categories.length; c++) {
      grid[categories[c]] = {};
      for (var b = 0; b < bands.length; b++) grid[categories[c]][bands[b].key] = 0;
    }
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      // Map item.category → canonical category key (best-effort).
      var cat = String(it.category || 'Other');
      if (grid[cat] == null) { grid[cat] = {}; for (var bb = 0; bb < bands.length; bb++) grid[cat][bands[bb].key] = 0; categories.push(cat); }
      var tempArr;
      if (Array.isArray(it.temp)) tempArr = it.temp;
      else {
        var raw3 = it.bestForTemp || 'any';
        tempArr = String(raw3).split(/[;|]/).map(function (k) { return k.trim(); });
      }
      var normArr = tempArr.map(function (k) { return GK ? GK.normTempKey(k) : k; });
      var hasAny = normArr.indexOf('any') !== -1;
      for (var bb = 0; bb < bands.length; bb++) {
        if (hasAny || normArr.indexOf(bands[bb].key) !== -1) grid[cat][bands[bb].key]++;
      }
    }
    return { categories: categories, bands: bands, grid: grid };
  }

  // Per-band suggestions from the SUGGEST catalog (used in the gap list).
  function _bandSuggestions(bandKey) {
    if (typeof window === 'undefined' || !window.GearKit) return [];
    var GK = window.GearKit;
    var all = (GK.SUGGEST && GK.SUGGEST.Clothing) || [];
    var out = [];
    for (var i = 0; i < all.length; i++) {
      var s = all[i];
      if (!s) continue;
      var temps = Array.isArray(s.temp) ? s.temp : [];
      if (temps.indexOf(bandKey) !== -1 || temps.indexOf('any') !== -1) out.push(s);
    }
    return out;
  }

  function _locale() {
    try { return (typeof window !== 'undefined' && window.localStorage &&
      window.localStorage.getItem('td_locale')) || 'en'; }
    catch (_) { return 'en'; }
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

  // ═══ Build the panel markup ════════════════════════════════════════════════
  function _buildHtml(state) {
    var items = state.items || [];
    var savings = state.savings || { current: 0, recommended: 0, ultralight: 0 };
    var bandCounts = state.bandCounts || {};
    var coverage = state.coverage || { categories: [], bands: [], grid: {} };

    var curG = savings.current, recG = savings.recommended, ulG = savings.ultralight;
    var saveRec = Math.max(0, curG - recG);
    var saveUL = Math.max(0, curG - ulG);
    var headlineG = saveUL > saveRec ? saveUL : saveRec;
    var headlineMode = saveUL > saveRec ? 'ul' : 'rec';
    var headlineNote;
    if (!(headlineG > 0)) {
      // Nothing to save: don't lead with a misleading '−0 g'.
      headlineG = 0;
      headlineNote = _t('nothingToSave');
    } else {
      headlineNote = headlineMode === 'ul' ? _t('savingsUL') : _t('savingsRec');
    }

    var pctRec = curG > 0 ? Math.round((saveRec / curG) * 100) : 0;
    var pctUL = curG > 0 ? Math.round((saveUL / curG) * 100) : 0;

    // ── Stat trio ──
    var statsHtml = '<div class="goful-stats">'
      + '<div class="goful-stat" data-mode="cur">'
      +   '<div class="goful-stat-lbl">' + _esc(_t('currentLbl')) + '</div>'
      +   '<div class="goful-stat-val">' + _esc(_fmtG(curG)) + '</div>'
      +   '<div class="goful-stat-delta">' + items.length + ' ' + _esc(_t('totalItems')) + '</div>'
      + '</div>'
      + '<div class="goful-stat" data-mode="rec">'
      +   '<div class="goful-stat-lbl">' + _esc(_t('recommendedLbl')) + '</div>'
      +   '<div class="goful-stat-val">' + _esc(_fmtG(recG)) + '</div>'
      +   '<div class="goful-stat-delta">' + (saveRec > 0 ? '<strong>−' + _esc(_fmtG(saveRec)) + '</strong> (' + pctRec + '%) ' + _esc(_t('youSave')) : '—') + '</div>'
      + '</div>'
      + '<div class="goful-stat" data-mode="ul">'
      +   '<div class="goful-stat-lbl">' + _esc(_t('ultralightLbl')) + '</div>'
      +   '<div class="goful-stat-val">' + _esc(_fmtG(ulG)) + '</div>'
      +   '<div class="goful-stat-delta" data-strong-gold="1">' + (saveUL > 0 ? '<strong>−' + _esc(_fmtG(saveUL)) + '</strong> (' + pctUL + '%) ' + _esc(_t('youSave')) : '—') + '</div>'
      + '</div>'
      + '</div>';

    // ── Coverage matrix ──
    var covHtml = '';
    if (coverage.bands && coverage.bands.length) {
      covHtml = '<div class="goful-cov">';
      // Header row
      covHtml += '<div class="goful-cov-hcell"></div>';
      for (var bh = 0; bh < coverage.bands.length; bh++) {
        var bhB = coverage.bands[bh];
        covHtml += '<div class="goful-cov-hcell" title="' + _esc(bhB.label) + '">' + _esc(bhB.icon) + '</div>';
      }
      // Body rows (one per category)
      for (var rc = 0; rc < coverage.categories.length; rc++) {
        var cat = coverage.categories[rc];
        covHtml += '<div class="goful-cov-rowlbl">' + _esc(cat) + '</div>';
        for (var rb = 0; rb < coverage.bands.length; rb++) {
          var bKey = coverage.bands[rb].key;
          var cnt = (coverage.grid[cat] && coverage.grid[cat][bKey]) || 0;
          var covered = cnt > 0;
          var color = coverage.bands[rb].color || '#94a3b8';
          var cellStyle = covered ? ' style="--cov-color:' + _esc(color) + '2E"' : '';
          var ariaLabel = (covered ? _t('covered') : _t('gap')) + ' · ' + cat + ' · ' + coverage.bands[rb].label + (covered ? ' (' + cnt + ')' : '');
          covHtml += '<div class="goful-cov-cell" data-covered="' + (covered ? '1' : '0') + '"' +
            cellStyle + ' role="img" aria-label="' + _esc(ariaLabel) + '"' +
            ' title="' + _esc(ariaLabel) + '">' + (covered ? '✓' : '') + '</div>';
        }
      }
      covHtml += '</div>';
    }

    // ── Gap recommendations per uncovered band ──
    var gapsHtml = '';
    var gapBandCount = 0;
    if (coverage.bands && coverage.bands.length) {
      for (var gb = 0; gb < coverage.bands.length; gb++) {
        var bandKey = coverage.bands[gb].key;
        var cnt = bandCounts[bandKey] || 0;
        if (cnt > 0) continue; // skip covered bands
        var sugs = _bandSuggestions(bandKey);
        if (!sugs.length) continue;
        gapBandCount++;
        gapsHtml += '<div class="goful-gap" data-band-count="1">'
          + '<div class="goful-gap-band"><span aria-hidden="true">' + coverage.bands[gb].icon + '</span>' + _esc(coverage.bands[gb].label) + '</div>'
          + '<div class="goful-gap-list">';
        for (var gs = 0; gs < Math.min(sugs.length, 4); gs++) {
          var sg = sugs[gs];
          var must = sg.must === true;
          gapsHtml += '<span class="goful-gap-sug"' + (must ? ' data-must="1"' : '') + '>'
            + (sg.icon || '🧥') + ' ' + _esc(sg.name)
            + (sg.wt ? ' <span class="goful-gap-sug-wt">' + _esc(sg.wt) + '</span>' : '')
            + (must ? ' <span class="goful-gap-sug-wt">' + _esc(_t('must')) + '</span>' : '')
            + '</span>';
        }
        if (sugs.length > 4) gapsHtml += '<span class="goful-gap-sug">+' + (sugs.length - 4) + '</span>';
        gapsHtml += '</div>'
          + '<div class="goful-gap-band-band">' + _esc(coverage.bands[gb].key.toUpperCase()) + '</div>'
          + '</div>';
      }
    }

    var emptyGaps = gapBandCount === 0
      ? '<div class="goful-gap goful-gap--ok">' + _esc(_t('covered')) + ' 🎉</div>'
      : '';

    // ── Compose ──
    var html = ''
      + '<div class="goful-root goful-pad">'
      // Hero
      + '<div class="goful-hero">'
      + '<div class="goful-hero-h">' + _esc(_t('title')) + '</div>'
      + '<div class="goful-hero-sub">' + _esc(_t('sub')) + '</div>'
      + '<div class="goful-hero-amount">'
      + '<span class="goful-hero-delta' + (headlineMode === 'ul' && headlineG > 0 ? ' gow-ul' : '') + '">' + (headlineG > 0 ? '−' : '') + _esc(_fmtG(headlineG)) + '</span>'
      + '</div>'
      + '<div class="goful-hero-note">' + _esc(headlineNote) + '</div>'
      + statsHtml
      + '</div>'
      // Coverage matrix
      + '<div class="goful-section-h"><span>' + _esc(_t('coverageH')) + '</span>'
      +   '<span style="font-size:11px;font-weight:700;color:var(--text-tertiary,#94a3b8)">' + items.length + ' ' + _esc(_t('totalItems')) + '</span></div>'
      + covHtml
      // Gap recommendations
      + '<div class="goful-section-h"><span>' + _esc(_t('gapsH')) + '</span>'
      +   '<span style="font-size:11px;font-weight:700;color:var(--text-tertiary,#94a3b8)">' + gapBandCount + '</span></div>'
      + '<div class="goful-gaps">' + gapsHtml + emptyGaps + '</div>'
      // Footer CTA
      + '<div class="goful-cta"><button type="button" class="goful-cta-btn" id="goful-open-full">' + _esc(_t('openFull')) + '</button></div>'
      + '</div>';
    return html;
  }

  function _wireCta(slotEl) {
    try {
      var btn = slotEl.querySelector('#goful-open-full');
      if (!btn) return;
      btn.addEventListener('click', function () {
        try {
          if (typeof window !== 'undefined') {
            // Try the dedicated inspector panel first (the existing
            // GearOptimizerPanel); fall back to opening nothing if absent.
            if (window.globalRightInspector &&
                typeof window.globalRightInspector.getPanel === 'function' &&
                window.globalRightInspector.getPanel('gear-optimizer')) {
              window.globalRightInspector.mountPanel('gear-optimizer');
              return;
            }
            // Fall back: route to the legacy optimizer panel via the
            // customize-menu command bus if it's available.
            if (typeof window.globalOpenPanel === 'function') {
              window.globalOpenPanel('gear-optimizer');
            }
          }
        } catch (_) { /* best-effort */ }
      });
    } catch (_) { /* best-effort */ }
  }

  function _refresh(slotEl) {
    if (!slotEl || !slotEl.isConnected) return;
    var items = _readClosetItems();
    var savings = _computeSavings(items);
    var bandCounts = _bandCounts(items);
    var coverage = _categoryCoverage(items);
    var html = _buildHtml({ items: items, savings: savings, bandCounts: bandCounts, coverage: coverage });
    try { slotEl.innerHTML = html; } catch (_) { /* sandbox-safe */ }
    _wireCta(slotEl);
  }

  function mountGearOptimizerFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    try {
      if (typeof document !== 'undefined' && !document.getElementById('goful-styles')) {
        var st = document.createElement('style');
        st.id = 'goful-styles';
        st.textContent = CSS;
        (document.head || document.documentElement).appendChild(st);
      }
    } catch (_) { /* sandbox-safe */ }
    _refresh(slotEl);
    // Listen for closet data changes and re-render every mounted slot
    // (refcounted — same pattern as the compact GearOptimizerWidget).
    try {
      if (typeof window !== 'undefined') {
        if (!_gofDocWired) {
          _gofDocWired = true;
          _gofStorageHandler = function (e) {
            if (e && e.key && (e.key.indexOf('td_gear') === 0 ||
                e.key.indexOf('trip_dialed_master_gear') === 0)) {
              _gofRefreshAll();
            }
          };
          _gofClosetHandler = function () {
            _gofRefreshAll();
          };
          window.addEventListener('storage', _gofStorageHandler);
          window.addEventListener('td:gear-closet-changed', _gofClosetHandler);
        }
        if (_gofSlots.indexOf(slotEl) === -1) _gofSlots.push(slotEl);
      }
    } catch (_) { /* sandbox-safe */ }
  }

  function _gofRefreshAll() {
    for (var i = 0; i < _gofSlots.length; i++) _refresh(_gofSlots[i]);
  }

  function unmountGearOptimizerFull(slotEl) {
    if (!slotEl) return;
    var idx = _gofSlots.indexOf(slotEl);
    if (idx !== -1) _gofSlots.splice(idx, 1);
    try {
      // Keep the style element so concurrent re-mounts don't re-inject.
      // Each individual slot just clears its DOM.
      slotEl.innerHTML = '';
    } catch (_) { /* best-effort */ }
    // Remove global listeners only when the LAST mounted slot leaves.
    if (_gofDocWired && !_gofSlots.length && typeof window !== 'undefined') {
      if (_gofStorageHandler) {
        try { window.removeEventListener('storage', _gofStorageHandler); } catch (_) {}
      }
      if (_gofClosetHandler) {
        try { window.removeEventListener('td:gear-closet-changed', _gofClosetHandler); } catch (_) {}
      }
      _gofDocWired = false;
      _gofStorageHandler = null;
      _gofClosetHandler = null;
    }
  }

  var _gofDocWired = false;
  var _gofSlots = [];
  var _gofStorageHandler = null;
  var _gofClosetHandler = null;

  if (typeof window !== 'undefined') {
    window.mountGearOptimizerFull = mountGearOptimizerFull;
    window.unmountGearOptimizerFull = unmountGearOptimizerFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      try {
        window.WidgetRegistry.register('GearOptimizerFull', {
          mount: mountGearOptimizerFull,
          unmount: unmountGearOptimizerFull
        });
      } catch (_) { /* re-register harmless */ }
    }
  }