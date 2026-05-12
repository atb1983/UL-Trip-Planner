/**
 * GearLogicService: Encapsulates business logic for gear rules and overrides.
 */
const GearLogicService = {
  /**
   * Maps {Activity}_{TempBucket}_{Loadout} to a specific gear object override.
   */
  updateOverride(section, ruleKey, gearObject) {
    const props = PropertiesService.getUserProperties();
    const propKey = `${section.toUpperCase()}_LOGIC_OVERRIDES`;
    const overrides = JSON.parse(props.getProperty(propKey) || '{}');
    overrides[ruleKey] = gearObject;
    props.setProperty(propKey, JSON.stringify(overrides));
    return true;
  },

  resetOverride(section, ruleKey) {
    const props = PropertiesService.getUserProperties();
    const propKey = `${section.toUpperCase()}_LOGIC_OVERRIDES`;
    const overrides = JSON.parse(props.getProperty(propKey) || '{}');
    delete overrides[ruleKey];
    props.setProperty(propKey, JSON.stringify(overrides));
    return true;
  },

  /**
   * Compiles the full logic table (Sheet Data + User Overrides).
   */
  getClothingLogicData() {
    const repo = ServiceRegistry.getGearRepository();
    const sheetValues = repo.getClothingValues();
    if (!sheetValues || sheetValues.length < 2) return [];
    
    const overrides = JSON.parse(PropertiesService.getUserProperties().getProperty('CLOTHING_LOGIC_OVERRIDES') || '{}');
    
    return sheetValues.slice(1).map(row => {
      const activity = row[0];
      const temp = row[1];
      const loadout = row[2] || SLEEP_MODE_COMFORT;
      const key = `${activity}_${temp}_${loadout}`.toLowerCase().replace(/\s+/g, '');
      return { activity, temp, loadout, key, gear: row[3], override: overrides[key] || null };
    });
  },

  /**
   * Fetches alternative gear suggestions based on context.
   */
  getAlternatives(section, activity, gearCategoryKey) {
    try {
      const repo = ServiceRegistry.getGearRepository();
      let sheetValues;

      if (section === 'clothing' || section === 'dog') {
        sheetValues = repo.getClothingValues();
      } else if (section === 'sleep') {
        sheetValues = repo.getSleepValues();
      } else {
        console.warn(`Unsupported section for alternatives: ${section}`);
        return [];
      }

      if (!sheetValues || sheetValues.length < 2) return [];

      const header = sheetValues[0];
      const activityColIdx = header.indexOf("Activity");
      const tempRangeColIdx = header.indexOf("Temp Range");
      const targetCategoryColIdx = header.findIndex(h => h.toLowerCase().includes(gearCategoryKey.toLowerCase()));

      if (activityColIdx === -1 || tempRangeColIdx === -1 || targetCategoryColIdx === -1) {
        console.warn(`Missing expected column in sheet for category keyword: ${gearCategoryKey}`);
        return [];
      }

      const alternatives = new Map();
      const targetActivity = activity.toString().split(' ')[0].toLowerCase();

      sheetValues.slice(1).forEach(row => {
        const sheetActivity = (row[activityColIdx] || "").toString().toLowerCase();
        if (sheetActivity.includes(targetActivity)) {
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
                alternatives.set(cleanName, { name: cleanName, category: gearCategoryKey, tempRange: tempRange, icon: typeIcon });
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
   */
  getLogicManagerHtml() {
    const rules = this.getClothingLogicData();
    return SituationReportView.renderGearLogicManager(rules);
  }
};