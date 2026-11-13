#!/usr/bin/env node
/**
 * scripts/audit-pack-mode-copy.mjs
 * ---------------------------------------------------------------------------
 * Blocking gate: NO PACK SURFACE MAY STATE A MODE OTHER THAN THE ONE IT IS
 * ANSWERING, and none may describe a change to the mode it is already in.
 *
 * The pack has three strategies and a vocabulary for each ("Your pack" /
 * "Show Recommendations" / "Show Ultralight"). A surface that answers one of
 * them states which one — the advice card's caption is `Showing {mode}`, its
 * delta headline is either "Switching to Ultralight would save 180 g" or
 * "Ultralight saves 180 g on this pack" depending on the mode, and it offers a
 * "Switch to Ultralight" shortcut only while the mode is not already
 * Ultralight. Every one of those is a place where the WORDING can contradict
 * the STATE, and the shipped bug was exactly that: the card re-mounted and
 * still read "Switching to Ultralight would save 180 g" on a pack that had
 * already been switched (audit §25.93's second half). A re-render is not an
 * update.
 *
 * Unit tests pin that one card at one moment. This gate pins the CLASS, and it
 * does it by KEYS rather than by prose, which is the only part that can be
 * checked in two locales at once: the sweep mounts the real advice card for
 * every mode × pack state × locale with the i18n seam INSTRUMENTED, so what it
 * compares is "which strings did this surface resolve, while answering this
 * mode" — a fact no amount of reading English can generalize to Spanish.
 *
 * What it measures, per cell (surface × mode × state × locale):
 *
 *   ▪ `unregistered` — a resolved string that NAMES a mode (matched against
 *     that locale's own mode tokens) and is not in the registry below. This is
 *     the half that catches NEW mode-worded copy: adding a line that says
 *     "Ultralight" anywhere in the pack's copy fails the gate until somebody
 *     decides what kind of statement it is and records it with a reason. It is
 *     also why a string the grid CANNOT reach is still registered: an
 *     unreached key is a blind spot, and a blind spot that is on the record
 *     (`reach: 'grid-cannot-reach'`) is checked in the other direction instead.
 *   ▪ `transition` — a string that frames a change TO a mode, resolved while the
 *     surface is answering that very mode. ("Switching to Ultralight would…"
 *     on an Ultralight pack.)
 *   ▪ `resident` — the mirror: the already-there half of such a pair, resolved
 *     while the surface is answering any OTHER mode.
 *   ▪ `cta` — the shortcut that CHANGES the mode: it must be offered exactly
 *     when the host provides a writer and the mode is not already its target.
 *   ▪ `caption` — the mode caption must contain the answering mode's own NOUN
 *     for the locale under test, so a renamed label or a wrong branch cannot
 *     leave it naming another mode \u2014 and must NOT contain the mode's control
 *     label, which is the shipped "Showing Show Recommendations".
 *   ▪ `pair-locale` — every registered key must exist, non-empty, in BOTH
 *     locales; a half-translated pair is a silent contradiction in one language.
 *   ▪ `token-real` — the gate's own mode vocabulary must still occur in that
 *     locale's dictionary, so the detector cannot rot into finding nothing.
 *   ▪ `coverage` — every registered key must be RESOLVED in at least one cell
 *     and ABSENT from the cells its kind forbids. A deleted branch leaves the
 *     key unresolved, which is a finding, not a quieter pass.
 *   ▪ `hardcoded-label` (static) — no pack source file may contain a mode label
 *     literal. The labels live in the dictionary; a literal is a copy that can
 *     survive a rename and then name a mode that is no longer there.
 *
 * Boundaries, stated rather than implied:
 *
 *   ▪ IN SCOPE: a surface whose copy is CHOSEN BY the mode. The advice card is
 *     the only one today, and it is swept for real (the module is loaded from
 *     source into a vm sandbox, not reimplemented).
 *   ▪ OUT OF SCOPE by construction: a surface that renders one fixed string for
 *     every mode cannot contradict a mode. The static half covers those for the
 *     one thing that would make them mode-worded by accident — a literal.
 *   ▪ The popover rows deliberately name the OTHER two modes (they are a list
 *     of choices, each describing itself), so "names a mode" is not the rule;
 *     "is a state claim about a mode this surface is not answering" is.
 *
 * Anti-no-op, in three halves, because a copy gate that finds nothing and a copy
 * gate that stopped looking are the same thing:
 *   ▪ a FLOOR on measured cells (a grid that shrank must fail, not pass);
 *   ▪ NAMED PROBES — one per mode × locale and one per pack state — each of
 *     which must still be visited, so dropping a mode from the sweep is a
 *     failure rather than a smaller clean report;
 *   ▪ `coverage` above, which fails when a registered string stops resolving.
 *
 * Mutation-proved: `.freebuff/mutate-pack-mode-copy.cjs` restores the shipped
 * bug (the card always takes the "Switching to…" branch) and removes the
 * shortcut's own guard, and the gate must fail both. Every rule is additionally
 * pinned against a FIXTURE surface in `scripts/audit-pack-mode-copy.tests.js`
 * (`runAudit`'s `read` / `sources` / `modeWorded` options), so the contract is
 * assertable without editing the tree \u2014 and without `public/` anywhere in it.
 *
 * Usage: node scripts/audit-pack-mode-copy.mjs [--json] [--cells]
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

export const MODES = ['manual', 'recommended', 'ultralight'];
export const LOCALES = ['en', 'es'];
export const STATES = ['empty', 'packed'];

/**
 * The mode vocabulary, per locale. This is DATA, not prose heuristics, and the
 * gate checks it against the dictionary (`token-real`) so it cannot rot.
 *
 * Both the menu labels and the word forms the copy itself uses are listed: the
 * Spanish card says "Ultraligero" while the chip says "Mostrar ultraliviana",
 * and a detector that only knew the chip's wording would find nothing.
 */
export const MODE_TOKENS = {
  en: {
    manual: ['Your pack'],
    // NOT the bare word "Recommended": that is the pack's RECOMMENDED TIER, which
    // badges every layer the plan asks for and appears in a dozen strings that
    // have nothing to do with a strategy. The sweep was built with it in and
    // flagged `recActive` / `badge.recommended` / `recReason.recommended` — the
    // detector was wrong, not the copy. "Recommendations" (plural, the NOUN) is a
    // DIFFERENT word and is listed here: the caption speaks in nouns, and a
    // detector that only knew the choice labels could not see it name a mode.
    recommended: ['Show Recommendations', 'Recommendations'],
    ultralight: ['Show Ultralight', 'Ultralight'],
  },
  es: {
    manual: ['Tu mochila'],
    recommended: ['Mostrar recomendaciones', 'Recomendaciones'],
    ultralight: ['Mostrar ultraliviana', 'Ultraligero', 'ultraligero'],
  },
};

/**
 * The mode's name as a NOUN \u2014 the dictionary key, per mode.
 *
 * A mode has two labels and they are not interchangeable: `strategy.*` is the
 * popover's CHOICE, which is an instruction ("Show Recommendations"), and this
 * is the same mode as a THING. The advice caption is "Showing {mode}", a
 * statement about the list on screen, and it was built from the choice \u2014 so it
 * shipped the user-reported "Showing Show Recommendations" in both locales.
 *
 * This map is what the `caption` rule checks, and it is checked in BOTH
 * directions: the caption must contain the noun, and it must NOT contain the
 * choice label where the two differ. Containment alone cannot catch the shipped
 * defect \u2014 "Show Recommendations" CONTAINS "Recommendations" \u2014 so a caption in
 * the wrong form would have satisfied a substring test.
 *
 * It is DATA rather than a convention so the gate fails loudly if a mode gains a
 * caption and nobody registers its noun form here.
 */
export const MODE_NOUN_KEYS = {
  manual: 'widget.gearpack.mode.manual',
  recommended: 'widget.gearpack.mode.recommended',
  ultralight: 'widget.gearpack.mode.ultralight',
};

/** The mode's CHOICE label \u2014 the popover's own key, per mode. */
export const MODE_CHOICE_KEYS = {
  manual: 'widget.gearpack.strategy.manual',
  recommended: 'widget.gearpack.strategy.recommended',
  ultralight: 'widget.gearpack.strategy.ultralight',
};

/**
 * Short mode labels, for the STATIC half only.
 *
 * `Recommended` is deliberately NOT in this list, and the reason is the whole
 * reason it is missing: it is also the pack's RECOMMENDED **TIER**, which
 * badges every layer the plan suggests. Three strings in `GearPackCore` are
 * spelled `Recommended · …` and are hardcoded legacy English with no
 * dictionary entry at all — reading those as mode references would be the gate
 * inventing a contradiction nobody wrote, and the first run did exactly that
 * (36 findings, every one of them an identifier or a tier caption).
 *
 * `Manual` and `Ultralight` have no such twin: nothing else in the pack is
 * spelled that way, so a bare one of them in a string literal IS a hardcoded
 * mode name.
 */
export const LABEL_LITERALS = {
  en: ['Manual', 'Ultralight'],
  es: ['Manual', 'Ultraligero'],
};

/**
 * Every pack string that NAMES a mode, with the kind of statement it is.
 *
 * `caption`    names the mode the surface is answering (must match it)
 * `transition` frames a change TO `target` (only while answering another mode)
 * `resident`   states what `mode` does HERE (only while answering that mode)
 * `cta`        a control that CHANGES the mode to `target`
 * `label`      a mode label itself — the vocabulary, which names every mode by
 *              definition and is therefore exempt from the contradiction rules
 *
 * `reason` is not decoration: an unregistered mode-worded string fails the gate,
 * so every entry here is a decision somebody had to make on the record.
 */
export const MODE_WORDED = {
  'widget.gearpack.strategy.manual': {
    kind: 'label',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'the strategy POPOVER renders these three, not the advice card \u2014 which '
      + 'is the point of splitting them: while the caption borrowed them, this grid resolved all '
      + 'three by accident, so the grid could not tell a card naming a mode from a card quoting a '
      + 'radio. The check runs in the other direction now: the exemption FAILS the moment an '
      + 'advice-card cell resolves one, which is the shipped defect returning',
    reason: 'the menu label for the base list',
  },
  'widget.gearpack.strategy.recommended': {
    kind: 'label',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'see `widget.gearpack.strategy.manual` \u2014 the popover owns the choice labels',
    reason: 'the menu label for the engine list',
  },
  'widget.gearpack.strategy.ultralight': {
    kind: 'label',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'see `widget.gearpack.strategy.manual` \u2014 the popover owns the choice labels',
    reason: 'the menu label for the trimmed list',
  },
  'widget.gearpack.mode.manual': {
    kind: 'label',
    reason: 'the mode as a NOUN, for sentences about the list rather than offering it',
    // The manual card states NO caption (user request: "remove <span
    // class=\"gpa-mode\">Showing Your pack</span>. it is not needed here"), so no
    // cell resolves this noun any more. Recorded as a blind spot rather than
    // deleted: it IS the mode's noun, `MODE_NOUN_KEYS` still names it per mode,
    // and a caption that comes back for manual must find its noun form here.
    reach: 'grid-cannot-reach',
    reason_unreachable: 'the manual advice card carries no caption \u2014 the strategy chip beside it '
      + 'already names the list as the user\u2019s own, so there is no sentence to put the noun in',
  },
  'widget.gearpack.mode.recommended': {
    kind: 'label',
    reason: 'the mode as a NOUN; without it the caption could only borrow the choice label '
      + '"Show Recommendations" and render "Showing Show Recommendations"',
  },
  'widget.gearpack.mode.ultralight': {
    kind: 'label',
    reason: 'the mode as a NOUN, for the same reason as the recommended pair above',
  },
  'widget.gearPack.advice.showing': {
    kind: 'caption',
    reason: 'states the mode the card is answering, so it must be that mode',
  },
  'widget.gearPack.advice.deltaSaves': {
    kind: 'transition', target: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'the grid\u2019s trip is one this pack cannot trim: Ultralight swaps in '
      + 'picks the packed checklist does not carry, so the printed rows NET out as an addition '
      + 'and the headline takes the `adds` branch. The check stays live in the other direction '
      + '\u2014 the exemption FAILS the moment a cell resolves this key, so a delta that starts '
      + 'trimming again cannot pass unnoticed',
    reason: 'frames the change to Ultralight; it describes a switch that has NOT happened',
  },
  'widget.gearPack.advice.deltaAdds': {
    kind: 'transition', target: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'the mode-delta block was removed from the card (the switch lives in the '
      + 'pack\u2019s own mode chip and the modal\u2019s mode control beside it), so no cell '
      + 'builds this headline any more. Registered rather than deleted: the copy is the '
      + 'transition the rule exists for, and the exemption FAILS the moment a cell resolves it '
      + 'again \u2014 which is what restoring the block without its guard would do',
    reason: 'the same transition, stated as an addition \u2014 the branch this grid\u2019s '
      + 'trip actually reaches',
  },
  'widget.gearPack.advice.ulSwitch': {
    kind: 'cta', target: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'the shortcut moved out of this card: the pack\u2019s delta chip '
      + '(`data-gp-switch-mode` in GearPackRender) and the Edit Pack modal\u2019s mode control '
      + 'are the writers now, and the card renders no `data-gpa-mode` button at all. The '
      + 'exemption FAILS if a cell starts resolving it \u2014 a shortcut that came back unguarded ',
    reason: 'the shortcut that makes the change; offering it while already Ultralight is a lie',
  },
  'widget.gearPack.advice.changeChip': {
    kind: 'cta', target: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'this grid ALWAYS hands the card a mode writer, so the no-writer branch '
      + 'never renders here. It is registered rather than left invisible because it names a '
      + 'mode, and the exemption FAILS the moment a cell starts resolving it \u2014 which is '
      + 'what a sweep that stopped supplying `onSetMode` would do',
    reason: 'the same shortcut declined, pointing at the chip that does it instead',
  },
  'widget.gearPack.advice.deltaSavesHere': {
    kind: 'resident', mode: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'same trip as `deltaSaves`: the printed rows net out heavier, so in '
      + 'Ultralight the resident branch is the `adds` one. The check is still live in the OTHER '
      + 'direction: the exemption FAILS if a cell ever resolves this key here.',
    reason: 'states Ultralight\u2019s effect on THIS pack; only true while the pack is Ultralight',
  },
  'widget.gearPack.advice.deltaAddsHere': {
    kind: 'resident', mode: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'the mode-delta block was removed from the card on 2026-11-13, so the Ultralight branch that built this headline no longer runs. The exemption FAILS if a cell resolves it again',
    reason: 'the same effect stated as an addition \u2014 the branch this grid\u2019s trip reaches',
  },
  'widget.gearPack.advice.deltaPlanLighter': {
    kind: 'transition', target: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'same removal as `deltaAdds`: this is one of the headlines the deleted '
      + 'mode-delta block used to build, and nothing resolves it now',
    reason: 'states what the comparison would make the pack; on a Recommended card it '
      + 'describes the switch that has NOT happened',
  },
  'widget.gearPack.advice.deltaPlanLighterHere': {
    kind: 'resident', mode: 'ultralight',
    reach: 'grid-cannot-reach',
    reason_unreachable: 'same removal as `deltaAdds`: the plan comparison was part of the deleted block, so nothing resolves it in this grid. The exemption FAILS if a cell resolves it again',
    reason: 'the same comparison, stated about the PLAN because the rows this pack can act on '
      + 'only add weight — attributing the figure to the pack was a claim its own rows '
      + 'contradicted; only true while the pack is Ultralight',
  },
};

/**
 * Cells that must stay visited. A sweep that quietly dropped a mode, a locale
 * or a pack state would report a smaller clean result and look like a pass.
 */
export const REQUIRED_CELLS = [
  'advice.manual.empty.en', 'advice.manual.empty.es',
  'advice.recommended.packed.en', 'advice.recommended.packed.es',
  'advice.ultralight.empty.en', 'advice.ultralight.empty.es',
  'advice.ultralight.packed.en', 'advice.ultralight.packed.es',
];
export const CELL_FLOOR = MODES.length * STATES.length * LOCALES.length;   // 3 × 2 × 2 = 12

/** The pack sources the static half reads. A new pack copy surface joins here. */
export const PACK_SOURCES = [
  'src/views/widgets/GearPackWidget.mjs',
  'src/views/widgets/GearPackCore.mjs',
  'src/views/widgets/GearPackRender.mjs',
  'src/views/widgets/GearPackEditModal.mjs',
  'src/views/widgets/GearAdviceWidget.mjs',
  'src/views/widgets/GearWeightWidget.mjs',
];

/**
 * Pre-existing hardcoded copy that NAMES a mode, exempted by EXACT literal text
 * with a reason. Two rules make this a debt list and not a loophole: the match is
 * the whole string (so a new sentence containing "Manual mode" still fails), and
 * an entry that stops occurring is reported by `stale-exemption` below — an
 * exemption that outlives its string is a lie.
 */
export const LEGACY_LITERALS = [
  {
    match: '· add a key for live gear logic. Manual mode.',
    reason: 'the no-forecast status line is one untranslated legacy sentence (the whole row, '
      + 'not just the mode word); migrating it is its own i18n task and is recorded there',
  },
  {
    match: '<span class="gp-txt-missing">Manual mode.</span>',
    reason: 'legacy static markup in Core with no dictionary entry at all; tracked with the '
      + 'same i18n migration rather than half-translated here',
  },
];

export function isExempt(literalText, list) {
  return (list || LEGACY_LITERALS).some((e) => String(literalText || '').indexOf(e.match) !== -1);
}

export function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

/**
 * Comments are not copy, and a comment may quote the very string the rule is
 * about (the advice card's "Only Ultralight reaches this" is prose ABOUT the
 * branch, not the branch). Comments are BLANKED rather than removed: the spaces
 * preserve every offset and line number, so a finding points at the line a
 * reader will see.
 */
export function blankComments(src) {
  const out = src
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, (m, lead) => lead + ' '.repeat(m.length - lead.length));
  return out;
}

/** Every string literal in `src`, with its offset and its decoded text. */
export function stringLiterals(src) {
  const out = [];
  const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  let m;
  while ((m = re.exec(src))) {
    const raw = m[1] != null ? m[1] : (m[2] != null ? m[2] : m[3]);
    out.push({ at: m.index, len: m[0].length, text: raw.replace(/\\u([0-9a-fA-F]{4})/g,
      (_, hex) => String.fromCharCode(parseInt(hex, 16))) });
  }
  return out;
}

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A DOM node small enough to be honest: the advice card only needs these. */
function makeHost() {
  const host = {
    innerHTML: '',
    _listeners: [],
    addEventListener(type, fn) { this._listeners.push({ type, fn }); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return host;
}

/**
 * Load the real advice card, with the i18n seam instrumented.
 *
 * The recorder wraps the sandbox's own `resolveText` AFTER `js/i18n-bridge.mjs`
 * is loaded and BEFORE `GearAdviceWidget.mjs` runs, so what is recorded is the
 * real resolution (dict value, fallback, interpolation) and not a stand-in for
 * it. `window.globalT` is the app's own dictionary bridge, pointed at one
 * locale — the same path the shell takes.
 */
export function buildAdviceSandbox(locale, dict, readFile) {
  const readFile_ = readFile || read;
  const store = {};
  const win = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    globalT: (key) => (dict[locale] && dict[locale][key]) || key,
    console: { log() {}, warn() {}, error() {} },
    addEventListener() {},
    CustomEvent: function CustomEvent(type) { this.type = type; },
    dispatchEvent() {},
  };
  const sb = {
    console, window: win, localStorage: win.localStorage, __store: store,
    setTimeout, clearTimeout, queueMicrotask,
  };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(stripEsm(readFile_('src/services/GearTaxonomy.mjs')), sb, { filename: 'GearTaxonomy.mjs' });
  vm.runInContext(stripEsm(readFile_('src/services/GearKit.mjs')), sb, { filename: 'GearKit.mjs' });
  win.GearKit = sb.GearKit;
  vm.runInContext(stripEsm(readFile_('src/views/widgets/GearPackCore.mjs')), sb, { filename: 'GearPackCore.mjs' });
  vm.runInContext(stripEsm(readFile_('js/card-toggle.mjs')), sb, { filename: 'card-toggle.mjs' });
  vm.runInContext(stripEsm(readFile_('js/i18n-bridge.mjs')), sb, { filename: 'i18n-bridge.mjs' });

  const resolved = [];
  const real = sb.resolveText;
  if (typeof real !== 'function') {
    throw new Error('[audit:pack-mode-copy] js/i18n-bridge.mjs did not load resolveText — refusing to sweep.');
  }
  sb.resolveText = function recorded(key, fallback, vars) {
    const out = real(key, fallback, vars);
    resolved.push({ key, value: String(out) });
    return out;
  };
  vm.runInContext(stripEsm(readFile_('src/views/widgets/GearAdviceWidget.mjs')), sb, { filename: 'GearAdviceWidget.mjs' });
  if (typeof sb.mountGearPackAdvice !== 'function') {
    throw new Error('[audit:pack-mode-copy] GearAdviceWidget did not expose mountGearPackAdvice — refusing to sweep.');
  }
  return { sb, store, win, resolved };
}

const PACKED_CHECKLIST = {
  Tent: true, Quilt: true, 'Puffy Jacket': true, 'Rain Shell': true,
  'Trail Shoes': true, 'Merino Socks': true, 'Hiking Pants': true,
};

/**
 * Mount the card once per cell and return what it resolved.
 *
 * The host ALWAYS provides a mode writer, because the shortcut's presence is
 * then the card's decision rather than the host's: a card that offers a switch
 * to the mode it is already in contradicts itself whether or not the host could
 * have honoured the press.
 */
export function sweepAdvice(dict, opts = {}) {
  const readFile = opts.read || read;
  const modes = opts.modes || MODES;
  const locales = opts.locales || LOCALES;
  const states = opts.states || STATES;
  const cells = [];
  const listeners = [];
  for (const locale of locales) {
    for (const mode of modes) {
      for (const state of states) {
        const { sb, store, win, resolved } = buildAdviceSandbox(locale, dict, readFile);
        store['td_gear_pack_strategy'] = mode;
        store['td_shell_designer_draft'] = JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 });
        if (state === 'packed') {
          store['td_gear_checklist'] = JSON.stringify(PACKED_CHECKLIST);
          store['td_gear_used_state'] = JSON.stringify(PACKED_CHECKLIST);
        }
        const host = makeHost();
        const writes = [];
        try {
          sb.mountGearPackAdvice(host, {
            starters: [],
            onSetMode: (next) => { writes.push(next); return true; },
          });
        } catch (err) {
          throw new Error('[audit:pack-mode-copy] the advice card threw in cell '
            + mode + '/' + state + '/' + locale + ': ' + (err && err.message ? err.message : err)
            + ' — refusing to sweep.');
        }
        cells.push({
          id: 'advice.' + mode + '.' + state + '.' + locale,
          surface: 'advice', mode, state, locale,
          resolved: resolved.slice(),
          html: host.innerHTML,
          cta: /data-gpa-mode="([^"]+)"/.exec(host.innerHTML),
          writes,
          store,
        });
        listeners.push(locale);
      }
    }
  }
  return { cells, sandboxes: listeners.length };
}

/** Which mode does this string name, in this locale? First match wins. */
export function modesNamedIn(value, locale, tokens) {
  const hay = String(value || '').toLowerCase();
  const vocab = tokens || MODE_TOKENS;
  const out = [];
  for (const mode of MODES) {
    for (const token of (vocab[locale] || {})[mode] || []) {
      if (token && hay.indexOf(String(token).toLowerCase()) !== -1) { out.push(mode); break; }
    }
  }
  return out;
}

function finding(kind, cell, detail) {
  return {
    kind,
    cell: cell ? cell.id : '(dictionary)',
    mode: cell ? cell.mode : null,
    locale: cell ? cell.locale : null,
    detail,
  };
}

export function runAudit(dict, opts = {}) {
  const findings = [];
  const readFile = opts.read || read;
  const sources = opts.sources || PACK_SOURCES;
  const locales = opts.locales || LOCALES;
  const registry = opts.modeWorded || MODE_WORDED;
  const tokens = opts.modeTokens || MODE_TOKENS;
  const nounKeys = opts.modeNounKeys || MODE_NOUN_KEYS;
  const choiceKeys = opts.modeChoiceKeys || MODE_CHOICE_KEYS;
  const legacy = opts.legacyLiterals || LEGACY_LITERALS;
  const cellFloor = opts.cellFloor === undefined ? CELL_FLOOR : opts.cellFloor;
  const requiredCells = opts.requiredCells || REQUIRED_CELLS;
  const { cells } = sweepAdvice(dict, opts);

  // ── Per cell: does the copy agree with the mode it is answering? ───────
  for (const cell of cells) {
    const keys = cell.resolved.map((r) => r.key);
    for (const entry of cell.resolved) {
      const named = modesNamedIn(entry.value, cell.locale, tokens);
      const reg = registry[entry.key];
      if (!reg) {
        if (named.length) {
          findings.push(finding('unregistered', cell, {
            key: entry.key, value: entry.value, names: named,
            fix: 'register it in MODE_WORDED with its kind and a reason — a mode-worded '
              + 'string on a pack surface is a decision, not a string',
          }));
        }
        continue;
      }
      if (reg.kind === 'label' || reg.kind === 'caption') continue;
      if (reg.kind === 'transition' && reg.target === cell.mode) {
        findings.push(finding('transition', cell, {
          key: entry.key, value: entry.value,
          fix: 'this frames a change to ' + reg.target + ', but the card is answering '
            + reg.target + ' — use its `…Here` sibling',
        }));
      }
      if (reg.kind === 'resident' && reg.mode !== cell.mode) {
        findings.push(finding('resident', cell, {
          key: entry.key, value: entry.value,
          fix: 'this states what ' + reg.mode + ' does HERE, but the card is answering '
            + cell.mode + ' — use the transition branch instead',
        }));
      }
      if (reg.kind === 'state' && reg.mode !== cell.mode) {
        findings.push(finding('state', cell, {
          key: entry.key, value: entry.value,
          fix: 'this states what ' + reg.mode + ' does, but the card is answering '
            + cell.mode + ' — the per-mode notes are chosen by the mode, not by the pack',
        }));
      }
    }

    // The caption must name the mode it is answering, in this locale's words.
    const caption = cell.resolved.find((r) => registry[r.key] && registry[r.key].kind === 'caption');
    if (caption) {
      // The NOUN, not the choice: the caption describes the list on screen, and
      // the choice label is an instruction aimed at a control. See
      // `MODE_NOUN_KEYS` \u2014 the two used to be one key, which is the defect.
      const nounKey = nounKeys[cell.mode];
      const label = nounKey ? ((dict[cell.locale] || {})[nounKey] || '') : '';
      const choiceKey = choiceKeys[cell.mode];
      const choice = choiceKey ? ((dict[cell.locale] || {})[choiceKey] || '') : '';
      const named = modesNamedIn(caption.value, cell.locale, tokens);
      // Case-insensitively: a translator is free to sentence-case a noun, and
      // Spanish's own noun ("Recomendaciones") is not even a substring of its
      // choice label ("Mostrar recomendaciones"), so a case-sensitive test would
      // report the two forms as unrelated vocabulary.
      const has = (needle) => Boolean(needle)
        && caption.value.toLowerCase().indexOf(String(needle).toLowerCase()) !== -1;
      if (!nounKey) {
        findings.push(finding('caption', cell, {
          key: caption.key, value: caption.value,
          fix: 'no noun label is registered for ' + cell.mode
            + ' in MODE_NOUN_KEYS \u2014 a caption the gate cannot check is not a caption it guards',
        }));
      } else if (label && !has(label)) {
        findings.push(finding('caption', cell, {
          key: caption.key, value: caption.value,
          fix: 'the caption does not contain this mode\u2019s noun label (' + label + ')',
        }));
      } else if (choice && choice.toLowerCase() !== label.toLowerCase() && has(choice)) {
        // Containment cannot catch this on its own \u2014 "Show Recommendations"
        // contains "Recommendations" \u2014 so the shipped string has to be refused
        // by name. Manual is exempt for a measured reason, not a convenience:
        // ITS label is already a noun in both locales ("Your pack" / "Tu
        // mochila"), so the caption has nothing else to say.
        findings.push(finding('caption', cell, {
          key: caption.key, value: caption.value,
          fix: 'the caption quotes this mode\u2019s CHOICE label (' + choice + ') \u2014 a caption '
            + 'states what is shown, it does not repeat the button that offers it',
        }));
      } else if (named.some((m) => m !== cell.mode)) {
        findings.push(finding('caption', cell, {
          key: caption.key, value: caption.value, names: named,
          fix: 'the caption names ' + named.join('/') + ' while answering ' + cell.mode,
        }));
      }
    }

    // The shortcut: offered iff the card is showing the delta block AND the mode
    // is not already its target. An EMPTY pack has no delta to trade, so the
    // card shows its starter categories instead — there is nothing for the
    // shortcut to be a shortcut TO, and expecting it there would be inventing a
    // rule the card has no reason to follow.
    const shortcut = cell.cta && cell.cta[1];
    const deltaShown = cell.resolved.some((r) => /advice\.delta(Saves|Adds)(Here)?$/.test(r.key));
    if (deltaShown) {
      const shouldOffer = cell.mode !== 'ultralight';
      if (shouldOffer && shortcut !== 'ultralight') {
        findings.push(finding('cta-missing', cell, {
          fix: 'the host can write the mode, the delta block is up and this pack is '
            + cell.mode + ', so the shortcut must be offered',
        }));
      }
      if (!shouldOffer && shortcut) {
        findings.push(finding('cta-in-mode', cell, {
          shortcut,
          fix: 'the shortcut offers a switch to ' + shortcut
            + ' while the card is answering ' + cell.mode,
        }));
      }
    }
  }

  // ── Coverage: a registered string that stopped resolving is a finding ───
  // …and an exemption is a FINDING too if it goes stale. `reach:
  // 'grid-cannot-reach'` is a recorded claim ("this grid cannot drive this
  // branch, here is why"), so the check runs in both directions: the key must
  // not resolve while the exemption stands, and the exemption must be removed
  // the moment it does.
  const seenKeys = new Set();
  for (const cell of cells) for (const r of cell.resolved) seenKeys.add(r.key);
  for (const key of Object.keys(registry)) {
    const reg = registry[key];
    if (reg.reach === 'grid-cannot-reach') {
      if (seenKeys.has(key)) {
        findings.push(finding('stale-exemption', null, {
          key,
          fix: 'this string is registered as unreachable in this grid, but a cell resolved it — '
            + 'the exemption is out of date and its rule is no longer being exercised',
        }));
      }
      continue;
    }
    if (!seenKeys.has(key)) {
      findings.push(finding('unresolved', null, {
        key,
        fix: 'no cell resolves this string any more — the branch that renders it is gone, '
          + 'so the gate would be blind to it (and the copy is probably orphaned)',
      }));
    }
  }

  // ── The dictionary: both halves of every pair, and a live vocabulary ─────
  for (const key of Object.keys(registry)) {
    for (const locale of locales) {
      const value = (dict[locale] || {})[key];
      if (typeof value !== 'string' || !value.trim()) {
        findings.push(finding('pair-locale', null, {
          key, locale,
          fix: 'a registered mode-worded string with no ' + locale
            + ' value is a contradiction in one language',
        }));
      }
    }
  }
  for (const locale of locales) {
    const values = Object.values(dict[locale] || {}).map((v) => String(v).toLowerCase());
    for (const mode of MODES) {
      for (const token of tokens[locale][mode]) {
        if (!values.some((v) => v.indexOf(String(token).toLowerCase()) !== -1)) {
          findings.push(finding('token-real', null, {
            locale, mode, token,
            fix: 'the gate\u2019s own vocabulary no longer occurs in this dictionary — either the '
              + 'wording moved or the detector is about to find nothing at all',
          }));
        }
      }
    }
  }

  // An exemption that no longer matches anything is a stale debt entry, and a
  // debt list that cannot be emptied is a list nobody reads.
  const allLits = [];
  for (const file of sources) {
    const src = blankComments(readFile(file));
    for (const lit of stringLiterals(src)) allLits.push({ file, text: lit.text });
  }
  for (const e of legacy) {
    if (!allLits.some((l) => l.text.indexOf(e.match) !== -1)) {
      findings.push(finding('stale-exemption', null, {
        match: e.match,
        fix: 'this exempted literal no longer exists — delete the exemption rather than '
          + 'letting a debt list grow entries that describe nothing',
      }));
    }
  }

  // ── Static: a mode LABEL is dictionary content, never a bare literal ────
  // The `resolveText(key, fallback)` contract means every pack string DOES carry
  // its English value as a literal argument — that is the fallback, and the
  // dictionary tests require it to match the dict byte for byte. So "a label
  // appears in the source" is not the rule; "a label appears with NO dictionary
  // key beside it" is. A bare literal is copy that a rename leaves behind, and
  // it is also how the two strategy toasts ended up English-only for a Spanish
  // user (found by this half, not by inspection).
  const literals = [];
  const keyOf = /'(widget\.[A-Za-z0-9_.]+)'/g;
  for (const file of sources) {
    const raw = readFile(file);
    const src = blankComments(raw);
    // Only STRING LITERALS are copy. The first version of this half scanned raw
    // text and reported 78 hits, every one of them an IDENTIFIER — `_missing…`,
    // `continue`, `starterRows` — because the short labels are substrings of
    // ordinary camelCase. A label is copy only when it is quoted.
    const lits = stringLiterals(src);
    for (const locale of locales) {
      for (const mode of MODES) {
        const modeTokens = tokens[locale][mode].concat(LABEL_LITERALS[locale] || []);
        for (const token of modeTokens) {
          if (!token) continue;
          const word = new RegExp('\\b' + esc(token) + '\\b');
          for (const lit of lits) {
            if (!word.test(lit.text)) continue;
            // The window is the enclosing resolve call: the key sits a few
            // characters either side of its own fallback in every shape the pack
            // uses (`_tGp('k', 'Label')`, `resolveText('k', 'Label', …)`).
            const from = Math.max(0, lit.at - 220);
            const window = src.slice(from, lit.at + lit.len + 220);
            keyOf.lastIndex = 0;
            let keyed = false;
            let km;
            while ((km = keyOf.exec(window))) {
              // The fallback argument IS the ENGLISH value by contract (the
              // dictionary tests require the two to match byte for byte), so the
              // key beside a fallback is matched against the EN dict — checking
              // the locale under test flagged every correctly-translated
              // fallback as unkeyed, because `'Tu mochila'` is not `'Manual'`.
              const value = (dict.en || {})[km[1]];
              if (typeof value === 'string' && value.indexOf(token) !== -1) { keyed = true; break; }
            }
            if (!keyed && !isExempt(lit.text, legacy)) {
              const line = raw.slice(0, lit.at).split('\n').length;
              const dedupe = file + ':' + line + ':' + token;
              if (!literals.some((x) => x.dedupe === dedupe)) {
                literals.push({
                  dedupe,
                  file, locale, mode, token, line,
                  literal: lit.text.length > 70 ? lit.text.slice(0, 70) + '…' : lit.text,
                });
              }
            }
          }
        }
      }
    }
  }
  for (const hit of literals) {
    findings.push(finding('hardcoded-label', null, {
      ...hit,
      fix: 'a mode label with no dictionary key beside it — it survives a rename and then '
        + 'names a mode that no longer exists (and it is untranslatable)',
    }));
  }

  // ── Anti-no-op: the grid must not have shrunk ───────────────────────────
  if (cells.length < cellFloor) {
    findings.push(finding('floor', null, {
      measured: cells.length, floor: cellFloor,
      fix: 'fewer cells than the floor — a sweep that shrank is not a clean sweep',
    }));
  }
  const measuredIds = new Set(cells.map((c) => c.id));
  for (const id of requiredCells) {
    if (!measuredIds.has(id)) {
      findings.push(finding('probe-missing', null, {
        cell: id,
        fix: 'a required cell was not visited — this probe exists so dropping a mode, a '
          + 'locale or a state fails instead of quietly reporting less',
      }));
    }
  }

  return { findings, cells, scanned: { cells: cells.length, sources: sources.length, literals: literals.length } };
}

async function loadDict() {
  const mod = await import(pathToFileURL(resolve(ROOT, 'js/i18n-dict.mjs')).href);
  return mod.default || mod.i18nDict || mod;
}

async function main() {
  const args = process.argv.slice(2);
  const dict = await loadDict();
  const { findings, cells, scanned } = runAudit(dict);
  if (args.indexOf('--json') !== -1) {
    console.log(JSON.stringify({ findings, scanned, cells: cells.map((c) => c.id) }, null, 1));
  } else {
    console.log('[audit:pack-mode-copy] ' + scanned.cells + ' cell(s) measured across '
      + scanned.sources + ' pack source(s); ' + scanned.literals + ' hardcoded label(s)');
    if (!findings.length) {
      console.log('✓ every pack surface\u2019s copy agrees with the mode it is answering.');
    } else {
      for (const f of findings) {
        console.log('  ✗ ' + f.kind + '  ' + f.cell + '  ' + JSON.stringify(f.detail));
      }
      console.log('✗ audit:pack-mode-copy: ' + findings.length + ' finding(s)');
    }
  }
  process.exitCode = findings.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main();
}