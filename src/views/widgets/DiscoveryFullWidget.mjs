/**
 * DiscoveryFullWidget.mjs — Extended Discovery inspector panel.
 * Shows full discovery list of places to explore.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="discovery" id="at-insp-discovery" role="region" aria-labelledby="at-insp-discovery-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDD0D</span>' +
        '<span class="at-insp-panel-title" id="at-insp-discovery-title">Discovery</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-discovery-badge">Explore</span>' +
      '</div>' +
      '<div class="at-insp-discovery-list" id="at-insp-discovery-list"></div>' +
    '</div>';

  function mountDiscoveryFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var places = [
      { name: 'Torres del Paine', region: 'Patagonia, Chile', emoji: '\uD83C\uDFD4\uFE0F', desc: 'Iconic W trek through granite peaks and glacial lakes.' },
      { name: 'GR20', region: 'Corsica, France', emoji: '\u26F0\uFE0F', desc: 'Europe\'s toughest long-distance trail across rugged Corsican mountains.' },
      { name: 'Milford Track', region: 'Fiordland, NZ', emoji: '\uD83C\uDFF4', desc: 'New Zealand\'s finest walk through waterfalls and ancient rainforest.' },
      { name: 'Tour du Mont Blanc', region: 'France/IT/CH', emoji: '\uD83C\uDFD4\uFE0F', desc: 'Classic 170km circuit around Western Europe\'s highest peak.' },
      { name: 'Inca Trail', region: 'Peru', emoji: '\uD83C\uDFFB', desc: 'Ancient path through the Andes to Machu Picchu.' },
      { name: 'Overland Track', region: 'Tasmania, AU', emoji: '\uD83C\uDF32', desc: '65km through Tasmanian wilderness with stunning alpine plateaus.' },
      { name: 'John Muir Trail', region: 'California, US', emoji: '\uD83C\uDF32', desc: '340km along the Sierra Nevada crest through Yosemite to Whitney.' },
      { name: 'Kungsleden', region: 'Sweden', emoji: '\u2744\uFE0F', desc: '440km Arctic trail through Sweden\'s largest mountain region.' },
    ];
    var badgeEl = slotEl.querySelector('[data-bind="at-insp-discovery-badge"]');
    if (badgeEl) badgeEl.textContent = places.length + ' destinations';
    var listEl = slotEl.querySelector('#at-insp-discovery-list');
    if (listEl) {
      var lh = '';
      for (var pi = 0; pi < places.length; pi++) {
        var p = places[pi];
        lh += '<div class="at-insp-discovery-item"><span class="di-icon">' + p.emoji + '</span><div><span class="di-name">' + p.name + '</span><span class="di-region">' + p.region + '</span><span class="di-desc">' + p.desc + '</span></div></div>';
      }
      listEl.innerHTML = lh;
    }
  }

  function unmountDiscoveryFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.DiscoveryFullTemplate = TEMPLATE;
    window.mountDiscoveryFull = mountDiscoveryFull;
    window.unmountDiscoveryFull = unmountDiscoveryFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('DiscoveryFull', { mount: mountDiscoveryFull, unmount: unmountDiscoveryFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountDiscoveryFull, unmountDiscoveryFull };
