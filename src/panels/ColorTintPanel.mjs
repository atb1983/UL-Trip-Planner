/**
 * ColorTintPanel — inspector-slot panel for choosing app background.
 * ===================================================================
 *
 * Three modes:
 *   1. "Time of Day" — dynamic gradient backdrop (dawn/morning/midday/
 *      sunset/night) that auto-changes based on the current hour. Uses
 *      the existing TimeOfDayBackdrop component.
 *   2. "Unsplash Adventure" — full-screen Unsplash photos from the
 *      pre-curated adventure pool (no API key needed — direct CDN URLs
 *      inlined from fixtures/unsplash-assets.json5).
 *   3. Static color tints — subtle background washes via
 *      data-color-tint attribute on <html>.
 *
 * Renders all modes as clickable cards. The ToD option shows 5 mini
 * gradient previews. The Unsplash option shows the current photo as a
 * micro preview + a Shuffle button to cycle through the pool.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

/** Pick a random unsplash adventure image URL. Returns null if unavailable. */
function _unsplashPick() {
  try {
    var pool = window.UNSPLASH_ASSETS && window.UNSPLASH_ASSETS.adventures;
    if (!pool || !pool.length) return null;
    return pool[Math.floor(Math.random() * pool.length)].url;
  } catch (e) { return null; }
}

/** Apply an unsplash image URL as body background. Uses a dark gradient overlay
 *  so text stays readable regardless of photo brightness. Clears if null. */
function _unsplashApply(url) {
  if (url) {
    document.body.style.background = 'linear-gradient(rgba(0,0,0,0.5), rgba(0,0,0,0.5)), url(' + url + ') center/cover no-repeat fixed';
  } else {
    document.body.style.background = '';
  }
}

/** Map of removed tint IDs → nearest alternative for migration. */
var TINT_MIGRATIONS = {
  plum: 'violet', lavender: 'midnight', amethyst: 'violet',
  blush: 'rose', peony: 'rose',
  honey: 'golden', saffron: 'golden',
  pearl: 'fog', cream: 'warm'
};

var COLOR_TINTS = [
  { id: 'tod',      label: 'Time of Day',   color: 'linear-gradient(135deg, var(--ct-tod1, #ffd700), var(--ct-tod2, #ff4500), var(--ct-tod3, #4faafb), var(--ct-tod4, #0b1021))', desc: 'Auto-changes with the hour', icon: '🌤️', isToD: true },
  { id: 'unsplash', label: 'Unsplash Adventures', color: 'url(https://images.unsplash.com/photo-1505765050516-f72dcac9c60e?auto=format&fit=crop&w=200&q=60)', desc: 'Curated outdoor photography — no API key needed', icon: '📷', isUnsplash: true },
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

function _unsplashShuffle() {
  var url = _unsplashPick();
  if (url) {
    _unsplashApply(url);
    try { localStorage.setItem('pref_unsplash_url', url); } catch (_) {}
  }
}

function _tintApply(tintId) {
  try { localStorage.setItem('pref_color_tint', tintId); } catch (_) {}
  if (tintId === 'unsplash') {
    // Unsplash mode: pick random adventure image, set as body background
    document.documentElement.removeAttribute('data-color-tint');
    if (typeof window.globalRenderTimeOfDayBackdrop === 'function') {
      window.globalRenderTimeOfDayBackdrop(new Date().getHours(), false);
    }
    var url = _unsplashPick();
    if (url) {
      _unsplashApply(url);
      try { localStorage.setItem('pref_unsplash_url', url); } catch (_) {}
    }
  } else if (tintId === 'tod') {
    // Time of Day mode: clear static tint + unsplash bg, show the ToD backdrop
    _unsplashApply(null);
    try { localStorage.removeItem('pref_unsplash_url'); } catch (_) {}
    document.documentElement.removeAttribute('data-color-tint');
    if (typeof window.globalRenderTimeOfDayBackdrop === 'function') {
      window.globalRenderTimeOfDayBackdrop(new Date().getHours(), true);
    }
  } else {
    // Static tint mode: hide ToD backdrop + unsplash bg, apply the tint
    _unsplashApply(null);
    try { localStorage.removeItem('pref_unsplash_url'); } catch (_) {}
    document.documentElement.setAttribute('data-color-tint', tintId);
    if (typeof window.globalRenderTimeOfDayBackdrop === 'function') {
      window.globalRenderTimeOfDayBackdrop(new Date().getHours(), false);
    }
  }
}

function _tintBuildHtml() {
  var current = _tintGetCurrent();
  var isToDActive = current === 'tod';
  var isUnsplashActive = current === 'unsplash';

  // Build ToD mini preview strip
  var todPreviews = TOD_BUCKET_PREVIEWS.map(function (b) {
    return '<div class="tod-preview" style="background: ' + b.gradient + ';" title="' + b.label + '"><span class="tod-preview-label">' + b.label + '</span></div>';
  }).join('');

  // Build Unsplash shuffle strip
  var unsplashRow = '';
  if (isUnsplashActive) {
    var savedUrl = '';
    try { savedUrl = localStorage.getItem('pref_unsplash_url') || ''; } catch (_) {}
    var thumbUrl = savedUrl ? savedUrl.replace(/w=1200/, 'w=200').replace(/q=80/, 'q=60') : '';
    unsplashRow = '<div class="unsplash-active">'
      + '<div class="unsplash-preview" style="background-image: url(' + (savedUrl || 'https://images.unsplash.com/photo-1505765050516-f72dcac9c60e?auto=format&fit=crop&w=200&q=60') + ');">'
      +   '<div class="unsplash-preview-overlay"></div>'
      +   '<span class="unsplash-preview-label">Current photo</span>'
      + '</div>'
      + '<button type="button" class="unsplash-shuffle-btn" id="unsplash-shuffle-btn">🔀 Shuffle Photo</button>'
      + '<div class="unsplash-note">No API key required — photos are pre-curated from Unsplash.</div>'
      + '</div>';
  }

  var swatches = COLOR_TINTS.map(function (t) {
    var active = t.id === current;
    var isToD = t.isToD;
    var isUnsplash = t.isUnsplash;
    var cls = '';
    if (isToD) cls += ' tint-btn--tod';
    if (isUnsplash) cls += ' tint-btn--unsplash';
    // For unsplash swatch, show a small version of the current image
    var swatchBg = t.color;
    if (isUnsplash && isUnsplashActive) {
      var savedUrl = '';
      try { savedUrl = localStorage.getItem('pref_unsplash_url') || ''; } catch (_) {}
      if (savedUrl) {
        var thumbUrl = savedUrl.replace(/w=1200/, 'w=100').replace(/q=80/, 'q=60');
        swatchBg = 'url(' + thumbUrl + ') center/cover';
      }
    }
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
    +   '<div class="tint-intro">Choose a background style: dynamic Time of Day gradients, real Unsplash adventure photos, or a solid color tint.</div>'
    +   todBucketRow
    +   unsplashRow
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

      // Show/hide dynamic sections (ToD buckets, Unsplash preview)
      // Hide all dynamic sections first
      var todBuckets = slotEl.querySelector('.tod-buckets');
      var unsplashSection = slotEl.querySelector('.unsplash-active');
      var intro = slotEl.querySelector('.tint-intro');
      if (todBuckets) { if (tintId !== 'tod') todBuckets.remove(); }
      if (unsplashSection) { if (tintId !== 'unsplash') unsplashSection.remove(); }

      // Inject relevant section if needed
      if (tintId === 'tod' && !todBuckets) {
        var bucketHtml = '<div class="tod-buckets"><div class="tod-buckets-title">Today\'s gradient previews</div><div class="tod-buckets-row">'
          + TOD_BUCKET_PREVIEWS.map(function (b) {
              return '<div class="tod-preview" style="background: ' + b.gradient + ';" title="' + b.label + '"><span class="tod-preview-label">' + b.label + '</span></div>';
            }).join('')
          + '</div></div>';
        if (intro) intro.insertAdjacentHTML('afterend', bucketHtml);
      }

      if (tintId === 'unsplash' && !slotEl.querySelector('.unsplash-active')) {
        var savedUrl = '';
        try { savedUrl = localStorage.getItem('pref_unsplash_url') || ''; } catch (_) {}
        var unsplashHtml = '<div class="unsplash-active">'
          + '<div class="unsplash-preview" style="background-image: url(' + (savedUrl || 'https://images.unsplash.com/photo-1505765050516-f72dcac9c60e?auto=format&fit=crop&w=200&q=60') + ');">'
          +   '<div class="unsplash-preview-overlay"></div>'
          +   '<span class="unsplash-preview-label">Current photo</span>'
          + '</div>'
          + '<button type="button" class="unsplash-shuffle-btn" id="unsplash-shuffle-btn">🔀 Shuffle Photo</button>'
          + '<div class="unsplash-note">No API key required — photos are pre-curated from Unsplash.</div>'
          + '</div>';
        if (intro) intro.insertAdjacentHTML('afterend', unsplashHtml);
        // Wire the new shuffle button
        var shuffleBtn = slotEl.querySelector('#unsplash-shuffle-btn');
        if (shuffleBtn) {
          shuffleBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            _unsplashShuffle();
            // Update the preview image
            var preview = document.querySelector('.unsplash-preview');
            var newUrl = '';
            try { newUrl = localStorage.getItem('pref_unsplash_url') || ''; } catch (_) {}
            if (preview && newUrl) {
              preview.style.backgroundImage = 'url(' + newUrl + ')';
            }
            // Also update the unsplash swatch if visible
            var usBtn = slotEl.querySelector('[data-tint-id="unsplash"] .tint-swatch');
            if (usBtn && newUrl) {
              var thumbUrl = newUrl.replace(/w=1200/, 'w=100').replace(/q=80/, 'q=60');
              usBtn.style.background = 'url(' + thumbUrl + ') center/cover';
            }
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast('📷 New Unsplash photo loaded', 'success');
            }
          });
        }
      }

      // Toast confirmation
      if (typeof window.globalShowToast === 'function') {
        var label = COLOR_TINTS.reduce(function (acc, t) {
          return t.id === tintId ? t.label : acc;
        }, '');
        if (label === 'Time of Day') {
          window.globalShowToast('🌅 Time of Day background enabled', 'success');
        } else if (label === 'Unsplash Adventures') {
          window.globalShowToast('📷 Unsplash photo background enabled', 'success');
        } else {
          window.globalShowToast('Color tint set to ' + label, 'success');
        }
      }
    });
  });

  // Wire the Unsplash shuffle button (if present on initial render)
  var shuffleBtn = slotEl.querySelector('#unsplash-shuffle-btn');
  if (shuffleBtn) {
    shuffleBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      _unsplashShuffle();
      var preview = document.querySelector('.unsplash-preview');
      var newUrl = '';
      try { newUrl = localStorage.getItem('pref_unsplash_url') || ''; } catch (_) {}
      if (preview && newUrl) {
        preview.style.backgroundImage = 'url(' + newUrl + ')';
      }
      var usBtn = slotEl.querySelector('[data-tint-id="unsplash"] .tint-swatch');
      if (usBtn && newUrl) {
        var thumbUrl = newUrl.replace(/w=1200/, 'w=100').replace(/q=80/, 'q=60');
        usBtn.style.background = 'url(' + thumbUrl + ') center/cover';
      }
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('📷 New Unsplash photo loaded', 'success');
      }
    });
  }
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
