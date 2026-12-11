/**
 * CelestialOutlookWidget.tests.js — tests for CelestialOutlookWidget.mjs
 */
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const mjsSrc = fs.readFileSync(path.join(__dirname, 'CelestialOutlookWidget.mjs'), 'utf8');

function stripEsm(src) {
  return src.replace(/^(import|export)\s.*$/gm, '');
}

function buildMockSlot() {
  var _innerHTML = '';
  // Stable list-container mock: the mount keeps a reference to it (delegated
  // next-up row wiring is bound to `listEl`, which survives rotation rebuilds),
  // so repeated querySelector calls must return the SAME node and it must
  // record its listeners for the tap-through assertions.
  var listListeners = {};
  var listEl = {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); },
    setAttribute() {},
    addEventListener(type, fn) { listListeners[type] = fn; },
    removeEventListener(type) { delete listListeners[type]; },
    __listeners: listListeners,
    querySelectorAll() { return []; }
  };
  return {
    _innerHTML: _innerHTML,
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) { _innerHTML = String(v); },
    querySelector(sel) {
      if (sel === '#ne-list' || sel === '[data-bind="ne-list"]') {
        return listEl;
      }
      if (sel === '#ne-count' || sel === '#ne-empty') {
        return { textContent: '' };
      }
      if (sel.startsWith('[data-bind="')) {
        // Used for the mini-preview visual (setAttribute data-mode) and
        // other data-bound nodes touched during the async render path.
        return { textContent: '', setAttribute() {} };
      }
      return null;
    },
    // Mount now updates all matching binds (hero count badge + first-event
    // name in both mini-preview and hero) via querySelectorAll. Without
    // this, the mount crashes on the mock slot (pre-existing).
    querySelectorAll(sel) {
      if (sel === '[data-bind="ne-count"]' || sel === '[data-bind="ne-first-event"]') {
        return [{ textContent: '' }];
      }
      if (sel === '.ne-card') {
        return [];
      }
      return [];
    }
  };
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const localStorageMock = (opts.overrides && opts.overrides.localStorageMock) || { getItem() { return null; }, setItem() {}, removeItem() {} };

  const win = {
    localStorage: localStorageMock,
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
    // The widget template is built at module-eval time via BaseWidget
    // (header/container), so the sandbox must provide a stub — without
    // it the module throws 'Cannot read properties of undefined' on load.
    BaseWidget: {
      header: function (emoji, title, meta, opts) {
        opts = opts || {};
        var titleId = opts.titleId ? ' id="' + opts.titleId + '"' : '';
        return '<div class="w-h"><span class="w-emoji">' + emoji + '</span><span class="w-title"' + titleId + '>' + title + '</span></div>';
      },
      container: function (body, extraClass) {
        return '<div class="widget ' + (extraClass || '') + '">' + body + '</div>';
      },
      create: function () { return ''; }
    },
    WidgetRegistry: {
      register() {},
      setProfile() {},
      mountProfile() {},
      mountSlots() {},
      get() { return null; },
      hasMeta() { return false; }
    }
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: { addEventListener() {} },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

function minimalI18nDict() {
  return {
    'dashboard.widget.celestialOutlook.title': { en: "Celestial Outlook", es: "Perspectiva Celeste" },
  };
}

async function runTests() {
  var passed = 0;
  var failed = 0;
  var failures = [];

  function assert(condition, message) {
    if (condition) {
      passed++;
    } else {
      failed++;
      failures.push(message);
    }
  }

  // Static source check
  assert(!/^\s*import\s+/m.test(mjsSrc), 'CelestialOutlookWidget.mjs has NO `import ...;` statements');
  assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc), 'CelestialOutlookWidget.mjs has NO `export ...` statements');
  assert(/window\.mountCelestialOutlookWidget\s*=/.test(mjsSrc), 'mount function attached to window.mountCelestialOutlookWidget');
  assert(/window\.unmountCelestialOutlookWidget\s*=/.test(mjsSrc), 'unmount function attached to window.unmountCelestialOutlookWidget');
  assert(/window\.globalRegenerateCelestialOutlook\s*=/.test(mjsSrc), 'regenerate hook attached to window.globalRegenerateCelestialOutlook');

  // New behavior: category registry + filter keys + moon phase computation
  assert(/CATEGORY_PRIORITY\s*=/.test(mjsSrc), 'category priority registry exists');
  assert(/ne_cat_/.test(mjsSrc), 'widget reads ne_cat_* localStorage visibility keys');
  assert(/function isCategoryEnabled/.test(mjsSrc), 'isCategoryEnabled filter helper exists');
  assert(/function getMoonEvents/.test(mjsSrc), 'moon-phase event generator exists');
  assert(/data-mode/.test(mjsSrc), 'event animation is tied to the leading event via data-mode');
  assert(/ne-mini-visual/.test(mjsSrc), 'mini preview has an event-aware 2D visual');
  assert(/data-bind="ne-mini-visual"/.test(mjsSrc), 'mini visual is updated from the leading event');
  assert(!/ne-mini-ico/.test(mjsSrc), 'mini preview no longer uses the generic telescope tile');
  assert(!/ne-stars-drift|repeating-linear-gradient/.test(mjsSrc), 'mini/hero preview has no random starfield or grid texture');
  assert(/prefers-reduced-motion:reduce/.test(mjsSrc), 'mini visual respects reduced motion');
  assert(/aria-live="polite"/.test(mjsSrc), 'event list uses a polite live region');
  assert(/aria-busy="true"/.test(mjsSrc), 'event list starts in a busy loading state');
  // Showcase format (2026-08 user request): the card shows ONLY the next
  // MAIN event on a cinematic night-sky stage + ONE "Next up" row for the next
  // event in importance order (user report 2026-12-11: the row named whichever
  // event came next in time, so a routine flyby outranked a shower days out).
  // No 3-card list, no count badge.
  assert(!/ne-hero-count/.test(mjsSrc), 'expanded hero has no events-ahead count badge');
  assert(!/ne-card-main|ne-card-featured/.test(mjsSrc), 'no 3-card list markup remains (buildEventCard removed)');
  assert(!/function buildEventCard/.test(mjsSrc), '3-card list builder removed');
  assert(/ne-hero-stars/.test(mjsSrc), 'hero stage has a starfield layer');
  assert(/ne-mini-when/.test(mjsSrc), 'mini preview carries the main event when line');
  assert(/data-bind="ne-next-up"/.test(mjsSrc), 'next-up row is rendered as the single list item');
  // Tap-through contract (2026-09): the tappable event surfaces are real
  // keyboard targets and hand the panel `props.event`.
  assert(/class="ne-hero"[^>]*role="button"[^>]*tabindex="0"/.test(mjsSrc),
    'hero is a keyboard focus target');
  assert(/class="ne-next"[^>]*role="button"[^>]*tabindex="0"/.test(mjsSrc),
    'next-up row is a keyboard focus target');
  assert(/function _neOpenCelestialEventDetail/.test(mjsSrc) &&
    /mountPanel\('celestial', \{ event: payload \}\)/.test(mjsSrc),
    'tapped events open their Celestial detail through the right inspector');
  assert(/function _neEventPayload/.test(mjsSrc) &&
    /date: _parseTime\(sunrise\)/.test(mjsSrc) && /date: evDate/.test(mjsSrc),
    'events carry a resolved date so the detail shows the right night');
  assert(/widget\.celestialOutlook\.mainEvent/.test(mjsSrc), 'hero tag uses the next-main-event i18n key');
  assert(/widget\.celestialOutlook\.nextUp/.test(mjsSrc), 'next-up kicker uses the i18n key');
  assert(/EVENT_LOOKAHEAD_DAYS\s*=\s*180/.test(mjsSrc), 'widget uses a 180-day planning horizon');
  assert(/Significance first/.test(mjsSrc), 'event ranking is significance-first');
  assert(/'widget\.celestialOutlook\.newMoon'/.test(mjsSrc), 'New Moon label uses i18n key');
  assert(/'widget\.celestialOutlook\.fullMoon'/.test(mjsSrc), 'Full Moon label uses i18n key');
  assert(/phase = \(phase \+ 0\.5\) % 1/.test(mjsSrc), 'moon cycle normalizes the known full-moon reference to the canonical phase scale');
  assert(/formatTime[\s\S]+?return \(h < 10 \? '0' : ''\) \+ h/.test(mjsSrc), 'Celestial Outlook uses 24-hour time formatting');

  // Regression (2026-09 audit): the config panel offered a "Satellites" toggle
  // that did nothing — no producer ever emitted a `satellite` event, so flipping
  // it changed nothing and `satellite` was missing from CATEGORY_PRIORITY.
  assert(/satellite:\s*45/.test(mjsSrc), 'satellite has a ranking priority in CATEGORY_PRIORITY');
  assert(/isCategoryEnabled\('satellite'\)/.test(mjsSrc),
    'the Starlink fetch is gated on the Satellites category (no expensive sweep when off)');
  assert(/window\.StarlinkDataService[\s\S]{0,120}?getStarlinkData/.test(mjsSrc),
    'Starlink data comes from the canonical StarlinkDataService, not hardcoded values');
  assert(/type: 'satellite'/.test(mjsSrc), 'the widget emits satellite events');
  assert(/'widget\.celestialOutlook\.starlinkPassDetail'/.test(mjsSrc),
    'pass rows reuse the existing localized pass detail key');
  assert(/'widget\.celestialOutlook\.starlinkReentryDetail'/.test(mjsSrc),
    're-entry rows reuse the existing localized re-entry detail key');
  assert(/spi < slPasses\.length && spi < 3/.test(mjsSrc) && /sri < slReEntries\.length && sri < 2/.test(mjsSrc),
    'pass/re-entry counts are capped so the card stays calm');
  assert(/ev\.type === 'satellite'\) typeEmoji = ev\.reEntry \? '🔥' : '📡'/.test(mjsSrc),
    'satellite events get a re-entry-aware emoji, distinct from the tracked-satellite glyph');

  // Regression (2026-08): every widget re-mount (dashboard render/arrange,
  // config toggles) used to re-fire getCurrentWeather + getAstroEventsData.
  // A module-level fresh-window guard now renders rapid re-mounts from the
  // last REAL fetch instead of re-firing the RPCs. The window is aligned to
  // the AppCache TTLs (6h weather / 12h astro) so a remount serves the cache
  // exactly as long as the shared cache would — the original 5-minute window
  // expired between dashboard re-mounts and re-fired both RPCs (the exact
  // dev-log pattern: repeated MISS cachedRpc lines for AppCache-valid data).
  assert(/FRESH_WINDOW_MS\s*=\s*5\s*\*\s*60\s*\*\s*1000/.test(mjsSrc), 'fresh-window guard has a 5-min legacy fallback window');
  assert(/WEATHER_TTL_S\s*=\s*_policyTtls\.weather/.test(mjsSrc) && /ASTRO_TTL_S\s*=\s*_policyTtls\.astro/.test(mjsSrc),
    'fresh window TTLs derive from the cachedRpc policy registry (single source of truth)');
  assert(/getCachePolicies/.test(mjsSrc), 'widget reads the cachedRpc policy registry for TTLs');
  assert(/function _readCacheSnapshot/.test(mjsSrc) && /window\.AppCache\.get\(/.test(mjsSrc),
    'mount consults AppCache directly so warm-cache remounts render without invoking cachedRpc');
  assert(/function _locationKey/.test(mjsSrc), 'fresh-window guard keys the snapshot by lat/lon');
  assert(/_recent = \{ locKey: null, weather: null, astro: null, fetchedAt: 0 \}/.test(mjsSrc), 'module-level snapshot starts empty');
  assert(/if \(!fresh\)/.test(mjsSrc), 'weather/astro RPCs only fire when the snapshot is not fresh');
  assert(/weatherTtl: WEATHER_TTL_S, astroTtl: ASTRO_TTL_S/.test(mjsSrc), 'snapshot stores the TTLs it was fetched under');
  assert(/SNAPSHOT_KEY/.test(mjsSrc) && /sessionStorage/.test(mjsSrc),
    'snapshot persists to sessionStorage so a reload within the window does not re-fire');
  assert(/var _inflight = null/.test(mjsSrc) && /_inflight\.locKey === fetchLocKey/.test(mjsSrc),
    'concurrent mounts share one in-flight fetch instead of double-firing');

  // Regression (2026-08 boot anti-flicker): boot re-arranges the dashboard
  // grid several times in the first seconds (shell mount, async server-prefs
  // restore → globalApplyPlugins → arrange, favourites preload), and every
  // arrange used to wipe + re-render this widget even though the snapshot
  // guard already prevented re-fetching. A slot marker now lets a re-mount
  // of an already-fresh same-location widget skip the DOM rebuild entirely.
  assert(/data-ne-mounted/.test(mjsSrc), 'boot anti-flicker marker attribute exists');
  assert(/if \(!props\.force && _snapshotFresh/.test(mjsSrc),
    're-mount skip requires a fresh snapshot + same location and is bypassed by force');
  assert(/force: true/.test(mjsSrc), 'config regenerate passes force to always re-render');
  assert(/_neClearMounted\(slotEl\);/.test(mjsSrc), 'unmount clears the marker so the next mount re-renders');

  // Regression (user request 2026-09): main + "Next up" must rotate TOGETHER
  // on ONE slow timer — a second legacy timer used to fight the main one over
  // the same hero stage (random pacing), and the next-up row never moved.
  assert(!/__ne_rotate/.test(mjsSrc), 'the duplicate hero-rotation timer is gone');
  assert(!/\)\s*,\s*5000\)/.test(mjsSrc), 'no 5s rotation interval remains');
  assert(/,\s*18000\)/.test(mjsSrc), 'single rotation timer ticks every 18 seconds (slow enough to read each event)');
  assert(/_neRenderNextUpRow/.test(mjsSrc), 'shared next-up row builder exists for the rotation');
  assert(/rotNext = rotEvents\[\(slotEl\._neRotationIndex \+ 1\) % rotEvents\.length\]/.test(mjsSrc),
    'next-up advances in lock-step with the main event on the same tick');
  assert(/rotList\.innerHTML = _neRenderNextUpRow\(rotNext\);/.test(mjsSrc),
    'rotation rebuilds the next-up row with the following event');

  // Behavioral regression (2026-08): the fresh-window guard must actually
  // suppress re-fetching, not just exist. First mount fires both RPCs; a
  // rapid same-location re-mount renders from the snapshot (0 new RPCs);
  // a location change invalidates the snapshot and re-fires both RPCs.
  {
    var homeLoc = { lat: 40.41, lon: -3.70, name: 'Madrid' };
    let rpcCalls = 0;
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    sb.sandbox.window.appDataStore = {
      getHomeLocation: function () { return homeLoc; }
    };
    sb.sandbox.window.API = { rpc: function () {} };
    sb.sandbox.window.cachedRpc = function (method) {
      rpcCalls++;
      if (method === 'getCurrentWeather') {
        return Promise.resolve({ sunrise: '2026-08-06T05:30:00Z', sunset: '2026-08-06T19:45:00Z' });
      }
      return Promise.resolve({ events: [] });
    };
    sb.sandbox.window.cachedRpc.getCachePolicies = function () {
      return {
        getCurrentWeather: { ttl: 21600 },
        getAstroEventsData: { ttl: 43200 }
      };
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    function tick() { return new Promise(function (res) { setTimeout(res, 5); }); }

    sb.sandbox.window.mountCelestialOutlookWidget(buildMockSlot());
    await tick();
    assert(rpcCalls === 2,
      'first mount fires getCurrentWeather + getAstroEventsData (got ' + rpcCalls + ' calls)');

    // Rapid re-mount at the same location — must render from the snapshot.
    sb.sandbox.window.mountCelestialOutlookWidget(buildMockSlot());
    await tick();
    assert(rpcCalls === 2,
      'rapid same-location re-mount does not re-fire RPCs (still ' + rpcCalls + ' calls)');

    // Location change — the snapshot is keyed by lat/lon, so this re-fires.
    homeLoc = { lat: 51.50, lon: -0.12, name: 'London' };
    sb.sandbox.window.mountCelestialOutlookWidget(buildMockSlot());
    await tick();
    assert(rpcCalls === 4,
      'location change invalidates the snapshot and re-fires both RPCs (got ' + rpcCalls + ' calls)');
  }

  // Behavioral regression (2026-08): a page RELOAD resets module state, but
  // the snapshot persisted in sessionStorage must still suppress re-firing
  // within the fresh window — every reload used to fire both RPCs again
  // (this is exactly what the dev-server cache logs showed: repeated
  // HIT AppCache + MISS cachedRpc pairs from CelestialOutlookWidget).
  {
    const sessionStore = {
      _v: {},
      getItem(k) { return this._v[k] != null ? this._v[k] : null; },
      setItem(k, v) { this._v[k] = String(v); },
      removeItem(k) { delete this._v[k]; }
    };
    let rpcCalls = 0;
    function buildReloadWindow() {
      const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
      sb.sandbox.window.sessionStorage = sessionStore;
      sb.sandbox.window.appDataStore = {
        getHomeLocation: function () { return { lat: 40.41, lon: -3.70, name: 'Madrid' }; }
      };
      sb.sandbox.window.API = { rpc: function () {} };
      sb.sandbox.window.cachedRpc = function (method) {
        rpcCalls++;
        if (method === 'getCurrentWeather') {
          return Promise.resolve({ sunrise: '2026-08-06T05:30:00Z', sunset: '2026-08-06T19:45:00Z' });
        }
        return Promise.resolve({ events: [] });
      };
      sb.sandbox.window.cachedRpc.getCachePolicies = function () {
        return {
          getCurrentWeather: { ttl: 21600 },
          getAstroEventsData: { ttl: 43200 }
        };
      };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      return sb.sandbox.window;
    }
    function tick() { return new Promise(function (res) { setTimeout(res, 5); }); }

    // First page load — real fetch, snapshot persisted to sessionStorage.
    const win1 = buildReloadWindow();
    win1.mountCelestialOutlookWidget(buildMockSlot());
    await tick();
    assert(rpcCalls === 2,
      'first load fires both RPCs and persists the snapshot (got ' + rpcCalls + ' calls)');

    // "Reload" — a brand-new module instance (module state reset) sharing
    // the same tab's sessionStorage. Must render from the snapshot: 0 RPCs.
    const win2 = buildReloadWindow();
    win2.mountCelestialOutlookWidget(buildMockSlot());
    await tick();
    assert(rpcCalls === 2,
      'reload within the fresh window re-renders from the sessionStorage snapshot (still ' + rpcCalls + ' calls)');
  }

  // Behavioral regression (2026-08): even with NO sessionStorage snapshot
  // and NO module state (fresh page, first mount), a WARM AppCache (both
  // payloads still within TTL) must render without invoking cachedRpc at
  // all — this is the dev-log pattern the TTL-aligned guard eliminates
  // (repeated MISS cachedRpc lines for data that AppCache was still serving).
  {
    let rpcCalls = 0;
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    sb.sandbox.window.appDataStore = {
      getHomeLocation: function () { return { lat: 40.41, lon: -3.70, name: 'Madrid' }; }
    };
    sb.sandbox.window.AppCache = {
      get: function (method) {
        if (method === 'getCurrentWeather') {
          return { sunrise: '2026-08-06T05:30:00Z', sunset: '2026-08-06T19:45:00Z' };
        }
        return { events: [] };
      }
    };
    sb.sandbox.window.API = { rpc: function () {} };
    sb.sandbox.window.cachedRpc = function () {
      rpcCalls++;
      return Promise.resolve(null);
    };
    sb.sandbox.window.cachedRpc.getCachePolicies = function () {
      return {
        getCurrentWeather: { ttl: 21600 },
        getAstroEventsData: { ttl: 43200 }
      };
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    function tick() { return new Promise(function (res) { setTimeout(res, 5); }); }

    sb.sandbox.window.mountCelestialOutlookWidget(buildMockSlot());
    await tick();
    assert(rpcCalls === 0,
      'warm AppCache renders from cache with zero cachedRpc invocations (got ' + rpcCalls + ' calls)');

    // Second mount, same session — still zero (cache path holds).
    sb.sandbox.window.mountCelestialOutlookWidget(buildMockSlot());
    await tick();
    assert(rpcCalls === 0,
      'repeated mounts with a warm AppCache stay at zero RPC invocations (got ' + rpcCalls + ' calls)');
  }

  // Mount renders widget markup
  {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialOutlookWidget(slot);
    assert(slot.innerHTML.includes('ne-widget-title'), 'slot innerHTML contains widget title');
    assert(slot.innerHTML.includes('Celestial Outlook'), 'title text rendered');
    assert(slot.innerHTML.includes('ne-list'), 'event list container exists');
    assert(slot.innerHTML.includes('aria-live="polite"'), 'event list live region is rendered');
    assert(slot.innerHTML.includes('ne-hero-stars'), 'hero starfield layer is rendered');
    assert(slot.innerHTML.indexOf('ne-hero-count') === -1, 'hero count badge is not rendered');
    assert(slot.innerHTML.includes('ne-mini-visual'), 'event-aware mini visual is rendered');
    assert(slot.innerHTML.includes('ne-mini-when'), 'mini preview when line is rendered');
    assert(/setAttribute\(['\"]aria-busy['\"],\s*['\"]false['\"]\)/.test(mjsSrc), 'event list clears its busy state after loading');
  }

  // Boot anti-flicker regression (2026-08): re-mounting the SAME slot while
  // the snapshot is still fresh must NOT wipe + rebuild the widget (the boot
  // arrange cascade used to do this 3-4 times, flashing the loading state).
  // Only a changed location, an expired snapshot, an explicit force, or a
  // prior unmount should trigger a real re-render.
  {
    var homeLoc = { lat: 40.41, lon: -3.70, name: 'Madrid' };
    let rpcCalls = 0;
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    sb.sandbox.window.appDataStore = {
      getHomeLocation: function () { return homeLoc; }
    };
    sb.sandbox.window.API = { rpc: function () {} };
    sb.sandbox.window.cachedRpc = function (method) {
      rpcCalls++;
      if (method === 'getCurrentWeather') {
        return Promise.resolve({ sunrise: '2026-08-06T05:30:00Z', sunset: '2026-08-06T19:45:00Z' });
      }
      return Promise.resolve({ events: [] });
    };
    sb.sandbox.window.cachedRpc.getCachePolicies = function () {
      return {
        getCurrentWeather: { ttl: 21600 },
        getAstroEventsData: { ttl: 43200 }
      };
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // buildMockSlot has no attribute support; extend it so the marker
    // lifecycle (setAttribute/getAttribute/removeAttribute) is exercised.
    function buildAttrSlot() {
      var base = buildMockSlot();
      base._attrs = {};
      base.getAttribute = function (k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; };
      base.setAttribute = function (k, v) { this._attrs[k] = String(v); };
      base.removeAttribute = function (k) { delete this._attrs[k]; };
      return base;
    }
    function tick() { return new Promise(function (res) { setTimeout(res, 5); }); }

    const slot = buildAttrSlot();
    sb.sandbox.window.mountCelestialOutlookWidget(slot);
    await tick();
    assert(rpcCalls === 2, 'first mount fires both RPCs (got ' + rpcCalls + ' calls)');
    assert(slot.getAttribute('data-ne-mounted') === '40.41,-3.7:en',
      'first full render marks the slot with location + locale (got ' + slot.getAttribute('data-ne-mounted') + ')');
    assert(slot.innerHTML.length > 0, 'first mount rendered content');

    // Re-mount the SAME slot while the snapshot is fresh — must skip.
    slot.innerHTML = slot.innerHTML + '<!--sentinel-->';
    sb.sandbox.window.mountCelestialOutlookWidget(slot);
    await tick();
    assert(rpcCalls === 2, 'same-slot fresh re-mount fires no RPCs (got ' + rpcCalls + ' calls)');
    assert(slot.innerHTML.indexOf('<!--sentinel-->') !== -1,
      'same-slot fresh re-mount keeps the existing DOM (no wipe/re-render)');

    // Locale change — the marker is keyed by location + locale, so a
    // language switch must re-render (never serve stale-language strings).
    sb.sandbox.window.mountCelestialOutlookWidget(slot, { locale: 'es' });
    await tick();
    assert(rpcCalls === 2, 'locale-change re-mount still renders from the fresh snapshot (got ' + rpcCalls + ' calls)');
    assert(slot.innerHTML.indexOf('<!--sentinel-->') === -1,
      'locale change rebuilds the widget DOM');
    assert(slot.getAttribute('data-ne-mounted') === '40.41,-3.7:es',
      're-render re-marks the slot with the new locale');

    // Explicit force (config/category toggle) — must re-render.
    slot.innerHTML = slot.innerHTML + '<!--sentinel-->';
    sb.sandbox.window.mountCelestialOutlookWidget(slot, { force: true });
    await tick();
    assert(rpcCalls === 2, 'forced re-mount still renders from the fresh snapshot (got ' + rpcCalls + ' calls)');
    assert(slot.innerHTML.indexOf('<!--sentinel-->') === -1,
      'forced re-mount rebuilds the widget DOM');

    // Unmount clears the marker so the next mount of the same slot renders.
    sb.sandbox.window.unmountCelestialOutlookWidget(slot);
    assert(slot.getAttribute('data-ne-mounted') === null, 'unmount clears the mount marker');
    assert(slot.innerHTML === '', 'unmount clears the slot');
    sb.sandbox.window.mountCelestialOutlookWidget(slot);
    await tick();
    assert(slot.innerHTML.length > 0, 'mount after unmount re-renders the widget');
  }

  // Unmount clears the slot
  {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialOutlookWidget(slot);
    sb.sandbox.window.unmountCelestialOutlookWidget(slot);
    assert(slot.innerHTML === '', 'slot innerHTML cleared after unmount');
  }

  // WidgetRegistry.register called
  assert(/WidgetRegistry\.register\('CelestialOutlook'/.test(mjsSrc), 'WidgetRegistry.register called with CelestialOutlook');

  // Regression (2026-08): getSeasonInfo used to bump the next season a FULL
  // YEAR ahead unconditionally, so on Aug 4 the widget showed
  // "Autumn Equinox · In 415 days" instead of the ~49-day in-year date.
  // The year rollover must only happen when no season remains in the year.
  {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const gsi = sb.sandbox.getSeasonInfo;
    assert(typeof gsi === 'function', 'getSeasonInfo is reachable from the module scope');
    if (typeof gsi === 'function') {
      const base = new Date(2026, 7, 4); // Aug 4, 2026
      const r = gsi(base);
      assert(r && r.next && r.next.date, 'getSeasonInfo returns a next-season date');
      const days = Math.ceil((r.next.date.getTime() - base.getTime()) / 86400000);
      assert(days > 0 && days <= 180,
        'next season is inside the 180-day horizon (was 415 pre-fix), got ' + days + ' days');
      // Late-year check: Dec 26 must roll to next spring (year-bump path).
      const late = gsi(new Date(2026, 11, 26));
      assert(late.next && late.next.date.getFullYear() === 2027,
        'after the last season of the year, next rolls to next year\'s spring');
    }
  }

  // Mount respects disabled categories via localStorage (ne_cat_moon=false)
  {
    const localStorageMock = {
      getItem: (k) => (k === 'ne_cat_moon' ? 'false' : null),
      setItem() {}, removeItem() {}
    };
    const sb = buildSandbox({ overrides: { localStorageMock, i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountCelestialOutlookWidget(slot);
    assert(true, 'mount does not crash when a category is disabled via localStorage');
  }

  // Date/time labels (user request 2026-09): every event carries a friendly
  // "when" label ("Today · 05:32", "Sep 12 · 22:00") and the hero / mini /
  // next-up bind sites prefer it over the bare time / "In X days" text.
  {
    assert(/function _fmtWhen\(dateOrIso, opts\)/.test(mjsSrc),
      '_fmtWhen helper exists for friendly date+time labels');
    assert(/when: _fmtWhen\(sunrise, \{ withTime: true \}\)/.test(mjsSrc) &&
      /when: _fmtWhen\(sunset, \{ withTime: true \}\)/.test(mjsSrc),
      'sun/golden events carry a when label with the clock time');
    assert(/when: _fmtWhen\(ev\.date, \{ withTime: true \}\)/.test(mjsSrc),
      'astro events carry a when label with the clock time');
    assert(/when: _fmtWhen\(season\.next\.date, \{ withTime: false \}\)/.test(mjsSrc) &&
      /when: _fmtWhen\(me\.date, \{ withTime: false \}\)/.test(mjsSrc),
      'season/moon events carry a date-only when label');
    assert(/mainEvent\.when \|\| mainEvent\.bestTime \|\| mainEvent\.desc/.test(mjsSrc),
      'hero when-line prefers the date+time when label');
    assert(/nextUp\.when \|\| nextUp\.desc/.test(mjsSrc),
      'next-up row shows the date+time when label');
  }

  // User request 2026-09: the weather provider hands sun times as bare
  // "HH:MM" clock strings ("19:45"), which `new Date('19:45')` cannot
  // parse — so the hero + golden-hour windows showed "–". The formatters
  // must parse bare clock strings as well as full ISO datetimes.
  {
    assert(/function _parseTime\(value, anchor\)/.test(mjsSrc),
      '_parseTime helper exists for ISO + bare HH:MM clock strings');
    assert(/\^\\d\{1,2\}:\\d\{2\}\(:\\d\{2\}\)\?\$/.test(mjsSrc),
      '_parseTime recognizes bare HH:MM(:SS) clock strings');
    assert(/function _fmtShortTime\(value\)/.test(mjsSrc) &&
      /var d = _parseTime\(value\);/.test(mjsSrc),
      '_fmtShortTime delegates to _parseTime so HH:MM strings format');
    assert(/function formatTime\(isoStr\)/.test(mjsSrc) &&
      /_parseTime\(isoStr\)/.test(mjsSrc),
      'formatTime delegates to _parseTime so HH:MM strings format');
    assert(!/\) \* 1000 \* 60 \* 60 \* 24\).*sunset/.test(mjsSrc) &&
      /ghMorningStart = _fmtShortTime\(sd\);/.test(mjsSrc) &&
      /ghEveningEnd = _fmtShortTime\(ed\);/.test(mjsSrc),
      'golden-hour windows parse sun times via _parseTime (no raw new Date)');
  }

  // Behavioral regression (2026-09): clicking the card BODY opens the
  // Celestial Outlook inspector panel on the right. This used to open the
  // dedicated CelestialOutlook full widget, which was retired — the resolver must no
  // longer be used for this card.
  {
    var homeLoc2 = { lat: 40.41, lon: -3.70, name: 'Madrid' };
    let opened = null;
    let fullPanelOpened = null;
    var inspectorCalls = [];
    const sb2 = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    sb2.sandbox.window.appDataStore = {
      getHomeLocation: function () { return homeLoc2; }
    };
    sb2.sandbox.window.API = { rpc: function () {} };
    sb2.sandbox.window.cachedRpc = function (method) {
      if (method === 'getCurrentWeather') {
        return Promise.resolve({ sunrise: '2026-08-06T05:30:00Z', sunset: '2026-08-06T19:45:00Z' });
      }
      return Promise.resolve({ events: [] });
    };
    sb2.sandbox.window.cachedRpc.getCachePolicies = function () {
      return { getCurrentWeather: { ttl: 21600 }, getAstroEventsData: { ttl: 43200 } };
    };
    sb2.sandbox.window.globalShowPanel = function (id, props) {
      opened = { id: id, props: props || {} };
      return true;
    };
    sb2.sandbox.window.globalOpenWidgetFullPanel = function (name) {
      fullPanelOpened = name;
      return true;
    };
    // Canonical seam: the right inspector. The widget prefers it (it mounts
    // the panel AND opens the sheet) and only falls back to globalShowPanel.
    sb2.sandbox.window.globalRightInspector = {
      getPanel: function (id) { return id === 'celestial' ? { mount: function () {} } : null; },
      mountPanel: function (id, props) {
        inspectorCalls.push({ id: id, props: props || {} });
        return true;
      }
    };
    // Rotation timer stub — the module guards on typeof window.setInterval
    // being a function; a fake id keeps the interval from ever firing.
    sb2.sandbox.window.setInterval = function () { return 0; };
    sb2.sandbox.window.clearInterval = function () {};
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);

    function tick2() { return new Promise(function (res) { setTimeout(res, 5); }); }

    // Slot mock with a hero element that records its listeners (the hero
    // click handler wires only when querySelector('.ne-hero') resolves).
    const slot2 = buildMockSlot();
    const heroListeners = {};
    const hero = {
      setAttribute: function () {},
      querySelector: function (sel) { if (sel === '.ne-medal') return { textContent: '' }; return null; },
      getBoundingClientRect: function () { return { left: 0, top: 0, width: 120, height: 70 }; },
      addEventListener: function (type, fn) { heroListeners[type] = fn; },
      closest: function () { return null; }
    };
    const origQuery = slot2.querySelector;
    var listMock = null;
    slot2.querySelector = function (sel) {
      if (sel === '.ne-hero') return hero;
      if (sel === '[data-bind="ne-list"]' || sel === '#ne-list') {
        if (!listMock) listMock = origQuery.call(this, sel);
        return listMock;
      }
      return origQuery.call(this, sel);
    };
    slot2.__neListeners = [];

    sb2.sandbox.window.mountCelestialOutlookWidget(slot2);
    await tick2();

    const heroClick = heroListeners.click;
    assert(typeof heroClick === 'function', 'hero click handler is wired after the async render');
    assert(typeof heroListeners.keydown === 'function',
      'hero is keyboard-operable (Enter/Space keydown handler wired)');
    heroClick({ target: { closest: function () { return null; } }, stopPropagation: function () {} });
    assert(inspectorCalls.length === 1 && inspectorCalls[0].id === 'celestial',
      'hero tap opens the Celestial Outlook panel through the right inspector');
    var heroPayload = inspectorCalls[0] && inspectorCalls[0].props && inspectorCalls[0].props.event;
    assert(heroPayload && heroPayload.name && typeof heroPayload.dateMs === 'number',
      'hero tap hands over the tapped event (props.event with a resolved date)');
    assert(heroPayload && heroPayload.name === slot2._neEvents[0].name && heroPayload.type === slot2._neEvents[0].type,
      'the payload is the event the hero is currently showing');
    assert(opened === null,
      'the generic panel opener is not used while the right inspector is available');
    assert(fullPanelOpened === null,
      'the retired CelestialOutlook full-panel resolver is not called for this card');
    // Fallback: inspector unavailable (pre-boot) → the generic panel opener
    // still receives the event.
    delete sb2.sandbox.window.globalRightInspector;
    heroClick({ target: { closest: function () { return null; } }, stopPropagation: function () {} });
    assert(opened !== null && opened.id === 'celestial' && opened.props.event,
      'inspector-less fallback still opens the Celestial panel with the tapped event');
    sb2.sandbox.window.globalRightInspector = {
      getPanel: function (id) { return id === 'celestial' ? { mount: function () {} } : null; },
      mountPanel: function (id, props) { inspectorCalls.push({ id: id, props: props || {} }); return true; }
    };
    opened = null;
    // Inner interactive controls must not open the panel (the guard matches the
    // widget's interactive-element selector, which always includes 'button').
    heroClick({
      target: { closest: function (sel) { return sel && String(sel).indexOf('button') !== -1 ? {} : null; } },
      stopPropagation: function () {}
    });
    assert(inspectorCalls.length === 1 && opened === null && fullPanelOpened === null,
      'click on an inner interactive control does not open the panel');
    // Next-up row: delegated tap-through for the row's OWN event (the row is
    // rebuilt on every rotation tick, so the handler lives on the container).
    var nextRowClick = listMock && listMock.__listeners && listMock.__listeners.click;
    assert(typeof nextRowClick === 'function', 'next-up row tap-through is delegated from the list container');
    assert(slot2._neNextUp && slot2._neNextUp.name,
      'the container knows which event the next-up row is showing');
    nextRowClick({
      target: { closest: function (sel) { return sel === '.ne-next' ? {} : null; } },
      stopPropagation: function () {}
    });
    var nextPayload = inspectorCalls[inspectorCalls.length - 1].props.event;
    assert(nextPayload && nextPayload.name === slot2._neNextUp.name,
      'tapping the next-up row opens THAT event\u2019s detail');
  }

  // User report 2026-12-11: "it is good that we show the next main event. but
  // this row should show what is the main event or most important event". The
  // row must be the NEXT EVENT IN THE CARD'S OWN IMPORTANCE ORDER, not the one
  // nearest in time — and the 18 s rotation already walks significance order,
  // so the row used to change meaning on the first tick.
  {
    const sbN = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    const day = 24 * 60 * 60 * 1000;
    const at = (days) => new Date(Date.now() + days * day + 22 * 3600e3).toISOString();
    sbN.sandbox.window.appDataStore = { getHomeLocation: function () { return { lat: 40.41, lon: -3.7, name: 'Madrid' }; } };
    sbN.sandbox.window.API = { rpc: function () {} };
    sbN.sandbox.window.cachedRpc = function (method) {
      if (method === 'getCurrentWeather') {
        return Promise.resolve({ sunrise: at(0), sunset: at(0) });
      }
      // A meteor shower TONIGHT leads; a planet opposition in five days is the
      // next thing that matters. A moon phase in two days is closer in time but
      // rates below the opposition — the old rule picked that one.
      return Promise.resolve({ events: [
        { name: 'Perseids peak', type: 'meteor', date: at(0.4) },
        { name: 'Saturn opposition', type: 'planet', date: at(5) },
        { name: 'Full Moon', type: 'moon', date: at(2) }
      ] });
    };
    sbN.sandbox.window.cachedRpc.getCachePolicies = function () {
      return { getCurrentWeather: { ttl: 21600 }, getAstroEventsData: { ttl: 43200 } };
    };
    sbN.sandbox.window.setInterval = function () { return 0; };
    sbN.sandbox.window.clearInterval = function () {};
    vm.runInContext(stripEsm(mjsSrc), sbN.sandbox);
    const slotN = buildMockSlot();
    sbN.sandbox.window.mountCelestialOutlookWidget(slotN);
    await new Promise(function (res) { setTimeout(res, 10); });
    assert(Array.isArray(slotN._neEvents) && slotN._neEvents.length > 1,
      'precondition: the card has more than one event to rank');
    const ranked = slotN._neEvents || [];
    assert(ranked[0] && ranked[0].name === 'Perseids peak',
      'the meteor shower leads the card (got ' + (ranked[0] && ranked[0].name) + ')');
    assert(slotN._neNextUp && slotN._neNextUp.name === 'Saturn opposition',
      'the next-up row states the next event by IMPORTANCE, not the nearest in time (got '
        + (slotN._neNextUp && slotN._neNextUp.name) + ')');
    const fullIdx = ranked.map(function (e) { return e.name; }).indexOf('Full Moon');
    assert(fullIdx > 1,
      'precondition: the closer-in-time moon phase ranks BELOW the opposition in importance (index '
        + fullIdx + ' of ' + ranked.length + ')');
    assert(!/ne-next-up-name">Full Moon/.test(slotN._innerHTML),
      'and the closer moon phase is not the row the reader sees');
  }

  console.log('\nCelestialOutlookWidget.mjs: static source check (no ESM, window-attached)');
  console.log('mount renders widget markup');
  console.log('unmount clears the slot');
  console.log('WidgetRegistry.register called');
  console.log('category registry + ne_cat_* keys + moon generator present');

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failures.length > 0) {
    console.log('Failures:');
    failures.forEach(function(f) { console.log('  - ' + f); });
  }

  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch(err => {
  console.error('Test runner crashed:', err);
  process.exit(1);
});
