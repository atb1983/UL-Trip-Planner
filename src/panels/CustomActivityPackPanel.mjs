/** Shared custom activity pack inspector panel. */
import { getCustomActivityPickerHtml } from '../../js/views/trip-designer/custom-activity-picker.mjs';

var CustomActivityPackPanel = {
  mount: function (slotEl) {
    if (!slotEl) return;
    slotEl.innerHTML = getCustomActivityPickerHtml({
      ids: { name: 'actpack-name', intensity: 'actpack-intensity' },
      title: 'Activity customisation intensity'
    });
  },
  refresh: function (slotEl) { this.mount(slotEl); },
  unmount: function () {}
};

if (typeof window !== 'undefined') { window['CustomActivityPackPanel'] = CustomActivityPackPanel; }

export { CustomActivityPackPanel };
