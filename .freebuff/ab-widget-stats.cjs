/* A/B harness: reintroduce each reverted behaviour, prove the guards fail. */
const fs = require('fs');
const cp = require('child_process');

function run(file) {
  let out;
  try {
    out = cp.execSync('node ' + file, { encoding: 'utf8' });
  } catch (e) {
    out = String(e.stdout || '') + String(e.stderr || '');
  }
  const m = /(\d+) passed, (\d+) failed/.exec(out);
  const failed = [...out.matchAll(/^\s+- (.+)$/gm)].map((x) => x[1]);
  return m ? { pass: +m[1], fail: +m[2], failed } : { pass: 0, fail: -1, failed: ['(no summary)'] };
}

const MUTATIONS = [
  {
    name: 'stats caveat goes back to a separate note row',
    file: 'src/panels/SavedRoutesPanel.mjs',
    test: 'src/panels/SavedRoutesPanel.tests.js',
    from: "? '<span class=\"sr-stats-warn\" role=\"img\"'",
    to: "? '<div class=\"sr-stats-note\" role=\"note\"'",
  },
  {
    name: 'the row stops opening its fifth grid track',
    file: 'src/panels/SavedRoutesPanel.mjs',
    test: 'src/panels/SavedRoutesPanel.tests.js',
    from: "'<div class=\"sr-stats' + (statsEstimated ? ' is-estimated' : '') + '\">'",
    to: "'<div class=\"sr-stats\">'",
  },
  {
    name: 'the icon loses its accessible name (one text occurrence only)',
    file: 'src/panels/SavedRoutesPanel.mjs',
    test: 'src/panels/SavedRoutesPanel.tests.js',
    from: "          + ' aria-label=\"' + _esc(_t('panel.savedRoutes.statsEstimatedWhy',",
    to: "          + ' data-x=\"' + _esc(_t('panel.savedRoutes.statsEstimatedUnused',",
  },
  {
    name: 'the details page is no longer gated on availability',
    file: 'src/panels/MapPanel.mjs',
    test: 'src/panels/MapPanel.tests.js',
    from: 'if (page) page.hidden = !(_routeDetailsOpen && _routeDetailsAvailable);',
    to: 'if (page) page.hidden = !_routeDetailsOpen;',
  },
  {
    name: 'the mini row keeps its oversized icon + padding',
    file: 'src/views/widgets/SavedRoutesWidget.mjs',
    test: null,
    from: "    + '.widget[data-widget-state=\"mini\"]:has(.sr-mini-preview){padding:10px 12px 8px}'",
    to: '',
  },
];

let ok = true;
for (const m of MUTATIONS) {
  const original = fs.readFileSync(m.file, 'utf8');
  const at = original.indexOf(m.from);
  if (at < 0) { console.log('SKIP (anchor not found): ' + m.name); ok = false; continue; }
  fs.writeFileSync(m.file, original.slice(0, at) + m.to + original.slice(at + m.from.length));
  if (m.test) {
    const r = run(m.test);
    const detected = r.fail > 0;
    if (!detected) ok = false;
    console.log((detected ? 'DETECTED ' : 'MISSED   ') + m.name + ' -> ' + r.pass + '/' + r.fail + ' :: ' + r.failed.join(' | '));
  } else {
    // CSS-only change: prove it by re-measuring the widget mini card.
    let out = '';
    try { out = cp.execSync('node .freebuff/sr-widget-mini.cjs', { encoding: 'utf8' }); } catch (e) { out = String(e.stdout || '') + String(e.stderr || ''); }
    const mini = JSON.parse(out.slice(out.indexOf('[')))[0];
    const broken = mini.miniClipped || mini.contentBoxH < 60;
    if (!broken) ok = false;
    console.log((broken ? 'DETECTED ' : 'MISSED   ') + m.name +
      ' -> contentBox ' + mini.contentBoxH + 'px, miniScroll ' + mini.miniScrollH + ' > ' + mini.miniClientH + ' (clipped=' + mini.miniClipped + ')');
  }
  fs.writeFileSync(m.file, original);
  if (fs.readFileSync(m.file, 'utf8') !== original) { console.log('!! RESTORE FAILED ' + m.file); process.exit(1); }
}

const a = run('src/panels/SavedRoutesPanel.tests.js');
const b = run('src/panels/MapPanel.tests.js');
console.log('AFTER RESTORE: SavedRoutes ' + a.pass + '/' + a.fail + ' | MapPanel ' + b.pass + '/' + b.fail);
console.log(ok && a.fail === 2 && b.fail === 0 ? 'ALL MUTATIONS DETECTED' : 'PROBLEM');
