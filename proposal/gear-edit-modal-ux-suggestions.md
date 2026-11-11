# Gear edit/create modal — UX density & interaction suggestions

**Scope:** Review of the current gear create/edit dialog markup (`#gear-edit-modal-overlay` / `.edit-modal-card`) shared in discussion.  
**Goal:** Reduce perceived busyness while preserving power (category/subcategory, weight, backpack specs, temp/activity suitability, tags, notes).  
**Status:** Proposal only — no implementation changes made.

## Current pain points

1. **Too many always-visible choice surfaces**  
   Primary categories (8), subcategories (8), Counts As (3), Best For Temp (9), Best For Activity (5), tag suggestions, and multiple chip/popover triggers compete for attention before the core task is complete.

2. **Weak hierarchy**  
   “Optional Specs” is open and dense (temp, activity, tags, notes). The primary path (identify → classify → weigh) is not clearly dominant.

3. **Category model exposed twice**  
   Full primary and subcategory rows render at once even though only one main + one subcategory is valid, consuming space with options that become irrelevant after selection.

4. **Multi-select affordance is ambiguous**  
   Temp and activity use pill grids with multi-select semantics and an exclusive `Any` reset, but read similarly to single-select controls; state/intent can be unclear.

5. **Fragmented rhythm**  
   Many micro-sections and control styles (avatar/name/autofill, pill rows, spec row, segmented control, backpack specs, drawer) increase cognitive load.

6. **“Best for…” density**  
   9 temperature ranges + `Any` and 5 activities are reasonable in isolation, but heavy when fully expanded for a field that is often `Any` or 1–2 selections.

## Recommended direction: summary chips + focused pickers

Keep common-case inputs fast (name, category, weight) and move dense choice sets behind **popover/sheet pickers**. Show the current value as compact **summary chips** in the form so state is visible without rendering every option.

### 1. Overall structure

| Area | Content | Visibility |
| --- | --- | --- |
| **Essentials** | Photo/name, Auto-Fill, Category/Subcategory summary, Weight, Brand, Product link | Always |
| **Classification** | Counts As (hide for backpack-classified items as today), Backpack specs (conditional) | Always when relevant |
| **Usage & details** | Best for temp, Best for activity, Tags, Notes | Progressive (collapsed by default or summarized) |
| **Footer** | Cancel / primary save action | Always (consider sticky on scroll) |

This emphasizes: identify item → categorize/weigh → optional suitability metadata.

### 2. Category & subcategory (popover picker)

**Replace** the two always-expanded pill rows with two summary controls in one row:

- `Category` button/chip: selected value (e.g. `🧥 Clothing`) + chevron.
- `Subcategory` button/chip: selected value (e.g. `🧣 Accessories`) or `Choose subcategory`.

**Interaction**
- **Category (single-select):** tap opens a picker (popover on desktop, bottom sheet on narrow/mobile) listing primary categories with icon + label. Selection sets category, updates/clears subcategory context as needed, then closes (or moves focus to subcategory).
- **Subcategory (single-select):** tap opens a picker filtered to the selected category (disabled with hint until category chosen).
- Keep the “one main + one sub” constraint explicit in summaries.

**Benefits:** removes irrelevant subcategories from view, scales with more categories, reduces vertical space, and aligns with existing chip→popover patterns (weight/photo/link).

**Accessibility:** trigger with `aria-haspopup="dialog"` (or `listbox` pattern as implemented), focus trap in picker, Esc to close, focus return to trigger, selection announced.

### 3. Best for temp (multi-select picker)

**Summary control:** label `Best for temp` + chip showing `🌡️ Any temp` (default), a short list (e.g. `❄️ 2–5°C, 🥶 5–8°C`), or `N selected`.

**Picker behavior**
- Multi-select options in logical order (`<0°C` → `>18°C`) plus `Any temp`.
- **Selection rules (explicit):**
  - `Any temp` is an **exclusive reset**: selecting it clears specific ranges (visually separate it, e.g. top/bottom with divider).
  - Selecting any specific range **auto-deselects `Any`**.
  - Deselecting all specific ranges falls back to `Any` (or prevents empty state) per product rule.
- Footer: `Clear` (→ Any) and `Done` (primary). Show live summary/count in picker header.
- Optional: grouped presets (e.g. Cold/Mild/Warm) only if they map cleanly to domain ranges.

**Why:** keeps 9 options + exclusive-any logic understandable in a focused surface with confirmation, instead of a permanent wall of toggles.

### 4. Best for activity (multi-select picker)

Same pattern, simpler set (5 options):
- Summary: `🌟 Any activity` or selected activities.
- Picker: multi-select with `Any activity` as exclusive reset; compact checklist/toggle chips inside picker.
- Consistent `Clear`/`Done` behavior with temp picker.

### 5. Elements to keep (with de-emphasis)

- **Counts As:** segmented control is appropriate (3 mutually exclusive, high impact); keep visible in classification.
- **Existing chip+popover fields:** weight, capacity, comfort weight, photo, product link already follow the right pattern — reuse it for consistency.
- **Tags:** keep input + selected bubbles visible; make suggestions collapsible or secondary.
- **Notes:** remain in Usage & details.

### 6. Hierarchy & layout refinements

- **Consistent spec rhythm:** align Weight / Brand / Link and Category/Subcategory summaries in a shared grid with consistent labels.
- **Clear sections:** subtle subheads/separators for `Basics`, `Classification`, `Usage & details (optional)`.
- **Neutral summaries in form:** reserve stronger color/tint emphasis for active selections inside pickers.
- **Optional drawer:** default **collapsed** as “Usage & details (optional)” and show a summary line when collapsed (e.g. `🌡️ Any temp · 🌟 Any activity · 2 tags`) that updates with state.
- **Backpack specs:** show only when relevant (current behavior) with concise hint text.

### 7. Multi-select picker spec (cross-cutting)

- **Header:** field name + selection count/summary.
- **Body:** checkbox rows or toggle chips with clear checked state (`aria-pressed` or checkbox semantics) and visible focus.
- **Exclusive option:** `Any` rendered distinctly with helper text (e.g. “Choosing a specific option clears Any”).
- **Actions:** `Clear` and `Done`; prefer apply-on-Done for multi-select (or be consistent if live-apply).
- **Behavior:** focus trap, Esc closes, keyboard toggling, scroll contained within picker; return focus to trigger.

### 8. Tradeoffs

- **Pro:** much lower baseline density, clearer primary flow, explicit multi-select/exclusive behavior, scalable taxonomy, consistent interaction model.
- **Con:** one extra tap to edit temp/activity/category vs fully expanded pills. Acceptable for most cases given defaults (`Any`, common selections); consider an “Expand” affordance only if power-user editing frequency proves it necessary.

## Summary

Move category/subcategory and “Best for temp/activity” from always-expanded pill walls to **summary chips that open focused pickers** (single-select for taxonomy, multi-select with explicit `Any` exclusivity for suitability). Keep essentials and high-impact controls visible, collapse and summarize optional details, and reuse the dialog’s existing chip+popover interaction model for consistency. This should make the create/edit flow feel substantially calmer without losing capability.
