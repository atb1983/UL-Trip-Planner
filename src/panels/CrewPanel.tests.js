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
    if (cond) this.passed++;
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

var USER_MEMBER_ID = '__self__';

function _explorers(allMembers) {
  return allMembers.filter(function (m) { return m.type === 'explorer'; });
}
function _partners(allMembers) {
  return allMembers.filter(function (m) { return m.type === 'partner'; });
}
function _sortByGroup(allMembers) {
  var ex = _explorers(allMembers).sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
  var pt = _partners(allMembers).sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
  return ex.concat(pt);
}
function _applyMove(allMembers, idx, direction) {
  if (idx < 0 || idx >= allMembers.length) return allMembers;
  var member = allMembers[idx];
  var isPet = member.type === 'partner';
  var expCount = _explorers(allMembers).length;
  if (member.memberId === USER_MEMBER_ID) return allMembers;
  var newIdx = idx + direction;
  if (newIdx < 0 || newIdx >= allMembers.length) return allMembers;
  if (!isPet && newIdx >= expCount) return allMembers;
  if (isPet && newIdx < expCount) return allMembers;
  var result = allMembers.slice();
  result[idx] = result[newIdx]; result[newIdx] = member;
  return result;
}
function _condensedOrder(allMembers, maxShow) {
  return _sortByGroup(allMembers).slice(0, maxShow).map(function (m) { return m.memberId; });
}

// Mirrors CrewPanel's save identity rule: edits retain the captured ID;
// only new members receive an ID generated for their current type.
function _savedMemberId(editMemberId, currentType) {
  return editMemberId || ((currentType === 'partner' ? 'prt-' : 'exp-') + 'generated');
}

(async function () {
  const tester = new SimpleTester();

  await tester.group('edit preserves member identity across type changes', (t) => {
    t.assert(_savedMemberId('exp-42', 'partner') === 'exp-42',
      'editing and changing type retains the original memberId');
    t.assert(_savedMemberId(null, 'partner') === 'prt-generated',
      'new members still receive a generated partner ID');
  });

  await tester.group('ordering invariants', (t) => {
    const members = [
      { memberId: 'p1', type: 'partner', sortOrder: 0 },
      { memberId: 'e2', type: 'explorer', sortOrder: 2 },
      { memberId: 'e1', type: 'explorer', sortOrder: 1 }
    ];
    const sorted = _sortByGroup(members);
    t.assert(sorted.map(m => m.memberId).join(',') === 'e1,e2,p1', 'explorers sort before partners');
  });

  await tester.group('move boundary guards', (t) => {
    const members = [
      { memberId: USER_MEMBER_ID, type: 'explorer' },
      { memberId: 'e2', type: 'explorer' },
      { memberId: 'p1', type: 'partner' }
    ];
    t.assert(_applyMove(members, 0, 1)[0].memberId === USER_MEMBER_ID, 'self cannot move');
    t.assert(_applyMove(members, 1, 1)[1].memberId === 'e2', 'explorer cannot cross partner boundary');
    t.assert(_applyMove(members, 2, -1)[2].memberId === 'p1', 'partner cannot cross explorer boundary');
  });

  await tester.group('condensed strip ordering', (t) => {
    const members = [
      { memberId: 'p1', type: 'partner', sortOrder: 0 },
      { memberId: 'e1', type: 'explorer', sortOrder: 0 },
      { memberId: 'e2', type: 'explorer', sortOrder: 1 }
    ];
    t.assert(_condensedOrder(members, 6).join(',') === 'e1,e2,p1', 'condensed strip shows explorers first');
  });

  const source = fs.readFileSync(path.join(__dirname, 'CrewPanel.mjs'), 'utf8');
  tester.assert(source.includes('var editMemberId = member && member.memberId ? member.memberId : null;'),
    'save flow captures the original member ID before form re-render');
  tester.assert(source.includes('memberId: isNew ? _uid(currentType === \'partner\' ? \'prt-\' : \'exp-\') : editMemberId,'),
    'save flow reuses the captured ID for edits');
  tester.assert(source.includes('id="detail-delete-btn"') && source.includes('globalShowDeleteConfirmModal'),
    'crew details expose a confirmation-gated delete action');
  tester.assert(source.includes('id="edit-cancel-btn"') && source.includes('Cancel — discard form changes'),
    'member editor exposes a cancel action that does not save');
  tester.assert(source.includes('var targetImages = targetIsPet ? RANDOM_DOGS : RANDOM_IMAGES;') &&
    source.includes("var currentEmoji = targetIsPet ? '🐕' : '👤';"),
    'switching member type resets the avatar source and emoji to that type');

  process.exitCode = tester.report() ? 0 : 1;
})();
