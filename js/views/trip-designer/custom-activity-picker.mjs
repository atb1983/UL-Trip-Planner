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

export function getCustomActivityPickerHtml(options) {
  options = options || {};
  var ids = options.ids || {};
  var nameId = ids.name || 'td-custom-name-input';
  var intensityId = ids.intensity || 'td-custom-intensity-panel';
  var label = options.title || tdResolveBadgeText('designer.what.customIntensityTitle', 'Custom activity intensity');
  return '' +
    '<div class="td-picker-body td-custom-pack-body">' +
      '<div class="td-custom-pack-card">' +
        '<div class="td-custom-field-group">' +
          '<label class="td-field-label" for="' + nameId + '" data-i18n="designer.what.customName">Activity Name</label>' +
          '<div class="td-custom-input-wrapper">' +
            '<span class="td-custom-input-icon" aria-hidden="true">🎯</span>' +
            '<input type="search" class="td-form-input td-custom-name-input" id="' + nameId + '" placeholder="e.g. Kayaking, Trail Running, Skiing" autocomplete="off" />' +
          '</div>' +
        '</div>' +
        '<div class="td-custom-field-group">' +
          '<label class="td-field-label" data-i18n="designer.what.customIntensity">Target Intensity</label>' +
          '<div class="td-intensity-panel" id="' + intensityId + '" role="radiogroup" aria-label="' + label + '">' +
            '<button type="button" class="td-int-opt" data-intensity="low" role="radio" aria-checked="false"><span class="td-int-icon" aria-hidden="true">🐢</span><span class="td-int-label">Low</span></button>' +
            '<button type="button" class="td-int-opt td-active" data-intensity="mod" role="radio" aria-checked="true"><span class="td-int-icon" aria-hidden="true">🚶</span><span class="td-int-label">Moderate</span></button>' +
            '<button type="button" class="td-int-opt" data-intensity="high" role="radio" aria-checked="false"><span class="td-int-icon" aria-hidden="true">🏃</span><span class="td-int-label">High</span></button>' +
          '</div>' +
        '</div>' +
        '<div class="td-custom-hint-box"><span class="hint-ico" aria-hidden="true">💡</span><span>Define your custom activity parameters. This will dynamically recalculate carry weight and briefing telemetry.</span></div>' +
      '</div>' +
    '</div>';
}
