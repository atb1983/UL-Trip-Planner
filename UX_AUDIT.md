# UX Audit & Improvement Plan — UL Trip Planner

> **Status:** Living document. Tracks the work needed to make the app's flow, dialogs, and navigation discoverable, shallow, and intuitive for new users. Last updated: 2026-07-10 (initial audit).
>
> **Companion to:** `ARCHITECTURE.md` (technical debt), `PROJECT_GUIDELINES.md` (code style). This doc is **about the user's journey** through the app, not the code.

---

## 0. TL;DR

The app is feature-rich and well-engineered, but the **information architecture has accreted organically** over many phases. A new user faces:

- **5 setup screens** before they can start a trip (Dashboard → Env → Profile → Duration → Start Planning)
- **5 progressively-locked result tabs** (Briefing → Gear → Summary → Journal → Done) gated by `isMissionLocked` flags
- **3-deep modal nesting** in some flows (Global Menu → User Profile → Change Password)
- **4-sub-step first-run welcome dialog** (Preset → Import → Gear Closet → Success)
- **10+ items in the global menu** with no categorization
- **17+ distinct modals** scattered across the codebase

**Highest-leverage improvements (do these first):**

1. **Reduce first-run from 4 sub-steps to 2** (Preset → Done). Move import + gear-closet to a Settings → "Import data" link so the user can defer it.
2. **Add a visible "where am I" breadcrumb** at the top of every modal so the user never gets lost 3 levels deep.
3. **Group the 10+ global menu items** into 3-4 logical categories (Account, Trip Tools, Data, Help).
4. **Add an in-app onboarding tour** for first-time users — 3-5 highlighted tooltips that show the main flows.
5. **Refactor Preferences to a left-rail nav** instead of a long scrolling page.

---

## 1. Current Architecture Map

### 1.1 Top-level navigation

```
┌────────────────────────────────────────────────────────────────────┐
│ App (index.html / dialog.html)                                     │
│                                                                    │
│  ┌─ Auth pages ─┐  ┌─ Setup wizard (5 steps) ─┐  ┌─ Result view ─┐│
│  │ login.html   │  │ step-0: Dashboard        │  │ briefing      ││
│  │ forgot.html  │  │ step-1: Environment      │  │ gear          ││
│  │ reset.html   │  │ step-2: Trip Profile     │  │ summary       ││
│  │ landing.html │  │ step-3: Duration         │  │ journal       ││
│  └──────────────┘  │ step-4: (RESULTS: Brief) │  │ completed     ││
│                    └──────────────────────────┘  └───────────────┘│
└────────────────────────────────────────────────────────────────────┘
```

The user enters the setup wizard → completes 3 form steps → "START PLANNING" transitions to result view (5 tabs) → progress through tabs unlocks the next.

### 1.2 Dashboard (`step-0`)

**Top-to-bottom:**

1. Brand mark + welcome text
2. Base weather widget (collapsed, "HOME")
3. **API key warning banners** (if missing keys)
4. Stale data notice (if forecast >15min old)
5. **Active mission summary card** (if `lastApiResult` exists)
6. **Primary actions** (NEW TRIP, HISTORY)
7. **Management grid** (Favourite Locations, Plugins)
8. Trip Inspiration section (auto-generated)
9. Featured card: Last Adventure (if logs exist)
10. Lifetime metrics footer

**Entry points into modals from dashboard:**

- User pill (top right) → Global menu
- NEW TRIP → setup wizard step-1
- HISTORY → Past Trip Logs modal
- Favourite Locations card → Favourites modal
- Plugins card → Preferences (plugins section)
- Inspiration card → trip planning (pre-fills location)

### 1.3 Result view tabs

| Tab | Unlocked when | What it shows |
|---|---|---|
| **Briefing** | Mission generated (always) | Weather forecast, location, trip stats |
| **Gear** | After generating | Pack checklist (can be locked) |
| **Summary** | After `isMissionLocked` | Final loadout + nutrition + safety |
| **Journal** | After `isMissionLocked` | Trip notes, post-trip reflection |
| **Completed** | After `isMissionCompleted` | Final report, confetti, trophy |

**Tab navigation is gated** — a user can only advance to the next tab by completing prerequisites (e.g., "Complete gear checklist to proceed" toast).

### 1.4 Modal inventory (17+ modals)

| Modal | Entry points | Triggers | Notes |
|---|---|---|---|
| **Favourite Locations** | Dashboard mgmt card, Step-1 env, Header avatar | `globalOpenBucketListModal` | Lazy loaded |
| **Celestial Outlook** | Global menu, Gear tab | `globalOpenLazyModal('astro')` | Lazy loaded |
| **Lunar Forecast** | Global menu, Gear tab | `globalOpenLazyModal('lunar')` | Lazy loaded |
| **Pack Optimizer / Logic Tuner** | Global menu, Gear tab, Plugins | `globalOpenGearConfigurationDirect` | Lazy loaded + fragment |
| **Gear Inventory / All Gear Manager** | Global menu, Plugins | `globalOpenAllGearManagerDirect` | Lazy loaded + fragment |
| **Map View** | Global menu, Location input | `globalOpenMap` / `globalOpenMapView` | Lazy loaded + Leaflet |
| **User Profile** | User pill | `globalOpenProfileModal` | Contains 3 sub-dialogs |
| **Change Password** | User Profile | `globalOpenAccountDialog('password')` | Sub-dialog |
| **Send Feedback** | User Profile | `globalOpenAccountDialog('feedback')` | Sub-dialog |
| **Delete Account** | User Profile | `globalOpenAccountDialog('delete')` | Sub-dialog |
| **Sign Out** | User Profile, Global menu | `globalShowSignOutConfirmModal` | Standalone confirm |
| **Crew Quick Editor** | User Profile, Step-2 team | `globalOpenCrewQuickEditor` | Roster mgmt |
| **Settings (Preferences)** | Global menu, Dashboard | `globalOpenPreferencesModal` | 6+ sections |
| **Sync / Import Dialog** | Global menu, First-run | `globalStartImportFlow` | CSV import |
| **Trends** | Briefing tab | `globalOpenTrends` | Stat trends |
| **Insights** | Briefing tab | `globalOpenInsights` | AI insights |
| **Pitch Assistant** | Gear tab | `globalOpenPitchAssistant` | AI pitch |
| **Notification Center** | Header bell | `globalOpenNotificationCenter` | Inbox |
| **Calendar Auth** | Briefing tab (when syncing) | `globalShowCalendarAuthModal` | OAuth grant |
| **First-run welcome** | First visit | `showImportSampleDataDialog` | 4 sub-steps |
| **Welcome back** | Returning user | `showWelcomeBackDialog` | 1 step |
| **Preset info popover** | First-run `?` button | `globalShowPresetInfo` | Plugin catalog |
| **Missing API key** | Plugin triggers | `globalShowMissingApiKeyModal` | Per-plugin |
| **Confirm dialog** | Various actions | `globalShowConfirmDialog` | Generic confirm |
| **Sign out confirm** | Sign out | `globalShowSignOutConfirmModal` | Standalone |

### 1.5 Deep nesting examples (3 levels)

| Level 1 | Level 2 | Level 3 | What it does |
|---|---|---|---|
| Global menu | User Profile | Change Password | Update password |
| Global menu | User Profile | Feedback | Send feedback |
| Global menu | User Profile | Delete Account | Delete account |
| User Profile | Crew Quick Editor | (re-opens) | Edit team |
| Global menu | Pack Optimizer | Logic Tuner | Edit rule |
| Setup Step-1 | Favourite Locations | Add/Edit location | Save favourite |
| Welcome dialog | Preset info popover | (no further) | View plugin list |
| Global menu | Import Dialog | Onboarding import | Drop CSV |

### 1.6 Onboarding flow (first-run, 4 sub-steps)

```
┌─ first-run-step-1: Preset ────────────────────┐
│  🟢 Basic Version  |  🚀 Pro Version          │
│  [continue]                                   │
└────────────────────┬──────────────────────────┘
                     │ applySelectedPreset
                     ▼
┌─ first-run-step-2: Importing systems ─────────┐
│  [progress bar: 10% → 80%]                    │
│  (auto-advances when importSampleData done)   │
└────────────────────┬──────────────────────────┘
                     │
                     ▼
┌─ first-run-step-3: Gear Closet ───────────────┐
│  📥 Use Sample Data (RECOMMENDED)             │
│  📄 Import from Pack Wizard / CSV             │
│  ✨ Start Empty                               │
└────────────────────┬──────────────────────────┘
                     │ globalHandleGearClosetChoice
                     ▼
┌─ first-run-step-4: Success ───────────────────┐
│  "Setup Complete!"                            │
│  [OK, Let's Go!]                              │
└───────────────────────────────────────────────┘
```

The user **cannot go back** to a previous step. If they pick "Import from CSV" on step-3, the import dialog opens AFTER the success screen — counter-intuitive.

---

## 2. Pain Points (Categorized)

### 2.1 🔴 High-impact pain points (blocks / confuses users)

| # | Pain point | Evidence | Affected users |
|---|---|---|---|
| **P1** | First-run has 4 sub-steps; user can't go back | `FirstRunHandler.html:530-650` | All new users |
| **P2** | 5 setup screens + 5 result tabs = 10 distinct screens | `Wizard_TripSetup.html`, `Client_Navigation.html` | New users (overwhelmed) |
| **P3** | Global menu has 10+ items in a flat list | `Client_Modals.html:globalHandleMenuAction` | All users (wall of choices) |
| **P4** | Live vs Mock toggle hidden in Step-1 with no explainer | `Step_Environment.html:7-13` | New users (don't know what "mock" means) |
| **P5** | API key missing shows as banner but no "What is this?" link | `Component_ApiKeyWarning.html` | New users (skip) |
| **P6** | User Profile nests 3 sub-dialogs (password / feedback / delete) | `Client_Modals.html:globalOpenProfileModal` | All users (3-deep modal) |
| **P7** | Tab progression uses 🔒 toasts; no "what unlocks this?" hint | `Client_Navigation.html:globalSwitchMainTab` | New users (locked out) |
| **P8** | 17+ modals with no central "where am I?" indicator | All modals | All users (lost) |
| **P9** | Preferences (Settings) is a long scrolling page; no nav rail | `Component_Preferences.html` | All users (overwhelmed) |
| **P10** | Sign Out has 2-step confirm (button → confirm modal) | `Client_Modals.html:globalLogout` | Power users (extra click) |

### 2.2 🟡 Medium-impact pain points (annoying but workable)

| # | Pain point | Evidence |
|---|---|---|
| **P11** | Inspired-by modal has no history of "what trips did I generate" | `Component_Inspiration.html` |
| **P12** | Mock scenarios (clear/bad/extreme/heat/night) have no preview | `Step_Environment.html:35-46` |
| **P13** | No way to rename a saved trip from the dashboard | `globalShowPastLogs` |
| **P14** | "Pack Optimizer" and "Pack Wizard" both exist with overlapping scope; users don't know the difference | `Client_Modals.html` actions |
| **P15** | Recent locations stack can grow unbounded | `Step_Environment.html:#recent-locations` |
| **P16** | First-run "Welcome Back" dialog asks for preset even when user has data | `FirstRunHandler.html:showWelcomeBackDialog` |
| **P17** | No "what changed" notification when a plugin toggle affects a flow | `Component_PluginsManager.html` |
| **P18** | Forecast cache TTL not surfaced; users hit "stale data" without understanding why | `Step_Dashboard.html:#stale-data-notice` |
| **P19** | No keyboard shortcut hint overlay (e.g. "press ?" for help) | n/a |
| **P20** | Map, Favourites, Crew all require location to be useful; no "set home base" prompt | various |

### 2.3 🟢 Low-impact (polish)

| # | Pain point |
|---|---|
| **P21** | Mix of inline `onclick` and `addEventListener` (50/50) makes hover states inconsistent |
| **P22** | No "back" button in modals; ESC/backdrop click is the only escape |
| **P23** | Toast position is sometimes bottom-right, sometimes inline |
| **P24** | Empty states are inconsistent (some show "No data", some show nothing) |
| **P25** | Loading states are inconsistent (spinner + text vs. skeleton) |
| **P26** | Tooltips overlap each other on the dashboard |
| **P27** | "Buy me a coffee" link is in dashboard bottom-right; no place to ask for help/support |
| **P28** | No "dark mode / light mode" toggle (always dark) |
| **P29** | `prefers-reduced-motion` not universally honored |
| **P30** | Hard-coded English in 50+ files; no i18n layer |

---

## 3. Phased Recommendations

### Phase 41 — Foundation (Quick Wins) | ~1-2 days

> Low-risk, high-visibility. Ship as a single PR.

| ID | Change | Addresses | Effort |
|---|---|---|---|
| **41a** | **Reduce first-run from 4 sub-steps to 2**: Combine "Preset" + "Gear Closet" into one step (radio button "Use sample / Import / Start empty" → "Continue"). Keep "Importing systems" + "Success" as their own sub-steps. | P1 | 2-3h |
| **41b** | **Add Live/Mock explainer tooltip** to Step-1 forecast source: "🧪 Mock = sample data for testing" | P4 | 1h |
| **41c** | **Group global menu into 3 sections** (Account, Trip Tools, Data) with subtle dividers + section headers. | P3 | 2h |
| **41d** | **Add "Press ?" hint to dashboard** that shows a keyboard shortcut overlay (esc to close, etc.) | P19, P22 | 1h |
| **41e** | **Add breadcrumb to all modals** at the top: "👥 User Profile › Account Settings" — shows the parent context. | P8 | 3h |
| **41f** | **Tighten tab progression messaging**: replace "🔒 Complete gear checklist to proceed" with "🔒 Mark 3 more items as packed to unlock Summary →" | P7 | 2h |
| **41g** | **Add "What is this?" link to API key warning** that opens a small explainer dialog (data privacy + cost) | P5 | 1h |
| **41h** | **Move Sign Out from 2-step to 1-step** with a hold-to-confirm button pattern (300ms press → action) | P10 | 2h |

**Total Phase 41 effort:** ~15h (1-2 days)

### Phase 42 — Onboarding & Guidance (Medium) | ~4-5 days

> Make the app self-teaching for new users + reduce the worst modal-stacking issues. Reduces support burden.

| ID | Change | Addresses | Effort |
|---|---|---|---|
| **42a** | **Add 3-step in-app onboarding tour** (uses `Component_OnboardingSpotlight`): <br>1. "Click here to start a trip" (highlights NEW TRIP) <br>2. "This is your forecast source" (Step-1) <br>3. "Lock your mission when ready" (Gear tab) | P2, P16 | 1 day |
| **42b** | **Add "what unlocks this tab" hover hint** to the 🔒 lock icons in the Mission Stepper | P7 | 2h |
| **42c** | **Add preview thumbnails to Mock scenarios** (clear/bad/extreme/heat/night) so users see what each looks like | P12 | 3h |
| **42d** | **Add "Rename trip" affordance** in Past Trip Logs modal | P13 | 2h |
| **42e** | **Reduce Crew Quick Editor nesting** — open it directly from the User Profile's "ADVENTURE TEAM" button (no double-modal) | P6 | 2h |
| **42f** | **Add "History of generated trips" list** to Inspiration section so users can re-trigger a previous one | P11 | 1 day |
| **42g** | **Disambiguate "Pack Optimizer" vs "Pack Wizard"** — rename one or merge their help text | P14 | 1h |
| **42h** | **Add "Set home base" prompt** when location has never been set, with a single "Use my current location" button | P20 | 3h |
| **42i** | **Consolidate User Profile sub-dialogs** into a single modal with tabs (Profile / Password / Feedback / Account) — eliminates 3-deep modal nesting. *(Pulled up from Phase 43 — directly addresses the worst of P6.)* | P6 | 1 day |
| **42j** | **Add modal stack indicator** (top of every modal): "← Back to User Profile" or breadcrumb. Click to close all. *(Pulled up from Phase 43 — complements 41e for full disambiguation.)* | P8 | 1 day |
| **42k** | **Add empty-state for fresh-install dashboard** (no trips, no favourites): single welcoming CTA "Start your first trip" | completeness | 2h |

**Total Phase 42 effort:** ~4-5 days

### Phase 43 — Information Architecture (Large) | ~4-5 days

> Restructure the deepest, densest screens after Phase 42 has flattened the modal stack.

| ID | Change | Addresses | Effort |
|---|---|---|---|
| **43a** | **Refactor Preferences to left-rail nav**: section list on left (Account, API Keys, Plugins, Gear, Weather, Help), content on right. Replaces the current long scroll. | P9 | 2 days |
| **43b** | **Split the 5-tab result view into a wizard** with clear progress (Step 1/5) and inline help per tab | P2 | 2 days |
| **43c** | **Add a dedicated Help / Documentation page** in the global menu: keyboard shortcuts, FAQ, contact | P19, P27 | 1 day |
| **43d** | **Add a "Workspace stats" dashboard card** (already partially there as "Lifetime Metrics") — promote to its own card with click-through to details | P19 | 1 day |

> **Note:** 42i (User Profile tabs) and 42j (modal stack indicator) were moved from Phase 43 to Phase 42 — they directly address P6 (3-deep modal nesting) and don't need the full Phase 43 architecture work to ship.

**Total Phase 43 effort:** ~4-5 days

### Phase 44 — Polish (Final pass) | ~2-3 days

> Standardize visual + interaction patterns.

| ID | Change | Addresses | Effort |
|---|---|---|---|
| **44a** | **Standardize toast position** to bottom-right globally (not inline or top) | P23 | 1h |
| **44b** | **Standardize empty states** — every list/grid shows a friendly empty state with a CTA | P24 | 3h |
| **44c** | **Standardize loading states** — every async fetch shows a skeleton matching the destination's content shape | P25 | 1 day |
| **44d** | **Add reduced-motion CSS** for all animations (already partially in Step_Dashboard.html) | P29 | 1h |
| **44e** | **Audit tooltip z-stacking** — prevent overlap on dashboard | P26 | 2h |
| **44f** | **Migrate remaining inline onclick to addEventListener** (consistency + better debugging) | P21 | 1 day |
| **44g** | **Add a per-modal "Where am I?" breadcrumb** (Phase 41e) with consistent chrome | P8 | (covers with 41e) |

**Total Phase 44 effort:** ~2-3 days

---

## 4. Phased Todos (Implementation Order)

### Phase 41 (Foundation) — 1-2 days

- [ ] **41a** Reduce first-run to 2 sub-steps (Preset → Done, move import choice to Settings)
- [ ] **41b** Add Live/Mock explainer tooltip on Step-1
- [ ] **41c** Group global menu into 3 sections (Account / Trip Tools / Data)
- [ ] **41d** Add keyboard shortcut overlay (press `?` from anywhere)
- [ ] **41e** Add "where am I" breadcrumb to all modals
- [ ] **41f** Tighten tab progression lock messages
- [ ] **41g** Add "What is this?" link to API key warning
- [ ] **41h** Replace Sign Out 2-step with hold-to-confirm

### Phase 42 (Onboarding) — 4-5 days

- [ ] **42a** Build 3-step in-app onboarding tour for new users
- [ ] **42b** Add hover hints to locked tabs ("Mark 3 more items to unlock")
- [ ] **42c** Add preview thumbnails to Mock scenarios
- [ ] **42d** Add "Rename trip" in Past Trip Logs
- [ ] **42e** Reduce Crew Quick Editor nesting from User Profile
- [ ] **42f** Add "Generated trips history" to Inspiration
- [ ] **42g** Disambiguate Pack Optimizer vs Pack Wizard
- [ ] **42h** Add "Set home base" prompt for first-time location
- [ ] **42i** Consolidate User Profile sub-dialogs into tabs *(moved up from Phase 43)*
- [ ] **42j** Add modal stack indicator with "back" affordance *(moved up from Phase 43)*
- [ ] **42k** Add empty-state for fresh-install dashboard

### Phase 43 (Architecture) — 4-5 days

- [ ] **43a** Refactor Preferences to left-rail nav
- [ ] **43b** Convert 5-tab result view into a wizard
- [ ] **43c** Build Help / Documentation page
- [ ] **43d** Promote Lifetime Metrics to a first-class dashboard card

### Phase 44 (Polish) — 2-3 days

- [ ] **44a** Standardize toast position globally
- [ ] **44b** Standardize empty states across all lists/grids
- [ ] **44c** Standardize loading states (skeletons)
- [ ] **44d** Add reduced-motion CSS globally
- [ ] **44e** Fix tooltip z-stacking on dashboard
- [ ] **44f** Migrate remaining inline onclick to addEventListener

### Backlog (post-audit, lower priority)

- [ ] **B1** Add a "Light mode" toggle (currently always dark)
- [ ] **B2** Add an i18n layer with 1-2 locales (en + es)
- [ ] **B3** Add PWA / offline support (see ARCHITECTURE.md §8)
- [ ] **B4** Add service-worker for offline trip drafts
- [ ] **B5** Add push notifications for weather alerts

---

## 5. Acceptance Criteria per Phase

### Phase 41 acceptance

- A new user can complete first-run in **2 sub-steps** instead of 4 (down from ~4 clicks to 2)
- The global menu shows **section headers** so users can scan groups, not individuals
- Every modal has a **breadcrumb** at the top showing parent context
- The 🔒 lock messages tell users **what to do to unlock**, not just "locked"

### Phase 42 acceptance

- First-time users see a **3-stop tour** the first time they hit the dashboard
- All locked tabs have a **hover tooltip** explaining the unlock condition
- A returning user can find their **last 5 generated inspiration trips** without scrolling the dashboard
- The deepest modal stack is **2 levels** instead of 3 (User Profile tabs vs sub-dialogs)
- Every modal has a **breadcrumb + back affordance** (from 42i + 42j + 41e)
- A fresh-install dashboard shows a **welcoming empty-state** with a CTA

### Phase 43 acceptance

- Preferences is **navigable via left rail** (no long scroll)
- The 5-tab result view shows **wizard-style progress** (Step 1/5, Step 2/5…)

### Phase 44 acceptance

- All toasts appear in the **same position** globally
- All async fetches show a **content-shaped skeleton** during load
- No `prefers-reduced-motion` user sees animations they didn't opt into

---

## 6. Open Questions for the User

Before starting Phase 41, please clarify:

1. **Are these the right priorities?** Some users may prefer the wizard (43d) over the menu groups (41c). Want to discuss?
2. **Onboarding tour audience** — should it be skippable on first run, or mandatory? (42a)
3. **Sign out confirm** — hold-to-confirm is novel; some users prefer the traditional 2-step. (41h)
4. **First-run reduction** — is 2 sub-steps the right target, or do you want to keep the 4-step flow for power users? (41a)
5. **Modal stack indicator** — should the "back" button always close the current modal, or maintain state? (43c)
6. **Light mode** — backlog or should we prioritize it? (B1)
7. **i18n** — backlog or should we plan for a second locale in the same milestone? (B2)

---

## 7. Cross-References

- `ARCHITECTURE.md` — technical debt, i18n plan, theme tokens, PWA
- `PROJECT_GUIDELINES.md` — coding style, test rules
- `Component_OnboardingSpotlight.html` — existing onboarding component (already loaded)
- `Component_ApiKeyWarning.html` — existing API key banner (extends for 41g)
- `Client_Modals.html` — modal opener registry (the entry-point of every modal)
- `Client_Navigation.html:globalSwitchMainTab` — tab gating logic (extends for 41f, 42b)
- `FirstRunHandler.html:showImportSampleDataDialog` — 4-step welcome (refactor for 41a)
