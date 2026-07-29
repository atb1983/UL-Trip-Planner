# God-File Decomposition Plan

## Target files
| File | Lines | Priority |
|------|:-----:|:--------:|
| `src/panels/FavouritesPanel.mjs` | 2669 | 🔴 High |
| `src/panels/DiscoveryPanel.mjs` | 1940 | 🟡 Medium |
| `src/panels/GearOptimizerPanel.mjs` | 1529 | 🟢 Low |

## 1. FavouritesPanel.mjs (2669 lines)

### Module boundaries:
```
src/panels/favourites/
  state.mjs          — _allPlaces, _readPlaces(), _savePlaces(), _enrichPlaces()
                       (~200 lines of data + localStorage helpers)
  render-condensed.mjs — _buildCondensedView(), _buildHeroBanner()
                       (~300 lines: condensed drawer HTML)
  render-full.mjs    — _buildFullView(), _buildGridCard(), _buildTableRow()
                       (~800 lines: full view grid/table + search/filter)
  detail.mjs         — _buildDetailView() + wireEditForm bits
                       (~400 lines: detail subpanel + map/share/plan actions)
  ui.mjs             — _wireFullView(), _wireFilters(), _wireOverflow()
                       (~500 lines: event handlers, search, sort, selection)
  index.mjs          — mount(), unmount(), refresh()
                       (~300 lines: panel contract + entry point)
```

### Strategy:
1. Create `_shared-panel.mjs` hooks for shared patterns (already done for most)
2. Move `state.mjs` first — pure data, no DOM, lowest risk
3. Then `render-*.mjs` — pure HTML builders, no side effects
4. Then `ui.mjs` + `detail.mjs` — event wiring, depends on state
5. Finally `index.mjs` — thin orchestration wrapper

## 2. DiscoveryPanel.mjs (1940 lines)

### Module boundaries:
```
src/panels/discovery/
  state.mjs          — _allPlaces, _readPlaces(), _savePlaces(), categories
                       (~250 lines: data + Overpass integration)
  render-condensed.mjs — condensed drawer (hero banner + pills)
                       (~200 lines)
  render-full.mjs    — _buildFullView(), _buildGridCard(), _buildTableRow()
                       (~600 lines: full view grid/table/grouped)
  detail.mjs         — _buildDetailView() + wireEditForm
                       (~300 lines)
  ui.mjs             — _wireFullView(), _wireFilters(), _wireOverflow()
                       (~400 lines)
  index.mjs          — mount(), unmount(), refresh()
                       (~150 lines)
```

### Strategy:
Same pattern as FavouritesPanel — extract data layer first, then renderers, then UI wiring.

## 3. GearOptimizerPanel.mjs (1529 lines)

### Module boundaries:
```
src/panels/gear-optimizer/
  state.mjs          — gear items, categories, selections
                       (~300 lines)
  render-condensed.mjs — condensed drawer
                       (~200 lines)
  render-full.mjs    — _buildFullView(), stat tiles, charts, grid/table
                       (~500 lines)
  ui.mjs             — event wiring, sorting, filtering
                       (~400 lines)
  index.mjs          — mount(), unmount(), refresh()
                       (~100 lines)
```

### Strategy:
GearOptimizer is the smallest god file. Extract in same order: state → render → ui.

## Execution order
1. `state.mjs` for each panel (pure data, no DOM → lowest risk)
2. `render-*.mjs` (pure HTML, no side effects)
3. `ui.mjs` (depends on state + DOM)
4. `index.mjs` (thin orchestration, depends on everything)

Each step should be a separate PR for safe review.
