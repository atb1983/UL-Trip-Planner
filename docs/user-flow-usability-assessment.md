# Trip Dialed — User Flow & Usability Assessment

**Date:** 2026-08-02  
**Status:** Evidence-based assessment and UX recommendations  
**Scope:** Onboarding, Basic/Pro progressive disclosure, dashboard widgets, navigation, Trip Designer, active-trip flow, discoverability, accessibility, and mobile usability  
**Related roadmap:** `docs/architecture-security-ux-remediation-roadmap.md`  
**Related audits:** `proposal/ux-ui-review.md`, `proposal/dashboard_audit.md`, `proposal/trip_designer_uiux_improvements.md`, `proposal/active_trip_uiux_gap.md`

> This document incorporates an important product clarification: Trip Dialed does **not** show every widget and feature to every user at once. Basic and Pro presets, plugin selection, dashboard profiles, and user visibility preferences provide progressive disclosure. The Trip Designer is also not intended to be treated as a blank form: the current implementation restores saved drafts, renders persisted Adventure Crew data, and reuses available location context. Broader automatic hydration of every preference should be verified before being described as guaranteed. The intended experience is primarily confirmation and edit for each trip.

---

## 1. Executive verdict

### Does the app make sense?

**Yes, as a product.** The core promise is coherent:

```text
Set up your preferences once
        ↓
Plan or review a trip
        ↓
Use weather, route, crew, and gear context
        ↓
Pack and deploy
        ↓
Navigate, journal, and review the adventure
```

The strongest product model is not “a dashboard full of tools.” It is:

> **Plan a trip → prepare the right gear → go outside → remember what happened.**

### Is it easy to use?

**It can be easy for a returning user, but the first-use mental model still needs work.** The earlier concern that users would see every widget and feature simultaneously was too broad. The implementation already narrows the experience through:

- Basic versus Pro presets;
- plugin tier gates;
- user-selected plugin visibility;
- dashboard focus profiles for welcome, returning, and active-trip states;
- the `Focus` versus `Everything else` dashboard arrangement;
- collapsed/hidden widget preferences;
- mode-specific shell navigation.

The remaining problem is therefore **not raw feature count alone**. It is the relationship between several concepts:

- workspace tier;
- plugin enablement;
- widget visibility;
- dashboard focus;
- rail/sidebar visibility;
- shell mode;
- inspector panels;
- Trip Designer settings and per-trip overrides.

A user may see only a small subset of the product and still be unsure why something is absent, whether it is disabled, whether it is Pro-only, or whether it belongs in Preferences rather than the trip flow.

### Honest rating

| Dimension | Assessment | Rating |
|---|---|---:|
| Product mental model | Strong: plan, prepare, deploy, journal | 8/10 |
| Basic-user first run | Reasonably focused, but tier/plugin explanations need clarity | 7/10 |
| Pro-user configurability | Powerful and appropriately optional, but can become configuration-heavy | 7/10 |
| Returning-user workflow | Good potential because settings and crew can be reused | 8/10 |
| Trip Designer | More efficient than a blank form when prefill works; still visually dense | 7/10 |
| Navigation | Capable but layered across rail, inspector, panels, and modes | 6.5/10 |
| Mobile usability | Desktop-first and not yet sufficiently proven | 4.5/10 |
| Terminology consistency | Several overlapping gear/trip concepts remain | 6/10 |
| Overall usability today | Strong foundation with avoidable complexity | **7/10** |

The score is higher than a “everything is exposed at once” assessment would suggest. The score remains below excellent because the system’s rules are not always visible to the user.

---

## 2. The intended user mental model

The product should teach one simple hierarchy:

### Level 1 — The trip lifecycle

1. **Set up** — choose Basic or Pro, establish preferences, location, activities, crew, and gear.
2. **Plan** — create a trip using defaults and previous settings.
3. **Prepare** — inspect weather, route, warnings, pack, and crew confirmation.
4. **Go** — deploy the trip and use the active-trip workspace.
5. **Reflect** — journal, save the trip, and review history/stats.

### Level 2 — Personal defaults versus trip choices

This distinction is central and should be visible everywhere:

| Type | Meaning | Examples |
|---|---|---|
| **Saved setup** | Reusable preferences that should not be re-entered for every trip | Adventure Crew, preferred activity, sleep mode, units, home location, gear library, weather preferences |
| **Trip choice** | The current trip’s specific decision | Destination, date, duration, selected crew members, activity variation, route, pack selection |
| **Optional tool** | A capability the user may turn on when useful | Map, celestial, lunar, discovery, optimizer, inspiration, extra widgets |
| **Trip output** | Results generated from the choices | Weather window, warnings, hydration, pack weight, briefing, active timeline |

The Trip Designer should communicate:

> “We remembered your setup. Review what applies to this trip and change anything that is different.”

It should not communicate:

> “Please complete a large six-field form from scratch.”

### Level 3 — Basic and Pro

Basic and Pro should be understood as **workspace complexity and capability choices**, not as two unrelated apps:

- **Basic:** core planning and preparation with a smaller default surface.
- **Pro:** additional advanced plugins and optional tools; the user still chooses which are active.
- **Pro + select all:** an expert workspace for users who deliberately want the complete toolkit.

That final state is valid, but it should be treated as an expert choice rather than the default definition of Pro.

---

## 3. Verified implementation model

This section separates repository evidence from interpretation.

### 3.1 Tier and plugin behavior

The current implementation supports progressive disclosure:

- `src/onboarding/Onboarding_Welcome.html` writes `user_tier` as `basic` or `pro`.
- The Basic preset sets several advanced plugin flags—such as celestial, lunar, map, gear inventory, activities, and Adventure Crew—to disabled. It enables the project’s Basic-tier/core preset set; avoid assuming that every familiar feature is included in Basic.
- The current Pro preset enables the advanced plugin flags listed in its preset configuration. A curated Pro starter set is a recommended future UX change, not the current onboarding behavior.
- `src/components/PluginsManager.html` treats `user_tier` as the canonical tier value and applies Pro gates through `globalGetUserTier()`.
- `src/components/PluginCatalog.generated.html` distinguishes `basic`, `pro`, and system plugin entries and exposes the catalog generated from `fixtures/plugin-surfaces.json5`.
- Switching back to Basic automatically writes `false` for currently enabled Pro-tier plugin flags, preventing stale Pro state from remaining operationally active.
- The onboarding preset details can show Pro-only items in a dimmed/locked section. This is useful as an upgrade explanation, but those items should not become active dashboard surfaces for Basic users.

### 3.2 Dashboard and sidebar behavior

The dashboard is also progressively disclosed after onboarding:

- `src/views/DashboardView.mjs` uses dashboard profiles for welcome, returning, and active-trip contexts.
- The focus map is generated from `fixtures/plugin-surfaces.json5` and determines which widgets receive priority in the `Focus` section.
- Remaining enabled widgets are placed in `Everything else`, which is collapsed by default unless the user has stored a different preference.
- Plugin-disabled widgets are removed from usable dashboard content rather than merely appearing as empty cards.
- User widget visibility is stored through `td_widget_visibility` and synchronized back to the dashboard.
- `src/shell/chrome/RailMounts.mjs` builds dashboard rail entries from enabled plugin surfaces, filters out disabled plugins, and excludes Pro plugin surfaces for Basic users.
- Preferences and the Widgets gallery provide deliberate discovery and control rather than forcing every surface into the main dashboard.
- In the normal catalog-backed runtime, the rail is filtered by tier and plugin state. `RailMounts` also has an early-boot/static fallback list when the plugin catalog is unavailable; this fallback is a compatibility path and should not be treated as the canonical visibility contract.

### 3.3 Important correction to the earlier critique

The product should **not** be described as showing all widgets and features at once by default. A more accurate description is:

> The app has a large capability catalog, but the visible workspace is tier-, plugin-, profile-, and preference-scoped. The main usability risk is that the rules for why a surface is visible or absent are not always obvious.

This changes the recommendation from “hide more features” to:

1. preserve progressive disclosure;
2. make the active scope visible;
3. give users a clear path to discover optional capabilities;
4. prevent Pro configuration from becoming a setup burden;
5. make “why is this missing?” answerable without support.

### 3.4 Trip Designer state and reuse

`src/views/TripDesignerView.mjs` provides evidence for a reuse-oriented flow:

- It defines a canonical draft key, `td_shell_designer_draft`.
- The draft is saved to local storage during the designer flow and restored when the designer is reopened.
- The state is shared through `window.__tripDesignerState` for compatibility with the shell and existing handlers.
- The designer has a draft-saved indicator and supports reset behavior.
- Crew rendering reads the persisted Adventure Crew lists, including `crew_explorers_list`, rather than requiring the user to recreate the roster on every trip.
- The designer renders existing crew members and provides the interaction needed to change the selected crew for the current trip.
- The form is plugin-aware: crew and activity requirements are removed or hidden when the corresponding capability is disabled.
- The repository evidence does not yet prove that every crew edit is isolated to the current trip rather than also changing the saved roster. That saved-roster versus current-trip distinction is a required UX decision and test contract.
- Location support reuses available home/location data and provides picker actions rather than requiring raw coordinate entry.

The correct UX interpretation is:

```text
Saved setup / previous trip
          ↓
Trip Designer loads useful defaults
          ↓
User confirms what applies today
          ↓
User edits exceptions
          ↓
Trip-specific forecast, gear, and warnings are calculated
```

The designer is still visually dense because it exposes Where, What, Who, When, Details, presets, summaries, map/environment previews, and inspector behavior. But the number of visible controls should not be equated with the number of decisions the user must make. If defaults are loaded reliably, the cognitive workload is substantially lower than the raw markup suggests.

---

## 4. Primary journeys

### 4.1 Basic user — first trip

```text
Sign in
  ↓
Choose Basic workspace
  ↓
The Basic-tier/core preset set is enabled
Pro-tier plugins are inactive unless the user upgrades
  ↓
Dashboard shows a focused welcome profile
  ↓
Plan Your First Trip
  ↓
Trip Designer loads saved defaults where available
  ↓
Confirm location, activity, crew if applicable, date, and duration
  ↓
Review weather/gear/conditions
  ↓
Create or deploy trip
```

#### What works

- The Basic preset is a sensible way to reduce initial surface area.
- Core planning can remain useful without requiring Pro configuration.
- A focused welcome dashboard gives the user a clear first action.
- The user is not required to understand the complete plugin catalog before planning.
- Pro-only capabilities may still be listed as locked or dimmed in onboarding/Preferences; they are not active in the Basic workspace. Do not imply that every Pro feature is completely invisible.

#### Main risk

The user may encounter a missing Map, Crew, Activities, Celestial, or other surface without understanding whether it is:

- unavailable in Basic;
- disabled in Preferences;
- unavailable because a prerequisite is missing;
- not relevant to the current dashboard profile;
- hidden in the Widgets gallery or sidebar customization.

#### Recommended copy pattern

Use an explanatory state rather than a silent absence:

> **Map is a Pro tool**  
> Upgrade to Pro to add maps, routes, and waypoints to your workspace.

For a disabled-but-available feature:

> **Map is turned off**  
> Enable it in Preferences or the Widgets gallery.

For a contextually hidden feature:

> **Map appears when a trip location is set**  
> Add an origin to preview the route here.

### 4.2 Basic returning user

```text
Sign in
  ↓
Dashboard restores the Basic workspace and user visibility choices
  ↓
Returning profile shows relevant trip history and core widgets
  ↓
Plan New Trip
  ↓
Trip Designer restores supported saved context and any existing draft
  ↓
User confirms or edits only what changed
  ↓
Review and create
```

The saved crew and draft/location paths are supported by current source evidence. Automatic restoration of activity, date, duration, weather preferences, and every other setting should be treated as a product goal until verified with journey tests.

This is likely the most important Basic flow. The product should optimize for the user who has already done setup once and wants to plan another trip quickly.

### 4.3 Pro user — current behavior and recommended future behavior

**Current implementation:** choosing Pro applies the Pro preset’s advanced plugin flags, which currently enables the advanced plugins listed in `src/onboarding/Onboarding_Welcome.html`. The user can subsequently adjust plugin and widget visibility.

**Recommended future flow:**

```text
Sign in
  ↓
Choose Pro workspace
  ↓
Review the recommended starter set
  ↓
Keep the subset or select additional tools
  ↓
Dashboard shows enabled plugins and profile-prioritized widgets
  ↓
Trip Designer restores supported saved context and drafts
  ↓
Optional tools enrich the review: map, celestial, optimizer, discovery, etc.
```

Pro should feel like:

> “More capability when I need it.”

It should not feel like:

> “I paid for Pro, so I must configure 30 tools before I can start.”

Recommended Pro onboarding behavior—not current behavior unless separately implemented—is:

- Enable a curated Pro starter set.
- Explain that all other Pro plugins are optional.
- Offer **Enable all Pro tools** as an explicit action.
- Show a short preview of what will change before applying it.
- Remember the user’s selection and make it easy to undo.

### 4.4 Pro user — select all plugins (proposed explicit expert mode)

**Current behavior:** the current Pro onboarding preset enables the advanced plugin flags listed in its configuration. It does not yet present “select all” as a separately previewed expert decision with an impact summary.

**Recommended future behavior:** make the following an explicit, user-selected expert action:

```text
Choose Pro
  ↓
Select all Pro plugins
  ↓
Review the resulting workspace summary
  ↓
Apply the workspace
  ↓
Dashboard Focus contains contextually important widgets
  ↓
Everything else contains the remaining enabled widgets
  ↓
User can collapse, hide, filter, or reorder surfaces
```

This is a valid expert mode, not a failure of the product. The safeguards should be:

- Focus remains prioritized even when every plugin is enabled.
- Everything else remains collapsed until opened.
- Categories and search are available in the Widgets gallery.
- The user can return to a curated workspace with one action.
- Newly enabled plugins do not unexpectedly interrupt an active trip.

### 4.5 Existing user with Adventure Crew

The current implementation supports the underlying reuse pattern: persisted crew lists are read and rendered in the designer. The following is the recommended user-facing contract, not a claim that every step is already isolated in storage:

```text
Open Trip Designer
  ↓
Previously configured crew appears in Who
  ↓
The designer presents the crew as the current trip selection/confirmation
  ↓
User keeps the roster, deselects someone, or edits the crew setup
  ↓
Trip calculations use the confirmed roster
```

This is a good model. The crew should be visibly labeled as one of:

- **Using saved crew**;
- **Confirmed for this trip**;
- **Changed for this trip**.

A small “Edit crew” action should open the crew editor without making the user leave the trip context. If the user changes the global roster, the product should distinguish:

- changing the roster for future trips;
- changing only the participants for the current trip.

That distinction prevents an accidental global change when the user only wanted to leave one person out of today’s adventure.

### 4.6 Returning user with a draft

```text
Dashboard or last location
  ↓
Resume draft
  ↓
Trip Designer restores the persisted draft values
  ↓
Draft-saved state is visible
  ↓
User continues, edits, resets, or creates the trip
```

This draft restoration is verified by the canonical `td_shell_designer_draft` contract. It should not be conflated with guaranteed hydration of every long-term preference.

The draft flow should clearly distinguish:

- saved personal defaults;
- an unfinished trip draft;
- an already deployed trip;
- a completed historical trip.

These are different states and should not all be represented as “last trip.”

### 4.7 Active trip

```text
Create/deploy trip
  ↓
Active Trip workspace
  ├── Briefing
  ├── Gear Pack
  ├── Active conditions/timeline
  ├── Journal
  └── Summary
```

This mode-specific rail is conceptually good: once the user is outdoors, the navigation should prioritize active-trip tasks instead of the entire planning catalog.

The transition needs one clear confirmation:

> **Trip ready to deploy**  
> We’ll switch from planning to your active-trip workspace. You can return to the dashboard later.

The user should always know how to return to the designer without losing the draft or deployed state.

---

## 5. Where the experience is genuinely complex

### 5.1 Multiple kinds of visibility

The product has several valid visibility mechanisms:

```text
Tier gate
  → plugin enabled/disabled
    → sidebar surface enabled/hidden
      → dashboard widget visibility
        → dashboard profile priority
          → widget collapsed/expanded
            → panel condensed/fullscreen
```

This is powerful, but the user does not need to understand all seven layers. The UI should summarize them into three understandable concepts:

1. **Available to me** — based on Basic/Pro.
2. **Enabled in my workspace** — based on plugin selection.
3. **Shown on my dashboard** — based on widget visibility/focus.

Preferences should use these exact concepts and avoid mixing them into one undifferentiated “plugin” list.

### 5.2 Dashboard → rail → inspector → fullscreen

The current shell can require a user to move through:

```text
Dashboard widget
  → sidebar/rail item
  → inspector panel
  → full-screen panel
```

This is not inherently wrong. It is appropriate when the dashboard card is a summary and the inspector is the detailed workspace. The problem appears when:

- the card and panel have different names;
- the panel has another open/fullscreen control;
- the close/back behavior changes by panel;
- the user cannot tell whether they changed views or opened detail;
- the same feature is also available from a legacy modal.

Recommended invariant:

> A widget is a summary. A panel is its detail view. Fullscreen changes size, not meaning.

The shell should own panel title, close, fullscreen, loading, error, and scroll behavior. Individual panels should not recreate that chrome.

### 5.3 Trip Designer density

The designer’s density is less problematic than a blank-form audit implies because many values are inherited. Its real risks are:

- inherited values may not look inherited;
- required versus optional values may be visually unclear;
- a saved crew may look like a fresh selection request;
- changing a global setting may be confused with changing this trip;
- the right-side previews may compete with the form instead of confirming it;
- the user may not know what must be reviewed before Create Trip.

Recommended hierarchy:

```text
1. Confirm trip basics
   Location · activity · participants · date · duration
2. Review generated consequences
   Weather · warnings · gear · weight · daylight
3. Edit optional details
   Name · distance · advanced tools
4. Create/deploy
```

The designer can remain comprehensive if this hierarchy is made explicit.

### 5.4 Preferences versus Trip Designer

Preferences are for reusable defaults. Trip Designer is for current-trip decisions. A useful rule:

- If changing the value should affect future trips, label the action **Edit default** or **Manage setup**.
- If changing the value affects only the current trip, label it **Change for this trip**.
- If the user changes a saved roster while planning, show whether the change is local to the trip or saved globally.

### 5.5 “Why don’t I see this?”

Progressive disclosure creates a discoverability obligation. Every absent feature should fall into one of four explainable states:

| State | User-facing explanation |
|---|---|
| Basic restriction | “Available with Pro” |
| Pro but disabled | “Enable in Preferences” |
| User-hidden | “Hidden from dashboard; manage widgets” |
| Contextual | “Available after setting a location/creating a trip” |

Silent absence is the main UX flaw in a progressive-disclosure product.

---

## 6. Information architecture recommendation

### 6.1 Keep the lifecycle modes

Keep the three shell modes because they match user intent:

| Mode | Primary job | Navigation emphasis |
|---|---|---|
| Dashboard | Decide what to do next | Overview, plan, discover, manage |
| Designing | Configure one trip | Where, What, Who, When, review |
| Deployed | Execute and record a trip | Briefing, Pack, Active, Journal, Summary |

Do not flatten all three modes into one giant navigation menu. That would expose more complexity and weaken context.

### 6.2 Make the dashboard a launchpad, not a catalog

The dashboard should answer three questions in order:

1. **What is happening?** — weather, location, active draft/trip.
2. **What should I do next?** — Plan, Resume, Prepare, Pack, Journal.
3. **What else can I explore?** — optional widgets and Pro tools.

Recommended dashboard order:

```text
Context hero
  ↓
One primary next action
  ↓
Focus widgets for the current profile
  ↓
Collapsed Everything else
  ↓
Manage widgets / discover Pro tools
```

### 6.3 Use capability language in Preferences

Instead of presenting only a long list of plugin names, group controls into:

- **Core planning** — weather, trip history, activities, gear basics.
- **Preparation** — gear inventory, pack optimizer, hydration, warnings.
- **Navigation and discovery** — map, saved routes, nearby places.
- **Sky and conditions** — celestial, lunar, sky timeline.
- **Workspace** — dashboard widgets, sidebar, notifications.

Each card should show:

- tier;
- enabled/disabled state;
- where it appears;
- what changes when enabled;
- whether it affects saved setup or only presentation.

---

## 7. Prioritized UX recommendations

### P0 — Make the existing model legible

#### UX-1: Add a workspace summary after Basic/Pro selection

After choosing a preset, show a concise summary:

```text
Basic workspace
✓ Core planning enabled
✓ Weather and trip history enabled
○ Advanced map, crew, celestial, and optimizer tools available in Pro

[Continue with Basic]
```

For Pro:

```text
Pro workspace
✓ Recommended tools enabled
○ 12 additional tools available

[Review tools] [Enable all Pro tools]
```

This turns a hidden configuration operation into an understandable choice.

#### UX-2: Explain hidden and locked features

Add consistent locked/disabled/hidden states in Preferences, Widgets, and relevant empty states. Never use a blank dashboard area to communicate a tier or preference rule.

#### UX-3: Label inherited Trip Designer values

Use visual labels such as:

- `Saved setup`;
- `From your Adventure Crew`;
- `Last used`;
- `Confirmed for this trip`;
- `Changed for this trip`.

Add a lightweight **Reset to saved setup** action for fields that were changed.

#### UX-4: Make “Edit this trip” and “Edit defaults” different actions

Especially for Crew, activity preferences, sleep mode, units, and gear. The user should not need to guess whether an edit is global or trip-specific.

#### UX-5: Make the primary next action singular

On each major state, show one dominant action:

| State | Primary action |
|---|---|
| New Basic user | Plan your first trip |
| Returning user | Plan a new trip |
| Draft exists | Resume draft |
| Trip ready | Review and deploy |
| Active trip | Continue active trip |
| Completed trip | View summary / journal |

Secondary actions can remain available, but should not compete visually.

### P1 — Reduce navigation friction

#### UX-6: Standardize panel transitions

Document and implement one behavior:

- click card → opens detail inspector;
- inspector title matches card title;
- close returns to the same dashboard position;
- fullscreen changes only size/layout;
- Escape closes the topmost layer;
- mobile uses a full-screen sheet;
- focus returns to the triggering control.

#### UX-7: Add a visible Trip Designer review step without adding another form page

The designer already has summary and preview cards. Reframe them as a review contract:

```text
Ready to create?
Location ✓ · Activity ✓ · Crew confirmed · Date ✓ · Duration ✓

Weather: reviewed
Pack: estimated
Warnings: 2 to check

[Create trip]
```

This is preferable to adding another wizard screen that increases navigation depth.

#### UX-8: Improve the Pro “enable all” flow (proposed)

The current Pro preset enables its configured advanced plugins automatically. Replace or supplement that behavior with an explicit preview before enabling all Pro plugins:

- number of sidebar entries added;
- number of widgets added;
- which widgets enter Focus;
- which remain in Everything else;
- which API keys or permissions may be needed.

#### UX-9: Add workspace presets beyond tier

Keep Basic/Pro as capability tiers, then offer workspace presets inside Pro:

- **Curated planner**;
- **Navigation-focused**;
- **Gear obsessive**;
- **Sky and conditions**;
- **Everything enabled**.

This is more understandable than asking users to toggle dozens of individual plugins immediately.

### P2 — Improve discoverability and polish

#### UX-10: Resolve canonical terminology

Recommended terms:

- **Gear Library** — every item the user owns;
- **Trip Pack** — items selected for the current trip;
- **Pack Weight** — current selected load total;
- **Trip History** — completed trips;
- **Saved Routes** — reusable route plans;
- **Adventure Crew** — saved people/companions;
- **Crew for this trip** — current participants.

Avoid using Gear Closet, Gear Checklist, Gear Pack, Pack Optimizer, and Gear Weight interchangeably without explanatory subtitles.

#### UX-11: Add a global “workspace status” affordance

A small status summary in Preferences or the topbar could say:

```text
Basic · 8 core tools enabled · 3 widgets visible
```

For Pro:

```text
Pro · 14 tools enabled · 9 widgets visible · 6 more available
```

This gives users a mental model without exposing the whole catalog.

#### UX-12: Provide a one-action “return to curated workspace”

If a Pro user enables everything and later feels overwhelmed, they should not have to manually reverse every choice. Preserve the user’s custom configuration but offer:

> Apply curated Pro workspace

This can be reversible through an “Undo workspace change” action.

---

## 8. Accessibility and mobile implications

Progressive disclosure does not remove accessibility requirements. It changes what needs to be communicated.

### Accessibility requirements

- Locked Pro controls need text labels, not only color or opacity.
- Hidden widgets must not leave empty focusable elements in the DOM.
- Plugin changes should announce what became visible or hidden through an `aria-live` region.
- Trip Designer inherited values need accessible labels such as “from saved setup.”
- Crew selection needs a clear selected state and a distinction between saved roster and trip participants.
- The current section and shell mode must be announced to screen readers.
- Modal/inspector close must return focus to the triggering widget or rail item.
- Errors, offline states, and provider failures need actionable live-region messaging.

### Mobile requirements

The progressive-disclosure model is especially valuable on mobile, where the full Pro catalog cannot fit comfortably. However:

- the rail should become a compact bottom/top navigation pattern;
- the 420px inspector should become a full-screen sheet;
- dashboard Focus should remain short and vertically scannable;
- Everything else should stay collapsed;
- the Trip Designer should keep the review summary visible without making the user scroll past duplicated previews;
- crew and location pickers should use full-width sheets with a clear back action;
- enabling all plugins should not create an unusable mobile dashboard.

The declared responsive targets from the architecture roadmap remain appropriate: 320px, 375px, 768px, 1024px, and 1440px.

---

## 9. Suggested UX PR sequence

These are recommendations, not existing commits.

### PR-UX-1 — Progressive-disclosure language and state model

**Goal:** Make Basic, Pro, enabled, disabled, hidden, and contextual states understandable.

- Add workspace summary after preset selection.
- Standardize locked/disabled/hidden copy.
- Add visible workspace status.
- Add tests for Basic, Pro, Pro-with-all, and user-hidden states.

### PR-UX-2 — Trip Designer inherited-settings presentation

**Goal:** Make the designer feel like confirmation/edit rather than data entry.

- Label values loaded from saved setup.
- Show saved Adventure Crew as “Confirmed for this trip.”
- Add “Edit crew” and “Change for this trip” actions.
- Distinguish global default changes from current-trip edits.
- Add “Reset to saved setup” where appropriate.
- Test draft restore, crew persistence, and trip-specific overrides.

### PR-UX-3 — Designer review contract

**Goal:** Make Create Trip feel safe and predictable without adding another wizard page.

- Add a clear review summary for location, activity, crew, date, duration, weather, pack, and warnings.
- Show actionable incomplete/error states.
- Keep the primary Create/Review action singular.
- Test keyboard and screen-reader announcements.

### PR-UX-4 — Workspace presets and Pro enable-all preview

**Goal:** Let Pro users configure power without forcing manual plugin management.

- Add curated Pro workspace presets.
- Preview sidebar/widget impact before enabling all.
- Provide undo/restore curated workspace.
- Preserve user-specific widget visibility choices where possible.

### PR-UX-5 — Canonical panel transition behavior

**Goal:** Remove uncertainty around dashboard, inspector, and fullscreen layers.

- Standardize panel header and close behavior.
- Make fullscreen a shell-owned size change.
- Restore focus and scroll position.
- Add mobile full-screen inspector behavior.
- Test one representative widget from each major category.

### PR-UX-6 — Terminology and empty-state pass

**Goal:** Make the product vocabulary predictable.

- Choose canonical gear, crew, route, and trip terms.
- Update English and Spanish i18n keys.
- Replace blank/ambiguous absence with tier, disabled, hidden, or contextual explanations.
- Verify no visible item leads to an unexplained stub.

### PR-UX-7 — Mobile and accessibility journey tests

**Goal:** Validate the actual journeys rather than only individual components.

Cover:

- Basic first trip;
- Basic returning user;
- Pro curated workspace;
- Pro select all;
- saved crew confirmation/edit;
- resume draft;
- deploy and return to dashboard;
- keyboard-only completion;
- screen-reader landmarks and live states;
- 200% text zoom;
- 320px and 375px mobile sheets.

---

## 10. Product decisions to make explicitly

These decisions should be recorded before implementing broad UX changes:

1. **What is the recommended Pro starter set?** Pro should not equal “everything on” unless the user explicitly chooses it.
2. **Which settings are global defaults and which are trip-specific overrides?** Crew is the most visible example.
3. **What happens when a Basic user downgrades from Pro?** Preserve choices for a future upgrade, or reset them? The current implementation disables Pro plugins; the UX should explain what is retained.
4. **Should hidden Pro plugins appear in the dashboard gallery?** Recommendation: show them in a clearly labeled locked section, not in the active workspace.
5. **What is the canonical name for the current trip’s participants?** Recommendation: “Crew for this trip.”
6. **What is the single primary action in each shell mode?** This should be documented in the shell contract.
7. **How should a user recover from an over-configured Pro workspace?** Recommendation: one-click curated workspace restore with undo.
8. **Which features require a location, trip draft, API key, or active trip before appearing?** Encode these prerequisites in metadata so the UI can explain them consistently.
9. **Which panels are summaries and which are destinations?** Do not give both the same visual role.
10. **Which mobile navigation pattern is canonical?** Decide bottom navigation versus compact top navigation before adding more rail items.

---

## 11. Measurement plan

Do not rely only on subjective review. Track the following after the UX PRs:

| Metric | Why it matters |
|---|---|
| Time from first dashboard to first saved trip | Measures whether onboarding and defaults work |
| Trip Designer completion rate | Detects friction in required fields |
| Percentage of designer edits after prefill | Shows whether defaults are useful or wrong |
| Percentage of users who re-edit saved crew | Detects whether the confirmation model is accurate |
| Basic first-trip abandonment by step | Identifies the highest-friction section |
| Pro users enabling all plugins | Indicates expert demand, not necessarily success |
| Pro users returning to curated workspace | Detects configuration overload |
| Widget gallery opens and successful toggles | Measures discoverability and control usability |
| “Why is this unavailable?” support events | Measures progressive-disclosure clarity |
| Inspector open → successful task completion | Detects panel navigation confusion |
| Mobile trip creation completion | Validates responsive flow |
| Keyboard-only critical-flow completion | Validates accessibility behavior |

Suggested qualitative research prompts:

- “What do you think this workspace is for?”
- “Which settings do you expect to remember for future trips?”
- “What do you think will happen if you edit the crew here?”
- “Where would you look for a feature that is not visible?”
- “What is the difference between Gear Library, Trip Pack, and Pack Weight?”
- “How would you get back to your trip after opening this panel?”

---

## 12. Final recommendation

Do **not** respond to the app’s complexity by removing the product’s depth or hiding Pro’s value. The progressive-disclosure model is a strength.

Instead:

1. keep Basic focused;
2. make Pro curated by default **as a proposed onboarding change**;
3. keep “select all” as an explicit expert mode;
4. make dashboard Focus do the prioritization work;
5. make absent features explainable;
6. make the Trip Designer visibly reuse saved setup;
7. treat Adventure Crew as a saved roster plus a per-trip confirmation;
8. separate global defaults from current-trip edits;
9. standardize dashboard → inspector → fullscreen behavior;
10. validate the real Basic, Pro, returning-user, draft, crew, active-trip, keyboard, and mobile journeys.

The app should feel like a calm trip-planning assistant for Basic users and a configurable expedition workstation for Pro users. Both can share the same underlying capability catalog without exposing the same cognitive load.

**Bottom line:** The architecture and product direction make sense. The app is not inherently too complicated because it has many features; it becomes complicated when tier, plugin, widget, panel, and saved-setting rules are invisible. Make those rules legible, and the existing depth becomes a differentiator rather than a liability.
