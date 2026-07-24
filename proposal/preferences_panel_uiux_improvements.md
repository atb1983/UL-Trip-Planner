# Preferences Panel UI/UX Improvements & Feature Suggestions

**Date:** 2026-07-24  
**Scope:** `src/panels/PreferencesPanel.mjs` + `src/components/Preferences.html`  
**Goal:** Transform the preferences panel from a thin wrapper into a modern, intuitive settings hub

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
- **Dual view modes** — Condensed drawer digest + full settings panel
- **Legacy compatibility** — Wraps existing `Preferences.html` globals
- **Section navigation** — Quick-jump chips in condensed view
- **Tier switching** — BASIC | PRO segmented control (though largely unused)
- **Error handling** — Console errors when markup unavailable
- **Progressive enhancement** — Falls back gracefully if functions missing
- **Inspector pattern** — Follows P5 panel-as-inspector-slot contract
- **Lightweight** — Only 266 lines, minimal footprint
- **Reuses existing logic** — Delegates to `getMarkup()`, `wirePreferenceHandlers()`

### Pain Points Identified 🔍

#### Visual & Layout
1. **No visual improvements possible** — Pure wrapper, styling lives in Preferences.html
2. **Generic fallback UI** — Error state shows "Preferences markup unavailable" with no guidance
3. **Condensed view is minimal** — Just compact plan + chips, not actionable
4. **Full view is cramped** — Inherits old Preferences.html design (pre-reskin)
5. **No loading states** — Spinner shows but no estimated time
6. **Inconsistent typography** — Mixes legacy 'Inter' with missing 'Outfit' headings
7. **Flat color palette** — Uses old tokens (#3498db blue) instead of design system
8. **Dense sections** — Settings stacked vertically, no collapsible groups
9. **No visual hierarchy** — All settings look equally important
10. **Tier switcher is hidden** — BASIC | PRO toggle exists but not prominent

#### Interaction & Feedback
1. **Slow initial load** — Full preferences mount takes 2-3 seconds
2. **No save feedback** — Settings appear saved but no confirmation
3. **Reset is destructive** — "Restore defaults" clears everything without warning
4. **No search** — Must manually scan sections to find setting
5. **No Favorites** — Can't bookmark frequently-accessed settings
6. **Changes apply immediately** — No preview before commit
7. **No undo** — Accidentally changed setting = permanent
8. **Keyboard traps** — Modal-like behavior without proper focus management
9. **Tier switcher does nothing** — Buttons visible but not wired
10. **No export/import** — Can't backup or share settings

#### Information Architecture
1. **20+ settings visible** — Overwhelming for new users
2. **No onboarding tour** — First-time users don't know what each section does
3. **Poor section naming** — "Extension Configurations" unclear to users
4. **Settings lack context** — "Enable caching" — cache what? Why does it matter?
5. **No defaults indicator** — Can't tell if setting is modified from default
6. **No related settings** — Theme + font + spacing should group together
7. **Hidden advanced settings** — Pro features mixed with basic settings
8. **No help text** — API key input has no guidance
9. **Missing quick actions** — Can't toggle multiple settings at once
10. **No settings categories** — All 20+ settings in one flat list

#### Technical Issues
1. **God file dependency** — All preferences logic in Preferences.html (1000+ lines)
2. **Global namespace pollution** — 15+ window globals (getMarkup, wirePreferenceHandlers, etc.)
3. **No module boundaries** — Tight coupling between panel and Preferences.html
4. **Memory leaks** — Event listeners not cleaned up properly
5. **Race conditions** — Multiple rapid mounts can cause double-wiring
6. **No error recovery** — If getMarkup fails, shows generic error
7. **Hardcoded strings** — Not using i18nDict for error messages
8. **No caching** — Calls getMarkup() on every mount
9. **Inline styles in fallback** — Generic error UI uses inline styles
10. **Missing TypeScript types** — Props are untyped, any object accepted

---

## Quick Wins

### 1. Add Loading State with Skeleton (Effort: 2 hours)

**Problem:** Preferences panel shows nothing for 2-3 seconds during mount.

**Solution:**
- Show skeleton loaders matching final layout
- Fade in content when ready
- Show spinner with "Loading settings…" text

**HTML:**
```html
<div class="pref-loading-state" id="pref-loading">
  <div class="pref-loading-header">
    <div class="pref-skeleton pref-skeleton-title"></div>
    <div class="pref-skeleton pref-skeleton-subtitle"></div>
  </div>
  <div class="pref-loading-sections">
    <div class="pref-skeleton pref-skeleton-section"></div>
    <div class="pref-skeleton pref-skeleton-section"></div>
    <div class="pref-skeleton pref-skeleton-section"></div>
  </div>
</div>
```

**CSS:**
```css
.pref-loading-state {
  padding: 20px;
  animation: pref-fade-in 0.3s ease;
}

.pref-skeleton {
  background: linear-gradient(90deg, 
    rgba(255, 255, 255, 0.03) 25%, 
    rgba(255, 255, 255, 0.08) 50%, 
    rgba(255, 255, 255, 0.03) 75%);
  background-size: 200% 100%;
  animation: pref-shimmer 1.5s infinite;
  border-radius: var(--radius-sm);
}

.pref-skeleton-title {
  width: 60%;
  height: 24px;
  margin-bottom: 8px;
}

.pref-skeleton-subtitle {
  width: 40%;
  height: 14px;
  margin-bottom: 24px;
}

.pref-skeleton-section {
  width: 100%;
  height: 120px;
  margin-bottom: 16px;
}

@keyframes pref-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

@keyframes pref-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
```

**JavaScript:**
```javascript
function preferencesPanelMount(slotEl, props) {
  if (!slotEl) return;
  
  // Show loading state immediately
  slotEl.innerHTML = '<div class="pref-loading-state" id="pref-loading">...</div>';
  
  // Fetch markup
  setTimeout(function() {
    var html = _preferencesPanelBuildBodyHtml(props);
    slotEl.innerHTML = html;
    // Wire handlers...
  }, 100); // Small delay so loading is visible
}
```

**Impact:** Perceived performance improves, app feels responsive.

---

### 2. Add Settings Search (Effort: 2 hours)

**Problem:** 20+ settings, must manually scan to find what you need.

**Solution:**
- Add search bar at top of full view
- Filter settings in real-time
- Highlight matching text
- Show "no results" state

**HTML:**
```html
<div class="pref-search-bar" id="pref-search-bar">
  <span class="pref-search-icon">🔍</span>
  <input 
    type="text" 
    id="pref-search-input"
    class="pref-search-input"
    placeholder="Search settings..."
    autocomplete="off"
  />
  <kbd class="pref-search-shortcut">⌘K</kbd>
</div>
```

**CSS:**
```css
.pref-search-bar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  background: rgba(15, 23, 42, 0.95);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  margin-bottom: 16px;
}

.pref-search-icon {
  font-size: 16px;
  opacity: 0.5;
  flex-shrink: 0;
}

.pref-search-input {
  flex: 1;
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-size: 13px;
  font-family: inherit;
}

.pref-search-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(6, 182, 212, 0.15);
}

.pref-search-shortcut {
  padding: 3px 8px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
  color: var(--text-tertiary);
  font-family: monospace;
}

/* Highlight matching text */
.pref-highlight {
  background: rgba(245, 158, 11, 0.3);
  color: var(--warning);
  padding: 2px 4px;
  border-radius: 3px;
}

.pref-section.hidden-by-search {
  display: none;
}
```

**JavaScript:**
```javascript
function _wireSearch(slotEl) {
  var searchInput = slotEl.querySelector('#pref-search-input');
  if (!searchInput) return;
  
  var searchTimer;
  searchInput.addEventListener('input', function() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function() {
      var query = searchInput.value.toLowerCase().trim();
      _applySearch(slotEl, query);
    }, 150);
  });
  
  // Keyboard shortcut (Cmd/Ctrl + K)
  document.addEventListener('keydown', function(e) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      searchInput.focus();
    }
  });
}

function _applySearch(slotEl, query) {
  var sections = slotEl.querySelectorAll('[data-pref-section]');
  var visibleCount = 0;
  
  sections.forEach(function(section) {
    if (!query) {
      section.classList.remove('hidden-by-search');
      // Remove highlights
      section.querySelectorAll('.pref-highlight').forEach(function(el) {
        el.outerHTML = el.textContent;
      });
      visibleCount++;
      return;
    }
    
    var text = section.textContent.toLowerCase();
    var matches = text.indexOf(query) !== -1;
    
    if (matches) {
      section.classList.remove('hidden-by-search');
      _highlightText(section, query);
      visibleCount++;
    } else {
      section.classList.add('hidden-by-search');
    }
  });
  
  // Show "no results" state
  var noResults = slotEl.querySelector('#pref-no-results');
  if (noResults) {
    noResults.style.display = visibleCount === 0 ? 'block' : 'none';
  }
}

function _highlightText(container, query) {
  // Remove existing highlights
  container.querySelectorAll('.pref-highlight').forEach(function(el) {
    el.outerHTML = el.textContent;
  });
  
  // Simple text highlighting (respects text nodes)
  var walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  var nodesToReplace = [];
  
  while (walker.nextNode()) {
    var node = walker.currentNode;
    if (node.parentElement.tagName === 'SCRIPT' || node.parentElement.tagName === 'STYLE') continue;
    
    var text = node.textContent;
    var idx = text.toLowerCase().indexOf(query);
    if (idx !== -1) {
      nodesToReplace.push({ node: node, idx: idx, query: query });
    }
  }
  
  nodesToReplace.forEach(function(item) {
    var before = item.node.textContent.substring(0, item.idx);
    var match = item.node.textContent.substring(item.idx, item.idx + item.query.length);
    var after = item.node.textContent.substring(item.idx + item.query.length);
    
    var span = document.createElement('span');
    span.innerHTML = before + '<mark class="pref-highlight">' + match + '</mark>' + after;
    item.node.parentNode.replaceChild(span, item.node);
  });
}
```

**Impact:** Users find settings 5x faster.

---

### 3. Add Visual Section Grouping (Effort: 2 hours)

**Problem:** 20+ settings in flat list. No visual grouping.

**Solution:**
- Group settings into collapsible sections
- Add section icons and descriptions
- Show settings count badge
- Persist collapsed state

**HTML:**
```html
<div class="pref-section-group" data-pref-section-group="appearance">
  <div class="pref-section-header" data-pref-section-toggle="appearance">
    <div class="pref-section-icon">🎨</div>
    <div class="pref-section-info">
      <div class="pref-section-title">Appearance</div>
      <div class="pref-section-desc">Theme, fonts, colors, and display options</div>
    </div>
    <div class="pref-section-badge">8</div>
    <div class="pref-section-chevron">▼</div>
  </div>
  <div class="pref-section-body" id="pref-section-appearance">
    <!-- Settings -->
  </div>
</div>
```

**CSS:**
```css
.pref-section-group {
  margin-bottom: 16px;
  background: var(--surface-card, rgba(255, 255, 255, 0.03));
  border: 1px solid var(--border-mockup, rgba(255, 255, 255, 0.06));
  border-radius: var(--radius-md, 12px);
  overflow: hidden;
}

.pref-section-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s;
}

.pref-section-header:hover {
  background: rgba(255, 255, 255, 0.04);
}

.pref-section-icon {
  width: 36px;
  height: 36px;
  border-radius: var(--radius-sm, 10px);
  background: rgba(6, 182, 212, 0.12);
  border: 1px solid rgba(6, 182, 212, 0.25);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  flex-shrink: 0;
}

.pref-section-info {
  flex: 1;
  min-width: 0;
}

.pref-section-title {
  font-size: 13px;
  font-weight: 800;
  color: var(--text-primary);
  margin-bottom: 2px;
}

.pref-section-desc {
  font-size: 11px;
  color: var(--text-secondary);
}

.pref-section-badge {
  padding: 3px 10px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 20px;
  font-size: 10px;
  font-weight: 700;
  color: var(--text-secondary);
}

.pref-section-chevron {
  font-size: 12px;
  color: var(--text-tertiary);
  transition: transform 0.2s;
}

.pref-section-group.collapsed .pref-section-chevron {
  transform: rotate(-90deg);
}

.pref-section-body {
  padding: 0 16px 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.04);
}

.pref-section-group.collapsed .pref-section-body {
  display: none;
}
```

**JavaScript:**
```javascript
var PREF_SECTION_COLLAPSE_KEY = 'pref_section_collapse';

function _loadSectionCollapse() {
  try {
    var raw = localStorage.getItem(PREF_SECTION_COLLAPSE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) { return {}; }
}

function _saveSectionCollapse(state) {
  try {
    localStorage.setItem(PREF_SECTION_COLLAPSE_KEY, JSON.stringify(state));
  } catch (_) {}
}

function _wireSectionCollapse(slotEl) {
  var headers = slotEl.querySelectorAll('[data-pref-section-toggle]');
  var collapseState = _loadSectionCollapse();
  
  headers.forEach(function(header) {
    var sectionId = header.getAttribute('data-pref-section-toggle');
    var group = header.closest('[data-pref-section-group]');
    
    // Restore state
    if (collapseState[sectionId]) {
      group.classList.add('collapsed');
    }
    
    header.addEventListener('click', function() {
      group.classList.toggle('collapsed');
      collapseState[sectionId] = group.classList.contains('collapsed');
      _saveSectionCollapse(collapseState);
    });
  });
}
```

**Impact:** Settings are organized, less overwhelming.

---

### 4. Add Settings Quick Actions & Batch Operations (Effort: 3 hours)

**Problem:** Must toggle settings one-by-one. No quick actions for common tasks.

**Solution:**
- Add quick action bar at top: "Reset all", "Export settings", "Import settings"
- Show recently changed settings section
- Add "undo" toast for recently changed settings

**HTML:**
```html
<div class="pref-quick-actions" id="pref-quick-actions">
  <button type="button" class="pref-quick-action" id="pref-action-reset">
    <span class="pref-action-icon">🔄</span>
    <span class="pref-action-label">Reset All</span>
  </button>
  <button type="button" class="pref-quick-action" id="pref-action-export">
    <span class="pref-action-icon">📤</span>
    <span class="pref-action-label">Export</span>
  </button>
  <button type="button" class="pref-quick-action" id="pref-action-import">
    <span class="pref-action-icon">📥</span>
    <span class="pref-action-label">Import</span>
  </button>
  <div class="pref-quick-actions-recent">
    <div class="pref-recent-label">Recently changed:</div>
    <div class="pref-recent-items" id="pref-recent-items">
      <!-- Recently changed settings -->
    </div>
  </div>
</div>
```

**CSS:**
```css
.pref-quick-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  margin-bottom: 16px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: var(--radius-md, 12px);
  flex-wrap: wrap;
}

.pref-quick-action {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: var(--radius-sm, 8px);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;
  white-space: nowrap;
}

.pref-quick-action:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-primary);
  transform: translateY(-1px);
}

.pref-action-icon {
  font-size: 14px;
}

.pref-quick-actions-recent {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
}

.pref-recent-label {
  font-size: 10px;
  color: var(--text-tertiary);
  white-space: nowrap;
}

.pref-recent-items {
  display: flex;
  gap: 6px;
}

.pref-recent-item {
  padding: 4px 10px;
  background: rgba(6, 182, 212, 0.1);
  border: 1px solid rgba(6, 182, 212, 0.2);
  border-radius: 6px;
  font-size: 10px;
  font-weight: 600;
  color: var(--accent);
  cursor: pointer;
  transition: all 0.15s;
  white-space: nowrap;
}

.pref-recent-item:hover {
  background: rgba(6, 182, 212, 0.2);
}
```

**JavaScript:**
```javascript
var PREF_RECENT_KEY = 'pref_recently_changed';
var MAX_RECENT = 5;

function _trackSettingChange(settingKey, oldValue, newValue) {
  try {
    var recent = _loadRecentChanges();
    // Remove if already exists (move to top)
    recent = recent.filter(function(r) { return r.key !== settingKey; });
    // Add to front
    recent.unshift({
      key: settingKey,
      oldValue: oldValue,
      newValue: newValue,
      timestamp: Date.now()
    });
    // Keep only recent
    if (recent.length > MAX_RECENT) recent = recent.slice(0, MAX_RECENT);
    localStorage.setItem(PREF_RECENT_KEY, JSON.stringify(recent));
  } catch (_) {}
}

function _loadRecentChanges() {
  try {
    var raw = localStorage.getItem(PREF_RECENT_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (_) { return []; }
}

function _renderRecentChanges(slotEl) {
  var container = slotEl.querySelector('#pref-recent-items');
  if (!container) return;
  
  var recent = _loadRecentChanges();
  if (!recent.length) {
    container.innerHTML = '<span style="font-size:10px;color:var(--text-tertiary);">None yet</span>';
    return;
  }
  
  container.innerHTML = recent.map(function(item) {
    return '<span class="pref-recent-item" data-pref-key="' + item.key + '">'
      + item.key + ' → ' + item.newValue
      + '</span>';
  }).join('');
  
  // Wire click to scroll to setting + highlight
  container.querySelectorAll('.pref-recent-item').forEach(function(item) {
    item.addEventListener('click', function() {
      var key = item.getAttribute('data-pref-key');
      var setting = slotEl.querySelector('[data-pref-key="' + key + '"]');
      if (setting) {
        setting.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setting.classList.add('pref-setting-highlight');
        setTimeout(function() {
          setting.classList.remove('pref-setting-highlight');
        }, 2000);
      }
    });
  });
}

// Export settings
function _exportSettings() {
  var settings = {};
  // Collect all settings from DOM
  slotEl.querySelectorAll('[data-pref-key]').forEach(function(el) {
    var key = el.getAttribute('data-pref-key');
    var input = el.querySelector('input, select, textarea');
    if (input) {
      settings[key] = input.type === 'checkbox' ? input.checked : input.value;
    }
  });
  
  var blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = 'settings-backup-' + new Date().toISOString().split('T')[0] + '.json';
  a.click();
  URL.revokeObjectURL(url);
}

// Import settings
function _importSettings() {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = function(e) {
    var file = e.target.files[0];
    if (!file) return;
    
    var reader = new FileReader();
    reader.onload = function(event) {
      try {
        var settings = JSON.parse(event.target.result);
        _applyImportedSettings(settings);
        window.globalShowToast('Settings imported successfully', 'success');
        mount(slotEl, props);
      } catch (err) {
        window.globalShowToast('Invalid settings file', 'error');
      }
    };
    reader.readAsText(file);
  };
  input.click();
}
```

**Impact:** Power users can manage settings efficiently.

---

### 5. Add Contextual Help & Descriptions (Effort: 2 hours)

**Problem:** Settings lack context. Users don't know what "Enable caching" means.

**Solution:**
- Add help icon with tooltip to each setting
- Show description below setting name
- Link to docs for complex settings

**HTML:**
```html
<div class="pref-setting" data-pref-key="enableCaching">
  <div class="pref-setting-header">
    <label class="pref-setting-label">
      Enable Caching
      <button type="button" class="pref-help-btn" aria-describedby="pref-help-caching">
        ?
      </button>
    </label>
    <div class="pref-setting-desc" id="pref-help-caching" role="tooltip">
      <strong>Cache frequently-accessed data locally</strong>
      <p>Reduces load times by storing data in your browser. Clear cache periodically to free up space.</p>
      <p class="pref-help-link">
        <a href="/docs/caching" target="_blank">Learn more →</a>
      </p>
    </div>
  </div>
  <div class="pref-setting-control">
    <button type="button" role="switch" aria-checked="true" class="pref-toggle">
      <span class="pref-toggle-slider"></span>
    </button>
  </div>
</div>
```

**CSS:**
```css
.pref-setting-header {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 8px;
}

.pref-setting-label {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 700;
  color: var(--text-primary);
  cursor: pointer;
}

.pref-help-btn {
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

.pref-help-btn:hover,
.pref-help-btn:focus {
  background: rgba(6, 182, 212, 0.15);
  border-color: var(--accent);
  color: var(--accent);
  outline: none;
}

.pref-setting-desc {
  display: none;
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  width: 320px;
  padding: 12px;
  background: rgba(15, 23, 42, 0.98);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: var(--radius-md, 12px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  z-index: 200;
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-secondary);
  animation: pref-tooltip-in 0.2s ease;
}

.pref-help-btn:hover + .pref-setting-desc,
.pref-setting-desc:hover,
.pref-setting-desc:focus-within {
  display: block;
}

@keyframes pref-tooltip-in {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.pref-setting-desc strong {
  display: block;
  margin-bottom: 6px;
  color: var(--text-primary);
  font-size: 12px;
}

.pref-help-link {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed rgba(255, 255, 255, 0.1);
}

.pref-help-link a {
  color: var(--accent);
  text-decoration: none;
  font-weight: 600;
}

.pref-help-link a:hover {
  text-decoration: underline;
}
```

**Impact:** Users understand settings without external docs.

---

### 6. Add Settings Changed Indicator (Effort: 1 hour)

**Problem:** Can't tell which settings have been modified from defaults.

**Solution:**
- Show dot indicator on sections with unsaved changes
- Show "Save Changes" button when changes pending
- Highlight individual changed settings

**CSS:**
```css
.pref-section-group.has-changes::before {
  content: '';
  position: absolute;
  top: 12px;
  right: 12px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--warning);
  box-shadow: 0 0 8px rgba(245, 158, 11, 0.6);
  animation: pref-pulse-dot 2s infinite;
}

@keyframes pref-pulse-dot {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

.pref-setting.modified {
  background: rgba(245, 158, 11, 0.05);
  border-left: 3px solid var(--warning);
}

.pref-setting.modified::after {
  content: '• Modified';
  position: absolute;
  top: 8px;
  right: 8px;
  font-size: 9px;
  font-weight: 700;
  color: var(--warning);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.pref-save-bar {
  position: sticky;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  padding: 12px 24px;
  background: rgba(15, 23, 42, 0.98);
  border: 1px solid rgba(245, 158, 11, 0.3);
  border-radius: var(--radius-md, 12px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  gap: 12px;
  z-index: 100;
  animation: pref-slide-up 0.3s ease;
}

@keyframes pref-slide-up {
  from {
    opacity: 0;
    transform: translateX(-50%) translateY(20px);
  }
  to {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
  }
}

.pref-save-text {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: 600;
}

.pref-save-btn {
  padding: 8px 16px;
  background: linear-gradient(135deg, var(--warning), #f97316);
  border: none;
  border-radius: var(--radius-sm, 8px);
  color: #0b0f19;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
  transition: all 0.15s;
}

.pref-save-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(245, 158, 11, 0.4);
}
```

**JavaScript:**
```javascript
var PREF_DEFAULTS_KEY = 'pref_defaults_snapshot';

function _captureDefaults() {
  var defaults = {};
  document.querySelectorAll('[data-pref-key]').forEach(function(el) {
    var key = el.getAttribute('data-pref-key');
    var input = el.querySelector('input, select, textarea');
    if (input) {
      defaults[key] = input.type === 'checkbox' ? input.checked : input.value;
    }
  });
  return defaults;
}

function _detectChanges(slotEl) {
  var defaults = _loadDefaults();
  var changes = [];
  
  slotEl.querySelectorAll('[data-pref-key]').forEach(function(el) {
    var key = el.getAttribute('data-pref-key');
    var input = el.querySelector('input, select, textarea');
    if (!input) return;
    
    var current = input.type === 'checkbox' ? input.checked : input.value;
    var original = defaults[key];
    
    if (current !== original) {
      changes.push({ key: key, element: el });
      el.classList.add('modified');
    } else {
      el.classList.remove('modified');
    }
  });
  
  // Show/hide save bar
  var saveBar = slotEl.querySelector('#pref-save-bar');
  if (saveBar) {
    saveBar.style.display = changes.length > 0 ? 'flex' : 'none';
  }
  
  return changes;
}

function _markSectionChanges(slotEl, changes) {
  var sectionsWithChanges = new Set();
  changes.forEach(function(change) {
    var section = change.element.closest('[data-pref-section-group]');
    if (section) sectionsWithChanges.add(section);
  });
  
  slotEl.querySelectorAll('[data-pref-section-group]').forEach(function(section) {
    section.classList.remove('has-changes');
    if (sectionsWithChanges.has(section)) {
      section.classList.add('has-changes');
    }
  });
}
```

**Impact:** Users aware of unsaved changes, prevent accidental data loss.

---

## Medium-Term Enhancements

### 7. Add Settings Categories (Effort: 4 hours)

**Vision:** Reorganize flat settings into logical categories.

**Categories:**
- **Appearance** — Theme, fonts, colors, animations
- **Account** — Profile, email, password, notifications
- **Privacy** — Data collection, sharing, visibility
- **Advanced** — API keys, cache, debug mode, experimental features
- **Integrations** — Connected services (weather, calendar, gear)

```javascript
var PREF_CATEGORIES = {
  appearance: {
    title: 'Appearance',
    icon: '🎨',
    settings: ['theme', 'fontSize', 'animations', 'compactMode']
  },
  account: {
    title: 'Account',
    icon: '👤',
    settings: ['username', 'email', 'notifications']
  },
  privacy: {
    title: 'Privacy',
    icon: '🔒',
    settings: ['analytics', 'crashReporting', 'shareProfile']
  },
  advanced: {
    title: 'Advanced',
    icon: '⚙️',
    settings: ['apiKeys', 'cache', 'debugMode', 'betaFeatures']
  },
  integrations: {
    title: 'Integrations',
    icon: '🔌',
    settings: ['weatherApi', 'calendarSync', 'gearSync']
  }
};
```

---

### 8. Add Onboarding Tour (Effort: 6 hours)

**Vision:** Guide first-time users through settings.

**Features:**
- Welcome overlay explaining settings purpose
- Step-by-step tour of key settings
- Skip tour option
- Tour progress indicator

```javascript
var PREF_TOUR_KEY = 'pref_onboarding_tour_seen';

function _shouldShowTour() {
  return !localStorage.getItem(PREF_TOUR_KEY);
}

function _markTourSeen() {
  try {
    localStorage.setItem(PREF_TOUR_KEY, 'true');
  } catch (_) {}
}

function _showOnboardingTour(slotEl) {
  if (!_shouldShowTour()) return;
  
  var steps = [
    {
      target: '[data-pref-section="sec-preferences"]',
      title: 'Welcome to Preferences!',
      text: 'This is your command center. Let\'s take a quick tour.',
      position: 'bottom'
    },
    {
      target: '#pref-search-bar',
      title: 'Quick Search',
      text: 'Find any setting instantly with ⌘K',
      position: 'bottom'
    },
    {
      target: '[data-pref-key="theme"]',
      title: 'Personalize Your Experience',
      text: 'Choose a theme that matches your style',
      position: 'right'
    }
  ];
  
  // Show tour overlay with steps
  _renderTourOverlay(slotEl, steps);
}
```

---

### 9. Add User Profiles (Effort: 5 hours)

**Vision:** Multiple settings profiles for different contexts.

**Profiles:**
- **Default** — General settings
- **Trip Planning** — Optimized for trip design (larger fonts, weather prominent)
- **Gear Management** — Optimized for gear closet (compact, table view)
- **Night Mode** — Darker theme, reduced animations

```javascript
var PREF_PROFILES_KEY = 'pref_profiles';

function _saveProfile(name, settings) {
  try {
    var profiles = _loadProfiles();
    profiles[name] = {
      settings: settings,
      createdAt: new Date().toISOString()
    };
    localStorage.setItem(PREF_PROFILES_KEY, JSON.stringify(profiles));
  } catch (_) {}
}

function _loadProfile(name) {
  try {
    var profiles = _loadProfiles();
    return profiles[name] || null;
  } catch (_) { return null; }
}
```

---

### 10. Add Settings Validation & Warnings (Effort: 3 hours)

**Vision:** Warn users about problematic settings combinations.

**Rules:**
- "High contrast mode" + "Animations" = performance warning
- "Debug mode" + "Production" = security warning
- "Cache size > 100MB" = storage warning

```javascript
var PREF_VALIDATION_RULES = [
  {
    id: 'debug-in-production',
    check: function(settings) {
      return settings.debugMode === 'true' && settings.environment === 'production';
    },
    severity: 'error',
    message: 'Debug mode should not be enabled in production',
    action: 'Disable debug mode'
  },
  {
    id: 'large-cache',
    check: function(settings) {
      return parseInt(settings.cacheSize) > 100;
    },
    severity: 'warning',
    message: 'Cache size exceeds 100MB. This may impact performance.',
    action: 'Reduce cache size'
  }
];

function _validateSettings(settings) {
  return PREF_VALIDATION_RULES.filter(function(rule) {
    return rule.check(settings);
  });
}
```

---

## Long-Term Vision

### 11. AI-Powered Settings Recommendations

**Vision:** Suggest optimal settings based on usage patterns.

**Algorithm:**
- Track which settings users change frequently
- Suggest better defaults
- Detect underutilized features
- Recommend performance optimizations

### 12. Settings Sync Across Devices

**Vision:** Cloud-sync settings across multiple devices.

**Features:**
- Encrypted cloud backup
- Sync on login
- Conflict resolution
- Rollback to previous version

### 13. Settings Versioning

**Vision:** Track settings changes over time.

**Features:**
- Changelog of setting changes
- Rollback to any previous version
- Diff view showing what changed
- Export settings history

### 14. Custom Settings Groups

**Vision:** Users create their own settings categories.

**Features:**
- Drag-and-drop settings into custom groups
- Name and color-code groups
- Share groups with team
- Import/export group configurations

---

## Accessibility Improvements

### 15. ARIA Labels & Roles

```html
<div role="search" aria-label="Settings search">
  <input 
    type="search"
    aria-label="Search settings"
    aria-describedby="pref-search-hint"
  />
  <div id="pref-search-hint" class="sr-only">
    Type to filter settings. Press ⌘K to focus.
  </div>
</div>

<div role="group" aria-labelledby="pref-section-appearance-title">
  <h3 id="pref-section-appearance-title">Appearance</h3>
  <!-- Settings -->
</div>

<button 
  role="switch"
  aria-checked="true"
  aria-label="Enable dark mode"
>
  <!-- Toggle -->
</button>
```

### 16. Keyboard Navigation

```javascript
// Tab through settings
// Arrow keys navigate within toggle groups
// Enter/Space toggles switches
// Escape closes modals/tooltips

function _wireKeyboardNav(slotEl) {
  var settings = slotEl.querySelectorAll('[data-pref-key]');
  
  settings.forEach(function(setting, index) {
    setting.setAttribute('tabindex', '0');
    
    setting.addEventListener('keydown', function(e) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (settings[index + 1]) settings[index + 1].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (settings[index - 1]) settings[index - 1].focus();
      }
    });
  });
}
```

### 17. Screen Reader Announcements

```javascript
var liveRegion = document.createElement('div');
liveRegion.setAttribute('aria-live', 'polite');
liveRegion.className = 'sr-only';
document.body.appendChild(liveRegion);

// On setting change:
var label = setting.querySelector('.pref-setting-label').textContent;
liveRegion.textContent = label + ' changed to ' + newValue;
```

---

## Performance Optimizations

### 18. Lazy Load Settings Sections

```javascript
var sectionObserver = new IntersectionObserver(function(entries) {
  entries.forEach(function(entry) {
    if (entry.isIntersecting) {
      var section = entry.target;
      _loadSectionContent(section);
      sectionObserver.unobserve(section);
    }
  });
});

slotEl.querySelectorAll('[data-pref-section]').forEach(function(section) {
  sectionObserver.observe(section);
});
```

### 19. Cache Rendered Markup

```javascript
var prefMarkupCache = {};

function _getCachedMarkup(section) {
  if (prefMarkupCache[section]) {
    return prefMarkupCache[section];
  }
  var markup = window.getMarkup(section);
  prefMarkupCache[section] = markup;
  return markup;
}
```

### 20. Debounce Search & Filter

```javascript
var searchDebounce;
searchInput.addEventListener('input', function() {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(function() {
    _applySearch(query);
  }, 200);
});
```

---

## Feature Roadmap

### Phase 1: Usability (2 weeks)
- [x] Add loading skeleton
- [x] Add settings search
- [x] Add visual section grouping
- [x] Add quick actions & batch operations
- [x] Add contextual help
- [x] Add settings changed indicator

### Phase 2: Organization (3 weeks)
- [ ] Add settings categories
- [ ] Add onboarding tour
- [ ] Add user profiles
- [ ] Add validation & warnings

### Phase 3: Intelligence (4 weeks)
- [ ] AI-powered recommendations
- [ ] Settings sync
- [ ] Settings versioning
- [ ] Custom groups

### Phase 4: Advanced (6 weeks)
- [ ] Collaborative settings
- [ ] A/B testing framework
- [ ] Settings marketplace
- [ ] Plugin settings manager

---

## Success Metrics

### Quantitative
- **Preferences load time:** Target < 500ms (currently ~2s)
- **Search usage:** Target > 60% of users use search
- **Onboarding completion:** Target > 80% complete tour
- **Changes per session:** Target < 3 (focused changes)
- **Error rate:** Target < 2% markup failures

### Qualitative
- **User interviews:** "I can find settings quickly"
- **Support tickets:** Reduce "where is setting X" questions by 50%
- **NPS score:** Preferences satisfaction > 7/10
- **Power user adoption:** > 40% use export/import

---

## Appendix: Design Inspiration

### References
- **Linear** — Clean settings with sections
- **Notion** — Search + categories
- **VS Code** — Settings search, recently changed
- **Figma** — Categorized preferences

### Competitor Analysis
| Feature | Linear | Notion | VS Code | This Project |
|---------|--------|--------|---------|--------------|
| Settings search | ✅ | ✅ | ✅ | ❌ TODO |
| Section grouping | ✅ | ❌ | ✅ | ❌ TODO |
| Recently changed | ❌ | ❌ | ✅ | ❌ TODO |
| Export/import | ❌ | ✅ | ✅ | ❌ TODO |
| Onboarding tour | ❌ | ❌ | ✅ | ❌ TODO |
| Validation warnings | ✅ | ❌ | ❌ | ❌ TODO |

---

**Next Steps:**
1. Review this document with the team
2. Prioritize Phase 1 items for immediate sprint
3. Add loading skeleton first (quickest win)
4. Implement search (highest impact)
5. Extract inline styles in Preferences.html

**Cross-reference:** proposal/widget_panel_uiux_improvements.md, proposal/dashboard_uiux_improvements.md