/**
 * AdviceEngine: Modular hazard and UL tips.
 */
function getHazardAdvice(p) {
  let advice = [];
  const add = (text, type, title) => advice.push({ text, type, title });
  const ctx = { ...(p.check || {}), ...p, add };

  Object.values(AdviceModules).forEach(module => {
    try { module.check(ctx); } catch (e) { console.error(`Advice Error: ${e.message}`); }
  });
  
  const tip = getRandomULTip().replace('🚀 **UL TIP**: ', '');
  advice.push({ text: tip, type: 'tip', title: '🚀 ROCKET TIP' });
  return advice;
}

const AdviceModules = {
  ThermalAdvice: {
    check(ctx) {
      const t = ctx.temp || 0, f = ctx.feel || 0;
      if (t <= 11 && t >= 7) ctx.add(`It's ${t}°C. Core will cool fast during stops.`, 'weather', '🧣 CHILLY MORNING');
      if (t >= 30 && (ctx.humidity || 0) >= 70) ctx.add("High humidity prevents sweat evaporation. Heat stroke risk.", "warning", "🌡️ HEAT STROKE");
      if (f < 7) ctx.add(`RealFeel is ${f}°C. Body burns ~20% more fuel to stay warm.`, 'warning', '🧊 COLD ALERT');
    }
  },
  DogAdvice: {
    check(ctx) {
      if (!ctx.dogComing) return;
      if (ctx.temp > 30) ctx.add("Asphalt is likely >45°C. Do the '7-second hand test'.", "dog", "🐾 PAW SAFETY");
    }
  },
  SafetyAdvice: {
    check(ctx) {
      if (ctx.missionScore < 40) ctx.add("Critical safety margin. Prioritize staying dry.", "warning", "🌡️ HYPOTHERMIA RISK");
      if (ctx.duration === 'quick' && ctx.isNight) ctx.add("Mission starting after dark. Verify GPS tracks.", "warning", "🔦 NIGHT NAVIGATION");
    }
  },
  TerrainAdvice: {
    check(ctx) {
      if (ctx.weatherObj && ctx.weatherObj.recentRain) {
        const isCycling = (ctx.activity || "").toLowerCase().includes("cycl");
        const hazard = isCycling ? "Slippery tarmac" : "Muddy trails";
        ctx.add(`${hazard} detected from recent rain. Expect slower pace and adjust footwork/tactics accordingly.`, 'warning', '⚙️ GEAR & TACTICS');
      }
    }
  }
};

function getRandomULTip() {
  const tips = ["Smartwater bottles are the UL standard.", "Ditch heavy dry bags for Ziplocs.", "Cut your toothbrush handle.", "Digitalize your maps."];
  return `🚀 **UL TIP**: ${tips[Math.floor(Math.random() * tips.length)]}`;
}