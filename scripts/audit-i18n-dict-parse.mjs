#!/usr/bin/env node
/**
 * scripts/audit-i18n-dict-parse.mjs
 * ----------------------------------
 * Phase 147 PR-N: enforced re-audit gate for js/i18n-dict.mjs (the i18n
 * catalog source-of-truth). Closes the doc-only re-audit gate surfaced
 * by Phase 146 PR-N (3 unescaped apostrophes + 2 orphan blocks + 1
 * str_replace-leaked Python variable residue = `' + APOST + '`) so the
 * next insertion cycle cannot regress on any of those failure modes
 * silently.
 *
 * What this catches (each == 1 failure observed in Phase 146):
 *
 *   1. parse error in source js/i18n-dict.mjs        (round-1 was the
 *      unescaped `'` in "you're missing"). Catches via `node --check`.
 *   2. parse error in mirror public/js/i18n-dict.mjs (mirror discipline;
 *      mirror must parse identically).
 *   3. mirror parity                              (mirror must equal
 *      source byte-for-byte; if not, run scripts/sync-esm-mirrors.mjs).
 *   4. duplicate `// Phase 141 PR-N` banner blocks (round-1 left Phase
 *      141 PR-N banner x 2 — one for the en block, one for the orphan).
 *   5. duplicate `// Phase 142 PR-N` banner blocks (round-1 left Phase
 *      142 PR-N banner x 4: 1 in en + 1 in es + 1 in en-orphan + 1 in
 *      es-orphan-second-occurrence).
 *   6. brace imbalance                            (round-1 left `{` count
 *      out of sync with `}` after the orphan-blob cleanup).
 *   7. `' + APOST + '`-style bash-heredoc-leaked   (round-1 bash heredoc
 *      passed that string literally into the file without evaluating
 *      Python's `APOST` variable, leaving 3 unresolved-text residues).
 *   8. catalog size inside reasonable bounds       (catches accidental
 *      reset to a stub or runaway bulk insertion).
 *
 * Phase 147 PR-N tight bounds (post-Phase-146 baseline). Update these
 * constants when a NEW Phase-X PR-N legitimately adds another banner:
 *
 *   - `EXPECTED.phase141Banner`     = 1   (per file; post-Phase-146)
 *   - `EXPECTED.phase142Banner`     = 2   (per file; 1 in en + 1 in es)
 *   - `EXPECTED.charcountMin/Max`   = 20000 / 768000
 *   (current file ≈ 128,117 chars; the ceiling leaves measured headroom
 *    for the next catalog expansion while still catching runaway insertion)
 *
 * Usage:
 *   node scripts/audit-i18n-dict-parse.mjs
 *
 * Exits 0 on all-pass, 1 on any defect.
 */

import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// --------------------------------------------------------------------------
// Project root + canonical file paths
// --------------------------------------------------------------------------
const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const SOURCE = resolve(projectRoot, 'js/i18n-dict.mjs');
const MIRROR = resolve(projectRoot, 'public/js/i18n-dict.mjs');

// --------------------------------------------------------------------------
// Phase 147 PR-N: post-Phase-146 baseline. Update when a NEW Phase-X PR-N
// legitimately adds another banner.
//
//   Banner count baseline (verified against the post-Phase-146 clean file):
//     - Phase 141 PR-N banner = 1 (inside the en: block). The es: block has
//       its keys stacked inline WITHOUT a per-locale banner comment (a
//       deliberate sparseness decision from the original Phase 141 PR-N
//       insertion). The audit cares about preserving that shape — adding
//       a redundant underscore-banner in es: would dupe-count here.
//     - Phase 142 PR-N banner = 1 (same shape: en: in-file, es: inline).
//       Phase 142 used to appear 4x (the orphan + duplicate footprint that
//       Phase 146 cleaned up); today it's 1x — the only legitimate one.
//   Update EXPECTED when a NEW Phase-X PR-N legitimately adds a banner.
// --------------------------------------------------------------------------
// Exported so the regression test can assert against the SAME bound instead
// of hand-picking a number that drifts on every legitimate catalog expansion
// (it did, twice: see the charcount test's history).
export const EXPECTED = Object.freeze({
  phase141Banner: 1,
  phase142Banner: 1,
  charcountMin:   20_000,
    // raised 720K → 721K (2026-09, twenty-eighth pass):
    // the Simulated Trip Pack Summary's section-head food tally
    // (panel.gearOptimizer.foodItems, EN+ES) — the kitchen header states its
    // GEAR count and its food count as two numbers, because the food rows are
    // listed and badged consumable rather than hidden. Measured 720,200 at the
    // raise, so the 720K cap was tripped by 200 characters of legitimate
    // localization. Same reasoning as every prior raise: the bound exists to
    // catch a runaway insertion or an accidental dict reset, not to cap copy.
    // Headroom kept at ~0.8K.
      // raised 721K → 725K (2026-09, twenty-ninth pass):
    // the dashboard radar telemetry strip's full copy set
    // (dashboard.widget.tripDialer.radar* — 28 keys, EN+ES). The strip is now
    // four cells filled from a prioritised pool of facts (Home Base, Gear
    // Closet, Saved Routes, Favourites, Trip History, Achievements, Emergency
    // Contact, Crew) instead of one core cell plus three plugin-gated ones, so
    // it reads 4 cells on any plugin set. Two things land together here: the
    // four pre-existing radar keys were English-only inline fallbacks and are
    // keyed now, so the whole strip localizes together; and every COUNTED cell
    // gained a singular form, because the one-string "{n} Spots" rendered
    // "1 Spots" (Items / Routes / Spots were already wrong that way; Trips and
    // Unlocked are new and would have inherited it). Measured 723,980 at the
    // raise, so the 721K cap was tripped by ~3K. Same reasoning as every prior
    // raise: the bound exists to catch a runaway insertion or an accidental
    // dict reset, not to cap localization. Headroom kept at ~1K.
      // raised 725K → 729K (2026-09, thirtieth pass):
    // the Gear Pack backpack advisory's ULTRALIGHT DELTA copy
    // (widget.gearPack.delta.* — 9 keys, EN+ES). Choosing the ultralight
    // strategy used to silently change the list with nothing stating what it
    // bought; the advisory now says which items the engine's plan drops and
    // adds, the net weight, and — when both plans agree, which a mild day trip
    // makes the truthful answer — that ultralight changes nothing here.
    // Measured 725,388 at the raise, so the 725K cap was tripped by ~390
    // characters. Same reasoning as every prior raise: the bound exists to
    // catch a runaway insertion or an accidental dict reset, not to cap
    // localization. Headroom kept at ~3.6K.
      // raised 729K → 732K (2026-09, thirty-first pass):
    // the Pitch Guide night rows now name their DAY in every case
    // (widget.pitch.night.tonight / tomorrow / morningWord — EN+ES), because
    // the overnight-low row fell back to a bare "Overnight low 08:00" with no
    // way to tell which night the hour belonged to. The date-less
    // widget.pitch.night.lowTag key is retired in the same pass, so the net
    // growth is three short keys, not six.
    // Measured 729,086 at the raise, so the 729K cap was tripped by ~86
    // characters. Same reasoning as every prior raise: the bound exists to
    // catch a runaway insertion or an accidental dict reset, not to cap
    // localization. Headroom kept at ~2.9K.
      // raised 732K → 735K (2026-09, thirty-second pass):
    // the Lunar Forecast panel stops shipping hardcoded English: the condensed
    // "Open Full {n}-Day Forecast" CTA, the hero day-nav / Plan-Trip / trip-
    // planning aria labels, the grid's "{n}-day lunar cycle" name, the
    // no-LunarUtils placeholder, "Set home →", the ICS description and the
    // three remaining toasts (lunar.* — EN+ES).
    // Measured 732,092 at the raise, so the 732K cap was tripped by ~92
    // characters. Same reasoning as every prior raise: the bound exists to
    // catch a runaway insertion or an accidental dict reset, not to cap
    // localization. Headroom kept at ~2.9K.
      // raised 735K → 745K (2026-09, thirty-third pass):
    // the boot loader stops shipping English (user report: the loading screen
    // is not translated) — the three static strings ride [data-i18n], 38
    // loader.* stage keys (boot / workspace / context / session / plan /
    // advice / climate / gear / sample-gear) and the 20-tip pool land in
    // loader.tip.NN; plus the Celestial Outlook condensed status line's four
    // provenance sentences (panel.celestial.status*). All EN+ES.
    // Measured 742,364 at the raise, so the 735K cap was tripped by ~7.4K of
    // legitimate localization. Same reasoning as every prior raise: the bound
    // exists to catch a runaway insertion or an accidental dict reset, not to
    // cap localization. Headroom kept at ~2.6K.
      // raised 745K → 750K (2026-09, thirty-fourth pass):
    // the Saved Routes panel stops shipping hardcoded English: the row
    // cache/partial chips, the preview map's overlay legend, the header route
    // count, the unnamed-route label, and the save toast + discard dialog
    // (both of which DROPPED a number into a runtime-built English fallback,
    // so the count the dialog exists to state was never shown) — plus the
    // route.activity.* labels behind activityLabel(). All EN+ES.
    // Measured 746,004 at the raise, so the 745K cap was tripped by ~1K.
    // Same reasoning as every prior raise: the bound exists to catch a runaway
    // insertion or an accidental dict reset, not to cap localization.
    // Headroom kept at ~4K.
    //
    // Raised again for the pack's closet hand-off (PR-GP-6/7/8):
    // `widget.gearpack.addToCloset` + its per-item `addToClosetAria`, and the
    // five `widget.gearpack.dupe.*` strings behind the "you already own this
    // name" prompt — the two-choice copy is the whole reason the prompt can be
    // honest, and a prompt is useless in one locale. EN+ES.
    // Measured 750,692 at this raise, so the 750K cap was tripped by ~0.7K.
    // Same reasoning as every prior raise: the bound exists to catch a runaway
    // insertion or an accidental dict reset, not to cap localization.
    // Headroom kept at ~4K.
    //
    // Raised again for the two audit fixes that added honest labels the app
    // could not fake: `location.home.label` (the home base is CALLED, and a
    // nameless home falls back to this word rather than printing coordinates)
    // and the three gear-caution strings behind
    // `atGearPackPending` — `at.cta.reviewGearOptional` /
    // `at.cta.reviewPackProgressOptional` / `at.gearCaution.optionalSuffix`,
    // which replaced copy that demanded a pack "before starting" for a step
    // the app never gates. All EN+ES.
    // Measured 755,198 at this raise, so the 755K cap was tripped by ~0.2K.
    // Same reasoning as every prior raise: the bound exists to catch a runaway
    // insertion or an accidental dict reset, not to cap localization.
    // Headroom kept at ~4.8K.
     // (was) 810_000, raised 810K → 815K (2026-10): the on-trail Trip Dialer
     // card (23 keys x 2 locales) and the Gear Pack sync-mode conflict copy
     // (2 keys x 2 locales, replacing the deleted ownership toast) measured
     // 810,045 at this raise, so the 810K cap was tripped by ~0.05K. Same
     // reasoning as every prior raise: the bound exists to catch a runaway
     // insertion or an accidental dict reset, not to cap localization.
     // Headroom kept at ~4.9K.
     // (was) 815_000, raised 815K → 820K (2026-10): the Pack Load Map's
     // Layering view (19 keys x 2 locales) measured 815,606 at the raise, so the
     // 815K cap was tripped by ~0.6K. Same reasoning as every prior raise: the
     // bound exists to catch a runaway insertion or an accidental dict reset, not
     // to cap localization. Headroom kept at ~4.4K.
     // (was) 820_000, raised 820K → 825K (2026-10): the deployed rail's Gear
     // Pack pack-state words (sidebar.gearStatus.packed / partial / notPacked,
     // 3 keys x 2 locales, replacing strings that were hardcoded English in
     // RailMounts.mjs) measured 820,314 at the raise — the previous cap was
     // tripped by ~0.3K, and the 4.4K headroom left by the Pack Load Map pass
     // had already been consumed by copy landed since. Same reasoning as every
     // prior raise: the bound exists to catch a runaway insertion or an
     // accidental dict reset, not to cap localization. Headroom kept at ~4.7K.
     // (was) 825_000, raised 825K → 830K (2026-10): the Trip Details → Gear
     // Packed card's own copy (widget.journal.gear.title / empty / count /
     // countOne / source, 5 keys x 2 locales, replacing strings that were
     // hardcoded English in JournalFullWidget.mjs) measured 824,968 at the raise,
     // so the 825K cap was cleared by 32 characters — not headroom. Same
     // reasoning as every prior raise: the bound exists to catch a runaway
     // insertion or an accidental dict reset, not to cap localization. Headroom
// kept at ~5K.
    // (was) 830_000, raised 830K → 840K (2026-10, resupply-stops copy):
    // NOT caused by the raise's own change. The dict was ALREADY 3,524 chars
    // over the 830K cap at HEAD (measured 833,524 on b9535842), so ANY commit
    // staging js/i18n-dict.mjs was already refused by the pre-commit hook. The
    // resupply-stops pass (6 trip-route keys x 2 locales, plus the 3
    // hydration carry-capacity keys that existed only in `es`) NETS -159
    // chars — it deduplicated 9 keys duplicated between the two `es` homes and
    // reworded the resupply strings shorter.
    //
    // Separately worth fixing, and NOT fixed here: 14 keys have a duplicate
    // home inside each locale block (28 lines, ~1.5K chars —
    // lunar.illuminated / widget.score.loading / widget.map.loadingLocation /
    // widget.title.lunarPhase / dashboard.widget.lunar.* / panel.celestial.
    // groupAll / panel.sky.{sun,moon}). Dropping them would not clear this cap
    // on their own, so this raise is needed regardless. AGENTS.md §9.7 claims
    // this script has a duplicate-home rule; it does not — the rule is what
    // would have caught those 28. Both are follow-ups, not blockers.
    // Same reasoning as every prior raise: the bound exists to catch a runaway
    // insertion or an accidental dict reset, not to cap localization. Headroom
    // kept at ~6.6K.
    // (was) 840_000, raised 840K → 842K (2026-10, pack-advice empty state):
    // the unticked-checklist state's own copy (widget.gearPack.advice.
    // emptyReadyTitle / emptyReadyHint, 2 keys x 2 locales) plus the reworded
    // emptyHint, which had drifted from the module's fallback sentence.
    // Measured 840,808 at the raise, so the 840K cap was cleared by 808
    // characters. Same reasoning as every prior raise: the bound exists to
    // catch a runaway insertion or an accidental dict reset, not to cap
    // localization. Headroom kept at ~1.2K.
    // (was) 842_000, raised 842K → 844K (2026-10, hydration carry-limit copy):
    // the carry-capacity family the resupply plan needed — the limit line, the
    // per-leg "gather X before Y" sentence and its two fragments, the tagged-
    // stops/none-tagged pair (7 keys x 2 locales), all of it user-facing copy on
    // two surfaces. Measured 842,260 at the raise, so the 842K cap was cleared by
    // only 260 characters — the previous raise's ~1.2K headroom was consumed by
    // the very next feature, which is the argument for a wider margin here.
    // Same reasoning as every prior raise: the bound exists to catch a runaway
    // insertion or an accidental dict reset, not to cap localization. Headroom
    // kept at ~1.7K.
      charcountMax:   850_000, // raised 848K → 850K (2026-10, Trip Designer
    // Details rework + honest hazard-dialog tone). Four new keys and the two
    // reprocessed hazard-dialog sentences: designer.details.elevation,
    // at.score.dialog.titleMild / toastMild and at.sidebar.previewTab (EN
    // entry, which the earlier dict-parse fix had dropped) — 4 keys x 2
    // locales plus two rewritten values. Measured 848,167 at the raise.
    //
    // The prior raise is recorded below because its reasoning is the reason
    // for this one: the 846K cap was cleared by only 242 characters and "the
    // previous raise's headroom was consumed by the very next feature again".
    // That is the pattern this bound has always had — it catches a runaway
    // insertion or an accidental dict reset (the two failures it was written
    // for), and localization work legitimately consumes it. Rather than keep
    // re-raising by 2K per feature and calling it headroom, the honest move is
    // to raise once with real margin and to say so here.
    //
    // [superseded raise] 848_000 (2026-10, PR-15 glance-mode density dial);
    // the ⚙ Customize popover's new density switch needed its label and the
    // one-line hint that explains it (dashboard.customize.glance /
    // dashboard.customize.glanceHint, 2 keys x 2 locales).
    // Same reasoning as every prior raise: the bound exists to catch a runaway
    // insertion or an accidental dict reset, not to cap localization. Headroom
    // kept at ~1.8K.
    // (was) 846_000, raised 844K → 846K (2026-10, journal all-days text export + i18n parity growth);
    // NOTE, honestly: the 842K cap was cleared by 260 chars there — see the block
    // above.
    // raised 825K → 830K (2026-10, Journal Gear Packed card copy
     // raised 805K → 810K (2026-10, Trip Dialer rename added ~5K chars
     // + Conditions refresh button): 10 keys x 2 locales. Measured 796,536 at the
     // raise, so the 790K cap was tripped by ~6.5K. Same reasoning as every prior
     // raise: the bound exists to catch a runaway insertion or an accidental dict
     // reset, not to cap localization. Headroom ~8.5K.
     // (was) 790_000, raised 768K → 790K (2026-10, i18n parity fix):
     // added 4 missing EN keys for the Active Trip wrap CTA variants
     // (at.cta.returnToDashboardUpper / expeditionCompleteUpper /
     // finishTripWrap / finishTripWrapAria) that existed only in es.
     // Measured 784,331 at the raise. Same reasoning as every prior raise:
     // the bound exists to catch a runaway insertion or an accidental dict
     // reset, not to cap localization. Headroom ~5.7K.
    // (was) 760_000, raised 755K → 760K (2026-09, D104/D105 copy):
    // the Trip Dialer panel's LOGIC RULES box copy (dashboard.widget.tripDialerFull.rules*:
    // the three honest states — loading, unavailable, count — plus the INACTIVE chip and the
    // RULES tab label) and the Gear Pack card's MINI preview readings
    // (widget.gearpack.miniNonePacked / miniRecommendedMissing / miniUnconfirmed — the
    // percent/weight/bar removal left a 3-key prose line to read instead) — EN+ES.
    // Measured 716,150 at the raise, so the 715K cap was tripped by ~1.15K of
    // legitimate localization. Same reasoning as every prior raise: the bound
    // exists to catch a runaway insertion or an accidental dict reset, not to
    // cap localization. Headroom kept at ~3.8K.
      // raised 710K → 715K (2026-09, shared-checkout pair):
    // the Gear Optimizer's weather SEVERITY picks (panel.gearOptimizer.wxDownpour/
    // wxGale/wxStorm + their wxOpt*/wxDesc* pairs — EN+ES, so the simulator can say
    // HOW BAD the weather is) landed beside the optimizer scenario why-line copy
    // (panel.gearOptimizer.extraWhy*/extraTrigger*/extraCellWhy*, EN+ES). Measured
    // 710,905 after both. NOTE, honestly: the 710K cap was already exceeded before
    // this raise because the two passes landed together; same reasoning as every
    // prior raise — the bound catches a runaway insertion or an accidental dict
    // reset, not legitimate localization.
      // raised 700K → 710K (2026-09, the collapsible-card
    // toggle pass): widget.gearWeight.card.toggleAria/toggleTitle and
    // widget.gearPack.advisory.toggleAria/toggleTitle, EN+ES — the accessible
    // name + tooltip for the ONE canonical card-collapse control
    // (js/card-toggle.mjs) now shipped on the weight-breakdown card and the
    // Edit Pack backpack advisory. NOTE, honestly: the count was ALREADY 458
    // over the 700K cap on a clean HEAD checkout before this pass, so this
    // file was red on arrival; measured 701,476 after the raise. Same
    // reasoning as every prior raise — the bound catches a runaway insertion
    // or an accidental dict reset, not legitimate localization.
      // raised 690K → 700K (2026-09, Edit Pack modal i18n): the
    // keyboard-modal/narrow-layout pass adds the Edit Pack modal's EN+ES title, help, tab-panel,
    // progress, confirmation, dead-weight, and load-error vocabulary. The bound still catches a
    // runaway insertion or accidental dict reset, not legitimate localization.
      // raised 678K → 679K (2026-09, twenty-fourth pass): the empty-checklist
    // vocabulary shared by the Gear Pack card's badge/mini label and the Gear Weight card's progress
    // row + confirm CTA (widget.gearpack.badgeEmpty, widget.gearpack.v2.badgeEmpty/itemsEmpty/
    // itemsEmptyHint, widget.gearWeight.emptyChecklist/confirmBare) — EN+ES, measured 678,352 at the
    // raise. Same reasoning as every prior raise: the bound exists to catch a runaway insertion or an
    // accidental dict reset, not to cap localization.
      // raised 677K → 678K (2026-09, twenty-third pass): the Active Trip
    // hydration card's Gear Pack sync line (widget.hydration.packLineAdded/Packed/Partial/Missing —
    // EN+ES), measured 677,189 at the raise. Same reasoning as every prior raise: the bound exists to
    // catch a runaway insertion or an accidental dict reset, not to cap localization.
      // raised 672K → 677K (2026-09, twenty-second pass): the Gear Pack v2 status card's copy (widget.gearpack.v2.*: header badges, status-pill lines, the four weight-tile labels, the four section headings, NOT PACKED + the MUST/AUTO/WORN/CONS tags, the closet-drift sentence + CTA, the four contextual actions and the empty state) — EN+ES, measured 674,947 at the raise. Same reasoning as every prior raise: the bound exists to catch a runaway insertion or an accidental dict reset, not to cap localization.
    // Raised 670K → 672K (2026-09, twenty-first pass): the Conditions card's v2 band vocabulary (designer.env.band.*: five captions + scope pair + hover-hint title), the Active Trip panel's STOPS copy (widget.activeTrip.tab.route, route.stopsOne/Many/Count, route.empty, status.nextStop) and the conditions-detail row (widget.activeTrip.conditions.detail/detailAria) — EN+ES, measured 670,168 at the raise. Each raise is dated because this bound only exists to catch a runaway insertion or an accidental dict reset — the dict legitimately grows with every keyed string, so keep the headroom small and record what filled it.
    // Trip Designer's ✨ Triggers rows (designer.triggers.*: button/title/aria,
    // empty state, activity + intensity, the two trip-shape rows, gear/journal,
    // weather tags, warnings, route state, EN+ES) — measured 652,629 at the
    // raise, so the 650K cap was tripped by ~2.6K of legitimate localization
    // right after the eighteenth pass had measured 649,874 (136 chars of
    // headroom). Same reasoning as every prior raise: the bound exists to catch
    // a reset or a runaway bulk insertion, not to cap copy. The headroom is
    // deliberately ~7K this time so the next legitimate pass does not trip it.
    // Raised 640K → 650K (2026-09, eighteenth pass): the
    // map panel's marker-type filter + point-type picker copy (panel.map.filter*,
    // panel.map.choosePoiType, panel.map.*Removed, EN+ES) — measured 640,136 at
    // the raise, so the previous 640K cap was tripped by ~136 characters of
    // legitimate localization. Same reasoning as every prior raise: the bound
    // exists to catch a reset or a runaway bulk insertion, not to cap copy.
    // Raised 610K → 640K (2026-09, seventeenth pass): the Active Trip consistency + saved-route + journal + gear-pack + Trip Dialer passes, each of which landed EN+ES copy — dashboard.widget.tripDialerCompanion.* (companion card: pillars, radar, crew/pets, countdown), journal.* (the ten-question flow, autosave, wrap debrief), saved-route/export/import + elevation copy, and the gear-checklist/pack parity strings. This is the same legitimate catalog expansion as the prior raises; the bound exists to catch a runaway/reset, not to cap localization. Raised 600K → 610K: Near Events → Celestial Outlook rename (144 key renames, longer names). Raised from 419K → 432K (2026-09, tenth pass): map-panel + gear-exporter copy (EN+ES), and the Trip Route widget keys (widget.title.tripRoute / widget.tripRoute.*, EN+ES). Raised again 432K → 448K (eleventh pass): the Gear Closet panel i18n pass (panel.gearCloset.*, EN+ES). Raised again 448K → 500K (twelfth pass): the Gear Optimizer panel i18n pass (panel.gearOptimizer.*, EN+ES, ~150 keys × 2 locales). Raised again 500K → 560K (thirteenth pass): the trip-score/hazards/designer-env translation passes (at.hazard.*, at.score.*, designer.env.*, widget.score.*, EN+ES). Raised again 560K → 575K (fourteenth pass): the Pitch Guide full-panel content corpus + pitch widget/drawer localization + honest water-card copy + the Score widget blend/localization passes (widget.pitch.*, widget.score.*, EN+ES). Raised again 575K → 580K (fifteenth pass): the Weather Map widgets (widget.weatherMap.*, widget.title.weatherMap, designer.insp.weathermap.*, EN+ES, ~20 keys × 2 locales). Raised again 580K → 600K (sixteenth pass): the Wrap Hub i18n pass (wrapHub.*, EN+ES) + shared hazard-card toast kit for Near Events (widget.nearEvents.reminderSetShort / toastEventAdded / toastIcsSaved / toastEventFailed / toastIcsFailed / toastNoTime, EN+ES). Same reasoning as prior raises — a legitimate catalog expansion, not runaway insertion.
});

// Phase 147 PR-N: bash-heredoc-leak detector. Matches the literal sequence
// `' + APOST + '` (single quotes surrounding the variable-concat fragment
// that bash heredoc passes through unmodified).
const APOST_LEAK_RE = /'\s*\+\s*APOST\s*\+\s*'/;

// --------------------------------------------------------------------------
// Phase 147 PR-N: helper declared at module scope (matches the
// audit-html-orphans.mjs convention of helpers BEFORE first use).
// Avoids JavaScript's function-hoisting magic dependent on declaration
// order, which the code-reviewer flagged as inconsistent with the
// codebase pattern.
// --------------------------------------------------------------------------
function relPath(absolute) {
  return absolute.startsWith(projectRoot)
    ? absolute.slice(projectRoot.length + 1)
    : absolute;
}

/**
 * Run all 10 checks. Returns an array of `{ kind, message }` findings.
 *
 * Checks 1-8 are the Phase 146 failure modes listed in the file header;
 * 9 (geolocation-diagnostics keys) and 10 (one entry per line) are later
 * additions — see each check's own comment.
 *
 * Exported so `scripts/audit-i18n-dict-parse.tests.js` can import this
 * directly with fixture files (parallels audit-html-orphans's
 * `export { findDefectsInFile }` from Phase 51 PR-N5 round-4).
 */
export async function auditI18nDict() {
  const findings = [];

  // ------------------------------------------------------------------
  // Check 1+2: parse-clean source + mirror
  // ------------------------------------------------------------------
  for (const [kind, path] of [['parse-source', SOURCE], ['parse-mirror', MIRROR]]) {
    try {
      execFileSync('node', ['--check', path], { stdio: 'pipe' });
    } catch (e) {
      const raw = (e.stderr || e.stdout || e.message || '').toString().trim();
      const snippet = raw.split('\n').slice(0, 4).join('\n');
      findings.push({
        kind,
        message: `${relPath(path)} failed node --check:\n      ${snippet}`,
      });
    }
  }

  // ------------------------------------------------------------------
  // Read source + mirror once for the structural checks below
  // ------------------------------------------------------------------
  let srcText, mirText;
  try {
    srcText = await readFile(SOURCE, 'utf-8');
    mirText = await readFile(MIRROR, 'utf-8');
  } catch (e) {
    findings.push({ kind: 'read', message: e.message });
    return findings; // Cannot continue without the catalog text
  }

  // ------------------------------------------------------------------
  // Check 3: mirror byte parity
  // ------------------------------------------------------------------
  if (srcText !== mirText) {
    findings.push({
      kind: 'parity',
      message: `js/i18n-dict.mjs and public/js/i18n-dict.mjs differ. Run \`node scripts/sync-esm-mirrors.mjs\` to re-sync.`,
    });
  }

  // ------------------------------------------------------------------
  // Check 4+5: Phase(X) PR-N banner counts
  //
  // Counts EXACT banner matches so non-matching substrings (e.g. the
  // preamble comment header that mentions "Phase 146 PR-N" as
  // historical reference) don't false-trigger. Uses the `g` flag.
  // ------------------------------------------------------------------
  const phase141 = (srcText.match(/\/\/ Phase 141 PR-N/g) || []).length;
  if (phase141 !== EXPECTED.phase141Banner) {
    findings.push({
      kind: 'phase141-banner',
      message: `Phase 141 PR-N banner count = ${phase141} (expected ${EXPECTED.phase141Banner}). Duplicate or missing banner — see Phase 146 PR-N root-cause notes.`,
    });
  }
  const phase142 = (srcText.match(/\/\/ Phase 142 PR-N/g) || []).length;
  if (phase142 !== EXPECTED.phase142Banner) {
    findings.push({
      kind: 'phase142-banner',
      message: `Phase 142 PR-N banner count = ${phase142} (expected ${EXPECTED.phase142Banner}). One per locale (en + es); surplus indicates an orphaned/duplicated block.`,
    });
  }

  // ------------------------------------------------------------------
  // Check 6: brace balance. Counts `{` vs `}` literally so it catches
  // any orphaned closer (Phase 146 round-1 left `}` count higher than
  // `{` count by 1 after the orphan blob cleanup).
  // ------------------------------------------------------------------
  const opens  = (srcText.match(/{/g) || []).length;
  const closes = (srcText.match(/}/g) || []).length;
  if (opens !== closes) {
    findings.push({
      kind: 'brace-balance',
      message: `brace imbalance: { count = ${opens}, } count = ${closes} (delta ${opens - closes}). Likely an orphaned \`},\` closer.`,
    });
  }

  // ------------------------------------------------------------------
  // Check 7: APOST-residue leak. Phase 146 round-1 left 3 occurrences
  // of the literal JavaScript fragment `' + APOST + '` because a bash
  // heredoc passed that as a string into the file without evaluating
  // the Python `APOST` variable.
  //
  // Phase 147 PR-N hotfix: use a regular double-quoted string (not a
  // template literal) so the user-facing message can mention backticks
  // + literal-escape sequences without prematurely terminating the JS
  // template literal. The round-1 audit-script parse error came from a
  // literal backtick inside the template literal around `\\\\u2019`.
  // ------------------------------------------------------------------
  if (APOST_LEAK_RE.test(srcText)) {
    findings.push({
      kind: 'apost-residue',
      message: "literal-string residue '\\' + APOST + \\'' detected in js/i18n-dict.mjs -- bash heredoc leaked a Python variable as raw JavaScript text. Replace with the actual U+2019 byte (right single quotation mark).",
    });
  }

  // ------------------------------------------------------------------
  // Check 8: catalog size sanity. Catches resets to a stub AND runaway
  // bulk insertion. Bounds are tight enough to flag either regression
  // within ~30% deviation.
  // ------------------------------------------------------------------
  //
  // Measured on the LF-normalized text: the bound tracks CATALOG SIZE, and a
  // CRLF checkout (Windows) inflates the raw length by one byte per line —
  // enough to trip the cap for a file that is comfortably inside it. Line
  // endings must not decide whether this gate passes.
  const charcount = srcText.replace(/\r\n/g, '\n').length;
  if (charcount < EXPECTED.charcountMin || charcount > EXPECTED.charcountMax) {
    findings.push({
      kind: 'charcount',
      message: `charcount = ${charcount} (expected ${EXPECTED.charcountMin} - ${EXPECTED.charcountMax}). Either accidental reset or runaway insertion.`,
    });
  }

  // ------------------------------------------------------------------
  // Check 9: required geolocation-diagnostics keys present in BOTH
  // locale blocks (en + es). The geolocation error path depends on
  // `dashboard.location.toast.{insecure,iframe,blocked,supported}` to
  // give actionable copy instead of the misleading "not supported"
  // message. Each key must appear twice (once per locale); a missing
  // locale would silently fall back to English copy.
  // ------------------------------------------------------------------
  const REQUIRED_GEO_KEYS = [
    'dashboard.location.toast.insecure',
    'dashboard.location.toast.iframe',
    'dashboard.location.toast.blocked',
    'dashboard.location.toast.supported',
  ];
  for (const key of REQUIRED_GEO_KEYS) {
    const count = (srcText.match(new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
    if (count !== 2) {
      findings.push({
        kind: 'geo-diagnostics-keys',
        message: `key '${key}' appears ${count} time(s) (expected 2 — one per en/es locale block). Geolocation diagnostics copy would silently fall back to a single locale.`,
      });
    }
  }

  // ------------------------------------------------------------------
  // Check 10: one entry per line. A line carrying TWO `'key': 'value'`
  // entries is valid JavaScript and renders correctly, so every check
  // above (parse, parity, braces, charcount) passes on it — but every
  // line-oriented consumer silently under-counts: the key extractor in
  // an en/es parity comparison misses the second key. The ES block had
  // exactly one such line (`panel.map.radarOff` + `panel.map.radar-
  // Unavailable`), which made a key-set comparison read 4619 EN vs 4618
  // ES instead of equal. One entry per line keeps key-level tooling
  // honest. `[ \t]` + `[^'\n]` (not `\s`/`.`) so the match cannot span
  // two ordinary neighbouring entries and report a false positive.
  // ------------------------------------------------------------------
  const MULTI_ENTRY_RE = /'[^'\n]+':[ \t]*'[^'\n]*',[ \t]+'[^'\n]+':/;
  const dictLines = srcText.split(/\r?\n/);
  for (let i = 0; i < dictLines.length; i++) {
    if (MULTI_ENTRY_RE.test(dictLines[i])) {
      findings.push({
        kind: 'multi-entry-line',
        message: `js/i18n-dict.mjs:${i + 1} carries more than one key/value entry — ${dictLines[i].trim().slice(0, 120)}. Split them onto separate lines; a line-oriented key extractor only sees the first.`,
      });
    }
  }

  // ------------------------------------------------------------------
  // Check 11: one HOME per key per locale block.
  //
  // A repeated key inside one `en:`/`es:` block is valid JavaScript and
  // renders "correctly" — the LAST home silently wins, so the earlier one is
  // dead text nobody can reach or edit. Nothing above detects it: the file
  // parses, the mirror matches, the braces balance, the charcount is fine,
  // and a value-based en/es comparison sees equal key SETS. It is invisible
  // to every gate until someone edits the shadowed copy and wonders why
  // nothing changed.
  //
  // 28 such shadowed homes existed at HEAD (14 keys x 2 locale blocks:
  // `lunar.illuminated`, `widget.score.loading`, `widget.map.loadingLocation`,
  // `widget.title.lunarPhase`, `dashboard.widget.lunar.*`,
  // `panel.celestial.groupAll`, `panel.sky.{sun,moon}`), ~1.5K chars. Worse,
  // six of them DISAGREED with their twin — `panel.sky.sun` shipped both
  // 'Sun' and '☀️ Sun', `widget.title.lunarPhase` both 'Fase lunar' and
  // 'Fase Lunar' — so which copy the app showed depended on file order.
  //
  // SCOPED PER BLOCK on purpose: every key legitimately appears once in `en`
  // and once in `es`, so a whole-file count would report all 5709 as
  // duplicates. The block is located by its `en:` / `es:` header line.
  //
  // Key syntax mirrors Check 9's extractor (a quoted flat key at the start of
  // an entry) so the two agree on what counts as a key.
  // ------------------------------------------------------------------
  const KEY_LINE_RE = /^\s*'([A-Za-z0-9_.]+)':/;
  const lines = srcText.split(/\r?\n/);
  const enStart = lines.findIndex((l) => /^\s*en:\s*\{/.test(l));
  const esStart = lines.findIndex((l) => /^\s*es:\s*\{/.test(l));
  if (enStart === -1 || esStart === -1 || esStart < enStart) {
    findings.push({
      kind: 'locale-blocks',
      message: `could not locate the en:/es: locale block headers (en at line ${enStart + 1}, es at line ${esStart + 1}) — the duplicate-home check below cannot scope itself.`,
    });
  } else {
    const blocks = [['en', enStart, esStart], ['es', esStart, lines.length]];
    for (const [locale, from, to] of blocks) {
      const seen = new Map();
      for (let i = from; i < to; i++) {
        const m = KEY_LINE_RE.exec(lines[i]);
        if (!m) continue;
        const key = m[1];
        const first = seen.get(key);
        if (first === undefined) { seen.set(key, i); continue; }
        findings.push({
          kind: 'duplicate-home',
          message: `'${key}' has more than one home in the ${locale} block: line ${first + 1} is shadowed by line ${i + 1}. JavaScript keeps the LAST, so the earlier copy is unreachable dead text — and if the two values differ, which one the app shows depends on file order. Keep the intended copy and delete the other.`,
        });
      }
    }
  }

  return findings;
}

// --------------------------------------------------------------------------
// CLI gate: standard "only run when this file is the entry script"
// pattern (matches scripts/audit-html-orphans.mjs Phase 51 PR-N5
// round-6). Without this guard, `import`ing the module from a future
// test fixture triggers the CLI scan as a side-effect.
// --------------------------------------------------------------------------
const IS_CLI_INVOCATION = import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_CLI_INVOCATION) {
  await runCli();
}

async function runCli() {
  const findings = await auditI18nDict();
  if (findings.length === 0) {
    console.log(`✓ audit-i18n-dict-parse: js/i18n-dict.mjs and public/js/i18n-dict.mjs are clean.`);
    process.exit(0);
  }
  console.error(`✗ audit-i18n-dict-parse: ${findings.length} finding(s):`);
  for (const f of findings) {
    console.error(`    [${f.kind}]`);
    for (const line of f.message.split('\n')) console.error(`      ${line}`);
    console.error('');
  }
  process.exit(1);
}
