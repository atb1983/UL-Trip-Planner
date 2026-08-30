/**
 * AlpineConditionsWidget.tests.js — Alpine Conditions & Summit Lapse Rate widget tests.
 * ===================================================================================
 *
 * Tests:
 *   1. Module structure & exports
 *   2. BaseWidget chrome compliance (header + container + labelledBy)
 *   3. Mount rendering (Dual Telemetry Cards, glanceable pills, mini preview)
 *   4. Dual-View Toggle (Telemetry Cards vs Mountain Profile view)
 *   5. Interactive physics calculation (Lapse Delta, Wind Chill, Pressure, O2%)
 *   6. Degraded / Demo mode detection
 *   7. Unmount & cleanup
 *
 * Run: node src/views/widgets/AlpineConditionsWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'AlpineConditionsWidget.mjs'), 'utf8');

function createMockElement(tag) {
  const listeners = {};
  const attrs = {};
  const classes = new Set();
  const children = [];

  return {
    tagName: (tag || 'div').toUpperCase(),
    style: {},
    className: '',
    _innerHTML: '',
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c); else classes.add(c);
        } else if (force) classes.add(c); else classes.delete(c);
      }
    },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    get textContent() { return this._textContent !== undefined ? this._textContent : this._innerHTML.replace(/<[^>]+>/g, ''); },
    set textContent(v) { this._textContent = String(v); },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    trigger(type, ev) {
      if (listeners[type]) listeners[type].forEach(fn => fn(ev || {}));
    },
    appendChild(child) { children.push(child); return child; },
    querySelector(selector) {
      if (selector === '#ac-view-toggle-btn') return this._toggleBtn || (this._toggleBtn = createMockElement('button'));
      if (selector === '#ac-view-telemetry') return this._viewTelemetry || (this._viewTelemetry = createMockElement('div'));
      if (selector === '#ac-view-profile') return this._viewProfile || (this._viewProfile = createMockElement('div'));
      if (selector === '#ac-elev-slider') return this._slider || (this._slider = createMockElement('input'));
      if (selector === '#ac-summit-temp') return this._summitTemp || (this._summitTemp = createMockElement('div'));
      if (selector === '#ac-chill-val') return this._chillVal || (this._chillVal = createMockElement('strong'));
      if (selector === '#ac-summit-gust') return this._summitGust || (this._summitGust = createMockElement('span'));
      if (selector === '#ac-summit-press') return this._summitPress || (this._summitPress = createMockElement('span'));
      if (selector === '#ac-summit-o2') return this._summitO2 || (this._summitO2 = createMockElement('span'));
      if (selector === '#ac-slider-val') return this._sliderVal || (this._sliderVal = createMockElement('span'));
      if (selector === '#ac-gain-display') return this._gainDisp || (this._gainDisp = createMockElement('span'));
      if (selector === '#ac-pressure-trend') return this._pressureTrend || (this._pressureTrend = createMockElement('div'));
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.ac-chip-btn') {
        if (!this._chipBtns) {
          this._chipBtns = [1420, 2250, 3240, 4421].map(e => {
            const b = createMockElement('button');
            b.setAttribute('data-elev', String(e));
            return b;
          });
        }
        return this._chipBtns;
      }
      return [];
    }
  };
}

function runSandbox(customGlobals = {}) {
  const registered = {};
  const mockBaseWidget = {
    header: (emoji, title, meta, opts) => {
      opts = opts || {};
      const metaHtml = opts.metaHtml != null ? opts.metaHtml : (meta || '');
      return `<div class="w-h"><span class="w-emoji">${emoji}</span><span class="w-title" id="${opts.titleId || ''}">${title}</span>${metaHtml}${opts.actionsHtml ? `<span class="widget-actions">${opts.actionsHtml}</span>` : ''}</div>`;
    },
    container: (body, extraClass, opts) => {
      opts = opts || {};
      return `<div class="widget ${extraClass || ''}" role="region" aria-labelledby="${opts.labelledBy || ''}">${body}</div>`;
    }
  };

  const sandbox = {
    console: console,
    window: {
      BaseWidget: mockBaseWidget,
      WidgetRegistry: {
        register: (name, desc) => { registered[name] = desc; }
      },
      PluginKeyAvailability: {
        computeStatus: () => ({ available: true, demo: false, keyName: 'openweather', reason: 'server-status' })
      },
      ...customGlobals
    },
    document: {
      createElement: (tag) => createMockElement(tag)
    }
  };
  sandbox.window.window = sandbox.window;
  sandbox.window.document = sandbox.document;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(stripEsm(mjsSrc), ctx);
  return { sandbox: sandbox.window, registered };
}

const tester = new SimpleTester();

(async function () {
  await tester.group('1. Module Structure & Registration', (t) => {
    const { sandbox, registered } = runSandbox();
    t.assert(typeof sandbox.mountAlpineConditionsWidget === 'function', 'mountAlpineConditionsWidget exported on window');
    t.assert(typeof sandbox.unmountAlpineConditionsWidget === 'function', 'unmountAlpineConditionsWidget exported on window');
    t.assert(typeof sandbox.refreshAlpineConditionsWidget === 'function', 'refreshAlpineConditionsWidget exported on window');
    t.assert(registered.AlpineConditions != null, 'Registered in WidgetRegistry as AlpineConditions');
    t.assert(typeof registered.AlpineConditions.mount === 'function', 'WidgetRegistry entry has mount');
  });

  await tester.group('2. BaseWidget Compliance & Mounting', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountAlpineConditionsWidget(slot);

    t.assert(slot.innerHTML.includes('alpine-conditions-widget'), 'Rendered with alpine-conditions-widget class');
    t.assert(slot.innerHTML.includes('aria-labelledby="alpine-conditions-title"'), 'Complies with BaseWidget ARIA labelledBy');
    t.assert(slot.innerHTML.includes('Alpine Conditions &amp; Summit Lapse Rate') || slot.innerHTML.includes('Alpine Conditions'), 'Rendered title in header');
    t.assert(slot.innerHTML.includes('ac-mini-preview'), 'Included collapsed mini-preview state');
    t.assert(slot.innerHTML.includes('ac-telemetry-grid'), 'Included dual telemetry cards');
    t.assert(slot.innerHTML.includes('ac-mountain-stage-wrap'), 'Included mountain profile SVG stage');
    t.assert(!slot.innerHTML.includes('w-meta warning'), 'No demo badge when the weather key is configured');
    t.assert(slot.innerHTML.includes('LAPSE ENGINE'), 'Non-demo header keeps the LAPSE ENGINE meta badge');
    // User request ("this is pushed downwards"): the view toggle lives in the
    // canonical header actions slot (round .widget-action-btn, same as the
    // Forecast 📈 trend toggle) — NOT in the body top-bar where narrow cards
    // wrapped it below the telemetry badges.
    // The mock doesn't parse innerHTML, so locate the header actions span in
    // the raw string and prove the toggle is rendered right inside it (the
    // body's ac-top-bar CSS only ever appears in the injected <style> block).
    const actionsIdx = slot.innerHTML.indexOf('<span class="widget-actions">');
    const toggleIdx = slot.innerHTML.indexOf('id="ac-view-toggle-btn"');
    t.assert(slot.innerHTML.includes('widget-actions') && slot.innerHTML.includes('widget-action-btn'),
      'View toggle rendered in the canonical header actions slot (widget-action-btn)');
    t.assert(actionsIdx !== -1 && toggleIdx !== -1 && toggleIdx > actionsIdx
      && toggleIdx < slot.innerHTML.indexOf('<div class="ac-body">'),
      'Toggle button sits in the header actions slot, ABOVE the body ac-top-bar row');
    // AGENTS.md §5.2 / WCAG 2.5.5: the canonical header action button must
    // meet the 44×44px minimum touch target. The shared .widget-action-btn
    // rule (in _widgets.css) expands the hit area via an inset ::before
    // while keeping the 30px visual circle (mini-card height stays 84px).
    const widgetCss = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'styles', 'styles', '_widgets.css'), 'utf8');
    t.assert(/^\.widget \.widget-action-btn\s*\{[\s\S]*?position:\s*relative;/m.test(widgetCss)
      && /^\.widget \.widget-action-btn::before\s*\{[\s\S]*?inset:\s*-7px;/m.test(widgetCss),
      'shared .widget-action-btn expands to a 44×44 touch target (inset ::before)');
  });

  await tester.group('3. Dual-View Toggle Interaction', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountAlpineConditionsWidget(slot);

    const toggleBtn = slot.querySelector('#ac-view-toggle-btn');
    const viewTelemetry = slot.querySelector('#ac-view-telemetry');
    const viewProfile = slot.querySelector('#ac-view-profile');

    t.assert(toggleBtn != null, 'Found view toggle button');
    t.assert(slot.innerHTML.includes('aria-pressed="false"'), 'Toggle starts unpressed (aria-pressed=false in header HTML)');

    // Toggle to Mountain Profile
    toggleBtn.trigger('click');
    t.assert(viewTelemetry.style.display === 'none', 'Telemetry view hidden after 1st click');
    t.assert(viewProfile.style.display === 'flex', 'Profile view displayed after 1st click');
    t.assert(toggleBtn.getAttribute('aria-pressed') === 'true', 'Toggle pressed after switching to profile');
    t.assert(toggleBtn.textContent.trim() === '📊', 'Toggle icon swaps to 📊 (telemetry) when profile is shown');
    t.assert(toggleBtn.classList.contains('active'), 'Toggle carries the active tint in profile view');

    // Toggle back to Telemetry Cards
    toggleBtn.trigger('click');
    t.assert(viewProfile.style.display === 'none', 'Profile view hidden after 2nd click');
    t.assert(viewTelemetry.style.display === 'grid', 'Telemetry view restored after 2nd click');
    t.assert(toggleBtn.getAttribute('aria-pressed') === 'false', 'Toggle unpressed when back on telemetry');
    t.assert(toggleBtn.textContent.trim() === '🏔️', 'Toggle icon returns to 🏔️ (profile) on telemetry view');
    t.assert(!toggleBtn.classList.contains('active'), 'Toggle active tint cleared on telemetry view');
  });

  await tester.group('4. Interactive Physics Calculation', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    // Base = 1420m (16.0°C), Target = 3240m (+1820m gain -> delta = -11.83°C -> summit = 4.17°C)
    sandbox.mountAlpineConditionsWidget(slot, { baseElev: 1420, baseTemp: 16.0, targetElev: 3240 });

    t.assert(slot.innerHTML.includes('4.2°C'), 'Calculated correct summit lapse temperature (~4.2°C)');

    const summitTemp = slot.querySelector('#ac-summit-temp');
    const chipBtns = slot.querySelectorAll('.ac-chip-btn');
    // Click Mount Whitney 4,421m (+3001m gain -> delta = -19.5°C -> summit = -3.5°C)
    chipBtns[3].trigger('click');
    t.assert(summitTemp.textContent.includes('-3.5°C'), 'Updated physics for Whitney 4,421m (-3.5°C)');
  });

  await tester.group('5. Degraded / Demo Mode Gating (Forecast canon badge)', (t) => {
    // Scenario A: PluginKeyAvailability says weather is demo (no validated
    // OpenWeather key) → the header .w-meta badge flips to the gold "Demo
    // data" pill (same position + styling as Forecast / Insights / Score).
    const { sandbox } = runSandbox({
      PluginKeyAvailability: {
        computeStatus: () => ({ available: false, demo: true, keyName: 'openweather', reason: 'key-missing' })
      }
    });
    const slot = createMockElement('div');
    sandbox.mountAlpineConditionsWidget(slot);

    // User request ("try to show the demo badge in line"): the demo state
    // renders the canonical .plugin-demo-badge (gold capsule + ⚠️ icon, the
    // same in-line badge the Gear Pack / AT hero use) instead of the
    // .w-meta.warning pill.
    t.assert(!slot.innerHTML.includes('w-meta warning'), 'No .w-meta.warning pill (replaced by the in-line plugin-demo-badge)');
    t.assert(slot.innerHTML.includes('plugin-demo-badge') && slot.innerHTML.includes('plugin-demo-badge-icon'), 'Renders the canonical in-line .plugin-demo-badge (with icon) when weather key is missing');
    t.assert(slot.innerHTML.includes('Demo data'), 'Badge carries the canonical Demo data label');
    t.assert(slot.innerHTML.includes('data-gp-action="demo-api-keys"'), 'Badge uses the canonical data-gp-action="demo-api-keys" action seam');
    t.assert(!slot.innerHTML.includes('wt-demo-banner') && !slot.innerHTML.includes('DEMO MODE'), 'Legacy body demo banner removed');
    // The badge must sit in the header (.w-h), NOT in the body. lastIndexOf
    // skips the .ac-mini-preview rule inside the inline <style>.
    const badgeIdx = slot.innerHTML.indexOf('plugin-demo-badge');
    const headerIdx = slot.innerHTML.indexOf('class="w-h"');
    const bodyIdx = slot.innerHTML.lastIndexOf('ac-mini-preview');
    t.assert(headerIdx !== -1 && badgeIdx > headerIdx && badgeIdx < bodyIdx,
      'Badge renders in the header meta position, above the body');

    // Scenario B: key configured (available:true) → NO demo badge.
    const { sandbox: sb2 } = runSandbox({
      PluginKeyAvailability: {
        computeStatus: () => ({ available: true, demo: false, keyName: 'openweather', reason: 'server-status' })
      }
    });
    const slot2 = createMockElement('div');
    sb2.mountAlpineConditionsWidget(slot2);
    t.assert(!slot2.innerHTML.includes('w-meta warning'), 'No demo badge when the weather key is configured');
  });

  await tester.group('6. Unmount Cleanup', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountAlpineConditionsWidget(slot);
    t.assert(slot.innerHTML.length > 0, 'Slot populated on mount');

    sandbox.unmountAlpineConditionsWidget(slot);
    t.assert(slot.innerHTML === '', 'Slot innerHTML cleared on unmount');
  });

  await tester.group('7. Pressure Trend Row (PR-TF.7)', (t) => {
    // Fake BarometricTrend: in-memory samples + deterministic trend result.
    const samples = [
      { t: Date.now() - 6 * 3600_000, hpa: 1013 },
      { t: Date.now() - 3600_000, hpa: 1010.9 }
    ];
    const fakeBT = {
      STORAGE_KEY: 'td_pressure_history',
      recordSample: (hpa) => { samples.push({ t: Date.now(), hpa }); return samples.length; },
      getSamples: () => samples,
      clearSamples: () => { samples.length = 0; },
      trendOf: () => ({ delta1h: -2.1, delta3h: -2.1, delta6h: null, direction: 'dropping', stormRisk: false, label: 'Dropping' }),
      sparklineSvg: (s, o) => `<svg class="ac-trend-svg" width="${o && o.width || 120}"></svg>`
    };
    const { sandbox } = runSandbox({ BarometricTrend: fakeBT });
    const slot = createMockElement('div');
    sandbox.mountAlpineConditionsWidget(slot);

    const trendEl = slot.querySelector('#ac-pressure-trend');
    t.assert(trendEl != null, 'Trend row element exists in the mock DOM');
    t.assert(trendEl.innerHTML.includes('<svg'), 'Sparkline rendered into the trend row');
    t.assert(trendEl.innerHTML.includes('ac-trend-chip'), 'Trend chip rendered');
    t.assert(/hPa\/3h/.test(trendEl.innerHTML), 'Trend chip carries the ΔhPa/3h readout');
    t.assert(samples.length >= 3, 'Mount recorded the current pressure as a sample');

    // Storm-signal path: force stormRisk through the same fake.
    const fakeStorm = Object.assign({}, fakeBT, {
      trendOf: () => ({ delta1h: -4.0, delta3h: -4.0, delta6h: null, direction: 'dropping-fast', stormRisk: true, label: 'Dropping fast' })
    });
    const { sandbox: sb2 } = runSandbox({ BarometricTrend: fakeStorm });
    const slot2 = createMockElement('div');
    sb2.mountAlpineConditionsWidget(slot2);
    const stormEl = slot2.querySelector('#ac-pressure-trend');
    t.assert(stormEl.innerHTML.includes('storm'), 'Storm signal surfaced in the chip');
    t.assert(stormEl.innerHTML.includes('ac-trend-chip storm'), 'Chip carries the storm styling class');

    // Degraded path: no BarometricTrend bridge → row hides, no crash.
    const { sandbox: sb3 } = runSandbox();
    const slot3 = createMockElement('div');
    sb3.mountAlpineConditionsWidget(slot3);
    t.assert(slot3.querySelector('#ac-pressure-trend').style.display === 'none',
      'Trend row hidden (no crash) when BarometricTrend is absent');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
