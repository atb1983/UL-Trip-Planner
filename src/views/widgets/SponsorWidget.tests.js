/**
 * SponsorWidget.tests.js — dashboard "Sponsored Gear" compact widget tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached contract.
 *   2. Mount renders the 1:1 compact card with sponsor content + CTA.
 *   3. CTA link points to the sponsor URL (target=_blank, noopener).
 *   4. Tap/click routes to right-panel SponsorFullWidget via globalShowPanel.
 *   5. Unmount clears slot + locale folding en/es.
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
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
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
  const handlers = {};
  const slot = {
    id: 'slot-sponsor',
    _innerHTML: '',
    _attrs: {},
    _handlers: handlers,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v);
      this._card = null;
    },
    getAttribute(k) { return this._attrs[k] || null; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
    removeAttribute(k) { delete this._attrs[k]; },
    addEventListener(type, fn) {
      if (!handlers[type]) handlers[type] = [];
      handlers[type].push(fn);
    },
    querySelector(sel) {
      if (sel === '.sponsor-widget') {
        if (!this._root) {
          const rootHandlers = {};
          this._root = {
            _rootHandlers: rootHandlers,
            addEventListener(type, fn) {
              if (!rootHandlers[type]) rootHandlers[type] = [];
              rootHandlers[type].push(fn);
            },
            trigger(type, evt) {
              if (rootHandlers[type]) {
                rootHandlers[type].forEach(fn => fn(evt || { target: this }));
              }
            }
          };
        }
        return this._root;
      }
      if (sel === '.sp-compact-card' || sel === '#compact-card') {
        if (!this._card) {
          const cardHandlers = {};
          this._card = {
            _cardHandlers: cardHandlers,
            addEventListener(type, fn) {
              if (!cardHandlers[type]) cardHandlers[type] = [];
              cardHandlers[type].push(fn);
            },
            trigger(type, evt) {
              if (cardHandlers[type]) {
                cardHandlers[type].forEach(fn => fn(evt || { target: this }));
              }
            },
            querySelector() { return null; },
            querySelectorAll() { return []; },
            style: { setProperty() {} },
            setAttribute() {},
            getAttribute() { return '0'; }
          };
        }
        return this._card;
      }
      return null;
    },
    querySelectorAll() { return []; },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const openedPanels = [];
  const win = {
    localStorage: { getItem() { return locale; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    matchMedia() { return { matches: false }; },
    addEventListener() {},
    globalShowPanel: function (panelName) { openedPanels.push(panelName); },
    _openedPanels: openedPanels,
    console: console,
    BaseWidget: {
      header: function (emoji, title, meta, opts2) {
        const i18nKey = opts2 && opts2.i18nKey;
        let displayTitle = title;
        if (i18nKey && win.i18nDict && win.i18nDict[i18nKey]) {
          const entry = win.i18nDict[i18nKey];
          displayTitle = entry[locale] || entry.en || title;
        }
        return '<div class="w-h" id="' + ((opts2 && opts2.titleId) || '') + '"><span class="w-emoji">' + emoji + '</span><span class="w-title">' + displayTitle + '</span></div>';
      },
      container: function (body, extraClass, cOpts) {
        return '<div class="widget' + (extraClass ? ' ' + extraClass : '') + '" role="region"' +
          (cOpts && cOpts.labelledBy ? ' aria-labelledby="' + cOpts.labelledBy + '"' : '') +
          (cOpts && cOpts.onclick ? ' onclick="' + cOpts.onclick + '"' : '') + '>' + body + '</div>';
      }
    },
    WidgetRegistry: {
      register: function () {},
      has: function () { return false; }
    }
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
    'widget.title.sponsoredGear': { en: 'Sponsored Gear', es: 'Equipo Patrocinado' },
    'sponsorSlideshow.pill': { en: 'SPONSORED', es: 'PATROCINADO' },
    'sponsorSlideshow.cta': { en: 'Shop Now ↗', es: 'Comprar Ahora ↗' },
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
    t.assert(mjsSrc.includes('11627_thermarest_neoair_xlite_nxt_solarflare_regular_angle.jpg'), 'Therm-a-Rest uses the current Shopify asset');
    t.assert(mjsSrc.includes('10955_msr_pocketrocketdeluxe_1.jpg'), 'MSR uses the current Shopify asset');
    t.assert(mjsSrc.includes('Zpacks-PlexSolo-3-olive_'), 'Zpacks uses the current Shopify asset');
    t.assert(!/f1c40f/.test(mjsSrc),
      'legacy flat-yellow #f1c40f removed');
    t.assert(/sponsor-widget/.test(mjsSrc),
      'container class sponsor-widget present');
    t.assert(!mjsSrc.includes('sp-nav-arrow'),
      'in-card navigation arrows removed to match mockup 1:1');
    t.assert(!mjsSrc.includes('sp-carousel-dots'),
      'in-card carousel dots removed to match mockup 1:1');
  });

  await tester.group('mount renders the 1:1 compact card with sponsor content', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorWidget(slot);
    t.assert(slot._innerHTML.includes('sponsor-widget'), 'renders widget card class');
    t.assert(slot._innerHTML.includes('sp-compact-card'), 'renders compact card matching mockup');
    t.assert(slot._innerHTML.includes('sp-compact-stage'), 'renders dedicated compact product stage');
    t.assert(slot._innerHTML.includes('class="sp-compact-photo"'), 'renders the sponsored product photo');
    t.assert(slot._innerHTML.includes('cdn.shopify.com/s/files/1/3004/4846/products/hyperlite-mountain-gear-shelters-ultamid-2'), 'uses current Shopify-hosted product image');
    t.assert(slot._innerHTML.includes('sp-compact-ambient-glow'), 'product stage includes ambient glow');
    t.assert(slot._innerHTML.includes('sp-compact-pedestal'), 'product stage includes pedestal drop shadow');
    t.assert(slot._innerHTML.includes('sp-compact-brand'), 'brand text element is present');
    t.assert(slot._innerHTML.includes('widget-sponsor-badge'), 'renders SPONSORED badge');
    t.assert(slot._innerHTML.includes('sp-category-pill'), 'renders category pill');
    t.assert(slot._innerHTML.includes('sp-weight-pill'), 'renders weight pill');
    t.assert(slot._innerHTML.includes('btn-shop-cta'), 'renders CTA link button');
    t.assert(slot.getAttribute('data-sp-slot-key'), 'stores slot key attribute for timer cleanup');
  });

  await tester.group('CTA link points to the sponsor URL securely', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorWidget(slot);
    t.assert(slot._innerHTML.includes('hyperlitemountaingear.com/products/ultamid-2-ultralight-pyramid-tent'),
      'CTA href references the current first sponsor product handle');
    t.assert(slot._innerHTML.includes('target="_blank"'), 'CTA opens in new tab');
    t.assert(slot._innerHTML.includes('rel="noopener noreferrer nofollow"'),
      'CTA has noopener noreferrer nofollow for security');
    t.assert(slot._innerHTML.includes('aria-label="View UltaMid 2 Pyramid Tent at Hyperlite Mountain Gear"'),
      'CTA has product-specific accessible name');
    t.assert(!slot._innerHTML.includes('javascript:'), 'rendered links contain no unsafe javascript protocol');
  });

  await tester.group('tap/click on widget opens SponsorFull in right panel', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorWidget(slot);
    t.assert(!slot._innerHTML.includes('onclick='),
      'container has NO inline onclick handler (wired via addEventListener)');
    const root = slot.querySelector('.sponsor-widget');
    t.assert(root && root._rootHandlers['click'], 'mount wires container click via addEventListener');
    root.trigger('click', {});
    t.assert(sb.sandbox.window._openedPanels.includes('sponsor'),
      'container click opens sponsor full panel via globalShowPanel');
    const card = slot.querySelector('.sp-compact-card');
    t.assert(card && card._cardHandlers['click'], 'card has click event handler');
    card.trigger('click', { target: { closest: () => null } });
    t.assert(sb.sandbox.window._openedPanels.length >= 2,
      'card click also opens sponsor full panel');
  });

  await tester.group('locale folding — es renders Spanish without English leak', (t) => {
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.includes('Equipo Patrocinado'), 'locale=es: widget title renders Spanish');
    t.assert(slot._innerHTML.includes('PATROCINADO'), 'locale=es: SPONSORED pill renders Spanish');
    t.assert(slot._innerHTML.indexOf('Sponsored Gear') === -1, 'locale=es does NOT leak English title');
  });

  await tester.group('unmountSponsorWidget clears the slot', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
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
