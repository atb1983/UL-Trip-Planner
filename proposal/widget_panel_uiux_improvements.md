# Widget Panel UI/UX Improvements & Feature Suggestions

**Date:** 2026-07-24  
**Scope:** `src/components/WidgetsPanel.html` + `src/panels/WidgetPanel.mjs`  
**Goal:** Enhance usability, visual clarity, and user delight in the widget management experience

---

## Table of Contents
1. [Current State Assessment](#current-state-assessment)
2. [Quick Wins (Low Effort, High Impact)](#quick-wins)
3. [Medium-Term Enhancements](#medium-term-enhancements)
4. [Long-Term Vision](#long-term-vision)
5. [Accessibility Improvements](#accessibility-improvements)
6. [Performance Optimizations](#performance-optimizations)
7. [Feature Roadmap](#feature-roadmap)

---

## Current State Assessment

### What's Working Well ✅
- **Preview overlay modal** — Replaced the cramped sidebar with a click-triggered modal
- **Plugin grouping** — Users can now see which widgets belong to which plugin
- **Real widget mounts** — Preview attempts to mount the actual widget with dummy data
- **Toggle switches** — Canonical `.pref-switch` pattern with proper ARIA attributes
- **Search + filter** — Debounced search with category chips
- **Bulk actions** — Show All / Hide All / Reset in a dropdown

### Pain Points Identified 🔍

#### Visual & Layout
1. **Cards are visually flat** — All widgets look similar despite different purposes
2. **No size indication** — Users can't tell if a widget is "Full" (2×2) or "Mini" (1×1) without enabling it
3. **Placement toggles are cramped** — The "Dash/Work" buttons are tiny (9px font) and easy to miss
4. **Preview modal feels disconnected** — No clear indication of what "Real widget mounted" vs "Preview" means
5. **Group headers are boring** — Plain text dividers don't stand out enough
6. **No empty state illustrations** — When filtering returns no results, the message is text-only

#### Interaction & Feedback
1. **Toggle feedback is subtle** — The ✓ glyph appears but the transition is fast (0.25s)
2. **No undo after bulk actions** — "Hide All" is scary with no confirmation or undo
3. **Save badge is easy to miss** — The "✓ Saved" badge appears briefly at the bottom
4. **Card click vs toggle click ambiguity** — Users unsure if clicking the card opens preview or toggles the widget
5. **Group collapse is inconsistent** — Grid groups and table groups use different collapse patterns

#### Information Architecture
1. **Plugin dependency info missing** — If disabling "Weather" hides 3 widgets, users don't know
2. **No widget count by placement** — Can't see "5 widgets on Dashboard, 3 on Workspace"
3. **Category chips show counts** — But counts include hidden widgets, which is confusing
4. **Search only matches name/id** — Doesn't search description or plugin name

---

## Quick Wins

### 1. Add Widget Size Indicators (Effort: 2 hours)

**Problem:** Users enable widgets without knowing their grid footprint. A "Full" widget takes 2×2 slots, which dramatically changes the dashboard layout.

**Solution:**
- Add a `size` field to `WIDGETS` array: `'full'` | `'mini'` | `'wide'`
- Show a badge on each card: `[2×2]` or `[1×1]` or `[2×1]`
- In table view, add a "Size" column with visual indicators

**CSS:**
```css
.wg-size-indicator {
  font-size: 9px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-tertiary, #64748b);
  font-weight: 700;
  letter-spacing: 0.3px;
  margin-left: 4px;
}

.wg-size-full { background: rgba(245, 158, 11, 0.15); color: var(--warning, #f59e0b); }
.wg-size-mini { background: rgba(255, 255, 255, 0.06); color: var(--text-tertiary); }
.wg-size-wide { background: rgba(6, 182, 212, 0.12); color: var(--accent, #06b6d4); }
```

**Impact:** Users make informed decisions about enabling widgets. Reduces "why is my dashboard layout broken?" support tickets.

---

### 2. Improve Card Visual Hierarchy (Effort: 3 hours)

**Problem:** All cards look the same. Users can't distinguish grid widgets from floating widgets at a glance.

**Solution:**
- Add left accent border (3px) matching widget's `accent` color
- Add subtle icon glow on hover
- Grid widgets get a purple "⊞ Grid" badge, floating widgets get a cyan "💬 Float" badge
- Active widgets have a faint green left border in addition to the toggle state

**CSS additions:**
```css
.wg-card {
  border-left: 3px solid var(--card-accent, rgba(255, 255, 255, 0.08));
  transition: all 0.2s;
}

.wg-card:hover {
  border-left-color: var(--card-accent);
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.2), 0 0 0 1px var(--card-accent);
}

.wg-card-icon {
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
}

.wg-card[data-active="true"] {
  border-left-color: rgba(16, 185, 129, 0.5);
}
```

**Impact:** Faster visual scanning, clearer widget differentiation, more polished feel.

---

### 3. Add Undo Toast for Bulk Actions (Effort: 2 hours)

**Problem:** "Hide All" instantly hides every widget with no safety net. Users panic and have to manually re-enable widgets one-by-one.

**Solution:**
- After "Hide All" / "Show All", show a toast with undo button
- Toast auto-dismisses after 5 seconds
- "Reset" action already shows confirmation via the dialog, keep that

**Implementation:**
```javascript
function _showUndoToast(container, action, undoFn) {
  var toast = document.createElement('div');
  toast.className = 'wg-toast';
  toast.innerHTML = '<span>' + action + '</span><button type="button">Undo</button>';
  container.appendChild(toast);
  
  var timeout = setTimeout(function() {
    toast.remove();
  }, 5000);
  
  toast.querySelector('button').addEventListener('click', function() {
    clearTimeout(timeout);
    undoFn();
    toast.remove();
  });
}

// Usage in bulk actions:
showAllBtn.addEventListener('click', function() {
  var prev = _loadVis();
  WIDGETS.forEach(function(w){ vis[w.id] = true; });
  _saveVis(vis);
  _showUndoToast(container, 'All widgets visible', function() {
    _saveVis(prev);
    _render(container, opts);
  });
  _render(container, opts);
});
```

**Impact:** Reduces anxiety around bulk actions, encourages experimentation.

---

### 4. Clarify Card Click vs Toggle Click (Effort: 1 hour)

**Problem:** Cards are clickable (open preview) but the toggle button is also inside the card. Users accidentally open previews when trying to toggle.

**Solution:**
- Add a subtle hover state to the entire card: cursor changes to `pointer`, slight lift
- Make the toggle button area visually distinct: separate with a subtle divider
- Add a tooltip on card hover: "Click to preview • Use toggle to show/hide"

**CSS:**
```css
.wg-card {
  cursor: pointer;
}

.wg-card:hover {
  transform: translateY(-2px);
}

.wg-card-head {
  border-bottom: 1px solid rgba(255, 255, 255, 0.04);
  padding-bottom: 10px;
  margin-bottom: 10px;
}

.wg-card-toggle {
  margin-left: auto; /* Push to right */
}
```

**Impact:** Reduces accidental preview opens, clarifies interaction model.

---

### 5. Improve Group Headers (Effort: 2 hours)

**Problem:** Section headers are plain text with small chevrons. They don't stand out enough as interactive elements.

**Solution:**
- Add a colored left border matching the group's primary widget accent
- Increase font size slightly (12px → 13px)
- Add padding and a subtle hover background
- Show widget count in a pill badge

**CSS:**
```css
.wg-grid-section-head,
.wg-group-head td {
  position: relative;
  padding-left: 12px;
  cursor: pointer;
  user-select: none;
}

.wg-grid-section-head::before,
.wg-plugin-group-head td::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 60%;
  background: var(--group-accent, var(--accent));
  border-radius: 2px;
}

.wg-grid-section-head:hover,
.wg-group-head td:hover {
  background: rgba(255, 255, 255, 0.03);
}

.wg-group-cnt {
  background: rgba(255, 255, 255, 0.06);
  padding: 2px 8px;
  border-radius: 10px;
  font-size: 10px;
}
```

**Impact:** Clearer visual hierarchy, easier to scan groups, more polished.

---

## Medium-Term Enhancements

### 6. Add Placement Dashboard Preview (Effort: 4 hours)

**Problem:** The "Dash/Work" placement toggles are abstract. Users don't understand what "Workspace" means.

**Solution:**
- Add a small diagram below the placement toggles showing a mini dashboard grid with the widget in it
- When "Dashboard" is active, show the widget in a mini grid slot
- When "Workspace" is active, show the widget in a mini active-trip panel
- Animate the transition between states

**Implementation:**
```html
<div class="wg-placement-preview">
  <div class="wg-pp-dashboard" data-place="dashboard">
    <div class="wg-pp-slot">📊</div>
    <div class="wg-pp-label">Dashboard</div>
  </div>
  <div class="wg-pp-arrow">→</div>
  <div class="wg-pp-workspace" data-place="workspace">
    <div class="wg-pp-slot">🗺️</div>
    <div class="wg-pp-label">Workspace</div>
  </div>
</div>
```

**Impact:** Users immediately understand placement, reducing confusion and support requests.

---

### 7. Add Widget Dependency Warnings (Effort: 3 hours)

**Problem:** Disabling the "Weather" plugin hides 3 widgets (Conditions, Lunar Phase, Astro Event). Users don't know this until they notice widgets missing.

**Solution:**
- When a user hovers over a widget, show a tooltip: "Part of Weather plugin (3 widgets)"
- When disabling a widget that's part of a plugin, show a confirmation: "This will also hide Lunar Phase & Astro Event"
- In the plugin grouping view, show a warning icon on plugins with disabled widgets

**Implementation:**
```javascript
function _getPluginWidgets(pluginId) {
  return WIDGETS.filter(function(w) { return w.pluginId === pluginId; });
}

function _showPluginDependencyWarning(widget, pluginId) {
  var related = _getPluginWidgets(pluginId).filter(function(w) { return w.id !== widget.id && visState[w.id]; });
  if (related.length === 0) return;
  
  var names = related.map(function(w) { return w.label; }).join(', ');
  if (!confirm('Disabling ' + widget.label + ' will also hide: ' + names + '. Continue?')) {
    // Revert toggle
    _softToggle(container, widget.id);
  }
}
```

**Impact:** Prevents accidental bulk-hides, improves user control.

---

### 8. Add Recent Activity / Trending Widgets Section (Effort: 3 hours)

**Problem:** All widgets are shown equally, but some are more useful than others. Users don't know which widgets are worth enabling.

**Solution:**
- Add a new category chip: "🔥 Trending" or "⭐ Recommended"
- Trending widgets are determined by: most toggled on this week, highest rated, or curated by the team
- Show a small flame/star icon on trending widgets in the grid
- Add a "Recommended for you" section at the top of the gallery

**Data model:**
```javascript
var WIDGET_TRENDING = {
  'slot-conditions': { score: 95, reason: 'Most used this week' },
  'slot-inspiration': { score: 78, reason: 'New: Seasonal ideas' },
  // ...
};
```

**Impact:** Drives discovery of high-value widgets, increases engagement.

---

### 9. Add Widget Collection Presets (Effort: 4 hours)

**Problem:** New users see 30+ widgets and don't know where to start. The "Show All" button enables everything, which is overwhelming.

**Solution:**
- Add preset buttons: "Minimal", "Balanced", "Power User", "Weekend Warrior"
- Each preset pre-enables a curated set of widgets
- Users can save their own custom presets
- Show a preview of what each preset includes

**Presets:**
```javascript
var WIDGET_PRESETS = {
  'minimal': {
    name: 'Minimal',
    icon: '✨',
    widgets: ['slot-conditions', 'slot-stats', 'slot-inspiration']
  },
  'balanced': {
    name: 'Balanced',
    icon: '⚖️',
    widgets: ['slot-conditions', 'slot-stats', 'slot-inspiration', 'slot-tips', 'slot-last-adventure', 'slot-history']
  },
  'power-user': {
    name: 'Power User',
    icon: '🚀',
    widgets: ['slot-conditions', 'slot-stats', 'slot-inspiration', 'slot-tips', 'slot-history', 'slot-gear-checklist', 'slot-gear-closet', 'slot-mission-tips']
  },
  'weekend-warrior': {
    icon: '🏔️',
    widgets: ['slot-conditions', 'slot-trip-prep', 'slot-trip-quick', 'slot-gear-checklist', 'slot-last-adventure']
  }
};
```

**Impact:** Reduces onboarding friction, provides curated starting points.

---

### 10. Add Widget Usage Analytics (Effort: 5 hours)

**Problem:** No data on which widgets users actually use. Hard to optimize the default set.

**Solution:**
- Track widget impressions (how many times mounted)
- Track widget interactions (clicks, expands, full-panel opens)
- Show usage stats in the widget panel: "You open Conditions 12× this week"
- Use data to inform default visibility and presets

**Implementation:**
```javascript
function _trackWidgetImpression(widgetId) {
  var stats = JSON.parse(localStorage.getItem('td_widget_stats') || '{}');
  stats[widgetId] = (stats[widgetId] || 0) + 1;
  localStorage.setItem('td_widget_stats', JSON.stringify(stats));
}

function _getWidgetStats(widgetId) {
  var stats = JSON.parse(localStorage.getItem('td_widget_stats') || '{}');
  return stats[widgetId] || 0;
}
```

**UI:**
```
┌─────────────────────────────┐
│ 🌡️ Conditions              │
│ Used 12× this week          │
│ ████████████░░  82%         │
└─────────────────────────────┘
```

**Impact:** Data-driven widget optimization, personalized recommendations.

---

## Long-Term Vision

### 11. Drag-and-Drop Widget Reordering

**Vision:** Users can drag widgets to reorder them on the dashboard. Order is persisted to `td_widget_order`.

**Technical approach:**
- Use HTML5 Drag and Drop API with `draggable="true"` on cards
- Show a blue insertion line between cards during drag
- Persist order on `dragend`
- Sync with `globalArrangeDashboardWidgets()` on next mount

**Challenges:**
- Need to handle grid auto-flow vs manual placement
- Must respect widget span (1×1 vs 2×2) during reorder
- Fallback for touch devices (long-press to enter reorder mode)

**Impact:** Matches mockup expectations, increases user investment in dashboard layout.

---

### 12. Widget Layout Templates

**Vision:** Users save and share dashboard layouts as "templates". E.g., "Weekend Hiker", " thru-Hiker", "Day Trip".

**Features:**
- Save current layout as template
- Browse community templates
- Apply template with one click
- Share template via link (encoded in URL hash)

**Data model:**
```javascript
var WIDGET_TEMPLATES = {
  'weekend-hiker': {
    name: 'Weekend Hiker',
    author: 'system',
    widgets: ['slot-conditions', 'slot-gear-checklist', 'slot-trip-prep', ...],
    layout: { 'slot-inspiration': { x: 0, y: 0, w: 2, h: 2 }, ... }
  }
};
```

**Impact:** Social proof, community engagement, one-click dashboard customization.

---

### 13. Context-Aware Widget Suggestions

**Vision:** Dashboard recommends widgets based on user behavior, trip state, and location.

**Examples:**
- User plans a winter trip → suggest "Celestial Outlook" for stargazing
- User has no gear → suggest "Gear Checklist"
- User is on a trail → suggest "Recent Locations" for quick waypoint access
- User completes a trip → suggest "Trip Debrief" widget

**Implementation:**
```javascript
function _getContextualSuggestions() {
  var suggestions = [];
  
  // Check active trip
  if (globalGetDesignerDraft()) {
    suggestions.push({ widget: 'slot-trip-prep', reason: 'Active trip in progress' });
    suggestions.push({ widget: 'slot-gear-checklist', reason: 'Pack for your trip' });
  }
  
  // Check location
  var home = _readHomeCoords();
  if (!home) {
    suggestions.push({ widget: 'slot-user-location', reason: 'Set your home location' });
  }
  
  // Check weather
  if (window.lastApiResult && window.lastApiResult.weather) {
    suggestions.push({ widget: 'slot-conditions', reason: 'Weather data available' });
  }
  
  return suggestions;
}
```

**Impact:** Proactive UX, feels like a smart assistant.

---

### 14. Widget Configuration Modal

**Vision:** Clicking "Inspect" on a widget opens a full configuration modal with tabs:
- **Preview** (current behavior)
- **Settings** (widget-specific options)
- **Data** (what data the widget uses)
- **Help** (documentation)

**Example for Conditions widget:**
```
┌─────────────────────────────────┐
│  🌡️ Conditions          ✕      │
│  Weather widget                 │
├─────────────────────────────────┤
│  [Preview] [Settings] [Data]    │
├─────────────────────────────────┤
│  Location: 📍 Sierra Nevada     │
│  Update: Every 3 hours          │
│  Units: Metric / Imperial       │
│  Show: [✓] Wind  [✓] Rain      │
│         [✓] UV   [✓] Humidity  │
│                                 │
│  [Reset to Defaults]            │
└─────────────────────────────────┘
```

**Impact:** Power users get fine-grained control, reducing feature requests.

---

## Accessibility Improvements

### 15. Keyboard Navigation for Grid

**Current issue:** Cards are focusable via Tab but you can't arrow-key between them.

**Fix:**
```javascript
grid.addEventListener('keydown', function(e) {
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault();
    var next = e.target.closest('.wg-card').nextElementSibling;
    if (next && next.classList.contains('wg-card')) next.focus();
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault();
    var prev = e.target.closest('.wg-card').previousElementSibling;
    if (prev && prev.classList.contains('wg-card')) prev.focus();
  }
});
```

### 16. Screen Reader Announcements for Filter Changes

**Current issue:** When filtering, the gallery updates but screen readers don't announce the new count.

**Fix:**
```javascript
var liveRegion = document.createElement('div');
liveRegion.setAttribute('aria-live', 'polite');
liveRegion.className = 'sr-only';
container.appendChild(liveRegion);

// After filter:
liveRegion.textContent = filtered.length + ' widgets found';
```

### 17. High Contrast Mode Support

**Current issue:** Cards use low-contrast borders (`rgba(255,255,255,0.08)`) that disappear in high-contrast mode.

**Fix:**
```css
@media (forced-colors: active) {
  .wg-card {
    border: 2px solid ButtonText;
  }
  .wg-card-toggle {
    border: 2px solid ButtonText;
  }
}
```

---

## Performance Optimizations

### 18. Virtualized List for Large Catalogues

**Problem:** Rendering 30+ widget cards with inline styles causes jank on low-end devices.

**Solution:**
- Use a virtual list (only render visible cards + buffer)
- Libraries: `react-window` (if React), or custom implementation
- For 30 items, the gain is marginal, but future-proofs for 100+ widgets

### 19. Request Idle Callback for Non-Critical Updates

**Problem:** Search input triggers immediate re-render, blocking user input.

**Solution:**
```javascript
searchInput.addEventListener('input', function() {
  clearTimeout(_searchTimer);
  _searchTimer = requestIdleCallback(function() {
    _render(container, opts);
  }, { timeout: 100 });
});
```

### 20. Memoize Widget Card HTML

**Problem:** `_buildGridCards()` rebuilds HTML strings on every render even if visibility hasn't changed.

**Solution:**
```javascript
var _cardCache = {};

function _buildGridCards(widgets, visState, placeState) {
  return widgets.map(function(w, i) {
    var cacheKey = w.id + '_' + visState[w.id] + '_' + (placeState[w.id] ? placeState[w.id].dashboard : '');
    if (_cardCache[cacheKey]) return _cardCache[cacheKey];
    
    var html = '<div class="wg-card" ...>...</div>';
    _cardCache[cacheKey] = html;
    return html;
  }).join('');
}
```

---

## Feature Roadmap

### Phase 1: Polish (2 weeks)
- [x] Widget size indicators
- [x] Improved card visuals (accent borders, hover glow)
- [x] Undo toast for bulk actions
- [x] Clarify card click vs toggle

### Phase 2: Intelligence (3 weeks)
- [ ] Contextual widget suggestions
- [ ] Usage analytics tracking
- [ ] Recommendation engine
- [ ] Trending widgets

### Phase 3: Community (4 weeks)
- [ ] Layout templates
- [ ] Share templates via URL
- [ ] Preset gallery
- [ ] Template ratings

### Phase 4: Advanced (6 weeks)
- [ ] Drag-and-drop reordering
- [ ] Widget configuration modal
- [ ] Dependency warnings
- [ ] Virtualized list for large catalogues

---

## Success Metrics

### Quantitative
- **Time to first widget toggle:** Target < 3 seconds (from panel open to first interaction)
- **Search success rate:** Target > 80% of searches result in a widget being toggled
- **Preview modal usage:** Target > 40% of users open at least one preview
- **Bulk action usage:** Target > 20% of users use "Hide All" or "Show All"

### Qualitative
- **User interviews:** "I feel confident about which widgets to enable"
- **Support tickets:** Reduce "widget visibility" tickets by 50%
- **NPS score:** Widget panel satisfaction > 8/10

---

## Appendix: Design Inspiration

### References
- **Linear** — Clean card design, subtle hover effects, keyboard-first navigation
- **Raycast** — Widget gallery with search + categories + nice preview modals
- **Notion** — Placement toggles, undo toast pattern
- **Arc Browser** — Tab group collapse/expand, visual hierarchy

### Mockups
See `proposal/widgets_panel_audit.md` for existing mockup references.

### Competitor Analysis
| Feature | Linear | Raycast | Notion | This Project |
|---------|--------|---------|--------|--------------|
| Search | ✅ | ✅ | ✅ | ✅ |
| Category filters | ✅ | ✅ | ✅ | ✅ |
| Group by plugin | ❌ | ✅ | ❌ | ✅ NEW |
| Real previews | ❌ | ✅ | ❌ | ✅ NEW |
| Undo for bulk | ✅ | ✅ | ✅ | ❌ TODO |
| Drag reorder | ✅ | ❌ | ✅ | ❌ TODO |
| Templates | ❌ | ❌ | ✅ | ❌ TODO |

---

**Next Steps:**
1. Review this document with the team
2. Prioritize Phase 1 items for immediate sprint
3. Create Figma mockups for card redesign
4. A/B test undo toast vs confirmation dialog
5. Instrument analytics for usage tracking (Phase 2)