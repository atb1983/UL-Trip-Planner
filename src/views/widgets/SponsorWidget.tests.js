/**
 * SponsorWidget.tests.js — dashboard "Enjoying Trip Dialed?" support card tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount renders support card with coffee emoji + CTA link.
 *   3. CTA link points to Buy Me a Coffee URL.
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/SponsorWidget.tests.js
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

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'SponsorWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-sponsor',
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector() { return null; },
    _mkNode() { return null; },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

function minimalI18nDict() {
  return {
    'dashboard.widget.sponsor.title': { en: 'Enjoying Trip Dialed?',   es: '¿Disfrutando Trip Dialed?' },
    'dashboard.widget.sponsor.body':  { en: 'Support development with a small donation.', es: 'Apoya el desarrollo con una pequeña donación.' },
    'dashboard.widget.sponsor.cta':   { en: '☕ Buy me a coffee',       es: '☕ Invítame un café' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('SponsorWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'SponsorWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'SponsorWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountSponsorWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountSponsorWidget');
    t.assert(/window\.unmountSponsorWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountSponsorWidget');
  });

  await tester.group('mount renders support card with coffee emoji + CTA link', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorWidget(slot);
    t.assert(slot._innerHTML.includes('support-widget'),
      'support template mounted');
    t.assert(slot._innerHTML.includes('Enjoying Trip Dialed?'),
      'widget title rendered');
    t.assert(slot._innerHTML.includes('Support development'),
      'widget body text rendered');
    t.assert(slot._innerHTML.includes('Buy me a coffee'),
      'CTA text rendered');
  });

  await tester.group('CTA link points to Buy Me a Coffee URL', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorWidget(slot);
    t.assert(slot._innerHTML.includes('buymeacoffee.com'),
      'CTA link contains buymeacoffee.com URL');
    t.assert(slot._innerHTML.includes('tripdialed'),
      'CTA link references tripdialed username');
    t.assert(slot._innerHTML.includes('target="_blank"'),
      'CTA opens in new tab');
    t.assert(slot._innerHTML.includes('rel="noopener noreferrer"'),
      'CTA has noopener noreferrer for security');
  });

  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.includes('¿Disfrutando Trip Dialed?'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.includes('Apoya el desarrollo'),
      'locale=es: widget.body renders Spanish');
    t.assert(slot._innerHTML.includes('Invítame un café'),
      'locale=es: widget.cta renders Spanish');
    t.assert(slot._innerHTML.indexOf('Enjoying Trip Dialed?') === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('unmountSponsorWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountSponsorWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
