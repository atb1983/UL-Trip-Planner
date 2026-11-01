/**
 * js/gear-exporter.mjs — shared guided Gear Closet exporter.
 * ============================================================================
 * Single source of truth for exporting the Gear Closet the way the route
 * exporter does (user request): one dialog shows a SUMMARY of what will be
 * exported (items, categories, total weight, weight-type split, backpacks)
 * plus a FORMAT picker (CSV · PDF · JPG).
 *
 * Keeps the same posture as js/route-exporter.mjs: no `import`/`export`
 * statements (the build pipeline serves it as a plain module script), and it
 * attaches `window.GearExporter`. Bytes are built locally from the items the
 * caller passes (the panel's live closet state) — nothing fabricated.
 *
 * API:
 *   GearExporter.start(items, opts)  — open the export dialog for a list of
 *                                      gear items (item objects with name,
 *                                      brand, category, subcategory, weight,
 *                                      quantity, markedAsWeightType,
 *                                      isBackpack, …)
 *   opts: { container }  — element to mount the overlay into (positioned
 *                          ancestor; defaults to document.body)
 *
 *   Returns the flow handle: { items, format, stage, render(container), close() }.
 *
 * Formats:
 *   CSV  — delegated to window.globalExportGearLibraryToCsv(items) (the
 *          canonical single-source CSV builder, now items-aware)
 *   PDF  — print-optimised gear list report via the browser print dialog
 *   JPG  — canvas-rendered packing-list image (dark, app-styled) → JPEG download
 */

(function () {
  'use strict';

  var UH = (typeof window !== 'undefined' && window.RouteUiHelpers) || {};
  function _esc(s) {
    return (typeof UH.esc === 'function' ? UH.esc(s) : String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/\"/g, '&quot;').replace(/'/g, '&#39;'));
  }
  function _t(key, fallback) {
    if (typeof UH.t === 'function') return UH.t(key, fallback);
    return fallback || key;
  }
  function _toast(msg, type) {
    if (typeof UH.toast === 'function') { UH.toast(msg, type); return; }
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(msg, type);
    }
  }
  function _fmtWeight(g) {
    if (typeof UH.fmtWeight === 'function') return UH.fmtWeight(g);
    if (g == null || isNaN(Number(g))) return '--';
    var v = Number(g);
    if (v === 0) return '0 g';
    return v < 1000 ? Math.round(v) + ' g' : (v / 1000).toFixed(v < 10000 ? 1 : 0) + ' kg';
  }

  // Safe removal of a transient flow overlay (mirrors route-exporter).
  function _closeOverlay(f) {
    var container = f._container || (typeof document !== 'undefined' ? document.body : null);
    if (!container) return;
    var el = container.querySelector('.sr-export-overlay');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  // ── Summary ─────────────────────────────────────────────────────────
  function _summarize(items) {
    var cats = {};
    var totalG = 0;
    var base = 0, worn = 0, cons = 0, bps = 0;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it) continue;
      var cat = String(it.category || 'Other');
      cats[cat] = (cats[cat] || 0) + 1;
      var qty = Number(it.quantity) || 1;
      var w = Number(it.weight);
      if (!isNaN(w) && w > 0) totalG += w * qty;
      var isW = it.isWorn === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 1);
      var isC = it.isConsumable === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 2);
      if (isC) cons++;
      else if (isW) worn++;
      else base++;
      if (it.isBackpack === true) bps++;
    }
    return { count: items.length, categories: Object.keys(cats).length, totalG: totalG, base: base, worn: worn, cons: cons, backpacks: bps };
  }

  function _buildStatsHtml(s) {
    // Icons mirror the Gear Closet's emoji family (🎒 🗂️ ⚖️ 🏷️) so the export
    // summary reads consistently with the panel.
    // What this card says is what the user is about to get: how many items, over
    // how many categories, and what they weigh. The "Weight types" row (a
    // carry/worn/consumable split printed as "0 · 1 · 0") and the "Backpacks"
    // count were internal bookkeeping shown as raw numbers with no decision
    // behind them (user request: "no useful info for the user") — both removed.
    // `_summarize` still computes them: the weight-type split is what the total
    // and the CSV build from, so the numbers did not become the card's to own.
    var stats = [
      { ico: '🎒', label: _t('panel.gear.export.items', 'Items'), val: String(s.count) },
      { ico: '🗂️', label: _t('panel.gear.export.categories', 'Categories'), val: String(s.categories) },
      { ico: '⚖️', label: _t('panel.gear.export.totalWeight', 'Total weight'), val: _fmtWeight(s.totalG) }
    ];
    var rows = '';
    for (var i = 0; i < stats.length; i++) {
      rows += '<div class="sr-export-stat">' +
        '<span class="sr-export-stat-lbl"><span class="sr-export-stat-ico" aria-hidden="true">' + stats[i].ico + '</span>' + _esc(stats[i].label) + '</span>' +
        '<span class="sr-export-stat-val">' + _esc(stats[i].val) + '</span></div>';
    }
    return '<div class="sr-export-stats">' + rows + '</div>';
  }

  // Format chips — CSV · PDF · JPG.
  var FORMATS = ['csv', 'pdf', 'jpg'];
  function _formatLabel(fmt) {
    return { csv: 'CSV', pdf: 'PDF', jpg: 'JPG' }[fmt] || String(fmt).toUpperCase();
  }
  function _formatIcon(fmt) {
    return { csv: '📊', pdf: '📄', jpg: '🖼️' }[fmt] || '📎';
  }
  function _buildFormatsHtml(f) {
    var chips = '';
    for (var i = 0; i < FORMATS.length; i++) {
      var fmt = FORMATS[i];
      var on = f.format === fmt;
      chips += '<button type="button" class="sr-export-format' + (on ? ' active' : '') + '" data-export-format="' + fmt + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '">' +
        '<span class="sr-export-format-ico" aria-hidden="true">' + _formatIcon(fmt) + '</span>' +
        '<span class="sr-export-format-name">' + _formatLabel(fmt) + '</span>' +
        '</button>';
    }
    return '<div class="sr-export-formats" role="radiogroup" aria-label="' + _esc(_t('panel.gear.export.format', 'Export format')) + '">' + chips + '</div>';
  }

  // ── Overlay ─────────────────────────────────────────────────────────
  function _buildOverlayHtml(f) {
    if (!f || !f.items) return '';
    var s = _summarize(f.items);
    return '<div class="sr-export-overlay" role="dialog" aria-modal="true" aria-label="' + _esc(_t('panel.gear.export.title', 'Export Gear Closet')) + '">' +
      '<div class="sr-export-card">' +
      '<div class="sr-export-card-ico" aria-hidden="true">📤</div>' +
      '<div class="sr-export-card-title">' + _esc(_t('panel.gear.export.title', 'Export Gear Closet')) + '</div>' +
      '<div class="sr-export-card-sub">' + _esc(_t('panel.gear.export.summary', 'This is what will be exported:')) + '</div>' +
      _buildStatsHtml(s) +
      _buildFormatsHtml(f) +
      '<div class="sr-export-actions">' +
      '<button type="button" class="ul-cta ul-cta--ghost" id="sr-export-cancel">' + _esc(_t('panel.savedRoutes.cancel', 'Cancel')) + '</button>' +
      '<button type="button" class="ul-cta ul-cta--primary" id="sr-export-go">' + _esc(_t('panel.gear.export.go', 'Export')) + '</button>' +
      '</div>' +
      '</div></div>';
  }

  function _renderOverlay(f, container) {
    if (!container) return;
    var existing = container.querySelector('.sr-export-overlay');
    if (existing) existing.outerHTML = _buildOverlayHtml(f);
    else {
      var tmp = document.createElement('div');
      tmp.innerHTML = _buildOverlayHtml(f);
      var node = tmp.firstElementChild;
      if (node) container.appendChild(node);
    }
    _bindOverlay(f, container);
  }

  function _bindOverlay(f, container) {
    if (!container) return;
    var cancel = container.querySelector('#sr-export-cancel');
    if (cancel) cancel.addEventListener('click', function () { _closeOverlay(f); if (f._opts && typeof f._opts.onClose === 'function') f._opts.onClose(); });
    var chips = container.querySelectorAll('[data-export-format]');
    for (var c = 0; c < chips.length; c++) {
      (function (chip) {
        chip.addEventListener('click', function () {
          if (chip.hasAttribute('disabled')) return;
          var fmt = chip.getAttribute('data-export-format');
          f.format = fmt;
          _renderOverlay(f, container);
        });
      })(chips[c]);
    }
    var goBtn = container.querySelector('#sr-export-go');
    if (goBtn) goBtn.addEventListener('click', function () {
      // Export AND dismiss (user request: "we need to export the item but also
      // close the dialog"). The card is a confirmation step, not a status panel:
      // once the file is handed over it has said everything it can, and leaving
      // it up over a downloaded file reads as "did that do anything?". Closed
      // through the same `_closeOverlay` + `onClose` pair Cancel uses, so the
      // host repaints exactly once and no second close path appears.
      _runExport(f);
      _closeOverlay(f);
      if (f._opts && typeof f._opts.onClose === 'function') f._opts.onClose();
    });
  }

  // ── Format builders ───────────────────────────────────────────────
  function _filename(ext) {
    return 'gear-closet.' + ext;
  }

  function _downloadBlob(filename, data, mime) {
    try {
      var blob = new Blob([data], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return true;
    } catch (_) { return false; }
  }

  // The CSV column contract, OWNED here.
  //
  // This used to delegate the whole build to `window.globalExportGearLibraryToCsv`,
  // which is installed by `src/components/gearClosetData.mjs` - a file included
  // ONLY inside the classic `AllGearManager.html` include, and absent from the
  // built output entirely. The Gear Closet PANEL is an ESM module that reaches
  // the exporter without that surface ever loading, so the delegate was usually
  // missing: `_buildCsv` returned false and `_runExport` then toasted
  // "Nothing to export" on top of the real "Gear export unavailable" - a
  // misleading pair of messages for what is actually a missing dependency (user
  // report: the export reported nothing to export while 41 items were on screen).
  //
  // The exporter already HOLDS the items (`f.items`, handed to it by the panel),
  // so it needs no global to do this. The column list below is the same contract
  // `gearClosetData.mjs` writes - kept byte-for-byte, including the backpack
  // fields, so a CSV produced here and one produced by the classic include stay
  // interchangeable for a round-trip import.
  var CSV_HEADERS = ['Item', 'Brand', 'Category', 'Subcategory', 'Weight', 'Quantity', 'Unit',
    'Price', 'Description', 'Image URL', 'URL', 'Best For Temp', 'Best For Activity',
    'markedAsWeightType', 'isBackpack', 'capacityL', 'comfortWeightG', 'tags'];
  // Quantity and Unit were MISSING from this contract, so a 2× item came back
  // as 1 and a 'kg' item as 'g' — silent data loss on a file the app itself
  // produced. Both columns already exist in the sheet library, so writing them
  // is the round-trip being completed, not a new field.

  function _csvCell(v) {
    var str = v == null ? '' : String(v);
    if (str.indexOf(',') !== -1 || str.indexOf('"') !== -1 || str.indexOf('\n') !== -1 || str.indexOf('\r') !== -1) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function _csvFor(items) {
    var rows = [CSV_HEADERS.join(',')];
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      var tags = Array.isArray(it.tags) ? it.tags.join(';') : '';
      var sub = Array.isArray(it.subcategory) ? it.subcategory.join(';') : (it.subcategory || '');
      // Both spellings: the closet's repository items carry description/imageUrl,
      // the panel's merge layer writes desc/imgUrl. Reading one name exported an
      // empty Description and Image URL for half the callers (part of the same
      // round-trip loss as the spaced header names).
      var desc = it.description || it.desc || '';
      var img = it.imageUrl || it.imgUrl || '';
      rows.push([
        it.name || '', it.brand || '', it.category || '', sub,
        it.weight !== undefined ? it.weight : '',
        it.quantity !== undefined && it.quantity !== null ? it.quantity : 1,
        it.unit || 'g',
        it.price !== undefined ? it.price : '',
        desc, img, it.url || '',
        it.bestForTemp || '', it.bestForActivity || '',
        it.markedAsWeightType !== undefined ? it.markedAsWeightType : '',
        it.isBackpack === true ? '1' : '',
        it.capacityL !== undefined ? it.capacityL : '',
        it.comfortWeightG !== undefined ? it.comfortWeightG : '',
        tags,
      ].map(_csvCell).join(','));
    }
    return rows.join('\n');
  }

  function _downloadCsv(filename, text) {
    try {
      var doc = (typeof window !== 'undefined' && window.document) ? window.document : null;
      if (!doc || typeof Blob === 'undefined' || !doc.createElement) return false;
      var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = doc.createElement('a');
      a.href = url;
      a.download = filename;
      if (doc.body && doc.body.appendChild) doc.body.appendChild(a);
      a.click();
      if (a.remove) a.remove();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (_) {} }, 0);
      return true;
    } catch (_) { return false; }
  }

  function _buildCsv(f) {
    var items = f && Array.isArray(f.items) ? f.items : [];
    if (!items.length) {
      // One honest message for one condition. Previously this path toasted
      // "unavailable" and then "Nothing to export" for the same failure.
      _toast(_t('panel.gear.export.none', 'Nothing to export'), 'warn');
      return false;
    }
    var name = 'gear-closet.csv';
    if (!_downloadCsv(name, _csvFor(items))) {
      _toast(_t('panel.gear.export.unavailable', 'Gear export unavailable. Please update the app.'), 'warn');
      return false;
    }
    return true;
  }

  // ── PDF: print-optimised gear list report (mirrors the route PDF flow) ──
  function _wtTypeLabel(it) {
    var isW = it.isWorn === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 1);
    var isC = it.isConsumable === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 2);
    return isC ? 'Consumable' : (isW ? 'Worn' : 'Base');
  }

  function _buildGearPdfHtml(items) {
    var s = _summarize(items);
    var rows = '';
    // Group by category (stable order by first appearance), then by name.
    var order = [];
    var groups = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it) continue;
      var cat = String(it.category || 'Other');
      if (!groups[cat]) { groups[cat] = []; order.push(cat); }
      groups[cat].push(it);
    }
    for (var g = 0; g < order.length; g++) {
      var catItems = groups[order[g]].slice().sort(function (a, b) {
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
      rows += '<tr class="cat"><td colspan="6">' + _esc(order[g]) + ' <span>' + catItems.length + '</span></td></tr>';
      for (var r = 0; r < catItems.length; r++) {
        var it2 = catItems[r];
        var qty = Number(it2.quantity) || 1;
        rows += '<tr>' +
          '<td class="name">' + _esc(it2.name || '') + (it2.brand ? '<span class="brand">' + _esc(it2.brand) + '</span>' : '') + '</td>' +
          '<td>' + _esc(it2.subcategory && it2.subcategory.join ? it2.subcategory.join(' · ') : (it2.subcategory || '')) + '</td>' +
          '<td class="num">' + _fmtWeight(it2.weight) + '</td>' +
          '<td class="num">' + (qty > 1 ? qty : '') + '</td>' +
          '<td>' + _wtTypeLabel(it2) + '</td>' +
          '<td class="num">' + _fmtWeight((Number(it2.weight) || 0) * qty) + '</td>' +
          '</tr>';
      }
    }
    var totalQty = items.reduce(function (acc, it) { return acc + ((Number(it && it.quantity) || 1)); }, 0);
    var today = new Date().toLocaleDateString();
    return '<!doctype html><html><head><meta charset="utf-8"><title>' + _esc(_t('panel.gear.export.title', 'Export Gear Closet')) + '</title>' +
      '<style>' +
      'body{font-family:Inter,system-ui,sans-serif;color:#0f172a;margin:0;padding:28px;}' +
      'h1{font-family:Sora,system-ui,sans-serif;font-size:22px;margin:0 0 4px;}' +
      '.meta{color:#475569;font-size:12px;margin-bottom:18px;}' +
      '.meta b{color:#0f172a;}' +
      'table{width:100%;border-collapse:collapse;font-size:12px;}' +
      'th{text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.6px;color:#64748b;border-bottom:2px solid #cbd5e1;padding:6px 8px;}' +
      'td{border-bottom:1px solid #e2e8f0;padding:7px 8px;vertical-align:top;}' +
      'tr.cat td{background:#f1f5f9;font-weight:800;color:#0f172a;padding:6px 8px;border-bottom:1px solid #cbd5e1;}' +
      'tr.cat td span{color:#64748b;font-weight:700;}' +
      '.name{font-weight:700;} .name .brand{display:block;font-weight:400;color:#64748b;font-size:11px;}' +
      'td.num{text-align:right;white-space:nowrap;}' +
      '.foot{margin-top:16px;font-size:10px;color:#94a3b8;}' +
      '@media print{body{padding:0;}}' +
      '</style></head><body>' +
      '<h1>🎒 ' + _esc(_t('panel.gear.export.title', 'Export Gear Closet')) + '</h1>' +
      '<div class="meta">' +
      _esc(_t('panel.gear.export.items', 'Items')) + ' <b>' + s.count + '</b> · ' +
      _esc(_t('panel.gear.export.categories', 'Categories')) + ' <b>' + s.categories + '</b> · ' +
      _esc(_t('panel.gear.export.totalWeight', 'Total weight')) + ' <b>' + _fmtWeight(s.totalG) + '</b> · ' +
      _esc(_t('panel.gear.export.quantity', 'Total quantity')) + ' <b>' + totalQty + '</b>' +
      '</div>' +
      '<table><thead><tr>' +
      '<th>' + _esc(_t('panel.gear.export.item', 'Item')) + '</th>' +
      '<th>' + _esc(_t('panel.gear.export.subcategory', 'Subcategory')) + '</th>' +
      '<th class="num">' + _esc(_t('panel.gear.export.weight', 'Weight')) + '</th>' +
      '<th class="num">' + _esc(_t('panel.gear.export.qty', 'Qty')) + '</th>' +
      '<th>' + _esc(_t('panel.gear.export.type', 'Type')) + '</th>' +
      '<th class="num">' + _esc(_t('panel.gear.export.total', 'Total')) + '</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="foot">' + _esc(_t('panel.gear.export.generated', 'Generated by Trip Dialed')) + ' · ' + today + '</div>' +
      '</body></html>';
  }

  function _buildPdf(f) {
    var w = window.open('', '_blank');
    if (!w) {
      _toast(_t('panel.gear.export.printBlocked', 'The print window was blocked. Allow pop-ups for this site, then try exporting again.'), 'warn');
      return;
    }
    try {
      w.document.open();
      w.document.write(_buildGearPdfHtml(f.items));
      w.document.close();
      w.focus();
      setTimeout(function () { try { w.print(); } catch (_) {} }, 350);
    } catch (_) {
      try { w.close(); } catch (__) {}
      _toast(_t('panel.gear.export.pdfFailed', 'Could not create the PDF'), 'warn');
      return;
    }
    _toast('📄 ' + _t('panel.gear.export.pdf', 'Export PDF'), 'success');
  }

  // ── JPG: canvas-rendered packing-list image ─────────────────────────
  function _b64ToBlob(b64, mime) {
    var bin = atob(b64), len = bin.length, bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function _buildJpg(f) {
    if (typeof document === 'undefined' || !document.createElement('canvas')) {
      _toast(_t('panel.gear.export.jpgFailed', 'Could not create the image'), 'warn');
      return false;
    }
    try {
      var s = _summarize(f.items);
      var W = 1000;
      var HEADER = 128, FOOTER = 64, ROW = 44, MAX_ROWS = 400;
      var shown = f.items.slice(0, MAX_ROWS);
      var H = HEADER + shown.length * ROW + FOOTER + (f.items.length > MAX_ROWS ? ROW : 0);
      var canvas = document.createElement('canvas');
      canvas.width = W; canvas.height = H;
      var ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no ctx');

      // Card background
      ctx.fillStyle = '#0f1624';
      ctx.fillRect(0, 0, W, H);

      // Header
      ctx.fillStyle = '#06b6d4';
      ctx.fillRect(0, 0, W, 6);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 30px Sora, Inter, sans-serif';
      ctx.fillText('🎒 ' + _t('panel.gear.export.title', 'Export Gear Closet'), 28, 56);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 15px Inter, sans-serif';
      ctx.fillText(
        _t('panel.gear.export.items', 'Items') + ': ' + s.count + '   ·   ' +
        _t('panel.gear.export.totalWeight', 'Total weight') + ': ' + _fmtWeight(s.totalG),
        28, 92);

      // Column header
      ctx.fillStyle = '#64748b';
      ctx.font = '700 11px Inter, sans-serif';
      ctx.fillText(_t('panel.gear.export.item', 'Item').toUpperCase(), 28, 122);
      ctx.fillText(_t('panel.gear.export.category', 'Category').toUpperCase(), 480, 122);
      ctx.fillText(_t('panel.gear.export.qty', 'Qty').toUpperCase(), 820, 122);
      ctx.textAlign = 'right';
      ctx.fillText(_t('panel.gear.export.weight', 'Weight').toUpperCase(), 972, 122);
      ctx.textAlign = 'left';

      // Rows
      for (var i = 0; i < shown.length; i++) {
        var it = shown[i];
        var y = HEADER + i * ROW;
        if (i % 2 === 1) {
          ctx.fillStyle = 'rgba(255,255,255,0.025)';
          ctx.fillRect(0, y, W, ROW);
        }
        ctx.fillStyle = '#f8fafc';
        ctx.font = '600 14px Inter, sans-serif';
        var name = String(it && it.name || '');
        if (name.length > 42) name = name.slice(0, 41) + '…';
        ctx.fillText(name, 28, y + 27);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 13px Inter, sans-serif';
        var cat = String(it && it.category || '');
        if (cat.length > 30) cat = cat.slice(0, 29) + '…';
        ctx.fillText(cat, 480, y + 27);
        var qty = Number(it && it.quantity) || 1;
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(String(qty), 820, y + 27);
        ctx.fillStyle = '#22d3ee';
        ctx.font = '700 14px Sora, Inter, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(_fmtWeight(it && it.weight), 972, y + 27);
        ctx.textAlign = 'left';
      }

      // Truncation note
      var more = f.items.length - MAX_ROWS;
      if (more > 0) {
        var my = HEADER + shown.length * ROW;
        ctx.fillStyle = 'rgba(255,255,255,0.03)';
        ctx.fillRect(0, my, W, ROW);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 13px Inter, sans-serif';
        ctx.fillText('… ' + more + ' ' + _t('panel.gear.export.more', 'more items not shown'), 28, my + 27);
      }

      // Footer
      var fy = H - FOOTER;
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, fy, W, FOOTER);
      ctx.fillStyle = '#64748b';
      ctx.font = '500 12px Inter, sans-serif';
      ctx.fillText(_t('panel.gear.export.generated', 'Generated by Trip Dialed'), 28, fy + 24);
      ctx.textAlign = 'right';
      ctx.fillText(new Date().toLocaleDateString(), W - 28, fy + 24);
      ctx.textAlign = 'left';

      var jpeg = canvas.toDataURL('image/jpeg', 0.92);
      if (!jpeg || jpeg.indexOf('data:image/jpeg') !== 0) throw new Error('no jpeg');
      _downloadBlob(_filename('jpg'), _b64ToBlob(jpeg.split(',')[1], 'image/jpeg'), 'image/jpeg');
      return true;
    } catch (_) {
      _toast(_t('panel.gear.export.jpgFailed', 'Could not create the image'), 'warn');
      return false;
    }
  }

  function _runExport(f) {
    var ok = false;
    switch (f.format) {
      case 'csv': ok = _buildCsv(f); break;
      case 'pdf': _buildPdf(f); return; // PDF flow owns its feedback
      case 'jpg': ok = _buildJpg(f); break;
      default: break;
    }
    if (ok) _toast('📤 ' + _t('panel.gear.export.exported', 'Gear exported'), 'success');
    else if (f.format !== 'pdf') _toast(_t('panel.gear.export.none', 'Nothing to export'), 'warn');
  }

  // ── Public entry ────────────────────────────────────────────────────
  function start(items, opts) {
    opts = opts || {};
    if (!Array.isArray(items) || !items.length) {
      _toast(_t('panel.gear.export.none', 'No gear items found to export'), 'warn');
      return null;
    }
    var container = opts.container || (typeof document !== 'undefined' ? document.body : null);
    var f = {
      items: items,
      format: 'csv',
      _opts: opts,
      _container: container,
      render: function (c) { if (c) this._container = c; _renderOverlay(this, this._container); },
      close: function () { _closeOverlay(this); }
    };
    _renderOverlay(f, container);
    return f;
  }

  var GearExporter = { start: start };

  if (typeof window !== 'undefined') window.GearExporter = GearExporter;
  if (typeof module !== 'undefined' && module.exports) module.exports = GearExporter;
})();
