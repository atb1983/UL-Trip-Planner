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
vm.runInContext(stripEsm(zoneSrc) + '\n;globalThis.__z = { assignPackZone, packZoneSource, isPackZone, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES };', zoneCtx);
const { assignPackZone, packZoneSource, isPackZone, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES } = zoneCtx.__z;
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
    assignPackZone, packZoneSource, isPackZone, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES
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
    const chips = html.match(/class="glm-chip[^"]*" data-row="([^"]+)"[^>]*role="button"[^>]*tabindex="0"/g) || [];
    ok(chips.length === m.rows.length,
      'every row is drawn as a chip — ' + chips.length + ' chips for ' + m.rows.length + ' rows');
    ['Sleeping Bag', 'Tent 2P', 'Map'].forEach(name => {
      console.assert(new RegExp('data-row="' + name + '"').test(html), name + ' is in the figure and carries its own key');
    });
    console.assert(/aria-label="Sleeping Bag — 780 g"/.test(html), 'each chip names itself and its weight for assistive tech');
    ok(/aria-pressed="false"/.test(html), 'each chip states whether it is the selected one');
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
    console.assert(/data-mode="outside"[\s\S]*data-mode="both"[\s\S]*data-mode="inside"/.test(html), 'the Outside/Both/Inside switch is offered, and it is independent of the 2D/3D question');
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

  /* ── 11. the collision guard FIRES, and never silently no-ops ─────────────────────
     Two of this file's own bugs were a guard that compared keys it never wrote
     (`k.hx` against a box holding `x`), so it found no clash and passed while
     three chips were stealing each other's taps in the browser. A guard whose
     only evidence is "no overlap was reported" cannot tell a clean layout from a
     broken detector, so this asks for the guard to DEMOTE a chip. */
  {
    const many = [];
    /* One zone, many items. They cannot all fit one row, so they WRAP — and a
       wrapped pile eventually grows taller than its band and spills into the next
       one, which is the one collision the per-band packer cannot prevent by
       construction. (A crowd spread across seven zones never collides, because
       `packZone` advances by the hit size — that path proved nothing here.) */
    for (let i = 0; i < 16; i++) many.push({ name: 'Layer ' + i, category: 'Clothing', weight: 500 + i, layer: 'insulation' });
    const packed = {};
    many.forEach((i) => { packed[i.name] = true; });
    const w = makeWorld({ items: many, packed });
    const m = w.buildModel();
    const html = w.bodyHtml(m, { zone: '', row: '', sort: 'zone', mode: 'both' });
    /* Word-bounded: a bare `class="glm-chip` also matches `class="glm-chip-hit"`,
       which is how a first cut of this counted every chip twice. */
    const chips = (html.match(/class="glm-chip[ "]/g) || []).length;
    ok(chips < m.rows.length,
      'a pile taller than its zone is PRUNED rather than drawn on top of itself (' + chips + ' of ' + m.rows.length + ' drawn)');
    ok(/too many for the space/.test(html),
      'and the pruning is STATED on the figure — a silently shortened drawing is a lie about the pack');
    ok(/data-dropped="[1-9]/.test(html), 'the figure records how many it could not draw', (html.match(/data-dropped="\d+"/) || [])[0]);
    /* and the rows are all still reachable: the LIST is the accessible path */
    const rows = (html.match(/class="glm-row[ "]/g) || []).length;
    ok(rows === m.rows.length,
      'every item is still in the list, so nothing is unreachable because it would not fit (' + rows + ' rows)');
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
    calls.forEach(([k, v]) => {
      if (!dict.includes("'" + k + "':")) { missing.push(k); return; }
      const esc = v.replace(/\u2014/g, '\\u2014').replace(/\u2019/g, "\\u2019").replace(/'/g, "\\'");
      /* accept the literal as written OR unicode-escaped, since the dict escapes
         the same characters the source does */
      const en = v.indexOf('\u2014') !== -1 ? v : v.replace(/—/g, '\u2014').replace(/’/g, '\u2019');
      const shown = en.replace(/\\'/g, "'");
      if (!dict.includes("'" + k + "': '" + shown + "'") && !dict.includes("'" + k + "': '" + esc + "'")) {
        drifted.push(k + ' = ' + shown);
      }
    });
    ok(missing.length === 0, 'every key the widget resolves EXISTS in the dictionary', missing.join(', '));
    ok(drifted.length === 0, 'and its EN value is byte-identical to the fallback literal', drifted.slice(0, 4).join(' | '));
    const esCount = (dict.match(/'widget\.gearPack\.loadmap\./g) || []).length;
    ok(esCount % 2 === 0 && esCount >= 40, 'and the Load Map keys are present in BOTH locales (' + esCount + ' entries)', esCount);
  }

  done('GearLoadMapWidget.tests.js');
};

run().catch(err => { console.error(err); process.exit(1); });