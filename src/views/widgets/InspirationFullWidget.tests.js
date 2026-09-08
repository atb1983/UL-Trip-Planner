/**
 * InspirationFullWidget.tests.js — real-data sourcing regression coverage.
 *
 * The Full panel used to render a hardcoded curated pool; it now builds its
 * list from the SAME favourites/discovery source the compact Inspiration
 * widget uses (getPlaces → formatPlace), falling back to the curated pool
 * only when the user has no saved places.
 *
 * Run: node src/views/widgets/InspirationFullWidget.tests.js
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
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) this.passed++;
    else {
      this.failed++;
      this.failures.push(msg);
      console.log(`  ✗ ${msg}`);
    }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const source = fs.readFileSync(path.join(__dirname, 'InspirationFullWidget.mjs'), 'utf8');

// The module imports getPlaces/formatPlace from the compact widget. Tests
// strip the import (vm executes classic scripts) and inject equivalent
// functions as sandbox globals — the module-scope calls resolve there.
function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

function buildSlot() {
  const slot = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(value) { this._innerHTML = String(value); }
  };
  return slot;
}

function runModule(winGlobals) {
  const context = Object.assign({
    console,
    Date,
    Math,
    JSON,
    Array,
    String,
    Number,
    Object,
    RegExp
  }, winGlobals || {});
  context.window = context; // module reads window.* guarded
  vm.createContext(context);
  vm.runInContext(stripEsm(source), context, { filename: 'InspirationFullWidget.mjs' });
  return context;
}

(async () => {
  const tester = new SimpleTester();

  await tester.group('real favourites/discovery data wins over the curated pool', (t) => {
    const ctx = runModule({
      getPlaces() {
        return [
          { name: 'Sierra de Gredos', region: 'Spain', desc: 'Granite ridges', emoji: '🏔️', image: '' },
          { name: 'Camino del Norte', region: 'Spain', desc: 'Coastal trail', emoji: '🌊', image: '' }
        ];
      },
      formatPlace(p) {
        return { title: p.name, location: p.region, sub: p.desc, emoji: p.emoji, image: p.image };
      }
    });
    const slot = buildSlot();
    ctx.mountInspirationFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('Sierra de Gredos') !== -1, 'featured card shows the first real saved place');
    t.assert(html.indexOf('Camino del Norte') !== -1, 'list shows the second real saved place');
    t.assert(html.indexOf('2 saved destinations') !== -1, 'sub-line reports the real source count');
    t.assert(html.indexOf('Chamonix') === -1, 'curated pool is NOT rendered when real data exists');
  });

  await tester.group('curated pool fallback when the user has no saved places', (t) => {
    const ctx = runModule({
      getPlaces() { return []; },
      formatPlace() { return null; }
    });
    const slot = buildSlot();
    ctx.mountInspirationFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('8 curated destinations') !== -1, 'sub-line reports the curated fallback');
    t.assert(html.indexOf('Chamonix') !== -1, 'curated pool renders when no real data exists');
  });

  await tester.group('user-derived names are escaped at the innerHTML boundary', (t) => {
    const ctx = runModule({
      getPlaces() {
        return [{ name: 'Mountain <script>alert(1)</script>', region: 'Valley & Co', desc: 'Desc "quoted"', emoji: '🏔️', image: '' }];
      },
      formatPlace(p) {
        return { title: p.name, location: p.region, sub: p.desc, emoji: p.emoji, image: p.image };
      }
    });
    const slot = buildSlot();
    ctx.mountInspirationFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('<script>') === -1, 'no raw <script> tag in output');
    t.assert(html.indexOf('&lt;script&gt;') !== -1, 'name is HTML-escaped');
    t.assert(html.indexOf('Valley &amp; Co') !== -1, 'ampersand in region is escaped');
  });

  const ok = tester.report();
  process.exitCode = ok ? 0 : 1;
})();