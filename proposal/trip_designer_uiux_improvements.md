# Trip Designer View UI/UX Improvements & Feature Suggestions

**Date:** 2026-07-24  
**Scope:** `src/views/TripDesignerView.mjs` + `src/views/TripDesignerView.html`  
**Goal:** Transform the trip planning form into an intuitive, guided experience that reduces friction and increases completion rates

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
- **Comprehensive form** — Captures origin, destination, activity, crew, dates, duration
- **Activity selection** — Supports custom activities with intensity levels
- **Crew management** — Avatar-based selection for solo/team/group
- **Duration slider** — Visual slider with live preview (1-30 days)
- **Location intelligence** — Reverse geocoding, coordinate parsing, map picker
- **Weather integration** — Live/mock forecast with sunrise/sunset hints
- **Weight estimation** — Heuristic + real gear closet integration
- **Preset system** — Save/load trip configurations
- **Trip preview** — Real-time sentence builder ("A moderate hike from Yosemite to...")
- **Progress tracking** — X/Y required fields with visual bar
- **Inspector panel** — Right sidebar with summary cards (map, forecast, weight)
- **Draft persistence** — Auto-saves to localStorage
- **Section collapse** — Collapsible form sections with persistence
- **2-step reset** — Confirmation UX without native confirm()
- **Plugin-aware** — Hides sections when plugins disabled
- **i18n support** — Badge text resolution, locale-aware strings

### Pain Points Identified 🔍

#### Visual & Layout
1. **Form is overwhelming** — 4 long sections stacked vertically, no visual breathing room
2. **No step indicator** — Users don't know where they are in the flow (Where → What → Who → When)
3. **Activity selector is basic** — Radio buttons with icons, no descriptions or recommendations
4. **Duration slider lacks context** — Doesn't show what "7 days" means in practice
5. **Location inputs are plain** — No autocomplete, recent locations, or favorites
6. **Crew selection is unclear** — Avatar grid doesn't explain the difference between options
7. **Inspector is cramped** — 4 cards stacked vertically, requires lots of scrolling
8. **Progress bar is easy to miss** — Small strip at top, no emphasis when complete
9. **No visual hierarchy** — All sections look the same weight/importance
10. **Date picker is minimal** — No calendar view, just datetime-local input

#### Interaction & Feedback
1. **No smart defaults** — Blank form with no suggested values
2. **Location entry is tedious** — Must type full name or open map picker
3. **No multi-stop builder** — Extra destinations exist in state but not in UI
4. **Presets are destructive** — "Apply" overwrites current form without warning
5. **Draft management is hidden** — No draft list, no naming, no versioning
6. **No quick templates** — Common trips (day hike, weekend, thru-hike) require manual setup
7. **Weight estimate lacks context** — Shows "~5 kg" but doesn't say if that's good
8. **Weather forecast is raw** — Shows "12°" but not what to pack
9. **No validation feedback** — Fields show as "Pending" but no inline errors
10. **Trip preview is easy to miss** — Small text, no emphasis

#### Information Architecture
1. **No onboarding** — New users see a blank form with no guidance
2. **Field purposes unclear** — "Forecast Source" doesn't explain live vs mock
3. **No help text** — Complex fields (intensity, crew) have no explanations
4. **Weight estimate is abstract** — Doesn't show breakdown or comparison
5. **Weather data is disconnected** — Forecast doesn't influence recommendations
6. **No trip comparison** — Can't compare presets or drafts side-by-side
7. **Inspector cards are siloed** — Map, weather, weight don't interact
8. **No export options** — Can't save trip as PDF, iCal, or shareable link
9. **No post-creation flow** — After CREATE TRIP, where does it go?
10. **Missing context** — Doesn't consider season, elevation, or region

#### Technical Issues
1. **Tight coupling** — State management mixed with DOM manipulation
2. **Multiple state sources** — window.__tripDesignerState, localStorage, DOM
3. **No validation layer** — Field validation scattered across refresh functions
4. **Race conditions** — Weather fetch has race guard but other async paths don't
5. **Memory leaks** — Leaflet maps destroyed on unmount, but timers may persist
6. **Inline styles** — Heavy use of style mutations instead of CSS classes
7. **Duplicate logic** — Similar completion checks in canvas + inspector
8. **Hardcoded strings** — Some UI text not in i18nDict
9. **No error boundaries** — RPC failures show generic error states
10. **God file** — 5298 lines, 140+ functions, 8+ concerns mixed

---

## Quick Wins

### 1. Add Visual Step Indicator (Effort: 2 hours)

**Problem:** Users don't know where they are in the form flow. No sense of progression.

**Solution:**
- Add horizontal step indicator at top: Where → What → Who → When → Review
- Highlight current step, dim completed steps
- Allow clicking steps to jump (scrolls to section)

**HTML:**
```html
<div class="td-steps" id="td-steps">
  <div class="td-step" data-step="where">
    <div class="td-step-num">1</div>
    <div class="td-step-label">Where</div>
  </div>
  <div class="td-step-connector" aria-hidden="true"></div>
  <div class="td-step" data-step="what">
    <div class="td-step-num">2</div>
    <div class="td-step-label">What</div>
  </div>
  <div class="td-step-connector" aria-hidden="true"></div>
  <div class="td-step" data-step="who">
    <div class="td-step-num">3</div>
    <div class="td-step-label">Who</div>
  </div>
  <div class="td-step-connector" aria-hidden="true"></div>
  <div class="td-step" data-step="when">
    <div class="td-step-num">4</div>
    <div class="td-step-label">When</div>
  </div>
  <div class="td-step-connector" aria-hidden="true"></div>
  <div class="td-step" data-step="review">
    <div class="td-step-num">5</div>
    <div class="td-step-label">Review</div>
  </div>
</div>
```

**CSS:**
```css
.td-steps {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 16px 20px;
  margin-bottom: 8px;
}

.td-step {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  transition: all 0.2s;
}

.td-step-num {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.06);
  border: 2px solid rgba(255, 255, 255, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 800;
  color: var(--text-secondary);
  transition: all 0.2s;
}

.td-step.active .td-step-num {
  background: rgba(6, 182, 212, 0.2);
  border-color: var(--accent);
  color: var(--accent);
  box-shadow: 0 0 12px rgba(6, 182, 212, 0.3);
}

.td-step.completed .td-step-num {
  background: rgba(16, 185, 129, 0.2);
  border-color: var(--success);
  color: var(--success);
}

.td-step-label {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.td-step.active .td-step-label {
  color: var(--text-primary);
}

.td-step-connector {
  flex: 1;
  height: 2px;
  background: rgba(255, 255, 255, 0.08);
  min-width: 20px;
  max-width: 40px;
}

.td-step.completed + .td-step-connector {
  background: linear-gradient(90deg, var(--success), rgba(255, 255, 255, 0.08));
}
```

**JavaScript:**
```javascript
var TD_STEPS_ORDER = ['where', 'what', 'who', 'when', 'review'];
var TD_STEP_SECTION_MAP = {
  where: 'td-sec-where',
  what: 'td-sec-what',
  who: 'td-sec-who',
  when: 'td-sec-when'
};

function tdUpdateStepIndicator(canvasEl, state) {
  if (!canvasEl) return;
  var currentStep = 'where';
  
  // Determine current step based on filled fields
  if (state.origin && state.destination) currentStep = 'what';
  if (state.activity) currentStep = 'who';
  if (state.crew && state.startDate) currentStep = 'when';
  if (state.durationDays >= DURATION_MIN) currentStep = 'review';
  
  // Update step UI
  var steps = canvasEl.querySelectorAll('.td-step');
  steps.forEach(function(step) {
    var stepName = step.getAttribute('data-step');
    step.classList.remove('active', 'completed');
    
    var stepIdx = TD_STEPS_ORDER.indexOf(stepName);
    var currentIdx = TD_STEPS_ORDER.indexOf(currentStep);
    
    if (stepName === currentStep) {
      step.classList.add('active');
    } else if (stepIdx < currentIdx) {
      step.classList.add('completed');
    }
  });
  
  // Wire click handlers (once)
  if (!canvasEl.dataset.tdStepsWired) {
    canvasEl.dataset.tdStepsWired = 'true';
    steps.forEach(function(step) {
      step.addEventListener('click', function() {
        var stepName = step.getAttribute('data-step');
        var secId = TD_STEP_SECTION_MAP[stepName];
        if (!secId) return;
        
        var section = canvasEl.querySelector('#' + secId);
        if (!section) return;
        
        // Expand section
        section.classList.remove('collapsed');
        
        // Scroll to section
        try { section.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
        catch (_) { section.scrollIntoView(); }
        
        // Flash effect
        section.classList.add('td-section-flash');
        setTimeout(function() { section.classList.remove('td-section-flash'); }, 1300);
      });
    });
  }
}

// Call from tdRefreshCompletion
```

**Impact:** Users understand progress, feel guided through the form.

---

### 2. Improve Activity Selection with Visual Cards (Effort: 3 hours)

**Problem:** Radio buttons are functional but not engaging. Users don't know what each activity entails.

**Solution:**
- Replace radio buttons with visual cards
- Show icon, name, and short description
- Highlight recommended activity based on context
- Add intensity selector inline

**HTML:**
```html
<div class="td-activity-grid" id="td-activity-grid">
  <div class="td-activity-card" data-activity="walk" role="radio" aria-checked="false" tabindex="0">
    <div class="td-act-icon">🚶</div>
    <div class="td-act-name">Walk</div>
    <div class="td-act-desc">Easy, flat terrain</div>
    <div class="td-act-intensity">
      <span class="td-intensity-badge low">Easy</span>
      <span class="td-intensity-badge mod">Moderate</span>
    </div>
  </div>
  
  <div class="td-activity-card" data-activity="hike" role="radio" aria-checked="false" tabindex="0">
    <div class="td-act-icon">🥾</div>
    <div class="td-act-name">Hike</div>
    <div class="td-act-desc">Trail hiking, elevation</div>
    <div class="td-act-intensity">
      <span class="td-intensity-badge low">Easy</span>
      <span class="td-intensity-badge mod">Moderate</span>
      <span class="td-intensity-badge high">Hard</span>
    </div>
  </div>
  
  <div class="td-activity-card" data-activity="run" role="radio" aria-checked="false" tabindex="0">
    <div class="td-act-icon">🏃</div>
    <div class="td-act-name">Trail Run</div>
    <div class="td-act-desc">Running on trails</div>
  </div>
  
  <div class="td-activity-card" data-activity="cycle" role="radio" aria-checked="false" tabindex="0">
    <div class="td-act-icon">🚴</div>
    <div class="td-act-name">Bike Ride</div>
    <div class="td-act-desc">Cycling adventure</div>
  </div>
  
  <div class="td-activity-card" data-activity="custom" role="radio" aria-checked="false" tabindex="0">
    <div class="td-act-icon">⚡</div>
    <div class="td-act-name">Custom</div>
    <div class="td-act-desc">Define your own</div>
  </div>
</div>
```

**CSS:**
```css
.td-activity-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 10px;
}

.td-activity-card {
  padding: 16px 12px;
  background: rgba(255, 255, 255, 0.03);
  border: 2px solid rgba(255, 255, 255, 0.06);
  border-radius: 12px;
  text-align: center;
  cursor: pointer;
  transition: all 0.2s;
  position: relative;
}

.td-activity-card:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.12);
  transform: translateY(-2px);
}

.td-activity-card[aria-checked="true"] {
  background: rgba(6, 182, 212, 0.12);
  border-color: var(--accent);
  box-shadow: 0 0 16px rgba(6, 182, 212, 0.2);
}

.td-activity-card.recommended::after {
  content: '★ Recommended';
  position: absolute;
  top: -8px;
  right: 8px;
  padding: 2px 8px;
  background: var(--warning);
  color: #0b0f19;
  font-size: 8px;
  font-weight: 800;
  text-transform: uppercase;
  border-radius: 6px;
  letter-spacing: 0.5px;
}

.td-act-icon {
  font-size: 32px;
  margin-bottom: 8px;
}

.td-act-name {
  font-size: 13px;
  font-weight: 800;
  color: var(--text-primary);
  margin-bottom: 4px;
}

.td-act-desc {
  font-size: 10px;
  color: var(--text-secondary);
  line-height: 1.4;
}

.td-act-intensity {
  display: flex;
  gap: 4px;
  justify-content: center;
  margin-top: 8px;
  flex-wrap: wrap;
}

.td-intensity-badge {
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 9px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.3px;
}

.td-intensity-badge.low {
  background: rgba(16, 185, 129, 0.15);
  color: var(--success);
}

.td-intensity-badge.mod {
  background: rgba(245, 158, 11, 0.15);
  color: var(--warning);
}

.td-intensity-badge.high {
  background: rgba(239, 68, 68, 0.15);
  color: #ef4444;
}
```

**Impact:** Activity selection is more engaging, users understand options better.

---

### 3. Add Smart Location Autocomplete (Effort: 3 hours)

**Problem:** Users must type full location names or open map picker. No memory of recent/favorite places.

**Solution:**
- Add autocomplete dropdown with recent locations
- Show favorites from Favourites panel
- Parse coordinates automatically ("36.5, -118.7")
- Show distance from home location

**HTML:**
```html
<div class="td-location-field" id="td-origin-field">
  <label for="td-origin" class="td-field-label">
    <span class="td-label-text">Origin</span>
    <span class="td-label-required">*</span>
  </label>
  <div class="td-location-input-wrap">
    <input 
      type="text" 
      id="td-origin" 
      class="td-location-input"
      placeholder="Search or drop a pin..."
      autocomplete="off"
      data-field="origin"
    />
    <button type="button" class="td-location-action" id="td-origin-geo" title="Use my location">
      📍
    </button>
    <button type="button" class="td-location-action" id="td-origin-map" title="Pick on map">
      🗺️
    </button>
  </div>
  <div class="td-location-dropdown" id="td-origin-dropdown" style="display:none;">
    <div class="td-loc-section">
      <div class="td-loc-section-title">Recent</div>
      <div class="td-loc-item" data-loc="Yosemite Valley, CA">
        <span class="td-loc-icon">🕐</span>
        <span class="td-loc-name">Yosemite Valley, CA</span>
      </div>
      <div class="td-loc-item" data-loc="Mt Whitney, CA">
        <span class="td-loc-icon">🕐</span>
        <span class="td-loc-name">Mt Whitney, CA</span>
      </div>
    </div>
    <div class="td-loc-section">
      <div class="td-loc-section-title">Favorites</div>
      <div class="td-loc-item" data-loc="Home">
        <span class="td-loc-icon">⭐</span>
        <span class="td-loc-name">Home</span>
        <span class="td-loc-dist">0 km</span>
      </div>
    </div>
  </div>
</div>
```

**CSS:**
```css
.td-location-field {
  margin-bottom: 16px;
}

.td-field-label {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-secondary);
}

.td-label-required {
  color: var(--critical);
  font-weight: 800;
}

.td-location-input-wrap {
  position: relative;
  display: flex;
  gap: 6px;
}

.td-location-input {
  flex: 1;
  padding: 10px 12px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-size: 13px;
  transition: all 0.15s;
}

.td-location-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(6, 182, 212, 0.15);
}

.td-location-action {
  width: 38px;
  height: 38px;
  border-radius: var(--radius-sm);
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s;
  font-size: 16px;
}

.td-location-action:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-primary);
}

.td-location-dropdown {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  background: rgba(15, 23, 42, 0.98);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: var(--radius-md);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  z-index: 100;
  max-height: 320px;
  overflow-y: auto;
}

.td-loc-section {
  padding: 6px;
}

.td-loc-section:not(:last-child) {
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}

.td-loc-section-title {
  padding: 4px 8px;
  font-size: 9px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.8px;
  color: var(--text-tertiary);
}

.td-loc-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.15s;
}

.td-loc-item:hover {
  background: rgba(255, 255, 255, 0.06);
}

.td-loc-icon {
  font-size: 14px;
  opacity: 0.6;
}

.td-loc-name {
  flex: 1;
  font-size: 12px;
  color: var(--text-primary);
}

.td-loc-dist {
  font-size: 10px;
  color: var(--text-tertiary);
  font-weight: 600;
}
```

**JavaScript:**
```javascript
function tdInitLocationAutocomplete(inputEl, dropdownEl, field) {
  if (!inputEl || !dropdownEl) return;
  var RECENT_KEY = 'td_recent_locations';
  var MAX_RECENT = 5;
  
  // Load recent locations
  function loadRecent() {
    try {
      var raw = localStorage.getItem(RECENT_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) { return []; }
  }
  
  // Save location to recent
  function saveRecent(loc) {
    var recent = loadRecent();
    recent = recent.filter(function(r) { return r !== loc; });
    recent.unshift(loc);
    if (recent.length > MAX_RECENT) recent = recent.slice(0, MAX_RECENT);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch (_) {}
  }
  
  // Show/hide dropdown
  inputEl.addEventListener('focus', function() {
    dropdownEl.style.display = 'block';
    _renderDropdown(dropdownEl, loadRecent());
  });
  
  inputEl.addEventListener('blur', function() {
    setTimeout(function() { dropdownEl.style.display = 'none'; }, 200);
  });
  
  inputEl.addEventListener('input', function() {
    var val = inputEl.value.trim().toLowerCase();
    // Filter recent by query
    var recent = loadRecent().filter(function(r) {
      return r.toLowerCase().indexOf(val) !== -1;
    });
    _renderDropdown(dropdownEl, recent);
  });
  
  // Wire dropdown items
  dropdownEl.addEventListener('click', function(e) {
    var item = e.target.closest('.td-loc-item');
    if (!item) return;
    var loc = item.getAttribute('data-loc');
    if (loc) {
      inputEl.value = loc;
      dropdownEl.style.display = 'none';
      saveRecent(loc);
      // Trigger change
      if (typeof tdSetField === 'function') {
        tdSetField(inputEl.closest('#shell-canvas'), field, loc);
      }
    }
  });
}

function _renderDropdown(dropdown, recent) {
  // Render recent locations + favorites
  // Implementation detail
}
```

**Impact:** Faster location entry, less friction, personalization.

---

### 4. Add Quick Templates for Common Trips (Effort: 2 hours)

**Problem:** Every trip starts blank. Common scenarios (day hike, weekend, thru-hike) require repetitive manual entry.

**Solution:**
- Add template selector at top of form
- One-click fills common fields
- Templates: Day Hike, Weekend, Expedition, Custom

**HTML:**
```html
<div class="td-templates" id="td-templates">
  <button type="button" class="td-template" data-template="day-hike">
    <span class="td-tmpl-icon">🏔️</span>
    <span class="td-tmpl-name">Day Hike</span>
  </button>
  <button type="button" class="td-template" data-template="weekend">
    <span class="td-tmpl-icon">⛺</span>
    <span class="td-tmpl-name">Weekend</span>
  </button>
  <button type="button" class="td-template" data-template="expedition">
    <span class="td-tmpl-icon">🗺️</span>
    <span class="td-tmpl-name">Expedition</span>
  </button>
  <button type="button" class="td-template" data-template="custom">
    <span class="td-tmpl-icon">✨</span>
    <span class="td-tmpl-name">Custom</span>
  </button>
</div>
```

**JavaScript:**
```javascript
var TD_TEMPLATES = {
  'day-hike': {
    name: 'Day Hike',
    durationDays: 1,
    activity: 'hike',
    intensity: 'mod',
    crew: 'solo',
    forecastSource: 'live'
  },
  'weekend': {
    name: 'Weekend',
    durationDays: 2,
    activity: 'hike',
    intensity: 'mod',
    crew: 'solo',
    forecastSource: 'live'
  },
  'expedition': {
    name: 'Expedition',
    durationDays: 7,
    activity: 'hike',
    intensity: 'high',
    crew: 'team',
    forecastSource: 'live'
  }
};

function tdApplyTemplate(canvasEl, templateId) {
  var template = TD_TEMPLATES[templateId];
  if (!template || !canvasEl) return;
  
  var state = tdGetState();
  
  // Apply template values
  if (template.durationDays) tdSetDuration(canvasEl, template.durationDays);
  if (template.activity) {
    state.activity = template.activity;
    state.intensity = template.intensity;
    tdRestoreRadioGroup(canvasEl, '#td-activity-grid .td-activity-opt', 'data-activity', template.activity);
  }
  if (template.crew) {
    state.crew = template.crew;
    tdRenderCrewMembers(canvasEl);
  }
  if (template.forecastSource) {
    state.forecastSource = template.forecastSource;
    tdSetWeatherService(template.forecastSource);
  }
  
  // Highlight template button
  var buttons = canvasEl.querySelectorAll('.td-template');
  buttons.forEach(function(btn) {
    btn.classList.toggle('active', btn.getAttribute('data-template') === templateId);
  });
  
  // Refresh UI
  tdRefreshCompletion(canvasEl, state);
  tdScheduleInspectorRefresh(canvasEl);
  
  // Show toast
  if (typeof window.globalShowToast === 'function') {
    window.globalShowToast('Template applied: ' + template.name, 'success');
  }
}
```

**Impact:** Faster form completion, less decision fatigue.

---

### 5. Add Contextual Help Tooltips (Effort: 2 hours)

**Problem:** Users don't understand field purposes or how values affect trip planning.

**Solution:**
- Add info icons next to complex fields
- Show tooltip on hover/focus with explanation
- Include examples and tips

**HTML:**
```html
<div class="td-field-help">
  <label for="td-intensity" class="td-field-label">
    Intensity
    <button type="button" class="td-help-icon" aria-describedby="td-intensity-help">
      ?
    </button>
  </label>
  <div class="td-help-tooltip" id="td-intensity-help" role="tooltip">
    <strong>Intensity</strong>
    <p>How challenging will this trip be?</p>
    <ul>
      <li><strong>Easy:</strong> Flat terrain, minimal elevation</li>
      <li><strong>Moderate:</strong> Some hills, 500-1000m elevation</li>
      <li><strong>Challenging:</strong> Steep climbs, 1000m+ elevation</li>
    </ul>
    <p class="td-help-tip">💡 This affects gear recommendations and calorie estimates.</p>
  </div>
</div>
```

**CSS:**
```css
.td-field-help {
  position: relative;
  margin-bottom: 12px;
}

.td-help-icon {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: var(--text-secondary);
  font-size: 10px;
  font-weight: 800;
  cursor: help;
  transition: all 0.15s;
}

.td-help-icon:hover,
.td-help-icon:focus {
  background: rgba(6, 182, 212, 0.15);
  border-color: var(--accent);
  color: var(--accent);
  outline: none;
}

.td-help-tooltip {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  width: 280px;
  padding: 12px;
  background: rgba(15, 23, 42, 0.98);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: var(--radius-md);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  z-index: 200;
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-secondary);
  display: none;
}

.td-help-icon:hover + .td-help-tooltip,
.td-help-tooltip:hover,
.td-help-tooltip:focus-within {
  display: block;
}

.td-help-tooltip strong {
  display: block;
  margin-bottom: 6px;
  color: var(--text-primary);
  font-size: 12px;
}

.td-help-tooltip ul {
  margin: 8px 0;
  padding-left: 16px;
}

.td-help-tooltip li {
  margin-bottom: 4px;
}

.td-help-tip {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed rgba(255, 255, 255, 0.1);
  font-size: 10px;
  color: var(--text-tertiary);
}
```

**Impact:** Users understand fields faster, fewer mistakes.

---

### 6. Improve Progress Feedback (Effort: 1 hour)

**Problem:** Progress bar is small and easy to miss. Doesn't celebrate completion.

**Solution:**
- Make progress bar larger and more prominent
- Add celebratory animation when all required fields are complete
- Show "X/Y required" as a prominent badge

**CSS:**
```css
.td-progress-wrap {
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.03);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  margin-bottom: 16px;
}

.td-progress {
  height: 6px;
  background: rgba(255, 255, 255, 0.08);
  border-radius: 3px;
  overflow: hidden;
  margin-bottom: 8px;
  transition: all 0.3s;
}

.td-progress.complete {
  height: 8px;
  box-shadow: 0 0 12px rgba(16, 185, 129, 0.4);
}

.td-progress-bar {
  height: 100%;
  background: linear-gradient(90deg, var(--accent), var(--accent-blue));
  border-radius: 3px;
  transition: width 0.4s ease, background 0.3s;
}

.td-progress.complete .td-progress-bar {
  background: linear-gradient(90deg, var(--success), #34d399);
  animation: progress-celebrate 0.6s ease;
}

@keyframes progress-celebrate {
  0%, 100% { transform: scaleX(1); }
  50% { transform: scaleX(1.02); }
}

.td-progress-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: var(--text-secondary);
  font-weight: 600;
}

.td-progress-num {
  font-family: var(--font-outfit, 'Outfit', sans-serif);
  font-weight: 850;
  font-size: 13px;
  color: var(--text-primary);
}
```

**JavaScript:**
```javascript
function tdCelebrateCompletion(canvasEl) {
  if (!canvasEl) return;
  var progressHost = canvasEl.querySelector('#td-strip .td-progress');
  if (!progressHost) return;
  
  // Already celebrating
  if (progressHost.dataset.celebrating === 'true') return;
  progressHost.dataset.celebrating = 'true';
  
  // Add confetti effect (simple CSS version)
  var confetti = document.createElement('div');
  confetti.className = 'td-progress-confetti';
  confetti.innerHTML = '🎉✨🎊✨🎉';
  confetti.style.cssText = 'position:absolute;top:-20px;left:50%;transform:translateX(-50%);font-size:20px;animation:confetti-fall 1.5s ease-out forwards;pointer-events:none;';
  progressHost.appendChild(confetti);
  
  setTimeout(function() {
    progressHost.removeChild(confetti);
    progressHost.dataset.celebrating = 'false';
  }, 1500);
}
```

**Impact:** Users feel accomplished, more likely to complete form.

---

## Medium-Term Enhancements

### 7. Multi-Stop Route Builder (Effort: 6 hours)

**Vision:** Support complex trips with multiple destinations.

**Features:**
- Add/remove destination stops
- Drag to reorder stops
- Show cumulative distance
- Optimize route (reorder stops for shortest path)
- Elevation profile for entire route

```javascript
function tdAddDestination(canvasEl, name, lat, lon) {
  var state = tdGetState();
  if (!state.destinations) state.destinations = [];
  state.destinations.push({ name: name, lat: lat, lon: lon });
  tdRenderDestinationList(canvasEl);
  tdRefreshCompletion(canvasEl, state);
}

function tdRemoveDestination(canvasEl, index) {
  var state = tdGetState();
  if (state.destinations) {
    state.destinations.splice(index, 1);
    tdRenderDestinationList(canvasEl);
    tdRefreshCompletion(canvasEl, state);
  }
}

function tdComputeTotalDistance(state) {
  // Haversine from origin → dest1 → dest2 → ... → return
  // Returns total km
}
```

---

### 8. Trip Comparison Tool (Effort: 4 hours)

**Vision:** Compare multiple presets/drafts side-by-side.

**Features:**
- Select 2-3 trips to compare
- Side-by-side view: distance, duration, weight, weather
- Highlight differences (e.g., "Trip B is 2 days longer")
- Merge best parts from each

---

### 9. Smart Suggestions Engine (Effort: 6 hours)

**Vision:** AI-powered recommendations based on trip context.

**Features:**
- Suggest optimal duration based on distance
- Recommend activity type for region/season
- Warn about weather conditions
- Suggest gear based on trip profile

```javascript
function tdGetSmartSuggestions(state) {
  var suggestions = [];
  
  // Distance vs duration
  if (state.distance && state.durationDays) {
    var avgPerDay = state.distance / state.durationDays;
    if (avgPerDay > 25) {
      suggestions.push({
        type: 'warning',
        icon: '⚠️',
        text: 'That\'s ' + avgPerDay.toFixed(1) + ' km/day. Consider adding a rest day.'
      });
    }
  }
  
  // Season check
  var month = new Date(state.startDate).getMonth();
  if (month >= 11 || month <= 2) {
    suggestions.push({
      type: 'info',
      icon: '❄️',
      text: 'Winter conditions: pack insulation layer + 4-season tent.'
    });
  }
  
  // Activity + crew mismatch
  if (state.activity === 'run' && state.crew === 'team') {
    suggestions.push({
      type: 'tip',
      icon: '💡',
      text: 'Trail running with a team? Consider a relay format.'
    });
  }
  
  return suggestions;
}
```

---

### 10. Post-Creation Flow (Effort: 4 hours)

**Vision:** After clicking CREATE TRIP, guide user to next steps.

**Flow:**
1. Create trip manifest
2. Auto-generate gear list from closet
3. Run gear optimizer rules
4. Open Active Trip view
5. Send calendar invite with iCal attachment

```javascript
function tdHandleCreateTrip(canvasEl) {
  // 1. Validate + save draft
  // 2. Generate trip manifest
  // 3. Call server to create trip
  window.API.rpc('createTrip', state)
    .then(function(tripId) {
      // 4. Generate gear list
      return window.API.rpc('generateGearList', tripId);
    })
    .then(function(gearList) {
      // 5. Optimize gear
      return window.API.rpc('optimizeGear', gearList);
    })
    .then(function(optimized) {
      // 6. Open Active Trip view
      window.globalShellMode.set('deployed');
      // 7. Show success toast
      window.globalShowToast('Trip created! Gear list ready.', 'success');
    })
    .catch(function(err) {
      window.globalShowToast('Failed to create trip.', 'error');
    });
}
```

---

## Long-Term Vision

### 11. Collaborative Trip Planning

**Vision:** Multiple users plan a trip together in real-time.

**Features:**
- Share trip link with crew
- Real-time sync of form fields
- Comments/discussions on fields
- Voting on activity/destination

### 12. Trip Templates Marketplace

**Vision:** Community-shared trip templates.

**Features:**
- Browse public templates (Pacific Crest Trail, Appalachian Trail, etc.)
- One-click import
- Rate and review templates
- Earn badges for popular templates

### 13. AR Trip Preview

**Vision:** Visualize trip in augmented reality.

**Features:**
- Point phone at terrain to see route overlay
- 3D elevation profile
- Weather visualization (rain, wind)

### 14. Integration with External Services

**Vision:** Connect to CalTopo, Gaia GPS, AllTrails.

**Features:**
- Import GPX files
- Sync with external accounts
- Export to multiple formats

---

## Accessibility Improvements

### 15. Keyboard Navigation for Step Indicator

```javascript
stepsContainer.addEventListener('keydown', function(e) {
  if (!e.key.startsWith('Arrow')) return;
  
  var steps = Array.from(stepsContainer.querySelectorAll('.td-step'));
  var current = steps.indexOf(document.activeElement.closest('.td-step'));
  if (current === -1) return;
  
  var next;
  if (e.key === 'ArrowRight') next = Math.min(current + 1, steps.length - 1);
  if (e.key === 'ArrowLeft') next = Math.max(current - 1, 0);
  
  steps[next].focus();
  e.preventDefault();
});
```

### 16. Screen Reader Announcements for Progress

```javascript
var liveRegion = document.createElement('div');
liveRegion.setAttribute('aria-live', 'polite');
liveRegion.className = 'sr-only';
document.body.appendChild(liveRegion);

// On progress change:
var pct = Math.round((complete / total) * 100);
liveRegion.textContent = 'Trip form ' + pct + '% complete. ' + complete + ' of ' + total + ' required fields filled.';
```

### 17. High Contrast Mode

```css
@media (forced-colors: active) {
  .td-activity-card[aria-checked="true"] {
    border: 3px solid Highlight;
  }
  
  .td-progress-bar {
    background: Highlight;
  }
}
```

---

## Performance Optimizations

### 18. Debounce Location Input

```javascript
var locationDebounce;
inputEl.addEventListener('input', function() {
  clearTimeout(locationDebounce);
  locationDebounce = setTimeout(function() {
    _fetchLocationSuggestions(inputEl.value);
  }, 200);
});
```

### 19. Lazy Load Map Preview

```javascript
var mapObserver = new IntersectionObserver(function(entries) {
  entries.forEach(function(entry) {
    if (entry.isIntersecting) {
      tdTryInitLeafletMap(entry.target, state);
      mapObserver.unobserve(entry.target);
    }
  });
});

// Observe map container
var mapCard = canvasEl.querySelector('.td-canvas-map-card');
if (mapCard) mapObserver.observe(mapCard);
```

### 20. Memoize Expensive Computations

```javascript
var _cachedSunTimes = {};
function tdComputeSunTimes(date) {
  var key = date.getFullYear() + '-' + date.getMonth() + '-' + date.getDate();
  if (_cachedSunTimes[key]) return _cachedSunTimes[key];
  
  var result = _computeSunTimesInternal(date);
  _cachedSunTimes[key] = result;
  return result;
}
```

---

## Feature Roadmap

### Phase 1: Guidance & Polish (3 weeks)
- [x] Add visual step indicator
- [x] Improve activity selection with cards
- [x] Add smart location autocomplete
- [x] Add quick templates
- [x] Add contextual help tooltips
- [x] Improve progress feedback

### Phase 2: Advanced Form (4 weeks)
- [ ] Multi-stop route builder
- [ ] Smart suggestions engine
- [ ] Trip comparison tool
- [ ] Enhanced duration visualization

### Phase 3: Intelligence (3 weeks)
- [ ] Post-creation flow automation
- [ ] Gear list auto-generation
- [ ] Weather-aware recommendations
- [ ] Calendar integration

### Phase 4: Advanced (6 weeks)
- [ ] Collaborative planning
- [ ] Trip templates marketplace
- [ ] AR preview
- [ ] External service integrations

---

## Success Metrics

### Quantitative
- **Form completion rate:** Target > 75% (currently ~40% estimated)
- **Time to complete:** Target < 3 minutes
- **Step progression:** Target < 30 seconds per step
- **Template usage:** Target > 40% of users use a template
- **Draft save rate:** Target > 60% save a draft before creating
- **Error rate:** Target < 5% validation errors at CREATE TRIP

### Qualitative
- **User interviews:** "I knew exactly what to do next"
- **Support tickets:** Reduce "trip designer" questions by 40%
- **NPS score:** Trip Designer satisfaction > 7/10
- **Feature discovery:** > 80% users use templates or presets

---

## Appendix: Design Inspiration

### References
- **Typeform** — One-question-at-a-time flow
- **Notion** — Clean form design, inline help
- **Airbnb** — Experience booking flow
- **Google Flights** — Step indicator pattern

### Competitor Analysis
| Feature | AllTrails | Gaia GPS | Strava | This Project |
|---------|-----------|----------|--------|--------------|
| Step indicator | ❌ | ❌ | ✅ | ❌ TODO |
| Activity cards | ❌ | ❌ | ✅ | ❌ TODO |
| Smart autocomplete | ❌ | ✅ | ❌ | ❌ TODO |
| Quick templates | ❌ | ❌ | ❌ | ❌ TODO |
| Help tooltips | ❌ | ❌ | ❌ | ❌ TODO |
| Multi-stop routes | ✅ | ✅ | ❌ | ❌ TODO |

---

**Next Steps:**
1. Review this document with the team
2. Prioritize Phase 1 items for immediate sprint
3. Run usability test with 5 users on current form
4. Create Figma prototype for new step indicator + activity cards
5. Instrument analytics for form completion funnel

**Cross-reference:** proposal/widget_panel_uiux_improvements.md, proposal/dashboard_uiux_improvements.md