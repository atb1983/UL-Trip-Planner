# Dialogs & Modals — Mockup Compliance Checklist

**Source of truth:** `proposal/dashboard_mockup.html` + `proposal/trip_designer_mockup.html` + `proposal/active_trip_workspace_mockup.html`
**Implementation:** `js/shared-modal/core.mjs` + `src/styles/Styles.html:2053-2546` + `src/views/index-shell.html:230-700`
**Last updated:** 2026-07-19

---

## 1. Modal Subsystem Architecture

- [ ] **Canonical: shared-modal subsystem.** All new modals MUST use `globalShowSharedModal()` from `js/shared-modal/core.mjs`.
- [ ] **Legacy: `#webapp-modal-overlay`.** Retained but frozen (Phase 89 retirement pending). Dashboard must NOT render it.
- [ ] **Mount point.** `topDoc.body` (iframe-cross-realm aware).
- [ ] **Z-index layering.** Base 100040 + stackIndex for stacked modals.
- [ ] **Close mechanisms.** X button (`data-action="close-modal"`), backdrop click (unless `noBackdropClose`), Escape (LIFO top-of-stack, gated by `data-no-close`), `globalCloseTopmostModal()`.

---

## 2. Shared-Modal Options (core.mjs)

| Option | Type | Purpose |
|--------|------|---------|
| `id` | string (required) | Unique modal identifier, e.g., `smc-import-progress` |
| `icon` | string | Emoji/icon shown in header |
| `title` | string | Header title text |
| `bodyHtml` | string | HTML content for modal body |
| `fullscreen` | boolean | Toggle fullscreen mode |
| `initialFullscreen` | boolean | Start in fullscreen |
| `noClose` | boolean | Hide X + lock backdrop + gate ESC |
| `noBackdropClose` | boolean | Disable backdrop click close |
| `panel` | boolean | In-flow panel chrome (no overlay) |
| `mountNode` | Element | Custom mount point |
| `tour` | object | Tour-step configuration |

---

## 3. Modal Sizes

| Size | Width | Height | Use Case |
|------|-------|--------|----------|
| Small | 480px | auto | Confirmations, alerts |
| Medium (default) | 760px | 90vh | Standard dialogs |
| Large | 90vw | 90vh | Complex forms, wizards |
| Fullscreen | 100vw | 100vh | Full-screen editors |

---

## 4. Real-Implementation Dialogs

### 4.1 Server Error Dialog (`smc-server-error`)

- [ ] **Trigger.** `globalShowErrorOverlay()` on RPC/comm failure.
- [ ] **Size.** Medium (600px body).
- [ ] **Close.** Buttons + ESC. **No backdrop close** (`noBackdropClose: true`).
- [ ] **Content.** Error message + dev stack trace (`.error-box`).
- [ ] **Actions.** Copy, Clear Cache, Reload, Report Bug.
- [ ] **Report Bug sub-dialog.** Forwards error context to bug reporter (`smc-report-bug`).

### 4.2 Import Progress Dialog (`smc-import-progress`)

- [ ] **Trigger.** `globalStartImportFlow()` (button / "Sync from Excel").
- [ ] **Size.** Large.
- [ ] **RPC polling.** `setInterval` → `API.rpc('getImportProgress')` polls every 600ms.
- [ ] **Content.** Progress bar + status message.
- [ ] **Close.** X appears at 100%; MutationObserver + `parentNode` cleanup.
- [ ] **Defense-in-depth.** `parentNode` check + MutationObserver on `data-open` attribute.

### 4.3 Gear Edit Dialog (`gear-edit-modal-overlay`)

- [ ] **Trigger.** Gear item edit/create.
- [ ] **Size.** Fullscreen (`fullscreen: true`).
- [ ] **3-step wizard.** Basics → Specs → Details.
- [ ] **Save indicator.** `data-smc-save-id` badge.
- [ ] **Close.** X / backdrop / ESC.

### 4.4 Gear Quick Edit Dialog (`gear-quick-edit-modal-overlay`)

- [ ] **Trigger.** Quick edit from gear list.
- [ ] **Size.** Medium (default 760px).
- [ ] **Content.** 5-field quick editor, weight-type segmented control.
- [ ] **Close.** X / backdrop / ESC.

### 4.5 Crew Quick Editor (`smc-crew-quick-editor`)

- [ ] **Trigger.** Crew panel add/edit.
- [ ] **Size.** Medium (id-scoped CSS override).
- [ ] **Close.** X / backdrop / ESC.

### 4.6 Saved Location Picker (`smc-saved-location-picker`)

- [ ] **Trigger.** Location input dropdown.
- [ ] **Size.** Medium (id-scoped `.smc-body` override).
- [ ] **Close.** X / backdrop / ESC.

### 4.7 Onboarding Panels (`smc-onboarding-welcome`, etc.)

- [ ] **Trigger.** Onboarding flow steps.
- [ ] **Type.** Inline-panel (intercepted into `*-inline-container`).
- [ ] **Close.** Programmatic.

### 4.8 Inspector Panels (`smc-panel-<panelId>`)

- [ ] **Trigger.** `globalShowPanel()` in InspectorSlot.
- [ ] **Type.** Inline panel (`panel: true`, `mountNode`).
- [ ] **Must NOT pair with `fullscreen`.**
- [ ] **Close.** `globalCloseSharedModal(id)`.

### 4.9 Chart Fullscreen Overlays

- [ ] **IDs.** `smc-sky-timeline-fullscreen`, `smc-trends-fullscreen`, `smc-graph-temperature/wind/rain-fullscreen`.
- [ ] **Size.** Fullscreen.
- [ ] **Trigger.** `mountFullscreenChart()` from EnvironmentView.
- [ ] **Close.** X / backdrop / ESC.

### 4.10 System Menu (`smc-system-menu`)

- [ ] **Trigger.** Settings/gear icon.
- [ ] **Size.** Medium.
- [ ] **Content.** Template-clone body.
- [ ] **Close.** X / backdrop / ESC.

### 4.11 Account Dialogs

- [ ] **IDs.** `smc-account-delete`, `smc-password`, `smc-feedback`.
- [ ] **Trigger.** Profile panel actions.
- [ ] **Close.** X / backdrop / ESC.

### 4.12 Calendar Auth (`smc-calendar-auth`)

- [ ] **Trigger.** Calendar integration setup.
- [ ] **Close.** X / backdrop / ESC.

### 4.13 Network Stats (`smc-network-stats`)

- [ ] **Trigger.** Network status badge click.
- [ ] **Close.** X / backdrop / ESC.

### 4.14 Sponsor Detail (`smc-sponsor-detail`)

- [ ] **Trigger.** Sponsor widget click.
- [ ] **Close.** X / backdrop / ESC.

### 4.15 ~~Logic Tuner (`smc-logic-tuner`)~~ — retired

Removed 2026-08-17 (legacy "Tune Gear Suggestion"; `logicTunerModal.html` deleted). Swap flows use **one shared Gear Picker drawer** — `src/components/GearSwapDialog.mjs` (`window.GearSwapDialog`, shell + css) — shown by both the Gear Pack's row swap and the Gear Optimizer's Swap action (always-modal `gp-swap-overlay gp-swap-overlay--modal`).

### 4.16 Lifetime Stats (`smc-lifetime-stats`)

- [ ] **Trigger.** Stats widget click.
- [ ] **Close.** X / backdrop / ESC.

### 4.17 Mission Deployed/Window Config (`smc-mission-deployed`, `smc-mission-window-config`)

- [ ] **Trigger.** Active trip configuration.
- [ ] **Close.** X / backdrop / ESC.

### 4.18 Packed Gear Overview (`smc-packed-gear-overlay`)

- [ ] **Trigger.** Gear checklist "view packed" action.
- [ ] **Close.** X / backdrop / ESC.

### 4.19 Title Editor (`smc-title-editor`)

- [ ] **Trigger.** Trip title edit.
- [ ] **Close.** X / backdrop / ESC.

### 4.20 Developer Tools (`smc-developer-tools`)

- [ ] **Trigger.** Dev mode.
- [ ] **Close.** X / backdrop / ESC.

### 4.21 Gear Loadout (`smc-gear-loadout`)

- [ ] **Trigger.** Loadout management.
- [ ] **Close.** X / backdrop / ESC.

### 4.22 Location Quick Editor (`smc-location-quick-editor`)

- [ ] **Trigger.** Location input quick edit.
- [ ] **Close.** X / backdrop / ESC.

### 4.23 Solo/Team Quick Editor (`smc-solo/team-quick-editor`)

- [ ] **Trigger.** Crew size change.
- [ ] **Close.** X / backdrop / ESC.

---

## 5. Mockup Dialogs (Design Reference, Not Built)

### 5.1 AI Suggestion Modal (Trip Designer)

- [ ] **ID.** `#ai-suggestion-modal`.
- [ ] **Overlay.** Fixed full viewport, z-index 9000, dark backdrop with blur.
- [ ] **Card.** 480px max-width, rounded, glass background.
- [ ] **Close.** × button + backdrop click.
- [ ] **Header.** 🪄 "What kind of trip are you in the mood for?"
- [ ] **Options grid.** 2×2: Relaxing weekend, Challenging peak, Great views, Multi-day trek.
- [ ] **Footer.** "Generate Trip" button — disabled until option selected.

### 5.2 Gear Optimizer Rule Dialog (Dashboard)

- [ ] **ID.** `#go-rule`.
- [ ] **Content.** Rule editor with conditions grid, layer recommendations, swap targets.
- [ ] **Actions.** Edit, Duplicate, Disable, Delete, Cancel, Save.

### 5.3 Gear Add/Edit Dialog (Dashboard)

- [ ] **ID.** `#gc-dialog`.
- [ ] **3-step wizard.** Basics → Specs → Details.
- [ ] **Content.** Item name, brand, category, weight, weight type, quantity, temperature, activity, tags, notes.
- [ ] **Actions.** Delete, Close, Edit item.

---

## 6. Dialog Chrome Standards

- [ ] **Overlay.** `position: fixed; inset: 0;` with semi-transparent backdrop.
- [ ] **Card.** Centered, max-width per size tier, border-radius 12-18px, glass background, shadow.
- [ ] **Header.** Icon + title + close button (X). Sticky top.
- [ ] **Body.** Scrollable if content exceeds viewport.
- [ ] **Footer.** Action buttons (primary + secondary). Sticky bottom.
- [ ] **Focus trap.** Focus cycles within modal when open.
- [ ] **Escape closes.** Unless `noClose` or `noBackdropClose`.
- [ ] **Backdrop click closes.** Unless `noBackdropClose`.
- [ ] **Stack depth.** At depth ≥2, show back button + "N/M" badge.

---

## 7. Accessibility

- [ ] **`role="dialog"`** on all modals.
- [ ] **`aria-modal="true"`** on modal containers.
- [ ] **`aria-labelledby`** pointing to modal title.
- [ ] **Focus management.** Focus moves to first focusable element on open. Returns to trigger on close.
- [ ] **Escape handling.** LIFO (last-in-first-out) for stacked modals.
- [ ] **Screen reader announcements.** Dynamic content updates use `aria-live`.

---

## 8. Gap Tracker (Mockup vs Implementation)

| # | Element | Mockup | Implementation | Status |
|---|---------|--------|----------------|--------|
| 1 | Shared-modal subsystem | ✅ | ✅ | ✅ Aligned |
| 2 | Modal sizes (S/M/L/FS) | ✅ | ✅ | ✅ Aligned |
| 3 | Close mechanisms | ✅ | ✅ | ✅ Aligned |
| 4 | Focus trap | ✅ | ✅ | ✅ Aligned |
| 5 | Stack depth indicator | ✅ | ✅ | ✅ Aligned |
| 6 | Server error dialog | ✅ | ✅ | ✅ Aligned |
| 7 | Import progress dialog | ✅ | ✅ | ✅ Aligned |
| 8 | Gear edit dialog | ✅ | ✅ | ✅ Aligned |
| 9 | Gear quick edit dialog | ✅ | ✅ | ✅ Aligned |
| 10 | Crew quick editor | ✅ | ✅ | ✅ Aligned |
| 11 | Saved location picker | ✅ | ✅ | ✅ Aligned |
| 12 | Onboarding panels | ✅ | ✅ | ✅ Aligned |
| 13 | Inspector panels | ✅ | ✅ | ✅ Aligned |
| 14 | Chart fullscreen overlays | ✅ | ✅ | ✅ Aligned |
| 15 | System menu | ✅ | ✅ | ✅ Aligned |
| 16 | Account dialogs | ✅ | ✅ | ✅ Aligned |
| 17 | Calendar auth | ✅ | ✅ | ✅ Aligned |
| 18 | Network stats | ✅ | ✅ | ✅ Aligned |
| 19 | Sponsor detail | ✅ | ✅ | ✅ Aligned |
| 20 | Logic tuner | ✅ | ✅ | ✅ Aligned |
| 21 | Lifetime stats | ✅ | ✅ | ✅ Aligned |
| 22 | Mission config | ✅ | ✅ | ✅ Aligned |
| 23 | Packed gear overview | ✅ | ✅ | ✅ Aligned |
| 24 | Title editor | ✅ | ✅ | ✅ Aligned |
| 25 | Developer tools | ✅ | ✅ | ✅ Aligned |
| 26 | Gear loadout | ✅ | ✅ | ✅ Aligned |
| 27 | Location quick editor | ✅ | ✅ | ✅ Aligned |
| 28 | Solo/team quick editor | ✅ | ✅ | ✅ Aligned |
| 29 | AI Suggestion Modal | ✅ | ❌ Not implemented | 🔴 Gap |
| 30 | Gear optimizer rule dialog | ✅ | ✅ | ✅ Aligned |
| 31 | Gear add/edit dialog | ✅ | ✅ | ✅ Aligned |

---

## 9. Known Gaps & Next Steps

### Gaps
1. **AI Suggestion Modal** — Mockup shows a 2×2 AI preset grid with "Generate Trip" button. Implementation has no AI modal.
2. **Empty/loading states for dialogs** — Not defined in mockup.

### Decisions Needed
1. **Should the AI Suggestion Modal be built?** Requires backend AI integration or preset-matching logic.
2. **Should loading skeletons be added to dialogs?** Improves perceived performance for RPC-driven dialogs.
