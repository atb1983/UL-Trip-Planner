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
      if (t <= 10 && t >= 6) ctx.add(`It's ${t}°C. Core will cool fast during stops.`, 'weather', '🧣 CHILLY MORNING');
      const hThreshold = ctx.isHighIntensity ? 25 : 30;
      if (t >= hThreshold && (ctx.humidity || 0) >= 70) ctx.add("High intensity effort + humidity prevents sweat evaporation. Heat stroke risk.", "warning", "🌡️ HEAT STROKE");
      if (f < 10) ctx.add(`RealFeel is ${f}°C. Body burns ~20% more fuel to stay warm.`, 'warning', '🧊 COLD ALERT');
    }
  },
  WindAdvice: {
    check(ctx) {
      const w = ctx.maxWind || 0;
      if (w >= 40) ctx.add(`Gale force winds (${w}km/h) detected. Expect significant resistance and stability issues.`, 'warning', '🚩 WIND HAZARD');
      else if (w >= 25) ctx.add(`Moderate winds (${w}km/h). Consider wind-blocking layers and secure gear.`, 'weather', '💨 WIND ALERT');
      else if (w >= 15) ctx.add(`Breezy conditions (${w}km/h). A windbreaker is recommended for exposed sections.`, 'weather', '💨 BREEZY');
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
        const hazard = isCycling ? "Slippery tarmac & Muddy trails" : "Muddy trails";
        ctx.add(`${hazard} detected from recent rain. Expect slower pace and adjust footwork/tactics accordingly.`, 'warning', '🛡️ GEAR & TACTICS');
      }
    }
  },
  SleepAdvice: {
    check(ctx) {
      if (ctx.duration === 'overnight' && ctx.sleepMode === 'ultralight') {
        ctx.add("Ultralight sleep systems trade comfort and margin for weight. Monitor nighttime lows closely.", "warning", "🛌 SLEEP RISK");
      }
    }
  },
  FootwearAdvice: {
    check(ctx) {
      if (ctx.targetTemp < 10) {
        ctx.add("Thicker thermal socks can increase foot volume and friction. Monitor hotspots and consider using liners or anti-chafe balm to prevent blisters.", "clothing", "🧦 FOOT CARE");
      }
    }
  }
};

function getRandomULTip() {
  const tips = ["Smartwater bottles are the UL standard.", "Ditch heavy dry bags for Ziplocs.", "Cut your toothbrush handle.", "Digitalize your maps."];
  return `🚀 **UL TIP**: ${tips[Math.floor(Math.random() * tips.length)]}`;
}