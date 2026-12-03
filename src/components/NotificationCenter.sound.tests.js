/**
 * NotificationCenter.sound.tests.js — the app's sound system (master plan §A).
 *
 * The reported bug: notifications were silent because `_playChime()` created a
 * NEW AudioContext per notification and never called `resume()` — under the
 * autoplay policy a freshly created context starts `suspended`. The contract
 * this suite pins:
 *   1. ONE AudioContext for the whole app, resumed on a user gesture.
 *   2. Named sounds (`playSound(type)`) — one vocabulary, shared by every
 *      surface that plays anything.
 *   3. ONE master toggle (`td_sound_enabled`, absent = on) that silences every
 *      sound, including the notification chime, without touching Web Audio.
 *   4. Every failure mode is a silent no-op (no Web Audio, unknown type,
 *      blocked context), never a thrown error in the caller's path.
 *
 * Run: node src/components/NotificationCenter.sound.tests.js
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, 'NotificationCenter.html'), 'utf8');
const scriptMatch = SRC.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) throw new Error('NotificationCenter.html has no inline <script> block');
const SCRIPT_SRC = scriptMatch[1].replace(/<\?!= include\('[^']+'\); \?>/g, '');

let passed = 0;
let failed = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) { passed++; }
  else { failed++; failures.push(msg); console.log('  ✗ ' + msg); }
}

/**
 * A fake AudioContext that records what it was asked to do. `staysSuspended`
 * models a host that refuses to resume (a blocked autoplay policy): the sound
 * must still be ATTEMPTED through the resume promise rather than dropped.
 */
function makeFakeAudioContext(instances, opts) {
  opts = opts || {};
  function FakeAudioContext() {
    this.state = 'suspended';
    this.currentTime = 5;
    this.destination = {};
    this.oscillators = [];
    this.gains = [];
    this.resumeCalls = 0;
    instances.push(this);
  }
  FakeAudioContext.prototype.resume = function () {
    this.resumeCalls++;
    if (!opts.staysSuspended) this.state = 'running';
    // Thenable on purpose: the real API returns a promise, and the player
    // schedules INSIDE it when the context is still suspended.
    return { then: (resolve, reject) => { if (typeof resolve === 'function') resolve(); return { then() {} }; } };
  };
  FakeAudioContext.prototype.createGain = function () {
    const gain = { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
    this.gains.push(gain);
    return gain;
  };
  FakeAudioContext.prototype.createOscillator = function () {
    const osc = { type: '', frequency: { value: 0 }, started: false, startAt: null, connect() {}, start(t) { osc.started = true; osc.startAt = t; }, stop() {} };
    this.oscillators.push(osc);
    return osc;
  };
  return FakeAudioContext;
}

function buildSandbox(opts) {
  opts = opts || {};
  const store = Object.assign({}, opts.storage || {});
  const instances = [];
  const docListeners = {};
  const storage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const win = { localStorage: storage };
  if (opts.audio !== false) win.AudioContext = makeFakeAudioContext(instances, opts.audioOpts);
  const doc = {
    readyState: 'complete',
    visibilityState: 'visible',
    addEventListener: (name, fn) => { (docListeners[name] = docListeners[name] || []).push(fn); },
    removeEventListener: (name, fn) => {
      const list = docListeners[name] || [];
      const at = list.indexOf(fn);
      if (at !== -1) list.splice(at, 1);
    },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({
      id: '', className: '', innerHTML: '', style: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {}, removeAttribute() {}, appendChild() {}, remove() {},
    }),
    body: { appendChild() {}, classList: { add() {}, remove() {}, toggle() {} } },
    head: { appendChild() {} },
  };
  win.document = doc;
  const sandbox = {
    window: win,
    document: doc,
    localStorage: storage,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Notification: { permission: 'denied', requestPermission: () => Promise.resolve('denied') },
    navigator: {},
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT_SRC, sandbox);
  return { sandbox, win: sandbox.window, doc, store, instances, docListeners, NC: sandbox.window.NotificationCenter };
}

async function run() {
  console.log('\nNotificationCenter — sound effects (master plan §A)');

  // ── 1. The API surface + the default state ───────────────────────────────
  {
    const env = buildSandbox({});
    const NC = env.NC;
    console.log('\nAPI surface');
    assert(NC && typeof NC.playSound === 'function', 'NotificationCenter.playSound is published');
    assert(typeof NC.soundEnabled === 'function', 'NotificationCenter.soundEnabled is published');
    assert(typeof NC.setSoundEnabled === 'function', 'NotificationCenter.setSoundEnabled is published');
    const types = NC.soundTypes();
    // 'create' / 'discard' are the trip-lifecycle pair (user request: a few
    // more sounds, e.g. creating, deleting or discarding a trip).
    ['chime', 'fanfare', 'click', 'success', 'warning', 'create', 'discard', 'alarm', 'tripStart'].forEach((name) => {
      assert(types.indexOf(name) !== -1, 'sound type "' + name + '" exists (got ' + JSON.stringify(types) + ')');
    });
    assert(NC.soundEnabled() === true,
      'sound is ON by default (the key is absent for an existing user, and the chime they had must keep playing)');
    clearInterval(NC._scheduledHandle);
  }

  // ── 2. The master toggle silences everything, without touching Web Audio ─
  {
    const env = buildSandbox({});
    const NC = env.NC;
    console.log('\nMaster toggle');
    assert(NC.setSoundEnabled(false) === false, 'setSoundEnabled(false) answers with the new state');
    assert(env.store.td_sound_enabled === '0', 'the toggle persists as td_sound_enabled=0');
    assert(NC.soundEnabled() === false, 'soundEnabled() reads the toggle back');
    const off = NC.playSound('chime');
    assert(off === false, 'playSound is a silent no-op while sound is off (got ' + JSON.stringify(off) + ')');
    assert(env.instances.length === 0,
      'a muted app never even creates an AudioContext (got ' + env.instances.length + ')');
    assert(NC.setSoundEnabled(true) === true && env.store.td_sound_enabled === '1',
      'turning sound back on persists 1');
    assert(NC.playSound('chime') === true, 'and the chime plays again');
    clearInterval(NC._scheduledHandle);
  }

  // ── 3. ONE context, resumed, with the recipe actually scheduled ──────────
  {
    const env = buildSandbox({});
    const NC = env.NC;
    console.log('\nSingleton context + scheduling');
    NC.playSound('chime');
    NC.playSound('chime');
    assert(env.instances.length === 1,
      'two sounds share ONE AudioContext (the per-notification context was the silent-chime bug; got '
        + env.instances.length + ')');
    const ctx = env.instances[0];
    assert(ctx.resumeCalls >= 1, 'the context is resumed before it is used (got ' + ctx.resumeCalls + ' resume call(s))');
    assert(ctx.state === 'running', 'and it ends up running');
    assert(ctx.oscillators.length === 4,
      'each chime schedules its two tones, so two chimes are four oscillators (got ' + ctx.oscillators.length + ')');
    assert(ctx.oscillators[0].frequency.value === 523.25 && ctx.oscillators[1].frequency.value === 659.25,
      'the chime is the ascending C5 → E5 pair (got '
        + ctx.oscillators[0].frequency.value + ' / ' + ctx.oscillators[1].frequency.value + ')');
    assert(ctx.oscillators.every((o) => o.started),
      'every scheduled tone is actually started');
    assert(ctx.gains.length === 4, 'and each tone owns its gain envelope (got ' + ctx.gains.length + ')');

    const before = ctx.oscillators.length;
    assert(NC.playSound('not-a-sound') === false, 'an unknown sound type is refused');
    assert(ctx.oscillators.length === before, '…and schedules nothing');

    // Every named sound is playable, not just the chime.
    ['fanfare', 'click', 'success', 'warning', 'create', 'discard', 'alarm', 'ready', 'tripStart'].forEach((name) => {
      const n = ctx.oscillators.length;
      assert(NC.playSound(name) === true && ctx.oscillators.length > n,
        'sound "' + name + '" schedules its own tones');
    });
    // The footer alarm asked for 'alarm' before that recipe existed, so
    // playSound answered false and the timer was silent (user report 2026-11:
    // "this doesn't trigger any alarms or sounds"). Pin the pulse pattern so
    // the name can never go missing again.
    const alarmBefore = ctx.oscillators.length;
    assert(NC.playSound('alarm') === true, 'the footer alarm sound is playable');
    assert(ctx.oscillators.length - alarmBefore === 5,
      'the alarm is five pulses (got ' + (ctx.oscillators.length - alarmBefore) + ')');

    // THE TRIP STARTING has a figure of its own (user request 2026-12-03:
    // "we need a distinct sound, only made for starting the trip"). Two knocks
    // on B4, then a three-note climb: five tones, and the ONLY recipe whose
    // first tone is 493.88 Hz — so a start cannot sound like the finish
    // (fanfare), a saved pack (success) or a timer (alarm, the other five-tone
    // figure, which alternates instead of rising).
    const startBefore = ctx.oscillators.length;
    assert(NC.playSound('tripStart') === true, 'the trip-start sound is playable');
    assert(ctx.oscillators.length - startBefore === 5,
      'the trip-start sound is five tones (got ' + (ctx.oscillators.length - startBefore) + ')');
    assert(ctx.oscillators[startBefore].frequency.value === 493.88
      && ctx.oscillators[startBefore + 1].frequency.value === 493.88,
      'and it opens on two knocks at B4 — a pitch no other recipe plays (got '
        + ctx.oscillators[startBefore].frequency.value + ' / '
        + ctx.oscillators[startBefore + 1].frequency.value + ')');
    clearInterval(NC._scheduledHandle);
  }

  // ── 4. A context that will not resume still attempts the sound ───────────
  {
    const env = buildSandbox({ audioOpts: { staysSuspended: true } });
    const NC = env.NC;
    console.log('\nBlocked context');
    assert(NC.playSound('fanfare') === true,
      'a blocked (still-suspended) context is not an error — the sound is attempted');
    const ctx = env.instances[0];
    assert(ctx.oscillators.length === 3,
      'and its tones are scheduled through the resume promise (got ' + ctx.oscillators.length + ')');
    assert(ctx.resumeCalls >= 1, 'the resume was requested');
    clearInterval(NC._scheduledHandle);
  }

  // ── 5. No Web Audio → silent, never throwing ─────────────────────────────
  {
    const env = buildSandbox({ audio: false });
    const NC = env.NC;
    console.log('\nNo Web Audio');
    let threw = false;
    let answer = null;
    try { answer = NC.playSound('chime'); } catch (_) { threw = true; }
    assert(!threw, 'playSound never throws when AudioContext is missing');
    assert(answer === false, 'it answers false (silence is the honest answer)');
    assert(env.instances.length === 0, 'and nothing was created');
    clearInterval(NC._scheduledHandle);
  }

  // ── 6. The notification path plays through the SAME player + toggle ──────
  {
    const env = buildSandbox({});
    console.log('\nNotification chime');
    // The chime is what a notification sounds like; it must be the shared
    // player, or the master toggle could not silence it (and the old
    // per-notification context would still be the bug's source).
    assert(/_playChime\(\)\s*\{\s*return _playSound\('chime'\);/.test(SCRIPT_SRC.replace(/\r/g, '')),
      'the notification chime delegates to the shared player (one vocabulary, one context)');
    const constructions = (SCRIPT_SRC.replace(/\r/g, '').match(/new AC\(\)/g) || []).length;
    assert(constructions === 1,
      'exactly ONE AudioContext is constructed in the whole file (got ' + constructions + ') — the singleton getter');
    assert(/function _getAudioCtx\(\)[\s\S]{0,240}new AC\(\)/.test(SCRIPT_SRC.replace(/\r/g, '')),
      'and the construction lives inside the memoised getter, so every sound reuses it');
    const NC = env.NC;
    NC.setSoundEnabled(false);
    const muteInstances = env.instances.length;
    NC.playSound('chime');
    assert(env.instances.length === muteInstances && env.instances.length === 0,
      'with the master toggle off, the notification chime cannot play either');
    clearInterval(NC._scheduledHandle);
  }

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed > 0) failures.forEach((f) => console.log('  - ' + f));
  process.exit(failed === 0 ? 0 : 1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
