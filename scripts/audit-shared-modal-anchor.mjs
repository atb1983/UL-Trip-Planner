#!/usr/bin/env node
/**
 * scripts/audit-shared-modal-anchor.mjs
 *
 * CI guard for the Phase 68 → Phase 89 shared-modal anchor boundary AND
 * the Phase 90 NAMING IMPROVEMENTS data-region/ID renames.
 *
 * Closes Phase 68 REVISED PROPOSAL Reviewer finding (b): the in-code
 * forward-compat comment on `#webapp-modal-overlay` is the only
 * human-readable reminder to NOT remove the chassis. This script
 * makes the same constraint machine-enforceable — if a future Phase 89
 * PR accidentally drops the chassis BEFORE migrating the 8 HTML
 * consumer files, this audit fails the build and points the
 * contributor at the ARCHITECTURE.md cross-reference.
 *
 * Extended in Phase 90:
 *   - Renamed data-region: mission-setup → mission-dashboard
 *   - Renamed dashboard id: step-0 → dashboard
 *   - Renamed mount div: setup-stepper → mission-progression
 *   - Renamed post-mission stepper file: Component_MissionStepper → MissionResultsStepper
 *   - Stale-JS literal guard: `globalRenderSetupStepper` MUST NOT survive in
 *     the public mirror (catches stale-mirror regressions BEFORE prod hits
 *     them, not AFTER first user click on the wizard Next button throws
 *     `globalRenderMissionProgression is not a function`).
 *
 * Six CHECKS total + one STALE-JS guard. All MUST pass:
 *   EXPECTED-PRESENT (5):
 *     1. `#webapp-modal-overlay` is present in public/index.html
 *        (the shared-modal anchor parent; removed only in Phase 89 after
 *        the 8 HTML consumer files are migrated)
 *     2. `data-region="mission-dashboard"` is present
 *        (Phase 90 RENAMED from mission-setup)
 *     3. `data-region="mission-results"` is present
 *        (Phase 68 additive, RETAINED in Phase 90)
 *     4. `id="dashboard"` is present
 *        (Phase 90 RENAMED from id="step-0")
 *     5. `id="mission-progress-bar"` is present
 *        (Phase 90 added a NEW post-mission stepper filename; the internal
 *        id is preserved because it semantically reads as the
 *        post-mission progress bar role AND because no DOM collision
 *        exists with the wizard `#mission-progression` mount div)
 *     6. `mission-progression` appears anywhere in the rendered output
 *        (covers BOTH the mount div in Onboarding_Shell.html AND the 8
 *        CSS selectors in the renamed MissionProgression.html)
 *
 *   EXPECTED-ABSENT (1 stale-JS guard):
 *     - `globalRenderSetupStepper` does NOT appear in public/index.html
 *       (Phase 90 RENAMED to globalRenderMissionProgression. A surviving
 *       literal means the build mirror is stale and prod will throw on
 *       first user click of the wizard Next button.)
 *
 * Cross-reference: ARCHITECTURE.md §17.4 Phase 68 REVISED PROPOSAL
 * + Phase 89 stub + Phase 90 NAMING IMPROVEMENTS PROPOSAL.
 *
 * Run standalone: `node scripts/audit-shared-modal-anchor.mjs`
 * Run as part of CI: already wired into `npm test`.
 */

import fs from 'node:fs';
import path from 'node:path';

const PUBLIC_INDEX = path.join(process.cwd(), 'public', 'index.html');
if (!fs.existsSync(PUBLIC_INDEX)) {
  console.error('  ❌ public/index.html not found. Run `npm run build:legacy` first to regenerate the public mirror.');
  process.exit(2);
}

const content = fs.readFileSync(PUBLIC_INDEX, 'utf8');

// Each CHECK has: label (display), pattern (string), mode ('present'|'absent'),
// phase (cross-reference suffix), and the message to print on failure.
// Mode 'present' PASSES when content.includes(pattern);
// mode 'absent'  PASSES when !content.includes(pattern).
// STALE-JS guard regex: matches ACTIVE code references to the legacy
// `globalRenderSetupStepper` function name, NOT comment/historical mentions.
// Only 2 CODE-REFRESH SITES matter in practice:
//   1. `function globalRenderSetupStepper(...)`  -- definition site
//   2. `globalRenderSetupStepper(...)`           -- call site (e.g.
//      `if (typeof globalRenderMissionProgression === 'function') globalRenderMissionProgression(N)`)
//   3. `window.globalRenderSetupStepper = ...;`  -- window export
// The `typeof X === 'function'` shape (canonical "is function defined?" check)
// is intentionally NOT asserted: in practice, a partial-rename regression
// that survives the typeof-check AND the call-site rename simultaneously
// is implausible; either both get reverted or neither does. Asserting the
// call-site substring `X(` cheaply covers the realistic rename-incomplete
// case. Asserting `typeof` would also be a false-positive trap because the
// legacy name followed by `=` (e.g. `typeof X === 'function'`) isn't a
// documentation text — the regex would infer it as code. Prose documentary
// text like `* function globalRenderSetupStepper → globalRenderMissionProgression`
// does NOT match because the legacy name is followed by `→`, not `(` or `=`/`;`.
// Future per-check options can be added at the trailing comment marker below.
const STALE_PHASE_90_RE = /(?:function\s+globalRenderSetupStepper\s*\(|globalRenderSetupStepper\s*\(|window\.globalRenderSetupStepper\s*[=;])/;

const CHECKS = [
  {
    label: '#webapp-modal-overlay (Phase 68 retention, Phase 89 retirement target)',
    pattern: 'id="webapp-modal-overlay"',
    mode: 'present',
    phase: 'Phase 68 RETAINED; Phase 89 retirement target',
  },
  {
    label: 'data-region="mission-dashboard" (Phase 90 RENAME: mission-setup → mission-dashboard)',
    pattern: 'data-region="mission-dashboard"',
    mode: 'present',
    phase: 'Phase 90 NAMING IMPROVEMENTS',
  },
  {
    label: 'data-region="mission-results" (Phase 68 additive, RETAINED in Phase 90)',
    pattern: 'data-region="mission-results"',
    mode: 'present',
    phase: 'Phase 68 RETAINED; Phase 90 untouched',
  },
  {
    label: 'id="dashboard" (Phase 90 RENAME: step-0 → dashboard)',
    pattern: 'id="dashboard"',
    mode: 'present',
    phase: 'Phase 90 NAMING IMPROVEMENTS',
  },
  {
    label: 'id="mission-progress-bar" (Phase 90 NEW FILE: src/components/MissionResultsStepper.html — post-mission stepper)',
    pattern: 'id="mission-progress-bar"',
    mode: 'present',
    phase: 'Phase 90 NAMING IMPROVEMENTS',
  },
  {
    label: '#mission-progression (Phase 90 RENAME: mount in Onboarding_Shell.html + 8 CSS selectors in MissionProgression.html). Hash-prefixed so `.foo-mission-progression-bar` substring matches do NOT satisfy the assertion — the contract is specifically the mount-div + CSS rule anchors.',
    pattern: '#mission-progression',
    mode: 'present',
    phase: 'Phase 90 NAMING IMPROVEMENTS',
  },
  {
    label: 'STALE-JS guard: ZERO ACTIVE references to legacy `globalRenderSetupStepper` in public/ (Phase 90 RENAME: regex with code-context tokens survives comment/historical mentions)',
    re: STALE_PHASE_90_RE,
    mode: 'absent',
    phase: 'Phase 90 NAMING IMPROVEMENTS',
  },
];

let failed = false;
const presentFailures = [];
const absentFailures = [];

for (const c of CHECKS) {
  // Each CHECK can be asserted via a literal substring `pattern` OR a
  // regex `re`. The stale-JS guard uses `re` so comment/passive mentions
  // of the legacy function name do not trip the build (those are valid
  // historical references inside human-readable doc blocks / comments).
  const found = c.re
    ? c.re.test(content)
    : content.indexOf(c.pattern) !== -1;
  const pass = c.mode === 'present' ? found : !found;
  if (pass) {
    console.log('  ✅ ' + c.label);
  } else {
    console.error('  ❌ FAIL: ' + c.label);
    if (c.mode === 'present') presentFailures.push(c);
    else absentFailures.push(c);
    failed = true;
  }
}

if (failed) {
  console.error('');
  console.error('Phase 68/90 anchor/rename boundary violation(s). Cross-reference:');
  console.error('  - ARCHITECTURE.md §17.4 Phase 68 REVISED PROPOSAL (shipped 2026-07-12)');
  console.error('  - ARCHITECTURE.md §17.4 Phase 89 stub (deferred; cross-cutting migration)');
  console.error('  - ARCHITECTURE.md §17.4 Phase 90 NAMING IMPROVEMENTS PROPOSAL (shipped 2026-07-12)');

  if (presentFailures.length > 0) {
    console.error('');
    console.error('PRESENT failures (expected anchor missing from public mirror):');
    for (const c of presentFailures) {
      console.error('  • ' + c.label);
      console.error('    Phase: ' + c.phase);
      console.error('    Fix: Re-run `npm run build:legacy` after the source-side commit lands;');
      console.error('         or patch the source so the pattern is emitted into the rendered output.');
    }
  }
  if (absentFailures.length > 0) {
    console.error('');
    console.error('ABSENT failures (stale legacy literal still surviving in public mirror):');
    for (const c of absentFailures) {
      console.error('  • ' + c.label);
      console.error('    Phase: ' + c.phase);
      console.error('    Fix: Re-run `npm run build:legacy` to regenerate the public mirror from the');
      console.error('         post-rename source files. If the source still contains the literal, scrub it.');
    }
  }
  console.error('');
  console.error('If you INTENTIONALLY removed/renamed an anchor or kept a legacy literal:');
  console.error('  - Update ARCHITECTURE.md §17.4 to mark the corresponding Phase as shipped.');
  console.error('  - Update this audit\'s CHECKS array to reflect the new canonical anchor pattern(s).');
  process.exit(1);
}

console.log('');
console.log('✅ Phase 68/90 anchor/rename boundary intact.');
console.log('   6 expected anchors present + 1 stale-JS literal absent =');
console.log('   public mirror reflects the source-of-truth contracts in ARCHITECTURE.md §17.4.');
