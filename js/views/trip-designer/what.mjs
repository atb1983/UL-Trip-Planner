/* what.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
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
    });
  }

  // Wire right panel custom pack drawer save/cancel buttons
  tdWireCustomPackPanel(canvasEl);
};
