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
 *   2. Header chrome — view toggle (Timeline ⇄ Graph)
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
// The inlined module is evaluated as a plain script, so its own ESM imports
// must go too — `stripEsm` drops them, which is exactly the partial-boot state
// the shared readers are written to survive (see _wtDayPlan's seam guard).
const baseSrc = stripEsm(fs.readFileSync(path.join(WIDGET_DIR, 'WeatherTimelineWidget.mjs'), 'utf8')
  .replace(/^\s*export\s*\{[\s\S]*?\}\s*;\s*$/m, ''));
// The shared canonical hazard action CARD kit (user request): the timeline
// hazard banner renders the same fcf-haz-card action cards as the forecast
// surfaces, so this harness inlines the kit source in place of its import
// (same pattern as ForecastWidget.tests.js).
const hazKitSrc = stripEsm(fs.readFileSync(path.join(WIDGET_DIR, 'WeatherHazardCard.mjs'), 'utf8'));
let fullSrc = fs.readFileSync(path.join(WIDGET_DIR, 'WeatherTimelineFullWidget.mjs'), 'utf8');
// Each import block is matched with `[^}]*` (never `[\s\S]*?`): a non-greedy
// any-char run can START at one import line and END at a later one's closing
// brace, so the inliner silently ate the whole source between them the moment
// the inlined module grew its own import line. Half-open braces keep every
// match inside the block it names.
fullSrc = fullSrc
  .replace(/^import\s*\{[^}]*\}\s*from\s*'[^']+'\s*;?\s*/m, baseSrc + '\n')
  .replace(/^import\s*\{[^}]*\}\s*from\s*'\/js\/widgets\/WeatherHazardCard\.mjs'\s*;?/m, hazKitSrc)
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
      if (selector === '.wtf-filters') return this._filters || (this._filters = createMockElement('div'));
      if (selector === '.wtf-filters-pop') return this._filtersPop || (this._filtersPop = createMockElement('div'));
      if (selector === '.wtf-filters-trigger') return this._filtersTrig || (this._filtersTrig = createMockElement('button'));
      if (selector === '.tl-range-inner') return this._rangeInner || (this._rangeInner = createMockElement('div'));
      if (selector === '[data-wtf-haz-toggle]') return this._hazChip || (this._hazChip = createMockElement('button'));
      if (selector === '[data-gp-action="demo-api-keys"]') return this._demoMeta || (this._demoMeta = createMockElement('span'));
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

/**
 * `now` — optionally freeze the clock the widget reads. This widget buckets its
 * rows into phase labels BY THE HOUR ON THE CLOCK (phaseFor: h<6 is pre-dawn),
 * and the past-event filter drops every row whose clock already went by.
 * So any assertion about which phase header renders depends on when the suite
 * runs: with the wall clock at 02:49 fewer rows are filtered out, and an
 * assertion pinned to today's morning phases fails at other hours.
 *
 * Freezing the clock is the fix: the behaviour under test (past events drop,
 * including a passed depart) is then the same at every hour.
 */
function frozenNow(hour, minute) {
  const base = new Date();
  base.setHours(hour, minute === undefined ? 0 : minute, 0, 0);
  const RealDate = Date;
  // A Date subclass whose no-arg constructor is the frozen instant and whose
  // explicit-argument forms still work (the widget constructs dates from event
  // times).
  class FrozenDate extends RealDate {
    constructor(...args) { if (args.length === 0) { super(base.getTime()); } else { super(...args); } }
    static now() { return base.getTime(); }
  }
  return FrozenDate;
}

function runSandbox(customGlobals = {}, DateImpl = null) {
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
  // `Date` is NOT a property of the vm global by default in this sandbox, so the
  // widget resolves the host realm's — which is what made the clock unfreezeable
  // until now.
  if (DateImpl) sandbox.Date = DateImpl;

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

  await tester.group('2. Header Chrome — full-width view toggle, no emoji/title', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot);

    t.assert(slot.innerHTML.includes('weather-timeline-full-widget'), 'Rendered with weather-timeline-full-widget class');
    // Titleless header (user request): no w-emoji, no visible w-title; the
    // Timeline ⇄ Graph toggle spans the full header width.
    t.assert(!slot.innerHTML.includes('w-emoji'), 'No emoji in the header');
    t.assert(!/<span class="w-title"[^>]*>Timeline<\/span>/.test(slot.innerHTML),
      'No visible Timeline title span in the header');
    t.assert(slot.innerHTML.includes('wtf-sr-title'), 'Title kept as a visually-hidden span (accessible name)');
    t.assert(slot.innerHTML.includes('aria-labelledby="weather-timeline-full-title"'), 'Complies with BaseWidget ARIA labelledBy');
    t.assert(slot.innerHTML.includes('.wtf-view-toggle{display:flex;') && slot.innerHTML.includes('flex:1 1 auto'),
      'View toggle is a flex child that grows to fill the header width');
    t.assert(slot.innerHTML.includes('wtf-view-toggle'), 'Header carries the Timeline ⇄ Graph view toggle');
    t.assert(slot.innerHTML.includes('data-wtf-view="list"') && slot.innerHTML.includes('data-wtf-view="timeline"'),
      'View toggle has list + timeline buttons');
    t.assert(slot.innerHTML.includes('data-wtf-view="list"') && slot.innerHTML.includes('> Timeline<')
      && slot.innerHTML.includes('data-wtf-view="timeline"') && slot.innerHTML.includes('> Graph<')
      && slot.innerHTML.includes('wtf-svg'),
      'Toggle labels read Timeline (list view) + Graph (timeline view)');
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
    // 🏕 carries its U+FE0F selector (text-default codepoint; see
    // `npm run audit:emoji-presentation`).
    t.assert(slot.innerHTML.includes('wtf-ev-pill start') && slot.innerHTML.includes('> Start</span>')
      && slot.innerHTML.includes('wtf-ev-pill camp') && slot.innerHTML.includes('> Camp</span>'), 'Start + Camp pills render');
    // Hazard banner: day 1 has 3 hazards (match the RENDERED markup, not
    // the .wtf-hazard-note class inside the <style> block).
    t.assert(slot.innerHTML.includes('<div class="wtf-hazard-note'), 'Hazard banner rendered');
    t.assert(/3 hazards? detected/.test(slot.innerHTML), 'Hazard banner reports the hazard count');
    // The banner renders the SHARED canonical fcf-haz-card action cards
    // (user request), not the old bespoke jump chips: each hazard is one
    // card with the severity tag + expandable Remind/Add-to-calendar row,
    // wrapped in a .wtf-haz-zone that keeps its warn-row icon for the
    // jump-to-row highlight.
    t.assert(slot.innerHTML.includes('<div class="fcf-haz-card'), 'hazard banner uses the canonical fcf-haz-card markup');
    t.assert(!slot.innerHTML.includes('wtf-haz-jump') && !slot.innerHTML.includes('class="h-item'),
      'old jump chips retired from the banner');
    t.assert((slot.innerHTML.match(/class="wtf-haz-zone" data-wtf-haz-ico=/g) || []).length === 3,
      'each hazard card sits in a zone that keeps its warn-row icon (3 zones)');
    t.assert(slot.innerHTML.includes('data-fcf-haz-cal="1"') && slot.innerHTML.includes('data-fcf-haz-toggle="1"'),
      'canonical cards ship the Add-to-calendar action + expandable row');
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
    t.assert(slot.innerHTML.includes('.wt-scrub-hud{margin-top:8px;padding:6px 12px;border-radius:var(--radius-sm,8px);background:rgba(20,28,44,0.9);border:1px solid var(--border-strong,rgba(255,255,255,0.13));display:flex;align-items:center;flex-wrap:wrap;'),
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

    t.assert(slot.innerHTML.includes('plugin-demo-badge'), 'Renders the canonical .plugin-demo-badge demo badge when weather key is missing');
    t.assert(slot.innerHTML.includes('> DEMO</span>'), 'Badge carries the canonical DEMO label');
    t.assert(!slot.innerHTML.includes('wt-haz-chip show'), 'No hazard chip in demo mode');
    t.assert(!slot.innerHTML.includes('<div class="wtf-hazard-note'), 'No hazard banner in demo mode');
    t.assert(!slot.innerHTML.includes('class="fcf-haz-card'), 'No canonical hazard cards in demo mode');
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
    // The inner wrapper is stretched to the full 24h scale then shifted so
    // the [lo,hi] window fills the stage. Regression (user report: the curve
    // went BLANK on short ranges): the shift is lo/24 of the INNER width —
    // not lo/span, which over-shoots on short spans (lo 16 / span 5 would
    // translate -320% and shove the whole curve off-stage).
    const inner = view.querySelector('.tl-range-inner');
    t.assert(!!inner && inner.style.width === '480.00%',
      'inner width stretches the 24h scale over the 5h span (24/5 = 480%)');
    t.assert(!!inner && inner.style.transform === 'translateX(-66.67%)',
      'inner shift exposes [16,21]: -(lo/24) of the inner width, never blanking (got ' + ((inner && inner.style && inner.style.transform) || 'none') + ')');
  });

  await tester.group('7a. A quick trip opens on ITS day, never on a Today context day', (t) => {
    // User report 2026-12-03: a window of Dec 4 08:00 -> Dec 4 10:24 opened the
    // timeline on "Today - Thu, 03/12" with the placeholder 07:00 Depart and
    // 22:00 Camp rows. The trip day is marked `quickTrip`; it is the only day
    // that window belongs to, so it is the day the widget opens.
    const mkHours = (dep, ret) => Array.from({ length: 24 }, (_, h) => ({
      h: (h < 10 ? '0' : '') + h, t: 15, r: 0, g: 10, depart: h === dep, return: h === ret
    }));
    const roster = {
      0: {
        date: 'Today \u00b7 Thu, 03/12', dawn: '05:45', dusk: '20:03',
        departTime: '07:00', campTime: '22:00', returnTime: null,
        coldest: { temp: '+6\u00b0C', time: '22:00', label: 'Low' },
        hottest: { temp: '+14\u00b0C', time: '14:00', label: 'Peak' },
        hours: mkHours(7, 22)
      },
      1: {
        date: 'Quick \u00b7 Fri, 04/12', quickTrip: true, dawn: '05:46', dusk: '20:02',
        departTime: '08:00', returnTime: '10:24', campTime: null,
        coldest: { temp: '+5\u00b0C', time: '10:24', label: 'Return' },
        hottest: { temp: '+11\u00b0C', time: '09:00', label: 'Peak' },
        hours: mkHours(8, 10)
      }
    };
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot, { multiDayData: roster });
    const timelineBtn = slot.querySelectorAll('.wtf-view-toggle button')[1];
    timelineBtn.trigger('click');
    const view = slot.querySelector('#wtf-view-timeline');
    t.assert(view && view.innerHTML.includes('data-range-lo="7"'),
      'the graph is clipped to the TRIP window (depart 08:00 -> lo 7), not today\u2019s (got '
        + (view ? view.innerHTML.slice(0, 260) : 'no view') + ')');
    t.assert(view && view.innerHTML.includes('data-range-hi="12"'),
      'and it closes at the trip\u2019s return (10:24 -> hi 12)');
    t.assert(view && !view.innerHTML.includes('22:00'),
      'today\u2019s placeholder 22:00 Camp is nowhere in the opened graph');
  });

  await tester.group('7b. Today: past events hidden (a passed depart is dropped)', (t) => {
    // User request: the event table must not show events in the past, and
    // the depart recommendation must never sit before "now". Build a day
    // whose label IS today's real calendar date (month + day) so the
    // time-aware filter engages (all hourly-derived events land at 12:00+ so
    // they stay in the future regardless of when the suite runs). A bare
    // weekday token is not enough anymore: the today test compares the exact
    // date, so a day in another week can never be mistaken for today.
    const nowDate = new Date();
    const todayShort = nowDate.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3);
    const todayLabel = nowDate.toLocaleDateString('en-US', { month: 'short' }) + ' ' + nowDate.getDate();
    const todayDay = {
      1: {
        date: 'Day 1 · ' + todayShort + ', ' + todayLabel,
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
    // The clock is frozen at 14:30 so the phase assertions mean the same thing
    // at every hour the suite might run. See frozenNow(): the re-pinned depart
    // row takes the CURRENT hour, and phaseFor buckets by it, so an unfrozen
    // clock made "no pre-dawn header" true only between 06:00 and midnight.
    const { sandbox } = runSandbox({}, frozenNow(14, 30));
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot, { multiDayData: todayDay });

    t.assert(!slot.innerHTML.includes('Best depart'),
      'a passed depart is dropped, not re-pinned to "Best depart"');
    t.assert(!slot.innerHTML.includes('Recommended depart'), 'No "Recommended depart" row when the planned time is past');
    t.assert(!slot.innerHTML.includes('wtf-phase-label">🌅'), 'No pre-dawn phase when its events are all in the past');
    // The positive half, so the assertion above cannot pass by the widget simply
    // never rendering a phase header.
    t.assert(slot.innerHTML.indexOf('wtf-phase-label') !== -1 && /Morning|Afternoon|Evening/.test(slot.innerHTML.replace(/<[^>]+>/g,' ')),
      'a phase header IS rendered — it is the pre-dawn one that is absent');
  });

  await tester.group('7c. Condensed row-filter pills toggle event categories in the list view', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot); // DEFAULT_MULTI_DAY: day 1 has 3 hazards

    t.assert(slot.innerHTML.includes('wtf-filters'), 'Filter pill row renders');
    t.assert((slot.innerHTML.match(/data-wtf-filter=/g) || []).length === 4,
      'Four condensed filter pills render (hazards / start-return / sun / weather)');
    t.assert(slot.innerHTML.indexOf('aria-pressed="true"') !== -1, 'Pills default to ON (aria-pressed=true)');

    t.assert(slot.innerHTML.includes('Heaviest rain'), 'precondition: hazard (rain) row present in the list');
    t.assert(slot.innerHTML.includes('Recommended depart'), 'precondition: start suggestion row present');

    // Toggle the Hazards pill off → hazard rows + banner leave, suggestions stay.
    const hazPill = createMockElement('button');
    hazPill.setAttribute('data-wtf-filter', 'hazard');
    hazPill.closest = (sel) => (sel === '[data-wtf-filter]' ? hazPill : null);
    slot._filters.trigger('click', { target: hazPill });
    t.assert(hazPill.getAttribute('aria-pressed') === 'false', 'hazard pill flips to aria-pressed=false');
    const afterHaz = slot.querySelector('#wtf-events').innerHTML;
    // Hazard rows carry .warn-row; non-hazard rain rows (days with rain < 60%)
    // are weather rows and stay — only the warn-row set must be gone.
    t.assert(afterHaz.indexOf('warn-row') === -1, 'hazards off: every hazard (warn) row removed');
    t.assert(afterHaz.indexOf('Recommended depart') !== -1, 'hazards off: start suggestion still shown');
    const bannerHaz = slot.querySelector('#wtf-hazard').innerHTML;
    t.assert(bannerHaz.indexOf('hazards detected') === -1 && bannerHaz.indexOf('class="fcf-haz-card') === -1,
      'hazards off: hazard banner + canonical cards hidden');

    // Toggle the Start/Return pill off → suggestion rows leave, weather stays.
    const sugPill = createMockElement('button');
    sugPill.setAttribute('data-wtf-filter', 'suggestion');
    sugPill.closest = (sel) => (sel === '[data-wtf-filter]' ? sugPill : null);
    slot._filters.trigger('click', { target: sugPill });
    const afterSug = slot.querySelector('#wtf-events').innerHTML;
    t.assert(afterSug.indexOf('Recommended depart') === -1, 'suggestions off: depart row removed');
    // Hazard pill is still OFF from the step above (pills combine), so the
    // hazard rows must stay hidden — toggling suggestions never re-adds them.
    t.assert(afterSug.indexOf('Heaviest rain') === -1, 'suggestions off: hazard rows stay hidden');
    t.assert(afterSug.indexOf('Hottest peak') !== -1, 'suggestions off: non-hazard weather rows stay');

    // Toggle the Sun pill off → sunrise/sunset rows leave.
    const sunPill = createMockElement('button');
    sunPill.setAttribute('data-wtf-filter', 'sun');
    sunPill.closest = (sel) => (sel === '[data-wtf-filter]' ? sunPill : null);
    slot._filters.trigger('click', { target: sunPill });
    const afterSun = slot.querySelector('#wtf-events').innerHTML;
    t.assert(afterSun.indexOf('Dawn / sunrise') === -1, 'sun off: sunrise row removed');
    t.assert(afterSun.indexOf('Dusk / sunset') === -1, 'sun off: sunset row removed');
  });

  await tester.group('7d. Hover popover: Remind me (plugin-gated) + Add to calendar', (t) => {
    // A day that is in the FUTURE, derived from the clock.
    //
    // `_eventAtMs` reads `d.dateISO` first and falls back to parsing the human
    // label `d.date` — appending the CURRENT year when the label has none. So a
    // hard-coded "Day 1 · Fri, Sep 25" silently became Sep 25 of whatever year
    // the suite ran in, and past events are CORRECTLY given no popover (both
    // actions would be dead). The whole group therefore rotted the day the
    // calendar passed the fixture, with no product change involved. An explicit
    // `dateISO` a few days out cannot rot.
    const futureDay = new Date(Date.now() + 3 * 86400000);
    const futureISO = futureDay.toISOString().slice(0, 10);
    const popDay = {
      1: {
        date: 'Day 1 · Fri, Sep 25',
        dateISO: futureISO,
        dawn: '05:42', dusk: '20:09',
        departTime: '06:30', campTime: '18:15',
        coldest: { temp: '4.0°C', time: '05:30', label: 'Dawn' },
        hottest: { temp: '21.4°C', time: '14:00', label: 'Peak' },
        hours: Array.from({ length: 24 }, (_, i) => ({
          h: (i < 10 ? '0' : '') + i, t: 6 + i * 0.6, r: (i % 4) * 5, g: 8 + (i % 3)
        }))
      }
    };
    const mkAct = (attrs, closestSel) => {
      const b = createMockElement('button');
      Object.keys(attrs).forEach((k) => b.setAttribute(k, attrs[k]));
      b.closest = (sel) => (sel === closestSel ? b : null);
      return b;
    };

    // (a) Notifications plugin NOT ready → popover shows only Add to calendar.
    const sbA = runSandbox();
    const slotA = createMockElement('div');
    sbA.sandbox.mountWeatherTimelineFull(slotA, { multiDayData: popDay });
    // `wtf-row-pop` alone is NOT evidence: the widget injects a stylesheet that
    // contains a `.wtf-row-pop{…}` rule, so the string is present whether or not
    // a popover was ever rendered — the assertion passed against a DOM with no
    // popover at all. `role="group"` appears only in the rendered markup.
    t.assert(slotA.innerHTML.includes('wtf-row-pop" role="group"'),
      'future event rows carry a rendered hover popover (not just its CSS rule)');
    t.assert(slotA.innerHTML.includes('data-wtf-cal="1"'), 'popover offers Add to calendar');
    t.assert(slotA.innerHTML.indexOf('data-wtf-remind=') === -1,
      'no Remind action when the notifications plugin is unavailable');

    // (b) Calendar action routes to the canonical globalExecuteCalendarAdd seam.
    const calCalls = [];
    const sbB = runSandbox({
      globalExecuteCalendarAdd: function (btn, name, dateStr, meta) { calCalls.push({ name: name, dateStr: dateStr, meta: meta }); },
      globalShowToast: function () {}
    });
    const slotB = createMockElement('div');
    sbB.sandbox.mountWeatherTimelineFull(slotB, { multiDayData: popDay });
    const calBtn = mkAct({ 'data-wtf-cal': '1', 'data-wtf-cal-name': 'Recommended depart', 'data-wtf-cal-at': String(Date.now() + 3600000), 'data-wtf-cal-sub': 'Day 1 · 06:30' }, '.wtf-pop-act');
    slotB.querySelector('#wtf-events').trigger('click', { target: calBtn, preventDefault: function () {}, stopPropagation: function () {} });
    t.assert(calCalls.length === 1 && calCalls[0].name === 'Recommended depart',
      'calendar action calls globalExecuteCalendarAdd with the event name');
    t.assert(calCalls[0].meta && calCalls[0].meta.type === 'trek', 'calendar metadata carries the trek type');

    // (c) Notifications plugin READY → popover adds the Remind action; clicking
    //     it schedules via NotificationCenter and marks the button scheduled.
    const scheduledCalls = [];
    const sbC = runSandbox({
      NotificationCenter: {
        scheduleEvent: function (ev) { scheduledCalls.push(ev); return true; },
        isEventScheduled: function () { return false; }
      }
    });
    const slotC = createMockElement('div');
    sbC.sandbox.mountWeatherTimelineFull(slotC, { multiDayData: popDay });
    t.assert(slotC.innerHTML.includes('data-wtf-remind="1"'),
      'Remind action renders when the notifications plugin is enabled');
    const remindBtn = mkAct({
      'data-wtf-remind': '1',
      'data-wtf-notify-id': 'weather-timeline|Day 1 · Fri, Sep 25|06:30|Recommended depart',
      'data-wtf-notify-at': String(Date.now() + 3600000),
      'data-wtf-notify-title': 'Trekking event reminder: Recommended depart',
      'data-wtf-notify-body': 'Day 1 · 06:30 — Start window opens'
    }, '.wtf-pop-act');
    slotC.querySelector('#wtf-events').trigger('click', { target: remindBtn, preventDefault: function () {}, stopPropagation: function () {} });
    t.assert(scheduledCalls.length === 1, 'Remind action schedules one notification');
    t.assert(scheduledCalls[0].icon === '⏰', 'scheduled notification carries the ⏰ icon');
    t.assert(remindBtn.getAttribute('aria-pressed') === 'true' && remindBtn.classList.contains('scheduled'),
      'remind button flips to the scheduled state after scheduling');

    // (d) Plugin explicitly disabled (plugin_notifications=false) → no Remind.
    const sbD = runSandbox({
      NotificationCenter: {
        scheduleEvent: function () { return true; },
        isEventScheduled: function () { return false; }
      },
      localStorage: {
        getItem: (k) => (k === 'plugin_notifications' ? 'false' : null),
        setItem: function () {}, removeItem: function () {}
      }
    });
    const slotD = createMockElement('div');
    sbD.sandbox.mountWeatherTimelineFull(slotD, { multiDayData: popDay });
    t.assert(slotD.innerHTML.indexOf('data-wtf-remind=') === -1,
      'plugin disabled: Remind feature is not offered (calendar still present: ' + (slotD.innerHTML.indexOf('data-wtf-cal="1"') !== -1) + ')');
    t.assert(slotD.innerHTML.includes('data-wtf-cal="1"'), 'plugin disabled: calendar action remains');
  });

  await tester.group('7e. Filter row is a ⋯ popover trigger (compact)', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot);

    const trig = slot.querySelector('.wtf-filters-trigger');
    const pop = slot.querySelector('.wtf-filters-pop');
    t.assert(/class="wtf-filters-trigger" aria-expanded="false" aria-haspopup="true"/.test(slot.innerHTML),
      '⋯ trigger renders collapsed with popup semantics');
    t.assert(trig && typeof trig.addEventListener === 'function', 'trigger element is wired for events');
    t.assert(slot.innerHTML.includes('wtf-filters-pop') && slot.innerHTML.includes('wtf-filters-pop" role="group" aria-label="Show or hide timeline rows" hidden'),
      'filter popover starts hidden');
    t.assert((slot.innerHTML.match(/data-wtf-filter=/g) || []).length === 4,
      'all four filter toggles live inside the popover');
    t.assert(slot.innerHTML.includes('⋯'), 'compact ⋯ button label renders');
    // The trigger lives in the header, right after the demo badge / hazard
    // chip (user request: move wtf-filters to the right of the demo badge).
    // Use markup-only patterns — the <style> block contains the CSS selectors
    // (e.g. .wtf-day-tab{) but never class=". The default mount shows the
    // hazard chip; demo mode shows the .plugin-demo-badge badge — either must
    // precede the trigger.
    const trigMarkup = 'class="wtf-filters-trigger"';
    const tabMarkup = 'class="wtf-day-tab';
    const iTrig = slot.innerHTML.indexOf(trigMarkup);
    const iBadge = Math.max(slot.innerHTML.indexOf('wt-haz-chip show'), slot.innerHTML.indexOf('plugin-demo-badge'));
    const iTab = slot.innerHTML.indexOf(tabMarkup);
    t.assert(iTrig !== -1 && iBadge !== -1 && iTab !== -1, 'precondition: trigger, badge, and day tabs all render');
    t.assert(iTrig > iBadge && iTrig < iTab,
      'filter trigger sits after the w-meta badge / hazard chip and before the day tabs (header, not body)');
    t.assert(iTrig < slot.innerHTML.indexOf('data-day='),
      'filter trigger no longer renders below the day tabs');

    // Open → close via the trigger.
    trig.closest = (sel) => (sel === '.wtf-filters-trigger' ? trig : null);
    slot._filters.trigger('click', { target: trig });
    t.assert(trig.getAttribute('aria-expanded') === 'true' && pop.hidden === false,
      'first trigger click opens the filter popover');
    slot._filters.trigger('click', { target: trig });
    t.assert(trig.getAttribute('aria-expanded') === 'false' && pop.hidden === true,
      'second trigger click closes the filter popover');
  });

  await tester.group('7f. Warning severity: red tint for severe, orange for medium', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    const mkDay = function (rain, wind, cold) {
      return {
        date: 'Day 1 · Fri, Aug 21',
        dawn: '05:42', dusk: '20:09',
        departTime: '06:30', campTime: '18:15',
        coldest: { temp: cold + '°C', time: '05:30', label: 'Dawn' },
        hottest: { temp: '21.4°C', time: '14:00', label: 'Peak' },
        hours: [
          { h: '00', t: 1, r: 0, g: 12 }, { h: '05', t: -2, r: 0, g: 16, extreme: 'cold' },
          { h: '06', t: 1, r: 5, g: 18, depart: true }, { h: '12', t: 18, r: rain, g: 30 },
          { h: '14', t: 21, r: rain, g: wind, extreme: 'hot' }, { h: '18', t: 11, r: 15, g: 22, camp: true }
        ]
      };
    };
    // Medium day: rain 60 (< 80 severe), gusts 40 (< 45), cold -2 (> -3) →
    // orange only. The full rendered HTML lives in slot.innerHTML (the mock's
    // #wtf-events element only fills after a filter re-render), so assert on
    // the markup with class="..." patterns — the <style> block never contains
    // class=".
    sandbox.mountWeatherTimelineFull(slot, { multiDayData: { 1: mkDay(60, 40, -2) } });
    t.assert(slot.innerHTML.indexOf('class="wtf-event-row warn-row"') !== -1,
      'precondition: hazard rows render');
    t.assert(slot.innerHTML.indexOf('class="wtf-event-row warn-row warn-row-red"') === -1 && slot.innerHTML.indexOf('class="wtf-ev-dot warn-red"') === -1,
      'medium hazards: orange warn-row + orange dot, no red');
    t.assert(slot.innerHTML.indexOf('class="wtf-ev-dot warn"') !== -1,
      'medium hazards: orange warn dot renders');

    // Severe day: rain 85 / gusts 50 / cold -5 → red tint on rows + dots.
    const slot2 = createMockElement('div');
    sandbox.mountWeatherTimelineFull(slot2, { multiDayData: { 1: mkDay(85, 50, -5) } });
    t.assert(slot2.innerHTML.indexOf('class="wtf-event-row warn-row warn-row-red"') !== -1 && slot2.innerHTML.indexOf('class="wtf-ev-dot warn-red"') !== -1,
      'severe hazards: reddish warn-row-red + red dots render');
    t.assert((slot2.innerHTML.match(/class="wtf-ev-dot warn-red"/g) || []).length >= 3,
      'all three severe events carry the red warn-red dot');
    t.assert(slot2.innerHTML.indexOf('class="wtf-event-row warn-row warn-row-red"') !== -1,
      'severe row markup carries both warn-row and warn-row-red');
    t.assert(slot2.innerHTML.includes('.wtf-event-row.warn-row-red{'),
      'warn-row-red CSS shipped with the widget');
  });

  await tester.group('7g. Sub-day quick trip out-of-window storm is informational (no red)', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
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
        { h: '16', t: 20, r: 85, g: 50 } // Severe storm at 16:00, outside 06:00–09:00 trek
      ]
    };
    sandbox.mountWeatherTimelineFull(slot, { multiDayData: { 1: quickDay } });
    t.assert(slot.innerHTML.indexOf('class="wtf-event-row warn-row"') !== -1,
      'out-of-window hazard renders as a warn-row');
    t.assert(slot.innerHTML.indexOf('class="wtf-event-row warn-row warn-row-red"') === -1,
      'out-of-window hazard does NOT render as warn-row-red');
    t.assert(slot.innerHTML.indexOf('class="wtf-ev-dot warn-red"') === -1,
      'out-of-window hazard does NOT render with red dot');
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
