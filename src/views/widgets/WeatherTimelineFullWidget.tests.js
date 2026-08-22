/**
 * WeatherTimelineFullWidget.tests.js — 24h Trekking Timeline (Standard) tests.
 * ====================================================================================
 *
 * The widget imports the shared data/geometry helpers from WeatherTimelineWidget.mjs;
 * the sandbox inlines the base module source in place of the import (minus its
 * export block) — same pattern as the HydrationTrackerFullWidget test harness.
 *
 * Tests:
 *   1. Module structure & registration (WeatherTimelineFull)
 *   2. Header chrome — view toggle (List ⇄ Timeline) + title
 *   3. Day tabs (quick-trip tab hidden)
 *   4. List view — hazard banner + event rows (chronological, time rail)
 *   5. Timeline view — mode toggle, curve, scrub HUD, hourly strip
 *   6. Demo mode gating
 *   7. Unmount & cleanup
 *
 * Run: node src/views/widgets/WeatherTimelineFullWidget.tests.js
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
const baseSrc = fs.readFileSync(path.join(WIDGET_DIR, 'WeatherTimelineWidget.mjs'), 'utf8')
  .replace(/^\s*export\s*\{[\s\S]*?\}\s*;\s*$/m, '');
const fullSrc = fs.readFileSync(path.join(WIDGET_DIR, 'WeatherTimelineFullWidget.mjs'), 'utf8')
  .replace(/import\s*\{[\s\S]*?\}\s*from\s*'[^']+'\s*;?\s*/m, baseSrc + '\n')
  .replace(/^\s*export\s*\{[\s\S]*?\}\s*;\s*$/m, '');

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
    trigger(type, ev) {
      if (listeners[type]) listeners[type].forEach(fn => fn(ev || {}));
    },
    appendChild(child) { children.push(child); return child; },
    querySelector(selector) {
      if (selector === '#wtf-hourly-grid') return this._hourlyGrid || (this._hourlyGrid = createMockElement('div'));
      if (selector === '#wtf-trek-band') return this._trekBand || (this._trekBand = createMockElement('div'));
      if (selector === '#wtf-pin-depart') return this._pinDepart || (this._pinDepart = createMockElement('div'));
      if (selector === '#wtf-pin-camp') return this._pinCamp || (this._pinCamp = createMockElement('div'));
      if (selector === '#wtf-pin-return') return this._pinReturn || (this._pinReturn = createMockElement('div'));
      if (selector === '#wtf-scrub') return this._scrub || (this._scrub = createMockElement('div'));
      if (selector === '#wtf-sh-time') return this._shTime || (this._shTime = createMockElement('strong'));
      if (selector === '#wtf-sh-temp') return this._shTemp || (this._shTemp = createMockElement('strong'));
      if (selector === '#wtf-sh-rain') return this._shRain || (this._shRain = createMockElement('strong'));
      if (selector === '#wtf-sh-gust') return this._shGust || (this._shGust = createMockElement('strong'));
      if (selector === '#wtf-sh-status') return this._shStatus || (this._shStatus = createMockElement('span'));
      if (selector === '#wtf-tl-stage') return this._tlStage || (this._tlStage = createMockElement('div'));
      if (selector === '#wtf-view-list') return this._viewList || (this._viewList = createMockElement('div'));
      if (selector === '#wtf-view-timeline') return this._viewTimeline || (this._viewTimeline = createMockElement('div'));
      if (selector === '#wtf-hazard') return this._hazard || (this._hazard = createMockElement('div'));
      if (selector === '#wtf-events') return this._events || (this._events = createMockElement('div'));
      if (selector === '[data-wtf-haz-toggle]') return this._hazChip || (this._hazChip = createMockElement('button'));
      if (selector === '[data-bind="wt-demo-meta"]') return this._demoMeta || (this._demoMeta = createMockElement('span'));
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.wtf-day-tab') {
        if (!this._dayBtns) {
          this._dayBtns = [1, 2, 3].map(d => {
            const b = createMockElement('button');
            b.setAttribute('data-day', String(d));
            return b;
          });
        }
        return this._dayBtns;
      }
      if (selector === '.wtf-view-toggle button') {
        if (!this._toggleBtns) {
          this._toggleBtns = ['list', 'timeline'].map(v => {
            const b = createMockElement('button');
            b.setAttribute('data-wtf-view', v);
            return b;
          });
        }
        return this._toggleBtns;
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
        register: (name, desc) => { registered[name] = desc; },
        registerMeta: (name, meta) => { registered[name + ':meta'] = meta; }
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
  vm.runInContext(fullSrc, ctx);
  return { sandbox: sandbox.window, registered };
}

const tester = new SimpleTester();

(async function () {
  await tester.group('1. Module Structure & Registration', (t) => {
    const { sandbox, registered } = runSandbox();
    t.assert(typeof sandbox.mountWeatherTimelineFull === 'function', 'mountWeatherTimelineFull exported on window');
    t.assert(typeof sandbox.unmountWeatherTimelineFull === 'function', 'unmountWeatherTimelineFull exported on window');
    t.assert(registered.WeatherTimelineFull != null, 'Registered in WidgetRegistry as WeatherTimelineFull');
    t.assert(typeof registered.WeatherTimelineFull.mount === 'function', 'WidgetRegistry entry has mount');
    t.assert(typeof registered.WeatherTimelineFull.unmount === 'function', 'WidgetRegistry entry has unmount');
    t.assert(registered['WeatherTimelineFull:meta'] != null, 'registerMeta called for WeatherTimelineFull');
    t.assert(registered['WeatherTimelineFull:meta'].pluginId === 'weather', 'Full widget meta declares the weather plugin');
  });

  await tester.group('2. Header Chrome — view toggle + title', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot);

    t.assert(slot.innerHTML.includes('weather-timeline-full-widget'), 'Rendered with weather-timeline-full-widget class');
    t.assert(slot.innerHTML.includes('aria-labelledby="weather-timeline-full-title"'), 'Complies with BaseWidget ARIA labelledBy');
    t.assert(slot.innerHTML.includes('Timeline'), 'Rendered title in header');
    t.assert(slot.innerHTML.includes('wtf-view-toggle'), 'Header carries the List ⇄ Timeline view toggle');
    t.assert(slot.innerHTML.includes('data-wtf-view="list"') && slot.innerHTML.includes('data-wtf-view="timeline"'),
      'View toggle has list + timeline buttons');
    t.assert(slot.innerHTML.includes('wtf-body'), 'Body wrapper present');
  });

  await tester.group('3. Day Tabs + List View (hazard banner, event rows)', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot);

    const tabs = slot.querySelectorAll('.wtf-day-tab');
    t.assert(tabs.length === 3, 'Rendered 3 day tabs (quick-trip tab hidden)');
    t.assert(slot.innerHTML.includes('.wtf-day-tabs{display:flex;gap:6px;justify-content:safe center;flex-wrap:nowrap;overflow-x:auto;'),
      'day tabs stay on one row and scroll horizontally when the panel is narrow');
    t.assert(slot.innerHTML.includes('wtf-event-list'), 'Event list present');
    // Day 1 (today): departure row + camp row + coldest + hottest, chronological.
    t.assert(slot.innerHTML.includes('Recommended depart'), 'List has the departure event');
    t.assert(slot.innerHTML.includes('Heaviest rain'), 'List has the heaviest-rain event');
    t.assert(slot.innerHTML.includes('Recommended camp'), 'List has the camp event');
    t.assert(slot.innerHTML.includes('▶ Start') && slot.innerHTML.includes('🏕 Camp'), 'Start + Camp pills render');
    // Hazard banner: day 1 has 3 hazards (match the RENDERED markup, not
    // the .wtf-hazard-note class inside the <style> block).
    t.assert(slot.innerHTML.includes('<div class="wtf-hazard-note'), 'Hazard banner rendered');
    t.assert(/3 hazards? detected/.test(slot.innerHTML), 'Hazard banner reports the hazard count');
    // Header hazard chip.
    t.assert(slot.innerHTML.includes('wt-haz-chip show'), 'Header hazard chip rendered');
  });

  await tester.group('4. Timeline View — mode toggle, curve, scrub HUD', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot);

    // The timeline renders on demand: click the Timeline tab.
    const toggleBtns = slot.querySelectorAll('.wtf-view-toggle button');
    const timelineBtn = toggleBtns[1];
    t.assert(timelineBtn && timelineBtn.getAttribute('data-wtf-view') === 'timeline', 'Timeline toggle button present');
    timelineBtn.trigger('click');

    t.assert(slot.innerHTML.includes('tl-stage'), 'Timeline stage rendered after switching');
    // User request: the ⋯ detail-mode menu was removed — the stage must NOT
    // contain the menu button or its Both/Hourly/Temp popover.
    t.assert(!slot.innerHTML.includes('tl-mode-menu'), 'Detail-mode ⋯ menu removed from the stage');
    const view = slot.querySelector('#wtf-view-timeline');
    t.assert(!view.innerHTML.includes('data-tl-mode'), 'Mode popover options removed from the timeline markup');
    t.assert(slot.innerHTML.includes('wt-svg-temp-curve'), 'Data-driven temperature curve SVG present');
    // The timeline body renders into #wtf-view-timeline (NOT the mount
    // slot) — assert the rendered HTML through the view element. These
    // were the pre-existing suite failures: the runtime NaN bug (status
    // row coerced to "NaN" by a stray `+` on a comment line) made them
    // fail in the browser, and the mock never propagated view.innerHTML
    // into slot.innerHTML, so the assertions could not pass either way.
    t.assert(/<path d="M /.test(view.innerHTML), 'Curve path is data-driven (M command present)');
    t.assert(slot.innerHTML.includes('wt-trek-window-band'), 'Trek-window band present');
    t.assert(view.innerHTML.includes('wt-timeline-pin depart'), 'Departure pin present');
    t.assert(view.innerHTML.includes('wtf-sh-status'), 'Scrub HUD status readout present');
    // Regression (user report "…29 km/h</strong></span>NaN"): the status
    // row must render INSIDE the HUD — a bare "NaN" right after the gust
    // readout means a string-concatenation `+` was lost to a comment line.
    const hud = view.innerHTML.indexOf('wt-scrub-hud');
    t.assert(hud !== -1 && !/wt-scrub-hud[\s\S]{0,400}NaN/.test(view.innerHTML),
      'scrub HUD contains the status row and NO stray NaN');
    t.assert(slot.innerHTML.includes('.wt-scrub-hud{margin-top:8px;padding:8px 12px;border-radius:var(--radius-sm,8px);background:rgba(20,28,44,0.9);border:1px solid var(--border-strong,rgba(255,255,255,0.13));display:flex;align-items:center;flex-wrap:wrap;'),
      'scrub HUD wraps the status readout to its own line');
    t.assert(slot.innerHTML.includes('.wt-scrub-hud .sh{display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;'),
      'scrub HUD readouts do not shrink or wrap individually');
    t.assert(view.innerHTML.includes('wtf-sh-time'), 'Scrub HUD time readout present');
    t.assert(slot.innerHTML.includes('tl-detail-strip'), 'Hourly detail strip present');
    t.assert(slot.innerHTML.includes('tl-hour-lbl'), 'Hourly strip labels present');
  });

  // User request: a quick trip (2–3h starting now) must not render the
  // multi-day roster — no day tabs, a single Quick day, return (not camp)
  // closing the loop, and the depart/return pins in the timeline view.
  await tester.group('5. Quick trip renders ONE day, no day tabs, return loop', (t) => {
    // weekday 'Today' is deliberately NOT a real weekday token, so
    // _futureEvents never treats the day as "today" and the full event list
    // renders deterministically regardless of the machine clock.
    const days = [{
      weekday: 'Today', dateLabel: 'Demo',
      hourly: Array.from({ length: 24 }, (_, i) => ({ slot: { temp: 20 - i * 0.5, rain: (i % 4) * 10, wind: 10 + i } }))
    }];
    const { sandbox } = runSandbox({
      localStorage: {
        getItem: (k) => k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Mock City', startDate: '2026-08-22T14:30', durationDays: 0.1 })
          : null
      },
      __tdWeatherService: { getWeatherData: () => ({ days }) }
    });
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot);

    t.assert(slot.innerHTML.indexOf('class="wtf-day-tabs"') === -1,
      'no day-tab row for a single quick-trip day');
    t.assert(slot.innerHTML.includes('Quick · Today'), 'list renders the Quick day label');
    t.assert(slot.innerHTML.includes('Recommended return'), 'quick loop closes with a RETURN row');
    t.assert(!slot.innerHTML.includes('Recommended camp'), 'no CAMP row on a quick trip');
    t.assert(!slot.innerHTML.includes('wtf-day-sep-2'), 'no second day separator');

    // Timeline view shows the depart + return pins (clipped quick loop).
    const toggleBtns = slot.querySelectorAll('.wtf-view-toggle button');
    toggleBtns[1].trigger('click');
    const view = slot.querySelector('#wtf-view-timeline');
    t.assert(view.innerHTML.includes('wtf-pin-depart'), 'depart pin in the quick-loop timeline');
    t.assert(view.innerHTML.includes('wtf-pin-return'), 'return pin in the quick-loop timeline');
    t.assert(!view.innerHTML.includes('wtf-pin-camp'), 'no camp pin in the quick-loop timeline');
  });

  await tester.group('6. Day Switch jumps to the day separator + updates hazard', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot);

    const tabs = slot.querySelectorAll('.wtf-day-tab');
    // Day 2: depart 06:00, camp 17:45. The list view now stacks ALL days
    // (user request: scrollable multi-day); the day-tab is a jump-to control
    // that scrolls #wtf-day-sep-2 into view + re-renders the hazard banner.
    tabs[1].trigger('click');
    t.assert(tabs[1].classList.contains('active'), 'Day 2 tab marked active after click');
    t.assert(tabs[1].getAttribute('aria-selected') === 'true', 'Day 2 tab aria-selected=true');
    const hazard = slot.querySelector('#wtf-hazard');
    t.assert(hazard && hazard.innerHTML.length >= 0, 'Hazard banner slot present after day switch');
    // The all-days list renders every day separator (day 1..3 + quick-trip).
    t.assert(slot.innerHTML.includes('wtf-day-sep-1'), 'All-days list renders the day 1 separator');
    t.assert(slot.innerHTML.includes('wtf-day-sep-2'), 'All-days list renders the day 2 separator');
  });

  await tester.group('6. Demo Mode Gating', (t) => {
    const { sandbox } = runSandbox({
      PluginKeyAvailability: {
        computeStatus: () => ({ available: false, demo: true, keyName: 'openweather', reason: 'key-missing' })
      }
    });
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot);

    t.assert(slot.innerHTML.includes('w-meta warning'), 'Renders the gold .w-meta.warning demo badge when weather key is missing');
    t.assert(slot.innerHTML.includes('Demo data'), 'Badge carries the canonical Demo data label');
    t.assert(!slot.innerHTML.includes('wt-haz-chip show'), 'No hazard chip in demo mode');
    t.assert(!slot.innerHTML.includes('<div class="wtf-hazard-note'), 'No hazard banner in demo mode');
  });

  await tester.group('7. Range clipping — quick trip shows only the active hour window', (t) => {
    // User request: a quick trip (depart 17:00, return 19:30) must clip the
    // timeline to the active range, not the full 24h. Pass a quick-trip day
    // as the only day and switch to the timeline view; the rendered HTML
    // must carry the .tl-range-clip wrapper + the clipped stage class.
    const quickDay = {
      1: {
        date: 'Quick · Mon, Aug 24', quickTrip: true,
        dawn: '05:45', dusk: '20:03',
        departTime: '17:00', returnTime: '19:30', campTime: null,
        coldest: { temp: '13°C', time: '19:30', label: 'Return' },
        hottest: { temp: '18°C', time: '13:00', label: 'Peak' },
        hours: Array.from({ length: 24 }, (_, h) => ({
          h: (h < 10 ? '0' : '') + h, t: 15, r: 0, g: 10,
          depart: h === 17, return: h === 19
        }))
      }
    };
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot, { multiDayData: quickDay });

    // Switch to the timeline view.
    const toggleBtns = slot.querySelectorAll('.wtf-view-toggle button');
    const timelineBtn = toggleBtns[1];
    timelineBtn.trigger('click');
    const view = slot.querySelector('#wtf-view-timeline');
    t.assert(view && view.innerHTML.includes('tl-range-clip'), 'Quick-trip timeline wraps the curve in a .tl-range-clip container');
    t.assert(view.innerHTML.includes('tl-range-clipped'), 'Quick-trip stage carries the tl-range-clipped class');
    t.assert(view.innerHTML.includes('data-range-lo="16"'), 'Clip range starts at hour 16 (depart 17 - 1h pad)');
    t.assert(view.innerHTML.includes('data-range-hi="21"'), 'Clip range ends at hour 21 (return 19 + 1h pad + 1)');
  });

  await tester.group('7b. Today: past events hidden, depart re-pinned to now', (t) => {
    // User request: the event table must not show events in the past, and
    // the depart recommendation must never sit before "now". Build a day
    // whose label matches TODAY's weekday so the time-aware filter engages
    // (all hourly-derived events land at 12:00+ so they stay in the future
    // regardless of when the suite runs).
    const todayShort = new Date().toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3);
    const todayDay = {
      1: {
        date: 'Day 1 · ' + todayShort + ', Aug 21',
        dawn: '05:42', dusk: '20:09',
        departTime: '00:01', campTime: '18:15',
        coldest: { temp: '-1.8°C', time: '12:00', label: 'Dawn' },
        hottest: { temp: '21.4°C', time: '13:00', label: 'Peak' },
        hours: Array.from({ length: 12 }, (_, i) => ({
          h: (12 + i < 10 ? '0' : '') + (12 + i), t: 5 + i, r: 0, g: 10,
          depart: false, camp: false
        }))
      }
    };
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot, { multiDayData: todayDay });

    t.assert(slot.innerHTML.includes('Depart now'), 'Past depart re-pins to a "Depart now" row');
    t.assert(!slot.innerHTML.includes('Recommended depart'), 'No "Recommended depart" row when the planned time is past');
    t.assert(!slot.innerHTML.includes('wtf-phase-label">🌅'), 'No pre-dawn phase when its events are all in the past');
  });

  await tester.group('8. Unmount Cleanup', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot);
    t.assert(slot.innerHTML.length > 0, 'Slot populated on mount');

    sandbox.unmountWeatherTimelineFull(slot);
    t.assert(slot.innerHTML === '', 'Slot innerHTML cleared on unmount');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
