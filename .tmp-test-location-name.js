const fs = require('fs');
const path = require('path');
const vm = require('vm');

const mjsSrc = fs.readFileSync(path.join(__dirname, 'src/views/DashboardView.mjs'), 'utf8');

function stripEsm(src) {
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

const i18n = {
  'dashboard.hero.greeting.placeholder': { en: 'GOOD DAY, SCOUT' },
  'dashboard.hero.greeting.morning': { en: 'GOOD MORNING' },
  'dashboard.hero.greeting.afternoon': { en: 'GOOD AFTERNOON' },
  'dashboard.hero.greeting.evening': { en: 'GOOD EVENING' },
  'dashboard.hero.subquote.standard': { en: 'sub' },
  'dashboard.hero.chip.totalDist': { en: 'km total' },
  'dashboard.hero.action.plan': { en: 'PLAN NEW TRIP' },
  'dashboard.hero.action.planFirst': { en: 'PLAN YOUR FIRST TRIP' },
  'dashboard.hero.action.resume': { en: 'RESUME' }
};
const localStorageMock = {
  _store: {},
  getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
  setItem(k, v) { this._store[k] = String(v); },
  removeItem(k) { delete this._store[k]; }
};

function makeMockCanvas() {
  const canvas = {
    id: 'shell-canvas',
    _innerHTML: '',
    _clickHandlers: {},
    get innerHTML() { return canvas._innerHTML; },
    set innerHTML(v) { canvas._innerHTML = String(v); },
    addEventListener() {},
    querySelector(sel) {
      if (sel === '[data-bind="hero-emoji"]') {
        const fp = 'data-bind="hero-emoji"';
        const idx = canvas._innerHTML.indexOf(fp);
        if (idx === -1) return null;
        const node = { _text: '', _fingerprint: fp };
        Object.defineProperty(node, 'textContent', {
          get() { return node._text; },
          set(v) { node._text = String(v); }
        });
        node.classList = { contains() {}, add() {}, remove() {}, toggle() {} };
        return node;
      }
      if (sel === '#dashboard-btn-plan-new') {
        const node = { _text: '' };
        Object.defineProperty(node, 'textContent', {
          get() { return node._text; },
          set(v) { node._text = String(v); }
        });
        node.querySelector = function() { return null; };
        node.classList = { contains() {}, add() {}, remove() {}, toggle() {} };
        return node;
      }
      if (sel === '.dashboard-trip-chip') {
        const fp = 'class="dashboard-chip dashboard-trip-chip"';
        const idx = canvas._innerHTML.indexOf(fp);
        if (idx === -1) return null;
        const node = { hidden: false, _text: '', _fingerprint: fp };
        Object.defineProperty(node, 'textContent', {
          get() { return node._text; },
          set(v) { node._text = String(v); }
        });
        node.querySelector = function(sel) {
          if (sel === '[data-bind="active-trip-chip"]') {
            const child = { _text: '' };
            Object.defineProperty(child, 'textContent', {
              get() { return child._text; },
              set(v) { child._text = String(v); }
            });
            return child;
          }
          return null;
        };
        return node;
      }
      return null;
    },
  };
  return canvas;
}

const win = {
  localStorage: localStorageMock,
  i18nDict: i18n,
  navigator: { language: 'en-XX' },
  globalShellRegistry: { register() {} },
  globalShellMode: { set() {}, onChange() {} },
  globalGetWeatherEmoji: null,
  globalIsNight: null,
  lastApiResult: null,
  UserStatsRepository: { get() { return { tripsCount: 12, totalKm: 348 }; } },
  AchievementRepository: { getAll() { return []; } },
  addEventListener() {},
  console: console,
  Event: function() { return {}; },
  globalClearShellHeader: function() {},
  globalRenderScenarioBanners: null,
  globalArrangeDashboardWidgets: null,
  globalGetDashboardHeroStats: function() { return { totalKm: 0 }; },
  detectLocale: function() { return 'en'; },
  applyI18n: function(tpl, locale) { return tpl; },
  resolveTimeOfDay: function(hour) {
    if (hour < 12) return { className: 'dashboard-greeting-morning', emoji: '\u2600\ufe0f', i18nKey: 'dashboard.hero.greeting.morning' };
    if (hour < 18) return { className: 'dashboard-greeting-afternoon', emoji: '\ud83c\udf24\ufe0f', i18nKey: 'dashboard.hero.greeting.afternoon' };
    return { className: 'dashboard-greeting-evening', emoji: '\ud83c\udf19', i18nKey: 'dashboard.hero.greeting.evening' };
  },
};

const canvas = makeMockCanvas();
const mockDoc = { getElementById(id) { if (id === 'shell-canvas') return canvas; return null; } };
const sb = { console: console, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, document: mockDoc, window: win, Date: Date };
vm.createContext(sb);

// Run the mjs script
vm.runInContext(stripEsm(mjsSrc), sb);

function test(name, opts) {
  const {
    lastApiResult, isNightMock, getWeatherEmojiMock,
    dateHour, locale, homeLocationName, homeLocationCoords,
    atDraft, mockScenario
  } = opts;

  // Setup localStorage
  localStorageMock._store = {};
  if (homeLocationName) {
    localStorageMock.setItem('user_location_name', homeLocationName);
    localStorageMock.setItem('user_location_coords', JSON.stringify({ lat: 38.9838, lon: -3.9306 }));
  } else if (homeLocationCoords) {
    localStorageMock.setItem('user_location_coords', JSON.stringify(homeLocationCoords));
  }

  win.lastApiResult = lastApiResult;
  win.globalIsNight = isNightMock;
  win.globalGetWeatherEmoji = getWeatherEmojiMock;
  if (mockScenario) {
    localStorageMock.setItem('mock_scenario', mockScenario);
  }

  // Override globalGetDesignerDraft in the vm context
  sb.globalGetDesignerDraft = function() { return atDraft || null; };

  canvas._innerHTML = '';
  win.globalMountDashboardView(canvas, { dateHour, locale });

  const match = canvas._innerHTML.match(/id="dashboard-hero-heading"[^>]*>([^<]*)/);
  const greeting = match ? match[1] : 'NOT FOUND';
  const chipMatch = canvas._innerHTML.match(/data-bind="active-trip-chip"[^>]*>([^<]*)/);
  const chip = chipMatch ? chipMatch[1] : 'NOT FOUND';
  console.log('  greeting: ' + JSON.stringify(greeting));
  console.log('  tripChip: ' + JSON.stringify(chip));
}

console.log('\n=== Test 1: Active trip with coordinates as origin, no home name ===');
test('coords only', {
  dateHour: 10, locale: 'en',
  atDraft: { origin: '38.9838, -3.9306', startDate: new Date(Date.now() + 3 * 86400000).toISOString(), durationDays: 5 },
  mockScenario: 'none',
});

console.log('\n=== Test 2: Active trip with coordinates as origin, home name available ===');
test('coords + home name', {
  dateHour: 10, locale: 'en',
  homeLocationName: 'Sierra Nevada',
  atDraft: { origin: '38.9838, -3.9306', startDate: new Date(Date.now() + 3 * 86400000).toISOString(), durationDays: 5 },
  mockScenario: 'none',
});

console.log('\n=== Test 3: Active trip with name origin, home name available ===');
test('name origin + home name', {
  dateHour: 10, locale: 'en',
  homeLocationName: 'Sierra Nevada',
  atDraft: { origin: 'Lone Pine, CA', startDate: new Date(Date.now() + 3 * 86400000).toISOString(), durationDays: 5 },
  mockScenario: 'none',
});

console.log('\n=== Test 4: No active trip (default) ===');
test('no active trip', {
  dateHour: 14, locale: 'en',
  mockScenario: 'none',
});
