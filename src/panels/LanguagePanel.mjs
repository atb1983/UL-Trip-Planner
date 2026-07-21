/**
 * LanguagePanel — inspector-slot panel for selecting the interface language.
 * ==========================================================================
 *
 * Shows all available locales as a selection list. Clicking one immediately
 * switches the locale via localStorage.td_locale + globalReapplyI18n().
 * Replaces the inline two-button switcher in the Preferences modal.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

var LANGUAGES = [
  { id: 'en', label: 'English', nativeLabel: 'English', flag: '🇬🇧' },
  { id: 'es', label: 'Spanish', nativeLabel: 'Español', flag: '🇪🇸' }
];

function _langGetCurrent() {
  try {
    var saved = localStorage.getItem('td_locale');
    return (saved === 'es') ? 'es' : 'en';
  } catch (e) { return 'en'; }
}

function _langApply(localeId) {
  try { localStorage.setItem('td_locale', localeId); } catch (_) {}
  if (typeof window.globalReapplyI18n === 'function') {
    window.globalReapplyI18n();
  }
}

function _langBuildHtml() {
  var current = _langGetCurrent();
  var rows = LANGUAGES.map(function (l) {
    var active = l.id === current;
    return ''
      + '<button type="button" class="lang-opt-btn" data-lang-id="' + l.id + '" aria-pressed="' + (active ? 'true' : 'false') + '">'
      +   '<span class="lang-flag">' + l.flag + '</span>'
      +   '<span class="lang-info">'
      +     '<span class="lang-name">' + l.label + '</span>'
      +     '<span class="lang-native">' + l.nativeLabel + '</span>'
      +   '</span>'
      +   (active ? '<span class="lang-check">✓</span>' : '')
      + '</button>';
  }).join('');

  return ''
    + '<div class="lang-panel">'
    +   '<div class="lang-intro">Choose your preferred interface language. The change applies immediately across all pages.</div>'
    +   '<div class="lang-list">' + rows + '</div>'
    +   '<style>'
    +     '.lang-panel { padding: 4px 2px 8px; color: var(--text-primary, #f8fafc); }'
    +     '.lang-intro { font-size: 11px; color: #94a3b8; line-height: 1.5; margin-bottom: 16px; }'
    +     '.lang-list { display: flex; flex-direction: column; gap: 8px; }'
    +     '.lang-opt-btn { display: flex; align-items: center; gap: 14px; width: 100%; padding: 16px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; cursor: pointer; transition: all 0.2s ease; text-align: left; color: var(--text-primary, #f8fafc); font-family: inherit; }'
    +     '.lang-opt-btn:hover { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.15); transform: translateY(-1px); }'
    +     '.lang-opt-btn[aria-pressed="true"] { background: rgba(6,182,212,0.08); border-color: rgba(6,182,212,0.4); box-shadow: 0 0 0 1px rgba(6,182,212,0.2); }'
    +     '.lang-flag { font-size: 28px; width: 40px; text-align: center; flex-shrink: 0; }'
    +     '.lang-info { flex: 1; display: flex; flex-direction: column; gap: 2px; }'
    +     '.lang-name { font-size: 14px; font-weight: 700; }'
    +     '.lang-native { font-size: 11px; color: var(--text-secondary, #94a3b8); }'
    +     '.lang-check { width: 24px; height: 24px; border-radius: 50%; background: #06b6d4; color: #0b1021; font-size: 13px; font-weight: 900; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }'
    +     '.lang-opt-btn:focus-visible { outline: 2px solid var(--accent, #06b6d4); outline-offset: 2px; }'
    +   '</style>'
    + '</div>';
}

function languagePanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _langBuildHtml();

  slotEl.querySelectorAll('[data-lang-id]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var langId = btn.getAttribute('data-lang-id');
      _langApply(langId);
      // Update visual state
      var allBtns = slotEl.querySelectorAll('[data-lang-id]');
      allBtns.forEach(function (b) {
        b.setAttribute('aria-pressed', 'false');
        var check = b.querySelector('.lang-check');
        if (check) check.remove();
      });
      btn.setAttribute('aria-pressed', 'true');
      var checkEl = document.createElement('span');
      checkEl.className = 'lang-check';
      checkEl.textContent = '✓';
      btn.appendChild(checkEl);

      // Toast confirmation
      if (typeof window.globalShowToast === 'function') {
        var label = LANGUAGES.reduce(function (acc, l) {
          return l.id === langId ? l.nativeLabel : acc;
        }, '');
        window.globalShowToast('Language switched to ' + label, 'success');
      }
    });
  });
}

function languagePanelUnmount() { /* no-op */ }
function languagePanelRefresh(slotEl) { languagePanelMount(slotEl); }

var LanguagePanel = {
  mount: languagePanelMount,
  unmount: languagePanelUnmount,
  refresh: languagePanelRefresh,
  getContent: function () { return _langBuildHtml(); }
};

if (typeof window !== 'undefined') {
  window.LanguagePanel = LanguagePanel;
}
