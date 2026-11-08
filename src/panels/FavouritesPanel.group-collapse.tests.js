'use strict';

/**
 * The favourites group header must collapse.
 *
 * The header is a <button>, and the delegated click guard used to exclude
 * every button except the inner toggle — so pressing the header returned
 * before _toggleGroup ran and the chevron never turned.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, 'FavouritesPanel.mjs'), 'utf8');

assert.ok(
  /clickedButton\.classList\.contains\('fav-v2-group-header'\)/.test(source),
  'the click guard allows the group header itself'
);
assert.ok(
  /clickedButton\.classList\.contains\('fav-v2-group-toggle'\)/.test(source),
  'and the inner toggle'
);
assert.ok(
  /if \(ev\.target\.closest\('input, select, label, \.fav-v2-card-chk/.test(source),
  'checkboxes and inputs inside a card still keep their own clicks'
);

const headerStart = source.indexOf('class="fav-v2-group-header"');
const countAt = source.indexOf('class="fav-v2-group-count"', headerStart);
const toggleAt = source.indexOf('class="fav-v2-group-toggle"', headerStart);
assert.ok(headerStart !== -1 && countAt !== -1 && toggleAt !== -1, 'header markup is present');
assert.ok(countAt < toggleAt, 'the chevron follows the count badge');

const css = fs.readFileSync(path.join(__dirname, 'FavouritesPanel.css'), 'utf8');
assert.ok(/\.fav-v2-group-header \.fav-v2-group-toggle\{margin-left:8px\}/.test(css),
  'the chevron is pushed to the trailing edge');

console.log('FavouritesPanel.group-collapse.tests.js: all assertions passed');
