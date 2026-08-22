import fs from 'fs';
import vm from 'vm';
const mjsSrc = fs.readFileSync('src/views/widgets/ScoreFullWidget.mjs', 'utf8');
const src = mjsSrc.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
const fps = {};
const slot = {
  _innerHTML: '',
  get innerHTML() { return this._innerHTML; },
  set innerHTML(v) { this._innerHTML = String(v); Object.keys(fps).forEach(k => delete fps[k]); },
  querySelector(sel) {
    const idM = /^#([\w-]+)$/.exec(sel);
    if (idM && this._innerHTML.indexOf('id="' + idM[1] + '"') !== -1) return this._mkNode('#' + idM[1]);
    const aM = /^\[data-bind="([^"]+)"\]$/i.exec(sel);
    if (aM && this._innerHTML.indexOf('data-bind="' + aM[1] + '"') !== -1) return this._mkNode('data-bind="' + aM[1] + '"');
    return null;
  },
  _mkNode(fp) {
    const self = this;
    return {
      get textContent() { return fps[fp] || ''; },
      set textContent(v) { fps[fp] = String(v); },
      get innerHTML() { return fps[fp] || ''; },
      set innerHTML(v) { fps[fp] = String(v); console.log('set innerHTML on', fp, '→', String(v).slice(0, 80)); },
      style: {},
      hidden: false,
      setAttribute() {}, getAttribute() { return null; },
      addEventListener() {},
      classList: { add() {}, remove() {}, contains() { return false; } },
      parentNode: {},
    };
  },
};
const win = {
  console,
  atReadTripDraft: () => ({ origin: 'Yosemite' }),
  atComputeWeatherScore: () => 72,
  atComputeTripScore: () => ({
    score: 72,
    deductions: [
      { icon: '💨', label: 'Wind impact', val: 18, pct: 100, why: 'Sustained wind 40 km/h exceeds the 30 km/h threshold — (wind−25)×1.2 = −18' },
      { icon: '🌡', label: 'Temp impact', val: 10, pct: 100, why: 'Feels like 0°C — severity ladder gives −10' }
    ]
  }),
  PluginKeyAvailability: undefined,
};
const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
vm.createContext(sb);
vm.runInContext(src, sb);
sb.window.mountScoreFull(slot);
console.log('has dedlist in innerHTML:', slot._innerHTML.indexOf('at-insp-score-dedlist') !== -1);
console.log('fps keys:', Object.keys(fps));
