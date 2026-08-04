/**
 * RailContextMenu.mjs — right-click sidebar visibility manager.
 * ============================================================
 * Right-clicking the dashboard rail opens a popover listing every
 * available sidebar button with a checkmark for visible ones. Users
 * toggle visibility from the popover; the choice persists via the
 * existing sidebar_hide_<tabId> localStorage keys (same contract as
 * globalSetSidebarItemVisibility in RailMounts.mjs).
 *
 * Kept as a separate module so RailMounts.mjs stays under the AGENTS.md
 * 1000-line cap. Wired by globalMountRail (RailMounts.mjs) via
 * window.globalWireRailContextMenu.
 *
 * NO `import` statements — the GAS include pipeline inlines every .mjs
 * into a single <script type="module"> block in src/views/index-shell.html.
 *
 * Tests: src/shell/shell.tests.js (group 24c).
 */

/**
 * Attach the delegated right-click handler to the rail container.
 * Dashboard mode only — deployed/designing rails keep the native menu.
 * Guarded so re-mounts never double-wire the listener.
 */
function globalWireRailContextMenu(container) {
  if (!container || typeof container.addEventListener !== 'function') return;
  if (container.__railCtxWired) return;
  container.__railCtxWired = true;

  container.addEventListener('contextmenu', function (e) {
    const mode = (typeof window !== 'undefined' && window.globalShellMode)
      ? window.globalShellMode.currentMode : 'dashboard';
    if (mode !== 'dashboard') return; // native menu in other modes
    e.preventDefault();
    e.stopPropagation();
    openRailContextMenu(e);
  });
}

/**
 * Build + position the popover, wire the toggle handlers.
 * Mouse path (right-click on the rail): positions at the cursor.
 * Inline-trigger path (⋯ button for touch users): positions next to
 * the anchor element via globalOpenRailContextMenu.
 */
function openRailContextMenu(e) {
  if (!e) return;
  _openRailContextMenuAt(
    typeof e.clientX === 'number' ? e.clientX : 0,
    typeof e.clientY === 'number' ? e.clientY : 0
  );
}

// The ⋯ trigger element that currently has the popover open (for
// aria-expanded sync + click-again-to-close). Reset when the menu is
// dismissed by any path (outside click / Escape / toggle).
let _ctxTriggerEl = null;
function _setTriggerExpanded(open) {
  if (_ctxTriggerEl && typeof _ctxTriggerEl.setAttribute === 'function') {
    _ctxTriggerEl.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
}

/**
 * Open the same popover anchored to an element (the ⋯ top-of-rail button),
 * so touch users without a right-click can reach the visibility menu.
 * Toggle contract: clicking the trigger while its popover is open closes it
 * (the document capture listener skips #rail-ctx-trigger targets so the
 * decision stays here instead of dismiss-then-reopen racing).
 */
function globalOpenRailContextMenu(anchorEl) {
  if (!anchorEl) return;
  // Toggle off: the popover is already open — close it and reset state.
  const existing = (typeof document !== 'undefined') ? document.getElementById('rail-ctx-menu') : null;
  if (existing) {
    if (existing.parentNode) existing.parentNode.removeChild(existing);
    _setTriggerExpanded(false);
    _ctxTriggerEl = null;
    return;
  }
  _ctxTriggerEl = anchorEl;
  _setTriggerExpanded(true);
  let x = 12, y = 12;
  if (typeof anchorEl.getBoundingClientRect === 'function') {
    const r = anchorEl.getBoundingClientRect();
    x = r.left;
    y = r.bottom + 6;
  }
  _openRailContextMenuAt(x, y);
}

/** Shared popover builder — the real implementation. */
function _openRailContextMenuAt(clientX, clientY) {
  if (typeof document === 'undefined' || !document.body) return;
  const allTabs = (typeof window.buildDashboardTabs === 'function')
    ? window.buildDashboardTabs(true) : [];
  if (!allTabs.length) return;

  // Remove any stale popover from a previous right-click.
  const stale = document.getElementById('rail-ctx-menu');
  if (stale && stale.parentNode) stale.parentNode.removeChild(stale);

  const menu = document.createElement('div');
  menu.id = 'rail-ctx-menu';
  menu.className = 'rail-ctx-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Sidebar buttons');

  const title = document.createElement('div');
  title.className = 'rail-ctx-title';
  title.textContent = 'Sidebar buttons';
  menu.appendChild(title);

  // Drag-reorder state (per-menu, reset on each right-click).
  var _dragId = null;

  allTabs.forEach(function (tab) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'rail-ctx-item';
    item.setAttribute('role', 'menuitemcheckbox');
    item.setAttribute('aria-checked', tab.hidden ? 'false' : 'true');
    item.setAttribute('data-tab', tab.id);
    item.setAttribute('title', tab.label || tab.id);
    if (tab.pinned) item.setAttribute('aria-disabled', 'true');

    const check = document.createElement('span');
    check.className = 'rail-ctx-check';
    check.setAttribute('aria-hidden', 'true');
    check.textContent = tab.pinned ? '📌' : (tab.hidden ? '' : '✓');

    const ico = document.createElement('span');
    ico.className = 'rail-ctx-ico';
    ico.setAttribute('aria-hidden', 'true');
    ico.textContent = tab.icon || '📌';

    const label = document.createElement('span');
    label.className = 'rail-ctx-label';
    label.textContent = tab.label || tab.id;

    item.appendChild(check);
    item.appendChild(ico);
    item.appendChild(label);

    if (!tab.pinned) {
      // Drag handle (⠿) signals reorderability + keyboard affordance.
      const grip = document.createElement('span');
      grip.className = 'rail-ctx-grip';
      grip.setAttribute('aria-hidden', 'true');
      grip.textContent = '⠿';
      item.appendChild(grip);

      item.draggable = true;
      var _lastDragEnd = 0;

      item.addEventListener('dragstart', function (e) {
        _dragId = tab.id;
        item.classList.add('rail-ctx-dragging');
        try {
          if (e.dataTransfer) {
            e.dataTransfer.setData('text/plain', tab.id);
            e.dataTransfer.effectAllowed = 'move';
          }
        } catch (_) { /* dataTransfer can be unavailable in some browsers */ }
      });

      item.addEventListener('dragend', function () {
        item.classList.remove('rail-ctx-dragging');
        _dragId = null;
        commitReorder();
        // Suppress the click some browsers fire after a drag. A timestamp
        // guard (vs a setTimeout) is robust across engines — Safari can
        // dispatch the synthetic click well after dragend.
        _lastDragEnd = Date.now();
      });

      // Keyboard reorder (a11y): Alt+↑ / Alt+↓ moves the focused row.
      item.addEventListener('keydown', function (e) {
        if (!e.altKey) return;
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const rows = Array.prototype.filter.call(
          menu.querySelectorAll('.rail-ctx-item[data-tab]'),
          function (r) { return r.getAttribute('aria-disabled') !== 'true'; }
        );
        const idx = rows.indexOf(item);
        const nxt = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
        if (nxt < 0 || nxt >= rows.length) return;
        if (e.key === 'ArrowUp') menu.insertBefore(item, rows[nxt]);
        else menu.insertBefore(item, rows[nxt].nextSibling);
        commitReorder();
        item.focus();
      });

      item.addEventListener('click', function () {
        if (Date.now() - _lastDragEnd < 300) return; // post-drag synthetic click
        // Currently hidden → make visible (true); visible → hide (false).
        const makeVisible = tab.hidden;
        if (typeof window.globalSetSidebarItemVisibility === 'function') {
          window.globalSetSidebarItemVisibility(tab.id, makeVisible);
        }
        // Update the popover's own checkmark in place; the rail itself
        // re-renders via globalRefreshSidebar (called by the visibility API).
        tab.hidden = !makeVisible;
        check.textContent = tab.hidden ? '' : '✓';
        item.setAttribute('aria-checked', tab.hidden ? 'false' : 'true');
      });
    }
    menu.appendChild(item);
  });

  document.body.appendChild(menu);

  // ── Live reorder preview while dragging over the popover ──
  menu.addEventListener('dragover', function (e) {
    if (!_dragId) return;
    e.preventDefault();
    try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; } catch (_) {}
    const target = e.target.closest ? e.target.closest('.rail-ctx-item') : null;
    if (!target || target.getAttribute('aria-disabled') === 'true') return;
    const dragging = menu.querySelector('.rail-ctx-dragging');
    if (!dragging || dragging === target) return;
    const rect = target.getBoundingClientRect ? target.getBoundingClientRect() : null;
    const before = rect ? (e.clientY < rect.top + rect.height / 2) : false;
    if (before) {
      if (target.previousSibling !== dragging) menu.insertBefore(dragging, target);
    } else {
      if (target.nextSibling !== dragging) menu.insertBefore(dragging, target.nextSibling);
    }
  });
  // Drop only needs to cancel the default (dragend on the source item
  // already commits the reorder — calling commitReorder here too would
  // refresh the rail twice per drag).
  menu.addEventListener('drop', function (e) {
    e.preventDefault();
  });

  /**
   * Persist the popover's current row order via the existing
   * sidebar_priority_<tabId> keys (same contract as
   * globalSetSidebarItemPriority in RailMounts.mjs). Pinned rows
   * (Dashboard / Preferences) are skipped — they stay at the edges.
   * Writes all rows in one pass, then refreshes the rail once.
   */
  function commitReorder() {
    const ls = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null;
    if (!ls) return;
    const rows = menu.querySelectorAll('.rail-ctx-item[data-tab]');
    var idx = 0;
    for (var r = 0; r < rows.length; r++) {
      if (rows[r].getAttribute('aria-disabled') === 'true') continue; // pinned stay put
      idx++;
      const id = rows[r].getAttribute('data-tab');
      if (!id) continue;
      try { ls.setItem('sidebar_priority_' + id, String(idx * 10)); } catch (_) {}
    }
    if (typeof window.globalRefreshSidebar === 'function') window.globalRefreshSidebar();
  }

  // Position near the cursor (or anchored trigger), clamped to the viewport.
  const mw = menu.offsetWidth || 200;
  const mh = menu.offsetHeight || 300;
  const left = Math.max(8, Math.min(clientX, (window.innerWidth || 0) - mw - 8));
  const top = Math.max(8, Math.min(clientY, (window.innerHeight || 0) - mh - 8));
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';

  // Dismiss on outside click / Escape.
  function onDocClick(ev) {
    // Hardening: if the popover was already removed externally, tear down
    // the document listeners so they can't leak.
    if (!menu.parentNode) { dismiss(); return; }
    // The ⋯ trigger toggles the menu itself — don't dismiss from the capture
    // listener, or the trigger's own handler would immediately reopen it.
    if (ev.target && typeof ev.target.closest === 'function' &&
        ev.target.closest('#rail-ctx-trigger')) return;
    if (menu && !menu.contains(ev.target)) dismiss();
  }
  function onKey(ev) {
    if (ev.key === 'Escape') dismiss();
  }
  function dismiss() {
    if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
    _setTriggerExpanded(false);
    _ctxTriggerEl = null;
    if (typeof document !== 'undefined') {
      document.removeEventListener('click', onDocClick, true);
      document.removeEventListener('keydown', onKey, true);
    }
  }
  // Defer so the contextmenu's own event doesn't immediately dismiss.
  setTimeout(function () {
    if (typeof document !== 'undefined') {
      document.addEventListener('click', onDocClick, true);
      document.addEventListener('keydown', onKey, true);
    }
  }, 0);
}

// Auto-expose for globalMountRail (RailMounts.mjs) + the ⋯ footer trigger.
if (typeof window !== 'undefined') {
  TripDialed.register('globalWireRailContextMenu', globalWireRailContextMenu);
  TripDialed.register('globalOpenRailContextMenu', globalOpenRailContextMenu);
}
