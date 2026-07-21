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

var FONT_SIZE_PRESETS = [
  { id: 'small',   label: 'Small',   scale: '0.85', icon: '🔤' },
  { id: 'default', label: 'Default', scale: '1.0',  icon: '🔠' },
  { id: 'large',   label: 'Large',   scale: '1.15', icon: '🔡' },
  { id: 'xlarge',  label: 'X-Large', scale: '1.3',  icon: '🔢' },
  { id: 'xxlarge', label: 'XX-Large',scale: '1.5',  icon: '🆎' }
];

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
      +   '<span class="fs-preset-icon">' + p.icon + '</span>'
      +   '<span class="fs-preset-label">' + p.label + '</span>'
      +   '<span class="fs-preset-scale">' + p.scale + '×</span>'
      +   (active ? '<span class="fs-preset-check">✓</span>' : '')
      + '</button>';
  }).join('');

  var currentLabel = FONT_SIZE_PRESETS.reduce(function (acc, p) {
    return p.id === current ? p.label : acc;
  }, 'Default');

  return ''
    + '<div class="fs-panel">'
    +   '<div class="fs-intro">Choose your preferred text size across the app. Changes apply instantly.</div>'
    +   '<div class="fs-current" data-fs-current>Current: <strong>' + currentLabel + '</strong></div>'
    +   '<div class="fs-grid">' + rows + '</div>'
    +   '<style>'
    +     '.fs-panel { padding: 4px 2px 8px; color: var(--text-primary, #f8fafc); }'
    +     '.fs-intro { font-size: 11px; color: #94a3b8; line-height: 1.5; margin-bottom: 12px; }'
    +     '.fs-current { font-size: 12px; color: var(--text-secondary, #94a3b8); margin-bottom: 16px; padding: 8px 12px; background: rgba(255,255,255,0.03); border-radius: 8px; border: 1px solid rgba(255,255,255,0.06); }'
    +     '.fs-current strong { color: var(--text-primary, #f8fafc); }'
    +     '.fs-grid { display: flex; flex-direction: column; gap: 8px; }'
    +     '.fs-preset-btn { display: flex; align-items: center; gap: 12px; width: 100%; padding: 14px 16px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; cursor: pointer; transition: all 0.2s ease; text-align: left; color: var(--text-primary, #f8fafc); font-family: inherit; }'
    +     '.fs-preset-btn:hover { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.15); transform: translateY(-1px); }'
    +     '.fs-preset-btn[aria-pressed="true"] { background: rgba(6,182,212,0.08); border-color: rgba(6,182,212,0.4); box-shadow: 0 0 0 1px rgba(6,182,212,0.2); }'
    +     '.fs-preset-icon { font-size: 20px; width: 32px; text-align: center; flex-shrink: 0; }'
    +     '.fs-preset-label { flex: 1; font-size: 13px; font-weight: 700; }'
    +     '.fs-preset-scale { font-size: 11px; color: var(--text-secondary, #94a3b8); font-weight: 600; min-width: 32px; text-align: right; }'
    +     '.fs-preset-check { width: 22px; height: 22px; border-radius: 50%; background: #06b6d4; color: #0b1021; font-size: 12px; font-weight: 900; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }'
    +     '.fs-reset-btn { margin-top: 16px; padding: 8px 16px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; color: var(--text-secondary, #94a3b8); cursor: pointer; font-size: 11px; font-weight: 600; transition: all 0.2s; font-family: inherit; }'
    +     '.fs-reset-btn:hover { background: rgba(255,255,255,0.08); color: var(--text-primary, #f8fafc); }'
    +     '.fs-preset-btn:focus-visible { outline: 2px solid var(--accent, #06b6d4); outline-offset: 2px; }'
    +   '</style>'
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
      checkEl.textContent = '✓';
      btn.appendChild(checkEl);

      // Update current label
      var currentEl = slotEl.querySelector('[data-fs-current]');
      if (currentEl) {
        var label = FONT_SIZE_PRESETS.reduce(function (acc, p) {
          return p.id === scaleId ? p.label : acc;
        }, 'Default');
        currentEl.innerHTML = 'Current: <strong>' + label + '</strong>';
      }

      // Toast confirmation
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('Font size set to ' + label, 'success');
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
