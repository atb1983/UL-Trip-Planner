/**
 * WeatherTimelineWidget.tests.js — 24h Trekking Timeline (Mini) widget tests.
 * ====================================================================================
 *
 * Tests:
 *   1. Module structure & exports (shared helpers exported for the FullWidget)
 *   2. BaseWidget chrome compliance (header + container + labelledBy)
 *   3. Mini render (sparkline stage, stat row, hazard chip)
 *   4. Degraded / Demo mode gating (Forecast canon badge)
 *   5. Unmount & cleanup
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
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners[type]) return;
      listeners[type] = listeners[type].filter(listener => listener !== fn);
    },
    trigger(type, ev) {
      if (listeners[type]) listeners[type].forEach(fn => fn(ev || {}));
    },
    appendChild(child) { children.push(child); return child; },
    querySelector(selector) {
      if (selector === '#wt-mn-stage') return this._mnStage || (this._mnStage = createMockElement('div'));
      if (selector === '#wt-mn-band') return this._mnBand || (this._mnBand = createMockElement('div'));
      if (selector === '#wt-mn-scrub') return this._mnScrub || (this._mnScrub = createMockElement('div'));
      if (selector === '#wt-mn-readout') return this._mnReadout || (this._mnReadout = createMockElement('div'));
      if (selector === '#wt-mn-next') return this._mnNext || (this._mnNext = createMockElement('div'));
      if (selector === '#wt-mn-next-list') return this._mnNextList || (this._mnNextList = createMockElement('div'));
      if (selector === '.mn-next-up') return this._mnNextUp || (this._mnNextUp = createMockElement('button'));
      if (selector === '.mn-next-down') return this._mnNextDown || (this._mnNextDown = createMockElement('button'));
      if (selector === '[data-bind="wt-demo-meta"]') return this._demoMeta || (this._demoMeta = createMockElement('span'));
      return null;
    },
    querySelectorAll(selector) { return []; }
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
  return { sandbox: sandbox.window, registered, ctx };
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
    // Shared helpers must be ESM-exported so the FullWidget can derive the
    // same curve/events/hazards (single source of truth, Forecast pattern).
    // The raw source's export block is checked (stripEsm removes the keyword).
    const exportBlock = mjsSrc.match(/export\s*\{[\s\S]*?\}/);
    t.assert(!!exportBlock, 'Module has an export block');
    for (const fn of ['buildTempPath', 'tempDots', 'buildEvents', 'hazardSeverity', 'phaseFor', 'statusFor', 'fullHours', 'renderHourlyGrid']) {
      t.assert(exportBlock && exportBlock[0].includes(fn), `shared helper ${fn} listed in the export block`);
    }
  });

  await tester.group('2. BaseWidget Compliance & Mounting', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot);

    t.assert(slot.innerHTML.includes('weather-timeline-widget'), 'Rendered with weather-timeline-widget class');
    t.assert(slot.innerHTML.includes('aria-labelledby="weather-timeline-title"'), 'Complies with BaseWidget ARIA labelledBy');
    t.assert(slot.innerHTML.includes('Timeline'), 'Rendered Timeline title in header');
    t.assert(slot.innerHTML.includes('wt-mini-body'), 'Included mini body (sparkline + stats)');
    t.assert(slot.innerHTML.includes('mn-stage'), 'Included sparkline stage');
    t.assert(slot.innerHTML.includes('mn-stats'), 'Included stat row');
    t.assert(slot.innerHTML.includes('widget-mini-preview'), 'Included collapsed mini-preview state');
    t.assert(slot.innerHTML.includes('wt-mn-dot-cold') && slot.innerHTML.includes('wt-mn-dot-hot'),
      'Included cold/hot curve dots');
    t.assert(!slot.innerHTML.includes('plugin-demo-badge'), 'No demo badge when the weather key is configured');
  });

  await tester.group('3. Mini Render — stats, hazard chip, data-driven curve', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot);

    // Day 1 (today): depart 06:30, camp 18:15, coldest -1.8°, hottest 21.4°.
    t.assert(slot.innerHTML.includes('06:30'), 'Stat row shows depart time 06:30');
    t.assert(slot.innerHTML.includes('18:15'), 'Stat row shows camp time 18:15');
    t.assert(slot.innerHTML.includes('-1.8°C'), 'Stat row shows coldest -1.8°C');
    t.assert(slot.innerHTML.includes('21.4°C'), 'Stat row shows hottest 21.4°C');
    t.assert(slot.innerHTML.includes('mn-camp'), 'Camp stat uses the purple mn-camp class');
    // Hazard chip: day 1 has 3 hazards (rain 85%, gusts 48, freeze).
    t.assert(slot.innerHTML.includes('wt-haz-chip show'), 'Hazard chip rendered for day 1');
    t.assert(/⚠️\s*3/.test(slot.innerHTML.replace(/<[^>]+>/g, ' ')), 'Hazard chip carries count 3');
    // The curve must be data-driven: a path d attribute with a real M command.
    t.assert(/<path d="M /.test(slot.innerHTML), 'Sparkline curve path is data-driven (M command present)');
    // Scrub readout starts hidden.
    t.assert(slot.innerHTML.includes('wt-mn-readout" hidden'), 'Readout starts hidden');
  });

  await tester.group('4. Degraded / Demo Mode Gating (Forecast canon badge)', (t) => {
    const { sandbox } = runSandbox({
      PluginKeyAvailability: {
        computeStatus: () => ({ available: false, demo: true, keyName: 'openweather', reason: 'key-missing' })
      }
    });
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot);

    t.assert(slot.innerHTML.includes('w-meta warning'), 'Renders the gold .w-meta.warning demo badge when weather key is missing');
    t.assert(slot.innerHTML.includes('Demo data'), 'Badge carries the canonical Demo data label');
    t.assert(!slot.innerHTML.includes('plugin-demo-badge'), 'No separate widget-actions plugin-demo-badge (Forecast canon)');
    t.assert(!slot.innerHTML.includes('data-gp-action="demo-api-keys"'), 'Badge no longer uses the legacy demo-api-keys inline-onclick action');
    t.assert(!slot.innerHTML.includes('wt-demo-banner') && !slot.innerHTML.includes('DEMO MODE'), 'Legacy body demo banner removed');
    // The badge must sit in the header (.w-h), NOT in the body. The literal
    // rendered <div class="wt-mini-body"> only appears once in the HTML (the
    // CSS rule is `.wt-mini-body{` — no leading `<div`).
    const badgeIdx = slot.innerHTML.indexOf('wt-demo-meta');
    const headerIdx = slot.innerHTML.indexOf('class="w-h"');
    const bodyIdx = slot.innerHTML.indexOf('<div class="wt-mini-body">');
    t.assert(headerIdx !== -1 && badgeIdx > headerIdx && (bodyIdx === -1 || badgeIdx < bodyIdx),
      'Badge renders in the header meta position, above the body');
    // In demo mode the hazard chip must not render (demo data has no hazards).
    t.assert(!slot.innerHTML.includes('wt-haz-chip show'), 'No hazard chip in demo mode');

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

  await tester.group('5b. Next-events pager — rows render, past depart re-pins', (t) => {
    // User request: a component below .mn-stats shows the next 2-3 events
    // with ▲/▼ pager arrows. On TODAY's label, past events are dropped and
    // a past depart re-pins to "Depart now" (never recommend the past).
    const todayShort = new Date().toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3);
    const todayDay = {
      1: {
        date: 'Day 1 · ' + todayShort + ', Aug 21',
        dawn: '05:42', dusk: '20:09',
        departTime: '00:01', campTime: '18:15',
        coldest: { temp: '-1.8°C', time: '12:00', label: 'Dawn' },
        hottest: { temp: '21.4°C', time: '13:00', label: 'Peak' },
        hours: Array.from({ length: 12 }, (_, i) => ({
          h: (12 + i < 10 ? '0' : '') + (12 + i), t: 5 + i, r: 0, g: 10
        }))
      }
    };
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot, { multiDayData: todayDay });

    t.assert(slot.innerHTML.includes('wt-mn-next'), 'Next-events pager container rendered below the stats');
    const listEl = slot.querySelector('#wt-mn-next-list');
    t.assert(!!listEl && listEl.innerHTML.includes('Depart now'), 'Pager list shows the re-pinned Depart now row');
    t.assert(!!listEl && listEl.innerHTML.includes('Recommended camp') === false,
      'First page holds 3 rows — camp sits on a later page');
    const up = slot.querySelector('.mn-next-up');
    const down = slot.querySelector('.mn-next-down');
    t.assert(up && up.disabled === true, 'Up arrow disabled at the first page');
    t.assert(down && down.disabled === false, 'Down arrow enabled when more events follow');
    // Page forward once: the camp row appears.
    down.trigger('click');
    t.assert(!!listEl && listEl.innerHTML.includes('Recommended camp'), 'Paging down surfaces the upcoming camp event');
    t.assert(!!listEl && listEl.innerHTML.includes('Depart now') === false, 'Paged-away rows leave the list');
  });

  await tester.group('6. Card tap opens the full timeline in the right panel', (t) => {
    const opened = [];
    const { sandbox } = runSandbox({
      globalOpenWidgetFullPanel: function (name) {
        opened.push(name);
        return true;
      }
    });
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot);

    let stopped = false;
    slot.trigger('click', {
      target: slot,
      stopPropagation: function () { stopped = true; }
    });
    t.assert(opened.length === 1 && opened[0] === 'WeatherTimeline',
      'card-background tap routes to globalOpenWidgetFullPanel(\'WeatherTimeline\')');
    t.assert(stopped === true, 'card-background tap stops bubbling after opening the full panel');

    // Interactive descendants keep their own behavior and do not open the
    // full panel a second time.
    slot.trigger('click', {
      target: { closest: function () { return { tagName: 'BUTTON' }; } },
      stopPropagation: function () {}
    });
    t.assert(opened.length === 1,
      'interactive child tap does not hijack the child control');

    sandbox.unmountWeatherTimelineWidget(slot);
    slot.trigger('click', { target: slot });
    t.assert(opened.length === 1,
      'unmount removes the card-tap listener');
  });

  // User request: "it shows 002:00, this is not a valid time". The hourly
  // series carries zero-padded hour STRINGS ("02"), and the old hh()
  // prepended another '0' because "02" < 10 is true. buildEvents must
  // format every derived event clock as exactly HH:00.
  await tester.group('7. buildEvents formats zero-padded hour keys (no 002:00)', (t) => {
    const { ctx } = runSandbox();
    const day = {
      hours: [
        { h: '00', t: 10, r: 10, g: 5 },
        { h: '02', t: 9, r: 85, g: 8 },  // rain peak at 02
        { h: '05', t: 8, r: 30, g: 42 }, // gust peak at 05
        { h: '07', t: 9, r: 40, g: 12 }  // rain onset at 07
      ],
      quickTrip: false,
      coldest: { temp: '3°C', time: '05:00' },
      hottest: { temp: '18°C', time: '14:00' },
      dawn: '06:00', dusk: '20:00', departTime: '07:00', campTime: '18:00'
    };
    const res = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(day) + '))', ctx));
    const byTitle = {};
    res.events.forEach(function (e) { byTitle[e.title] = e.time; });
    t.assert(byTitle['Heaviest rain'] === '02:00',
      'Heaviest rain formats as 02:00 (got "' + byTitle['Heaviest rain'] + '")');
    t.assert(byTitle['Rain begins'] === '07:00',
      'Rain begins formats as 07:00 (got "' + byTitle['Rain begins'] + '")');
    t.assert(byTitle['Strongest gusts'] === '05:00',
      'Strongest gusts formats as 05:00 (got "' + byTitle['Strongest gusts'] + '")');
    t.assert(res.events.every(function (e) { return /^\d{2}:\d{2}$/.test(String(e.time)); }),
      'every event clock matches HH:MM');
  });

  // User request: a quick trip (2–3h, starting now) must NOT show multiple
  // days — _resolveMultiDayData reads the designer draft and collapses the
  // roster to ONE quickTrip day anchored to the real depart → return window.
  await tester.group('8. Quick trip (2–3h starting now) resolves ONE day anchored to the real window', (t) => {
    const days = [{
      weekday: 'Sat', dateLabel: 'Aug 22',
      hourly: Array.from({ length: 24 }, (_, i) => ({ slot: { temp: 20 - i * 0.5, rain: (i % 4) * 10, wind: 10 + i } }))
    }];
    const { ctx } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-22T14:30', durationDays: 0.1 })
          : null
      },
      __tdWeatherService: { getWeatherData: () => ({ days }) }
    });
    const res = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctx));
    const keys = Object.keys(res);
    t.assert(keys.length === 1 && keys[0] === '1',
      'quick trip resolves a SINGLE day (got keys: ' + keys.join(',') + ')');
    t.assert(res['1'].quickTrip === true, 'the single day is marked quickTrip');
    t.assert(res['1'].departTime === '14:30',
      'depart time = the draft start time (got ' + res['1'].departTime + ')');
    t.assert(res['1'].returnTime === '16:54',
      'return time = start + 2.4h (got ' + res['1'].returnTime + ')');
    t.assert(res['1'].campTime === null, 'no camp time on a quick trip');
    const depCell = res['1'].hours.filter(function (h) { return h.depart; })[0];
    const retCell = res['1'].hours.filter(function (h) { return h.return; })[0];
    t.assert(!!depCell && depCell.h === '14', 'depart flag lands on hour 14');
    t.assert(!!retCell && retCell.h === '16', 'return flag lands on hour 16');

    // Same draft WITHOUT weather data → the no-data fallback still yields a
    // single quick day (derived from the canonical quick scenario).
    const { ctx: ctx2 } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-22T14:30', durationDays: 0.1 })
          : null
      }
    });
    const res2 = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctx2));
    t.assert(Object.keys(res2).length === 1 && res2['1'].quickTrip === true && res2['1'].departTime === '14:30',
      'no-weather fallback also yields one quickTrip day with the draft window');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
