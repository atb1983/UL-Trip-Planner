/**
 * GearLogicService: Encapsulates business logic for gear rules and overrides.
 *
 * Phase 4: GearRepository.mjs exposes async-only methods (the Node
 * MongoDB driver is async-only), so every method below that touches
 * the repo through `repo.getClothingValues()` / `repo.getSleepValues()`
 * must be declared `async` and `await` the call. The data-shape
 * contract on the wire is unchanged — every caller still sees the
 * same array / object — but it now arrives one tick later.
 */
const GearLogicService = {
  /**
   * Maps {Activity}_{TempBucket}_{Loadout} to a specific gear object override.
   */
  updateOverride(section, ruleKey, gearObject) {
    // Persistence moved to browser localStorage per policy.
    return true;
  },

  resetOverride(section, ruleKey) {
    // Persistence moved to browser localStorage per policy.
    return true;
  },

  /**
   * Compiles the full logic table (Sheet Data + User Overrides).
   * Phase 4: async (awaits repo.getClothingValues).
   */
  async getClothingLogicData(clientOverrides = {}) {
    const repo = ServiceRegistry.getGearRepository();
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
      // server's `try/catch` in `getGearLogicHtml` (which would surface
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
   * Compiles the sleep logic table (Sheet Data + User Overrides).
   * Phase 4: async (awaits repo.getSleepValues).
   */
  async getSleepLogicData(clientOverrides = {}, currentActivity = 'hiking') {
    const repo = ServiceRegistry.getGearRepository();
    const sheetValues = await repo.getSleepValues();
    if (!sheetValues || sheetValues.length < 2) return [];

    const overrides = clientOverrides || {};
    // Default-parameter values only kick in when the argument is
    // `undefined`, NOT `null`. A client that explicitly passes
    // `currentActivity: null` (e.g. when no trip is selected) would
    // otherwise throw `null.toLowerCase()` and trip the catch in
    // `getGearLogicHtml` ("Failed to generate logic view."). Coerce.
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
  },

  /**
   * Fetches alternative gear suggestions based on context.
   * Phase 4: async (awaits repo.getClothingValues / repo.getSleepValues).
   */
  async getAlternatives(section, activity, gearCategoryKey) {
    try {
      const repo = ServiceRegistry.getGearRepository();
      let sheetValues;

      if (section === 'clothing' || section === 'dog') {
        sheetValues = await repo.getClothingValues();
      } else if (section === 'sleep') {
        sheetValues = await repo.getSleepValues();
      } else {
        console.warn(`Unsupported section for alternatives: ${section}`);
        return [];
      }

      if (!sheetValues || sheetValues.length < 2) return [];

      const header = sheetValues[0].map(h => h ? h.toString().trim() : "");
      let activityColIdx = -1;
      let tempRangeColIdx = -1;
      let targetCategoryColIdx = -1;

      if (section === 'sleep') {
        tempRangeColIdx = header.findIndex(h => h.toLowerCase().includes("temp") || h.toLowerCase().includes("min temp"));

        let targetTerm = gearCategoryKey.toLowerCase();
        if (targetTerm === 'base') targetTerm = 'top';
        else if (targetTerm === 'accessories') targetTerm = 'acces';
        else if (targetTerm === 'pad') targetTerm = 'pad';
        else if (targetTerm === 'bag') targetTerm = 'bag';
        else if (targetTerm === 'tent') targetTerm = 'tent';
        else if (targetTerm === 'dog') targetTerm = 'dog';

        targetCategoryColIdx = header.findIndex(h => h.toLowerCase().includes(targetTerm));
      } else {
        activityColIdx = header.findIndex(h => h.toLowerCase().includes("activity"));
        tempRangeColIdx = header.findIndex(h => h.toLowerCase().includes("temp") || h.toLowerCase().includes("min expected temp"));

        let targetTerm = gearCategoryKey.toLowerCase();
        if (targetTerm === 'dogactive' || targetTerm === 'dog') targetTerm = 'dog';
        else if (targetTerm === 'static') targetTerm = 'carry';
        else if (targetTerm === 'active') targetTerm = 'active';

        targetCategoryColIdx = header.findIndex(h => h.toLowerCase().includes(targetTerm));
      }

      if (tempRangeColIdx === -1 || targetCategoryColIdx === -1 || (section !== 'sleep' && activityColIdx === -1)) {
        console.warn(`Missing expected column in sheet for category keyword: ${gearCategoryKey}`);
        return [];
      }

      const alternatives = new Map();
      const targetActivity = activity ? activity.toString().split(' ')[0].toLowerCase() : 'hiking';

      sheetValues.slice(1).forEach(row => {
        const sheetActivity = section === 'sleep' ? '' : (row[activityColIdx] || "").toString().toLowerCase();
        if (section === 'sleep' || sheetActivity.includes(targetActivity)) {
          const tempRange = row[tempRangeColIdx];
          const itemsInCell = row[targetCategoryColIdx];

          if (itemsInCell) {
            itemsInCell.split(" + ").forEach(itemStr => {
              const cleanName = itemStr.replace(/<[^>]*>?/gm, '').trim();
              let typeIcon = '🎒';
              if (section === 'clothing' || (section === 'dog' && gearCategoryKey === 'active')) {
                typeIcon = '👕';
              } else if (section === 'sleep') {
                typeIcon = '🛌';
              }

              if (cleanName && !alternatives.has(cleanName)) {
                // Look up estimated weight to allow for comparative tuning in the UI.
                // planner._getEstimatedWeight is a pure function — no repo I/O — so we
                // can call it synchronously without blocking.
                const planner = ServiceRegistry.getMissionPlanner({});
                const est = planner._getEstimatedWeight(cleanName, APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES, {});

                alternatives.set(cleanName, {
                  name: cleanName, category: gearCategoryKey, tempRange: tempRange, icon: typeIcon,
                  weight: est.weight
                });
              }
            });
          }
        }
      });

      return Array.from(alternatives.values());
    } catch (e) {
      console.error("Error fetching gear alternatives:", e);
      return ErrorHandler.format(e);
    }
  },

  /**
   * Generates the Logic Manager HTML.
   * Phase 4: async (awaits getClothingLogicData which itself awaits the repo).
   */
  async getLogicManagerHtml(clientOverrides) {
    const rules = await this.getClothingLogicData(clientOverrides);
    return GearLogicManagerComponent.render(rules);
  }
};
