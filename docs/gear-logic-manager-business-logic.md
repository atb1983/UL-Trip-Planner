# Gear Logic Manager — Business Logic Reference

> **Purpose:** This document describes the business logic layer of the Gear Logic Manager (a.k.a. "Item Pack Optimiser") independently of its UI. A new panel (`GearLogicManagerPanel`) can consume the same RPC endpoints and client-side action functions without touching the old `GearLogicManagerComponent.render()` UI layer.

---

## 1. Architecture Overview

```
┌──────────────────────────────────────────────────────────────────┐
│                         CLIENT (Browser)                          │
│                                                                    │
│  ┌─────────────────────┐    ┌──────────────────────────────────┐ │
│  │ gearLogicActions.mjs │    │  GearLogicManagerComponent.mjs   │ │
│  │  (Rule CRUD helpers) │    │  render(rules, sleepRules, dog)  │ │
│  │  - add/copy/delete   │    │  → HTML string (template literal)│ │
│  │  - bulk selection    │    │  → Stashes escaped JSON in DOM   │ │
│  │  - soft-insert/delete│    └──────────────┬───────────────────┘ │
│  └─────────┬───────────┘                    │                      │
│            │                                │                      │
│            │    window.API.rpc()             │                      │
│            ▼                                ▼                      │
│  ┌─────────────────────────────────────────────────────────────┐  │
│  │                    /api/rpc  dispatcher                       │  │
│  │              (server.js → rpc-schemas.js allowlist)          │  │
│  └─────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────────────┐
│                        SERVER (Node.js)                            │
│                                                                    │
│  ┌──────────────────────┐    ┌────────────────────────────────┐  │
│  │  GearLogicService.mjs │    │  GearLogicManagerComponent.mjs │  │
│  │  - getClothingLogic() │───▶│  render(clothing, sleep, dog)  │  │
│  │  - getSleepLogic()    │    │  → HTML (server-side render)   │  │
│  └──────────┬───────────┘    └────────────────────────────────┘  │
│             │                                                      │
│             ▼                                                      │
│  ┌──────────────────────────────────────────────────────────────┐ │
│  │              GearRepository (MongoDB collection)                │ │
│  │  - getClothingValues() → rule documents from "clothing"       │ │
│  │  - getSleepValues()    → rule documents from "sleep"          │ │
│  └──────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

### Two rendering paths

| Path | Context | Trigger | Returns |
|------|---------|---------|---------|
| **Server-side** | Node.js | `API.rpc('getGearLogicHtml', overrides, activity, dogComing)` | HTML string injected into modal |
| **Client-side fallback** | Browser | When RPC fails — `GearLogicManagerComponent.render()` called directly | HTML string |

---

## 2. Data Structures

### 2.1 Clothing Rule

```js
{
  activity:    string,   // e.g. "Hiking 🥾", "Running 🏃"
  temp:        string,   // e.g. ">18º", "5–8°C", "<0°C"
  loadout:     string,   // e.g. "comfort", "ultralight"
  key:         string,   // composite: `${activity}_${temp}_${loadout}`.toLowerCase().replace(/\s+/g, '')
  active:      string,   // gear items separated by " + " or ", " or " or "
  static:      string,   // carry items
  shell:       string,   // shell layer items
  bottom:      string,   // bottom layer items
  socks:       string,   // sock items
  shoes:       string,   // shoe items
  gloves:      string,   // glove items
  accessories: string,   // accessory items
  dog:         string,   // dog gear items
  override:    object|null  // user overrides { active?: string, static?: string, ... }
}
```

### 2.2 Sleep Rule

```js
{
  temp:        string,   // e.g. ">18º", "0–2°C"
  loadout:     string,   // "comfort" or "ultralight"
  key:         string,   // composite: `${activity}_${temp}_${loadout}`.toLowerCase().replace(/\s+/g, '')
  pad:         string,   // sleeping pad item
  tent:        string,   // shelter item
  bag:         string,   // sleeping bag/quilt item
  base:        string,   // base layer (two items combined with " + ")
  accessories: string,   // sleep accessories
  dog:         string,   // dog gear
  override:    object|null
}
```

### 2.3 Key generation

The `key` field is a stable identifier used for lookups, overrides, and cache keys:
```js
// Clothing:
key = `${activity}_${temp}_${loadout}`.toLowerCase().replace(/\s+/g, '')

// Sleep:
key = `${currentActivity}_${tempRange}_${sleepMode}`.toLowerCase().replace(/\s+/g, '')

// Examples:
// "hiking🥾_>18º_comfort" → "hiking_>18_comfort"
// "running🏃_5–8°c_ultralight" → "running_5-8_ultralight"
```

---

## 3. RPC Endpoints (Server-side)

All endpoints are called via `window.API.rpc(method, ...args)`. They are validated against Zod schemas in `server/rpc-schemas.js`.

### 3.1 Core Data Fetching

| RPC Method | Args | Returns | Description |
|---|---|---|---|
| `getGearLogicHtml` | `(clientOverrides?, currentActivity?, dogComing?)` | HTML string | Full server-side render of the logic table. Fetches clothing + sleep rules from GearLogicService, passes them to `GearLogicManagerComponent.render()`, returns the HTML. |
| `getClothingLogicData` | `()` | `Rule[]` | Returns raw clothing rule objects from MongoDB (via GearRepository). |
| `getSleepLogicData` | `()` | `Rule[]` | Returns raw sleep rule objects from MongoDB. Separates into comfort and ultralight modes. |

### 3.2 Rule CRUD

| RPC Method | Args | Returns | Description |
|---|---|---|---|
| `addLogicRule` | `(section: string, payload: object)` | void | Inserts a new rule document into MongoDB. `section` is `"clothing"` or `"sleep"`. `payload` is a full rule object. |
| `deleteLogicRule` | `(section: string, key: string)` | void | Deletes a rule document by section + key from MongoDB. |
| `copyLogicRule` | `(section: string, key: string)` | void | Duplicates a rule document in MongoDB. |
| `importDefaultRules` | `(section?: string)` | void | Imports default rule sets from the canonical CSV file. `section` = `"clothing"`, `"sleep"`, or `"all"` (default). |
| `importCSVRules` | `(rules: object[])` | void | Bulk-imports parsed CSV rule rows. |
| `exportLogicRules` | `(section?: string)` | string (CSV) | Exports rules as CSV. |

### 3.3 Overrides

| RPC Method | Args | Returns | Description |
|---|---|---|---|
| `updateGearOverride` | `(section: string, key: string, override: object)` | void | Saves a user override for a specific rule cell. Stored client-side in localStorage. |
| `resetGearOverride` | `(section: string, key: string)` | void | Removes a user override. |

---

## 4. Client-side Action Functions (`gearLogicActions.mjs`)

All functions are exported from `gearLogicActions.mjs` and set on `window` via the bridge block. A new panel can import or reference these directly.

### 4.1 Selection & Bulk Actions

| Function | Signature | Description |
|---|---|---|
| `globalToggleSelectAllRows` | `(section: string, checked: boolean)` | Selects/deselects all visible rows in a section ("clothing" or "sleep"). |
| `globalUpdateSelectAllState` | `()` | Syncs the "select all" checkbox state with individual row selections. |
| `globalClearBulkSelection` | `()` | Clears all checkbox selections and hides the floating bulk actions bar. |

### 4.2 Rule CRUD

| Function | Signature | Description |
|---|---|---|
| `globalEditLogicRule` | `(key: string, layerKey: string, event?)` | Opens the rule edit overlay for a specific rule cell. |
| `globalCopyLogicRule` | `(key: string)` | Copies rule text to clipboard. |
| `globalDeleteLogicRuleRow` | `(section: string, key: string)` | Deletes a rule row. Shows a confirmation modal (or falls back to `confirm()`), then calls `API.rpc('deleteLogicRule')`. |
| `globalCopyLogicRuleRow` | `(section: string, key: string)` | Copies a rule row via `API.rpc('copyLogicRule')`. |
| `globalImportDefaultRules` | `(section: string)` | Imports default rules via `API.rpc('importDefaultRules')`. |

### 4.3 Soft Operations (Direct DOM manipulation — currently deferred)

| Function | Signature | Description |
|---|---|---|
| `globalSoftInsertRuleRow` | `(rule: object, isSleep: boolean)` | **Currently deferred.** Intended to insert a new row into the DOM without re-rendering the full table. Now falls back to `window.loadGearLogicManager()` for full reload. |
| `globalSoftCloneRuleRow` | `(sourceKey: string, targetKey: string)` | **Currently deferred.** Intended to clone a row in the DOM. |
| `globalSoftDeleteBulk` | `(selectedCbs: NodeList, activeSection: string)` | **Currently deferred.** Bulk delete via DOM manipulation. |

> **Note:** The soft-insert/delete functions are disabled pending a re-architecture during the upcoming reskin. They currently fall back to full reload.

### 4.4 Cell-level Operations

| Function | Signature | Description |
|---|---|---|
| `globalResetCellFromRule` | `(key: string, layerKey: string, event?)` | Resets a specific gear cell to its default value (removes override). |

> **2026-08-17:** `globalOpenSwapDialog` / `globalAddGearItemToCellPrompt` were removed with the retired Logic Tuner modal — rule cells are display-only (no swap/add affordances). Cell editing flows through the row-preview overlay (`globalEditLogicRule` → `globalShowRowPreview`).

### 4.5 Settings & UI

| Function | Signature | Description |
|---|---|---|
| `globalToggleLogicTunerSettingsPanel` | `()` | Toggles the settings panel visibility. |

---

## 5. Server-side Business Logic (`GearLogicService.mjs`)

### 5.1 `getClothingLogicData(clientOverrides = {})`

1. Calls `globalThis.GearRepositoryInstance.getClothingValues()` → rule documents from MongoDB
2. Header row (row 0) is parsed to find column indices by keyword matching (e.g., `"activity"`, `"temp"`, `"active"`, etc.)
3. Each data row is mapped to a rule object with the key `activity_temp_loadout`
4. User overrides from `clientOverrides` are merged onto matching keys
5. Returns `Rule[]`

### 5.2 `getSleepLogicData(clientOverrides = {}, currentActivity = 'hiking')`

1. Calls `globalThis.GearRepositoryInstance.getSleepValues()` → 2D array
2. Finds "Min Temp" header rows to identify sub-table boundaries
3. Parses comfort section (between first header + 1 and second header, or end of sheet)
4. Parses ultralight section (between second header + 1 and end of sheet)
5. Each row is mapped to a rule with the key `activity_tempRange_mode`
6. Returns merged `Rule[]`

### 5.3 Override stubs

`updateOverride(section, ruleKey, gearObject)` and `resetOverride(section, ruleKey)` are no-op stubs — override persistence moved to browser localStorage per the GAS migration policy.

---

## 6. Rendering (`GearLogicManagerComponent.render()`)

### 6.1 Function signature

```js
GearLogicManagerComponent.render(rules: Rule[], sleepRules: Rule[], dogComing: boolean) → string
```

### 6.2 Internal flow

1. **Empty state**: If both arrays are empty, returns an onboarding overlay with import/create buttons.
2. **Data preparation**:
   - Escapes rules to JSON for embedding in hidden `<div>` elements (`#glm-rules-data`, `#dsm-rules-data`)
   - Computes unique values for filter dropdowns (activities, temps, modes, gear items)
   - Sorts clothing rules by temp (descending) then activity; sleep rules by mode then temp
3. **Table rendering**: Iterates over sorted rules, calling internal `renderSingleRow()` for each.
4. **HTML output**: Returns a complete HTML string with inline `<style>`, `<script>` blocks for bulk actions bar, filter UX helpers, and toast utilities.

### 6.3 Embedded data

The rendered HTML embeds the rules as escaped JSON in hidden divs:
```html
<div id="glm-rules-data" style="display:none;"
     data-logic-rules="${escapedRulesJson}"
     data-sleep-rules="${escapedSleepRulesJson}"></div>
```

This allows client-side code to read rules without re-fetching from the server. Patterns like `cachedLogicRules` / `cachedSleepRules` (in `logicTuner.html`) read from these data attributes.

### 6.4 Pure helper functions (available for reuse)

These are callable from any context that has access to the GLM module:

| Helper | Signature | Purpose |
|---|---|---|
| `normalizeTempLabel` | `(lbl: string) → string` | Normalizes temperature labels for comparison. |
| `getActivityStyles` | `(activity: string) → {bg, border, text, icon}` | Maps activity keywords to visual styles. |
| `getGearIcon` | `(val: string, catKey: string) → string` | Maps gear item name + category to emoji icon. |
| `getTempValueFromLabel` | `(label: string) → string` | Resolves temp label to canonical value key (e.g., `"5–8°C"` → `"range5_8"`). |
| `getTempIconFromLabel` | `(label: string) → string` | Resolves temp label to emoji icon. |
| `getStylesForTemp` | `(temp: string) → {bg, border, text, icon}` | Resolves temp label to visual style object. |
| `renderCell` | `(rule, catKey, overrideKey?, isSleep?) → HTML string` | Renders a single gear cell with swap/delete/add buttons. |
| `renderSingleRow` | `(rule, idx, isSleep, isGroupEnd?) → HTML string` | Renders a full table row (all columns). |

> **Note:** `renderSingleRow` and `renderCell` are currently local closures inside `render()`. They are NOT exposed on `globalThis`. If the new panel needs row-level rendering without calling the full `render()`, these should be extracted to module-level and exposed.

---

## 7. Temperature & Activity Mapping

### 7.1 Temperature ranges

| Key | Label | Icon | Style |
|---|---|---|---|
| `any` | ANY TEMP (default) | 🌡️ | Default gray |
| `gt18` | >18º | 🔥 | Orange (#e67e22) |
| `range15_18` | 15–18°C | ☀️ | Warning yellow |
| `range12_15` | 12–15°C | 🍃 | Success green |
| `range8_12` | 8–12°C | 🌤️ | Teal (#1abc9c) |
| `range5_8` | 5–8°C | 🥶 | Cyan (--accent) |
| `range2_5` | 2–5°C | ❄️ | Purple (#a29bfe) |
| `range0_2` | 0–2°C | 🧊 | Lavender (#d284f6) |
| `lt0` | <0°C | 🏔️ | Deep purple (#c084fc) |

### 7.2 Activity styles

| Keyword | Icon | Color |
|---|---|---|
| `walk` | 🚶 | Blue (#3b82f6) |
| `hik` | 🥾 | Green (#10b981) |
| `run` | 🏃 | Red (#ff7675) |
| `bike` / `cycl` | 🚴 | Orange (#f59e0b) |
| `trek` | 🏔️ | Purple (#d284f6) |
| `camp` | ⛺ | Rust (#e67e22) |
| `climb` | 🧗 | Gray (#bdc3c7) |
| (default) | 🌲 | White (#eee) |

---

## 8. How to Build a New Panel

### 8.1 What you DON'T need from the old UI

- `GearLogicManagerComponent.render()` — the 2,800-line template literal HTML generator
- The inline `<script>` blocks inside the rendered HTML (bulk bar, filter UX, toast)
- The `_renderSingleRowBound` / closure-stashing pattern (already removed)
- The old `logicTuner.html` markup and dialog modals

### 8.2 What you DO need (the business logic layer)

**Server-side data:**
```js
// Fetch rules with optional overrides
const rules = await API.rpc('getClothingLogicData');
const sleepRules = await API.rpc('getSleepLogicData');
// Or get pre-rendered HTML (still uses old UI):
const html = await API.rpc('getGearLogicHtml', overrides, activity, dogComing);
```

**Rule CRUD:**
```js
// These are already on window from gearLogicActions.mjs:
window.globalEditLogicRule(key, layerKey, event);
window.globalDeleteLogicRuleRow(section, key);
window.globalCopyLogicRuleRow(section, key);
window.globalImportDefaultRules(section);
window.globalResetCellFromRule(key, layerKey, event);

// Direct RPC calls:
API.rpc('addLogicRule', section, ruleObject);
API.rpc('deleteLogicRule', section, key);
API.rpc('copyLogicRule', section, key);
API.rpc('importDefaultRules', section);
```

**Selection/bulk:**
```js
window.globalToggleSelectAllRows(section, checked);
window.globalUpdateSelectAllState();
window.globalClearBulkSelection();
```

### 8.3 What to extract for the new panel

For row-level rendering without the old template literal approach, extract these from `GearLogicManagerComponent.mjs` to module-level:

1. **`getStylesForTemp(temp)`** — returns `{bg, border, text, icon}` for a temperature label
2. **`getActivityStyles(activity)`** — returns `{bg, border, text, icon}` for an activity
3. **`getGearIcon(val, catKey)`** — returns emoji for a gear item
4. **`renderCell(rule, catKey, overrideKey?, isSleep?)`** — generates gear cell HTML
5. **`renderSingleRow(rule, idx, isSleep, isGroupEnd?)`** — generates full row HTML

These are currently local closures inside `render()`. Extract them, expose on `globalThis`, and the new panel can call them directly to build individual rows without touching the old table template.

### 8.4 Recommended new panel interface

```js
// Proposed contract for GearLogicManagerPanel:
const GearLogicManagerPanel = {
  // Fetch data
  async fetchRules(clientOverrides, currentActivity, dogComing) → { clothing: Rule[], sleep: Rule[] },
  
  // Render (new design, no template literal)
  render(rules, sleepRules, options) → HTML string or DOM nodes,
  
  // Row helpers (extracted from GLM)
  renderRow(rule, isSleep) → HTML string,
  renderCell(rule, catKey, isSleep) → HTML string,
  
  // CRUD (delegates to gearLogicActions)
  addRule(section, rule) → void,
  deleteRule(section, key) → void,
  copyRule(section, key) → void,
  importDefaults(section) → void,
  resetCell(key, layerKey) → void,
  
  // Selection
  selectAll(section, checked) → void,
  clearSelection() → void,
};
```

---

## 9. Key Files Reference

| File | Role |
|---|---|
| `src/components/GearLogicManagerComponent.mjs` | Main component — `render()`, pure helpers, data pipeline |
| `src/components/gearLogicActions.mjs` | Shared action functions — rule CRUD, selection, settings |
| `src/components/gearDialogs.mjs` | Dialog functions (add rule, swap item, delete confirm) |
| `src/components/logicTuner/logicTuner.html` | Old UI markup + legacy functions |
| `src/services/GearLogicService.mjs` | Server-side data pipeline (MongoDB → rules) |
| `server/server.js` | RPC dispatcher + `getGearLogicHtml` implementation |
| `server/rpc-schemas.js` | Zod validation schemas for all RPC methods |
| `src/panels/GearOptimizerPanel.mjs` | Panel wrapper that fetches `getGearLogicHtml` with client fallback |
| `src/components/GearLogicManagerComponent.mjs` | Also re-used server-side via Node `import()` |

---

## 10. Glossary

- **Rule**: A row in the gear logic table mapping (activity, temperature, loadout) → recommended gear items
- **Override**: A user-modified gear cell value stored in `localStorage`, merged on top of sheet defaults at render time
- **Key**: Composite identifier `activity_temp_loadout` used for rule lookup
- **Section**: Either `"clothing"` or `"sleep"` — the two sub-tables
- **Soft-insert/delete**: Direct DOM manipulation to add/remove rows without full re-render (currently deferred)
- **Gear Repository**: MongoDB data access layer that provides `getClothingValues()` and `getSleepValues()`
