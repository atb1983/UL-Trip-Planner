/**
 * FavouritesPanel — inspector-slot adapter for Favourites.
 * ========================================================
 *
 * Renders saved places into the inspector slot (`#shell-inspector`, 420px).
 * Design aligned to `proposal/dashboard_mockup.html` Favourites rail-sheet.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

var FAVOURITES_PANEL_ID = 'favourites';
var _favUnsubscribe = null;

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _favEscAttr(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;');
}

function _readPlaces() {
  if (typeof window === 'undefined') return [];
  try {
    var store = window.appDataStore;
    if (store && typeof store.getFavourites === 'function') {
      return store.getFavourites();
    }
  } catch (_) { /* fall through */ }
  return [];
}

function _thumbForPlace(p) {
  if (p.icon) return String(p.icon).slice(0, 2);
  if (Array.isArray(p.tags) && p.tags[0]) return '🏷️';
  return '📍';
}

function _imgForPlace(p) {
  if (p && p.image) return String(p.image);
  return '';
}

function _excerptForPlace(p) {
  if (p && p.excerpt) return String(p.excerpt);
  return '';
}

function _wikiForPlace(p) {
  if (p && p.wiki) return String(p.wiki);
  return '';
}

function _notesForPlace(p) {
  if (p && p.notes) return String(p.notes);
  return '';
}

function _tagsForPlace(p) {
  if (!p || !Array.isArray(p.tags)) return [];
  var out = [];
  for (var i = 0; i < Math.min(p.tags.length, 3); i++) {
    var t = p.tags[i];
    if (t != null && String(t).trim()) out.push(_esc(String(t)));
  }
  return out;
}

function _renderDrawerTagChips(el, tags) {
  if (!el) return;
  var html = '';
  var list = Array.isArray(tags) ? tags : [];
  for (var i = 0; i < list.length; i++) {
    var t = list[i];
    if (t != null && String(t).trim()) html += '<span class="fav-d-tag">' + _esc(String(t).trim()) + '</span>';
  }
  el.innerHTML = html;
}

function _locString(loc, lat, lon) {
  if (loc) return loc;
  if (lat != null && lon != null) {
    return Number(lat).toFixed(3) + '°, ' + Number(lon).toFixed(3) + '°';
  }
  return '';
}

function _homeLocation() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var coordRaw = window.localStorage.getItem('user_location_coords');
    var nameRaw = window.localStorage.getItem('user_location_name');
    if (coordRaw) {
      var coord = JSON.parse(coordRaw);
      if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
        return { lat: coord.lat, lon: coord.lon, name: nameRaw || '' };
      }
    }
    if (nameRaw) return { lat: null, lon: null, name: nameRaw };
  } catch (_) { /* fall through */ }
  return null;
}

function _haversineKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
  var R = 6371;
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLon = (lon2 - lon1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function _buildCardHtml(p, index, state) {
  var name = (p && (p.name || p.locationName || p.city)) || 'Location';
  var region = (p && p.region) || '';
  var country = (p && p.country) || '';
  var loc = [region, country].filter(Boolean).join(', ');
  var lat = (p && typeof p.lat === 'number') ? p.lat : null;
  var lon = (p && typeof p.lon === 'number') ? p.lon : null;
  var thumb = _esc(_thumbForPlace(p));
  var img = _imgForPlace(p);
  var tags = _tagsForPlace(p);
  var wiki = _wikiForPlace(p);
  var excerpt = _excerptForPlace(p);
  var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : ('fav-' + index);
  var selected = state && state.selectedId === cardId;
  var editing = state && state.editingId === cardId;

  var home = _homeLocation();
  var dist = home && lat != null && lon != null ? _haversineKm(home.lat, home.lon, lat, lon) : null;

  var allTags = (p && Array.isArray(p.tags)) ? p.tags.filter(function (t) { return t != null && String(t).trim(); }).map(String) : [];
  var searchText = [name, loc, region, country].concat(allTags).join(' ').toLowerCase();

  var dataAttrs = ' data-fav-card="' + _favEscAttr(cardId) + '"'
    + ' data-name="' + _favEscAttr(name) + '"'
    + ' data-lat="' + (lat != null ? lat : '') + '"'
    + ' data-lon="' + (lon != null ? lon : '') + '"'
    + ' data-fav-index="' + index + '"'
    + ' data-fav-dist="' + (dist != null ? dist : '') + '"'
    + ' data-fav-search="' + _favEscAttr(searchText) + '"';

  var cls = 'fav-card' + (selected ? ' selected' : '') + (editing ? ' editing' : '');

  var html = '<div class="' + cls + '"'
    + dataAttrs
    + ' role="button" tabindex="0" aria-label="' + _favEscAttr(name) + '">';

  if (img) {
    html += '<div class="fav-card-img">'
      + '<img src="' + _favEscAttr(img) + '" alt="' + _favEscAttr(name) + '" loading="lazy" onerror="this.parentNode.innerHTML=\'<span class=&quot;fav-emoji-fallback&quot;>' + thumb + '</span>\'">'
      + '</div>';
  } else {
    html += '<div class="fav-card-img">'
      + '<span class="fav-emoji-fallback">' + thumb + '</span>'
      + '</div>';
  }

  html += '<div class="fav-card-body">';
  html += '<div class="fav-card-header">';
  html += '<div class="fav-card-name">' + _esc(name) + '</div>';
  html += '<div class="fav-card-actions">'
    + '<button type="button" class="fav-action-btn" data-fav-edit="' + _favEscAttr(cardId) + '" aria-label="Edit">✏️</button>'
    + '<button type="button" class="fav-action-btn danger" data-fav-delete="' + _favEscAttr(cardId) + '" aria-label="Delete">🗑️</button>'
    + '</div>';
  html += '</div>';

  html += '<div class="fav-card-loc">📍 ' + _esc(_locString(loc, lat, lon)) + '</div>';

  html += '<div class="fav-card-meta">';
  if (dist != null) {
    html += '<span class="fav-dist">' + dist + ' km</span>';
  }
  if (wiki) {
    html += '<a href="' + _favEscAttr(wiki) + '" target="_blank" rel="noopener" class="fav-wiki-link">🌐 Wikipedia</a>';
  }
  html += '</div>';

  if (tags.length) {
    html += '<div class="fav-card-tags">';
    for (var j = 0; j < tags.length; j++) {
      html += '<span class="chip">' + tags[j] + '</span>';
    }
    html += '</div>';
  }

  if (excerpt) {
    html += '<div class="fav-wiki-excerpt"><strong>Wikipedia:</strong> ' + _esc(excerpt) + '</div>';
  }
  html += '</div>';
  html += '</div>';
  return html;
}

function _buildQuickCardHtml(p, index) {
  var name = (p && (p.name || p.locationName || p.city)) || 'Location';
  var region = (p && p.region) || '';
  var country = (p && p.country) || '';
  var loc = [region, country].filter(Boolean).join(', ');
  var lat = (p && typeof p.lat === 'number') ? p.lat : null;
  var lon = (p && typeof p.lon === 'number') ? p.lon : null;
  var thumb = _esc(_thumbForPlace(p));
  var tags = _tagsForPlace(p);
  var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : ('fav-q-' + index);

  var home = _homeLocation();
  var dist = home && lat != null && lon != null ? _haversineKm(home.lat, home.lon, lat, lon) : null;

  var html = '<div class="fav-quick-card" data-fav-card="' + _favEscAttr(cardId) + '"'
    + ' data-name="' + _favEscAttr(name) + '"'
    + ' data-lat="' + (lat != null ? lat : '') + '"'
    + ' data-lon="' + (lon != null ? lon : '') + '"'
    + ' data-fav-index="' + index + '"'
    + ' role="button" tabindex="0" aria-label="' + _favEscAttr(name) + '">'
    + '<div class="fav-quick-thumb">' + thumb + '</div>'
    + '<div class="fav-quick-body">'
    + '<div class="fav-quick-name">' + _esc(name) + '</div>'
    + '<div class="fav-quick-loc">📍 ' + _esc(loc)
    + (dist != null ? ' · <span class="fav-dist">' + dist + ' km</span>' : '')
    + '</div>';
  if (tags.length) {
    html += '<div class="fav-quick-tags">';
    for (var j = 0; j < tags.length; j++) {
      html += '<span class="chip" style="font-size:9px">' + tags[j] + '</span>';
    }
    html += '</div>';
  }
  html += '</div></div>';
  return html;
}

function _buildCondensedView(places) {
  var count = places.length;
  var html = '<div class="sheet-condensed" style="display:flex;flex-direction:column;height:100%">';

  if (count > 0) {
    var maxQuick = Math.min(count, 4);
    html += '<div class="mini-section" style="flex:1;overflow-y:auto;padding:4px 12px 0">'
      + '<div class="mini-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding:0 2px">'
      + '<span style="font-size:10px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;color:#64748b">Recently saved</span>'
      + '<button type="button" class="lnk" data-sheet-fullscreen="true" style="background:transparent;border:none;color:#06b6d4;font-size:10px;font-weight:700;cursor:pointer;font-family:inherit;padding:0">All ' + count + ' →</button>'
      + '</div>'
      + '<div class="fav-quick-grid">';
    for (var k = 0; k < maxQuick; k++) {
      html += _buildQuickCardHtml(places[k], k);
    }
    html += '</div></div>';
  } else {
    html += '<div class="sheet-empty-state" style="text-align:center;padding:28px 20px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:160px;flex:1">'
      + '<span aria-hidden="true" style="font-size:36px;opacity:.55;display:block">⭐</span>'
      + '<h3 style="font-family:Outfit,sans-serif;font-weight:800;font-size:14px;margin:0;color:#f8fafc">No favourites saved</h3>'
      + '<p style="font-size:11px;color:#94a3b8;margin:0;max-width:280px;line-height:1.5">Save locations from the map or trip planner to build your favourites list.</p>'
      + '<button type="button" class="sheet-empty-state-btn fav-add-drawer-btn" style="display:inline-flex;align-items:center;gap:6px;margin-top:4px;background:linear-gradient(135deg,#10b981 0%,#059669 100%);color:#fff;border:none;border-radius:10px;padding:9px 12px;font-family:inherit;font-weight:800;font-size:10.5px;cursor:pointer;box-shadow:0 4px 14px rgba(16,185,129,.4);transition:all .15s ease"><span aria-hidden="true" style="font-size:12px;line-height:1">➕</span> Add your first favourite</button>'
      + '</div>';
  }

  html += '</div>';
  return html;
}

function _buildDrawerHtml() {
  var home = _homeLocation();
  var homeHtml = '';
  if (home) {
    var homeLabel = home.name || 'Home base';
    var homeCoords = (typeof home.lat === 'number' ? home.lat.toFixed(2) + ', ' : '') + (typeof home.lon === 'number' ? home.lon.toFixed(2) : '');
    homeHtml = '<div class="fav-home-banner">'
      + '<span class="fav-home-ico">📍</span>'
      + '<div class="fav-home-body">'
      + '<div class="fav-home-title">Home base</div>'
      + '<div class="fav-home-sub">' + _esc(homeLabel) + (homeCoords ? ' · ' + _esc(homeCoords) : '') + '</div>'
      + '</div>'
      + '<button type="button" class="btn btn-secondary" data-fav-edit-home>Edit</button>'
      + '</div>';
  }

  return '<div class="fav-drawer" id="fav-drawer" aria-hidden="true">'
    + '<div class="fav-drawer-panel" role="dialog" aria-label="Favourite detail">'
    + '<div class="fav-drawer-head">'
    + '<button type="button" class="fav-drawer-back" data-fav-drawer-close aria-label="Back">‹</button>'
    + '<div class="fav-drawer-title" id="fav-drawer-title">Edit Favourite</div>'
    + '<button type="button" class="fav-drawer-x" data-fav-drawer-close aria-label="Close">✕</button>'
    + '</div>'
    + '<div class="fav-drawer-body">'
    + '<div class="fav-d-hero">'
    + '<div class="fav-d-hero-ico" id="fav-d-ico">⭐</div>'
    + '<div>'
    + '<div class="fav-d-hero-name" id="fav-d-name">Select a favourite</div>'
    + '<div class="fav-d-hero-loc" id="fav-d-loc"></div>'
    + '</div></div>'
    + homeHtml
    + '<div class="fav-d-block">'
    + '<div class="fav-d-block-h">Details</div>'
    + '<div class="fav-d-fields">'
    + '<div class="fav-d-field"><span class="k">Name</span><input class="fav-d-input" id="fav-d-input-name" value=""></div>'
    + '<div class="fav-d-field"><span class="k">Region</span><input class="fav-d-input" id="fav-d-input-region" value=""></div>'
    + '<div class="fav-d-field"><span class="k">Latitude</span><input class="fav-d-input" id="fav-d-input-lat" value=""></div>'
    + '<div class="fav-d-field"><span class="k">Longitude</span><input class="fav-d-input" id="fav-d-input-lon" value=""></div>'
    + '</div></div>'
    + '<div class="fav-d-block">'
    + '<div class="fav-d-block-h">Tags</div>'
    + '<div class="fav-d-tags" id="fav-d-tags"></div>'
    + '<input class="fav-d-input" id="fav-d-input-tags" value="" placeholder="Tags (comma separated)">'
    + '</div>'
    + '<div class="fav-d-block">'
    + '<div class="fav-d-block-h">Wikipedia</div>'
    + '<input class="fav-d-input" id="fav-d-input-wiki" value="" placeholder="https://en.wikipedia.org/wiki/...">'
    + '</div>'
    + '<div class="fav-d-block">'
    + '<div class="fav-d-block-h">Notes</div>'
    + '<textarea class="fav-d-input fav-d-notes-input" id="fav-d-input-notes" rows="3" placeholder="Add notes…"></textarea>'
    + '</div>'
    + '</div>'
    + '<div class="fav-drawer-foot">'
    + '<button type="button" class="btn danger" id="fav-d-delete">🗑 Delete</button>'
    + '<div style="flex:1"></div>'
    + '<button type="button" class="btn" data-fav-drawer-close>Cancel</button>'
    + '<button type="button" class="btn primary" data-fav-save>💾 Save</button>'
    + '</div>'
    + '</div></div>';
}

function _favouritesPanelBuildBodyHtml(props) {
  // CSS mirrored 1:1 from proposal/dashboard_mockup.html Favourites section.
  var html = '<style>'
    + '.mini-section{margin-bottom:18px}'
    + '.mini-h{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding:0 2px}'
    + '.mini-h span:first-child{font-size:10px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;color:#64748b}'
    + '.mini-h .lnk{background:transparent;border:none;color:var(--accent,#06b6d4);font-size:10px;font-weight:700;cursor:pointer;font-family:inherit;padding:0}'
    + '.mini-h .lnk:hover{color:#67e8f9}'
    + '.fav-toolbar{display:flex;gap:10px;align-items:center;margin-bottom:16px;flex-wrap:wrap;padding:0 12px 4px}'
    + '.fav-toolbar .fav-search{flex:1;min-width:200px}'
    + '.fav-search{background:rgba(0,0,0,.30);border:1px solid rgba(255,255,255,.10);border-radius:10px;padding:9px 14px;color:var(--text-primary);font-family:inherit;font-size:12px;outline:none}'
    + '.fav-sort{background:rgba(0,0,0,.30);border:1px solid rgba(255,255,255,.10);border-radius:10px;padding:9px 12px;color:var(--text-primary);font-family:inherit;font-size:11px;font-weight:700;outline:none;cursor:pointer}'
    + '.fav-sort option{background:var(--bg-mid);color:var(--text-primary)}'
    + '.fav-card-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;padding:0 12px 4px;overflow-y:auto;flex:1;min-height:0}'
    + '@media (max-width:900px){.fav-card-grid{grid-template-columns:1fr}}'
    + '.fav-card{background:rgba(255,255,255,.03);border:1px solid var(--border);border-radius:14px;overflow:hidden;transition:all .2s ease;display:flex;flex-direction:column;cursor:pointer}'
    + '.fav-card:hover{border-color:rgba(255,255,255,.15);background:rgba(255,255,255,.05);transform:translateY(-2px);box-shadow:0 8px 24px rgba(0,0,0,.25)}'
    + '.fav-card:focus-visible{outline:2px solid var(--accent);outline-offset:2px}'
    + '.fav-card.selected{border-color:rgba(6,182,212,.35);background:rgba(6,182,212,.04)}'
    + '.fav-card.editing{border-color:rgba(6,182,212,.35);box-shadow:0 0 0 3px rgba(6,182,212,.08)}'
    + '.fav-card-img{width:100%;height:100px;background:rgba(255,255,255,.04);display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative}'
    + '.fav-card-img img{width:100%;height:100%;object-fit:cover}'
    + '.fav-emoji-fallback{font-size:38px;line-height:1}'
    + '.fav-card-body{padding:12px;flex:1;display:flex;flex-direction:column;gap:4px}'
    + '.fav-card-header{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}'
    + '.fav-card-name{font-family:\'Outfit\';font-weight:800;font-size:13px;color:var(--text-primary);line-height:1.2}'
    + '.fav-card-loc{font-size:10.5px;color:var(--text-secondary);line-height:1.4}'
    + '.fav-card-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px}'
    + '.fav-dist{display:inline-flex;align-items:center;gap:3px;font-size:9.5px;font-weight:800;color:var(--accent);background:rgba(6,182,212,.10);border:1px solid rgba(6,182,212,.22);border-radius:5px;padding:2px 7px}'
    + '.fav-wiki-link{font-size:9.5px;font-weight:700;color:var(--text-secondary);text-decoration:none}'
    + '.fav-wiki-link:hover{color:var(--text-primary)}'
    + '.fav-card-tags{display:flex;gap:4px;flex-wrap:wrap;margin-top:2px}'
    + '.fav-wiki-excerpt{font-size:10px;color:var(--text-secondary);line-height:1.5;margin-top:4px;padding-top:6px;border-top:1px dashed rgba(255,255,255,.06);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}'
    + '.fav-wiki-excerpt strong{color:var(--text-primary);font-weight:700}'
    + '.chip{display:inline-flex;align-items:center;gap:5px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);padding:3px 8px;border-radius:20px;font-size:9px;font-weight:700;color:#cbd5e1;line-height:1}'
    + '.fav-card-actions{display:flex;gap:4px;flex-shrink:0;opacity:.35;transition:opacity .15s}'
    + '.fav-card:hover .fav-card-actions{opacity:1}'
    + '.fav-action-btn{width:28px;height:28px;border-radius:6px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);color:var(--text-secondary,#94a3b8);cursor:pointer;font-size:12px;display:inline-flex;align-items:center;justify-content:center}'
    + '.fav-action-btn:hover{color:var(--text-primary);border-color:rgba(255,255,255,.18);background:rgba(255,255,255,.10)}'
    + '.fav-action-btn.danger:hover{color:#f87171;border-color:rgba(239,68,68,.35);background:rgba(239,68,68,.10)}'
    + '.ph{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 12px 10px}'
    + '.ph-title{font-family:\'Outfit\';font-weight:800;font-size:13px;color:var(--text-primary);display:flex;align-items:center;gap:4px}'
    + '.ph-sub{font-size:10px;font-weight:700;color:#94a3b8}'
    + '.sheet-empty-state-btn:hover{filter:brightness(1.08)}'
    + '.fav-quick-grid{display:flex;flex-direction:column;gap:10px}'
    + '.fav-quick-card{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;background:rgba(255,255,255,.03);border:1px solid var(--border);border-radius:12px;cursor:pointer;transition:all .15s ease}'
    + '.fav-quick-card:hover{border-color:rgba(255,255,255,.15);background:rgba(255,255,255,.05)}'
    + '.fav-quick-thumb{width:44px;height:44px;border-radius:10px;background:rgba(255,255,255,.05);display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0}'
    + '.fav-quick-body{flex:1;min-width:0}'
    + '.fav-quick-name{font-weight:800;font-size:13px;color:var(--text-primary)}'
    + '.fav-quick-loc{font-size:11px;color:var(--text-secondary);margin-top:2px}'
    + '.fav-quick-tags{display:flex;gap:4px;margin-top:6px;flex-wrap:wrap}'
    + '.fav-drawer{position:absolute;inset:0;z-index:20;display:flex;justify-content:flex-end;pointer-events:none;visibility:hidden}'
    + '.fav-drawer.open{pointer-events:auto;visibility:visible}'
    + '.fav-drawer::before{content:\'\';position:absolute;inset:0;background:rgba(0,0,0,.45);opacity:0;transition:opacity .2s ease}'
    + '.fav-drawer.open::before{opacity:1}'
    + '.fav-drawer-panel{position:relative;width:420px;max-width:92%;height:100%;background:var(--bg-mid);border-left:1px solid var(--border-strong);box-shadow:-8px 0 32px rgba(0,0,0,.45);transform:translateX(100%);transition:transform .25s cubic-bezier(.22,.61,.36,1);display:flex;flex-direction:column}'
    + '.fav-drawer.open .fav-drawer-panel{transform:translateX(0)}'
    + '.fav-drawer-head{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--border)}'
    + '.fav-drawer-back{background:rgba(255,255,255,.06);border:1px solid var(--border);color:var(--text-secondary,#94a3b8);width:28px;height:28px;border-radius:8px;cursor:pointer;font-size:16px}'
    + '.fav-drawer-title{flex:1;font-family:\'Outfit\';font-weight:800;font-size:15px;color:var(--text-primary)}'
    + '.fav-drawer-x{background:rgba(255,255,255,.06);border:1px solid var(--border);color:var(--text-secondary,#94a3b8);width:28px;height:28px;border-radius:8px;cursor:pointer}'
    + '.fav-drawer-body{flex:1;overflow-y:auto;padding:18px 16px}'
    + '.fav-drawer-foot{display:flex;align-items:center;gap:8px;padding:12px 16px;border-top:1px solid var(--border)}'
    + '.fav-d-hero{display:flex;gap:14px;align-items:center;margin-bottom:18px}'
    + '.fav-d-hero-ico{width:56px;height:56px;border-radius:14px;background:rgba(255,255,255,.05);display:flex;align-items:center;justify-content:center;font-size:28px;flex-shrink:0}'
    + '.fav-d-hero-name{font-family:\'Outfit\';font-weight:850;font-size:17px;color:var(--text-primary)}'
    + '.fav-d-hero-loc{font-size:12px;color:var(--text-secondary);margin-top:3px}'
    + '.fav-d-fields{display:grid;grid-template-columns:1fr 1fr;gap:12px 16px;margin-bottom:18px}'
    + '.fav-d-field{display:flex;flex-direction:column;gap:3px}'
    + '.fav-d-field .k{font-size:9.5px;text-transform:uppercase;letter-spacing:.6px;color:var(--text-tertiary);font-weight:700}'
    + '.fav-d-field .v{font-size:13px;color:var(--text-primary)}'
    + '.fav-d-input{width:100%;background:rgba(0,0,0,.3);border:1px solid var(--border);border-radius:10px;padding:10px 12px;color:var(--text-primary);font-family:inherit;font-size:13px;outline:none}'
    + '.fav-d-input:focus{border-color:rgba(6,182,212,.5)}'
    + '.fav-d-block{margin-bottom:16px}'
    + '.fav-d-block-h{font-size:9.5px;text-transform:uppercase;letter-spacing:.6px;color:var(--text-tertiary);font-weight:700;margin-bottom:6px}'
    + '.fav-d-tags{display:flex;gap:5px;flex-wrap:wrap}'
    + '.fav-d-tags:not(:empty){margin-bottom:8px}'
    + '.fav-d-tag{font-size:10px;background:rgba(255,255,255,.05);border:1px solid var(--border);color:var(--text-secondary);padding:3px 8px;border-radius:6px}'
    + '.fav-d-notes-input{resize:vertical;min-height:64px;line-height:1.5}'
    + '.fav-d-notes{font-size:12px;color:var(--text-secondary);line-height:1.5}'
    + '.fav-d-row{display:grid;grid-template-columns:1fr 1fr;gap:12px}'
    + '.fav-home-banner{background:rgba(6,182,212,.06);border:1px solid rgba(6,182,212,.18);border-radius:10px;padding:10px 12px;margin-bottom:16px;display:flex;align-items:center;gap:10px}'
    + '.fav-home-banner .fav-home-ico{font-size:18px}'
    + '.fav-home-banner .fav-home-body{flex:1}'
    + '.fav-home-banner .fav-home-title{font-size:11px;font-weight:800;color:var(--accent)}'
    + '.fav-home-banner .fav-home-sub{font-size:10px;color:var(--text-secondary);margin-top:2px}'
    + '</style>';

  var places = _readPlaces();
  var count = places.length;
  var state = { selectedId: props && props.selectedId, editingId: props && props.editingId };

  html += '<div class="fav-panel-inner" style="display:flex;flex-direction:column;height:100%;overflow:hidden;position:relative">';

  if (props && props.designingContext === true) {
    html += '<div data-td-designing-context="1" style="background:rgba(167,139,250,.10);border:1px solid rgba(167,139,250,.30);padding:8px 12px;margin:0 12px 8px;border-radius:8px;display:flex;align-items:center;gap:8px"><button type="button" id="fav-panel-back-to-td" style="background:transparent;border:none;color:#a78bfa;cursor:pointer;font-size:11px;font-weight:700;padding:0;font-family:inherit">← Back to Trip Designer</button></div>';
  }

  // ── Condensed view: Recently saved (max 4 quick-cards) ──
  html += _buildCondensedView(places);

  // ── Full view (visible when fullscreen toggled) ──
  html += '<div class="sheet-full-only" style="display:flex;flex-direction:column;height:100%">';

  html += '<div class="ph">'
    + '<h3 class="ph-title">⭐ Favourites · <span class="ph-sub" id="fav-count-sub">' + count + ' saved locations</span></h3>'
    + '<button type="button" class="btn btn-primary fav-add-drawer-btn" id="fav-add-toggle" style="background:linear-gradient(135deg,#10b981 0%,#059669 100%);color:#fff;border:none;border-radius:8px;padding:6px 10px;font-family:inherit;font-weight:800;font-size:10.5px;cursor:pointer;box-shadow:0 4px 14px rgba(16,185,129,.3)">+ Add location</button>'
    + '</div>';

  html += '<div class="fav-toolbar">'
    + '<input type="text" id="fav-search-input" class="fav-search" placeholder="🔍 Search favourites…" aria-label="Search favourites">'
    + '<select id="fav-sort-select" class="fav-sort" aria-label="Sort favourites">'
    + '<option value="name-asc">Name A → Z</option>'
    + '<option value="name-desc">Name Z → A</option>'
    + '<option value="recent">Most Recent</option>'
    + '<option value="distance-asc">Distance ↑</option>'
    + '<option value="distance-desc">Distance ↓</option>'
    + '</select>'
    + '</div>';

  if (count > 0) {
    html += '<div class="fav-card-grid" id="fav-data">';
    var maxCards = Math.min(count, 24);
    for (var k = 0; k < maxCards; k++) {
      html += _buildCardHtml(places[k], k, state);
    }
    html += '</div>';
  } else {
    html += '<div class="sheet-empty-state fav-empty" id="fav-empty" style="text-align:center;padding:28px 20px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:160px;flex:1">'
      + '<span aria-hidden="true" style="font-size:36px;opacity:.55;display:block">⭐</span>'
      + '<h3 style="font-family:Outfit,sans-serif;font-weight:800;font-size:14px;margin:0;color:#f8fafc">No favourites saved</h3>'
      + '<p style="font-size:11px;color:#94a3b8;margin:0;max-width:280px;line-height:1.5">Save locations from the map or trip planner to build your favourites list.</p>'
      + '<button type="button" class="sheet-empty-state-btn fav-add-drawer-btn" id="fav-empty-add" style="display:inline-flex;align-items:center;gap:6px;margin-top:4px;background:linear-gradient(135deg,#10b981 0%,#059669 100%);color:#fff;border:none;border-radius:10px;padding:9px 12px;font-family:inherit;font-weight:800;font-size:10.5px;cursor:pointer;box-shadow:0 4px 14px rgba(16,185,129,.4);transition:all .15s ease"><span aria-hidden="true" style="font-size:12px;line-height:1">➕</span> Add your first favourite</button>'
      + '</div>';
  }

  html += '</div>'; // .sheet-full-only

  html += _buildDrawerHtml();
  html += '</div>'; // .fav-panel-inner

  return html;
}

function favouritesPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _favouritesPanelBuildBodyHtml(props);

  var backBtn = slotEl.querySelector('#fav-panel-back-to-td');
  if (backBtn) {
    backBtn.addEventListener('click', function () {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') window.globalRightInspector.close();
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('designing');
      } catch (err) { console.warn('[FavouritesPanel] back-to-td click threw:', err); }
    });
  }

  // ── Fullscreen toggle: bind [data-sheet-fullscreen] inside body ──
  var wrapper = slotEl.closest && slotEl.closest('.rail-sheet-wrapper');
  slotEl.querySelectorAll('[data-sheet-fullscreen]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (wrapper) {
        wrapper.classList.toggle('fullscreen');
        // Scroll body to top when entering fullscreen
        var body = wrapper.querySelector('.rail-sheet-body');
        if (body && wrapper.classList.contains('fullscreen')) body.scrollTop = 0;
      }
    });
  });

  var drawer = slotEl.querySelector('#fav-drawer');
  function closeDrawer() { if (drawer) { drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); } }

  // ── openAddDrawer: clears fields + opens drawer in "Add location" mode ──
  function openAddDrawer() {
    if (!drawer) return;
    var title = drawer.querySelector('#fav-drawer-title');
    var dName = drawer.querySelector('#fav-d-name');
    var dLoc = drawer.querySelector('#fav-d-loc');
    var dIco = drawer.querySelector('#fav-d-ico');
    var nameInput = drawer.querySelector('#fav-d-input-name');
    var regionInput = drawer.querySelector('#fav-d-input-region');
    var latInput = drawer.querySelector('#fav-d-input-lat');
    var lonInput = drawer.querySelector('#fav-d-input-lon');
    var wikiInput = drawer.querySelector('#fav-d-input-wiki');
    var tagsInput = drawer.querySelector('#fav-d-input-tags');
    var tagsEl = drawer.querySelector('#fav-d-tags');
    var notesInput = drawer.querySelector('#fav-d-input-notes');
    if (title) title.textContent = 'Add location';
    if (dName) dName.textContent = 'New favourite';
    if (dLoc) dLoc.textContent = '';
    if (dIco) dIco.textContent = '📍';
    if (nameInput) nameInput.value = '';
    if (regionInput) regionInput.value = '';
    if (latInput) latInput.value = '';
    if (lonInput) lonInput.value = '';
    if (wikiInput) wikiInput.value = '';
    if (tagsInput) tagsInput.value = '';
    if (tagsEl) tagsEl.innerHTML = '';
    if (notesInput) notesInput.value = '';
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    if (nameInput) nameInput.focus();
  }

  // ── "+ Add location" buttons → open drawer in add mode ──
  slotEl.querySelectorAll('.fav-add-drawer-btn').forEach(function (btn) {
    btn.addEventListener('click', function () { openAddDrawer(); });
  });

  // ── Condensed quick-cards: click to open drawer in edit mode ──
  slotEl.querySelectorAll('.fav-quick-card').forEach(function (card) {
    card.addEventListener('click', function () {
      // Find matching full card id and open drawer for it
      var cardId = card.getAttribute('data-fav-card') || '';
      var places = _readPlaces();
      var place = null;
      for (var pi = 0; pi < places.length; pi++) {
        var pid = (places[pi] && (places[pi].id || places[pi]._id)) || '';
        var qId = 'fav-q-' + pi;
        if ((pid && pid === cardId.replace('fav-q-', '')) || qId === cardId) { place = places[pi]; break; }
      }
      if (!place) return;
      _openEditDrawer(drawer, place);
    });
  });

  // ── Full-view card grid: click to select location or open drawer ──
  var cards = slotEl.querySelectorAll('.fav-card');
  cards.forEach(function (card) {
    card.addEventListener('click', function (e) {
      if (e.target.closest('[data-fav-edit], [data-fav-delete]')) return;
      var name = card.dataset.name || '';
      var cardId = card.dataset.favCard || '';
      // In the inspector slot (not trip designer context), clicking a card
      // opens the edit drawer rather than selecting a location.
      if (props && props.designingContext) {
        if (name && typeof window.globalSelectLocation === 'function') {
          var lat = card.dataset.lat ? parseFloat(card.dataset.lat) : NaN;
          var lon = card.dataset.lon ? parseFloat(card.dataset.lon) : NaN;
          try {
            window.globalSelectLocation(name, isNaN(lat) ? null : lat, isNaN(lon) ? null : lon);
          } catch (err) { console.warn('[FavouritesPanel] globalSelectLocation threw:', err); }
        }
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
            window.globalRightInspector.close();
          }
        } catch (err) { console.warn('[FavouritesPanel] close threw:', err); }
        return;
      }
      // Default: open drawer for editing this favourite
      var places = _readPlaces();
      var place = null;
      for (var pi = 0; pi < places.length; pi++) {
        var pid = (places[pi] && (places[pi].id || places[pi]._id)) || '';
        if (pid && pid === cardId) { place = places[pi]; break; }
        var pname = (places[pi] && (places[pi].name || places[pi].locationName || places[pi].city)) || '';
        if (!pid && pname === card.dataset.name) { place = places[pi]; break; }
      }
      if (place) _openEditDrawer(drawer, place);
    });
  });

  // ── Search + Sort ──────────────────────────────────────────────
  var searchInput = slotEl.querySelector('#fav-search-input');
  var sortSelect = slotEl.querySelector('#fav-sort-select');
  var grid = slotEl.querySelector('#fav-data');

  function _applyFilterSort() {
    if (!grid) return;
    var q = searchInput ? String(searchInput.value || '').trim().toLowerCase() : '';
    var sortMode = sortSelect ? sortSelect.value : 'name-asc';
    var cardEls = Array.prototype.slice.call(grid.querySelectorAll('.fav-card'));
    if (!cardEls.length) return;

    var visibleCount = 0;
    cardEls.forEach(function (c) {
      var hay = c.getAttribute('data-fav-search') || (c.dataset.name || '').toLowerCase();
      var show = !q || hay.indexOf(q) !== -1;
      c.style.display = show ? '' : 'none';
      if (show) visibleCount++;
    });

    function num(v, fallback) { var n = parseFloat(v); return isNaN(n) ? fallback : n; }
    var sorted = cardEls.slice().sort(function (a, b) {
      switch (sortMode) {
        case 'name-desc':
          return (b.dataset.name || '').localeCompare(a.dataset.name || '');
        case 'recent':
          return num(a.getAttribute('data-fav-index'), 0) - num(b.getAttribute('data-fav-index'), 0);
        case 'distance-asc':
          return num(a.getAttribute('data-fav-dist'), Infinity) - num(b.getAttribute('data-fav-dist'), Infinity);
        case 'distance-desc':
          return num(b.getAttribute('data-fav-dist'), -Infinity) - num(a.getAttribute('data-fav-dist'), -Infinity);
        case 'name-asc':
        default:
          return (a.dataset.name || '').localeCompare(b.dataset.name || '');
      }
    });
    sorted.forEach(function (c) { grid.appendChild(c); });

    var noRes = slotEl.querySelector('#fav-no-results');
    if (visibleCount === 0 && q) {
      if (!noRes) {
        noRes = document.createElement('div');
        noRes.id = 'fav-no-results';
        noRes.style.cssText = 'grid-column:1/-1;text-align:center;padding:24px 12px;color:#94a3b8;font-size:11px';
        noRes.textContent = 'No favourites match "' + q + '"';
        grid.appendChild(noRes);
      } else {
        noRes.textContent = 'No favourites match "' + q + '"';
        noRes.style.display = '';
      }
    } else if (noRes) {
      noRes.style.display = 'none';
    }
  }

  if (searchInput && props && props.searchQuery) searchInput.value = props.searchQuery;
  if (sortSelect && props && props.sortMode) sortSelect.value = props.sortMode;
  if (searchInput) {
    searchInput.addEventListener('input', function () {
      if (props) props.searchQuery = searchInput.value;
      _applyFilterSort();
    });
  }
  if (sortSelect) {
    sortSelect.addEventListener('change', function () {
      if (props) props.sortMode = sortSelect.value;
      _applyFilterSort();
    });
  }
  _applyFilterSort();

  // ── _openEditDrawer: populates drawer from a place object ──
  function _openEditDrawer(drawerEl, place) {
    if (!drawerEl || !place) return;
    var name = (place && (place.name || place.locationName || place.city)) || '';
    var lat = (place && typeof place.lat === 'number') ? String(place.lat) : '';
    var lon = (place && typeof place.lon === 'number') ? String(place.lon) : '';
    var title = drawerEl.querySelector('#fav-drawer-title');
    var dName = drawerEl.querySelector('#fav-d-name');
    var dLoc = drawerEl.querySelector('#fav-d-loc');
    var dIco = drawerEl.querySelector('#fav-d-ico');
    var nameInput = drawerEl.querySelector('#fav-d-input-name');
    var regionInput = drawerEl.querySelector('#fav-d-input-region');
    var latInput = drawerEl.querySelector('#fav-d-input-lat');
    var lonInput = drawerEl.querySelector('#fav-d-input-lon');
    var wikiInput = drawerEl.querySelector('#fav-d-input-wiki');
    var tagsEl = drawerEl.querySelector('#fav-d-tags');
    var tagsInput = drawerEl.querySelector('#fav-d-input-tags');
    var notesInput = drawerEl.querySelector('#fav-d-input-notes');
    if (title) title.textContent = 'Edit Favourite';
    if (dName) dName.textContent = name;
    if (dLoc) dLoc.textContent = lat && lon ? Number(lat).toFixed(3) + '°, ' + Number(lon).toFixed(3) + '°' : '';
    if (dIco) dIco.textContent = _thumbForPlace(place);
    if (nameInput) nameInput.value = name;
    if (regionInput) regionInput.value = (place.region || place.country) || '';
    if (latInput) latInput.value = lat;
    if (lonInput) lonInput.value = lon;
    if (wikiInput) wikiInput.value = _wikiForPlace(place);
    var ptags = (place && Array.isArray(place.tags)) ? place.tags.filter(function (t) { return t != null && String(t).trim(); }).map(String) : [];
    if (tagsInput) tagsInput.value = ptags.join(', ');
    if (tagsEl) _renderDrawerTagChips(tagsEl, ptags);
    if (notesInput) notesInput.value = _notesForPlace(place);
    drawerEl.classList.add('open');
    drawerEl.setAttribute('aria-hidden', 'false');
    if (nameInput) nameInput.focus();
  }

  var drawerTagsInput = slotEl.querySelector('#fav-d-input-tags');
  var drawerTagsPreview = slotEl.querySelector('#fav-d-tags');
  if (drawerTagsInput && drawerTagsPreview) {
    drawerTagsInput.addEventListener('input', function () {
      _renderDrawerTagChips(drawerTagsPreview, drawerTagsInput.value.split(','));
    });
  }

  Array.prototype.slice.call(slotEl.querySelectorAll('[data-fav-drawer-close]')).forEach(function (b) {
    b.addEventListener('click', closeDrawer);
  });

  Array.prototype.slice.call(slotEl.querySelectorAll('[data-fav-save]')).forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (!drawer) return;
      var isAdd = drawer.querySelector('#fav-drawer-title') && drawer.querySelector('#fav-drawer-title').textContent === 'Add location';
      var nameInput = drawer.querySelector('#fav-d-input-name');
      var regionInput = drawer.querySelector('#fav-d-input-region');
      var latInput = drawer.querySelector('#fav-d-input-lat');
      var lonInput = drawer.querySelector('#fav-d-input-lon');
      var wikiInput = drawer.querySelector('#fav-d-input-wiki');
      var tagsInput = drawer.querySelector('#fav-d-input-tags');
      var notesInput = drawer.querySelector('#fav-d-input-notes');
      var name = nameInput ? nameInput.value.trim() : '';
      if (!name) {
        if (nameInput) nameInput.focus();
        return;
      }
      var lat = latInput && lonInput && latInput.value.trim() ? parseFloat(latInput.value.trim()) : null;
      var lon = lonInput && lonInput.value.trim() ? parseFloat(lonInput.value.trim()) : null;
      var region = regionInput ? regionInput.value.trim() : '';
      var wiki = wikiInput ? wikiInput.value.trim() : '';
      var tags = tagsInput ? tagsInput.value.split(',').map(function (t) { return t.trim(); }).filter(Boolean) : [];
      var notes = notesInput ? notesInput.value.trim() : '';

      var payload = { name: name };
      if (region) payload.region = region;
      if (lat != null && !isNaN(lat)) payload.lat = lat;
      if (lon != null && !isNaN(lon)) payload.lon = lon;
      if (wiki) payload.wiki = wiki;
      if (tagsInput) payload.tags = tags;
      if (notesInput) payload.notes = notes;

      if (isAdd) {
        if (typeof window.API !== 'undefined' && typeof window.API.rpc === 'function') {
          window.API.rpc('addFavoritePlaceEnriched', payload).then(function () {
            if (typeof window.appDataStore !== 'undefined' && typeof window.appDataStore.refresh === 'function') {
              window.appDataStore.refresh().then(function () {
                favouritesPanelRefresh(slotEl, props);
              });
            }
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast('⭐ Added "' + name + '" to favourites', 'success');
            }
          }).catch(function (err) {
            console.error('[FavouritesPanel] add failed:', err);
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast('Failed to add favourite', 'error');
            }
          });
        } else {
          console.warn('[FavouritesPanel] window.API.rpc missing — cannot save favourite.');
        }
      } else {
        // Update existing favourite via RPC (server delegates to FavoritePlacesRepositoryInstance.updateByName)
        var editName = drawer.querySelector('#fav-d-name') ? drawer.querySelector('#fav-d-name').textContent : name;
        if (typeof window.API !== 'undefined' && typeof window.API.rpc === 'function') {
          window.API.rpc('updateFavoritePlace', editName, payload).then(function (success) {
            if (success) {
              if (typeof window.appDataStore !== 'undefined' && typeof window.appDataStore.refresh === 'function') {
                window.appDataStore.refresh().then(function () {
                  favouritesPanelRefresh(slotEl, props);
                });
              }
              if (typeof window.globalShowToast === 'function') {
                window.globalShowToast('💾 Saved "' + name + '"', 'success');
              }
            } else {
              if (typeof window.globalShowToast === 'function') {
                window.globalShowToast('Failed to save changes', 'error');
              }
            }
          }).catch(function (err) {
            console.error('[FavouritesPanel] update via RPC failed:', err);
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast('Failed to save changes', 'error');
            }
          });
        } else {
          console.warn('[FavouritesPanel] window.API.rpc missing — cannot update favourite.');
        }
      }
      closeDrawer();
    });
  });

  Array.prototype.slice.call(slotEl.querySelectorAll('[data-fav-edit]')).forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var card = btn.closest('.fav-card');
      if (!card || !drawer) return;
      var cardId = card.dataset.favCard || '';
      var places = _readPlaces();
      var place = null;
      for (var pi = 0; pi < places.length; pi++) {
        var pid = (places[pi] && (places[pi].id || places[pi]._id)) || '';
        if (pid && pid === cardId) { place = places[pi]; break; }
        var pname = (places[pi] && (places[pi].name || places[pi].locationName || places[pi].city)) || '';
        if (!pid && pname === card.dataset.name) { place = places[pi]; break; }
      }
      if (place) _openEditDrawer(drawer, place);
    });
  });

  Array.prototype.slice.call(slotEl.querySelectorAll('[data-fav-delete]')).forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var card = btn.closest('.fav-card');
      if (!card) return;
      var name = card.dataset.name || '';
      if (!name) return;
      if (!confirm('Remove "' + name + '" from favourites?')) return;
      if (typeof window.API !== 'undefined' && typeof window.API.rpc === 'function') {
        window.API.rpc('deleteFavoritePlace', name).then(function () {
          if (typeof window.appDataStore !== 'undefined' && typeof window.appDataStore.refresh === 'function') {
            window.appDataStore.refresh().then(function () {
              favouritesPanelRefresh(slotEl, props);
            });
          }
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('🗑 Removed "' + name + '"', 'success');
          }
        }).catch(function (err) {
          console.error('[FavouritesPanel] delete failed:', err);
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('Failed to remove favourite', 'error');
          }
        });
      } else {
        console.warn('[FavouritesPanel] window.API.rpc missing — cannot delete favourite.');
      }
    });
  });

  var delBtn = slotEl.querySelector('#fav-d-delete');
  if (delBtn) {
    delBtn.addEventListener('click', function () {
      if (!drawer) return;
      var nameInput = drawer.querySelector('#fav-d-input-name');
      var name = nameInput ? nameInput.value.trim() : '';
      if (!name) return;
      if (!confirm('Remove "' + name + '" permanently?')) return;
      if (typeof window.API !== 'undefined' && typeof window.API.rpc === 'function') {
        window.API.rpc('deleteFavoritePlace', name).then(function () {
          if (typeof window.appDataStore !== 'undefined' && typeof window.appDataStore.refresh === 'function') {
            window.appDataStore.refresh().then(function () {
              favouritesPanelRefresh(slotEl, props);
            });
          }
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('🗑 Removed "' + name + '"', 'success');
          }
        }).catch(function (err) {
          console.error('[FavouritesPanel] delete failed:', err);
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('Failed to remove favourite', 'error');
          }
        });
      }
      closeDrawer();
    });
  }

  Array.prototype.slice.call(slotEl.querySelectorAll('[data-fav-edit-home]')).forEach(function (btn) {
    btn.addEventListener('click', function () {
      closeDrawer();
      var setSheet = document.getElementById('sheet-set-location');
      if (setSheet) {
        setSheet.classList.add('open');
        setSheet.setAttribute('aria-hidden', 'false');
      }
    });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !drawer || !drawer.classList.contains('open')) return;
    e.stopPropagation();
    closeDrawer();
  }, true);

  try {
    var store = window.appDataStore;
    if (store && typeof store.subscribe === 'function') {
      _favUnsubscribe = store.subscribe(function () {
        if (window.globalRightInspector && window.globalRightInspector.activePanelId === FAVOURITES_PANEL_ID) {
          if (_favUnsubscribe) { try { _favUnsubscribe(); } catch (_) {} _favUnsubscribe = null; }
          favouritesPanelMount(slotEl, props);
        }
      });
    }
  } catch (_) { /* best-effort */ }
}

function favouritesPanelUnmount() {
  if (_favUnsubscribe) {
    try { _favUnsubscribe(); } catch (_) {}
    _favUnsubscribe = null;
  }
}

function favouritesPanelRefresh(slotEl, props) { favouritesPanelMount(slotEl, props); }

var FavouritesPanel = {
  mount: favouritesPanelMount,
  unmount: favouritesPanelUnmount,
  refresh: favouritesPanelRefresh,
  getContent: function (props) { return _favouritesPanelBuildBodyHtml(props); },
};

if (typeof window !== 'undefined') {
  window.FavouritesPanel = FavouritesPanel;
}
