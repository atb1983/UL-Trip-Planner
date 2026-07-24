# Gear Optimizer Panel UI/UX Improvements & Feature Suggestions

**Date:** 2026-07-24  
**Scope:** `src/panels/GearOptimizerPanel.mjs`  
**Goal:** Transform the gear optimizer from a stats display into an actionable weight optimization tool

---

## Table of Contents
1. [Current State Assessment](#current-state-assessment)
2. [Quick Wins (Low Effort, High Impact)](#quick-wins)
3. [Medium-Term Enhancements](#medium-term-enhancements)
4. [Long-Term Vision](#long-term-vision)
5. [Accessibility Improvements](#accessibility-improvements)
6. Performance Optimizations](#performance-optimizations)
7. [Feature Roadmap](#feature-roadmap)

---

## Current State Assessment

### What's Working Well ✅
- **Stats summary** — Shows total items, weight, and categories at a glance
- **Category breakdown** — Progress bars show top 5 categories by count
- **Dual view modes** — Condensed (inspector) and fullscreen view
- **Designing context support** — Back to Trip Designer button when in design mode
- **Server-side rendering** — Rules HTML fetched via RPC (getGearLogicHtml)
- **Empty state handling** — Shows message when no gear in closet
- **Action CTAs** — "Open Full Rules Engine" and "Add Custom Packing Rule"

### Pain Points Identified 🔍

#### Visual & Layout
1. **Fullscreen is a placeholder** — Shows "Rules Engine Under Reconstruction" with no actual functionality
2. **Excessive inline styles** — Same pattern as Gear Closet, hard to maintain
3. **Basic stats only** — Just counts and totals, no actionable insights
4. **Category breakdown is static** — Can't interact with categories to see items
5. **No weight classification** — Doesn't show if pack is ultralight/lightweight/traditional
6. **Empty space in fullscreen** — Large placeholder with no useful content
7. **Condensed view is just stats** — Doesn't guide user on what to optimize

#### Interaction & Feedback
1. **"Open Full Rules Engine" is misleading** — Button just adds fullscreen class, shows same placeholder
2. **No optimization suggestions** — Doesn't tell user what to change
3. **Can't apply rules** — Rules engine is under reconstruction, no way to use it
4. **No weight target setting** — Can't set a goal (e.g., "under 4.5kg")
5. **Category bars aren't clickable** — Can't drill down to see items in category
6. **No export/share** — Can't save or share optimization plan
7. **Progress tracking missing** — Can't see weight reduction over time

#### Information Architecture
1. **Rules engine disconnected** — Full view shows placeholder, not actual rules
2. **No context** — Doesn't show current pack weight vs target
3. **Missing priorities** — Doesn't highlight heaviest items to remove/replace
4. **No savings calculator** — Can't see impact of changes before applying
5. **Gear closet integration missing** — Can't edit items directly from optimizer
6. **Trip context ignored** — Doesn't consider trip duration/season for optimization

#### Technical Issues
1. **No client-side fallback** — `_renderRulesClientFallback()` returns false always
2. **Error state is basic** — Shows generic "Failed to load" message
3. **RPC errors silent** — Console warning but no user-facing error
4. **No caching** — Re-fetches rules on every mount
5. **Memory leaks** — No cleanup of event listeners or intervals
6. **Tight coupling** — Depends on `window.GearRepository` and `window.API`

---

## Quick Wins

### 1. Add Weight Classification Badge (Effort: 1 hour)

**Problem:** User doesn't know if their pack is ultralight, lightweight, or traditional.

**Solution:**
- Add classification badge based on base pack weight
- Color-coded: green (<4.5kg), yellow (<9kg), red (>9kg)
- Show in both condensed and fullscreen views

**HTML:**
```html
<div class="go-classification" id="go-classification">
  <span class="go-class-badge" id="go-class-badge">🟢 Super Ultralight</span>
  <span class="go-class-target">Target: <4.5 kg</span>
</div>
```

**CSS:**
```css
.go-classification {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  background: rgba(16, 185, 129, 0.08);
  border: 1px solid rgba(16, 185, 129, 0.2);
  border-radius: 10px;
  margin-bottom: 12px;
}

.go-class-badge {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.go-class-badge.super-ul {
  color: var(--success);
  background: rgba(16, 185, 129, 0.15);
  padding: 3px 10px;
  border-radius: 20px;
}

.go-class-badge.lightweight {
  color: var(--warning);
  background: rgba(245, 158, 11, 0.15);
  padding: 3px 10px;
  border-radius: 20px;
}

.go-class-badge.traditional {
  color: #ef4444;
  background: rgba(239, 68, 68, 0.15);
  padding: 3px 10px;
  border-radius: 20px;
}

.go-class-target {
  font-size: 10px;
  color: var(--text-tertiary);
  font-weight: 600;
}
```

**JavaScript:**
```javascript
function _getWeightClassification(baseWeightGrams) {
  if (baseWeightGrams < 4500) return { cls: 'super-ul', label: '🟢 Super Ultralight', target: '4.5 kg' };
  if (baseWeightGrams < 9000) return { cls: 'lightweight', label: '🟡 Lightweight', target: '9.0 kg' };
  return { cls: 'traditional', label: '🔴 Traditional', target: 'Reduce base weight' };
}

// Apply to badge:
var classification = _getWeightClassification(packWeight);
var badge = document.getElementById('go-class-badge');
if (badge) {
  badge.className = 'go-class-badge ' + classification.cls;
  badge.textContent = classification.label;
}
```

**Impact:** User immediately understands their pack weight category.

---

### 2. Add Optimization Recommendations (Effort: 3 hours)

**Problem:** No actionable advice. User sees stats but doesn't know how to improve.

**Solution:**
- Analyze gear list for optimization opportunities
- Show top 3 recommendations with estimated savings
- Link to gear closet to make changes

**HTML:**
```html
<div class="go-recommendations" id="go-recommendations">
  <div class="go-rec-header">
    <span class="go-rec-title">💡 Optimization Tips</span>
    <span class="go-rec-savings" id="go-rec-potential-savings">Potential: -1.2 kg</span>
  </div>
  <div class="go-rec-list" id="go-rec-list">
    <!-- Dynamically populated -->
  </div>
</div>
```

**CSS:**
```css
.go-recommendations {
  background: rgba(6, 182, 212, 0.05);
  border: 1px solid rgba(6, 182, 212, 0.15);
  border-radius: 12px;
  padding: 12px;
  margin-bottom: 14px;
}

.go-rec-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.go-rec-title {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-primary);
}

.go-rec-savings {
  font-size: 11px;
  font-weight: 800;
  color: var(--success);
  background: rgba(16, 185, 129, 0.15);
  padding: 3px 8px;
  border-radius: 6px;
}

.go-rec-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  background: rgba(255, 255, 255, 0.02);
  border: 1px solid rgba(255, 255, 255, 0.04);
  border-radius: 8px;
  margin-bottom: 6px;
  cursor: pointer;
  transition: all 0.15s;
}

.go-rec-item:hover {
  background: rgba(6, 182, 212, 0.08);
  border-color: rgba(6, 182, 212, 0.2);
  transform: translateX(2px);
}

.go-rec-item:last-child {
  margin-bottom: 0;
}

.go-rec-icon {
  font-size: 18px;
  flex-shrink: 0;
}

.go-rec-body {
  flex: 1;
  min-width: 0;
}

.go-rec-action {
  font-size: 10px;
  font-weight: 700;
  color: var(--text-secondary);
  margin-top: 2px;
}

.go-rec-save {
  font-size: 11px;
  font-weight: 800;
  color: var(--success);
  white-space: nowrap;
}
```

**JavaScript:**
```javascript
function _getOptimizationRecommendations(items) {
  var recs = [];
  var totalSavings = 0;
  
  // Find heaviest items
  var heaviest = items
    .filter(function(x) { return x.weight > 500; })
    .sort(function(a, b) { return b.weight - a.weight; })
    .slice(0, 3);
  
  heaviest.forEach(function(item) {
    var lighterAlternative = _findLighterAlternative(item);
    if (lighterAlternative) {
      var savings = item.weight - lighterAlternative.weight;
      totalSavings += savings;
      recs.push({
        icon: '⚖️',
        title: 'Replace ' + item.name,
        action: lighterAlternative.name + ' (' + lighterAlternative.weight + 'g)',
        savings: savings,
        item: item,
        alternative: lighterAlternative
      });
    }
  });
  
  // Check for consumables that could be shared
  var consumables = items.filter(function(x) { return x.isConsumable; });
  if (consumables.length > 2) {
    recs.push({
      icon: '👥',
      title: 'Share consumables',
      action: 'Split water/food with partner',
      savings: consumables.reduce(function(s, i) { return s + i.weight; }, 0) * 0.5
    });
  }
  
  return { recs: recs.slice(0, 3), totalSavings: totalSavings };
}

function _renderRecommendations(container, recs, totalSavings) {
  if (!recs.length) {
    container.innerHTML = '<div class="go-rec-empty">Pack looks optimized! 🎉</div>';
    return;
  }
  
  var html = '';
  recs.forEach(function(rec) {
    html += '<div class="go-rec-item" data-rec-idx="' + rec.idx + '">'
      + '<div class="go-rec-icon">' + rec.icon + '</div>'
      + '<div class="go-rec-body">'
      + '<div style="font-size:11px;font-weight:700;color:var(--text-primary);">' + rec.title + '</div>'
      + '<div class="go-rec-action">' + rec.action + '</div>'
      + '</div>'
      + '<div class="go-rec-save">-' + rec.savings + 'g</div>'
      + '</div>';
  });
  
  container.innerHTML = html;
}
```

**Impact:** User gets actionable advice, sees tangible weight savings.

---

### 3. Extract Inline Styles to CSS (Effort: 2 hours)

**Problem:** ~80% of styles are inline, impossible to maintain or theme.

**Solution:**
- Create `GearOptimizerPanel.css` with extracted classes
- Use CSS custom properties
- Keep only dynamic styles inline

**CSS:**
```css
.go-panel {
  font-family: var(--font-inter, 'Inter', sans-serif);
  padding: 12px;
}

.go-header {
  padding: 14px 16px;
  background: linear-gradient(135deg, rgba(6,182,212,0.12), rgba(168,85,247,0.08));
  border: 1px solid rgba(6,182,212,0.25);
  border-radius: 14px;
  margin-bottom: 14px;
}

.go-header-icon {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: rgba(6,182,212,0.2);
  border: 1px solid rgba(6,182,212,0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  flex-shrink: 0;
}

.go-title {
  font-size: 15px;
  font-weight: 800;
  color: var(--text-primary);
  font-family: var(--font-outfit, 'Outfit', sans-serif);
  margin: 0;
}

.go-subtitle {
  font-size: 11px;
  color: var(--text-secondary);
  margin: 2px 0 0;
}

.go-stats-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-bottom: 14px;
}

.go-stat-tile {
  background: rgba(255,255,255,0.03);
  border: 1px solid rgba(255,255,255,0.06);
  border-radius: 10px;
  padding: 10px;
  text-align: center;
}

.go-stat-value {
  font-size: 16px;
  font-weight: 800;
  color: var(--text-primary);
  font-family: var(--font-outfit, 'Outfit', sans-serif);
}

.go-stat-label {
  font-size: 10px;
  color: var(--text-secondary);
  margin-top: 2px;
}
```

**Impact:** Maintainability improves, theming possible.

---

### 4. Add Weight Target Setting (Effort: 2 hours)

**Problem:** No way to set a weight goal. Can't track progress toward target.

**Solution:**
- Add target weight input in condensed view
- Show progress bar toward target
- Celebrate when target is met

**HTML:**
```html
<div class="go-target" id="go-target">
  <div class="go-target-header">
    <span class="go-target-label">🎯 Weight Target</span>
    <button class="go-target-edit" id="go-target-edit">Edit</button>
  </div>
  <div class="go-target-body">
    <div class="go-target-input" id="go-target-input">
      <input type="number" id="go-target-weight" value="4.5" step="0.1" min="0" />
      <span>kg</span>
    </div>
    <div class="go-target-progress" id="go-target-progress">
      <div class="go-target-bar">
        <div class="go-target-fill" id="go-target-fill" style="width: 75%;"></div>
      </div>
      <div class="go-target-status">4.2 kg of 4.5 kg</div>
    </div>
  </div>
</div>
```

**JavaScript:**
```javascript
var GO_TARGET_KEY = 'go_weight_target';

function _loadWeightTarget() {
  try {
    var raw = localStorage.getItem(GO_TARGET_KEY);
    if (raw) return parseFloat(raw);
  } catch (_) {}
  return 4500; // default 4.5kg in grams
}

function _saveWeightTarget(grams) {
  try {
    localStorage.setItem(GO_TARGET_KEY, String(grams));
  } catch (_) {}
}

function _updateProgressBar(currentWeight, targetWeight) {
  var pct = Math.min(100, Math.round((currentWeight / targetWeight) * 100));
  var fill = document.getElementById('go-target-fill');
  var status = document.getElementById('go-target-status');
  
  if (fill) {
    fill.style.width = pct + '%';
    fill.style.background = pct <= 100 
      ? 'linear-gradient(90deg, #10b981, #06b6d4)' 
      : 'linear-gradient(90deg, #f59e0b, #ef4444)';
  }
  
  if (status) {
    status.textContent = (currentWeight / 1000).toFixed(1) + ' kg of ' + (targetWeight / 1000).toFixed(1) + ' kg';
  }
}
```

**Impact:** User has clear goal, can track optimization progress.

---

### 5. Add Category Drill-Down (Effort: 2 hours)

**Problem:** Category bars show count but can't see which items are in category.

**Solution:**
- Click category bar to expand item list
- Show item names + weights
- Allow quick actions (edit/remove) from expanded view

**HTML:**
```html
<div class="go-category-drilldown" data-category="Shelter">
  <div class="go-cat-header" data-cat="Shelter">
    <span class="go-cat-name">⛺ Shelter</span>
    <span class="go-cat-count">5 items · 1.8 kg</span>
    <span class="go-cat-expand">▼</span>
  </div>
  <div class="go-cat-items" style="display:none;">
    <div class="go-cat-item">
      <span class="go-cat-item-name">Zpacks Duplex</span>
      <span class="go-cat-item-weight">680 g</span>
      <button class="go-cat-item-edit">Edit</button>
    </div>
    <!-- More items... -->
  </div>
</div>
```

**CSS:**
```css
.go-category-drilldown {
  margin-bottom: 8px;
  border: 1px solid rgba(255, 255, 255, 0.04);
  border-radius: 8px;
  overflow: hidden;
}

.go-cat-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: rgba(255, 255, 255, 0.02);
  cursor: pointer;
  transition: background 0.15s;
}

.go-cat-header:hover {
  background: rgba(255, 255, 255, 0.04);
}

.go-cat-name {
  flex: 1;
  font-size: 11px;
  font-weight: 700;
  color: var(--text-primary);
}

.go-cat-count {
  font-size: 10px;
  color: var(--text-tertiary);
  font-weight: 600;
}

.go-cat-expand {
  font-size: 10px;
  color: var(--text-tertiary);
  transition: transform 0.2s;
}

.go-category-drilldown.expanded .go-cat-expand {
  transform: rotate(180deg);
}

.go-cat-items {
  padding: 6px 10px;
  background: rgba(0, 0, 0, 0.2);
}

.go-cat-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px dashed rgba(255, 255, 255, 0.04);
}

.go-cat-item:last-child {
  border-bottom: none;
}

.go-cat-item-name {
  flex: 1;
  font-size: 11px;
  color: var(--text-secondary);
}

.go-cat-item-weight {
  font-size: 11px;
  font-weight: 800;
  color: var(--text-primary);
}

.go-cat-item-edit {
  padding: 3px 8px;
  border-radius: 4px;
  background: rgba(6, 182, 212, 0.1);
  border: 1px solid rgba(6, 182, 212, 0.3);
  color: var(--accent);
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
}
```

**JavaScript:**
```javascript
function _renderCategoryDrilldown(container, categories, items) {
  var html = '';
  
  categories.forEach(function(cat) {
    var catItems = items.filter(function(item) {
      return item.category === cat.name;
    });
    
    html += '<div class="go-category-drilldown" data-category="' + _esc(cat.name) + '">'
      + '<div class="go-cat-header" data-cat="' + _esc(cat.name) + '">'
      + '<span class="go-cat-name">' + cat.icon + ' ' + _esc(cat.name) + '</span>'
      + '<span class="go-cat-count">' + cat.count + ' items · ' + _fmtWeight(cat.totalWeight) + '</span>'
      + '<span class="go-cat-expand">▼</span>'
      + '</div>'
      + '<div class="go-cat-items" style="display:none;">';
    
    catItems.forEach(function(item) {
      html += '<div class="go-cat-item">'
        + '<span class="go-cat-item-name">' + _esc(item.name) + '</span>'
        + '<span class="go-cat-item-weight">' + _fmtWeight(item.weight) + '</span>'
        + '<button class="go-cat-item-edit" data-idx="' + item.idx + '">Edit</button>'
        + '</div>';
    });
    
    html += '</div></div>';
  });
  
  container.innerHTML = html;
  
  // Wire click handlers
  container.querySelectorAll('.go-cat-header').forEach(function(header) {
    header.addEventListener('click', function() {
      var drilldown = header.closest('.go-category-drilldown');
      var items = drilldown.querySelector('.go-cat-items');
      var isExpanded = items.style.display !== 'none';
      
      items.style.display = isExpanded ? 'none' : 'block';
      drilldown.classList.toggle('expanded', !isExpanded);
    });
  });
}
```

**Impact:** User can explore category contents without leaving optimizer.

---

### 6. Improve Empty State with Actionable Guidance (Effort: 1 hour)

**Problem:** Empty state shows generic message, no clear path forward.

**Solution:**
- Show specific reason why optimizer is empty
- Provide one-click actions to add gear
- Suggest importing sample gear

**HTML:**
```html
<div class="go-empty-state" id="go-empty-state">
  <div class="go-empty-icon">⚖️</div>
  <h3 class="go-empty-title">No gear to optimize</h3>
  <p class="go-empty-text">
    Add gear to your closet to see optimization suggestions.<br>
    Start with sample gear or import your own list.
  </p>
  <div class="go-empty-actions">
    <button class="go-empty-cta primary" onclick="globalImportDefaultGear()">
      ✨ Load Sample Gear
    </button>
    <button class="go-empty-cta secondary" onclick="globalOpenOnboardingImportDialog()">
      📥 Import CSV
    </button>
  </div>
  <div class="go-empty-hint">
    <strong>Pro tip:</strong> Start with 10-15 essential items, then add specialized gear for your trip.
  </div>
</div>
```

**CSS:**
```css
.go-empty-state {
  padding: 40px 24px;
  text-align: center;
  max-width: 420px;
  margin: 20px auto;
}

.go-empty-icon {
  font-size: 48px;
  margin-bottom: 12px;
  opacity: 0.5;
}

.go-empty-title {
  font-family: var(--font-outfit, 'Outfit', sans-serif);
  font-weight: 800;
  font-size: 16px;
  color: var(--text-primary);
  margin: 0 0 8px;
}

.go-empty-text {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.6;
  margin: 0 0 20px;
}

.go-empty-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
}

.go-empty-cta {
  padding: 10px 16px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;
}

.go-empty-cta.primary {
  background: rgba(16, 185, 129, 0.18);
  border: 1px solid rgba(16, 185, 129, 0.4);
  color: var(--success);
}

.go-empty-cta.secondary {
  background: rgba(6, 182, 212, 0.12);
  border: 1px solid rgba(6, 182, 212, 0.3);
  color: var(--accent);
}

.go-empty-hint {
  font-size: 10px;
  color: var(--text-tertiary);
  line-height: 1.5;
  padding: 10px;
  background: rgba(255, 255, 255, 0.02);
  border-radius: 8px;
  border: 1px dashed rgba(255, 255, 255, 0.08);
}
```

**Impact:** New users know exactly how to get started.

---

## Medium-Term Enhancements

### 7. Implement Rules Engine UI (Effort: 8 hours)

**Vision:** Replace placeholder with functional rules management interface.

**Features:**
- List all packing rules (temperature-based clothing swaps, sleep system adjustments)
- Enable/disable rules with toggles
- Edit rule parameters (temp thresholds, gear swaps)
- Add custom rules
- Import/export rule sets
- Preview rule impact (shows which items would swap)

**Data model:**
```javascript
var rules = [
  {
    id: 'rule-1',
    name: 'Cold weather jacket',
    condition: { tempMax: 5, tempMin: -10 },
    action: { add: ['Down Jacket'], remove: ['Rain Jacket'] },
    enabled: true,
    priority: 1
  },
  {
    id: 'rule-2',
    name: 'Hot weather layers',
    condition: { tempMin: 20 },
    action: { remove: ['Insulation Layer'] },
    enabled: true,
    priority: 2
  }
];
```

**UI:**
```html
<div class="go-rule" data-rule-id="rule-1">
  <div class="go-rule-header">
    <div class="go-rule-info">
      <span class="go-rule-name">🧥 Cold weather jacket</span>
      <span class="go-rule-condition">When temp ≤ 5°C</span>
    </div>
    <label class="go-rule-toggle">
      <input type="checkbox" checked />
      <span class="toggle-slider"></span>
    </label>
  </div>
  <div class="go-rule-actions">
    <div class="go-rule-action add">
      <span class="go-rule-action-label">Add:</span>
      <span class="go-rule-action-items">Down Jacket, Warm Hat</span>
    </div>
    <div class="go-rule-action remove">
      <span class="go-rule-action-label">Remove:</span>
      <span class="go-rule-action-items">Rain Jacket</span>
    </div>
  </div>
</div>
```

---

### 8. Add Weight Savings Calculator (Effort: 4 hours)

**Vision:** Interactive tool to see impact of gear changes before applying.

**Features:**
- Select items to remove/replace
- See real-time weight change
- Calculate cost per gram saved
- Show before/after comparison

```javascript
function _calculateSavings(currentItems, proposedChanges) {
  var currentWeight = currentItems.reduce(function(s, i) { return s + i.weight; }, 0);
  var newWeight = currentWeight;
  
  proposedChanges.removes.forEach(function(itemId) {
    var item = currentItems.find(function(i) { return i.id === itemId; });
    if (item) newWeight -= item.weight;
  });
  
  proposedChanges.adds.forEach(function(item) {
    newWeight += item.weight;
  });
  
  return {
    current: currentWeight,
    proposed: newWeight,
    savings: currentWeight - newWeight,
    savingsPct: Math.round((1 - newWeight / currentWeight) * 100)
  };
}
```

---

### 9. Add Packing Rules Templates (Effort: 3 hours)

**Vision:** Pre-built rule sets for common scenarios.

**Templates:**
- **Summer thru-hike** — Light layers, rain gear only
- **Winter camping** — Insulation, 4-season tent
- **Ultralight solo** — Minimal, multi-use items
- **Family camping** — Extra shelter, comfort items

```javascript
var RULE_TEMPLATES = {
  'summer-thru': {
    name: 'Summer Thru-Hike',
    rules: [...],
    expectedWeight: 3800,
    description: 'Lightweight layers for warm weather'
  }
};
```

---

### 10. Integration with Trip Designer (Effort: 4 hours)

**Vision:** Optimize gear for specific trip profile.

**Features:**
- Pull trip duration, season, activity from active draft
- Adjust recommendations based on trip type
- Generate trip-specific packing list
- Auto-apply rules for trip

---

## Long-Term Vision

### 11. AI-Powered Optimization Engine

**Vision:** Machine learning suggests optimal gear combinations.

**Algorithm:**
- Analyze 1000s of successful trip manifests
- Learn weight-saving patterns
- Suggest swaps based on trip similarity

### 12. Gear Lifecycle Tracking

**Vision:** Track gear wear and suggest replacements.

**Features:**
- Record item age, trips taken, conditions
- Predict failure points
- Suggest replacement timing

---

## Accessibility Improvements

### 13. Keyboard Navigation for Categories

```javascript
container.addEventListener('keydown', function(e) {
  if (!e.key.startsWith('Arrow')) return;
  
  var categories = Array.from(container.querySelectorAll('.go-category-drilldown'));
  var current = categories.indexOf(document.activeElement.closest('.go-category-drilldown'));
  if (current === -1) return;
  
  var next;
  if (e.key === 'ArrowDown') next = Math.min(current + 1, categories.length - 1);
  if (e.key === 'ArrowUp') next = Math.max(current - 1, 0);
  
  categories[next].querySelector('.go-cat-header').focus();
  e.preventDefault();
});
```

### 14. Screen Reader Announcements

```javascript
var liveRegion = document.createElement('div');
liveRegion.setAttribute('aria-live', 'polite');
liveRegion.className = 'sr-only';
document.body.appendChild(liveRegion);

// On recommendation update:
liveRegion.textContent = recs.length + ' optimization suggestions available. Potential savings: ' + totalSavings + ' grams.';
```

---

## Performance Optimizations

### 15. Debounce Rule Filtering

```javascript
var filterTimer;
searchInput.addEventListener('input', function() {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(function() {
    _applyRuleFilter(searchInput.value);
  }, 150);
});
```

### 16. Lazy Load Category Drilldown

```javascript
var observer = new IntersectionObserver(function(entries) {
  entries.forEach(function(entry) {
    if (entry.isIntersecting) {
      _renderCategoryItems(entry.target);
      observer.unobserve(entry.target);
    }
  });
});
```

---

## Feature Roadmap

### Phase 1: Polish (2 weeks)
- [x] Add weight classification badge
- [x] Show optimization recommendations
- [x] Extract inline styles to CSS
- [x] Add weight target setting
- [x] Add category drill-down
- [x] Improve empty state guidance

### Phase 2: Rules Engine (4 weeks)
- [ ] Implement functional rules UI (replace placeholder)
- [ ] Add rule management (create/edit/delete)
- [ ] Import/export rule sets
- [ ] Rule templates for common scenarios

### Phase 3: Intelligence (3 weeks)
- [ ] Weight savings calculator
- [ ] AI-powered suggestions
- [ ] Trip profile integration
- [ ] Gear lifecycle tracking

### Phase 4: Advanced (4 weeks)
- [ ] Before/after comparisons
- [ ] Share optimization plans
- [ ] Community rules marketplace
- [ ] Weight trend tracking

---

## Success Metrics

### Quantitative
- **Panel load time:** Target < 500ms
- **Recommendation CTR:** Target > 40% of users click a suggestion
- **Rule engagement:** Target > 30% of users enable/disable a rule
- **Target setting:** Target > 25% of users set a weight target
- **Category drill-down:** Target > 50% of users expand a category

### Qualitative
- **User interviews:** "I understand what to optimize"
- **Support tickets:** Reduce "gear optimizer" questions by 30%
- **NPS score:** Optimizer satisfaction > 7/10
- **Feature discovery:** > 60% users apply at least one suggestion

---

## Appendix: Design Inspiration

### References
- **MyFitnessPal** — Calorie targets with progress tracking
- **Todoist** — Smart suggestions based on habits
- **Notion** — Drill-down into categories
- **Linear** — Rules engine UI

### Competitor Analysis
| Feature | REI Co-op | Backcountry | UL Gear Calc | This Project |
|---------|-----------|-------------|--------------|--------------|
| Weight classification | ✅ | ✅ | ✅ | ❌ TODO |
| Optimization tips | ❌ | ❌ | ✅ | ❌ TODO |
| Rules engine | ❌ | ❌ | ❌ | 🔧 In progress |
| Weight targets | ❌ | ❌ | ✅ | ❌ TODO |
| Category drill-down | ❌ | ❌ | ❌ | ❌ TODO |

---

**Next Steps:**
1. Review this document with the team
2. Prioritize Phase 1 items for immediate sprint
3. Decide on rules engine implementation approach (rebuild vs repair)
4. Create Figma prototype for optimization recommendations
5. Instrument analytics for recommendation CTR

**Cross-reference:** proposal/gear_closet_uiux_improvements.md, proposal/dashboard_uiux_improvements.md