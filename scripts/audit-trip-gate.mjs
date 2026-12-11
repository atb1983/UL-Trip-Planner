#!/usr/bin/env node
/**
 * Trip gate consistency audit.
 *
 * The trip gate (`js/trip-gate.mjs`, `draft.tripGate`) is ONE record every
 * plugin reads, with ONE owning writer per section. That is the whole point of
 * it — "so anyone (any plugin or surface) can see it" (user request) only holds
 * while a section has a single author; a second writer turns the shared fact
 * back into two disagreeing copies with extra steps.
 *
 * This gate checks the wiring, not the data:
 *
 *   1. every section is declared in `TRIP_GATE_SECTIONS` and migrated (a
 *      reserved section that something reads is a promise with no keeper);
 *   2. every `writeGateSection(...)` call site names a LITERAL declared section;
 *   3. each section has exactly ONE writing file, and it is the file the
 *      registry names as its owner (owner names are symbolic — this script is
 *      the table that turns them into paths, so the two cannot drift silently);
 *   4. every declared section is actually read somewhere in production source
 *      (a section nothing reads is a write nobody asked for).
 *
 * Exit 0 = consistent, 1 = violations (listed). No writes, no network.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GATE_MODULE = 'js/trip-gate.mjs';

/**
 * The registry's symbolic owner → the ONE file allowed to write that section.
 * Adding a section means adding its owner here in the same change.
 */
const SECTION_OWNERS = {
  plan: 'src/panels/HydrationAndNutritionTrackerPanel.mjs',
  gear: 'src/views/widgets/GearPackCore.mjs',
  route: 'js/views/trip-designer/wiring.mjs',
  timeline: 'js/views/trip-designer/wiring.mjs',
  laps: 'js/trip-lap-timer.mjs',
};

const SEARCH_DIRS = ['src', 'js'];
const SKIP = /(\.tests?\.(js|mjs)$|\.test\.|__tests__|\/node_modules\/|\/public\/)/;

const problems = [];

function walk(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    if (SKIP.test(rel)) continue;
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(mjs|js)$/.test(entry.name)) out.push(rel);
  }
  return out;
}

function read(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch { return ''; }
}

// ── the registry itself ────────────────────────────────────────────────────
const gateSrc = read(GATE_MODULE);
if (!gateSrc) {
  console.error('[audit:trip-gate] FAIL — ' + GATE_MODULE + ' is missing.');
  process.exit(1);
}

const declared = {};
const registryBlock = gateSrc.match(/TRIP_GATE_SECTIONS\s*=\s*Object\.freeze\(\{([\s\S]*?)\n\}\);/);
if (!registryBlock) {
  problems.push(GATE_MODULE + ': no TRIP_GATE_SECTIONS registry found');
} else {
  const re = /(\w+)\s*:\s*Object\.freeze\(\{\s*owner:\s*'([^']+)'\s*,\s*migrated:\s*(true|false)\s*\}\)/g;
  let m;
  while ((m = re.exec(registryBlock[1]))) {
    declared[m[1]] = { owner: m[2], migrated: m[3] === 'true' };
  }
  const names = Object.keys(declared);
  if (!names.length) problems.push(GATE_MODULE + ': the section registry declares nothing');
  for (const name of names) {
    if (!declared[name].migrated) {
      problems.push(GATE_MODULE + ': section "' + name + '" is declared but not migrated — a reserved section with readers is a fact nobody keeps');
    }
    if (!SECTION_OWNERS[name]) {
      problems.push(GATE_MODULE + ': section "' + name + '" has no owner path in scripts/audit-trip-gate.mjs');
    }
  }
}

// ── write sites ────────────────────────────────────────────────────────────
const files = SEARCH_DIRS.flatMap((dir) => walk(path.join(ROOT, dir)));
const writers = {};   // section -> Set(files)
const readers = new Set();

for (const rel of files) {
  if (rel === GATE_MODULE) continue;
  const src = read(rel);
  if (!src) continue;

  // `TG.writeGateSection('gear', …)` / `TripGate.writeGateSection("plan", …)`
  const wRe = /\.writeGateSection\(\s*([^,)]+)/g;
  let m;
  while ((m = wRe.exec(src))) {
    const arg = m[1].trim();
    const literal = arg.match(/^['"]([A-Za-z0-9_-]+)['"]$/);
    if (!literal) {
      problems.push(rel + ': writeGateSection(' + arg + ') — the section must be a string literal so ownership is checkable');
      continue;
    }
    const section = literal[1];
    if (!declared[section]) {
      problems.push(rel + ': writes unknown gate section "' + section + '"');
      continue;
    }
    (writers[section] = writers[section] || new Set()).add(rel);
  }

  const rRe = /\.(?:readGateSection|hasGateSection)\(\s*[^,]+,\s*['"]([A-Za-z0-9_-]+)['"]/g;
  while ((m = rRe.exec(src))) readers.add(m[1]);
  // `gateSnapshot(draft)` reads every section at once (export/archive).
  if (/\.gateSnapshot\(\s*[^)]/.test(src)) Object.keys(declared).forEach((n) => readers.add(n));
}

for (const [section, filesForSection] of Object.entries(writers)) {
  const list = [...filesForSection];
  if (list.length > 1) {
    problems.push('section "' + section + '" is written by ' + list.length + ' files (' +
      list.join(', ') + ') — one owning writer per section');
  }
  const owner = SECTION_OWNERS[section];
  const stray = list.filter((f) => f !== owner);
  if (stray.length) {
    problems.push('section "' + section + '" is written outside its owner ' + owner + ' (' + stray.join(', ') + ')');
  }
}

for (const section of Object.keys(declared)) {
  if (!writers[section]) problems.push('section "' + section + '" is declared and read but nothing writes it — the section is dead');
  if (!readers.has(section)) problems.push('section "' + section + '" is written (' +
    [...(writers[section] || [])].join(', ') + ') but nothing reads it — a write nobody asked for');
}

// ── report ─────────────────────────────────────────────────────────────────
if (problems.length) {
  console.error('[audit:trip-gate] FAIL — ' + problems.length + ' problem(s):');
  for (const p of problems) console.error('  • ' + p);
  process.exit(1);
}

const summary = Object.keys(declared)
  .map((n) => n + ' → ' + SECTION_OWNERS[n])
  .join('\n  ');
console.log('[audit:trip-gate] OK — ' + Object.keys(declared).length +
  ' section(s), one owning writer each, every one read:\n  ' + summary);
