/* scratch: the nine leftovers, each with an anchor and the shape its context needs */
const fs = require('fs');
const UI = (k) => "' + ((window.UL_ICONS || {})." + k + " || '') + '";
const TPL = (k) => '${(window.UL_ICONS || {}).' + k + " || ''}";
const uiKit = fs.readFileSync('src/utils/UiKit.html', 'utf8');
const LIT = (k) => {
  const m = new RegExp('\\b' + k + ": '([\\s\\S]*?)',\\n").exec(uiKit);
  return m[1].replace(/' \+\n\s+'/g, '').replace(/' \+ '/g, '').replace(/^'|'$/g, '');
};
const SITES = [
  ['src/components/PreferencesPanel.html', 'class="pref-dev-icon" aria-hidden="true">\u{1F5D1}\uFE0F</span>', 'class="pref-dev-icon" aria-hidden="true">' + LIT('svgTrash') + '</span>'],
  ['src/controllers/ModalsController.html', 'data-fav-name="\' + _esc(name) + \'">\u{1F5D1}\uFE0F</button>', 'data-fav-name="\' + _esc(name) + \'">' + UI('svgTrash') + '</button>'],
  ['src/legacy/AllGearManagerComponent.mjs', 'justify-content:center; font-size:32px;">\u{1F3D5}\uFE0F</div>', 'justify-content:center; font-size:32px;">' + TPL('svgCamp') + '</div>'],
  ['src/panels/DiscoveryPanel.mjs', '" role="menuitem"><span>\u{1F5FA}\uFE0F</span> \' + _discT(', '" role="menuitem"><span>' + UI('svgMap') + '</span> \' + _discT('],
  ['src/panels/FavouritesPanel.mjs', '" role="menuitem"><span>\u{1F5FA}\uFE0F</span> \' + _esc(_t(', '" role="menuitem"><span>' + UI('svgMap') + '</span> \' + _esc(_t('],
  ['src/views/ActiveTripView.mjs', 'data-at-action="discard">\u{1F5D1}\uFE0F <span', 'data-at-action="discard">' + UI('svgTrash') + ' <span'],
  ['src/views/Landing.html', 'class="feature-icon-emoji" aria-hidden="true">\u{1F5FA}\uFE0F</span>', 'class="feature-icon-emoji" aria-hidden="true">' + LIT('svgMap') + '</span>'],
  ['src/views/widgets/TripDialerWidget.mjs', "'<span>\u26F0\uFE0F <strong data-bind=\"tp-gain\">'", "'<span>' + ((window.UL_ICONS || {}).svgMountain || '') + ' <strong data-bind=\"tp-gain\">'"],
  ['src/views/widgets/WeatherFullWidget.mjs', "'<span>\u{1F321}\uFE0F <strong id=\"wf-sh-temp\">'", "'<span>' + ((window.UL_ICONS || {}).svgThermometer || '') + ' <strong id=\"wf-sh-temp\">'"],
];
let ok = 0;
for (const [f, from, to] of SITES) {
  const src = fs.readFileSync(f, 'utf8');
  const n = src.split(from).length - 1;
  if (n !== 1) { console.log('SKIP ' + f + '  matches=' + n); continue; }
  fs.writeFileSync(f, src.replace(from, to));
  console.log('OK   ' + f);
  ok++;
}
console.log('converted ' + ok + '/' + SITES.length);
