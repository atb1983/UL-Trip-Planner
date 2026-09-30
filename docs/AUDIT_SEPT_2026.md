# AUDIT_SEPT_2026 — the per-plugin defect ledger

**Date:** 2026-09-29
**Scope:** all plugins declared in `fixtures/plugin-surfaces.json5`
**Status:** stage 0 (method + ledger), stage 1 (`gearManager`), stage 2 (the eight planning/field
plugins), section 8 (the shared Trip Designer), section 9 (the deployed Active Trip),
section 10 (the Dashboard host),
section 11 (bootstrap, the loading indicator and the skeleton layer),
section 12 (offline mode — the cache, the queues, the resets and the gate),
section 13 (the route surfaces' agreement about the offline cache),
section 14 (motion — the transitions between screens, modals and panels),
section 15 (the copy, the tokens and the handoffs — one fact, two answers) and
section 16 (performance — the bytes shipped, the work at boot and the work while idle) are
complete — **91 findings, 66 PRs**. Stages 3–5 — the remaining sixteen plugins — are scheduled.
Every plugin that has not been audited says so in the ledger — this document never implies coverage
it does not have.

**Shipped since the ledger was written (§6, `gearManager`).** Seven findings are closed and carry a
`✅ RESOLVED` note in place: **D8** (one normalizer — `601af251`), **D1** (a duplicate create can no
longer destroy the item it duplicates — `601af251`, `e44ca587`, `6acf4482`), **D2** (the weight-type
flip persists — `866328f0`) and **D3** (a rename onto an owned name is refused and rolled back —
`601af251`, `e60a1269`), and **D4** (a duplicate create that behaves like one — `8670a471`,
`acc3ad0b`; its minting half asks the PR-SEP-1 normalizer, so it is the fourth surface that had to
learn "do I already own this?" from one seam), and **D6 + D10** (an offline or refused write is
queued and replayed, or restored — never announced as done — `cc7e350d`, `b29b726d`; the rule they
establish is that a queue type must be registered by the panel that *produces* it). **D1 was the
ledger's only blocker.** **D9** is also closed (`d4ba2fbb`): the panel's claimed
`window.GearRepository` "local mirror" never existed — nothing attaches that
global in the running app, and the only definition is the widget-preview stub,
which exposes only `getAll()`. The three dead write branches are gone and the
read fallback is kept, because it *is* reachable in that preview. **All eleven `gearManager` findings
(D1–D11) are now closed.**

> **What this does NOT mean.** Closing §6 closes the `gearManager` plugin stage only. It does not
> close gear work elsewhere in this ledger, and the gear surfaces also appear in §12 (offline), §15
> (copy/handoffs) and §16 (performance), none of it audited-to-fixed here.
>
> **Shipped since (§7.1, `tripDialer`).** **PR-SEP-9 is complete — D12 and D13 both closed.** D12
> (`3f3edc70`) made the two gear-count readers agree. D13 found the *worse* half: the dashboard rule
> table existed in both widgets and the two copies had already drifted by four rules out of
> seventeen, so four advisor cards were labelled with their own machine id and their buttons
> **dismissed the card and opened nothing**. Both are now one owner
> (`src/views/widgets/trip-dialer-facts.mjs`); the full details, the three mutations and the
> baseline are in §7.1's D13 note.
>
> **Shipped since (§7.1, `tripDialer` — PR-SEP-10).** **D14 and D15 are both closed.** Two DEAD
> RULES, one on each side of the seam — and a dead rule looks exactly like a rule whose condition is
> simply not met, which is why neither was ever reported. `td_achievements` was read in a dialect its
> owner never writes (`unlocked`/`completed`/`date` for `earned`/`earnedAt`), so `achievements_unlocked`
> never fired; and `td_tips_viewed` was read by a rule that nothing had ever written, so "Haven't
> checked the travel tips yet?" could never clear. Both now have one owner in
> `src/views/widgets/trip-dialer-facts.mjs`.
>
> **D15 also corrects this ledger.** It recorded the full widget as counting badges correctly; measured
> before fixing, it carried the same wrong dialect, so the finding is *worse* than filed and the
> "N / M Badges" telemetry had been reporting 0 earned for every user in the app. Two fixtures had
> encoded the defect too. That is the third claim in this document to have drifted between being
> written and being worked — see §7.9's standing instruction to re-read before building.

> **🔍 The `GP-5` weather-window claim was investigated and NOT reproduced.** Located and read
> (`src/views/widgets/ForecastWidget.mjs:606` `_readTripWindow`, the one shared trip-window reader).
> It is date-aware by design: it maps each forecast day to a calendar-day key and compares that against
> the parsed trip start. Two date sources are tried in order — `d.dateISO`, then `d.dt` — and the
> index-based fallback is reached only when a day carries neither.
>
> The real payload reaches the date-aware path. `WeatherService._processForecastDays` builds each day
> with `dt: dDt` (`src/services/WeatherService.mjs:236`), so `typeof d.dt === 'number'` holds and the
> day is keyed by its actual date rather than by position. (The service also produces a `date` string
> per day at `:421`, which `_readTripWindow` does not read — but `dt` is present and sufficient, so
> this is redundancy, not a defect.)
>
> So the reported symptom — *a trip starting tomorrow reads today's weather* — does not arise here.
> The one path that WOULD be position-based is the documented undated-data fallback, which fires only
> for demo/undated payloads. **The claim is recorded as not reproduced, with the evidence, rather than
> left open on a summary's authority — it has now been asserted twice in this session and was wrong
> both times.**
>
> **🔍 The backpack `pack` vs `carry` layer-name disagreement is NOT a defect — it is two
> vocabularies.** `GearKit.layerFor` returns `'pack'` for the `Backpack` category, while the SUGGEST
> catalog row declares `layer: 'carry'` and `GearPackCore` declares `LAYERS.carry`
> (`GearPackCore.mjs:1934`, label "Pack · Carry system"). Read quickly, that looks like one concept
> with two names — the D8 shape.
>
> It is not. The Gear Optimizer's matrix has its OWN column vocabulary, and `pack` is a real key in
> it: `'Pack': { key: 'pack', ico: '🎒', label: 'Pack' }` (`GearOptimizerPanel.mjs:375`). So
> `layerFor` is naming the **optimizer's Pack column**, and the check at
> `GearOptimizerPanel.mjs:1154` that excludes backpacks from reuse chips is comparing against that
> same column key and **does** fire. `carry` is the Gear Pack widget's vocabulary for the same
> physical object.
>
> Changing `pack` → `carry` in both places was attempted and **reverted**: it broke three existing
> assertions (`a hidden-temperature second backpack does not inflate the Pack column badge`,
> `backpack item renders in the Backpack matrix`, `the Pack column badge and visible cell agree on
> the active backpack`) because the item moved out of the column the matrix renders by.
>
> **The real remaining gap is narrower and is not a naming problem:** `LAYER_SETS` has no `Backpack`
> entry at all (its seven categories are Clothing, Sleep, Shelter, Cook & Hydration, Essentials,
> Companion, Other), so `spec = LAYER_SETS[catKey] || { anyOf: [], base: [], tiers: [] }` gives
> backpacks an **empty ladder** — they are surfaced only through `SUGGEST` and only for
> `shapes: ['overnight']`, never as a laddered requirement. Adding one is a DESIGN decision (which

> **🔍 Why the backpack ladder needs a NEW mechanism, not a new entry.** Both existing policy
> mechanisms are keyed on something a capacity ladder is not:
> - **`LAYER_SETS.tiers` is temperature-keyed.** `requiredLayers(catKey, tempKey)`
>   (`GearKit.mjs:837`) compares `idx > spec.tiers[t].at` against `TEMP_IDX[tempKey]` — the function
>   takes **no duration or shape input at all**. A 20/40/65 L ladder is keyed on trip LENGTH, so it
>   cannot be expressed as a tier.
> - **`STRATEGY_SHAPE_POLICY` is binary.** Its keys are `day` and `overnight` (`GearKit.mjs:926`):
>   a trim set and an add set. Three capacity bands need three durations, not two shapes.
>
> So a backpack ladder requires a **third, duration-keyed policy** with its own vocabulary and three
> consumers (the optimizer, the Pack summary, the Active Trip list) — and it must satisfy the
> Ultralight constraint recorded at `GearKit.mjs:790-812` (a shape `add` is skipped in Ultralight, so
> a capacity rule spelled as an add would silently vanish in that mode).
>
> That is why it is recorded rather than built: it is a mechanism with three consumers, not a row in
> a table. It needs four design answers first — the band boundaries, whether the ceiling is a hard
> cap or advice, whether a day trip gets a pack at all, and how the recommendation reads when the
> user owns nothing in the smallest band.
> capacity band at what trip length, how it escalates), not a rename. Note the constraint recorded
> at `GearKit.mjs:790-812`: a layer added as a shape `add` is SKIPPED in Ultralight, so a tier spelled
> that way would silently vanish in that mode — the headlamp is kept in a `base` set for exactly this
> reason.

> Nor does §6's completion cover the **Gear Optimizer's own `GP-` series**, which is tracked separately from the
> `D-` numbering: the weather-window question, Pack Summary's `all` mapping, the Layering Anatomy
> staleness, strategy-popover positioning, the legend vocabulary, the backpack weight ladder, and the
> visible-only event refresh. **GP-5 in particular is currently unverified** — the earlier claim that
> "a trip starting tomorrow reads today's weather" could not be located in
> `src/panels/GearOptimizerPanel.mjs`, which has no weather-service call and no trip start date at
> all (its temperature is a manual slider persisted in `localStorage`, defaulting to 5). The finding
> needs re-establishing from the code before it is fixed, and is recorded here as unverified rather
> than closed on the strength of a summary.

**Part II (§22–§25)** holds the gear domain's deep documents and the PR specs, absorbed from the
files that used to sit beside this one (§22). One document, one numbering — the former
`docs/gear-surface-inventory.md` is §23, the former `docs/gear-checklist-pack-consistency-audit.md`
is §24, and the specs are §25. **All 66 PRs are specified there** (§25.1–§25.66): eight came from the
absorbed spec files, fifty-eight were written from the findings (§25.9–§25.66).

---

## 0. Purpose

One section per plugin, each stating what the plugin **owns**, the **job** it serves, the
**bugs** found in it with file:line evidence, the **PRs** that fix them, and the deliberate
behaviour a repair must not break.

The audience is whoever is about to touch a plugin. The question this document answers is not
"what does this plugin do" — the code and the handbook answer that — but **"what is wrong with
it right now, how do I know, and what do I do about it"**.

A plugin section is allowed to conclude *no findings*. That is a real result: it is a check
against the eleven named classes with a stated set of files, not an impression. What it must
never be is silent, which is why every plugin in the ledger carries an explicit status.

## 1. What this document is not

There are three documents a plugin could be described in, and this is a fourth. Keeping the
seams clean is what stops all four from drifting:

| Document | Owns | Does not own |
|---|---|---|
| `fixtures/plugin-surfaces.json5` | The **ownership contract** — which plugin owns which sidebar tab, widget slot, panel, designer surface, badge and notification | Whether any of it works |
| `docs/app-feature-handbook.md` §3 | The **catalogue** — what each plugin is for, plus forward-looking *suggestions* | Defects; suggestions are not findings |
| **§23 Appendix A** (the former `docs/gear-surface-inventory.md`) and **§24 Appendix B** (the former `docs/gear-checklist-pack-consistency-audit.md`) | The deep geometry of the gear domain — surfaces and jobs, the storage map, the closet hand-off boundary | Other plugins |
| **this document** | **Defects** — what is wrong, proven from source, with a PR each | The contract, the catalogue, or aspirational design |

`fixtures/plugin-surfaces.json5` is the authority for ownership and this document cites it
rather than restating it. `npm run audit:widget-plugins`
(`scripts/audit-widget-plugin-mappings.mjs`) already enforces that contract mechanically —
unknown `pluginId`, ownership parity, surface coverage, unsurfaiced slots, registry meta
pluginIds, and plugin colour distinctness. Those checks are *not* repeated here.

When a finding here contradicts the handbook or the source, **verify the source and fix the
document that is wrong** (`AGENTS.md` §7.1). Proposed behaviour is never recorded as shipped
behaviour.

## 2. The method — eleven defect classes

Every plugin is checked against the same eleven classes. This is what makes "clean" mean
something: a section without findings is a section where all eleven were applied to a stated
file set and came back empty.

| | Class | Signature to look for |
|---|---|---|
| **C1** | A surface states a fact the app never stored | A count, weight or status rendered from something other than the canonical seam for it. The repo's headline bug class. |
| **C2** | A mutation that writes only locally | `localStorage.setItem` on a key the same surface also reads, with no matching RPC. Survives the re-render, dies on the next fetch. |
| **C3** | A failure shown as success | `.catch(function () {})`, `.catch(() => {})`, a success toast fired before the await resolves, a local write that is not reverted when the server write fails. |
| **C4** | One judgement with more than one owner | A second normalizer, parser or regex for a decision that already has an owner (the `coordinatePair` class, `AGENTS.md` §4.1). Two owners can disagree; one cannot. |
| **C5** | A second implementation of a shared thing | Two globals with the same name and different signatures; a copied helper the shared one already provides. |
| **C6** | A label that promises behaviour the code does not do | "Create" that overwrites; "added" after an update; a hint that names an action nothing performs. |
| **C7** | An output-boundary escape gap | User-influenced markup spliced into a text attribute (`title=`, `aria-label=`, `placeholder=`, `alt=`, `content=`); unescaped `innerHTML` (`AGENTS.md` §3.6). |
| **C8** | An i18n gap | A key with no Spanish value; a bare English literal where the dictionary is the pattern (`AGENTS.md` §5.5). |
| **C9** | A dead surface still shipped or still warmed | An opener with zero callers; a `preload` or `FRAGMENTS_TO_WARM` entry nothing opens; a fragment built and served for a surface that cannot mount. |
| **C10** | A persisted key with no owner, namespace or migration plan | Raw key access outside the canonical adapter/helper; two keys written in lockstep by hand (`AGENTS.md` §4.3). |
| **C11** | An accessibility-floor miss | Target under 44×44px, focus not restored, `aria-expanded`/`aria-pressed` not tracked, state communicated by colour alone (`AGENTS.md` §5.2). |

**Each finding records:** severity (blocker / high / medium / low) · the words a user would
report it in · the root cause · file:line evidence · and a status of **established** (read in
source, reproducible by reading) or **suspected** (needs a live probe before it is fixed — the
fix PR then carries that probe).

**Honest exclusion.** Defensive `try { … } catch (_) { }` around non-critical work is this
repo's house style, not a finding. The `C3` sweep counts **swallowed promise rejections and
unreverted local writes**, not every `catch`. Stating the exclusion is what stops the class
inflating into noise: the raw count of `catch (_) { }` across `src/`+`js/` is 2,176, and
almost all of it is correct defensive code.

## 3. The debt the build already measures

Six gate baselines are already-audited defect lists, each with a count and a gate that fails on
growth. Rather than re-deriving them per plugin, the ledger **folds them in** — each entry keyed
to the plugin that owns the file. This is what turns twenty-five sections from opinion into
arithmetic, and it means most sections ship with a number behind them.

| Baseline | Size | Class | Count when this audit opened |
|---|---|---|---|
| `scripts/attr-escaping-baseline.json` | 55 lines | C7 | 119 findings across 49 files (zero tolerated for markup-in-a-text-attribute; the rest is the migration queue) |
| `scripts/font-contract-baseline.json` | 289 lines | C11 | 99 unshipped-family declarations across 36 files; 207 buttons across 60 files with no family rule (summed from the baseline’s own `files` map — see §5.2 for why this differs from an earlier recorded figure) |
| `scripts/gas-style-baseline.json` | 301 lines | C5 / C9 | scriptlet includes + classic scripts per file; `index-shell.html` alone carries 111 / 16, with 77 sanctioned ESM includes |
| `scripts/gear-storage-ownership-baseline.json` | 72 lines | C10 | 16 non-owner files, 2 writers |
| `scripts/coordinate-pair-ownership-baseline.json` | 29 lines | C4 | 28 private copies across 23 files |
| `scripts/window-namespace-repo-baseline.json` | 2,385 lines | C5 / C9 | per-file declared-global lists |

**Read those as the deliverable, not as paperwork.** Each one is a worklist that already exists
and already has an owner: the gate fails if the debt grows, and the numbers only fall when
someone pays it down. A plugin section cites its share instead of re-measuring it, and the
`--update` flag on each audit re-records after a deliberate reduction.

## 4. Owner resolution — plugin to files

Findings are only useful if they land on the right plugin. Ownership resolves in three steps,
each from an authority rather than from a filename:

1. **Widgets** — `src/widgets/widget-catalogue.mjs` → `window.__WIDGETS_CATALOGUE`, whose
   entries carry both the slot `id` and the owning `pluginId` (and `tripSlot` for the
   Active-Trip surface). This map is enforced against the fixture by `audit:widget-plugins`.
2. **Panels** — the `inspector: [{ panelId, file }]` arrays in
   `fixtures/plugin-surfaces.json5`, which name the panel's file directly.
3. **Sidebar / designer / active / badge / notification** — the fixture's own arrays.

Only then is the resolved file set swept for the C1–C11 signatures. Two consequences worth
stating, because they affect how the counts read:

- **Shared files are attributed once.** `src/views/ActiveTripView.mjs`, `RailMounts.mjs`,
  `ChromeMounts.mjs`, `js/views/trip-designer/*` and `src/widgets/widget-renderer.mjs` render
  many plugins' surfaces. A finding in one is recorded against the plugin whose surface it
  breaks and cross-referenced from the others, never counted twice.
- **A finding in shared chrome is a finding for every plugin that renders through it.** That is
  the point of auditing by plugin rather than by directory: a defect in the shared renderer is
  one bug with twenty-five owners.

## 5. The plugin ledger

### 5.1 The contract, as declared

Every plugin in `fixtures/plugin-surfaces.json5`, with its declared surface counts and its
audit status. Counts are the length of each `surfaces.*` array in the fixture as it stands;
`—` means the plugin declares no surface of that kind, `0` would mean a declared-but-empty
array (none exists today).

The fixture declares **25** entries — `^  {` count 25, top-level `id:` count 25. `docs/app-feature-handbook.md`
§3 says "26 plugin/system entries". Section 9 records the reconciliation; one of the two is wrong.

| # | plugin | label | tier | side | wid | insp | des | act | badge | notif | status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `system` | System Core | system | 1 | 5 | — | 1 | 3 | — | — | stage 5 — not yet audited |
| 2 | `statusBar` | Status Bar | system | — | — | — | — | — | — | — | stage 5 — not yet audited |
| 3 | `ultralight` | Ultralight Loadout Toggle | system | — | — | — | — | — | — | — | stage 5 — not yet audited |
| 4 | `tripDialer` | Trip Dialer | basic | — | 2 | — | — | — | — | — | **stage 2 — AUDITED (7.1)** |
| 5 | `weather` | Detailed Forecast | basic | 2 | 5 | — | — | 2 | — | — | stage 3 — not yet audited |
| 6 | `pitch` | Pitch Guide | pro | 1 | 1 | — | — | 1 | — | — | stage 3 — not yet audited |
| 7 | `celestial` | Celestial Outlook | pro | 2 | 2 | 2 | — | 1 | — | — | stage 3 — not yet audited |
| 8 | `lunar` | Lunar Forecast | pro | 1 | 2 | 1 | — | — | — | — | stage 3 — not yet audited |
| 9 | `sky` | Sky Map | pro | 1 | 2 | 1 | — | — | — | — | stage 3 — not yet audited |
| 10 | `locations` | Favourite Locations | pro | 2 | — | 1 | — | — | — | — | stage 3 — not yet audited |
| 11 | `discovery` | Discovery | pro | 1 | 1 | 2 | — | — | — | — | stage 3 — not yet audited |
| 12 | `map` | In-App Map | pro | 2 | 6 | 2 | — | 1 | — | — | stage 3 — not yet audited |
| 13 | `gearManager` | Gear Manager | pro | 4 | 2 | 2 | — | 1 | — | — | **stage 1 — AUDITED (section 6)** |
| 14 | `mock` | Scenario Mocking | pro | — | — | — | — | — | — | — | stage 4 — not yet audited |
| 15 | `insights` | Trip Insights | basic | 1 | 2 | — | — | 1 | — | — | **stage 2 — AUDITED (7.2)** |
| 16 | `tips` | Travel Tips | basic | — | 2 | — | — | — | — | — | **stage 2 — AUDITED (7.3)** |
| 17 | `adventureTeam` | Adventure Team | pro | 2 | — | 1 | — | — | — | — | **stage 2 — AUDITED (7.4)** |
| 18 | `activities` | Activities Customisation | pro | — | — | 1 | — | — | — | — | **stage 2 — AUDITED (7.5)** |
| 19 | `lifetime` | Stats | pro | 1 | 2 | 1 | — | — | — | — | **stage 2 — AUDITED (7.6)** |
| 20 | `achievements` | Achievements | pro | 1 | 1 | 1 | — | — | — | — | **stage 2 — AUDITED (7.7)** |
| 21 | `history` | Trip & Search History | basic | 1 | 1 | 2 | — | — | — | — | **stage 2 — AUDITED (7.8)** |
| 22 | `journal` | Trip Journal | pro | — | 1 | — | — | — | — | — | stage 4 — not yet audited |
| 23 | `network` | Network Control | pro | — | — | 1 | — | — | 2 | — | stage 4 — not yet audited |
| 24 | `notifications` | Notifications | pro | — | — | 2 | — | — | 1 | — | stage 4 — not yet audited |
| 25 | `sponsorslideshow` | Sponsor Slideshow | basic | — | 1 | — | — | — | — | — | stage 4 — not yet audited |

Twenty-five plugins: 3 system, 5 basic, 17 pro. Four carry an `inspector` surface pair
(`celestial`, `discovery`, `gearManager`, `history` are the larger ones; `lunar`, `sky`,
`locations`, `adventureTeam`, `activities`, `lifetime`, `achievements`, `network`,
`notifications` carry one panel each), and **ten plugins declare no sidebar surface at all** —
they reach the user only through a widget, a panel, a badge or a notification. A plugin with no
way *in* is only reachable if its widget is enabled, which is why a broken widget is a lost
plugin rather than a lost card.

Three plugins declare **no surface whatsoever** — `statusBar`, `ultralight` and `mock`:

- `statusBar` is described in the handbook as the meta-gate for status badges (its own surface
  list is empty; the badges it gates are declared on `network` and `notifications`).
- `ultralight` gates the Comfort/Ultralight loadout choice consumed by the gear surfaces, and
  declares nothing.
- `mock` (Scenario Mocking) declares nothing.

An empty surface list means the plugin is invisible to the gallery, to `audit:widget-plugins`
surface coverage, and to this audit's owner resolution. Whether each is *deliberately* a
pure gate or an unfinished wiring is a stage-5 question and is recorded as **suspected** rather
than assumed.

One surface is **not a plugin and is not in this table**: the shared Trip Designer. The fixture gives
it a single declared surface (`system` → `.td-inspector`) while the surface itself is the app’s
largest — a 10,284-line view template, 33 modules, and the deployed trip draft every trip surface
reads. It is audited in **section 8**, and its share of the registry gaps D21/D25 counted is stated
there.
The **Active Trip** workspace is the second such surface: the ten `active` panels the fixture
declares belong to their plugins, while the host file every one of them runs inside
(`src/views/ActiveTripView.mjs`, 14,415 lines) belongs to none. It is audited in **section 9**, and
the fixture dimension that points at it is itself unvalidated — that is its D40.
The **Dashboard** is the third such surface: no plugin id claims it (the fixture's 25 entries contain
no `dashboard`), and its canvas is described only obliquely — through 25 plugins' `mode: 'dashboard'`
sidebar tabs (14 of them) and their `widget` arrays. It is audited in **section 10**, and its centre is that the
host's own vocabulary (which widget ids exist, and what each label says) has more than one home.
The **bootstrap and loading surface** is the fourth: the fixture contains no `loader` token at all — no
plugin declares the loading screen — yet every plugin's first paint passes through it (the loader
component, the shell's staged boot, the loadout's pending spinner and the error path they hand off to).
It is audited in **section 11**, whose centre is that the boot path's error handling exists twice in one
document and the second copy is the one that runs.

### 5.2 Attributable debt already measured

Debt the gates already count, resolved to the plugin that owns the file (§4). Only figures that
**reconcile against the baseline's own contents** are stated here; for the rest the owned files
are named rather than counted, because a number nobody can re-derive is worse than a list.

**A correction this audit makes.** An earlier record described the font-contract debt as "110
unshipped-family declarations across 47 files". Summing that baseline's own `files` map gives
**99 declarations across 36 files** (and 207 no-family buttons across 60). The `--update` flag
records the same map the gate reads, so 99/36 is the figure the build acts on; the 110/47 figure
does not reconcile and should not be quoted. This is exactly the class of error the audit exists
to remove — a doc number that outlives the debt it described.

| Owner | C7 attr-escaping (exact) | C11 font-contract (files owned) | other classes |
|---|---|---|---|
| `(platform / shared)` | **15** | 16 unshipped-family + 18 button files (auth, styles partials, shared chrome, print-export, PdfService, Terms/Landing, TripDesignerView, ActiveTripView.html) | C5/C9: `index-shell.html`, ModalsController, the whole gas-style baseline; the Trip Designer family — section 8 (**115** of the window-namespace baseline’s 1,699 entries); the Active Trip host — section 9; the Dashboard host — section 10 (**699** i18n entries in a second home, 101 `window.*` assignments across its three host files, and 41 canonical widget ids against 30 catalogue entries) |
| `system` | **18** | 4 + 6 (PreferencesPanel, NotesFull, Notes, ApiKeysPanel, SpaceInvadersPanel, Footer/Rail/Shell) | C9: the retired-AGM chain |
| `gearManager` | **29** | 7 + 8 (GearClosetPanel, GearOptimizerPanel, GearPack*, GearWeight, GearCategory, GearEditDialog, GearSwapDialog, AllGearManager) | **C10: the whole gear-storage baseline** (19 files / 26 key accesses — §18 item 5; the block spans several plugins, not just this one); C1/C2/C3/C6 — section 6 |
| `weather` | **24** | 1 + 5 (Weather*, Forecast*) | — |
| `lunar` | **8** | 1 + 0 (LunarForecastPanel, LunarPhaseDialog) | — |
| `tripDialer` | **5** | 1 + 0 (TripDialerFullWidget) | C10: 3 files of the storage baseline (`td_gear_checklist` readers); **C1 ×2, C4, C5 — section 7.1** |
| `discovery` | **4** | 0 + 3 (inspirationWidget, InspirationWidget, TripDatePicker) | — |
| `adventureTeam` | **3** | 0 + 2 (CrewPanel, CrewQuickEditor) | **C3/C2 — section 7.4** |
| `sky` | **2** | 0 + 0 | — |
| `celestial` | **2** | 0 + 2 (CelestialOutlookWidget/Panel) | — |
| `achievements` | **2** | 0 + 0 | **C9 (low) — section 7.7**; the batch's cleanest plugin |
| `notifications` | **2** | 0 + 2 (NotificationFeedPanel, NotificationsConfigPanel) | — |
| `map` | **1** | 1 + 2 (MapPanel, SavedRoutesPanel) | C4: coordinate-pair copies in the map/designer family |
| `activities` | **1** | 0 + 2 (ActivitiesConfigPanel, CustomActivityPackPanel) | **C4/C2/C9 — section 7.5.** Note the C11 list already knows `CustomActivityPackPanel.mjs`; the fixture does not (D21) |
| `lifetime` (Stats) | **1** | 0 + 1 (StatsPanel) | **C9/C4 — section 7.6** |
| `insights` | **1** | 2 + 0 (ScoreWidget) | **C9, C4/C5 — section 7.2** |
| `sponsorslideshow` | **1** | 0 + 1 (SponsorFullWidget) | — |
| `history` | **0** | 0 + 2 (PastTripLogs, TripHistoryFullWidget) | **C5/C4, C9 — section 7.8** |
| `locations` | **0** | 1 + 1 (FavouritesPanel) | — |
| `journal` | **0** | 2 + 2 (JournalWidget.css, JournalFullWidget, JournalView) | — |
| `pitch` | **0** | 0 + 1 (PitchGuidePanel) | — |
| `tips` | **0** | 1 + 0 (AdviceTipsCard, Inspiration) | no findings of its own — section 7.3; owns the store D14 needs |
| `statusBar`, `ultralight`, `mock` | — | — | nothing attributable — no declared surface owns a file |

The C7 column sums to **119 findings across 49 files**, which is the baseline's own total — that
reconciliation is why the C7 numbers are exact and the C11 ones are lists. The file-by-file map
is in §20 so any line can be checked.

Two rows are worth reading twice, because they are the reason this document exists:

- **`gearManager` carries 29 of the 119 C7 findings and all 16 files of the C10 storage
  baseline** — the largest addressable block of measured debt in the app. And it is the plugin
  whose defects section 6 proves are *behavioural* (silent data loss, silent non-persistence),
  not merely stylistic. Measured debt and real defects land on the same plugin.
- **`(platform / shared)` carries 15 C7 findings and 34 of the font files, and belongs to no
  plugin.** That is the debt most likely to sit unpaid, because no plugin's stage will claim it
  — which is why it is a row in this table instead of being hidden inside a plugin's total.

---

## 6. Stage 1 — `gearManager` (Gear Manager)

**Owns** — 4 sidebar surfaces, 2 widget slots, 2 inspector panels, 1 active-trip surface
(`fixtures/plugin-surfaces.json5:580`). The widget slots resolve through
`src/widgets/widget-catalogue.mjs` to `slot-gear-closet` (dashboard, `GearClosetWidget`) and
`slot-gearpack-at` (Active Trip, `GearPackWidget`). The inspector panels name their files
directly in the fixture: `gear-optimizer` → `src/panels/GearOptimizerPanel.mjs` and
`gear-closet` → `src/panels/GearClosetPanel.mjs`.

**Job** — plan/pack, gate, audit and report: the pack plans and gates (its confirmation flips
the card to a summary), the closet audits inventory and weight, and the optimiser recommends.
It is the only plugin in the app that does all four, which is why it holds the largest share of
measured debt in §5.2 — and why its defects have the widest blast radius.

**Files in scope** —
`src/panels/GearClosetPanel.mjs` (4,271) + `.css` (2,509),
`src/panels/GearOptimizerPanel.mjs` (7,297) + `.css`,
`src/views/widgets/GearPackWidget.mjs` (5,759 → 6,032 working tree),
`GearPackCore.mjs` (4,111), `GearPackRender.mjs` (1,783), `GearPackEditModal.mjs` (678),
`GearWeightWidget.mjs` (782), `GearCategoryWidget.mjs` (413),
`GearClosetWidget.mjs` (320), `GearClosetFullWidget.mjs` (119), `GearPackFullWidget.mjs` (244),
`GearWeightFullWidget.mjs`, `GearCategoryFullWidget.mjs`, `PackWeightSummary*.mjs`,
`SummaryFullWidget.mjs`, `src/components/GearEditDialog.html` (4,072),
`server/rpc/gear-items.js` (936), plus the retiring legacy family (§6 D5).

### Findings

**→ Specs.** The eleven findings below are specified in **§25.1–§25.8** (the same eight rows as
PR-SEP-1…8 in §17). Each spec carries the contract, the tests, the mutation proofs and its
deployment note; this section stays the evidence.

The findings below span the whole `gearManager` plugin. This table answers the narrower question
"what is wrong with the **Gear Closet**, and with the add/edit dialog?", because that is the
surface a user spends time in and the one this audit was asked about first.

| Surface | Owning file | Findings |
|---|---|---|
| Gear Closet panel (full) | `src/panels/GearClosetPanel.mjs` | **D1** (no create guard), **D2**, **D3** (inline rename), **D7**, **D8**, **D9**, **D10** |
| Add / Edit dialog | `src/components/GearEditDialog.html` | **D1** (the `added` toast + `_forceCreate`), **D11** (fields the merge drops) |
| Item detail subpanel | `GearClosetPanel.mjs:3261` | **D2** (the type button), **D11** |
| Delete paths (single + bulk) | `GearClosetPanel.mjs:2642`, `:3535` | **D3**, **D10** |
| Dashboard closet widget | `src/views/widgets/GearClosetWidget.mjs` | **D7** (raw key read) |
| Pack hand-off into the closet | `src/views/widgets/GearPackWidget.mjs` | **D4**, **D8** |
| Server CRUD for the closet | `server/rpc/gear-items.js` | **D1**, **D2** (the unused RPC), **D3** |
| The retired second closet | the legacy AGM family | **D5** |

The three closet findings that are easiest to miss, because they are *silent* rather than loud:
**D9** (a whole local-mirror path that has never executed), **D10** (a failed delete that stays
invisible until the next reload) and **D11** (an edit that drops fields it was sent).

#### D1 — Creating an item whose name you already own silently destroys the existing item

**Severity: blocker (data loss).** **Established.**

*What a user would report:* "I added a second pot and my other pot disappeared" — or, more
often, "I added an item and my count didn't go up, and something else changed."

*Root cause.* An explicit create is an unconditional overwrite. `addGearItemServer`
(`server/rpc/gear-items.js:664`) performs no uniqueness check, then writes `gear_items` with
`updateOne({ userId, name }, { $set: doc }, { upsert: true })` where `doc` is built from
`normalizeItemFields` — a shape that fills every absent field with `''`, `0`, `1` or `[]`. The
sheets mirror is worse-behaved in the same direction: `upsertRowToMasterGearSheet`
(`server/rpc/gear-items.js:244`) matches the incoming name against an existing row and replaces
it wholesale, `rows[i] = itemToSheetRow(item, newName, idx, columnCount)`, and that builder
(`server/rpc/gear-items.js:163`) initialises the row with `new Array(columnCount).fill('')` —
every column the create form did not supply is blanked. The Gear Closet reads
`getGearLibraryFull` → `GearRepository` → the `sheets` collection (the handler says so itself at
`server/rpc/gear-items.js:39`), so the mirror is what the user sees.

*Why it reads as success.* `handleSuccess` in `src/components/GearEditDialog.html:3963` toasts
`added to gear closet` on the create path, and the create path is selected by `_forceCreate`
(`:1966`, `:2380`) which is set precisely so a pre-filled create keeps ADD chrome.

*The illusion of a guard.* `ensureGearIndex` (`server/rpc/gear-items.js:360`) creates a unique
`{ userId, name }` index — on `gear_items`, the store the closet does **not** read. So the app
appears to enforce uniqueness, and structurally cannot.

*Where the guard does and does not exist.* The pack already guards its own create launch
(PR-GP-7, `_gpOwnedTwinOf` at `src/views/widgets/GearPackWidget.mjs:1837`, used at `:3988`). The closet's own
toolbar `+ Add Item` and its group-header `+` do not (`_triggerAddItem` at
`src/panels/GearClosetPanel.mjs:1926`, `_triggerAddInGroup` at `:1936`).

*Repro (by reading).* Open the closet, `+ Add Item`, type a name you already own, fill only the
weight, save. The toast says added; the existing item's brand, description, photo, URL and tags
are gone; the row count is unchanged.

**→ PR-SEP-2 (server contract), PR-SEP-3 (the closet's guard).**

> **✅ RESOLVED — PR-SEP-1, PR-SEP-2, PR-SEP-3.** Shipped `601af251`, `e44ca587`, `6acf4482`.
> One normalizer decides ownership (`src/services/gearNameKey.mjs`; the server's copy is pinned to
> agree by `server/rpc/gear-items.name-key.tests.js`, because D8's shape is one judgement with
> several owners). `addGearItemServer` now **refuses** a normalized duplicate and answers
> `{ duplicate: true, code: 'DUPLICATE_NAME' }`; the deliberate duplicate passes `allowDuplicate: true`.
> The dialog turns that refusal into a question instead of a success toast. Note the direction:
> `GearPackCore._normGearName` is **frozen** — `td_gear_checklist` is keyed by it — so the seam was
> made for the closet to join the pack, not the reverse.

#### D2 — The item detail's weight-type button never persists

**Severity: high (silent non-persistence, and every weight figure in between is wrong).**
**Established.**

*What a user would report:* "I marked my puffy as worn and it went back to base weight when I
reloaded it."

*Root cause.* The Base/Worn/Consumable badge (`src/panels/GearClosetPanel.mjs:3367`,
`data-gc-detail="cycle-type"`) is handled at `:4237`: it sets `isWorn`, `isConsumable` and
`markedAsWeightType` on the cached item, writes localStorage, calls `_notifyGearChanged()`,
re-renders the detail and re-mounts the panel. **It issues no RPC.** The panel's complete RPC
surface is `getGearLibraryFull`, `addGearItemServer`, `editGearItemServer`, `deleteGearItemServer`
— verified by grepping all four call sites. So the flip survives every re-render and dies on the
next server fetch, and in the meantime worn weight is excluded from base weight on every surface
that reads it.

*The unused seam.* `setGearWeightTypeServer` is allowlisted (`server/rpc/gear-items.js:11`) and
fully implemented (`:915`): it writes the type to `gear_items` and mirrors it into the sheets
`markedAsWeightType` column through `setWeightTypeInMasterGearSheet` (`:287`), invalidating the
repo cache. It has **zero live callers** — its only callers are `gearClosetData.mjs:482/520`,
reachable solely through the dead All Gear Manager of D5.

*Why the patch path is unreachable.* `_persistInlineEdit` (`:3096`) does accept a
`markedAsWeightType` patch, but `_beginInlineEdit` (`:3139`) only ever emits `name`, `brand` or
`weight`, and the table's Type column was removed (pinned by the group at
`src/panels/panel-content.tests.js:4739`). The branch is dead code today.

**→ PR-SEP-4.**

> **✅ RESOLVED — PR-SEP-4.** Shipped `866328f0`. The `cycle-type` handler now calls the
> already-allowlisted `setGearWeightTypeServer`; the seam existed with **zero** live callers, so this
> is a missing call rather than new behaviour. The trap worth keeping: the write alone would have
> looked right and not worked — every reader gates on
> `typeof markedAsWeightType === 'number' && === 1`, so a string would have persisted the flip and
> still never restored it. `GearClosetPanel.weight-type-persistence.tests.js` proves the round trip
> through the server's real `parseSheetWeightType`. A failed save is reported, never swallowed.

#### D3 — Renaming onto a name you already own leaves a ghost that a later delete takes with it

**Severity: high (silent cross-item deletion).** **Established.**

*What a user would report:* "I renamed one thing and later deleted it and an unrelated item
vanished too."

*Root cause.* Two stores, two different collision behaviours. On `gear_items`,
`editGearItemServer` (`server/rpc/gear-items.js:695`) handles a collision correctly: the rename
insert fails with code 11000, so it updates the existing name and deletes the original — one
document. The sheets mirror is called with the **original** name
(`upsertRowToMasterGearSheet(sheets, userId, origName, updatedItem)`), which matches the
original row and renames *that* row to the duplicate name. Sheets now holds **two** rows sharing
a name where `gear_items` holds one — the stores have diverged.

The consequence is `removeRowsFromMasterGearSheet` (`server/rpc/gear-items.js:48`), whose filter
drops **every** row whose name matches the target set. Deleting the one item removes the
unrelated other from the closet.

*Reachable from the UI without the dialog.* The table's inline rename calls
`editGearItemServer(originalName, vocab)` with `vocab.item` set to the new name
(`src/panels/GearClosetPanel.mjs:3126`) and performs no collision check.

**→ PR-SEP-2 (the server refuses the rename), PR-SEP-1 (one normalizer decides).**

> **✅ RESOLVED — PR-SEP-1, PR-SEP-2 (rename half).** Shipped `601af251` and `e60a1269`.
> `editGearItemServer` now refuses a rename onto a name already owned, **before either store is
> touched** — once `upsertRowToMasterGearSheet` has renamed the row there is nothing to un-rename it
> back to, which is precisely how the two stores diverged. The client half matters as much: the
> inline rename mutates the local cache *before* it asks the server, so a refusal is now **rolled
> back** (both storage keys, panel repainted, user told) rather than warned into the void. A rename
> is not a collision with itself, or case-only and punctuation-only edits could not be saved at all.
> *(The rename half was committed as `e60a1269` under the label PR-SEP-4b rather than folded into
> PR-SEP-2; the contract this row specifies is what shipped.)*

#### D4 — "Create it anyway" cannot do what it says, and "Duplicate" cannot survive a refetch

**Severity: medium (the app contradicts its own prompt).** **Established.**

*Root cause, part one.* The pack's duplicate prompt (`_gpAskDuplicateCreate`,
`src/views/widgets/GearPackWidget.mjs`, shipped in PR-GP-7) tells the user: *"Creating a second
row with the same name makes the pack read the item oddly — packed and unpacked at once. Pack
the one you own, or create a separate item."* Its second choice re-enters the unchanged launch
with the **same name**. Given D1, no second row is created — the first is destroyed. The copy is
therefore untrue in the worst possible way: it promises a parallel item and delivers an
overwrite.

*Root cause, part two.* `globalDuplicateGearFromDetail`
(`src/panels/GearClosetPanel.mjs:3627`) pushes a copy named `<name> (Copy)` into the local cache,
then calls `addGearItemServer`. Press Duplicate twice and the sheets upsert overwrites the first
copy, so the panel displays two `(Copy)` rows while the server holds one until the next mount
clears `_gearFetched`. `globalDuplicateGearFromDetail` also swallows its own failure with
`.catch(function () {})`.

**→ PR-SEP-1 (unique-name minting), PR-SEP-3 (corrected prompt copy).**

> **✅ RESOLVED — PR-SEP-3b, PR-SEP-4c.** Shipped `8670a471`, `acc3ad0b`.
> Both halves closed. The **prompt** half: `_gpAskDuplicateCreate`'s "create a separate item" now
> threads PR-SEP-2's `allowDuplicate` through the launch, so the copy is finally **true** — it
> promises a parallel item and delivers one instead of asking the same question twice. The copy text
> is unchanged, which is the point: it became accurate because the behaviour changed.
> The **minting** half: `globalDuplicateGearFromDetail` now mints `(Copy)`, `(Copy 2)`, `(Copy 3)`…
> and asks the **PR-SEP-1 normalizer** whether a name is taken rather than comparing strings itself —
> this was a fourth surface needing "do I already own this?", which is exactly how D8's three-way
> split happened. Its swallowed `.catch(function () {})` is gone: a failed duplicate rolls the local
> push back **by identity first, then index** (removing by index alone after a re-order would be a
> second silent data loss), clears `_gearFetched`, and tells the user.

#### D5 — The legacy All Gear Manager is a second, complete Gear Closet that still ships and still warms

**Severity: medium (dead weight in every page load; a live ambiguity for the next editor).**
**Established.**

*Evidence.* `window.globalOpenAllGearManagerDirect`
(`src/controllers/ModalsController.html:2124`) is the **only** `global*Direct` opener defined
anywhere in `src/` or `js/`, and it has **zero callers** in `src/`, `js/` or `proposal/`. Its
fragment is nevertheless built (`server/build-legacy-pipeline.js:634`), preloaded
(`src/views/index-shell.html:39`) and warmed (`FRAGMENTS_TO_WARM` at
`src/controllers/ModalsController.html:2515`). Its include is live at
`src/views/index-shell.html:564`, and its satellite modules are included too
(`gearClosetDialogs.mjs` at `:1605`, plus `gearClosetData.mjs`, `gearLibraryStore.js`,
`gearImporter.js`, `gearValidator.js`, `filterEngine.js` at `:552–556`).

*Scale, measured.* A census of the family's **81 declared window globals** finds **53 with zero
callers outside the family**. The live remainder is small and known: `globalShowImagePreview`
(3 refs, used by the closet), `globalExportGearLibraryToCsv` (4, via `js/gear-exporter.mjs`),
`globalClickSelectFile` (5), `globalSetWeightUnit` (8, UnitsPanel/PluginsManager),
`globalImportDefaultGear` (3, ImportDialog), `globalSoftRefreshAllGearManager` (6),
`loadAllGearManager` (7), `invalidateAllGearCache` (4), `globalGetActiveDocument` (4),
`globalGenerateSampleGear`/`Rows` (6/4), `globalParseCSV` (1), `globalShowImportDialog` (1),
`globalShowQuickEditGearModal` (2), `currentWeightUnit` (4). Everything else the family declares
is unread.

*Why it is a defect and not just dead bytes.* Three concrete costs:

1. **Two globals, one name, different signatures.** `gearClosetDialogs.mjs:274` defines
   `globalDeleteGearItem(itemName, btnEl, event)`; `GearClosetPanel.mjs:3535` defines
   `globalDeleteGearItemFromDetail(idx)`. Nothing today calls the first — and the two are
   one plausible autocomplete apart.
2. **The app's only duplicate detector is dead.** `globalDetectGearDuplicates`
   (`src/components/gearValidator.js:96`) — the normalized-name comparison — has zero callers
   outside the family. That is precisely why D1 had no guard to reuse.
3. **It costs every page load** a preload, a warm, and six included modules, for a modal that
   cannot be opened.

*This finding is also a C9 finding for `system`* (the fragment chain lives in shared shell chrome)
and is recorded once here, cross-referenced from §7 stage 5.

**→ PR-SEP-7.**

> **✅ RESOLVED — PR-SEP-7.** Shipped `03536af6`. Removed: the fragment include
> (`index-shell.html:564`) and its preload (`:39`); `globalOpenAllGearManagerDirect`
> (`ModalsController.html`) — the only `global*Direct` opener in the codebase, zero callers, and now
> a loader for a fragment the build no longer produces; `'all-gear-manager'` from
> `FRAGMENTS_TO_WARM`; and the fragment source plus its `FRAGMENT_REPLACEMENTS` entry and
> freshness-manifest listing in `build-legacy-pipeline.js`. The dependency map above is why it was
> small: jobs 1 and 2 turned out to be unnecessary, so no global needed relocating.
>
> Two things fixed in passing: `gearClosetDialogs.mjs` was included **twice** (by the doomed fragment
> and by the shell), so it loaded two times on every page load; and `src/utils/Storage.html`'s header
> asserted a load-order contract against the All Gear Manager that no longer exists, so the sentence
> is corrected rather than left describing a file that is not there.
>
> build 0, no gear fragment in `public/fragments`, `check:mirror-pairs` PASS, `panel-content` 4121/22
> (pre-existing), `GearPackWidget` 1588/0, `GearPackCore` 350/0, `shell` 1139/0. `check:html-orphans`,
> `audit:console`, `audit:gas-style` and `audit:html-orphans` FAIL — verified identical at HEAD with
> these changes stashed, so pre-existing; the orphan is in `src/views/TripMainView.html`, untouched
> here.

> **📋 DEPENDENCY MAP (PR-SEP-6e — the analysis that preceded the removal).** Measured across
> `src/` and `js/`, excluding tests. The point of doing this before touching anything: the section's
> "live remainder" reads as fourteen globals the All Gear Manager owns, and it is not. **Only three
> are defined by the manager or its legacy twin**; the other eleven already belong to live surfaces.
>
> | global | defined in | other files referencing it |
> |---|---|---|
> | `globalExportGearLibraryToCsv` | `src/panels/GearClosetPanel.mjs` | 3 |
> | `globalShowImagePreview` | `src/panels/GearClosetPanel.mjs` | 2 |
> | `globalShowImportDialog` | `src/panels/GearClosetPanel.mjs` | 2 |
> | `globalClickSelectFile` | `src/panels/GearClosetPanel.mjs` | 4 |
> | `globalSetWeightUnit` | `src/panels/UnitsPanel.mjs` | 5 |
> | **`globalShowQuickEditGearModal`** | **`src/components/AllGearManager.html`** | 2 (`gearClosetDialogs.mjs`, `GearEditDialog.html`) |
> | **`globalImportDefaultGear`** | **`src/legacy/AllGearManagerComponent.mjs`** | 3 (`gearClosetData.mjs`, `ImportDialog.html`, `gearImporter.js`) |
> | **`currentWeightUnit`** | **`src/legacy/AllGearManagerComponent.mjs`** | 4 |
> | `globalSoftRefreshAllGearManager` | `src/components/gearClosetData.mjs` | 3 |
> | `invalidateAllGearCache` | `src/components/gearClosetData.mjs` | 5 |
> | `globalParseCSV` | `src/components/gearClosetData.mjs` | 3 |
> | `globalGenerateSampleGear` | `src/components/gearClosetData.mjs` | 2 |
> | `loadAllGearManager` | `src/components/gearClosetData.mjs` | 6 |
> | `globalGetActiveDocument` | `src/components/filterEngine.js` | **9** |
>
> **So the retirement is three separable jobs, not one 17-file sweep:**
> 1. **Relocate six** out of the family files — `gearClosetData.mjs` (5 globals) and `filterEngine.js`
>    (`globalGetActiveDocument`, the most widely used of all at nine external files). These are the
>    real relocation work, and `filterEngine.js` is the one to do first: a single global with nine
>    callers is cheap to move and expensive to discover late.
> 2. **Resolve three** that die with the manager but still have callers — `globalShowQuickEditGearModal`
>    (the closet's own quick-edit path routes through the dead panel) and the two on the legacy twin.
> 3. **Then remove** the 67 dead globals, the fragment, its preload, its `FRAGMENTS_TO_WARM` entry and
>    its build hook.
>
> **📋 SECOND PASS — the relocation work is very largely unnecessary, and here is why.** Measuring
> *which file* defines each global, rather than which file mentions it, collapses jobs 1 and 2:
>
> - **Job 2 is empty.** `globalImportDefaultGear` and `currentWeightUnit` are *also* defined in
>   `src/components/gearClosetData.mjs` (an ESM export at `:54`, a window assignment at `:623`) — so
>   they do not depend on the manager or on the legacy twin at all. And
>   `globalShowQuickEditGearModalFromRow`, the only global defined *solely* in `AllGearManager.html`,
>   exists to query `.agm-gear-row`, which only that family renders; its one caller
>   (`gearClosetDialogs.mjs:461`) queries the same dead rows. The function and its caller die
>   **together** — there is nothing to relocate.
> - **Job 1 is very largely unnecessary.** The six "relocate" globals are defined in
>   `gearClosetData.mjs` and `filterEngine.js`, and **neither file is in the removal set** — the
>   retirement is of the `AllGearManager.html` fragment and its wiring, not of the sibling modules
>   the shell already includes directly.
>
> **So the real work is job 3 alone**, and it is a smaller, more mechanical change than this
> section's framing implies: drop the fragment, its preload, its `FRAGMENTS_TO_WARM` entry, its
> `globalOpenAllGearManagerDirect` opener, its build hook, and the duplicate
> `gearClosetDialogs.mjs` include (it is currently included twice — once by the doomed fragment at
> `AllGearManager.html:937` and once by the shell at `index-shell.html:1621`, so that module is
> loaded two times today).
>
> **Not started.** This touches `src/views/index-shell.html`, `src/controllers/ModalsController.html`
> and `server/build-legacy-pipeline.js` — the build pipeline and the shell. Removing a fragment
> halfway leaves a broken `public/`, and there was not enough budget left to run the build and the
> full suite to prove otherwise. Recorded complete and ready rather than begun and unverified.

> **A file the finding does not name:** `src/legacy/AllGearManagerComponent.mjs` defines two of the
> three job-2 globals, and **nothing in the build pipeline or the shell references it** — it is dead
> weight that the section's file list does not currently include. If those two globals are genuinely
> reachable, they are being satisfied by something this map has not accounted for, and that must be
> settled before job 2 rather than assumed.

#### D6 — An offline add or edit is announced as success and then vanishes

**Severity: medium.** **Established.**

*Root cause.* Only deletes have an offline path. `gear_item_delete` is both enqueued on every
failure (`src/panels/GearClosetPanel.mjs:2726`, `:2735`, `:3595`, `:3601`) and registered
(`:4262`). `gear_item_edit` is enqueued and registered — but **by the optimiser only**
(`src/panels/GearOptimizerPanel.mjs:5355`, `:5370`, `:7287`), so a queued closet edit has no
handler when the optimiser panel has not mounted. `gear_item_add` **does not exist anywhere** in
the codebase. In the closet, `_persistInlineEdit`'s failure path is a `console.warn` and the
duplicate action's is `.catch(function () {})`.

The comment at `src/views/index-shell.html:315` claims the boot ordering exists so
`enqueue`/`registerHandler` for `gear_item_delete` and `gear_item_edit` work — the ordering was
fixed, but the closet's own add and edit paths still never enqueue.

**→ PR-SEP-5.**

> **✅ RESOLVED — PR-SEP-5b.** Shipped `b29b726d`. All three holes closed. `gear_item_add` now exists
> and is registered; `gear_item_edit` is registered **by the closet** instead of only by the Gear
> Optimizer, so a queued closet edit no longer replays as a no-op unless that panel happened to be
> mounted; and the closet's `_persistInlineEdit` failure — previously a `console.warn` — now queues
> and tells the user. The governing rule this establishes, and the one every queue type now follows:
> **a queue type must be registered by the panel that PRODUCES it.** A type whose handler lives in
> another panel drops work silently, arriving minutes later and attributed to nothing.
>
> A queued add replays **with the deliberate-duplicate opt-in it was made under** — without that,
> PR-SEP-2 would refuse the replay and the item would vanish a *second* time, later and with no
> prompt. A **refusal** is never queued: `DUPLICATE_NAME` arrives as a resolved value and is routed
> to the prompt before `handleFailure`, so the failure path only ever sees a genuine transport error.
> If that routing were removed, a refusal would replay as a real write — turning a question the user
> can answer into a silent duplicate.

#### D7 — Nine raw storage writes, two keys in lockstep, and no adapter

**Severity: medium.** **Established.**

`AGENTS.md` §4.3 requires versioned browser storage through `TripDialedStorage`
(`js/trip-dialed-storage.mjs`, `tripdialed.storage.v1.*`) with an owned reset, and prefers
centralized helpers over direct `localStorage` calls. The closet does not use it at all
(`grep TripDialedStorage src/panels/GearClosetPanel.mjs` → nothing). It writes
`td_gear_closet` directly at `:58`, `:2124`, `:2671`, `:3117`, `:3244`, `:3545`, `:3639`, `:4246`
— seven of those also writing `trip_dialed_master_gear_cache` by hand — and `_readItems()`
(`:65`) reads both keys with a `GearRepository` fallback. `GearClosetWidget.mjs:62` reads
`td_gear_closet` itself.

None of this is a new violation; it is the pre-existing pattern, and the gate
(`scripts/gear-storage-ownership-baseline.json`) records all 16 non-owner files. It is recorded
here because it is what makes D1 and D2 *look* like they worked: `_readItems()` prefers the local

**The surface is wider than this section's first count, measured for PR-SEP-6.** The pair has
**five writers and three removers**, not one file's nine writes: the closet's eight sites above,
`src/stores/appDataStore.mjs:245-246`, `src/panels/GearOptimizerPanel.mjs:6771-6772`,
`src/components/gearClosetData.mjs:84-85`, `src/components/ImportDialog.html:920`, plus the account
boundary's wipe list (`src/auth/Login.html:1624`); and at least eight readers across five plugins
(`GearClosetWidget.mjs:62`, `GearOptimizerPanel.mjs:465`, `ChromeMounts.mjs:184`,
`PitchGuidePanel.mjs:487`/`:755`, `GearCategoryWidget.mjs:103`, `ActiveTripFullWidget.mjs:164`,
`appDataStore.mjs:264`), most with their own copy of the
`td_gear_closet || td_all_gear || trip_dialed_master_gear_cache` fallback order. **And the key is
already registered as user-owned** — `js/trip-dialed-storage.mjs:64` lists `td_gear_closet` in
`USER_OWNED_KEYS` — so the registry knows the key and no writer uses the mechanism that maintains
it. That is what makes PR-SEP-6 a seam rather than nine edits, and it is the reason the PR's scope
names the two foreign writers explicitly.
copy, so a mutation the server rejected is still on screen.

**→ PR-SEP-6.**

> **✅ WRITE SIDE COMPLETE — PR-SEP-6, 6b, 6c, 6d.** Shipped `2be5a4a5`, `7ba27a0e`,
> `ffdd97b7`, `46ab7d61`. The panel's hand-written pair-writes went **11 → 1**, and the one that
> remains IS `_persistCloset`'s load-order fallback, asserted positively rather than tolerated.
> The three foreign writers (`appDataStore._persistGearCache`, GearOptimizerPanel, SummaryFullWidget)
> now go through `gearClosetStore.write()` with the raw pair kept as a fallback. All **13 readers**
> share one chain, `td_gear_closet → trip_dialed_master_gear_cache`.
>
> Two findings came out of measuring before touching, which is why this section reads differently from
> its first draft:
> - **The writers were symmetric.** All four wrote both keys correctly, so routing them was tidiness,
>   not a live data-loss fix — which is why it is the LAST of D7, not the first.
> - **The data loss was in the REMOVERS.** ImportDialog's "Replace" cleared only the primary, and
>   `readPersisted` reads `KEY || MIRROR`, so the next read fell through to the mirror and the whole
>   pre-import closet came back: *"Replace" silently did not replace* (`7ba27a0e`).
>
> The dead `td_all_gear` fallback is read once, by the store, and migrated forward — a device whose
> only closet ever lived there would otherwise lose it, which is data loss traded for tidiness.

#### D8 — Three private implementations decide whether you already own a name

**Severity: medium (a C4 finding — one judgement, several owners).** **Established.**

- `_normItemName` (`src/panels/GearClosetPanel.mjs:746`) → lowercase, runs of non-alphanumerics
  collapsed to a single space: `Sea to Summit` becomes `sea to summit`.
- `_stemItemName` (`:751`) builds on it, stripping version/model tokens (`v2`, `mk3`, bare
  numbers) so `Rain Shell V2` matches `Rain Shell`.
- `_normGearName` (`src/views/widgets/GearPackCore.mjs:727`) → lowercase, **all** non-alphanumerics
  removed: `Sea to Summit` becomes `seatosummit`.

The pack's own ownership test (`_gpOwnedTwinOf`) uses the GearPackCore version; the closet's
checks use its own. The two disagree on any name containing a separator, so two surfaces can
return opposite answers to "do I already own this?" — the exact failure mode `AGENTS.md` §4.1
now gate-protects for the coordinate pair, and the reason PR-GP-7's guard could not simply be
reused by the closet.

**→ PR-SEP-1.**

> **✅ RESOLVED — PR-SEP-1.** Shipped `601af251`. `src/services/gearNameKey.mjs` is the single
> judgement; `GearPackCore` and `GearClosetPanel` both delegate, each keeping its previous rule
> **only** as a load-order fallback so a pre-boot caller still gets the same key. The closet's use
> of the old weaker rule fed nothing but duplicate clustering, so aligning it cost nothing.
> Mutation-checked: changing the frozen rule fails 3 of 5.


#### D9 — The closet's "local mirror" writes have never executed

**Severity: medium (dead code on a write path, and a test that asserts it).** **Established.**

Every delete and the duplicate action attempt a local-mirror update through
`window.GearRepository`, each guarded by a `typeof` check that reads as defensive:

- bulk delete, `src/panels/GearClosetPanel.mjs:2680` — `if (window.GearRepository) { … deleteItem … save() }`
- single delete, `:3552` — the same guard in `finishDelete`
- duplicate, `:3644` — `if (window.GearRepository && typeof createItem === 'function') { createItem(dup); save(); }`
- the read fallback, `_readItems()` `:80` — `var repo = window.GearRepository; if (repo && typeof repo.getAll === 'function')`

**Nothing in the browser ever defines `window.GearRepository`.** The repository is a real ESM
class, `src/repositories/GearRepository.mjs` (`export default class GearRepository` at `:65`),
but it is consumed only by the server (`server/server.js:679`,
`await import('../src/repositories/GearRepository.mjs')`) and never attaches itself to `window`.
A repo-wide search for any definition form finds exactly two hits outside tests, both inside the
widget **preview sandbox**: `src/components/WidgetsPanel.html:2299` stashes the current value
(`_previewOriginalServices.GearRepository = window.GearRepository`, i.e. `undefined`) and `:2300`
installs a stub while a widget preview renders.

> **📌 CORRECTION TO AN EARLIER NOTE IN THIS SESSION.** A working note claimed this finding's
> root cause was wrong ("nothing defines `window.GearRepository` in the browser"). That misquoted it:
> the finding above already documents the preview-sandbox definition and correctly scopes the claim
> to the **running app**, which is right. The one nuance worth recording is narrower than that claim
> implied — inside the preview sandbox itself, the `_readItems()` read fallback (`:140`) *is*
> reachable, because the stub exposes `getAll()`. So block 4 is dead in the app and live in the
> sandbox, where it returns three fake items. Blocks 1–3 are dead everywhere: the stub has no
> `deleteItem` / `createItem` / `save`.

So all four blocks are dead in the running app, and the step the surrounding comment names
("Remove from GearRepository") describes work that does not happen. Two consequences:

1. **The local mirror the code claims to maintain does not exist**, which is why the client's
   only source of truth after a mutation is `cachedGearItems`/localStorage — the mechanism D1,
   D2 and D10 all lean on to *look* like they worked.
2. **A test asserts a path real users cannot reach.** `src/shell/shell.tests.js:1460` installs
   `window.GearRepository = { getAll: … }` in its sandbox, so a suite that exercises the
   repository fallback is proving a branch the browser never takes.

The same block also calls `window.AppCache.invalidate('gear-import')` (correct — that is the
invalidation key declared for `getGearLibraryFull` in `js/rpc-cache-policy.mjs:92`) and then
`window.AppCache.clear('getGearLibraryFull')`. `AppCache.clear` is declared with **no parameters**
(`js/app-cache.mjs:342`), so the argument is silently ignored and the call empties the whole app
cache. It over-clears rather than under-clears, so nothing breaks — but it reads as a targeted
invalidation and is not one.

**→ PR-SEP-8.**

> **✅ RESOLVED — PR-SEP-8c.** Shipped `d4ba2fbb`. The three dead WRITE branches are gone (bulk
> delete, single delete, duplicate); each guarded `deleteItem` / `createItem` / `save` on a global
> nothing attaches in the running app, and the preview stub has none of those methods. The **read**
> fallback is deliberately KEPT and its reachability is now recorded at the branch: the widget-preview
> stub does expose `getAll()`, so that block is dead in the app and live in the sandbox, where it
> returns three fake items. Removing it too would have changed preview behaviour, which is not what
> this finding asks for.
>
> The harm was not the dead bytes but the *claim*: the code named a second source of truth, and
> `cachedGearItems` is the only local one — the same mechanism D1, D2 and D10 lean on to look like
> they worked. A claim of a second source is how the real one stops being checked.
>
> 5/5, asserting the PREMISE as well as the removal — that the preview stub exposes only `getAll` — so
> if a `deleteItem` ever appears there, these branches were not dead and the reasoning has to be
> revisited rather than silently re-broken.

#### D10 — A failed delete is presented as success and stays invisible until a reload

**Severity: high (the screen and the server disagree, with no signal).** **Established.**

*What a user would report:* "I deleted something, it disappeared, and then it was back" — or,
worse, "I deleted it and something came back that I thought was gone."

*Root cause — an internal inconsistency about whether a mutation re-reads.* The add and edit paths
clear the fetch flag so the panel re-reads: `_refreshAfterAdd` sets `slotEl._gearFetched = false`
(`src/panels/GearClosetPanel.mjs:1922`) and the edit callback does the same (`:3246`). The delete
paths do the opposite — `slotEl._gearFetched = true; mount(slotEl);` in both the bulk path
(`:2742`, inside `.finally`) and `finishDelete` for the single delete (`:3582`). `mount()` fetches
the server only `if (!slotEl._gearFetched)` (`:2143`), so setting it to `true` deliberately skips
the re-read and renders the locally-pruned cache.

On success that is a harmless optimisation. On failure it is a lie that persists: `deleteGearItemServer`
rejects, the `.catch` enqueues `gear_item_delete` for later replay and then calls `finishDelete()`
anyway, so the item is gone from the panel — and because no fetch follows, it stays gone for the
rest of the session. It returns on the next reload, or is silently deleted then, depending on
whether the offline queue's replay succeeds. Either way the user is shown a state the server never
agreed to, which is the D6 problem arriving through the delete door.

**→ PR-SEP-5** (the same class as D6: a failure must not be rendered as success).

> **✅ RESOLVED — PR-SEP-5 (D10 half).** Shipped `cc7e350d`. A refused delete now **restores** the
> item at its original position — identity first, so a refetch that already restored it does not get
> a second copy — **clears** `_gearFetched` so the next mount re-reads the server, and tells the user
> it is **queued** rather than done. The enqueue is kept: restoring is not a retraction, and
> dropping the request would be a different data loss. Three call sites shared the defect
> independently (the single delete's catch, its no-transport branch, the bulk `.finally`) and now
> share one owner; the bulk path additionally tracks refused names, because a **partial** failure is
> not a finished delete.
>
> Setting `_gearFetched = true` was the mechanism of the lie, so that one line is pinned explicitly.
> `panel-content`'s single-delete group was **running with no transport at all** and was therefore
> silently exercising the offline path — its "item removed from the cached library" assertion pinned
> D10's bug as correct. It now has a transport and awaits the promise, so it tests what it is named
> for (a *successful* delete calling `closeSubPanel`, never `close()`), with a separate group pinning
> the refused case.

#### D11 — The edit callback drops the backpack fields the dialog sent

**Severity: low (self-corrects on the refetch, but the open detail is painted from the stale copy).**
**Established.**

`_itemToEditVocabulary` (`src/panels/GearClosetPanel.mjs:3065`) sends the dialog a full field set,
including the backpack spec (`isBackpack` `:3078`, `capacityL` `:3079`, `comfortWeightG` `:3080`).
The merge that applies the dialog's result back to the cache (`_openEditForm`'s callback at
`:3204`) copies `name`, `displayName`, `brand`, `category`, `subcategory`, `desc`/`description`,
`imgUrl`, `url`, `weight`, `markedAsWeightType` with its two legacy booleans, `bestForTemp`,
`bestForActivity`, `tags`, `price`, `quantity` and `unit` — and **not** `isBackpack`, `capacityL`
or `comfortWeightG`.

The callback then re-mounts with `_gearFetched = false`, so a refetch corrects the list. But before
it lands it explicitly refreshes the open detail subpanel from the merged cache —
`_refreshDetailSubpanel(fresh, idx)` at `:3251`, where `fresh = _readItems()[idx]` (`:3250`) — and
the detail card reads exactly those three fields (`:524`, `:1081`, `:1428`). So saving a capacity
change on a backpack can repaint its own detail card without a capacity until the network answer
arrives, and both the card and the list are built from a copy the code knows is incomplete.

**→ PR-SEP-8.**

> **✅ RESOLVED (backpack half) — PR-SEP-8b.** Shipped `d1a4104f`. The `onSave` merge in `_openEditForm`
> now copies `isBackpack`, `capacityL` and `comfortWeightG`. The consequence was subtler than a lost
> field: `merged` starts as a copy of `orig`, so the value the user had edited **away from** was
> retained — editing a capacity silently did nothing to the cached item. The refetch would have
> corrected the LIST, but not before `_refreshDetailSubpanel(fresh, idx)` repaints the open card from
> the merged cache, so the card being looked at showed the old value until a reload. Each numeric
> field is taken only when actually sent, so an unrelated edit cannot blank a spec by omission — the
> mirror image of the bug. 5/5, mutation-checked.
> *D9's half of PR-SEP-8 (the "local mirror" the code claims to maintain) is a different piece of
> work — see D9.*

### Protect — do not break these while fixing the above

- **The dual-store contract.** `gear_items` and the sheets Master Gear library are both written
  by add/edit/delete/import, deliberately, because the closet reads sheets. Any fix that writes
  one and not the other regresses the "item resurrects on the next fetch" bug.
- **Import semantics.** `importGearBatch`, `importGearItemsBulk` and `seedCategoryServer` upsert
  by design — an import must merge, never fail. Only explicit single-item creates get the
  collision refusal.
- **Tag and subcategory normalization in lockstep.** `normalizeTags`
  (`server/rpc/gear-items.js:110`) and `_normalizeGearTags`
  (`src/components/GearEditDialog.html:1610`) implement the same flatten/split/dedupe contract on
  purpose. Change one and the other must change with it.
- **Backpack specs round-trip.** `isBackpack`, `capacityL` and `comfortWeightG` exist in the item
  DTO, the row builder, the sheet header index and `ensureColumns` precisely so a save round-trip
  cannot drop them (`server/rpc/gear-items.js:265`).
- **The pack/closet ownership boundary.** Decided 2026-09-29: the pack may *launch* the closet's
  editor and may never *be* it — no pack-side closet editor, no pack-to-closet weight promotion,
  no rule or override authoring. PR-SEP-2/3 must not open that up.
- **The closet's filter/sort survival across re-mounts** (`_snapshotFilters`/`_restoreFilters`,
  `:2003`/`:2019`) and the findings-filter id re-resolution (`:3826`), which exist because a
  naive re-render loses the user's place.

### Unknown — needs a live probe before the fix is finalised

- Whether the create-collision overwrite is *observable* as a lost photo/tag in the running app,
  as opposed to only in the store — the dialog may re-supply more fields than reading suggests.
  **PR-SEP-2 carries the probe.**
- Whether any user data currently contains two sheets rows sharing a name (the D3 precondition).
  If it does, the refusal PR needs a one-pass reconciliation, not just a guard.
- Whether the closet's crash-free `_readItems()` path ever serves a stale local copy in practice,
  or whether the server fetch always resolves first — this decides how loudly D7 should be
  graded.

---

## 7. Stage 2 — planning and field (8 plugins, audited)

**Owns** — the eight plugins of the planning/field batch: 23 declared surfaces (8 sidebar entries,
12 widget slots, 4 inspector panels fewer the two that share a file, 1 active surface) plus one
**registered-but-undeclared** inspector panel (D21). None of the eight owns a storage key of its
own except `activities` (the custom-activity pair) and `adventureTeam` (the crew cache) — every
other number they show is borrowed from a repository or a seam, and that is exactly where this
stage's defects are.

**Procedure** — the eleven classes of §2 applied over the file set §4 resolves for each plugin,
with the same two rules as §6: a class only becomes a finding when it has file:line evidence and a
user-facing symptom, and a section is allowed to conclude *no findings of its own*.

Findings continue §6's numbering (D1–D11). Six of the fourteen below are **C4/C5** — the same
judgement made twice — which is the distribution stage 1 predicted: the classes cluster by plugin
family, not uniformly.

| Finding | Plugin | Class | Severity | One line | PR |
|---|---|---|---|---|---|
| D12 | `tripDialer` | C4, C5 | medium | "How many gear items do I own" is computed twice, from two key sets | PR-SEP-9 ✅ |
| D13 | `tripDialer` | C5 | medium | The rule engine and its dismissal store exist twice | PR-SEP-9 ✅ |
| D14 | `tripDialer` (store owned by `tips`) | C1, C6 | high | `td_tips_viewed` has no writer, so "never opened Tips" can never clear | PR-SEP-10 ✅ |
| D15 | `tripDialer` | C1, C5 | high | Badges are counted in a dialect `AchievementRepository` does not write, so the rule never fires | PR-SEP-10 ✅ |
| D16 | `insights` | C9 | medium | The plugin's only sidebar surface is rendered by nothing | PR-SEP-11 |
| D17 | `insights` | C4, C5 | high | Two `globalShowPanel` implementations; the Active Trip one is installed last | PR-SEP-11 |
| D18 | `insights` | C5 | low | The full panel carries a second copy of the pitch scorers and a fallback advisory engine | PR-SEP-11 |
| D19 | `adventureTeam` | C3, C2 | high | A crew write the server rejects is announced as saved | PR-SEP-12 |
| D20 | `activities` | C4, C2 | medium | One custom activity, two writers inside the plugin, a third store in the designer | PR-SEP-13 |
| D21 | `activities` | C9 | low | The plugin's second panel is not in the ownership contract | PR-SEP-13 |
| D22 | `lifetime` | C9 | medium | `slot-trends-at` is a declared widget surface with no widget | PR-SEP-14 |
| D23 | `lifetime` | C4 | medium | The lifetime trip count is reconciled three ways, one of which takes a maximum | PR-SEP-15 |
| D24 | `achievements` | C9 | low | `refreshAchievementsWidget` has no caller | PR-SEP-14 |
| D25 | `history` | C9 | low | Two inspector ids for one panel, and the registered one is in neither rail list | PR-SEP-15 |
| D26 | `history` | C5, C4 | medium | The trip-distance accessor family: 16 sites, four fallback orders | PR-SEP-15 |

`tips` has **no finding of its own** (§7.3) and `achievements` has one low one; both are results of
applying the checks, not gaps in coverage.

### 7.1 `tripDialer` (Trip Dialer)

**Owns** — two widget slots and nothing else: `slot-trip-dialer` (dashboard) and
`slot-trip-dialer-at` (Active Trip), both served by `src/views/widgets/TripDialerWidget.mjs`
(5,137 lines) with `src/views/widgets/TripDialerFullWidget.mjs` (2,025) as the dashboard/readiness
face and `src/components/TripDialerCompanionCard.mjs` (593) on the Briefing. No sidebar tab, no
panel, no active surface. Its declared dependency rule is `dependsOn: ['weather', 'gearManager']`
(`src/views/widgets/WidgetCatalogue.mjs`, `registerMeta('TripDialer')`).

**Job** — plan/pack and gate. The dialer owns no fact: it computes a readiness picture out of
weather, packing state, crew size, badge count, tips-read state and saved-route counts, and it is
the app's most aggressive consumer of other plugins' stores. Four of the five defects below live in
that seam.

#### D12 — "how many gear items do I own" is computed twice, from two different key sets

**Severity** medium · **Class** C4, C5 · **PR-SEP-9**

*Symptom.* The dashboard dialer and the Active-Trip dialer can print different closet counts for
the same user, and the Active-Trip one can count a cache nothing has written since the closet was
rewritten.

*Root cause.* Two private readers of one fact, with different shapes. `readGearItemCount()`
prefers the canonical seam and falls back to one key:

```
TripDialerWidget.mjs:1035-1050
  if (window.appDataStore && typeof getGearCount === 'function') → its number
  else td_gear_closet  → Array.length or Object.keys().length
```

`_readGearClosetCount()` uses a four-key chain (`TripDialerFullWidget.mjs:475-490`):
`td_gear_closet` → `trip_dialed_master_gear_cache` → `td_gear_closet_items` → `gear_items`. The
middle two are written by nothing in `src/` or `js/` — the file's own comment says so (`:473-474`,
"kept as legacy fallbacks only (no surface writes them today)") — so the longer chain is not a
better answer, only a second one. The canonical surface for this fact is the closet's own count
(`appDataStore`/`getGearLibraryFull`); this is the same split **§23.4** counted 10 statements of.

*Established* from source. The two numbers coincide whenever `appDataStore` is loaded and the
canonical key exists — which is why this is a maintenance defect rather than a reported one — and
diverge in exactly the states the fallbacks were added for.

#### D13 — the rule engine and its dismissal store are implemented twice

**Severity** medium · **Class** C5 · **PR-SEP-9**

*Symptom.* Dismissing a suggestion on the dashboard and on the Active Trip writes two different
stores through two different copies of the same three functions; a rule dismissed in one surface
reappears in the other, and any change to the dismissal shape has to land twice or the surfaces
drift apart.

*Root cause.* `readDismissed` / `isSuggestionDismissed` / `dismissSuggestionId` /
`restoreAllSuggestions` over `td_guide_dismissed_suggestions` are declared at
`TripDialerWidget.mjs:969-997`, and the dashboard-surface pair
(`readDashboardDismissed` / `dismissDashboardSuggestionId` over
`td_guide_dashboard_dismissed`) at `:1005-1030`. `TripDialerFullWidget.mjs` carries its own copies
of both (`:457` reading `td_guide_dismissed_suggestions`, `:1055-1075` the dashboard pair), as well
as its own rule-id → copy map (`:1094`) that restates the ids `TripDialerWidget.mjs` pushes
(`:2308`, `:2324`, …) — the `tips_not_started` branch is written out in both files
(`TripDialerWidget.mjs:2309`, `TripDialerFullWidget.mjs:1220`).

Two stores for two surfaces is the documented intent (the comment at `TripDialerWidget.mjs:1003-1006`
says so); two copies of the *accessors and the rule table* is not.

> **✅ RESOLVED — PR-SEP-9 (D13 half).** The duplication was worse than "a change has to land
> twice": the two rule tables had already **drifted**, and every divergence is a silent failure in
> the full widget's Proactive Advisor feed rather than a maintenance note.
>
> Measured, the engine emits **seventeen** dashboard rules and the full widget's two copies answered
> for **thirteen**. The four orphans — `api_key_missing`, `appearance_personalize`, `more_items` and
> `profile_incomplete` — produced three separate symptoms:
>
> 1. **A card labelled with its own machine id.** A rule with no table entry did not fail; it fell
>    through to the fallback branch, which renders the rule id uppercased (`API KEY MISSING`). That
>    reads as a deliberate label, which is why it survived.
> 2. **An action button that dismissed the card and opened nothing.** `_runDashboardAdvisorAction`
>    dismissed the rule on its FIRST line, before the if/else chain — so an unhandled rule still
>    dismissed, then fell off the end. A user in that panel who clicked "🔑 Connect API Key" or
>    "👤 Complete Profile" got a card that silently vanished, and a *dismissal*, so it never came
>    back. Four rules, one tap, permanent.
> 3. **Behavioural drift on the rules that WERE covered.** `nearby_celestial_event` escalated to the
>    full sky view in the compact widget but opened only the condensed panel here; and a two-button
>    card routed BOTH buttons to the same branch by rule id, so `gear_closet_empty`'s secondary
>    "⬆️ Import" opened the closet instead of the importer.
>
> `src/views/widgets/trip-dialer-facts.mjs` is now the single owner: both dismissal accessor sets,
> both forward seams (`openTripDesigner`, `openCelestialOutlookFullPanel`) and the seventeen-entry
> rule table, whose destinations are the compact widget's own — moved verbatim, because the compact
> widget is the engine's owner and the full widget's weaker copy was the one that had drifted. The
> full widget's private map, its id router and its five accessor copies are deleted; the compact
> widget's eighteen hand-written `wireById` blocks are replaced by wiring derived from the
> suggestions actually rendered, so **a rule added to the engine is actionable on both surfaces the
> day it is emitted** rather than the day somebody remembers to add it twice.
>
> Two things worth recording, because both are the failure mode this repo keeps meeting:
>
> - **The completeness gate caught a bug in the fix itself.** The first table I wrote omitted
>   `trip_history` — the same class of omission, in the new owner. The derived check failed on it
>   immediately. Worth stating plainly: a rule list typed by hand is wrong the moment it is finished,
>   which is why the inventory in the test is *parsed from the engine* and compared, never listed.
> - **The "no ESM imports" assertion in `TripDialerWidget.tests.js` was load-bearing for the wrong
>   reason.** It read as a platform constraint and was only ever a snapshot of one file: the widget is
>   loaded as an ES module by `index-shell.html` like every other widget, and sixteen sibling
>   *window-attached* widgets already import. That self-description is what let this file carry a
>   private rule table at all. Both suites now assert the narrower, real contract — window-attached,
>   and importing **only** the one owner — so a second import cannot creep back either.
>
> The two dismissal **keys** are deliberately untouched: app-level vs trip-bound is a real
> distinction (§7.1's Protect note), and only the accessors were shared. Six heading keys were also
> added — the four orphans plus `weather_planning_window` and `trip_history`, which the old table
> covered *without* a dictionary entry, so a Spanish reader saw the English fallback for those two.
>
> Tests: `TripDialerFullWidget.tests.js` group 9, `288/0`; `TripDialerWidget.tests.js` `664/0`;
> `gear-count-one-owner.tests.js` (D12's half) `5/0`. Three mutations, each restored from a disk
> snapshot: removing a table entry, making an entry's `open` a no-op, and re-introducing a private
> map + id router. Full suite: **19 failing files before and after, identical set** — nothing
> introduced, nothing masked.

#### D14 — the "you have never opened Tips" nudge can never clear

**Severity** high · **Class** C1, C6 · **PR-SEP-10**

*Symptom.* The dashboard suggestion *"Haven't checked the travel tips yet? Quick safety & prep
advice inside."* with its `💡 View Tips` action is offered forever — to a user who has read every
tip. The only way to silence it is to dismiss it, and the dismissal is then itself the lie: the app
still believes Tips has never been opened.

*Root cause.* The rule reads a store nobody writes.

```
TripDialerWidget.mjs:2308-2322   rule tips_not_started (Tier 3, weight 70, pluginId 'tips')
TripDialerWidget.mjs:2310        if (readTipsViewed() === 0) { … }
TripDialerWidget.mjs:1136-1148   readTipsViewed() → localStorage 'td_tips_viewed' → parsed.length
```

`td_tips_viewed` occurs in `src/` and `js/` only as: that reader; the four tests that inject it as
fixture state (`TripDialerWidget.tests.js:3904`, `:4007`, `:4231`, `:4259`); the spec that documents
it as the tips plugin's own marker (`docs/trip-guide-widget-spec.md:486`, `:508`, `:553`); and the
built copy under `public/`. The tips family contains no write of any kind — the only
`viewed|markSeen|seen` matches in `TipsWidget.mjs`, `TipsFullWidget.mjs`, `TrailTipsWidget.mjs` and
`TrailTipsFullWidget.mjs` are two `mouseenter` handlers that pause the auto-rotation
(`TipsWidget.mjs:148`, `TrailTipsWidget.mjs:241`) — and the key is not in the storage registry
(`js/trip-dialed-storage.mjs`). A missing key parses to `[]`, so the reader returns 0 and the rule's
threshold is permanently met.

*Established* from source, on both sides. The reader is tested; the writer does not exist. §7.3
records the fix as the tips plugin's.

> **✅ RESOLVED — PR-SEP-10.** `td_tips_viewed` now has writers on all four tips surfaces and is
> registered as user-owned in both the canonical manifest and `Login.html`'s inline mirror, so it
> no longer survives a sign-out.
>
> **The spec's "record on render-through" was wrong for two of the four surfaces, and the reason is
> worth recording.** §25.10 says to record "where a tip is actually shown … (not on mount, so an
> unread tip still counts as unread)". That is right about *not* mounting, but it does not follow
> that the two dashboard WIDGETS may record on render — because they mount on their own.
> `RailMounts` treats a catalogue entry with no `hideDefault` as active (`:1578`,
> `visMap.hasOwnProperty(w.id) ? !!visMap[w.id] : !w.hideDefault`) and `registerMeta('Tips')` sets
> none, so **the Tips widget is on every user's dashboard and mounts on every visit**. A write on
> mount would clear the nudge for every user on their first page load: the same dead rule wearing a
> different hat, and harder to spot because it would look *fixed*.
>
> So the two rules differ by surface, and the difference is the point:
> - **the two dashboard widgets** record on **ENGAGEMENT** — the card's existing `mouseenter`, which
>   already pauses the rotation, so no new machinery;
> - **the two full panels** record on mount, because they are only mounted when the user opens them,
>   which is precisely what the nudge asks about.
>
> Mutation-proofing this needed a BEHAVIOURAL test, and the first attempt was a false negative worth
> recording: a static assertion that a `markTipViewed` call sits near the `mouseenter` handler
> **passes** against the "obvious" record-on-render implementation, because the extra call simply
> sits elsewhere in the same function. Only running the widget can tell them apart, since the
> difference is *when* the store is written. Both widgets now assert the store is empty after mount
> and written after engagement.

#### D15 — badges are counted in a dialect `AchievementRepository` does not write

**Severity** high · **Class** C1, C5 · **PR-SEP-10**

*Symptom.* The dashboard achievement suggestion (*"{n} achievements unlocked…"*) never appears,
however many badges the user has earned — while the same plugin's readiness panel lists the badges
by name.

*Root cause.* One cache, two readers, two field vocabularies.

```
TripDialerWidget.mjs:1118-1133  readAchievementCount() over `td_achievements`
                                counts a badge when a.unlocked === true || a.completed === true || a.date
TripDialerFullWidget.mjs:1349-1355  the same cache, counting when
                                b.earned === true || b.unlocked === true || b.completed === true || b.date != null
TripDialerWidget.mjs:2324-2338  the rule: `achievements_unlocked (Tier 3, 60)` fires at ach >= 3
```

The cache's owner writes neither `unlocked` nor `completed` nor `date`: every badge row is
`{ … earned: !!(state && state.earned), earnedAt: … }` (`src/repositories/AchievementRepository.mjs:251-252`,
contract documented at `:15`). The `Object.keys(parsed).length` branch cannot rescue it either,
because the cache is an array. So the dashboard reader returns 0 in every real state and the rule at
`TripDialerWidget.mjs:2326` is dead — ~~and the full widget's copy, one file over, counts the same
badges correctly.~~

> **🔍 CORRECTION — the full widget did NOT count them correctly, and this section said it did.**
> Re-measured before fixing: `TripDialerFullWidget.mjs:1308` had come to carry the **same** wrong
> dialect as the compact widget (`a.unlocked === true || a.completed === true || a.date`), in both
> of its branches — the `AchievementRepository` seam *and* the localStorage fallback. The audit's
> snapshot, taken when the full widget still listed `earned || unlocked || completed || date`, is no
> longer the shipped code, so the two readers are not "one right and one wrong" but **two wrong**.
>
> That makes the finding **worse than filed**, and it widens the blast radius: `achievements_unlocked`
> never fired, *and* the full widget's "N / M Badges" telemetry reported **0 earned for every user
> in the app, at every badge count**. A dashboard showing "0 / 18 Badges" to someone with 12 badges
> is a visible falsehood, not a latent one.
>
> Recorded because this is the third time in this ledger that a claim was written down from a
> single reading and had drifted by the time the work started. The lesson is the one already drawn
> in §7.9 — **re-read before you build**, and treat a section's "measured" as a dated snapshot.

*Established* from source. This is §6's D8 shape (three private implementations deciding one fact)
with a provable consequence instead of a latent one.

> **✅ RESOLVED — PR-SEP-10.** Both readers now go through ONE predicate, `isBadgeEarned`, in the
> shared owner `src/views/widgets/trip-dialer-facts.mjs` (the module PR-SEP-9 created, which the
> spec had already named as the natural home). It reads the owner's own fields and **only** the
> owner's fields — there is deliberately no compatibility branch for the retired spellings, because
> they were never written by anything and a "belt and braces" extra spelling would re-open exactly
> the drift the finding is about. The full widget's second raw read of `td_achievements` is gone too
> (it now reads the cache through the same owner), which retires its `Object.keys` fallback: the
> cache is an array, so that branch could only ever report a wrong total.
>
> Two fixtures in `TripDialerWidget.tests.js` had to change, and that is the more interesting part:
> they used `{ id: 'a1', unlocked: true }`, so they were asserting the DEFECT — the cell rendered
> "1 Unlocked" for a row the app would have counted as **zero** earned. A fixture is not neutral
> state; it decides what the reader is being asked about, and a wrong one makes a suite agree with
> a bug. The assertions were kept; only the fixture shape moved to the owner's.

**Protect — do not break these while fixing the above**

- The two dismissal keys are deliberately separate (`TripDialerWidget.mjs:1003-1006`): the
  dashboard renders app-level, trip-agnostic suggestions and the Active Trip renders trip-bound
  ones, and the trip-bound list is reset by a trip fingerprint (`readDismissalsTripKey`, `:1265-1279`).
  PR-SEP-9 merges the *accessors*, not the semantics.
- Every borrowed reader is written defensively and returns a neutral value when its seam is absent,
  so a rule stays silent rather than fabricating a measurement (`:1031-1034`). Keep that property:
  the fix for D14/D15 is to read the owner's real shape, never to guess a value.
- `_readGearClosetCount`'s legacy fallbacks are reachable in offline/first-boot states. PR-SEP-9
  routes the surfaces to the canonical seam and keeps the fallback inside that seam — it does not
  delete the fallback.

**Unknown — needs a live probe before the fix is finalised**

- Which `globalShowPanel` is installed after an Active Trip mount (D17) matters to this plugin too:
  the dialer's own CTAs open panels by id.

### 7.2 `insights` (Trip Insights)

**Owns** — 1 sidebar surface (`mode: 'deployed'`, tab `insights`, label "Smart Insights"), 2 widget
slots (`slot-insights-at`, `slot-score-at`), 1 active surface (`AT-25`, `dataPanelName: 'insights'`).
Files: `src/views/widgets/InsightsWidget.mjs` (972), `InsightsFullWidget.mjs` (763),
`ScoreWidget.mjs` (745), `ScoreFullWidget.mjs` (847).

**Job** — audit and gate. The advisories are the audit; the Trip Score is the gate, and by design
they share one algorithm — `ScoreWidget.mjs:403-417` takes `window.atComputeTripScore` as the
canonical source, and the insights comments state the intent explicitly (`InsightsWidget.mjs:601-613`,
"so score and insight agree").

The plugin also owns the app's one *cross-plugin* advisory seam —
`window.InsightsWidgetAdvisories = { derive, fetch, … }` (`InsightsWidget.mjs:964`), consumed by
`ActiveTripView.mjs:3980-3987` and by the designer (`js/views/trip-designer/environment.mjs:1133-1139`).
That seam is sound and is why the two defects below matter more than they look.

#### D16 — the plugin's only sidebar surface is rendered by nothing

**Severity** medium · **Class** C9 · **PR-SEP-11**

*Symptom.* The Smart Insights sidebar entry the Plugin Catalogue advertises does not exist in any
sidebar. The panel is reachable only programmatically (`globalShowPanel('insights')`) or through the
Active Trip's own inline panel.

*Root cause.* The one consumer of `plugin.surfaces.sidebar` renders dashboard entries only.

```
src/shell/chrome/RailMounts.mjs:208-230   for (const entry of plugin.surfaces.sidebar) {
src/shell/chrome/RailMounts.mjs:215         if (entry.mode !== 'dashboard') continue;
src/shell/chrome/RailMounts.mjs:316-338   DEPLOYED_TABS — a hardcoded list of seven tabs
                                            (briefing, gear-checklist, active, journal, pitch, map, summary)
src/shell/chrome/RailMounts.mjs:281       _ICON_FOR_TAB['insights'] — an icon for a tab never built
```

The contrast is inside the same batch: `pitch` declares `{ mode: 'deployed', tab: 'pitch' }` and
**does** get a deployed tab, because `pitch` is hardcoded in `DEPLOYED_TABS`. A plugin's declared
deployed tab is therefore rendered only if someone also remembered the hardcoded list. `insights`
was not remembered; the fixture, the catalogue and the sidebar disagree, and nothing checks it.

*Established* from source. Note the panel itself is fine — `InsightsFullWidget.mjs:23` renders the
`data-panel-name="insights"` element the AT-25 surface names, and the FullWidget bridge resolves
`globalShowPanel('insights')`; the missing piece is only the way in.

#### D17 — two `globalShowPanel` implementations, and the Active Trip one is installed last

**Severity** high · **Class** C4, C5 · **PR-SEP-11**

*Symptom.* Panel opening behaves differently depending on what has been mounted in the session, and
an id the shell version knows how to bridge can, under the other implementation, open an unrelated
panel instead.

*Root cause.* One global name, two functions, last writer wins — and the bridge lives in only one of
them.

```
src/shell/TripDialedBridge.mjs:293-303   register() is a plain `window[name] = value`
src/shell/InspectorSlot.mjs:1167-1235    the shell implementation: alias map (`:1171`),
                                          the WidgetRegistry FullWidget bridge (`:1184-1201`),
                                          the `[data-panel-name]` inline fallback (`:1210-1235`)
src/views/ActiveTripView.mjs:14032-14130  a second globalShowPanel with the same name
src/views/ActiveTripView.mjs:14144        window.globalShowPanel = globalShowPanel   ← clobbers it
```

The AT copy has no FullWidget bridge, and when a panel id resolves to nothing it silently
substitutes the page's first inline panel:

```
src/views/ActiveTripView.mjs:14092-14095
  if (!panelEls[panelName] && keys.length > 0) { panelName = keys[0]; }
```

That substitution is what makes this a defect rather than duplication. The deployed rail dispatches
every non-map tool tab through `globalShowPanel(tabId)` (`RailMounts.mjs:399`), and `pitch` and
`journal` are ids that only the **bridge** knows how to open (`pitch` → `PitchFull`, `journal` →
`JournalFull`; neither is a registered panel id). So the same click resolves through the bridge or
falls into "show the first inline panel", depending on which implementation is installed.

*Established:* two implementations exist, the assignment is last-wins, the AT copy has no bridge and
does substitute a first panel. *Suspected:* which one is installed at a given moment — that depends
on module evaluation order (both live in the shell's module block), and it is the one live check
PR-SEP-11 must make before choosing the merge direction.

#### D18 — the full panel carries a second copy of the pitch scorers

**Severity** low · **Class** C5 · **PR-SEP-11**

*Symptom.* None observed. Recorded because the duplication is exactly the shape the app has already
been burned by, and because the copies sit on either side of a seam whose whole contract is "one
answer".

*Root cause.* Three functions, defined twice:

| Function | compact | full |
|---|---|---|
| `_pitchScoreFor` | `InsightsWidget.mjs:340` | `InsightsFullWidget.mjs:148` |
| `_pitchWorstNight` | `InsightsWidget.mjs:314` | `InsightsFullWidget.mjs:157` |
| `_pitchDrivers` | `InsightsWidget.mjs:350` | `InsightsFullWidget.mjs:181` |

Both `_pitchScoreFor` copies delegate to the canonical `window._computePitchScore`, so they agree
today — which is the point: the agreement is maintained by two independent edits, not by one owner.
The full panel also carries `_deriveFallback` (`InsightsFullWidget.mjs:413`, called at `:406`) as a
second advisory derivation, reachable when `_seam()` (`:289-295`) cannot read
`window.InsightsWidgetAdvisories`.

*Established* from source. **Do not** fix this by deleting the fallback: the comment at
`InsightsFullWidget.mjs:284-288` names the standalone-mount path it exists for, and PR-SEP-11 must
either move the scorers behind the seam for both callers or leave both copies with a test that pins
them equal.

**Protect — do not break these while fixing the above**

- The advisory seam itself (`window.InsightsWidgetAdvisories`, `InsightsWidget.mjs:964`) is the
  right architecture and already has three consumers: `ActiveTripView.mjs:3980-3987`,
  `js/views/trip-designer/environment.mjs:1133-1139`, and the full panel. PR-SEP-11 extends it.
- The plugin-enablement readers fall back to raw `plugin_*` keys **only** when
  `window.globalIsPluginEnabled` is absent (`InsightsWidget.mjs:159-197`). That is a documented
  fallback, not a bypass — verify it stays a fallback rather than becoming the primary read.
- Score and advisories deliberately share `window.atComputeTripScore` and `window._computePitchScore`
  (`ScoreWidget.mjs:403-417`, `InsightsWidget.mjs:601-613`). Do not "simplify" either into a private
  formula; the two surfaces agreeing is a contract, not an accident.

**Unknown**

- Whether the deployed rail should list the Insights tab, or the fixture entry should become
  `mode: 'dashboard'` — a product decision PR-SEP-11 must take with the `pitch` precedent in hand.
- The exact installed-at-runtime ordering of the two `globalShowPanel` definitions (D17).

### 7.3 `tips` (Travel Tips)

**Owns** — 2 widget slots, no panel: `slot-tips` (`TipsWidget.mjs`, 183) on the dashboard and
`slot-mission-tips-at` (`TrailTipsWidget.mjs`, 269) on the Active Trip, each with a Full variant
(`TipsFullWidget.mjs` 116, `TrailTipsFullWidget.mjs` 76) reached through the FullWidget bridge. The
copy lives in `tipsData.mjs` (11 KB) and `trailTipsData.mjs` (10 KB).

**Job** — report: safety checklists and preparation advice, rotated on a timer.

**Findings of its own — none.** The check that produced a finding concerns data this plugin should
own and does not: the app has no record of a tip having been read (§7.1 D14). Verified for this
section:

- Nothing in the four widget files writes any state — `grep -rni "viewed\|markSeen\|seen"` over
  them returns two `mouseenter` handlers that pause the rotation (`TipsWidget.mjs:148`,
  `TrailTipsWidget.mjs:241`) and nothing else.
- Neither tip key appears in the storage registry (`js/trip-dialed-storage.mjs`), so "read Tips" is
  not a fact this app stores anywhere, and the only consumer of the absent key is the dialer's rule.
- The rotation is time-based and hover-pausable by design; the empty state is a real empty state.

**Protect — do not break these while fixing the above**

- The rotation is not the defect. PR-SEP-10 adds a read marker owned by this plugin; it must not
  convert the widget into a "next/previous" state machine, and it must not make the rotation
  depend on the marker.
- `TipsFullWidget`/`TrailTipsFullWidget` are reached by the FullWidget bridge, so they must keep
  declaring their registry names.

**Unknown — a product decision, not a defect**

- What "read" means: opening the widget once, or reading a specific tip. The first is one boolean
  key; the second is a set and needs a cap and a migration. `docs/trip-guide-widget-spec.md:508`
  describes the marker as "user never opened Tips", which argues for the boolean — but the rule's
  copy says "haven't checked the travel tips yet", which reads either way.

### 7.4 `adventureTeam` (Adventure Team)

**Owns** — 2 sidebar surfaces (dashboard and designing, both tab `crew`), 1 inspector panel
(`crew` → `src/panels/CrewPanel.mjs`, 2,001 lines + 47 KB CSS), no widget. Server persistence is the
crew RPC family — `getCrewMembers` / `saveCrewMember` / `deleteCrewMember` / `reorderCrewMembers` —
with local caches `crew_explorers_list` and `crew_partners_list` (both registered in
`js/trip-dialed-storage.mjs`).

**Job** — plan: the roster and its weights feed readiness (`crewCount`) and the pack's companion
weight.

#### D19 — a crew write the server rejects is announced as saved

**Severity** high · **Class** C3, C2 · **PR-SEP-12**

*Symptom.* Adding a partner shows the new member in the roster and reports success. The next load —
or another device — replaces the roster with the server's, and the member is gone, with nothing
having told the user. Reordering and deleting behave the same way.

*Root cause.* localStorage is written first and is treated as the success oracle; every RPC failure
is converted into success.

```
CrewPanel.mjs:486-497   _persistMember: _saveToLocal(member) → API.rpc('saveCrewMember')
CrewPanel.mjs:492         .catch(function () { if (callback) callback(true);  // localStorage save succeeded, don't block UI });
CrewPanel.mjs:499-509   _deleteServerMember: both branches call back with true
CrewPanel.mjs:511-521   _persistOrder: the catch calls back with no error
CrewPanel.mjs:453-483   _loadMembers: prefers server data when non-empty and overwrites the local cache (345-352)
```

So the local cache can never disagree with the UI, and the server is authoritative on the next load
— the exact combination that makes the loss invisible rather than reported.

*Established* from source. This is §6's D6/D10 class (a failure presented as success, invisible
until a reload) in its second plugin; `AGENTS.md` §6.2 already requires the offline path to be
tested, and the crew path has no such test.

**Protect — do not break these while fixing the above**

- The dual-write is deliberate: an offline crew edit must survive a reload, which is why the local
  cache exists. PR-SEP-12 changes what the UI *claims*, and adds a real queue or a real error — it
  does not remove the cache.
- `_ensureDefaultUser` / `_syncSelfMember` (`:354-430`) guarantee "You" is always row 0 and
  reconcile the self member with the profile. A failed write must not be retried in a way that
  duplicates that row.
- The panel reads weights the gear surfaces consume; a rejected write that leaves the local value in
  place can silently change a pack total. That is the reason this is filed as **high**.

**Unknown**

- Whether the crew RPC growth since the local-cache era means the cache can simply become a read
  cache (server-first, no write-through) — that is the smaller change if it holds.

### 7.5 `activities` (Activities Customisation)

**Owns** — 1 declared inspector panel (`activities-config` → `src/panels/ActivitiesConfigPanel.mjs`,
300) and 1 **registered but undeclared** panel (`custom-activity-pack` →
`src/panels/CustomActivityPackPanel.mjs`, 230; registered at `src/views/index-shell.html:1679`).
The designer's activity picker (`js/views/trip-designer/custom-activity-picker.mjs`) sits outside the
fixture's surface lists for this plugin.

**Job** — the plugin configures which activity profiles the rest of the app may offer: the
per-activity toggles and the user's one custom activity.

#### D20 — one custom activity, two writers inside the plugin, a third store in the designer

**Severity** medium · **Class** C4, C2 · **PR-SEP-13**

*Symptom.* Set "Kayaking" in the Activities panel, then choose a custom activity in the trip
designer and name it "Paddle": two surfaces now name different custom activities for the same trip —
the gear optimiser's activity context and a history row can disagree while the Profile/Activities
pill shows the third answer.

*Root cause.* One fact, three stores, five readers, two writers inside one plugin.

| Role | Site | Store |
|---|---|---|
| writer | `ActivitiesConfigPanel.mjs:230-243` (`actCfgCommitCustom`) | `customActivityName` + `customIntensity` |
| writer | `CustomActivityPackPanel.mjs:163-165` (`commitSave`, keys declared `:4-5`) | the same two keys, via its own `_packSet` helpers (`:13-20`) |
| writer | `js/views/trip-designer/state.mjs:1254` (`TD_CUSTOM_ACTIVITY_KEY`) | `td_custom_activity` (JSON) |
| reader | `HistoryPanel.mjs:183` (designer JSON) then `:188` (flat key) | prefers the designer |
| reader | `GearEditDialog.html:1519-1530` | reads both, "storage seams" in its own comment |
| reader | `GearOptimizerPanel.mjs:516-521`, `MapPanel.mjs:531` | the flat key |

Both panels announce the same sentence (`✅ "<name>" saved as a custom activity.`) with no
coordination, and the flat pair is device-local — `AGENTS.md` §4.3's canonical adapter
(`TripDialedStorage`) is not used on either write.

*Established:* the write sites, the keys, and the reader order. *Suspected:* which answer is
authoritative — that is the decision PR-SEP-13 takes, and it determines whether the designer's JSON
becomes the store or the flat pair does.

#### D21 — the plugin's second panel is not in the ownership contract

**Severity** low · **Class** C9 · **PR-SEP-13**

*Symptom.* None today. The risk is structural: the second custom-activity editor — the panel that
carries half of D20 — is invisible to the contract, the ledger and the audit, so the duplicate
writer is not visible where the duplicate writer would normally be caught.

*Root cause.* `custom-activity-pack` is registered (`src/views/index-shell.html:1679`) and appears in
the Preferences panel's icon map (`src/components/PreferencesPanel.html:3583`), but
`fixtures/plugin-surfaces.json5` declares only `activities-config` for this plugin, and nothing
opens the panel directly (no `mountPanel('custom-activity-pack')` / `globalShowPanel(...)` call
exists).

The same check run over all 35 registrations in `index-shell.html` finds **14** ids the fixture does
not declare — the rest are settings and shell panels (`preferences`, `profile`, `set-location`,
`place-details`, `briefing`, `pitch-guide`, `weather-config`, `font-size`, `language`, `units`,
`api-keys`, `color-tint`, `space-invaders`). Which of those are deliberately outside the plugin
contract and which are drift is the stage-5 sweep (§7.9, item 1); this one is filed here because it
is also a writer in D20.

*Established* from source (count reproduced by script).

**Protect — do not break these while fixing the above**

- The per-activity toggles (`activity_<label>`, read by the designer, the route importer, the gear
  dialog, PreferencesPanel and `userPreferencesStore.js`) are device-local by design and declared in
  the storage registry (`js/trip-dialed-storage.mjs:164`). They are **not** part of D20 — only the
  custom-activity pair is.
- The intensity grade is normalized through the shared vocabulary (`EG.normalizeGrade`,
  `ActivitiesConfigPanel.mjs:50`) so a stored `high` cannot re-save as `mod`. Keep that.
- Removal is confirmed through the shared dialog (`CustomActivityPackPanel.mjs:186-205`) and its
  `message` is plain text because the dialog escapes it. Keep both properties.

**Unknown**

- Whether the two custom-activity panels should both exist. PR-SEP-13's cheapest correct shape is
  one panel and one store; if product wants two entry points, they must share the writer rather
  than each have one.

### 7.6 `lifetime` (Stats)

**Owns** — 1 sidebar surface (dashboard `stats`), 2 widget slots (`slot-stats` →
`LifetimeStatsWidget.mjs`, 254; `slot-trends-at` → `data-widget="Trends"`), 1 inspector panel
(`stats` → `src/panels/StatsPanel.mjs`, 1,291 + 58 KB CSS). Its data comes from
`window.UserStatsRepository` (`LifetimeStatsWidget.mjs:103-113`, `StatsPanel.mjs:348-362`).

**Job** — report. The plugin is the app's ledger of what the user has done, so its defects are
disagreements about numbers rather than lost data.

#### D22 — `slot-trends-at` is a declared widget surface with no widget behind it

**Severity** medium · **Class** C9 · **PR-SEP-14**

*Symptom.* An Active-Trip card that never appears, in a slot the widget gallery lists as this
plugin's surface, on every trip state.

*Root cause.* Three declarations, no implementation.

```
fixtures/plugin-surfaces.json5 (lifetime)   { slot: 'slot-trends-at', span: 1, label: 'Trends', focus: ['active'] }
src/widgets/widget-catalogue.mjs:100        { id: 'slot-trends-at', label: 'Trends', pluginId: 'lifetime', tripSlot: 'slot-trends-at', … }
src/views/ActiveTripView.mjs:1412           <div id="slot-trends-at" data-widget="Trends" …>
src/views/ActiveTripView.mjs:9155, :9172    'Trends' in both the at-pre-deploy and at-active profiles
```

No module registers the name: `grep -rn "WidgetRegistry.register('"` over `src/` and `js/` yields
**68** registered widget names and `Trends` is not one of them; there is no `TrendsWidget.mjs`; and
`src/views/widgets/WidgetCatalogue.mjs` has no `registerMeta('Trends')`, so the gallery cannot render
its preview either. `WidgetRegistry.mountProfile` finds no mount function and records the name in
its `missing` array without saying anything:

```
src/views/widgets/WidgetRegistry.mjs:953-957
  var mountFn = this._resolveMount(name);
  if (typeof mountFn !== 'function') { missing.push(name); continue; }
```

*Established* from source. The `missing` array is returned to the caller and never inspected, which
is why this has survived: the failure is silent by construction.

The same profile lists carry one more unregistered name — `'Map'` — but its Active-Trip slot is
hidden by design (`ActiveTripView.mjs:1376`, `display:none`; the Route Map tool owns that surface),
so it is deliberately excluded from this finding.

#### D23 — the lifetime trip count is reconciled three ways, one of which takes a maximum

**Severity** medium · **Class** C4 · **PR-SEP-15**

*Symptom.* Three surfaces that all say "trips" can print three different numbers for one account:
the Stats panel from the repository, the Achievements panel from `max(repository, logs)`, the
dashboard Stats widget from the repository alone — and inside the Achievements panel the "nearest
unlock" percentage is computed from its own figure while the badge rows beside it come from the
repository.

*Root cause.* The same two-source reconciliation, written three times with three different rules.

| Surface | Repository first | Then | Line |
|---|---|---|---|
| `StatsPanel._readStats` | yes | `if (!tripsCount) tripsCount = logs.length;` | `StatsPanel.mjs:393` |
| `AchievementsPanel._readStats` | yes | `if (!tripsCount \|\| tripsCount < logs.length) tripsCount = logs.length;` | `AchievementsPanel.mjs:100` |
| `LifetimeStatsWidget.getStats` | yes | *no log fallback at all* | `LifetimeStatsWidget.mjs:103-113` |

All three reach the same five-key log fallback chain when the repository is empty
(`StatsPanel.mjs:372-392` with the key list at `:377`; `AchievementsPanel.mjs:86-96` with the list at
`:90`), and each reaches for its own distance field order when it recomputes (D26). The
Achievements panel's unlock percentage is built from its own figures
(`AchievementsPanel.mjs:118-129`) while its badge state comes from `AchievementRepository.getAll()`
(`:57-60`).

*Established* from source. One reconciliation rule belongs to `UserStatsRepository`; the surfaces
should ask, not recompute.

**Protect — do not break these while fixing the above**

- The five-key log fallback chain is deliberate offline/first-boot support
  (`trip_dialed_pastLogs_cache`, `mission_history_logs`, `td_trips`, `td_trip_logs`, `td_past_trips`,
  all registered in `js/trip-dialed-storage.mjs`). PR-SEP-15 moves it behind the repository; it does
  not delete it.
- `StatsPanel` displays a 12-month silhouette and a per-year table from the same logs
  (`StatsPanel.mjs:367-450`). Those are the panel's own presentation, not lifetime totals — leave
  them where they are and do not route them through the totals seam.
- `td_stats_trip_view` and `td_achievements_view` are per-surface view state (`StatsPanel.mjs:913`/`:1204`,
  `AchievementsPanel.mjs:242`/`:655`). They are unrelated to D23 and should not be touched by it.

**Unknown**

- Whether `UserStatsRepository` currently *has* an authoritative trips count at all times, or
  whether the log recomputation exists because the repository can be stale. That decides whether
  D23 is "one seam" or "one seam plus a refresh trigger", and it is the first thing PR-SEP-15 must
  settle.

### 7.7 `achievements`

**Owns** — 1 sidebar surface (dashboard `achievements`), 1 widget slot (`slot-achievements` →
`AchievementsWidget.mjs`, 250), 1 inspector panel (`achievements` → `AchievementsPanel.mjs`, 906).

**Job** — report and gate: badges are the app's only long-horizon goal, and the unlock notification
is gated by `statusBar`/`notifications`.

**This is the best-behaved plugin in the batch**, and the short section is the result of applying
the checks rather than an omission. Verified:

- **One owner for the badge contract.** Metadata and thresholds come from
  `AchievementRepository.getDefinitions()` (`AchievementsPanel.mjs:49-51`), state from
  `getAll()` (`AchievementsPanel.mjs:57-60`, `AchievementsWidget.mjs:57-59` with a
  `getDefinitions()` fallback at `:70-71`). Neither surface declares a threshold of its own — the
  badge table is the repository's `BADGE_RULES` and exists once.
- **Refresh has an owner.** `AchievementRepository.refresh()` is called by the panel's own refresh
  action (`AchievementsPanel.mjs:622-624`) and by the unlock celebration
  (`src/utils/AnimationEffects.html:197`); the repository caches to `td_achievements`
  (`AchievementRepository.mjs:54`).
- **Unlock detection is transition-based, not level-based** (`AchievementRepository.mjs:619-659`
  compares the previous cache), so an achievement is announced once rather than every render.
- The remaining C7/C11 debt for this plugin is two files (`AchievementsPanel.mjs`,
  `AchievementsWidget.mjs`, §20.2) and is attributed, not re-listed here.

#### D24 — `refreshAchievementsWidget` has no caller

**Severity** low · **Class** C9 · **PR-SEP-14**

*Symptom.* Suspected, not observed: if nothing re-mounts the widget after a trip completes, the
dashboard badge count can stay stale until the next dashboard mount.

*Root cause.* A documented refresh API with no call site — defined and exported
(`AchievementsWidget.mjs:230`, `:250`), described in the file header (`:13`), and referenced nowhere
else (`grep -rn "refreshAchievementsWidget" src/ js/` returns the definition, the assignment and the
export). The registry's `dependsOn`/re-mount path may make it redundant — the widget's meta declares
no `dependsOn` (`src/views/widgets/WidgetCatalogue.mjs`, `registerMeta('Achievements')`), which is
why the redundancy is not obvious.

*Established:* the API has no caller. *Suspected:* whether that costs anything — cheap to settle
with one live probe (complete a trip that unlocks a badge, watch the dashboard card). Either answer
produces a one-line fix: delete the dead API, or call it from the unlock path.

**Protect — do not break these while fixing the above**

- Do not "fix" D24 by having the widget compute badges itself. The single-owner contract above is
  what makes this plugin clean; the fix belongs on the caller side or in the repository.
- `td_achievements_view` is this panel's view preference (`AchievementsPanel.mjs:242`/`:655`) and is
  unrelated.

**Unknown**

- Whether the registry's re-mount covers the unlock path (the probe above).

### 7.8 `history` (Trip & Search History)

**Owns** — 1 sidebar surface (dashboard `trip-history`), 1 widget slot (`slot-history` →
`TripHistoryWidget.mjs`, 503) with its Full variant (`TripHistoryFullWidget.mjs`, 492), and **two**
declared inspector ids for one file: `history` and `trip-history`, both →
`src/panels/HistoryPanel.mjs` (1,010 + 30 KB CSS). The plugin's `location` is `settings` and it is
the app's record of trips and coordinate searches.

**Job** — report. The plugin renders the same underlying trip documents in three different shapes
(list row, hero band, full panel), which is where its defects are.

#### D25 — two inspector ids for one panel, and the registered one is in neither rail list

**Severity** low · **Class** C9 · **PR-SEP-15**

*Symptom.* None today — no rail tab carries the id and there is no `mountPanel('history')` call
site. Recorded because the two lists below are hand-maintained mirrors of the registry and are
checked by nothing; the day a plugin declares the tab `history`, the tab will render and the panel
will not open.

*Root cause.*

```
fixtures/plugin-surfaces.json5 (history)
  inspector: [ { panelId: 'history',      file: 'src/panels/HistoryPanel.mjs' },
               { panelId: 'trip-history', file: 'src/panels/HistoryPanel.mjs' } ]
src/views/index-shell.html          registerPanel('trip-history', …) — and no 'history'
src/shell/chrome/RailMounts.mjs:481 PANEL_TABS   — includes 'history', commented "Synced with
                                                   src/views/index-shell.html registerPanel(...) calls"
src/shell/chrome/RailMounts.mjs:497 RAIL_PANEL_IDS — same list, one entry shorter, same claim
src/shell/chrome/RailMounts.mjs:1073-1075  click handler → mountPanel(tab.id) for PANEL_TABS ids,
                                           warning "panel may not be registered" when it returns falsy
src/shell/InspectorSlot.mjs:1171    globalShowPanel('history') works only via the alias → 'trip-history'
```

The same two lists omit `custom-activity-pack` (D21). One check — *every id in these lists is
registered, and every registered id is declared in the fixture* — catches both, and belongs with the
stage-5 registry sweep (§7.9, item 1).

*Established* from source.

#### D26 — the trip-distance accessor family: 16 sites, four fallback orders

**Severity** medium · **Class** C5, C4 · **PR-SEP-15**

*Symptom.* A saved trip that carries more than one of the distance aliases is a different number on
the history card, in the trip-history panel, in the Stats table and in a badge's progress — and the
same file can disagree with itself about which alias wins.

*Root cause.* Every reader re-implements the same alias resolution with a different precedence.
`distance`, `distanceKm`, `km` and a nested `missionParams.distanceKm` all describe one value, and
the four orders in use are:

| Order | Sites |
|---|---|
| `km` → `distanceKm` → `missionParams.distanceKm` | `HistoryPanel.mjs:60`, `:99`, `:247` |
| `km` → `distance` → `distanceKm` | `TripHistoryWidget.mjs:229` |
| `distance` → `km` (**a fourth order, same file as the row above**) | `TripHistoryWidget.mjs:347` |
| `km` → `distanceKm` → `distance` (written out twice verbatim) | `TripHistoryFullWidget.mjs:289`, `:335`; also `:419` |
| `km` → `distanceKm` | `StatsPanel.mjs:397`, `:935`, `:981`; `AchievementsPanel.mjs:103` |

*Why this is a defect rather than a style note.* `AGENTS.md` §4.1 makes exactly this argument for
the coordinate pair: four private copies with four separator rules made two surfaces disagree about
whether a label was coordinates at all, and the app shipped a fix per file instead of one seam. The
mechanism is identical here, with the same missing piece — there is no `tripDistanceKm(trip)`
anywhere. The aliases themselves are legitimate (they were written at different times and both are
still in stored documents); the defect is that *six files decide which one is the answer*.

*Established* for the sites and the orders (all 16 reproduced by grep). **Suspected** for the
user-visible divergence, which requires a stored log carrying two alias keys — PR-SEP-15's fixture
has to construct one, exactly as the pack-adoption suite constructs its states.

**Protect — do not break these while fixing the above**

- The three rendering shapes are deliberately different (mini row, hero band, full card with
  per-trip tiles). PR-SEP-15 shares the *accessor*, not the renderers.
- `HistoryPanel` also owns coordinate-search history, and it formats a raw `"lat, lon"` with its
  **own** private parser (`_hpCoordLabel`, `HistoryPanel.mjs:204-213`) — one of the copies
  `audit:coordinate-pair-ownership` baselines (`scripts/coordinate-pair-ownership-baseline.json`
  lists `HistoryPanel.mjs`, `TripHistoryWidget.mjs` and `TripHistoryFullWidget.mjs`). That is
  `AGENTS.md` §4.1's separate migration queue: PR-SEP-15 adds a distance seam and must not fold the
  coordinate parser into it or move those copies without their own change.
- `TripLogsRepository.getAll()` is the primary source for all three surfaces
  (`TripHistoryFullWidget.mjs:163-165`, `HistoryPanel`, `TripHistoryWidget`); the seam goes in front
  of it, never around it.

**Unknown**

- Which alias is *correct* when two disagree. The seam can pick one deterministically and log the
  conflict, but whether the others should be migrated in stored records is a data question
  (PR-SEP-15 should state a read-side rule first and a migration only if a scan finds conflicts).

### 7.9 Stages 3–5 — the remaining sixteen plugins (not audited)

Unaudited, with their resolved surfaces and attributable debt, so the remaining work stays a
checklist rather than a promise. Each stage follows the §2 procedure; the seeds are starting
points, not findings, and a seed becomes a finding only when it is cross-checked to file:line and
given a user-facing symptom.

**Stage 2's own seeds are now settled** and this table is what replaced them: `tripDialer`'s two
C10 areas turned out to be a missing key (`td_tips_viewed`, D14) and a wrong field dialect
(`td_achievements`, D15) rather than the raw-access count the seed predicted, and `history`'s C4
seed turned out to be a 16-site accessor family (D26) rather than the three files the seed named.

#### Stage 3 — environment and sky (8 plugins)

| Plugin | Surfaces (resolved) | Known attributable debt | Seed already measured |
|---|---|---|---|
| `weather` | sidebar 2, `slot-forecast`, `slot-hydration`, `slot-weather-timeline-at`, active 2 | **C7 24** (the second-largest block), C11 5 files | C10: `ForecastWidget` 13, `WeatherTimelineWidget` 8; C3: `ForecastFullWidget` (another writer has it open) |
| `pitch` | sidebar 1, `slot-pitch-at`, active 1 | C11 1 file | C10: `PitchGuidePanel` 10 |
| `celestial` | sidebar 2, `slot-celestial-outlook`, inspector 2, active 1 | C7 2, C11 2 files | C10: `CelestialOutlookPanel` 13 |
| `lunar` | sidebar 1, `slot-lunar-phase`, inspector 1 | **C7 8** (6 in `LunarForecastPanel.mjs`, 2 in `LunarPhaseFullWidget.mjs`), C11 2 files | — |
| `sky` | sidebar 1, `slot-skyline`, inspector 1 | C7 2 | — |
| `locations` | sidebar 2, inspector 1 | C11 1 file | C10: `FavouritesPanel` 15 |
| `discovery` | sidebar 1, `slot-inspiration`, inspector 2 | C7 4, C11 3 files | **C10: `inspirationWidget.js` 64 raw accesses — the second-highest in the app** |
| `map` | sidebar 2, 6 widgets, inspector 2, active 1 | C7 1, C11 2 files | C4: the map/designer coordinate-pair family (8 of the 23 files) |

#### Stage 4 — the record (5 plugins)

| Plugin | Surfaces (resolved) | Known attributable debt | Seed already measured |
|---|---|---|---|
| `journal` | `slot-journal-at` | C11 3 files (13 no-family buttons in `JournalWidget.css`) | C10: `JournalFullWidget` 13 |
| `network` | inspector 1, badges 2 (`status-badge-data`, `status-badge-connection`) | — | — |
| `notifications` | inspector 2, badge 1 (`status-badge-notifications`) | C7 2, C11 2 files | — |
| `sponsorslideshow` | `slot-sponsor`; `SponsorFullWidget.mjs` | C7 1, C11 1 file | — |
| `mock` | **no declared surface** | — | — (see §5.1: whether this is a pure gate is the stage question) |

#### Stage 5 — system, and the cross-plugin findings (3 plugins + 4 cross-cutting)

| Plugin | Surfaces (resolved) | Known attributable debt | Seed already measured |
|---|---|---|---|
| `system` | sidebar 1 (`widgets`), 5 widgets (`slot-support`, `slot-notes`, `slot-debrief-at`, `slot-timer-at`, plus the notes AT slots), designer 1, active 3 | **C7 18**, C11 4 + 6 files | C3: `ProfilePanel.mjs` 11 swallowed failures; C10: `ActiveTripView` 86, `ChromeMounts` 25, `RailMounts` 17, `widget-persistence` 14 |
| `statusBar` | **no declared surface** | — | — |
| `ultralight` | **no declared surface** — gates the Comfort/Ultralight loadout consumed by every gear surface | — | — |

Stage 5 also owns the four findings that are **not any one plugin's**, and which would otherwise
fall between every stage:

1. **The dead-surface sweep (C9).** `globalOpenAllGearManagerDirect` is the only `global*Direct`
   opener in the codebase and has no callers (D5). The same check should run over every
   `preload`, `FRAGMENTS_TO_WARM` entry and `execScripts` target: `map-view` is legitimately
   opened by the Map panel, `all-gear-manager` is not opened by anything.
2. **The storage contract (C10).** 25 files carry raw `localStorage` access, led by
   `ActiveTripView.mjs` (86), `inspirationWidget.js` (64), `TripDialerWidget.mjs` (38). The
   question is not "is raw localStorage wrong" — `AGENTS.md` §4.3 answers that — but which of
   these keys have a documented namespace, owner, shape and removal plan, and which are
   undeclared state.
3. **The one-judgement-many-owners family (C4).** The coordinate-pair baseline (28 copies across
   23 files) is one instance. D8 is another (three name normalizers). Where else does the codebase
   make the same decision twice? The gate already fails on growth; the audit's job is to name the
   families so the next one is recognisable.
4. **The phantom plugin ids in the widget gallery's own maps.** `src/widgets/widget-catalogue.mjs`
   declares `__WIDGET_PLUGIN_ICONS` with 28 keys, three of which — `nutrition`, `hydration` and
   `trends` — are not plugin ids in the fixture at all. `__WIDGET_PLUGIN_LABELS` declares 18 keys,
   so seven plugins (`statusBar`, `ultralight`, `mock`, `adventureTeam`, `activities`, `network`,
   `notifications`) have no label and silently fall back. `audit:widget-plugins` checks the
   `pluginId` on catalogue *entries*, not the keys of these two display maps.

---

## 8. The Trip Designer — the shared designer surface (cross-plugin, audited)

**Owns** — the designer is not a plugin, and the fixture is honest about how little of it is
declared: `fixtures/plugin-surfaces.json5` carries **one** designer surface for it, under `system` —
`{ slot: '.td-inspector', label: 'Trip Designer context summary' }`. Everything else it actually
owns is undeclared: `src/views/TripDesignerView.html` (10,284 lines), the 33 modules under
`js/views/trip-designer/` (20,164 lines), and **the deployed trip draft itself** —
`td_shell_designer_draft`, the one key every trip surface in the app reads.

**Job** — plan and gate. It is where a trip is composed, and its completion rule plus its past-start
guard decide whether a trip can be created at all (`js/views/trip-designer/wiring.mjs:65-84`, the
"single choke point so every input path hits the same rule").

**Provenance matters for reading this section.** `docs/god-file-decomposition-plan.md:3` names
`TripDesignerView.mjs` as the app's **first decomposed god file** (Aug 2026 → `js/views/trip-designer/`),
and the plan cites it as the exemplar. So this is an audit of the *output* of that work: 33 modules,
one 10k-line template, and the debts below.

**Three of the files this section cites carried uncommitted edits from other writers while the
audit was taken** — `src/views/TripDesignerView.html`, `src/views/ActiveTripView.mjs` and
`src/panels/GearClosetPanel.mjs` (and `js/views/trip-designer/renderers.mjs`, which no finding
here cites). Every line number was therefore re-read against the working tree *after* the section
was drafted, and the citations that had drifted were corrected; they are dated 2026-09-29, not to a
commit. A reader running the section's greps a month from now should expect the same drift and
re-resolve by symbol, not by line.

**The centre of the section is one key.** `td_shell_designer_draft` has **17 write sites** in the
tree (14 outside the designer family), **33 reader files**, and — for its server twin — a read path
no client calls. Findings D27–D33 are almost all consequences of that one fact.

| Finding | Class | Severity | One line | PR |
|---|---|---|---|---|
| D27 | C9, C4, C1 | high | The server trip state is write-only: `getTripDraft` and `getMissionState` have no client caller | PR-SEP-17 |
| D28 | C4, C1 | high | Four surfaces write three fields the designer's save does not emit, so a designer save discards them | PR-SEP-16 |
| D29 | C1, C6 | medium | "Add to Current Trip" reports success for a field no surface reads | PR-SEP-16 |
| D30 | C9, C6 | low | The draft-autosave seam is a deliberate no-op, and its four call sites read as persistence | PR-SEP-16 |
| D31 | C10, C6 | medium | 12 of the designer's 13 storage keys are outside both account-boundary wipe lists | PR-SEP-18 |
| D32 | C5 | low | The draft-key resolution is re-implemented nine times, once inside the designer itself | PR-SEP-16 |
| D33 | C5, C9 | low | 115 of the repo's 1,699 window-namespace entries are this family, whose 399 globals carry 1,073 assignment sites | PR-SEP-18 |

### D27 — the server trip state is write-only

**Severity** high · **Class** C9, C4, C1 · **PR-SEP-17**

*Symptom.* Design a trip on one device, open the designer on another: it is empty. The code that
saves it says why it should not be — "persist trip to MongoDB for cross-device sync"
(`wiring.mjs:249-250`) — and the server half is real and tested. The client half does not exist.

*Root cause.* Both trip-state reads are declared, implemented, allowlisted — and never called.

```
js/rpc-cache-policy.mjs:104   getMissionState: { ttl: 21600, private: true, scope: 'user', … }
js/rpc-cache-policy.mjs:110   getTripDraft:    { ttl: 21600, private: true, scope: 'user', … }
server/rpc/trip-state.js:12-15   both declared in the handler's allowlist
server/rpc/trip-state.js:57-61   getTripDraft reads trip_drafts by { userId, draftKey }
server/rpc-schemas.js:173-176    both schemas exist; saveTripDraft is called, both gets are not
```

The write side is complete — `wiring.mjs:261` (`saveTripDraft`), `:271` (`AppCache.put('getTripDraft', …)`),
`ActiveTripView.mjs:11882` (`saveMissionState`), and `js/offline-outbox.mjs:44-45` replays both from
the durable outbox. The **only** thing that reads a server copy is one branch of one mount:

```
src/views/ActiveTripView.mjs:9089-9103
  if (!atReadTripDraft()) {                      // local draft absent
    if (… ConnectionMonitor … === 'offline'
        && window.AppCache.peek('getTripDraft', 'active')) { … seed AT_DRAFT_KEY … }
```

That is an `AppCache` **peek**, and nothing ever calls `cachedRpc('getTripDraft')` — so the entry it
finds can only have been put there by a writer in the *same browser*. The comment above it
("a fresh device (no local draft) can still render the active trip from the per-user scoped cache
of the SERVER copy") describes a path the app cannot take; a genuinely fresh device has an empty
cache and a different browser.

*Established* from source, by exhaustive grep over `src/`, `js/`, `server/` (excluding `public/` and
the `.kilo/` worktree): `getTripDraft` and `getMissionState` appear in a cache policy, a handler
allowlist, two schemas, server tests, and their own writers — **no call site**.

**Why this is filed high.** It is not a missing feature: it is a contract the app already states in
three places (the save comment, the cache policy with a TTL and an owner, the offline hydration
comment) and does not honour, and the 6h TTL means the divergence has a clock on it. The two server
collections are accumulating data per user that no client can read back.

### D28 — four surfaces write three fields the designer's save does not emit

**Severity** high · **Class** C4, C1 · **PR-SEP-16**

*Symptom.* Set the departure time on trail — the Trip Dialer's "leaving now" / "shift the start to
avoid rain" (its own toast: *"Start shifted to 06:00 (avoids rain)"*) — then re-open the trip in the
designer and save: the stored departure time is gone, and so is the provenance of the start. The
same save discards the gear the closet added (D29).

*Root cause.* The deployed draft is a shared blob whose **save contract is a subset of its writers**.
The one place the designer writes the blob wholesale builds it from its own state object:

```
js/views/trip-designer/wiring.mjs:198   startDate: state.startDate,      ← emitted
js/views/trip-designer/wiring.mjs:248   localStorage.setItem(DESIGNER_DRAFT_KEY, JSON.stringify(draft))
js/views/trip-designer/wiring.mjs:261   API.rpc('saveTripDraft', 'active', draft)     ← same blob
js/views/trip-designer/wiring.mjs:271   AppCache.put('getTripDraft', 'active', draft) ← same blob
```

`startTime` and `startSource` are **not** in that object — and both are written into the blob by
other surfaces:

| Field | Written by | Read by |
|---|---|---|
| `startTime`, `startSource` | `TripDialerWidget.mjs:4315-4316` and `:4735-4744`, `TripDialerFullWidget.mjs:642-643`, and the designer's own "Now" action `starting.mjs:250-260` (which writes the blob **directly**, bypassing the save function — the second tell) | `TripDialerWidget.mjs:2993` (`startHour`) |
| `gearItems` | `GearClosetPanel.mjs:3670-3674` | nothing (D29) |

The designer's state store does hold `startSource` (`store.mjs:19`) and its own action sets
`startTime` (`starting.mjs:250`), so the *value* exists in memory and in the blob — it just never
enters the save document, and the next save rebuilds the blob from the narrower object. The suite
does not notice: `TripDesignerView.tests.js` contains **zero** occurrences of `startTime`.

*Established:* the emitted field list (`wiring.mjs:150-240`), the four writer sites, the reader at
`TripDialerWidget.mjs:2993`, and the absence of `startTime` from both the save object and the tests.
The trigger is any designer save (create or edit-and-save) after the field was set elsewhere.

**The alternative shape is worse, and should be ruled out explicitly.** Merging the existing blob
first (`var draft = JSON.parse(existing) || {}`) would make the widget patches survive — and would
also resurrect keys the designer deliberately dropped, which is how `durationSource`/`tripType`
regressions were fixed in the first place (`wiring.mjs:201-210`). The right fix is a **declared field
contract**: the draft's shape is stated once, each field names its writer, and a writer that is not
the owner writes through that contract (PR-SEP-16).

### D29 — "Add to Current Trip" reports success for a field no surface reads

**Severity** medium · **Class** C1, C6 · **PR-SEP-16**

*Symptom.* In the gear closet's item detail, the trip action answers *`Added "X" to Current Trip`*.
Nothing anywhere shows it: not the trip's gear list, not the pack, not the designer, not the hero
card. A second press answers *`"X" is already in Current Trip`*, which is true only of the field
`gearItems` — nothing else in the app ever consulted it.

*Root cause.* The write target has no reader.

```
src/panels/GearClosetPanel.mjs:3668-3674
  var draftRaw = window.localStorage.getItem('td_shell_designer_draft')
  var draft = draftRaw ? JSON.parse(draftRaw) : {}
  if (!draft.gearItems) draft.gearItems = []
  if (!exists) { draft.gearItems.push(Object.assign({}, item)); … setItem('td_shell_designer_draft', …) }
src/panels/GearClosetPanel.mjs:3676  globalShowToast('Added "' + item.name + '" to Current Trip', 'success')
```

`gearItems` occurs in the whole repo in exactly three forms: those three closet lines, an unrelated
DOM NodeList in `ActiveTripFullWidget.mjs:3526` (`.atf-gear-item` rows), and a profile display
default (`ProfilePanel.mjs:59`). The trip's actual gear lives in `td_gear_checklist`, owned by
`GearPackCore` (`AGENTS.md` §4.3) — which this action never touches. And the field it does write is
one of the three the designer's next save discards (D28).

*Established* from source. This is the same defect shape as §6's D4 ("a prompt that promises an item
the store cannot hold"): a control whose copy describes a capability the store has not got.

**Ownership note.** This is also a *cross-owner write*: the closet writing the designer's deployed
draft is the mirror image of the boundary the gear documents settled (**§23.11** — "the pack may
launch the closet's editor; it may never be it"). The closet may read the trip
and offer the action; it may not be the trip's writer.

### D30 — the draft-autosave seam is a deliberate no-op, and its call sites read as persistence

**Severity** low · **Class** C9, C6 · **PR-SEP-16**

*Symptom.* None today — it is a trap for the next reader rather than a user-facing fault. The state
store calls `tdSaveDraft` on every write, and the function it calls does nothing.

*Root cause.* The no-op is documented **inside itself** and nowhere at the call sites:

```
js/views/trip-designer/draft.mjs:48-56
  globalThis.tdSaveDraft = function tdSaveDraft(state, keyChanged, valChanged) {
    // Draft auto-save DISABLED (user request): the designer no longer
    // persists form state, so it always starts fresh. The state store
    // keeps calling this seam; re-enabling is a one-line change.
    if (!state || typeof window === 'undefined' || !window.localStorage) return;
    return;   // ← always
  };
js/views/trip-designer/store.mjs:47, :55, :78, :90   four call sites, each guarded only by
                                                     `window.__tdIsMounted && window.__tdAutoSaveDraft`
js/views/trip-designer/mount.mjs:117, :424           the flag that gate reads, set to true on mount
```

Every one of the four call sites reads as an autosave, and none of them says the seam is inert. The
gate is *satisfied* on a mounted designer, so the call happens on every keystroke and returns
immediately.

*Established* from source. **Do not "fix" this by re-enabling it** — the fresh-start behaviour is a
user request and is stated in the comment (see Protect). The fix is a comment at the four call sites
(or deleting them), not a behaviour change.

### D31 — 12 of the designer's 13 storage keys are outside both account-boundary wipe lists

**Severity** medium · **Class** C10, C6 · **PR-SEP-18**

*Symptom.* A fresh signup in the same browser inherits designer state from the previous account:
their crew selection, their custom activity, their "start here" hint already retired, their last
preset, their sticky-deploy choice. Two of those change what the new user *sees* on their first trip
(the hint never appears; the trip opens with someone else's crew).

*Root cause.* The designer names 13 storage keys of its own, and the account-boundary contract knows one of them.
Both wipe mechanisms were checked (`js/trip-dialed-storage.mjs`'s registry, which
`TripDialedStorage.resetOwned()` reads, and `src/auth/Login.html`'s inline list plus its prefix
list):

| Key | In the registry | In the login list |
|---|---|---|
| `td_shell_designer_draft` | ✓ | ✓ |
| `td_custom_activity` | — | **—** |
| `td_designer_crew_selection` | — | — |
| `td_designer_gate_hint_shown` | — | — |
| `td_sticky_deploy` | — | — |
| `td_last_preset` | — | — |
| `td_presets_collapsed`, `td_designer_summary_collapsed`, `td_designer_side_collapsed`, `td_offline_collapsed`, `td_br_conditions_visible`, `td_trail_launched`, `td_trip_area_cache` | — | — |

`td_custom_activity` is the sharpest of them, because the login list claims it is already covered:

```
src/auth/Login.html:1667-1670
  // Custom activity pack (ActivitiesConfigPanel / CustomActivityPackPanel
  // / Trip Designer): name + intensity + per-activity enable toggles
  // (activity_<label>) — user-defined data that must not cross accounts
  'customActivityName', 'customIntensity',
```

Those are the *flat* keys the two Activities panels write (§7.5 D20). The **designer** writes a JSON
document under `td_custom_activity` (`js/views/trip-designer/state.mjs:1254`, written at
`activity.mjs:133`, read at `:119`, cleared at `:193`) — a different key in a different shape, and it
is in neither list. The comment names the surface and the file writes something else, which is the
class C6 exists for.

*Established* from source (the table is a script over the key list against both lists). The keys are
all designer-local preferences, so most of them are *probably* the same class as the widget-layout
keys the login list already wipes at a boundary ("a fresh signup must see NONE of the prior
session") — which is the decision PR-SEP-18 takes per key.

### D32 — the draft-key resolution is re-implemented nine times

**Severity** low · **Class** C5 · **PR-SEP-16**

*Symptom.* None observed (all nine copies agree today). Recorded for the same reason §7.2's D18 is:
it is one decision maintained by nine independent edits, and the fallback is a literal that has to
match the designer's own constant by hand.

*Root cause.* Eight widget files and one designer module each re-derive the key:

```
src/views/widgets/InsightsWidget.mjs:151        window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft'
src/views/widgets/InsightsFullWidget.mjs:61     (same)
src/views/widgets/TimerWidget.mjs:97            (same)
src/views/widgets/ScoreWidget.mjs:110, :448     (same)
src/views/widgets/HydrationTrackerWidget.mjs:170 (same)
src/views/widgets/GearWidget.mjs:77             (same)
js/views/trip-designer/starting.mjs:254         window.AT_DRAFT_KEY || 'td_shell_designer_draft'   ← the designer itself
js/views/trip-designer/mount.mjs:698            window.__tdDesignerDraftKey = DESIGNER_DRAFT_KEY    ← the owner
```

The designer pins the canonical value (`mount.mjs:698`) and `ActiveTripView` adopts it with a drift
warning when the designer loaded first (`ActiveTripView.mjs:14130-14142`) — so the mechanism is
sound; what is missing is a single reader seam (`tdDraftKey()`), which is the coordinate-pair gate's
shape again (`AGENTS.md` §4.1).

*Established* from grep.

### D33 — 115 window-namespace entries, and 399 globals declared 1,073 times

**Severity** low · **Class** C5, C9 · **PR-SEP-18**

*Symptom.* None directly; this is the family's share of the app's largest measured debt, and it is
the part of the decomposition that was deliberately left for later.

*Root cause, measured.* The `window`-namespace baseline holds **1,699 entries across 340 files**;
**115** of them (6.8%) belong to this family, across the 10 files plus the test file
(`scripts/window-namespace-repo-baseline.json`). Separately, a census of every `window.`/`globalThis.`
assignment to a `td*`/`TD_*` name finds **399 distinct names** carrying **1,073 assignment sites** —
so the same global is re-declared, on average, 2.7 times in different files, which is what a
module-per-file split with no shared declaration seam produces.

The convention is deliberate and documented in every module header ("Functions attach to globalThis;
shared state lives in ./state.mjs"), and `AGENTS.md` §4.6 calls the family's bridges temporary
compatibility infrastructure. This finding exists to give the next decomposition a number rather
than a feeling: the target is the 399 names the census counts, and the 115 baseline entries are the
ones the gate already tracks — the ones a runtime consumer still needs.

*Established* by script over `src/` + `js/` (excluding tests, `public/`, node_modules).

**Protect — do not break these while fixing the above**

- **The fresh-start draft is a user request.** `tdSaveDraft`'s no-op is deliberate
  (`draft.mjs:48-53`); D30 changes the *comment*, never the behaviour.
- **`startDate`'s past-start guard is the single choke point** for every input path
  (`wiring.mjs:65-84`), and it blocks rather than clamps on purpose — silently shifting a stale start
  would hide the trip the deprecated banner warned about. Any draft-shape change keeps it.
- **The shipped shape bridges are load-bearing.** `durationSource` + the `tripType` alias are emitted
  as a pair so overnight plans survive a restore (`wiring.mjs:206-216`, `draft.mjs:67-71`), and the
  `destination-N{Lat,Lon,Name,PointType}` keys exist because `destinations` carries labels only
  (`wiring.mjs:234-246`). D28's fix must **add** the missing fields, never rebuild the object.
- **The `AppCache.put` on save is deliberate** (`wiring.mjs:264-274`): it keeps the scoped copy warm
  for the offline path. It stays — PR-SEP-17 adds the fetch, not a replacement.
- **`resetDraft` clears the key on purpose** (`draft.mjs:132`) and
  `src/controllers/DashboardController.html:1061`
  clears it for a new trip. Those two removes are the contract, not stray writers.
- **The family's module boundaries are the decomposition's result** (33 modules, one responsibility
  each). D33's cleanup removes *exposure*, not files.

**Unknown**

- Whether the server draft should be the source of truth on load (`getTripDraft` first, local as the
  offline fallback) or the local draft should stay primary with the server as a recovery path. The
  first is what "cross-device sync" means; the second is cheaper and preserves the current
  fresh-start behaviour when the server has nothing. PR-SEP-17 must decide, and the answer changes
  what a signed-out user gets.
- Whether any user's `trip_drafts`/`mission_states` rows are worth migrating (they have been written
  since Phase 136 and never read).
- Which of the 13 unwiped designer keys are *preferences* (safe to wipe at a boundary, like the
  widget-layout keys) and which are *setup state* a returning user wants kept (the gate hint's
  retirement). PR-SEP-18 is per-key, not one sweep.

## 9. The Active Trip — the deployed-trip workspace (cross-plugin, audited)

**Owns** — the Active Trip is not a plugin either, and unlike the designer the fixture *does*
describe its surfaces, in a dimension nothing validates. Every plugin declares an `active` array
(`fixtures/plugin-surfaces.json5:55` documents the shape — `{ panel, atRef, dataPanelName }`), and
**ten panels** across seven plugins point into this workspace: `timer`, `debrief`, `score`
(`:127-131`), `weather`, `hydration` (`:277-280`), `pitch` (`:328-330`), `celestial` (`:362-364`),
`map` (`:562-564`), `gear` (`:604-606`), `insights` (`:677-679`). The host those ten run inside
belongs to no plugin: `src/views/ActiveTripView.mjs` (14,415 lines), `src/views/ActiveTripView.html`
(8,074), `src/views/active-trip/{state,calculations}.mjs` and
`src/views/widgets/ActiveTripFullWidget.mjs` (4,161).

**Job** — field execution. The planner composes the trip; this is the surface that runs it:
check-in, hazards, gear gate, weather, and the finish/archive path. It is also the app's most
destructive surface — it owns the per-trip teardown (D39).

**The `active` contract is decorative, and that is D40.** `atRef` is read by **nothing** (`grep`
finds it only in the fixture and its own schema comment), and of the ten `dataPanelName` values
exactly one (`score`) matches a `data-panel-name` in the markup. `scripts/audit-widget-plugin-mappings.mjs`
(317 lines) validates `surfaces.widget`, `surfaces.inspector` and `surfaces.sidebar` and never
mentions `active` — so a declared AT panel that stops rendering is caught by nothing, which is how
`slot-trends-at` (D22) survived in the dimension that *is* checked.

**The centre of the section is one list.** `AT_ACTIVE_TRIP_KEYS` (`:58-91`, **23 entries**) is the
app's only statement of which keys a trip owns, and it is hand-maintained: two keys had to be added
after they leaked across trips (`:74-80` and `:9038-9045` both record it), and it disagrees with the
mount-time seed about one key today. Findings D34 and D39 are both consequences.

| Finding | Class | Severity | One line | PR |
|---|---|---|---|---|
| D34 | C4, C10 | medium | The AT writes and clears four GearPackCore-owned pack keys itself | PR-SEP-19 |
| D35 | C5, C4 | medium | One file, three translation routes, a copied locale reader and a fourth `escapeHtml` | PR-SEP-20 |
| D36 | C8 | medium | Two keys the AT surfaces pass are absent from the dictionary, so they ship English in Spanish | PR-SEP-21 |
| D37 | C1, C5 | low | The gear-required count tests a vocabulary the gear engine retired | PR-SEP-19 |
| D38 | C9 | low | `atGearPackedRatio`'s closet branch has never run; the comment names a dependency that does not exist | PR-SEP-19 |
| D39 | C10 | medium | The per-trip key list is hand-maintained, and the mount seed and the teardown disagree on one key | PR-SEP-22 |
| D40 | C9, C4 | low | The fixture's whole `active` contract (10 panels) is read by nothing and validated by nothing | PR-SEP-23 |

### D34 — the AT writes and clears four of GearPackCore's pack keys itself

**Severity** medium · **Class** C4, C10 · **PR-SEP-19**

*Symptom.* None that a single surface reports: the pack's own views are right after a teardown
because they re-read storage. What breaks is the *contract* — `AGENTS.md` §4.3 gives
`td_gear_checklist`, `td_gear_used_state`, `td_gear_packed_missing` and the pack-scope keys one
owner (`GearPackCore`), "read and written ONLY through its seams", and this file is a second writer.
The gate that enforces it counts this file: `npm run audit:gear-storage-ownership --gate` reports
two non-owner **writers** in the whole tree, and `src/views/ActiveTripView.mjs` is one.

*Root cause.* Two blocks, both raw `localStorage`, neither routed through the owner:

```
src/views/ActiveTripView.mjs:9023-9029   the mount-time "fresh gear session" seed
  var isFreshGearSession = window.localStorage.getItem('td_gear_checklist') === null;
  if (isFreshGearSession) {
    window.localStorage.setItem('td_gear_checklist', '{}');   ← the owner's KEY, written raw
    window.localStorage.removeItem('td_gear_used_state');     ← the owner's key
    window.localStorage.removeItem('td_camp_checklist');
    window.localStorage.removeItem('td_active_trip_dead_weight_audit');
src/views/ActiveTripView.mjs:9047-9054   the ghost map — the ONE call that goes through the owner
  if (typeof window.gearPackChecklistProgress === 'function'
      && typeof window.gearPackChecklistProgress.clearTripScoped === 'function') {
    window.gearPackChecklistProgress.clearTripScoped();
  } else {
    window.localStorage.removeItem('td_gear_packed_missing');
  }
src/views/ActiveTripView.mjs:58-91       the teardown list — four more owner keys
  'td_gear_checklist', 'td_gear_used_state', 'td_gear_worn_state', 'td_camp_checklist',
```

The file states the position itself (`:9038-9045`), and it is a good statement: *"STILL A DECLARED
NON-OWNER WRITE (deliberate, 2026-09-29): migrating this block to the owner's `resetTripPack()`
seam needs the suite's sandbox to publish the same `gearPackChecklistProgress` bridge the app does
(see `TripDialerWidget.tests.js` `buildSandbox` for the pattern) — without it the seed never happens
and "deployed mount seeds an empty live checklist" fails."*

*Established* from source. Two details the note does not say, and both matter for the fix:

- The block already proves the bridge is reachable from this file — `clearTripScoped()` is called
  eight lines below the raw writes. So the blocker is the *suite*, not the architecture.
- `td_gear_worn_state` is in the teardown list and the designer's fresh-trip path clears it through
  `clearTripScoped()` too (`:79-80`), so the same key has two different clearing mechanisms, and
  only one of them is the owner's.

**Why it is filed rather than left as a comment.** A declared non-owner write still *is* one: the
pack's own invalidation (`_invalidateGearConfirmation`, announced as `td:gear-closet-changed`) does
not run for an erase performed here, so a pack view that is mounted while a trip is discarded keeps
whatever it had cached. The measured state of the gate stays red until it is migrated, which is the
one thing that keeps the exception visible.

### D35 — one file, three translation routes, and a copied locale reader

**Severity** medium · **Class** C5, C4 · **PR-SEP-20**

*Symptom.* None today — the three routes agree, which is exactly why this is worth recording while
they still do. `_atT` resolves through `window.i18nDict[key][locale]` by hand (`:11320`), using its
own locale reader; `_atBriefingT` resolves through `window.globalT` (`:3506`); `_atSosT` resolves
through `window._sharedPanel.t` (`:10994`). The canonical module
(`js/i18n-bridge.mjs`) exports the resolver this app settled on — `resolveText`, whose documented
job is to be "the **SINGLE** runtime resolver for dynamically built text (status lines, aria-labels,
toasts)" with a three-step order: `globalT` → `i18nDict[key]` × locale → fallback. `_atT` is steps
2–3 with the first step removed; `_atBriefingT` is step 1 alone.

*Root cause, and it is a boundary rather than carelessness:* `resolveText` and `tdGetLocale` are ESM
exports, imported into the shell's module scope
(`src/views/index-shell.html:1543`) and **published on `window` nowhere** — so a file in the include
pipeline cannot reach them. It re-implements what it cannot import:

```
src/views/ActiveTripView.mjs:11307-11314   atGetLocale()
  var saved = window.localStorage && window.localStorage.getItem('td_locale');
  return (saved === 'es' || saved === 'en') ? saved : 'en';
js/i18n-bridge.mjs:169-177                 tdGetLocale() — the same three lines
```
`js/i18n-bridge.mjs:157-160` says what that export is for: *"the shell's own locale reader … this
export is that reader, shared with the widget/panel/shell modules that used to carry their own
copy."* A **census over `src/` + `js/` finds 64 files that read `td_locale`; 56 of them do not call
`tdGetLocale()`.** The AT is one; the widget family is most of the rest, and not all of the copies
normalize the way the canonical reader does (`src/views/widgets/BaseWidget.mjs:57` indexes the dict
with whatever is stored, while `src/views/widgets/TimerWidget.mjs:83` validates it first — so a
stored `es-419` is Spanish in one place and English in another).

*Also in this file, one level down:* `escapeHtml` (`:11298`) is the fourth definition of that
function in `src/` (`src/auth/Login.html:1592`, `src/components/PillPicker.mjs:37`,
`src/views/widgets/GearPackEditModal.mjs:18`), used 13 times here.

*Established* by census and by reading both readers. The fix is the one this file already
demonstrates for the gear pack: publish the seam (`window.tdResolveText`, `window.tdGetLocale`) and
delete the copies — and take the family count along, because 56 hand-rolled readers is the
coordinate-pair situation (`AGENTS.md` §4.1) with a locale instead of a lat/lon pair.

### D36 — two keys the AT's own surfaces pass are absent from the dictionary

**Severity** medium · **Class** C8 · **PR-SEP-21**

*Symptom.* The Active Trip's notes-slot button reads *"Open notes"* to a Spanish user, and the AT
full widget's day-filter tab reads *"All"*. Both are permanently English, because both call sites
pass an English fallback and both keys are missing from the dictionary, so the miss is invisible in
English and silent in Spanish.

*Root cause.* Two call sites, two absent keys:

```
src/views/ActiveTripView.mjs:3529
  var openNotesAria = _atBriefingT('widget.notes.openFull', 'Open notes');
     → the dict has 'widget.notes.open' (:1093 en / :7056 es) and no 'openFull' anywhere
src/views/widgets/ActiveTripFullWidget.mjs:1026
  … + _esc(_t('widget.activeTrip.tabs.all', 'All')) + …
     → 184 'widget.activeTrip.*' keys exist; the 'tabs.*' family is not among them
```

*Established* by sweeping **every** keyed call and every `data-i18n*` attribute in the two files
plus `src/views/active-trip/`: 50 attributes (all resolve; the one miss is a concatenated key
variable), 106 keyed calls in the AT and 73 in the full widget — and these are the only two keys the
dictionary does not carry. That is the useful half of the finding: the AT's i18n surface is
otherwise covered, so this is a two-key fix, not a family.

### D37 — the gear-required count tests a vocabulary the gear engine retired

**Severity** low · **Class** C1, C5 · **PR-SEP-19**

*Symptom.* None yet; the number is right today because both surfaces happen to test the same live
field. The risk is that they stop agreeing without anything failing.

*Root cause.* The AT decides "required" with five spellings, one of which is the retired badge word:

```
src/views/ActiveTripView.mjs:10167
  var isRequired = item._must === true || item.must === true || item.required === true
                || item.mandatory === true || item._badge === 'must';
src/views/widgets/GearPackRender.mjs:954     ← the pack's own count of the same thing
  else if (items[cii]._badge === _tierWord('RECOMMENDED') || items[cii]._must === true) reqUnpacked++;
src/views/widgets/GearPackCore.mjs:1746      ← the vocabulary is retired, in the owner's own words
  // engine tiers, not the retired 'must'/'auto' pair.
src/views/widgets/GearPackRender.mjs:20      ← and the pack records the bug that pair caused
  // own 'must' / 'auto' comparisons, and it is where they were user-visible
```

So the pack tests *"the RECOMMENDED tier **or** the `_must` flag"* and the AT tests *"the `_must`
flag, or one of four spellings that never match"*. They agree while every RECOMMENDED row carries
`_must` (`GearPackCore.mjs:3118-3122`, `:3385-3386` set the pair together), and diverge the moment
a row carries the tier badge alone — which is precisely the migration the pack already made. The
`· N required` suffix (`:10184`) is rendered by both the pre-deploy tool chip (`:10226`) and the
hero's packed chip (`:11235`).

*Established* from source on both sides, including the owner's retirement note.

### D38 — `atGearPackedRatio`'s closet branch has never run

**Severity** low · **Class** C9 · **PR-SEP-19**

*Symptom.* None — the fallback answers the same question from the same key, which is why this has
survived. It is filed because the block *reads* as a live dependency and its comment claims parity
with another surface:

```
src/views/ActiveTripView.mjs:4419-4428
  if (window.GearRepository && typeof window.GearRepository.getAll === 'function') {
    var all = window.GearRepository.getAll();        ← never true in the browser
    …
  }
  if (!closet.length) { … getItem('td_gear_closet') || getItem('td_all_gear') … }
```
`window.GearRepository` is never defined by the browser: the repository is an ESM class
(`src/repositories/GearRepository.mjs:65`) consumed server-side (`server/server.js:679`), and the
only assignment outside tests is the widget-*preview* sandbox
(`src/components/WidgetsPanel.html:2299`) — this audit's D9 (§6) established that for the closet,
and the AT carries a second copy of the same dead guard. The comment above it
(*"the same resolution GearWeightWidget._getItems uses, so the count matches the Weight Breakdown
card"*) is true only of the branch below it.

### D39 — the per-trip key list is hand-maintained, and one key is in the seed but not the list

**Severity** medium · **Class** C10 · **PR-SEP-22**

*Symptom.* The class this file has already hit twice: a key that belongs to a trip but is not on the
list survives into the next one. Both instances are recorded in its own comments — the ghost map
(*"It was the one pack key nothing ever removed, and a ghost packed on the last trip came back as an
already-packed row on this one"*, `:9040-9045`) and the worn split (*"AT_ACTIVE_TRIP_KEYS, which now
names it"*, `:79-80`). Today the list and the mount seed disagree on one key:

```
src/views/ActiveTripView.mjs:58-91     AT_ACTIVE_TRIP_KEYS — 23 entries
  … 'td_active_trip_dead_weight_audit', …            ← present
src/views/ActiveTripView.mjs:9029      the seed removes
  window.localStorage.removeItem('td_active_trip_dead_weight_reviewed');   ← not in the list
src/views/ActiveTripView.mjs:7736      and it is read back by the wrap hub
  dwReviewed = window.localStorage.getItem('td_active_trip_dead_weight_reviewed') === '1';
```

The `_reviewed` marker is therefore cleared on the *next deploy* rather than at teardown. Nothing
visible breaks today (a teardown is followed by a mount), which is the point: the list is a
contract with no test, and its two historical bugs were both found by a user.

*Established* by script over the file (23 entries; the list's literal keys vs the seed's removals).
The fix is a table — key, owner, teardown policy — plus a test that fails when a key the AT writes
is absent from it or a listed key is no longer written, the same anti-rot shape as the storage
registry in `js/trip-dialed-storage.mjs`.

### D40 — the fixture's whole `active` contract is read by nothing

**Severity** low · **Class** C9, C4 · **PR-SEP-23**

*Symptom.* A declared AT panel that stops rendering is invisible to every gate, which is the shape
of D22 (`slot-trends-at`, declared in the fixture, the catalogue and both AT profiles, registered by
nothing) in the dimension that *is* checked. In the dimension that is *not* checked, the same class
can be present ten times and no one would know.

*Root cause, measured.*

```
grep -rn "atRef" src js scripts fixtures   → the fixture's own definition lines + the schema
                                             comment at fixtures/plugin-surfaces.json5:55. No reader.
grep -o 'data-panel-name="…"' src/views/ActiveTripView.html → 1 hit ('score'), against 10 declared
                                             dataPanelName values
grep -n "active" scripts/audit-widget-plugin-mappings.mjs   → 0 hits in 317 lines; the script
                                             validates surfaces.widget / .inspector / .sidebar only
```

*Established* by the three greps above. PR-SEP-23 is a validator change, not an app change: the
`active` arrays are the only place the app states which panels live in the deployed workspace, and
the fixture's own comment (`:55`) says so — it should be checked the way the widget surfaces are, or
deleted.

**Protect — do not break these while fixing the above**

- **The teardown list's two deliberate exclusions.** `mission_history_logs` and
  `trip_dialed_pastLogs_cache` are *not* on it, and the comment says why (`:52-54`): they hold
  completed-trip history. A "make the list complete" change must not add them.
- **`keepConfirmState`.** `atClearActiveTripState` (`:12974-12991`) spares the confirm-state key when
  finishing, so the summary renders `tripState='complete'` — D39's table must model the exception,
  not flatten it.
- **The owner-first gear reads.** `atGearChecklistProgress` (`:4336-4394`) prefers
  `window.gearPackChecklistProgress` and keeps its own normalization only as the pre-boot/test
  fallback, "which must keep matching it". PR-SEP-19 migrates the writes and must leave this shape
  alone.
- **The seed's condition.** `getItem('td_gear_checklist') === null` (`:9023`) is what keeps an
  in-progress or dashboard-shared checklist untouched; a migration that always seeds would erase a
  live pack.
- **The hero's packed chip staying hidden at zero.** `atHydrateHeroGearPacked` (`:11230-11244`)
  keys on `st.packed > 0`, never on the English nudge string, so a translation cannot change when
  the chip appears.
- **The stop vocabulary and the route-ownership split.** The AT panel states STOPS and the departed/
  remaining figures; the Trip Route widget owns geometry, total distance and route duration, and the
  AT reads its stops through `RouteUiHelpers.readActiveRouteWaypoints` (`:9841-9849`) and its route
  through `resolveActiveRoute(draft, { synthesize: true, coordsOnly: true })` (`:13899-13907`),
  while the AT full panel's own pane resolves its list the same way
  (`src/views/widgets/ActiveTripFullWidget.mjs:2237-2238`). D34/D39's changes are key-list and
  ownership work — they must not move a number between those two surfaces.
- **Delegated cross-surface work stays delegated.** `atRunClosetDriftCheck` (`:13527-13551`) calls
  the pack's own `gearPackCheckClosetDrift` / `gearPackSurfaceDriftToasts`; it does not re-derive
  drift.

**Unknown**

- Whether any of the 56 `td_locale` readers is legitimately reading something *other* than the
  current UI locale (a picker showing the stored value, or a reporter). The census counts readers;
  classifying them is PR-SEP-20's first step, and the count is the reason to do it as a gate.
- Whether the removal of every one of the 23 teardown keys is safe while a *completing* surface
  reads it — the finish and archive paths are the only two consumers that run during a teardown, and
  confirming it needs the two flows exercised, not read.
- Whether `td_gear_used_state`'s reading here (only an explicit `false` marks dead weight,
  `:4314-4330`) still matches what the pack writes after the Ultralight/strategy work — the two
  surfaces agree on the shape but nothing pins it.
- Whether the AT's `· N required` and the pack card's own required figure are ever on screen
  together; if they cannot be, D37's divergence is latent only, which changes its priority, not its
  existence.

## 10. The Dashboard — the canvas every plugin mounts into (cross-plugin, audited)

**Owns** — the dashboard is not a plugin either, and unlike the Active Trip the fixture does not
describe its canvas in any dimension. No entry in `fixtures/plugin-surfaces.json5` has the id
`dashboard` (the 25 ids are listed in §5.1); what plugins declare instead is `surfaces.sidebar`
entries carrying `mode: 'dashboard'` (**14** across the fixture — `system`'s `widgets` tab at `:92`,
`map`'s `saved-routes` at `:524`, `gearManager`'s `gear`/`gear-optimizer` at `:591-593`, …) and
`surfaces.widget` slots. So the canvas is the *sum* of the plugins and belongs to none, which is
the same ownership shape as the designer (§8) and the Active Trip (§9) — with the difference that
those two at least appear in a fixture dimension.

The host is `src/views/DashboardView.mjs` (**3,579** lines, 53 `window.*` assignments),
`src/views/DashboardView.html` (**2,458**, the markup + an inline i18n block), and
`src/controllers/DashboardController.html` (**2,093**, 39 `window.*` assignments) — the controller
that owns the fresh-trip reset. `src/views/DashboardCustomizeMenu.mjs` (639) and
`DashboardCustomizeMenu.tests.js` (570) are the arrange surfaces. The suite is
`src/views/DashboardView.tests.js` (**2,741** lines) — the largest test file in the app.

**Job** — orientation and entry. This is the surface a user lands on: hero, greeting, stat chips,
the trip CTAs, the widget grid, and the single place where a fresh trip is started. Every widget in
the grid is a plugin's; the host's own responsibilities are mount, profile selection, visibility,
arrange, i18n, and the reset.

**The centre of this section is that the host's *vocabulary* has more than one home.** §9's centre
was one key list (`AT_ACTIVE_TRIP_KEYS`); here it is three lists and two dictionaries that all
describe the same things — which widget ids exist, and what each label says. Findings D41, D43 and
D46 are all consequences.

| Finding | Class | Severity | One line | PR |
|---|---|---|---|---|
| D41 | C4, C5, C8 | high | 161 i18n keys have two homes on the same global, and 37 of them say different things | PR-SEP-24 |
| D42 | C6, C11 | medium | `audit:dashboard-ux` stopped reading the dashboard in 2026-07 and nothing else does either | PR-SEP-25 |
| D43 | C9, C4 | medium | Two retired widget ids are still canonical, so every user persists them as visible | PR-SEP-26 |
| D44 | C4, C6 | medium | The fresh-trip reset reads a bare cross-file global mid-reset, and the repo documents how that fails | PR-SEP-27 |
| D45 | C3 | low | A failed fresh-trip unlock is swallowed, and it is not a queueable mutation | PR-SEP-27 |
| D46 | C5, C10 | medium | The reset's load-order fallback mirrors 12 of the owner's 23 keys, and the test injects rather than reads it | PR-SEP-27 |
| D47 | C10, C2, C5 | medium | One owner for widget storage, ~20 direct accesses in 10 files, no gate, and fallbacks that are not equivalent | PR-SEP-28 |

### D41 — the app's front door has two dictionaries, and 37 of the 161 shared keys disagree

**Severity** high · **Class** C4, C5, C8 · **PR-SEP-24**

*Symptom.* Text on the dashboard changes depending on which code path painted it last. The clearest
case is the hero sub-line: a returning user reads *"Long days, big ambitions. Plan your next
summit."*, a new user reads *"Your dashboard will fill up as you plan trips and log adventures."*,
and both are stored under the same key, `dashboard.hero.subquote.standard`. The same is true of a
button label — `dashboard.hero.action.resume` is `RESUME TRIP` in one home and `Resume Draft` in the
other — and of an icon: `dashboard.widget.gearCloset.cta` is `📥 Open Gear Closet` in one and
`📦 Open Gear Closet` in the other.

*Root cause.* The runtime dict is `{ en: { key: text }, es: { key: text } }` — `js/i18n-bridge.mjs:72-79`
(`lookupKey`) is the canonical reader, and it indexes `dict[locale][key]`. It is fed by the flat
catalog `js/i18n-dict.mjs` (**5,270** entries per locale, measured). The dashboard merges onto the
*same object* in the **other** shape:

```
src/views/DashboardView.html:1666   Object.assign(window.i18nDict, {
                                       'dashboard.hero.subquote.standard': { en: '…', es: '…' }, …
                                     });      ← 699 nested { en, es } entries

js/i18n-dict.mjs                    { en: { 'dashboard.hero.subquote.standard': '…' }, es: { … } }
                                     ← flat, the shape lookupKey reads
```

and then reads it back through its own nested accessor:

```
src/views/DashboardView.mjs:266-274   _dialogT()          → window.i18nDict[key][detectLocale()]
src/views/DashboardView.mjs:252-262   _pickHeroSubQuote() → window.i18nDict[key][locale]
```

Both routes are live on the same element. The hero sub-line is a `data-i18n` attribute
(`:352`, `data-i18n="dashboard.hero.subquote.standard"`, empty-text canonical route) *and* the first
entry of the day-rotation list (`:245-251`), whose writer deliberately deletes the attribute so the
walker cannot overwrite it (`:2754-2760`: *"Drop the data-i18n binding so a later i18n.apply() pass
… can't clobber the rotated quote"*). The new-user branch does the same with `subquote.newuser`
(`:2626-2640`, comment: *"Same hardening as the rotating quote"*).

*Established, by script* — every number below is reproducible with the two scratch scripts recorded
in §20.1 (`dash-i18n.cjs`, `dash-i18n-values.cjs`):

```
582   dotted keys referenced by the dashboard family (4 files)
393   …that are NOT in js/i18n-dict.mjs — and all 393 are defined by the inline block
  0   …that are missing from BOTH homes        ← the clean half of this check
161   keys present in both homes
 37   of those 161 have different text
```

The 37 are not stylistic variants. Four, verbatim from the two files:

| Key | canonical (`js/i18n-dict.mjs`) | inline nested (`DashboardView.html`) |
|---|---|---|
| `dashboard.hero.subquote.standard` | "Your dashboard will fill up as you plan trips and log adventures." | "Long days, big ambitions. Plan your next summit." |
| `dashboard.hero.action.resume` | "Resume Draft" | "RESUME TRIP" |
| `dashboard.hero.chip.newuser` | "Get started" | "No trips yet — start with a preset or from scratch" |
| `stats.panel.complete.trips` | "Completed trips" (a label) | "Complete trips to earn badges and unlock achievements." (a sentence) |

Two consequences, and the second is the quieter one: whichever route paints last decides the text,
and **at least one home of each duplicated key can never be read at all** — `dashboard.hero.action.resume`
is emitted as `<span data-i18n="dashboard.hero.action.resume"></span>` (`:449`), so the canonical
walker is its only writer and the inline entry is dead weight that will drift silently.

PR-SEP-24 makes each key have one home: the dashboard's 699 nested entries move to the flat catalog
(deleting the 161 duplicates rather than merging them, keeping the text the route in use renders),
or the dashboard's two readers switch to `resolveText`/`lookupKey` and the inline block is deleted.
Either way the check that would have caught this — *a key may not have two homes with different
text* — belongs in `scripts/audit-i18n-dict-parse.mjs`, which today is the only script that reads
the catalog and is wired to the **pre-commit hook only** (`scripts/hooks/pre-commit:91-92`), not to
`check:all`, `check:gates` or CI.

**Protect — do not break these while fixing the above**

- **The rotation and its unbinding.** Returning users rotating through five quotes is a user
  request, and deleting `data-i18n` is a fix for a real clobber (`:2754-2756`). The fix is one text
  per key, not one text per surface.
- **`subquote.newuser` staying a distinct key.** The hero selects between the new-user quote and the
  standard set by profile (`:2626-2640` vs `:2752-2760`). Collapsing them would take the welcome
  sentence away from a new user.
- **The 393 keys that live only inline.** They are correct today — 0 keys are missing from both
  homes. A migration into `js/i18n-dict.mjs` must carry all 393, and the check in PR-SEP-21 (the
  attribute+call sweep) is what proves it did.
- **`window.i18nDict` remaining a *merged* object.** `DashboardView.html:1665` is
  `window.i18nDict = window.i18nDict || {}` deliberately: other pages `Object.assign` their own keys
  onto it (`:1658-1663`), and `DashboardView.tests.js:675-682` pins both lines.

**Unknown.** Which of the 37 a user actually reads is decided per key by paint order; I inspected
five rendered winners (the hero sub-line, the resume label, the new-user chip, the gear-closet CTA,
the stats weight label) and the mechanism, not all 37. The section states the duplication and the
disagreement, which are unconditional.

### D42 — `audit:dashboard-ux` has not read the dashboard since 2026-07, and no other gate does

**Severity** medium · **Class** C6, C11 · **PR-SEP-25**

*Symptom.* None directly — and that is the finding. A gate named for this surface runs in
`check:all` (`package.json:59`) and cannot fail on any of its defects.

*Root cause, measured.*

```
scripts/audit-dashboard-ux.mjs:9-11   "Originally guarded the legacy dashboard (Phase 99–103 PR-N).
                                       Ported to the new workspace shell (src/shell/) on 2026-07-24
                                       after the Phase 105 shell decommission left the legacy checks
                                       scanning frozen code with zero signal."
scripts/audit-dashboard-ux.mjs:58-63  TARGET_FILES = [ Shell.html, Topbar.html, Rail.html, Footer.html ]
```

Its three checks are CSS/copy checks over **shell chrome**: an orphan `outline: none` without a
`:focus-visible`, the `.rail-tab` 44×44 minimum, and the retired flat palette hexes. So the app's
largest view (`DashboardView.mjs` 3,579 + `DashboardView.html` 2,458 + the controller's 2,093) is
read by no gate at all: `audit:widget-plugins` reads the catalogue and the fixture, and the size
reporter cannot see it either —

```
scripts/audit-god-files.mjs:20-21  "Hard exits 0 — this is a reporter, not a validator."
scripts/audit-god-files.mjs:29-40  ALLOW_PATTERNS = legacy root basenames + server/server.js + public/
```

`src/views/DashboardView.mjs` matches none of them, so it is not even a row in the god-file table.

*Established* from the three file scopes above. PR-SEP-25 is a gate change, not an app change: the
dashboard's own surfaces join the a11y/token scan, and the two hosts that are confirmed god files by
size (`ActiveTripView.mjs` 14,415 / `DashboardView.mjs` 3,579 — §9 and this section) get a counted
row rather than a comment in `docs/god-file-decomposition-plan.md`. The a11y half has real work
behind it: the dashboard's widget chrome is where a 28px ⋯ trigger and a 44px floor disagree
(`AGENTS.md` §5.2), and no automated check currently looks.

**Protect.** The three existing checks and their tests (`scripts/audit-dashboard-ux.tests.js`, 208
lines) — they are the shell's only automated a11y guard. Extension, not replacement.

### D43 — two retired widget ids are still canonical, so every user persists them as visible

**Severity** medium · **Class** C9, C4 · **PR-SEP-26**

*Symptom.* None a user can see — and the persistence layer says otherwise. `slot-pitch` and
`slot-waypoint` were retired to Active-Trip-only widgets, but they remain in the canonical id list,
so `WidgetPersistence.load()` **creates** a visibility entry for both on an empty store and
`save()` then **preserves** them: two widgets the app "still believes in" are written to every
user's `td_widget_visibility` and synced to the server preference (`POST /api/auth/preferences`,
`src/widgets/ids.mjs:153-167`).

*Root cause.* Three lists describe the same set, one of them is only read by the persistence layer,
and no gate reads it:

```
src/widgets/ids.mjs:31-34   "Kept in sync with DW_ALL_SLOTS (display-priority order) so
                             WidgetPersistence.save() never silently drops a real slot … New widgets
                             must be added to the catalogue AND this list AND DW_ALL_SLOTS."
src/widgets/ids.mjs:35      var CANONICAL_IDS = [ … ]      → 41 ids
src/views/DashboardView.mjs:566   var DW_ALL_SLOTS = [ … ] → 17 ids
src/widgets/widget-catalogue.mjs  WIDGETS                   → 30 entries
scripts/…                          grep for CANONICAL_IDS   → 0 files
```

*Established, by execution* (scratch script in §20.1). Loading `widget-catalogue.mjs` and `ids.mjs`
into one sandbox with an **empty** localStorage:

```
phantom ids seeded by WidgetPersistence.load(): [ ["slot-pitch", true], ["slot-waypoint", true] ]
loaded keys: 19
after WidgetPersistence.save(): persisted keys 19 | slot-pitch: true | slot-waypoint: true
```

Both ids appear nowhere else in the repository. The one direction the lists *are* checked —
catalogue → fixture → `DW_ALL_SLOTS` — is green, and the reverse direction is the trap: a slot
missing from the catalogue is still canonical, and `WidgetPersistence.save()` keeps it while
`load()` default-fills it to `true` (the default-fill loop is `:107-124`; the canonical filter that
would drop unknown keys is `:98-103`, and it runs in the *other* direction).

The repo already states this exact rule — for one widget. `src/widgets/retired-dashboard-widgets.tests.js:756-759`:

```
// CANONICAL_IDS decides whether WidgetPersistence.save() PRESERVES a stale
// key. An id left in the list is a widget the app still believes in, so the
// retirement is incomplete while it is there.
absent(canonicalIds, 'slot-gear-checklist', 'canonical widget id list');
```

`slot-gear-checklist` is checked there. The file's own `slot-pitch` and `slot-waypoint` assertions
(`:46`, `:52`, `:233-234`) check the fixture, the generated catalog, the dashboard grid and the
gallery — every list **except** the one the comment above says decides preservation. And the
regression test that exists for the opposite failure (`ids.tests.js:318-341`, "Every dashboard grid
slot is canonical") **names two ids by hand** instead of deriving the set, so it cannot catch a
third.

PR-SEP-26 is small and mechanical: delete the two ids, and replace test 12's hand-written pair with
a derived check — every non-AT id in `CANONICAL_IDS` must appear in the catalogue, or be listed as
deliberate residue in the test itself. Extending `audit:widget-plugins` (317 lines, which already
reads the catalogue and the fixture) is the cheaper home than a new gate.

**Protect.** `CANONICAL_IDS`'s two documented exemptions stay: `slot-*-at` ids are canonical but
never default-filled (an absent AT key means *follow the AT step layout*, `:118-124`, and
`ids.tests.js:77-86` pins exactly that asymmetry). `DW_ALL_SLOTS` is also the *display priority*
order (`DashboardView.mjs:856`), so removing ids from the persistence list must not reorder it, and
`WIDGET_NAME_TO_SLOTID` (`:624`) keeps mapping the legacy display names.

### D44 — the fresh-trip reset reads a bare cross-file global, in the middle of the reset

**Severity** medium · **Class** C4, C6 · **PR-SEP-27**

*Symptom.* If the identifier is ever absent, "start a fresh trip" stops half-way: the local keys are
already cleared, and every statement after the read is skipped — the server unlock RPC, the
completion-status clear, the trip-mode entry, the summary card, the badge and the history counter.
The user sees a fresh-trip button that appears to do nothing, on a store that has already been
wiped.

*Root cause.* `DashboardController.html` is a module (`:1`, `<script type="module">`) and reads a
`const` that lives in another file's classic `<script>` — unguarded:

```
src/controllers/DashboardController.html:1087-1091
  // JOURNAL_SECTIONS_CONFIG is defined in src/views/JournalView.html and accessible here.
  JOURNAL_SECTIONS_CONFIG.forEach(section => {
    localStorage.removeItem(`journal-section-${section.id}-collapsed`);
  });

src/views/JournalView.html:101     const JOURNAL_SECTIONS_CONFIG = [ … ]
src/views/JournalView.html:1517    if (typeof JOURNAL_SECTIONS_CONFIG !== 'undefined') {      ← the same
                                     … window.globalRenderJournalSectionNav(…, JOURNAL_SECTIONS_CONFIG);   identifier,
                                   }                                                              guarded
```

What a throw skips is not cosmetic — the read sits above the whole tail of the reset
(`DashboardController.html:1094-1109`): the `setMissionLockState(false)` RPC, the
`globalDisplayMissionCompletedStatus()` clear, `globalEnterTripMode(true)`, the
`updateActiveMissionSummaryCard(null)` clear, the badge refresh and the history-counter reset.

The failure mode is not hypothetical in this codebase; it is documented one file over, for a sibling
identifier, with the fix the repo chose (`src/views/JournalView.html:36-51`):

```
// … the bare `globalDisplayMissionCompletedStatus()` calls in
// src/controllers/DashboardController.html (5 sites: 417, 443, 454, 536, 687) throw
// ReferenceError because Vite bundles classic <script> blocks into IIFE closures, so the
// `function globalDisplayMissionCompletedStatus() { … }` declaration in
// src/controllers/SystemController.html:466 is closure-local — only the
// `window.globalDisplayMissionCompletedStatus = …` assignment at line 477 escapes.
```

So the repo's own rule is: **a bare name that crosses a classic/module boundary is a liability, and
the escape hatch is a `window.*` assignment**. `JOURNAL_SECTIONS_CONFIG` is a `const` with neither a
`window.*` escape nor the guard its own consumer six hundred lines later uses, and the window-
namespace baseline cannot see it because it is not a `window.*` name — `AGENTS.md` §4.1's "no
feature depends on accidental include order" applies to it without a test or boot contract.

*Established, in the built output* — where the dependency currently holds, and why this is filed as a
latent hazard rather than a live break:

```
public/index.html:50881   <script>            ← JournalView's classic block (unwrapped, no IIFE)
public/index.html:50981   const JOURNAL_SECTIONS_CONFIG = [
public/index.html:56706   <script type="module">   ← the controller's module block
public/index.html:57793   JOURNAL_SECTIONS_CONFIG.forEach(…)
```

A classic block executes at parse time and the module after parsing, so the binding exists when the
module runs — and because the built classic block is *not* wrapped in an IIFE (the body starts with a
comment), the global lexical binding is reachable from module scope. Both halves of that are
accidents of the current build: the JournalView comment above says the bundler *does* wrap classic
blocks (that is why the sibling needed a stub), and `JournalView.html` is a migration candidate for
the module block. PR-SEP-27 adds the guard (`typeof … !== 'undefined'`) and moves the reset below it
or removes the dependency by publishing the section list the way `globalRenderJournalSectionNav`
already receives it as an argument.

### D45 — a failed fresh-trip unlock is swallowed, and it is not a queueable mutation

**Severity** low · **Class** C3 · **PR-SEP-27**

*Symptom.* Offline (or with an expired session), starting a fresh trip clears every local trace of
the previous trip while the server keeps its mission lock. Nothing tells the user, and nothing
retries.

*Root cause.* `DashboardController.html:1093-1094`, under a comment that reads as a deliberate
choice:

```
// Silent background cleanup - suppress timeout errors for user convenience
window.API.rpc('setMissionLockState', false).catch(() => {});
```

The comment says *silent*; the defect is that the mutation is **not queued**, so silence is the only
outcome. The offline outbox has two kinds (`js/offline-outbox.mjs:43-46`):

```
var KIND_METHODS = {
  'trip.save': 'saveTripDraft',
  'mission.save': 'saveMissionState'
};
```

`setMissionLockState` is neither. *Bounded impact, stated honestly*: nothing reads the state back —
`getMissionState` has a cache policy (`js/rpc-cache-policy.mjs:104`) and **zero client consumers**
(§8 D27 is the same observation from the read side), so the consequence is a stale server record, not
a resurrected UI. That is why this is `low` and folded into a PR about the reset rather than given
its own. It is still the C3 shape the audit counts elsewhere: a mutation whose failure is presented
as success.

### D46 — the reset's load-order fallback mirrors 12 of the owner's 23 keys, and the test injects rather than reads it

**Severity** medium · **Class** C5, C10 · **PR-SEP-27**

*Symptom.* On the load-order edge the fallback is used for, the previous trip's **worn split**
survives into the new one — the one key that was made per-trip on 2026-09-29 precisely so it could
not.

*Root cause.* `discardActiveTrip` (`src/views/DashboardView.mjs:2868`) is a three-rung ladder: the
owner's teardown, then the exported list, then an inline literal. The rungs are not equivalent:

```
:2876-2877   window.AT_ACTIVE_TRIP_KEYS            ← the owner's list, 23 entries (ActiveTripView.mjs:58-91)
:2879-2883   [ 'td_shell_designer_draft', 'td_active_trip_confirm_state', 'td_active_trip_journal',
               'td_active_trip_journal_notes', 'lastApiResult', 'is_mission_locked',
               'is_mission_completed', 'mission_deployed_at', 'td_gear_checklist',
               'td_gear_used_state', 'gear_checklist_state', 'td_camp_checklist' ]   ← 12 entries
```

Missing from the literal, relative to the owner's list: `td_gear_worn_state` (added today, and its
own comment says why — *"a new trip must not inherit the last one's marked-worn rows"*,
`ActiveTripView.mjs:77-79`), `mission_completed_at`, `journal_draft`, `journal_mode`,
`last_active_tab`, `td_rail_active`, `td_active_trip_dead_weight_audit`, `dest_location_coords`,
`dest_location_name`, `active_mission_photo_url`, and the trail-launched key.

The comment above the block claims the property the literal violates (`:2871-2875`: *"single source
of truth — no mirrored copy to drift"*), and the suite pins the wrong rung:
`DashboardView.tests.js:1157-1185` is titled *"fallback iterates exported AT_ACTIVE_TRIP_KEYS"* and
**injects** `sb.sandbox.window.AT_ACTIVE_TRIP_KEYS = [ …6 ids… ]` — including
`mission_completed_at` and `dest_location_coords`, neither of which is in the literal — then asserts
*"no drift: full list consumed"*. The assertion is true of the injected list and says nothing about
the literal, which no test reads. Its sibling group (`:1053-1079`) stubs
`atClearActiveTripState` with its own 10-key copy, so all three statements of "which keys a trip
owns" are exercised by doubles that agree with each other.

PR-SEP-27's third part is a deletion, not a fix: the inline literal goes (or becomes an explicit
`throw` when the owner's list is absent, which is the opposite of a silent partial clear), and the
test asserts the literal is gone.

**Protect — do not break these while fixing the above**

- **The precedence.** `atClearActiveTripState(preferKeep=true)` runs first and already removes
  `td_shell_designer_draft`; the `false` argument is deliberate (`:2873-2875`) and the teardown's own
  `keepConfirmState` exception (§9 D39) must not be flattened by a wider list.
- **The in-memory mirrors.** The fallback nulls `window.isMissionCompleted` / `isMissionLocked` /
  `lastApiResult` after the storage sweep, and the comment says why: storage cleanup alone leaves
  legacy mirrors populated. A deletion of the literal must keep that half.
- **The confirmation gate.** `globalConfirmTripCreation` precedes the inline dialog fallback
  (`:2900-2930`), and the fallback's own `closeModal()` hook must stay last: the modal closes only
  after the discard completes.

### D47 — widget storage has one owner, ~20 direct accesses, no gate, and fallbacks that are not equivalent

**Severity** medium · **Class** C10, C2, C5 · **PR-SEP-28**

*Symptom.* Latent. Today the owner's adapter is present, so the raw paths do not run; if any of the
four reimplementations is ever taken, the user's hide/reorder is written **only locally** (the raw
writes skip the server sync) and read back through a *different dialect* than the one the adapter
writes.

*Root cause.* `AGENTS.md` §4.3 gives `td_widget_visibility` one contract and one adapter, and the
adapter's own header extends it to the order key (`src/widgets/ids.mjs:197-205`):

```
// order is user-persisted through the canonical adapter only, and
// consumers must route through WidgetPersistence.loadOrder/saveOrder —
// never read `td_widget_order` directly.
```

Measured direct accesses of the two keys (non-test files):

```
src/views/DashboardView.mjs:1059, 1193, 1843, 2029      read  (4 sites, two keys)
src/views/DashboardCustomizeMenu.mjs:37, 60, 77, 98, 113  read + write
src/views/ActiveTripView.mjs:4982, 4994, 5428, 5668     read
src/shell/chrome/RailMounts.mjs:1571                    read
src/panels/WidgetPanel.mjs:63, 159                      read + write
src/views/widgets/WidgetActionMenu.mjs:317, 327         read + write
src/components/PreferencesPanel.html:612, 615, 2563     read + write
src/components/WidgetsPanel.html:2030                   read  (its own VIS_KEY)
src/components/PluginsManager.html:172-186              read
```

Each of the four write-capable files has the same shape — prefer the adapter, else raw — and the
`else` is **not** the same operation:

```
load():  canonical filter + legacy remap + defaults for every non-AT id   (ids.mjs:86-124)
raw:     JSON.parse of whatever is stored — no filter, no remap, no defaults
save():  writes, then _syncServerPref → POST /api/auth/preferences         (ids.mjs:153-167, 169-186)
raw:     localStorage.setItem — no server sync
```

The outbox/adapter asymmetry is pinned in the other direction by `ids.tests.js` test 11 (both
`save` and `saveOrder` sync), which makes the raw fallbacks the only writers that do not.

*Established, with one honest limit.* The accesses, the four shapes and the missing gate are source
facts (no script in `scripts/` reads these keys — the only hit is
`scripts/window-namespace-repo-baseline.json`); **reachability is inferred from include order**, not
observed: `window.WidgetPersistence` is assigned in a classic block at `public/index.html:81856`,
which runs at parse time, while every fallback sits inside a function called after mount
(`:176147` is the `discardActiveTrip` fallback source). So the `else` branches are dead in the
shipped build — with the D9 caveat from §6 that a guard which can never be true reads as a safety
net, and which produces a *different-shaped* store if it ever is true.

PR-SEP-28 is the shape `audit:gear-storage-ownership` already establishes for the sibling contract:
count the accesses per file against a baseline, fail on growth, and require the owner's seams in the
migration. Its second half is the honest gate: the widget keys are the only user-facing storage
contract in the app with a documented single owner and no check at all.

---

**What this section does not cover.** The ~25 widgets that mount in this canvas are their plugins'
(§7's stages and §6), and their panels are too. The subject here is the host: mount/profile/visibility/
arrange/i18n/reset. Two things are explicitly out of scope and recorded as such — the dashboard's
own a11y floor (no gate exists: that is D42, and PR-SEP-25 is where it lands) and its 18 `innerHTML`
sites (the user-data paths I did check — home name `:2600`, last-trip name `:2677`, greeting `:2371`,
stat chips — go through `textContent`, and the one interpolated builder `:933` interpolates
translation strings, so no escape gap was found; the remaining sites were not reviewed, and this
sentence is not a clean bill for them).

---

## 11. Bootstrap, the loading indicator and the skeleton layer (cross-plugin, audited)

**What this section is.** The first seconds of the session: the boot script chain in
`src/views/index-shell.html`, the loader component it drives, the mini spinner the dashboard shows during a
reload, the error path those two hand off to, and the skeleton layer the app declares. Like the Designer
(§8), the Active Trip (§9) and the Dashboard (§10), this surface belongs to **no plugin**: the ledger's
25 entries declare panels, widgets, views and settings, and none declares the loader — `fixtures/plugin-surfaces.json5`
contains no `loader` token at all. Ten plugins' first paint therefore passes through a surface none of them
owns, and the only owner-shaped artefact is a component file and two legacy controllers.

**Ownership.** `src/components/Loader.html` (277 lines: markup + a private `<style>`), the loader globals in
`src/utils/GlobalCore.html` (`globalUpdateLoader` :1719, `globalHideLoader` :1753), the boot stages in
`src/views/index-shell.html` (:644-649, :658-663, :740-745) and `src/controllers/DashboardController.html` (:291-357,
:1140-1180), and the error path in `GlobalCore.html` + `src/controllers/SystemController.html`. The loader's
CSS is split by construction: `Loader.html` owns the overlay, and the shell owns the two rules that must win
a parse race (`index-shell.html:230` `.mini-spinner`, `:243` `.hidden`).

**What is already right, and should not be re-litigated.** The loader is the most completely localized
surface in the app: every string on it carries a `data-i18n` hook or a dict key resolved at paint time, all
20 rotating tips have EN + ES entries, and `src/shell/shell.tests.js:5578` pins the mechanism (options
object, `_loaderText` at paint time, the queue shape, and the key each declaring file must name). The
fixture/array/dict tip triple is genuinely pinned: `fixtures/loader-tips-content.tests.js` reads the live
`DashboardController.html` and asserts every fixture tip appears in it. Reduced motion is handled
(`Loader.html:213-241`), the fade is a real cross-fade rather than a `display:none` snap, and the
anti-flash minimum is enforced where it belongs (`GlobalCore.html:1753-1797`, `waitMs` at `:1786`). The failures below are not
taste; each one is a declaration that cannot be true as written.

---

### D48 — the mini spinner has no hider the app can reach (C5, C4) — high

`#loadout-mini-loader` is shown by the dashboard when the loadout changes and hidden by exactly one line,
inside a function that is overwritten later in the same document.

*Evidence.* Markup `src/views/index-shell.html:458`, style `:230`. Shown:
`DashboardController.html:1230` (`miniLoader.classList.remove('hidden')`, the `else` branch of a loadout
change). Hidden: `src/utils/GlobalCore.html:1135-1136`, inside `globalHandleGlobalError`. That function is
declared **twice** — `GlobalCore.html:1120` and `SystemController.html:27` — and both assign
`window.globalHandleGlobalError`, with `SystemController` included 132 lines later (`index-shell.html:461`
vs `:593`). The survivor has no mini-loader line:

```
GlobalCore.html:1132-1136          SystemController.html:32-51
  planBtn.disabled = false;          isProcessing = false;
  miniLoader.classList.add(...)      globalHideLoader({ skipMinDelay: true })
  ...                                ... → globalShowErrorOverlay(...)
```

`SystemController`'s copy is also missing the `#step-3 .nav-buttons button:last-child` re-enable
(`GlobalCore.html:1132-1133`), so *both* of the loser's cleanup steps are dead. Nothing else in the tree
hides the element: `grep -rn "loadout-mini-loader"` returns the markup and three membership sites, and no
sweep names `.mini-spinner`.

*Why it matters.* The user-visible result is a spinner at the top-right of the loadout card that starts
spinning when they change their loadout and never stops — including through the error that the same
function was hiding it for. The invariant the two copies encode ("clear the transient UI on failure") is
half-lost by CSS-free accident of include order, and the include order is the only thing that decides it.

*Unknown.* Whether the `else` branch (:1227-1231) is reached often enough for a user to have reported it;
no test or screenshot in the tree covers the mini spinner in either state.

---

### D49 — the error overlay's dev/user gate reads an identity mirror retired in PR-A4 (C4, C3) — high

`globalShowErrorOverlay` decides whether to paint the developer bucket from `window.currentUser`. Nothing
in the repository assigns it.

*Evidence.* `SystemController.html:120` and `GlobalCore.html:1201` are the same predicate:

```js
const isDev = !(window.currentUser && window.currentUser.isDeveloper === false);
```

`window.currentUser` is read at 25 sites and **assigned at none** — the only `currentUser =` hits in
`src/`, `js/` and `server/` are local variables and server-side `getCurrentUser()` helpers. Two files say so
out loud: `ModalsController.html:3255` ("retired `window.currentUser` mirror") and `js/api.service.mjs:146`
("Canonical identity only (PR-A4: the retired window.currentUser mirror…)"). With the property undefined,
`isDev` is `true` on every boot for every user, so the body's three gates all resolve to the dev branch:

```
id="error-dev-details"    ${isDev ? '' : 'display:none;'}          → always visible
id="error-dev-buttons"    ${isDev ? 'display:grid…' : 'display:none;'} → always visible
id="error-user-buttons"   ${isDev ? 'display:none;' : 'display:grid…'} → always hidden
```

and the comment three lines above the block — *"Stack trace + snippet live in DOM only in dev mode"* — is
false. The escape hatch is also inverted: `#error-toggle-details` is `display:none`, so the non-developer
"Show Technical Details" affordance can never be offered *to* anyone who would need it.

*Why it matters.* This is a stated security-shaped contract (developer diagnostics reachable only for
identities the server has positively confirmed as developers) that the current identity model cannot
satisfy. A non-developer who hits a boot error receives file names, line numbers, a failing source snippet
and a full stack trace they were never meant to see; a developer-flagged session behaves identically, so
the defect is invisible to the team most likely to notice it. The canonical, fail-closed signal already
exists and is used elsewhere — `globalIsUserDeveloper()` / `window.__userIdentity.isDeveloper`
(`src/panels/ProfilePanel.mjs:31-38`, `src/shell/chrome/ChromeMounts.mjs:357`) — which is what makes this a
one-line-class fix rather than a redesign.

*Unknown.* Whether any production boot path has ever surfaced `smc-server-error` to a non-developer since
PR-A4; the answer decides severity, not the defect.

---

### D50 — the error path exists twice in one document, and its stated reason is false at its only include site (C5, C10) — medium

The duplication is not accidental — it is documented as required — but the document says something the
include order contradicts.

*Evidence.* `SystemController.html:60-70`: *"kept intentionally: src/controllers/SystemController.html is
loaded into a separate realm (the second shell for system controls: gear-sheet / logout / reset /
cache-clear), so a `window.parent` cross-realm lookup would be fragile across origins and the iframe
boundary."* `SystemController` is included exactly once, by `index-shell.html:593`, into the same document
and the same global scope as `GlobalCore.html:461` (the only other include site of `GlobalCore` is
`src/views/DialogSavedLocation.html:990`, which does not include `SystemController`). So the two "mirrors"
are two classic scripts in one realm, and the second silently replaces the first — the class §10's D43 and
§7's D7 both describe, now applied to the boot path. `friendlyErrorTitle` shows the drift the comment
insists cannot happen: `GlobalCore.html:1189-1195` carries an `if (/redeclaration|SyntaxError|…/)` branch
whose both arms return `'Something went wrong on our end'` (dead regex, dead local), and
`SystemController.html:107-112` has no branch at all and an unused `msg`.

*Why it matters.* Three names, six definitions, one winner, and the winner is decided by line number. Every
future edit to the error path has to be made twice or it is made zero times, the guards are split across the
pair (GlobalCore's `window.addEventListener('error')` handlers at `:1342`/`:1397` call
`_isErrorOverlayOpen()` at `:1338`; the survivor checks `#smc-server-error` inline), and a reader who
"fixes" the visible copy can be fixing the dead one.

*Unknown.* Whether `SystemController` was ever mounted as a separate document before the shell migration;
no HTML in the tree includes it that way today.

---

### D51 — the skeleton layer declares a seam nobody implements and a pattern nobody uses (C4, C6) — medium

*Evidence.* `DashboardController.html:1145-1146` calls `window.globalDrawSkeletonShell()` under a
`typeof … === 'function'` guard. No definition exists in `src/`, `js/` or `server/` — the guarded call has
silently done nothing since it was written, directly under the comment *"Locally draw skeletons while RPC
is in flight."* The shared base is `src/styles/styles/_skeleton.css` (`.skeleton-block` + `.skeleton-text`,
`.skeleton-title`, `.skeleton-card`, reduced-motion branch), and the partial that documents the pattern names two classes that
exist in no file: `.fww-skeleton` and `.briefing-skeleton-card` (`src/styles/styles/_cards.css:93`, carried
into the generated `src/styles/Styles.html:577`; the usage note it extends is `_skeleton.css:2-6`). Consumer census: **zero** uses of `.skeleton-block`, `.skeleton-text` or
`.skeleton-title` anywhere in `src/`/`js/`; the only real skeletons in the app are PitchGuide's *private*
`pg-skeleton-block` family (`src/panels/PitchGuidePanel.css:1898-1907`,
`src/views/widgets/PitchFullWidget.mjs:1107-1108`), which does not use the shared base at all.

*Why it matters.* A "standardized skeleton loader pattern (P8.2)" with no adopter and a boot-time seam that
never fires is worse than either extreme: it reads as present infrastructure, so the next surface copies
the private `pg-` pattern (or the phantom class names in the comment) instead of asking why the base exists.
The three findings — dead seam, phantom comment, zero-consumer base — are one decision, and §25.31 is
written to force it.

---

### D52 — the boot loader has no accessible semantics, and its one live region is the decorative tip (C11) — medium

*Evidence.* `Loader.html:244` is `<div id="loader" class="loader-overlay hidden">` — no `role`, no
`aria-busy`. `:263-264` are the headline and sub-line, both plain divs with `data-i18n` and no `aria-live`,
so each stage change swaps text in a node assistive technology is not watching. `:260`
(`#main-loader-progress`) is a bare div whose width is set inline by `globalUpdateLoader`; it has no
`role="progressbar"` and no `aria-valuenow`, while the document's other progress surfaces do
(`role="progressbar"` ×8 and `aria-valuenow` ×16 across `src/`, e.g. `AchievementsPanel.mjs:277`). The one
node that *is* announced is the decoration: `:272` `role="note" aria-live="polite"` on
`#loader-tip-container`, whose text `updateLoaderTip()` rewrites every 4 s
(`DashboardController.html:351`).

*Why it matters.* The loader is the first paint of every session and the only feedback a screen-reader user
gets while the app decides whether they are signed in. Today that feedback is a rotating ultralight tip and
the stage text is silent: the announcement stream and the meaningful stream are exactly swapped. Stage text
is the one thing that says whether the app is working or has hung (D53), which is why this is not cosmetic.

---

### D53 — no watchdog: a boot that does not settle shows a frozen 95% for a minute (C4) — medium

*Evidence.* `DashboardController.html:312-357` starts two intervals at the load event: `bootInterval`
(150 ms, `bootProgress += 5…9`, clamped at 95) and `tipCycle` (4 s, tip rotation). Both are cleared only in
the RPC callbacks — `.then` at `:381-382` and `.catch` at `:761-762` — and both live inside
`if (typeof window.API !== 'undefined' && typeof window.API.rpc === 'function')` (`:378`). There is no
timer anywhere that hides the loader after a delay (`grep` for a `setTimeout`-driven hide in the shell,
GlobalCore or the controller returns only toast timers), so the loader's only exits are a settled RPC, a
`window` error event (`GlobalCore.html:1342`), or the caller's own hide. The RPC layer's own bound is 60 s
(`js/api.service.mjs:349`, `AbortController` + `code: 'TIMEOUT'`), and a timeout is classified as network —
`SystemController.html:43-49` toasts and returns *after* hiding the loader, so the terminal state is a
warning toast, not an explanation.

*Why it matters.* The gap between "boot finished" and "boot is stuck" is a minute of an identical screen:
the bar stops at 95 %, the message stops at whatever stage last painted, and the only motion is the tip
rotating every 4 s — which reads as *alive*. The bar's own contract makes this worse: it is asymptotic and
explicitly never claims completion (`DashboardController.html:1173-1180` maps the calculation to 60→95 so
"the bar visually tracks the calculation but never claims completion"), so 95 % is ambiguous by design and
nothing else disambiguates it.

---

### D54 — two invisibility systems, and the gate reads one of them (C5, C10) — medium

*Evidence.* `.hidden` **class**: 106 `classList.add('hidden')` + 88 `remove('hidden')` + 35 markup
occurrences + 15 CSS rules, one of which is the baseline `index-shell.html:243` (deliberately inline, ahead
of `src/styles/Styles.html`, to survive a parse race). `[hidden]` **attribute**: 387 `el.hidden = …`
writes + 102 `[hidden]` selectors. `scripts/audit-hidden-display.mjs:163` matches the attribute only
(`\.hidden\s*=|setAttribute('hidden')|removeAttribute('hidden')|toggleAttribute('hidden')`), so the class
system — the larger writer population by call sites — is ungated. The loader is the sanctioned divergence,
and it is sanctioned in the component's own comment (`Loader.html:22-48`):
`.loader-overlay.hidden { display: flex !important; … }` deliberately beats the baseline, which means
`.hidden` on `#loader` means *laid out, invisible, `position: fixed; inset: 0; z-index: 10000`, mounted for
the whole session*.

*Why it matters.* Two live meanings for one token class, with a gate that can only see the other one. The
loader's divergence is documented where it is implemented and nowhere else: a reader grepping `.hidden`
(88 removals, 106 adds) finds 15 CSS rules and no way to learn which of them are overridable. The concrete
exposure is that `.hidden` is also read as *state*: `DashboardController.html:301` decides whether to
re-show the overlay from `loaderEl.classList.contains('hidden')`, i.e. from the same class whose meaning is
overridden for that exact element.

---

### D55 — the boot-log legend lists eight icons the implementation cannot emit (C6) — low

*Evidence.* `src/utils/BootLog.mjs:20-30` documents a per-stage icon legend — 🚀 `[BOOT]`, 🗄️ `[DB]`,
💾 `[CACHE]`, 🛂 `[AUTH]`, ⚙️ `[CONFIG]`, 📦 `[STORAGE]`, 🖥️ `[CORE]`, 🔧 `[PLUGIN]` — and `:54` is
`const PREFIX = '🚀'`, used for every line regardless of stage (`:60`). The claim that "any drift would
be spotted immediately because the icon would differ" cannot hold when the icon is a constant. The stage
tokens callers actually pass are `BUILD` (29), `CONFIG` (12), `DB` (8), `BOOT` (5), `CORE` (4), `STORAGE`,
`CACHE`, `AUTH` (3 each), `SHUTDOWN`, `CSV` (2), `RPC`, `LEGACY` (1) — five tokens that no legend row
covers, all printed with 🚀. The browser mirror is a hand-copied body (`index-shell.html:16-24`, with the
`// console-seam` marker at `:21` that AGENTS.md §4.5 requires) and nothing compares the two copies: the
only parity mechanism is the sentence in each file telling the reader to keep them in sync.

*Why it matters.* Low blast radius, high diagnostic value: the boot log is the tool used to debug the boot
sequence, and a legend that cannot be produced sends the reader looking for a 🗄️ that will never appear.

---

### Findings → PRs

| PR | Fixes | Severity | One line |
|---|---|---|---|
| PR-SEP-29 | D48, D50 | **high** | One error path, with the union of its cleanup steps, and the mini spinner gets its own owner |
| PR-SEP-30 | D49 | high | The dev/user gate reads the canonical fail-closed identity |
| PR-SEP-31 | D51 | medium | Decide the skeleton seam: implement it or delete it, and delete the phantom names |
| PR-SEP-32 | D52 | medium | The loader announces its stage and exposes the bar as a progressbar |
| PR-SEP-33 | D53 | medium | A boot watchdog with an honest "taking longer" stage |
| PR-SEP-34 | D54 | medium | Write down the `.hidden` class contract and give the gate the reach to enforce it |
| PR-SEP-35 | D55 | low | Emit the legend, or delete the icon rows and pin the two copies |

Each PR's spec is in §25 (`§25.29`–`§25.35`); the index rows are in §17.

**Rejected candidates** (recorded so they are not re-opened):

- *"The loader should be removed from the DOM after the fade."* The overlay stays mounted with
  `opacity: 0` + `visibility: hidden` + `pointer-events: none` and a live `#loader-random-tip` target, which
  is what lets `globalUpdateLoader` and the tip interval work before *and* after a re-show during a
  refresh. Removing it would break the refresh path whose stages §20's evidence already covers. Kept.
- *"The 4 s tip interval leaks."* It is cleared in both RPC callbacks (`:381-382`, `:761-762`). The only
  uncleared case is the same one D53 describes (an unguarded/unsettled boot), and PR-SEP-33 owns that
  exit; a second timer-management change here would be the two-owners defect.
- *"The loader's private `<style>` violates §1.3."* `Loader.html` precedented the inline `<style>` before
  the rule was written, it carries its own `--ld-*` tokens for a reason the file states (the overlay can
  paint where `Login.html`'s `:root` is absent), and the shell's two inline rules exist for a documented
  parse race. Recorded as an accepted legacy boundary; PR-SEP-32 mentions tokens but does not restructure
  the file.
- *"`friendlyErrorTitle`'s dead regex means the friendly-copy branch is missing."* Both arms return the same
  string, so no user-visible difference exists today. The dead branch is evidence inside D50, not a defect
  with its own PR.

---

## 12. Offline mode — the cache, the queues, the resets and the gate (cross-plugin, audited)

**What this section is.** Everything that happens when the connection is gone: the service worker and its
classifier, the two stores that hold cached reads, the two queues that hold unwritten mutations, the
banner/modal that states the condition, the monitors that decide it, the tile cache behind "Download map",
and the controls that are supposed to give the storage back. Like §8–§11 this surface belongs to **no
plugin**: the fixture declares panels, widgets, views and settings, and no entry declares the worker, the
outbox, the offline gate or the tile cache.

**Ownership.** `src/sw.js` (427 lines, mirrored to `public/sw.js` by `vite.config.mjs:355-357` and pinned
by `scripts/public-freshness-map.mjs:164`), the classifier `js/offline-cache.mjs` (347), the write queue
`js/offline-outbox.mjs` (437) *and* the second write queue `src/services/OfflineQueueService.mjs` (191),
the read cache `js/app-cache.mjs` (414) + `js/cached-rpc.mjs` (352) under the two policy registries
`js/rpc-cache-policy.mjs` (182) and `js/api-endpoint-policy.mjs` (321), the gate pair
`src/shell/chrome/OfflineGate.mjs` (240) + `src/shell/chrome/OfflineBlockedModal.mjs` (192), the monitors
`src/services/ConnectionMonitor.mjs` (251) + `src/services/WindowNetworkMonitorService.mjs` (469), the
offline fetch policy `js/offline-aware-fetch.mjs` (179), the measured readiness model
`js/offline-readiness.mjs` (431), the designer's card `js/views/trip-designer/offline.mjs` (818), the
tile cache `js/components/map-leaflet/tile-cache.mjs` (674), the one download controller
`src/components/OfflineMapAction.mjs` (1,121), and the three reset controls in
`src/utils/GlobalCore.html` + `src/controllers/SystemController.html` + `src/components/PreferencesPanel.html`.

**What is already right, and should not be re-litigated.** This is the best-evidenced layer in the app and
the audit says so before it says anything else.

- **The read cache is a fail-closed policy, not a convention.** A method is stored only if it is declared
  (`js/rpc-cache-policy.mjs:27-45`, `policyFor` returns null otherwise), private reads are `scope: 'user'`
  and are *refused* until an identity has scoped the store (`js/app-cache.mjs:54-60`, `:360-375`,
  `requiresUserScope`), the scope hash is embedded in the cache key (`:107-108`), the same rule is applied
  to non-RPC endpoints (`js/api-endpoint-policy.mjs:29-45`, `silent` / `cache` / `live`, with an exclusion
  list that must carry a reason), and `docs/offline-capability-audit-2026-09.md` §2–§4 write the table down
  with the per-user scoping rule. `js/rpc-cache-policy.tests.js` cross-checks the table against the server
  allowlist so a new read-shaped method cannot ship undeclared.
- **The service worker is total, measured and verified-before-caching.** Every strategy settles with a real
  `Response` (`src/sw.js:266-409`, with `settleWithResponse` as the second layer, and the comment at `src/sw.js:256-263` naming
  the blink error a rejected `respondWith` produces); the dev-vs-production question is *measured*
  (`probeDevServer`, `src/sw.js:73-87`) rather than guessed, with a retry on activate; the shell modules, the shell
  document and the backdrop artwork are each content-type-verified before being pinned (`src/sw.js:96-158`,
  `js/offline-cache.mjs:207-229`); tiles are re-fetched with CORS and rebuilt as verified images so a
  rate-limit HTML page can never be served to an `<img>` (`src/sw.js:306-360`); `/api/*` is never cached
  (`src/sw.js:411-419`); non-GET is never touched (`src/sw.js:413`); and the dev-server bypass list is explicit
  (`js/offline-cache.mjs:143-155`). AGENTS.md §1.2's offline half and `.freebuff/shell-modules-offline.cjs`
  /`.freebuff/offline-backdrop.cjs` are the proof.
- **The logout boundary is thorough on the paths it knows about.** `TripDialedStorage.resetOwned()`
  removes every namespaced key plus the flat user-owned list (`js/trip-dialed-storage.mjs:278-312`), which
  is what wipes the identity snapshot; `ModalsController.html:3189-3201` additionally clears `AppCache`,
  calls `OfflineOutbox.clear()` (IDB included) and deletes `GearDataDB`; `globalHardReset`
  (`SystemController.html:444-477`) clears localStorage, sessionStorage, *every* IndexedDB database,
  unregisters every worker and deletes every Cache-API cache. Two of the three queues and every cache on
  the device are covered by one reset. What is missing is one key, and it is D56.
- **The write queue's idempotency is real.** `js/offline-outbox.mjs:41-52` gives every item a key, replaces
  a pending item with the same key (LWW), replays through the allowlisted RPC registry rather than new
  endpoints, drops the `getTripDraft` cache entry after a successful trip replay (`:323-330`), reports a
  storage failure instead of dropping the mutation (`:250-266`), and is woken by Background Sync even with
  the tab closed (`src/sw.js:201-217`).
- **The dead seam §10's D51 has a live twin here, and it is live.** `globalDrawSkeletonShell` does not
  exist; `OfflineOutbox.flush()` does, is called 600 ms after boot (`:408-411`), on every
  `ConnectionMonitor` online transition (`:381-391`) and on the worker's sync message (`:396-406`) — three
  callers for one job, which is why the queue behaves like a queue.

---

### D56 — the gear queue's store survives the account boundary, and its replay is shaped for the account that left (C5, C4, C3) — high

*Evidence.* `src/services/OfflineQueueService.mjs:14` is `const STORAGE_KEY = 'offline_mutations_v1'` and
every read/write goes straight to `localStorage` through `_getRawStorage()` (`:22-46`, `:82-88`) — not
through `TripDialedStorage`. The key is therefore outside both boundary sweeps: `USER_OWNED_KEYS`
(`js/trip-dialed-storage.mjs:62-120`) does not name it, `LOGIN_RESET_OWNED_KEYS`
(`src/auth/Login.html:1622-1672`) does not either, and `resetOwned()` only removes
`tripdialed.storage.*` plus the listed keys (`:278-300`), so a raw key survives it. The logout path in
`ModalsController.html:3189-3201` clears `AppCache`, calls `OfflineOutbox.clear()` and deletes
`GearDataDB` — three stores, not this one. `clearQueue()` exists (`:89-92`, exported at `:172`) and has
**no caller anywhere in `src/`, `js/` or `server/`**.

*Why it matters.* The queue's whole purpose is to outlive a failed request; the handlers are registered by
the gear surfaces when they mount (`src/panels/GearClosetPanel.mjs:4261-4262` for `gear_item_delete`,
`src/panels/GearOptimizerPanel.mjs:7314-7315` for `gear_item_edit`) and `start()` flushes on any online
transition (`:149-160`). So the sequence "user A edits gear offline → signs out → user B signs in on the
same browser (or the same user returns with a fresh account) → the connection returns" replays user A's
payloads against user B's closet, by name. The payload is `{ name }` / `{ origName, payload }`
(`GearClosetPanel.mjs:2725-2735`, `GearOptimizerPanel.mjs:5382-5398`), i.e. exactly the data needed to
delete or overwrite a different account's items, and the repo's own rule is explicit: *"a fresh signup must
see NONE of the prior session"* (`src/auth/Login.html:1663-1666`).

*Unknown.* Whether any user has hit it; the state is device-local and silent. Reproducible in one
session: enqueue while offline, sign out, sign in as another account, restore the network, and watch the
closet reload with items gone.

---

### D57 — two write queues with two contracts, and the footer counts one of them (C5, C10) — high

*Evidence.* Two modules own "queue a mutation for later", with two storage backends, two replay models and
two ways of deciding an item is done:

| | `js/offline-outbox.mjs` | `src/services/OfflineQueueService.mjs` |
|---|---|---|
| store | IndexedDB `tripdialed.outbox`, LS fallback `td_outbox` (namespaced) | raw `localStorage['offline_mutations_v1']` |
| kinds | `trip.save` → `saveTripDraft`, `mission.save` → `saveMissionState` (`:43-46`) | whatever a surface registers (`registerHandler`, `:94-96`) |
| idempotency | key per item, pending-replacement LWW (`:220-250`) | none — `enqueue` always pushes (`:56-68`) |
| boot replay | yes, 600 ms after load (`:408-411`) | no — only on an `online`/monitor transition (`:149-160`) |
| failure | item stays pending, `attempts` grows, surfaced as "N failed" | **dropped silently after 3 attempts** (`:123-131`) |
| sign-out | `clear()` from `ModalsController.html:3198` | nothing (D56) |

The UI reads both, in the same popover, as if they were one number: the footer's pending row is
`window.OfflineQueueService.getPendingCount()` (`src/shell/chrome/ChromeMounts.mjs:2060-2066`) and its
failed row is `window.OfflineOutbox.pending()` (`:2188-2192`). So a designer save queued offline — the
outbox's own headline case — leaves the footer saying **"Up to date"**, because that count comes from the
other queue; and a gear mutation that has failed three times disappears from the queue without a toast,
an event, or a badge.

*Why it matters.* "How much of my work is unsent?" is one question with two answers, neither of which is
shown. §6's D6/D10 and PR-SEP-5 already own the gear queue's *semantics* (a failed write announced as
success); this finding is the ownership half: two stores doing one job, one adapter documented as the
contract (`AGENTS.md` §4.3's "one canonical store/repository/adapter per domain"), and a status surface
that cannot be correct while both exist.

*Unknown.* Which queue the offline-app proposal intends to keep — the proposal predates
`OfflineQueueService`'s introduction (`docs/offline-capability-audit-2026-09.md` §5.1 names only the
outbox's two kinds as queued, and §5's "still open" list does not mention the second queue at all, so the
document has been stale since it landed).

---

### D58 — three destructive controls, three reaches, and the labels are inverted (C6, C4) — medium

*Evidence.* The three controls that can reclaim local storage disagree about what they do, and the copy
does not track the implementation:

| Control | Where | Clears | Leaves |
|---|---|---|---|
| "Clear Local Cache" (dev) | `PreferencesPanel.html:2787-2797` | `localStorage`, `sessionStorage` | every SW cache (shell/static/**tiles**), `tripdialed.outbox` |
| "Factory Reset" (dev) | confirm at `:2779-2785` → `globalClearCache` → `globalExecuteFullReset` (`SystemController.html:479-497`) | `localStorage`, `sessionStorage`, `GearDataDB`, then `POST /api/auth/reset` | every SW cache, `tripdialed.outbox` |
| "🧹 Clear Cache & Reload" | `GlobalCore.html:1237` → `globalHardReset` (`SystemController.html:444-477`) | `localStorage`, `sessionStorage`, every IDB database, every worker registration, every Cache-API cache | nothing |

So the control named after the cache ("Clear Local Cache") clears the least, and the one named after the
worker is the only one that reclaims the hundreds of megabytes a user may have downloaded as map tiles
(D63). Two further facts about the middle row: its confirm copy promises *"This will clear all local data,
cache, and reset the application. You will be logged out"* while the tiles and the outbox survive; and the
server half is fire-and-forget — `fetch('/api/auth/reset', { method: 'POST' }).then(() => { window.location.href = '/login.html'; })`
(`SystemController.html:489-496`) checks no status, and `fetch` resolves for a 403/429/500, so a rejected
factory reset is indistinguishable from a completed one. (The route does exist —
`server/auth/auth.routes.mjs:400` — and CSRF passes, because a same-origin POST carries `Origin` and
`server/csrf.js:18-28` documents origin as the primary check for browsers; the defect is the unchecked
response, not a missing route. I checked both before writing this row.)

*Why it matters.* These are the only controls a user has over how much of their device the offline feature
keeps, and `AGENTS.md` §4.3's rule is that a reset is either `resetOwned()` or a *deliberately nuclear*
flow. Today one of the three is nuclear (hard reset), one is a partial wipe with a nuclear-looking name,
and one is a partial wipe with a promise it cannot keep — and "clear all local data" is a belief a user
acts on before handing a device to someone else (which is D56's trigger).

---

### D59 — the offline-support toggle does not govern the service worker (C4, C6) — medium

*Evidence.* `js/offline-support-gate.mjs` is a one-function gate over
`NetworkMonitor.getMode().allowOfflineSupport`, and it is consulted in **14 places** across the offline
surfaces (`OfflineMapAction.mjs:543/727/1046`, `js/offline-outbox.mjs:303`, `js/cached-rpc.mjs:299`,
`js/api.service.mjs:262`, `js/views/trip-designer/map.mjs:315/473/657/1551`,
`js/views/trip-designer/offline.mjs:324/465`, `MapPanel.mjs:1818`, `SavedRoutesPanel.mjs:1182`) — i.e. every
surface that *uses* what was cached. Nothing consults it where caching *happens*: registration is
unconditional on the mode (`src/views/index-shell.html:1829-1835`), and the worker cannot see the setting at
all (`grep` for `isOfflineSupportAllowed`/`allowOfflineSupport` in `src/sw.js` and
`js/offline-cache.mjs`: zero hits). The setting's own copy says what the user is choosing:
*"Allow the app to cache maps and work offline. When off, the app requires an internet connection"*
(`js/i18n-dict.mjs:2532`, ES at `:8420`).

*Why it matters.* The gate is inverted: turning offline support **off** stops the app from *serving*
cached tiles, saves nothing, and leaves the worker storing the shell document, the three shell modules, the
backdrop artwork and every map tile the user views into caches they can no longer read — which is the
opposite of what the toggle promises and the reason a privacy-minded user would touch it. The remedy is one
decision (skip registration, or message the worker and stop its caching paths, or relabel the setting as a
*use* preference) and it belongs in this document because five surfaces currently behave as if the gate
were the app-level switch.

---

### D60 — the shell says the blocking modal was removed, three files still mount it, and the probe exists twice (C4, C5, C6) — medium

*Evidence.* `src/views/index-shell.html:677-679` records the retirement: *"The old blocking offline modal
was removed (offline-app proposal §0.4: the gate must be a mode, not a wall)."* Ninety lines later the
shell includes it (`:1551`, next to `OfflineGate.mjs` at `:1550`), `OfflineGate` shows it whenever
`NetworkMonitor.getMode().allowOfflineSupport === false` (`OfflineGate.mjs:187-190`, again at `:222-225`),
`NetworkConfigPanel.mjs:127-133` calls it directly, and `src/shell/TripDialedBridge.mjs:116-128` still
publishes its `show`/`hide` pair as a documented bridge. Two of the three callers are the retired-wall
pattern the comment forbids; the third is the shell's own include. The probe is duplicated with it: the
"hide → re-check the monitor → `fetch('/api/health/live')` with a 5 s timeout → toast on failure" block
appears verbatim in `OfflineGate.mjs:136-179` and `OfflineBlockedModal.mjs:87-121`, while
`js/api-endpoint-policy.mjs:184-198` already declares that probe once, for both, as a `live` read whose
failure is the point.

*Why it matters.* This is the §11 D50 shape (a documented retirement that did not happen, plus a copied
block that has already diverged — the modal's copy tests `_obmIsOnline()` but not the epoch guard the
banner added, and its `_obmRetry` never re-arms a dismissal because it has none). A reader who trusts the
shell's comment deletes the include and breaks `NetworkConfigPanel`; a reader who trusts the include
re-introduces the wall §0.4 removed. One of the two has to go, and the section states which: the *mode*
stays, the modal's own callers lose their entry point.

### D61 — the blocked modal is a wall with no exit, and it takes a lock it does not own (C11, C4) — medium

*Evidence.* `OfflineBlockedModal.mjs:132-146` (`_obmShow`) sets `document.body.style.overflow = 'hidden'`
and focuses Retry; `_obmHide` (`:123-129`) restores `''`. Escape is captured and *retries* instead of
dismissing (`:74-80`), there is no focus trap, no `aria-describedby`, no scroll-lock handshake with the
shell (the same property is owned by panels/dialogs through the shared modal subsystem), and no
"continue with the app as-is" path: the only exit is the connection returning. The banner it replaces has
all of those affordances — `role="status"`, `aria-live="polite"`, a labelled dismiss button, and a dismiss
latch that survives until the next offline period (`OfflineGate.mjs:80-124`).

*Why it matters.* The screen is shown precisely when the user is cut off from help, and it traps them in
the one interaction the offline-app proposal removed for being a wall. It also writes a global
(`body.style.overflow`) it does not own, which is `AGENTS.md` §5.1's "no second owner" rule applied to
state rather than CSS: a panel that locked scroll before the modal appeared has its lock silently stolen
by the restore, and a dialog opened while the modal is up cannot lock at all.

---

### D62 — the worker's browser evidence is scratch, and the e2e suite that does exist stops at the transport (C7, C8) — low

*Evidence.* The unit half is strong: **4,975 lines across 12 suites** cover the worker
(`src/sw.tests.js` 741), the classifier (333), the outbox (331), the fetch policy (316), readiness (488),
the gear queue (112), the banner (324), the modal (201), the download controller (1,149), the tile cache
(206), and both monitors (332 + 442) — and `docs/offline-capability-audit-2026-09.md` §6 lists what each
one pins, including two mutation-proved groups. A real-browser suite also exists and runs in CI
(`.github/workflows/ci.yml:78-93`, `npx playwright test`), but its offline coverage is one test: the
`OFFLINE` short-circuit through the real client transport (`e2e/network.spec.mjs:22-44`). Everything about
the *worker* and the *caches* is in a scratch drawer instead — eight scripts under `.freebuff/`
(`shell-modules-offline.cjs` runs the real `src/sw.js` on two origins and asserts an offline reload boots,
`offline-backdrop.cjs`, `offline-readiness-e2e.cjs`, `offline-forecast.cjs`, `offline-map-diag.cjs`,
`td-offline-toggle.cjs`, `offline-bg-download.cjs`, `offline-app-audit.cjs`) — and `grep` for any of them in
`package.json`, `scripts/` or `e2e/` returns nothing. Playwright is already a dev dependency and the
harness they use is `e2e/harness.mjs`.

*Why it matters.* The properties they measured are exactly the ones a unit test cannot hold — that a real
offline reload boots with `window.MAP_CONFIG` present, that the chosen backdrop decodes, that a warmed route
is served with the network cut — and every one is one `git clean` away from unfalsifiable. The gap is
narrower than §11's D52/D53 and the remedy is cheap: the suite, the harness and the dependency all exist,
so the work is promotion rather than construction.

---

### D63 — the tile cache has no budget and no eviction, and the size the UI shows prices only the warm (C2, C4) — medium

*Evidence.* The worker stores every verified tile it sees and never trims (`src/sw.js:306-360`;
`cacheFirst` is unconditional on size), and the only deletion paths are per-area: `deleteTilesForBbox` /
`clearRouteCache` (`tile-cache.mjs:625-660`) remove the tiles under one route's bbox, from the
"Download map"/"Remove download" control. There is no total-size read, no LRU pass and no cap anywhere in
the offline files. The number a user *does* see prices the warm: `OfflineMapAction` reports
`~7.4 MB`, or `~60% · ~35 MB` when `maxTiles` (default 2000, `tile-cache.mjs:394`) stores only part of the
area, computed from `countTilesForBbox` × `AVG_TILE_BYTES` for *that* area — and
`js/offline-readiness.mjs` prices the same way (`estimateArea`, `FALLBACK_TILE_BYTES = 18 KB`, and
`AREA_TOO_LARGE_BYTES = 200 MB` as the refusal threshold at `:51-55`). Meanwhile the two surfaces that
show the download state after the fact (`OfflineMapAction.hydrateBadges`, the designer's chips) read
*cached / partial / missing* per route, never bytes.

*Why it matters.* "How much space has this taken?" has no answer in the product, and the one path that can
free it is a per-route control whose affordance is the same one that created it. With offline maps offered
as a headline feature and a session of ordinary map browsing adding tiles nobody asked to keep, the
unbounded cache is both a quota risk (the worker's writes are deliberately swallowed on `QuotaExceededError`
— `sw.js:287-297` — so the first symptom is *silent* loss of the tiles the user did download) and the
reason D58's table has an empty "reclaims" column.

---

### Findings → PRs

| PR | Fixes | Severity | One line |
|---|---|---|---|
| PR-SEP-36 | D56, D57 | **high** | One write queue, one owner, one pending count — and the surviving store is wiped at the account boundary |
| PR-SEP-37 | D58 | medium | Each reset says what it clears, and the factory reset checks its own answer |
| PR-SEP-38 | D59 | medium | The offline-support setting governs what is stored, not only what is served |
| PR-SEP-39 | D60 | medium | One offline gate, one reachability probe, and the wall stays retired |
| PR-SEP-40 | D61 | medium | The blocked state gets an exit, a focus trap and a scroll lock it does not steal |
| PR-SEP-41 | D62 | low | The offline browser proofs become a gate |
| PR-SEP-42 | D63 | medium | The tile cache gets a budget, an eviction rule and an honest size |

Each PR's spec is in §25 (`§25.36`–`§25.42`); the index rows are in §17.

**Rejected candidates** (recorded so they are not re-opened):

- *"`/api/auth/reset` does not exist, so the factory reset's server half is dead."* It does exist
  (`server/auth/auth.routes.mjs:400`), and the same-origin POST passes CSRF by the documented origin rule
  (`server/csrf.js:18-28`, `AGENTS.md` §3.3). Checked and rejected; the defect that remains is the
  unchecked response, which is inside D58.
- *"The identity snapshot is a cross-account leak."* It is written under the versioned namespace
  (`ModalsController.html:3605-3613`), `resetOwned()` removes every namespaced key
  (`js/trip-dialed-storage.mjs:293-296`), and the login fallback removes the same prefix
  (`src/auth/Login.html:1681-1686`), so sign-out clears it on both paths.
  `docs/offline-capability-audit-2026-09.md` §5.4 already records its deliberate no-expiry policy. Not a
  finding.
- *"Two monitors means two answers to 'am I online'."* They answer different questions and the app bridges
  them: `ConnectionMonitor` owns `status` (online/degraded/offline, `ConnectionMonitor.mjs:9-14`),
  `WindowNetworkMonitorService` owns the *policy* (`mode.allowMobileData`, `mode.allowOfflineSupport`) plus
  byte accounting, and it pushes its offline mode into the monitor's status
  (`WindowNetworkMonitorService.mjs:405`) so the simulator flips both. Recorded as a working seam, not
  debt.
- *"`globalExecuteFullReset` uses `localStorage.clear()`, which `AGENTS.md` §4.3 bans."* §4.3's exception is
  *deliberately nuclear flows*, and this one is reached only from a dev-only entry behind a confirm
  dialog. Not a finding; D58 is about its label and its reach.
- *"The outbox should not flush in two tabs at once."* Two tabs can each flush, but every kind is an upsert
  (`trip.save` by `{ userId, draftKey }`, `mission.save` last-writer-wins) and `_flushPromise` prevents
  re-entry within a tab (`offline-outbox.mjs:301`). Deliberate; kept.

---

## 13. The route surfaces and the offline cache — Saved Routes ↔ Map ↔ Active Trip ↔ Trip Designer (cross-plugin, audited)

**What this section is.** One route is described in four places — the Saved Routes list and its detail view,
the Map panel that opens it, the trip designer that plans and applies it, and the Active Trip workspace that
runs it — and since the offline layer (the tile cache, the download control, the readiness card) is attached
to *a route*, all four read and write the same facts: the record in `td_saved_routes`, the tile window its
map was stored at, and whether a download ever happened. This section audits that agreement: the record's
identity and its geometry, the zoom window a download uses and the one a badge reads with, which of them
gates on the download marker, and what the field workspace tells the user about being offline at all. It
follows §12 (the offline layer's own internals) and does not repeat it: the queue, the resets, the gate and
the tile store's budget are §12's findings, and the two sections share one subject only where a route's
metadata meets them (D64 → §12 D63, and D68 → §12 D63's eviction).

**Ownership.** `td_saved_routes` is written by `SavedRoutesPanel.mjs` (and by MapPanel *through* it — see
`updateRouteCacheInfo` at `src/panels/SavedRoutesPanel.mjs:2927`, called from
`src/panels/MapPanel.mjs:5473-5489`); the one route resolver is `RouteUiHelpers.resolveActiveRoute`
(`js/route-ui-helpers.mjs:1197`), read by the designer (`js/views/trip-designer/draft.mjs:198-201`), the
Active Trip card (`src/views/widgets/ActiveTripFullWidget.mjs:2237-2238`) and the Active Trip view
(`src/views/ActiveTripView.mjs:13919-13920`); the one coverage reader is
`window.OfflineMapAction.hydrateBadges` (`src/components/OfflineMapAction.mjs:1040`) and the one download
control is `create`/`attach` in the same module; the one tile seam is
`js/components/map-leaflet/tile-cache.mjs`; the one *area* (as opposed to route) layer is
`js/offline-readiness.mjs` plus the designer's `js/views/trip-designer/offline.mjs`.

**What is already right, and should not be re-litigated.** Route *identity* is genuinely single-sourced: one
resolver, one store read (`js/route-ui-helpers.mjs:1348-1363`; `src/panels/MapPanel.mjs:7359-7370`), one
badge reader, and no surface calls `isRouteCached` itself (`grep -rn "isRouteCached" src js` finds the
transport and comments only). The Map panel's download deliberately measures the *record's* geometry and
window when the stop signature is unchanged (`src/panels/MapPanel.mjs:5426-5470`) — that is the fix for the
reported "Map view said partial for a route the list called cached", and it is the right shape. Saved Routes
gates every badge on the download marker as well as on the real cache (`src/panels/SavedRoutesPanel.mjs:504`),
and the designer's own row badges do the same (`js/views/trip-designer/map.mjs:915`). The area path is
internally consistent: the card prices, probes and warms the one window `fitZoomWindow` returns, and the
fitted window is the only one that *fits* a single warm. What follows is where those good pieces are not
shared by all four surfaces.

### D64 — the route window is the one window a long trip cannot store, and the failure is reported as the map's fault (C3, C2, C4) — high

*Evidence.* Every route-level read and write happens at the record's persisted window, defaulting to the
controller's own constants: `MIN_ZOOM = 12`, `MAX_ZOOM = 16`, `MAX_TILES = 2000`
(`src/components/OfflineMapAction.mjs:46-48`), applied through `resolveCacheOpts`
(`:149-162`) from each host's `optsFor` (`src/panels/SavedRoutesPanel.mjs:497-499`, `:548-550`;
`src/panels/MapPanel.mjs:5501-5508`; `js/views/trip-designer/map.mjs:911-912`). The read that decides
whether that window is stored totals the WHOLE window: `checkCacheCoverage` builds every URL
(`js/components/map-leaflet/tile-cache.mjs:302`) and classifies on `cached / urls.length` against
`COVERAGE_FULL_RATIO = 0.95` (`:295`, `:316-318`). The warm, by contrast, takes only the first `maxTiles`
of the missing set (`:458`, `maxTiles` default 2000 at `:394`) and reports its share of that same whole
window — `coverage = Math.round((after.cached / cov.total) * 100)` (`:571-573`). The download controller
then treats a share that rounds to 0 as "nothing was stored":

```js
if (verified === 0 || (verified != null && !verifiedAll && coverage === 0)) {
  return fail('panel.savedRoutes.cacheRetryWaiting',
    'The map could not be stored for offline use — try again', 'warn');
}
```
(`src/components/OfflineMapAction.mjs:702-707`)

`fail()` returns `false`, so `outcome.ok` is false, so the marker is never written
(`src/panels/SavedRoutesPanel.mjs:561-570`: `if (outcome && outcome.kind === 'download' && outcome.ok …)`),
so the CTA stays `⬇️ Download map` and its badge stays hidden. The share rounds to 0 whenever
`stored / total < 0.005`, i.e. whenever the window totals more than 200 × the stored count — and for every
window above 2000 URLs the stored count IS 2000, so the threshold is **~400,000 tile URLs at 12–16**.
Measured with the app's own arithmetic (`tilesAtZoom` × the 3 subdomains `countTilesForBbox` multiplies by,
against real bboxes — `.freebuff/routes-window-measure.mjs`):

| trip | window at 12–16 | tiles | capped store | reported coverage |
|---|---|---|---|---|
| a 6 km city walk | 132 | 132 | 132 | 100% — works |
| a 45 km day hike | 37,935 | 37,935 | 2,000 | 5% — "Partial offline coverage", marker written |
| a 200 km cycling day | 134,988 | 134,988 | 2,000 | 1% — partial, marker written |
| a 300 km drive | 1,282,290 | 1,282,290 | 2,000 | **0% — the download is reported as a failure** |
| a 400 km drive | 2,702,622 | 2,702,622 | 2,000 | **0% — failure** |
| a 600 km road trip | 4,848,888 | 4,848,888 | 2,000 | **0% — failure** |

*Why it matters.* The failing case is exactly the trip a user downloads a map for in advance. The tiles ARE
stored — ~35 MB per attempt (`AVG_TILE_BYTES` 18 KB × 2000, `src/components/OfflineMapAction.mjs:53`) — and
the copy says they were not, which already contradicts §12 D63's "no budget" problem by growing the store on
every click: each retry re-reads the missing set (`tile-cache.mjs:458`) and stores 2000 *different* tiles, so
the device fills while the control keeps offering "Download map". The area path (the designer's Offline card)
does not have this defect for the same trip: at the fitted window the whole area is 828–1,368 tiles, one warm,
100% stored — so the two paths disagree about whether the same trip's map can be downloaded at all. The
controller's own mutation-proof tests cannot catch this, because every fixture they use is small:
`coverage` is only ever 100, 38 or 0 against a `total` of 2,400 or fewer
(`src/components/OfflineMapAction.tests.js:284, 441, 574, 613`), and the "capped" fixture passes with
coverage 38 (`:613-615`).

### D65 — the same route reads "cached" in two surfaces and "Download map" in another, because only some consumers gate on the marker and write the record back (C5, C4, C3) — high

*Evidence.* The three `OfflineMapAction` consumers built for a route differ in three independent ways:

| consumer | window | marker gate | writes the record |
|---|---|---|---|
| Saved Routes list badges (`src/panels/SavedRoutesPanel.mjs:442-500`) | record `\|\| 12/16` | **yes** (`:504`) | — |
| Saved Routes detail CTA (`:526-585`) | record `\|\| 12/16` + `maxTiles: 2000` (`:548-550`) | **yes** (`:557`) | **yes** (`:561-570` → `:422-431`) |
| Map panel More→Download (`src/panels/MapPanel.mjs:5491-5535`) | record `\|\| 12/16` + `maxTiles: 2000` (`:5501-5508`) | **no** | **yes** (`:5523-5525` → `:5473-5489`) |
| designer route-bar control (`js/views/trip-designer/map.mjs:1558-1595`) | **controller defaults only** — no `optsFor` at all | **no** | **no** — no `onSettled` |

The module's own owner list is the other half of the contract, and it is stale in both directions:
`src/components/OfflineMapAction.mjs:11-15` says "Owners (all three go through this module — do not grow a
fourth copy)" and names *TripMapPreviewCard's route action bar* as the first of the three — a control that was
retired, with a do-not-re-add note at `src/components/TripMapPreviewCard.mjs:55-61` — while the live third
host, the designer's `[data-bind="td-route-cache"]` bar, is not named at all. The one comment a fourth host
would be added from therefore points at a surface that no longer exists.

The controller's own gate is one line — `state = trusted(tg) ? normState(next) : 'missing'`
(`src/components/OfflineMapAction.mjs:609`), with `trusted()` delegating to the host
(`:468-473`) — and the designer's control simply never provides the hook, so it trusts any coverage the
shared tile cache happens to hold. The three consequences are all user-visible:

1. **Ordinary browsing becomes "cached".** Pan and zoom over a saved route's area and the designer's control
   reads `💾 Cached` (its chips read that same measurement — the call at
   `js/views/trip-designer/map.mjs:1421`, through `tdSyncRouteCacheChips` at `:1537`), while the Saved Routes
   badge for that same route stays hidden because the marker is absent. This is the
   class of report the marker was introduced to fix, fixed in the badges and in the Map panel's *window* but
   not in this control's *gate*.
2. **A designer download is invisible to the surfaces that own the record.** No `onSettled` means no
   `mapCacheTileId`/`mapCacheZoomMin`/`mapCacheZoomMax`/`mapCachedAt` ever lands on the route, so after a
   successful download the designer's bar says `💾 Cached`, its own route-row badge (which *does* gate on the
   marker, `:915`) stays hidden, the Saved Routes detail CTA still says `⬇️ Download map`, and the Map panel
   offers the same. One route, four statements, two of them false.
3. **The window is not even the record's.** With no `optsFor`, the control reads and warms 12–16 whatever the
   record says, so a route the Map panel recorded at another basemap or window is measured against a
   different tile set (`resolveCacheOpts` only fills in the record's values when the host supplies them,
   `:149-162`).

*Why it matters.* "Is my map stored?" is one question, and it is the only question the offline UI exists to
answer. A user who downloads from the designer, then opens Saved Routes to check, is told it was never
downloaded — and the marker they would have to trust is exactly the fact the designer never wrote. The
`onSettled` hook exists for this (`src/panels/SavedRoutesPanel.mjs:561-570`;
`src/panels/MapPanel.mjs:5523-5525`); the designer's control is the one caller that omits it, together with
`optsFor` and `hasDownloadMarker`.

### D66 — one trip area, two windows and a record nothing reads — and for a 300 km trip the windows share no tile (C3, C4) — high

*Evidence.* The designer's Offline card and its notice measure the trip area with `fitZoomWindow(bbox)` —
`tdCacheEstimate` (`js/views/trip-designer/map.mjs:300-309`), the warm itself (`:327`), the card's price
(`js/views/trip-designer/offline.mjs:398`), and every coverage probe (`:507`, `:604`) — while every route-level
read uses the record's window (D65's table). `fitZoomWindow` is adaptive: it takes the deepest level whose
whole area fits one small screen and then deepens while the sum stays inside `FIT_TILE_BUDGET` = 600 screen
tiles (`js/offline-readiness.mjs:86-100`, `:144-183`). Measured, the two windows separate fast and then stop
overlapping at all:

| trip | area path (fitted) | route path (12–16) | shared tiles |
|---|---|---|---|
| 6 km walk | 12–16, 132 tiles | 12–16, 132 tiles | all |
| 45 km hike | 9–13, 771 tiles | 12–16, 37,935 tiles | zoom 12–13 |
| 200 km ride | 8–12, 672 tiles | 12–16, 134,988 tiles | zoom 12 |
| 300 km drive | 7–11, 1,476 tiles | 12–16, 1,282,290 tiles | **none** |
| 600 km road trip | 6–10, 1,368 tiles | 12–16, 4,848,888 tiles | **none** |

The area warm also persists into a record nothing reads: `td_trip_area_cache`
(`js/views/trip-designer/map.mjs:212-228`) is written by `tdCacheTripArea` (`:312-352`) and
`tdAreaCacheRead` (`:214-220`) has **zero callers** anywhere in `src/` or `js/` — a write-only key. And the
area path never names a basemap: `estimateArea`, `readMapArea` and `tdCacheTripArea` are called with no
`tileId` (`js/views/trip-designer/map.mjs:301`, `:328`, `:757`; `js/views/trip-designer/offline.mjs:398`,
`:507`, `:604`), which lands on `opts.tileId || 'osm'` (`js/offline-readiness.mjs:334-360`), while the route
path reads the record's `mapCacheTileId` (`src/panels/SavedRoutesPanel.mjs:495-499`;
`js/views/trip-designer/map.mjs:910-914`).

*Why it matters.* The designer shows the card and the route rows on the same screen, and the comment between
them claims they agree — "both MEASURE the same trip area, so deferring to them costs the user nothing"
(`js/views/trip-designer/map.mjs:602-607`). For any trip past city scale they measure disjoint tile sets, so
one of them is always wrong: after a Saved Routes download the card says "Not cached" (it probed 7–11 and
found nothing) and offers to download again, and after an area download the route row says nothing while the
card says "Ready". On a non-OSM basemap the card prices, warms and probes OSM tiles the user's map will never
request, which is the same defect MapPanel's `mapCacheTileId` persistence was added to fix for routes (F10,
`src/panels/MapPanel.mjs:5473-5489`).

### D67 — the price line can read "~0% · ~35 MB", and it is a share of the priced window rather than of what the warm stores (C11, C4) — medium

*Evidence.* `estimateFor` counts the whole window (`api.countTilesForBbox(bbox, copts)`,
`src/components/OfflineMapAction.mjs:425`), caps the count at `maxTiles` (`:427-428`) and prints the share as
a percentage (`:437`, printed at `:451-452`), with a comment asserting the rounding can only land in 1–99%. It cannot be larger
than 99 on the capped branch, but it can be 0: `Math.round(2000 / 4,848,888 * 100)` = 0 for the 600 km trip in
D64's table, and 1 for the 200 km one. The same number is the CTA's hint on all three surfaces that show it
(Saved Routes detail, Map panel More popover, the designer's route bar), and the `title` attribute repeats it
("about {size} — {pct}% of it will be cached", `:453-455`).

*Why it matters.* "~0% · ~35 MB" is the worst possible pairing of numbers: it says the control will store
35 MB *and* nothing of the area, and it is shown at the moment the user decides whether to click. The rounded
figure is also the number the user will compare against the result (D64: the same rounding decides success),
so the two ends of the flow agree on a share that is an artefact of the window rather than a fact about the
download.

### D68 — "delete the cached map" cannot delete what the area path stored, and it enumerates the whole window to try (C10, C2) — medium

*Evidence.* `deleteTilesForBbox` builds the full URL list for the window and deletes one by one
(`js/components/map-leaflet/tile-cache.mjs:628-647`, over `tilesForBbox` at `:272-280`); `clearRouteCache`
(`:649-661`) is the same inverse, and `OfflineMapAction`'s delete path and `SavedRoutesPanel.mjs:596-604`
drop the marker afterwards. At the route window that list is 37,935 entries for a 45 km trip and
**1,282,290 / 4,848,888** for the 300 / 600 km trips in D64's table — millions of strings built synchronously
before the first `cache.delete`, to remove at most the 2000 the warm stored. And the deletion is scoped to the
route's window, so the tiles an *area* download stored (zoom 7–11 for that same 300 km trip, D66) are not in
the list: the card keeps reading "Ready" after the user deletes the route's offline copy, which is the state
`_clearRouteCacheInfo`'s comment intends to prevent (`src/panels/SavedRoutesPanel.mjs:594-595`).

*Why it matters.* A delete that reports success while leaving the user's storage filled, after building a
million-element array on the main thread, is both a correctness and a responsiveness defect — and the miss is
unfixable while the read and the write and the delete disagree about which tiles are "this route's" (D64,
D66). §12 D63 gives the cache a budget and eviction; this is the manual path those numbers will be judged
against.

### D69 — Active Trip is the one surface that says nothing about being offline (C4, C5) — medium

*Evidence.* The workspace used in the field reads neither the record's marker nor the readiness summary:
`grep -n "mapCachedAt\|OfflineMapAction\|estimateArea\|offline" src/views/widgets/ActiveTripFullWidget.mjs
src/views/widgets/TripRouteWidget.mjs` returns two comments and one `.catch` — a loader note
("no tiles, no coords, or offline → the stats + pills still render", `src/views/widgets/TripRouteWidget.mjs:29`)
and a placeholder catch (`:943`) — while the control itself has exactly three hosts in the whole app
(`src/panels/SavedRoutesPanel.mjs:530`, `src/panels/MapPanel.mjs:5495`, and the designer's route bar at
`js/views/trip-designer/map.mjs:1564`), none of them in `src/views/widgets/`. Meanwhile the designer *publishes* a measured
summary for exactly this purpose — `tdOfflineCacheSummary` returns `{ support, forecast, map, bbox }`
(`js/views/trip-designer/offline.mjs:462-495`), deliberately synchronous and probe-free so a second surface
never re-measures the same tiles — and its only consumer today is the ✨ Triggers pop.

*Why it matters.* The trip is *run* in Active Trip; the designer is where it is planned. The surface that
needs "your map and your forecast are stored / not stored" is the one that says nothing, and the mechanism to
say it exists, is documented as being for other surfaces, and is probe-free — so wiring it costs no new
measurement and no new state.

### D70 — the window default is copied five times, and the marker/maxTiles are not part of the read's identity (C3) — low

*Evidence.* `12` and `16` are literals at `src/panels/SavedRoutesPanel.mjs:497-498` and `:548-549`,
`src/panels/MapPanel.mjs:5437-5438` and `js/views/trip-designer/map.mjs:911-912` — four sites — plus the
controller's own `MIN_ZOOM`/`MAX_ZOOM` (`src/components/OfflineMapAction.mjs:46-47`), so the "default window"
is stated five times with nothing tying them together. `hydrateBadges` shares one read per
`id|tileId|minZoom|maxZoom` (`:1096-1098`) but not per marker or `maxTiles`, and Saved Routes' two consumers
disagree on `maxTiles` — the list badges pass none, the detail CTA passes 2000
(`src/panels/SavedRoutesPanel.mjs:497-499` vs `:548-550`) — which is harmless today only because
`checkCacheCoverage` ignores `maxTiles` entirely (`js/components/map-leaflet/tile-cache.mjs:300-341`), and
that is precisely why D68's delete cannot be bounded to what was stored.

*Why it matters.* Every finding above is a statement about "the window", and a contract stated five times is a
contract that drifts one surface at a time — the same shape as the `|| 12` that made the Map panel and Saved
Routes disagree before F10 fixed it by hand. One exported function (window + basemap + marker for a route) is
the smallest change that makes D64–D68 expressible.

### Findings → PRs

| PR | Fixes | Severity | Depends on | What it changes |
|---|---|---|---|---|
| **PR-SEP-43** | D64 | **high** | PR-SEP-42 | The route window becomes the fit window, and a capped warm is a success whose share is measured against what it stored |
| **PR-SEP-44** | D65 | **high** | PR-SEP-43 | One contract for the three download consumers: window, marker gate and write-back are required, not optional |
| **PR-SEP-45** | D66, D70 | medium | PR-SEP-43 | One window function and one record for a trip's map area, basemap included; the write-only area key is retired or read |
| **PR-SEP-46** | D67, D68 | medium | PR-SEP-44 | The price states what will be stored, and the delete removes what was stored — in the window it was stored at |
| **PR-SEP-47** | D69 | medium | PR-SEP-45 | Active Trip states its offline readiness from the summary the designer already publishes |

**Series.** PR-SEP-43 … PR-SEP-47, specified at §25.43–§25.47, and the rows are in §17's index.

**Rejected candidates** (recorded so they are not re-opened):

- **The two windows are not a bug in themselves.** A fitted window is the right shape for "price and store a
  whole trip area in one warm", and the fixed 12–16 band is a defensible contract for "a route's own detail
  level" — the defect is that a route's *badge* reads the second while its *download control* can use the
  first, and that neither records which one it used. PR-SEP-43 chooses one; it does not delete the concept.
- **`td_trip_area_cache` is not a security or privacy finding.** It is keyed by `td_` and carries no
  coordinates the bbox did not already imply (`{ bbox, cachedAt, zoomMin, zoomMax, tileId }`), and it is not
  user-scoped because a bbox is not a user fact. Its defect is that nothing reads it (D66).
- **The four-line `|| 12` copies are not worth a PR on their own.** They are recorded inside D70 because they
  are the reason the window could drift, and PR-SEP-45 makes them one function — but a change that only
  deduplicated the literals would leave D64–D68 open.
- **Saved Routes' marker gate is correct, and the Map panel's missing one is the same defect as the
  designer's.** The two are recorded as one finding (D65) rather than two, because the fix is one hook on all
  consumers and splitting it would invite fixing one of them twice.

---

## 14. Motion — the transitions between screens, modals and panels (cross-plugin, audited)

**What this section is.** A user reported that the app "doesn't have a very smooth transition between modals and
screens". That is a real, reproducible property of this codebase, and it is not one bug: the app has **three
correct motion patterns, one dominant incorrect one, and no shared vocabulary for any of them**. This section
audits motion as a surface in its own right — what animates when a *screen* changes (§11's canvas), when a
*modal* opens and closes, when a *panel* opens and closes, what happens under `prefers-reduced-motion`, and what
the 356 `@keyframes` and 1,492 transition declarations in the composed stylesheet actually add up to. It follows
§10 (the canvas every plugin mounts into) and §11 (the boot and loading layer) and shares one subject with them:
the canvas element itself. Nothing here is about a plugin's own content.

**Ownership.** The shell owns every transition in this section, and each has exactly one owner:

| motion | owner |
|---|---|
| a view's entrance into the canvas | `globalAnimateCanvasEnter` (`src/shell/chrome/ChromeMounts.mjs:2976`), registered on the shell registry at `:3040`, with its classes in `src/shell/chrome/Shell.html:213-232` |
| which view mounts, and the canvas clear before it | the view's own mount (`src/views/DashboardView.mjs:2345`, `src/views/ActiveTripView.mjs:8997-9004`, `js/views/trip-designer/mount.mjs:166`) |
| the panel sheet | `InspectorSlot` (`src/shell/InspectorSlot.mjs:154`, `:220`, and `backWithAnimation` at `:788-815`), with its CSS in `Shell.html:234-330` |
| the modal shell and its enter/exit | `js/shared-modal/core.mjs` (`globalShowSharedModal` at `:335`, `globalCloseSharedModal` at `:750-790`), with its CSS in `src/styles/styles/_overrides.css:438-491` |
| the confirm dialog's enter | `globalShowConfirmDialogV2` (`src/controllers/ModalsController.html:2879`, the flip at `:3049-3053`) |
| the toast | `globalShowToast` (`src/utils/GlobalCore.html:1572`, the force-reflow at `:1642`) |
| the reduced-motion floor | **one** rule, `src/styles/styles/_mobile-shell.css:95-101` |
| the motion vocabulary | **nobody** — `src/styles/styles/_tokens.css` has no duration, delay, easing or motion token of any kind |

**What is already right, and should not be re-litigated.** Three patterns in this repo are correct, and each is
the precedent the fixes should copy rather than invent:

1. **The toast does the transition properly.** `globalShowToast` writes the markup, then **forces a style
   resolution** (`void toast.offsetWidth;`, `src/utils/GlobalCore.html:1642`) and only then adds `.show`
   (`:1643-1645`), which is what makes `.toast-notification`'s `opacity 0.3s ease, transform 0.35s
   cubic-bezier(0.16, 1, 0.3, 1)` (`src/styles/styles/_toast.css:47`) actually run. Its exit is a class removal
   rather than a node removal, so the fade has time to play. Measured: the toast family is the one modal-shaped
   surface in the app whose enter transition is real.
2. **The confirm dialog flips open on the next frame.** `globalShowConfirmDialogV2` creates the overlay at
   `class="gconfirm-overlay opening"` (opacity 0, `src/controllers/ModalsController.html:2950`) and removes
   `opening` / adds `open` inside a `requestAnimationFrame` (`:3049-3053`). Same mechanism as the toast, one
   frame later.
3. **The panel sheet knows how to leave.** `InspectorSlot.backWithAnimation` slides the sheet out
   (`panel.classList.add('sheet-back-nav')`, `src/shell/InspectorSlot.mjs:803`), waits out the 0.3s transition
   (`:813`), swaps the content off-screen and slides back in — a *navigation* animation, not a content swap, and
   the only leave animation in the app that is deliberately timed against its own CSS.

**How this section was measured.** Three scratch probes in `.freebuff/` run the **real built app** in headless
Chromium against `e2e/harness.mjs` (which serves `public/` with a stub authenticated user), and every number
below comes from them rather than from reading CSS:

| probe | what it measures |
|---|---|
| `.freebuff/anim-transition-measure.cjs` | frame-by-frame opacity/transform timelines, and the geometry of a `position: fixed` descendant inside the canvas during the entrance animation |
| `.freebuff/anim-contract-measure.cjs` | the **computed** contract of every modal/sheet/canvas/toast family, event timestamps, and what the app does under `prefers-reduced-motion` |
| `.freebuff/anim-mechanism-probe.cjs` | the mount mechanism itself: does inserting the element create an animation at all, the exit's opacity curve sampled by timer, and which mechanism ends the canvas animation |
| `.freebuff/anim-family-matrix.cjs` | the per-family "does the enter actually run on insert?" matrix, plus the canvas contract read **while the class is present** |

**One honest limitation, stated up front.** This machine's headless shell software-rasterises a 9 MB shell and
produced ~3 rAF frames per animation, so **frame rate is not evidence here** and no smoothness claim in this
section rests on it. Everything reported was re-measured with mechanisms that do not depend on frame rate:
`getAnimations()` (was an animation created?), `getComputedStyle` (what does it compute?), `getBoundingClientRect`
(where is the element?), and timer-sampled timestamps. Two readings that this limitation *did* produce were
discarded rather than reported, and both are recorded in the rejected list below.

**The central measurement.** CSS animations run when an element is inserted; CSS transitions do **not** run when
an element is inserted already in its target state, because there is no previous computed value to interpolate
from. Each family was therefore inserted exactly the way its own code inserts it, and the animations the browser
actually created were counted:

| family | declared enter | animations created on insert | enter really runs? |
|---|---|---|---|
| `shared-modal` (the app's dominant modal, ~47 callers) | overlay `transition: opacity 0.3s`; card `transition: transform, opacity 0.3s` | **none** | **no — hard cut** |
| `shared-modal.panel` (in-flow variant) | none at all (`transition-property: none`) | none | **no — hard cut** |
| `webapp-modal` (`.modal-overlay > .modal-content`) | `animation: modal-slide-in 0.3s ease-out` | `modal-slide-in` | **yes** |
| `cc-modal` (camp/clothing) | none (`PitchGuidePanel.css:1968`) | none | **no — hard cut** |
| `wg-preview-modal` | root `opacity 0.2s`; card `transform 0.25s` | none when mounted active | **no — hard cut** |
| `signout-confirm` | inline `animation: signout-slide-up 0.25s ease` | `signout-slide-up` | **yes** |
| `gconfirm-overlay` (confirm V2) | `animation: gconfirmFadeIn 180ms` + `opening` → `open` on the next frame | `gconfirmFadeIn` | **yes** |
| `toast` | `opacity 0.3s, transform 0.35s` after a forced reflow | transition (real) | **yes** |

Four of the eight are hard cuts, and the two that matter most are among them: the **shared modal is not only the
most used, it is the one the app migrated *to*** — `globalShowSharedModal` is the target of the
`globalCloseWebAppModal` shim (`src/utils/UiRenderers.html:541-566`) and of the calendar-auth, mission-deployed
and gear-loadout openers — so the app's newest modal shell animates *less* than the legacy one it replaced.

### D71 — the dominant modal never plays its own entrance, and its exit has 20ms of slack (C5, C6) — high

*Evidence.* `globalRenderSharedModal` emits the overlay with the open state **already in the markup**:
`<div id="${id}" class="shared-modal-overlay" data-open="true" …>`
(`js/shared-modal/core.mjs:318`), and `globalShowSharedModal` appends that string and says so in its own
docblock — "Appends the overlay (with `data-open=\"true\"` immediately to skip the fade-in if re-opening within
the same tick — fade-in is the scale(0.92)→scale(1) CSS animation on .shared-modal-card)" (`:361-365`). The
"fade-in" it names is not an animation: `.shared-modal-overlay` declares `opacity: 0` with
`transition: opacity 0.3s ease` and `[data-open="true"]` overrides it to `opacity: 1`
(`src/styles/styles/_overrides.css:438-461`), and the card declares `transform: scale(0.92); opacity: 0` with a
0.3s `cubic-bezier(0.16, 1, 0.3, 1)` transition that `[data-open="true"] .shared-modal-card` overrides to
`scale(1); opacity: 1` (`:462-487`). An element inserted with its final computed value has nothing to
transition **from**, so nothing runs. Measured, in the built app:

| reading | value |
|---|---|
| `getAnimations()` on the overlay / card right after a real `globalShowSharedModal` | **0 / 0** |
| computed overlay opacity and card transform at that instant | `1` and `matrix(1, 0, 0, 1, 0, 0)` — already final |
| the controlled control: same markup inserted **closed**, then `data-open="true"` on the next frame | **1** transition on the overlay, **2** on the card (the mechanism works) |

The exit is the mirror image and is animated, but only just: `globalCloseSharedModal` flips `data-open` to
`false`, sets inline `opacity: 0` and `pointer-events: none`, and schedules removal on a **fixed 320ms timeout**
(`js/shared-modal/core.mjs:775-790`, the `setTimeout(…, 320)` at `:784`) against a declared 300ms transition — a
20ms margin. Measured removal: **333ms**. Under any stall, that timeout removes the node while the fade is still
in flight, which is a hard cut in the one case where the fade is all the user sees.

*Why it matters.* Every modal the user opens appears instantaneously at full opacity — no scale, no fade, no
motion cue that anything happened, which is exactly the reported feeling. And the app already contains the fix
twice (the toast's forced reflow at `src/utils/GlobalCore.html:1642`, the confirm dialog's `requestAnimationFrame`
flip at `src/controllers/ModalsController.html:3049-3053`), so this is not a missing capability; it is one mount
path that skipped a step. The exit's fixed 320ms is the second half of the same defect: the removal is a magic
number rather than a read of the transition it is waiting for.

### D72 — a screen change has an entrance and no exit, and the outgoing view is destroyed in the same frame (C5, C4) — high

*Evidence.* All three view mounts replace the canvas **in full** and then animate the element that now holds the
new content:

| view | replaces | animates |
|---|---|---|
| Dashboard | `canvasEl.innerHTML = localized` (`src/views/DashboardView.mjs:2345`) | `globalAnimateCanvasEnter()` (`:2349-2350`) |
| Active Trip | `canvasClear.innerHTML = ''` for every non-deployed mode (`src/views/ActiveTripView.mjs:8997-8999`), `canvas.innerHTML = AT_CANVAS_TEMPLATE` (`:9004`) | `globalAnimateCanvasEnter('fwd')` (`:9064-9065`) |
| Trip Designer | `canvasEl.innerHTML = localized` (`js/views/trip-designer/mount.mjs:166`) | `globalAnimateCanvasEnter()` (`:172-173`) |

The animation itself (`src/shell/chrome/Shell.html:213-226`) runs from `opacity: 0.2; transform: translateX(40px)
scale(0.98)` to `opacity: 1; transform: translateX(0) scale(1)` over 0.4s. Measured contract read **while the
class is present**: `animation-name td-canvas-enter-fwd`, `animation-duration 0.4s`,
`animation-timing-function cubic-bezier(0.22, 1, 0.36, 1)`, and the two keyframes carrying exactly those values.

So the sequence a user sees is: the old screen is deleted, the canvas spends 400ms at 20% opacity sliding 40px,
and there is no frame in which both screens exist. There is no cross-fade to have; the transition is
entrance-only by construction. The direction is derived from `globalShellMode.previousMode`
(`src/shell/chrome/ChromeMounts.mjs:2983-2987`), so the *direction* is well considered — it is the other half
that is missing. One more motion lands in the same frame: entering the Active Trip runs
`canvas.scrollTop = 0` **after** starting the animation (`src/views/ActiveTripView.mjs:9071`), so the new screen
scrolls to the top while it is still sliding in.

*Why it matters.* A navigation that removes the previous screen before the next one has arrived gives the user
nothing to follow — it reads as a flash, not a transition, and it is worst exactly where the app is most
expensive (a whole screen's first paint, at 20% opacity, over the backdrop). It also means the animation cannot
express a hierarchy the app already has: the designer knows whether it is going forward or back
(`previousMode`), and nothing anywhere animates the *departure*.

### D73 — the entrance animation puts `transform` on the scroll container, so every fixed descendant jumps at the end (C11, C5) — high

*Evidence.* `#shell-canvas` is the app's single scroller — `overflow: auto` with `overflow-anchor: none`
(`src/shell/chrome/Shell.html:197-207`) — and the entrance animation is applied **to that element**
(`:221-226`). A transform on an element makes it the containing block for its `position: fixed` descendants,
and `scale(0.98)` rescales all of them. Measured with a `position: fixed` probe and a 600px block inserted into
the live canvas, sampled during the animation and after it:

| reading | at rest | during the animation | after |
|---|---|---|---|
| fixed descendant's containing block | `viewport` | **`shell-canvas`** | `viewport` |
| fixed descendant's rect `(x, width)` | `0, 200` | **`109.8, 196`** | `0, 200` |
| block child's width | `600` | **`588`** | `600` |
| `#shell-canvas` computed transform | `none` | `matrix(0.98, 0, 0, 0.98, 40, 0)` | `none` |

The canvas holds **115** `position: fixed` declarations' worth of surface across `src/` (the transport pills,
map overlays, countdown bars, the in-view tooltips and menus), and any of them that is a descendant of the
canvas is re-parented to it for 400ms and then snapped back to the viewport — a visible jump of roughly the
element's own offset (110px in the measured case) at the *end* of every navigation, which is the moment the eye
is least expecting movement.

*Why it matters.* This is the mechanism behind "the transition doesn't feel smooth" that no amount of easing
tuning fixes: a transform on a full-page scroller is a layout-level side effect, and its cost is paid by
descendants that never asked to animate. Animating an inner wrapper (or a dedicated transition overlay) gives
the same entrance without changing any descendant's containing block, and it is also the only shape in which a
cross-fade for D72 becomes possible.

### D74 — the animation is ended by a 500ms timer racing a 400ms animation, and a cancel is unhandled (C5, C3) — medium

*Evidence.* `globalAnimateCanvasEnter` removes the class on `animationend` **and** on a **500ms** fallback timer
(`src/shell/chrome/ChromeMounts.mjs:3014` and `:3016-3020`), against the animation's declared 400ms
(`Shell.html:222`) — a 100ms margin. It attaches only `animationend`, with no `animationcancel` listener
(`:3014`), so the window in which the timer can fire mid-animation is unhandled by design rather than
impossible. Measured on the app's own first paint of a whole screen, where the timer won:

```
t=9.5ms   transform matrix(0.98, 0, 0, 0.98, 40, 0)   class present   animations 1   block width 588
   …unchanged, sampled every 20ms for 500ms…
t=527ms   transform none                              class removed   animations 0   block width 600
events:   []   ← no animationend, no animationcancel
```

The failed enter then hides its own failure: the class is gone, `getAnimations()` is empty, and the screen is
correct — the user sees the animation's *first* frame held for half a second and then a snap. (The rendering
starvation in this probe is the harness's — see the limitation note — but the 100ms margin is the app's, and the
frame it is racing is the most expensive frame the app ever paints.)

*Why it matters.* A cleanup timer must never be shorter than the work it is cleaning up after, and the class it
removes is the animation's only handle. The fix is structural: drive the teardown off `getAnimations()` (or a
multiple of the declared duration, with `animationcancel` handled) so the animation can only end when it has
actually ended.

### D75 — five modal shells, 29 fixed-layer families and no motion vocabulary (C4, C5) — medium

*Evidence.* The app ships **29 distinct class families that declare `position: fixed`** and carry a
modal/overlay/backdrop/sheet/dialog name (counted over `src/**/*.css` and `src/**/*.html`), each with its own
enter and its own exit:

| family | enter | exit |
|---|---|---|
| `.shared-modal-overlay` (+ `.panel`, `.fullscreen`) | transitions, **never run** (D71) | transition + fixed 320ms removal |
| `.modal-overlay > .modal-content` | `animation: modal-slide-in 0.3s ease-out` (`src/styles/styles/_overrides.css:414-432`) | `overlay.classList.add('hidden')` — instant (`src/utils/UiRenderers.html:564`) |
| `.gconfirm-overlay` | `animation: gconfirmFadeIn 180ms` + rAF flip | `overlay.remove()` — instant (`src/controllers/ModalsController.html:2997`) |
| `.cc-modal-backdrop` | **none** (`src/panels/PitchGuidePanel.css:1968`) | none |
| `wg-preview-overlay` | `opacity 0.2s` / card `transform 0.25s` | none measured |
| `signout-confirm-modal-overlay` | inline `animation: signout-slide-up 0.25s ease`, with a `<style>` block injected per open (`src/controllers/ModalsController.html:4309-4340`) | `overlay.remove()` — instant (`:4351`) |
| `.toast-notification` | transition after forced reflow — correct | class removal — correct |

Underneath them there is no vocabulary to converge on. `src/styles/styles/_tokens.css` contains **zero**
duration, delay, easing or motion tokens (the tokens are colour, radius, surface and type only), while the
composed stylesheet declares **1,492** transitions and **513** `animation:` shorthands, with the transition
durations spread over at least eight ad-hoc values — `0.15s` ×533, `0.2s` ×496, `0.3s` ×210, `0.18s` ×121,
`0.25s` ×119, `0.12s` ×62, `0.4s` ×58, `0.6s` ×34 — and **621** of them are `transition: all`, which is both
the broadest property set to animate and the one that makes a Jank-free answer impossible to reason about.

*Why it matters.* Each of these is a small independent decision (three of them defensible in isolation), and the
sum is what the user reports: the same gesture produces a slide in one place, a fade in another, and nothing at
all in a third. `AGENTS.md` §5.1 already says the same thing about colour — "do not introduce the retired flat
palette or new one-off systems" — and motion has no token file, so it has no equivalent rule. Nine durations
that nobody chose deliberately is the motion version of a one-off palette.

### D76 — the app-wide reduced-motion guarantee is one unscoped rule inside a mobile-named partial, and nothing pins it (C11, C7) — medium

*Evidence.* The only rule that disables motion across the whole app is:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.001ms !important;
    transition-duration: 0.001ms !important;
  }
}
```

at `src/styles/styles/_mobile-shell.css:95-101` — the last block of a 101-line partial whose own header reads
"**Mobile shell hardening (PR-A13)** — Additive, mobile-only rules. **Does not affect desktop layouts.**"
(`:1-6`). That sentence is now false: this is the desktop's reduced-motion floor too. It is a single point of
failure for an accessibility guarantee, in the file most likely to be read as mobile-only and dropped or scoped
by a future cleanup, and it is protected by nothing — the repo has no test for it and no gate that reads it.
Meanwhile **212** other `prefers-reduced-motion: reduce` occurrences across `src/` cover individual selectors,
which is the shape that suggests coverage while providing none if the global rule is lost.

Measured, in the built app, under `emulateMedia({ reducedMotion: 'reduce' })`: `.shared-modal-overlay`,
`.modal-content`, `.cc-modal-backdrop`, `.rail-sheet-backdrop`, `.toast` and `.edit-modal-card` each compute
`animation-duration: 1e-06s` and `transition-duration: 1e-06s`, `#shell-canvas` computes `1e-06s` for both, and the
reduced-motion media rule is present in the document's stylesheets. **The guarantee works today** — which is
exactly why it needs a test, because the failure mode is silent and total.

### D77 — 356 `@keyframes` declarations with duplicate names, and two of the duplicates disagree (C4, C7) — medium

*Evidence.* The composed stylesheet declares **356** `@keyframes` blocks, and the name space is shared globally —
the last definition of a name wins for every consumer in the document, including consumers in another partial:

| name | definitions | bodies |
|---|---|---|
| `pulse` | **2, in the same partial** — `src/styles/styles/_animations.css:165` and `:578` | `scale(1)→scale(1.1)`, `opacity 1→0.7` **vs** `scale(1)→scale(0.7)`, `opacity 1→0.4` |
| `pulse-border` | 2, in the same partial — `:16` and `:244` | the first is the 3D-card border glow; the second is an unrelated rule block's copy |
| `fadeInUp` | 2, **across two panels** — `src/panels/SkytimePanel.css:11` (8px travel) and `src/panels/LunarForecastPanel.css:8` (12px travel) | whichever partial composes last governs **both** panels |
| `spin` / `shimmer` | 8 each | benign today (identical bodies), but eight copies of one keyframe |
| `toastIn` / `msg-slide-in` | 3 each | on separate documents (auth pages, dialogs), so no live collision |

The two `pulse` bodies are not a style preference: the second wins for every `.pulse-*` consumer in the app, so
the first block's animation is dead code that looks live. The `fadeInUp` pair is the same class of defect across
files, with the added twist that the two panels are in different partials, so which one wins is a composition
order nobody states.

### D78 — the legacy step navigation animates nothing, so one user gesture has two motion languages (C5, C6) — medium

*Evidence.* There are two navigation implementations in the app. The shell canvas path animates (D72's table).
The legacy wizard path — still reachable, and the one `NavigationController.html` owns — toggles visibility with
`display: none` / `.hidden` and touches no animation at all:
`exitSection.classList.add('hidden'); exitSection.style.display = 'none'` (`src/controllers/NavigationController.html:116`),
and the four sidebar/step blocks at `:261-262` and `:459-471`. It also drives the mode
(`globalShellMode.set('dashboard')` at `:137`, `set('designing')` at `:165`, `set('deployed')` at `:221`), so a
user can reach the same screen through a path that slides and a path that jumps, with no way to tell which they
will get.

*Why it matters.* The transition is not missing everywhere; it is missing on the older half of one navigation
system, which makes it read as inconsistent rather than absent. Either the legacy path routes through the one
canvas transition or it should be explicitly out of scope, but today it is neither.

### D79 — one panel gesture runs three timings, and the scrim finishes 100ms early (C5) — low

*Evidence.* Opening the inspector sheet moves three elements, declared in one file
(`src/shell/chrome/Shell.html`):

| element | declaration |
|---|---|
| `#shell-inspector` (the grid column) | `transition: width 0.3s ease` (`:237`) |
| `.rail-sheet-panel` (the sheet) | `transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)` (`:289-320`) |
| `.rail-sheet-backdrop` (the scrim) | `transition: opacity 0.2s ease` (`:276`) |

Measured: the column's width animates `0 → 479.2 → 480` and settles at 480px, and the computed declarations are
exactly the three above. So one gesture uses two easings and two durations: the scrim reaches full opacity 100ms
before the sheet arrives, and the column edge (`ease`) and the sheet edge (`cubic-bezier(0.16, 1, 0.3, 1)`) do not
move as one object. The leave animation is the good precedent here — `backWithAnimation` waits out a 300ms slide
(`src/shell/InspectorSlot.mjs:803-813`), so the sheet *can* be animated as one thing; the enter just isn't.

*Why it matters.* It is the smallest finding in this section and the clearest demonstration of D75: with no shared
duration token, a three-element gesture acquired three answers, and each was chosen by whoever wrote that
declaration.

### The findings, their PRs and their classes

| # | Finding | Severity | Classes | PR |
|---|---|---|---|---|
| D71 | The dominant modal never plays its own entrance, and its exit has 20ms of slack | **high** | C5, C6 | PR-SEP-48 |
| D72 | A screen change has an entrance and no exit, and the outgoing view dies in the same frame | **high** | C5, C4 | PR-SEP-49 |
| D73 | The entrance animation transforms the scroll container, so fixed descendants jump | **high** | C11, C5 | PR-SEP-49 |
| D74 | The animation is ended by a 500ms timer racing a 400ms animation; cancel unhandled | medium | C5, C3 | PR-SEP-50 |
| D75 | Five modal shells, 29 fixed-layer families and no motion vocabulary | medium | C4, C5 | PR-SEP-51 |
| D76 | The reduced-motion guarantee is one unscoped rule in a mobile-named partial, unpinned | medium | C11, C7 | PR-SEP-52 |
| D77 | 356 `@keyframes` with duplicate names, two of which disagree | medium | C4, C7 | PR-SEP-53 |
| D78 | The legacy step navigation animates nothing — two motion languages for one gesture | medium | C5, C6 | PR-SEP-54 |
| D79 | One panel gesture runs three timings; the scrim finishes 100ms early | low | C5 | PR-SEP-51 |

| PR | Title | Fixes | Severity | Depends on |
|---|---|---|---|---|
| **PR-SEP-48** | The modal shell animates in, and its exit waits for the transition it declared | D71 | **high** | — |
| **PR-SEP-49** | A navigation has two halves: an exit, a cross-fade, and a transform that moves no fixed descendant | D72, D73 | **high** | — |
| **PR-SEP-50** | The entrance animation ends when the animation ends, not when a timer says so | D74 | medium | PR-SEP-49 (same function) |
| **PR-SEP-51** | One motion vocabulary, applied to the modal shells and the panel sheet | D75, D79 | medium | PR-SEP-48 |
| **PR-SEP-52** | The reduced-motion floor moves to the preamble and a styles test pins it | D76 | medium | — |
| **PR-SEP-53** | The keyframe name space is deduplicated, and a gate keeps it that way | D77 | medium | — |
| **PR-SEP-54** | The legacy step navigation routes through the one canvas transition | D78 | medium | PR-SEP-49 |

Every row is specified at **§25.48–§25.54**, and the index rows are in §17.

### Rejected candidates

| Candidate | Why it looked like a finding | Why it is not |
|---|---|---|
| `animation-timing-function` on `#shell-canvas` computes `ease`, not the declared cubic-bezier | Read as the declared easing being clobbered by another rule | **My own measurement error**: the first probe read the computed value after the class had been removed, when the property reverts to its initial value. Re-measured while the class is present, it computes `cubic-bezier(0.22, 1, 0.36, 1)` with both keyframes carrying it. Recorded so nobody re-reports it. |
| Under 4 rAF frames across a 0.4s animation | Looked like reproducible jank in the shipped app | A property of this harness (software raster of a 9 MB shell), not of the app. No finding in this section rests on frame rate; the two findings that touch timing use `getAnimations()`, `getComputedStyle` and timer timestamps. |
| `globalShowAchievementProgressionOverlay` builds its own overlay and a `fade-out` class | A fourth modal implementation | It does add `.fade-out` then removes the node after 250ms (`src/utils/AnimationEffects.html:266-268`), i.e. it animates both halves correctly for a self-closing celebration. Its problem is that `.td-ach-overlay` has no reduced-motion rule of its own — covered by D76's global rule, so it is evidence for D76, not a separate finding. |
| `globalUpdateToast` rewrites `className` without `show` (`src/utils/GlobalCore.html:1668`) | Updating a live toast would hide it | Correct reading, but the function has **zero callers** (`grep -rn "globalUpdateToast" src js` returns its definition and its `window.` assignment). Unreachable today; recorded here so the next reader does not file it as live, and a fix belongs with whichever change first calls it. |
| `#shell-canvas` sets `overflow-anchor: none` | A scroll-behaviour override that could hide layout shifts | Deliberate and documented (`Shell.html:201-207`): it stops a collapse inside a view from shifting the whole scrollport. It is the correct sibling of this section's findings, not one of them. |
| `will-change` appears nowhere in the sources | Missing compositor hints would explain a rough transition | Not a defect at this scale: the app animates few, short, transform/opacity properties, and a blanket `will-change` is the more common cause of memory pressure. The fix for D73 is a wrapper element, not a hint. |
| The toast's scrim `.toast-scrim` sets `pointer-events: none` in both states | A scrim that cannot be clicked looks broken | Deliberate — the scrim draws focus, it is not a dismiss target (the toast's own ✕ and `.toast-close` are), and `.show` is the only state change it needs. |

---

## 15. The copy, the tokens and the handoffs — one fact, two answers (cross-plugin, audited)

This section audits no plugin. It audits the three shared contracts every plugin sits on top of and none of them
owns: the **i18n dictionary** (`js/i18n-dict.mjs` plus the per-view `window.i18nDict` a view may merge into), the
**design-token vocabulary** the stylesheets consume, and the **sky-event handoff** two panels share without
knowing it. In each case the defect is the same shape as the ones §4.1 and §5.1 write gates for: **one fact with
two answers** — a key defined twice and resolved by insertion order, a token consumed whose definition does not
exist, an attribute written in two formats by two writers and parsed by two readers that each understand only
their own.

The evidence is not a reading. Four mechanical sweeps (`.freebuff/i18n-truth.cjs`,
`.freebuff/inconsistency-sweep2.cjs`, and the token scan) enumerated the whole tree; the **real** modules were then
executed in Node — `js/i18n-dict.mjs` imported,
`lookupKey` called, `window.i18nDict` rebuilt exactly as `src/views/index-shell.html:1291-1299` builds it — and the
two calendar handlers' date arithmetic was run verbatim under three timezones. The numbers below are those runs.

**It is a repair list, not a style note.** One finding (§15 D80) means the moon has lost its emoji while the sun
kept one, in both locales, because a key was inserted twice. One (§15 D81) means twenty strings are English-only
for a Spanish user, across eleven live surfaces. One (§15 D82) means 106 `var()` references cannot resolve at all.
Two (§15 D83, D84) mean the same gesture — *add this sky event to my calendar* — produces a different instant
depending on the device's timezone.

### D80 — 13 definitions per locale are silently dropped, so two values disagree and insertion order decides which one ships (C7, C4, C9) — medium

`js/i18n-dict.mjs` declares **5,286** keys in `en` and **5,286** in `es`. At runtime `Object.keys(dict.en)` is
**5,273**. The gap is not a parsing artefact: a key written twice in one object literal is legal JavaScript, the
second wins, and nothing reports it. **26 duplicate keys exist inside a single locale** (13 in `en`, 13 in `es`)
and **9 of the 26 pairs have different values** — so for those nine the shipped string is whichever insertion
happened last.

| locale | key | first definition | survives (last) |
|---|---|---|---|
| en | `panel.sky.sun` | L3511 `'Sun'` | L3616 `'☀️ Sun'` |
| en | `panel.sky.moon` | L3559 `'🌙 Moon'` | L3629 `'Moon'` |
| en | `widget.map.loadingLocation` | L2132 `'Loading location info…'` | L5839 `'Loading location info\u2026'` |
| es | `panel.sky.sun` | L9374 `'Sol'` | L9478 `'☀️ Sol'` |
| es | `panel.sky.moon` | L9421 `'🌙 Luna'` | L9491 `'Luna'` |
| es | `widget.title.lunarPhase` | L5994 `'Fase lunar'` | L8082 `'Fase Lunar'` |
| es | `dashboard.widget.lunar.stargazingGood` | L6001 `'Bueno para observar estrellas'` | L8088 `'Buena para observar estrellas'` |
| es | `dashboard.widget.lunar.stargazingBright` | L6000 `'Luz de luna intensa'` | L8089 `'Luz lunar intensa'` |
| es | `widget.map.loadingLocation` | L8037 `'…'` | L11357 `'\u2026'` |

The user-visible half is the Skytime panel's own pair: `panel.sky.sun` **gains** a `☀️` and `panel.sky.moon`
**loses** its `🌙`, in English and Spanish alike, so the panel renders `☀️ Sun` beside a bare `Moon` — an
asymmetry nobody chose. The Spanish half is worse in kind: the surviving value is sometimes the better string
(`Buena` agrees with *noche*, where `Bueno` does not) and sometimes the worse one (`Fase Lunar` breaks the
sentence case of its neighbours), which is what "decided by insertion order" looks like from the outside.

This is the failure mode the file's own header records as fixed: lines 3-16 describe "the malformed-entry +
duplicate-insertion failure mode observed in the Phase 56 PR-N2 cycle (2 duplicated comment blocks + 1
zero-indented key line …)" as cleaned up in Phase 57. The class came back, and nothing detects it: `package.json`
carries no i18n audit (the only dictionary-adjacent gate is `audit:mockup-parity:css`), so a duplicate key is
invisible until someone reads both blocks. The two escape-vs-literal pairs (`…` vs `\u2026`) also date the
duplicates to two different insertion passes.

### D81 — twenty strings exist in no dictionary, so a Spanish user reads English on eleven live surfaces (C9, C5, C8) — medium

A key is *defined* somewhere if `'key':` appears in any file; a key that is **referenced but defined nowhere** can
never resolve. Excluding dynamic prefixes (a key some real key extends — `panel.gearOptimizer.role` +
`Shelter`), **20 fixed-string keys** are in that state, and all 20 were confirmed three ways: `lookupKey(key, dict,
'es')` returns the raw key, the key is absent from the `window.i18nDict` nested shape the shell builds, and
`'key':` does not occur in the built `public/index.html` (0 of 20). The control is `panel.crew.title`, which
resolves to `Tripulación` — the lookup path itself is healthy.

| key | used at | English shown instead |
|---|---|---|
| `panel.crew.subtitle` | `src/panels/CrewPanel.mjs:717,750` | "Your trusted team for every adventure" |
| `panel.sky.elevationChart` | `src/panels/SkytimePanel.mjs:721,723` | "Sun and moon elevation chart…" |
| `panel.sky.toggleElevation` | `src/panels/SkytimePanel.mjs:725` | "Toggle chart" |
| `panel.sky.weekDark` | `src/panels/SkytimePanelRender.mjs:265` | (dark-sky week label) |
| `panel.stats.achievementsLocal` | `src/panels/AchievementsPanel.mjs:264` | "Progress available offline from this device" |
| `panel.celestial.eventMilkyWay` | `src/panels/CelestialOutlookPanel.mjs:496` | (Milky Way event name) |
| `panel.gearOptimizer.allCategories` | `src/panels/GearOptimizerPanel.mjs:2315` | (category filter label) |
| `panel.gearOptimizer.notInClosetTitle` | `src/panels/GearOptimizerPanel.mjs:4830` | "Not in your closet — suggested for this trip" |
| `panel.history.share` | `src/panels/_shared-panel.mjs:1465` | "Share" |
| `widget.pitch.loading` | `src/views/widgets/PitchFullWidget.mjs:1098` | (loading label) |
| `widget.pitch.stale.title` | `PitchFullWidget.mjs:1289`, `PitchWidget.mjs:1076` | "Pitch unavailable — trip window has passed" |
| `widget.pitch.stale.body` | `PitchFullWidget.mjs:1290`, `PitchWidget.mjs:1077` | (stale explanation) |
| `widget.weatherTimeline.stale.title` | `WeatherTimelineFullWidget.mjs:335`, `WeatherTimelineWidget.mjs:1718` | "Trip window has passed" |
| `widget.weatherTimeline.stale.body` | same two call sites | "Timeline data is from the original trip window" |
| `widget.forecast.staleTrip` | `src/views/widgets/ForecastWidget.mjs:801` | (stale-trip notice) |
| `widget.activeTrip.tabs.all` | `ActiveTripFullWidget.mjs:1026` | (all-days tab) |
| `widget.gearCategoryFull.emptyChecklist` | `GearCategoryFullWidget.mjs:292` | "No items in your checklist yet" |
| `widget.gearpack.recActive` | `src/views/widgets/GearPackCore.mjs:3144` | "Recommended · Breathable layer for the moving day" |
| `widget.gearpack.recBottom` | `src/views/widgets/GearPackCore.mjs:3163` | (bottom-layer recommendation) |
| `widget.gearpack.recShoes` | `src/views/widgets/GearPackCore.mjs:3191` | (footwear recommendation) |

What makes this a *finding* rather than a backlog item is that the failure is silent by construction. Every one of
these call sites passes an English literal as a fallback, and both resolution paths honour it: the text walker
skips a key that resolves to itself (`js/i18n-bridge.mjs:104-107`) and the nested-shape helper returns the
fallback (`js/views/trip-designer/misc-utils.mjs:201-209`). So the Spanish UI degrades to English exactly where the
string never made it into a dictionary, and nothing in the app, the tests or the gates notices. The corollary is
the latent hazard `lookupKey`'s own contract states: it returns the **raw key** when a key is absent from both
locales, so the first caller that drops its fallback renders `panel.crew.subtitle` on screen — which is why the
repair adds the keys *and* the gate (D80's PR covers both).

The distribution is itself a hint about cause: six of the twenty belong to the two widget families whose "stale
trip window" states were added late (`pitch`, `weatherTimeline`), and three are the Gear Pack's recommendation
lines — the surface §8's own parity gate mounts and compares. Gaps cluster where strings were added by a feature pass that
did not also open the dictionary.

### D82 — 106 custom properties are consumed with no definition anywhere, and the top twenty are retired palette names (C4, C2) — medium

Sweeping every `var(--x)` in `src/`, `js/` and `Utils/` and every `--x:` definition in the same tree — including
inline `style="--x:…"` and `setProperty` — leaves **106** custom properties that are used but never defined.
**Zero** of the top offenders has a `setProperty` call site, so they are not runtime-injected values that the scan
merely missed; they are dead references.

| token | uses | where the first ones are | canonical token that exists |
|---|---|---|---|
| `--border-subtle` | 62 | `src/styles/JournalWidget.css:75` (+23 in that file), widgets | `--border-strong` (`_tokens.css:30`) |
| `--text-muted` | 42 | `src/views/widgets/TripDialerWidget.mjs` (8), `PitchGuidePanel.css` (6) | `--text-tertiary` (`_tokens.css:27`) |
| `--palette-warning` | 17 | `src/shell/chrome/Footer.html` (11) | `--warning` |
| `--palette-success` | 14 | `src/panels/NetworkConfigPanel.css:75` | `--success` |
| `--card-border` | 13 | `src/panels/PitchGuidePanel.css` (14) | `--border-strong` |
| `--accent-cyan` | 12 | `src/views/ActiveTripView.html:3581`, `JournalFullWidget.mjs:1825` | `--accent` |
| `--font-heading` | 10 | `js/point-forecast.mjs:130,136`, `js/ridge-shadow.mjs:254` | `--font-display` |
| `--palette-purple` | 8 | `src/shell/chrome/Shell.html:725`, two view roots | `--accent-purple` |
| `--border-medium` | 7 | `src/views/widgets/TripDialerFullWidget.mjs` (3) | `--border-strong` |
| `--radius-full` | 6 | `src/panels/BriefingPanel.css` (3), `WidgetsPanel.html` (3) | *(no token — a pill radius)* |
| `--palette-cyan` | 6 | `src/shell/chrome/Shell.html:919`, `DashboardView.html:130` | `--accent` |
| `--surface-card` | 3 | `src/components/WidgetsPanel.html:484,564` | `--surface-2` |
| `--bg-elevated` | 3 | `src/components/PillPicker.css:86` | `--surface-2` |
| `--spacing-xs` | 4 | `src/styles/Styles.html:2446,2450` | `--space-*` |

These are the names of the **retired flat palette** §5.1 forbids adding, still consumed on live surfaces. The
consequence is mechanical and not a matter of taste: a declaration whose value contains an unresolvable `var()` is
*invalid at computed-value time* — the declaration is dropped and the property takes its inherited or initial
value. So `border: 1px solid var(--border-subtle)` renders **no border**, `color: var(--text-muted)` renders
whatever it inherits (which is why it looks right in one panel and wrong in the next), and
`background: var(--palette-warning)` renders transparent. It is shipped: the built `public/index.html` carries
**17** `var(--text-muted)`, **27** `var(--border-subtle)`, **14** `var(--palette-warning)`, **14**
`var(--card-border)` and **6** `var(--radius-full)` occurrences. None of the consumers is dead code — the list
includes `TripDialerWidget`, `NotesWidget`, `JournalFullWidget`, `NearbyTrailsWidget`, `PitchGuidePanel`,
`NetworkConfigPanel`, the shell `Footer.html` and `WidgetsPanel.html`.

### D83 — `data-event-date` is written in two formats and parsed by two readers that each understand only their own (C6, C4) — medium

`Celestial Outlook` and `Skytime` both put an event's date on a button under the **same attribute name**, and the
two panels disagree about what it contains.

| writer | value | parser |
|---|---|---|
| `CelestialOutlookPanel.mjs:956,2063,2064` | `ef.date.getTime()` → **epoch milliseconds** | `CelestialOutlookPanel.mjs:3022-3023` → `new Date(parseInt(dateTs, 10))` |
| `SkytimePanel.mjs:459,460,614,615` | `eventIso` → **`'YYYY-MM-DDThh:mm:00Z'`** | `SkytimePanel.mjs:1138` → `new Date(dateStr)`; `:1155` → `eventDate.slice(0, 10)` |

Each reader's parse of the *other* writer's value fails, and fails differently — measured, not asserted:

- `parseInt('2026-09-29T23:00:00Z', 10)` is **2026**, so Celestial's reader builds `new Date(2026)` =
  `1970-01-01T00:00:02.026Z` — the calendar entry lands in **1970**.
- `new Date('1790722800000')` is **Invalid Date**, so Skytime's reader produces `getFullYear() → NaN` and the
  Google Calendar URL becomes `dates=NaNNaNNaNTNaNNaN00Z/…`.
- `'1790722800000'.slice(0, 10)` is `'1790722800'`, so Skytime's *Plan Trip* hands the designer
  `startDateOverride: '1790722800'`.

Both handlers are registered separately (`window._openSkyGoogleCalendar`, `window._openCelestialGoogleCalendar`),
so no current click crosses the two — the defect is a **contract** defect with a demonstrated failure mode, not an
observed one, and it is reported as such. It is still worth a PR, because the attribute is the only interface
between a button and its handler, nothing names its format, and the two writers sit in the same panel registry:
the next shared consumer (a command-palette action, a draft an event pre-fills) inherits whichever shape it happens
to be handed.

### D84 — the calendar window is built from local parts stamped `Z`, and one of the two rollovers does not roll the date (C6, C3) — medium

Both handlers take a `Date`, read its **local** components (`getFullYear`, `getMonth`, `getDate`, `getHours`) and
append a literal `Z` (`SkytimePanel.mjs:1142-1148`, `CelestialOutlookPanel.mjs:3024-3038`). The value is therefore
a local wall clock *labelled* UTC, and every entry shifts by the device's offset. The two handlers then disagree
about the end of the hour: Celestial adds 3,600,000 ms to the instant (so midnight rolls the date), Skytime
computes `(getHours() + 1) % 24` on the same date (so it cannot).

Ran verbatim at a 23:00 local event, three timezones:

| TZ | Skytime's own handler | Celestial's own handler |
|---|---|---|
| `UTC` | `dates=20260929T230000Z/20260929T000000Z` — **END ≤ START** | `20260929T230000Z/20260930T000000Z` |
| `Europe/Madrid` | `20260930T010000Z/20260930T020000Z` | `20260929T230000Z/20260930T000000Z` |
| `America/Los_Angeles` | `20260929T160000Z/20260929T170000Z` | `20260929T230000Z/20260930T000000Z` |

The same event, the same app, one calendar entry at 16:00 in Los Angeles, 23:00 in UTC and **01:00 the next day**
in Madrid. In Los Angeles a noon event (`noon control`) becomes `20260929T050000Z` — a 7-hour shift, exactly the
offset. And at 23:00 **in UTC** Skytime's window inverts (`END ≤ START`), because `(23 + 1) % 24` is `0` on the
same date.

Skytime's *Plan Trip* path has a third instance of the same mixing, one step earlier: `SkytimePanel.mjs:544` builds
`todayStr` from `new Date().toISOString().slice(0, 10)` — **the UTC date** — and combines it with an hour parsed
from the panel's own **local** label (`:546-553`). West of UTC after 17:00 local, the calendar day is already
tomorrow in UTC, so a trip planned from an evening sky event starts a day late before any handler runs.

### The findings → PRs

| PR | Fixes | What it lands | Severity |
|---|---|---|---|
| **PR-SEP-55** | D80 | Duplicate keys resolved to one definition each, and an `audit:i18n-dict` gate that fails on a key defined twice inside a locale, on en/es key-set drift, and on a referenced key defined nowhere (baselined like `audit:attr-escaping`) | medium |
| **PR-SEP-56** | D81 | The twenty keys added in both locales (or their call sites re-pointed at keys that exist), with the gate from PR-SEP-55 covering them | medium |
| **PR-SEP-57** | D82 | The 106 dead token references migrated to the canonical tokens (or, where no token exists, given one), and an `audit:token-contract` gate that fails on a consumed-but-undefined custom property | medium |
| **PR-SEP-58** | D83 | One `readSkyEventDate(btn)` reader and one writer format for `data-event-date`, with the four consumers migrated | medium |
| **PR-SEP-59** | D84 | One `skyEventWindow(date)` helper producing true UTC instants, and Skytime's *Plan Trip* built from the local date | medium |

Each PR's spec is in §25 (`§25.55`–`§25.59`); the index rows are in §17. The two calendar PRs (58, 59) are
independent of each other and of the three copy/token PRs; PR-SEP-56 depends on PR-SEP-55 only because the gate
that proves it is in that change.

### Rejected candidates

- **`window.i18nDict` may be populated after the shell reads it.** `src/views/index-shell.html:1291-1299` merges
  the canonical dictionary into `window.i18nDict` **only if that object already exists** (`if (…
  window.i18nDict)`), and in the built file the merge (`public/index.html:60791`) sits *before* the two
  population sites (`:62560` DashboardView, `:73011` TripDesignerView). It is safe, and for a reason worth
  recording: the merge lives inside the `<script type="module">` opened at `src/views/index-shell.html:1247`, and a
  module script is deferred until the document is parsed, so it runs after both classic inline scripts whatever
  their order in the file. Reading source order alone predicts a broken app; the module/deferred rule is why it is
  not one.
- **`openweather_key` is read but never written.** `js/views/trip-designer/weather.mjs:492` reads it as an
  explicitly labelled `legacy` fallback beside the encrypted server-side key store (§3.4), with a test that
  removes it (`TripDesignerView.tests.js:9280`). Working as intended.
- **Four spellings of the user's location in one read** (`js/views/trip-designer/location.mjs:37-43`:
  `userlocation`, `user_location`, `userLocation`, `ul_user_location`, then the canonical
  `user_location_coords`/`_name`). A deliberate compatibility chain with its own comment, not a second owner —
  §4.3's rule is about *writes*, and this is one reader walking older names.
- **Five locale sources.** `tdGetLocale()`, `window.__tripDesignerLocale`
  (`js/views/trip-designer/misc-utils.mjs:204`), `_nearEventsConfigDetectLocale()`
  (`CelestialOutlookConfigPanel.mjs:80`) and the two per-view dictionaries give the app more than one way to answer
  "which language is this?". No disagreement between them was **demonstrated**, so it is recorded as a question
  rather than a finding (§21 item 16).
- **The `--palette-*` family as a whole.** Only the members a live surface consumes were counted; `--palette-fg`
  and `--palette-critical` appear too and are included in the 106, but the scan does not judge whether a retired
  name was *intended* to resolve (a saved user theme may define one). The gate PR-SEP-57 lands keys on
  *consumed-but-undefined*, which is falsifiable either way.
- **Per-view dictionaries as such.** `src/views/DashboardView.html:1665` and
  `src/views/TripDesignerView.html:9648` each own an inline `{ en, es }` dictionary merged onto `window.i18nDict`.
  That is the documented pattern (§5.5), and PR-SEP-55's drift check spans the merged shape rather than forbidding
  the second file.
- **The dictionary's other half: keys defined and never referenced.** The sweep can count them, but "unused key"
  and "key resolved only through a computed name" are not separable without executing every view, so the count is
  not reported as a defect.

### What a repair must not break

- **A missing key must keep falling back visibly.** Both resolution paths currently degrade to the English literal
  (or the DOM's own text) and that is the correct failure mode; a repair must not turn an absent key into an empty
  string or a hidden node.
- **`lookupKey` keeps returning the raw key** for a key absent from both locales — it is the documented
  walker convention and the `v !== key` guard depends on it (§5.5, `js/i18n-bridge.mjs:104-107`).
- **The two dictionaries keep merging**, per-view keys included: a repair adds keys and removes duplicates, and
  does not consolidate the view dictionaries into the canonical file as a side effect.
- **Token migration is a rename, not a restyle.** A token that resolves today must compute to the same colour
  after PR-SEP-57; where a dead name has no canonical equivalent (a pill radius, say) the PR decides whether to add
  a token or to inline the value, and records the measurement.
- **The calendar handlers stay separate entry points.** PR-SEP-58/59 give them a shared reader and a shared window
  builder; they do not merge the two panels' delegation or move a click handler.

---

## 16. Performance — the bytes shipped, the work at boot and the work while idle (cross-plugin, audited)

This section audits the app's **cost**, not its behaviour. Every other section asks whether a surface tells the
truth; this one asks what the user pays for it, and it is measured rather than argued: a real boot of the built app
in headless Chromium (`.freebuff/perf-boot-measure.cjs`, `e2e/harness.mjs` serving `public/`), with
`addEventListener` / `setInterval` / `requestAnimationFrame` patched **before** any app script runs, so every count
below is a count of calls the app actually made, not an estimate from source. `.freebuff/perf-boot.json` holds the
raw run.

**A note on the eleven classes.** C1–C11 are *behavioural* signatures, and a cost finding does not have one: its
signature is a number. So each finding carries its behavioural class where one applies and a **P-class** for the
cost it is:

| | Cost class | The question it answers |
|---|---|---|
| **P1** | Bytes shipped | What crosses the wire, and of it, what is dead weight? |
| **P2** | Work at boot | What is parsed, evaluated and fetched before the app is usable? |
| **P3** | Work while idle | What keeps running when the user is doing nothing? |
| **P4** | Repeated work | What is fetched, revalidated or recomputed more than once? |

**The headline.** A cold boot of the built app transfers **≈17.8 MB**: a **9.27 MB** HTML document (no compression
anywhere — the server's own measurement is `decodedBodySize == encodedBodySize`, ratio **1.0**) plus **229**
resources totalling **8,517,809** bytes, of which **186 are JavaScript modules totalling 7,678,712** bytes fetched
before the user has chosen anything. The same document compresses to **2.28 MB** with gzip -9 and **1.64 MB** with brotli -11. No
gate in `package.json` measures any of it.

### D85 — the boot document contains a syntax error that kills the gear-closet store's bridge, and the app's own fatal-error path runs on every load (C3, C4) — **blocker**

This is a correctness defect that the byte measurement found, and it is the highest-severity thing in this section.

`public/index.html:32921` contains the literal line **`default gearClosetStore;`** inside a **classic**
`<script>` block that opens at `:32787`. The source is `src/stores/gearClosetStore.mjs:135` —
`export default gearClosetStore;` — included as a classic script at `src/views/index-shell.html:590`. The shared
strip helper keeps the declaration and drops only the keyword: `out.push(line.replace(/^\s*export\s+/, ''))` at
`server/legacy/template-strip-helpers.mjs:305-312`, whose own comment says "Strip the `export ` prefix, keeping the
declaration" — correct for `export const`, a **SyntaxError** for `export default`. Measured consequences:

| | measured |
|---|---|
| browser error | `Unexpected token 'default'` at `http://…/` line 32921 (`Runtime.exceptionThrown`) |
| what dies | the whole classic block — `window.gearClosetStore` is never assigned |
| the app notices | `[globalShowErrorOverlay] globalShowSharedModal missing — error: Unexpected token 'default'` — `src/utils/GlobalCore.html:1199`'s fatal-error renderer fires at boot and only degrades to a console line because the modal helper is not loaded yet |

The consumer is real: `src/panels/GearClosetPanel.mjs:61` reads `window.gearClosetStore` and returns `null` when it
is absent, so the panel's writer takes its fallback at `:72-80` — the fallback the file's own comment scopes to
"load order only: the store is a small module loaded in the shell's module block (a panel that mounts before it
must still persist rather than silently drop the user's edit)". The store is **not** in the module block; this is
its only include, and it never runs. So the fallback is not a load-order guard, it is **the only path**, and it is
the two-keys-written-apart shape the store exists to eliminate — the file describes the symptom it guards against
("deleted all 67 items, the app confirmed it, and 53 were back on the next open", `:52-58`).

**And the syntax error is not the only reason the bridge is dead.** In the source, the bridge assignment sits
*before* the declaration it reads: `try { … window.gearClosetStore = gearClosetStore; } catch (_) { /* noop */ }`
followed by `export const gearClosetStore = { … }` (`src/stores/gearClosetStore.mjs:131-134`). `const` is in the
temporal dead zone at that point, so the assignment throws `ReferenceError` and the `catch` swallows it. Fixing the
mangled keyword would leave `window.gearClosetStore` undefined for a second, independent reason. The pipeline also
believes this class is closed: `server/build-legacy-pipeline.js:501-502` records that the local copy of the stripper
"was removed in the PR that fixed the dev-served `export default` SyntaxError" — the fix consolidated the shared
implementation and did not fix it.

### D86 — nothing in the app compresses anything, and no deployment step requires compression either (P1) — high

Measured on the app's own server (`e2e/harness.mjs` serving `public/`): the navigation's `decodedBodySize` equals
its `encodedBodySize` equals **9,272,490** — compression ratio **1.0** — and the 228 sub-resources show the same
(`transferSize ≈ decodedBodySize` throughout). The document is 72% inline `<script>` text (`2,128,735` bytes in 76
**classic** blocks) and 30% inline `<style>` text (`2,711,966` bytes in 118 blocks), which is precisely the
content gzip is good at:

| | bytes | vs raw |
|---|---|---|
| `public/index.html` raw | 9,272,490 | — |
| gzip -9 | 2,282,589 | **−75.4%** |
| brotli -11 | 1,639,096 | **−82.3%** |

`server/bootstrap/middleware.mjs` has no `compression` middleware, no `Content-Encoding` handling and no
`Cache-Control`/encoding rule that touches the document (`:124-207` are static mounts only).
`docs/runbooks/production-deploy.md:7` says static assets are "Served by Express (behind CDN/proxy in production)"
and `:13` requires a "TLS-terminating reverse proxy" — but nothing in the runbook, the config validator or the
tests requires the proxy to compress, and `:33-40`'s checklist covers Turnstile, `trust proxy`, robots and bots
instead. So on every deployment the app **depends on an unstated, unverified property of a proxy it does not
configure**, and the failure mode is invisible: the app works perfectly, 4.5× heavier.

### D87 — the entire module graph is fetched at boot, including panels that are not open and widgets that are not on screen (P1, P2) — high

186 script-initiated requests, **7,678,712 bytes decoded**, before the user has clicked anything:

| bucket | files | bytes decoded |
|---|---|---|
| `/js/widgets/*` (71 files) | 71 | 3,728,472 |
| `/js/*` (root modules) | 110 | 3,336,244 |
| `/js/panels/*` (2 files) | 2 | 582,264 |
| `/src/**` | 3 | 31,732 |

The two panel files are the clearest statement of the problem: `MapPanel.mjs` (**428,578** bytes) and
`GearOptimizerPanel.mjs` (**417,853**) are fetched at boot, and neither panel is open. The biggest single module
is `js/i18n-dict.mjs` at **759,045** bytes — a dictionary the app needs one key at a time. The boot document
already inlines **4,408,956** bytes of module text across 6 module blocks plus 2,128,735 bytes of classic script,
and then fetches another 7.7 MB of modules; measured with the DOM's own parser, the app evaluates **119 scripts and
13,161 CSS rules** (`2.71 MB` of inline stylesheets) against **1,817 DOM elements** — of which the dashboard's
widget zone is **1,053** — before anything is interactive.

The pattern is structural: there is no lazy boundary anywhere in the boot path. A panel's code is fetched whether
or not the panel can be opened, and a widget's code is fetched whether or not its card is visible — while the
`td_widget_visibility` contract (AGENTS.md §4.3) already knows which widgets are on.

### D88 — the build artifacts most likely to be re-fetched are the ones with no cache policy, and the two paths that do have one are in a different file (P4) — medium

`express.static` mounts in `server/bootstrap/middleware.mjs`:

| mount | options |
|---|---|
| `/assets` (`:124-126`), `/js` (`:127`), `/vendor` (`:169`) | **none** — no `maxAge`, no `immutable`, no `Cache-Control` |
| `/fragments` (`:202-205`), `/styles` (`:207`) | `{ maxAge: '1y', immutable: true }` |

So the 7.7 MB module graph and every font/artwork asset are served with no `Cache-Control` at all (Express adds
`ETag`/`Last-Modified`, so a repeat visit costs 186 conditional round-trips rather than 186 downloads — but the
policy is absent, not deliberate, and the filenames carry no content hash to make `immutable` safe). Note that the
two mounts that *do* have the strongest possible policy are the two whose contents change *between builds without
changing their name* — `fragments/*.html` and `public/styles/theme.css` are the artifacts `check:public-freshness` exists
to police. The policy is therefore not merely missing where it is needed; it is exactly inverted.

### D89 — the boot sequence asks the same questions several times, twice of them in the same millisecond (P4) — medium

`performance.getEntriesByType('resource')` for the first second — and the duplicate list is not only API calls: an
artwork asset is fetched twice as well (`/assets/svg/support%20robot.svg`), which is the same defect wearing a
static hat:

| endpoint | calls | when (ms after navigation start) |
|---|---|---|
| `/api/rpc` | **6** | 780, 877, 877, 877, 878, 952 |
| `/api/auth/preferences` | **5** | 717, 717, 804, 810, 908 |
| `/api/auth/check` | 2 | 565, 717 |
| `/api/health` | 2 | 593, **593** |
| `/api/auth/api-key-status` | 2 | 217, 804 |

Six RPC round-trips at boot is not automatically wrong — different surfaces legitimately ask different questions —
but four of them fire within 1 ms of each other (877, 877, 877, 878), and the two `/api/health` probes and the two
`/api/auth/preferences` calls fire in the same millisecond. Two identical requests issued with no intervening state
change cannot produce two different answers; they are duplicate work **and** four extra round-trips before first
paint on a slow connection, which is the class this repo already fixed once for the cache layer (§12's
`cached-rpc` / `api-endpoint-policy` own exactly this decision).

### D90 — the app keeps working while the user does nothing, and every keystroke runs 46 handlers (P3, C5) — medium

Boot creates **442** event listeners — `click` 262, `keydown` 61, `DOMContentLoaded` 16 — with the largest owners
being `button` (82 `click`), `document` (50 `click`), `div` (47 `click`) and **`keydown @ document` (46)**.
Every keystroke anywhere in the app therefore dispatches **46** global handlers, each of which is free to call
`preventDefault`, so the ordering of the 46 is load-bearing and unobservable.

Boot also creates **21 intervals**: three at 1000 ms, three at 8000 ms, four at 30000 ms, three at 60000 ms, and one
at 1800000 ms (`150`, `200`×2, `1000`×3, `2000`, `4000`, `5000`, `8000`×3, `15000`, `30000`×4, `60000`×3,
`1800000`). Measured over a 6-second idle window with no interaction: **33 timer callbacks fired — 5.5 per
second** — the three 1-second tickers alone accounting for 25 of them, plus 9 `requestAnimationFrame` requests.
The app's idle cost is therefore not zero and not small; it is a steady metronome that runs whether or not a
trip is active, a panel is open, or the tab is visible.

### D91 — two retired/unneeded fragments are preloaded at boot, and the stylesheet is one 13,161-rule membrane (P1, C9) — low

`src/views/index-shell.html:39-40` preloads `/fragments/all-gear-manager.html` (**202,013** bytes — it is the
seventh-largest resource of the boot, ahead of `GearPackCore.mjs`) and `/fragments/map-view.html`, both
`as="fetch"`. `/fragments/all-gear-manager.html` is the legacy All Gear Manager, which this audit already records
as a **retired surface that still ships and still warms** (§6 D5) — so the app pays bandwidth at boot for a
surface it has replaced. Separately, the CSS boundary: **119** inline stylesheets hold **13,161 rules** in
**2,711,966** bytes, plus one external `/styles/theme.css`, and because they are inline they all parse before
anything paints. §14 and §15 (D82) each found work inside this membrane (1,492 ad-hoc transitions, 106 dead custom
properties); neither measured its size, which is the reason it can only grow.

### The findings → PRs

| PR | Fixes | What it lands | Severity |
|---|---|---|---|
| **PR-SEP-60** | D85 | The stripper handles `export default`; the store's bridge moves after its declaration; a build assertion parses every inlined classic block so a dead block cannot ship | **blocker** |
| **PR-SEP-61** | D86 | Response compression in Express (brotli + gzip), a request test that asserts `Content-Encoding`, and the runbook step | high |
| **PR-SEP-62** | D87 | A lazy boundary for panels and widgets, plus a boot-budget gate that fails on growth | high |
| **PR-SEP-63** | D88 | Content-hashed build artifacts with one shared static-policy helper, and `immutable` on the paths that can carry it | medium |
| **PR-SEP-64** | D89 | One boot fetch per endpoint (single-flight), and a test that fails on a concurrent duplicate | medium |
| **PR-SEP-65** | D90 | One ticker registry and one document-level keyboard dispatcher | medium |
| **PR-SEP-66** | D91 | The retired fragment preloads removed, and the stylesheet split by surface | low |

Each PR's spec is in §25 (`§25.60`–`§25.66`); the index rows are in §17. PR-SEP-60 is independent of the rest and
should land first — it is the only one of the seven that fixes a defect a user can hit.

### Rejected candidates

- **The 9.27 MB document as such.** It is the architecture (AGENTS.md §1.2's include pipeline), the audit's own §1
  records it, and re-litigating it is out of scope for a performance pass. What is *not* architectural and is
  reported: compressing it (D86) and fetching 7.7 MB of modules on top of it (D87).
- **`emulateMedia`/software rasterisation timings.** `domInteractive` 383 ms, DOMContentLoaded 723 ms, load 780 ms,
  first-contentful-paint 852 ms, three long tasks totalling 352 ms and a 45.2 MB heap are recorded in
  `.freebuff/perf-boot.json` and **not** reported as findings: this machine software-rasterises the shell at a few
  fps (the same artefact §14's rejected list records), and FCP after `load` is the signature of a harness limit
  rather than an app property. The counts in D87 and D90 do not depend on frame rate, which is why they carry the
  section.
- **The 118 inline `<style>` blocks as an include-pipeline violation.** AGENTS.md §1.3 rules on where inline styles
  may live; that is the gas-style audit's business, not this section's. D91 reports the *cost* of the resulting
  13,161 rules and leaves the structure to §1.3.
- **`/js/i18n-dict.mjs`'s 759 KB.** The dictionary's size is real and it is the largest single module, but §15
  already owns the dictionary's correctness (D80/D81) and its size is the direct consequence of 5,273 keys × 2
  locales × a copy string each — a data decision with a translator-facing trade-off, not a defect.
- **The 1.8 MB of classic inline script as "unnecessary".** It is parse-blocking, and that is a real cost, but
  converting it is the GAS-style sunset (AGENTS.md §4.6) which has its own gate and roadmap; this section measures
  the bytes rather than proposing the migration.
- **Font preloading.** Both `Inter-Variable.woff2` (352,240 bytes) and `Sora-Variable.woff2` are preloaded with
  `type="font/woff2"` and `crossorigin`, which is the correct shape. No finding.

### What a repair must not break

- **The classic inline block that currently fails must run** once the syntax is fixed — its `window.gearClosetStore`
  bridge is load-order-sensitive by design, and the panel's fallback must stay reachable for the window where the
  store genuinely is not loaded yet (`src/panels/GearClosetPanel.mjs:68-80`).
- **A lazy boundary must not break the widget/panel contract.** `WidgetRegistry`, `InspectorSlot` and the panel
  interface (`AGENTS.md` §4.4) assume the module is present when the slot mounts; deferring a fetch is allowed only
  behind those seams, with the loading state the shell already owns.
- **Compression must not touch the API's JSON semantics** and must not compress the session-gated document in a way
  that leaks a shared-cache copy: correctness first, and `Vary` where it applies.
- **The 46 `keydown` handlers stay behaviourally ordered.** Consolidating them behind a dispatcher is allowed;
  changing which one wins for a given key is not, and any consolidation must be pinned by a test per shortcut.
- **Idle work must not become polling.** A registry that *schedules* work is the goal; a registry that runs the
  same callbacks at a lower interval is not.

---

## 17. The PR index

One series for the whole audit, PR-SEP-N, in the spec shape this document now owns (problem + user
impact · scope + non-goals · files · data and security implications · migration and back-compat ·
tests · evidence · rollback · follow-ups). §25.1 is the pattern the rest follow. The series is
ordered by dependency and severity, not by plugin, so this index reads as the worklist.

**Every row is specified in §25**, one subsection per row: PR-SEP-1 … PR-SEP-8 came from the eight
absorbed spec files (the eleven `gearManager` findings, D1–D11), and PR-SEP-9 … PR-SEP-28 were
written from the findings themselves (§25.9–§25.28). Each carries its contract, its tests, its
mutation proofs and its deployment note, and the rows below carry `→ §25.k`. PR-SEP-29 … PR-SEP-35
came from §11's bootstrap findings and are specified at §25.29–§25.35; PR-SEP-36 … PR-SEP-42 came from
§12's offline findings and are specified at §25.36–§25.42; PR-SEP-43 … PR-SEP-47 came from §13's
route-surface findings and are specified at §25.43–§25.47; PR-SEP-48 … PR-SEP-54 came from §14's
motion findings and are specified at §25.48–§25.54; PR-SEP-55 … PR-SEP-59 came from §15's copy, token
and hand-off findings and are specified at §25.55–§25.59; and PR-SEP-60 … PR-SEP-66 came from §16’s
performance findings and are specified at §25.60–§25.66.

| PR | Title | Fixes | Severity | Depends on |
|---|---|---|---|---|
| **PR-SEP-1** → §25.1 | One seam decides whether a gear name is already owned **— landed `601af251`** | D8 (C4) | medium | — |
| **PR-SEP-2** → §25.2 | A gear create or rename never overwrites an existing item **— landed `e44ca587` (create) + `e60a1269` (rename)** | D1, D3 (C6) | **blocker** ✅ | PR-SEP-1 |
| **PR-SEP-3** → §25.3 | The closet refuses to create a duplicate, and the pack's prompt stops lying — **landed `6acf4482` + `8670a471`**; D4's minting half landed as `acc3ad0b` | D1, D4 (C6) | high (D1 ✅, D4 ✅) | PR-SEP-1, PR-SEP-2 |
| **PR-SEP-4** → §25.4 | The weight-type flip persists through `setGearWeightTypeServer` **— landed `866328f0`** | D2 (C2) | high ✅ | — |
| **PR-SEP-5** → §25.5 | Offline gear add/edit is queued, and a failed write stops being announced as success — **landed `cc7e350d` + `b29b726d`** | D6, D10 (C3) | high ✅ | — |
| **PR-SEP-6** → §25.6 | The closet's gear keys go through one storage adapter | D7 (C10) | medium | — |
| **PR-SEP-7** → §25.7 | The legacy All Gear Manager is retired | D5 (C9, C5) | medium | PR-SEP-6 (relocates the live seams it orphans) |
| **PR-SEP-8** → §25.8 | The closet stops maintaining a mirror that does not exist, and merges what it is sent | D9, D11 (C9, C5) | medium | — |
| **PR-SEP-9** → §25.9 | One gear count and one dismissal store in the Trip Dialer — **D12 landed `3f3edc70`, D13 landed (one rule table, one owner)** | D12, D13 (C4, C5) | medium ✅ | — |
| **PR-SEP-10** → §25.10 | The dialer's borrowed facts are read in their owner's shape — **landed** | D14, D15 (C1, C5) | high ✅ | — |
| **PR-SEP-11** → §25.11 | One `globalShowPanel`, a rendered Smart Insights tab, one pitch scorer | D16, D17, D18 (C9, C4, C5) | high | — |
| **PR-SEP-12** → §25.12 | A rejected crew write stops being reported as saved | D19 (C3, C2) | high | — |
| **PR-SEP-13** → §25.13 | One custom activity, one writer, one store | D20, D21 (C4, C9) | medium | — |
| **PR-SEP-14** → §25.14 | The Trends surface gets a widget or goes | D22, D24 (C9) | medium | — |
| **PR-SEP-15** → §25.15 | One trip-distance accessor, one trip-count reconciliation, and the registry/fixture mirror check | D23, D25, D26 (C4, C5, C9) | medium | — |
| **PR-SEP-16** → §25.16 | One writer contract for the deployed trip draft | D28, D29, D30, D32 (C4, C1, C9, C5) | high | — |
| **PR-SEP-17** → §25.17 | The trip draft is fetched, not only pushed | D27 (C9, C4) | high | PR-SEP-16 (the read path needs the field contract first) |
| **PR-SEP-18** → §25.18 | The designer's keys join the account-boundary contract, and its global surface stops growing | D31, D33 (C10, C6, C5) | medium | PR-SEP-13 (the custom-activity store's identity) |
| **PR-SEP-19** → §25.19 | The Active Trip reads the pack through its owner, and speaks its vocabulary | D34, D37, D38 (C4, C10, C1, C9) | medium | — |
| **PR-SEP-20** → §25.20 | One label resolver and one locale reader, published for the include pipeline | D35 (C5, C4) | medium | — |
| **PR-SEP-21** → §25.21 | The two missing dictionary keys, and a check that fails on the next one | D36 (C8) | medium | — |
| **PR-SEP-22** → §25.22 | The per-trip key table | D39 (C10) | medium | PR-SEP-19 (it migrates the first of the keys the table lists) |
| **PR-SEP-23** → §25.23 | The fixture's `active` surfaces join the ownership check | D40 (C9, C4) | low | — |
| **PR-SEP-24** → §25.24 | The dashboard's front door gets one home per i18n key | D41 (C4, C5, C8) | **high** | — |
| **PR-SEP-25** → §25.25 | The gate named for the dashboard reads the dashboard | D42 (C6, C11) | medium | — |
| **PR-SEP-26** → §25.26 | The canonical widget list joins the contract | D43 (C9, C4) | medium | — |
| **PR-SEP-27** → §25.27 | The fresh-trip reset stops being three statements of one contract | D44, D45, D46 (C4, C6, C3, C5, C10) | medium | — |
| **PR-SEP-28** → §25.28 | Widget storage gets an ownership gate, and the direct readers migrate | D47 (C10, C2, C5) | medium | PR-SEP-26 (same id family; the gate has to count canonical ids) |
| **PR-SEP-29** → §25.29 | One error path, with the union of its cleanup steps | D48, D50 (C5, C4) | high | — |
| **PR-SEP-30** → §25.30 | The dev/user gate reads the canonical, fail-closed identity | D49 (C4, C3) | high | PR-SEP-29 |
| **PR-SEP-31** → §25.31 | Decide the skeleton seam — implement it or delete it | D51 (C4, C6) | medium | — |
| **PR-SEP-32** → §25.32 | The loader announces its stage and exposes the bar as a progressbar | D52 (C11) | medium | — |
| **PR-SEP-33** → §25.33 | A boot watchdog with an honest "taking longer" stage | D53 (C4) | medium | PR-SEP-32 |
| **PR-SEP-34** → §25.34 | Write down the `.hidden` class contract, and give the gate the reach | D54 (C5, C10) | medium | — |
| **PR-SEP-35** → §25.35 | Emit the boot-log legend, or delete it and pin the two copies | D55 (C6) | low | — |
| **PR-SEP-36** → §25.36 | One write queue, one owner, one pending count | D56, D57 (C5, C4, C3) | **high** | — |
| **PR-SEP-37** → §25.37 | The three resets say what they clear, and the factory reset checks its own answer | D58 (C6, C4) | medium | PR-SEP-36 |
| **PR-SEP-38** → §25.38 | The offline-support setting governs what is stored, not only what is served | D59 (C4, C6) | medium | — |
| **PR-SEP-39** → §25.39 | One offline gate, one reachability probe, and the wall stays retired | D60 (C4, C5, C6) | medium | PR-SEP-38 |
| **PR-SEP-40** → §25.40 | The blocked state gets an exit, a focus trap and a scroll lock it does not steal | D61 (C11, C4) | medium | PR-SEP-39 |
| **PR-SEP-41** → §25.41 | The offline browser proofs become a gate | D62 (C7, C8) | low | PR-SEP-38, PR-SEP-42 |
| **PR-SEP-42** → §25.42 | The tile cache gets a budget, an eviction rule and an honest size | D63 (C2, C4) | medium | PR-SEP-37 |
| **PR-SEP-43** → §25.43 | The route window is the fit window, and a capped warm is a success | D64 (C3, C2, C4) | **high** | PR-SEP-42 |
| **PR-SEP-44** → §25.44 | One contract for the three download consumers | D65 (C5, C4, C3) | **high** | PR-SEP-43 |
| **PR-SEP-45** → §25.45 | One window, one record and one basemap for a trip's map area | D66, D70 (C3, C4) | medium | PR-SEP-43 |
| **PR-SEP-46** → §25.46 | The price states what will be stored, and the delete removes what was stored | D67, D68 (C11, C10, C2) | medium | PR-SEP-44 |
| **PR-SEP-47** → §25.47 | Active Trip states its offline readiness | D69 (C4, C5) | medium | PR-SEP-45 |
| **PR-SEP-48** → §25.48 | The modal shell animates in, and its exit waits for the transition it declared | D71 (C5, C6) | **high** | — |
| **PR-SEP-49** → §25.49 | A navigation has two halves: an exit, a cross-fade, and a transform that moves no fixed descendant | D72, D73 (C5, C4, C11) | **high** | — |
| **PR-SEP-50** → §25.50 | The entrance animation ends when the animation ends, not when a timer says so | D74 (C5, C3) | medium | PR-SEP-49 (same function) |
| **PR-SEP-51** → §25.51 | One motion vocabulary, applied to the modal shells and the panel sheet | D75, D79 (C4, C5) | medium | PR-SEP-48 |
| **PR-SEP-52** → §25.52 | The reduced-motion floor moves to the preamble and a styles test pins it | D76 (C11, C7) | medium | — |
| **PR-SEP-53** → §25.53 | The keyframe name space is deduplicated, and a gate keeps it that way | D77 (C4, C7) | medium | — |
| **PR-SEP-54** → §25.54 | The legacy step navigation routes through the one canvas transition | D78 (C5, C6) | medium | PR-SEP-49 |
| **PR-SEP-55** → §25.55 | One definition per key, and a gate that says so | D80 (C7, C4, C9) | medium | — |
| **PR-SEP-56** → §25.56 | The twenty strings the dictionary never received | D81 (C9, C5, C8) | medium | PR-SEP-55 |
| **PR-SEP-57** → §25.57 | The token vocabulary has one owner, and a consumed token has a definition | D82 (C4, C2) | medium | — |
| **PR-SEP-58** → §25.58 | One reader and one format for a sky event's date | D83 (C6, C4) | medium | — |
| **PR-SEP-59** → §25.59 | A calendar window is built from instants, not from local parts stamped UTC | D84 (C6, C3) | medium | — |
| **PR-SEP-60** → §25.60 | The class document parses — and the store’s bridge lands | D85 (C3, C4) | **blocker** | — |
| **PR-SEP-61** → §25.61 | The app compresses what it serves | D86 (P1) | high | — |
| **PR-SEP-62** → §25.62 | Panels and widgets load when they are opened, and a boot budget keeps it that way | D87 (P1, P2) | high | PR-SEP-61 (baseline) |
| **PR-SEP-63** → §25.63 | One static-asset policy, and the paths that need it get it | D88 (P4) | medium | — |
| **PR-SEP-64** → §25.64 | The boot sequence asks each question once | D89 (P4) | medium | — |
| **PR-SEP-65** → §25.65 | Idle costs nothing, and one dispatcher owns the keyboard | D90 (P3, C5) | medium | — |
| **PR-SEP-66** → §25.66 | Stop preloading what the app does not use, and measure the stylesheet | D91 (P1, C9) | low | PR-SEP-62 (budget) |
| **PR-SEP-67** → §25.67 | A delete stops resurfacing — the read half, the boot drain, and the account boundary | D92, D93, D94 (C2, C3, C10) | high | — |
| **PR-SEP-68** → §25.68 | The pack's projections answer to the trip's shape, and its stand-in answers to the trip's activity | D95 (C4, C2) | medium | — |
| **PR-SEP-69** → §25.69 | The Logic Tuner's bulk delete keeps the rules the server refused to delete | D96 (C2, C3) | medium | — |
| **PR-SEP-70** → §25.70 | One shared pending-delete record, and a gate that fails when a delete path has no read half | D97 (C2, C7) | medium | PR-SEP-67, PR-SEP-69 |
| **PR-SEP-71** → §25.71 | A queued gear delete that fails repeatedly reports itself instead of vanishing | D98 (C2, C3, C7) | medium | PR-SEP-67, PR-SEP-70 |

What each PR must carry, per `AGENTS.md`:

- **A regression test, not a description.** PR-SEP-2's tests are server-level: a create with an
  owned name writes **neither** store; the refusal is case- and whitespace-insensitive; a rename
  onto an owned name leaves both stores byte-identical; a rename to a free name still works; a
  delete removes exactly one row. PR-SEP-4's are panel-level: the flip issues the RPC with the
  right pair, a rejection reverts the cache and the rendered badge, and a re-mount shows the
  server's value.
- **An anti-no-op floor.** The guarantees here ("nothing is overwritten", "the flip persisted")
  are only meaningful if the test can fail. Each suite must be mutation-proved: with the guard
  removed, the test must report. The pack series (Appendix B §24.12–§24.15) already establishes this
  pattern for this repo.
- **A deployment note.** PR-SEP-2 changes an RPC from silent success to a typed refusal, so client
  and server should ship together. A stale client renders an inline name-field error where it
  used to overwrite — degraded, not corrupting, and worth stating rather than discovering.
- **PR-SEP-8 must decide, not just delete.** `window.GearRepository` is unreachable in the browser
  (D9), so its four guarded blocks are either removed or wired to something real — and either way
  `src/shell/shell.tests.js:1460` must stop installing a double for a path users cannot reach. A
  guard that can never be true is worse than no guard, because it reads as a safety net.
- **Docs in the same change** (`AGENTS.md` §7.1): PR-SEP-2/3 amend
  **§24.14** ("who may write the closet") and reopen the hand-off spec's GP-7 row (**§24.15**),
  whose second option no longer describes anything the app can do. PR-SEP-7
  amends the legacy manifest and the gas-style/window-namespace baselines.

- **PR-SEP-10 is a two-line fix with a product decision inside it.** Both halves (D14, D15) are a
  reader asking a store for a shape its owner does not write; the code change is small. The
  decision is what "read Tips" and "earned badge" mean as vocabulary, and the tests must pin the
  *owner's* shape — `earned`/`earnedAt` from `AchievementRepository` — so the dialect cannot drift
  back. Its regression tests are: a badge cache with three `earned: true` rows produces the
  suggestion; a `td_tips_viewed` write clears it; removing the write restores it.
- **PR-SEP-11 must pick a side before it changes anything.** Two `globalShowPanel` implementations
  cannot be merged without deciding where the Active Trip's `atRoutePanelToSideInspector` routing
  and the shell's FullWidget bridge live; the safe shape is one function with both behaviours, not
  one function replacing the other. Its test is an id that only the bridge can open (`pitch`,
  `journal`) plus an AT-only inline panel (`insights`), asserted on both code paths.
- **PR-SEP-12 and `AGENTS.md` §6.2.** The offline/queue behaviour is already a stated requirement
  and the crew path has no test. Its regression test is a rejected `saveCrewMember`: the UI must not
  report success, the local value must be marked pending, and a re-mount must not show the member as
  saved. Mutation-prove it by restoring `callback(true)` — the test must report.
- **PR-SEP-14 is a decision, not a build.** `slot-trends-at` either gets a real widget or its three
  declarations (fixture, `widget-catalogue.mjs`, the two AT profile lists) are removed together.
  Leaving the declaration and rendering nothing is the one outcome the PR must forbid — and the
  registry's silent `missing` array (`WidgetRegistry.mjs:953-957`) is what let it survive, so a
  console-free warning for a missing mount function belongs in the same change.
- **PR-SEP-15 carries the only cross-plugin refactor in the stage.** One accessor
  (`tripDistanceKm(trip)`) and one reconciliation (in `UserStatsRepository`) touch six files, so it
  should land as a behaviour-preserving extraction first (accessor, with the surfaces still reading
  their own orders) and a rule change second. The accessor is the coordinate-pair gate's shape:
  `AGENTS.md` §4.1's argument applies verbatim, and the anti-no-op floor is that a sweep finding zero
  copies fails.

- **PR-SEP-16 is a contract, not a patch.** The draft's field list is the deliverable: one place states
  which keys exist, who writes each, and what a non-owner write means. Its regression tests are
  round-trips, not string assertions — set the departure time from the dialer, run a designer save,
  assert the field is still there; add an item to Current Trip and assert the trip's gear list agrees
  (or that the action is gone). The anti-no-op floor is the `startTime` case: `TripDesignerView.tests.js`
  currently has zero occurrences of the field, so the test must fail on the unfixed tree.
- **PR-SEP-17 chooses a source of truth, and that is the whole PR.** Fetching `getTripDraft` on mount is
  cheap; deciding what happens when the server copy is older than the local one (and when the user is
  signed out, where the local draft is currently the only draft) is the design. It must not regress the
  fresh-start behaviour `tdSaveDraft`'s no-op implements, and it must keep the offline path working
  from `AppCache` when the fetch cannot happen.
- **PR-SEP-18 is a per-key decision with a count.** The 13 unwiped keys have to be split into
  *preferences* (wipe at the boundary, like the widget-layout keys) and *setup state* (keep), and the
  split belongs in the storage registry's comments, not in a sweep. Its test is the boundary itself:
  seed every designer key, run `resetOwned()`, assert the classified ones are gone and the kept ones
  survive — the same shape `js/trip-dialed-storage.tests.js` already uses.
- **All three touch files other plugins own** (the dialer, the closet, the widgets). The rule from
  `AGENTS.md` §2 applies: change the *writer contract* first, migrate callers second, and do not
  combine the two in one PR where a caller has a test that pins its own behaviour.

- **PR-SEP-19 is a migration with a named blocker, not a design.** The AT already calls the owner's
  `clearTripScoped()` eight lines below the raw writes it needs to replace, so the work is publishing
  the same bridge in the AT suite's sandbox (the pattern is in `TripDialerWidget.tests.js`) — the
  in-file note says which assertion fails without it. Its anti-no-op floor is that assertion: the AT
  suite must fail on a sandbox without the bridge, not skip. The vocabulary half (D37) is a deletion:
  one predicate, the one `GearPackRender` already uses, and the count it feeds is the number the hero
  chip and the pre-deploy tool chip both render.
- **PR-SEP-20's deliverable is the gate, not the three deletions.** Deleting `_atT`/`atGetLocale`
  from one file leaves 56 readers; the PR is only complete when the family is countable and shrinking,
  which is `audit:coordinate-pair-ownership`'s shape (`AGENTS.md` §4.1) — a per-file baseline, a
  fail-on-growth rule and an anti-no-op floor. The floor matters here more than usual: a sweep for
  "files reading the locale" that finds none is the failure mode, because the canonical reader reads
  the same key.
- **PR-SEP-21 should land the mechanical check with the two keys.** Adding `widget.notes.openFull` and
  `widget.activeTrip.tabs.all` fixes two strings; the sweep that found them (every `data-i18n*`
  attribute plus every keyed call against `js/i18n-dict.mjs`) is what stops the third. It is cheap
  because the dictionary is a single 758 KB module with quoted flat keys, and the misses are exactly
  the calls that pass an English fallback — the population a reviewer cannot see.
- **PR-SEP-22 is a table plus a test, and the table has an exception to model.** `keepConfirmState`
  spares the confirm-state key when finishing, and two history keys are deliberately absent; a table
  that states "these are the trip's keys" without those two rules would be wrong on the first read.
  The test's floor is the `_reviewed` marker: it is in the seed and not in the list today, so the
  test must fail before the fix.
- **PR-SEP-23 may delete the mechanism instead of enforcing it.** `atRef` has no reader and
  `dataPanelName` is checked by nothing — if the arrays are documentation, saying so in the fixture's
  comment and dropping the fields is as good an outcome as validating them. What is not acceptable is
  the current state: a declared contract that no tool reads and one of whose ten values is already
  wrong.
- **PR-SEP-24 has to choose a home and say which text survives.** The choice is not cosmetic: 37 keys
  have two texts, and the five inspected are all on the front door (the hero sub-line, the resume CTA
  label, the new-user chip, the gear-closet CTA, the stats weight label). The deliverable is one home
  per key plus the check that fails on the next duplicate — `scripts/audit-i18n-dict-parse.mjs`
  already exists and is wired to the pre-commit hook, so a duplicate-key rule added there runs for
  whoever commits and for no gate.
- **PR-SEP-25 extends a gate; it must not replace it.** `scripts/audit-dashboard-ux.mjs`'s three
  chrome checks have one test file (208 lines) and remain the shell's only automated a11y guard. The
  dashboard's own scan is added beside them, and the size row (two confirmed hosts: 14,415 and 3,579
  lines) is a counted row rather than a comment in the decomposition plan.
- **PR-SEP-26's floor is the mutation.** With the two retired ids restored, the derived check must
  report; the hand-written pair that exists today (`ids.tests.js:318-341`) passes on the current
  list, which is why a derived test is the deliverable rather than a third `absent()` line.
- **PR-SEP-27 is three deletions of copies, and each needs its own floor.** The inline key literal
  must be gone (the suite asserts its absence, not merely its correctness); the bare
  `JOURNAL_SECTIONS_CONFIG` read must fall back instead of throwing; and the injected-list test
  becomes a test that reads the **owner's** list, so a re-introduced copy fails.
- **PR-SEP-28 needs the gear pattern's floor, not just its shape.** `audit:gear-storage-ownership`
  fails on *new* non-owner access; the widget equivalent must also fail when it finds nothing at all,
  because the owner's own readers use the same key names and a sweep that silently stops matching
  looks identical to a clean tree.

---

## 18. Reconciliation notes

Recorded here so a later reader does not have to re-derive them, and so the documents that
disagree can be fixed deliberately.

1. **25 plugins, not 26.** `fixtures/plugin-surfaces.json5` declares 25 entries (both the
   top-level `id:` count and the `^  {` object count are 25). `docs/app-feature-handbook.md` §3
   says "26 plugin/system entries". The fixture is the authority: `audit:widget-plugins` reads it,
   and `window.globalIsPluginEnabled()` **fails closed** for an id that is not in it — so
   inflating the count by one is not a typo that can be ignored, it is a claim about a plugin
   that cannot be enabled. **Action: correct the handbook to 25.**
2. **The font-contract debt is 99 declarations across 36 files, not 110 across 47.** Summed from
   the baseline's own `files` map (§5.2). **Action: do not re-quote the old figure.**
3. **The gear deep-dive is §23 and §24 of this document** (absorbed 2026-09-29 — see §22 and item
   10 below), and §6 here deliberately does not restate it. Where §6 and those appendices both
   describe a contract, they must agree; PR-SEP-2/3 update both.
4. **The handbook's §3 "Suggestions" are not findings.** They describe behaviour that does not
   exist yet. This document records only defects; a suggestion graduates by becoming a PR in a
   roadmap, not by being copied here.
5. **The C10 gear-storage block is 19 files, not 16, and it is not one plugin's.** §5.2 attributes
   "all 16 files of the storage baseline" to `gearManager`; the baseline's own `files` map holds
   **19** files and **26** key accesses (`scripts/gear-storage-ownership-baseline.json`). At least
   three of the 19 belong to `tripDialer` (`src/views/widgets/TripDialerWidget.mjs`,
   `TripDialerFullWidget.mjs`, `src/components/TripDialerCompanionCard.mjs` — the three whose keys
   are `td_gear_checklist`), and others belong to `pitch` (`PitchGuidePanel.mjs`), `system`-adjacent
   chrome (`RailMounts.mjs`, `BriefingPanel.mjs`, `ActiveTripView.mjs`) and the gear family. The
   correct statement is that the block is *cross-plugin read debt* whose **keys** have one owner;
   §20.2's per-owner rule already says why the number must come from the baseline rather than from
   a gate's summary line. **Action: do not quote 16.** Stage 2 checked its three `tripDialer` entries
   and found the real defects behind them (D14, D15) — a missing writer and a wrong field dialect,
   not a raw-access count.
6. **Stage 2's seed table was optimistic twice, and both are worth remembering.** The seed for
   `tripDialer` named "38 raw storage accesses" and produced two findings that are not about access
   counts at all (D14, D15); the seed for `history` named three files with coordinate-pair copies
   and produced one accessor family of 16 sites across six files (D26). A seed is a place to look,
   never a finding — which is the rule §7.9 already states and stage 2 has now demonstrated.
7. **The dashboard's two dictionaries are not an i18n violation — the *duplication* is.**
   `AGENTS.md` §5.5 sanctions inline flat-key dicts, and this one is 699 entries in `{ en, es }`
   shape while the catalog is flat. Both shapes are legal in the app as written (the merge is onto
   one object); what is not legal is 161 keys living in both with 37 disagreeing. **Action: do not
   "fix" this by deleting the inline block** — 393 keys exist only there, and none is missing from
   both homes today.
8. **`audit:dashboard-ux`'s name outlives its subject, and so does `audit:god-files`'s.** The first
   has scanned shell chrome since 2026-07-24 (its own header says why); the second exits 0 by design
   and cannot see `src/`. **Action: quote the gate, not its name** — "the dashboard audit passes" is
   not a statement about the dashboard, and neither gate is a size gate for this host.
9. **Three §6 citations were stale, and were corrected while writing the PR-SEP-1…8 specs.**
   `handleSuccess`'s toast is at `GearEditDialog.html:3963` (the toast line itself is `:3975`),
   not `:3941`; `_gpOwnedTwinOf` is at `GearPackWidget.mjs:1837`, not `:3976`; and
   `globalDetectGearDuplicates` is at `gearValidator.js:96`, not `:87`. The lesson is the one §2
   already states and this audit keeps re-learning: a line number written while reading is a
   candidate, and only a re-read on the day of publishing makes it evidence. D7 was corrected in
   the same pass — the closet-cache surface is five writers and eight readers across five plugins,
   and the key is already in `USER_OWNED_KEYS` — a correction that came from the spec being written
   against the code rather than against this section.
10. **Four documents became one, and the split they enforced became a numbering rule.**
    `docs/gear-surface-inventory.md` → **§23**, `docs/gear-checklist-pack-consistency-audit.md` →
    **§24**, `docs/pr-sep-1..8.md` → **§25** (2026-09-29, §22). The absorbed documents' own section
    numbers survive with the appendix prefix — the consistency audit's `§14` is `§24.14` — and every
    cross-reference between them was rewritten, including the ones that had gone **stale or dead**:
    the audit's own `§14` was cited as the reconciliation note for the GP-7 reopen (§25.3, §21 item 9 —
    the reconciliation notes are §18 and the follow-up is §21), the spec-format citation pointed at
    nine `docs/pr-gp-*.md` files its own §24.12 records as **deleted**, and one spec cited a
    `pr-gp-7.md` that no longer exists. **Action: no document may cite a `pr-gp-*` path again** — the
    series is code plus §24.11–§24.15. Every absorbed path became a pointer stub so the inbound links
    from `docs/widget-session-isolation-audit-2026-09.md` and the gear docs' own readers keep
    resolving; item 17 keeps only the two stubs anything still links to.
11. **Writing §25.9–§25.28 against the findings changed two index rows and surfaced one dependency
    worth stating.** PR-SEP-17 is written as depending on PR-SEP-16, PR-SEP-22 on PR-SEP-19 and
    PR-SEP-28 on PR-SEP-26 — all three already stated in §17 — and **PR-SEP-18 gains one**: the
    account-boundary classification of `td_custom_activity` cannot be decided before PR-SEP-13 has
    settled what that key is (D20 writes it in two shapes under three names, and the designer's JSON
    is the one the boundary must clear). The row is updated. The other correction is cosmetic: §17's
    index called the series `docs/pr-sep-N.md` files after the eight absorbed ones became stubs, and
    the rows now point at §25 subsections instead of paths. What the specs did **not** change is any
    finding: every `Fixes` line names the finding it came from, and where a spec had to choose between
    two readings of a finding it says so in the spec (PR-SEP-13's canonical store, PR-SEP-17's source
    of truth)    rather than editing the finding. The absorbed eight referred to their siblings by the old *file*
    names (`` `pr-sep-1` ``) in their `Series` sections; those paths were deleted on 2026-09-29 (item 16),
    so they read `PR-SEP-1` like the rest of the document.
12. **Six cross-plugin audits were inserted into the body on 2026-09-29 — §11 (bootstrap), §12
    (offline), §13 (the route surfaces and the offline cache), §14 (motion), §15 (the copy, the
    tokens and the handoffs) and §16 (performance) — so the back matter moved down six times.** The
    body’s plugin sections end at §10; §11–§16 belong to no fixture entry, which is why none has a
    ledger row. Sections 17–21 are the PR index, the reconciliation notes, the re-run procedure, the
    evidence log and the open questions — the old 11–15 — and the appendices are §23–§25, with §22
    holding the Part II preface. Every internal `§` reference was rewritten in the same pass as each
    insert, with one class of exception the mechanical pass cannot see: a number that is **quoted**
    rather than used. The absorbed documents' own section numbers survive prefixed, so `§15` of the
    consistency audit reads §24.14 and `§11` of the inventory reads §23.11; the engine’s `§16` names
    a different document entirely. Those are protected by hand (item 15). The head's finding and PR
    counts were recomputed from the ledger rather than incremented by hand: the body’s tables carried
    D1–D55 before the §11 insert, and D1–D63, D1–D70, D1–D79, D1–D84 and D1–D91 after the five that
    followed; §17's index carries 66 rows, and each insert appends its own specs to the appendix rather
    than leaving promises in the index (`§25.29`–`§25.35`, `§25.36`–`§25.42`, `§25.43`–`§25.47`,
    `§25.48`–`§25.54`, `§25.55`–`§25.59`, then `§25.60`–`§25.66`). One citation nearly went wrong in the
    first pass and is worth recording: a blanket renumber turns the engine's `§16` into `§17`, which
    would have silently retargeted three gear-engine citations at this document's preface.
13. **The shift's outside pointers were fixed in the same pass, and they are the reason the pointer stubs
    exist at all.** The two remaining stubs (§23 and §24) and the eight now-deleted `docs/pr-sep-*.md`
    paths pointed at §21/§22/§23 and their subsections; every live one is rewritten to §22/§23/§24 with
    its subsection numbers, so an inbound link lands where it says (the two gear stubs now read §23 and
    §24, with `§23.11` and `§24.14`/`§24.15` inside them). `docs/app-feature-handbook.md`'s 25-vs-26
    sentence pointed at §9 — wrong before this change and wronger after it, since the reconciliation it
    means is item 1 of §18 — and is corrected to §18 in the same pass.

14. **The §12 insert found seven numbers the §11 insert had shifted one too far, in five places, and one
    class of ref the shift cannot reach at all.** The over-shifts were all one shape — a number quoted as
    *the other document's* number: the inventory's provenance note called its own former `§11` a `§12`;
    appendix B's called the engine's `§16` a `§17`; the Part II preface's numbering rule did that same
    thing and also had the inventory's `§11` as a `§12` and the consistency audit's `§14` as a `§15`;
    that preface's provenance table called the consistency audit's `§15` a `§16`; and item 10 above had
    its `§14` as a `§17` as well. All seven are corrected, and the rule every later insert carries is
    that **a quoted number is protected by hand, never by the regex** — the regex can only tell that a
    `§16` follows the word "engine" on the same line, and two of these keep that word on the next line.
    The unreachable class is the bare subsection ref: the appendix C provenance's `(19.1–19.8)` and
    `(19.3–19.7 and 19.19)` carry no `§` and were never a candidate for either pass.

15. **The §13 insert added a third class to the same rule: a quoted number inside a table cell, and the
    appendix C provenance's bare refs, which had been left one generation behind.** Every quoted number
    was protected again by hand (the consistency audit's own `§14`/`§15` in item 10 and item 14, the
    inventory's `§11` in both provenances, the engine's `§16` in four places, and the historical
    "(§0–§19) did not move" in appendix A's provenance, which records where the body ended when the
    absorption happened and must never move again). The bare refs are the other half: appendix C's
    provenance carried the pre-§12 bare refs — the spec range and the shape range in parentheses — so
    they read 23.x where the appendix is §25 now. The lesson for each insert is that a bare number has
    no owner at all: it is invisible to the regex AND to any pass that only looks for `§`, so it drifts
    by exactly one appendix per insert. **The §14 insert added a fourth class: a papering-over skill.**
    Every number this pass had to re-pin was in prose that *describes the numbering scheme itself*, so
    the fix each time was to rewrite the paragraph wholesale rather than to patch a token — the four
    places this pass rewrote are items 10, 12, 13 and this one, plus the Part II preface and both
    appendix provenances.

16. **The eight `docs/pr-sep-*.md` stubs were deleted, because a stub is only worth keeping while
    something outside this document links to it.** The absorption pass kept all ten absorbed paths as
    pointer stubs so inbound links would keep resolving, and for the two gear documents that was the
    right call: `docs/widget-session-isolation-audit-2026-09.md:7` names the consistency audit, which
    in turn points at the inventory. The eight spec files had no such reader — a repo-wide grep for
    `pr-sep` across `docs/`, `src/`, `js/`, `scripts/`, `fixtures/` and `package.json` found this
    document and the stubs themselves and nothing else, and no gate enumerates `docs/*.md` — so they
    were eight files whose entire content was a sentence saying their content had moved. They are
    deleted as of 2026-09-29 and §25 is their only home (their text was copied to
    `.freebuff/pr-sep-stubs-before-delete/` first, which is scratch and not part of the repository).
    The rule the next absorption should carry is the one the two gear stubs already follow: **keep a
    stub only for a live inbound link, and delete it the moment the last one goes.**

17. **The §14 insert (motion) is the fourth body insert, and it moved 496 references.** It is the first
    insert whose subject is not a plugin family at all: the section audits the shell's own transitions
    — the canvas entrance, the modal shell, the panel sheet and the reduced-motion floor — and its
    evidence is a set of browser probes rather than greps, which is why §20 records them as commands
    rather than as file reads. Two things are worth carrying forward. First, the probes measured the
    *built* app (`e2e/harness.mjs` serving `public/`), so the section can cite measured values
    (`getAnimations()` returning zero for the shared modal, a fixed descendant's containing block
    changing to `shell-canvas` and back) that no reading of the source would have produced. Second, the
    same probes produced two readings that were **wrong about the app and right about the harness** — a
    computed `animation-timing-function` read after the class had been removed, and a frame rate of
    ~3.5fps from software rasterisation — and both are recorded in §14's rejected list rather than
    reported, because a probe's own artefacts are the easiest findings to ship by accident.

18. **The §15 insert (the copy, the tokens and the handoffs) is the fifth body insert, and it is the
    first whose evidence is *execution* rather than reading.** Its five findings were produced by
    running the app's own modules: `js/i18n-dict.mjs` imported so the check sees what JavaScript sees
    (5,286 declared keys per locale, 5,273 at runtime), `lookupKey` called against the real dictionary
    and the shell's own `window.i18nDict` shape rebuilt from `src/views/index-shell.html:1291-1299`,
    and the two calendar handlers' date arithmetic re-run under `TZ=UTC`, `TZ=Europe/Madrid` and
    `TZ=America/Los_Angeles`. That is why the section can state a failure mode it did not observe in
    the app — the cross-panel `data-event-date` parse — as a contract defect with a measured
    consequence (1970, `Invalid Date`, a 10-digit `startDateOverride`), and can report the same gesture
    landing at 16:00, 23:00 and 01:00 next day in three timezones. Two of the pass's own sweeps were
    wrong before they were right (a capture group that read the last character of every key, and a
    definition regex that could not see an inline `style="--x:…"`), and both were corrected before any
    number reached this document — recorded here because a sweep's own bug is the easiest finding to
    ship by accident, which item 17 already says about the motion probes.

19. **The §16 insert (performance) is the sixth body insert, and it is the first whose findings are
    all numbers rather than behaviours.** Every count in it comes from one instrumented boot of the
    built app (`.freebuff/perf-boot-measure.cjs`, which patches `addEventListener`, `setInterval` and
    `requestAnimationFrame` before any app script runs), and the raw run is kept at
    `.freebuff/perf-boot.json`. Two consequences are worth carrying forward. First, the section needed
    a **cost vocabulary** the eleven behavioural classes do not provide — P1 bytes, P2 boot work,
    P3 idle work, P4 repeated work — and it says so rather than stretching C-codes to cover a byte
    count; each finding still records the behavioural class where one applies. Second, the byte
    measurement found a **correctness** defect the behavioural passes had not: the built document
    shipped `default gearClosetStore;` (an `export default` stripped to a bare statement by
    `server/legacy/template-strip-helpers.mjs:305-312`), which is a SyntaxError that kills the whole
    classic block, leaves `window.gearClosetStore` unassigned, and makes the app run its own
    fatal-error path on every load. A performance pass that only measured would have shipped that as
    a footnote; it is finding D85 instead. (Both halves of D85 are now closed — see item 20.)

20. **D85 is closed, and the half that survived was the second one.** The `export default`
    mangling is gone from the pipeline (the served `public/index.html` no longer contains
    `default gearClosetStore;`, and `server/legacy/template-strip-helpers.mjs` handles both
    default-export shapes), which is the half D85 named first. The half that kept the store
    unreachable was **independent of the build** and is the one PR-SEP-60 specified as its second
    item: the bridge assigned `window.gearClosetStore` one statement *above* the `export const` it
    reads (`src/stores/gearClosetStore.mjs`), so the assignment threw inside the temporal dead zone
    and the `catch (_)` swallowed it — in source, in the dev path, and in every build. Consequence
    while it was live: `GearClosetPanel._closetStore()` answered `null`, every closet mutation took
    the raw per-site fallback, and `mutationToken()` — the guard that discards a fetch overtaken by
    a delete — was never even consulted. **Fixed** by moving the assignment below the declaration;
    measured on the served app with `.freebuff/probe-store-bridge.cjs`: the global is undefined
    before the move and an object after it, with all eight seams (`read`/`write`/`mutationToken`/
    `isTokenCurrent` + the four tombstone seams) present and the epoch moving on both an add and a
    clear. The live assertion PR-SEP-60 asked for now exists as a **suite**, not a one-off:
    `src/stores/gearClosetStore.tombstones.tests.js` loads the store into a sandbox and reads the
    API off `window.gearClosetStore`, so moving the bridge back above the declaration fails 40+
    assertions instead of shipping.

21. **The gear closet has a third persisted key, and it is not part of the pair.**
    `td_gear_closet_tombstones` — owner `src/stores/gearClosetStore.mjs` (the one place that holds
    the key, the shape and the TTL prune), shape `{ [normalizedName]: epochMs }`, keys supplied by
    the caller through the closet's own canonical normalizer (`_normItemName` →
    `GearNameKey.normGearName`) because a second normalizer in the record's own module is exactly
    how two readers of one record start disagreeing. It is deliberately NOT folded into
    `td_gear_closet` / `trip_dialed_master_gear_cache`: those two ARE the closet and must stay
    byte-identical to each other (the 67→53 incident), while this is a record ABOUT the closet —
    mixing them would make an empty closet and an unreadable one indistinguishable. Lifecycle, all
    three ends of it: (a) the server confirms the row is gone, (b) the name is written back into the
    local closet by any writer at all, (c) it ages past 7 days. (b) is what makes a missed clear
    site harmless rather than an item the user can never see again, and (c) bounds a delete the
    queue drops after three failed attempts. **Removal plan:** listed in both account-boundary wipe
    lists (`js/trip-dialed-storage.mjs` `USER_OWNED_KEYS`, `src/auth/Login.html`
    `LOGIN_RESET_OWNED_KEYS`) — a leftover tombstone would filter a name out of the NEXT account's
    first fetch. Why it exists: the user report that opened this work — *"we delete items locally
    but not on the server? … I restart, the app fetches again and I see a few remaining items"* —
    was a delete that had not LANDED yet, so the fetch still carried the rows. The queue is the
    DELIVERY record (`OfflineQueueService`); this is the READ record, written with the local prune
    and cleared on the same answer the queue clears its intent on. Evidence:
    `src/panels/GearClosetPanel.delete-tombstones.tests.js` (runtime filter + wiring order),
    `e2e/gear-delete-pending.spec.mjs` (the held-RPC journey: the server still holds all 12 rows, the
    reload paints 0, then the queued delete lands and every tombstone clears — **12 repainted with
    the filter disabled, 0 with it in place**), and the epoch bump the store now does on a tombstone
    change, so a fetch in flight when a delete is confirmed is discarded rather than applied.

22. **The bulk-delete sweep across the other surfaces (D92) — three of them painted a delete back.** The
    closet's report ("we delete items locally but not on the server … I restart and I see a few remaining
    items") is not a gear bug; it is what a delete looks like when the LOCAL prune and the SERVER row are
    allowed to disagree. Every other bulk-delete surface was asked the same question — what does the next
    fetch/merge do with the row the user just threw away? — and the answer is per-surface, because each
    one's read path is different:

    | surface | delete path | what the next read did | verdict |
    |---|---|---|---|
    | Discovery (`src/panels/DiscoveryPanel.mjs`) | `_bulkDelete` prunes `td_discovery_places` (local-only BY DESIGN — no server row stores a discovery place) | `fetchNearbyLocations` answers with the same landmarks, and `_mergeLandmarks`' contract is "adds only NEW spots": the deleted spot is absent locally, reads as new, and refresh/search re-added it under a fresh `disc-<ts>` id | **fixed** — `td_discovery_dismissed`, keyed by the merge's OWN dedupe cell (`lat.toFixed(3) + ',' + lon.toFixed(3)`), written in the same block as the prune, consulted before the add (`_dismissPlaces` / `dismissed[approxKey]`). Deliberately never cleared by a later fetch (there is no server row to confirm) and kept across "Clear all" — emptying the feed is not an undo of the spots the user threw away |
    | Favourites (`src/panels/FavouritesPanel.mjs`) | `_deletePlacesBatch` prunes + persists, then one `deleteFavouritePlace` per id; a rejection becomes `{type:'delete'}` in `td_fav_pending_sync` | `_loadPlaces` applied the cloud answer unfiltered — and the cloud still has the row until the delete lands — so the next mount/refresh painted it back, with only the earlier warning toast to explain it | **fixed** — `_withoutPendingDeletes(members)` in `_loadPlaces`, released by the same success that clears the queue entry; the queue is also attempted once per page load (`_retrySync(true)`, `_bootDrained`) because `online` was its ONLY trigger and a failure that happened while online had no event to wait for |
    | Saved Locations dialog (`src/views/DialogSavedLocation.html`, legacy but live) | `_doBulkDelete` prunes `state.items` and calls `_saveToStorage` BEFORE the requests go out; the failure branch only toasted | its own comment promised "Failed deletes are re-inserted at the top of the list with a toast" — the code never did, so the loss was local and persisted, and the row returned only when some later refetch happened to run | **fixed** — the pre-prune rows are snapshotted (`removedItems`) and the failed ones are restored, re-saved and re-rendered, in the completion branch |

    **Recorded, deliberately not changed in this pass.** The legacy All Gear Manager bulk bar
    (`src/components/gearClosetDialogs.mjs:496 globalBulkAction`) ignores the handler's per-name `missing` /
    computed `persisted` answer and removes every checked row on resolve, so a partial delete looks complete
    until the next fetch — that surface is retired and already carries a removal question (§16 D91, §6 D5), so
    its fix belongs to that decision and not to a sweep. The Logic Tuner's `globalBulkDeleteRules`
    (`src/components/logicTuner/logicTuner.html`) removed rows and wrote `__deleted` overrides for ALL selected
    rules even when a `deleteLogicRule` RPC failed — **fixed by PR-SEP-69 / item 26** (D96), which is also where
    the second owner in that path lives (`globalSoftDeleteBulk` removes rows from the checkboxes it is handed).
    `src/controllers/ModalsController.html`'s legacy `clp-fav` table is
    correct as written — it removes only the rows whose RPC answered truthy (it writes through the
    favourite-places repository, which now targets the canonical `favourite_places` store — the
    `favorite_places` twin was consolidated and its rows merged in by
    `scripts/migrate-favourite-places.mjs`, then the collection itself was dropped by that script's
    `--drop-legacy` contract step (which re-runs the verify pass and refuses while any legacy row lacks a
    canonical twin). Nothing in the tree names it now — no index, no account-deletion/export entry — and the
    runbook's favourable-places section records the deploy order and the post-drop rollback
    (`docs/runbooks/database-migrations.md`). `server/server.js:2850`'s
    `deleteMany` sits inside an `if (false)` retired branch — there is no live path there.

    **Evidence.** `src/panels/DiscoveryPanel.dismissed.tests.js` (7 tests — the real `_mergeLandmarks`
    extracted and executed; the mutation run with the filter line removed re-adds the deleted spot),
    `src/panels/FavouritesPanel.pending-sync.tests.js` (7 — the real filter; its mutant paints the row back;
    wiring + both wipe lists), `src/views/DialogSavedLocation.bulk-delete.tests.js` (4 — the real method body
    called with a rejecting `api.rpc`; its mutant keeps the loss), `js/trip-dialed-storage.tests.js` and
    `src/auth/Login.tests.js` (the three keys seeded and asserted wiped), and
    `e2e/favourites-delete-pending.spec.mjs` (the real browser: a forced delete failure → the reload paints 2
    of 3 while the harness still holds 3 → deletes allowed again → the boot drain lands the queued delete and
    the server drops to 2 → a final reload is clean).

    **Consolidated (PR-SEP-70 / item 27, D97).** The two keyed records this item fixed — the closet's
    tombstones and Discovery's dismissals — were the SAME record implemented twice. Both now build through
    `src/stores/pendingDeletes.mjs`, and the class is enforced from here on by `npm run audit:pending-deletes`,
    which refuses a delete path that cannot name its read half.

23. **The Favourites panel's own renderer was dead, and the sweep's probe is what found it (D93).** Mounting
    the real panel against the built app produced `pageerror: syncStatus is not defined` and an eternal
    loading skeleton. `_buildGridListHtml` rendered `_esc(syncStatus)` from a variable declared only in
    `_buildHtml` — and `_buildFullView` calls the grid-list renderer on every full-view paint — so the panel
    threw before it could assign its HTML and stayed on the skeleton `_buildHtml(null)` had painted. The
    defect is **pre-existing, not a sweep regression**: the same shape exists in the worktree snapshot
    (`.kilo/worktrees/raspy-drawbridge/src/panels/FavouritesPanel.mjs:901` referencing a declaration at
    `:1252`). **Fixed** by giving the status sentence one owner — `_syncStatusText()` — and deleting the
    duplicate `aria-live` line the grid list carried: the panel already renders one `.fav-data-status` above
    both layouts, so the second copy was a double announcement as well as the crash. Measured after the fix:
    the mount paints the full view with no page errors and one status line, and the new e2e journey runs end
    to end.

24. **Three outstanding-change records, and the account boundary they were missing from (D94).** A queued
    mutation is the PREVIOUS account's intent the moment a different user signs in: the gear/trip queue's
    handlers call their RPCs with whoever is authenticated when they flush, so a leftover `gear_item_delete`
    removes the next user's same-named row and a leftover `gear_item_edit` overwrites it, while a leftover
    `td_fav_pending_sync` save pushes the previous user's places into their list. Two of the three keys were
    absent from both boundary lists (`js/trip-dialed-storage.mjs` `USER_OWNED_KEYS`, `src/auth/Login.html`
    `LOGIN_RESET_OWNED_KEYS`) and the third is new with item 22. All three are registered now, on the same
    reasoning as `td_gear_closet_tombstones` (item 21):

    | key | owner | shape | lifecycle | removal plan |
    |---|---|---|---|---|
    | `td_discovery_dismissed` | `src/panels/DiscoveryPanel.mjs` (`DISMISSED_KEY`, `_readDismissed`/`_saveDismissed`/`_dismissPlaces`) | `{ 'lat3,lon3': epochMs }` | written with the delete's local prune; consulted by `_mergeLandmarks`; never cleared on a fetch, kept across "Clear all" | listed in both account-boundary wipe lists; clearing the key restores a deleted spot's eligibility |
    | `td_fav_pending_sync` | `src/panels/FavouritesPanel.mjs` (`SYNC_PENDING_KEY`) | `[{ type: 'save'\|'delete', data }]` | written on a failed save/delete, cleared on the same success; now also drained once per page load | listed in both wipe lists (a leftover save is a cross-account write) |
    | `offline_mutations_v1` | `src/services/OfflineQueueService.mjs` (`STORAGE_KEY`) | `[{ id, type, payload, meta, createdAt, attempts }]` | written by the gear family, replayed by its registered handlers, dropped after 3 attempts | listed in both wipe lists; §12's outbox migration replaces it with the namespaced IDB outbox, which the namespace sweep already covers |

---

25. **The pack's projections answered to the wrong inputs (D95).** User report, both surfaces' markup side by
    side: the live simulator (correctly) named `Trail Pants / Shorts` for a WALKING day trip at 15–18 °C and
    planned no stove/cookware, while the Gear Pack substituted the user's own **Cycling Tights** (cold-band,
    cycling-rated) as the bottom layer's answer — the row still carried `data-gp-missing="Trail Pants /
    Shorts"` and offered *Pack Cycling Tights* — and listed an owned `UL Canister Stove` + `UL Cook Pot + Pan`
    wearing the ✨ RECOMMENDED badge. Two pack-side projections were answering to inputs the engine never
    gave them:

    | projection | what it read | what it therefore got wrong |
    |---|---|---|
    | the missing-row stand-in (`GearPackCore._detectMissingMandatory` → `_satisfiesLayer`) | layer/name only — band is consulted for headwear, **activity never** | a cycling-rated bottom satisfied a walking trip's bottom layer, so the item the row's own badge logic (`_tagItem` → `matchForBandActivity`) had already refused came back as the row's answer, displayed and packable |
    | `GearKit.selectStrategyItems` (the one-item-per-role projection that keeps an owned row visible and narrows the missing rows) | band × activity — **no trip shape** | an owned `any/any` stove/cookware matched the day trip's band × activity, so the projection re-selected the kitchen the ladder (`requiredLayersForMode`) and the catalog (`suggestFor`) had both trimmed via `STRATEGY_SHAPE_POLICY.day` |

    **Fixed** by giving each projection its missing input: `selectStrategyItems` takes an optional `shape`
    (absent = NO TRIP, exactly as `shapeTrimmedLayers` documents — callers with nothing to project keep the
    whole-catalog behaviour) and skips a role the trip's shape removes; the Gear Pack passes its own
    `_tripShape(draft)` at both call sites. The stand-in gate is the **activity axis** (`GearKit.matchForActivity`,
    new beside `matchForBandActivity`), deliberately NOT the band × activity conjunction: an off-BAND item of
    the right activity is the optimizer's own risky reuse, and the parity gate's sibling half compares the two
    surfaces on exactly those rows — the first attempt used the conjunction and dropped that sweep's own sample
    from **72 owned rows to 24, failing its anti-no-op floor**, which is how the narrower rule was found rather
    than assumed. Evidence: the new `GearPackWidget.tests.js` group mounts the user's scenario (day walk
    15–18 °C, a closet of Cycling Tights + stove + pot) and asserts the pack names the engine's pick and lists
    no kitchen, with an overnight control (same closet keeps the stove) and an off-band control (a cold,
    walk-rated bottom is still the stand-in); `GearKit.tests.js` pins the shape opt-in and the activity axis;
    `audit:gear-parity` stays green at 72 compared owned rows, 0 drift.

    Also found in the same markup: `GearPackCore._t` treated the shell's key echo as a translation (`globalT`
    returns the raw key when neither locale carries it — audit D80's own contract), so the row's reason rendered
    on screen as `widget.gearpack.recBottom` (verbatim in the user's tooltip). A key is not a translation; the
    English literal wins now, and the new group asserts no raw `widget.gearpack.` key can reach the markup with
    an echoing resolver installed. Two existing tests carried the old behaviour as their premise and were
    corrected to the trip that actually has a kitchen (`nights: 1`), the same correction their sibling fuel
    case already carried.

26. **The Logic Tuner's bulk delete removed rules the server had refused to delete (D96).** Recorded in item 22
    and fixed on its own. `globalBulkDeleteRules` ran one `deleteLogicRule` per selected row, counted the
    successes, then removed **every** selected row from the DOM and wrote `{ __deleted: true }` overrides for
    **every** key — failures included. Two consequences, both silent: the rule vanished from the tuner while
    the server still had it (only a full refresh could bring it back), and a stale `__deleted` override could
    keep a live rule out of a later import. The failure branch wrote a console line and nothing else, and a
    *resolve-shaped* refusal (`{ success: false }`) was not even that — it counted as a success.

    **Fixed** with per-key accounting: `successKeys` / `failedKeys`, a resolve-shape check (a resolve that
    answers `success: false` or `ok: false`, or carries an `error`, is a failure), the row removal and the
    tombstone write behind an explicit
    `if (successKeys.indexOf(key) === -1) return;` guard, and a toast that states the split (`Deleted N of M
    selected rules. K could not be deleted and remain in the list.`). The follow-up
    `window.globalSoftDeleteBulk(succeededCbs, activeSection)` is handed the **confirmed** checkboxes only —
    that helper (`src/components/gearLogicActions.mjs:544`) removes rows from the checkboxes it is given, so
    passing the failed one would re-create the defect one call later. The three `console.log` tombstone lines
    in the touched block went with it (the file's remaining `console.log` findings belong to other functions,
    still counted by `audit:console`).

    **Evidence.** `src/components/logicTuner/logicTuner.bulk-delete.tests.js` (new) extracts the real
    `globalBulkDeleteRules` from the classic include and runs it against a mock DOM and a mock
    `window.API.rpc`: a rejected `deleteLogicRule` leaves its row, its checkbox and its absent tombstone while
    the confirmed key is removed and tombstoned; the soft update receives `['a']`, never `['a','b']`; a
    resolve-shaped refusal is a failure too; the all-success run still removes both rows and reports the count;
    and the mutation run (guard line stripped) removes the failed row — the defect, reproduced on demand.

    **Reachability, stated honestly.** The fragment is RETIRED: no built artifact includes it (nothing in
    `public/` carries this code), `ModalsController` no longer warms the `'logic-tuner'` fragment, and
    `js/api.service.tests.js` pins the stronger contract — its single failing assertion today is "the
    logic-tuner fragment source is deleted, not merely unreferenced" (a pre-existing failure, not caused by
    this PR). So this fix is the correct answer for the copy on disk, not a repair of a served surface: if the
    fragment is deleted as that test demands, the new suite skips itself rather than becoming a second red
    (verified: 4 skipped, 0 failed, with the path absent). Choosing between deletion and revival is the
    removal decision §16 D91 / §6 D5 already tracks; this item does not make it.

27. **The same pending-delete record was implemented twice, and nothing could see a delete path that shipped
    without its read half (D97).** Every delete has two halves — the LOCAL prune the user sees and the
    SERVER/FEED answer that confirms it — and every read that lands between them still carries the row. This
    audit found that class one user report at a time: the closet repainted a deleted item (D85), Discovery
    re-added a deleted landmark (D92), Favourites applied the cloud answer unfiltered (D92), the Saved
    Locations dialog persisted a loss it only toasted (D92), the Logic Tuner removed rows for deletes the
    server refused (D96). Two of those five are literally the SAME record — a keyed set of "this key's delete
    is owed" with a prune-on-read rule and a clear-on-confirmation rule — implemented twice, in
    `src/stores/gearClosetStore.mjs` and `src/panels/DiscoveryPanel.mjs`, with the same shape and the same
    TTL semantics. And a new delete path could still ship without a read half: nothing in the repository could
    see the missing half, because the only proof was a user report.

    **Fixed on both axes.** One owner: `src/stores/pendingDeletes.mjs` — `create({ key, ttlMs, storage, now })`
    returning `read()` (prune-on-read, and the prune is persisted), `record(keys)`, `release(keys)` (reporting
    `changed`, so a no-op clear cannot discard a legitimate in-flight fetch), `has()` and `clear()`. Keys are
    the CALLER's — the module never re-normalizes, because a second key space is how two readers of one record
    start disagreeing. `ttlMs` defaults to the 7-day bound; `null`/`0` means never age. The gear closet
    delegates its tombstone seams (it keeps the key, the TTL, the local-closet void rule and the mutation
    epoch); Discovery delegates with `ttlMs: null`, because a discovery place has no server row to confirm its
    delete. Both reach the module through the sanctioned `window.PendingDeletes` bridge (classic IIFEs cannot
    import), include-loaded before both in `index-shell.html`; a missing bridge THROWS rather than silently
    forgetting the deletes.

    One gate: `scripts/pending-deletes-registry.mjs` registers every user-facing delete path — the gear
    closet's bulk/single/replay/owner seams, Discovery's bulk delete, Favourites' single and batch deletes (a
    payload QUEUE, deliberately not folded into the helper) and its boot drain, the Saved Locations dialog's
    restore-on-failure, the Logic Tuner's retired fragment, the All Gear Manager's known gap, the server-side
    deletes and the account wipe — each with its read-half marker, its storage record, its regression suite and
    a note. `npm run audit:pending-deletes` (in `check:all`/`check:gates`) scans the tree for the delete-write
    seams and fails when one is unregistered, when a registered delete marker, read-half marker or test file
    has vanished, when a shared record's owner stops building through the helper (or the helper is no longer
    loaded first), or when its anti-no-op floors trip (>= 20 seams, >= 10 surfaces, >= 6 read halves, >= 2
    shared records). Today it reads 30 seams / 14 surfaces / 9 read halves.

    **Evidence.** `src/stores/pendingDeletes.tests.js` (52 assertions: prune-on-read persisted, `release()`
    reporting `changed`, lazy storage resolved at call time, malformed/hostile storage reading as nothing
    owed, key passthrough, both adopters' bridge + include order, both account wipe lists),
    `src/stores/gearClosetStore.tombstones.tests.js` (45; the shared-record group adds the fail-loud
    contract), `src/panels/DiscoveryPanel.dismissed.tests.js` (8; the mutation run still re-adds the deleted
    spot), and `scripts/audit-pending-deletes.tests.js` (23, mutation-proved: removing Discovery's dismissed
    filter fails the vanished-read-half check; an unregistered `_bulkDelete` fails coverage; dropping the
    store's bridge or moving the include after its consumer fails the shared-record check; a silent scan fails
    the floor). `npx vite build` + `npm run check:public-freshness` confirm the stripped classic include
    publishes the bridge and that `default pendingDeletes` never appears in `public/index.html`.

28. **A queued gear delete that failed three times was dropped by the queue AND kept hidden by its tombstone
    (D98).** The delete has two records, each built to survive one failure, and neither knew how the other
    ended. `OfflineQueueService.flush()` retried an item while `attempts < 3` and, at the ceiling, pushed
    nothing into the surviving queue: the intent left the record entirely — no error surfaced, nothing for a
    later session to replay. The tombstone (`td_gear_closet_tombstones`) then kept hiding the row for the
    rest of its 7-day TTL, so the item the user had deleted came back days later, or never, with nothing on
    screen to explain it. The returning item was the only signal, and it arrived far too late to be one.

    **Fixed on both sides of the give-up.** The queue KEEPS the item: at the ceiling it writes `failedAt` +
    `lastError`, counts it as FAILED rather than pending (`getFailed()` / `getFailedCount()`), and reports it
    once through the new `registerFailureHandler(type, fn)` to the surface that owns it. Nothing is dropped,
    and `remove(id)` is the only way out. The gear closet registers that handler beside its replay handlers:
    it RELEASES the tombstone for the name, forces a re-read of the server so the row is back ON SCREEN (not
    merely un-hidden in storage), and toasts the outcome — *Could not delete "X". It is still in your closet
    and will be retried when you are back online.* (the name is escaped; the toast renders markup). The
    retry is real and bounded: `start()` (a new session), both `online` transitions and the deferred drain
    `registerHandler()` schedules now pass `flush({ includeFailed: true })`, and `retryFailed()` is the
    explicit seam; a plain flush never loops on abandoned work, so the fix cannot become an infinite retry.

    **The durable surface.** The footer popover's failed-sync row (`[data-net-failed-sync]`) counted only the
    trip outbox. It now counts the mutation queue's abandoned items too, and the row's label — shipped
    `hidden` with nothing that ever un-hid it, so the count rendered as an unlabelled stray line — is
    unhidden with the count and carries an i18n key. That is the half that survives a reload and a panel that
    never mounts again.

    **Evidence.** `src/services/OfflineQueueService.tests.js` (the give-up contract: exactly three attempts,
    pending 0 / failed 1, payload + reason + `failedAt` intact, one report, a plain flush that does not
    retry, `retryFailed()` clearing the record once the handler works, a retry that fails again re-reporting,
    and `remove(id)` as the only exit), `src/services/offline-queue-durability.tests.js` (the ceiling branch
    must preserve, record and notify; the recovery triggers must pass `includeFailed` and the plain path must
    not), `src/panels/GearClosetPanel.delete-tombstones.tests.js` (the real handler extracted and run:
    tombstone released, forced re-read, one toast naming the item, a hostile name escaped), and
    `src/shell/shell.tests.js` (the popover counts the mutation queue and un-hides the label).

    **Recorded, deliberately not changed.** A tombstone whose intent never reaches the queue at all — no
    handler in that session, so nothing ever attempts the delete — still ages out silently at 7 days. That
    path is bounded by the shared record's TTL by design and is a different record from this one; if it
    recurs it belongs to the tombstone's own expiry rather than to the queue.

## 19. How to re-run this audit

Every number in this document is reproducible from the repository. The procedure, in order:

**Version and working tree first** (`AGENTS.md` §2 — the checkout is shared):

```bash
/opt/homebrew/bin/git status --short --branch    # note other writers' files before you touch anything
/opt/homebrew/bin/git log --oneline -5
```

**The contract, and the gate that enforces it:**

```bash
npm run audit:widget-plugins
node -e 'const fs=require("fs");let r=fs.readFileSync("fixtures/plugin-surfaces.json5","utf8");
r=r.replace(/\/\*[\s\S]*?\*\//g,"").replace(/^\s*\/\/.*$/gm,"").replace(/,(\s*[}\]])/g,"$1");
const p=new Function("return ("+r.slice(r.indexOf("["),r.lastIndexOf("]")+1)+");")();
console.log(p.length, p.map(e=>e.id).join(" "));'
```

**The baselines, by owner** (the C7/C11/other columns of §5.2): read
`scripts/attr-escaping-baseline.json` → `files` and `scripts/font-contract-baseline.json` →
`files`, then apply the §4 owner resolution. The C7 map that reconciles to 119/49 is printed in
§20. A helper that emits the whole `§5.2` table from the baselines is the natural follow-up
(see §21).

**The sweeps used as seeds** (§7), all read-only:

```bash
# C3 — swallowed promise failures (excludes the defensive catch house style)
grep -rc '\.catch(function () { })\|\.catch(() => {})' --include=*.mjs --include=*.js src/ js/ \
  | grep -v '\.tests\.' | grep -v ':0$' | sort -t: -k2 -nr

# C10 — raw storage access, per file
grep -rc 'localStorage\.setItem\|localStorage\.getItem' --include=*.mjs --include=*.js src/ js/ \
  | grep -v '\.tests\.' | grep -v ':0$' | sort -t: -k2 -nr

# C9 — every declared opener against its call sites
grep -rho 'window\.global[A-Za-z]*Direct\s*=' --include=*.mjs --include=*.js --include=*.html src/ js/

# C9 — fragments that are preloaded or warmed
grep -n 'rel="preload"' src/views/index-shell.html
grep -n 'FRAGMENTS_TO_WARM' src/controllers/ModalsController.html

# C8 — the dictionary every _t() key must exist in
grep -c "':" js/i18n-dict.mjs
```

**Then, per plugin:** resolve the owner chain of §4, sweep the resolved files for C1–C11, and
cross-check every candidate to file:line before it becomes a finding. A candidate that survives
the sweep but not the cross-check is not a finding — the §2 exclusion exists for exactly this.

**After every stage:**

```bash
npm run audit:roadmap-status        # must stay OK (39 PRs)
npm run audit:backup-artifacts      # must stay clean (0 backup files)
npm run audit:legacy-manifest
```

Nothing in this document requires a build, and no gate was edited to produce it.

---

## 20. Evidence log

### 20.1 Commands run for this document, and what they returned

| Command | Result used |
|---|---|
| fixture parse (§19) | 25 plugin entries; per-plugin surface counts in §5.1; `mode: 'dashboard'` sidebar entries: **14** (§10) |
| `wc -l` over the gear family | the sizes in §6 |
| `grep -rn "rpc('addGearItemServer'" src/ js/` | 3 live call sites: `GearClosetPanel.mjs:3652`, `GearOptimizerPanel.mjs:6782`, `GearEditDialog.html:4045` |
| `grep -n "\.rpc(" src/panels/GearClosetPanel.mjs` | the closet's complete RPC surface: `getGearLibraryFull:2146`, `deleteGearItemServer:2721/3590/4265`, `editGearItemServer:3127`, `addGearItemServer:3652` |
| `grep -rn "globalOpenAllGearManagerDirect" src/ js/ proposal/` | definition + its own `window.` assignment only — zero call sites |
| 81-global family census | 53 with zero callers outside the family (§6 D5) |
| `grep -rn "gear_item_" src/ js/` | `gear_item_delete` enqueue ×4 + handler ×1; `gear_item_edit` enqueue ×2 + handler ×1, all in `GearOptimizerPanel`; no `gear_item_add` |
| `grep -n "setItem('td_gear_closet'" src/panels/GearClosetPanel.mjs` | 9 direct writes, 7 mirrored to `trip_dialed_master_gear_cache` |
| `grep -rn "TripDialedStorage" src/panels/GearClosetPanel.mjs` | nothing |
| `grep -n "cycle-type\|markedAsWeightType" src/panels/GearClosetPanel.mjs` | the markup at `:3367`, the handler at `:4237`, the unreachable patch branch at `:3107` |
| `grep -rn "rpc('setGearWeightTypeServer'" src/ js/` | 2 call sites, both in `gearClosetData.mjs`, both behind the dead AGM |
| baseline sums (§19) | C7 119/49 ✓ · C11 99/36 family + 207/60 buttons · the 110/47 correction |
| `grep -rc 'localStorage\.' src/ js/` | the C10 seed list (§7) |
| `grep -rc '\.catch(function () { })' src/ js/` | the C3 seed list (§7) |
| `wc -l` over the dashboard family | 3,579 (view) · 2,458 (markup) · 2,093 (controller) · 639 + 570 (customize menu + its suite) · 2,741 (the view's suite) |
| `grep -o "window\.[A-Za-z_$][A-Za-z0-9_$]*\s*=" \| sort -u \| wc -l` | 53 (`DashboardView.mjs`) · 39 (`DashboardController.html`) · 9 (`DashboardCustomizeMenu.mjs`) |
| `.freebuff/dash-i18n.cjs`, `.freebuff/dash-i18n-values.cjs` (local scratch, not committed) | 582 dotted keys referenced by the family · 393 absent from `js/i18n-dict.mjs` and all defined inline · **0** missing from both · 161 dual-homed · **37** disagreeing |
| the census method, in one line (D41) | pull `'key': { en: …, es: … }` out of DashboardView.html's `Object.assign(window.i18nDict, { … })` block and `'key': 'text'` out of the `en` / `es` blocks of `js/i18n-dict.mjs`; intersect on the key and compare the two texts |
| the sandbox method, in one line (D43) | strip the `<!-- … -->` header and the `<script>` tags from `widget-catalogue.mjs` then `ids.mjs`, run both in one `vm` context over a stub `localStorage`, and call `WidgetPersistence.load()` / `.save()` |
| sandbox load of `ids.mjs` + `widget-catalogue.mjs` on an empty store | `WidgetPersistence.load()` seeds `slot-pitch: true` and `slot-waypoint: true`; `save()` persists 19 keys |
| repo-wide `grep` for `slot-pitch` / `slot-waypoint` | only `src/widgets/ids.mjs:43`, plus the retirement suite asserting their absence everywhere else |
| `.freebuff/absorb.cjs` (local scratch, not committed) — the §22–§25 merge | 6 count-asserted engine refs (§24) · 0 § refs left outside §22–§25 · the appendix range checks (nothing above §23.11 or §24.15) · appendix sizes 524 + 805 + 1,589 lines |
| `grep -rn "docs/gear-\|docs/pr-sep\|docs/pr-gp" docs/*.md` after the merge | no `docs/pr-gp-*` path anywhere (the files were deleted); each absorbed path appears only in its own stub and in §22's provenance rows — except the eight `docs/pr-sep-*` paths, which the same command now finds only in §22/§25 because their stub files were deleted (§18 item 16) |
| `.freebuff/splice-specs.cjs` (local scratch, not committed) writing §25.9–§25.28 from the findings sections (§7.1–§7.8, §8, §9, §10) and §17's index rows | 20 specs; every `Fixes` line's finding number, severity and class taken from the finding, never from the index row alone. A cross-check parses §17's rows and each spec's `Fixes` line and requires the finding sets, the severities, the `→ §25.k` pointer and the twelve section headings to agree: **28/28** |
| `grep -rn CANONICAL_IDS scripts/` | 0 files — no gate reads the canonical id list |
| `scripts/attr-escaping-baseline.json` → `files` | exactly one row for this host: `src/views/DashboardView.mjs` → 1 (its owner attribution is §20.2's map) |
| `grep -n "TARGET_FILES" -A 5 scripts/audit-dashboard-ux.mjs` | the four shell chrome files — the dashboard is not among them |
| built-output line map in `public/index.html` | 50881 classic block / 50981 the `const` / 56706 module block / 57793 the caller; 81856 `window.WidgetPersistence` vs 176147 the fallback |
| `grep -n "KIND_METHODS" -A 4 js/offline-outbox.mjs` | two kinds — `trip.save`, `mission.save`; `setMissionLockState` is not one |
| any `window.GearRepository` definition form | only `src/components/WidgetsPanel.html:2299/2300` (the widget-preview sandbox) outside tests — the repository is server-only (`server/server.js:679`) |
| `grep -n "export default class" src/repositories/GearRepository.mjs` | `:65` — an ESM class that never attaches to `window` |
| `grep -n "_gearFetched = true;\|_gearFetched = false;" src/panels/GearClosetPanel.mjs` | add/edit clear it (`:1922`, `:3246`); every delete sets it (`:2742`, `:3582`, `:3657`) — so a delete never re-reads |
| `grep -n "clear: function" js/app-cache.mjs` · `grep -n "invalidation" js/rpc-cache-policy.mjs` | `clear()` takes no parameters (`:342`); the real invalidation key is `'gear-import'` (`:92`) |
| `grep -n "isBackpack\|capacityL\|comfortWeightG" src/panels/GearClosetPanel.mjs` | sent out at `:3078–3080`, never merged back by the edit callback at `:3204` |
| `grep -rn "WidgetRegistry.register('" src/ js/` | **68** registered widget names — `Trends` (and `Map`) absent, which is D22 |
| `grep -o 'data-widget="[A-Za-z]*"' src/views/ActiveTripView.mjs` vs the registered names | the AT's unregistered widget names: `Trends`, `Map` (Map is hidden by design, `ActiveTripView.mjs:1376`) |
| `grep -rn "td_tips_viewed" src/ js/ public/ docs/` | the reader, four test fixtures, the spec's three mentions, the built copy — **no writer** (D14) |
| `grep -n "earned:" src/repositories/AchievementRepository.mjs` | `_badgeFromRule` writes `earned`/`earnedAt` (`:251-252`); the dialer's dashboard reader asks for `unlocked`/`completed`/`date` (D15) |
| `grep -rn "refreshAchievementsWidget" src/ js/` | definition, assignment, export — **no caller** (D24) |
| `grep -rn "customActivityName\|customIntensity" src/ js/` | 2 writers, 5 readers across 2 stores (D20) |
| the 16 trip-distance sites (`grep -rn "typeof t.km === 'number'\|type(of trip/lg/items...)"`) | the four fallback orders of D26 |
| `grep -n "if (!tripsCount)" src/panels/StatsPanel.mjs` vs `AchievementsPanel.mjs` | `:393` fills-if-empty · `:100` takes a maximum — D23 |
| a script comparing `registerPanel('…')` ids against the fixture | **35** registrations, **14** undeclared ids (D21); `history` is in both rail lists and in neither registry nor fixture (D25) |
| `grep -n "function globalShowPanel" src/views/ActiveTripView.mjs` · `grep -n "register('globalShowPanel'" src/shell/InspectorSlot.mjs` | `:14032` + assignment `:14144` · `:1167` — two implementations, last wins (D17) |
| `grep -rn "InsightsWidgetAdvisories" src/ js/` | the seam is set at `InsightsWidget.mjs:964` and consumed by ActiveTripView, the designer and the full panel |
| `grep -rn "getTripDraft\|getMissionState" src/ js/ server/` | cache policy + allowlist + schemas + server tests + the writers — **no client call site** (D27) |
| `grep -rn "saveTripDraft" src/ js/` | designer `wiring.mjs:261` + `js/trip-route-reconcile.mjs:339` + the outbox replay — the write side is complete (D27) |
| the 17-site draft-write census (literal + constant + variable keys) | 3 designer sites (`wiring.mjs:248`, `draft.mjs:132`, `starting.mjs:260`) and 14 outside (D28) |
| the designer's save object (`wiring.mjs:150-240`) vs the widget writes | `startTime`/`startSource`/`gearItems` are written and never emitted (D28) |
| `grep -c startTime src/views/TripDesignerView.tests.js` | **0** — the field's round-trip is untested |
| `grep -rn "gearItems" src/ js/` | 3 closet lines + an unrelated NodeList + a profile default — no reader (D29) |
| `node` census of `window.`/`globalThis.` `td*`/`TD_*` assignments | **399** distinct names, **1,073** assignment sites (D33) |
| the window-namespace baseline summed | **1,699 entries / 340 files**, of which the designer family holds **115** (D33) |
| both wipe lists vs the designer's 13 keys | 1 registered (`td_shell_designer_draft`), 1 in the login list and different (`customActivityName`), 12 in neither (D31) |
| `grep -rn "atRef" src js scripts fixtures` | the fixture's definition lines + its own schema comment (`:55`) — **no reader** (D40) |
| `grep -o 'data-panel-name="…"' src/views/ActiveTripView.html` | **1** (`score`) against **10** declared `dataPanelName` values (D40) |
| `grep -n "active" scripts/audit-widget-plugin-mappings.mjs` | **0** in 317 lines — `widget`/`inspector`/`sidebar` are validated, `active` is not (D40) |
| `npm run audit:gear-storage-ownership --gate` | two non-owner **writers** tree-wide; `ActiveTripView.mjs` is one (D34) |
| the AT key census (list literals vs the seed's removals vs the teardown loop) | **23** entries in `AT_ACTIVE_TRIP_KEYS`; `td_active_trip_dead_weight_reviewed` is removed by the seed (`:9029`) and absent from the list (D39) |
| `grep -rn "getItem('td_locale')" src js` (excluding tests) | **64** files read the locale key; **56** do not call `tdGetLocale()` (D35) |
| `grep -rn "function escapeHtml" src js` | **4** definitions in `src/` (`Login.html:1592`, `PillPicker.mjs:37`, `GearPackEditModal.mjs:18`, `ActiveTripView.mjs:11298`) (D35) |
| every `data-i18n*` attribute + every keyed `_t`-family call in the AT files, against `js/i18n-dict.mjs` | 50 attributes (all resolve) · 106 + 73 keyed calls → **2** absent keys (D36) |
| `grep -rn "'must'\|\"must\"" src/views/widgets/GearPack*.mjs` | the retired vocabulary, retired in the owner's own note (`GearPackCore.mjs:1746`) and tested anyway at `ActiveTripView.mjs:10167` (D37) |
| `grep -rn "window\.GearRepository" src js` | the AT's guard (`:4419`) plus the widget-preview sandbox — the same dead dependency D9 (§6) proved for the closet (D38) |
| `grep -rn "loadout-mini-loader" src js` | markup `index-shell.html:458`, its style `:230`, one show (`DashboardController.html:1230`), and one hide that the second declaration overwrites (`GlobalCore.html:1136`) — the signature of D48 |
| `grep -rn "function globalHandleGlobalError"` and the same for `globalShowErrorOverlay` and `friendlyErrorTitle` | **two** definitions of each of the first two and two of the third, in `GlobalCore.html` and `SystemController.html`; include order `index-shell.html:461` → `:593` decides the winner (D48, D50) |
| `grep -rn "window.currentUser" src js` vs `grep -rn "window.currentUser *=" …` | **25** reads, **0** assignments; the mirror's retirement is recorded at `ModalsController.html:3255` and `js/api.service.mjs:146` (D49) |
| `grep -rn "globalDrawSkeletonShell" src js server` | one guarded call (`DashboardController.html:1145`) and **no definition** anywhere (D51) |
| `grep -rn "skeleton-block" src` | the only consumers are PitchGuide's private `pg-` family (`PitchGuidePanel.css:1898`, `PitchFullWidget.mjs:1107`); the shared base and its three variants have **0** (D51) |
| the two invisibility systems, counted | `.hidden` class: **106** adds, **88** removals, **35** markup, **15** rules · `[hidden]` attribute: **387** assignments, **102** selectors · `audit-hidden-display.mjs:163` matches the attribute only (D54) |
| `grep -rn "bootLog('[A-Z]*'"` over src, js and server | **12** distinct stage tokens (`BUILD` 29 … `LEGACY` 1), five of them in no legend row, and `PREFIX` is a constant (`BootLog.mjs:54`) (D55) |
| the boot chain's exits, enumerated | `clearInterval(tipCycle)` and `clearInterval(bootInterval)` appear only at `:381-382` and `:761-762`; no `setTimeout`-driven hide exists; the transport bound is 60 s (`js/api.service.mjs:349`) (D53) |
| `.freebuff/splice-sec11.cjs` and `.freebuff/verify-sec11.cjs` (local scratch, not committed) — the §11 insert | 313 `§` refs shifted, **10** protected (all of them the engine's own §16/§16.3) · 21 sections in order · 148 fences balanced · 35 index rows ↔ 35 spec sections with matching `Fixes` sets · 55 finding headings · **45/45** §11 citations resolve and are in range |
| `.freebuff/splice-sec12.cjs` (local scratch, not committed) — the §12 insert | 387 `§` refs in the shifted range — **372** moved, **15** protected (all of them the engine's own §16/§16.3, by the same rule) · 22 sections in order · the new section's 8 findings and 7 index rows · 42 index rows ↔ 42 spec sections with matching `Fixes` sets · 63 finding headings · **7** over-shifts from the §11 pass corrected in five places, and the
appendix C provenance's bare `19.x` refs re-pointed (§18 item 14) |
| `.freebuff/splice-sec13.cjs` (local scratch, not committed) — the §13 insert | 444 `§` refs in the shifted range — **426** moved, **18** protected (all of them the engine's own §16/§16.3, by the same rule) · 23 sections in order · the new section's 7 findings and 5 index rows · 47 index rows ↔ 47 spec sections with matching `Fixes` sets · 70 finding headings · the three body inserts renumbered the back matter (§16 index, §16 reconciliation, §20 evidence log, §22–§25 appendices) · appendix C's bare `(20.x)` refs corrected to `(21.x)` (§16 item 15) · **95** citations in §13 and its specs re-read against the tree (`check-sec13-cites.cjs`) |
| `.freebuff/splice-sec14.cjs` (local scratch, not committed) — the §14 insert | 486 section refs in the shifted range — **467** moved, **19** protected (all of them the engine's own §16/§16.3, by the same rule) · 24 sections in order · the new section's 9 findings and 7 index rows · 54 index rows ↔ 54 spec sections with matching `Fixes` sets · 79 finding headings · the four body inserts renumbered the back matter (§16 index, §16 reconciliation, §20 evidence log, §22–§25 appendices) · the two gear stubs and `docs/app-feature-handbook.md` re-pointed (§16 item 13) · **95** citations in §14 and its specs re-read against the tree (`check-sec14-cites.cjs`) |
| `.freebuff/anim-transition-measure.cjs`, `anim-contract-measure.cjs`, `anim-mechanism-probe.cjs`, `anim-family-matrix.cjs` (local scratch, not committed) — §14's browser probes, headless Chromium against the built app via `e2e/harness.mjs` | the shared modal creates **0** animations on insert while the controlled flip-open creates 3; the canvas entrance declares 0.4s `cubic-bezier(0.22, 1, 0.36, 1)` and moves a fixed descendant's containing block `viewport → shell-canvas → viewport` (rect `0,200 → 109.8,196 → 0,200`); the close's node is removed at **333ms** against a declared 300ms transition; the inspector declares `width 0.3s ease` / `transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)` / `opacity 0.2s ease`; under `prefers-reduced-motion: reduce` every probed family computes `1e-06s`; the canvas cleanup was won by its 500ms fallback timer with **no** `animationend` (a harness-limited frame rate, recorded in §14's rejected list) |
| `.freebuff/inconsistency-sweep2.cjs`, `i18n-truth.cjs`, `i18n-css-evidence.cjs` (local scratch, not committed) — §15’s sweeps and its module-execution evidence | **231** literal localStorage keys (147 read+write, 9 write-only, 70 read-only, all but a handful explained by one concatenation or a documented legacy chain); **5,286** keys declared per locale against **5,273** at runtime; **26** duplicate keys inside a locale, **9** of them disagreeing; **20** fixed-string keys referenced and defined nowhere in the repo or in `public/index.html`; **106** custom properties consumed with no definition (the top twenty are retired-palette names) and **17**/**27** of them shipped as `var(--text-muted)`/`var(--border-subtle)` in `public/index.html`; en/es key sets identical (0 drift) |
| `.freebuff/perf-boot-measure.cjs`, `perf-composition.cjs` (local scratch, not committed) — §16’s boot instrumentation, headless Chromium against the built app via `e2e/harness.mjs`, with `addEventListener`/`setInterval`/`requestAnimationFrame` patched before any app script (raw run: `.freebuff/perf-boot.json`) | the document is **9,272,490** bytes raw, **2,282,589** gzip -9 (−75.4%), **1,639,096** brotli -11 (−82.3%), and served with `decodedBodySize == encodedBodySize` (ratio **1.0**); **229** resources / **8,517,809** bytes decoded, of which **186** are modules totalling **7,678,712** (widgets 71/3,728,472, root 110/3,336,244, panels 2/582,264); **119** scripts and **13,161** CSS rules parsed against **1,817** DOM elements; **442** listeners (262 `click`, **46** `keydown @ document`) and **21** intervals; **33** timer fires in a 6-second idle window (**5.5/s**); duplicate boot reads `/api/rpc` ×6, `/api/auth/preferences` ×5, `/api/health` ×2 in the same millisecond; and the parse failure `default gearClosetStore;` at `public/index.html:32921` with its `Unexpected token 'default'` exception and the fatal-error path it triggers |

### 20.2 The C7 map, resolved by owner

Sums to 119 findings across 49 files — the baseline's own total, which is why the C7 column of
§5.2 is stated as exact. Shared files are marked; each is counted once.

| Owner | findings | files |
|---|---|---|
| `weather` | 24 | `WeatherTimelineWidget.mjs` 9, `WeatherTimelineFullWidget.mjs` 8, `WeatherFullWidget.mjs` 3, `ForecastFullWidget.mjs` 3, `shared/WeatherIcons.mjs` 1 |
| `gearManager` | 29 | `GearOptimizerPanel.mjs` 13, `GearWeightWidget.mjs` 6, `GearClosetWidget.mjs` 3, `GearPackWidget.mjs` 3, `GearPackRender.mjs` 2, `GearClosetPanel.mjs` 1, `GearPackCore.mjs` 1 |
| `system` | 18 | `widget-renderer.mjs` 4, `WidgetActionMenu.mjs` 3, `NotesFullWidget.mjs` 3, `NotesWidget.mjs` 3, `BaseWidget.mjs` 2, `HeroRing.mjs` 2, `ColorTintPanel.mjs` 1 |
| *(shared — AT chrome)* | 3 | `ActiveTripView.mjs` 2, `ActiveTripFullWidget.mjs` 1 |
| *(shared — kit)* | 8 | `card-toggle.mjs` 2, `trip-designer/renderers.mjs` 3, `print-export.mjs` 1, `shared-modal/core.mjs` 1, `trip-designer/wiring.mjs` 1 |
| *(shared — chrome)* | 4 | `RailMounts.mjs` 1, `DashboardView.mjs` 1, `elevation-profile.mjs` 1, `trip-designer/custom-activity-picker.mjs` 1 |
| `tripDialer` | 5 | `TripDialerWidget.mjs` 4, `TripDialerFullWidget.mjs` 1 |
| `discovery` | 4 | `inspirationWidget.js` 2, `InspirationWidget.mjs` 1, `TripDatePicker.mjs` 1 |
| `lunar` | 8 | `LunarForecastPanel.mjs` 6, `LunarPhaseFullWidget.mjs` 2 |
| `adventureTeam` | 3 | `CrewPanel.mjs` 3 |
| `celestial` | 2 | `CelestialOutlookWidget.mjs` 2 |
| `sky` | 2 | `SkytimePanel.mjs` 1, `SkytimePanelRender.mjs` 1 |
| `map` | 1 | `MapPanel.mjs` 1 |
| `achievements` | 2 | `AchievementsPanel.mjs` 1, `AchievementsWidget.mjs` 1 |
| `notifications` | 2 | `NotificationsConfigPanel.mjs` 2 |
| `activities` | 1 | `ActivitiesConfigPanel.mjs` 1 |
| `lifetime` | 1 | `StatsPanel.mjs` 1 |
| `insights` | 1 | `ScoreWidget.mjs` 1 |
| `sponsorslideshow` | 1 | `SponsorFullWidget.mjs` 1 |

*Note on attribution.* Getting those two rows right is the whole argument for §4. A filename-keyed
rule that tests `Forecast` before `Lunar` assigns `LunarForecastPanel.mjs` to `weather` and
silently moves 6 findings; a rule that lists `elevation-profile.mjs` under both `map` and the
shared kit double-counts it. Both happen in an automated pass — which is why §5.2 states the C7
column as exact only after it reconciles to the baseline, and why the C11 column is a list of
owned files rather than a count. Any helper written for §21 must key on the **declared owner**
(§4), never on a substring of the path.


### 20.3 Candidates checked and rejected

A finding is only worth recording if it survives verification. These twenty-two looked like defects
while reading and did not survive, and they are recorded so the next reader does not re-raise them:

| Candidate | Why it looked wrong | Why it is not a finding |
|---|---|---|
| Subcategory is an array in the store but a `;`-joined string from the dialog, merged back as a string | A type asymmetry across a boundary that other fields (tags) also cross | `_subTokens` (`GearClosetPanel.mjs:645`) accepts both shapes explicitly — `Array.isArray(item.subcategory) ? item.subcategory : String(item.subcategory).split(';')`. The asymmetry is deliberate and handled at the one seam that reads it. |
| `AppCache.clear('getGearLibraryFull')` passes a key to a function that takes none | Reads as a targeted invalidation | `AppCache.clear` genuinely takes no parameters (`js/app-cache.mjs:342`), so the argument is ignored and the whole cache is emptied — but the *correct* targeted call sits immediately before it (`invalidate('gear-import')`, matching `js/rpc-cache-policy.mjs:92`), so nothing is under-invalidated. Recorded as a note inside D9, not as its own finding. |
| The create dialog can be saved with no name | `addGearItemServer` would be called with an empty name | Guarded twice: the save button is disabled while the name is blank (`globalUpdateEditGearSaveButton`, `GearEditDialog.html`) with an inline `.emc-field-error` (`:2845`), and the server refuses independently (`VALIDATION_ERROR`, `server/rpc/gear-items.js:663`). Nothing to fix. |
| `td_gear_closet_items` is read at exactly one place in the repository (`TripDialerFullWidget.mjs:480`) and written nowhere | A phantom key — a reader asking for a store that does not exist | It is the third entry in a documented legacy-fallback chain (`TripDialerFullWidget.mjs:469-474`): the comment names the keys, and the read short-circuits on the first one that exists. The *first* key is the canonical one, so the chain is dead weight rather than wrong — recorded as evidence inside D12, not as its own finding. |
| The insights widgets read `plugin_weather` / `plugin_celestial` / `plugin_pitch` straight from localStorage | A raw-store bypass of the canonical plugin gate — the class `AGENTS.md` §3.2 warns about | All three are `else` branches: `if (typeof window.globalIsPluginEnabled === 'function') return !!window.globalIsPluginEnabled(id);` comes first (`InsightsWidget.mjs:159-197`). That is a documented early-boot fallback, not a bypass. |
| `AchievementsPanel._readStats` recomputes lifetime totals from trip logs | A panel doing its own aggregation — the C5 pattern | It is a finding *in combination* (D23), but not for existing: the repository can be empty and the panel must still show something, which is why all three surfaces carry a fallback. What diverges is the reconciliation **rule**, and that is D23. |
| `activity_<label>` is a dynamic key with no fixed name | A key with no declared namespace (C10) | Declared as a prefix, deliberately: `js/trip-dialed-storage.mjs:164` registers `'activity_'` as "per-activity enable toggles (activity_<label>)", and 8 files read/write it through the same convention. Device-local by design. |
| `TipsWidget` and `TrailTipsWidget` each implement their own 8-second rotation | A second implementation of a shared behaviour (C5) | They rotate two different catalogues on two different surfaces with different card markup; there is no shared "rotator" contract to violate, and neither writes state. Left alone deliberately — the defect nearby is the missing marker (D14), not the rotation. |
| The designer's draft autosave is disabled — a seam that is called and does nothing | Dead code, or a persistence bug | Both halves are deliberate: the no-op is a user request for fresh-start drafts (`draft.mjs:48-53`), and the call sites are kept so re-enabling is one line. What is recorded is the *trap* (D30) — the call sites read as persistence — not the behaviour. |
| The dashboard's inline `i18nDict` block looks like a second dictionary | An `Object.assign` onto a shared global, described as the per-page pattern in its own comment | It is the pattern `AGENTS.md` §5.5 names, and 393 of its 699 keys exist nowhere else. Recorded inside D41 as the duplication half, not as a violation. |
| 538 of the inline keys are absent from `js/i18n-dict.mjs` | Reads as a large i18n gap | The shape difference makes the naive count meaningless: of the 582 dotted keys the family references, **0** are missing from both homes. The gap that does not exist; the duplication that does is D41. |
| The retirement suite's phantom-slot guard must be vacuous — it reads the `.mjs` | `dashboardSlotEls` is derived from `DashboardView.mjs`, which looks like markup-free source | It is not: the grid markup is emitted from the module (`<div id="slot-…">`), so the set is populated and the guard is green with real entries (`retired-dashboard-widgets.tests.js:770-788`). Do not "fix" it. |
| The hero stat chips interpolate a user's home location name into markup | A chip carrying user data, built by string concatenation | The paths reviewed set it through `textContent` (`:2600` home name, `:2677` last-trip name, `:2371` greeting), and the one interpolated `innerHTML` (`:933`) interpolates translation strings. The host's other 17 sites were not reviewed — recorded as not audited, not as clean. |
| `td_last_preset` is removed on mount (`mount.mjs:561`) and written nowhere else | A key whose writer vanished | Harmless: the remove is a one-line cleanup of a retired key, it cannot affect behaviour, and it will never match. Not worth a PR; noted here so the next reader does not file it. |
| `td_designer_gate_hint_shown` is never reset, so the "Start here" hint retires permanently | A one-shot flag leaking across sessions | It is a documented show cap (`gate.mjs:9-18`: up to 2 arms, `_tdGateHintIncrShown` at `:184`, checked at `:179`). Working as designed — but the key is unregistered, so what leaks is across *accounts* rather than sessions, which is D31. |
| Fourteen of the app's registrations are undeclared in the fixture, including this family's `.td-inspector` slot being its *only* declared surface | An ownership gap of the same shape as D21 | Yes — and it is filed there (§7.5 D21) with the count and the id list, because the fix is one check over the registry, not a designer change. This section's `Owns` paragraph states the designer's share of it. |
| `atGearChecklistProgress` normalizes gear names itself instead of only asking the owner | A second copy of the packing rule | It asks `window.gearPackChecklistProgress` first and keeps the normalization as the pre-boot/test fallback, with the comment saying it "must keep matching it" (`ActiveTripView.mjs:4336-4394`) — the documented fallback shape, not a second owner. D8 (§6) is the case where the copies *disagree*. |
| `window.lastApiResult` — the AT reads the trip plan from a bare global | An undocumented global carrying trip state | It is the plan snapshot the planner and the gear pack write and every surface reads (28 references in `DashboardController.html`, 19 in `GearPackCore.mjs`); the AT neither owns nor writes it outside the teardown. The *contract* is worth a stage-5 entry (§7.9 item 2), but it is not this surface's defect. |
| `atClearActiveTripState` nulls `window.lastApiResult` as part of a teardown | Destroying the plan on trip clear | Deliberate and commented (`:12992-12995`): without it, `HydrationService` and the other `lastApiResult` consumers resurrect the previous trip after a clear. |
| `atRunClosetDriftCheck` is a `setTimeout` that re-mounts the weight widget | A polling workaround for a cross-surface sync | It delegates to the pack's own `gearPackCheckClosetDrift` / `gearPackSurfaceDriftToasts` (`:13527-13551`) and only re-mounts the widget whose ghost warning the drift resolved; the drift rule is not re-derived here. |
| The AT's four `.catch(function () {})` calls | Swallowed failures (C3) | All four wrap a best-effort side channel: `navigator.share` / `clipboard.writeText` (`:5919`, `:5925`) and the server *mirror* writes for a state whose home is local (`:11882`, `:11886`). A rejected share is a user cancel, and the mirror writes are re-derived from local state on the next read; C3's subject is a failure presented as success. |
| `_atPackedKeys` / `_atWornKeys` preferring the bridge but falling back to a private reader | Two implementations of the packed map | The fallback is scoped to pre-boot and tests and is the same normalized-key rule (see the `:4245-4300` note); it is the *writes* that violate ownership, and those are D34. |

---

## 21. Open questions and the natural follow-ups

Ordered by how much they improve the document rather than by size.

**1. Generate §5.2 instead of maintaining it by hand.** The table is a join of six machine-readable
baselines with the fixture's ownership contract, and every number in it is derivable. A script
(`scripts/audit-plugin-debt.mjs`) that reads the baselines, resolves each file to its declared
owner, and emits the table would make the ledger self-updating as debt is paid down — the one
part of this document that can rot without anyone noticing. Two requirements, both learned while
writing this section: it must key on the **declared owner** (§4), never on a path substring, or it
silently moves findings between plugins; and it needs an **anti-no-op floor**, the way
`scripts/audit-coordinate-pair-ownership.mjs` has one — a sweep that finds nothing, or an owner
that loses its rule, must fail rather than report a clean tree.

**2. Audit stages 3–5.** Sixteen plugins remain, in three batches (§7.9). Each is a self-contained
addition to §6's shape, and each is cheaper than stage 2 was, for a reason stage 2 demonstrated
rather than asserted: the seeds are the least reliable part of the exercise. The `tripDialer` seed
named 38 raw storage accesses and produced two findings that are about a missing writer and a wrong
field dialect (D14, D15); the `history` seed named three files and produced one accessor family of
sixteen sites (D26). Read the seeds as a place to look, then run the eleven classes over the files
as if the seed did not exist.

**3. Decide what `statusBar`, `ultralight` and `mock` are.** All three declare no surface at all
(§5.1). Each is either a deliberate pure gate — in which case the fixture should say so in a
comment the way other empty-surface entries do — or an unfinished wiring. This is a product
decision, not a defect, and it belongs in the fixture's own comments rather than in a bug list.

**4. Check the widget gallery's display maps against the fixture.** `__WIDGET_PLUGIN_ICONS` declares 28 keys and three of them
(`nutrition`, `hydration`, `trends`) are not plugin ids; `__WIDGET_PLUGIN_LABELS` declares 18 and
is missing 7. `audit:widget-plugins` validates the `pluginId` on catalogue entries but not the keys of
these two maps, so the drift is currently invisible. Widening that gate is a small, self-contained
change — and it is the kind of check that would have caught D5's dead family years earlier.

**5. Verify D1 in the running app before shipping the refusal.** Every claim in §6 D1 is
established from source, and the store behaviour is not in doubt — but whether a user *sees* the
loss (a photo, a brand, a tag going blank) depends on how many fields the create form re-supplies,
and that is a live-app question. PR-SEP-2 carries the probe: create an item with a full field set,
then create a second with the same name and only a weight, and compare the row before and after.

**6. Ask whether two same-named rows already exist in any user's data.** D3's ghost requires a
rename collision to have happened already, and D1's overwrite does not create one. If a
reconciliation query finds any user with duplicate Master Gear names, PR-SEP-2 needs a one-pass
merge alongside the guard — and the merge needs its own rollback story, because it deletes rows.

**7. Unify the wipe lists, because there are now three and two of them have leaked.** The Active Trip’s
`AT_ACTIVE_TRIP_KEYS` (23 keys, D39), the login boundary’s list (`src/auth/Login.html`) and
`TripDialedStorage.resetOwned()`’s registry all answer “what does an account/trip own?” in different
files, and this audit has now found the same failure in two of them — D31 (12 of the designer’s 13 keys
in neither list) and D39 (a key cleared by a mount that the teardown list does not name). The follow-up
is one table with one test per boundary, which is the shape D39 already asks for in miniature.

**8. Give the Trip Designer a declared surface list, or say it has none.** The fixture declares one surface for
the whole family (`system` → `.td-inspector`), while the designer owns the draft every trip surface reads, 23
modules and a 10k-line template — so the ownership check in `audit:widget-plugins` cannot see it, and D27–D33
live in a module no plugin claims. The decision is whether the designer becomes its own entry (with the draft as a
declared key) or is explicitly exempted with a comment; both are better than the current silence, and §7.5 D21
already has the registry check that would enforce it.

**9. Re-open the hand-off spec's GP-7 row (§24.15).** Shipped one day before this audit, its second option promises a
parallel item that the store cannot hold and the code does not create (D4). The spec should be
corrected in the same change as the prompt copy, so the series does not carry a promise the app
cannot keep.

**10. Decide whether a surface may read `window.i18nDict[key]` at all.** D41 shows two routes coexisting on one merged object — the dashboard family's nested accessor (`_dialogT`) and the
canonical `resolveText`/`lookupKey` chain — and both work only because the merge accepts both shapes.
Whatever PR-SEP-24 chooses, the decision belongs in `AGENTS.md` §5.5 with the shape stated, because
otherwise the third page to add a dict adds a third shape and the next audit re-finds this section.

**11. Take the four decisions the specs now name.** §25 is complete (54 specs, of which §25.29–§25.35,
§25.36–§25.42, §25.43–§25.47 and §25.48–§25.54 came last), and four of them are
written around a choice only the product can make: PR-SEP-14 (does `slot-trends-at` get a widget or
do its four declarations go), PR-SEP-17 (is the server draft authoritative on load, or is the local
draft primary with the server as recovery), PR-SEP-23 (are the fixture's `active` arrays validated or
are they documentation) and PR-SEP-26's sibling in §21 item 4 (the gallery's phantom plugin keys).
Each is the first line of its spec, so the writing is done and the choosing is not.

**12. Decide whether a failed boot is allowed to restart itself (§11 D53).** The watchdog in §25.33 tells the
user the app has stopped moving; it does not try to move it, because a boot retry is a product decision with
a real cost (two accounting paths, two chances to double-fire a first-run dialog) and the offline outbox is
deliberately the only queue. The alternative — a single automatic retry of the boot RPC after the threshold,
then the state — is defensible and is not specified here. Either is better than today's silence, but only one
of them is right, and it is not a coding question.

**13. Decide what the offline-support setting is for (§12 D59).** Today it governs what the app *serves* from
cache and nothing about what it *stores*: registration is unconditional, the worker cannot read the setting, and
turning it off leaves a device that keeps filling with shell modules, backdrop artwork and route tiles the user
has just said they do not want. PR-SEP-38 lists three shapes — skip registration, message the worker and stop its
write paths, or relabel the setting as a *use* preference — and only the third is a copy change. The audit does
not choose, because the question is what the setting promises, not how it is implemented.

**14. Decide which window a route's offline copy is stored at, and say it once (§13 D64–D66).** The fixed
12–16 band is a *detail* contract (five levels of street-level tiles) and the fitted band is a *coverage*
contract (one warm of a whole trip). Both are defensible, they are not interchangeable, and the app
currently applies the first to a route's badge and the second to the same route's card — measured, for a
300 km trip they share no tile at all. PR-SEP-43 chooses the fitted window and PR-SEP-45 makes the area
path agree with it; the alternative — keeping 12–16 and refusing to offer a download for anything larger
than one warm — is a product answer the audit does not take, because it would remove offline maps from
exactly the trips that need them.

**15. Decide what a screen change should look like, now that it can have two halves (§14 D72–D73).**
The audit specifies a cross-fade — the outgoing view kept for the length of the entrance, both animated on a
wrapper element rather than on the scroll container. That is one answer. The other is a *shared-element*
navigation (the trip card becoming the trip header), which is a bigger change with a real cost in DOM
ownership and no support in the app today; a third is to keep the entrance-only slide and state its direction
without pretending it is a transition. PR-SEP-49 takes the first because it is the only one that also fixes
the measured `position: fixed` jump, but the choice of what a navigation *reads* like is a design decision,
and the section does not take it.

**16. Does the app have one answer to "which language is this"?** Four detectors exist — `tdGetLocale()` (the shell and
`js/i18n-bridge.mjs`), `window.__tripDesignerLocale` (`js/views/trip-designer/misc-utils.mjs:204`),
`_nearEventsConfigDetectLocale()` (`src/panels/CelestialOutlookConfigPanel.mjs:80`) and the two per-view dictionaries’
own reads — and two dictionary shapes (`{en:{…}, es:{…}}` in `js/i18n-dict.mjs`, `{key:{en, es}}` on `window.i18nDict`).
§15 could not demonstrate a disagreement between them, so it is a question rather than a finding, but the shape of the
risk is the one §15 D80–D81 already names: a surface that resolves through the wrong detector reads the wrong locale,
and the fallback makes it look like a missing translation. The decision is whether the app names one detector and
derives the rest, or states why each exists.

**17. Decide what a cold boot is allowed to cost (§16 D86–D87).** §16 measures ≈17.8 MB and 186 module fetches before the app
is usable, and specifies both halves of a fix: compress what is served (PR-SEP-61, −75% to −82% on the document with no change
to any behaviour) and fetch modules per surface instead of all at once (PR-SEP-62). Those are cheap and have no design cost.
The decision underneath them is what the budget *is* — the audit can record a number and a gate, but whether the target is a
2 MB boot or a 6 MB one is a product choice, and it depends on which surfaces are allowed to arrive late: a lazy Map panel is
a real delay on the one screen a user opens to look at a map. The section states the measured baseline and one way to make it
fall; it does not set the target.

---

## 22. Part II — the absorbed documents and PR specs

Everything this audit's family used to be spread across now lives in this one document. Three sets
of files were absorbed on 2026-09-29 because they cite each other in a loop and each carried a copy
of the other's facts — which is how the same contract came to be stated three ways and drift.

| Former path | Now | Why it moved |
|---|---|---|
| `docs/gear-surface-inventory.md` | **§23 Appendix A** | It and the consistency audit described one domain and cross-referenced each other by section number; a reader needed both open to follow one finding. |
| `docs/gear-checklist-pack-consistency-audit.md` | **§24 Appendix B** | Same domain, the storage and drift half. Its own `§16` ("who may write the closet") — §24.14 here — is the rule three PR specs amend. |
| `docs/pr-sep-1.md` … `docs/pr-sep-8.md` (**deleted**) | **§25 Appendix C** | Specs whose index is §17 of this document; a spec that lives beside its own index is the file that goes stale first. |

**A stub is kept only while a document outside this one links to it.** The two gear documents still
exist as pointer stubs for that reason — `docs/widget-session-isolation-audit-2026-09.md` names the
consistency audit among its related work, and the inventory is reachable from it — and each contains a
title, a line saying it was absorbed, and a pointer here, re-pointed to §23/§24 with §23.11 and
§24.14/§24.15 inside them. The **eight `docs/pr-sep-*.md` files were
deleted on 2026-09-29**: nothing outside this document referenced them (verified with a repo-wide
`grep` across `docs/`, `src/`, `js/`, `scripts/` and `package.json`), so the stub was a second copy of
nothing and §25 is now their only home. Edit the appendix, not the stub.

**The numbering rule.** An absorbed document keeps its own section numbers, prefixed by its
appendix: the consistency audit's `§15` reads **§24.14**, the inventory's `§11` reads **§23.11**. All
whole-document cross-references were rewritten, so no number means two things: the inventory appendix
runs to §23.11 and the consistency appendix to §24.15, and a bare `§16` inside §24 is
`docs/gear-optimizer-engine.md` §16, which stays a separate document. **The body has grown six times
since the absorption.** §11 (bootstrap, the loading indicator and the skeleton layer), §12 (offline mode
— the cache, the queues, the resets and the gate), §13 (the route surfaces and the offline cache), §14
(motion — the transitions between screens, modals and panels), §15 (the copy, the tokens and the
handoffs) and §16 (performance — the bytes shipped, the work at boot and the work while idle) were
added on 2026-09-29 and are specified in §25.29–§25.35, §25.36–§25.42, §25.43–§25.47, §25.48–§25.54,
§25.55–§25.59 and §25.60–§25.66, so the body now runs to §16 and the appendices below are §23–§25. A
citation written before any insert still lands if it names the section: the PR index is §17 (it was §12
when the absorption note was written), the reconciliation notes are §18, the evidence log is §20 and the
open questions — where the old §16-family citations pointed — are §21. The one number that deliberately
did not move in any pass is the engine's own §16 (a section of `docs/gear-optimizer-engine.md`, not of this
document).
document).
own §19.

**What deliberately stays outside.** `docs/gear-optimizer-engine.md` is the engine's own decision
order, cited as canonical by `AGENTS.md` §8 and by the code comments that enforce it — it is a
contract document, not a defect ledger, and folding it in would break the pointer `AGENTS.md`
depends on. `docs/gear-logic-manager-business-logic.md` and `docs/gear-duplicates-to-sell.md`
describe behaviour and data rather than this audit's eleven classes. `docs/offline-capability-audit-2026-09.md`
stays outside for the same reason §12 audits around it: it states the offline *policy* — what may be cached, per
scope — that §12 checks the implementation against, and §12 cites it rather than restating it.

**What was a gap, and is closed.** When the absorption happened, §25 held eight subsections (one per
absorbed spec file) while §17's index promised twenty-eight. The other twenty — PR-SEP-9 … PR-SEP-28
— were written into §25.9–§25.28 on the same day, so every row of the index now has a spec. Nothing
about the series is a promise in a table any more; the index and the specs are in one file, and the
gate that keeps a spec from drifting from its finding is the index row itself. The offline section’s
seven — PR-SEP-36 … PR-SEP-42 — were written the same day and are §25.36–§25.42, the route-surface
section's five — PR-SEP-43 … PR-SEP-47 — are §25.43–§25.47, the motion section's seven —
PR-SEP-48 … PR-SEP-54 — are §25.48–§25.54, the copy/token/hand-off section’s five —
PR-SEP-55 … PR-SEP-59 — are §25.55–§25.59, and the performance section’s seven —
PR-SEP-60 … PR-SEP-66 — are §25.60–§25.66.

---

## 23. Appendix A — the gear surface inventory

> **Provenance.** Absorbed verbatim from `docs/gear-surface-inventory.md` on 2026-09-29; that path is
> now a pointer stub. The numbering is this document's own, so the former `§11` reads **§23.11**, and
> a reference to "the audit" inside this appendix means **Appendix B (§24)** — the former
> `docs/gear-checklist-pack-consistency-audit.md`. The body (§0–§17) did not move.

A checkable inventory of every surface that states something about the pack:
**which of the four jobs it serves, what it prints today, and the one fact it
should own.** Claims name the file and function that produces them, so they can
be checked rather than trusted.

Reviewed 2026-09-29 against the working tree, read-only. Line numbers are anchors
from that read; the function names are the durable reference, because these files
are edited concurrently.

### What this appendix owns, and what it does not

This appendix and **Appendix B (§24)** — the former
`docs/gear-checklist-pack-consistency-audit.md` — describe
the same domain. The division is deliberate, and neither may restate the other:

| Question | Owner |
|---|---|
| **Which job is this surface for, and what does it owe?** | **§23** (its §23.3 and §23.6) |
| Where does each fact live, and what is its storage contract? | §24.3 |
| Which list is the canonical one to count? | §24.3.1 |
| What contract has drifted, and what was fixed when? | §24.5, §24.9, §24.11, §24.12, §24.13 || Which surfaces exist at all, and where do they render? | §24.2 — which now carries this appendix's S-numbers in a **Job** column, pointing back here for what each
one owes |

Where the two disagree about a stored fact, §24.3 wins. Where
they disagree about a surface's purpose, this appendix wins. If a change makes
one of them wrong, it is wrong in both until both are updated.

---

### 23.1 Why this appendix exists

§24.1 counted the problem in modules: packed-state read by at
least **fifteen** modules, written by **four**, summarised by **six**
independently written "how packed is it?" computations. This is the same problem
counted by **screen**.

The user-visible symptom class here is different from the audit's, and it is not
about wrong numbers — those are §24.5. It is that **the same trip
states its pack differently depending on where you look, because no surface
declares its job.** Three consequences, all observed in the tree:

- The surface on screen during a live trip states something true only *before*
  departure (finding **F1**).
- The one question a live trip actually asks — what did I carry that I never
  used? — has **no surface on the canvas** (finding **F2**).
- One fact is rendered four ways, three of them co-resident (finding **F3**).

Nothing here is a storage or correctness bug. It is an ownership gap: the pack
has one engine and eight surfaces (plus the two Pack Weight surfaces the audit
records), and the surfaces were each built for a moment in the trip without a
table saying which moment belongs to whom.

---

### 23.2 The four jobs

Every gear surface serves exactly one of these. If a surface cannot say which,
it should not exist.

| Job | The moment | The state that proves it | What "done" means |
|---|---|---|---|
| **Plan / pack** | before departure | `td_gear_checklist` is being written; rows toggle | the list matches what you intend to carry |
| **Gate** | the last minute before departure | `td_active_trip_confirm_state.packedComplete` | Start Trip unlocks |
| **Audit** | during the trip, and after it | `td_gear_used_state` (`{ [name]: bool }`) | you know what you carried and never used |
| **Report** | after confirmation, or off-device | the pack projection at a point in time | the pack can be read (or printed) without the app |

The audit job is the one the app under-serves: it is the only job whose state
key exists (`td_gear_used_state`) with a surface reachable from exactly one
place.

---

### 23.3 The inventory

Sizes are lines, from `wc -l`, to make the maintenance cost visible.

| File | Lines |
|---|---|
| `src/panels/GearOptimizerPanel.mjs` | 7,297 |
| `src/views/widgets/GearPackWidget.mjs` | 5,759 |
| `src/views/widgets/GearPackCore.mjs` | 4,111 |
| `src/views/widgets/GearPackRender.mjs` | 1,783 |
| `src/views/widgets/GearWeightWidget.mjs` | 782 |
| `src/views/widgets/GearPackEditModal.mjs` | 678 |
| `src/components/TripDialerCompanionCard.mjs` | 593 |
| `src/views/widgets/GearCategoryWidget.mjs` | 413 |
| `src/views/widgets/GearPackFullWidget.mjs` | 244 |

§24.2 is the surface list; the S-numbers below are this
document's stable handles for the same surfaces, so either document can point at
one without repeating the other.

#### S1 — Gear Pack card

`GearPackWidget.mjs`. Hosts: the Active Trip focus grid `#slot-gearpack-at`
(`span-2`, `data-widget-tint="red"`, `ActiveTripView.mjs:1381`, mounted with
`{ showConfirm: true }` and re-mounted on every confirm-state sync), the dashboard
`#slot-gearpack`, and the two secondary grids. **Four renderings from one file**:

| Rendering | Selected by | States |
|---|---|---|
| **mini** | the registry's `mini` widget state | `gpMiniReading` → `N/M packed`, plus `Gear not confirmed yet` / `N recommended items not packed` |
| **interactive checklist** | default | weather banner, strategy control, rows, confirm bar, mini preview |
| **v1 summary** | `isSummary` on a non-AT slot | Total Pack / Base Wt / Worn Wt / Consumables tiles, plus per-category chips |
| **v2 summary** | `_gpSummaryV2` — requires `slotEl.id === 'slot-gearpack-at'` | status pill (`empty` / `missing` / `daytrip` / `packed`), the same four weight tiles, a `Missing — REQUIRED` section, then role-grouped rows |

`isSummary` is one predicate (`GearPackWidget.mjs:2712`): `mode === 'summary'`,
`readOnly`, the dashboard slot, a secondary-grid slot, or
`showConfirm && packedComplete && !forceEdit`.

**Job: plan/pack** — and, because confirmation flips it to the v2 summary, the
**gate** and half the **report**.

#### S2 — Edit Pack modal

`GearPackEditModal.mjs` plus `_gpMountEditModalCanvas` (`GearPackWidget.mjs:1830`).
Body-level overlay with a focus trap and an inert background.

- Segments: `GP_EDIT_SEG_MODES = ['edit', 'deadweight', 'summary']` (`:1603`).
- Availability per phase (`_gpEditSegState`, `:1606`):

| Trip phase | segments offered | opens on |
|---|---|---|
| pre-deploy | `edit` | `edit` |
| active | `edit`, `deadweight` | **`deadweight`** |
| complete | `deadweight`, `summary` | `summary` |

- Footer: `gw-progress-card` — status line, track, `Pack All n`, `Unpack All n`,
  `Summary`, and the Confirm CTA (`GearPackEditModal.mjs:304`).
- Right-hand companion: the Weight card plus the Category Distribution widget,
  re-rendered on every dead-weight toggle.

**Job: plan/pack + gate + audit.** The only surface that can flag dead weight
today. The phase decides what it opens on, which is the honest reading of what
the trip is for.

#### S3 — AT gear side panel, titled "Gear Pack Companion"

`#at-side-gear-panel`, `ActiveTripView.mjs:1552`. Three collapsible cards, mounted
by `atMountGearSideWidgets()` (`:13476`):

| Card | Widget | States |
|---|---|---|
| Weight Breakdown | `GearWeightWidget` | BPW hero, UL badge, carried/worn/consumable bars, `Confirm gear packed (x/y)` |
| Category Distribution | `GearCategoryWidget` | per-category weight share |
| Hydration & Nutrition | `HydrationTrackerFull` | the derived water / food / electrolytes rows |

**Job: report** (measurement). Nothing here edits anything.

#### S4 — Rail full panel

The `gear-checklist` panel id (`RailMounts.mjs:318`, plugin-gated on
`gearManager`) → `GearPackFullWidget.mjs`. Panel head: 🎒 title, a `--/--` badge
read from `gearPackChecklistProgress()`, a 🖨️ PDF button. Body: delegates to
`window.mountGearPackWidget` (`:146`), with a `MutationObserver` (`:171`) keeping
the head badge in step.

**Job: plan/pack** — the same one as S1, in inspector chrome.

#### S5 — Pack Summary modal

`_buildPackSummaryModalHtml` (`GearPackRender.mjs:338`). In Bag / Worn / Consumed
/ Total ribbon, category sections, footer `Print / PDF`, `Copy Checklist`, `Done`.
Reached from the pack card's progress bar, the Gear Weight card
(`GearWeightWidget.mjs:739`) and the Gear Optimizer — one builder, three hosts.

**Job: report.** It is the **only** surface that can leave the device.

#### S6 — AT wrap-up "Gear & Audit"

`ActiveTripView.mjs:1054` (markup), `:7745` (hydration). Card badge `⚠️ Review` →
`⚠️ n Unused` → `✓ Audited`; pill `Audit: Dead weight` → `n unused items` →
`Verified ✓`; CTA `Audit Gear →`.

**Job: audit** — the only place on the canvas that names the job at all.

#### S7 — Trip Dialer companion

`TripDialerCompanionCard.mjs` (`renderCompanionCardHtml`; inputs gathered by
`collectCompanionParams`). Pill (`Completed` / `On Trail` / `{pct}% · {n} to
review` / `{pct}% Ready`), the percentage, a track, a micro-radar of Route /
Weather / **Gear** / Pitch / SOS dots, the blocker line, and cells for Departs /
Window / Crew / **Gear** — where the Gear cell reads `{packed}/{total} pkd`.

**Job: gate.** It is a departure-readiness card, and its Gear pillar answers "may
I go?", which the fraction does not.

#### S8 — Progress fragments

| Fragment | Reader | Prints |
|---|---|---|
| hero tool chip `#sc-gear` status | `atGearToolStatus()` → `atGearPackCounts()` (`ActiveTripView.mjs:10052`) | `20/68 packed` |
| hero stat chip | `at-hero-gear-packed` (`:986`, hidden without a count) | `N/M` |
| rail tab pill | `_readGearPackRailStatus()` + `refreshDeployedToolStatuses()` (`RailMounts.mjs:1670`) | `Not packed` / `Partial` / `Packed`, plus the pair in the aria-label |
| weight card confirm button | `GearWeightWidget` | `Confirm gear packed (x/y)` |
| full-panel head badge | `GearPackFullWidget` | `--/--` or `N/M` |

**Job: report**, in fragments — and this row is where F6 lives.

§24.2 additionally records two surfaces **not re-reviewed here**:
the Pack Weight inspector panel (`PackWeightSummaryFullWidget`) and the Pack
Weight dashboard card (`PackWeightSummaryWidget`). Both are read-only pack-weight
reports, so they belong to the report job; their internal renderings are the
§24.2's business, not this appendix's.

---

### 23.4 The overlap matrix

Where the same fact is stated. "Statements" counts separate DOM statements, not
surfaces — several surfaces render two. This is a different count from the
§24.1, which counts **code readers** of packed-state, not places the
result is printed; neither number replaces the other.

| Fact | Stated by | Statements |
|---|---|---|
| **packed / total pair** | S1 meta badge, S1 mini preview, S1 v2 status line, S2 footer (`n of m Packed (pct%)`), S3 weight confirm button, S4 head badge, S7 gear cell, S8 hero chip, S8 hero stat, S8 rail pill | **10** |
| **weight split** (Total / Base / Worn / Consumables) | S1 v1 tiles, S1 v2 tiles, S3 Weight card, S5 ribbon | **4** |
| **category distribution** | S1 v1 category chips, S3 Category card, S5 category sections | **3** |
| **the confirm gate** | S1 confirm CTA, S2 footer CTA, S3 weight card CTA | **3** |
| **missing / REQUIRED** | S1 v2 `Missing — REQUIRED` section, S1 advisory line, S2 dead-weight scope copy | **3** |
| **not-in-closet** | S1 row badge (`.gp-badge-missing`), S1 advisory (`gw-ghost-warn`), optimizer chips — one purple identity | one colour, three homes |

On a live Active Trip with the side panel open, **the weight split is on screen
three times at once** (S1 v2 tiles, S3 Weight card, S3's BPW hero) and the packed
fraction twice (S1 status, S8 hero).

---

### 23.5 Findings

Each finding is a statement about a surface's **job**, which is why they live
here and not in the audit: none of them is a wrong value, a lost write or a
storage-contract breach. Where a finding does touch a stored fact, it says so.

#### F1 — The live-trip card states a pre-departure fact

`_gpEditSegState('active').def === 'deadweight'` (`GearPackWidget.mjs:1606`), and
S6 calls the trip's gear job "Dead weight review". But the card actually on screen
during a live trip is the **v2 summary**, and every one of its four states is a
packing state:

- `empty` → `No items in your checklist yet` / `Add gear in Edit Pack to start packing`
- `missing` → `{n} REQUIRED items still need to go in the bag`
- `daytrip` → `No pack needed for this day trip`
- `packed` → `{packed} / {total} items packed for this trip` / `{w} total pack weight`

(`buildGearPackSummaryV2Model` `GearPackRender.mjs:1527`;
`_buildGearPackSummaryV2Html` `:1668`.)

Two surfaces in the same app disagree about what a live trip is for, and the one
with the most screen space answers a question the trip has already answered.
**Read from source, not browser-measured** — the predicate and the four strings
are verified; the claim that this is what the user sees on a live trip rests on
the `isSummary` path, not on a screenshot.

#### F2 — The audit job has no canvas surface

`td_gear_used_state` exists (§24.3), S2's `deadweight` segment writes
it, S6 reports its result on the wrap-up hub — and nothing on the Active Trip
canvas during the trip states or edits it. The job with the weakest surface
coverage is the one whose data is trip-specific and therefore **unrecoverable
after the trip**: you can re-pack from the closet, but you cannot re-remember
that you never put the stove on.

#### F3 — One weight split, four renders

S1 v1 tiles, S1 v2 tiles, S3's Weight card, S5's ribbon. Three of the four come
from the same numbers (separate `baseG` / `wornG` / `consG` walks that each
recompute the same loop). Presentation duplication only — no number is wrong —
but it is why "which one is the real weight?" is a question a user can reasonably
ask.

#### F4 — Two components are called a companion, and the wrong one prints a fraction

S3's panel is literally titled **"Gear Pack Companion"**
(`ActiveTripView.mjs:1555`); S7 is the *other* companion (the Trip Dialer
readiness card), and the two merge in any conversation about "the gear
companion" until someone looks. Then S7's Gear **cell** prints `{packed}/{total}
pkd` — a further fraction — while S7's Gear **pillar dot** and its blocker line
are about the **departure gate**. One card, two different facts about gear, only
one of which is its job.

#### F5 — The rail full panel is a pass-through

`GearPackFullWidget.mjs` is 244 lines whose unique content is: the PDF export, a
copy of the pair in the panel head, and the `MutationObserver` that keeps that
copy honest. Its body is S1. The panel therefore costs a widget, an observer and
a fourth pair statement to add printing to a surface that already exists — the
same observation §24.11.2's drift note made about duplicated toggles.

#### F6 — Two non-canonical packed counts remain

`gearPackChecklistProgress()` is the canonical seam, and S4's own header says so
("The panel-head badge states the CANONICAL checklist pair … the only answer to
'how packed is this pack'"). Two readers still don't:

- **`atGearToolStatus()`** (`ActiveTripView.mjs:10052`) takes its total from
  `atGearPackCounts()` (`packed + unpacked`). On a fresh trip the canonical pack
  list falls back to the owned closet (§24.3.1 and §24.4), so the
  hero chip states a closet total: the reported **`20/68 packed`**, where 68 is
  the whole closet. Its required/missing half *is* checklist-aware
  (`lastApiResult.totalList` plus `td_gear_checklist`), so one chip states two
  different universes in one label.
- **`_readGearPackRailStatus()`** (`RailMounts.mjs`) filters its own key set with
  its own fallback rather than asking the seam.

§24.3.1 already states the rule these two break: every count
surface must use the canonical pack list. **This is the one finding here that is
also a correctness bug**, and §24.5 is where its fix belongs when
it lands.

#### F7 — "Summary" has three designs, and the modal's Summary tab reaches the wrong one

S1's v1 card, S1's v2 card, S5's modal. The Edit Pack modal's `summary` segment
mounts `{ mode: 'summary', readOnly: true }` into its own canvas
(`GearPackWidget.mjs:1835`) — the **v1 card** — so the only summary design that
can leave the device (S5, with `Print / PDF` and `Copy Checklist`) is not the one
the Summary tab shows. The tab named for the report is the one place the report
is not.

---

### 23.6 The target contract

One line per surface, stated as an acceptance test for any later work. This is
the table §24.2 should be read against: the audit says where a
surface renders, this says what it owes. The closet hand-off that S2's row
depends on is §23.11.

| Surface | Should show | Should not |
|---|---|---|
| **S1 AT card** | the phase's job, driven by `_gpEditSegState`: checklist (pre-deploy) → **dead weight** (active) → audit result (complete) | a packing statement on a live trip |
| **S1 dashboard card** | the current v1 summary (tiles plus category chips) | a checklist |
| **S2 Edit Pack modal** | the **act** surface: pack, confirm, flag dead weight — one `deadweight` segment, one footer action set | the summary *card* (use S5's body) |
| **S3 side panel** | **numbers only**: BPW and the UL delta, hydration | a third copy of the weight split; a planning view on a live trip |
| **S4 rail panel** | the **read** surface: summary plus print | a second place to pack |
| **S5 Pack Summary modal** | the single report design, everywhere a report is offered | — |
| **S6 wrap-up card** | the audit's result, and a deep link into the `deadweight` segment | a second dead-weight UI |
| **S7 Trip Dialer** | the **gate** ("Gear confirmed", or the blocker count) | a packed fraction |
| **S8 fragments** | one pair, from `gearPackChecklistProgress()` | a private count, or two universes in one chip |

---

### 23.7 Follow-ups this implies (not implemented)

Sequenced so each one is independently shippable.

**Status:** the strategy control (chip + radiogroup popover, Apply + Undo, the
`manual` absent-key default) and the closet hand-off (§23.11) are all **landed**; the
weather window is **blocked** on a browser probe against the built app. The nine `pr-gp-*` spec files have been deleted, so for the landed parts the CODE is
the record. What follows is the remaining queue.

1. **One packed fraction, enforced** (F6 — the only item here that is also a
   correctness bug). Point `atGearToolStatus()` and `_readGearPackRailStatus()`
   at the seam, and add a blocking gate — in the shape of
   `audit:gear-storage-ownership`, baselined, with an anti-no-op floor — that
   fails when a production module produces a packed/total pair outside the
   owner. Cheapest change, and it retires the `20/68` class permanently.
2. **Dead weight becomes a real audit** (F2). It is currently a flat list of
   icon + name + weight + toggle (`renderGearPackDeadWeight`,
   `GearPackEditModal.mjs:63`) with a headline of `Dead weight: None` / `N items
   unused`. Group and order by category, caption the subcategory, open the shared
   item-details popover on tap, keep the rows compact — and give it a headline
   worth reading: the unused weight as a share of what was carried.
3. **The AT card becomes phase-aware** (F1, F2). Reuse `_gpEditSegState` so the
   live trip's card is the dead-weight audit and the finished trip's card is the
   audit result. No new persisted state.
4. **One summary design** (F7). The modal's `summary` segment mounts S5's body;
   the v1 card retires from the modal.
5. **Split act from read** (F5). The modal acts; the rail panel reads.
6. **The side panel states numbers only** (F3). Keep Weight and Hydration; drop
   Category Distribution as a planning view with no live job; stop the v2 tiles
   restating the Weight card.
7. **Two companions, two names** (F4). One component called a companion; S7's
   Gear cell states the gate.

Ordering: 1 and 2 are independent; 3 depends on 2 having a shape worth showing;
4, 5, 6 and 7 are each self-contained.

---

### 23.8 What is sound, and must be protected

Consolidation must not undo these:

- **One storage owner.** Every pack key is read through `GearPackCore`'s seams
  (§24.3). The surface count is a presentation problem, not a
  second-writer problem.
- **One progress seam.** `gearPackChecklistProgress()` is the right answer to
  "how packed is it?" — the defect is that readers bypass it, not that there are
  several seams.
- **One phase answer.** `_gpTripPhase()` asks `atDeriveTripState` first and
  self-heals a fresh draft beside a finished trip. F1 is a *failure to consume*
  this table, not a fault in it.
- **Shared renderers, not copies.** `gpMiniPreviewHtml` / `_gpSummaryFrame` build
  the mini reading for both summary variants; `_buildPackSummaryModalHtml` serves
  three hosts; `GearItemDetail.css()` is appended by both the pack and the
  optimizer. Copies get fixed once.
- **One identity colour.** Purple means not-in-closet across rows, badges, the
  advisory and the optimizer chips.
- **The confirm gate is stated once per surface that can act on it** — three
  surfaces may legitimately state it, because all three can complete it.

---

### 23.9 Not decided here

- Whether Category Distribution survives on any surface (7.6 assumes it survives
  on the dashboard, where planning happens).
- Whether the dashboard keeps the v1 card or adopts the v2 design with different
  copy (7.4 assumes it keeps v1).
- Whether the live-trip card should *also* flag items without opening the modal
  (F2 is about a missing surface; a card that only reports would already satisfy
  §23.6).
- The Conditions day-tab (NOW / tomorrow) and the pack's weather window are
  the weather-window spec's, not this appendix's.

---

### 23.10 How to check this appendix is still true

Every claim above is a pointer, so the checks are mechanical:

- **Sizes**: `wc -l` on the nine files in §23.3.
- **Surfaces and jobs**: the three sweeps that produced §23.3 and §23.4 —
  `gearPackChecklistProgress` / `_packedKeySet` / `_readGearPackRailStatus` for
  the pair producers; `gp2-tile` / `gw-bpw` / `summary-metric-box` for the weight
  split renders; `gp-badge-missing` / `gw-ghost-warn` / `gop-b-missing` for the
  not-in-closet identity.
- **The phase table**: `_gpEditSegState` in `GearPackWidget.mjs` — if its
  `def` values change, F1 and §23.6 change with them.
- **Line references**: anchors from the 2026-09-29 read. Function names are the
  durable reference; re-resolve the numbers rather than trusting them.

§23 and §24 describe one domain, and the "What this appendix owns" section above is the
split. If a change makes §23 wrong, re-read §24.2
before editing either — a surface added in one but not the other is exactly the
contradiction this pair exists to prevent.

---

### 23.11 The closet hand-off boundary (decided 2026-09-29)

The pack may **launch** the closet's editor. It may never **be** it. This section
records where that line is, why, and what the pack is allowed to do about an item
it does not own.

It is a contract about jobs (§23.2), not about storage — the key-level consequences
are recorded in §24.14.

#### 23.11.1 What the pack does today

Every closet mutation reachable from the pack is a hand-off to the closet's own
dialog, pre-filled by the pack:

| Affordance | Seam |
|---|---|
| `+ Add to Closet` on an unowned recommendation row | `globalShowAddGearModalWithPrefilledItem(prefill, cb)` |
| `+ Add to Closet` on a ghost row (the popover's action row) | the same seam; the save callback deletes the ghost entry |
| create from the swap drawer | `globalShowAddGearModalWithPrefilledCategory(cat, cb)` |
| `Edit` in the item-details popover | `globalShowEditGearModal` |
| `+ Subcategory` / `+ Category` on an empty group chip | the same create journey, category pre-filled |

`prefill` is a real object — `{ name, category, weight, bestForTemp,
bestForActivity, subcategory }` — and the pack fills as much of it as it knows:
the row's SUGGEST entry contributes grams, rated conditions, activity span and
layer (`GearEditDialog.html:1918`). The dialog opens in CREATE mode regardless of
the pre-filled name, because the caller sets `_forceCreate: true`
(`GearEditDialog.html:1966`) — which is also how the pack's `Edit` and the
closet's `Save Changes` stay distinguishable.

Nothing in `GearPackWidget.mjs` or `GearPackRender.mjs` writes closet data. The
pack's import list is the proof: closet *readers* (`_getAllClosetItems`,
`_getOwnedClosetItems`, `_getGearItems`) and pack-scope writers only.

#### 23.11.2 The one gap: the advisory's ghost list is a dead end

The backpack advisory's warn row (`gw-ghost-warn`) is right about the fact and
offers exactly one action — **View all** — which opens `_gpGhostSummaryHtml`
(`GearPackRender.mjs:751`). That modal lists each ghost's name, category and
weight and offers **only Close**. A user who reads "2 packed items not in your
gear closet yet", opens the list, and decides to fix them has to close it, find
each row in the (filtered, scrolled) checklist, and use the row action instead.

So the coverage is: unowned recommendation rows ✓, ghost rows ✓, the advisory's
own list ✗.

#### 23.11.3 The rules

| # | Rule | Why |
|---|---|---|
| **R1** | Every unowned row offers the same `+ Add to Closet`, opening the same pre-filled dialog — including each row of the advisory's ghost list. | One action, one destination. A list that only reports a problem the app can fix in one tap is a dead end. |
| **R2** | Creating from the pack **warns when a normalized name is already owned**, and offers to pack the existing item instead. | A closet row is a bigger object than a pack row (category, subcategory, temp rating, weight type, activity, brand, notes) and the pack's matching is name-keyed: a near-duplicate (`Puffy Jacket 🧥` vs `Puffy Jacket`) makes the canonical matcher report a ticked item as unpacked — the failure class §24.3.1 exists to prevent. The create path is an **append** with no uniqueness check, client or server. |
| **R3** | The affordance is **gated on the confirmation**, not on the calendar: it is offered while the pack is not confirmed, and withheld once it is. | Confirming is what makes the pack the trip's record; a closet write reopens that confirmation by design (`_writeChecklist` → `_invalidateGearConfirmation`). Packaging creation inside a surface whose states are "before the gate / after the gate" keeps one meaning per moment. Because any pack change unconfirms the pack, the affordance returns exactly when the pack is editable again — the rule is self-consistent rather than a second, competing phase test. |
| **R4** | The pack may never: be a second closet editor, promote a pack weight edit into the closet, or author engine rules/overrides. | Weight has two meanings on purpose (`td_gear_pack_weight_overrides` is pack-scope; the closet owns the item's own grams). Engine rules are declared read-only data (`fixtures/gear-optimizer-engine.json5`, mirrored by `GearKit`), and the rules-based editor is retired. Disagreement with the engine is expressed by the strategy mode, by not packing the row, or by swapping it — never by authoring an override in the pack. |

#### 23.11.4 The adoption contract

After a create-from-pack save, all five of these must hold. They are the
acceptance test for R1, and the reason the hand-off is worth keeping:

1. the **ghost entry** (`td_gear_packed_missing[name]`) for that name is gone;
2. the row's **packed tick** survives (the item is in the pack, now backed by a
   real closet row);
3. **used** state (`td_gear_used_state`) is carried onto the new row;
4. **worn** state (`td_gear_worn_state`) is carried onto the new row;
5. the closet's own invalidations ran — the announcement (`td:gear-closet-changed`)
   and the pack confirmation re-open.

The launch is already covered by tests; **the outcome is not**, which is why
the closet hand-off spec exists.

#### 23.11.5 How to check this section is still true

- The three call sites: `open-gear-closet` in `GearPackRender.mjs` (`:1108`,
  `:1268`) and the swap drawer's `data-gp-add-item` in `GearPackWidget.mjs`.
- The one-action-one-destination rule: `grep -n 'Add to Closet' src/` should
  return the row copy only, never a second create path.
- The no-writer rule: `grep -n 'td_gear_closet' src/views/widgets/GearPack*.mjs`
  should return reads only.
- The adoption contract: the suite in `GearPackWidget.tests.js` (the
  `PR-GP-6/7/8: the closet hand-off is self-addressing and gated` group).

---

## 24. Appendix B — the gear checklist & gear pack consistency audit

> **Provenance.** Absorbed verbatim from `docs/gear-checklist-pack-consistency-audit.md` on
> 2026-09-29; that path is now a pointer stub. The numbering is this document's own, so the former
> `§15` ("who may write the closet") reads **§24.14**, and a bare `§16` inside this appendix is a
> reference to `docs/gear-optimizer-engine.md` §16, which stays a separate document. The inventory
> appendix is **§23**.

**Status:** findings audited, eight fixes landed (G1–G8), four open items scoped (O1–O4).
**Scope:** what the *gear pack* actually is during an Active Trip — the packing
checklist, the Item that count it, every surface that displays or mutates it,
and every persistence key involved.

This appendix describes what ships today. It is written for the next person who
touches a gear surface, so it leads with the storage/contract map and then lists
defects with their evidence.

---

### 24.1 Why this audit exists

The gear pack is the most-duplicated domain in the app. Packed-state is read by
at least **fifteen** modules, written by **four**, and summarised by **six**
different "how packed is it?" computations that were independently written
(several with different inputs). Nothing in the tree recorded which surface owns
what, so the surfaces drifted.

The user-visible symptom class: *the same trip reports different pack numbers on
different screens, and some screens report a **different trip's** numbers.*

This appendix counts the domain one way; Appendix A (§23, formerly
`docs/gear-surface-inventory.md`) counts
it another, and the two numbers do not replace each other. This section counts
**code readers** of packed-state — fifteen modules, four writers, six
independently written "how packed is it?" computations. The inventory counts
**places the answer is printed**: ten statements of the packed/total pair across
its S1–S8. One reader can print in three places, and one printed pair can be fed
by three readers, so a surface can be doubled in one count and single in the
other without either being wrong. §24.2's table carries the inventory appendix's
S-number per surface for exactly this reason.

---

### 24.2 Surfaces in this audit

| Surface | File | Where it renders | Mode | Job (inventory) |
|---|---|---|---|---|
| Gear Pack card — interactive checklist (S1) | `src/views/widgets/GearPackWidget.mjs` | AT focus grid `#slot-gearpack-at` (gear step), Dashboard `#slot-gearpack` | editable | plan/pack |
| Gear Pack card — **v2** summary, AT only (S1) | same widget, `_mountGearPackSummary` + `_gpSummaryV2` | AT focus grid `#slot-gearpack-at`, once packed is confirmed | read-only | report (packing completeness) |
| Gear Pack card — **v1** summary (S1) | same widget, `_mountGearPackSummary` | Dashboard `#slot-gearpack`, `#ov-secondary-grid` / `#dw-secondary-grid` | read-only | report |
| Gear Pack card — mini reading (S1) | same widget, `gpMiniPreviewHtml` / `gpMiniReading` | any widget slot in the registry's `mini` state | read-only | report |
| Gear Pack full panel (S4) | `src/views/widgets/GearPackFullWidget.mjs` | AT inspector (rail tab `gear-checklist`) | editable | plan/pack — the only PDF export path |
| Gear Pack **Edit Pack** modal (S2) | `GearPackWidget._openEditPackModal` + `GearPackEditModal.mjs` | body-level overlay from the rail tab / stepper chip / ✏️ Edit Pack / the hero gear chip | editable | plan/pack + gate + audit |
| Gear Pack logic + data access | `src/views/widgets/GearPackCore.mjs` | imported by the widget (+ Gear Weight) | — | owner of every storage seam (§24.3) |
| Gear Pack HTML builders | `src/views/widgets/GearPackRender.mjs` | imported by the widget | — | shared renderers (S1, S5, S6) |
| Gear Weight card (BPW + progress + Pack All/Confirm) (S3) | `src/views/widgets/GearWeightWidget.mjs` | AT side panel `#at-side-weight-content` | editable | report + gate |
| Category Distribution card (S3) | `src/views/widgets/GearCategoryWidget.mjs` | AT side panel `#at-side-category-content` | read-only | report |
| Hydration & Nutrition card (S3) | `HydrationTrackerFull` (mounted in the gear side panel) | AT side panel `#at-side-hydration-content` | editable | plan/pack — it owns the pack's derived water/food rows |
| **Pack Weight** inspector panel | `src/views/widgets/PackWeightSummaryFullWidget.mjs` | AT inspector `#at-insp-pack-weight` | read-only | report |
| Pack Weight dashboard card | `src/views/widgets/PackWeightSummaryWidget.mjs` | Dashboard | read-only | report |
| Pack Summary modal (S5) | `GearPackRender._buildPackSummaryModalHtml` | from the pack card's progress bar, the Gear Weight card and the Gear Optimizer | read-only | report — the only off-device path |
| AT wrap-up "Gear & Audit" card (S6) | `src/views/ActiveTripView.mjs` | wraphub | read-only | audit |
| Trip Dialer companion (S7) | `src/components/TripDialerCompanionCard.mjs` | dashboard / briefing sidebar | read-only | gate |
| End-of-day camp setup checklist | `js/camp-checklist.mjs` | appended inside the Gear Pack card (overnight only) | editable | plan/pack |
| Rail gear tab status (S8) | `src/shell/chrome/RailMounts.mjs` (`_readGearPackRailStatus`) | left rail `data-pack-status-for="gear-checklist"` | read-only | report |
| AT gear CTA + caution copy + hero chips (S8) | `src/views/ActiveTripView.mjs` (`atGearPackCounts`, `atGearPackedRatio`, `atGearPackCautionText`, `atGearToolStatus`, `at-hero-gear-packed`) | AT deploy row / stepper chip / hero row | read-only | report — the `20/68` report lives here (F6) |

---

### 24.3 Storage map

| Key | Owner | Shape | Writers | Notes |
|---|---|---|---|---|
| `td_gear_checklist` | Gear pack (packed state) | `{ [itemName]: true \| false }` | `GearPackCore._writeChecklist` (canonical seam), AT deployed-mount seeds `'{}'` for a fresh session | **The** packed-state key. Key *presence* wins, even `'{}'` (so Clear packed can't be resurrected by the plan snapshot). Legacy array-of-names shape is still healed on read. |
| `td_gear_packed_missing` | Gear pack | `{ [name]: { cat, wt } }` | `GearPackCore._setGhostPacked` | "Ghost packed" — packed straight from a recommendation without a closet entry. |
| `td_gear_pack_weight_overrides` | Gear pack | `{ [name]: grams }` | `GearPackCore._setWeightOverrides` | Inline weight edits for this pack only. |
| `td_gear_worn_state` | Gear pack | `{ [name]: true }` | `GearPackWidget` (row toggles); cleared by `GearPackCore._clearTripScopedPackState` | Worn-vs-carried split (drives BPW/worn weight). **PER-TRIP — decided and fixed 2026-09-29** (§24.11.3): a fresh trip starts with nothing marked worn. Cleared by `GearPackCore._clearTripScopedPackState()`, reached through the `gearPackChecklistProgress.clearTripScoped()` / `resetTripPack()` bridge, and the key is now named in `AT_ACTIVE_TRIP_KEYS`. Before this the row claimed a teardown that did not exist and NO code removed the key, so a new trip inherited the previous trip's split. |
| `td_gear_used_state` | Gear pack / dead-weight audit | `{ [name]: bool }` | `GearPackWidget` | Post-trip "did I actually use it" audit; read by Summary/AT Full. |
| `td_gear_pack_strategy` | Gear pack | string (`manual` / `recommended` / `ultralight`) | `GearPackWidget` | **The pack's MODE, and engine input** — it is the `mode` argument to `GearKit.strategyPlan`, so it selects which plan the checklist projects: the list's universe, whether `_detectMissingMandatory` runs at all, and every row's REQUIRED/RECOMMENDED tier. `'balanced'` is the legacy spelling of `recommended`. Switching it writes NOTHING into the pack on purpose (a mode is not a pack action). Per-DEVICE, never cleared by a trip teardown. Full contract: engine doc §16. |
| `td_gear_pack_auto_apply` | Gear pack | bool (absent = off) | `GearPackWidget` (planned) | The opt-in "keep me up to date" flag: re-applies the plan's items when `_tripPlan`'s inputs change. **ADD membership only** — it may add items, never tick them and never remove a hand-added row, and its state must be visible whenever it is on. Deliberately NOT `htfp_pack_mode`, which is the hydration tracker's unrelated AUTO/MANUAL. Not implemented yet (engine doc §16.7). |
| `td_gear_pack_snapshot` | Gear pack | `{ v, ts, items, layers, alts }` | `GearPackCore._capturePackSnapshot` | Drift baseline for the "gear closet changed since you packed" toasts. |
| `td_active_trip_confirm_state` | Active Trip | `{ weatherConfirmed, packedComplete, hazardsAcknowledged, hazardFingerprint, tripState }` | `atSaveConfirmState` / `GearPackCore._persistConfirm` | `packedComplete` is the "gear confirmed" gate. |
| `td_camp_checklist` | Camp routine | `{ [taskKey]: bool }` | `js/camp-checklist.mjs` | End-of-day setup ticks. |
| `td_gear_wx_banner_fold` | Gear pack | bool | `GearPackWidget` | Weather banner fold — pure view state. |
| `td_gear_closet` | Gear closet (app-wide) | array of items | closet surfaces | The pack's fallback list when no plan is in memory. |
| `gear_checklist_state` | **legacy** | array | — | Pre-`td_gear_checklist` key; only ever removed now. |

#### 24.3.1 The one rule that matters

**A checklist entry only counts if the item is in the canonical pack list.**

The canonical pack list is `_getGearItems()` in `GearPackCore.mjs`:

```
planned trip list (window.lastApiResult.totalList)  ∪  owned closet (td_gear_closet)  ∪  ghost-packed rows
```

deduped by normalized name. With no plan in memory (which is exactly the Active
Trip — see §24.4), the list is the owned closet. Every count surface must use it.

---

### 24.4 Why the Active Trip is the fragile context

`atDeriveTripState()` explicitly nulls the plan cache when a fresh draft
supersedes a completed trip:

```js
window.lastApiResult = null;          // ActiveTripView.mjs (~:2765)
```

The same null-out runs in the AT teardown (`atClearActiveTripState`). So during
an Active Trip:

* `window.lastApiResult.totalList` is **absent** — any surface that reads only
  that list sees an empty pack;
* the closet is the pack list for Gear Pack, Gear Weight and the rail badge;
* a checklist from a *previous* trip can still be in `td_gear_checklist` unless
  the teardown/fresh-trip resets ran.

That combination is what produced every bug in §24.5 that matters.

---

### 24.5 Findings

#### 24.5.1 Fixed

##### G1 — Edit Pack foot showed `0/0` during an Active Trip
`GearPackWidget._computeFootProgressCardArgs()` built its counts from
`window.lastApiResult.totalList` alone. On the AT that list is null, so the
progress card read **“⚠️ Confirm gear packed (0/0)”** while the checklist body
right above it listed the closet's items.
**Fix:** count against `_getGearItems()` — the same list the body, the Gear
Weight card and the AT CTA use.

##### G2 — Edit Pack “Pack All” wrote an EMPTY checklist
`_wireEditModalFootButtons` sourced the same (null) plan list, so `Pack All`
persisted `{}` — it silently *wiped* the pack instead of filling it. Nothing
told the user: the checklist simply appeared to untick.
**Fix:** same canonical list. A user can no longer destroy their pack from the
one control labelled “Pack All”.

##### G3 — The Edit Pack modal opened with the wrong foot
`_openEditPackModal()` never called `_renderEditModalFoot()`, so the modal opened
on the **EDIT PACK** segment with the template's generic “💾 Update Pack”
button — no progress card, no Pack All / Unpack All / Confirm. The progress card
only appeared after the user switched to another segment and back.
**Fix:** render the edit-mode foot on open (still a no-op when the shared
progress-card builder isn't loaded, in which case the default foot is correct).

##### G4 — AT “Pack Weight” inspector reported an empty pack
`PackWeightSummaryFullWidget._getItems()` returned `[]` unless
`lastApiResult.totalList` existed → every stat read `0.0 kg` in the Active Trip,
while the Gear Weight card beside it showed the closet's real numbers.
**Fix:** mirror the canonical list (planned ∪ closet ∪ ghosts) and inject
ghost-packed rows, exactly as Gear Weight does.

##### G5 — Rail badge counted a previous trip's checklist as this trip's pack
`_readGearPackRailStatus()` had two problems:

1. its first branch probed `window.atGearPackedRatio` — a function **never
   exported** by `ActiveTripView`, so the `typeof` guard always failed and the
   branch was dead code;
2. with no plan list (the AT) it fell back to counting **raw
   `td_gear_checklist` keys**, i.e. leftover keys from a previous trip, and
   reported “Packed”.

**Fix:** count against planned ∪ closet ∪ ghosts, healing the legacy array
shape first; keep the raw-key behaviour only for the genuinely context-less
case. The dead probe is gone.

##### G6 — Stepper chip let stale keys inflate the count
`atGearPackCounts()` counted raw checklist keys, so the confirmed-gear chip
(“Packed ✓ · N packed · M left”) could read **“3 packed · 0 left”** for a pack
containing one real ticked item plus two keys from an earlier trip — while
`atGearPackedRatio()` (the CTA/caution path) said something else entirely.
**Fix:** prefer the canonical union count (packed clamped to total), falling
back to the raw-key counts only when no list is resolvable.

##### G7 — Legacy array-shaped checklist was never healed in place
Five readers healed a legacy array-of-names into a map on the fly, each slightly
differently (one counted the array length as “unpacked”). Nothing wrote the
normalized shape back, so the legacy form round-tripped forever.
**Fix:** `_getPackedState()` persists the normalized map on first read (direct
`localStorage` write on purpose — `_writeChecklist` would invalidate the gear
confirmation as a side effect of a *read*).

##### G8 — Camp checklist survived into the next trip
`td_camp_checklist` (end-of-day routine ticks) was not in the active-trip key
set, so a finished trip's fully-ticked camp routine reappeared on the next trip
— contradicting the “fresh trip, fresh checklist” rule the pack checklist
already follows.
**Fix:** cleared by the AT teardown, by the dashboard teardown fallback list, by
the new-trip reset in the designer wiring, and by the fresh-session seed.

#### 24.5.2 Open — recommended follow-ups

##### O1 — CLOSED (2026-09-13) — Two writers bypassed the canonical checklist seam
`td_gear_checklist` is documented as written through
`GearPackCore._writeChecklist()`, which also **invalidates the gear
confirmation** (`packedComplete → false`) and announces
`td:gear-closet-changed`. Two surfaces write the key directly:

| Writer | Effect |
|---|---|
| `TripDialerWidget.mjs` (~:3834, the “Pack” quick action) | sets every existing key to `true`, no invalidation; **does nothing at all** when the key is absent (so “pack all” is a silent no-op on a fresh trip). |
| `HydrationTrackerFullWidget._writeGearChecklist` (~:373) | packing derived Water/Food/Electrolyte rows does not invalidate the confirmation. |

Result: a pack can change *after* “Gear Confirmed ✓” while the trip stays
confirmed, and the AT gear step never re-opens.

**Recommended:** route both through one seam. The widgets are ESM, so importing
`_writeChecklist` from `/js/widgets/GearPackCore.mjs` is available to them;
`HydrationTrackerFullWidget` is a classic script, so it needs the same module
either converted or given an existing (not new) sanctioned bridge. Do **not**
add a new `window.*` bridge for this.

##### O2 — CLOSED (2026-09-13) — Two different “UL target” numbers in the same inspector
| Surface | Target | Measured quantity |
|---|---|---|
| Gear Weight card (`GearWeightWidget`) | **4.5 kg** | base *carry* weight (worn + consumables excluded) |
| Pack Weight panel (`PackWeightSummaryFullWidget` / `GearLogicCore.UL_TARGET_GRAMS`) | **5.0 kg** | *total* packed weight |

Both are labelled “UL target”, and both are visible at once on the Active Trip,
so they can disagree (“Under UL target” next to “Over UL target”). The tile
labels conflict too: “Base Wt” = carry only in one, “Base weight” = everything
packed in the other.

This is a **product decision** (which target is canonical for a UL app — 4.5 kg
carry, 5 kg total, or a per-trip derived target from the pack's own weight), so
it was not changed here. Record it, pick one, and make the other surface read it.

##### O3 — CLOSED (2026-09-13) — Dead divergent counters
* `atHydrateGearFocusCard()` (`ActiveTripView.mjs` ~:8445) has **no call site**
  and no `#ov-gear-card` element in any template. It is a fifth gear-counter:
  it reads `appDataStore.getGearList()` (the *closet* via a different path) and
  counts `item.packed`, a field the checklist never sets — so if it were ever
  wired up it would report 0 packed forever.
* `atGearNothingPacked()` (~:4268) is likewise defined and never called.

Left in place deliberately (removal is unrelated cleanup), but they should not
be trusted by anyone reading this area.

##### O4 — CLOSED (2026-09-13) — Packed-name matching was case/emoji-sensitive in three surfaces
`GearPackCore` dedupes items by normalized name (`'Puffy Jacket 🧥'` ≡
`'Puffy Jacket'`) but `GearWeightWidget`, `PackWeightSummaryFull/Widget` and
`GearLogicCore.computePackWeightSummary` look the packed flag up by the **raw**
name. A planned item whose name differs from the closet twin (emoji suffix,
punctuation) therefore reads as *unpacked* on the weight surfaces while the
checklist row shows ticked. Low frequency, easy to reproduce once you have an
emoji in a gear name.

---

### 24.6 Verified sound

These were checked and are **not** defects:

* `td_gear_checklist` presence-wins semantics: a cleared (`'{}'`) checklist is
  never resurrected by the plan-time `lastApiResult.packedItems` snapshot.
* Fresh-trip ordering: the deployed mount seeds `'{}'` *before* the widgets
  mount, so a brand-new trip renders an unpacked pack.
* Packed-item persistence round-trip: toggle → reload → still packed (after
  G7, including from a legacy array-shaped key).
* `_getPackedState()` vs `_getGearItems()` agreement: the checklist body, the
  AT CTA/caution copy and the Gear Weight card all agree once G1–G6 landed.
* Camp checklist contract: `{ taskKey: bool }`, merged over defaults, own reset,
  `td_locale` is the correct locale key for its labels, EN + ES labels carried
  in-module.
* `td:gear-closet-changed` re-reads are idempotent; duplicate dispatches (e.g.
  Pack All announcing on top of `_writeChecklist`) are harmless.
* Weight overrides and ghost-packed rows survive re-mounts and are excluded from
  the closet-drift baseline exactly once per change.

---

### 24.7 Verification log

| Check | Result |
|---|---|
| `GearPackWidget.tests.js` | 763 passed, 1 pre-existing failure (`shared css() concatenation` — asserts on `GearItemDetail.mjs`, untouched here) |
| `GearPackCore.tests.js` | 71 passed |
| `PackWeightSummaryFullWidget.tests.js` | 36 passed |
| `ActiveTripView.tests.js` | 1697 passed |
| `TripDesignerView.tests.js` | 1582 passed |
| `GearWeightWidget.tests.js` | 133 passed |
| `PackWeightSummaryWidget.tests.js` | 17 passed |
| `js/camp-checklist.tests.js` | 28 passed |
| `shell.tests.js` | 992 passed, 1 pre-existing failure (`role="presentation"` wrappers) |
| `eslint` (changed files) | clean |
| `audit:console` | 0 blocking, 0 warnings |
| `audit:window-namespace -- --gate` | OK (7 shell writes, all manifest-documented) |

New regression tests added:

* `GearPackWidget.tests.js` — Edit Pack foot + Pack All against the canonical
  list with the plan cache nulled (proven to fail pre-fix: `0/0` and an emptied
  checklist).
* `PackWeightSummaryFullWidget.tests.js` — closet fallback + ghost-packed row.
* `ActiveTripView.tests.js` (Group 24‑G) — stale checklist keys do not inflate
  the stepper count (proven to fail pre-fix: `3 packed · 0 left`), and
  `td_camp_checklist` is in `AT_ACTIVE_TRIP_KEYS` + cleared by teardown.
* `shell.tests.js` (group 21) — the rail gear status resolves the owned closet
  and no longer probes the non-existent ratio helper. **Source-level assertion
  only**: there is no behavioural harness for `RailMounts`, so G5's fallback is
  covered by inspection + this check, not by an executed path.

---

### 24.8 Change log

| Fix | Files |
|---|---|
| G1, G2, G3 | `src/views/widgets/GearPackWidget.mjs` |
| G4 | `src/views/widgets/PackWeightSummaryFullWidget.mjs` |
| G5 | `src/shell/chrome/RailMounts.mjs` |
| G6, G8 | `src/views/ActiveTripView.mjs` |
| G7 | `src/views/widgets/GearPackCore.mjs` |
| G8 | `src/views/DashboardView.mjs`, `js/views/trip-designer/wiring.mjs` |
| §24.11 — strategy surface | **LANDED** (strategy chip + radiogroup popover, Apply + Undo, the `manual` absent-key default, and the closet hand-off). Contract in `docs/gear-optimizer-engine.md` §16; per-series specs deleted, see §24.12. |

---

### 24.9 Follow-ups closed (2026-09-13)

The four items in §24.5.2 were worked off together. What changed, and what now
holds them in place:

#### O1 — one owner for "a pack change reopens the gear confirmation"

| Writer | Before | After |
|---|---|---|
| `TripDialerWidget` "Pack" (2 actions) | wrote `td_gear_checklist` directly; one of them did not even announce, and **neither** invalidated the confirmation; an absent key was a silent no-op | one `markAllGearPacked()` helper: heals the legacy array shape, persists the canonical `{ name: true }` map, announces `td:gear-closet-changed`, returns whether anything was actually packed (so an empty checklist no longer claims a pack), and the toast fires only on a real pack |
| `HydrationTrackerFullWidget._writeGearChecklist` | persisted + announced, but never invalidated | delegates to `GearPackCore._writeChecklist` (persist + invalidate + AT re-hydrate + announce) |
| `GearPackCore` | invalidation only inside `_writeChecklist` | binds `_invalidateGearConfirmation` to `td:gear-closet-changed`, so a writer that cannot import the module (window-attached widgets) still gets the ONE rule. `_writeChecklist`'s own dispatch lands on the same listener as a harmless no-op |

The dialer still writes the key itself (its window-attached contract forbids
ESM imports — `docs/trip-guide-widget-spec.md` §"Co-located Rule Engine"), but it
no longer owns the *rule*: the announcement is the seam, and GearPackCore is the
only listener that turns it into state.

#### O2 — the two "UL target" numbers

`GearLogicCore` now owns both, with the quantity each measures documented in one
place: `UL_TARGET_GRAMS` (5.0 kg, **total** packed weight, used by
`computePackWeightSummary`) and `UL_BASE_TARGET_GRAMS` (4.5 kg, **base pack /
carry-only**, used by the Gear Weight side card's BPW hero). The 4.5 kg literal
and the display strings in the side card are derived from the constant, and the
inspector surfaces now say **"UL total target"** so the two verdicts can no
longer read as the same claim about the same measurement.

This is deliberately **not** a policy change: both numbers stay as they were.
Collapsing to one canonical target is still a product decision — see §24.9.1.

#### O3 — dead divergent counters

`atHydrateGearFocusCard` (a fifth gear counter reading `appDataStore.getGearList()`
and counting an `item.packed` field the checklist never sets) and
`atGearNothingPacked` were removed with the rest of the dead focus-card family
below.

#### O4 — packed-name matching

Canonical query added to `GearPackCore`: `_packedKeySet(packedMap)` builds a
`{ normalizedName: true }` index once per render and `_packedKeyHas(set, name)`
is the only way to ask "is this item packed?". `GearWeightWidget` lost its
private `_normGearName` copy (it imports the canonical one) and reads packed
state through the index; `GearLogicCore.computePackWeightSummary` applies the
same key rule, so all three Pack Weight surfaces agree with the checklist row.

**The duplicated counting rule is gone.** `PackWeightSummaryWidget`,
`PackWeightSummaryFullWidget` and `GearWeightFullWidget` each carried an inline
`(function () { … })()` copy of the summary with a raw packed lookup and a
hardcoded 5000 — a third implementation, and the only one the widget harnesses
exercised. All three now call `window.GearLogicCore.computePackWeightSummary`
directly, and the two harnesses that own those cards inject the REAL service
source (as they already did for the taxonomy/GearKit bridges).

#### Dead code removed with them

16 functions in `ActiveTripView.mjs` had **zero references anywhere in the
repo** (verified by scan, not by eye) — the five `atHydrate*FocusCard` hydrators,
their four `atWire*FocusCard` wirings, `atWireScoreCard`, `atWireInsightsCard`,
`atHydrateDebriefCard`, `atWireDebriefCard`, `atTripStateBadge`,
`atSaveJournalEntry`, `atReadGearItems`, `atGearNothingPacked`, `atIsGearStep`.
**405 lines** went, and with them the CSS those cards emitted: the AT-15 gear
card (`.ov-gear-ring*`, `.ov-gear-top*`, `.ov-progress-cap`), the AT-16
hydration card (`.ov-hydro-*`), the AT-17 route-map/`.ov-map-stat`/`.ov-loc-*`
family, the AT-only `.ov-tiles` container, and the
`#ov-gear-card`/`#ov-hydration-card`/`#ov-map-card`/`#ov-celestial-card` accent
rules — all verified to contain no token any other source file references.

**What was deliberately NOT deleted:** `.ov-tile`, `.ov-catbar`,
`.ov-finish-btn`/`.ov-catbars` and the whole `.ov-debrief-*` family look equally
"orphaned" from the AT view's point of view, but `CelestialWidget` /
`CelestialFullWidget` render `.ov-tile` and `GearWidget` renders
`.ov-catbar`/`.ov-finish-btn` against this same stylesheet. A naive dead-CSS
sweep breaks live widgets — the deletion above was scoped by per-token
cross-file provenance for exactly this reason.

Still open, and now the only members of that family: `#ov-debrief-card` (its
live reader at `ActiveTripView.mjs` still queries an element no template
renders) and the same shape behind `#at-in-map`.

#### Verification

| Check | Result |
|---|---|
| `TripDialerWidget.tests.js` | 493 passed (5 new assertions; the invalidation assertion was proven to fail with the listener muted: `was true, now true`) |
| `GearPackCore.tests.js` | 79 passed (8 new: normalized packing + a shared-corpus agreement check against `GearLogicCore.gearNameKey`, so the two key rules cannot drift) |
| `GearWeightWidget.tests.js` | 145 passed (13 new: emoji-key / emoji-name / not-over-matching, plus the "no raw packed lookup" and target-constant checks; proven to fail with `_packedKeyHas` reverted to a raw lookup) |
| `PackWeightSummaryWidget` / `…FullWidget` | 17 / 40 passed (service source injected; the full-card group pins `UL total target` + "the inline counting-rule copy is gone") |
| `HydrationTrackerFullWidget.tests.js` | 93 passed (real `GearPackCore` source injected in place of the import) |
| `ActiveTripView.tests.js` | 1795 passed (unchanged count — no test referenced any deleted function) |
| `eslint` (all changed files) | exit 0 |
| `audit-html-orphans`, `check-inline-scripts` | clean |
| `check-parse5-fragile` | 1 pre-existing hit (`src/shell/chrome/RailMounts.mjs`) |
| `audit-i18n-dict-parse`, `audit-console` | clean |
| `npx vite build` | clean |
| `npm test` | failing set identical to the pre-change baseline: `shell` 992/1, `panel-content` 3295/8, `DashboardView` 300/5, `GearPackWidget` 763/1, `CrewPanel` 31/1 (proved pre-existing by re-running it with the i18n dict reverted to `HEAD`), `build-theme-css` 32/3 (Windows `file://` loader on the harness's absolute path) |

#### 24.9.1 Still a product decision

The two targets measure different quantities, so one pack can be *under* the
4.5 kg base target and *over* the 5.0 kg total target at once (worn + consumables
weigh more than 0.5 kg). The labels now make that legible instead of
contradictory, but if the product wants a single verdict, pick one quantity
(UL convention is base pack weight) and make the other surface read it — both
constants are already in one place, so that change is a one-liner plus copy.

---

### 24.10 Addendum (2026-09-18) — the Edit Pack modal foot is one action again

**The `gw-progress-card` in the Edit Pack modal foot is gone** (user request). The foot is now the
single `💾 Update Pack` button in *every* segment — Edit Pack, Dead Weight, Summary — rendered by
one helper, `GearPackWidget._renderEditModalFoot(ov)`.

This **supersedes G1, G2 and G3** in §24.5 in the most direct way possible: they were bugs *inside* a
copy of the pack-progress card that the modal rendered under its main canvas. The card itself was a
second copy of the confirm gate, which the pack widget's own body already carries canonically
(`gp-confirm-btn` → `globalFinishPacking`) — reachable right behind the modal. With the card gone:

- there is no second "Confirm gear packed (n/N)" readout to disagree with the body (G1);
- there is no modal-local "Pack All" to write an empty checklist from a stale plan cache (G2);
- the modal cannot open on a segment with the "wrong" foot, because there is only one foot (G3).

Removed with it:

| Removed | Why it could go |
|---|---|
| `_computeFootProgressCardArgs()` | only the removed card consumed its `{packedCount, totalCount, ctaIco/Lbl/Cls}` |
| `_wireEditModalFootButtons()` | wired the removed card's Pack All / Unpack All / Summary / Confirm |
| `_refreshEditModalAfterMutation()` | re-rendered the canvas + companion + foot after a foot-button mutation |
| `window._gwBuildProgressCardHtml` (GearWeightWidget) | its only consumer was this foot — the bridge, its baseline entry in `scripts/window-namespace-repo-baseline.json`, and the `gp-em-foot--edit-progress` CSS all went with it |

**What the user loses:** *Pack All* / *Unpack All* were reachable **only** from that card, so packing
the whole list is now a per-row action; *Summary* was a second entry to the same pack-summary modal
(Gear Weight's card keeps its own 🎒 Summary). **What still works:** the confirm gate
(`data-gp-confirm`, pack widget body) and the live write-through of every row toggle, which is why
the foot needs no commit action of its own.

`GearPackWidget.tests.js` pins the new shape (the modal foot is the one Update Pack action, no
progress card / confirm gate / Pack All, unchanged across a segment switch, the body's confirm gate
intact, and the bridge and its wiring gone from the source).

---

### 24.11 Addendum (2026-09-29) — the pack's strategy becomes an action

#### 24.11.1 Decided

The pack's mode control was a three-segment bar (`📋 Manual` · `✨ Recommended` ·
`🪂 Ultralight`) that reads as an ACTION while the code performs a FILTER. It is
decided that:

- **the state moves to a chip and stays visible.** Row 1 becomes
  `Strategy [Manual] [⋯]`; row 2's duplicate `gp-pc-chip` mode statement goes.
  The mode changes the LIST'S UNIVERSE, so it is a fact about the screen —
  hiding it behind an overflow would leave the user unable to explain their own
  checklist.
- **the choices move behind a card-local `⋯` popover** — the pack's existing
  `.gp-detail-pop` / `popover-open` pattern, never the widget's chrome `⋯`
  (that one is `WidgetRegistry`'s expand / mini / close).
- **the modes become an accessible radiogroup.** Measured defect: the shipped
  control has NO accessible state — `.strategy-segment` is a bare `div` and the
  buttons are plain `<button class="strat-btn active">` with no `role`,
  `aria-checked` or `aria-pressed`. `GearPackWidget._gpEditSegHtml` already
  ships the correct pattern one file away (`role="tablist"` + `aria-selected`).
- **an explicit `Apply to my checklist`**, which is the action the user was
  reaching for. It adds the plan's items **UNPACKED** through the owner
  (`gearPackChecklistMutation('add', { …, unpacked: true })`, the seam
  `_addItemToPack` already reaches with `opts.unpacked`), takes its set from
  `_detectMissingMandatory` + `strategyPlan` rather than a local filter, never
  ticks anything, and is undoable through `_capturePackSnapshot` /
  `GP_SNAPSHOT_KEY`. This EXTENDS §24.5.2's "a strategy switch writes nothing"
  rule with a user-pressed verb; it does not repeal it.
- **an off-by-default auto-apply**, under its own key `td_gear_pack_auto_apply`,
  triggered by `_tripPlan`'s own input key changing, scoped to ADD membership,
  never ticking, never removing a hand-added row, stated on the chip whenever it
  is on, and inert in `manual`.
- **`manual` as the default** (currently the fallback is `recommended`) is the
  decided direction and its own change, since it alters what a first-run user
  sees. It is a fallback flip in `GearPackCore._gearMode()` plus the widget's
  mount read; no key is renamed.

**Measured, on the BUILT widget with weather on** (so the widest variant
renders; `.freebuff/strategy-row-measure.cjs`): the row carrying the control
needs **543.5px** to stay on one line — strategy group 339.6 + gap 8 +
shortcuts-and-disclosure 171.9 + padding 24 — so it wrapped to 2 lines / 96px on
every card under 544px, and reached 117px at 320px. `chip + ⋯` holds one line
from 360px up (55px). The control was **62%** of that requirement, the mode was
stated twice on the same card, and with no weather two of its three segments
were `disabled` at 0.4 opacity.

**No engine behaviour changes.** `strategyPlan`, the three plans, the tiers and
the missing scan are untouched; this is a surface, an accessibility fix and one
new user-pressed writer.

The work was specified as a five-part PR series — part 1 (control +
a11y), part 2 (Apply + Undo), part 3 (manual default), part 4 (auto-apply), part 5
(the trip-window weather prerequisite) — with the
contract written into `docs/gear-optimizer-engine.md` §16.

#### 24.11.2 Contract drift found (2026-09-29 while writing §24.11.1)

These are contract drift, not part of the strategy change. This section is the
record of what was FOUND — **§24.11.3 records what has since been fixed, and what
still is not.** Items below are left in their original wording on purpose: the
finding is the history, the status lives in §24.11.3.

1. **`td_gear_worn_state` is declared per-trip and coded durable.** This file's
   own storage map said "Cleared on fresh-trip teardown"; there is no
   `removeItem` for the key anywhere in `src/` or `js/`, and
   `AT_ACTIVE_TRIP_KEYS` (documented as removing "EXACTLY this set … so no stale
   trip state can leak into the next trip") omits it — as it omits
   `td_gear_pack_weight_overrides`. A new trip therefore inherits the previous
   trip's worn-vs-carried flags, which feed the BPW / worn-weight math.
   **Owed: a product decision** (is worn state per-trip or per-item?), then
   either the teardown entry or a doc that states the durability on purpose.
   Weight overrides look deliberately durable (the user's own numbers for their
   own gear) and should be pinned as such rather than silently kept.
2. **§24.5.2 O1 is marked CLOSED while a raw writer remains.**
   `src/views/widgets/TripDialerWidget.mjs` still does
   `setItem('td_gear_checklist', …)` directly (~:795), which skips
   `_invalidateGearConfirmation` and the `td:gear-closet-changed`
   announcement — the exact failure O1 describes.
3. **`gearPackChecklistProgress.clearTripScoped()` clears one key.** Its name
   and both call sites' comments (`js/views/trip-designer/wiring.mjs`,
   `ActiveTripView.mjs`) say per-trip pack state; the body is a single
   `_clearGhostPacked()`. Rename it to what it does, or make it do what it says.
4. **`audit:mockup-parity:gear-pack` SKIPs** because the mockup it names
   (`proposal/gear_pack_concept_v3.html`) is not in this checkout, while
   `proposal/gear-pack-v2.html` and `proposal/gear-pack-strategy-wx-v2.html`
   exist. A gate that can SKIP forever reads as coverage without being any.
5. **The "cannot import" claim on the two legacy copies is stale.** AGENTS.md
   and `BriefingPanel.mjs`'s own comment justify the duplicated
   collapsible-card wiring by saying these files are classic GAS includes whose
   headers forbid `import` / that reaching the shared module "would need a
   `window.*` bridge and a load-order dependency". Both files are inlined in the
   SINGLE `<script type="module">` block that opens at
   `src/views/index-shell.html:1531` (verified: no `</script>` before the include
   at :1632), and `MapPanel.mjs` — inlined in that same block — already has
   three `import` statements. Deleting the copies for
   `import { wireCardToggle } from '/js/card-toggle.mjs'` therefore REDUCES
   GAS-style code; the trade the comment describes is not the one that applies.
6. **The blocking ownership gate is red.**
   `node scripts/audit-gear-storage-ownership.mjs --gate` reports 17 non-owner
   production files, four of them WRITERS (`GearPackWidget`,
   `ActiveTripView`, `TripDialerWidget`, `js/views/trip-designer/wiring.mjs`).
   `wiring.mjs` is a *declared* baselined offender with an exemplary comment —
   that is the model for the other three.

---

### 24.11.3 Addendum (2026-09-29) — what §24.11.2's drift looks like after the fixes

Worked the same day the drift was found. Status per §24.11.2 item, with the
verification that backs each one.

| § | status | what changed / what is left |
|---|---|---|
| 1 — worn state | **FIXED** | Worn state is **per-trip** (product decision, 2026-09-29). `GearPackCore._clearTripScopedPackState()` clears the ghost map AND the worn split; the `gearPackChecklistProgress.clearTripScoped()` bridge now calls it; and `AT_ACTIVE_TRIP_KEYS` names `td_gear_worn_state` so the Active Trip's teardown drops it too. `td_gear_pack_weight_overrides` is **deliberately durable** (the user's own numbers for their own gear) and `td_gear_pack_strategy` is the device's mode — both are now stated as such at the seam that skips them. |
| 2 — raw writer in Trip Dialer | **FIXED** | `markAllGearPacked` no longer persists the key. It calls `gearPackChecklistProgress.setPacked(name)`, a new write half of the existing allowlisted bridge, backed by the Core `set` primitive — which sets the packed flag **without flipping it** (a bulk action that toggled would unpack the rows it was applied to twice), keeps the used-state and ghost map in step, and announces `td:gear-closet-changed` itself. `TripDialerWidget.tests.js`: **654 passed, 0 failed** (was 650/4 while the harness had no bridge). |
| 3 — `clearTripScoped` over-promise | **FIXED** | It now does what its name says: ghost map + worn split, both owner-side. |
| 4 — SKIPping mockup gate | **OPEN** | `audit:mockup-parity:gear-pack` still names `proposal/gear_pack_concept_v3.html`, which is not in the checkout, while `proposal/gear-pack-v2.html` exists. Repointing needs the entry's `renames` map re-derived against v2 — that is a real piece of work, not a path edit, so it is left recorded rather than half-done. |
| 5 — "cannot import" claim | **PARTLY FIXED** | `BriefingPanel.mjs`'s copy is **deleted**: `_wireBrCardToggle` had **no call site anywhere in the repo** (verified repo-wide), so the duplication was dead code, not a trade. Its comment now records the deletion and why the excuse was false. `BriefingPanel.tests.js`: **107 passed, 0 failed**. Still to correct in the same spirit: the matching claim in `js/card-toggle.mjs`'s header and the sentence in AGENTS.md; `TripDialerCompanionCard.mjs`'s own copy of the pattern is untouched. |
| 6 — ownership gate red | **PARTIALLY FIXED** | The four WRITERS were the target. `GearPackWidget` (mode key → new `GearPackCore._setGearMode`) and `TripDialerWidget` (checklist → the bridge) are **done**, so the gate now reports **16 non-owner files and TWO writers** instead of 17 and four. `js/views/trip-designer/wiring.mjs` and `ActiveTripView.mjs` were attempted and **reverted**: both suites' sandboxes publish no `gearPackChecklistProgress` bridge, so the owner-side call silently did nothing and their assertions failed (`TripDesignerView.tests.js` 2701/1 → 2700/2; `ActiveTripView.tests.js` "deployed mount seeds an empty live checklist"). Migrating them needs those two sandboxes taught to publish the bridge first — `TripDialerWidget.tests.js` `buildSandbox` now shows the pattern — and the reason is recorded in-file at both call sites so it is not re-attempted blind. |

**Also still open from the same review:** `js/views/trip-designer/wiring.mjs` and `src/views/ActiveTripView.mjs` remain declared baseline writers, and the ownership gate stays red on them by design until the sandbox work above lands.

[read_files: showing lines 442-500 of 500.]

---

### 24.12 Addendum (2026-09-29) — §24.11.1's series, parts 1–3 landed

`pr-gp-1` and `pr-gp-2` are implemented. `pr-gp-3` has since landed too: an ABSENT
`td_gear_pack_strategy` now reads `manual` (both read sites — `Core._gearMode()`, the owner,
and the widget mount — asserted against each other in ONE test, mutation-proved; no migration,
`balanced` still resolves to `recommended`).

`pr-gp-4` and `pr-gp-5` are **not** implemented, and the reason is recorded in §24.12.2 rather
than left implicit: GP-4 (auto-apply) depends on GP-5, whose root cause is deliberately not
asserted and needs a browser probe against the built app.

The nine `pr-gp-*` spec files have been **deleted** now that the series is either landed or blocked
with the reason recorded here (the audit's own specs live in §25). The code is the record: the strategy surface is
`GearPackWidget.mjs` (chip + radiogroup popover + Apply/Undo + the closet hand-off), the mode
owner is `GearPackCore.mjs` (`_gearMode` / `_setGearMode`), and the contract is `docs/gear-optimizer-engine.md` §16 (the engine's own mode contract, not a
section of this appendix).

#### 24.12.1 What landed

| PR | What | Verification |
|---|---|---|
| **GP-1** | The three-segment bar is gone — in markup and CSS. Row 1 is `Strategy [chip] [⋯]`: the chip always names the mode, and the `⋯` opens a **card-local** popover whose three modes are a real `role="radiogroup"` / `role="radio"` + `aria-checked` set with a one-line hint each, a roving tabindex, arrow-key movement that SKIPS a disabled choice, ESC-to-close with focus restored, and mutual exclusion with the row detail popovers. Row 2 dropped its duplicate mode chip and keeps the `No forecast` warning. The no-weather case now **states** the reason (`aria-disabled` + a visible "Needs a forecast") instead of two segments at `0.4` opacity whose only explanation was a `title` hover. | `GearPackWidget.tests.js` **1556/0**. A new group pins the chip, the radiogroup, the roving tabindex, the trigger's `aria-haspopup`/`aria-expanded`/`aria-label`, the popover shipping `hidden`, that the mode is stated exactly ONCE per card, and that the warning survives the swap. The ten assertions that pinned the retired segments were rewritten to the new contract rather than deleted. **Mutation-proved**: removing `role="radio"` and re-adding the row-2 chip fails 5. |
| **GP-2** | `Apply to my checklist` in the popover, and `Undo last apply`. Apply takes its set from the engine's own `strategyMissing` (the `_detectMissingMandatory` output the rows are rendered from — a second list is what `audit:gear-parity` exists to catch), writes every row through `gearPackChecklistMutation('add', { …, unpacked: true })`, and re-mounts once. It **never ticks**: the tick stays the user's, which is the engine's §16.3 rule extended by a user-pressed verb rather than repealed. `manual` offers the row `aria-disabled` with the reason in words, never a dead `0`. | The Undo path is the spec's option **(a)**: the pre-apply checklist map rides the **existing** `GP_SNAPSHOT_KEY` and is **carried forward** by `_capturePackSnapshot`, so Undo stays valid across the re-mounts Apply itself causes. Both `true` AND `false` entries are recorded, because Apply adds `false` rows and restoring only the ticked ones would drop what the user added on purpose. One-shot: a second Undo cannot replay a stale map. `GearPackCore.tests.js` 350/0. **Mutation-proved**: `unpacked: true → false` fails the tick assertion with all 14 rows reported as ticked, and a no-op restore fails the byte-for-byte restore. One assertion had to be REWRITTEN rather than trusted: it compared a normalized key set against the raw map, so it passed under the tick mutant until it was re-asked through `_packedKeySet`. |

i18n: 20 new flat keys across the two PRs, EN + ES (`audit-i18n-dict-parse` clean, and the
`public/` mirror re-synced — the parity half of that gate fails the moment a key is added to
`js/i18n-dict.mjs` without `node scripts/sync-esm-mirrors.mjs`).

#### 24.12.2 What is NOT landed, and why

- **GP-3 (`manual` default) — specified, unblocked, deliberately deferred.** The flip is two
  lines (the two fallbacks, located by `_gearMode` and the mount read, never by line number).
  Attempting it turns **11 assertions across 5 fixture groups** red — not product bugs: those
  fixtures seed no mode and assert *recommended-mode* rendering (the `NOT IN CLOSET` tier chip,
  `Pack All` over visible rows, the nothing-packed confirm warning, the unconfirmed Focus-grid
  rule, the AT confirm bar). Per §24.12.1's own rule — a fixture that seeds `'recommended'` is
  asserting a CHOICE, not the default — the correct follow-up is to seed that key in those five
  groups and add the new cases, **not** to weaken them. Shipping the flip with a red suite is
  worse than shipping it second, so it is queued whole.
- **GP-4 (auto-apply) — blocked on GP-5 by its own spec** ("the trigger is only honest if the
  plan's weather is the trip's window"). The seam it needs is real and ready: the snapshot now
  carries a restorable pre-apply map, and `Apply` is the one writer to automate.
- **GP-5 (the weather window) — BLOCKED, and it is a probe, not a fix.** The spec is explicit that
  it "deliberately does not assert a root cause": it requires a **browser probe against the built
  app** (a trip starting tomorrow, capturing `_wxCandidates`, the service `days[]` shape and date
  FORMAT, `_scanTripTemps`, `_getWeather`, and the env-preview payload) to pick between cause A
  (date matching), B (horizon) and C (a now-only preview seam). No such probe has been run and
  the harness to run one is not available here, so choosing a cause would be a guess. The
  report is real and unexplained: `Dawn Low (17°C)` and `Day Peak (17°C)` — identical low and
  high, which is the signature of a context filled from a single current reading, because one
  reading cannot have a low different from its high.
- **§24.11.2 #4 (the SKIPping mockup gate) is still OPEN** and is a real coverage lie: it names
  `proposal/gear_pack_concept_v3.html`, which is not in the checkout, so `audit:mockup-parity`
  SKIPs forever while other gear mockups exist. Repointing needs the entry's `renames` map
  re-derived against v2.
- **§24.11.2 #5 remains partly open** — `js/card-toggle.mjs`'s header and the AGENTS.md sentence
  still carry the "cannot import" claim; `TripDialerCompanionCard.mjs` still has its own copy.

---

### 24.13 Addendum (2026-09-29) — reconciled against the surface inventory

§23 was written the same day to answer the question
this audit deliberately left out: **which of the four jobs — plan/pack, gate,
audit, report — is each surface for.** The two documents describe one domain, so
their split is now explicit rather than assumed:

| Question | Owner |
|---|---|
| Where does a surface render, and can it change state? | this appendix, §24.2 |
| What is each key's storage contract? | this appendix, §24.3 |
| Which list is canonical to count? | this appendix, §24.3.1 |
| What contract drifted, and what was fixed when? | this appendix, §24.5, §24.9, §24.11, §24.12 |
| **Which job a surface serves, and what it owes** | the inventory appendix (§23) and its §23.2, §23.3 and §23.6 |

Where the two disagree about a **stored fact**, §24.3 here wins. Where they disagree
about a surface's **purpose**, the inventory wins. A change that makes one of them
wrong makes both wrong until both are updated.

#### 24.13.1 What this reconciliation changed here

- **§24.2 gained a Job column** carrying the inventory's S-number for each surface,
  so the same surface is named once and pointed at twice instead of described
  twice.
- **Four surfaces this table did not list were added**, because the inventory
  named them: the **Pack Summary modal** (S5 — the only surface that can leave
  the device, and it was absent from this table entirely), the **Hydration &
  Nutrition card** (S3, mounted in the same gear side panel as the weight and
  category cards), the **AT wrap-up "Gear & Audit" card** (S6 — the only canvas
  surface that names the audit job) and the **Trip Dialer companion** (S7, whose
  Gear cell and Gear radar dot state different facts).
- **The pack card's summary row was split into two.** One row claimed "AT
  focus/secondary grid once packed is confirmed" for both, but they are two
  different renderings: **v2** exists only on `#slot-gearpack-at`
  (`_gpSummaryV2`), while the dashboard `#slot-gearpack` and the two secondary
  grids are always the **v1** summary. Reading them as one surface is what let
  the inventory's F1 — a live-trip card stating a pre-departure fact — go
  unnoticed.
- **§24.3 did not change.** The storage map is this appendix's alone, and the
  inventory defers to it by name.
- **The inventory's §23.6 is a *target*, §24.2 here is *current state*.** Where they
  differ — the full panel is editable today, and the inventory's target says it
  should become the read surface — that difference is the work, not a conflict.
  §24.2 records what ships; the inventory's §23.6 records what each surface owes.

#### 24.13.2 The one finding that is also a correctness bug

The inventory's **F6** — `atGearToolStatus()` taking its total from
`atGearPackCounts()` (the closet) and `_readGearPackRailStatus()` filtering its
own key set — is a breach of §24.3.1 by two readers. That is why the inventory files
it as an ownership finding and **this appendix files it as a defect**: it is the
reported `20/68 packed`, where one label carries the closet's count beside a
missing-item half that is checklist-aware, so the chip states two universes at
once.

Its fix belongs in §24.5.2 (or §24.5.1, when it lands) and its guard is a gate in the
shape of `audit:gear-storage-ownership`: no production module may produce a
packed/total pair outside `gearPackChecklistProgress()`.

#### 24.13.3 The rest of the inventory's findings are not defects

The inventory's F1–F5 and F7 are statements about **purpose** — a live-trip card
stating a pre-departure fact, an audit job with no canvas surface, one weight
split rendered four times, two components called a companion, a pass-through
panel, three summary designs. None is a wrong value, a lost write or a storage
breach, so they are deliberately **not** filed in §24.5. Filing them here would make
this appendix's defect list mean two different things, which is the failure mode
§24.11.2 was written to prevent.

---

### 24.14 Addendum (2026-09-29) — who may write the closet

The pack's relationship to the closet is now decided rather than implied. This
addendum records the **storage** consequences; the job-level contract (the four
rules) lives in §23.11 of this document, and the work is
the four-part closet hand-off series (now landed).

#### 24.14.1 The rule

**No surface outside the closet layer writes `td_gear_closet`.** The pack's
create path is a **dialog hand-off**: it launches the closet's own editor with a
pre-filled item and lets that editor own the write, its validation and its
invalidations. What the pack may do to the closet is *ask*.

This is the same boundary `audit:gear-storage-ownership` already enforces for the
pack's own keys, applied to the one key the pack is deliberately not the owner
of (§24.3).

#### 24.14.2 What that means per key

| Key | Consequence |
|---|---|
| `td_gear_closet` | Written only by the closet layer, through its own dialog. The pack reads it (`_getAllClosetItems`, `_getOwnedClosetItems`, `_getGearItems`) and never writes it. |
| `td_gear_packed_missing` | The **only** key a create-from-pack touches beyond the checklist: the ghost entry for the created name is deleted at save, so the placeholder is adopted rather than duplicated (inventory §23.11.4). |
| `td_gear_pack_weight_overrides` | Stays **pack-scope, deliberately**. A weight edited in the pack is *this pack's* number for the item; promoting it into the closet would give one item two weights, which is the drift class §24.5.2 documents. Written by `GearPackCore._setWeightOverrides`, never a closet path. |
| `td_gear_used_state` / `td_gear_worn_state` | Carried onto the created row; the ghost's flags must survive the hand-off (inventory §23.11.4 items 3–4). |
| `td_gear_checklist` | Touched only through `_writeChecklist`, which is what reopens the confirmation (§24.3) — and is why the create affordance is gated on that confirmation rather than on the trip's phase. |

#### 24.14.3 The hazard this rule protects against

The pack keys its rows by **normalized name**, and `td_gear_closet` is keyed by
whatever the closet's editor stored. A create-from-pack that appends a second row
whose name normalizes to an existing one creates exactly the split §24.3.1 and the
gear-storage-ownership note describe: a row the user ticked can read as unpacked
because the stored key differs from the name being looked up.

The path has no guard today: `_forceCreate: true` makes the dialog call
**`addGearItemServer`** (an append) even when a name is pre-filled
(`GearEditDialog.html:1966`, `:2380`), the server's add path has no uniqueness
check, and the app's only duplicate detector (`globalDetectGearDuplicates`) is
bound to CSV import. The hand-off's duplicate-name step adds the client-side warning at the one place
the pack can raise it — its own launch — without touching the shared dialog.

#### 24.14.4 Coverage today

| Row | Offers the hand-off? |
|---|---|
| Unowned recommendation row | yes (`GearPackRender.mjs:1108`) |
| Ghost row (popover action row) | yes (`GearPackRender.mjs:1268`), and the save clears the ghost |
| Swap drawer's create | yes (`globalShowAddGearModalWithPrefilledCategory`) |
| The backpack advisory's ghost list (`_gpGhostSummaryHtml`) | **no** — name/category/weight and Close only |
| Quick-add rows | a different action (`data-gp-qa-add`, `+ Add to Pack`) — adding to the *pack*, not the closet |

---

### 24.15 Addendum (2026-09-29) — §24.14's hand-off series, PR-GP-6 … PR-GP-9

All four landed. The rule is §24.14.1 (**no surface outside the closet layer writes `td_gear_closet`**);
these four make the pack's end of that hand-off uniform, guarded, and provable.

| PR | What | Verification |
|---|---|---|
| **GP-6** | The closet hand-off **addresses itself**. `data-gp-add-closet-name/-cat/-wt` carries the item, and the handler PREFERS those attributes before the existing ancestry resolution — so a button in the teleported ghost list (which has no `.gp-item-missing` ancestor by construction) opens the pre-filled create dialog instead of the closet panel. Every existing site is untouched, because the fallback is unchanged. `_gpGhostSummaryHtml` gains the per-row action, so the backpack advisory's ghost list stops being a dead end (it detected the ghosts, stated the fact, opened a list, and offered Close). `+ Add to Closet` is keyed (`widget.gearpack.addToCloset` + a per-item `addToClosetAria`) at all three sites — it was hardcoded English in two of them. | A test renders the list through the REAL renderer and pins both rows, the address attributes, and the per-item accessible name; a second case pins the quick-add box icon as NOT addressed, which is the spec's named regression risk (that icon is the attribute's OTHER meaning — open the closet PANEL). |
| **GP-7** | Creating from the pack now **asks when you already own the name**. The name is resolved through the pack's own canonical read (`_normGearName` over the owned closet) — the same resolution the row used to call the item unowned — and a match raises the shared confirmation with both honest choices: **Pack the one I own** (a PACK action; the item exists, so nothing is written to the closet) and **Create it anyway** (re-enters the unchanged launch). No match → the ordinary launch, unprompted. The prompt lives in the PACK, not the shared dialog: the dialog is the closet layer's surface, and teaching it the pack's normalization would put pack knowledge in the closet. | The matched branch is asserted **not** to reach the dialog bridge — the append is the whole hazard §24.14.3 describes. Also: exactly one prompt per action, both copy branches, and no prompt for a free name. **Mutation-proved**: skipping the warning fails 4 assertions. |
| **GP-8** | The create affordance is gated on `_readConfirmState().packedComplete !== true` — **one predicate, one place**, threaded to both row sites and the ghost list. The reason is storage, not taste: every pack mutation funnels through `_writeChecklist`, which calls `_invalidateGearConfirmation()` and drops `packedComplete`, so creating on a confirmed pack silently reopened the trip's confirmed pack. "Pre-deploy only" and "unconfirmed only" are the same instruction in the normal flow and disagree only for an active-but-unconfirmed trip — which is exactly the case where re-packing is legitimate, so the gate is the confirmation and NOT a second phase test. | Confirmed → no create action in the row markup; unconfirmed → it is there; the ghost list withholds the action but **still reports** the item (the honest fallback). `Pack`, `Swap`, the worn toggle, the weight picker and `Edit` on owned rows are untouched — the audit job needs them. |
| **GP-9** | The adoption contract is asserted, and the boundary is checkable. The five facts of inventory §23.11.4 run through the real seams: seed a ghost, tick it, set used + worn, invoke the dialog's save callback, then assert the ghost entry is **gone** (adopted, not duplicated), the tick survived, both flags carried, and the confirmation reopened. Plus a source-level boundary invariant in the repo's existing style: no `GearPack*.mjs` module **writes** `td_gear_closet` (reads are free), and the create path references one of the three sanctioned closet-editor bridges. | The boundary check carries an **anti-no-op floor**: it FAILS when it finds zero bridge references, because a sweep that silently stops matching must not read as a clean tree — the rule `audit:coordinate-pair-ownership` and `audit:widget-tints` already carry. **Mutation-proved**: renaming all three bridges fails it (and 20 other assertions); the tick/flag/confirmation facts are each read from storage, not from a comment. |

Two implementation notes worth keeping, because both were found by the new tests rather than by
reading the spec:

- **The pack's `t` is the two-argument `_tGp`.** Passing `{ name }` as a third argument printed the
  placeholder LITERALLY in the new `aria-label` ("Add {name} to your gear closet"). The interpolation
  now happens at the render site. A 3-arg resolver is the natural assumption and it is wrong here.
- **`data-gp-action="open-gear-closet"` is two meanings on one attribute.** The quick-add panel's box
  icon legitimately keeps it (open the PANEL), so "the confirmed pack offers no create action" cannot
  be asserted by the attribute's absence — it has to be scoped to the create button. A global
  assertion would have read the box icon as a leak and passed for the wrong reason.

`charcountMax` on the i18n audit was raised 750K → 755K with the reason recorded in-file: 12 new keys
(EN+ES), the `dupe.*` set being the reason the prompt can be honest in both locales. `public/`'s mirror
re-synced.

**Still open from the earlier sections** (unchanged, for the same reasons): GP-3 (`manual` default),
GP-4/GP-5 (auto-apply and the weather-window probe), §24.11.2 #4 (the mockup-parity gate that SKIPs
forever), and §24.11.2 #6 (the two remaining declared baseline writers).

---

## 25. Appendix C — the PR specs (PR-SEP-1 … PR-SEP-71)

> **Provenance.** Absorbed verbatim from `docs/pr-sep-1.md` … `docs/pr-sep-8.md` on 2026-09-29; those
> paths were deleted on the same day (§18 item 16). Spec *k* is §25.*k* here, and §17's index orders them.
> **PR-SEP-9 … PR-SEP-66 were written on 2026-09-29**, so the whole series is now specified here:
> spec *k* is §25.*k*, §17's index orders them, and the §17 rows carry `→ §25.k`. Eight of them
(25.1–25.8) came from absorbed files; the other fifty-eight were written from the findings. Both
> halves carry the same parts in the same order — scope · why · the decided shape (23.3–23.7 and
> 23.19 name that section for the decision it takes) · files changed · tests and what makes them able
> to fail · i18n keys · data, storage and migration · deployment · validation · rollback · non-goals ·
> series.

### 25.1 PR-SEP-1: One seam decides whether a gear name is already owned

**Fixes** audit §6 **D8** (C4) · **medium** · no dependencies · series index: §17 · **spec: §25.1**.

#### Scope

Add **name identity** to the canonical gear service and delete the three private
implementations of it.

The rule — what counts as "the same gear name" — is one judgement with four owners today
(audit §6 **D8**). This PR gives it one owner: `src/services/GearKit.mjs`, the module that
already owns the shared gear vocabulary (`TEMPS`/`bandForTemp`, `matchForBandActivity`,
`SUGGEST`, `requiredLayers`, `layerFor`, `fmtWt`, the badge vocabulary) and already attaches to
`window.GearKit` for the classic include-pipeline consumers that cannot `import`
(`src/services/GearKit.mjs:1996-1998`, AGENTS.md §8 — a sanctioned bridge).

This PR decides **who owns the name rule**. It changes no create, no rename and no delete. The
refusal is PR-SEP-2; the closet's guard is PR-SEP-3.

#### Why

Four implementations, two of them disagreeing:

| Where | Rule | `Sea to Summit` becomes |
|---|---|---|
| `GearClosetPanel._normItemName` (`:746`) | lowercase, runs of non-alphanumerics → one space | `sea to summit` |
| `GearClosetPanel._stemItemName` (`:751`) | the above, then strips version/model tokens (`v2`, `mk3`, bare numbers) | ` sea to summit` |
| `GearPackCore._normGearName` (`:727`) | lowercase, **all** non-alphanumerics removed | `seatosummit` |
| `GearPackWidget._gpOwnedTwinOf` (`:1837`) | the `GearPackCore` version | `seatosummit` |

Two surfaces can therefore return opposite answers to "do I already own this?" — which is
exactly the failure mode AGENTS.md §4.1 gate-protects for the coordinate pair, and the reason
PR-GP-7's pack-side guard (`_gpOwnedTwinOf`) could not simply be reused by the closet: the two
would have had to agree on the rule first.

There is also a **second**, more dangerous consequence hiding in the third row. A rule that
strips non-alphanumerics is lossy (`A+B` and `AB` collide), and a rule that strips bare numbers
merges items that differ *only* in a number — `Nalgene 1L` and `Nalgene 2L`. So this PR
publishes **two** keys, not one:

- `nameKey(name)` — the collision key: lowercase → strip diacritics → non-alphanumerics → single
  space → trim. **This is the only key PR-SEP-2's refusal may use.**
- `stemKey(name)` — `nameKey` minus version/model tokens. **Advisory only** (the pack's
  "you already own…" prompt and the closet's soft hint). Never a refusal.

That split is the point of the PR. Without it, PR-SEP-2 would ship a refusal that treats a 1L
and a 2L bottle as the same item — a worse defect than the one it fixes.

#### Decided shape

```js
// src/services/GearKit.mjs — added to the existing default-exported object
nameKey(name)                 // 'Sea to Summit' → 'sea to summit'; 'Nalgene—1L' → 'nalgene 1l'
stemKey(name)                 // 'Rain Shell V2' → 'rain shell'; 'Nalgene 2L' → 'nalgene 2l'  (2 is not a token)
sameNamedItem(a, b)           // nameKey(a) === nameKey(b)
ownedTwin(name, existingNames) // → { key, stem, exact, stemMatches[] } | null
```

- Diacritics fold (`Café Press` ≡ `Cafe Press`), because copy-paste from a shop page is the
  common path.
- The **space** form wins over the concatenated form: it is the one already used by the surface
  a user types into, and the concatenated form is the lossy one.
- `stemKey` strips only explicit model tokens (`v2`, `mk3`, `rev2`, `gen3`) and a trailing bare
  number *when a unit is absent*; a trailing number with a unit (`1L`, `750ml`, `2p`) is a
  distinguishing value, not a version. If a name's only difference from an owned item is its
  number, `stemKey` must **not** merge them.

Consumers migrate in this PR (call-site only, no behaviour change beyond agreement):

| Consumer | Change |
|---|---|
| `GearClosetPanel._normItemName` / `_stemItemName` (`:746`, `:751`) | become thin delegates to `window.GearKit.nameKey` / `.stemKey` |
| `GearPackCore._normGearName` (`:727`) | becomes a delegate |
| `GearPackWidget._gpOwnedTwinOf` (`:1837`) | keeps its shape, calls the kit's `ownedTwin` |

#### Files changed

| File | Change |
|---|---|
| `src/services/GearKit.mjs` | the four new functions + the token table. Self-contained (no imports) so the VM harnesses that strip ESM can still seed the bridge. Mirrored to `public/js/services/GearKit.mjs` by the build. |
| `src/services/GearKit.tests.js` | the corpus parity group (below). |
| `src/panels/GearClosetPanel.mjs` | `:746`, `:751` delegate; no other change. |
| `src/views/widgets/GearPackCore.mjs` | `:727` delegates. |
| `src/views/widgets/GearPackWidget.mjs` | `:1837` uses `ownedTwin`. |
| `docs/gear-optimizer-engine.md` | one line naming the seam (the doc already maps engine steps to functions). |

#### Tests — and what makes them able to fail

A name **corpus**, not examples. Each entry is a pair plus the expected verdict, and the group
asserts three things per entry:

| # | Assertion |
|---|---|
| 1 | `nameKey` is identical for both members of the pair (or differs, for the negative cases) |
| 2 | the **closet's answer and the pack's answer agree** — the same pair is fed through both call sites |
| 3 | the verdict does not change when the pair is reversed (`a,b` ≡ `b,a`) |

The corpus must contain, at minimum: `Sea to Summit` / `sea-to-summit`; `Café Press` /
`Cafe Press`; `Rain Shell V2` / `Rain Shell`; **`Nalgene 1L` / `Nalgene 2L` (must NOT match)**;
`Puffy Jacket 🧥` / `Puffy Jacket` (the gear-pack storage case AGENTS.md §4.3 records);
`A+B` / `AB` (must NOT match — the concatenated rule's loss is the reason it is not canonical);
and an empty/whitespace name (a key, but never an owned twin).

**Anti-no-op floor.** The group fails when the corpus yields **zero** matches or when either
consumer resolves to a *private* implementation instead of the kit's (the sweep that finds
nothing is the failure mode, the same rule `audit:coordinate-pair-ownership` carries). The
sweep reads the two files for their own normalizer bodies — a delegate is a call, not a body —
so re-introducing a private copy fails this PR's own suite rather than a future audit.

**Mutation proofs (the acceptance test of this PR; each mutant restored from a disk snapshot
and verified with a diff):**

- restore `GearPackCore._normGearName`'s body → parity assertion 2 fails on
  `Sea to Summit` / `sea-to-summit`;
- make `stemKey` strip a trailing number with a unit → the `Nalgene 1L`/`2L` negative case
  fails (this is the mutant that proves the split matters);
- delete the diacritics fold → `Café Press` fails;
- make the corpus empty → the anti-no-op floor fails.

#### i18n keys

None.

#### Data, storage and migration

None. No key, no stored value, no server call. The seed `td_gear_pack_strategy` and every
`GearPackCore` key keep their owner.

#### Deployment

Client-only, and it ships **before** PR-SEP-2: the refusal uses `nameKey`, so the key must exist
on the client that talks to the refusing server. The built mirror `public/js/services/GearKit.mjs`
must be regenerated in the same change (`npm run build` / the services mirror step) — a stale
mirror is the one way this PR can half-ship, and `check:mirror-pairs` catches it.

#### Risk

Medium, and the risk is concentrated in `stemKey`: any token table that strips too much turns a
"you already own this" hint into a wrong hint. Two mitigations are in the shape above — `stemKey`
is advisory-only, and the unit-aware number rule — and the corpus's negative cases fail if either
is undone.

#### Validation

- `node src/services/GearKit.tests.js` (the largest service suite in the app), then
  `node src/views/widgets/GearPackCore.tests.js`,
  `node src/views/widgets/GearPackWidget.tests.js`,
  `node src/panels/panel-content.tests.js`, `node src/panels/GearClosetPanel.tests.js` if present.
- `npm run check:mirror-pairs` (the new mirror), `npm run audit:gear-parity`,
  `npm run audit:gear-storage-ownership`, `npm run audit:console`, eslint on the touched files.
- The corpus is also the probe for the audit's §6 *Unknown* about how observable D1 is: run it
  over the working tree's own closet fixtures and report how many pairs the app would now call
  identical that it did not before.

#### Rollback

Revert the commit. Call sites return to their private bodies; no key, no persisted shape, no
server contract changes.

#### Non-goals

- The refusal itself (PR-SEP-2) and the closet's guard (PR-SEP-3).
- Fuzzy matching, typo distance or sound-alike matching. The rule stays normalizing, not
  inferential — the moment it guesses, the refusal becomes a data-loss risk of its own.
- Moving name identity out of `GearKit` into a new module. One more module is one more copy.

#### Series

PR-SEP-1 (this one) → PR-SEP-2 → PR-SEP-3. PR-SEP-2's tests cannot be written against a rule
that does not exist yet, which is why this lands first.

### 25.2 PR-SEP-2: A gear create or rename never overwrites an existing item

**Fixes** audit §6 **D1, D3** (C6) · **blocker** · depends on PR-SEP-1 · series index: §17 · **spec: §25.2**.

#### Scope

Make the server refuse the two operations that currently destroy data:

1. **create** an item whose name the user already owns → refuse, write **neither** store;
2. **rename** an item onto a name the user already owns → refuse, write **neither** store.

Both refusals are typed (`code: 'NAME_OWNED'`), carry the name that collided, and are decided by
PR-SEP-1's `nameKey` — **never** by `stemKey`, so `Nalgene 1L` and `Nalgene 2L` stay distinct
items.

This is the **blocker** of the series (audit §6 D1: "I added a second pot and my other pot
disappeared"). It is a server contract change: until it lands, no client-side guard can be
correct, because the client is not the only writer and the store the closet reads is written by
the mirror.

#### Why

`addGearItemServer` (`server/rpc/gear-items.js:663`) performs **no** uniqueness check and then:

```js
await collection.updateOne(
  { userId, name: itemName },
  { $set: doc, $setOnInsert: { userId, createdAt: timestamp() } },
  { upsert: true },
);
```

`doc` is `{ name, item, ...normalizeItemFields(item), updatedAt }` — every field the create form
did not supply is filled with `''`/`0`/`1`/`[]`. And the sheets mirror — the store the closet
actually reads, `getGearLibraryFull` → `GearRepository` → `sheets` (`server/rpc/gear-items.js:39`
says so) — is worse-behaved: `upsertRowToMasterGearSheet` (`:247`) matches the incoming name
against an existing row and replaces it wholesale, and `itemToSheetRow` (`:162`) initialises with
`new Array(columnCount).fill('')`, so every column the form omitted is blanked.

The app then reports success: `handleSuccess` (`src/components/GearEditDialog.html:3963`) toasts
`✅ "<name>" added to gear closet.` at `:3975`, and the create path is selected by `_forceCreate`
(`:1966`, `:2380`) precisely so a pre-filled create keeps ADD chrome.

**The illusion of a guard.** `ensureGearIndex` (`server/rpc/gear-items.js:360`) creates a unique
`{ userId, name }` index — on `gear_items`, the store the closet does **not** read, and it is
called with `strict = true` only *after* the create has already decided to write. So the app looks
like it enforces uniqueness and structurally cannot.

The rename half (D3) is a **two-store divergence**: on `gear_items`, `editGearItemServer` (`:695`)
handles the collision correctly (insert fails `11000` → update the existing name → delete the
original = one doc), but the sheets mirror is called with the **original** name, so it renames
*that* row to the duplicate name. Sheets now holds two rows sharing a name where `gear_items`
holds one — and `removeRowsFromMasterGearSheet` (`:48`) deletes **every** row whose name matches,
so a later delete of the one item removes the unrelated other.

#### The refusal contract

```json
{
  "error": "You already own \"<name>\".",
  "code": "NAME_OWNED",
  "name": "<normalized name as the user typed it>",
  "existing": { "name": "<the owned item's name>", "weightType": "base|worn|consumable" }
}
```

- **Precondition check before any write.** The ownership lookup happens on **both** stores before
  either is touched: `gear_items` by `nameKey`, and the sheets Master Gear rows by the same key
  (the rows are read through the existing header index — `sheetHeaderIndexes`, `:83`).
- **Atomicity of the refusal.** On `NAME_OWNED` neither `updateOne` nor
  `upsertRowToMasterGearSheet` has run, and `invalidateGearRepoCache` has not been called. The
  test asserts the *bytes* of both stores, not just the absence of a new row.
- **The transport passes the code through.** `server/server.js:2694` currently flattens anything
  that is not `VALIDATION_ERROR`:

  ```js
  const code = e.code === 'VALIDATION_ERROR' ? 'VALIDATION_ERROR' : 'RPC_EXECUTION_ERROR';
  ```

  → `const code = (e && e.code) ? e.code : 'RPC_EXECUTION_ERROR';`. Unknown codes reach the client
  as-is; a stale client that does not know `NAME_OWNED` shows its generic failure path (see
  Deployment).
- **Only the two explicit single-item operations refuse.** `importGearBatch`,
  `importGearItemsBulk` and `seedCategoryServer` upsert by design — an import must merge, never
  fail (audit §6 Protect). The refusal is attached to `addGearItemServer` and to
  `editGearItemServer`'s *rename* case only; editing **other fields** of an item without changing
  its name is untouched, as is editing an item to its own current name.

#### Realm — the rule must exist once, for both sides

The server imports the same module the client uses:

```js
import { GearKit } from '../src/services/GearKit.mjs';
```

This is legitimate: the module is self-contained (no imports), gates its bridge on
`typeof window !== 'undefined'` (`src/services/GearKit.mjs:1996-1998`), and the server already
imports browser-side source this way (`server/server.js:679` imports
`src/repositories/GearRepository.mjs`). **PR-SEP-1 must therefore keep the module import-safe on
the server** — no DOM at module scope, no top-level `window`.

*Alternative, recorded rather than taken:* a second normalizer under `server/`. Rejected — a
server copy and a client copy is D8 again, one file over, and this time the copies would decide
whether user data is destroyed.

#### Files changed

| File | Change |
|---|---|
| `server/rpc/gear-items.js` | the ownership lookup + refusal in the `addGearItemServer` branch (`:663`) and the rename case of `editGearItemServer` (`:695`); a shared `ownedByName(db, userId, nameKey)` helper beside `upsertRowToMasterGearSheet` (`:247`); no change to the delete/import paths. |
| `server/server.js` | the `:2694` code passthrough. |
| `server/rpc/gear-items.tests.js` | the refusal suite (below). |
| §24.14 (formerly `docs/gear-checklist-pack-consistency-audit.md`) | gains the refusal as the one place a name collision is decided server-side. |
| §24.15 (the GP-7 row) | reopened: its second option ("create a separate item") no longer describes anything the app can do. |

#### Tests

`server/rpc/gear-items.tests.js` (exists today; `execute`/`canHandle` are already its entry
points). Five facts, each its own test:

| # | Assertion |
|---|---|
| 1 | create with an owned name → `NAME_OWNED`; **both** stores byte-identical to their pre-call state |
| 2 | create with a free name → still works, both stores write (the regression that protects the fix) |
| 3 | the refusal is case-, whitespace- and punctuation-insensitive (`sea to summit`, `Sea To Summit`, `sea-to-summit` all refuse where `sea to summit` is owned) |
| 4 | rename onto an owned name → `NAME_OWNED`; both stores byte-identical **and** `gear_items` still holds exactly one document per item |
| 5 | delete removes exactly one row after a *successful* rename (the D3 ghost must be impossible to create) |
| 6 | `Nalgene 1L` is **not** a twin of `Nalgene 2L` (the `stemKey` guard), and `Puffy Jacket 🧥` **is** a twin of `Puffy Jacket` |

**Anti-no-op floor.** The suite fails if the ownership lookup returns nothing for a name it was
seeded with — a check that silently stops matching must not read as a clean tree. The floor is
asserted by seeding an owned name and requiring at least one `NAME_OWNED` in the run.

**Mutation proofs (acceptance test of this PR; each mutant restored from a disk snapshot and
diffed):**

- remove the ownership check from the create branch → tests 1 and 3 report;
- keep the `gear_items` check but drop the sheets check → test 1 reports on the sheets bytes;
- let the sheets mirror run on the refusal path → test 4 reports;
- replace `nameKey` with `stemKey` → test 6 reports (`Nalgene 1L`/`2L` merges);
- revert the transport passthrough → tests 1–4 report `RPC_EXECUTION_ERROR` instead of
  `NAME_OWNED`.

#### i18n keys

One new string per refusal, in the **client** PR that renders it (PR-SEP-3 owns the copy and the
keys). This PR returns the message; it does not translate. Noted here so the two PRs do not both
claim the same key.

#### Data, storage and migration

No schema change and no key change. **But the refusal changes behaviour for existing data**, and
one Unknown from the audit decides whether a migration is needed:

> does any user currently have two sheets rows sharing a name? (the D3 precondition)

This PR therefore ships with a **read-only probe** first, run against production before the
refusal is enabled:

```
for each user: group the Master Gear rows by GearKit.nameKey(name) having count > 1
report: userId (hashed), the colliding names, the row count
```

If the probe finds none, the refusal ships as-is. If it finds any, the PR gains a **one-pass
reconciliation** — merge duplicate rows per user (union of non-empty cells, last-write-wins on
weight, keeping the earliest `createdAt`) — with its own rollback (a pre-merge snapshot of the
affected rows) and its own test. It is not run speculatively: it deletes rows.

#### Deployment

- **Client and server ship together.** The refusal is a new server contract; the client that
  renders it is PR-SEP-3.
- **A stale client degrades, it does not corrupt.** An old client gets `NAME_OWNED`, does not
  recognise the code, and falls through to its generic error path — an inline failure with the
  server's message, where it used to overwrite. Worth stating rather than discovering: the item is
  *not* created, and the user is told why, but the copy is not yet the polished "you already own
  this — pack it instead?" of PR-SEP-3.
- No config, no env var, no migration flag. If the probe must gate the rollout, gate it on the
  reconciliation landing, not on a runtime flag — a flag here means two live contracts.

#### Risk

Medium-high, and the risk is **false refusals**: a user with two legitimately distinct items that
PR-SEP-1's key calls identical cannot create the third. Mitigations: the key is the
separator-normalizing one (not the lossy concatenating one), `stemKey` is excluded from the
refusal, and test 6 pins the `1L`/`2L` case. The second risk is a **partial write** if a future
edit moves the check after the first `updateOne`; test 1's byte comparison is what makes that
impossible to ship.

#### Validation

- `node server/rpc/gear-items.tests.js`, `node server/rpc-schemas.tests.js`,
  `node src/services/GearKit.tests.js` (the shared key), `node server/rpc-concurrency.tests.js`.
- `npm run audit:gear-storage-ownership` (the client must not gain a writer to compensate),
  `npm run audit:api-key-boundary` (the refusal returns user data — confirm no key material and no
  unrelated fields leak in `existing`), `npm run audit:server-routes`, `npm run check:all`.
- Security: the refusal is per-user (`userId` from the request context, never from `args`) and the
  cross-user case must be a test — a user must not be able to learn whether another user owns a
  name (the lookup is scoped, and the response names only the caller's own item).

#### Rollback

Revert the commit. The refusal disappears; nothing in either store was migrated by this PR (unless
the reconciliation ran, in which case its snapshot is the rollback). A stale **server** with a new
client is the dangerous pairing, so the revert order is server first only if the reconciliation
did not run — otherwise revert both together.

#### Non-goals

- The closet's client-side guard and the corrected pack prompt (PR-SEP-3).
- Deleting the sheets mirror or merging the two stores. The dual-store contract is deliberate
  (audit §6 Protect): the closet reads sheets.
- Widening the refusal to imports. Merging is what an import is for.
- Any change to `ensureGearIndex`. The unique index is real protection on the store it covers and
  is left exactly as it is; this PR adds the check the app was pretending the index already was.

#### Series

PR-SEP-1 (the key) → **PR-SEP-2 (this one)** → PR-SEP-3 (the surfaces). PR-SEP-1 was written
to make this PR's rule exist; PR-SEP-3 renders what this PR refuses.

### 25.3 PR-SEP-3: The closet refuses to create a duplicate, and the pack's prompt stops lying

**Fixes** audit §6 **D1, D4** (C6) · **high** · depends on PR-SEP-1, PR-SEP-2 · series index: §17 · **spec: §25.3**.

#### Scope

Give the two client surfaces that can ask for a duplicate create the *same* answer the server now
gives (PR-SEP-2), and correct the copy that promises something the store cannot do.

Three affordances, one rule:

| Affordance | Today | After |
|---|---|---|
| Closet toolbar `+ Add Item` (`GearClosetPanel.mjs:1926`) | opens the create dialog, no check | checks the seam; on a twin, offers **Open it** / **Create a separate item** |
| Closet group-header `+` (`:1936`) | the same | the same |
| Closet item detail → Duplicate (`:3627`) | pushes `<name> (Copy)`, then `addGearItemServer` | mints a **free** name through the seam, then calls the server |
| Pack's owned-twin prompt (`GearPackWidget.mjs:1855`) | says a second row "makes the pack read the item oddly", then offers *Create it anyway* | says what actually happens, and its second option creates a **separately-named** item |

The "create anyway" affordance is **deleted**, not reworded. Once PR-SEP-2 refuses, a control that
claims to create a duplicate is a control that lies in the same way the current one does.

#### Why

D1 says a create with an owned name overwrites. D4 says the app's own prompt makes it worse: the
pack's dialog tells the user *"Creating a second row with the same name makes the pack read the
item oddly — packed and unpacked at once. Pack the one you own, or create a separate item."* — and
its "create anyway" branch re-enters the launch with the **same name**
(`_gpLaunchClosetCreate`, `:1887`). The copy promises a parallel item and delivers an overwrite.
That is the C6 class in its purest form: a label describing behaviour the code does not have.

The closet has no guard at all. Its only duplicate detector in the whole codebase —
`window.globalDetectGearDuplicates` (`src/components/gearValidator.js:96`) — has zero callers
outside the dead legacy family (D5), which is precisely why D1 shipped without one.

Two further reasons this PR is separate from PR-SEP-2:

- **The server's refusal is a backstop, not an interface.** A user who types a name they own
  should be told *before* a round trip, and told something better than "that failed".
- **The Duplicate action is not a user error at all.** Its whole job is to make a second item; it
  must mint a name that is free, which is a *client* responsibility because only the client knows
  the user's own list without asking the server (`_readItems` + the seam).

And the mirror-of-D1 case: `globalDuplicateGearFromDetail` (`:3627`) pushes the copy into the local
cache **before** the RPC, so pressing Duplicate twice shows two `(Copy)` rows while the server
holds one (its sheets upsert overwrote the first) until `_gearFetched` is cleared. That is fixed
by minting, not by re-rendering.

#### The decided shape

**1. The closet's guard** (new `_ownedNameTwin(name)` in the panel, delegating to
`window.GearKit.ownedTwin`):

- On a twin → `window.globalShowConfirmDialogV2` (the shared dialog the panel already uses) with
  the item's name in the title and two real choices:
  - **Open "<name>"** → opens the existing item's edit form (the same path the row's own edit
    uses), because "you already own this" is usually followed by "…so let me fix it";
  - **Create a separate item** → mints a free name (`<name> (2)`, `<name> (3)`, …) through the
    seam and opens the create dialog with **that** name prefilled.
- On no twin → unchanged behaviour.
- The check runs on the **normalized** key, so `sea-to-summit` is caught too.

**2. Duplicate mints a free name:**

```
base = '<name> (Copy)'
while ownedTwin(base) → '<name> (Copy 2)', ' (Copy 3)', …   (bounded at 20, then a timestamp)
```

Then it calls `addGearItemServer` once, with the minted name, and only pushes into the cache after
the call resolves. (The failure half — the action's `.catch(function () {})` — is PR-SEP-5; this
PR stops the *duplicate* from being possible, not the silence from being swallowed.)

**3. The pack's prompt** keeps its shape and gets honest copy:

| key | before | after |
|---|---|---|
| `widget.gearpack.dupe.body` | "Creating a second row with the same name makes the pack read the item oddly — packed and unpacked at once. Pack the one you own, or create a separate item." | "You already own this item. Packing it adds the one you have; a second copy needs a different name." |
| `widget.gearpack.dupe.actions.create` | "Create it anyway" | "Create a separate item" |
| `widget.gearpack.dupe.actions.pack` | "Pack the one I own" | unchanged |

The second option now launches the closet's create with a **minted** name instead of the colliding
one. The dialog still opens in the closet — launching it is the boundary the gear documents settled
(§23.11: *the pack may launch the closet's editor; it may never be
it*), and this PR does not move it.

#### Files changed

| File | Change |
|---|---|
| `src/panels/GearClosetPanel.mjs` | `_ownedNameTwin`, the guard in `_triggerAddItem` (`:1926`) and `_triggerAddInGroup` (`:1936`), the minting in `globalDuplicateGearFromDetail` (`:3627`), the create-dialog prefill path used by "Create a separate item". |
| `src/panels/GearClosetPanel.css` | the inline resolution's dialog styling, if the shared dialog cannot carry the two labels — verify before adding a rule. |
| `src/views/widgets/GearPackWidget.mjs` | `_gpAskDuplicateCreate` (`:1855`): copy + the minted-name branch of `onCancel`. |
| `js/i18n-dict.mjs` | the keys below (EN + ES). |
| §24.15 (the GP-7 row) | reopened: its second option is corrected in the same change as the copy (audit §21 item 7). |
| §24.14 (formerly `docs/gear-checklist-pack-consistency-audit.md`) | gains the client half: the closet is the only surface that decides a *new* name, and it decides it with the server's key. |
| §23.11 | §23.11.2's "single gap" is closed; the boundary statement (§23.11.3) is unchanged. |

#### Tests

`src/panels/panel-content.tests.js` (the closet's suite; the add/duplicate paths are already
exercised there) — panel-level, no server:

| # | Assertion |
|---|---|
| 1 | `+ Add Item` with an owned name calls the guard, and **does not** open the create dialog |
| 2 | the dialog's "Open" choice opens the existing item's edit form (the same call the row's edit makes) |
| 3 | "Create a separate item" opens the create dialog with a name that is *not* owned, and the minted name is `"<name> (2)"` when `(2)` is free |
| 4 | Duplicate twice → two calls to `addGearItemServer` with **distinct** names (`(Copy)`, `(Copy 2)`), and the cache holds two distinct rows |
| 5 | `Nalgene 1L` does **not** trigger the guard when `Nalgene 2L` is owned (the `stemKey` exclusion, end-to-end) |
| 6 | a server `NAME_OWNED` reply renders the inline resolution, **not** the success toast (`GearEditDialog.html:3975`'s `added to gear closet` must not fire) |
| 7 | the pack's prompt: `widget.gearpack.dupe.actions.create` no longer reads as a duplicate-create, and its branch launches the closet with a minted name |

**Anti-no-op floor.** Group 1 fails if the guard is called with an empty name or if no owned name
in the fixture produces a twin — and the fixture's owned list must be seeded from the same
`GearKit.nameKey` the assertion uses, so a test that stops matching cannot pass as a clean tree.

**Mutation proofs (acceptance test of this PR; each mutant restored from a disk snapshot and
diffed):**

- remove the guard call from `_triggerAddItem` → test 1 reports;
- pass the colliding name to the create dialog from the "separate item" branch → test 3 reports;
- revert Duplicate's minting → test 4 reports (both calls carry `(Copy)`);
- strip the `(Copy N)` bump (always `(Copy)`) → test 4 reports on the second call;
- use `stemKey` for the guard → test 5 reports;
- restore the old prompt body → test 7 reports.

#### i18n keys (EN + ES)

| key | EN |
|---|---|
| `panel.gearCloset.dupeOwned.title` | You already own "{name}" |
| `panel.gearCloset.dupeOwned.body` | Opening it lets you change the one you have. A second item needs its own name. |
| `panel.gearCloset.dupeOwned.action.open` | Open "{name}" |
| `panel.gearCloset.dupeOwned.action.rename` | Create a separate item |
| `panel.gearCloset.dupeOwned.suggested` | Suggested name: {name} |
| `widget.gearpack.dupe.body` | *(replaced — see table above)* |
| `widget.gearpack.dupe.actions.create` | *(replaced — Create a separate item)* |

The Spanish values are required, not optional: this is a dialog a user reads before deciding
whether their data is replaced. `audit-i18n-dict-parse.mjs` enforces the catalog's size bound —
check the new total.

#### Data, storage and migration

None. No key changes; the minted name is an ordinary item name.

#### Deployment

Client-only, but it **must not ship before PR-SEP-2**: the guard is a courtesy check, and a client
whose guard is bypassed (an old tab, a second window) still reaches the server. Ship order is
`1 → 2 → 3`, and a partially-rolled-out fleet is safe in exactly that direction: an old client
against a new server gets a typed refusal (degraded copy), while a *new* client against an old
server would mint a name and then be overwritten — which is why PR-SEP-2 goes first.

#### Risk

Low-medium. The real risk is the **guard's tone**, not its logic: refusing a create without
offering a way forward is how duplicate-name bugs get re-filed as "the app won't let me add my
pot". Both branches (open the existing item / create a separate one) exist for that reason, and
test 3 pins the second.

Second risk: minted names accumulate (`(Copy 2)` … `(Copy 20)`). The bound plus the timestamp
fallback keeps it finite; the alternative (a `(Copy)` that silently reuses a name) is the defect
this PR removes.

#### Validation

- `node src/panels/panel-content.tests.js`, `node src/views/widgets/GearPackWidget.tests.js`
  (the pack's prompt is asserted there today), `node src/services/GearKit.tests.js`.
- `npm run audit:uikit`, `npm run audit:attr-escaping` (the new dialog strings interpolate a user's
  item name), `npm run audit:i18n`-class checks that exist (`audit-i18n-dict-parse.mjs` is
  pre-commit-wired — run it directly), `npm run audit:console`, `npm run audit:gear-parity`,
  eslint on the touched files.
- Browser: the unresolved question this PR must answer on screen — does the shared confirm dialog
  carry two action labels of this length at 320px, in Spanish? Measure before adding a bespoke
  dialog; if it does not fit, the fallback is an inline error in the create dialog's name field
  (which the dialog already has, `.emc-field-error`), not a second dialog implementation.

#### Rollback

Revert the commit. The server still refuses (PR-SEP-2), so the user-visible regression is the
poorer copy and the missing shortcut — not data loss. That asymmetry is deliberate: the guard is
the polite layer, the refusal is the safe one.

#### Non-goals

- Any pack-side closet editor, pack→closet weight promotion, or rule authoring. Unchanged and
  still forbidden (§23.11.3).
- The `.catch(function () {})` swallows on the add/duplicate failure paths (PR-SEP-5).
- Renaming existing duplicates in the user's data (that is PR-SEP-2's probe/reconciliation).
- Case-insensitive *search*, fuzzy suggestions, or a merge tool in the closet.

#### Series

PR-SEP-1 (the key) → PR-SEP-2 (the refusal) → **PR-SEP-3 (this one, the surfaces)**. With the
three landed, a duplicate create is impossible, and every surface that used to offer one offers a
way forward instead.

### 25.4 PR-SEP-4: The weight-type flip persists through `setGearWeightTypeServer`

**Fixes** audit §6 **D2** (C2) · **high** · no dependencies · series index: §17 · **spec: §25.4**.

#### Scope

Make the item detail's Base / Worn / Consumable button write to the server, through the RPC that
already exists for exactly this and has never been called.

The panel's flip is **optimistic**: the badge and the cache update immediately, the RPC follows,
and a rejection reverts both and says so. No new RPC, no new server code, no new key.

#### Why

The button is rendered at `src/panels/GearClosetPanel.mjs:3367` (`data-gc-detail="cycle-type"`) and
handled at `:4235`:

```js
else if (action === 'cycle-type') {
  var itm = allItems && allItems[idx];
  itm.isWorn = (nextType === 1);
  itm.isConsumable = (nextType === 2);
  itm.markedAsWeightType = nextType;
  window.localStorage.setItem('td_gear_closet', JSON.stringify(allItems));
  … _notifyGearChanged(); re-render the detail; re-mount …
```

**It issues no RPC.** The panel's whole RPC surface is `getGearLibraryFull`, `addGearItemServer`,
`editGearItemServer`, `deleteGearItemServer`. So the flip survives every re-render and dies on the
next server fetch — and in between, worn weight is excluded from base weight on every surface that
reads it, which is the part a user reports: *"I marked my puffy as worn and it went back to base
weight when I reloaded it."*

Meanwhile `setGearWeightTypeServer` is allowlisted (`server/rpc/gear-items.js:17`), implemented
(`:915`), and mirrors the type into **both** stores — `gear_items` and the sheets
`markedAsWeightType` column through `setWeightTypeInMasterGearSheet` (`:306`, with
`normalizeSheetWeightType` `:146` / `parseSheetWeightType` `:153`), then invalidates the repository
cache. Its only callers are `src/components/gearClosetData.mjs:482` and `:520` — reachable solely
through the legacy All Gear Manager (D5), which no surface can open. So the app has a working
two-store writer with **zero live callers**, and a live surface that writes one store and then
loses it.

Two smaller facts this PR cleans up in passing:

- `_persistInlineEdit` (`:3096`) **does** accept a `markedAsWeightType` patch (`:3108-3109`), and
  `_beginInlineEdit` (`:3139`) only ever emits `name`, `brand` or `weight` — so the branch is
  unreachable today. Either the flip routes through it or the branch goes; leaving a plausible
  write path that nothing calls is how the next reader concludes the flip persists.
- The button's `title` is a hardcoded English sentence
  (`title="Click to cycle weight type: Base / Worn / Consumable"`), which is the accessible
  description of a control whose whole job is a state change. It gets a key.

#### The decided shape

```js
// cycle-type handler
const next = (curr + 1) % 3;
_applyWeightTypeLocally(itm, next);          // badge + cache, synchronously
renderDetail();                              // unchanged paint path
window.API.rpc('setGearWeightTypeServer', itemName, next)
  .then(() => { _notifyGearChanged(); slotEl._gearFetched = false; })   // server is the truth:
  .catch((err) => {                                                     // revert + tell the user
    _applyWeightTypeLocally(itm, curr);
    _showInlineError(slotEl, _t('panel.gearCloset.weightType.failed', '…'));
    _notifyGearChanged();
  });
```

- **The pair on the wire is `(itemName, weightType)`** — the item's own name as stored and the
  numeric type (`0` base, `1` worn, `2` consumable). Verified against the two dead callers
  (`gearClosetData.mjs:482/520`) and the server's `parseSheetWeightType` (`:153`), which accepts
  the same three values.
- **Optimistic, not fire-and-forget.** The badge changes under the user's finger (a cycle control
  that lags a round trip feels broken), and the rejection reverts to the previous value rather than
  leaving a state the server never accepted — the D6/D10 class this series already treats as a
  defect.
- **The refetch wins.** On success the panel clears `_gearFetched` so the next mount re-reads,
  which is how "the flip persists" becomes observable rather than asserted.
- **No `editGearItemServer` route.** Editing the type is not an item edit: the dedicated RPC
  writes both stores in one call, and routing it through the general edit would reintroduce the
  mirror-gap class of D1/D3.
- **Offline.** If PR-SEP-5 queues gear mutations, this one joins that one list (a `gear_item_weight_type`
  kind) and the UI keeps the new value with a pending state instead of reverting. Until then it
  reverts and reports. The two PRs must not both define the policy: this PR's spec says *revert +
  report*, and PR-SEP-5 is where queueing is decided for the whole gear family.

#### Files changed

| File | Change |
|---|---|
| `src/panels/GearClosetPanel.mjs` | `_applyWeightTypeLocally(item, next)` (extracted from the inline block at `:4235`), the RPC call + revert; `_notifyGearChanged`/`_gearFetched` on the success path; the `title` at `:3367` via `_t`; the unreachable `markedAsWeightType` branch in `_persistInlineEdit` (`:3108-3109`) removed or documented as the inbound half of this flow. |
| `src/panels/panel-content.tests.js` | the three tests below. |
| `js/i18n-dict.mjs` | two keys (EN + ES). |
| `server/rpc/gear-items.js` | **none** — listed here to make the absence explicit: the handler exists, is allowlisted, and needs no change. A PR that arrives with a server diff for this has gone wrong. |

#### Tests (panel-level, per the series index)

| # | Assertion |
|---|---|
| 1 | the flip calls `window.API.rpc('setGearWeightTypeServer', <name>, <type>)` with the **right pair** for each of the three states (base→worn→consumable→base) |
| 2 | a rejected RPC reverts **both** the cache and the rendered badge, and shows the inline error |
| 3 | a re-mount (fresh `_readItems`) shows the server's value, not the clicked one — the test seeds the server's answer as the *old* type and asserts the badge follows the server |
| 4 | the badge's `title`/accessible description resolves through the dictionary in both locales |

**Anti-no-op floor.** Test 1 asserts the call count is exactly one per click (not ≥1) and test 3
asserts the refetch actually happened (`_gearFetched === false` after success); a suite that never
observes an RPC cannot pass by finding nothing.

**Mutation proofs (acceptance test of this PR; each mutant restored from a disk snapshot and
diffed):**

- delete the RPC call (the shipped state) → tests 1 and 3 report;
- keep the call but drop the `.catch` revert → test 2 reports;
- keep the call but never clear `_gearFetched` → test 3 reports;
- pass the index instead of the name (a plausible mistake: `allItems[idx]` is in hand) → test 1
  reports on the pair;
- revert the `title` to its literal → test 4 reports.

#### i18n keys (EN + ES)

| key | EN |
|---|---|
| `panel.gearCloset.weightType.cycleTitle` | Click to cycle weight type: Base / Worn / Consumable |
| `panel.gearCloset.weightType.failed` | Couldn't save the weight type — it's back to {type}. |

#### Data, storage and migration

**No key change, but a stated inconsistency this PR does not fix.** The closet keeps its own copy
in `td_gear_closet` (and the mirrored `trip_dialed_master_gear_cache`); after this PR the local
write is an optimistic cache, not a source of truth, which is the correct shape but not yet the
documented one. The adapter migration is PR-SEP-6, and this PR must not be read as having done it:
`td_gear_closet` is still written by hand at `:3244`-adjacent paths.

**Backfill:** none. An item whose type was flipped and lost is already at the server's value; there
is nothing to reconcile.

#### Deployment

Client-only. The RPC is already deployed and allowlisted (`server/rpc/gear-items.js:17`), so this
can ship ahead of or behind the server without a contract change — worth stating because the
series' other client PR (PR-SEP-3) cannot.

#### Risk

Low, with one behavioural nuance to get right: **the optimist's revert must not fight a later
refetch.** If a rejection reverts the local cache and the panel then fetches, the two agree (the
server never had the new value). If PR-SEP-5 later queues the mutation, the revert must be replaced
by a pending state in the *same* change — otherwise a queued write would be visually reverted and
then silently re-applied on reconnect.

Second risk: weight figures. Worn weight is excluded from base weight, so a wrong badge is a wrong
number on the hero, the pack and every summary. Test 3's refetch assertion is the guard; a fix that
persists the badge but leaves the derived figures stale would pass a naive test and fail the user.

#### Validation

- `node src/panels/panel-content.tests.js`, `node server/rpc/gear-items.tests.js` (the handler's
  own suite; unchanged but must stay green), `node src/views/widgets/GearPackWidget.tests.js`
  (the pack reads the same type through its own seam).
- `npm run audit:gear-storage-ownership` (the local write remains a non-owner access until
  PR-SEP-6 — the gate's count must not *grow*), `npm run audit:console`, eslint on the touched
  files.
- Browser: flip an item to Worn, hard-reload, confirm it is still Worn — and that the base-weight
  figure on the closet's own header changed accordingly. This is the one claim of the PR that a
  unit test can only approximate.

#### Rollback

Revert the commit. The flip returns to local-only, which is the shipped behaviour today — no
migration, no key, nothing to unwind.

#### Non-goals

- Queueing the mutation offline (PR-SEP-5's policy decision, one list for the whole gear family).
- The storage adapter (PR-SEP-6); this PR's local write stays where it is.
- Making the type a table column again. The table's Type column was removed deliberately (pinned
  by `src/panels/panel-content.tests.js:4739`); the detail button is the control.
- Any change to how worn weight is computed. The engine owns that
  (`docs/gear-optimizer-engine.md`); this PR only makes the input persist.

#### Series

Independent of PR-SEP-1–3 (no shared file, no shared rule) and a prerequisite for nothing.
It is placed fourth because it is the highest-value single fix in the batch after the blocker: one
call site, one already-written server half, and a user-visible number that is wrong until it lands.

### 25.5 PR-SEP-5: Offline gear add/edit is queued, and a failed write stops being announced as success

**Fixes** audit §6 **D6, D10** (C3) · **high** · depends on PR-SEP-2 (the add replay) · series index: §17 · **spec: §25.5**.

#### Scope

Three quarters of one promise — *"if the write did not happen, the user must not be shown that it
did"*:

1. **Queue the two mutations that have no offline path.** Deletes queue (`gear_item_delete`);
   adds and edits do not. The closet registers handlers for both and enqueues them on failure.
2. **Make the queue's registry total.** Every queued `type` has exactly one registered handler and
   every handler has a queued type. Today an unhandled type is retained **forever** and silently.
3. **Stop rendering a failed delete as a delete.** A rejected delete prunes the item locally, keeps
   `_gearFetched = true`, and never re-reads — so the row is gone for the session and returns on the
   next reload. It must re-read (or mark), and say what happened.

The dialog's own failure path (`GearEditDialog.html` `handleFailure`) is the model: it restores the
button, logs a redacted error, sets the save state to `error` and paints `role="alert"` with the
message. Nothing in this PR changes it — the PR copies its shape into the three paths that lack it.

#### Why — the measured chain

**Add/edit never queue.** `gear_item_delete` is enqueued on every failure
(`GearClosetPanel.mjs:2726`, `:2735` bulk; `:3594`, `:3600` single) and registered (`:4262`).
`gear_item_edit` is registered **by the optimiser panel only** (`GearOptimizerPanel.mjs:7287`), so a
queued edit has no handler when the optimiser has not mounted. `gear_item_add` **does not exist
anywhere** in the codebase. And the closet's own failure paths are silent: the inline edit's
`.catch` at `:3129` warns and stops, and the duplicate's is
`window.API.rpc('addGearItemServer', dup).catch(function () { });` (`:3652` — an empty function,
after the copy was already pushed into the cache at `:3636` and the panel re-mounted with
`_gearFetched = true` at `:3670`).

`src/views/index-shell.html:315` claims the boot ordering exists so `enqueue`/`registerHandler`
for `gear_item_delete` and `gear_item_edit` work. The ordering was fixed; the closet still never
enqueues.

**An unhandled type is retained forever, and nothing says so.** `src/services/OfflineQueueService.mjs`
(`flush`, `:104-143`):

```js
const handler = _handlers.get(item.type);
if (!handler) {
  // No registered handler yet; preserve item for later
  remaining.push(item);
  continue;
}
```

and on a throw, `if (item.attempts < 3) { remaining.push(item); }` — with the third attempt
**also** landing in `remaining`. So a queue item is never dropped and never surfaced: the only
consumer of the pending list is ChromeMounts' network badge (`src/shell/chrome/ChromeMounts.mjs:2672`,
`onChange`). A closet edit queued before the optimiser mounted sits in `offline_mutations_v1` for
the life of the account.

**A failed delete is a lie that persists (D10).** Add and edit clear the fetch flag
(`:1922`, `:3246`), so the panel re-reads. The delete paths do the opposite:
`slotEl._gearFetched = true; mount(slotEl);` in the bulk path (`:2742`, inside `.finally`) and in
`finishDelete` (`:3582`). `mount()` fetches only `if (!slotEl._gearFetched)` (`:2143`), so the
re-read is deliberately skipped and the locally-pruned cache is rendered. On rejection the item is
gone from the panel, the outbox takes the retry, and the screen never re-reads: *"I deleted
something, it disappeared, and then it was back"* — or worse, it is silently deleted later when the
queue replays.

#### The decided shape

**1. One registration per kind, owned by the surface that owns the mutation.**

| kind | registered by | payload |
|---|---|---|
| `gear_item_delete` | closet (`:4262`, unchanged) | `{ name }` |
| `gear_item_edit` | **closet** (moved off the optimiser) | `{ originalName, item }` → `editGearItemServer` |
| `gear_item_add` | **closet** (new) | `{ item }` → `addGearItemServer` |

The optimiser's `:7287` registration is removed, not duplicated: `registerHandler` writes into a
`Map`, so two registrations for one kind means **load order decides which one runs** — a C4 in
miniature, and the reason the closet's queued edit may have been replaying the optimiser's handler
or none at all.

**2. Enqueue at the point of failure, not at the point of intent.** The closet enqueues in the
`.catch` of the add (dialog callback), the inline edit (`:3129`), and the duplicate (`:3652`), next
to its delete precedent. The duplicate's queue entry carries the **minted** name (PR-SEP-3), so a
replay cannot collide.

**3. Honest failure.** Per path, the user-visible outcome:

| path | on rejection |
|---|---|
| add (dialog) | the dialog's `handleFailure` (unchanged) **plus** a queued retry; the toast `added to gear closet` (`GearEditDialog.html:3975`) never fires |
| inline edit | the previous value is restored in the cache and the row repaints; an inline notice says it will sync |
| duplicate | the copy is **not** left in the cache; the row returns; a queued retry is announced |
| delete (single + bulk) | the row is re-read: `_gearFetched = false` on the failure branch only, so `mount()` fetches and the truth returns; a notice says it is queued for retry |

**4. The service reports what it cannot run.** `flush()` gains a report of unhandled/failed types
(raw counts, no payloads — AGENTS.md §4.5) via the sanctioned seam
(`globalThis._Logger?.warn`), and `getPendingCount()`-style introspection is already there for the
badge. The alternative — dropping unknown kinds — is rejected: a queue item is user data, and a
newer client is the only one that can decide it is obsolete. What changes is that silence stops
being the default.

#### Files changed

| File | Change |
|---|---|
| `src/panels/GearClosetPanel.mjs` | `gear_item_edit` / `gear_item_add` registration beside `:4262`; enqueue in the add-callback, the inline-edit catch (`:3129`) and the duplicate catch (`:3652`); the delete failure branches (`:2742`, `:3582`) stop setting `_gearFetched = true` and re-read instead; the inline notices. |
| `src/panels/GearOptimizerPanel.mjs` | `:7287` registration removed (the closet owns the kind). |
| `src/services/OfflineQueueService.mjs` | the `flush()` report for unhandled/failed types (counts only; no payload, no user id). |
| `src/views/index-shell.html` | `:315`'s comment corrected: the ordering exists for the kinds actually enqueued, and adds the new ones. |
| `src/panels/panel-content.tests.js` | the panel tests below. |
| `src/services/OfflineQueueService.tests.js` | the service tests (create if absent — the service has no suite today, which is itself worth recording). |
| `js/i18n-dict.mjs` | the notice keys (EN + ES). |

#### Tests

**Panel** (`src/panels/panel-content.tests.js`):

| # | Assertion |
|---|---|
| 1 | a rejected inline edit enqueues `gear_item_edit` with `{ originalName, item }` **and** restores the previous value in the cache and the row |
| 2 | a rejected add enqueues `gear_item_add` with the item, and the success toast does not fire |
| 3 | a rejected duplicate enqueues with the **minted** name, and the pushed copy is removed from `cachedGearItems` |
| 4 | a rejected delete clears `_gearFetched` (so `mount()` re-reads) and shows the queued notice — and the item is present after the re-read in the simulated offline case |
| 5 | a successful delete still sets `_gearFetched = true` (the optimisation is not lost) |

**Service** (`src/services/OfflineQueueService.tests.js`):

| # | Assertion |
|---|---|
| 6 | `flush()` with a registered handler replays, removes the item, reports `{ processed: 1, remaining: 0 }` |
| 7 | `flush()` with an **unregistered** type preserves the item **and reports it** (the count is observable; today it is not) |
| 8 | a handler that throws retries up to 3 attempts, then appears in the report (it is never dropped) |

**Registry parity — the anti-no-op floor.** A source-level group: every `enqueue('<type>'` literal
in `src/` has exactly one `registerHandler('<type>'` literal in `src/`, and vice versa. The sweep
fails when it finds **zero** kinds (a regex that stopped matching must not read as a clean tree).
This is the check that makes the D6 class impossible to reintroduce: the *silence* was the defect,
and the queue's own registry is where it lived.

**Mutation proofs (acceptance test of this PR; each mutant restored from a disk snapshot and
diffed):**

- remove the closet's `gear_item_edit` registration → test 7's parity group reports, and the panel
  test 1's enqueue-with-no-handler case is caught by the service test;
- restore `_gearFetched = true` on the delete failure branch → test 4 reports;
- delete the enqueue from the add callback → test 2 reports;
- restore the duplicate's `.catch(function () { })` (no enqueue, copy left in cache) → test 3
  reports;
- make `flush()` drop unregistered items → test 7 reports (this mutant is the tempting
  "cleanup" a future contributor will propose; the test is what stops it).

#### i18n keys (EN + ES)

| key | EN |
|---|---|
| `panel.gearCloset.offline.saveQueued` | Saved offline — it will sync when you're back online. |
| `panel.gearCloset.offline.deleteQueued` | Deleted offline — the removal will sync when you're back online. |
| `panel.gearCloset.offline.reverted` | Couldn't save that change. It's back to what the server has. |

#### Data, storage and migration

One new persisted **queue** (`offline_mutations_v1`, `src/services/OfflineQueueService.mjs:15`) —
existing storage, new `type` values in it. Two contract notes:

- **Forward compatibility in the safe direction.** An older client that receives a queue containing
  `gear_item_add` has no handler and **preserves** it (that is `flush()`'s documented behaviour), so
  nothing is lost; the new client replays it. The reverse (a new client with an old queue) is a
  no-op because those types were never enqueued.
- **Retention is unbounded by design.** This PR makes the queue visible and reportable but does not
  add eviction. If a kind's handler is ever removed, its items stay pending — which the parity test
  now fails on, so the removal is a deliberate, visible act rather than a silent leak.

#### Deployment

Client-only; no server change and no RPC contract change. Two operational notes:

- The queue is per-account local storage, so this ships without a migration — but a repeated
  `flush()` failure will now emit a structured warning, which is the first time this subsystem has
  been observable. Expect it to report real pending items in the first days after release; that is
  the feature, not a regression.
- The index-shell comment correction matters for rollout: anyone reasoning about boot order from
  that comment has been reasoning about a set of kinds that was not the enqueued set.

#### Risk

Medium. Three named risks:

1. **A double-write on replay.** If a mutation actually reached the server but the client saw a
   timeout, the queued replay repeats it. Deletes and edits are idempotent by name; the **add** is
   not — which is exactly what PR-SEP-2's refusal makes safe (a replay of an owned name is refused,
   not duplicated). This PR therefore states its dependency on the refusal and must not ship
   before it.
2. **The re-read cost.** Clearing `_gearFetched` on every delete failure means a fetch per failed
   delete. That is one request per user action, on a path that was previously silent — acceptable,
   and worse only in the sense that it tells the truth.
3. **A handler that throws forever.** `flush()` retains the item indefinitely; the report makes it
   visible but does not bound it. Bounding it (a dead-letter state) is deliberately out of scope and
   recorded as a follow-up, because a dead-letter queue that nobody reads is another silence.

#### Validation

- `node src/panels/panel-content.tests.js`, `node src/services/OfflineQueueService.tests.js`
  (new), `node src/panels/GearOptimizerPanel.tests.js` if present,
  `node src/panels/GearClosetPanel.tests.js` if present.
- `npm run audit:console` (the new report must go through the sanctioned seam),
  `npm run audit:gear-storage-ownership` (the queue key is a service key, not a gear-data key
  — confirm the gate's count does not move), `npm run audit:localstorage-namespace` (the
  `offline_mutations_v1` key is registered where the namespace audit expects), eslint on the
  touched files.
- Browser: DevTools → offline → add an item, edit one, delete one; reload; the three notices must
  appear, and on going online the queue must drain to zero. This is the only way to falsify the
  claim that the retries are wired to the reconnect events rather than to a mount.

#### Rollback

Revert the commit. Queued items of the new types, if any, are preserved by the *old* client (no
handler → retained), so a rollback cannot lose a user's pending add; it can only postpone it.

#### Non-goals

- The storage adapter for gear **data** keys (PR-SEP-6) — this touch is the queue, a service key.
- A visible pending-mutations panel beyond the existing network badge; the notices are per-action.
- Retry backoff tuning, dead-letter eviction, or cross-device queue sync.
- Making the dialog's failure copy nicer: `handleFailure` is already the pattern the other three
  paths are being brought up to.

#### Series

Independent of PR-SEP-1–4 in *files*, dependent on PR-SEP-2 in *safety* (the add replay), and
a prerequisite for nothing. With it landed, the gear family's offline story is one story: every
mutation queues, every failure is visible, and no surface claims a write that did not happen.

### 25.6 PR-SEP-6: The closet's gear keys go through one storage adapter

**Fixes** audit §6 **D7** (C10) · **medium** · no dependencies · series index: §17 · **spec: §25.6**.

#### Scope

Give the closet cache (`td_gear_closet` + its hand-mirrored `trip_dialed_master_gear_cache`)
**one owner**: a small seam over `TripDialedStorage` (`js/trip-dialed-storage.mjs`), with the
versioned key, the legacy flat key as a read fallback, and an account-boundary reset that clears
both.

This is a **C10 migration, not a behaviour change**: the stored JSON is the same array, the same
readers see the same items, and the seam adds the namespace, the version marker, the fallback and
the reset that `AGENTS.md` §4.3 requires.

The audit's D7 describes this as nine closet writes. Measured, the surface is wider — which is
exactly why it needs one seam rather than nine edits.

#### Why

`js/trip-dialed-storage.mjs` is the app's versioned storage contract: `tripdialed.storage.v1.*`
keys (`:13-14`, `KEY_NAMESPACE` at `:52`), an explicit `USER_OWNED_KEYS` registry (`:62`) and
`resetOwned()` for account boundaries. **`td_gear_closet` is already registered as user-owned
(`:64`)** — the registry knows the key, and no writer goes through the mechanism that maintains it.

Measured (non-test), the pair has five writers and three removers:

| Module | Sites |
|---|---|
| `src/panels/GearClosetPanel.mjs` | writes `:58-59`, `:2124`, `:2671-2672`, `:3117-3118`, `:3244`, `:3545-3546`, `:3639-3640`, `:4246-4247` |
| `src/stores/appDataStore.mjs` | writes `:245-246` |
| `src/panels/GearOptimizerPanel.mjs` | writes `:6771-6772` |
| `src/components/gearClosetData.mjs` | removes `:84-85` (legacy family) |
| `src/components/ImportDialog.html` | removes `:920` |
| `src/auth/Login.html` | the account-boundary wipe list (`:1624`) |

and at least eight readers, in five plugins: `GearClosetPanel._readItems` (`:69`),
`GearClosetWidget.mjs:62`, `GearOptimizerPanel.mjs:465`, `ChromeMounts.mjs:184`,
`PitchGuidePanel.mjs:487` and `:755`, `GearCategoryWidget.mjs:103`,
`ActiveTripFullWidget.mjs:164`, `appDataStore.mjs:264` — most of them with their own
`td_gear_closet || td_all_gear || trip_dialed_master_gear_cache` fallback order.

Two consequences today, both the D1/D2 class the audit already files:

- **`_readItems()` prefers the local copy** (`:69` before any server call), which is what makes a
  locally-written mutation *look* like it worked (D7's stated reason for recording it).
- **The fallback order is copy-pasted**, so the surfaces can disagree about which cache is
  authoritative — and `td_all_gear` (read by three of them) is written by nothing at all.

#### The decided shape

```js
// src/stores/gearClosetCache.mjs  (new; ES module + the app's documented window bridge)
read()        // versioned key → legacy 'td_gear_closet' → legacy 'trip_dialed_master_gear_cache'
write(items)  // TripDialedStorage.set(KEY, items)  + legacy mirror for ONE release
remove()      // both keys
owner()       // 'tripdialed.storage.v1.td_gear_closet' — for the diagnostics surface
```

- **The versioned key is written first, then the legacy flat key is mirrored** for one release.
  The mirror is the migration bridge, not the design: readers in *other* plugins
  (`PitchGuidePanel`, `GearCategoryWidget`, `ActiveTripFullWidget`) cannot all be migrated in this
  PR without turning it into a cross-plugin change, and a reader that found nothing would show an
  empty closet — a worse outcome than a stale mirror. The mirror has a named removal PR (below) and
  a test that fails when the mirror outlives the migration.
- **`resetOwned()` owns the account boundary**, and the mirror is wiped by the same list that
  already names it (`src/auth/Login.html:1624`). The test asserts **both** keys are gone after a
  reset, because "the adapter clears its key" and "the user's gear is gone" are different claims.
- **The migration is read-compatible in both directions.** A store written by the old code (flat
  key only) is read by `read()`; a store written by the new code is read by the old code through
  the mirror. Every migration test in the suite is therefore also a rollback test.
- **The `td_all_gear` read fallback is deleted, not migrated** — nothing writes it (grep: three
  readers, zero writers), so carrying it forward would preserve a phantom. Recorded in the audit's
  §20.3 rejected list is the *opposite* claim (a documented legacy chain in
  `TripDialerFullWidget`); this is a different key with no writer and no comment.

#### Files changed

| File | Change |
|---|---|
| `src/stores/gearClosetCache.mjs` | new: the seam (read/write/remove/owner), built on `window.TripDialedStorage` with a documented flat-key fallback for the pre-boot case. |
| `js/trip-dialed-storage.mjs` | no key change (`td_gear_closet` is registered at `:64`); the adapter registers the legacy mirror's wipe behaviour if the registry is where that belongs — verify before editing. |
| `src/panels/GearClosetPanel.mjs` | the 8 write sites and `_readItems` route through the seam; `td_all_gear` dropped from the fallback. |
| `src/stores/appDataStore.mjs` | `:245-246` route through the seam. |
| `src/panels/GearOptimizerPanel.mjs` | `:6771-6772` route through the seam (the optimizer holds a *closet* cache, which is the ownership leak this closes). |
| `src/views/widgets/GearClosetWidget.mjs` | `:62` reads through the seam. |
| `src/shell/chrome/ChromeMounts.mjs` | `:184` (the "has gear?" probe) reads through the seam. |
| §24.14 (formerly `docs/gear-checklist-pack-consistency-audit.md`) | gains the cache seam as the one owner of the closet copy, distinct from `GearPackCore`'s pack keys. |

**Not in this PR** (and stated so the scope is unambiguous): `PitchGuidePanel.mjs:487/:755`,
`GearCategoryWidget.mjs:103`, `ActiveTripFullWidget.mjs:164`, `ImportDialog.html:920`,
`gearClosetData.mjs:84-85`. The first three keep working through the mirror; the last two are the
legacy family's writers and are removed by or after PR-SEP-7.

#### Tests

| # | Assertion |
|---|---|
| 1 | **old → new**: a store holding only the flat key is read by the seam (and by the panel) |
| 2 | **new → old**: after a seam write, the flat mirror holds the same array (the rollback path) |
| 3 | malformed values (`'{', 'null', '{}'`, a non-array) read as an empty list, and the seam never throws |
| 4 | `remove()` clears both keys; `resetOwned()` clears both (and leaves an unrelated registered key alone) |
| 5 | the version marker is written once, not per-write |
| 6 | `_readItems()` with a server copy and a stale local copy still prefers `cachedGearItems` and then the seam — the order is unchanged, only the source moved |
| 7 | `td_all_gear` is no longer consulted (a store holding only `td_all_gear` yields an empty list, matching "no writer" reality) — a deliberate behaviour change, asserted rather than discovered |

**Anti-no-op floor.** Group 2's mirror assertion fails if the seam writes only the versioned key
(the honest reading is "the migration is not finished, so do not ship"), and group 6 fails if the
seam is called zero times. A sweep that finds no call sites must not pass.

**Mutation proofs (acceptance test of this PR; each mutant restored from a disk snapshot and
diffed):**

- drop the versioned write (flat only) → test 1's counterpart and the version-marker test report;
- drop the mirror → test 2 reports (and the cross-plugin readers' own suites go red, which is the
  point);
- make `read()` prefer the flat key over the versioned one → test 1 reports on precedence;
- make `remove()` clear only one key → test 4 reports;
- restore the `td_all_gear` read → test 7 reports (this is the "helpful" mutant a future author adds
  when a surface looks broken; the test is what forces a conversation instead).

#### i18n keys

None.

#### Data, storage and migration

| | before | after |
|---|---|---|
| primary key | `td_gear_closet` | `tripdialed.storage.v1.td_gear_closet` |
| legacy | — | read fallback **and** write mirror for one release |
| mirror key | `trip_dialed_master_gear_cache` (written by hand at 7 sites) | written once, by the seam |
| account reset | `Login.html:1624`'s wipe list | the same list **plus** `resetOwned()` |
| `td_all_gear` | read fallback in three surfaces | deleted (no writer) |

No server change, no schema change, no user-visible data change. The key is already in
`USER_OWNED_KEYS` (`js/trip-dialed-storage.mjs:64`), so this is the migration the registry was
written for.

**Removal target (a follow-up PR, named here so the mirror cannot become permanent):** when
`PitchGuidePanel`, `GearCategoryWidget` and `ActiveTripFullWidget` read through the seam, delete the
mirror in one change that also flips test 2 from "the mirror holds the array" to "no flat key is
written". The audit's follow-up list should carry it; it is not a silent cleanup.

#### Deployment

Client-only. Rollout is safe in both directions because of the dual write: an older client reads the
mirror, a newer client prefers the versioned key. The one asymmetry to state: **the first write
after upgrade creates the versioned key**, so a user who upgrades and then rolls back loses nothing
but the version marker.

#### Risk

Medium, with the risk concentrated on **empty closets**: if any reader is missed, the user's gear
looks empty, which is indistinguishable from data loss to a user even though the data is intact.
Mitigations: the mirror covers un-migrated readers for a release; the versioned key is written
first; and the migration suite's old→new/new→old pair is the rollback proof. The second risk is
that the mirror is *forgotten about* rather than removed — the removal target above and test 2's
intended flip are named so that "still there" is a decision, not a drift.

#### Validation

- `node src/stores/gearClosetCache.tests.js` (new), `node src/panels/panel-content.tests.js`,
  `node src/panels/GearOptimizerPanel.tests.js` if present, `node js/trip-dialed-storage.tests.js`.
- `npm run audit:localstorage-namespace` (the seam must satisfy it, not be added to a baseline),
  `npm run audit:gear-storage-ownership` (the closet cache is **not** a `GearPackCore` key — confirm
  the baseline's count moves down, not up), `npm run audit:console`, eslint on the touched files.
- Browser: with the closet's settings page, verify the key names actually written (both keys hold
  the same array), then sign out and in and confirm the closet repopulates from the server — the
  account boundary is the one place a migration bug destroys data rather than hiding it.

#### Rollback

Revert the commit; the flat mirror keeps an older client working. If the versioned key has been
written and the revert must be complete, delete it explicitly (one line in the runbook) — do
**not** leave both keys with different values, which is exactly the two-owners state this PR
removes.

#### Non-goals

- The `GearPackCore` pack keys (`td_gear_checklist`, `td_gear_used_state`, …). One owner already
  (`src/views/widgets/GearPackCore.mjs`), enforced by `audit:gear-storage-ownership`; untouched.
- Migrating the foreign readers (the follow-up PR above).
- Making the server the cache's source of truth. The local copy is an offline read optimisation;
  D7's real complaint (a mutation that only wrote locally *looked* saved) is fixed by PR-SEP-4 and
  PR-SEP-5, not by storage.
- Any change to `_readItems()`'s precedence.

#### Series

PR-SEP-6 (this one) → PR-SEP-7 (the legacy family's removal, which drops three of the remaining
raw sites). It is otherwise independent of PR-SEP-1–5 and safe to land in parallel with them,
with one exception: PR-SEP-4 and PR-SEP-5 add local writes to the closet, so whichever lands second
must route through this seam rather than adding a tenth raw site.

### 25.7 PR-SEP-7: The legacy All Gear Manager is retired

**Fixes** audit §6 **D5** (C9, C5) · **medium** · depends on PR-SEP-6 · series index: §17 · **spec: §25.7**.

#### Scope

Delete the second, complete Gear Closet that ships, preloads and warms on every page load and can
be opened by nothing — **and preserve the handful of live seams its files happen to define**.

Measured, that second half is the whole job: 81 window globals are declared across the family, 53
have no caller outside it, and **13 of the 15 live names are also defined somewhere outside the
family**, so their family copies are duplicates rather than the implementation. Only one name
(`currentWeightUnit`) has no live definition and must move.

Depends on PR-SEP-6: the family's three raw `td_gear_closet` removals
(`src/components/gearClosetData.mjs:84-85`, `src/components/ImportDialog.html:920`) are the last
non-adapter accesses, and this PR removes two of them by deletion.

#### Why

`window.globalOpenAllGearManagerDirect` (`src/controllers/ModalsController.html:2124`) is the
**only** `global*Direct` opener defined anywhere in `src/` or `js/`, and it has **zero callers** in
`src/`, `js/` or `proposal/`. Its fragment is nevertheless built
(`server/build-legacy-pipeline.js:634`), preloaded (`src/views/index-shell.html:39`), warmed
(`FRAGMENTS_TO_WARM`, `ModalsController.html:2515`) and included (`index-shell.html:564`), with its
satellites included too (`gearLibraryStore.js`, `gearValidator.js`, `gearImporter.js`,
`filterEngine.js` at `:552-555`; `gearClosetDialogs.mjs` at `:1605`).

Three costs, each concrete:

1. **Two globals, one name, different signatures.** `globalDeleteGearItem(itemName, btnEl, event)`
   (`gearClosetDialogs.mjs:274`) and `globalDeleteGearItemFromDetail(idx)`
   (`GearClosetPanel.mjs:3535`) are one plausible autocomplete apart, and only the second is live.
2. **The app's only duplicate detector is dead.** `window.globalDetectGearDuplicates`
   (`src/components/gearValidator.js:96`) — the very normalized-name comparison whose absence made
   D1 possible (audit §6 D1/D8) — has zero callers outside the family. PR-SEP-1 replaces it with a
   shared seam rather than resurrecting it.
3. **It costs every page load** a preload, a warm, six included modules and a built fragment, for a
   modal that cannot be opened.

#### The retirement

#### Files changed

Mostly deletions, one relocation, and four registry regenerations — the tables below are the diff.

Order of work: (1) run the two greps in Validation and fill the seam table; (2) relocate
`currentWeightUnit`; (3) delete the files and the wiring; (4) rebuild and regenerate the baselines.

**Files deleted**

| File | Note |
|---|---|
| `src/components/AllGearManager.html` | the fragment itself |
| `src/components/gearClosetData.mjs` | + `gearClosetData.tests.js` |
| `src/components/gearClosetDialogs.mjs` | defines `globalDeleteGearItem` (the dead twin) |
| `src/components/gearLibraryStore.js` | |
| `src/components/gearImporter.js` | + `gearImporter.tests.js` |
| `src/components/filterEngine.js` | |
| `src/legacy/AllGearManagerComponent.mjs` | the other legacy half |
| `src/components/AllGearManager.dispatch.tests.js` | a regression suite for a surface nobody can open (it pins the AGM's delegated click dispatch) |

**Wiring removed** — `index-shell.html:39, :552-555, :564, :1605`;
`ModalsController.html:2124` (the opener) and `:2515` (`FRAGMENTS_TO_WARM`);
`server/build-legacy-pipeline.js:634` (the fragment pair) and `:651`
(`Component_AllGearManager`); `scripts/public-freshness-map.mjs:185` (the freshness pair);
`scripts/migrate-violators.mjs:34` (the migration tool's file list).

**Registries regenerated** — `scripts/public-freshness-manifest.json` (via `npm run build`),
`scripts/gas-style-baseline.json`, `scripts/window-namespace-repo-baseline.json` (which carries the
family's two entries and `globalOpenAllGearManagerDirect` at `:752`),
`scripts/font-contract-baseline.json` (two entries). The legacy manifest must stay consistent —
and note `audit:legacy-manifest` already fails on the pre-existing `logicTuner` entries, which is
**not** this PR's to fix and must not be "fixed" by touching them.

**One file survives, reduced** (`src/components/gearValidator.js`, listed here so the diff's only
non-deletion is explicit): of its three globals, `globalParseCSV` is live
(`ImportDialog.html`, `gearImporter.js`, `gearClosetData.mjs`) and the other two are not
(`globalDetectGearDuplicates`, `globalValidateGearCSVHeaders` — zero external consumers). The file
keeps the one live function with its header corrected to say so; the bridge name stays
`globalParseCSV` (renaming it would touch two live surfaces for no user benefit).

#### The live-seam table (13 duplicates + 1 relocation + 1 deletion)

Each name below is the reason a wholesale deletion would break the app. Verify each with the two
greps in Validation before deleting anything.

| Name | Live definition outside the family | Family copy |
|---|---|---|
| `globalShowImagePreview` | `GearClosetPanel.mjs` | delete |
| `globalExportGearLibraryToCsv` | `GearClosetPanel.mjs`, `js/gear-exporter.mjs` | delete |
| `globalClickSelectFile` | `GearClosetPanel.mjs`, `DashboardView.mjs` | delete |
| `globalSetWeightUnit` | `UnitsPanel.mjs`, `PluginsManager.html`, `PreferencesPanel.html` | delete |
| `globalImportDefaultGear` | `ImportDialog.html` | delete |
| `globalSoftRefreshAllGearManager` | `ImportDialog.html`, `GearEditDialog.html` | delete |
| `loadAllGearManager` | `ImportDialog.html`, `GearEditDialog.html`, `ModalsController.html` | delete |
| `invalidateAllGearCache` | `GearEditDialog.html`, `ModalsController.html` | delete |
| `globalGetActiveDocument` | `GearEditDialog.html`, `PreferencesPanel.html`, `ModalsController.html` | delete |
| `globalGenerateSampleGear` | `Onboarding_Welcome.html` | delete |
| `globalShowImportDialog` | `GearClosetPanel.mjs` | delete |
| `globalShowQuickEditGearModal` | `GearEditDialog.html` | delete |
| `globalParseCSV` | `gearValidator.js` (the survivor) | delete the `gearClosetData` copy |
| **`currentWeightUnit`** | **none** — declared only in `gearClosetData.mjs`; consumed by `GearEditDialog.html` | **relocate** before deleting (to `gearValidator.js`'s survivor scope, or replace the single consumer's read with the same value from Preferences) |
| `globalGenerateSampleRows` | none, and no live consumer | delete with the files |

`currentWeightUnit` is the one item that must not be done by deletion alone: its consumer is a live
dialog. The PR picks one of the two shapes above and **states which in the diff** — leaving both a
relocated global and a consumer read is the two-owners defect this series exists to remove.

#### Tests

| # | Assertion |
|---|---|
| 1 | the 15 names in the table each resolve to exactly **one** definition after the change (a source-level count, not a runtime probe) |
| 2 | `globalParseCSV` still resolves, and ImportDialog's CSV import path still parses (its existing suite) |
| 3 | `currentWeightUnit`'s consumer resolves after the relocation (assert the value path, not just the symbol) |
| 4 | no surviving source file references a deleted family file or the family's `Component_AllGearManager` key |
| 5 | the family's files are gone and the fragment is gone from `public/fragments/`, with the freshness map updated rather than bypassed |

**Anti-no-op floor.** Group 1 fails when the sweep finds **zero** definitions for a name in the
table — the failure mode here is a grep that stopped matching, which would let a name be deleted
silently. Group 4 fails when it reports zero references to check (a sweep that has nothing to
inspect is not evidence of cleanliness).

**Mutation proofs (acceptance test of this PR; each mutant restored from a disk snapshot and
diffed):**

- delete the family but keep one of its live names as the only definition (e.g. remove
  `Onboarding_Welcome.html`'s `globalGenerateSampleGear`) → test 1 reports;
- delete `currentWeightUnit` without relocating → test 3 reports;
- leave `gearValidator.js` undeleted but strip `globalParseCSV` → test 2 reports;
- remove the freshness-map pair but leave the built fragment → test 5 reports.

#### i18n keys

None added. Removing the family removes its strings' *uses*; the dictionary entries stay (they are
shared keys, and deleting them is a separate catalog decision with its own audit).

#### Data, storage and migration

No key change. The two removals this PR deletes were the last non-adapter writers of the closet
cache that PR-SEP-6 routes through the seam — which is why this PR depends on it rather than landing
alone: deleting them without the seam would leave the seam's write as the only writer, which is
correct, but the freshness of the cache on import would change. Verify the import path's cache
invalidation (`ImportDialog.html:915-920`'s comment names the reason) still happens through the
seam after the removal.

#### Deployment

Build-time plus client: the fragment disappears from the build, so this PR is not rollback-safe by
reverting only the client bundle — revert the commit and rebuild (`npm run build`) so the
`public/fragments/` output and the freshness manifest agree. No server change.

#### Risk

Medium-high, and the risk is **the seam table, not the deletion**. A name that looks dead inside
`src/` may be referenced by a built fragment or another legacy include (the reason the two greps in
Validation are run before and after). Mitigations: the table above is the checklist, group 1 is the
count that proves it, and the fragment's removal is verified in the built output rather than
assumed. Second risk: the baselines. Three of them count this family, so regenerating them is part
of the PR — and regenerating a baseline wholesale hides unrelated drift, so the diff must be
inspected for entries that are not this family's.

#### Validation

```bash
# before deleting anything — every name in the table, both directions
grep -rn "function <name>\|window\.<name>\s*=" src/ js/ --include=*.mjs --include=*.js --include=*.html
grep -rln "<name>" src/ js/ --include=*.mjs --include=*.js --include=*.html | grep -v tests
```

- `npm run build` + `npm run check:public-freshness` (the fragment and the manifest agree),
  `npm run check:mirror-pairs`, `npm run audit:legacy-manifest` (the pre-existing `logicTuner`
  failure is the baseline, not a regression), `npm run audit:gas-style`,
  `npm run audit:window-namespace:gate`, node `scripts/audit-attr-escaping.mjs` and the font-contract
  audit after regenerating their baselines.
- `node src/panels/panel-content.tests.js` (the closet is unaffected),
  `node src/components/ImportDialog.tests.js` if present (its parse path is the live dependency).
- Browser: the closet, the import dialog, the gear edit dialog, onboarding's sample-gear button and
  Preferences' weight unit must all still work — five surfaces, one pass, because that is exactly
  what the seam table protects.

#### Rollback

Revert the commit **and** rebuild (the fragment is build output). The two baselines and the manifest
revert with it; `public/fragments/all-gear-manager.html` is regenerated by the build.

#### Non-goals

- Deleting the family's i18n keys or its CSS. Separate catalog/asset decisions.
- Fixing `audit:legacy-manifest`'s `logicTuner` failure (pre-existing, unrelated).
- Resurrecting `globalDetectGearDuplicates` as the guard. PR-SEP-1's seam is the replacement, and
  reviving a dead global as the fix for a missing guard is how this family grew in the first place.
- Any change to `gearValidator.js` beyond removing its two dead globals.
- Touching `GearEditDialog` (live) or `ImportDialog` (live) beyond the invalidation call-site check.

#### Series

PR-SEP-6 → **PR-SEP-7** (this one). It is the last PR of the batch that touches shared chrome,
and the only one whose diff is mostly deletions: the family is roughly 6 files of implementation,
one fragment, one regression suite for an unreachable surface, and 53 globals no code calls.

### 25.8 PR-SEP-8: The closet stops maintaining a mirror that does not exist, and merges what it is sent

**Fixes** audit §6 **D9, D11** (C9, C5) · **medium** · no dependencies · series index: §17 · **spec: §25.8**.

#### Scope

Two halves, both about copies the code keeps of things it does not have:

1. **The dead `window.GearRepository` path (D9)** — four guarded blocks and one mis-argued cache
   call, removed with the decision written down rather than deleted quietly.
2. **The edit merge that drops three fields (D11)** — the backpack spec the dialog sent is copied
   back into the cache, so the detail card is not repainted from a copy the code knows is incomplete.

#### Why — D9: the mirror has never run

Every delete and the duplicate action attempt a local-mirror update through `window.GearRepository`,
each behind a `typeof` guard that reads as defensive:

| Site | Guard |
|---|---|
| bulk delete `GearClosetPanel.mjs:2680` | `if (window.GearRepository) { … deleteItem(it.id); … save(); }` |
| single delete `:3552` | the same guard inside `finishDelete` |
| duplicate `:3644` | `if (window.GearRepository && typeof window.GearRepository.createItem === 'function')` |
| read fallback `_readItems()` `:80` | `var repo = window.GearRepository; if (repo && typeof repo.getAll === 'function')` |

**Nothing in the browser ever defines it.** `GearRepository` is a real ESM class
(`src/repositories/GearRepository.mjs:65`, `export default class GearRepository`) consumed only by
the server (`server/server.js:679`), and a repo-wide search for any definition form finds exactly
two hits outside tests, both in the widget **preview sandbox**
(`src/components/WidgetsPanel.html:2299-2300`, which stashes the (undefined) current value and
installs a stub while a widget preview renders).

So all four blocks are dead, and the comment above the first one — `// 2. Remove from GearRepository`
(`:2679`) — names a step that does not happen. Two consequences the audit records as D9:

- the local mirror the code claims to maintain does not exist, which is why the client's only
  source of truth after a mutation is `cachedGearItems`/localStorage — the mechanism D1, D2 and D10
  all leaned on to *look* like they worked;
- **a test asserts a path users cannot reach**: `src/shell/shell.tests.js:1460` installs
  `window.GearRepository = { getAll: … }`, so a suite proves a branch the browser never takes.

**And the cache call is mis-argued.** `AppCache.clear('getGearLibraryFull')` appears **four** times
(`:2693`, `:2697`, `:3563`, `:3567` — window and `window.parent` variants of the bulk and single
paths), and `AppCache.clear` is declared with **no parameters** (`js/app-cache.mjs:342`), so the
argument is ignored and the call empties the whole app cache. It over-clears rather than
under-clears, and the correct targeted call sits immediately before each one
(`AppCache.invalidate('gear-import')`, `:2692`/`:2696`/`:3562`/`:3566`, matching the invalidation
key `getGearLibraryFull` declares in `js/rpc-cache-policy.mjs:92`). So the argument goes, the call
stays (a full clear after a bulk delete is defensible; a *misleading* one is not).

**Decision: remove, do not wire.** Wiring the blocks to a real client-side repository would create a
second owner of closet data in the browser — the exact class PR-SEP-6 is removing — and the server
already owns persistence. The mirror is deleted and the comment corrected to say where the local
copy actually lives.

#### Why — D11: the merge drops the backpack spec

`_itemToEditVocabulary` (`:3065`) hands the dialog a full field set including the backpack spec
(`isBackpack` `:3078`, `capacityL` `:3079`, `comfortWeightG` `:3080`). The merge that applies the
dialog's result back to the cache — inside `_openEditForm`'s callback (`:3204`) — copies name,
display name, brand, category, subcategory, description, image, URL, weight, weight type, best-for
temperature and activity, tags, price, quantity and unit, and **not** those three.

The callback then re-mounts with `_gearFetched = false`, so a refetch corrects the list — but before
it lands it explicitly repaints the open detail subpanel from the merged cache
(`_refreshDetailSubpanel(fresh, idx)` at `:3251`, `fresh = _readItems()[idx]` at `:3250`), and the
detail card reads exactly those three fields (`:524` capacity, `:1081` comfort weight, `:1428`
backpack layout). So saving a capacity change on a backpack can repaint its own card **without** a
capacity until the network answer arrives.

#### Decided shape

- Delete the four `GearRepository` blocks and drop `GearRepository` from the file entirely; correct
  the `// 2. Remove from GearRepository` comment to name what actually happens (the local cache is
  updated above it, and the server call below).
- Remove the four `AppCache.clear(…)` arguments; keep `invalidate('gear-import')`.
- `shell.tests.js:1460` stops installing the double. If a group in that suite then fails, that group
  was asserting an unreachable branch — delete the assertion and record it (a suite whose coverage
  number drops for this reason is more honest, not less).
- Merge `isBackpack`, `capacityL` and `comfortWeightG` with the same coercion
  `_itemToEditVocabulary` applies, so `undefined` stays absent rather than becoming `null`.
- The backpack spec stays in the item DTO, the row builder, the sheet header index and
  `ensureColumns` (audit §6 Protect) — this PR changes the client merge only, and the server
  round-trip is what the refetch asserts.

#### Files changed

| File | Change |
|---|---|
| `src/panels/GearClosetPanel.mjs` | the four `GearRepository` blocks (`:80`, `:2680`, `:3552`, `:3644`) and their comments; the four `AppCache.clear` arguments (`:2693`, `:2697`, `:3563`, `:3567`); the merge at `:3204` (+ the three fields). |
| `src/shell/shell.tests.js` | `:1460`'s sandbox double removed; any assertion that depended on it removed with a note. |
| `src/panels/panel-content.tests.js` | the merge group and the source invariants below. |
| §24.14 (formerly `docs/gear-checklist-pack-consistency-audit.md`) | a line in §24.14 recording that the browser has **no** client repository, so no future PR looks for one. |

#### Tests

| # | Assertion |
|---|---|
| 1 | **merge completeness**: saving a backpack with a changed `capacityL` (and `comfortWeightG`, and `isBackpack: true`) repaints the detail card with the new values **before** any refetch resolves |
| 2 | the same three fields survive a refetch that returns them (the round-trip is not only local) |
| 3 | a non-backpack edit is unaffected (`isBackpack` absent, capacity row absent) |
| 4 | **source invariant**: `src/panels/GearClosetPanel.mjs` contains no `GearRepository` reference |
| 5 | **source invariant**: no `AppCache.clear(` in the file passes an argument, and each delete path still calls `invalidate('gear-import')` |

**Anti-no-op floor.** Group 4 fails when the sweep matches **nothing at all** (the file must still
be scanned and must still contain its other service calls), and group 5 fails if it cannot find at
least one `invalidate('gear-import')` — a sweep that stops matching must not read as a clean tree,
which is precisely the failure this PR is about.

**Mutation proofs (acceptance test of this PR; each mutant restored from a disk snapshot and
diffed):**

- restore one `GearRepository` guard → group 4 reports (one guard is enough);
- restore one `AppCache.clear('getGearLibraryFull')` → group 5 reports;
- drop `capacityL` from the merge → group 1 reports;
- remove the detail repaint (`:3251`) instead of fixing the merge → group 1 must **still** report
  (the test asserts the user-visible value, not the call), which is the check that keeps the fix in
  the merge rather than in the repaint's trigger;
- make the merge coerce `undefined` to `null` → group 3 reports on the backpack row appearing for a
  non-backpack item.

#### i18n keys

None.

#### Data, storage and migration

None. No key, no shape, no server call. The deleted blocks wrote nothing (their guards were never
true), so the diff cannot change persisted state — the one place the PR must be honest about that is
`AppCache`: dropping the argument makes the clear *whole-cache* by signature rather than by
accident, which changes nothing observable, because that is what it already did.

#### Deployment

Client-only, no contract change, and provably behaviour-free apart from D11's three fields. It can
land before or after any other PR in the series — with one ordering note: if PR-SEP-6 lands first,
`:80`'s read fallback is already inside the seam, and this PR's deletion is a one-line diff instead
of a block.

#### Risk

Low. The only real risk is the **`shell.tests.js` change**: removing a sandbox double can expose an
assertion that was passing for the wrong reason. That is the intent — the double represented a
dependency that does not exist — and the PR must report, in its description, which assertions were
removed and why, rather than adjusting them to keep a green count.

Second risk: the source invariants are string-based, so a future refactor that legitimately needs a
`GearRepository` symbol in this file would fail them. The message must say what to do (read the
audit's §6 D9 and the §24.14 line this PR adds) so the failure is a prompt, not a mystery.

#### Validation

- `node src/panels/panel-content.tests.js`, `node src/shell/shell.tests.js` (expect the removed
  group's count to drop), `node src/views/widgets/GearClosetWidget.tests.js` if present.
- `npm run audit:console`, `npm run audit:gear-storage-ownership` (the count must not move — nothing
  here is a storage change), `npm run audit:uikit` (the detail card's rendering is touched by
  group 1's assertion), eslint on the touched files.
- Browser: open a backpack, change capacity, save, and watch the detail card *without* a reload —
  the field the PR is about is only observable in that window, which is why the unit test asserts
  the pre-refetch paint.

#### Rollback

Revert the commit. Nothing persisted, nothing migrated; the only loss is D11's correctness, which
returns with the incomplete merge.

#### Non-goals

- Wiring a client-side gear repository. Explicitly rejected above; the server owns persistence.
- Changing `_readItems()`'s precedence or the storage seam (PR-SEP-6).
- The widget-preview sandbox's `GearRepository` stub (`WidgetsPanel.html:2299-2300`). That stub is
  correct: a preview sandbox must neutralise services it does not provide.
- Touching the mirror-authorship question (`td_gear_closet`'s writers) — PR-SEP-6/7 own it.
- Retiring `gearClosetData.mjs`'s remaining copy of the same dead guards — PR-SEP-7 deletes the file
  wholesale.

#### Series

Independent of PR-SEP-1–7 in dependencies (it shares a file with PR-SEP-3/4/5/6, so it should not
be one of two concurrent branches on `GearClosetPanel.mjs`). With it landed, the closet's delete and
duplicate paths contain no reasoning about a client repository, and the one test that pretended one
existed is gone.

### 25.9 PR-SEP-9: One gear count and one dismissal store in the Trip Dialer

**Fixes** audit §7.1 **D12, D13** (C4, C5) · **medium** · no dependencies · series index: §17 · **spec: §25.9**.

#### Scope

One reader for "how many gear items does this user own", and one set of accessors for the two
dismissal stores, shared by the dashboard dialer and the Active-Trip dialer. The *store* split stays.

#### Why

Two private readers of one fact. `readGearItemCount()` (`src/views/widgets/TripDialerWidget.mjs:1035-1050`)
asks the canonical seam and falls back to `td_gear_closet`; `_readGearClosetCount()`
(`TripDialerFullWidget.mjs:475-490`) walks a four-key chain — `td_gear_closet` →
`trip_dialed_master_gear_cache` → `td_gear_closet_items` → `gear_items` — whose middle two are
written by nothing in the tree, which the file's own comment admits (`:473-474`). The two numbers
coincide whenever `appDataStore` is loaded, which is why nobody has reported it: they diverge in
exactly the offline/first-boot states the longer chain was written for.

D13 is the same shape one layer up. `readDismissed` / `isSuggestionDismissed` /
`dismissSuggestionId` / `restoreAllSuggestions` over `td_guide_dismissed_suggestions` are declared
twice (`TripDialerWidget.mjs:969-997`, `TripDialerFullWidget.mjs:457`), the dashboard pair over
`td_guide_dashboard_dismissed` twice (`TripDialerWidget.mjs:1005-1030`,
`TripDialerFullWidget.mjs:1055-1075`), and the rule-id → copy map twice
(`TripDialerWidget.mjs:2308`, `:2324` … vs `TripDialerFullWidget.mjs:1094`), with the
`tips_not_started` branch written out in both files (`:2309` vs `:1220`).

#### Decided shape

A module the two widgets **import** — `src/views/widgets/trip-dialer-facts.mjs` — exporting
`readGearItemCount`, `readDismissed`, `isSuggestionDismissed`, `dismissSuggestionId`,
`restoreAllSuggestions`, `readDashboardDismissed`, `dismissDashboardSuggestionId`, and the
rule-id → copy map. Two decisions the spec makes explicitly:

- **The gear count keeps its fallback chain and gains an order.** The canonical seam first
  (`window.appDataStore` / `getGearCount`, else `getGearLibraryFull`), then `td_gear_closet`, then
  the two legacy keys — the chain lives *inside* the seam, so a surface cannot choose a different
  chain. The dead middle keys stay reachable, as §7.1's Protect note requires.
- **The two dismissal stores stay separate.** The keys encode a real distinction (app-level vs
  trip-bound, and the trip-bound list is reset by a trip fingerprint,
  `TripDialerWidget.mjs:1265-1279`). Only the accessors merge — merging the keys would silently
  make a dashboard dismissal vanish on deploy.

#### Files changed

| File | Change |
|---|---|
| `src/views/widgets/trip-dialer-facts.mjs` | new: the readers, the accessors and the rule map, moved verbatim |
| `src/views/widgets/TripDialerWidget.mjs` | imports the module; the eight declarations and both duplicate maps are deleted |
| `src/views/widgets/TripDialerFullWidget.mjs` | imports the module; `_readGearClosetCount`, its two accessor pairs and its rule map are deleted |

#### Tests — and what makes them able to fail

- **The divergence test.** Load a store carrying `td_gear_closet` but **no** `appDataStore`, mount
  both dialers, assert one number. Mutation-proved: restore the four-key chain and the two surfaces
  report differently on a fixture whose `trip_dialed_master_gear_cache` holds a stale array.
- **The rule-map parity test.** Assert the ids both widgets can emit come from one table — the
  fixture is a store with one row per nullable rule id, so a re-added local map fails it.
- **Anti-no-op floor.** The parity test must be *derived* over the map, not over a hand-listed pair;
  a sweep that finds zero ids fails rather than passes (the shape `audit:coordinate-pair-ownership`
  carries).

#### i18n keys

None — the copy the rule map holds is the existing keys, moved.

#### Data, storage and migration

No key, shape or meaning changes; both dismissal keys and their reset semantics are untouched. The
gear-count chain keeps every key it reads today.

#### Deployment

Client-only, no server contract, no build step beyond `npm run build`. Ship as one change: a
partially-migrated state is two implementations again.

#### Validation

`node src/views/widgets/TripDialerWidget.tests.js`, `node src/views/widgets/TripDialerFullWidget.tests.js`,
`npm run audit:window-namespace:gate` (a new module file must not add unregistered globals),
`npm run audit:gas-style`, `npm run build` + `npm run check:public-freshness`.

#### Rollback

Revert the commit. Nothing persisted changes, so a revert is complete.

#### Non-goals

- Merging the two dismissal keys, or changing the trip-fingerprint reset.
- Deleting the legacy gear-count fallbacks (they are the offline/first-boot path).
- The reader dialects themselves — D14/D15 are PR-SEP-10, and they are separate because they are
  wrong *shapes* rather than duplicated ones.

#### Series

PR-SEP-9 and PR-SEP-10 both touch the dialer's borrowed facts and can land in either order; 9 first
is cheaper, because 10 rewrites two of the readers this PR relocates.

---

### 25.10 PR-SEP-10: The dialer's borrowed facts are read in their owner's shape

**Fixes** audit §7.1 **D14, D15** (C1, C6, C5) · **high** · no dependencies · series index: §17 · **spec: §25.10**.

#### Scope

Two dead rules, one on each side of the seam: the tips nudge gets a writer, and the achievement
count stops counting a dialect the cache's owner never writes.

#### Why

**D14.** `tips_not_started` reads `readTipsViewed()`
(`src/views/widgets/TripDialerWidget.mjs:1136-1148`) → `td_tips_viewed` → `parsed.length`, and the
rule fires while that is 0 (`:2310`). The key has **no writer anywhere in the tree**: its only
occurrences are that reader, four tests that inject it, the spec that documents it
(`docs/trip-guide-widget-spec.md:486`), and `public/`. The four tip widgets contain no write of any
kind — the only `viewed|seen` matches are two `mouseenter` handlers that pause the auto-rotation
(`TipsWidget.mjs:148`, `TrailTipsWidget.mjs:241`) — and the key is not in the storage registry. A
missing key parses to `[]`, so the threshold is permanently met and the only silence available is
the dismissal, which is itself the lie.

**D15.** One cache, two readers, two vocabularies. `readAchievementCount()`
(`TripDialerWidget.mjs:1118-1133`) counts a badge when `unlocked === true || completed === true ||
date`, `TripDialerFullWidget.mjs:1349-1355` counts `earned || unlocked || completed || date != null`,
and the owner writes **neither** `unlocked` nor `completed` nor `date`: every row is
`{ earned: !!(state && state.earned), earnedAt: … }` (`src/repositories/AchievementRepository.mjs:251-252`,
contract at `:15`). The `Object.keys` branch cannot rescue it — the cache is an array. The rule
(`TripDialerWidget.mjs:2324-2338`, fires at 3) is dead while the full widget, one file over, counts
the same badges correctly.

#### Decided shape

- **The write.** The tips plugin owns the marker, and it is written once per surface where a tip is
  actually shown: `TipsWidget.mjs`, `TipsFullWidget.mjs`, `TrailTipsWidget.mjs`,
  `TrailTipsFullWidget.mjs` record the tip id on render-through (not on mount, so an unread tip
  still counts as unread). The key joins the registry in `js/trip-dialed-storage.mjs` with its
  namespace, shape (`string[]`) and removal plan, and a malformed value is healed to `[]`.
- **The read.** Both dialer readers count `earned === true` / `earnedAt`, i.e. the owner's shape,
  and the two files use one predicate. No compatibility branch for the retired spellings: they were
  never written, so there is nothing to be compatible with — that is the point of the finding, and
  a "belt and braces" extra spelling would re-open the drift.
- Suggested but not required by the audit: the reader keeps returning a neutral value when the cache
  is absent (§7.1 Protect), so a rule stays silent rather than fabricating a measurement.

#### Files changed

| File | Change |
|---|---|
| `src/views/widgets/TipsWidget.mjs`, `TipsFullWidget.mjs`, `TrailTipsWidget.mjs`, `TrailTipsFullWidget.mjs` | the `td_tips_viewed` writer at the render-through seam |
| `src/views/widgets/TripDialerWidget.mjs` | `readTipsViewed` heals a malformed value; `readAchievementCount` reads `earned`/`earnedAt` |
| `src/views/widgets/TripDialerFullWidget.mjs` | the same achievement predicate (one shared helper, not a second copy — PR-SEP-9's module is the natural home) |
| `js/trip-dialed-storage.mjs` | `td_tips_viewed` registered (namespace, shape, removal plan) |

#### Tests — and what makes them able to fail

- **The achievement rule, from the owner's own shape.** A cache with three `earned: true` rows
  produces the suggestion; two do not. Mutation-proved: revert the predicate to `unlocked` and the
  first assertion fails.
- **The tips nudge clears.** Render a tip → the marker is written → the suggestion is gone;
  delete the write and the test fails. This is the assertion that does not exist today, and the
  four tests that inject `td_tips_viewed` as fixture state keep passing (they pin the reader, which
  is not the defect).
- **Anti-no-op floor.** The tips test must assert the *store*, not a returned value: a reader-only
  assertion cannot distinguish "written" from "injected by the fixture".

#### i18n keys

None new. The rule's existing copy (`tips_not_started`, `achievements_unlocked`) is unchanged —
only its reachability changes.

#### Data, storage and migration

One new key (`td_tips_viewed`, `string[]`, device-local, wipe at the account boundary). No migration:
absent means "never viewed", which is today's behaviour, so an existing user simply starts clearing
the nudge after their next tip. The achievement cache's field contract does not change — the reader
moves to it.

#### Deployment

Client-only, and the two halves are independent: shipping the tips writer alone makes the nudge
clearable; shipping the achievement predicate alone makes the badge suggestion appear. Both are
strictly improvements on their own, which is why they are one PR rather than a batch.

#### Validation

`node src/views/widgets/TripDialerWidget.tests.js`, `TripDialerFullWidget.tests.js`,
`node src/views/widgets/TipsWidget.tests.js` (and the traversal variants),
`node js/trip-dialed-storage.tests.js`, `npm run audit:gas-style`, `npm run build`.

#### Rollback

Revert. The new key becomes unused; no user data depends on it.

#### Non-goals

- Making the tips attribution richer (per-tip read state, "read all"). The rule needs one boolean-ish
  fact and the store holds a list because a list is the honest shape.
- Any change to how a dismissal silences a suggestion.

#### Series

Independent. If both land in one window, 19.9's shared module is the better home for the achievement
predicate than a third copy of it.

---

### 25.11 PR-SEP-11: One `globalShowPanel`, a rendered Smart Insights tab, one pitch scorer

**Fixes** audit §7.2 **D16, D17, D18** (C9, C4, C5) · **high** · no dependencies · series index: §17 · **spec: §25.11**.

#### Scope

Three defects on one seam, in dependency order: decide which `globalShowPanel` survives and fold the
other's behaviour into it; give the declared `insights` surface a way in; remove the second copy of
the pitch scorers or pin both copies.

#### Why

**D17, and it comes first because it is a correctness bug.** `TripDialedBridge.register()` is a plain
`window[name] = value` (`src/shell/TripDialedBridge.mjs:293-303`), so the ID name has one slot and
two writers: the shell's implementation (`src/shell/InspectorSlot.mjs:1167-1235`, with an alias map
at `:1171`, the WidgetRegistry FullWidget bridge at `:1184-1201`, and the `[data-panel-name]` inline
fallback at `:1210-1235`) and `src/views/ActiveTripView.mjs:14032-14130`, installed at `:14144`. The
AT copy has **no** FullWidget bridge, and when an id resolves to nothing it silently substitutes the
first inline panel: `if (!panelEls[panelName] && keys.length > 0) { panelName = keys[0]; }`
(`:14092-14095`). The deployed rail dispatches every non-map tool tab through
`globalShowPanel(tabId)` (`RailMounts.mjs:399`), and `pitch` / `journal` are ids only the **bridge**
can open — so the same click either opens the panel or lands on an unrelated one, depending on which
copy is installed.

**D16.** `RailMounts.mjs:208-230` walks `plugin.surfaces.sidebar` and skips every entry whose `mode`
is not `dashboard` (`:215`); the deployed rail is a hardcoded seven-tab list (`:316-338`). `pitch`
declares a deployed tab and gets one because it is *in* that list; `insights` declares one, has an
icon defined for it (`:281`), and was not remembered. The panel itself is fine
(`InsightsFullWidget.mjs:23` renders the `data-panel-name="insights"` element AT-25 names).

**D18.** `_pitchScoreFor`, `_pitchWorstNight` and `_pitchDrivers` are defined twice
(`InsightsWidget.mjs:340/314/350`, `InsightsFullWidget.mjs:148/157/181`). Both `_pitchScoreFor`
copies delegate to `window._computePitchScore`, so they agree today — maintained by two independent
edits rather than one owner.

#### Decided shape

- **One implementation, in the shell, with the AT's routing as a branch.** The shell copy wins
  (it carries the FullWidget bridge the rail depends on). The AT's
  `atRoutePanelToSideInspector` routing moves into it as an explicit branch, and the silent
  first-panel substitution becomes an explicit failure: an unknown id returns falsy so
  `RailMounts.mjs:1073-1075`'s existing warning can speak. `ActiveTripView.mjs` imports the shell's
  function or drops its copy — it does not keep a second one under the same name.
- **The first step is the probe.** Which copy is installed after an AT mount depends on module
  evaluation order, and the audit records that as *Suspected* (§8's D17 note). The PR opens with the
  live check — open `pitch` from the rail after entering an Active Trip — because it decides whether
  this is a latent or a live bug, and it belongs in the PR description either way.
- **`insights` gets its way in, or the fixture stops claiming one.** The choice is `insights` joining
  the deployed tab list or its fixture entry becoming `mode: 'dashboard'`; both are defensible and
  the PR states which and why in the fixture's own comment, next to `pitch`'s precedent.
- **The scorers move behind the seam.** `InsightsFullWidget`'s `_deriveFallback`
  (`:413`, called at `:406`, guarded by `_seam()` at `:289-295`) **stays** — its comment names the
  standalone-mount path it exists for. If the two copies cannot be collapsed in one change, the PR
  ships the transitive test that pins them equal instead of a deletion.

#### Files changed

| File | Change |
|---|---|
| `src/shell/InspectorSlot.mjs` | the merged `globalShowPanel`: alias map, FullWidget bridge, AT routing branch, and an explicit unknown-id return |
| `src/views/ActiveTripView.mjs` | its copy and its `window.globalShowPanel` assignment removed; callers route to the shell's |
| `src/shell/chrome/RailMounts.mjs` | `DEPLOYED_TABS` gains `insights`, or nothing (if the fixture moves instead) |
| `fixtures/plugin-surfaces.json5` | the `insights`/`pitch` comment recording the decided rule |
| `src/views/widgets/Insights*.mjs` | the scorers behind one seam, or the parity test |

#### Tests — and what makes them able to fail

- **Both code paths, one fixture.** An id only the bridge can open (`pitch`, `journal`) plus an
  AT-only inline id (`insights`) asserted after an Active Trip mount — the assertion that fails
  today under the AT copy.
- **The unknown id.** `globalShowPanel('nonexistent')` returns falsy and does **not** open the first
  inline panel; mutation-proved by restoring the substitution.
- **Identity.** After an AT mount, `window.globalShowPanel` is still the shell's function (a
  comparison the current code fails).
- **Scorer parity** (only if the copies stay): three functions × two implementations, asserted equal
  over a fixture of nights, with the anti-no-op floor that a fixture producing no score fails.
- **Anti-no-op floor for the rail half.** A derived check that every declared deployed tab is in the
  rendered list (or explicitly exempted) — a sweep that finds no declared tabs fails.

#### i18n keys

None new. The unknown-id path reuses the rail's existing warning string.

#### Data, storage and migration

None. No persisted key is read or written by this PR.

#### Deployment

Client-only, one commit — the three parts must ship together, because a merged `globalShowPanel`
with the old AT assignment still in place is the same bug with more code.

#### Validation

`node src/shell/shell.tests.js`, `node src/views/widgets/InsightsWidget.tests.js`,
`node src/views/ActiveTripView.tests.js`, `npm run audit:window-namespace:gate` (the assignment
disappears; the baseline should shrink), `npm run audit:gas-style`, `npm run build`.

#### Rollback

Revert. The three findings return, which is the current state.

#### Non-goals

- Rewriting the rail or the tab model — the deployed tab list is the *specific* thing being fixed.
- Moving insights out of the Active Trip's inline panel; both surfaces may exist.
- Deleting `_deriveFallback` (see the Protect note above).

#### Series

Independent of the gear and dashboard series. It is the highest-value item in stage 2 because it is
the only finding in the batch whose symptom a user can hit by clicking a rail tab.

---

### 25.12 PR-SEP-12: A rejected crew write stops being reported as saved

**Fixes** audit §7.4 **D19** (C3, C2) · **high** · no dependencies · series index: §17 · **spec: §25.12**.

#### Scope

Crew add/edit, delete and reorder must either reach the server or say they did not. The local cache
stays — what changes is what the UI claims about it.

#### Why

`_persistMember` writes localStorage first and treats that as the success oracle
(`src/panels/CrewPanel.mjs:486-497`), and every RPC failure is converted into success:

```
CrewPanel.mjs:492   .catch(function () { if (callback) callback(true);  // localStorage save succeeded, don't block UI });
CrewPanel.mjs:499-509   _deleteServerMember: both branches call back with true
CrewPanel.mjs:511-521   _persistOrder: the catch calls back with no error
CrewPanel.mjs:453-483   _loadMembers: prefers server data when non-empty, overwriting the local cache
```

The combination is what makes the loss invisible: the cache can never disagree with the UI, and the
next load replaces it with the server's answer. Adding a partner shows the member and reports
success; the next load — or another device — removes them with nothing having told the user. This is
§6's D6/D10 class in its second plugin, and `AGENTS.md` §6.2 already requires the offline path to be
tested; the crew path has no such test.

#### Decided shape

- **The write reports.** `_persistMember`, `_deleteServerMember` and `_persistOrder` await the RPC;
  a rejection marks the row pending (or removes it, for delete) and surfaces the failure inline with
  a retry affordance. No success callback on a failed write.
- **A failed add is queueable, because it is an upsert by id.** The offline outbox carries two kinds
  today (`js/offline-outbox.mjs:43-46`); this PR adds the crew kind(s) using the same pattern, so an
  offline edit survives a reload *and* is reported as pending rather than saved. Whether the family
  rule becomes "queue everything idempotent" is the same policy PR-SEP-4/5 set for gear; the spec
  adopts that answer rather than inventing a second one.
- **The cache's role is stated.** It is a read cache with a pending overlay, not the source of
  truth; `_loadMembers` keeps preferring the server, and a pending local row is not overwritten by a
  server payload that predates it (the outbox's replay is what resolves the conflict).
- **Weights.** The roster's weights feed a pack total (§7.4's reason for `high`): a pending member
  must be visibly pending, and must not silently change a number a gear surface already reported.

#### Files changed

| File | Change |
|---|---|
| `src/panels/CrewPanel.mjs` | the three writers await and report; the pending overlay in `_loadMembers` |
| `js/offline-outbox.mjs` | the crew kind(s) in `KIND_METHODS` |
| `src/panels/CrewPanel.html` (or its CSS) | the pending/failed row state and the inline error |
| `js/i18n-dict.mjs` | the new strings (EN + ES) |

#### Tests — and what makes them able to fail

- **The rejection.** A `saveCrewMember` that rejects must not report success, must mark the row
  pending, and must not show it as saved after a re-mount. Mutation-proved: restore
  `callback(true)` and the first assertion fails.
- **Delete and reorder**, same fixture, because their catch blocks are separate code paths.
- **The queue.** With the outbox stubbed offline, the mutation is queued exactly once and the row
  stays pending; replaying the outbox converges the roster to the server's.
- **Anti-no-op floor.** The suite must assert on rendered state *and* on the outbox, so a test that
  only checks the RPC was called cannot pass.

#### i18n keys

New, EN + ES: `crew.row.pending`, `crew.row.retry`, `crew.save.failed` (and the aria labels for the
pending row). No existing copy changes.

#### Data, storage and migration

No key change. The local cache keeps its name and shape; the outbox gains kinds, which is additive
and ignored by older clients. A queued mutation from before this PR does not exist (none is written
today), so there is no replay migration.

#### Deployment

Client-only. The server contract is unchanged — the RPCs already exist and already reject; the PR
stops hiding that.

#### Validation

`node src/panels/panel-content.tests.js`, `node js/offline-outbox.tests.js`,
`npm run audit:console` (the new failure path must use the sanctioned seams),
`npm run audit:uikit` (the pending row), `npm run build` + `npm run check:public-freshness`.

#### Rollback

Revert. The outbox kinds become unused, nothing else depends on them.

#### Non-goals

- Making the crew roster server-first for reads (the audit's Unknown: `_syncSelfMember`'s
  reconciliation is a separate change).
- Any change to the crew schema, or to who may edit a shared crew.

#### Series

Independent, and the cheapest high-severity fix in the whole audit: three `catch` bodies and a row
state.

---

### 25.13 PR-SEP-13: One custom activity, one writer, one store

**Fixes** audit §7.5 **D20, D21** (C4, C2, C9) · **medium** · no dependencies · series index: §17 · **spec: §25.13**.

#### Scope

One store for the user's custom activity, one writer, and a declaration for the second panel that
half of the duplicate writing lives in.

#### Why

One fact, three stores, two writers inside one plugin, five readers:

| Role | Site | Store |
|---|---|---|
| writer | `src/panels/ActivitiesConfigPanel.mjs:230-243` (`actCfgCommitCustom`) | `customActivityName` + `customIntensity` |
| writer | `src/panels/CustomActivityPackPanel.mjs:163-165` (`commitSave`, keys at `:4-5`, helpers at `:13-20`) | the same two flat keys |
| writer | `js/views/trip-designer/state.mjs:1254` (`TD_CUSTOM_ACTIVITY_KEY`) | `td_custom_activity` (JSON document) |
| reader | `src/panels/HistoryPanel.mjs:183` then `:188` | designer JSON first, flat key second |
| reader | `src/components/GearEditDialog.html:1519-1530` | both, "storage seams" in its own comment |
| reader | `src/panels/GearOptimizerPanel.mjs:516-521`, `MapPanel.mjs:531` | the flat key |

Both panels announce the same sentence with no coordination, and neither write goes through the
canonical adapter (`AGENTS.md` §4.3). D21 is the structural half: `custom-activity-pack` is
registered (`src/views/index-shell.html:1679`) and appears in Preferences' icon map
(`src/components/PreferencesPanel.html:3583`), but the fixture declares only `activities-config` for
this plugin — which is why the duplicate writer is not visible where a duplicate writer is normally
caught. The same check over all 35 registrations finds **14** undeclared ids; the other thirteen are
settings/shell panels and belong to the stage-5 sweep, not here.

#### Decided shape

- **One canonical store: `td_custom_activity` (the JSON document),** because it is the shape that can
  carry the activity's identity and intensity together and it is already what the designer reads
  first. The flat pair becomes a read-compatible shim, read only when the JSON is absent, and is
  written **only** by a one-way migration on first read (so a device that has only the old pair keeps
  its answer and stops carrying two).
- **One writer function,** exported by the panel that owns the activity configuration, used by both
  panels and by the designer. The two panels may both exist as entry points; they may not both own a
  write.
- **The registry gets the second panel declared,** or the registration goes. Whichever is chosen is
  recorded in the fixture with one comment, and the panel-id check that would catch the third
  undeclared writer is PR-SEP-15's third part (the two rail lists) plus the stage-5 sweep.
- **Declaration order:** PR-SEP-13 lands before PR-SEP-18, because 18 classifies storage keys at the
  account boundary and the custom-activity key's identity must be settled first.

#### Files changed

| File | Change |
|---|---|
| `src/panels/ActivitiesConfigPanel.mjs` | the canonical writer; no direct `setItem` |
| `src/panels/CustomActivityPackPanel.mjs` | calls the canonical writer |
| `js/views/trip-designer/activity.mjs`, `state.mjs` | the designer reads and writes the same store through the same seam |
| `src/panels/HistoryPanel.mjs`, `GearOptimizerPanel.mjs`, `MapPanel.mjs`, `src/components/GearEditDialog.html` | read through the seam, not the flat pair |
| `fixtures/plugin-surfaces.json5` | `custom-activity-pack` declared, or its registration removed |

#### Tests — and what makes them able to fail

- **Two panels, one answer.** Save from each panel, assert one stored document and one rendered
  name in the reader surfaces. Mutation-proved: restore the second writer and the two panels'
  values diverge.
- **The shim.** A store with only the flat pair still answers, and the first read migrates it —
  asserted in both directions (old-only, new-only, both), the storage-migration shape
  `AGENTS.md` §4.3 requires.
- **The fixture check.** The derived declaration check fails when a registered panel with a writer
  is undeclared (floor: a check that finds no registered ids fails).

#### i18n keys

None new. The two panels' announcement sentence already exists; the PR makes it fire once per save.

#### Data, storage and migration

- Canonical: `td_custom_activity` (JSON). Compatibility: `customActivityName` / `customIntensity`
  (flat, read-only after this change).
- Migration is read-time and one-way, so no user is left with a value the app cannot see, and a
  downgrade still finds the flat pair (the PR does not delete it).
- Registration/removal plan for the shim is recorded where the reader lives, with a target: the shim
  goes when the designer's JSON has been canonical for one release.

#### Deployment

Client-only; the designer and the two panels must ship together, or a save from one overwrites the
other's format.

#### Validation

`node src/panels/panel-content.tests.js`, `node js/views/trip-designer/*.tests.js` (state/activity),
`npm run audit:widget-plugins` (the fixture edit), `npm run audit:gas-style`, `npm run build`.

#### Rollback

Revert. A store written by the new shape is still readable by the old code only through the shim, so
the rollback order is: revert the writers first, then (if needed) the migration.

#### Non-goals

- The per-activity enable toggles (`activity_<label>`): device-local by design, already registered
  (`js/trip-dialed-storage.mjs:164`), not part of this finding.
- Deciding whether both panels should exist at all — the PR requires only that they share a writer.

#### Series

Before PR-SEP-18. With PR-SEP-15 it shares the "registry list checked by nothing" theme but touches
no file.

---

### 25.14 PR-SEP-14: The Trends surface gets a widget or goes

**Fixes** audit §7.6 **D22** and §7.7 **D24** (C9) · **medium** · no dependencies · series index: §17 · **spec: §25.14**.

#### Scope

Two declared-but-unimplemented surfaces, decided in one change each: the `Trends` Active-Trip slot,
and `refreshAchievementsWidget`.

#### Why

**D22.** `slot-trends-at` is declared in four places and implemented in none:

```
fixtures/plugin-surfaces.json5 (lifetime)   { slot: 'slot-trends-at', span: 1, label: 'Trends', focus: ['active'] }
src/widgets/widget-catalogue.mjs:100        the catalogue entry
src/views/ActiveTripView.mjs:1412           the slot element
src/views/ActiveTripView.mjs:9155, :9172    'Trends' in both AT profile lists
```

`Trends` is not among the 68 names registered through `WidgetRegistry.register`, there is no
`TrendsWidget.mjs`, and `WidgetCatalogue.mjs` has no `registerMeta('Trends')`. `mountProfile` records
the name in its `missing` array and says nothing (`WidgetRegistry.mjs:953-957`) — the failure is
silent by construction, which is why it survived. (The profile lists also carry an unregistered
`'Map'`; its slot is hidden by design at `ActiveTripView.mjs:1376`, so it is excluded deliberately.)

**D24.** `refreshAchievementsWidget` is defined, exported and described in its file header
(`AchievementsWidget.mjs:230`, `:250`, `:13`) and has **no caller** — `grep` returns the definition,
the assignment and the export. The widget's meta declares no `dependsOn`, so whether the registry's
re-mount already covers the unlock path is not obvious from the code.

#### Decided shape

- **Trends: implement or remove, never leave declared.** The PR takes the decision with the data in
  hand — the Stats plugin already owns a trend reader — and states it in the fixture comment. If it
  is removed, all four declarations go in one commit, and the profile lists lose the name.
- **The silent failure gets a voice.** `mountProfile` reports `missing` through the sanctioned
  logging seam (not `console.log`, which `audit:console` blocks), and the suite asserts on the
  returned array so a missing widget is a test failure rather than a console line.
- **D24 is settled by one probe, then a one-line fix:** complete a trip that unlocks a badge and
  watch the dashboard card. If it refreshes, delete the dead API; if not, call it from the unlock
  path. No third option.

#### Files changed

| File | Change |
|---|---|
| `fixtures/plugin-surfaces.json5` | the `lifetime` slot entry, or its removal and the comment |
| `src/widgets/widget-catalogue.mjs` | the catalogue entry (and `registerMeta` if implemented) |
| `src/views/ActiveTripView.mjs` | the slot element and both profile lists |
| `src/views/widgets/WidgetRegistry.mjs` | the `missing` report at `:953-957` |
| `src/views/widgets/AchievementsWidget.mjs` | the dead export, or its one call site |

#### Tests — and what makes them able to fail

- **The derived slot check.** Every declared widget in every profile resolves to a mount function, or
  is listed as deliberate residue — derived from the fixture and the registry, not hand-written.
  Mutation-proved by re-adding `Trends` to a profile.
- **Anti-no-op floor.** A run that resolves zero declared slots from the fixture fails, so a broken
  fixture path cannot read as a clean tree.
- **D24.** Whichever branch is taken, the assertion is behavioural: after the unlock path, the
  widget's rendered count is current (or the API is gone, asserted by the same source sweep).

#### i18n keys

Any new Trends copy would need EN + ES keys; the removal branch needs none. No existing key changes.

#### Data, storage and migration

None. Removing the id means an existing `td_widget_visibility` entry for it becomes unknown, which
`WidgetPersistence.load()`'s canonical filter drops (the PR-SEP-26 mechanism) — the PR asserts it
rather than assuming it.

#### Deployment

Client-only. The fixture change is visible to `audit:widget-plugins` immediately, so the fixture and
the code land together.

#### Validation

`npm run audit:widget-plugins`, `node src/views/widgets/WidgetRegistry.tests.js`,
`node src/views/widgets/AchievementsWidget.tests.js`, `npm run audit:console`, `npm run build`.

#### Rollback

Revert. If the implement branch was taken, the widget is new code and reverting removes a surface
that never rendered.

#### Non-goals

- The gallery's phantom plugin ids (`__WIDGET_PLUGIN_ICONS`'s three non-plugin keys) — that is
  follow-up 4 in §21 and a different map.
- Any change to how `dependsOn` works.

#### Series

Paired with PR-SEP-15's registry/fixture mirror check: both extend the same audit surface, and either
can land first.

---

### 25.15 PR-SEP-15: One trip-distance accessor, one trip count, and the registry/fixture mirror check

**Fixes** audit §7.6 **D23**, §7.8 **D25**, **D26** (C4, C5, C9) · **medium** · no dependencies · series index: §17 · **spec: §25.15**.

#### Scope

Three reconciliations of one kind: a fact that six files, three files and two hand-maintained lists
each decide for themselves. One accessor, one count, one derived check.

#### Why

**D26 — the accessor family.** `distance`, `distanceKm`, `km` and a nested `missionParams.distanceKm`
describe one value, and **16 sites across six files** resolve them in four different orders:
`km → distanceKm → missionParams.distanceKm` (`HistoryPanel.mjs:60`, `:99`, `:247`),
`km → distance → distanceKm` (`TripHistoryWidget.mjs:229`), `distance → km` in the *same file*
(`TripHistoryWidget.mjs:347`), `km → distanceKm → distance` twice verbatim
(`TripHistoryFullWidget.mjs:289`, `:335`, also `:419`), and `km → distanceKm`
(`StatsPanel.mjs:397`, `:935`, `:981`; `AchievementsPanel.mjs:103`). This is `AGENTS.md` §4.1's
coordinate-pair argument with a different fact: six files decide which alias is the answer, and one
of them disagrees with itself.

**D23 — the trip count.** Same two-source reconciliation, three rules:
`StatsPanel.mjs:393` (`if (!tripsCount) tripsCount = logs.length;`),
`AchievementsPanel.mjs:100` (`if (!tripsCount || tripsCount < logs.length) tripsCount = logs.length;`
— a **maximum**), and `LifetimeStatsWidget.mjs:103-113` (no log fallback at all), each with its own
five-key log chain (`StatsPanel.mjs:372-392`, `AchievementsPanel.mjs:86-96`).

**D25 — the mirror lists.** `fixtures/plugin-surfaces.json5` declares two inspector ids for one
file; `index-shell.html` registers `trip-history` only; `RailMounts.mjs:481` (`PANEL_TABS`) and
`:497` (`RAIL_PANEL_IDS`) are hand-maintained copies whose comments claim they are synced with the
registrations, one entry different from each other and both missing `custom-activity-pack` (D21).

#### Decided shape

- **`tripDistanceKm(trip)`** beside the trip-log reader (the repository the three surfaces already
  use), with the precedence `km → distanceKm → missionParams.distanceKm → distance`, the conflict
  logged once per document through the sanctioned seam, and all 16 sites migrated. A gate in the
  coordinate-pair shape — `audit:trip-distance-accessor`, per-file baseline, fail on growth, and an
  anti-no-op floor (a sweep that finds no copies fails).
- **`UserStatsRepository.getLifetimeTripCount()`** owns the rule (repository first, log fallback
  second, one five-key chain), and the three surfaces ask. The rule the PR states once: the count is
  the repository's; the log length is a floor used only when the repository is empty, never a
  maximum — the Achievements panel's `max()` is the one that has to justify itself, and it changes
  a displayed number for a real account.
- **The mirror lists become derived.** `PANEL_TABS` / `RAIL_PANEL_IDS` are checked against
  `registerPanel` and the fixture in both directions; `history`/`trip-history`'s duplication is
  resolved (one id declared, or the alias recorded as deliberate).

**Order:** the accessor first (behaviour-preserving), the count rule second, the check third.

#### Files changed

| File | Change |
|---|---|
| `src/repositories/TripLogsRepository.mjs` (or a sibling seam) | `tripDistanceKm` |
| `src/panels/HistoryPanel.mjs`, `src/views/widgets/TripHistory*.mjs`, `StatsPanel.mjs`, `AchievementsPanel.mjs` | the 16 sites migrated |
| `src/repositories/UserStatsRepository.mjs` | `getLifetimeTripCount()` |
| `src/panels/StatsPanel.mjs`, `AchievementsPanel.mjs`, `src/views/widgets/LifetimeStatsWidget.mjs` | ask the repository |
| `src/shell/chrome/RailMounts.mjs`, `fixtures/plugin-surfaces.json5` | the derived check's contract and the `history` id decision |

#### Tests — and what makes them able to fail

- **The alias fixture.** A stored log carrying `km`, `distance` and `missionParams.distanceKm` with
  *different* values, read through all three renderers — one number, and the conflict logged.
  Mutation-proved: restore any of the four orders and the surfaces disagree.
- **The count.** A repository count below the log length (the Achievements `max()` case) and above
  it (the ordinary case); one number everywhere; mutation-proved by restoring the `max()` branch.
- **The mirror check.** Derived over the registry and the fixture, with the anti-no-op floor: zero
  ids found on either side fails.
- **The gate's floor.** `audit:trip-distance-accessor` must fail when it matches nothing.

#### i18n keys

None new. If the count rule changes a displayed figure, the labels do not change.

#### Data, storage and migration

Read-side only. No stored field is renamed or rewritten; the aliases stay in the documents and are
resolved by one seam. Whether records with *conflicting* aliases should be migrated is a data
question the PR answers with a scan first (the audit records it as Unknown), and a migration only if
the scan finds conflicts.

#### Deployment

Client-only. The count rule is user-visible, so the PR states which number a user may see change:
an account whose logs exceeded its repository count will stop showing the larger figure.

#### Validation

`node src/views/widgets/TripHistoryWidget.tests.js`, `TripHistoryFullWidget.tests.js`,
`node src/panels/panel-content.tests.js`, `node src/repositories/*.tests.js`,
`node scripts/audit-trip-distance-accessor.mjs` (+ `--gate`), `npm run audit:widget-plugins`,
`npm run build`.

#### Rollback

Revert in dependency order: the check, then the count, then the accessor. Every step is
behaviour-preserving on its own except the count rule, which is one line.

#### Non-goals

- The coordinate-pair parser family (the finding's own Protect note): PR-SEP-15 adds a distance seam
  and must not fold `_hpCoordLabel` or its siblings into it.
- The 12-month silhouette and per-year table (`StatsPanel.mjs:367-450`): the panel's own
  presentation, not the lifetime total.
- `td_stats_trip_view` / `td_achievements_view`: per-surface view state, unrelated.

#### Series

Independent. Its third part overlaps PR-SEP-13's D21 finding (the same two lists); if both land close
together, PR-SEP-15 owns the check and PR-SEP-13 owns the declaration.

---

### 25.16 PR-SEP-16: One writer contract for the deployed trip draft

**Fixes** audit §8 **D28, D29, D30, D32** (C4, C1, C9, C6, C5) · **high** · no dependencies · series index: §17 · **spec: §25.16**.

#### Scope

The draft's field contract, stated once: which keys `td_shell_designer_draft` holds, who writes each,
what a non-owner write means — plus the three consequences that contract already has (a save that
discards other surfaces' fields, an action that writes a field nothing reads, and a key resolved
nine times).

#### Why

**D28.** The blob is shared and its save contract is a subset of its writers. The one wholesale write
builds the document from the designer's own state — `js/views/trip-designer/wiring.mjs:198`
(`startDate`), the write at `:248`, the RPC at `:261`, the cache put at `:271` — and emits neither
`startTime` nor `startSource`, both of which other surfaces write:

| Field | Written by | Read by |
|---|---|---|
| `startTime`, `startSource` | `TripDialerWidget.mjs:4315-4316`, `:4735-4744`; `TripDialerFullWidget.mjs:642-643`; the designer's own "Now" action `starting.mjs:250-260` (which writes the blob **directly**, bypassing the save function) | `TripDialerWidget.mjs:2993` |
| `gearItems` | `GearClosetPanel.mjs:3670-3674` | nothing (D29) |

So a designer save after the dialer shifted the start silently discards it, and
`TripDesignerView.tests.js` contains **zero** occurrences of `startTime`, which is why nothing
notices. **Merging the existing blob first is explicitly ruled out**: it would resurrect keys the
designer deliberately dropped, which is how the `durationSource`/`tripType` regressions were fixed
(`wiring.mjs:201-210`).

**D29.** The closet's "Add to Current Trip" writes `draft.gearItems` and reports success
(`GearClosetPanel.mjs:3668-3676`). `gearItems` appears in the tree in exactly three forms: those
lines, an unrelated DOM NodeList in `ActiveTripFullWidget.mjs:3526`, and a profile default
(`ProfilePanel.mjs:59`). The trip's actual gear lives in `td_gear_checklist`, owned by
`GearPackCore` — which the action never touches.

**D30.** `tdSaveDraft` is a documented no-op (`js/views/trip-designer/draft.mjs:48-56`) called from
four sites (`store.mjs:47`, `:55`, `:78`, `:90`), each guarded by a flag that a mounted designer
satisfies — so the seam is called on every keystroke and returns immediately, and none of the call
sites says so.

**D32.** The draft key is re-derived in eight widget files and one designer module
(`InsightsWidget.mjs:151`, `InsightsFullWidget.mjs:61`, `TimerWidget.mjs:97`, `ScoreWidget.mjs:110`/`:448`,
`HydrationTrackerWidget.mjs:170`, `GearWidget.mjs:77`, `starting.mjs:254`) while the owner pins it at
`mount.mjs:698` and `ActiveTripView` adopts it with a drift warning (`:14130-14142`).

#### Decided shape

- **The contract is the deliverable, and it is written where the draft is built.** A field table
  (key → writer → readers → what a non-owner write means) beside `wiring.mjs`'s draft builder, and
  the builder **emits** `startTime`/`startSource` from the designer's own state (it already holds
  `startSource`, `store.mjs:19`). Add fields; never rebuild from a merge.
- **`gearItems` is decided, not carried.** Either a surface reads it — in which case it is declared
  with its writer and it must agree with `td_gear_checklist`, which the audit doubts — or the action
  is removed and the closet keeps only its own affordances. Silence + a success toast is the one
  outcome ruled out. The audit's recommendation is removal: the trip's gear already has an owner.
- **The no-op gets a comment at every call site** (`store.mjs:47/55/78/90`), or the calls are
  deleted. Behaviour does not change: the fresh-start draft is a user request.
- **`tdDraftKey()`** — one reader in the designer, published for the widget family the way the
  designer already pins `window.__tdDesignerDraftKey`, with the eight copies migrated. The gate is
  the coordinate-pair shape if the family is large enough to need one (a per-file baseline and a
  fail-on-growth rule).

#### Files changed

| File | Change |
|---|---|
| `js/views/trip-designer/wiring.mjs` | `startTime`/`startSource` emitted; the field table as the comment above the builder |
| `js/views/trip-designer/starting.mjs` | the direct blob write routes through the contract |
| `src/panels/GearClosetPanel.mjs` | the `gearItems` write + toast removed (or the read side implemented) |
| `js/views/trip-designer/draft.mjs`, `store.mjs` | the `tdDraftKey()` seam; the no-op's call sites commented or deleted |
| the eight widget files | the key read through the seam |

#### Tests — and what makes them able to fail

- **The round-trip, which is the whole PR.** Shift the start from the dialer, run a designer save,
  assert the field is still in the blob; assert `startSource` too. The anti-no-op floor is stated in
  §17: `TripDesignerView.tests.js` has zero occurrences of `startTime` today, so this test must fail
  on the unfixed tree.
- **The dropped-fields regression guard.** Assert the save does not resurrect a key the designer
  deliberately omits, so the merge-first fix cannot be "helpfully" reintroduced.
- **The Current Trip action.** Added: the item appears in the pack (`td_gear_checklist`) and the
  toast is true. Removed: the button and its toast are gone, asserted at the source level so a
  partial removal fails.
- **The key seam.** Every widget site resolves through `tdDraftKey()`, with the derived floor that a
  sweep finding no copies fails.

#### i18n keys

Only if the `gearItems` branch is "read it": the closet's CTA copy would need to name the pack
instead of the trip. EN + ES.

#### Data, storage and migration

No key or shape change to `td_shell_designer_draft` — it gains two fields that were already written
into it by other surfaces. `gearItems`, if abandoned, stops being written; existing values are left
in place (they are inert), and no migration deletes them.

#### Deployment

Client-only. A stale client keeps the old save shape and can still discard the two fields — the fix
is client-side on both ends, so ship together if a desktop/mobile shell is in the field.

#### Validation

`node src/views/TripDesignerView.tests.js`, `node src/views/ActiveTripView.tests.js`,
`node src/panels/panel-content.tests.js`, `npm run audit:gas-style`,
`npm run build` + `npm run check:public-freshness`.

#### Rollback

Revert. Fields added to the blob are ignored by the old builder, so a mixed rollout degrades to
today's behaviour rather than corrupting anything.

#### Non-goals

- Fetching the draft (PR-SEP-17) — this PR makes the shape correct, not the read path.
- The designer's key list at the account boundary (PR-SEP-18).
- Re-enabling autosave.

#### Series

Before PR-SEP-17: the read path should not be built on a field set that is still being fixed.

---

### 25.17 PR-SEP-17: The trip draft is fetched, not only pushed

**Fixes** audit §8 **D27** (C9, C4, C1) · **high** · depends on PR-SEP-16 · series index: §17 · **spec: §25.17**.

#### Scope

Give the trip state a read path, and decide what the server copy is for.

#### Why

Both trip-state reads are declared, implemented, allowlisted, cached with a 6h TTL and replayed by
the offline outbox — and never called by a client:

```
js/rpc-cache-policy.mjs:104, :110   getMissionState / getTripDraft — ttl 21600, scope 'user'
server/rpc/trip-state.js:12-15      both in the handler allowlist
server/rpc/trip-state.js:57-61      getTripDraft reads trip_drafts by { userId, draftKey }
js/rpc-schemas.js:173-176           both schemas exist
```

Every write side is complete and tested: `wiring.mjs:261` (`saveTripDraft`), `:271`
(`AppCache.put('getTripDraft', …)`), `ActiveTripView.mjs:11882` (`saveMissionState`), and the outbox
replays both (`js/offline-outbox.mjs:44-45`). The only thing that reads a server copy is an
`AppCache.peek` in a mount branch (`ActiveTripView.mjs:9089-9103`), and nothing ever calls
`cachedRpc('getTripDraft')` — so the entry it finds can only have been written by the same browser.
The comment above it describes a path the app cannot take, and the save comment
(`wiring.mjs:249-250`, "persist trip to MongoDB for cross-device sync") states a contract that is not
honoured. Meanwhile both server collections accumulate data per user that no client can read back.

#### Decided shape

The PR is the decision, then the fetch:

- **The rule.** Recommended: **the server copy is authoritative when a session exists and it is not
  older than the local one; the local draft is the offline and signed-out fallback.** The
  alternative (local primary, server as recovery) is cheaper and preserves the fresh-start
  behaviour verbatim; the PR states which one it takes and what a signed-out user gets.
- **The fetch is explicit.** One `cachedRpc('getTripDraft', 'active')` on the AT/designer mount
  path, guarded on identity, with the local draft as the fallback — replacing the `peek` that can
  only ever hit a same-browser cache. `getMissionState` gets the same treatment or is retired with
  its cache policy, since right now it is a write-only record.
- **The warm cache stays.** `AppCache.put` on save (`wiring.mjs:264-274`) is what keeps the offline
  path working; the fetch is added, not substituted.
- **Signed-out and offline behaviour is stated, not implied by a comment.**

#### Files changed

| File | Change |
|---|---|
| `src/views/ActiveTripView.mjs` | the mount branch: a real fetch instead of the `peek`, with the local fallback |
| `js/views/trip-designer/wiring.mjs` or the designer's mount | the same read on the designer's path |
| `js/rpc-cache-policy.mjs` | the comment corrected to say what now reads the entries |
| `docs/*` (this audit's §8) | the finding closed with the decided rule |

#### Tests — and what makes them able to fail

- **The fresh device.** Empty local storage + a server copy via a stubbed `cachedRpc` → the AT boots
  with the trip. This is the test the audit says cannot pass today.
- **The offline path.** The same mount with the fetch rejecting falls back to the local draft (and
  to the warm cache entry when present), and the AT still renders.
- **The signed-out path.** No session means no fetch, no error, local draft only.
- **Anti-no-op floor.** The fetch test must assert the RPC was issued through the cached seam (not
  `AppCache.put` by another test), so a suite that fakes the cache cannot pass as a passing fetch.

#### i18n keys

None new — a failed fetch falls back silently, because the local draft is a legitimate state.

#### Data, storage and migration

No client key changes. Server-side: the two collections hold rows written since Phase 136 and never
read; the PR states whether any of them need a reconciliation pass (the audit records this as
Unknown). No client migration.

#### Deployment

Client + server together: the reads exist server-side already, but the cache policy's TTL/scope is
the contract being exercised for the first time, so the PR should state the expected request rate
(one per mount path) and confirm it against the rate limiter.

#### Validation

`node src/views/ActiveTripView.tests.js`, `node src/views/TripDesignerView.tests.js`,
`node server/rpc/*.tests.js` (the handlers), `npm run audit:server-routes`,
`npm run build`.

#### Rollback

Revert the client fetch and the previous (peek-only) behaviour returns. Nothing server-side changed.

#### Non-goals

- Conflict resolution beyond "not older than local" — no field-level merge, no CRDT, no presence.
- Migrating the accumulated rows.

#### Series

After PR-SEP-16 (it reads the field set 16 defines). Independent of 18.

---

### 25.18 PR-SEP-18: The designer's keys join the account boundary, and its global surface stops growing

**Fixes** audit §8 **D31, D33** (C10, C6, C5, C9) · **medium** · depends on PR-SEP-13 (the custom-activity store's identity) · series index: §17 · **spec: §25.18**.

#### Scope

Two per-key decisions rather than a sweep: which of the designer's 13 storage keys an account boundary
must clear, and what the family's 115 window-namespace entries are allowed to become.

#### Why

**D31.** Of the designer's 13 keys, **one** is in the storage registry and the login list
(`td_shell_designer_draft`); twelve are in neither. A fresh signup in the same browser inherits the
previous account's crew selection, custom activity, "start here" hint (already retired, so the new
user never sees it), last preset and sticky-deploy choice. The sharpest case is `td_custom_activity`:
`src/auth/Login.html:1667-1670` names `customActivityName` / `customIntensity` under a comment that
spells out this exact hazard, while the designer writes a JSON document under a **different key in a
different shape** (`js/views/trip-designer/state.mjs:1254`, written at `activity.mjs:133`, read at
`:119`, cleared at `:193`).

**D33.** The window-namespace baseline holds 1,699 entries across 340 files; **115** belong to this
family. A separate census finds **399 distinct `td*`/`TD_*` globals with 1,073 assignment sites** —
the same name re-declared 2.7 times on average, which is what a module-per-file split with no shared
declaration seam produces. `AGENTS.md` §4.6 calls the family's bridges temporary compatibility
infrastructure, and this finding exists to give the next decomposition a number rather than a
feeling.

#### Decided shape

- **A per-key table in the registry**, not a sweep: each of the 13 keys classified as *preference*
  (wiped at the account boundary, like the widget-layout keys) or *setup state* (kept), with the
  reason in the registry's comment where `resetOwned()` reads it. Both mechanisms (the registry and
  the login list) then carry the decision, and the login list's comment is corrected to name the key
  the designer actually writes.
- **No new `window.td*`/`window.TD_*` in this family**, and the audit's count recorded in
  `docs/god-file-decomposition-plan.md` as the target. Removing exposure is in scope only where a
  name has no runtime consumer outside its module; the decomposition itself is not this PR.

#### Files changed

| File | Change |
|---|---|
| `js/trip-dialed-storage.mjs` | the 13 keys registered with owner, shape, boundary policy, removal plan |
| `src/auth/Login.html` | the list and the comment corrected |
| `docs/god-file-decomposition-plan.md` | the 399/1,073 figure and the no-new-globals rule |

#### Tests — and what makes them able to fail

- **The boundary.** Seed all 13 keys, run `resetOwned()`, assert the preference-class keys are gone
  and the setup-class ones survive — the shape `js/trip-dialed-storage.tests.js` already uses.
  Mutation-proved: remove any one key from the registry and the boundary test reports it.
- **The classification is derived from the registry**, not a second hand-written list, so a key added
  later without a decision fails.
- **The namespace floor.** A growth check on the family's share of the baseline (the
  `audit:window-namespace` baseline), so the 116th entry is a deliberate act.
- **Anti-no-op floor.** A run that classifies zero keys fails.

#### i18n keys

None. The behaviour change (a new user no longer inherits a hint that was already dismissed) is not
copy.

#### Data, storage and migration

No key renamed or reshaped. The twelve keys keep their formats; what changes is who clears them.
Existing users are unaffected except at an account boundary, which is the point.

#### Deployment

Client-only, but the decision is per key and must be applied to **both** wipe mechanisms; a
half-applied table leaves the same hazard in the other list.

#### Validation

`node js/trip-dialed-storage.tests.js`, `npm run audit:window-namespace:gate`,
`node src/views/DashboardView.tests.js` (the fresh-trip path reads several of these keys),
`npm run build`.

#### Rollback

Revert. A key that stopped being wiped starts being inherited again — today's state.

#### Non-goals

- The 1,699-entry namespace itself, or the other 325 files' share.
- Re-enabling any autosave (D30, PR-SEP-16).

#### Series

After PR-SEP-13, which decides what `td_custom_activity` is before this PR decides who clears it.

---

### 25.19 PR-SEP-19: The Active Trip reads the pack through its owner, and speaks its vocabulary

**Fixes** audit §9 **D34, D37, D38** (C4, C10, C1, C9) · **medium** · no dependencies · series index: §17 · **spec: §25.19**.

#### Scope

Three edits in one file, all about borrowing another owner's facts: the pack keys it writes itself,
the "required" test it invented, and a closet branch that has never run.

#### Why

**D34.** `AGENTS.md` §4.3 gives the pack keys one owner (`GearPackCore`, "read and written ONLY
through its seams"), and `src/views/ActiveTripView.mjs` is a second writer — one of the two non-owner
*writers* the ownership gate reports in the whole tree. Two raw blocks:

```
:9023-9029   the mount-time "fresh gear session" seed
  var isFreshGearSession = window.localStorage.getItem('td_gear_checklist') === null;
  if (isFreshGearSession) { setItem('td_gear_checklist', '{}'); removeItem('td_gear_used_state');
                            removeItem('td_camp_checklist'); removeItem('td_active_trip_dead_weight_audit'); }
:9047-9054   the ghost erase — bridge first, raw removeItem as fallback
:58-91       AT_ACTIVE_TRIP_KEYS — the teardown list, naming four more owner keys
```

The file already declares the exception and names its blocker (`:9038-9045`: the suite's sandbox must
publish the same `gearPackChecklistProgress` bridge the app does). Two details the note does not say:
`clearTripScoped()` is called eight lines below the raw writes, so the blocker is the *suite*, not
the architecture; and `td_gear_worn_state` now has two different clearing mechanisms, only one of
which is the owner's. The user-visible consequence is the owner's invalidation
(`_invalidateGearConfirmation`, announced as `td:gear-closet-changed`) not running for an erase
performed here.

**D37.** The AT decides "required" with five spellings, one of them retired:
`item._must === true || item.must === true || item.required === true || item.mandatory === true ||
item._badge === 'must'` (`:10167`), while the pack tests "the RECOMMENDED tier **or** `_must`"
(`GearPackRender.mjs:954`). The owner's own comment retires the pair (`GearPackCore.mjs:1746`) and
the pack records the bug it caused (`GearPackRender.mjs:20`). The two agree only while every
RECOMMENDED row carries `_must` — which the engine sets together today
(`GearPackCore.mjs:3118-3122`, `:3385-3386`) — and diverge the moment a row carries the badge alone,
which is the migration the pack already made. The `· N required` suffix (`:10184`) is rendered by
two surfaces (`:10226`, `:11235`).

**D38.** `atGearPackedRatio`'s closet branch reads `window.GearRepository.getAll()`
(`:4419-4428`) — a repository that is an ESM class (`src/repositories/GearRepository.mjs:65`)
consumed server-side (`server/server.js:679`) and assigned in the browser only by a widget-preview
sandbox (`WidgetsPanel.html:2299`). §6's D9 established the same dead guard for the closet; the AT
carries a second copy, under a comment claiming parity with another surface.

#### Decided shape

- **The writes go through the owner's seams** (`resetTripPack()` / `clearTripScoped()` /
  `gearPackChecklistMutation`), with the suite's sandbox publishing the bridge — the pattern is
  `TripDialerWidget.tests.js`'s `buildSandbox`, and the PR's floor is that the AT suite fails (rather
  than skips) without it. The seed's `=== null` condition stays: it is what keeps a dashboard-shared
  or in-progress checklist untouched.
- **One required-predicate**: the one `GearPackRender` uses
  (`_badge === _tierWord('RECOMMENDED') || _must === true`), shared rather than re-typed, and the
  count it feeds stays the number the hero chip and the pre-deploy tool chip render.
- **The dead branch is deleted, and the file asserts the absence.** A source-level invariant — no
  `GearRepository` symbol in this file — with an anti-no-op floor (a sweep that finds nothing fails),
  the shape PR-SEP-8 uses for the closet.

#### Files changed

| File | Change |
|---|---|
| `src/views/ActiveTripView.mjs` | the seed and teardown route through the owner; the required predicate; the dead closet branch removed |
| `src/views/ActiveTripView.tests.js` | the sandbox publishes `gearPackChecklistProgress`; the source invariant |
| `src/views/widgets/GearPackRender.mjs` (or `GearPackCore.mjs`) | the required predicate exported for the AT |

#### Tests — and what makes them able to fail

- **The ownership gate.** `npm run audit:gear-storage-ownership --gate` loses this file from its
  non-owner writer list — that is the assertion, and it fails today.
- **The seed.** An empty checklist seeds; a non-empty one (dashboard-shared) is untouched; the seed
  now announces the owner's invalidation. Mutation-proved: with the sandbox bridge removed the test
  must fail, not skip.
- **The count.** A fixture row carrying the RECOMMENDED tier without `_must` yields the same number
  from the AT chip and the pack — the case the current code gets wrong.
- **The invariant.** The `GearRepository` sweep reports on the unfixed tree and is silent after.

#### i18n keys

None new: the `· N required` suffix and the chips keep their existing keys, and only which items they
count changes.

#### Data, storage and migration

No key changes. Everything routed through the owner keeps its current shape and keys — the PR removes
duplicate mechanisms, not keys.

#### Deployment

Client-only; the AT and the pack must ship together, because a mixed state where only one knows the
new predicate shows two numbers.

#### Validation

`node src/views/ActiveTripView.tests.js`, `node src/views/widgets/GearPackWidget.tests.js`,
`npm run audit:gear-storage-ownership --gate`, `npm run audit:gear-parity`,
`npm run build`.

#### Rollback

Revert. The gate returns to red for this file, which is the current, visible state.

#### Non-goals

- The teardown list's contents (D39, PR-SEP-22) — this PR changes *how* keys are cleared, not which.
- The stop vocabulary and the route-ownership split (§9's Protect note): no number moves between the
  AT panel and the Trip Route widget.
- The delegated drift checks (`:13527-13551`), which stay delegated.

#### Series

PR-SEP-22 depends on it: the key table migrates the first of the keys this PR touches.

---

### 25.20 PR-SEP-20: One label resolver and one locale reader, published for the include pipeline

**Fixes** audit §9 **D35** (C5, C4) · **medium** · no dependencies · series index: §17 · **spec: §25.20**.

#### Scope

Publish the two seams the include pipeline cannot import, delete the private copies in the Active
Trip, and make the family countable so the next copy fails a gate.

#### Why

One file carries three translation routes and a copied locale reader. `_atT` resolves through
`window.i18nDict[key][locale]` by hand (`src/views/ActiveTripView.mjs:11320`) with its own locale
reader; `_atBriefingT` resolves through `window.globalT` (`:3506`); `_atSosT` through
`window._sharedPanel.t` (`:10994`) — while the canonical module exports the resolver this app settled
on: `resolveText` (`js/i18n-bridge.mjs`), documented as the "**SINGLE** runtime resolver for
dynamically built text", with the order `globalT` → `i18nDict[key]` × locale → fallback. `_atT` is
that order with step 1 removed; `_atBriefingT` is step 1 alone.

The root cause is a boundary, not carelessness: `resolveText` and `tdGetLocale` are ESM exports
imported into the shell's module scope (`src/views/index-shell.html:1543`) and published on `window`
nowhere, so an include-pipeline file cannot reach them. It re-implements what it cannot import —
`atGetLocale()` (`:11307-11314`) is the same three lines as `tdGetLocale()` (`js/i18n-bridge.mjs:169-177`).

The census is the reason this is a gate rather than a cleanup: **64 files read `td_locale`; 56 do not
call `tdGetLocale()`.** Not all copies normalize, so a stored `es-419` is Spanish in
`TimerWidget.mjs:83` and English in `BaseWidget.mjs:57`. Also in this file: `escapeHtml` (`:11298`)
is the fourth definition in `src/` and is used 13 times here.

#### Decided shape

- **Publish `window.tdResolveText` and `window.tdGetLocale`** from `js/i18n-bridge.mjs`, recorded in
  the window-namespace baseline and in `AGENTS.md` §8's sanctioned-bridge list with an owner and a
  removal target.
- **Delete the four copies in the AT** (`_atT`, `_atBriefingT`, `_atSosT`, `atGetLocale`) and migrate
  its 13 `escapeHtml` uses only if that is a separate decision — recommended as a non-goal here.
- **A gate, not a sweep**: `audit:locale-reader-ownership`, per-file baseline, fail on growth, with
  the anti-no-op floor — a sweep that finds no `td_locale` readers fails, because the canonical
  reader reads the same key. Classifying the 64 readers (a picker showing the stored value is not a
  UI-locale reader) is the PR's first step and the reason the list is a baseline rather than a
  deletion.

#### Files changed

| File | Change |
|---|---|
| `js/i18n-bridge.mjs` | the two publications, with the reason stated at the assignment |
| `src/views/ActiveTripView.mjs` | the four copies deleted; call sites routed |
| `scripts/audit-locale-reader-ownership.mjs` + `scripts/locale-reader-ownership-baseline.json` | new gate |
| `package.json` | the gate wired into `check:gates`/`check:all` |
| `scripts/window-namespace-repo-baseline.json` | the two new bridges |

#### Tests — and what makes them able to fail

- **The normalization case.** A stored `es-419` resolves Spanish in every migrated surface — the
  divergence between `TimerWidget.mjs:83` and `BaseWidget.mjs:57` is the fixture, and it fails today
  in the file that indexes the dict raw.
- **The seam.** The AT's copy is gone (source assertion) and its output matches `resolveText` on the
  same key (behavioural assertion).
- **The gate's floor.** `audit:locale-reader-ownership` fails when it matches nothing or when its
  owner loses its reader.
- **Mutation proof.** Restore `_atT` and the baseline-growth check reports.

#### i18n keys

None new. The point is that existing keys resolve identically through one route.

#### Data, storage and migration

None. `td_locale`'s stored values are unchanged; the PR only stops three of them being read
differently.

#### Deployment

Client-only; the publication must ship before the deletions if split, and the PR should be one
commit so the AT never depends on an unpublished seam.

#### Validation

`node src/views/ActiveTripView.tests.js`, `node js/i18n-bridge.tests.js`,
`node scripts/audit-locale-reader-ownership.tests.js`,
`npm run audit:window-namespace:gate`, `npm run audit:gas-style`, `npm run build`.

#### Rollback

Revert. The published bridges become unused; the baseline entry is removed with them.

#### Non-goals

- The 55 other readers (the gate counts them and fails on growth; migrating them is the queue).
- The `escapeHtml` family — a separate four-copy decision with its own XSS surface.
- Replacing the include pipeline (`AGENTS.md` §4.6).

#### Series

Independent. With PR-SEP-21 it forms the AT's i18n pair, and the audit suggests 21 lands with it
because the same sweep proves both.

---

### 25.21 PR-SEP-21: The two missing dictionary keys, and a check that fails on the next one

**Fixes** audit §9 **D36** (C8) · **medium** · no dependencies · series index: §17 · **spec: §25.21**.

#### Scope

Two keys that ship English in Spanish forever, and the sweep that would have caught them.

#### Why

```
src/views/ActiveTripView.mjs:3529
  var openNotesAria = _atBriefingT('widget.notes.openFull', 'Open notes');
     → the dict has 'widget.notes.open' and no 'openFull' anywhere
src/views/widgets/ActiveTripFullWidget.mjs:1026
  … _esc(_t('widget.activeTrip.tabs.all', 'All')) …
     → 184 'widget.activeTrip.*' keys exist; the 'tabs.*' family is not among them
```

Both call sites pass an English fallback, so the miss is invisible in English and silent in Spanish.
The sweep that established the scope is the useful half: **every** keyed call and every `data-i18n*`
attribute across the two files plus `src/views/active-trip/` — 50 attributes (all resolve; the one
miss is a concatenated key variable) and 179 keyed calls, of which these two are the only misses. So
this is a two-key fix plus the check, not a family problem.

#### Decided shape

- **Add `widget.notes.openFull` and `widget.activeTrip.tabs.all`** (EN + ES) and point both call
  sites at them.
- **The sweep becomes a gate.** Every `data-i18n*` attribute and every keyed call in `src/` and `js/`
  must exist in `js/i18n-dict.mjs`, with the English-fallback calls reported as **warnings** (that
  population is the one a reviewer cannot see) and missing keys as failures. `scripts/audit-i18n-dict-parse.mjs`
  exists and is wired to the pre-commit hook only (`scripts/hooks/pre-commit:91-92`) — the gate
  belongs in `check:gates`/CI. PR-SEP-24 adds the duplicate-home half to the same script; this PR
  adds the missing-key half, and whichever lands second reuses the script rather than a new one.
- Concatenated key variables are an explicit, reported exception (three or four sites), never a
  silent skip.

#### Files changed

| File | Change |
|---|---|
| `js/i18n-dict.mjs` | the two keys (EN + ES) |
| `src/views/ActiveTripView.mjs`, `src/views/widgets/ActiveTripFullWidget.mjs` | the call sites |
| `scripts/audit-i18n-dict-parse.mjs` (+ its tests) | the missing-key sweep |
| `package.json` | the script in `check:gates` and CI |

#### Tests — and what makes them able to fail

- **The unfixed tree must fail.** The sweep reports exactly two missing keys before this PR's
  dictionary change — the anti-no-op floor is that the sweep must also fail when it finds *no* keyed
  calls at all (a broken parser must not read as a clean dictionary).
- **The attribute half.** Deleting one `data-i18n` key from the dictionary makes the sweep fail.
- **Mutual proof with PR-SEP-20** if they land together: the locale fixture in 19.20 and the
  dictionary sweep here are different populations, and the suite pins that neither stands in for the
  other.

#### i18n keys

`widget.notes.openFull`, `widget.activeTrip.tabs.all` — English and Spanish, both flat, in the
canonical catalog (not an inline block).

#### Data, storage and migration

None.

#### Deployment

Client-only; dictionary changes ship with the mirror (`node scripts/sync-esm-mirrors.mjs`) so the
`public/` copy is fresh — `check:public-freshness` is the gate that catches a forgotten mirror.

#### Validation

`node scripts/audit-i18n-dict-parse.tests.js`, `npm run check:public-freshness`,
`node src/views/ActiveTripView.tests.js`, `npm run build`.

#### Rollback

Revert. The two strings return to English-in-Spanish, which is the current state.

#### Non-goals

- Translating the existing English-fallback population wholesale — the gate reports it as a warning
  list, and each entry is its own decision.
- The dashboard's duplicated keys (PR-SEP-24).

#### Series

Independent; pairs naturally with PR-SEP-20 (the AT's i18n) and with PR-SEP-24 (the same script).

---

### 25.22 PR-SEP-22: The per-trip key table

**Fixes** audit §9 **D39** (C10) · **medium** · depends on PR-SEP-19 · series index: §17 · **spec: §25.22**.

#### Scope

`AT_ACTIVE_TRIP_KEYS` becomes a table with a test, and the one key that is seeded but not listed joins
it.

#### Why

The list is hand-maintained and has already leaked twice — both recorded in the file's own comments:
the ghost map (*"It was the one pack key nothing ever removed, and a ghost packed on the last trip
came back as an already-packed row on this one"*, `src/views/ActiveTripView.mjs:9040-9045`) and the
worn split (*"AT_ACTIVE_TRIP_KEYS, which now names it"*, `:79-80`). Today the list and the mount seed
disagree on one key:

```
:58-91    AT_ACTIVE_TRIP_KEYS — 23 entries, including 'td_active_trip_dead_weight_audit'
:9029     the seed removes 'td_active_trip_dead_weight_reviewed'   ← not in the list
:7736     the wrap hub reads that marker back
```

So the `_reviewed` marker is cleared on the *next deploy* rather than at teardown. Nothing visible
breaks today — a teardown is followed by a mount — which is exactly the problem: the list is a
contract with no test, and both of its historical bugs were found by a user.

#### Decided shape

A table beside the list — **key · owner · teardown policy** — modelled with its exceptions rather
than flattened:

- `keepConfirmState` (`atClearActiveTripState`, `:12974-12991`) spares the confirm-state key when
  finishing, so the summary can render `tripState='complete'`.
- `mission_history_logs` and `trip_dialed_pastLogs_cache` stay **off** the list, with the reason
  already recorded (`:52-54`): they hold completed-trip history.
- `td_active_trip_dead_weight_reviewed` joins the list (or the seed stops removing it — one of the
  two, stated), so the marker and its teardown agree.

The test is the anti-rot mechanism the storage registry uses (`js/trip-dialed-storage.mjs`): every
key the AT writes must be in the table, and every listed key must still be written — derived from the
file's own writes, not from a second hand-written list.

#### Files changed

| File | Change |
|---|---|
| `src/views/ActiveTripView.mjs` | the key table; the `_reviewed` marker reconciled |
| `src/views/ActiveTripView.tests.js` | the derived table test |

#### Tests — and what makes them able to fail

- **The marker.** Seed the marker, discard a trip, assert it is gone at teardown. It fails today
  because the marker survives until the next deploy — this is the PR's built-in floor.
- **The derived check.** A new key written by the AT but absent from the table fails; a listed key
  no longer written fails. Anti-no-op floor: a run that finds no keys at all fails.
- **The exceptions.** Finishing a trip keeps the confirm-state key; history keys are still not on
  the list — asserted, so a later "make the list complete" cannot flatten either.

#### i18n keys

None.

#### Data, storage and migration

No key renamed or reshaped; one key changes *when* it is cleared. No migration — a marker that
survives one extra mount is the current behaviour, and shortening it is the fix.

#### Deployment

Client-only, and it must land after PR-SEP-19, which changes how several of these keys are cleared.

#### Validation

`node src/views/ActiveTripView.tests.js`, `node src/views/DashboardView.tests.js` (the discard
fallback reads the same list), `npm run build`.

#### Rollback

Revert. The `_reviewed` marker returns to next-deploy clearing.

#### Non-goals

- Making the list complete in the "list every key the trip touches" sense — the table states an
  ownership decision per key, which is not the same as completeness.
- The three-wipe-list unification (follow-up 7 in §21), which is a bigger, separate change.

#### Series

After PR-SEP-19. It shares a file with it and nothing else.

---

### 25.23 PR-SEP-23: The fixture's `active` surfaces join the ownership check

**Fixes** audit §9 **D40** (C9, C4) · **low** · no dependencies · series index: §17 · **spec: §25.23**.

#### Scope

The fixture's `active` arrays — the only place the app states which panels live in the deployed
workspace — are validated by something, or deleted with a note saying they are documentation.

#### Why

Three measurements:

```
grep -rn "atRef" src js scripts fixtures   → only the fixture's own definitions and the schema
                                             comment at fixtures/plugin-surfaces.json5:55. No reader.
data-panel-name attributes in ActiveTripView.html → 1 hit ('score'), against 10 declared values
grep -n "active" scripts/audit-widget-plugin-mappings.mjs → 0 hits in 317 lines; the script
                                             validates surfaces.widget / .inspector / .sidebar only
```

So a declared AT panel that stops rendering is invisible to every gate — the shape of D22
(`slot-trends-at`, declared in four places and registered by nothing), in the dimension that *is*
checked. In the dimension that is not checked, the same class could be present ten times and nobody
would know. Nine of the ten `dataPanelName` values do not match the markup.

#### Decided shape

- **Extend the existing check rather than adding a gate.** `scripts/audit-widget-plugin-mappings.mjs`
  already reads the fixture and validates three surface arrays; the `active` arrays join them:
  every declared `panelId` resolves to a registered panel or an inline `data-panel-name`, and every
  `dataPanelName` in the AT markup is declared.
- **Or the mechanism goes.** `atRef` has no reader and `dataPanelName` is checked by nothing; if the
  arrays are documentation, the fixture's comment says so and the fields are dropped. As §17 states:
  a declared contract that no tool reads, one of whose ten values is already wrong, is the one
  outcome ruled out.
- **The `score` mismatch is fixed either way**, because it is the one value that is provably wrong
  today.

#### Files changed

| File | Change |
|---|---|
| `scripts/audit-widget-plugin-mappings.mjs` (+ its tests) | the `active` validation, or its removal |
| `fixtures/plugin-surfaces.json5` | the `active` entries, if the removal branch is taken |
| `src/views/ActiveTripView.html` | the `data-panel-name` values, if the validation branch is taken |

#### Tests — and what makes them able to fail

- **The floor.** The check must fail when it finds zero declared `active` entries (an unread fixture
  path cannot read as clean) and when a declared panel has no corresponding inline panel or
  registration.
- **The mismatch.** The `score` case is the fixture that must be reported before it is fixed.

#### i18n keys

None.

#### Data, storage and migration

None — the fixture is build input, not user data.

#### Deployment

Build-tooling only; the fixture change is visible to `npm run audit:widget-plugins` immediately, and
`check:gates` runs it.

#### Validation

`node scripts/audit-widget-plugin-mappings.tests.js`, `npm run audit:widget-plugins`,
`npm run build`.

#### Rollback

Revert. The arrays return to being unread.

#### Non-goals

- The 14 undeclared registrations in `index-shell.html` (D21 and the stage-5 sweep) — this PR
  validates the *declared* side of one array.
- The `slot-trends-at` decision (PR-SEP-14), which is the widget half of the same class.

#### Series

Independent; the cheapest part of the AT stage and the one that makes PR-SEP-14's class visible.

---

### 25.24 PR-SEP-24: The dashboard's front door gets one home per i18n key

**Fixes** audit §10 **D41** (C4, C5, C8) · **high** · no dependencies · series index: §17 · **spec: §25.24**.

#### Scope

One home per dashboard key, and the check that makes a second home fail.

#### Why

The runtime dict is `{ en: { key: text }, es: { key: text } }` and `js/i18n-bridge.mjs:72-79`
(`lookupKey`) indexes `dict[locale][key]`. It is fed by the flat catalog `js/i18n-dict.mjs` (5,270
entries per locale), and the dashboard merges onto the **same object** in the other shape —
`DashboardView.html:1666` assigns 699 nested `{ en, es }` entries — then reads them back through its
own nested accessor (`DashboardView.mjs:266-274` `_dialogT`, `:252-262` `_pickHeroSubQuote`). Both
routes are live on the same element: the hero sub-line is a `data-i18n` attribute (`:352`) *and* the
first entry of the day-rotation list (`:245-251`), whose writer deliberately deletes the attribute
so the walker cannot clobber it (`:2754-2760`).

Measured by script: **582** dotted keys referenced by the family, **393** of them absent from
`js/i18n-dict.mjs` and defined only inline, **0** missing from both, **161** present in both homes,
**37** disagreeing. The disagreements are not stylistic:

| Key | canonical | inline |
|---|---|---|
| `dashboard.hero.subquote.standard` | "Your dashboard will fill up as you plan trips and log adventures." | "Long days, big ambitions. Plan your next summit." |
| `dashboard.hero.action.resume` | "Resume Draft" | "RESUME TRIP" |
| `dashboard.hero.chip.newuser` | "Get started" | "No trips yet — start with a preset or from scratch" |
| `stats.panel.complete.trips` | "Completed trips" (a label) | a sentence |

Whichever route paints last decides the text, and at least one home of each duplicated key can never
be read at all — `dashboard.hero.action.resume` is emitted as an empty `<span data-i18n=…>`
(`:449`), so the canonical walker is its only writer and the inline entry will drift silently.

#### Decided shape

- **The flat catalog wins** (it is the shape the canonical reader and the walker both use): the 699
  nested entries move into `js/i18n-dict.mjs` as flat keys, the 161 duplicates are **deleted rather
  than merged**, keeping the text the route in use actually renders, and `_dialogT` /
  `_pickHeroSubQuote` switch to `resolveText`/`lookupKey`. The 393 inline-only keys travel with it —
  the sweep from PR-SEP-21 proves none was lost.
- **The behaviours that are not text stay.** The rotation and its `data-i18n` unbinding are a user
  request and a real fix; `subquote.newuser` stays a distinct key (a new user must keep their
  welcome sentence); `window.i18nDict = window.i18nDict || {}` stays, because other pages assign
  onto the merged object and `DashboardView.tests.js:675-682` pins it.
- **The check joins the existing script.** `scripts/audit-i18n-dict-parse.mjs` is the only script
  that reads the catalog and is wired to the pre-commit hook **only**; the duplicate-home rule
  (*a key may not have two homes with different text*) is added there and the script is wired into
  `check:gates`/CI.

#### Files changed

| File | Change |
|---|---|
| `js/i18n-dict.mjs` | the 699 entries flattened in; the 161 duplicates resolved |
| `src/views/DashboardView.html` | the inline `Object.assign` block removed; the rotation writer's comment updated |
| `src/views/DashboardView.mjs` | `_dialogT` and `_pickHeroSubQuote` route through `resolveText` |
| `scripts/audit-i18n-dict-parse.mjs`, `package.json` | the duplicate-home rule; the script in `check:gates` |

#### Tests — and what makes them able to fail

- **The check on the unfixed tree.** It reports **37** disagreeing keys before the move — that is
  the floor, and it must also fail on an empty parse (a broken reader cannot read as clean).
- **The rendered text.** The five keys whose winners were inspected (hero sub-line, resume label,
  new-user chip, gear-closet CTA, stats weight label) render one text, whichever route paints last.
- **The 393.** The attribute+call sweep from PR-SEP-21 finds zero missing keys after the move, which
  is what proves the migration carried the inline-only entries.

#### i18n keys

The keys themselves, with the surviving text chosen per key. No new copy is invented: this PR picks
between two texts that already ship, and the list of choices belongs in the PR description (37 keys).

#### Data, storage and migration

None. The dictionary is source, not user state.

#### Deployment

Client + build: a dictionary change must ship with its ESM mirror
(`node scripts/sync-esm-mirrors.mjs`) and pass `check:public-freshness`. The dashboard and the walker
read the same object in the same release, so it is one commit.

#### Validation

`node scripts/audit-i18n-dict-parse.tests.js`, `node src/views/DashboardView.tests.js`,
`npm run check:public-freshness`, `npm run build`.

#### Rollback

Revert. The nested block returns with the 37 disagreements, which is today's state.

#### Non-goals

- The 18 `innerHTML` sites in the dashboard family (§10's closing note records that no escape gap was
  found, and it is not a clean bill) — separate review.
- Moving the *other* pages' inline dictionaries; this PR is the dashboard's, and the rule it adds is
  what protects the next one (`AGENTS.md` §5.5 records the decision).

#### Series

Independent, and the highest-severity finding in the dashboard stage: it is the app's front door, and
it is two texts for one key.

---

### 25.25 PR-SEP-25: The gate named for the dashboard reads the dashboard

**Fixes** audit §10 **D42** (C6, C11) · **medium** · no dependencies · series index: §17 · **spec: §25.25**.

#### Scope

The app's largest view joins an automated scan, and the two hosts that are god files by size get
counted rows instead of a comment.

#### Why

```
scripts/audit-dashboard-ux.mjs:9-11   "Ported to the new workspace shell (src/shell/) on 2026-07-24
                                       after the Phase 105 shell decommission left the legacy checks
                                       scanning frozen code with zero signal."
scripts/audit-dashboard-ux.mjs:58-63  TARGET_FILES = [ Shell.html, Topbar.html, Rail.html, Footer.html ]
```

Three CSS/copy checks over **shell chrome**: an orphan `outline: none` without `:focus-visible`, the
`.rail-tab` 44×44 floor, and the retired palette hexes. The dashboard family — `DashboardView.mjs`
(3,579), `DashboardView.html` (2,458), `DashboardController.html` (2,093) — is read by no gate.
`scripts/audit-god-files.mjs` cannot see it either: it "hard exits 0" and its `ALLOW_PATTERNS` cover
legacy root basenames, `server/server.js` and `public/` (`:20-21`, `:29-40`), so
`src/views/DashboardView.mjs` is not even a row in its table. Meanwhile the dashboard's widget chrome
is exactly where the 28px ⋯ trigger and the 44px floor disagree (`AGENTS.md` §5.2).

#### Decided shape

- **Extend, do not replace.** `scripts/audit-dashboard-ux.mjs` gains the dashboard family as a second
  target set and the checks that apply to it (focus-visible, touch targets on widget chrome, tokens
  rather than raw palette hexes). The three chrome checks and their 208-line test stay —
  they are the shell's only automated a11y guard.
- **`audit:god-files.mjs` stays a reporter**, with the two confirmed hosts
  (`ActiveTripView.mjs` 14,415 / `DashboardView.mjs` 3,579) as counted rows and a line in
  `docs/god-file-decomposition-plan.md`. Making it a validator is a different decision and is
  explicitly not taken here.
- **What counts is stated**: the PR names the classes it checks and what it deliberately ignores
  (the 18 `innerHTML` sites are not an a11y/token class).

#### Files changed

| File | Change |
|---|---|
| `scripts/audit-dashboard-ux.mjs` (+ its tests) | the dashboard target set and the added checks |
| `scripts/audit-god-files.mjs` | the two counted rows |
| `docs/god-file-decomposition-plan.md` | the sizes and the note |
| dashboard CSS/markup | whatever the new checks find (expected: widget-chrome touch targets) |

#### Tests — and what makes them able to fail

- **A seeded violation per check.** A 28px trigger and a removed `:focus-visible` must each make the
  scan fail; the anti-no-op floor is that a run over zero target files fails.
- **The existing 208-line suite** stays green untouched (an extension, proven by not editing it).

#### i18n keys

None.

#### Data, storage and migration

None — build tooling and CSS.

#### Deployment

`check:all`/`check:gates` gain work, so the PR states the added runtime (the scan is
static-file-based, and the dashboard family is ~8k lines).

#### Validation

`node scripts/audit-dashboard-ux.tests.js`, `npm run audit:dashboard-ux`,
`node scripts/audit-god-files.mjs`, `npm run check:gates`.

#### Rollback

Revert. The dashboard returns to being unscanned.

#### Non-goals

- Making `audit:god-files` blocking.
- Reviewing the dashboard's `innerHTML` sites (PR-SEP-24's sibling non-goal).

#### Series

Independent. It is what makes PR-SEP-24's and PR-SEP-27's changes verifiable by a gate rather than by
review.

---

### 25.26 PR-SEP-26: The canonical widget list joins the contract

**Fixes** audit §10 **D43** (C9, C4) · **medium** · no dependencies · series index: §17 · **spec: §25.26**.

#### Scope

Two retired widget ids leave the canonical list, and the test that should have caught them becomes
derived.

#### Why

`slot-pitch` and `slot-waypoint` were retired to Active-Trip-only widgets and remain in
`CANONICAL_IDS` (`src/widgets/ids.mjs:35`, 41 ids). Executed on an empty store (the sandbox method
in §20.1):

```
phantom ids seeded by WidgetPersistence.load(): [ ["slot-pitch", true], ["slot-waypoint", true] ]
after WidgetPersistence.save(): persisted keys 19 | slot-pitch: true | slot-waypoint: true
```

So every user's `td_widget_visibility` is *created* with two phantom entries and synced to the server
preference (`ids.mjs:153-167`). Both ids appear nowhere else in the repository. The one direction the
lists are checked — catalogue → fixture → `DW_ALL_SLOTS` — is green; the reverse is the trap, because
`load()` default-fills every non-AT canonical id (`:107-124`) while the filter that would drop
unknown keys runs in the other direction (`:98-103`).

The repo states this exact rule for one widget
(`src/widgets/retired-dashboard-widgets.tests.js:756-759`: *"CANONICAL_IDS decides whether
WidgetPersistence.save() PRESERVES a stale key"*, with an `absent()` assertion for
`slot-gear-checklist`) — and the same file's `slot-pitch`/`slot-waypoint` assertions check the
fixture, the generated catalog, the dashboard grid and the gallery: every list **except** the one the
comment above says decides preservation. The regression test for the opposite failure
(`ids.tests.js:318-341`) names two ids by hand instead of deriving the set.

#### Decided shape

- **Delete the two ids** from `CANONICAL_IDS`.
- **Replace test 12's hand-written pair with a derived check**: every non-AT id in `CANONICAL_IDS`
  appears in `widget-catalogue.mjs`, or is listed in the test as deliberate residue with a reason.
- **The gate's home is the existing one** — `scripts/audit-widget-plugin-mappings.mjs` already reads
  the catalogue and the fixture (317 lines), which is cheaper than a new script.
- **The persisted entries need no migration code**: with the ids gone, `load()` no longer fills them
  and `save()` no longer preserves them, so the next save drops them from storage and from the server
  preference. The PR asserts that by execution rather than by list membership.

#### Files changed

| File | Change |
|---|---|
| `src/widgets/ids.mjs` | the two ids removed from `CANONICAL_IDS` |
| `src/widgets/ids.tests.js` | test 12 derived |
| `scripts/audit-widget-plugin-mappings.mjs` (+ tests) | the reverse-direction check |

#### Tests — and what makes them able to fail

- **The execution test, not the list test.** Seed an empty store, run `load()` + `save()`, assert
  neither id appears — this fails today and is the whole finding. Mutation-proved by re-adding one id.
- **The derived check's floor.** A run that compares zero ids fails; a new non-AT canonical id with no
  catalogue entry fails.
- **The exemption stays.** `slot-*-at` ids are canonical but never default-filled (`:118-124`,
  `ids.tests.js:77-86`), and `DW_ALL_SLOTS`'s order is display priority (`DashboardView.mjs:856`) —
  both asserted so the fix cannot reorder the grid.

#### i18n keys

None — the ids' labels are already gone from the gallery.

#### Data, storage and migration

No key rename; two phantom entries stop being written. Existing stores keep the entries until the
next `save()`, which drops them (asserted). The server preference converges on the same save.

#### Deployment

Client-only; the store converges per user without a server migration.

#### Validation

`node src/widgets/ids.tests.js`, `node src/widgets/retired-dashboard-widgets.tests.js`,
`npm run audit:widget-plugins`, `npm run build`.

#### Rollback

Revert. The two entries return on the next load.

#### Non-goals

- The gallery's phantom **plugin** keys (`__WIDGET_PLUGIN_ICONS`'s `nutrition`/`hydration`/`trends`)
  and the seven plugins with no label — follow-up 4 in §21, a different map.
- The other 39 canonical ids: the derived check now guards them.

#### Series

Before PR-SEP-28, whose gate has to count canonical ids.

---

### 25.27 PR-SEP-27: The fresh-trip reset stops being three statements of one contract

**Fixes** audit §10 **D44, D45, D46** (C4, C6, C3, C5, C10) · **medium** · no dependencies · series index: §17 · **spec: §25.27**.

#### Scope

Three deletions of copies at one seam: a bare cross-file global read mid-reset, a swallowed
mutation that is not queueable, and a third key list with a test that injects instead of reading.

#### Why

**D44.** `src/controllers/DashboardController.html:1087-1091` reads `JOURNAL_SECTIONS_CONFIG`
unguarded — a `const` that lives in another file's classic `<script>`
(`src/views/JournalView.html:101`), while the same identifier is guarded by its own consumer six
hundred lines later (`:1517`). The read sits **above** the whole tail of the reset
(`:1094-1109`): the `setMissionLockState(false)` RPC, the completion-status clear,
`globalEnterTripMode(true)`, the summary-card clear, the badge refresh and the history counter. A
throw leaves the local keys wiped and everything after the read skipped — a fresh-trip button that
appears to do nothing on a store that is already empty. The failure mode is documented one file over
for a sibling identifier, with the rule the repo chose: a bare name crossing a classic/module
boundary is a liability and the escape hatch is a `window.*` assignment
(`JournalView.html:36-51`).

**D45.** `setMissionLockState(false).catch(() => {})` (`:1093-1094`) under a comment that says
"silent" — and the mutation is **not** in the offline outbox (`js/offline-outbox.mjs:43-46` has
`trip.save` and `mission.save` only). Bounded honestly: nothing reads the state back
(`getMissionState` has a policy at `js/rpc-cache-policy.mjs:104` and zero client consumers), so the
consequence is a stale server record rather than a resurrected UI — which is why it is `low` and
folded in here.

**D46.** `discardActiveTrip` (`src/views/DashboardView.mjs:2868`) is a three-rung ladder — the
owner's teardown, then the exported list, then a 12-entry inline literal (`:2879-2883`) — and the
rungs are not equivalent: the literal is missing `td_gear_worn_state` (made per-trip *today*,
`ActiveTripView.mjs:77-79`), `mission_completed_at`, `journal_draft`, `journal_mode`,
`last_active_tab`, `td_rail_active`, `td_active_trip_dead_weight_audit`, `dest_location_coords`,
`dest_location_name`, `active_mission_photo_url` and the trail-launched key. The comment above claims
"single source of truth — no mirrored copy to drift" (`:2871-2875`), and
`DashboardView.tests.js:1157-1185` is titled *"fallback iterates exported AT_ACTIVE_TRIP_KEYS"* while
**injecting** a six-id list, then asserting "no drift". The assertion is true of the injected list
and says nothing about the literal.

#### Decided shape

- **D44: the dependency goes, or is guarded and ordered.** Recommended: publish the section list the
  way `globalRenderJournalSectionNav` already receives it (as an argument) or via a `window.*`
  assignment, so the reset has no bare cross-file name; the fallback is a `typeof` guard with the
  reset's tail moved below it. Either way the reset completes when the identifier is absent.
- **D45: the mutation is reported or queued.** Adding `mission.lock` to `KIND_METHODS` is the honest
  option and matches the family rule PR-SEP-12 adopts; the alternative is to leave it best-effort but
  stop calling it silent. The PR states which, and the outcome (a stale server flag) is written down.
- **D46: the literal is deleted** (or becomes an explicit `throw` when the owner's list is absent —
  the opposite of a silent partial clear), and the test reads the owner's literal instead of
  injecting one. The in-memory mirror nulling (`window.isMissionCompleted` / `isMissionLocked` /
  `lastApiResult`) stays, and the confirmation gate stays last.

#### Files changed

| File | Change |
|---|---|
| `src/controllers/DashboardController.html` | the section-list read; the unlock mutation |
| `src/views/JournalView.html` | the publication of `JOURNAL_SECTIONS_CONFIG`, or the argument path |
| `js/offline-outbox.mjs` | `mission.lock`, if that branch is taken |
| `src/views/DashboardView.mjs` | the inline 12-key literal removed; the ladder's precedence and the mirror nulling kept |
| `src/views/DashboardView.tests.js` | the test reads the owner's list |

#### Tests — and what makes them able to fail

- **D44 with the identifier absent.** Stub it undefined, run "start a fresh trip", assert the RPC,
  the completion clear, trip mode, the summary card and the history counter all ran. Fails today.
- **D46 with the real list.** The test asserts against `AT_ACTIVE_TRIP_KEYS` reads from the owner's
  source, so it fails on the current literal — the audit's explicit floor.
- **The literal is gone.** A source assertion that the 12-key literal does not exist, because
  deleting it is part of the contract and not a style preference.
- **D45.** The mutation is queued (or reported) with the outbox asserted, not the promise's catch.
- **Precedence and exceptions preserved**: `atClearActiveTripState(preferKeep=true)` first, the
  `keepConfirmState` exception intact, the mirror nulling after the sweep.

#### i18n keys

Only if D45's reporting branch is taken: one error string (EN + ES) for "the server could not be
released". The queue branch needs none.

#### Data, storage and migration

No key renamed. The reset's *coverage* changes on the fallback rung (eleven keys that were only
cleared when the owner's list was present now clear consistently), which is the fix.

#### Deployment

Client-only. The outbox kind is additive.

#### Validation

`node src/views/DashboardView.tests.js`, `node js/offline-outbox.tests.js`,
`node src/views/ActiveTripView.tests.js` (the keys it names), `npm run build`.

#### Rollback

Revert. The literal returns with its eleven missing keys.

#### Non-goals

- The three-wipe-list unification (follow-up 7 in §21) — this PR fixes the copy that is provably
  wrong; the contract-level change is bigger.
- Any change to what the fresh-trip flow does beyond completing reliably.

#### Series

Independent; it shares the dashboard file with PR-SEP-24 and should land after it to keep the two
diffs reviewable.

---

### 25.28 PR-SEP-28: Widget storage gets an ownership gate, and the direct readers migrate

**Fixes** audit §10 **D47** (C10, C2, C5) · **medium** · depends on PR-SEP-26 · series index: §17 · **spec: §25.28**.

#### Scope

The widget visibility and order keys get the gate their sibling contract already has, and the direct
accessors migrate behind the owner's adapter.

#### Why

`AGENTS.md` §4.3 gives `td_widget_visibility` one contract and one adapter, and the adapter's header
extends it to the order key (`src/widgets/ids.mjs:197-205`): *"consumers must route through
WidgetPersistence.loadOrder/saveOrder — never read `td_widget_order` directly."* Measured direct
accesses (non-test files): `DashboardView.mjs:1059/1193/1843/2029`,
`DashboardCustomizeMenu.mjs:37/60/77/98/113`, `ActiveTripView.mjs:4982/4994/5428/5668`,
`RailMounts.mjs:1571`, `WidgetPanel.mjs:63/159`, `WidgetActionMenu.mjs:317/327`,
`PreferencesPanel.html:612/615/2563`, `WidgetsPanel.html:2030`, `PluginsManager.html:172-186` —
roughly twenty, in ten files, four of them write-capable, each in the same "prefer the adapter, else
raw" shape where the `else` is **not** the same operation:

```
load():  canonical filter + legacy remap + defaults   (ids.mjs:86-124)
raw:     JSON.parse of whatever is stored — no filter, no remap, no defaults
save():  writes, then _syncServerPref → POST /api/auth/preferences   (ids.mjs:153-167, :169-186)
raw:     localStorage.setItem — no server sync
```

So if a fallback ever runs, the user's hide/reorder is written **only locally** and read back in a
different dialect. No script in `scripts/` reads these keys; the only hit anywhere is the
window-namespace baseline. Reachability is inferred from include order, not observed
(`window.WidgetPersistence` is assigned in a classic block at `public/index.html:81856`, which runs
at parse time, while the fallbacks sit inside functions called after mount) — so today they are dead,
with §6's D9 caveat: a guard that can never be true reads as a safety net and produces a
differently-shaped store if it ever is.

#### Decided shape

- **A gate in the gear pattern** — `audit:widget-storage-ownership`: per-file baseline, fail on
  **growth**, the owner's seams required for new access, and an **anti-no-op floor** (a sweep that
  finds nothing, or an owner that has lost its adapter, fails). This mirrors
  `audit:gear-storage-ownership` (`AGENTS.md` §4.3) deliberately, including the `:strict` variant as
  the target state.
- **The four write-capable files migrate first** (DashboardCustomizeMenu, WidgetPanel,
  WidgetActionMenu, PreferencesPanel), because they are the ones whose fallback would silently skip
  the server sync; the read-only sites follow behind the same seam.
- **The keys themselves do not change** — this is ownership, not a rename.

#### Files changed

| File | Change |
|---|---|
| `scripts/audit-widget-storage-ownership.mjs` + baseline + tests | the gate |
| `package.json` | the gate wired into `check:gates`/`check:all` |
| the ten files above | access through `WidgetPersistence.load/save/loadOrder/saveOrder` |

#### Tests — and what makes them able to fail

- **The gate's floor.** A run that matches zero accesses fails; removing the adapter from
  `ids.mjs` fails.
- **The sync asymmetry, pinned.** A seeded store saved through the adapter reaches the server
  preference while a raw `setItem` does not — asserted, so the migration's whole point is a test.
- **The dialect difference.** A store written by the raw path (no defaults, no legacy remap) is
  reported rather than silently accepted: the fixture is a legacy-shaped store, and the gate fails
  on a new direct read of it.
- **Mutation proof.** Re-add one raw access and the growth check reports.

#### i18n keys

None.

#### Data, storage and migration

No key or shape change. A store written by an old raw path keeps working (the adapter's legacy remap
is what reads it) — the migration is code-side only, which is why no user data needs attention.

#### Deployment

Client-only; the gate is build tooling. Ship with PR-SEP-26 so the gate counts a canonical list that
no longer holds phantoms.

#### Validation

`node scripts/audit-widget-storage-ownership.tests.js`, `node src/widgets/ids.tests.js`,
`node src/views/DashboardView.tests.js`, `npm run check:gates`, `npm run build`.

#### Rollback

Revert the gate and the migrations independently; each migrated file is behaviour-preserving while
the adapter is present.

#### Non-goals

- The other nine widget-family keys (layout, tints, sizes) — the two documented ones are the contract
  with the header, and a gate for a key nobody has a rule about would be noise.
- Making the fallbacks throw rather than degrade (that is a product decision about pre-boot states).

#### Series

After PR-SEP-26. With PR-SEP-27 it completes the dashboard stage: one gate that reads the canvas, one
that reads its storage, and one that reads its front-door dictionary (PR-SEP-24).

---

### 25.29 PR-SEP-29: One error path, with the union of its cleanup steps

**Fixes** audit §11 **D48, D50** (C5, C4) · **high** · depends on — · series index: §17 · **spec: §25.29**.

#### Scope

The boot/error globals stop existing twice in one document, and the loadout's pending spinner gets an
owner instead of being a side effect of an error handler.

#### Why

`globalHandleGlobalError` is declared at `src/utils/GlobalCore.html:1120` and
`src/controllers/SystemController.html:27`; `globalShowErrorOverlay` at `:1199` and `:114`; both pairs
assign `window.*`, and `index-shell.html` includes `SystemController` (:593) 132 lines after `GlobalCore`
(:461) — so the second declaration wins and the first is unreachable. The two copies are not equivalent:

| step | GlobalCore (dead) | SystemController (live) |
|---|---|---|
| `#smc-server-error` open guard | — | `:30-31` |
| `globalHideLoader({ skipMinDelay: true })` | `:1124-1129` | `:35-40` |
| `#step-3 … button:last-child` re-enable | `:1132-1133` | — |
| `#loadout-mini-loader` hide | `:1135-1136` | — |

The mini spinner's only hider in the tree is therefore dead: it is shown at
`DashboardController.html:1230` and hidden nowhere else (`grep -rn "loadout-mini-loader"` returns the
markup `:458`, the style `:230`, the show, and that one unreachable hide). The duplicate is kept on
purpose — `SystemController.html:60-70` says it is "loaded into a separate realm (the second shell for
system controls)" where a `window.parent` lookup would be fragile — but the file is included by
`index-shell.html` only, into this realm. `friendlyErrorTitle` already shows where the pair has drifted:
`GlobalCore.html:1193` has an `if` whose both arms return the same string, and `SystemController.html:107`
has no branch and an unused `msg`.

#### Decided shape

- **One definition per name.** `GlobalCore.html` keeps all three (it is the file that installs the
  `error` / `unhandledrejection` listeners at `:1342`/`:1397` and owns `_isErrorOverlayOpen` at `:1338`);
  `SystemController.html`'s copies are deleted, and any capability `SystemController` alone has — the
  overlay-open guard — is moved into the survivor rather than dropped.
- **The survivor is the union**, not either copy: guard, `isProcessing = false`, loader hide, plan-button
  re-enable, mini-loader hide.
- **The mini spinner is owned, not incidental.** A `globalSetLoadoutPending(on)` seam in `GlobalCore.html`
  gains the element, `DashboardController.html:1230` calls it with `true`, and the error path calls it with
  `false`; the seam is the only writer of that element's class.
- **A source-level count test is the contract:** exactly one `function globalHandleGlobalError`, one
  `function globalShowErrorOverlay`, one `function friendlyErrorTitle` across `src/`. It fails on the
  unfixed tree (2/2/2). This is the same guard §10's D43 and §6's D7 asked for, applied to the boot path.

#### Files changed

| File | Change |
|---|---|
| `src/utils/GlobalCore.html` | survivor gains the open guard; `globalSetLoadoutPending` seam |
| `src/controllers/SystemController.html` | three duplicate functions deleted; call sites keep using the globals |
| `src/controllers/DashboardController.html` | `:1230` routes through the seam |
| `src/shell/shell.tests.js` | the definition-count test + the mini-spinner round trip |
| `docs/AUDIT_SEPT_2026.md` | §11 D48/D50 marked fixed |

#### Tests — and what makes them able to fail

- **Definition census:** glob each `src/**/*.html` for the three `function <name>` declarations and assert
  one each. Mutation proof: re-adding any copy fails.
- **Mini-spinner round trip**, in the shell test harness: call the seam `true`, assert the element's class
  list; call the error path, assert it is hidden again. Anti-no-op floor: the test asserts the element
  exists and starts hidden, so a renamed id fails rather than passes.
- **Cleanup union:** drive `globalHandleGlobalError` with a `#step-3` fixture and assert the button is
  re-enabled and the spinner cleared — two assertions no single current copy satisfies.

#### i18n keys

None. (The error copy and the toast strings already exist.)

#### Data, storage and migration

None.

#### Deployment

No config change. The deleted functions are only reachable through `window.*`, and every caller already
guards with `typeof … === 'function'`.

#### Validation

`npm test` (shell suite), `node scripts/audit:console`, `npm run audit:gas-style` (the deleted lines are
classic-script lines, so the baseline should **drop** — regenerate with `--update` if it moves).

#### Rollback

Revert the four files. No persisted state is involved.

#### Non-goals

- Unifying `GlobalCore.html` and `SystemController.html` as files (that is the §21-era migration).
- Touching `window.addEventListener('error')`'s classification logic.

#### Series

First of the bootstrap group. PR-SEP-30 edits the survivor's `isDev` line, so it lands after this one.

---

### 25.30 PR-SEP-30: The dev/user gate reads the canonical, fail-closed identity

**Fixes** audit §11 **D49** (C4, C3) · **high** · depends on PR-SEP-29 · series index: §17 · **spec: §25.30**.

#### Scope

`globalShowErrorOverlay` decides what a user may see from an identity signal that exists.

#### Why

`SystemController.html:120` / `GlobalCore.html:1201`:

```js
const isDev = !(window.currentUser && window.currentUser.isDeveloper === false);
```

`window.currentUser` is read at 25 sites and assigned at none — `ModalsController.html:3255` and
`js/api.service.mjs:146` both record it as the retired PR-A4 mirror. So `isDev` is `true` on every boot,
and `#{error-dev-details}`, `#{error-dev-buttons}` are always painted while `#error-user-buttons` and
`#error-toggle-details` are always `display:none` — including the file:line, the failing snippet and the
full stack trace that the comment three lines above says "live in DOM only in dev mode". The canonical
signal is already in the app and fails closed: `globalIsUserDeveloper()` /
`window.__userIdentity.isDeveloper` (`src/panels/ProfilePanel.mjs:31-38`, `src/shell/chrome/ChromeMounts.mjs:357`).

#### Decided shape

- **The rule:** the technical block is written into the DOM only for a **positively confirmed** developer
  (`window.__userIdentity` present and `isDeveloper === true`, or `globalIsUserDeveloper()` returning true).
  Absent, false, or unresolvable → the non-developer branch.
- **The decision this leaves the product, stated rather than assumed:** at a boot error raised *before*
  identity resolves, "positively confirmed" is unavailable. Two admissible answers — (a) the non-developer
  branch with its "Show Technical Details" toggle, so the diagnostics are one click away and never painted
  unasked (recommended: it is the only one that keeps the stated guarantee at every instant), or (b) keep
  the pre-auth dev default and state in the comment that the guarantee begins once identity resolves.
  Whichever is chosen is written into the comment **and** into the test, so the next reader does not have
  to infer it.
- The `console`-side copy of the error (the log channel) is unchanged: a developer debugging a boot failure
  still gets the stack where stacks belong.

#### Files changed

| File | Change |
|---|---|
| `src/utils/GlobalCore.html` | the survivor's `isDev` predicate + its comment |
| `src/shell/shell.tests.js` | the three rendering cases below |
| `docs/AUDIT_SEPT_2026.md` | D49 marked fixed |

#### Tests — and what makes them able to fail

Render the overlay three times in the shell harness:

1. `window.__userIdentity = { isDeveloper: false }` → `#error-dev-details` computed `display: none`,
   `#error-user-buttons` visible. **Fails today.**
2. no identity at all → same as (1) under the recommended answer. **Fails today.**
3. `{ isDeveloper: true }` → details visible, user row hidden.

Anti-no-op floor: case 3 must *also* pass, so a fix that simply hides the block for everyone fails the
suite rather than looking correct.

#### i18n keys

None. The friendly heading is a function of `isDev`, and `friendlyErrorTitle`'s dead regex (D50) is
deleted by PR-SEP-29's union, not here.

#### Data, storage and migration

None.

#### Deployment

None. Identity resolution ordering does not change.

#### Validation

`npm test` (shell suite), `npm run audit:dashboard-ux` (the shared-modal path is its subject).

#### Rollback

Revert the predicate. The three-case test then fails, which is the intended alarm.

#### Non-goals

- Changing which errors reach the overlay, or the overlay's copy.
- Re-introducing `window.currentUser` as a bridge (AGENTS.md §8 retires it).

#### Series

After PR-SEP-29, whose survivor it edits.

---

### 25.31 PR-SEP-31: Decide the skeleton seam — implement it or delete it

**Fixes** audit §11 **D51** (C4, C6) · **medium** · depends on — · series index: §17 · **spec: §25.31**.

#### Scope

One decision, three artefacts: the boot-time seam that never fires, the shared base nobody uses, and the
class names the documentation invents.

#### Why

`DashboardController.html:1145-1146` calls `window.globalDrawSkeletonShell()` under a
`typeof … === 'function'` guard, directly under the comment *"Locally draw skeletons while RPC is in
flight"*. The function is **defined nowhere** in `src/`, `js/` or `server/`. The shared base
(`src/styles/styles/_skeleton.css`, usage note at `:2-6`, `.skeleton-block` + `.skeleton-text`,
`.skeleton-title`, `.skeleton-card`, reduced-motion branch) has **zero consumers**: the only real skeletons
are PitchGuide's private `pg-skeleton-block` family (`src/panels/PitchGuidePanel.css:1898-1907`,
`src/views/widgets/PitchFullWidget.mjs:1107-1108`), which does not reference the base. And the pattern's own
documentation names two classes that exist in no file — `.fww-skeleton`, `.briefing-skeleton-card`
(`src/styles/styles/_cards.css:93`, carried into the generated `src/styles/Styles.html:577`).

#### Decided shape

- **The seam goes.** A guarded call to a function that has never existed is not a TODO; it is a comment
  that reads as behaviour. Delete `:1145-1146` **and** the sentence above it, and if a skeleton pass is
  wanted later it arrives as a real function with a caller and a test.
- **The base gets one adopter or it goes.** Recommended: PitchGuide adopts it — `pg-skeleton-block`
  becomes `skeleton-block pg-skeleton-block` in `PitchGuidePanel.css:1898` and `PitchFullWidget.mjs:1107-1108`
  — which also makes the reduced-motion branch reachable for the first time. The alternative
  (delete `_skeleton.css` from the `Styles.html` composition) is equally legitimate and is the product
  call: the spec's floor is that **one** of them happens.
- **The phantom names are deleted from `_cards.css:93`** (and `npm run sync:styles` regenerates
  `Styles.html:577`), because a reader who greps them finds a comment and no code.

#### Files changed

| File | Change |
|---|---|
| `src/controllers/DashboardController.html` | guarded call + its comment deleted |
| `src/panels/PitchGuidePanel.css`, `src/views/widgets/PitchFullWidget.mjs` | adopt `skeleton-block` (or the base is deleted) |
| `src/styles/styles/_cards.css`, `src/styles/Styles.html` | phantom class names deleted, regenerated |
| `src/styles/styles.tests.js` | the reduced-motion rule is asserted to reach a real consumer |

#### Tests — and what makes them able to fail

- **No-guarded-call test:** assert `globalDrawSkeletonShell` appears **nowhere** in `src/` (it appears twice
  today). Mutation proof: re-adding the call fails.
- **Adopter test:** if the base is kept, at least one non-test source must carry the literal
  `class="skeleton-block`; the test asserts a count ≥ 1 and names the file. A sweep that finds nothing fails,
  which is exactly the D51 state.
- **Phantom-name test:** `.fww-skeleton` / `.briefing-skeleton-card` must appear only in the fixtures if a
  fixture still uses them; today they appear in `_cards.css` and its mirror.

#### i18n keys

None.

#### Data, storage and migration

None. Pure CSS/markup.

#### Deployment

`npm run sync:styles` after the partial edit, then `npm run build` (the freshness gate compares
`public/styles/theme.css` and the three HTML bundles it composes).

#### Validation

`npm test` (styles tests), `npm run check:public-freshness`, `npm run check:mirror-pairs`.

#### Rollback

Revert; the deleted comment is the only loss.

#### Non-goals

- A general skeleton system for every panel (that is a design decision, not a defect fix).
- Touching PitchGuide's shimmer timing.

#### Series

Independent. It is the cheapest of the group and can land first.

---

### 25.32 PR-SEP-32: The loader announces its stage and exposes the bar as a progressbar

**Fixes** audit §11 **D52** (C11) · **medium** · depends on — · series index: §17 · **spec: §25.32**.

#### Scope

Accessible semantics for the first paint of every session.

#### Why

`src/components/Loader.html:244` is `<div id="loader" class="loader-overlay hidden">` — no `role`, no
`aria-busy`. `:263-264` hold the headline and sub-line, both plain divs with `data-i18n` and no
`aria-live`, so the stage text changes in a node assistive technology is not watching. `:260`
(`#main-loader-progress`) is a bare div whose width `globalUpdateLoader` sets
(`src/utils/GlobalCore.html:1719-1750`), with no `role="progressbar"` and no `aria-valuenow`, while the
document's other progress surfaces do (`role="progressbar"` ×8, `aria-valuenow` ×16, e.g.
`src/panels/AchievementsPanel.mjs:277`). The one announced node is the decoration: `:272` carries
`role="note" aria-live="polite"` on `#loader-tip-container`, whose text the 4 s interval rewrites
(`src/controllers/DashboardController.html:351`). The announcement stream and the meaningful stream are
therefore swapped.

#### Decided shape

- **`#loader` is a status region:** `role="status"` + `aria-busy="true"` while visible, removed by
  `globalHideLoader` at the same moment the class is added, so no consumer has to remember.
- **The stage is announced once per change, not per tick:** a single `aria-live="polite"` region carrying
  the headline + sub-line, and `globalUpdateLoader` writes text only when it differs from the last write
  (the boot stages repeat their text every 150 ms today via the `bootInterval` loop, which is exactly what
  makes a live region unusable).
- **The bar is a progressbar:** `role="progressbar"`, `aria-valuemin="0"`, `aria-valuemax="100"`,
  `aria-valuenow` updated in the same branch that sets `style.width`
  (`GlobalCore.html:1744-1747`), plus `aria-label` from a new key.
- **The tip stops competing:** the tip container becomes `aria-live="off"` (or `aria-hidden="true"` with
  the visual unchanged), because a rotating decorative tip must not be the loader's voice.

#### Files changed

| File | Change |
|---|---|
| `src/components/Loader.html` | roles, the live region, the progressbar attributes, the tip's live off |
| `src/utils/GlobalCore.html` | `aria-valuenow`, `aria-busy`, dedupe-on-change |
| `js/i18n-dict.mjs` | `loader.progress.label` EN + ES |
| `src/shell/shell.tests.js` | the assertions below |

#### Tests — and what makes them able to fail

- **Source-level:** `#loader` has a status role; the bar carries the four ARIA attributes; a
  `globalUpdateLoader` body assertion that `aria-valuenow` is written next to `style.width` — the pair is
  the point, so a test that only sees one of them fails.
- **Behaviour-level, in the harness:** call `globalUpdateLoader(40, …)` twice with the same text and assert
  the live region's text is written once (a mutation that removes the dedupe doubles it → fails).
- Anti-no-op floor: the test first asserts the loader exists and starts hidden, so a renamed id fails
  rather than passes vacuously.

#### i18n keys

| Key | EN | ES |
|---|---|---|
| `loader.progress.label` | Loading progress | Progreso de carga |

#### Data, storage and migration

None.

#### Deployment

`npm run build` (the loader markup is inlined into `public/index.html`).

#### Validation

`npm run audit:uikit`, `npm test` (shell), and a manual screen-reader pass (VoiceOver/NVDA) is the
acceptance criterion the automated half cannot substitute for.

#### Rollback

Revert the attributes; no behaviour depends on them.

#### Non-goals

- A visually-hidden textual percentage (the bar's `aria-valuenow` covers it).
- Announcing the rotating tips.

#### Series

Independent; the a11y half of the bootstrap group. It changes the same `globalUpdateLoader` body that
PR-SEP-33 arms a watchdog on, so land it first if both are in one branch.

---

### 25.33 PR-SEP-33: A boot watchdog with an honest "taking longer" stage

**Fixes** audit §11 **D53** (C4) · **medium** · depends on PR-SEP-32 (same function) · series index: §17 · **spec: §25.33**.

#### Scope

The empty minute between "still loading" and "stuck" gets a state of its own.

#### Why

`src/controllers/DashboardController.html:312-357` starts `bootInterval` (150 ms, +5…9, clamped at 95) and
`tipCycle` (4 s); both are cleared only in the RPC callbacks (`.then` `:381-382`, `.catch` `:761-762`),
which live inside `if (typeof window.API !== 'undefined' && typeof window.API.rpc === 'function')`
(`:378`). Nothing anywhere hides the loader on a timer, so its exits are a settled RPC, a `window` error
event (`GlobalCore.html:1342`), or an explicit caller. The RPC layer's bound is 60 s
(`js/api.service.mjs:349-379`, `AbortController` + `code: 'TIMEOUT'`), and a timeout is classified as
network — `SystemController.html:43-49` toasts and returns after hiding the loader — so the terminal state
of a hung boot is a warning toast with no explanation. Meanwhile the bar's own contract is asymptotic and
explicitly never claims completion (`:1173-1180` maps the calculation into the 60→95 band "so the bar
visually tracks the calculation but never claims completion"), which makes 95 % ambiguous by design.

#### Decided shape

- **A watchdog with one owner:** `globalArmBootWatchdog()` / `globalDisarmBootWatchdog()` in
  `GlobalCore.html`, armed when the first stage paints and disarmed by `globalHideLoader` (the single
  place every exit already goes through) and by any stage that reaches the post-RPC band.
- **Threshold 20 s**, strictly below the 60 s transport bound, so the user learns something before the
  layer's own timeout can.
- **The state is a stage, not a toast:** at the threshold the loader paints `loader.slow.title` /
  `loader.slow.sub` and reveals a "Reload" affordance in the loader itself (the loader is already
  modal-ish and already has the user's attention; a toast beside a frozen bar is the D53 failure).
- **The threshold and the message are product copy**, and both keys ship EN + ES.

#### Files changed

| File | Change |
|---|---|
| `src/utils/GlobalCore.html` | the two seams, the timer, the disarm inside `globalHideLoader` |
| `src/components/Loader.html` | the slow-state affordance markup |
| `js/i18n-dict.mjs` | `loader.slow.title`, `loader.slow.sub`, `loader.slow.reload` (EN + ES) |
| `src/shell/shell.tests.js` | the fake-timer suite below |

#### Tests — and what makes them able to fail

- **Fake timers:** arm, advance 19 s → the normal stage is unchanged; advance to 20 s → the slow stage and
  the affordance are painted, and the tip interval is still running. Mutation proof: a threshold of 60 s
  (i.e. the transport bound) fails the first assertion's intent.
- **Disarm test:** arm, then call `globalHideLoader` → the timer is cleared and advancing time changes
  nothing. Anti-no-op floor: the test asserts *a* timer existed before the disarm (reading the seam's own
  handle), so a disabled watchdog cannot pass.
- **No double state:** a second arm while one is pending is a no-op (the single-owner rule).

#### i18n keys

| Key | EN | ES |
|---|---|---|
| `loader.slow.title` | Still working | Aún trabajando |
| `loader.slow.sub` | This is taking longer than usual — your connection may be slow. | Esto está tardando más de lo normal: puede que tu conexión sea lenta. |
| `loader.slow.reload` | Reload | Recargar |

#### Data, storage and migration

None. No new persisted key.

#### Deployment

`npm run build`. The watchdog is inert when the app boots normally, so no config change.

#### Validation

`npm test` (shell), `npm run audit:console`.

#### Rollback

Revert; the timeout is the only new timer, and it is disarmed by the existing hide.

#### Non-goals

- Retrying the RPC (that is `js/offline-outbox.mjs`'s job for queued work, and a boot retry is a product
  decision).
- Changing the 60 s transport bound.

#### Series

After PR-SEP-32 (same function body). Together they make the loader truthful: one says what stage it is in,
the other says when it has stopped moving.

---

### 25.34 PR-SEP-34: Write down the `.hidden` class contract, and give the gate the reach to enforce it

**Fixes** audit §11 **D54** (C5, C10) · **medium** · depends on — · series index: §17 · **spec: §25.34**.

#### Scope

The second invisibility system becomes a stated contract with a gate that can see it, including the one
documented override.

#### Why

`.hidden` **class**: 106 `classList.add('hidden')`, 88 `remove('hidden')`, 35 markup occurrences, 15 CSS
rules — one of which is the baseline at `src/views/index-shell.html:243` (inline, ahead of
`Styles.html`, deliberately, to survive a parse race). `[hidden]` **attribute**: 387 `el.hidden = …`
writes and 102 `[hidden]` selectors. `scripts/audit-hidden-display.mjs:163` matches the attribute only:

```js
const TOGGLE_RE = /…\.hidden\s*=|setAttribute\(\s*['"]hidden['"]…/;
```

so the class system is ungated. The loader is the sanctioned divergence — `.loader-overlay.hidden {
display: flex !important; … }` at `Loader.html:51`, explained at `:22-48` — which means `.hidden` on
`#loader` means *laid out, invisible, `position: fixed; inset: 0; z-index: 10000`, mounted for the session*.
The class is also read as state: `DashboardController.html:301` computes `loaderAlreadyHidden` from
`classList.contains('hidden')`.

#### Decided shape

- **The contract is written in the place readers already look:** the existing `[hidden]` bullet in
  `AGENTS.md` §8 gains the second sentence — `.hidden` is the class system, its baseline is the shell's
  inline rule, an element that overrides it must say so at the override and be listed in the gate's
  allowlist, and no new override is added without one.
- **The gate grows a class half:** `scripts/audit-hidden-display.mjs` counts `.hidden` toggles per file
  against a new baseline (`--update` to re-record after a deliberate reduction) and fails on **growth**;
  the loader is the first allowlist entry.
- **The allowlist is itself tested:** `#loader` must be the only element whose `.hidden` is overridden by
  a rule of equal-or-higher specificity, so a second silent override fails.
- The baseline is the migration queue, and the gate's `:strict` variant is the target state, exactly like
  `audit:attr-escaping` and `audit:font-contract`.

#### Files changed

| File | Change |
|---|---|
| `scripts/audit-hidden-display.mjs` + baseline + tests | the class half + the allowlist |
| `AGENTS.md` §8 | the `.hidden` sentence in the hidden-contract bullet |
| `package.json` | unchanged if the script is already wired; otherwise add it to `check:gates` |
| `docs/AUDIT_SEPT_2026.md` | D54 marked fixed |

#### Tests — and what makes them able to fail

- **Anti-no-op floor:** the sweep must fail when it finds **zero** class toggles in the tree, because a
  detector that stops matching is indistinguishable from a clean tree (the floor every other audit in this
  document carries).
- **Growth test:** add a synthetic `classList.add('hidden')` in a scratch copy → the gate reports that file.
- **Allowlist test:** a rule overriding `.hidden` on any element other than `#loader` fails, and removing
  the `#loader` rule also fails (the exception must stay real, not become dead text).

#### i18n keys

None.

#### Data, storage and migration

None.

#### Deployment

`npm run check:gates` locally; CI picks the gate up through `check:all`.

#### Rollback

Revert the script and the baseline; the `AGENTS.md` sentence can stay (it describes the status quo).

#### Non-goals

- Migrating the class system to the attribute (hundreds of sites; a separate, larger change).
- Re-litigating the loader's baseline override, which is documented and load-bearing for the fade.

#### Series

Independent; it is the meta-half of the group — it makes the loader's own exception legible instead of
folklore.

---

### 25.35 PR-SEP-35: Emit the legend, or delete it and pin the two copies

**Fixes** audit §11 **D55** (C6) · **low** · depends on — · series index: §17 · **spec: §25.35**.

#### Scope

The boot log's documented icon legend and its two hand-copied bodies.

#### Why

`src/utils/BootLog.mjs:20-31` documents eight stage icons (🚀 `[BOOT]`, 🗄️ `[DB]`, 💾 `[CACHE]`,
🛂 `[AUTH]`, ⚙️ `[CONFIG]`, 📦 `[STORAGE]`, 🖥️ `[CORE]`, 🔧 `[PLUGIN]`) and `:54` is
`const PREFIX = '🚀'`, prepended to every line regardless of stage (`:60`) — the legend cannot be produced,
and the sentence that says drift "would be spotted immediately because the icon would differ" cannot hold
when the icon is constant. The tokens callers actually pass are `BUILD` (29), `CONFIG` (12), `DB` (8),
`BOOT` (5), `CORE` (4), `STORAGE`/`CACHE`/`AUTH` (3 each), `SHUTDOWN`/`CSV` (2), `RPC`/`LEGACY` (1) — five
of which no legend row covers. The browser mirror is a hand-copied body (`src/views/index-shell.html:16-24`,
with the required `// console-seam` marker at `:21`) and nothing compares the two files.

#### Decided shape

- **Keep the constant prefix** (a grep-able line is what matters, and a per-stage icon buys nothing at the
  terminal), and **replace the icon legend with the stage-token vocabulary** the call sites actually use —
  the twelve tokens above, which is the information a reader needs.
- **Pin the mirror with a test, not a sentence:** a source-level parity test asserts the two bodies are
  identical after normalization (the `// console-seam` marker and the ESM export lines are the only
  permitted differences), and that both `PREFIX` literals are equal.
- The alternative (emit `ICONS[stage]`) is admissible and is the product's call; what is not admissible is
  a legend that documents output no code path produces.

#### Files changed

| File | Change |
|---|---|
| `src/utils/BootLog.mjs` | the legend block replaced by the token vocabulary |
| `src/views/index-shell.html:16-24` | comment aligned with the new legend text |
| `src/shell/shell.tests.js` (or `src/utils/BootLog.tests.js` if one exists) | the parity test |

#### Tests — and what makes them able to fail

- **Parity:** normalize both bodies (strip the marker, the export statements, whitespace) and assert
  equality. Mutation proof: changing `PREFIX` in one file fails.
- **Vocabulary:** every stage token found by grepping `bootLog('` / `__bootLog('` must appear in the legend
  block; a new token added anywhere fails until the legend names it. Anti-no-op floor: the test asserts it
  found ≥ 10 distinct tokens, so a broken grep fails instead of passing.
- **Legend truth:** the test asserts the legend contains no stage icon other than the `PREFIX` actually used
  — the D55 defect inverted into a guard.

#### i18n keys

None (developer console output).

#### Data, storage and migration

None.

#### Deployment

None.

#### Validation

`npm run lint` (both files are in its scope), `npm test` (shell suite).

#### Rollback

Revert; console output is unchanged either way.

#### Non-goals

- Migrating `__bootLog` consumers to `Logger.mjs` (AGENTS.md §4.5 sanctions this mirror explicitly).
- Adding a boot-log viewer to the UI.

#### Series

Last of the bootstrap group, and the smallest. It closes the section by making its own tooling honest.

### 25.36 PR-SEP-36: One write queue, one owner, one pending count

**Fixes** audit §12 **D56, D57** (C5, C4, C3) · **high** · depends on — · series index: §17 · **spec: §25.36**.

#### Scope

The two mutation queues become one, the survivor's store is wiped at the account boundary, and the footer's
pending figure starts describing the queue that holds the user's work.

#### Why

`js/offline-outbox.mjs` (IDB `tripdialed.outbox` + LS `td_outbox`, idempotency keys, pending-replacement
LWW, boot flush at `:408-411`, Background Sync, `clear()` from the logout path at
`ModalsController.html:3198`) and `src/services/OfflineQueueService.mjs` (raw
`localStorage['offline_mutations_v1']`, no idempotency, no boot flush, an item **dropped silently after
three failed attempts** at `:123-131`) both implement "queue a mutation for later", and the second one's
store is outside every boundary sweep: it is not in `USER_OWNED_KEYS`
(`js/trip-dialed-storage.mjs:62-120`), not in `LOGIN_RESET_OWNED_KEYS` (`src/auth/Login.html:1622-1672`),
and `resetOwned()` removes only `tripdialed.storage.*` plus the listed keys (`:278-300`) — so
`clearQueue()` (`:89-92`) has no caller and the key survives sign-out. Its handlers are registered by the
gear surfaces on mount (`GearClosetPanel.mjs:4261-4262`, `GearOptimizerPanel.mjs:7314-7315`) and flush on
any online transition (`:149-160`), so the next account replays the previous one's `gear_item_delete` /
`gear_item_edit` payloads by name. The footer shows the split: pending from `OfflineQueueService`
(`ChromeMounts.mjs:2060-2066`), failed from `OfflineOutbox` (`:2188-2192`) — a queued `trip.save` therefore
reads "Up to date".

#### Decided shape

- **The outbox is the survivor**, because its durability (IDB, survives tab close) and its idempotency are
  the two properties the other lacks. The gear family's mutations become kinds on it: `gear.delete` →
  `deleteGearItemServer`, `gear.edit` → `editGearItemServer`, registered in `KIND_METHODS`
  (`offline-outbox.mjs:43-46`). Post-success behaviour the panels own today (a re-read, a "queued" notice)
  moves to a `PluginEventBus('offline-outbox','flushed')` subscription, which already exists (`:341-352`).
- **A one-time drain, not a silent drop.** On boot, if `offline_mutations_v1` exists, its items are
  migrated into the outbox (idempotency key derived from the item's own `id`, so the migration is
  replay-safe) and the key is removed **only after** the enqueue resolves. A migration failure keeps the
  key — the repo's rule is that queued user work is never discarded.
- **The key joins both boundary lists anyway**, because devices that never run the migration still hold it:
  `offline_mutations_v1` is added to `USER_OWNED_KEYS` and to `LOGIN_RESET_OWNED_KEYS`. Belt and braces is
  correct here and cheap.
- **The module goes.** `src/services/OfflineQueueService.mjs` and its shell include
  (`src/views/index-shell.html:312-319`) are deleted once the four call sites
  (`GearClosetPanel.mjs:2725/2734/3594/3600`, `GearOptimizerPanel.mjs:5382/5397`) and the two handler
  registrations move.
- **The footer counts the outbox.** One number, from `OfflineOutbox.pending()`, plus the failed count it
  already reads from the same store (so "N pending" and "N failed" describe one queue).

#### Files changed

| File | Change |
|---|---|
| `js/offline-outbox.mjs` | the two gear kinds + the boot drain |
| `src/panels/GearClosetPanel.mjs`, `src/panels/GearOptimizerPanel.mjs` | enqueue/handler call sites move to the outbox |
| `src/shell/chrome/ChromeMounts.mjs` | one pending source |
| `js/trip-dialed-storage.mjs`, `src/auth/Login.html` | the key joins both boundary lists |
| `src/services/OfflineQueueService.mjs` + its test + the shell include | deleted |
| `docs/AUDIT_SEPT_2026.md` | §12 D56/D57 marked fixed |

#### Tests — and what makes them able to fail

- **Boundary:** enqueue through the new kinds with IDB unavailable (the LS fallback path), run the logout
  sweep, assert both stores are empty — the local-fallback key, all namespaced keys, and the IDB copy when
  it is available. Mutation proof: removing `offline_mutations_v1` from either list fails it.
- **Drain:** pre-populate `offline_mutations_v1` with two items, boot, assert both are in the outbox with
  derived keys, the old key is gone, and a second boot is a no-op. Anti-no-op floor: the first assertion is
  that the fixture actually wrote the key.
- **Replay truth:** with the outbox stubbed online, a queued gear delete replays once through
  `deleteGearItemServer` and the item leaves the queue; with it failing, the item stays pending and the
  count stays 1 (so the drop-after-three behaviour cannot return unnoticed).
- **Footer:** a queued `trip.save` makes the pending figure 1. **Fails today**, which is the point.

#### i18n keys

None new. The gear notices (`panel.gearCloset.offline.saveQueued`, `…deleteQueued`, `…reverted`) already
exist and keep their wording; only their trigger moves.

#### Data, storage and migration

| Item | Before | After |
|---|---|---|
| `offline_mutations_v1` (flat LS) | written by the gear family, never wiped | migrated once into the outbox, then removed; also listed in both boundary sweeps |
| `td_outbox` (namespaced) / `tripdialed.outbox` (IDB) | trip + mission kinds | + `gear.delete`, `gear.edit` |

Rollback: the old module can be restored and the key still resolves, because the migration only removes it
after a successful enqueue.

#### Deployment

No config change. The migration runs on the first boot after deploy; a device with an empty key is
unaffected. Nothing is dropped if the outbox is unavailable (private mode → the LS fallback path, which the
drain also covers).

#### Validation

`npm test`, `node src/panels/panel-content.tests.js`, `node js/offline-outbox.tests.js`,
`npm run audit:localstorage-namespace` (the violator count should drop), `npm run lint`.

#### Rollback

Revert the six files; the deleted module and include come back, and D56's gap returns with them.

#### Non-goals

- Moving the trip/mission kinds' semantics (that is PR-SEP-5's territory).
- Adding a queue for any other mutation family. The kind registry is not a parking lot; a new kind needs the
  same argument this one had.

#### Series

First of the offline group. PR-SEP-37 and PR-SEP-41 both touch stores this PR consolidates, so it lands
before them.

---

### 25.37 PR-SEP-37: Each reset says what it clears, and the factory reset checks its own answer

**Fixes** audit §12 **D58** (C6, C4) · **medium** · depends on PR-SEP-36 (it adds the store one of them leaves) · series index: §17 · **spec: §25.37**.

#### Scope

The three destructive controls get one table of scopes, copy generated from that table, an awaited server
answer, and a path that actually reclaims the tile cache.

#### Why

| Control | Where | Clears today | Leaves today |
|---|---|---|---|
| "Clear Local Cache" (dev) | `PreferencesPanel.html:2787-2797` | localStorage, sessionStorage | every SW cache (shell/static/**tiles**), `tripdialed.outbox` |
| "Factory Reset" (dev) | `:2779-2785` → `globalClearCache` → `globalExecuteFullReset` (`SystemController.html:479-497`) | the above + `GearDataDB` + `POST /api/auth/reset` | every SW cache, `tripdialed.outbox` |
| "🧹 Clear Cache & Reload" | `GlobalCore.html:1237` → `globalHardReset` (`:444-477`) | everything | nothing |

The copy is inverted against the reach: the control named for the local cache clears the least, the confirm
that promises *"clear all local data, cache"* leaves the biggest cache on the device, and the one control
that reclaims it is the error overlay's. The factory reset's server half is fire-and-forget —
`fetch('/api/auth/reset', { method: 'POST' }).then(() => { location.href = '/login.html' })` checks no
status, and `fetch` resolves for 403/429/500, so a rejected reset is indistinguishable from a completed one.
(The route exists — `server/auth/auth.routes.mjs:400` — and the same-origin POST passes CSRF by
`server/csrf.js:18-28`'s documented origin rule; the defect is the unchecked response.)

#### Decided shape

- **One declaration, three scopes.** A `RESET_SCOPES` table names each control's reach in store terms
  (`local`, `session`, `appCache`, `outbox`, `idb[]`, `swCaches`, `swRegistrations`), the implementation
  iterates it, and the confirm copy is built from the same table's labels — so a scope cannot be added to
  the code without appearing in the dialog the user reads. Two entries stay distinct on purpose: the local
  cache clear is the light one (preferences survive), the factory reset is the heavy one.
- **The tile cache is in a scope.** The local-cache clear and the factory reset both include `swCaches`, and
  the confirm text says so ("including downloaded maps"). Today no control below `globalHardReset` can
  reclaim that storage, and it is the largest thing the offline feature puts on a device (D63).
- **The server answer is awaited and branched.** `res.ok` → redirect; otherwise a toast naming the failure
  and **no redirect** (the local wipe already happened, so the app stays local and says so). A `204`/`404`
  mismatch is not silently a success.
- **The confirm copy is one key per scope**, not a prose sentence per control, so the two locales stay in
  step with the table.

#### Files changed

| File | Change |
|---|---|
| `src/controllers/SystemController.html` | `RESET_SCOPES` + one `globalClearOfflineStores(scope)` seam used by all three controls |
| `src/components/PreferencesPanel.html` | the two dev actions call the seam; confirm copy from the table |
| `src/utils/GlobalCore.html` | the overlay's button calls the same seam with the full scope |
| `js/i18n-dict.mjs` | one key per scope item (EN + ES) |
| `src/shell/shell.tests.js` (or a new `SystemController` suite) | the scope tests below |

#### Tests — and what makes them able to fail

- **Per-scope, with fake globals:** assert the exact API calls each scope makes (`localStorage.clear`,
  `sessionStorage.clear`, `caches.delete`, `serviceWorker.getRegistrations().unregister`, the IDB deletes)
  and, for the light scope, that preferences (`td_locale`, theme keys) are untouched.
- **The tile cache is cleared:** the local-cache scope must call `caches.delete(<tile cache>)` by the name
  `TILE_CACHE` exports. Mutation proof: dropping `swCaches` from that scope fails.
- **The server half:** a stubbed `fetch` returning 403 must toast and **not** navigate; a 200 navigates.
  Both assertions are needed, so "always navigate" and "never navigate" each fail.
- **Copy/implementation parity:** a source-level test extracts `RESET_SCOPES`' keys and asserts every one
  has an EN and an ES string, and that the dialog body for each control names its scope's items. A new scope
  without copy fails.

#### i18n keys

| Key | EN | ES |
|---|---|---|
| `preferences.reset.scope.local` | Local storage | Almacenamiento local |
| `preferences.reset.scope.session` | Session data | Datos de sesión |
| `preferences.reset.scope.cache` | API cache | Caché de la API |
| `preferences.reset.scope.outbox` | Unsynced changes | Cambios sin sincronizar |
| `preferences.reset.scope.maps` | Downloaded maps and app files | Mapas descargados y archivos de la app |
| `preferences.reset.scope.idb` | Local databases | Bases de datos locales |
| `preferences.dev.confirmCacheBody` | This clears local storage, the API cache, unsynced changes and downloaded maps on this device. Your account and preferences are kept. | Esto borra el almacenamiento local, la caché de la API, los cambios sin sincronizar y los mapas descargados en este dispositivo. Tu cuenta y tus preferencias se conservan. |

`preferences.dev.confirmFactoryBody` is rewritten from the same items rather than keeping its "clear all
local data, cache" sentence.

#### Data, storage and migration

The light scope stops being a bare `localStorage.clear()` and becomes the declared list, which **preserves**
preferences (`td_locale`, theme, units) the way `resetOwned()` already does — a behaviour change worth
stating: a dev who used it to clear a stale locale now has a control that deliberately does not.

#### Deployment

None.

#### Validation

`npm test`, `npm run audit:console`, `npm run audit:uikit` (two dialogs' copy), and a manual pass through
each of the three controls on a dev build with one saved route downloaded.

#### Rollback

Revert; the controls' old bodies are one function each.

#### Non-goals

- Unifying the three controls into one (they are three intents; the defect is that nothing declared the
  difference).
- Auditing the account-deletion surface behind `/api/auth/reset` (that is the server half's own stage).

#### Series

After PR-SEP-36, whose new store the local scope must clear.

---

### 25.38 PR-SEP-38: The offline-support setting governs what is stored, not only what is served

**Fixes** audit §12 **D59** (C4, C6) · **medium** · depends on — · series index: §17 · **spec: §25.38**.

#### Scope

`network.offlineSupport` becomes true in both directions: off means nothing is cached, and the surfaces that
already read the gate keep working.

#### Why

`js/offline-support-gate.mjs` reads `NetworkMonitor.getMode().allowOfflineSupport` and is consulted in **17
places** across the offline surfaces (`OfflineMapAction.mjs:543/727/1046`, `js/offline-outbox.mjs:303`,
`js/cached-rpc.mjs:299`, `js/api.service.mjs:262`, `js/views/trip-designer/map.mjs:315/473/657/1551`,
`js/views/trip-designer/offline.mjs:324/465`, `MapPanel.mjs:1818`, `SavedRoutesPanel.mjs:1182`) — all of them
consumers of what was cached. Nothing consults it where caching happens: registration is unconditional
(`src/views/index-shell.html:1829-1835`) and the worker cannot see the setting (`grep` for
`isOfflineSupportAllowed|allowOfflineSupport` in `src/sw.js` + `js/offline-cache.mjs`: zero hits). The
setting's copy is explicit about what the user is choosing: *"Allow the app to cache maps and work offline.
When off, the app requires an internet connection"* (`js/i18n-dict.mjs:2532`, ES `:8420`).

#### Decided shape

- **Registration is gated and reversible.** `globalSyncOfflineWorkerRegistration()` (one seam, in the module
  that already owns the gate so classic and module consumers can both call it) registers the worker when
  allowed, and on a flip to `false` unregisters every registration and deletes every `td-` cache — the
  toast for that action already exists (`network.offlineSupport.toastDisabled`). A flip back registers
  again; the worker's install then re-precaches what it needs (`src/sw.js:160-184`).
- **The flip is observed where the mode is written** (`PreferencesPanel.html:3340-3341`,
  `NetworkConfigPanel.mjs:118-122`), not by polling.
- **The decision the product must still make is stated, not assumed:** if the served-cached-data behaviour
  is meant to stay available while storage is off, the honest change is to relabel the setting as *"Use
  offline data"* and keep caching. The recommended reading is the one the copy already promises (off = no
  caching), because a privacy-minded toggle that keeps writing megabytes of tiles is worse than no toggle.
- **The gate stays the single read.** No surface gains its own check; the worker gains one through the
  message below.

#### Files changed

| File | Change |
|---|---|
| `src/utils/offline-support-gate.mjs` | `globalSyncOfflineWorkerRegistration()` + the registration policy |
| `src/views/index-shell.html` | the inline registration block calls the seam (and stays the fallback when it is absent) |
| `src/components/PreferencesPanel.html`, `src/panels/NetworkConfigPanel.mjs` | call the seam after `setMode` |
| `src/shell/shell.tests.js` | the fake-navigator suite below |
| `docs/AUDIT_SEPT_2026.md` | D59 marked fixed |

#### Tests — and what makes them able to fail

- **Flip off:** with fake `navigator.serviceWorker` (a registration list) and a fake `caches.keys()`
  returning `['td-shell-…','td-tiles-…','unrelated']`, flipping the mode off unregisters the worker, deletes
  both `td-` caches, deletes nothing else, and toasts once.
- **Flip on:** registers exactly once and does not touch the caches.
- **No-op:** setting the mode to its current value registers nothing (idempotence).
- **Anti-no-op floor:** the fixture asserts the registration list is non-empty *before* the flip, so a
  suite that silently ran against an empty stub fails rather than passes.

#### i18n keys

`network.offlineSupport.toastDisabled` exists. If the product chooses the relabel instead, the change is
`network.offlineSupport.title`/`desc` (EN + ES) and this PR's registration half is dropped — the spec
states both so the choice is one line of work either way.

#### Data, storage and migration

Turning the setting off deletes `td-shell-*`, `td-static-*` and `td-tiles-*` caches, i.e. **a user's
downloaded map areas**. That is the point, and it is why the toast names it; the confirm for the toggle
(if any) must say "downloaded maps will be removed". No key changes.

#### Deployment

None.

#### Validation

`npm test` (shell), `npm run audit:uikit` (the toggle's copy), and a manual dev pass: download a route,
turn the setting off, confirm the tile cache is gone in DevTools → Application → Cache Storage.

#### Rollback

Revert; the registration block's old unconditional form is one branch.

#### Non-goals

- Changing what the gate means for readers (cached reads, the outbox flush, the tile warm) — they already
  behave correctly.
- A per-account version of the setting (it is a device preference, like night mode).

#### Series

Independent. §25.41's browser proof should assert this pairing once it lands.

---

### 25.39 PR-SEP-39: One offline gate, one reachability probe, and the wall stays retired

**Fixes** audit §12 **D60** (C4, C5, C6) · **medium** · depends on PR-SEP-38 (both touch the mode's consumers) · series index: §17 · **spec: §25.39**.

#### Scope

The offline UI becomes one surface with one probe, and the retirement the shell already documents becomes
true in code.

#### Why

`src/views/index-shell.html:677-679` records it: *"The old blocking offline modal was removed (offline-app
proposal §0.4: the gate must be a mode, not a wall)."* Ninety lines later the shell includes the module
(`:1551`, beside `OfflineGate.mjs` at `:1550`), `OfflineGate.mjs:187-190` and `:222-225` show it whenever
`allowOfflineSupport === false`, `NetworkConfigPanel.mjs:127-133` calls it directly, and
`src/shell/TripDialedBridge.mjs:116-128` publishes its `show`/`hide` pair as a documented bridge. The probe
is duplicated with it: "hide → re-check the monitor → `fetch('/api/health/live')`, 5 s timeout → toast" is
verbatim in `OfflineGate.mjs:136-179` and `OfflineBlockedModal.mjs:87-121` — and the copies have already
diverged (the modal's retry has no epoch guard and no dismissal to re-arm), while
`js/api-endpoint-policy.mjs:184-198` declares that probe once for both.

#### Decided shape

- **The banner is the offline UI.** `OfflineBlockedModal.mjs`, its shell include
  (`index-shell.html:1551`), the two bridge entries and the `NetworkConfigPanel` call are deleted; the
  *mode* survives as a banner state, because "offline support is off" is information the user needs. New
  copy for that state (`shell.offline.disabledMsg`) names the setting and where to change it, and the
  banner's Retry already probes honestly (`OfflineGate.mjs:136-179`).
- **The probe is extracted once**, `probeServerReachable(timeoutMs = 5000)`, in the module that owns the
  gate, with the endpoint declared in `api-endpoint-policy` (it already is) and the timeout as its only
  parameter. Both the banner and any future surface call it; the 5 s constant stops being a copy.
- **The bridge's retirement is recorded where the bridge lives** (`TripDialedBridge.mjs`), so the next
  reader of that file learns why the entry vanished instead of re-adding it.
- If the product prefers to keep the modal, the alternative is stated and its cost measured: update the
  shell's comment and keep two probes — rejected, because §0.4's decision was explicit and the duplicated
  block has already drifted.

#### Files changed

| File | Change |
|---|---|
| `src/shell/chrome/OfflineBlockedModal.mjs` + its test | deleted |
| `src/views/index-shell.html` | include removed; the comment now matches |
| `src/shell/TripDialedBridge.mjs` | the two entries removed, with a note |
| `src/panels/NetworkConfigPanel.mjs` | the call removed; the toggle stays |
| `src/shell/chrome/OfflineGate.mjs` | one probe call; the disabled-state copy |
| `js/i18n-dict.mjs` | `shell.offline.disabledMsg` (EN + ES) |
| `docs/AUDIT_SEPT_2026.md` | D60 marked fixed |

#### Tests — and what makes them able to fail

- **Source census:** `fetch('/api/health/live'` appears exactly **once** in non-test `src/` (it appears twice
  today) and `OfflineBlockedModal` appears nowhere outside the audit. Mutation proof: restoring the include
  fails the second assertion.
- **Probe behaviour** (unit, fake fetch): resolves true on 200, false on a rejection, false after the
  timeout fires, and settles once (the guard). A probe that never times out fails.
- **Disabled state:** with the mode off and the monitor offline, the banner renders the disabled copy and
  the Retry still probes; with the mode on, the ordinary copy. Both assertions, so a banner that always
  shows one string fails.
- **Anti-no-op floor:** the census asserts it found the endpoint at all, so a broken regex fails.

#### i18n keys

| Key | EN | ES |
|---|---|---|
| `shell.offline.disabledMsg` | Offline support is turned off in Network settings, so the app needs a connection. | El soporte sin conexión está desactivado en los ajustes de Red, así que la app necesita conexión. |

#### Data, storage and migration

None. The banner element and its dismiss latch are unchanged.

#### Deployment

None.

#### Validation

`npm test`, `npm run audit:uikit`, `npm run audit:window-namespace` (the bridge is a recorded surface; its
entry list must shrink with the deletion), `npm run audit:roadmap-status`.

#### Rollback

Revert; the modal file and its include return.

#### Non-goals

- A richer offline UI (a status page, a queue viewer). §25.36's single count is the surface for queued work.
- Changing `api-endpoint-policy`'s entry for the probe (it is already correct).

#### Series

After PR-SEP-38: both change what happens when `allowOfflineSupport` is false, and one of them should own
that state's presentation.

---

### 25.40 PR-SEP-40: The blocked state gets an exit, a focus trap and a scroll lock it does not steal

**Fixes** audit §12 **D61** (C11, C4) — **lands only if §25.39 keeps a modal-shaped offline surface**; if that PR retires the modal, this one is closed as subsumed and the two lock rules below move with it. · **medium** · depends on PR-SEP-39 · series index: §17 · **spec: §25.40**.

#### Scope

Whichever element carries the blocked state, it must be escapable, focus-correct, and must not take a lock
it does not own.

#### Why

`OfflineBlockedModal.mjs:132-146` (`_obmShow`) sets `document.body.style.overflow = 'hidden'` and focuses
Retry; `_obmHide` (`:123-129`) restores `''`. Escape is captured and *retries* (`:74-80`); there is no focus
trap, no `aria-describedby`, and no exit but the connection returning. The banner it would replace has the
affordances the modal lacks: `role="status"`, `aria-live="polite"`, a labelled dismiss button, and a dismiss
latch that survives until the next offline period (`OfflineGate.mjs:80-124`).

#### Decided shape

- **An exit exists and it is the real one:** a secondary action that opens Network settings (where the
  setting that caused the wall lives) beside Retry. Retrying is not an exit when the cause is a preference.
- **Escape dismisses.** Escape must never be the "try again" key on a surface the user cannot leave.
- **Focus is trapped** among the surface's focusables while it is up and **restored** to the element that
  had focus when it opened, matching `AGENTS.md` §5.2's dialog rules and the shared modal subsystem's own
  contract (`js/shared-modal/core.mjs`).
- **The scroll lock is owned, not assumed:** capture the previous inline value and restore *it*, or route
  through the shell's existing lock helper. Setting `''` unconditionally is the second-owner defect — a
  panel that locked scroll first has its lock silently dropped when this surface hides.

#### Files changed

| File | Change |
|---|---|
| the offline surface's module | the secondary action, Escape, trap, restore, lock discipline |
| `js/i18n-dict.mjs` | the secondary action's label (EN + ES) |
| its test suite | the four assertions below |
| `docs/AUDIT_SEPT_2026.md` | D61 marked fixed (or closed as subsumed) |

#### Tests — and what makes them able to fail

- **Escape dismisses:** dispatch Escape → hidden, focus back on the opener.
- **Trap:** Tab from the last focusable wraps to the first, Shift+Tab the reverse (the test asserts the
  ordered focusables it found, so a surface with one focusable fails rather than trivially passing).
- **Lock restore:** set `document.body.style.overflow = 'hidden'` from a fake "panel" *before* showing,
  hide the surface, assert the value is `hidden` — **fails today** (the modal writes `''`), and passes with
  either a capture-and-restore or the shared helper.
- **Anti-no-op floor:** the trap test asserts ≥ 2 focusables exist, so a modal that lost its buttons cannot
  make the trap vacuous.

#### i18n keys

| Key | EN | ES |
|---|---|---|
| `network.offlineSupport.blocked.openSettings` | Open Network settings | Abrir ajustes de Red |

#### Data, storage and migration

None.

#### Deployment

None.

#### Validation

`npm test`, `npm run audit:uikit`, and a keyboard-only pass.

#### Rollback

Revert; the previous show/hide pair is one function each.

#### Non-goals

- Redesigning the offline surface's visuals.
- Blocking anything that is *not* blocked today: the wall's existence is §25.39's decision, not this PR's.

#### Series

Follows PR-SEP-39's decision; either it edits the modal or it closes.

---

### 25.41 PR-SEP-41: The offline browser proofs become part of the e2e suite

**Fixes** audit §12 **D62** (C7, C8) · **low** · depends on PR-SEP-38 and PR-SEP-42 (it asserts their outcomes) · series index: §17 · **spec: §25.41**.

#### Scope

The two decisive scratch proofs become `e2e/` specs that run in the existing CI job, and the rest are
retired or folded.

#### Why

`.github/workflows/ci.yml:78-93` already installs Chromium and runs `npx playwright test`, and
`e2e/network.spec.mjs:22-44` already pins the offline RPC short-circuit in a real browser. Everything about
the *worker* and the *caches* is scratch instead: `.freebuff/shell-modules-offline.cjs` runs the real
`src/sw.js` on two origins and asserts an offline reload boots with `window.MAP_CONFIG` present;
`.freebuff/offline-backdrop.cjs` measures the backdrop chain; `.freebuff/offline-readiness-e2e.cjs` uses
`e2e/harness.mjs` (so the harness is shared already); `offline-forecast.cjs`, `offline-map-diag.cjs`,
`td-offline-toggle.cjs`, `offline-bg-download.cjs` and `offline-app-audit.cjs` cover the rest. Playwright
(`^1.63.0`) and `@playwright/test` (`^1.62.1`) are both dev dependencies.

#### Decided shape

- **Promote two, fold one, retire the rest.** Promoted: (1) *offline boot* — production-like origin, install,
  offline reload, assert the app boots and `window.MAP_CONFIG`/`APP_CONSTANTS`/`CONFIG` exist; (2) *offline
  map* — warm one small route, cut the network, assert a tile is served from the cache and the download
  state reads cached. Folded into (1): the dev-origin half (nothing precached, no `/src/` URL in a cache)
  becomes a second test in the same spec. Retired: the diagnostics scripts, whose findings are now
  assertions or recorded in §20.
- **The spec names what it proves**, in the suite's own convention, so a future reader can tell a regression
  from a fixture change.
- **CI keeps one job.** No new workflow; the specs join `e2e/`.

#### Files changed

| File | Change |
|---|---|
| `e2e/offline-boot.spec.mjs` (new) | the two boot tests + the dev half |
| `e2e/offline-map.spec.mjs` (new) | the warm/serve test |
| `e2e/harness.mjs` | whatever the two specs need (it already serves the built app) |
| `.freebuff/*.cjs` (the eight) | retired; the two that remain informative are deleted with a note in §20 |
| `docs/AUDIT_SEPT_2026.md` | D62 marked fixed |

#### Tests — and what makes them able to fail

- **Anti-no-op floor is the point of this PR:** each spec asserts its *precondition* first (the cache is
  empty before the install; the route is uncached before the warm), so a run where the worker never
  registered fails loudly instead of passing on an unexercised cache.
- **Mutation proof:** with `public/sw.js` renamed, the boot spec must fail; with the tile cache deleted
  between warm and offline read, the map spec must fail. Both are one-line mutations and both are recorded
  in the spec's comment.
- **Determinism:** the specs set their own offline state (`context.setOffline(true)`) rather than relying on
  the harness's timing, and assert the worker's controller before proceeding.

#### i18n keys

None.

#### Data, storage and migration

None.

#### Deployment

CI-only. `npm run test:e2e:install` is already the documented prerequisite.

#### Validation

`npx playwright test e2e/offline-boot.spec.mjs e2e/offline-map.spec.mjs` locally, then the full
`npm run test:e2e`.

#### Rollback

Delete the two specs; the scratch scripts remain until they are retired in the same PR, so the rollback is
"restore them".

#### Non-goals

- Browser-testing every offline surface (the readiness card, the chips, the modal). The two promoted specs
  cover the failure modes that a unit test structurally cannot.
- Making the e2e suite a gate in `check:all` (it needs a browser and a build; it stays its own CI job).

#### Series

Last of the offline group, and the only one whose deliverable is confidence rather than behaviour.

---

### 25.42 PR-SEP-42: The tile cache gets a budget, an eviction rule and an honest size

**Fixes** audit §12 **D63** (C2, C4) · **medium** · depends on PR-SEP-37 (the resets that reclaim it) · series index: §17 · **spec: §25.42**.

#### Scope

The tile cache stops being unbounded, eviction protects what the user explicitly downloaded, and the number
the product shows is the size of the cache rather than the size of one warm.

#### Why

The worker stores every verified tile it sees and never trims (`src/sw.js:306-360`), and the only deletions
are per-area (`tile-cache.mjs:625-660`, `deleteTilesForBbox`/`clearRouteCache`, reached from the download
control). There is no total-size read, no cap and no LRU pass. The number a user sees prices one warm:
`OfflineMapAction` reports `~7.4 MB`, or `~60% · ~35 MB` when `maxTiles` (default 2000,
`tile-cache.mjs:394`) stores part of the area, from `countTilesForBbox` × `AVG_TILE_BYTES`; the designer's
card prices the same way (`js/offline-readiness.mjs:51-55`, `AREA_TOO_LARGE_BYTES = 200 MB`). Writes that
exceed quota are deliberately swallowed (`sw.js:287-297`), so the first symptom of an overfull cache is
silent loss of the tiles the user asked for.

#### Decided shape

- **A budget with a declared number** (`TILE_BUDGET_BYTES`, default 200 MB — the same order as the refusal
  threshold the readiness card already states, so the product has one size language instead of two).
- **Eviction runs where tiles are added**, not on a timer: after a warm completes and after the worker's
  own background fills reach a watermark, the oldest entries beyond the budget are deleted. The Cache API
  does not expose metadata, so age comes from the cached `Response`'s `Date` header with insertion order as
  the fallback (`cache.keys()`), and the rule is written down because it is an approximation.
- **Protection is explicit.** Tiles inside a saved route's cached window (`td_saved_routes[].mapCachedAt`
  plus that route's `mapCacheZoomMin`/`mapCacheZoomMax`) are never evicted; the pass computes its
  protection set from the same read the badges use. A device whose *saved* areas alone exceed the budget
  reports that instead of silently evicting a download.
- **The honest size is measured, not estimated:** `navigator.storage.estimate()` where available, plus a
  count of the tile cache's entries × the measured average (`AVG_TILE_BYTES` becomes a measurement with a
  fallback), surfaced in the download control and the designer's readiness card as "Downloaded maps on this
  device: N MB" beside today's per-area estimate. The two numbers answer different questions and both are
  now labelled.
- **The quota failure stops being silent:** a `putQuietly` rejection increments a counter the page can read
  through the existing `window.OfflineCache` bridge, and the download control toasts once when a warm
  finishes with a partial store because of quota (the `capped` flag already carries the other cause).

#### Files changed

| File | Change |
|---|---|
| `js/components/map-leaflet/tile-cache.mjs` | `tileCacheBytes()`, `enforceTileBudget()`, the protection set |
| `src/sw.js` | the watermark trigger after background fills; the quota counter |
| `js/offline-cache.mjs` | `TILE_BUDGET_BYTES`, the counter's bridge export |
| `src/components/OfflineMapAction.mjs`, `js/offline-readiness.mjs` | the measured size label |
| `js/i18n-dict.mjs` | the label keys (EN + ES) |
| tests | the four groups below |

#### Tests — and what makes them able to fail

- **Budget:** given entries totalling 3× the budget, the pass removes the oldest until the total is under it,
  and never removes a protected URL. Mutation proof: dropping the protection read fails the second half.
- **Anti-no-op floor:** the trim test asserts it removed **something** and that the fixture's total actually
  exceeded the budget, so a pass that matches nothing fails.
- **Nothing to do:** under budget → zero deletions (so a pass that always deletes the whole cache fails).
- **Honest size:** with `navigator.storage.estimate` stubbed, the label equals the estimate; without it, the
  label equals entries × the measured average; with neither, the control hides the row instead of printing a
  guess. Three assertions, because each one alone can pass with a wrong implementation.
- **Quota:** a `cache.put` that rejects makes the counter visible and produces one toast at the end of the
  warm, not one per tile.

#### i18n keys

| Key | EN | ES |
|---|---|---|
| `offline.maps.deviceSize` | Downloaded maps on this device: {size} | Mapas descargados en este dispositivo: {size} |
| `offline.maps.budgetNote` | Maps you have not saved are removed automatically when this reaches {budget}. | Los mapas que no has guardado se eliminan automáticamente al llegar a {budget}. |
| `offline.maps.quotaWarning` | Not enough storage for the whole area. | No hay suficiente espacio para toda la zona. |

#### Data, storage and migration

No new key. Eviction deletes Cache-API entries only; the routes' own metadata (`mapCachedAt`,
`mapCacheZoomMin/Max`) is untouched, and because the badge is a measured read (`isRouteCached`) a route whose
tiles were evicted correctly reports *missing* on the next read — which is the honest outcome and the reason
the protection set exists.

#### Deployment

None. The budget is a constant, not a config value, so it cannot drift between environments.

#### Validation

`npm test`, `node js/components/map-leaflet/tile-cache.tests.js`, `npm run audit:map-overlay-ownership`,
and a dev pass: download a route, browse elsewhere until the budget note appears, confirm the route's badge
still reads cached and an unsaved area was trimmed.

#### Rollback

Revert; the pass is additive and the budget constant's absence restores today's unbounded behaviour.

#### Non-goals

- A user-facing budget setting (the note states the rule; a setting is a product decision).
- Evicting the shell/static caches (they are small and boot-critical).
- Compressing or re-encoding tiles.

#### Series

After PR-SEP-37 and PR-SEP-41: the first gives the user a way to reclaim storage, the second proves the cache
still serves offline after a trim.

### 25.43 PR-SEP-43: The route window is the fit window, and a capped warm is a success

**Fixes** audit §13 **D64** (C3, C2, C4) · **high** · depends on PR-SEP-42 · series index: §17 · **spec: §25.43**.

#### Scope

One function decides the zoom window a route's offline copy is priced, warmed, read and deleted at, and it is
the adaptive band the trip-area path already uses. A warm that stores a bounded share of a large window stops
being reported as a failure.

#### Why

Every route-level read and write runs at the record's persisted window, defaulting to the controller's
`MIN_ZOOM`/`MAX_ZOOM` = 12/16 (`src/components/OfflineMapAction.mjs:46-48`), while the designer's area path
uses `fitZoomWindow(bbox)` (`js/views/trip-designer/map.mjs:327`, `js/offline-readiness.mjs:144-183`).
Measured against real bboxes, the fixed band exceeds one warm for everything past a city walk and reaches
millions of tile URLs for a multi-day drive:

| trip | tiles at 12–16 | capped store | reported coverage |
|---|---|---|---|
| 45 km hike | 37,935 | 2,000 | 5% |
| 200 km ride | 134,988 | 2,000 | 1% |
| 300 km drive | 1,282,290 | 2,000 | **0%** |
| 600 km road trip | 4,848,888 | 2,000 | **0%** |

`checkCacheCoverage` totals the whole window (`js/components/map-leaflet/tile-cache.mjs:302`, ratio 0.95 at
`:295`), `warmTilesForBbox` stores at most `maxTiles` of the missing set (`:458`, `:394`), and the result's
share is `Math.round(stored / total * 100)` over that whole window (`:571-573`). The controller fails any warm
whose share rounds to 0 (`src/components/OfflineMapAction.mjs:702-707`), which is every window above ~400,000
URLs. Because `fail()` keeps `outcome.ok` false, no download marker is written
(`src/panels/SavedRoutesPanel.mjs:561-570`), so the control stays on `⬇️ Download map` while the device holds
the ~35 MB it just stored — and each retry stores 2000 further tiles.

#### Decided shape

- **`routeCacheWindow(bbox, record)` lives beside the tile seam** (`js/offline-readiness.mjs`, next to
  `fitZoomWindow`), returns `{ tileId, minZoom, maxZoom, maxTiles, fitZoom }`, and is the ONLY source of a
  window for a route: the badge reads (`SavedRoutesPanel`, the designer's `tdRefreshRouteCacheBadges`), the
  three download consumers and the delete all call it. A record that already carries a persisted window keeps
  it, so existing downloads stay readable.
- **The default is the fit window, not 12–16.** `FIT_MIN_ZOOM`/`FIT_MAX_ZOOM` stay the outer bounds; the
  literal `|| 12` / `|| 16` sites (`src/panels/SavedRoutesPanel.mjs:497-499`, `:548-550`,
  `src/panels/MapPanel.mjs:5437-5438`, `js/views/trip-designer/map.mjs:911-912`) are deleted.
- **Success is measured against the stored window.** `warmTilesForBbox` reports `planned` (the URLs it
  intended to store, i.e. `queue.length`) beside `total`, and `coverage` becomes
  `stored / (stored + stillMissing inside planned)`. The controller's failure clause becomes "nothing was
  stored" — `verified === 0` — and the capped case is a success withthe existing "Partial offline coverage" copy (`:716-720`), which already knows how to say it.
- **The fit window is bounded by the budget, not by the cap.** `FIT_TILE_BUDGET` (600 screen tiles,
  `js/offline-readiness.mjs:100`) is the window's own bound, so a route's warm is a whole window's worth of
  tiles rather than the first 2000 of millions; `maxTiles` stays as a safety net for a bbox the fit cannot
  shrink.
- **A migration pass reads one old record and one new one.** On first paint, a record with `mapCachedAt` and
  no `fitZoom` keeps its stored `mapCacheZoomMin/Max` for its badge (so today's downloads do not read
  "missing"), while a new download records the fit window plus `fitZoom`.

#### Files changed

| File | Change |
|---|---|
| `js/offline-readiness.mjs` | `routeCacheWindow(bbox, record)`; `FIT_TILE_BUDGET` documented as the route window's bound |
| `js/components/map-leaflet/tile-cache.mjs` | `planned` in the warm result; the stored-window coverage |
| `src/components/OfflineMapAction.mjs` | the window comes from the seam; the capped branch succeeds |
| `src/panels/SavedRoutesPanel.mjs`, `src/panels/MapPanel.mjs`, `js/views/trip-designer/map.mjs` | the literal defaults deleted, the seam used |
| tests | the five groups below |

#### Tests — and what makes them able to fail

- **The window is the fit window:** a 300 km bbox yields the seam's window (7–11), not 12–16, and a record
  that already carries a window yields its own. Mutation proof: restoring a `|| 12` default fails the first
  half.
- **A capped warm succeeds:** a warm whose `total` is 4,848,888, `verified` 2000 and `planned` 2000 reports
  `ok: true`, one "Partial offline coverage" toast and a written marker. This is the case that fails today's
  suite, which never uses a `total` above 2,400 (`src/components/OfflineMapAction.tests.js:284, 441, 574, 613`).
- **An empty store still fails:** `verified === 0` keeps the "could not be stored" copy and writes no marker
  (so the fix cannot pass by turning every failure into a success).
- **The badge agrees with the control:** after a capped warm at the fit window, `isRouteCached` at the same
  window reports `partial`, and the CTA's label is not `⬇️ Download map`.
- **One window per read:** the read-sharing key in `hydrateBadges` includes the window the seam returned, so
  two surfaces rendering the same route issue one `cache.match` pass (catches a control that keeps its own
  window).
- **Anti-no-op floor:** the fixture asserts the warm's `total` genuinely exceeded `maxTiles`, so a suite that
  stopped exercising the capped branch fails instead of passing vacuously.

#### i18n keys

No new copy: the capped branch reuses `panel.savedRoutes.cachePartial` ("Partial offline coverage"), and the
failure branch keeps `panel.savedRoutes.cacheRetryWaiting`.

#### Data, storage and migration

No new key. `td_saved_routes[]` gains `fitZoom` on new downloads; `mapCacheZoomMin/Max` keep their meaning and
are still written, so a record written before this PR reads exactly as it did. A record whose tiles were
stored at 12–16 keeps reporting against 12–16 until it is downloaded again. Reverting the PR leaves every
record readable.

#### Deployment

None. The window is derived, not configured.

#### Validation

`npm test`, `node js/components/map-leaflet/tile-cache.tests.js`,
`node src/components/OfflineMapAction.tests.js`, `node js/offline-readiness.tests.js`, and a live pass on a
300–600 km route: the CTA shows a share that is not `~0%`, the download finishes with "Partial offline
coverage", and the route's badge reads cached/partial afterwards on both surfaces.

#### Rollback

Revert. Records carrying `fitZoom` are still readable by the old code (it ignores the field and reads the
persisted `mapCacheZoomMin/Max`), so a rollback needs no data repair.

#### Non-goals

- Deleting the fixed 12–16 band as a concept: it stays the fallback for a bbox the fit cannot measure
  (`js/offline-readiness.mjs:150-156`).
- Changing `COVERAGE_FULL_RATIO` (0.95). The share is a *reporting* unit here; the cached/partial threshold is
  a separate decision and §12 D63's budget work is where a tile-count rule belongs.
- Making a capped warm store more than one warm's worth (that is §12 D63's `maxTiles`/budget question).

#### Series

First of the route-surface group and a prerequisite for PR-SEP-44 and PR-SEP-45: they make the consumers
agree on a window, and this PR makes that window the one that stores the area. Builds on PR-SEP-42's budget,
which is what keeps a fit window from filling a device.

### 25.44 PR-SEP-44: One contract for the three download consumers

**Fixes** audit §13 **D65** (C5, C4, C3) · **high** · depends on PR-SEP-43 · series index: §17 · **spec: §25.44**.

#### Scope

Every host of the shared download control declares the same three facts — the window it means, whether its
target may claim a stored copy, and what to write back when the job settles — and the control refuses to
mount a host that does not.

#### Why

`OfflineMapAction` offers the same control to three route hosts, and they differ in three ways that are all
user-visible (`src/components/OfflineMapAction.mjs:468-473`, `:609`, `:149-162`):

| consumer | window | marker gate | writes the record |
|---|---|---|---|
| Saved Routes list badges (`src/panels/SavedRoutesPanel.mjs:442-500`) | record `\|\| 12/16` | yes (`:504`) | — |
| Saved Routes detail CTA (`:526-585`) | record `\|\| 12/16` + 2000 | yes (`:557`) | yes (`:561-570`) |
| Map panel More→Download (`src/panels/MapPanel.mjs:5491-5535`) | record `\|\| 12/16` + 2000 | **no** | yes (`:5523-5525`) |
| designer route-bar control (`js/views/trip-designer/map.mjs:1558-1595`) | controller default | **no** | **no** |

So ordinary browsing makes the designer's bar say `💾 Cached` for a route Saved Routes hides, and a download
started in the designer is invisible to the two surfaces that own the record: the marker is never written, so
Saved Routes and the Map panel keep offering "Download map" while the designer's bar says it is done — and the
designer's own route-row badge (which does gate on the marker, `js/views/trip-designer/map.mjs:915`) stays
hidden beside it.

#### Decided shape

- **`optsFor` is required.** A controller created without it mounts hidden and logs one diagnostic
  (`diagOnce`, already in the module) naming the missing hook, instead of silently reading 12–16. A host with
  no opinion passes the seam's own window (PR-SEP-43) explicitly.
- **`hasDownloadMarker` defaults to "trust nothing" for a route target.** The module cannot know which
  targets are routes, so the rule is expressed as a required `targetKind: 'route' | 'area'` option: `'route'`
  requires `hasDownloadMarker` and fails closed without it; `'area'` (the designer's area control, which has no
  record of its own) keeps today's coverage-only read and says so in its call. The Map panel's More→Download
  and the designer's route bar both pass `'route'` and gain the gate.
- **`onSettled` is required for a `'route'` controller whose target is a saved route.** The designer's control
  gets the identity it needs to write it: `getTarget` returns `{ …waypoints, routeFeature, savedRouteId }`,
  resolved from the applied route's own record (the designer already resolves it — `js/views/trip-designer/map.mjs:26-27`
  reads the store, and `tdGetState()` carries the applied route), and its `onSettled` calls
  `window.SavedRoutesPanel.updateRouteCacheInfo(id, info)` — the same one writer the Map panel uses
  (`src/panels/MapPanel.mjs:5473-5489`). A target with no `savedRouteId` (an unsaved draft) records nothing
  and says so through the existing hint line.
- **One read per route, one statement per surface.** The designer's bar and chips read the same measurement the
  row badges do (they already share `hydrateBadges`), so a route cannot be `💾 Cached` on the bar and unbadged
  in the list; the chips keep their existing "the control states it, the chips only speak when it is hidden"
  rule (`js/views/trip-designer/map.mjs:1414-1421`).
- **The marker is dropped only by a real read.** `onStateChange`'s existing rule
  (`src/panels/SavedRoutesPanel.mjs:577`) is added to the Map panel and the designer, so a route whose tiles
  are gone stops claiming a copy everywhere, not just in the list.

#### Files changed

| File | Change |
|---|---|
| `src/components/OfflineMapAction.mjs` | `targetKind`, the required-hook diagnostics, the settled write-back contract |
| `js/views/trip-designer/map.mjs` | `optsFor` (the seam's window), `targetKind: 'route'`, `hasDownloadMarker`, `onSettled`, `savedRouteId` on the target |
| `src/panels/MapPanel.mjs` | `targetKind: 'route'`, the marker gate |
| `tests` | `src/components/OfflineMapAction.tests.js`, `js/views/trip-designer/map.tests.js`, `src/panels/MapPanel.tests.js`, `src/panels/SavedRoutesPanel.tests.js` |

#### Tests — and what makes them able to fail

- **No gate, no claim:** with `hasDownloadMarker` absent and `targetKind: 'route'`, a target whose tiles are
  in the shared cache reads `missing` and the control stays on `⬇️ Download map`. Mutation proof: removing the
  gate makes this assertion fail (it currently passes only because the host supplies the hook).
- **The designer writes the record:** a settled download with `savedRouteId: 'r1'` updates exactly that route's
  `mapCachedAt`/window/basemap through `updateRouteCacheInfo`, and a second read of the designer's badges shows
  the same state as Saved Routes' — two surfaces, one answer. Mutation proof: dropping the `onSettled` call
  fails it.
- **A draft writes nothing:** a target with no `savedRouteId` leaves `td_saved_routes` byte-identical (so the
  write-back cannot invent a record).
- **The window is the host's:** the controller asserts it was called with the seam's window, not the module
  default (catches a host that omits `optsFor`).
- **Missing hooks are loud:** a controller built without `optsFor` mounts hidden and produces one diagnostic —
  the anti-no-op floor, so a future host cannot quietly reintroduce this PR's defect.

#### i18n keys

No new user-facing copy. The hint line for a draft target reuses
`panel.savedRoutes.cacheDraftNotSaved` (new key, EN "Not saved to Routes — this download is not remembered.",
ES "No guardado en Rutas: esta descarga no se recordará.").

#### Data, storage and migration

No key changes. `mapCacheTileId`, `mapCacheZoomMin/Max` and `mapCachedAt` keep their shape; PR-SEP-43's
`fitZoom` rides alongside them. A route whose tiles were downloaded from the Map panel before this PR keeps its
marker and reads as cached.

#### Deployment

None.

#### Validation

`npm test`, `node src/components/OfflineMapAction.tests.js`, `node js/views/trip-designer/map.tests.js`,
`node src/panels/MapPanel.tests.js`, `node src/panels/SavedRoutesPanel.tests.js`, plus the browser proof in
PR-SEP-41's suite extended by one case: download from the designer, then assert the Saved Routes CTA and badge
report the same state.

#### Rollback

Revert. No stored shape changed; a record written by the new `onSettled` is identical to one written by the Map
panel today.

#### Non-goals

- Adding a fourth consumer or a new download surface.
- Making the designer's route bar delete a cached copy for a route it cannot identify (that identity is the
  `savedRouteId` this PR adds; the delete stays where the record lives).
- Merging the area control into the route control (PR-SEP-45 decides what the area path is for).

#### Series

Depends on PR-SEP-43 for the window it passes; PR-SEP-46 then makes the price and the delete agree with it.

### 25.45 PR-SEP-45: One window, one record and one basemap for a trip's map area

**Fixes** audit §13 **D66, D70** (C3, C4) · **medium** · depends on PR-SEP-43 · series index: §17 · **spec: §25.45**.

#### Scope

A trip's map area is measured, priced, warmed, probed and deleted at one window and one basemap, and the
manifest that records the download is read by the code that writes it.

#### Why

The designer's area path uses `fitZoomWindow` (`js/views/trip-designer/map.mjs:300-309`, `:327`;
`js/views/trip-designer/offline.mjs:398`, `:507`, `:604`) while every route-level read uses the record's
window, and the two stop overlapping entirely past ~300 km:

| trip | area path (fitted) | route path (12–16) | shared tiles |
|---|---|---|---|
| 45 km hike | 9–13, 771 tiles | 12–16, 37,935 | zoom 12–13 |
| 200 km ride | 8–12, 672 tiles | 12–16, 134,988 | zoom 12 |
| 300 km drive | 7–11, 1,476 tiles | 12–16, 1,282,290 | **none** |
| 600 km road trip | 6–10, 1,368 tiles | 12–16, 4,848,888 | **none** |

The designer shows the area card and the route rows on one screen and its own comment asserts they measure the
same area (`js/views/trip-designer/map.mjs:602-607`), so one of the two is always wrong: after a Saved Routes
download the card reads "Not cached" and offers a second download of the same trip at a different window.
`td_trip_area_cache` (`:212-228`), written by `tdCacheTripArea` (`:312-352`), has no reader at all —
`tdAreaCacheRead` (`:214-220`) has **zero callers** — and the area path never names a basemap: `estimateArea`,
`readMapArea` and `tdCacheTripArea` are called without `tileId` (`js/views/trip-designer/map.mjs:301`, `:328`,
`:757`; `js/views/trip-designer/offline.mjs:398`, `:507`, `:604`), landing on `opts.tileId || 'osm'`
(`js/offline-readiness.mjs:334-360`) while the route path honours the record's `mapCacheTileId`
(`src/panels/SavedRoutesPanel.mjs:495-499`).

#### Decided shape

- **The area path uses `routeCacheWindow` (PR-SEP-43) too.** The card, the notice, the price and the probe ask
  the seam for the window of the trip's area — including the applied route's record when there is one, so a
  planned trip and its route are one area rather than two.
- **The basemap comes from the map, not from a literal.** Every one of those six call sites passes
  `tileId: window.mapLeaflet.activeTileId()` (the seam exists — `js/components/map-leaflet/tile-cache.mjs:137`
  — and MapPanel already names the basemap for the same reason, `src/panels/MapPanel.mjs:5454` and
  `:5460`), so a user on a
  non-OSM basemap is priced, warmed and probed against the tiles their map will actually request.
- **`td_trip_area_cache` gets its reader.** The manifest is read by `tdRefreshCacheReadiness` to answer "was
  this area downloaded, at which window, on which basemap" before the coverage probe settles, and it is
  displayed only as a hint — the badge/state stays a measured read (§0.5's rule, which the area card already
  follows). When the area IS a saved route's area, the download also writes that route's marker through
  PR-SEP-44's contract, so the two paths record into one place.
- **One state vocabulary.** The card's `ready`/`partial`/`missing` and the notice's `cached` mapping stays as
  it is (`js/views/trip-designer/offline.mjs:530-545`, `js/views/trip-designer/map.mjs:664-668`) — this PR does
  not add a third word.
- **No second control.** The existing "one control per action on screen" rule
  (`js/views/trip-designer/map.mjs:600-630`) is unchanged; the row's fallback control keeps deferring to the
  chip or the card.

#### Files changed

| File | Change |
|---|---|
| `js/views/trip-designer/map.mjs` | `tdCacheEstimate`/`tdCacheTripArea`/`tdTripCacheBbox` callers pass the seam's window + active basemap; `tdAreaCacheRead` gains its reader |
| `js/views/trip-designer/offline.mjs` | the price and the three probes pass the same window/basemap |
| `js/offline-readiness.mjs` | `estimateArea`/`readMapArea` accept and require an explicit `tileId` from these callers |
| `src/panels/SavedRoutesPanel.mjs`, `src/panels/MapPanel.mjs`, `js/views/trip-designer/map.mjs` | the literal `\|\| 12`/`\|\| 16` defaults removed in favour of the seam |
| tests | the four groups below |

#### Tests — and what makes them able to fail

- **One window:** for a 300 km bbox the card's price, its probe and the route badges all name the seam's
  window (7–11) and share tiles; mutation proof — reinstating 12–16 in any one of the three fails the shared
  window assertion.
- **One basemap:** with `mp_activeTile` set to a non-OSM id, the area price and the warm both use that id's
  URLs. Mutation proof: hardcoding `'osm'` fails it (the current code passes only because nothing passes a
  `tileId` at all).
- **The manifest is read:** a written `td_trip_area_cache` record changes the card's *hint* while leaving the
  measured state untouched — and with the record's window differing from the probe's, the state still wins
  (so a hint can never claim coverage).
- **Anti-no-op floor:** the assertions read the resolved window/basemap from the call arguments (spies), not
  from a copy of the constants, so a test that stopped observing them fails.

#### i18n keys

| Key | EN | ES |
|---|---|---|
| `designer.offline.hint.downloadedAt` | Downloaded for offline use at zoom {min}–{max} | Descargado para uso sin conexión en el zoom {min}–{max} |

#### Data, storage and migration

`td_trip_area_cache` keeps its shape (`{ bbox, cachedAt, zoomMin, zoomMax, tileId }`) and gains an optional
`fitZoom` and `routeId`. It is not user-scoped (a bbox is not a user fact) and it is written through the
`td_`-namespaced key rule; no migration is needed because nothing read it before. Route records keep their own
fields (PR-SEP-43/44).

#### Deployment

None.

#### Validation

`npm test`, `node js/views/trip-designer/map.tests.js`, `node js/views/trip-designer/offline.tests.js`,
`node js/offline-readiness.tests.js`, and a live pass on a 300 km trip with a non-OSM basemap: the card's
window matches the route badge's, the price and the probe agree, and deleting the cached map removes both.

#### Rollback

Revert; the extra `tileId`/window arguments fall back to today's defaults, and the new manifest fields are
ignored by the old reader (which is to say, nothing).

#### Non-goals

- Deleting the area path in favour of route-only downloads: a manual trip with no saved route has no record to
  attach to, and the area path is its only download.
- Re-deciding the fitted-window policy (`FIT_TILE_BUDGET`, the 6–16 bounds) — PR-SEP-43 makes it the one
  policy; this PR only makes the area path honour it consistently.
- A per-trip cache list UI.

#### Series

After PR-SEP-43 and before PR-SEP-47, which states this same measurement in the Active Trip workspace.

### 25.46 PR-SEP-46: The price states what will be stored, and the delete removes what was stored

**Fixes** audit §13 **D67, D68** (C11, C10, C2) · **medium** · depends on PR-SEP-44 · series index: §17 · **spec: §25.46**.

#### Scope

The share the download control prints is the share of the window it will store, a share that would round to 0
is not printed as `~0%`, and deleting a route's offline copy removes the tiles that download actually stored —
in a bounded number of operations.

#### Why

`estimateFor` counts the whole window, caps the count at `maxTiles` and prints the ratio
(`src/components/OfflineMapAction.mjs:425-428`, `:437`), with a comment asserting the rounding can only
land in 1–99%. For the 600 km trip in PR-SEP-43's table that is `Math.round(2000 / 4,848,888 * 100)` = **0**,
so the CTA reads `~0% · ~35 MB` — "nothing of this area, 35 MB of storage" — on all three surfaces that show
it, and the same rounded number is what decides success (`:702-707`). On the delete side, `deleteTilesForBbox`
builds the full URL list for the window (`js/components/map-leaflet/tile-cache.mjs:628-647` over `:272-280`),
which is 1,282,290 / 4,848,888 strings for the 300 / 600 km trips — synchronously, before the first
`cache.delete` — to remove the ≤2000 the warm stored; and because the list is the *route's* window, the tiles an
area download stored (zoom 7–11 for that same trip) survive it, so `_clearRouteCacheInfo`'s intent
(`src/panels/SavedRoutesPanel.mjs:594-595`) is not met.

#### Decided shape

- **The hint states the stored window's share.** With PR-SEP-43's `planned` (what the warm will store), the
  copy becomes `~{size}` for a download that stores its whole window and `~{pct}% · ~{size}` for a capped one,
  with the percentage computed over `stored / (stored + missing inside planned)` — so a capped download's share
  is a number the user can recognize in the result rather than a fraction of an area nobody is storing.
- **A share that rounds to 0 is stated, not rounded away.** Below 1% the copy reads
  `Less than 1% of the area · ~{size}` (`panel.savedRoutes.estimateTiny`), and the `title` attribute says the
  same thing rather than repeating the number twice. The ternary that produced the string keeps its single
  owner (`estimateFor`), so both spellings come from the same measurement.
- **The delete uses the window and the basemap the download used.** `deleteTilesForBbox` is called with the
  record's `mapCacheZoomMin/Max` and `mapCacheTileId` — the fields PR-SEP-44's write-back now always populates
  — and with the seam's window for a route that has no persisted one; the area path deletes its own manifest's
  window, so the two stops being invisible to each other (D66).
- **The delete is bounded and reported.** URL generation moves behind a lazy iterator (`tileUrlIterator`) so
  the list is never materialised, deletions run with the same bounded concurrency as the coverage scan
  (`COVERAGE_CONCURRENCY`, `js/components/map-leaflet/tile-cache.mjs:289-299`), and the resolved
  `{ deleted, total }` is what the toast quotes — today's `total` is the array length, i.e. the window's size
  rather than the download's.
- **Nothing else changes about the tiles.** The store, its version prefix and the verification-before-caching
  rule are untouched; §12 D63's budget/eviction remains the background pass.

#### Files changed

| File | Change |
|---|---|
| `src/components/OfflineMapAction.mjs` | the share's unit, the tiny-share branch, the delete's arguments |
| `js/components/map-leaflet/tile-cache.mjs` | `tileUrlIterator`, bounded `deleteTilesForBbox`, a `total` that means "candidates considered" |
| `src/panels/SavedRoutesPanel.mjs`, `js/views/trip-designer/map.mjs` | the delete passes the record's window + basemap |
| `js/i18n-dict.mjs` | the two copy keys (EN + ES) |
| tests | the four groups below |

#### Tests — and what makes them able to fail

- **The share is the stored window's:** a window of 4,848,888 with `planned` 2000 renders `Less than 1% of the
  area · ~35 MB` (not `~0%`), and a window of 132 / `planned` 132 renders `~2.3 MB` with no percentage.
  Mutation proof: restoring the whole-window denominator fails the first assertion (the current fixture set,
  which never exceeds 2,400 URLs, cannot see this).
- **The delete removes what was stored:** given tiles at the fit window and a record naming that window, the
  delete removes them and only them; given a record naming a window nothing was stored at, it removes nothing
  and says so. Mutation proof: deleting at 12–16 regardless of the record fails the first half (that is today's
  behaviour).
- **Bounded:** the delete of a 1,282,290-URL window issues its deletions in batches of `COVERAGE_CONCURRENCY`
  and never allocates the full list — asserted on the iterator's call count, not on wall time.
- **Anti-no-op floor:** the fixture's window is asserted to exceed `maxTiles` *and* to exceed the stored count,
  so a test that stopped exercising the capped delete fails.

#### i18n keys

| Key | EN | ES |
|---|---|---|
| `panel.savedRoutes.estimateTiny` | Less than 1% of the area · ~{size} | Menos del 1 % de la zona · ~{size} |
| `panel.savedRoutes.deleteSummary` | Removed {deleted} of {total} cached tiles | Se eliminaron {deleted} de {total} teselas en caché |

#### Data, storage and migration

No key changes: the delete reads `mapCacheZoomMin/Max` and `mapCacheTileId`, which already exist on every
record a download has ever marked. A record without them deletes at the seam's window — the same window its
badge reads (PR-SEP-43) — so the read and the delete agree by construction.

#### Deployment

None.

#### Validation

`npm test`, `node src/components/OfflineMapAction.tests.js`,
`node js/components/map-leaflet/tile-cache.tests.js`, `node src/panels/SavedRoutesPanel.tests.js`, and a live
pass: download a long route (the CTA's share is not `~0%`), delete it, and confirm the route's badge and the
designer's area card both report it gone.

#### Rollback

Revert. The copy keys can stay (an unused key is inert) and the delete falls back to the window argument it
already receives.

#### Non-goals

- Reworking `AVG_TILE_BYTES` into a measurement (§12 D63 owns that number).
- Deleting shell/static caches or the outbox.
- A progress bar for the delete: the batched pass keeps the existing "Removed N of M" toast, which is what the
  audit is asking it to make true.

#### Series

After PR-SEP-44 (which is what makes the record's window trustworthy) and alongside PR-SEP-45, which makes the
area manifest's window part of the same statement.

### 25.47 PR-SEP-47: Active Trip states its offline readiness

**Fixes** audit §13 **D69** (C4, C5) · **medium** · depends on PR-SEP-45 · series index: §17 · **spec: §25.47**.

#### Scope

The workspace a trip is run in states what is stored for it — map area, forecast — using the measured summary
the designer already publishes, with no second probe and no new state.

#### Why

No Active Trip surface reads any offline fact: `grep -n "mapCachedAt\|OfflineMapAction\|estimateArea\|offline"
src/views/widgets/ActiveTripFullWidget.mjs src/views/widgets/TripRouteWidget.mjs` returns two comments and one
`.catch` (`src/views/widgets/TripRouteWidget.mjs:29`, `:943`), and no widget in `src/views/widgets/` mounts
`OfflineMapAction` (only `src/components/TripMapPreviewCard.mjs` does, in the designer). Meanwhile the designer
publishes exactly this fact and documents it as being for other surfaces —
`tdOfflineCacheSummary` returns `{ support, forecast, map, bbox }`, "the ONE measured cache summary any other
surface reads", deliberately synchronous and probe-free so a second surface never re-measures the same tiles
(`js/views/trip-designer/offline.mjs:462-495`). Its only consumer today is the ✨ Triggers pop. The surface that
needs it is the one that has none, and it is the surface used where the connection is gone.

#### Decided shape

- **One row, in the Active Trip workspace's own chrome.** The workspace states it where it already states trip
  state — the hero band's meta line — as one chip with three states (`Stored` / `Partial` / `Not stored`),
  hidden when `support` is false (the same gate the badges use, `src/utils/offline-support-gate.mjs`), and its
  action opens the existing readiness view in the designer rather than growing a second one.
- **Read, never re-measure.** The chip paints from `tdOfflineCacheSummary(state, canvasEl)`; where the summary
  answers `map: 'unknown'` for an area that has bounds, the chip asks `tdProbeOfflineMapArea(canvasEl)` for ONE
  reading — the seam's documented path for exactly this case (`js/views/trip-designer/offline.mjs:499-530`) —
  and does not read the tile cache itself.
- **The forecast half is stated the same way.** `support`/`forecast` come from the same summary, so "weather
  stored / outdated / none" is one more state on the chip's title rather than a second control.
- **The route's own copy is not conflated with the area's.** A route whose record carries the marker states the
  route's state (the same read the badges use); a manual trip with no record states the area's. One chip, one
  sentence, the specific fact first.
- **The Active Trip panel and the Trip Route widget stay state-only** (`AGENTS.md` §8's "one route preview per
  surface region"): the chip belongs to the workspace hero, not to the route card, so no second route summary
  is introduced.

#### Files changed

| File | Change |
|---|---|
| `src/views/widgets/ActiveTripFullWidget.mjs` | the readiness chip in the hero band + its one summary read |
| `js/views/trip-designer/offline.mjs` | `tdOfflineCacheSummary` documented as consumed by the workspace (no behaviour change) |
| `js/i18n-dict.mjs` | the four keys below (EN + ES) |
| tests | `src/views/widgets/ActiveTripFullWidget.tests.js`, plus the browser case below |

#### Tests — and what makes them able to fail

- **The chip is a read:** with the summary stubbed to `ready`, `partial`, `missing` and `support: false`, the
  chip renders each state and is hidden for the last. Mutation proof: painting from the plugin flag instead
  fails (that is the shape this finding is about).
- **No second probe:** with a summary that answers `ready`, zero calls reach `checkCacheCoverage` during a
  mount; with `unknown` and bounds, exactly one call reaches `tdProbeOfflineMapArea`. The pair is the
  anti-no-op floor — a chip wired to a private probe fails the first, one that never probes fails the second.
- **An empty trip says nothing:** no area and no route → the chip is hidden rather than showing "not stored",
  because there is nothing to store yet.
- **Accessibility:** the chip is a `<button>` with an accessible name that includes the state, a 44px target
  and a visible `:focus-visible` ring (the workspace's existing chip primitives), asserted in the widget test.

#### i18n keys

| Key | EN | ES |
|---|---|---|
| `widget.activeTrip.offline.stored` | Map stored | Mapa guardado |
| `widget.activeTrip.offline.partial` | Map partly stored | Mapa guardado en parte |
| `widget.activeTrip.offline.missing` | Map not stored | Mapa sin guardar |
| `widget.activeTrip.offline.openReadiness` | Check offline readiness | Comprobar disponibilidad sin conexión |

#### Data, storage and migration

No new key and no new store. The chip reads the summary and, at most, triggers the existing one-reading seam.

#### Deployment

None.

#### Validation

`npm test`, `node src/views/widgets/ActiveTripFullWidget.tests.js`, `npm run audit:uikit`,
`npm run audit:dashboard-ux`, and the Playwright suite's Active Trip case: boot, apply a route with no marker,
assert the chip reads "Map not stored", then assert it flips after a download.

#### Rollback

Revert; the chip is additive and the summary seam is unchanged.

#### Non-goals

- A second readiness view inside the workspace (the designer's card stays the one screen).
- Downloading from the workspace (the download control stays where the record lives; the chip's action opens
  the readiness view).
- Offline check-in or queue status — that is §12 D57's pending count, which already has its footer.

#### Series

Last of the route-surface group: PR-SEP-43–44 make one window and one contract, PR-SEP-45 makes the area path
honour it, and this PR is what tells the user the answer in the place they ask the question.

### 25.48 PR-SEP-48: The modal shell animates in, and its exit waits for the transition it declared

**Fixes** audit §14 **D71** (C5, C6) · **high** · no dependencies · series index: §17 · **spec: §25.48**.

#### Scope

The shared modal shell gets one mount path that plays its declared entrance, and one close path whose removal
waits for the transition it declared instead of a fixed 320ms.

#### Why

The shell is the app's dominant modal — `globalShowSharedModal` is the migration target named by the
`globalCloseWebAppModal` shim (`src/utils/UiRenderers.html:541-566`) and by every modern opener — and it is the
one modal whose entrance never runs. `globalRenderSharedModal` emits `data-open="true"` inside the markup
(`js/shared-modal/core.mjs:318`), so the overlay's `opacity` and the card's `transform: scale(0.92)` are already
at their `[data-open="true"]` values when the element is inserted; measured in the built app, that creates **zero**
animations and leaves both properties final in the same frame. The controlled control proves the CSS is fine: the
same markup inserted closed and flipped open one frame later creates one transition on the overlay and two on the
card. The app already contains both working patterns — the forced reflow in `globalShowToast`
(`src/utils/GlobalCore.html:1642`) and the `requestAnimationFrame` flip in `globalShowConfirmDialogV2`
(`src/controllers/ModalsController.html:3049-3053`). On close, the removal is a fixed `setTimeout(…, 320)`
(`js/shared-modal/core.mjs:784`) against a declared 300ms transition: a 20ms margin, measured removing the node at
333ms, which turns the fade into a cut whenever the frame slips.

#### Decided shape

- **One mount path, three steps.** `globalShowSharedModal` renders the overlay **closed** (`data-open="false"`),
  forces a style resolution on the appended node (`void overlay.offsetWidth`), then sets `data-open="true"`. The
  re-open-in-the-same-tick case the current docblock worries about is handled by doing the same three steps, not by
  skipping them — a re-open is a replacement node, so it should animate like any other open.
- **The exit waits for the animation, not a number.** `globalCloseSharedModal` reads the overlay's own transitions
  (`overlay.getAnimations()` where available, falling back to the declared `transitionend` on the overlay and card)
  and removes the node when they finish, with a fallback **derived from the declared duration** rather than
  hard-coded. One helper, used by every removal in the file.
- **Reduced motion short-circuits to today's behaviour.** Under `prefers-reduced-motion: reduce` the mount flips
  in the same tick and the close removes immediately — the animation is a no-op there anyway (the durations compute
  `1e-06s`), so the extra frames would be pure latency.
- **The `panel` variant stays in-flow and unanimated**, and now says so: it is a page section, not a modal, and its
  `transition-property: none` is deliberate. The docblock records that rather than leaving it as an omission.

#### Files changed

| File | Change |
|---|---|
| `js/shared-modal/core.mjs` | `globalRenderSharedModal` renders closed; `globalShowSharedModal` forces reflow then opens; `globalCloseSharedModal` waits on the transition with a duration-derived fallback |
| `js/shared-modal/core.tests.js` | the two behaviour tests and the reduced-motion case below |
| `js/shared-modal/utils.mjs` | only if the shared helper belongs beside the existing escape/stack utilities |

#### Tests — and what makes them able to fail

- **The mount plays the entrance.** Mount into the jsdom/DOM harness, then assert the overlay's `data-open` was
  `false` at append time and is `true` on the next frame, and that the card's computed `transform` changed between
  the two reads. Mutation proof: the old single-string mount fails the first assertion (there is no `false` state to
  observe), and today's code fails the transition assertion outright.
- **The close waits.** With transitions stubbed to fire at a known time, assert the node is gone **after** that
  time and **not before**; run it once with a transition that never fires to prove the fallback still removes the
  node. Mutation proof: a fixed 320ms passes the first and fails the "not before" half when the stub is set to
  400ms — which is the defect.
- **Reduced motion is a no-op.** Under the media emulation the node is removed synchronously and no animation is
  started; the test asserts zero `getAnimations()` entries at both edges.
- **Stack semantics are unchanged.** The existing `core.tests.js` z-index/stack-badge assertions must pass
  untouched — the flip must not change the order in which overlays are appended.

#### i18n keys

None. No copy changes.

#### Data, storage and migration

None. The overlay is fully derived DOM; no key, no persisted state, and no change to the already-shipped
`data-open` attribute contract that `src/styles/styles/_overrides.css:438-491` styles.

#### Deployment

None.

#### Validation

`npm test` (which runs `js/shared-modal/core.tests.js`), `npm run audit:uikit`,
`npm run audit:dashboard-ux`, and the browser proof: `.freebuff/anim-mechanism-probe.cjs` re-run against the built
app must report a non-empty `animationsCreatedOnInsert` for the shared-modal row and a removal time that tracks
the transition.

#### Rollback

Revert `core.mjs`; the CSS is unchanged and the previous markup path is a single string.

#### Non-goals

- Any change to the CSS contract of `.shared-modal-overlay` / `.shared-modal-card` (PR-SEP-51 owns the tokens).
- Animating the `panel` variant (it is in-flow by design).
- A new modal API, or migrating callers: every existing caller keeps its signature.

#### Series

First of the motion group, and the one that is visible in every session: PR-SEP-49–51 then apply the same
"animate on the frame after mount, wait for the animation on the way out" rule to screens, cleanups and the shared
vocabulary.

### 25.49 PR-SEP-49: A navigation has two halves — an exit, a cross-fade, and a transform that moves no fixed descendant

**Fixes** audit §14 **D72, D73** (C5, C4, C11) · **high** · no dependencies · series index: §17 · **spec: §25.49**.

#### Scope

A view change becomes a real transition: the outgoing view is kept long enough to leave, the incoming one arrives
on a wrapper element rather than on the scroll container, and no `position: fixed` descendant changes its
containing block while it happens.

#### Why

Two facts are measured. First, the transition has only an entrance: all three mounts replace the canvas in full and
*then* animate it (`src/views/DashboardView.mjs:2345` then `:2349-2350`, `src/views/ActiveTripView.mjs:8997-9004`
then `:9064-9065`, `js/views/trip-designer/mount.mjs:166` then `:172-173`), so the outgoing screen is destroyed in
the same frame and the canvas spends 400ms at `opacity: 0.2` — a flash, not a transition, and `ActiveTripView`
also resets `canvas.scrollTop = 0` *after* starting it (`:9071`). Second, the animation is applied to
`#shell-canvas` itself, which is `overflow: auto` (`src/shell/chrome/Shell.html:197-207`); a transform there
re-parents every `position: fixed` descendant to the canvas and rescales it. Measured with a fixed probe inside
the live canvas: containing block `viewport → shell-canvas → viewport`, rect `0,200 → 109.8,196 → 0,200`, and a
600px block measured `588` mid-animation. `src/` carries 115 `position: fixed` declarations; the ones inside a
view's markup jump by their own offset at the end of every navigation.

#### Decided shape

- **The animation moves to a wrapper, not the scroller.** `globalAnimateCanvasEnter` animates
  `#shell-canvas > .td-canvas-view` (the element that holds the mounted view), so the scroller's containing block
  and its scroll offsets are untouched and no fixed descendant is re-parented. The keyframes, duration, easing and
  reduced-motion guard stay exactly as they are (`Shell.html:213-232`) — only the target changes.
- **The exit is a real state, not a courtesy delay.** The three mounts stop clearing the canvas themselves. A shell
  helper (`globalSwapCanvasView(mountFn, { dir })`) owns the swap: it marks the current view `leaving`, mounts the
  incoming view beside it, plays the outgoing animation (`opacity 1 → 0`, the same 40px translate at a shorter
  duration) and removes the leaving node on `animationend` with a duration-derived fallback. Both halves run
  concurrently, which is what makes it a cross-fade rather than a sequence.
- **A missing helper never blocks the screen.** If the helper is absent (a test sandbox, a pre-boot mount), the
  mount falls through to today's synchronous `innerHTML` replace — the guard the current three call sites already
  use, kept.
- **`scrollTop` is reset before the animation starts**, not after (`ActiveTripView.mjs:9071` moves up one call):
  the new view should begin already at the top rather than scroll under the transition.

#### Files changed

| File | Change |
|---|---|
| `src/shell/chrome/ChromeMounts.mjs` | `globalAnimateCanvasEnter` targets the view wrapper; new `globalSwapCanvasView` helper; registered like the existing seam (`:3040`) |
| `src/shell/chrome/Shell.html` | the wrapper's rule and the entrance/exit keyframes (reduced-motion guard unchanged) |
| `src/views/DashboardView.mjs`, `src/views/ActiveTripView.mjs`, `js/views/trip-designer/mount.mjs` | call the helper instead of clearing + mounting + animating by hand; `scrollTop` reset moves before the call |
| `js/offline-cache.tests.js`-style mirror lists if the shell module list changes — **not expected** (no new entry point) | — |
| `src/shell/shell.tests.js` | the three tests below |

#### Tests — and what makes them able to fail

- **Both halves exist.** Mount view A, swap to view B, and assert that at one instant both nodes are in the canvas
  and both have a running animation; then assert the leaving node is gone and the incoming one is at
  `transform: none`. Mutation proof: today's synchronous replace fails the "both present" assertion, and a
  sequence (exit *then* enter) fails the concurrency assertion.
- **No fixed descendant is re-parented.** Insert a `position: fixed` probe into the canvas, run a swap, and assert
  its containing block is the viewport before, during and after, and that its rect is identical at all three
  samples. This is the test that pins D73 and it cannot be satisfied by a timing tweak.
- **The swapper degrades.** With the helper absent the mount still paints the view and the canvas is still filled
  after one tick.
- **The scroll reset precedes the animation.** Assert the swap helper received a canvas whose `scrollTop` was
  already 0 — the assertion is on the order of the calls, not on the value.

#### i18n keys

None.

#### Data, storage and migration

None. The swap is DOM-only and no persisted state is read or written.

#### Deployment

None.

#### Validation

`npm test`, `node src/shell/shell.tests.js`, `npm run audit:uikit`, `npm run audit:dashboard-ux`,
`npm run audit:file-size`/`audit:god-files` (the helper belongs in `ChromeMounts`, which is already at its size
ceiling — the extraction should be a small module beside it if the file grows), and `npm run build` +
`npm run check:public-freshness` (the shell HTML is a build input).

#### Rollback

Revert the three mounts first (they fall back to the old path by construction), then the helper.

#### Non-goals

- Animated *route* transitions inside a panel (the map's own preview animations are a different surface).
- Reworking the three views' internal loading states, which are §11's subject.
- A view-transition API experiment: the app must work identically without it.

#### Series

Second of the motion group and the structural one: PR-SEP-48 fixes the modal's own contract, and this PR is what
makes a screen change look like a navigation. PR-SEP-50 then repairs the function this PR moves.

### 25.50 PR-SEP-50: The entrance animation ends when the animation ends, not when a timer says so

**Fixes** audit §14 **D74** (C5, C3) · medium · depends on PR-SEP-49 (same function) · series index: §17 · **spec: §25.50**.

#### Scope

`globalAnimateCanvasEnter`'s teardown stops being a race: the class it removes is removed by the animation ending,
and the fallback can no longer cut a live animation short.

#### Why

The function removes `td-canvas-enter-fwd` on `animationend` (`src/shell/chrome/ChromeMounts.mjs:3014`) **and** on
a **500ms** fallback timer (`:3016-3020`) against the animation's declared 400ms (`Shell.html:222`) — a 100ms
margin — while attaching no `animationcancel` listener at all. Measured on the app's own first paint of a screen,
the timer won: the transform sat at `matrix(0.98, 0, 0, 0.98, 40, 0)` from 9.5ms to 527ms, then the class was
removed, `getAnimations()` went to zero and the content snapped to `600`px from `588` — with **no** `animationend`
and **no** `animationcancel` recorded. Because the class is the animation's only handle, the failure is invisible
afterwards: the screen is correct, the animation simply never happened.

#### Decided shape

- **Teardown is driven by the effect, not a constant.** Where `Element.getAnimations` exists, the helper watches the
  entrance effect (`effect.finished`) and removes the class when it settles — `finished` resolves on both completion
  and cancellation, which is the property the 500ms timer was approximating.
- **The fallback is a multiple of the declared duration, and it handles cancel.** The constant becomes
  `2 ×` the CSS duration read from the element, and `animationcancel` joins `animationend` as a removal trigger.
  Both paths are idempotent through the existing `_canvasEnterCleanup` null-out.
- **The class is not the only handle.** The cleanup also tolerates being called twice and tolerates the element
  being detached (a fast re-navigation), because both races exist today and only one of them was defended.

#### Files changed

| File | Change |
|---|---|
| `src/shell/chrome/ChromeMounts.mjs` | the teardown in `globalAnimateCanvasEnter` |
| `src/shell/shell.tests.js` | the three tests below |

#### Tests — and what makes them able to fail

- **A cancelled animation does not leave the class behind.** Fire `animationcancel` without `animationend` and
  assert the class is gone and `getAnimations()` is empty. Today's code fails this — there is no listener.
- **A fallback longer than the animation cannot cut it.** Stub the animation to a known duration and assert the
  fallback time is strictly greater than it (read from the CSS, not from a literal), and that no removal happens
  before the animation settles. Mutation proof: a hard-coded 500 against a 600ms stub fails.
- **A double cleanup is a no-op.** Call the cleanup twice and assert no throw and no second removal.
- **The anti-no-op floor.** Assert an animation was actually created before the cleanup runs; a test that never
  starts one would otherwise pass while proving nothing.

#### i18n keys

None.

#### Data, storage and migration

None.

#### Deployment

None.

#### Validation

`npm test`, `node src/shell/shell.tests.js`, and the browser probe: re-running
`.freebuff/anim-mechanism-probe.cjs` must record an `animationend` (or an `animationcancel` with a clean class
state) rather than a timer-driven removal with an empty event list.

#### Rollback

Revert the one function; it is self-contained.

#### Non-goals

- Changing the animation's duration or easing (PR-SEP-51 owns the values).
- A general animation-lifecycle utility for the whole app — this PR fixes one function, and a shared helper should
  be written only when a second caller exists.

#### Series

Third of the group: PR-SEP-49 gives the transition two halves, and this PR is what stops the halves from being
interrupted by their own cleanup.

### 25.51 PR-SEP-51: One motion vocabulary, applied to the modal shells and the panel sheet

**Fixes** audit §14 **D75, D79** (C4, C5) · medium · depends on PR-SEP-48 · series index: §17 · **spec: §25.51**.

#### Scope

Motion gets tokens — the same way colour and radius have tokens — and the modal shells and the panel sheet are
converted to them in one pass, so one gesture stops acquiring three answers.

#### Why

`src/styles/styles/_tokens.css` declares colours, radii, surfaces, shadows and type, and **zero** durations,
delays or easings. Underneath that gap the composed stylesheet declares 1,492 transitions and 513 `animation:`
shorthands whose durations are spread over at least eight ad-hoc values (`0.15s` ×533, `0.2s` ×496, `0.3s` ×210,
`0.18s` ×121, `0.25s` ×119, `0.12s` ×62, `0.4s` ×58, `0.6s` ×34), with 621 of them using `transition: all`. The
per-family table in D75 shows five modal shells with five contracts, and D79 shows the consequence at its
smallest: opening the inspector sheet runs the column at `width 0.3s ease`, the sheet at
`transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)` and the scrim at `opacity 0.2s ease`
(`src/shell/chrome/Shell.html:237`, `:289`, `:276`), so the scrim lands 100ms early and the two edges do not move
as one object. `AGENTS.md` §5.1 already forbids one-off colour systems; motion has no equivalent rule because it
has no tokens.

#### Decided shape

- **Three durations and three easings, in `_tokens.css`.** `--motion-fast` (120ms), `--motion-base` (200ms) and
  `--motion-slow` (320ms) — chosen to bracket the values already in use rather than to introduce a new scale — plus
  `--ease-standard` (`ease`), `--ease-out` (`cubic-bezier(0.16, 1, 0.3, 1)`) and `--ease-in`. The tokens are the
  contract; a value outside the set needs a comment saying why.
- **The modal shells adopt them.** `.shared-modal-overlay`, `.shared-modal-card`, `.modal-overlay > .modal-content`,
  `.gconfirm-overlay`, `wg-preview-overlay` and `.toast-notification` move to `var(--motion-*)` and
  `var(--ease-*)`, resolving the five contracts to one enter duration and one exit duration per family. The
  `animation:` shorthands keep their names (`modal-slide-in`, `gconfirmFadeIn`, `signout-slide-up`) and take the
  token durations.
- **The panel sheet becomes one object.** The scrim, the column and the sheet take the **same** duration and
  `--ease-out`, so all three settle together; the back-nav slide keeps its own timing because it is a deliberate
  gesture animation (and gains the token).
- **`transition: all` is not swept here.** 621 declarations is a separate change with a real risk of removing a
  transition something depends on; this PR converts the surfaces in its scope and records the rest as the
  follow-up it is.
- **A styles test pins the vocabulary.** The existing suite gains a rule: a transition or animation inside the
  converted files must name a `var(--motion-*)`/`var(--ease-*)` token or carry a comment justifying the literal.

#### Files changed

| File | Change |
|---|---|
| `src/styles/styles/_tokens.css` | the six motion tokens |
| `src/styles/styles/_overrides.css` | the shared-modal, webapp-modal and wg-preview families |
| `src/controllers/ModalsController.html` | the injected `gconfirmFadeIn` / `gconfirmSlideUp` / `signout-slide-up` declarations |
| `src/styles/styles/_toast.css` | the toast's two durations |
| `src/views/PitchGuidePanel.css` / `src/panels/PitchGuidePanel.css` | the camp modal's (currently absent) enter |
| `src/shell/chrome/Shell.html` | the inspector's three timings |
| `src/styles/styles.tests.js` | the vocabulary rule |
| `src/styles/Styles.html` | regenerated (`npm run sync:styles`) — never hand-edited |

#### Tests — and what makes them able to fail

- **Every converted declaration resolves to a token.** A styles test reads the converted declarations and fails on
  a literal duration with no justifying comment. Mutation proof: add `transition: opacity 0.19s ease` to a
  converted rule and the rule reports it.
- **The sheet settles as one object.** A browser assertion that the scrim's opacity and the sheet's transform reach
  their final computed values within one frame of each other (the sampled timestamps' spread is below one frame at
  60Hz), which fails today at a 100ms spread.
- **The reduced-motion override still wins.** Under the media emulation every converted family still computes
  `1e-06s` — the token must not outrank the global rule (PR-SEP-52 pins where that rule lives).
- **No token is decorative.** The test asserts each of the six tokens is referenced by at least one declaration;
  a token nothing uses is a second vocabulary, not a first one.

#### i18n keys

None.

#### Data, storage and migration

None.

#### Deployment

None. Because the values are bracketed around the existing ones, no surface's motion changes by more than ~40ms
except where the finding says it should (the scrim).

#### Validation

`npm run sync:styles`, `npm test`, `node src/styles/styles.tests.js`, `npm run audit:uikit`,
`npm run audit:dashboard-ux`, `npm run build`, `npm run check:public-freshness`, and the four motion probes
re-run to confirm the declared values changed and the mechanism findings did not regress.

#### Rollback

Revert the token block and the converted declarations; `Styles.html` regenerates.

#### Non-goals

- Sweeping all 621 `transition: all` declarations.
- Animating the `panel` variant of the shared modal (in-flow by design, PR-SEP-48).
- A JS animation API or a `web-animations` wrapper.

#### Series

Lands after PR-SEP-48 so the modal's mechanism is correct before its values are normalised; PR-SEP-52 pins the
floor these tokens must defer to.

### 25.52 PR-SEP-52: The reduced-motion floor moves to the preamble, and a styles test pins it

**Fixes** audit §14 **D76** (C11, C7) · medium · no dependencies · series index: §17 · **spec: §25.52**.

#### Scope

The app-wide `prefers-reduced-motion` reset moves from a mobile-named partial to the stylesheet's preamble, and the
styles suite gains a rule that fails if it disappears, is scoped, or loses its `!important`.

#### Why

The **only** rule that disables motion everywhere is
`@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.001ms !important; transition-duration: 0.001ms !important } }`
at `src/styles/styles/_mobile-shell.css:95-101` — the last block of a 101-line partial whose header reads
"Mobile shell hardening (PR-A13) — Additive, mobile-only rules. **Does not affect desktop layouts.**"
(`:1-6`). Both halves of that sentence are now wrong about this block, and the consequences of a future cleanup
scoping it to a width breakpoint (or deleting the file with the other mobile rules) are not gradual: reduced motion
stops working app-wide while **212** other per-selector `prefers-reduced-motion` blocks keep covering their own
selectors, which makes the loss look partial. Measured today under `emulateMedia({ reducedMotion: 'reduce' })`,
every probed family computes `1e-06s` — so the guarantee is real and unguarded at once.

#### Decided shape

- **The reset lives in `src/styles/styles/_preamble.css`**, beside the other global resets (the `margin: 0`
  form-control reset and the `[hidden]` rule), where "this is a baseline, not a component" is already the
  established meaning of the file.
- **The mobile partial keeps its own mobile rules and nothing else**; its header loses the claim that it cannot
  affect desktop, because after this change it is true again.
- **The styles suite pins it.** A new numbered rule in `src/styles/styles.tests.js` asserts the reset exists in
  `_preamble.css`, is unscoped (`*`, `*::before`, `*::after`), sets both durations, carries `!important` on both,
  and is not nested inside any other media query.
- **The 212 per-selector blocks are not removed here.** They are redundant while the global rule exists and become
  the only cover if it is ever lost; deleting them is a behaviour-neutral cleanup that should be its own change with
  its own measurement, and this PR records that.

#### Files changed

| File | Change |
|---|---|
| `src/styles/styles/_preamble.css` | the reduced-motion reset |
| `src/styles/styles/_mobile-shell.css` | the reset removed; header corrected |
| `src/styles/styles.tests.js` | the new rule |
| `src/styles/Styles.html` | regenerated (`npm run sync:styles`) |

#### Tests — and what makes them able to fail

- **The rule is where it is claimed to be.** The suite reads `_preamble.css` and fails when the selector is missing,
  is narrower than the three-selector list, omits `!important` on either duration, or is inside another `@media`.
  Mutation proof: scoping it to `(max-width: 768px)` fails the nesting assertion; dropping `!important` fails the
  precedence assertion.
- **It still beats a component's own transition.** A browser assertion that a family with a declared transition
  (the shared-modal overlay, the rail-sheet backdrop) computes `1e-06s` under the emulation — the outcome test, so
  a moved-but-ineffective rule cannot pass on the source assertion alone.
- **The composition still contains it once.** After `npm run sync:styles`, the composed `Styles.html` contains the
  reset exactly once (a second copy would mean the partial was not actually emptied).

#### i18n keys

None.

#### Data, storage and migration

None.

#### Deployment

None.

#### Validation

`npm run sync:styles`, `node src/styles/styles.tests.js`, `npm test`, `npm run build`,
`npm run check:public-freshness`, and the reduced-motion section of `.freebuff/anim-contract-measure.cjs` re-run.

#### Rollback

Revert the two partials and re-sync; the rule's content is unchanged by the move.

#### Non-goals

- Removing the 212 per-selector blocks.
- Adding a `prefers-reduced-transparency` or `prefers-contrast` counterpart — a separate decision with its own
  audit of what the glass surfaces look like without blur.
- Changing any individual animation's reduced-motion behaviour.

#### Series

Independent; it protects the floor PR-SEP-51's tokens and PR-SEP-49's transitions must defer to.

### 25.53 PR-SEP-53: The keyframe name space is deduplicated, and a gate keeps it that way

**Fixes** audit §14 **D77** (C4, C7) · medium · no dependencies · series index: §17 · **spec: §25.53**.

#### Scope

Duplicate `@keyframes` names in the composed stylesheet are resolved to one definition each, and a gate fails on the
next duplicate whose body disagrees.

#### Why

The composed stylesheet declares **356** `@keyframes` blocks over a flat, global name space, where the last
definition of a name wins for every consumer in the document. Two of the duplicates **disagree**:
`src/styles/styles/_animations.css:165` and `:578` both define `pulse` — `scale(1)→scale(1.1)` with
`opacity 1→0.7`, versus `scale(1)→scale(0.7)` with `opacity 1→0.4` — so the second governs every `.pulse-*`
consumer and the first block is dead code that reads as live. `fadeInUp` is declared twice across two panels
(`src/panels/SkytimePanel.css:11`, 8px travel; `src/panels/LunarForecastPanel.css:8`, 12px travel), so which panel
gets which travel is decided by partial composition order. `spin` and `shimmer` appear 8 times each with identical
bodies — harmless today, and exactly the conditions that let the next disagreement ship unnoticed. No gate or test
currently reads keyframe names at all.

#### Decided shape

- **One name, one body, one home.** Each duplicated family is collapsed: the surviving `pulse` body is the one the
  shipping consumers were already getting (the second), the dead first block is deleted with a comment naming what
  it was, and `fadeInUp` becomes one definition in the partial that owns the shared animation
  (`_animations.css`) — parameterising travel per consumer through a CSS variable where the two panels genuinely
  differ, or picking the value the panels' own design intended and saying which.
- **A gate, in the shape this repo already uses for this class.** `scripts/audit-keyframes.mjs` +
  `npm run audit:keyframes` reads every `@keyframes` in `src/**/*.css` and `src/**/*.html`, groups by name, and
  **fails on a duplicate whose body differs**; identical duplicates are counted against
  `scripts/keyframes-baseline.json` and fail on **growth** only, so the remaining benign copies are a migration
  queue rather than new debt. Wired into `check:all`/`check:gates`.
- **The anti-no-op floor.** The gate fails when it finds **zero** keyframes, and when a name known to be duplicated
  in the baseline disappears from the scan — the same floor `audit:coordinate-pair-ownership` carries, because a
  detector that silently stops matching looks exactly like a clean tree.

#### Files changed

| File | Change |
|---|---|
| `src/styles/styles/_animations.css` | the de-duplicated `pulse` / `pulse-border` |
| `src/panels/SkytimePanel.css`, `src/panels/LunarForecastPanel.css` | one `fadeInUp`, the other removed |
| `scripts/audit-keyframes.mjs` (new), `scripts/keyframes-baseline.json` (new) | the gate and its baseline |
| `package.json` | `audit:keyframes`, and the entry in `check:all` / `check:gates` |
| `src/styles/Styles.html` | regenerated (`npm run sync:styles`) |

#### Tests — and what makes them able to fail

- **The gate's own self-test** (`scripts/audit-keyframes.tests.js`, run through `npm test` discovery): two
  same-named keyframes with different bodies report; two identical ones are counted, not reported; a scan that finds
  nothing exits non-zero; a baseline name missing from the tree exits non-zero.
- **The panel that was losing its travel now gets the intended one.** A browser assertion that the
  `animation-name`-carrying element in each panel computes the travel the PR chose — the symptom test, so a
  merge that keeps the wrong body is caught.
- **`pulse` consumers animate the surviving body.** Assert the computed animation on a `.pulse-*` element resolves
  to the kept keyframes (its `transform` at 50% differs between the two bodies, which is the observable).

#### i18n keys

None.

#### Data, storage and migration

None — keyframes are markup-time CSS, not persisted state.

#### Deployment

None.

#### Validation

`npm run audit:keyframes`, `npm test`, `npm run sync:styles`, `npm run audit:gas-style` (removing an inline block
must not move its baseline entry), `npm run build`, `npm run check:public-freshness`.

#### Rollback

Revert the partials; the gate can stay, since it fails only on disagreement.

#### Non-goals

- Renaming every keyframe to a namespaced convention (a large, purely mechanical change with no behaviour to gain).
- Removing the 137 identical duplicates in one pass — the baseline is the queue.
- Touching `@keyframes` inside the standalone auth documents, which are separate documents and cannot collide.

#### Series

Independent; it is the motion layer's equivalent of the coordinate-pair and attr-escaping gates — the one that stops
a fixed class of defect from returning while the rest of the section's PRs are worked off.

### 25.54 PR-SEP-54: The legacy step navigation routes through the one canvas transition

**Fixes** audit §14 **D78** (C5, C6) · medium · depends on PR-SEP-49 (the swap helper) · series index: §17 · **spec: §25.54**.

#### Scope

One navigation gesture stops having two motion languages: the legacy wizard path uses the same canvas swap as the
modern path, or it is explicitly retired.

#### Why

Two navigation implementations coexist. The shell canvas path animates (PR-SEP-49's table of the three mounts). The
legacy wizard path in `src/controllers/NavigationController.html` toggles visibility with no animation at all —
`exitSection.classList.add('hidden'); exitSection.style.display = 'none'` (`:116`), the sidebar/step blocks at
`:261-262` and `:459-471` — while also driving the mode the shell reacts to (`globalShellMode.set('dashboard')` at
`:137`, `set('designing')` at `:165`, `set('deployed')` at `:221`). The same user action therefore produces a slide
or a jump depending on which code path owns it, and the jump is on the older half of one system, so it reads as an
inconsistency rather than as a missing feature.

#### Decided shape

- **The legacy visibility toggles become one call.** Where `NavigationController` currently hides a section and
  shows another, it asks the shell for the transition (`globalSwapCanvasView`, PR-SEP-49) for the canvas-scoped
  swaps; the pure `display`-based hiding of chrome that is not a view (the header blocks at `:459-471`) stays as it
  is, because animating a header row is not a navigation.
- **The step machine is unchanged.** Nothing about which step is active, the mission-lock gate or the
  `globalShellMode` calls moves; this is the paint of the change, not the change.
- **The alternative is recorded, not taken.** If the owner decides the legacy path should be retired instead
  (§13's design is the modern one), the same PR is the place to delete the toggles rather than animate them — the
  decision belongs to whoever owns the migration, and this spec names it so the next reader does not have to
  rediscover the fork.
- **A reduced-motion case is explicit.** Under the emulation the swap is instantaneous, so the legacy path's
  behaviour is byte-for-byte what it is today.

#### Files changed

| File | Change |
|---|---|
| `src/controllers/NavigationController.html` | the canvas-scoped visibility swaps route through the shell helper |
| `src/shell/chrome/ChromeMounts.mjs` | only if the helper needs an export for the include-pipeline caller |
| `src/shell/shell.tests.js` | the two tests below |

#### Tests — and what makes them able to fail

- **The legacy path animates.** Drive the legacy transition and assert a canvas animation is running; today it
  fails outright. Mutation proof: restoring the `display: none` line fails it again.
- **Nothing about the step machine changed.** The existing mission-lock and step assertions must pass untouched,
  and a test asserts the visible step after a legacy transition is the step the machine names — the assertion the
  paint change must not be able to break.
- **Non-view chrome is not wrapped.** A test asserts the header-row toggles are still direct `display` writes, so a
  later change cannot animate its way into the header.

#### i18n keys

None.

#### Data, storage and migration

None.

#### Deployment

None.

#### Validation

`npm test`, `node src/shell/shell.tests.js`, `npm run audit:uikit`, `npm run audit:dashboard-ux`,
`npm run audit:god-files` (`NavigationController.html` is size-sensitive), `npm run build` +
`npm run check:public-freshness`.

#### Rollback

Revert the toggles; the legacy path is self-contained and the helper is additive.

#### Non-goals

- Deleting the legacy wizard (a product decision this spec names rather than takes).
- Animating the header/sidebar chrome that is not a view.
- Any change to the step machine, the mission-lock gate or the toasts it fires.

#### Series

Last of the motion group: PR-SEP-49 builds the two-half swap, and this PR is what stops one code path from
opting out of it.

---

### 25.55 PR-SEP-55: One definition per key, and a gate that says so

**Fixes** audit §15 **D80** (C7, C4, C9) · medium · no dependencies · series index: §17 · **spec: §25.55**.

#### Scope

`js/i18n-dict.mjs` ends with one definition per key in each locale, and a new `npm run audit:i18n-dict` fails when a
key is defined twice inside a locale, when the en/es key sets drift, or when a key referenced from source is
defined nowhere.

#### Why

The file declares 5,286 keys per locale and `Object.keys` yields 5,273: **thirteen definitions per locale are
discarded silently**, because a duplicate key in an object literal is legal JavaScript and the last one wins. Nine
of the 26 duplicate pairs disagree about their value, so the shipped string is an accident of insertion order —
`panel.sky.sun` gains a `☀️` while `panel.sky.moon` loses its `🌙`, in both locales, and three Spanish strings keep
whichever gender or case was typed last. The file's own header (`:3-16`) records this exact class as cleaned up in
Phase 57; it returned, and no gate exists to notice. The `…`-vs-`\u2026` pairs date the duplicates to two different
insertion passes.

#### Decided shape

- **The last definition wins in the file, and that value is kept** — no guessing at intent. Where the surviving
  value is the wrong one (`Bueno` vs `Buena`, `Fase Lunar` vs `Fase lunar`; `Moon` vs `🌙 Moon`), the PR corrects it
  explicitly and the table in §15 is the review list.
- **The emoji decision is made once, for the pair.** `panel.sky.sun`/`panel.sky.moon` end with the same shape in
  both locales — either both carry the pictograph or neither — and the chosen shape is subject to §5.1's
  emoji-presentation rule (a text-default pictograph needs U+FE0F).
- **A gate, not a convention.** `scripts/audit-i18n-dict.mjs`, wired into `check:all`/`check:gates` beside the other
  baselined audits, reads `js/i18n-dict.mjs` as a **module** (so the check sees what JavaScript sees) and also scans
  the source text for a second definition of the same key inside one locale block. It fails on: a duplicate inside a
  locale, an en/es key-set difference, and a key referenced from a non-test source file and defined nowhere. The
  first two have a zero baseline (there is no debt to grandfather); the third is baselined from §15 D81's list at 20
  and drops to 0 in PR-SEP-56, exactly like `audit:attr-escaping`.
- **The anti-no-op floor travels with the gate**, per §4.1's precedent: a sweep that finds no keys, or a dictionary
  that fails to import, is a FAILURE rather than a pass, because a detector that silently stops matching looks
  identical to a clean tree.

#### Files changed

| File | Change |
|---|---|
| `js/i18n-dict.mjs` | the 26 duplicates collapsed to one definition each; the nine disagreeing values corrected |
| `scripts/audit-i18n-dict.mjs` | the new gate |
| `scripts/i18n-dict-baseline.json` | the referenced-but-undefined list (20) |
| `scripts/audit-i18n-dict.tests.js` | the gate's self-test |
| `package.json` | `audit:i18n-dict`; added to `check:all` and `check:gates` |
| `public/js/i18n-dict.mjs` | regenerated by `npm run build` |

#### Tests — and what makes them able to fail

- **The gate's self-test** (run through `npm test` discovery) constructs a dictionary with a duplicate key, with an
  es-only key, and with a referenced-but-undefined key, and asserts each is reported; and asserts a clean
  dictionary passes. It also asserts the module-import path is used, so a refactor of the file's shape cannot turn
  the gate into a no-op.
- **A live assertion** that `Object.keys(dict.en).length === Object.keys(dict.es).length` and that the
  source-declared count equals the runtime count — the measurement §15 used, turned into a test.
- **A regression test for the pair**: `panel.sky.sun` and `panel.sky.moon` resolve to strings whose emoji
  presence matches.
- **Mutation proof**: re-inserting one of the nine duplicate pairs must fail the gate (measured before/after, the
  numbers recorded in the PR body).

#### i18n keys

No new keys. This PR changes the values of nine keys and deletes 26 duplicate definitions; every key keeps its
name, so no call site moves.

#### Data, storage and migration

None. The dictionary is a static module; there is no persisted copy and nothing to migrate. A user whose device has
an older bundle keeps the older strings until the next load.

#### Deployment

None beyond the normal build: `npm run build` regenerates `public/js/i18n-dict.mjs`, and
`npm run check:public-freshness` must pass. The gate is added to the composite checks, so the pipeline that runs
`check:gates` enforces it from the next run.

#### Validation

`npm test` · `npm run lint` · `npm run audit:i18n-dict` (must report 0 duplicates, 0 drift, 20 referenced-but-undefined
until PR-SEP-56) · `node scripts/ai-validate.mjs js/i18n-dict.mjs` · `npm run check:public-freshness` ·
`npm run audit:dashboard-ux` (the dashboard's own keys are the ones most duplicated).

#### Rollback

Revert the commit; the dictionary is content, so nothing depends on the new state. The gate is additive and
removing it restores the previous behaviour exactly.

#### Non-goals

Consolidating the two per-view inline dictionaries into this file; removing keys defined but never referenced;
translating anything into a third locale; changing the resolution rules in `js/i18n-bridge.mjs`.

#### Series

Depends on nothing. PR-SEP-56 uses this gate's referenced-key half; §15 D81 is its finding.

---

### 25.56 PR-SEP-56: The twenty strings the dictionary never received

**Fixes** audit §15 **D81** (C9, C5, C8) · medium · depends on PR-SEP-55 (the gate) · series index: §17 ·
**spec: §25.56**.

#### Scope

The 20 fixed-string keys §15 D81 lists are defined in both locales, so no live surface falls back to English on a
Spanish device; the gate from PR-SEP-55 drops its baseline from 20 to 0.

#### Why

Every one of the twenty is referenced from a live surface and defined in no dictionary — neither
`js/i18n-dict.mjs`, nor a per-view inline dictionary, nor the built `public/index.html` (verified three ways, §15
D81). Because each call site passes an English fallback and both resolution paths honour it, the failure is
invisible: the Spanish UI simply reads English on the Crew panel, the Skytime elevation chart, the Achievements
panel, the shared trip-history card, the Gear Optimizer's category filter and closet badge, the Pitch and Weather
Timeline stale states, the Active Trip's all-days tab, the gear-category empty state and the Gear Pack's three
recommendation lines. Six of the twenty belong to two late-added "stale trip window" states and three to the Gear
Pack — the gaps cluster where a feature pass added copy without opening the dictionary.

#### Decided shape

- **The keys are added under the names the call sites already use.** No call site is renamed: the key is the
  contract a translator and a `data-i18n` attribute both read, and §15's table is the exact list.
- **Each value is the call site's own English literal**, so the English UI does not change in the same commit that
  fixes the Spanish one. Where the literal is a sentence with a placeholder, the Spanish value uses the same
  `{name}`/`{n}` placeholder tokens (the interpolation rules are `js/i18n-bridge.mjs:196-231`).
- **The two `staleTrip` families share one naming shape.** `widget.pitch.stale.*` and
  `widget.weatherTimeline.stale.*` already agree; the added keys keep that, so a translator sees one pattern rather
  than two.
- **Nothing is deleted.** The English fallback stays at every call site: it is the visible-degradation contract §15
  records under "what a repair must not break".

#### Files changed

| File | Change |
|---|---|
| `js/i18n-dict.mjs` | 20 keys × 2 locales |
| `scripts/i18n-dict-baseline.json` | the referenced-but-undefined list drops 20 → 0 |
| `public/js/i18n-dict.mjs` | regenerated |

#### Tests — and what makes them able to fail

- **The gate itself is the test**: with the baseline at 0, any new referenced-but-undefined key fails, and the
  self-test from PR-SEP-55 already proves the check reports one.
- **A focused test per family** resolves each of the twenty through the same helper its surface uses
  (`_t`/`S.t`/`tdResolveBadgeText`) with locale `es` and asserts the result is not the English literal. Without the
  dictionary entry the assertion fails — that is the mutation.
- **A Spanish render of the two widget stale states** (Pitch + Weather Timeline) asserts the Spanish strings reach
  the DOM, because those two are `title` attributes and the text walker's attribute path is a separate code path
  from `textContent`.

#### i18n keys

The twenty keys named in §15 D81, added in `en` and `es`.

#### Data, storage and migration

None.

#### Deployment

None beyond `npm run build`. Both locales ship in the same module, so there is no partial-translation state to
reason about.

#### Validation

`npm test` · `npm run audit:i18n-dict` (baseline 0) · `node scripts/ai-validate.mjs js/i18n-dict.mjs` ·
`npm run check:public-freshness` · `npm run audit:dashboard-ux` · `npm run audit:uikit` (two of the twenty render
inside panel primitives).

#### Rollback

Revert; the affected surfaces return to their English literals exactly as they are today.

#### Non-goals

Auditing the dictionary's coverage surface by surface; adding a third locale; converting the per-view dictionaries
to import the canonical one; changing any existing value.

#### Series

Depends on PR-SEP-55's gate for its proof. §15 D81 is its finding.

---

### 25.57 PR-SEP-57: The token vocabulary has one owner, and a consumed token has a definition

**Fixes** audit §15 **D82** (C4, C2) · medium · no dependencies · series index: §17 · **spec: §25.57**.

#### Scope

The 106 custom properties consumed with no definition are either migrated to the canonical token that means the
same thing, given a token where none exists, or removed with the dead declaration — and
`npm run audit:token-contract` fails when a `var(--x)` has no definition anywhere.

#### Why

A declaration whose value contains an unresolvable `var()` is invalid at computed-value time: the declaration is
dropped and the property takes its inherited or initial value. So a consumed-but-undefined token is not a warning
in a linter — it is a border that does not render, a colour that inherits from wherever the element happens to sit,
a background that is transparent. 106 properties are in that state, the top twenty are the **retired flat palette**
§5.1 forbids adding, and they are shipped: `public/index.html` carries 17 `var(--text-muted)`, 27
`var(--border-subtle)` and 14 `var(--card-border)` occurrences, on surfaces including `TripDialerWidget`,
`NotesWidget`, `JournalFullWidget` and the shell `Footer.html`. Where a canonical token exists the reference is
simply wrong (`--text-muted` → `--text-tertiary`, `--border-subtle` → `--border-strong`); where none does, the
audit cannot tell "missing token" from "inlined value" and this PR decides per case.

#### Decided shape

- **A mapping table is the deliverable, not a sweep.** The PR body carries one row per property: dead name →
  canonical token, or dead name → "no equivalent; value inlined at N call sites", or dead name → "declaration
  removed" (for a rule that is superseded). Review happens on that table, which is why the count is fixed at 106
  rather than "whatever the sweep finds".
- **Migration is a rename with the same computed result.** Every migrated reference must compute to the same
  colour/radius before and after; a token that changes the rendering is a separate decision, recorded as such.
- **Runtime-injected properties are exempt and named.** The scan already distinguishes them (a `setProperty` call
  site or an inline `style="--x:…"`), and the exemption list is written down so the gate can check it.
- **The gate reports, and fails on growth.** `scripts/audit-token-contract.mjs` counts consumed-but-undefined
  properties per file against a baseline that this PR writes at 0, following `audit:attr-escaping` and
  `audit:font-contract`. Its selector set is derived from the sources, not maintained by hand.
- **No new palette.** The migrated values come from `src/styles/styles/_tokens.css`; a migration that needs a new
  token adds it there, next to its siblings, and says so.

#### Files changed

| File | Change |
|---|---|
| `src/styles/styles/_tokens.css` | any token the mapping needs and does not have |
| ~30 partials, panel CSS and widget modules | the references renamed or the declaration removed |
| `scripts/audit-token-contract.mjs` | the new gate |
| `scripts/token-contract-baseline.json` | the 0 baseline |
| `scripts/audit-token-contract.tests.js` | the gate's self-test |
| `package.json` | `audit:token-contract`; added to `check:all` and `check:gates` |
| `src/styles/Styles.html`, `public/index.html`, `public/styles/theme.css` | regenerated |

#### Tests — and what makes them able to fail

- **The gate's self-test** asserts a consumed-but-undefined property is reported, that a definition anywhere counts
  (including an inline `style="--x:…"` and a `setProperty` call site), and that an empty sweep is a FAILURE rather
  than a pass.
- **A computed-value assertion per migrated family** — the styles suite (or a focused panel test) sets the old and
  new references on the same element and asserts the computed value is identical. This is the test that makes
  "migration is a rename" falsifiable; without it a wrong token ships silently, which is the bug being fixed.
- **`src/styles/styles.tests.js` keeps its unscoped-default rule** and does not need to change; the new gate is
  additive and must not duplicate it.

#### i18n keys

None.

#### Data, storage and migration

None — but note the one state that outlives a deploy: a **user-saved custom theme** may set a retired property name
on `:root`. The scan's exemption list records whether any saved-theme writer does, and if it does, the migration
keeps the old name as an alias rather than deleting it.

#### Deployment

`npm run sync:styles` then `npm run build`; `npm run check:public-freshness` must pass, and the visible check is the
four surfaces §15 D82 names (a Trip Dialer widget, a Notes widget, the Journal widget, the shell footer).

#### Validation

`npm test` · `npm run lint` · `npm run audit:token-contract` · `npm run audit:uikit` · `npm run audit:dashboard-ux` ·
`npm run sync:styles` · `npm run build` · `npm run check:public-freshness` · `npm run check:mirror-pairs`.

#### Rollback

Revert; each reference returns to the dead name and to its current (inherited/initial) rendering, which is the
state being fixed. Because the migration is a rename, a partial revert is coherent file by file.

#### Non-goals

Re-designing any surface; deleting the many per-selector `prefers-reduced-motion` blocks (§14's territory);
introducing a CSS-in-JS token system; renaming a token that resolves today.

#### Series

Depends on nothing. PR-SEP-56 is unrelated; the two may land in either order.

---

### 25.58 PR-SEP-58: One reader and one format for a sky event's date

**Fixes** audit §15 **D83** (C6, C4) · medium · no dependencies · series index: §17 · **spec: §25.58**.

#### Scope

`data-event-date` has one documented format and four consumers read it through one helper; a value written in the
other format is either migrated at the writer or refused loudly instead of parsing to 1970 or `Invalid Date`.

#### Why

Two panels write the same attribute under the same name and disagree about its contents — Celestial writes
`ef.date.getTime()` (epoch ms) and parses with `parseInt` (`CelestialOutlookPanel.mjs:3022-3023`), Skytime writes
`'YYYY-MM-DDThh:mm:00Z'` and parses with `new Date(str)` or `.slice(0, 10)`
(`SkytimePanel.mjs:1138,1155`). Each reader's parse of the other's value fails, and the failure modes are measured:
a Skytime string read by Celestial's parser is **2026**, hence `1970-01-01T00:00:02.026Z` on the calendar; a
Celestial epoch string read by Skytime is **Invalid Date**, hence a `dates=NaN…` URL; `.slice(0, 10)` of an epoch
string hands the trip designer `startOverride: '1790722800'`. No current click crosses the two handlers, so this is
a contract defect with a demonstrated failure mode — which is the reason to fix it now, while the attribute has
exactly two writers.

#### Decided shape

- **Epoch milliseconds is the format**, because it is the one that survives a timezone change without shifting
  (a calendar instant is absolute) and because `CelestialOutlookPanel`'s three writers already use it.
- **One reader, `readSkyEventDate(btn, { getTarget })`**, lives with the other shared sky helpers, returns a `Date`
  or `null`, and is the only parse of `data-event-date` in the app. It accepts a legacy ISO string (so a cached
  panel's older markup still works for one release) and logs the deprecated shape through the sanctioned seam rather
  than failing silently.
- **Skytime's writers migrate to `getTime()`**; its two readers (`_openSkyGoogleCalendar`, `_planSkyTrip`) call the
  shared reader. `_planSkyTrip` takes the date it needs from the returned `Date` (PR-SEP-59's helper), not from
  `.slice(0, 10)`.
- **A malformed value is refused, not coerced**: `readSkyEventDate` returns `null`, and both handlers fall back to
  "no date" behaviour (today) instead of building a `NaN` URL.
- **The attribute's format is stated where it is written**, in the same comment block that names the two writers,
  so the next consumer does not have to infer it.

#### Files changed

| File | Change |
|---|---|
| the shared sky helper module | `readSkyEventDate` |
| `src/panels/SkytimePanel.mjs` | writers emit epoch ms; both readers use the helper |
| `src/panels/CelestialOutlookPanel.mjs` | both readers use the helper |
| the relevant `*.tests.js` | the contract tests below |

#### Tests — and what makes them able to fail

- **A matrix test**, one row per (writer, reader) pair: an epoch value and a legacy ISO value are each read by the
  shared helper and produce the intended `Date` (or `null`), never 1970 and never `Invalid Date`. This is exactly
  the assertion today's code fails, and it is why the test is written before the migration.
- **A "no second reader" test** greps the two panels for a direct `new Date(`/`parseInt(` on `data-event-date` and
  fails if one returns — the same shape as `audit:coordinate-pair-ownership`'s ownership check (§4.1), which this
  change is deliberately modelled on.
- **A click-through test** per panel: the button in a rendered panel produces the URL the helper implies, so a
  handler that stops calling the helper is caught.

#### i18n keys

None.

#### Data, storage and migration

Only the in-flight value on an already-rendered button (a legacy ISO string); the reader accepts it, so no
persisted state and no migration step. Nothing is written to storage by this path.

#### Deployment

None beyond `npm run build`. If a cached service-worker bundle is serving an older panel, the legacy-format
acceptance covers the one release in between (§12's cache version is unaffected).

#### Validation

`npm test` · `npm run lint` · `node scripts/ai-validate.mjs src/panels/SkytimePanel.mjs` ·
`npm run audit:uikit` · `npm run audit:dashboard-ux` (Skytime/Celestial cards are panel surfaces) ·
`npm run check:public-freshness`.

#### Rollback

Revert; each panel returns to parsing its own shape, which is the status quo. The legacy acceptance is additive and
can stay or go with the revert.

#### Non-goals

Merging the two panels' click handlers; changing what an event's date *means*; touching the calendar URL builder
(PR-SEP-59); adding a timezone picker.

#### Series

Independent of PR-SEP-59; the two touch the same two files and are best landed together, but neither requires the
other.

---

### 25.59 PR-SEP-59: A calendar window is built from instants, not from local parts stamped UTC

**Fixes** audit §15 **D84** (C6, C3) · medium · no dependencies · series index: §17 · **spec: §25.59**.

#### Scope

Both *add to calendar* handlers build their Google Calendar window from one shared helper that produces true UTC
instants; Skytime's *Plan Trip* derives its `startDateOverride` from the **local** date; and the end of the window
rolls the date in both.

#### Why

Both handlers read local components and append a literal `Z`, so every entry is labelled UTC while carrying a local
wall clock — the measured result is the same 23:00 event landing at 16:00 in Los Angeles, 23:00 in UTC and 01:00
the next day in Madrid, and a noon event shifting by exactly the device offset (`20260929T050000Z` in Los
Angeles). The two handlers then disagree about the end of the hour: Celestial adds 3,600,000 ms to the instant and
therefore rolls the date, while Skytime computes `(getHours() + 1) % 24` on the same date and therefore cannot —
so **in UTC at 23:00 Skytime's window inverts** (`END ≤ START`), which is a negative-duration event. Skytime's
*Plan Trip* has a third instance one step earlier: `:544` takes the day from `toISOString().slice(0, 10)` (UTC)
and the hour from a local label, so west of UTC after 17:00 local the planned trip starts a day late before any
handler runs.

#### Decided shape

- **One helper, `skyEventWindow(date, { minutes = 60 })`**, returns `{ start, end }` as **UTC instants** formatted
  for Google Calendar (`YYYYMMDDTHHmmssZ` via `toISOString`). Both handlers call it; neither formats a date itself.
- **A local event stays local on the user's side and absolute in the URL.** The helper takes the instant and
  formats it in UTC — the entry then appears at the event's own local time for a user in the same timezone, and at
  the correct absolute moment for anyone else. No timezone is assumed beyond the `Date` it is given.
- **Skytime's day comes from the same local date as its hour.** `_planSkyTrip`'s `startDateOverride` is built from
  the local `getFullYear/getMonth/getDate` of the event's instant (after PR-SEP-58's reader), never from
  `toISOString().slice(0, 10)`.
- **The rollover is the helper's, and it is tested at midnight.** `end` is derived from `start + minutes`, so the
  date rolls by construction and the `% 24` arithmetic disappears.
- **An unknown/absent date keeps today's behaviour** (a window at the current instant), which is what both handlers
  already do when the attribute is missing.

#### Files changed

| File | Change |
|---|---|
| the shared sky helper module | `skyEventWindow` |
| `src/panels/SkytimePanel.mjs` | `_openSkyGoogleCalendar`, `_planSkyTrip` |
| `src/panels/CelestialOutlookPanel.mjs` | `_openCelestialGoogleCalendar`, and its trip-planning twin |
| the relevant `*.tests.js` | the timezone matrix below |

#### Tests — and what makes them able to fail

- **A timezone matrix**, run with the process timezone pinned per case (`TZ=UTC`, `TZ=Europe/Madrid`,
  `TZ=America/Los_Angeles`): a 23:00 local event yields `END > START` and a start that corresponds to the same
  instant in every zone; a 23:30 event rolls into the next day. Today's code fails the UTC 23:00 case outright
  (`END ≤ START`), which is the mutation this test is written to catch.
- **A "no local component in a URL" test**: the URL builder must not call `getHours`/`getDate`/`getMonth`/
  `getFullYear`; asserted against the module's own source so a future handler cannot reintroduce the mixing.
- **A Plan Trip test** that a 19:00–23:59 local event produces today's local date west of UTC, not tomorrow's —
  the exact case the current UTC-day construction gets wrong.
- **A no-second-rollover test**: the `% 24` expression must not return, asserted by source scan.

#### i18n keys

None.

#### Data, storage and migration

None. `startDateOverride` is passed in memory to the designer; no persisted date changes shape, and no existing
saved trip is rewritten.

#### Deployment

None beyond `npm run build`. The change is observable only in a newly created calendar link or a newly planned
trip's start date.

#### Validation

`npm test` (with the three timezone cases) · `npm run lint` · `node scripts/ai-validate.mjs src/panels/SkytimePanel.mjs` ·
`npm run audit:uikit` · `npm run check:public-freshness`. The visible check is the pair of calendar buttons plus one
*Plan Trip* in a non-UTC timezone.

#### Rollback

Revert; both handlers return to their current arithmetic. The window's format is the only thing other systems see
(Google Calendar), and both old and new values are valid `dates=` strings, so no consumer breaks in either
direction.

#### Non-goals

Adding a timezone selector or an event-duration control; changing the event *names*; unifying the two panels'
visual design; altering the app's local-time display anywhere except the two handler internals.

#### Series

Independent of PR-SEP-58; land together where possible, since both touch the same two panels' date handling.

---

### 25.60 PR-SEP-60: The class document parses — and the store's bridge lands

**Fixes** audit §16 **D85** (C3, C4) · **blocker** · no dependencies · series index: §17 · **spec: §25.60**.

#### Scope

`export default` survives the classic-include strip, the gear-closet store's bridge is assigned after the
declaration it reads, and a build assertion fails when any inlined classic script does not parse.

#### Why

`public/index.html:32921` ships the line `default gearClosetStore;` inside a classic `<script>` opening at
`:32787`. The browser reports `Unexpected token 'default'` and the whole block never runs, so
`window.gearClosetStore` is never assigned; `src/panels/GearClosetPanel.mjs:61` then returns `null` and every
write takes the hand-rolled fallback at `:72-80` — the two-keys-written-apart shape the store was created to
replace, which the file itself describes as the cause of "deleted all 67 items, the app confirmed it, and 53 were
back on the next open" (`:52-58`). The app's fatal-error path runs on every load
(`[globalShowErrorOverlay] globalShowSharedModal missing — error: Unexpected token 'default'`,
`src/utils/GlobalCore.html:1199`/`:1260`) and is saved from showing a dialog only by boot order. The stripper is
`server/legacy/template-strip-helpers.mjs:305-312`, whose rule keeps the declaration and drops the keyword —
correct for `export const`, a SyntaxError for `export default` — and `server/build-legacy-pipeline.js:501-502`
records the class as already fixed. It is not: the fix consolidated the buggy helper. Separately, the source
assigns the bridge **before** `export const gearClosetStore = …`
(`src/stores/gearClosetStore.mjs:131-134`), so the assignment throws inside the temporal dead zone and the
`catch (_)` swallows it — the bridge would still be dead with the syntax fixed.

#### Decided shape

- **The stripper handles `export default` explicitly**: `export default <expr>;` becomes a wrapped assignment or is
  dropped with the name preserved where the include needs it; `export default function`/`class` keep the
  declaration. A unit test asserts the transformation for every form the pipeline documents
  (`export const/var/let/function/class/default/async function` and `export { … }`).
- **The store's bridge moves below its declaration**, next to the other sanctioned window bridges, and the class
  loses nothing: `window.gearClosetStore` is assigned once, after the object exists.
- **A build gate parses what it ships.** `scripts/check-inline-script-parse.mjs` walks the built HTML, collects
  every classic inline `<script>` block and compiles each one (`new vm.Script`), failing on the first SyntaxError
  with the artifact, the block's opening line and the message. This is the assertion that makes a dead block
  impossible to ship again, and it belongs in `check:all`/`check:gates` beside `check-inline-scripts`.
- **The panel's fallback stays.** It is correct for the window in which the store genuinely is not loaded; the
  fix is that the store's path becomes the one that runs, not that the guard is deleted.

#### Files changed

| File | Change |
|---|---|
| `server/legacy/template-strip-helpers.mjs` | `stripEsmKeywords` handles `export default` |
| `server/build-legacy-pipeline.js` | the comment that claims the class is closed is corrected |
| `src/stores/gearClosetStore.mjs` | the bridge moves after the declaration |
| `scripts/check-inline-script-parse.mjs` | the new gate |
| `scripts/check-inline-script-parse.tests.js` | its self-test |
| `package.json` | the gate wired into `check:all` and `check:gates` |
| `public/index.html` | regenerated (`npm run build`) |

#### Tests — and what makes them able to fail

- **The stripper's unit test** covers `export default x;` and asserts the output parses — the current helper's
  output does not, which is the mutation.
- **The build gate's self-test** feeds it a block containing `default x;` and asserts it reports the artifact and
  line; and asserts an empty/blank artifact is a FAILURE rather than a pass, so a walker that stops matching cannot
  look like a clean tree.
- **A live assertion the bridge lands**: after boot in the built app, `typeof window.gearClosetStore === 'object'`
  and `window.gearClosetStore.write` is a function. Today's build fails this.
- **A behavioural test for the symptom**: delete-then-reopen on the closet keeps the deletion in place
  (`GearClosetPanel`'s own regression, re-run against the built artifact).
- **`npm run build` still passes `check:public-freshness`** after the fix, so the regenerated block is stamped.

#### i18n keys

None.

#### Data, storage and migration

None — but the *runtime* behaviour of `td_gear_closet` / `trip_dialed_master_gear_cache` changes from the fallback
writer to the store. Both write the same pair in the same order, so no stored value changes shape and no migration
is needed; the difference is that one owner writes them atomically instead of two call sites writing them apart.

#### Deployment

None beyond `npm run build`. The gate protects future builds; the behaviour change is visible on the first load
after deploy (the closet's writer becomes the store).

#### Validation

`npm test` · `npm run lint` · `node scripts/check-inline-script-parse.mjs` · `npm run build` ·
`npm run check:public-freshness` · `npm run build:plugins` (unchanged) · manual: open the Gear Closet, delete an
item, reopen the panel, confirm it stays deleted.

#### Rollback

Revert. The store reverts to its dead state and the panel to its fallback, which is the status quo — no data
migration is involved in either direction.

#### Non-goals

Rewriting the include pipeline; removing the panel's fallback; changing `GearPackCore`'s ownership of the pack keys
(AGENTS.md §4.3); the rest of the classic-inline surface (that is the GAS-style sunset, §4.6).

#### Series

Independent, and first — it is the only spec in §16 that repairs a user-visible defect.

---

### 25.61 PR-SEP-61: The app compresses what it serves

**Fixes** audit §16 **D86** (P1) · high · no dependencies · series index: §17 · **spec: §25.61**.

#### Scope

Express negotiates and applies compression for the document and the static surface, the runbook requires it, and a
request test asserts it.

#### Why

Measured on the app's own server: navigation `decodedBodySize == encodedBodySize == 9,272,490` (ratio **1.0**), and
the 228 boot sub-resources behave the same. The boot document compresses to **2,282,589** bytes with gzip -9
(**−75.4%**) and **1,639,096** with brotli -11 (**−82.3%**) — it is 72% inline script text and 30% inline style
text, which is the content compression is designed for. `server/bootstrap/middleware.mjs` has no compression
middleware at all, and `docs/runbooks/production-deploy.md` requires a TLS-terminating proxy (`:13`) without ever
requiring it to compress (`:33-40`'s checklist covers Turnstile, `trust proxy` and bots). So the app's payload
depends on an unstated property of infrastructure it does not configure, the tests cannot see the loss, and the
failure mode is a 4.5× heavier boot with no error anywhere.

#### Decided shape

- **The app compresses its own responses** rather than relying on a proxy: a compression middleware mounted before
  the static mounts, preferring brotli where the client accepts it and falling back to gzip, with a size floor so
  tiny responses are untouched.
- **The session-gated document is compressed safely**: cookie-authenticated responses keep their existing cache
  semantics, and `Vary: Accept-Encoding` is set so a shared cache cannot hand a compressed body to a client that
  did not ask for one.
- **Nothing about the API's JSON semantics changes** — the same bytes, negotiated.
- **The runbook states what the proxy must still do** and the deploy checklist gains the assertion, so a proxy that
  strips `Accept-Encoding` is a documented misconfiguration rather than an invisible tax.
- **A test asserts the contract, not the library**: a `GET /` with `Accept-Encoding: br, gzip` returns a
  `Content-Encoding` and a body smaller than the uncompressed artifact; with neither, it returns identity.

#### Files changed

| File | Change |
|---|---|
| `server/bootstrap/middleware.mjs` | the compression middleware, mounted before the static routes |
| `package.json` | the dependency (a maintained compression module) |
| `server/bootstrap.tests.js` | the negotiation tests |
| `docs/runbooks/production-deploy.md` | the checklist/runbook lines |
| `server/security-baseline`-adjacent notes | recorded if the middleware interacts with the CSP/headers set |

#### Tests — and what makes them able to fail

- **A negotiation test** (brotli accepted, gzip accepted, neither accepted) asserting the header and that the
  compressed body is smaller than the raw artifact — today's server fails all three by sending no
  `Content-Encoding`.
- **A `Vary` assertion** on the document response.
- **A "no double compression" test** with a pre-compressed artifact, so a future static pipeline that stores `.br`
  files cannot be compressed again.
- **A size floor test**: a small JSON error body is not compressed.

#### i18n keys

None.

#### Data, storage and migration

None.

#### Deployment

A new runtime dependency, so the container's install step must include production dependencies; the proxy's
behaviour does not need to change (the app now does it itself, and a proxy that also compresses is harmless because
the app's output is already encoded and the middleware skips an encoded response).

#### Validation

`npm test` · `npm run lint` · `node scripts/ai-validate.mjs server/bootstrap/middleware.mjs` ·
`npm run audit:server-routes` · `npm run check:gates`. Measured check: `curl -H 'Accept-Encoding: br' -sI /` shows
`Content-Encoding: br` and a body ≈1.6 MB.

#### Rollback

Remove the middleware; the server returns to identity encoding exactly as it is today. No client depends on the
header (the app has no cached compressed artifact), so the rollback is free in both directions.

#### Non-goals

Adding a CDN or a build-time static server; changing the document's size or structure (that is D87's and the
GAS-style sunset's business); caching policy (PR-SEP-63).

#### Series

Independent; pairs naturally with PR-SEP-63 (both are about what the server sends) but requires neither.

---

### 25.62 PR-SEP-62: Panels and widgets load when they are opened, and a boot budget keeps it that way

**Fixes** audit §16 **D87** (P1, P2) · high · depends on PR-SEP-61 for the measurement baseline only · series
index: §17 · **spec: §25.62**.

#### Scope

A boot budget gate names the current cost, and the panel and widget surfaces behind the shell's own seams become
lazily loaded so the budget can fall.

#### Why

A cold boot fetches **186** JavaScript modules totalling **7,698,712** bytes before anything is interactive —
71 widget modules (3,728,472 bytes), 110 root modules (3,336,244), and two panel modules (582,264) that include
`MapPanel.mjs` at **428,578** bytes and `GearOptimizerPanel.mjs` at **417,853** — neither of which is open. On top
of that the document inlines 4,408,956 bytes of module text and 2,128,735 bytes of classic script, so the browser
parses **119 scripts and 13,161 CSS rules** and builds **1,817 DOM elements** before first interaction. There is no
lazy boundary anywhere in the boot path, while `td_widget_visibility` (AGENTS.md §4.3) already knows which widgets
are actually on the dashboard.

#### Decided shape

- **A boot budget gate first, a refactor second.** `scripts/audit-boot-budget.mjs` records, per built artifact, the
  inline bytes, the module count and the module bytes — the numbers §16 measured — in a baseline, and fails on
  growth (the `audit:font-contract` / `audit:token-contract` shape). It runs against `public/` after a build, so it
  measures what ships.
- **Panels load on first mount, behind `InspectorSlot`.** The panel module is fetched when the slot mounts it, with
  the shell's existing loading state; the panel interface (`mount`/`refresh`/`unmount`, `beforeShellNav`) is
  unchanged, so no panel needs to know it is lazy.
- **Widgets load on first paint of their slot**, in the order the registry already arranges them, and a widget whose
  slot is not visible is not fetched.
- **The dictionary stays a module but stops being a monolith at boot**: `js/i18n-dict.mjs` (759,045 bytes) is
  fetched when a surface resolves a key it does not have locally — the boot path's own keys come from the inline
  dictionary the shell already merges (`src/views/index-shell.html:1291-1323`).
- **Nothing is fetched twice, and nothing is fetched to be thrown away**: a module already fetched is never
  re-fetched on remount, and the boundary is by surface, not by heuristic.
- **The two panel modules are the proof, not the point.** The PR reports the measured fall in boot bytes per
  artifact rather than claiming a percentage.

#### Files changed

| File | Change |
|---|---|
| `scripts/audit-boot-budget.mjs` | the new gate |
| `scripts/boot-budget-baseline.json` | the baseline, written from the current build |
| `src/shell/InspectorSlot.mjs` | lazy panel-module resolution behind the existing seam |
| the panel registry / widget registry | lazy resolution + cache |
| `package.json` | the gate wired into the checks |
| `public/**` | regenerated |

#### Tests — and what makes them able to fail

- **The gate's self-test** adds a module to a fixture and asserts the count/bytes regression is reported.
- **A mount test** asserts opening a panel resolves exactly one module fetch, that a second open resolves none, and
  that `mount`/`unmount`/`beforeShellNav` still run in the panel contract's order.
- **A visibility test** asserts a widget whose slot is hidden is not fetched, and that showing it fetches once.
- **A measured before/after** recorded in the PR body: boot module count and bytes, from
  `.freebuff/perf-boot-measure.cjs`'s methodology, run against the built app before and after.

#### i18n keys

None.

#### Data, storage and migration

None.

#### Deployment

None beyond `npm run build`; the gate runs in `check:gates`.

#### Validation

`npm test` · `npm run lint` · `npm run audit:boot-budget` · `npm run audit:shell-module-imports` (a new by-path
module request must still be answerable in dev — AGENTS.md §1.2's four-sided rule) · `npm run build` ·
`npm run check:public-freshness`.

#### Rollback

Revert; the boot path returns to eager fetching and the gate's baseline is removed with it.

#### Non-goals

Splitting the inline classic scripts (the GAS-style sunset); changing the widget registry's placement/visibility
contract; adding a bundler.

#### Series

Depends on PR-SEP-61 only for a comparable baseline (compression changes the bytes, not the counts).

---

### 25.63 PR-SEP-63: One static-asset policy, and the paths that need it get it

**Fixes** audit §16 **D88** (P4) · medium · no dependencies · series index: §17 · **spec: §25.63**.

#### Scope

Every `express.static` mount takes its options from one place, build artifacts that can be immutable are
content-hashed, and the two mounts whose contents change under a stable name get a policy that matches that fact.

#### Why

`server/bootstrap/middleware.mjs` mounts `/assets` (`:124-126`), `/js` (`:127`) and `/vendor` (`:169`) with **no
options at all** — no `maxAge`, no `immutable`, no `Cache-Control` — while `/fragments` (`:202-205`) and `/styles`
(`:207`) carry `{ maxAge: '1y', immutable: true }`. So the 7.7 MB module graph and every font and artwork asset
are served with no policy (Express's `ETag`/`Last-Modified` make a repeat visit 186 conditional round-trips rather
than 186 downloads), and the strongest possible policy is attached to the two artifact families whose **content
changes between builds without changing their filename** — `fragments/*.html` and `public/styles/theme.css`, exactly the
pair `check:public-freshness` exists to police. The policy is not just missing where it is needed; it is inverted.

#### Decided shape

- **One helper, `staticOptions(kind)`**, returns the options for each mount, so a new mount cannot be added without
  deciding its policy (the same "one owner for a decision" shape AGENTS.md §4.1 asks for).
- **Hashed artifacts are immutable, for a year.** `public/js/**`, `public/assets/**` and `public/vendor/**` get a
  content hash in their emitted filename (or a build-stamped query the pipeline controls) and then
  `maxAge: '1y', immutable: true`.
- **Unhashed artifacts are revalidated, deliberately.** `fragments/*` and `public/styles/theme.css` keep their names, so
  they get `no-cache` (revalidate every time) rather than `immutable: true` — the current setting is the dangerous
  half of this finding, because a stale fragment served as immutable is a change that never arrives.
- **The document keeps its session-correct semantics** and is not cached publicly.
- **`check:public-freshness` and `check:mirror-pairs` stay green** — the hashing touches emitted names, so the
  freshness map (AGENTS.md §1.2) must record them, and that is part of the change rather than a follow-up.

#### Files changed

| File | Change |
|---|---|
| `server/bootstrap/middleware.mjs` | one options helper; every mount declares a kind |
| the build/pipeline that emits `public/js/**`, `public/assets/**`, `public/vendor/**` | content-hashed names |
| `scripts/public-freshness-map.mjs`, `scripts/public-freshness-manifest.json` | the hashed pairs |
| `vite.config.mjs` | hashed emit, where the mirror list is declared |
| `server/bootstrap.tests.js` | the header assertions |

#### Tests — and what makes them able to fail

- **Per-mount header tests**: a hashed artifact responds `Cache-Control: public, max-age=31536000, immutable`; a
  fragment responds with a revalidating policy and a changed fragment is re-fetched; the document responds with the
  session-correct policy.
- **A "new mount must declare a kind" test** — the helper throws on an unknown kind, so an added mount without a
  policy fails the suite rather than silently shipping none.
- **A stale-fragment test**: build, fetch, rebuild the fragment, fetch again, assert the second response is the new
  content (this is the assertion the current `immutable: true` on `/fragments` would fail).

#### i18n keys

None.

#### Data, storage and migration

None for the user; build outputs are renamed, so the freshness manifest is regenerated in the same commit.

#### Deployment

The hashing changes emitted filenames, so the deploy must ship `public/` atomically with the code that references
it (the normal `npm run build` + deploy path). A half-deployed pair is the one risky state, and it is why the
manifest is part of the same commit.

#### Validation

`npm test` · `npm run check:mirror-pairs` · `npm run check:public-freshness` · `npm run audit:static-surface` ·
`npm run build` · `npm run check:gates`.

#### Rollback

Revert; the mounts return to their current options and the emitted names to their current shape. Because the change
only affects response headers and file names, no stored state is involved.

#### Non-goals

A CDN, a service-worker cache change (§12 owns that), or changing what the offline layer caches.

#### Series

Independent. PR-SEP-61 is complementary (encoding vs caching) and the two can land in either order.

---

### 25.64 PR-SEP-64: The boot sequence asks each question once

**Fixes** audit §16 **D89** (P4) · medium · no dependencies · series index: §17 · **spec: §25.64**.

#### Scope

Identical boot requests collapse to one in-flight request per endpoint, with a test that fails on a concurrent
duplicate.

#### Why

Measured in the first second of a boot: `/api/rpc` **6×** (780, 877, 877, 877, 878, 952 ms), `/api/auth/preferences`
**5×** (717, 717, 804, 810, 908), `/api/auth/check` 2×, `/api/health` 2× (both at **593 ms**), and
`/api/auth/api-key-status` 2×. Four RPC calls fire within one millisecond of each other, and two pairs fire in the
*same* millisecond — requests issued with no intervening state change cannot return different answers, so they are
pure duplicate work and extra round-trips before first paint. The repo already owns this decision for reads: §12's
`cached-rpc` and `api-endpoint-policy` classify every endpoint as `cache`/`silent`/`live`.

#### Decided shape

- **Single-flight per (method, args) for the boot window.** A second identical read while the first is in flight
  joins it rather than issuing a request; the classification comes from the existing policy registry, so `live` is
  still live and only *concurrent duplicates* collapse.
- **The health probe is answered once.** The two same-millisecond `/api/health` calls come from two seams; one
  becomes the caller of the other, or both read one in-flight probe.
- **Preferences are read once at boot and invalidated on change** — a write to preferences marks the boot read
  stale rather than leaving a cache that lies.
- **The instrumentation is what proves it.** `audit:boot-budget` (PR-SEP-62) or a dedicated counter records the
  boot request list, so the assertion is a count and not a claim.

#### Files changed

| File | Change |
|---|---|
| the boot callers that issue the duplicate reads (auth check, preferences, api-key-status, health, RPC bootstrap) | routed through the single-flight seam |
| `js/cached-rpc.mjs` / its policy registry | the single-flight entry point and the `live` exception |
| the boot-budget gate | the boot request census |
| the affected `*.tests.js` | the assertions below |

#### Tests — and what makes them able to fail

- **A concurrent-duplicate test** per endpoint: two calls issued in the same tick produce one network request and
  two resolved values.
- **A `live` test**: an endpoint classified `live` still issues two requests when called twice — the fix must not
  turn a live read into a stale one.
- **An invalidation test**: a preferences write after boot causes the next read to hit the network.
- **A census test**: the boot request list contains no endpoint twice within the same millisecond (the exact shape
  measured), and the assertion is by count.

#### i18n keys

None.

#### Data, storage and migration

None; this is in-flight deduplication, not persistence.

#### Deployment

None.

#### Validation

`npm test` · `npm run lint` · `npm run audit:server-routes` (no route changes) ·
`.freebuff/perf-boot-measure.cjs` re-run, whose `resources.apiCalls` list is the before/after evidence.

#### Rollback

Revert; the seams return to un-coordinated calls.

#### Non-goals

Caching responses on disk; changing what any endpoint returns; rate limiting.

#### Series

Independent. Its census half reuses PR-SEP-62's gate if that lands first.

---

### 25.65 PR-SEP-65: Idle costs nothing, and one dispatcher owns the keyboard

**Fixes** audit §16 **D90** (P3, C5) · medium · no dependencies · series index: §17 · **spec: §25.65**.

#### Scope

Boot's timers are owned by one registry that schedules the work actually needed, and the 46 document-level
`keydown` listeners become one dispatcher with the same per-shortcut behaviour.

#### Why

Boot creates **21 intervals** (`1000`×3, `8000`×3, `30000`×4, `60000`×3, `1800000`, plus `150`, `200`×2, `2000`,
`4000`, `5000`, `15000`) and **442** listeners, of which **46 are `keydown` on `document`**. Measured over a
6-second idle window with no interaction at all: **33 timer callbacks — 5.5 per second** (the three 1-second
tickers fired 9, 8 and 8 times), plus 9 `requestAnimationFrame` requests. Nothing in that window needed to happen:
no trip is active, no panel is open, and the cost is paid regardless of tab visibility. The 46 keystroke handlers
are a correctness hazard as well as a cost — every keypress dispatches all 46, each free to `preventDefault`, so
their relative order is load-bearing and invisible.

#### Decided shape

- **One ticker registry**: intervals are registered with an owner, a purpose and the visibility/state condition
  under which they should run; a ticker that has nothing to do is not scheduled rather than scheduled and
  early-returning. The registry is the only `setInterval` call site in `src/`/`js/`.
- **Visibility and state gate the work**: a hidden tab and an inactive trip do not run travel-clock or weather
  tickers, which is what the existing `visibilitychange` listeners already observe.
- **One document-level keyboard dispatcher** with a registered shortcut table; each of the 46 handlers becomes a
  registration, `preventDefault` is decided by the table, and the precedence is explicit and tested per shortcut.
- **The measurement is the acceptance**: idle timer fires per second and the document-`keydown` count both drop,
  and both are asserted.

#### Files changed

| File | Change |
|---|---|
| a new ticker registry module | registration, gating, teardown |
| the ~21 `setInterval` call sites | migrated to registrations |
| the 46 `keydown` registrations | migrated to the shortcut table |
| the affected `*.tests.js` | the assertions below |

#### Tests — and what makes them able to fail

- **An idle-work test**: mount the shell, run a fake-timer window, assert zero timer callbacks fire with no trip,
  no panel and a hidden document — today's app fires 5.5/s.
- **A per-shortcut test** for each migrated handler: the shortcut still fires its action once, and a key that must
  not be intercepted is not.
- **A dispose test**: unmounting the shell clears every registered ticker (the panel-cleanup rule, AGENTS.md §6.2).
- **A registry test**: registering the same owner twice does not double-schedule.

#### i18n keys

None.

#### Data, storage and migration

None.

#### Deployment

None.

#### Validation

`npm test` · `npm run lint` · `npm run audit:console` (the registry must not log per tick) ·
`.freebuff/perf-boot-measure.cjs`'s `idle` block re-run for the before/after.

#### Rollback

Revert; the intervals and listeners return to their current owners.

#### Non-goals

Changing what any ticker computes or when a surface refreshes; Web Workers; battery APIs.

#### Series

Independent; the registry is the natural home for PR-SEP-64's boot probe if both land.

---

### 25.66 PR-SEP-66: Stop preloading what the app does not use, and measure the stylsheet

**Fixes** audit §16 **D91** (P1, C9) · low · no dependencies · series index: §17 · **spec: §25.66**.

#### Scope

The two boot `preload` directives for fragments are justified or removed, and the stylesheet's size gets a
measurement and a budget.

#### Why

`src/views/index-shell.html:39-40` preloads `/fragments/all-gear-manager.html` and `/fragments/map-view.html`
`as="fetch"`. The first is **202,013** bytes — the seventh-largest resource of the boot, ahead of
`GearPackCore.mjs` — and §6 D5 already records the legacy All Gear Manager as a **retired surface that still ships
and still warms**. The app pays boot bandwidth for a surface it has replaced. Separately, the CSS membrane:
**119** inline stylesheets, **13,161** rules, **2,711,966** bytes, all parsed before first paint; §14 and §15 each
found work inside it but neither measured its size, which is why it has no budget.

#### Decided shape

- **A preload is justified by a use, and the justification is written at the call site.** Each remaining
  `<link rel="preload">` names the surface that consumes it; `all-gear-manager.html` is removed from the boot path
  (fetch it when something opens it, if anything still does), and `map-view.html` is kept only if the map surface
  can be opened during boot.
- **The removed preload's fragment stays served** — this changes what is fetched at boot, not what exists, so a
  deep link into the legacy surface still resolves.
- **The stylesheet gets a budget, not a refactor**: `audit:boot-budget` (PR-SEP-62) records rule count and style
  bytes alongside the script bytes, so the membrane cannot grow silently. Splitting it by surface is the follow-up
  this PR names rather than performs, because a split is only safe with the measurement first.

#### Files changed

| File | Change |
|---|---|
| `src/views/index-shell.html` | the two preload directives |
| `scripts/audit-boot-budget.mjs`, `scripts/boot-budget-baseline.json` | rule count + style bytes recorded |
| `public/index.html` | regenerated |

#### Tests — and what makes them able to fail

- **A boot-resource test**: the boot's resource list contains no fragment the app does not open (asserted against
  the census from the boot-budget gate); today it contains two.
- **A "preload has a consumer" test**: every `<link rel="preload">` in the shell names a surface, asserted from the
  markup, so a new preload cannot be added without one.
- **A budget test**: style-rule count and style bytes are compared to the baseline and fail on growth.

#### i18n keys

None.

#### Data, storage and migration

None.

#### Deployment

None; the fragment remains served, so no external link breaks.

#### Validation

`npm test` · `npm run build` · `npm run check:public-freshness` · `npm run audit:static-surface` ·
`npm run audit:gas-style` (the fragment remains counted where it already is).

#### Rollback

Revert; the preloads return and boot fetches 202 KB more.

#### Non-goals

Deleting the legacy fragment or its surface (that is §6 D5's removal question); splitting the stylesheet in this PR;
changing what `/fragments` is for.

#### Series

Independent; its budget half depends on PR-SEP-62's gate existing.

---

### 25.67 PR-SEP-67: A delete stops resurfacing — the read half, the boot drain and the boundary

**Fixes** audit §18 **D92, D93, D94** (C2, C3, C10) · high · no dependencies · series index: §17 · **spec: §25.67**.

#### Scope

Every user-facing bulk delete has a read half — something that puts the rows back — and this PR closes the
three that did not have one, plus the boundary sweep their records were missing from.

#### Why

D85's fix (PR-SEP-60, §18 item 20) established the shape: a delete is two halves, the local prune and the
server's confirmation, and any fetch that runs between them sees a server that disagrees. The closet got its
tombstones; the sweep in §18 item 22 found three other surfaces where the same disagreement had no record —
Discovery (whose "server" is an RPC that re-adds anything missing), Favourites (whose cloud answer was applied
unfiltered), and the legacy Saved Locations dialog (whose failure path only toasted). The probe for the
favourites half also found D93, a pre-existing reference error that kept the panel from painting its full view
at all, and D94, the boundary hole in the outstanding-change records those fixes and the gear queue write.

#### Decided shape

- **The read half is a record, and the record's key shape is the reader's.** Discovery's dismissal is keyed by
  `lat.toFixed(3) + ',' + lon.toFixed(3)` — the same cell `_mergeLandmarks` dedupes with — because a second key
  shape is how two readers of one record start disagreeing (AGENTS.md §4.1).
- **Written with the prune, released by the confirmation.** Favourites' filter is released by the same success
  that clears the queue entry, so a row is hidden exactly while its delete is owed; Discovery's record is never
  released by a fetch (there is no server row to confirm) and survives "Clear all".
- **A failed delete is restored, not hidden.** The Saved Locations dialog restores the rows the server still
  has — in their original order, re-saved and re-rendered — because its storage write already persisted the
  optimistic loss.
- **A queue that has no event to wait for is drained on boot.** Favourites' `online`-only trigger becomes one
  attempt per page load (silent on the way in, outcome toast kept).
- **One owner for the status sentence** (D93): `_syncStatusText()` is called where the string is rendered, and
  the duplicate `aria-live` node the grid list emitted is gone.
- **Outstanding-change records are user-owned state.** `td_discovery_dismissed`, `td_fav_pending_sync` and
  `offline_mutations_v1` join `td_gear_closet_tombstones` in both boundary lists; a queued mutation must not
  outlive the session that queued it.

#### Files changed

| File | Change |
|---|---|
| `src/panels/DiscoveryPanel.mjs` | `DISMISSED_KEY` + `_approxCell`/`_readDismissed`/`_saveDismissed`/`_dismissPlaces`; `_bulkDelete` records before the prune; `_mergeLandmarks` skips dismissed cells |
| `src/panels/FavouritesPanel.mjs` | `_withoutPendingDeletes` applied in `_loadPlaces`; `_bootDrained` + silent `_retrySync` in `mount`; `_syncStatusText()` and the grid list's duplicate status line removed |
| `src/views/DialogSavedLocation.html` | `_doBulkDelete` snapshots the pruned rows and restores the failed ones |
| `js/trip-dialed-storage.mjs`, `src/auth/Login.html` | the three records in `USER_OWNED_KEYS` / `LOGIN_RESET_OWNED_KEYS` |
| the four new/extended `*.tests.js`, `e2e/harness.mjs`, `e2e/favourites-delete-pending.spec.mjs` | the assertions and the journey below |

#### Tests — and what makes them able to fail

- **Discovery**: the real `_mergeLandmarks` (extracted, executed) refuses a dismissed cell while still adding
  other new spots, and the mutant with the filter line removed re-adds the deleted one — 7 assertions.
- **Favourites**: the real `_withoutPendingDeletes` hides exactly the pending-delete ids, and the mutant paints
  the row back — 7 assertions, plus the boot-drain wiring and both wipe lists.
- **Saved Locations**: the real `_doBulkDelete` body is called with a rejecting `api.rpc`; all rows return,
  storage is re-saved with them, and a partial failure restores only the failed row; the mutant keeps the loss —
  4 assertions.
- **Boundary**: both test files seed the three keys and assert `resetOwned()` / `clearLocalStoragePreservingLocale()`
  remove them — removal from either list fails the suite.
- **Browser**: `e2e/favourites-delete-pending.spec.mjs` drives the whole journey against the built app and the
  harness's forced-failure switch (the harness's favourites fixture exists for exactly this state).

#### i18n keys

None (the toast in the legacy dialog is existing copy, its text extended to say the rows were restored).

#### Data, storage and migration

Two new records (`td_discovery_dismissed`, and the now-registered `td_fav_pending_sync`), no format change to
any existing key. Both are additive: an absent key behaves exactly as before, so no migration is needed and
rollback does not strand data.

#### Deployment

Client-only; no server contract changes.

#### Validation

`node src/panels/DiscoveryPanel.dismissed.tests.js` · `node src/panels/FavouritesPanel.pending-sync.tests.js` ·
`node src/views/DialogSavedLocation.bulk-delete.tests.js` · `node js/trip-dialed-storage.tests.js` ·
`node src/auth/Login.tests.js` · `npx vite build` + `npm run check:public-freshness` ·
`npx playwright test e2e/favourites-delete-pending.spec.mjs`.

#### Rollback

Revert; the records stop being written and the panel returns to its previous behaviour (deleted rows can
reappear, and the Favourites panel returns to D93's dead renderer — so the D93 half should not be reverted
alone).

#### Non-goals

The retired All Gear Manager bulk bar's partial-delete handling (recorded in item 22, owned by that surface's
removal decision); the Logic Tuner's bulk delete (another writer's active file; recorded); consolidating
`favorite_places` and `favourite_places`; the `offline_mutations_v1` → IDB outbox migration (§12).

#### Series

Independent; it is the same contract PR-SEP-60 established, extended to the surfaces that never got it.

### 25.68 PR-SEP-68: The pack's projections answer to the trip's shape, and its stand-in answers to the trip's activity

**Fixes** audit §18 **D95** (C4, C2) · medium · no dependencies · series index: §17 · **spec: §25.68**.

#### Scope

The two Gear Pack projections that could disagree with `strategyPlan` for the SAME input: the missing-row
stand-in's fit test (`GearPackCore._detectMissingMandatory`) and the one-item-per-role strategy projection
(`GearKit.selectStrategyItems`). The Gear Optimizer already trimmed owned roles by shape before projecting, so
the engine's answer was correct on both sides of the drift; only the pack's projections were reading less than
the plan.

#### Why

An audit question — "what does each surface DO with the plan it was given?" — found two places where the pack
substituted its own, weaker question. The stand-in asked "is this the right layer?" when the row's own badge
already asked "is this for this trip?"; the projection asked "does this fit the band and activity?" when the
ladder and the catalog both also ask "does this trip have the role at all?". The user reported the resulting
drift twice over: an owned Cycling Tights offered as a walking day trip's bottom answer, and an owned stove and
pot recommended for a day trip that plans no kitchen.

#### Decided shape

- **The shape is an input to the projection, not a second trim at the call site.** `selectStrategyItems({
  shape })` reads the same `shapeTrimmedLayers` table the ladder and the catalog read, and an absent shape stays
  **NO TRIP** (the whole-catalog behaviour) rather than folding to a day trip — the same contract
  `shapeTrimmedLayers` documents, so a caller with nothing to project is unchanged.
- **The pack passes its own shape.** Both call sites send `_tripShape(draft)` — the same value `_tripPlan`
  builds the plan with — so the owned-row list and the missing-row projection cannot disagree with the plan
  they were built from.
- **The stand-in is gated on the ACTIVITY axis, never the band.** `GearKit.matchForActivity` is the new seam
  beside `matchForBandActivity`: an item rated for another activity is never this trip's layer, while an
  off-BAND item of the right activity is the optimizer's own risky reuse and must stay the stand-in or the
  parity gate's sibling half loses the rows it compares.
- **A key is not a translation.** `GearPackCore._t` rejects a resolver result equal to the key it was asked for
  and falls back to the English literal, so D80's missing dictionary entries degrade to English instead of
  rendering the key.

#### Files changed

| File | Change |
|---|---|
| `src/services/GearKit.mjs` | `selectStrategyItems` takes `shape` and skips a shape-trimmed role; new `matchForActivity(item, actKey)` (activity axis alone) exported beside `matchForBandActivity` |
| `src/views/widgets/GearPackCore.mjs` | the stand-in loop requires `matchForActivity(oit, plan.actKey)`; `_t` refuses the resolver's key echo |
| `src/views/widgets/GearPackWidget.mjs` | both `selectStrategyItems` calls pass `shape: _tripShape(draft)` |
| `src/views/widgets/GearPackWidget.tests.js`, `src/services/GearKit.tests.js` | the new group + pins, and two stale premises corrected (`nights: 1` — the trip that has a kitchen) |

#### Tests — and what makes them able to fail

- **The user's scenario, mounted**: day walk at 15–18 °C with a closet of Cycling Tights + `UL Canister Stove`
  + `UL Cook Pot + Pan` — the pack must name the engine's own bottom pick (read from the injected GearKit, not
  a literal), must not contain "Cycling Tights", and must not list the stove or the cookware. The preconditions
  assert the ENGINE's side (the pick's name, no kitchen in the requirement spec or the suggestions, the day
  trim's own layer list), so the test cannot pass by the engine changing with it.
- **Two controls that keep the fix narrow**: an overnight trip with the same closet still selects the stove, and
  an off-band but walk-rated owned bottom is still the stand-in. Removing either half of the rule fails here.
- **The i18n half**: the sandbox installs an echoing `globalT` (`k => k`, the shell's missing-key contract) and
  asserts no raw `widget.gearpack.` key can reach the markup.
- **The gate that found the band/activity distinction**: `npm run audit:gear-parity` — the conjunction version of
  the gate dropped the sibling half's sample 72 → 24 and failed its anti-no-op floor; the activity-only rule
  restores 72 compared owned rows with 0 drift. That failure is the reason the band is not part of the test.
- **Stale premises corrected, not weakened**: the cookware-cardinality case and the Edit Pack modal's confirm
  gate both relied on a day trip listing owned kitchen rows; both now use a night out, with the day answer
  pinned by the new group instead.

#### i18n keys

None added (D80/§25.56 owns the dictionary entries; this fix stops the raw key from rendering in the meantime).

#### Data, storage and migration

None. Both changes are read-path only; no persisted key, shape or value changes.

#### Deployment

Client-only; no server contract changes.

#### Validation

`node src/views/widgets/GearPackWidget.tests.js` · `node src/views/widgets/GearPackCore.tests.js` ·
`node src/services/GearKit.tests.js` · `node scripts/gear-axis-profile.tests.js` · `npm run audit:gear-parity` ·
`npx vite build` + `npm run check:public-freshness` · `npm test` (baseline unchanged: the same 15 in-flight
failing files, none of them in the pack/engine family).

#### Rollback

Revert the three source files together. Reverting only the `shape:` arguments restores the stove-on-a-day-trip
recommendation; reverting only the GearKit half leaves the pack passing a shape nothing reads (the same
silent no-op the shape table's own comments warn about).

#### Non-goals

The optimizer's kit path (it already trims owned roles by shape before projecting — unchanged); the retired All
Gear Manager; the dictionary entries themselves (§25.56); consolidating the pack's `_layer` presentation
mapping with the engine's layer keys (§13).

#### Series

Independent; it closes the class §18 item 25 records and keeps `audit:gear-parity`'s sibling half honest.

### 25.69 PR-SEP-69: The Logic Tuner's bulk delete keeps the rules the server refused to delete

**Fixes** audit §18 **D96** (C2, C3) · medium · no dependencies · series index: §17 · **spec: §25.69**.

#### Scope

The bulk delete in the Logic Tuner's classic include (`src/components/logicTuner/logicTuner.html`,
`window.globalBulkDeleteRules`) and the one follow-up seam it hands its result to
(`window.globalSoftDeleteBulk`). The single-row delete (`globalDeleteLogicRuleRow` in
`src/components/gearLogicActions.mjs`) already tombstoned and removed only on success and is unchanged.

#### Why

The function decided the whole batch by the wrong fact. It counted successes, then removed every selected
row and wrote `{ __deleted: true }` for every selected key — so a `deleteLogicRule` that rejected left the
rule on the server and invisible in the tuner until a full refresh, and its stale `__deleted` override could
suppress the rule from a later import. A resolve-shaped refusal counted as a success; `await Promise.all` had
already flattened the per-request outcome into a count and then the count was only used in the toast.

#### Decided shape

- **Per-key outcome, not a count.** `successKeys` / `failedKeys`; a resolve that answers `success: false` or
  `ok: false` (or carries an `error`) throws into the failure branch — "resolved" is not "deleted".
- **The guard is explicit and load-bearing.**
  `if (successKeys.indexOf(key) === -1) return;` precedes both the DOM removal and the tombstone write, so
  the failed rule keeps its row, its checkbox and its absent `__deleted` (the user can retry the delete).
- **The follow-up helper gets the confirmed checkboxes only.** `globalSoftDeleteBulk` removes rows from the
  checkboxes it is handed (`cb.closest('tr')` → `[data-key]` → remove) and drops those keys' overrides, so
  passing `selectedCbs` would re-create the defect one call later. It now receives `succeededCbs`.
- **The toast states the split.** An all-success run keeps its original wording; a partial run names how many
  could not be deleted and that they remain in the list (error toast).

#### Files changed

| File | Change |
|---|---|
| `src/components/logicTuner/logicTuner.html` | `globalBulkDeleteRules`: per-key accounting, resolve-shape failure, the failed-row guard, `succeededCbs` for the soft update, split toast; the three `console.log` tombstone lines in the touched block removed |
| `src/components/logicTuner/logicTuner.bulk-delete.tests.js` | new suite (4 tests + mutation run) |

#### Tests — and what makes them able to fail

- The real function is extracted from the include and executed in a vm with a mock DOM, a mock
  `window.API.rpc` and spies for the seams it calls — no string-matching of the source, no copied logic.
- **The suite skips itself when the fragment is gone.** `js/api.service.tests.js` pins the deletion of
  `src/components/logicTuner/logicTuner.html`; a suite that threw ENOENT after that deletion would be a new
  red for a legitimate cleanup, so each test opts out with the reason instead (verified by running a copy
  against an absent path: 4 tests, 0 pass, 0 fail, 4 skipped).
- Rejected RPC: the failed row is still in the DOM, not tombstoned, and not handed to the soft update; the
  confirmed row is removed and tombstoned. Resolve-shaped refusal: same contract. All-success: both rows
  removed, both handed over, count reported. Removing the guard line, or widening the soft-update argument
  back to `selectedCbs`, fails these assertions — the mutation run strips the guard and asserts the failed row
  DOES disappear, proving the line is what prevents it.

#### i18n keys

None (this classic surface's toasts are its existing hardcoded English; the partial-failure wording is new
copy in the same shape as the sentence it extends).

#### Data, storage and migration

No new keys. The `gear_logic_overrides` write is now narrower (confirmed keys only). Overrides a previous
version wrote for a rule that still exists are NOT swept by this PR — they only suppress a re-import, and
clearing `gear_logic_overrides` is the manual escape; a repair pass is out of scope here.

#### Deployment

Client-only; no server contract changes.

#### Validation

`node src/components/logicTuner/logicTuner.bulk-delete.tests.js` · `npm run audit:console` (the file's count
falls; its remaining findings are other functions') · `npm run check:html-scripts` ·
`npm run audit:parse5-fragile` · `npx vite build` + `npm run check:public-freshness` · `npm test`
(the new file is discovered and green; the failing set is unchanged).

#### Rollback

Revert; the batch returns to removing every selected row on any outcome — the reported defect.

#### Non-goals

The file's other `console.log` findings; the retired All Gear Manager bulk bar; a repair pass for overrides
written by the old behaviour; migrating this legacy surface's copy to the i18n dictionary; the
retire-or-revive decision for the fragment itself (§16 D91 / §6 D5, pinned by `js/api.service.tests.js`).

#### Series

Independent; the same "local removal outran the server's answer" contract as PR-SEP-67's sweep, in the one
surface that sweep recorded rather than fixed.

### 25.70 PR-SEP-70: One shared pending-delete record, and a gate that fails when a delete path has no read half

**Fixes** audit §18 **D97** (C2, C7) · medium · no dependencies · series index: §17 · **spec: §25.70**.

#### Scope

The two keyed "delete is owed" records — the gear closet's tombstones (`td_gear_closet_tombstones`, 7-day
TTL) and Discovery's dismissed cells (`td_discovery_dismissed`, no TTL) — the cross-surface contract every
other delete path in the app owes (Favourites' queue filter, the Saved Locations restore, the Logic Tuner's
per-key accounting, the server-side deletes), and the mechanical defense that was missing: a registry plus a
blocking gate.

#### Why

Every delete has two halves — the LOCAL prune the user sees and the SERVER/FEED answer that confirms it — and
every read that lands between them still carries the row. The audit found that class one user report at a
time (D85, D92–D96). Two of the fixes are literally the same record implemented twice, in
`src/stores/gearClosetStore.mjs` and `src/panels/DiscoveryPanel.mjs`: a keyed set of "this key's delete is
owed", prune-on-read, clear-on-confirmation. And a new delete path could still ship without a read half —
nothing in the repository could see the missing half, because the only proof was a user report.

#### Decided shape

- **One owner.** `src/stores/pendingDeletes.mjs` — `createPendingDeletes({ key, ttlMs, storage, now })`
  returns `read()` (prune-on-read, and the prune is persisted), `record(keys)`, `release(keys)` (reporting
  `changed`), `has(k)` and `clear()`. Keys are the CALLER's: the module never re-normalizes. `ttlMs` defaults
  to the 7-day bound; `null`/`0` never ages. `storage` is a lazy getter (these records are created at boot,
  before a test or a privacy mode has decided whether storage exists). Malformed/hostile storage reads as
  "nothing owed", never throws.
- **Adopters keep what is theirs.** `gearClosetStore` keeps the key, the TTL, the local-closet void rule and
  the mutation epoch (`addTombstones` bumps it; `clearTombstones` only on a real change — which is why
  `release()` reports `changed`). `DiscoveryPanel` keeps the key and its approx-cell shape
  (`lat.toFixed(3)+','+lon.toFixed(3)`) and passes `ttlMs: null`, because a landmark has no server row to
  confirm its delete. `_saveDismissed` (its private writer) is retired.
- **The bridge, and the failure mode.** `window.PendingDeletes` (recorded in
  `scripts/window-namespace-repo-baseline.json`), include-loaded before both consumers in
  `index-shell.html`; a missing bridge THROWS rather than answering "nothing owed" — a silent empty read
  would repaint every owed item on the next fetch.
- **The registry is the contract.** `scripts/pending-deletes-registry.mjs` lists every user-facing delete
  path with its delete marker(s), read-half marker(s), storage record, regression suite and a note; retired
  fragments and the All Gear Manager's known gap are registered with a reason instead of hidden. Favourites'
  `td_fav_pending_sync` stays a payload QUEUE (it carries data to replay, not keys to hide) and is
  deliberately not folded into the helper — its read half is registered so the cross-surface property is
  checked where the storage shape differs.
- **The gate.** `npm run audit:pending-deletes` (in `check:all`/`check:gates`) scans `src/`, `js/` and
  `server/` for the delete-write seams and fails when one is unregistered, when a registered delete marker,
  read-half marker or test file has vanished, when a shared record's owner stops building through the helper
  or the helper is no longer loaded first, and on its anti-no-op floors (>= 20 seams, >= 10 surfaces, >= 6
  read halves, >= 2 shared records).

#### Files changed

| File | Change |
|---|---|
| `src/stores/pendingDeletes.mjs` | new — the shared record (factory, default TTL, `window.PendingDeletes` bridge) |
| `src/stores/gearClosetStore.mjs` | tombstone seams delegate through `window.PendingDeletes`; key, TTL, void rule and epoch stay |
| `src/panels/DiscoveryPanel.mjs` | dismissed-cell record delegates (`ttlMs: null`); `_saveDismissed` removed |
| `src/views/index-shell.html` | the helper include, before both consumers |
| `scripts/pending-deletes-registry.mjs` | new — the delete-surface inventory (14 entries) + scanner/checks |
| `scripts/audit-pending-deletes.mjs` | new — the gate CLI (`--json` for the self-test) |
| `scripts/audit-pending-deletes.tests.js` | new — 23 assertions, mutation-proved |
| `src/stores/pendingDeletes.tests.js` | new — 52 assertions (contract + adoption + wipe lists) |
| `src/stores/gearClosetStore.tombstones.tests.js`, `src/panels/DiscoveryPanel.dismissed.tests.js` | harnesses load the helper first, exactly as index-shell does; fail-loud contract added |
| `scripts/window-namespace-repo-baseline.json`, `scripts/gas-style-baseline.json`, `package.json` | the bridge entry; the deliberate index-shell include counted; `audit:pending-deletes` wired into `check:all`/`check:gates` |

#### Tests — and what makes them able to fail

- The helper suite runs the real module in a vm sandbox with a storage mock: the aged entry is rewritten out
  of storage, not just ignored; `release()` on an unrecorded key reports `changed: false` and writes nothing;
  a storage that throws reads as empty; the two adopters' sources and the shell include order are pinned.
- The store's and Discovery's suites now load the shared helper first (the sandbox mirrors the include order),
  and the store suite adds the fail-loud case: with no bridge, a tombstone call must throw.
- The gate self-test mutates the REAL sources through an injected `io`: removing Discovery's dismissed filter
  must fail the vanished-read-half check; a synthetic unregistered `_bulkDelete` must fail coverage; replacing
  the store's bridge or moving the include after its consumer must fail the shared-record check; a scan that
  finds nothing must fail the floor. The shipped CLI is then run and required to exit 0 with its counts above
  the floors.

#### i18n keys

None.

#### Data, storage and migration

No key, shape or TTL changes: `td_gear_closet_tombstones` (`{ normalizedName: epochMs }`, 7 days) and
`td_discovery_dismissed` (`{ approxCell: epochMs }`, never ages) are byte-compatible, and both account
boundary wipe lists already carry them. The only behavioural difference is on failure: a missing bridge now
throws instead of forgetting.

#### Deployment

Client-only; no server contract changes. The include adds one classic `<script>` block to `index-shell.html`
(recorded in the gas-style baseline, so the gate does not count it as growth).

#### Validation

`node src/stores/pendingDeletes.tests.js` (52/0) · `node src/stores/gearClosetStore.tombstones.tests.js`
(45/0) · `node src/panels/DiscoveryPanel.dismissed.tests.js` (8/0) · the gear-closet delete suites
(`delete-tombstones`, `delete-persisted`, `bulk-delete-batch`, `refused-delete`) ·
`node scripts/audit-pending-deletes.tests.js` (23/0) · `node scripts/audit-pending-deletes.mjs` (30 seams /
14 surfaces / 9 read halves) · `npm run audit:window-namespace:gate-repo` · `npx vite build` +
`npm run check:public-freshness` · `npm test` (the new suites are discovered; the failing set is unchanged).

#### Rollback

Revert. No migration is needed in either direction: the keys and shapes never changed, and the gear closet
panel's raw fallback (`GC_TOMBSTONE_KEY` + the local prune) still covers the store-absent load-order case, so
an app running the reverted code reads the same records.

#### Non-goals

Folding Favourites' payload queue into the helper (different record, different lifecycle); the All Gear
Manager bulk bar (registered as a known gap — its fix belongs to the retirement decision); turning the
`window.PendingDeletes` bridge into a served ESM module (a classic include is the smallest documented seam
here); a second store/record adapter.

#### Series

Closes the class §18 item 22 (D92) records — its two keyed records are now one implementation, and the
cross-surface property is a gate rather than a review habit. Complements PR-SEP-67 (the delete sweep) and
PR-SEP-69 (the resolve-shape half of the same contract).

### 25.71 PR-SEP-71: A queued gear delete that fails repeatedly reports itself instead of vanishing

**Fixes** audit §18 **D98** (C2, C3, C7) · medium · no dependencies · series index: §17 · **spec: §25.71**.

#### Scope

The mutation queue's give-up path (`src/services/OfflineQueueService.mjs`), the gear closet's
`gear_item_delete` ownership (the surface that enqueues the intent and hides the row), and the footer's
durable failed-sync row.

#### Why

The queue retried an item three times and then removed it, and nothing told the surface that had enqueued
it. For a gear delete that meant two records ending independently: the intent vanished from
`offline_mutations_v1`, while the tombstone kept hiding the row until its TTL aged out. The user was left
with an item that came back on its own, or never did, and no statement either way — the same "reports
success, changes nothing" shape as D6/D10, arriving minutes after the action instead of immediately.

#### Decided shape

- **The ceiling is recorded, not a drop.** `flush()` keeps an item that reaches `MAX_ATTEMPTS`, writes
  `failedAt` + `lastError` on it, and counts it as failed rather than pending. `getFailed()` /
  `getFailedCount()` expose the record; `getPendingCount()` deliberately excludes it, so the popover cannot
  claim abandoned work is still in flight. `remove(id)` is the only exit.
- **The owner is told once.** `registerFailureHandler(type, fn)` mirrors `registerHandler`; the queue calls it
  at the moment of abandonment with the id, payload, meta, attempts and reason. A retry that fails again
  reports again — a second give-up is a second event.
- **The gear closet ends both records together.** Its handler releases the tombstone for the name, forces a
  re-read (clearing the mount's fetch flag) so the row is genuinely back on screen when the panel is
  mounted, and toasts the outcome through `globalShowToast` with the item name escaped. A tombstone that
  outlives the intent it protects is the silent-expiry half of the defect.
- **The retry path is explicit and bounded.** `flush({ includeFailed: true })` is passed only by `start()`,
  both `online` transitions and the deferred drain in `registerHandler` (the moment the handler those items
  were waiting for exists); `retryFailed()` is the public seam. A plain flush preserves abandoned items
  verbatim.
- **The durable surface is the footer row.** `[data-net-failed-sync]` now counts the mutation queue's
  abandoned items alongside the trip outbox's retried ones, and its label (previously shipped hidden and
  never un-hidden) is shown and localized.

#### Files changed

| File | Change |
|---|---|
| `src/services/OfflineQueueService.mjs` | `MAX_ATTEMPTS`, the recorded ceiling, `getFailed`/`getFailedCount`/`retryFailed`, `registerFailureHandler`, `flush({ includeFailed })`, recovery triggers |
| `src/panels/GearClosetPanel.mjs` | the `gear_item_delete` failure handler: release the tombstone, force the re-read, toast |
| `src/shell/chrome/ChromeMounts.mjs` | the failed-sync row counts both queues; the label is un-hidden and i18n'd |
| `js/i18n-dict.mjs` | `shell.network.failedSyncs`, `panel.gearCloset.deleteGaveUpTitle`, `panel.gearCloset.deleteGaveUpBody` (en + es) |
| `src/services/OfflineQueueService.tests.js`, `src/services/offline-queue-durability.tests.js`, `src/panels/GearClosetPanel.delete-tombstones.tests.js`, `src/shell/shell.tests.js` | the give-up contract, the source-shape pins, the extracted handler, the popover assertion |

#### Tests — and what makes them able to fail

- The queue suite drives the real module: a handler that always rejects produces exactly `MAX_ATTEMPTS`
  attempts, a pending count of 0 and a failed count of 1; the record keeps its payload, reason and timestamp;
  the failure handler fires exactly once; a plain flush does not retry; `retryFailed()` lands the item once
  the handler works and clears the record; a retry that fails again re-reports; `remove(id)` empties it.
- The durability suite pins the source shape that makes the above true: the ceiling branch must preserve,
  record and notify (`remaining.push(item)`, `item.failedAt =`, `_notifyFailure(item)`), the plain path must
  check `item.failedAt && !includeFailed`, and the recovery triggers must pass `includeFailed`.
- The panel suite extracts the REAL handler and runs it with fakes: the tombstone is released, the mount's
  fetch flag is cleared, exactly one error toast names the item, a hostile name arrives escaped, and a
  nameless record reports nothing. Removing the registration, the release or the toast fails it.
- The shell suite pins that the popover counts the mutation queue and un-hides the label.

#### i18n keys

`shell.network.failedSyncs` (en/es), `panel.gearCloset.deleteGaveUpTitle`,
`panel.gearCloset.deleteGaveUpBody` (en/es). `panel.gearCloset.deleteGaveUp*` are read through the panel's
`_t` fallback resolver like its other strings.

#### Data, storage and migration

No new key: abandoned items stay in `offline_mutations_v1` with two added fields (`failedAt`, `lastError`),
which older readers ignore — the queue array keeps its shape and order. `offline_mutations_v1` is already in
both account-boundary wipe lists. Nothing is server-side.

#### Deployment

Client-only; no server contract changes. `js/i18n-dict.mjs` mirrors to `public/js/i18n-dict.mjs`, so a build
is required after the dict edit (`npx vite build`).

#### Validation

`node src/services/OfflineQueueService.tests.js` · `node src/services/offline-queue-durability.tests.js`
(7/0) · `node src/panels/GearClosetPanel.delete-tombstones.tests.js` (12/0) · the other gear-closet delete
suites (`delete-persisted`, `bulk-delete-batch`) · `node src/shell/shell.tests.js` (1141/0) · `npx vite
build` + `npm run check:public-freshness` · `npm test` (the failing set is unchanged).

#### Rollback

Revert. Queued items carrying `failedAt` are simply pending items again under the old code — they are
retried, not lost — and the toasts stop. No migration in either direction.

#### Non-goals

A retry button for abandoned items in the popover (the recovery triggers already retry them; the row names
when); applying the same handler to `gear_item_add`/`gear_item_edit` (the queue fix is generic, and their
surfaces report their own failures inline); the tombstone's own TTL expiry path with no queued intent
(recorded in §18 item 28); a new bridge or a second queue.

#### Series

The ending of the record PR-SEP-67 and PR-SEP-70 created: PR-SEP-67 gave a delete a read half, PR-SEP-70
made both read halves one implementation and gated them, and this one makes the WRITE half's failure visible
instead of silent.
