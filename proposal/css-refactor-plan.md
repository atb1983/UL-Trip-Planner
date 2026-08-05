# CSS Architecture Refactor Plan

> **Status**: Proposed · **Priority**: Medium · **Effort**: Large
> **Dependencies**: PostCSS + autoprefixer live in `postcss.config.mjs` (already deployed)

---

## Part 1: Split `Styles.html` into Focused Partials

### Current State

`src/styles/Styles.html` is a **~3500+ line single file** containing:
- `@font-face` declarations
- `:root` CSS custom properties
- Body/base typography rules
- Tooltip system (~4 variants)
- Advice cards & briefing grid
- Gear manager (checklist, editor, rows)
- Settings UI (categories, search, rows)
- Toast notifications
- Skeleton loaders
- Weather & daylight UI
- Segmented controls / tabs
- Progress stepper
- Animations & keyframes
- Mission score badges
- And more…

### Target Structure

```
src/styles/
  Styles.html              ← Entry: imports all partials (kept for build compat)
  styles/
    _fonts.css             ← @font-face declarations (Inter, Outfit)
    _tokens.css            ← :root custom properties (--bg, --accent, --radius-*, etc.)
    _base.css              ← body{}, *, box-sizing, base typography
    _layout.css            ← grids, flex utilities, stepper, segmented-control
    _cards.css             ← advice-card, briefing-card, status-banner, weather-card
    _tooltips.css          ← .custom-tooltip, .score-tooltip, .floating-tooltip, .has-tooltip
    _buttons.css           ← .header-btn, .tab-btn, .category-nav-btn
    _forms.css             ← settings-row, embedded-search, inputs, selects
    _gear.css              ← .gear-row, .gear-item-packable, .strike-label, .weight-*
    _animations.css        ← All @keyframes (shimmer, pulse-red, difficulty-blink, etc.)
    _toast.css             ← .toast-notification and variants
    _skeleton.css          ← .skeleton-block and variants
    _settings.css          ← .embedded-settings, .settings-category-block, .settings-row
    _weather.css           ← .daylight-bar, .weather-summary-snapshot
    _briefing.css          ← .briefing-sections-grid, .advice-*
    _confetti.css          ← #confetti-container, .confetti-piece
    _responsiveness.css    ← @media queries, responsive overrides
```

### Migration Strategy

1. **Create `src/styles/styles/` directory** and move each CSS section into its own file
2. **`Styles.html` becomes an entry point** using CSS `@import` statements:
   ```css
   @import './styles/_fonts.css';
   @import './styles/_tokens.css';
   @import './styles/_base.css';
   @import './styles/_layout.css';
   /* …etc… */
   ```
3. **Scope each partial** by adding the section header comment from the original
4. **Remove dead/commented-out CSS** during migration (e.g., the old `.todo-item.missing-gear` block)
5. **Run `npm test`** and verify no visual regression

### Risks & Mitigations

| Risk | Mitigation |
|------|-----------|
| CSS `@import` creates extra network requests | This is dev only — the build pipeline inlines everything into the emitted HTML |
| Order of imports matters for cascade | Maintain the same order as the original file |
| Some selectors may rely on specific ordering | Post-migration audit: `node scripts/audit-mockup-parity.mjs --all` |

---

## Part 2: Theme Token Consolidation

### Current State

There are TWO `:root` blocks with CSS custom properties:

| Source | Location | Token Count | Auto-generated? | Purpose |
|--------|----------|-------------|-----------------|---------|
| `Styles.html` | `src/styles/Styles.html` | ~28 tokens | ❌ Manual | App layout tokens (--bg, --accent, --radius-*, --shadow-*, --text-primary, etc.) |
| `theme.css` | `proposal/styles/theme.css` | ~95 tokens | ✅ Generated from `src/utils/Theme.mjs` | Design system palette (--palette-*, --semantic-*, --alpha-*, --gear-*, --atmosphere-*, --viz-*) |

**These are NOT duplicates** — they serve different purposes and coexist via the cascade. Both `:root` blocks are loaded on every page (theme.css via `<link>` in HTML, Styles.html via its inline `<style>` block).

### Findings

- `--text-primary`, `--text-secondary`, `--border`, `--accent` are **used in both** JS template strings AND CSS rules, so they cannot simply be removed
- The `theme.css` tokens (`--palette-*`, `--semantic-*`) are **rarely used directly** in CSS selectors — they exist as design system ingredients for potential future reference
- The HTML build pipeline injects `<link rel="stylesheet" href="styles/theme.css">` before Styles.html loads, so both sets are available at runtime

### Recommended Action

**Short-term** (safe, low effort):
1. Keep both `:root` blocks as-is — they work correctly together
2. Add a doc comment in Styles.html clarifying the division of responsibility
3. Update the `PHASE_46_CRITICAL_CSS_CANONICAL_SOURCE` comment to reference theme.css

**Medium-term** (after partials split is done):
1. Move the Styles.html `:root` tokens into `src/utils/Theme.mjs` as a new section:
   ```js
   const APP = {
     BG: '#0b0f19',
     CARD: '#111a2e',
     ACCENT: '#06b6d4',
     // ... all other app tokens
     RADIUS_SM: '8px',
     RADIUS_MD: '12px',
     RADIUS_LG: '16px',
     RADIUS_XL: '20px',
   };
   ```
2. Update `scripts/build-theme-css.mjs` to emit an `--app-*` prefix section
3. Remove the `:root` block from Styles.html
4. Update downstream CSS references to use `--app-bg`, `--app-accent`, etc. (or keep the old names as aliases)

### Why Not a Single Source Now

The Styles.html `:root` tokens use **different naming conventions** (`--bg`, `--card`, `--accent`, `--radius`) than theme.css (`--palette-*`, `--semantic-*`). These tokens are referenced **thousands of times** across the codebase (in CSS selectors, JS template strings, inline styles). A rename would be a massive search-replace with high regression risk. The migration is better done incrementally alongside the partials split.

---

## Part 3: Inline Style Migration Path

### Current State

**2,867 inline `style="..."` declarations** across 68+ files in `src/`.

### Top Offenders

| File | Inline Styles | Priority |
|------|---------------|----------|
| `SituationReportView.mjs` | 292 | ⭐ High |
| `GearLogicManagerComponent.mjs` | 190 | ⭐ High |
| `PreferencesPanel.html` | 156 | ⭐ High |
| `JournalView.html` | 135 | ⭐ High |
| `ModalsController.html` | 132 | ⭐ High |
| `Step_Environment.html` | 108 | ⭐ High |
| `GearEditDialog.html` | 97 | Medium |
| `UiRenderers.html` | 71 | Medium |
| `DialogSavedLocation.html` | 69 | Medium |
| `Onboarding_Home.html` | 69 | Medium |

### Strategy

**Phase 1** — Extract repeated inline style patterns into CSS classes:
- Search for patterns like `style="display:flex;gap:Xpx;align-items:center"` → `.flex-row`, `.flex-center`, `.flex-gap-sm`
- Search for `style="color:var(--text-secondary)"` → `.text-secondary`
- Search for `style="font-size:XXpx;font-weight:XXX"` → `.text-xs`, `.text-sm`, `.text-bold`, etc.

**Phase 2** — Move panel `.mjs` inline styles to scoped `<style>` blocks (already partially done in FavouritesPanel.mjs pattern)

**Phase 3** — Convert remaining unique inline styles in `.mjs` files to CSS classes + dynamic class toggling

**Minimum viable first step**: Extract the 10 most common inline style patterns into utility classes.

---

## Part 4: `!important` Cleanup

### Current State

**2,631 `!important` declarations** across 68 files.

### Most Common Use Cases

1. `.floating-tooltip` — forced visibility/opacity for JS-controlled tooltip system
2. `.active-mission-bg .has-tooltip .custom-tooltip` — hiding inline tooltips in mission cards
3. `.briefing-green/yellow/red` — dynamic class overrides for advice severity
4. `.gear-item-packable:hover` — hover state enforcement
5. `.status-banner[data-status="packed"]` — dynamic status overrides

### Strategy

**Clean up obvious cases** first — those where `!important` is used to override an equally-specific selector (a specificity battle). For true JS-controlled overrides (like `.floating-tooltip`), `!important` is acceptable.

**Target for this pass**: Reduce from 2,631 to under 2,000 by fixing specificity at the source rather than overriding it.

---

## Timeline Estimate

| Task | Effort | Who |
|------|--------|-----|
| 1. Split Styles.html into partials | 2-3 hours | Any dev |
| 2. Consolidate theme tokens (medium-term) | 1-2 hours | Theme owner |
| 3. Extract top 10 inline style patterns | 30 mins | Any dev |
| 4. Clean up 50% of `!important` | 1 hour | Any dev |
| 5. Audit + verify (mockup parity) | 30 mins | Reviewer |

---

## Appendix: Current Token Inventory

### Styles.html `:root` tokens (28 tokens)
```
--bg, --card, --accent, --accent-blue, --accent-purple, --accent-green,
--text, --border, --sun, --sky-extract, --success, --critical,
--bg-dark, --bg-mid, --bg-card,
--text-primary, --text-secondary, --text-tertiary,
--warning, --border-mockup, --border-strong,
--glass, --glass-strong,
--radius-sm, --radius, --radius-lg, --radius-xl,
--shadow-card, --shadow-hover
```

### theme.css `:root` tokens (95+ tokens)
```
--palette-* (24)  — base colors
--semantic-* (15) — functional mappings
--alpha-* (7)     — translucency tiers
--gear-*-color/alpha/label (36) — per-category styling
--atmosphere-* (4) — time-of-day
--viz-temp/rain/wind-* (9) — graph visualizations
```
