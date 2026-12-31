/**
 * pending-deletes-registry.mjs — the inventory behind `audit:pending-deletes`.
 * ============================================================================
 *
 * THE CLASS THIS GATE EXISTS FOR. A delete has two halves: the LOCAL prune the
 * user sees, and the SERVER/FEED answer that confirms it. Between them, every
 * read still carries the row. Applying that read undoes the delete:
 *
 *   - the gear closet repainted a deleted item until `td_gear_closet_tombstones`
 *     existed (audit D85) and again when a fetch landed after a delete;
 *   - Discovery re-added a deleted landmark under a fresh id until
 *     `td_discovery_dismissed` (D92);
 *   - Favourites applied the cloud answer unfiltered until
 *     `_withoutPendingDeletes`, and its queue had no boot retry (D92);
 *   - the Saved Locations dialog persisted the loss and only toasted (D92);
 *   - the Logic Tuner removed rows for deletes the server had refused (D96).
 *
 * Every one of those was a DELETE PATH that shipped WITHOUT its read half, and
 * nothing in the repo could see the missing half — each fix was found by a
 * user report. `src/stores/pendingDeletes.mjs` is the shared algorithm; THIS
 * FILE is the inventory and this gate makes the missing half mechanical:
 *
 *   1. every registered delete path must still exist (a stale registry fails);
 *   2. every path that prunes optimistically must name its READ half, and that
 *      read half must still exist in the named file (a vanished filter fails);
 *   3. every delete-WRITE seam found by the scan must be registered — a NEW
 *      delete path cannot ship without an entry declaring its read half;
 *   4. the shared records must still be built through the one helper, included
 *      before their consumers (a private second implementation fails);
 *   5. and the scan carries an ANTI-NO-OP floor: finding nothing, or reading no
 *      read-halves at all, is a FAILURE. A detector that silently stops
 *      matching is indistinguishable from a clean tree.
 *
 * HOW TO ADD A SURFACE. Register it here, with: the delete marker (a string the
 * scanner will find), the read half that stops the resurrection, the storage
 * record it uses (shared helper or its own queue), its regression test(s), and
 * a note that says what the read half protects against. If the delete is
 * server-only with no optimistic local state, say so with `kind: 'server-only'`
 * and a note — silence is what this gate is for.
 *
 * Growth is intentionally NOT baselined: the inventory is small (one entry per
 * user-facing delete path), and the whole point is that a new path stops and
 * declares how its delete survives the next fetch.
 */

/** The one shared helper every keyed record must be built from. */
export const HELPER = {
  file: 'src/stores/pendingDeletes.mjs',
  createMarker: 'export function createPendingDeletes',
  bridgeMarker: 'window.PendingDeletes = pendingDeletes',
  shell: 'src/views/index-shell.html',
  includeMarker: "include('src/stores/pendingDeletes.mjs')",
  // Consumers are CLASSIC includes that reach the helper through the bridge;
  // the include must come first or the bridge is missing when they load.
  beforeIncludes: [
    "include('src/stores/gearClosetStore.mjs')",
    "include('src/panels/DiscoveryPanel.mjs')",
  ],
};

export const SCAN_ROOTS = ['src', 'js', 'server'];

/**
 * The DELETE-WRITE seams. Each is a place where a delete is recorded or sent
 * with local state already pruned, i.e. somewhere the next read can undo it.
 * The family is deliberately the write seams, not every string "delete": a UI
 * label is not a delete path, and a token sweep that flags CSS class names
 * would be noise the registry had to silence instead of judge.
 */
export const DELETE_MARKERS = [
  /_addDeleteTombstones\s*\(/,
  /_dismissPlaces\s*\(/,
  /_addPendingChange\s*\(\s*'delete'/,
  /globalDeleteGearItemFromDetail\s*=/,
  /globalBulkDeleteRules\s*=/,
  /_doBulkDelete\s*\(/,
  /_bulkDelete\s*\(/,
  /globalBulkAction\s*\(/,
  /deleteMany\s*\(/,
];

/** Files that are not delete paths: tests, generated output, the helper itself. */
export const SKIP_FILE = /(?:\.tests\.|(?:^|\/)public\/|(?:^|\/)node_modules\/|src\/stores\/pendingDeletes\.mjs$)/;

export const KINDS = new Set([
  'keyed-read',        // a persisted keyed record hides the row until confirmed
  'queue-filter',      // the delete lives in a replay queue; reads filter on it
  'record-owner',      // the store that owns a shared keyed record
  'restore-on-failure',// the optimistic prune is undone from a snapshot when the call fails
  'known-gap',         // an accepted deficiency, deliberately registered not hidden
  'server-only',       // no optimistic local list survives the call to protect
  'account-wipe',      // the account boundary: idempotent wipe + verification pass
  'retired',           // dead/retired code; may be absent, checked when present
]);

export const SURFACES = [
  {
    id: 'gear-closet-bulk',
    label: 'Gear Closet — bulk delete (selected items)',
    kind: 'keyed-read',
    record: { key: 'td_gear_closet_tombstones', owner: 'src/stores/gearClosetStore.mjs', shared: true, ttl: '7d' },
    writes: [
      { file: 'src/panels/GearClosetPanel.mjs', marker: '_addDeleteTombstones(targetItems)' },
      { file: 'src/panels/GearClosetPanel.mjs', marker: 'function _addDeleteTombstones(names)' },
    ],
    read: [
      { file: 'src/panels/GearClosetPanel.mjs', marker: 'items = _applyDeleteTombstones(items)' },
      // The mutation epoch is half of this read half: a fetch that resolved
      // over the delete must be DISCARDED, not filtered, or the answer that
      // was already in flight repaints the row. Both halves are pinned below:
      // the store token AND the panel's own epoch, because dropping either one
      // lets a stale `getGearLibraryFull` resolve repaint a deleted row.
      { file: 'src/panels/GearClosetPanel.mjs', marker: '!window.gearClosetStore.isTokenCurrent(fetchToken);' },
      { file: 'src/panels/GearClosetPanel.mjs', marker: 'var epochStale = fetchEpoch !== _gcMutationEpoch;' },
    ],
    tests: [
      'src/panels/GearClosetPanel.delete-tombstones.tests.js',
      'src/panels/GearClosetPanel.delete-persisted.tests.js',
      'src/panels/GearClosetPanel.bulk-delete-batch.tests.js',
    ],
    note: 'The tombstone is recorded in the same synchronous block as the prune, so every branch ' +
      '(batch, per-item, no-transport) is covered; the boot fetch is filtered through ' +
      '_applyDeleteTombstones and discarded outright when the epoch moved.',
  },
  {
    id: 'gear-closet-single',
    label: 'Gear Closet — single-item delete (detail view)',
    kind: 'keyed-read',
    record: { key: 'td_gear_closet_tombstones', owner: 'src/stores/gearClosetStore.mjs', shared: true, ttl: '7d' },
    writes: [
      { file: 'src/panels/GearClosetPanel.mjs', marker: '_addDeleteTombstones([nm])' },
      { file: 'src/panels/GearClosetPanel.mjs', marker: 'window.globalDeleteGearItemFromDetail = function (idx)' },
    ],
    read: [
      { file: 'src/panels/GearClosetPanel.mjs', marker: 'if (!(res && res.persisted === false)) _clearDeleteTombstones([nm]);' },
    ],
    tests: [
      'src/panels/GearClosetPanel.refused-delete.tests.js',
      'src/panels/GearClosetPanel.delete-tombstones.tests.js',
    ],
    note: 'Write-ahead: the tombstone is recorded BEFORE the request, so an app closed mid-flight ' +
      'cannot have the item repainted by the next boot fetch; a refused delete clears it again.',
  },
  {
    id: 'gear-closet-replay',
    label: 'Gear Closet — offline queue replay confirms the delete',
    kind: 'keyed-read',
    record: { key: 'td_gear_closet_tombstones', owner: 'src/stores/gearClosetStore.mjs', shared: true, ttl: '7d' },
    writes: [
      { file: 'src/panels/GearClosetPanel.mjs', marker: "registerHandler('gear_item_delete'" },
    ],
    read: [
      { file: 'src/panels/GearClosetPanel.mjs', marker: '_clearDeleteTombstones([payload.name])' },
    ],
    tests: ['src/panels/GearClosetPanel.delete-tombstones.tests.js'],
    note: 'The replay is the delete\'s last chance to be confirmed: the tombstone survives a ' +
      'TRANSPORT failure and is cleared by the answer, so a queued delete stops hiding the name ' +
      'only once the server has answered.',
  },
  {
    id: 'gear-closet-store',
    label: 'Gear Closet — the shared record owner (store)',
    kind: 'record-owner',
    record: { key: 'td_gear_closet_tombstones', owner: 'src/stores/gearClosetStore.mjs', shared: true, ttl: '7d' },
    writes: [
      { file: 'src/stores/gearClosetStore.mjs', marker: 'function addTombstones(names)' },
      { file: 'src/stores/gearClosetStore.mjs', marker: 'function clearTombstones(names)' },
    ],
    read: [
      { file: 'src/stores/gearClosetStore.mjs', marker: 'function readTombstones()' },
      { file: 'src/stores/gearClosetStore.mjs', marker: 'function hasTombstone(name)' },
    ],
    tests: [
      'src/stores/gearClosetStore.tombstones.tests.js',
      'src/stores/pendingDeletes.tests.js',
    ],
    note: 'Delegates to the shared helper (window.PendingDeletes) and keeps only what is its own: ' +
      'the key, the TTL, the local-closet void rule and the mutation epoch.',
  },
  {
    id: 'discovery-bulk',
    label: 'Discovery — delete / bulk delete of landmarks',
    kind: 'keyed-read',
    record: { key: 'td_discovery_dismissed', owner: 'src/panels/DiscoveryPanel.mjs', shared: true, ttl: 'none (no server row to confirm)' },
    writes: [
      { file: 'src/panels/DiscoveryPanel.mjs', marker: '_dismissPlaces(removed)' },
      { file: 'src/panels/DiscoveryPanel.mjs', marker: 'function _dismissPlaces(places)' },
      { file: 'src/panels/DiscoveryPanel.mjs', marker: '_bulkDelete(ids)' },
    ],
    read: [
      { file: 'src/panels/DiscoveryPanel.mjs', marker: 'var dismissed = _readDismissed();' },
      { file: 'src/panels/DiscoveryPanel.mjs', marker: 'if (dismissed[approxKey]) continue;' },
    ],
    tests: ['src/panels/DiscoveryPanel.dismissed.tests.js'],
    note: 'The feed merge adds only NEW spots, and a deleted spot is absent locally, so it reads ' +
      'as new. Keyed by the merge\'s OWN approx cell; written with the prune, never cleared by a ' +
      'later fetch (there is nothing to confirm), kept across Clear all.',
  },
  {
    id: 'favourites-single',
    label: 'Favourites — single delete',
    kind: 'queue-filter',
    record: { key: 'td_fav_pending_sync', owner: 'src/panels/FavouritesPanel.mjs', shared: false, ttl: 'until replayed' },
    writes: [
      { file: 'src/panels/FavouritesPanel.mjs', marker: "_addPendingChange('delete', placeId)" },
      { file: 'src/panels/FavouritesPanel.mjs', marker: 'function _deletePlace(placeId, callback)' },
    ],
    read: [
      { file: 'src/panels/FavouritesPanel.mjs', marker: 'function _withoutPendingDeletes(places)' },
      { file: 'src/panels/FavouritesPanel.mjs', marker: '_allPlaces = _withoutPendingDeletes(members);' },
    ],
    tests: ['src/panels/FavouritesPanel.pending-sync.tests.js'],
    note: 'The queue is a payload queue (deletes to REPLAY), not a keyed record — deliberately NOT ' +
      'folded into the shared helper. Its read half is registered here so the cross-surface ' +
      'property holds where the storage shape differs.',
  },
  {
    id: 'favourites-batch',
    label: 'Favourites — bulk delete',
    kind: 'queue-filter',
    record: { key: 'td_fav_pending_sync', owner: 'src/panels/FavouritesPanel.mjs', shared: false, ttl: 'until replayed' },
    writes: [
      { file: 'src/panels/FavouritesPanel.mjs', marker: "_addPendingChange('delete', id)" },
      { file: 'src/panels/FavouritesPanel.mjs', marker: 'function _deletePlacesBatch(ids, callback)' },
    ],
    read: [
      { file: 'src/panels/FavouritesPanel.mjs', marker: 'function _withoutPendingDeletes(places)' },
      { file: 'src/panels/FavouritesPanel.mjs', marker: '_allPlaces = _withoutPendingDeletes(members);' },
    ],
    tests: ['src/panels/FavouritesPanel.pending-sync.tests.js'],
    note: 'Same read half as the single delete; the boot drain (_retrySync(true)) exists because ' +
      '"online" was the queue\'s only trigger and a failure that happened while online had no event ' +
      'to wait for.',
  },
  {
    id: 'saved-locations-bulk',
    label: 'Saved Locations dialog — bulk delete (restore-on-failure)',
    kind: 'restore-on-failure',
    record: null,
    writes: [
      { file: 'src/views/DialogSavedLocation.html', marker: '_doBulkDelete(names) {' },
      { file: 'src/views/DialogSavedLocation.html', marker: 'this._doBulkDelete(names);' },
    ],
    read: [
      { file: 'src/views/DialogSavedLocation.html', marker: 'const restore = removedItems.filter(p => failedSet.has(p.name));' },
      { file: 'src/views/DialogSavedLocation.html', marker: 'this.state.items = restore.concat(this.state.items);' },
    ],
    tests: ['src/views/DialogSavedLocation.bulk-delete.tests.js'],
    note: 'The dialog persists its own prune, so the protection is a snapshot: rows the server ' +
      'refused are re-inserted from removedItems and re-saved — without it the loss was local and ' +
      'permanent until some later refetch happened to run.',
  },
  {
    id: 'logic-tuner-bulk-delete',
    label: 'Logic Tuner — bulk delete rules (retired fragment)',
    kind: 'retired',
    retired: true,
    record: null,
    writes: [
      { file: 'src/components/logicTuner/logicTuner.html', marker: 'window.globalBulkDeleteRules = function' },
    ],
    read: [
      { file: 'src/components/logicTuner/logicTuner.html', marker: 'if (successKeys.indexOf(key) === -1) return;' },
    ],
    // NO `tests` entry, and that is the correction rather than a gap. The suite
    // that exercised this fragment went when the fragment did: the gate refuses a
    // DECLARED test file that is absent (markerProblems), so keeping the
    // declaration green meant keeping a dead file alive. The class it proved is
    // still covered by the SURVIVING suite for the same defect — a resolve is not
    // a delete, so only server-confirmed keys may lose their row
    // (src/views/DialogSavedLocation.bulk-delete.tests.js) — and the retirement
    // itself is pinned by js/api.service.tests.js.
    tests: [],
    note: 'The fragment is RETIRED (no built artifact contains it; js/api.service.tests.js pins its ' +
      'deletion), and its suite was retired with it. Registered because the defect class was found ' +
      'here: a resolve is not a delete, so only server-confirmed keys may lose their row — the class ' +
      'stays covered by the surviving dialog suite (see `tests`).',
  },
  {
    id: 'all-gear-manager-bulk-action',
    label: 'All Gear Manager — legacy bulk action bar',
    kind: 'known-gap',
    record: null,
    writes: [
      { file: 'src/components/AllGearManager.html', marker: 'globalBulkAction(' },
      { file: 'src/components/gearClosetDialogs.mjs', marker: 'function globalBulkAction(action)' },
    ],
    read: [],
    tests: ['src/components/AllGearManager.dispatch.tests.js'],
    note: 'KNOWN GAP (recorded in the audit ledger, not hidden here): the bar ignores the delete ' +
      'handler\'s per-name `missing`, so a name the server did not remove can read as deleted. Its ' +
      'fix belongs to the All Gear Manager retirement decision, not to this sweep. The closet\'s own ' +
      'paths stay protected by their tombstones while this one is open.',
  },
  {
    id: 'trip-logs-deleteMany',
    label: 'Trip logs repository — server-only delete',
    kind: 'server-only',
    record: null,
    writes: [
      { file: 'src/repositories/TripLogsRepository.mjs', marker: 'async deleteMany(filter = {})' },
      { file: 'src/repositories/TripLogsRepository.mjs', marker: '.deleteMany(this._scopeFilter(filter));' },
    ],
    read: [],
    tests: [],
    note: 'Server-side collection delete with no optimistic browser list to protect (the journal ' +
      'audit records that this layer currently has no live driver). Nothing paints from a cache ' +
      'after this call, so there is no read half to check — stated here rather than left silent.',
  },
  {
    id: 'server-gear-items-bulk-delete',
    label: 'Server RPC — gear library bulk delete',
    kind: 'server-only',
    record: null,
    writes: [
      { file: 'server/rpc/gear-items.js', marker: 'collection.deleteMany({ userId, name: { $in: names } })' },
    ],
    read: [],
    tests: [
      'server/rpc/gear-items.tests.js',
      'server/rpc/gear-items.delete-race.tests.js',
    ],
    note: 'One guarded server-side delete (the parallel per-name race is why this exists). The ' +
      'client-side read half is the closet tombstone entry above; this call itself prunes nothing ' +
      'the browser can repaint.',
  },
  {
    id: 'server-push-token-deletes',
    label: 'Server — push token removal (unregister + stale-token cleanup)',
    kind: 'server-only',
    record: null,
    writes: [
      { file: 'server/api/push-notifications.service.mjs', marker: 'deleteMany(filter)' },
      { file: 'server/api/push-notifications.service.mjs', marker: 'token: { $in: stale }' },
    ],
    read: [],
    tests: ['server/api/push-notifications.routes.tests.js'],
    note: 'Both deletes remove `push_tokens` ROWS, not user-visible records: unregister is the ' +
      'caller saying "stop sending to this device", and the stale bucket is dropped after FCM ' +
      'answered UNREGISTERED. The next read is a `find(... enabled: { $ne: false })`, so a ' +
      'deleted row simply cannot come back — there is no optimistic browser list to protect.',
  },
  {
    id: 'server-dead-bulk-branch',
    label: 'Server — retired bulk-delete branch',
    kind: 'retired',
    retired: true,
    record: null,
    writes: [
      { file: 'server/server.js', marker: 'bmCol.deleteMany({ userId, name: { $in: names } })' },
    ],
    read: [],
    tests: [],
    note: 'Inside an `if (false)` retired branch — there is no live path here. Registered so the ' +
      'sweep does not have to remember that.',
  },
  {
    id: 'account-deletion-wipe',
    label: 'Account deletion — idempotent user-data wipe',
    kind: 'account-wipe',
    record: null,
    writes: [
      { file: 'server/account-deletion.js', marker: 'deleteMany(entry.filter(userId))' },
      { file: 'server/account-deletion.js', marker: "collection('sessions').deleteMany(" },
    ],
    read: [],
    tests: ['server/account-deletion.tests.js'],
    note: 'The account boundary: deleteMany with a user filter is idempotent and followed by ' +
      'verifyUserDataDeleted(), so incompleteness is surfaced rather than claimed. No read half — ' +
      'the whole point is that nothing of this user remains to be painted.',
  },
  {
    id: 'rate-limit-store-reset',
    label: 'Server — rate-limit counter reset (operational)',
    kind: 'server-only',
    record: null,
    writes: [
      { file: 'server/rate-limit-store.js', marker: 'return collection.deleteMany({});' },
    ],
    read: [],
    tests: [],
    note: 'Operational reset of the shared rate_limits collection (all counters). Server-only; no client read half and no per-user record to keep from reappearing.',
  },
];

// ─── ANTI-NO-OP FLOORS ──────────────────────────────────────────────────────
// A sweep that matches nothing is not a clean tree; it is a broken detector.
// These floors are deliberately well below today's inventory (30 matches /
// 14 surfaces) so the gate never becomes a count that outlives its scanner.
export const MIN_SCANNED_MATCHES = 20;
export const MIN_SURFACES = 10;
export const MIN_READ_SURFACES = 6;
export const MIN_SHARED_RECORDS = 2;

/** Scan one file's text for delete-write seams. Line-oriented, 1-based. */
export function scanSourceText(file, text) {
  const out = [];
  const lines = String(text).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const re of DELETE_MARKERS) {
      const m = re.exec(line);
      if (m) out.push({ file, line: i + 1, token: m[0], text: line });
    }
  }
  return out;
}

/** Every declared marker in `writes`/`read` must still be present. */
export function markerProblems(surfaces, io) {
  const problems = [];
  for (const s of surfaces) {
    for (const role of ['writes', 'read']) {
      for (const decl of s[role] || []) {
        if (!io.exists(decl.file)) {
          if (s.retired) continue;
          problems.push(`${s.id}: ${role} file is missing — ${decl.file}`);
          continue;
        }
        const text = io.read(decl.file);
        if (text.indexOf(decl.marker) === -1) {
          problems.push(`${s.id}: ${role} marker has vanished — ${decl.file} no longer contains ` +
            `"${decl.marker}" (a lost read half is exactly how the next fetch undoes this delete)`);
        }
      }
    }
    for (const test of s.tests || []) {
      if (!io.exists(test)) problems.push(`${s.id}: regression test is missing — ${test}`);
    }
  }
  return problems;
}

/** Every scanned write seam must be claimed by a registered surface. */
export function coverageProblems(matches, surfaces) {
  const problems = [];
  for (const m of matches) {
    const covered = surfaces.some((s) =>
      (s.writes || []).some((d) => d.file === m.file && m.text.indexOf(d.marker) !== -1));
    if (!covered) {
      problems.push(`unregistered delete path — ${m.file}:${m.line} ("${m.token}"): register it in ` +
        `scripts/pending-deletes-registry.mjs with the READ HALF that keeps the next fetch from ` +
        `undoing it (or declare it server-only/retired with a reason)`);
    }
  }
  return problems;
}

/** Per-kind requirements — the registry cannot describe a half-built surface. */
export function registryShapeProblems(surfaces) {
  const problems = [];
  const seen = new Set();
  for (const s of surfaces) {
    const at = `surface "${s.id}"`;
    if (!s.id) problems.push('a surface has no id');
    else if (seen.has(s.id)) problems.push(`duplicate surface id "${s.id}"`);
    seen.add(s.id);
    if (!KINDS.has(s.kind)) problems.push(`${at}: unknown kind "${s.kind}"`);
    if (!s.label) problems.push(`${at}: no label`);
    if (!s.note || s.note.length < 30) {
      problems.push(`${at}: needs a note saying what its read half protects against (or why it needs none)`);
    }
    if (!Array.isArray(s.writes) || !s.writes.length) {
      problems.push(`${at}: no delete marker (the scanner cannot cover it)`);
    }
    const needsRead = ['keyed-read', 'queue-filter', 'record-owner', 'restore-on-failure'].includes(s.kind);
    if (needsRead && !(s.read || []).length) {
      problems.push(`${at}: kind "${s.kind}" prunes local state optimistically and MUST declare its read half`);
    }
    if (['keyed-read', 'queue-filter', 'record-owner'].includes(s.kind)) {
      if (!s.record || !s.record.key || !s.record.owner) {
        problems.push(`${at}: kind "${s.kind}" must name the storage record it uses`);
      }
    }
    if (s.kind === 'known-gap' && s.note.length < 80) {
      problems.push(`${at}: a known gap must state the gap and where it is tracked`);
    }
  }
  return problems;
}

/** The shared helper is the one implementation; the shell must load it first. */
export function helperProblems(surfaces, io) {
  const problems = [];
  if (!io.exists(HELPER.file)) {
    return [`the shared pending-delete helper is missing — ${HELPER.file}`];
  }
  const helperText = io.read(HELPER.file);
  if (helperText.indexOf(HELPER.createMarker) === -1) {
    problems.push(`the helper lost its factory — "${HELPER.createMarker}" not found`);
  }
  if (helperText.indexOf(HELPER.bridgeMarker) === -1) {
    problems.push(`the helper lost its window bridge — "${HELPER.bridgeMarker}" not found ` +
      `(the classic includes reach it through nothing else)`);
  }
  if (!io.exists(HELPER.shell)) {
    problems.push(`the shell is missing — ${HELPER.shell}`);
    return problems;
  }
  const shellText = io.read(HELPER.shell);
  const at = shellText.indexOf(HELPER.includeMarker);
  if (at === -1) {
    problems.push(`the shell no longer includes the helper — "${HELPER.includeMarker}"`);
  } else {
    for (const consumer of HELPER.beforeIncludes) {
      const consumerAt = shellText.indexOf(consumer);
      if (consumerAt === -1) {
        problems.push(`a helper consumer is no longer in the shell — "${consumer}"`);
      } else if (consumerAt < at) {
        problems.push(`the helper must load BEFORE "${consumer}" — the bridge does not exist yet ` +
          `at that point, and a missing bridge must throw rather than forget the deletes`);
      }
    }
  }
  // Shared records: the OWNER must build through the one implementation.
  const sharedOwners = new Set();
  for (const s of surfaces) {
    if (s.record && s.record.shared) sharedOwners.add(s.record.owner);
  }
  for (const owner of sharedOwners) {
    if (!io.exists(owner)) {
      problems.push(`shared record owner is missing — ${owner}`);
      continue;
    }
    if (io.read(owner).indexOf('window.PendingDeletes') === -1) {
      problems.push(`shared record owner ${owner} no longer constructs through window.PendingDeletes — ` +
        `a private second implementation is how two readers of one record start disagreeing`);
    }
  }
  return problems;
}

/** The anti-no-op floor. A detector that reads nothing is not a clean tree. */
export function floorProblems(matches, surfaces) {
  const problems = [];
  const readSurfaces = surfaces.filter((s) => (s.read || []).length > 0).length;
  const shared = surfaces.filter((s) => s.record && s.record.shared).length;
  if (matches.length < MIN_SCANNED_MATCHES) {
    problems.push(`the scan found ${matches.length} delete path(s), below the floor of ` +
      `${MIN_SCANNED_MATCHES} — the sweep has stopped matching, which is not the same as clean`);
  }
  if (surfaces.length < MIN_SURFACES) {
    problems.push(`the registry holds ${surfaces.length} surface(s), below the floor of ${MIN_SURFACES}`);
  }
  if (readSurfaces < MIN_READ_SURFACES) {
    problems.push(`only ${readSurfaces} surface(s) declare a read half, below the floor of ` +
      `${MIN_READ_SURFACES} — a registry of delete paths with no read halves checks nothing`);
  }
  if (shared < MIN_SHARED_RECORDS) {
    problems.push(`only ${shared} shared record(s), below the floor of ${MIN_SHARED_RECORDS} — the ` +
      `point of the gate is the SHARED record, not one surface's private one`);
  }
  return problems;
}
