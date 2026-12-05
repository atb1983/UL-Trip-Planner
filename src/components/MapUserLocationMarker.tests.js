/**
 * MapUserLocationMarker.tests.js
 *
 * The map's "you are here" marker is a statement about the PARTY, and the party
 * is the crew the Crew picker has ticked (user request 2026-12-05: "trip crew
 * only, the one selected here … it should match these avatars").
 *
 * Two bugs produced a bare dot before this:
 *   1. it resolved `avatarUrl | photoURL | avatar | picture` off the whole
 *      roster, and the roster stores `imgUrl` (with `bg`/`emoji` for the
 *      picture-less form) — so nothing ever resolved;
 *   2. it asked for the roster, not the selection, so the map would have shown
 *      people who are not on the trip.
 *
 * The marker functions live inside MapView.html's IIFE, so this suite lifts that
 * slice of the shipped source and runs it against a roster + a stored selection.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const MAP_VIEW = path.join(__dirname, 'MapView.html');
const source = fs.readFileSync(MAP_VIEW, 'utf8');

/** The marker slice: avatar reader → selection → tiles → icon builder. */
function markerSource() {
  const start = source.indexOf('function _mvUserAvatarUrl()');
  const end = source.indexOf('function _mvClearGpsTrail()');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('the user-location marker block is gone from MapView.html');
  }
  return source.slice(start, end);
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ✓ ' + name);
  } catch (err) {
    failed += 1;
    console.log('  ✗ ' + name);
    console.log('      ' + (err && err.message ? err.message : err));
  }
}

const SORA = {
  id: 'prt-1795760532017-6b2s',
  name: 'Sora',
  imgUrl: '/assets/svg/adventure crew/pet/adventure crew - full pet 4.svg',
};
const SELF = { id: '__self__', name: 'Alejandro franco núñez', emoji: '👤', bg: 'linear-gradient(135deg, #3b82f6 0%, #0ea5e9 100%)' };

function build(opts) {
  opts = opts || {};
  const store = {};
  if (opts.draft) store[opts.draftKey || 'td_shell_designer_draft'] = JSON.stringify(opts.draft);
  if (opts.selection != null) store['td_designer_crew_selection'] = String(opts.selection);
  Object.keys(opts.extra || {}).forEach((k) => { store[k] = opts.extra[k]; });
  const window = {
    __userIdentity: opts.identity || {},
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    tdReadCrewMembers: () => opts.roster || [],
    appDataStore: opts.store ? { getCrewMembers: () => opts.store } : undefined,
  };
  if (opts.draftKey) window.tdDraftKey = () => opts.draftKey;
  const L = { divIcon: (o) => o };
  const ctx = vm.createContext({ window, L, console, Array, String, Object, Math, isFinite, isNaN, JSON });
  vm.runInContext(markerSource() + '\n;window.__marker = { tiles: _mvCrewTiles, csv: _mvSelectedCrewCsv, icon: buildUserLocationIcon };',
    ctx, { filename: 'MapView.html' });
  return { marker: ctx.window.__marker, L };
}

console.log('\n1. Only the crew the picker ticked draws');

check('the picker’s selection is the party, not the whole roster', () => {
  const { marker, L } = build({ roster: [SELF, SORA], draft: { crew: '__self__' } });
  const tiles = marker.tiles();
  if (tiles.length !== 1) throw new Error('unselected Sora is on the map (got ' + JSON.stringify(tiles) + ')');
  if (tiles[0].emoji !== '👤') throw new Error('the user tile lost its glyph (got ' + JSON.stringify(tiles[0]) + ')');
  const icon = marker.icon(L, { avatars: tiles });
  if (icon.html.indexOf('mapview-user-loc-dot') === -1) throw new Error('the marker lost its dot anchor');
});

check('two ticked members draw two faces, in the picker’s order', () => {
  const { marker, L } = build({ roster: [SELF, SORA], draft: { crew: '__self__,' + SORA.id } });
  const tiles = marker.tiles();
  if (tiles.length !== 2) throw new Error('expected both faces (got ' + JSON.stringify(tiles) + ')');
  if (tiles[0].name !== SELF.name) throw new Error('the selection order was not kept');
  const icon = marker.icon(L, { avatars: tiles });
  if (icon.html.indexOf('<img src="/assets/svg/adventure crew/pet/adventure crew - full pet 4.svg"') === -1) {
    throw new Error('the pet picture is missing from the marker: ' + icon.html);
  }
  if (icon.html.indexOf('👤') === -1) throw new Error('the picture-less member lost its emoji tile');
});

check('an unselected member never appears, however many there are', () => {
  const others = [
    { id: 'p1', name: 'Not coming', imgUrl: '/p1.svg' },
    { id: 'p2', name: 'Also not', imgUrl: '/p2.svg' },
  ];
  const { marker } = build({ roster: [SELF, SORA].concat(others), draft: { crew: SORA.id } });
  const names = marker.tiles().map((t) => t.name);
  if (names.join('|') !== 'Sora') throw new Error('the roster leaked onto the map (got ' + names.join('|') + ')');
});

console.log('\n2. Where the selection comes from');

check('the trip draft’s own crew wins', () => {
  const { marker } = build({
    roster: [SELF, SORA],
    draft: { crew: SORA.id },
    selection: '__self__',
  });
  if (marker.csv() !== SORA.id) throw new Error('a stale picker selection beat the deployed trip');
  if (marker.tiles()[0].name !== 'Sora') throw new Error('the map drew the wrong party');
});

check('before a trip exists the picker’s saved selection is used', () => {
  const { marker } = build({ roster: [SELF, SORA], selection: '__self__,' + SORA.id });
  if (marker.tiles().length !== 2) throw new Error('the saved selection was ignored (got ' + marker.csv() + ')');
});

check('a trip stored under another draft key is still read', () => {
  const { marker } = build({
    roster: [SELF, SORA],
    draft: { crew: SORA.id },
    draftKey: 'td_other_draft',
  });
  if (marker.csv() !== SORA.id) throw new Error('the marker hardcoded the draft key');
});

check('nobody picked is still "you are here"', () => {
  const { marker, L } = build({ roster: [SELF, SORA] });
  const tiles = marker.tiles();
  if (tiles.length !== 1 || tiles[0].name !== SELF.name) {
    throw new Error('with no selection the marker is the current user (got ' + JSON.stringify(tiles) + ')');
  }
  const icon = marker.icon(L, { avatars: tiles });
  if (icon.html.indexOf('👤') === -1) throw new Error('and it draws that user’s glyph');
});

console.log('\n3. Roster pruning and limits');

check('a ticked member the roster dropped draws nothing', () => {
  const { marker } = build({
    roster: [SELF, { id: 'p2', name: 'Gone', imgUrl: '/p2.svg', removed: true }],
    draft: { crew: '__self__,p2' },
  });
  const names = marker.tiles().map((t) => t.name);
  if (names.join('|') !== SELF.name) throw new Error('a removed member reached the map (got ' + names.join('|') + ')');
});

check('at most three faces, the first three ticked', () => {
  const roster = [SELF];
  for (let i = 0; i < 5; i += 1) roster.push({ id: 'p' + i, name: 'P' + i, imgUrl: '/p' + i + '.svg' });
  const { marker } = build({ roster, draft: { crew: roster.map((m) => m.id).join(',') } });
  if (marker.tiles().length !== 3) throw new Error('three at most (got ' + marker.tiles().length + ')');
});

check('an empty tick still draws the user, never an empty chip', () => {
  const { marker } = build({ roster: [{ id: '__self__', name: '' }], draft: { crew: '__self__' } });
  const tiles = marker.tiles();
  if (tiles.length !== 1 || !tiles[0].emoji) throw new Error('a ticked person always has a glyph: ' + JSON.stringify(tiles));
});

console.log('\n4. Nothing to draw keeps the dot (a marker never gets emptier)');

check('no roster at all is the plain dot', () => {
  const { marker, L } = build({ roster: [] });
  const icon = marker.icon(L, { avatars: marker.tiles() });
  if (icon.className.indexOf('mapview-user-loc--avatar') !== -1) throw new Error('no faces, no avatar form');
  if (icon.html.indexOf('<span class="mapview-user-loc-dot" aria-hidden="true"></span>') === -1) {
    throw new Error('the original dot markup changed: ' + icon.html);
  }
});

check('an older caller passing plain URLs still works', () => {
  const { marker, L } = build({ roster: [] });
  const icon = marker.icon(L, { avatarUrl: '/assets/svg/me.svg' });
  if (icon.html.indexOf('<img src="/assets/svg/me.svg"') === -1) {
    throw new Error('the avatarUrl form stopped rendering (got ' + icon.html + ')');
  }
});

console.log('\n5. Source contracts');

check('the marker reads the roster field the crew stack reads (imgUrl)', () => {
  const block = markerSource();
  if (block.indexOf('tdReadCrewMembers') === -1) throw new Error('the marker stopped using the designer roster reader');
  if (!/m\.imgUrl/.test(block)) throw new Error('the stale avatarUrl-only read is back');
  if (block.indexOf('td_designer_crew_selection') === -1) throw new Error('the picker’s saved selection is no longer read');
});

check('no unescaped roster value reaches the marker markup', () => {
  const { marker, L } = build({ roster: [{ id: 'x', name: 'A"b', imgUrl: '/a"onerror.svg' }], draft: { crew: 'x' } });
  const icon = marker.icon(L, { avatars: marker.tiles() });
  if (icon.html.indexOf('"onerror') !== -1 || icon.html.indexOf('src="/aonerror.svg"') === -1) {
    throw new Error('a quote in the picture URL escaped the attribute: ' + icon.html);
  }
});

console.log('\nMapUserLocationMarker tests: ' + passed + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);
