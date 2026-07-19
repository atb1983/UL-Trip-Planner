# Trip Designer — Mockup Compliance Checklist

**Source of truth:** `proposal/trip_designer_mockup.html`
**Implementation:** `src/views/TripDesignerView.html` + `src/views/TripDesignerView.mjs`
**Last updated:** 2026-07-19

---

## 1. Shell Layout

- [ ] **3-column grid.** `grid-template-columns: 56px 1fr 420px` (rail + canvas + inspector). Inspector is 420px wide, scrollable.
- [ ] **Grid areas.** `"topbar topbar topbar"`, `"header header header"`, `"rail canvas inspector"`, `"footer footer footer"`.
- [ ] **Responsive breakpoint.** At `max-width: 1180px` → inspector hidden (`display: none`), rail stays, canvas takes remaining space.

---

## 2. Top Bar

- [ ] **Brand mark.** Same as dashboard: 22×22px rounded square, blue gradient, mountain SVG.
- [ ] **Title.** "TRIP DIALED" in Outfit 850.
- [ ] **Draft status pill.** 📝 Draft auto-saved [time] — amber/yellow styling.
- [ ] **User pill.** Same as dashboard.

---

## 3. Designer Header Card

- [ ] **Glassmorphic card.** Same chrome as dashboard hero: gradient top-line, glass background, border-radius 20px, padding 22px 24px.
- [ ] **Title.** "Trip Designer" or similar in Outfit 850.
- [ ] **Subtitle.** Contextual text (e.g., "Design your next adventure").
- [ ] **Primary CTA.** "🚀 CREATE TRIP PLAN" — green gradient, uppercase, full-width in header.
- [ ] **More-actions dropdown.** ⋯ button with: Favourites, Saved Drafts, Save as Preset, Clear all.
- [ ] **Presets toggle.** Collapsible presets row with 6 presets: Day Hike, Weekend, Backcountry Loop, Thru-hike Section, Custom (active), AI Suggestion.
- [ ] **Preset data mapping.** Each preset fills form fields: durationDays, activity, intensity.

---

## 4. Rail Stepper

- [ ] **5 steps.** What, Where, Who, When, Conditions + Exit button at bottom.
- [ ] **Step states:**
  - Completed: green circle + checkmark + green connector line
  - Active: cyan circle + glow ring + `aria-current="page"`
  - Incomplete: yellow/orange circle + "!" indicator
- [ ] **Navigation.** Click step → scroll canvas to section (`scrollIntoView({ behavior: 'smooth', block: 'center' })`). Focus first interactive element in target.
- [ ] **Keyboard.** Enter/Space on step opens it.
- [ ] **Section badges.** Each section has a badge showing status: "✓ Set", "⚠ Origin required", "✓ 1 selected", etc.
- [ ] **Exit button.** Bottom of rail, navigates to dashboard.

---

## 5. Canvas — Form Sections

### Section 1: What (Activity & Intensity)

- [ ] **Section header.** "What" with eye icon + "Choose your activity" subtitle + edit button.
- [ ] **Activity grid.** 2×3 grid of activity options:
  - 🚶 Walk · Low
  - 🏃 Run · Mod (active/selected in mockup)
  - 🏔️ Hike · Mod
  - 🚴 Cycle · High
  - (4 shown, CSS supports 6 columns)
- [ ] **Active state.** `.active` class: cyan border + glow + inset highlight.
- [ ] **Intensity selector.** Part of each activity option — Low/Mod/High.
- [ ] **Edit button.** ✏️ "Add or edit activities" — opens activity editor.

### Section 2: Where (Origin + Destination)

- [ ] **Origin field.** Text/combobox input, `id="loc-origin-val"`, placeholder "Search for a location...".
- [ ] **Origin validation states:**
  - Empty/invalid: `.location-input.invalid` — red border + glow + error message below
  - Valid: `.location-input.valid` — green border + glow
  - Validating: `.location-input.validating` — yellow border + glow
- [ ] **Error message.** "Location not found. Please check spelling or try different keywords." — red/critical color, below input.
- [ ] **Action buttons (×3):**
  - 📍 Use my current location
  - 🔍 Validate location
  - 🌟 Open favourite locations
- [ ] **Destination field.** Hidden by default (`display: none`). Revealed by "+ Add Destination" button.
- [ ] **Add Destination button.** Dashed border, full width, "+ Add Destination" text.
- [ ] **Destination field.** Same chrome as origin, 🏁 icon, placeholder "Search for a destination...".

### Section 3: Who (Crew)

- [ ] **Crew grid.** Avatar toggle grid, `role="group"`.
- [ ] **Members shown:**
  - Alex (selected ✓) — gradient purple, 68 kg
  - Sam (unselected) — gradient blue, 72 kg
  - Add placeholder — dashed border
- [ ] **Selection state.** `.selected`: cyan border + glow + checkmark overlay.
- [ ] **Helper text.** "Tap avatars to toggle. Supports people and pet companions."

### Section 4: When (Date + Duration)

- [ ] **Quick presets.** 3 chips: ⚡ Quick, Tomorrow, Full Day.
- [ ] **Date/time input.** `datetime-local`, `id="start-date"`, shows sunrise/sunset hint.
- [ ] **Duration slider.** `role="slider"`, `aria-valuemin="1"`, `aria-valuemax="14"`, `aria-valuenow="4"`. Cyan thumb, gradient fill.
- [ ] **Number input.** `type="number"`, `value="4"`, `min="1"`, `max="90"`, unit label "days".
- [ ] **Scale markers.** 1d … 7d … 14d below slider.
- [ ] **Quick hint.** "⚡ A quick trip is set to start now for 1-3 hours." — shown when "Quick" preset active.

### Section 5: Conditions (Forecast Source)

- [ ] **Forecast source radio grid.** 2 options:
  - 📡 Live Data (active) — "Real weather for your dates from OpenWeather" + weather badge
  - 🧪 Mock Simulator (inactive) — "Test your kit against a synthetic scenario" + mock badge
- [ ] **API key warning.** "🔑 OpenWeather API key required" + "Add key →" link.
- [ ] **Active state.** Cyan bg tint + border + glow.

---

## 6. Right Inspector (Live Preview)

### Layout
- [ ] **4 cards.** Map Preview, Trip Summary, Forecast Glance, Est. Carry Weight.
- [ ] **Scrollable.** `overflow-y: auto`, gap 12px between cards.

### Card 1: Map Preview
- [ ] **Header.** 🗺️ Map Preview · 📍 Lone Pine.
- [ ] **Map area.** 180px height, dark bg with grid pattern.
- [ ] **Pin.** 32px cyan gradient circle, drop animation (`.animate-drop`).
- [ ] **Overlay.** Coordinates + zoom level.
- [ ] **Pin visibility.** Hidden (`opacity: 0`) until origin validated, then drops in.

### Card 2: Trip Summary
- [ ] **Header.** 📋 Trip Summary · "6 complete · 1 optional".
- [ ] **Readiness ring.** 64px circle, `--ring-pct: 86`, green color. Center: "6 / 7 set". Lead: "Almost ready".
- [ ] **Summary rows (7):** Origin (REQUIRED), Destination (OPTIONAL), Activity (Complete), Crew (Complete), Start (Complete), Duration (Complete), Forecast (Complete).
- [ ] **Row states:** Complete = solid bg + green border; Incomplete = dashed border; clickable = `data-jump-to` scrolls to section.

### Card 3: Forecast Glance
- [ ] **Header.** 🌡 Forecast Glance · "4-day range".
- [ ] **2×2 grid.** High, Low, Wind, Rain, Sunrise, Sunset.
- [ ] **Sparkline.** SVG temperature trend across 4 days, gradient fill, hi-dot at peak.
- [ ] **Day labels.** WED 18°, THU 21°, FRI 15°, SAT 8°.
- [ ] **Context hint.** "Sat cold snap to -4°C — your kit will auto-flag a 20°F quilt when we generate the plan."

### Card 4: Est. Carry Weight
- [ ] **Header.** ⚖ Est. Carry Weight · ~6.4 kg.
- [ ] **Weight bar.** Gradient green→yellow→red (Base → UL 5kg → Heavy).
- [ ] **Text.** "Based on your saved gear closet + this trip profile. Final weight locks at CREATE TRIP."

---

## 7. Footer

- [ ] **Live indicator.** Pulsing green dot + "READY TO PLAN" text.
- [ ] **Shortcut hints.** ⌘G Gear · ⌘J Journal · ⌘B Briefing.

---

## 8. AI Suggestion Modal

- [ ] **Overlay.** Fixed full viewport, z-index 9000, dark backdrop with blur.
- [ ] **Card.** 480px max-width, rounded, glass background.
- [ ] **Close button.** × absolute top-right. Backdrop click closes.
- [ ] **Header.** 🪄 "What kind of trip are you in the mood for?"
- [ ] **Options grid.** 2×2:
  - "A relaxing weekend"
  - "A challenging peak"
  - "Something with great views"
  - "A multi-day trek"
- [ ] **Footer.** "Generate Trip" button — disabled until option selected.

---

## 9. States & Behavior

### Form Validation State Machine
- [ ] **Origin empty/invalid** → red border, error msg, rail incomplete, summary REQUIRED, map pin hidden.
- [ ] **Origin valid** → green border, error hidden, rail completed, summary shows location, map pin drops.
- [ ] **Destination** → hidden until "+ Add Destination" clicked.

### Trip States
- [ ] **pre-deploy** → gray state badge, "REVIEW WARNING(S)" or "✓ CONTINUE" deploy button.
- [ ] **active** → green state badge, pulsing dot, "🥾 START TRIP" → "🏁 FINISH TRIP".
- [ ] **complete** → amber state badge, "📄 VIEW SUMMARY".

### Deploy Button States
- [ ] **Pre-deploy review** (warnings exist) → amber gradient, pulsing shadow, "🔍 REVIEW X WARNING(S)".
- [ ] **Pre-deploy ready** → green gradient, glow, "✓ CONTINUE".
- [ ] **Pre-deploy locked** (origin missing) → gray, `cursor: not-allowed`, "🎒 PACK ALL RECOMMENDED GEAR (X LEFT)".
- [ ] **Active** → green bg, pulsing dot, "🏁 FINISH TRIP".
- [ ] **Complete** → amber bg, ✓ prefix, "📄 VIEW SUMMARY".

### Gear Checklist
- [ ] **Check/uncheck** → click row or checkbox. Checked: green bg + checkmark + strikethrough.
- [ ] **Auto-flagged items.** ⚡ AUTO badge (amber pill) on context-aware items.
- [ ] **Weight breakdown.** Carry (cyan), Worn (gray), Food+Water (amber), Total base (green). vs UL target bar.
- [ ] **Finish packing.** Button marks all remaining items packed.

---

## 10. Interactions

- [ ] **CREATE TRIP PLAN** → navigates to `active_trip_workspace_mockup.html`.
- [ ] **Preset click** → fills form fields + updates inspector preview.
- [ ] **Rail step click** → scrolls to section + focuses first input.
- [ ] **Summary row click** → scrolls to corresponding section.
- [ ] **"+ Add Destination"** → reveals destination input.
- [ ] **"Use my current location"** → geolocation API → fills origin.
- [ ] **"Validate location"** → RPC validation → toggles valid/invalid state.
- [ ] **"Open favourite locations"** → opens location picker.
- [ ] **Filter pills** → filter map pins / favourites.
- [ ] **Acknowledge forecast** → removes warning strip, unlocks deploy.
- [ ] **Finish packing** → marks all gear packed, updates progress ring.
- [ ] **Collapse/expand cards** → persists state in `ovCollapseState`.

---

## 11. Accessibility

- [ ] **ARIA landmarks.** `role="navigation"` on rail, `role="region"` on sections.
- [ ] **Radiogroups.** Activity grid, forecast source, crew selection, import methods — all use `role="radiogroup"` + `role="radio"` + `aria-checked`.
- [ ] **Combobox.** Location inputs use `role="combobox"`.
- [ ] **Slider.** Duration uses `role="slider"` + `aria-valuemin/max/now`.
- [ ] **Menu.** Header dropdown uses `role="menu"` + `role="menuitem"` + `aria-haspopup` + `aria-expanded`.
- [ ] **Live region.** `#trip-preview` has `aria-live="polite"`.
- [ ] **Focus-visible.** Cyan outline on rail steps, presets, radio options, summary rows.
- [ ] **Target sizing.** All interactive elements ≥ 44×44px.

---

## 12. CSS Tokens

- [ ] **Design tokens.** Same as dashboard: `--bg-dark`, `--bg-mid`, `--bg-card`, `--text-primary`, `--accent`, `--success`, `--warning`, `--critical`, `--border`, `--glass`, `--radius-*`.
- [ ] **Font stacks.** Inter (body), Outfit (headings), JetBrains Mono (data).
- [ ] **No inline styles.** All styling in `<style>` blocks.
- [ ] **Animations.** `fadeIn`, `pulse`, `dropPin`, `ov-score-pulse`, `ov-ack-pulse`, `ov-deploy-ready`, `ov-wave`, `wx-*` variants.

---

## 13. Gap Tracker (Mockup vs Implementation)

| # | Element | Mockup | Implementation | Status |
|---|---------|--------|----------------|--------|
| 1 | 3-column layout | ✅ | ✅ | ✅ Aligned |
| 2 | Rail stepper (5 steps) | ✅ | ✅ | ✅ Aligned |
| 3 | Form sections (What/Where/Who/When/Conditions) | ✅ | ✅ | ✅ Aligned |
| 4 | Activity radio grid | ✅ 2×3 | ✅ | ✅ Aligned |
| 5 | Location validation states | ✅ valid/invalid/validating | ✅ | ✅ Aligned |
| 6 | Crew avatar toggles | ✅ | ✅ | ✅ Aligned |
| 7 | Duration slider | ✅ | ✅ | ✅ Aligned |
| 8 | Forecast source radio | ✅ | ✅ | ✅ Aligned |
| 9 | Inspector preview (4 cards) | ✅ | ✅ | ✅ Aligned |
| 10 | Map preview with pin drop | ✅ | ✅ | ✅ Aligned |
| 11 | Trip Summary ring + rows | ✅ | ✅ | ✅ Aligned |
| 12 | Forecast Glance sparkline | ✅ | ✅ | ✅ Aligned |
| 13 | Est. Carry Weight bar | ✅ | ✅ | ✅ Aligned |
| 14 | AI Suggestion Modal | ✅ | ❌ Not implemented | 🔴 Gap |
| 15 | Presets row (6 presets) | ✅ | ✅ | ✅ Aligned |
| 16 | Deploy button state machine | ✅ 5 states | ✅ | ✅ Aligned |
| 17 | Gear checklist in inspector | ✅ | ✅ | ✅ Aligned |
| 18 | Journal in active trip | ✅ | ✅ | ✅ Aligned |
| 19 | Warning strip | ✅ | ✅ | ✅ Aligned |
| 20 | Trip state machine | ✅ pre-deploy/active/complete | ✅ | ✅ Aligned |

---

## 14. Known Gaps & Next Steps

### Gaps
1. **AI Suggestion Modal** — Mockup shows a 2×2 AI preset grid with "Generate Trip" button. Implementation has no AI modal.
2. **Quick presets in header** — Mockup shows collapsible presets row with 6 presets. Implementation may have fewer or different presets.

### Decisions Needed
1. **Should the AI Suggestion Modal be built?** Requires backend AI integration or preset-matching logic.
2. **Should presets be expanded?** Current implementation has basic presets; mockup shows 6 with detailed mappings.
