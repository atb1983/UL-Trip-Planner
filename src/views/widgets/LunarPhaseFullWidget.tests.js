/**
 * LunarPhaseFullWidget.tests.js — next-7-nights strip data-binding tests.
 *
 * Audit fix (P-R4.5): the 7-day strip previously rendered the same hard-coded
 * 🌒 glyph for every night with no illumination / phase / stargazing data, so
 * it was decorative only. These tests pin the bound per-day rendering.
 *
 * Run:    node src/views/widgets/LunarPhaseFullWidget.tests.js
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
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'LunarPhaseFullWidget.mjs'), 'utf8');

// Deterministic fake LunarUtils: consecutive days always produce different
// illumination + glyphs, so the strip's per-day binding is verifiable.
const FAKE_LUNAR = {
  lunarFrac: function (ts) { return ((ts % 29530) / 29530); },
  lunarIllum: function (f) { return Math.round(((1 - Math.cos(2 * Math.PI * f)) / 2) * 100); },
  lunarGlyph: function (f) { return 'G' + Math.round(f * 8); },
  lunarPhaseName: function (f) { return 'Phase' + Math.round(f * 8); },
  stargazingLabel: function (il) { return { label: il <= 20 ? 'Ideal' : 'Moderate', color: il <= 20 ? '#10b981' : '#f59e0b' }; },
};

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _rawByFp: {},
    set innerHTML(v) { this._innerHTML = String(v); },
    get innerHTML() { return this._innerHTML; },
    querySelector(sel) {
      if (sel === '#at-insp-lunar-calendar') {
        const self = this;
        return {
          set innerHTML(v) { self._rawByFp['cal'] = String(v); },
          get innerHTML() { return self._rawByFp['cal'] || ''; },
        };
      }
      const bindMatch = /^\[data-bind="([^"]+)"\]$/.exec(sel);
      if (bindMatch) {
        if (this._innerHTML.indexOf('data-bind="' + bindMatch[1] + '"') === -1) return null;
        const self = this;
        return {
          set textContent(v) { self._rawByFp['bind:' + bindMatch[1]] = String(v); },
          get textContent() { return self._rawByFp['bind:' + bindMatch[1]] || ''; },
        };
      }
      return null;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const win = {
    console: console,
    atReadTripDraft: opts.atReadTripDraft || function () { return null; },
    atComputeLunarPhase: opts.atComputeLunarPhase || function () { return null; },
    LunarUtils: opts.lunarUtils === undefined ? FAKE_LUNAR : opts.lunarUtils,
    WidgetRegistry: { register: function () {} },
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('LunarPhaseFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountLunarPhaseFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountLunarPhaseFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('LunarPhaseFull'/.test(mjsSrc), 'WidgetRegistry.register called');
    t.assert(/LUNAR_FULL_CSS/.test(mjsSrc) && /'<style>' \+ LUNAR_FULL_CSS/.test(mjsSrc),
      'widget carries its own grid styling inline (sibling-widget pattern)');
    t.assert(/LU\.lunarFrac/.test(mjsSrc) && /LU\.lunarIllum/.test(mjsSrc) && /LU\.stargazingLabel/.test(mjsSrc),
      'the strip is bound to per-day LunarUtils data (illumination + stargazing)');
    t.assert(/at-insp-lunar-cal-today/.test(mjsSrc), 'today is marked in the strip');
  });

  await tester.group('mount renders card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLunarPhaseFull(slot);
    t.assert(slot._innerHTML.indexOf('Lunar Forecast') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('at-insp-lunar-calendar') !== -1, 'renders calendar container');
    t.assert(slot._innerHTML.indexOf('<style>') !== -1, 'inline styles travel with the template');
  });

  await tester.group('next-7-nights strip is bound to per-day data', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLunarPhaseFull(slot);
    const cal = slot._rawByFp['cal'] || '';
    t.assert(cal.indexOf('Next 7 Nights') !== -1, 'strip header rendered');
    const dayCells = cal.match(/class="at-insp-lunar-cal-day/g) || [];
    t.assert(dayCells.length === 7, 'renders 7 day cells (got ' + dayCells.length + ')');
    t.assert(/at-insp-lunar-cal-today/.test(cal), 'today marker present');
    const glyphs = cal.match(/class="ci"[^>]*>([^<]+)</g) || [];
    const uniqueGlyphs = new Set(glyphs.map(g => g.replace(/^[^>]*>/, '').replace(/<$/, '')));
    t.assert(uniqueGlyphs.size >= 2, 'nights show different moon glyphs (bound, not a static 🌒 every night)');
    t.assert((cal.match(/class="cp">\d+%</g) || []).length === 7, 'every night shows its illumination %');
    t.assert((cal.match(/class="csq"/g) || []).length === 7, 'every night shows a stargazing quality dot');
    t.assert((cal.match(/>G\d+</g) || []).length >= 2, 'glyphs come from LunarUtils (deterministic fake)');
  });

  await tester.group('strip falls back to static glyph without LunarUtils', (t) => {
    const sb = buildSandbox({ lunarUtils: null });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLunarPhaseFull(slot);
    const cal = slot._rawByFp['cal'] || '';
    t.assert((cal.match(/class="ci">\uD83C\uDF12<\/span>/g) || []).length === 7,
      'no LunarUtils → all 7 nights fall back to the static moon glyph (graceful)');
  });

  const ok = tester.report();
  process.exitCode = ok ? 0 : 1;
}

runTests();
