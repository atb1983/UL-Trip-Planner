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

// The predicate keys the engine above ACTUALLY reads. Declared as data so the
// test can refuse a record that carries a key nothing implements: a predicate
// with no branch is silent config — the record reads as condition-gated while
// it fires unconditionally (two records shipped that way: `isOvernight`, which
// is a CONTEXT field name, and `remote`/`insects`/`ticks`, which no context
// field ever supplied). Every key below has a probe in
// TravelHelperCatalog.tests.js that proves the branch exists.
// ── Activity vocabulary ─────────────────────────────────────────────────
// The context publishes the trip's activity as the LABEL the Trip Designer
// stores, lower-cased whole: "Hiking 🏔️" becomes 'hiking 🏔️'. The old
// comparison asked whether that string contained the record's token, and for
// the gerund forms it simply did not — 'hiking 🏔️' does not contain 'hike'
// (its fourth letter is an i, not an e), so every `applies.activity: ['hike']`
// record was dead config and the hiking advice never fired. ONE table maps a
// word to its canonical key, so a record and a label may be written whichever
// way reads best and both resolve to the same thing.
var ACTIVITY_ALIASES = {
  hike: ['hike', 'hiking', 'trek', 'trekking', 'backpacking', 'walk', 'walking', 'ramble', 'rambling', 'thruhike'],
  run: ['run', 'running', 'jog', 'jogging', 'trailrunning'],
  bike: ['bike', 'biking', 'cycle', 'cycling', 'mtb', 'mountainbike', 'mountainbiking', 'bikepacking', 'gravel'],
  ski: ['ski', 'skiing', 'snowboard', 'snowboarding', 'splitboard', 'skinning'],
  paddle: ['paddle', 'paddling', 'kayak', 'kayaking', 'canoe', 'canoeing', 'sup', 'packrafting'],
  climb: ['climb', 'climbing', 'boulder', 'bouldering', 'mountaineering', 'scramble', 'scrambling'],
  swim: ['swim', 'swimming'],
  camp: ['camp', 'camping']
};

/** The canonical key for one word, or '' when the table does not know it. */
function _activityKeyFor(word) {
  var w = String(word == null ? '' : word).toLowerCase();
  if (!w) return '';
  for (var key in ACTIVITY_ALIASES) {
    if (ACTIVITY_ALIASES[key].indexOf(w) >= 0) return key;
  }
  return '';
}

/** A crude stem used only as the LAST comparison, after the alias table: it
 *  asks whether two words are the same word written differently ('paraglide' /
 *  'paragliding'), so a sport this table has never heard of still matches.
 *  Order matters — 'ing', then a doubled final consonant ('swimm' → 'swim'),
 *  then a trailing 'e' or 's'. */
function _activityStem(word) {
  var w = String(word == null ? '' : word).toLowerCase().replace(/[^a-z]/g, '');
  if (w.length > 5 && w.slice(-3) === 'ing') w = w.slice(0, -3);
  w = w.replace(/([a-z])\1$/, '$1');
  if (w.length > 3 && w.slice(-1) === 'e') w = w.slice(0, -1);
  if (w.length > 4 && w.slice(-1) === 's') w = w.slice(0, -1);
  return w;
}

/** Does the trip's activity satisfy a record's `activity` list? Accepts the
 *  label the app stores ('Hiking 🏔️'), a bare token ('hiking'), an ARRAY of
 *  either, and a record written with either the canonical key ('hike') or the
 *  label word ('hiking'). An unknown word on both sides still matches by
 *  literal substring, so a vocabulary this table does not know keeps working. */
function helperActivityMatches(recordActivities, ctxActivity) {
  var want = recordActivities || [];
  if (!want.length) return true;
  var raw = Array.isArray(ctxActivity) ? ctxActivity.join(' ') : String(ctxActivity == null ? '' : ctxActivity);
  var hay = raw.toLowerCase();
  if (!hay) return false;
  var words = hay.split(/[^a-z]+/);
  var keys = [];
  var stems = [];
  for (var i = 0; i < words.length; i++) {
    var k = _activityKeyFor(words[i]);
    if (k && keys.indexOf(k) < 0) keys.push(k);
    var st = _activityStem(words[i]);
    if (st && stems.indexOf(st) < 0) stems.push(st);
  }
  for (var j = 0; j < want.length; j++) {
    var token = String(want[j] == null ? '' : want[j]).toLowerCase();
    if (!token) continue;
    var tokenKey = _activityKeyFor(token) || token;
    if (keys.indexOf(tokenKey) >= 0) return true;
    if (hay.indexOf(token) >= 0) return true;
    var tokenStem = _activityStem(token);
    if (tokenStem && stems.indexOf(tokenStem) >= 0) return true;
  }
  return false;
}

var HELPER_APPLIES_KEYS = [
  'rain', 'wind', 'cold', 'heat', 'overnight', 'activity', 'storm', 'phase', 'dogComing', 'days'
];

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
    var ctxActivity = (ctx.activity !== undefined && ctx.activity !== null) ? ctx.activity : ctx.activities;
    if (!helperActivityMatches(applies.activity, ctxActivity)) return false;
  }

  // days check — {min: N} (or a bare number) means the trip runs at least that
  // long. Read through the ONE trip-length field the context publishes
  // (`durationDays`), so a record never has to guess which name the context
  // uses. Records used to declare `days` and have it silently ignored — a
  // predicate that does nothing is worse than no predicate, because the record
  // reads as condition-gated when it is not.
  if (applies.days !== undefined && applies.days !== null) {
    var dMin = typeof applies.days === 'object' ? applies.days.min : applies.days;
    var ctxDays = Number(ctx.durationDays) || 0;
    if (ctxDays < dMin) return false;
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

/** The catalogue's own fact, declared instead of implied (spec §6.1 used to
 *  say "offline: true is implied — all catalog content is local"): every record
 *  here is local content with no network path, so the guarantee belongs to the
 *  CATALOGUE, once — a per-record boolean would be 121 copies of one constant
 *  and a 122nd chance to forget it.
 *
 *  The other half of that gap, `warnings: []`, is DROPPED rather than declared:
 *  nothing in the app renders a per-record caveat, so the field would be data no
 *  surface reads (see TMRAVEL spec §6.1). A future surface that has a caveat to
 *  show adds the field together with its renderer. */
var CATALOGUE_OFFLINE = true;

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
    covers: ['Shelter>Tent', 'Shelter>Groundsheet', 'Sleep>Bag'],
    tags: ['rain', 'wet', 'tent', 'shelter'],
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
    covers: ['Shelter>Tent', 'Sleep>Bag'],
    tags: ['rain', 'tent', 'leak', 'wet'],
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
    covers: ['Essentials>Navigation', 'Clothing>Shoes'],
    tags: ['rain', 'stream', 'river', 'wet'],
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
    covers: ['Shelter>Tent', 'Shelter>Tarp'],
    tags: ['shelter', 'tent', 'guy'],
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
    covers: ['Shelter>Tent', 'Shelter>Stakes'],
    tags: ['tent', 'guy', 'shelter'],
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
    covers: ['Essentials>Navigation'],
    tags: ['trail', 'map'],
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
    covers: ['Sleep>Bag', 'Clothing>Static', 'Clothing>Shell'],
    tags: ['cold', 'freeze', 'hypothermia'],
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
    covers: ['Shelter>Tent', 'Sleep>Pad', 'Sleep>Bag'],
    tags: ['cold', 'tent', 'shelter'],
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
    covers: ['Sleep>Bag', 'Sleep>Pad'],
    tags: ['cold', 'freeze'],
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
    covers: ['Essentials>Sun Protection', 'Clothing>Active Layer'],
    tags: ['water', 'hydration', 'sun'],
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
    covers: ['Shelter>Tarp'],
    tags: ['shelter', 'sun'],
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
    covers: ['Cook & Hydration>Bottle', 'Cook & Hydration>Hydration'],
    tags: ['water', 'bottle', 'hydration'],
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
    covers: ['Essentials>Navigation'],
    tags: ['trail', 'shelter'],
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
    covers: ['Shelter>Tent', 'Shelter>Tarp', 'Shelter>Bivy'],
    tags: ['shelter', 'tent'],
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
    covers: ['Essentials>First Aid', 'Clothing>Shoes'],
    tags: ['sprain', 'bleeding'],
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
    covers: ['Essentials>First Aid', 'Clothing>Socks', 'Clothing>Shoes'],
    tags: ['blister', 'cut'],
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
    covers: ['Essentials>First Aid'],
    tags: ['cut', 'bleeding'],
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
    covers: ['Essentials>First Aid'],
    tags: ['hydration'],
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
    covers: ['Essentials>First Aid'],
    tags: ['sprain'],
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
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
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
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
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
    covers: ['Clothing>Shoes'],
    tags: ['repair'],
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
    covers: ['Essentials>Repair'],
    tags: ['repair', 'trail'],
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
    covers: ['Backpack>Pack'],
    tags: ['backpack', 'belt'],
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
    covers: ['Backpack>Pack'],
    tags: ['backpack', 'strap'],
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
    covers: ['Backpack>Pack'],
    tags: ['backpack', 'strap'],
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
    covers: ['Shelter>Tent', 'Shelter>Stakes'],
    tags: ['tent', 'pole'],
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
    covers: ['Shelter>Tent', 'Sleep>Bag'],
    tags: ['tent', 'leak'],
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
    covers: ['Cook & Hydration>Stove', 'Cook & Hydration>Winter Fuel'],
    tags: ['stove', 'fire', 'fuel', 'lighter'],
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
    covers: ['Cook & Hydration>Filter'],
    tags: ['filter', 'water'],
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
    covers: ['Essentials>Headlamp'],
    tags: ['gear', 'night'],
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
    covers: ['Cook & Hydration>Bottle', 'Cook & Hydration>Hydration'],
    tags: ['water', 'hydration', 'bottle'],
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
    covers: ['Cook & Hydration>Filter', 'Cook & Hydration>Bottle'],
    tags: ['water', 'filter', 'hydration'],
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
    covers: ['Cook & Hydration>Filter'],
    tags: ['water', 'stream', 'filter'],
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
    covers: ['Companion>Dog Gear'],
    tags: ['dog'],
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
    covers: ['Companion>Dog Gear'],
    tags: ['dog', 'cut'],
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
    covers: ['Companion>Dog Gear'],
    tags: ['dog', 'water'],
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
    covers: ['Companion>Dog Gear'],
    tags: ['dog'],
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
    covers: ['Companion>Dog Gear'],
    tags: ['dog', 'lost'],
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
    covers: ['Companion>Dog Gear', 'Essentials>First Aid'],
    tags: ['dog', 'bite'],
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
    covers: ['Cook & Hydration>Food'],
    tags: ['wildlife', 'food'],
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
    covers: ['Essentials>First Aid'],
    tags: ['bite', 'bleeding'],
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
    covers: ['Essentials>Navigation', 'Essentials>Mobile'],
    tags: ['lost', 'map', 'compass', 'gps'],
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
    covers: ['Essentials>Mobile', 'Essentials>Navigation'],
    tags: ['gps', 'map', 'compass'],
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
    covers: ['Essentials>Navigation'],
    tags: ['trail', 'map'],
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
    covers: ['Essentials>Navigation'],
    tags: ['trail', 'river', 'stream'],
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
    covers: ['Essentials>Navigation'],
    tags: ['lost', 'map', 'trail'],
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
    // `overnight` is the PREDICATE key; `isOvernight` is a context FIELD and was
    // read as neither — this card was unconditional (and fired on day hikes).
    applies: { overnight: true },
    covers: ['Essentials>Headlamp'],
    tags: ['night', 'gear'],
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
    covers: ['Sleep>Bag', 'Sleep>Pad', 'Shelter>Bivy', 'Shelter>Tarp'],
    tags: ['sleep', 'cold', 'shelter'],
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
    covers: ['Essentials>Navigation', 'Essentials>Headlamp'],
    tags: ['lost', 'night', 'gps'],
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
    covers: ['Essentials>Mobile', 'Essentials>First Aid'],
    tags: ['gps'],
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
    covers: ['Cook & Hydration>Stove'],
    tags: ['fire', 'stove', 'lighter'],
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
    // `days`/`cold`/`heat` are the predicates the engine implements; this card
    // used to also declare `remote`/`insects`/`ticks`, which nothing reads (no
    // context field carries them), so the keys were dropped rather than left to
    // look like gating. See docs/03-features/TRAVEL_HELPER_PANEL_SPEC.md §5.5.
    applies: { days: 1, cold: 5, heat: 28 },
    covers: ['Essentials>First Aid'],
    tags: ['bleeding', 'blister', 'cut'],
    summary: { en: 'Ultralight Essentials > First Aid kit for this trip', es: 'Kit ultraligero de Primeros Auxilios para este viaje' },
    steps: [],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Closet coverage: Clothing ─────────────────────────────────
  // Every gear-closet subcategory is covered by at least two records (spec §14)
  // so the panel's advice reaches the whole pack, not only the weather. `covers`
  // is the machine-readable half of that promise and
  // TravelHelperCatalog.tests.js is the gate that keeps it true.
  {
    id: 'closet-clothing-accessories-1',
    category: 'gear',
    priority: 55,
    title: { en: 'Hat and Neck Shade', es: 'Sombrero y sombra para el cuello' },
    emoji: '🧢',
    applies: { heat: { min: 25 } },
    covers: ['Clothing>Accessories'],
    tags: ['sun'],
    summary: { en: 'The cheapest shade you carry is the shade you wear.', es: 'La sombra más barata es la que llevas puesta.' },
    steps: [
      { en: 'A wide brim or a cap with a neck flap beats re-applying sunscreen every hour.', es: 'Un ala ancha o una gorra con cobertor de cuello rinde más que repetir el protector cada hora.' },
      { en: 'Wet the hat or a bandana: evaporation cools the head and the back of the neck.', es: 'Moja el sombrero o un pañuelo: la evaporación enfría la cabeza y la nuca.' },
      { en: 'Keep the buff over the neck and ears even when it is not sunny — wind burns skin too.', es: 'Mantén el buff sobre el cuello y las orejas aunque no haya sol: el viento también quema.' },
      { en: 'Sunglasses stay on the eyes, not on the hat: glare off snow or water does the damage.', es: 'Las gafas de sol van en los ojos, no en el sombrero: el reflejo en nieve o agua es lo que daña.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-clothing-accessories-2',
    category: 'gear',
    priority: 60,
    title: { en: 'Lost Hat or Sunglasses', es: 'Sombrero o gafas perdidos' },
    emoji: '🕶️',
    applies: {},
    covers: ['Clothing>Accessories', 'Essentials>Sun Protection'],
    tags: ['sun', 'repair'],
    summary: { en: 'Improvise shade instead of walking on without it.', es: 'Improvisa sombra en lugar de seguir sin ella.' },
    steps: [
      { en: 'A spare cap or buff weighs almost nothing and lives in the pack, not at home.', es: 'Una gorra o un buff de repuesto pesa casi nada y vive en el mochila, no en casa.' },
      { en: 'A bandana knotted at the four corners is a hat; one across the face is a visor.', es: 'Un pañuelo anudado en las cuatro esquinas es un sombrero; uno cruzado en la cara es un visor.' },
      { en: 'A cracked frame can be taped at the bridge — better than squinting into the sun.', es: 'Una montura rota se puede pegar en el puente: mejor que encandilarse con el sol.' },
      { en: 'Without eye cover, walk in shade and re-assess before the glare gives you a headache.', es: 'Sin cobertura para los ojos, camina a la sombra y reevalúa antes de que el reflejo te dé dolor de cabeza.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-clothing-gloves-1',
    category: 'cold',
    priority: 40,
    title: { en: 'Cold Hands', es: 'Manos frías' },
    emoji: '🧤',
    applies: { cold: { max: 8 } },
    covers: ['Clothing>Gloves'],
    tags: ['cold', 'freeze'],
    summary: { en: 'Hands go numb before the rest of you notices the cold.', es: 'Las manos se entumecen antes de que el resto de ti note el frío.' },
    steps: [
      { en: 'Mittens are warmer than gloves of the same weight: fingers share one pocket of air.', es: 'Los mitones son más cálidos que los guantes del mismo peso: los dedos comparten una sola bolsa de aire.' },
      { en: 'Dry them inside your jacket next to your skin, not over a flame.', es: 'Sécalos dentro de la chaqueta contra la piel, nunca sobre una llama.' },
      { en: 'Swing your arms in wide circles to push blood back into the fingers.', es: 'Haz círculos amplios con los brazos para devolver la sangre a los dedos.' },
      { en: 'White, waxy or hard skin is frostnip: warm it under the armpit or against your belly, never rub it.', es: 'Piel blanca, cerosa o dura es congelación leve: caliéntala en la axila o contra el vientre, nunca la frotes.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-clothing-gloves-2',
    category: 'gear',
    priority: 60,
    title: { en: 'One Glove Missing', es: 'Falta un guante' },
    emoji: '🧦',
    applies: { cold: { max: 12 } },
    covers: ['Clothing>Gloves'],
    tags: ['cold', 'repair'],
    summary: { en: 'One dry pair beats a wet pair plus a spare.', es: 'Un par seco vale más que un par mojado con un repuesto.' },
    steps: [
      { en: 'A spare liner glove or a thick sock on the bare hand holds warmth.', es: 'Un guante interior de repuesto o un calcetín grueso en la mano desnuda retiene el calor.' },
      { en: 'Keep the bare hand in a pocket against your body, and swap which hand carries the pole.', es: 'Deja la mano desnuda en el bolsillo contra el cuerpo y alterna qué mano lleva el bastón.' },
      { en: 'Dry the survivor inside your layers so you never have two cold hands at once.', es: 'Seca el que queda dentro de tus capas para no tener dos manos frías a la vez.' },
      { en: 'Retrace the last few hundred metres while the light is good — a dropped glove is usually right there.', es: 'Vuelve sobre los últimos metros con luz: un guante perdido suele estar ahí mismo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-clothing-active-layer-1',
    category: 'heat',
    priority: 45,
    title: { en: 'Strip Layers Before You Sweat', es: 'Quita capas antes de sudar' },
    emoji: '🎽',
    applies: { heat: { min: 20 } },
    covers: ['Clothing>Active Layer'],
    tags: ['hydration'],
    summary: { en: 'Sweat is the wet that chills you the moment you stop.', es: 'El sudor es la humedad que te enfría en cuanto te detienes.' },
    steps: [
      { en: 'Open the pit zips and take off the active layer on the climb, before you are wet.', es: 'Abre las cremalleras de las axilas y quítate la capa activa en la subida, antes de mojarte.' },
      { en: 'Put it back on within a minute of stopping — cooled sweat is the beginning of hypothermia.', es: 'Vuelve a ponértela en el primer minuto tras parar: el sudor enfriado es el inicio de la hipotermia.' },
      { en: 'Carry one dry spare layer you have not worn, for the summit and the camp.', es: 'Lleva una capa seca de repuesto sin usar, para la cima y el campamento.' },
      { en: 'Drink before you feel thirsty; on a hot climb thirst already means you are behind.', es: 'Bebe antes de tener sed; en una subida con calor la sed ya significa que vas tarde.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-clothing-static-1',
    category: 'cold',
    priority: 35,
    title: { en: 'Cold at Camp', es: 'Frío en el campamento' },
    emoji: '🧥',
    applies: { cold: { max: 10 }, overnight: true },
    covers: ['Clothing>Static', 'Sleep>Accessories'],
    tags: ['cold', 'sleep'],
    summary: { en: 'The puffy layer is for standing still, not for walking.', es: 'La capa de plumas es para estar quieto, no para caminar.' },
    steps: [
      { en: 'Put the static layer on the second you stop, while your body is still warm.', es: 'Ponte la capa estática justo al detenerte, mientras el cuerpo aún está caliente.' },
      { en: 'Keep it in a dry sack: wet down or synthetic loses most of its warmth.', es: 'Guárdala en una bolsa seca: el plumón o sintético mojado pierde casi todo su calor.' },
      { en: 'Hat, dry socks and gloves on at camp — the head and feet radiate the most heat.', es: 'Sombrero, calcetines secos y guantes en el campamento: la cabeza y los pies irradian más calor.' },
      { en: 'Eat a hot, fatty meal before bed; digestion is a furnace that runs all night.', es: 'Come algo caliente y con grasa antes de dormir: la digestión es una estufa que trabaja toda la noche.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-clothing-shell-1',
    category: 'wind',
    priority: 35,
    title: { en: 'Wind on the Ridge', es: 'Viento en la cresta' },
    emoji: '🌬️',
    applies: { wind: { min: 25 } },
    covers: ['Clothing>Shell'],
    tags: ['cold', 'shelter'],
    summary: { en: 'Moving air strips heat faster than cold air alone.', es: 'El aire en movimiento quita calor más rápido que el frío solo.' },
    steps: [
      { en: 'Hardshell on BEFORE the exposed ridge, not once you are already cold.', es: 'La chaqueta dura va ANTES de la cresta expuesta, no cuando ya tienes frío.' },
      { en: 'Hood up, cuffs sealed, and the pack hip belt snug so the shell cannot flap.', es: 'Capucha puesta, puños sellados y el cinturón del mochila ajustado para que no aletee.' },
      { en: 'Eat and drink in the lee of a rock or a wall — not in the wind you are trying to escape.', es: 'Come y bebe al abrigo de una roca o un muro, no en el viento del que intentas escapar.' },
      { en: 'If the wind is pushing you off balance, stop: turning back is the wind decision, not a failure.', es: 'Si el viento te desequilibra, detente: volver es la decisión del viento, no un fracaso.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-clothing-bottoms-1',
    category: 'rain',
    priority: 50,
    title: { en: 'Wet Legs All Day', es: 'Piernas mojadas todo el día' },
    emoji: '🩳',
    applies: { rain: true },
    covers: ['Clothing>Bottoms'],
    tags: ['rain', 'wet'],
    summary: { en: 'Wet legs are a blister and chafing machine.', es: 'Las piernas mojadas son una máquina de ampollas y rozaduras.' },
    steps: [
      { en: 'Rain pants go OVER the boot cuff, not tucked inside it, or water runs into the boot.', es: 'El pantalón de lluvia va POR ENCIMA de la bota, no por dentro, o el agua entra en la bota.' },
      { en: 'If you have a spare, wring the wet ones out and rotate them at the next break.', es: 'Si tienes repuesto, escurre los mojados y altérnalos en la próxima pausa.' },
      { en: 'Sit on your pack instead of wet ground — a wet seat soaks the layer above the legs.', es: 'Siéntate en el mochila en vez del suelo mojado: un asiento húmedo empapa la capa de encima.' },
      { en: 'Change into dry bottoms before bed: sleeping in wet clothing is how a cold night becomes a dangerous one.', es: 'Cámbiate a un pantalón seco antes de dormir: dormir mojado es como una noche fría se vuelve peligrosa.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-clothing-bottoms-2',
    category: 'injury',
    priority: 55,
    title: { en: 'Chafing', es: 'Rozaduras' },
    emoji: '🩹',
    applies: {},
    covers: ['Clothing>Bottoms'],
    tags: ['cut', 'blister'],
    summary: { en: 'Chafe gets worse with every step, never better.', es: 'La rozadura empeora con cada paso, nunca mejora.' },
    steps: [
      { en: 'Stop at the first hot spot, not when it is raw: clean it and let the skin dry.', es: 'Párate en el primer punto caliente, no cuando ya esté en carne viva: límpialo y deja secar la piel.' },
      { en: 'Barrier cream or a wide tape patch over the area, not a small plaster.', es: 'Crema de barrera o una cinta ancha sobre la zona, no una tirita pequeña.' },
      { en: 'Change what touches it: shorts length, seam position, or a second layer.', es: 'Cambia lo que roza: el largo del short, la costura o una segunda capa.' },
      { en: 'Shorten your stride until it calms — a limp moves the chafe somewhere else.', es: 'Acorta el paso hasta que se calme: cojear traslada la rozadura a otro sitio.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-clothing-socks-1',
    category: 'rain',
    priority: 45,
    title: { en: 'Wet Socks and Trench Foot', es: 'Calcetines mojados y pie de trinchera' },
    emoji: '🧦',
    applies: { rain: true, overnight: true },
    covers: ['Clothing>Socks', 'Clothing>Shoes'],
    tags: ['wet', 'rain', 'blister'],
    summary: { en: 'Feet that stay wet for hours stop being a comfort problem.', es: 'Los pies mojados durante horas dejan de ser un problema de comodidad.' },
    steps: [
      { en: 'Dry socks are kit, not a luxury: carry a spare pair and keep it dry.', es: 'Los calcetines secos son equipo, no lujo: lleva un par de repuesto y mantenlo seco.' },
      { en: 'Rotate at every stop — wet pair in the pack, dry pair on the feet.', es: 'Alterna en cada pausa: el par mojado al mochila y el seco a los pies.' },
      { en: 'Air the feet and dry between the toes whenever you sit down.', es: 'Airea los pies y seca entre los dedos cada vez que te sientas.' },
      { en: 'At camp: dry socks, warm the feet, and check for white, wrinkled, numb skin — that is trench foot, not just cold.', es: 'En el campamento: calcetines secos, calienta los pies y revisa piel blanca, arrugada o dormida: eso es pie de trinchera, no solo frío.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Closet coverage: Companion ────────────────────────────────
  {
    id: 'closet-companion-dog-sleep-1',
    category: 'emergency',
    priority: 25,
    title: { en: 'Cold Dog at Night', es: 'Perro con frío de noche' },
    emoji: '🐶',
    applies: { cold: { max: 5 }, dogComing: true },
    covers: ['Companion>Dog Sleep'],
    tags: ['dog', 'cold'],
    summary: { en: 'A dog loses heat through the ground under it.', es: 'Un perro pierde calor por el suelo que tiene debajo.' },
    steps: [
      { en: 'Insulate UNDER the dog: a closed-cell pad plus a dog bag, or your spare puffy.', es: 'Aísla DEBAJO del perro: una esterilla de célula cerrada más un saco para perro, o tu plumas de repuesto.' },
      { en: 'Dry a wet dog before it sleeps — wet fur on a cold night is how dogs become hypothermic.', es: 'Seca al perro mojado antes de dormir: pelaje húmedo en noche fría es como un perro se hipotermia.' },
      { en: 'Share your own warmth: bring the dog inside your bag or against your body if it is shivering.', es: 'Comparte tu calor: mete al perro en tu saco o contra tu cuerpo si está temblando.' },
      { en: 'A small dog goes inside your jacket; a large one gets the pad and a windproof layer over it.', es: 'Un perro pequeño va dentro de tu chaqueta; uno grande recibe la esterilla y una capa cortaviento encima.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A dog that shivers hard, is dull, or will not stand needs a vet — call them if it does not warm up quickly.',
        es: 'Un perro que tiembla fuerte, está apagado o no se levanta necesita veterinario: llámalo si no se calienta rápido.'
      }
    }
  },
  {
    id: 'closet-companion-dog-sleep-2',
    category: 'general',
    priority: 62,
    title: { en: 'Dog Keeps You Awake', es: 'El perro no te deja dormir' },
    emoji: '🐾',
    applies: { dogComing: true, overnight: true },
    covers: ['Companion>Dog Sleep'],
    tags: ['dog', 'sleep'],
    summary: { en: 'A tired dog is a quiet dog.', es: 'Un perro cansado es un perro silencioso.' },
    steps: [
      { en: 'Long sniff-and-play before dark so the energy goes out in daylight.', es: 'Juego y olfateo largo antes del anochecer para gastar la energía con luz.' },
      { en: 'Settle the dog on its own mat next to you — the same place every night, not the middle of the tent.', es: 'Acuesta al perro en su propia esterilla junto a ti: el mismo sitio cada noche, no en medio de la tienda.' },
      { en: 'Keep the home routine: the same cue word and the same mat travel well.', es: 'Mantén la rutina de casa: la misma palabra clave y la misma esterilla funcionan de viaje.' },
      { en: 'In heat, a cooling mat or a wet bandana; the dog decides its own sleep, not you.', es: 'Con calor, una esterilla refrescante o un pañuelo mojado; el perro decide su sueño, no tú.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Closet coverage: Sleep ─────────────────────────────────
  {
    id: 'closet-sleep-top-1',
    category: 'cold',
    priority: 30,
    title: { en: 'No Warm Torso Layer at Night', es: 'Sin capa cálida de torso por la noche' },
    emoji: '👕',
    applies: { cold: { max: 5 }, overnight: true },
    covers: ['Sleep>Top'],
    tags: ['cold', 'sleep'],
    summary: { en: 'A dry sleep top is the cheapest 5 °C you can add to a bag rating.', es: 'Una camiseta seca de dormir es el 5 °C más barato que puedes añadir a un saco.' },
    steps: [
      { en: 'Keep one top that never leaves the bag: worn only at night, so it is always dry.', es: 'Guarda una camiseta que nunca salga del saco: solo de noche, así siempre está seca.' },
      { en: 'Put it on BEFORE you get in the bag, not after you are already cold.', es: 'Póntela ANTES de meterte en el saco, no cuando ya tengas frío.' },
      { en: 'A hooded top seals the gap at the neck where a bag loses most of its warmth.', es: 'Una camiseta con capucha sella el hueco del cuello, donde el saco pierde más calor.' },
      { en: 'The damp hiking shirt goes in the pack, not into the bag with you.', es: 'La camiseta húmeda del día va al mochila, no contigo dentro del saco.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-sleep-top-2',
    category: 'general',
    priority: 58,
    title: { en: 'Wear Tomorrow\u2019s Layers to Bed', es: 'Duerme con la ropa de mañana' },
    emoji: '🛌',
    applies: { overnight: true },
    covers: ['Sleep>Top', 'Clothing>Static'],
    tags: ['sleep', 'cold'],
    summary: { en: 'The clothes you will wear tomorrow are tonight\u2019s insulation.', es: 'La ropa que llevarás mañana es el aislamiento de esta noche.' },
    steps: [
      { en: 'Sleep in tomorrow\u2019s DRY layers: they insulate now and are warm to put on at dawn.', es: 'Duerme con las capas SECAS de mañana: aíslan ahora y están cálidas al amanecer.' },
      { en: 'Hat, socks and gloves count — extremities first, always.', es: 'Sombrero, calcetines y guantes cuentan: las extremidades primero, siempre.' },
      { en: 'Socks and a hat inside the bag stay dry; boots outside the bag stay frozen but usable.', es: 'Los calcetines y el sombrero dentro del saco se mantienen secos; las botas fuera se congelan pero sirven.' },
      { en: 'Put the boots\u2019 insoles in your bag overnight so the first step is not a cold one.', es: 'Mete las plantillas de las botas en el saco: el primer paso no será helado.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-sleep-bottoms-1',
    category: 'cold',
    priority: 28,
    title: { en: 'Cold Legs at Night', es: 'Piernas frías de noche' },
    emoji: '🧣',
    applies: { cold: { max: 3 }, overnight: true },
    covers: ['Sleep>Bottoms'],
    tags: ['cold', 'sleep'],
    summary: { en: 'Legs cool a bag from the bottom up.', es: 'Las piernas enfrían el saco de abajo hacia arriba.' },
    steps: [
      { en: 'A dedicated dry baselayer for the legs; hiking pants are damp and stay out of the bag.', es: 'Una capa base seca para las piernas; el pantalón del día está húmedo y se queda fuera del saco.' },
      { en: 'A hot-water bottle at the feet warms the whole bag in twenty minutes.', es: 'Una botella de agua caliente a los pies calienta todo el saco en veinte minutos.' },
      { en: 'Tuck the bag\u2019s draft collar and close the hood around the shoulders.', es: 'Mete el cuello del saco y cierra la capucha alrededor de los hombros.' },
      { en: 'If you are still cold after eating, you are under-insulated, not unlucky: wear more.', es: 'Si sigues con frío después de comer, te falta aislamiento, no suerte: ponte más.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-sleep-bottoms-2',
    category: 'injury',
    priority: 52,
    title: { en: 'Leg Cramps in the Bag', es: 'Calambres de piernas en el saco' },
    emoji: '🦵',
    applies: { overnight: true },
    covers: ['Sleep>Bottoms', 'Sleep>Accessories'],
    tags: ['sleep', 'hydration'],
    summary: { en: 'Night cramps are usually cold legs plus a long day\u2019s dehydration.', es: 'Los calambres nocturnos suelen ser piernas frías más un día largo de deshidratación.' },
    steps: [
      { en: 'Stretch the calf: pull the toes up toward the knee and hold while it releases.', es: 'Estira el gemelo: lleva los dedos hacia la rodilla y mantén hasta que ceda.' },
      { en: 'Warm the legs — dry bottoms or the hot-water bottle at the feet.', es: 'Calienta las piernas: capa seca o la botella caliente a los pies.' },
      { en: 'Drink and add salt to dinner; cramps often arrive on a low-sodium day.', es: 'Bebe y añade sal a la cena; los calambres llegan tras un día con poca sal.' },
      { en: 'If one leg is swollen, hot and painful to touch after a long day, treat it as a serious problem and get help.', es: 'Si una pierna está hinchada, caliente y duele al tocarla tras un día largo, trátalo como algo grave y busca ayuda.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-sleep-accessories-1',
    category: 'general',
    priority: 60,
    title: { en: 'Pillow and Eye Mask', es: 'Almohada y antifaz' },
    emoji: '💤',
    applies: { overnight: true },
    covers: ['Sleep>Accessories'],
    tags: ['sleep'],
    summary: { en: 'Sleep you can actually get is safety equipment on a multi-day trip.', es: 'Dormir de verdad es equipo de seguridad en un viaje de varios días.' },
    steps: [
      { en: 'Stuff your spare clothes into a stuff sack: a pillow costs no extra weight.', es: 'Mete la ropa de repuesto en una bolsa de compresión: la almohada no cuesta peso extra.' },
      { en: 'An eye mask beats a long summer evening, and a buff over the eyes works too.', es: 'Un antifaz gana a una tarde larga de verano, y un buff sobre los ojos también sirve.' },
      { en: 'Keep the headlamp and water inside the tent at arm\u2019s reach.', es: 'Ten la linterna y el agua dentro de la tienda, al alcance de la mano.' },
      { en: 'A flat pitch with the bag\u2019s pad fully inflated matters more than any accessory.', es: 'Un suelo plano y la esterilla bien inflada importan más que cualquier accesorio.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-sleep-accessories-2',
    category: 'general',
    priority: 65,
    title: { en: 'Noisy Camp', es: 'Campamento ruidoso' },
    emoji: '🔇',
    applies: { overnight: true },
    covers: ['Sleep>Accessories'],
    tags: ['sleep'],
    summary: { en: 'Earplugs are the lightest sleep upgrade you can pack.', es: 'Los tapones son la mejora de sueño más ligera que puedes llevar.' },
    steps: [
      { en: 'Pitch away from the kitchen and the group: smoke, talk and footsteps all travel.', es: 'Móntate lejos de la cocina y del grupo: el humo, las voces y los pasos viajan.' },
      { en: 'Earplugs for a shared shelter, a river, or a hut full of strangers.', es: 'Tapones para un refugio compartido, un río o una cabaña llena de desconocidos.' },
      { en: 'Use the wind: camp on the lee side so the tent is not flapping all night.', es: 'Aprovecha el viento: acampa al abrigo para que la tienda no aletee toda la noche.' },
      { en: 'If you cannot sleep, eat and drink something warm and re-check your insulation.', es: 'Si no puedes dormir, come y bebe algo caliente y revisa tu aislamiento.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Closet coverage: Shelter ───────────────────────────────
  {
    id: 'closet-shelter-groundsheet-1',
    category: 'rain',
    priority: 35,
    title: { en: 'Groundsheet Under the Pad', es: 'Base impermeable bajo la esterilla' },
    emoji: '🟦',
    applies: { rain: true, overnight: true },
    covers: ['Shelter>Groundsheet', 'Sleep>Pad'],
    tags: ['rain', 'wet', 'tent'],
    summary: { en: 'The groundsheet keeps the underside of the pad dry.', es: 'La base impermeable mantiene seco el envés de la esterilla.' },
    steps: [
      { en: 'Size it to the tent floor: a sheet wider than the tent collects rain and runs it under you.', es: 'Córtala al tamaño del suelo: una manta más ancha que la tienda recoge lluvia y la mete debajo de ti.' },
      { en: 'Groundsheet under the pad, pad under the bag — in that order, inside the tent.', es: 'Base bajo la esterilla y esterilla bajo el saco: en ese orden, dentro de la tienda.' },
      { en: 'A tarp does the same job for a bivy or a tarp shelter; a foot too much is fine there.', es: 'Una lona hace lo mismo bajo un vivac o una tienda de lona; ahí un palmo de más está bien.' },
      { en: 'Shake it out in the morning; folding a wet sheet into a dry pack wets everything it touches.', es: 'Sacúdela por la mañana; doblar una manta mojada en la mochila moja todo lo que toca.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Closet coverage: Cook & Hydration ─────────────────────────
  {
    id: 'closet-cook-hydration-winter-fuel-1',
    category: 'cold',
    priority: 30,
    title: { en: 'Cold Fuel Won\u2019t Pressurize', es: 'El combustible frío no da presión' },
    emoji: '❄️',
    applies: { cold: { max: 0 } },
    covers: ['Cook & Hydration>Winter Fuel', 'Cook & Hydration>Stove'],
    tags: ['stove', 'fuel', 'cold', 'fire'],
    summary: { en: 'Canister gas loses pressure near freezing; liquid fuel does not.', es: 'El gas en cartucho pierde presión cerca del cero; el líquido no.' },
    steps: [
      { en: 'Sleep with the canister in your bag or carry it inside your jacket before you cook.', es: 'Duerme con el cartucho en el saco o llévalo dentro de la chaqueta antes de cocinar.' },
      { en: 'Warm it with body heat only. Never a flame, never a stove-top \u201Cpre-heat\u201D, never near the tent.', es: 'Calienta solo con el calor del cuerpo. Nunca con llama, nunca sobre el quemador, nunca cerca de la tienda.' },
      { en: 'Below freezing, a liquid-fuel stove (white gas) is the reliable answer; that is what Winter Fuel means.', es: 'Bajo cero, una estufa de combustible líquido (gasolina blanca) es la respuesta fiable: eso significa Combustible de invierno.' },
      { en: 'A windscreen and a lid cut fuel use in half; a cold stove is also a slow stove.', es: 'Un cortavientos y una tapa reducen el consumo a la mitad; una estufa fría también es una estufa lenta.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-cook-hydration-cookware-1',
    category: 'general',
    priority: 55,
    title: { en: 'One Pot, One Mug', es: 'Una olla, una taza' },
    emoji: '🍲',
    applies: { overnight: true },
    covers: ['Cook & Hydration>Cookware'],
    tags: ['food'],
    summary: { en: 'Every extra pot is weight carried for one job.', es: 'Cada olla extra es peso que llevas para una sola tarea.' },
    steps: [
      { en: 'One pot plus one mug covers boil, eat and drink; eat out of the pot, skip the bowl.', es: 'Una olla y una taza cubren hervir, comer y beber; come de la olla y ahorra el bol.' },
      { en: 'A lid saves roughly a fifth of the fuel and a lot of waiting.', es: 'Una tapa ahorra casi un quinto del combustible y mucha espera.' },
      { en: 'A pot grab or a bandana as a handle keeps fingers off hot metal.', es: 'Un agarre o un pañuelo como asa evita que los dedos toquen el metal caliente.' },
      { en: 'Keep the pot clean as you go; tomorrow\u2019s meal tastes like tonight\u2019s leftovers otherwise.', es: 'Limpia la olla mientras cocinas; si no, la comida de mañana sabrá a la de hoy.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-cook-hydration-cookware-2',
    category: 'general',
    priority: 64,
    title: { en: 'Burnt Pot or Stuck Food', es: 'Olla quemada o comida pegada' },
    emoji: '🥘',
    applies: {},
    covers: ['Cook & Hydration>Cookware'],
    tags: ['food', 'repair'],
    summary: { en: 'A scorched pot flavours everything cooked in it after.', es: 'Una olla quemada da sabor a todo lo que cocines después.' },
    steps: [
      { en: 'Scrape with sand and a stick; keep soap away from anything you will drink from.', es: 'Raspa con arena y un palo; mantén el jabón lejos de lo que uses para beber.' },
      { en: 'Simmer a little water in it; most stuck food lifts without scrubbing.', es: 'Hierve un poco de agua: casi todo lo pegado se suelta sin fregar.' },
      { en: 'Food sticking means too little water or too much flame, not too little stirring.', es: 'Que se pegue significa poca agua o demasiada llama, no falta de remover.' },
      { en: 'Cook the easy meal tonight and save the pot for a cold soak if it is truly ruined.', es: 'Prepara la comida fácil esta noche y deja la olla en remojo si de verdad se arruinó.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'closet-cook-hydration-food-1',
    category: 'heat',
    priority: 35,
    title: { en: 'Food Spoils in the Heat', es: 'La comida se echa a perder con el calor' },
    emoji: '🥫',
    applies: { heat: { min: 28 } },
    covers: ['Cook & Hydration>Food'],
    tags: ['food', 'wildlife'],
    summary: { en: 'Heat turns a packed lunch into a hazard in one afternoon.', es: 'El calor convierte el almuerzo en un riesgo en una tarde.' },
    steps: [
      { en: 'Keep food out of the pack\u2019s sun-facing pocket and out of the tent.', es: 'Mantén la comida fuera del bolsillo soleado del mochila y fuera de la tienda.' },
      { en: 'Eat the perishables first: day one for fresh, days two and three for cured and hard.', es: 'Come primero lo perecedero: lo fresco el día uno, lo curado y duro los días dos y tres.' },
      { en: 'Hard cheese, cured meat, nuts and dried fruit survive heat; anything creamy does not.', es: 'El queso duro, la carne curada, los frutos secos y la fruta seca aguantan el calor; lo cremoso no.' },
      { en: 'Smell is the wildlife problem, so a hot day is also a bear-can day.', es: 'El olor es el problema con la fauna: un día caluroso también es día de bote anti-osos.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },

  // ── Closet coverage: Essentials ──────────────────────────────
  {
    id: 'closet-essentials-sun-protection-1',
    category: 'emergency',
    priority: 25,
    title: { en: 'Sunburn at Altitude', es: 'Quemadura solar en altitud' },
    emoji: '🧴',
    applies: { heat: { min: 24 } },
    covers: ['Essentials>Sun Protection'],
    tags: ['sun', 'water'],
    summary: { en: 'UV climbs with altitude and snow reflects it twice.', es: 'La radiación UV aumenta con la altitud y la nieve la refleja dos veces.' },
    steps: [
      { en: 'Re-apply every two hours and after any sweating: sweat washes it off.', es: 'Reaplica cada dos horas y después de sudar: el sudor la elimina.' },
      { en: 'The misses are always the same — ears, neck, lips, knees, and the strip the pack straps cover.', es: 'Los olvidos son siempre los mismos: orejas, cuello, labios, rodillas y la franja que tapan las correas.' },
      { en: 'Burned skin plus heat means drink more and stay in the shade until the burn settles.', es: 'Piel quemada con calor significa beber más y quedarse a la sombra hasta que la quemadura ceda.' },
      { en: 'A blistering burn over a large area needs cover, water and a way out, not another day of walking.', es: 'Una quemadura ampollosa en una zona amplia necesita cobertura, agua y salida, no otro día caminando.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Sunburn with dizziness, nausea, headache or confusion is heat illness — use the SOS flow.',
        es: 'Quemadura con mareo, náuseas, dolor de cabeza o confusión es enfermedad por calor: usa el flujo SOS.'
      }
    }
  }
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

// ── Issue chips + urgency (spec §15.2) ───────────────────────────────────
// ONE chip row and ONE vocabulary, declared next to the records whose tags it
// matches so a chip can never drift from the content it filters. The chip
// LABELS are i18n (`travelHelper.issue.<id>`); the emoji and the tag set are
// data. A chip matches a record when they share at least one tag — the record's
// other tags stay meaningful, so "Tent Leakage" (tent, leak, rain, wet) is
// reachable from the Shelter chip and the Rain chip without being duplicated.
var HELPER_ISSUES = [
  { id: 'backpack', emoji: '🎒', tags: ['backpack', 'belt', 'strap', 'frame'] },
  { id: 'shelter', emoji: '⛺', tags: ['tent', 'shelter', 'leak', 'pole', 'guy'] },
  { id: 'fire', emoji: '🔥', tags: ['fire', 'stove', 'lighter', 'fuel'] },
  { id: 'dog', emoji: '🐕', tags: ['dog'] },
  { id: 'firstAid', emoji: '🤕', tags: ['bleeding', 'blister', 'sprain', 'cut', 'bite'] },
  { id: 'nav', emoji: '🧭', tags: ['lost', 'gps', 'map', 'compass', 'trail'] },
  { id: 'rain', emoji: '🌧️', tags: ['rain', 'wet', 'stream', 'river'] },
  { id: 'cold', emoji: '❄️', tags: ['cold', 'freeze', 'hypothermia', 'ice'] },
  { id: 'water', emoji: '💧', tags: ['water', 'hydration', 'filter', 'bottle'] }
];

// Every tag a record may carry. The chip tags above are the crossing ISSUES;
// the rest are honest metadata with no chip of their own (a bike puncture has
// no chip row but is still a fact about the record). All of them are validated,
// so a typo'd tag is a test failure rather than a record that never appears.
var HELPER_TAGS = [
  'backpack', 'belt', 'strap', 'frame',
  'tent', 'shelter', 'leak', 'pole', 'guy',
  'fire', 'stove', 'lighter', 'fuel',
  'dog',
  'bleeding', 'blister', 'sprain', 'cut', 'bite',
  'lost', 'gps', 'map', 'compass', 'trail',
  'rain', 'wet', 'stream', 'river',
  'cold', 'freeze', 'hypothermia', 'ice',
  'water', 'hydration', 'filter', 'bottle',
  'sun', 'sleep', 'food', 'gear', 'repair', 'bike', 'night', 'wildlife'
];

/** Does this record carry any of an issue chip's tags? An unknown chip id
 *  matches nothing (fail closed) — a chip whose id drifted must show an empty
 *  list that the test catches, not the whole catalogue. */
function helperAdviceMatchesIssue(advice, issueId) {
  if (!advice || !issueId) return false;
  for (var i = 0; i < HELPER_ISSUES.length; i++) {
    if (HELPER_ISSUES[i].id !== issueId) continue;
    var want = HELPER_ISSUES[i].tags;
    var have = advice.tags || [];
    for (var j = 0; j < have.length; j++) {
      if (want.indexOf(have[j]) >= 0) return true;
    }
    return false;
  }
  return false;
}

/** Urgency is the SOS claim the escalation chain already trusts — NOT a second
 *  reading of `priority`, which stays a ranking. Only a record that asks for
 *  the SOS flow is "urgent". */
function helperAdviceIsUrgent(advice) {
  return !!(advice && advice.escalate && advice.escalate.sos === true);
}

/** The ONE filter predicate, shared by the panel and its tests: category (the
 *  existing pill row), issue chip, and the urgency toggle. Search stays in the
 *  panel because it matches RENDERED text, which is a locale question. */
function helperAdvicePasses(advice, filters) {
  filters = filters || {};
  if (filters.category && filters.category !== 'all' && advice.category !== filters.category) return false;
  if (filters.issue && !helperAdviceMatchesIssue(advice, filters.issue)) return false;
  if (filters.urgentOnly && !helperAdviceIsUrgent(advice)) return false;
  return true;
}

// ── Triage assistant: symptom → record (spec §15.4) ─────────────────────────
//
// The filter row answers "show me everything about cold" — which needs the
// reader to already know the word. The triage tree answers the case that comes
// BEFORE that: something is wrong, and the reader is panicking, hurt, or simply
// does not know whether a swollen ankle is `injury`, `gear` or `general`.
//
// It is a POINTER TABLE, not advice. A leaf is an ordered list of record ids —
// most urgent first — and every label is an i18n key the panel resolves
// (`travelHelper.triage.*`). So the tree can never duplicate a step, cannot go
// half-translated, cannot contradict the catalogue's own urgency data, and adds
// no prose: the record the tree points at IS the answer, with its steps in its
// own { en, es }.
//
// Narrow on purpose: eight locations, two to five symptoms each. Every extra
// branch is one more place a frightened reader drops out, and a symptom that
// cannot be named in three words is a symptom nobody clicks.
var HELPER_TRIAGE = [
  {
    id: 'head',
    emoji: '\uD83E\uDDE0',
    symptoms: [
      {
        id: 'bleeding',
        // Severity changes WHICH record leads — the SOS chain first when the
        // bleeding is heavy, the field wound when it is a trickle — but never
        // WHETHER the advice exists. Both answers are the cut record.
        severity: ['trickle', 'heavy'],
        records: ['advice-injury-cut'],
        bySeverity: {
          trickle: ['advice-injury-cut'],
          heavy: ['advice-emergency-sos', 'advice-injury-cut']
        }
      },
      {
        id: 'headache',
        records: ['advice-heat-exhaustion', 'advice-cold-hypothermia', 'advice-hydration-shortage']
      },
      {
        id: 'confused',
        records: ['advice-heat-exhaustion', 'advice-heat-shade-rest', 'advice-hydration-shortage']
      }
    ]
  },
  {
    id: 'torso',
    emoji: '\u2764\uFE0F',
    symptoms: [
      { id: 'chestPain', records: ['advice-emergency-sos'] },
      { id: 'nausea', records: ['advice-heat-exhaustion', 'advice-hydration-shortage'] },
      { id: 'stomach', records: ['advice-hydration-contaminated', 'advice-hydration-shortage'] }
    ]
  },
  {
    id: 'limbs',
    emoji: '\uD83E\uDDB5',
    symptoms: [
      { id: 'sprain', records: ['advice-injury-sprain-ankle'] },
      {
        id: 'cantWalk',
        records: ['advice-emergency-sos', 'advice-injury-sprain-ankle', 'advice-emergency-unplanned-overnight']
      },
      { id: 'cut', records: ['advice-injury-cut'] },
      { id: 'bite', records: ['advice-animal-snake-bite'] }
    ]
  },
  {
    id: 'feet',
    emoji: '\uD83D\uDC23',
    symptoms: [
      { id: 'blister', records: ['advice-injury-blister', 'closet-clothing-socks-1'] },
      { id: 'rub', records: ['advice-injury-blister', 'closet-clothing-bottoms-2'] },
      { id: 'wetFeet', records: ['closet-clothing-socks-1', 'advice-cold-hypothermia'] }
    ]
  },
  {
    id: 'dog',
    emoji: '\uD83D\uDC15',
    symptoms: [
      { id: 'vomit', records: ['advice-animal-dog-vomit'] },
      { id: 'wound', records: ['advice-animal-dog-snake'] },
      { id: 'lame', records: ['advice-animal-dog-paw'] },
      // Dog leaves point at DOG records only. A human-navigability fallback
      // here would answer "my dog is separated" on a trip with no dog, and the
      // panel would then offer a "Dog" question it cannot really answer.
      { id: 'separated', records: ['advice-animal-dog-separated'] },
      { id: 'hot', records: ['advice-animal-dog-heat'] }
    ]
  },
  {
    id: 'camp',
    emoji: '\u26FA',
    symptoms: [
      { id: 'leak', records: ['advice-rain-tent-leakage', 'advice-gear-tent-sleep-leak', 'advice-rain'] },
      { id: 'pole', records: ['advice-gear-tent-pole', 'advice-wind-guyline'] },
      { id: 'wind', records: ['advice-wind-shelter', 'advice-wind-guyline', 'advice-storm-lightning'] },
      { id: 'noShelter', records: ['advice-storm-shelter', 'advice-wind-shelter', 'advice-emergency-unplanned-overnight'] }
    ]
  },
  {
    id: 'nav',
    emoji: '\uD83E\uDDED',
    symptoms: [
      { id: 'lost', records: ['advice-navigation-lost', 'advice-navigation-wrong-turn'] },
      { id: 'gps', records: ['advice-navigation-gps-dead', 'advice-navigation-lost'] },
      { id: 'whiteout', records: ['advice-navigation-lost', 'advice-wind-ridges', 'advice-navigation-overgrown'] },
      { id: 'atNight', records: ['advice-emergency-lost-at-night', 'advice-night-headlamp'] }
    ]
  },
  {
    id: 'water',
    emoji: '\uD83D\uDCA7',
    symptoms: [
      { id: 'runningOut', records: ['advice-hydration-shortage', 'advice-heat-extra-water', 'advice-hydration-finding-water'] },
      { id: 'suspect', records: ['advice-hydration-contaminated', 'advice-gear-filter-clog'] },
      { id: 'filter', records: ['advice-gear-filter-clog', 'advice-hydration-contaminated', 'advice-hydration-finding-water'] }
    ]
  }
];

/** The triage location node, or null for an id the tree does not carry. */
function triageLocation(locationId) {
  if (!locationId) return null;
  for (var i = 0; i < HELPER_TRIAGE.length; i++) {
    if (HELPER_TRIAGE[i].id === locationId) return HELPER_TRIAGE[i];
  }
  return null;
}

/** The symptom node inside a location, or null. Fail closed: a symptom id that
 *  belongs to another location resolves to nothing rather than to that
 *  location's first symptom. */
function triageSymptom(locationId, symptomId) {
  var loc = triageLocation(locationId);
  if (!loc || !symptomId) return null;
  var symptoms = loc.symptoms || [];
  for (var i = 0; i < symptoms.length; i++) {
    if (symptoms[i].id === symptomId) return symptoms[i];
  }
  return null;
}

/** The ORDERED record ids one leaf points at, or `[]` for a path the tree does
 *  not resolve. Severity picks the ORDER (which record leads), never the
 *  existence of the advice — a leaf with a `bySeverity` map keeps its plain
 *  `records` as the answer for a path that named no severity. */
function triageLeafIds(locationId, symptomId, severityId) {
  var sym = triageSymptom(locationId, symptomId);
  if (!sym) return [];
  var ids = sym.records || [];
  if (severityId && sym.bySeverity && sym.bySeverity[severityId]) ids = sym.bySeverity[severityId];
  return ids.slice();
}

/** The records of a leaf THIS TRIP can actually offer, in leaf order.
 *
 *  A pointer that names a record the trip's own conditions excluded is not an
 *  error: the answer to "my dog is limping" on a trip with no dog is honestly
 *  "no advice for this trip", which the caller renders as such. The returned
 *  list is therefore a SUBSET of the leaf, never a substitute — the caller
 *  decides what an empty result means. */
function triageMatch(records, path) {
  path = path || {};
  var ids = triageLeafIds(path.location, path.symptom, path.severity);
  var byId = {};
  var list = records || [];
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].id) byId[list[i].id] = list[i];
  }
  var out = [];
  for (var j = 0; j < ids.length; j++) {
    if (byId[ids[j]]) out.push(byId[ids[j]]);
  }
  return out;
}

/** Can this location be answered at all by the records on offer? The panel hides
 *  a location nothing can answer (no dog on this trip → no "Dog" question), so
 *  the first question never offers a dead end. */
function triageLocationAnswers(records, locationId) {
  var loc = triageLocation(locationId);
  if (!loc) return false;
  var symptoms = loc.symptoms || [];
  for (var i = 0; i < symptoms.length; i++) {
    var sym = symptoms[i];
    if (triageMatch(records, { location: locationId, symptom: sym.id }).length) return true;
    var sevs = sym.severity || [];
    for (var s = 0; s < sevs.length; s++) {
      if (triageMatch(records, { location: locationId, symptom: sym.id, severity: sevs[s] }).length) return true;
    }
  }
  return false;
}

if (typeof window !== 'undefined') {
  window.TravelHelperCatalog = {
    offline: CATALOGUE_OFFLINE,
    HELPER_APPLIES_KEYS: HELPER_APPLIES_KEYS,
    helperActivityMatches: helperActivityMatches,
    HELPER_ISSUES: HELPER_ISSUES,
    HELPER_TRIAGE: HELPER_TRIAGE,
    triageLocation: triageLocation,
    triageSymptom: triageSymptom,
    triageLeafIds: triageLeafIds,
    triageMatch: triageMatch,
    triageLocationAnswers: triageLocationAnswers,
    HELPER_TAGS: HELPER_TAGS,
    helperAdviceMatchesIssue: helperAdviceMatchesIssue,
    helperAdviceIsUrgent: helperAdviceIsUrgent,
    helperAdvicePasses: helperAdvicePasses,
    HELPER_CATEGORIES: HELPER_CATEGORIES,
    HELPER_ITEMS: HELPER_ITEMS,
    pickHelperAdviceForTrip: pickHelperAdviceForTrip,
    resolveHelperContext: resolveHelperContext,
    helperAdviceApplies: helperAdviceApplies
  };
}

export {
  helperAdviceApplies, resolveHelperContext, pickHelperAdviceForTrip,
  CATALOGUE_OFFLINE, HELPER_CATEGORIES, HELPER_ITEMS, HELPER_APPLIES_KEYS,
  HELPER_ISSUES, HELPER_TAGS, helperAdviceMatchesIssue, helperAdviceIsUrgent, helperAdvicePasses,
  HELPER_TRIAGE, triageLocation, triageSymptom, triageLeafIds, triageMatch, triageLocationAnswers,
  helperActivityMatches, ACTIVITY_ALIASES
};

