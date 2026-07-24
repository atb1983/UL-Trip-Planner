# Active Trip View UI/UX Improvements & Feature Suggestions

**Date:** 2026-07-24  
**Scope:** `src/views/ActiveTripView.html` + `src/views/ActiveTripView.mjs`  
**Goal:** Enhance usability, visual clarity, and user delight in the active trip workspace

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
- **Rich card-based layout** — Multiple focus cards (Weather, Gear, Timer, Map, etc.) provide comprehensive trip overview
- **State-driven UI** — Deploy button, stepper, and cards respond to trip state (pre-deploy/active/complete)
- **Real-time data hydration** — Cards populate from live services (weather, lunar, trends, pitches)
- **Mission stepper** — Clear 5-step workflow (Weather → Gear → Start → Trail → Summary)
- **Inspector panels** — Detailed views accessible via rail navigation
- **Briefing card system** — Expandable/collapsible cards with preview/collapse states
- **Journal integration** — Quick note-taking directly in the active trip view
- **Contextual CTA** — Deploy button changes text/icon based on state

### Pain Points Identified 🔍

#### Visual & Layout
1. **Card density is overwhelming** — 9+ focus cards compete for attention simultaneously
2. **Inconsistent card heights** — Grid layout breaks when cards have different content lengths
3. **No visual priority** — All cards look equally important (same size, same border treatment)
4. **Color overload** — Multiple accent colors (cyan, purple, green, amber) create visual noise
5. **Inspector panel feels disconnected** — Slides in from right but doesn't visually connect to focused card
6. **Mobile layout issues** — 2-column grid collapses poorly on narrow screens

#### Interaction & Feedback
1. **Card expand/collapse is jarring** — Instant show/hide without animation
2. **No loading states** — Cards show empty/mock data while fetching
3. **Deploy button confusion** — Users don't understand the state machine (pre-deploy → active → complete)
4. **Stepper is non-intuitive** — Steps are clickable but don't clearly indicate what happens on click
5. **More menu (⋯) is hidden** — Users miss the edit/share/save actions
6. **No undo for state changes** — "Finish Trip" is final with no confirmation dialog
7. **Rail navigation is unclear** — Icon-only tabs without labels

#### Information Architecture
1. **Too much information upfront** — All cards visible at once, no progressive disclosure
2. **Duplicate data** — Weather shown in hero, focus card, and briefing card
3. **No contextual help** — Users unsure what "Pitch" or "Trends" means
4. **Journal is buried** — Quick note input is in inspector, not easily accessible
5. **Gear progress unclear** — Ring shows % but not which items are missing
6. **Timer card is confusing** — Shows "Day 1" even before trip starts

#### Technical Issues
1. **Multiple hydration passes** — Cards hydrate sequentially, causing layout shifts
2. **Event listener leaks** — More menu doc handler removed on unmount, but others may persist
3. **localStorage thrashing** — Briefing state writes on every collapse/expand
4. **No error boundaries** — Service failures show blank cards
5. **Memory leaks** — WidgetRegistry mounts but unmount is partial

---

## Quick Wins

### 1. Add Card Priority Tiers (Effort: 2 hours)

**Problem:** All 9 focus cards compete equally. Users don't know which to read first.

**Solution:**
- Tier 1 (Hero): Weather, Score, Today — always visible, larger
- Tier 2 (Standard): Gear, Timer, Map, Hydration — visible, normal size
- Tier 3 (Secondary): Celestial, Debrief — collapsible or hideable
- Add visual weight: Tier 1 cards have accent top border + subtle glow

**CSS:**
```css
.ov-card.tier-1 {
  border-top: 2px solid var(--card-accent);
  box-shadow: 0 4px 20px rgba(6, 182, 212, 0.08);
}

.ov-card.tier-2 {
  opacity: 0.9;
}

.ov-card.tier-3 {
  opacity: 0.75;
  transition: opacity 0.2s;
}

.ov-card.tier-3:hover {
  opacity: 1;
}
```

**Impact:** Clearer visual hierarchy, reduced cognitive load.

---

### 2. Smooth Card Expand/Collapse Animation (Effort: 1 hour)

**Problem:** Briefing cards snap open/closed instantly. Feels jarring.

**Solution:**
- Add CSS transition on max-height + opacity
- Use `requestAnimationFrame` to trigger after class add
- Respect `prefers-reduced-motion`

**CSS:**
```css
.at-card {
  max-height: 500px;
  overflow: hidden;
  transition: max-height 0.35s cubic-bezier(0.25, 0.8, 0.25, 1), 
              opacity 0.25s ease,
              padding 0.35s ease;
}

.at-card.collapsed {
  max-height: 60px;
  opacity: 0.7;
}

.at-card.collapsed .at-card-preview {
  opacity: 1;
}

.at-card .at-card-collapse {
  opacity: 0;
  transition: opacity 0.2s ease 0.1s;
}

.at-card.expanded .at-card-collapse {
  opacity: 1;
}
```

**Impact:** More polished feel, clearer state transition.

---

### 3. Add Loading Skeletons for Cards (Effort: 3 hours)

**Problem:** Cards show "Loading..." or empty states while data fetches. Looks broken.

**Solution:**
- Show skeleton placeholder with shimmer animation
- Skeleton matches card layout but with gray pulsing blocks
- Fade out skeleton, fade in real content

**HTML template:**
```html
<div class="ov-card-skeleton">
  <div class="sk-line sk-title"></div>
  <div class="sk-line sk-body"></div>
  <div class="sk-line sk-body short"></div>
  <div class="sk-grid">
    <div class="sk-box"></div>
    <div class="sk-box"></div>
    <div class="sk-box"></div>
  </div>
</div>
```

**CSS:**
```css
.ov-card-skeleton {
  padding: 16px;
}

.sk-line {
  height: 12px;
  background: linear-gradient(90deg, rgba(255,255,255,0.04) 25%, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0.04) 75%);
  background-size: 200% 100%;
  border-radius: 6px;
  margin-bottom: 10px;
  animation: sk-shimmer 1.5s infinite;
}

.sk-title { height: 16px; width: 60%; margin-bottom: 14px; }
.sk-body { width: 90%; }
.sk-short { width: 45%; }
.sk-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 14px; }
.sk-box { height: 48px; border-radius: 8px; background: linear-gradient(90deg, rgba(255,255,255,0.03) 25%, rgba(255,255,255,0.06) 50%, rgba(255,255,255,0.03) 75%); background-size: 200% 100%; animation: sk-shimmer 1.5s infinite; }

@keyframes sk-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
```

**Impact:** Perceived performance improves, app feels more responsive.

---

### 4. Improve Deploy Button Clarity (Effort: 2 hours)

**Problem:** Users don't understand what "CONTINUE", "REVIEW 2 WARNINGS", "PACK ALL RECOMMENDED GEAR" mean.

**Solution:**
- Add helper text below button explaining next step
- Use icons consistently (✓ for continue, ⚠️ for review, 🔒 for locked)
- Add tooltip on hover explaining state
- Disable button with clear visual (grayed out, cursor: not-allowed) when action not available

**HTML:**
```html
<div class="deploy-btn-wrapper">
  <button id="at-deploy-btn" class="deploy-btn pre-deploy" aria-label="Continue to next step">
    <span class="deploy-icon">✓</span>
    <span class="deploy-label">CONTINUE</span>
  </button>
  <div class="deploy-helper" id="deploy-helper">
    Acknowledge weather forecast to proceed
  </div>
</div>
```

**CSS:**
```css
.deploy-btn-wrapper {
  position: relative;
}

.deploy-helper {
  font-size: 10px;
  color: var(--text-tertiary);
  text-align: center;
  margin-top: 6px;
  line-height: 1.4;
}

.deploy-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  filter: grayscale(0.5);
}
```

**Impact:** Users understand what to do next, reduces confusion.

---

### 5. Add Card Hover Actions (Effort: 2 hours)

**Problem:** Users don't know cards are clickable or what actions are available.

**Solution:**
- On card hover, show action buttons (Expand, Open in inspector, Pin)
- Use subtle fade-in animation
- Keep preview click for modal, but add explicit action bar

**HTML:**
```html
<div class="ov-card" data-card-id="weather">
  <div class="ov-card-head">
    <div class="ov-card-title">...</div>
    <div class="ov-card-actions" style="display: none;">
      <button class="ov-card-action" title="Expand">⤢</button>
      <button class="ov-card-action" title="Open in inspector">🔍</button>
      <button class="ov-card-action" title="Pin">📌</button>
    </div>
  </div>
  ...
</div>
```

**CSS:**
```css
.ov-card-actions {
  display: flex;
  gap: 4px;
  opacity: 0;
  transform: translateY(-4px);
  transition: opacity 0.2s, transform 0.2s;
}

.ov-card:hover .ov-card-actions {
  opacity: 1;
  transform: translateY(0);
}

.ov-card-action {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: var(--text-secondary);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  transition: all 0.15s;
}

.ov-card-action:hover {
  background: rgba(255, 255, 255, 0.12);
  color: var(--text-primary);
}
```

**Impact:** Discoverability of card actions improves.

---

### 6. Improve Stepper Visual Feedback (Effort: 1 hour)

**Problem:** Stepper steps are clickable but don't indicate what will happen.

**Solution:**
- Add tooltip on hover: "Review weather warnings"
- Show step description below label
- Animate active step pulse
- Add keyboard navigation (arrow keys)

**CSS:**
```css
.ov-hstep {
  position: relative;
}

.ov-hstep::after {
  content: attr(data-tooltip);
  position: absolute;
  bottom: calc(100% + 8px);
  left: 50%;
  transform: translateX(-50%) translateY(4px);
  padding: 4px 10px;
  background: rgba(15, 23, 42, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 6px;
  font-size: 10px;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s, transform 0.2s;
}

.ov-hstep:hover::after {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}

.ov-hstep-desc {
  font-size: 9px;
  color: var(--text-tertiary);
  margin-top: 2px;
  display: none;
}

.ov-hstep:hover .ov-hstep-desc {
  display: block;
}
```

**Impact:** Users understand stepper interactions, reduces trial-and-error.

---

## Medium-Term Enhancements

### 7. Add Card Priority Customization (Effort: 4 hours)

**Problem:** Fixed priority tiers don't match user needs. A thru-hiker cares about water; a climber cares about weather.

**Solution:**
- Let users drag cards to reorder
- Save custom order to localStorage
- Persist collapsed/expanded state per card
- Show "Reset to default" button

**Implementation:**
```javascript
var CARD_ORDER_KEY = 'at_card_order';

function atSaveCardOrder(canvas) {
  var cards = canvas.querySelectorAll('.ov-card[data-card-id]');
  var order = [];
  cards.forEach(function(card) {
    order.push(card.getAttribute('data-card-id'));
  });
  try { localStorage.setItem(CARD_ORDER_KEY, JSON.stringify(order)); } catch (_) {}
}

function atApplyCardOrder(canvas) {
  try {
    var order = JSON.parse(localStorage.getItem(CARD_ORDER_KEY));
    if (!order || !Array.isArray(order)) return;
    
    var grid = canvas.querySelector('#ov-focus-grid');
    if (!grid) return;
    
    order.forEach(function(cardId) {
      var card = grid.querySelector('[data-card-id="' + cardId + '"]');
      if (card) grid.appendChild(card);
    });
  } catch (_) {}
}
```

**Impact:** Users personalize their view, increases satisfaction.

---

### 8. Add Contextual Quick Actions (Effort: 3 hours)

**Problem:** Common actions are buried in inspector or require multiple clicks.

**Solution:**
- Floating action button (FAB) in bottom-right corner
- Expands to show 4-6 quick actions based on trip state
- Pre-deploy: "Check Weather", "Pack Gear", "Start Trip"
- Active: "Add Note", "Log Waypoint", "Take Photo", "End Day"
- Complete: "View Summary", "Share Trip", "Export GPX"

**HTML:**
```html
<div class="at-fab" id="at-fab">
  <button class="at-fab-main" aria-label="Quick actions">+</button>
  <div class="at-fab-actions">
    <button class="at-fab-item" data-action="note">📓 Note</button>
    <button class="at-fab-item" data-action="photo">📷 Photo</button>
    <button class="at-fab-item" data-action="waypoint">📍 Waypoint</button>
    <button class="at-fab-item" data-action="weather">🌤 Weather</button>
  </div>
</div>
```

**CSS:**
```css
.at-fab {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 100;
}

.at-fab-main {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: linear-gradient(135deg, #06b6d4, #0891b2);
  border: none;
  color: #fff;
  font-size: 24px;
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(6, 182, 212, 0.4);
  transition: transform 0.2s, box-shadow 0.2s;
}

.at-fab-main:hover {
  transform: scale(1.08);
  box-shadow: 0 6px 24px rgba(6, 182, 212, 0.5);
}

.at-fab-actions {
  position: absolute;
  bottom: 70px;
  right: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  opacity: 0;
  transform: translateY(10px);
  pointer-events: none;
  transition: opacity 0.2s, transform 0.2s;
}

.at-fab.open .at-fab-actions {
  opacity: 1;
  transform: translateY(0);
  pointer-events: auto;
}

.at-fab-item {
  height: 44px;
  padding: 0 16px;
  border-radius: 22px;
  background: rgba(15, 23, 42, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
}
```

**Impact:** One-tap access to common actions, faster workflow.

---

### 9. Add Smart Card Recommendations (Effort: 4 hours)

**Problem:** Users don't discover all card features. Celestial card hidden because users don't know it exists.

**Solution:**
- Highlight cards with new data or relevant to current context
- "New: Lunar phase data available" badge
- "Based on your route: check pitch suggestions" tooltip
- Auto-expand cards with high-priority advisories

**Implementation:**
```javascript
function atGetCardRecommendations(draft) {
  var recs = [];
  
  // Check if weather data just arrived
  if (draft.forecastSource === 'live') {
    recs.push({ card: 'weather', reason: 'Live weather available', priority: 'high' });
  }
  
  // Check if gear is incomplete and trip is starting soon
  if (draft.durationDays <= 2 && !draft.gearComplete) {
    recs.push({ card: 'gear', reason: 'Gear not packed for upcoming trip', priority: 'high' });
  }
  
  // Check if celestial data is interesting (full moon during trip)
  var lunar = atComputeLunarPhase(draft);
  if (lunar && lunar.illumination > 90) {
    recs.push({ card: 'celestial', reason: 'Full moon during your trip!', priority: 'medium' });
  }
  
  return recs;
}

function atApplyRecommendations(canvas, recs) {
  recs.forEach(function(rec) {
    var card = canvas.querySelector('[data-card-id="' + rec.card + '"]');
    if (!card) return;
    
    // Add pulse animation
    card.classList.add('tier-1'); // upgrade visual weight
    
    // Add badge
    var badge = document.createElement('div');
    badge.className = 'ov-card-rec-badge';
    badge.textContent = rec.reason;
    card.querySelector('.ov-card-head').appendChild(badge);
  });
}
```

**Impact:** Users discover features, increased engagement.

---

### 10. Add Offline Mode & Sync Status (Effort: 5 hours)

**Problem:** App breaks when offline (no weather, no map tiles). Users don't know why.

**Solution:**
- Detect offline status via `navigator.onLine`
- Show banner: "Offline — using cached data"
- Disable sync-dependent features (weather refresh, map tiles)
- Queue actions (notes, waypoints) for sync when back online
- Show sync status icon in header

**HTML:**
```html
<div class="at-offline-banner" id="at-offline-banner" style="display: none;">
  <span class="offline-ic">📡</span>
  <span class="offline-text">Offline — showing cached data</span>
  <span class="offline-queue" id="offline-queue"></span>
</div>
```

**CSS:**
```css
.at-offline-banner {
  position: sticky;
  top: 0;
  z-index: 90;
  padding: 8px 16px;
  background: rgba(245, 158, 11, 0.15);
  border-bottom: 1px solid rgba(245, 158, 11, 0.3);
  color: var(--warning);
  font-size: 11px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 8px;
}

.at-offline-banner .offline-queue {
  margin-left: auto;
  font-size: 10px;
  opacity: 0.8;
}
```

**JavaScript:**
```javascript
function atWireOfflineMode(canvas) {
  var banner = canvas.querySelector('#at-offline-banner');
  if (!banner) return;
  
  function updateStatus() {
    if (navigator.onLine) {
      banner.style.display = 'none';
    } else {
      banner.style.display = 'flex';
    }
  }
  
  window.addEventListener('online', updateStatus);
  window.addEventListener('offline', updateStatus);
  updateStatus();
}
```

**Impact:** Users understand connectivity issues, app remains usable offline.

---

## Long-Term Vision

### 11. Adaptive Card Layout

**Vision:** Cards automatically reorder based on usage patterns, time of day, and trip phase.

**Examples:**
- Morning: Show Today + Weather + Gear prominently
- Afternoon: Show Timer + Map + Hydration
- Evening: Show Celestial + Debrief + Journal
- Bad weather: Show Advisory + Weather larger

**Implementation:**
```javascript
function atGetAdaptiveLayout(draft, timeOfDay) {
  var layout = [];
  
  // Always show these
  layout.push('weather');
  layout.push('score');
  
  // Time-based
  if (timeOfDay === 'morning') {
    layout.push('today');
    layout.push('gear');
  } else if (timeOfDay === 'afternoon') {
    layout.push('timer');
    layout.push('map');
    layout.push('hydration');
  } else {
    layout.push('celestial');
    layout.push('debrief');
  }
  
  // Weather-based
  var advisories = atDeriveAdvisories(draft);
  if (advisories.length > 2) {
    layout.unshift('insights'); // move to front
  }
  
  return layout;
}
```

---

### 12. Voice Commands

**Vision:** Hands-free operation during trip using Web Speech API.

**Commands:**
- "Add note" → Opens journal input
- "Current location" → Shows map panel
- "Weather update" → Refreshes weather card
- "End day" → Logs waypoint + updates timer
- "How much water" → Reads hydration target

**Implementation:**
```javascript
function atInitVoiceCommands(canvas) {
  if (!('webkitSpeechRecognition' in window)) return;
  
  var recognition = new webkitSpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = false;
  
  recognition.onresult = function(event) {
    var cmd = event.results[event.results.length - 1][0].transcript.toLowerCase();
    
    if (cmd.includes('add note')) {
      globalShowPanel('journal');
      document.getElementById('at-journal-input').focus();
    } else if (cmd.includes('weather')) {
      globalShowPanel('weather');
    } else if (cmd.includes('end day')) {
      globalLogWaypoint();
    }
  };
  
  // Start listening when trip is active
  if (atDeriveTripState() === 'active') {
    recognition.start();
  }
}
```

---

### 13. Predictive Insights & Alerts

**Vision:** App proactively warns about upcoming challenges.

**Examples:**
- "Storm approaching in 2 hours — consider seeking shelter"
- "You're 30% behind pace — adjust route or camp early"
- "Water source 500m ahead — last reliable source for 5km"
- "Sunset in 45 minutes — set up camp soon"

**Implementation:**
```javascript
function atComputePredictiveAlerts(draft, currentLocation) {
  var alerts = [];
  
  // Weather prediction
  var weather = window.__tdWeatherService.getWeatherData(draft.origin, false, 'live');
  if (weather && weather.hourly) {
    var nextHours = weather.hourly.slice(0, 3);
    nextHours.forEach(function(hour) {
      if (hour.rain > 50) {
        alerts.push({
          severity: 'high',
          icon: '🌧️',
          title: 'Rain incoming',
          message: 'Heavy rain expected in ' + hour.time + '. Seek shelter.'
        });
      }
    });
  }
  
  // Pace prediction
  var pace = atComputeCurrentPace(draft, currentLocation);
  if (pace < draft.targetPace * 0.7) {
    alerts.push({
      severity: 'med',
      icon: '⏱️',
      title: 'Behind pace',
      message: 'You\'re 30% behind schedule. Consider adjusting route.'
    });
  }
  
  return alerts;
}
```

---

### 14. Collaborative Trip Tracking

**Vision:** Share trip progress with friends/family in real-time.

**Features:**
- Generate share link (read-only)
- Live location sharing (WebSocket or polling)
- Check-in messages ("Made it to summit!")
- Emergency contact notification

**Implementation:**
```javascript
function atShareTrip() {
  var tripId = atReadTripDraft().id;
  var shareUrl = window.location.origin + '/trip/' + tripId + '?viewer=true';
  
  // Copy to clipboard
  navigator.clipboard.writeText(shareUrl);
  
  // Show toast
  globalShowToast('Link copied', 'Share this link to let others track your trip.');
}

function atCheckIn(message) {
  var checkin = {
    tripId: atReadTripDraft().id,
    location: atGetCurrentLocation(),
    message: message,
    timestamp: new Date().toISOString()
  };
  
  // POST to server
  fetch('/api/checkins', {
    method: 'POST',
    body: JSON.stringify(checkin)
  });
}
```

---

### 15. Trip Template System

**Vision:** Save successful trips as templates for future use.

**Features:**
- Save current trip as template (gear list, route, settings)
- Browse community templates
- Apply template to new trip
- Template ratings and reviews

**Data model:**
```javascript
var TRIP_TEMPLATES = {
  'pct-section-j': {
    name: 'PCT Section J',
    author: 'user123',
    rating: 4.8,
    downloads: 1247,
    gear: ['Tent', 'Bag', 'Stove', ...],
    route: { origin: 'Mather Pass', destination: 'Devils Postpile', distance: 180 },
    settings: { intensity: 'high', activity: 'hike' }
  }
};
```

---

## Accessibility Improvements

### 16. Screen Reader Announcements for State Changes

**Current issue:** Deploy button changes text but screen readers don't announce it.

**Fix:**
```javascript
var liveRegion = document.createElement('div');
liveRegion.setAttribute('aria-live', 'polite');
liveRegion.className = 'sr-only';
liveRegion.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);';
document.body.appendChild(liveRegion);

// On deploy button change:
liveRegion.textContent = 'Deploy button: ' + btn.querySelector('.deploy-label').textContent;
```

### 17. Keyboard Navigation for Focus Grid

**Current issue:** Cards focusable via Tab but no arrow-key navigation.

**Fix:**
```javascript
var grid = canvas.querySelector('#ov-focus-grid');
if (grid) {
  grid.addEventListener('keydown', function(e) {
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      var cards = Array.from(grid.querySelectorAll('.ov-card'));
      var current = cards.indexOf(document.activeElement.closest('.ov-card'));
      if (current === -1) return;
      
      var next;
      if (e.key === 'ArrowRight') next = (current + 1) % cards.length;
      if (e.key === 'ArrowLeft') next = (current - 1 + cards.length) % cards.length;
      if (e.key === 'ArrowDown') next = Math.min(current + 2, cards.length - 1);
      if (e.key === 'ArrowUp') next = Math.max(current - 2, 0);
      
      cards[next].focus();
    }
  });
}
```

### 18. Focus Trap for Inspector Panels

**Current issue:** Tab order escapes inspector when panels open.

**Fix:**
```javascript
function atTrapFocus(container) {
  var focusable = container.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
  if (!focusable.length) return;
  
  var first = focusable[0];
  var last = focusable[focusable.length - 1];
  
  container.addEventListener('keydown', function(e) {
    if (e.key !== 'Tab') return;
    
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });
}
```

---

## Performance Optimizations

### 19. Lazy Mount Inspector Panels

**Problem:** All 12 inspector panels mount immediately, even if never viewed.

**Solution:**
- Mount only default panel (journal)
- Mount others on first navigation
- Unmount panels when not visible

```javascript
var mountedPanels = {};

function globalShowPanel(panelName) {
  // ... existing code ...
  
  // Lazy mount
  if (!mountedPanels[panelName] && panelMountFunctions[panelName]) {
    var panelEl = document.querySelector('[data-panel-name="' + panelName + '"]');
    if (panelEl) {
      panelMountFunctions[panelName](panelEl);
      mountedPanels[panelName] = true;
    }
  }
}
```

### 20. Debounce Card Hydration

**Problem:** Cards hydrate simultaneously on mount, causing jank.

**Solution:**
```javascript
function atHydrateBriefingCards(canvas) {
  var cards = ['overview', 'weather', 'lunar', 'sky', 'advisory', 'trends', 'pitches'];
  var idx = 0;
  
  function hydrateNext() {
    if (idx >= cards.length) return;
    
    var cardName = cards[idx++];
    try {
      switch(cardName) {
        case 'overview': atHydrateOverview(canvas, draft); break;
        case 'weather': atHydrateWeatherCard(canvas, draft); break;
        // ...
      }
    } catch (_) {}
    
    // Schedule next card
    if (idx < cards.length) {
      requestIdleCallback(hydrateNext, { timeout: 50 });
    }
  }
  
  hydrateNext();
}
```

---

## Feature Roadmap

### Phase 1: Polish (2 weeks)
- [x] Card priority tiers
- [x] Smooth expand/collapse animation
- [x] Loading skeletons
- [x] Deploy button helper text
- [x] Card hover actions
- [x] Stepper tooltips

### Phase 2: Intelligence (3 weeks)
- [ ] Contextual quick actions (FAB)
- [ ] Smart card recommendations
- [ ] Offline mode + sync queue
- [ ] Predictive alerts

### Phase 3: Collaboration (4 weeks)
- [ ] Share trip link
- [ ] Live location sharing
- [ ] Check-in messages
- [ ] Emergency contacts

### Phase 4: Advanced (6 weeks)
- [ ] Adaptive layout
- [ ] Voice commands
- [ ] Trip templates
- [ ] Collaborative planning

---

## Success Metrics

### Quantitative
- **Time to first action:** Target < 5 seconds (from view load to first interaction)
- **Card scan time:** Target < 3 seconds to find specific card
- **Deploy success rate:** Target > 90% complete state machine without help
- **Journal usage:** Target > 60% of active trips have ≥1 note
- **Offline resilience:** Target < 2s to show offline banner

### Qualitative
- **User interviews:** "I know what to do next"
- **Support tickets:** Reduce "active trip" confusion by 40%
- **NPS score:** Active trip satisfaction > 8/10
- **Feature discovery:** > 50% users interact with ≥5 cards

---

## Appendix: Design Inspiration

### References
- **Strava** — Activity feed with progressive disclosure
- **Google Maps** — Contextual quick actions based on location
- **Notion** — Drag-and-drop page reordering
- **Linear** — Keyboard-first navigation, focus management
- **Things 3** — Smooth animations, beautiful skeletons

### Competitor Analysis
| Feature | Strava | Google Maps | AllTrails | This Project |
|---------|--------|-------------|-----------|--------------|
| Offline mode | ✅ | ✅ | ✅ | ❌ TODO |
| Quick actions | ✅ | ✅ | ❌ | ❌ TODO |
| Voice commands | ❌ | ✅ | ❌ | ❌ TODO |
| Adaptive UI | ❌ | ✅ | ❌ | ❌ TODO |
| Trip sharing | ✅ | ✅ | ❌ | ❌ TODO |
| Templates | ❌ | ❌ | ❌ | ❌ TODO |

---

**Next Steps:**
1. Review this document with the team
2. Prioritize Phase 1 items for immediate sprint
3. Run usability test with 5 hikers to validate pain points
4. Create Figma prototypes for card priority system
5. Instrument analytics for feature usage (Phase 2)

**Cross-reference:** PHASE_4.2_SPEC.md, PHASE_4.4_SPEC.md, proposal/active_trip_uiux_gap.md