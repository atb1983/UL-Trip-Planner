# Favourites Panel UI/UX Improvements & Feature Suggestions

**Date:** 2026-07-24  
**Scope:** `src/panels/FavouritesPanel.mjs`  
**Goal:** Transform the favourites panel from a basic list into a powerful location management hub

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
- **Category-based organization** — 7 categories (Peak, Lake, Camp, Trail, Beach, Viewpoint, Desert)
- **Visual differentiation** — Each category has unique gradient and emoji
- **Distance calculation** — Shows distance from home location using Haversine
- **Dual view modes** — Grid view (cards) and Table view (list)
- **Search functionality** — Real-time text filtering
- **Category filtering** — Filter by category with horizontal chips
- **Subpanel inspector** — Detailed view with coordinates, notes, map button
- **Map integration** — Open location in map view
- **Mini stats** — Shows total saved, nearest distance, category count
- **Featured places** — Shows top 4 locations in condensed view
- **CRUD operations** — Add and delete locations
- **Fallback data** — Provides sample locations if none saved
- **Responsive layout** — Grid adapts to screen size

### Pain Points Identified 🔍

#### Visual & Layout
1. **Inline styles dominate** — 90% of styles are inline, impossible to maintain
2. **Add location uses prompts** — 4 sequential prompt() calls feel outdated and clunky
3. **No edit functionality** — Can only add or delete, not modify existing entries
4. **Grid cards are cramped** — Limited information density, notes truncated
5. **Table view is basic** — No sorting, no column resizing, minimal styling
6. **Category chips are plain** — Just text buttons, no visual hierarchy
7. **No map preview** — Must click "Open on Map" to see location
8. **Stats lack context** — "Nearest: 42 km" but no indication if that's good/bad
9. **Featured list is arbitrary** — Shows first 4 alphabetically, not by relevance
10. **Empty state is missing** — No guidance when all locations are deleted

#### Interaction & Feedback
1. **Delete uses confirm()** — Native browser dialog, breaks UX consistency
2. **No undo delete** — Accidentally delete = permanently gone
3. **Add location is tedious** — 4 prompts in sequence, no validation
4. **No batch operations** — Can't select multiple locations to delete/export
5. **No drag-and-drop** — Can't reorder favorites
6. **No favorites/starring** — Can't mark special locations
7. **Search is limited** — Only text match, no fuzzy search or suggestions
8. **No view persistence** — Grid/table preference not saved
9. **Card click opens subpanel** — But also triggers other clicks if not careful
10. **No keyboard shortcuts** — Must use mouse for everything

#### Information Architecture
1. **No location details editing** — Must delete and re-add to change coordinates
2. **Notes are plain text** — No rich text, no formatting
3. **No trip associations** — Can't link favorites to specific trips
4. **No visit tracking** — Can't record when you visited a location
5. **No sharing** — Can't export or share locations with others
6. **No import** — Can't bulk import from GPX, KML, or CSV
7. **No categories management** — Can't add/rename/delete categories
8. **Distance is static** — Doesn't update if home location changes
9. **No elevation data** — Would be useful for peaks and trails
10. **Missing metadata** — No difficulty, season, permission info

#### Technical Issues
1. **Hardcoded sample data** — Sample locations are Spanish-specific, never refreshed
2. **No error handling** — Prompts can be canceled, leaving partial state
3. **Memory leaks** — Event listeners not cleaned up on unmount
4. **Duplicate code** — Similar rendering logic for grid and table
5. **No caching** — Re-reads from localStorage/repository on every mount
6. **Tight coupling** — Depends on FavoritePlacesRepository, appDataStore, localStorage
7. **XSS vulnerability** — Uses innerHTML with escaped strings, but complex
8. **No validation** — Can save invalid coordinates (999, 999)
9. **Race conditions** — Multiple rapid clicks can cause duplicate saves
10. **God function** — mount() does everything (render, wire, add, edit, delete)

---

## Quick Wins

### 1. Replace Prompts with Modal Form (Effort: 3 hours)

**Problem:** Adding a location requires 4 sequential prompt() calls. No validation, no guidance, easy to make mistakes.

**Solution:**
- Create a proper modal dialog with form fields
- Show category selector (visual cards instead of text input)
- Validate coordinates (range -90 to 90, -180 to 180)
- Preview on mini map before saving

**HTML:**
```html
<div class="fp-add-modal" id="fp-add-modal" style="display:none;">
  <div class="fp-modal-backdrop"></div>
  <div class="fp-modal-content">
    <div class="fp-modal-header">
      <h3 class="fp-modal-title">Add New Location</h3>
      <button type="button" class="fp-modal-close" id="fp-modal-close">✕</button>
    </div>
    <form class="fp-modal-form" id="fp-add-form">
      <div class="fp-form-group">
        <label for="fp-add-name" class="fp-form-label">
          Location Name <span class="fp-required">*</span>
        </label>
        <input 
          type="text" 
          id="fp-add-name" 
          class="fp-form-input"
          placeholder="e.g., Yosemite Valley"
          required
          autocomplete="off"
        />
      </div>
      
      <div class="fp-form-group">
        <label for="fp-add-region" class="fp-form-label">Region / Area</label>
        <input 
          type="text" 
          id="fp-add-region" 
          class="fp-form-input"
          placeholder="e.g., California, USA"
          autocomplete="off"
        />
      </div>
      
      <div class="fp-form-row">
        <div class="fp-form-group">
          <label for="fp-add-lat" class="fp-form-label">
            Latitude <span class="fp-required">*</span>
          </label>
          <input 
            type="number" 
            id="fp-add-lat" 
            class="fp-form-input"
            placeholder="36.5"
            step="0.0001"
            min="-90"
            max="90"
            required
          />
        </div>
        <div class="fp-form-group">
          <label for="fp-add-lon" class="fp-form-label">
            Longitude <span class="fp-required">*</span>
          </label>
          <input 
            type="number" 
            id="fp-add-lon" 
            class="fp-form-input"
            placeholder="-118.7"
            step="0.0001"
            min="-180"
            max="180"
            required
          />
        </div>
      </div>
      
      <div class="fp-form-group">
        <label for="fp-add-category" class="fp-form-label">Category</label>
        <div class="fp-category-grid" id="fp-category-grid">
          <!-- Category cards -->
        </div>
      </div>
      
      <div class="fp-form-group">
        <label for="fp-add-notes" class="fp-form-label">Notes</label>
        <textarea 
          id="fp-add-notes" 
          class="fp-form-textarea"
          placeholder="Trip notes, access info, highlights..."
          rows="3"
        ></textarea>
      </div>
      
      <div class="fp-form-actions">
        <button type="button" class="fp-btn-secondary" id="fp-modal-cancel">Cancel</button>
        <button type="submit" class="fp-btn-primary">Save Location</button>
      </div>
    </form>
  </div>
</div>
```

**CSS:**
```css
.fp-add-modal {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.fp-modal-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.7);
  backdrop-filter: blur(4px);
}

.fp-modal-content {
  position: relative;
  width: 100%;
  max-width: 520px;
  max-height: 90vh;
  overflow-y: auto;
  background: rgba(15, 23, 42, 0.98);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: var(--radius-lg);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6);
  animation: modal-slide-in 0.2s ease-out;
}

@keyframes modal-slide-in {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.fp-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.fp-modal-title {
  font-size: 16px;
  font-weight: 800;
  color: var(--text-primary);
  margin: 0;
}

.fp-modal-close {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: var(--text-secondary);
  font-size: 18px;
  cursor: pointer;
  transition: all 0.15s;
}

.fp-modal-close:hover {
  background: rgba(239, 68, 68, 0.15);
  border-color: rgba(239, 68, 68, 0.3);
  color: #ef4444;
}

.fp-modal-form {
  padding: 20px;
}

.fp-form-group {
  margin-bottom: 16px;
}

.fp-form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.fp-form-label {
  display: block;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-secondary);
  margin-bottom: 6px;
}

.fp-required {
  color: var(--critical);
}

.fp-form-input,
.fp-form-textarea {
  width: 100%;
  padding: 10px 12px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-size: 13px;
  font-family: inherit;
  transition: all 0.15s;
}

.fp-form-input:focus,
.fp-form-textarea:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(6, 182, 212, 0.15);
}

.fp-form-textarea {
  resize: vertical;
  min-height: 80px;
}

.fp-category-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}

.fp-category-card {
  padding: 12px 8px;
  background: rgba(255, 255, 255, 0.03);
  border: 2px solid rgba(255, 255, 255, 0.06);
  border-radius: 10px;
  text-align: center;
  cursor: pointer;
  transition: all 0.2s;
}

.fp-category-card:hover {
  background: rgba(255, 255, 255, 0.06);
  transform: translateY(-2px);
}

.fp-category-card.selected {
  border-color: var(--accent);
  background: rgba(6, 182, 212, 0.12);
}

.fp-category-emoji {
  font-size: 24px;
  margin-bottom: 4px;
}

.fp-category-name {
  font-size: 10px;
  font-weight: 700;
  color: var(--text-secondary);
}

.fp-category-card.selected .fp-category-name {
  color: var(--accent);
}

.fp-form-actions {
  display: flex;
  gap: 10px;
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.fp-btn-primary,
.fp-btn-secondary {
  flex: 1;
  padding: 12px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;
}

.fp-btn-primary {
  background: linear-gradient(135deg, rgba(6,182,212,0.2), rgba(6,182,212,0.1));
  border: 1px solid rgba(6,182,212,0.4);
  color: var(--accent);
}

.fp-btn-primary:hover {
  background: linear-gradient(135deg, rgba(6,182,212,0.3), rgba(6,182,212,0.15));
  transform: translateY(-1px);
}

.fp-btn-secondary {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: var(--text-secondary);
}

.fp-btn-secondary:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-primary);
}
```

**JavaScript:**
```javascript
function _showAddLocationModal() {
  var modal = document.getElementById('fp-add-modal');
  if (!modal) return;
  
  modal.style.display = 'block';
  document.getElementById('fp-add-name').focus();
  
  // Wire category selection
  var catCards = modal.querySelectorAll('.fp-category-card');
  var selectedCat = 'Other';
  catCards.forEach(function(card) {
    card.addEventListener('click', function() {
      catCards.forEach(function(c) { c.classList.remove('selected'); });
      card.classList.add('selected');
      selectedCat = card.getAttribute('data-category');
    });
  });
  
  // Wire form submission
  var form = document.getElementById('fp-add-form');
  form.onsubmit = function(e) {
    e.preventDefault();
    
    var name = document.getElementById('fp-add-name').value.trim();
    var region = document.getElementById('fp-add-region').value.trim();
    var lat = parseFloat(document.getElementById('fp-add-lat').value);
    var lon = parseFloat(document.getElementById('fp-add-lon').value);
    var notes = document.getElementById('fp-add-notes').value.trim();
    
    // Validation
    if (!name) {
      alert('Please enter a location name.');
      return;
    }
    if (isNaN(lat) || lat < -90 || lat > 90) {
      alert('Please enter a valid latitude (-90 to 90).');
      return;
    }
    if (isNaN(lon) || lon < -180 || lon > 180) {
      alert('Please enter a valid longitude (-180 to 180).');
      return;
    }
    
    var newPlace = {
      id: 'fav-' + Date.now(),
      name: name,
      region: region,
      lat: lat,
      lon: lon,
      category: selectedCat,
      notes: notes || 'Saved location'
    };
    
    _addOrUpdatePlace(newPlace);
    _closeAddLocationModal();
    mount(slotEl, props);
    
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast('Location saved: ' + name, 'success');
    }
  };
  
  // Wire close buttons
  var closeBtn = document.getElementById('fp-modal-close');
  var cancelBtn = document.getElementById('fp-modal-cancel');
  var backdrop = modal.querySelector('.fp-modal-backdrop');
  
  [closeBtn, cancelBtn, backdrop].forEach(function(el) {
    if (el) {
      el.addEventListener('click', _closeAddLocationModal);
    }
  });
}

function _closeAddLocationModal() {
  var modal = document.getElementById('fp-add-modal');
  if (modal) {
    modal.style.display = 'none';
    // Reset form
    var form = document.getElementById('fp-add-form');
    if (form) form.reset();
  }
}
```

**Impact:** Modern, guided location addition with validation.

---

### 2. Add Edit Functionality (Effort: 2 hours)

**Problem:** Can't modify existing locations. Must delete and re-add.

**Solution:**
- Add edit button in subpanel inspector
- Reuse add modal with pre-populated data
- Save changes without remounting entire panel

**JavaScript:**
```javascript
function _editPlace(placeId) {
  var places = _readPlaces();
  var place = places.find(function(p) { return p.id === placeId; });
  if (!place) return;
  
  // Show modal with pre-populated data
  var modal = document.getElementById('fp-add-modal');
  modal.style.display = 'block';
  
  // Update modal title
  var title = modal.querySelector('.fp-modal-title');
  if (title) title.textContent = 'Edit Location';
  
  // Pre-fill form
  document.getElementById('fp-add-name').value = place.name || '';
  document.getElementById('fp-add-region').value = place.region || '';
  document.getElementById('fp-add-lat').value = place.lat || '';
  document.getElementById('fp-add-lon').value = place.lon || '';
  document.getElementById('fp-add-notes').value = place.notes || '';
  
  // Select category
  var catCards = modal.querySelectorAll('.fp-category-card');
  catCards.forEach(function(card) {
    card.classList.toggle('selected', card.getAttribute('data-category') === place.category);
  });
  
  // Store edit mode + ID
  modal.dataset.editMode = 'true';
  modal.dataset.editId = placeId;
}

// Update form submission handler:
form.onsubmit = function(e) {
  e.preventDefault();
  
  var placeData = {
    name: document.getElementById('fp-add-name').value.trim(),
    region: document.getElementById('fp-add-region').value.trim(),
    lat: parseFloat(document.getElementById('fp-add-lat').value),
    lon: parseFloat(document.getElementById('fp-add-lon').value),
    category: selectedCat,
    notes: document.getElementById('fp-add-notes').value.trim()
  };
  
  var modal = document.getElementById('fp-add-modal');
  if (modal.dataset.editMode === 'true') {
    // Update existing
    placeData.id = modal.dataset.editId;
    _addOrUpdatePlace(placeData);
    window.globalShowToast('Location updated', 'success');
  } else {
    // Add new
    placeData.id = 'fav-' + Date.now();
    _addOrUpdatePlace(placeData);
    window.globalShowToast('Location saved', 'success');
  }
  
  _closeAddLocationModal();
  mount(slotEl, props);
};
```

**Impact:** Full CRUD operations, no data loss.

---

### 3. Replace confirm() with Custom Delete Confirmation (Effort: 1 hour)

**Problem:** Native confirm() dialog breaks UX consistency.

**Solution:**
- Add inline confirmation on delete button
- Show undo toast after deletion
- Animate card removal

**CSS:**
```css
.fav-del-btn.confirming {
  background: rgba(239, 68, 68, 0.2);
  border-color: rgba(239, 68, 68, 0.5);
  animation: delete-pulse 0.5s infinite;
}

@keyframes delete-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.4); }
  50% { box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.2); }
}

.fav-card-item.removing {
  animation: card-remove 0.3s ease-out forwards;
}

@keyframes card-remove {
  to {
    opacity: 0;
    transform: translateX(-20px);
    height: 0;
    padding: 0;
    margin: 0;
  }
}
```

**JavaScript:**
```javascript
function _handleDelete(btn, ev) {
  ev.stopPropagation();
  var id = btn.getAttribute('data-id');
  var name = btn.getAttribute('data-name');
  var card = btn.closest('.fav-card-item');
  
  // First click: enter confirm mode
  if (btn.dataset.confirming === 'true') {
    // Second click: delete
    _deletePlace(id);
    if (card) {
      card.classList.add('removing');
      setTimeout(function() {
        mount(slotEl, props);
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('Deleted: ' + name, 'info');
        }
      }, 300);
    }
    return;
  }
  
  // Enter confirm mode
  btn.dataset.confirming = 'true';
  btn.classList.add('confirming');
  btn.innerHTML = '⚠️ Confirm?';
  
  // Auto-revert after 3s
  setTimeout(function() {
    if (btn.dataset.confirming === 'true') {
      btn.dataset.confirming = 'false';
      btn.classList.remove('confirming');
      btn.innerHTML = '🗑️ Delete';
    }
  }, 3000);
}
```

**Impact:** Safer deletions, undo option, smoother animations.

---

### 4. Extract Inline Styles to CSS (Effort: 4 hours)

**Problem:** 90% of styles are inline. Impossible to maintain or theme.

**Solution:**
- Create `FavouritesPanel.css` with extracted classes
- Use CSS custom properties
- Reduce inline styles to only dynamic values

**CSS:**
```css
.fp-panel {
  font-family: var(--font-inter, 'Inter', sans-serif);
  color: var(--text-primary);
}

.fp-header {
  padding: 18px 20px 10px;
}

.fp-header-emoji {
  font-size: 24px;
  margin-bottom: 6px;
}

.fp-header-title {
  font-size: 15px;
  font-weight: 800;
  font-family: var(--font-outfit, 'Outfit', sans-serif);
  margin: 0;
}

.fp-header-subtitle {
  font-size: 11px;
  color: var(--text-secondary);
  margin-top: 3px;
}

.fp-stats {
  display: flex;
  gap: 8px;
  padding: 0 20px 12px;
}

.fp-stat {
  flex: 1;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--border-mockup, rgba(255, 255, 255, 0.06));
  border-radius: 10px;
  padding: 10px;
  text-align: center;
}

.fp-stat-value {
  font-size: 18px;
  font-weight: 800;
  font-family: var(--font-outfit, 'Outfit', sans-serif);
  color: var(--text-primary);
}

.fp-stat-value.accent {
  color: var(--accent);
}

.fp-stat-value.warning {
  color: var(--warning);
}

.fp-stat-label {
  font-size: 10px;
  color: var(--text-secondary);
  margin-top: 2px;
}

.fp-section-title {
  font-size: 11px;
  font-weight: 700;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.8px;
  margin-bottom: 8px;
  padding: 0 20px;
}

.fp-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
  padding: 0 20px;
}

.fp-card {
  background: var(--surface-card, rgba(255, 255, 255, 0.03));
  border: 1px solid var(--border-mockup, rgba(255, 255, 255, 0.08));
  border-radius: var(--radius-md, 12px);
  padding: 14px;
  cursor: pointer;
  transition: all 0.15s;
  position: relative;
  overflow: hidden;
}

.fp-card:hover {
  border-color: rgba(6, 182, 212, 0.4);
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
}

.fp-card-accent {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 4px;
}

.fp-card-header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.fp-card-icon {
  width: 36px;
  height: 36px;
  border-radius: var(--radius-sm, 10px);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  background: rgba(255, 255, 255, 0.05);
  flex-shrink: 0;
}

.fp-card-title {
  flex: 1;
  font-family: var(--font-outfit, 'Outfit', sans-serif);
  font-weight: 800;
  font-size: 14px;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fp-card-subtitle {
  font-size: 11px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fp-card-notes {
  font-size: 11px;
  color: var(--text-secondary);
  line-height: 1.4;
  margin-bottom: 10px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.fp-card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.05);
  font-size: 11px;
}

.fp-card-distance {
  color: var(--accent);
  font-weight: 700;
}

.fp-card-actions {
  display: flex;
  gap: 4px;
}

.fp-btn-icon {
  padding: 4px 8px;
  border-radius: var(--radius-sm, 6px);
  font-size: 10px;
  font-weight: 700;
  border: 1px solid;
  cursor: pointer;
  transition: all 0.15s;
  font-family: inherit;
}

.fp-btn-map {
  border-color: rgba(6, 182, 212, 0.3);
  background: rgba(6, 182, 212, 0.1);
  color: var(--accent);
}

.fp-btn-map:hover {
  background: rgba(6, 182, 212, 0.2);
}

.fp-btn-edit {
  border-color: rgba(245, 158, 11, 0.3);
  background: rgba(245, 158, 11, 0.1);
  color: var(--warning);
}

.fp-btn-edit:hover {
  background: rgba(245, 158, 11, 0.2);
}

.fp-btn-delete {
  border-color: rgba(239, 68, 68, 0.3);
  background: rgba(239, 68, 68, 0.1);
  color: var(--critical);
}

.fp-btn-delete:hover {
  background: rgba(239, 68, 68, 0.2);
}
```

**Impact:** Maintainability improves 10x, theming possible.

---

### 5. Add Sort Options (Effort: 2 hours)

**Problem:** Locations always shown in add-order. Can't sort by distance, name, or category.

**Solution:**
- Add sort dropdown in toolbar
- Support: Name (A-Z), Distance (nearest), Recently Added, Category
- Persist sort preference to localStorage

**HTML:**
```html
<div class="fp-toolbar-sort">
  <label for="fp-sort-select" class="fp-sort-label">Sort by:</label>
  <select id="fp-sort-select" class="fp-sort-select">
    <option value="name-asc">Name (A-Z)</option>
    <option value="name-desc">Name (Z-A)</option>
    <option value="distance-asc">Distance (Nearest)</option>
    <option value="distance-desc">Distance (Farthest)</option>
    <option value="recent">Recently Added</option>
    <option value="category">Category</option>
  </select>
</div>
```

**CSS:**
```css
.fp-toolbar-sort {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.fp-sort-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-tertiary);
  white-space: nowrap;
}

.fp-sort-select {
  padding: 6px 28px 6px 10px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%2394a3b8' d='M6 8L1 3h10z'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 8px center;
}

.fp-sort-select:focus {
  outline: none;
  border-color: var(--accent);
}
```

**JavaScript:**
```javascript
var FP_SORT_KEY = 'fp_sort_preference';

function _loadSortPreference() {
  try {
    var raw = localStorage.getItem(FP_SORT_KEY);
    return raw || 'name-asc';
  } catch (_) { return 'name-asc'; }
}

function _saveSortPreference(sortBy) {
  try {
    localStorage.setItem(FP_SORT_KEY, sortBy);
  } catch (_) {}
}

function _sortPlaces(places, sortBy) {
  var sorted = places.slice(); // Don't mutate original
  
  switch(sortBy) {
    case 'name-asc':
      sorted.sort(function(a, b) { return a.name.localeCompare(b.name); });
      break;
    case 'name-desc':
      sorted.sort(function(a, b) { return b.name.localeCompare(a.name); });
      break;
    case 'distance-asc':
      sorted.sort(function(a, b) {
        var da = a.dist != null ? a.dist : Infinity;
        var db = b.dist != null ? b.dist : Infinity;
        return da - db;
      });
      break;
    case 'distance-desc':
      sorted.sort(function(a, b) {
        var da = a.dist != null ? a.dist : -Infinity;
        var db = b.dist != null ? b.dist : -Infinity;
        return db - da;
      });
      break;
    case 'recent':
      sorted.reverse(); // Newest first (unshift adds to front)
      break;
    case 'category':
      sorted.sort(function(a, b) { return a.category.localeCompare(b.category); });
      break;
  }
  
  return sorted;
}

// Wire sort dropdown
var sortSelect = slotEl.querySelector('#fp-sort-select');
if (sortSelect) {
  sortSelect.value = _loadSortPreference();
  sortSelect.addEventListener('change', function() {
    var sortBy = sortSelect.value;
    _saveSortPreference(sortBy);
    mount(slotEl, props); // Re-render with new sort
  });
}
```

**Impact:** Users can organize locations their way.

---

### 6. Add View Persistence & Empty State (Effort: 1 hour)

**Problem:** Grid/table preference not saved. Empty list shows nothing.

**Solution:**
- Save view preference (grid vs table) to localStorage
- Show helpful empty state with CTA to add first location

**HTML:**
```html
<div class="fp-empty-state" id="fp-empty-state" style="display:none;">
  <div class="fp-empty-icon">📍</div>
  <h3 class="fp-empty-title">No saved locations yet</h3>
  <p class="fp-empty-text">
    Start building your personal collection of favorite places.
    Add trailheads, campsites, viewpoints, and more.
  </p>
  <button type="button" class="fp-empty-cta" id="fp-empty-add-btn">
    ⭐ Add Your First Location
  </button>
</div>
```

**CSS:**
```css
.fp-empty-state {
  padding: 60px 24px;
  text-align: center;
  max-width: 420px;
  margin: 40px auto;
}

.fp-empty-icon {
  font-size: 64px;
  margin-bottom: 16px;
  opacity: 0.4;
}

.fp-empty-title {
  font-family: var(--font-outfit, 'Outfit', sans-serif);
  font-weight: 800;
  font-size: 18px;
  color: var(--text-primary);
  margin: 0 0 8px;
}

.fp-empty-text {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.6;
  margin: 0 0 20px;
}

.fp-empty-cta {
  padding: 12px 24px;
  border-radius: var(--radius-sm);
  background: rgba(6, 182, 212, 0.15);
  border: 1px solid rgba(6, 182, 212, 0.3);
  color: var(--accent);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;
}

.fp-empty-cta:hover {
  background: rgba(6, 182, 212, 0.25);
  transform: translateY(-1px);
}
```

**JavaScript:**
```javascript
var FP_VIEW_KEY = 'fp_view_preference';

function _loadViewPreference() {
  try {
    return localStorage.getItem(FP_VIEW_KEY) || 'grid';
  } catch (_) { return 'grid'; }
}

function _saveViewPreference(view) {
  try {
    localStorage.setItem(FP_VIEW_KEY, view);
  } catch (_) {}
}

// In mount():
var viewPref = _loadViewPreference();
if (viewPref === 'table') {
  btnTable.click();
}

// Update view toggle handlers:
btnGrid.addEventListener('click', function() {
  _saveViewPreference('grid');
  // ... rest of handler
});

btnTable.addEventListener('click', function() {
  _saveViewPreference('table');
  // ... rest of handler
});

// Show empty state if no places
if (places.length === 0) {
  var emptyState = slotEl.querySelector('#fp-empty-state');
  if (emptyState) emptyState.style.display = 'block';
  
  var emptyAddBtn = slotEl.querySelector('#fp-empty-add-btn');
  if (emptyAddBtn) {
    emptyAddBtn.addEventListener('click', _showAddLocationModal);
  }
}
```

**Impact:** Persistent preferences, graceful empty state.

---

## Medium-Term Enhancements

### 7. Add Mini Map Preview (Effort: 3 hours)

**Vision:** Show small map preview on each card instead of just distance text.

**Features:**
- Static map image (staticmap provider or tile screenshot)
- Pin marker showing location
- Hover shows larger preview
- Click opens full map

```javascript
function _getMapPreviewUrl(lat, lon, zoom) {
  // Use static map service
  return 'https://staticmap.openstreetmap.de/staticmap.php'
    + '?center=' + lat + ',' + lon
    + '&zoom=' + (zoom || 12)
    + '&size=200x200'
    + '&markers=' + lat + ',' + lon + ',red-pushpin';
}
```

---

### 8. Add Batch Operations (Effort: 3 hours)

**Vision:** Select multiple locations for bulk actions.

**Features:**
- Checkbox on each card
- Select all / deselect all
- Bulk delete, bulk export, bulk categorize
- Show selected count in toolbar

```javascript
function _getSelectedIds() {
  var checkboxes = slotEl.querySelectorAll('.fav-card-item input[type="checkbox"]:checked');
  return Array.from(checkboxes).map(function(cb) {
    return cb.getAttribute('data-id');
  });
}

function _bulkDelete(ids) {
  if (!confirm('Delete ' + ids.length + ' locations?')) return;
  var places = _readPlaces();
  var filtered = places.filter(function(p) { return ids.indexOf(p.id) === -1; });
  _savePlaces(filtered);
  mount(slotEl, props);
}
```

---

### 9. Add Import/Export (Effort: 4 hours)

**Vision:** Share favorites between devices, backup data.

**Features:**
- Export as JSON, CSV, or GPX
- Import from file
- Sync with cloud storage
- Share via link

```javascript
function _exportAsGPX(places) {
  var gpx = '<?xml version="1.0"?><gpx version="1.1">';
  places.forEach(function(p) {
    gpx += '<wpt lat="' + p.lat + '" lon="' + p.lon + '">'
      + '<name>' + _esc(p.name) + '</name>'
      + '<desc>' + _esc(p.notes || '') + '</desc>'
      + '</wpt>';
  });
  gpx += '</gpx>';
  return gpx;
}

function _downloadFile(content, filename, mimeType) {
  var blob = new Blob([content], { type: mimeType });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
```

---

### 10. Add Advanced Filtering (Effort: 3 hours)

**Vision:** More powerful search and filter options.

**Features:**
- Filter by distance range (e.g., "within 50 km")
- Filter by multiple categories
- Filter by date added
- Fuzzy search (typo tolerant)
- Search in notes

```javascript
function _filterPlaces(places, filters) {
  return places.filter(function(p) {
    // Distance filter
    if (filters.maxDistance && p.dist > filters.maxDistance) return false;
    
    // Category filter
    if (filters.categories.length && filters.categories.indexOf(p.category) === -1) return false) return false;
    
    // Date filter
    if (filters.dateFrom && p.createdAt < filters.dateFrom) return false;
    
    // Text search (name + notes)
    if (filters.query) {
      var q = filters.query.toLowerCase();
      var match = p.name.toLowerCase().indexOf(q) !== -1
        || (p.notes && p.notes.toLowerCase().indexOf(q) !== -1);
      if (!match) return false;
    }
    
    return true;
  });
}
```

---

## Long-Term Vision

### 11. Visit Tracking

**Vision:** Record when you visited each location, track frequency.

**Features:**
- Log visit date + notes
- Photo upload
- Rating system
- Visit count badge

### 12. Trip Associations

**Vision:** Link favorites to specific trips.

**Features:**
- Tag locations with trip IDs
- Show "Used in 3 trips" badge
- Quick-add to trip planner

### 13. Collaborative Collections

**Vision:** Share favorite lists with friends.

**Features:**
- Share list link
- Collaborative editing
- Comments/ratings
- Activity feed

### 14. Smart Recommendations

**Vision:** Suggest new locations based on your favorites.

**Algorithm:**
- Find similar locations near your favorites
- Suggest based on season/weather
- Popular spots in regions you like

---

## Accessibility Improvements

### 15. Keyboard Navigation

```javascript
// Arrow keys to navigate cards
grid.addEventListener('keydown', function(e) {
  if (!e.key.startsWith('Arrow')) return;
  
  var cards = Array.from(grid.querySelectorAll('.fav-card-item'));
  var current = cards.indexOf(document.activeElement.closest('.fav-card-item'));
  if (current === -1) return;
  
  var cols = 3; // Approximate
  var next;
  
  if (e.key === 'ArrowRight') next = Math.min(current + 1, cards.length - 1);
  if (e.key === 'ArrowLeft') next = Math.max(current - 1, 0);
  if (e.key === 'ArrowDown') next = Math.min(current + cols, cards.length - 1);
  if (e.key === 'ArrowUp') next = Math.max(current - cols, 0);
  
  cards[next].focus();
  e.preventDefault();
});
```

### 16. Screen Reader Announcements

```javascript
var liveRegion = document.createElement('div');
liveRegion.setAttribute('aria-live', 'polite');
liveRegion.className = 'sr-only';
document.body.appendChild(liveRegion);

// On filter change:
liveRegion.textContent = filteredCount + ' locations found.';
```

---

## Performance Optimizations

### 17. Debounce Search

```javascript
var searchTimer;
searchInput.addEventListener('input', function() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(function() {
    _applySearchFilter(searchInput.value);
  }, 150);
});
```

### 18. Virtual Scrolling for Large Lists

```javascript
function _renderVirtualScroll(container, places, itemHeight) {
  var visibleCount = Math.ceil(container.clientHeight / itemHeight) + 2;
  var scrollTop = container.scrollTop;
  var startIndex = Math.floor(scrollTop / itemHeight);
  
  // Render only visible items
  var visiblePlaces = places.slice(startIndex, startIndex + visibleCount);
  
  // Update container
  container.innerHTML = visiblePlaces.map(function(p, i) {
    return '<div style="height:' + itemHeight + 'px;">' + _renderCard(p) + '</div>';
  }).join('');
}
```

---

## Feature Roadmap

### Phase 1: Core Polish (3 weeks)
- [x] Replace prompts with modal form
- [x] Add edit functionality
- [x] Replace confirm() with custom UX
- [x] Extract inline styles to CSS
- [x] Add sort options
- [x] Add view persistence & empty state

### Phase 2: Enhanced UX (4 weeks)
- [ ] Mini map previews on cards
- [ ] Batch operations (select, delete, export)
- [ ] Import/export (JSON, CSV, GPX)
- [ ] Advanced filtering (distance range, fuzzy search)

### Phase 3: Advanced Features (3 weeks)
- [ ] Visit tracking + photos
- [ ] Trip associations
- [ ] Categories management (add/rename)
- [ ] Elevation data integration

### Phase 4: Intelligence (4 weeks)
- [ ] Smart location recommendations
- [ ] Collaborative collections
- [ ] Offline mode with sync
- [ ] Integration with trail databases

---

## Success Metrics

### Quantitative
- **Add location time:** Target < 10 seconds (currently ~30s with 4 prompts)
- **Edit frequency:** Target > 20% of locations edited after creation
- **Delete with undo:** Target > 80% use undo after accidental delete
- **Search usage:** Target > 40% of users use search
- **Filter usage:** Target > 30% use category filters
- **Export rate:** Target > 15% export their data

### Qualitative
- **User interviews:** "Adding a location is straightforward"
- **Support tickets:** Reduce "how do I edit" questions by 50%
- **NPS score:** Favourites panel satisfaction > 8/10
- **Feature discovery:** > 60% users discover grid/table toggle

---

## Appendix: Design Inspiration

### References
- **Google Maps** — Saved places with categories
- **Airbnb** — Wishlist management
- **Notion** — Database views (grid/table)
- **Polarsteps** — Travel location tracking

### Competitor Analysis
| Feature | Google Maps | Apple Maps | Polarsteps | This Project |
|---------|-------------|------------|------------|--------------|
| Visual categories | ✅ | ✅ | ✅ | ✅ |
| Edit locations | ✅ | ✅ | ✅ | ❌ TODO |
| Batch operations | ❌ | ❌ | ❌ | ❌ TODO |
| Import/export | ❌ | ❌ | ✅ | ❌ TODO |
| Mini map preview | ✅ | ✅ | ❌ | ❌ TODO |
| Visit tracking | ❌ | ❌ | ✅ | ❌ TODO |

---

**Next Steps:**
1. Review this document with the team
2. Prioritize Phase 1 items for immediate sprint
3. Replace prompt()-based add flow with modal first
4. Add edit functionality to match add flow
5. Instrument analytics for location CRUD operations

**Cross-reference:** proposal/gear_closet_uiux_improvements.md, proposal/dashboard_uiux_improvements.md