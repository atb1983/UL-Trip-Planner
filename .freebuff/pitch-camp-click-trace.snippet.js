/**
 * Paste into the browser console on the screen where the Camp Checklist button
 * does nothing. Answers the ONE question that separates the two causes with
 * the same symptom ("nothing happens at all"):
 *
 *   A) something is painted OVER the button and eats the click  → the click
 *      target is not the button (a shared modal / loader / scrim);
 *   B) the click reaches the document but no handler runs        → the slot
 *      element was replaced and its delegated listener is gone
 *      (_pwClickBound is false/undefined on the slot that CONTAINS the button).
 *
 * Reads only; changes nothing.
 */
(function () {
  var btn = document.getElementById('pwBtnCampChecklist');
  if (!btn) return console.warn('[camp] no #pwBtnCampChecklist in this document');

  btn.scrollIntoView({ block: 'center', inline: 'center' });
  var r = btn.getBoundingClientRect();
  var cx = Math.round(r.left + r.width / 2);
  var cy = Math.round(r.top + r.height / 2);

  // What is really at that point, walking up from the hit element.
  var stack = [];
  var el = document.elementFromPoint(cx, cy);
  while (el && stack.length < 10) {
    var cs = getComputedStyle(el);
    stack.push((el.tagName || '?').toLowerCase()
      + (el.id ? '#' + el.id : '')
      + (el.className && typeof el.className === 'string'
        ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '')
      + ' [z' + cs.zIndex + ' pe:' + cs.pointerEvents + ' disp:' + cs.display
      + ' op:' + cs.opacity + ']');
    el = el.parentElement;
  }

  // The slot that actually contains the button, and whether it is bound.
  var slot = btn.closest('[id^="slot-"]') || btn.closest('.widget-slot') || btn.parentElement;
  var overlays = [];
  document.querySelectorAll('.shared-modal-overlay, #loader, .scrim').forEach(function (n) {
    var cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    var nr = n.getBoundingClientRect();
    overlays.push({
      who: n.id || String(n.className).trim().split(/\s+/)[0] || n.tagName,
      z: cs.zIndex,
      opacity: cs.opacity,
      pointerEvents: cs.pointerEvents,
      coversButton: nr.left <= cx && nr.right >= cx && nr.top <= cy && nr.bottom >= cy,
      box: [Math.round(nr.width), Math.round(nr.height)],
    });
  });

  var hitIsButton = btn === document.elementFromPoint(cx, cy) || btn.contains(document.elementFromPoint(cx, cy));
  var report = {
    buttonBox: [Math.round(r.width), Math.round(r.height)],
    buttonAt: [cx, cy],
    onScreen: r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight,
    pointerHitsTheButton: hitIsButton,
    slotId: slot ? slot.id : null,
    slotHasDelegatedListener: slot ? !!slot._pwClickBound : null,
    coversButton: overlays.filter(function (o) { return o.coversButton; }),
    allOverlays: overlays,
    stackAtButtonCentre: stack,
  };
  console.log('[camp] report', report);
  if (!report.onScreen) {
    console.warn('[camp] VERDICT: the button is not on screen (it is scrolled out, or its '
      + 'section is collapsed) — scroll to it first.');
  } else if (!hitIsButton && report.coversButton.length) {
    console.warn('[camp] VERDICT A: something is painted over the button and swallows the '
      + 'click. Close it (Escape) — the button is not broken. Covering:',
      report.coversButton.map(function (o) { return o.who + ' z' + o.z; }));
  } else if (!report.slotHasDelegatedListener) {
    console.warn('[camp] VERDICT B: the slot containing the button has NO click listener '
      + '(_pwClickBound is falsy). The AT replaced the slot after the widget bound it, so '
      + 'every button in this card is inert.');
  } else {
    console.warn('[camp] VERDICT C: the hit target IS the button and the slot IS bound, so the '
      + 'click should work. Next suspect: a handler that throws before opening the dialog '
      + '(check the console for [PitchWidget] _openCampChecklist failed).');
  }
  return report;
})();
