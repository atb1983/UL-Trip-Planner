/**
 * WeatherTimelineWidget.tests.js — 24h Visual Weather & Trekking Timeline widget tests.
 * ====================================================================================
 *
 * Tests:
 *   1. Module structure & exports
 *   2. BaseWidget chrome compliance (header + container + labelledBy)
 *   3. Mount rendering (Glance HUD, SVG wave, mini preview, day tabs)
 *   4. Multi-day interaction (day 1, day 2, day 3 switching)
 *   5. Hourly column rendering & hover scrub HUD
 *   6. Degraded / Demo mode detection
 *   7. Unmount & cleanup
 *
 * Run: node src/views/widgets/WeatherTimelineWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'WeatherTimelineWidget.mjs'), 'utf8');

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
      if (selector === '#wt-hourly-grid') return this._hourlyGrid || (this._hourlyGrid = createMockElement('div'));
      if (selector === '#wt-hud-depart') return this._hudDepart || (this._hudDepart = createMockElement('div'));
      if (selector === '#wt-hud-camp') return this._hudCamp || (this._hudCamp = createMockElement('div'));
      if (selector === '#wt-hud-cold') return this._hudCold || (this._hudCold = createMockElement('div'));
      if (selector === '#wt-hud-hot') return this._hudHot || (this._hudHot = createMockElement('div'));
      if (selector === '#wt-trek-band') return this._trekBand || (this._trekBand = createMockElement('div'));
      if (selector === '#wt-pin-depart') return this._pinDepart || (this._pinDepart = createMockElement('div'));
      if (selector === '#wt-pin-camp') return this._pinCamp || (this._pinCamp = createMockElement('div'));
      if (selector === '#wt-svg-area') return this._svgArea || (this._svgArea = createMockElement('path'));
      if (selector === '#wt-svg-line') return this._svgLine || (this._svgLine = createMockElement('path'));
      if (selector === '#wt-dot-cold') return this._dotCold || (this._dotCold = createMockElement('div'));
      if (selector === '#wt-dot-hot') return this._dotHot || (this._dotHot = createMockElement('div'));
      if (selector === '#wt-sh-time') return this._shTime || (this._shTime = createMockElement('span'));
      if (selector === '#wt-sh-temp') return this._shTemp || (this._shTemp = createMockElement('strong'));
      if (selector === '#wt-sh-rain') return this._shRain || (this._shRain = createMockElement('strong'));
      if (selector === '#wt-sh-gust') return this._shGust || (this._shGust = createMockElement('strong'));
      if (selector === '#wt-sh-status') return this._shStatus || (this._shStatus = createMockElement('span'));
      if (selector === '#wt-curve-toggle') return this._curveToggle || (this._curveToggle = createMockElement('button'));
      if (selector === '.wt-svg-temp-curve') return this._curveSvg || (this._curveSvg = createMockElement('svg'));
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.wt-day-tab-btn') {
        if (!this._dayBtns) {
          this._dayBtns = [1, 2, 3].map(d => {
            const b = createMockElement('button');
            b.setAttribute('data-day', String(d));
            return b;
          });
        }
        return this._dayBtns;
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
    t.assert(typeof sandbox.mountWeatherTimelineWidget === 'function', 'mountWeatherTimelineWidget exported on window');
    t.assert(typeof sandbox.unmountWeatherTimelineWidget === 'function', 'unmountWeatherTimelineWidget exported on window');
    t.assert(typeof sandbox.refreshWeatherTimelineWidget === 'function', 'refreshWeatherTimelineWidget exported on window');
    t.assert(registered.WeatherTimeline != null, 'Registered in WidgetRegistry as WeatherTimeline');
    t.assert(typeof registered.WeatherTimeline.mount === 'function', 'WidgetRegistry entry has mount');
    t.assert(typeof registered.WeatherTimeline.unmount === 'function', 'WidgetRegistry entry has unmount');
  });

  await tester.group('2. BaseWidget Compliance & Mounting', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot);

    t.assert(slot.innerHTML.includes('weather-timeline-widget'), 'Rendered with weather-timeline-widget class');
    t.assert(slot.innerHTML.includes('aria-labelledby="weather-timeline-title"'), 'Complies with BaseWidget ARIA labelledBy');
    t.assert(slot.innerHTML.includes('24h Trekking Timeline'), 'Rendered title in header');
    t.assert(slot.innerHTML.includes('wt-mini-preview'), 'Included collapsed mini-preview state');
    t.assert(slot.innerHTML.includes('wt-weather-glance-hud'), 'Included 4-metric glanceable HUD');
    t.assert(slot.innerHTML.includes('wt-svg-temp-curve'), 'Included SVG temperature wave curve');
    t.assert(!slot.innerHTML.includes('plugin-demo-badge'), 'No demo badge when the weather key is configured');
  });

  await tester.group('3. Multi-Day Switching Interaction', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot);

    const dayBtns = slot.querySelectorAll('.wt-day-tab-btn');
    t.assert(dayBtns.length === 3, 'Found 3 day switcher tab buttons');

    // Switch to Day 2
    dayBtns[1].trigger('click');
    const hudDepart = slot.querySelector('#wt-hud-depart');
    t.assert(hudDepart.textContent === '06:00 AM', 'Switched to Day 2: depart time updated to 06:00 AM');

    // Switch to Day 3
    dayBtns[2].trigger('click');
    t.assert(hudDepart.textContent === '07:00 AM', 'Switched to Day 3: depart time updated to 07:00 AM');
  });

  await tester.group('3.5 User-request: centered tabs, curve toggle, fixed scrub HUD', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot);

    // Day selector bar is justified center.
    t.assert(slot.innerHTML.includes('wt-day-selector-bar'), 'Day selector bar present');
    const css = slot.innerHTML;
    const barRuleIdx = css.indexOf('.wt-day-selector-bar{');
    t.assert(barRuleIdx !== -1, 'Day selector bar CSS rule present');
    t.assert(/\.wt-day-selector-bar\{[^}]*justify-content:center/.test(css),
      'Day selector bar is justified center (user request)');

    // Temp curve toggle renders and toggles the SVG visibility.
    const toggle = slot.querySelector('#wt-curve-toggle');
    t.assert(toggle != null, 'Temp curve toggle button rendered');
    t.assert(slot.innerHTML.includes('aria-pressed="true"'), 'Toggle starts pressed in markup (curve visible)');
    toggle.setAttribute('aria-pressed', 'true');
    const curveSvg = slot.querySelector('.wt-svg-temp-curve');
    toggle.trigger('click');
    t.assert(toggle.getAttribute('aria-pressed') === 'false', 'Toggle unpressed after click');
    t.assert(curveSvg.classList.contains('wt-curve-hidden'), 'Curve SVG gets wt-curve-hidden class when toggled off');
    toggle.trigger('click');
    t.assert(toggle.getAttribute('aria-pressed') === 'true', 'Toggle pressed again on second click');
    t.assert(!curveSvg.classList.contains('wt-curve-hidden'), 'Curve SVG visible again after second click');

    // Scrub HUD readouts have fixed min-widths (no jitter when values change).
    t.assert(css.includes('.wt-scrub-hud .wt-sh-time{display:inline-block;min-width:120px;}'),
      'Scrub HUD time readout has a fixed min-width (user request)');
    t.assert(css.includes('.wt-scrub-hud .wt-sh-rain{display:inline-block;min-width:120px;}'),
      'Scrub HUD rain readout has a fixed min-width');
    t.assert(slot.innerHTML.includes('class="wt-sh-time"'), 'Time readout carries the wt-sh-time class');
    t.assert(slot.innerHTML.includes('class="wt-sh-rain"'), 'Rain readout carries the wt-sh-rain class');
  });

  await tester.group('4. Degraded / Demo Mode Gating (Forecast canon badge)', (t) => {
    // OpenWeather key) → the header .w-meta badge flips to the gold "Demo
    // data" pill (same position + styling as Forecast / Insights / Score).
    const { sandbox } = runSandbox({
      PluginKeyAvailability: {
        computeStatus: () => ({ available: false, demo: true, keyName: 'openweather', reason: 'key-missing' })
      }
    });
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot);

    t.assert(slot.innerHTML.includes('w-meta warning'), 'Renders the gold .w-meta.warning demo badge when weather key is missing');
    t.assert(slot.innerHTML.includes('Demo data'), 'Badge carries the canonical Demo data label');
    t.assert(!slot.innerHTML.includes('plugin-demo-badge'), 'No separate widget-actions plugin-demo-badge (Forecast canon: the meta badge IS the entry point)');
    t.assert(!slot.innerHTML.includes('data-gp-action="demo-api-keys"'), 'Badge no longer uses the legacy demo-api-keys inline-onclick action');
    t.assert(!slot.innerHTML.includes('wt-demo-banner') && !slot.innerHTML.includes('DEMO MODE'), 'Legacy body demo banner removed');
    // The badge must sit in the header (.w-h), NOT in the body. lastIndexOf
    // skips the .wt-mini-preview rules inside the inline <style>.
    const badgeIdx = slot.innerHTML.indexOf('wt-demo-meta');
    const headerIdx = slot.innerHTML.indexOf('class="w-h"');
    const bodyIdx = slot.innerHTML.lastIndexOf('wt-mini-preview');
    t.assert(headerIdx !== -1 && badgeIdx > headerIdx && badgeIdx < bodyIdx,
      'Badge renders in the header meta position, above the body');

    // Scenario B: key configured (available:true) → NO demo badge.
    const { sandbox: sb2 } = runSandbox({
      PluginKeyAvailability: {
        computeStatus: () => ({ available: true, demo: false, keyName: 'openweather', reason: 'server-status' })
      }
    });
    const slot2 = createMockElement('div');
    sb2.mountWeatherTimelineWidget(slot2);
    t.assert(!slot2.innerHTML.includes('w-meta warning'), 'No demo badge when the weather key is configured');
  });

  await tester.group('5. Unmount Cleanup', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot);
    t.assert(slot.innerHTML.length > 0, 'Slot populated on mount');

    sandbox.unmountWeatherTimelineWidget(slot);
    t.assert(slot.innerHTML === '', 'Slot innerHTML cleared on unmount');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
