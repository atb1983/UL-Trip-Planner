# Accessibility Checklist — Trip Dialed

**Date:** August 3, 2026  
**Version:** 1.0  
**Target:** WCAG 2.2 AA

---

## 1. Current accessibility posture

### What's working

| Feature | Status | Evidence |
|---|---|---|
| `:focus-visible` ring on interactive elements | ✅ | Auth pages (`Login.html`, `ResetPassword.html`, `ForgotPassword.html`) have universal focus-visible rules |
| `aria-label` on icon-only controls | ✅ | Shell buttons (close, back, fullscreen), onboarding spotlight, gear panel |
| `aria-live` regions for async status | ✅ | Toast (`polite`), auth-bridge-copy (`polite`), onboarding banners (`polite`), logic-tuner overlay (`assertive`) |
| `role="button"`, `role="switch"` on custom controls | ✅ | Focus-visible rules cover custom roles; preset cards use `role="button"` |
| Skip-to-content link | ✅ | Auth pages have `.skip-link` |
| Landmark regions | ✅ | Shell uses `role="banner"` (topbar), `<header>`, `<nav>` (rail), `<main>` (canvas), `<aside>` (inspector), `<footer>` |
| `aria-expanded` / `aria-pressed` on toggle controls | ✅ | Logic tuner settings button, mockup panels show pattern |
| `aria-modal="true"` on dialogs | ✅ | Shared modal, profile edit mockup |
| Reduced-motion support | ✅ | `@media (prefers-reduced-motion: reduce)` in shell and animations CSS |
| Touch targets ≥ 44px in onboarding | ✅ | Onboarding spotlight buttons have `min-height: 44px` |
| `prefers-color-scheme` support | ✅ | Dark theme via `@media (prefers-color-scheme: dark)` |

### Gaps

| Gap | Severity | Notes |
|---|---|---|
| Shell chrome buttons < 44px | Medium | Close/back/fullscreen are 30px × 30px. See PR-R4.1, deferred to Phase C. |
| No `aria-current` on active rail tab | Medium | Rail tabs use visual highlight only |
| No screen-reader announcement on panel open/close | Medium | Inspector opens silently |
| Focus not restored after inspector close | Medium | Inspector closes but doesn't return focus to trigger element |
| No heading hierarchy in many panels | Low-Medium | Panels vary in heading structure |
| Color-only state indicators | Low | Some badge/stats elements rely on color alone |
| No explicit `role="tablist"` on rail | Low | Rail is a `<nav>`, not a tablist |
| 200% text zoom not tested | Low | Needs visual verification |

---

## 2. Keyboard test flows

### Critical flows that must be keyboard-completable

| Flow | Steps | Status |
|---|---|---|
| **Authentication** | Tab to email → type → Tab to password → type → Enter to submit | ✅ (native form controls) |
| **Shell navigation** | Tab to rail → arrow keys between tabs → Enter to select | ⚠️ Tab works; arrow keys not implemented |
| **Inspector open/close** | Enter on rail tab → panel opens → Escape closes | ✅ Escape key handler works |
| **Inspector fullscreen** | Click fullscreen button (Tab accessible) → Escape exits fullscreen → Escape closes | ✅ |
| **Panel forms** | Tab through fields → Enter to submit | ✅ (native form controls in most panels) |
| **Modal dialogs** | Focus trapped in modal → Tab cycles within → Escape closes | ✅ Shared modal has focus trap |
| **Destructive confirmations** | Tab to confirm button → Enter confirms → Escape cancels | ✅ Shared confirmation modal |
| **Gear closet search** | Tab to search → type → results update | ✅ |
| **Dashboard widgets** | Tab to widget actions → Enter toggles | ⚠️ Widget action menus need keyboard testing |

### Focus trap policy

- **Modal dialogs**: Focus must be trapped inside. Escape closes.
- **Inspector sheet**: Focus should be trapped when open on mobile. Escape closes.
- **Drawers/sub-panels**: LIFO precedence — Escape closes newest first.

---

## 3. Screen-reader smoke tests

### Landmarks

- [ ] `role="banner"` — topbar
- [ ] `<nav>` — rail navigation
- [ ] `<main>` — canvas
- [ ] `<aside>` — inspector panel
- [ ] `<footer>` — shell footer
- [ ] `role="dialog"` + `aria-modal` — shared modal

### Headings

- [ ] Each panel has a unique `<h1>` or `<h2>` equivalent
- [ ] No skipped heading levels (h1 → h3 without h2)

### Live regions

- [ ] Toast messages announce via `aria-live="polite"`
- [ ] Error states announce via `aria-live="assertive"` or `role="alert"`
- [ ] Loading states announce "Loading" via `aria-live="polite"`

### Stateful controls

- [ ] Toggle buttons use `aria-pressed`
- [ ] Expandable sections use `aria-expanded`
- [ ] Active navigation items use `aria-current="page"`
- [ ] Selected tabs use `aria-selected`

### Form labels

- [ ] All inputs have associated `<label>` or `aria-label`
- [ ] Error messages are linked via `aria-describedby`
- [ ] Required fields marked with `aria-required` or `required` attribute

---

## 4. Color and contrast

| Requirement | Status |
|---|---|
| Text contrast ≥ 4.5:1 (AA) for normal text | ⚠️ Not systematically audited |
| Text contrast ≥ 3:1 (AA) for large text | ⚠️ Not systematically audited |
| No color-only state communication | ⚠️ Some badges/stats use color alone |
| `prefers-color-scheme: dark` respected | ✅ |
| `prefers-contrast: more` support | ❌ Not implemented |

---

## 5. Motion and animation

| Requirement | Status |
|---|---|
| `prefers-reduced-motion: reduce` disables transitions | ✅ Shell inspector + animations CSS |
| No auto-playing video/audio | ✅ No media elements |
| No flashes > 3 per second | ✅ No strobing animations |
| Scroll animations are optional | ✅ No scroll-triggered animation |

---

## 6. Zoom and text resizing

| Requirement | Status |
|---|---|
| 200% text zoom without horizontal scroll | ⚠️ Not tested |
| Text resizes without loss of content | ⚠️ Not tested |
| No `user-scalable=no` in viewport meta | ⚠️ Needs verification |
| Minimum font size 16px for body text | ⚠️ Some UI uses 11-13px |

---

## 7. Exception process

Every accessibility exception must be:

1. **Documented** with the specific WCAG criterion
2. **Owned** by a named engineer
3. **Time-bound** with a review/expiry date
4. **Mitigated** with a documented workaround

Example:

```
Exception: Shell chrome buttons at 30px (WCAG 2.5.5 Target Size)
Owner: @shell
Expiry: PR-R4.1 Phase C
Mitigation: Buttons are adjacent to larger clickable regions;
            fullscreen button has text label increasing hit area.
```
