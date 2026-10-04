# Plugin domain gate — a UI surface must ask before it borrows

**Status:** shipped 2026-10-04. Gate: `npm run audit:plugin-domain-gate`
(strict: `:strict`, re-record: `:update`). Self-test:
`scripts/audit-plugin-domain-gate.tests.js` (34 assertions). Falsifiability
proof: `.freebuff/mutate-plugin-domain-gate.cjs` (20/20 detected).

---

## 1. The defect it exists for

A plugin toggle is a promise: *turn this off and its capability stops showing up
anywhere*. The surfaces that break that promise are never the plugin's own
panel — a panel only mounts when the plugin is on. They are the **other**
surfaces that borrow the plugin's content.

The measured instance was in
[src/views/widgets/InsightsWidget.mjs](../src/views/widgets/InsightsWidget.mjs).
That file carried a plugin seam for every domain it borrowed —
`isWeatherPluginEnabled()`, `isCelestialPluginEnabled()`, `isPitchPluginEnabled()`
— and one call site, the **Starlink pass advisory**, shipped without asking the
celestial seam while its two neighbours asked theirs. A user who switched the
Celestial plugin off kept getting satellite passes from the insights card.

**Seven copies, one function.** That file held three; `InsightsFullWidget.mjs`
held three more; `PitchWidget.mjs` and `PitchFullWidget.mjs` each held a fourth
(`_isCelestialEnabled()`). All seven are now the single owner
[js/plugin-enabled.mjs](../js/plugin-enabled.mjs) — see §8. The defect above is
the argument for that: seven byte-identical copies mean seven places to forget
to ask.

Nothing reported it, and the reason is the part that matters:

> **The file consulted the gate.** So every file-level check read clean.

A rule of the shape *"does this file ask about plugin P?"* cannot see this
defect by construction. It is green on the broken file and green on the fixed
one.

## 2. What the gate decides

Two finding kinds, both derived from one declared table:

| kind | meaning |
|---|---|
| `ungated-file` | the surface reads a plugin's domain provider and **never** asks that plugin's gate anywhere. |
| `ungated-site` | the surface **does** ask — but the specific read that renders the content is not under a guard. **This is the Starlink bug.** |

A read counts as guarded when it is lexically inside an `if`/`while` whose
condition names the gate, or after an early exit (`if (!GATE) return null;`) in
any enclosing block. Three exclusions are load-bearing and were each measured:

- the gate's **own availability check** — `if (isPluginEnabled('celestial') &&
  window.StarlinkDataService)` is a guard, not an unguarded derivation;
- an **import specifier** — `import … from '/js/widgets/insightsPitchScoring.mjs'`
  declares a dependency, it does not render content;
- a **seam's own definition** — merely writing
  `function isPluginEnabled()` is not consulting it.

## 3. Why the provider table is declared, not derived

"Which symbol belongs to which plugin's domain" is a semantic fact no
derivation recovers. Deriving it from the catalogue was measured and rejected:
the catalogue names each plugin's *surface*, so "references a plugin's
vocabulary" resolves to `MapPanel`, `GearClosetPanel`, `openFavouriteDetail` —
panel openers that `InspectorSlot` already gates once via
`globalGetPluginForPanel`. That derivation produced ~90 findings that were
nearly all legitimate.

So [scripts/audit-plugin-domain-gate.mjs](../scripts/audit-plugin-domain-gate.mjs)
carries an explicit `DOMAIN_PROVIDERS` table. Every entry declares:

- `plugin` + `owners` (which plugins' own surfaces may read it freely);
- `provider` — the global or module path that produces that plugin's content;
- `publisher` — the file that publishes it;
- `why` — a justification a reviewer reads before adding the next one.

**Ownership is never re-derived here.** "Is this file the plugin's own?" is
answered by the declared authorities (`surfaces.inspector[]`,
`surfaces.widget[]`, the WidgetRegistry meta table), and the audit **imports**
`resolveOwners` from [scripts/audit-plugin-debt.mjs](../scripts/audit-plugin-debt.mjs)
rather than keeping a second owner map that could disagree with the first.

## 4. The rule table cannot rot silently

A provider whose publisher moved, vanished or was renamed is a **finding**, not
a silent zero — every count derived from a table that stopped matching is
measuring nothing. Four floors make a green result mean something:

| floor | fails when |
|---|---|
| `minScanned` | the scan stops visiting surfaces |
| `minOwners` | the catalogue's owner map collapses, so every surface looks foreign |
| publisher verification | a declared provider no longer resolves |
| `minConsumers` | a provider is referenced by nothing — the table stopped matching the tree |
| `minFindings` | nothing at all is reported (a detector that stopped reporting ≠ a clean tree) |

The consumption floor is measured from **consumption, not from findings**: a
provider every consumer gates correctly is still consumed, and its absence from
the findings list is the gate *working*. Counting findings there made the pitch
provider look stale and failed the floor on the first run.

## 5. Mode

- default — **growth gate**, fails on a new `(file, plugin, kind)` offender or
  a known one that starts reading a provider it did not read before. This is
  what `check:all` / `check:gates` run.
- `--strict` — zero tolerance. **Red today**: 74 recorded offenders.
- `--update` — re-record the baseline, only after a deliberate migration.

The baseline is [scripts/plugin-domain-gate-baseline.json](../scripts/plugin-domain-gate-baseline.json):
the debt is a list, not a count, so one file being paid down cannot mask
another being opened.

## 6. Stated limits

These are limits, written down because an implied claim is worse than a gap.

- **Scope is the rendering roots only.** `src/services`, `src/stores`,
  `src/repositories` and `server/` are out of scope and the list is printed on
  every run. A service that reads five domains while computing one answer is not
  a surface that can put the wrong thing on screen; including it buried the
  panels in noise. That is a real limit, not a claim that those trees are clean.
- **The provider table is only as complete as its 11 entries.** It is the
  plugin domains this pass found. A new domain service is invisible until it is
  declared, which is why the table is a reviewed artefact and not a discovery.
- **The guard must be lexical.** A boolean computed far earlier and consulted
  through a differently-named local is *not* seen as a guard and is reported.
  That direction is deliberate: a false finding is a comment, a missed leak is a
  user seeing a disabled plugin's content.
- **A comment inside a template interpolation** is treated as code, so an
  unbalanced brace in such a comment would shift brace pairing below it.

## 7. Bugs this audit's own development found

Recorded because they are the argument for the method, not decoration. Each was
caught by the mutation prover or the self-test, not by reading the code:

1. **Masking strings deleted the gate evidence.** `globalIsPluginEnabled('celestial')`
   *is* a string literal; blanking strings made every correctly-gated surface an
   offender. Fixed by emitting two views from one pass — `code` (structure) and
   `text` (strings preserved, for gate evidence).
2. **The function-scoped rule was green on the defect.** Proven, not assumed:
   the prover re-introduces the Starlink bug and the audit missed it, because
   `deriveAdvisories` also computes an `isCelestialEnabled` field. That
   measurement is why the rule is stated per *site*.
3. **Brace pairing was corrupted by masking.** A string holding a lone `{`
   unbalanced the pairing, closing a function body 80 lines early and hiding
   every guard above it. Fixed by pairing on the raw source with an `isCode`
   map.
4. **The seam's own definition counted as consulting it.** The blanked span
   started at the body's `{`, so `function isPluginEnabled(` was never
   removed — and *defining* a seam made a file look compliant.
5. **A recursive masker hung instead of failing.** Re-masking the remainder of
   the file per `${…}` is quadratic; replaced with a single pass.

## 8. The shared owner

`js/plugin-enabled.mjs` exports **one** `isPluginEnabled(pluginId)` and owns the
answer for every surface that borrows a plugin's domain. It preserves the
semantics of the copies it replaced exactly, including the ordering that matters:

1. `window.globalIsPluginEnabled(id)` if it is a function → return its answer.
2. else read `plugin_<id>`: `'false'` → false, `'true'` → true, else fall through.
3. fall through → **true** (fail-open, so a fresh account still sees content).

It is a **delegate, not a rival authority**: the authority remains
`globalIsPluginEnabled` in `src/components/PluginsManager.html`, which resolves
tier, `requires` chains and the isDeveloper fail-closed rule. The `plugin_<id>`
fallback is a *degraded* answer — it cannot see tier or dependency state — which
is exactly why step 1 comes first.

Migrated: `InsightsWidget.mjs`, `InsightsFullWidget.mjs`, `PitchWidget.mjs`,
`PitchFullWidget.mjs`. All four are real ES modules (`import`ed from the
index-shell module block), so they import the owner directly.

**Not** migrated: ~15 further `_pluginEnabled(id)`-shaped copies
(ScoreFullWidget, JournalWidget, ActiveTripFullWidget, GearPackCore,
TripDialerWidget, HydrationTrackerFullWidget, …). Several are inlined includes
that cannot import (`audit:inlined-imports` strips their import lines, and the
failure is a silent `ReferenceError` at the call site). Migrating those needs
the frozen `window.PluginEnabled` bridge that `js/custom-activity.mjs` uses —
deliberately **not** added here, for callers that do not exist yet
(AGENTS.md §4.6: the smallest documented bridge, not an extended pattern).

One consequence for this audit: the gate's own rule tables recognise
`isPluginEnabled('celestial')` as a gate reference, and its test suite asserts
that no private copy survives in the migrated files — so the consolidation
cannot silently regress back into seven copies.