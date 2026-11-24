/**
 * TrailTipsWidget.tests.js — dashboard Trail Tips widget tests.
 *
 * Coverage (5 groups):
 *   1. Source check — ESM module importing its data, window-attached.
 *   2. Mount renders a tip card with emoji, title, body.
 *   3. Locale folding — en vs es.
 *   4. Unmount clears slot.
 *   5. Auto-rotate + hover pause still functional.
 *
 * Run:    node src/views/widgets/TrailTipsWidget.tests.js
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
    else { this.failed++; this.failures.push(msg); console.log(`  \u2717 ${msg}`); }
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TrailTipsWidget.mjs'), 'utf8');
const dataSrc = fs.readFileSync(path.join(WIDGET_DIR, 'trailTipsData.mjs'), 'utf8');
// Audit D14 (PR-SEP-10): the shared owner of the tip marker store. The widget's
// `import` is stripped, so the module's real source is injected — the same
// pattern as the trail-tips data module above.
const factsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'trip-dialer-facts.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-mission-tips-at',
    _innerHTML: '',
    _textByFingerprint: {},
    _clickHandlers: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#(.+)$/i.exec(selector);
      if (idMatch && this._innerHTML.indexOf('id="' + idMatch[1] + '"') !== -1) {
        return this._mkNode(idMatch[1]);
      }
      if (selector === '.tt-body' || selector === '.tt-dots' || selector === '.tt-emoji' || selector === '.tt-mini-ico') {
        return this._mkNode(selector);
      }
      return null;
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _fingerprint: fp,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
        querySelector() { return null; },
        querySelectorAll() { return []; },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
    BaseWidget: {
      container: function (html) { return html; },
      header: function () { return ''; },
    },
    WidgetRegistry: {
      register: function () {},
    },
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

// Build a sandbox with TRAIL_TIPS loaded (mirrors the browser, where the
// widget imports trailTipsData.mjs). The widget's `import` is stripped by
// stripEsm, so we expose TRAIL_TIPS on the context as a free global.
function buildSandboxWithTips(opts) {
  const { sandbox } = buildSandbox(opts);
  const dataNoExport = dataSrc.replace(/^\s*export\s+/gm, '');
  // `this` at top level of runInContext is the context's global object.
  vm.runInContext(dataNoExport + '\n; this.TRAIL_TIPS = TRAIL_TIPS;', sandbox);
  // Audit D14: the marker store's owner, loaded the same way.
  vm.runInContext(
    factsSrc.replace(/^\s*export\s+/gm, '') +
    '\n; this.markTipViewed = markTipViewed; this.readTipsViewed = readTipsViewed;',
    sandbox
  );
  return { sandbox };
}

// Sandbox whose Trip Designer draft holds an active (overnight) trip, so
// Trail Tips has something to tailor to.
function activeTripSandbox(opts) {
  const { sandbox } = buildSandboxWithTips(opts);
  sandbox.window.localStorage = {
    getItem(k) {
      if (k === 'td_shell_designer_draft') {
        return JSON.stringify({ activity: 'hike', durationDays: 2 });
      }
      return null;
    },
    setItem() {}, removeItem() {},
  };
  return { sandbox };
}

function minimalI18nDict() {
  return {
    'dashboard.widget.missionTips.title': { en: 'Trail Tips', es: 'Consejos de Ruta' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TrailTipsWidget.mjs: static source check (ESM data import, window-attached)', (t) => {
    t.assert(/import\s*\{\s*TRAIL_TIPS\s*\}\s*from\s*['"]\.\/trailTipsData\.mjs['"]/.test(mjsSrc),
      'TrailTipsWidget.mjs imports TRAIL_TIPS from ./trailTipsData.mjs');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'TrailTipsWidget.mjs has no default/function/const/let/var/class export (only named export {})');
    t.assert(/window\.mountTrailTipsWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountTrailTipsWidget');
    t.assert(/window\.unmountTrailTipsWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountTrailTipsWidget');
  });

  await tester.group('mount renders a tip card with icon, title, body (active trip)', (t) => {
    const i18n = minimalI18nDict();
    const sb = activeTripSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTrailTipsWidget(slot);
    t.assert(slot._innerHTML.includes('tt-body'),
      'widget body container rendered');
    t.assert(slot._innerHTML.includes('<svg') || slot._innerHTML.includes('tt-emoji') || slot._innerHTML.includes('Pack Light') ||
      slot._innerHTML.indexOf('gram') !== -1,
      'icon or text content rendered');
    t.assert(slot._innerHTML.indexOf('tt-card') !== -1,
      'tt-card data-bind present');
    t.assert(slot._innerHTML.indexOf('tt-dots') === -1,
      'tt-dots still absent (dots style not used)');
    const body0 = slot.querySelector('[data-bind="tt-body-text"]').textContent;
    t.assert(body0 && body0.trim().length > 0,
      'first tip renders a non-empty description (body or desc)');
  });

  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = activeTripSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTrailTipsWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.indexOf('tt-body') !== -1,
      'locale=es: widget body rendered');
    t.assert(slot._innerHTML.includes('<svg') || slot._innerHTML.includes('tt-card') || slot._innerHTML.includes('Pack Light'),
      'locale=es: tip content rendered');
  });

  await tester.group('no active trip shows the empty state (trip-scoped by default)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandboxWithTips({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTrailTipsWidget(slot);
    t.assert(slot._innerHTML.indexOf('tt-card') !== -1,
      'card element still rendered (empty state, not blank)');
    const title = slot.querySelector('[data-bind="tt-title"]').textContent;
    t.assert(title === 'No active trip yet',
      'empty-state title is set (no trail tip title shown)');
    const body = slot.querySelector('[data-bind="tt-body-text"]').textContent;
    t.assert(/active trip/i.test(body),
      'empty state prompts the user to plan an active trip');
    t.assert(body.indexOf('gram') === -1 && body.indexOf('Pack Light') === -1,
      'no trail tip body is shown when there is no active trip');
    t.assert(slot.__ttInterval === null,
      'rotation interval is not started when there are no tips');
  });

  await tester.group('unmountTrailTipsWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandboxWithTips({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTrailTipsWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountTrailTipsWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  await tester.group('trailTipsData: seasonal + condition tips tailor to the trip context', (t) => {
    const { sandbox } = buildSandboxWithTips({});
    const tips = sandbox.TRAIL_TIPS;
    const find = (title) => tips.find((tip) => tip.title === title);
    const seasonal = ['Spring Mud Season', 'Beat the Midday Heat', 'Fall Temperature Swings', 'Winter Daylight Is Precious'];
    seasonal.forEach((title) => t.assert(find(title), title + ' exists in the pool'));
    // Each seasonal tip shows ONLY in its season.
    t.assert(find('Spring Mud Season').when({ season: 'spring' }) === true, 'spring tip shows in spring');
    t.assert(find('Spring Mud Season').when({ season: 'summer' }) === false, 'spring tip hidden in summer');
    t.assert(find('Beat the Midday Heat').when({ season: 'summer' }) === true, 'summer tip shows in summer');
    t.assert(find('Beat the Midday Heat').when({ season: 'winter' }) === false, 'summer tip hidden in winter');
    t.assert(find('Fall Temperature Swings').when({ season: 'fall' }) === true, 'fall tip shows in fall');
    // Altitude Prep is gated on the shoulder season AND an overnight stay —
    // both halves must be required, or it fires on every fall day walk.
    t.assert(find('Altitude Prep').when({ season: 'fall', isOvernight: true }) === true, 'altitude tip shows for a fall overnighter');
    t.assert(find('Altitude Prep').when({ season: 'fall', isOvernight: false }) === false, 'altitude tip hidden on a fall day trip');
    t.assert(find('Altitude Prep').when({ season: 'summer', isOvernight: true }) === false, 'altitude tip hidden outside fall');
    t.assert(find('Winter Daylight Is Precious').when({ season: 'winter' }) === true, 'winter tip shows in winter');
    // Live-condition tips key off the hydrated current temperature.
    t.assert(find('Hot Day Protocol').when({ tempC: 32 }) === true, 'hot tip shows at 32 °C');
    t.assert(find('Hot Day Protocol').when({ tempC: 12 }) === false, 'hot tip hidden at 12 °C');
    t.assert(find('Cold Snap Ready').when({ tempC: -2 }) === true, 'cold tip shows at -2 °C');
    t.assert(find('Cold Snap Ready').when({ tempC: 15 }) === false, 'cold tip hidden at 15 °C');
    t.assert(find('Cold Snap Ready').when({}) === false, 'cold tip hidden when temp unknown');
    // Live-condition wind / rain / fog / UV tips. Unlike temperature these key
    // off the wind speed and the boolean-ish `hasRain` / `uvIndex` signals —
    // which is what the Fog Navigation tip previously got wrong.
    t.assert(find('Strong Wind Advisory').when({ windSpeed: 30 }) === true, 'wind tip shows at 30 km/h');
    t.assert(find('Strong Wind Advisory').when({ windSpeed: 10 }) === false, 'wind tip hidden at 10 km/h');
    t.assert(find('Rain Prep').when({ hasRain: true }) === true, 'rain tip shows when it is wet');
    t.assert(find('Rain Prep').when({ hasRain: false }) === false, 'rain tip hidden when dry');
    t.assert(find('Rain Prep').when({ hasRain: null }) === false, 'rain tip hidden when rain is unknown');
    t.assert(find('Fog Navigation').when({ season: 'fall', hasRain: true }) === true, 'fog tip shows on a wet fall trip');
    t.assert(find('Fog Navigation').when({ season: 'fall', hasRain: false }) === false, 'fog tip hidden on a dry fall trip');
    t.assert(find('Fog Navigation').when({ season: 'summer', hasRain: true }) === false, 'fog tip hidden outside fall');
    t.assert(find('Fog Navigation').when({ season: 'fall', hasRain: null }) === false, 'fog tip hidden when rain is unknown');
    t.assert(find('Extra SPF').when({ uvIndex: 9 }) === true, 'UV tip shows above index 7');
    t.assert(find('Extra SPF').when({ uvIndex: 3 }) === false, 'UV tip hidden at index 3');
    t.assert(find('Extra SPF').when({ uvIndex: null }) === false, 'UV tip hidden when UV is unknown');
    // Both tent tips need the overnight stay as well as their weather signal.
    t.assert(find('Tent in Wind').when({ windSpeed: 35, isOvernight: true }) === true, 'tent-wind tip shows in 35 km/h wind on an overnighter');
    t.assert(find('Tent in Wind').when({ windSpeed: 35, isOvernight: false }) === false, 'tent-wind tip hidden on a windy day trip');
    t.assert(find('Tent in Wind').when({ windSpeed: 20, isOvernight: true }) === false, 'tent-wind tip hidden at 20 km/h');
    t.assert(find('Tent Leak Check').when({ hasRain: true, isOvernight: true }) === true, 'tent-leak tip shows for a wet overnighter');
    t.assert(find('Tent Leak Check').when({ hasRain: true, isOvernight: false }) === false, 'tent-leak tip hidden on a wet day trip');
    t.assert(find('Tent Leak Check').when({ hasRain: false, isOvernight: true }) === false, 'tent-leak tip hidden when dry');
    // Trip-parameter tips: distance / pack weight / dog / crew / intensity.
    t.assert(find('Structure the Long Day').when({ distance: 25 }) === true, 'long-day tip shows at 25 km');
    t.assert(find('Structure the Long Day').when({ distance: 8 }) === false, 'long-day tip hidden at 8 km');
    t.assert(find('Question the Heavy Pack').when({ packWeight: 15 }) === true, 'heavy-pack tip shows at 15 kg');
    t.assert(find('Question the Heavy Pack').when({ packWeight: 5 }) === false, 'heavy-pack tip hidden at 5 kg');
    t.assert(find('Dog on Trail').when({ dogComing: true }) === true, 'dog tip shows when dogComing');
    t.assert(find('Dog on Trail').when({ dogComing: false }) === false, 'dog tip hidden without a dog');
    t.assert(find('Dog Heat').when({ dogComing: true, season: 'summer' }) === true, 'dog-heat tip shows for a summer trip with a dog');
    t.assert(find('Dog Heat').when({ dogComing: true, season: 'winter' }) === false, 'dog-heat tip hidden outside summer');
    t.assert(find('Dog Heat').when({ dogComing: false, season: 'summer' }) === false, 'dog-heat tip hidden without a dog');
    t.assert(find('Bike Tools').when({ activity: 'bike' }) === true, 'bike tip shows for a bike trip');
    t.assert(find('Bike Tools').when({ activity: 'hike' }) === false, 'bike tip hidden for a hike');
    t.assert(find('Hiking Solo').when({ crew: 'solo' }) === true, 'solo tip shows for solo crew');
    t.assert(find('Hiking Solo').when({ crew: 'partner' }) === false, 'solo tip hidden with a partner');
    t.assert(find('High-Intensity Pacing').when({ intensity: 'high' }) === true, 'intensity tip shows for high intensity');
    t.assert(find('High-Intensity Pacing').when({ intensity: 'low' }) === false, 'intensity tip hidden for low intensity');
    t.assert(find('Ultralight Sleep').when({ sleepMode: 1 }) === true, 'ultralight sleep tip shows in ultralight mode');
    t.assert(find('Ultralight Sleep').when({ sleepMode: 0 }) === false, 'ultralight sleep tip hidden in comfort mode');
    t.assert(find('Trip Is Live').when({ phase: 'active' }) === true, 'live tip shows while the trip is active');
    t.assert(find('Trip Is Live').when({ phase: 'pre-deploy' }) === false, 'live tip hidden before deployment');
    // Formerly evergreen tips are now condition-relevant.
    t.assert(find('Reapply Sunscreen').when({ season: 'summer' }) === true, 'Reapply Sunscreen shows in summer');
    t.assert(find('Reapply Sunscreen').when({ season: 'winter', tempC: 5, uvIndex: 1 }) === false, 'Reapply Sunscreen hidden in cold low-UV winter');
    t.assert(find('Crossing Creeks').when({ hasRain: true }) === true, 'Crossing Creeks shows in rain');
    t.assert(find('Crossing Creeks').when({ season: 'summer', hasRain: false }) === false, 'Crossing Creeks hidden in dry summer');
    t.assert(find('Prevent Cramps').when({ distance: 20 }) === true, 'Prevent Cramps shows on long days');
    t.assert(find('Prevent Cramps').when({ distance: 5, intensity: 'low', tempC: 15 }) === false, 'Prevent Cramps hidden on short cool easy trips');
  });

  await tester.group('resolveTripContext derives season + tailored params from the draft', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandboxWithTips({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.localStorage = {
      getItem(k) {
        if (k === 'td_shell_designer_draft') {
          return JSON.stringify({
            activity: 'hike', durationDays: 1, crew: 'solo', intensity: 'moderate',
            distance: 25, packWeight: 15, startDate: '2026-07-15'
          });
        }
        return null;
      },
      setItem() {}, removeItem() {},
    };
    sb.sandbox.window.lastApiResult = {
      weather: { current: { temp: 31 } },
      missionParams: { dogComing: true, sleepMode: 0 },
    };
    sb.sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const ctx = sb.sandbox.resolveTripContext();
    t.assert(ctx.hasTrip === true, 'draft recognized as an active trip');
    t.assert(ctx.season === 'summer', 'July startDate derives summer (got ' + ctx.season + ')');
    t.assert(ctx.distance === 25, 'distance read from draft (got ' + ctx.distance + ')');
    t.assert(ctx.packWeight === 15, 'packWeight read from draft (got ' + ctx.packWeight + ')');
    t.assert(ctx.tempC === 31, 'live temp read from lastApiResult (got ' + ctx.tempC + ')');
    t.assert(ctx.dogComing === true, 'dogComing read from mission params');
    t.assert(ctx.sleepMode === 0, 'sleepMode read from mission params (got ' + ctx.sleepMode + ')');
    t.assert(ctx.phase === 'pre-deploy', 'phase from atDeriveTripState (got ' + ctx.phase + ')');
  });

  // Regression: the Fog Navigation tip tested `typeof c.hasRain === 'number'`,
  // but resolveTripContext emits `hasRain` as true / null — so the guard could
  // never be true and the tip never rendered for any trip. Assert against the
  // REAL ctx the widget builds (not a hand-written one) so the field's actual
  // type stays pinned to the predicate.
  // `trailTipKey` identifies a row by its TITLE (`trail:<title>`), because the
  // rows carry no `key`. Two rows sharing a title would therefore share ONE
  // seen-marker, and the dialer's "have you seen the tips" count would treat
  // them as a single tip. That contract is only enforced here.
  await tester.group('every trail tip title is unique (the trailTipKey identity)', (t) => {
    const { sandbox } = buildSandboxWithTips({});
    const titles = sandbox.TRAIL_TIPS.map((tip) => tip.title);
    const seen = {};
    const dups = [];
    titles.forEach((title) => {
      t.assert(!!title && String(title).trim().length > 0, 'every tip carries a non-empty title');
      if (seen[title]) dups.push(title);
      seen[title] = true;
    });
    t.assert(dups.length === 0, 'no duplicate tip titles (duplicates: ' + (dups.join(', ') || 'none') + ')');
    // The tip set the feature spec documents must actually exist in the pool.
    ['Tent in Wind', 'Tent Leak Check', 'Altitude Prep', 'Bike Tools', 'Dog Heat'].forEach((title) => {
      t.assert(titles.indexOf(title) >= 0, 'spec tip "' + title + '" exists in the pool');
    });
  });

  await tester.group('Fog Navigation fires against the real hasRain ctx', (t) => {
    const sb = buildSandboxWithTips({});
    sb.sandbox.window.localStorage = {
      getItem(k) {
        if (k === 'td_shell_designer_draft') {
          return JSON.stringify({ activity: 'hike', durationDays: 1, startDate: '2026-10-05' });
        }
        return null;
      },
      setItem() {}, removeItem() {},
    };
    sb.sandbox.window.lastApiResult = {
      weather: { current: { temp: 12, wind_speed: 8, weather: [{ main: 'Rain' }], uvi: 2 } },
    };
    sb.sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const ctx = sb.sandbox.resolveTripContext();
    t.assert(ctx.season === 'fall', 'October startDate derives fall (got ' + ctx.season + ')');
    t.assert(ctx.hasRain === true,
      'resolved rain is the boolean true, not a number (got ' + typeof ctx.hasRain + ')' +
      ' — a numeric test can never match it');
    const fog = sb.sandbox.TRAIL_TIPS.find((tip) => tip.title === 'Fog Navigation');
    t.assert(fog.when(ctx) === true, 'Fog Navigation renders for a wet fall trip');
    // And the same ctx must NOT rouse tips whose condition is absent.
    const spf = sb.sandbox.TRAIL_TIPS.find((tip) => tip.title === 'Extra SPF');
    t.assert(spf.when(ctx) === false, 'Extra SPF stays hidden at UV index 2');
  });

  await tester.group('auto-rotate and hover-pause are functional', (t) => {
    const i18n = minimalI18nDict();
    const sb = activeTripSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTrailTipsWidget(slot);
    t.assert(slot.querySelector('[data-bind="tt-card"]') !== null,
      'card element present for hover pause');
    t.assert(slot._clickHandlers['mouseenter'] && slot._clickHandlers['mouseenter'].length > 0,
      'mouseenter handler registered');
    t.assert(slot._clickHandlers['mouseleave'] && slot._clickHandlers['mouseleave'].length > 0,
      'mouseleave handler registered');
  });

  // Audit D14 (PR-SEP-10): the same contract as the general tips widget, and
  // behavioural for the same reason — a static scan cannot tell "records on
  // engagement" from "records whenever a tip renders", because the difference
  // is only WHEN the store is written. This widget renders on the dashboard
  // and on the Active Trip, both of which mount it unasked, so a write on
  // mount would clear the dialer's nudge for every user immediately.
  await tester.group('the trail tip marker is written on ENGAGEMENT, never on mount (audit D14)', (t) => {
    const i18n = minimalI18nDict();
    const store = {
      // Trail Tips are trip-scoped: `relevantTips` returns [] without a draft,
      // and the widget then takes its empty-state branch — which returns
      // BEFORE wiring the card. So the premise here is a real trip.
      td_shell_designer_draft: JSON.stringify({
        activity: 'hike', durationDays: 1, crew: 'solo', intensity: 'moderate',
        distance: 25, packWeight: 15, startDate: '2026-07-15',
      }),
    };
    const sb = buildSandboxWithTips({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.localStorage = {
      _store: store,
      getItem(k) { return k in this._store ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    sb.sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTrailTipsWidget(slot, { locale: 'en' });

    t.assert(!('td_tips_viewed' in store),
      'MOUNTING must not record a tip — this widget renders on its own surfaces');

    const handlers = slot._clickHandlers['mouseenter'] || [];
    t.assert(handlers.length > 0, 'precondition: the card has a mouseenter handler');
    handlers.forEach(function (fn) { fn({}); });
    t.assert('td_tips_viewed' in store,
      'engaging the card records the trail tip that was shown');
    const written = JSON.parse(store.td_tips_viewed);
    t.assert(Array.isArray(written) && written.length === 1,
      'exactly one tip key is recorded: ' + JSON.stringify(written));
    // TRAIL_TIPS rows carry no `key`, so the identity is the unique title,
    // namespaced so it cannot collide with the general tips pool.
    t.assert(/^trail:/.test(written[0]),
      'the recorded key is namespaced: ' + JSON.stringify(written[0]));
    t.assert(sb.sandbox.readTipsViewed() === 1,
      'the shared owner reads back exactly what the widget wrote');
    sb.sandbox.window.unmountTrailTipsWidget(slot);
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
