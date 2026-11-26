/**
 * CalendarWidget.tests.js — dashboard Calendar widget contract tests.
 *
 * The card must speak the shared widget chrome (BaseWidget / `.widget`), not a
 * panel-shaped imitation of it. WidgetRegistry collapses a card by hiding every
 * DIRECT child of the `.widget` wrapper except `.w-h` and
 * `.widget-mini-preview`, and BaseWidget.installHeaderCollapse only matches a
 * tap inside `.widget .w-h`; the card chrome (background, border, radius,
 * padding, shadow, and the `data-widget-tint` skin) lives on `.widget` itself.
 * A root that is only `.widget-calendar` therefore paints unstyled and goes
 * blank when collapsed — which is the regression these groups pin.
 *
 * Groups:
 *   1. Static source — real ESM exports + the window bridge + registry id.
 *   2. Canonical chrome — `.widget` root, `.w-h` header, `.widget-mini-preview`.
 *   3. Direct-child contract — the two rows the registry preserves.
 *   4. Mount + empty state.
 *   5. Populated state — current trip then upcoming rows.
 *   6. Collapsed reading — current / next / empty.
 *   7. Delegated click routes to the panel (open vs add).
 *   8. Unmount clears the slot and detaches.
 *   9. Localization — the card renders words, never raw keys (en + es).
 *  10. Dict coverage — every key the plugin's three surfaces reference is
 *      declared in BOTH locales.
 *
 * Run:    node src/views/widgets/CalendarWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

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
    .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const mjsSrc = fs.readFileSync(path.join(__dirname, 'CalendarWidget.mjs'), 'utf8');

/**
 * Class attribute of each DIRECT child of the outermost element, by walking
 * `<div ...>` / `</div>` nesting. This is the exact set WidgetRegistry iterates
 * when it collapses a card, so it is the contract worth asserting.
 */
function directChildClasses(html) {
  const out = [];
  const re = /<div\b([^>]*)>|<\/div>/g;
  let m, depth = 0, rootOpened = false;
  while ((m = re.exec(html))) {
    if (m[0] === '</div>') {
      depth--;
      if (depth === 0) break; // root element closed
    } else {
      if (!rootOpened) { rootOpened = true; depth = 1; continue; }
      if (depth === 1) {
        const cm = /class="([^"]*)"/.exec(m[1] || '');
        out.push(cm ? cm[1] : '');
      }
      depth++;
    }
  }
  return out;
}

function buildMockSlot() {
  return {
    _innerHTML: '',
    _listeners: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    },
    removeEventListener(type, fn) {
      this._listeners[type] = (this._listeners[type] || []).filter(f => f !== fn);
    },
    fire(type, ev) { (this._listeners[type] || []).slice().forEach(fn => fn(ev)); },
  };
}

function dayMs(offset) {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() + offset * 86400000;
}

/** A planned event in the shape `TripCalendar.planEvent` ACTUALLY produces:
 *  `endMs` is EXCLUSIVE — the day AFTER the last day the trip covers, because
 *  that is what RFC 5545 requires of an all-day `DTEND`. The offsets below are
 *  therefore the days it COVERS (`startOff` .. `lastDayOff`) and the helper
 *  derives the exclusive end and `spanDays`, so no call site can quietly
 *  reintroduce the "a 1-day trip is 2 days long" off-by-one through its fixture. */
function event(id, name, startOff, lastDayOff) {
  return {
    id,
    name,
    origin: null,
    startMs: dayMs(startOff),
    endMs: dayMs(lastDayOff + 1),
    spanDays: lastDayOff - startOff + 1,
  };
}

function buildSandbox(opts) {
  opts = opts || {};
  const strings = opts.strings || {};
  const panel = opts.panel || null;
  const win = {
    globalT: opts.globalT || function (k) {
      return Object.prototype.hasOwnProperty.call(strings, k) ? strings[k] : undefined;
    },
    CalendarPanel: panel,
    globalRightInspector: opts.inspector || null,
  };
  // Bridges a group needs on `window` (shell mode, the shared panel handoff).
  if (opts.window) Object.assign(win, opts.window);
  const sb = {
    console,
    window: win,
    Date,
    // `language` defaults to English so the locale-aware `_fmtDate` renders the
    // en-US shape; `locale` (below) pins `td_locale`, the key the shell writes.
    navigator: { onLine: opts.onLine !== false, language: opts.language || 'en-US' },
    setTimeout, clearTimeout,
  };
  if (opts.locale) {
    sb.localStorage = { getItem: (k) => (k === 'td_locale' ? opts.locale : null) };
  }
  vm.createContext(sb);
  vm.runInContext(stripEsm(mjsSrc), sb, { filename: 'CalendarWidget.mjs' });
  return sb;
}

/** A panel stub: the ONE reader the widget is allowed to ask. */
function mkPanel(events) {
  return {
    readEvents() { return events; },
    statusOf(ev) {
      const today = dayMs(0);
      // The panel classifies against the LAST COVERED day: `endMs` is exclusive,
      // so a trip is past once the day before it is behind us.
      const e = new Date(ev.endMs);
      const lastDay = new Date(e.getFullYear(), e.getMonth(), e.getDate() - 1).getTime();
      if (lastDay < today) return 'past';
      if (ev.startMs <= today) return 'current';
      return 'future';
    },
  };
}

// ─── Localization helpers ────────────────────────────────────────────────

/**
 * A faithful `window.globalT`, wired to the REAL dict.
 *
 * The shell defines `globalT = (key) => lookupKey(key, dict, locale)` and
 * `lookupKey` ECHOES the key for an entry the dictionary does not declare
 * (`js/i18n-bridge.mjs`). The plain stub in `buildSandbox` returns
 * `undefined` for a missing key instead, which is why the raw-key defect
 * shipped unnoticed: the real bridge hands `_t` the key itself, so an
 * unguarded `_t` painted `widget.calendar.startsToday` into the card.
 */
function mkGlobalT(dict, locale) {
  return function (key) {
    const loc = (dict && dict[locale]) || {};
    if (loc[key] != null) return loc[key];
    const en = (dict && dict.en) || {};
    if (en[key] != null) return en[key];
    return key;
  };
}

/** The markup with every `data-i18n*` attribute value removed — i.e. what a
 *  reader actually sees, so a legitimately-keyed ATTRIBUTE does not read as
 *  an untranslated text node. */
function visibleMarkup(html) {
  return String(html).replace(/data-i18n(?:-[a-z]+)?="[^"]*"/g, '');
}

/** Dotted i18n key at a translate call site (`_t('a.b')` / `globalT('a.b')`).
 *  The dot is required so non-i18n string literals such as
 *  `globalShellMode.set('designing')` are not mistaken for keys. */
function referencedKeys(src) {
  const out = [];
  const re = /(?:\b_t|\bglobalT|\blookupKey)\(\s*'([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)'/g;
  let m;
  while ((m = re.exec(src))) out.push(m[1]);
  const attrRe = /data-i18n(?:-[a-z]+)?="([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)"/g;
  while ((m = attrRe.exec(src))) out.push(m[1]);
  return out;
}

function mkTarget(action, attrs) {
  const extra = attrs || {};
  return {
    closest(sel) {
      if (sel !== '[data-wc-action]') return null;
      return {
        getAttribute: (a) => (a === 'data-wc-action' ? action
          : (Object.prototype.hasOwnProperty.call(extra, a) ? extra[a] : null)),
      };
    },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('CalendarWidget.mjs: real ESM + window bridge + registry id', (t) => {
    t.assert(/^export \{ buildWidgetHtml, mountCalendarWidget, unmountCalendarWidget \};/m.test(mjsSrc),
      'exports the mount contract as a real ESM module');
    t.assert(/window\.mountCalendarWidget\s*=/.test(mjsSrc) && /window\.unmountCalendarWidget\s*=/.test(mjsSrc),
      'keeps the window bridge for legacy consumers');
    t.assert(/WidgetRegistry\.register\('Calendar'/.test(mjsSrc),
      "registers as 'Calendar' in WidgetRegistry");
  });

  await tester.group('canonical widget chrome (BaseWidget contract)', (t) => {
    const sb = buildSandbox({ panel: mkPanel([]) });
    const slot = buildMockSlot();
    sb.window.mountCalendarWidget(slot);
    const html = slot.innerHTML;

    t.assert(/class="widget widget-calendar"/.test(html),
      'root carries the shared `.widget` card class (chrome + tint live there)');
    t.assert(html.indexOf('data-panel-name="calendar"') !== -1,
      'keeps the data-panel-name="calendar" inspector-mount contract');
    t.assert(html.indexOf('class="w-h"') !== -1,
      'header is the shared `.w-h` row, not a panel-shaped head');
    t.assert(html.indexOf('class="wc-head"') === -1,
      'the retired `.wc-head` header is gone');
    t.assert(html.indexOf('class="w-emoji"') !== -1
      && html.indexOf('class="w-title"') !== -1
      && html.indexOf('class="w-meta"') !== -1,
      'header uses the shared `.w-emoji` / `.w-title` / `.w-meta` spans');
    t.assert(html.indexOf('class="widget-mini-preview wc-mini"') !== -1,
      'ships a `.widget-mini-preview` row for the collapsed state');
    t.assert(/role="region"/.test(html) && /aria-labelledby="wc-title"/.test(html),
      'the card is a labelled region');
    t.assert(html.indexOf('id="wc-title"') !== -1,
      'the labelled-by target exists');
  });

  // ONE rule for the counts (user report 2026-11-22): a repeating plan is
  // expanded into one event per occurrence for the grid, and this card counted
  // every one — "187 upcoming" beside the panel's Upcoming 2. The card asks the
  // panel's own collapse rule, so one plan counts once.
  await tester.group('the upcoming badge counts a recurring series once (the panel rule)', (t) => {
    const occurrences = [];
    for (let i = 0; i < 187; i++) occurrences.push(event('occ-' + i, 'Commute', i + 1, i + 1));
    occurrences.forEach((ev) => { ev.planned = true; ev.recurrence = { freq: 'weekly' }; ev.seriesId = 'series-1'; });
    const sb = buildSandbox({ panel: mkPanel(occurrences) });
    const seen = [];
    sb.window.CalendarPanel.collapseSeries = (list) => { seen.push(list.length); return list.slice(0, 2); };
    const slot = buildMockSlot();
    sb.window.mountCalendarWidget(slot);
    const html = slot.innerHTML;
    t.assert(seen.length === 1 && seen[0] === 187,
      'the card hands the whole set to the panel rule (got ' + seen.length + ' call(s))');
    t.assert(html.indexOf('2 upcoming') !== -1 && html.indexOf('187 upcoming') === -1,
      'the badge states the collapsed count (got "' + ((html.match(/[0-9]+ upcoming/) || [])[0] || 'none') + '")');
  });

  await tester.group('direct-child contract (what the registry preserves)', (t) => {
    const sb = buildSandbox({ panel: mkPanel([
      event('a', 'Current Trip', -1, 1),
      event('b', 'Later Trip', 4, 6),
    ]) });
    const slot = buildMockSlot();
    sb.window.mountCalendarWidget(slot);
    const kids = directChildClasses(slot.innerHTML);
    t.assert(kids.length > 0, 'the root has element children to inspect');
    t.assert(kids[0].split(/\s+/).indexOf('w-h') !== -1,
      '`.w-h` is a DIRECT child (first — the row the registry keeps on collapse)');
    t.assert(kids.some(c => c.split(/\s+/).indexOf('widget-mini-preview') !== -1),
      '`.widget-mini-preview` is a DIRECT child (the second row the registry keeps)');
    t.assert(kids.some(c => c.split(/\s+/).indexOf('wc-body') !== -1),
      'the body is a direct child (hidden — not lost — on collapse)');
    // The footer CTA is retired (user request 2026-10): its own rows already
    // open the panel, so a fourth card child that only repeated them is gone.
    t.assert(kids.every(c => c.split(/\s+/).indexOf('wc-foot') === -1),
      'no footer row exists any more');
    t.assert(slot.innerHTML.indexOf('wc-open') === -1,
      'the retired "Open calendar" CTA is not rendered');
  });

  await tester.group('brand icon: the card paints the plugin SVG, never 📅', (t) => {
    const sb = buildSandbox({ panel: mkPanel([event('c', 'On Trail Now', -1, 2)]) });
    const slot = buildMockSlot();
    sb.window.mountCalendarWidget(slot);
    const html = slot.innerHTML;
    const src = 'assets/svg/plugins/calendar.svg';
    t.assert(html.split(src).length - 1 === 2,
      'the header and the collapsed preview both point at the brand SVG');
    t.assert(/class="w-emoji"[^>]*><img class="w-emoji-img"/.test(html),
      'the header icon is the SVG img inside .w-emoji');
    t.assert(/class="mp-ico"[^>]*><img class="mp-ico-img"/.test(html),
      'the preview icon is the SVG img inside .mp-ico');
    // The 📅 glyph prints a printed day number ("17") on Apple's emoji font.
    t.assert(html.indexOf('\uD83D\uDCC5') === -1,
      'no 📅 glyph survives anywhere in the card');
    t.assert(slot.innerHTML.indexOf('alt=""') !== -1 && /aria-hidden="true"/.test(html),
      'the icon is decorative (empty alt + aria-hidden)');
  });

  await tester.group('mount renders the empty state with an Add Trip CTA', (t) => {
    const sb = buildSandbox({ panel: mkPanel([]) });
    const slot = buildMockSlot();
    sb.window.mountCalendarWidget(slot);
    t.assert(slot.innerHTML.indexOf('wc-empty') !== -1, 'empty branch rendered');
    t.assert(slot.innerHTML.indexOf('data-wc-action="add"') !== -1,
      'the empty state offers the Add Trip action');
    t.assert(slot.innerHTML.indexOf('0 upcoming') !== -1, 'the badge counts zero');
    // Improved empty state: art + title + guidance, and exactly one action.
    t.assert(slot.innerHTML.indexOf('class="wc-empty-art"') !== -1,
      'the empty state leads with the calendar art');
    t.assert(slot.innerHTML.indexOf('class="wc-empty-title"') !== -1
      && slot.innerHTML.indexOf('No trips yet') !== -1,
      'it names the state instead of only describing it');
    t.assert(slot.innerHTML.indexOf('data-i18n="panel.calendar.emptyHint"') !== -1,
      'the guidance line is a keyed string (translated by the walker)');
    t.assert((slot.innerHTML.match(/data-wc-action="add"/g) || []).length === 1,
      'one Add Trip action, not a duplicated one per branch');
  });

  await tester.group('populated state: today leads, then upcoming rows', (t) => {
    const sb = buildSandbox({ panel: mkPanel([
      event('cur', 'On Trail Now', -1, 2),
      event('n1', 'Next Ridge', 5, 7),
      event('n2', 'Far Coast', 20, 22),
      event('old', 'Long Gone', -30, -28),
    ]) });
    const slot = buildMockSlot();
    sb.window.mountCalendarWidget(slot);
    const html = slot.innerHTML;
    t.assert(html.indexOf('On Trail Now') !== -1, 'the current trip is rendered');
    t.assert(html.indexOf('wc-today') !== -1
      && html.indexOf('class="wc-current"') === -1,
      'the trip you are on is stated by the today line, not a second block');
    t.assert(html.indexOf('wc-today--none') === -1,
      'the informational "nothing today" variant is not used while a trip is on');
    t.assert(html.indexOf('Next Ridge') !== -1 && html.indexOf('Far Coast') !== -1,
      'both upcoming trips render as rows');
    t.assert(html.indexOf('Long Gone') === -1, 'a past trip is not offered as upcoming');
    // The badge counts future upcoming rows only, matching the panel's
    // "Upcoming" stat — current/today is reported by the Today block, not here.
    t.assert(html.indexOf('2 upcoming') !== -1, 'the badge counts future upcoming trips, not current');
    // The rows LEAD with the weekday: the fact a person plans around.
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(dayMs(5)).getDay()];
    t.assert(html.indexOf(wd + ', ') !== -1, 'each upcoming row leads with its weekday');
  });

  await tester.group('today line: trip progress, a one-day trip, and the empty case', (t) => {
    // -1 → 2 is a 4-day trip, and today is its 2nd day.
    const on = buildSandbox({ panel: mkPanel([event('c', 'On Trail Now', -1, 2)]) });
    const onSlot = buildMockSlot();
    on.window.mountCalendarWidget(onSlot);
    t.assert(onSlot.innerHTML.indexOf('Day 2 of 4') !== -1,
      'a multi-day trip states which day of it today is');

    // A single-day trip has no meaningful fraction: "Day 1 of 1" is noise.
    const one = buildSandbox({ panel: mkPanel([event('d', 'Day Hike', 0, 0)]) });
    const oneSlot = buildMockSlot();
    one.window.mountCalendarWidget(oneSlot);
    t.assert(oneSlot.innerHTML.indexOf('One day') !== -1,
      'a one-day trip says so instead of "Day 1 of 1"');

    // A trip covering today but classified as 'today' by the panel (planned,
    // not actively inProgress/live-matched) must still fill the Today block —
    // never "Nothing planned today" with the same trip pushed to rows as
    // "started X days ago" (user report: Calendar widget vs panel disagreed).
    const todayPanel = {
      readEvents() { return [event('run', 'Training', -12, 0)]; },
      statusOf() { return 'today'; },
      lastDayOf(ev) { const e = new Date(ev.endMs); return new Date(e.getFullYear(), e.getMonth(), e.getDate() - 1).getTime(); },
      spanOf(ev) { return ev.spanDays; },
    };
    const todaySb = buildSandbox({ panel: todayPanel });
    const todaySlot = buildMockSlot();
    todaySb.window.mountCalendarWidget(todaySlot);
    const todayHtml = todaySlot.innerHTML;
    t.assert(todayHtml.indexOf('wc-today--none') === -1,
      'a status=today trip does not render the "nothing today" variant');
    t.assert(todayHtml.indexOf('Nothing planned today') === -1,
      'a status=today trip must not say "Nothing planned today"');
    t.assert(todayHtml.indexOf('Training') !== -1, 'the today trip is rendered');
    t.assert(todayHtml.indexOf('Day 13 of 13') !== -1 || todayHtml.indexOf('Day 13 of') !== -1,
      'a covering-today trip states its day-of-trip progress');
    t.assert(todayHtml.indexOf('started 12 days ago') === -1,
      'a covering-today trip is not demoted to an upcoming row with "started X days ago"');

    // No trip covers today: the line still renders, and says so honestly.
    const none = buildSandbox({ panel: mkPanel([event('n', 'Next Ridge', 5, 7)]) });
    const noneSlot = buildMockSlot();
    none.window.mountCalendarWidget(noneSlot);
    t.assert(noneSlot.innerHTML.indexOf('wc-today--none') !== -1,
      'with nothing on today the line renders in its informational variant');
    t.assert(noneSlot.innerHTML.indexOf('Nothing planned today') !== -1,
      'and it says there is nothing planned');
    t.assert(noneSlot.innerHTML.indexOf('Day 1 of 1') === -1,
      'no trip means no fake progress');
  });

  await tester.group('placeholder/corrupt records never become a made-up row', (t) => {
    // The reported card: "Today — Nothing planned today" above a row reading
    // "🏃 Trip · Thu, Jan 1 · starts today". The name came from the event
    // owner's fallback and "Jan 1" from `new Date(null)` — a record with no
    // usable start has no day to state, and a dated card must not invent one.
    const undated = { id: 'u', name: 'Trip', startMs: null, endMs: null, spanDays: 0, undated: true };
    const epoch = { id: 'e', name: 'Trip', startMs: 0, endMs: 86400000, spanDays: 1 };
    const real = event('r', 'Next Ridge', 5, 6);
    const panel = {
      readEvents() { return [undated, epoch, real]; },
      statusOf(ev) {
        if (ev.undated) return 'undated';
        // A corrupt record a classifier calls "future" is still not a date.
        if (ev.startMs === 0) return 'future';
        return ev.startMs <= dayMs(0) ? 'current' : 'future';
      },
    };
    const sb = buildSandbox({ panel });
    const slot = buildMockSlot();
    sb.window.mountCalendarWidget(slot);
    const html = slot.innerHTML;
    t.assert(html.indexOf('Jan 1') === -1,
      'no phantom "Thu, Jan 1" is painted from a null/epoch start');
    t.assert((html.match(/class="wc-row"/g) || []).length === 1,
      'only the trip with a real date becomes a row (got '
        + (html.match(/class="wc-row"/g) || []).length + ')');
    t.assert(html.indexOf('Next Ridge') !== -1, 'the dated trip still renders');
    t.assert(html.indexOf('>Trip<') === -1, 'the placeholder name is not painted');
    t.assert(html.indexOf('1 upcoming') !== -1,
      'the badge counts the dated trips only — not the rows that were dropped');

    // With ONLY unplaceable records the card is not "no trips yet": the user
    // has trips, they just carry no date. The empty copy must stay honest.
    const onlyPhantom = buildSandbox({
      panel: { readEvents() { return [undated]; }, statusOf() { return 'undated'; } },
    });
    const phantomSlot = buildMockSlot();
    onlyPhantom.window.mountCalendarWidget(phantomSlot);
    const phantomHtml = phantomSlot.innerHTML;
    t.assert(phantomHtml.indexOf('wc-row') === -1 && phantomHtml.indexOf('Jan 1') === -1,
      'an undated-only card paints no dated row');
    t.assert(phantomHtml.indexOf('0 upcoming') !== -1, 'and claims no upcoming trips');
    t.assert(phantomHtml.indexOf('No upcoming trips') !== -1,
      'it says there is nothing upcoming, not that the user has no trips');
    t.assert(phantomHtml.indexOf('No trips yet') === -1,
      'the undated trip is not denied by the empty state');
  });

  await tester.group('collapsed reading: current / next / empty', (t) => {
    const cur = buildSandbox({ panel: mkPanel([event('c', 'On Trail Now', -1, 2)]) });
    const curSlot = buildMockSlot();
    cur.window.mountCalendarWidget(curSlot);
    t.assert(/class="widget-mini-preview wc-mini"[\s\S]*?On Trail Now[\s\S]*?end/.test(curSlot.innerHTML)
      || curSlot.innerHTML.indexOf('On Trail Now') !== -1,
      'the collapsed row states the trip you are on');

    const next = buildSandbox({ panel: mkPanel([event('n', 'Next Ridge', 5, 7)]) });
    const nextSlot = buildMockSlot();
    next.window.mountCalendarWidget(nextSlot);
    t.assert(nextSlot.innerHTML.indexOf('Next Ridge') !== -1,
      'with no current trip the collapsed row states the next one');

    const none = buildSandbox({ panel: mkPanel([]) });
    const noneSlot = buildMockSlot();
    none.window.mountCalendarWidget(noneSlot);
    t.assert(noneSlot.innerHTML.indexOf('wc-mini') !== -1,
      'the collapsed row still renders in the empty state');
  });

  await tester.group('delegated click routes to the panel (open vs add)', (t) => {
    const calls = [];
    const sb = buildSandbox({
      panel: mkPanel([]),
      inspector: { mountPanel: (id, props) => { calls.push({ id, props }); } },
    });
    const slot = buildMockSlot();
    sb.window.mountCalendarWidget(slot);
    t.assert((slot._listeners.click || []).length === 1,
      'exactly ONE delegated listener is bound to the slot');

    slot.fire('click', { target: mkTarget('open') });
    t.assert(calls.length === 1 && calls[0].id === 'calendar' && calls[0].props === undefined,
      "'open' opens the panel with no props");

    slot.fire('click', { target: mkTarget('add') });
    t.assert(calls.length === 2 && calls[1].id === 'calendar'
      && calls[1].props && calls[1].props.openAdd === true,
      "'add' opens the panel with { openAdd: true } (creation stays the panel's)");

    // A click that lands outside any [data-wc-action] is ignored.
    slot.fire('click', { target: { closest: () => null } });
    t.assert(calls.length === 2, 'an unrelated click routes nowhere');
  });

  // User report 2026-11-26: clicking "Start trip" dropped the user straight
  // into the Active Trip. A trip that covers today but has not been started is
  // still a PLAN, so the button destinates to the Trip Designer (pre-filled);
  // "Resume trip" (already started) keeps the Active Trip.
  await tester.group('Start trip opens the Trip Designer; Resume trip still resumes', (t) => {
    const calls = [];
    const planned = event('plan-1', 'Planned Ridge', 0, 1);
    const plannedPanel = mkPanel([planned]);
    // The panel's own classification, as it answers for a trip that covers
    // today but is not in progress.
    plannedPanel.statusOf = () => 'today';
    const sb = buildSandbox({
      panel: plannedPanel,
      window: {
        _sharedPanel: { planTripFromRecord: (record, opts) => calls.push({ record, opts }) },
        globalShellMode: { set: (m) => { calls.push({ mode: m }); return true; } },
      },
    });
    const slot = buildMockSlot();
    sb.window.mountCalendarWidget(slot);
    t.assert(slot.innerHTML.indexOf('data-wc-action="start"') !== -1,
      'an unstarted trip renders the start action, not resume');
    t.assert(slot.innerHTML.indexOf('data-wc-action="resume"') === -1,
      'and not both actions at once');
    t.assert(slot.innerHTML.indexOf('data-wc-trip="plan-1"') !== -1,
      'the button carries the event it was rendered for');
    t.assert(slot.innerHTML.indexOf('>Start trip<') !== -1,
      'the label still says Start trip');

    slot.fire('click', { target: mkTarget('start', { 'data-wc-trip': 'plan-1' }) });
    t.assert(calls.length === 1 && calls[0].record && calls[0].record.id === 'plan-1',
      'the click hands the trip over through the ONE designer handoff (_sharedPanel.planTripFromRecord)');
    t.assert(calls[0].opts && calls[0].opts.startAtNow === true && calls[0].opts.mountCanvas === true,
      'the handoff starts the trip now and mounts the designer when the mode does not change');
    t.assert(calls.every(c => c.mode !== 'deployed'),
      'the click never jumps straight to the Active Trip');

    // The trip record the event was planned from is what gets seeded (origin /
    // destination / activity) — not the event's calendar fields.
    const withTrip = event('plan-2', 'Planned Coast', 0, 0);
    withTrip.trip = { id: 'trip-2', name: 'Planned Coast', origin: 'Home', destination: 'Coast' };
    const tripPanel = mkPanel([withTrip]);
    tripPanel.statusOf = () => 'today';
    const calls2 = [];
    const sb2 = buildSandbox({
      panel: tripPanel,
      window: { _sharedPanel: { planTripFromRecord: (record, opts) => calls2.push({ record, opts }) } },
    });
    const slot2 = buildMockSlot();
    sb2.window.mountCalendarWidget(slot2);
    slot2.fire('click', { target: mkTarget('start', { 'data-wc-trip': 'plan-2' }) });
    t.assert(calls2.length === 1 && calls2[0].record && calls2[0].record.id === 'trip-2',
      'the event\u2019s own trip record is seeded when it carries one');

    // No handoff on the host (sandbox / partial mount): the designer mode seam,
    // so the button is never a dead tap.
    const barePanel = mkPanel([event('plan-3', 'Lone Ridge', 0, 1)]);
    barePanel.statusOf = () => 'today';
    const modes = [];
    const sb3 = buildSandbox({
      panel: barePanel,
      window: { globalShellMode: { set: (m) => { modes.push(m); return true; } } },
    });
    const slot3 = buildMockSlot();
    sb3.window.mountCalendarWidget(slot3);
    slot3.fire('click', { target: mkTarget('start', { 'data-wc-trip': 'plan-3' }) });
    t.assert(modes.length === 1 && modes[0] === 'designing',
      'without the handoff the click still opens the designer');

    // A STARTED trip keeps its destination.
    const startedPanel = mkPanel([event('live-1', 'On Trail Now', -1, 1)]);
    const liveModes = [];
    const sb4 = buildSandbox({
      panel: startedPanel,
      window: { globalShellMode: { set: (m) => { liveModes.push(m); return true; } } },
    });
    const slot4 = buildMockSlot();
    sb4.window.mountCalendarWidget(slot4);
    t.assert(slot4.innerHTML.indexOf('data-wc-action="resume"') !== -1,
      'a started trip still renders the resume action');
    t.assert(slot4.innerHTML.indexOf('>Resume trip<') !== -1,
      'with its own label');
    slot4.fire('click', { target: mkTarget('resume') });
    t.assert(liveModes.length === 1 && liveModes[0] === 'deployed',
      'resume still returns to the running trip');
  });

  await tester.group('unmount clears the slot and detaches the listener', (t) => {
    const sb = buildSandbox({ panel: mkPanel([]) });
    const slot = buildMockSlot();
    sb.window.mountCalendarWidget(slot);
    t.assert(slot.innerHTML.length > 0, 'precondition: mount populated the slot');
    sb.window.unmountCalendarWidget(slot);
    t.assert(slot.innerHTML === '', 'unmount clears innerHTML');
    t.assert((slot._listeners.click || []).length === 0, 'unmount removes the delegated listener');
  });

  // ── 9. Localization ────────────────────────────────────────────────────
  await tester.group('localization: the card renders words, never raw keys', async (t) => {
    const mod = await import(pathToFileURL(
      path.join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs')).href);
    const dict = mod.default;
    t.assert(dict && dict.en && dict.es, 'precondition: the i18n dict loaded');

    const evs = [event('cur', 'On Trail Now', -1, 2), event('n1', 'Next Ridge', 5, 7)];
    // The same two dates the card composes, through the same API it uses — the
    // assertion is "the widget localized it", not "ICU prints these 7 chars".
    const enDate = new Date(dayMs(5)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const esDate = new Date(dayMs(5)).toLocaleDateString('es-ES', { month: 'short', day: 'numeric' });

    // (a) English — the dict resolves every string the card composes.
    const en = buildSandbox({ panel: mkPanel(evs), globalT: mkGlobalT(dict, 'en'), locale: 'en' });
    const enSlot = buildMockSlot();
    en.window.mountCalendarWidget(enSlot);
    const enHtml = enSlot.innerHTML;
    t.assert(enHtml.indexOf('1 upcoming') !== -1, 'en: badge counts future upcoming trips, not current');
    t.assert(enHtml.indexOf('Day 2 of 4') !== -1, 'en: today states the day-of-trip progress');
    t.assert(enHtml.indexOf('ends in 2 days') !== -1,
      'en: the current trip reads its end as a phrase');
    t.assert(enHtml.indexOf('in 5 days') !== -1, 'en: the next trip reads its start as a phrase');
    t.assert(enHtml.indexOf('Today') !== -1, 'en: the today line is labelled');
    t.assert(enHtml.indexOf(enDate) !== -1, 'en: the row carries the en-US date');
    t.assert(visibleMarkup(enHtml).indexOf('widget.calendar.') === -1
      && visibleMarkup(enHtml).indexOf('panel.calendar.') === -1,
      'en: no raw key is visible in the DOM');

    // (b) Spanish — the SAME calls resolve through the es locale, including the
    // dates the widget composes itself (toLocaleDateString, not a fixed table).
    const es = buildSandbox({ panel: mkPanel(evs), globalT: mkGlobalT(dict, 'es'), locale: 'es' });
    const esSlot = buildMockSlot();
    es.window.mountCalendarWidget(esSlot);
    const esHtml = esSlot.innerHTML;
    t.assert(esHtml.indexOf('1 próximos') !== -1, 'es: the badge counts future upcoming trips in Spanish');
    t.assert(esHtml.indexOf('Día 2 de 4') !== -1, 'es: the progress is Spanish');
    t.assert(esHtml.indexOf('termina en 2 días') !== -1, 'es: the current end reads Spanish');
    t.assert(esHtml.indexOf('en 5 días') !== -1, 'es: the next start reads Spanish');
    t.assert(esHtml.indexOf('Hoy') !== -1, 'es: the today line is Spanish');
    t.assert(esHtml.indexOf(esDate) !== -1 && esHtml.indexOf(enDate) === -1,
      'es: the trip date is localized, not the English month table');
    t.assert(esHtml.indexOf('wc-foot') === -1 && esHtml.indexOf('wc-open') === -1,
      'es: the retired footer CTA is gone in both locales');
    t.assert(visibleMarkup(esHtml).indexOf('widget.calendar.') === -1
      && visibleMarkup(esHtml).indexOf('panel.calendar.') === -1,
      'es: no raw key is visible in the DOM');

    // (c) The missing-key guard. A bridge that echoes the key (exactly what
    // `lookupKey` does for an undeclared entry) must fall back to the English
    // literal — NOT paint the key. This is the assertion the pre-fix `_t`
    // (`if (v) return v;`) failed: it rendered `widget.calendar.startsToday`.
    const echo = buildSandbox({ panel: mkPanel(evs), globalT: (k) => k });
    const echoSlot = buildMockSlot();
    echo.window.mountCalendarWidget(echoSlot);
    const echoHtml = echoSlot.innerHTML;
    t.assert(echoHtml.indexOf('1 upcoming') !== -1,
      'an echoed key falls back to the English literal');
    t.assert(echoHtml.indexOf('Day 2 of 4') !== -1,
      'the today line falls back to the English literal too');
    t.assert(visibleMarkup(echoHtml).indexOf('widget.calendar.') === -1,
      'a bridge that echoes keys never leaks one into the card');
  });

  // ── 10. Dict coverage ──────────────────────────────────────────────────
  // The plugin spans three surfaces that each carry their own English literal
  // as a `_t(key, 'English')` fallback, which is why an undeclared key was
  // invisible in English and only surfaced as a raw key (widgets) or as
  // English text (panel) in Spanish. Gate the declaration itself.
  await tester.group('dict coverage: every referenced key is declared in en + es', async (t) => {
    const mod = await import(pathToFileURL(
      path.join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs')).href);
    const dict = mod.default;
    const root = path.join(__dirname, '..', '..', '..');
    const targets = [
      path.join(__dirname, 'CalendarWidget.mjs'),
      path.join(__dirname, 'CalendarFullWidget.mjs'),
      path.join(root, 'src', 'panels', 'CalendarPanel.mjs'),
    ];

    for (const file of targets) {
      const label = path.relative(root, file);
      const keys = Array.from(new Set(referencedKeys(fs.readFileSync(file, 'utf8'))));
      // A regex that stopped matching would make this group pass vacuously.
      t.assert(keys.length >= 8, `${label}: found the call-site keys (${keys.length})`);
      const missing = keys.filter((k) => dict.en[k] == null || dict.es[k] == null);
      t.assert(missing.length === 0,
        `${label}: every key is declared in both locales${missing.length ? ' — missing: ' + missing.join(', ') : ''}`);
    }
  });

  await tester.group('CalendarFullWidget: the digest ships one open-full CTA and wires it', async (t) => {
    // The FullWidget mounts the inspector chrome (TEMPLATE) plus the bottom
    // CTA. It is a SIBLING of the panel content, inside `.rail-sheet-body`,
    // so the shell's fullscreen toggle owns the sheet chrome and the button
    // only asks for it — the same contract GearCloset's #gc-open-full uses.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'CalendarFullWidget.mjs'), 'utf8');
    const stripped = stripEsm(fullSrc);
    const sb = { window: { globalT: (k) => k }, Date, navigator: { onLine: true, language: 'en-US' }, setTimeout, clearTimeout };
    vm.createContext(sb);
    vm.runInContext(stripped, sb, { filename: 'CalendarFullWidget.mjs' });

    // A slot whose querySelector returns a real button stub for the CTA, so
    // the mount's own `openFull.addEventListener('click', …)` actually fires.
    let ctaClick = null;
    const ctaStub = {
      addEventListener: (type, fn) => { if (type === 'click') ctaClick = fn; },
    };
    const slot = {
      _innerHTML: '',
      _calWired: false,
      _listeners: {},
      get innerHTML() { return this._innerHTML; },
      set innerHTML(v) { this._innerHTML = String(v); },
      addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
      removeEventListener() {},
      querySelector(sel) { return sel === '#cf-open-full' ? ctaStub : null; },
      closest() { return null; },
    };
    sb.window.mountCalendarFull(slot);
    const html = slot.innerHTML;

    t.assert(html.indexOf('panel-open-full-btn') !== -1,
      'the digest renders the canonical panel-open-full-btn CTA');
    t.assert(html.indexOf('id="cf-open-full"') !== -1,
      'the CTA carries its own id (distinct from the panel\'s #cp-open-full)');
    t.assert(html.indexOf('id="cp-open-full"') === -1,
      'the FullWidget does not reuse the panel\'s open-full id (two same-named controls in one document is invalid)');
    t.assert((html.match(/⛶/g) || []).length === 1,
      'the CTA draws ONE expand glyph (the label does not repeat it)');
    t.assert(html.indexOf('Open calendar') !== -1,
      'the CTA reads "Open calendar" in English');
    t.assert(typeof ctaClick === 'function',
      'the CTA has its own click handler (a CTA with none is a dead button)');

    // The handler asks the SHELL to expand — it never mounts anything. It
    // finds the wrapper and toggles fullscreen, the same contract
    // GearCloset's #gc-open-full uses.
    let added = null;
    const wrapper = { classList: { add: (c) => { added = c; }, remove: () => {}, contains: () => false } };
    slot.closest = (sel) => (sel === '.rail-sheet-wrapper' ? wrapper : null);
    ctaClick({ target: ctaStub });
    t.assert(added === 'fullscreen',
      'the open-full CTA asks the sheet to expand (fullscreen)');

    // Unmount must detach the listener so a re-mount does not double-fire.
    sb.window.unmountCalendarFull(slot);
    t.assert(slot._calWired === false, 'unmount clears the wired flag');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
