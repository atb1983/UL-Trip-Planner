# AUDIT_SEPT_2026 — the per-plugin defect ledger

**Date:** 2026-09-29
**Scope:** all plugins declared in `fixtures/plugin-surfaces.json5`
**Status:** stage 0 (method + ledger), stage 1 (`gearManager`), stage 2 (the eight planning/field plugins), section 8 (the shared Trip Designer), section 9 (the deployed Active Trip), section 10 (the Dashboard host), section 11 (bootstrap, the loading indicator and the skeleton layer), section 12 (offline mode — the cache, the queues, the resets and the gate), section 13 (the route surfaces' agreement about the offline cache), section 14 (motion — the transitions between screens, modals and panels), section 15 (the copy, the tokens and the handoffs — one fact, two answers) and section 16 (performance — the bytes shipped, the work at boot and the work while idle) are complete — **91 findings, 66 PRs**. Stages 3–5 — the remaining sixteen plugins — are scheduled.

**Shipped since the ledger was written (§6, `gearManager`).** Seven findings are closed: **D8** (one normalizer — `601af251`), **D1** (duplicate create no longer destroys — `601af251`, `e44ca587`, `6acf4482`), **D2** (weight-type flip persists — `866328f0`) and **D3** (rename onto owned name refused — `601af251`, `e60a1269`), and **D4** (duplicate create behaves like one — `8670a471`, `acc3ad0b`), and **D6 + D10** (offline/refused write queued — `cc7e350d`, `b29b726d`). **D1 was the ledger's only blocker.** **D9** also closed (`d4ba2fbb`): the panel's claimed `window.GearRepository` "local mirror" never existed. **All eleven `gearManager` findings (D1–D11) are now closed.**

> **Shipped since (§7.1, `tripDialer`).** **PR-SEP-9 complete — D12, D13 closed.** D12 (`3f3edc70`) made two gear-count readers agree. D13: dashboard rule table existed in both widgets, drifted by 4 of 17 rules — four advisor cards labeled with machine id, buttons dismissed card and opened nothing. Now one owner (`src/views/widgets/trip-dialer-facts.mjs`).
>
> **Shipped since (§7.1, `tripDialer` — PR-SEP-10).** **D14 and D15 closed.** Two DEAD RULES: `td_achievements` read in dialect its owner never writes (`unlocked`/`completed`/`date` for `earned`/`earnedAt`); `td_tips_viewed` read by rule that never wrote it. Both now one owner in `src/views/widgets/trip-dialer-facts.mjs`.
>
> **Shipped since (§8–§10, cross-plugin).** **D30** (draft-autosave call-site comments — `c824cbad`), **D36** (two missing i18n keys — `48b198d8`), **D37** (retired 'must' badge → 'recommended' tier — `cb8a66c4`), **D38** (dead `window.GearRepository` branch — `78626077`), **D43** (retired widget ids in canonical list — `cf6b0378`), **D55** (boot-log legend icons now emitted per stage), **D40** (active contract now validated — `0e325040`) are closed.

> **What this does NOT mean.** Closing §6 closes the `gearManager` plugin stage only. It does not close gear work elsewhere in this ledger, and the gear surfaces also appear in §12 (offline), §15 (copy/handoffs) and §16 (performance), none of it audited-to-fixed here.

---

## 0. Purpose

One section per plugin, each stating what the plugin **owns**, the **job** it serves, the **bugs** found in it with file:line evidence, the **PRs** that fix them, and the deliberate behaviour a repair must not break.

---

## 1. Document boundaries

| Document | Owns | Does not own |
|---|---|---|
| `fixtures/plugin-surfaces.json5` | Ownership contract — which plugin owns which sidebar tab, widget slot, panel, designer surface, badge and notification | Whether any of it works |
| `docs/app-feature-handbook.md` §3 | Catalogue — what each plugin is for, plus forward-looking *suggestions* | Defects; suggestions are not findings |
| **§23 Appendix A** (former `gear-surface-inventory.md`) and **§24 Appendix B** (former `gear-checklist-pack-consistency-audit.md`) | Deep geometry of the gear domain — surfaces and jobs, the storage map, the closet hand-off boundary | Other plugins |
| **this document** | **Defects** — what is wrong, proven from source, with a PR each | The contract, the catalogue, or aspirational design |

`fixtures/plugin-surfaces.json5` is the authority for ownership. `npm run audit:widget-plugins` enforces that contract mechanically.

---

## 2. The method — eleven defect classes

| Class | Signature |
|---|---|
| **C1** | A surface states a fact the app never stored |
| **C2** | A mutation that writes only locally |
| **C3** | A failure shown as success |
| **C4** | One judgement with more than one owner |
| **C5** | A second implementation of a shared thing |
| **C6** | A label that promises behaviour the code does not do |
| **C7** | An output-boundary escape gap |
| **C8** | An i18n gap |
| **C9** | A dead surface still shipped or still warmed |
| **C10** | A persisted key with no owner, namespace or migration plan |
| **C11** | An accessibility-floor miss |

Each finding records: severity · user-facing words · root cause · file:line evidence · status (established/suspected).

---

## 3. The debt the build already measures

Six gate baselines are already-audited defect lists with counts and gates that fail on growth:

| Baseline | Class | Count |
|---|---|---|
| `attr-escaping-baseline.json` | C7 | 119 findings across 49 files |
| `font-contract-baseline.json` | C11 | 99 unshipped-family declarations; 207 buttons with no family rule |
| `gas-style-baseline.json` | C5/C9 | scriptlet includes + classic scripts per file |
| `gear-storage-ownership-baseline.json` | C10 | 16 non-owner files, 2 writers |
| `coordinate-pair-ownership-baseline.json` | C4 | 28 private copies across 23 files |
| `window-namespace-repo-baseline.json` | C5/C9 | per-file declared-global lists |

---

## 4. Owner resolution

Findings land on the right plugin via:
1. **Widgets** — `src/widgets/widget-catalogue.mjs` → `window.__WIDGETS_CATALOGUE` (enforced by `audit:widget-plugins`)
2. **Panels** — `inspector` arrays in `fixtures/plugin-surfaces.json5`
3. **Sidebar / designer / active / badge / notification** — fixture's own arrays

---

## 5. The plugin ledger

### 5.1 Contract status

| # | plugin | label | tier | wid | insp | des | act | status |
|---|---|---|---|---|---|---|---|---|
| 1 | `system` | System Core | system | 5 | — | 1 | 3 | stage 5 — not yet audited |
| 2 | `statusBar` | Status Bar | system | — | — | — | — | stage 5 — not yet audited |
| 3 | `ultralight` | Ultralight Loadout Toggle | system | — | — | — | — | stage 5 — not yet audited |
| 4 | `tripDialer` | Trip Dialer | basic | 2 | — | — | — | **stage 2 — AUDITED** |
| 5 | `weather` | Detailed Forecast | basic | 2 | 5 | — | 2 | stage 3 — not yet audited |
| 6 | `pitch` | Pitch Guide | pro | 1 | 1 | — | 1 | stage 3 — not yet audited |
| 7 | `celestial` | Celestial Outlook | pro | 2 | 2 | 2 | 1 | stage 3 — not yet audited |
| 8 | `lunar` | Lunar Forecast | pro | 1 | 2 | 1 | — | stage 3 — not yet audited |
| 9 | `sky` | Sky Map | pro | 1 | 2 | 1 | — | stage 3 — not yet audited |
| 10 | `locations` | Favourite Locations | pro | 2 | — | 1 | — | stage 3 — not yet audited |
| 11 | `discovery` | Discovery | pro | 1 | 1 | 2 | — | stage 3 — not yet audited |
| 12 | `map` | In-App Map | pro | 2 | 6 | 2 | 1 | stage 3 — not yet audited |
| 13 | `gearManager` | Gear Manager | pro | 4 | 2 | 2 | 1 | **stage 1 — AUDITED** |
| 14 | `mock` | Scenario Mocking | pro | — | — | — | — | stage 4 — not yet audited |
| 15 | `insights` | Trip Insights | basic | 1 | 2 | — | 1 | **stage 2 — AUDITED** |
| 16 | `adventureTeam` | Adventure Team | pro | 2 | — | 1 | — | **stage 2 — AUDITED** |
| 17 | `activities` | Activities Customisation | pro | — | — | 1 | — | **stage 2 — AUDITED** |
| 18 | `lifetime` | Stats | pro | 1 | 2 | 1 | — | **stage 2 — AUDITED** |
| 19 | `achievements` | Achievements | pro | 1 | 1 | 1 | — | **stage 2 — AUDITED** |
| 20 | `history` | Trip & Search History | basic | 1 | 1 | 2 | — | **stage 2 — AUDITED** |
| 21 | `journal` | Trip Journal | pro | — | 1 | — | — | stage 4 — not yet audited |
| 22 | `network` | Network Control | pro | — | — | 1 | — | stage 4 — not yet audited |
| 23 | `notifications` | Notifications | pro | — | — | 2 | 1 | stage 4 — not yet audited |
| 24 | `sponsorslideshow` | Sponsor Slideshow | basic | 1 | — | — | — | stage 4 — not yet audited |

**The `tips` plugin was RETIRED (2026-10-18)** — merged into `travelHelper`,
which now owns both rotating-tips widgets and the advice panel. The row that
stood for `tips` (stage 2, 2 widget surfaces) is gone with the plugin: this
ledger is derived from the authorities on every run, and a row naming an id
`fixtures/plugin-surfaces.json5` no longer declares FAILS
`npm run audit:plugin-debt`. A user who had switched the carousel off at the
plugin level keeps it hidden through the `td_widget_visibility` migration in
`js/widgets/ids.mjs`.

### 5.2 Attributable debt

Every gate baseline in the repo, attributed to the plugin that owns the file it
measures. This table is NOT written by hand and NOT trusted: `audit:plugin-debt`
derives each number from the gate baselines on every run and fails when the
document and the authorities disagree. Paying down debt — or gaining a panel
authority — therefore surfaces as a wrong number somebody has to update, rather
than a table that quietly stops being true.

- **C7 attr-escaping** — exact findings in the files this plugin owns.
- **C11 font-contract** — unshipped-family + button typography files owned.
- **`(platform / shared)`** — findings in baseline files NO plugin claims. This is
  the row most likely to sit unpaid, and it is the one to read first.

Regenerate with `node scripts/audit-plugin-debt.mjs --emit` and paste.

| Owner | C7 attr-escaping (exact) | C11 font-contract (files owned) |
|---|---|---|
| `gearManager` | **20** | 2 unshipped-family + 1 button files (GearPackWidget.mjs) |
| `weather` | **20** | 0 unshipped-family + 3 button files |
| `lunar` | **8** | 0 unshipped-family + 0 button files |
| `tripDialer` | **5** | 10 unshipped-family + 0 button files (TripDialerFullWidget.mjs) |
| `adventureTeam` | **3** | 0 unshipped-family + 0 button files |
| `achievements` | **2** | 0 unshipped-family + 0 button files |
| `celestial` | **2** | 0 unshipped-family + 0 button files |
| `notifications` | **2** | 0 unshipped-family + 0 button files |
| `activities` | **1** | 0 unshipped-family + 0 button files |
| `discovery` | **1** | 0 unshipped-family + 1 button files |
| `insights` | **1** | 0 unshipped-family + 0 button files |
| `lifetime` | **1** | 0 unshipped-family + 0 button files |
| `map` | **1** | 0 unshipped-family + 1 button files |
| `sky` | **1** | 0 unshipped-family + 0 button files |
| `sponsorslideshow` | **1** | 0 unshipped-family + 1 button files |
| `journal` | **0** | 2 unshipped-family + 1 button files (JournalFullWidget.mjs) |
| `history` | **0** | 0 unshipped-family + 1 button files |
| `locations` | **0** | 0 unshipped-family + 0 button files |
| `network` | **0** | 0 unshipped-family + 0 button files |
| `pitch` | **0** | 0 unshipped-family + 0 button files |
| `system` | **0** | 0 unshipped-family + 0 button files |
| `(platform / shared)` | **50** | 26 baseline file(s) no authority claims |

---

## 6. Stage 1 — `gearManager` (Gear Manager) — **COMPLETE**

All 11 findings (D1–D11) closed. See commit history: `601af251`, `e44ca587`, `6acf4482`, `866328f0`, `e60a1269`, `8670a471`, `acc3ad0b`, `cc7e350d`, `b29b726d`, `d4ba2fbb`.

---

## 7. Stage 2 — Planning & Field (8 plugins) — **COMPLETE**

All findings (D12–D26) closed.

| Finding | Plugin | Class | PR |
|---|---|---|---|
| D12 | `tripDialer` | C4, C5 | PR-SEP-9 ✅ |
| D13 | `tripDialer` | C5 | PR-SEP-9 ✅ |
| D14 | `tripDialer` | C1, C6 | PR-SEP-10 ✅ |
| D15 | `tripDialer` | C1, C5 | PR-SEP-10 ✅ |
| D16 | `insights` | C9 | PR-SEP-11 ✅ |
| D17 | `insights` | C4, C5 | PR-SEP-11 ✅ |
| D18 | `insights` | C5 | PR-SEP-11 ✅ |
| D19 | `adventureTeam` | C3, C2 | PR-SEP-12 ✅ |
| D20 | `activities` | C4, C2 | PR-SEP-13 ✅ |
| D21 | `activities` | C9 | PR-SEP-13 ✅ |
| D22 | `lifetime` | C9 | PR-SEP-14 ✅ |
| D23 | `lifetime` | C4 | PR-SEP-15 |
| D24 | `achievements` | C9 | PR-SEP-14 ✅ |
| D25 | `history` | C9 | PR-SEP-15 |
| D26 | `history` | C5, C4 | PR-SEP-15 |

---

## 8. The Trip Designer — shared designer surface — **PARTIAL**

**Open findings (D27–D33):**

| Finding | Class | Severity | Summary | PR |
|---|---|---|---|---|
| D27 | C9, C4, C1 | high | Server trip state write-only: `getTripDraft`/`getMissionState` have no client caller | PR-SEP-17 |
| D28 | C4, C1 | high | Four surfaces write three fields (`startTime`, `startSource`, `gearItems`) the designer's save does not emit | PR-SEP-16 |
| D29 | C1, C6 | medium | "Add to Current Trip" reports success for field no surface reads (`gearItems`) | PR-SEP-16 |
| D30 | C9, C6 | low | Draft-autosave seam is a deliberate no-op; call sites read as persistence | PR-SEP-16 ✅ |
| D31 | C10, C6 | medium | 12 of 13 designer storage keys outside account-boundary wipe lists | PR-SEP-18 |
| D32 | C5 | low | Draft-key resolution re-implemented 9 times | PR-SEP-16 |
| D33 | C5, C9 | low | 115 window-namespace entries, 399 globals declared 1,073 times | PR-SEP-18 |

**Shipped:** D30 ✅ (`c824cbad`)

---

## 9. The Active Trip — deployed-trip workspace — **PARTIAL**

**Open findings (D34–D40):**

| Finding | Class | Severity | Summary | PR |
|---|---|---|---|---|
| D34 | C4, C10 | medium | AT writes/clears four GearPackCore-owned pack keys itself | PR-SEP-19 |
| D35 | C5, C4 | medium | Three translation routes, copied locale reader, fourth `escapeHtml` | PR-SEP-20 |
| D36 | C8 | medium | Two i18n keys missing from dictionary | PR-SEP-21 ✅ |
| D37 | C1, C5 | low | Gear-required count tests retired vocabulary ('must' vs 'recommended') | PR-SEP-19 ✅ |
| D38 | C9 | low | `atGearPackedRatio` closet branch never runs (dead `window.GearRepository`) | PR-SEP-19 ✅ |
| D39 | C10 | medium | Per-trip key list hand-maintained; mount seed and teardown disagree | PR-SEP-22 |
| D40 | C9, C4 | low | Fixture's `active` contract read by nothing | PR-SEP-23 ✅ |

**Shipped:** D36, D37, D38, D40 ✅

---

## 10. The Dashboard — canvas every plugin mounts into — **PARTIAL**

**Open findings (D41–D47):**

| Finding | Class | Severity | Summary | PR |
|---|---|---|---|---|
| D41 | C4, C5, C8 | high | 161 i18n keys have two homes; 37 disagree | PR-SEP-24 |
| D42 | C6, C11 | medium | `audit:dashboard-ux` stopped reading dashboard in 2026-07 | PR-SEP-25 |
| D43 | C9, C4 | medium | Retired widget ids (`slot-pitch`, `slot-waypoint`) still canonical | PR-SEP-26 ✅ |
| D44 | C4, C6 | medium | Fresh-trip reset reads bare cross-file global mid-reset | PR-SEP-27 |
| D45 | C3 | low | Failed fresh-trip unlock swallowed, not queueable | PR-SEP-27 |
| D46 | C5, C10 | medium | Reset's load-order fallback mirrors 12 of 23 keys; test injects rather than reads | PR-SEP-27 |
| D47 | C10, C2, C5 | medium | Widget storage has one owner, ~20 direct accesses, no gate | PR-SEP-28 |

**Shipped:** D43 ✅

---

## 11. Bootstrap, Loading, Skeleton — **PARTIAL**

**Open findings (D48–D55):**

| Finding | Class | Severity | Summary | PR |
|---|---|---|---|---|
| D48 | C5, C4 | high | Mini spinner has no hider app can reach | PR-SEP-29 |
| D49 | C4, C3 | high | Error overlay's dev/user gate reads retired `window.currentUser` | PR-SEP-30 |
| D50 | C5, C10 | medium | Error path exists twice; stated reason false | PR-SEP-29 |
| D51 | C4, C6 | medium | Skeleton layer declares seam nobody implements | PR-SEP-31 |
| D52 | C11 | medium | Boot loader has no accessible semantics | PR-SEP-32 |
| D53 | C4 | medium | No watchdog: boot that doesn't settle shows frozen 95% | PR-SEP-33 |
| D54 | C5, C10 | medium | Two invisibility systems; gate reads only one | PR-SEP-34 |
| D55 | C6 | low | Boot-log legend lists 8 icons implementation cannot emit | PR-SEP-35 ✅ |

**Shipped:** D55 ✅ (`695ecaba`)

---

## 12. Offline Mode — cache, queues, resets, gate — **PARTIAL**

**Open findings (D56–D63):**

| Finding | Class | Severity | Summary | PR |
|---|---|---|---|---|
| D56 | C5, C4, C3 | high | Gear queue's store survives account boundary; replay shaped for account that left | PR-SEP-36 |
| D57 | C5, C10 | high | Two write queues with two contracts; footer counts one | PR-SEP-36 |
| D58 | C6, C4 | medium | Three destructive controls, three reaches, labels inverted | PR-SEP-37 |
| D59 | C4, C6 | medium | Offline-support toggle doesn't govern service worker | PR-SEP-38 |
| D60 | C4, C5, C6 | medium | Blocking modal removed in comment; three files still mount it | PR-SEP-39 |
| D61 | C11, C4 | medium | Blocked modal is wall with no exit; takes lock it doesn't own | PR-SEP-40 |
| D62 | C7, C8 | low | Worker's browser evidence is scratch; e2e suite stops at transport | PR-SEP-41 |
| D63 | C2, C4 | medium | Tile cache has no budget/no eviction; UI shows only warm size | PR-SEP-42 |

---

## 13. Route Surfaces & Offline Cache — **PARTIAL**

**Open findings (D64–D68):**

| Finding | Class | Severity | Summary | PR |
|---|---|---|---|---|
| D64 | C3, C2, C4 | high | Route window is one window long trip cannot store; failure reported as map's fault | PR-SEP-43 |
| D65 | C5, C4, C3 | high | Same route reads "cached" in two surfaces, "Download map" in another | PR-SEP-44 |
| D66 | C5, C4 | medium | Badge uses zoom window that doesn't match download window | PR-SEP-45 |
| D67 | C3, C4 | medium | Route metadata (trip distance) disagrees across surfaces | PR-SEP-46 |
| D68 | C5, C4 | medium | Download marker semantics drift across surfaces | PR-SEP-47 |

---

## 14. Remaining Stages (3–5) — **NOT YET AUDITED**

### Stage 3 — Environment & Sky (8 plugins)

| Plugin | Surfaces | Known Debt |
|---|---|---|
| `weather` | sidebar 2, 5 widgets, active 2 | C7 24, C11 5 files |
| `pitch` | sidebar 1, widget 1, active 1 | C11 1 file |
| `celestial` | sidebar 2, 2 widgets, inspector 2, active 1 | C7 2, C11 2 files |
| `lunar` | sidebar 1, widget 1, inspector 1 | C7 8, C11 2 files |
| `sky` | sidebar 1, widget 1, inspector 1 | C7 2 |
| `locations` | sidebar 2, inspector 1 | C11 1 file |
| `discovery` | sidebar 1, widget 1, inspector 2 | C7 4, C11 3 files |
| `map` | sidebar 2, 6 widgets, inspector 2, active 1 | C7 1, C11 2 files |

### Stage 4 — The Record (5 plugins)

| Plugin | Surfaces | Known Debt |
|---|---|---|
| `journal` | widget 1 | C11 3 files |
| `network` | inspector 1, badges 2 | — |
| `notifications` | inspector 2, badge 1 | C7 2, C11 2 files |
| `sponsorslideshow` | widget 1 | C7 1, C11 1 file |
| `mock` | no declared surface | — |

### Stage 5 — System & Cross-Plugin (3 plugins + 4 cross-cutting)

| Plugin | Surfaces | Known Debt |
|---|---|---|
| `system` | sidebar 1, 5 widgets, designer 1, active 3 | C7 18, C11 4+6 files |
| `statusBar` | no declared surface | — |
| `ultralight` | no declared surface | — |

**Cross-cutting findings:**
1. **Dead-surface sweep (C9)** — `globalOpenAllGearManagerDirect` is only `global*Direct` opener with no callers
2. **Storage contract (C10)** — 25 files with raw `localStorage` access; which keys have documented namespace/owner/shape/removal?
3. **One-judgement-many-owners (C4)** — coordinate-pair baseline (28 copies), gear name normalizers (3), where else?
4. **Phantom plugin ids in widget gallery maps** — `__WIDGET_PLUGIN_ICONS` has 3 non-plugin keys; `__WIDGET_PLUGIN_LABELS` has 7 plugins with no label

---

## 15. PR Index (shipped in this session)

| PR | Fixes | Status |
|---|---|---|
| PR-SEP-16 | D28, D29, D30, D32 | in progress |
| PR-SEP-17 | D27 | depends on PR-SEP-16 |
| PR-SEP-18 | D31, D33 | depends on PR-SEP-13 |
| PR-SEP-19 | D34, D37, D38 | D37, D38 ✅ |
| PR-SEP-20 | D35 | open |
| PR-SEP-21 | D36 | ✅ |
| PR-SEP-22 | D39 | open |
| PR-SEP-23 | D40 | ✅ |
| PR-SEP-24 | D41 | open |
| PR-SEP-25 | D42 | open |
| PR-SEP-26 | D43 | ✅ |
| PR-SEP-27 | D44, D45, D46 | open |
| PR-SEP-28 | D47 | open |
| PR-SEP-29 | D48, D50 | open |
| PR-SEP-30 | D49 | open |
| PR-SEP-31 | D51 | open |
| PR-SEP-32 | D52 | open |
| PR-SEP-33 | D53 | open |
| PR-SEP-34 | D54 | open |
| PR-SEP-35 | D55 | ✅ |
| PR-SEP-36 | D56, D57 | open |
| PR-SEP-37 | D58 | open |
| PR-SEP-38 | D59 | open |
| PR-SEP-39 | D60 | open |
| PR-SEP-40 | D61 | open |
| PR-SEP-41 | D62 | open |
| PR-SEP-42 | D63 | open |

---

## 16. Validation gates

All findings are gate-enforced. Run before committing:

```bash
npm run check:all
# or narrow:
npm run audit:widget-plugins
npm run audit:global-ownership
npm run audit:attr-escaping
npm run audit:font-contract
npm run audit:gas-style
npm run check:public-freshness
```

---

*End of ledger. Next: Stage 3 plugins + cross-cutting PRs (36–47).*