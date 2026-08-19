/**
 * HydrationTrackerFullWidget.mjs — interactive hydration & nutrition planner.
 *
 * The compact widget is intentionally a glanceable summary. This full view is
 * the sandbox: users can try realistic outing scenarios (1–12 hours), compare
 * activity/intensity/temperature combinations, and include Adventure Crew
 * people or pets when that plugin is enabled.
 *
 * Mount: window.mountHydrationTrackerFull(slotEl, props)
 */

  'use strict';

  var DEFAULTS = {
    duration: 4,
    activity: 'hike',
    intensity: 'moderate',
    temperature: 'mild',
    userWeight: 68
  };

  var ACTIVITIES = {
    walk:  { label: 'Walk', icon: '🚶', profile: 'low' },
    hike:  { label: 'Hike', icon: '🥾', profile: 'standard' },
    run:   { label: 'Run', icon: '🏃', profile: 'aerobic' },
    cycle: { label: 'Cycle', icon: '🚵', profile: 'aerobic' }
  };

  var INTENSITIES = {
    easy:     { label: 'Easy', icon: '🌿', multiplier: 0.78 },
    moderate: { label: 'Moderate', icon: '⚡', multiplier: 1 },
    hard:     { label: 'Hard', icon: '🔥', multiplier: 1.2 }
  };

  var TEMPERATURES = {
    cool: { label: 'Cool · 12°C', tempC: 12, icon: '❄️' },
    mild: { label: 'Mild · 22°C', tempC: 22, icon: '🌤️' },
    warm: { label: 'Warm · 30°C', tempC: 30, icon: '☀️' },
    hot:  { label: 'Hot · 35°C', tempC: 35, icon: '🔥' }
  };

  var CSS = ''
    // Compact top spacing (user request: "too much top padding, we waste a
    // lot of space"): the header is compressed and the root carries only a
    // small horizontal inset so the section blocks keep an even left/right
    // gap without pushing the pills down.
    + '.htfp{--htfp-blue:#38bdf8;--htfp-green:#34d399;--htfp-orange:#fbbf24;display:flex;flex-direction:column;gap:12px;padding:0 2px 16px;color:var(--text-primary,#f8fafc);font-family:Inter,system-ui,sans-serif;}'
    + '.htfp-head{display:flex;align-items:center;gap:10px;padding:0 2px;}'
    + '.htfp-head-icon{display:grid;place-items:center;width:32px;height:32px;border-radius:10px;background:linear-gradient(145deg,rgba(56,189,248,.2),rgba(14,116,144,.18));border:1px solid rgba(56,189,248,.3);font-size:17px;box-shadow:0 8px 20px rgba(14,116,144,.14);}'
    + '.htfp-head-copy{min-width:0;flex:1}.htfp-title{font:850 14px/1.15 Outfit,Inter,sans-serif;letter-spacing:-.2px}.htfp-subtitle{margin-top:2px;color:var(--text-secondary,#94a3b8);font-size:10px;line-height:1.35;}'
    + '.htfp-scenario{border:1px solid var(--border-mockup,rgba(255,255,255,.08));border-radius:14px;background:linear-gradient(145deg,rgba(255,255,255,.055),rgba(255,255,255,.018));padding:12px;box-shadow:0 10px 26px rgba(0,0,0,.15);}'
    + '.htfp-section-label{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;color:var(--text-tertiary,#64748b);font-size:9px;font-weight:850;letter-spacing:1px;text-transform:uppercase;}'
    + '.htfp-section-label strong{color:var(--text-secondary,#94a3b8);font-size:10px;letter-spacing:0;text-transform:none;}'
    // Collapse/expand toggle for the scenario controls (user request). The
    // label row's right side becomes a chevron button; collapsed hides the
    // controls grid so users can keep the results visible without the pills.
    + '.htfp-label-right{display:flex;align-items:center;gap:6px}.htfp-collapse-btn{width:22px;height:22px;margin:0;padding:0;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:var(--text-secondary,#94a3b8);font-size:9px;line-height:1;cursor:pointer;font-family:inherit;transition:transform .18s ease,background .15s ease,border-color .15s ease}.htfp-collapse-btn:hover{background:rgba(56,189,248,.14);border-color:rgba(56,189,248,.4);color:#bae6fd}.htfp-collapse-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}.htfp-scenario.collapsed .htfp-collapse-btn{transform:rotate(180deg)}.htfp-scenario.collapsed .htfp-controls{display:none}'
    + '.htfp-controls{display:grid;gap:12px}.htfp-control{min-width:0}.htfp-control-label{display:block;margin-bottom:5px;color:var(--text-secondary,#94a3b8);font-size:10px;font-weight:750;}'
    + '.htfp-pills{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}.htfp-pill{min-height:44px;padding:6px 3px;display:flex;flex-direction:column;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,.09);border-radius:9px;background:rgba(255,255,255,.035);color:var(--text-secondary,#94a3b8);font:750 9px/1.1 Inter,system-ui,sans-serif;cursor:pointer;transition:background .16s ease,border-color .16s ease,color .16s ease,transform .16s ease;}.htfp-pill span{display:block;font-size:15px;margin-bottom:3px}.htfp-pill:hover{transform:translateY(-1px);color:var(--text-primary,#f8fafc);border-color:rgba(56,189,248,.4)}.htfp-pill.is-active{background:rgba(56,189,248,.13);border-color:rgba(56,189,248,.55);color:#e0f2fe;box-shadow:0 0 0 1px rgba(56,189,248,.08) inset}.htfp-pill:focus-visible,.htfp-member input:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.htfp-duration{display:grid;grid-template-columns:1fr auto;align-items:center;gap:10px}.htfp-duration input{width:100%;accent-color:var(--htfp-blue);cursor:pointer}.htfp-duration-value{min-width:54px;padding:6px 8px;border-radius:8px;background:rgba(56,189,248,.1);color:#e0f2fe;text-align:center;font:850 12px Outfit,Inter,sans-serif;}'
    + '.htfp-members{display:grid;gap:6px}.htfp-member{display:grid;grid-template-columns:auto 28px minmax(0,1fr) 64px auto;align-items:center;gap:7px;padding:7px 8px;border:1px solid rgba(255,255,255,.07);border-radius:9px;background:rgba(255,255,255,.025);}.htfp-member.is-off{opacity:.48}.htfp-member input[type=checkbox]{width:16px;height:16px;accent-color:var(--htfp-green);}.htfp-member-avatar{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:linear-gradient(145deg,rgba(56,189,248,.2),rgba(167,139,250,.2));font-size:15px}.htfp-member-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;font-weight:800}.htfp-member-type{display:block;margin-top:2px;color:var(--text-tertiary,#64748b);font-size:8px;font-weight:650}.htfp-member-weight{width:64px;padding:5px 4px;border:1px solid rgba(255,255,255,.1);border-radius:6px;background:rgba(0,0,0,.16);color:var(--text-primary,#f8fafc);font:750 10px Inter,system-ui,sans-serif;text-align:right}.htfp-member-unit{color:var(--text-tertiary,#64748b);font-size:8px}.htfp-crew-note{margin-top:7px;color:var(--text-tertiary,#64748b);font-size:9px;line-height:1.35}.htfp-crew-note strong{color:var(--htfp-green);}'
    + '.htfp-results{position:relative;overflow:hidden;border:1px solid rgba(56,189,248,.25);border-radius:16px;background:radial-gradient(circle at 90% 0%,rgba(56,189,248,.16),transparent 42%),linear-gradient(145deg,rgba(14,116,144,.16),rgba(255,255,255,.025));padding:14px;}.htfp-results.htfp-pulse{animation:htfp-pulse .35s ease}.htfp-result-head{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;margin-bottom:12px}.htfp-result-kicker{color:#bae6fd;font-size:9px;font-weight:850;letter-spacing:1px;text-transform:uppercase}.htfp-result-context{margin-top:4px;color:var(--text-secondary,#94a3b8);font-size:10px}.htfp-total{text-align:right}.htfp-total-value{font:900 29px/.9 Outfit,Inter,sans-serif;color:#e0f2fe;letter-spacing:-1px}.htfp-total-unit{margin-top:4px;color:#bae6fd;font-size:9px;font-weight:800;letter-spacing:.7px;text-transform:uppercase}.htfp-meter{height:11px;margin:10px 0 13px;border-radius:99px;background:rgba(0,0,0,.23);border:1px solid rgba(255,255,255,.08);overflow:hidden}.htfp-meter-fill{height:100%;width:var(--htfp-water-pct);border-radius:inherit;background:linear-gradient(90deg,#38bdf8,#34d399);box-shadow:0 0 16px rgba(56,189,248,.3);transform-origin:left;animation:htfp-fill .7s cubic-bezier(.22,1,.36,1) both}.htfp-stat-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.htfp-stat{min-width:0;padding:8px 6px;border:1px solid rgba(255,255,255,.07);border-radius:9px;background:rgba(0,0,0,.13)}.htfp-stat-value{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:850 13px/1.1 Outfit,Inter,sans-serif}.htfp-stat-label{margin-top:4px;color:var(--text-tertiary,#64748b);font-size:8px;font-weight:750;line-height:1.15}.htfp-stat--green .htfp-stat-value{color:var(--htfp-green)}.htfp-stat--orange .htfp-stat-value{color:var(--htfp-orange)}.htfp-stat--blue .htfp-stat-value{color:var(--htfp-blue)}'
    + '.htfp-fuel{display:grid;grid-template-columns:42px minmax(0,1fr) auto;align-items:center;gap:9px;margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,.08)}.htfp-fuel-icon{display:grid;place-items:center;width:38px;height:38px;border-radius:11px;background:rgba(52,211,153,.12);font-size:20px}.htfp-fuel-label{color:var(--text-secondary,#94a3b8);font-size:9px;font-weight:800;letter-spacing:.7px;text-transform:uppercase}.htfp-fuel-bar{height:7px;margin-top:6px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden}.htfp-fuel-fill{height:100%;width:var(--htfp-fuel-pct);border-radius:inherit;background:linear-gradient(90deg,#34d399,#a3e635);animation:htfp-fill .8s .08s cubic-bezier(.22,1,.36,1) both}.htfp-fuel-value{font:850 15px Outfit,Inter,sans-serif;color:#d1fae5;white-space:nowrap}.htfp-warning{display:flex;gap:7px;align-items:flex-start;margin-top:10px;padding:8px 9px;border-radius:9px;background:rgba(251,191,36,.1);border:1px solid rgba(251,191,36,.22);color:#fde68a;font-size:9px;line-height:1.35}.htfp-warning[hidden]{display:none}.htfp-footnote{margin-top:10px;color:var(--text-tertiary,#64748b);font-size:8px;line-height:1.4}.htfp-error{padding:12px;border:1px solid rgba(248,113,113,.25);border-radius:10px;color:#fecaca;background:rgba(127,29,29,.14);font-size:10px}.htfp-empty{padding:12px;border:1px dashed rgba(255,255,255,.12);border-radius:10px;color:var(--text-secondary,#94a3b8);font-size:10px;line-height:1.4}.htfp-hidden{display:none!important}@keyframes htfp-fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}@keyframes htfp-pulse{0%{transform:scale(1)}50%{transform:scale(1.012)}100%{transform:scale(1)}}'
    + '@media (max-width:390px){.htfp-pills{grid-template-columns:repeat(2,minmax(0,1fr))}.htfp-stat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.htfp-result-head{align-items:flex-start;flex-direction:column}.htfp-total{text-align:left}.htfp-member{grid-template-columns:auto 28px minmax(0,1fr) 58px auto}.htfp-member-weight{width:58px}}'
    + '@media (prefers-reduced-motion:reduce){.htfp-meter-fill,.htfp-fuel-fill,.htfp-results{animation:none!important}}';

  function _esc(value) {
    return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _num(value, fallback) {
    var n = Number(value);
    return isFinite(n) && !isNaN(n) ? n : (fallback || 0);
  }

  function _clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function _pluginEnabled(id) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
        return !!window.globalIsPluginEnabled(id);
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem('plugin_' + id) === 'true';
      }
    } catch (_) {}
    return false;
  }

  function _readCrewMembers() {
    if (!_pluginEnabled('adventureTeam') || typeof window === 'undefined' || !window.localStorage) return [];
    var members = [];
    ['crew_explorers_list', 'crew_partners_list'].forEach(function (key) {
      try {
        var raw = window.localStorage.getItem(key);
        var parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) members = members.concat(parsed);
      } catch (_) {}
    });
    return members.filter(function (member) {
      return member && member.memberId !== '__self__' && member.isActive !== false;
    }).map(function (member) {
      return {
        id: String(member.memberId || member.name || Math.random()),
        name: String(member.name || (member.type === 'partner' ? 'Trail partner' : 'Crew member')),
        type: member.type === 'partner' ? 'pet' : 'person',
        weight: _clamp(_num(member.weight, member.type === 'partner' ? 25 : 68), 1, 300),
        icon: member.type === 'partner' ? (member.emoji || '🐾') : (member.emoji || '🧍')
      };
    });
  }

  function _nutritionConfig() {
    return (typeof window !== 'undefined' && window.NUTRITION_CONFIG) || null;
  }

  function _environmentMultiplier(tempC, config) {
    var tiers = config && config.environment && config.environment.tiers;
    if (!Array.isArray(tiers)) return 1;
    for (var i = 0; i < tiers.length; i++) {
      var tier = tiers[i];
      if ((tier.exclusive && tempC > tier.tempC) || (!tier.exclusive && tempC >= tier.tempC)) return Number(tier.envMult) || 1;
    }
    return 1;
  }

  function _scenarioFromDraft(draft) {
    draft = draft || {};
    return {
      duration: _clamp(Math.round(_num(draft.duration, DEFAULTS.duration)), 1, 12),
      activity: ACTIVITIES[draft.activity] ? draft.activity : DEFAULTS.activity,
      intensity: INTENSITIES[draft.intensity] ? draft.intensity : DEFAULTS.intensity,
      temperature: TEMPERATURES[draft.temperature] ? draft.temperature : DEFAULTS.temperature,
      userWeight: _clamp(_num(draft.userWeight, DEFAULTS.userWeight), 35, 200),
      participants: Array.isArray(draft.participants) ? draft.participants : []
    };
  }

  /**
   * Calculate a realistic outing, not a 24-hour hiking day.
   * Rates are ml/kg/hour and kcal/kg/hour. The output is deliberately bounded
   * at 12 hours and flags unusually high per-hour water requests instead of
   * presenting them as a normal daily target.
   */
  function calculateScenario(input) {
    var scenario = _scenarioFromDraft(input);
    var activity = ACTIVITIES[scenario.activity];
    var intensity = INTENSITIES[scenario.intensity];
    var temperature = TEMPERATURES[scenario.temperature];
    var config = _nutritionConfig();
    var rates = config && config.intensity && config.intensity.rates && config.intensity.rates[activity.profile];
    var human = config && config.human || {};
    var dog = config && config.dog || {};
    var durationConfig = config && config.duration || {
      quickWindowMaxHrs: 6,
      quickWindowActiveOffsetHrs: 1,
      dayWindowActiveMaxHrs: 10
    };
    var consumables = config && config.consumables || {};
    if (!rates) return { scenario: scenario, activity: activity, intensity: intensity, temperature: temperature, people: [], pets: [], humanWater: 0, petWater: 0, totalWater: 0, humanCalories: 0, petCalories: 0, totalCalories: 0, waterRate: 0, perPersonWaterRate: 0, electrolytes: 0, foodKg: 0, protein: 0, warning: 'Nutrition configuration is unavailable.' };
    var temperatureMultiplier = _environmentMultiplier(temperature.tempC, config);
    var activeHours;
    var restHours;
    if (scenario.duration <= durationConfig.quickWindowMaxHrs) {
      activeHours = Math.max(1, scenario.duration - durationConfig.quickWindowActiveOffsetHrs);
      restHours = 0;
    } else {
      activeHours = Math.min(scenario.duration, durationConfig.dayWindowActiveMaxHrs);
      restHours = Math.max(0, scenario.duration - activeHours);
    }
    var people = [{ id: '__self__', name: 'You', type: 'person', weight: scenario.userWeight, icon: '🧍' }];
    var pets = [];
    (scenario.participants || []).forEach(function (member) {
      if (!member || !member.selected) return;
      var clean = {
        id: String(member.id || member.name || 'member'),
        name: String(member.name || 'Crew member'),
        type: member.type === 'pet' ? 'pet' : 'person',
        weight: _clamp(_num(member.weight, member.type === 'pet' ? 25 : 68), 1, 300),
        icon: member.icon || (member.type === 'pet' ? '🐾' : '🧍')
      };
      if (clean.type === 'pet') pets.push(clean); else people.push(clean);
    });

    var humanWater = 0;
    var humanCalories = 0;
    people.forEach(function (member) {
      humanWater += ((rates.hWR * intensity.multiplier * member.weight * activeHours) + (human.restWater * member.weight * restHours)) * temperatureMultiplier / 1000;
      humanCalories += (rates.hCR * intensity.multiplier * member.weight * activeHours) + (human.restCal * member.weight * restHours);
    });
    var petWater = 0;
    var petCalories = 0;
    pets.forEach(function (member) {
      petWater += ((rates.dWR * intensity.multiplier * member.weight * activeHours) + (dog.restWater * member.weight * restHours)) * temperatureMultiplier / 1000;
      petCalories += (rates.dCR * intensity.multiplier * member.weight * activeHours) + (dog.restCal * member.weight * restHours);
    });

    humanWater = Math.round(humanWater * 10) / 10;
    petWater = Math.round(petWater * 10) / 10;
    humanCalories = Math.round(humanCalories / 50) * 50;
    petCalories = Math.round(petCalories / 25) * 25;
    var totalWater = Math.round((humanWater + petWater) * 10) / 10;
    var totalCalories = humanCalories + petCalories;
    var waterRate = totalWater / scenario.duration;
    var electrolyteConfig = config.electrolyte || {};
    var tabsPerLiter = temperatureMultiplier >= electrolyteConfig.intenseHeatEnvMult ? electrolyteConfig.intenseHeatTabsPerL : electrolyteConfig.normalTabsPerL;
    var electrolytes = Math.ceil(humanWater * tabsPerLiter);
    var foodKg = Math.round((totalCalories / (Number(consumables.kcalPerKg) || 4000)) * 100) / 100;
    var protein = Math.round(((humanCalories * 0.15) / 4) / 5) * 5;
    var perPersonWaterRate = humanWater / people.length / scenario.duration;
    var warning = perPersonWaterRate > 1 ? 'This scenario is demanding: spread fluids steadily and follow local heat, altitude, and medical guidance.' : '';

    return {
      scenario: scenario,
      activity: activity,
      intensity: intensity,
      temperature: temperature,
      people: people,
      pets: pets,
      humanWater: humanWater,
      petWater: petWater,
      totalWater: totalWater,
      humanCalories: humanCalories,
      petCalories: petCalories,
      totalCalories: totalCalories,
      waterRate: Math.round(waterRate * 100) / 100,
      perPersonWaterRate: Math.round(perPersonWaterRate * 100) / 100,
      electrolytes: electrolytes,
      foodKg: foodKg,
      protein: protein,
      warning: warning
    };
  }

  function _t(key, fallback) {
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') {
        var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
        return entry[locale] || entry.en || fallback || key;
      }
    } catch (_) {}
    return fallback || key;
  }

  function _getDraft(props) {
    if (props && props.draft) return props.draft;
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  function _scenarioControls(scenario) {
    function itemLabel(attr, key, fallback) {
      return _t('widget.hydration.' + attr + '.' + key, fallback);
    }
    function pills(items, selected, attr) {
      return Object.keys(items).map(function (key) {
        var item = items[key];
        return '<button type="button" class="htfp-pill' + (key === selected ? ' is-active' : '') + '" data-scenario-' + attr + '="' + key + '" aria-pressed="' + (key === selected) + '"><span aria-hidden="true">' + item.icon + '</span>' + _esc(itemLabel(attr, key, item.label)) + '</button>';
      }).join('');
    }
    return '<div class="htfp-scenario" aria-labelledby="htfp-scenario-title">' +
      '<div class="htfp-section-label"><span id="htfp-scenario-title">' + _esc(_t('widget.hydration.tryScenario', '🎛️ Try a scenario')) + '</span>' +
        '<span class="htfp-label-right"><strong>' + _esc(_t('widget.hydration.updatesLive', 'Updates live')) + '</strong>' +
        '<button type="button" class="htfp-collapse-btn" data-htfp-scenario-toggle="1" aria-expanded="true" aria-controls="htfp-scenario-controls" aria-label="' + _esc(_t('widget.hydration.collapseScenario', 'Collapse scenario controls')) + '">&#9650;</button></span>' +
      '</div>' +
      '<div class="htfp-controls" id="htfp-scenario-controls">' +
        '<div class="htfp-control"><label class="htfp-control-label">' + _esc(_t('widget.hydration.activity', 'Activity')) + '</label><div class="htfp-pills">' + pills(ACTIVITIES, scenario.activity, 'activity') + '</div></div>' +
        '<div class="htfp-control"><label class="htfp-control-label">' + _esc(_t('widget.hydration.intensity', 'Intensity')) + '</label><div class="htfp-pills">' + pills(INTENSITIES, scenario.intensity, 'intensity') + '</div></div>' +
        '<div class="htfp-control"><label class="htfp-control-label">' + _esc(_t('widget.hydration.conditions', 'Conditions')) + '</label><div class="htfp-pills">' + pills(TEMPERATURES, scenario.temperature, 'temperature') + '</div></div>' +
        '<div class="htfp-control"><label class="htfp-control-label" for="htfp-duration">' + _esc(_t('widget.hydration.duration', 'Outing duration')) + '</label><div class="htfp-duration"><input id="htfp-duration" type="range" min="1" max="12" step="1" value="' + scenario.duration + '"><output class="htfp-duration-value" data-bind="htfp-duration-value">' + scenario.duration + 'h</output></div></div>' +
        '<div class="htfp-control"><label class="htfp-control-label" for="htfp-user-weight">' + _esc(_t('widget.hydration.yourWeight', 'Your weight')) + '</label><div class="htfp-duration"><input id="htfp-user-weight" type="range" min="35" max="200" step="1" value="' + scenario.userWeight + '"><output class="htfp-duration-value" data-bind="htfp-user-weight-value">' + scenario.userWeight + ' kg</output></div></div>' +
      '</div>' +
    '</div>';
  }

  function _membersControls(scenario, members) {
    if (!_pluginEnabled('adventureTeam')) return '';
    if (!members.length) {
      return '<div class="htfp-scenario"><div class="htfp-section-label"><span>👥 ' + _esc(_t('widget.hydration.adventureCrew', 'Adventure Crew')) + '</span></div><div class="htfp-empty">' + _esc(_t('widget.hydration.noCrew', 'Adventure Crew is enabled, but no additional active people or pets are configured. Add them in the Crew panel to include their weights.')) + '</div></div>';
    }
    var selected = {};
    (scenario.participants || []).forEach(function (member) { if (member && member.selected) selected[member.id] = true; });
    return '<div class="htfp-scenario"><div class="htfp-section-label"><span>👥 ' + _esc(_t('widget.hydration.adventureCrew', 'Adventure Crew')) + '</span><strong>' + _esc(_t('widget.hydration.includeCrew', 'Include in estimate')) + '</strong></div><div class="htfp-members">' + members.map(function (member) {
      var on = selected[member.id];
      return '<label class="htfp-member' + (on ? '' : ' is-off') + '">' +
        '<input type="checkbox" data-crew-id="' + _esc(member.id) + '"' + (on ? ' checked' : '') + ' aria-label="Include ' + _esc(member.name) + '">' +
        '<span class="htfp-member-avatar" aria-hidden="true">' + _esc(member.icon) + '</span>' +
        '<span class="htfp-member-name">' + _esc(member.name) + '<span class="htfp-member-type">' + (member.type === 'pet' ? _t('widget.hydration.pet', 'Pet') : _t('widget.hydration.person', 'Person')) + '</span></span>' +
        '<input class="htfp-member-weight" type="number" min="1" max="300" step="0.5" value="' + member.weight + '" data-crew-weight="' + _esc(member.id) + '" aria-label="' + _esc(member.name) + ' weight in kilograms">' +
        '<span class="htfp-member-unit">kg</span>' +
      '</label>';
    }).join('') + '</div><div class="htfp-crew-note">💡 ' + _esc(_t('widget.hydration.crewNote', 'People use human rates; pets use a separate companion rate. The solo path stays unchanged.')) + '</div></div>';
  }

  function _resultsHtml(result) {
    var activityLabel = _t('widget.hydration.activity.' + result.scenario.activity, result.activity.label);
    var intensityLabel = _t('widget.hydration.intensity.' + result.scenario.intensity, result.intensity.label);
    var temperatureLabel = _t('widget.hydration.temperature.' + result.scenario.temperature, result.temperature.label);
    var waterPct = _clamp(Math.round((result.waterRate / 1) * 100), 20, 100);
    var fuelPct = _clamp(Math.round((result.totalCalories / (result.scenario.duration * 700)) * 100), 20, 100);
    var personLabel = _t('widget.hydration.person', 'Person');
    var petLabel = _t('widget.hydration.pet', 'Pet');
    var groupLabel = result.people.length + ' ' + personLabel + (result.people.length === 1 ? '' : 's') + (result.pets.length ? ' · ' + result.pets.length + ' ' + petLabel + (result.pets.length === 1 ? '' : 's') : '');
    return '<div class="htfp-results" style="--htfp-water-pct:' + waterPct + '%;--htfp-fuel-pct:' + fuelPct + '%" data-results="true">' +
      '<div class="htfp-result-head"><div><div class="htfp-result-kicker">' + _esc(_t('widget.hydration.yourScenario', 'Your scenario')) + '</div><div class="htfp-result-context">' + result.activity.icon + ' ' + _esc(activityLabel) + ' · ' + _esc(intensityLabel) + ' · ' + result.scenario.duration + 'h · ' + _esc(temperatureLabel) + ' · ' + groupLabel + '</div></div><div class="htfp-total"><div class="htfp-total-value">' + result.totalWater.toFixed(1) + 'L</div><div class="htfp-total-unit">' + _esc(_t('widget.hydration.totalFluids', 'Total fluids')) + '</div></div></div>' +
      '<div class="htfp-meter" role="progressbar" aria-valuenow="' + waterPct + '" aria-valuemin="0" aria-valuemax="100" aria-label="Estimated fluid demand ' + result.totalWater.toFixed(1) + ' litres"><div class="htfp-meter-fill"></div></div>' +
      '<div class="htfp-stat-grid">' +
        '<div class="htfp-stat htfp-stat--blue"><div class="htfp-stat-value">' + result.perPersonWaterRate.toFixed(2) + ' L/h</div><div class="htfp-stat-label">' + _esc(_t('widget.hydration.perPersonPace', 'Per-person pace')) + '</div></div>' +
        '<div class="htfp-stat htfp-stat--green"><div class="htfp-stat-value">' + result.totalCalories.toLocaleString() + '</div><div class="htfp-stat-label">' + _esc(_t('widget.hydration.totalKcal', 'Total kcal')) + '</div></div>' +
        '<div class="htfp-stat htfp-stat--orange"><div class="htfp-stat-value">' + result.electrolytes + '</div><div class="htfp-stat-label">' + _esc(_t('widget.hydration.electrolyteTabs', 'Electrolyte tabs')) + '</div></div>' +
        '<div class="htfp-stat"><div class="htfp-stat-value">' + result.foodKg.toFixed(2) + ' kg</div><div class="htfp-stat-label">' + _esc(_t('widget.hydration.foodToPack', 'Food to pack')) + '</div></div>' +
      '</div>' +
      '<div class="htfp-fuel"><div class="htfp-fuel-icon" aria-hidden="true">🍎</div><div><div class="htfp-fuel-label">' + _esc(_t('widget.hydration.nutritionLoad', 'Nutrition load')) + ' · ' + result.protein + 'g protein for people</div><div class="htfp-fuel-bar" role="progressbar" aria-valuenow="' + fuelPct + '" aria-valuemin="0" aria-valuemax="100" aria-label="Estimated nutrition load"><div class="htfp-fuel-fill"></div></div></div><div class="htfp-fuel-value">' + result.totalCalories.toLocaleString() + '</div></div>' +
      '<div class="htfp-warning"' + (result.warning ? '' : ' hidden') + '>⚠️ <span>' + _esc(result.warning ? _t('widget.hydration.demandWarning', result.warning) : '') + '</span></div>' +
      '<div class="htfp-footnote">' + _esc(_t('widget.hydration.estimateNote', 'Estimate for planning, not a medical prescription. Drink to thirst, adjust for conditions, and carry an emergency reserve. Pet needs vary by species, health, and heat.')) + '</div>' +
    '</div>';
  }

  /** Phase 3 (reactive badge system): re-render the Adventure Crew section
   *  + results when the Crew panel announces 'crew'. Preserves the user's
   *  per-member selections by id and drops members that no longer exist.
   *  The crew block is always the LAST .htfp-scenario (scenario controls
   *  render first) when the adventureTeam plugin is enabled, so it is
   *  targeted by position rather than translated label text. */
  function _refreshCrewSection(slotEl, scenario) {
    if (!slotEl || typeof document === 'undefined' || !document.createElement) return;
    var members = _readCrewMembers();
    var selected = {};
    (scenario.participants || []).forEach(function (member) {
      if (member && member.selected) selected[member.id] = true;
    });
    scenario.participants = members.map(function (member) {
      return Object.assign({}, member, { selected: !!selected[member.id] });
    });
    var blocks = slotEl.querySelectorAll ? slotEl.querySelectorAll('.htfp-scenario') : null;
    if (blocks && blocks.length > 1) {
      var crewBlock = blocks[blocks.length - 1];
      var holder = document.createElement('div');
      holder.innerHTML = _membersControls(scenario, members);
      var next = holder.firstChild;
      if (next) crewBlock.parentNode.replaceChild(next, crewBlock);
    }
    var resultEl = slotEl.querySelector('[data-results="true"]');
    if (resultEl) {
      var holder2 = document.createElement('div');
      holder2.innerHTML = _resultsHtml(calculateScenario(scenario));
      var nextResult = holder2.firstChild;
      if (nextResult) resultEl.parentNode.replaceChild(nextResult, resultEl);
    }
  }

  function mountHydrationTrackerFull(slotEl, props) {
    if (!slotEl) return;
    if (typeof slotEl.__htfpCleanup === 'function') slotEl.__htfpCleanup();
    props = props || {};
    var scenario = _scenarioFromDraft(_getDraft(props));
    var members = _readCrewMembers();
    if (!scenario.participants.length) {
      scenario.participants = members.map(function (member) { return Object.assign({}, member, { selected: false }); });
    }
    var result = calculateScenario(scenario);
    slotEl.innerHTML = '<style>' + CSS + '</style><div class="htfp" id="htfp-root" role="region" aria-labelledby="htfp-title">' +
      '<div class="htfp-head"><div class="htfp-head-icon" aria-hidden="true">💧</div><div class="htfp-head-copy"><div class="htfp-title" id="htfp-title">Hydration & Nutrition Planner</div><div class="htfp-subtitle">Build a realistic outing plan and see how each choice changes your load.</div></div></div>' +
      _scenarioControls(scenario) + _membersControls(scenario, members) + _resultsHtml(result) +
      '</div>';

    function update() {
      var next = _scenarioFromDraft(scenario);
      var resultEl = slotEl.querySelector('[data-results="true"]');
      if (resultEl) {
        var replacement = document.createElement('div');
        replacement.innerHTML = _resultsHtml(calculateScenario(next));
        var nextEl = replacement.firstChild;
        if (nextEl) {
          resultEl.parentNode.replaceChild(nextEl, resultEl);
          nextEl.classList.add('htfp-pulse');
        }
      }
      var durationOutput = slotEl.querySelector('[data-bind="htfp-duration-value"]');
      var weightOutput = slotEl.querySelector('[data-bind="htfp-user-weight-value"]');
      if (durationOutput) durationOutput.textContent = next.duration + 'h';
      if (weightOutput) weightOutput.textContent = next.userWeight + ' kg';
    }

    // ── Phase 3 (reactive badge system): reactive Adventure Crew ────────
    // When crew members change in the Crew panel, re-read the crew list and
    // re-render the members section + results without wiping the user's
    // scenario selections. Detached in __htfpCleanup (mount re-calls it,
    // so a re-mount never stacks a duplicate subscription).
    var crewUnsub = null;
    // Gate on the plugin: with adventureTeam disabled there is no crew section
    // to refresh, so subscribing would only recompute results pointlessly.
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.subscribe === 'function' && _pluginEnabled('adventureTeam')) {
      try {
        crewUnsub = window.appDataStore.subscribe('crew', function () {
          _refreshCrewSection(slotEl, scenario);
        });
      } catch (_) { /* best-effort */ }
    }

    var onClick = function (event) {
      // Scenario controls collapse/expand toggle (user request).
      var collapseBtn = event.target.closest ? event.target.closest('[data-htfp-scenario-toggle]') : null;
      if (collapseBtn) {
        var scenarioBlock = collapseBtn.closest ? collapseBtn.closest('.htfp-scenario') : null;
        if (scenarioBlock) {
          var collapsed = scenarioBlock.classList.toggle('collapsed');
          collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
          collapseBtn.setAttribute('aria-label', collapsed
            ? _t('widget.hydration.expandScenario', 'Expand scenario controls')
            : _t('widget.hydration.collapseScenario', 'Collapse scenario controls'));
        }
        return;
      }
      var button = event.target.closest ? event.target.closest('[data-scenario-activity],[data-scenario-intensity],[data-scenario-temperature]') : null;
      if (!button) return;
      if (button.hasAttribute('data-scenario-activity')) scenario.activity = button.getAttribute('data-scenario-activity');
      if (button.hasAttribute('data-scenario-intensity')) scenario.intensity = button.getAttribute('data-scenario-intensity');
      if (button.hasAttribute('data-scenario-temperature')) scenario.temperature = button.getAttribute('data-scenario-temperature');
      var group = button.parentNode;
      if (group) Array.prototype.forEach.call(group.querySelectorAll('button'), function (item) { item.classList.toggle('is-active', item === button); item.setAttribute('aria-pressed', item === button ? 'true' : 'false'); });
      update();
    };
    var onInput = function (event) {
      var target = event.target;
      if (target.id === 'htfp-duration') scenario.duration = _clamp(_num(target.value, DEFAULTS.duration), 1, 12);
      if (target.id === 'htfp-user-weight') scenario.userWeight = _clamp(_num(target.value, DEFAULTS.userWeight), 35, 200);
      if (target.hasAttribute('data-crew-weight')) {
        var crewId = target.getAttribute('data-crew-weight');
        scenario.participants.forEach(function (member) { if (String(member.id) === String(crewId)) member.weight = _clamp(_num(target.value, member.weight), 1, 300); });
      }
      if (target.hasAttribute('data-crew-id')) {
        var id = target.getAttribute('data-crew-id');
        scenario.participants.forEach(function (member) { if (String(member.id) === String(id)) member.selected = target.checked; });
        var row = target.closest('.htfp-member');
        if (row) row.classList.toggle('is-off', !target.checked);
      }
      update();
    };
    slotEl.addEventListener('click', onClick);
    slotEl.addEventListener('input', onInput);
    slotEl.__htfpCleanup = function () {
      slotEl.removeEventListener('click', onClick);
      slotEl.removeEventListener('input', onInput);
      if (typeof crewUnsub === 'function') { try { crewUnsub(); } catch (_) { /* best-effort */ } }
      slotEl.__htfpCleanup = null;
    };
  }

  function unmountHydrationTrackerFull(slotEl) {
    if (!slotEl) return;
    if (typeof slotEl.__htfpCleanup === 'function') slotEl.__htfpCleanup();
    slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.HydrationScenarioCalculator = { calculate: calculateScenario, activities: ACTIVITIES, intensities: INTENSITIES, temperatures: TEMPERATURES };
    window.mountHydrationTrackerFull = mountHydrationTrackerFull;
    window.unmountHydrationTrackerFull = unmountHydrationTrackerFull;
    // AT inspector panel shell (user request: the active trip uses the
    // official hydration tracker; its full planner lives in the right
    // inspector). The planner renders its OWN header chrome (`.htfp-head`),
    // so the template is a plain panel card the widget mounts into — same
    // boot contract as the other `window.*FullTemplate` inspector panels
    // (ActiveTripView mounts each into its `at-insp-*` div at AT boot).
    window.HydrationTrackerFullTemplate = '<div class="at-insp-panel" id="at-insp-hydration-tracker" role="region" aria-label="Hydration & Nutrition Planner"></div>';
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('HydrationTrackerFull', { mount: mountHydrationTrackerFull, unmount: unmountHydrationTrackerFull });
    }
  }

export { DEFAULTS, ACTIVITIES, INTENSITIES, TEMPERATURES, calculateScenario, mountHydrationTrackerFull, unmountHydrationTrackerFull };
