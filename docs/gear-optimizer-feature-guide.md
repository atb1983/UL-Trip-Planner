# Gear Optimizer Architecture & Comprehensive Guide

## 1. Overview & Core Philosophy

The **Gear Optimizer** is Trip Dialed's intelligent kit-building and layering matrix engine. It operates as a multi-dimensional recommendation and simulation grid derived live from the user's **Gear Closet** and guided by canonical ultralight principles from **`GearKit.mjs`**.

```
┌────────────────────────────────────────────────────────────────────────┐
│                          Gear Closet Items                             │
│       (window.cachedGearItems / td_gear_closet / RPC library)         │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│                        Gear Optimizer Engine                           │
│   src/panels/GearOptimizerPanel.mjs + src/services/GearKit.mjs        │
│                                                                        │
│   Dimensions:                                                          │
│   - Category: Clothing, Sleep, Companion, Shelter, Cook, Essentials   │
│   - Temperature Bands: < -5°C, -5–4°C, 5–14°C, 15–24°C, ≥ 25°C         │
│   - Activities: Hiking, Trail Running, Mountaineering, Cycling, etc.   │
│   - Modes: Manual, Recommended (GearKit SUGGEST), Ultralight           │
└─────────────────┬──────────────────┬───────────────────┬───────────────┘
                  │                  │                   │
                  ▼                  ▼                   ▼
┌───────────────────────┐ ┌───────────────────────┐ ┌────────────────────┐
│   Trip Weather Sim    │ │   Coverage & Gaps     │ │ Pack Weight Impact │
│  - Live Temp Slider   │ │  - Missing Layer Gold │ │  - Base Weight kg/g│
│  - Weather (Rain/Wind)│ │  - Sleep-Wear Reuse   │ │  - Live Auto-Opt   │
│  - Trip Style (Overnt)│ │  - Essential Badges   │ │  - Swap Drawer     │
└───────────────────────┘ └───────────────────────┘ └────────────────────┘
```

---

## 2. Matrix Dimensions & Layering Rules

### 2.1. Temperature Bands (`GearKit.TEMPS`)
The optimizer bins environmental conditions into 5 distinct thermal bands:
1. ❄️ **Extreme Cold** (`< -5°C` / `< 23°F`): Requires heavy active insulation, hardshell barrier, winter sleep pad (R-value ≥ 4.5), and sub-zero quilt.
2. 🧥 **Cold** (`-5°C to 4°C` / `23°F to 39°F`): Active fleece mid-layer, packable puffy insulation, wind/rain shell.
3. ⛅ **Mild** (`5°C to 14°C` / `41°F to 57°F`): Standard 3-season baseline (sun hoody, light wind shirt, emergency puffy).
4. ☀️ **Warm** (`15°C to 24°C` / `59°F to 75°F`): Breathable base layers, minimalist shelter, 40°F quilt.
5. 🔥 **Hot** (`≥ 25°C` / `≥ 77°F`): UV protection hoody, sun cap, high-capacity hydration filter.

### 2.2. Layering Anatomy (Clothing)
- **Base Layer (Next to Skin)**: Moisture-wicking merino or synthetic tee/hoody.
- **Mid Layer (Active Warmth)**: Breathable fleece (Alpha Direct, Grid fleece).
- **Insulation (Static Warmth)**: 800+ fill-power down or Apex synthetic jacket.
- **Outer Shell (Weather Barrier)**: Pertex windbreaker or 3-layer breathable rain jacket.

### 2.3. Multi-Use & Sleep Reuse Detection
- **Sleep System Synergy**: If a hiker carries a puffy jacket or down booties in their clothing layers, the optimizer automatically recognizes them as auxiliary insulation for the sleep system, flagging **🛌 Sleep Reuse** and allowing a lighter quilt choice without safety risk.

---

## 3. Interaction Modes & Views

### 3.1. Operating Modes
- **🛠️ Manual Mode**: Inspects the user's actual gear closet items assigned to temperature/activity slots. Highlights unfilled slots as coverage gaps.
- **✨ Recommended Mode**: Injects canonical ultralight recommendations from `GearKit.SUGGEST` directly into empty matrix cells, allowing 1-click addition of missing pieces.
- **🪶 Ultralight Mode**: Analyzes multiple item permutations to propose the lowest base-weight configuration meeting thermal and weather requirements.

### 3.2. Presentation Views
- **🎛️ Compact View**: High-density cards grouped by layer with visual coverage gauges and quick gap indicators.
- **📊 Full Table (Matrix) View**: Detailed 2D cross-tabulation of Temperature × Activity with sortable columns, item weights, and swap triggers.
- **⛺ Kit Checklist View**: Dedicated equipment rosters for non-clothing categories (Shelter, Sleep, Cook, Companion, Essentials).

---

## 4. Key Subsystems & Ergonomics

1. **Integrated Weather Simulator**:
   - Live temperature slider (-20°C to +40°C) with instant Celsius/Fahrenheit conversion.
   - Weather condition toggles (Clear, Rain, Wind, Snow) and Trip Style presets (Day Hike, Overnight, Multi-day Expedition).
2. **Dynamic Swap Drawer (`GearSwapDialog.mjs`)**:
   - Clicking on any cell opens a slide-over drawer showing alternative items from the user's closet that match the slot, displaying delta weight (e.g. `-85g`).
3. **Seamless Closet Bridge**:
   - Instant 1-click switch between the Gear Optimizer and Gear Closet full panels with shared state.

---

## 5. Implemented Advancements

1. **Weight Budget & Target Alarm**:
   - Integrated dynamic base weight budget monitoring (`< 4.5kg` Ultralight target / `< 3.0kg` Super-Ultralight) into the pack summary and simulator metrics ribbon, with color-coded safety badges (`✓ UL` green vs `⚠️ Over` alarm).

2. **R-Value & Thermal Rating Calculations**:
   - Integrated ASTM R-value awareness and ISO thermal rating parsing into sleep system layers, computing total ground insulation and alerting on sub-zero thermal deficits.

3. **Offline Queue Sync (`OfflineQueueService`)**:
   - Cell assignments, condition tag edits, and item swaps made in offline or flight modes are captured by `OfflineQueueService` (`gear_item_edit`) and replayed upon reconnection.
