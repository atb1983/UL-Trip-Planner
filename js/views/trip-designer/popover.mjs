/* popover.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

globalThis.tdAnchorPopoverOver = function tdAnchorPopoverOver(canvasEl, popoverId, pillId, ov) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var popover = canvasEl.querySelector(popoverId);
  if (!popover) return;
  var doc = (typeof document !== 'undefined') ? document : null;
  var win = (typeof window !== 'undefined') ? window : null;
  // A real overlay requires a <body> to portal into + a measurable pill;
  // the bottom-sheet phone layout stays as-is.
  if (!doc || !doc.body || typeof doc.body.appendChild !== 'function') return;
  if (!win || typeof win.matchMedia !== 'function' || win.matchMedia('(max-width: 640px)').matches) return;
  var pill = canvasEl.querySelector(pillId);
  if (!pill || typeof pill.getBoundingClientRect !== 'function') return;

  // Remember where the popover lived so close can restore it.
  if (!ov.restore) {
    ov.restore = {
      popover: popover,
      parent: popover.parentNode,
      ref: popover.nextSibling
    };
  }
  if (popover.parentNode !== doc.body) doc.body.appendChild(popover);
  if (popover.style) popover.style.position = 'fixed';

  var place = function () {
    // If the viewport crossed into the phone bottom-sheet layout while the
    // popover is open, drop the inline fixed anchoring and let the ≤640px
    // CSS rule take over (the popover keeps working as a bottom sheet).
    if (win.matchMedia && win.matchMedia('(max-width: 640px)').matches) {
      if (popover.style) {
        popover.style.position = '';
        popover.style.left = '';
        popover.style.top = '';
      }
      return;
    }
    var pr = pill.getBoundingClientRect();
    var prp = (typeof popover.getBoundingClientRect === 'function') ? popover.getBoundingClientRect() : null;
    var pw = (prp && prp.width) ? prp.width : (popover.offsetWidth || 420);
    var ph = (prp && prp.height) ? prp.height : (popover.offsetHeight || 420);
    var vw = win.innerWidth || (doc.documentElement && doc.documentElement.clientWidth) || 0;
    var left = Math.max(8, Math.min(pr.left, vw - pw - 8));
    var top = pr.top - ph - 10;
    if (top < 8) top = pr.bottom + 10; // no room above → flip below the pill
    if (popover.style) {
      popover.style.left = left + 'px';
      popover.style.top = top + 'px';
    }
  };
  place();

  // Keep the popover glued to its pill while open (the designer scrolls
  // inside #shell, so a capture-phase scroll listener catches it).
  if (!ov.anchorHandler) {
    ov.anchorHandler = function () { place(); };
    if (win.addEventListener) {
      win.addEventListener('scroll', ov.anchorHandler, true);
      win.addEventListener('resize', ov.anchorHandler);
    }
  }
};;

globalThis.tdRestoreOverlayPopover = function tdRestoreOverlayPopover(ov) {
  var saved = ov.restore;
  if (!saved) return;
  var popover = saved.popover;
  if (popover && saved.parent) {
    if (typeof saved.parent.insertBefore === 'function') {
      saved.parent.insertBefore(popover, saved.ref || null);
    } else if (typeof saved.parent.appendChild === 'function') {
      saved.parent.appendChild(popover);
    }
  }
  if (popover) {
    if (popover.setAttribute) popover.setAttribute('hidden', '');
    if (popover.classList && popover.classList.remove) popover.classList.remove('open');
    if (popover.style) {
      popover.style.position = '';
      popover.style.left = '';
      popover.style.top = '';
    }
  }
  ov.restore = null;
  if (ov.anchorHandler) {
    var win = (typeof window !== 'undefined') ? window : null;
    if (win && win.removeEventListener) {
      win.removeEventListener('scroll', ov.anchorHandler, true);
      win.removeEventListener('resize', ov.anchorHandler);
    }
    ov.anchorHandler = null;
  }
};;

globalThis.tdAnchorDetailPopover = function tdAnchorDetailPopover(canvasEl) {
  tdAnchorPopoverOver(canvasEl, '#td-inline-distance-picker', '#td-distance-pill', _tdDistOverlay);
};;

globalThis.tdRestoreDetailPopover = function tdRestoreDetailPopover() {
  tdRestoreOverlayPopover(_tdDistOverlay);
};;

globalThis.tdFocusIntoPopover = function tdFocusIntoPopover(canvasEl, hostId) {
  if (!canvasEl) return;
  var host = canvasEl.querySelector(hostId);
  if (!host) return;
  var focusables = (typeof host.querySelectorAll === 'function')
    ? host.querySelectorAll('button, input, [tabindex]')
    : [];
  for (var i = 0; i < focusables.length; i++) {
    var el = focusables[i];
    if (el && typeof el.focus === 'function' && el.getAttribute !== 'disabled') {
      try { el.focus(); } catch (_) {}
      return;
    }
  }
};;

globalThis.tdRestoreChipFocus = function tdRestoreChipFocus(canvasEl, chipSelector) {
  if (!canvasEl || typeof document === 'undefined' || !document.activeElement) return;
  var active = document.activeElement;
  var inPopover = active && typeof active.closest === 'function'
    && active.closest('.td-inline-picker');
  if (!inPopover) return;
  var chip = canvasEl.querySelector(chipSelector);
  if (chip && typeof chip.focus === 'function') {
    try { chip.focus(); } catch (_) {}
  }
};;

/* The metric pill's PICK BUTTON is the control that opens the dialog, so it is
   the one that carries aria-expanded (and aria-haspopup in the template). The
   wrapper div is not interactive and must not advertise a popup state. Older
   hosts that ship only the legacy pill still resolve through the fallback. */
function _tdDetailTrigger(canvasEl) {
  return canvasEl.querySelector('#td-distance-pick-btn')
    || canvasEl.querySelector('#td-distance-pill');
}
function _tdElevationTrigger(canvasEl) {
  return canvasEl.querySelector('#td-elevation-pick-btn')
    || canvasEl.querySelector('#td-elevation-pill');
}

globalThis.tdCloseDetailPopover = function tdCloseDetailPopover(canvasEl) {
  if (!canvasEl) return;
  // Restore the popover to the section FIRST so the canvas lookups below can
  // find it again; tdRestoreDetailPopover also forces the closed state.
  tdRestoreDetailPopover();
  tdSetInlineHostVisible(canvasEl, '#td-inline-distance-picker', false);
  var pill = _tdDetailTrigger(canvasEl);
  if (pill && pill.setAttribute) pill.setAttribute('aria-expanded', 'false');
};;

globalThis.tdCloseAllInlinePopovers = function tdCloseAllInlinePopovers(canvasEl) {
  if (!canvasEl) return;
  tdCloseInlineRangePicker(canvasEl);
  tdCloseDetailPopover(canvasEl);
  tdCloseElevationPopover(canvasEl);
};

/* ── Elevation popover (the Details section's ⛰️ gain pill) ──────────────
   The distance popover's twin, line for line: own overlay record, own mount /
   seed pair, own pill. The two are MUTUALLY EXCLUSIVE with each other and with
   the 📐 range pill — one popover at a time is a modal-behaviour rule the
   designer already enforces, and two Details pills that could both be open at
   once would each portal a fixed-position panel over the other. */
globalThis.tdAnchorElevationPopover = function tdAnchorElevationPopover(canvasEl) {
  tdAnchorPopoverOver(canvasEl, '#td-inline-elevation-picker', '#td-elevation-pill', _tdElevOverlay);
};;

globalThis.tdRestoreElevationPopover = function tdRestoreElevationPopover() {
  tdRestoreOverlayPopover(_tdElevOverlay);
};;

globalThis.tdCloseElevationPopover = function tdCloseElevationPopover(canvasEl) {
  if (!canvasEl) return;
  // Restore FIRST so the canvas lookups below can find the popover again.
  tdRestoreElevationPopover();
  tdSetInlineHostVisible(canvasEl, '#td-inline-elevation-picker', false);
  var pill = _tdElevationTrigger(canvasEl);
  if (pill && pill.setAttribute) pill.setAttribute('aria-expanded', 'false');
};;

globalThis.tdOpenElevationPopover = function tdOpenElevationPopover(canvasEl) {
  if (!canvasEl) return;
  tdCloseInlineRangePicker(canvasEl);
  tdCloseDetailPopover(canvasEl);
  tdMountInlineElevationPicker(canvasEl);
  tdSeedInlineElevationPicker(canvasEl);
  tdSetInlineHostVisible(canvasEl, '#td-inline-elevation-picker', true);
  var pill = _tdElevationTrigger(canvasEl);
  if (pill && pill.setAttribute) pill.setAttribute('aria-expanded', 'true');
  // Focus while the popover is still inside the canvas, THEN portal it to
  // <body> — a post-portal canvas lookup for focus would miss it.
  tdFocusIntoPopover(canvasEl, '#td-inline-elevation-picker');
  tdAnchorElevationPopover(canvasEl);
};;

globalThis.tdToggleElevationPopover = function tdToggleElevationPopover(canvasEl) {
  if (_tdElevOverlay.restore || !tdInlineHostHidden(canvasEl, '#td-inline-elevation-picker')) {
    tdCloseElevationPopover(canvasEl);
  } else {
    tdOpenElevationPopover(canvasEl);
  }
};;

globalThis.tdOpenDetailPopover = function tdOpenDetailPopover(canvasEl) {
  if (!canvasEl) return;
  // One popover at a time (mutual exclusion with the 📐 range pill and the
  // ⛰️ elevation pill beside it in the same Details grid).
  tdCloseInlineRangePicker(canvasEl);
  tdCloseElevationPopover(canvasEl);
  tdMountInlineDetailPicker(canvasEl);
  tdSeedInlineDetailPicker(canvasEl);
  tdSetInlineHostVisible(canvasEl, '#td-inline-distance-picker', true);
  var pill = _tdDetailTrigger(canvasEl);
  if (pill && pill.setAttribute) pill.setAttribute('aria-expanded', 'true');
  // Focus while the popover is still inside the canvas, THEN portal it to
  // <body> — a post-portal canvas lookup for focus would miss it.
  tdFocusIntoPopover(canvasEl, '#td-inline-distance-picker');
  tdAnchorDetailPopover(canvasEl);
};;

globalThis.tdToggleDetailPopover = function tdToggleDetailPopover(canvasEl) {
  // Portal-aware like the range toggle: the restore snapshot doubles as the
  // open/closed flag once the popover lives on <body>.
  if (_tdDistOverlay.restore || !tdInlineHostHidden(canvasEl, '#td-inline-distance-picker')) {
    tdCloseDetailPopover(canvasEl);
  } else {
    tdOpenDetailPopover(canvasEl);
  }
};;

/* tdRestoreRadioGroup lived here: a generic "set aria-checked on a chain"
 * helper whose only three call sites were the activity grid's draft restore.
 * The grid's own seam (tdSyncActivityGrid, activity.mjs) reflects BOTH
 * aria-checked and the group's one roving tab stop, so the restore path asks
 * it instead — one writer for the group, instead of two that could disagree
 * about which option is the tab stop. */
