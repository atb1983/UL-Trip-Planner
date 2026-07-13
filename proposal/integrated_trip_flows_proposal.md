# Trailflow Integrated Trip Lifecycle Flow

Here is the proposed mockup presentation showing how the multi-day trip lifecycle states (Setup, Packing, and Active Tracker) integrate seamlessly within the new **TRAILFLOW** sidebar layout.

## 1. State: Packing & Gear Audit
When the user has configured the trip and is picking/checking off gear, the dashboard adapts to show the Packing Checklist.

![Packing State Mockup](/Users/alex/.gemini/antigravity-ide/brain/fc6b1cab-a6f9-4ba4-9e43-f96983c5e8bb/packing_state_mockup_1783928343327.png)

---

## 2. State: Active Tracker
Once the trip is started, the app transitions into tracking mode. The interface displays live route telemetry, map tracking, and condition alerts.

![Active Tracker Mockup](/Users/alex/.gemini/antigravity-ide/brain/fc6b1cab-a6f9-4ba4-9e43-f96983c5e8bb/active_tracker_mockup_1783928383051.png)

---

## State Transition Architecture

```mermaid
graph TD
    A[Dashboard: Overview] -->|New Trip| B[Onboarding: Setup Wizard]
    B -->|Fetch Data| C[Onboarding: Weather & Route]
    C -->|Lock Loadout| D[Onboarding: Packing Checklist]
    D -->|Start Trip| E[Active Tracker: Live Telemetry]
    E -->|Finish Trip| F[Completed: Journaling & Recap]
    F -->|Archive| A
```
