# Mockup: In-App Map & Routing Interface

This document contains the high-fidelity design layout and text mockup for the in-app map dialog and routing view.

---

## 🗺️ In-App Map & Routing Interface Layout

```
┌────────────────────────────────────────────────────────────────────────┐
│ 🗺️  IN-APP MAP & ROUTING VIEWER                             [✕ Close]  │
├────────────────────────────────────────────────────────────────────────┤
│ 🔎 Search Location or Route: [ Enter coordinates or name...       ]    │
├────────────────────────────────────────┬───────────────────────────────┤
│                                        │ 🏔️ ROUTE STATISTICS           │
│  [+][-] Map View (Leaflet engine)      │                               │
│  ┌──────────────────────────────────┐  │  Total Distance: 42.6 km      │
│  │                                  │  │  Total Elev Gain: +1,420 m    │
│  │    🟢 Start Point (Stockholm)     │  │  Est. Duration: 12.5 hrs      │
│  │      \                           │  │                               │
│  │       \   🚩 Waypoint (Camp 1)   │  ├───────────────────────────────┤
│  │        \                         │  │ 📍 CUSTOM LANDMARKS           │
│  │         🏁 End Point (Oslo)      │  │                               │
│  │                                  │  │  [+] Add Landmark Pin         │
│  │                                  │  │                               │
│  │                                  │  │  • Camp 1 (Water Source)      │
│  │                                  │  │  • Peak Lookout (Scenic View) │
│  └──────────────────────────────────┘  │                               │
├────────────────────────────────────────┴───────────────────────────────┤
│ 📈 ELEVATION PROFILE PATH                                              │
│  2000m ───                   /\                                        │
│  1000m ───      /\__________/  \________/‾\                            │
│    0m ────_____/                            \______🏁                  │
│           0km       10km       20km       30km     40.2km              │
├────────────────────────────────────────────────────────────────────────┤
│ [⚙️ Edit Waypoints]       [🧭 Export to GPS/GPX]      [🚀 Launch Trip] │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 🎯 Key Interface Interactions
1. **Interactive Waypoints:** Click landmarks or trail coordinates directly on the map to add them to the route list.
2. **Dynamic Distance Tracker:** Distance recalculates immediately when waypoints are updated.
3. **GPX Exporter:** Export the planned route directly to a GPX/FIT file format for Garmin or other smartwatch/GPS units.
