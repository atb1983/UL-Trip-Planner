/**
 * TipsWidget.tests.js — dashboard "Today's Tips" widget tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount renders 3 tip cards with locale-resolved text.
 *   3. Meta label shows "3 tips".
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/TipsWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TipsWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-tips',
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^\"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      return null;
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _fingerprint: fp,
        _clickHandlers: self._clickHandlers,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    BaseWidget: {
      header(emoji, title, meta, opts) {
        const key = opts && opts.i18nKey;
        const entry = key && i18n[key];
        const displayTitle = entry ? (entry[locale] || entry.en || title) : title;
        return '<div class="w-h" id="' + ((opts && opts.titleId) || '') + '">' +
          '<span class="w-emoji">' + emoji + '</span><span class="w-title">' + displayTitle + '</span>' +
          ((opts && opts.metaHtml) || '') + '</div>';
      },
      container(body, extraClass, opts) {
        return '<div class="widget' + (extraClass ? ' ' + extraClass : '') + '"' +
          (opts && opts.labelledBy ? ' aria-labelledby="' + opts.labelledBy + '"' : '') + '>' + body + '</div>';
      },
    },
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
    'widget.title.todaysTips':         { en: "Today's Tips",              es: 'Consejos de Hoy' },
    'dashboard.widget.tips.title':    { en: "Today's Tips",              es: 'Consejos de Hoy' },
    'dashboard.widget.tips.card1Title': { en: 'Check Trail Conditions', es: 'Revisa las condiciones del sendero' },
    'dashboard.widget.tips.card1Sub':   { en: 'Verify trail status, snow levels, and recent reports before heading out.', es: 'Comprueba el estado del sendero, la nieve y los avisos recientes antes de salir.' },
    'dashboard.widget.tips.card2Title': { en: 'Ten Essentials', es: 'Los diez esenciales' },
    'dashboard.widget.tips.card2Sub':   { en: 'Navigation, headlamp, sun protection, insulation, repair kit, fire, first aid, shelter, food, water.', es: 'Navegación, frontal, protección solar, abrigo, reparación, fuego, primeros auxilios, refugio, comida y agua.' },
    'dashboard.widget.tips.card3Title': { en: 'Leave No Trace', es: 'No dejes rastro' },
    'dashboard.widget.tips.card3Sub':   { en: 'Pack out all trash, respect wildlife, camp on durable surfaces.', es: 'Llévate toda la basura, respeta la fauna y acampa en superficies resistentes.' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TipsWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'TipsWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'TipsWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountTipsWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountTipsWidget');
    t.assert(/window\.unmountTipsWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountTipsWidget');
  });

  await tester.group('mount renders 3 tip cards with locale-resolved text', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsWidget(slot);
    t.assert(slot._innerHTML.includes('tips-widget'),
      'tips template mounted');
    t.assert(slot._innerHTML.includes("Today's Tips"),
      'widget title rendered');
    t.assert(slot._innerHTML.includes('Check Trail Conditions'),
      'card 1 actionable safety tip rendered');
    t.assert(slot._innerHTML.includes('Ten Essentials'),
      'card 2 actionable safety tip rendered');
    t.assert(slot._innerHTML.includes('Leave No Trace'),
      'card 3 actionable safety tip rendered');
    t.assert(slot._innerHTML.includes('Pack out all trash, respect wildlife, camp on durable surfaces.'),
      'card copy matches the full safety tips panel');
    t.assert(slot._innerHTML.indexOf('Set your home base') === -1,
      'stale home-location onboarding reminder is removed');
    t.assert(slot._innerHTML.indexOf('Add an API key') === -1,
      'stale API-key onboarding reminder is removed');
  });

  await tester.group('meta label shows "3 tips"', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsWidget(slot);
    const metaEl = slot.querySelector('[data-bind="tips-meta"]');
    t.assert(metaEl, 'meta data-bind element exists in slot');
    t.assert(metaEl && metaEl.textContent === '3 tips',
      'meta label shows "3 tips"');
  });

  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.includes('Consejos de Hoy'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.includes('Revisa las condiciones del sendero'),
      'locale=es: trail-conditions tip renders Spanish');
    t.assert(slot._innerHTML.includes('Los diez esenciales'),
      'locale=es: Ten Essentials tip renders Spanish');
    t.assert(slot._innerHTML.includes('No dejes rastro'),
      'locale=es: Leave No Trace tip renders Spanish');
    t.assert(slot._innerHTML.indexOf("Today's Tips") === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('unmountTipsWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountTipsWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
