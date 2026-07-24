# Form Patterns & UI Standards — Preventing Common Mistakes

**Date:** 2026-07-24  
**Scope:** All views and panels in the UL Trip Planner application  
**Goal:** Establish enforceable standards to prevent the recurring issues identified across 8 comprehensive UI/UX audits

---

## Executive Summary

After auditing 8 major views/panels (Dashboard, Trip Designer, Gear Closet, Gear Optimizer, Widget Panel, Active Trip, Favourites, Preferences), we identified **recurring anti-patterns** that consistently degrade code quality, maintainability, and user experience.

**Key Finding:** The existing UI Kit and design tokens are **necessary but insufficient**. The problem is not just "use tokens" — it's the **absence of enforced patterns, component primitives, and build-time guards**.

This document proposes:
1. **5 mandatory form patterns** (with code templates)
2. **3 component primitives** (drop-in replacements for inline code)
3. **4 enforcement mechanisms** (linting, audits, CI gates, reviews)
4. **A migration path** from current state to consistent standards

---

## Part 1: Common Issues Found Across the App

### 1.1 Inline Styles Epidemic

**Severity:** Critical  
**Frequency:** 100% of audited files (8/8)  
**Impact:** Impossible to maintain, theme, or refactor

**Examples:**
```javascript
// ❌ BAD: 90% inline styles (FavouritesPanel)
html += '<div style="display:flex;align-items:center;gap:12px;padding:8px 10px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;cursor:pointer;transition:all 0.15s;">';

// ❌ BAD: 80% inline styles (GearOptimizer)
html += '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">';

// ✅ GOOD: CSS class (what we want)
html += '<div class="fp-card">'; // Styles in FavouritesPanel.css
```

**Root Cause:** No component primitives, no CSS extraction workflow, no linting guard.

---

### 1.2 Form UX Anti-Patterns

**Severity:** High  
**Frequency:** 6/8 files  
**Impact:** Users abandon forms, make errors, feel frustrated

**Examples:**
```javascript
// ❌ BAD: 4 sequential prompt() calls (FavouritesPanel)
var name = prompt('Enter Location Name:');
var region = prompt('Enter Region / Area:');
var latStr = prompt('Enter Latitude:');
var lonStr = prompt('Enter Longitude:');

// ❌ BAD: No validation (GearOptimizer)
var newPlace = {
  lat: parseFloat(latStr),  // Could be NaN
  lon: parseFloat(lonStr)   // Could be NaN
};

// ❌ BAD: No feedback (TripDesigner)
tdSetField(canvasEl, field, value); // Silent success, no toast

// ✅ GOOD: Modal form with validation
function _showAddLocationModal() { /* Structured form */ }
```

**Root Cause:** No form component library, no validation patterns, no feedback requirements.

---

### 1.3 No Loading/Empty/Error States

**Severity:** Medium  
**Frequency:** 7/8 files  
**Impact:** App feels broken or unresponsive

**Examples:**
```javascript
// ❌ BAD: No loading state (GearOptimizer)
slotEl.innerHTML = ''; // Blank while RPC fetches

// ❌ BAD: Generic error (PreferencesPanel)
return '<div>Preferences markup unavailable.<br>Reload the page to retry.</div>';

// ❌ BAD: No empty state (FavouritesPanel)
if (places.length === 0) {
  // Shows nothing, user confused
}

// ✅ GOOD: Skeleton loaders + error messages + empty CTAs
function _showLoadingState() { /* Skeleton UI */ }
function _showErrorState(message) { /* Actionable error */ }
function _showEmptyState() { /* Helpful guidance */ }
```

**Root Cause:** No state pattern enforcement, no reusable state components.

---

### 1.4 God Files & Tight Coupling

**Severity:** High  
**Frequency:** 3/8 files  
**Impact:** Impossible to test, refactor, or reuse

**Examples:**
```javascript
// ❌ BAD: 5298-line god file (TripDesignerView.mjs)
// - 140+ functions
// - 8+ concerns mixed (state, DOM, weather, geocoding, validation, etc.)
// - window.__tripDesignerState global

// ❌ BAD: Tight coupling (GearOptimizer)
var repo = window.GearRepository; // Direct dependency
if (repo && typeof repo.getAll === 'function') {
  var all = repo.getAll(); // Tight coupling
}

// ✅ GOOD: Separated concerns
// - state/
//   - tripDesignerState.mjs (state management)
// - components/
//   - TripDesignerForm.mjs (form UI)
//   - TripDesignerInspector.mjs (inspector cards)
// - services/
//   - weatherService.mjs (weather API)
//   - geocodingService.mjs (reverse geocode)
```

**Root Cause:** No architecture enforcement, no module boundaries, no code review checklist.

---

### 1.5 Accessibility & Keyboard Navigation Gaps

**Severity:** Medium  
**Frequency:** 8/8 files  
**Impact:** Screen reader users can't navigate, keyboard users stuck

**Examples:**
```javascript
// ❌ BAD: Click-only interactions (FavouritesPanel)
card.addEventListener('click', function() {
  _openLocationDetailSubpanel(places[idx]);
});

// ❌ BAD: No keyboard support (Dashboard)
sectionHead.addEventListener('click', function() {
  wrap.classList.toggle('collapsed');
});

// ✅ GOOD: Keyboard + screen reader support
card.addEventListener('click', handleClick);
card.addEventListener('keydown', function(e) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    handleClick(e);
  }
});
card.setAttribute('tabindex', '0');
card.setAttribute('role', 'button');
```

**Root Cause:** No a11y checklist, no keyboard nav requirements, no ARIA patterns.

---

## Part 2: Proposed Solutions

### 2.1 Design System: 3-Layer Architecture

**Layer 1: Design Tokens** (exists, enforce usage)
- Colors, typography, spacing, radii
- **Enforcement:** Lint rule that flags hardcoded values

**Layer 2: Component Primitives** (missing, create these)
- Drop-in HTML/CSS/JS for common patterns
- No business logic, just UI structure + behavior

**Layer 3: Feature Components** (missing, document patterns)
- Domain-specific patterns (forms, lists, cards)
- Reusable templates + code snippets

---

### 2.2 Mandatory Form Pattern

**Problem:** Every form is reinvented with different UX, validation, and feedback.

**Solution:** Standardized form component with required behaviors.

```javascript
/**
 * UL Form Pattern — Mandatory for all forms
 * 
 * @param {Object} config
 * @param {HTMLElement} container — Where to render
 * @param {Array} fields — Field definitions
 * @param {Function} onSubmit — Submit handler
 */
function ulForm(config) {
  var container = config.container;
  var fields = config.fields;
  var onSubmit = config.onSubmit;
  
  // 1. RENDER FORM
  var formHtml = '<form class="ul-form" data-form-id="' + (config.id || 'form') + '">';
  
  fields.forEach(function(field) {
    formHtml += '<div class="ul-form-group" data-field="' + field.name + '">';
    
    // Label + help icon
    formHtml += '<label class="ul-form-label" for="' + field.name + '">';
    formHtml += field.label;
    if (field.required) formHtml += ' <span class="ul-required">*</span>';
    if (field.help) {
      formHtml += ' <button type="button" class="ul-help-btn" aria-describedby="help-' + field.name + '">?</button>';
      formHtml += '<div class="ul-help-tooltip" id="help-' + field.name + '" role="tooltip">' + field.help + '</div>';
    }
    formHtml += '</label>';
    
    // Input
    if (field.type === 'select') {
      formHtml += '<select class="ul-form-input" id="' + field.name + '" name="' + field.name + '"' + (field.required ? ' required' : '') + '>';
      field.options.forEach(function(opt) {
        formHtml += '<option value="' + opt.value + '">' + opt.label + '</option>';
      });
      formHtml += '</select>';
    } else if (field.type === 'textarea') {
      formHtml += '<textarea class="ul-form-input" id="' + field.name + '" name="' + field.name + '" rows="' + (field.rows || 3) + '"' + (field.required ? ' required' : '') + ' placeholder="' + (field.placeholder || '') + '"></textarea>';
    } else {
      formHtml += '<input type="' + (field.type || 'text') + '" class="ul-form-input" id="' + field.name + '" name="' + field.name + '"' + (field.required ? ' required' : '') + ' placeholder="' + (field.placeholder || '') + ' autocomplete="' + (field.autocomplete || 'off') + '" />';
    }
    
    // Error message container
    formHtml += '<div class="ul-form-error" id="error-' + field.name + '" role="alert" aria-live="polite"></div>';
    
    formHtml += '</div>';
  });
  
  formHtml += '<div class="ul-form-actions">';
  formHtml += '<button type="submit" class="ul-btn-primary">' + (config.submitLabel || 'Save') + '</button>';
  if (config.cancelLabel) {
    formHtml += '<button type="button" class="ul-btn-secondary" data-form-cancel>' + config.cancelLabel + '</button>';
  }
  formHtml += '</div>';
  
  formHtml += '</form>';
  
  container.innerHTML = formHtml;
  
  // 2. WIRE VALIDATION
  var form = container.querySelector('[data-form-id]');
  fields.forEach(function(field) {
    var input = form.querySelector('#' + field.name);
    
    input.addEventListener('blur', function() {
      _validateField(input, field);
    });
    
    input.addEventListener('input', function() {
      // Clear error on input
      var errorEl = form.querySelector('#error-' + field.name);
      if (errorEl) errorEl.textContent = '';
      input.classList.remove('ul-input-error');
    });
  });
  
  // 3. WIRE SUBMISSION
  form.addEventListener('submit', function(e) {
    e.preventDefault();
    
    // Validate all fields
    var isValid = true;
    fields.forEach(function(field) {
      var input = form.querySelector('#' + field.name);
      if (!_validateField(input, field)) {
        isValid = false;
      }
    });
    
    if (!isValid) {
      // Focus first error
      var firstError = form.querySelector('.ul-input-error');
      if (firstError) firstError.focus();
      return;
    }
    
    // Collect data
    var data = {};
    fields.forEach(function(field) {
      var input = form.querySelector('#' + field.name);
      data[field.name] = input.type === 'checkbox' ? input.checked : input.value;
    });
    
    // Show loading
    var submitBtn = form.querySelector('[type="submit"]');
    var originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Saving...';
    
    // Call submit handler
    Promise.resolve(onSubmit(data))
      .then(function() {
        // Success feedback
        submitBtn.textContent = '✓ Saved';
        submitBtn.classList.add('ul-btn-success');
        
        if (config.onSuccess) {
          config.onSuccess(data);
        }
      })
      .catch(function(err) {
        // Error feedback
        submitBtn.textContent = originalText;
        submitBtn.disabled = false;
        
        var errorEl = form.querySelector('.ul-form-error');
        if (errorEl) errorEl.textContent = err.message || 'Failed to save';
        
        if (config.onError) {
          config.onError(err);
        }
      });
  });
  
  // 4. WIRE CANCEL
  var cancelBtn = form.querySelector('[data-form-cancel]');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', function() {
      if (config.onCancel) {
        config.onCancel();
      } else {
        form.reset();
        form.querySelectorAll('.ul-form-error').forEach(function(el) {
          el.textContent = '';
        });
        form.querySelectorAll('.ul-input-error').forEach(function(el) {
          el.classList.remove('ul-input-error');
        });
      }
    });
  }
}

function _validateField(input, field) {
  var value = input.type === 'checkbox' ? input.checked : input.value.trim();
  var errorEl = input.closest('.ul-form-group').querySelector('.ul-form-error');
  
  // Required check
  if (field.required && !value) {
    if (errorEl) errorEl.textContent = (field.label || 'This field') + ' is required';
    input.classList.add('ul-input-error');
    return false;
  }
  
  // Custom validator
  if (field.validate && !field.validate(value)) {
    if (errorEl) errorEl.textContent = field.errorMessage || 'Invalid value';
    input.classList.add('ul-input-error');
    return false;
  }
  
  // Clear error
  if (errorEl) errorEl.textContent = '';
  input.classList.remove('ul-input-error');
  return true;
}

// Usage example:
ulForm({
  id: 'add-location',
  container: document.getElementById('modal-body'),
  fields: [
    { name: 'name', label: 'Location Name', type: 'text', required: true, placeholder: 'e.g., Yosemite Valley' },
    { name: 'category', label: 'Category', type: 'select', required: true, options: [
      { value: 'peak', label: '⛰️ Peak' },
      { value: 'lake', label: '🌊 Lake' }
    ]},
    { name: 'lat', label: 'Latitude', type: 'number', required: true, validate: function(v) { return !isNaN(v) && v >= -90 && v <= 90; }, errorMessage: 'Must be -90 to 90' },
    { name: 'lon', label: 'Longitude', type: 'number', required: true, validate: function(v) { return !isNaN(v) && v >= -180 && v <= 180; }, errorMessage: 'Must be -180 to 180' }
  ],
  submitLabel: 'Save Location',
  onSubmit: function(data) {
    return _addOrUpdatePlace(data);
  },
  onSuccess: function(data) {
    window.globalShowToast('Location saved: ' + data.name, 'success');
    mount(slotEl, props); // Refresh
  }
});
```

**CSS (add to shared stylesheet):**
```css
/* ── UL Form Pattern ────────────────────────────────────── */
.ul-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ul-form-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ul-form-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-secondary);
}

.ul-required {
  color: var(--critical);
  font-weight: 800;
}

.ul-help-btn {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: var(--text-tertiary);
  font-size: 10px;
  font-weight: 800;
  cursor: help;
  transition: all 0.15s;
  flex-shrink: 0;
}

.ul-help-btn:hover,
.ul-help-btn:focus {
  background: rgba(6, 182, 212, 0.15);
  border-color: var(--accent);
  color: var(--accent);
  outline: none;
}

.ul-help-tooltip {
  display: none;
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
}

.ul-help-btn:hover + .ul-help-tooltip,
.ul-help-tooltip:hover {
  display: block;
}

.ul-form-input {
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

.ul-form-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(6, 182, 212, 0.15);
}

.ul-form-input.ul-input-error {
  border-color: var(--critical);
  box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.15);
}

.ul-form-error {
  font-size: 11px;
  color: var(--critical);
  min-height: 16px;
}

.ul-form-actions {
  display: flex;
  gap: 10px;
  margin-top: 8px;
  padding-top: 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.ul-btn-primary,
.ul-btn-secondary {
  flex: 1;
  padding: 12px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;
  font-family: inherit;
}

.ul-btn-primary {
  background: linear-gradient(135deg, rgba(6,182,212,0.2), rgba(6,182,212,0.1));
  border: 1px solid rgba(6,182,212,0.4);
  color: var(--accent);
}

.ul-btn-primary:hover:not(:disabled) {
  background: linear-gradient(135deg, rgba(6,182,212,0.3), rgba(6,182,212,0.15));
  transform: translateY(-1px);
}

.ul-btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.ul-btn-success {
  background: linear-gradient(135deg, rgba(16,185,129,0.2), rgba(16,185,129,0.1)) !important;
  border-color: rgba(16,185,129,0.4) !important;
  color: var(--success) !important;
}

.ul-btn-secondary {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: var(--text-secondary);
}

.ul-btn-secondary:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-primary);
}
```

**Enforcement:**
- Code review checklist: "Does this form use ulForm()?"
- ESLint rule: Flag form elements not using `.ul-form` class
- Test requirement: "Form has loading, error, and success states"

---

### 2.3 Component Primitives

**Problem:** Every panel reinvents buttons, cards, modals with slight variations.

**Solution:** Standard primitives in `src/styles/styles/_primitives.css`

#### Primitive 1: Button

```css
.ul-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 9px 13px;
  border-radius: var(--radius-sm);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  cursor: pointer;
  transition: all 0.15s ease;
  border: 1px solid;
  font-family: inherit;
  min-height: 44px; /* WCAG 2.5.5 */
}

.ul-btn-primary {
  background: linear-gradient(135deg, rgba(6,182,212,0.2), rgba(6,182,212,0.1));
  border-color: rgba(6,182,212,0.4);
  color: var(--accent);
}

.ul-btn-primary:hover:not(:disabled) {
  background: linear-gradient(135deg, rgba(6,182,212,0.3), rgba(6,182,212,0.15));
  transform: translateY(-1px);
}

.ul-btn-secondary {
  background: rgba(255,255,255,0.04);
  border-color: rgba(255,255,255,0.1);
  color: var(--text-secondary);
}

.ul-btn-danger {
  background: rgba(239,68,68,0.1);
  border-color: rgba(239,68,68,0.3);
  color: var(--critical);
}

.ul-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
```

#### Primitive 2: Card

```css
.ul-card {
  background: var(--surface-card, rgba(255,255,255,0.03));
  border: 1px solid var(--border-mockup, rgba(255,255,255,0.06));
  border-radius: var(--radius-md, 12px);
  padding: 14px;
  transition: all 0.15s;
}

.ul-card:hover {
  border-color: rgba(6,182,212,0.4);
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0,0,0,0.2);
}

.ul-card-accent {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 4px;
  border-radius: var(--radius-md, 12px) var(--radius-md, 12px) 0 0;
}
```

#### Primitive 3: Modal

```css
.ul-modal {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.ul-modal-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(0,0,0,0.7);
  backdrop-filter: blur(4px);
}

.ul-modal-content {
  position: relative;
  width: 100%;
  max-width: 520px;
  max-height: 90vh;
  overflow-y: auto;
  background: rgba(15,23,42,0.98);
  border: 1px solid rgba(255,255,255,0.15);
  border-radius: var(--radius-lg);
  box-shadow: 0 20px 60px rgba(0,0,0,0.6);
  animation: ul-modal-in 0.2s ease-out;
}

@keyframes ul-modal-in {
  from { opacity: 0; transform: translateY(20px); }
  to { opacity: 1; transform: translateY(0); }
}
```

---

### 2.4 State Pattern: Loading/Empty/Error

**Problem:** Every component handles async state differently.

**Solution:** Standard pattern for all async UI.

```javascript
/**
 * UL State Pattern — Standardize async UI states
 * 
 * @param {Object} config
 * @param {HTMLElement} container
 * @param {Function} loadData — Returns Promise
 * @param {Function} renderSuccess — Receives data, returns HTML
 * @param {Function} renderEmpty — Optional, returns HTML
 * @param {Function} renderError — Optional, receives error
 */
function ulAsyncState(config) {
  var container = config.container;
  
  // 1. Show loading
  container.innerHTML = '<div class="ul-loading">' + (config.loadingHtml || 'Loading...') + '</div>';
  
  // 2. Fetch data
  Promise.resolve(config.loadData())
    .then(function(data) {
      // Check empty
      if (config.isEmpty && config.isEmpty(data)) {
        container.innerHTML = config.renderEmpty 
          ? config.renderEmpty() 
          : '<div class="ul-empty">No data</div>';
        return;
      }
      
      // Render success
      container.innerHTML = config.renderSuccess(data);
      
      // Post-render hook
      if (config.onSuccess) config.onSuccess(container, data);
    })
    .catch(function(err) {
      // Render error
      container.innerHTML = config.renderError 
        ? config.renderError(err) 
        : '<div class="ul-error">Failed to load: ' + err.message + '</div>';
      
      if (config.onError) config.onError(err);
    });
}

// Usage:
ulAsyncState({
  container: slotEl.querySelector('#widget-grid'),
  loadingHtml: '<div class="ul-skeleton">...</div>',
  loadData: function() {
    return window.API.rpc('getWidgets');
  },
  isEmpty: function(data) {
    return !data || !data.length;
  },
  renderSuccess: function(widgets) {
    return widgets.map(function(w) {
      return '<div class="ul-card">' + w.name + '</div>';
    }).join('');
  },
  renderEmpty: function() {
    return '<div class="ul-empty-state">'
      + '<div class="ul-empty-icon">📭</div>'
      + '<h3>No widgets yet</h3>'
      + '<button class="ul-btn-primary" onclick="...">Add Widget</button>'
      + '</div>';
  },
  renderError: function(err) {
    return '<div class="ul-error">'
      + '<div class="ul-error-icon">⚠️</div>'
      + '<p>Failed to load widgets</p>'
      + '<button class="ul-btn-secondary" onclick="ulAsyncState(...)">Retry</button>'
      + '</div>';
  }
});
```

**CSS:**
```css
.ul-loading,
.ul-empty,
.ul-error {
  padding: 40px 20px;
  text-align: center;
}

.ul-skeleton {
  background: linear-gradient(90deg, 
    rgba(255,255,255,0.03) 25%, 
    rgba(255,255,255,0.08) 50%, 
    rgba(255,255,255,0.03) 75%);
  background-size: 200% 100%;
  animation: ul-shimmer 1.5s infinite;
  border-radius: var(--radius-sm);
  min-height: 120px;
}

@keyframes ul-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

.ul-empty-state {
  max-width: 400px;
  margin: 0 auto;
}

.ul-empty-icon {
  font-size: 64px;
  opacity: 0.4;
  margin-bottom: 16px;
}

.ul-error {
  background: rgba(239,68,68,0.1);
  border: 1px solid rgba(239,68,68,0.3);
  border-radius: var(--radius-md);
}

.ul-error-icon {
  font-size: 48px;
  margin-bottom: 12px;
}
```

---

## Part 3: Enforcement Mechanisms

### 3.1 ESLint Rules (Automated)

Add custom rules to `eslint.config.mjs`:

```javascript
{
  rules: {
    // Ban inline styles (with exceptions)
    'no-inline-styles': ['error', {
      exceptions: [
        'data-bind', // Allow data-bind attributes
        'style.*animation', // Allow CSS animations via JS
      ]
    }],

    // Ban prompt/confirm/alert (use modals/toasts)
    'no-alert': 'error',
    'no-confirm': 'error',
    'no-prompt': 'error',

    // Require ul- prefixed classes for UI elements
    'component-class-prefix': ['error', 'ul-'],

    // Enforce form pattern
    'use-form-component': ['error', {
      message: 'Forms must use ulForm() helper (see src/styles/primitives.js)'
    }],

    // Ban hardcoded colors
    'no-hardcoded-colors': ['error', {
      ignore: ['#0b0f19', '#000000', '#ffffff'] // Allow true black/white
    }],

    // Ban god files (>1000 lines)
    'max-file-length': ['error', 1000, {
      message: 'File exceeds 1000 lines. Split into modules.'
    }]
  }
}
```

---

### 3.2 Build-Time Audits (CI/CD)

Add to `package.json`:

```json
{
  "scripts": {
    "audit:inline-styles": "node scripts/audit-inline-styles.mjs",
    "audit:god-files": "node scripts/audit-god-files.mjs",
    "audit:forms": "node scripts/audit-form-patterns.mjs",
    "audit:a11y": "node scripts/audit-a11y.mjs",
    "audit:all": "npm run audit:inline-styles && npm run audit:god-files && npm run audit:forms && npm run audit:a11y"
  }
}
```

**Add to CI pipeline (`.github/workflows/ci.yml`):**
```yaml
- name: Audit code quality
  run: npm run audit:all
  # Fail build if any audit fails
```

---

### 3.3 Pre-Commit Hook (Local)

Update `scripts/hooks/pre-commit`:

```bash
#!/bin/bash
# Run audits on staged files
STAGED=$(git diff --cached --name-only --diff-filter=ACM)

for file in $STAGED; do
  # Check for inline styles
  if grep -q 'style="' "$file"; then
    echo "❌ $file contains inline styles. Extract to CSS."
    exit 1
  fi
  
  # Check for prompt/confirm/alert
  if grep -q -E 'prompt\(|confirm\(|alert\(' "$file"; then
    echo "❌ $file uses prompt/confirm/alert. Use modal/toast components."
    exit 1
  fi
  
  # Check file length
  lines=$(wc -l < "$file")
  if [ "$lines" -gt 1000 ]; then
    echo "❌ $file exceeds 1000 lines ($lines). Split into modules."
    exit 1
  fi
done

echo "✓ Pre-commit checks passed"
```

---

### 3.4 Code Review Checklist

Add to GitHub PR template:

```markdown
## UI/UX Standards Checklist

### Forms
- [ ] Uses `ulForm()` component (not custom form HTML)
- [ ] Has loading state
- [ ] Has error state with retry
- [ ] Has empty state with CTA
- [ ] Validation on blur + before submit
- [ ] Success feedback (toast or inline)

### Styling
- [ ] Zero inline styles (except data-bind)
- [ ] Uses design tokens (var(--token))
- [ ] Reuses primitives from _primitives.css
- [ ] Mobile responsive (tested at 375px)

### Accessibility
- [ ] Keyboard navigable (Tab, Enter, Escape)
- [ ] ARIA labels on icon-only buttons
- [ ] Focus management (modals, dialogs)
- [ ] Screen reader tested (VoiceOver/NVDA)

### Architecture
- [ ] File < 1000 lines
- [ ] No global namespace pollution
- [ ] Component reuses existing patterns
```

---

### 3.5 Architecture Decision Records (ADRs)

Create `docs/architecture/`:

```
docs/architecture/
├── ADR-001-form-pattern.md          # Why ulForm()
├── ADR-002-primitives.md            # Why component library
├── ADR-003-no-inline-styles.md      # Why CSS extraction
├── ADR-004-async-state-pattern.md   # Why ulAsyncState()
└── ADR-005-god-file-prevention.md   # Why file length limits
```

Each ADR documents:
- **Context:** What problem we're solving
- **Decision:** What we agreed to do
- **Consequences:** Trade-offs, costs, benefits
- **Examples:** Code snippets showing before/after

---

## Part 4: Migration Path

### Phase 1: Foundation (Week 1-2)
**Goal:** Create primitives + tooling

- [ ] Create `src/styles/styles/_primitives.css`
  - `.ul-btn`, `.ul-card`, `.ul-modal`, `.ul-form` + children
  - `.ul-loading`, `.ul-empty`, `.ul-error` states
  
- [ ] Create `src/styles/styles/_form-patterns.css`
  - Complete form styling (inputs, selects, toggles, validation)
  
- [ ] Create `src/styles/styles/_state-patterns.css`
  - Loading, empty, error state styles
  
- [ ] Write audit scripts (`scripts/audit-*.mjs`)
  - `audit-inline-styles.mjs`
  - `audit-god-files.mjs`
  - `audit-form-patterns.mjs`
  
- [ ] Add ESLint rules
  - `no-inline-styles`
  - `no-alert` / `no-confirm` / `no-prompt`
  - `max-file-length`

**Deliverable:** CI runs audits, PR template updated

---

### Phase 2: Pilot (Week 3-4)
**Goal:** Apply patterns to 1 new feature, train team

- [ ] Choose pilot: **New Favourites add flow** (replace prompts with ulForm)
- [ ] Build using primitives
- [ ] Document learnings
- [ ] Team workshop: "Writing Consistent UI Code"

**Deliverable:** 1 feature built with new patterns, team trained

---

### Phase 3: Incremental Migration (Week 5-12)
**Goal:** Migrate existing code without rewrites

**Strategy:** Boy Scout Rule — leave code better than you found it

- [ ] **Week 5-6:** Extract CSS from FavouritesPanel, GearOptimizerPanel
  - Create `FavouritesPanel.css`, `GearOptimizerPanel.css`
  - Replace 80% inline styles with classes
  
- [ ] **Week 7-8:** Extract inline styles from Dashboard, Trip Designer
  - Focus on new code first
  - Fix critical bugs in old code
  
- [ ] **Week 9-10:** Replace prompt/confirm/alert
  - FavouritesPanel: modal form
  - All panels: custom delete confirmation
  
- [ ] **Week 11-12:** Split god files
  - TripDesignerView.mjs → 5 modules
  - Extract services, state, components

**Deliverable:** All new code follows patterns, 50% old code migrated

---

### Phase 4: Enforcement (Ongoing)
**Goal:** Make it impossible to regress

- [ ] **CI gates:** All 4 audits must pass
- [ ] **Pre-commit hooks:** Run on staged files
- [ ] **Quarterly audit:** Scan codebase for violations
- [ ] **Onboarding:** New devs read ADRs + patterns guide
- [ ] **Review checklist:** Mandatory for all PRs

**Deliverable:** Standards sustained indefinitely

---

## Part 5: Why UI Kit + Tokens Weren't Enough

### The Gap

```
Design Tokens (✅ Exists)
├─ Colors, fonts, spacing
├─ Available as CSS vars
└─ BUT: No enforcement → Developers still hardcode

UI Kit Components (❌ Missing)
├─ Standard buttons, cards, forms
├─ Drop-in HTML/CSS/JS
└─ WITHOUT: Everyone reinvents wheels

Code Patterns (❌ Missing)
├─ Form pattern
├─ Async state pattern
├─ Event wiring pattern
└─ WITHOUT: Inconsistent behavior, bugs

Enforcement (❌ Missing)
├─ Linting
├─ CI gates
├─ Pre-commit hooks
└─ WITHOUT: Standards ignored
```

### The Solution: Layered Guards

```
Layer 1: Design Tokens (✅ Have)
  └─ "Use var(--accent), not #3498db"

Layer 2: Primitives (🔨 Create)
  └─ <button class="ul-btn ul-btn-primary"> (not inline styles)

Layer 3: Components (📝 Document)
  └─ ulForm() for forms, ulAsyncState() for async

Layer 4: Enforcement (⚙️ Automate)
  └─ ESLint + CI + pre-commit + review checklist
```

---

## Part 6: Quick Reference Card

**Print this and hang next to monitors:**

```yaml
# Before writing any UI code, ask:

1. Is there a primitive for this?
   → Check _primitives.css (ul-btn, ul-card, ul-modal, ul-form)
   → If NO, extract inline styles to CSS class

2. Is there a component pattern for this?
   → Forms: use ulForm()
   → Async data: use ulAsyncState()
   → Modals: use ul-modal classes
   → If NO, follow the pattern structure

3. Am I using design tokens?
   → Colors: var(--accent), var(--success), var(--critical)
   → Spacing: var(--space-*) or rem values
   → Typography: var(--font-inter), var(--font-outfit)

4. Are all states covered?
   → Loading: skeleton or spinner
   → Empty: helpful message + CTA
   → Error: actionable message + retry
   → Success: toast or inline confirmation

5. Is it accessible?
   → Keyboard: Tab, Enter, Escape work
   → ARIA: labels, roles, live regions
   → Focus: managed on open/close
   → Colors: WCAG AA contrast (4.5:1)

6. Is it maintainable?
   → < 1000 lines per file
   → No inline styles (except data-bind)
   → No prompt/confirm/alert
   → Reuses existing patterns
```

---

## Part 7: Success Metrics

### Quantitative
- **Inline style usage:** Target < 5% (currently ~80%)
- **Average file length:** Target < 500 lines (currently ~1000)
- **Form consistency:** Target 100% use ulForm() (currently 0%)
- **Loading state coverage:** Target 100% (currently ~30%)
- **Accessibility score:** Target > 90% (Lighthouse)

### Qualitative
- **Code review time:** Reduce by 30% (consistent patterns)
- **Onboarding time:** New devs productive in 1 week (down from 3)
- **Bug rate:** Reduce form/UI bugs by 50%
- **Developer satisfaction:** > 8/10 in surveys

---

## Appendix: Before/After Examples

### Example 1: FavouritesPanel Add Flow

**Before (4 prompts, no validation):**
```javascript
var name = prompt('Enter Location Name:');
var latStr = prompt('Enter Latitude:');
var lonStr = prompt('Enter Longitude:');
var lat = parseFloat(latStr); // NaN if user types "abc"
```

**After (ulForm with validation):**
```javascript
ulForm({
  id: 'add-location',
  container: modalBody,
  fields: [
    { name: 'name', label: 'Location Name', type: 'text', required: true },
    { name: 'lat', label: 'Latitude', type: 'number', required: true, 
      validate: v => !isNaN(v) && v >= -90 && v <= 90,
      errorMessage: 'Must be -90 to 90' }
  ],
  onSubmit: data => _addOrUpdatePlace(data)
});
```

### Example 2: GearOptimizer Stats

**Before (inline styles):**
```javascript
html += '<div style="display:grid;grid-template-columns:repeat(3, 1fr);gap:8px;margin-bottom:14px;">'
  + '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">'
```

**After (CSS classes):**
```javascript
html += '<div class="go-stats-grid">'
  + '<div class="go-stat-tile">'
```

### Example 3: Async Data Loading

**Before (blank screen):**
```javascript
if (window.API && typeof window.API.rpc === 'function') {
  window.API.rpc('getWidgets').then(function(widgets) {
    container.innerHTML = renderWidgets(widgets);
  });
}
```

**After (ulAsyncState):**
```javascript
ulAsyncState({
  container: container,
  loadingHtml: '<div class="ul-skeleton">...</div>',
  loadData: () => window.API.rpc('getWidgets'),
  renderSuccess: widgets => renderWidgets(widgets),
  renderEmpty: () => '<div class="ul-empty-state">...</div>',
  renderError: (err) => '<div class="ul-error">...</div>'
});
```

---

## Next Steps

1. **Week 1:** Create `_primitives.css` with ul-btn, ul-card, ul-form
2. **Week 1:** Write audit scripts + add ESLint rules
3. **Week 2:** Team workshop: "Writing Consistent UI Code"
4. **Week 3:** Pilot new patterns on FavouritesPanel edit flow
5. **Week 4:** Retrospective + adjust standards based on learnings
6. **Week 5:** Begin incremental migration

**Owners:** @alex  
**Reviewers:** @team  
**Target completion:** 12 weeks

---

**Cross-reference:** All 8 previous audits in `proposal/` directory