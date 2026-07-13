# Onboarding Integration Roadmap

This document outlines the milestones, accomplished integrations, and remaining roadmap tasks for aligning legacy dialog components with the premium Trailflow sidebar dashboard layout.

---

## 🗺️ Project Milestones & Progress Tracker

### Milestone 1: Core Layout & Wizard Navigation
- [x] Establish the premium full-screen sidebar structure in `src/new_onboarding/Onboarding_Home.html`.
- [x] Create step wizard panels for new trips:
  - [x] Step 1: Environment Selection (`Step_Environment.html`).
  - [x] Step 2: Trip Profile Settings (`Step_TripProfile.html`).
  - [x] Step 3: Dates & Duration Config (`Step_Duration.html`).
- [x] Link wizard navigation active states to the left sidebar navigation items.

### Milestone 2: Active Trip View Integration
- [x] Nest the active trip results container (`#result-view`) inside the dashboard main panel.
- [x] Hide the legacy header and stepper overlays when inside the sidebar layout.
- [x] Update the Navigation Controller (`NavigationController.html`) to dynamically swap active trip sub-navigation menus (`Briefing`, `Gear Checklist`, `Summary`, `Journal`, `Completed`).

### Milestone 3: Modal Redirection Interceptor
- [x] Design and mount inline step wrappers for all core overlay structures in `Onboarding_Home.html`.
- [x] Implement the `globalShowSharedModal` interceptor pattern in `Onboarding_Home.html` to capture overlays and render them directly inline.
- [x] Wire up navigation trigger helpers (`globalOpenPreferencesInline`, `globalOpenGearClosetInline`, `globalOpenSavedRoutesInline`) to replace legacy modals.

### Milestone 4: Scenario 1 (Inline Welcome Wizard)
- [x] Intercept `smc-onboarding-welcome` to render step-by-step configurations inline.
- [x] Add a boot navigation guard in `NavigationController.html` to prevent hydration calls from resetting step changes while first-run signup welcome is active.
- [x] Attach a capture listener to `'first-run-ok-btn'` to disable the guard on completion.

---

## 🛠️ Current Development Tasks & Future Backlog

### Milestone 5: Gear Closet UI Customizations (In Progress)
- [x] Add custom CSS styles to flatten, remove shadows, and style lists inside `.setup-step .shared-modal-card`.
- [ ] Refactor the edit item view inside `AllGearManager.html` to load inline rather than in a secondary sub-modal.
- [ ] Connect category filter pills to the active categories in the inventory manager.

### Milestone 6: Preferences Glassmorphic Styling
- [x] Create custom glassmorphic variables and hover lift borders (`translateY(-2px)`) for API Key cards in preferences.
- [x] Set cyan border highlights (`border-left: 4px solid #06b6d4`) for settings sections.
- [ ] Align notification control switches and segment buttons with the custom cyan active highlight scheme.

### Milestone 7: Crew Quick Editor & Adventure Team
- [ ] Intercept the Crew Quick Editor Modal (`smc-crew-editor`) to render inline.
- [ ] Tweak crew profiles to display base weight distributions as visually custom cards.

### Milestone 8: Map View routing enhancements
- [ ] Configure `Component_MapView.html` to load inline under Saved Routes without screen clipping.
- [ ] Align elevation profile charts and landmark list items with the dashboard grid column specifications.

---
