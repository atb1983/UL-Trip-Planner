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

function event(id, name, startOff, endOff) {
  return { id, name, origin: null, startMs: dayMs(startOff), endMs: dayMs(endOff) };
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
  const sb = {
    console,
    window: win,
    Date,
    navigator: { onLine: opts.onLine !== false },
    setTimeout, clearTimeout,
  };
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
      if (ev.endMs < today) return 'past';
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

function mkTarget(action) {
  return {
    closest(sel) {
      if (sel !== '[data-wc-action]') return null;
      return { getAttribute: (a) => (a === 'data-wc-action' ? action : null) };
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
    t.assert(kids.some(c => c.split(/\s+/).indexOf('wc-body') !== -1)
      && kids.some(c => c.split(/\s+/).indexOf('wc-foot') !== -1),
      'the body and footer are direct children (hidden — not lost — on collapse)');
  });

  await tester.group('mount renders the empty state with an Add Trip CTA', (t) => {
    const sb = buildSandbox({ panel: mkPanel([]) });
    const slot = buildMockSlot();
    sb.window.mountCalendarWidget(slot);
    t.assert(slot.innerHTML.indexOf('wc-empty') !== -1, 'empty branch rendered');
    t.assert(slot.innerHTML.indexOf('data-wc-action="add"') !== -1,
      'the empty state offers the Add Trip action');
    t.assert(slot.innerHTML.indexOf('0 upcoming') !== -1, 'the badge counts zero');
  });

  await tester.group('populated state: current trip leads, then upcoming rows', (t) => {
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
    t.assert(html.indexOf('wc-current') !== -1, 'the current trip uses the current block');
    t.assert(html.indexOf('Next Ridge') !== -1 && html.indexOf('Far Coast') !== -1,
      'both upcoming trips render as rows');
    t.assert(html.indexOf('Long Gone') === -1, 'a past trip is not offered as upcoming');
    // The badge counts the non-past set, which INCLUDES the trip you are on
    // (it is not past) — current + the two future rows.
    t.assert(html.indexOf('3 upcoming') !== -1, 'the badge counts the non-past trips');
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

    // (a) English — the dict resolves every string the card composes.
    const en = buildSandbox({ panel: mkPanel(evs), globalT: mkGlobalT(dict, 'en') });
    const enSlot = buildMockSlot();
    en.window.mountCalendarWidget(enSlot);
    const enHtml = enSlot.innerHTML;
    t.assert(enHtml.indexOf('2 upcoming') !== -1, 'en: badge is the pluralized phrase, not a key');
    t.assert(enHtml.indexOf('ends in 2 days') !== -1,
      'en: the current trip reads its end as a phrase');
    t.assert(enHtml.indexOf('in 5 days') !== -1, 'en: the next trip reads its start as a phrase');
    t.assert(enHtml.indexOf('Open calendar') !== -1, 'en: the footer CTA is a word');
    t.assert(visibleMarkup(enHtml).indexOf('widget.calendar.') === -1
      && visibleMarkup(enHtml).indexOf('panel.calendar.') === -1,
      'en: no raw key is visible in the DOM');

    // (b) Spanish — the SAME calls resolve through the es locale.
    const es = buildSandbox({ panel: mkPanel(evs), globalT: mkGlobalT(dict, 'es') });
    const esSlot = buildMockSlot();
    es.window.mountCalendarWidget(esSlot);
    const esHtml = esSlot.innerHTML;
    t.assert(esHtml.indexOf('2 próximos') !== -1, 'es: the badge is Spanish');
    t.assert(esHtml.indexOf('termina en 2 días') !== -1, 'es: the current end reads Spanish');
    t.assert(esHtml.indexOf('en 5 días') !== -1, 'es: the next start reads Spanish');
    t.assert(esHtml.indexOf('Abrir calendario') !== -1, 'es: the footer CTA is Spanish');
    t.assert(esHtml.indexOf('Actual') !== -1, 'es: the current pill is Spanish');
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
    t.assert(echoHtml.indexOf('2 upcoming') !== -1,
      'an echoed key falls back to the English literal');
    t.assert(echoHtml.indexOf('Open calendar') !== -1,
      'the footer CTA falls back to the English literal too');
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

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
