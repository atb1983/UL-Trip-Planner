/**
 * TravelHelperCatalog.mjs — Local, offline-first catalog of trip advice records.
 * ============================================================================
 * Part of the Travel Helper surface — the 💡 panel, its dashboard widget and
 * its Full widget (spec: docs/03-features/TRAVEL_HELPER_PANEL_SPEC.md). The
 * feature was named `advice` end to end; user request 2026-10 renamed the
 * panel, the rail tab, the dict keys, the DOM hooks and this module, so
 * `advice` now survives only as the domain word for the records themselves
 * (an *advice* record, gear advice in GearAdviceWidget — a different feature).
 *
 * This module is loaded as an ESM module (via index-shell.html ESM import) AND
 * exposes its API onto `window.TravelHelperCatalog` so that classic-include
 * consumers (src/panels/TravelHelperPanel.mjs) and the widget modules can reach
 * it without ESM imports.
 *
 * Context data sources (defensive — match TrailTipsWidget.resolveTripContext):
 *   - Draft: window.tdDraftKey() + localStorage  (seam, not hardcoded key)
 *   - Weather: window.lastApiResult.weather      (hydrated mission result)
 *   - Phase: window.atDeriveTripState()
 */

function helperAdviceApplies(advice, ctx) {
  ctx = ctx || {};
  var applies = advice.applies;
  if (!applies || typeof applies !== 'object') return true;

  // rain check — boolean means "is it raining"
  if (applies.rain !== undefined && applies.rain !== null) {
    if (applies.rain === true && !ctx.rain) return false;
    if (applies.rain === false && ctx.rain) return false;
  }

  // wind check — {min: N} means windSpeed >= N; boolean means windy
  if (applies.wind !== undefined && applies.wind !== null) {
    if (typeof applies.wind === 'boolean') {
      if (applies.wind === true && !ctx.wind) return false;
      if (applies.wind === false && ctx.wind) return false;
    } else if (typeof applies.wind === 'object' && applies.wind.min !== undefined) {
      if (ctx.windSpeed === null || ctx.windSpeed === undefined || ctx.windSpeed < applies.wind.min) return false;
    }
  }

  // cold check — {max: N} means tempC is at most N. Spelled out rather than
  // written as a comparison because a bare `<` in a source comment is a fragile
  // pattern for the include pipeline's parser (audit:parse5-fragile).
  if (applies.cold !== undefined && applies.cold !== null) {
    var cMax = typeof applies.cold === 'object' ? applies.cold.max : applies.cold;
    if (ctx.cold !== null && ctx.cold !== undefined && ctx.cold > cMax) return false;
  }

  // heat check — {min: N} means tempC >= N
  if (applies.heat !== undefined && applies.heat !== null) {
    var hMin = typeof applies.heat === 'object' ? applies.heat.min : applies.heat;
    if (ctx.heat !== null && ctx.heat !== undefined && ctx.heat < hMin) return false;
  }

  // overnight check — boolean
  if (applies.overnight !== undefined && applies.overnight !== null) {
    var ctxOvernight = ctx.overnight || ctx.isOvernight;
    if (applies.overnight && !ctxOvernight) return false;
    if (!applies.overnight && ctxOvernight) return false;
  }

  // activity check — array of matching activities
  if (applies.activity !== undefined && applies.activity !== null && Array.isArray(applies.activity)) {
    var ctxActivity = ctx.activity || ctx.activities || [];
    if (!applies.activity.some(function (a) { return ctxActivity.indexOf(a) >= 0; })) return false;
  }

  // storm check — boolean
  if (applies.storm !== undefined && applies.storm !== null) {
    if (applies.storm === true && !ctx.storm) return false;
    if (applies.storm === false && ctx.storm) return false;
  }

  // phase check — exact string match
  if (applies.phase !== undefined && applies.phase !== null) {
    if (ctx.phase !== applies.phase) return false;
  }

  // dogComing check — boolean
  if (applies.dogComing !== undefined && applies.dogComing !== null) {
    if (applies.dogComing === true && !ctx.dogComing) return false;
    if (applies.dogComing === false && ctx.dogComing) return false;
  }

  return true;
}

function resolveHelperContext() {
  try {
    var ctx = {
      hasTrip: false,
      activity: null,
      isOvernight: false,
      durationDays: 0,
      intensity: null,
      crew: null,
      origin: null,
      phase: 'pre-deploy',
      distance: 0,
      packWeight: 0,
      startDate: null,
      season: null,
      tempC: null,
      windSpeed: null,
      hasRain: false,
      precipIntensity: null,
      uvIndex: null,
      dogComing: false,
      sleepMode: null,
      // Derived booleans for applies matching
      rain: false,
      storm: false,
      wind: false,
      heat: null,
      cold: null,
    };

    // Phase from active trip state
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      try { ctx.phase = window.atDeriveTripState(); } catch (_) {}
    }
    // Fallback only: a DEPLOYED trip whose draft is missing is still a trip.
    ctx.hasTrip = ctx.phase !== 'pre-deploy' && ctx.phase !== 'planning';

    // Draft trip data via the ONE draft-key seam (never hardcoded)
    if (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function' && window.localStorage) {
      try {
        var raw = window.localStorage.getItem(window.tdDraftKey());
        if (raw) {
          var d = JSON.parse(raw) || {};
          // A DRAFT IS A TRIP. The phase alone is not the test: 'pre-deploy'
          // means "planned, not yet departed", and deriving hasTrip from the
          // phase alone told every planning user they had no trip — the panel
          // printed "No active trip — general advice only" over a real trip.
          // The app's other two trip contexts already agree: tipsData.mjs sets
          // hasTrip from the draft, and TrailTipsWidget.tests.js pins it as
          // "draft recognized as an active trip" with the same 'pre-deploy'
          // phase. The phase-derived value above stays as the fallback.
          ctx.hasTrip = true;
          ctx.activity = (d.activity || '').toString().toLowerCase();
          ctx.durationDays = Number(d.durationDays) || 0;
          ctx.isOvernight = ctx.durationDays >= 1;
          ctx.intensity = d.intensity || null;
          ctx.crew = d.crew || null;
          ctx.origin = d.origin || null;
          ctx.distance = Number(d.distance) || 0;
          ctx.packWeight = Number(d.packWeight) || 0;
          ctx.startDate = d.startDate || null;
          ctx.dogComing = (d.dogComing === true || d.dogComing === 'true');
          if (ctx.startDate) {
            var m = new Date(ctx.startDate).getMonth();
            if (!isNaN(m)) {
              ctx.season = (m >= 2 && m <= 4) ? 'spring'
                : (m >= 5 && m <= 7) ? 'summer'
                  : (m >= 8 && m <= 10) ? 'fall' : 'winter';
            }
          }
        }
      } catch (_) {}
    }

    // Live weather from the hydrated mission result (best-effort)
    if (typeof window !== 'undefined' && window.lastApiResult && typeof window.lastApiResult === 'object') {
      try {
        var wx = window.lastApiResult.weather;
        if (wx && wx.current) {
          if (typeof wx.current.temp === 'number') {
            ctx.tempC = wx.current.temp;
            ctx.heat = wx.current.temp;
            ctx.cold = wx.current.temp;
          }
          if (typeof wx.current.wind_speed === 'number') {
            ctx.windSpeed = wx.current.wind_speed;
            if (ctx.windSpeed >= 20) ctx.wind = true;
          }
          var wxMain = wx.current.weather && wx.current.weather[0] && wx.current.weather[0].main;
          if (wxMain === 'Rain' || wx.current.rain) ctx.hasRain = true;
          if (wx.current.rain && typeof wx.current.rain['1h'] === 'number') {
            ctx.precipIntensity = wx.current.rain['1h'];
            if (ctx.precipIntensity > 0) ctx.rain = true;
          }
          if (typeof wx.current.uvi === 'number') ctx.uvIndex = wx.current.uvi;

          // Storm detection: heavy rain + wind, or explicit storm condition
          if (ctx.hasRain && ctx.windSpeed >= 40) ctx.storm = true;
          if (wxMain === 'Thunderstorm' || wxMain === 'Squall') ctx.storm = true;

          var mp = window.lastApiResult.missionParams;
          if (mp && typeof mp === 'object') {
            if (mp.dogComing !== undefined) ctx.dogComing = (mp.dogComing === true || mp.dogComing === 'true');
            if (mp.sleepMode !== undefined && mp.sleepMode !== null) ctx.sleepMode = Number(mp.sleepMode);
          }
        }
      } catch (_) {}
    }

    return ctx;
  } catch (_) {
    return {};
  }
}

var HELPER_CATEGORIES = [
  'rain', 'wind', 'cold', 'heat', 'storm',
  'injury', 'hydration', 'animal', 'gear', 'navigation',
  'emergency', 'general'
];

var HELPER_ITEMS = [
  // ── Weather: Rain ──────────────────────────────────────────────
  // The card renders via the bridge's readFirstAidKit; the "Add to Closet"
  // action persists the kit items to the gear closet.
  {
    id: 'advice-rain',
    category: 'rain',
    priority: 50,
    title: { en: 'Rain Strategy', es: 'Estrategia de lluvia' },
    emoji: '☔',
    applies: { rain: true },
    summary: { en: 'When rain is on the way or falling.', es: 'Cuando hay lluvia o amenaza.' },
    steps: [
      { en: 'Secure gear in dry sacks; keep sleeping system in a pack liner.', es: 'Asegura el equipo en bolsas impermeables.' },
      { en: 'Pitch tent with the upwind vestibule; add guy-lines for blowing rain.', es: 'Monta la tienda contra el viento; refuerza cuerdas.' },
      { en: 'Expect floor leakage — use a footprint or tarp underneath.', es: 'Usa una base impermeable debajo de la tienda.' },
      { en: 'Cross streams carefully: unbuckle hip belt, use a pole for stability, face upstream.', es: 'Cruza arroyos con cuidado: suelta el cinturón, usa bastón.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-rain-tent-leakage',
    category: 'rain',
    priority: 40,
    title: { en: 'Tent Leakage', es: 'Fugas en la tienda' },
    emoji: '🧯',
    applies: { rain: true, overnight: true },
    summary: { en: 'Keep your sleep system dry.', es: 'Mantén tu sistema de sueño seco.' },
    steps: [
      { en: 'Use a footprint or groundsheet under the tent.', es: 'Usa una base bajo la tienda.' },
      { en: 'Apply seam sealer to pinhole leaks.', es: 'Sella costuras con sellador.' },
      { en: 'Keep wet gear in the vestibule, not the tent.', es: 'Equipo mojado en el vestíbulo.' },
      { en: 'If inside gets wet, re-position sleeping bag in the driest corner.', es: 'Reubica el saco en la esquina más seca.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-rain-stream-crossings',
    category: 'rain',
    priority: 60,
    title: { en: 'Stream Crossings', es: 'Cruces de arroyos' },
    emoji: '🌊',
    applies: { rain: true },
    summary: { en: 'Water levels rise fast in rain.', es: 'El nivel del agua sube rápido.' },
    steps: [
      { en: 'Do not cross during or immediately after heavy rain.', es: 'No cruces con lluvia intensa.' },
      { en: 'Unbuckle pack hip belt so you can ditch it if swept away.', es: 'Desabrocha el cinturón del morral.' },
      { en: 'Use trekking poles for stability; face upstream.', es: 'Usa bastones; enfrenta la corriente.' },
      { en: 'Cross at the widest, shallowest point.', es: 'Cruza en el punto más ancho y poco profundo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Weather: Wind ──────────────────────────────────────────────
  {
    id: 'advice-wind-shelter',
    category: 'wind',
    priority: 40,
    title: { en: 'Wind Shelter', es: 'Refugio contra el viento' },
    emoji: '🌬️',
    applies: { wind: { min: 30 }, overnight: true },
    summary: { en: 'High wind tonight — protect your camp.', es: 'Viento fuerte esta noche.' },
    steps: [
      { en: 'Find a natural windbreak (rocks, trees, snow drift).', es: 'Busca un abrigo natural.' },
      { en: 'Orient tent narrow-end into the wind.', es: 'Orienta la tienda contra el viento.' },
      { en: 'Use extra guy-lines and sand stakes if available.', es: 'Usa cuerdas extra y estacas.' },
      { en: 'Lower tent height by tightening guylines.', es: 'Baja la altura de la tienda.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-wind-guyline',
    category: 'wind',
    priority: 55,
    title: { en: 'Guy-line Check', es: 'Revisión de cuerdas' },
    emoji: '💨',
    applies: { wind: { min: 25 } },
    summary: { en: 'Secure all lines before wind picks up.', es: 'Asegura todas las cuerdas.' },
    steps: [
      { en: 'Tighten all guy-lines and check stake angles.', es: 'Aprieta cuerdas y revisa estacas.' },
      { en: 'Add extra tie-outs or snow stakes if needed.', es: 'Añade puntos de sujeción extra.' },
      { en: 'Stow loose items that could become projectiles.', es: 'Guarda objetos sueltos.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-wind-ridges',
    category: 'storm',
    priority: 35,
    title: { en: 'Avoid Ridges', es: 'Evita crestas' },
    emoji: '⛰️',
    applies: { wind: { min: 40 } },
    summary: { en: 'Exposed ridges are wind tunnels.', es: 'Las crestas son túneles de viento.' },
    steps: [
      { en: 'Descend from exposed ridges and high points.', es: 'Baja de crestas expuestas.' },
      { en: 'Seek shelter behind large rock formations.', es: 'Busca refugio tras rocas.' },
      { en: 'Wait for wind to subside before continuing.', es: 'Espera a que el viento calme.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Weather: Cold ──────────────────────────────────────────────
  {
    id: 'advice-cold-hypothermia',
    category: 'cold',
    priority: 20,
    title: { en: 'Hypothermia Prevention', es: 'Prevención de hipotermia' },
    emoji: '🧊',
    applies: { cold: { max: 5 } },
    summary: { en: 'Temperature at or below freezing.', es: 'Temperatura bajo cero.' },
    steps: [
      { en: 'Dress in dry layers; add insulation before you feel cold.', es: 'Vístete por capas, seco.' },
      { en: 'Eat high-calorie food before bed for internal heat.', es: 'Come alimento calórico antes de dormir.' },
      { en: 'Pitch tent out of wind; use sleeping pad with R-value > 4.', es: 'Acampa a la intemperie con colchoneta aislante.' },
      { en: 'Watch for shivering, confusion, slurred speech — early signs.', es: 'Vigila escalofrrios, confusión, habla arrastrada.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if shivering stops, confusion worsens, or unconscious.', es: 'SOS si dejan de estremecerse, confusión empeora o inconsciente.' } }
  },
  {
    id: 'advice-cold-tent-insulation',
    category: 'cold',
    priority: 30,
    title: { en: 'Tent Insulation', es: 'Aislamiento de la tienda' },
    emoji: '⛺',
    applies: { cold: { max: 0 }, overnight: true },
    summary: { en: 'Below freezing overnight — maximize insulation.', es: 'Bajo cero esta noche.' },
    steps: [
      { en: 'Use a sleeping pad with R-value > 4 (ground is cold).', es: 'Usa colchoneta R-value > 4.' },
      { en: 'Ventilate to reduce condensation (which freezes).', es: 'Ventila para reducir condensación.' },
      { en: 'Sleep with boots inside the bag but outside the quilt.', es: 'Duerme con bota dentro, saco afuera.' },
      { en: 'Place a reflective emergency blanket under your pad.', es: 'Usa manta de emergencia bajo la colchoneta.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-cold-sleeping-bag-boost',
    category: 'cold',
    priority: 25,
    title: { en: 'Sleeping Bag Boost', es: 'Refuerzo del saco' },
    emoji: '🧣',
    applies: { cold: { max: -5 }, overnight: true },
    summary: { en: 'Extreme cold — supplement your bag.', es: 'Frío extremo — refuerza tu saco.' },
    steps: [
      { en: 'Add a liner or bivvy for 5–15°F of extra warmth.', es: 'Añade forro o bivy.' },
      { en: 'Use a hot water bottle (secure cap, place at core).', es: 'Usa botella con agua caliente.' },
      { en: 'Eat fat/protein before bed — generates heat during digestion.', es: 'Come grasa/proteína antes de dormir.' },
      { en: 'Sleep in a vapor barrier liner if very wet.', es: 'Usa barrera de vapor si estás mojado.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Weather: Heat ──────────────────────────────────────────────
  {
    id: 'advice-heat-exhaustion',
    category: 'heat',
    priority: 20,
    title: { en: 'Heat Exhaustion', es: 'Agotamiento por calor' },
    emoji: '🥵',
    applies: { heat: { min: 28 } },
    summary: { en: 'High temps — manage heat stress.', es: 'Altas temperaturas.' },
    steps: [
      { en: 'Stop activity; rest in shade.', es: 'Para la actividad; descansa a la sombra.' },
      { en: 'Sip water with electrolytes every 10–15 min.', es: 'Bebe agua con electrolitos.' },
      { en: 'Cool neck, wrists, forehead with wet cloth.', es: 'Enfría cuello, muñecas, frente.' },
      { en: 'Loosen/pack extra layers; don\u2019t remove all shade protection.', es: 'Afloja ropa; no elimines protección solar.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if dizziness, nausea, or fainting occurs.', es: 'SOS si mareos, náuseas o desmayo.' } }
  },
  {
    id: 'advice-heat-shade-rest',
    category: 'heat',
    priority: 30,
    title: { en: 'Shade/Rest', es: 'Sombra/Descanso' },
    emoji: '🌳',
    applies: { heat: { min: 30 } },
    summary: { en: 'Peak heat — prioritize shade.', es: 'Calor máximo — prioriza sombra.' },
    steps: [
      { en: 'Avoid exposed terrain 11am–3pm.', es: 'Evita terreno expuesto 11-15h.' },
      { en: 'Rest for 10 min every 45 min of hiking.', es: 'Descansa 10 min cada 45 min.' },
      { en: 'Use a sun umbrella or improvised shade if available.', es: 'Usa paraguas solar o sombra improvisada.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-heat-extra-water',
    category: 'hydration',
    priority: 25,
    title: { en: 'Extra Water', es: 'Agua extra' },
    emoji: '💧',
    applies: { heat: { min: 32 } },
    summary: { en: 'Hot days demand more water.', es: 'Días calurosos exigen más agua.' },
    steps: [
      { en: 'Carry at least 1L per 5km in heat > 32°C.', es: 'Lleva 1L extra por 5km.' },
      { en: 'Refill at every reliable source, even if you are not thirsty.', es: 'Repón en cada fuente.' },
      { en: 'Add electrolyte tabs to every refill.', es: 'Añade electrolitos a cada recarga.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Weather: Storm ─────────────────────────────────────────────
  {
    id: 'advice-storm-lightning',
    category: 'storm',
    priority: 10,
    title: { en: 'Lightning 30/30 Rule', es: 'Relámpagos — regla 30/30' },
    emoji: '⛈️',
    applies: { storm: true },
    summary: { en: 'Thunder within 30s of flash — seek shelter now.', es: 'Trueno <30s de relámpago.' },
    steps: [
      { en: 'If thunder follows flash by <30s, you are in danger.', es: 'Si trueno <30s, peligro.' },
      { en: 'Seek low ground, ditch, or dense forest of smaller trees.', es: 'Busca terreno bajo, zanja.' },
      { en: 'Crouch on pack/foam; minimize ground contact.', es: 'Agáchate en posición de búddha.' },
      { en: 'Wait 30 min after last thunder before resuming.', es: 'Espera 30 min tras último trueno.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if someone is struck or injured by falling debris.', es: 'SOS si alguien es alcanzado.' } }
  },
  {
    id: 'advice-storm-shelter',
    category: 'storm',
    priority: 15,
    title: { en: 'Storm Shelter', es: 'Refugio en tormenta' },
    emoji: '🌧️',
    applies: { wind: { min: 50 }, rain: true },
    summary: { en: 'Severe storm approaching — shelter in place.', es: 'Tormenta severa — busca refugio.' },
    steps: [
      { en: 'Avoid lone trees, ridges, and water (flash flood risk).', es: 'Evita árboles solos, crestas, agua.' },
      { en: 'If no shelter, crouch in ditch or drainage dip.', es: 'Si no hay refugio, agáchate en zanja.' },
      { en: 'Stay away from conductive objects (fences, poles).', es: 'Alejado de objetos conductores.' },
      { en: 'Use emergency whistle to signal location if needed.', es: 'Usa silbato de emergencia.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Injury ─────────────────────────────────────────────────────
  {
    id: 'advice-injury-sprain-ankle',
    category: 'injury',
    priority: 25,
    title: { en: 'Sprained Ankle', es: 'Torguza de tobillo' },
    emoji: '🤕',
    applies: {},
    summary: { en: 'Ankle injury — stop and assess.', es: 'Lesión de tobillo.' },
    steps: [
      { en: 'RICE: Rest, Ice, Compression, Elevation.', es: 'RICE: Reposo, Hielo, Compresión, Elevación.' },
      { en: 'Do NOT walk it off — further damage is easy.', es: 'No camines con la lesión.' },
      { en: 'Use trekking pole as crutch; buddy-tape for support.', es: 'Usa bastón como cojera; haz férula.' },
      { en: 'If cannot bear weight after 20 min of rest, consider evacuation.', es: 'Si no puedes cargar peso tras 20 min, evacúa.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if severe deformity, numbness, or inability to move.', es: 'SOS si deformidad grave, entumecimiento.' } }
  },
  {
    id: 'advice-injury-blister',
    category: 'injury',
    priority: 30,
    title: { en: 'Blister Care', es: 'Cuidado de ampollas' },
    emoji: '🩹',
    applies: { activity: ['hike', 'run'] },
    summary: { en: 'Hot spots → blisters if ignored.', es: 'Puntos calientes → ampollas.' },
    steps: [
      { en: 'Don\u2019t pop intact blisters — leave the skin as a bandage.', es: 'No revientes ampollas intactas.' },
      { en: 'Clean with alcohol wipe; apply antiseptic.', es: 'Limpia y aplica antiséptico.' },
      { en: 'Moleskin or hydrocolloid bandage; reduce friction.', es: 'Usa moleskin o curita.' },
      { en: 'Change socks; check for toe rubs.', es: ' Cambia calcetas; revisa puntos de roce.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-injury-cut',
    category: 'injury',
    priority: 40,
    title: { en: 'Cut/Laceration', es: 'Corte/Laceración' },
    emoji: '✂️',
    applies: {},
    summary: { en: 'Bleeding — control it fast.', es: 'Sangrado — control rápido.' },
    steps: [
      { en: 'Apply direct pressure with clean cloth; don\u2019t remove embedded objects.', es: 'Presión directa; no saques objetos.' },
      { en: 'Clean wound edges with saline or clean water.', es: 'Limpia con suero o agua limpia.' },
      { en: 'Bandage firmly but not too tight; watch for swelling.', es: 'Venda con firmeza; vigila hinchazón.' },
      { en: 'If bleeding doesn\'t stop after 10 min pressure, add more layers.', es: 'Si no para, añade capas.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if deep, gaping, or won\u2019t stop bleeding.', es: 'SOS si profundo o no para de sangrar.' } }
  },
  {
    id: 'advice-injury-side-stitch',
    category: 'injury',
    priority: 50,
    title: { en: 'Side Stitch', es: 'Dolor de costado' },
    emoji: '🤲',
    applies: { activity: ['run'] },
    summary: { en: 'Running cramp — slow down.', es: 'Calambre al correr.' },
    steps: [
      { en: 'Slow to a walk; raise arms overhead to stretch.', es: 'Camina lento; levanta brazos.' },
      { en: 'Breathe deeply; press palm against the painful spot.', es: 'Respira hondo; presiona el punto.' },
      { en: 'Resume running gradually; don\u2019t power through.', es: 'Reanuda gradualmente.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-injury-runners-knee',
    category: 'injury',
    priority: 45,
    title: { en: 'Runner\u2019s Knee', es: 'Rodilla de corredor' },
    emoji: '🦵',
    applies: { activity: ['run'] },
    summary: { en: 'Knee pain — adjust form.', es: 'Dolor de rodilla.' },
    steps: [
      { en: 'Check stride length — overstriding causes patellar stress.', es: 'Revisa zancada — sobrezancada causa estrés.' },
      { en: 'Strengthen quads and IT band with side-lying leg lifts.', es: 'Fortalece cuádriceps y banda IT.' },
      { en: 'Ice after hard runs; consider a knee strap.', es: 'Hielo después de correr.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Activity-Specific ──────────────────────────────────────────
  {
    id: 'advice-gear-bike-puncture',
    category: 'gear',
    priority: 35,
    title: { en: 'Bike Puncture', es: 'Pinchazo de bicicleta' },
    emoji: '🚴',
    applies: { activity: ['bike'] },
    summary: { en: 'Flat tire — fix or boot it.', es: 'Pinchazo — repara o arranca.' },
    steps: [
      { en: 'Locate puncture by inflating and listening/submerging.', es: 'Localiza el pinchazo inflando y escuchando.' },
      { en: 'Patch with rubber cement + patch, or install spare tube.', es: 'Pega con parche o usa cámara de repuesto.' },
      { en: 'Boot the tire with a dollar bill or tire boot if sidewall is damaged.', es: 'Usa un arnés de emergencia si la banda lateral está dañada.' },
      { en: 'Inflate to the PSI on the tire sidewall.', es: 'Infla a la PSI indicada.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-bike-chain',
    category: 'gear',
    priority: 45,
    title: { en: 'Bike Chain Issue', es: 'Problema de cadena de bici' },
    emoji: '⛓️',
    applies: { activity: ['bike'] },
    summary: { en: 'Chain drop or break — get rolling again.', es: 'Cadena suelta o rota.' },
    steps: [
      { en: 'If dropped: shift to smallest cog, rotate pedals backward to catch.', es: 'Si se cayó: cambia a piño pequeño.' },
      { en: 'If broken: use master link or chain tool to reconnect.', es: 'Si se rompió: usa eslabón maestro.' },
      { en: 'Lubricate sparingly; wipe excess to avoid attracting grit.', es: 'Lubrica poco; limpia exceso.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-boot-failure',
    category: 'gear',
    priority: 45,
    title: { en: 'Boot Failure', es: 'Fallo de bota' },
    emoji: '🥾',
    applies: { activity: ['hike', 'run'] },
    summary: { en: 'Broken lace/shaft — improvise.', es: 'Cordones rotos.' },
    steps: [
      { en: 'Lace-lock: wrap paracord or zip-tie through eyelets.', es: 'Asegura con cuerda o brida.' },
      { en: 'Duct tape around sole seam or upper tear.', es: 'Cinta adhesiva en costuras.' },
      { en: 'Add insole or moleskin for comfort/slippage.', es: 'Añade plantilla o moleskin.' },
      { en: 'Adjust gaiters or socks to reduce friction.', es: 'Ajusta leotas o calcetas.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-trekking-pole',
    category: 'gear',
    priority: 50,
    title: { en: 'Broken Trekking Pole', es: 'Bastón roto' },
    emoji: '🪵',
    applies: { activity: ['hike'] },
    summary: { en: 'One pole down — improvise a replacement.', es: 'Un bastón roto.' },
    steps: [
      { en: 'Use a trekking pole repair sleeve or splint the shaft.', es: 'Usa reparación de bastón.' },
      { en: 'If no repair kit, find a sturdy stick and wrap grip tape.', es: 'Si no, usa un palo fuerte.' },
      { en: 'Shorten the broken pole to use as a monopod.', es: 'Acorta el bastón roto.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-backpack-belt',
    category: 'gear',
    priority: 40,
    title: { en: 'Backpack Belt Broke', es: 'Cinturón de morral roto' },
    emoji: '🎒',
    applies: {},
    summary: { en: 'Load transfer point failed.', es: 'Falló el cinturón.' },
    steps: [
      { en: 'Re-position remaining webbing through the buckle path.', es: 'Reubica la cuerda por el cierre.' },
      { en: 'Add a carabiner through webbing loops for extra security.', es: 'Usa mosquetón en bucles.' },
      { en: 'Redistribute weight to shoulders and chest strap.', es: 'Redistribuye peso a hombros.' },
      { en: 'Wrap torn webbing with repair tape or paracord.', es: 'Envuelve con cinta o paracord.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-buckle-snap',
    category: 'gear',
    priority: 45,
    title: { en: 'Buckle/Snap Failed', es: 'Cierre averiado' },
    emoji: '🔗',
    applies: {},
    summary: { en: 'Critical attachment failed.', es: 'Falló un cierre.' },
    steps: [
      { en: 'Use a carabiner as a backup for load-bearing buckles.', es: 'Usa mosquetón como refuerzo.' },
      { en: 'Wrap webbing through D-rings or daisy chains.', es: 'Pasa la cuerda por anillas.' },
      { en: 'Secure with paracord wrap if available.', es: 'Asegura con paracord.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-torn-pack',
    category: 'gear',
    priority: 55,
    title: { en: 'Torn Pack', es: 'Morral roto' },
    emoji: '🔪',
    applies: {},
    summary: { en: 'Fabric tear — protect contents.', es: 'Tela rota.' },
    steps: [
      { en: 'Apply tenacious tape or repair patch to puncture.', es: 'Aplica cinta de reparación.' },
      { en: 'Line interior with trash bag as vapor barrier.', es: 'Usa bolsa de basura interior.' },
      { en: 'Shift weight to intact compression straps.', es: 'Reubica peso en correas.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-tent-pole',
    category: 'gear',
    priority: 50,
    title: { en: 'Tent Pole Break', es: 'Palo de tienda roto' },
    emoji: '🏕️',
    applies: { overnight: true },
    summary: { en: 'Shelter compromised — improvise.', es: 'Refugio comprometido.' },
    steps: [
      { en: 'Use repair sleeve or duct tape to join pole sections.', es: 'Usa reparación o cinta.' },
      { en: 'If unrepairable, rig a tarp shelter with trekking poles.', es: 'Arma refugio con lona y bastones.' },
      { en: 'Sleep with the broken pole inside the tent for support.', es: 'Duerma con el palo roto dentro.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-tent-sleep-leak',
    category: 'gear',
    priority: 45,
    title: { en: 'Tent/Sleeping Bag Leak', es: 'Fuga en tienda/saco' },
    emoji: '💤',
    applies: { rain: true, overnight: true },
    summary: { en: 'Wet sleep system — emergency drying.', es: 'Sistema de sueño mojado.' },
    steps: [
      { en: 'Move to vestibule or dry zone immediately.', es: 'Mueve a vestíbulo inmediatamente.' },
      { en: 'Use emergency blanket as vapor barrier inside bag.', es: 'Usa manta como barrera.' },
      { en: 'Share body heat with a partner if available.', es: 'Comparte calor corporal.' },
      { en: 'If bag is soaked, prioritize insulation over warmth.', es: 'Prioriza aislamiento sobre calor.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if hypothermia signs develop.', es: 'SOS si aparecen signos de hipotermia.' } }
  },
  {
    id: 'advice-gear-stove-light',
    category: 'gear',
    priority: 55,
    title: { en: 'Stove Won\u2019t Light', es: 'La estufa no enciende' },
    emoji: '🔥',
    applies: { overnight: true },
    summary: { en: 'No hot meals — adapt.', es: 'Sin comida caliente.' },
    steps: [
      { en: 'Check for fuel: is the canister empty or valve blocked?', es: 'Revisa combustible: ¿vacío o bloqueado?' },
      { en: 'Clean jet with a paperclip; prime with a few drops of fuel.', es: 'Limpia el orificio; usa un chorrito.' },
      { en: 'Improvise: hot stones in a fire-safe spot, or cold-soak meals.', es: 'Improvísa: piedras calientes o comida fría.' },
      { en: 'Keep windscreen; use a windbreak made from rocks.', es: 'Usa cortaviento improvisado.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-filter-clog',
    category: 'gear',
    priority: 60,
    title: { en: 'Filter Clogged', es: 'Filtrador obstruido' },
    emoji: '🪣',
    applies: {},
    summary: { en: 'Water treatment down.', es: 'Tratamiento de agua caído.' },
    steps: [
      { en: 'Backflush with clean water; tap the filter to dislodge debris.', es: 'Haz fluir hacia atrás.' },
      { en: 'Pre-filter through a bandana or clothing.', es: 'Filtra con paño antes.' },
      { en: 'Switch to UV or chemical treatment as backup.', es: 'Cambia a UV o tratamiento químico.' },
      { en: 'If all else fails, boil for 1 min (3 min at altitude).', es: 'Hierve 1 min (3 en altura).' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-headlamp',
    category: 'gear',
    priority: 50,
    title: { en: 'Headlamp Failure', es: 'Luz frontal fallida' },
    emoji: '💡',
    applies: { phase: 'active' },
    summary: { en: 'No light — improvise.', es: 'Sin luz.' },
    steps: [
      { en: 'Switch to phone torch or backup light immediately.', es: 'Cambia a linterna de teléfono.' },
      { en: 'Conserve battery: use red-light mode or intermittent flashes.', es: 'Ahorra batería: modo rojo.' },
      { en: 'Navigate by stars if clear; otherwise stay put and signal.', es: 'Navega por estrellas si despejado.' },
      { en: 'Ration remaining daylight; set up camp before dark.', es: 'Aprovecha luz restante; acuesta antes del anochecer.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Hydration / Water ──────────────────────────────────────────
  {
    id: 'advice-hydration-shortage',
    category: 'hydration',
    priority: 35,
    title: { en: 'Water Shortage', es: 'Escasez de agua' },
    emoji: '🏜️',
    applies: {},
    summary: { en: 'Less than expected — ration carefully.', es: 'Menos agua de lo esperado.' },
    steps: [
      { en: 'Ration to sips; don\u2019t finish a full bottle at once.', es: 'Riega; no termines botella.' },
      { en: 'Seek reliable sources: green vegetation, animal trails, downhill.', es: 'Busca fuentes: vegetación, senderos.' },
      { en: 'Collect morning dew with cloth; solar still if sunny.', es: 'Recoge rocío; destilación solar.' },
      { en: 'Prioritize hydration over cooking water.', es: 'Prioriza hidratación sobre cocina.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if severe dehydration (dizziness, no urine, confusion).', es: 'SOS si deshidratación severa.' } }
  },
  {
    id: 'advice-hydration-contaminated',
    category: 'hydration',
    priority: 45,
    title: { en: 'Water Contaminated', es: 'Agua contaminada' },
    emoji: '☣️',
    applies: {},
    summary: { en: 'Suspect source — don\u2019t drink untreated.', es: 'Fuente sospechosa.' },
    steps: [
      { en: 'Don\u2019t drink — treat or find another source.', es: 'No bebas — trata o busca otra.' },
      { en: 'Chemical treatment: 2 drops bleach per liter, wait 30 min.', es: 'Cloro: 2 gotas por litro, 30 min.' },
      { en: 'If only filter available, pre-filter through clothing.', es: 'Filtra previamente con ropa.' },
      { en: 'Watch for GI symptoms; rest and rehydrate if sick.', es: 'Vigila síntomas digestivos.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-hydration-finding-water',
    category: 'hydration',
    priority: 50,
    title: { en: 'Finding Water', es: 'Encontrar agua' },
    emoji: '🥤',
    applies: {},
    summary: { en: 'Locate reliable sources.', es: 'Localiza fuentes.' },
    steps: [
      { en: 'Look for green vegetation, animal trails converging downhill.', es: 'Busca vegetación verde, senderos.' },
      { en: 'In morning, collect dew from tarps and grass with cloth.', es: 'Recoge rocío matutino.' },
      { en: 'Solar still: plastic sheet over a pit with vegetation.', es: 'Destilación solar.' },
      { en: 'Never drink untreated surface water without backup method.', es: 'Nunca bebas sin tratamiento.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Animal / Companion ─────────────────────────────────────────
  {
    id: 'advice-animal-dog-vomit',
    category: 'animal',
    priority: 30,
    title: { en: 'Dog Vomiting', es: 'Perro con vómitos' },
    emoji: '🐕',
    applies: { dogComing: true },
    summary: { en: 'Monitor for poisoning or obstruction.', es: 'Vigila envenenamiento/obstrucción.' },
    steps: [
      { en: 'Withhold food and water for 12–24 hours.', es: 'Sin comida/agua 12-24h.' },
      { en: 'Check for poisoning: mushrooms, plants, trash eaten.', es: 'Revisa envenenamiento.' },
      { en: 'Watch for blood, continued vomiting, or lethargy.', es: 'Vigila sangre, letargo.' },
      { en: 'Restart with bland diet (boiled chicken + rice).', es: 'Reinicia con dieta blanda.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if blood, seizures, or >24h vomiting.', es: 'SOS si sangre, convulsiones, >24h.' } }
  },
  {
    id: 'advice-animal-dog-paw',
    category: 'animal',
    priority: 35,
    title: { en: 'Dog Paw Injury', es: 'Lesión de pata de perro' },
    emoji: '🐾',
    applies: { dogComing: true },
    summary: { en: 'Pad cut or burnt — protect it.', es: 'Corte o quemadura de pata.' },
    steps: [
      { en: 'Stop and assess: is it bleeding or just nicked?', es: 'Detén y evalúa.' },
      { en: 'Clean with water; apply pressure if bleeding.', es: 'Limpia con agua; presiona.' },
      { en: 'Use a dog bootie or wrap with gauze + tape.', es: 'Usa bota de perro o venda.' },
      { en: 'Carry the dog if it won\u2019t put weight on the paw.', es: 'Carga al perro si no apoya.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if won\u2019t bear weight after first aid.', es: 'SOS si no apoya tras primeros auxilios.' } }
  },
  {
    id: 'advice-animal-dog-heat',
    category: 'heat',
    priority: 25,
    title: { en: 'Dog Heat Exhaustion', es: 'Agotamiento por calor (perro)' },
    emoji: '🐕',
    applies: { dogComing: true, heat: { min: 28 } },
    summary: { en: 'Dog overheating — cool fast.', es: 'Perro con calor.' },
    steps: [
      { en: 'Move to shade; wet the coat with water or a bandana.', es: 'Sombra; moja el pelaje.' },
      { en: 'Offer small sips of water; don\u2019t let them gulp.', es: 'Ofrece sorbos pequeños.' },
      { en: 'Check gums: pink = OK, bright red/pale = trouble.', es: 'Revisa encías: rosa OK.' },
      { en: 'Fan and cool for 10–15 min before resuming hiking.', es: 'Enfría 10-15 min.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if panting stops, drooling thickens, or collapse.', es: 'SOS si deja de colgar, pidera, o colapso.' } }
  },
  {
    id: 'advice-animal-dog-diarrhea',
    category: 'animal',
    priority: 35,
    title: { en: 'Dog Diarrhea', es: 'Diarrea en perro' },
    emoji: '💩',
    applies: { dogComing: true },
    summary: { en: 'Keep dog hydrated, rest.', es: 'Mantén perro hidratado.' },
    steps: [
      { en: 'Withhold food 12h; offer small water sips.', es: 'Sin comida 12h; agua pequeña.' },
      { en: 'Check for blood, black stool, or eating something toxic.', es: 'Revisa sangre, estiércol negro.' },
      { en: 'Keep the dog from drinking untreated water.', es: 'Evita agua no tratada.' },
      { en: 'Restart with bland diet if diarrhea stops.', es: 'Reinicia con dieta blanda.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if blood, dehydration, or >24h.', es: 'SOS si sangre, deshidratación.' } }
  },
  {
    id: 'advice-animal-dog-separated',
    category: 'animal',
    priority: 20,
    title: { en: 'Dog Separated', es: 'Perro separado' },
    emoji: '👣',
    applies: { dogComing: true, phase: 'active' },
    summary: { en: 'Lost dog — act fast.', es: 'Perro perdido.' },
    steps: [
      { en: 'Stay in one place if dog is trained to return.', es: 'Quédate si vuelve solo.' },
      { en: 'Use whistle/distance calls every 30s; bring treats.', es: 'Usa silbato; lleva croquetas.' },
      { en: 'Mark the last-seen spot on map; backtrack if safe.', es: 'Marca última posición.' },
      { en: 'Ask other hikers; contact ranger station if trail gets busy.', es: 'Pregunta otros senderistas.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if dog is injured or unreachable after 30 min.', es: 'SOS si herido/inaccesible tras 30 min.' } }
  },
  {
    id: 'advice-animal-dog-snake',
    category: 'animal',
    priority: 15,
    title: { en: 'Dog Snake Bite', es: 'Mordida de serpiente (perro)' },
    emoji: '🐍',
    applies: { dogComing: true },
    summary: { en: 'Venomous bite — immediate care.', es: 'Mordida venenosa.' },
    steps: [
      { en: 'Keep dog calm; immobilize the bitten limb (splint to body).', es: 'Mantén quieto; inmoviliza.' },
      { en: 'Remove jewelry/collars before swelling.', es: 'Retira collares antes de hinchazón.' },
      { en: 'Do NOT cut, suck, or ice the wound.', es: 'NO cortar, succión ni hielo.' },
      { en: 'Get to a vet or call SOS immediately.', es: 'Ve a vet o SOS de inmediato.' }
    ],
    escalate: { sos: true, note: { en: 'SOS immediately — dogs die fast from venom.', es: 'SOS inmediatamente.' } }
  },
  {
    id: 'advice-animal-wildlife',
    category: 'animal',
    priority: 30,
    title: { en: 'Wildlife Encounter', es: 'Encuentro con vida silvestre' },
    emoji: '🐻',
    applies: {},
    summary: { en: 'Make space, don\u2019t run.', es: 'Espacio, no corras.' },
    steps: [
      { en: 'Stop, make noise, identify yourself — animals usually flee.', es: 'Para, haz ruido, identifícate.' },
      { en: 'Back away slowly; never turn your back or run.', es: 'Retrocede; nunca des tu espalda.' },
      { en: 'If bear: make big, speak loud. If moose: avoid eye contact.', es: 'Oso: haz grán gesto. Alce: evita contacto visual.' },
      { en: 'Carry bear spray in reachable pocket (not pack interior).', es: 'Lleva spray de oso accesible.' }
    ],
    escalate: { sos: false, note: { en: 'If contact is made and animal is aggressive, consider SOS.', es: 'Si hay contacto y agresión, considera SOS.' } }
  },
  {
    id: 'advice-animal-snake-bite',
    category: 'animal',
    priority: 15,
    title: { en: 'Snake Bite', es: 'Mordida de serpiente' },
    emoji: '🐍',
    applies: {},
    summary: { en: 'Venomous bite — stay calm.', es: 'Mordida venenosa.' },
    steps: [
      { en: 'Keep bitten limb below heart; immobilize with splint.', es: 'Limb bajo corazón; inmoviliza.' },
      { en: 'Remove rings/jewelry before swelling.', es: 'Retira anillos antes de hinchazón.' },
      { en: 'Do NOT cut, suck, or ice the wound.', es: 'NO cortar, succión ni hielo.' },
      { en: 'Get to definitive care / call SOS immediately.', es: 'Ve a centro médico o SOS.' }
    ],
    escalate: { sos: true, note: { en: 'SOS immediately — keep victim still and calm.', es: 'SOS inmediatamente.' } }
  },

  // ── Navigation ─────────────────────────────────────────────────
  {
    id: 'advice-navigation-lost',
    category: 'navigation',
    priority: 20,
    title: { en: 'Lost/Off-Route', es: 'Perdido/Fuera de ruta' },
    emoji: '🧭',
    applies: {},
    summary: { en: 'Stop, think, navigate.', es: 'Para, piensa, navega.' },
    steps: [
      { en: 'STOP: Sit, Think, Observe, Plan.', es: 'ALTO: Siéntate, Piensa, Observa, Planifica.' },
      { en: 'Orient map to terrain features; identify a linear feature (trail, stream).', es: 'Orienta mapa; busca sendero o arroyo.' },
      { en: 'If GPS works, verify position on map; note battery.', es: 'Verifica GPS; revisa batería.' },
      { en: 'Retrace steps if safe; otherwise stay put and signal.', es: 'Retrocede si es seguro; si no, quédate.' }
    ],
    escalate: { sos: false, note: { en: 'If lost >2h with no progress, consider SOS.', es: 'Si perdido >2h sin avances, considera SOS.' } }
  },
  {
    id: 'advice-navigation-gps-dead',
    category: 'navigation',
    priority: 35,
    title: { en: 'GPS Dead', es: 'GPS sin batería' },
    emoji: '📱',
    applies: {},
    summary: { en: 'Backup nav — compass + map.', es: 'Navegación de respaldo.' },
    steps: [
      { en: 'Switch to paper map + compass immediately.', es: 'Cambia a mapa + brújula.' },
      { en: 'Pace-count known distances from last known point.', es: 'Cuenta pasos desde última posición.' },
      { en: 'Stay put if safe — moving reduces rescue chances.', es: 'Quédate si es seguro.' },
      { en: 'Conserve phone battery; use it for emergency only.', es: 'Ahorra batería del teléfono.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if off-trail >2h with no bearing.', es: 'SOS si fuera de sendero >2h.' } }
  },
  {
    id: 'advice-navigation-overgrown',
    category: 'navigation',
    priority: 50,
    title: { en: 'Trail Overgrown', es: 'Sendero superado' },
    emoji: '🌿',
    applies: {},
    summary: { en: 'Trace the original tread.', es: 'Busca el sendero original.' },
    steps: [
      { en: 'Look for ground-level tread, cairns, or blaze marks.', es: 'Busca senderos, rocas, marcas.' },
      { en: 'Follow compass bearing if you know the corridor.', es: 'Usa brújula si conoces el corredor.' },
      { en: 'Listen for water (streams, rivers) — they guide.', es: 'Escucha agua — guía.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-navigation-blocked',
    category: 'navigation',
    priority: 40,
    title: { en: 'Bridge Out / Landslide', es: 'Puente caído / alud' },
    emoji: '⛔',
    applies: {},
    summary: { en: 'Trail barrier — backtrack or find alternate.', es: 'Barrera en sendero.' },
    steps: [
      { en: 'Retrace steps to last junction; don\u2019t proceed past hazard.', es: 'Retrocede a última intersección.' },
      { en: 'Look for an alternate route (contour, bypass).', es: 'Busca ruta alternativa.' },
      { en: 'Mark the hazard on your map/GPX for other hikers.', es: 'Marca el peligro para otros.' },
      { en: 'If no bypass, set up camp and wait for conditions or help.', es: 'Si no hay atajo, acampa y espera.' }
    ],
    escalate: { sos: false, note: { en: 'SOS if no bypass and conditions worsen.', es: 'SOS si no hay atajo.' } }
  },
  {
    id: 'advice-navigation-wrong-turn',
    category: 'navigation',
    priority: 25,
    title: { en: 'Wrong Turn', es: 'Dirección equivocada' },
    emoji: '🔁',
    applies: { phase: 'active' },
    summary: { en: 'Re-route from known point.', es: 'Recalcula desde punto conocido.' },
    steps: [
      { en: 'Identify the last place you were certain of your location.', es: 'Último lugar seguro.' },
      { en: 'Backtrack to that point rather than pushing forward.', es: 'Retrocede a ese punto.' },
      { en: 'Re-read terrain features; verify with GPS if battery allows.', es: 'Relee terreno; verifica GPS.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Night ──────────────────────────────────────────────────────
  {
    id: 'advice-night-headlamp',
    category: 'gear',
    priority: 45,
    title: { en: 'Headlamp Failure at Night', es: 'Luz frontal fallida de noche' },
    emoji: '🌙',
    applies: { isOvernight: true },
    summary: { en: 'No light after dark — stay put.', es: 'Sin luz de noche.' },
    steps: [
      { en: 'Use phone torch sparingly; red-light mode if available.', es: 'Usa linterna de teléfono.' },
      { en: 'Stay put — moving in darkness is dangerous.', es: 'Quédate; moverse es peligroso.' },
      { en: 'Signal with whistle (3 blasts = help) or mirror.', es: 'Señaliza con silbato o espejo.' },
      { en: 'Conserve phone battery for emergency only.', es: 'Ahorra batería del teléfono.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Emergency ──────────────────────────────────────────────────
  {
    id: 'advice-emergency-unplanned-overnight',
    category: 'emergency',
    priority: 10,
    title: { en: 'Unplanned Overnight', es: 'Noche inesperada' },
    emoji: '🏕️',
    applies: {},
    summary: { en: 'Stuck out — survive first, signal second.', es: 'Atrapado de noche.' },
    steps: [
      { en: 'Find or build a shelter (windbreak, tarp, snow cave).', es: 'Busca o construye refugio.' },
      { en: 'Prioritize insulation (ground, air, body heat).', es: 'Prioriza aislamiento.' },
      { en: 'Stay put if safe — rescuers look for you here.', es: 'Quédate si es seguro.' },
      { en: 'Signal: mirror, whistle (3 blasts), bright colors.', es: 'Señaliza: espejo, silbato.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if injured, hypothermic, or in immediate danger.', es: 'SOS si herido, hipotérmico, en peligro.' } }
  },
  {
    id: 'advice-emergency-lost-at-night',
    category: 'emergency',
    priority: 20,
    title: { en: 'Lost at Night', es: 'Perdido de noche' },
    emoji: '🌑',
    applies: { phase: 'active' },
    summary: { en: 'Dark + lost — stay put and signal.', es: 'Oscuridad + perdido.' },
    steps: [
      { en: 'STOP: Sit, Think, Observe, Plan — stay put if safe.', es: 'ALTO: Siéntate, Piensa, Observa, Planifica.' },
      { en: 'Conserve phone battery; use whistle every 30s.', es: 'Ahorra batería; silbata cada 30s.' },
      { en: 'Build a small fire or light source if safe + permitted.', es: 'Construye fuego si es seguro.' },
      { en: 'Use stars or moon for bearing only if experienced.', es: 'Usa estrellas solo si experimentado.' }
    ],
    escalate: { sos: true, note: { en: 'SOS after 30 min of signaling if no contact.', es: 'SOS tras 30 min de señalización.' } }
  },
  {
    id: 'advice-emergency-sos',
    category: 'emergency',
    priority: 1,
    title: { en: 'SOS Protocol', es: 'Protocolo SOS' },
    emoji: '🆘',
    applies: {},
    summary: { en: 'When self-rescue isn\u2019t enough.', es: 'Cuando el auto-rescate no basta.' },
    steps: [
      { en: 'Whistle: 3 blasts, pause, repeat (30s cycle).', es: 'Silbato: 3 toses, pausa.' },
      { en: 'Mirror: 6 flashes, pause (60s cycle).', es: 'Espejo: 6 destellos.' },
      { en: 'Stay put and conserve energy/battery.', es: 'Quédate; ahorra energía.' },
      { en: 'The app SOS button sends your location + trip details.', es: 'El botón SOS envía ubicación.' }
    ],
    escalate: { sos: true, note: { en: 'Use the app SOS button — it sends your trip details to emergency contacts.', es: 'Usa el botón SOS — envía tus datos.' } }
  },

  // ── General ────────────────────────────────────────────────────
  {
    id: 'advice-general-fire-making',
    category: 'general',
    priority: 60,
    title: { en: 'Fire Making', es: 'Hacer fuego' },
    emoji: '🔥',
    applies: {},
    summary: { en: 'Tinder → kindling → fuel.', es: 'Leña: astilla → leña.' },
    steps: [
      { en: 'Prepare tinder: birch bark, pine resin, or cotton balls + petroleum.', es: 'Prepara tinder.' },
      { en: 'Build a tee-pee or log-cabin structure for airflow.', es: 'Construye estructura.' },
      { en: 'Keep it small and dry; shield from wind with rocks.', es: 'Mantenlo pequeño y seco.' },
      { en: 'Extinguish completely with water or dirt; stir ashes.', es: 'Apaga con agua o tierra.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  // ── First Aid Kit ──────────────────────────────────────────────
  // Dynamic kit built from trip duration / conditions / companions.
  {
    id: 'first-aid-kit-plan',
    category: 'first-aid',
    priority: 2,
    title: { en: 'First Aid Kit', es: 'Botiquín de primeros auxilios' },
    emoji: '🩹',
    applies: { days: 1, cold: 5, heat: 28, remote: false, insects: false, ticks: false },
    summary: { en: 'Ultralight Essentials > First Aid kit for this trip', es: 'Kit ultraligero de Primeros Auxilios para este viaje' },
    steps: [],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
];

function pickHelperAdviceForTrip(draft, context) {
  var ctx = resolveHelperContext();
  if (context && typeof context === 'object') {
    for (var k in context) { ctx[k] = context[k]; }
  }
  if (draft && typeof draft === 'object') {
    for (var k2 in draft) { ctx[k2] = draft[k2]; }
  }

  var applicable = [];
  for (var i = 0; i < HELPER_ITEMS.length; i++) {
    if (helperAdviceApplies(HELPER_ITEMS[i], ctx)) applicable.push(HELPER_ITEMS[i]);
  }

  applicable.sort(function (a, b) {
    var pa = a.priority !== undefined ? a.priority : 999;
    var pb = b.priority !== undefined ? b.priority : 999;
    if (pa !== pb) return pa - pb;
    return (a.id || '').localeCompare(b.id || '');
  });

  var tips = [];
  var emergency = [];
  for (var j = 0; j < applicable.length; j++) {
    var rec = applicable[j];
    if (rec.escalate && rec.escalate.sos) {
      emergency.push(rec);
    } else {
      tips.push(rec);
    }
  }

  return { tips: tips, emergency: emergency };
}

if (typeof window !== 'undefined') {
  window.TravelHelperCatalog = {
    HELPER_CATEGORIES: HELPER_CATEGORIES,
    HELPER_ITEMS: HELPER_ITEMS,
    pickHelperAdviceForTrip: pickHelperAdviceForTrip,
    resolveHelperContext: resolveHelperContext,
    helperAdviceApplies: helperAdviceApplies
  };
}

export { helperAdviceApplies, resolveHelperContext, pickHelperAdviceForTrip };

