/**
 * TravelHelperFullWidget.tests.js — the expanded Travel Helper inspector panel.
 *
 * Why this file exists, in one line: the Full widget's whole job is to NOT be a
 * second implementation of the advice list, and that is exactly the property a
 * casual test would miss. So the assertions are about the CONTRACT with the
 * panel, not about the markup looking plausible:
 *
 *   1. Source check — real ESM, window bridge, registry registration, no eval,
 *      no injected <style> (it reuses the panel's stylesheet).
 *   2. ONE RENDERER — the list body comes from
 *      `window.TravelHelperPanel.renderAdviceList()`; the module renders no
 *      advice cards of its own and holds no filter state.
 *   3. Mount — the `at-insp-panel` chrome + `data-panel-name="travelHelper"`
 *      the inspector resolves, the localized title, the counts badge.
 *   4. No panel loaded → the head stays and the body is empty. An empty body is
 *      honest; a fabricated list would be advice the app never picked.
 *   5. The badge is TEXT, not markup (`textContent`), so a translated count
 *      cannot inject an element.
 *   6. Unmount clears the slot.
 *   7. i18n — title/badge resolve through globalT, and Spanish resolves.
 *
 * Run:    node src/views/widgets/TravelHelperFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(__dirname, 'TravelHelperFullWidget.mjs'), 'utf8');
const panelSrc = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'TravelHelperPanel.mjs'), 'utf8');
const dictSrc = fs.readFileSync(path.join(ROOT, 'js', 'i18n-dict.mjs'), 'utf8');

function dict(locale) {
  const en = {
    'travelHelper.panel.title': 'Travel Helper',
    'travelHelper.panel.statTips': 'tips',
    'travelHelper.panel.statEmergency': 'emergency',
  };
  const es = {
    'travelHelper.panel.title': 'Ayuda en viaje',
    'travelHelper.panel.statTips': 'consejos',
    'travelHelper.panel.statEmergency': 'emergencias',
  };
  return locale === 'es' ? es : en;
}

/**
 * A slot stub that answers `querySelector('[data-bind="…"]')` the way the real
 * DOM does for the two nodes the Full widget repaints — present only while the
 * fingerprint is in the markup, and remembering its own text/innerHTML.
 */
function buildMockSlot() {
  const slot = {
    id: 'at-insp-slot',
    _innerHTML: '',
    _text: {},
    _html: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._text = {}; this._html = {}; },
    addEventListener() {},
    querySelector(selector) {
      const m = /^\[data-bind="([^"]+)"\]$/.exec(selector);
      if (!m) return null;
      const fp = 'data-bind="' + m[1] + '"';
      if (this._innerHTML.indexOf(fp) === -1) return null;
      const self = this;
      return {
        _fp: fp,
        set textContent(v) { self._text[fp] = String(v); },
        get textContent() { return self._text[fp] || ''; },
        set innerHTML(v) { self._html[fp] = String(v); },
        get innerHTML() { return self._html[fp] || ''; },
      };
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const D = opts.dict || dict(locale);
  const registry = {};
  const calls = { renderAdviceList: 0 };
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    navigator: { language: locale + '-XX' },
    globalT(key) { return D[key] || key; },
    WidgetRegistry: { register(id, lifecycle) { registry[id] = lifecycle; } },
  };
  if (opts.panel !== null) {
    const list = opts.listHtml === undefined ? '<div class="tvh-wrap tvh-embed">panel list</div>' : opts.listHtml;
    // `|| 2` would turn a deliberate 0 into the default and make the
    // "empty trip" test pass against a non-empty trip — default only when the
    // option is genuinely absent.
    const tips = (opts.tips === undefined ? 2 : opts.tips);
    const emergency = (opts.emergency === undefined ? 1 : opts.emergency);
    win.TravelHelperPanel = {
      readAdvice() { return { ctx: {}, tips: new Array(tips).fill({ title: 't' }), emergency: new Array(emergency).fill({ title: 'e' }) }; },
      renderAdviceList() { calls.renderAdviceList++; return list; },
    };
  }
  const sb = { console, document: {}, window: win, Date, JSON };
  vm.createContext(sb);
  vm.runInContext(stripEsm(mjsSrc), sb);
  return { sb, win, registry, calls };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('static source — ESM, window bridge, registry, no dynamic code', (t) => {
    t.assert(/export\s*\{\s*template,\s*renderTravelHelperFull,\s*mountTravelHelperFull,\s*unmountTravelHelperFull\s*\}/.test(mjsSrc),
      'canonical exports present (template / render / mount / unmount)');
    t.assert(/window\.mountTravelHelperFull\s*=/.test(mjsSrc) && /window\.unmountTravelHelperFull\s*=/.test(mjsSrc),
      'mount/unmount attached to the window bridge');
    t.assert(/WidgetRegistry\.register\('TravelHelperFull'/.test(mjsSrc),
      "registers 'TravelHelperFull' — the variant globalOpenWidgetFullPanel('TravelHelper') resolves");
    t.assert(!/\beval\s*\(/.test(mjsSrc) && !/new Function\s*\(/.test(mjsSrc),
      'no eval / new Function');
    // A `<style>` in a docblock is prose; what must not exist is the injection.
    t.assert(!/createElement\('style'\)/.test(mjsSrc) && !/innerHTML\s*=\s*['"]<style/.test(mjsSrc),
      "no injected <style> / style element — the Full widget reuses the panel's travel-helper-css");
    t.assert(/data-panel-name="travelHelper"/.test(mjsSrc),
      'root carries data-panel-name="travelHelper" (inspector-mount contract)');
    t.assert(/class="at-insp-panel"/.test(mjsSrc),
      'mounted inside the at-insp-panel chrome, like every Full variant');
  });

  await tester.group('ONE renderer — the list comes from the panel', (t) => {
    t.assert(/typeof p\.renderAdviceList !== 'function'/.test(mjsSrc),
      'guards on the panel renderer existing');
    t.assert(/p\.renderAdviceList\(\)/.test(mjsSrc),
      'the body is the panel renderAdviceList() output');
    t.assert(!/tvh-card|tvh-wrap/.test(mjsSrc.replace(/at-insp-panel|at-insp-travel-helper/g, '')),
      'the module renders no advice markup of its own (the panel owns the list)');
    t.assert(panelSrc.includes('renderAdviceList: function ()'),
      'the seam it depends on is the panel\'s (a rename in the panel must move this widget)');
  });

  await tester.group('mount — inspector chrome, localized title, counts badge', (t) => {
    const { sb, calls } = buildSandbox({});
    const slot = buildMockSlot();
    sb.window.mountTravelHelperFull(slot);
    const html = slot.innerHTML;

    t.assert(html.includes('at-insp-panel') && html.includes('data-panel-name="travelHelper"'),
      'at-insp-panel chrome with the panel name present');
    t.assert(html.includes('id="at-insp-travel-helper-title"') &&
      html.includes('aria-labelledby="at-insp-travel-helper-title"'),
      'the region is labelled by its own title');
    t.assert(html.includes('Travel Helper'), 'the title renders');
    t.assert(html.includes('data-bind="at-insp-travel-helper-body"'),
      'the body bind node the list is painted into exists');
    t.assert(calls.renderAdviceList === 1, 'renderAdviceList() called exactly once on mount');
    const body = slot.querySelector('[data-bind="at-insp-travel-helper-body"]');
    t.assert(body && body.innerHTML.includes('panel list'),
      'the body carries the panel\'s own list markup');
    const badge = slot.querySelector('[data-bind="at-insp-travel-helper-badge"]');
    t.assert(badge && badge.textContent === '1 emergency · 2 tips',
      'the head badge counts with the panel\'s own two stat words');
  });

  await tester.group('no panel loaded — head stays, body stays empty', (t) => {
    const { sb } = buildSandbox({ panel: null });
    const slot = buildMockSlot();
    sb.window.mountTravelHelperFull(slot);
    t.assert(slot.innerHTML.includes('Travel Helper'),
      'the head still renders (the widget is not blank)');
    const body = slot.querySelector('[data-bind="at-insp-travel-helper-body"]');
    t.assert(body && body.innerHTML === '',
      'the body is EMPTY rather than a fabricated list');
    const badge = slot.querySelector('[data-bind="at-insp-travel-helper-badge"]');
    t.assert(badge && badge.textContent === '', 'no counts are invented');
  });

  await tester.group('the badge is text, and an empty list carries no counts', (t) => {
    const zero = buildSandbox({ tips: 0, emergency: 0, listHtml: '' });
    const slotA = buildMockSlot();
    zero.sb.window.mountTravelHelperFull(slotA);
    const badgeA = slotA.querySelector('[data-bind="at-insp-travel-helper-badge"]');
    t.assert(badgeA && badgeA.textContent === '',
      'a trip with nothing to say shows no badge, not "0 tips"');
    t.assert(!/textContent\s*=\s*_listHtml/.test(mjsSrc),
      'the badge is assigned as text, never as markup');
    t.assert(/badge\.textContent = _badge\(\)/.test(mjsSrc),
      'badge assignment is through textContent');
  });

  await tester.group('unmount clears the slot', (t) => {
    const { sb } = buildSandbox({});
    const slot = buildMockSlot();
    sb.window.mountTravelHelperFull(slot);
    t.assert(slot.innerHTML.length > 0, 'mounted first');
    sb.window.unmountTravelHelperFull(slot);
    t.assert(slot.innerHTML === '', 'unmount clears the slot');
  });

  await tester.group('i18n — title resolves EN + ES through globalT', (t) => {
    const en = buildSandbox({ locale: 'en' });
    const slotEn = buildMockSlot();
    en.sb.window.mountTravelHelperFull(slotEn);
    t.assert(slotEn.innerHTML.includes('data-i18n="travelHelper.panel.title"'),
      'the static title carries its dict key for the shell walker');
    t.assert(slotEn.innerHTML.includes('Travel Helper'), 'English title rendered');

    const es = buildSandbox({ locale: 'es' });
    const slotEs = buildMockSlot();
    es.sb.window.mountTravelHelperFull(slotEs);
    t.assert(slotEs.innerHTML.includes('Ayuda en viaje'), 'Spanish title rendered');
    t.assert(!slotEs.innerHTML.includes("'travelHelper."),
      'no unresolved key leaks into the markup');

    t.assert(dictSrc.includes("'travelHelper.panel.title': 'Travel Helper'") &&
      dictSrc.includes("'travelHelper.panel.title': 'Ayuda en viaje'"),
      'both locales carry the title key the widget renders');
  });

  return tester.report();
}

runTests().then((ok) => {
  process.exit(ok ? 0 : 1);
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
