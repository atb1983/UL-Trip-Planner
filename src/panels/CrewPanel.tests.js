/**
 * Unit tests for CrewPanel ordering logic.
 * ====================================================================
 * Tests the core data-ordering invariants that were found to be
 * broken during the Phase 138 PR-N cycle:
 *   1. Explorers must sort within themselves by sortOrder.
 *   2. Partners must sort within themselves by sortOrder.
 *   3. Concatenation: EXPLORERS FIRST, then partners — never interleaved.
 *   4. _moveMember boundary guards: explorers cannot move past the
 *      last explorer index, partners cannot move before the first
 *      partner index.
 *   5. Condensed strip shows explorers first, then partners (up to
 *      maxShow=6).
 *
 * Run with:    node src/panels/CrewPanel.tests.js
 *              npm test  (will run this alongside the existing suite)
 *
 * Uses the in-house SimpleTester to match the project's minimal-deps
 * test style (see gear-weight-estimates.tests.js).
 */

'use strict';

const fs = require('fs');
const path = require('path');

// ─── SimpleTester (in-house, matches the project's minimal-deps test style) ─

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

// ─── Pure test helpers (mirror CrewPanel's internal logic for testability) ──

var USER_MEMBER_ID = '__self__';

function _explorers(allMembers) {
  return allMembers.filter(function (m) { return m.type === 'explorer'; });
}
function _partners(allMembers) {
  return allMembers.filter(function (m) { return m.type === 'partner'; });
}

/**
 * Mirror of the group-boundary sort used in _buildHtml, _loadFromLocal,
 * and _loadMembers:
 *   Sort explorers within themselves, sort partners within themselves,
 *   then concatenate explorers FIRST.
 */
function _sortByGroup(allMembers) {
  var ex = _explorers(allMembers).sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
  var pt = _partners(allMembers).sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
  return ex.concat(pt);
}

/**
 * Mirror of _moveMember boundary guards:
 *   - Self member cannot move
 *   - Explorers cannot move past the last explorer index
 *   - Partners cannot move before the first partner index
 * Returns the resulting array (immutable — does not mutate input).
 */
function _applyMove(allMembers, idx, direction) {
  if (idx < 0 || idx >= allMembers.length) return allMembers;
  var member = allMembers[idx];
  var isPet = member.type === 'partner';
  var expCount = _explorers(allMembers).length;
  var lastExpIdx = expCount - 1;

  // Self member cannot be moved
  if (member.memberId === USER_MEMBER_ID) return allMembers;

  var newIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (newIdx < 0 || newIdx >= allMembers.length) return allMembers;

  // Boundary guards
  if (!isPet && newIdx > lastExpIdx) return allMembers;
  if (isPet && newIdx < expCount) return allMembers;

  // Perform the swap (matches _moveMember: swap in-place + update sortOrders)
  var result = allMembers.slice();
  var tmp = result[idx];
  result[idx] = result[newIdx];
  result[newIdx] = tmp;
  // Update sortOrders sequentially (mirrors _moveMember behavior)
  for (var i = 0; i < result.length; i++) { result[i].sortOrder = i; }
  return result;
}

/**
 * Mirror of _buildCondensedMembersStrip ordering: show up to maxShow
 * members, explorers first then partners, in sortOrder within each group.
 */
function _condensedOrder(allMembers, maxShow) {
  maxShow = maxShow || 6;
  var sorted = _sortByGroup(allMembers);
  var explorers = _explorers(sorted);
  var partners = _partners(sorted);
  var result = [];
  var shown = 0;
  for (var ei = 0; ei < explorers.length && shown < maxShow; ei++) { result.push(explorers[ei]); shown++; }
  for (var pj = 0; pj < partners.length && shown < maxShow; pj++) { result.push(partners[pj]); shown++; }
  return result;
}

// ─── Factory helpers ─────────────────────────────────────────────────────────

var _nextId = 1;
function makeExplorer(name, sortOrder, isSelf) {
  return { memberId: isSelf ? USER_MEMBER_ID : 'exp-' + (_nextId++), type: 'explorer', name: name, sortOrder: sortOrder != null ? sortOrder : 0 };
}
function makePartner(name, sortOrder) {
  return { memberId: 'prt-' + (_nextId++), type: 'partner', name: name, sortOrder: sortOrder != null ? sortOrder : 0 };
}
function resetIds() { _nextId = 1; }

// ─── Tests ──────────────────────────────────────────────────────────────────

async function runTests() {
  var tester = new SimpleTester();
  var ok = true;

  // ─── 1. Explorers sort within themselves by sortOrder ────────────────────
  await tester.group('explorers sort within themselves by sortOrder', (t) => {
    resetIds();
    var members = [
      makeExplorer('Charlie', 2),
      makeExplorer('Alice', 0, true),
      makeExplorer('Bob', 1),
    ];
    var sorted = _sortByGroup(members);
    var ex = _explorers(sorted);
    t.assert(ex.length === 3, '3 explorers in result');
    t.assert(ex[0].name === 'Alice', 'first explorer is Alice (sortOrder 0)');
    t.assert(ex[1].name === 'Bob', 'second explorer is Bob (sortOrder 1)');
    t.assert(ex[2].name === 'Charlie', 'third explorer is Charlie (sortOrder 2)');
  });

  // ─── 2. Partners sort within themselves by sortOrder ────────────────────
  await tester.group('partners sort within themselves by sortOrder', (t) => {
    resetIds();
    var members = [
      makePartner('Spot', 2),
      makePartner('Fido', 1),
      makePartner('Rex', 0),
    ];
    var sorted = _sortByGroup(members);
    var pt = _partners(sorted);
    t.assert(pt.length === 3, '3 partners in result');
    t.assert(pt[0].name === 'Rex', 'first partner is Rex (sortOrder 0)');
    t.assert(pt[1].name === 'Fido', 'second partner is Fido (sortOrder 1)');
    t.assert(pt[2].name === 'Spot', 'third partner is Spot (sortOrder 2)');
  });

  // ─── 3. Explorers always come before partners (the critical bug fix) ───
  await tester.group('explorers always come before partners regardless of sortOrder overlap', (t) => {
    resetIds();
    // Simulate the bug: a partner with sortOrder 0 added before an explorer
    // GLOBAL sort would put the partner FIRST — group-boundary sort fixes this.
    var members = [
      makeExplorer('Alice', 1, true),  // sortOrder 1
      makePartner('Rex', 0),            // sortOrder 0 (lower!)
      makeExplorer('Bob', 2),
    ];
    var sorted = _sortByGroup(members);
    t.assert(sorted.length === 3, '3 members in result');
    t.assert(sorted[0].type === 'explorer', 'index 0 is an explorer (not a partner)');
    t.assert(sorted[1].type === 'explorer', 'index 1 is an explorer');
    t.assert(sorted[2].type === 'partner', 'index 2 is a partner');
    t.assert(sorted[0].name === 'Alice', 'first member is Alice (explorer, sortOrder 1)');
    t.assert(sorted[1].name === 'Bob', 'second member is Bob (explorer, sortOrder 2)');
    t.assert(sorted[2].name === 'Rex', 'third member is Rex (partner, sortOrder 0)');
  });

  // ─── 4. Self member cannot move ─────────────────────────────────────────
  await tester.group('self member cannot move (left or right)', (t) => {
    resetIds();
    var members = [
      makeExplorer('You', 0, true),
      makeExplorer('Bob', 1),
    ];
    var afterLeft = _applyMove(members, 0, 'up');
    var afterRight = _applyMove(members, 0, 'down');
    t.assert(afterLeft[0].memberId === USER_MEMBER_ID, 'self still at index 0 after move left');
    t.assert(afterRight[0].memberId === USER_MEMBER_ID, 'self still at index 0 after move right');
  });

  // ─── 5. Explorer cannot move past last explorer index ───────────────────
  await tester.group('explorer cannot move past last explorer into partner territory', (t) => {
    resetIds();
    var members = [
      makeExplorer('Alice', 0, true),
      makeExplorer('Bob', 1),
      makePartner('Rex', 2),
    ];
    // Try to move Bob (index 1, last explorer) right (would go to index 2 = partner territory)
    var after = _applyMove(members, 1, 'down');
    t.assert(after[1].name === 'Bob', 'Bob stays at index 1 after move right (blocked by boundary)');
    t.assert(after[2].name === 'Rex', 'Rex stays at index 2 (blocked by boundary)');
  });

  // ─── 6. Partner cannot move before first partner index ──────────────────
  await tester.group('partner cannot move left into explorer territory', (t) => {
    resetIds();
    var members = [
      makeExplorer('Alice', 0, true),
      makeExplorer('Bob', 1),
      makePartner('Rex', 2),
    ];
    // Try to move Rex (index 2, first partner) left (would go to index 1 = explorer territory)
    var after = _applyMove(members, 2, 'up');
    t.assert(after[1].name === 'Bob', 'Bob stays at index 1 (blocked by boundary)');
    t.assert(after[2].name === 'Rex', 'Rex stays at index 2 after move left (blocked by boundary)');
  });

  // ─── 7. Explorer can move within explorer section ────────────────────────
  await tester.group('explorer can move right within explorer section', (t) => {
    resetIds();
    var members = [
      makeExplorer('Alice', 0, true),
      makeExplorer('Bob', 1),
      makeExplorer('Charlie', 2),
      makePartner('Rex', 3),
    ];
    // Move Bob (idx 1) right → swap with Charlie (idx 2)
    var after = _applyMove(members, 1, 'down');
    // After swap + re-sort: Alice(0), Charlie(1), Bob(2), Rex(3)
    t.assert(after[0].name === 'Alice', 'Alice at index 0');
    t.assert(after[1].name === 'Charlie', 'Charlie at index 1 (swapped up)');
    t.assert(after[2].name === 'Bob', 'Bob at index 2 (moved right)');
    t.assert(after[3].name === 'Rex', 'Rex still at index 3');
  });

  // ─── 8. Partner can move within partner section ─────────────────────────
  await tester.group('partner can move left within partner section', (t) => {
    resetIds();
    var members = [
      makeExplorer('Alice', 0, true),
      makePartner('Rex', 1),
      makePartner('Spot', 2),
    ];
    // Move Spot (idx 2) left → swap with Rex (idx 1)
    var after = _applyMove(members, 2, 'up');
    // After swap + re-sort: Alice(0), Spot(1), Rex(2)
    t.assert(after[0].name === 'Alice', 'Alice at index 0');
    t.assert(after[1].name === 'Spot', 'Spot at index 1 (moved left)');
    t.assert(after[2].name === 'Rex', 'Rex at index 2 (swapped down)');
  });

  // ─── 9. Condensed strip shows explorers first, then partners ─────────────
  await tester.group('condensed strip order: explorers first, then partners (up to maxShow=6)', (t) => {
    resetIds();
    var members = [
      makeExplorer('Alice', 0, true),
      makeExplorer('Bob', 1),
      makeExplorer('Charlie', 2),
      makePartner('Rex', 3),
      makePartner('Spot', 4),
    ];
    var condensed = _condensedOrder(members, 6);
    t.assert(condensed.length === 5, 'all 5 members shown (under maxShow=6)');
    t.assert(condensed[0].name === 'Alice', 'first is Alice (explorer)');
    t.assert(condensed[1].name === 'Bob', 'second is Bob (explorer)');
    t.assert(condensed[2].name === 'Charlie', 'third is Charlie (explorer)');
    t.assert(condensed[3].name === 'Rex', 'fourth is Rex (partner)');
    t.assert(condensed[4].name === 'Spot', 'fifth is Spot (partner)');
  });

  // ─── 10. Condensed strip respects maxShow with mixed groups ──────────────
  await tester.group('condensed strip: maxShow=3 shows 2 explorers + 1 partner', (t) => {
    resetIds();
    var members = [
      makeExplorer('Alice', 0, true),
      makeExplorer('Bob', 1),
      makePartner('Rex', 2),
      makePartner('Spot', 3),
    ];
    var condensed = _condensedOrder(members, 3);
    t.assert(condensed.length === 3, 'shows exactly 3 members');
    t.assert(condensed[0].type === 'explorer', 'first is explorer');
    t.assert(condensed[1].type === 'explorer', 'second is explorer');
    t.assert(condensed[2].type === 'partner', 'third is partner (not a 4th member)');
  });

  // ─── 11. Complex reorder: multiple moves preserve group boundaries ──────
  await tester.group('multiple reorders preserve group boundaries', (t) => {
    resetIds();
    var members = [
      makeExplorer('Alice', 0, true),
      makeExplorer('Bob', 1),
      makeExplorer('Charlie', 2),
      makePartner('Rex', 3),
      makePartner('Spot', 4),
    ];
    // Move Charlie right (idx 2 → 3) — should be blocked (boundary)
    var after1 = _applyMove(members, 2, 'down');
    t.assert(after1[2].name === 'Charlie', 'Charlie blocked at index 2');
    t.assert(after1[3].name === 'Rex', 'Rex stays at index 3');

    // Move Rex left (idx 3 → 2) — should be blocked (boundary)
    var after2 = _applyMove(members, 3, 'up');
    t.assert(after2[2].name === 'Charlie', 'Charlie stays at index 2');
    t.assert(after2[3].name === 'Rex', 'Rex blocked at index 3');

    // Move Bob right (idx 1 → 2, within explorers) — should succeed
    var after3 = _applyMove(members, 1, 'down');
    // After swap: Alice(0), Charlie(1), Bob(2), Rex(3), Spot(4)
    t.assert(after3[1].name === 'Charlie', 'Charlie moved up to index 1');
    t.assert(after3[2].name === 'Bob', 'Bob moved right to index 2');

    // Move Spot left (idx 4 → 3, within partners) — should succeed
    var after4 = _applyMove(after3, 4, 'up');
    // After swap: Alice(0), Charlie(1), Bob(2), Spot(3), Rex(4)
    t.assert(after4[3].name === 'Spot', 'Spot moved left to index 3');
    t.assert(after4[4].name === 'Rex', 'Rex swapped to index 4');
  });

  // ─── 12. _sortByGroup fixes cross-group sortOrder overlap (critical bug fix) ─────
  await tester.group('_sortByGroup fixes cross-group sortOrder overlap from stale cache', (t) => {
    resetIds();
    // Simulate stale localStorage data where sortOrders are interleaved across
    // groups (the original bug scenario). Global sort would produce:
    //   partner Rex(sO=0), partner Spot(sO=1), explorer Alice(sO=2)
    // Group-boundary sort must produce:
    //   explorer Alice(sO=0), partner Rex(sO=1), partner Spot(sO=2)
    var members = [
      makeExplorer('Alice', 2, true),  // sortOrder 2 (higher than partners!)
      makePartner('Rex', 0),            // sortOrder 0
      makePartner('Spot', 1),           // sortOrder 1
    ];
    var sorted = _sortByGroup(members);
    t.assert(sorted.length === 3, '3 members after sort');
    t.assert(sorted[0].type === 'explorer', 'index 0 is explorer (group boundary enforced)');
    t.assert(sorted[1].type === 'partner', 'index 1 is partner');
    t.assert(sorted[2].type === 'partner', 'index 2 is partner');
    t.assert(sorted[0].name === 'Alice', 'Alice (explorer) at index 0');
    t.assert(sorted[1].name === 'Rex', 'Rex (partner, sortOrder 0) at index 1');
    t.assert(sorted[2].name === 'Spot', 'Spot (partner, sortOrder 1) at index 2');
  });

  // ─── 13. _sortByGroup and condensed work with empty partners group ─────
  await tester.group('sortByGroup and condensedOrder work with no partners', (t) => {
    resetIds();
    var members = [
      makeExplorer('Alice', 0, true),
      makeExplorer('Bob', 1),
    ];
    var sorted = _sortByGroup(members);
    t.assert(sorted.length === 2, '2 members after sort');
    t.assert(sorted[0].type === 'explorer', 'index 0 is explorer');
    t.assert(sorted[1].type === 'explorer', 'index 1 is explorer');
    t.assert(_partners(sorted).length === 0, 'no partners');

    var condensed = _condensedOrder(members, 6);
    t.assert(condensed.length === 2, 'condensed shows 2 members');
    t.assert(condensed[0].type === 'explorer', 'condensed[0] is explorer');
    t.assert(condensed[1].type === 'explorer', 'condensed[1] is explorer');

    // Edge case: condensedOrder with very small maxShow
    var condensed2 = _condensedOrder(members, 1);
    t.assert(condensed2.length === 1, 'condensed(1) shows exactly 1 member');
    t.assert(condensed2[0].name === 'Alice', 'first explorer shown');
  });

  // ─── 14. Type-toggle re-render regression (2026-08) ──────────────────────
  // The Human↔Pet toggle used to re-render into a dead selector
  // (.inspector-subpanel-content), making the switch a silent no-op. It
  // must target the actual crew-edit sub-panel body.
  await tester.group('type toggle re-renders into the crew-edit sub-panel body (regression)', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'CrewPanel.mjs'), 'utf8');
    t.assert(src.indexOf('\'[data-subpanel="crew-edit"] .insp-subpanel-body\'') !== -1,
      'toggle re-render targets [data-subpanel="crew-edit"] .insp-subpanel-body');
    t.assert(!/document\.querySelector\(['"]\.inspector-subpanel-content['"]\)/.test(src),
      'dead .inspector-subpanel-content query removed from CrewPanel.mjs');
    t.assert(/role="radiogroup"/.test(src) && /aria-checked=/.test(src),
      'type toggle renders as a radiogroup with aria-checked (a11y)');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
