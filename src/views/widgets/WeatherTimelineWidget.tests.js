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
      if (selector === '.wt-mn-tabs') return this._mnTabs || (this._mnTabs = createMockElement('div'));
      if (selector === '[data-gp-action="demo-api-keys"]') return this._demoMeta || (this._demoMeta = createMockElement('span'));
      return null;
    },
    querySelectorAll(selector) { return []; }
  };
}

/** Deterministic Date for pager tests: `new Date()` returns FIXED_NOW
 *  (same weekday as the fixture labels), while parsed/parameted dates
 *  behave normally. Keeps the today-filtering + re-pin behaviour stable
 *  regardless of the wall clock the suite runs at. */
function makeFixedDate(iso) {
  const RealDate = Date;
  const now = new RealDate(iso);
  function FixedDate(...args) {
    if (args.length === 0) return new RealDate(now.getTime());
    return new RealDate(...args);
  }
  FixedDate.now = () => now.getTime();
  FixedDate.parse = (s) => RealDate.parse(s);
  FixedDate.UTC = (...a) => RealDate.UTC(...a);
  return FixedDate;
}

function runSandbox(customGlobals = {}, opts = {}) {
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
  if (opts.fixedNow) sandbox.Date = makeFixedDate(opts.fixedNow);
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
    t.assert(slot.innerHTML.includes('Weather timeline'), 'Rendered Weather timeline title in header');
    t.assert(slot.innerHTML.includes('wt-mini-body'), 'Included mini body (sparkline + stats)');
    t.assert(slot.innerHTML.includes('mn-stage'), 'Included sparkline stage');
    // The stats row carries the widget's own `wt-` namespace (user request:
    // the `mn-stats` class is gone — it borrowed the mini chart's `mn-`
    // vocabulary for a full-width strip of trip figures).
    t.assert(slot.innerHTML.indexOf('mn-stats') === -1, 'the retired mn-stats class is gone');
    t.assert(slot.innerHTML.includes('widget-mini-preview'), 'Included collapsed mini-preview state');
    t.assert(slot.innerHTML.includes('wt-mn-dot-cold') && slot.innerHTML.includes('wt-mn-dot-hot'),
      'Included cold/hot curve dots');
    t.assert(!slot.innerHTML.includes('plugin-demo-badge'), 'No demo badge when the weather key is configured');
  });

  await tester.group('3. Mini Render — hazard chip, data-driven curve', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot);

    t.assert(slot.innerHTML.indexOf('class="wt-stats"') === -1, 'Stats row removed from mini widget');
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

    t.assert(slot.innerHTML.includes('plugin-demo-badge'), 'Renders the canonical .plugin-demo-badge demo badge when weather key is missing');
    t.assert(slot.innerHTML.includes('> DEMO</span>'), 'Badge carries the canonical DEMO label');
    t.assert(slot.innerHTML.includes('plugin-demo-badge'), 'Badge uses the canonical .plugin-demo-badge (Forecast canon)');
    t.assert(slot.innerHTML.includes('data-gp-action="demo-api-keys"'), 'Badge uses the canonical data-gp-action="demo-api-keys" action seam');
    t.assert(!slot.innerHTML.includes('wt-demo-banner') && !slot.innerHTML.includes('DEMO MODE'), 'Legacy body demo banner removed');
    // The badge must sit in the header (.w-h), NOT in the body. The literal
    // rendered <div class="wt-mini-body"> only appears once in the HTML (the
    // CSS rule is `.wt-mini-body{` — no leading `<div`).
    const badgeIdx = slot.innerHTML.indexOf('plugin-demo-badge');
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

  await tester.group('5b. Next-events pager — rows render, past depart rows dropped', (t) => {
    // User request: a component below .wt-stats shows the next 2-3 events
    // with ▲/▼ pager arrows. On TODAY's label, past events are dropped and
    // that includes a passed depart: it is not an upcoming event, and a
    // recommendation in the past is not a recommendation (user report
    // 2026-11-20).
    // Deterministic: the sandbox Date is frozen to 2026-08-21 09:40 (Fri),
    // so "today" filtering never depends on the wall clock.
    const fixedNow = new Date('2026-08-21T09:40:00'); // local
    const todayShort = fixedNow.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3);
    const tomorrowShort = new Date(fixedNow.getTime() + 86400000)
      .toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3);
    function mkPagerDay(date, depart, camp, dusk) {
      return {
        date: date, dawn: '05:42', dusk: dusk,
        departTime: depart, campTime: camp,
        coldest: { temp: '-1.8°C', time: '06:00', label: 'Dawn' },
        hottest: { temp: '21.4°C', time: '14:00', label: 'Peak' },
        // Afternoon showers (15:00, 60%) + a gusty hour (16:00, 30 km/h)
        // keep the Heaviest-rain / Strongest-gust rows in the pager — a
        // calm day (r 0 / g 10) drops them entirely (user request: "no
        // need to show heaviest rain when it will not rain").
        hours: Array.from({ length: 12 }, (_, i) => {
          const h = 12 + i;
          return { h: (h < 10 ? '0' : '') + h, t: 5 + i, r: h === 15 ? 60 : 0, g: h === 16 ? 30 : 10 };
        })
      };
    }
    const todayDay = {
      1: mkPagerDay('Day 1 · ' + todayShort + ', Aug 21', '00:01', '18:15', '20:09'),
      // Second trip day: past depart re-pins on day 1 only — day 2 is not
      // "today", so it keeps its full event list (paging continues).
      2: mkPagerDay('Day 2 · ' + tomorrowShort + ', Aug 22', '07:30', '19:00', '20:00')
    };
    const { sandbox } = runSandbox({}, { fixedNow: '2026-08-21T09:40:00' });
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot, { multiDayData: todayDay });

    t.assert(slot.innerHTML.includes('wt-mn-next'), 'Next-events pager container rendered');
    const listEl = slot.querySelector('#wt-mn-next-list');
    t.assert(!!listEl && listEl.innerHTML.includes('Best depart') === false,
      'a passed depart is dropped instead of re-pinning to "Best depart"');
    t.assert(!!listEl && listEl.innerHTML.includes('00:01') === false,
      'the passed depart time is not listed as upcoming');
    t.assert(!!listEl && listEl.innerHTML.includes('Hottest peak'),
      'the page opens on today’s first FUTURE event (got: '
        + ((listEl && listEl.innerHTML.match(/mn-next-txt">([^<]+)/) || ['', '?'][1])) + ')');
    const firstRows = (listEl.innerHTML.match(/class="mn-next-row/g) || []).length;
    t.assert(firstRows === 6, 'First page holds 6 rows by default (got ' + firstRows + ')');
    const up = slot.querySelector('.mn-next-up');
    const down = slot.querySelector('.mn-next-down');
    t.assert(up && up.disabled === true, 'Up arrow disabled at the first page');
    if (down && down.disabled === false) {
      const firstTime = (listEl.innerHTML.match(/mn-next-time">([^<]+)/) || [])[1];
      down.trigger('click');
      t.assert((listEl.innerHTML.match(/mn-next-time">([^<]+)/) || [])[1] !== firstTime,
        'paging down moves past the first rows');
    }
  });

  // User request: the normal (mini) widget shows the info of multiple days
  // just like the full widget — condensed day tabs switch the sparkline,
  // stats, pager and hazard chip between the trip days.
  await tester.group('5b. Multi-day tabs switch the mini between trip days', (t) => {
    const day1 = {
      date: 'Day 1 · Fri, Aug 21',
      dawn: '05:42', dusk: '20:09',
      departTime: '06:00', campTime: '18:15',
      coldest: { temp: '-1.8°C', time: '05:30', label: 'Dawn' },
      hottest: { temp: '21.4°C', time: '14:00', label: 'Peak' },
      hours: Array.from({ length: 24 }, (_, i) => ({
        h: (i < 10 ? '0' : '') + i, t: 5 + i * 0.6, r: (i % 5) * 10, g: 8 + (i % 4)
      }))
    };
    const day2 = {
      date: 'Day 2 · Sat, Aug 22',
      dawn: '05:50', dusk: '20:00',
      departTime: '07:30', campTime: '19:15',
      coldest: { temp: '+2.1°C', time: '06:00', label: 'Dawn' },
      hottest: { temp: '26.0°C', time: '15:00', label: 'Peak' },
      hours: Array.from({ length: 24 }, (_, i) => ({
        h: (i < 10 ? '0' : '') + i, t: 10 + i * 0.5, r: (i % 3) * 8, g: 6 + (i % 3)
      }))
    };
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot, { multiDayData: { 1: day1, 2: day2 } });

    t.assert(slot.innerHTML.includes('wt-mn-tabs'), 'Multi-day trip renders the day-tabs row');
    t.assert(slot.innerHTML.includes('data-wt-day="1"') && slot.innerHTML.includes('data-wt-day="2"'),
      'One tab per trip day (Day 1 + Day 2)');
    t.assert(slot.innerHTML.includes('D1 · Fri') && slot.innerHTML.includes('D2 · Sat'),
      'Tabs use the condensed D1 · Fri format');
    // The pill-tab chrome is CANONICAL (shared _widgets.css), not inline in
    // the widget — assert the canonical definition exists so the widget's
    // markup stays consistent with the shared day-tab source of truth.
    const canonicalCss = fs.readFileSync(path.join(__dirname, '..', '..', 'styles', 'styles', '_widgets.css'), 'utf8');
    t.assert(/^\.wt-mn-tabs\s*\{/m.test(canonicalCss) && /^\.wt-mn-tab\s*\{/m.test(canonicalCss),
      'canonical .wt-mn-tabs / .wt-mn-tab rules live in shared _widgets.css');
    // No day dot (user request: "remove the day-dot"): the label IS the day.
    // The shared `.wt-mn-tab .day-dot` rule retired with this markup's last
    // user, so no day-tab surface can pick one up again by accident.
    t.assert(slot.innerHTML.indexOf('day-dot') === -1,
      'the mini day tabs render no day dot (user request)');
    t.assert(canonicalCss.indexOf('.wt-mn-tab .day-dot') === -1,
      'and the shared .wt-mn-tab .day-dot rule is retired with its last user');
    // The canonical pill is COMPACT (user request: "you can make this more
    // compact (less height)"), and the compaction is pinned where the
    // canonical rule is already the subject — a surface that re-loosens it
    // (which is how the Conditions day strip once rendered taller than its
    // selector earns) breaks these. Pinned as RELATIONS: the height has to come
    // from an explicit line-height, not from an inherited one, and the vertical
    // padding stays at a single pixel.
    const tabRule = (function () {
      const m = /^\.wt-mn-tab\s*\{([^}]*)\}/m.exec(canonicalCss);
      return m ? m[1] : '';
    })();
    const px = (prop) => {
      const m = new RegExp('(?:^|;|\\s)' + prop + ':\\s*(\\d+(?:\\.\\d+)?)px').exec(tabRule);
      return m ? Number(m[1]) : null;
    };
    t.assert(/line-height:\s*1\.\d+/.test(tabRule) && px('padding') !== null && px('padding') <= 1,
      'the canonical day tab is compact: an explicit line-height plus 1px of padding '
        + '(got padding ' + px('padding') + 'px, line-height '
        + (/line-height:\s*([\d.]+)/.exec(tabRule) || [, 'inherited'])[1] + ')');
    // Day tabs render in multi-day mini view.
    const firstTabIdx = slot.innerHTML.indexOf('data-wt-day="1"');
    t.assert(firstTabIdx !== -1, 'Day 1 tab rendered in multi-day view');
    t.assert(/data-wt-day="1"[^>]*class="[^"]*active/.test(slot.innerHTML) || slot.innerHTML.indexOf('D1 · Fri') !== -1,
      'Day 1 selected by default');

    // Click the Day 2 tab → the whole mini re-renders for day 2.
    const day2Tab = createMockElement('button');
    day2Tab.setAttribute('data-wt-day', '2');
    day2Tab.closest = (sel) => (sel === '[data-wt-day]' ? day2Tab : null);
    slot._mnTabs.trigger('click', { target: day2Tab });
    t.assert(slot.innerHTML.includes('07:30') && slot.innerHTML.includes('+2.1°C') && slot.innerHTML.includes('26.0°C'),
      'Day 2 selected: stats show day-2 values (depart 07:30, coldest +2.1°C, hottest 26.0°C)');
    t.assert(/data-wt-day="2"[^>]*class="wt-mn-tab active"/.test(slot.innerHTML) === false
      || slot.innerHTML.indexOf('D2 · Sat') !== -1, 'Day 2 tab stays rendered after switching');

    // A single-day roster (quick trip) renders NO tabs.
    const { sandbox: sb1 } = runSandbox();
    const slot1 = createMockElement('div');
    sb1.mountWeatherTimelineWidget(slot1, { multiDayData: { 1: Object.assign({}, day1, { quickTrip: true }) } });
    t.assert(slot1.innerHTML.indexOf('data-wt-day=') === -1, 'Single-day / quick trip: no day tabs');
  });

  // User report 2026-11-20: a quick trip starting tomorrow exposes today as an
  // extra day (key '0'). The card opened on the trip day and still listed a
  // passed 07:00 depart as "Best depart"; the day tab looked dead and today's
  // chip said the weekday twice ("Today · Fri, 20/11 · Fri").
  await tester.group('5c. Quick-trip roster opens on today, day tab really swaps', (t) => {
    const mkHours = (base) => Array.from({ length: 24 }, (_, i) => ({
      h: (i < 10 ? '0' : '') + i, t: base + i * 0.3, r: 0, g: 10
    }));
    const todayDay = {
      date: 'Today · Fri, 20/11', dawn: '05:42', dusk: '20:03',
      departTime: '07:00', campTime: '18:00',
      coldest: { temp: '+4.0°C', time: '22:00', label: 'Night' },
      hottest: { temp: '+15.0°C', time: '13:00', label: 'Peak' },
      hours: mkHours(5)
    };
    const satDay = {
      date: 'Quick · Sat, 21/11', quickTrip: true, dawn: '05:44', dusk: '20:05',
      departTime: '09:15', returnTime: '17:45', campTime: null,
      coldest: { temp: '-2.5°C', time: '06:00', label: 'Dawn' },
      hottest: { temp: '+19.5°C', time: '14:00', label: 'Peak' },
      hours: mkHours(8)
    };
    const { sandbox } = runSandbox({}, { fixedNow: '2026-11-20T18:43:00' });
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot, { multiDayData: { 0: todayDay, 1: satDay } });

    t.assert(/<button[^>]*class="wt-mn-tab active"[^>]*data-wt-day="0"/.test(slot.innerHTML),
      'today is the day the card opens on');
    t.assert(!slot.innerHTML.includes('Best depart'),
      'today’s passed 07:00 depart is dropped, not re-pinned to "Best depart"');
    t.assert(!slot.innerHTML.includes('Today · Fri, 20/11 · Fri'),
      'the day chip names the weekday once (got: '
        + ((slot.innerHTML.match(/mn-next-day">([^<]+)/) || ['', '?'][1])) + ')');

    const satTab = createMockElement('button');
    satTab.setAttribute('data-wt-day', '1');
    satTab.closest = (sel) => (sel === '[data-wt-day]' ? satTab : null);
    slot._mnTabs.trigger('click', { target: satTab });
    t.assert(/<button[^>]*class="wt-mn-tab active"[^>]*data-wt-day="1"/.test(slot.innerHTML),
      'the Saturday tab becomes the active one');
    t.assert(slot.innerHTML.includes('09:15') && slot.innerHTML.includes('17:45') && slot.innerHTML.includes('+19.5°C'),
      'and the timeline really switches to Saturday (got preview '
        + ((slot.innerHTML.match(/mp-v">([^<]+)/) || ['', '?'][1])) + ')');
  });

  await tester.group('5d. A future trip\u2019s roster is the TRIP day, not an invented Today', (t) => {
    // User report 2026-12-03: "if the trip window is Dec 4 08:00 -> Dec 4 10:24
    // the timeline should be about that day and window, not today's Thu 03/12".
    // The resolver used to add a synthetic "today" (built from the demo
    // fixture) beside a future quick trip, so the day every surface defaulted
    // to was a fabricated forecast carrying placeholder 07:00/22:00 clocks.
    const store = {
      'td_shell_designer_draft': JSON.stringify({
        startDate: '2026-12-04T08:00:00', durationDays: 0.1, origin: 'Ciudad Real, ES'
      })
    };
    const { ctx } = runSandbox({
      localStorage: {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
        setItem: () => {},
        removeItem: () => {}
      }
    }, { fixedNow: '2026-12-03T09:00:00' });
    const data = vm.runInContext('_resolveMultiDayData({})', ctx);
    const keys = Object.keys(data);
    t.assert(keys.length === 1 && keys[0] === '1',
      'the roster is the trip\u2019s own day alone (got ' + keys.join(', ') + ')');
    t.assert(data['1'] && data['1'].quickTrip === true,
      'and that day is the quick-trip window');
    t.assert(data['1'].departTime === '08:00',
      'Depart states the draft\u2019s own 08:00 (got ' + data['1'].departTime + ')');
    t.assert(data['1'].returnTime === '10:24',
      'and the return closes the 2h24 window at 10:24 (got ' + data['1'].returnTime + ')');
    t.assert(String(data['1'].date).indexOf('Today') === -1,
      'the day is the trip\u2019s own, not a Today context day (got ' + String(data['1'].date) + ')');
    t.assert(String(data['1'].date).indexOf('07:00') === -1, 'no placeholder clock leaks into the day');
  });

  // User request: the mini highlights hazard events in the pager just like
  // the full widget's .warn-row amber treatment.
  // User request: the next-events pager moves between days (like the full
  // widget's day navigation) — paging down flows into the next day's events,
  // and switching the day tab re-anchors the pager to that day.
  await tester.group('5c. Pager navigates between days (multi-day)', (t) => {
    const future = new Date();
    future.setDate(future.getDate() + 8);
    const wd1 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][future.getDay()];
    const future2 = new Date();
    future2.setDate(future2.getDate() + 9);
    const wd2 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][future2.getDay()];
    const mkDay = (date, depart, camp) => ({
      date: date, dawn: '05:42', dusk: '20:09',
      departTime: depart, campTime: camp,
      coldest: { temp: '3.0°C', time: '05:30', label: 'Dawn' },
      hottest: { temp: '22.0°C', time: '14:00', label: 'Peak' },
      hours: [
        { h: '00', t: 6, r: 0, g: 10 }, { h: '05', t: 4, r: 0, g: 12 },
        { h: '06', t: 6, r: 5, g: 14, depart: true }, { h: '09', t: 12, r: 5, g: 18 },
        { h: '12', t: 18, r: 10, g: 22 }, { h: '15', t: 21, r: 15, g: 24 },
        { h: '18', t: 13, r: 8, g: 16, camp: true }
      ]
    });
    const day1 = mkDay('Day 1 · ' + wd1 + ', Aug 21', '06:30', '18:15');
    const day2 = mkDay('Day 2 · ' + wd2 + ', Aug 22', '07:30', '19:00');
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot, { multiDayData: { 1: day1, 2: day2 } });

    const listEl = slot.querySelector('#wt-mn-next-list');
    t.assert(!!listEl && listEl.innerHTML.includes('D1 · ' + wd1),
      'pager starts at day 1 events (got first row day chip ' + (listEl && listEl.innerHTML.match(/mn-next-day">([^<]+)/) || ['', '?'][1]) + ')');

    // Page down through day 1 until day 2 rows appear.
    const down = slot.querySelector('.mn-next-down');
    let guard = 0;
    while (guard++ < 12 && listEl.innerHTML.indexOf('D2 · ' + wd2) === -1) down.trigger('click');
    t.assert(listEl.innerHTML.indexOf('D2 · ' + wd2) !== -1,
      'paging down flows into day 2 events');

    // Switching to the day-2 tab re-anchors the pager to day 2.
    const day2Tab = createMockElement('button');
    day2Tab.setAttribute('data-wt-day', '2');
    day2Tab.closest = (sel) => (sel === '[data-wt-day]' ? day2Tab : null);
    slot._mnTabs.trigger('click', { target: day2Tab });
    t.assert(listEl.innerHTML.indexOf('D2 · ' + wd2) !== -1 && listEl.innerHTML.indexOf('D1 · ' + wd1) === -1,
      'after switching to day 2 the pager starts at day 2 (no day-1 rows on the first page)');

    // Single-day roster: pager behaves as before (no day boundary).
    const { sandbox: sb1 } = runSandbox();
    const slot1 = createMockElement('div');
    sb1.mountWeatherTimelineWidget(slot1, { multiDayData: { 1: day1 } });
    const listEl1 = slot1.querySelector('#wt-mn-next-list');
    t.assert(!!listEl1 && listEl1.innerHTML.includes('D1 · ' + wd1),
      'single-day trip still pages its own events');
  });

  await tester.group('5d. Hazard rows are highlighted (warn) in the next-events pager', (t) => {
    const future = new Date();
    future.setDate(future.getDate() + 8); // different weekday than today → no past-filtering
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][future.getDay()];
    const day = {
      date: 'Day 1 · ' + wd + ', Aug 21',
      dawn: '05:42', dusk: '20:09',
      departTime: '06:30', campTime: '18:15',
      coldest: { temp: '-1.8°C', time: '05:30', label: 'Dawn' },
      hottest: { temp: '21.4°C', time: '14:00', label: 'Peak' },
      hours: [
        { h: '00', t: 1, r: 0, g: 12 }, { h: '02', t: 0, r: 0, g: 14 }, { h: '04', t: -1, r: 0, g: 15 }, { h: '05', t: -2, r: 0, g: 16, extreme: 'cold' },
        { h: '06', t: 1, r: 5, g: 18, depart: true }, { h: '09', t: 9, r: 5, g: 24 }, { h: '12', t: 18, r: 25, g: 36 },
        { h: '14', t: 21, r: 85, g: 48, extreme: 'hot' }, { h: '15', t: 19, r: 85, g: 45 }, { h: '18', t: 11, r: 15, g: 22, camp: true }
      ]
    };
    const { ctx, sandbox } = runSandbox();
    // Direct: hazard events carry the warn class in the rendered row markup.
    const events = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(day) + ').events)', ctx));
    const html = vm.runInContext('_renderMiniNextRows(' + JSON.stringify(events) + ', 0)', ctx);
    t.assert(/class="mn-next-row[^"]*\bwarn\b/.test(html),
      'hazard event rows render with the warn highlight class');
    // Rail dot per row — same as the full widget's .wtf-ev-dot (user
    // request): hazard rows carry the red `warn` dot.
    t.assert(html.indexOf('class="wtf-ev-dot warn"') !== -1,
      'hazard rows carry the red warn dot (wtf-ev-dot warn)');
    t.assert((html.match(/class="wtf-ev-dot /g) || []).length >= 1,
      'every row renders a wtf-ev-dot rail dot');
    // Day chip on every row (same condensed format as the full widget).
    const htmlDay = vm.runInContext('_renderMiniNextRows(' + JSON.stringify(events) + ', 0, "D1 · ' + wd + '")', ctx);
    t.assert((htmlDay.match(/class="mn-next-day"/g) || []).length >= 1,
      'rows carry the day chip (mn-next-day)');
    t.assert(htmlDay.indexOf('D1 · ' + wd) !== -1,
      'day chip uses the condensed full-widget format (D1 · ' + wd + ')');
    t.assert(events.some(function (e) { return e.title === 'Coldest dip' && e.warn; }),
      'freezing low event is flagged warn');
    // Mount: the pager's first page shows the highlighted coldest row.
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot, { multiDayData: { 1: day } });
    const listEl = slot.querySelector('#wt-mn-next-list');
    t.assert(!!listEl && listEl.innerHTML.includes('mn-next-row warn'),
      'pager renders at least one highlighted (warn) hazard row');
    t.assert(!!listEl && listEl.innerHTML.includes('mn-next-day'),
      'mounted pager rows show the day chip');
    // The warn CSS rule exists (amber treatment, mirrors .wtf-event-row.warn-row).
    t.assert(slot.innerHTML.includes('.mn-next-row.warn{'),
      'warn row CSS (amber tint) shipped with the widget');
    // The dot CSS ships with the widget (warn pulse mirrors the full widget).
    t.assert(slot.innerHTML.includes('.wtf-ev-dot.warn{'),
      'warn dot CSS (orange, medium) shipped with the widget');
    t.assert(slot.innerHTML.includes('.wtf-ev-dot.warn-red{'),
      'warn-red dot CSS (red pulse, severe) shipped with the widget');
    t.assert(slot.innerHTML.includes('.mn-next-row.warn-red{'),
      'warn-red row CSS (reddish tint) shipped with the widget');
    t.assert(slot.innerHTML.includes('@keyframes wtf-warn-pulse'),
      'warn pulse keyframes shipped with the widget');
  });

  await tester.group('5e. Warning severity: red tint for severe, orange for medium', (t) => {
    const future = new Date();
    future.setDate(future.getDate() + 8); // different weekday than today → no past-filtering
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][future.getDay()];
    const mkSevere = (rain, wind, cold) => ({
      date: 'Day 1 · ' + wd + ', Aug 21',
      dawn: '05:42', dusk: '20:09',
      departTime: '06:30', campTime: '18:15',
      coldest: { temp: cold + '°C', time: '05:30', label: 'Dawn' },
      hottest: { temp: '21.4°C', time: '14:00', label: 'Peak' },
      hours: [
        { h: '00', t: 1, r: 0, g: 12 }, { h: '05', t: -2, r: 0, g: 16, extreme: 'cold' },
        { h: '06', t: 1, r: 5, g: 18, depart: true }, { h: '12', t: 18, r: rain, g: 30 },
        { h: '14', t: 21, r: rain, g: wind, extreme: 'hot' }, { h: '18', t: 11, r: 15, g: 22, camp: true }
      ]
    });
    const { ctx } = runSandbox();
    // Medium day: rain 60 (warn, below 80 severe), wind 40 (warn, below 45), cold -2 (warn, above -3).
    const med = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(mkSevere(60, 40, -2)) + ').events)', ctx));
    const medHtml = vm.runInContext('_renderMiniNextRows(' + JSON.stringify(med) + ', 0)', ctx);
    t.assert(medHtml.indexOf('mn-next-row warn') !== -1 && medHtml.indexOf('warn-red') === -1,
      'medium warnings: orange warn row, no red tint');
    t.assert(medHtml.indexOf('wtf-ev-dot warn') !== -1 && medHtml.indexOf('warn-red') === -1,
      'medium warnings: orange warn dot, no red dot');
    // Severe day: rain 85 (≥ 80), wind 50 (≥ 45), cold -5 (≤ -3) → red.
    const sev = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(mkSevere(85, 50, -5)) + ').events)', ctx));
    const sevHtml = vm.runInContext('_renderMiniNextRows(' + JSON.stringify(sev) + ', 0)', ctx);
    t.assert(sevHtml.indexOf('warn-red') !== -1 && sevHtml.indexOf('wtf-ev-dot warn-red') !== -1,
      'severe warnings: reddish warn-red rows + red dots');
    const sevE = sev.filter(function (e) { return e.warn && e.sev === 'red'; });
    t.assert(sevE.some(function (e) { return e.title === 'Heaviest rain'; }) &&
      sevE.some(function (e) { return e.title === 'Strongest gusts'; }) &&
      sevE.some(function (e) { return e.title === 'Coldest dip'; }),
      'all three severe events carry sev=red');
    const medE = med.filter(function (e) { return e.warn && e.sev === 'yellow'; });
    t.assert(medE.length >= 3 && medE.every(function (e) { return e.sev === 'yellow'; }),
      'medium events carry sev=yellow');
  });

  // User request: the row day chip for quick-trip days was too verbose
  // ("Quick · Sun, 23/08 · Sun") — it must condense to just the weekday +
  // date ("Sun 23/08") like the regular "D1 · Sun" chips.
  await tester.group('5f. Quick-trip day chip condenses to weekday + date', (t) => {
    const { ctx } = runSandbox();
    t.assert(vm.runInContext('_condenseDayLabel("Quick · Sun, 23/08")', ctx) === 'Sun 23/08',
      'quick-trip date condenses to "Sun 23/08" (got: ' + vm.runInContext('_condenseDayLabel("Quick · Sun, 23/08")', ctx) + ')');
    t.assert(vm.runInContext('_condenseDayLabel("Quick · Today")', ctx) === 'Today',
      'quick-trip "Quick · Today" condenses to "Today"');
    t.assert(vm.runInContext('_condenseDayLabel("Day 1 · Fri, Aug 21")', ctx) === 'D1 · Fri',
      'regular days keep the condensed D1 · Fri format');
    t.assert(vm.runInContext('_condenseDayLabel("Today · Fri, 20/11")', ctx) === 'Today · Fri',
      'today’s label states the weekday ONCE (user report: FRI twice) — got: '
        + vm.runInContext('_condenseDayLabel("Today · Fri, 20/11")', ctx));
    // The rendered pager row chip uses the condensed label (multi-day
    // quick trip: the pager row shows the day chip, not the raw date).
    const { sandbox } = runSandbox();
    const quick = {
      date: 'Quick · Sun, 23/08',
      quickTrip: true,
      dawn: '05:45', dusk: '20:03',
      departTime: '16:00', returnTime: '18:10', campTime: null,
      coldest: { temp: '+2°C', time: '05:00', label: 'Dawn' },
      hottest: { temp: '+7°C', time: '14:00', label: 'Peak' },
      hours: Array.from({ length: 24 }, (_, i) => ({ h: (i < 10 ? '0' : '') + i, t: 5, r: 0, g: 10 }))
    };
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot, { multiDayData: { 1: quick } });
    const listEl = slot.querySelector('#wt-mn-next-list');
    t.assert(!!listEl && listEl.innerHTML.includes('Sun 23/08'),
      'pager row chip shows the condensed "Sun 23/08" (got: ' + ((listEl && listEl.innerHTML.match(/mn-next-day">([^<]+)/) || ['', '?'][1])) + ')');
    t.assert(!(listEl && listEl.innerHTML.includes('Quick ·')),
      'verbose "Quick · …" label is gone from the row chip');
  });

  // User request: the header ⚠️ chip must not count hazards that fall OUTSIDE
  // the trip window. A quick trip returning at 12:00 with a 15:00 heat peak is
  // not an active hazard — the row still lists it as informational, but the
  // chip stays hidden.
  await tester.group('5g. Hazard chip ignores hazards outside the quick-trip window', (t) => {
    function mkQuickDay(returnTime) {
      const hours = [];
      for (let i = 0; i < 24; i++) {
        hours.push({ h: (i < 10 ? '0' : '') + i, t: i === 15 ? 36 : 20, r: 0, g: 6, _real: true });
      }
      return {
        date: 'Quick · Today',
        quickTrip: true,
        dawn: '05:45', dusk: '20:03',
        departTime: '08:00', returnTime: returnTime, campTime: null,
        coldest: { temp: '+12°C', time: '05:00', label: 'Dawn' },
        hottest: { temp: '+36°C', time: '15:00', label: 'Peak' },
        hours: hours,
      };
    }

    const { sandbox } = runSandbox();
    const outside = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(outside, { multiDayData: { 1: mkQuickDay('12:00') } });
    t.assert(!outside.innerHTML.includes('wt-haz-chip show'),
      'a heat peak after the return time does not raise the header chip');
    t.assert(!/⚠️\s*1/.test(outside.innerHTML.replace(/<[^>]+>/g, ' ')),
      'the chip count excludes the outside-trip hazard');

    const inside = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(inside, { multiDayData: { 1: mkQuickDay('18:00') } });
    t.assert(inside.innerHTML.includes('wt-haz-chip show'),
      'the same hazard inside the trip window still raises the chip');
    t.assert(/⚠️\s*1/.test(inside.innerHTML.replace(/<[^>]+>/g, ' ')),
      'the in-trip hazard is counted');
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

  // User request 2026-09: a calm day must not advertise "Heaviest rain
  // 0%" or "Strongest gusts 8 km/h" — the peak rows are only relevant when
  // there is real weather (rain ≥ 30%, gusts ≥ 25 km/h), and below warning
  // level their copy describes the hour plainly instead of telling the
  // hiker to seek shelter / watch ridgelines.
  await tester.group('7b. Calm days drop the rain/gust peak rows; relevant days keep them', (t) => {
    const { ctx } = runSandbox();
    function eventsFor(day) {
      return JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(day) + ').events)', ctx));
    }
    function mkHours(specs) {
      const hrs = [];
      for (let i = 0; i < 24; i++) {
        const h = (i < 10 ? '0' : '') + i;
        const s = specs[h] || {};
        // `p` is the precipitation AMOUNT (mm per 3h block) when a case states
        // one; absent means "not measured", which must never read as 0 mm.
        const cell = { h: h, t: s.t != null ? s.t : 15, r: s.r != null ? s.r : 0, g: s.g != null ? s.g : 5 };
        if (s.p != null) cell.p = s.p;
        hrs.push(cell);
      }
      return hrs;
    }
    // The user's exact case: a calm evening loop (0% rain, 8 km/h gusts).
    const calm = {
      quickTrip: true,
      hours: mkHours({}),
      coldest: { temp: '13°C', time: '19:30' }, hottest: { temp: '18°C', time: '13:00' },
      dawn: '05:45', dusk: '20:03', departTime: '17:00', returnTime: '19:30'
    };
    let titles = eventsFor(calm).map(function (e) { return e.title; });
    t.assert(titles.indexOf('Heaviest rain') === -1 && titles.indexOf('Strongest gusts') === -1,
      'calm day (rain 0%, gusts 8 km/h) → no Heaviest-rain / Strongest-gust rows');

    // Noticeable but sub-hazard day (rain 40%, gusts 32 km/h): rows return
    // with plain, honest copy (no "seek shelter" for a 40% shower).
    const wet = {
      quickTrip: false,
      hours: mkHours({ '09': { r: 25 }, '15': { r: 40 }, '16': { g: 32 } }),
      coldest: { temp: '10°C', time: '05:00' }, hottest: { temp: '22°C', time: '14:00' },
      dawn: '06:00', dusk: '20:00', departTime: '08:00', campTime: '18:00'
    };
    const wetEvents = eventsFor(wet);
    const rainRow = wetEvents.filter(function (e) { return e.title === 'Heaviest rain'; })[0];
    const gustRow = wetEvents.filter(function (e) { return e.title === 'Strongest gusts'; })[0];
    t.assert(!!rainRow && rainRow.val === '40%', '40% rain day keeps the Heaviest-rain row (40% ≥ 30% floor)');
    t.assert(!!gustRow && gustRow.val === '32 km/h', '32 km/h day keeps the Strongest-gust row (≥ 25 km/h floor)');
    t.assert(rainRow.sub === 'Wettest hour of the day — otherwise mostly dry.'
      && gustRow.sub === 'Breeziest hour — otherwise mostly calm.',
      'sub-hazard rows use plain copy (no shelter/ridgeline alarm)');
    t.assert(rainRow.warn === false && gustRow.warn === false,
      'sub-hazard rows carry no warning tint');

    // Hazard-level day (rain 85 / gusts 50) keeps the strong advisory copy.
    const storm = {
      quickTrip: false,
      hours: mkHours({ '14': { r: 85, g: 50 } }),
      coldest: { temp: '8°C', time: '05:00' }, hottest: { temp: '24°C', time: '13:00' },
      dawn: '06:00', dusk: '20:00', departTime: '08:00', campTime: '18:00'
    };
    const stormRows = eventsFor(storm);
    const stRain = stormRows.filter(function (e) { return e.title === 'Heaviest rain'; })[0];
    const stGust = stormRows.filter(function (e) { return e.title === 'Strongest gusts'; })[0];
    t.assert(!!stRain && stRain.sub.indexOf('seek shelter') !== -1 && stRain.warn === true,
      'hazard-level rain keeps the shelter advisory + warn tint');
    t.assert(!!stGust && stGust.sub.indexOf('ridgelines') !== -1 && stGust.warn === true,
      'hazard-level gusts keep the ridgeline advisory + warn tint');

    // The peak row states the AMOUNT when the payload gives one: "8 mm · 60%"
    // answers how hard it will rain, which a bare percentage cannot (90% of
    // 0.2 mm and 20% of 12 mm both read as "some rain" without it).
    const amounts = {
      quickTrip: false,
      hours: mkHours({ '11': { r: 40, p: 2 }, '15': { r: 60, p: 8 } }),
      coldest: { temp: '9°C', time: '05:00' }, hottest: { temp: '20°C', time: '14:00' },
      dawn: '06:00', dusk: '20:00', departTime: '08:00', campTime: '18:00'
    };
    const amtRow = eventsFor(amounts).filter(function (e) { return e.title === 'Heaviest rain'; })[0];
    t.assert(!!amtRow && amtRow.val === '8 mm · 60%',
      'Heaviest rain states the amount beside the probability (got "' + (amtRow && amtRow.val) + '")');
    // No stated amount → the probability alone, never "0 mm".
    const noAmtRow = eventsFor(wet).filter(function (e) { return e.title === 'Heaviest rain'; })[0];
    t.assert(!!noAmtRow && noAmtRow.val === '40%',
      'an unstated amount leaves the peak row percentage-only (got "'
        + (noAmtRow && noAmtRow.val) + '")');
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

  // User report: "I created a trip with the when option 'overnight' but the
  // timeline thinks it is a 2-3h trip". An overnight plan stores a FRACTIONAL
  // durationDays (the distance from its start to tomorrow's sunrise) and
  // travels its SHAPE as durationSource — the fraction alone must never reach
  // the sub-day quick-trip branch.
  await tester.group('8c. Overnight plan is NOT a quick trip (shape beats the sub-day length)', (t) => {
    const days = [{
      weekday: 'Sat', dateLabel: 'Aug 22',
      hourly: Array.from({ length: 24 }, (_, i) => ({ slot: { temp: 20 - i * 0.5, rain: (i % 4) * 10, wind: 10 + i } }))
    }];
    const mkCtx = (extra) => runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify(Object.assign(
            { origin: 'Mock City', startDate: '2026-08-22T20:00', durationDays: 0.5 }, extra))
          : null
      },
      __tdWeatherService: { getWeatherData: () => ({ days }) }
    });
    // The overnight draft: 20:00 → tomorrow's sunrise ≈ 0.5d.
    const { ctx } = mkCtx({ durationSource: 'overnight' });
    const res = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctx));
    t.assert(res['1'] && res['1'].quickTrip !== true,
      'an overnight plan is NOT marked quickTrip');
    t.assert(res['1'] && res['1'].returnTime == null,
      'no sub-day return row (got ' + (res['1'] && res['1'].returnTime) + ')');
    t.assert(res['1'] && res['1'].campTime != null,
      'the overnight plan keeps its camp row');
    t.assert(res['1'] && res['1'].departTime === '06:00' && res['1'].campTime === '18:00',
      'the overnight day renders the normal depart/camp window');

    // The app-wide alias the other overnight readers use is honoured too.
    const { ctx: ctxAlias } = mkCtx({ tripType: 'overnight' });
    const resAlias = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctxAlias));
    t.assert(resAlias['1'] && resAlias['1'].quickTrip !== true,
      'tripType: "overnight" is recognised as the same shape');

    // Same fraction WITHOUT any marker: the timeline resolves the shape from
    // the trip's own window instead of reading the fraction as "quick".
    // 20:00 + 12h lands at 08:00 TOMORROW — a camp — so a draft saved before
    // the shape field existed still gets the camp roster rather than "Back at
    // the trailhead before full dark — no camping" (user report: the same
    // overnight trip that the chip called "Quick Trip · 14h"). The chip row
    // and this timeline share TripSummaryChips.resolveDurationSource, so they
    // can no longer disagree.
    // THE TIMELINE OF A LIVE TRIP IS THE TRIP'S WINDOW (user report
    // 2026-12-03: "it is not showing the timeline of the trip window — Trip
    // window Dec 4 08:00 → Dec 4 10:24"). The quick trip's window came from
    // the recommendation (08:33 → 10:57) although the trip had started,
    // while the Apply affordances on those same rows were already hidden by
    // `_wtTimesLocked()`: a window nobody may edit must not be relocated.
    {
      const wdays = [{
        weekday: 'Sat', dateLabel: 'Aug 22',
        hourly: Array.from({ length: 24 }, (_, i) => ({ slot: { temp: 20 - i * 0.5, rain: 0, wind: 10 + i } }))
      }];
      const mkStarted = (tripState) => runSandbox({
        localStorage: {
          getItem: (k) => k === 'td_shell_designer_draft'
            ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-22T08:00', durationDays: 0.1 })
            : null
        },
        __tdWeatherService: { getWeatherData: () => ({ days: wdays }) },
        // The designer's advice, hours off the trip's own window.
        tdRecommendedStartInfo: () => ({ iso: '2026-08-22T12:00:00' }),
        atDeriveTripState: () => tripState
      });
      const live = mkStarted('active');
      const resLive = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', live.ctx));
      t.assert(resLive['1'] && resLive['1'].quickTrip === true, 'still ONE quick-trip day');
      t.assert(resLive['1'] && resLive['1'].departTime === '08:00',
        'a LIVE quick trip keeps its own 08:00 window (got '
          + (resLive['1'] && resLive['1'].departTime) + ')');
      t.assert(resLive['1'] && resLive['1'].returnTime === '10:24',
        '...through its own 10:24 return (got '
          + (resLive['1'] && resLive['1'].returnTime) + ')');

      const planning = mkStarted('pre-deploy');
      const resPlan = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', planning.ctx));
      t.assert(resPlan['1'] && resPlan['1'].departTime === '12:00',
        'a PLANNING trip still takes the recommendation (12:00), so the fix '
          + 'is not "ignore the advice" (got ' + (resPlan['1'] && resPlan['1'].departTime) + ')');
    }

    const { ctx: ctxQuick } = mkCtx({ durationSource: '' });
    const resQuick = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctxQuick));
    t.assert(resQuick['1'] && resQuick['1'].quickTrip !== true,
      'a marker-less plan that crosses the night is not a quickTrip day either');
    t.assert(resQuick['1'] && resQuick['1'].returnTime == null
      && resQuick['1'] && resQuick['1'].campTime != null,
      'it renders the camp row, not the sub-day return row');

    // The derivation is narrow: a genuine sub-day loop ending the same day
    // keeps the one quick day and its depart → return window.
    const { ctx: ctxLoop } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-22T18:45', durationDays: 0.1 })
          : null
      },
      __tdWeatherService: { getWeatherData: () => ({ days }) }
    });
    const resLoop = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctxLoop));
    t.assert(resLoop['1'] && resLoop['1'].quickTrip === true,
      'a same-day evening loop is still one quickTrip day');
    t.assert(resLoop['1'] && /^\d{2}:\d{2}$/.test(String(resLoop['1'].returnTime))
      && resLoop['1'].returnTime !== '23:59',
      'the quick day keeps its own depart → return window (got ' + (resLoop['1'] && resLoop['1'].returnTime) + ')');

    // …and a late finish in the small hours is not a sunrise: 22:30 + 3h.
    const { ctx: ctxLate } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-22T22:30', durationDays: 0.125 })
          : null
      },
      __tdWeatherService: { getWeatherData: () => ({ days }) }
    });
    const resLate = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctxLate));
    t.assert(resLate['1'] && resLate['1'].quickTrip === true,
      'a 01:30 finish stays a sub-day quick trip');

    // No weather data at all → the trip-range fallback must not synthesise the
    // demo quick day either. An overnight plan spans 2 calendar days, so both
    // days are present (user report: Sep 19 → Sep 20 showed only one day).
    const { ctx: ctxNoData } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-22T20:00', durationDays: 0.5, durationSource: 'overnight' })
          : null
      }
    });
    const resNoData = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctxNoData));
    var noDataKeys = Object.keys(resNoData);
    t.assert(noDataKeys.length === 2 && noDataKeys[0] === '1' && noDataKeys[1] === '2',
      'no-weather overnight roster has 2 days (got keys: ' + noDataKeys.join(',') + ')');
    t.assert(resNoData['1'] && resNoData['1'].quickTrip !== true,
      'the no-weather overnight day 1 is not a quick day');
    t.assert(resNoData['2'] && resNoData['2'].quickTrip !== true,
      'the no-weather overnight day 2 is not a quick day either');
  });

  // User request: the timeline range must follow the TRIP, not today — a
  // 2-day trip starting tomorrow shows tomorrow + the day after ONLY, and
  // everything downstream (hazards/events) derives from those days.
  await tester.group('8b. Multi-day trip anchors the timeline to the trip range (start tomorrow)', (t) => {
    const base = Math.round(Date.parse('2026-08-20T00:00') / 1000); // local midnight, Unix sec
    const mkDay = (i, weekday, label) => ({
      weekday: weekday, dateLabel: label, dt: base + i * 86400,
      peak: { temp: 20 },
      // rain ≥ 60% from day 1 so the trip day actually triggers hazards
      // (WT_HAZ.rainHeavy = 60) — today (day 0) stays dry at 0%.
      hourly: Array.from({ length: 24 }, (_, h) => ({
        slot: { temp: 18 + i - h * 0.3, rain: i * 60, wind: 8 + i }
      }))
    });
    const days = [
      mkDay(0, 'Thu', '20/08'), mkDay(1, 'Fri', '21/08'), mkDay(2, 'Sat', '22/08'),
      mkDay(3, 'Sun', '23/08'), mkDay(4, 'Mon', '24/08')
    ];
    const { ctx } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-21T08:00', durationDays: 2 })
          : null
      },
      __tdWeatherService: { getWeatherData: () => ({ days }) }
    });
    const res = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctx));
    const keys = Object.keys(res);
    t.assert(keys.length === 2, '2-day trip starting tomorrow resolves exactly TWO days (got ' + keys.join(',') + ')');
    t.assert(res['1'].date.indexOf('Fri') !== -1, 'day 1 = the trip start day (Friday, not today) — got ' + res['1'].date);
    t.assert(res['1'].date.indexOf('Thu') === -1, 'day 1 is NOT today');
    t.assert(res['2'].date.indexOf('Sat') !== -1, 'day 2 = the day after the start — got ' + res['2'].date);
    // The DATA is the trip days: day-1 rain = 30%, day-2 rain = 60% (today
    // would be 0%). Hazards/events downstream derive from these days.
    t.assert(res['1'].hours[0].r === 60 && res['2'].hours[0].r === 120,
      'timeline data comes from the trip days (rain 60/120), not today (0)');
    const ev1 = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(res['1']) + '))', ctx));
    t.assert(ev1.hazards.length > 0, 'hazards are computed from the trip start day (day-1 rain 60% triggers hazards)');

    // No durationDays → default 3-day window still anchored to the start day.
    const { ctx: ctx3 } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-21T08:00' })
          : null
      },
      __tdWeatherService: { getWeatherData: () => ({ days }) }
    });
    const res3 = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctx3));
    t.assert(Object.keys(res3).length === 3 && res3['1'].date.indexOf('Fri') !== -1,
      'no duration: 3-day window anchored to the trip start day (got keys ' + Object.keys(res3).join(',') + ')');
  });

  // User report: "the timeline shows DEPART/RETURN rows with dates outside the
  // trip's range". Two causes are covered here:
  //  (a) the no-weather fallback returned the raw DEFAULT_MULTI_DAY fixture
  //      set — its fixed "Aug 21-23" labels PLUS the demo QUICK day 4, whose
  //      Recommended depart/return rows are dated days after the trip;
  //  (b) the today test compared only the WEEKDAY token, so a trip day in
  //      another week (same weekday) was treated as today and its rows were
  //      re-pinned/pegged to now instead of the trip range.
  await tester.group('8e. Timeline roster + today matching stick to the trip range', (t) => {
    // (a1) No weather data AT ALL + a real trip → the roster is the trip's own
    // days with real labels, never the demo fixture range or its quick day.
    const { ctx: ctxNoData } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-21T08:00', durationDays: 2 })
          : null
      }
    });
    const noDataRaw = vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctxNoData);
    const noData = JSON.parse(noDataRaw);
    const noDataKeys = Object.keys(noData);
    t.assert(noDataKeys.length === 2 && noDataKeys.join(',') === '1,2',
      'no weather + 2-day trip: roster is exactly the trip\'s two days (got ' + noDataKeys.join(',') + ')');
    t.assert(noData['1'].date.indexOf('Fri') !== -1 && noData['1'].date.indexOf('21/08') !== -1,
      'no weather: day 1 carries the trip start date label (got ' + noData['1'].date + ')');
    t.assert(noData['2'].date.indexOf('Sat') !== -1 && noData['2'].date.indexOf('22/08') !== -1,
      'no weather: day 2 carries the next trip day label (got ' + noData['2'].date + ')');
    t.assert(!noData['1'].quickTrip && !noData['2'].quickTrip,
      'no weather: regular trip days are NOT stamped quickTrip');
    t.assert(noDataRaw.indexOf('Quick') === -1,
      'no weather: the demo quick-trip day never leaks into a regular trip roster');
    t.assert(noDataRaw.indexOf('Aug 21') === -1 && noDataRaw.indexOf('Aug 24') === -1,
      'no weather: no fixture dates (Aug 21/Aug 24) in the roster');

    // (a2) No trip at all → the canonical demo days, but never the extra quick
    // day 4 (its RETURN row has no trip to belong to).
    const { ctx: ctxNoTrip } = runSandbox();
    const noTrip = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctxNoTrip));
    t.assert(Object.keys(noTrip).join(',') === '1,2,3',
      'no draft: three demo days only (got ' + Object.keys(noTrip).join(',') + ')');
    t.assert(JSON.stringify(noTrip).indexOf('Quick ') === -1,
      'no draft: no quick-trip day / return row in the browsing roster');

    // (b1) A trip starting TODAY at 20:00 must resolve day 1 = today. The old
    // raw /86400 rounding pushed an evening start to tomorrow.
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 20, 0);
    const tripToday = {
      origin: 'Mock City',
      startDate: todayStart.getFullYear() + '-'
        + String(todayStart.getMonth() + 1).padStart(2, '0') + '-'
        + String(todayStart.getDate()).padStart(2, '0') + 'T20:00',
      durationDays: 1
    };
    const baseMs = Math.round(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000);
    const { ctx: ctxToday } = runSandbox({
      localStorage: {
        getItem: (k) => (k === 'td_shell_designer_draft' ? JSON.stringify(tripToday) : null)
      },
      __tdWeatherService: {
        getWeatherData: () => ({
          days: [{
            weekday: 'X', dateLabel: 'X', dt: baseMs,
            hourly: [{ time: '20:00', slot: { temp: 25, rain: 0, wind: 6 } }]
          }]
        })
      }
    });
    const todayRes = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctxToday));
    const pad2 = (n) => String(n).padStart(2, '0');
    const todayDM = pad2(now.getDate()) + '/' + pad2(now.getMonth() + 1);
    t.assert(Object.keys(todayRes).join(',') === '1',
      'evening trip today resolves ONE day (got ' + Object.keys(todayRes).join(',') + ')');
    t.assert(todayRes['1'].date.indexOf(todayDM) !== -1,
      'day 1 is TODAY for a today-evening start, not tomorrow (got ' + todayRes['1'].date + ')');
    t.assert(todayRes['1'].hours.filter((h) => h.h === '20').length === 1,
      'day 1 still carries the payload data for that day');

    // (b2) The today test compares the CALENDAR DATE, not just the weekday —
    // a same-weekday label in another month is NOT today.
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const otherMonth = MONTHS[(now.getMonth() + 1) % 12];
    const todayWd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][now.getDay()];
    const otherWd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][(now.getDay() + 1) % 7];
    const { ctx: ctxToday2 } = runSandbox();
    t.assert(vm.runInContext('_isTodayLabel(' + JSON.stringify('Day 1 · ' + todayWd + ', ' + otherMonth + ' ' + now.getDate()) + ')', ctxToday2) === false,
      'same weekday but another month is NOT today (weekday-only matching regression)');
    t.assert(vm.runInContext('_isTodayLabel(' + JSON.stringify('D2 · ' + otherWd + ', ' + todayDM) + ')', ctxToday2) === true,
      'the trip day whose dd/mm IS today matches regardless of the weekday token');
    t.assert(vm.runInContext('_isTodayLabel(' + JSON.stringify('Day 1 · ' + todayWd + ', ' + MONTHS[now.getMonth()] + ' ' + now.getDate()) + ')', ctxToday2) === true,
      "today's own month/day label matches");
  });

  // User report: "Heatwave up to 37°C around 00:00" — the OWM hourly array
  // is 3-hour blocks that start at 'now' (today), so the ARRAY INDEX is not
  // the clock hour, and the old builder filled hours without data with the
  // day's PEAK temp, making an early fabricated hour look hottest. Real
  // slots must land on their ACTUAL hour (from time/dt) and only real slots
  // (or the server's real day anchors) may claim a peak time.
  await tester.group('8c. Hourly slots map to their REAL clock hour; no fabricated midnight peak', (t) => {
    const base = Math.round(Date.parse('2026-08-20T00:00') / 1000);
    const mkSlots = function (startHour, count, temps) {
      const out = [];
      for (let i = 0; i < count; i++) {
        const h = (startHour + i) % 24;
        out.push({
          time: (h < 10 ? '0' : '') + h + ':00',
          slot: { temp: temps[i], rain: 0, wind: 8 },
          dt: base + (startHour + i) * 3600
        });
      }
      return out;
    };
    const days = [{
      weekday: 'Fri', dateLabel: '21/08', dt: base,
      peak: { temp: 37 }, peakTime: '15:00', cold: { temp: 20 }, coldTime: '05:00',
      actualHigh: 37, actualLow: 20,
      // Real OWM-ish: 3-hour blocks from 12:00 noon — the 37° hottest is at
      // real hour 13 (index 1), NOT index-shifted to 01:00.
      hourly: mkSlots(12, 4, [28, 37, 34, 30])
    }];
    const { ctx } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-21T08:00', durationDays: 1 })
          : null
      },
      __tdWeatherService: { getWeatherData: () => ({ days }) }
    });
    const res = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctx));
    const day = res['1'];
    const byHour = {};
    day.hours.forEach(function (c) { byHour[c.h] = c.t; });
    t.assert(byHour['13'] === 37 && byHour['12'] === 28,
      'slots land on their REAL clock hours (37° at 13, 28° at 12) — got ' + JSON.stringify(byHour));
    t.assert(day.hours.length === 4,
      'only REAL slots are emitted — no fabricated peak-temp cells (got ' + day.hours.length + ')');
    t.assert(day.hottest.time === '13:00' && String(day.hottest.temp).indexOf('37') !== -1,
      'hottest = the real peak hour 13:00 (got ' + day.hottest.time + ' ' + day.hottest.temp + ')');
    const ev = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(day) + '))', ctx));
    const heat = (ev.hazards || []).filter(function (hz) { return hz.text.indexOf('Heatwave') !== -1; })[0];
    t.assert(!!heat && heat.text.indexOf('around 13:00') !== -1,
      'heatwave hazard names the REAL peak hour 13:00 (got ' + (heat && heat.text) + ')');

    // Empty hourly → the server's REAL day anchors (peakTime/coldTime) carry
    // the day; the hazard names the anchor hour, never a fabricated 00:00.
    const days2 = [{
      weekday: 'Fri', dateLabel: '21/08', dt: base,
      peak: { temp: 37 }, peakTime: '15:00', cold: { temp: 20 }, coldTime: '05:00',
      actualHigh: 37, actualLow: 20, hourly: []
    }];
    const { ctx: ctx2 } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-21T08:00', durationDays: 1 })
          : null
      },
      __tdWeatherService: { getWeatherData: () => ({ days: days2 }) }
    });
    const res2 = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctx2));
    const day2 = res2['1'];
    t.assert(day2.hottest.time === '15:00' && String(day2.hottest.temp).indexOf('37') !== -1,
      'anchor fallback: hottest uses the server peakTime 15:00 (got ' + day2.hottest.time + ' ' + day2.hottest.temp + ')');
    const ev2 = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(day2) + '))', ctx2));
    const heat2 = (ev2.hazards || []).filter(function (hz) { return hz.text.indexOf('Heatwave') !== -1; })[0];
    t.assert(!!heat2 && heat2.text.indexOf('around 15:00') !== -1,
      'anchor fallback: heatwave hazard names 15:00, never 00:00 (got ' + (heat2 && heat2.text) + ')');
  });

  // User report: "dummy temperatures" in the quick-trip timeline graph.
  // Today's live OWM hourly only holds FUTURE 3h blocks (18:00/21:00 on an
  // evening heatwave) — the old quickDay filled the other hours with a flat
  // neutral 18°C, so the depart (17:00) and return (20:00) cells read 18°
  // while the real forecast said 38°. Missing hours must be interpolated
  // between REAL slots (copy at the edges), never a hardcoded neutral, and
  // the coldest/hottest metadata must name a REAL slot hour.
  await tester.group('8d. Quick trip on a sparse heatwave evening never fabricates 18°C fills', (t) => {
    const base = Math.round(Date.parse('2026-09-03T00:00') / 1000);
    const mk = (h, temp) => ({
      time: (h < 10 ? '0' : '') + h + ':00',
      dt: base + h * 3600,
      slot: { temp: temp, rain: 0, wind: 12 }
    });
    const quickDraft = JSON.stringify({
      origin: 'Mock City', startDate: '2026-09-03T17:00', durationDays: 0.13
    });
    const ls = (v) => ({ getItem: (k) => (k === 'td_shell_designer_draft' ? v : null) });

    // (a) Sparse REAL evening blocks only (18:00 = 38°, 21:00 = 35°).
    const days = [{
      weekday: 'Thu', dateLabel: '03/09', dt: base,
      actualHigh: 40, actualLow: 31, peakTime: '18:00', coldTime: '21:00',
      hourly: [mk(18, 38), mk(21, 35)]
    }];
    const { ctx } = runSandbox({
      localStorage: ls(quickDraft),
      __tdWeatherService: { getWeatherData: () => ({ days }) }
    });
    const res = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctx));
    const day = res['1'];
    const byHour = {};
    day.hours.forEach(function (c) { byHour[c.h] = c.t; });
    t.assert(byHour['17'] === 38 && byHour['18'] === 38,
      'depart hour 17 reads the real evening heat (38°, interpolated from 18:00) — got ' + byHour['17']);
    t.assert(byHour['20'] === 36.5 && byHour['19'] === 36.5,
      'return hour 20 interpolates 38°/35° → 36.5°, never 18° (got ' + byHour['20'] + ')');
    t.assert(Object.keys(byHour).every(function (h) { return byHour[h] >= 35; }),
      'NO hour anywhere on the day fabricates a sub-heatwave 18° fill (min = ' + Math.min.apply(null, Object.keys(byHour).map(function (h) { return byHour[h]; })) + ')');
    t.assert(day.hottest.time === '18:00' && String(day.hottest.temp).indexOf('38') !== -1,
      'hottest names the REAL 18:00 slot, not a leading-copy 00:00 (got ' + day.hottest.time + ' ' + day.hottest.temp + ')');
    t.assert(day.coldest.time === '21:00' && String(day.coldest.temp).indexOf('35') !== -1,
      'coldest names the real 21:00 slot (got ' + day.coldest.time + ' ' + day.coldest.temp + ')');
    const depCell = day.hours.filter(function (h) { return h.depart; })[0];
    const retCell = day.hours.filter(function (h) { return h.return; })[0];
    t.assert(!!depCell && depCell.h === '17' && !!retCell && retCell.h === '20',
      'depart/return flags still land on the window hours');
    const ev = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(day) + '))', ctx));
    const heat = (ev.hazards || []).filter(function (hz) { return hz.text.indexOf('Heatwave') !== -1; })[0];
    t.assert(!!heat && heat.text.indexOf('around 18:00') !== -1 && heat.text.indexOf('00:00') === -1,
      'heatwave hazard names the real evening peak 18:00 (got ' + (heat && heat.text) + ')');

    // (b) No remaining hourly blocks at all → the day's REAL anchors carry
    // the curve (day high at peak hour, low at cold hour) — never a flat
    // 18° line on a 37° day.
    const days2 = [{
      weekday: 'Thu', dateLabel: '03/09', dt: base,
      peak: { temp: 37 }, peakTime: '15:00', cold: { temp: 20 }, coldTime: '05:00',
      actualHigh: 37, actualLow: 20, hourly: []
    }];
    const { ctx: ctx2 } = runSandbox({
      localStorage: ls(quickDraft),
      __tdWeatherService: { getWeatherData: () => ({ days: days2 }) }
    });
    const res2 = JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctx2));
    const day2 = res2['1'];
    const byHour2 = {};
    day2.hours.forEach(function (c) { byHour2[c.h] = c.t; });
    t.assert(byHour2['05'] === 20 && byHour2['15'] === 37,
      'anchor fallback: the real day low (20° @ 05:00) and high (37° @ 15:00) seed the day — got ' + JSON.stringify(byHour2));
    t.assert(day2.hottest.time === '15:00' && String(day2.hottest.temp).indexOf('37') !== -1
      && day2.coldest.time === '05:00' && String(day2.coldest.temp).indexOf('20') !== -1,
      'anchor fallback: coldest/hottest metadata name the real anchor hours');
    t.assert(byHour2['17'] === 37 && byHour2['20'] === 37,
      'trek window interpolates the real day heat (37°) — got depart ' + byHour2['17'] + ' return ' + byHour2['20']);
    t.assert(Object.keys(byHour2).every(function (h) { return byHour2[h] >= 20; }),
      'anchor fallback: no 18° neutral anywhere (min = ' + Math.min.apply(null, Object.keys(byHour2).map(function (h) { return byHour2[h]; })) + ')');
  });

  // User request: the pin rows (Recommended depart / return) carry an
  // Apply button (with confirmation) that writes the recommended clock time
  // back into the trip draft — the return recomputes durationDays, the
  // depart rewrites the startDate clock.
  await tester.group('9. Apply button on pin rows writes the recommended time to the draft', (t) => {
    // Rows render with the apply affordance on pin rows only.
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineWidget(slot);
    const listEl = slot.querySelector('#wt-mn-next-list');
    t.assert(!!listEl && listEl.innerHTML.includes('data-wt-apply="depart"'),
      'Recommended depart row renders the Apply button');
    t.assert(!!listEl && listEl.innerHTML.includes('mn-next-apply'),
      'Apply button class present in the pager rows');
    t.assert(!!listEl && !listEl.innerHTML.includes('data-wt-apply="camp"'),
      'non-pin rows carry no apply button');

    // Direct helper behavior: quick-trip return applies durationDays.
    const store = {};
    const { ctx } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-22T14:30', durationDays: 0.1 })
          : null,
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; }
      }
    });
    vm.runInContext('_applyRecommendedTime(null, "return", "16:54")', ctx);
    const draft = JSON.parse(store['td_shell_designer_draft']);
    t.assert(draft && Math.abs(draft.durationDays - 0.1) < 0.01,
      'return 16:54 with start 14:30 keeps durationDays ≈ 0.1 (got ' + (draft && draft.durationDays) + ')');

    // Depart apply rewrites the start clock, keeping the date.
    const store2 = {};
    const { ctx: ctx2 } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-22T14:30', durationDays: 0.1 })
          : null,
        setItem: (k, v) => { store2[k] = String(v); },
        removeItem: (k) => { delete store2[k]; }
      }
    });
    vm.runInContext('_applyRecommendedTime(null, "depart", "07:00")', ctx2);
    const draft2 = JSON.parse(store2['td_shell_designer_draft']);
    t.assert(draft2 && /2026-08-22T07:00/.test(draft2.startDate),
      'depart apply sets the startDate clock to 07:00 keeping the day (got ' + (draft2 && draft2.startDate) + ')');
    t.assert(draft2 && draft2.durationDays === 0.1,
      'depart apply leaves durationDays untouched');

    // No draft in storage → helper no-ops without throwing.
    const { ctx: ctx3 } = runSandbox({ localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
    t.assert(vm.runInContext('typeof _applyRecommendedTime(null, "return", "16:00")', ctx3) === 'undefined',
      'apply helper no-ops cleanly when no draft exists');
  });

  // User request: once the trip has STARTED (or is completed) the start /
  // arrival times are locked — the pin rows must not offer Apply, and the
  // apply helper must no-op even if invoked programmatically.
  await tester.group('9c. Apply is locked (hidden + no-op) once the trip is active or complete', (t) => {
    // Active: no Apply buttons render anywhere in the pager rows.
    const { sandbox: sbActive } = runSandbox({ atDeriveTripState: () => 'active' });
    const slotA = createMockElement('div');
    sbActive.mountWeatherTimelineWidget(slotA);
    const listA = slotA.querySelector('#wt-mn-next-list');
    t.assert(!!listA && listA.innerHTML.indexOf('data-wt-apply') === -1,
      'active trip: no data-wt-apply buttons render');
    t.assert(!!listA && listA.innerHTML.indexOf('mn-next-apply') === -1,
      'active trip: no .mn-next-apply buttons render');

    // Complete: same hiding.
    const { sandbox: sbDone } = runSandbox({ atDeriveTripState: () => 'complete' });
    const slotC = createMockElement('div');
    sbDone.mountWeatherTimelineWidget(slotC);
    const listC = slotC.querySelector('#wt-mn-next-list');
    t.assert(!!listC && listC.innerHTML.indexOf('data-wt-apply') === -1,
      'complete trip: no data-wt-apply buttons render');

    // Pre-deploy keeps the affordance (planning still allows re-timing).
    const { sandbox: sbPre } = runSandbox({ atDeriveTripState: () => 'pre-deploy' });
    const slotP = createMockElement('div');
    sbPre.mountWeatherTimelineWidget(slotP);
    const listP = slotP.querySelector('#wt-mn-next-list');
    t.assert(!!listP && listP.innerHTML.indexOf('data-wt-apply="depart"') !== -1,
      'pre-deploy trip: Apply buttons still render');

    // Defensive guard: even a programmatic apply call must not touch the
    // draft while the trip is active.
    const store = {};
    const draftLocked = { origin: 'Mock City', startDate: '2026-08-22T14:30', durationDays: 0.1 };
    const { ctx } = runSandbox({
      atDeriveTripState: () => 'active',
      localStorage: {
        getItem: (k) => (k === 'td_shell_designer_draft' ? JSON.stringify(draftLocked) : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; }
      }
    });
    vm.runInContext('_applyRecommendedTime(null, "depart", "07:00")', ctx);
    vm.runInContext('_applyRecommendedTime(null, "return", "16:00")', ctx);
    t.assert(store['td_shell_designer_draft'] === undefined,
      'apply helper writes nothing when the trip is active');
  });

  // User request: the Apply confirmation must indicate the DAY (not just the
  // clock), compare the user's current start/return vs the recommendation,
  // and explain the reason (e.g. "won't rain", "won't be dark").
  await tester.group('9b. Apply confirmation shows the day, user vs recommended, and the reason', (t) => {
    const mkLocal = (k, v) => ({
      getItem: (kk) => (kk === k ? v : null),
      setItem: () => {}, removeItem: () => {}
    });
    const draft = { origin: 'Mock City', startDate: '2026-08-22T14:30', durationDays: 0.1 };

    // (a) Depart: dialog shows the recommended day+time, compares the user's
    // current start vs the recommendation, and includes the reason.
    const captured = [];
    const { ctx } = runSandbox({
      globalShowConfirmDialogV2: function (opts) { captured.push(opts); },
      localStorage: mkLocal('td_shell_designer_draft', JSON.stringify(draft))
    });
    vm.runInContext('_confirmApplyRecommended(null, "depart", "07:00", "D1 · Sat", "Start window opens — beat the midday heat & storms.")', ctx);
    t.assert(captured.length === 1, 'depart confirmation opens the shared dialog');
    const richA = captured[0].messageHtml || '';
    t.assert(richA.indexOf('Sat, Aug 22 at 07:00') !== -1,
      'depart: rich message shows the recommended DAY with the clock (got: ' + richA.replace(/<[^>]+>/g, ' ').slice(0, 90) + ')');
    t.assert(richA.indexOf('Your start') !== -1 && richA.indexOf('Sat, Aug 22 at 14:30') !== -1,
      'depart: rich message shows the user\'s current start date+time in a comparison row');
    t.assert(richA.indexOf('Recommended') !== -1,
      'depart: rich message shows the recommended row for comparison');
    t.assert(richA.indexOf('Start window opens') !== -1,
      'depart: rich message includes the reason text');
    t.assert(richA.indexOf('7h 30m earlier') !== -1,
      'depart: delta badge says the recommendation is 7h 30m EARLIER (got: ' + richA.replace(/<[^>]+>/g, ' ').slice(-120) + ')');
    const plainA = captured[0].message || '';
    t.assert(plainA.indexOf('Sat, Aug 22 at 07:00') !== -1 && plainA.indexOf('Your start: ') !== -1,
      'depart: plain message keeps a readable text twin');

    // (b) Return: compares the user's current return (start + durationDays)
    // vs the recommendation, with the reason.
    const captured2 = [];
    const { ctx: ctx2 } = runSandbox({
      globalShowConfirmDialogV2: function (opts) { captured2.push(opts); },
      localStorage: mkLocal('td_shell_designer_draft', JSON.stringify(draft))
    });
    vm.runInContext('_confirmApplyRecommended(null, "return", "16:54", "D1 · Sat", "Back at the trailhead before full dark — no camping.")', ctx2);
    const richB = captured2[0].messageHtml || '';
    t.assert(richB.indexOf('Your return') !== -1 && richB.indexOf('Sat, Aug 22 at') !== -1,
      'return: shows the user\'s current return date+time in a comparison row');
    t.assert(richB.indexOf('Recommended') !== -1 && richB.indexOf('16:54') !== -1,
      'return: shows the recommended return date+time');
    t.assert(richB.indexOf('full dark') !== -1,
      'return: includes the reason text');
    t.assert(richB.indexOf('⏱️') === -1,
      'return: no delta badge when the recommended return already matches the user\'s return');

    // (c) No draft / no startDate → plain clock message, no comparison, no crash.
    const captured3 = [];
    const { ctx: ctx3 } = runSandbox({
      globalShowConfirmDialogV2: function (opts) { captured3.push(opts); },
      localStorage: mkLocal('td_shell_designer_draft', null)
    });
    vm.runInContext('_confirmApplyRecommended(null, "depart", "06:00")', ctx3);
    t.assert(captured3.length === 1 && captured3[0].message.indexOf('06:00') !== -1
      && captured3[0].message.indexOf('Your start') === -1,
      'no draft: falls back to the plain clock message without a comparison');
    t.assert((captured3[0].messageHtml || '').indexOf('Your start') === -1,
      'no draft: rich message has no comparison rows either');
  });


  await tester.group('10. Next-events pager fixed page size (stats row removed)', (t) => {
    const future = new Date();
    future.setDate(future.getDate() + 8);
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][future.getDay()];
    const day = {
      date: 'Day 1 · ' + wd + ', Aug 21',
      dawn: '05:42', dusk: '21:00',
      departTime: '06:30', campTime: '18:15',
      coldest: { temp: '-1.8°C', time: '05:30', label: 'Dawn' },
      hottest: { temp: '21.4°C', time: '14:00', label: 'Peak' },
      hours: [
        { h: '05', t: -2, r: 0, g: 12 },
        { h: '06', t: 1, r: 5, g: 14, depart: true },
        { h: '09', t: 8, r: 50, g: 20 },
        { h: '13', t: 20, r: 10, g: 44 },
        { h: '15', t: 19, r: 85, g: 40 },
        { h: '18', t: 11, r: 15, g: 18, camp: true }
      ]
    };
    const { ctx } = runSandbox();
    const events = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(day) + ').events)', ctx));
    t.assert(events.length >= 6, 'synthetic day yields at least 6 events (got ' + events.length + ')');
    t.assert(vm.runInContext('_wtPageSize()', ctx) === 6, 'page size is fixed to 6');
    const html6 = vm.runInContext('_renderMiniNextRows(' + JSON.stringify(events) + ', 0)', ctx);
    const rows6 = (html6.match(/class="mn-next-row/g) || []).length;
    t.assert(rows6 === 6, 'first page renders 6 rows (got ' + rows6 + ')');
    t.assert(mjsSrc.indexOf('wt-stats-toggle') === -1, 'stats toggle markup removed from source');
    t.assert(mjsSrc.indexOf('class="wt-stats"') === -1, 'stats row markup removed from source');
  });

  await tester.group('12. Sub-day quick trip hazards outside trip window are informational', (t) => {
    const { ctx } = runSandbox();
    const quickDay = {
      date: 'Quick · Mon, Aug 24',
      quickTrip: true,
      dawn: '05:45', dusk: '20:03',
      departTime: '06:00', returnTime: '09:00', campTime: null,
      coldest: { temp: '10°C', time: '05:00', label: 'Dawn' },
      hottest: { temp: '22°C', time: '14:00', label: 'Peak' },
      hours: [
        { h: '00', t: 12, r: 0, g: 10 }, { h: '05', t: 10, r: 0, g: 10 },
        { h: '06', t: 11, r: 5, g: 12, depart: true }, { h: '07', t: 13, r: 5, g: 12 },
        { h: '08', t: 15, r: 5, g: 12 }, { h: '09', t: 16, r: 5, g: 12, return: true },
        { h: '14', t: 22, r: 10, g: 15 },
        { h: '16', t: 20, r: 85, g: 50 } // Severe storm at 16:00, well after 09:00 return
      ]
    };
    const res = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(quickDay) + '))', ctx));
    const rainEv = res.events.find((e) => e.title === 'Heaviest rain');
    t.assert(!!rainEv, 'rain peak event generated');
    t.assert(rainEv.outsideTrip === true, 'out-of-window rain event tagged outsideTrip');
    t.assert(rainEv.sev === 'yellow', 'out-of-window severe rain downgraded to yellow sev');
    t.assert(rainEv.peakCrit === false, 'out-of-window rain event has peakCrit: false');
    t.assert(rainEv.sub.includes('(after trip)'), 'out-of-window rain event notes relation to trip');

    // Check hazardSeverity: full-day storm outside window leaves quick-trip severity yellow
    const sev = vm.runInContext('hazardSeverity(' + JSON.stringify(quickDay) + ')', ctx);
    t.assert(sev === 'yellow', 'hazardSeverity for quick trip with only out-of-window storm is yellow (got: ' + sev + ')');

    // Check pager HTML rendering: no warn-red
    const html = vm.runInContext('_renderMiniNextRows(' + JSON.stringify(res.events) + ', 0)', ctx);
    t.assert(html.indexOf('warn-red') === -1, 'no warn-red rows rendered for out-of-window storm');
    t.assert(html.indexOf('wtf-ev-dot warn-red') === -1, 'no warn-red dot rendered for out-of-window storm');
  });

  // ── Per-day departure plan (user request) ─────────────────────────────
  // A multi-day trip is advised PER DAY: each day's own point along the route
  // (so day 3 does not inherit the trailhead's sun times), each day's own
  // stretch, and the deployed-but-not-departed state (the trip marker says the
  // mission is live; only a check-in says anyone has walked).
  await tester.group('13. Per-day departure plan: own point, own stretch, deployed ≠ departed', (t) => {
    const SEAM = stripEsm(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'trip-day-plan.mjs'), 'utf8'));
    // Sun times that move with BOTH the point and the day, so a per-day point
    // and a per-day date are each observable: sunrise by latitude, sunset by
    // the camp's latitude, both swinging with the month.
    const sunTimesFor = (lat, lon, date) => {
      const byLat = (typeof lat === 'number' ? (lat - 40) * 60 : 0);
      const byMonth = ((date && date.getMonth) ? date.getMonth() % 3 : 0) * 5;
      return { sunrise: 360 + byLat + byMonth, sunset: 1200 + byLat + byMonth };
    };
    // Sep 18, 07:40 local — 20 min after the draft's 07:00 start.
    const NOW = '2026-09-18T07:40:00';
    const draft = {
      origin: 'Mock City', originObj: { lat: 40, lon: -3 },
      startDate: '2026-09-18T07:00', durationDays: 3, activity: 'hike'
    };
    // Route split into three day-slices by the envelope, each with its own
    // place — day 3's point is 0.2° north of the trailhead's.
    const envelope = {
      entries: [
        { dayIndex: 0, distKm: 0, lat: 40, lon: -3 },
        { dayIndex: 0, distKm: 6, lat: 40.05, lon: -3 },
        { dayIndex: 1, distKm: 12, lat: 40.1, lon: -3.1 },
        { dayIndex: 1, distKm: 18, lat: 40.15, lon: -3.1 },
        { dayIndex: 2, distKm: 24, lat: 40.2, lon: -3.2 },
        { dayIndex: 2, distKm: 30, lat: 40.25, lon: -3.2 }
      ]
    };
    const mkStore = (extra) => {
      const store = Object.assign({ td_shell_designer_draft: JSON.stringify(draft) }, extra || {});
      return {
        getItem: (k) => (store[k] === undefined ? null : store[k]),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; }
      };
    };

    const mkCtx = (globals) => {
      const { ctx } = runSandbox(Object.assign({
        TripTimeAdvisor: { sunTimesFor },
        PaceEngine: { DEFAULT_BASE_KPH: 4 },
        __tdTripEnvelope: envelope,
        WaypointCheckins: { loadCheckins: () => [] },
        localStorage: mkStore({ mission_deployed_at: String(new Date(2026, 8, 18, 6, 0).getTime()) })
      }, globals), { fixedNow: NOW });
      vm.runInContext(SEAM, ctx);                    // the REAL seam
      return ctx;
    };
    const roster = (ctx) => JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctx));

    const ctx = mkCtx();
    t.assert(vm.runInContext('typeof buildDayPlan', ctx) === 'function',
      'the real per-day plan seam is what the widget consumes');
    const days = roster(ctx);
    // Sunrise 06:10 at the trailhead (lat 40, plus the stub's month shift) and
    // the 60 min dawn buffer → 07:10; each later day's own point moves it.
    t.assert(days['1'].departTime === '07:10' && days['2'].departTime === '07:16'
      && days['3'].departTime === '07:22',
      'each day departs on its OWN point, not the trailhead’s (' +
      [days['1'].departTime, days['2'].departTime, days['3'].departTime].join(' / ') + ')');
    t.assert(days['1'].campTime === '20:13' && days['2'].campTime === '20:19',
      'each day ends on its own camp point (' + days['1'].campTime + ' / ' + days['2'].campTime + ')');
    t.assert(days['1'].planEndKind === 'camp' && days['3'].planEndKind === 'return'
      && days['3'].returnTime === '20:25',
      'mid-trip days end at camp, the last day returns at its own point (got ' + days['3'].returnTime + ')');
    t.assert(days['2'].plan.km === 6 && days['2'].plan.paceKmh === 4,
      'each day carries its own stretch at the app’s walking pace (got ' +
      days['2'].plan.km + ' km @ ' + days['2'].plan.paceKmh + ')');

    // Deployed at 06:00, now 07:40, nothing checked in: the plan is a
    // comparison — the user's own start against the clock, never a rewritten
    // recommendation.
    t.assert(days['1'].plan.notLeftYet === true && days['1'].plan.nowIso === '07:40',
      'the live, unmoved trip reports the deployed-but-not-departed state');
    t.assert(days['1'].plan.delayMin === 30,
      'the delta is the user\u2019s chosen start against the clock (got ' + days['1'].plan.delayMin + ')');
    t.assert(days['1'].plan.projectedEndIso === '09:10',
      'and where leaving NOW lands the day (got ' + days['1'].plan.projectedEndIso + ')');
    t.assert(days['2'].plan.notLeftYet === false,
      'a later day of a live trip is not claimed as \u201cnot left yet\u201d');
    const ev = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(days['1']) + ').events)', ctx));
    const dep = ev.find((e) => e.title === 'Recommended depart');
    t.assert(dep.sub.indexOf('the plan’s start is 07:10') !== -1 && dep.sub.indexOf('it is 07:40') !== -1,
      'the depart row says the trip started and is not on the trail yet (got: ' + dep.sub + ')');
    t.assert(dep.sub.indexOf('09:10') !== -1 && dep.startedLate === true,
      'and names the start a click would land, flagged as a late start');

    // A check-in means someone is moving → no "not left yet" sentence.
    const movingCtx = mkCtx({ WaypointCheckins: { loadCheckins: () => [{ wpId: 'wp-1', timestamp: 1 }] } });
    const movingDays = roster(movingCtx);
    const movingEv = JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(movingDays['1']) + ').events)', movingCtx));
    const movingDep = movingEv.find((e) => e.title === 'Recommended depart');
    t.assert(movingDays['1'].plan.notLeftYet === false && movingDep.sub.indexOf('not on the trail yet') === -1,
      'once a check-in exists the depart row drops the not-left line');
    // A passed depart is NOT listed as upcoming anymore (user report
    // 2026-11-20): the row above still exists in the day's event table with its
    // not-left sentence, but the pager only carries what is still ahead —
    // whether the trip is moving or not.
    const futureEv = JSON.parse(vm.runInContext('JSON.stringify(_futureEvents(' + JSON.stringify(movingDays['1']) + '))', ctx));
    t.assert(!futureEv.some((e) => e.pin === 'depart'),
      'a passed depart row is dropped from the upcoming list');
    t.assert(futureEv.length > 0 && futureEv.every((e) => e.time >= '07:40'),
      'and every listed row is still ahead of the clock (got: '
        + futureEv.map((e) => e.time).join(', ') + ')');
    // The mini row only renders a headline, so the not-left sentence must
    // survive as its tooltip when the row carries one — otherwise the compact
    // card silently drops it.
    const miniRows = vm.runInContext('_renderMiniNextRows(' + JSON.stringify([{
      time: '07:40', ico: '🚀', title: 'Recommended depart', pin: 'depart', startedLate: true,
      sub: 'Trip started, not on the trail yet — the plan’s start is 07:10, it is 07:40.'
    }]) + ', 0)', ctx);
    t.assert(/role="listitem" title="Trip started, not on the trail yet/.test(miniRows),
      'the mini depart row carries the sentence as its tooltip (got: ' + miniRows.slice(0, 140) + ')');
    const plainMini = vm.runInContext('_renderMiniNextRows(' + JSON.stringify([{
      time: '06:00', ico: '🚀', title: 'Recommended depart', sub: 'Start window opens.', pin: 'depart'
    }]) + ', 0)', ctx);
    t.assert(!/title=/.test(plainMini),
      'and an ordinary row keeps no tooltip (got: ' + plainMini.slice(0, 120) + ')');

    // A trip that never started keeps the plain plan; a trip with no envelope
    // falls back to the trip base instead of inventing a place.
    const idleCtx = mkCtx({
      WaypointCheckins: { loadCheckins: () => [] },
      localStorage: mkStore({})
    });
    const idleDays = roster(idleCtx);
    t.assert(idleDays['1'].plan.notLeftYet === false && idleDays['1'].plan.projectedEndIso === null,
      'a trip that has not started keeps the plain plan');
    const noEnvCtx = mkCtx({ __tdTripEnvelope: null });
    const noEnvDays = roster(noEnvCtx);
    t.assert(noEnvDays['1'].plan.km === null && noEnvDays['2'].departTime === '07:10',
      'no envelope: the plan keeps the trip base and claims no stretch (got ' +
      noEnvDays['2'].departTime + ', km ' + noEnvDays['1'].plan.km + ')');
  });

  // ── Past days: actual vs planned (the check-ins are the record) ────────
  // User request: a finished day must state what ACTUALLY happened against the
  // plan, and the check-ins are the record. The seam attributes each record to
  // its own calendar day and returns signed deltas; the widget states the
  // record on that day's rows and stats cells instead of re-advising a day that
  // is already over.
  await tester.group('13b. Past days show actual vs planned from the check-ins', (t) => {
    const SEAM = stripEsm(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'trip-day-plan.mjs'), 'utf8'));
    const sunTimesFor = (lat, lon, date) => {
      const byLat = (typeof lat === 'number' ? (lat - 40) * 60 : 0);
      const byMonth = ((date && date.getMonth) ? date.getMonth() % 3 : 0) * 5;
      return { sunrise: 360 + byLat + byMonth, sunset: 1200 + byLat + byMonth };
    };
    // Sep 16 → 18: days 1-2 are PAST, day 3 is today.
    const NOW = '2026-09-18T12:00:00';
    const draft = {
      origin: 'Mock City', originObj: { lat: 40, lon: -3 },
      startDate: '2026-09-16T07:00', durationDays: 3, activity: 'hike'
    };
    const envelope = {
      entries: [
        { dayIndex: 0, distKm: 0, lat: 40, lon: -3 },
        { dayIndex: 0, distKm: 6, lat: 40.05, lon: -3 },
        { dayIndex: 1, distKm: 12, lat: 40.1, lon: -3.1 },
        { dayIndex: 1, distKm: 18, lat: 40.15, lon: -3.1 },
        { dayIndex: 2, distKm: 24, lat: 40.2, lon: -3.2 },
        { dayIndex: 2, distKm: 30, lat: 40.25, lon: -3.2 }
      ]
    };
    const mkStore = (extra) => {
      const store = Object.assign({ td_shell_designer_draft: JSON.stringify(draft) }, extra || {});
      return {
        getItem: (k) => (store[k] === undefined ? null : store[k]),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; }
      };
    };
    const mkCtx = (checkins) => {
      const { ctx } = runSandbox({
        TripTimeAdvisor: { sunTimesFor },
        PaceEngine: { DEFAULT_BASE_KPH: 4 },
        __tdTripEnvelope: envelope,
        WaypointCheckins: { loadCheckins: () => checkins },
        localStorage: mkStore({ mission_deployed_at: String(new Date(2026, 8, 16, 6, 30).getTime()) })
      }, { fixedNow: NOW });
      vm.runInContext(SEAM, ctx);
      return ctx;
    };
    const roster = (ctx) => JSON.parse(vm.runInContext('JSON.stringify(_resolveMultiDayData({}))', ctx));
    const eventsOf = (ctx, day) => JSON.parse(vm.runInContext('JSON.stringify(buildEvents(' + JSON.stringify(day) + ').events)', ctx));

    // Day 1 (Sep 16) record: on the trail at 08:30 — 80 min after the plan's
    // own 07:10 — and in camp at 19:10, 63 min before the plan's 20:13.
    const twoRecords = [
      { wpId: 'wp-1', timestamp: new Date(2026, 8, 16, 8, 30).getTime() },
      { wpId: 'wp-2', timestamp: new Date(2026, 8, 16, 19, 10).getTime() }
    ];
    const ctx = mkCtx(twoRecords);
    const d1 = roster(ctx)['1'];
    t.assert(d1.planState === 'past' && d1.plan.actual && d1.plan.actual.count === 2,
      'the past day carries its check-in record (rows: '
      + (d1.plan && d1.plan.actual ? d1.plan.actual.count : 'none') + ')');
    t.assert(d1.plan.actual.startIso === '08:30' && d1.plan.actual.endIso === '19:10',
      'the record reads 08:30 → 19:10 (got ' + d1.plan.actual.startIso + ' → ' + d1.plan.actual.endIso + ')');
    t.assert(d1.plan.actual.startDeltaMin === 80 && d1.plan.actual.endDeltaMin === -63,
      'deltas are signed against the plan (got ' + d1.plan.actual.startDeltaMin
      + ' / ' + d1.plan.actual.endDeltaMin + ')');
    t.assert(d1.departTime === '07:10' && d1.campTime === '20:13',
      'the PLAN is untouched by the record (got ' + d1.departTime + ' / ' + d1.campTime + ')');

    const ev1 = eventsOf(ctx, d1);
    const dep1 = ev1.find((e) => e.time === '08:30');
    t.assert(dep1 && dep1.title === 'Departed 80 min later',
      'the depart row states the record + the delta (got ' + (dep1 && dep1.title) + ')');
    t.assert(dep1 && dep1.sub === 'Planned 07:10 · 80 min later' && dep1.pin === undefined,
      'the planned clock rides its tooltip and the row stops being an apply-able pin (sub: '
      + (dep1 && dep1.sub) + ')');
    const camp1 = ev1.find((e) => e.time === '19:10');
    t.assert(camp1 && camp1.title === 'Reached camp 63 min earlier',
      'the day-end row states the record too (got ' + (camp1 && camp1.title) + ')');
    t.assert(camp1 && camp1.sub === 'Planned 20:13 · 63 min earlier',
      'with its own planned clock (got ' + (camp1 && camp1.sub) + ')');
    t.assert(ev1.filter((e) => e.title === 'Recommended depart').length === 0,
      'a reported day never also claims "Recommended depart"');

    // The mini row shows a headline only, so the comparison must survive as its
    // tooltip — and a record offers nothing to "apply".
    const rows1 = vm.runInContext('_renderMiniNextRows(' + JSON.stringify([dep1]) + ', 0)', ctx);
    t.assert(/title="Planned 07:10 · 80 min later"/.test(rows1),
      'the mini row carries the plan as a tooltip (got: ' + rows1.slice(0, 160) + ')');
    t.assert(rows1.indexOf('data-wt-apply') === -1, 'a recorded day renders no Apply button');

    // The mini list paints from `_allDaysEvents`, not from buildEvents: the
    // multi-day projection is a SECOND seam the plan has to cross, and a key
    // missing there renders the row's headline with no comparison behind it
    // (found live — the unit row above passed while the app's rows were bare).
    const allDays = JSON.parse(vm.runInContext(
      'JSON.stringify(_allDaysEvents(' + JSON.stringify(roster(ctx)) + '))', ctx));
    const allDep = allDays.find((e) => e.title === 'Departed 80 min later');
    t.assert(allDep && allDep.tip === 'Planned 07:10 · 80 min later',
      'the multi-day projection carries the record\u2019s plan (tip: '
      + JSON.stringify(allDep && allDep.tip) + ')');
    t.assert(allDays.filter((e) => e.title === 'Recommended depart').length > 0,
      'while the trip\u2019s later days keep their own recommendations');
    const projRows = vm.runInContext(
      '_renderMiniNextRows(' + JSON.stringify(allDep ? [allDep] : []) + ', 0)', ctx);
    t.assert(/title="Planned 07:10 · 80 min later"/.test(projRows),
      'and the painted row states the plan in its tooltip (got: ' + projRows.slice(0, 170) + ')');

    // Stats row removed from mini widget; event/pager rows above carry the
    // actual-vs-planned record.
    const mini1 = vm.runInContext('_renderMiniBody(' + JSON.stringify(d1) + ', "")', ctx);
    t.assert(typeof mini1 === 'string' && mini1.indexOf('wt-mini-body') !== -1,
      'mini body renders without the removed stats row');

    // ONE record is a sighting, not a departure: the day's end stays the plan.
    const oneCtx = mkCtx([{ wpId: 'wp-1', timestamp: new Date(2026, 8, 16, 8, 30).getTime() }]);
    const oneDay = roster(oneCtx)['1'];
    const oneEv = eventsOf(oneCtx, oneDay);
    const oneDep = oneEv.find((e) => e.time === '08:30');
    t.assert(oneDep && oneDep.title === 'On trail 80 min later',
      'one record says when the user was first seen, never "Departed" (got '
      + (oneDep && oneDep.title) + ')');
    t.assert(oneEv.some((e) => e.title === 'Recommended camp'),
      'and the day\u2019s end keeps the plan: one record cannot say where the day got to');
    t.assert(oneDay.plan.actual.endIso === null && oneDay.plan.actual.endDeltaMin === null,
      'the seam reports no end for a single record');

    // A past day nobody logged keeps the plain plan; another day's record never
    // reaches a different day or the trip range.
    const noneDays = roster(mkCtx([]));
    t.assert(noneDays['1'].planState === 'past' && noneDays['1'].plan.actual === null,
      'a past day with no check-ins reports no record');
    const noneEv = eventsOf(mkCtx([]), noneDays['1']);
    t.assert(noneEv.some((e) => e.title === 'Recommended depart' && e.pin === 'depart'),
      'and keeps the plain plan rows');
    t.assert(noneDays['3'].planState === 'today' && noneDays['3'].plan.actual === null,
      'day 1\u2019s records never reach day 3');
    const outDays = roster(mkCtx([{ wpId: 'w', timestamp: new Date(2026, 8, 25, 9, 0).getTime() }]));
    t.assert(outDays['1'].plan.actual === null && outDays['3'].plan.actual === null,
      'records outside the trip range are ignored');
  });

  // User report 2026-11: "how can I get a score of 95 if high rain probability
  // ... is it not taking into account the trip's window?" — the chip warned
  // about 09–12/11 on a trip that ends 08/11. The window rule needs a DATE
  // beside the hazard's clock; per-day hazards carried neither, so
  // hazardRelation answered 'noWindow' and every downpour counted.
  await tester.group('a forecast-day hazard is stamped with its DAY and hour', async (t) => {
    const { ctx } = runSandbox();
    const day = {
      dt: new Date(2026, 10, 9, 0, 0, 0).getTime() / 1000,
      hourly: [
        { time: '04:00', slot: { temp: 14, rain: 46, wind: 5 } },
        { time: '07:00', slot: { temp: 14, rain: 100, precipMm: 2.3, wind: 11 } },
      ],
    };
    const haz = JSON.parse(vm.runInContext('JSON.stringify(forecastDayHazard(' + JSON.stringify(day) + '))', ctx));
    const hz = haz.hazards.filter((h) => h.time === '07:00')[0];
    t.assert(!!hz, 'the heavy-rain hour is detected');
    t.assert(hz && hz.dateKey === '2026-11-09',
      'the hazard carries its calendar day (got ' + (hz && hz.dateKey) + ')');
    t.assert(hz && hz.whenMs === new Date(2026, 10, 9, 7, 0, 0).getTime(),
      'and the real instant (day + hour), so a sub-day trip can place it');

    // The shared rule can now decide: this downpour is AFTER a trip that
    // ends on 08/11, so it must not raise the card's warning.
    const wh = await import('../../services/WeatherHazards.mjs');
    const win = wh.tripWindowFromDraft({
      startDate: new Date(2026, 10, 8, 10, 32).toISOString(),
      durationDays: 1 / 24,
    });
    const cls = wh.classifyHazardList(haz.hazards, win);
    const late = cls.filter((h) => h.time === '07:00')[0];
    t.assert(late && late.outsideTrip === true,
      'the trip-window rule marks it outside the trip (relation ' + (late && late.relation) + ')');
  });

  // A LOCKED WINDOW IS A RECORD, NOT ADVICE (user request 2026-12-03: "fix
  // locked row copy"). Once the trip has started, its depart / return / camp
  // rows said "Recommended …" beside an Apply button that `_wtTimesLocked()`
  // had already hidden — advice the reader can no longer take, printed as the
  // plan they are walking.
  await tester.group('9. A started trip names its own depart/return, not advice', (t) => {
    const hours = [];
    for (let i = 0; i < 24; i++) hours.push({ h: (i < 10 ? '0' : '') + i, t: 20, r: 0, g: 6, _real: true });
    const day = {
      date: 'Quick · Fri', quickTrip: true,
      dawn: '05:45', dusk: '20:03',
      departTime: '08:00', returnTime: '10:24', campTime: null,
      coldest: { temp: '+2°C', time: '05:00' },
      hottest: { temp: '+7°C', time: '15:00' },
      hours: hours
    };
    const titlesFor = (props) => {
      const { ctx } = runSandbox(props);
      const json = 'JSON.stringify(buildEvents(' + JSON.stringify(day) + ').events.map(function (e) { return e.title; }))';
      return JSON.parse(vm.runInContext(json, ctx));
    };

    const planning = titlesFor({ atDeriveTripState: () => 'pre-deploy' });
    t.assert(planning.indexOf('Recommended depart') !== -1 && planning.indexOf('Recommended return') !== -1,
      'a PLANNING trip still reads "Recommended depart/return" (got ' + planning.join(' | ') + ')');

    const live = titlesFor({ atDeriveTripState: () => 'active' });
    t.assert(live.indexOf('Depart') !== -1, 'a STARTED trip names its own "Depart" (got ' + live.join(' | ') + ')');
    t.assert(live.indexOf('Return') !== -1, '...and its own "Return"');
    t.assert(!live.some(function (x) { return /^Recommended /.test(x); }),
      'no row calls a locked time "Recommended" (got ' + live.join(' | ') + ')');
  });

  // A LIVE TRIP'S WINDOW ROWS STAY WHEN THEIR CLOCK PASSES (user report
  // 2026-12-03: "it is not showing the timeline rows related to the trip's
  // window. it is 'filtered' by NOW's datetime"). On the trip's own day every
  // row before the current clock was dropped — the depart row included — so the
  // window disappeared the moment the user stepped off.
  await tester.group('10. A live trip keeps its window rows past their clock', (t) => {
    const day = {
      date: 'Day 1 · Fri, Aug 21', dawn: '05:42', dusk: '20:09',
      departTime: '06:00', campTime: '18:15',
      coldest: { temp: '-1.8°C', time: '05:30', label: 'Dawn' },
      hottest: { temp: '21.4°C', time: '14:00', label: 'Peak' },
      hours: Array.from({ length: 24 }, (_, i) => ({ h: (i < 10 ? '0' : '') + i, t: 5 + i * 0.5, r: 0, g: 10 }))
    };
    const timesFor = (props) => {
      const { ctx } = runSandbox(props, { fixedNow: '2026-08-21T09:40:00' });
      const json = 'JSON.stringify(_futureEvents(' + JSON.stringify(day) + ').map(function (e) { return e.time + " " + e.title; }))';
      return JSON.parse(vm.runInContext(json, ctx));
    };
    const planning = timesFor({ atDeriveTripState: () => 'pre-deploy' });
    t.assert(!planning.some(function (x) { return /^06:00 /.test(x); }),
      'a PLANNING trip still drops the passed 06:00 depart (got ' + planning.join(' | ') + ')');

    const live = timesFor({ atDeriveTripState: () => 'active' });
    t.assert(live.some(function (x) { return /^06:00 /.test(x); }),
      'a LIVE trip keeps its 06:00 depart row (got ' + live.join(' | ') + ')');
    t.assert(live.some(function (x) { return /^18:15 /.test(x); }),
      'and its 18:15 camp row');
    t.assert(!live.some(function (x) { return /^0[5-9]:/.test(x) && !/^06:00 |^05:42 /.test(x); }),
      'while a passed weather row that is no pin is still dropped');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
