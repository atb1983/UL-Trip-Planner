'use strict';
/**
 * .freebuff/gear-parity-allcats.cjs — do the Gear Optimizer's live simulator and
 * the Gear Pack's checklist name the SAME items for the SAME conditions, in
 * EVERY category (not just Sleep)?
 *
 * Both surfaces are run for real: the panel through the panel-content harness
 * (its rendered `[data-chip-sug]` chips), the pack through GearPackCore's own
 * `_detectMissingMandatory`, and both are compared with the engine's
 * `strategyPlan` for the identical band/shape/weather.
 *
 * Run: node .freebuff/gear-parity-allcats.cjs   (exit 0 = no drift)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const PANELS_DIR = path.join(ROOT, 'src', 'panels');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripEsm = (src) => src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');

// The panel-content harness gives us a real mounted panel in a mock DOM.
const testSrc = fs.readFileSync(path.join(PANELS_DIR, 'panel-content.tests.js'), 'utf8');
const harness = testSrc.slice(testSrc.indexOf("const fs = require('fs')"), testSrc.indexOf('// ─── Test runner'));
const H = new Function('__dirname', 'require', 'process', 'console',
  harness + '\n; return { loadPanel: loadPanel };')(PANELS_DIR, require, process, console);

const CLOSET = [
  { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any', weight: 140 },
  { name: 'Trail Pants / Shorts', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15;range15_18;gt18', bestForActivity: 'any', weight: 220 },
];

const sandbox = () => {
  const win = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, console: { log() {}, warn() {}, error() {} }, addEventListener() {} };
  const sb = { console, window: win, localStorage: win.localStorage };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(stripEsm(read('src/services/GearTaxonomy.mjs')), sb, { filename: 'GearTaxonomy.mjs' });
  vm.runInContext(stripEsm(read('src/services/GearKit.mjs')), sb, { filename: 'GearKit.mjs' });
  vm.runInContext(stripEsm(read('src/views/widgets/GearPackCore.mjs')), sb, { filename: 'GearPackCore.mjs' });
  return sb;
};

(async () => {
  const GK = (await import(require('url').pathToFileURL(path.join(ROOT, 'src', 'services', 'GearKit.mjs')).href)).GearKit;
  const tax = sandbox();
  vm.runInContext('__order = JSON.stringify(window.GearTaxonomy.ORDER)', tax);
  const CATS = JSON.parse(tax.__order);

  const TEMPS = [22, 10, -2];
  const WEATHERS = [{ key: 'clear', rain: 0, wind: null }, { key: 'rain', rain: 65, wind: null }];
  const SHAPES = ['day', 'overnight'];

  let compared = 0;
  let drift = 0;
  const notes = [];
  const severitySplits = [];

  for (const cat of CATS) {
    for (const shape of SHAPES) {
      for (const temp of TEMPS) {
        for (const wx of WEATHERS) {
          const band = GK.bandForTemp(temp);
          const weatherPlan = (w) => GK.strategyPlan('recommended', {
            tempKey: band, activity: 'hiking', shape: shape, weather: w,
          });
          // LIKE FOR LIKE: the panel speaks the bare token, the pack speaks the
          // forecast object, so each is compared with the plan for ITS input.
          // (A bare token is 'advisory' severity by contract — weatherSeverity).
          const planPanel = weatherPlan(wx.key);
          const planPack = weatherPlan({ rainPercent: wx.rain, windKmh: wx.wind });
          const planNames = ((planPanel.categories[cat] || {}).suggestions || []).map((e) => e.name);
          const packPlanNames = ((planPack.categories[cat] || {}).suggestions || []).map((e) => e.name);
          const inShape = planPanel.categories[cat] ? planPanel.categories[cat].inShape !== false : true;
          const severitySplit = planNames.join('|') !== packPlanNames.join('|');

          // ── the optimizer, mounted for real ──
          const win = H.loadPanel('GearOptimizerPanel.mjs', {
            localStorage: {
              getItem: (k) => ({
                td_gop_cat: cat, td_gop_view: 'table', td_gop_mode: 'recommended',
                td_gop_sim: '1', td_gop_temp: String(temp), td_gop_weather: wx.key,
                td_gop_style: shape, td_gop_act: 'hiking',
              }[k] || null),
              setItem() {}, removeItem() {},
            },
            cachedGearItems: CLOSET,
            globalShowToast() {}, globalShowConfirmDialogV2() {},
            globalShowAddGearModalWithPrefilledItem() {}, API: null,
          });
          const html = win.GearOptimizerPanel.getContent({});
          const panelNames = [];
          for (const m of html.matchAll(/data-chip-sug="([^"]+)"/g)) {
            // The attribute is HTML-escaped in the rendered markup.
            const nm = m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'");
            if (panelNames.indexOf(nm) === -1) panelNames.push(nm);
          }

          // ── the pack, through its own resolver ──
          const sb = sandbox();
          sb.__items = JSON.parse(JSON.stringify(CLOSET));
          sb.__wx = { tempLow: temp, tempHigh: temp + 8, rain: wx.rain, windKmh: wx.wind, tripTempKnown: true, hasLive: true };
          sb.__draft = { activity: 'hiking', isOvernight: shape === 'overnight', durationDays: shape === 'overnight' ? 2 : 1 };
          vm.runInContext(`
            window.draftTripData = __draft;
            var rows = _detectMissingMandatory(__items, __wx, __draft);
            __out = JSON.stringify(rows.map(function (r) { return { name: r._name, cat: String(r.category || '') }; }));
          `, sb);
          const packRows = JSON.parse(sb.__out).filter((r) => r.cat === cat).map((r) => r.name);

          compared++;
          const label = cat + ' · ' + shape + ' · ' + temp + '°C · ' + wx.key;
          // THE claim under test: a surface never NAMES an item the engine does
          // not recommend for the input that surface itself supplied. (A row a
          // surface omits can be a covered layer — the closet already answers
          // it — which is why omission is not drift on its own.)
          const panelExtra = panelNames.filter((n) => planNames.indexOf(n) === -1);
          const packExtra = packRows.filter((n) => packPlanNames.indexOf(n) === -1);
          // A category the shape leaves out must be empty on BOTH surfaces.
          const shapeLeak = (inShape === false) && (panelNames.length > 0 || packRows.length > 0);
          if (panelExtra.length || packExtra.length || shapeLeak) {
            drift++;
            notes.push(label + '\n    panel names an item outside its own input\'s plan: ' + JSON.stringify(panelExtra)
              + '\n    pack names an item outside its own input\'s plan: ' + JSON.stringify(packExtra)
              + (shapeLeak ? '\n    OUT-OF-SHAPE LEAK: panel=' + panelNames.length + ' pack=' + packRows.length : ''));
          } else if (severitySplit) {
            // Same vocabulary, different MAGNITUDE: the panel's token carries
            // none, so a promoted (critical) pick is unreachable from the
            // simulator while the pack's forecast number reaches it.
            severitySplits.push(label + ': token=' + JSON.stringify(planNames)
              + ' | forecast=' + JSON.stringify(packPlanNames));
          }
        }
      }
    }
  }

  console.log('categories swept:', CATS.join(', '));
  console.log('scenarios compared:', compared, '(category × shape × temp × weather)');
  console.log('surfaces naming an item outside their own input\'s plan:', drift);
  console.log('scenarios where a magnitude changes the pick (token vs forecast):', severitySplits.length);
  if (notes.length) console.log('\n' + notes.join('\n'));
  if (severitySplits.length) {
    console.log('\n=== severity-promoted picks (same named condition, no magnitude on the token side)');
    console.log(severitySplits.join('\n'));
  }
  process.exit(drift ? 1 : 0);
})();
