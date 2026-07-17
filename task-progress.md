# PR Selection & Implementation Plan

Based on analysis of `proposal/implementation_roadmap.md` and current codebase state:

## Chosen PR: **P5.1 — Preferences Panel + Inspector Slot finalization**

### Why this PR:
- All P1–P4 views shipped ✅
- All P6 DI work shipped ✅
- P7.4 (userPreferencesStore.js) landed ✅
- `src/panels/` directory does NOT exist yet — this opens the P5 phase
- InspectorSlot.mjs already exists but needs finalization for panel mounting

### Implementation checklist:
- [ ] Read current InspectorSlot.mjs and understand its API
- [ ] Read userPreferencesStore.js (P7.4 output)
- [ ] Read Component_Preferences.html to understand what needs extracting
- [ ] Read index-shell.html for wiring points
- [ ] Read registry.mjs to understand the registration pattern
- [ ] Create `src/panels/preferences/` directory
- [ ] Implement Preferences panel (Preferences.html + Preferences.mjs) as mountable panel
- [ ] Finalize InspectorSlot.mjs for panel mounting support
- [ ] Wire into index-shell.html
- [ ] Create Preferences panel tests (Preferences.tests.js)
- [ ] Run test suite to verify no regressions
- [ ] Run `npm run build` to verify build pipeline