/**
 * SponsorWidget.tests.js — dashboard "Sponsored Gear" carousel tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached contract.
 *   2. Mount renders the carousel card with sponsor content + CTA.
 *   3. CTA link points to the sponsor URL (target=_blank, noopener).
 *   4. Slide indicators (dots) render for every sponsor.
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
  const slot = {
    id: 'slot-sponsor',
    _innerHTML: '',
    _attrs: {},
    _handlers: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    getAttribute(k) { return this._attrs[k] || null; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
    removeAttribute(k) { delete this._attrs[k]; },
    addEventListener(type, fn) {
      if (!this._handlers[type]) this._handlers[type] = [];
      this._handlers[type].push(fn);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const win = {
    localStorage: { getItem() { return locale; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    matchMedia() { return { matches: false }; },
    addEventListener() {},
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
          (cOpts && cOpts.labelledBy ? ' aria-labelledby="' + cOpts.labelledBy + '"' : '') + '>' + body + '</div>';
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
  });

  await tester.group('mount renders the carousel card with sponsor content', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorWidget(slot);
    t.assert(slot._innerHTML.includes('sponsor-widget'), 'renders widget card class');
    t.assert(slot._innerHTML.includes('sp-carousel'), 'renders carousel region');
    t.assert(slot._innerHTML.includes('sp-hero-card'), 'renders hero card');
    t.assert(slot._innerHTML.includes('sp-hero-img-wrap'), 'renders a dedicated image stage');
    t.assert(slot._innerHTML.includes('class="sp-hero-img"'), 'renders the sponsored image');
    t.assert(slot._innerHTML.includes('cdn.shopify.com/s/files/1/3004/4846/products/hyperlite-mountain-gear-shelters-ultamid-2'), 'uses the current Shopify-hosted product image rather than a stale storefront asset');
    t.assert(!slot._innerHTML.includes('MG-0919_1800x1800.jpg'), 'does not render the retired Hyperlite asset');

    t.assert(/\.sp-hero-card\{[^}]*min-height:302px/.test(slot._innerHTML), 'image-first card has a generous visual stage');
    t.assert(/\.sp-hero-info\{position:absolute;left:0;right:0;bottom:0/.test(slot._innerHTML), 'product details are layered as a bottom caption');
    t.assert(slot._innerHTML.includes('.sp-hero-actions{display:flex;align-items:center;justify-content:flex-end'), 'CTA has a dedicated balanced action row');
    t.assert(slot._innerHTML.includes('.sp-hero-brand{flex:1;min-width:0'), 'brand text can truncate without squeezing the sponsored pill');
    t.assert(slot._innerHTML.includes('.sp-nav-arrow{top:20px;transform:none;'), 'navigation arrows sit on the image band above the bottom caption');
    t.assert(slot._innerHTML.includes('.sp-nav-arrow:hover{transform:scale(1.05)'), 'arrow hover preserves the raised position');
    t.assert(slot._innerHTML.includes('padding:50px 58px 64px'), 'caption reserves side and bottom space around carousel controls');
    t.assert(slot._innerHTML.includes('.sp-carousel-dots{left:50%;right:auto;bottom:10px;transform:translateX(-50%)'), 'slide indicators are centered below the caption');
    t.assert(slot._innerHTML.includes('.sp-carousel-pause-hint{display:none}'), 'pause hint is hidden on narrow cards to avoid crowding indicators');
    t.assert(slot._innerHTML.includes('UltaMid 2'), 'renders first sponsor name');
    t.assert(slot._innerHTML.includes('Hyperlite Mountain Gear'), 'renders sponsor brand');
    t.assert(slot._innerHTML.includes('sp-sponsored-pill'), 'renders SPONSORED pill');
    t.assert(slot._innerHTML.includes('sp-hero-cta'), 'renders CTA link');
    t.assert(slot._innerHTML.includes('sp-carousel-dot'), 'renders slide dots');
    t.assert(slot.getAttribute('data-sp-slot-key'), 'stores slot key attribute for timer cleanup');
  });

  await tester.group('CTA link points to the sponsor URL securely', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorWidget(slot);
    t.assert(slot._innerHTML.includes('hyperlitemountaingear.com/products/ultamid-2-ultralight-pyramid-tent'),
      'CTA href references the current first sponsor product handle');
    t.assert(!slot._innerHTML.includes('hyperlitemountaingear.com/products/ultamid-2"'),
      'CTA does not reference the retired product handle');
    t.assert(slot._innerHTML.includes('target="_blank"'), 'CTA opens in new tab');
    t.assert(slot._innerHTML.includes('rel="noopener noreferrer nofollow"'),
      'CTA has noopener noreferrer nofollow for security');
    t.assert(slot._innerHTML.includes('min-height:44px'),
      'CTA meets the 44px touch-target baseline');
    t.assert(slot._innerHTML.includes('width:44px;height:56px'),
      'arrow controls retain a generous keyboard/touch hit area');
    t.assert(slot._innerHTML.includes('aria-label="View UltaMid 2 at Hyperlite Mountain Gear"'),
      'CTA has a product-specific accessible name');
    t.assert(!slot._innerHTML.includes('javascript:'), 'rendered links contain no unsafe javascript protocol');
    t.assert(!mjsSrc.includes('cascadedesigns.com/cdn/shop/files/'), 'does not retain retired Cascade Designs storefront image paths');
    t.assert(!mjsSrc.includes('zpacks.com/cdn/shop/files/'), 'does not retain retired Zpacks storefront image paths');
  });

  await tester.group('image failure has a product-icon fallback', (t) => {
    t.assert(mjsSrc.includes('data-sp-img="missing"'), 'source includes a missing-image state');
    t.assert(mjsSrc.includes('.sp-hero-card[data-sp-img="missing"] .sp-hero-visual'),
      'missing-image state reveals the product icon fallback');
    t.assert(mjsSrc.includes("img.addEventListener('error'"),
      'image error is handled without leaving a broken image');
    t.assert(/cdn\.shopify\.com\/s\/files\/1\/3004\/4846\/products\/hyperlite-mountain-gear-shelters-ultamid-2/.test(mjsSrc),
      'Hyperlite image points to the verified public Shopify CDN path');
  });

  await tester.group('slide indicators render for every sponsor', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorWidget(slot);
    // Match the dot buttons only — `sp-carousel-dots` (container) must NOT count.
    const dotMatches = slot._innerHTML.match(/class="sp-carousel-dot(\s|")/g) || [];
    t.assert(dotMatches.length === 5, 'renders 5 dots for 5 sponsors (got ' + dotMatches.length + ')');
    t.assert(slot._innerHTML.includes('aria-selected="true"'), 'active dot has aria-selected=true');
    t.assert(slot._innerHTML.includes('--sp-accent:'), 'card carries accent CSS var');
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
