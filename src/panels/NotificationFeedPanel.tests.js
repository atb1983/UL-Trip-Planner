/**
 * NotificationFeedPanel.tests.js — the feed's read state, on screen and in
 * storage, without a re-mount.
 *
 * User report 2026-11-27: "Marcar todo leído" did not seem to work well.
 * It wrote storage and then waited 250ms for a re-mount of the slot captured
 * at wire time; when that slot was no longer the one on screen, every visible
 * row, the "1 sin leer" badge and the button itself stayed exactly as they
 * were. The panel now paints the result in the same tick, from storage, so the
 * two paths (one item, all items) cannot disagree.
 *
 * The panel is a classic script (no imports, attaches to `window`), so it is
 * loaded the way the app loads it: read the source, run it in a vm whose
 * `window` is the sandbox.
 *
 * Run: node src/panels/NotificationFeedPanel.tests.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let passed = 0;
const failures = [];
function ok(cond, label) {
  if (cond) { passed += 1; return true; }
  failures.push(label);
  console.log('  \u2717 ' + label);
  return false;
}

const SRC = fs.readFileSync(path.join(__dirname, 'NotificationFeedPanel.mjs'), 'utf8');
const FEED_KEY = 'td_notification_feed';

function makeStorage(entries) {
  const map = Object.create(null);
  map[FEED_KEY] = JSON.stringify(entries);
  return {
    map,
    getItem(k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
    setItem(k, v) { map[k] = String(v); },
    removeItem(k) { delete map[k]; },
    read() {
      try { return JSON.parse(map[FEED_KEY] || '[]'); } catch (_) { return []; }
    }
  };
}

/** A node stub with just the surface this panel touches. */
function makeNode(attrs) {
  return {
    attrs: Object.assign({}, attrs || {}),
    textContent: '',
    hidden: false,
    style: {},
    parentNode: null,
    _on: {},
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    addEventListener(type, fn) { this._on[type] = fn; },
    focus() { this.focused = true; },
    removeChild(child) {
      if (this._child === child) { this._child = null; this._removed = child; }
    },
    hasChild(child) { return this._child === child; }
  };
}

/**
 * The panel's slot, pre-populated as if _buildBodyHtml had rendered it.
 * `map` keys are the selectors _wireEvents / _applyReadStateToSlot ask for.
 */
function makeSlot(map) {
  return {
    innerHTML: '',
    _map: map,
    querySelectorAll(sel) { const v = this._map[sel]; return Array.isArray(v) ? v : []; },
    querySelector(sel) { const v = this._map[sel]; return Array.isArray(v) ? (v[0] || null) : (v || null); }
  };
}

function load(storage) {
  const sandbox = {
    console,
    Date,
    JSON,
    Number,
    String,
    Object,
    Array,
    Math,
    setTimeout,
    clearTimeout
  };
  sandbox.window = { localStorage: storage };
  sandbox.globalThis = sandbox;
  sandbox.document = { activeElement: null };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'NotificationFeedPanel.mjs' });
  return sandbox;
}

const ENTRIES = [
  { id: 'n-unread', type: 'departure', title: 'Departure Time', body: 'Underway', timestamp: Date.now(), read: false, dismissed: false },
  { id: 'n-read', type: 'departure', title: 'Departure Time', body: 'Underway', timestamp: Date.now() - 1000, read: true, dismissed: false }
];

function freshFeedDom(counts) {
  const header = makeNode({});
  const badge = makeNode({});
  badge.parentNode = header;
  header._child = badge;
  const markAll = makeNode({});
  const live = makeNode({});
  const feed = makeNode({});
  const items = [];
  for (let i = 0; i < counts.length; i++) {
    const it = makeNode({ 'data-notif-id': counts[i].id, 'data-notif-read': counts[i].read ? 'true' : 'false' });
    items.push(it);
  }
  const slot = makeSlot({
    '.notif-feed-item': items,
    '.notif-feed-item-dismiss': [],
    '.notif-feed-upcoming-cancel': [],
    '.notif-feed-upcoming-toggle[aria-expanded]': null,
    '.notif-feed-settings': null,
    '.notif-feed-mark-all': markAll,
    '.notif-feed-count': badge,
    '.notif-feed-status': live,
    '.notif-feed': feed
  });
  return { slot, header, badge, markAll, live, feed, items };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

(async function run() {
  // ── mark all: storage, badge, button, announcement ───────────────────────
  {
    const storage = makeStorage(ENTRIES);
    const sb = load(storage);
    const dom = freshFeedDom([
      { id: 'n-unread', read: false },
      { id: 'n-read', read: true }
    ]);
    sb.window.NotificationFeedPanel.mount(dom.slot);

    ok(sb._unreadCount() === 1, 'the feed starts with one unread entry');
    ok(dom.markAll._on.click, 'the mark-all control is wired');

    sb.document.activeElement = dom.markAll;
    dom.markAll._on.click();
    const after = storage.read();
    ok(after.every((e) => e.read === true), 'mark all read marks every entry read in storage');
    // User request 2026-11-27: "when we click Mark all read we need to delete
    // (dismiss) the item" — the press is the user declaring themselves done
    // with the list, so the rows leave the feed instead of staying dimmed.
    ok(after.every((e) => e.dismissed === true), 'and dismisses them, so the list is emptied');
    ok(sb._undismissedEntries().length === 0, 'nothing undismissed is left in the feed');
    const fresh = sb._buildBodyHtml();
    ok(fresh.indexOf('class="notif-feed-item"') === -1, 'the re-mounted panel draws no entry rows');
    ok(!/notif-feed-count/.test(fresh), 'and no unread badge');
    ok(!/notif-feed-mark-all/.test(fresh),
      'with the list empty the bulk control is not rendered (there is nothing to mark)');
    ok(dom.feed.focused === true,
      'focus moves to the feed itself, because the pressed control left with the list');
    await wait(40);
    ok(dom.live.textContent === 'All notifications marked as read',
      'and the result is announced to screen readers (got "' + dom.live.textContent + '")');
  }

  // ── one item: only that row, badge counts what is LEFT ───────────────────
  {
    const twoUnread = [
      { id: 'a', type: 'departure', title: 'A', body: '', timestamp: Date.now(), read: false, dismissed: false },
      { id: 'b', type: 'departure', title: 'B', body: '', timestamp: Date.now() - 1, read: false, dismissed: false }
    ];
    const storage = makeStorage(twoUnread);
    const sb = load(storage);
    const dom = freshFeedDom([{ id: 'a', read: false }, { id: 'b', read: false }]);
    sb.window.NotificationFeedPanel.mount(dom.slot);

    dom.items[0]._on.click({ target: { closest() { return null; } } });
    ok(dom.items[0].getAttribute('data-notif-read') === 'true', 'pressing a row marks that row read');
    ok(dom.items[1].getAttribute('data-notif-read') === 'false',
      'and never dims an unread neighbour');
    ok(dom.badge.textContent === '1 unread',
      'the badge states what is still unread (got "' + dom.badge.textContent + '")');
    ok(!dom.markAll.hidden, 'the bulk action stays available while something is unread');
  }

  // ── the live region exists even before a bulk action ─────────────────────
  {
    const storage = makeStorage([{ id: 'x', type: 'departure', title: 'X', body: '', timestamp: Date.now(), read: false, dismissed: false }]);
    const sb = load(storage);
    const html = sb._buildBodyHtml();
    ok(/class="notif-feed-status"[^>]*role="status"[^>]*aria-live="polite"/.test(html),
      'the panel renders its status region with the action that needs it');
    ok(/notif-feed-mark-all/.test(html), 'and offers mark-all while an entry is unread');

    sb.window.NotificationFeed.markAllRead();
    const htmlAfter = sb._buildBodyHtml();
    ok(/notif-feed-mark-all/.test(htmlAfter),
      'with everything read the control is still rendered (user request 2026-11-27)');
    ok(/class="notif-feed-btn notif-feed-mark-all" disabled aria-disabled="true"/.test(htmlAfter),
      'but inert, so it cannot promise an action with nothing to act on');
    ok(/notif-feed-btn-lbl">All read</.test(htmlAfter),
      'and it says what the list is, not what used to be possible');
    ok(!/notif-feed-count/.test(htmlAfter), 'the unread badge is gone');

    // An empty feed has nothing to mark: no button, no badge.
    const emptySb = load(makeStorage([]));
    ok(!/notif-feed-mark-all/.test(emptySb._buildBodyHtml()),
      'an empty feed does not render the bulk action at all');
  }

  // ── cancel all: one action, EVERY queued reminder, after a confirm ──
  {
    const storage = makeStorage([]);
    const sb = load(storage);
    // Eleven queued reminders: the section lists ten, "cancel all" must not.
    const events = [];
    for (let i = 0; i < 11; i++) {
      events.push({ id: 'ev-' + i, type: 'eventReminder', title: 'Training', atMs: Date.now() + (i + 1) * 60000 });
    }
    const cancelled = [];
    sb.window.NotificationCenter = {
      getScheduledEvents() { return events.slice(); },
      cancelScheduledEvent(id) { cancelled.push(id); }
    };
    let asked = null;
    sb.window.globalShowConfirmDialogV2 = function (opts) { asked = opts; };

    const html = sb._buildBodyHtml();
    ok(/notif-feed-upcoming-cancel-all/.test(html), 'the section offers a bulk cancel');
    ok(/class="notif-feed-upcoming-head"/.test(html)
      && html.indexOf('notif-feed-upcoming-head') < html.indexOf('notif-feed-upcoming-cancel-all'),
      'the bulk cancel is a sibling of the toggle, never nested inside that button');
    ok(/notif-feed-upcoming-cancel-all[^>]*data-cancel-all-upcoming/.test(html),
      'and carries the hook its handler binds');

    const bulkBtn = makeNode({});
    const live = makeNode({});
    const slot = makeSlot({
      '.notif-feed-item': [],
      '.notif-feed-item-dismiss': [],
      '.notif-feed-upcoming-cancel': [],
      '.notif-feed-upcoming-toggle[aria-expanded]': null,
      '[data-cancel-all-upcoming]': bulkBtn,
      '.notif-feed-settings': null,
      '.notif-feed-mark-all': null,
      '.notif-feed-count': null,
      '.notif-feed-status': live,
      '.notif-feed': null
    });
    sb.window.NotificationFeedPanel.mount(slot);
    ok(bulkBtn._on.click, 'the bulk cancel is wired');

    bulkBtn._on.click();
    ok(!!asked, 'pressing it asks before removing anything');
    ok(cancelled.length === 0, 'and nothing is cancelled by the press alone');
    ok(/11/.test(String(asked && asked.message)),
      'the question states how many will go (got "' + String(asked && asked.message) + '")');

    asked.onConfirm();
    ok(cancelled.length === 11,
      'confirming cancels every queued reminder, including the unlisted one (got ' + cancelled.length + ')');
    await wait(40);
    ok(/cancelled/i.test(live.textContent), 'and says so in the live region');
  }

  // ── identical recurrences collapse into one counted row ──
  // User request 2026-11-27: "group identical recurring reminders into one row
  // with a count instead of ten near-duplicate lines".
  {
    const storage = makeStorage([]);
    const sb = load(storage);
    const now = Date.now();
    const events = [];
    for (let i = 0; i < 10; i++) {
      events.push({ id: 'rec-' + i, type: 'eventReminder', title: 'Morning hydration', body: 'Drink 500 ml', atMs: now + (i + 1) * 3600000 });
    }
    // A later, different reminder so the collapsed row is the recurring series
    // (rows are ordered by their NEXT occurrence).
    events.push({ id: 'one-off', type: 'departure', title: 'Departure', body: '', atMs: now + 24 * 3600000 });
    const cancelled = [];
    sb.window.NotificationCenter = {
      getScheduledEvents() { return events.slice(); },
      cancelScheduledEvent(id) { cancelled.push(id); }
    };

    const rowsOf = (html) => (html.match(/class="notif-feed-upcoming-item"/g) || []).length;
    const collapsed = sb._buildBodyHtml();
    ok(rowsOf(collapsed) === 1,
      'ten identical recurrences draw as ONE row (got ' + rowsOf(collapsed) + ' rows)');
    ok((collapsed.match(/notif-feed-upcoming-title">Morning hydration</g) || []).length === 1,
      'and the repeated title is printed on one line');
    ok(/notif-feed-upcoming-repeat[^>]*>\u00d710</.test(collapsed),
      'the row carries the count it stands for');
    ok(/notif-feed-upcoming-count">\(11\)</.test(collapsed),
      'the head still counts reminders, not rows');
    ok(/data-cancel-events="/.test(collapsed) && !/data-cancel-event="/.test(collapsed),
      'the grouped row carries its whole id list, not one occurrence');

    // Expanding reveals the other DISTINCT reminder only — not ten more copies.
    sb._nfUpcomingExpanded = true;
    const expanded = sb._buildBodyHtml();
    ok(rowsOf(expanded) === 2,
      'expanding shows the other distinct reminder (got ' + rowsOf(expanded) + ' rows)');
    sb._nfUpcomingExpanded = false;

    // The id helper every cancel press goes through.
    const groupedBtn = makeNode({ 'data-cancel-events': JSON.stringify(['rec-0', 'rec-1']) });
    ok(sb._cancelIdsForRow(groupedBtn).length === 2,
      'a grouped row resolves every occurrence it stands for');
    const singleBtn = makeNode({ 'data-cancel-event': 'one-off' });
    ok(sb._cancelIdsForRow(singleBtn).join() === 'one-off',
      'a single row still resolves its one id');

    // One press on the grouped row cancels the whole series.
    const cancelBtn = makeNode({ 'data-cancel-events': JSON.stringify(events.slice(0, 10).map((e) => e.id)) });
    const wiring = load(makeStorage([]));
    wiring.window.NotificationCenter = sb.window.NotificationCenter;
    wiring.window.NotificationFeedPanel.mount(makeSlot({
      '.notif-feed-item': [],
      '.notif-feed-item-dismiss': [],
      '.notif-feed-upcoming-cancel': [cancelBtn],
      '.notif-feed-upcoming-toggle[aria-expanded]': null,
      '.notif-feed-settings': null,
      '.notif-feed-mark-all': null,
      '.notif-feed-count': null,
      '.notif-feed-status': makeNode({}),
      '.notif-feed': null
    }));
    ok(cancelBtn._on.click, 'the grouped row Cancel is wired');
    cancelBtn._on.click();
    ok(cancelled.length === 10,
      'one press clears the whole series (got ' + cancelled.length + ' of 10)');
  }

  console.log('\nnotification-feed: ' + passed + '/' + (passed + failures.length));
  if (failures.length) {
    console.log('FAILURES:\n - ' + failures.join('\n - '));
    process.exit(1);
  }
  console.log('notification-feed: all assertions passed');
})();
