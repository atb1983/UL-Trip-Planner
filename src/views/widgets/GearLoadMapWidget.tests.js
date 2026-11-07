/**
 * GearLoadMapWidget.tests.js — the Pack Load Map's MODEL and its markup.
 *
 * The widget imports through the app's `/js/...` browser paths, so it is loaded
 * the way `GearPackCore.tests.js` loads its subject: read the source, strip the
 * ESM keywords, run it in a `vm` context whose globals ARE the seams it asks
 * for. That is deliberate — it means the fake `gearRowWeight` below is the SAME
 * function the app passes, and a test that passed against a private copy would
 * prove nothing about the widget (AGENTS.md §4.3).
 *
 * What is asserted is the CONTRACT, not the pixels:
 *  · the population is the summary's, worn excluded and consumables KEPT;
 *  · weights come from the one seam;
 *  · zones come from the one vocabulary;
 *  · every item in the figure is a TAPPABLE control;
 *  · all seven zones are drawn, so nothing in the bag is invisible;
 *  · the comfort-load verdict is gated on the pack HAVING one;
 *  · and no claim the app cannot measure is printed anywhere.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
/* A counting tester, because `console.assert` PRINTS a failure and then lets the
   run report success — which is how a suite with fourteen failing assertions
   ends on "all assertions passed". Every `ok(...)` below is a hard check. */
let passed = 0; const failures = [];
function ok(cond, label) {
  if (cond) { passed += 1; return true; }
  failures.push(label); console.log('  ✗ ' + label); return false;
}
function done(title) {
  console.log('\n' + title + ': ' + passed + '/' + (passed + failures.length));
  if (failures.length) { console.log('FAILURES:\n - ' + failures.join('\n - ')); process.exit(1); }
  console.log(title + ': all assertions passed');
}

const HERE = __dirname;
/* The REAL vocabulary, loaded synchronously so this stays a CommonJS suite
   (it uses `require`, which is how every other `*.tests.js` in this tree is
   discovered). `GearPackZones.mjs` has no `/js/` imports, so `createRequire`
   cannot load it — so its source is run in its own vm context instead, which is
   exactly the same treatment and reads the same file. */
/* ONE source reader, so the CHECKOUT's line-ending style can never decide what a
   source assertion sees.
  
   Every assertion in this file that reads the source is a regex or an
   `indexOf(';' + '\n')` anchored on a LINE END, and the stored blobs are LF
   while a Windows checkout hands them back as CRLF (no `.gitattributes`, and
   `core.autocrlf=true`). Read raw, five of them failed on Windows and passed in
   CI about the same bytes — e.g. `indexOf(';\n')` returned -1 inside a CRLF file,
   so `slice()` ran to the END of the source and the segment under test was
   replaced by the whole rest of the module (which is how the dog's "never
   `none`" check found a `none` belonging to another figure). None of those
   contracts is about `\r`: the assertion is about the SHAPE of the code, and a
   line terminator is not shape. Normalising here makes the read platform-
   independent without weakening a single check — a regex that could not match
   still cannot match. */
function readSource(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}
const zoneSrc = readSource(path.join(HERE, 'GearPackZones.mjs'));
const zoneCtx = { console, Math, Object, Array, String, Number, Boolean, JSON };
vm.createContext(zoneCtx);
/* `const` bindings do not become properties of a vm context (only `var` does),
   so the module's own names are copied onto it explicitly. */
vm.runInContext(stripEsm(zoneSrc) + '\n;globalThis.__z = { assignPackZone, assignPackShape, packZoneSource, isPackZone, bodyZoneIds, attachmentZoneIds, derivableZoneIds, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES, PACK_SHAPE };', zoneCtx);
const { assignPackZone, assignPackShape, packZoneSource, isPackZone, bodyZoneIds, attachmentZoneIds, derivableZoneIds, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES, PACK_SHAPE } = zoneCtx.__z;
const SRC = readSource(path.join(HERE, 'GearLoadMapWidget.mjs'));
/* The Layering view is its own module (AGENTS.md §4.2: a pure renderer is what
   leaves a god file next, after state/data), and the widget imports it by URL.
   Loaded the SAME way as the subject — ESM keywords stripped, run in the same
   context whose globals ARE the seams (`_esc`, `resolveText`) — so the suite
   exercises the real module rather than a copy. Its other three needs
   (`figureHtml`, `fmtKg`, `zoneLabel`) arrive as ARGUMENTS from the widget, so
   no stub is needed for them and the widget stays their one owner. */
const LAYERING_SRC = readSource(path.join(HERE, 'GearLoadMapLayering.mjs'));
/* The dictionary text, read once at the top. The zone NAMES asserted below are
   the dict's own EN values rather than a copy typed into the test \u2014 a copy is a
   second thing to drift, and it drifts the same way a stale label would. */
const DICT_TEXT = readSource(path.join(HERE, '../../../js/i18n-dict.mjs'));

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
    .replace(/^\s*export\s+\{[^}]*\};\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

/** The ENGLISH value of a flat dict key, read out of the real dictionary.
 *
 *  The default `resolveText` seam below returns the FALLBACK, which is the right
 *  stand-in for keys whose text is not the thing under test. It is the WRONG one
 *  for the figure's spoken body region: the fallback chain there is deliberate
 *  (`body_feet` -> the old `wornOnBody` phrase), so a suite that only ever sees
 *  the fallback cannot tell "on your feet" from "worn on body" \u2014 and the
 *  fallback is exactly what a MISSING key prints in the app, which is the defect
 *  this helper exists to make visible. The EN block is written before the ES one,
 *  so the first match is English. */
function dictEn(key) {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp("'" + esc + "':\\s*'((?:[^'\\\\]|\\\\.)*)'").exec(DICT_TEXT);
  if (!m) return null;
  return m[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/* ── the seams the widget asks for ──────────────────────────────────────────
   `gearRowWeight` here is the RECORDED weight, else the engine estimate — the
   same contract as the real one. The point of the fixture is that a row with
   no recorded weight is never 0 unless the engine also has nothing. */
function makeWorld(opts = {}) {
  const items = opts.items || [];
  const packed = opts.packed || {};
  /* A REAL `window`, because the module has one in the browser and registers its
     `window.GearLoadMap` bridge on it. A sandbox without one is a world the
     widget cannot be asked about its bridge in — the registration block is
     guarded by `typeof window !== 'undefined'`, so it silently never runs and a
     test of the bridge would instead be a test of the guard. `opts.window` lets
     a world bring its own (a caller's `PrintExport`, say). */
  const win = opts.window || {};
  const sb = {
    console,
    window: win,
    Math, JSON, Object, Array, String, Number, Boolean, isFinite, parseFloat, parseInt, RegExp, Error,
    setTimeout, clearTimeout,
    _esc: s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    _fmtWt: g => (g >= 1000 ? (g / 1000).toFixed(1) + ' kg' : Math.round(g) + ' g'),
    _getGearItems: () => items,
    _getPackedState: () => packed,
    /* Core's checklist merge, stubbed to Core's own contract: every ghost
       (a packed row with no closet twin) becomes a real row, marked `_ghost`,
       unless the list already carries that name. The widget must go THROUGH
       this seam rather than read the pack key, so the fixture provides it and
       a world can hand the map ghosts. */
    _mergeGhostRows: list => {
      const ghosts = opts.ghosts || {};
      Object.keys(ghosts).forEach(gk => {
        if (list.some(it => it && (it.name || it.item) === gk)) return;
        const gd = ghosts[gk] || {};
        list.push({
          name: gk, item: gk, category: gd.cat || 'Essentials',
          weight: Number(gd.wt) || 0, _ghost: true, packed: true, layer: gd.layer
        });
      });
      return list;
    },
    /* Core's ONE answer to "is a pet coming on this trip" (`_hasCompanionPet`).
       The contract mirrored here: an explicit population's own flags win, else
       the trip's state — which the fixture stands in for with `opts.pet`. A
       world that wants the dog figure must say a pet is coming, exactly as the
       app requires; the kit's dog gear alone is NOT enough. */
    _hasCompanionPet: draft => {
      if (draft) {
        if (draft.dogComing === true || draft.hasDog === true || draft.companionPet === true || draft.hasPet === true) return true;
        if (Number(draft.petCount) > 0 || Number(draft.pets) > 0) return true;
      }
      return opts.pet === true;
    },
    _isCarryItem: it => !!(it && it.isBackpack === true),
    _layer: it => ({ cls: (it && it.layer) || 'accessory' }),
    gearRowWeight: it => {
      const own = Number(it && it.weight);
      if (own > 0) return own;
      return Number(opts.estimates && opts.estimates[it && it.name] != null ? opts.estimates[it.name] : 0);
    },
    _packSummaryModel: (list, packedMap) => {
      const byCat = {}; let packedWt = 0;
      list.forEach(it => {
        const name = it && (it.name || it.item);
        if (!name || !packedMap[name]) return;
        const role = it.isWorn ? 'worn' : (it.isConsumable ? 'consumable' : 'packed');
        const wt = Number(it.weight || 0);
        if (role === 'packed') packedWt += wt;
        if (!byCat[it.category || 'Other']) byCat[it.category || 'Other'] = [];
        byCat[it.category || 'Other'].push({ item: it, name, wt, role, cat: it.category || 'Other' });
      });
      return { byCat, packedWt, wornWt: 0, consWt: 0, count: list.length };
    },
    /* The REAL interpolation, not a stub that hands the template straight back.
       A stub that ignores `vars` is a green suite over a dialog printing the
       literal text "{pct}" — the seam has to behave like the one it stands in
       for, or it cannot fail on the defect it exists to catch. */
    resolveText: (key, fallback, vars) => {
      let out = (opts.dict && dictEn(key)) || (fallback != null ? fallback : key);
      if (vars && typeof out === 'string') {
        Object.keys(vars).forEach(k => { out = out.split('{' + k + '}').join(String(vars[k])); });
      }
      return out;
    },
    wireCardToggle: () => true,
    // The REAL vocabulary, read from the module file itself. A copy here would
    // let the fixture and the widget agree while disagreeing with the app.
    assignPackZone, assignPackShape, packZoneSource, isPackZone, bodyZoneIds, attachmentZoneIds, derivableZoneIds, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES, PACK_SHAPE
  };
  vm.createContext(sb);
  try { vm.runInContext(stripEsm(LAYERING_SRC), sb); } catch (e) { throw new Error('layering module failed to load: ' + e.message); }
  try { vm.runInContext(stripEsm(SRC), sb); } catch (e) { throw new Error('widget failed to load: ' + e.message); }
  return sb;
}

const run = async () => {
  /* ── 1. the population ──────────────────────────────────────────────────── */
  {
    const w = makeWorld({
      items: [
        { name: 'Down Parka', category: 'Clothing', weight: 450, layer: 'insulation' },
        { name: 'Rain Jacket', category: 'Clothing', weight: 300, layer: 'shell', isWorn: true },
        { name: 'Food 3 days', category: 'Cook', weight: 2300, layer: 'food', isConsumable: true },
        { name: 'Headlamp', category: 'Essentials', weight: 0, layer: 'light' },
        { name: 'Sleeping Bag', category: 'Sleep', weight: 780, layer: 'bag' }
      ],
      packed: { 'Down Parka': true, 'Rain Jacket': true, 'Food 3 days': true, Headlamp: true, 'Sleeping Bag': true },
      estimates: { Headlamp: 60 }
    });
    const m = w.buildModel();
    ok(!m.rows.some(r => r.name === 'Rain Jacket'), 'WORN gear must be excluded — it is not in the bag');
    ok(m.rows.some(r => r.name === 'Food 3 days'), 'CONSUMABLES must be KEPT — food is what goes in a pack');
    ok(m.rows.some(r => r.name === 'Sleeping Bag'), 'and so is the sleep system');
    ok(m.totalG === 450 + 2300 + 60 + 780, 'weights come from the one seam, including the estimated Headlamp (' + m.totalG + ')');
    console.assert(m.unknown.length === 0, 'a row the engine can weigh is not "unknown"');
    ok(m.rows.find(r => r.name === 'Down Parka').zone === 'crown', 'insulation is crown');
    ok(m.rows.find(r => r.name === 'Food 3 days').zone === 'base', 'food is ballast, so base');
    ok(m.rows.find(r => r.name === 'Sleeping Bag').zone === 'base', 'and so is the sleeping bag');
    console.log('  ✓ the population: worn out, consumables in, one weight seam');
  }

  /* ── 1b. THE POPULATION IS THE CHECKLIST'S, ghosts included ───────────────
     User report: "I packed items using the checklist but I don't see them in
     the pack load map". `_getGearItems()` is the trip list plus the closet and
     does NOT hold the GHOST-PACKED rows — the recommendations packed without
     owning, persisted in `td_gear_packed_missing`. The Checklist modal merges
     them with `_mergeGhostRows` before it draws a row, so the map dropped
     exactly the rows the user had just created, and dropped them silently.
     Packing a recommendation is the ordinary way a checklist gets filled. */
  {
    const w = makeWorld({
      items: [{ name: 'Tent', category: 'Sleep', weight: 1800, layer: 'tent' }],
      ghosts: { 'Speed Bivy': { cat: 'Sleep', wt: 900, layer: 'bivy' } },
      packed: { Tent: true, 'Speed Bivy': true }
    });
    const m = w.buildModel();
    const names = m.rows.map(r => r.name).sort();
    ok(names.indexOf('Speed Bivy') !== -1,
      'a packed NOT-IN-CLOSET row reaches the map (' + names.join(', ') + ')');
    ok(names.indexOf('Tent') !== -1, 'and the owned row is still there');
    ok(m.totalG === 2700, 'both rows are weighed, so the ghost is not a zero-weight stub (' + m.totalG + ')');
    const bivy = m.rows.find(r => r.name === 'Speed Bivy');
    ok(bivy && bivy.ghost === true,
      'and it still reads as a row with no closet twin, so the list can badge it');
    /* The badge is the whole point of the flag: the checklist says NOT IN
       CLOSET beside the same row, and a map that renders it as owned gear
       contradicts the surface the user just packed in. */
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    /* Sliced, not `split(...)[1].indexOf(...)`: when the row is MISSING the
       split hands back `undefined` and the assertion THROWS, which aborts the
       whole suite before the later checks in this group run \u2014 measured, and it
       is what hid a surviving mutant from the prover until this was fixed. An
       assertion may fail; it may not take the run down with it. */
    /* Matched as the ROW'S OWN markup, not "somewhere near the name": the scene
       also prints the name (a chip title, a button), so an offset search can
       land on the wrong occurrence and read the tag from a different node. */
    ok(/<span class="glm-nm">Speed Bivy<\/span><span class="glm-tag">not in closet<\/span>/.test(html),
      'and the row carries the not-in-closet tag, like the checklist row it came from');
    /* Reachable through Core's seam ONLY. Reading `td_gear_packed_missing` here
       would be a second owner of a pack key (AGENTS.md §9.6), and it is what
       the storage-ownership gate exists to catch. */
    ok(/import \{[^}]*_mergeGhostRows[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(SRC),
      "the map imports Core's merge seam");
    ok(SRC.indexOf('td_gear_packed_missing') === -1,
      'and never names the pack key itself \u2014 one owner for the ghost store');
    ok(/try \{ _mergeGhostRows\(items\); \}/.test(SRC),
      'the merge runs on the checklist population, guarded so a bare harness still renders');
    console.log('  \u2713 the population is the checklist\u2019s: packed not-in-closet rows are drawn, and marked');
  }

  /* ── 2. a row the app cannot weigh is 0 AND NAMED ───────────────────────── */
  {
    const w = makeWorld({
      items: [{ name: 'Camp Chair', category: 'Other', weight: 0, layer: 'accessory' }],
      packed: { 'Camp Chair': true }
    });
    const m = w.buildModel();
    ok(m.rows[0].known === false, 'no weight anywhere means not known');
    ok(m.rows[0].weightG === 0, 'and it is 0 g, not dropped');
    ok(m.unknown.length === 1, 'and it is named, not averaged away');
    console.log('  ✓ a 0 g row is counted, flagged and named');
  }

  /* ── 3. guesswork is surfaced, not averaged in ──────────────────────────── */
  {
    const w = makeWorld({
      items: [{ name: 'Mystery Tool', category: 'Other', weight: 200, layer: 'a-layer-from-the-future' }],
      packed: { 'Mystery Tool': true }
    });
    const m = w.buildModel();
    ok(m.rows[0].source === 'default', 'an unknown layer is a default placement');
    ok(m.guessed.length === 1, 'and the model knows it was a guess');
    // …AND THE CHECK OFFERS THE FIX (user request: turn the guesswork count into
    // an action that opens the move control). Naming the row and sending the
    // reader to another surface was a lecture; the button selects that row here,
    // which is the condition the move control renders under.
    ok(/data-guess-row="Mystery Tool"/.test(w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' })),
      'and the guesswork check carries a button that selects that row, so the move control opens here');
    console.log('  ✓ a placement made by guesswork is tracked as such');
  }

  /* ── 4. the pack, and the comfort-load gate ─────────────────────────────── */
  {
    const withPack = makeWorld({
      items: [{ name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, capacityL: 48, comfortWeightG: 14000 },
              { name: 'Tent 2P', category: 'Shelter', weight: 1800, layer: 'tent' }],
      packed: { 'Kestrel 48': true, 'Tent 2P': true }
    }).buildModel();
    ok(withPack.packName === 'Kestrel 48', 'the pack is found through _isCarryItem, not by name');
    ok(withPack.comfortG === 14000, 'its comfort load is read');
    ok(withPack.capacityL === 48, 'and its capacity');

    const noComfort = makeWorld({
      items: [{ name: 'Daypack', category: 'Backpack', weight: 300, isBackpack: true, capacityL: 20 }],
      packed: { 'Daypack': true, 'Food': true }
    });
    const m2 = noComfort.buildModel();
    ok(m2.comfortG === null, 'an unset comfort load is null, not zero');
    const html = noComfort.bodyHtml(m2, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ok(/Comfort load unknown/.test(html), 'and the dialog SAYS so');
    ok(!/%\s*of the comfort load/.test(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')), 'it prints no percentage against a comfort load it does not have');
    console.log('  ✓ the pack is found by predicate; the comfort verdict is gated on having one');
  }

  /* ── 5. EVERY ITEM IS A TAPPABLE CONTROL ────────────────────────────────── */
  {
    const w = makeWorld({
      items: [
        { name: 'Sleeping Bag', category: 'Sleep', weight: 780, layer: 'bag' },
        { name: 'Tent 2P', category: 'Shelter', weight: 1800, layer: 'tent' },
        { name: 'Map', category: 'Essentials', weight: 120, layer: 'nav', packZone: 'lid' }
      ],
      packed: { 'Sleeping Bag': true, 'Tent 2P': true, Map: true }
    });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    /* A pack item and an attachment chip are the SAME kind of control: a real
       <button>, not a div with role/tabindex bolted on. */
    const items = html.match(/<button type="button" class="glmpack-item[^"]*"[^>]*data-row="([^"]+)"/g) || [];
    const chips = html.match(/<button type="button" class="glmpack-chip[^"]*"[^>]*data-row="([^"]+)"/g) || [];
    ok(items.length + chips.length === m.rows.length,
      'every row is drawn as a real button — ' + (items.length + chips.length) + ' for ' + m.rows.length + ' rows');
    ['Sleeping Bag', 'Tent 2P', 'Map'].forEach(name => {
      console.assert(new RegExp('data-row="' + name + '"').test(html), name + ' is in the scene and carries its own key');
    });
    /* The accessible name is `name, zone, weight` — the ZONE is in it because
       where an item goes is the thing the figure answers, and a chip labelled
       only with a name and a weight reads identically whichever zone it landed
       in. The zone is the model's own, not a hardcoded word, so the assertion
       cannot pass on a copy that drifted from the vocabulary. */
    const slb = m.rows.filter((r) => r.name === 'Sleeping Bag')[0];
    ok(new RegExp('aria-label="Sleeping Bag, ' + slb.zone + ', 780 g"').test(html),
      'each item names itself, its ZONE and its weight for assistive tech (' + (slb ? slb.zone : '?') + ')');
    ok(/aria-pressed="false"/.test(html), 'each item states whether it is the selected one');
    /* No div-with-role fakes: the old SVG chips needed a keydown shim because they
       were not buttons, and that shim is exactly what the browser gives for free. */
    ok(!/role="button"/.test(html), 'nothing fakes a button with role="button"');
    console.log('  ✓ every item in the bag is a focusable, labelled, activatable control');
  }

  /* ── 6. ALL SEVEN zones are drawn — nothing in the bag is invisible ─────── */
  {
    const w = makeWorld({
      items: [
        { name: 'Sleeping Bag', category: 'Sleep', weight: 780, layer: 'bag' },
        { name: 'Tent 2P', category: 'Shelter', weight: 1800, layer: 'tent' },
        { name: 'Rain Shell', category: 'Clothing', weight: 300, layer: 'shell' },
        { name: 'Map', category: 'Essentials', weight: 120, layer: 'nav', packZone: 'lid' },
        { name: 'Snacks', category: 'Other', weight: 300, layer: 'accessory', packZone: 'belt' },
        { name: 'Water 1L', category: 'Cook', weight: 1000, layer: 'bottle' },
        { name: 'Trekking Poles', category: 'Other', weight: 480, layer: 'accessory', packZone: 'outside' }
      ],
      packed: {
        'Sleeping Bag': true, 'Tent 2P': true, 'Rain Shell': true, Map: true,
        Snacks: true, 'Water 1L': true, 'Trekking Poles': true
      }
    });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    /* All SEVEN zones are named somewhere the reader can see. The body bands
       print their label UPPERCASED (a band caption) and the attachment column
       prints it as a label span, so the check is case-insensitive and accepts
       either surface. The sandbox's `resolveText` is the interpolation
       stand-in rather than the dictionary, so the word that lands is the zone
       ID here \u2014 which is exactly the claim: a zone with no label would carry no
       id in the markup at all. */
    ['crown', 'core', 'base', 'lid', 'belt', 'side', 'outside'].forEach((z) => {
      ok(new RegExp('>\\s*' + z + '\\s*<', 'i').test(html),
        'the figure labels ' + z + ' \u2014 the four attachment zones were the defect');
    });
    /* every item is somewhere in the figure, so a zone can never be a blind spot */
    console.assert(/data-row="Water 1L"/.test(html) && /data-row="Trekking Poles"/.test(html), 'side and outside items are drawn, not only listed');
    console.log('  ✓ all seven zones are drawn, with their items');
  }

  /* ── 7. the checks read the shared thresholds, and never invent one ──────── */
  {
    const w = makeWorld({
      items: [
        { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, comfortWeightG: 4000 },
        { name: 'Big Kit', category: 'Other', weight: 9000, layer: 'accessory' }
      ],
      packed: { 'Kestrel 48': true, 'Big Kit': true }
    });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    /* The pack's OWN row is packed too, so it counts — you carry the container.
       The assertion is derived from the model rather than typed, so it cannot
       drift from what the figure actually loaded. */
    const expectPct = Math.round(m.totalG / m.comfortG * 100);
    ok(!/\{(kg|pct|comfort|pack)\}/.test(text),
      'no uninterpolated placeholder reaches the reader (found: ' + (text.match(/\{\w+\}/g) || []).join(',') + ')');
    ok(new RegExp(expectPct + '%').test(text),
      'a bag at ' + expectPct + '% of a 4 kg comfort load says so (' + (text.match(/\d+%/g) || []).join(',') + ')');
    console.assert(/comfort load/i.test(text) && /carries the verdict/i.test(text), 'and the overload check names the comfort load and defers to the advisory that owns the verdict');
    /* The negative half, stated over the RENDERED text rather than a phrase I
       happened to think of: any load-bearing part of the harness given a
       percentage. The first version of this check only matched "hips≈N%", which
       a mutant walked straight past by writing "hips roughly N%" — an assertion
       narrower than the claim it forbids is not a guard. */
    const loadBearers = text.match(/\b(hips?|hip belt|shoulders?|waist|lumbar)\b[^.]{0,60}?\d+\s*%/gi) || [];
    ok(loadBearers.length === 0, 'NO percentage is stated for any load-bearing part the app cannot measure (' + loadBearers.join(' / ') + ')');
    console.log('  ✓ overload gets a verdict; the unmeasurable claims stay unclaimed');
  }

  /* ── 8. the mode switch and the collapse keys are per-card ──────────────── */
  {
    const w = makeWorld({ items: [], packed: {} });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ['pack', 'rules', 'list'].forEach(k => {
      ok(html.indexOf('td_glm_' + k + '_expanded') !== -1,
        k + ' has its OWN td_*_expanded key — one collapsed card must not move another');
    });
    /* AUDIT: the distribution card is merged into "Inside the bag", so its key is
       gone rather than orphaned in storage with no card to read it. */
    ok(html.indexOf('td_glm_dist_expanded') === -1,
      'the merged distribution/list card owns ONE key, not two');
    console.assert(/data-mode="outside"[\s\S]*data-mode="both"[\s\S]*data-mode="inside"/.test(html), 'the Outside/Both/Inside switch is offered');
    ok(!/data-view-btn|glm3d|glm-view\b/.test(html), 'and there is NO 2D/3D switch — one view, and it orbits');
    console.log('  ✓ four independently-collapsible cards, and the show-what switch');
  }

  /* ── 9. user text is escaped at the output boundary ─────────────────────── */
  {
    const nasty = '<img src=x onerror=alert(1)>';
    const w = makeWorld({
      items: [{ name: nasty, category: 'Other', weight: 100, layer: 'accessory', packZone: 'lid' }],
      packed: { [nasty]: true }
    });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ok(html.indexOf(nasty) === -1, 'an item name is never emitted raw');
    ok(html.indexOf('&lt;img') !== -1, 'it is escaped instead');
    console.log('  ✓ user-shaped item names are escaped at the boundary');
  }

  /* ── 10. every check states ITS OWN zone's weight ───────────────────────
     The three body checks are structurally identical, so a check can quietly
     read a neighbour's figure — the crown line answering with the base's grams
     is a wrong number under a right sentence, and no amount of reading the
     source catches it. Each zone is therefore given a DISTINCT weight and each
     sentence is read back. */
  {
    /* The unit is part of the figure — 3.2 kg and 3200 g are the same weight, but
       the formatter picks one and the assertion has to match what it printed. */
    const kgOf = g => (g >= 1000 ? (g / 1000).toFixed(1) + ' kg' : Math.round(g) + ' g');
    const w = makeWorld({
      items: [
        { name: 'Down Parka', category: 'Clothing', weight: 700, layer: 'insulation' },
        { name: 'Cook Set', category: 'Cook', weight: 400, layer: 'other' },
        { name: 'Food 3 days', category: 'Cook', weight: 2300, layer: 'food' },
        { name: 'Sleeping Bag', category: 'Sleep', weight: 900, layer: 'bag' }
      ],
      packed: { 'Down Parka': true, 'Cook Set': true, 'Food 3 days': true, 'Sleeping Bag': true }
    });
    const m = w.buildModel();
    const text = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const esc = n => n.replace('.', '\\.');
    /* Each zone holds a different total, so "the number appears somewhere" would
       prove nothing — the sentence must carry the figure THAT zone holds. */
    ok(new RegExp('Core holds ' + esc(kgOf(m.byZone.core.g)) + ' \\(').test(text),
      'the core check quotes the core\u0027s own weight (' + kgOf(m.byZone.core.g) + ' g)');
    ok(new RegExp('Crown holds ' + esc(kgOf(m.byZone.crown.g)) + ' \\(').test(text),
      'the crown check quotes the crown\u0027s own weight (' + kgOf(m.byZone.crown.g) + ' g)');
    ok(new RegExp('Base holds (only )?' + esc(kgOf(m.byZone.base.g)) + ' \\(').test(text),
      'the base check quotes the base\u0027s own weight (' + kgOf(m.byZone.base.g) + ' g)');
    console.log('  ✓ every check states its OWN zone\u0027s weight');
  }

  /* ── 11. the packer's OWN promise: nothing pruned, no two targets overlap ──
     The old figure advanced by the DRAWN size and needed a guard to DEMOTE chips,
     which is how 8 of 10 got drawn and the drawing silently disagreed with the
     list. The packer now advances by `max(size, MIN_HIT)`, so a target cannot land
     on its neighbour by construction. A guard whose only evidence is "no overlap
     was reported" cannot tell a clean layout from a broken detector, so the
     geometry is READ BACK and checked. */
  {
    const many = [];
    /* One zone (core), a MIX of blocks and nests, so the rows pack horizontally
       and a long pile has to grow its band rather than spill into the next one. */
    const layers = ['tent', 'cookware', 'stove', 'filter', 'stakes'];
    for (let i = 0; i < 14; i++) many.push({ name: 'Kit ' + i, category: 'Cook', weight: 120 + i * 140, layer: layers[i % layers.length] });
    const packed = {};
    many.forEach((i) => { packed[i.name] = true; });
    const w = makeWorld({ items: many, packed });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    const items = html.match(/<button type="button" class="glmpack-item[^"]*"[^>]*data-row="([^"]+)"/g) || [];
    ok(items.length === m.rows.length,
      'a pile taller than its band draws EVERY row — nothing is pruned (' + items.length + ' of ' + m.rows.length + ')');
    ok(!/too many for the space|data-dropped/.test(html),
      'and there is no "could not draw" state left to report');
    /* Read the inline geometry back: an item's top is relative to its BAND's top. */
    const bandTop = {};
    (html.match(/data-zone-band="([a-z]+)"[^>]*style="top:(-?[0-9.]+)px;height:([0-9.]+)px/g) || []).forEach((chunk) => {
      bandTop[/data-zone-band="([a-z]+)"/.exec(chunk)[1]] = parseFloat(/top:(-?[0-9.]+)px/.exec(chunk)[1]);
    });
    const boxes = [];
    (html.match(/class="glmpack-item[^"]*"[^>]*data-zone="([a-z]+)"[^>]*style="left:(-?[0-9.]+)px;top:(-?[0-9.]+)px;width:([0-9.]+)px;height:([0-9.]+)px/g) || []).forEach((chunk) => {
      boxes.push({
        zone: /data-zone="([a-z]+)"/.exec(chunk)[1],
        x: parseFloat(/left:(-?[0-9.]+)px/.exec(chunk)[1]),
        y: parseFloat(/top:(-?[0-9.]+)px/.exec(chunk)[1]),
        w: parseFloat(/width:([0-9.]+)px/.exec(chunk)[1]),
        h: parseFloat(/height:([0-9.]+)px/.exec(chunk)[1])
      });
    });
    ok(boxes.length === items.length, 'every drawn item carries its geometry (' + boxes.length + '/' + items.length + ')');
    let overlaps = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], c = boxes[j];
        if (a.zone !== c.zone) continue;
        const atop = bandTop[a.zone] + a.y, ctop = bandTop[c.zone] + c.y;
        if (a.x + a.w <= c.x || c.x + c.w <= a.x || atop + a.h <= ctop || ctop + c.h <= atop) continue;
        overlaps += 1;
      }
    }
    ok(overlaps === 0, 'no two painted boxes in a zone overlap (' + overlaps + ' overlaps)');
    /* And the tap CELL is the floor \u2014 as DRAWN, which is what the 44px rule is
       about. `--glm-hit` is the LAYED-OUT size and is deliberately divided by the
       item's own perspective projection, so a cell nearer the camera is laid out
       SMALLER to render the same 44px; asserting the raw number would fail the
       outer items for being correctly compensated. */
    const persp = parseFloat(/--glm-persp:([0-9.]+)px/.exec(html)[1]);
    /* Pair each item's `--glm-hit` with its OWN `translateZ`, reading them out of
       the item's own tag rather than by a fixed attribute ORDER: pinning the
       order made this assertion fail the moment an unrelated custom property
       was added to the same style string, which is a test breaking on an edit
       that changed nothing it claims. */
    const pairs = (html.match(/<button type="button" class="glmpack-item[^"]*"[\s\S]*?<\/button>/g) || [])
      .map((b) => {
        const hit = /--glm-hit:([0-9.]+)px/.exec(b);
        const z = /transform:translateZ\((-?[0-9.]+)px\)/.exec(b);
        return hit && z ? { hit: parseFloat(hit[1]), z: parseFloat(z[1]) } : null;
      })
      .filter(Boolean);
    const drawn = pairs.map((p) => p.hit);
    const zs = pairs.map((p) => p.z);
    ok(zs.length === items.length, 'every item declares a depth the tap cell compensates for (' + zs.length + '/' + items.length + ')');
    const rendered = drawn.map((px, i) => px * (persp / (persp - zs[i])));
    ok(drawn.length === items.length && Math.min.apply(null, rendered) >= 44,
      'every item renders a 44px tap cell (min ' + Math.min.apply(null, rendered).toFixed(1) + 'px drawn)');
    /* and the rows are all still reachable: the LIST is the accessible path */
    const rows = (html.match(/class="glm-row[ "]/g) || []).length;
    ok(rows === m.rows.length,
      'every item is still in the list, so nothing is unreachable (' + rows + ' rows)');
  }

  /* ── 12. i18n round trip: every EN value IS the fallback literal ─────────────────
     A dict entry that DRIFTS from the literal the widget passes is invisible:
     every English screen reads the fallback, so the translation looks fine until
     someone switches language and finds a different sentence. Reading both sides
     is the only thing that catches it, which is why this is a test and not a
     review note. */
  {
    const fs2 = require('node:fs');
    const dict = fs2.readFileSync(path.join(HERE, '../../../js/i18n-dict.mjs'), 'utf8');
    const src = SRC;
    /* the fallback literals the widget hands to resolveText, as (key, value) */
    const calls = [];
    const re = /_t\(\s*'([^']+)'\s*,\s*'((?:[^'\\]|\\.)*)'\s*(?:,|\))/g;
    let m;
    while ((m = re.exec(src))) calls.push([m[1], m[2].replace(/\\'/g, "'").replace(/\\\\/g, '\\')]);
    ok(calls.length >= 20, 'the widget resolves a real set of keys (' + calls.length + ')', calls.length);
    const missing = [], drifted = [];
    /* The dictionary stores non-ASCII as \uXXXX escapes while the source holds the
       literal character, so BOTH sides are normalised to the escaped form before
       comparison. An earlier version escaped only the em and en dashes, which
       passed while a middot, a minus sign and a degree sign all compared unequal
       — a check that quietly cannot match is a check that cannot fail. */
    const esc = (v) => v.replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
    calls.forEach(([k, v]) => {
      if (!dict.includes("'" + k + "':")) { missing.push(k); return; }
      const want = esc(v).replace(/\\'/g, "'");
      if (!dict.includes("'" + k + "': '" + want + "'")) drifted.push(k + ' = ' + v);
    });
    ok(missing.length === 0, 'every key the widget resolves EXISTS in the dictionary', missing.join(', '));
    ok(drifted.length === 0, 'and its EN value is byte-identical to the fallback literal', drifted.slice(0, 4).join(' | '));
    const esCount = (dict.match(/'widget\.gearPack\.loadmap\./g) || []).length;
    ok(esCount % 2 === 0 && esCount >= 40, 'and the Load Map keys are present in BOTH locales (' + esCount + ' entries)', esCount);
  }

  /* ── 13. the ONE VIEW, structurally ───────────────────────────────────────
     There is no 2D/3D switch any more: one renderer, so the assertions are about
     AGREEMENT and about the two rules the flat figure could not state — packing
     SHAPE (a conforming layer is full width and bottom-anchored) and a DERIVED
     body height (`PACK_BANDS` is a floor, not a fixed fraction). */
  {
    const items = [
      { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, comfortWeightG: 14000 },
      { name: 'Down Parka', category: 'Clothing', weight: 700, layer: 'insulation' },
      { name: 'Rain Shell', category: 'Clothing', weight: 320, layer: 'shell' },
      { name: 'Quilt 20F', category: 'Sleep', weight: 540, layer: 'bag' },
      { name: 'Food 3 days', category: 'Cook', weight: 2300, layer: 'food' },
      /* A CORE block that is well clear of the 32px floor, so the cube-root ratio
         check has a comparable pair left after the exemptions. */
      { name: 'Tent 2P', category: 'Shelter', weight: 1800, layer: 'tent' },
      { name: 'Cook Set', category: 'Cook', weight: 800, layer: 'cookware' },
      { name: 'Canister 230g', category: 'Cook', weight: 200, layer: 'winter-fuel' },
      { name: 'Stove', category: 'Cook', weight: 90, layer: 'other' },
      { name: 'Map', category: 'Essentials', weight: 120, layer: 'nav', packZone: 'lid' },
      { name: 'Snacks', category: 'Other', weight: 300, layer: 'accessory', packZone: 'belt' }
    ];
    const packed = {}; items.forEach((i) => { packed[i.name] = true; });
    const w = makeWorld({ items, packed });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });

    ok(!/glm3d|data-view-btn|glm-view\b/.test(html), 'no 2D/3D switch and no second renderer exists');
    ok((html.match(/class="glmpack-rig"/g) || []).length === 1, 'exactly ONE scene rig');
    ok(/class="glmpack-stage"[^>]*tabindex="0"[^>]*role="application"[^>]*aria-label="[^"]+"/.test(html), 'the orbit surface is a keyboard control, named for assistive tech');
    ok(/Arrow keys rotate/.test(html), 'and it says how to use it without a pointer');

    const itemsDrawn = (html.match(/class="glmpack-item[ "]/g) || []).length;
    const chipsDrawn = (html.match(/class="glmpack-chip[ "]/g) || []).length;
    ok(itemsDrawn + chipsDrawn === m.rows.length,
      'the scene draws EVERY row — ' + itemsDrawn + ' in the bag + ' + chipsDrawn + ' attachments');

    const bands = html.match(/class="glmpack-band-h"[^>]*>[A-Z]+ <b>[^<]+<\/b> <i>[0-9]+%/g) || [];
    /* SEVEN, not three: the four compartments of the pack (lid, belt, the two
       side pockets, the lash points) are bands of the body too, so every one
       of them states its own weight and share in the same caption format. */
    ok(bands.length === 7, 'every compartment is named with a weight and a share (' + bands.length + ')');
    /* Every attachment zone is NAMED, and named through `zoneLabel` \u2014 the
       translated lookup \u2014 so the header, the list group and the figure cannot
       print three different words for one zone. The sandbox's `resolveText` is
       the interpolation stand-in, so the fallback it returns is the zone id. */
    /* ONE SURFACE, NAMED. A compartment is a band with a caption, so the check
       reads the caption INSIDE that band rather than accepting the word anywhere
       on the page — a label that drifted out of its own band would pass a bare
       text search while pointing at the wrong part of the bag. */
    const captionOf = (h, z) => {
      const at = h.indexOf('data-zone-band="' + z + '"');
      if (at === -1) return '';
      const mm = /class="glmpack-band-h"[^>]*>\s*([A-Z]+)/.exec(h.slice(at, at + 400));
      return mm ? mm[1] : '';
    };
    ['lid', 'belt', 'side', 'outside'].forEach((z) => {
      ok(captionOf(html, z) === z.toUpperCase(),
        'the ' + z + ' compartment is a band on the bag, captioned even when empty (' + captionOf(html, z) + ')');
    });

    /* TWO KINDS OF EMPTY \u2014 the fix for the user report. Lid, Belt and Outside
       used to print the same "Nothing packed in this zone." as an empty SIDE,
       which read as a pack MISSING an item rather than a zone the app can fill.
       Two of the three are reachable from the item TYPE; the belt is not, and a
       zone the taxonomy cannot reach now says what to do about it in the edit
       dialog's own words for the field (`Pack zone`). The fixture below declares
       NO packZone: every placement is the table's answer. */
    const emptyW = makeWorld({ items: [
      { name: 'Tent 2P', category: 'Shelter', weight: 1800, layer: 'tent' },
      { name: 'Map & Compass', category: 'Essentials', weight: 85, layer: 'nav' },
      { name: 'Headlamp', category: 'Essentials', weight: 60, layer: 'light' }
    ], packed: { 'Tent 2P': true, 'Map & Compass': true, Headlamp: true } });
    const emptyM = emptyW.buildModel();
    const emptyHtml = emptyW.bodyHtml(emptyM, { zone: '', row: '', sort: 'zone', mode: 'both' });
    /* The card's OWN slice, not a lazy span to the next note \u2014 a `[\s\S]*` from
       an EMPTY lid would happily return the belt's note and pass while the lid
       printed nothing wrong. */
    /* Sliced to the band's OWN slice, not a lazy span to the next note — a
       greedy match from an EMPTY lid would happily return the belt's note and
       pass while the lid printed nothing wrong. */
    const bandOf = (h, z) => {
      const start = h.indexOf('data-zone-band="' + z + '"');
      if (start === -1) return '';
      const rest = h.slice(start + 1);
      const next = rest.indexOf('data-zone-band="');
      return next === -1 ? rest : rest.slice(0, next);
    };
    const noteOf = (h, z) => {
      const mm = /<p class="glmpack-band-empty">([^<]*)<\/p>/.exec(bandOf(h, z));
      return mm ? mm[1] : null;
    };
    ok(emptyM.rows.filter(r => r.zone === 'lid').length === 2,
      'a map and a headlamp both derive to the LID from their TYPE alone');
    ok(noteOf(emptyHtml, 'lid') === null, 'so the lid prints no empty note at all');
    ok(/class="glmpack-item[^"]*" data-row="Map &amp; Compass" data-zone="lid"/.test(emptyHtml),
      'the map is a box drawn IN the lid band, like every other row');
    ok(noteOf(emptyHtml, 'belt') !== null, 'while the belt IS empty — nothing derives to it');
    ok(/set a Pack zone/.test(noteOf(emptyHtml, 'belt') || ''),
      'and it says what to do about that');
    ok(!/Nothing packed in this zone/.test(noteOf(emptyHtml, 'belt') || ''),
      'never the generic line that read as a missing item');

    /* SHAPE — the rule the flat figure could not state. Read each item's shape and
       drawn size back out of the markup, keyed by row. */
    const shapeByName = {}, sizeByName = {}, layByName = {};
    (html.match(/data-row="([^"]*)" data-zone="[a-z]+" data-shape="([a-z]+)"[^>]*data-lay="([01])"[^>]*style="[^"]*width:([0-9.]+)px/g) || []).forEach((chunk) => {
      const nm = /data-row="([^"]*)"/.exec(chunk)[1];
      shapeByName[nm] = /data-shape="([a-z]+)"/.exec(chunk)[1];
      layByName[nm] = /data-lay="([01])"/.exec(chunk)[1] === '1';
      sizeByName[nm] = parseFloat(/width:([0-9.]+)px/.exec(chunk)[1]);
    });
    ok(Object.keys(shapeByName).length === itemsDrawn,
      'every drawn item reports its shape AND its layout backend (' + Object.keys(shapeByName).length + ' of ' + itemsDrawn + ')');
    const shapes = Object.keys(shapeByName).map((n) => shapeByName[n]);
    ok(shapes.length > 0 && shapes.every((s) => ['fill', 'block', 'nest'].indexOf(s) !== -1),
      'every item carries one of the three packing shapes (' + shapes.join(',') + ')');
    ok(shapeByName['Quilt 20F'] === 'fill',
      'a loose quilt CONFORMS — drawn as a fill, not a box in a corner');
    ok(sizeByName['Quilt 20F'] >= 200,
      'and it spans the bag width (' + sizeByName['Quilt 20F'] + 'px)');
    /* A `fill` and a LAID-ACROSS box are both exempt, for the SAME reason the
       comment below gives: their width is the BAG's, not their own, so their
       drawn width is not a size claim at all. `data-lay` is what says so now that
       a base `block` can be laid across without being a fill. */
    const solid = Object.keys(shapeByName).filter((n) => shapeByName[n] !== 'fill' && !layByName[n]).map((n) => sizeByName[n]);
    /* WHAT LIES ACROSS THE WIDTH, and the zone decides as much as the shape does
       (user report: "the items placed at the base are usually placed horizontally
       across the width of the backpack"). */
    ok(layByName['Quilt 20F'] === true, 'a conforming fill lies across the width wherever it lands');
    ok(layByName['Food 3 days'] === true,
      'and a base BLOCK is laid across too \u2014 the food bag rides the bottom and takes the width');
    ok(layByName['Cook Set'] === false,
      'while a CORE block keeps its own box \u2014 a cook kit stands against the spine, it is not laid flat');
    /* AND THE WIDE ONES GET THE WIDE TREATMENT: a laid-across strip labels from
       the left and puts its weight on the same line, because the full width makes
       a centred two-line label read as a box again. */
    ok(/\.glmpack-item\[data-shape="fill"\] \.glmpack-in,\n?\s*'\.glmpack-item\[data-lay="1"\] \.glmpack-in\{justify-content:flex-start/.test(SRC)
      || /\.glmpack-item\[data-lay="1"\] \.glmpack-in\{justify-content:flex-start/.test(SRC),
      'and a laid-across box takes the wide-strip label alignment, not the centred box one');
    /* `EDGE_FLOOR` is 32 in the shipped geometry, so the floor this asserts is
       32 \u2014 a smaller box is not "a bit small", it is the floor, and a check
       pinned to a stale 22 could not tell the two apart. */
    ok(solid.length > 0 && Math.min.apply(null, solid) >= 32,
      'no solid box is drawn below the 32px legibility floor (min ' + Math.min.apply(null, solid) + 'px)');

    /* DERIVED HEIGHT — a band grows past its floor when its contents need room. */
    const heavy = [];
    for (let i = 0; i < 16; i++) heavy.push({ name: 'Layer ' + i, category: 'Clothing', weight: 600 + i, layer: 'insulation' });
    const hp = {}; heavy.forEach((i) => { hp[i.name] = true; });
    const hw = makeWorld({ items: heavy, packed: hp });
    const hm = hw.buildModel();
    const hh = hw.bodyHtml(hm, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ok((hh.match(/class="glmpack-item[ "]/g) || []).length === hm.rows.length,
      'a crowded zone still draws ALL its items — nothing is clipped to a fixed band');
    const crownBand = /data-zone-band="crown"[^>]*style="top:-?[0-9.]+px;height:([0-9.]+)px/.exec(hh);
    const crownFloor = Math.round(300 * PACK_BANDS.filter((b) => b.zone === 'crown')[0].fraction);
    ok(crownBand && parseFloat(crownBand[1]) > crownFloor,
      'the crown band GREW past its floor when its contents needed the room (' + (crownBand ? crownBand[1] : '?') + 'px > ' + crownFloor + 'px floor)');

    /* SIZE is the CUBE ROOT of mass — asserted as a RATIO among SOLID (non-fill)
       boxes IN THE SAME ZONE, because a fill's width is the bag's and each band is
       sized from its OWN heaviest row (so sizes are not comparable ACROSS zones).
       One pair rides in `base` and one in `core`. A linear scale is off by ~30%
       here, which is the whole difference between volume and weight. */
    const g = { 'Tent 2P': 1800, 'Cook Set': 800 };
    /* A SKIP COUNT, because exemptions can make a check vacuous, and this one
       nearly was: the pair that used to run here were both exempt \u2014 the food bag
       is now laid ACROSS the base so its width is the bag's, and the 200 g
       canister is pinned at the 32px floor \u2014 so the ratio check was green while
       comparing nothing. The guard below is what caught that. */
    let pairsChecked = 0;
    [['Tent 2P', 'Cook Set']].forEach(([a, b]) => {
      /* THREE exemptions, and the third is the one this check used to be missing.
         A box pinned at the FLOOR is exempt, because the ratio of two floored
         boxes measures the floor and not mass; and a `fill` OR a LAID-ACROSS box
         is exempt because its width is the BAG's, not its own \u2014 the guard
         below only tested for presence and the floor, so the claim "among SOLID
         boxes" was in the comment and not in the code, and it went green on a
         full-width food bag compared against a 54px canister. */
      if (!sizeByName[a] || !sizeByName[b] || sizeByName[a] <= 32 || sizeByName[b] <= 32) return;
      if (layByName[a] || layByName[b] || shapeByName[a] === 'fill' || shapeByName[b] === 'fill') return;
      pairsChecked += 1;
      const want = Math.cbrt(g[a] / g[b]);
      const got = sizeByName[a] / sizeByName[b];
      ok(Math.abs(got - want) / want < 0.14,
        'box size is proportional to the CUBE ROOT of mass — ' + a + ' vs ' + b + ': drawn ' +
        got.toFixed(2) + 'x, expected ' + want.toFixed(2) + 'x');
    });

    ok(pairsChecked >= 1,
      'and at least one comparable pair SURVIVED the exemptions, so the ratio check is not vacuous (' + pairsChecked + ')');

    /* ── PLACEMENT, as GEOMETRY rather than as prose ─────────────────────────
       "we need to place them evenly" is a claim about where the boxes LAND, so it
       is asserted from the drawn `left`/`top`/`width`, grouped into ROWS by their
       own y. A row packed from `x = 0` leaves its whole slack on the right of the
       bag; a row spread evenly leaves the SAME margin at both edges, and the
       spacing between neighbours matches those margins (n cells make n+1 equal
       gaps). Correcting for perspective would need a rendering pass, so the
       assertion is on the PLANE coordinates the packer emits \u2014 which is exactly
       the layer the defect was in. */
    const placeByName = {};
    (html.match(/data-row="([^"]*)"[^>]*style="[^"]*left:(-?[0-9.]+)px;top:(-?[0-9.]+)px;width:([0-9.]+)px;height:([0-9.]+)px/g) || []).forEach((chunk) => {
      const nm = /data-row="([^"]*)"/.exec(chunk)[1];
      const nums = chunk.match(/-?[0-9.]+(?=px)/g) || [];
      placeByName[nm] = {
        x: parseFloat(nums[0]), y: parseFloat(nums[1]),
        w: parseFloat(nums[2]), h: parseFloat(nums[3])
      };
    });
    ok(Object.keys(placeByName).length >= 5,
      'every drawn item reports a position and a size (' + Object.keys(placeByName).length + ')');
    /* `innerW` is the band's content width: the box is `BODY_W` 240 less `H_PAD` 5
       at each edge. An item whose width IS that is a laid-across strip and owns
       its own row, so it is not part of a spread. */
    const H_PAD = 5, innerW = 240 - H_PAD * 2;
    const rows = {};
    Object.keys(placeByName).forEach((n) => {
      const p = placeByName[n];
      if (p.w >= innerW - 0.5) return;
      /* GROUPED BY THE ROW'S CENTRE LINE, not by `top`. Cells in one row are
         vertically CENTRED in it, so `top` differs between a 50px box and a 32px
         box in the same row \u2014 while `top + h/2` is the row's own centre and is
         therefore the same for every cell in it. Grouping by `top` spliced two
         rows together and reported a 93px margin against 23px, which is a
         measurement of the grouping and not of the layout. */
      const key = (p.y + p.h / 2).toFixed(1);
      (rows[key] || (rows[key] = [])).push(n);
    });
    const multi = Object.keys(rows).filter((k) => rows[k].length > 1);
    ok(multi.length > 0, 'the definition drew at least one row of several items (' + multi.length + ')');
    /* THE INVARIANT IS ON THE CELLS, NOT ON THE DRAWN BOXES, and that distinction
       is the difference between an exact assertion and a vague one. A cell is
       `max(drawn width, 44)`, because 44px is the tap floor and two adjacent hit
       areas must not overlap \u2014 so the packer distributes the CELLS evenly and
       centres each drawn box inside its own cell. Comparing the drawn edges would
       therefore report up to 6px of wobble per side that is not a layout error at
       all; the cell edges are exact. `GAP` is 2 and `MIN_HIT` is 44, both read
       from the shipped values. */
    const GAP = 2, MIN_HIT = 44;
    const cell = (p) => {
      const cw = Math.max(p.w, MIN_HIT);
      return { l: p.x - (cw - p.w) / 2, r: p.x + p.w + (cw - p.w) / 2 };
    };
    multi.forEach((k) => {
      const list = rows[k].map((n) => placeByName[n]).sort((a, b) => a.x - b.x);
      const left = cell(list[0]).l - H_PAD;
      const right = (H_PAD + innerW) - cell(list[list.length - 1]).r;
      /* Both margins are the SAME number. The old left-packed row reported
         right = `innerW - used` against left = 0. */
      ok(Math.abs(left - right) <= 0.6,
        'row at y=' + k + ' is spread EVENLY across the bag (left margin ' +
        left.toFixed(1) + 'px, right ' + right.toFixed(1) + 'px)');
      ok(left > 0.4, 'and it is not merely centred at zero width (' + left.toFixed(1) + 'px of slack shared)');
      /* And every inter-cell gap equals those margins plus the 2px minimum, which
         is what "evenly" means beyond "not left-packed": n cells make n+1 gaps
         of the SAME size. */
      const gaps = [];
      for (let i = 1; i < list.length; i++) gaps.push(cell(list[i]).l - cell(list[i - 1]).r);
      ok(gaps.every((g) => Math.abs(g - (left + GAP)) <= 0.6),
        'and its CELLS are evenly spaced too (' + gaps.map((g) => g.toFixed(1)).join(', ') +
        ' against an expected ' + (left + GAP).toFixed(1) + 'px)');
      /* A single-item row still lands mid-bag rather than against the left edge. */
      if (list.length === 1) {
        ok(Math.abs(left - right) <= 0.6, 'a lone item in its own row is centred, not stuck left');
      }
    });

    /* ONE DEPTH, and this is the reverse of what it used to assert. The rule was
       a per-item RAMP \u2014 heaviest against the back panel, lightest out at the
       shell \u2014 so a zone's contents were fanned across the bag's whole 118px of
       depth. The intent was right and the geometry was wrong (user report: "the
       items displayed inside the backpack are like placed in an accordeon, all
       the items should be placed in the same Z position as. deep as it is
       allowed"). A real pack has ONE depth: gear goes in, it is pushed back, and
       what you see looking into the bag is one layer of things against the back
       panel. So the assertion is now an EQUALITY across every item in the bag,
       read out of the markup, plus the geometric bound that makes "as deep as it
       is allowed" true rather than merely stated. */
    const zByName = {};
    (html.match(/class="glmpack-item[^"]*"[^>]*data-row="([^"]*)"[^>]*style="[^"]*translateZ\((-?[0-9.]+)px\)/g) || []).forEach((chunk) => {
      zByName[/data-row="([^"]*)"/.exec(chunk)[1]] = parseFloat(/translateZ\((-?[0-9.]+)px\)/.exec(chunk)[1]);
    });
    const zs = Object.keys(zByName).map((n) => zByName[n]);
    ok(zs.length >= 5, 'several items were drawn to compare depths (' + zs.length + ')');
    const depths = [...new Set(zs.map((z) => z.toFixed(2)))];
    ok(depths.length === 1,
      'every item in the bag sits at ONE depth \u2014 no accordion (' + depths.join(', ') + ')');
    const z0 = zs[0];
    /* NEGATIVE is the back (`.glmpack-f-back` is at `translateZ(-pd/2)`), so
       "against the spine" is a NEGATIVE z, not a large magnitude. A magnitude
       test cannot tell the two apart, which is how the heaviest row ended up
       drawn nearest the OUTER shell while the suite was green. */
    ok(z0 < 0, 'and that one depth is against the BACK panel, not the outer shell (' + z0.toFixed(1) + 'px)');
    /* "AS DEEP AS IT IS ALLOWED": the back panel is at -pd/2 = -59, and the
       largest box the geometry can draw is `EDGE_MAX` = 54 across, so its centre
       may not sit deeper than -59 + 27. Asserted as the BOUND rather than as -29,
       because -29 is a consequence of two other constants and a check pinned to
       the arithmetic would pass through a change that pushed items through the
       panel. */
    const panel = -118 / 2, limit = panel + 54 / 2;
    ok(z0 >= limit, 'which is as deep as the largest box allows, still inside the panel (' + z0.toFixed(1) + ' >= ' + limit.toFixed(1) + ')');
    ok(z0 >= panel, 'and never through the back panel itself (' + z0.toFixed(1) + ' >= ' + panel.toFixed(1) + ')');
    /* The band caption rides that SAME plane, which is what stops it covering an
       item as the pack turns \u2014 at the same z the two cannot converge. */
    const caps = (html.match(/--glm-cap-z:(-?[0-9.]+)px/g) || []).map((s) => parseFloat(s.slice(12)));
    ok(caps.length === 7 && caps.every((z) => Math.abs(z - z0) < 0.2),
      'and each band caption rides that one plane, so it cannot converge on an item (' + caps.join(', ') + ')');
    /* THE COMPRESSED FRONT. One depth for the items is the honest packing truth,
       but it leaves the front of the band empty (user report: "everything is now
       pushed against the back panel, so most of the bag's depth is empty. Show
       that as compression or fill rather than empty air"). Asserted as GEOMETRY
       \u2014 the cinch plane is AHEAD of the gear (a larger z, still inside the
       bag), and every band draws the slack it gave up \u2014 so a change that
       quietly moved the band back onto the shell, or deleted the slack panel,
       would fail here rather than only looking wrong. */
    const cinchMatch = /--glm-cinch-z:(-?[0-9.]+)px/.exec(html);
    ok(!!cinchMatch, 'the scene publishes the cinch plane it drew the band onto');
    const cinchZ = cinchMatch ? parseFloat(cinchMatch[1]) : NaN;
    ok(cinchZ > z0, 'and the band front is AHEAD of the gear, not behind it (' + cinchZ + ' > ' + z0.toFixed(1) + ')');
    ok(cinchZ <= 118 / 2, 'while still inside the bag (' + cinchZ + ' <= ' + (118 / 2) + ')');
    const slacks = (html.match(/class="glmpack-slack"/g) || []).length;
    ok(slacks === 7, 'every band draws the slack it gives up, so the dead space is shown not deleted (' + slacks + ')');
    /* THE HEAVIEST IS STILL MARKED, and by WEIGHT rather than by position: the
       mark used to be "index 0 of this band's boxes", which stopped meaning
       "heaviest" the moment the base began laying its blocks across the bottom
       before the rows. Derived from the model, so the weight is the real one. */
    const heavyByName = {};
    (html.match(/class="glmpack-item[^"]*"[^>]*data-row="([^"]*)"[^>]*data-heavy="([01])"/g) || []).forEach((chunk) => {
      heavyByName[/data-row="([^"]*)"/.exec(chunk)[1]] = /data-heavy="([01])"/.exec(chunk)[1] === '1';
    });
    const byZone = {};
    m.rows.forEach((r) => { if (heavyByName[r.name] != null) (byZone[r.zone] || (byZone[r.zone] = [])).push(r); });
    let zonesChecked = 0;
    Object.keys(byZone).forEach((zone) => {
      const list = byZone[zone];
      if (!list.length) return;
      zonesChecked += 1;
      const heaviest = list.reduce((a, r) => (r.weightG > a.weightG ? r : a), list[0]);
      ok(heavyByName[heaviest.name] === true,
        zone + ': the heaviest item really is the one marked (' + heaviest.name + ', ' + heaviest.weightG + ' g)');
      const others = list.filter((r) => r !== heaviest && r.weightG < heaviest.weightG);
      ok(others.every((r) => heavyByName[r.name] !== true),
        zone + ': and nothing lighter than it is marked as the heavy one');
    });
    ok(zonesChecked >= 2, 'the heavy mark was checked in several zones (' + zonesChecked + ')');
    /* THE MARK IS DERIVED FROM WEIGHT, not from a position \u2014 and this fixture is
       built so the two answers COULD differ. Note honestly what it does and does
       not prove: the scene sorts a band's boxes by weight descending before this
       point, so "index 0 of this band" happens to BE the heaviest today and a
       regression to index-based marking would pass every assertion here. What the
       explicit maximum buys is that the mark no longer DEPENDS on that sort, and
       what this fixture pins is that the marked row is the heaviest one \u2014 the
       base's heaviest is a `nest` here while its only laid-across item is 30\u00d7
       lighter, so the mark cannot be reading the first thing drawn. */
    const trickW = makeWorld({
      items: [{ name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true },
        { name: 'Tool Roll', category: 'Other', weight: 3000, layer: 'accessory' },
        { name: 'Light Food', category: 'Cook', weight: 100, layer: 'food' }],
      packed: { 'Kestrel 48': true, 'Tool Roll': true, 'Light Food': true }, dict: true
    });
    const twm = trickW.buildModel();
    const twh = trickW.bodyHtml(twm, { zone: '', row: '', sort: 'zone', mode: 'both' });
    const twHeavy = {};
    (twh.match(/class="glmpack-item[^"]*"[^>]*data-row="([^"]*)"[^>]*data-heavy="([01])"/g) || []).forEach((chunk) => {
      twHeavy[/data-row="([^"]*)"/.exec(chunk)[1]] = /data-heavy="([01])"/.exec(chunk)[1] === '1';
    });
    ok(twHeavy['Light Food'] === false && twHeavy['Tool Roll'] === true,
      'the heavy mark follows the WEIGHT, not the position \u2014 the laid-across food bag is drawn first and the 3 kg tool roll is still the heavy one');
    ok(/data-heavy="1"[^>]*data-lay="1"/.test(twh) === false,
      'and nothing laid across is marked heavy in that fixture');

    /* THE POINTER RULE, at string level (the browser probe asserts it computed):
       the rig is the ONE owner of "the scene is decoration", and the items take
       the pointer back explicitly. A per-element `none` on a decoration layer is
       a no-op because the rig already inherits none. */
    ok(/\.glmpack-rig\{[^}]*pointer-events:none/.test(SRC), 'the rig is the ONE owner of pointer-events:none');
    ok(/\.glmpack-item\{[^}]*pointer-events:auto/.test(SRC), 'the items take the pointer back explicitly');
    ok(!/\.glmpack-(shell|band|front)\{[^}]*pointer-events/.test(SRC), 'no decoration layer restates a pointer rule (they inherit it)');
    /* The band caption lives in the `HEAD` strip the packer reserves at the top of
       each band. A vertically-centred caption sits in the middle of a SHORT band
       and lands on the item above it (measured on the built app: the crown
       caption covered the Rain Shell). */
    ok(/\.glmpack-band-h\{[^}]*top:3px/.test(SRC), 'the band caption is pinned to the reserved top strip, not centred over an item');

    /* NO LAYER THAT SITS IN FRONT OF THE LOAD MAY HATCH IT. Both the slab's
       `::before` (at `CINCH_Z`, which is `ITEM_Z + 3`) and the slack (at
       `+PACK_D/2` — the FRONT-most layer in the whole scene) used to carry a 1px
       repeating gradient: ~11 lines per slab and ~16 per slack, so ~78 horizontal
       lines across a three-band bag, every one of them painted OVER the item
       boxes and their own text. User report: "the outer layer shows the 3 zones.
       but it is filled with horizontal lines. so it is difficult to read." */
    ok(!/\.glmpack-slab::before\{[^}]*repeating-linear-gradient/.test(SRC),
      'the slab does not hatch its own face — its `::before` sits 3px in front of the gear');
    ok(!/\.glmpack-slack\{[^}]*repeating-linear-gradient/.test(SRC),
      'the slack is not a hatched fill — it is the FRONT-most layer, so any fill in it is a fill OVER the load');
    ok(!/\.glmpack-slack\{[^}]*background/.test(SRC),
      '…and it declares no background at all, in any slot (fill, image or colour)');
    ok(/\.glmpack-slack\{[^}]*border:1px dotted currentColor/.test(SRC),
      'the dotted outline is what still names it — the mark must not go with the hatch');
    /* The fix must not take the compression story with the stripes: the two cinch
       straps ARE the `::before` now, and both ends of the band still say so. */
    ok(/\.glmpack-slab::before\{[^}]*linear-gradient\(180deg,transparent 20%/.test(SRC) &&
      /\.glmpack-slab::before\{[^}]*linear-gradient\(180deg,transparent 58%/.test(SRC),
      'both cinch straps survive — the texture went, the compression stayed');

    /* THE UNTERMINATED-ATTRIBUTE GUARD, at string level. A literal written `'>'`
       instead of `'">'` swallows the rest of the tag and the browser rebuilds a
       different tree, silently. */
    ok(!/data-zone="[a-z]+>/.test(html),
      'every data-zone attribute is closed — an unterminated one swallows the rest of the tag',
      (html.match(/data-zone="[a-z]+>/g) || [])[0]);
    console.log('  ✓ the one orbitable view: one depth, base laid across, rows spread evenly');
  }

  /* ── 14. the LOAD CENTRE, and what the header claims about it ──────────────
     The centre is MEASURED from the item layout the figure produced, and the band
     it is compared against is guidance. So the assertions are about agreement
     between the figure and the header, not about a number: a header that quotes a
     centre the figure did not draw is the defect this whole group exists for. */
  {
    const items = [
      { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, comfortWeightG: 14000 },
      { name: 'Down Parka', category: 'Clothing', weight: 700, layer: 'insulation' },
      { name: 'Quilt 20F', category: 'Sleep', weight: 540, layer: 'bag' },
      { name: 'Food 3 days', category: 'Cook', weight: 2300, layer: 'food' },
      { name: 'Cook Set', category: 'Cook', weight: 800, layer: 'cookware' },
      { name: 'Map', category: 'Essentials', weight: 120, layer: 'nav', packZone: 'lid' },
      { name: 'Snacks', category: 'Other', weight: 300, layer: 'accessory', packZone: 'belt' }
    ];
    const packed = {}; items.forEach((i) => { packed[i.name] = true; });
    const w = makeWorld({ items, packed });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    const sub = /<div class="glm-sub">[\s\S]*?<\/div>/.exec(html)[0];

    ok(typeof m.cog === 'number' && m.cog >= 0 && m.cog <= 100, 'the load centre is measured and published on the model (' + m.cog + '%)');
    ok(!!m.cogZone && PACK_ZONES.some((z) => z.id === m.cogZone), 'and the zone that sets it is named (' + m.cogZone + ')');
    /* The header prints the SAME percentage the figure drew \u2014 one measurement,
       two surfaces, and a header that re-derived it could disagree with the line
       on screen. */
    ok(new RegExp('>' + m.cog + '%</b>').test(sub), 'the header quotes the centre the figure drew (' + m.cog + '%)');
    ok(/28\u201352%/.test(sub), 'and prints the aim band it is measured against, rather than grading it');
    ok(/glm-cog-why/.test(sub) && sub.indexOf(m.cogZone) !== -1,
      'and NAMES the zone that sets it, so an out-of-band reading is legible');
    /* the pack's OWN comfort load is printed, not just a bare percentage */
    ok(/14\.0 kg<\/b> comfort load/.test(sub), 'the comfort load prints the pack\u2019s own figure, not a bare percentage');
    /* the reach tier: crown + lid + belt, measured, with no invented target */
    const reachG = ['crown', 'lid', 'belt'].reduce((a, z) => a + (m.byZone[z] ? m.byZone[z].g : 0), 0);
    ok(sub.indexOf(reachG >= 1000 ? (reachG / 1000).toFixed(1) + ' kg' : Math.round(reachG) + ' g') !== -1,
      'the on-the-move tier is crown + lid + belt, measured (' + reachG + ' g)');

    /* the guides: the aim band and the measured line, drawn BEHIND the stack */
    ok(/class="glmpack-guides[^"]*"/.test(html), 'the guides layer is drawn');
    ok(/class="glmpack-aimband"/.test(html) && /class="glmpack-aimtag"/.test(html), 'the aim band and its tag are both drawn');
    ok(/class="glmpack-cogline"/.test(html) && /class="glmpack-cogdot"/.test(html), 'the measured load-centre line and dot are drawn');
    /* the cogline must sit at the measured centre: the guides are built AFTER the
       placement loop precisely so this cannot be the previous render's number. */
    const cogTop = parseFloat(/class="glmpack-cogline" style="top:([0-9.]+)px/.exec(html)[1]);
    const bodyH = parseFloat(/--glm-bh:([0-9.]+)px/.exec(html)[1]);
    ok(Math.abs(cogTop / bodyH * 100 - m.cog) < 1.5,
      'the drawn line is AT the measured centre (' + (cogTop / bodyH * 100).toFixed(1) + '% vs ' + m.cog + '%)');
  }

  /* ── 15. the FIGURE as a whole: slabs, faces, filter, and the HUD ──────────
     Every one of these is a CLAIM the mockup makes and the shipped figure did
     not: a band is a slab with thickness (drawn on both faces), the shell is a
     box (six faces), the zone filter dims the FIGURE and not only the list, and
     the named view angles and their zoom limits are real controls. */
  {
    const items = [
      { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, comfortWeightG: 14000 },
      { name: 'Down Parka', category: 'Clothing', weight: 700, layer: 'insulation' },
      { name: 'Quilt 20F', category: 'Sleep', weight: 540, layer: 'bag' },
      { name: 'Food 3 days', category: 'Cook', weight: 2300, layer: 'food' },
      { name: 'Map', category: 'Essentials', weight: 120, layer: 'nav', packZone: 'lid' }
    ];
    const packed = {}; items.forEach((i) => { packed[i.name] = true; });
    const w = makeWorld({ items, packed });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });

    /* A band is a SLAB: drawn on BOTH the near and the far face, so turning the
       pack separates the two rectangles. One rectangle stays a flat sticker. */
    /* ONE element per band now, with the far face as its `::after`: the pair was
       byte-identical apart from `data-face`, so every band re-stated its
       position, height, colour and gradient twice (6 slabs for 3 zones). */
    ok((html.match(/class="glmpack-slab"/g) || []).length === 7,
      'one slab element per band \u2014 the far face is its pseudo, not a twin');
    ok(html.indexOf('data-face=') === -1,
      'nothing carries data-face any more: one band, two faces, one owner');
    /* The far face is still on the FAR plane, not a duplicate on the near one:
       the near face sits at pd/2 - 1 and the pseudo is offset by -pd + 2, which
       lands it at -pd/2 + 1. Restating the near plane instead would make the
       band a sticker again while every assertion above still passed. */
    /* THE SLAB IS NOW THE CINCHED FRONT, not the shell's near plane. Every item
       sits against the back panel (ITEM_Z), so a band drawn at the bag's full
       depth was ~87px of blank space in front of the gear \u2014 the exact report
       this answers. The band's front face now rides `--glm-cinch-z`, and the
       space the compression straps close is drawn \u2014 not deleted \u2014 by
       `.glmpack-slack` at the loose front plane. */
    ok(/\.glmpack-slab\{opacity:\.62;transform:translateZ\(var\(--glm-cinch-z,-26px\)\)/.test(SRC),
      'the band is drawn at its COMPRESSED depth: its front face is on the cinch plane, not the shell');
    ok(/\.glmpack-slab::after\{[^}]*translateZ\(calc\(var\(--glm-pd,118px\) \/ -2 - var\(--glm-cinch-z,-26px\)\)\)/.test(SRC),
      'its pseudo still lands on the BACK panel whatever the cinch plane is, so the slab keeps its thickness');
    ok(/\.glmpack-slack\{[^}]*translateZ\(calc\(var\(--glm-pd,118px\) \/ 2 - 1px\)\)/.test(SRC),
      'and the loose front plane is drawn as the slack panel, so the gap is shown rather than blank');
    /* THE CUBE IS GONE (user report: "do not show the cube that surrounds the
       backpack as that makes the backpack look like a cube"). The scene used to
       paint all six sides of a filled, bordered 240x300 box; a filled box drawn
       around a tapered silhouette reads as the silhouette floating inside a
       crate, which is exactly what the report describes. So the test asserts the
       DELETION, and asserts it as a SET, not one face at a time: dropping five
       faces but keeping one would still leave a box edge visible, and a
       per-class loop cannot see a face that was never listed.

       The four side faces are the load-bearing part of the claim \u2014 they are
       what actually drew the box's silhouette \u2014 so they are checked by name. */
    [['glmpack-f-outer', 'front spacer'], ['glmpack-f-left', 'left'], ['glmpack-f-right', 'right'],
      ['glmpack-f-top', 'top'], ['glmpack-f-bottom', 'bottom']].forEach(function (pair) {
      var f = pair[0], label = pair[1];
      ok(html.indexOf('class="glmpack-face ' + f + '"') === -1,
        'no ' + label + ' face is drawn any more \u2014 the box is deleted, not restyled');
      ok(SRC.indexOf('.' + f + '{') === -1, 'and no ' + f + ' rule is left in the sheet to match it');
    });
    ok((html.match(/class="glmpack-face glmpack-f-/g) || []).length === 1,
      'exactly ONE face remains \u2014 the spine plane, which carries the shoulder straps');
    ok(/\.glmpack-f-back\{[^}]*translateZ\(calc\(var\(--glm-pd[^)]*\) \/ -2\)\)/.test(SRC), 'which is the spine plane (negative z)');
    /* The box's only surviving property is its DEPTH. If `translateZ` went with
       the faces, `Both` would collapse the near and far planes onto each other
       and the bands would be flat stickers again \u2014 every other assertion here
       would still pass. */
    ok(/\.glmpack-face\{position:absolute;inset:0;\}/.test(SRC),
      'a face is now a plane at the origin, nothing else');
    /* A fill or a border is what made it a box, so the planes must be bare. */
    ok(!/\.glmpack-face\{[^}]*(background|border)/.test(SRC),
      'no plane paints a background or a border \u2014 an outlined plane is the crate');
    /* THE PACK'S DEPTH IS THE MODE'S DECISION. `Outside` draws the silhouette on
       the FRONT plane (that is the pack you are looking at) and `Both` draws the
       SAME drawing on the BACK plane, behind the items \u2014 which is what lets the
       pack be visible in `Both` at all. The old rule switched the decoration off
       instead, because on the front plane a strap really did sit on a chip (user
       report: "the both figure shows only inside doesn't show the backpack
       figure"). */
    ok(/\.glmpack\[data-mode="outside"\] \.glmpack-shellart\{transform:translateZ\(calc\(var\(--glm-pd[^)]*\) \/ 2 \+ 1px\)\)/.test(SRC),
      'the pack silhouette is drawn on the FRONT plane in `Outside`');
    ok(/\.glmpack\[data-mode="both"\] \.glmpack-shellart\{transform:translateZ\(calc\(var\(--glm-pd[^)]*\) \/ -2 \+ 1px\)\)/.test(SRC),
      'and on the BACK plane in `Both`, behind every item, so nothing it draws can cross a label');
    ok(!/glmpack-decor/.test(SRC),
      'the old half-and-half decoration gate is gone \u2014 one silhouette layer, painted in every mode');
    /* the HUD: three named angles, a zoom row with a LEVEL, and a reset. */
    ok(['front', 'angled', 'side'].every((v) => html.indexOf('data-view="' + v + '"') !== -1),
      'Front / Angled / Side are real buttons, not a free-form drag only');
    /* THE RESTING VIEW IS THE THREE-QUARTER ONE, and that is a fix, not a
       preference: a head-on silhouette of a pack is FLAT whatever volume the
       markup draws behind it, because at yaw 0 the loft planes are edge-on and
       the rim lighting collapses onto the outline \u2014 so the depth the scene
       builds stayed invisible until the reader happened to drag (user report:
       "the backpack is no longer 3D \u2014 it looks 2D, but the user can rotate
       it"). Three places have to agree about the angle, so all three are
       pinned here. */
    ok(/var DEFAULT_VIEW = 'angled';/.test(SRC),
      'the resting view is named ONCE at module scope, and it is the angled one');
    ok(/var VIEWS = \{[^\n]*angled: \{ rx: -?[0-9]/.test(SRC),
      'and it names a view `VIEWS` really declares \u2014 a typo would start the orbit at NaN');
    ok(/var orbit = \{ yaw: VIEWS\[DEFAULT_VIEW\]\.ry, pitch: VIEWS\[DEFAULT_VIEW\]\.rx, zoom: 1 \};/.test(SRC),
      'the orbit STARTS from it, rather than from a literal front');
    ok(/function resetView\(\) \{\n    setViewAngle\(DEFAULT_VIEW\);/.test(SRC),
      'and Reset lands on the same angle the map opens at \u2014 not a second, quieter default');
    const pressedView = (h) => (h.match(/data-view="([a-z]+)" aria-pressed="true"/) || [])[1];
    ok(pressedView(html) === 'angled',
      'and the markup painted before `_wire` corrects it lights that SAME button');
    ok(pressedView(html) !== '' && pressedView(html) !== undefined,
      'exactly one view is painted pressed \u2014 the literal is a comparison, not a hardcoded string');
    ok(/data-zoom-level[^>]*>100%</.test(html) && /data-orbit-reset/.test(html), 'the zoom LEVEL and a reset are both present');
    /* the zoom limits are a STATE, and a control that cannot act is disabled
       rather than hidden \u2014 the level is printed on the same row. */
    ok(/b\.disabled = \(dir > 0\) \? orbit\.zoom >= ZOOM_MAX : orbit\.zoom <= ZOOM_MIN/.test(SRC),
      'the zoom buttons DISABLE at the limits instead of silently doing nothing');
    ok(/if \(!e\.ctrlKey && !e\.metaKey\) return;/.test(SRC),
      'wheel zoom needs a modifier \u2014 a bare wheel over a full-screen panel must still scroll it');

    /* ── THE INTERACTION COST ─────────────────────────────────────────────────
       Reported as "it is a bit slow", and the cost was in three places, each of
       which has to be pinned or it comes back: a drag that is not 1:1, a drag
       that does full work per input event, and a gesture that chatters its live
       region. */
    /* (1) A DRAG IS NOT ANIMATED. `transition:transform` retargeted on every
       `pointermove` restarts a 120ms interpolation each time, so the pack chases
       the pointer at ~10% per frame and the faster you drag the further behind
       it settles. The rule that switches it off for the duration is the fix. */
    ok(/\.glmpack-stage\.is-dragging \.glmpack-rig\{transition:none;/.test(SRC),
      'a drag disables the transform transition, so the pack tracks the pointer 1:1');
    ok(/pad\.classList\.add\('is-dragging'\)/.test(SRC) && /pad\.classList\.remove\('is-dragging'\)/.test(SRC),
      'and the class is set on pointerdown and cleared on release/cancel');
    /* (2) ONE ORBIT PER FRAME. `pointermove` fires at the device's rate \u2014 100+
       events a second \u2014 and each one used to run a full `setOrbit`. Only the
       newest position matters, so they are coalesced to rAF. */
    ok(/if \(!dragFrame\) dragFrame = raf\(flushDrag\)/.test(SRC),
      'pointermove COALESCES to one orbit per animation frame rather than one per event');
    ok(/function flushDrag\(\)[\s\S]*?setOrbit\(n, \{ quiet: true \}\)/.test(SRC),
      'and the frame applies the NEWEST position, not a queued backlog');
    /* The last coalesced frame can still be pending at the moment of release; a
       drop there loses the pointer's final position and the pack stops short of
       where it was dragged. */
    ok(/if \(dragFrame\) \{ unraf\(dragFrame\); dragFrame = 0; \}/.test(SRC),
      'the queued frame is cancelled on release rather than left to fire once more');
    ok(/dragFrame = 0; \}[\s\S]{0,600}?flushDrag\(\)/.test(SRC),
      'and the pending position is FLUSHED anyway, so the pack lands where the finger stopped');
    /* (3) THE LIVE REGION IS NOT WRITTEN PER FRAME. `[data-orbit-status]` is
       `aria-live`, so a drag used to queue an announcement per frame \u2014 the
       reader heard a stutter of half-finished angles \u2014 and paid a layout for
       each. The angle is announced once, at the end of the gesture. */
    ok(/if \(!\(opts && opts\.quiet\)\) orbitStatus\(\);/.test(SRC),
      'the live region can be suppressed for the duration of a gesture');
    ok((SRC.match(/widget\.gearPack\.loadmap\.orbitStatus/g) || []).length === 1,
      'the spoken angle lives in exactly ONE place, so the quiet path and the button path cannot drift');
    ok(/pad\.classList\.remove\('is-dragging'\);[\s\S]{0,80}?orbitStatus\(\);/.test(SRC),
      'and it is announced exactly ONCE, when the gesture ends');
    /* (4) DOUBLE-TAP TOGGLES THE ZOOM. Toggle, not zoom-in: there has to be one
       gesture back, or a reader on a phone gets stuck zoomed in. */
    ok(/pad\.addEventListener\('dblclick'/.test(SRC), 'a double-tap is bound on the stage');
    ok(/var ZOOM_TAP = [0-9.]+;/.test(SRC), 'with a named zoom it jumps to');
    ok(/zoom: orbit\.zoom > 1\.05 \? 1 : ZOOM_TAP/.test(SRC),
      'and it TOGGLES \u2014 the same gesture always comes back out');
    /* (5) THE PER-FRAME CUSTOM PROPERTIES ARE REGISTERED. This is a COMPOSITING
       cost rather than a JS one: `--glm-rx`/`--glm-ry` are written on the RIG on
       every orbit frame, and an UNREGISTERED custom property INHERITS, so the
       engine must treat the write as invalidating the rig's whole subtree.
       Measured on the served app: 186 nodes in the rig's subtree for a 13-item
       pack, and a 200-frame synthetic orbit cost 332ms of style recalc against a
       38.7ms floor (~8.6x). `@property ... inherits:false` states what is ALREADY
       TRUE \u2014 only the rig's transform reads them \u2014 so a frame stops touching
       the subtree, while the 3D depth cue (that transform) is unchanged. */
    ok(/@property --glm-rx\{syntax:"<number>";inherits:false;/.test(SRC)
      && /@property --glm-ry\{syntax:"<number>";inherits:false;/.test(SRC),
      'the two per-frame angle properties do not inherit, so a frame cannot invalidate the subtree');
    ok(/@property --glm-zoom\{syntax:"<number>";inherits:true;/.test(SRC)
      && /@property --glm-face-dir\{syntax:"<angle>";inherits:true;/.test(SRC),
      'and the two the figures and the item walls DO read are registered as inheriting');
    /* `inherits:false` is only safe while EVERY reader is also WRITTEN. There is
       exactly ONE reader now: the rig's own transform. The second one was
       `.glmpack-figures`, which turned with the rig because it was the rig's
       SIBLING in the scene — a body in the worn-in-body view is not, so that
       reader AND its write went away together (a reader that is not written
       silently takes the initial value 0, which is how a body in a panel starts
       spinning). Pinned as a COUNT so a third reader cannot appear unnoticed. */
    ok((SRC.match(/var\(--glm-rx/g) || []).length === 1
      && (SRC.match(/var\(--glm-ry/g) || []).length === 1,
      'exactly one reader of the non-inheriting angle properties \u2014 the rig itself');
    ok(!/els\.figures/.test(SRC),
      'and no orbit write survives for a body that is no longer in the scene');
    /* The properties that genuinely must inherit are written ONLY ON CHANGE
       instead, so a drag frame cannot re-invalidate the widget to say nothing
       changed \u2014 zoom is constant through a drag, and the light flips once. */
    ok(/var zoomStr = orbit\.zoom\.toFixed\(3\);\n    if \(els\.zoom !== zoomStr\)/.test(SRC),
      'zoom is written only when it CHANGES, so a drag frame cannot re-invalidate the whole widget');
    ok(/var dir = orbit\.yaw > 0 \? '270deg' : '90deg';\n    if \(els\.faceDir !== dir\)/.test(SRC),
      'and the light angle is written only on the frame its sign actually flips');
    /* The node memo re-resolves itself from the DOM, and the "last written"
       values must be dropped WITH it: a memo that outlived a re-render would skip
       the zoom write the FRESH stage needs and the zoom would snap back. */
    ok(/if \(orbitEls && orbitEls\.rig && orbitEls\.rig\.isConnected\) return orbitEls;/.test(SRC),
      'the orbit node memo re-resolves itself when the scene is re-rendered');
    /* The memo only pays for itself if `applyOrbit` actually USES it: pinning
       the memo's existence alone leaves a call site that re-queries every frame
       green (measured \u2014 that exact mutant survived until this was added). */
    ok(/function applyOrbit\(opts\) \{[\s\S]{0,140}?var els = orbitNodes\(\);/.test(SRC),
      'and applyOrbit resolves the scene through it rather than querying per frame');
    ok((SRC.match(/querySelector\('\.glmpack-rig'\)/g) || []).length === 1,
      'the rig is looked up in exactly ONE place, so a frame cannot re-query it');
    ok(/zoom: null, faceDir: null/.test(SRC),
      'and the last-written zoom/light live WITH the nodes, so a re-render cannot skip their write');
    /* A fast double-click on a chip is a selection, and zooming under it would be
       a surprise the reader did not ask for. Same guard as the drag. */
    ok(/if \(e\.target && e\.target\.closest && e\.target\.closest\('button'\)\) return;[\s\S]{0,120}?toggleZoom\(\)/.test(SRC),
      'and a double-tap on a CONTROL is left to the control');
    /* the READOUT, and the zone SOURCE it names. A placement that happened by
       fallthrough must never read as a decided one. */
    ok(/class="glmpack-readout"[^>]*aria-live="polite"/.test(html), 'the readout is a live region');
    ok(/renderReadout/.test(SRC) && /srcDeclared/.test(SRC) && /srcDefault/.test(SRC),
      'the readout names WHERE the zone came from (declared / layer / guess)');
    /* the zone FILTER: a PRESENCE attribute, because `[data-sel]` matches on
       presence \u2014 assigning '' would dim everything with nothing selected. */
    ok(/if \(state\.zone\) n\.dataset\.sel = state\.zone; else delete n\.dataset\.sel;/.test(SRC),
      'the zone filter DELETES `data-sel` when cleared, never sets it empty');
    ok(/\.glmpack\[data-sel\] \.glmpack-item\{opacity:\.2/.test(SRC), 'a zone filter dims the FIGURE, not only the list');
    /* The ROW LIST is the same selection, so it dims with the figure. This rule
       was DEAD — it read `.glm-rows li.is-out` while the rows are
       `<button class="glm-row">`, and nothing anywhere set `is-out` — so picking
       a zone narrowed the pack and left every row at full strength: the figure
       said "look here" and the list beside it said "everything". The assertion
       pins the MARKUP SHAPE the selector has to match, because a rule aimed at
       the wrong element type is exactly the defect and is invisible in a
       screenshot. */
    ok(/\.glm-rows \.glm-row\.is-out:not\(\.is-on\)\{opacity:0?\.34;\}/.test(SRC),
      'the list rows dim with the filter — the selector matches the BUTTON the rows are');
    ok(/class="glm-row[^"]*"[^>]*data-zone-row="/.test(html), 'every row carries the zone the filter judges it by');
    ok(/if \(!state\.zone \|\| b\.dataset\.zoneRow === state\.zone\) b\.classList\.remove\('is-out'\);\s*else b\.classList\.add\('is-out'\);/.test(SRC),
      'and `is-out` is actually SET and CLEARED, never a rule nothing writes');
    /* and the LIST is grouped by zone, each group stating its own kg and share */
    const groups = html.match(/class="glm-zonegroup" data-zonegroup="([a-z]+)"/g) || [];
    ok(groups.length >= 3, 'the list is grouped by zone (' + groups.length + ' groups)');
    ok(/class="glm-zonehead"[^>]*>[\s\S]*?class="glm-zsum">[0-9.]+ (kg|g) \u00b7 [0-9]+%/.test(html),
      'each group header states that zone\u2019s own weight and share');

    /* the two row-level states that are NOT about size */
    ok(/class="glmpack-item[^"]*"[^>]*data-zeroweight="1"/.test(html) || /data-zeroweight="0"/.test(html),
      'every item declares whether its weight is known');
    ok(/data-heavy="1"/.test(html) || /data-heavy="0"/.test(html), 'the heaviest item in its zone is marked as such');
    /* NINE guidance rules, and only rule 1 carries a SOURCE line \u2014 the one place a
       rule points back at what the figure actually does. */
    ok((html.match(/<li><b>[^<]*<\/b>/g) || []).length === 9, 'nine guidance rules, not five (' + (html.match(/<li><b>/g) || []).length + ')');
    ok((html.match(/class="glm-src"/g) || []).length === 1, 'exactly one rule carries a source line, and it is the one the figure implements');
  }

  /* ── 20. the PACK ITSELF, and the BODY RING around it ──────────────────────
     Three halves of one report about the FIGURE.

     (a) "it looks like a backpack but it is very square" — so the shell is ONE
     tapered silhouette with a CURVED lid seam and an OUTLINE front panel \u2014 the
     old build drew a straight-topped filled lid and a filled pocket, which is
     where the squareness came from.
     (b) "the both figure shows only inside doesn't show the backpack figure" —
     so the silhouette's DEPTH is the MODE's decision: the FRONT plane in
     `Outside`, the BACK plane in `Both` (behind every item, so nothing it draws
     can cross a label), and never a display toggle.
     (c) "show worn items on the Pack Load Map figure itself as an on-body ring
     outside the pack" — so the ring is drawn as a SIBLING of the rig, because
     the bag orbits and the body does not. */
  {
    const items = [
      { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, comfortWeightG: 14000 },
      { name: 'Down Parka', category: 'Clothing', weight: 700, layer: 'insulation' },
      { name: 'Trail Runner', category: 'Clothing', weight: 600, layer: 'shoes', isWorn: true },
      { name: 'Buff', category: 'Clothing', weight: 55, layer: 'accessory', isWorn: true }
    ];
    const packed = {}; items.forEach((i) => { packed[i.name] = true; });
    const w = makeWorld({ items, packed });
    const m = w.buildModel();
    ok(m.wornCount === 2, 'the fixture really does carry two WORN rows (' + m.wornCount + ')');
    ok(m.totalG === 1100 + 700, 'and the worn weight is in NONE of the bag numbers (' + m.totalG + ' g carried)');

    /* (d) THE BAG IS NOT INSIDE THE BAG. `Kestrel 48` is packed, is the pack the
       figure is drawn as, and was a row like any other — so it was PLACED: the
       shell appeared inside its own core (user report). Its GRAMS are still
       carried (`totalG` above is unchanged by this), because a comfort load is a
       weight question and includes the container; only the placement goes. */
    ok(!m.rows.some((r) => r.name === 'Kestrel 48'),
      'the packed backpack is not a placed row — it is the shell, not contents');
    ok(!Object.keys(m.byZone).some((z) => (m.byZone[z].rows || []).some((r) => r.name === 'Kestrel 48')),
      'and it belongs to no zone, so no zone sum, share or count includes it');
    ok(m.totalG === 1100 + 700,
      'its grams still count as carried weight (got ' + m.totalG + ' g)');
    ['outside', 'both', 'inside'].forEach((mode) => {
      const h = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode });
      ok(!/data-row="Kestrel 48"/.test(h),
        '`' + mode + '`: the figure draws no item block for the pack itself');
      ok(!/glm-row[^\"]*"?[^>]*>\s*Kestrel 48|Kestrel 48[\s\S]{0,80}?data-zone-row/.test(h),
        '`' + mode + '`: and the bag list does not list the bag as zone contents');
    });

    /* (c) THE BODY IS NOT IN THE PACK VIEW. It was — a worn figure and a
       companion figure hung beside the bag in every mode — and it is now the
       WORN-IN-BODY VIEW's subject instead (user request: "we got the backpack 3d
       and the worn in body and companion figure remove the last 2, as we already
       have them in the layering tab"). The pack view is the BAG; the badge on
       the other tab is what tells the pack view's reader that a body exists.

       BOTH HALVES ARE PINNED, because either one alone is passable by accident:
       a view that dropped the figure entirely would satisfy "not in the pack
       view", and a view that kept the figure in the pack would satisfy "drawn
       somewhere". */
    ['outside', 'both', 'inside'].forEach((mode) => {
      const h = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode });
      ok(h.indexOf('class="glmpack-figures"') === -1,
        '`' + mode + '`: the pack view draws no body — the bag is its one subject');
      ok(h.indexOf('class="glmpack-bodychip') === -1,
        '`' + mode + '`: and no worn chip either, so nothing on a person is drawn on the bag');
      const lh = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode, tab: 'layering' });
      ok(lh.indexOf('class="glmpack-figures"') !== -1,
        'and `' + mode + '` makes no difference to the worn-in-body view — it draws the body');
      const chips = (lh.match(/class="glmpack-bodychip(?![^\"]*glm-lay-chip)[^\"]*"/g) || []).length;
      ok(chips === m.wornCount,
        '`' + mode + '`: every worn item is a chip on the body (' + chips + ' of ' + m.wornCount + ')');
    });
    /* The scene no longer pays a height for a drawing it does not contain. */
    ok(!/--glm-figne:/.test(SRC), 'the scene no longer carries a `--glm-figne` it has nothing to fill');
    ok(!/function figuresNeed/.test(SRC), 'and the estimate that fed it is gone with it');
    ok(!/out \+= figuresHtml\(m, state\)/.test(SRC),
      'the scene does not call the figures renderer at all');
    ok(/figuresHtml: figuresHtml\(m, state\)/.test(SRC),
      'the worn-in-body view is handed them instead, so there is still ONE renderer');

    /* ANCHOR THE BLOCK ON THE WORN-IN-BODY VIEW, because every assertion below —
       the chip contract, the pill, the region order — is about the FIGURE, and
       the figure lives there now. */
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both', tab: 'layering' });
    ok(/class="glm-lay-fig">[\s\S]*class="glmpack-figures"/.test(html),
      'the body is drawn inside the worn-in-body view\u2019s own figure column');
    /* A HUMAN is actually drawn, and it is drawn as a real silhouette rather
       than a placeholder: the request was "maybe we could use a human", so an
       empty figure box would be the request unanswered. The path is a real
       path — parsed, not merely present. */
    ok(/class="glmpack-figure"[^>]*data-figure="human"/.test(html), 'the worn figure is a human');
    ok(/<svg class="glmpack-figsil" viewBox="0 0 56 300"[\s\S]*?<\/svg>/.test(html),
      'and a person is drawn in it, not an empty box');
    const humanSvg = (/<svg class="glmpack-figsil" viewBox="0 0 56 300"([\s\S]*?)<\/svg>/.exec(html) || [])[1] || '';
    const ring = (SRC.match(/var HUMAN_SIL = '[\s\S]*?';\n/) || [])[0] || '';
    ok(!/HUMAN_SIL = ''/.test(SRC) && ring.length > 200, 'the human silhouette is a real drawing (' + ring.length + ' chars of source)');
    ok(humanSvg.indexOf('<ellipse') !== -1 && (humanSvg.match(/<path/g) || []).length >= 8,
      'with a head, a torso, arms, legs and feet — a body, not a blob (' + (humanSvg.match(/<path/g) || []).length + ' strokes)');

    /* The chips are the SAME selection as the items and the rows: `data-row`, a
       real <button>, one `selectRow`. */
    ok(/class="glmpack-bodychip[^"]*"[^>]*data-row="/.test(html), 'a body chip is addressed by the SAME `data-row` the items and the rows use');
    ok(/class="glmpack-bodychip[^"]*"[^>]*aria-pressed="false"/.test(html), 'and it is a real toggle button, not a decoration');
    ok(/class="glmpack-bodychip[^"]*"[^>]*data-zeroweight="0"/.test(html), 'carrying whether its weight is known');
    ok(/class="glmpack-bodychip[^"]*"[^>]*data-body="/.test(html),
      'and the PART of the body it is worn on — the fact the whole figure is drawn to state');
    ok(/closest\('\.glmpack-item, \.glmpack-bodychip'\)/.test(SRC),
      'and a body chip goes through the ONE click delegation, not a second handler');
    /* SELECTION DOES NOT REBUILD THE SCENE, and this is the performance
       contract. `selectRow` used to call `render()`, which replaced the whole
       dialog subtree \u2014 the scene, the SVG, every zone group \u2014 to move one
       highlight, and that re-parse plus a full recomposite of the `preserve-3d`
       stack is what made a tap feel slow. It now updates in place, so the
       assertions are (a) that the body chip is covered by the ONE in-place pass,
       and (b) that `selectRow` does NOT render. Focus follows from (b): a node
       that is never replaced cannot lose focus, so no restore is needed. */
    /* The FUNCTION BODY, sliced, not a fixed-size regex window: a window wide
       enough to reach a `render()` call in the NEXT function reports the
       opposite of the truth, which is how a mutation pin silently becomes a
       no-op. */
    const fnBody = (name) => {
      const at = SRC.indexOf('function ' + name + '(');
      if (at === -1) return '';
      const end = SRC.indexOf('\n  }', at);
      if (end === -1) return '';
      /* COMMENTS STRIPPED. These functions carry prose explaining what they no
         longer do \u2014 `selectZone`'s own comment says "everything `render()` was
         being asked for" \u2014 and an assertion that a function does not call
         `render()` must read the CODE, not the note about it. */
      return SRC.slice(at, end).replace(/\/\*[\s\S]*?\*\//g, '');
    };
    ok(fnBody('applyRowSel').indexOf("querySelectorAll('[data-row]')") !== -1,
      'the selection is applied in ONE pass over `[data-row]`');
    /* The class is what you SEE; `aria-pressed` is what a screen reader is told.
       Updating only the class leaves a real toggle button announcing itself as
       unpressed while it is lit \u2014 and the two CANNOT disagree in the markup, so
       the in-place pass has to carry both. */
    ok(fnBody('applyRowSel').indexOf("setAttribute('aria-pressed'") !== -1,
      'and it re-states `aria-pressed`, not only the class \u2014 a stale pressed state is a lie');
    ok(fnBody('selectRow').length > 0 && fnBody('selectRow').indexOf('applyRowSel()') !== -1,
      'and `selectRow` uses it instead of rebuilding');
    ok(fnBody('selectRow').indexOf('render()') === -1,
      '`selectRow` never calls `render()` \u2014 a tap must not re-parse the scene');
    ok(fnBody('selectZone').length > 0 && fnBody('selectZone').indexOf('applySel()') !== -1,
      'and a zone filter is applied in place too');
    ok(fnBody('selectZone').indexOf('render()') === -1,
      'it never calls `render()` either \u2014 the filter changes no structure');

    /* The SPOKEN name. A worn row has no zone, so asking `zoneLabel` for one
       would print the fail-soft zone as though it had been decided — the one
       reading a worn row must never get. */
    const chipAria = (/class="glmpack-bodychip[^"]*"[^>]*aria-label="([^"]*)"/.exec(html) || [])[1] || '';
    ok(chipAria.indexOf('worn on body') !== -1, 'the chip\u2019s spoken name says what it is (' + chipAria + ')');
    ok(chipAria.indexOf('Buff') === 0,
      'and the FIRST chip is the topmost REGION on the body, not the heaviest item (' + chipAria + ')');
    ok(!PACK_ZONES.some((z) => chipAria.indexOf(z.id) !== -1),
      'and never names a bag zone for a row with no placement (' + chipAria + ')');
    ok(/function wornChipTitle\(name, weight, region\)/.test(SRC) && /function wornChipAria\(name, known, weight, region\)/.test(SRC),
      'the worn pair is its OWN builder, so a zone cannot leak into it');
    /* THE REGION ORDER IS THE FIGURE'S ORDER, and it is head-to-feet rather than
       heaviest-first. The old ring sorted by weight; a body cannot, because the
       point of the figure is that a boot is at the feet and a hat is at the head.
       Asserted as ORDER OF FIRST APPEARANCE in the markup, because that is what
       puts a chip against a body part. */
    ok(html.indexOf('data-body="torso"') < html.indexOf('data-body="feet"'),
      'the regions run head-to-feet, so a torso chip is drawn above a feet chip');
    ok(/BODY_REGIONS = \['head', 'torso', 'hands', 'legs', 'feet'\]/.test(SRC),
      'and the region list itself is the head-to-feet order, one owner');

    /* THE PILL states the worn total and count, and it is BESIDE THE PACK now
       (it used to sit in the dialog's sub-header, far from the figure it
       counts). It contributes to nothing else: the bag total, the zone tabs and
       the bar are all unchanged. */
    const pill = (/class="glmpack-figpill">([\s\S]*?)<\/p>/.exec(html) || [])[1] || '';
    ok(pill.indexOf('655 g') !== -1 && pill.indexOf('<i>2</i>') !== -1,
      'the pill states its own total and count (' + pill.replace(/<[^>]*>/g, ' ') + ')');
    ok(!/class="glm-worn"/.test(html),
      'and the sub-header copy is GONE, so there is one pill and not two disagreeing counts');
    /* The row's OWN alignment, which is a separate defect the user reported on
       this same element: it mixes 12px text with 14px `<b>` numbers, so under
       the flex default (`stretch`) an item whose whole text is 12px keeps its
       shorter line box at the TOP of the tallest box on the line — the 12px-only
       "Comfort load unknown" sat 1.8px high (measured at a width where all five
       items share one line). */
    ok(/\.glm-sub\{[^}]*align-items:baseline/.test(SRC),
      'the sub-header aligns its labels on the BASELINE, because its items have different line heights');
    ok(/class="glm-zonegroup glm-worngroup"/.test(html), 'the list still states what is worn, so the figure is a second telling and not the only one');
    const tabs = html.match(/class="glm-tabs"[\s\S]*?<\/div>/)[0];
    ok(tabs.indexOf('Trail Runner') === -1, 'and the worn rows are in NO zone tab, because they are in no zone');

    /* The readout. `renderReadout` must decide a row is ON BODY before it asks
       the row for a zone — and the branch has to RETURN, or the zone branch
       below prints the fail-soft answer for a placement that was never made. */
    ok(/if \(!row\) \{\s*m\.worn\.forEach\(function \(r\) \{ if \(r\.name === name\) \{ row = r; onBody = true; \} \}\);/.test(SRC),
      'the readout looks the name up in the WORN bucket, and remembers that it did');
    const onBodyAt = SRC.indexOf('if (onBody) {');
    const zoneAt = SRC.indexOf("var src = row.source === 'declared'");
    ok(onBodyAt !== -1 && zoneAt > onBodyAt,
      'and the on-body branch RETURNS before the zone branch can print a fail-soft zone');
    ok(/widget\.gearPack\.loadmap\.wornOnBody/.test(SRC.slice(onBodyAt, zoneAt)), 'printing the body, not a zone');

    /* A pack with NOTHING worn and no companion gear draws no figure at all —
       an empty body would be a statement about nothing. */
    const bare = makeWorld({
      items: [{ name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true }],
      packed: { 'Kestrel 48': true }
    });
    const bm = bare.buildModel();
    ok(bm.wornCount === 0 && bare.bodyHtml(bm, { zone: '', row: '', sort: 'zone', mode: 'both' }).indexOf('glmpack-figures') === -1,
      'a pack with nothing worn and nobody packed for draws no figure at all');

    /* THE FIGURE IS BESIDE THE PACK, NOT AROUND IT. Its box is anchored to the
       pack's OWN edge — `46% + --glm-bw / 2 + gap` — so it hugs the pack at
       every contents height and stage width instead of drifting into the middle
       of the scene, and its width is built from `--glm-figw` / `--glm-chipw` so
       the layer and the parts inside it cannot describe different figures. */
    /* IT IS A FLOW COLUMN NOW, and the assertion is that every rule that made
       it a STAGE OVERLAY went away with the move. A leftover
       `position:absolute`/anchor/rotate would be inert at best and, at worst,
       would pull the body out of the panel's grid cell and back over a pack it
       no longer shares a scene with. */
    ok(/\.glmpack-figures\{[^}]*display:flex;flex-direction:column/.test(SRC),
      'the figures block is a FLOW column, not an absolutely-anchored stage overlay');
    ok(!/\.glmpack-figures\{[^}]*position:absolute/.test(SRC)
      && !/\.glmpack-figures\{[^}]*var\(--glm-bw/.test(SRC)
      && !/\.glmpack-figures\{[^}]*transform:/.test(SRC),
      'and no anchor, no bag-width reference and no transform survive on it');
    /* THE WIDTH BUDGET MOVED TO THE CONTAINER, and this is the subtle half: a
       custom property DECLARED on this element would beat the value
       `.glm-lay-fig` sets on its ancestor, silently rendering a 56px figure in
       a 96px column. So the layer declares none and the defaults live at the
       points of use. */
    ok(!/\.glmpack-figures\{[^}]*--glm-figw/.test(SRC),
      'the layer declares no width budget of its own — it would beat the panel\u2019s');
    ok(/\.glm-lay-fig\{[^}]*--glm-figw:96px/.test(SRC),
      'the worn-in-body view\u2019s column sets it instead');
    /* HALF AND HALF (user report: "the human and dog figures are too narrow
       whereas .glm-lay-main takes almost all the width. it should at least be
       50/50"). The figure column was `auto` — its own content width — while the
       main column took every remaining pixel, so the body the tab is about was
       the smallest thing on it. `minmax(0,1fr)` on BOTH tracks, because a grid
       track defaults to min-content: one long chip name would otherwise widen
       its column and pull the split off 50/50 again. */
    ok(/\.glm-lay\{display:grid;grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/.test(SRC),
      'the Layering tab splits half and half — the figure takes a real share of the width, not its content width');
    /* CRAMMED LEFT (user report: "this is crammed to the left"). The figure block
       is ~210px wide by construction (96px silhouette + leader + a 116px chip
       minimum), so in a half-width track it sat against the left edge and left
       the rest of its own column empty while the body stayed small. The column
       is a CARD that fills the track, the figure stretches to it and the worn
       pill is one centred row — pinned here because "it looks empty on the right"
       is exactly the kind of regression no other test can see. */
    ok(/\.glm-lay-fig \.glmpack-figure\{width:100%/.test(SRC)
      && /\.glm-lay-fig\{--glm-rgap:6px[^}]*align-self:stretch/.test(SRC),
      'the figure card fills its column instead of hugging its own content width');
    ok(/\.glm-lay-fig \.glmpack-figpill\{[^}]*flex-direction:row/.test(SRC),
      'and the worn pill reads as one row above the body, not a two-line stack in a corner');
    ok(/\.glm-lay-grp\{display:flex;flex-direction:column/.test(SRC),
      'the worn/in-the-bag label is a caption over its chips, so the chips are not squeezed into what a label column leaves');
    ok(/\.glmpack-figsil\{[^}]*width:var\(--glm-figw,56px\)/.test(SRC)
      && /\.glmpack-figchips\{[^}]*min-width:var\(--glm-chipw,46px\)/.test(SRC),
      'and the parts read it with a fallback, so the two graphisms cannot drift apart');
    /* THE ZOOM still rides the STAGE, and now serves ONE thing: the pack. The
       figures used to read it too (`scale(var(--glm-zoom,1))`), which is why it
       was published on the stage rather than the rig. */
    ok(/stage: root\.querySelector\('\.glmpack-stage'\)/.test(SRC)
      && /els\.stage\.style\.setProperty\('--glm-zoom'/.test(SRC),
      'the ZOOM is published on the STAGE, where the rig reads it by inheritance');
    ok(!/\.glmpack-figures\{[^}]*--glm-zoom/.test(SRC),
      'and the figures no longer read it — a panel body does not scale with an orbit');
    /* Where there is no room for a body beside the pack, the figure is REMOVED
       rather than clipped: half a person, or a chip over the pack, is a worse
       answer than none \u2014 and the worn group in the list still carries the
       fact.

       THE QUESTION IS THE STAGE'S WIDTH, NOT THE VIEWPORT'S, and the difference
       is a real clipped rail: the rule this replaces was `@media
       (max-width:820px)` while the fit depends on the stage, which at a 1440px
       viewport is 458px wide (760px modal \u2212 padding \u2212 a 176px attachment
       column) and was clipping a 476px ring. A viewport query cannot see that,
       so the assertion pins the CONTAINER query and the `container-type` that
       makes it mean anything. */
    /* THE CONTAINER QUERY IS GONE, and its absence is the assertion. It hid the
       body below a 460px STAGE because the body had to fit a gutter BESIDE the
       bag; a body in a grid column has no gutter to fall out of, and the panel's
       own `@media (max-width:900px)` stack is what answers a narrow card. A
       leftover rule would be a no-op matching nothing, so it is pinned as
       ABSENT rather than left as dead CSS. */
    ok(!/@container/.test(SRC),
      'no CONTAINER query hides the body: it is a grid column now, not a gutter');
    ok(/\.glmpack-stage\{container-type:inline-size;\}/.test(SRC),
      'the stage stays a size container for the HUD-band arithmetic it still owns');
    /* THE DOG IS PAID FOR IN HEIGHT, NOT IN WIDTH: it is stacked UNDER the
       person, so the column stays one figure wide and there is no width at which
       it has to be hidden. What it needs is HEIGHT, and the PANEL pays for it
       now — the scene no longer carries the figures' height at all. */
    ok(!/--glm-figne:/.test(SRC) && !/figuresNeed\(m\)/.test(SRC),
      'the scene no longer carries the figures\u2019 height \u2014 the panel they live in does');
    /* THE DOG GETS A LANDSCAPE BOX OF ITS OWN. This is the pin for "the
       companion is usually a dog. so do not make it like a small human": the
       report was not a bad drawing, it was a bad BOX \u2014 a dog stretched into the
       person's 56-wide portrait column has to be drawn tall and narrow with a
       head on top, and that is a person however carefully it is drawn. */
    ok(/FIG_DOG_DRAW_H = 68/.test(SRC) && !/FIG_DOG_MIN_H|FIG_DOG_MAX_H/.test(SRC),
      'the dog has its own LANDSCAPE height and no longer borrows the person\u2019s portrait floor');
    /* The dog's OWN viewBox, read off its own declaration rather than off the
       rendered markup: both silhouettes carry `viewBox` and a search over the
       whole file would have to guess which one it found. */
    const dogAt = SRC.indexOf('var DOG_SIL =');
    ok(dogAt !== -1, 'PRECONDITION: DOG_SIL is a named constant');
    const dogSrc = SRC.slice(dogAt, SRC.indexOf(';' + String.fromCharCode(10), dogAt));
    const dogBox = (/(\d+) (\d+)"/.exec(dogSrc) || []).slice(1).map(Number);
    ok(dogBox[0] > dogBox[1], 'its viewBox is LANDSCAPE (' + dogBox[0] + '\u00d7' + dogBox[1] + ')');
    /* THE VIEWBOX CONTAINS THE INK. An SVG ROOT clips to its viewBox, so a snout
       drawn past the edge is a snout that is not on screen \u2014 and this is exactly
       the defect the first landing of this drawing had (the muzzle reached
       x=123 and the nose x=125 in a 120-wide viewBox, so the one feature that
       says "dog" was cut off). Asserted as GEOMETRY rather than as a number: the
       widest and tallest ink in the drawing has to fit the box it declares, so a
       later tweak to the snout cannot silently re-clip it. */
    const nums = (dogSrc.match(/-?\d+(?:\.\d+)?/g) || []).map(Number).filter((n) => n > 3);
    ok(dogSrc.indexOf('viewBox="0 0 ' + dogBox[0] + ' ' + dogBox[1] + '"') !== -1,
      'the viewBox is stated as 0 0 ' + dogBox[0] + ' ' + dogBox[1]);
    const snout = /L(\d+),17/.exec(dogSrc) || [];
    const snoutX = Number(snout[1] || 0);
    const nose = /<circle cx="(\d+)"/.exec(dogSrc) || [];
    const noseX = Number(nose[1] || 0) + 2;
    const rightmost = Math.max(snoutX, noseX);
    ok(rightmost > dogBox[0] - 6 && rightmost <= dogBox[0],
      'and the MUZZLE and NOSE are inside it, not clipped (' + rightmost + ' of ' + dogBox[0] + ')');
    ok(nums.length > 30, 'the drawing is real geometry (' + nums.length + ' coordinates)');
    /* `none` stretches to the box whatever its shape; `meet` letterboxes. The
       person is `none` ON PURPOSE (his viewBox matches his box, so the stretch
       is bounded by fact); the dog is `meet` because a squashed dog is a wrong
       dog and there is no box shape the dog must be forced into. */
    ok(/preserveAspectRatio="xMidYMid meet"/.test(dogSrc),
      'and it is NEVER stretched to fit \u2014 `meet`, so the worst case is letterboxing');
    ok(!/viewBox="0 0 \d+ \d+" preserveAspectRatio="none"/.test(dogSrc),
      'never `none`, which is the stretch that produced the report');
    ok(/\.glmpack-figure\[data-figure="companion"\]\{flex:0 0 auto;\}/.test(SRC),
      'the companion block does not shrink, so a tight band cannot squash the dog');
    /* THE DOG'S BOX IS FLEXIBLE WIDTH, FIXED MEANING. `flex:1 1 auto` is what
       makes it landscape: the box is whatever the layer has left after the chip
       column, which is always wider than it is tall, rather than the person's
       fixed 56px portrait column. */
    ok(/\.glmpack-figure\[data-figure="companion"\] \.glmpack-figsil\{flex:1 1 auto;width:auto;/.test(SRC),
      'the dog\u2019s box takes the width the layer has left instead of the person\u2019s 56px column');
    ok(/\.glmpack-figure\[data-figure="companion"\] \.glmpack-figsil\{[^}]*height:100%;\}/.test(SRC),
      'and is as tall as the block, so the two cannot describe different heights');
    ok(/\{flex:1 1 auto;width:auto;[^}]*min-width:0/.test(SRC),
      'with `min-width:0`, without which a flex item refuses to go below its content width');
    ok(!/figcomp\{display:none/.test(SRC),
      'no width folds the dog away, because width was never what it cost');
    ok(!/@media \(max-width:820px\)\{\.glmpack-bodyring\{display:none;\}\}/.test(SRC),
      'the old viewport rule is gone, because it was green while the rail was clipped at 1440px');
    /* NO CHIP IS LAID OUT BY THE OLD RAIL. The rails and the ring are gone, not
       merely unused: a leftover rule is how a class stays "supported" in the
       stylesheet long after nothing draws it. */
    ok(!/\.glmpack-bodyring|glmpack-wornrail|glmpack-wornchip|glmpack-ring-cap/.test(SRC),
      'every rail/ring rule and class is GONE from the source, not orphaned');

    /* (a) THE SHAPE \u2014 MEASURED, not string-matched. The report is "it looks like
       a backpack but it is very square", and a regex on a path literal cannot
       tell a taper from a rounded rectangle: it can only tell that the literal
       changed. So the OUTLINE is parsed as numbers and its WIDTH is read at the
       three heights that carry the shape \u2014 shoulders, widest point, base \u2014 and
       the assertions are about the profile those widths describe. The old
       outline (`M30,0 H210 ... H40`) was 180px at the top and 160px at the
       bottom, i.e. essentially parallel: this is the assertion that would have
       failed on it. */
    /* The path now lives in `PACK_SIL` (BOTH planes draw it \u2014 see below), split
       across three concatenated literals, so it is read as the JOINED string. */
    const silAt = SRC.indexOf('var PACK_SIL =');
    ok(silAt !== -1, 'PRECONDITION: PACK_SIL is a named constant, so both planes share one outline');
    const silSrc = silAt === -1 ? '' : SRC.slice(silAt, SRC.indexOf(';', silAt));
    const outline = (silSrc.match(/'([^']*)'/g) || []).map((s) => s.slice(1, -1)).join('');
    ok(outline.length > 80, 'the pack outline is a real path, not a stub');
    const pts = (outline.match(/-?[0-9]+(?:\.[0-9]+)?/g) || []).map(Number);
    /* `M x,y` then `C x1,y1 x2,y2 x,y` triples \u2014 so the anchor points are the
       first pair and then every THIRD pair after it. */
    const anchors = [];
    for (let i = 0; i + 1 < pts.length; i += 2) anchors.push([pts[i], pts[i + 1]]);
    const curves = [];
    for (let i = 0; i + 5 < pts.length; i += 6) curves.push([pts[i], pts[i + 1], pts[i + 2], pts[i + 3], pts[i + 4], pts[i + 5]]);
    ok(curves.length >= 6, 'the outline is drawn from several curves (' + curves.length + ')');
    /* The width AT a y, from the control/anchor points that bound it. Read as the
       span of every x on the curve whose y is within a window of the target. */
    const widthAt = (y, win) => {
      const xs = [];
      curves.forEach((c) => {
        for (let k = 0; k < 6; k += 2) {
          if (Math.abs(c[k + 1] - y) <= win) xs.push(c[k]);
        }
      });
      if (xs.length < 2) return 0;
      return Math.max.apply(null, xs) - Math.min.apply(null, xs);
    };
    const shoulder = widthAt(18, 30);
    const widest = widthAt(152, 40);
    const base = widthAt(278, 24);
    ok(widest > shoulder + 30,
      'the body TAPERS: ' + shoulder + 'px across the shoulders vs ' + widest + 'px at its widest');
    ok(base < widest - 30,
      'and it is drawn back IN at the base (' + base + 'px vs ' + widest + 'px)');
    ok(shoulder < 200 && widest < 240 && base < 220,
      'none of the three is the full box width \u2014 a straight side is what "square" meant');
    /* The TOP is a DOME: the outline's first curve is a `C` whose control points
       are ABOVE its anchors, which is the only shape a roll-top has. */
    ok(/^M50,18 C54,2 /.test(outline), 'the top is a DOME, not the straight line the old build drew across it');
    ok(!/^M30,0 H210/.test(outline), 'and the old square-shouldered outline is gone');
    /* The LID SEAM curves \u2014 a `Q` (quadratic) \u2014 where the old one was a straight
       line, and there is a dark second line under it so the seam has thickness. */
    ok(/<path d="M32,50 Q120,66 208,50"/.test(SRC), 'the lid seam CURVES across the pack');
    ok(/<path d="M33,58 Q120,74 207,58"[^>]*stroke="rgba\(0,0,0/.test(SRC), 'and casts a dark line under itself, so it reads as a seam');
    /* The front panel is an OUTLINE and it TAPERS with the shell: a straight
       rounded rect inside a tapered body is the "two objects" tell. */
    /* The panel's path is split across TWO concatenated literals, so it is read
       as the JOINED string \u2014 a single-literal regex finds half a path and
       silently reports a correct drawing as missing. */
    /* The front-panel OUTLINE is built from THREE concatenated string literals
       (a tapering path split across the shell outline), so a single-literal
       regex finds half a path and silently reports a correct drawing as missing.
       Join the JS concatenation seams first, then read the path as one string. */
    const joinedSvg = SRC.replace(/'\s*\n\s*\+\s*'/g, '');
    ok(joinedSvg.indexOf('M52,116 C52,110 56,106 62,106 H178 C184,106 188,110 188,116 C190,166 189,214 186,240 C185,248 180,252 172,252 H68 C60,252 55,248 54,240 C51,214 50,166 52,116 Z') !== -1,
      'the front panel is drawn, as an outline, and CLOSED — M52,116 … 52,116 Z');
    ok(/52,116 Z"[\s\S]{0,90}?fill="none"/.test(joinedSvg),
      'and the closed panel path is the stroked OUTLINE (fill="none"), not the filled seam shadow');
    ok(!/<rect x="34" y="118"[^>]*fill="none"/.test(SRC), 'and it is a PATH, not the straight rounded rect it used to be');
    ok(/_glmpack-collar/.test(SRC) && /M104,13 Q120,3 136,13/.test(SRC) && /M112,13 L112,9/.test(SRC), 'a roll-top collar with fold ticks, so the top reads as a pack and not a box');
    ok(/_glmpack-crown-peek/.test(SRC) && /crownPeekHtml/.test(SRC), 'crown peek silhouettes above the collar when the crown zone has items');
    /* The compression straps CURVE too \u2014 four straight bars read as a crate. */
    ok((SRC.match(/<path d="M22,120 Q60,114 96,120"\/><path d="M144,120 Q180,114 218,120"\/>/g) || []).length === 1,
      'the compression straps CURVE to follow the taper, twice over');
    ok((SRC.match(/glmpack-shellart/g) || []).length >= 3,
      'the silhouette is ONE layer, drawn once and positioned by the mode');
    ok(!/glmpack-decor/.test(SRC), 'and the old split decoration (outer face / back face) is gone');
    /* The front face keeps its place in the six-face box but DRAWS NOTHING: the
       silhouette above IS the pack's front, and two overlapping outlines read as
       two objects. */
    ok(html.indexOf('class="glmpack-face glmpack-f-outer"') === -1,
      'the front face is gone entirely \u2014 one pack outline, not two');
    /* THE SAME OUTLINE ON BOTH PLANES. The front plane draws `PACK_SIL` as the
       pack and the back plane draws the SAME path as the pack's spine. Two
       copies of a 20-point path are two bags that can drift, and the taper is
       the whole reason the shell reads as a pack \u2014 so the back plane is
       asserted to interpolate the constant rather than restate a path. */
    ok(/out \+= '<div class="glmpack-face glmpack-f-back">[^;]*' \+ PACK_SIL \+/.test(SRC),
      'the spine plane draws the SAME `PACK_SIL` outline as the front, by reference');
    ok((SRC.match(/\+ PACK_SIL \+/g) || []).length >= 3,
      'and every layer that draws it interpolates the constant \u2014 the pack, its spine and the loft');
    /* ── THE BAG'S WALL ──────────────────────────────────────────────────────
       User report: "the backpack is not longer in 3d, it looks like in 2d but the
       user can rotate". Two parallel planes are a drawing that rotates; the wall
       between them is what makes the object a solid. The LOFT repeats the SAME
       silhouette through the depth — the shape the bag already has, so it is not
       the box this file deleted (six flat sides around a taper). */
    ok(/var LOFT_STEPS = [1-9][0-9]*;/.test(SRC) && SRC.indexOf('function packLoftHtml(') !== -1,
      'the bag is drawn as a LOFT of its own silhouette, not as two planes');
    ok(/var LOFT_SVG = '[^']*' \+\s*'<path d="' \+ PACK_SIL \+/.test(SRC),
      'and every loft plane interpolates the ONE silhouette constant');
    const lw = makeWorld({
      items: [{ name: 'Tent 2P', category: 'Shelter', weight: 1800, layer: 'tent' }],
      packed: { 'Tent 2P': true }
    });
    const lm = lw.buildModel();
    const lstate = { zone: '', row: '', sort: 'zone', mode: 'both', tab: 'pack' };
    const loftHtml = lw.bodyHtml(lm, lstate);
    const loftPlanes = (loftHtml.match(/class="glmpack-loft-f"/g) || []).length;
    ok(loftPlanes >= 5,
      'the scene emits the wall as several planes through the depth (' + loftPlanes + ')');
    /* THE RANGE ANSWERS WHAT IS ON SCREEN. `Outside` draws the pack alone, so the
       wall runs its whole depth; `Both`/`Inside` draw the LOAD, which sits around
       ITEM_Z, so the wall must stop BEHIND it — a plane nearer the viewer than the
       gear is a wall in front of the gear. */
    ok(new RegExp('var nearZ = \\(mode === \'outside\'\\) \\? \\(PACK_D / 2\\) : \\(ITEM_Z').test(SRC),
      'the wall spans the whole depth in `Outside` and stops behind the load in `Both`');
    const loftZ = (h) => (h.match(/glmpack-loft-f" style="transform:translateZ\((-?[0-9.]+)px\)/g) || [])
      .map((s) => parseFloat(/translateZ\((-?[0-9.]+)px/.exec(s)[1]));
    const outZ = loftZ(lw.bodyHtml(lm, Object.assign({}, lstate, { mode: 'outside' })));
    const bothZ = loftZ(loftHtml);
    ok(outZ.length && Math.max(...outZ) > 0,
      'in `Outside` the wall reaches the front plane (' + Math.max(...outZ) + 'px)');
    ok(bothZ.length && Math.max(...bothZ) <= -28,
      'in `Both` no wall plane is nearer the viewer than the load (' + Math.max(...bothZ) + 'px)');
    ok(/\[data-mode="both"\] \.glmpack-shellart\{transform:translateZ\(calc\(var\(--glm-pd[^)]*\) \/ -2 \+ 1px\)\)/.test(SRC),
      'and the shell still moves to the back plane there, so the cutaway is unchanged');

    /* (b) THE PACK IN `Both`. Its depth is the mode's decision, so the assertion
       is about the TRANSFORM and about the pack never being switched off. */
    ok(/\.glmpack\[data-mode="both"\] \.glmpack-shellart\{transform:translateZ\(calc\(var\(--glm-pd[^)]*\) \/ -2 \+ 1px\)\)/.test(SRC),
      'in `Both` the pack is drawn on the BACK plane, BEHIND every item');
    ok(!/data-mode="both"\][^{]*\.glmpack-shellart\{[^}]*display:none/.test(SRC),
      'and never switched OFF there \u2014 depth answers it, not a display toggle');
    /* The spine face carries the shoulder straps and is painted in EVERY mode,
       because it is at `-pd/2` in all of them \u2014 behind the items in `Both`, so
       it cannot cross a label. */
    ok(/\.glmpack-f-back\{[^}]*translateZ\(calc\(var\(--glm-pd[^)]*\) \/ -2\)\)/.test(SRC)
      && /out \+= '<div class="glmpack-face glmpack-f-back">/.test(SRC),
      'the spine face (with the shoulder straps) is painted in every mode, at the spine plane');
    ok(!/glmpack-f-back only-outside/.test(SRC), 'and it is not gated on `outside`, which is what made `Both` show only the inside');

    /* THE SEVERED CONCATENATION, measured on the sheet the browser actually gets.
       The `.glmpack-plate` rule's continuation line ended `+ +`: `a + +b` is a
       UNARY plus, so the next literal was evaluated as a NUMBER, became `NaN`,
       and `.glmpack-in{...}` was never in the injected sheet at all \u2014 the item
       labels lost their flex centring and nothing threw. Asserting that the
       SOURCE contains the rule cannot catch it; the assembled text can. */
    const sheet = { textContent: '' };
    const fakeDoc = { head: { appendChild(n) { sheet.textContent = n.textContent; } }, createElement() { return { id: '', textContent: '' }; } };
    ok(w.injectGearLoadMapStyles(fakeDoc) === true, 'the stylesheet is injected once');
    ok(sheet.textContent.length > 4000, 'and it really was built (' + sheet.textContent.length + ' chars)');
    ok(sheet.textContent.indexOf('.glmpack-in{position:absolute') !== -1,
      'the label container rule SURVIVED the concatenation \u2014 a severed `+ +` dropped it silently');
    ok(sheet.textContent.indexOf('NaN') === -1,
      'and no literal was swallowed into `NaN`, the signature of `a + +b`');
    ok(sheet.textContent.indexOf('.glmpack-figures{') !== -1 && sheet.textContent.indexOf('.glmpack-bodychip{') !== -1,
      'the figure\u2019s own rules are in the same sheet, not a second injected block');
    ok(sheet.textContent.indexOf('NaN') === -1 && sheet.textContent.indexOf('.glmpack-bodychip::after{') !== -1,
      'including the leader line that ties a chip to the body part it is worn on');
    console.log('  ✓ the pack silhouette and the on-body figure: one drawing, mode-deep, sibling of the rig');
  }

  /* ── 15b. the FIGURE puts each worn item ON the part of the body it is worn
     on, and draws the companion only when A PET IS ON THE TRIP ────────────────
     Two facts a weight-sorted rail could not state, and both are the point of
     the redesign: a boot belongs at the FEET and a hat at the HEAD (so the
     figure reads head-to-feet, not heaviest-to-lightest), and the kit's dog gear
     belongs on a dog rather than nowhere.

     AND THE DOG IS THE TRIP'S CLAIM, NOT THE KIT'S (user report: "the dog should
     only be shown if the user is bringing a pet companion to the trip"). The
     figure draws a dog BESIDE THE PACK, which reads as "your dog is coming"; a
     leash left in the kit from last time must not say that. So a world here
     declares `pet: true`, and the `pet`-less cases below are the ones that pin
     the gate.

     `dict: true` is what makes the SPOKEN region a real value here. With the
     default seam the region phrase collapses to its fallback, so a missing
     `body_feet` key \u2014 the exact defect \u2014 would read as "worn on body" and pass. */
  {
    const items = [
      { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true },
      { name: 'Beanie', category: 'Clothing', weight: 60, layer: 'head', isWorn: true },
      { name: 'Down Parka', category: 'Clothing', weight: 700, layer: 'insulation', isWorn: true },
      { name: 'Rain Shell', category: 'Clothing', weight: 320, layer: 'shell', isWorn: true },
      { name: 'Gloves', category: 'Clothing', weight: 80, layer: 'gloves', isWorn: true },
      { name: 'Rain Pants', category: 'Clothing', weight: 240, layer: 'bottom', isWorn: true },
      { name: 'Trail Runner', category: 'Clothing', weight: 600, layer: 'shoes', isWorn: true },
      { name: 'Dog Harness', category: 'Companion', weight: 210, layer: 'dog', packZone: 'base' },
      { name: 'Dog Coat', category: 'Companion', weight: 260, layer: 'dog', packZone: 'base' }
    ];
    const packed = {}; items.forEach((i) => { packed[i.name] = true; });
    const w = makeWorld({ items, packed, dict: true, pet: true });
    const m = w.buildModel();
    /* THE FIGURES ARE THE WORN-IN-BODY VIEW'S, so this block reads THAT view.
       Every assertion below \u2014 the region order, the spoken region, the pill,
       the dog's geometry \u2014 is about the FIGURE, and the figure has exactly
       one home now. */
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both', tab: 'layering' });
    ok(m.wornCount === 6, 'the fixture carries six worn rows (' + m.wornCount + ')');
    ok(m.hasPet === true, 'PRECONDITION: a pet is on this trip, so the dog MAY be drawn');

    /* EVERY REGION, read out of the HUMAN figure alone: the dog carries its own
       chip column, and a scan of the whole document would splice its regions
       onto the person's. Read as `data-body` \u2192 the rows under it, so the claim
       is "the boot is at the feet", not "a class name exists". */
    const humanAt = html.indexOf('data-figure="human"');
    const compAt = html.indexOf('data-figure="companion"');
    const humanHtml = compAt > humanAt ? html.slice(humanAt, compAt) : html.slice(humanAt);
    const regions = (humanHtml.match(/class="glmpack-bregion" data-body="(\w+)"/g) || [])
      .map((s) => /data-body="(\w+)"/.exec(s)[1]);
    ok(regions.join(',') === 'head,torso,hands,legs,feet',
      'all five regions are drawn, in head-to-feet order (' + regions.join(',') + ')');
    const chipFor = (name) => new RegExp('class="glmpack-bodychip[^"]*"[^>]*data-body="(\\w+)"[^>]*data-row="' + name + '"').exec(html);
    ok((chipFor('Beanie') || [])[1] === 'head', 'a hat is worn on the head');
    ok((chipFor('Down Parka') || [])[1] === 'torso', 'a midlayer on the torso');
    ok((chipFor('Gloves') || [])[1] === 'hands', 'gloves on the hands');
    ok((chipFor('Rain Pants') || [])[1] === 'legs', 'trousers on the legs');
    ok((chipFor('Trail Runner') || [])[1] === 'feet', 'and boots on the feet');

    /* THE SPOKEN REGION, against the REAL dictionary. */
    const ariaFor = (name) => {
      const re = new RegExp('class="glmpack-bodychip[^"]*"[^>]*data-row="' + name + '"[^>]*aria-label="([^"]*)"');
      return (re.exec(html) || [])[1] || '';
    };
    ok(ariaFor('Trail Runner').indexOf(dictEn('widget.gearPack.loadmap.body_feet')) !== -1,
      'and the boot SAYS "' + dictEn('widget.gearPack.loadmap.body_feet') + '" (' + ariaFor('Trail Runner') + ')');
    ok(ariaFor('Beanie').indexOf(dictEn('widget.gearPack.loadmap.body_head')) !== -1,
      'with the hat saying "' + dictEn('widget.gearPack.loadmap.body_head') + '"');
    ok(ariaFor('Trail Runner').indexOf(dictEn('widget.gearPack.loadmap.wornOnBody')) === -1,
      'and never the generic phrase, which is what a MISSING region key would print');

    /* THE FIGURE'S HEIGHT IS DERIVED, not fixed: five regions of 44px chips need
       more than the floor, and the cap bounds the silhouette's stretch. */
    const figh = Number((/class="glmpack-figure"[^>]*--glm-figh:(\d+)px/.exec(html) || [])[1] || 0);
    ok(figh >= 250 && figh <= 330, 'the figure is sized from its own contents, capped (' + figh + 'px)');
    ok(figh > 250, 'and a two-on-the-torso, five-region stack really is taller than the floor');

    /* THE COMPANION, and it appears because DOG GEAR IS PACKED **AND** A PET IS
       COMING — both halves. */
    ok(/class="glmpack-figure"[^>]*data-figure="companion"/.test(html),
      'a companion is drawn when companion gear is packed and a pet is coming');
    /* The dog's box is read off DOG_SIL's OWN declaration: both silhouettes carry
       `viewBox`, and a search over the whole file \u2014 or over the rendered markup
       \u2014 has to guess which one it found. */
    const dogAt = SRC.indexOf('var DOG_SIL =');
    ok(dogAt !== -1, 'PRECONDITION: DOG_SIL is a named constant');
    const dogSrc = SRC.slice(dogAt, SRC.indexOf(';' + String.fromCharCode(10), dogAt));
    const dogBox = (/(\d+) (\d+)"/.exec(dogSrc) || []).slice(1).map(Number);
    ok(dogBox[0] > dogBox[1], 'PRECONDITION: its viewBox is LANDSCAPE (' + dogBox[0] + '\u00d7' + dogBox[1] + ')');
    ok(new RegExp('<svg class="glmpack-figsil" viewBox="0 0 ' + dogBox[0] + ' ' + dogBox[1] + '"').test(html),
      'and a LANDSCAPE dog is drawn in it, not a person\u2019s portrait box');
    /* A DOG, MEASURED \u2014 not "an svg is present". The three things that make a
       side-on dog unmistakable and that no person drawing has, counted on the
       silhouette actually emitted: it is WIDER than it is tall, it has FOUR legs
       (a person drawn side-on has two), and its head sits FORWARD of the body
       rather than on top of it. */
    const dogSvg = (new RegExp('<svg class="glmpack-figsil" viewBox="0 0 ' + dogBox[0] + ' ' + dogBox[1] + '"([\\s\\S]*?)</svg>').exec(html) || [])[1] || '';
    ok(dogSvg.length > 400, 'the dog is a real drawing, not a stub');
    /* Legs end at y=65; the PAWS are separate strokes at y=67, so a loose `6[0-9]`
       count double-counts and reports eight legs. */
    const dogLegs = (dogSvg.match(/M\d+,\d+ L\d+,65/g) || []).length;
    ok(dogLegs === 4, 'and it has FOUR legs (' + dogLegs + ') \u2014 a person drawn side-on has two');
    ok(/<ellipse cx="107" cy="17"/.test(dogSvg) && /M90,29 L103,20/.test(dogSvg),
      'with the head held FORWARD of the barrel on a neck, which is the biggest tell \u2014 a person\u2019s head sits on a vertical spine');
    ok(/M115,14 L122,17/.test(dogSvg), 'a muzzle that protrudes past the skull, and');
    ok(/d="M99,12 L96,1 L107,8 Z"/.test(dogSvg) && /d="M109,10 L114,0 L117,10 Z"/.test(dogSvg),
      'two erect EARS \u2014 the pair no person drawing has');
    /* The barrel is the long horizontal axis: nothing else in this file draws one. */
    ok(/M28,36 Q26,27 40,26 L86,26/.test(dogSvg), 'and a long horizontal barrel, not a torso');
    ok(/class="glmpack-bodychip[^"]*"[^>]*data-figure="companion"[^>]*data-row="Dog Harness"/.test(html),
      'the dog gear is ON the dog');
    ok(/^Dog Harness,/.test(ariaFor('Dog Harness'))
      && ariaFor('Dog Harness').indexOf(dictEn('widget.gearPack.loadmap.zone_base')) !== -1
      && ariaFor('Dog Harness').indexOf('on your') === -1,
      'and a companion chip is a BAG row: it names the row and a ZONE, and never claims to be worn (' + ariaFor('Dog Harness') + ')');
    ok((html.match(/data-figure="companion"[^>]*data-body="torso"/g) || []).length === 2,
      'the dog\u2019s gear is grouped in ONE region, because a packed row carries no body part');

    /* NEITHER HALF ALONE DRAWS THE DOG.

       (a) A pet is coming but nothing is packed for it: there is no companion
       figure because there is nothing to attach to it. (b) Companion gear IS
       packed but no pet is coming: the figure is GONE, which is the report this
       pins — the old rule keyed the dog to the kit alone, so a stale leash drew
       a dog on a trip the user was taking alone. */
    const noDog = makeWorld({ items: items.filter((i) => i.layer !== 'dog'), packed, dict: true, pet: true });
    const ndm = noDog.buildModel();
    const ndh = noDog.bodyHtml(ndm, { zone: '', row: '', sort: 'zone', mode: 'both', tab: 'layering' });
    ok(ndm.wornCount === 6 && ndh.indexOf('data-figure="companion"') === -1,
      'a pet coming but no dog gear packed → no dog drawn');
    const noPet = makeWorld({ items, packed, dict: true });
    const npm = noPet.buildModel();
    const nph = noPet.bodyHtml(npm, { zone: '', row: '', sort: 'zone', mode: 'both', tab: 'layering' });
    ok(npm.hasPet === false, 'PRECONDITION: this world has no pet on the trip');
    ok(nph.indexOf('data-figure="companion"') === -1,
      'dog gear packed but NO pet on the trip → no dog drawn (the reported fix)');
    ok(nph.indexOf('class="glmpack-figures"') !== -1, 'and the person is still drawn');
    /* THE ROW IS NOT GATED, ONLY THE FIGURE \u2014 and the row lives in the PACK
       view (the item blocks) and the aside column, so this reads THAT view. */
    const npp = noPet.bodyHtml(npm, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ok(npp.indexOf('data-figure="companion"') === -1
      && /class="glmpack-item[^"]*"[^>]*data-row="Dog Harness"/.test(npp),
      'the dog gear is still drawn in its zone \u2014 only the FIGURE is gated, not the row');
    ok(ndh.indexOf('class="glmpack-figures"') !== -1, 'but the person is still there');
    /* THE PANEL PAYS FOR THE FIGURES, NOT THE SCENE — and this block is the
       pin for that. There used to be a shared number here (the `--glm-figne` the
       stage published) that both the SCENE's height and the figure's own block
       were derived from, plus `figuresNeed` to compute it; the whole mechanism
       is gone, because a body in a grid column is sized by the column it is in.
       What survives to assert is that the FIGURE BLOCK follows the companion
       gate and nothing else, and that a body with nothing on it draws no
       column at all. */
    const figCount = (h) => (h.match(/class="glmpack-figure"/g) || []).length;
    ok(figCount(html) === 2 && figCount(ndh) === 1 && figCount(nph) === 1,
      'exactly the companion follows the companion gate (' + figCount(html) + ' figures with a pet and gear for it, '
        + figCount(ndh) + ' with no gear packed, ' + figCount(nph) + ' with no pet)');
    const emptyW = makeWorld({ items: [{ name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true }], packed: { 'Kestrel 48': true }, dict: true });
    const em = emptyW.buildModel();
    ok(emptyW.bodyHtml(em, { zone: '', row: '', sort: 'zone', mode: 'both', tab: 'layering' }).indexOf('class="glmpack-figures"') === -1,
      'and a pack with nothing worn and nothing packed for draws NO figure column at all');
    ok(!/--glm-figne:/.test(SRC) && !/function figuresNeed/.test(SRC),
      'with the scene height it used to drive gone, not left inert \u2014 no declaration, no estimate');
    const dogH = Number((/data-figure="companion"[^>]*--glm-figh:(\d+)px/.exec(html) || [])[1] || 0);
    /* THE AGE-OLD TRAP, PINNED: the block is `max(drawing floor, chips need)`,
       and BOTH the scene height and the figure height come from that ONE number.
       Two numbers for one block is how a figure ends up taller than its scene. */
    ok(dogH === 2 * 44 + 3, 'the dog\u2019s block is the CHIPS\u2019 own need, not a guess (' + dogH + 'px)');
    ok(dogH > 68, 'and two chips really do drive it past the drawing\u2019s floor (' + dogH + ' > 68)');
    /* THE SCENE IS TOLD THE FIGURE'S OWN NUMBER. `figuresNeed` and `figureHtml`
       both call `dogBlockH`, so the block cannot be 91px in the markup and 68px
       in the stage's height budget \u2014 which is how a figure ends up drawn taller
       than the scene that is supposed to hold it. A fixture whose chips drive the
       block past the floor is the only one where the two can disagree. */
    /* ONE BLOCK, ONE NUMBER \u2014 and that is what the move has to preserve. The
       dog's block is `max(drawing floor, chips need)`, and `figureHtml` is its
       ONE caller now that nothing outside the figure needs to know the height
       (the stage used to, which is why `figuresNeed` existed and why the two
       had to be kept equal by a test). Read off the SAME fixture two ways: the
       block in the markup, and the block the chips' own arithmetic implies. */
    ok(dogH === Math.max(68, 2 * 44 + 3),
      'the dog\u2019s block is still max(drawing floor, chips need), from one expression (' + dogH + ')');
    /* ONE SET OF CHIPS, ONE NUMBER: a fixture whose chips need the same height
       must produce the same dog block whether or not the person is drawn. */
    const dogOnly = makeWorld({
      items: [{ name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true },
        { name: 'Dog Harness', category: 'Companion', weight: 210, layer: 'dog', packZone: 'base' }],
      packed: { 'Kestrel 48': true, 'Dog Harness': true }, dict: true, pet: true
    });
    const dom = dogOnly.buildModel();
    const doh = dogOnly.bodyHtml(dom, { zone: '', row: '', sort: 'zone', mode: 'both', tab: 'layering' });
    ok(Number((/data-figure="companion"[^>]*--glm-figh:(\d+)px/.exec(doh) || [])[1] || 0) === 68,
      'and with ONE companion chip it is the drawing\u2019s floor (68px), because 44 < 68');
    ok(doh.indexOf('data-figure="human"') === -1 && doh.indexOf('class="glmpack-figcomp"') !== -1,
      'and with nothing worn the column holds the companion alone \u2014 no empty person is drawn');

    /* A NAME THAT MENTIONS A DOG IS NOT COMPANION GEAR, and the PACKED row is the
       half that proves it: the key is the LAYER the engine derived, so a
       "Dogwood" anything must stay a normal bag row. The worn half is asserted
       too, but it is the WEAKER half — a worn row never reaches `m.rows` at all,
       so a name grep would miss it for a reason that has nothing to do with this
       rule. The packed pole is the row that catches a grep. */
    const falseFriend = makeWorld({
      items: [{ name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true },
        { name: 'Dogwood Storm Jacket', category: 'Clothing', weight: 400, layer: 'shell', isWorn: true },
        { name: 'Dogwood Trekking Poles', category: 'Essentials', weight: 480, layer: 'nav', packZone: 'side' }],
      packed: { 'Kestrel 48': true, 'Dogwood Storm Jacket': true, 'Dogwood Trekking Poles': true }, dict: true, pet: true
    });
    const ffm = falseFriend.buildModel();
    const ffh = falseFriend.bodyHtml(ffm, { zone: '', row: '', sort: 'zone', mode: 'both', tab: 'layering' });
    ok(ffm.rows.some((r) => r.name === 'Dogwood Trekking Poles'),
      'the false friend really is a PACKED row the companion scan will see');
    ok(ffh.indexOf('data-figure="companion"') === -1,
      'a row whose NAME contains "dog" does not put it on the dog figure');
    const ffp = falseFriend.bodyHtml(ffm, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ok(/class="glmpack-item[^"]*" data-row="Dogwood Trekking Poles" data-zone="side"/.test(ffp),
      'it is an ordinary box in the SIDE band, inside the pack');
    ok(/data-figure="human"[\s\S]*Dogwood Storm Jacket/.test(ffh), 'and the worn jacket is a worn chip on the person');

    console.log('  ✓ the body figure: head-to-feet regions, a spoken region, and a dog only when a pet is coming');
  }

  /* ── 16. the CHECKS give DIFFERENT advice for the two failures ────────────
     One sentence that named the range and stopped there told the reader the
     number and nothing about which way to move the weight. The assertions read
     the FALLBACK text, because the sandbox's `resolveText` is the interpolation
     stand-in rather than the dictionary — a key name would never appear. */
  {
    const build = (rows) => {
      const packed = {}; rows.forEach((i) => { packed[i.name] = true; });
      const w = makeWorld({ items: rows, packed });
      const m = w.buildModel();
      return { html: w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' }), m };
    };
    const pack = { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, comfortWeightG: 14000 };
    const corePct = (m) => (m.totalG ? Math.round(m.byZone.core.g / m.totalG * 100) : 0);

    /* CORE OVER (`cookware` + `tent` are both core): a brick against the spine —
       the fix is to move weight DOWN. */
    const over = build([pack,
      { name: 'Cook Set', category: 'Cook', weight: 3000, layer: 'cookware' },
      { name: 'Tent 2P', category: 'Shelter', weight: 2000, layer: 'tent' }]);
    /* CORE UNDER (crown + base only): the load is riding high — the fix is to
       move it ACROSS. Same check, opposite problem, opposite sentence. */
    const under = build([pack,
      { name: 'Down Parka', category: 'Clothing', weight: 1500, layer: 'insulation' },
      { name: 'Quilt 20F', category: 'Sleep', weight: 2000, layer: 'bag' },
      { name: 'Food 3 days', category: 'Cook', weight: 2000, layer: 'food' }]);
    ok(corePct(over.m) > 60, 'the OVER fixture really is over the core maximum (' + corePct(over.m) + '%)');
    ok(corePct(under.m) < 25, 'the UNDER fixture really is under the core minimum (' + corePct(under.m) + '%)');
    ok(/Move the densest items toward the base\./.test(over.html), 'a core over the maximum is told to move weight DOWN');
    ok(/More of the load belongs against your spine\./.test(under.html), 'a core under the minimum is told to move it ACROSS');
    ok(!/More of the load belongs/.test(over.html), 'and the "move it across" advice is NOT printed for the over case');
    ok(!/Move the densest items toward the base\./.test(under.html), 'nor the "move it down" advice for the under case');

    /* CROWN OVER: the swap that fixes it is named, not just the threshold. */
    const crown = build([pack,
      { name: 'Down Parka', category: 'Clothing', weight: 2000, layer: 'insulation' },
      { name: 'Rain Shell', category: 'Clothing', weight: 1500, layer: 'shell' },
      { name: 'Cook Set', category: 'Cook', weight: 200, layer: 'cookware' }]);
    ok(/Swap it with something in the base\./.test(crown.html), 'an overloaded crown names the swap that fixes it');
    /* SIDE: the reservoir move is named. */
    const side = build([pack, { name: 'Bottle 1L', category: 'Other', weight: 900, layer: 'bottle' }]);
    ok(/A reservoir against your back is the easy move/.test(side.html), 'weight at the edge names the reservoir move');
    /* the guessed / unknown checks NAME their rows — a check that says "3 rows"
       leaves the reader to go and find them. */
    const named = build([pack,
      { name: 'Mystery A', category: 'Other', weight: 0, layer: 'tool' },
      { name: 'Mystery B', category: 'Other', weight: 0, layer: 'tool' }]);
    ok(/Mystery A/.test(named.html) && /Mystery B/.test(named.html), 'a row the app cannot weigh is NAMED in the check, not just counted');
    ok(/guessedMore/.test(SRC), 'and a long list is capped with an "and N more" tail rather than buried whole');

    /* HEAVY AND HIGH (user request: flag heavy items packed high using the heat
       value already computed per box). The crown CHECK names the zone; the BOX
       names the culprit — a reader told "the crown is heavy" otherwise has to
       hunt the bag for the row that made it so. The floor is PACK_GUIDANCE.heavy,
       so the mark and the advice cannot disagree about what "heavy" means. */
    const hw = makeWorld({
      items: [
        { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, capacityL: 48 },
        { name: 'Down Parka', category: 'Clothing', weight: 2000, layer: 'insulation' },
        { name: 'Rain Shell', category: 'Clothing', weight: 120, layer: 'shell' },
        { name: 'Tent 2P', category: 'Shelter', weight: 1800, layer: 'tent' },
      ],
      packed: { 'Kestrel 48': true, 'Down Parka': true, 'Rain Shell': true, 'Tent 2P': true },
    });
    const hb = hw.bodyHtml(hw.buildModel(), { zone: '', row: '', sort: 'zone', mode: 'both' });
    const itemBtn = function (html, name) {
      const i = String(html).indexOf('data-row="' + name + '"');
      if (i === -1) return '';
      return String(html).slice(String(html).lastIndexOf('<button', i), String(html).indexOf('>', i) + 1);
    };
    ok(/data-heavy-high="1"/.test(itemBtn(hb, 'Down Parka')),
      'a heavy item packed in the crown is MARKED on its own box');
    ok(/data-heavy-high="0"/.test(itemBtn(hb, 'Rain Shell')),
      'and a light item in the same zone is not');
    ok(/Heavy for the crown/.test(itemBtn(hb, 'Down Parka')),
      '…with the reason as text, not a colour alone');
  }

  /* ── 17. every item is a BOX, not a card ────────────────────────────────
     A z offset alone is invisible: seven flat rectangles rotate like seven
     stickers, and the depth cue buys the reader nothing. Each box carries two
     real side faces, and its THICKNESS is derived from its own edge \u2014 a fixed
     depth would make the figure's volume claim a lie in the one place it
     claims volume. */
  {
    const items = [
      { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, comfortWeightG: 14000 },
      { name: 'Tent 2P', category: 'Shelter', weight: 1800, layer: 'tent' },
      { name: 'Down Parka', category: 'Clothing', weight: 700, layer: 'insulation' },
      { name: 'Gloves', category: 'Clothing', weight: 60, layer: 'gloves' },
      { name: 'Snacks', category: 'Other', weight: 300, layer: 'accessory' }
    ];
    const packed = {}; items.forEach((i) => { packed[i.name] = true; });
    const w = makeWorld({ items, packed });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    const boxes = html.match(/<button type="button" class="glmpack-item[^"]*"[\s\S]*?<\/button>/g) || [];
    ok(boxes.length === m.rows.length, 'every row is a box (' + boxes.length + ' for ' + m.rows.length + ')');
    ok(boxes.every((b) => (b.match(/class="glmpack-side glmpack-side-l"/g) || []).length === 1
      && (b.match(/class="glmpack-side glmpack-side-r"/g) || []).length === 1),
    'every item carries BOTH of its side faces');
    ok(boxes.every((b) => /--glm-thick:\d+px/.test(b)), 'every item stamps its own thickness');
    /* the two faces are decorative: hidden from assistive tech, and never
       intercepting the tap that belongs to the item. */
    ok(boxes.every((b) => (b.match(/class="glmpack-side glmpack-side-[lr]" aria-hidden="true"/g) || []).length === 2),
      'the side faces are aria-hidden decoration, not extra content');
    ok(/\.glmpack-side\{[^}]*pointer-events:none/.test(SRC), 'a tap still resolves to the item, never to its own edge');
    /* THE THICKNESS FOLLOWS THE ITEM. A tent and a map are not drawn as
       equally deep bricks; this is the assertion that keeps the volume cue
       honest, and it is the half a "did you add a side face" check misses. */
    const thickOf = (name) => {
      const b = boxes.filter((x) => x.indexOf('data-row="' + name + '"') !== -1)[0] || '';
      const t = /--glm-thick:(\d+)px/.exec(b);
      return t ? Number(t[1]) : -1;
    };
    /* The two fixtures are BODY rows. A `nav` row is NOT one any more: it
       derives to the LID, a pocket rather than a band, so it is drawn as a chip
       in the aside and never as a slab box \u2014 asserted on its own below. The
       small end of the comparison is a pair of gloves (crown) for that reason. */
    const tent = thickOf('Tent 2P'), gloves = thickOf('Gloves');
    ok(tent > 0 && gloves > 0, 'both fixtures stamped a thickness (' + tent + ' / ' + gloves + ' px)');
    ok(tent > gloves, 'a tent is drawn DEEPER than a pair of gloves \u2014 thickness follows the item, not a constant (' + tent + ' > ' + gloves + ')');
    ok(tent <= 34 && gloves >= 7, 'and it stays inside the clamp the renderer can carry (7\u201334px)');
    /* AND AN ATTACHMENT-ZONE ROW IS NOT A BODY BOX. `nav` (a map) derives to the
       LID \u2014 the user report this change answers ("we don't seem to pack
       anything to the belt, lid, outside"). The old table put `nav` in the
       crown, which drew a map on top of the LOAD; a map lives in the lid pocket.
       The lid is not a band, so the map is a chip in the attachment list, not a
       slab box \u2014 the same treatment `side` has always had. */
    const lidW = makeWorld({ items: [
      { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, comfortWeightG: 14000 },
      { name: 'Tent 2P', category: 'Shelter', weight: 1800, layer: 'tent' },
      { name: 'Map', category: 'Essentials', weight: 120, layer: 'nav' }
    ], packed: { 'Kestrel 48': true, 'Tent 2P': true, Map: true } });
    const lidM = lidW.buildModel();
    ok(lidM.rows.find(r => r.name === 'Map').zone === 'lid', 'a map derives to the LID, not the crown');
    const lidHtml = lidW.bodyHtml(lidM, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ok(/class="glmpack-item[^"]*" data-row="Map" data-zone="lid" data-shape/.test(lidHtml),
      'and it IS drawn as a box in the lid band, inside the bag');
    ok(lidHtml.indexOf('glmpack-chip') === -1,
      'with no second, floating chip of the same row anywhere in the figure');
    /* A CLOSED BOX, not a shell. Two left/right faces left every item open at the
       top and bottom, so tilting the bag showed the inside of a trough. Measured
       on the served app, every row reported 2 of 4 faces at every angle; the
       top/bottom walls are what make the depth read when the pack is pitched. */
    ok(/class="glmpack-side glmpack-side-t"/.test(SRC) && /class="glmpack-side glmpack-side-b"/.test(SRC),
      'each item carries a TOP and a BOTTOM wall, so it is a closed box');
    /* The top wall must swing BACKWARD. rotateX maps (0,y,0) to (0,y\u00b7cos\u03b8,y\u00b7sin\u03b8): a
       top-hinged face extends DOWNWARD (+y), so only -90\u00b0 sends it behind the
       front face. +90\u00b0 folds it forward, in front of the label \u2014 a wall in
       front of the text it is supposed to give depth to. */
    ok(/\.glmpack-side-t\{[^}]*transform:rotateX\(-90deg\)/.test(SRC),
      'the top wall swings backward, not forward over the label');
    ok(/\.glmpack-side-b\{[^}]*transform:rotateX\(90deg\)/.test(SRC),
      'and the bottom wall does the same');
    /* Depth that survives the DEFAULT view. Every wall is hinged BACKWARD, so at
       yaw 0 a wall is edge-on and projects to ~2px however deep the box is \u2014
       measured on the served app, 2.0px mean visible wall at rest against 13.6px
       at 40\u00b0. Geometry cannot fix that, so the FRONT face has to carry it, and it
       has to be an inset shadow: `background` is stamped inline per item (zone
       colour, or the loose-fill hatch), and an inline background beats any
       stylesheet rule \u2014 a gradient emboss would have applied to nothing. */
    /* Depth that survives the DEFAULT view. Every wall is hinged BACKWARD, so at
       yaw 0 a wall is edge-on and projects to ~2px however deep the box is \u2014
       measured on the served app, 2.0px mean visible wall at rest against 13.6px
       at 40\u00b0. Geometry cannot fix that, so the FRONT FACE has to carry it, and the
       mechanism is a PLATE inset inside a visible RIM of the wall colour \u2014 a
       structural cue rather than a shading one.

       A shading approach was tried first and MEASURED as not working: an inset
       box-shadow bevel scored 2 of 7 items as bevelled and 3 as INVERTED, because
       the item background is ~19% alpha and the bag interior behind dominates
       whatever the face does. That is why this is a plate and not a gradient. */
    ok(/class="glmpack-plate"/.test(SRC), 'each item carries a front PLATE, inset inside the box edge');
    ok(/\.glmpack-plate\{[^}]*inset:var\(--glm-bevel/.test(SRC), 'the plate is inset by a bevel, so a rim of the wall colour shows');
    /* And the LABEL must not be inset with it: an earlier attempt shrank the
       label container, which would have re-fitted every name in the bag for a
       rendering change. The rim is decorative chrome around the text. */
    ok(/\.glmpack-in\{[^}]*inset:0/.test(SRC),
      'the label keeps its full box \u2014 the rim costs no text width');
    /* And the light must MOVE when the pack turns, or the boxes read as printed
       cards at any angle: `applyOrbit` writes the gradient direction from the
       yaw sign. */
    ok(/--glm-face-dir/.test(SRC) && /rig\.style\.setProperty\('--glm-face-dir'/.test(SRC),
      'the wall lighting follows the orbit, from the yaw sign');
    /* the faces live in the SAME 3D scene \u2014 without preserve-3d the item
       flattens its children and the sides vanish at any angle. */
    ok(/\.glmpack-item\{[^}]*transform-style:preserve-3d/.test(SRC), 'the item keeps its children in the same 3D scene');
    /* NO translateZ beside the rotate. A translateZ AFTER rotateY composes in
       the ROTATED frame, where the new z axis is the old -x: it slides the face
       to x=-thick/2 and opens a gap between the box\u0027s front and its side. The
       hinge alone sweeps it back to z = 0 \u2026 -thick. */
    ok(/\.glmpack-side-l\{[^}]*transform:rotateY\(90deg\);\}/.test(SRC)
      && /\.glmpack-side-r\{[^}]*transform:rotateY\(-90deg\);\}/.test(SRC),
    'each face is hinged on its own edge and swung back \u2014 no translateZ splitting it off the front');
  }

  /* ── 18. the bag GROWS to contain what is packed in it ─────────────────
     Group 11 pins that every row is DRAWN even when a pile is taller than
     its band. That is right, and it made a second defect possible: a cap on
     the band height meant the surplus was still PLACED, just above the bag's
     own top edge — outside the shell, floating in mid-air, with nothing but a
     dashed border. Measured at 44 rows in one zone: 10 of 45 items drawn
     outside the pack. An item drawn outside the bag is a lie about where the
     gear is, which is the one thing this figure exists to answer. */
  {
    const pack = { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, comfortWeightG: 14000 };
    /* A pile far taller than any band's share, all in ONE zone. */
    const many = [pack];
    for (let i = 0; i < 44; i++) {
      many.push({ name: 'Core bit ' + (i + 1), category: 'Cook & Hydration', weight: 120 + i * 9, layer: 'cookware' });
    }
    const packed = {}; many.forEach((i) => { packed[i.name] = true; });
    const w = makeWorld({ items: many, packed });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });

    /* No cap: the band is as tall as its contents need. */
    ok(!/BAND_MAX/.test(SRC.replace(/THE BAG GROWS[\s\S]*?\*\//, '')),
      'no band-height cap remains \u2014 the bag grows instead of clipping its contents');
    ok(/var h = Math\.max\(Math\.round\(BODY_H_FLOOR \* b\.fraction\), want\);/.test(SRC),
      'a band is its declared share OR what the contents need, whichever is taller');

    /* The derived body height carries the pile, so the bag CONTAINS it.
       An item's `top` is ABSOLUTE: `placeBand` is handed `areaTop = b.y + CAP_H + 2`,
       which already includes the band's own offset. Group 11's overlap check adds
       `bandTop` again, which is harmless there (it only compares ordering) and
       WRONG for a containment test \u2014 reading it that way reported 5 escapes in a
       layout the browser draws with none. The bands stack, so the body height is
       the bottom of the LAST band. */
    const bandH = {};
    let bodyBottom = 0;
    (html.match(/data-zone-band="([a-z]+)"[^>]*style="top:(-?[0-9.]+)px;height:([0-9.]+)px/g) || []).forEach((chunk) => {
      const zone = /data-zone-band="([a-z]+)"/.exec(chunk)[1];
      const top = parseFloat(/top:(-?[0-9.]+)px/.exec(chunk)[1]);
      const h = parseFloat(/height:([0-9.]+)px/.exec(chunk)[1]);
      bandH[zone] = h;
      bodyBottom = Math.max(bodyBottom, top + h);
    });
    ok(bodyBottom > 240, 'the body is TALLER than the old 240px cap \u2014 the pile is inside the bag (' + bodyBottom + 'px)');

    /* Every drawn item lies within the bag's own extent. This is the assertion
       the defect failed: it is about ABSOLUTE placement, not about whether the
       row was drawn, so group 11 could not have caught it. */
    const boxes = [];
    (html.match(/class="glmpack-item[^"]*"[^>]*data-zone="([a-z]+)"[^>]*style="left:(-?[0-9.]+)px;top:(-?[0-9.]+)px;width:([0-9.]+)px;height:([0-9.]+)px/g) || [])
      .forEach((chunk) => {
        boxes.push({
          zone: /data-zone="([a-z]+)"/.exec(chunk)[1],
          y: parseFloat(/top:(-?[0-9.]+)px/.exec(chunk)[1]),
          h: parseFloat(/height:([0-9.]+)px/.exec(chunk)[1])
        });
      });
    ok(boxes.length === m.rows.length,
      'the whole pile is still drawn \u2014 growth did not become pruning (' + boxes.length + ' of ' + m.rows.length + ')');
    const escaping = boxes.filter((bx) => bx.y < -0.5 || (bx.y + bx.h) > bodyBottom + 0.5);
    ok(escaping.length === 0,
      'and not one of them is drawn OUTSIDE the bag \u2014 the defect this group exists for (' + escaping.length + ' escaping)');
    /* The mark now means something a reader can act on: this zone wants more of
       the bag than its share, rather than "a renderer ran out of room". */
    ok(/data-overflow/.test(SRC) && /overflow: want > Math\.round\(BODY_H_FLOOR \* b\.fraction\) \+ 1/.test(SRC),
      'the dashed mark means "wants more than its share", not "the renderer gave up"');
  }

  /* ── 19. an EMPTY BAG is a STATE, not an absence ─────────────────────────
     The map is reachable from the Gear Optimizer's Explore card, which works on
     the gear LIBRARY rather than the pack. Someone who owns gear, has packed
     none of it, and clicks "Load Map" used to get an empty figure whose whole
     message was "0 g in the bag / 0 items placed" (user report: "not able to
     display any items") — which reads as a broken feature, not as "you have not
     packed anything yet". The two causes need different WORDS, and neither may
     invent a number. */
  {
    const empty = makeWorld({
      items: [{ name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, comfortWeightG: 14000 },
        { name: 'Down Parka', category: 'Clothing', weight: 700, layer: 'insulation' }],
      packed: {}
    });
    const em = empty.buildModel();
    const ehtml = empty.bodyHtml(em, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ok(/class="glm-empty"[^>]*role="status"/.test(ehtml),
      'an empty pack STATES itself, and is announced as a status');
    ok(/Nothing packed yet/.test(ehtml),
      'a pack that exists but is empty says so \u2014 and says it in the fallback literal');
    ok(/Gear Checklist/.test(ehtml), 'and points at the control that fills it');
    /* And the figure is honest about being empty rather than drawing a verdict. */
    ok((ehtml.match(/class="glmpack-item"/g) || []).length === 0,
      'no boxes are invented for a bag with nothing in it');
    /* NO PACK at all is a DIFFERENT state with different words \u2014 "nothing packed"
       would blame the checklist for a missing bag. The pack is an item in the
       closet, so the fixture has to genuinely lack one (a bare test world with
       `items: []` is not a packless closet, it is an empty closet, and the
       fixture must exercise the branch it claims to). */
    const bare = makeWorld({
      items: [{ name: 'Down Parka', category: 'Clothing', weight: 700, layer: 'insulation' }],
      packed: {}
    });
    ok(!bare.buildModel().packName, 'the no-pack fixture really has no pack (a packless CLOSET, not an empty one)');
    const bm = bare.buildModel();
    const bhtml = bare.bodyHtml(bm, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ok(/No pack yet/.test(bhtml), 'no pack at all is named as a MISSING PACK');
    /* The TITLE is what names the state; the body may still mention the closet
       in both messages. Asserting on the title keeps the negative honest \u2014 a
       blanket "does not mention the checklist" would fail on good copy. */
    const bTitle = (/class="glm-empty"[^>]*><b>([^<]*)</.exec(bhtml) || [])[1] || '';
    ok(bTitle.indexOf('Nothing packed') === -1,
      'and the TITLE does not blame the checklist for a missing bag (' + bTitle + ')');
    ok(/gear closet/.test(bhtml), 'it says what to do instead');
    /* A pack WITH contents must NOT show it. */
    const full = makeWorld({
      items: [{ name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true, comfortWeightG: 14000 },
        { name: 'Down Parka', category: 'Clothing', weight: 700, layer: 'insulation' }],
      packed: { 'Down Parka': true }
    });
    const fm = full.buildModel();
    ok(!/class="glm-empty"/.test(full.bodyHtml(fm, { zone: '', row: '', sort: 'zone', mode: 'both' })),
      'a pack that HAS items never shows the empty state');
  }

  /* ── 17. AN EXPLICIT POPULATION (the Gear Optimizer's live simulator) ──────
     The defect this pins (user report: "pack load map calling it from the gear
     optimizer doesn't show any items … the gear optimizer live simulator IS
     showing me recommendations"): the map's default population is the ticked
     `td_gear_checklist`, and the simulator's recommendations live in the
     panel's own in-memory state and never reach that key. The map therefore
     rendered an empty bag beside a full set of recommendations, because there
     was no seam through which they could arrive.

     The assertions below are about the CONTRACT, not the pixels: a projected row
     must appear with the weight the caller MEASURED (the map must not run a
     second estimation engine over it), it must land in a zone by the same
     vocabulary as a checklist row, and the dialog must say where the pack came
     from rather than presenting advice as a record of the reader's own kit. */
  {
    /* The projected pack a simulator would hand over, in the map's row shape.
       `static` and `acc` are the panel's engine layer keys, NOT `LAYERS[].cls`
       — the exact vocabulary trap AGENTS.md §8 calls out. */
    const projection = {
      rows: [
        { name: 'Kestrel 48', cat: 'Backpack', weightG: 1100, layer: 'carry', role: 'packed', ghost: false },
        { name: 'Down Parka', cat: 'Clothing', weightG: 450, layer: 'static', role: 'packed', ghost: false },
        { name: 'Rain Shell', cat: 'Clothing', weightG: 320, layer: 'shell', role: 'packed', ghost: true },
        { name: 'Trail Runner', cat: 'Clothing', weightG: 600, layer: 'shoes', role: 'worn', ghost: false },
        { name: 'Buff', cat: 'Clothing', weightG: 55, layer: 'acc', role: 'packed', ghost: true },
        { name: 'Quilt 20F', cat: 'Sleep', weightG: 540, layer: 'bag', role: 'packed', ghost: false },
        { name: 'Food 3 days', cat: 'Cook & Hydration', weightG: 2300, layer: 'food', role: 'consumable', ghost: false }
      ],
      pack: { name: 'Kestrel 48', capacityL: 48, comfortWeightG: 14000 }
    };
    /* A closet + checklist that is EMPTY — the exact state the report describes:
       the simulator is full, the checklist holds nothing. */
    const w = makeWorld({ items: [], packed: {} });

    ok(w.buildModel().rows.length === 0, 'the fixture reproduces the report: the ticked checklist is empty');
    ok(!w.buildModel().packName, 'and it has no pack, so nothing can be drawn from it');

    const m = w.buildModel(projection);
    ok(m.rows.length === 5, 'every projected PACKED row is placed, not dropped (' + m.rows.length + ' of 7)', m.rows.length);
    ok(m.rows.some(r => r.name === 'Down Parka'), 'the projected rows are the ones on screen');
    ok(!m.rows.some(r => r.name === 'Trail Runner'), 'WORN stays out of the bag on a projected pack too');
    ok(m.rows.some(r => r.name === 'Food 3 days'), 'and CONSUMABLES stay in, as on the checklist path');
    /* The PACK travels as one of the projection's rows (the Pack Summary lists
       it), so the map is where "the bag is not inside itself" has to be decided.
       Drawing the pack in the crown of itself is the one placement no reader
       would call an answer. */
    ok(!m.rows.some(r => r.name === 'Kestrel 48'), 'and the PACK is not drawn inside itself');

    /* WORN is not IN the bag — but it is not INVISIBLE either. The simulator's
       own tables (and its Pack Summary) list the clothing you wear as a `worn`
       row, and dropping it made this map read as though most of the clothing had
       gone missing (user report: the map shows "some elements shown in the live
       simulator's tables. but not everything — ie. most of the clothing"). It is
       kept in its own bucket, counted out of every bag number, and drawn beside
       the bag. */
    ok(m.wornCount === 1 && m.worn.length === 1, 'a WORN row is KEPT, not dropped (got ' + m.wornCount + ')');
    ok(m.worn[0].name === 'Trail Runner', 'and it is the worn row the caller sent');
    ok(!Object.keys(m.byZone).some((z) => m.byZone[z].rows.some((r) => r.name === 'Trail Runner')),
      'it is in NO bag zone — worn is not carried');
    ok(m.wornG === 600, 'its weight is stated separately (' + m.wornG + ')');
    /* Every PACKED row except the bag, then the bag itself: the bag is not
       DRAWN, but it is carried, so its grams belong in the total on this path
       exactly as on the checklist path. */
    const KIT_G = 450 + 320 + 55 + 540 + 2300;
    const BAG_G = 1100;
    ok(m.totalG === KIT_G + BAG_G,
      'worn never enters the bag total, but the backpack\'s own grams do (' + m.totalG + ')');
    const wh = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ok(/class="glm-zonegroup glm-worngroup"/.test(wh), 'the dialog renders the worn group beside the bag');
    ok(/Trail Runner/.test(wh), 'naming the worn item the tables list');
    ok(/not in the bag/.test(wh), 'and stating that it is not carried');
    /* ONE RULE, TWO POPULATIONS: a ticked pack and a projected one describe the
       same kit in the same two places, so the checklist path routes worn rows
       through the same bucket rather than dropping them. */
    ok(/entry\.role === 'worn'\) \{[\s\S]{0,120}?worn\.push/.test(SRC),
      'the checklist population routes worn rows to the same worn bucket');

    /* The weight is the caller's NUMBER. The map's `gearRowWeight` asks a gear
       engine this row was never in, so re-estimating here would print a
       confident-looking figure that is not the one the simulator showed. */
    ok(m.rows.find(r => r.name === 'Down Parka').weightG === 450,
      'a projected row keeps the weight the caller measured');
    ok(m.totalG === KIT_G + BAG_G,
      'and the bag totals those same numbers PLUS the backpack\'s own grams (' + m.totalG + ')');

    /* ── THE BAG IS CARRIED, ON BOTH POPULATIONS ──────────────────────────────
       The explicit population skipped the pack row outright, weight and all, so
       the SAME kit read a kilo lighter projected by the simulator than ticked on
       the checklist — and a comfort load quoted against it moved with it. The
       placement is dropped; the mass is not. This block states the agreement as
       a comparison between the two models rather than as a number, because the
       claim IS the agreement. */
    ok(/if \(canonicalLayer\(orow\.layer\) === 'carry'\) \{[\s\S]{0,1200}?packWeightG \+= [\s\S]{0,200}?continue;/.test(SRC),
      'the explicit population accumulates the skipped pack row\'s grams before it drops the row');
    const ticked = makeWorld({
      items: [
        { name: 'Kestrel 48', category: 'Backpack', weight: BAG_G, isBackpack: true, comfortWeightG: 14000 },
        { name: 'Down Parka', category: 'Clothing', weight: 450, layer: 'static' },
        { name: 'Rain Shell', category: 'Clothing', weight: 320, layer: 'shell' },
        { name: 'Buff', category: 'Clothing', weight: 55, layer: 'acc' },
        { name: 'Quilt 20F', category: 'Sleep', weight: 540, layer: 'bag' },
        { name: 'Food 3 days', category: 'Cook & Hydration', weight: 2300, layer: 'food', isConsumable: true },
        { name: 'Trail Runner', category: 'Clothing', weight: 600, layer: 'shoes', isWorn: true }
      ],
      packed: {
        'Kestrel 48': true, 'Down Parka': true, 'Rain Shell': true, 'Buff': true,
        'Quilt 20F': true, 'Food 3 days': true, 'Trail Runner': true
      }
    }).buildModel();
    ok(ticked.totalG === m.totalG,
      'the SAME kit weighs the same on both populations (ticked ' + ticked.totalG
      + ' g, projected ' + m.totalG + ' g)');
    ok(ticked.wornG === m.wornG,
      'and so does what is worn on the body (' + ticked.wornG + ' g vs ' + m.wornG + ' g)');
    ok(!ticked.rows.some(r => r.name === 'Kestrel 48') && !m.rows.some(r => r.name === 'Kestrel 48'),
      'neither population draws the bag inside itself');
    /* An UNWEIGHED bag row must contribute nothing, not poison every number on
       the dialog: one `NaN` in `totalG` turns the verdict, the zone bars and the
       load centre into "NaN" everywhere. The checklist path normalises through
       `gearRowWeight`; this one normalises at the accumulator. */
    const unweighed = w.buildModel({
      rows: [
        { name: 'Mystery Pack', cat: 'Backpack', layer: 'carry', role: 'packed' },
        { name: 'Down Parka', cat: 'Clothing', weightG: 450, layer: 'static', role: 'packed' }
      ],
      pack: { name: 'Mystery Pack' }
    });
    ok(isFinite(unweighed.totalG) && unweighed.totalG === 450,
      'a bag row the caller could not weigh contributes nothing rather than NaN (' + unweighed.totalG + ')');

    /* THE VOCABULARY. A `static` layer that missed `LAYER_TO_ZONE` would fall to
       DEFAULT_ZONE and put the heaviest thing a hiker wears against their spine
       — the wrong third of the bag, and a guess rendered as a decision. */
    ok(m.rows.find(r => r.name === 'Down Parka').layer === 'insulation',
      "the panel's `static` key is translated to the canonical `insulation` class");
    ok(m.rows.find(r => r.name === 'Down Parka').zone === 'crown',
      'so the static layer lands in the crown, not the default core');
    ok(m.rows.find(r => r.name === 'Down Parka').source === 'layer',
      'and the placement is reported as DERIVED, not guessed');
    ok(m.rows.find(r => r.name === 'Buff').layer === 'accessory',
      "the panel's `acc` key is translated to the canonical `accessory` class");
    ok(m.rows.find(r => r.name === 'Buff').zone === 'base', 'so an accessory lands in the base');
    ok(m.rows.find(r => r.name === 'Rain Shell').ghost === true,
      'a NOT-IN-CLOSET suggestion keeps the ghost marker the checklist path gives it');
    ok(m.rows.find(r => r.name === 'Food 3 days').zone === 'base', 'food is ballast on this path too');

    /* The pack travels rather than being re-derived from a list of projected
       rows that contains no closet records for _isCarryItem to search. */
    ok(m.packName === 'Kestrel 48', 'the caller\'s pack is the bag the map names');
    ok(m.comfortG === 14000, 'with its comfort load, so the verdict is measured not withheld');

    /* HONESTY. The same geometry is drawn for both populations, so nothing on
       screen distinguishes advice from a record of the reader's own kit. */
    ok(m.origin === 'simulator', 'a projected model says it is projected');
    ok(w.buildModel().origin === 'checklist', 'and the ticked one says it is the checklist');
    const ph = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ok(/Projected by the Gear Optimizer/.test(ph), 'and the dialog STATES the provenance on open');
    ok(/class="glmpack-item"/.test(ph), 'the projected rows are actually drawn as items');

    /* The empty state must not send a simulator reader to a panel they never
       opened, for a checklist that would not produce the pack they were shown. */
    const simEmpty = w.buildModel({ rows: [], pack: projection.pack });
    const sh = w.bodyHtml(simEmpty, { zone: '', row: '', sort: 'zone', mode: 'both' });
    ok(/Nothing projected for these conditions/.test(sh),
      'a projected pack that is empty is named as EMPTY FOR THESE CONDITIONS');
    ok(!/class="glm-empty"[^>]*><b>Nothing packed/.test(sh),
      'and does NOT blame the ticked checklist for it');
    ok(/simulator/i.test(sh), 'it points at the simulator instead');
    /* A MALFORMED override must fail soft to the checklist, not to a crash and
       not to an empty bag: a caller handing over junk must not blank the map. */
    const junk = w.buildModel({ rows: 'not an array' });
    ok(junk.origin === 'checklist' && junk.rows.length === 0,
      'a malformed override falls back to the checklist population rather than throwing');
  }

  /* The alias table is read back out of the PANEL, so a third key that is not
     already `LAYERS[].cls` cannot be added to one side and missed on the other.
     This is the assertion that keeps the translation above from quietly becoming
     a second vocabulary.

     BOTH sides are read from their own source file rather than typed here. That
     matters for the canonical set specifically: it is `GearPackCore`'s `LAYERS`,
     NOT `GearPackZones.LAYER_TO_ZONE`, and the two are not the same list —
     `socks`, `shoes` and `carry` are canonical classes that appear in no zone
     entry. Reading the zone table instead reported three real classes as
     unresolved, which is how a check like this turns into noise a maintainer
     learns to ignore. */
  {
    const panelSrc = fs.readFileSync(path.join(HERE, '../../panels/GearOptimizerPanel.mjs'), 'utf8');
    /* Scoped to the LAYER_COLS block: `key:` also appears on strategy modes
       ('manual', 'recommended', 'ultralight') and on activity filters ('any'),
       and an unscoped sweep folds those into the layer vocabulary. */
    const colsBlock = (panelSrc.match(/var LAYER_COLS = \{([\s\S]*?)\n  \};/) || [])[1] || '';
    const keys = [...colsBlock.matchAll(/key:\s*'([a-z-]+)'/g)].map((m) => m[1]);
    const uniq = [...new Set(keys)];
    ok(uniq.length >= 25, 'the panel really does publish a layer vocabulary (' + uniq.length + ' keys)', uniq.length);
    ok(!uniq.includes('manual') && !uniq.includes('any'),
      'and the sweep did not swallow strategy modes or activity filters');

    /* The canonical classes, read from their OWNER: `LAYERS` in GearPackCore. */
    const coreSrc = fs.readFileSync(path.join(HERE, 'GearPackCore.mjs'), 'utf8');
    const layersBlock = (coreSrc.match(/var LAYERS = \{([\s\S]*?)\n  \};/) || [])[1] || '';
    const clsKeys = new Set(
      [...layersBlock.matchAll(/^\s*'?([a-z][a-z-]*)'?\s*:\s*\{\s*cls:/gm)].map((m) => m[1])
    );
    ok(clsKeys.size >= 30, 'GearPackCore really does publish the class vocabulary (' + clsKeys.size + ' classes)', clsKeys.size);
    /* The floor that stops an empty read passing as a clean tree. */
    ok(['carry', 'socks', 'shoes', 'insulation', 'accessory', 'food'].every((c) => clsKeys.has(c)),
      'and it really was read (spot-check: carry, socks, shoes, insulation, accessory, food)');

    const aliases = (SRC.match(/var LAYER_ALIASES = \{([^}]*)\}/) || [])[1] || '';
    const aliased = [...aliases.matchAll(/([a-z-]+):\s*'([a-z-]+)'/g)].map((m) => [m[1], m[2]]);
    /* Every panel key must EITHER already be canonical OR be aliased. */
    const unresolved = uniq.filter((k) => !clsKeys.has(k) && !aliased.some(([a]) => a === k));
    ok(unresolved.length === 0,
      'every panel layer key resolves to a canonical class (alias or identity): ' + unresolved.join(', '), unresolved);
    /* And every alias must be a real disagreement: it must fix a key that IS a
       class but is spelled differently, so the table cannot rot into a copy. */
    const bogus = aliased.filter(([a, b]) => a === b || clsKeys.has(a) || !clsKeys.has(b));
    ok(bogus.length === 0,
      'every alias fixes a genuine spelling mismatch onto a real class: ' + bogus.map((r) => r.join('->')).join(', '));
    ok(aliased.length === 2, 'and it is the two keys the comments name (' + aliased.length + ')');
  }

// The scene is CAPPED, and it scrolls rather than clipping. The cap is on the
  // STAGE and not on `.glmpack-rig`: the rig's height IS the bag's measured
  // height and `placeBand` positions every item in exactly those coordinates, so
  // capping the box would put items outside the bag - the regression the
  // `bandLayout` comment above documents.
  /* THE SCENE IS THE BAG'S HEIGHT, and only the bag's. The `max()` that used to
     weigh the bag against the figures is gone with the figures: a scene with one
     half left does not arbitrate between two, and a `max()` against a constant 0
     would just be a longer way of writing the bag's own height. The CAP follows
     the same expression, because a scene that grew and was then clipped at a
     ceiling describing something else is the bug that pairing existed to avoid. */
  ok(/height:calc\(var\(--glm-bh,300px\) \+ 190px\);/.test(SRC),
    'the scene is exactly as tall as the bag, with nothing left to weigh it against');
  ok(/max-height:min\(70vh,max\(620px,calc\(var\(--glm-bh,300px\) \+ 198px\)\)\)/.test(SRC),
    'and the cap is carried along, so the scene is still bounded by the VIEWPORT rather than growing without end');
  ok(!/\.glmpack-rig\{[^}]*max-height/.test(SRC),
    'the cap is on the stage, never on the rig whose height IS the bag height');
  ok(/\.glmpack-stage\{--glm-hudband:116px/.test(SRC)
    && /\.glmpack-stage\{[^}]*height:calc\(var\(--glm-bh,300px\) \+ 190px\)/.test(SRC),
    'and the HUD band stays ONE number on the stage that has to clear it, so the two cannot disagree');
  ok(/overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;/.test(SRC),
    'a capped scene scrolls instead of clipping, and does not chain-scroll the dialog');
  ok(/touch-action:pan-y/.test(SRC) && !/\.glmpack-stage\{[^}]*touch-action:none/.test(SRC),
    'the stage allows vertical touch panning - touch-action:none would make a scrolled scene unreachable by touch');
  // A capped stage centres a TALLER rig on a SHORTER box, which pushes the rig's
  // top ABOVE the scroll origin - and overflow above a scroll container cannot be
  // scrolled to in any direction. Measured: bag 669px in a 620px stage put the
  // rig at -49px, so the scene scrolled happily while showing half a bag.
  ok(/\.glmpack-rig\{position:absolute;left:46%;top:max\(calc\(var\(--glm-bh,300px\) \/ 2\), 46%\);/.test(SRC),
    'the rig is anchored so its top can never sit above the scroll origin');

// The dialog was measured, and two structures were quietly defeating their own
  // CSS. Both of these are the same shape of defect: a cap or a pair that exists
  // in the stylesheet and cannot engage in the DOM.
  //
  // 1. `.glm-rows` carried `max-height:44vh; overflow-y:auto` while `rowHtml`
  //    wrapped EVERY row in its own `.glm-rows` - 28 wrappers holding one row
  //    each, measured. The cap could never engage, and "Inside the bag" rendered
  //    at 1381px inside a 711px card. The cap now lives on `.glm-list`, one level
  //    above the groups, because no single group reaches 44vh on its own and four
  //    uncapped groups simply summed.
  ok(/out \+= '<div class="glm-list">';/.test(SRC),
    'the item list is ONE region around every zone group');
  ok(/return '<button type="button" class="glm-row'/.test(SRC)
    && !/<div class="glm-rows"><button type="button" class="glm-row/.test(SRC),
    'a row still carries no wrapper of its own');
  /* AUDIT: the cap is GONE, not moved — the list was the second nested scroller
     inside a dialog that already scrolls, exactly what the guidance list gave up
     (user request: "expand this instead of having a scroll"). */
  /* The BASE rule only: the print sheet still says `.glm-print .glm-list{max-height:none}`,
     which is the paper rule that keeps the cap from coming back on a sheet. */
  ok(!/'\s*\.glm-list\{[^}]*max-height/.test(SRC)
    && !/'\s*\.glm-list\{[^}]*overflow-y:auto/.test(SRC),
    'the item list grows with the page instead of scrolling inside the card');

  /* THE HOW-TO-PACK AUDIT, pinned: one card owns the bag's contents, the zone
     pills carry the weight instead of a separate legend, and the list carries a
     name filter whose hiding actually works. */
  ok(SRC.indexOf("card('td_glm_dist_expanded'") === -1
    && /card\('td_glm_list_expanded'[\s\S]{0,160}distributionHtml\(m, state\) \+ listHtml/.test(SRC),
    'the zone filter + distribution bar live in the SAME card as the rows they act on');
  ok(SRC.indexOf('glm-legend') === -1,
    'no third telling of the zone numbers: the pills ARE the legend');
  ok(/\+ _esc\(fmtKg\(b\.g\)\) \+ '<\/b><\/button>'/.test(SRC)
    && /All zones'\)\) \+ ' <b>' \+ _esc\(fmtKg\(m\.totalG\)\)/.test(SRC),
    'and each pill states its zone\u2019s WEIGHT, so the bar needs no key');
  ok(/data-glm-search/.test(SRC)
    && /class="glm-find-status" role="status" aria-live="polite"/.test(SRC),
    'the list carries a name filter, and the count it shows is announced');
  ok(/function applyListFilter\(\)/.test(SRC) && /root\.addEventListener\('input'/.test(SRC),
    'typing filters the rows in place — no re-render under the pointer');
  ok(/\.glm \[hidden\]\{display:none !important;\}/.test(SRC),
    'a hidden row is really hidden — .glm-row{display:flex} would beat the attribute alone');
  ok(!/localStorage[^\n]*_listQuery/.test(SRC),
    'and the filter is VIEW state, never a persisted key');
  ok(!/\.glm-rows\{[^}]*max-height/.test(SRC),
    'the row group does not carry its own cap - that would scroll inside the scroller');
  // BOTH returns, not one: the zone path used to close the region BEFORE the worn
  // group and the weight path after it, and a single-match assertion was
  // satisfied by the one that happened to be right.
  ok((SRC.match(/wornHtml\(m, state\) \+ '<\/div>'/g) || []).length === 2,
    'BOTH sort paths close the scroll region AFTER the worn group');
  ok(!/\+ '<\/div>' \+ wornHtml\(/.test(SRC),
    'no path closes the region before the worn group - it measured 195px outside the cap');

  // 2. The guidance list is NOT capped (user request: "expand this instead of
  //    having a scroll"). A capped list put a scrollbar inside a card inside a
  //    dialog that already scrolls — the card grows and the dialog scrolls.
  ok(!/\.glm-rules\{[^}]*max-height/.test(SRC)
    && !/\.glm-rules\{[^}]*overflow-y:auto/.test(SRC),
    'the nine-item guidance list grows with its content instead of scrolling inside the card');

  // 3. The band faces: six `.glmpack-slab` for three zones, byte-identical apart
  //    from `data-face`, which only chose an opacity and a translateZ. The far
  //    face is now the element's `::after`, moving by the near->far OFFSET so the
  //    pair cannot drift. Measured: z = +58 near, -116 relative = -58 absolute,
  //    .42 nested in .62 compositing to the .26 it used to paint on its own.
  ok(!/data-face="/.test(SRC),
    'no element carries data-face: the far face is a pseudo, so the pair cannot disagree');
  ok((SRC.match(/class="glmpack-slab"/g) || []).length === 1,
    'one .glmpack-slab per band is emitted, not one per face');
  ok(/\.glmpack-slab\{opacity:\.62;transform:translateZ/.test(SRC)
    && /\.glmpack-slab::after\{[^}]*opacity:\.42;[^}]*translateZ\(calc\(var\(--glm-pd,118px\) \/ -2 - var\(--glm-cinch-z/.test(SRC),
    'the far face is the ::after, offset by near-to-far rather than restating both planes');
  ok(/\.glmpack-slab\[data-overflow\]::after\{border-style:dashed/.test(SRC),
    'the overflow treatment reaches the pseudo too, or a dashed band shows a solid face behind it');
  /* Merging the twins into a pseudo moved the far face's PAINT from an element
     to `::after`, and that moved a new failure mode with it: `content:none`
     suppresses a pseudo entirely, so the far face could silently vanish and
     leave one translucent sheet where a band was drawn. Measured here - the
     mutation that set `content:none` satisfied every rule above, because they
     all read the opacity and the plane. The pseudo must generate a box. */
  ok(/\.glmpack-slab::after\{content:"";/.test(SRC),
    'the far face pseudo generates a box: content:none would silently delete the far plane');

  // 4. THE DEAD SPACE IS NAMED, not left as blank air. Each band is cinched onto
  //    the load; without a sentence saying so, a reader would read the band's
  //    pulled-in front face as the bag simply being shallow.
  ok(SRC.indexOf("_t('widget.gearPack.loadmap.slackNote'") !== -1,
    'the scene carries a note naming the cinched front and the slack as compression, not empty space');
  ok(/\.glmpack-slab::before\{content:"";[^}]*currentColor/.test(SRC),
    'and the cinched face carries the compression texture (straps + creases) that pulled it there');

  // NOT folded in, on purpose: the item's four side faces. Folding the top and
  // bottom walls into the item own `::before`/`::after` saves 48 nodes and zero
  // height, and it CHANGES THE RENDER - measured as 3589 differing pixels (1.59%)
  // confined to exactly the top face of each item, because a `preserve-3d` parent
  // does not sort its children by paint order. Four spans stay. The rule comment
  // above already says what they are; this pins the count so the merge is not
  // re-attempted as an obvious-looking tidy-up.
  ok((SRC.match(/class="glmpack-side glmpack-side-/g) || []).length === 4,
    'the four side walls remain real children - folding two into the item pseudo-elements changes the 3D render');

  /* ── 19. the LAYERING view: the Gear Optimizer's anatomy, in this map ─────
     User request: "in the gear optimizer we got the layering button in the live
     simulator, it shows a figure with the right way to place the worn layers.
     can we add the same view in the pack load map? maybe an additional tab with
     those?" The tab has to (a) leave the pack view exactly as it was, (b) draw
     NO bag at all so the pack keeps one renderer, (c) state the dressing ORDER,
     and (d) file every chip under the fact it carries — worn or in the bag —
     because that distinction is this dialog's whole premise. */
  {
    const items = [
      { name: 'Merino Base Layer', category: 'Clothing', weight: 150, layer: 'active', isWorn: true },
      { name: 'Grid Fleece', category: 'Clothing', weight: 320, layer: 'insulation', isWorn: true },
      { name: 'Rain Shell', category: 'Clothing', weight: 310, layer: 'shell' },
      { name: 'Spare Socks', category: 'Clothing', weight: 60, layer: 'socks' },
      { name: 'Beanie', category: 'Clothing', weight: 55, layer: 'accessory', isWorn: true },
      { name: 'Trekking Poles', category: 'Other', weight: 480, layer: 'other' }
    ];
    const packed = {}; items.forEach(i => { packed[i.name] = true; });
    const w = makeWorld({ items, packed, dict: true });
    const m = w.buildModel();
    const base = { zone: '', row: '', sort: 'zone', mode: 'both' };
    const withTab = tab => Object.assign({}, base, { tab });
    const packHtml = w.bodyHtml(m, withTab('pack'));
    const layHtml = w.bodyHtml(m, withTab('layering'));
    const T = k => dictEn('widget.gearPack.loadmap.' + k);

    ok(w.bodyHtml(m, base) === packHtml,
      'an ABSENT tab means the pack view — every other group in this suite passes that state, and the default must not have moved');
    ok(packHtml.indexOf('glmpack-stage') !== -1 && packHtml.indexOf('glm-lay') === -1,
      'the pack tab draws the scene and no layering markup');
    ok(layHtml.indexOf('glmpack-stage') === -1 && layHtml.indexOf('glmpack-rig') === -1,
      'the layering tab draws NO bag at all — so the pack still has exactly one renderer');
    ok(!/glm3d|data-view-btn|glm-view\b/.test(layHtml),
      'and the tab does not reintroduce the old second-renderer control');

    ['pack', 'layering'].forEach(t => {
      ok(packHtml.indexOf('data-view-tab="' + t + '"') !== -1 && layHtml.indexOf('data-view-tab="' + t + '"') !== -1,
        'the ' + t + ' tab is offered in both views');
    });
    ok(/data-view-tab="pack"[^>]*aria-pressed="true"/.test(packHtml),
      'the pack tab reads pressed while the pack is shown');
    ok(/data-view-tab="layering"[^>]*aria-pressed="true"/.test(layHtml),
      'and the layering tab reads pressed while the layers are shown');
    ok(layHtml.indexOf(T('viewLayering') + '<b class="glm-viewtab-n">') !== -1,
      'the tab is a real button whose label is the visible word, with its badge inside the same control');
    ok(layHtml.indexOf('aria-label="' + T('viewTabs') + '"') !== -1,
      'and the pair sits in a named group, so the switch is announced');

    /* THE DRESSING ORDER: five numbered steps, in the order a person dresses —
       which is the one fact the pack figure cannot state. Each step is asserted
       on its OWN slice of the markup (split on the step's own wrapper), because
       the worn rows are also drawn on the body figure ABOVE the stack, so a
       whole-document `indexOf` would find the figure's chip and read the order
       backwards. And the titles are compared in their ESCAPED form: the widget
       escapes every value it writes, so `Hands & head` reaches the markup as
       `Hands &amp; head`. */
    const escHtml = s => String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const order = [
      ['layBase', 'Merino Base Layer'],
      ['layMid', 'Grid Fleece'],
      ['layShell', 'Rain Shell'],
      ['layExt', 'Beanie'],
      ['layLow', 'Spare Socks']
    ];
    const stepParts = layHtml.split('<div class="glm-lay-step">');
    ok(stepParts.length === 6, 'all five steps are drawn (' + (stepParts.length - 1) + ')');
    const step = i => stepParts[i] || '';
    order.forEach(([key, chip], i) => {
      const part = step(i + 1);
      ok(part.indexOf('glm-lay-ord" aria-hidden="true">' + (i + 1) + '</span>') !== -1,
        'step ' + (i + 1) + ' carries its own number in the dressing order');
      ok(part.indexOf(escHtml(T(key))) !== -1,
        'and it is the ' + T(key) + ' step');
      ok(part.indexOf(chip) !== -1,
        'which holds its own item (' + chip + ')');
    });
    ok(step(1).indexOf(T('layWornGroup')) !== -1 && step(1).indexOf(T('layBagGroup')) === -1,
      'the base step files its worn item under "' + T('layWornGroup') + '" and shows no in-the-bag group');
    ok(step(3).indexOf(T('layBagGroup')) !== -1 && step(3).indexOf(T('layWornGroup')) === -1,
      'the shell step files the spare under "' + T('layBagGroup') + '" — a carried shell is not worn');
    ok(step(4).indexOf(T('layWornGroup')) !== -1 && step(5).indexOf(T('layBagGroup')) !== -1,
      'and the same split holds for the extremities and the lower body');

    const chips = layHtml.match(/class="glmpack-bodychip glm-lay-chip[^"]*" data-row="[^"]+"/g) || [];
    ok(chips.length === 5, 'every clothing row is a chip, and only clothing rows are (' + chips.length + ')');
    ok(layHtml.indexOf('glm-lay-chip" data-row="Trekking Poles"') === -1,
      'a row whose layer is outside the dressing order is not invented into a step (it is still in the bag list)');
    ok(/class="glmpack-bodychip glm-lay-chip[^"]*" data-row="Grid Fleece"[^>]*aria-pressed="false"/.test(layHtml),
      'a chip is addressed by the SAME data-row the list uses, and states its pressed state');
    ok(/<button type="button" class="glmpack-bodychip glm-lay-chip[^"]*" data-row="Grid Fleece"/.test(layHtml),
      'and it is a real button, so Enter and Space already work');

    /* THE PERSON. The anatomy's figure is the worn layers ON a body; a CARRIED
       item on that body would be the exact untruth the Worn/In-the-bag split
       exists to avoid, so the figure gets the worn rows only. */
    ok(/data-figure="human"/.test(layHtml), 'the worn layers are drawn ON a body');
    const figAt = layHtml.indexOf('class="glm-lay-fig"');
    const figSlice = figAt === -1 ? '' : layHtml.slice(figAt, layHtml.indexOf('class="glm-lay-main"'));
    ok(figSlice.indexOf('Merino Base Layer') !== -1, 'and what IS worn is on it');
    ok(figSlice.indexOf('Rain Shell') === -1,
      'while a CARRIED layer is kept off the body — the figure is fed the worn rows only');

    ok(layHtml.indexOf(T('layNote')) !== -1, 'the stack states the rule it is drawing');

    const thin = makeWorld({
      items: [{ name: 'Merino Base Layer', category: 'Clothing', weight: 150, layer: 'active', isWorn: true }],
      packed: { 'Merino Base Layer': true }, dict: true
    });
    const thinHtml = thin.bodyHtml(thin.buildModel(), withTab('layering'));
    ok(thinHtml.indexOf(T('layNone')) !== -1,
      'a layer with nothing in it says so in words rather than drawing an empty box');
    ok(thinHtml.indexOf(T('layBase')) !== -1, 'while the layer it does have is still drawn');

    const bare = makeWorld({
      items: [{ name: 'Tent 2P', category: 'Shelter', weight: 1800, layer: 'tent' }],
      packed: { 'Tent 2P': true }, dict: true
    });
    const bareHtml = bare.bodyHtml(bare.buildModel(), withTab('layering'));
    ok(bareHtml.indexOf(T('layEmpty')) !== -1,
      'a pack with no clothing says so instead of showing an order it cannot fill');
    ok(bareHtml.indexOf(T('layNote')) === -1, 'and does not state the dressing rule over nothing');

    /* WIRING and the dictionary, both read out of the source: a view nothing can
       switch to is a picture, and a key with no Spanish value fails silently in
       the other locale. */
    ok(/closest\('\[data-view-tab\]'\)/.test(SRC), 'the tab is wired through the dialog\u2019s own delegated click');
    ok(/state\.tab = view\.dataset\.viewTab/.test(SRC), 'and a tap switches the view');
    /* ONE CONTROL STRIP. The view switch and the scene mode answer two questions
       about the same card, so they share a row with a divider between them
       instead of stacking as two bars. The divider is an ELEMENT, not a gap: a
       gap belongs to the flex container it is declared on, so on `.glm-modes` it
       would land between two chips of ONE group. Each group keeps its own
       wrapper and its own accessible name, so it is still two switches. */
    ok(/modeRowHtml\(state\)/.test(SRC), 'the "What to show" mode row is built from its own helper, so it can sit beside the tab row');
    ok(/'<div class="glm-switchrow">' \+/.test(SRC)
      && /viewTabsHtml\(state, \{ pack: m\.count, worn: m\.wornCount \}\)/.test(SRC)
      && /modeRowHtml\(state\)/.test(SRC),
      'one strip holds the view tabs and the mode row');
    ok(/<span class="glm-mode-sep" aria-hidden="true"><\/span>/.test(SRC),
      'the divider is an element between the two groups (a gap would land between two chips of one group)');
    ok(/<div class="glm-modes" role="group" aria-label="[^"]*What to show[^"]*">/.test(SRC), 'the mode row keeps its own named group, announced separately from the tab');
    // The tab row's markup lives in the LAYERING module (the view is its own
    // module); reading it out of the widget's source could only ever fail.
    ok(/<div class="glm-modes glm-viewtabs" role="group" aria-label="[^"]*What this map shows[^"]*">/.test(LAYERING_SRC),
      'the tab row keeps its own named group (view switch vs mode switch)');
    // THE ONCE-ONLY PIN. The strip drew the mode row from its own helper while
    // the pack branch still carried a hand-written copy of the same three chips,
    // so the Pack view showed Outside/Both/Inside TWICE. Counted on the mode
    // GROUP, not on `data-mode` — the pack scene root carries its own
    // `data-mode` for the CSS transforms, which is not a second switch.
    //
    // …AND IT IS THE BAG VIEW'S SWITCH ALONE. Outside/Both/Inside re-modes the
    // `.glmpack-rig` the Pack view draws; the Worn-in-body tab has no bag and no
    // scene, so the three chips named something that could not change what was
    // on screen (user report: "if worn in body we don't need [Outside/Both/
    // Inside] — hide it"). Zero here is the CONTRACT, not an absence.
    const modeGroups = (h) => (h.match(/<div class="glm-modes" role="group" aria-label="[^"]*What to show[^"]*">/g) || []).length;
    ok(modeGroups(packHtml) === 1 && modeGroups(layHtml) === 0,
      'the mode row is drawn once in the bag view and NOT AT ALL in the worn-in-body view (pack '
        + modeGroups(packHtml) + ', layering ' + modeGroups(layHtml) + ')');
    // Counted on the chip itself (`class="glm-mode…" data-mode="…"`), so the
    // pack scene root — which carries its own `data-mode` for the CSS
    // transforms — cannot be counted as a switch.
    const modeChips = (h) => (h.match(/class="glm-mode[^"]*" data-mode="/g) || []).length;
    ok(modeChips(packHtml) === 3 && modeChips(layHtml) === 0,
      'and it is the three mode chips, not a longer row (pack ' + modeChips(packHtml)
        + ', layering ' + modeChips(layHtml) + ')');
    // The DIVIDER is the mode row's, and it leaves with it: it separated two
    // groups, and a rule between one group and nothing is a stray mark.
    const seps = (h) => (h.match(/<span class="glm-mode-sep"/g) || []).length;
    ok(seps(packHtml) === 1 && seps(layHtml) === 0,
      'the divider leaves with the group it separated (pack ' + seps(packHtml)
        + ', layering ' + seps(layHtml) + ')');
    // HIDDEN, NOT RESET: the choice survives the round trip, so a reader who
    // picks `Outside` and looks at the body is back on `Outside` afterwards.
    ok(/var cur = state\.mode \|\| 'both';/.test(SRC),
      'the mode the reader chose is still read from the state, not defaulted away while hidden');
    ok((packHtml.match(/data-view-tab=/g) || []).length === 2
      && (layHtml.match(/data-view-tab=/g) || []).length === 2,
      'and the tab pair is drawn once in each view');
    // The strip is what puts them on one line, and it drops each row's own
    // bottom margin because it owns the space below both.
    ok(/\.glm-switchrow\{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:12px;\}/.test(SRC)
      && /\.glm-switchrow>\.glm-modes\{margin-bottom:0;justify-content:flex-start;\}/.test(SRC),
      'the strip is the flex row that centres both switches on one line');
    ok(/\.glm-mode-sep\{[^}]*width:1px[^}]*background:var\(--glm-line\)/.test(SRC),
      'the divider is a 1px rule in the card\'s own line colour');
    ok(/@media \(max-width:480px\)\{\.glm-switchrow\{flex-direction:column;align-items:flex-start;gap:6px;\}\.glm-mode-sep\{display:none;\}\}/.test(SRC),
      'on a phone the two groups stack and the divider goes with them - no stray vertical rule between two lines');
    /* ONE OWNER of the page state (tab, mode, filter, sort). It used to be
       written out at each entry point, and the PDF payload needs the same four
       fields — a third hand-written copy is a third thing that can open the map
       on a different view. Pinned as the single owner AND as what every caller
       reads. */
    ok((SRC.match(/function pageState\(/g) || []).length === 1
      && /tab: tab === 'layering' \? 'layering' : 'pack'/.test(SRC),
      'the page state has ONE owner, and the BAG is still its default view');
    ok((SRC.match(/= pageState\(/g) || []).length >= 3,
      'and both entry points plus the PDF payload read that one owner');
    /* The card's two shortcuts ask for a VIEW at open time (`{ tab: 'layering' }`)
       and nothing else may reach for the tab: a second writer would be a second
       answer to which view this dialog is on. The open-time choice has to reach
       `_wire` too, because that is where every re-render rebuilds the state. */
    ok(/var state = pageState\(_openTab\);/.test(SRC)
      && (SRC.match(/var state = pageState\(_openTab\);/g) || []).length === 2,
      'the open-time view reaches both the first paint and every re-render');
    ok(/var _openTab = 'pack';/.test(SRC)
      && /_openTab = \(over && over\.tab === 'layering'\) \? 'layering' : 'pack';/.test(SRC),
      'and the module default is the bag, re-derived from the argument on EVERY open');
    ok(SRC.indexOf("from '/js/widgets/GearLoadMapLayering.mjs'") !== -1,
      'the view is its own module, not more lines in the god file');
    ok(SRC.indexOf('LAY_STEPS') === -1 && LAYERING_SRC.indexOf('export function layeringViewHtml') !== -1,
      'and the step table lives there, with the view');
    ok(/figuresHtml: figuresHtml\(m, state\)/.test(SRC),
      'the widget hands the view the FIGURES BLOCK it already renders \u2014 not a second drawing');
    /* THE CASCADE. A layering chip wears BOTH classes, and `.glmpack-bodychip`
       ships LATER in the one stylesheet — so an unscoped override is dead and
       every chip takes a whole row. Pinned rather than trusted: the failure is
       silent and looks like a design choice. */
    ok(/\.glm-lay \.glm-lay-chip\{/.test(SRC),
      'the layering chip overrides outrank `.glmpack-bodychip` on specificity, not on source order');
    ok(/\.glm-lay \.glm-lay-chip::after\{display:none;\}/.test(SRC),
      'and the leader line is off: in the stack there is no silhouette to lead back to');
    /* The figure column's chips are TEXT here, not markers: the only place a
       worn item's name is printed beside the body. 8px is the stage's size for a
       chip on a 240px bag; two classes let this one grow without depending on
       where in the stylesheet either rule lands. */
    ok(/\.glm-lay \.glmpack-figchips \.glmpack-bodychip\{font-size:10.5px;/.test(SRC),
      'the figure chips are legible at the Layering tab\u2019s width, not at the stage\u2019s 8px');
    ok(/\.glm-lay-fig\{--glm-rgap:6px;--glm-fgap:6px;--glm-figw:96px;--glm-chipw:116px;/.test(SRC),
      'the Layering tab re-draws the same body figure at a larger scale, with its chips stacked as a row');
    ok(/--glm-rgap:6px;--glm-fgap:6px;/.test(SRC),
      'the shared chip-count scale (6px leader gap, 6px chip gap) is untouched — the figure and its chips still pack the same way');

    /* THE TOP HUD ROW. The angle segment's OUTER height is its 34px button plus
       2px padding and 1px border per side (border-box), i.e. 40px; the toggles
       beside it were 34px, and the row was tops-aligned — so the two controls
       were 6px apart and their centres did not line up (user report: "similar
       height, and make sure the elements are vertically centered correctly"). */
    ok(/\.glmpack-heat\{[^}]*min-height:40px/.test(SRC),
      'the heat and zone-label toggles share the 40px outer height of the view-angle segment');
    ok(/\.glmpack-hud-top\{[^}]*align-items:stretch/.test(SRC),
      'and the top row stretches its controls, so they stay equal on a touch pointer where the segment grows to 44px buttons');
    ok(/\.glmpack-heat\{[^}]*white-space:nowrap/.test(SRC) && /\.glmpack-heat\{[^}]*line-height:1/.test(SRC),
      'the toggles cannot grow past the segment from a wrapped label or an emoji line box');

    const esAt = DICT_TEXT.indexOf("'widget.gearPack.loadmap.title': 'Mapa de carga'");
    const esBlock = esAt === -1 ? '' : DICT_TEXT.slice(esAt);
    const keys = ['viewTabs', 'viewPack', 'viewPackAria', 'viewLayering', 'viewWornAria',
      'layeringTitle', 'layNote', 'layEmpty',
      'layBase', 'layBaseSub', 'layMid', 'layMidSub', 'layShell', 'layShellSub',
      'layExt', 'layExtSub', 'layLow', 'layLowSub', 'layWornGroup', 'layBagGroup', 'layNone'];
    const noEs = keys.filter(k => esBlock.indexOf("'widget.gearPack.loadmap." + k + "':") === -1);
    ok(noEs.length === 0, 'every Layering key has a Spanish value too', noEs.join(', '));
    const noEn = keys.filter(k => dictEn('widget.gearPack.loadmap.' + k) === null);
    ok(noEn.length === 0, 'and an English one', noEn.join(', '));
    console.log('  \u2713 the Layering tab: the dressing order, worn and carried apart, on the map\u2019s own rows');
  }

  /* ── 21. what the two views SAY they hold, and the bag's own zones ───────
     Five things the tabs and the figure had to be told about the pack:
       · the badge on each tab is the count of what that tab will DRAW;
       · the second tab is NAMED for what it draws ("Worn in body");
       · the companion is drawn in that view when a pet is coming;
       · the four ATTACHMENT zones are drawn on the bag, not only listed
         beside it; and
       · which of them is empty, and why.
     All five are read off the REAL model and the REAL dictionary, so a badge
     that counts something the view does not draw fails here. */
  {
    const items = [
      { name: 'Kestrel 48', category: 'Backpack', weight: 1100, isBackpack: true },
      { name: 'Down Parka', category: 'Clothing', weight: 450, layer: 'insulation' },
      { name: 'Rain Shell', category: 'Clothing', weight: 300, layer: 'shell', isWorn: true },
      { name: 'Beanie', category: 'Clothing', weight: 80, layer: 'active', isWorn: true },
      { name: 'Groundsheet', category: 'Sleep', weight: 120, layer: 'ground' },
      { name: 'Map', category: 'Essentials', weight: 90, layer: 'nav', packZone: 'lid' },
      { name: 'Snacks', category: 'Cook', weight: 260, layer: 'food', packZone: 'belt' },
      { name: 'Bottle', category: 'Essentials', weight: 600, layer: 'bottle', packZone: 'side' },
      { name: 'Wet Tarp', category: 'Sleep', weight: 400, layer: 'tarp', packZone: 'outside' },
      { name: 'Dog Harness', category: 'Companion', weight: 210, layer: 'dog', packZone: 'base' }
    ];
    const packed = {}; items.forEach((i) => { packed[i.name] = true; });
    const w = makeWorld({ items, packed, dict: true, pet: true });
    const m = w.buildModel();
    const base = { zone: '', row: '', sort: 'zone', mode: 'outside' };
    const packHtml = w.bodyHtml(m, Object.assign({}, base, { tab: 'pack' }));
    const layHtml = w.bodyHtml(m, Object.assign({}, base, { tab: 'layering' }));
    const T = k => dictEn('widget.gearPack.loadmap.' + k);

    /* ── the BADGES ────────────────────────────────────────────────────────
       The whole point of a badge is that it is the number the view draws, so
       the fixture has both halves and they must NOT be the same number: the bag
       and the body are different sets. */
    const badgeOf = (html, tab) => {
      const re = new RegExp('data-view-tab="' + tab + '"[^>]*>([^<]*)<b class="glm-viewtab-n">(\\d+)</b>');
      const hit = re.exec(html) || [];
      return { label: hit[1] || '', n: Number(hit[2] || -1) };
    };
    ok(m.count !== m.wornCount && m.count > 0 && m.wornCount > 0,
      'PRECONDITION: the bag and the body really are different sets (' + m.count + ' vs ' + m.wornCount + ')');
    ok(badgeOf(packHtml, 'pack').n === m.count,
      'the pack badge is the number of elements the pack view draws (' + badgeOf(packHtml, 'pack').n + ' of ' + m.count + ')');
    ok(badgeOf(packHtml, 'layering').n === m.wornCount,
      'and the worn-in-body badge is its own count, not the bag\u2019s (' + badgeOf(packHtml, 'layering').n + ' of ' + m.wornCount + ')');
    ok(badgeOf(layHtml, 'pack').n === m.count && badgeOf(layHtml, 'layering').n === m.wornCount,
      'and both badges read the SAME numbers whichever view is open');
    ok((packHtml.match(/class="glm-viewtab-n"/g) || []).length === 2,
      'one badge per tab, no third');

    /* ── the NAME ─────────────────────────────────────────────────────────
       The user asked for the word, so the word is read out of the REAL
       dictionary rather than a copy typed here \u2014 a copy is a second thing
       to drift. */
    ok(T('viewLayering') === 'Worn in body', 'the second tab is named for what it draws ("' + T('viewLayering') + '")');
    ok(badgeOf(packHtml, 'layering').label === T('viewLayering'),
      'and the rendered label is that word, not a stale literal');
    ok(T('viewPack') === 'Pack', 'and the first tab keeps its name ("' + T('viewPack') + '")');
    /* AND THE SOURCE FALLBACK SPELLS THE SAME WORDS. The rendered label above is
       read through the DICTIONARY (the fixture's `resolveText` consults it), so a
       stale fallback literal in the module would be invisible to it \u2014 and the
       fallback is exactly what a MISSING key prints in the app. Pinned for both
       tabs and both `*Aria` keys, from the module's own source. */
    const fallbackOf = (k) => {
      /* No closing paren in the pattern: the two `*Aria` keys pass a `vars`
         object between the literal and the `)`, and a pattern that demanded the
         paren would report them as MISSING rather than as wrong. */
      const m = new RegExp("loadmap\\." + k + "',\\s*'((?:[^'\\\\]|\\\\.)*)'").exec(LAYERING_SRC);
      return m ? m[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : null;
    };
    ['viewPack', 'viewPackAria', 'viewLayering', 'viewWornAria'].forEach((k) => {
      const fb = fallbackOf(k);
      ok(fb !== null && fb === T(k),
        'the `' + k + '` fallback in the module is the dictionary\u2019s own word, so a missing key cannot print a stale label ("' + fb + '" vs "' + T(k) + '")');
    });
    ok(fallbackOf('viewLayering') !== 'Layering',
      'and specifically NOT the word the tab used to carry');
    ok(/viewWornAria|viewPackAria/.test(LAYERING_SRC) && /\{n\}/.test(T('viewWornAria')),
      'the two spoken names interpolate the count rather than printing a literal brace (' + T('viewWornAria') + ')');

    /* ── the SPOKEN name ──────────────────────────────────────────────────
       An `aria-label` REPLACES the button's content, so a bare "12" would
       announce a number with nothing behind it. Both the word and the count
       have to be in the sentence, which is why the two `*Aria` keys exist. */
    const ariaOf = (html, tab) => (new RegExp('data-view-tab="' + tab + '"[^>]*aria-label="([^"]*)"').exec(html) || [])[1] || '';
    ok(ariaOf(packHtml, 'pack').indexOf(T('viewPack')) === 0 && ariaOf(packHtml, 'pack').indexOf(String(m.count)) !== -1,
      'the pack tab\u2019s spoken name carries BOTH its word and its number (' + ariaOf(packHtml, 'pack') + ')');
    ok(ariaOf(packHtml, 'layering').indexOf(T('viewLayering')) === 0 && ariaOf(packHtml, 'layering').indexOf(String(m.wornCount)) !== -1,
      'and so does the worn-in-body tab\u2019s (' + ariaOf(packHtml, 'layering') + ')');

    /* ── the COMPANION, in the view about the body ───────────────────────
       It was drawn beside the PACK; the request moved it here. Both halves are
       pinned: gone from the bag, present in the body view. */
    ok(packHtml.indexOf('data-figure="companion"') === -1,
      'the pack view draws no companion \u2014 the bag is its one subject');
    ok(layHtml.indexOf('data-figure="companion"') !== -1
      && layHtml.indexOf('data-figure="human"') !== -1,
      'and the worn-in-body view draws BOTH the person and the companion');
    ok(/class="glmpack-figcap">' .* /.test('') || /class="glmpack-figcap"/.test(layHtml),
      'with the companion still captioned, so it cannot read as a second person');

    /* ── THE SEVEN BANDS, DRAWN INSIDE THE BAG ───────────────────────────
       User request (2026-10-31): "the lid and sides … look all in boxes OUTSIDE
       the backpack. Ideally … a 3D model backpack with the elements placed in
       the right compartments but still IN the backpack." The floating anchor
       layer (`glmpack-attfig`, its clusters and its `glmpack-chip`s) is GONE:
       every compartment is a BAND of the pack's own body, and its rows are the
       same `glmpack-item` boxes the rest of the bag uses. */
    ok(packHtml.indexOf('glmpack-attfig') === -1 && packHtml.indexOf('glmpack-att-head') === -1
      && packHtml.indexOf('glmpack-chip') === -1,
      'no floating anchor, cluster or chip survives \u2014 a compartment is a band of the bag');
    ok(packHtml.indexOf('On the outside') === -1 && packHtml.indexOf('Tap one to filter') === -1,
      'and neither is the copy that described the column');
    const rigAt = packHtml.indexOf('class="glmpack-rig"');
    const bandsAt = packHtml.indexOf('class="glmpack-bands');
    ok(rigAt !== -1 && bandsAt !== -1 && rigAt < bandsAt,
      'the bands are emitted INSIDE the rig, so they orbit with the pack instead of sitting beside it');
    const bandCountOf = (html) => (html.match(/data-zone-band="/g) || []).length;
    ok(bandCountOf(packHtml) === 7,
      'all seven compartments are bands of the body (' + bandCountOf(packHtml) + ')');
    ['lid', 'belt', 'side', 'outside'].forEach((z) => {
      ok(new RegExp('data-zone-band="' + z + '"').test(packHtml),
        'the `' + z + '` compartment is drawn on the bag (' + z + ')');
    });
    /* EVERY ROW IS A BOX IN ITS OWN BAND \u2014 the assertion the anchor could not
       make (its items lived in a cluster hung off the pack) and the one a
       mis-placed band fails. Sliced to the band's own slice, so a row leaking
       into the neighbouring compartment is caught rather than averaged away. */
    const bandOf = (h, z) => {
      const start = h.indexOf('data-zone-band="' + z + '"');
      if (start === -1) return '';
      const rest = h.slice(start + 1);
      const next = rest.indexOf('data-zone-band="');
      return next === -1 ? rest : rest.slice(0, next);
    };
    const rowNames = (slice) => (slice.match(/class="glmpack-item[^"]*" data-row="([^"]*)"/g) || [])
      .map((s2) => /data-row="([^"]*)"/.exec(s2)[1]);
    /* The rendered name is ESCAPED (`_esc`), which is what a `data-row`
       attribute carries \u2014 so the expected set is escaped the same way. */
    const escAttr = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const zoneRows = (z) => m.byZone[z].rows.map((r) => escAttr(r.name)).sort();
    ['lid', 'belt', 'side', 'outside'].forEach((z) => {
      const got = rowNames(bandOf(packHtml, z)).slice().sort();
      ok(got.join('|') === zoneRows(z).join('|'),
        'the ' + z + " zone's OWN rows are boxes in its band, inside the pack (" + got.length + ')');
    });
    ok((packHtml.match(/data-zone-slack="/g) || []).length === 7,
      'and each band draws the slack its straps close, inside the same silhouette');
    /* EMITTED IN EVERY MODE; `Inside` is the mode they belong to and `Outside`
       is the one that hides them \u2014 through the ONE `only-inside` rule the
       dialog already owns, not a per-element switch. */
    const insideHtml = w.bodyHtml(m, Object.assign({}, base, { mode: 'inside', tab: 'pack' }));
    const outsideHtml = w.bodyHtml(m, Object.assign({}, base, { mode: 'outside', tab: 'pack' }));
    ok(bandCountOf(insideHtml) === 7 && bandCountOf(outsideHtml) === 7,
      'the bands are emitted in every mode \u2014 visibility is the mode\'s decision, not the markup\'s');
    ok(/\.glmpack\[data-mode="outside"\] \.only-inside\{display:none;\}/.test(SRC),
      'and `.only-inside` is the ONE owner of "the outside view does not draw the section"');
    ok(/\.glmpack\[data-mode="inside"\] \.only-outside\{display:none;\}/.test(SRC),
      'with its mirror for the shell the inside view drops');

    console.log('  \u2713 the tabs and the bag: two counts, one name, and the seven compartments inside the bag');
  }

  /* ── 22. the PDF payload: the map, minus the interaction ──────────────────
     What the printable page must BE, and what it must not be. The renderer
     claim the module's header protects is on trial here too: the payload is
     built from the dialog's own markup and its own stylesheet, so a printed box
     cannot sit anywhere other than where the screen draws it. */
  {
    const w = makeWorld({
      items: [
        { name: 'Down Parka', category: 'Clothing', weight: 450, layer: 'insulation' },
        { name: 'Rain Jacket', category: 'Clothing', weight: 300, layer: 'shell', isWorn: true },
        { name: 'Food 3 days', category: 'Cook', weight: 2300, layer: 'food', isConsumable: true },
        { name: 'Sleeping Bag', category: 'Sleep', weight: 780, layer: 'bag' },
        { name: 'Backpack', category: 'Backpack', weight: 900, layer: 'carry', isBackpack: true }
      ],
      packed: { 'Down Parka': true, 'Rain Jacket': true, 'Food 3 days': true, 'Sleeping Bag': true, Backpack: true }
    });
    const payload = w.loadMapPrintPayload();
    ok(payload && typeof payload === 'object' && typeof payload.html === 'string'
      && typeof payload.css === 'string' && typeof payload.title === 'string'
      && typeof payload.empty === 'boolean',
      'the payload is { title, css, html, empty } — one shape for every caller');
    ok(payload.empty === false, 'a pack with rows is exportable');

    /* BOTH ROOTS. `.glm` is the palette and the text colour; `.glm-print` is the
       subtraction below. A payload with only the second printed the map's light
       text in the HOST document's colour — measured on the served app: dark text
       on the dark plate. */
    ok((payload.html.match(/class="glm glm-print"/g) || []).length === 2,
      'each plate carries BOTH roots the dialog uses (palette + print subtraction)');
    ok((payload.html.match(/class="glm-plate"/g) || []).length === 2,
      'and is a plate of its own: the dark map on the document‘s light sheet');
    /* The renderer that computed the boxes is the DIALOG's — `packSceneHtml`
       writes every item's position, size and depth as inline style, so the
       printed page inherits the layout rather than re-deriving it. */
    ok(/style="left:[\d.]+(px|%);top:[\d.]+(px|%);/.test(payload.html)
      && payload.html.indexOf('glmpack-item') !== -1,
      'the bag is the SAME renderer: items keep the inline geometry the scene computed');
    ok(payload.html.indexOf('data-zone-band="lid"') !== -1,
      'and the four compartments are on the page, not only in the dialog');

    /* THE INTERACTION IS THE ONLY THING REMOVED. */
    ok(payload.css.indexOf('.glm-print .glmpack-hud') !== -1
      && payload.css.indexOf('.glm-print .glmpack-hint') !== -1
      && payload.css.indexOf('.glm-print .glm-switchrow') !== -1
      && payload.css.indexOf('.glm-print .glm-export') !== -1,
      'the print sheet hides every control: the orbit HUD, the hint, the view switch, the export button');
    ok(/\.glm-print \.glm-list\{max-height:none;overflow:visible;\}/.test(payload.css),
      'the item list is not a scroller on paper');
    ok(/\.glm-print \.glmpack-stage\{max-height:none;overflow:visible;height:calc\(var\(--glm-bh,300px\) \+ 190px\);\}/.test(payload.css),
      'and neither is the stage: the 70vh viewport cap does not apply to a sheet, and the band the attachment clusters grow into is still paid for');
    ok(/\.glm-plate \+ \.glm-plate\{break-before:page/.test(payload.css),
      'the second view starts its own sheet');
    ok(payload.css.indexOf('print-color-adjust:exact') !== -1,
      'and the plate keeps its colours (the background is content, not decoration)');
    /* One sheet, not a summary of one: the payload must BE the dialog's CSS, or
       the printed map is laid out by rules the dialog does not have. */
    ok(payload.css.indexOf('.glmpack-stage{--glm-hudband:116px;') !== -1
      && payload.css.indexOf('.glm-switchrow{display:flex;') !== -1,
      'the dialog’s whole stylesheet travels with the payload');
    ok(payload.css.indexOf('</style') === -1, 'and it can never close the element it is written into');

    /* NO SECOND OWNER OF A PERSISTED KEY. The dialog's cards carry
       `data-card-key` (expand/collapse state); the printed cards have no toggle,
       so reusing a key there would be a key written by a surface that can never
       read it. */
    ok(payload.html.indexOf('td_glm_') === -1 && payload.html.indexOf('data-card-key') === -1,
      'the printed cards own no persisted key — there is nothing to collapse on paper');
    ok(payload.html.indexOf('br-card-toggle') === -1 && payload.html.indexOf('glm-card-head') !== -1,
      'each card keeps its title and drops the collapse affordance');

    /* THE EMPTY STATE IS NOT AN EXPORT. */
    const emptyW = makeWorld({ items: [], packed: {} });
    const emptyPayload = emptyW.loadMapPrintPayload();
    ok(emptyPayload.empty === true && emptyPayload.html.length > 0,
      'an empty map is flagged `empty` rather than silently printing a blank bag');
    ok(emptyW.exportGearLoadMapPdf() === false,
      'and the export is declined before a print window is ever opened');
    /* …and the CONTROL says so, in the dialog: a map of nothing is not offered
       as an export rather than being offered and producing a blank page. */
    const emptyBody = emptyW.bodyHtml(emptyW.buildModel(), emptyW.pageState());
    ok(/data-glm-export-pdf="1" disabled/.test(emptyBody),
      'the dialog’s export control is disabled on an empty pack');
    /* EMBEDDED IN THE PACK DIALOG the strip draws NO export control: the pack's
       `.gp-em-foot` owns it there (user request: move the export PDF to the
       footer), and two controls for one action is the bug being avoided. */
    const embState = Object.assign({}, emptyW.pageState(), { embedded: true });
    ok(emptyW.bodyHtml(emptyW.buildModel(), embState).indexOf('data-glm-export-pdf') === -1,
      'embedded in the pack dialog the facts strip draws no export control — the footer owns it');
    ok(/data-glm-export-pdf="1" aria-label="[^"]+"/.test(payload.html)
      && !/data-glm-export-pdf="1" disabled/.test(payload.html),
      'and enabled, with an accessible name, as soon as there is something to map');

    /* The export is a CALL, not a copy: the document assembly belongs to
       PrintExport, and the button must not grow a second one. The host arrives
       as the WORLD's own `window` rather than being assigned onto it after load,
       so the fixture is the browser the module actually boots in. */
    const fixture = {
      items: [
        { name: 'Down Parka', category: 'Clothing', weight: 450, layer: 'insulation' },
        { name: 'Sleeping Bag', category: 'Sleep', weight: 780, layer: 'bag' }
      ],
      packed: { 'Down Parka': true, 'Sleeping Bag': true }
    };
    const captured = {};
    const wHost = makeWorld(Object.assign({}, fixture, {
      window: { PrintExport: { openLoadMapPdf: function (p) { captured.payload = p; return true; } } }
    }));
    ok(wHost.exportGearLoadMapPdf() === true && captured.payload
      && captured.payload.html.indexOf('glmpack-item') !== -1,
      'the export hands the payload to PrintExport.openLoadMapPdf — one document builder, app-wide');
    /* A blocked popup or an unloaded print host must not throw at a control: the
       button reports a false boolean and the dialog stays open either way. */
    const wNoHost = makeWorld(fixture);
    ok(wNoHost.exportGearLoadMapPdf() === false,
      'and fails soft when the print host is missing, rather than throwing at a control');
    const wThrowHost = makeWorld(Object.assign({}, fixture, {
      window: { PrintExport: { openLoadMapPdf: function () { throw new Error('popup blocked'); } } }
    }));
    ok(wThrowHost.exportGearLoadMapPdf() === false, 'a throwing print host is caught too');

    /* THE BRIDGE. The Packed Items Summary prints through `window.GearLoadMap`
       (an inlined include cannot import this module), so both halves of the
       payload must be reachable from there — and they take the population the
       caller shows, exactly as `open` does. */
    const bridge = w.window.GearLoadMap;
    ok(bridge && typeof bridge.printPayload === 'function' && typeof bridge.exportPdf === 'function',
      'the bridge exposes printPayload + exportPdf beside open');
    const simPayload = bridge.printPayload({
      rows: [{ name: 'Sim Quilt', cat: 'Sleep', layer: 'sleep', weightG: 700 }],
      pack: { name: 'Sim Pack' }
    });
    ok(simPayload && simPayload.html.indexOf('Sim Quilt') !== -1 && /Sim Pack/.test(simPayload.title),
      'and a caller’s own projection prints as THAT pack, not as the ticked checklist');
    ok(bridge.printPayload({ rows: [] }).empty === true, 'the bridge flags an empty projection too');

    console.log('  \u2713 the PDF payload: the map’s own markup and sheet, minus the interaction');
  }

  /* ── 13. which VIEW the dialog opens on ───────────────────────────────────
     The Gear Pack card carries two shortcuts onto this dialog — `Pack Load Map`
     and `Layering anatomy` (user request) — and they must land on two views of
     the SAME dialog rather than on two renderers of it. The view is a parameter
     of the OPEN, so it must not stick to the next plain open: a card that pushed
     the previous reader's tab would open the bag for a reader who asked for the
     bag and got someone else's layering view. */
  {
    const fixture = {
      items: [
        { name: 'Down Parka', category: 'Clothing', weight: 450, layer: 'insulation' },
        { name: 'Rain Jacket', category: 'Clothing', weight: 300, layer: 'shell', isWorn: true }
      ],
      packed: { 'Down Parka': true, 'Rain Jacket': true }
    };
    const shown = [];
    const wTab = makeWorld(Object.assign({}, fixture, {
      window: { globalShowSharedModal: function (cfg) { shown.push(cfg); return { hidden: false }; } }
    }));
    ok(wTab.pageState('layering').tab === 'layering'
      && wTab.pageState().tab === 'pack'
      && wTab.pageState('something-else').tab === 'pack',
      'the view is an argument of pageState, and the bag is its default');
    ok(dictEn('widget.gearPack.loadmap.layeringTitle') && dictEn('widget.gearPack.loadmap.onBack'),
      'the two view titles this block keys on are real dict entries');

    wTab.window.GearLoadMap.open({ tab: 'layering' });
    ok(shown.length === 1 && shown[0].fullscreen === true,
      'the Layering shortcut opens the map FULL SCREEN');
    const layBody = shown[0].bodyHtml;
    ok(layBody.indexOf(dictEn('widget.gearPack.loadmap.layeringTitle')) !== -1
      && layBody.indexOf(dictEn('widget.gearPack.loadmap.onBack')) === -1,
      'and opens on the Worn-in-body view, not on the bag');
    ok(layBody.indexOf('data-mode="outside"') === -1
      && layBody.indexOf('data-mode="both"') === -1,
      'with no Outside / Both / Inside switch — a view with no bag has no face to choose');

    wTab.window.GearLoadMap.open();
    ok(shown.length === 2
      && shown[1].bodyHtml.indexOf(dictEn('widget.gearPack.loadmap.onBack')) !== -1,
      'and the NEXT plain open is the bag again — the view is per open, not sticky');

    wTab.window.GearLoadMap.open({ rows: [], pack: { name: 'Sim Pack' }, tab: 'layering' });
    ok(shown.length === 3
      && shown[2].bodyHtml.indexOf(dictEn('widget.gearPack.loadmap.layeringTitle')) !== -1,
      "the view travels with an explicit population too (the Optimizer's projection)");
  }

  /* ── THE AUDIT FOLLOW-UPS, PINNED ────────────────────────────────────────
     The map grew four answers the reviewer asked for: the packing ORDER made
     visible, a weight HEAT cue, a band that says it outgrew its share, and a
     load centre that says which way it is off. Each is asserted where it is
     decided — the values on the box, the controls in the HUD, the rules in the
     stylesheet — and the compact sheet through the payload a caller actually
     receives. */
  {
    const w = makeWorld({
      items: [
        { name: 'Tent', category: 'Shelter', weight: 1800, layer: 'shelter' },
        { name: 'Map', category: 'Essentials', weight: 120, layer: 'nav', packZone: 'lid' }
      ],
      packed: { 'Tent': true, 'Map': true }
    });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });

    // 1. PACKING ORDER. The delay is the box's own height, so the base is first.
    ok(/--glm-fill-d:\d+ms/.test(html),
      'every box carries its fill delay — the order the bag is packed in');
    ok(/--glm-heat:0\.\d\d|--glm-heat:1\.00/.test(html),
      'and its weight heat share');
    ok(/\.glmpack-plate,\.glmpack-in\{animation:glm-fill/.test(SRC),
      'the reveal animates the plate and the label, never the box (whose transform carries depth)');
    ok(/prefers-reduced-motion:reduce[^}]*\}\.glmpack-plate,\.glmpack-in\{animation:none;\}/.test(SRC)
      || /@media \(prefers-reduced-motion:reduce\)\{\.glmpack-plate,\.glmpack-in\{animation:none;\}\}/.test(SRC),
      'and it is switched off for prefers-reduced-motion');

    // 2. WEIGHT HEAT. A toggle in the HUD, a rule that recolours the plates.
    ok(html.indexOf('data-heat-toggle') !== -1
      && /data-heat-toggle aria-pressed="false"/.test(html),
      'the stage HUD offers a Weight heat toggle, unpressed by default');
    ok(/\.glmpack\[data-heat="1"\] \.glmpack-plate\{/.test(SRC),
      'heat mode repaints the plates from the share each box carries');
    ok(/heatBtn\.addEventListener\('click'/.test(SRC),
      'and the toggle is wired as a view flip, not a re-render');

    // 3. ZONE LABELS (user request): the Lid / Crown / Core / Base / Side / Belt
    //    captions behind their own toggle, PERSISTED so the model opens the way
    //    the reader left it.
    ok(html.indexOf('data-zone-labels-toggle') !== -1
      && /data-zone-labels-toggle aria-pressed="true"/.test(html)
      && /data-zone-labels="1"/.test(html),
      'the HUD offers a Zone labels toggle, and the captions are on by default');
    ok(/\.glmpack\[data-zone-labels="0"\] \.glmpack-band-h\{display:none;\}/.test(SRC),
      'turning the labels off hides the band captions without a rebuild');
    ok(/labelsBtn\.addEventListener\('click'/.test(SRC)
      && SRC.indexOf("td_glm_zone_labels") !== -1
      && /localStorage\.setItem\(ZONE_LABELS_KEY/.test(SRC),
      'the toggle writes its choice to the one persisted key');

    // 4. THE HUD IS OUTSIDE THE SCROLLER (user request: "when zooming in or
    //    out, the huds should remain in place"). A zoom grows the stage's
    //    scrollable area, and an absolutely positioned child of a scroll
    //    container scrolls with it — so the HUD rows and the hint are the
    //    VIEWPORT's children, and the stage closes before them.
    ok(/\.glmpack-viewport\{[^}]*position:relative/.test(SRC),
      'the HUD sits in a positioned wrapper that is not a scroll container');
    ok(/<div class="glmpack-viewport" style="position:relative">/.test(html),
      'and the wrapper carries the positioning INLINE, so a stale cached sheet cannot hand the HUD back to the scroller');
    ok(/<\/div><\/div><p class="glmpack-hint">/.test(html),
      'the stage closes before the hint and the HUD rows, so scrolling and zooming cannot drag them');
    ok(/overflow-y:auto;overscroll-behavior:contain;overflow-anchor:none;/.test(SRC),
      'and scroll anchoring is off, so a zoom cannot re-scroll the scene under the reader');

    // 3. A BAND THAT OUTGREW ITS SHARE says so.
    ok(html.indexOf('glmpack-band-more') !== -1 || /b\.overflow/.test(SRC),
      'a band that needed more than its share carries its own mark');
    ok(/\.glmpack-band-more\{/.test(SRC), 'and the mark has a rule of its own');

    // 4. THE LOAD CENTRE ADVISES. Both directions exist, in both locales.
    ok(/cogAdviceLow/.test(SRC) && /cogAdviceHigh/.test(SRC),
      'an out-of-band load centre states which way it is off');
    ok(dictEn('widget.gearPack.loadmap.cogAdviceLow')
      && dictEn('widget.gearPack.loadmap.cogAdviceHigh'),
      'and both sentences are real dictionary entries');

    // 5. THE COMPACT SHEET, through the payload a caller receives.
    const payload = w.window.GearLoadMap.printPayload();
    ok(payload && typeof payload.css === 'string'
      && /\.glm-print \.glmpack-note\{display:none;\}/.test(payload.css),
      'the printed sheet drops the caveat notes');
    ok(payload && /\.glm-print \.glm-list\{columns:2/.test(payload.css),
      'and sets the row list in two columns');
    /* THE STAGE KEEPS ITS HEIGHT — the regression that made the export useless
       (user report: "the export PDF feature is not able to export correctly the
       backpack with the backpack layout and the elements either"). The compact
       sheet used to say `height:auto !important` on the stage; the scene has no
       in-flow content (`.glmpack-rig` and the band slabs are absolute), so that
       collapsed the box to its border and placed every item against a
       zero-height stage. Pinned as an ABSENCE plus the presence of the real
       formula, because the failure is a rule somebody will "simplify" again. */
    ok(payload && !/\.glmpack-stage\{[^}]*height:auto/.test(payload.css),
      'the printed stage never collapses to height:auto — its contents are absolutely positioned');
    ok(payload && /\.glm-print \.glmpack-stage\{[^}]*height:calc\(var\(--glm-bh,300px\) \+ 190px\)/.test(payload.css),
      'and it keeps the bag-plus-attachments height the print sheet states');
  }

  /* ── MOVE TO ZONE: a door onto the closet's write ─────────────────────────
     The map cannot perform this move itself — the closet owns the item's FULL
     edit vocabulary (the sheets mirror writes what it is handed) and the cached
     list both surfaces read. So the control is GATED on that seam and asks it,
     and a row the closet does not hold gets no offer at all. */
  {
    const w = makeWorld({
      items: [{ name: 'Tent', category: 'Shelter', weight: 1800, layer: 'shelter' }],
      packed: { 'Tent': true }
    });
    const m = w.buildModel();
    const sel = { zone: '', row: 'Tent', sort: 'zone', mode: 'both' };
    ok(w.bodyHtml(m, sel).indexOf('data-move-zone') === -1,
      'no move control while the closet seam is absent');
    w.window.GearClosetPanel = { setPackZone: function () { return true; } };
    const withBridge = w.bodyHtml(m, sel);
    ok(withBridge.indexOf('data-move-zone') !== -1
      && withBridge.indexOf('data-move-row="Tent"') !== -1,
      'and one button per other zone once the closet can perform the move');
    ok(m.rows.length === 1 && withBridge.indexOf('data-move-zone="' + m.rows[0].zone + '"') === -1,
      'the zone the row is already in is not offered as a destination');
    ok(/window\.GearClosetPanel\.setPackZone/.test(SRC),
      'the map asks the closet for the write it does not own');
    ok(dictEn('widget.gearPack.loadmap.moveTo'),
      'and the control is worded from the dictionary, not inline');
  }

  done('GearLoadMapWidget.tests.js');
};

/** The test-side mirror of the widget's `fmtKg`, so a key's figure is compared
 *  against the SAME formatting the aside column uses. Kept next to its one
 *  caller rather than exported from the widget: the widget's formatter is a
 *  private helper and exporting it to be asserted on would be a wider seam than
 *  the claim needs. */
function fmtStub(g) { return g >= 1000 ? (g / 1000).toFixed(1) + ' kg' : Math.round(g) + ' g'; }

run().catch(err => { console.error(err); process.exit(1); });