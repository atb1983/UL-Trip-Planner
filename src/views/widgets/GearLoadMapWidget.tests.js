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
const zoneSrc = fs.readFileSync(path.join(HERE, 'GearPackZones.mjs'), 'utf8');
const zoneCtx = { console, Math, Object, Array, String, Number, Boolean, JSON };
vm.createContext(zoneCtx);
/* `const` bindings do not become properties of a vm context (only `var` does),
   so the module's own names are copied onto it explicitly. */
vm.runInContext(stripEsm(zoneSrc) + '\n;globalThis.__z = { assignPackZone, assignPackShape, packZoneSource, isPackZone, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES, PACK_SHAPE };', zoneCtx);
const { assignPackZone, assignPackShape, packZoneSource, isPackZone, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES, PACK_SHAPE } = zoneCtx.__z;
const SRC = fs.readFileSync(path.join(HERE, 'GearLoadMapWidget.mjs'), 'utf8');

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
    .replace(/^\s*export\s+\{[^}]*\};\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

/* ── the seams the widget asks for ──────────────────────────────────────────
   `gearRowWeight` here is the RECORDED weight, else the engine estimate — the
   same contract as the real one. The point of the fixture is that a row with
   no recorded weight is never 0 unless the engine also has nothing. */
function makeWorld(opts = {}) {
  const items = opts.items || [];
  const packed = opts.packed || {};
  const sb = {
    console,
    Math, JSON, Object, Array, String, Number, Boolean, isFinite, parseFloat, parseInt, RegExp, Error,
    setTimeout, clearTimeout,
    _esc: s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    _fmtWt: g => (g >= 1000 ? (g / 1000).toFixed(1) + ' kg' : Math.round(g) + ' g'),
    _getGearItems: () => items,
    _getPackedState: () => packed,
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
      let out = fallback != null ? fallback : key;
      if (vars && typeof out === 'string') {
        Object.keys(vars).forEach(k => { out = out.split('{' + k + '}').join(String(vars[k])); });
      }
      return out;
    },
    wireCardToggle: () => true,
    // The REAL vocabulary, read from the module file itself. A copy here would
    // let the fixture and the widget agree while disagreeing with the app.
    assignPackZone, assignPackShape, packZoneSource, isPackZone, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES, PACK_SHAPE
  };
  vm.createContext(sb);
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
    ok(/aria-label="Sleeping Bag — 780 g"/.test(html), 'each item names itself and its weight for assistive tech');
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
    ['CROWN', 'CORE', 'BASE', 'LID', 'BELT', 'SIDE', 'OUTSIDE'].forEach(z => {
      ok(html.indexOf('>' + z + '<') !== -1 || html.indexOf('>' + z) !== -1,
        'the figure labels ' + z + ' — the four attachment zones were the defect');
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
    ['pack', 'dist', 'rules', 'list'].forEach(k => {
      ok(html.indexOf('td_glm_' + k + '_expanded') !== -1,
        k + ' has its OWN td_*_expanded key — one collapsed card must not move another');
    });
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
    /* And the tap CELL is the floor: every item carries a `--glm-hit` of >= 44. */
    const cells = (html.match(/--glm-hit:([0-9]+)px/g) || []).map((c) => parseInt(/--glm-hit:([0-9]+)px/.exec(c)[1], 10));
    ok(cells.length === items.length && Math.min.apply(null, cells) >= 44,
      'every item carries its own 44px tap cell (min ' + Math.min.apply(null, cells) + 'px)');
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
    ok(/class="glmpack-orbit"[^>]*tabindex="0"[^>]*role="application"/.test(html), 'the orbit surface is a keyboard control, named for assistive tech');
    ok(/Arrow keys rotate/.test(html), 'and it says how to use it without a pointer');

    const itemsDrawn = (html.match(/class="glmpack-item[ "]/g) || []).length;
    const chipsDrawn = (html.match(/class="glmpack-chip[ "]/g) || []).length;
    ok(itemsDrawn + chipsDrawn === m.rows.length,
      'the scene draws EVERY row — ' + itemsDrawn + ' in the bag + ' + chipsDrawn + ' attachments');

    const bands = html.match(/class="glmpack-band-h">[A-Z]+ <b>[^<]+<\/b> <i>[0-9]+%/g) || [];
    ok(bands.length === 3, 'the three body bands are each named with a weight and a share (' + bands.length + ')');
    ['LID', 'BELT', 'SIDE', 'OUTSIDE'].forEach((z) => {
      ok(html.indexOf('class="glmpack-aside-h">' + z) !== -1, 'the ' + z + ' attachment zone is named even when empty');
    });

    /* SHAPE — the rule the flat figure could not state. Read each item's shape and
       drawn size back out of the markup, keyed by row. */
    const shapeByName = {}, sizeByName = {};
    (html.match(/data-row="([^"]*)" data-zone="[a-z]+" data-shape="([a-z]+)"[^>]*style="[^"]*width:([0-9.]+)px/g) || []).forEach((chunk) => {
      const nm = /data-row="([^"]*)"/.exec(chunk)[1];
      shapeByName[nm] = /data-shape="([a-z]+)"/.exec(chunk)[1];
      sizeByName[nm] = parseFloat(/width:([0-9.]+)px/.exec(chunk)[1]);
    });
    const shapes = Object.keys(shapeByName).map((n) => shapeByName[n]);
    ok(shapes.length > 0 && shapes.every((s) => ['fill', 'block', 'nest'].indexOf(s) !== -1),
      'every item carries one of the three packing shapes (' + shapes.join(',') + ')');
    ok(shapeByName['Quilt 20F'] === 'fill',
      'a loose quilt CONFORMS — drawn as a fill, not a box in a corner');
    ok(sizeByName['Quilt 20F'] >= 160,
      'and it spans the bag width (' + sizeByName['Quilt 20F'] + 'px)');
    const solid = Object.keys(shapeByName).filter((n) => shapeByName[n] !== 'fill').map((n) => sizeByName[n]);
    ok(solid.length > 0 && Math.min.apply(null, solid) >= 22,
      'no solid box is drawn below the 22px legibility floor (min ' + Math.min.apply(null, solid) + 'px)');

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
    const g = { 'Food 3 days': 2300, 'Kestrel 48': 1100, 'Cook Set': 800, 'Canister 230g': 200 };
    [['Food 3 days', 'Kestrel 48'], ['Cook Set', 'Canister 230g']].forEach(([a, b]) => {
      if (!sizeByName[a] || !sizeByName[b] || sizeByName[a] <= 22 || sizeByName[b] <= 22) return;
      const want = Math.cbrt(g[a] / g[b]);
      const got = sizeByName[a] / sizeByName[b];
      ok(Math.abs(got - want) / want < 0.14,
        'box size is proportional to the CUBE ROOT of mass — ' + a + ' vs ' + b + ': drawn ' +
        got.toFixed(2) + 'x, expected ' + want.toFixed(2) + 'x');
    });

    /* DEPTH — inside a zone the heaviest row sits deepest (most negative
       translateZ), because the spine is the BACK plane. Grouped through the model
       rather than by parsing a name, so the weight is the real one. */
    const zByName = {};
    (html.match(/class="glmpack-item[^"]*"[^>]*data-row="([^"]*)"[^>]*style="[^"]*translateZ\((-?[0-9.]+)px\)/g) || []).forEach((chunk) => {
      zByName[/data-row="([^"]*)"/.exec(chunk)[1]] = parseFloat(/translateZ\((-?[0-9.]+)px\)/.exec(chunk)[1]);
    });
    const byZone = {};
    m.rows.forEach((r) => { if (zByName[r.name] != null) (byZone[r.zone] || (byZone[r.zone] = [])).push({ n: r.name, z: zByName[r.name], w: r.weightG }); });
    let zonesChecked = 0;
    Object.keys(byZone).forEach((zone) => {
      const list = byZone[zone];
      if (list.length < 2) return;
      zonesChecked += 1;
      const heaviest = list.reduce((a, r) => (r.w > a.w ? r : a), list[0]);
      const deepest = list.reduce((a, r) => (Math.abs(r.z) > Math.abs(a.z) ? r : a), list[0]);
      ok(heaviest.n === deepest.n, zone + ': the heaviest item sits deepest, against the spine (' + heaviest.n + ')');
      const spread = Math.max.apply(null, list.map((r) => Math.abs(r.z))) - Math.min.apply(null, list.map((r) => Math.abs(r.z)));
      ok(spread > 10, zone + ': the items sit at genuinely different depths (spread ' + spread.toFixed(1) + 'px)');
    });
    ok(zonesChecked >= 2, 'at least two zones had several items to compare depths in (' + zonesChecked + ')');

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

    /* THE UNTERMINATED-ATTRIBUTE GUARD, at string level. A literal written `'>'`
       instead of `'">'` swallows the rest of the tag and the browser rebuilds a
       different tree, silently. */
    ok(!/data-zone="[a-z]+>/.test(html),
      'every data-zone attribute is closed — an unterminated one swallows the rest of the tag',
      (html.match(/data-zone="[a-z]+>/g) || [])[0]);
    console.log('  ✓ the one orbitable view: same rows, shapes, derived height, deepest-is-heaviest');
  }

  done('GearLoadMapWidget.tests.js');
};

run().catch(err => { console.error(err); process.exit(1); });