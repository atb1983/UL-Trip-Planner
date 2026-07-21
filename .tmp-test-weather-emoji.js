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
      return null;
    }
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
vm.runInContext(stripEsm(mjsSrc), sb);

function test(name, lastApiResult, isNightMock, getWeatherEmojiMock, hour, expectedEmoji) {
  win.lastApiResult = lastApiResult;
  win.globalIsNight = isNightMock;
  win.globalGetWeatherEmoji = getWeatherEmojiMock;
  canvas._innerHTML = '';
  win.globalMountDashboardView(canvas, { dateHour: hour });
  const match = canvas._innerHTML.match(/data-bind="hero-emoji">([^<]*)/);
  const actual = match ? match[1] : 'NOT FOUND';
  const pass = actual === expectedEmoji;
  console.log((pass ? 'PASS' : 'FAIL') + ': ' + name + ' -> got ' + JSON.stringify(actual) + ', expected ' + JSON.stringify(expectedEmoji));
}

test('no weather -> time-of-day fallback (morning)', null, null, null, 8, '\u2600\ufe0f');
test('no weather -> time-of-day fallback (afternoon)', null, null, null, 14, '\ud83c\udf24\ufe0f');
test('Rain weather overrides', { weather: { current: { condition: 'Rain', temp: 12 } } }, () => false, (c, n, t) => '\ud83c\udf27\ufe0f', 14, '\ud83c\udf27\ufe0f');
test('Clear night overrides', { weather: { current: { condition: 'Clear', temp: 18 } } }, () => true, (c, n, t) => n ? '\ud83c\udf19' : '\u2600\ufe0f', 20, '\ud83c\udf19');
