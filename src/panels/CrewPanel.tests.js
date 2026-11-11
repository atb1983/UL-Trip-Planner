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

// Mirrors CrewPanel._assetUrl: same-origin absolute URLs normalize back to
// root-relative paths (portable storage), external URLs pass through, and
// encoding is idempotent (existing %XX sequences are never re-encoded).
function _assetUrlMirror(url, origin) {
  var value = String(url || '').trim();
  if (!value) return value;
  if (/^(?:data:|blob:)/i.test(value)) return value;
  if (/^https?:/i.test(value)) {
    try {
      var parsed = new URL(value);
      // pathname is already percent-encoded; do not re-encode.
      if (parsed.origin === origin) return parsed.pathname + parsed.search;
    } catch (_) {}
    return value;
  }
  if (value.charAt(0) !== '/') value = '/' + value;
  return value.replace(/%(?![0-9a-fA-F]{2})|[^a-zA-Z0-9\-._~!$&'()*+,;=:@/?%]/g, function (ch) {
    return ch === '%' ? '%25' : encodeURIComponent(ch);
  });
}

// Mirrors CrewPanel._toAbsoluteAssetUrl: local paths become fully-qualified
// URLs; external URLs pass through untouched.
function _toAbsoluteAssetUrlMirror(path, origin) {
  var value = String(path || '').trim();
  if (!value || /^(?:https?:|data:|blob:)/i.test(value)) return value;
  try {
    return new URL(value, origin).href;
  } catch (_) {
    return value;
  }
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

  await tester.group('avatar asset URL normalization', (t) => {
    const origin = 'https://app.tripdialed.test';
    const abs = origin + '/assets/svg/adventure%20crew/robot/adventure%20crew%20-%20robot%2010.svg';
    t.assert(_assetUrlMirror(abs, origin) === '/assets/svg/adventure%20crew/robot/adventure%20crew%20-%20robot%2010.svg',
      'same-origin absolute URLs normalize back to root-relative paths');
    t.assert(_assetUrlMirror('https://external.example/img.png', origin) === 'https://external.example/img.png',
      'external absolute URLs are preserved');
    t.assert(_assetUrlMirror('data:image/svg+xml;base64,xxx', origin) === 'data:image/svg+xml;base64,xxx',
      'data: URLs are preserved');
    t.assert(_assetUrlMirror('assets/svg/a b.svg', origin) === '/assets/svg/a%20b.svg',
      'relative paths get a leading slash and URL encoding');
    t.assert(_assetUrlMirror('/assets/svg/adventure%20crew/robot/a.svg', origin) === '/assets/svg/adventure%20crew/robot/a.svg',
      'already-encoded paths are left untouched (idempotent — %20 never becomes %2520)');
    t.assert(_assetUrlMirror(_assetUrlMirror('/assets/svg/adventure crew/a b.svg', origin), origin) === '/assets/svg/adventure%20crew/a%20b.svg',
      'applying _assetUrl twice yields the same result as once');
    t.assert(_toAbsoluteAssetUrlMirror('/assets/svg/a b.svg', origin) === origin + '/assets/svg/a%20b.svg',
      'local paths become fully-qualified URLs for the URL field');
    t.assert(_toAbsoluteAssetUrlMirror('https://external.example/img.png', origin) === 'https://external.example/img.png',
      'external URLs stay external when randomizing');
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
  tester.assert(source.includes("else if (typeof window.globalShowConfirmDialogV2 === 'function')") &&
    source.includes("window.globalShowConfirmDialogV2({"),
    'crew delete falls back to the canonical globalShowConfirmDialogV2 when the legacy delete modal is unavailable');
  tester.assert(source.includes('id="edit-cancel-btn"') && source.includes('Cancel — discard form changes'),
    'member editor exposes a cancel action that does not save');
  tester.assert(source.includes("cancelBtn.addEventListener('click', function () {") &&
    source.includes('window.globalRightInspector.closeSubPanel()'),
    'edit cancel dismisses the edit overlay (reveals detail/panel) instead of closing the inspector');
  tester.assert(source.includes("ring.setAttribute('title', isActive ? _t('panel.crew.active', 'Active') : _t('panel.crew.inactive', 'Away'))"),
    'the active-ring title is localized on runtime toggle (no hardcoded Active/Away)');
  tester.assert(source.includes("var activeRings = slotEl.querySelectorAll('.cv2-active-ring');") &&
    source.includes("if (e.key !== 'Enter' && e.key !== ' ') return;"),
    'the active-ring switch is keyboard-operable (Enter/Space toggles)');
  tester.assert(source.includes('Dismiss the edit overlay instead of closing the whole inspector') &&
    source.includes('window.globalRightInspector.closeSubPanel();\n            if (returnToDetail)'),
    'save dismisses the edit overlay (keeps the crew full panel open, refreshes detail)');
  tester.assert(source.includes('Fail closed: never delete without a confirmation dialog.') &&
    source.includes("_t('panel.crew.toast.deleteUnavailable', 'Delete confirmation unavailable.')"),
    'crew delete always requires a confirmation dialog (no silent fallback)');
  tester.assert(source.includes('var targetImages = targetIsPet ? RANDOM_DOGS : RANDOM_IMAGES;') &&
    source.includes("var currentEmoji = targetIsPet ? '🐕' : '👤';"),
    'switching member type resets the avatar source and emoji to that type');
  tester.assert(source.includes('var resetRole = targetPresets[Math.floor(Math.random() * targetPresets.length)].name;') &&
    source.includes('role: resetRole,'),
    'switching Human↔Pet resets the role to a target-type preset (not carried over)');
  tester.assert(source.includes("var images = isPet ? RANDOM_DOGS : RANDOM_IMAGES;") &&
    source.includes("imgUrl: _toAbsoluteAssetUrl(images[Math.floor(Math.random() * images.length)]),"),
    'new members always pre-fill a random avatar image (human → RANDOM_IMAGES, pet → RANDOM_DOGS)');
  tester.assert(source.includes('background-image:url(\\\'') ||
    /background-image:url\(' \+ _assetUrl\(_escAttr\(avatarUrl\)\)/.test(source),
    'the pre-filled random image renders in the avatar preview via _assetUrl');
  tester.assert(source.includes('function _toAbsoluteAssetUrl') && source.includes('new URL(value, window.location.origin).href'),
    'the random-photo picker fills the field with a fully-qualified URL');
  tester.assert(source.includes('urlInput.value = _toAbsoluteAssetUrl(arr[Math.floor(Math.random() * arr.length)]);'),
    'the random button inserts an absolute asset URL');
  tester.assert(source.includes('parsed.origin === window.location.origin'),
    'same-origin URLs normalize back to root-relative paths on save');

  // Condensed hero is the quiet digest, not the full banner squeezed into the
  // rail: no subtitle/divider, four stat facts (not five capsules), and the
  // live-update hooks stay in the same order.
  const condensedHero = source.slice(
    source.indexOf("html += '<div class=\"sheet-condensed\">'"),
    source.indexOf('// ═══ FULL VIEW')
  );
  tester.assert(condensedHero.includes('cv2-hero cv2-hero--condensed') &&
    !condensedHero.includes('cv2-hero-subtitle') &&
    !condensedHero.includes('cv2-hero-divider'),
    'condensed hero is a digest (no subtitle or divider)');
  tester.assert((condensedHero.match(/class="cv2-hero-pill/g) || []).length === 4,
    'condensed hero shows exactly four stat facts instead of five pills');
  const activePill = "<span class=\"cv2-hero-pill\"><strong>' + activeCount";
  tester.assert(condensedHero.includes(activePill) &&
    condensedHero.indexOf(activePill) < condensedHero.indexOf('cv2-hero-pill--weight'),
    'condensed hero keeps the active-count first pill and weight hook for live updates');
  tester.assert(condensedHero.includes('id="crew-condensed-plan-trip"'),
    'condensed hero keeps its Plan Trip action');

  const crewCss = fs.readFileSync(path.join(__dirname, 'CrewPanel.css'), 'utf8');
  tester.assert(/\.cv2-hero--condensed\{[^}]*flex-direction:column/.test(crewCss) &&
    /\.cv2-hero--condensed \.cv2-hero-stats\{[^}]*flex-wrap:wrap/.test(crewCss) &&
    /\.cv2-hero--condensed \.cv2-plan-btn\{[^}]*min-height:44px/.test(crewCss),
    'condensed hero stacks title/stats and keeps a 44px Plan Trip target');

  process.exitCode = tester.report() ? 0 : 1;
})();
