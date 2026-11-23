/**
 * gear-photo-referrer.tests.js — a remote gear photo must not send a Referer.
 *
 * Reported symptom: "A resource is blocked by OpaqueResponseBlocking …"
 * `2_1066c40c-….jpg`. OpaqueResponseBlocking is what Chrome reports when an
 * <img> request is answered with something that is NOT an image — the common
 * real-world case is an image CDN that rejects a HOTLINKED request with an
 * HTML 403/404 page because of the Referer header. The app cannot fix a dead
 * URL, but it must not hand the host the one thing that turns a working image
 * into a block, and it must not let a decode hold the main thread while it
 * fails. Both are asserted here, per surface, because these renderers are
 * separate inlined includes with no shared <img> helper.
 *
 * Run: node src/components/gear-photo-referrer.tests.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) passed++;
  else { failed++; console.log('  ✗ ' + msg); }
}

// [file, the unique opening of the gear-photo <img> tag in that file]
const SITES = [
  ['src/panels/GearOptimizerPanel.mjs', "'<img class=\"gop-c-img\""],
  ['src/panels/GearClosetPanel.mjs', '<img class="gc-td-name-img"'],
  ['src/panels/GearClosetPanel.mjs', "'<img class=\"gc-card-ico-img\""],
  ['src/panels/GearClosetPanel.mjs', "'<img class=\"vis-photo-img\""],
  ['src/views/widgets/GearPackCore.mjs', "'<img class=\"' + _esc(cls)"],
  ['src/legacy/AllGearManagerComponent.mjs', '<img class="gear-thumb"'],
];

const root = path.join(__dirname, '..', '..');
for (const [file, opening] of SITES) {
  const src = fs.readFileSync(path.join(root, file), 'utf8');
  const at = src.indexOf(opening);
  assert(at !== -1, file + ': the surface still renders its gear photo (' + opening + ')');
  if (at === -1) continue;
  // The tag's attributes follow the opening within a couple of literals.
  const tag = src.slice(at, at + 360);
  assert(/referrerpolicy="no-referrer"/.test(tag),
    file + ': the photo request carries no Referer (a hotlink-blocking CDN then returns the image, not ORB\'s HTML page)');
  assert(/decoding="async"/.test(tag),
    file + ': the image decodes off the main thread while it is fetched');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
