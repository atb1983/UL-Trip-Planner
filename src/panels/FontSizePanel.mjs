/**
 * FontSizePanel — inspector-slot panel for controlling app font size.
 * ====================================================================
 *
 * Renders 5 preset size options (Small → XX-Large) as toggle cards.
 * Persists choice to localStorage.pref_font_scale and applies via
 * data-font-scale attribute on <html> element.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

var _t = function _t(key, fallback) {
  if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
    return window.globalT(key) || fallback || key;
  }
  return fallback || key;
}


function _fsSvg(name) {
  var paths = {
    small: '<path d="M5 18 9 6h2l4 12"></path><path d="M7 14h4"></path><path d="M15 18v-7"></path><path d="M15 11h.01"></path>',
    default: '<path d="M4 18 8.5 6h2L15 18"></path><path d="M6.2 14h6.6"></path><path d="M17 18v-8"></path><path d="M17 10h.01"></path>',
    large: '<path d="M3 18 8 6h2l5 12"></path><path d="M5.4 14h7.2"></path><path d="M18 18v-9"></path><path d="M18 9h.01"></path>',
    xlarge: '<path d="M2.5 18 8 6h2l5.5 12"></path><path d="M5 14h8"></path><path d="M18.5 18V8"></path>',
    xxlarge: '<path d="M2 18 8 6h2l6 12"></path><path d="M4.6 14h8.8"></path><path d="M19 18V7"></path>',
    check: '<path d="M5 12.5 9.5 17 19 7.5"></path>'
  };
  var p = paths[name] || paths.default;
  return '<svg class="fs-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
}

var FONT_SIZE_PRESETS = [
  { id: 'small',   labelKey: 'preferences.fontSize.small',   label: 'Small',   scale: '0.85', icon: 'small' },
  { id: 'default', labelKey: 'preferences.fontSize.default', label: 'Default', scale: '1.0',  icon: 'default' },
  { id: 'large',   labelKey: 'preferences.fontSize.large',   label: 'Large',   scale: '1.15', icon: 'large' },
  { id: 'xlarge',  labelKey: 'preferences.fontSize.xlarge',  label: 'X-Large', scale: '1.3',  icon: 'xlarge' },
  { id: 'xxlarge', labelKey: 'preferences.fontSize.xxlarge', label: 'XX-Large',scale: '1.5',  icon: 'xxlarge' }
];

function _fontSizeLabel(p) { return _t(p.labelKey, p.label); }

function _fontSizeGetCurrent() {
  try { return localStorage.getItem('pref_font_scale') || 'default'; } catch (e) { return 'default'; }
}

function _fontSizeApply(scaleId) {
  try { localStorage.setItem('pref_font_scale', scaleId); } catch (_) {}
  document.documentElement.setAttribute('data-font-scale', scaleId);
}

function _fontSizeBuildHtml() {
  var current = _fontSizeGetCurrent();
  var rows = FONT_SIZE_PRESETS.map(function (p) {
    var active = p.id === current;
    return ''
      + '<button type="button" class="fs-preset-btn" data-fs-preset="' + p.id + '" aria-pressed="' + (active ? 'true' : 'false') + '">'
      +   '<span class="fs-preset-icon" aria-hidden="true">' + _fsSvg(p.icon) + '</span>'
      +   '<span class="fs-preset-label">' + _fontSizeLabel(p) + '</span>'
      +   '<span class="fs-preset-scale">' + p.scale + '×</span>'
      +   (active ? '<span class="fs-preset-check" aria-hidden="true">' + _fsSvg('check') + '</span>' : '')
      + '</button>';
  }).join('');

  var currentLabel = FONT_SIZE_PRESETS.reduce(function (acc, p) {
    return p.id === current ? _fontSizeLabel(p) : acc;
  }, _t('preferences.fontSize.default', 'Default'));

  return ''
    + '<div class="fs-panel">'
    +   '<div class="fs-intro">' + _t('preferences.fontSize.intro', 'Choose your preferred text size across the app. Changes apply instantly.') + '</div>'
    +   '<div class="fs-current" data-fs-current>' + _t('preferences.fontSize.current', 'Current:') + ' <strong>' + currentLabel + '</strong></div>'
    +   '<div class="fs-grid">' + rows + '</div>'
  
    + '</div>';
}

function fontSizePanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _fontSizeBuildHtml();

  slotEl.querySelectorAll('[data-fs-preset]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var scaleId = btn.getAttribute('data-fs-preset');
      _fontSizeApply(scaleId);
      // Update visual state
      var allBtns = slotEl.querySelectorAll('[data-fs-preset]');
      allBtns.forEach(function (b) {
        b.setAttribute('aria-pressed', 'false');
        var check = b.querySelector('.fs-preset-check');
        if (check) check.remove();
      });
      btn.setAttribute('aria-pressed', 'true');
      var checkEl = document.createElement('span');
      checkEl.className = 'fs-preset-check';
      checkEl.innerHTML = _fsSvg('check');
      checkEl.setAttribute('aria-hidden', 'true');
      btn.appendChild(checkEl);

      // Update current label
      var currentEl = slotEl.querySelector('[data-fs-current]');
      if (currentEl) {
        var label = FONT_SIZE_PRESETS.reduce(function (acc, p) {
          return p.id === scaleId ? _fontSizeLabel(p) : acc;
        }, _t('preferences.fontSize.default', 'Default'));
        currentEl.innerHTML = _t('preferences.fontSize.current', 'Current:') + ' <strong>' + label + '</strong>';
      }

      // Toast confirmation
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('preferences.fontSize.toast', 'Font size set to {name}').replace('{name}', label), 'success');
      }
    });
  });
}

function fontSizePanelUnmount() { /* no-op */ }
function fontSizePanelRefresh(slotEl) { fontSizePanelMount(slotEl); }

var FontSizePanel = {
  mount: fontSizePanelMount,
  unmount: fontSizePanelUnmount,
  refresh: fontSizePanelRefresh,
  getContent: function () { return _fontSizeBuildHtml(); }
};

if (typeof window !== 'undefined') {
  window.FontSizePanel = FontSizePanel;
}
