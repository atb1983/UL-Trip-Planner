// Mutation-prover for the derived slot-resolution check (audit D22) and for the
// mountProfile/mountSlots report. Each mutation reintroduces the defect in a TEMP
// COPY of the tree and asserts the suite fails — a green suite that cannot go red
// is indistinguishable from no suite at all.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SRC = '/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner';
const TMP = '/tmp/wsr-mutant';
const SUITE = 'src/views/widgets/WidgetRegistry.tests.js';

function build(mutate) {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.cpSync(SRC, TMP, {
    recursive: true,
    filter: (p) => !/node_modules|\.git|\/public(\/|$)/.test(p)
  });
  mutate(TMP);
  try {
    return { code: 0, out: execFileSync('node', [SUITE], { cwd: TMP, encoding: 'utf8' }) };
  } catch (e) {
    return { code: e.status ?? 1, out: (e.stdout || '') + (e.stderr || '') };
  }
}
const edit = (rel, from, to) => (dir) => {
  const f = path.join(dir, rel);
  const s = fs.readFileSync(f, 'utf8');
  if (!s.includes(from)) throw new Error(`anchor missing in ${rel}: ${from.slice(0, 70)}`);
  fs.writeFileSync(f, s.replace(from, to));
};

const AT = 'src/views/ActiveTripView.mjs';
const REG = 'src/views/widgets/WidgetRegistry.mjs';
const FX = 'fixtures/plugin-surfaces.json5';

const mutations = [
  // The reported defect, in each of the surfaces it was declared in.
  ['Trends is re-declared in an AT profile (the D22 shape)',
    edit(AT, "'LunarPhase', 'CelestialOutlook', 'TrailTips', 'Notes', 'TripRoute',",
      "'LunarPhase', 'CelestialOutlook', 'Trends', 'TrailTips', 'Notes', 'TripRoute',")],
  ['Trends is re-declared in the fixture',
    edit(FX, "{ slot: 'slot-stats', span: 1, tint: 'purple', label: 'Stats', focus: ['returning'] },",
      "{ slot: 'slot-stats', span: 1, tint: 'purple', label: 'Stats', focus: ['returning'] },\n        { slot: 'slot-trends-at', span: 1, tint: 'purple-light', label: 'Trends', focus: ['active'] },")],
  ['Trends is re-added to the gallery catalogue',
    edit('src/widgets/widget-catalogue.mjs',
      "      // Trends was declared here and implemented nowhere",
      "      { id: 'slot-trends-at', label: 'Trends', icon: 'x', accent: '#c084fc', category: 'trips', type: 'grid', pluginId: 'lifetime', dashboardSlot: null, tripSlot: 'slot-trends-at', desc: 'x' },\n      // Trends was declared here and implemented nowhere")],
  ['Trends is re-added to CANONICAL_IDS',
    edit('src/widgets/ids.mjs',
      "'slot-water-radar-at', 'slot-debrief-at', 'slot-lunar-at',",
      "'slot-water-radar-at', 'slot-debrief-at', 'slot-trends-at', 'slot-lunar-at',")],
  ['the AT slot element is restored',
    edit(AT, '<div id="slot-lunar-at"',
      '<div id="slot-trends-at" data-widget="Trends" data-widget-cat="trips"></div>\n      <div id="slot-lunar-at"')],

  // The detector itself must stay able to fire — the anti-no-op half.
  ['the sweep reads no profiles at all (floor must fail)',
    (dir) => {
      const f = path.join(dir, AT);
      const src = fs.readFileSync(f, 'utf8');
      fs.writeFileSync(f, src.replace(/wr\.setProfile\(/g, 'wr.setProfileX('));
    }],
  ['the sweep reads no registrations (floor must fail)',
    (dir) => {
      // Break the REGISTRATION CALL SITES, not the registry itself: renaming the
      // method makes every other group in the suite crash before this floor can
      // be observed at all, which proves nothing about the floor.
      const dir2 = path.join(dir, 'src', 'views', 'widgets');
      for (const f of fs.readdirSync(dir2).filter((x) => x.endsWith('.mjs'))) {
        const p = path.join(dir2, f);
        const src = fs.readFileSync(p, 'utf8');
        if (/WidgetRegistry\.register\(/.test(src)) {
          fs.writeFileSync(p, src.replace(/WidgetRegistry\.register\(/g, 'WidgetRegistry.registerXX('));
        }
      }
    }],
  ['the fixture declares no widget slots at all (floor must fail)',
    (dir) => {
      const f = path.join(dir, FX);
      fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/\{ slot: '/g, "{ widgetSlot: '"));
    }],

  // The reporting half.
  ['the report is removed again (silent failure returns)',
    edit(REG, "        this._warnUnresolvableWidget('mountSlots', name);\n", '')],
  ['the mountProfile report is removed',
    edit(REG, "        this._warnUnresolvableWidget('mountProfile:' + profileName, name);\n", '')],
];

let failures = 0;
for (const [name, mutate] of mutations) {
  let r;
  try { r = build(mutate); }
  catch (e) { console.log(`  ✗ ${name} — could not build: ${e.message}`); failures++; continue; }
  const m = /(\d+) passed, (\d+) failed/.exec(r.out) || [];
  const failed = m[2] !== undefined ? Number(m[2]) : 0;
  // A nonzero exit is CAUGHT, but a crash is labelled as such: it proves the
  // mutation changed behaviour, not that the suite answered cleanly. Scoring a
  // crash as a pass is how a blind spot hides — and scoring it as a clean catch
  // is how a suite full of crashes looks healthy.
  const crashed = /Test runner crashed/.test(r.out);
  if (r.code !== 0) {
    const first = (r.out.match(/  - (.+)/) || [])[1] || (r.out.match(/crashed: (.+)/) || [])[1] || '';
    console.log(`  ${crashed ? '!' : '✓'} ${name} → ${failed} assertion(s)${crashed ? ' + CRASH' : ''}`);
    if (first) console.log(`      ${first.slice(0, 105)}`);
  } else {
    console.log(`  ✗ ${name} → SUITE STILL PASSES (blind spot)`);
    failures++;
  }
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(failures === 0
  ? `\n${mutations.length}/${mutations.length} mutations caught`
  : `\n${mutations.length - failures}/${mutations.length} caught`);
process.exit(failures === 0 ? 0 : 1);
