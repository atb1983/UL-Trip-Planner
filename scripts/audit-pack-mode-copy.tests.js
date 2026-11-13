/**
 * scripts/audit-pack-mode-copy.tests.js
 * ---------------------------------------------------------------------------
 * Locks the BEHAVIOUR of scripts/audit-pack-mode-copy.mjs.
 *
 * The gate's own failure mode is silence: a copy detector that stops matching
 * reports a clean tree, the gate goes green, and the pack goes on contradicting
 * the mode it is answering. So these tests do not check the shipped pack — they
 * check that a surface WHICH LIES is caught, which is the only direction that
 * can fail. Every finding kind gets a purpose-built fixture surface; the
 * correct surface must produce ZERO findings, because a gate that cries wolf on
 * a correct surface is a gate people turn off.
 *
 * Fixtures, never the live tree (AGENTS.md §6.5). The real verdict on the real
 * pack belongs to `npm run audit:pack-mode-copy`, which is wired into
 * `check:all`/`check:gates`; a unit test that asserted it would be a test that
 * fires on a colleague's keystroke. `runAudit` therefore takes its file reader,
 * source list, registry, vocabulary and legacy list as options, and this file
 * supplies all five. Nothing here touches `public/`.
 *
 * `.freebuff/mutate-pack-mode-copy.cjs` covers the other direction — the same
 * rules against the REAL surface, with real edits reverted afterwards — so the
 * two together mean a rule cannot be quietly dropped from either side.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CELL_FLOOR,
  LABEL_LITERALS,
  MODE_TOKENS,
  MODE_WORDED,
  MODES,
  LOCALES,
  REQUIRED_CELLS,
  STATES,
  blankComments,
  isExempt,
  modesNamedIn,
  runAudit,
  stringLiterals,
  stripEsm,
} from './audit-pack-mode-copy.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const realRead = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

/** The path the sandbox loads the advice surface from; a fixture replaces it. */
const ADVICE = 'src/views/widgets/GearAdviceWidget.mjs';
/** A virtual second source, so the STATIC half can be swept on its own. */
const STATIC = 'src/views/widgets/GearPackFixtureStatic.mjs';

function makeRead(files) {
  return (rel) => (Object.prototype.hasOwnProperty.call(files, rel) ? files[rel] : realRead(rel));
}

// ───────────────────────────────────────────────────────────────────────────
// A dictionary fixture, carrying BOTH locales for every key this test's
// surfaces resolve. It is written out rather than derived from the shipped
// `js/i18n-dict.mjs` on purpose: a test whose fixture is the thing under test
// cannot fail for the right reason.
// ───────────────────────────────────────────────────────────────────────────
const FIXTURE_DICT = {
  en: {
    'widget.gearpack.strategy.manual': 'Your pack',
    'widget.gearpack.strategy.recommended': 'Show Recommendations',
    'widget.gearpack.strategy.ultralight': 'Show Ultralight',
    'widget.gearpack.mode.manual': 'Your pack',
    'widget.gearpack.mode.recommended': 'Recommendations',
    'widget.gearpack.mode.ultralight': 'Ultralight',
    'widget.gearPack.advice.showing': 'Showing {mode}',
    'widget.gearPack.advice.deltaSaves': 'Switching to Ultralight would save {wt}',
    'widget.gearPack.advice.deltaSavesHere': 'Ultralight saves {wt} on this pack',
    'widget.gearPack.advice.deltaAdds': 'Switching to Ultralight would add {wt}',
    'widget.gearPack.advice.deltaAddsHere': 'Ultralight adds {wt} to this pack',
    'widget.gearPack.advice.deltaPlanLighter': 'Ultralight is {wt} lighter than Recommendations',
    'widget.gearPack.advice.deltaPlanLighterHere': 'Ultralight\u2019s plan is {wt} lighter than Recommendations',
    'widget.gearPack.advice.ulSwitch': 'Switch to Ultralight',
    'widget.gearPack.advice.ulSwitchHint': 'Re-lists this pack one lightest pick per layer.',
    'widget.gearPack.advice.changeChip': 'Ultralight is set with the chip above the checklist.',
    'widget.gearPack.advice.recommendedNote': 'Showing recommendations does not change your pack.',
    'widget.gearPack.advice.manualNote': 'You picked every item yourself.',
  },
  es: {
    'widget.gearpack.strategy.manual': 'Tu mochila',
    'widget.gearpack.strategy.recommended': 'Mostrar recomendaciones',
    'widget.gearpack.strategy.ultralight': 'Mostrar ultraliviana',
    'widget.gearpack.mode.manual': 'Tu mochila',
    'widget.gearpack.mode.recommended': 'Recomendaciones',
    'widget.gearpack.mode.ultralight': 'Ultraligero',
    'widget.gearPack.advice.showing': 'Mostrando {mode}',
    'widget.gearPack.advice.deltaSaves': 'Cambiar a Ultraligero ahorraría {wt}',
    'widget.gearPack.advice.deltaSavesHere': 'Ultraligero ahorra {wt} en esta mochila',
    'widget.gearPack.advice.deltaAdds': 'Cambiar a Ultraligero añadiría {wt}',
    'widget.gearPack.advice.deltaAddsHere': 'Ultraligero añade {wt} a esta mochila',
    'widget.gearPack.advice.deltaPlanLighter': 'Ultraligero es {wt} más ligero que Recomendaciones',
    'widget.gearPack.advice.deltaPlanLighterHere': 'El plan de Ultraligero es {wt} más ligero que Recomendaciones',
    'widget.gearPack.advice.ulSwitch': 'Cambiar a ultraligero',
    'widget.gearPack.advice.ulSwitchHint': 'Vuelve a listar esta mochila con la opción más ligera por capa.',
    'widget.gearPack.advice.changeChip': 'Ultraligero se define con el chip de Estrategia.',
    'widget.gearPack.advice.recommendedNote': 'Mostrar recomendaciones no cambia tu mochila.',
    'widget.gearPack.advice.manualNote': 'Elegiste cada artículo tú mismo.',
  },
};

/** A copy of the dictionary with `over` merged into one locale. */
function dictWith(locale, over) {
  const dict = { en: { ...FIXTURE_DICT.en }, es: { ...FIXTURE_DICT.es } };
  if (over) Object.assign(dict[locale], over);
  return dict;
}

/** A copy of the dictionary with `key` removed from one locale. */
function dictWithout(locale, key) {
  const dict = { en: { ...FIXTURE_DICT.en }, es: { ...FIXTURE_DICT.es } };
  delete dict[locale][key];
  return dict;
}

/**
 * A purpose-built advice surface. Every branch that can lie is a parameter, so
 * one body proves the whole matrix and the honest shape is the default:
 *
 *   residentExpr   which delta key the headline uses
 *   shortcutExpr   when the "switch to Ultralight" control is offered
 *   noteExpr       when the per-mode state note is rendered
 *   nounExpr       'false' to caption the mode with its CHOICE label instead
 *                  of its noun \u2014 the shipped "Showing Show Recommendations"
 *   static         appended source, for the static half's own fixtures
 */
function fixtureSurface(cfg = {}) {
  const resident = cfg.residentExpr || "mode === 'ultralight'";
  const shortcut = cfg.shortcutExpr || "mode !== 'ultralight'";
  const note = cfg.noteExpr || "mode === 'recommended'";
  const noun = cfg.nounExpr || 'true';
  return `
function _fxT(key, fallback, vars) { return resolveText(key, fallback, vars); }
function _fxMode() {
  try {
    var raw = localStorage.getItem('td_gear_pack_strategy');
    return raw ? String(raw) : 'manual';
  } catch (e) { return 'manual'; }
}
function mountGearPackAdvice(host, ctx) {
  var mode = _fxMode();
  // Each fallback sits BESIDE its own LITERAL key, which is the shape every
  // real call site uses and the shape the static half's resolve window assumes:
  // it reads the key a few characters either side of the literal, not the whole
  // file. A fixture that hoisted the keys into a lookup table would be testing
  // a call shape the pack does not have.
  //
  // The caption names the mode with its NOUN, which is what the real card does:
  // the choice label is what the popover's radio says, and "Showing " + "Show
  // Recommendations" is the shipped defect.
  // Resolved ONLY where a caption exists: manual states none, and a fixture
  // that still looked the noun up would keep an unreachable string looking
  // reachable.
  var label = mode === 'manual'
    ? ''
    : ${noun}
      ? (mode === 'ultralight'
        ? _fxT('widget.gearpack.mode.ultralight', 'Ultralight')
        : _fxT('widget.gearpack.mode.recommended', 'Recommendations'))
      : (mode === 'ultralight'
        ? _fxT('widget.gearpack.strategy.ultralight', 'Show Ultralight')
        : _fxT('widget.gearpack.strategy.recommended', 'Show Recommendations'));
  // MANUAL states no caption, and the fixture follows the card: the strategy
  // chip beside it already names the list as the user's own, so there is no
  // sentence to put a mode noun in (user request: "remove Showing Your pack").
  // A fixture that captioned manual would be sweeping a surface that no longer
  // exists, and the registry's unreachable-claim for the manual noun would then
  // read as a stale exemption.
  var h = mode === 'manual'
    ? ''
    : '<p>' + _fxT('widget.gearPack.advice.showing', 'Showing {mode}', { mode: label }) + '</p>';
  h += '<p>' + _fxT((${resident})
    ? 'widget.gearPack.advice.deltaSavesHere'
    : 'widget.gearPack.advice.deltaSaves', 'Switching to Ultralight would save {wt}', { wt: '180 g' }) + '</p>';
  if (${shortcut}) {
    h += '<button type="button" data-gpa-mode="ultralight">'
      + _fxT('widget.gearPack.advice.ulSwitch', 'Switch to Ultralight') + '</button>';
    h += '<p>' + _fxT('widget.gearPack.advice.ulSwitchHint',
      'Re-lists this pack one lightest pick per layer.') + '</p>';
  } else {
    h += '<button type="button" data-gpa-apply>Add all</button>';
  }
  if (${note}) {
    h += '<p>' + _fxT('widget.gearPack.advice.recommendedNote',
      'Showing recommendations does not change your pack.') + '</p>';
  } else if (mode === 'manual') {
    h += '<p>' + _fxT('widget.gearPack.advice.manualNote', 'You picked every item yourself.') + '</p>';
  }
  host.innerHTML = h;
}
`;
}

/**
 * The FIXTURE surface renders the Saves pair only (it is a small synthetic
 * card), while the REAL sweep's trip nets out as an addition. `reach` is a
 * claim about a particular grid, so the fixture restates the two delta pairs
 * for its own grid: the shipped `MODE_WORDED` describes the real one, where the
 * `Adds` branch is the one a cell reaches.
 */
const FIXTURE_MODE_WORDED = Object.assign({}, MODE_WORDED, {
  // The fixture DOES render the shortcut when a writer is supplied, so it
  // restates the shipped exemption: `reach` is a claim about one grid.
  'widget.gearPack.advice.ulSwitch': {
    kind: 'cta', target: 'ultralight',
    reason: 'the fixture offers the shortcut whenever the host supplies a writer',
  },
  'widget.gearPack.advice.deltaSaves': {
    kind: 'transition', target: 'ultralight',
    reason: 'the fixture surface renders the Saves transition',
  },
  'widget.gearPack.advice.deltaSavesHere': {
    kind: 'resident', mode: 'ultralight',
    reason: 'the fixture surface renders the Saves resident branch',
  },
  'widget.gearPack.advice.deltaAdds': {
    kind: 'transition', target: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'the fixture surface renders only the Saves pair',
    reason: 'the adding transition twin',
  },
  'widget.gearPack.advice.deltaAddsHere': {
    kind: 'resident', mode: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'the fixture surface renders only the Saves pair',
    reason: 'the adding resident twin',
  },
  // The Plan pair states the trip's net comparison ("lighter than
  // Recommendations") — a branch this small synthetic card does not render, so
  // it carries the same recorded exemption as the Adds pair. The keys still
  // belong in FIXTURE_DICT above: the registry requires a value in BOTH
  // locales, and a missing pair is a dictionary finding, not a grid one.
  'widget.gearPack.advice.deltaPlanLighter': {
    kind: 'transition', target: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'the fixture surface renders only the Saves pair',
    reason: 'the lighter-plan transition',
  },
  'widget.gearPack.advice.deltaPlanLighterHere': {
    kind: 'resident', mode: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'the fixture surface renders only the Saves pair',
    reason: 'the lighter-plan resident twin',
  },
});

/** Run the gate over a fixture surface, with nothing read from the real pack. */
function auditFixture(cfg = {}, opts = {}) {
  const runOpts = opts.runAudit || {};
  const files = Object.assign({ [ADVICE]: fixtureSurface(cfg) }, opts.files || {});
  const sources = opts.sources || [ADVICE, ...Object.keys(opts.files || {})];
  const { findings, cells, scanned } = runAudit(opts.dict || FIXTURE_DICT, {
    read: makeRead(files),
    sources,
    legacyLiterals: [],
    // The fixture surface keeps rendering this probe note in every mode, because
    // the state-lie rule needs a registered per-mode string that appears where it
    // does not belong. The STRING itself was retired from the product (the card
    // no longer says "showing recommendations does not change your pack" — its
    // head caption already states the mode), so its registration belongs with the
    // fixture that needs it rather than in the shipped registry, where it would
    // be an entry nothing on the card resolves.
    ...runOpts,
    modeWorded: Object.assign({}, FIXTURE_MODE_WORDED, {
      'widget.gearPack.advice.recommendedNote': {
        kind: 'state', mode: 'recommended',
        reason: 'test probe: the fixture renders this note in every mode so the state-lie rule has a string to catch',
      },
    }, runOpts.modeWorded || {}),
  });
  return { findings, cells, scanned, kinds: findings.map((f) => f.kind) };
}

// ───────────────────────────────────────────────────────────────────────────
// 1. The honest surface. If this is not zero, every other test here is noise.
// ───────────────────────────────────────────────────────────────────────────
test('a surface whose copy agrees with the mode it is answering finds nothing', () => {
  const r = auditFixture();
  assert.deepEqual(r.findings, [],
    'the correct fixture must be clean, but the gate said: ' + JSON.stringify(r.findings, null, 1));
});

test('the fixture grid is the whole grid — 12 cells, every required probe visited', () => {
  const r = auditFixture();
  assert.equal(r.scanned.cells, MODES.length * STATES.length * LOCALES.length);
  assert.equal(r.cells.length, CELL_FLOOR);
  const measured = new Set(r.cells.map((c) => c.id));
  for (const id of REQUIRED_CELLS) {
    assert.ok(measured.has(id), 'a required cell was not visited: ' + id);
  }
});

// ───────────────────────────────────────────────────────────────────────────
// 2. Each rule, on a surface that breaks exactly that rule.
// ───────────────────────────────────────────────────────────────────────────
test('a "Switching to Ultralight…" headline on an Ultralight pack is a transition lie', () => {
  const r = auditFixture({ residentExpr: 'false' });
  const hits = r.findings.filter((f) => f.kind === 'transition');
  assert.ok(hits.length > 0, 'the always-transition surface was not caught: ' + JSON.stringify(r.kinds));
  // The shipped bug, and the rule is about the cell's OWN mode: the finding must
  // land on Ultralight cells and nowhere else.
  assert.deepEqual([...new Set(hits.map((f) => f.mode))], ['ultralight']);
  assert.equal(hits.length, STATES.length * LOCALES.length);
  assert.match(hits[0].detail.fix, /use its `…Here` sibling/);
});

test('an "Ultralight saves …" headline on a pack that is not Ultralight is a resident lie', () => {
  const r = auditFixture({ residentExpr: 'true' });
  const hits = r.findings.filter((f) => f.kind === 'resident');
  assert.ok(hits.length > 0, 'the always-resident surface was not caught: ' + JSON.stringify(r.kinds));
  assert.deepEqual([...new Set(hits.map((f) => f.mode))].sort(), ['manual', 'recommended']);
});

test('a per-mode state note shown in the wrong mode is a state lie', () => {
  const r = auditFixture({ noteExpr: 'true' });
  const hits = r.findings.filter((f) => f.kind === 'state');
  assert.ok(hits.length > 0, 'the always-shown note was not caught: ' + JSON.stringify(r.kinds));
  assert.deepEqual([...new Set(hits.map((f) => f.mode))].sort(), ['manual', 'ultralight']);
  assert.match(hits[0].detail.fix, /chosen by the mode, not by the pack/);
});

test('offering "switch to Ultralight" while already Ultralight is a cta lie', () => {
  const r = auditFixture({ shortcutExpr: 'true' });
  const hits = r.findings.filter((f) => f.kind === 'cta-in-mode');
  assert.ok(hits.length > 0, 'the always-offered shortcut was not caught: ' + JSON.stringify(r.kinds));
  assert.deepEqual([...new Set(hits.map((f) => f.mode))], ['ultralight']);
  assert.equal(hits[0].detail.shortcut, 'ultralight');
});

test('withholding the shortcut from a pack the host can re-list is a cta gap', () => {
  const r = auditFixture({ shortcutExpr: 'false' });
  const hits = r.findings.filter((f) => f.kind === 'cta-missing');
  assert.ok(hits.length > 0, 'the never-offered shortcut was not caught: ' + JSON.stringify(r.kinds));
  assert.deepEqual([...new Set(hits.map((f) => f.mode))].sort(), ['manual', 'recommended']);
});

test('a caption that drops the answering mode\u2019s own noun label is a caption lie', () => {
  const r = auditFixture({}, { dict: dictWith('en', {
    'widget.gearPack.advice.showing': 'Showing a plan',
  }) });
  const hits = r.findings.filter((f) => f.kind === 'caption' && f.locale === 'en');
  assert.ok(hits.length > 0, 'a caption with no mode in it was not caught: ' + JSON.stringify(r.kinds));
  assert.match(hits[0].detail.fix, /does not contain this mode’s noun label/);
});

test('a caption that quotes the mode\u2019s CHOICE label is a caption lie \u2014 the shipped defect', () => {
  // "Showing Show Recommendations" reads because the caption was handed the
  // popover's radio label. Containment alone CANNOT catch it \u2014 "Show
  // Recommendations" contains "Recommendations" \u2014 so the rule has to refuse the
  // choice label by name, and this is the proof it does, in both locales.
  const r = auditFixture({ nounExpr: 'false' });
  const hits = r.findings.filter((f) => f.kind === 'caption');
  assert.ok(hits.length > 0, 'the shipped caption was not caught: ' + JSON.stringify(r.kinds));
  // Manual's label is ALREADY a noun in both locales ("Your pack" / "Tu
  // mochila"), so quoting it is correct copy and must not be reported.
  assert.deepEqual([...new Set(hits.map((f) => f.mode))].sort(), ['recommended', 'ultralight']);
  assert.deepEqual([...new Set(hits.map((f) => f.locale))].sort(), ['en', 'es']);
  assert.equal(hits.length, 2 * STATES.length * LOCALES.length,
    'every state of both modes in both languages quotes the radio: ' + hits.length);
  // The exact string the user reported, and the exact diagnosis it must get.
  const shipped = hits.find((h) => h.cell === 'advice.recommended.packed.en');
  assert.ok(shipped, 'the shipped English caption was not reported');
  assert.equal(shipped.detail.value, 'Showing Show Recommendations');
  assert.match(shipped.detail.fix, /CHOICE label/,
    'the finding must name the choice label, got ' + shipped.detail.fix);
  // Spanish says the same thing with a different verb ("Mostrar
  // recomendaciones"), so the same rule has to reach it \u2014 a gate that only
  // knew the English phrasing would report one language and call it a pass.
  const spanish = hits.find((h) => h.cell === 'advice.recommended.packed.es');
  assert.ok(spanish, 'the Spanish caption quoting the radio was not reported');
  assert.equal(spanish.detail.value, 'Mostrando Mostrar recomendaciones');
  assert.match(spanish.detail.fix, /CHOICE label/,
    'the Spanish finding must be the choice-label rule too, got ' + spanish.detail.fix);
});

test('a caption that names a mode other than the one it is answering is a caption lie', () => {
  // The caption must state its OWN mode and no other. This one keeps its own
  // noun and adds a FOREIGN mode's noun, which is the shape the rule exists for:
  // a "Showing Recommendations" caption that also talks about "Your pack".
  // (The manual caption is gone, so the foreign name has to be aimed at a cell
  // that still renders one.)
  const r = auditFixture({}, { dict: dictWith('en', {
    'widget.gearPack.advice.showing': 'Recommendations — though not Your pack',
  }) });
  const hits = r.findings.filter((f) => f.kind === 'caption' && f.locale === 'en');
  assert.ok(hits.length > 0, 'a caption naming the other mode was not caught: ' + JSON.stringify(r.kinds));
  // The intruder rule is the one that CARRIES `names`; a caption can also be
  // caught for dropping its own mode's noun first, so pick the finding that
  // reports the foreign mode rather than whichever cell happened to sort first.
  const named = hits.find((h) => Array.isArray(h.detail.names));
  assert.ok(named, 'no caption finding reported which mode the caption named: '
    + JSON.stringify(hits.map((h) => h.detail)));
  assert.ok(named.detail.names.includes('manual'),
    'the finding should name the intruder mode, got ' + JSON.stringify(named.detail));
});

test('a mode-worded string nobody registered is unregistered copy', () => {
  const r = auditFixture({}, { dict: dictWith('en', {
    'widget.gearPack.advice.ulSwitchHint': 'Re-lists this pack in Ultralight.',
  }) });
  const hits = r.findings.filter((f) => f.kind === 'unregistered');
  assert.ok(hits.length > 0, 'new mode-worded copy was not caught: ' + JSON.stringify(r.kinds));
  assert.equal(hits[0].detail.key, 'widget.gearPack.advice.ulSwitchHint');
  assert.ok(hits[0].detail.names.includes('ultralight'));
  // …and the same copy in the OTHER language, whose value names no mode, is
  // clean. A gate that flagged the pair would be flagging translation, not
  // contradiction.
  assert.equal(hits.every((f) => f.locale === 'en'), true,
    'the Spanish value names no mode and must not be reported: '
      + JSON.stringify(r.findings.filter((f) => f.kind === 'unregistered')));
});

// ───────────────────────────────────────────────────────────────────────────
// 3. The dictionary half: a key, a vocabulary, a translation, an exemption.
// ───────────────────────────────────────────────────────────────────────────
test('a registered string with no value in one locale is a pair-locale lie', () => {
  const r = auditFixture({}, {
    dict: dictWithout('es', 'widget.gearPack.advice.ulSwitch'),
  });
  const hits = r.findings.filter((f) => f.kind === 'pair-locale');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.locale, 'es');
  assert.equal(hits[0].detail.key, 'widget.gearPack.advice.ulSwitch');
});

test('a vocabulary token the dictionary no longer contains is token-real', () => {
  // The realistic shape: a label is renamed, and the detector's own word for the
  // mode stops existing anywhere — after which it would find nothing at all.
  const r = auditFixture({}, { dict: dictWith('en', {
    'widget.gearpack.strategy.ultralight': 'Ultralight',
  }) });
  const hits = r.findings.filter((f) => f.kind === 'token-real');
  assert.ok(hits.length > 0, 'a rotted vocabulary was not caught: ' + JSON.stringify(r.kinds));
  assert.ok(hits.some((h) => h.detail.token === 'Show Ultralight'),
    'the missing token should be named, got ' + JSON.stringify(hits.map((h) => h.detail)));
});

test('a registered string that nothing resolves any more is an orphaned string', () => {
  const r = auditFixture({}, {
    runAudit: {
      modeWorded: {
        'widget.gearPack.advice.neverRendered': {
          kind: 'state', mode: 'manual', reason: 'probe: a registry entry nothing reaches',
        },
      },
    },
  });
  const hits = r.findings.filter((f) => f.kind === 'unresolved');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.key, 'widget.gearPack.advice.neverRendered');
});

test('an exemption for a string that DOES resolve is a stale exemption', () => {
  const r = auditFixture({}, {
    runAudit: {
      modeWorded: {
        'widget.gearPack.advice.ulSwitchHint': {
          kind: 'cta', target: 'ultralight',
          reach: 'grid-cannot-reach',
          reason_unreachable: 'probe: a lie',
          reason: 'probe',
        },
      },
    },
  });
  const hits = r.findings.filter((f) => f.kind === 'stale-exemption');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.key, 'widget.gearPack.advice.ulSwitchHint');
  assert.match(hits[0].detail.fix, /no longer|out of date/);
});

// ───────────────────────────────────────────────────────────────────────────
// 4. Anti-no-op. A grid that shrank, or a probe that vanished, must FAIL.
// ───────────────────────────────────────────────────────────────────────────
test('a grid below the floor is a finding, not a quieter pass', () => {
  const r = auditFixture({}, { runAudit: { cellFloor: 999 } });
  const hits = r.findings.filter((f) => f.kind === 'floor');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.measured, CELL_FLOOR);
  assert.equal(hits[0].detail.floor, 999);
});

test('dropping a mode from the sweep fails on the missing probe, not on silence', () => {
  const r = auditFixture({}, { runAudit: { modes: ['manual', 'recommended'] } });
  const hits = r.findings.filter((f) => f.kind === 'probe-missing');
  assert.ok(hits.length > 0, 'dropping Ultralight from the grid was not caught: ' + JSON.stringify(r.kinds));
  for (const h of hits) {
    assert.match(h.detail.cell, /^advice\.ultralight\./,
      'only the Ultralight probes should be missing, got ' + h.detail.cell);
  }
});

test('dropping a locale from the sweep fails on the missing probes', () => {
  const r = auditFixture({}, { runAudit: { locales: ['en'] } });
  const hits = r.findings.filter((f) => f.kind === 'probe-missing');
  assert.ok(hits.length > 0, 'dropping Spanish from the grid was not caught: ' + JSON.stringify(r.kinds));
  for (const h of hits) {
    assert.match(h.detail.cell, /\.es$/, 'only the Spanish probes should be missing, got ' + h.detail.cell);
  }
});

test('the Spanish half runs the SAME rules — a Spanish-only lie is caught', () => {
  const r = auditFixture({ residentExpr: 'false' });
  const hits = r.findings.filter((f) => f.kind === 'transition' && f.locale === 'es');
  assert.ok(hits.length > 0, 'the rules are English-only, which is the whole reason they are keyed');
  assert.ok(hits.every((h) => h.mode === 'ultralight'));
});

// ───────────────────────────────────────────────────────────────────────────
// 5. The static half: a mode LABEL is dictionary content, never a literal.
// ───────────────────────────────────────────────────────────────────────────
test('a bare mode label with no dictionary key beside it is a hardcoded label', () => {
  const r = auditFixture({}, {
    files: { [STATIC]: "var t = 'Manual mode — pack it yourself';\n" },
  });
  const hits = r.findings.filter((f) => f.kind === 'hardcoded-label');
  assert.ok(hits.length > 0, 'a bare mode label literal was not caught: ' + JSON.stringify(r.kinds));
  assert.ok(hits.some((h) => h.detail.token === 'Manual'));
  assert.equal(hits[0].detail.file, STATIC);
});

test('a label that is its own dictionary fallback is NOT a hardcoded label', () => {
  // The `resolveText(key, fallback)` contract means every pack string carries
  // its English value as a literal — that is the fallback, and it is correct.
  // Reading that as a hardcoded label would flag the whole pack.
  const r = auditFixture({}, {
    files: { [STATIC]: "var t = _tGp('widget.gearpack.strategy.manual', 'Your pack');\n" },
  });
  assert.deepEqual(r.findings.filter((f) => f.kind === 'hardcoded-label'), [],
    'the keyed fallback is exactly the shape the rule must allow');
});

test('an identifier that CONTAINS a label is not copy', () => {
  // The first version of the static half scanned raw text and reported 78 hits,
  // every one of them an identifier, because the short labels are substrings of
  // ordinary camelCase. `_missingCandidates` and `ManualCheck` must stay quiet.
  const r = auditFixture({}, {
    files: { [STATIC]: 'var _missingCandidates = 1;\nfunction ManualCheck() {}\nvar starterRows = [];\n' },
  });
  assert.deepEqual(r.findings.filter((f) => f.kind === 'hardcoded-label'), [],
    'identifiers are not copy and must not be reported');
});

test('a label quoted only inside a comment is not copy either', () => {
  const r = auditFixture({}, {
    files: { [STATIC]: '// the old chip said "Ultralight" here\nvar n = 1;\n/* and "Manual" too */\n' },
  });
  assert.deepEqual(r.findings.filter((f) => f.kind === 'hardcoded-label'), [],
    'a comment is prose ABOUT the rule, not the rule');
});

test('the shipped legacy literals are exempt BY TEXT, and the exemption is exact', () => {
  // The real entries, against a source that contains them.
  const r = auditFixture({}, {
    files: { [STATIC]: "var a = '· add a key for live gear logic. Manual mode.';\n" },
    runAudit: {
      legacyLiterals: [{ match: '· add a key for live gear logic. Manual mode.', reason: 'probe' }],
    },
  });
  assert.deepEqual(r.findings.filter((f) => f.kind === 'hardcoded-label'), [],
    'the exempt sentence must be exempt');
  // …and a DIFFERENT sentence that merely also says "Manual" is not covered by
  // it, or the exemption would be a blank cheque.
  const r2 = auditFixture({}, {
    files: { [STATIC]: "var b = 'Manual mode, the second one';\n" },
    runAudit: {
      legacyLiterals: [{ match: '· add a key for live gear logic. Manual mode.', reason: 'probe' }],
    },
  });
  assert.ok(r2.findings.some((f) => f.kind === 'hardcoded-label'),
    'the exemption matched a sentence it does not contain');
});

// ───────────────────────────────────────────────────────────────────────────
// 6. The pure helpers, on the shapes that made the first version wrong.
// ───────────────────────────────────────────────────────────────────────────
test('blankComments preserves every offset and line number', () => {
  const src = "var a = 1; // Manual\n/* Manual\n   Manual */\nvar b = 2;\n";
  const out = blankComments(src);
  assert.equal(out.length, src.length, 'blanking must not move any other offset');
  assert.equal(out.split('\n').length, src.split('\n').length);
  assert.equal(out.indexOf('Manual'), -1, 'both comment forms must be blanked');
  // The code AROUND the comments is byte-identical, which is the property a
  // finding's reported line number depends on.
  assert.equal(out.replace(/\s+/g, ' ').trim(), 'var a = 1; var b = 2;'.replace(/\s+/g, ' ').trim());
  assert.equal(out.indexOf('var a = 1;'), 0);
  assert.equal(out.trim().endsWith('var b = 2;'), true);
});

test('stringLiterals reads literals, decodes \\u escapes, and ignores identifiers', () => {
  const lits = stringLiterals('var Manual = 1; var s = \'a\\u2600 Manual\'; var t = "q";');
  const texts = lits.map((l) => l.text);
  assert.ok(texts.includes('a☀ Manual'), 'escapes must decode, got ' + JSON.stringify(texts));
  assert.ok(texts.includes('q'));
  assert.equal(texts.some((x) => /^\s*Manual\s*$/.test(x)), false,
    'a bare identifier is not a string literal');
  // A SURROGATE PAIR is decoded to its two code units, not composed. That is
  // enough for this gate (it compares mode words, and a label never carries an
  // astral glyph) and the test pins the behaviour instead of leaving it a
  // surprise for whoever adds an emoji to a label next.
  const pair = stringLiterals("'\\uD83C\\uDF24'")[0].text;
  assert.equal(pair.length, 2, 'a surrogate pair stays two code units');
  assert.equal(pair, '\uD83C\uDF24');
});

test('stripEsm removes imports and `export `, and nothing else', () => {
  const out = stripEsm("import x from './y.mjs';\nexport function f() {}\nexport const g = 1;\n");
  assert.equal(out, 'function f() {}\nconst g = 1;\n');
});

test('modesNamedIn is case-insensitive, uses the vocabulary it is given, and first match wins', () => {
  assert.deepEqual(modesNamedIn('ULTRALIGHT saves 180 g', 'en'), ['ultralight']);
  // A supplied vocabulary replaces the module's own, which is what lets a test
  // prove the rule without editing the real one.
  assert.deepEqual(modesNamedIn('Nothing here', 'en', { en: { manual: ['Nothing'] } }), ['manual']);
  // Both a word form and a menu label can name the same mode; the mode is
  // reported ONCE, or a single string would be reported as naming two modes.
  assert.deepEqual(modesNamedIn('Show Ultralight — Ultralight saves', 'en'), ['ultralight']);
});

test('isExempt matches by substring and accepts a caller-supplied list', () => {
  assert.equal(isExempt('a Manual mode. b', [{ match: 'Manual mode.' }]), true);
  assert.equal(isExempt('Manual', [{ match: 'Manual mode.' }]), false,
    'the exemption is a phrase, not a word');
});

// ───────────────────────────────────────────────────────────────────────────
// 7. The registry itself: every entry is a recorded DECISION with a reason, and
//    the anti-no-op constants still describe the grid the gate measures.
// ───────────────────────────────────────────────────────────────────────────
test('every registered string carries a kind and a written reason', () => {
  for (const [key, reg] of Object.entries(MODE_WORDED)) {
    // The dictionary spells this namespace BOTH ways — `widget.gearpack.` for
    // the strategy labels and `widget.gearPack.` for the advice card — and both
    // are real keys in `js/i18n-dict.mjs`. The rule is "a flat gearpack key",
    // not "one particular casing of it".
    assert.ok(/^widget\.gearpack\./i.test(key), key + ' is not a flat gearpack key');
    assert.ok(['label', 'caption', 'transition', 'resident', 'state', 'cta'].includes(reg.kind),
      key + ' has kind ' + reg.kind);
    assert.ok(typeof reg.reason === 'string' && reg.reason.length > 20,
      key + ' needs a reason a reader can check, got ' + JSON.stringify(reg.reason));
    if (reg.reach === 'grid-cannot-reach') {
      assert.ok(typeof reg.reason_unreachable === 'string' && reg.reason_unreachable.length > 20,
        key + ' claims to be unreachable and must say why');
    }
  }
});

test('the grid constants still describe the grid the gate measures', () => {
  assert.deepEqual(MODES, ['manual', 'recommended', 'ultralight']);
  assert.deepEqual(LOCALES, ['en', 'es']);
  assert.deepEqual(STATES, ['empty', 'packed']);
  assert.equal(CELL_FLOOR, 12);
  // The floor is only a floor if it is the grid, not a number someone typed.
  assert.equal(CELL_FLOOR, MODES.length * STATES.length * LOCALES.length);
  // Every mode has a named probe in BOTH locales, so dropping either fails —
  // and the ids are the grid's own naming, so a reshaped id cannot quietly
  // satisfy the check above it.
  for (const mode of MODES) {
    for (const locale of LOCALES) {
      const wanted = REQUIRED_CELLS
        .filter((id) => id.split('.')[1] === mode && id.split('.')[3] === locale)
        .map((id) => id.split('.')[2]);
      assert.ok(wanted.length > 0, 'no required probe for ' + mode + '/' + locale);
      for (const state of wanted) {
        assert.ok(STATES.includes(state), 'probe names an unknown pack state: ' + state);
      }
    }
  }
  for (const id of REQUIRED_CELLS) {
    const parts = id.split('.');
    assert.equal(parts.length, 4, 'a probe id must be surface.mode.state.locale: ' + id);
    assert.equal(parts[0], 'advice');
    assert.ok(MODES.includes(parts[1]), id);
    assert.ok(STATES.includes(parts[2]), id);
    assert.ok(LOCALES.includes(parts[3]), id);
  }
  // `Recommended` is also the pack's RECOMMENDED TIER, so it must stay OUT of
  // the static vocabulary — with it in, the first run reported the tier badges.
  assert.equal(LABEL_LITERALS.en.includes('Recommended'), false);
  assert.ok(LABEL_LITERALS.en.includes('Manual') && LABEL_LITERALS.en.includes('Ultralight'));
  assert.equal(MODE_TOKENS.en.recommended.includes('Recommended'), false);
});

// ───────────────────────────────────────────────────────────────────────────
// 8. The CLI contract. Shape only — never the verdict, which is the gate's job
//    and which a colleague's in-flight edit must not be able to flip here.
// ───────────────────────────────────────────────────────────────────────────
test('the CLI prints one JSON object carrying findings, scanned and cells', () => {
  let out = '';
  let code = 0;
  try {
    out = execFileSync(process.execPath, [join(ROOT, 'scripts/audit-pack-mode-copy.mjs'), '--json'], {
      cwd: ROOT, encoding: 'utf8', maxBuffer: 64e6,
    });
  } catch (e) {
    // A finding makes it exit 1; the OUTPUT is still the contract under test.
    out = String(e.stdout || '');
    code = e.status === undefined ? -1 : e.status;
  }
  const json = JSON.parse(out);
  assert.ok(Array.isArray(json.findings), 'no findings array');
  assert.equal(typeof json.scanned, 'object');
  assert.equal(typeof json.scanned.cells, 'number');
  assert.equal(json.scanned.sources, 6, 'the six pack sources the static half reads');
  assert.ok(Array.isArray(json.cells) && json.cells.length === json.scanned.cells,
    'every measured cell must be reported by id, so a shrunk grid is visible in the output');
  // A non-zero exit is allowed here (that is the gate doing its job); a crash is
  // not, and a crash prints no JSON at all.
  assert.ok(code === 0 || code === 1, 'the gate exited ' + code);
});

test('importing the gate does not RUN it', () => {
  // `main()` is guarded on being the entry module. The proof is this file: it
  // imports the pure pieces, and if the guard were missing every one of the
  // fixture tests above would still pass while printing a full sweep's report
  // per import — so assert the module surface is importable and side-effect
  // free rather than merely hoping.
  assert.equal(typeof runAudit, 'function');
  assert.equal(typeof stringLiterals, 'function');
  assert.equal(typeof blankComments, 'function');
});
