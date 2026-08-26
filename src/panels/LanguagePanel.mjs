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

var _t = function _t(key, fallback) {
  if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
    return window.globalT(key) || fallback || key;
  }
  return fallback || key;
}

var LANGUAGES = [
  { id: 'en', labelKey: 'preferences.language.nameEn', label: 'English', nativeLabel: 'English', flag: '🇬🇧' },
  { id: 'es', labelKey: 'preferences.language.nameEs', label: 'Spanish', nativeLabel: 'Español', flag: '🇪🇸' }
];

function _langGetCurrent() {
  try {
    var saved = localStorage.getItem('td_locale');
    return (saved === 'es') ? 'es' : 'en';
  } catch (e) { return 'en'; }
}

function _langApply(localeId) {
  try { localStorage.setItem('td_locale', localeId); } catch (_) {}
  try {
    if (typeof fetch === 'function') {
      fetch('/api/auth/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferences: { td_locale: localeId } })
      }).catch(function () {});
    }
  } catch (_) {}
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
      +     '<span class="lang-name">' + _t(l.labelKey, l.label) + '</span>'
      +     '<span class="lang-native">' + l.nativeLabel + '</span>'
      +   '</span>'
      +   (active ? '<span class="lang-check">✓</span>' : '')
      + '</button>';
  }).join('');

  return ''
    + '<div class="lang-panel">'
    +   '<div class="lang-intro">' + _t('preferences.language.intro', 'Choose your preferred interface language. The change applies immediately across all pages.') + '</div>'
    +   '<div class="lang-list">' + rows + '</div>'
  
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
        var toastKey = (langId === 'es') ? 'preferences.language.switchedToEs' : 'preferences.language.switchedToEn';
        window.globalShowToast(_t(toastKey, 'Language switched to ' + label), 'success');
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
