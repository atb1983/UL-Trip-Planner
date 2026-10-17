/**
 * TravelHelperWidget.tests.js — dashboard Travel Helper card tests.
 *
 * The card is a DIGEST, and every assertion here exists because the digest has
 * one way to lie that a panel-shaped test would not catch:
 *
 *   1. Source check — real ESM, window bridge, registry registration, and no
 *      `eval` / inline handler in a card that renders panel-owned strings.
 *   2. ONE READER. The card asks `window.TravelHelperPanel.readAdvice()` /
 *      `describe()`; it never re-reads the catalogue or re-derives the locale.
 *      A second reading is how a card and its panel start disagreeing.
 *   3. Emergency first, then tips, each capped, with an honest "+N more".
 *   4. Empty state when the panel is not loaded — the card must not invent
 *      advice for a trip it cannot see.
 *   5. The counts badge uses the panel's own two stat words.
 *   6. ONE delegated listener on the slot; unmount removes it and clears the
 *      markup (the slot outlives the card, so a per-render listener leaks).
 *   7. The click routes to the panel — and a click on the card chrome does NOT.
 *   8. No SOS button: the safety ACTION is pinned in the panel's hero, and a
 *      dashboard card is not a safety surface.
 *   9. i18n — the card's own copy is keyed EN+ES, and the gallery keys for the
 *      slot exist (the renderer localizes every catalogue card through them).
 *
 * Run:    node src/views/widgets/TravelHelperWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const ROOT = path.join(__dirname, '..', '..', '..');
const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TravelHelperWidget.mjs'), 'utf8');
const dictSrc = fs.readFileSync(path.join(ROOT, 'js', 'i18n-dict.mjs'), 'utf8');
const catalogueSrc = fs.readFileSync(path.join(ROOT, 'src', 'widgets', 'widget-catalogue.mjs'), 'utf8');

// ── the dict the card reads through, in the shape i18n-dict carries ────────
function dict(locale) {
  const en = {
    'travelHelper.panel.title': 'Travel Helper',
    'travelHelper.panel.statTips': 'tips',
    'travelHelper.panel.statEmergency': 'emergency',
    'travelHelper.panel.emergency': 'Emergency',
    'travelHelper.panel.tipsSection': 'Tips',
    'travelHelper.widget.empty': 'No advice for this trip yet.',
    'travelHelper.widget.emptyHint': 'Plan a trip and its conditions pick the advice.',
    'travelHelper.widget.unavailable': 'Advice is unavailable right now.',
    'travelHelper.widget.unavailableHint': 'The advice catalogue has not loaded yet.',
    'travelHelper.widget.more': '+{n} more in Travel Helper',
    'travelHelper.widget.open': 'Open Travel Helper',
  };
  const es = {
    'travelHelper.panel.title': 'Ayuda en viaje',
    'travelHelper.panel.statTips': 'consejos',
    'travelHelper.panel.statEmergency': 'emergencias',
    'travelHelper.panel.emergency': 'Emergencia',
    'travelHelper.panel.tipsSection': 'Consejos',
    'travelHelper.widget.empty': 'Aún no hay consejos para este viaje.',
    'travelHelper.widget.emptyHint': 'Planifica un viaje y sus condiciones eligen los consejos.',
    'travelHelper.widget.unavailable': 'Los consejos no están disponibles ahora mismo.',
    'travelHelper.widget.unavailableHint': 'El catálogo de consejos aún no se ha cargado.',
    'travelHelper.widget.more': '+{n} más en Ayuda en viaje',
    'travelHelper.widget.open': 'Abrir Ayuda en viaje',
  };
  return locale === 'es' ? es : en;
}

/**
 * A slot stub with just what the card touches: innerHTML, one delegated
 * click listener, and a `click()` that fires it the way a real event would
 * (an event whose target knows how to `closest()`).
 */
function buildMockSlot() {
  const slot = {
    id: 'slot-travel-helper',
    _innerHTML: '',
    _handlers: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    addEventListener(type, fn) {
      if (!this._handlers[type]) this._handlers[type] = [];
      this._handlers[type].push(fn);
    },
    removeEventListener(type, fn) {
      const list = this._handlers[type];
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    listenerCount(type) { return (this._handlers[type] || []).length; },
    /** Fire a click. `action` false = a click with no [data-tvhw-action] ancestor. */
    click(action) {
      const evt = {
        target: {
          closest: (sel) => (sel === '[data-tvhw-action]' && action !== false ? { nodeType: 1 } : null),
        },
      };
      (this._handlers.click || []).slice().forEach(fn => fn(evt));
    },
  };
  return slot;
}

/** A panel stub — the seam the card reads. `describe` mirrors the panel's
 *  locale-resolved shape: `{ title, summary, emoji, steps }`. */
function buildPanel(overrides) {
  overrides = overrides || {};
  const tips = overrides.tips || [];
  const emergency = overrides.emergency || [];
  // `available` is part of the seam now: an empty list means either "nothing
  // applies" or "the catalogue never loaded", and the panel is what says which.
  // A stub that omits it is the unknown case — the widget must treat that as
  // unavailable rather than claim something about the trip.
  const available = 'available' in overrides ? overrides.available : true;
  return {
    readAdvice() { return { ctx: overrides.ctx || {}, tips, emergency, available }; },
    describe(rec) {
      return {
        title: rec.title, summary: rec.summary || '', emoji: rec.emoji || '📄', steps: [],
      };
    },
  };
}

function rec(n, kind) {
  return { id: kind + n, title: kind + ' ' + n, summary: kind + ' summary ' + n, emoji: kind === 'emg' ? '🚨' : '💡' };
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const D = opts.dict || dict(locale);
  const registry = {};
  const mounts = [];
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    navigator: { language: locale + '-XX' },
    globalT(key) { return D[key] || key; },
    WidgetRegistry: { register(id, lifecycle) { registry[id] = lifecycle; } },
    globalRightInspector: { mountPanel(id) { mounts.push(id); } },
  };
  if (opts.panel !== null) win.TravelHelperPanel = opts.panel || buildPanel();
  const sb = { console, document: {}, window: win, Date, JSON };
  vm.createContext(sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
  return { sb, win, registry, mounts };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('static source — real ESM, window bridge, registry, no dynamic code', (t) => {
    t.assert(/export\s*\{\s*buildWidgetHtml,\s*mountTravelHelperWidget,\s*unmountTravelHelperWidget\s*\}/.test(mjsSrc),
      'canonical exports present (buildWidgetHtml / mount / unmount)');
    t.assert(/window\.mountTravelHelperWidget\s*=/.test(mjsSrc) && /window\.unmountTravelHelperWidget\s*=/.test(mjsSrc),
      'mount/unmount attached to the window bridge');
    t.assert(/WidgetRegistry\.register\('TravelHelper'/.test(mjsSrc),
      "registers the 'TravelHelper' lifecycle the dashboard slot resolves");
    t.assert(!/\beval\s*\(/.test(mjsSrc) && !/new Function\s*\(/.test(mjsSrc),
      'no eval / new Function — the card renders panel-owned strings');
    t.assert(!/onclick=/i.test(mjsSrc), 'no inline event handler attribute');
    t.assert(/data-panel-name="travelHelper"/.test(mjsSrc),
      'root carries data-panel-name="travelHelper" (the inspector-mount contract)');
    t.assert(/class="widget widget-travel-helper"/.test(mjsSrc),
      'canonical .widget root, namespaced by class');
    t.assert(/<div class="widget-mini-preview tvhw-mini">/.test(mjsSrc),
      'the mini preview is a DIRECT child of the .widget root (registry collapse contract)');
  });

  await tester.group('ONE reader — the card asks the panel, never the catalogue', (t) => {
    t.assert(/window\.TravelHelperPanel/.test(mjsSrc),
      'reads window.TravelHelperPanel');
    t.assert(/typeof p\.readAdvice !== 'function'/.test(mjsSrc),
      'guards on readAdvice existing rather than assuming a mounted panel');
    t.assert(/typeof p\.describe === 'function'/.test(mjsSrc),
      'routes per-record text through the panel describe() seam');
    t.assert(!/TravelHelperCatalog|_getContextAndItems|advice-content/.test(mjsSrc),
      'no second reading of the advice catalogue in the card');
  });

  await tester.group('mount — emergency first, tips next, each capped, honest "+N more"', (t) => {
    const { sb } = buildSandbox({
      panel: buildPanel({
        emergency: [rec(1, 'emg'), rec(2, 'emg'), rec(3, 'emg')],
        tips: [rec(1, 'tip'), rec(2, 'tip'), rec(3, 'tip'), rec(4, 'tip'), rec(5, 'tip')],
      }),
    });
    const slot = buildMockSlot();
    sb.window.mountTravelHelperWidget(slot);
    const html = slot.innerHTML;

    t.assert(html.includes('tvhw-row--emergency'), 'emergency rows rendered');
    t.assert((html.match(/tvhw-row--emergency/g) || []).length === 2,
      'at most 2 emergency rows (the cap the card promises with "+N more")');
    t.assert((html.match(/tvhw-row--tip/g) || []).length === 3, 'at most 3 tip rows');
    t.assert(html.indexOf('tvhw-group-title') < html.indexOf('tvhw-row--tip'),
      'the emergency block precedes the tips block');
    t.assert(html.includes('+3 more in Travel Helper'),
      'the "+3 more" line counts the 8 rows minus the 2+3 shown');
    t.assert(html.includes('data-i18n="travelHelper.widget.open"'),
      'the CTA into the panel is present when there is advice');
    t.assert(html.includes('emg 1') && html.includes('tip 1'),
      'row titles come from the panel describe() seam');
    t.assert(!/onclick=/i.test(html), 'rendered markup carries no inline handler');
  });

  await tester.group('empty list says WHY it is empty — unavailable is not "nothing applies"', (t) => {
    const UNAVAILABLE = 'Advice is unavailable right now.';
    const NOTHING = 'No advice for this trip yet.';

    // (a) the panel module never mounted: we cannot know, which is not the same
    // as knowing there is nothing to say.
    const noPanel = buildSandbox({ panel: null });
    const slotA = buildMockSlot();
    noPanel.sb.window.mountTravelHelperWidget(slotA);
    t.assert(slotA.innerHTML.includes('tvhw-empty'), 'renders the empty block with no panel');
    t.assert(slotA.innerHTML.includes(UNAVAILABLE),
      'no panel API reads as UNAVAILABLE, not as "no advice for this trip"');
    t.assert(slotA.innerHTML.includes('The advice catalogue has not loaded yet.') &&
      slotA.innerHTML.includes('data-i18n="travelHelper.widget.unavailableHint"'),
      'the unavailable state explains itself');
    t.assert(!slotA.innerHTML.includes(NOTHING),
      'and never borrows the "nothing applies" sentence');
    t.assert(!slotA.innerHTML.includes('tvhw-cta'),
      'no CTA is offered for a list the card cannot read');
    t.assert(!slotA.innerHTML.includes('tvhw-row--'), 'no fabricated rows');
    t.assert(slotA.innerHTML.includes('tvhw-mini-txt') && slotA.innerHTML.includes(UNAVAILABLE),
      'the collapsed preview carries the unavailable copy too');

    // (b) the panel IS loaded but says its catalogue has not arrived.
    const offline = buildSandbox({ panel: buildPanel({ available: false }) });
    const slotB = buildMockSlot();
    offline.sb.window.mountTravelHelperWidget(slotB);
    t.assert(slotB.innerHTML.includes(UNAVAILABLE) && !slotB.innerHTML.includes(NOTHING),
      'an unavailable catalogue keeps the unavailable sentence');

    // (c) the panel says it IS available and this trip simply has nothing.
    const empty = buildSandbox({ panel: buildPanel({ available: true }) });
    const slotC = buildMockSlot();
    empty.sb.window.mountTravelHelperWidget(slotC);
    t.assert(slotC.innerHTML.includes(NOTHING),
      'the honest empty copy for a trip with nothing to say');
    t.assert(slotC.innerHTML.includes('Plan a trip and its conditions pick the advice.') &&
      slotC.innerHTML.includes('data-i18n="travelHelper.widget.emptyHint"'),
      'it explains how advice gets picked');
    t.assert(!slotC.innerHTML.includes(UNAVAILABLE),
      'and does not claim the catalogue is missing');
    t.assert(slotC.innerHTML.includes('tvhw-mini-txt') && slotC.innerHTML.includes(NOTHING),
      'the collapsed preview carries the same empty copy');

    // (d) the panel does not report availability at all (an older/other host):
    // unknown is treated as unavailable, never as "this trip needs nothing".
    const silent = buildSandbox({ panel: { describe: (r) => ({ title: r.title, summary: '', emoji: '📄', steps: [] }) } });
    silent.sb.window.TravelHelperPanel.readAdvice = () => ({ ctx: {}, tips: [], emergency: [] });
    const slotD = buildMockSlot();
    silent.sb.window.mountTravelHelperWidget(slotD);
    t.assert(slotD.innerHTML.includes(UNAVAILABLE),
      'a seam that omits `available` is read as unavailable, not as an empty trip');
  });

  await tester.group('the card still never reads the catalogue itself', (t) => {
    // The availability flag is the panel's answer, not a second reading: if the
    // widget ever looks the catalogue up to decide, the two can disagree.
    t.assert(!/window\.TravelHelperCatalog/.test(mjsSrc),
      'the module never touches window.TravelHelperCatalog');
    t.assert(/data\.available === true/.test(mjsSrc),
      'availability comes from the panel seam (strict: unknown is not available)');
  });

  await tester.group('counts badge — the panel\'s own two stat words', (t) => {
    const withEmergency = buildSandbox({
      panel: buildPanel({ emergency: [rec(1, 'emg')], tips: [rec(1, 'tip'), rec(2, 'tip')] }),
    });
    const slotA = buildMockSlot();
    withEmergency.sb.window.mountTravelHelperWidget(slotA);
    t.assert(/>1 emergency · 2 tips</.test(slotA.innerHTML),
      'emergency leads the badge when there is any');

    const tipsOnly = buildSandbox({ panel: buildPanel({ tips: [rec(1, 'tip')] }) });
    const slotB = buildMockSlot();
    tipsOnly.sb.window.mountTravelHelperWidget(slotB);
    t.assert(/>1 tips</.test(slotB.innerHTML) && !/emergency/.test(slotB.innerHTML),
      'the badge drops the emergency half when there is none, and so does the body');
  });

  await tester.group('ONE delegated listener — re-mount does not stack, unmount removes it', (t) => {
    const { sb, mounts } = buildSandbox({
      panel: buildPanel({ tips: [rec(1, 'tip')] }),
    });
    const slot = buildMockSlot();
    sb.window.mountTravelHelperWidget(slot);
    sb.window.mountTravelHelperWidget(slot);
    sb.window.mountTravelHelperWidget(slot);
    t.assert(slot.listenerCount('click') === 1,
      'three mounts leave exactly ONE click listener on the slot');

    slot.click(true);
    t.assert(mounts.length === 1 && mounts[0] === 'travelHelper',
      'a row/CTA click opens the panel through globalRightInspector.mountPanel');

    slot.click(false);
    t.assert(mounts.length === 1,
      'a click with no [data-tvhw-action] ancestor does not open the panel');

    sb.window.unmountTravelHelperWidget(slot);
    t.assert(slot.innerHTML === '', 'unmount clears the slot markup');
    t.assert(slot.listenerCount('click') === 0, 'unmount removes the delegated listener');

    // A re-mount after unmount must re-wire, or the card is inert.
    sb.window.mountTravelHelperWidget(slot);
    slot.click(true);
    t.assert(mounts.length === 2, 'a re-mounted card is wired again');
  });

  await tester.group('not a safety surface — no SOS button in the card', (t) => {
    const { sb } = buildSandbox({
      panel: buildPanel({ emergency: [rec(1, 'emg')], tips: [rec(1, 'tip')] }),
    });
    const slot = buildMockSlot();
    sb.window.mountTravelHelperWidget(slot);
    t.assert(!/sos/i.test(slot.innerHTML),
      'the card carries no SOS affordance — the action stays pinned in the panel hero');
    t.assert(!/data-tvh-/.test(slot.innerHTML),
      "the card does not emit the panel's own data-tvh-* hooks (no second filter owner)");
  });

  await tester.group('i18n — card copy keyed EN+ES, and the gallery slot keys exist', (t) => {
    const keys = ['travelHelper.widget.empty', 'travelHelper.widget.emptyHint',
      'travelHelper.widget.unavailable', 'travelHelper.widget.unavailableHint',
      'travelHelper.widget.more', 'travelHelper.widget.open'];
    for (const k of keys) {
      t.assert(dictSrc.includes("'" + k + "'"),
        'js/i18n-dict.mjs carries ' + k + ' (both locales gated by audit:i18n-parity)');
    }
    t.assert(dictSrc.includes("'widget.gallery.w.slot-travel-helper.label'") &&
      dictSrc.includes("'widget.gallery.w.slot-travel-helper.desc'"),
      'the catalogue slot has gallery label+desc keys (widget-renderer localizes through them)');

    const es = buildSandbox({ locale: 'es' });
    const slot = buildMockSlot();
    es.sb.window.mountTravelHelperWidget(slot);
    t.assert(slot.innerHTML.includes('Ayuda en viaje'),
      'the title resolves to Spanish through globalT');
    t.assert(slot.innerHTML.includes('Aún no hay consejos para este viaje.'),
      'the empty copy resolves to Spanish');

    // The OTHER empty state has its own ES entry — a Spanish reader must not get
    // the English sentence when the catalogue has not loaded.
    const esBare = buildSandbox({ locale: 'es', panel: null });
    const slotBare = buildMockSlot();
    esBare.sb.window.mountTravelHelperWidget(slotBare);
    t.assert(slotBare.innerHTML.includes('Los consejos no están disponibles ahora mismo.'),
      'the unavailable copy resolves to Spanish');
    t.assert(!slot.innerHTML.includes("'travelHelper."),
      'no unresolved key leaks into the markup (the missing-key guard holds)');
  });

  await tester.group('published surfaces stay in step — catalogue + dashboard slot', (t) => {
    t.assert(/slot: 'slot-travel-helper', span: 1, tint: 'amber-light'/.test(
      fs.readFileSync(path.join(ROOT, 'fixtures', 'plugin-surfaces.json5'), 'utf8')),
      "fixtures/plugin-surfaces.json5 declares the card's tint (audit:widget-tints owner)");
    t.assert(catalogueSrc.includes("id: 'slot-travel-helper'"),
      'the widget catalogue carries the slot (gallery card exists)');
    // NO SVG override: the card wears the plugin's own 🆘 mark (user report
    // 2026-10-17 \u2014 it drew the Travel TIPS lightbulb while the rail tab,
    // Extensions card and sheet head all wore 🆘). With no entry the gallery
    // falls through to `__WIDGET_PLUGIN_ICONS.travelHelper`.
    t.assert(!catalogueSrc.includes("'slot-travel-helper': '"),
      'the Travel Helper card registers no brand SVG \u2014 it uses the plugin icon');
    t.assert(/'travelHelper': '\uD83C\uDD98'/.test(catalogueSrc),
      "and that icon is the plugin's own \uD83C\uDD98, not the Travel Tips lightbulb");
  });

  return tester.report();
}

runTests().then((ok) => {
  process.exit(ok ? 0 : 1);
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
