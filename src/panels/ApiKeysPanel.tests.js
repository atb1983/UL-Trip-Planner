/**
 * ApiKeysPanel.tests.js — the verified-CTA contract for the API-key inspector.
 * ===========================================================================
 * Loads src/panels/ApiKeysPanel.mjs in a vm with a minimal slot so `mount()`
 * can wire its listeners, then drives the one behaviour that regressed:
 *
 *   A key that is SAVED (status DTO configured:true) must read
 *   "Verified", disabled — before AND after a verify probe fails. The probe's
 *   feedback line may report the failure; the CTA reports saved state.
 *
 * The Garmin case is the reason: its personal key is a long opaque token, the
 * server accepted it on save (2000-char cap) but the verify probe rejected it
 * at 500 chars, and the failed probe re-enabled the CTA on a saved key.
 *
 * Run: `node src/panels/ApiKeysPanel.tests.js`
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PANEL_SRC = fs.readFileSync(path.join(__dirname, 'ApiKeysPanel.mjs'), 'utf8');

const GARMIN_INFO = {
  keyName: 'garmin',
  displayName: 'Garmin Connect',
  icon: '⌚',
  usedBy: 'Calendar (read-only activity sync)',
  category: 'Integrations',
  signUpUrl: 'https://connect.garmin.com/modern/settings/accountInformation',
  validation: {
    minLength: 16,
    pattern: /^[A-Za-z0-9_\-.=:+/]+$/,
    formatLabel: 'Personal API key from Garmin Connect',
  },
};

function makeButton(keyName) {
  return {
    disabled: false,
    innerHTML: '',
    _attrs: { 'data-api-config-verify': keyName },
    _listeners: {},
    getAttribute(name) { return this._attrs[name] || null; },
    setAttribute(name, value) { this._attrs[name] = value; },
    removeAttribute(name) { delete this._attrs[name]; },
    addEventListener(type, fn) { this._listeners[type] = fn; },
  };
}

function makeSlot(keyName, button) {
  const input = {
    value: '',
    dataset: {},
    type: 'password',
    closest() { return null; },
    _attrs: { 'data-api-config-input': keyName },
    _listeners: {},
    getAttribute(name) { return this._attrs[name] || null; },
    setAttribute(name, value) { this._attrs[name] = value; },
    addEventListener(type, fn) { this._listeners[type] = fn; },
  };
  const feedback = { innerHTML: '', textContent: '', className: '' };
  const slot = {
    innerHTML: '',
    querySelector(sel) {
      if (sel.indexOf('data-api-config-verify="' + keyName + '"') !== -1) return button;
      if (sel.indexOf('data-api-config-input="' + keyName + '"') !== -1) return input;
      if (sel.indexOf('data-api-config-feedback="' + keyName + '"') !== -1) return feedback;
      if (sel === '.api-cfg-summary-text') return { textContent: '' };
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-api-config-input]') return [input];
      if (sel === '[data-api-config-verify]') return [button];
      return [];
    },
  };
  return { slot, input, feedback };
}

// The fake slot does not parse innerHTML. Mirror what the browser's parse
// produces on the button element before driving the handlers, so the
// assertions read the same disabled/aria/text state a user would see.
function syncButtonFromMarkup(html, btn) {
  const m = String(html || '').match(/<button[^>]*data-api-config-verify="garmin"[^>]*>([\s\S]*?)<\/button>/);
  if (!m) return;
  const open = m[0].slice(0, m[0].indexOf('>'));
  btn.disabled = /\sdisabled(\s|$)/.test(open);
  btn.hidden = /\shidden(\s|$)/.test(open);
  if (/aria-disabled="true"/.test(open)) btn.setAttribute('aria-disabled', 'true');
  else btn.removeAttribute('aria-disabled');
  btn.innerHTML = m[1];
}

function loadPanel(overrides, testResult) {
  const win = Object.assign({
    UL_ICONS: {},
    __apiKeyStatus: {},
    __preferencesApiKeys: {
      getInfo: () => [GARMIN_INFO],
      validationMessage: () => ({ tone: 'neutral', text: '' }),
      persist: () => Promise.resolve({}),
      test: () => Promise.resolve(testResult),
    },
  }, overrides);
  const sandbox = { window: win, console, Promise, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(PANEL_SRC, sandbox);
  return win;
}

async function main() {
  // 1 + 2 — a SAVED Garmin key: Verified on mount, and still Verified after an
  // editing re-enable + a failed probe (the regression).
  let probeCalls = 0;
  let win = loadPanel({
    __apiKeyStatus: { garmin: { configured: true, masked: '••••1234' } },
    __preferencesApiKeys: {
      getInfo: () => [GARMIN_INFO],
      validationMessage: () => ({ tone: 'neutral', text: '' }),
      persist: () => Promise.resolve({}),
      test: () => { probeCalls++; return Promise.resolve({ ok: false, msg: '❌ Could not verify API key' }); },
    },
  });
  const savedBtn = makeButton('garmin');
  const saved = makeSlot('garmin', savedBtn);
  win.ApiKeysPanel.mount(saved.slot);

  assert.ok(/data-api-config-verify="garmin"[^>]*\sdisabled\s[^>]*aria-disabled="true"/.test(saved.slot.innerHTML),
    'saved key mounts with the disabled + aria-disabled CTA markup');
  assert.ok(/aria-disabled="true"><svg class="api-svg"[\s\S]*?Verified<\/button>/.test(saved.slot.innerHTML),
    'saved key mounts as Verified');
  syncButtonFromMarkup(saved.slot.innerHTML, savedBtn);
  assert.equal(savedBtn.disabled, true, 'saved key mounts with a disabled CTA');
  assert.ok(savedBtn.innerHTML.includes('Verified'), 'saved key mounts as Verified');

  // Typing re-enables the action so the user can re-probe…
  saved.input.value = 'A'.repeat(1200);
  saved.input.dataset.userEdited = 'true';
  saved.input._listeners.input();
  assert.equal(savedBtn.disabled, false, 'editing re-enables the CTA for a new probe');
  assert.ok(savedBtn.innerHTML.includes('Verify key'));

  // …but a FAILED probe must not un-verify a key the server still has saved.
  await savedBtn._listeners.click();
  assert.equal(probeCalls, 1, 'the probe ran once');
  assert.equal(savedBtn.disabled, true, 'a failed probe leaves a saved key Verified + disabled');
  assert.ok(savedBtn.innerHTML.includes('Verified'));
  assert.ok(saved.feedback.textContent.includes('Could not verify'),
    'the feedback line still reports the probe failure');

  // 3 — an UNSAVED key whose probe fails keeps the action available.
  win = loadPanel({
    __apiKeyStatus: { garmin: { configured: false, masked: '' } },
  }, { ok: false, msg: '❌ Could not verify API key' });
  const draftBtn = makeButton('garmin');
  const draft = makeSlot('garmin', draftBtn);
  win.ApiKeysPanel.mount(draft.slot);
  syncButtonFromMarkup(draft.slot.innerHTML, draftBtn);
  assert.equal(draftBtn.hidden, true, 'unsaved key with empty input hides the Verify key CTA');
  // Typing a key reveals the CTA; clearing it hides the CTA again.
  draft.input.value = 'A'.repeat(32);
  draft.input._listeners.input();
  assert.equal(draftBtn.hidden, false, 'typing a key reveals the Verify key CTA');
  assert.equal(draftBtn.disabled, false, 'unsaved key keeps an enabled Verify key CTA');
  assert.ok(draftBtn.innerHTML.includes('Verify key'));
  await draftBtn._listeners.click();
  assert.equal(draftBtn.hidden, false, 'a failed probe on an unsaved key keeps the CTA visible while a value is present');
  assert.equal(draftBtn.disabled, false, 'a failed probe on an unsaved key does not claim Verified');
  assert.ok(draftBtn.innerHTML.includes('Verify key'));
  draft.input.value = '';
  draft.input._listeners.input();
  assert.equal(draftBtn.hidden, true, 'clearing the input hides the Verify key CTA again');

  // 4 — a successful probe verifies an unsaved key.
  win = loadPanel({
    __apiKeyStatus: { garmin: { configured: false, masked: '' } },
  }, { ok: true, msg: '✓ Key format looks valid' });
  const okBtn = makeButton('garmin');
  const okSlot = makeSlot('garmin', okBtn);
  win.ApiKeysPanel.mount(okSlot.slot);
  syncButtonFromMarkup(okSlot.slot.innerHTML, okBtn);
  assert.equal(okBtn.hidden, true, 'unsaved key with empty input starts with the Verify CTA hidden');
  okSlot.input.value = 'A'.repeat(32);
  okSlot.input._listeners.input();
  assert.equal(okBtn.hidden, false, 'typing a key reveals the Verify CTA before probing');
  await okBtn._listeners.click();
  assert.equal(okBtn.disabled, true, 'a successful probe disables the CTA');
  assert.ok(okBtn.innerHTML.includes('Verified'));

  console.log('ApiKeysPanel.tests.js: all assertions passed');
}

main().catch((error) => {
  console.error('ApiKeysPanel.tests.js FAILED:', error);
  process.exitCode = 1;
});
