/**
 * ColorTintPanel — inspector-slot panel for choosing app background.
 * ===================================================================
 *
 * Two modes:
 *   1. "Time of Day" — dynamic gradient backdrop (dawn/morning/midday/
 *      sunset/night) that auto-changes based on the current hour. Uses
 *      the existing TimeOfDayBackdrop component.
 *   2. Static color tints — subtle background washes via
 *      data-color-tint attribute on <html>.
 *
 * Renders all modes as clickable cards. The ToD option shows 5 mini
 * gradient previews. (2026-08: the Unsplash Adventures photo-background
 * mode was removed — see TINT_MIGRATIONS for the saved-value redirect.)
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

/** Map of removed tint IDs → nearest alternative for migration. */
var TINT_MIGRATIONS = {
  plum: 'violet', lavender: 'midnight', amethyst: 'violet',
  blush: 'rose', peony: 'rose',
  honey: 'golden', saffron: 'golden',
  pearl: 'fog', cream: 'warm',
  // 2026-08: the Unsplash Adventures photo-background mode was removed.
  unsplash: 'default'
};

var COLOR_TINTS = [
  { id: 'tod',      label: 'Time of Day',   color: 'linear-gradient(135deg, var(--ct-tod1, #ffd700), var(--ct-tod2, #ff4500), var(--ct-tod3, #4faafb), var(--ct-tod4, #0b1021))', desc: 'Auto-changes with the hour', icon: '🌤️', isToD: true },
  { id: 'default',  label: 'Deep Navy',     color: 'var(--bg, #0b0f19)', desc: 'Original dark theme',             icon: '🌑' },
  { id: 'forest',   label: 'Forest',        color: 'var(--ct-forest, #0d1b0f)', desc: 'Deep green ambient',              icon: '🌲' },
  { id: 'ocean',    label: 'Ocean',         color: 'var(--ct-ocean, #08101a)', desc: 'Cool blue depths',                icon: '🌊' },
  { id: 'teal',     label: 'Teal',          color: 'var(--ct-teal, #0a1418)', desc: 'Dark cyan-teal wash',              icon: '🦚' },
  { id: 'slate',    label: 'Slate',         color: 'var(--ct-slate, #0f1215)', desc: 'Neutral gray cast',               icon: '🪨' },
  { id: 'warm',     label: 'Warm',          color: 'var(--ct-warm, #141210)', desc: 'Lighter warm gray',                icon: '☀️' },
  { id: 'moss',     label: 'Moss',          color: 'var(--ct-moss, #0a140d)', desc: 'Deep forest floor',                icon: '🍃' },
  { id: 'violet',   label: 'Violet',        color: 'var(--ct-violet, #0f0a1a)', desc: 'Deep purple-violet ambient',       icon: '💜' },
  { id: 'magenta',  label: 'Magenta',       color: 'var(--ct-magenta, #1a0818)', desc: 'Bold pink-purple statement',       icon: '🟪' },
  { id: 'midnight', label: 'Midnight',      color: 'var(--ct-midnight, #0d0a1a)', desc: 'Purple-blue night sky',            icon: '🌌' },
  { id: 'rose',     label: 'Rose',          color: 'var(--ct-rose, #1a0e14)', desc: 'Warm pink-rose tint',              icon: '🌸' },
  { id: 'coral',    label: 'Coral',         color: 'var(--ct-coral, #1a0c0e)', desc: 'Warm pink-red coral reef',          icon: '🪸' },
  { id: 'golden',   label: 'Golden',        color: 'var(--ct-golden, #1a1408)', desc: 'Warm golden-yellow',               icon: '🌟' },
  { id: 'ember',    label: 'Ember',         color: 'var(--ct-ember, #1a0e08)', desc: 'Warm firelight glow',              icon: '🔥' },
  { id: 'sunset',   label: 'Sunset Orange', color: 'var(--ct-sunset, #1a0e0a)', desc: 'Warm sunset gradient',             icon: '🌅' },
  { id: 'terra',    label: 'Terra',         color: 'var(--ct-terra, #14100c)', desc: 'Earthy brown terrain',             icon: '🏔️' },
  { id: 'fog',      label: 'Fog',           color: 'var(--ct-fog, #141418)', desc: 'Light neutral mist',               icon: '🌫️' }
];

/** Mini gradient previews for the ToD bucket times. */
var TOD_BUCKET_PREVIEWS = [
  { label: 'Dawn',    gradient: 'radial-gradient(circle at 20% 30%, rgba(255,215,0,0.6) 0%, transparent 50%), radial-gradient(circle at 80% 80%, rgba(230,126,34,0.4) 0%, transparent 55%), linear-gradient(180deg, hsl(15,30%,14%) 0%, hsl(220,40%,12%) 100%)' },
  { label: 'Morning', gradient: 'radial-gradient(circle at 50% 0%, rgba(79,170,251,0.7) 0%, transparent 60%), radial-gradient(circle at 0% 100%, rgba(28,70,149,0.5) 0%, transparent 55%), linear-gradient(180deg, hsl(210,35%,18%) 0%, hsl(210,45%,10%) 100%)' },
  { label: 'Midday',  gradient: 'radial-gradient(circle at 50% 0%, rgba(79,170,251,0.8) 0%, transparent 65%), radial-gradient(circle at 50% 100%, rgba(52,152,219,0.5) 0%, transparent 60%), linear-gradient(180deg, hsl(200,60%,22%) 0%, hsl(210,50%,12%) 100%)' },
  { label: 'Sunset',  gradient: 'radial-gradient(circle at 20% 30%, rgba(255,69,0,0.6) 0%, transparent 55%), radial-gradient(circle at 90% 10%, rgba(255,118,117,0.4) 0%, transparent 50%), radial-gradient(circle at 80% 90%, rgba(155,89,182,0.5) 0%, transparent 60%), linear-gradient(180deg, hsl(15,40%,14%) 0%, hsl(280,35%,14%) 100%)' },
  { label: 'Night',   gradient: 'radial-gradient(circle at 50% 100%, rgba(139,92,246,0.4) 0%, transparent 60%), radial-gradient(circle at 30% 10%, rgba(162,155,254,0.3) 0%, transparent 55%), linear-gradient(180deg, hsl(220,50%,8%) 0%, hsl(260,40%,10%) 100%)' }
];

function _tintGetCurrent() {
  try {
    var saved = localStorage.getItem('pref_color_tint') || 'default';
    // Redirect removed tints to their nearest alternative (migration path)
    if (TINT_MIGRATIONS[saved]) {
      saved = TINT_MIGRATIONS[saved];
      try { localStorage.setItem('pref_color_tint', saved); } catch (_) {}
    }
    return saved;
  } catch (e) { return 'default'; }
}

function _tintApply(tintId) {
  try { localStorage.setItem('pref_color_tint', tintId); } catch (_) {}
  if (tintId === 'tod') {
    // Time of Day mode: clear static tint, show the ToD backdrop
    document.documentElement.removeAttribute('data-color-tint');
    if (typeof window.globalRenderTimeOfDayBackdrop === 'function') {
      window.globalRenderTimeOfDayBackdrop(new Date().getHours(), true);
    }
  } else {
    // Static tint mode: hide ToD backdrop, apply the tint
    document.documentElement.setAttribute('data-color-tint', tintId);
    if (typeof window.globalRenderTimeOfDayBackdrop === 'function') {
      window.globalRenderTimeOfDayBackdrop(new Date().getHours(), false);
    }
  }
}

function _tintBuildHtml() {
  var current = _tintGetCurrent();
  var isToDActive = current === 'tod';

  // Build ToD mini preview strip
  var todPreviews = TOD_BUCKET_PREVIEWS.map(function (b) {
    return '<div class="tod-preview" style="background: ' + b.gradient + ';" title="' + b.label + '"><span class="tod-preview-label">' + b.label + '</span></div>';
  }).join('');

  var swatches = COLOR_TINTS.map(function (t) {
    var active = t.id === current;
    var isToD = t.isToD;
    var cls = '';
    if (isToD) cls += ' tint-btn--tod';
    var swatchBg = t.color;
    return ''
      + '<button type="button" class="tint-btn' + cls + '" data-tint-id="' + t.id + '" aria-pressed="' + (active ? 'true' : 'false') + '">'
      +   '<span class="tint-swatch" style="background: ' + swatchBg + ';' + (active ? ' box-shadow: 0 0 0 3px var(--accent, #06b6d4), 0 0 16px rgba(6,182,212,0.3);' : '') + '">'
      +     '<span class="tint-swatch-icon">' + t.icon + '</span>'
      +     (active ? '<span class="tint-swatch-check">✓</span>' : '')
      +   '</span>'
      +   '<span class="tint-info">'
      +     '<span class="tint-label">' + t.label + '</span>'
      +     '<span class="tint-desc">' + t.desc + '</span>'
      +   '</span>'
      + '</button>';
  }).join('');

  var todBucketRow = isToDActive
    ? '<div class="tod-buckets"><div class="tod-buckets-title">Today\'s gradient previews</div><div class="tod-buckets-row">' + todPreviews + '</div></div>'
    : '';

  return ''
    + '<div class="tint-panel">'
    +   '<div class="tint-intro">Choose a background style: dynamic Time of Day gradients or a solid color tint.</div>'
    +   todBucketRow
    +   '<div class="tint-list">' + swatches + '</div>'
    + '</div>';
}

function colorTintPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _tintBuildHtml();

  // Wire tint button clicks
  slotEl.querySelectorAll('[data-tint-id]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var tintId = btn.getAttribute('data-tint-id');
      var prevTint = _tintGetCurrent();
      if (tintId === prevTint) return; // no change

      _tintApply(tintId);

      // Update visual state on all buttons
      var allBtns = slotEl.querySelectorAll('[data-tint-id]');
      allBtns.forEach(function (b) {
        b.setAttribute('aria-pressed', 'false');
        var swatch = b.querySelector('.tint-swatch');
        if (swatch) {
          var check = swatch.querySelector('.tint-swatch-check');
          if (check) check.remove();
          swatch.style.boxShadow = '';
        }
      });
      btn.setAttribute('aria-pressed', 'true');
      var activeSwatch = btn.querySelector('.tint-swatch');
      if (activeSwatch) {
        activeSwatch.style.boxShadow = '0 0 0 3px var(--accent, #06b6d4), 0 0 16px rgba(6,182,212,0.3)';
        var checkEl = document.createElement('span');
        checkEl.className = 'tint-swatch-check';
        checkEl.textContent = '✓';
        activeSwatch.appendChild(checkEl);
      }

      // Show/hide the ToD bucket section
      var todBuckets = slotEl.querySelector('.tod-buckets');
      var intro = slotEl.querySelector('.tint-intro');
      if (todBuckets) { if (tintId !== 'tod') todBuckets.remove(); }

      // Inject relevant section if needed
      if (tintId === 'tod' && !todBuckets) {
        var bucketHtml = '<div class="tod-buckets"><div class="tod-buckets-title">Today\'s gradient previews</div><div class="tod-buckets-row">'
          + TOD_BUCKET_PREVIEWS.map(function (b) {
              return '<div class="tod-preview" style="background: ' + b.gradient + ';" title="' + b.label + '"><span class="tod-preview-label">' + b.label + '</span></div>';
            }).join('')
          + '</div></div>';
        if (intro) intro.insertAdjacentHTML('afterend', bucketHtml);
      }

      // Toast confirmation
      if (typeof window.globalShowToast === 'function') {
        var label = COLOR_TINTS.reduce(function (acc, t) {
          return t.id === tintId ? t.label : acc;
        }, '');
        if (label === 'Time of Day') {
          window.globalShowToast('🌅 Time of Day background enabled', 'success');
        } else {
          window.globalShowToast('Color tint set to ' + label, 'success');
        }
      }
    });
  });

}

function colorTintPanelUnmount() { /* no-op */ }
function colorTintPanelRefresh(slotEl) { colorTintPanelMount(slotEl); }

var ColorTintPanel = {
  mount: colorTintPanelMount,
  unmount: colorTintPanelUnmount,
  refresh: colorTintPanelRefresh,
  getContent: function () { return _tintBuildHtml(); }
};

if (typeof window !== 'undefined') {
  window.ColorTintPanel = ColorTintPanel;
}
