# Dashboard View UI/UX Improvements & Feature Suggestions

**Date:** 2026-07-24  
**Scope:** `src/views/DashboardView.html` + `src/views/DashboardView.mjs`  
**Goal:** Enhance usability, visual clarity, and feature discoverability in the dashboard home screen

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
- **Rich hero section** — Time-of-day greeting, trip status chips, contextual CTAs
- **Profile-based widget display** — Different widgets for new/returning/active trip users
- **Widget visibility system** — User can hide/show widgets, respects plugin settings
- **Section collapse** — Focus/Everything else sections can collapse, state persisted
- **Plugin-aware rendering** — Widgets hide when their plugin is disabled
- **Responsive grid** — 3-col → 2-col → 1-col breakpoints
- **Real-time data** — Weather, stats, trips count from live services
- **Empty state handling** — Shows message when all widgets hidden
- **Keyboard navigation** — Dropdown follows WAI-ARIA menu pattern
- **WCAG compliance** — 44px touch targets, aria-labels, live regions

### Pain Points Identified 🔍

#### Visual & Layout
1. **Hero feels cramped** — Too many chips (7+) compete for attention in a small space
2. **Widget grid is dense** — 20+ widget slots but no visual breathing room
3. **Secondary grid opacity** — 0.88 opacity is barely distinguishable from focus grid
4. **No widget loading states** — Empty slots show while widgets mount
5. **Inconsistent card heights** — Grid breaks when widgets have different content lengths
6. **Color inconsistency** — Hero uses green/cyan gradient, widgets use various accent colors
7. **Mobile hero truncation** — Long trip names overflow on narrow screens

#### Interaction & Feedback
1. **Section collapse is subtle** — Chevron rotation is small, users miss it
2. **No widget drag-and-drop** — Can't rearrange widgets in desired order
3. **More menu (⋯) is hidden** — Not obvious users can access settings/import/reset
4. **Plan New Trip button is aggressive** — Pulsing red-orange gradient draws too much attention
5. **No onboarding tour** — New users see 11 empty widget slots
6. **Widget click ambiguity** — Not clear that clicking opens full panel
7. **No quick customize** — Must navigate to Widgets panel to change layout

#### Information Architecture
1. **20 widget slots is overwhelming** — Most users only need 6-8 widgets
2. **No widget recommendations** — Users don't know which widgets are useful
3. **Duplicate information** — Weather appears in hero chip + conditions widget + briefing card
4. **Stats are passive** — Lifetime stats just show numbers, no context or goals
5. **No progress indicators** — Users don't know if they're "done" setting up
6. **Last adventure is empty for new users** — Shows empty state with no guidance

#### Technical Issues
1. **Multiple mount passes** — mountProfile + mountSlots called sequentially, redundant work
2. **WidgetRegistry coupling** — Dashboard depends on WidgetRegistry being available
3. **localStorage reads on every arrange** — No caching of visibility overrides
4. **Event listener stacking risk** — Hero dropdown uses document-level listeners
5. **No error boundaries** — Widget mount failures show blank slots
6. **Memory leaks** — Widget slots not properly unmounted on view change

---

## Quick Wins

### 1. Simplify Hero Section (Effort: 2 hours)

**Problem:** 7+ chips + 3 actions + greeting creates visual overload.

**Solution:**
- Show only 3-4 key chips by default (trip status, distance, days remaining)
- Hide secondary chips behind "Show more" expander
- Reduce action buttons to 2 (primary + secondary)

**HTML:**
```html
<div class="dashboard-hero-meta" role="group" aria-label="Trip status chips">
  <!-- Primary chips (always visible) -->
  <span class="dashboard-chip dashboard-trip-chip" hidden>
    <span class="dot"></span>
    <span data-bind="active-trip-chip">Active trip</span>
  </span>
  <span class="dashboard-chip dashboard-dist-chip">
    <span class="emoji" aria-hidden="true">🏔️</span>
    <span class="num" data-bind="total-km">0</span>
    <span data-i18n="dashboard.hero.chip.tracker"></span>
  </span>
  
  <!-- Secondary chips (hidden behind expander) -->
  <button type="button" class="dashboard-chip-expand" id="hero-chips-expand" aria-expanded="false">
    +4 more
  </button>
</div>
```

**CSS:**
```css
.dashboard-hero-meta {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 8px;
}

.dashboard-chip-expand {
  background: rgba(255, 255, 255, 0.04);
  border: 1px dashed rgba(255, 255, 255, 0.15);
  border-radius: 20px;
  padding: 4px 10px;
  font-size: 10px;
  font-weight: 700;
  color: var(--text-tertiary);
  cursor: pointer;
  transition: all 0.15s;
}

.dashboard-chip-expand:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-secondary);
}
```

**Impact:** Reduced cognitive load, clearer primary actions.

---

### 2. Add Widget Loading Skeletons (Effort: 2 hours)

**Problem:** Empty widget slots appear broken while content loads.

**Solution:**
- Show skeleton placeholder matching widget dimensions
- Shimmer animation indicates loading state
- Fade out skeleton, fade in widget

**CSS:**
```css
.dashboard-widget-grid > .widget[data-loading="true"] {
  position: relative;
  min-height: 160px;
  background: linear-gradient(90deg, 
    rgba(255, 255, 255, 0.02) 25%, 
    rgba(255, 255, 255, 0.05) 50%, 
    rgba(255, 255, 255, 0.02) 75%);
  background-size: 200% 100%;
  animation: dw-shimmer 1.5s infinite;
  border-radius: var(--radius-md);
  border: 1px dashed rgba(255, 255, 255, 0.08);
}

.dashboard-widget-grid > .widget[data-loading="true"]::before {
  content: '';
  position: absolute;
  inset: 0;
  background: 
    linear-gradient(180deg, rgba(255,255,255,0.03) 0%, transparent 40%, transparent 60%, rgba(255,255,255,0.03) 100%);
  border-radius: var(--radius-md);
}

@keyframes dw-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
```

**JavaScript:**
```javascript
// In widget mount function:
function mountWidget(slotEl, widget) {
  slotEl.setAttribute('data-loading', 'true');
  
  // Simulate async load
  setTimeout(function() {
    slotEl.innerHTML = widget.render();
    slotEl.removeAttribute('data-loading');
  }, 300);
}
```

**Impact:** Perceived performance improves, app feels more polished.

---

### 3. Improve Widget Grid Visual Hierarchy (Effort: 2 hours)

**Problem:** All widgets look the same. No distinction between primary and secondary.

**Solution:**
- Focus grid widgets have full opacity + subtle top accent
- Secondary grid widgets have 0.85 opacity + muted border
- Hover increases opacity to 1.0

**CSS:**
```css
#dw-focus-grid .widget {
  opacity: 1;
  border-top: 2px solid var(--widget-accent, var(--accent));
}

#dw-secondary-grid .widget {
  opacity: 0.85;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  transition: opacity 0.2s;
}

#dw-secondary-grid .widget:hover {
  opacity: 1;
  border-top-color: var(--widget-accent, var(--accent));
}

/* Section collapse indicator — larger chevron + count badge emphasis */
.dw-section-head {
  cursor: pointer;
  user-select: none;
  padding: 6px 14px 6px 14px;
  border-radius: var(--radius-sm);
  transition: background 0.15s;
}

.dw-section-head:hover {
  background: rgba(255, 255, 255, 0.04);
}

.dw-chevron {
  font-size: 14px;
  opacity: 0.5;
  transition: transform 0.25s ease, opacity 0.2s;
}

.dw-section-head:hover .dw-chevron {
  opacity: 1;
}
```

**Impact:** Clearer visual hierarchy, secondary widgets feel less prominent.

---

### 4. Add Widget Quick Customize (Effort: 3 hours)

**Problem:** Users must navigate to Widgets panel to change layout. No quick actions.

**Solution:**
- Add "Customize" button in canvas head (next to section headers)
- Dropdown shows widget list with on/off toggles
- Changes apply immediately without page reload

**HTML:**
```html
<div class="canvas-tools">
  <button type="button" class="canvas-tool-btn" id="dw-customize-btn" title="Customize dashboard">
    ⚙️ Customize
  </button>
  <div class="dw-customize-dropdown" id="dw-customize-dropdown" style="display:none;">
    <div class="dw-customize-header">
      <span>Show widgets</span>
      <button type="button" class="dw-customize-close" id="dw-customize-close">✕</button>
    </div>
    <div class="dw-customize-list" id="dw-customize-list">
      <!-- Dynamically populated -->
    </div>
  </div>
</div>
```

**CSS:**
```css
.canvas-tools {
  display: flex;
  align-items: center;
  gap: 4px;
}

.canvas-tool-btn {
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: var(--text-secondary);
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;
  white-space: nowrap;
}

.canvas-tool-btn:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-primary);
}

.dw-customize-dropdown {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: 240px;
  max-height: 360px;
  overflow-y: auto;
  background: rgba(15, 23, 42, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: var(--radius-md);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
  z-index: 100;
  padding: 8px;
}

.dw-customize-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dw-customize-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: transparent;
  border: none;
  color: var(--text-primary);
  font-size: 11px;
  cursor: pointer;
  transition: background 0.15s;
}

.dw-customize-item:hover {
  background: rgba(255, 255, 255, 0.06);
}

.dw-customize-toggle {
  width: 32px;
  height: 18px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.15);
  position: relative;
  cursor: pointer;
  transition: all 0.2s;
  flex-shrink: 0;
}

.dw-customize-toggle.on {
  background: rgba(6, 182, 212, 0.3);
  border-color: rgba(6, 182, 212, 0.5);
}

.dw-customize-toggle::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--text-secondary);
  transition: transform 0.2s, background 0.2s;
}

.dw-customize-toggle.on::after {
  transform: translateX(14px);
  background: var(--accent);
}
```

**Impact:** Users customize dashboard in seconds, no navigation required.

---

### 5. Add Widget Recommendations (Effort: 3 hours)

**Problem:** New users don't know which widgets to enable. 20 empty slots are intimidating.

**Solution:**
- On first visit, highlight 3-4 recommended widgets with a glow/badge
- Recommendations based on user profile (new vs returning, active trip)
- Show tooltip on hover explaining why it's recommended

**JavaScript:**
```javascript
function _getWidgetRecommendations(profile) {
  var recs = [];
  
  if (profile === 'at-dashboard-welcome') {
    recs.push({ slot: 'slot-conditions', reason: 'See weather for your trips' });
    recs.push({ slot: 'slot-inspiration', reason: 'Get inspired for your first adventure' });
    recs.push({ slot: 'slot-tips', reason: 'Essential gear tips' });
  } else if (profile === 'at-dashboard-returning') {
    recs.push({ slot: 'slot-last-adventure', reason: 'Your latest trip summary' });
    recs.push({ slot: 'slot-stats', reason: 'Track your progress' });
    recs.push({ slot: 'slot-history', reason: 'Recent activity' });
  } else if (profile === 'at-dashboard-active') {
    recs.push({ slot: 'slot-trip-prep', reason: 'Prepare for your active trip' });
    recs.push({ slot: 'slot-gear-checklist', reason: 'Pack list for this trip' });
  }
  
  return recs;
}

function _applyWidgetRecommendations(recs) {
  recs.forEach(function(rec) {
    var slot = document.getElementById(rec.slot);
    if (!slot) return;
    
    slot.classList.add('widget-recommended');
    slot.setAttribute('title', rec.reason);
    
    // Add badge
    var badge = document.createElement('div');
    badge.className = 'widget-rec-badge';
    badge.textContent = '★ Recommended';
    slot.querySelector('.widget').appendChild(badge);
  });
}
```

**CSS:**
```css
.widget-recommended {
  position: relative;
}

.widget-recommended::before {
  content: '';
  position: absolute;
  inset: -2px;
  border-radius: var(--radius-lg);
  background: linear-gradient(135deg, rgba(6, 182, 212, 0.2), rgba(167, 139, 250, 0.2));
  opacity: 0.6;
  animation: rec-pulse 2s infinite ease-in-out;
  z-index: -1;
}

.widget-rec-badge {
  position: absolute;
  top: 8px;
  right: 8px;
  padding: 3px 8px;
  background: rgba(245, 158, 11, 0.2);
  border: 1px solid rgba(245, 158, 11, 0.4);
  border-radius: 6px;
  font-size: 9px;
  font-weight: 800;
  color: var(--warning);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

@keyframes rec-pulse {
  0%, 100% { opacity: 0.4; }
  50% { opacity: 0.8; }
}
```

**Impact:** Users discover valuable widgets faster, reduced empty state frustration.

---

### 6. Improve Empty State Guidance (Effort: 2 hours)

**Problem:** When all widgets are hidden, the empty state message is generic and unhelpful.

**Solution:**
- Show contextual message based on why widgets are hidden
- Provide one-click actions to fix (enable widgets, load defaults, run onboarding)
- Add illustration (SVG) for visual appeal

**HTML:**
```html
<div class="dw-empty-state" id="dw-empty-state-msg" role="status" style="display:none;">
  <div class="dw-empty-icon">
    <svg viewBox="0 0 64 64" width="64" height="64">
      <rect x="8" y="8" width="48" height="48" rx="8" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="2"/>
      <rect x="16" y="16" width="32" height="32" rx="4" fill="rgba(6,182,212,0.1)" stroke="rgba(6,182,212,0.3)" stroke-width="1.5"/>
      <line x1="24" y1="28" x2="40" y2="28" stroke="rgba(255,255,255,0.2)" stroke-width="2"/>
      <line x1="24" y1="36" x2="36" y2="36" stroke="rgba(255,255,255,0.2)" stroke-width="2"/>
    </svg>
  </div>
  <h3 class="dw-empty-title">Your dashboard is empty</h3>
  <p class="dw-empty-text">
    {% if plugins_disabled %}
      Some plugins are disabled. Enable them in Settings to see widgets here.
    {% elif all_hidden %}
      All widgets are hidden. Enable widgets to personalize your dashboard.
    {% else %}
      No widgets to show. Add your first trip to get started.
    {% endif %}
  </p>
  <div class="dw-empty-actions">
    <button class="dw-empty-cta primary" onclick="globalRightInspector.mountPanel('widgets')">
      ⚙️ Manage Widgets
    </button>
    <button class="dw-empty-cta secondary" onclick="globalShowPanel('settings')">
      🔧 Plugin Settings
    </button>
  </div>
</div>
```

**CSS:**
```css
.dw-empty-state {
  padding: 48px 24px;
  text-align: center;
  max-width: 480px;
  margin: 40px auto;
}

.dw-empty-icon {
  margin-bottom: 16px;
  opacity: 0.6;
}

.dw-empty-title {
  font-family: 'Sora', sans-serif;
  font-weight: 800;
  font-size: 18px;
  color: var(--text-primary);
  margin: 0 0 8px;
}

.dw-empty-text {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.6;
  margin: 0 0 20px;
}

.dw-empty-actions {
  display: flex;
  gap: 10px;
  justify-content: center;
  flex-wrap: wrap;
}

.dw-empty-cta {
  padding: 10px 18px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;
}

.dw-empty-cta.primary {
  background: rgba(6, 182, 212, 0.18);
  border: 1px solid rgba(6, 182, 212, 0.4);
  color: var(--accent);
}

.dw-empty-cta.secondary {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: var(--text-secondary);
}

.dw-empty-cta:hover {
  transform: translateY(-1px);
}
```

**Impact:** Users understand why dashboard is empty and know how to fix it.

---

## Medium-Term Enhancements

### 7. Drag-and-Drop Widget Reordering (Effort: 4 hours)

**Problem:** Can't rearrange widgets. Must rely on profile-based priority system.

**Solution:**
- Drag widgets to reorder within focus/secondary grids
- Drop zones highlight during drag
- Save order to localStorage

```javascript
function _initWidgetDragDrop() {
  var grids = document.querySelectorAll('.dashboard-widget-grid');
  
  grids.forEach(function(grid) {
    var dragSrc = null;
    
    grid.addEventListener('dragstart', function(e) {
      dragSrc = e.target.closest('[data-widget]');
      if (!dragSrc) return;
      e.dataTransfer.effectAllowed = 'move';
      dragSrc.style.opacity = '0.4';
    });
    
    grid.addEventListener('dragend', function(e) {
      if (dragSrc) dragSrc.style.opacity = '';
      _saveWidgetOrder(grid);
    });
    
    grid.addEventListener('dragover', function(e) {
      e.preventDefault();
      var target = e.target.closest('[data-widget]');
      if (!target || target === dragSrc) return;
      
      target.style.borderTop = '2px solid var(--accent)';
    });
    
    grid.addEventListener('dragleave', function(e) {
      var target = e.target.closest('[data-widget]');
      if (target) target.style.borderTop = '';
    });
    
    grid.addEventListener('drop', function(e) {
      e.preventDefault();
      var target = e.target.closest('[data-widget]');
      if (!target || !dragSrc || target === dragSrc) return;
      
      // Swap positions
      var allSlots = Array.from(grid.querySelectorAll('[data-widget]'));
      var srcIdx = allSlots.indexOf(dragSrc);
      var tgtIdx = allSlots.indexOf(target);
      
      if (srcIdx < tgtIdx) {
        grid.insertBefore(dragSrc, target.nextSibling);
      } else {
        grid.insertBefore(dragSrc, target);
      }
      
      target.style.borderTop = '';
    });
  });
}
```

---

### 8. Widget Pinning (Effort: 2 hours)

**Problem:** Widgets move between focus/secondary based on profile. Users can't lock favorites.

**Solution:**
- Add pin icon to widget header (appears on hover)
- Pinned widgets stay in focus grid regardless of profile
- Persist pin state to localStorage

```javascript
function _toggleWidgetPin(slotId) {
  var vis = _loadVis();
  vis[slotId] = vis[slotId] || {};
  vis[slotId].pinned = !vis[slotId].pinned;
  _saveVis(vis);
  globalArrangeDashboardWidgets();
}

// In widget header HTML:
<div class="widget-pin" data-widget-pin title="Pin to Focus">
  📌
</div>
```

---

### 9. Dashboard Layout Templates (Effort: 4 hours)

**Problem:** Users can't save/share dashboard configurations.

**Solution:**
- Save current layout as template (name + widget order + visibility)
- Browse preset templates (Minimal, Performance, Weather-focused, etc.)
- Apply template with one click

```javascript
var DASHBOARD_TEMPLATES = {
  'minimal': {
    name: 'Minimal',
    widgets: ['slot-conditions', 'slot-stats', 'slot-inspiration'],
    description: '3 essential widgets'
  },
  'performance': {
    name: 'Performance',
    widgets: ['slot-stats', 'slot-gear-checklist', 'slot-gear-closet', 'slot-last-adventure'],
    description: 'Track your progress'
  },
  'weather': {
    name: 'Weather Focus',
    widgets: ['slot-conditions', 'slot-skyline', 'slot-lunar-phase', 'slot-map'],
    description: 'All weather data'
  }
};
```

---

### 10. Widget Data Refresh Indicators (Effort: 2 hours)

**Problem:** Users don't know if widget data is fresh or stale.

**Solution:**
- Show "Updated X min ago" in widget footer
- Pulsing dot indicates live data
- Spinner during refresh

```css
.widget-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.04);
  font-size: 9px;
  color: var(--text-tertiary);
}

.widget-updated {
  display: flex;
  align-items: center;
  gap: 4px;
}

.widget-updated .dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--success);
  box-shadow: 0 0 6px rgba(16, 185, 129, 0.6);
  animation: live-pulse 2s infinite;
}

@keyframes live-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}
```

---

### 11. Context-Aware Widget Suggestions (Effort: 4 hours)

**Vision:** Dashboard recommends widgets based on trip context.

**Examples:**
- Active trip in progress → show TripPrep, GearChecklist
- Winter trip → show LunarPhase, SkyTimeline
- No recent activity → show LastAdventure, Tips

---

### 12. Widget Snapshots / Sharing (Effort: 3 hours)

**Vision:** Share dashboard configuration as image or link.

**Features:**
- Screenshot of dashboard (html2canvas)
- Shareable link with widget configuration
- Embed in trip report

---

## Long-Term Vision

### 13. AI-Powered Dashboard Layout

**Vision:** Dashboard arranges itself based on usage patterns.

**Algorithm:**
- Track widget interaction frequency
- Move frequently-used widgets to focus grid
- Suggest removing unused widgets

### 14. Multi-Dashboard Support

**Vision:** Create multiple dashboards for different contexts.

**Examples:**
- "Planning" dashboard (trip designer, conditions, inspiration)
- "Active Trip" dashboard (map, timer, gear, journal)
- "Post-Trip" dashboard (summary, photos, stats)

### 15. Collaborative Dashboards

**Vision:** Share dashboard with trip members.

**Features:**
- Real-time sync of widget states
- Comments/annotations on widgets
- @mentions to draw attention

---

## Accessibility Improvements

### 16. Keyboard Navigation for Widget Grid

```javascript
grid.addEventListener('keydown', function(e) {
  if (!e.key.startsWith('Arrow')) return;
  
  var widgets = Array.from(grid.querySelectorAll('[data-widget]'));
  var current = widgets.indexOf(document.activeElement.closest('[data-widget]'));
  if (current === -1) return;
  
  var cols = 3; // grid columns
  var next;
  
  if (e.key === 'ArrowRight') next = Math.min(current + 1, widgets.length - 1);
  if (e.key === 'ArrowLeft') next = Math.max(current - 1, 0);
  if (e.key === 'ArrowDown') next = Math.min(current + cols, widgets.length - 1);
  if (e.key === 'ArrowUp') next = Math.max(current - cols, 0);
  
  e.preventDefault();
  widgets[next].focus();
});
```

### 17. Focus Management for Section Collapse

```javascript
focusHead.addEventListener('click', function() {
  // Toggle collapse
  wrap.classList.toggle('collapsed');
  
  // Move focus to first widget in section
  if (!wrap.classList.contains('collapsed')) {
    var firstWidget = focusGrid.querySelector('[data-widget]');
    if (firstWidget) firstWidget.focus();
  }
});
```

### 18. Screen Reader Announcements for Widget Changes

```javascript
var liveRegion = document.createElement('div');
liveRegion.setAttribute('aria-live', 'polite');
liveRegion.className = 'sr-only';
document.body.appendChild(liveRegion);

// Widget visibility change:
liveRegion.textContent = widgetName + ' widget ' + (visible ? 'enabled' : 'hidden');
```

---

## Performance Optimizations

### 19. Lazy Mount Non-Focus Widgets

**Problem:** All 20 widget slots mount immediately even if in secondary grid.

**Solution:**
- Mount only focus grid widgets on initial load
- Mount secondary grid widgets on first scroll into view
- Unmount widgets when section collapsed

```javascript
function _lazyMountSecondary() {
  var secGrid = document.getElementById('dw-secondary-grid');
  if (!secGrid || secGrid.dataset.lazyMounted === 'true') return;
  
  var observer = new IntersectionObserver(function(entries) {
    entries.forEach(function(entry) {
      if (entry.isIntersecting) {
        // Mount widgets
        WidgetRegistry.mountSlots(secGrid, { locale: detectLocale() });
        secGrid.dataset.lazyMounted = 'true';
        observer.disconnect();
      }
    });
  });
  
  observer.observe(secGrid);
}
```

### 20. Debounce Section Collapse

```javascript
var collapseTimer;
focusHead.addEventListener('click', function() {
  clearTimeout(collapseTimer);
  collapseTimer = setTimeout(function() {
    wrap.classList.toggle('collapsed');
    _saveDwCollapse();
  }, 100);
});
```

---

## Feature Roadmap

### Phase 1: Polish (2 weeks)
- [x] Simplify hero section (reduce chip clutter)
- [x] Add widget loading skeletons
- [x] Improve grid visual hierarchy
- [x] Add quick customize dropdown
- [x] Add widget recommendations for new users
- [x] Improve empty state guidance

### Phase 2: Customization (3 weeks)
- [ ] Drag-and-drop widget reordering
- [ ] Widget pinning
- [ ] Dashboard layout templates
- [ ] Widget data refresh indicators

### Phase 3: Intelligence (4 weeks)
- [ ] Context-aware widget suggestions
- [ ] Usage-based widget prioritization
- [ ] Smart empty state messages
- [ ] Widget snapshots/sharing

### Phase 4: Advanced (6 weeks)
- [ ] AI-powered layout optimization
- [ ] Multi-dashboard support
- [ ] Collaborative dashboards
- [ ] Widget marketplace

---

## Success Metrics

### Quantitative
- **Dashboard load time:** Target < 1.5s to first paint
- **Widget mount time:** Target < 500ms per widget
- **Section collapse usage:** Target > 40% of users collapse sections
- **Customize usage:** Target > 25% of users open customize dropdown
- **Widget recommendation CTR:** Target > 30% click on recommended widgets

### Qualitative
- **User interviews:** "I can find everything I need quickly"
- **Support tickets:** Reduce "dashboard setup" questions by 35%
- **NPS score:** Dashboard satisfaction > 8/10
- **Feature discovery:** > 70% users interact with ≥5 widgets

---

## Appendix: Design Inspiration

### References
- **Linear** — Clean dashboard, collapsible sections
- **Notion** — Drag-and-drop page reordering
- **Raycast** — Quick customization, widget recommendations
- **Dashboard Examples** — Grid layouts, visual hierarchy

### Competitor Analysis
| Feature | Linear | Notion | Raycast | This Project |
|---------|--------|--------|---------|--------------|
| Drag-and-drop | ✅ | ✅ | ❌ | ❌ TODO |
| Layout templates | ❌ | ❌ | ❌ | ❌ TODO |
| Widget recommendations | ❌ | ❌ | ✅ | ❌ TODO |
| Quick customize | ❌ | ✅ | ✅ | ❌ TODO |
| Loading skeletons | ✅ | ✅ | ✅ | ❌ TODO |
| Collapsible sections | ✅ | ✅ | ❌ | ✅ |

---

**Next Steps:**
1. Review this document with the team
2. Prioritize Phase 1 items for immediate sprint
3. Run usability test with 5 users to validate pain points
4. Create Figma prototypes for hero simplification
5. Instrument analytics for widget interaction tracking

**Cross-reference:** proposal/widget_panel_uiux_improvements.md, proposal/active_trip_uiux_improvements.md, proposal/gear_closet_uiux_improvements.md