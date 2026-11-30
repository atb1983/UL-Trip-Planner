/**
 * GearEditDialog.avatar-icon.tests.js — the avatar agrees with the closet row.
 * ============================================================================
 *
 * The edit dialog's avatar painted the CATEGORY's emoji, while the closet row
 * and the detail hero paint the ITEM's glyph (`globalGetGearIcon(name, category)`
 * then the category). A pair of trousers therefore read 👖 in the detail and 🧥
 * in the editor (user report 2026-11-30: "here it shows an emoji but when I open
 * the edit gear item, shows a different").
 *
 * These assertions run the dialog's own `globalApplyAvatarPreview('')` path with
 * a bare DOM double, so the rule is measured where the bug lived.
 *
 * Run: node src/components/GearEditDialog.avatar-icon.tests.js
 */

'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, 'GearEditDialog.html'), 'utf8');

// The avatar helpers are contiguous: the category parser, the item-first rule,
// and the applier that paints on "no direct image".
const start = SRC.indexOf('const _gearCategoryEmoji = function');
const applyStart = SRC.indexOf('const globalApplyAvatarPreview = function');
assert.ok(start > 0 && applyStart > start,
  'the avatar helpers live in the dialog (indices: ' + start + '/' + applyStart + ')');
const applyEnd = SRC.indexOf('\n  };', applyStart);
assert.ok(applyEnd > applyStart, 'the applier has a body to extract');
const code = SRC.slice(start, applyEnd + '\n  };'.length)
  + '\n;globalThis.__applyAvatar = globalApplyAvatarPreview;';

function loadAvatar(opts) {
  const o = opts || {};
  const iconEl = { style: { display: 'none' }, textContent: '' };
  const imgEl = {
    style: { display: 'none' },
    src: '',
    removeAttribute() { this.src = ''; },
  };
  const nameEl = { value: o.name || '' };
  const catEl = { value: o.category || '' };
  const byId = {
    'avatar-icon': iconEl,
    'avatar-img-preview': imgEl,
    'edit-gear-name': nameEl,
    'edit-gear-category': catEl,
  };
  const window = {
    globalGetGearIcon: o.icon || (() => ''),
  };
  const document = { getElementById: (id) => byId[id] || null };
  // `globalDisplayablePhotoUrl` is read as a BARE global by the dialog (the
  // shell's photo seam), so it lives on the sandbox, not on `window`.
  const sandbox = { window, document, console, globalDisplayablePhotoUrl: (url) => String(url || '') };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'GearEditDialog.html' });
  return { iconEl, imgEl, nameEl, catEl, window, sandbox };
}

// 1. THE REPORTED CASE: the item's own glyph wins over the category's.
(function () {
  const form = loadAvatar({
    name: 'Pantalón aislante ultraligero',
    category: 'Clothing 🧥',
    icon: (name) => (/pantal/i.test(name) ? '👖' : ''),
  });
  form.sandbox.__applyAvatar('');
  assert.strictEqual(form.iconEl.textContent, '👖',
    'a pair of trousers reads 👖 in the editor, like the closet row (got ' + form.iconEl.textContent + ')');
  assert.strictEqual(form.iconEl.style.display, 'inline', 'and the glyph is painted');

  // 2. The detector is asked with BOTH halves — the name decides, the category
  //    is only context. A quoted string alone would let the two surfaces diverge
  //    again on a name the detector maps by category.
  let asked = null;
  const form2 = loadAvatar({
    name: 'Trasto',
    category: 'Sleep 🛌',
    icon: (name, cat) => { asked = [name, cat]; return ''; },
  });
  form2.sandbox.__applyAvatar('');
  assert.deepStrictEqual(asked, ['Trasto', 'Sleep 🛌'], 'the detector gets the name and the category');
  assert.strictEqual(form2.iconEl.textContent, '🛌',
    'and nothing detected falls back to the category emoji (got ' + form2.iconEl.textContent + ')');

  // 3. A dialog mounted without the detector still paints the category.
  const form3 = loadAvatar({ name: 'Pantalón', category: 'Clothing 🧥' });
  form3.window.globalGetGearIcon = undefined;
  form3.sandbox.__applyAvatar('');
  assert.strictEqual(form3.iconEl.textContent, '🧥',
    'no detector → the category answers (got ' + form3.iconEl.textContent + ')');

  // 4. A direct image still hides the glyph, so the fix cannot leak into the
  //    photo path.
  const form4 = loadAvatar({ name: 'Pantalón', category: 'Clothing 🧥', icon: () => '👖' });
  form4.sandbox.__applyAvatar('https://example.com/p.jpg');
  assert.strictEqual(form4.imgEl.style.display, 'block', 'a real photo shows the image');
  assert.strictEqual(form4.iconEl.style.display, 'none', '…and hides the glyph');
})();

console.log('GearEditDialog avatar icon: all assertions passed');
