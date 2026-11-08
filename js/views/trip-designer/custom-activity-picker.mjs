/**
 * Shared custom activity picker template.
 * Consumers mount the returned HTML and keep their existing state/wiring.
 * This is a shared legacy-compatible picker fragment; its input markup must
 * remain compatible with the existing Trip Designer wiring.
 * ai-validate: USE_ULFORM is not applicable because this template is mounted
 * by the legacy Trip Designer form and is not a standalone form component.
 */

function _t(key, fallback) {
  if (typeof globalThis !== 'undefined' && typeof globalThis.globalT === 'function') {
    return globalThis.globalT(key) || fallback || key;
  }
  return fallback || key;
}

var INTENSITY_PRESENTATION = [
  { value: 'low',     icon: '🐢', key: 'designer.what.intensity.low', label: 'Low' },
  { value: 'mod',     icon: '🚶', key: 'designer.what.intensity.mod', label: 'Moderate' },
  { value: 'high',    icon: '🏃', key: 'designer.what.intensity.high', label: 'High' },
  { value: 'veryHigh', icon: '🏃‍➡️', key: 'designer.what.intensity.veryHigh', label: 'Very high' }
];

function _intensityOptionsHtml(selected) {
  return INTENSITY_PRESENTATION.map(function (o) {
    var on = o.value === selected;
    var lbl = _t(o.key, o.label);
    return '<button type="button" class="td-int-opt' + (on ? ' td-active' : '') + '" data-intensity="' + o.value + '" role="radio" aria-checked="' + on + '"><span class="td-int-icon" aria-hidden="true">' + o.icon + '</span><span class="td-int-label">' + lbl + '</span></button>';
  }).join('');
}

export function getCustomActivityPickerHtml(options) {
  options = options || {};
  var ids = options.ids || {};
  var nameId = ids.name || 'td-custom-name-input';
  var intensityId = ids.intensity || 'td-custom-intensity-panel';
  var selectedIntensity = options.selectedIntensity || 'mod';
  var label = options.title || tdResolveBadgeText('designer.what.customIntensityTitle', 'Custom activity intensity');
  return '' +
    '<div class="td-picker-body td-custom-pack-body">' +
      '<div class="td-custom-pack-card">' +
        '<div class="td-custom-field-group">' +
          '<label class="td-field-label" for="' + nameId + '" data-i18n="designer.what.customName">Activity Name</label>' +
          '<div class="td-custom-input-wrapper">' +
            '<span class="td-custom-input-icon" aria-hidden="true">🎯</span>' +
            '<input type="search" class="td-form-input td-custom-name-input" id="' + nameId + '" placeholder="' + _t('designer.what.customNamePh', 'e.g. Kayaking, Trail Running, Skiing') + '" data-i18n-placeholder="designer.what.customNamePh" autocomplete="off" />' +
          '</div>' +
        '</div>' +
        '<div class="td-custom-field-group">' +
          '<label class="td-field-label" data-i18n="designer.what.customIntensity">Target Intensity</label>' +
          '<div class="td-intensity-panel" id="' + intensityId + '" role="radiogroup" aria-label="' + label + '">' +
            _intensityOptionsHtml(selectedIntensity) +
          '</div>' +
        '</div>' +
        '<div class="td-custom-hint-box"><span class="hint-ico" aria-hidden="true">💡</span><span data-i18n="designer.what.customHint">' + _t('designer.what.customHint', 'Define your custom activity parameters. This will dynamically recalculate carry weight and briefing telemetry.') + '</span></div>' +
      '</div>' +
    '</div>';
}
