/* layout.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

globalThis.tdRenumberSections = function tdRenumberSections(canvasEl) {
  if (!canvasEl) return;
  var sections = canvasEl.querySelectorAll('.td-form-section');
  var num = 0;
  for (var i = 0; i < sections.length; i++) {
    var sec = sections[i];
    if (sec.style.display === 'none') continue;
    num++;
    var numEl = sec.querySelector('.sec-h .num');
    if (numEl) numEl.textContent = num;
  }
};;

globalThis.tdLayoutSpine = function tdLayoutSpine(canvasEl) {
  if (!canvasEl) return;
  var forms = canvasEl.querySelector('.td-canvas-forms');
  var spine = canvasEl.querySelector('.td-forms-spine');
  if (!forms || !spine || typeof forms.getBoundingClientRect !== 'function' ||
      typeof spine.style !== 'object') return;
  var first = null;
  var last = null;
  var badges = canvasEl.querySelectorAll('.td-form-section .sec-h .num');
  for (var i = 0; i < badges.length; i++) {
    var badge = badges[i];
    if (!badge || typeof badge.getBoundingClientRect !== 'function') continue;
    var br = badge.getBoundingClientRect();
    // Skip plugin-hidden sections (display:none reports a zero rect).
    if (!br || (br.width === 0 && br.height === 0)) continue;
    var center = br.top + br.height / 2;
    if (first === null) first = center;
    last = center;
  }
  if (first === null || last === null) return;
  var fr = forms.getBoundingClientRect();
  var top = Math.max(0, first - fr.top);
  var height = Math.max(0, last - first);
  spine.style.top = top + 'px';
  spine.style.height = height + 'px';
};;

globalThis.tdFindCanvasScroller = function tdFindCanvasScroller(canvasEl) {
  var vh = 0;
  var scroller = null;
  if (canvasEl && typeof canvasEl.clientHeight === 'number') {
    var ownOy = '';
    try {
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        ownOy = window.getComputedStyle(canvasEl).overflowY || '';
      }
    } catch (_) {}
    if (ownOy === 'auto' || ownOy === 'scroll' || ownOy === 'overlay') {
      vh = canvasEl.clientHeight;
      scroller = canvasEl;
    }
  }
  if (!vh && canvasEl) {
    var node = canvasEl.parentElement;
    while (node) {
      var oy = '';
      try {
        if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
          oy = window.getComputedStyle(node).overflowY || '';
        }
      } catch (_) {}
      if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
          typeof node.clientHeight === 'number') {
        vh = node.clientHeight;
        scroller = node;
        break;
      }
      node = node.parentElement;
    }
  }
  if (!vh && typeof document !== 'undefined' && document.documentElement &&
      typeof document.documentElement.clientHeight === 'number') {
    vh = document.documentElement.clientHeight;
  }
  return { vh: vh, scroller: scroller };
};;

globalThis.tdSyncSidebarHeight = function tdSyncSidebarHeight(canvasEl) {
  if (!canvasEl) return null;
  var side = canvasEl.querySelector('.td-canvas-side');
  if (!side || !side.style) return null;
  // No independent scrollview (user request): the sidebar flows with the
  // main workspace scroll, so it takes NO height cap — just clear any
  // stale inline cap from an older build so the flow layout always wins
  // the cascade. The measured scroller is still returned so the resize
  // observer can watch it for shell-chrome changes (re-cushion + spine
  // re-layout); stacked layout (≤1180px) needs no measurement.
  side.style.maxHeight = '';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 1180px)').matches) {
    return null;
  }
  var m = tdFindCanvasScroller(canvasEl);
  return m && m.scroller ? m.scroller : null;
};;

globalThis.tdSyncScrollCushion = function tdSyncScrollCushion(canvasEl) {
  if (!canvasEl) return;
  var forms = canvasEl.querySelector('.td-canvas-forms');
  if (!forms || !forms.style) return;
  var m = tdFindCanvasScroller(canvasEl);
  if (!m.vh) return;
  forms.style.paddingBottom = m.vh + 'px';
};;

globalThis.tdFindScrollParent = function tdFindScrollParent(el) {
  if (!el || typeof el.parentElement !== 'object') return null;
  var node = el.parentElement;
  while (node) {
    var oy = '';
    try {
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        oy = window.getComputedStyle(node).overflowY || '';
      }
    } catch (_) {}
    if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
        typeof node.scrollHeight === 'number' && typeof node.clientHeight === 'number' &&
        node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
};;

globalThis.tdIsAnchoringJump = function tdIsAnchoringJump(before, after, delta) {
  var jump = after - before;
  return jump !== 0 && Math.abs(jump + delta) <= 3;
};;
