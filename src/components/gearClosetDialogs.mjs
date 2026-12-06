/**
 * gearClosetDialogs.mjs — Shared dialog functions for gear closet (AllGearManager).
 *
 * Extracted from src/components/AllGearManager.html to decouple import, delete,
 * and drawer dialogs from the 4,425-line gear manager.  The only closure
 * dependency was `currentWeightUnit` (a `var` at script scope, = window.currentWeightUnit).
 *
 * Included in:
 *   - src/components/AllGearManager.html  (classic script block)
 *   - src/views/index-shell.html          (module block)
 *
 * stripEsmKeywords strips `export` at build time; the bridge at the bottom
 * sets each function on `window` for onclick-handler access.
 */

// Resolve currentWeightUnit: in module context, access via window.
// In classic script context (AllGearManager.html inline), the var is already
// on window AND in local scope; window.currentWeightUnit works in both.
function _gcdT(key,fallback){try{if(window.globalT){var v=window.globalT(key,fallback);if(v!=null&&v!==key)return v;}}catch(_){}return fallback!=null?fallback:key;}
function _gcdTf(key,fallback,vars){var x=_gcdT(key,fallback);if(vars){for(var k in vars)if(Object.prototype.hasOwnProperty.call(vars,k))x=String(x).split('{'+k+'}').join(String(vars[k]));}return x;}
function _getCurrentWeightUnit() {
  return (typeof window !== 'undefined' && window.currentWeightUnit) ||
         (typeof currentWeightUnit !== 'undefined' ? currentWeightUnit : 'g');
}

// ─────────────────────────────────────────────────────────────────────
// Import classification (settings-file / CSV sync).
//
// This dialog uploads the same rows the ImportDialog uploads, so it asks the
// same two owners instead of keeping a second copy of their rules:
//   • GearTaxonomy      → the foreign category vocabulary
//                         ('pants', '1-layer', 'hat') → canonical pair
//   • globalGearDetection → category/temperature/activity the row's own
//                         name and description imply
// The precedence is the ImportDialog's: the category column first, then the
// detector, then Other — never a guess.
// ─────────────────────────────────────────────────────────────────────
// The header grid both import formats are projected onto. importGearBatch maps
// every one of these columns by header name.
var GEAR_IMPORT_HEADERS = [
  'brand', 'category', 'description', 'imageUrl', 'item',
  'listSubtitle', 'listTitle', 'markedAsWeightType', 'price',
  'quantity', 'unit', 'url', 'weight',
  'subcategory', 'bestForTemp', 'bestForActivity', 'tags',
  // Backpack-as-gear specs: a pack named with its size must import WITH that
  // size (user report 2026-11-23: a "… Decathlon 5L" pack arrived with empty
  // capacity / comfort chips). Blank for every other item.
  'isBackpack', 'capacityL', 'comfortWeightG'
];

// Auto-fill is the import's VALUE, not a preference — the same contract the
// ImportDialog's isAutofillEnabled seam answers (the toggle was removed and the
// detector always runs). Kept as a seam so both import surfaces ask the same
// question instead of each hardcoding `true`, and so a future preference has
// one place to change on this side.
function _gcAutofillEnabled() {
  return true;
}

function _gcImportTaxonomy() {
  return (typeof window !== 'undefined' && window.GearTaxonomy) || null;
}

// Subcategory tokens are stored as 'Parent>Sub', the shape every surface reads.
function _gcSubToken(sub, category) {
  var raw = String(sub == null ? '' : sub).trim();
  if (!raw || !category) return '';
  var tax = _gcImportTaxonomy();
  if (!tax) return raw.indexOf('>') === -1 ? (category + '>' + raw) : raw;
  var norm = typeof tax.normalizeSubcategory === 'function' ? tax.normalizeSubcategory(raw) : raw;
  if (norm.indexOf('>') !== -1) return norm;
  var key = typeof tax.normalizeCategory === 'function' ? tax.normalizeCategory(category) : category;
  var id = typeof tax.storageId === 'function' ? tax.storageId(key) : category;
  return id + '>' + norm;
}

// Same payload hygiene the ImportDialog applies before every RPC: the batch
// schema accepts strings only and caps each cell at 5000 characters. A
// PackWizard export can carry image URLs past that cap, and one oversized cell
// used to reject the entire batch (user report: the whole import failed).
// EMBEDDED IMAGES ARE DROPPED, not truncated: a 20k-char data: URI is not a
// usable image once cut at 5000, and shipping it is what made the seed slow
// enough to time out (user report: "you can ignore the embedded images").
function _gcPayloadCell(c) {
  if (c === null || c === undefined) return '';
  if (typeof c === 'boolean') return c ? '1' : '0';
  if (typeof c === 'number') return Number.isFinite(c) ? String(c) : '';
  var s = String(c);
  if (/^data:[^,]*;base64,/i.test(s)) return '';
  return s.length > 5000 ? s.slice(0, 5000) : s;
}

function _gcAppendTag(existing, value) {
  var list = Array.isArray(existing)
    ? existing.slice()
    : String(existing == null ? '' : existing).split(/[;,]/).map(function (s) { return s.trim(); }).filter(Boolean);
  var seen = list.map(function (s) { return String(s).toLowerCase(); });
  var tag = String(value == null ? '' : value).trim();
  if (tag && seen.indexOf(tag.toLowerCase()) === -1) list.push(tag);
  return list.join(';');
}

// One imported row → canonical category + subcategory + the original category
// as a tag (only when the CSV's value was not already canonical). `autofill`
// false skips detection entirely: the taxonomy still maps the category (the
// closet needs a real group), but no invented rating/tag/weight type.
function _gcClassifyImportRow(record, autofill) {
  var tax = _gcImportTaxonomy();
  var det = (typeof window !== 'undefined' && window.globalGearDetection) || null;
  var raw = String(record.category == null ? '' : record.category).trim();
  // The list title is the pack's label, not the item's: reading it made a list
  // called 'Shelter' claim every row it held (user report: a phone, keys and
  // glasses all filed under Shelter>Tent). Detection reads the item itself.
  var text = [record.name, record.description, record.brand]
    .filter(Boolean).join(' ').trim() || record.name;
  // THE NAME OUTRANKS A DESCRIPTION KEYWORD. `text` is name + description +
  // brand, so one word in a product blurb decided the whole row: a "Tick card"
  // whose description said "… backpack …" imported as Backpack › Pack with a
  // derived 12 kg comfort weight, when its own name has an explicit rule
  // (Other › Hygiene) (user report 2026-12-06). `detectItem` reads the name
  // first and keeps the wider text only for the hints a name cannot carry.
  var detected = (autofill !== false && det)
    ? ((typeof det.detectItem === 'function')
      ? det.detectItem(record.name, text)
      : (typeof det.detect === 'function' ? det.detect(text) : null))
    : null;

  var known = !!(tax && typeof tax.isCanonical === 'function' && raw
    && tax.isCanonical(tax.normalizeCategory(raw)));
  var category = known ? tax.storageId(tax.normalizeCategory(raw)) : '';
  var sub = known ? String(record.subcategory == null ? '' : record.subcategory).trim() : '';

  // The NAME outranks an unrecognised category label — the same rule the
  // ImportDialog applies. A "Pack, Tent, Sleep System" heading maps onto ONE of
  // our categories, so the mapped guess beat the row's own name and sunglasses,
  // a toothbrush or Bluetooth earbuds imported as that group (user reports
  // 2026-11-22). A canonical category column still wins above; the mapping is
  // the fallback.
  var detectedCat = (detected && detected.category && tax
    && typeof tax.isCanonical === 'function'
    && tax.isCanonical(tax.normalizeCategory(detected.category)))
    ? tax.storageId(tax.normalizeCategory(detected.category)) : '';
  if (!category && detectedCat) category = detectedCat;

  // A row can carry a CANONICAL category and still leave the layer open: a
  // "Clothing" column plus the name "… Windbreaker …" imported with no
  // subcategory, so the windbreaker never reached the Shell column (user report
  // 2026-11-23). Ask the same table for the SUB when it is missing, but keep the
  // row's own category — a name that answers another group may not refile it.
  if ((!category || !sub) && tax && typeof tax.classifyImportCategory === 'function') {
    var mapped = tax.classifyImportCategory(raw, text);
    if (mapped && mapped.category
        && (!category || tax.normalizeCategory(mapped.category) === tax.normalizeCategory(category))) {
      category = category || mapped.category;
      sub = mapped.subcategory || sub;
    }
  }

  if (!category && detected && detected.category) category = detected.category;

  if (!category || (tax && typeof tax.isCanonical === 'function'
      && !tax.isCanonical(tax.normalizeCategory(category)))) {
    category = 'Other 📦';
    sub = '';
  }

  // The detector's subcategory belongs to the detector's category; only use it
  // when the two agree (the ImportDialog applies the same guard).
  if (!sub && detected && detected.subCategory && tax
      && tax.normalizeCategory(detected.category) === tax.normalizeCategory(category)) {
    sub = detected.subCategory;
  }

  return {
    category: category,
    subcategory: _gcSubToken(sub, category),
    tag: (raw && !known) ? raw : '',
    detected: detected
  };
}

// The categories where a file's consumable default is simply wrong: a sleep
// system, a garment, a shelter and the pack itself are carried, never eaten.
// Deliberately NARROW — Cook & Hydration (gas, food, tablets), Essentials and
// Other keep whatever the file states, because there the item may genuinely be
// consumed, and an unknown name (the detector matched no rule at all) proves
// nothing either way.
function _gcDurableImportCategory(category) {
  var c = String(category == null ? '' : category);
  return /Sleep|Clothing|Shelter|Backpack/.test(c);
}

function _gcClassifyImportRows(rows, targetHeaders, opts) {
  var idx = {};
  targetHeaders.forEach(function (h, i) { idx[h] = i; });
  var det = (typeof window !== 'undefined' && window.globalGearDetection) || null;
  var autofill = !(opts && opts.autofill === false);
  return rows.map(function (row) {
    var cells = row.slice();
    var res = _gcClassifyImportRow({
      name: String(cells[idx.item] == null ? '' : cells[idx.item]).trim(),
      brand: cells[idx.brand],
      description: cells[idx.description],
      title: cells[idx.listTitle] || cells[idx.listSubtitle],
      category: cells[idx.category],
      subcategory: cells[idx.subcategory],
    }, autofill);
    cells[idx.category] = res.category;
    cells[idx.subcategory] = res.subcategory;

    var temp = String(cells[idx.bestForTemp] == null ? '' : cells[idx.bestForTemp]).trim();
    if (temp) {
      var bands = (det && typeof det.tempBandsFor === 'function') ? det.tempBandsFor(temp) : null;
      if (bands) cells[idx.bestForTemp] = bands;
    } else if (res.detected && res.detected.bestForTemp && res.detected.bestForTemp !== 'any') {
      cells[idx.bestForTemp] = res.detected.bestForTemp;
    }

    var act = String(cells[idx.bestForActivity] == null ? '' : cells[idx.bestForActivity]).trim();
    if (act) {
      var acts = (det && typeof det.activitiesFor === 'function') ? det.activitiesFor(act) : null;
      // Canonical ids only: a file's own word is mapped (walking → walk,
      // trekking → hiking); an unmapped word is dropped instead of being kept
      // as a made-up activity (user report: camping / climbing chips).
      cells[idx.bestForActivity] = acts || '';
    } else if (res.detected && res.detected.bestForActivity && res.detected.bestForActivity !== 'any') {
      cells[idx.bestForActivity] = res.detected.bestForActivity;
    }

    if (res.tag) cells[idx.tags] = _gcAppendTag(cells[idx.tags], res.tag);
    // Waterproofing travels as the tag the closet filters on, and the weight
    // type fills the column importGearBatch persists as markedAsWeightType.
    if (res.detected && res.detected.waterproof) {
      cells[idx.tags] = _gcAppendTag(cells[idx.tags], 'waterproof');
    }
    var wt = String(cells[idx.markedAsWeightType] == null ? '' : cells[idx.markedAsWeightType]).trim();
    if (wt === '' && res.detected && res.detected.weightType != null) {
      cells[idx.markedAsWeightType] = String(res.detected.weightType);
    } else if (wt === '2' && res.detected && res.detected.weightType != null
        && res.detected.weightType !== 2 && _gcDurableImportCategory(res.detected.category)) {
      // A FILE'S CONSUMABLE DEFAULT IS NOT A FACT ABOUT THE ITEM (user report
      // 2026-12-06: a "Naturehike Sleeping bag liner gray UL" imported as
      // Consumable — "this not a consumable item. fix it when importing").
      // Scraped order lists write the consumable default (2) on every row, so a
      // sleeping bag read as something you eat and its grams left the packable
      // base. The DETECTOR's answer — from the row's own name — wins over that
      // one value, but only inside the categories where the claim is impossible
      // (see `_gcDurableImportCategory`): no sleeping bag, liner, tent or shirt
      // is consumed, while food, gas and tablets keep whatever the file says. A
      // stated worn (1) or carry (0) is never second-guessed.
      cells[idx.markedAsWeightType] = String(res.detected.weightType);
    }
    // Backpack specs travel with the row too. The detector parses the size out
    // of the name and derives the comfort load from it; nothing used to carry
    // either into the grid, so an imported pack opened with empty Capacity /
    // Comfort chips (user report 2026-11-23). `isBackpack` is stored '1' — the
    // shape the repository reads. A non-pack row keeps all three blank, and a
    // value the file already states is never overwritten.
    var detBp = res.detected;
    if (detBp && detBp.isBackpack && idx.isBackpack != null) {
      if (String(cells[idx.isBackpack] == null ? '' : cells[idx.isBackpack]).trim() === '') cells[idx.isBackpack] = '1';
      if (idx.capacityL != null && String(cells[idx.capacityL] == null ? '' : cells[idx.capacityL]).trim() === ''
          && detBp.capacityL != null) {
        cells[idx.capacityL] = String(detBp.capacityL);
      }
      if (idx.comfortWeightG != null && String(cells[idx.comfortWeightG] == null ? '' : cells[idx.comfortWeightG]).trim() === ''
          && detBp.comfortWeightG != null) {
        cells[idx.comfortWeightG] = String(detBp.comfortWeightG);
      }
    }
    return cells.map(_gcPayloadCell);
  });
}

// Test seam / future reuse: classify a grid of imported rows exactly as the
// sync does. `opts.autofill === false` keeps the taxonomy mapping and drops
// everything detection would have invented.
export function classifyImportRows(rows, targetHeaders, opts) {
  return _gcClassifyImportRows(rows || [], targetHeaders || GEAR_IMPORT_HEADERS, opts);
}

export function gearImportHeaders() {
  return GEAR_IMPORT_HEADERS.slice();
}

// A JSON gear export is a tree: a bare array, a pack document whose `items`
// hold the rows, or a category list whose groups hold them. Walk it and keep
// every object that names an item — a container with an `items` array is a
// group, never a row itself.
function _gcJsonItemNodes(node, out) {
  if (Array.isArray(node)) {
    node.forEach(function (n) { _gcJsonItemNodes(n, out); });
    return;
  }
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node.items)) {
    _gcJsonItemNodes(node.items, out);
    return;
  }
  var name = String(node.name || node.item || node.Item || node.Name || '').trim();
  if (name) out.push(node);
}

function _gcJsonItems(parsed) {
  var out = [];
  if (Array.isArray(parsed)) {
    _gcJsonItemNodes(parsed, out);
    return out;
  }
  if (!parsed || typeof parsed !== 'object') return out;
  var keys = ['items', 'gear', 'gearItems', 'gear_items', 'list', 'pack', 'categories'];
  var touched = false;
  keys.forEach(function (k) {
    if (parsed[k] && (Array.isArray(parsed[k]) || typeof parsed[k] === 'object')) {
      _gcJsonItemNodes(parsed[k], out);
      touched = true;
    }
  });
  if (!touched) _gcJsonItemNodes(parsed, out);
  return out;
}

function _gcJsonPick(node, keys) {
  for (var i = 0; i < keys.length; i++) {
    var v = node[keys[i]];
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}

// Project one JSON item onto the same header grid the CSV path builds, so one
// classifier and one uploader serve both file formats.
function _gcJsonImportRows(parsed, targetHeaders) {
  var itemIdx = targetHeaders.indexOf('item');
  return _gcJsonItems(parsed).map(function (item) {
    var record = {
      item: _gcJsonPick(item, ['name', 'item', 'Name', 'Item']),
      brand: _gcJsonPick(item, ['brand', 'Brand']),
      category: _gcJsonPick(item, ['category', 'Category', 'group']),
      subcategory: _gcJsonPick(item, ['subcategory', 'subCategory', 'SubCategory', 'sub']),
      description: _gcJsonPick(item, ['description', 'desc', 'notes', 'Notes', 'Description']),
      imageUrl: _gcJsonPick(item, ['imageUrl', 'imgUrl', 'image', 'img', 'photo']),
      listSubtitle: _gcJsonPick(item, ['displayName', 'listSubtitle', 'listSubtitle']),
      listTitle: _gcJsonPick(item, ['listTitle', 'title', 'model']),
      markedAsWeightType: _gcJsonPick(item, ['markedAsWeightType', 'weightType', 'weight_type']),
      price: _gcJsonPick(item, ['price', 'Price']),
      quantity: _gcJsonPick(item, ['quantity', 'qty', 'count']),
      unit: _gcJsonPick(item, ['unit', 'Unit']),
      url: _gcJsonPick(item, ['url', 'link', 'Url', 'URL']),
      weight: _gcJsonPick(item, ['weight', 'Weight', 'weightGrams', 'grams']),
      bestForTemp: _gcJsonPick(item, ['bestForTemp', 'temperature', 'temp', 'tempRange']),
      bestForActivity: _gcJsonPick(item, ['bestForActivity', 'activity']),
      tags: _gcJsonPick(item, ['tags', 'tag']),
    };
    // The grid is string cells, like the CSV path.
    return targetHeaders.map(function (h) { return record[h] == null ? '' : String(record[h]); });
  }).filter(function (cells) { return itemIdx !== -1 && cells[itemIdx]; });
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. globalShowImportDialog — show the Gear Closet import modal
// ═══════════════════════════════════════════════════════════════════════════
export function globalShowImportDialog(fileName, count, isCSVMode, dbDupCount, fileDupCount) {
  if (dbDupCount === undefined) dbDupCount = 0;
  if (fileDupCount === undefined) fileDupCount = 0;
  var topDoc = (window.parent && window.parent.document) || document;
  var overlay = topDoc.getElementById('gear-import-modal-overlay');
  if (overlay) overlay.remove();

  overlay = topDoc.createElement('div');
  overlay.id = 'gear-import-modal-overlay';
  overlay.style.position = 'fixed';
  overlay.style.top = '0';
  overlay.style.left = '0';
  overlay.style.width = '100vw';
  overlay.style.height = '100vh';
  overlay.style.backgroundColor = 'rgba(8, 12, 24, 0.75)';
  overlay.style.zIndex = '99999';
  overlay.style.display = 'flex';
  overlay.style.alignItems = 'center';
  overlay.style.justifyContent = 'center';
  overlay.style.backdropFilter = 'blur(20px)';
  overlay.style.transition = 'opacity 0.3s ease';
  overlay.style.opacity = '0';
  overlay.style.pointerEvents = 'none';
  overlay.style.fontFamily = "'Inter', sans-serif";

  var dupBlock = '';
  if (isCSVMode && (dbDupCount > 0 || fileDupCount > 0)) {
    dupBlock = '<div style=\"font-size: 11px; color: #ff9f43; margin-bottom: 8px; padding: 6px 10px; border-radius: 6px; background: rgba(230,126,34,0.1); border: 1px solid rgba(230,126,34,0.2); line-height: 1.4;\">' +
      '\u26a0\ufe0f <b>Duplicates detected and skipped: ' + (dbDupCount + fileDupCount) + '</b><br>' +
      '<span style=\"font-size: 10px; opacity: 0.85; display: block; margin-top: 4px;\">' +
      '\u2022 ' + dbDupCount + ' already exist in the database.<br>' +
      '\u2022 ' + fileDupCount + ' duplicate items within the CSV file.' +
      '</span></div>';
  }

  overlay.innerHTML = '' +
    '<div class=\"import-modal-card\" style=\"background: rgba(15, 20, 35, 0.85); border: 1px solid rgba(255, 255, 255, 0.08); width: 440px; max-width: 95%; border-radius: 16px; padding: 24px; box-shadow: 0 25px 60px rgba(0,0,0,0.65); color: #fff; box-sizing: border-box; transform: scale(0.92); transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1); display: flex; flex-direction: column; gap: 16px;\">' +
    '  <div style=\"display: flex; justify-content: space-between; align-items: center;\">' +
    '    <h3 style=\"margin: 0; font-size: 16px; font-weight: 700; color: #fff; display: flex; align-items: center; gap: 8px;\">\ud83d\udd04 Import Gear Closet</h3>' +
    "    <span style=\"font-size: 24px; cursor: pointer; color: #888; transition: color 0.2s;\" onmouseover=\"this.style.color='#fff'\" onmouseout=\"this.style.color='#888'\" onclick=\"window.globalCloseImportDialog()\" aria-label=\"Close import dialog\">&times;</span>" +
    '  </div>' +
    '  <div id=\"agm-import-ready-state\" style=\"display: flex; flex-direction: column; gap: 12px;\">' +
    '    <div style=\"border: 1px dashed rgba(46,204,113,0.3); border-radius: 8px; padding: 12px; background: rgba(46,204,113,0.05); text-align: left; box-sizing: border-box;\">' +
    '      <div style=\"font-weight: 600; color: var(--success,#10b981); margin-bottom: 6px; display: flex; align-items: center; gap: 6px; font-size: 13px;\">' +
    '        <span>\ud83d\udcc4</span> <span style=\"text-overflow: ellipsis; overflow: hidden; white-space: nowrap; flex: 1;\">' + fileName + '</span>' +
    '      </div>' +
    '      <div style=\"font-size: 12px; color: #ccc; margin-bottom: 8px;\">' +
    '        \u2705 ' + _gcdT('component.gearClosetImport.validFound', 'Valid entries found') + ': <b>' + count + '</b>' +
    '      </div>' +
    '      ' + dupBlock +
    '      <div style=\"font-size: 11px; color: #aaa; line-height: 1.4;\">' +
    '        ' + _gcdTf('component.gearClosetImport.ready', 'Ready to import! Click <b>{sync}</b> below to write to the database.', { sync: _gcdT('component.gearClosetImport.sync', 'Sync Gear Closet') }) +
    '      </div>' +
    '    </div>' +
    '    <div style=\"display: flex; justify-content: flex-end; gap: 12px; margin-top: 8px;\">' +
    "      <button type=\"button\" style=\"background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.1); color: #ccc; padding: 8px 16px; border-radius: 8px; cursor: pointer; font-size: 12px; font-weight: 500; transition: all 0.2s; outline: 2px solid transparent;\" onmouseover=\"this.style.background='rgba(255,255,255,0.08)'; this.style.color='#fff';\" onmouseout=\"this.style.background='rgba(255,255,255,0.05)'; this.style.color='#ccc';\" onclick=\"window.globalCloseImportDialog()\">" + _gcdT('common.cancel', 'Cancel') + "</button>" +
    "      <button type=\"button\" style=\"background: var(--accent-blue,#3b82f6); border: none; color: #fff; padding: 8px 18px; border-radius: 8px; cursor: pointer; font-size: 12px; font-weight: 600; box-shadow: 0 4px 15px rgba(52,152,219,0.3); transition: all 0.2s; outline: 2px solid transparent;\" onmouseover=\"this.style.background='#2980b9'; this.style.transform='translateY(-1px)';\" onmouseout=\"this.style.background='#3498db'; this.style.transform='none';\" onclick=\"window.globalTriggerSyncFromModal()\">" + _gcdT('component.gearClosetImport.sync', 'Sync Gear Closet') + "</button>" +
    '    </div>' +
    '  </div>' +
    '  <div id=\"agm-import-syncing-state\" style=\"display: none; flex-direction: column; gap: 14px; text-align: center; padding: 10px 0;\">' +
    '    <div id=\"agm-import-progress-status\" role=\"status\" aria-live=\"polite\" style=\"font-size: 13px; color: #fff; font-weight: 500;\">' + _gcdT('component.gearClosetImport.starting', 'Starting import...') + '</div>' +
    '    <div style=\"width: 100%; height: 10px; background: rgba(255,255,255,0.08); border-radius: 10px; overflow: hidden; border: 1px solid rgba(255,255,255,0.05);\">' +
    '      <div id=\"agm-import-progress-bar\" style=\"width: 0%; height: 100%; background: linear-gradient(90deg, var(--accent-blue,#3b82f6), var(--success,#10b981)); border-radius: 10px; transition: width 0.3s ease; box-shadow: 0 0 8px rgba(70,130,180,0.5);\"></div>' +
    '    </div>' +
    '    <div style=\"font-size: 12px; color: #94a3b8; font-weight: 600;\" id=\"agm-import-progress-percent\">0%</div>' +
    '  </div>' +
    '  <div id=\"agm-import-success-state\" style=\"display: none; flex-direction: column; gap: 14px; text-align: center; padding: 10px 0;\">' +
    '    <div style=\"font-size: 40px;\">\ud83c\udf89</div>' +
    '    <div style=\"font-size: 14px; font-weight: 600; color: var(--success,#10b981);\" id=\"agm-import-success-message\">Successfully imported items!</div>' +
    '    <div style=\"font-size: 12px; color: #aaa;\">Your Gear Inventory has been updated.</div>' +
    '    <div style=\"display: flex; justify-content: center; margin-top: 8px;\">' +
    "      <button type=\"button\" style=\"background: var(--success,#10b981); border: none; color: #fff; padding: 8px 24px; border-radius: 8px; cursor: pointer; font-size: 12px; font-weight: 600; box-shadow: 0 4px 15px rgba(46,204,113,0.3); transition: all 0.2s; outline: 2px solid transparent;\" onmouseover=\"this.style.background='#27ae60'; this.style.transform='translateY(-1px)';\" onmouseout=\"this.style.background='#2ecc71'; this.style.transform='none';\" onclick=\"window.globalCloseImportDialogAndReload()\">Done</button>" +
    '    </div>' +
    '  </div>' +
    '</div>';

  topDoc.body.appendChild(overlay);

  // Trigger transitions
  setTimeout(function() {
    overlay.style.opacity = '1';
    overlay.style.pointerEvents = 'auto';
    var card = overlay.querySelector('.import-modal-card');
    if (card) card.style.transform = 'scale(1)';
  }, 20);
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. globalCloseImportDialog
// ═══════════════════════════════════════════════════════════════════════════
export function globalCloseImportDialog() {
  var topDoc = (window.parent && window.parent.document) || document;
  var overlay = topDoc.getElementById('gear-import-modal-overlay');
  if (overlay) {
    overlay.style.opacity = '0';
    setTimeout(function() { overlay.remove(); }, 300);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. globalCloseImportDialogAndReload
// ═══════════════════════════════════════════════════════════════════════════
export function globalCloseImportDialogAndReload() {
  globalCloseImportDialog();
  if (typeof window.invalidateAllGearCache === 'function') window.invalidateAllGearCache();
  if (typeof window.loadAllGearManager === 'function') window.loadAllGearManager();
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. globalTriggerSyncFromModal — execute the import sync
// ═══════════════════════════════════════════════════════════════════════════
export function globalTriggerSyncFromModal() {
  var topDoc = (window.parent && window.parent.document) || document;
  var readyState = topDoc.getElementById('agm-import-ready-state');
  var syncingState = topDoc.getElementById('agm-import-syncing-state');
  var successState = topDoc.getElementById('agm-import-success-state');
  var progressBar = topDoc.getElementById('agm-import-progress-bar');
  var progressPercent = topDoc.getElementById('agm-import-progress-percent');
  var progressStatus = topDoc.getElementById('agm-import-progress-status');
  var successMsg = topDoc.getElementById('agm-import-success-message');

  if (readyState) readyState.style.display = 'none';
  if (syncingState) syncingState.style.display = 'flex';

  // One uploader for both file formats. CSV rows and JSON pack items are
  // projected onto the same header grid, classified by the same function, and
  // written in the same batches through importGearBatch. The JSON branch used
  // to call importFullPackWizardLibrary, an RPC with no server handler, so a
  // JSON file always failed after pretending to sync; it now reaches the same
  // closet the CSV import writes.
  var targetHeaders = GEAR_IMPORT_HEADERS;
  var mappedRows = [];
  // Both formats ask the Auto-Fill seam the way the ImportDialog's object path
  // does, instead of each assuming detection should run.
  var autofill = _gcAutofillEnabled();
  var batchSize = 50;
  var currentIdx = 0;
  var totalRows = 0;

  function uploadNextBatch() {
    if (currentIdx >= totalRows) {
      if (progressBar) progressBar.style.width = '100%';
      if (progressPercent) progressPercent.innerText = '100%';
      if (progressStatus) progressStatus.innerText = 'Done!';

      setTimeout(function() {
        if (syncingState) syncingState.style.display = 'none';
        if (successState) successState.style.display = 'flex';
        if (successMsg) successMsg.innerText = 'Successfully imported ' + totalRows + ' items!';

        // Clear settings file selection state
        window._parsedCSVRows = null;
        window._packWizardFileData = '';
        window._isCSVMode = false;
        var settingsStatus = document.getElementById('settings-pw-status');
        var settingsSyncBtn = document.getElementById('settings-pw-sync-btn');
        var fileInput = document.getElementById('settings-pw-file');
        if (settingsStatus) settingsStatus.innerText = "No file selected";
        if (settingsSyncBtn) settingsSyncBtn.disabled = true;
        if (fileInput) fileInput.value = '';
      }, 300);
      return;
    }

    var batch = mappedRows.slice(currentIdx, currentIdx + batchSize);
    var isFirst = (currentIdx === 0);
    var percent = Math.min(100, Math.round((currentIdx / totalRows) * 100));

    if (progressBar) progressBar.style.width = percent + '%';
    if (progressPercent) progressPercent.innerText = percent + '%';
    if (progressStatus) {
      progressStatus.innerText = 'Uploaded ' + currentIdx + ' of ' + totalRows + ' items...';
    }

    window.API.rpc('importGearBatch', targetHeaders, batch, isFirst)
      .then(function() {
        currentIdx += batchSize;
        uploadNextBatch();
      })
      .catch(function(err) {
        if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcdTf('toast.gear.importFailedAt','Import failed at item {n}: {msg}',{n:currentIdx,msg:(err&&err.message)||err||''}), 'error');
        globalCloseImportDialog();
      });
  }

  if (window._isCSVMode) {
    var rows = window._parsedCSVRows;
    if (!rows || rows.length === 0) {
      if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcdT('toast.gear.selectValidCsv','Please select a valid CSV file first.'), 'error');
      globalCloseImportDialog();
      return;
    }

    var headers = window._csvHeaders || [];
    var colMap = targetHeaders.map(function(h) { return headers.indexOf(h.toLowerCase()); });

    mappedRows = rows.map(function(r) {
      return colMap.map(function(idx, colIdx) {
        if (targetHeaders[colIdx] === 'listSubtitle' || targetHeaders[colIdx] === 'listTitle') {
          return '';
        }
        var val = r[idx];
        return val === undefined || val === null ? '' : String(val).trim();
      });
    });

    // Same classification as the ImportDialog, before anything is uploaded.
    mappedRows = _gcClassifyImportRows(mappedRows, targetHeaders, { autofill: autofill });
  } else {
    var inputData = (window._packWizardFileData || '').trim();
    if (!inputData) {
      if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcdT('toast.gear.selectFile','Please select a file first.'), 'error');
      globalCloseImportDialog();
      return;
    }

    if (progressStatus) progressStatus.innerText = 'Syncing JSON data...';

    var parsedJson = null;
    try { parsedJson = JSON.parse(inputData); } catch (_) { parsedJson = null; }
    mappedRows = parsedJson
      ? _gcClassifyImportRows(_gcJsonImportRows(parsedJson, targetHeaders), targetHeaders, { autofill: autofill })
      : [];
    if (mappedRows.length === 0) {
      if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcdT('toast.gear.selectFile','Please select a file first.'), 'error');
      globalCloseImportDialog();
      return;
    }
  }

  totalRows = mappedRows.length;
  uploadNextBatch();
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. globalDeleteGearItem — delete a gear item from the library
// ═══════════════════════════════════════════════════════════════════════════
export function globalDeleteGearItem(itemName, btnEl, event) {
  if (event) event.stopPropagation();

  var runDelete = function() {
    var row = btnEl.closest('.agm-gear-row');
    if (row) {
      row.style.opacity = '0.4';
      row.style.pointerEvents = 'none';
    }

    // Show modal loading overlay for consistency with the Pack List Optimizer
    if (typeof window.globalShowActionOverlay === 'function') {
      window.globalShowActionOverlay('\uD83D\uDDD1\uFE0F Deleting "' + itemName + '"...', 'agm-delete-loading-overlay');
    }

    window.API.rpc('deleteGearItemServer', itemName)
      .then(function() {
        if (typeof window.globalHideActionOverlay === 'function') {
          window.globalHideActionOverlay('agm-delete-loading-overlay');
        }
        var groupWrapper = null;
        if (row) {
          groupWrapper = row.closest('.agm-category-group-wrapper');
          row.remove();
        }
        globalThis._Logger?.info('Deleted ' + itemName);
        window.invalidateAllGearCache();

        if (groupWrapper) {
          var remainingRows = groupWrapper.querySelectorAll('tbody tr.agm-gear-row');
          if (remainingRows.length === 0) {
            groupWrapper.style.display = 'none';
          } else {
            var countSpan = groupWrapper.querySelector('h3 span');
            if (countSpan) {
              countSpan.textContent = remainingRows.length;
            }
          }
        }

        window.globalFilterGearTable();
        window.globalUpdateBulkBarState();
      })
      .catch(function(err) {
        if (typeof window.globalHideActionOverlay === 'function') {
          window.globalHideActionOverlay('agm-delete-loading-overlay');
        }
        console.error("Failed to delete " + itemName + ": " + ((err && err.message) || err));
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(_gcdTf('toast.gear.deleteFailed','Failed to delete {name}. Server sync error — try again.',{name:itemName}), 'error');
        }
        if (row) {
          row.style.opacity = '1';
          row.style.pointerEvents = 'auto';
        }
        if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcdTf('toast.gear.deleteItemFailed','Failed to delete item: {msg}',{msg:(err&&err.message)||err||''}), 'error');
      });
  };

  if (typeof window.globalShowDeleteConfirmModal === 'function') {
    window.globalShowDeleteConfirmModal({
      title: _gcdT('component.gearClosetDialog.deleteTitle', 'Delete this item?'),
      message: _gcdTf('component.gearClosetDialog.deleteMessage', '"{name}" will be removed from your Gear Closet. This action cannot be undone.', { name: itemName }),
      items: [{ name: itemName, emoji: '\uD83D\uDCE6' }],
      confirmLabel: _gcdT('component.gearClosetDialog.deleteConfirm', 'Delete'),
      onConfirm: runDelete
    });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. globalOpenGcDrawer — open the gear closet detail drawer
// ═══════════════════════════════════════════════════════════════════════════
export function globalOpenGcDrawer(rowEl) {
  var doc = window.globalGetActiveDocument();
  var drawer = doc.getElementById('gc-drawer');
  if (!drawer) return;

  var name = rowEl.getAttribute('data-name');
  var brand = rowEl.getAttribute('data-brand');
  var category = rowEl.getAttribute('data-category');
  var weight = parseFloat(rowEl.getAttribute('data-weight')) || 0;
  var desc = rowEl.getAttribute('data-desc');
  var imgUrl = rowEl.getAttribute('data-img');
  var price = rowEl.getAttribute('data-price') || '';
  var weightType = parseInt(rowEl.getAttribute('data-weight-type')) || 0;
  var itemId = rowEl.getAttribute('data-id') || '';

  var gcdName = drawer.querySelector('#gcd-name');
  var gcdBrand = drawer.querySelector('#gcd-brand');
  var gcdWeight = drawer.querySelector('#gcd-weight');
  var gcdCat = drawer.querySelector('#gcd-cat');
  var gcdType = drawer.querySelector('#gcd-type');
  var gcdPrice = drawer.querySelector('#gcd-price');
  var gcdDesc = drawer.querySelector('#gcd-desc');
  var gcdImg = drawer.querySelector('#gcd-img');

  var weightUnit = _getCurrentWeightUnit();

  if (gcdName) gcdName.textContent = name;
  if (gcdBrand) gcdBrand.textContent = brand || 'No Brand';
  if (gcdWeight) {
    if (weightUnit === 'oz') {
      gcdWeight.textContent = (weight * 0.035274).toFixed(1) + 'oz';
    } else {
      gcdWeight.textContent = weight + 'g';
    }
  }
  if (gcdCat) gcdCat.textContent = category || 'Other';
  if (gcdType) {
    var typeLabel = weightType === 1 ? 'Worn \uD83D\uDC55' : weightType === 2 ? 'Consumable \uD83C\uDF76' : 'Pack \uD83C\uDF92';
    gcdType.textContent = typeLabel;
  }
  if (gcdPrice) gcdPrice.textContent = price ? '$' + parseFloat(price).toFixed(2) : '--';
  if (gcdDesc) gcdDesc.textContent = desc || 'No description available.';
  if (gcdImg) {
    if (_isSafeImageUrl(imgUrl)) {
      // Attribute-escape the value too: a double quote in the URL must not
      // break out of the src attribute (protocol guard above rejects the
      // rest of the schemes).
      var safeImgSrc = String(imgUrl).replace(/"/g, '&quot;');
      // referrerpolicy: the item photo is usually a remote product image, and
      // the hosts that matter (Decathlon, brand CDNs) answer a hotlinked
      // request with an HTML 403 — which Chrome reports as
      // OpaqueResponseBlocking and the drawer shows as no image at all.
      gcdImg.innerHTML = '<img src="' + safeImgSrc + '" referrerpolicy="no-referrer" decoding="async" style="max-width:100%; max-height:100%; border-radius:8px;">';
      // A dead or hotlink-blocked photo (Decathlon answers 410, brand CDNs
      // answer an HTML 403 that the browser blocks as OpaqueResponseBlocking)
      // must not leave an empty box: fall back to the same package glyph the
      // "no photo" branch renders. Every other photo surface does this from a
      // `data-*-visual-fallback` attribute; the drawer builds its own <img>, so
      // it binds its own handler.
      var gcdImgEl = gcdImg.querySelector('img');
      if (gcdImgEl) {
        gcdImgEl.onerror = function () { gcdImg.textContent = '\uD83D\uDCE6'; };
      }
    } else {
      gcdImg.innerHTML = '\uD83D\uDCE6';
    }
  }

  var editBtn = drawer.querySelector('#gcd-edit');
  var deleteBtn = drawer.querySelector('#gcd-delete');

  if (editBtn) {
    editBtn.onclick = function() {
      window.globalCloseGcDrawer();
      window.globalShowEditGearModal(itemId);
    };
  }
  if (deleteBtn) {
    deleteBtn.onclick = function() {
      if (typeof window.globalShowDeleteConfirmModal === 'function') {
        window.globalShowDeleteConfirmModal({
          title: 'Delete Item',
          message: 'Delete this item?',
          confirmLabel: 'Delete',
          onConfirm: function () {
            window.globalCloseGcDrawer();
            window.globalDeleteGearItem(itemId);
          }
        });
      } else {
        window.globalCloseGcDrawer();
        window.globalDeleteGearItem(itemId);
      }
    };
  }

  drawer.style.display = 'flex';
  drawer.setAttribute('aria-hidden', 'false');
  rowEl.setAttribute('aria-expanded', 'true');
}

// ═══════════════════════════════════════════════════════════════════════════
// 7. globalCloseGcDrawer
// ═══════════════════════════════════════════════════════════════════════════
export function globalCloseGcDrawer() {
  var doc = window.globalGetActiveDocument();
  var drawer = doc.getElementById('gc-drawer');
  if (drawer) {
    drawer.style.display = 'none';
    drawer.setAttribute('aria-hidden', 'true');
    var expandedRow = doc.querySelector('.agm-gear-row[aria-expanded="true"]');
    if (expandedRow) expandedRow.setAttribute('aria-expanded', 'false');
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 8. globalBulkAction — bulk actions (delete, worn, consumable, quickEdit, edit)
// ═══════════════════════════════════════════════════════════════════════════
export function globalBulkAction(action) {
  const doc = window.globalGetActiveDocument();
  const checkboxes = Array.from(doc.querySelectorAll('.agm-row-select')).filter(cb => cb.checked);
  if (checkboxes.length === 0) return;

  if (action === 'quickEdit') {
    if (checkboxes.length !== 1) return; // Single-row only.
    const row = checkboxes[0].closest('.agm-gear-row');
    if (row) {
      const name = row.getAttribute('data-name');
      window.globalShowQuickEditGearModalFromRow(name);
    }
    return;
  }
  if (action === 'edit') {
    if (checkboxes.length !== 1) return; // Single-row only.
    const row = checkboxes[0].closest('.agm-gear-row');
    if (row) {
      const name = row.getAttribute('data-name');
      window.globalShowEditGearModalFromRow(name);
    }
    return;
  }

  const itemNames = checkboxes.map(cb => cb.getAttribute('data-name'));

  const runBackendAction = () => {
    const spinner = doc.getElementById('agm-loading-spinner');
    if (spinner) spinner.classList.add('hidden');

    // Disable floating bar buttons during bulk action
    if (typeof FloatingBulkActionsBar !== 'undefined') {
      FloatingBulkActionsBar.setDisabled(true);
    }

    // Show modal loading overlay for consistency with the GLM bulk-delete UX.
    // Use a delete-specific message + overlay id so concurrent overlays (if any)
    // do not collide.
    if (typeof window.globalShowActionOverlay === 'function') {
      var __bulkMsg = action === 'delete'
        ? '\uD83D\uDDD1\uFE0F Deleting ' + itemNames.length + ' item(s)...'
        : '\u2699\uFE0F Updating ' + itemNames.length + ' item(s)...';
      window.globalShowActionOverlay(__bulkMsg, 'agm-bulk-action-loading-overlay');
    }

    window.API.rpc('bulkModifyGearLibraryCsvServer', itemNames, action)
      .then(() => {
        if (typeof window.globalHideActionOverlay === 'function') {
          window.globalHideActionOverlay('agm-bulk-action-loading-overlay');
        }
        if (spinner) spinner.classList.add('hidden');
        if (typeof FloatingBulkActionsBar !== 'undefined') {
          FloatingBulkActionsBar.setDisabled(false);
        }

        window.invalidateAllGearCache();

        if (action === 'delete') {
          const affectedGroupWrappers = new Set();
          checkboxes.forEach(cb => {
            const row = cb.closest('.agm-gear-row');
            if (row) {
              const groupWrapper = row.closest('.agm-category-group-wrapper');
              if (groupWrapper) affectedGroupWrappers.add(groupWrapper);
              row.remove();
            }
          });

          affectedGroupWrappers.forEach(groupWrapper => {
            const remainingRows = groupWrapper.querySelectorAll('tbody tr.agm-gear-row');
            if (remainingRows.length === 0) {
              groupWrapper.style.display = 'none';
            } else {
              const countSpan = groupWrapper.querySelector('h3 span');
              if (countSpan) {
                countSpan.textContent = remainingRows.length;
              }
            }
          });
        } else {
          window.loadAllGearManager();
          return;
        }

        const selectAll = doc.getElementById('agm-select-all');
        if (selectAll) selectAll.checked = false;
        window.globalClearBulkGearSelection();
        window.globalFilterGearTable();
      })
      .catch(err => {
        if (typeof window.globalHideActionOverlay === 'function') {
          window.globalHideActionOverlay('agm-bulk-action-loading-overlay');
        }
        if (spinner) spinner.classList.add('hidden');
        if (typeof FloatingBulkActionsBar !== 'undefined') {
          FloatingBulkActionsBar.setDisabled(false);
        }
        if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcdTf('toast.gear.bulkFailed','Bulk action failed: {msg}',{msg:(err&&err.message)||err||''}), 'error');
      });
  };

  if (action === 'delete') {
    if (typeof window.globalShowDeleteConfirmModal === 'function') {
      var __bulkItemsPreview = [];
      // Pull up to 5 selected items from the DOM to show in the modal.
      try {
        var __checkedBoxes = document.querySelectorAll('.agm-row-select:checked');
        for (var __bi = 0; __bi < Math.min(5, __checkedBoxes.length); __bi++) {
          var __bn = __checkedBoxes[__bi].getAttribute('data-name') || ('Item ' + (__bi + 1));
          __bulkItemsPreview.push({ name: __bn, emoji: '📦' });
        }
      } catch (__e) { /* ignore preview build failure */ }
      window.globalShowDeleteConfirmModal({
        title: 'Delete ' + itemNames.length + ' item(s)?',
        message: 'These items will be removed from your Gear Closet. This action cannot be undone.',
        items: __bulkItemsPreview,
        confirmLabel: 'Delete ' + itemNames.length + ' item(s)',
        onConfirm: function () {
          runBackendAction();
        }
      });
    }
  } else {
    runBackendAction();
  }
}

// Only http(s) and inline data:image URLs may reach the image output
// surfaces (AGENTS.md §3.6 — validate URL protocols at output boundaries).
// A crafted gear image URL (javascript:, file:, vbscript:, …) is rejected
// before it can hit an <img> sink.
function _isSafeImageUrl(url) {
  if (!url) return false;
  var s = String(url).trim().toLowerCase();
  return s.indexOf('http://') === 0
    || s.indexOf('https://') === 0
    || s.indexOf('data:image/') === 0;
}

// ═══════════════════════════════════════════════════════════════════════════
// 9. globalShowImagePreview — fullscreen image viewer overlay
// ═══════════════════════════════════════════════════════════════════════════
export function globalShowImagePreview(url, name, event) {
  if (event) event.stopPropagation();
  // Protocol guard at the entry point: a crafted/non-image URL must never
  // open the viewer (a rejected URL would otherwise show a broken image
  // behind the overlay). http(s) + data:image only (see _isSafeImageUrl).
  if (!_isSafeImageUrl(url)) return;

  const topDoc = window.parent?.document || document;
  let overlay = topDoc.getElementById('gear-image-preview-overlay');

  if (!overlay) {
    overlay = topDoc.createElement('div');
    overlay.id = 'gear-image-preview-overlay';
    overlay.style.position = 'fixed';
    overlay.style.top = '0';
    overlay.style.left = '0';
    overlay.style.width = '100vw';
    overlay.style.height = '100vh';
    overlay.style.backgroundColor = 'rgba(10, 15, 30, 0.95)';
    overlay.style.zIndex = '99999';
    overlay.style.display = 'flex';
    overlay.style.flexDirection = 'column';
    overlay.style.alignItems = 'center';
    overlay.style.justifyContent = 'center';
    overlay.style.backdropFilter = 'blur(12px)';
    overlay.style.transition = 'all 0.3s ease';
    overlay.style.opacity = '0';
    overlay.style.pointerEvents = 'none';

    overlay.innerHTML = `<div style="position: absolute; top: 20px; right: 25px; color: #fff; font-size: 32px; cursor: pointer; font-family: sans-serif; user-select: none;" onclick="this.parentNode.style.opacity='0'; this.parentNode.style.pointerEvents='none';">&times;</div>
        <div class="preview-img-wrapper" style="max-width: 85%; max-height: 80%; border-radius: 12px; overflow: hidden; box-shadow: 0 20px 50px rgba(0,0,0,0.5); border: 1px solid rgba(255,255,255,0.1); transform: scale(0.9); transition: transform 0.3s ease;">
          <img id="preview-img-src" src="" alt="" referrerpolicy="no-referrer" decoding="async" style="max-width: 100%; max-height: 70vh; display: block; object-fit: contain;">
        </div>
        <div id="preview-img-title" style="color: #fff; margin-top: 20px; font-family: 'Inter', sans-serif; font-size: 18px; font-weight: 600; text-shadow: 0 2px 4px rgba(0,0,0,0.5); text-align: center; padding: 0 20px;"></div>`;

    topDoc.body.appendChild(overlay);
  }

  const imgEl = overlay.querySelector('#preview-img-src');
  const titleEl = overlay.querySelector('#preview-img-title');
  const wrapper = overlay.querySelector('.preview-img-wrapper');

  if (imgEl && titleEl) {
    imgEl.onerror = function () {
      imgEl.style.display = 'none';
      titleEl.innerText = (name || '') + (name ? ' — ' : '') + 'Image unavailable';
      if (wrapper) wrapper.style.display = 'none';
    };
    imgEl.onload = function () {
      imgEl.style.display = 'block';
      if (wrapper) wrapper.style.display = '';
    };
    imgEl.src = url;
    titleEl.innerText = name;
    overlay.style.opacity = '1';
    overlay.style.pointerEvents = 'auto';
    if (wrapper) {
      wrapper.style.transform = 'scale(1)';
      wrapper.style.display = '';
    }
  }

  // Dismiss overlay on background click
  overlay.onclick = function (e) {
    if (e.target === overlay) {
      overlay.style.opacity = '0';
      overlay.style.pointerEvents = 'none';
      if (wrapper) {
        wrapper.style.transform = 'scale(0.9)';
      }
    }
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// Bridge: set on window for onclick handlers
// ═══════════════════════════════════════════════════════════════════════════
if (typeof window !== 'undefined') {
  window.globalShowImportDialog = globalShowImportDialog;
  window.globalCloseImportDialog = globalCloseImportDialog;
  window.globalCloseImportDialogAndReload = globalCloseImportDialogAndReload;
  window.globalTriggerSyncFromModal = globalTriggerSyncFromModal;
  window.globalDeleteGearItem = globalDeleteGearItem;
  window.globalOpenGcDrawer = globalOpenGcDrawer;
  window.globalCloseGcDrawer = globalCloseGcDrawer;
  window.globalBulkAction = globalBulkAction;
  window.globalShowImagePreview = globalShowImagePreview;
}
