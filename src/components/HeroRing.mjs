/**
 * HeroRing.mjs — Canonical completion/mission ring (shared component).
 * =========================================================================
 * Single source of truth for the circular progress ring used across the
 * app:
 *   - Trip Designer hero ring (#td-hero-ring) — "X of N required fields"
 *   - Active Trip mission score (#at-ov-score) — "Mission score X of 100"
 *
 * One SVG structure, one dashoffset math (circumference of the r=40
 * circle), one set of styles (.hr-* in _hero-ring.css). The ring's size is
 * themed with --hr-size (default 88px, the Trip Designer hero size) and its
 * accent with --hr-color (or the opts.color set by sync).
 *
 * Include contract:
 *   - Loaded via `<?!= include('src/components/HeroRing.mjs'); ?>` in
 *     index-shell.html's <script type="module"> block, BEFORE the views
 *     whose templates interpolate HeroRing.html() at module-eval time
 *     (TripDesignerView.mjs + ActiveTripView.mjs).
 *   - No `import`/`export` statements (GAS include-pipeline convention).
 *   - Attaches ONE documented global: window.HeroRing (registered in
 *     scripts/window-namespace-repo-baseline.json).
 *
 * API:
 *   - RADIUS / CIRC — geometry constants (CIRC = 2π·40 ≈ 251.3274).
 *   - html(opts)  — build the full ring block. opts: { idPrefix, value,
 *     total, label, ariaLabel, title, valueBind (data-bind on the number) }.
 *   - sync(el, value, opts) — hydrate an existing ring: fill dashoffset,
 *     number text, stroke color, aria-label/title, and the .hr-complete
 *     class. opts: { total, color, ariaLabel, title, completeClass }.
 *
 * Surfaces embed html() (or their own equivalent static ring) so sync can
 * hydrate in place. Views fall back to their legacy inline ring when this
 * module isn't wired (test sandbox) — keep the pairs in sync.
 */
(function () {
  var RADIUS = 40;
  var CIRC = 2 * Math.PI * RADIUS; // 251.32741228718345

  /** Static SVG markup. idPrefix (optional) gives the fill circle a stable
   *  id (e.g. "td-hero-ring-fill") so legacy querySelector callers work. */
  function svgMarkup(idPrefix) {
    var fillId = idPrefix ? ' id="' + idPrefix + '-fill"' : '';
    return '<svg viewBox="0 0 100 100" class="hr-svg" aria-hidden="true">' +
      '<circle cx="50" cy="50" r="' + RADIUS + '" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="7" />' +
      '<circle cx="50" cy="50" r="' + RADIUS + '" fill="none" stroke="var(--hr-color, var(--accent, #06b6d4))" stroke-width="7" stroke-linecap="round"' +
        ' stroke-dasharray="' + CIRC + '" stroke-dashoffset="' + CIRC + '"' + fillId +
        ' class="hr-fill" transform="rotate(-90 50 50)" />' +
    '</svg>';
  }

  /** Full ring block: svg + number (+ total) + optional label. */
  function html(opts) {
    opts = opts || {};
    var prefix = opts.idPrefix || '';
    var val = (typeof opts.value === 'number' && !isNaN(opts.value)) ? opts.value : 0;
    var total = (typeof opts.total === 'number' && !isNaN(opts.total)) ? opts.total : null;
    var rootId = prefix ? ' id="' + prefix + '"' : '';
    var numId = prefix ? ' id="' + prefix + '-num"' : '';
    var bind = opts.valueBind ? ' data-bind="' + opts.valueBind + '"' : '';
    var aria = opts.ariaLabel ? ' role="img" aria-label="' + opts.ariaLabel + '"' : '';
    var title = opts.title ? ' title="' + opts.title + '"' : '';
    var numHtml = opts.compact ? '' : ('<div class="hr-num"' + numId + bind + '>' + val + (total !== null ? '<span class="hr-total">/' + total + '</span>' : '') + '</div>');
    var label = opts.compact ? '' : (opts.label ? '<div class="hr-label">' + opts.label + '</div>' : '');
    return '<div class="hr-ring"' + rootId + aria + title + ' data-hr-ring="1">' +
      svgMarkup(prefix) +
      numHtml +
      label +
    '</div>';
  }

  /** Hydrate an existing ring in place. Value is always coerced to a
   *  number before it touches innerHTML (never user markup). */
  function sync(ringEl, value, opts) {
    if (!ringEl) return;
    opts = opts || {};
    var num = (typeof value === 'number' && !isNaN(value)) ? Math.round(value) : 0;
    var total = (typeof opts.total === 'number' && !isNaN(opts.total)) ? Math.round(opts.total) : null;
    var frac = total !== null && total > 0
      ? Math.max(0, Math.min(1, num / total))
      : Math.max(0, Math.min(1, num / 100));
    var fill = ringEl.querySelector ? ringEl.querySelector('.hr-fill') : null;
    if (fill && fill.style) {
      fill.style.strokeDashoffset = String(CIRC - frac * CIRC);
      if (opts.color) fill.style.stroke = opts.color;
    }
    var numEl = ringEl.querySelector ? ringEl.querySelector('.hr-num') : null;
    if (numEl) {
      numEl.innerHTML = String(num) + (total !== null ? '<span class="hr-total">/' + total + '</span>' : '');
    }
    if (opts.ariaLabel && ringEl.setAttribute) ringEl.setAttribute('aria-label', opts.ariaLabel);
    if (ringEl.setAttribute) {
      if (opts.title) ringEl.setAttribute('title', opts.title);
      else if (Object.prototype.hasOwnProperty.call(opts, 'title')) ringEl.removeAttribute('title');
    }
    if (opts.completeClass !== false && ringEl.classList) {
      var done = total !== null ? num >= total : num >= 100;
      ringEl.classList.toggle('hr-complete', done);
    }
  }

  window.HeroRing = {
    RADIUS: RADIUS,
    CIRC: CIRC,
    svgMarkup: svgMarkup,
    html: html,
    sync: sync
  };
})();
