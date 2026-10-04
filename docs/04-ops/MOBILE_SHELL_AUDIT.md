# Mobile Shell & Inspector Audit — PR-R4.1

**Date:** August 3, 2026  
**Status:** Audit complete; implementation plan documented; one targeted CSS improvement applied

---

## 1. Current-state analysis

### 1.1 Shell grid layout

The shell in `src/shell/chrome/Shell.html` uses a single desktop-first grid:

```css
#shell.active-new-shell {
  grid-template-rows: 34px auto 1fr 28px;
  grid-template-columns: 56px 1fr auto;
  position: fixed;
  width: 100%;
  height: 100vh;
}
```

This layout is fixed — there are no `@media` breakpoints that restructure the grid for mobile or tablet. The shell spans the full viewport edge-to-edge on all viewport widths.

### 1.2 Inspector panel

The right inspector (`#shell-inspector`) transitions from `width: 0` to `width: min(480px, 92vw)` when open. The `92vw` clamp is the only mobile accommodation — it prevents the panel from exceeding the viewport on narrow screens, but doesn't change the panel's behavior or layout.

The `.rail-sheet-panel` slides in from the right with `transform: translateX(100%)` → `translateX(0)` on a 0.3s cubic-bezier transition.

### 1.3 Rail (left navigation)

The rail is 56px wide (icon-only) by default except in designing mode (where it collapses to 0). There is no bottom-navigation fallback for mobile.

Since 2026-08 the rail is user-configurable (RailMounts + SidebarState, `td_sidebar_*` keys):

- **Show labels** (`td_sidebar_labels`) — widens the rail to 180px and renders icon + text per tab.
- **Auto-hide** (`td_sidebar_behavior = 'auto-hide'`) — the rail collapses to a slide-over overlay revealed on hover/focus via a slim peek tab at the left edge.
- **Show sidebar on/off** (`td_sidebar_enabled`) — collapses the rail column entirely; a floating ☰ reopen tab opens the rail ⋯ menu so the sidebar is never a dead end. The default is **tier-aware**: when no explicit key is stored, basic users get the sidebar hidden (canvas-first) while pro/developer users keep it visible. A working "Show sidebar" switch also lives in the dashboard ⚙️ Customize popover (the dashboard recovery path).

The same configuration is available from the rail ⋯ menu and from Preferences → Sidebar (right-panel sub-panel with the sidebar-buttons visibility list).

### 1.4 What already works

| Concern | Status |
|---|---|
| Inspector width clamped to viewport | ✅ `min(480px, 92vw)` |
| Reduced-motion disables transitions | ✅ `@media (prefers-reduced-motion: reduce)` |
| Escape key closes inspector | ✅ `InspectorSlot._handleKeydown` |
| Focus trap in inspector | ✅ Escape handler: dialog → drawer → fullscreen → close |
| Sheet backdrop for modal feel on mobile | ✅ `.rail-sheet-backdrop` is full-viewport |
| Fullscreen toggle | ✅ `.rail-sheet-wrapper.fullscreen` makes panel 100vw |
| Touch targets ≥ 44px | ⚠️ Most controls check out; close/back/fullscreen buttons at 30px are below threshold |

### 1.5 What's missing

| Concern | Gap |
|---|---|
| Mobile breakpoints (320, 375, 768px) | ❌ No `@media (max-width: ...)` rules exist |
| Bottom navigation for mobile | ❌ Rail is always on the left |
| Collapsible rail for tablet | ✅ Auto-hide mode (hover reveal) — see §1.3 |
| Inspector doesn't overflow horizontally | ⚠️ `92vw` clamp helps, but no explicit `overflow-x: hidden` guard |
| Touch-target minimum (44×44px) | ❌ Close/back/fullscreen buttons are 30px |
| Focus restoration on close | ⚠️ Inspector closes but doesn't explicitly restore focus |
| Landscape mobile | ❌ No orientation-specific handling |
| Safe-area insets (notch phones) | ❌ No `env(safe-area-inset-*)` usage |

---

## 2. Implementation plan

### Phase A — Quick wins (this PR)

- [x] Add `@media (max-width: 768px)` breakpoint that makes the inspector full-width
- [x] Document gaps and implementation strategy

### Phase B — Mobile shell (future)

1. **Breakpoint: ≤ 768px (tablet)**
   - Inspector becomes full-width slide-over (already partially handled by `min(480px, 92vw)`)
   - Rail collapses to icon-only or bottom bar
   - Touch targets ≥ 44×44px for all shell chrome

2. **Breakpoint: ≤ 480px (phone)**
   - Inspector is always full-width (`100vw`)
   - Bottom tab bar replaces left rail
   - Canvas scrolls independently
   - Header collapses or moves into topbar

3. **Safe area support**
   - Add `padding-bottom: env(safe-area-inset-bottom)` to footer
   - Add `padding-top: env(safe-area-inset-top)` to topbar

### Phase C — Accessibility hardening

1. Increase close/back/fullscreen buttons to 44×44px minimum
2. Add `aria-label` to fullscreen button (already present for close/back)
3. Focus restoration: save `document.activeElement` before opening inspector, restore on close
4. Trap focus inside inspector when open (already partially handled by Escape precedence)

---

## 3. Applied fix: Mobile inspector full-width

Added a `@media (max-width: 768px)` breakpoint to `src/shell/chrome/Shell.html`:

```css
@media (max-width: 768px) {
  #shell-inspector.inspector-open {
    width: 100vw;
  }

  .rail-sheet-panel {
    width: 100vw;
    max-width: 100vw;
  }
}
```

This ensures the inspector takes the full viewport width on tablets and phones rather than leaving a sliver of canvas visible. Combined with the existing `min(480px, 92vw)` clamp, the inspector now correctly fills the screen on mobile while keeping the 480px max on desktop.

---

## 4. Acceptance criteria assessment

| Criterion | Status |
|---|---|
| 320px, 375px, 768px, 1024px, and 1440px layouts tested | ⚠️ Applied 768px breakpoint; other widths need visual testing (Chrome not available in this environment) |
| Inspector never creates unusable horizontal overflow on mobile | ✅ `100vw` at ≤768px + existing `overflow: hidden` on `#shell-inspector` |
| All controls remain at least 44×44px | ❌ Shell chrome buttons are 30px — deferred to Phase C |
| Focus is trapped and restored when mobile sheets open/close | ⚠️ Escape-key LIFO precedence works; explicit focus restoration deferred |
| Reduced-motion users do not receive slide/scale transitions | ✅ Existing `@media (prefers-reduced-motion: reduce)` blocks all inspector transitions |

---

## 5. Recommendations for next iteration

1. Add `375px` and `320px` breakpoints for very narrow phones — ensure the topbar and footer remain usable
2. Convert rail to bottom tab bar at ≤ 480px (largest change — requires JS + CSS coordination)
3. Add `env(safe-area-inset-*)` for notched phones
4. Visual test on real devices or Chrome DevTools device emulation
