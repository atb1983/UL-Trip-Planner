/**
 * MapUserLocationMarker.tests.js
 *
 * The map's "you are here" marker must show the SAME faces the crew stack does
 * (user request 2026-12-05: "we have the avatars of the team members, we need
 * them here too … instead of just a dot").
 *
 * It used to read `avatarUrl | photoURL | avatar | picture` off
 * `appDataStore.getCrewMembers()`, none of which is the field the roster stores
 * (`imgUrl`, with `bg`/`emoji` for the picture-less form the pets and the
 * current user use), so the marker resolved to nothing and stayed a blue dot.
 *
 * The marker functions live inside MapView.html's IIFE, so this suite lifts that
 * slice of the shipped source and runs it against a roster — the same technique
 * the panel suites use for an inline script.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const MAP_VIEW = path.join(__dirname, 'MapView.html');
const source = fs.readFileSync(MAP_VIEW, 'utf8');

/** The marker slice: avatar reader → tiles → face renderer → the icon builder. */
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

function build(opts) {
  opts = opts || {};
  const window = {
    __userIdentity: opts.identity || {},
    tdReadCrewMembers: () => opts.roster || [],
    appDataStore: opts.store ? { getCrewMembers: () => opts.store } : undefined,
  };
  const L = {
    divIcon: (o) => o,
  };
  const ctx = vm.createContext({ window, L, console, Array, String, Object, Math, isFinite, isNaN });
  vm.runInContext(markerSource() + '\n;window.__marker = { tiles: _mvCrewTiles, icon: buildUserLocationIcon };',
    ctx, { filename: 'MapView.html' });
  return { marker: ctx.window.__marker, L };
}

console.log('\n1. The marker draws the crew the stack draws');

check('a pet picture and the user emoji tile both render', () => {
  const { marker, L } = build({
    roster: [
      { id: '__self__', name: 'Alejandro', emoji: '👤', bg: 'linear-gradient(135deg,#06b6d4 0%,#3b82f6 100%)' },
      { id: 'pet-4', name: 'Sora', imgUrl: '/assets/svg/adventure crew/pet/adventure crew - full pet 4.svg' },
    ],
  });
  const icon = marker.icon(L, { avatars: marker.tiles() });
  if (icon.className.indexOf('mapview-user-loc--crew') === -1) {
    throw new Error('two faces must use the crew marker form (got ' + icon.className + ')');
  }
  if (icon.html.indexOf('<img src="/assets/svg/adventure crew/pet/adventure crew - full pet 4.svg"') === -1) {
    throw new Error('the pet picture is not in the marker: ' + icon.html);
  }
  if (icon.html.indexOf('👤') === -1) {
    throw new Error('the picture-less member lost its emoji tile: ' + icon.html);
  }
});

check('the tile class names the position marker, not a bare dot', () => {
  const { marker, L } = build({ roster: [{ id: 'p1', name: 'Sora', imgUrl: '/assets/svg/x.svg' }] });
  const icon = marker.icon(L, { avatars: marker.tiles() });
  if (icon.html.indexOf('mapview-user-loc-dot') === -1) {
    throw new Error('the marker still has to hang off .mapview-user-loc-dot (got ' + icon.html + ')');
  }
  if (icon.html.indexOf('mapview-user-loc-halo') === -1) throw new Error('the halo is gone');
});

check('the current user comes first', () => {
  const { marker } = build({
    roster: [
      { id: 'pet-4', name: 'Sora', imgUrl: '/assets/svg/pet.svg' },
      { id: '__self__', name: 'Alejandro', emoji: '👤' },
    ],
  });
  const tiles = marker.tiles();
  if (!tiles[0] || tiles[0].name !== 'Alejandro') {
    throw new Error('the marker must start with whose position it is (got ' + JSON.stringify(tiles) + ')');
  }
});

check('inactive and removed members are not on the map', () => {
  const { marker } = build({
    roster: [
      { id: 'a', name: 'Here', imgUrl: '/a.svg' },
      { id: 'b', name: 'Gone', imgUrl: '/b.svg', removed: true },
      { id: 'c', name: 'Away', imgUrl: '/c.svg', isActive: false },
    ],
  });
  const names = marker.tiles().map((t) => t.name);
  if (names.join('|') !== 'Here') throw new Error('roster pruning failed (got ' + names.join('|') + ')');
});

check('at most three faces', () => {
  const roster = [];
  for (let i = 0; i < 6; i += 1) roster.push({ id: 'p' + i, name: 'P' + i, imgUrl: '/p' + i + '.svg' });
  const { marker } = build({ roster });
  if (marker.tiles().length !== 3) throw new Error('golden rule: three at most (got ' + marker.tiles().length + ')');
});

check('the same person twice draws one face', () => {
  const { marker } = build({
    roster: [{ id: 'a', name: 'Alejandro', imgUrl: '/a.svg' }, { id: 'a2', name: 'Alejandro', imgUrl: '/a.svg' }],
  });
  if (marker.tiles().length !== 1) throw new Error('duplicate roster copies must collapse');
});

console.log('\n2. Nothing to draw keeps the dot (a marker never gets emptier)');

check('an empty roster is the plain dot', () => {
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

check('a roster with no picture at all keeps the dot, not an empty chip', () => {
  const { marker, L } = build({ roster: [{ id: 'x', name: 'Nameless' }] });
  // An emoji-less, image-less member still draws its initial, so there IS a tile;
  // the dot only comes back when the roster answers nothing.
  const tiles = marker.tiles();
  if (tiles.length && !tiles[0].emoji) throw new Error('a tile must always carry a glyph: ' + JSON.stringify(tiles));
  const icon = marker.icon(L, { avatars: tiles });
  if (icon.html.indexOf('mapview-user-loc-dot') === -1) throw new Error('marker lost its dot anchor');
});

console.log('\n3. Source contracts');

check('the marker reads the roster field the crew stack reads (imgUrl)', () => {
  const block = markerSource();
  if (block.indexOf('tdReadCrewMembers') === -1) {
    throw new Error('the marker must use the designer roster reader, not a private roster');
  }
  if (!/m\.imgUrl/.test(block)) throw new Error('the stale avatarUrl-only read is back');
});

check('no unescaped roster value reaches the marker markup', () => {
  const { marker, L } = build({ roster: [{ id: 'x', name: 'A"b', imgUrl: '/a"onerror.svg' }] });
  const icon = marker.icon(L, { avatars: marker.tiles() });
  if (icon.html.indexOf('"onerror') !== -1 || icon.html.indexOf('src="/aonerror.svg"') === -1) {
    throw new Error('a quote in the picture URL escaped the attribute: ' + icon.html);
  }
});

console.log('\nMapUserLocationMarker tests: ' + passed + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);
