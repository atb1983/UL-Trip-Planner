/* A/B harness: reintroduce each audited defect, prove the new guards fail, restore. */
const fs = require('fs');
const cp = require('child_process');

const MP = 'src/panels/MapPanel.mjs';
const DICT = 'js/i18n-dict.mjs';

function run() {
  let out;
  try {
    out = cp.execSync('node src/panels/MapPanel.tests.js', { encoding: 'utf8' });
  } catch (e) {
    out = String(e.stdout || '') + String(e.stderr || '');
  }
  const m = /(\d+) passed, (\d+) failed/.exec(out);
  const failed = [...out.matchAll(/^\s+- (.+)$/gm)].map((x) => x[1]);
  return m ? { pass: +m[1], fail: +m[2], failed } : { pass: 0, fail: -1, failed: ['(no summary)'] };
}

const MUTATIONS = [
  {
    name: 'download warning reuses the route-calculation key',
    file: MP,
    from: "_t('panel.map.needWaypointsArea', 'Add at least 2 waypoints to download a map area')",
    to: "_t('panel.map.needWaypoints', 'Add at least 2 waypoints to download a map area')",
  },
  {
    name: 'save-trip warning reuses the route-calculation key',
    file: MP,
    from: "_t('panel.map.needWaypointsForTrip', 'Add at least 2 waypoints to create a trip')",
    to: "_t('panel.map.needWaypoints', 'Add at least 2 waypoints to create a trip')",
  },
  {
    name: 'ES dict entry packed back onto one line',
    file: DICT,
    from: "    'panel.map.radarOff': 'Capa de radar desactivada',\r\n",
    to: "    'panel.map.radarOff': 'Capa de radar desactivada',      ",
  },
  {
    name: 'new keys left untranslated in ES',
    file: DICT,
    from: "    'panel.map.needWaypointsForTrip': 'Añade al menos 2 waypoints para crear un viaje',\r\n",
    to: '',
  },
];

const base = run();
console.log('BASELINE:', base.pass + ' passed, ' + base.fail + ' failed');

let ok = true;
for (const m of MUTATIONS) {
  const original = fs.readFileSync(m.file, 'utf8');
  const at = original.indexOf(m.from);
  if (at < 0) { console.log('SKIP (anchor not found):', m.name); ok = false; continue; }
  const mutated = original.slice(0, at) + m.to + original.slice(at + m.from.length);
  fs.writeFileSync(m.file, mutated);
  let r;
  try { r = run(); } catch (e) { r = { pass: 0, fail: -1, failed: ['(suite crashed)'] }; }
  fs.writeFileSync(m.file, original);
  const detected = r.fail > 0 || r.fail === -1;
  if (!detected) ok = false;
  console.log(
    (detected ? 'DETECTED ' : 'MISSED   ') + m.name +
    ' → ' + r.pass + ' passed, ' + r.fail + ' failed :: ' + r.failed.join(' | ')
  );
  const restored = fs.readFileSync(m.file, 'utf8');
  if (restored !== original) { console.log('!! RESTORE FAILED for ' + m.file); process.exit(1); }
}

const after = run();
console.log('AFTER RESTORE:', after.pass + ' passed, ' + after.fail + ' failed');
console.log(ok && after.fail === 0 && after.pass === base.pass ? 'ALL MUTATIONS DETECTED' : 'PROBLEM');
