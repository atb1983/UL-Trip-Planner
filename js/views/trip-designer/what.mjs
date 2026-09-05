/* what.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
globalThis.tdUpdateActivityOpportunityPreview = function tdUpdateActivityOpportunityPreview(canvasEl, state) {
  if (!canvasEl) return;
  var bannerEl = canvasEl.querySelector('#td-activity-opportunity');
  var badgeEl = canvasEl.querySelector('#td-activity-opp-badge');
  var textEl = canvasEl.querySelector('#td-activity-opp-text');
  if (!bannerEl || !badgeEl || !textEl) return;

  var engine = (typeof TripOpportunityEngine !== 'undefined')
    ? TripOpportunityEngine
    : (typeof window !== 'undefined' ? window.TripOpportunityEngine : null);

  if (!engine || typeof engine.getDesignerOpportunityPreview !== 'function') {
    bannerEl.hidden = true;
    return;
  }

  var s = state || (typeof tdGetState === 'function' ? tdGetState() : null);
  var wx = (typeof window !== 'undefined' && window.__tdLastWeatherData)
    ? window.__tdLastWeatherData
    : (typeof tdResolveDemoWeather === 'function' ? tdResolveDemoWeather() : null);

  var preview = engine.getDesignerOpportunityPreview(s, wx);
  if (!preview) {
    bannerEl.hidden = true;
    return;
  }

  badgeEl.textContent = preview.badge || '';
  textEl.textContent = (preview.icon ? preview.icon + ' ' : '')
    + (preview.windowLabel ? '\uD83D\uDD57 ' + preview.windowLabel + ' — ' : '')
    + (preview.title || '') + (preview.sub ? ' — ' + preview.sub : '');
  if (preview.isTacticalShift) {
    bannerEl.classList.add('tactical');
  } else {
    bannerEl.classList.remove('tactical');
  }
  bannerEl.hidden = false;
};

globalThis.tdWireWhat = function tdWireWhat(canvasEl) {
  const activityOpts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
  for (let i = 0; i < activityOpts.length; i++) {
    activityOpts[i].addEventListener('click', function () {
      for (let j = 0; j < activityOpts.length; j++) {
        activityOpts[j].setAttribute('aria-checked', 'false');
      }
      activityOpts[i].setAttribute('aria-checked', 'true');
      const a = activityOpts[i].getAttribute('data-activity');
      const state = tdGetState();
      const intensity = a === 'custom'
        ? (state.customIntensity || 'mod')
        : tdIntensityFor(a);
      state.activity = a;
      state.intensity = intensity;
      if (a === 'custom') {
        tdOpenCustomPackPanel(canvasEl);
      }
      tdRefreshCompletion(canvasEl, state);
      tdScheduleInspectorRefresh(canvasEl);
      tdUpdateActivityOpportunityPreview(canvasEl, state);
    });
  }

  // Wire right panel custom pack drawer save/cancel buttons
  tdWireCustomPackPanel(canvasEl);

  tdUpdateActivityOpportunityPreview(canvasEl, tdGetState());

  if (typeof window !== 'undefined') {
    var onWeatherUpdate = function () {
      tdUpdateActivityOpportunityPreview(canvasEl, tdGetState());
    };
    window.addEventListener('td:weather-updated', onWeatherUpdate);
    window.addEventListener('weather:updated', onWeatherUpdate);
  }
};

