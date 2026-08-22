// Import the test file's helpers by copying them via a require-style eval:
// simplest: re-run the test with a filter is complex — instead, replicate.
import fs from 'fs';
import vm from 'vm';
const mjsSrc = fs.readFileSync('src/views/widgets/ScoreFullWidget.mjs', 'utf8');
const src = mjsSrc.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');

function buildMockSlot() {
  const slot = {
    _innerHTML: '', _textByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#([\w-]+)$/.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
        return this._mkNode('#' + id);
      }
      return null;
    },
    _mkNode(fp) {
      const self = this;
      return {
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { console.log('SET innerHTML', fp); self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        insertAdjacentHTML: function(position, html) { self._textByFingerprint[fp + '|banner'] = (self._textByFingerprint[fp + '|banner'] || '') + html; },
        parentNode: {},
      };
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const store = opts.localStorage ? Object.assign({}, opts.localStorage) : {};
  const win = {
    console: console,
    atReadTripDraft: opts.atReadTripDraft || function() { return null; },
    atComputeWeatherScore: opts.atComputeWeatherScore || function() { return 75; },
    atComputeTripScore: opts.atComputeTripScore || function() { return { score: 75, deductions: [] }; },
    PluginKeyAvailability: opts.pluginKeyAvailability || undefined,
    __tdWeatherService: opts.weatherService ? { getWeatherData: opts.weatherService.getWeatherData } : undefined,
    localStorage: { getItem: function(k) { return store[k] != null ? store[k] : null; }, setItem: function(k, v) { store[k] = String(v); } },
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  return { sandbox: sb };
}

const draft = { origin: 'Yosemite', intensity: 'mod' };
const sb = buildSandbox({
  atReadTripDraft: function() { return draft; },
  atComputeWeatherScore: function() { return 72; },
  atComputeTripScore: function() {
    return { score: 72, deductions: [
      { icon: '💨', label: 'Wind impact', val: 18, pct: 100, why: 'Sustained wind 40 km/h exceeds the 30 km/h threshold — (wind−25)×1.2 = −18' },
      { icon: '🌡', label: 'Temp impact', val: 10, pct: 100, why: 'Feels like 0°C — severity ladder gives −10' }
    ] };
  }
});
vm.runInContext(src, sb.sandbox);
const slot = buildMockSlot();
sb.sandbox.window.mountScoreFull(slot);
console.log('has dedlist:', slot._innerHTML.indexOf('at-insp-score-dedlist') !== -1);
console.log('rows:', (slot._textByFingerprint['#at-insp-score-dedlist'] || '').slice(0, 120));
console.log('dedtotal:', slot._textByFingerprint['data-bind="at-insp-score-dedtotal"']);
