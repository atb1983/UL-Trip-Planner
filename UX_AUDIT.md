# UX Audit & Improvement Plan — UL Trip Planner

> **Status:** Living document. Tracks the work needed to make the app's flow, dialogs, and navigation discoverable, shallow, and intuitive for new users. Last updated: 2026-07-10 (rewrite #2 — corrections from user feedback).
>
> **Companion to:** `ARCHITECTURE.md` (technical debt), `PROJECT_GUIDELINES.md` (code style). This doc is **about the user's journey** through the app, not the code.

---

## 0. TL;DR

The app is feature-rich and well-engineered, and the information architecture is actually more mature than the first pass of this audit suggested. After a deeper read with the user's clarifications, the corrections are:

- **❌ WRONG (corrected):** "Preferences is a long scrolling page; no nav rail" — Preferences already has a 240px left-rail with 6 sections (Preferences, Plugins, API Keys, Notifications, Inspiration, Support), Pro-only items render as locked/grayed-out, search bar with debounced filter, tier switcher in the header. (See `Component_Preferences.html:33-41` and `:540-580`.)
- **⚠️ REFRAMED:** The 10+ items in the global menu are NOT "overwhelming" by mistake — they're the **Basic/Pro tier-aware design philosophy** at work. Basic = curated, safe defaults. Pro = user can enable whatever plugin they see fit. The "wall of options" for Pro users is their own doing, and that's intentional.
- **🤔 DEBATED:** The 4 setup steps + 5 result tabs (9 screens total) is a real trade-off, not a clear win. The 4 setup steps are necessary (it's a form wizard). The 5 result tabs read as "one trip view, multiple angles" rather than "5 more screens to navigate." My honest take: **keep the 4+5 with light improvements** rather than a full refactor.

**Still-valid highest-leverage improvements:**

1. **Reduce first-run from 4 sub-steps to 2** (Preset → Done). Move import + gear-closet to a Settings → "Import data" link so the user can defer it.
2. **Add a visible "where am I" breadcrumb** at the top of every modal so the user never gets lost 3 levels deep.
3. **Consolidate User Profile sub-dialogs** into a single modal with tabs — eliminates 3-deep modal nesting (P6).
4. **Convert the 5-tab result view to a wizard-with-sticky-nav** — light improvement, not a full refactor. Adds "Step 1/5" labels and a sticky section nav without breaking existing tab logic.

**Already-shipping, not a problem:**

- ✅ Preferences left-rail nav (`P9` — was wrong)
- ✅ Global menu grouping into 6 sections (`P3` — was overstated)
- ✅ Basic/Pro tier distinction in Preferences (locked vs unlocked items, tier switcher in header)

---

## 1. Current Architecture Map

### 1.1 Top-level navigation

```
┌────────────────────────────────────────────────────────────────────┐
│ App (index.html / dialog.html)                                     │
│                                                                    │
│  ┌─ Auth pages ─┐  ┌─ Setup wizard (4 steps) ─┐  ┌─ Result view ─┐│
│  │ login.html   │  │ step-0: Dashboard        │  │ briefing      ││
│  │ forgot.html  │  │ step-1: Environment      │  │ gear          ││
│  │ reset.html   │  │ step-2: Trip Profile     │  │ summary       ││
│  │ landing.html │  │ step-3: Duration         │  │ journal       ││
│  └──────────────┘  └──────────────────────────┘  │ completed     ││
│                                                   └───────────────┘│
└────────────────────────────────────────────────────────────────────┘
```

The user enters the setup wizard → completes 3 form steps → "START PLANNING" transitions to result view (5 tabs) → progress through tabs unlocks the next.

**Honest count of screens for a new user:** 4 setup + 5 result = 9 distinct screens. But the 5 result tabs read as **one workspace, five angles** (not "5 more steps to navigate") because the tab nav is sticky and back-and-forth navigation is unrestricted. Only the FORWARD path is gated (you can't skip to Journal without completing Summary). I'll address this in §6 (4+5 architecture analysis).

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

### 1.3 Result view tabs (the "5-step workspace")

| Tab | Unlocked when | What it shows |
|---|---|---|
| **Briefing** | Mission generated (always) | Weather forecast, location, trip stats |
| **Gear** | After generating | Pack checklist (can be locked) |
| **Summary** | After `isMissionLocked` | Final loadout + nutrition + safety |
| **Journal** | After `isMissionLocked` | Trip notes, post-trip reflection |
| **Completed** | After `isMissionCompleted` | Final report, confetti, trophy |

**Tab navigation is gated forward, unrestricted backward.** A user can jump back to any previous tab but can't skip ahead without completing prerequisites (e.g., "Complete gear checklist to proceed" toast).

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
| **Settings (Preferences)** | Global menu, Dashboard | `globalOpenPreferencesModal` | 6 sections, left-rail nav |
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
| **Onboarding tour banners** | First dashboard visit | `Component_OnboardingSpotlight` | Pref-hub + Gear-Inventory tours |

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

The User Profile → sub-dialog stack is the **worst offender** (P6). Easy fix: consolidate the 3 sub-dialogs into tabs (see Phase 42i).

### 1.6 Onboarding: 4-step welcome + separate tour

**Two distinct onboarding mechanisms** — not redundant:

**A. First-run welcome dialog** (4 sub-steps, mandatory on first visit, blocks until dismissed)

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

**B. In-app tour banners** (`Component_OnboardingSpotlight.html`)

Two separate tour banners, each shows once per browser:

1. **"New: Preferences Hub"** — blue banner bottom-center, points to the hamburger menu, explains the new Preferences modal. Auto-dismisses after 12s.
2. **"Gear Inventory"** — green banner, fires when user opens the All Gear Manager panel for the first time. Auto-dismisses after 30s.

The tour banners serve a different purpose from the welcome dialog:

- **Welcome dialog** = "set up your account" (account-creation onboarding, mandatory)
- **Tour banners** = "discover new features" (feature-discovery onboarding, opt-out)

They're complementary, not redundant. The user's intuition is right.

### 1.7 System options menu (already grouped!)

The "10+ items in a flat list" claim was overstated. The current menu is **already grouped into 6 sections**:

```
┌─ 🛠️ SYSTEM OPTIONS ────────────────────────┐
│                                              │
│  👤 [user pill, clickable → profile]        │
│                                              │
│  📋 PLANNER DATA                             │
│    🌟 Favourite Locations                    │
│    🗺️ Map                                    │
│                                              │
│  📦 INVENTORY                                │
│    ⚙️ Pack Optimizer                         │
│    📦 Gear Inventory                         │
│                                              │
│  🔭 ASTRONOMY                                │
│    🔭 Celestial Outlook                      │
│    🌙 Lunar Forecast                         │
│                                              │
│  💖 COMMUNITY                                │
│    ☕ Buy Me a Coffee                        │
│                                              │
│  ⚙️ PERSONAL                                │
│    ⚙️ Preferences                            │
│                                              │
│  🛠️ DEVELOPER (dev-only, hidden by default) │
│    🛠️ Developer Tools                        │
│    🗑️ Factory Reset                          │
└──────────────────────────────────────────────┘
```

So `P3` ("10+ items in a flat list") is **wrong** — the menu is already grouped with section headers and color accents. What IS a real concern is that Pro-only items are mixed with basic items, but that's an **affordance problem** (basic users see "Pack Optimizer" and might think it's free) not a structural one.

### 1.8 Preferences (corrected — has a left rail)

The "long scrolling page; no nav rail" claim was **wrong**. Preferences is a full 2-column layout:

```
┌────────────────────────────────────────────────────────────┐
│ 👤 [avatar] | user@email        | 👤 Basic | ⭐ Pro | 💾   │ ← header
├──────────────┬─────────────────────────────────────────────┤
│  Side Nav    │   Search bar: 🔍 [___________]             │
│              │                                              │
│  🎨 Prefs    │   ┌─ 🎨 PREFERENCES ────────────┐           │
│  🧩 Plugins  │   │ Activities / Units / Ultra  │           │
│  🔑 API Keys │   └────────────────────────────┘           │
│  🔔 Notifs   │                                              │
│  🚀 Insp.    │   ┌─ 🧩 PLUGINS (Pro) ──────────┐           │
│  ☕ Support  │   │ Basic + Pro plugin tiles    │           │
│              │   └────────────────────────────┘           │
│  (scrollable)│                                              │
│              │   ┌─ 🔑 API KEYS ───────────────┐           │
│              │   │ OpenWeather / NASA / ORS    │           │
│              │   └────────────────────────────┘           │
│              │                                              │
│              │   ┌─ 🔔 NOTIFICATIONS (Pro) ───┐           │
│              │   │ Celestial / Weather / Remind │           │
│              │   └────────────────────────────┘           │
│              │                                              │
│              │   ┌─ ☕ SUPPORT ────────────────┐           │
│              │   │ Buy Me a Coffee            │           │
│              │   └────────────────────────────┘           │
└──────────────┴─────────────────────────────────────────────┘
```

Pro-only items in the side-nav render as grayed-out with a `PRO` pill. The user sees what they'd unlock without losing the visual path. The tier switcher in the header is a soft-refresh that re-renders the entire prefs dialog in place.

`P9` is **resolved**. The audit was wrong.

---

## 2. Tier-aware design philosophy (the real story)

This is the most important section of the rewrite. The first pass of the audit framed the 10+ menu items as "overwhelming." The user corrected me: **the menu is intentionally tier-aware**.

### 2.1 The contract

**Basic user** (default, no payment):
- Sees the menu's full layout, but only basic items are functional
- Pro-only items render as locked/grayed-out (e.g., "Pack Optimizer" shows but is `disabled`)
- Plugins section in Preferences shows the yellow "Basic User Mode" banner explaining the difference
- The tier switcher in Preferences header lets them try Pro mode (toggling persists to `user_tier='pro'` in localStorage + server)

**Pro user**:
- Sees all menu items functional
- All plugin tiles enabled (subject to key configuration)
- Pro-only Preferences sections (Notifications, Inspiration) are visible

**Developer user** (server-flagged, separate from Pro):
- Sees the 🛠️ DEVELOPER section in the menu (hidden from non-devs via `display:none` on `#menu-admin-section`)
- Developer Tools modal with masked env-key list + dev cache controls

### 2.2 Why this matters for the audit

**The "wall of options" for Pro users is their own doing.** If a Pro user enables 12 plugins and the menu shows 12 plugin-related items, that's not a UX problem — it's user choice. The audit should NOT recommend removing items.

**What the audit SHOULD recommend:**

| Pain point | Real concern | Right fix |
|---|---|---|
| Basic users see "Pack Optimizer" and think it's free | Affordance, not structure | Add `PRO` badge to Pro-only menu items (like Preferences tiles already do) |
| Pro users enable too many plugins | User choice, not a bug | Soft cap with a "are you sure?" prompt, NOT a hidden list |
| New users don't know which options apply to them | Discoverability | First-time Basic-mode banner explaining the tier system |

### 2.3 What the code already does right

- ✅ Side-nav Pro-only items render locked with `PRO` pill (`Component_Preferences.html:548-565`)
- ✅ Plugin tiles show `BASIC` / `PRO` badges (`Component_Preferences.html:152-155`)
- ✅ Tier switcher in Preferences header is a soft-refresh — no flicker (`Component_Preferences.html:717-730`)
- ✅ Pro-only Preferences sections are hidden entirely for basic users (`Component_Preferences.html:537-545`)
- ✅ Developer section is hidden by default, shown only for dev users (`Client_Modals.html:1216-1220`)

### 2.4 What could still be improved (the real tier-aware pain points)

- **Menu items lack PRO badges.** The Preferences tiles show `BASIC`/`PRO` badges, but the system options menu doesn't. A basic user sees "Pack Optimizer" with no visual cue that it's Pro-only. **Quick win: add `PRO` pills to Pro-only menu items.**
- **No first-time tier explainer.** A new Basic user lands in Preferences → Plugins and sees the yellow banner, but they may have closed the menu before that. A small tooltip or banner in the system options menu would help.
- **Tier switch is buried.** The `👤 Basic | ⭐ Pro` switcher lives inside Preferences → header. It would be more discoverable in the system options menu's Personal section.

---

## 3. Pain points (REVISED — corrected P3, P9)

### 3.1 🔴 High-impact pain points (blocks / confuses users)

| # | Pain point | Evidence | Affected users |
|---|---|---|---|
| **P1** | First-run has 4 sub-steps; user can't go back | `FirstRunHandler.html:530-650` | All new users |
| **P2** | 4 setup + 5 result = 9 distinct screens, but the 5 result tabs read as one workspace | `Wizard_TripSetup.html`, `Client_Navigation.html` | New users (minor overwhelm) |
| **P3** | ~~Global menu has 10+ items in a flat list~~ — **CORRECTED**: menu is already grouped; real issue is Pro-only items lack visual PRO badges | `Component_SystemOptions.html:32-90` | Basic users (affordance) |
| **P4** | Live vs Mock toggle hidden in Step-1 with no explainer | `Step_Environment.html:7-13` | New users (don't know what "mock" means) |
| **P5** | API key missing shows as banner but no "What is this?" link | `Component_ApiKeyWarning.html` | New users (skip) |
| **P6** | User Profile nests 3 sub-dialogs (password / feedback / delete) | `Client_Modals.html:globalOpenProfileModal` | All users (3-deep modal) |
| **P7** | Tab progression uses 🔒 toasts; no "what unlocks this?" hint | `Client_Navigation.html:globalSwitchMainTab` | New users (locked out) |
| **P8** | 17+ modals with no central "where am I?" indicator | All modals | All users (lost) |
| **P9** | ~~Preferences is a long scrolling page; no nav rail~~ — **RESOLVED**: left-rail with 6 sections + search + tier switcher is already shipping | `Component_Preferences.html:33-41, :540-580` | n/a |
| **P10** | Sign Out has 2-step confirm (button → confirm modal) | `Client_Modals.html:globalLogout` | Power users (extra click) |

### 3.2 🟡 Medium-impact pain points (annoying but workable)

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
| **P19** | Tier switcher is buried in Preferences header; should be in system options menu | `Component_Preferences.html:386-402` |
| **P20** | Map, Favourites, Crew all require location to be useful; no "set home base" prompt | various |

### 3.3 🟢 Low-impact (polish)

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

## 4. Phased Recommendations (REVISED)

### Phase 41 — Foundation (Quick Wins) | ~1-2 days

> Low-risk, high-visibility. Ship as a single PR.

| ID | Change | Addresses | Effort |
|---|---|---|---|
| **41a** | **Reduce first-run from 4 sub-steps to 2**: Combine "Preset" + "Gear Closet" into one step (radio button "Use sample / Import / Start empty" → "Continue"). Keep "Importing systems" + "Success" as their own sub-steps. | P1 | 2-3h |
| **41b** | **Add Live/Mock explainer tooltip** to Step-1 forecast source: "🧪 Mock = sample data for testing" | P4 | 1h |
| **41c** | **Add PRO badges to Pro-only menu items** in the system options menu (mirror the Preferences tile badges) | P3 (corrected) | 1h |
| **41d** | **Add tier switcher to system options menu** (Personal section) — currently buried in Preferences header | P19 | 2h |
| **41e** | **Add breadcrumb to all modals** at the top: "👥 User Profile › Account Settings" — shows the parent context. | P8 | 3h |
| **41f** | **Tighten tab progression messaging**: replace "🔒 Complete gear checklist to proceed" with "🔒 Mark 3 more items as packed to unlock Summary →" | P7 | 2h |
| **41g** | **Add "What is this?" link to API key warning** that opens a small explainer dialog (data privacy + cost) | P5 | 1h |
| **41h** | **Move Sign Out from 2-step to 1-step** with a hold-to-confirm button pattern (300ms press → action) | P10 | 2h |

**Total Phase 41 effort:** ~15h (1-2 days)

### Phase 42 — Onboarding & Modal Flattening (Medium) | ~4-5 days

> Make the app self-teaching for new users + eliminate 3-deep modal nesting. This is where the highest leverage lives.

| ID | Change | Addresses | Effort |
|---|---|---|---|
| **42a** | **Convert 5-tab result view to wizard-with-sticky-nav** (light improvement, NOT a full refactor — see §6): add "Step 1/5" labels + sticky side-nav with 5 section links. The 5 tabs stay; the new nav just makes the structure visible. | P2 | 1.5 days |
| **42b** | **Add "what unlocks this tab" hover hint** to the 🔒 lock icons in the Mission Stepper | P7 | 2h |
| **42c** | **Add preview thumbnails to Mock scenarios** (clear/bad/extreme/heat/night) so users see what each looks like | P12 | 3h |
| **42d** | **Add "Rename trip" affordance** in Past Trip Logs modal | P13 | 2h |
| **42e** | **Reduce Crew Quick Editor nesting** — open it directly from the User Profile's "ADVENTURE TEAM" button (no double-modal) | P6 | 2h |
| **42f** | **Add "History of generated trips" list** to Inspiration section so users can re-trigger a previous one | P11 | 1 day |
| **42g** | **Disambiguate "Pack Optimizer" vs "Pack Wizard"** — rename one or merge their help text | P14 | 1h |
| **42h** | **Add "Set home base" prompt** when location has never been set, with a single "Use my current location" button | P20 | 3h |
| **42i** | **Consolidate User Profile sub-dialogs** into a single modal with tabs (Profile / Password / Feedback / Account) — eliminates 3-deep modal nesting | P6 | 1 day |
| **42j** | **Add modal stack indicator** (top of every modal): "← Back to User Profile" or breadcrumb. Click to close all. | P8 | 1 day |
| **42k** | **Add empty-state for fresh-install dashboard** (no trips, no favourites): single welcoming CTA "Start your first trip" | completeness | 2h |

**Total Phase 42 effort:** ~4-5 days

### Phase 43 — Architecture & Tier Polish (Large) | ~4-5 days

> After Phase 42 has flattened the modal stack, focus on the 4+5 result view and tier-aware polish.

| ID | Change | Addresses | Effort |
|---|---|---|---|
| **43a** | ~~Refactor Preferences to left-rail nav~~ — **REMOVED (already shipping)** | P9 | done |
| **43b** | ~~Split the 5-tab result view into a wizard~~ — **REPLACED by 42a** (light improvement, not full refactor) | P2 | 42a |
| **43c** | **Add a dedicated Help / Documentation page** in the global menu: keyboard shortcuts, FAQ, contact | P19, P27 | 1 day |
| **43d** | **Promote Lifetime Metrics to a first-class dashboard card** with click-through to details | completeness | 1 day |
| **43e** | **Add a "tier explainer" first-time banner** in the system options menu (Personal section) so basic users understand the Basic/Pro distinction before exploring | tier-aware | 2h |
| **43f** | **Add bulk-action confirmation** for "Enable all Pro plugins" (already a confirm() prompt, but add a soft-cap warning if user enables >10 plugins at once) | tier-aware | 2h |

**Total Phase 43 effort:** ~3-4 days

### Phase 44 — Polish (Final pass) | ~2-3 days

> Standardize visual + interaction patterns.

| ID | Change | Addresses | Effort |
|---|---|---|---|
| **44a** | **Standardize toast position** to bottom-right globally (not inline or top) | P23 | 1h |
| **44b** | **Standardize empty states** — every list/grid shows a friendly empty state with a CTA | P24 | 3h |
| **44c** | **Standardize loading states** — every async fetch shows a skeleton matching the destination's content shape | P25 | 1 day |
| **44d** | **Add reduced-motion CSS** for all animations | P29 | 1h |
| **44e** | **Audit tooltip z-stacking** — prevent overlap on dashboard | P26 | 2h |
| **44f** | **Migrate remaining inline onclick to addEventListener** (consistency + better debugging) | P21 | 1 day |

**Total Phase 44 effort:** ~2-3 days

---

## 5. Phased Todos (Implementation Order)

### Phase 41 (Foundation) — 1-2 days

- [ ] **41a** Reduce first-run to 2 sub-steps (Preset → Done, move import choice to Settings)
- [ ] **41b** Add Live/Mock explainer tooltip on Step-1
- [ ] **41c** Add PRO badges to Pro-only menu items in system options
- [ ] **41d** Add tier switcher to system options menu (Personal section)
- [ ] **41e** Add "where am I" breadcrumb to all modals
- [ ] **41f** Tighten tab progression lock messages
- [ ] **41g** Add "What is this?" link to API key warning
- [ ] **41h** Replace Sign Out 2-step with hold-to-confirm

### Phase 42 (Onboarding) — 4-5 days

- [ ] **42a** Convert 5-tab result view to wizard-with-sticky-nav (Step N/5 labels)
- [ ] **42b** Add hover hints to locked tabs ("Mark 3 more items to unlock")
- [ ] **42c** Add preview thumbnails to Mock scenarios
- [ ] **42d** Add "Rename trip" in Past Trip Logs
- [ ] **42e** Reduce Crew Quick Editor nesting from User Profile
- [ ] **42f** Add "Generated trips history" to Inspiration
- [ ] **42g** Disambiguate Pack Optimizer vs Pack Wizard
- [ ] **42h** Add "Set home base" prompt for first-time location
- [ ] **42i** Consolidate User Profile sub-dialogs into tabs
- [ ] **42j** Add modal stack indicator with "back" affordance
- [ ] **42k** Add empty-state for fresh-install dashboard

### Phase 43 (Architecture & Tier Polish) — 3-4 days

- [ ] **43c** Build Help / Documentation page
- [ ] **43d** Promote Lifetime Metrics to a first-class dashboard card
- [ ] **43e** Add tier explainer banner in system options menu
- [ ] **43f** Add bulk-action confirmation for "Enable all Pro plugins"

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

## 6. Acceptance Criteria per Phase

### Phase 41 acceptance

- A new user can complete first-run in **2 sub-steps** instead of 4
- The system options menu shows **PRO badges** on Pro-only items so basic users know which require an upgrade
- A tier switcher is **visible in the system options menu** (Personal section), not buried in Preferences
- Every modal has a **breadcrumb** at the top showing parent context
- The 🔒 lock messages tell users **what to do to unlock**, not just "locked"

### Phase 42 acceptance

- The 5 result tabs show **"Step 1/5", "Step 2/5"** etc. labels with a sticky side-nav
- All locked tabs have a **hover tooltip** explaining the unlock condition
- A returning user can find their **last 5 generated inspiration trips** without scrolling the dashboard
- The deepest modal stack is **2 levels** instead of 3 (User Profile tabs vs sub-dialogs)
- Every modal has a **breadcrumb + back affordance**
- A fresh-install dashboard shows a **welcoming empty-state** with a CTA

### Phase 43 acceptance

- A Help / Documentation page lives in the system options menu
- The Lifetime Metrics card is a first-class dashboard card
- A first-time Basic user sees a **tier explainer banner** before exploring the menu
- Enabling >10 Pro plugins at once surfaces a **soft-cap warning**

### Phase 44 acceptance

- All toasts appear in the **same position** globally
- All async fetches show a **content-shaped skeleton** during load
- No `prefers-reduced-motion` user sees animations they didn't opt into

---

## 7. The 4+5 architecture: my honest take

The user asked: "is having 1 mission step with 4 steps and then we have other 5 steps for when the trip is already setup a good idea?"

### 7.1 What we have today

- **4 setup steps** (Dashboard → Env → Profile → Duration → Start Planning)
- **5 result tabs** (Briefing → Gear → Summary → Journal → Completed)
- Total: 9 distinct screens for one trip
- The 5 result tabs are **gated forward, unrestricted backward**

### 7.2 The question: is 9 screens too many?

**My honest answer: no, but with a caveat.**

The 4 setup steps are necessary — it's a form wizard. The user must enter location, profile, and duration before the trip can be planned. These are not "screens to navigate" but "fields to fill in." The wizard pattern is correct.

The 5 result tabs are different. They're not "5 more steps" — they're **5 angles on the same trip**. A user moves between Briefing (weather) and Gear (pack list) and Summary (loadout) freely. The forward gating (can't skip Journal) is intentional: it guides the user through the natural workflow of a hiking trip.

### 7.3 Why "9 screens" is the wrong framing

A user testing this app would say:
- "The setup wizard has 4 steps" (feels like a form)
- "After setup, I have 5 tabs to switch between" (feels like a workspace)

Those are different mental models. The 4+5 = 9 framing adds them up and makes both feel heavier than they are.

### 7.4 What I would NOT do: a full refactor

I would NOT recommend converting the 5 result tabs to a single scrolling page. Reasons:

1. **The tab nav is already sticky** — users don't lose context when switching tabs.
2. **The data is generated in stages** — Briefing comes first, then Gear, then Summary. A single page would force the user to scroll past Briefing to see Gear, even when they only want Gear.
3. **The 5 tabs are gantt-chart-shaped** — Summary depends on Gear, Journal depends on Summary, Completed depends on Journal. The forward gating prevents the user from editing a later stage before an earlier one is complete.

A full refactor would lose the staging without gaining much.

### 7.5 What I WOULD do: a light improvement

**Phase 42a (already in the plan):** Add "Step 1/5" labels and a sticky side-nav. This:

- Makes the workspace structure **explicit** instead of hidden in tab chrome
- Gives users a sense of progress without forcing a single page
- Adds a visual cue for the forward-gating (steps 2-5 are "locked" until prerequisites met)
- Light touch: doesn't break existing tab logic, doesn't require a refactor of `Client_Navigation.html:globalSwitchMainTab`

This is a 1.5-day change vs. a 2-day refactor, and the value is comparable.

### 7.6 Alternative architectures I considered (and rejected)

| Alternative | Pros | Cons | Verdict |
|---|---|---|---|
| **Single-page mission view** (all 5 sections stacked, scroll to navigate) | No tab nav learning curve | Forces scrolling past Briefing to see Gear; loses staging context | Rejected — see §7.4 |
| **Wizard-style mission** (Step 4/9, 5/9, etc. with Back/Next) | Predictable | Tedious for power users who want to switch between Briefing and Gear | Rejected — re-invents wizard where tabs are better |
| **Dashboard-as-home-base** (return to Dashboard with "Mission in Progress" card) | Dashboard becomes the home | User loses the dedicated workspace; would need to redesign Dashboard | Rejected — too much churn |
| **Kanban-style** (5 columns side-by-side, drag to advance) | Visual | Requires Kanban training; breaks tab-based UX | Rejected — novel for novelty's sake |
| **Notion-style blocks** (one page, collapsible sections) | Familiar to power users | Reveals all sections at once, which conflicts with the staging model | Rejected |
| **Light improvement: "Step 1/5" labels + sticky side-nav** | Explicit structure, no refactor | Doesn't change the underlying data flow | **Recommended** |

---

## 8. Should the system options menu be context-sensitive?

The user asked: "we need to check if the system options should be visible across the app or some options should be hidden if for instance you are already on the tab briefing page."

### 8.1 My answer: no, keep the menu global

**Context-sensitive menus are a UX anti-pattern.** Reasons:

1. **Disorienting.** If a user opens the menu on the Briefing tab and sees different items than on the Gear tab, they'll wonder "did I break something?" Items shouldn't disappear based on context.
2. **Breaks muscle memory.** Power users learn the menu by position ("Pack Optimizer is the 4th item"). Hiding it on the Briefing tab forces them to re-learn the layout every time.
3. **The menu is a utility, not a navigation.** The system options menu is for global actions (Settings, Profile, Sign Out, Developer Tools). It should always be available because those actions are always relevant.
4. **The current menu items are already global utilities.** Map, Favourites, Crew, etc. — none of them are "context-sensitive to a specific tab." They're all workspace-level tools.

### 8.2 The right way to surface context (if needed)

If a user is on the Briefing tab and wants to see "weather advisories," the right path is:
- Briefing tab has its own inline `Weather Advisories` section (which it does, in `Component_WeatherCard`)
- The Preferences → Notifications section controls which advisories appear

NOT to surface these via the system options menu, because the menu is for global actions, not tab-specific browsing.

### 8.3 One edge case worth considering

There's ONE case where context-sensitive might help: **the Map menu item**. If the user is already on the Map tab (opened via the Briefing tab's "Open Map" link), the system options menu's Map entry is redundant. But the cost of a redundant click (1 extra tap) is much lower than the cost of confusion ("why did Map disappear?").

**Recommendation: keep the menu fully global, all the time.** No context-sensitivity.

### 8.4 What the menu SHOULD do better

Instead of context-sensitivity, the menu could:

1. **Add "Recently used"** at the top — smart surfacing of the 3-5 items the user actually clicks
2. **Highlight active sections** — e.g., if Preferences is open, the menu's Preferences item shows a dot
3. **Add PRO badges to Pro-only items** (Phase 41c) — so basic users know what's available

These are tier-aware improvements, not context-sensitivity.

---

## 9. The first-run + tour question

The user said: "the first time 4 steps with the imports. but also some kind of tour feature."

### 9.1 My take: the 4-step welcome + tour banners serve different purposes

**Welcome dialog** (`FirstRunHandler.html:showImportSampleDataDialog`):
- **Purpose:** Account setup (preset, gear closet, success)
- **Mandatory:** Blocks until user clicks "OK, Let's Go!"
- **Frequency:** Once per browser (gated by `localStorage.has_seen_welcome_message`)
- **What it does:** Initializes the user's workspace (basic vs pro), imports the rule systems, populates the gear closet

**Tour banners** (`Component_OnboardingSpotlight.html`):
- **Purpose:** Feature discovery (Preferences hub, Gear Inventory panel)
- **Opt-out:** Auto-dismisses after 12-30s, or user clicks "Got it"
- **Frequency:** Once per browser per banner (gated by `localStorage.pref_tour_dismissed`, `localStorage.agm_tour_dismissed`)
- **What it does:** Surfaces new features the user might not have noticed

These are complementary:
- Welcome = "set up your account" (one-time setup)
- Tour = "discover new features" (one-time discovery)

**Recommendation: keep both, don't merge.** The user was right to note both exist — they're not redundant, they serve different onboarding moments.

### 9.2 What COULD be improved

- **Welcome dialog step 1** could include a "What is Basic vs Pro?" tooltip (mirrors the `?` button that already shows the plugin catalog)
- **Tour banners** could include a "Show me where this is" button that scrolls to the feature (currently they just dismiss)
- **Welcome dialog** could remember the user's choice and skip step 1 on subsequent installs (if they wiped localStorage but kept their account)

---

## 10. Open Questions for the User

Before starting Phase 41, please confirm:

1. **Phase 41c (PRO badges on menu items)** — agree that this is the right fix for the "Pro-only items lack visual cue" concern? Or do you want the menu to HIDE Pro-only items for basic users entirely?
2. **Phase 41d (tier switcher in system options menu)** — agree that tier switching should be more discoverable, or is Preferences the right home for it?
3. **Phase 42a (wizard-with-sticky-nav)** — agree that this is the right light improvement for the 4+5 architecture, or do you want a full single-page refactor?
4. **Menu context-sensitivity** — agree that the menu should stay fully global, or is there a specific subset of items that should be context-aware?
5. **First-run reduction** — keep 4 sub-steps (your current preference) or reduce to 2 (current Phase 41a recommendation)?
6. **Onboarding tour audience** — should tour banners be mandatory (block until dismissed) or stay opt-out (auto-dismiss after 12-30s)?

---

## 11. Cross-References

- `ARCHITECTURE.md` — technical debt, i18n plan, theme tokens, PWA
- `PROJECT_GUIDELINES.md` — coding style, test rules
- `Component_Preferences.html` — Preferences left-rail nav (Phase 43a already done)
- `Component_OnboardingSpotlight.html` — existing onboarding tour banners
- `Component_ApiKeyWarning.html` — existing API key banner (extends for 41g)
- `Client_Modals.html` — modal opener registry (the entry-point of every modal)
- `Client_Navigation.html:globalSwitchMainTab` — tab gating logic (extends for 42a wizard-with-sticky-nav)
- `FirstRunHandler.html:showImportSampleDataDialog` — 4-step welcome (refactor for 41a)
- `Component_SystemOptions.html` — system options menu (PRO badges for 41c, tier switcher for 41d)
