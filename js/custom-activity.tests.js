/**
 * js/custom-activity.tests.js — the custom activity's ONE store.
 * =================================================================
 * PR-SEP-13 / D20–D21. Run: `node js/custom-activity.tests.js`
 * (also reached by `npm test`).
 *
 * The failure this suite exists for is not that a function returned the wrong
 * string — every reader answered *plausibly*. It is that the user's one custom
 * activity lived in three stores written from three places, so which name a
 * surface showed depended on which key it happened to read and in what order.
 * Nothing crashed, no test went red, and a rename from either panel was simply
 * not visible to some other surface.
 *
 * So the contract asserted here is mostly about OWNERSHIP and MIGRATION, and two
 * groups are load-bearing for a reason rather than for coverage:
 *
 *   1. The ownership sweep (group 5). A static count of every *storage access* to
 *      the three keys, tree-wide, outside the owner. A detector that silently
 *      stops matching is indistinguishable from a clean tree, so it also carries
 *      an anti-no-op floor and reports the corpus it scanned.
 *   2. The refused-write pair (group 4). Both write paths retire the legacy pair
 *      ONLY once the replacement document has landed. Removing that guard turns a
 *      full-quota save into data loss, which is the opposite defect from the one
 *      being fixed — and it is invisible on a device with storage to spare.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const OWNER_REL = 'js/custom-activity.mjs';
const DOC_KEY = 'td_custom_activity';
const LEGACY_NAME_KEY = 'customActivityName';
const LEGACY_INTENSITY_KEY = 'customIntensity';

// ─── harness ────────────────────────────────────────────────────────────────

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; } else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

// ESM → CJS, matching the project convention. The module declares no imports, so
// only the `export ` keyword needs stripping — which is itself worth noting: a
// module that had to import something could not be reached from an inlined include.
function stripEsm(src) {
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

/** A localStorage double. `refuseWrites` models a quota-full / unavailable store. */
function createStore(initial = {}, opts = {}) {
  const data = new Map(Object.entries(initial));
  const writes = [];
  const removals = [];
  return {
    data,
    writes,
    removals,
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) {
      if (opts.refuseWrites) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; }
      writes.push(k); data.set(k, v);
    },
    removeItem(k) { removals.push(k); data.delete(k); },
    key(i) { return Array.from(data.keys())[i] ?? null; },
    get length() { return data.size; }
  };
}

/**
 * Load the owner into a sandbox with a given store. Returns the frozen bridge the
 * app actually reaches, so the tests exercise the same surface a consumer does
 * rather than the private functions.
 */
function loadOwner({ store = createStore(), grade = true } = {}) {
  const src = stripEsm(fs.readFileSync(path.join(ROOT, OWNER_REL), 'utf8'));
  const window = { localStorage: store };
  // EffortGrade owns the alias table (AGENTS.md §8). Installed as the bridge, not
  // imported, because that is how a real page reaches it too.
  if (grade) {
    window.EffortGrade = {
      DEFAULT_EFFORT: 'mod',
      normalizeGrade(key) {
        const table = {
          rest: 'low', easy: 'low', low: 'low',
          moderate: 'mod', medium: 'mod', mod: 'mod',
          hard: 'high', extreme: 'high', high: 'high'
        };
        return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : '';
      }
    };
  }
  const sandbox = { window, console, JSON, Object, String, Array, Math };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: OWNER_REL });
  return { api: window.CustomActivity, store, window };
}

// ─── groups ─────────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // 1. The store's own contract, and the states it must keep answerable.
  await tester.group('1. one document, and what a read answers', (t) => {
    const empty = loadOwner();
    t.assert(!!empty.api, 'the module publishes window.CustomActivity on load');
    t.assert(Object.isFrozen(empty.api), 'the bridge is frozen (PR-SEP-91 pattern)');
    t.assert(empty.api.read() === null, 'no activity on a fresh device answers null');
    t.assert(empty.api.has() === false, 'and has() is false');
    t.assert(empty.api.DOC_KEY === DOC_KEY, 'the bridge states its own canonical key');

    const saved = loadOwner();
    const written = saved.api.save('Via Ferrata', 'hard');
    t.assert(written && written.name === 'Via Ferrata' && written.intensity === 'high',
      'save() returns what it stored, with the intensity normalised');
    t.assert(saved.store.getItem(DOC_KEY) === JSON.stringify({ name: 'Via Ferrata', intensity: 'high' }),
      'the document carries the identity AND the intensity together');
    t.assert(saved.api.read() && saved.api.read().name === 'Via Ferrata', 'a read returns the document');
    t.assert(saved.api.has() === true, 'has() is true once named');

    const padded = loadOwner();
    padded.api.save('   Padded   ', 'low');
    t.assert(padded.api.read() && padded.api.read().name === 'Padded', 'a name is trimmed on the way in, so reads agree on shape');

    const blank = loadOwner();
    blank.api.save('   ', 'low');
    t.assert(blank.api.read() === null, 'a whitespace-only name stores nothing (it is not an activity)');
  });

  // 2. The migration. This is the whole reason the legacy pair may be retired.
  await tester.group('2. the one-way migration off the legacy flat pair', (t) => {
    const legacy = loadOwner({ store: createStore({
      [LEGACY_NAME_KEY]: 'Old Name', [LEGACY_INTENSITY_KEY]: 'moderate'
    }) });
    const first = legacy.api.read();
    t.assert(first && first.name === 'Old Name', 'a legacy-only device keeps its answer');
    t.assert(first.intensity === 'mod', 'the legacy intensity spelling is mapped (moderate → mod)');
    t.assert(!!legacy.store.getItem(DOC_KEY), 'the first read writes the canonical document');
    t.assert(legacy.store.data.has(LEGACY_NAME_KEY) === false, 'and retires the legacy NAME key');
    t.assert(legacy.store.data.has(LEGACY_INTENSITY_KEY) === false, 'and retires the legacy INTENSITY key');

    // Idempotent, and it must never overwrite a document that exists.
    const second = legacy.api.read();
    t.assert(second && second.name === 'Old Name', 'a second read is a no-op on the answer');

    const both = loadOwner({ store: createStore({
      [DOC_KEY]: JSON.stringify({ name: 'New Name', intensity: 'low' }),
      [LEGACY_NAME_KEY]: 'Stale Name',
      [LEGACY_INTENSITY_KEY]: 'hard'
    }) });
    t.assert(both.api.read() && both.api.read().name === 'New Name', 'an existing document WINS over the legacy pair');
    t.assert(both.api.read() && both.api.read().intensity === 'low', 'and wins for the intensity too, not just the name');
    t.assert(both.store.data.get(LEGACY_NAME_KEY) === 'Stale Name',
      'a read does not retire a legacy pair it did not migrate (it may not even be this device\'s)');

    const cleared = loadOwner({ store: createStore({
      [DOC_KEY]: JSON.stringify({ name: '', intensity: '' }),
      [LEGACY_NAME_KEY]: 'Resurrect Me'
    }) });
    t.assert(cleared.api.read() === null,
      'a document that exists but carries no name does NOT fall through to the legacy pair');
    t.assert(cleared.api.has() === false, 'and has() agrees rather than answering from the flat key');

    const corrupt = loadOwner({ store: createStore({
      [DOC_KEY]: '{not json', [LEGACY_NAME_KEY]: 'Recoverable'
    }) });
    t.assert(!!corrupt.api.read() && corrupt.api.read().name === 'Recoverable',
      'an unparseable document is treated as absent, so the legacy pair can still answer');

    const absent = loadOwner();
    t.assert(absent.api.has() === false, 'has() does not invent an activity on an empty store');
  });

  // 3. Clearing and overwriting — both must retire BOTH key families.
  await tester.group('3. clearing removes the whole fact, from both families', (t) => {
    const live = loadOwner({ store: createStore({
      [DOC_KEY]: JSON.stringify({ name: 'Current', intensity: 'high' }),
      [LEGACY_NAME_KEY]: 'Ghost', [LEGACY_INTENSITY_KEY]: 'high'
    }) });
    t.assert(live.api.save(null) === null, 'save(null) reports nothing stored');
    t.assert(live.store.data.size === 0,
      'and leaves no key behind in either family — the state a legacy reader would report a deleted activity from');

    const legacyOnly = loadOwner({ store: createStore({
      [LEGACY_NAME_KEY]: 'Legacy Only', [LEGACY_INTENSITY_KEY]: 'low'
    }) });
    legacyOnly.api.save(null);
    t.assert(legacyOnly.store.data.size === 0, 'clearing a legacy-only device removes the flat pair too');

    const rewritten = loadOwner({ store: createStore({ [LEGACY_NAME_KEY]: 'Old Name' }) });
    rewritten.api.save('New Name', 'mod');
    t.assert(rewritten.api.read() && rewritten.api.read().name === 'New Name', 'a save replaces the document');
    t.assert(rewritten.store.data.has(LEGACY_NAME_KEY) === false,
      'and retires the legacy key, so a stale name cannot outlive the answer it held');
  });

  // 4. Intensity aliasing belongs to EffortGrade, and a refused write must not
  //    destroy the value it was replacing. Both halves are load-bearing.
  await tester.group('4. aliasing is delegated, and a refused write is not a data loss', (t) => {
    const withGrade = loadOwner({ store: createStore({ [LEGACY_NAME_KEY]: 'x', [LEGACY_INTENSITY_KEY]: 'extreme' }) });
    t.assert(withGrade.api.read() && withGrade.api.read().intensity === 'high', 'a legacy spelling maps through EffortGrade (extreme → high)');

    const noGrade = loadOwner({ grade: false });
    noGrade.api.save('Stored', 'high');
    t.assert(noGrade.api.read() && noGrade.api.read().intensity === 'high',
      'with no EffortGrade loaded a canonical value is read VERBATIM, not re-derived as mod');

    const aliasless = loadOwner({ grade: false, store: createStore({ [LEGACY_NAME_KEY]: 'y', [LEGACY_INTENSITY_KEY]: 'hard' }) });
    t.assert(aliasless.api.read() && aliasless.api.read().intensity === 'mod',
      'with no EffortGrade an unresolvable legacy spelling falls back to the default (mod)');

    // The refusal path: a full quota must leave the previous answer recoverable.
    const refusedSave = loadOwner({ store: createStore({ [LEGACY_NAME_KEY]: 'Only Copy' }, { refuseWrites: true }) });
    refusedSave.api.save('New Name', 'mod');
    t.assert(refusedSave.store.data.has(LEGACY_NAME_KEY) === true,
      'a REFUSED save does not retire the legacy pair (retiring it would lose the only copy)');

    const refusedMigrate = loadOwner({ store: createStore({
      [LEGACY_NAME_KEY]: 'Only Copy', [LEGACY_INTENSITY_KEY]: 'low'
    }, { refuseWrites: true }) });
    const kept = refusedMigrate.api.read();
    t.assert(kept && kept.name === 'Only Copy', 'a REFUSED migration still answers from the legacy pair');
    t.assert(refusedMigrate.store.data.has(LEGACY_NAME_KEY) === true,
      'and leaves it in place for the next read to retry');

    const noStorage = loadOwner({ store: undefined });
    noStorage.window.localStorage = undefined;
    const noStore = loadOwner();
    noStore.window.localStorage = null;
    t.assert(noStore.api.read() === null, 'with no storage at all a read answers null rather than throwing');
    t.assert(noStore.api.save('x', 'low') && noStore.api.save('x', 'low').name === 'x',
      'a save with no storage still returns the value it was asked to store');
    t.assert(noStore.api.save(null) === null, 'and clearing with no storage is a no-op, not a throw');
    void noStorage;
  });

  // 5. OWNERSHIP, tree-wide — the assertion that would have caught D20.
  //    A storage ACCESS is what counts; a same-named local identifier is not one.
  await tester.group('5. no surface outside the owner touches these keys', (t) => {
    const keys = [DOC_KEY, LEGACY_NAME_KEY, LEGACY_INTENSITY_KEY];
    const esc = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    // A real accessor call with the key as a literal argument, or the key reached
    // as a storage property. Both are reads/writes of the FACT; `var customName`
    // is not.
    const access = new RegExp(
      `(?:getItem|setItem|removeItem)\\s*\\(\\s*['"\`](${esc})['"\`\\s,)]`
      + `|localStorage\\s*\\[\\s*['"\`](${esc})['"\`]`
      + `|localStorage\\s*\\.\\s*(${esc})\\b`,
      'g');

    const roots = ['src', 'js', 'Utils'];
    const skipDirs = new Set(['node_modules', 'public', 'dist', '.git']);
    const offenders = [];
    let scanned = 0;

    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (skipDirs.has(entry.name)) continue;
          walk(path.join(dir, entry.name));
          continue;
        }
        const full = path.join(dir, entry.name);
        const rel = path.relative(ROOT, full);
        if (OWNER_REL === rel) continue;                       // the owner
        if (/\.tests\.js$/.test(entry.name)) continue;          // the suite may name them
        if (!/\.(mjs|js|html)$/.test(entry.name)) continue;
        scanned++;
        const text = fs.readFileSync(full, 'utf8');
        access.lastIndex = 0;
        let m;
        while ((m = access.exec(text)) !== null) {
          const line = text.slice(0, m.index).split('\n').length;
          offenders.push(`${rel}:${line} (${m[0].trim()})`);
        }
      }
    };
    for (const r of roots) { const d = path.join(ROOT, r); if (fs.existsSync(d)) walk(d); }

    t.assert(scanned > 200,
      `the ownership sweep scanned a real corpus, not an empty one (${scanned} files — a shrunk scan would pass vacuously)`);
    t.assert(offenders.length === 0,
      `no storage access to the custom-activity keys outside ${OWNER_REL}`
      + (offenders.length ? `\n      ${offenders.join('\n      ')}` : ''));

    // Anti-no-op: the detector must still be able to fire. Probed against the shape a
    // NEW offender actually has — a literal key in a storage accessor — because that
    // is what a re-implementing reader writes. (The owner itself is exempt by path
    // AND writes through constants, so it is deliberately NOT the probe: it would
    // prove nothing about the detector.)
    access.lastIndex = 0;
    t.assert(access.test(`localStorage.getItem('${LEGACY_NAME_KEY}')`),
      'the sweep fires on a legacy-key read');
    access.lastIndex = 0;
    t.assert(access.test(`localStorage.setItem("${DOC_KEY}", v)`),
      'the sweep fires on a canonical-key write');
    access.lastIndex = 0;
    t.assert(access.test(`window.localStorage.removeItem('${LEGACY_INTENSITY_KEY}')`),
      'the sweep fires on a legacy-key removal');
    access.lastIndex = 0;
    t.assert(access.test(`localStorage[${JSON.stringify(DOC_KEY)}] = v`),
      'the sweep fires on a computed-property access');
    access.lastIndex = 0;
    t.assert(!access.test('localStorage.getItem(activity_Label)'),
      '…and does NOT fire on an unrelated key (a detector that matches everything proves nothing)');
    access.lastIndex = 0;
    t.assert(!access.test('var customActivityName = readTheName();'),
      '…nor on a same-named local identifier, which is not a storage access');

    // …and the account scope, which is a LIST not an access, so the sweep above
    // cannot see it. Asserted here because the migration made it load-bearing.
    const storageSrc = fs.readFileSync(path.join(ROOT, 'js/trip-dialed-storage.mjs'), 'utf8');
    t.assert(storageSrc.includes(`'${DOC_KEY}'`),
      'the canonical key is listed as per-account scoped (a missing entry would leak it across accounts on a shared device)');
    t.assert(storageSrc.includes(`'${LEGACY_NAME_KEY}'`) && storageSrc.includes(`'${LEGACY_INTENSITY_KEY}'`),
      'the legacy pair is still listed, or an old device would lose it at sign-out');

    // The key NAME must have exactly one declaration. `TD_CUSTOM_ACTIVITY_KEY` was a
    // second one, dead the moment the designer stopped reading storage directly.
    const nameDeclarations = [];
    const nameScan = roots.reduce((acc, r) => acc.concat(walkNames(path.join(ROOT, r))), [])
      .filter((rel) => rel !== OWNER_REL && !/\.tests\.js$/.test(rel));
    function walkNames(dir) {
      const out = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (skipDirs.has(entry.name)) continue;
          out.push(...walkNames(path.join(dir, entry.name)));
          continue;
        }
        if (!/\.(mjs|js|html)$/.test(entry.name) || /\.tests\.js$/.test(entry.name)) continue;
        const text = fs.readFileSync(path.join(dir, entry.name), 'utf8');
        if (/TD_CUSTOM_ACTIVITY_KEY/.test(text)) out.push(path.relative(ROOT, path.join(dir, entry.name)));
      }
      return out;
    }
    nameDeclarations.push(...nameScan);
    t.assert(nameDeclarations.length === 0,
      'no surface re-declares the canonical key name (TD_CUSTOM_ACTIVITY_KEY)'
      + (nameDeclarations.length ? ` — found in ${nameDeclarations.join(', ')}` : ''));
  });

  // 6. The consumers. Each one is a place the old split was OBSERVABLE, so each is
  //    named: the fact that these paths exist at all is the regression.
  await tester.group('6. every migrated consumer reads the owner, none reads storage', (t) => {
    const consumers = [
      'src/panels/ActivitiesConfigPanel.mjs',
      'src/panels/CustomActivityPackPanel.mjs',
      'src/panels/GearOptimizerPanel.mjs',
      'src/panels/HistoryPanel.mjs',
      'src/panels/MapPanel.mjs',
      'src/panels/SavedRoutesPanel.mjs',
      'src/components/GearEditDialog.html',
      'js/route-importer.mjs',
      'js/views/trip-designer/presets.mjs',
      'js/views/trip-designer/activity.mjs'
    ];
    for (const rel of consumers) {
      const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      const direct = new RegExp(`(get|set|remove)Item\\s*\\(\\s*['"\`](?:${DOC_KEY}|${LEGACY_NAME_KEY}|${LEGACY_INTENSITY_KEY})`).test(code);
      t.assert(!direct, `${rel} has no direct access to the custom-activity keys`);
      t.assert(/CustomActivity\.read\s*\(|CustomActivity\.save\s*\(|tdLoadCustomActivity\s*\(|tdSaveCustomActivity\s*\(/.test(code),
        `${rel} reaches the definition through the owner`);
    }

    // The designer's own helpers must be DELEGATES, not a fourth storage path: they
    // are the functions two other surfaces already call, so a re-implementation here
    // is exactly the drift.
    const designer = fs.readFileSync(path.join(ROOT, 'js/views/trip-designer/activity.mjs'), 'utf8');
    t.assert(/tdDeleteCustomActivity[\s\S]{0,600}?tdSaveCustomActivity\s*\(\s*null\s*\)/.test(designer),
      'deleting the custom activity goes through the one writer (save(null)), so both key families go together');
    t.assert(/tdHasCustomActivity[\s\S]{0,400}?tdLoadCustomActivity\s*\(/.test(designer),
      'hasCustomActivity asks the owner rather than consulting a second store');

    // The shell must load the owner, or every inlined consumer resolves the bridge
    // to undefined and each silently falls back to its own answer.
    const shell = fs.readFileSync(path.join(ROOT, 'src/views/index-shell.html'), 'utf8');
    t.assert(/import\s+['"]\/js\/custom-activity\.mjs['"]/.test(shell),
      'index-shell.html loads the owner as a module script (inlined includes cannot import — PR-SEP-91)');

    // D21: the second panel is declared. It was registered and in the Preferences
    // icon map while being declared nowhere, which is where a duplicate writer hides.
    t.assert(/registerPanel\('activities-config', window\.ActivitiesConfigPanel\)/.test(shell),
      'the Activities config panel is registered directly in the shell (no plugin declaration needed)');
    t.assert(/registerPanel\('custom-activity-pack', window\.CustomActivityPackPanel\)/.test(shell),
      'and the Custom Activity Pack panel is registered directly in the shell too (both remain valid entry points; neither owns the activity)');
  });

  const ok = tester.report();
  if (!ok) process.exit(1);
}

runTests().catch((err) => {
  console.error('custom-activity.tests.js crashed:', (err && err.stack) || err);
  process.exit(1);
});
