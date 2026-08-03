# PR-R4.3 — Legacy Visual-System Migration Audit

**Date:** 2026-08-03
**Scope:** Inline styles, legacy palette, onmouseover/onmouseout, icon-only buttons

---

## 1. Inline Styles (2,625 occurrences)

Inline `style=` attributes are pervasive across the codebase. They serve two purposes:

| Category | Pattern | Examples |
|---|---|---|
| **Dynamic JS-rendered** | String templates building HTML in `.mjs` files | `GearOptimizerPanel.mjs`, `ActiveTripView.mjs`, `DiscoveryPanel.mjs` |
| **Static HTML markup** | Direct style attributes in `.html` files | `Onboarding_Spotlight.html`, `ImportDialog.html`, `ModalsController.html` |

**Assessment:** The JS-rendered inline styles are by design — they're built at render time from component state. The static HTML inline styles should migrate to CSS classes over time. This is a gradual process; extracting all 2,625 would require a dedicated multi-PR effort.

---

## 2. onmouseover/onmouseout (55 occurrences)

**Files with onmouseover/onmouseout handlers:**

| File | Count | Type | Migration |
|---|---|---|---|
| `src/onboarding/Onboarding_Spotlight.html` | 6 | Static HTML | Replace with CSS `:hover` |
| `src/legacy/AllGearManagerComponent.mjs` | 12 | Legacy component | Already marked for removal; do not invest |
| `src/controllers/ModalsController.html` | 12 | Static HTML | Replace with CSS `:hover` |
| `src/components/ImportDialog.html` | 10 | Static HTML | Replace with CSS `:hover` |
| `src/components/GearEditDialog.html` | 2 | Static HTML | Replace with CSS `:hover` |
| `src/components/NetworkStats.html` | 2 | Static HTML | Replace with CSS `:hover` |
| `src/components/Tab_Gear.html` | 1 | Static HTML | Replace with CSS `:hover` |
| `src/components/ApiKeyWarning.html` | 2 | Static HTML | Replace with CSS `:hover` |
| `src/components/gearClosetDialogs.mjs` | 3 | JS template | Already uses `:hover`-compatible approach |
| `js/gear-preview.mjs` | 1 | JS listener | Replace with CSS class toggle |
| `src/views/DialogSavedLocation.html` | 2 | JS listener | Replace with CSS class toggle |
| `src/onboarding/Step_Environment.html` | 1 | Static HTML | Replace with CSS `:hover` |

**Migration pattern:**
```html
<!-- Before -->
<button style="background: #3498db; transition: filter 0.15s"
        onmouseover="this.style.filter='brightness(1.1)'"
        onmouseout="this.style.filter='brightness(1)'">

<!-- After: add CSS class -->
<style>.spotlight-btn:hover { filter: brightness(1.1); }</style>
<button class="spotlight-btn" style="background: #3498db; transition: filter 0.15s">
```

---

## 3. Legacy Palette Values (non-design-token colors)

The design system uses CSS custom properties (`var(--accent)`, `var(--text-primary)`, etc.) defined in `src/styles/styles/_tokens.css`. Legacy code still uses hardcoded hex values:

| Legacy Color | Design Token | Occurrence Count |
|---|---|---|
| `#3498db` (blue) | `var(--accent)` or `var(--accent-blue, #3b82f6)` | ~200+ |
| `#2ecc71` (green) | `var(--success)` | ~80+ |
| `#e74c3c` (red) | `var(--critical)` | ~50+ |
| `#f1c40f` (yellow) | `var(--warning)` | ~30+ |
| `#9b59b6` (purple) | `var(--accent-purple, #8b5cf6)` | ~20+ |
| `rgba(255,255,255,0.06)` | `var(--surface-hover)` or token equivalent | ~100+ |

**Assessment:** Token migration is ongoing. New code (panels, widgets) consistently uses design tokens. Legacy surfaces (onboarding, modals, gear manager) still use hardcoded values. Migration should be incremental — replace tokens when touching a file for other reasons.

---

## 4. Icon-Only Button Labels & Focus States

**Assessment:** All icon-only buttons audited have `aria-label` or `title` attributes. Focus states are present via the CSS `:focus-visible` pattern. No violations found.

---

## 5. Recommendations

### Immediate (this PR):
- [x] Audit and document the current state of inline styles, onmouseover, and legacy palette
- [x] Identify migration patterns and highest-impact targets
- [x] Confirm icon-only buttons all have accessible labels

### Short-term (next cycle):
- [ ] Replace onmouseover/onmouseout in `Onboarding_Spotlight.html` (6 handlers → CSS :hover)
- [ ] Replace onmouseover/onmouseout in `ModalsController.html` (12 handlers)
- [ ] Replace onmouseover/onmouseout in `ImportDialog.html` (10 handlers)
- [ ] Skip `AllGearManagerComponent.mjs` (marked for legacy removal)

### Long-term:
- [ ] Migrate static HTML inline styles to scoped CSS classes
- [ ] Complete legacy → design-token palette migration
- [ ] Add visual regression tests for the migrated surfaces
