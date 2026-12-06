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
  // The needles carry the full class list: the broken-image fallback added
  // `gc-ext-img` to these three tags, and a needle that stops at the first
  // class stops matching a tag the moment a second class is added — which is
  // how this file went from guarding the contract to silently crashing.
  ['src/panels/GearClosetPanel.mjs', '<img class="gc-td-name-img gc-ext-img"'],
  ['src/panels/GearClosetPanel.mjs', "'<img class=\"gc-card-ico-img gc-ext-img\""],
  ['src/panels/GearClosetPanel.mjs', "'<img class=\"vis-photo-img gc-ext-img\""],
  ['src/views/widgets/GearPackCore.mjs', "'<img class=\"' + _esc(cls)"],
  // `src/legacy/AllGearManagerComponent.mjs` was removed with the DEPRECATED
  // tree; the legacy gear dialog is no longer built, so there is no fourth
  // server-rendered gear photo to pin.
  // The fullscreen "View image" overlay (gearClosetDialogs) and the edit
  // dialog's own previews load the SAME remote photos — the overlay was the
  // surface still reporting OpaqueResponseBlocking after the list ones were
  // fixed, because its <img> lives in an overlay built once, outside every
  // list renderer.
  ['src/components/gearClosetDialogs.mjs', '<img id="preview-img-src"'],
  // The closet DETAIL drawer's photo (the panel that shows the item's brand /
  // category specifications) builds its <img> in innerHTML, so it had the same
  // hotlink problem as the overlay.
  ['src/components/gearClosetDialogs.mjs', '<img src="\' + safeImgSrc'],
  ['src/components/GearEditDialog.html', '<img id="avatar-img-preview"'],
  ['src/components/GearEditDialog.html', '<img id="popover-img-preview-img"'],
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

// The closet DETAIL drawer is the one photo surface that builds its own <img>
// (the others carry a `data-*-visual-fallback` attribute read by a shared
// listener), so it must bind its own failure path — otherwise a 410 or a
// hotlink-blocked photo leaves an empty box where the item's photo was.
{
  const src = fs.readFileSync(path.join(root, 'src/components/gearClosetDialogs.mjs'), 'utf8');
  const at = src.indexOf('<img src="\' + safeImgSrc');
  const block = at === -1 ? '' : src.slice(at, at + 1200);
  assert(/gcdImgEl\.onerror/.test(block),
    'the detail drawer photo falls back to the gear glyph instead of an empty box');
}

// The photo popover probes a URL on a DETACHED Image before showing it. That
// probe is a cross-origin image request of its own, so it must not send Referer
// either — otherwise a hotlink-blocking host fails the probe and the preview
// reports "Couldn't load that image" for a perfectly good URL.
{
  const src = fs.readFileSync(path.join(root, 'src/components/GearEditDialog.html'), 'utf8');
  assert(/probe\.referrerPolicy\s*=\s*'no-referrer'/.test(src),
    'the photo popover probe carries no Referer');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
