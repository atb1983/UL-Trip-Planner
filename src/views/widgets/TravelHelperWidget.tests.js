/**
 * TravelHelperWidget.tests.js — dashboard + Active-Trip Travel Helper card.
 *
 * The card is TWO ACTIONS (user request 2026-10-17: "we need to make it more
 * condensed, let's have just the emergency SOS button and the I have a problem
 * feature there"), and every assertion here exists because a condensed card has
 * its own ways to lie that a list-shaped card did not:
 *
 *   1. Source check — real ESM, window bridge, registry registration, no
 *      `eval` / inline handler.
 *   2. ONE READER. The card asks `window.TravelHelperPanel.readAdvice()` for
 *      the counts and availability; it never re-reads the catalogue.
 *   3. The digest is GONE — no advice rows, no "+N more", no list CTA. The
 *      assertion is on the rendered markup, so a later "helpful" row cannot
 *      creep back in unnoticed.
 *   4. The two actions RUN THE PANEL'S FLOWS through
 *      `TravelHelperPanel.runAction` — one owner for the SOS chain and the
 *      questionnaire. SOS falls back to the app globals only when the panel
 *      module is absent; triage is not offered at all without the catalogue.
 *   5. Availability still decides what the card may claim: no counts and no
 *      triage button when the catalogue has not loaded, SOS always.
 *   6. The ⛶ is rendered only when the shell says a full view exists
 *      (`globalHasWidgetFullPanel`), so the card never shows a dead control.
 *   7. ONE delegated listener on the slot; unmount removes it and clears the
 *      markup (the slot outlives the card, so a per-render listener leaks).
 *   8. i18n — the card's own copy is keyed EN+ES, and the gallery keys for the
 *      slot exist.
 *   9. The published surfaces stay in step: the plugin fixture, the widget
 *      catalogue and the Active-Trip slot id.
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
const fixtureSrc = fs.readFileSync(path.join(ROOT, 'fixtures', 'plugin-surfaces.json5'), 'utf8');
const atViewSrc = fs.readFileSync(path.join(ROOT, 'src', 'views', 'ActiveTripView.mjs'), 'utf8');
const idsSrc = fs.readFileSync(path.join(ROOT, 'src', 'widgets', 'ids.mjs'), 'utf8');

// ── the dict the card reads through, in the shape i18n-dict carries ────────
function dict(locale) {
  const en = {
    'travelHelper.panel.title': 'Travel Helper',
    'travelHelper.panel.statTips': 'tips',
    'travelHelper.panel.statEmergency': 'emergency',
    'travelHelper.panel.sos_button': 'Emergency SOS',
    'travelHelper.panel.triageStart': 'I have a problem',
    'travelHelper.panel.triageStartA11y': 'I have a problem — answer two or three questions and we will show you what to do',
    'travelHelper.panel.sosUnavailable': 'SOS unavailable in this view',
    'travelHelper.widget.unavailable': 'Advice is unavailable right now.',
    'travelHelper.widget.unavailableHint': 'The advice catalogue has not loaded yet.',
    'travelHelper.widget.open': 'Open Travel Helper',
  };
  const es = {
    'travelHelper.panel.title': 'Ayuda en viaje',
    'travelHelper.panel.statTips': 'consejos',
    'travelHelper.panel.statEmergency': 'emergencias',
    'travelHelper.panel.sos_button': 'SOS de emergencia',
    'travelHelper.panel.triageStart': 'Tengo un problema',
    'travelHelper.panel.triageStartA11y': 'Tengo un problema: responde dos o tres preguntas y te mostraremos qué hacer',
    'travelHelper.panel.sosUnavailable': 'SOS no disponible en esta vista',
    'travelHelper.widget.unavailable': 'Los consejos no están disponibles ahora mismo.',
    'travelHelper.widget.unavailableHint': 'El catálogo de consejos aún no se ha cargado.',
    'travelHelper.widget.open': 'Abrir Ayuda en viaje',
  };
  return locale === 'es' ? es : en;
}

/**
 * A slot stub with just what the card touches: innerHTML, one delegated
 * click listener, and a `click()` that fires it the way a real event would
 * (an event whose target knows how to `closest()` and carries the action).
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
      const el = action === false ? null : {
        nodeType: 1,
        getAttribute: (n) => (n === 'data-tvhw-action' ? action : null),
      };
      const evt = { target: { closest: (sel) => (sel === '[data-tvhw-action]' ? el : null) } };
      (this._handlers.click || []).slice().forEach(fn => fn(evt));
    },
  };
  return slot;
}

/** A panel stub — the seam the card reads AND the owner of both flows.
 *  `runAction` records what the card asked for, which is the contract this
 *  suite is about: the card must not run either flow itself. */
function buildPanel(overrides) {
  overrides = overrides || {};
  const tips = overrides.tips || [];
  const emergency = overrides.emergency || [];
  // `available` is part of the seam: an empty list means either "nothing
  // applies" or "the catalogue never loaded", and the panel is what says which.
  // A stub that omits it is the unknown case — the widget must treat that as
  // unavailable rather than claim something about the trip.
  const available = 'available' in overrides ? overrides.available : true;
  const actions = [];
  return {
    actions,
    readAdvice() { return { ctx: overrides.ctx || {}, tips, emergency, available }; },
    runAction(action) {
      actions.push(action);
      if (action === 'triage' && !available) return false;
      return true;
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
  const fullOpens = [];
  const sos = [];
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    navigator: { language: locale + '-XX' },
    globalT(key) { return D[key] || key; },
    WidgetRegistry: { register(id, lifecycle) { registry[id] = lifecycle; } },
    globalRightInspector: { mountPanel(id) { mounts.push(id); } },
    // The shell's canonical full-panel pair. `hasFull: false` models a host
    // where nothing can be opened — the card must then omit the ⛶ entirely.
    globalHasWidgetFullPanel: (name) => (opts.hasFull === false ? false : name === 'TravelHelper'),
    globalOpenWidgetFullPanel: (name) => { fullOpens.push(name); return true; },
    runEmergencySosAction: () => { sos.push('runEmergencySosAction'); },
  };
  if (opts.panel !== null) win.TravelHelperPanel = opts.panel || buildPanel();
  const sb = { console, document: {}, window: win, Date, JSON };
  vm.createContext(sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
  return { sb, win, registry, mounts, fullOpens, sos };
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
      'no eval / new Function');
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
    t.assert(/data\.available === true/.test(mjsSrc),
      'availability comes from the panel seam (strict: unknown is not available)');
    t.assert(!/TravelHelperCatalog|_getContextAndItems|advice-content/.test(mjsSrc),
      'no second reading of the advice catalogue in the card');
    t.assert(!/window\.TravelHelperCatalog/.test(mjsSrc),
      'the module never touches window.TravelHelperCatalog');
  });

  await tester.group('the digest is GONE — two actions, not a list', (t) => {
    const { sb } = buildSandbox({
      panel: buildPanel({
        emergency: [rec(1, 'emg'), rec(2, 'emg'), rec(3, 'emg')],
        tips: [rec(1, 'tip'), rec(2, 'tip'), rec(3, 'tip'), rec(4, 'tip'), rec(5, 'tip')],
      }),
    });
    const slot = buildMockSlot();
    sb.window.mountTravelHelperWidget(slot);
    const html = slot.innerHTML;

    t.assert(!/tvhw-row/.test(html),
      'no advice rows at all — the emergency/tip digest was removed (user request)');
    t.assert(!/tvhw-group-title|tvhw-more/.test(html),
      'and no section headers or "+N more" line');
    t.assert(!/tvhw-cta/.test(html),
      'and no full-width list CTA: the header ⛶ is the way into the list now');
    t.assert((html.match(/class="tvhw-action /g) || []).length === 2
      || (html.match(/tvhw-action tvhw-action--/g) || []).length === 2,
      'exactly two actions in the body (got ' + (html.match(/tvhw-action--/g) || []).length + ')');
    t.assert(/tvhw-action--triage/.test(html) && html.includes('I have a problem'),
      'the triage action is labelled from the panel dictionary');
    t.assert(/tvhw-action--sos/.test(html) && html.includes('Emergency SOS'),
      'and so is the SOS action');
    t.assert(html.indexOf('tvhw-action--triage') < html.indexOf('tvhw-action--sos'),
      'triage leads, SOS keeps the last slot (the hero row order)');
    t.assert(!/onclick=/i.test(html), 'rendered markup carries no inline handler');
    // 44px targets: the two controls a panicking reader has to hit.
    const css = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'styles', '_widgets.css'), 'utf8');
    t.assert(/\.tvhw-action \{[\s\S]*?min-height: 44px;/.test(css),
      'both actions are 44px tall (AGENTS.md §5.2)');
    t.assert(/\.tvhw-action:focus-visible/.test(css), 'with a visible focus ring');
    t.assert(!/\.tvhw-row\b|\.tvhw-cta\b/.test(css),
      'and the dead row/CTA rules left the stylesheet with the digest');
  });

  await tester.group('the two actions run the PANEL flows (one owner)', (t) => {
    const panel = buildPanel({ tips: [rec(1, 'tip')] });
    const { sb, mounts } = buildSandbox({ panel });
    const slot = buildMockSlot();
    sb.window.mountTravelHelperWidget(slot);

    slot.click('sos');
    t.assert(panel.actions.join(',') === 'sos',
      'the SOS button asks the panel to run its own chain (got ' + panel.actions.join(',') + ')');
    t.assert(mounts.length === 0, 'and does NOT open the panel — the SOS flow is immediate');

    slot.click('triage');
    t.assert(panel.actions.join(',') === 'sos,triage',
      'the triage button asks the panel for its questionnaire');
    t.assert(mounts.length === 1 && mounts[0] === 'travelHelper',
      'and then opens the panel, which is where the flow renders');

    slot.click('full');
    t.assert(mounts.length === 1,
      'the card has no expand action of its own — the shared widget chrome owns it');

    slot.click(false);
    t.assert(panel.actions.length === 2 && mounts.length === 1,
      'a click with no [data-tvhw-action] ancestor does nothing');
    t.assert(!/runEmergencySosAction|atOpenEmergencySetup/.test(
      mjsSrc.split('function _sosFallback')[0].replace(/\/\*[\s\S]*?\*\//g, '')),
      'the card does not carry a second SOS chain on the normal path');
  });

  await tester.group('SOS is never dead — the fallback is the panel-less path only', (t) => {
    // No panel module at all: the triage action cannot ask anything, but SOS
    // must still reach the app's own chain.
    const { sb, sos } = buildSandbox({ panel: null });
    const slot = buildMockSlot();
    sb.window.mountTravelHelperWidget(slot);
    slot.click('sos');
    t.assert(sos.join(',') === 'runEmergencySosAction',
      'with no panel the SOS button reaches the app-level chain (got ' + sos.join(',') + ')');
    t.assert(!/tvhw-action--triage/.test(slot.innerHTML),
      'and no triage button is rendered — its questions live in the panel');
  });

  await tester.group('ONE expand affordance — the card draws no ⛶ of its own', (t) => {
    // User report 2026-10-17: the header showed TWO identical ⛶ buttons. The
    // card drew one and WidgetActionMenu drew the other, from the SAME question
    // (`globalHasWidgetFullPanel`) — so wherever the chrome is attached the
    // duplicate was guaranteed. The chrome owns it now.
    const withFull = buildSandbox({ panel: buildPanel() });
    const slotA = buildMockSlot();
    withFull.sb.window.mountTravelHelperWidget(slotA);
    t.assert(!/data-tvhw-action="full"/.test(slotA.innerHTML),
      'the card renders no expand action of its own');
    t.assert(!/tvhw-expand/.test(slotA.innerHTML),
      'and no .tvhw-expand button class — the shared chrome is the one affordance');
    t.assert(!/widget-actions/.test(slotA.innerHTML),
      'the header actions slot stays empty for the chrome to fill');

    const noFull = buildSandbox({ panel: buildPanel(), hasFull: false });
    const slotB = buildMockSlot();
    noFull.sb.window.mountTravelHelperWidget(slotB);
    t.assert(!/data-tvhw-action="full"/.test(slotB.innerHTML),
      'and a host with no full view gets no button that would do nothing');
  });

  await tester.group('unavailable catalogue — SOS stays, triage and counts do not', (t) => {
    const UNAVAILABLE = 'Advice is unavailable right now.';

    // (a) the panel module never mounted: we cannot know, which is not the same
    // as knowing there is nothing to say.
    const noPanel = buildSandbox({ panel: null });
    const slotA = buildMockSlot();
    noPanel.sb.window.mountTravelHelperWidget(slotA);
    t.assert(slotA.innerHTML.includes(UNAVAILABLE),
      'no panel API reads as UNAVAILABLE, not as an empty trip');
    t.assert(slotA.innerHTML.includes('The advice catalogue has not loaded yet.') &&
      slotA.innerHTML.includes('data-i18n="travelHelper.widget.unavailableHint"'),
      'the unavailable state explains itself');
    t.assert(slotA.innerHTML.includes('data-i18n="travelHelper.widget.unavailable"'),
      'and its first line carries the i18n hook');
    t.assert(/tvhw-action--sos/.test(slotA.innerHTML),
      'SOS is still offered — it does not depend on the catalogue');
    t.assert(!/tvhw-action--triage/.test(slotA.innerHTML),
      'triage is NOT: a questionnaire with no questions is a dead end');
    t.assert(!/w-meta/.test(slotA.innerHTML),
      'and no counts are printed for a list the card cannot read');
    t.assert(slotA.innerHTML.includes('tvhw-mini-txt') && slotA.innerHTML.includes(UNAVAILABLE),
      'the collapsed preview carries the unavailable copy too');

    // (b) the panel IS loaded but says its catalogue has not arrived.
    const offline = buildSandbox({ panel: buildPanel({ available: false }) });
    const slotB = buildMockSlot();
    offline.sb.window.mountTravelHelperWidget(slotB);
    t.assert(slotB.innerHTML.includes(UNAVAILABLE) && !/w-meta/.test(slotB.innerHTML),
      'an unavailable catalogue keeps the sentence and drops the counts');
    t.assert(!/tvhw-action--triage/.test(slotB.innerHTML), 'and offers no questionnaire');

    // (c) available, with nothing for this trip: the card is still useful —
    // both actions, and an honest zero count rather than a hidden badge.
    const emptyTrip = buildSandbox({ panel: buildPanel({ available: true, tips: [], emergency: [] }) });
    const slotC = buildMockSlot();
    emptyTrip.sb.window.mountTravelHelperWidget(slotC);
    t.assert(!slotC.innerHTML.includes(UNAVAILABLE),
      'a loaded catalogue never claims to be unavailable');
    t.assert(/tvhw-action--triage/.test(slotC.innerHTML) && /tvhw-action--sos/.test(slotC.innerHTML),
      'both actions still render for a trip with no advice — the flows do not need the list');
    t.assert(/>0 tips</.test(slotC.innerHTML),
      'and the badge states the count it actually has (got ' +
      (slotC.innerHTML.match(/w-meta">[^<]*</) || [''])[0] + ')');
  });

  await tester.group('counts badge — the panel\'s own two stat words', (t) => {
    const withEmergency = buildSandbox({
      panel: buildPanel({ emergency: [rec(1, 'emg')], tips: [rec(1, 'tip'), rec(2, 'tip')] }),
    });
    const slotA = buildMockSlot();
    withEmergency.sb.window.mountTravelHelperWidget(slotA);
    t.assert(/>1 emergency · 2 tips</.test(slotA.innerHTML),
      'emergency leads the badge when there is any');
    t.assert(/>1 emergency · 2 tips</.test(slotA.innerHTML)
      && (slotA.innerHTML.match(/1 emergency · 2 tips/g) || []).length === 2,
      'the same words also fill the collapsed preview (one string, two hosts)');

    const tipsOnly = buildSandbox({ panel: buildPanel({ tips: [rec(1, 'tip')] }) });
    const slotB = buildMockSlot();
    tipsOnly.sb.window.mountTravelHelperWidget(slotB);
    t.assert(/>1 tips</.test(slotB.innerHTML) && !/emergency/.test(slotB.innerHTML),
      'the badge drops the emergency half when there is none');
  });

  await tester.group('ONE delegated listener — re-mount does not stack, unmount removes it', (t) => {
    const panel = buildPanel({ tips: [rec(1, 'tip')] });
    const { sb, mounts } = buildSandbox({ panel });
    const slot = buildMockSlot();
    sb.window.mountTravelHelperWidget(slot);
    sb.window.mountTravelHelperWidget(slot);
    sb.window.mountTravelHelperWidget(slot);
    t.assert(slot.listenerCount('click') === 1,
      'three mounts leave exactly ONE click listener on the slot');

    slot.click('triage');
    t.assert(mounts.length === 1 && mounts[0] === 'travelHelper',
      'a click is answered once per mount (the panel opened once)');

    sb.window.unmountTravelHelperWidget(slot);
    t.assert(slot.innerHTML === '', 'unmount clears the slot markup');
    t.assert(slot.listenerCount('click') === 0, 'unmount removes the delegated listener');

    // A re-mount after unmount must re-wire, or the card is inert.
    sb.window.mountTravelHelperWidget(slot);
    slot.click('triage');
    t.assert(mounts.length === 2, 'a re-mounted card is wired again');
  });

  await tester.group('i18n — card copy keyed EN+ES, and the gallery slot keys exist', (t) => {
    // No `travelHelper.widget.open`: that key named the card's own ⛶, which is
    // gone — the shared chrome's expand button owns its own copy
    // (`widget.options.openFullPanel`).
    const keys = ['travelHelper.widget.unavailable', 'travelHelper.widget.unavailableHint',
      'travelHelper.panel.sos_button',
      'travelHelper.panel.triageStart', 'travelHelper.panel.triageStartA11y',
      'travelHelper.panel.sosUnavailable'];
    for (const k of keys) {
      t.assert(dictSrc.includes("'" + k + "'"),
        'js/i18n-dict.mjs carries ' + k + ' (both locales gated by audit:i18n-parity)');
    }
    // The strings of the retired digest must not linger in the catalog.
    for (const dead of ['travelHelper.widget.empty', 'travelHelper.widget.emptyHint', 'travelHelper.widget.more']) {
      t.assert(!dictSrc.includes("'" + dead + "'"),
        dead + ' is gone from the catalog with the rows that used it');
    }
    t.assert(dictSrc.includes("'widget.gallery.w.slot-travel-helper.label'") &&
      dictSrc.includes("'widget.gallery.w.slot-travel-helper.desc'"),
      'the catalogue slot has gallery label+desc keys (widget-renderer localizes through them)');

    const es = buildSandbox({ locale: 'es' });
    const slot = buildMockSlot();
    es.sb.window.mountTravelHelperWidget(slot);
    t.assert(slot.innerHTML.includes('Ayuda en viaje'),
      'the title resolves to Spanish through globalT');
    t.assert(slot.innerHTML.includes('SOS de emergencia') && slot.innerHTML.includes('Tengo un problema'),
      'so do both action labels');
    t.assert(!slot.innerHTML.includes("'travelHelper."),
      'no unresolved key leaks into the markup (the missing-key guard holds)');

    const esBare = buildSandbox({ locale: 'es', panel: null });
    const slotBare = buildMockSlot();
    esBare.sb.window.mountTravelHelperWidget(slotBare);
    t.assert(slotBare.innerHTML.includes('Los consejos no están disponibles ahora mismo.'),
      'the unavailable copy resolves to Spanish');
  });

  await tester.group('published surfaces stay in step — catalogue + both surfaces', (t) => {
    t.assert(/slot: 'slot-travel-helper', span: 1, tint: 'amber-light'/.test(fixtureSrc),
      "fixtures/plugin-surfaces.json5 declares the dashboard card's tint");
    t.assert(/slot: 'slot-travel-helper-at'[\s\S]{0,80}focus: \['active'\]/.test(fixtureSrc),
      'and its Active-Trip surface (focus: [\'active\']) — the canvas the card was missing from');
    t.assert(catalogueSrc.includes("id: 'slot-travel-helper'"),
      'the widget catalogue carries the slot (gallery card exists)');
    t.assert(/id: 'slot-travel-helper'[\s\S]{0,400}tripSlot: 'slot-travel-helper-at'/.test(catalogueSrc),
      'and maps it to the AT slot through tripSlot (one gallery card, two surfaces)');
    t.assert(/\n      'slot-travel-helper-at'/.test(idsSrc),
      'src/widgets/ids.mjs lists the AT slot as canonical (WidgetPersistence round-trip)');
    t.assert(/<div id="slot-travel-helper-at" data-widget="TravelHelper"/.test(atViewSrc),
      'the Active Trip canvas renders the slot with the card\'s widget name');
    t.assert(/'slot-travel-helper-at'/.test(atViewSrc),
      'and the AT tables know the slot (layout/arrange ownership)');
    // NO SVG override: the card wears the plugin's own 🆘 mark (user report
    // 2026-10-17 — it drew the Travel TIPS lightbulb while the rail tab,
    // Extensions card and sheet head all wore 🆘). With no entry the gallery
    // falls through to `__WIDGET_PLUGIN_ICONS.travelHelper`.
    t.assert(!catalogueSrc.includes("'slot-travel-helper': '"),
      'the Travel Helper card registers no brand SVG — it uses the plugin icon');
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
