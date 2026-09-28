/**
 * src/services/GearLogicService.mjs — Phase 20 migration (classic script → ESM).
 *
 * Replaces GearLogicService.js (the pre-migration classic script loaded
 * into the VM via loadScripts()). The classic .js file was deleted as
 * part of the migration — zero browser consumers (no `<script
 * src="GearLogicService.js">` anywhere in the public/ tree; consumers
 * are all server-side via the `gear-logic` RPC domain handler).
 *
 * Migration changes from the classic .js (aside from `const` → `export const`):
 *
 *   1. Bare `ServiceRegistry.getGearRepository()` → direct
 *      `globalThis.GearRepositoryInstance.getXxxValues()` reads.
 *      The Phase-18 ServiceRegistry bridge (server.js ~line 1272) is
 *      retained for the OTHER classic-script consumers
 *      (MissionPlanner.js, SituationReportPresenter.js, etc.) but
 *      src/services/GearLogicService.mjs now reaches the repository directly, so
 *      the bridge is no longer on the critical path for THIS consumer.
 *      Future contributors can add the indirection if a use case
 *      emerges, but for the Phase-17 /api/rpc pipeline the direct
 *      read is cheaper and more lint-friendly.
 *
 *   2. Bare `SLEEP_MODE_COMFORT` → `import { SLEEP_MODE_COMFORT } from
 *      './src/utils/Config.mjs'`. ESM modules can't resolve bare identifiers via
 *      globalThis without explicit `globalThis.X` prefixes. The import
 *      is cleaner (lint-friendly, IDE jump-to-def works) AND removes
 *      a globalThis dependency.
 *
 *   3. DROPPED `getAlternatives()` — zero /api/rpc callers + zero
 *      client callers in the current codebase. Its catch path also
 *      depended on `ErrorHandler.format(e)` (a classic-script global)
 *      which would have required a separate migration step. Reintroduction
 *      is a future task if a use case emerges.
 *
 *   4. DROPPED `getLogicManagerHtml()` — zero callers anywhere in the
 *      codebase. It also referenced `GearLogicManagerComponent.render`
 *      (also classic-script, VM-only); dropping it avoids needing a
 *      globalThis mirror for that component.
 *
 *   5. KEPT `updateOverride` / `resetOverride` as no-op stubs (they
 *      were already no-ops in the classic .js — persistence moved to
 *      browser localStorage per the original GAS code's policy).
 *
 * Existing consumer: server/rpc/gear-logic.js (the `gear-logic` domain handler)
 * reads `context.GearLogicService.getClothingLogicData(overrides)` and
 * `context.GearLogicService.getSleepLogicData(overrides, cleanActivity)`.
 * Those calls work identically against the .mjs-mirrored object — the
 * MIGRATED_FILES loop in server.js mirrors `GearLogicService` (the named
 * export) onto both `context` and `globalThis`.
 */
import { SLEEP_MODE_COMFORT } from '../utils/Config.mjs';

export const GearLogicService = {
  /**
   * Persistence moved to browser localStorage per policy.
   * Kept as a no-op stub for legacy callers that still fire
   * updateOverride / resetOverride from the GAS migration path.
   */
  updateOverride(section, ruleKey, gearObject) {
    return true;
  },

  resetOverride(section, ruleKey) {
    return true;
  },

  /**
   * Compiles the full logic table for the Clothing & Activities sheet,
   * merging user overrides on top of the canonical sheet rows.
   * Returns an array of rule objects whose shape matches what the
   * Logic Tuner's `GearLogicManagerComponent.render` and the
   * consumer's `cachedLogicRules` cache expect.
   */
  async getClothingLogicData(clientOverrides = {}) {
    const repo = globalThis.GearRepositoryInstance;
    const sheetValues = await repo.getClothingValues();
    if (!sheetValues || sheetValues.length < 2) return [];

    const overrides = clientOverrides || {};
    const headers = sheetValues[0].map(h => h.toString().toLowerCase().trim());
    const findIdx = (keys) => headers.findIndex(h => keys.some(k => h.includes(k)));

    const idx = {
      act: findIdx(["activity"]),
      temp: findIdx(["temp", "min expected"]),
      loadout: findIdx(["loadout", "mode", "system"]),
      active: findIdx(["active"]),
      static: findIdx(["static", "carry"]),
      shell: findIdx(["shell"]),
      bottom: findIdx(["bottom"]),
      socks: findIdx(["socks"]),
      shoes: findIdx(["shoes"]),
      gloves: findIdx(["gloves"]),
      acc: findIdx(["accessories"]),
      dog: findIdx(["dog"])
    };

    return sheetValues.slice(1).map(row => {
      // Defensively coerce sparse / short sheet rows to empty strings so
      // downstream `.activity.replace(...)` and `.toLowerCase()` calls
      // never receive `undefined` and throw a TypeError from inside the
      // server's `try/catch` in the gear-logic handler (which would surface
      // as 'Failed to generate logic view.' in the modal). The ternary
      // kept its `idx.X !== -1 ? row[idx.X] : ...` shape but now the
      // `|| ""` coalesces `undefined` as well as `null`/`""`.
      const activity = (idx.act !== -1 ? row[idx.act] : row[0]) || "";
      const temp = (idx.temp !== -1 ? row[idx.temp] : row[1]) || "";
      const loadout = (idx.loadout !== -1 ? (row[idx.loadout] || SLEEP_MODE_COMFORT) : (row[2] || SLEEP_MODE_COMFORT)) || SLEEP_MODE_COMFORT;
      const key = `${activity}_${temp}_${loadout}`.toLowerCase().replace(/\s+/g, '');

      return {
        activity,
        temp,
        loadout,
        key,
        active: idx.active !== -1 ? row[idx.active] : (row[3] || "-"),
        static: idx.static !== -1 ? row[idx.static] : (row[4] || "-"),
        shell: idx.shell !== -1 ? row[idx.shell] : (row[5] || "-"),
        bottom: idx.bottom !== -1 ? row[idx.bottom] : (row[6] || "-"),
        socks: idx.socks !== -1 ? row[idx.socks] : (row[7] || "-"),
        shoes: idx.shoes !== -1 ? row[idx.shoes] : (row[8] || "-"),
        gloves: idx.gloves !== -1 ? row[idx.gloves] : (row[9] || "-"),
        accessories: idx.acc !== -1 ? row[idx.acc] : (row[10] || "-"),
        dog: idx.dog !== -1 ? (row[idx.dog] || "-") : (row[11] || "-"),
        override: overrides[key] || null
      };
    });
  },

  /**
   * Compiles the sleep logic table.
   *
    * The Sleep sheet has TWO sub-tables (comfort + ultralight)
   * separated by `Min Temp` header rows. We find the header indices
   * first, then parse the comfort section (between header 0 and the
   * second header OR end-of-sheet) and the ultralight section (between
   * the second header and the end-of-sheet, if any).
   *
   * Returns the merged rules array — same shape the Logic Tuner's
   * `cachedSleepRules` cache expects.
   */
  async getSleepLogicData(clientOverrides = {}, currentActivity = 'hiking') {
    const repo = globalThis.GearRepositoryInstance;
    const sheetValues = await repo.getSleepValues();
    if (!sheetValues || sheetValues.length < 2) return [];

    const overrides = clientOverrides || {};
    // Default-parameter values only kick in when the argument is
    // `undefined`, NOT `null`. A client that explicitly passes
    // `currentActivity: null` (e.g. when no trip is selected) would
    // otherwise throw `null.toLowerCase()` and trip the catch in
    // the gear-logic handler ("Failed to generate logic view."). Coerce.
    const actClean = (currentActivity || 'hiking').toString().toLowerCase().trim();
    const rules = [];

    const headerIndices = [];
    sheetValues.forEach((row, idx) => {
      if (row[0] && row[0].toString().toLowerCase().includes("min temp")) {
        headerIndices.push(idx);
      }
    });

    if (headerIndices.length === 0) return [];

    const parseTable = (startIdx, endIdx, sleepMode) => {
      for (let i = startIdx; i < endIdx; i++) {
        const row = sheetValues[i];
        if (!row || !row[0]) continue;
        const tempRange = row[0].toString().trim();
        if (tempRange.toLowerCase().includes("min temp")) continue;

        const key = `${actClean}_${tempRange}_${sleepMode}`.toLowerCase().replace(/\s+/g, '');

        rules.push({
          temp: tempRange,
          loadout: sleepMode,
          key,
          pad: row[1] || "-",
          tent: row[2] || "-",
          bag: row[3] || "-",
          base: (row[4] || "-") + " + " + (row[5] || "-"),
          accessories: row[6] || "-",
          dog: row[7] || "-",
          override: overrides[key] || null
        });
      }
    };

    const firstHeader = headerIndices[0];
    const secondHeader = headerIndices[1] !== undefined ? headerIndices[1] : sheetValues.length;

    parseTable(firstHeader + 1, secondHeader, 'comfort');

    if (headerIndices[1] !== undefined) {
      parseTable(secondHeader + 1, sheetValues.length, 'ultralight');
    }

    return rules;
  }
};
