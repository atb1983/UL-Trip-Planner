/**
 * UnitsPanel — inspector-slot panel for Standard Units preferences.
 * ====================================================================
 *
 * Keeps unit configuration in the same right-panel flow as Font Size,
 * Language, and Color Tint. The existing Storage.agm/globalSetWeightUnit
 * contract remains the single runtime source of truth.
 *
 * NO `import` statements — GAS include-pipeline requirement.
 */

var _t = function _t(key, fallback) {
  if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
    return window.globalT(key) || fallback || key;
  }
  return fallback || key;
}

var UNIT_PRESETS = [
  {
    id: 'g',
    labelKey: 'preferences.units.metric.label',
    label: 'Metric',
    detailKey: 'preferences.units.metric.detail',
    detail: 'Celsius · kilometres · grams',
    summaryKey: 'preferences.units.metric.summary',
    summary: '°C · km · g',
    icon: '🌍'
  },
  {
    id: 'oz',
    labelKey: 'preferences.units.imperial.label',
    label: 'Imperial',
    detailKey: 'preferences.units.imperial.detail',
    detail: 'Fahrenheit · miles · ounces',
    summaryKey: 'preferences.units.imperial.summary',
    summary: '°F · mi · oz',
    icon: '🧭'
  }
];

function _unitLabel(preset) { return _t(preset.labelKey, preset.label); }
function _unitDetail(preset) { return _t(preset.detailKey, preset.detail); }
function _unitSummary(preset) { return _t(preset.summaryKey, preset.summary); }

function _unitsGetCurrent() {
  try {
    if (typeof Storage !== 'undefined' && Storage.agm && typeof Storage.agm.getWeightUnit === 'function') {
      return Storage.agm.getWeightUnit() === 'oz' ? 'oz' : 'g';
    }
  } catch (_) { /* fall through to the legacy preference */ }
  try {
    return localStorage.getItem('pref_unit') === 'oz' ? 'oz' : 'g';
  } catch (_) {
    return 'g';
  }
}

function _unitsApply(unit) {
  var value = unit === 'oz' ? 'oz' : 'g';
  var distSystem = unit === 'oz' ? 'imperial' : 'metric';
  try {
    localStorage.setItem('pref_unit', value);
  } catch (_) { /* storage can be unavailable in private mode */ }
  // PR-TF.23: the single Metric/Imperial toggle also drives the distance/
  // elevation system (km/m vs mi/ft) surfaced by window.Units.
  try {
    localStorage.setItem('pref_dist_unit', distSystem);
  } catch (_) {}
  try {
    if (typeof fetch === 'function') {
      fetch('/api/auth/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferences: { pref_unit: value, pref_dist_unit: distSystem } })
      }).catch(function () {});
    }
  } catch (_) {}
  try {
    if (typeof Storage !== 'undefined' && Storage.agm && typeof Storage.agm.setWeightUnit === 'function') {
      Storage.agm.setWeightUnit(value);
    }
  } catch (_) { /* best effort — the global bridge below may still apply */ }
  if (typeof window.globalSetWeightUnit === 'function') {
    window.globalSetWeightUnit(value);
  }
  // Notify mounted surfaces (map, elevation, saved routes, trip detail).
  try {
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.setSystem === 'function') {
      window.Units.setSystem(distSystem);
    }
  } catch (_) { /* best-effort */ }
}

function _unitsBuildHtml() {
  var current = _unitsGetCurrent();
  var options = UNIT_PRESETS.map(function (preset) {
    var active = preset.id === current;
    return ''
      + '<button type="button" class="units-option" data-unit-option="' + preset.id + '"'
      + ' aria-pressed="' + (active ? 'true' : 'false') + '">'      + '<span class="units-option-icon" aria-hidden="true">' + preset.icon + '</span>'
      +   '<span class="units-option-copy">'
      +     '<span class="units-option-label">' + _unitLabel(preset) + '</span>'
      +     '<span class="units-option-detail">' + _unitDetail(preset) + '</span>'
      +   '</span>'
      +   '<span class="units-option-summary">' + _unitSummary(preset) + '</span>'
      +   (active ? '<span class="units-option-check" aria-hidden="true">✓</span>' : '')
      + '</button>';
  }).join('');
  var currentPreset = UNIT_PRESETS.reduce(function (found, preset) {
    return preset.id === current ? preset : found;
  }, UNIT_PRESETS[0]);

  return ''
    + '<div class="units-panel">'
    +   '<div class="units-intro">' + _t('preferences.units.intro', 'Choose the measurement system used across trip planning, weather, maps, and gear.') + '</div>'
    +   '<div class="units-current" data-units-current aria-live="polite">' + _t('preferences.units.current', 'Current system:') + ' <strong>' + _unitLabel(currentPreset) + '</strong> <span>· ' + _unitSummary(currentPreset) + '</span></div>'
    +   '<div class="units-list" role="group" aria-label="' + _t('preferences.units.listAria', 'Standard Units') + '">' + options + '</div>'
    + '</div>';
}

function unitsPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _unitsBuildHtml();

  slotEl.querySelectorAll('[data-unit-option]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var unit = btn.getAttribute('data-unit-option') === 'oz' ? 'oz' : 'g';
      _unitsApply(unit);

      slotEl.querySelectorAll('[data-unit-option]').forEach(function (option) {
        var active = option.getAttribute('data-unit-option') === unit;
        option.setAttribute('aria-pressed', active ? 'true' : 'false');
        var oldCheck = option.querySelector('.units-option-check');
        if (oldCheck) oldCheck.remove();
        if (active) {
          var check = document.createElement('span');
          check.className = 'units-option-check';
          check.setAttribute('aria-hidden', 'true');
          check.textContent = '✓';
          option.appendChild(check);
        }
      });

      var current = slotEl.querySelector('[data-units-current]');
      var selected = UNIT_PRESETS.reduce(function (found, preset) {
        return preset.id === unit ? preset : found;
      }, UNIT_PRESETS[0]);
      if (current) {
        current.innerHTML = _t('preferences.units.current', 'Current system:') + ' <strong>' + _unitLabel(selected) + '</strong> <span>· ' + _unitSummary(selected) + '</span>';
      }

      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('preferences.units.toast', 'Units set to {name}').replace('{name}', _unitLabel(selected)), 'success');
      }
    });
  });
}

function unitsPanelUnmount() { /* no-op */ }
function unitsPanelRefresh(slotEl) { unitsPanelMount(slotEl); }

var UnitsPanel = {
  mount: unitsPanelMount,
  unmount: unitsPanelUnmount,
  refresh: unitsPanelRefresh,
  getContent: function () { return _unitsBuildHtml(); }
};

if (typeof window !== 'undefined') {
  window.UnitsPanel = UnitsPanel;
}
