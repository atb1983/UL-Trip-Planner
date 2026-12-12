/**
 * NearbyTrailsFullWidget.mjs — the right-panel "Nearby POIs" view.
 * ===============================================================
 *
 * The FULL counterpart of `NearbyTrailsWidget` (the card). The card is a
 * summary: four fuelling tiles and a short list. This panel is the roomy
 * version — the same fuelling summary, EVERY nearby place ordered by distance
 * from the user's base, a type filter, and one door into the full read-only
 * map with everything framed.
 *
 * ONE DATA PATH, like every other Full widget: the card exposes the seams
 * (`window.nearbyTrailsPanelData`, `nearbyTrailsFuelHtml`,
 * `nearbyTrailsPoiListHtml`) and this panel only renders them. It must never
 * grow a second "what is nearby" model — the numbers and ordering here and on
 * the card have to be the same ones.
 *
 * The fuelling summary is ALWAYS here (user request 2026-11-26: "it will be
 * shown always regardless of if the trip is on trial or not"): before a plan
 * exists the card's own empty state stands in, so the section never disappears
 * and the reader always knows where the figures will appear.
 *
 * Mount: window.mountNearbyTrailsFull(slotEl, props) — registered as the
 * `NearbyTrailsFull` WidgetRegistry variant, which is what the card's ⛶
 * (`globalOpenWidgetFullPanel('NearbyTrails')`) resolves, and which is why the
 * expand button appears in its header at all.
 *
 * NO `import` — the include-pipeline contract the sibling Full widgets share.
 */

'use strict';

var NTF_CSS = ''
  + '.ntf{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);display:flex;flex-direction:column;gap:14px;padding:12px 14px 0;}'
  + '.ntf-data-status{display:none;}'
  + '.ntf-pois{display:flex;flex-direction:column;gap:8px;}'
  + '.ntf-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;}'
  + '.ntf-title{font-size:10px;font-weight:850;letter-spacing:.6px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
  + '.ntf-count{font-family:var(--font-display,Sora,sans-serif);font-size:13px;font-weight:850;color:var(--text-primary,#f8fafc);}'
  + '.ntf-filters{display:flex;flex-wrap:wrap;gap:6px;}' 
  + '.ntf-pill{display:inline-flex;align-items:center;gap:5px;min-height:34px;padding:4px 11px;margin:0;border:1px solid var(--border-subtle,rgba(255,255,255,0.12));border-radius:999px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font:inherit;font-size:11px;font-weight:750;cursor:pointer;}'
  + '.ntf-pill:hover{background:rgba(255,255,255,0.07);color:var(--text-primary,#f8fafc);}'
  + '.ntf-pill:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
  + '.ntf-pill.is-active{background:color-mix(in srgb,var(--accent,#06b6d4) 18%,transparent);border-color:color-mix(in srgb,var(--accent,#06b6d4) 45%,transparent);color:var(--text-primary,#f8fafc);}'
  // Per-pill count badge (user request): how many places that filter holds,
  // before the reader presses it.
  + '.ntf-pill-count{min-width:16px;padding:0 4px;border-radius:999px;background:rgba(255,255,255,0.10);color:var(--text-secondary,#94a3b8);font-family:var(--font-display,Sora,sans-serif);font-size:10px;font-weight:850;line-height:16px;text-align:center;font-variant-numeric:tabular-nums;}'
  + '.ntf-pill.is-active .ntf-pill-count{background:color-mix(in srgb,var(--accent,#06b6d4) 30%,transparent);color:var(--text-primary,#f8fafc);}'
  + '.ntf-map{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:44px;margin:10px 0 8px;padding:8px 12px;border-radius:12px;border:1px solid color-mix(in srgb,var(--accent,#06b6d4) 32%,transparent);background:color-mix(in srgb,var(--accent,#06b6d4) 10%,transparent);color:var(--text-primary,#f8fafc);font:inherit;font-size:12px;font-weight:800;cursor:pointer;position:sticky;bottom:0;z-index:1;backdrop-filter:blur(6px);}'
  + '.ntf-map:hover{background:color-mix(in srgb,var(--accent,#06b6d4) 16%,transparent);}'
  + '.ntf-pill-ico{display:inline-flex;align-items:center;justify-content:center;line-height:0;}'
  + '.ntf-pill[style*="--ntf-tint"].is-active{background:color-mix(in srgb,var(--ntf-tint) 16%, transparent);border-color:color-mix(in srgb,var(--ntf-tint) 42%, transparent);color:var(--text-primary,#f8fafc);}'
  + '.ntf-map:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
  + '.ntf-map[hidden]{display:none;}'
  + '.ntf-empty{padding:12px;border-radius:10px;border:1px dashed var(--border-subtle,rgba(255,255,255,0.12));color:var(--text-secondary,#94a3b8);font-size:12px;line-height:1.4;}'
  + '@media (prefers-reduced-motion:reduce){.ntf-pill,.ntf-map{transition:none;}}';

function _ntfT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* pre-boot / tests — keep fallback */ }
  return fallback;
}

function _ntfEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _ntfData(props) {
  try {
    if (typeof window !== 'undefined' && typeof window.nearbyTrailsPanelData === 'function') {
      var d = window.nearbyTrailsPanelData(props || {});
      if (d && Array.isArray(d.pois)) return d;
    }
  } catch (_) { /* fall through to the empty shape */ }
  return { base: null, pois: [] };
}

function _ntfFilter(pois, type) {
  if (!type) return pois.slice();
  return pois.filter(function (p) { return p && p.catId === type; });
}

/**
 * The panel's markup for one filter selection. Pure, so the ordering, the
 * counts and the filter pills are testable without a DOM.
 */
function nearbyTrailsFullHtml(props, type) {
  var data = _ntfData(props);
  var active = String(type || '');
  var visible = _ntfFilter(data.pois, active);
  // Types actually present, in the order the places first appear (which is the
  // distance order), so the pill row never offers a filter that empties it.
  // Each type carries its own COUNT so a pill states how many places it holds
  // before the reader presses it (user request) — counted from the full list,
  // never from the filtered one.
  var types = [];
  for (var i = 0; i < data.pois.length; i++) {
    var p = data.pois[i];
    if (!p || !p.catId) continue;
    var seen = null;
    for (var j = 0; j < types.length; j++) {
      if (types[j].id === p.catId) { seen = types[j]; break; }
    }
    if (seen) seen.count += 1;
    else types.push({ id: p.catId, icon: p.catIcon, label: p.catLabel, count: 1 });
  }
  var fuel = '';
  try {
    if (typeof window !== 'undefined' && typeof window.nearbyTrailsFuelHtml === 'function') {
      fuel = window.nearbyTrailsFuelHtml(props || {}) || '';
    }
  } catch (_) { fuel = ''; }
  var listHtml = '';
  try {
    if (typeof window !== 'undefined' && typeof window.nearbyTrailsPoiListHtml === 'function') {
      listHtml = window.nearbyTrailsPoiListHtml(props || {}, active) || '';
    }
  } catch (_) { listHtml = ''; }

  var pills = '<button type="button" class="ntf-pill' + (active ? '' : ' is-active')
    + '" data-ntf-filter="" aria-pressed="' + (active ? 'false' : 'true') + '">'
    + _ntfEsc(_ntfT('widget.nearbyTrails.filterAll', 'All'))
    + '<span class="ntf-pill-count">' + data.pois.length + '</span></button>';
  for (var t = 0; t < types.length; t++) {
    var ty = types[t];
    var on = active === ty.id;
    var _iconSvg = '';
    var _tint = '';
    try {
      var _RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      var _tyId = String(ty.id || '');
      if (_RH && typeof _RH.pointTypeSvgHtml === 'function') _iconSvg = _RH.pointTypeSvgHtml(_tyId, 14) || '';
      else if (_RH && typeof _RH.placeIcon === 'function') _iconSvg = _RH.placeIcon(_tyId, 14) || '';
      if (_RH && typeof _RH.pointTypeTint === 'function') _tint = _RH.pointTypeTint(_tyId) || '';
      else if (_RH && typeof _RH.placeTint === 'function') _tint = _RH.placeTint(_tyId) || '';
    } catch (_) {}
    var _iconInner = _iconSvg || (ty.icon ? _ntfEsc(ty.icon) : '');
    pills += '<button type="button" class="ntf-pill' + (on ? ' is-active' : '')
      + '" data-ntf-filter="' + _ntfEsc(ty.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '"'
      + (_tint ? ' style="--ntf-tint:' + _ntfEsc(_tint) + '"' : '') + '>'
      + (_iconInner ? '<span aria-hidden="true" class="ntf-pill-ico"' + (_tint ? ' style="color:' + _ntfEsc(_tint) + '"' : '') + '>' + _iconInner + '</span> ' : '')
      + _ntfEsc(ty.label || ty.id)
      + '<span class="ntf-pill-count">' + ty.count + '</span></button>';
  }

  var empty = !data.pois.length
    ? '<div class="ntf-empty" role="status">'
      + _ntfEsc(_ntfT('widget.nearbyTrails.emptyPreTrip', 'No points of interest tagged yet. Before you leave, tag water, shelter and camp on the route map.'))
      + '</div>'
    : '';

  return '<div class="ntf" data-panel-name="NearbyTrails">'
    + '<style>' + NTF_CSS + '</style>'
    + '<div class="ntf-fuel">' + fuel + '</div>'
    + (empty || (
      '<div class="ntf-pois">'
      + '<div class="ntf-head"><span class="ntf-title">'
      + _ntfEsc(_ntfT('widget.nearbyTrails.nearbyPois', 'Nearby POIs'))
      + '</span><span class="ntf-count">' + visible.length + '</span></div>'
      + '<div class="ntf-filters" role="group" aria-label="'
      + _ntfEsc(_ntfT('widget.nearbyTrails.filterAria', 'Filter points of interest by type')) + '">'
      + pills + '</div>'
      + listHtml
      + '<button type="button" class="ntf-map" data-ntf-map="1">'
      + '<span aria-hidden="true">🧭</span> '
      + _ntfEsc(_ntfT('widget.nearbyTrails.showAllOnMap', 'Show all on the map'))
      + '</button>'
      + '</div>'
    ))
    + '</div>';
}

/**
 * Open EVERY filtered place on the app's read-only map, framed with the base.
 * The places ride `focusPois` (the panel already lists them from the POI
 * source) and the base is the only stop, so nothing is duplicated. Returns true
 * when a map was opened.
 */
function nearbyTrailsFullOpenMap(props, type) {
  var data = _ntfData(props);
  var visible = _ntfFilter(data.pois, String(type || ''));
  if (!visible.length) return false;
  var focus = [];
  for (var fi = 0; fi < visible.length; fi++) {
    focus.push({ lat: visible[fi].lat, lon: visible[fi].lon, name: visible[fi].name, pointType: visible[fi].catId });
  }
  // SAME view as the rail's Map tab (user request): that tab opens the trip's
  // route on the read-only full MapPanel through `globalOpenActiveTripMap`,
  // which owns the route seeding and the view-only decision. Use it whenever a
  // deployed route exists, and hand it the panel's places — this button is
  // "Ver todos EN EL MAPA", so the canonical map must open with the route AND
  // the POIs that were just listed, not a route-only view (user request
  // 2026-11-27). The POI-framed mount below stays the fallback for a boot with
  // no active trip (preview/export harness).
  try {
    if (typeof window !== 'undefined' && typeof window.globalOpenActiveTripMap === 'function') {
      var r = (typeof window.globalGetActiveTripRoute === 'function') ? window.globalGetActiveTripRoute() : null;
      var hasRoute = !!(r && ((Array.isArray(r.waypoints) && r.waypoints.length) || r.routeId));
      if (hasRoute) {
        window.globalOpenActiveTripMap({ focusPois: focus });
        return true;
      }
    }
  } catch (_) { /* fall through to the framed mount */ }
  var base = data.base;
  var wps = [];
  if (base && typeof base.lat === 'number' && typeof base.lon === 'number') {
    wps.push({ lat: base.lat, lon: base.lon, type: 'origin', name: String(base.name || '') });
  }
  return _ntfOpenMap({
    readOnly: true,
    waypoints: wps,
    focusPois: focus,
    lat: visible[0].lat, lon: visible[0].lon, name: String(visible[0].name || '')
  });
}

/**
 * Mount the read-only map as the FULL modal (user request), with the condensed
 * right-panel card as the early-boot fallback — the same pair the card's POI
 * rows use, so both surfaces open one view. Returns true when a map opened.
 */
function _ntfOpenMap(mapProps) {
  try {
    if (typeof window !== 'undefined' && window.globalRightInspector
        && typeof window.globalRightInspector.mountPanel === 'function') {
      if (window.globalRightInspector.mountPanel('map', mapProps, { push: true, fullscreen: true }) !== false) return true;
    }
  } catch (_) { /* fall through to the condensed panel */ }
  try {
    if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      if (window.globalShowPanel('map', mapProps)) return true;
    }
  } catch (_) { /* no map */ }
  return false;
}

function mountNearbyTrailsFull(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  // ONE selection per mount: reopening the panel starts on "All" instead of
  // inheriting a filter the reader forgot about.
  var activeType = '';
  function paint() {
    slotEl.innerHTML = nearbyTrailsFullHtml(props, activeType);
  }
  paint();
  if (typeof slotEl.addEventListener !== 'function') return;
  slotEl.addEventListener('click', function (ev) {
    var t = ev && ev.target;
    var pill = (t && typeof t.closest === 'function') ? t.closest('[data-ntf-filter]') : null;
    if (pill) {
      activeType = String(pill.getAttribute('data-ntf-filter') || '');
      paint();
      return;
    }
    if (t && typeof t.closest === 'function' && t.closest('[data-ntf-map]')) {
      nearbyTrailsFullOpenMap(props, activeType);
    }
  });
  // The rows the shared renderer emits are real controls; Enter/Space must work
  // here too, and they open the map on that ONE place.
  slotEl.addEventListener('keydown', function (ev) {
    if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    var row = (ev.target && typeof ev.target.closest === 'function')
      ? ev.target.closest('[data-wr-poi-lat]') : null;
    if (!row) return;
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    var lat = Number(row.getAttribute('data-wr-poi-lat'));
    var lon = Number(row.getAttribute('data-wr-poi-lon'));
    if (!isFinite(lat) || !isFinite(lon)) return;
    var data = _ntfData(props);
    var wps = [];
    if (data.base && typeof data.base.lat === 'number') {
      wps.push({ lat: data.base.lat, lon: data.base.lon, type: 'origin', name: String(data.base.name || '') });
    }
    _ntfOpenMap({
      readOnly: true,
      waypoints: wps,
      focusPois: [{ lat: lat, lon: lon, name: String(row.getAttribute('data-wr-poi-name') || '') }],
      lat: lat, lon: lon, name: String(row.getAttribute('data-wr-poi-name') || '')
    });
  });
}

function unmountNearbyTrailsFull(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  // NO `window.mountNearbyTrailsFull` bridge: the WidgetRegistry entry below IS
  // the documented seam `globalOpenWidgetFullPanel` resolves (step 2), and the
  // window-namespace gate only grandfathers the legacy `mount<Name>Full`
  // assignments in files that predate it.
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('NearbyTrailsFull', {
      mount: mountNearbyTrailsFull,
      unmount: unmountNearbyTrailsFull
    });
  }
  if (window.WidgetRegistry && typeof window.WidgetRegistry.registerMeta === 'function') {
    window.WidgetRegistry.registerMeta('NearbyTrailsFull', {
      label: 'Nearby Trails POIs', icon: '🧭', accent: '#34d399',
      category: 'activity', type: 'grid',
      desc: 'Full nearby views — every place by distance, a type filter and the whole set on the map.',
      // The same widget as the card, so the same owner: In-App Map (the card's
      // canonical meta in WidgetCatalogue.mjs). A different pluginId here would
      // gate the panel by a plugin other than the card that opens it.
      pluginId: 'map', tier: 'pro'
    });
  }
}

export {
  nearbyTrailsFullHtml,
  nearbyTrailsFullOpenMap,
  mountNearbyTrailsFull,
  unmountNearbyTrailsFull
};
