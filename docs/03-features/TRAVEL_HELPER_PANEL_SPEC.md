# Travel Helper Panel — Dynamic Trail Tips + In-Trip Emergency Advice

**Status:** Implemented (v1)
**Name:** **Travel Helper** (ES: *Ayuda en viaje*) — the surface, its rail tab, its panel id, its dict keys, its DOM hooks, its CSS classes and its catalogue are all named `travelHelper` (renamed end to end, user request 2026-10). `advice` survives only as the domain word for the records themselves ("an advice card", `helperAdviceApplies`). Owning plugin: `travelHelper` (see §6.3).
**Target shells:** Active Trip rail sidebar (quick access) + full panel/modal (browse + filter + detailed steps)
**Offline posture:** Offline-first. The panel must be useful with no network. Any external data (weather, guides, provider content) is optional enhancement and must degrade to local content.
**Related surfaces:** existing SOS feature in `ActiveTripView.mjs`, trip state/draft, live forecast window, gear state, activity/duration/overnight signals.
**Catalog:** **251 records across 13 categories** (rain, wind, storm, cold, heat, injury, navigation, animal, gear, emergency, general, hydration, first-aid) in `src/services/TravelHelperCatalog.mjs` — 53 v1 records + 24 closet-coverage records (§14 row 16) + 147 activity records + 27 §15.1 records (§14 rows 21, 23). Served as its own module: 353 KB raw / 107 KB gzipped..

---

## 1. Why

Today the app has a couple of widgets with general trail-tip-style advice, but advice is generic and not shaped by the trip in front of the user. In the field, the useful question is usually:

- "What should I watch for on **this** trip, in **these** conditions?"
- "Something is going wrong right now — what do I do first?"

This proposal adds two related things:

1. **Dynamic trail tips** that tailor generalized advice to the trip's weather and conditions.
2. A **Trip Advice Panel** that helps the user answer concrete in-trip questions (injury, dog sick/vomit, blister, heat, cold, storm, lost waypoint, running low on water, etc.), with offline support and SOS linkage.

---

## 2. Goals

- Make advice **trip-specific**, not generic.
- Keep it **offline-first** — usable on the trail with no signal.
- Give the user **actionable, prioritized steps**, not just reading material.
- Connect to the **existing SOS feature** where escalation is appropriate, without pretending the app replaces emergency services.
- Provide **two entry points**: quick sidebar access during the trip and a full panel for deeper browsing/filtering.
- Keep scope bounded and maintainable: structured content, local rule engine, clear extension points.

---

## 3. Non-goals (for v1)

- Real-time live location sharing / beacon flows (existing separate concern).
- Replacing professional medical, veterinary, or rescue judgment.
- A giant free-text knowledge base or online search dependency.
- Server-side push or live remote assistance as part of this panel.

---

## 4. User scenarios

### 4.1 Pre-trip / planning
- User opens advice and sees what this trip's conditions tend to demand: heat, cold, wind, rain, UV, overnight, altitude band, long daylight, water carry, etc.
- Advice should reflect the same signals the rest of the app already uses (forecast window, thresholds, hydration/gear state).

### 4.2 On trail — situational awareness
- User wants a short "what to watch for today" digest shaped by current conditions and the trip's remaining window.
- Tips should be short, scannable, and tied to the trip, e.g. heat + long day -> hydration/breaks/shade; cold dusk -> headlamp/warm layers/turn-back considerations.

### 4.3 On trail — something is wrong
- User opens the panel and picks a problem: blister, sprain/leg injury, dog vomiting, overheating, hypothermia risk, storm moving in, lost waypoint, running low on water, etc.
- Panel shows:
  1. Immediate first steps
  2. What to assess next
  3. When to stop / turn back / escalate
  4. Clear SOS linkage where appropriate

### 4.4 SOS context
- If the user is already in an SOS-related flow, the advice panel should be able to surface the most relevant escalation guidance and, where appropriate, offer the existing SOS action as the next step.
- It should not duplicate or override SOS semantics; it should complement them.

---

## 5. Scope of the Trip Advice Panel

### 5.1 Dynamic trail tips
- Short, condition-aware tips derived from local trip context.
- Sources of context (examples):
  - forecast window signals: heat, cold, wind, rain, UV, storms
  - trip shape: day vs overnight, duration, activity, intensity, altitude band if available
  - gear/state signals where relevant: headlamp packed, shelter, first-aid presence, water carry, etc.
- Output should be a small prioritized set, not a wall of text.

### 5.2 Emergency / issue advice
- Structured advice records for concrete situations.
- Each record should be usable offline and should be actionable.
- Should include both **self-care / field response** and **escalation guidance**.

### 5.3 Entry points
- **Sidebar button** on the Active Trip rail for fast access.
- **…and on the DASHBOARD rail, in the same place (2026-10-17).** Both rails paint Travel Helper in their pinned footer, directly above Preferences: `DASHBOARD_FOOTER_TOOL_TAB_IDS` / `DEPLOYED_FOOTER_TOOL_TAB_IDS` decide WHERE, and the plugin fixture declares the tab for both modes, so the plugin toggle gates both and neither rail can paint a tab whose owner is switched off. It is pinned in the customize menu (no reorder handle, no hide toggle) because a fixed-position safety button cannot honour either.
- **Full panel** (modal/fullscreen sheet) for browsing, filtering, and reading detailed steps.

### 5.4 Filtering / navigation
- At minimum:
  - by category (weather, injury, hydration, gear, animal/companion, navigation, general)
  - by urgency/priority
  - search/select quick links for common problems
- **Four filters, two chip ROWS, and they compose (2026-10-17).** The filter bar carries the search field, the **scope group** (`All advice` / `For this trip` / `Urgent only`), the **category pills** and the **issue chips** — both rows, drawn together, the issue row scoped to the selected category. Each filter is an independent verdict: a card is hidden when ANY of them excludes it (four hidden classes, so no filter overwrites another's decision), and each control paints its own selection (`aria-pressed` + `.active`) on a real `<button>` with the shared 32px/44px-coarse target. Pressing the selected chip again releases it.
- **Why two chip rows became one.** The row was CATEGORY pills plus ISSUE chips (§15.2), and at 251 records they stopped being two answers to two questions: `Cold`, `Rain`, `Water` and `Lost/Nav` appeared in BOTH rows, and pressing each gave a *different* set — the issue chip deliberately crosses categories — with nothing on screen saying so. Measured on a hiking trip (85 records): the `Water` chip reaches **9** records the `hydration` category does not, and `Lost/Nav` reaches **10** the `navigation` category does not. So neither vocabulary is redundant and dropping one loses reach; the fix is one row, not one vocabulary.
- **SUPERSEDED 2026-10-17 — the vocabulary switch is retired.** A `Category / What went wrong` switch (row 24 below) drew one row at a time. It could not honour "group by category": the category pill is only on screen in the *other* mode, so one vocabulary could never scope the other. It was also suppressing a combination the list could already do — card visibility was always an AND of category, issue, search and urgency.
- **The chip bar keeps ONE wrapper for both rows** (`[data-tvh-chip-row]`), and picking a category rewrites that wrapper in place, so the search box, the cards and the scroll position survive. Focus is then returned to the category pill that was pressed — the row was rebuilt under the reader's finger otherwise.
- **The digest honours every filter.** `_recordKeeps` is the ONE rule the digest and the full sheet share. It used to read the category and the search box only, so a pressed issue chip or urgency toggle did **nothing** in the condensed view: a filter that looked live and was not.
- **The issue row is drawn from DATA, not from a list in the panel.** `HELPER_ISSUES` (id + emoji + tags) lives in the catalogue next to the records whose tags it matches; the panel only renders buttons and resolves the i18n label `travelHelper.issue.<id>`. A chip that could not reach a single record in the current list is not drawn at all — a filter whose only outcome is an empty pane is a dead end, not a choice.
- **A selection the data cannot satisfy is RELEASED, never left sticking.** Same rule the category pills already apply (`_normalizedCat`): if the selected issue chip, or the urgency toggle, has nothing to match in the list being rendered, the selection is cleared and the row repaints unselected. Otherwise a chip chosen for one trip would silently hide every card of the next one, with no visible control explaining why.
- **Urgency means the SOS claim, not the priority number.** The toggle filters on `escalate.sos === true` — the same data the escalation chain trusts — while `priority` stays what it is: a ranking. A card's red marker and the toggle therefore mean the same thing.
- **A THIRD row of pills: the activity (2026-10-17).** `Hiking / Walk / Running / Cycling` — the app's own canonical four (`GearKit.ACT_ID_LABELS`), answering "which activity am I doing?", where the category pills answer "what kind of advice" and the issue chips "what went wrong". They compose with both. Two things make this row different from the other two:
  - **The vocabulary has two sides and only the catalogue knows the record one.** The pills are keyed on the app's *ids*; the records declare *stems* (`applies.activity: ['hike']`, `['bike']`). The translation is `HELPER_ACTIVITIES` + `helperAdviceMatchesActivity` in the catalogue, next to the records, and the catalogue test refuses a stem that no pill claims or that two claim. A panel-side comparison of the two vocabularies is what shipped first, and it made three of the four pills unreachable.
  - **It is the row with no "all" chip.** Pressing the pressed pill releases the selection, exactly as the chips above it do — a fifth "all" control in every row would be a button that only duplicates a second press.
  - Like the issue row it is scoped to the selected category and a selection the new category cannot answer is released, and like every other filter it filters BOTH densities (`tvh-activity-hidden`, the fifth independent verdict).
- **The scope pill selects the SOURCE LIST, not a filter over one (2026-10-17).** `All advice` and `For this trip` are two pickers — the catalogue's whole set (`pickAllHelperAdvice()`, ungated) and the trip picker (`pickHelperAdviceForTrip(ctx)`) — so the second reaches records the first trip's conditions excluded (winter advice on a summer hike, dog advice on a solo trip) that no re-filtering of the trip set can produce. It was decorative until this pass: both sides read the trip picker, so the two choices showed the same 161 records. **The panel now OPENS on `For this trip`** — the list it has always shown — and changing scope rewrites the body (the card SET changes, which a hidden-class toggle cannot express), returning focus to the pill that was pressed. A catalogue without `pickAllHelperAdvice` falls back to the trip set rather than blanking. Both choices carry a glyph (`📚` / `📅`) so the pair reads as a pair.
- **The bar is ONE top line, a primary row, and a `Filters` tier (2026-10-17 layout pass).** Measured before it: **265 px of filter bar on desktop and 455 px on a 375 px phone** — two thirds of the viewport before a single card. Now: the search field and the advice-scope pill share one line (the scope is a VALUE — trip vs catalogue — not a vocabulary), the category row stays visible because it is the primary partition, the issue row and the activity+urgency row are the SECOND tier (`tvh-filter-row--secondary`), and on a narrow sheet they live behind one `Filters · N` control (`aria-expanded`, auto-open while a filter inside it is on, count kept live by `_refreshView`). Captions are inline (a leading cell), not a line above each row. **Urgency is a pill in the scope group** (user request 2026-10-17): it answers "which list am I reading", the same question the scope pair answers, so it is never inside the collapsible tier and is not counted in `Filters · N`. Measured after: **166 px desktop, 280 px mobile closed**.
- **The footer states the boundary (2026-10-17, user request).** Every surface that lists the advice ends with a disclaimer — the condensed digest, the full sheet, and the expanded widget list — built by ONE builder (`_renderFooter`, key `travelHelper.panel.disclaimer`, EN + ES): *"Advice here is general guidance, not professional or medical instruction. We take no responsibility for decisions made from it — use your own judgement and, in an emergency, contact local emergency services."* It is a VISIBLE line under a `role="note"` aside, not a collapsed `<details>`: a disclaimer the reader has to open is not a disclaimer, and it costs two muted lines (15 px at 1280, 60 px wrapped at 375). The warning glyph is `aria-hidden` — the meaning is in the text, never in colour or glyph alone — and the copy is asserted per locale in the tests, because "responsibility" and "responsabilidad" do not share a stem and one shared regex would only ever have proved the English half.
- **The filter rows are CAPTIONED** (`Category` / `What went wrong` / `Activity`, `travelHelper.panel.categoryRow` / `issueRow` / `activities`). Without captions the three vocabularies read as one wall of pills. They still overlap in SCOPE on purpose — the Cold issue reaches 9 records outside the Cold category (hypothermia, a missing glove, the bivouac) — but no longer in WORDING: the issue chip is labelled **"Getting cold" / "Pasando frío"**, because it answers "what went wrong", where "Cold" was the category pill's own label one row above it (user report 2026-10-17). The category pills take their GLYPH from `HELPER_CATEGORY_META` (declared next to `HELPER_CATEGORIES`) and are sorted **alphabetically by the reader's own translated label** (user request 2026-10-17), with **two pinned pills**: `All` first (the reset) and `Emergency` second (user request 2026-10-17 — one pill a panicking reader must not have to hunt for, and one the alphabet parks between `Cold` and `Gear`). Everything after those two is by name — a filter row is scanned by name, and the old safety-first ranking was an order the reader could not see. Sorting still happens by the translated label, so a Spanish reader finds `Frío` under F. Each pill carries its glyph and its label with a 6 px gap (the two read as one word without it).
- **The full sheet CAPS its emergency block at five cards** (`FULL_EMERGENCY_CAP`) with a `Show all {n} emergency` control. Measured on a 3-day ride, the block held 18–29 cards (~1,800 px) above the first tip, which pushed the whole `💡 Tips` half below the fold. The cap is a CLASS on the block (`tvh-emergency-block--capped > .tvh-card:nth-child(n + 6)`) rather than a shorter list, so every card is in the DOM and a filter can reveal it; `_refreshView` drops the cap whenever any filter is on (a narrowed list is short already) and retires the control. The lookup is scoped to the pressed control's OWN view — both densities render the block, so a panel-root query uncapped the hidden digest and left the sheet capped.
- **The steps are a CHECKLIST, with a moving start marker (2026-10-17).** Each numbered line is a native checkbox inside a `<label>` (the whole line is the hit area), a ticked line is struck through, and the FIRST UNFINISHED line is marked — an accent rule and a bolder label — so ticking step 1 moves the marker to step 2. The marker used to exist only in the triage answer, so the list the panel actually opens on never said where to begin; it is a HIGHLIGHT, not a badge (user request: drop the `Start here` pill, keep the behaviour — it sat under the line and read as a competing label). Done state lives in module state (`_stepDone`, keyed by record id + step index): it survives a filter repaint, a scope switch and a re-render, and it is deliberately NOT persisted — a tick is about the read in front of you, and a `td_*` key would need an owner, a shape and a migration plan to claim more.
- **Every card carries a "…" actions menu (2026-10-17).** Four actions, on tips and emergency cards alike (they were triage-only before, i.e. absent): **Search on Google**, **Watch on YouTube**, **Copy the steps**, **Export to PDF`. The two searches are plain `<a href>` links to a known https origin with an `encodeURIComponent`d query built from the card's own LOCALIZED TITLE — a short phrase, not the card: sending the title plus every step produced a ~300-character query that matched nothing (user report 2026-10-17). YouTube appends a how-to intent (`travelHelper.card.youtubeQuery`), Google takes the title as typed; the query is capped at 80 characters. `target="_blank"` and `rel="noopener noreferrer"`; copy uses `navigator.clipboard` with a textarea fallback and confirms through the app toast; the PDF is `window.PrintExport.openAdvicePdf(payload)` — `js/print-export.mjs` owns the document (title, summary, category, urgency, steps, all escaped), so the panel ships no print HTML. The menu is a `role="menu"` with a trigger that toggles `aria-expanded`, closes on any click outside its own card, and the trigger is a 44px target on a coarse pointer.
- **Sorting / grouping of the LIST is deliberately NOT added.** The list is already relevance-sorted by `priority` (emergency band first), `Sort by urgency` would duplicate the `Urgent only` toggle, `A–Z` is what the search field is for, and `Group by category` would duplicate the category pills. (The category PILLS themselves are alphabetical — see the captioned rows above.) If sorting is ever added, one native `<select>` beside the search field — Relevance / A–Z / Category — not a fourth pill row.
- Should make the most relevant advice easy to reach quickly on a small screen.
- **The filter filters the WHOLE list (implemented 2026-10).** The category pills and the search field apply to every card, the emergency section included: a card is kept when the selected category is `All` or is the card's own category, and the text filter reads each card's own haystack. The emergency section used to be exempt (it stayed in view whatever the pills said), so nine of the panel's ~23 cards never moved and choosing a category barely changed the screen — the user reported the filters as broken.
- **The condensed pane is a DIGEST, not the list (implemented 2026-10; condensed again 2026-10-17).** User request: *"we need to make this more concise — see gear closet full widget for reference."* It now opens on ONE line of chrome (title + trip context), an active-filter strip only when a filter is pressed, the top **2 emergency** cards and the top **3 tips** as compact rows (glyph + title + summary + priority — no numbered steps), one `+N more in the full view` line, then the action stack: **🩺 I have a problem → 🚨 SOS → ⛶ Open Full Travel Helper** (the last demoted to a quiet control). The three filter vocabularies live in the full sheet only; a pressed filter appears in the digest as a clear chip, so the pane can never hide why its list is short. Before the first pass, the condensed pane rendered every card *with* its steps and the full pane rendered all of them again: ~46 card nodes for one 23-item panel, and the CTA sat below all of it. Gear Closet's condensed pane is the reference shape (its "Top 3 Heaviest" rows plus its CTA, never its table). The CARD does not digest at all any more — its body is the two actions (§15b).
- **The two panes repaint differently, on purpose.** The full pane holds every card and repaints by toggling the two hidden classes, so scroll position and the pressed pill's focus survive. The digest holds a capped subset, so a toggle cannot express its verdict (select `Cold` and the three rows it happens to hold are the wrong three) — it re-renders its own list container, which sits *outside* the pill row for exactly that reason (`_refreshView`).
- **The PINNED SOS button replaces the always-visible emergency block as the safety net.** Because a category selection can now filter an emergency card away, the full view's hero banner carries the SOS button on its right, outside the filtered list, in every filter state; the condensed digest keeps its own SOS bar. Both buttons carry the same `data-tvh-sos` hook and run the same chain (§8.3) — the action is never behind a filter, only the cards are.
- **Both sections are named.** `💡 Tips` (`travelHelper.panel.tipsSection`) labels the tip list beside the emergency block's `🚨 Emergency` header, so the two halves are distinguishable at a glance.
- **The First Aid Kit is a MODAL, and the advice LIST carries nothing for it (implemented 2026-10-16, user direction).** Its plan is COMPOSED per trip (duration × conditions × companions) by `src/services/FirstAidKit.mjs`, so it cannot come from the catalogue: it reaches the panel through `src/services/travel-helper-first-aid-bridge.mjs`, which the shell loads as an ESM module (`window.TravelHelperFirstAidKit.readFirstAidKit(ctx)` — the panel is a classic include and cannot import it). A dozen packing lines are not advice, and a packing list is not an advice card the reader can act on: so the list holds **no kit row at all**, and the HERO carries ONE control beside the pinned SOS button that opens the app’s shared modal (`_openKitModal`, id `travel-helper-first-aid-kit`), which lists the lines, prints the plan’s read-first notes and carries the one action. Three rules keep the link honest:
  - the catalogue's `first-aid-kit-plan` record is a PLACEHOLDER (static summary, no steps, no plan). When the bridge answers with the real card the placeholder is dropped, so the kit never appears twice; with the kit module absent the placeholder is all there is — an ordinary tip record — which is what keeps the module a **soft** dependency rather than a crash.
  - the kit is not a card, so its category is deliberately NOT fed to the pill row: there would be nothing for a `first-aid` pill to filter to. The placeholder path is unaffected — as a real record it still gets its pill back.
  - the modal's action carries its own `data-gp-add-closet-*` attributes (a self-addressing action, like GearPack's) and is handled INSIDE the panel's delegated click walk, so it survives the `innerHTML` re-render that mount/refresh performs. Pressing it closes the kit modal first, so the reader is not left with two stacked dialogs. The Kit Closet panel (not the shared modal) is the fallback when the Add Gear dialog is not on the page, and a toast when that is missing too.

### 5.5 First Aid Kit — a modal of contents, then the closet
- **The modal answers "what shall I bring".** It lists the plan's own LINES (`_kitItemsHtml`): one row per line with the item name, the packed grams that line contributes, its count (`Sterile Gauze Pads (2-pack) · 20 g · ×2`), and **the kit's own note on why that line is there** (`whyText`, "Pressure on a bleeding wound needs a sterile pad, not a bandage"), under a `What to bring` head (`travelHelper.panel.firstAidItemsLabel`) that repeats the totals the entry and the hero button quote. The rows come from the bridge's `lines`, which derives each row's grams as `weight × quantity` — the same product `totalGrams` sums (the closet's own rule), so the list, the entry and the hero cannot quote three different numbers. Row NAMES and NOTES are kit-module data and stay as written (English — the same rule the closet's rows follow); every label around them is translated. The plan's read-first notes (the urgency line the kit always states) print under the list, so moving the card out of the list loses nothing.

- **SUPERSEDED — see "the kit has ONE control" below. The hero banner files the kit without the modal (original user request: "first aid kit should be part of banner hero").** The full sheet's hero action row carries the kit's `Add to Closet` as the quieter amber action beside the pinned SOS button (SOS keeps the rightmost slot it already owned). It is labelled with the kit's glyph, the action's name, and the plan's own facts (`First Aid Kit · 236 g · 12 lines`, singular through `…firstAidFactsOne`), and its accessible name is the visible text plus what the click does — "Add to Closet" alone gives no hint of WHAT it would add. The hero is the one row that survives every filter state, so filing the kit never needs the modal; the modal is for READING it. Two render sites today: the entry in each density (which opens the modal) and the hero (which files it).
- **The hero’s trip stat NAMES its subject (user request 2026-10-16).** It read `🧭 Planned • Fall`: the trip state machine’s `pre-deploy` renamed to "Planned", the season, and a COMPASS glyph — which is the `Lost/Nav` chip’s own emoji, so the same glyph meant "your trip" in the hero and "you are lost" in the chip row three inches away. It now reads `📅 Trip: Planned · Fall` through `travelHelper.panel.tripState`: one string that names the subject, filled from the same two phase/season values (the phase words are unchanged — On trail / Complete), with a glyph that is not already spoken for. The other two stats keep their bare wording; they are nouns a reader can guess from the glyph.
- **Urgency leads the hero row (user request 2026-10-16).** The order is **🩺 I have a problem → 🩹 First Aid Kit → 🚨 Emergency SOS**, and SOS keeps the rightmost slot it has always owned. It used to lead with the kit, because that was the action the hero row was built for — which ranked a *planning* button above the safety one, in the row the sheet pins above everything else. The kit is a filing task for later; "I have a problem" is someone who needs help now. The digest already prints emergency items first, so this also makes the hero agree with the list under it.
- **The kit has ONE control, and it is the hero’s** (user request 2026-10-16). There were briefly two: a hero Add-to-Closet button and a list entry that only opened the same modal — two controls for one feature, in two surfaces, teaching the same reader two places to look. The hero button now opens the modal, the modal carries the action, and the advice list is uninterrupted by a row that was never advice.
- The panel PRESENTS the plan; it does not write it. The action hands the name + category pair — **and now the plan itself** — to `window.globalShowAddGearModalWithPrefilledItem` (GearEditDialog), which is the app's create path (the same seam GearPack's "+ Add to Closet" uses). Saving the item is the user's action inside that dialog.
- **The item's NOTES are the plan's "what to bring" (user report 2026-10-17).** Filing the kit used to carry name + category + layer only, so the created item opened with an empty Notes field and the plan — the whole point of the kit — was gone once the modal closed. `_kitNotesText(rec)` builds the note from the SAME `lines` the modal lists (one `• Name ×qty` per row, the count printed only when it is more than one, `×` being language-neutral), headed by the translated `travelHelper.panel.firstAidItemsLabel`; item names stay the kit's English data, like the item's own name. Plain text, because it lands in the dialog's `<textarea>` (which escapes it). The seam change is in `GearEditDialog.html`'s prefill builder (`desc`/`notes` → `newItemData.desc`, previously hard-coded `''`), so the note reaches the form AND the saved item (`description`). The plan's read-first STEPS are deliberately not copied into the notes: they are not "what to bring", and the modal states them in context.
- The name sent is the kit's English canonical title (`First Aid Kit`) even for a Spanish reader: it becomes a gear item, and an item's name is data — the kit's own line names are English too (`Emergency Blanket`, `Vet Wrap`). The button label is translated.

---

## 6. Content model

### 6.1 Advice record shape (implemented)

```js
{
  id: 'advice-id',
  category: 'injury',          // e.g. injury | hydration | heat | cold | storm | navigation | animal | gear | general
  title: 'Short title',         // { en: '...', es: '...' } bilingual
  emoji: '...',                 // optional icon
  applies: {                   // optional trip-context predicates (via helperAdviceApplies())
    heat: { min: 28 },
    overnight: true,
    activity: ['hike', 'run'],
    // ...future: wind, rain, uv, altitude band, duration, etc.
  },
  priority: 1,                // lower = more urgent / first
  summary: 'One-line what-this-means for this trip.',   // { en, es }
  steps: [
    'First thing to do.',
    'What to check next.',
    'When to stop or escalate.'
  ],                          // each step is { en, es }
  escalate: {
    sos: true,                // suggests SOS path is appropriate
    note: 'Use the app SOS flow / emergency contact if ...'  // { en, es }
  },
  covers: ['Shelter>Tent'],   // the CLOSET subcategories this record is about
  tags: ['tent', 'leak']      // the crossing ISSUES it belongs to (chip row)
}
```

> The canonical record fields are `id`, `category`, `title`, `priority`, `summary`, `steps`, `escalate`, `applies`, `emoji`, **`covers`** and **`tags`**. See [src/services/TravelHelperCatalog.mjs](src/services/TravelHelperCatalog.mjs) for the implemented structure, and `TravelHelperCatalog.tests.js` (group 6) for the gate that enforces every rule below.

**`applies` may only use implemented keys.** The engine reads exactly `rain`, `wind`, `cold`, `heat`, `overnight`, `activity`, `storm`, `phase`, `dogComing`, `days` — exported as `HELPER_APPLIES_KEYS`, one probe per key in the test. Any other key is **silently ignored**, which is worse than no predicate: the record reads as condition-gated while it fires unconditionally. Three keys in this catalogue shipped that way (`isOvernight` — a CONTEXT field name, not a predicate; `remote`/`insects`/`ticks` — no context field supplies them) and `days` was declared but unimplemented until the audit; all four are fixed. `activity` accepts the label the app stores (`'Hiking 🏔️'`, lower-cased whole) as well as a bare token, through `ACTIVITY_ALIASES` — the old substring comparison meant `applies.activity: ['hike']` never matched 'hiking 🏔️'.

**`applies.activity` is a STEM, and the alias table makes one reach another.** `ACTIVITY_ALIASES` maps the label the Trip Designer stores ('Hiking 🏔️', 'Cycling 🚵', 'Walking 🚶', 'Running 🏃', lower-cased whole) onto a stem, and `walk` is deliberately an alias of `hike` — walking is a subset of hiking, so a walking trip also gets the hiking records. Measured reach of the four stems the catalogue uses: `hike` → hiking + walking; `run` → running only; `walk` → walking + hiking; `bike` → cycling only. This is what makes the activity tranches safe to ship in one file: a record's reach is decided by the stem it declares, and the test asserts the negative half too (a hike-only record must not appear on a cycling trip).

**`covers` is a coverage claim, not a comment.** The token is `Category>Sub` in the gear taxonomy's own vocabulary ([GearTaxonomy.mjs](src/services/GearTaxonomy.mjs), 34 subs), and the test walks that taxonomy and fails unless **every sub is covered by at least two records**. That is what makes "the advice reaches the whole pack" checkable instead of aspirational.

**`tags` come from the frozen vocabulary** (`HELPER_TAGS`): the nine chip sets in §15.2 plus honest metadata with no chip of its own (`sun`, `sleep`, `food`, `gear`, `repair`, `bike`, `night`, `wildlife`, and — added with the activity tranches — `storm`, `wind`). The last two have no chip of their own: a storm record is reached from the Shelter or Rain/Wet chip by its other tags, but the SEARCH field matches on them, and calling a lightning record "shelter" because that was the only tag available would describe the wrong thing.. A tag outside the list is a record no chip can reach — which looks exactly like "there is no advice for that".

**`offline` is a property of the CATALOGUE, not of a record.** It is declared once, as `CATALOGUE_OFFLINE` (`window.TravelHelperCatalog.offline`), rather than 100+ copies of one constant. `warnings: []` is **dropped**: nothing renders a per-record caveat, so the field would be data no surface reads. A future surface that has a caveat to show adds the field together with its renderer.

### 6.2 Why structured
- Lets us filter by trip context.
- Lets us sort by urgency.
- Lets us render compact tips differently from full emergency steps.
- Keeps the panel maintainable and testable.

### 6.3 Content ownership
- **Plugin ownership.** The panel is the `travelHelper` plugin's deployed `advice` rail tab, declared in `fixtures/plugin-surfaces.json5`. It was originally declared under the `tips` (Travel Tips) plugin, which also owns the two rotating-tips widgets; that plugin is an onboarding carousel ("Go Pro", "Add an API key") while this panel is the **safety** surface — its emergency half carries the SOS escalation path. One toggle therefore covered both, so switching off the carousel deleted the emergency advice panel with it. They are now separate plugins, both `tier: 'basic'` (a split is never an occasion to move free safety content behind a tier). `travelHelper` DOES declare widget surfaces — the dashboard card and its Active Trip alias (§15b) — because both are the same safety feature reached from a card, and one toggle should not delete the panel while leaving its emergency card behind; the declared surfaces and the panel share the single `travelHelper` gate (`atSlotPluginHidden`, `RailMounts._deployedTabPluginId`). `src/shell/deployed-rail-declared-tabs.tests.js` fails if the gate and the fixture declaration ever disagree again.
- v1 content is **local and owned by the app**, not fetched live from a provider.
- If later enriched by server/provider content, that enrichment is optional and must degrade to the local catalog.
- The catalog exports `helperAdviceApplies(item, ctx)`, `resolveHelperContext(draft, weather)`, and `pickHelperAdviceForTrip(draft, weather)` from [`src/services/TravelHelperCatalog.mjs`](src/services/TravelHelperCatalog.mjs).

---

## 7. Trip context signals to use

Use what already exists rather than inventing new data shapes:

- **Weather signals:** heat, cold, wind, rain, UV, storm signals, barometric trend if available.
- **Trip signals:** activity, intensity, duration/days, overnight vs day, start time/darkness exposure, altitude band if available.
- **State signals:** water carry, hydration targets, gear confirmation state, headlamp/lighting presence, first-aid presence if exposed.
- **Time signals:** daylight remaining, civil twilight, sunset approach.

Prefer reusing existing threshold/advisory math where possible so advice does not drift from the rest of the app.

---

## 8. Suggested UX

### 8.1 Sidebar quick access
- A rail tab labeled "Travel Helper" (renamed from "Trip Advice"; ES *Ayuda en viaje*).
- On open, show:
  - Quick "What am I dealing with today?" top section (condition-aware tips).
  - Fast jumps to common issues (injury, blister, heat, cold, storm, water, animal issue, lost).
- Keep it scannable; full detail lives in the full panel.

### 8.2 Full panel
- Header with context summary.
- Filter chips / search (they filter the whole list — see §5.4).
- Hero banner carrying the counts, the trip context and the pinned SOS button (right side).
- Two panes, one render, switched by the shell's `.fullscreen` pair:
  - **Condensed digest:** one-line head + a pressed-filters strip (empty when nothing is filtered) + the top 2 emergency cards and the top 3 tips as compact rows (no steps) + `+N more in the full view` + the action stack (`I have a problem`, `SOS`, `Open Full Travel Helper`). See §5.4.
  - **Full sheet:** hero + filter bar (search + pills) + the complete list — the emergency cards and the tip list, each card with its numbered steps, under `🚨 Emergency` and `💡 Tips`. This is the reading surface; the digest is the glance.

### 8.3 SOS linkage
- Where a situation may justify SOS, the panel should:
  - state the trigger plainly
  - point to the existing SOS action/flow
  - not invent its own emergency-dialing behavior unless that is explicitly part of the SOS feature
- If SOS is unavailable (offline, no contact configured, etc.), say so plainly and give the best available next step.
- **The per-card escalation block was REMOVED (user decision 2026-10).** Each emergency card used to print `🚨 Escalation: SOS available` plus its own trigger sentence. Nine identical headers competed with the one SOS button the hero already pins, and the block was the bulk of a card's height. The pinned button IS the escalation path — its dialog names the contact, offers the `tel:` link, fetches the raw coordinates (DD/DMS/UTM/MGRS + altitude) and prints the SOS protocol. Consequence to keep in mind: a record's own `escalate.note` ("SOS if shivering stops, confusion worsens, or unconscious") is **no longer rendered anywhere**, so the per-situation trigger wording now lives only in the dialogue copy. `escalate` is still ON the records — this was a rendering decision, not a content-model change.

---

## 9. Offline requirements

- The panel's core advice catalog and rule logic must be available offline.
- Filtering/sorting must work offline against local data.
- Any optional enrichment must not be required for the panel to function.
- If a needed trip signal is missing (e.g. no forecast loaded), the panel should degrade gracefully: "no live conditions available — showing general advice for this trip shape."

---

## 10. Implementation sequence (v1 complete)

### 10.1 First: dynamic-tips slice ✅ DONE
- Added local advice catalog + rule function (`pickHelperAdviceForTrip`) in `src/services/TravelHelperCatalog.mjs`.
- Wired compact advice reading into Trail Tips widgets via shared `resolveTripContext()`.
- Proved context-to-advice pipeline end to end.

### 10.2 Second: Trip Advice Panel skeleton ✅ DONE
- Added `src/panels/TravelHelperPanel.mjs` (classic-include panel with `getContent()` for modal + `mount()` for rail).
- Added 'travelHelper' to `DEPLOYED_TABS` / `PANEL_TABS` / `RAIL_PANEL_IDS` in `src/shell/chrome/RailMounts.mjs`.
- Registered panel in `src/views/index-shell.html`.
- Wired offline catalog browse + filter.

### 10.3 Third: emergency/issue advice ✅ DONE
- Added structured emergency advice records (52 items across 11 categories — the v1 count; see the header for today’s 224).
- Added problem selector + step rendering in TravelHelperPanel.
- Added escalation/SOS linkage via `window.runEmergencySosAction` where appropriate.

### 10.4 Later: enrichment + more scenarios ⏳ NOT DONE
- Expand catalog (see §15.1).
- Add more trip-context predicates.
- Optionally add provider/server enrichment behind a feature flag, with local fallback.

---

## 10b. Remaining work (v1)

| # | Item | File | Status |
|---|------|------|--------|
| 1 | `warnings: []` field on advice records | `TravelHelperCatalog.mjs` | ✅ **dropped, not added** — nothing renders a per-record caveat, so the field would have no reader (§6.1) |
| 2 | `offline: true` explicit field | `TravelHelperCatalog.mjs` | ✅ declared ONCE on the catalogue (`CATALOGUE_OFFLINE`) |
| 3 | Filter by urgency/priority in panel UI | `TravelHelperPanel.mjs` | ✅ one urgency toggle, keyed on `escalate.sos` (the SOS claim), beside the new issue-chip row |
| 4 | Search/select quick links for common problems | `TravelHelperPanel.mjs` | ✅ the issue-chip row (§15.2) — one crossing row, not a second pill vocabulary |
| 5 | Missing-signal degradation text | `TravelHelperPanel.mjs` | ✅ full sentence (`noLiveConditions`) in the condensed line; the compact `(no live forecast)` remains only for the hero stat chip, which cannot carry a second line |
| 6 | i18n keys for any panel chrome strings missing EN/ES | `js/i18n-dict.mjs` | ✅ including all nine issue labels + the urgency toggle; the panel test walks the catalogue's own chip list |
| 7 | Test coverage for `helperAdviceApplies` / `pickHelperAdviceForTrip` | `TravelHelperCatalog.tests.js` | ✅ extended (not a new file): record shape, tag vocabulary, taxonomy coverage, one probe per predicate key |
| 8 | Dead dictionary keys | `js/i18n-dict.mjs` | ✅ `read_more`, `sos_note` and `escalate_sos` retired WITH their surfaces, and guarded by the panel test |
| 9 | Record volume beyond the closet floor | `TravelHelperCatalog.mjs` | ✅ 147 activity records landed in five tables (cycling · hiking/running/walking · pitch · overnight · weather & wildlife) — see §14 rows 21–22. Catalogue: **224 records**, 313 KB raw / 94 KB gzipped |
| 10 | §15.1 expansion | `TravelHelperCatalog.mjs` | ✅ every row measured, 27 written, 24 already covered and not duplicated — catalogue **251 records** |

---

## 11. Risks / guardrails

- **Don't overstate authority.** Advice is guidance, not diagnosis. Escalation language should be careful and consistent.
- **Don't depend on network.** Offline is the baseline for the trail.
- **Don't duplicate SOS semantics.** If SOS behavior changes, advice should reference it, not reimplement it.
- **Don't let advice drift from the app's own signals.** Reuse the same weather/threshold/trip logic the rest of the app already trusts.
- **Keep it localized.** Any user-facing string needs EN + ES entries and stable keys.

---

## 12. Open questions

- Which exact trip signals should drive dynamic tips in v2?
- How aggressive should SOS linkage be? Likely context-dependent per advice record.
- Should emergency advice be editable/authorable locally later, or shipped as app content for now?
- ~~What is the desired split between "tips" and "emergency advice" in the UI — one panel with two modes, or two surfaces?~~ **Resolved:** two plugins. The panel keeps both halves (condition-aware tips and emergency advice) as sections of one surface, but it is owned by its own plugin rather than by the Travel Tips widgets — see §6.3 for why the toggle, not the UI, was the thing that had to split.

---

## 13. Implementation decisions (this branch)

- **Panel id:** `travelHelper` (rail sidebar tab + inspector panel id).
- **Sidebar entry:** added to `DEPLOYED_TABS` in `src/shell/chrome/RailMounts.mjs` as a deployed tool tab.
- **Entry point:** sidebar tab opens `globalShowPanel('travelHelper')` which resolves to `TravelHelperPanel` registered in `src/views/index-shell.html`.
- **Full panel:** consolidated into `TravelHelperPanel.mjs` — single IIFE with `getContent()` (modal path via shared modal) and `mount()` (rail path). No separate FullWidget file.
- **Content location:** local catalog in `src/services/TravelHelperCatalog.mjs` (structured offline-first content), loaded as ESM module in the shell.
- **Rule engine:** local functions `helperAdviceApplies(item, ctx)`, `resolveHelperContext(draft, weather)`, `pickHelperAdviceForTrip(draft, weather)` in the same service.
- **SOS linkage:** uses `window.runEmergencySosAction` exposed from `ActiveTripFullWidget.mjs` and `ActiveTripView.mjs`; does not reimplement SOS.
- **Offline:** catalog and rule engine are local; no network dependency for core behavior.
- **i18n:** stable flat keys in `js/i18n-dict.mjs` with EN + ES; advice category and panel chrome keys added.
- **Trip context:** shared `resolveTripContext()` function extracted from `TrailTipsWidget.mjs` and reused by `TrailTipsFullWidget.mjs` and `tipsData.mjs` (`resolveTipsContext()`). All read draft via `window.tdDraftKey()` + localStorage and weather from `window.lastApiResult.weather`.
- **First Aid Kit link:** `src/services/FirstAidKit.mjs` (pure composition rules) + `src/services/travel-helper-first-aid-bridge.mjs` (the trip-context → kit-input adapter and the one card record), both loaded as ESM module includes in `src/views/index-shell.html`, and `window.TravelHelperFirstAidKit` baselined in `scripts/window-namespace-repo-baseline.json` as the panel's read. The bridge imports the kit module directly; it must NOT go back to a `window.__fa` global, which nothing in the app publishes — that dead read is what left the panel with no kit card at all (`src/services/travel-helper-first-aid-bridge.tests.js` pins it with a throwing `window.__fa` trap).

---

## 14. Gap completion status

The following gaps were identified and completed during v1 implementation:

| # | Gap | File | Status |
|---|-----|------|--------|
| 1 | Missing `'travelHelper'` icon in `PANEL_ICON_SVG` | `src/widgets/widget-catalogue.mjs` | ✅ Done |
| 2 | Dashboard tips don't read active-trip weather | `src/views/widgets/tipsData.mjs` | ✅ Done |
| 3 | `trailTipsData.mjs` missing proposed weather tips | `src/views/widgets/trailTipsData.mjs` | ✅ Done |
| 4 | i18n keys for panel chrome | `js/i18n-dict.mjs` | ✅ Done |
| 5 | `resolveTripContext()` shared seam | `src/views/widgets/TrailTipsWidget.mjs` | ✅ Done |
| 6 | `resolveTipsContext()` trip/weather fields | `src/views/widgets/tipsData.mjs` | ✅ Done |
| 7 | `travelHelper` rail tab + plugin surface | `RailMounts.mjs`, `plugin-surfaces.json5` | ✅ Done (owner changed — see #11) |
| 8 | Panel registration in `index-shell.html` | `src/views/index-shell.html` | ✅ Done |
| 9 | `TravelHelperCatalog.mjs` ESM module | `src/services/TravelHelperCatalog.mjs` | ✅ Done |
| 10 | `TravelHelperPanel.mjs` classic-include panel | `src/panels/TravelHelperPanel.mjs` | ✅ Done |
| 11 | Condensed + full sheet (hero banner, filter bar, search) | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css` | ✅ Done |
| 13 | Filters cover the whole list, `💡 Tips` section header, pinned hero SOS button, legible card type scale | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css` | ✅ Done |
| 14 | Condensed pane is a capped digest (3 + 3 compact rows, `+N more in the full view`, own repaint container); per-card escalation block removed | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `js/i18n-dict.mjs` | ✅ Done |
| 12 | Renamed to Travel Helper; plugin split out of `tips` | `fixtures/plugin-surfaces.json5`, `js/i18n-dict.mjs`, `RailMounts.mjs` | ✅ Done |
| 15 | First Aid Kit section: bridge module include, per-trip card + section header, kit CONTENTS list (what to bring, with counts + grams), `first-aid` pill, hero + card Add to Closet (pre-filled Add Gear dialog) | `src/views/index-shell.html`, `src/services/travel-helper-first-aid-bridge.mjs`, `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `js/i18n-dict.mjs` | ✅ Done |
| 16 | Record contract: `covers` + `tags` on every record; 24 records added so **all 34 closet subcategories** have ≥2; `HELPER_ISSUES` chip vocabulary + `helperAdvicePasses`; `days` predicate implemented; `activity` matcher fixed (the `['hike']` records were dead against `'hiking 🏔️'`); dead `isOvernight`/`remote`/`insects`/`ticks` keys removed; `CATALOGUE_OFFLINE` declared; three dead dict keys retired | `src/services/TravelHelperCatalog.mjs`, `src/services/TravelHelperCatalog.tests.js`, `js/i18n-dict.mjs` | ✅ Done |
| 17 | Issue-chip row + urgency toggle in the full sheet's filter bar, composing with category + search in both densities | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `js/i18n-dict.mjs` | ✅ Done |
| 18 | Missing-signal sentence (`travelHelper.panel.noLiveConditions`) in the condensed context line; compact `(no live forecast)` reserved for the hero stat chip | `src/panels/TravelHelperPanel.mjs`, `js/i18n-dict.mjs` | ✅ Done |
| 19 | Triage assistant: `HELPER_TRIAGE` pointer table + resolvers, hero "I have a problem" entry point, WHERE → WHAT → HOW BAD flow with the first step marked, SOS pinned on every step | `src/services/TravelHelperCatalog.mjs`, `src/services/TravelHelperCatalog.tests.js`, `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `js/i18n-dict.mjs` | ✅ Done |
| 20 | First Aid Kit **modal**: the list carries one entry (never filtered), the detail opens in the shared modal with the lines + each line’s own note + the plan notes + Add to Closet (which closes the kit modal first); kit category dropped from the pill row; `firstAidSection` retired | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `js/i18n-dict.mjs` | ✅ Done |
| 21 | **Activity records** — the five "Activity-specific records" tables, 147 records: CYCLING 66 (what broke · the field procedure for each · head/body/heat · the bag), HIKING/RUNNING/WALKING 45 (terrain · repetitive-motion injury · foot care · altitude · ticks · stream crossings · dog-on-trail), and PITCH + OVERNIGHT + WEATHER & WILDLIFE 36 in one tranche (they are one shape: "the thing you do in camp"). Gated by `applies.activity` stems (`bike` / `hike` / `run` / `walk`) plus `overnight`, so a cycling trip sees none of the walking set. Two tags joined the vocabulary (`storm`, `wind`) | `src/services/TravelHelperCatalog.mjs`, `src/services/TravelHelperCatalog.tests.js`, `js/i18n-dict.mjs` | ✅ Done |
| 22 | Triage **BIKE** location (no brakes / tyre / chain / crashed, with a shaken-up vs not-right severity) — the tree could not reach any of the 147 activity records, which is the defect the assistant exists to avoid | `src/services/TravelHelperCatalog.mjs`, `src/panels/TravelHelperPanel.tests.js`, `js/i18n-dict.mjs` | ✅ Done |
| 23 | The rest of **§15.1**: 27 records for the hazards the audit measured as genuinely missing — broken zipper · tent zip stuck · stove regulator leak · splinter · bee sting · bladder leak · frozen bottle · tannin water · giardia · whiteout navigation · cairn confusion · false trail · declination · porcupine quills · skunk spray · bear storage failure · tick on the dog · phone signalling · signal fire · emergency bivouac · party separation · cathole & packing out · bear bag · two knots · repair-kit contents · leg cramp · sunburn treatment. One escalation record (whiteout), 26 self-care | `src/services/TravelHelperCatalog.mjs`, `js/i18n-dict.mjs` | ✅ Done |
| 26 | Hero row reordered — triage → kit → SOS (urgency leads); the `travelHelper.panel.tripState` stat names its subject and swaps the compass glyph for a calendar | `src/panels/TravelHelperPanel.mjs`, `js/i18n-dict.mjs` | ✅ Done |
| 27 | Two chips added (`bike`, `camp`) + the REACH GATE that measures chip coverage on a wide trip | `src/services/TravelHelperCatalog.mjs`, `src/services/TravelHelperCatalog.tests.js`, `js/i18n-dict.mjs` | ✅ Done |
| 25 | The kit’s in-list ENTRY removed — the list carries nothing for the kit; the hero’s ONE control opens the modal, which carries Add to Closet (two controls for one feature had become a row the reader could not act on) | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `js/i18n-dict.mjs` | ✅ Done |
| 24 | **SUPERSEDED by row 28.** ~~One chip row~~ with a `Category / What went wrong` vocabulary switch, replacing the two permanent chip rows | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `js/i18n-dict.mjs` | ❌ Superseded |
| 28 | **Both chip rows again, composed.** The switch is retired; the category pills and the issue chips are drawn together and the issue row is scoped to the selected category (a chip that reaches nothing inside it is not drawn, and a chip the new category cannot answer is released). Picking a category rewrites the one chip wrapper in place and returns focus to the pill pressed | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `js/i18n-dict.mjs` | ✅ Done |
| 29 | **The digest honours the issue chip and the urgency toggle** (`_recordKeeps`, shared with the full sheet) — both were dead filters in the condensed view, which rebuilt its rows from a rule that never read them | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.tests.js` | ✅ Done |
| 30 | **The advice-scope pill** — one labelled pair row (`All advice` / `For this trip`) above the FULL sheet's filter bar (moved out of the condensed digest on 2026-10-17, user request) and in the full widget's list, so the reader can ask for the catalogue or for this trip; urgent advice leads inside the trip scope, and triage answers sort above the list. The three labels are flat `travelHelper.panel.context*` keys with EN + ES values | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `js/i18n-dict.mjs` | ✅ Done |
| 38 | **Search that finds something (2026-10-17)** — the card menu's Google/YouTube queries are the card's localized TITLE (plus a how-to intent on YouTube), capped at 80 characters, instead of title + summary + every step, which sent a ~300-character "query" that matched nothing. Also: the `Start here` badge is gone from the step checklist (user request — it read as a competing label); the first unfinished line is marked by its accent rule and bold label, and the marker still moves as steps are ticked. `travelHelper.triage.firstStep` was removed with it; `travelHelper.card.youtubeQuery` was added (EN + ES) | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `src/panels/TravelHelperPanel.tests.js`, `e2e/travel-helper-filters.spec.mjs`, `js/i18n-dict.mjs` | ✅ Done |
| 37 | **The filter bar, compacted (2026-10-17)** — search + advice scope on one top line, inline row captions, urgency beside the activity pills, and a `Filters · N` disclosure that collapses the second-tier rows (issue / activity+urgency) on a narrow sheet, auto-opening while one of them is on. Measured: 265 → **166 px** desktop, 455 → **280 px** mobile. New key `travelHelper.panel.filters` (EN + ES). The scope pill moved INSIDE the filter bar, so the placement contract is now “inside the bar, after the search field, above the category row” | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `src/panels/TravelHelperPanel.tests.js`, `e2e/travel-helper-filters.spec.mjs`, `js/i18n-dict.mjs` | ✅ Done |
| 36 | **ONE mark for the feature, and a menu that fits (2026-10-17)** — the panel hero, the sheet head, the widget card and the full-widget head now all wear the plugin's own \ud83c\udd98, the glyph its rail tab and Extensions card already used. The hero and both widget surfaces used to draw `assets/svg/plugins/travel tips.svg` (the Travel TIPS lightbulb) because `PANEL_ICON_SVG` / `WIDGET_ICON_SVG` carried travel-helper overrides; those keys are gone, so each surface falls through to the plugin icon it already had. The Travel Tips plugin keeps the lightbulb asset. The card actions menu also opens UPWARD when there is no room below its trigger (measured from the trigger's box), so a card near the bottom of the sheet cannot have its menu clipped | `src/widgets/widget-catalogue.mjs`, `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `src/panels/TravelHelperPanel.tests.js`, `src/views/widgets/TravelHelperWidget.tests.js`, `fixtures/plugin-surfaces.json5`, `e2e/travel-helper-filters.spec.mjs` | ✅ Done |
| 35 | **Card checklist + per-card actions (2026-10-17)** — every step is a native checkbox inside a label; a ticked line is struck through and "Start here" moves to the first UNFINISHED line, in the ordinary list as well as the triage answer (it was triage-only). Every tip/emergency card carries a `…` menu: Google search, YouTube search (plain escaped links, `target="_blank" rel="noopener noreferrer"`, query built from the localized card text), copy the steps (clipboard + fallback + toast), export to PDF (`PrintExport.openAdvicePdf`, a new escaped document in the app's print owner). New `travelHelper.card.*` keys in EN + ES. During this pass a real defect was found and fixed: `_doneStepsFor` initialised its array as `[[]]`, so the first step of every card rendered already ticked | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `src/panels/TravelHelperPanel.tests.js`, `js/print-export.mjs`, `js/print-export.tests.js`, `e2e/travel-helper-filters.spec.mjs`, `js/i18n-dict.mjs` | ✅ Done |
| 34 | **Full-sheet audit remediation (2026-10-17)** — the scope pill became a real source-list switch (panel opens on `For this trip`; `All advice` = `pickAllHelperAdvice()`, 161 → 250 records on a 3-day ride); the emergency block capped at five with `Show all {n}`; the three filter rows captioned; category pills given glyphs and a stable order from `HELPER_CATEGORY_META`. New keys: `travelHelper.panel.categoryRow` / `issueRow` / `showAllEmergency` (EN + ES). Sorting/grouping evaluated and declined (see §5.4) | `src/services/TravelHelperCatalog.mjs`, `src/services/TravelHelperCatalog.tests.js`, `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `src/panels/TravelHelperPanel.tests.js`, `e2e/travel-helper-filters.spec.mjs`, `js/i18n-dict.mjs` | ✅ Done |
| 33 | **The condensed pane, condensed again** — the digest is now one-line head + a pressed-filters strip + 2 emergency / 3 tips rows + `+N more` + the action stack `🩺 I have a problem → 🚨 SOS → ⛶ Open Full` (the last demoted to a quiet control). The three filter vocabularies and the search field live in the full sheet only; a pressed filter shows in the digest as a clear chip (category → All, issue/activity/urgency → toggle off, search → clear), reusing the existing delegated hooks. Two flat keys landed with it (`travelHelper.panel.activeFilters`, `travelHelper.panel.clearFilter`, EN + ES) | `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `src/panels/TravelHelperPanel.tests.js`, `e2e/travel-helper-filters.spec.mjs`, `js/i18n-dict.mjs` | ✅ Done |
| 31 | **The activity pills** — the filter bar's THIRD vocabulary ("which activity am I doing?"), in the app's canonical four (`GearKit.ACT_ID_LABELS`). The pills are keyed on the app's ids while the records declare STEMS, so the translation lives in the catalogue as `HELPER_ACTIVITIES` + `helperAdviceMatchesActivity` next to the records, with a test that refuses a stem no pill claims or two pills claim. The row is scoped to the selected category, a selection the new category cannot answer is released, and the pill filters BOTH densities (`tvh-activity-hidden`, the fifth independent verdict). There is no "all" pill: pressing the pressed pill releases the selection, as the chips above it do | `src/services/TravelHelperCatalog.mjs`, `src/services/TravelHelperCatalog.tests.js`, `src/panels/TravelHelperPanel.mjs`, `src/panels/TravelHelperPanel.css`, `src/panels/TravelHelperPanel.tests.js`, `e2e/travel-helper-filters.spec.mjs`, `js/i18n-dict.mjs` | ✅ Done |
| 32 | **The DASHBOARD rail carries Travel Helper too** — the same button, painted in the pinned footer directly above Preferences, exactly as the Active Trip rail does. Declared as a `mode: 'dashboard'` surface of the same plugin (a `deployed`-only declaration is invisible on the dashboard — the `insights` case), and `DASHBOARD_FOOTER_TOOL_TAB_IDS` says only WHERE it paints, so the plugin toggle still gates it. Marked pinned, because a fixed-position button cannot honour the customize menu's reorder handle or hide toggle | `fixtures/plugin-surfaces.json5`, `src/shell/chrome/RailMounts.mjs`, `src/shell/shell.tests.js` | ✅ Done |

### Tips added to Trail Tips (`trailTipsData.mjs`)
| Emoji | Title | `when(ctx)` |
|-------|-------|-------------|
| 🌬️ | Tent in Wind | `ctx.windSpeed > 30 && ctx.isOvernight` |
| 🧯 | Tent Leak Check | `ctx.hasRain && ctx.isOvernight` |
| 🧴 | Extra SPF | `ctx.uvIndex > 7` |
| 🏔️ | Altitude Prep | `ctx.season === 'fall' && ctx.isOvernight` |
| 🚴 | Bike Tools | `ctx.activity === 'bike'` |
| 🐕 | Dog Heat | `ctx.dogComing && ctx.season === 'summer'` |
| 🌫️ | Fog Navigation | `ctx.season === 'fall'` |

### Tips added to Dashboard (`tipsData.mjs`)
- Heat advisory (`tempC > 28`)
- Cold snap ready (`tempC < 5`)
- Strong wind advisory (`windSpeed > 25`)
- Rain prep (`hasRain === true`)
- Extra SPF (`uvIndex > 7`)

### Trip-parameter tips added to `tipsData.mjs`
- Structure the Long Day (`distance >= 20`)
- Question the Heavy Pack (`packWeight >= 14`)
- Dog Coming (`dogComing`)
- Overnight Overpack (`isOvernight && packWeight >= 12`)
- Pack Your Sleep System (`tempC !== null && isOvernight`)
- Sunrise Start (`startDate` exists)
- Intensity Check (`intensity === 'hard'`)

---

## 15. Enhancement ideas (post-v1)

### 15.1 Expand Advice Catalog Further
The catalog had 52 items across 11 categories when this section was written. **This whole table has now shipped** (51 items measured against the tree: 27 written, 24 already covered by the closet, activity or triage tranches and deliberately NOT duplicated — tick removal, altitude headache, fire making, trekking-pole tip and emergency overnight were the ones already answered) — the closet, gear and injury rows are covered by the closet-coverage tranche (§14 row 16) and the terrain / heat / foot-care rows by the activity tranches (§14 row 21, 147 records). The rows below are kept as the record of what was proposed; the catalogue is the record of what exists. High-value additions:

| Category | Suggested New Items |
|----------|---------------------|
| **Gear** | Broken zipper, tent zipper stuck, stove regulator leak, bear canister lid stuck, trekking pole tip lost |
| **Injury** | Splinter removal, tick removal, bee sting, altitude headache, cramp (leg/calf), sunburn treatment |
| **Hydration** | Water bladder leak, frozen water bottle, water tastes bad (tannins), giardia symptoms |
| **Navigation** | Whiteout navigation, cairn confusion, false trail, magnetic declination |
| **Animal** | Porcupine quills, skunk spray, bear food storage fail, tick on dog |
| **Emergency** | Signaling with phone flash, building a signal fire, emergency bivouac, group separation protocol |
| **General** | Leave No Trace cathole, packing a bear bag, knot tying (taut-line, bowline), gear repair kit contents |

| Phase | Work | Files |
|-------|------|-------|
| **A** | Add `tags` to ~50 high-priority items | `TravelHelperCatalog.mjs` |
| **B** | Render pill row + tag filter logic | `TravelHelperPanel.mjs` |
| **C** | Search input + autocomplete | `TravelHelperPanel.mjs` |
| **D** | i18n for all tag labels (EN/ES) | `js/i18n-dict.mjs` |
| **E** | Smart default pills from context | `TravelHelperPanel.mjs` |

### 15.2 Issue-Level Pill Filters (Cross-Category) ✅ DONE
Implemented as ONE row of issue chips plus one urgency toggle, in the full sheet's filter bar (the condensed digest keeps its category pills; the filter state applies to both densities). The vocabulary lives in the catalogue (`HELPER_ISSUES`, published on `window.TravelHelperCatalog`), the labels in `js/i18n-dict.mjs` as `travelHelper.issue.<id>`, and both the chip row and the catalogue test read the SAME list — a chip cannot drift from the tags it matches, and a chip that matches nothing is not drawn.

Add a second row of **issue pills**, drawn under the category pills and **scoped to whichever category is selected** (eleven today):

| Pill | Tags it matches | Example advice items shown |
|------|-----------------|---------------------------|
| 🎒 Backpack | `backpack`, `belt`, `strap`, `frame` | Backpack Belt Broke, Torn Pack, Buckle/Snap Failed |
| 🏕️ Tent/Shelter | `tent`, `shelter`, `leak`, `pole`, `guy` | Tent Leakage, Tent Pole Break, Wind Shelter |
| 🔥 Fire/Stove | `fire`, `stove`, `lighter`, `fuel` | Stove Won't Light, Fire Making, Filter Clogged |
| 🐕 Dog | `dog` | Dog Vomiting, Dog Paw Injury, Dog Heat, Dog Separated |
| 🤕 First Aid | `bleeding`, `blister`, `sprain`, `cut`, `bite` | Sprained Ankle, Blister Care, Cut/Laceration |
| 🧭 Lost/Nav | `lost`, `gps`, `map`, `compass`, `trail` | Lost/Off-Route, GPS Dead, Trail Overgrown |
| 🌧️ Rain/Wet | `rain`, `wet`, `stream`, `river` | Rain Strategy, Stream Crossings, Tent Leakage |
| ❄️ Cold | `cold`, `freeze`, `hypothermia`, `ice` | Hypothermia Prevention, Tent Insulation, Sleeping Bag Boost |
| 💧 Water | `water`, `hydration`, `filter`, `bottle` | Water Shortage, Water Contaminated, Finding Water |
| 🚲 Bike | `bike` | Tyre/Tube Puncture, Bar/Stem Loose, Tacoed Wheel, Valve Torn |
| 🛌 Camping | `sleep`, `night` | Sleeping Bag/Surface Cold, Pad Leaking, Night Stove, Headlamp Dead |

**The chips are scoped to the selected category.** Each chip is computed from the records of the selected category, so pressing `Camping` leaves only the chips that can narrow camping's cards, and pressing `Bike` inside `Camping` is not offered at all — a chip that reaches nothing in the category you are looking at is a dead control. Two rules follow from the scoping, and both exist so nothing filters invisibly:
- A category whose records answer no issue draws **no issue row** (the bar keeps the category pills; there is simply nothing below them).
- An issue chip that the newly selected category cannot answer is **released**, not left pressed — the same rule `_normalizedIssue` already applied to a trip change.

**Reach is a contract, not a hope.** Measured on a 3-day, cold, overnight cycling trip: **160 applicable records, of which 71 (44%) no chip reached** — 47 of them `gear`, which is to say the entire cycling tranche, invisible in the one surface that lists them. The chips answered "what went wrong"; nothing answered "what broke", so a flat tyre was reachable only by typing. `bike` and `camp` between them add **64** records the row could not reach (8 unreachable remain). `TravelHelperCatalog.tests.js` now MEASURES this on a wide trip and fails if more than 10 records are unreachable, naming them — so the next tranche cannot ship invisible.
- `camp` matches `sleep` + `night` rather than a new tag: those are the tags the overnight records already carry, and a chip that matches nothing is worse than no chip. Its glyph is a bed, **not** ⛺ — that belongs to `shelter`, and two chips sharing a glyph is the collision no emoji audit can see.
- `camp` is a filter, not a category: a Camping CATEGORY would return the whole list, because most advice applies while camping.
- `dog` is drawn only when a dog record is in the list — the same data-driven rule every chip follows.
- The row wraps (`flex-wrap`), so eleven chips take a second line rather than an `overflow`-hidden one. No "see all" escape is needed: the search field above it already finds any record by title.

### 15.3 Smart Defaults Based on Context
When panel opens, pre-select relevant pills from trip context:

| Context Signal | Auto-Select Pill |
|----------------|------------------|
| `ctx.activity === 'bike'` | Bike |
| `ctx.dogComing === true` | Dog |
| `ctx.isOvernight && ctx.hasRain` | Tent/Shelter + Rain/Wet |
| `ctx.phase === 'active' && ctx.tempC < 5` | Cold |
| `ctx.windSpeed > 25` | Rain/Wet (wind often brings precip) |

### 15.4 Triage assistant — "something is wrong and I cannot name it" ✅ DONE

The filters answer *browse*: "show me everything about cold" presumes the reader
already has the word, which is not the state someone is in when their ankle is
swelling. §4.3's scenario is the one no filter serves, so the panel gains one
flow that asks instead of filtering.

| Surface | User intent | Works when |
|---|---|---|
| Filter row (category + search + issue chips + urgency) | browse-and-filter | the user can name the category |
| Triage assistant | triage | the user has a problem and **cannot** name it — panicking, hurt, or unsure |

**Where it lives: the full sheet's hero, beside the pinned SOS button** ("I have
a problem", `travelHelper.panel.triageStart`) — and it is also one of the
Travel Helper card's TWO actions, plus a footer button on the **Active Trip
panel** (`#atf-problem-btn`, 2026-10-17, because the Active Trip card now starts
hidden there). No surface re-implements the flow: each asks
`TravelHelperPanel.runAction('triage')` for the flow's state and then opens the
panel, which is where the questions live (there is nowhere to put a
questionnaire on a widget-sized card or a footer row). Same for SOS:
`runAction('sos')` owns the escalation chain, with a direct app-global fallback
only for a host where the panel module did not load, so a safety action is never
dead.

**The flow.** `WHERE is the problem` (9 locations) → `WHAT is happening` (2–9
symptoms, that location's only) → `HOW BAD` (only where the answer changes) →
the record, at full density, with its **first step marked**. Back pops one
answer at a time; "Back to all advice" leaves the flow with the panel's filter
state exactly as it was.

**The dog branch, and the flag it hangs on (2026-10-17, user report).** *"I have
a problem is missing the issues related with the dog."* Two defects sat behind
that sentence:

1. **The branch disappeared on a live trip.** `resolveHelperContext` read
   `draft.dogComing` and nothing else. The dog for a deployed trip is set on the
   **mission result** — `lastApiResult.dogComing`, what the Adventure Team roster
   writes and what GearPackCore, the journal and the trip card all read — so the
   context answered "no dog", every `applies.dogComing` record was filtered out,
   and `triageLocationAnswers` then hid the location, correctly, one step too
   late. Measured on the built app before the fix: `ctx.dogComing false`, 0 dog
   records out of 130, **7 locations offered and no "Dog"**. `helperDogComing()`
   is now the one answer, from every place the app keeps the flag (draft
   `dogComing` / `hasDog` / `companionPet` / `hasPet` / `petCount`, the mission
   result, the briefing group). Absent is still absent: a missing flag is not a
   dog, so nothing defaults on.
2. **The branch was thin even when it appeared.** It asked 5 questions while the
   catalogue held dog records for diarrhoea, ticks, a hurt trail dog and a
   distressed night **with no question reaching them** — 11 of 16 dog records
   were orphans. The branch is now vomit → diarrhoea → wound (snake / hurt on
   trail) → lame → tick → night → separated → hot, and every dog leaf points at
   **dog-gated** advice only. That last rule is not stylistic: one human record
   (a cut, a water shortage) inside this branch makes the location answerable on
   a trip with no dog, and the reader then gets a "Dog" button whose every answer
   says the catalogue has nothing for them. `TravelHelperCatalog.tests.js` asserts
   both halves — the flag reaching the context from every source, and no dog leaf
   pointing at human-only advice.

**The same review, for the rest of the tree.** Records that a first-responder
question was missing entirely now have one: a **party that came apart** and
**having no signal** (nav), **freezing in the tent** and **an animal in the
food** (camp), **altitude** on the headache question and **heat stroke** leading
confusion (head), **cramp** and the whole bite/sting family — snake, bee, dog
bite, guard dogs (limbs), and the orphaned `whiteout` / `false trail` / `tannins`
/ `blister`-class records joined the questions that already owned their topic.

**NOTHING IS BROWSE-ONLY (2026-10-17, user request).** This section used to say
the ~59 gear-maintenance and prevention records *deliberately* stayed out of the
tree — "triaging 'which allen key' is the filter bar's job, and the tree's
contract is that every leaf is answerable, not that every record is a question".
That contract was measurable and it was failing: **168 of 251 records were named
by no leaf at all** — the maintenance/prevention half (gears, chains, stakes,
shoe fit, layering, cooking, pitching), a person's tick-borne illness, and the
`-remote` / `-stranded` emergency variants. A reader with only questions in front
of them could not reach two thirds of the advice.

Reachability is the contract now. Two locations were added — **`gear`** (pack /
light / zip / tools) and **`storm`** (lightning / wind / the sky turning) — and
the remaining records joined the question that already owns their topic: knee and
shin overuse, shoe fit, layers, pitching the tent, the night inside it, the
stove and pot, river crossings, loose ground, drivetrain, wheel, cockpit,
the body on a bike, battery, handling, and "stuck far out". A fever after a tick
now answers `activity-hike-tick-illness` on the HEAD branch (it is a person's
illness, not the dog's), while the tick *on the dog* keeps its own dog leaf.

ONE exception, deliberate and asserted: `first-aid-kit-plan` is the placeholder
for the kit **modal** (the panel drops it the moment the bridge composes the real
plan), so it is not advice a leaf should point at. `TravelHelperCatalog.tests.js`
fails on ANY other orphan, so the next tranche cannot ship invisible.

**It is a pointer table, not advice.** `HELPER_TRIAGE` in
`src/services/TravelHelperCatalog.mjs` holds record ids and nothing else:

```js
{ id: 'head', emoji: '🧠', symptoms: [
    { id: 'bleeding',
      severity: ['trickle', 'heavy'],
      records: ['advice-injury-cut'],
      bySeverity: { trickle: ['advice-injury-cut'],
                    heavy:    ['advice-emergency-sos', 'advice-injury-cut'] } },
    { id: 'headache', records: ['advice-heat-exhaustion', …] }
] }
```

So the flow cannot duplicate a step, cannot go half-translated (every label is a
`travelHelper.triage.*` key in both locales), cannot contradict the record it
lands on, and ships **no prose in the panel**. Severity changes which record
leads, never whether advice exists. `triageMatch(records, path)` intersects the
leaf with the trip's own list — a leaf whose records the trip's conditions
excluded answers honestly ("no advice in the catalogue covers this for this
trip") instead of inventing a sentence, and `triageLocationAnswers` keeps a
location nothing can answer off the first screen (no dog on this trip → no "Dog"
question).

**Four rules hold it honest:**

1. **The SOS action is on every step**, including the answer: the hero that
   carries the pinned button is replaced while the flow is open, and "my chest
   hurts" is exactly the moment the reader must not go looking for it.
2. **The answer is outside the four filters** (`tvh-card--triage`): a category
   pill left selected from earlier must not be able to hide the answer to the
   question the reader just asked.
3. **No entry point without the tree.** With no catalogue the button is not
   drawn at all — the same rule the issue chips follow — because a button whose
   every question is missing is a dead control, and the hero is the one row that
   must not carry one.
4. **One view, replacing both densities.** The flow's view is deliberately
   neither `.sheet-condensed` nor `.sheet-full-only`: the questions read the same
   at both sizes, and the reader who has answered "my dog's limping" does not
   want the filtered list underneath.

Gate: `TravelHelperCatalog.tests.js` group 7 (every leaf names a real record,
severity/order, fail-closed resolution, no dead-end first question) and
`TravelHelperPanel.tests.js` group 19 (the flow end to end through the panel's
own delegated listener, the first-step mark, the honest empty, SOS on every step,
EN + ES coverage of the whole tree).

---

## 15b. Surfaces, and the seams they share (implemented)

The plugin owns four surfaces (three modules), and each one reads the panel
rather than the catalogue. That is the contract; a surface that re-derives the
advice is the regression this section exists to name.

| Surface | Module | Mount contract | What it shows |
|---|---|---|---|
| Rail sheet + shared panel | `src/panels/TravelHelperPanel.mjs` | panel contract (`mount`/`refresh`/`unmount`), `_isBridge: true` so `globalShowPanel` opens the sheet | hero banner (phase/season, counts, pinned SOS), filter bar (category pills + search), emergency + tip sections |
| Dashboard card | `src/views/widgets/TravelHelperWidget.mjs` | `window.mountTravelHelperWidget(slotEl, props)` → `WidgetRegistry.register('TravelHelper', …)`, slot `slot-travel-helper` | header (title, counts meta — the ⛶ is the SHARED chrome's; the card draws none) + BODY OF TWO ACTIONS: 🩺 I have a problem → 🚨 Emergency SOS. No advice rows (user request 2026-10-17: "we need to make it more condensed, let's have just the emergency SOS button and the I have a problem feature there") |
| Active Trip canvas card | same module, slot alias | `window.mountTravelHelperWidget` in `slot-travel-helper-at` (`data-widget="TravelHelper"`), declared as the catalogue's `tripSlot` and listed in the `at-pre-deploy` / `at-active` mount profiles | identical card, in the Focus grid of every live step (`AT_STEP_FOCUS_SLOTS`) and hidden on the finished Summary step — and **hidden by default on every step** (`AT_DEFAULT_HIDDEN_SLOTS`, user request 2026-10-17). A Customize → show pin restores it to its Focus seat |
| Active Trip panel footer | `src/views/widgets/ActiveTripFullWidget.mjs` | the `activetrip` inspector panel's `.atf-footer` | the card's two actions moved here when the card started hidden: `#atf-problem-btn` ("I have a problem", `travelHelper.panel.triageStart`) → `TravelHelperPanel.runAction('triage')` then `globalRightInspector.mountPanel('travelHelper')`, beside the existing `#atf-sos-btn` → `runEmergencySosAction`. Same owner, no second questionnaire |
| Expanded inspector list | `src/views/widgets/TravelHelperFullWidget.mjs` | `window.mountTravelHelperFull(slotEl, props)` → `WidgetRegistry.register('TravelHelperFull', …)`, reached by the SHARED header ⛶ (`WidgetActionMenu`'s `.wam-expand`, which calls `globalOpenWidgetFullPanel('TravelHelper')`) | `at-insp-panel` chrome, counts badge, and the panel's own filtered list |

**The seams (`TravelHelperPanel` public API).** One reader, one renderer —
neither widget re-reads the draft, the weather or the catalogue:

- `readAdvice()` → `{ ctx, tips, emergency, available }` — the records the
  panel itself would render. Empty arrays (not a fabricated list) when the
  catalogue has not loaded, and `available: false` says WHICH empty it is: the
  card answers "this trip needs nothing" with *No advice for this trip yet.*
  and "the catalogue has not arrived" with *Advice is unavailable right now.*
  A seam that never reports the flag (an older host) counts as unavailable —
  unknown is not the same as none, and "no advice for this trip" is a claim
  about a trip made out of missing data.
- `describe(rec)` → `{ title, summary, emoji, steps }`, locale-resolved and
  glyph-normalised, so a compact row cannot invent a second locale rule.
- `renderAdviceList()` → the filter bar + both sections, carrying the panel's
  own classes and `data-tvh-*` hooks. The widget's pills and search field are
  therefore the SHEET's filter (the panel's listener is document-level and
  `_findRoot` matches the widget's root), not a parallel one.

**Slot wiring.** `slot-travel-helper` is declared once per surface: fixture
`surfaces.widget` (the tint owner, `amber-light`) alongside its Active Trip
alias `slot-travel-helper-at`, `src/widgets/ids.mjs`, `DW_ALL_SLOTS` and the
`data-widget-tint` attribute in `DashboardView.mjs`; `widget-catalogue.mjs`'s
`tripSlot` makes the gallery's ONE card toggle both; the catalogue also carries
the gallery card's label/desc keys
(`widget.gallery.w.slot-travel-helper.*`, EN+ES) and the brand SVG;
`WidgetsPanel.html`'s `_SLOT_TO_WIDGET_NAME` maps the slot to `TravelHelper`
(also what enables the gallery's Full/Compact toggle); `InspectorSlot`'s
`TITLES`/`ICONS` map `TravelHelperFull` to "Travel Helper" so the sheet head
never reads the raw registry name.

**Mount profiles are part of the contract.** `WidgetRegistry.mountProfile`
CLEARS every slot whose widget is not in the active profile, so a slot placed
by the step layout still renders EMPTY when the profile omits the widget — which
is how the Active Trip card first shipped "missing" (user report: *it is
missing in the active trip canvas*). `TravelHelper` is therefore named in
`at-pre-deploy` and `at-active`, and `ActiveTripView.tests.js` asserts both
profiles by name rather than trusting the step tables alone.

**Tests.** `src/views/widgets/TravelHelperWidget.tests.js` (two actions and
their order, no rows, counts meta, NO card-drawn ⛶ (the shared chrome owns the only one), one delegated listener, EN+ES,
the panel seam) and `src/views/widgets/TravelHelperFullWidget.tests.js`
(chrome, single renderer, empty body without a panel, text-not-markup badge,
EN+ES). The composed result — the card mounted in the served build, both actions
measured at 44px, triage landing on the questionnaire, the Active Trip slot
hidden by default and restored by the Customize pin, and the Active Trip panel
footer running the same triage flow — is pinned in
`e2e/travel-helper-widget.spec.mjs`.

**Window bridges are allowlisted.** The panel is a classic include, so the
module-side widgets reach it through `window.TravelHelperPanel` /
`window.TravelHelperCatalog`, and each surface publishes its own
`mount*`/`unmount*` bridge for the legacy callers `WidgetRegistry` cannot
cover (`WidgetsPanel._hasFullWidget` resolves `window['mount' + id + 'Full']`).
Those four files are recorded with their symbols in
`scripts/window-namespace-repo-baseline.json` — the deliberate-globals ratchet
(`npm run audit:window-namespace:gate-repo`) — the same way every sibling panel
and widget is. A new name on one of them fails the gate until it is added.

---

## 16. Validation checklist

```bash
npm run lint
npm run build
npm run check:mirror-pairs
npm run check:public-freshness
npm run sync:esm
npm run audit:gas-style
npm run audit:window-namespace
npm run audit:attr-escaping
npm run audit:uikit
npm run audit:dashboard-ux
npm run audit:i18n-parity
npm run audit:i18n-dict-parse
npm run validate-config -- --validate-only
```

### 16.1 Run status (v1)

| Command | Status |
|---------|--------|
| `npm run lint` | ✅ 0 errors (5 pre-existing warnings) |
| `npm run build` | ✅ 10 artifacts, 10,207 KB index.html |
| `npm run validate-config -- --validate-only` | ✅ OK (6 pre-existing strict-mode warnings) |
| `npm run sync:esm` | ✅ 91 files byte-identical |
| `npm run check:mirror-pairs` | ✅ OK |
| `npm run check:public-freshness` | ✅ OK |
| `npm run audit:gas-style` | ✅ OK |
| `npm run audit:window-namespace` | ✅ OK |
| `npm run audit:window-namespace:gate-repo` | ✅ OK |
| `npm run audit:attr-escaping` | ✅ OK |
| `npm run audit:uikit` | ✅ OK |
| `npm run audit:dashboard-ux` | ✅ OK |
| `npm run audit:i18n-parity` | ✅ OK |
| `npm run audit:i18n-dict-parse` | ✅ OK |
| `npm run audit:window-namespace:gate` | ✅ OK |
| `npm run audit:widget-plugins` · `audit:plugin-debt` · `audit:global-ownership` · `audit:doc-inventory` · `audit:emoji-presentation` · `audit:console` | ✅ OK |
| `npm test` | ✅ 1046 / 0 |
| `node src/services/TravelHelperCatalog.tests.js` | ✅ 171 / 0 (includes the zero-orphan reachability contract) |
| `node src/panels/TravelHelperPanel.tests.js` | ✅ 668 / 0 |
| `node src/views/widgets/TravelHelperWidget.tests.js` | ✅ 80 / 0 (no card-drawn ⛶) |
| `node js/print-export.tests.js` | ✅ 194 / 0 |
| `node src/shell/shell.tests.js` | ✅ 1269 / 0 |
| `npm run test:e2e -- e2e/travel-helper-filters.spec.mjs` | ✅ 17 / 17 (both chip rows, chip wrap + geometry, `All`/`Emergency` then alphabetical, category scoping, the digest honouring a full-sheet filter, the activity pills, the condensed action stack, the dog branch driven from the MISSION RESULT, the advice-scope pill's placement, the scope changing the list 161 → 250 cards and back, the emergency cap + show-all, and a card's tickable steps + action menu with a real PDF popup) |
| `npm run test:e2e -- e2e/travel-helper-widget.spec.mjs` | ✅ 3 / 3 (two actions and no digestive rows, SOS chain + triage from the card, ONE expand control in the header, the card on the Active Trip canvas) |

**Two environment notes, both about this machine rather than the code.** The browser suite needs
`PW_CHROMIUM_PATH` here (this checkout's Playwright cache holds chromium-1234 while the installed
package wants a newer revision — the documented escape hatch in `playwright.config.mjs`), and the
shared modal the harness leaves open keeps a focus trap, so `document.activeElement` is never a
witness for focus restoration: that test spies on the panel's own `focus()` call instead. Both are
recorded here rather than worked around silently.

---

*Audit status in this table is meant to stay current with the branch. If you finish a gate row, run that gate before updating the row here — the table is a claim, not a todo list.*
