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

/** Is a dog on THIS trip? ONE answer, from every place the app has kept it.
 *
 *  The dog flag is not stored in one field. The Adventure Team roster writes
 *  `lastApiResult.dogComing` (the deployed mission result, which is also what
 *  `globalSetDogComing` sets and what GearPackCore and the journal read), the
 *  trip briefing carries `briefing.group.dogComing` (what TripCommonCard
 *  renders), and the designer draft can carry `dogComing` — plus the
 *  `hasDog` / `companionPet` / `hasPet` / `petCount` spellings that older
 *  drafts and the gear pack still produce. Reading ONLY the draft is how the
 *  panel answered "no dog" on a live trip whose dog was set from the mission
 *  result: every `applies.dogComing` record was filtered out, and with it the
 *  whole DOG branch of "I have a problem" (user report 2026-10-17).
 *
 *  Absent stays absent: a missing flag is not a dog, and a `false` anywhere
 *  does not cancel a `true` elsewhere (the sources describe the same trip, and
 *  the one that says "a dog is coming" is the one that saw the roster). */
function helperDogComing(draft) {
  if (!draft || typeof draft !== 'object') return false;
  var flags = [draft.dogComing, draft.hasDog, draft.companionPet, draft.hasPet];
  for (var i = 0; i < flags.length; i++) {
    if (flags[i] === true || flags[i] === 'true') return true;
  }
  if (Number(draft.petCount) > 0) return true;
  // THE PACK IS EVIDENCE TOO (user report: "the trip has an active pet, but here
  // it is still not showing the triage for pets").
  //
  // Every flag above is written at one moment — the deploy params, the mission
  // result, the briefing group — so a trip whose pack is plainly carrying the
  // pet (its bowl, its jacket, its sleeping pad, its food) can still answer "no
  // pet" here, and the whole pet branch of the triage disappears on exactly the
  // trip it exists for. The pack survives all of those writes, and a Companion
  // row IS the pet travelling: same fact, read from the list that outlives the
  // flag. Matched by CATEGORY first (the taxonomy's own word, emoji suffix
  // included) and by NAME second, so a hand-added "Dog Collapsible Bowl" with a
  // sloppy category still counts.
  var lists = [draft.totalList, draft.gearList, draft.gearItems, draft.packedItems, draft.items];
  for (var l = 0; l < lists.length; l++) {
    var list = lists[l];
    if (!Array.isArray(list)) continue;
    for (var g = 0; g < list.length; g++) {
      var item = list[g];
      if (!item || typeof item !== 'object') continue;
      var cat = String(item.category || item.cat || '');
      if (cat.toLowerCase().indexOf('companion') !== -1) return true;
      var name = String(item.name || item.item || item.title || '');
      if (/\b(dog|dogs|puppy|pup|cat|kitten|pet)\b/i.test(name)) return true;
    }
  }
  // …and the stores the app actually writes, which are not draft fields at all
  // (see helperPetInStores).
  if (helperPetInStores(draft)) return true;
  return false;
}

/** Is a companion pet on this trip, according to the STORES the app writes?
 *
 *  The trip flags are written at one moment each — the deploy params, the
 *  mission result, the briefing group — and a draft can be absent entirely, so
 *  a trip with a pet on the Adventure Team roster and its sleeping pad on the
 *  checklist still answered "no pet" here, and the whole pet branch of
 *  "I have a problem" disappeared (user report: "still not able to show me pet
 *  categories when I'm bringing a pet").
 *
 *  Three sources, each the OWNER of its fact:
 *   • `crew_partners_list` — the roster, where a companion pet lives. Gated by
 *     the trip's own crew statement exactly as the pack's gate is (GearPackCore
 *     `_tripPartyPets`): `solo` means the pet stays home, an id list means only
 *     those members, NO statement means the whole roster (the app's historical
 *     answer).
 *   • `td_gear_checklist` — the pack (GearPackCore's key), whose rows for closet
 *     gear are NAMES: a "Dog Sleeping Pad" is the pet travelling.
 *   • `td_gear_packed_missing` — the not-in-closet placeholders, which carry the
 *     CATEGORY they were filed under, so a row whose name says nothing still
 *     counts when it is filed as Companion.
 */
function helperPetInStores(draft) {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  var read = function (key) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  };
  var petName = /\b(dog|dogs|puppy|pup|cat|kitten|pet|pets)\b/i;
  var crew = '';
  try { crew = String((draft && draft.crew) || '').trim(); } catch (_) { crew = ''; }
  var soloMode = crew.toLowerCase() === 'solo';
  var ids = (crew && !soloMode)
    ? crew.split(',').map(function (id) { return id.trim(); }).filter(Boolean) : null;
  var partners = read('crew_partners_list');
  if (!soloMode && Array.isArray(partners)) {
    for (var p = 0; p < partners.length; p++) {
      var pt = partners[p];
      if (!pt || typeof pt !== 'object' || pt.isActive === false) continue;
      var pid = String(pt.memberId || pt.name || '');
      if (!pid) continue;
      if (ids && ids.indexOf(pid) === -1) continue;
      return true;
    }
  }
  var checklist = read('td_gear_checklist');
  if (checklist && typeof checklist === 'object' && !Array.isArray(checklist)) {
    for (var k in checklist) {
      if (!Object.prototype.hasOwnProperty.call(checklist, k)) continue;
      if (petName.test(String(k))) return true;
    }
  }
  var ghosts = read('td_gear_packed_missing');
  if (ghosts && typeof ghosts === 'object') {
    for (var g in ghosts) {
      if (!Object.prototype.hasOwnProperty.call(ghosts, g)) continue;
      var entry = ghosts[g] || {};
      var cat = String(entry.cat || entry.category || '').toLowerCase();
      var sub = String(entry.sub || '').toLowerCase();
      if (cat.indexOf('companion') !== -1 || sub.indexOf('companion') !== -1) return true;
      if (petName.test(String(g))) return true;
    }
  }
  return false;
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
    // Kept for the store read below: a draft's OWN crew statement decides
    // whether the roster's pet travels, so that read must see the same draft
    // and not a blank one (see helperPetInStores).
    var draftObj = null;
    if (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function' && window.localStorage) {
      try {
        var raw = window.localStorage.getItem(window.tdDraftKey());
        if (raw) {
          var d = JSON.parse(raw) || {};
          draftObj = d;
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
          ctx.dogComing = helperDogComing(d);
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

    // Live weather from the hydrated mission result (best-effort), and the dog
    // flag from the same record — see helperDogComing() for why the draft alone
    // is not the answer.
    if (typeof window !== 'undefined' && window.lastApiResult && typeof window.lastApiResult === 'object') {
      try {
        if (helperDogComing({ dogComing: window.lastApiResult.dogComing })) ctx.dogComing = true;
        var grp = window.lastApiResult.briefing && window.lastApiResult.briefing.group;
        if (grp && helperDogComing({ dogComing: grp.dogComing, petCount: grp.petCount })) ctx.dogComing = true;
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
            // A `false` here must never CANCEL a `true` already read: the mission
            // params are written at deploy time, so a stale false overrode the
            // roster's or the briefing's word on the very trip the flag was set
            // for (the contract helperDogComing states: a `false` anywhere does
            // not cancel a `true` elsewhere).
            if (mp.dogComing === true || mp.dogComing === 'true') ctx.dogComing = true;
            if (mp.sleepMode !== undefined && mp.sleepMode !== null) ctx.sleepMode = Number(mp.sleepMode);
          }
        }
      } catch (_) {}
    }

    // THE ARCHIVED TRIP, when the live records are gone: its pack is the last
    // place the pet still shows (see helperDogComing), and a finished trip is
    // exactly where "I have a problem" gets used to look something up.
    if (!ctx.dogComing) {
      try {
        var arch = (typeof window !== 'undefined' && typeof window.atReadLatestArchivedTrip === 'function')
          ? window.atReadLatestArchivedTrip() : null;
        if (arch) {
          ctx.dogComing = helperDogComing(arch)
            || helperDogComing((arch.missionParams && typeof arch.missionParams === 'object') ? arch.missionParams : {});
        }
      } catch (_) { /* no archive — the flag stays absent, never defaulted on */ }
    }

    // …and the STORES, read even when no draft exists at all: the roster is where
    // a companion lives and the pack is where its gear does. A trip whose draft
    // was never written (or is gone) used to answer "no pet" with a dog on the
    // roster and its pad on the checklist (see helperPetInStores).
    if (!ctx.dogComing) {
      try { ctx.dogComing = helperPetInStores(draftObj); } catch (_) { /* best-effort */ }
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

/** The category row's DATA: one glyph and one place in the row per category.
 *  The panel used to draw the row from first-seen order in the trip's records,
 *  which meant the pills changed order with the trip and carried no icons —
 *  the one filter row that could not be scanned at a glance. Declared here,
 *  next to the categories themselves, so the row is stable and a category
 *  added to the catalogue cannot ship without its glyph.
 *
 *  Order is safety-first, then conditions, then the topic categories. The
 *  glyphs deliberately avoid the ISSUE chips' emoji where the two ideas are
 *  close (category Cold is ice, the Cold issue chip is a snowflake; category
 *  Navigation is a map, Lost/Nav is a compass) — the spec warns that two
 *  controls sharing a glyph is a collision no emoji audit can see.
 *
 *  `all` is a control, not a record category: it is the reset pill, and its
 *  glyph lives here so the whole row (reset included) comes from one table. */
var HELPER_CATEGORY_META = [
  { id: 'all', emoji: '\uD83D\uDDC2\uFE0F' },
  { id: 'emergency', emoji: '\uD83C\uDD98' },
  { id: 'injury', emoji: '\uD83E\uDE79' },
  { id: 'cold', emoji: '\uD83E\uDDCA' },
  { id: 'heat', emoji: '\uD83E\uDD75' },
  { id: 'storm', emoji: '\u26C8\uFE0F' },
  { id: 'rain', emoji: '\u2614' },
  { id: 'wind', emoji: '\uD83D\uDCA8' },
  { id: 'navigation', emoji: '\uD83D\uDDFA\uFE0F' },
  { id: 'hydration', emoji: '\uD83D\uDCA6' },
  { id: 'animal', emoji: '\uD83D\uDC3E' },
  { id: 'gear', emoji: '\uD83E\uDDF0' },
  { id: 'first-aid', emoji: '\u26D1\uFE0F' },
  { id: 'general', emoji: '\uD83D\uDCCB' }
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
  // ── Poisoning, collapse and the caterpillar (user request 2026-10: "if I'm
  //    bringing a pet companion I'm expecting to see some Pet triage as well …
  //    food poisoning, stroke etc. pine processionary caterpillar season").
  //    The dog branch had vomiting/diarrhoea/paw/tick, i.e. the visible-injuries
  //    half; these three are the ones a walker cannot see coming and cannot
  //    improvise: what the dog ate, the collapse that follows heat, and the pine
  //    processionary — a Mediterranean spring hazard whose hairs blow in the wind
  //    and hit a dog at nose height.
  {
    id: 'advice-animal-dog-poisoning',
    category: 'animal',
    priority: 15,
    title: { en: 'Dog Ate Something Toxic', es: 'El perro comió algo tóxico' },
    emoji: '☠️',
    applies: { dogComing: true },
    covers: ['Companion>Dog Gear'],
    tags: ['dog', 'poison', 'food'],
    summary: { en: 'Chocolate, grapes, xylitol, mouldy food — minutes matter.', es: 'Chocolate, uvas, xilitol, comida mohosa: los minutos cuentan.' },
    steps: [
      { en: 'Work out WHAT and WHEN, and how much: chocolate, raisins or grapes, xylitol gum, antifreeze, mouldy food, mushrooms.', es: 'Averigua QUÉ y CUÁNDO, y cuánto: chocolate, uvas o pasas, chicle con xilitol, anticongelante, comida mohosa, setas.' },
      { en: 'Do NOT make the dog vomit unless a vet tells you to — it burns on the way back up and is wrong for corrosives and sharp objects.', es: 'NO provoques el vómito salvo que lo indique un veterinario: quema al volver y está contraindicado con corrosivos y objetos afilados.' },
      { en: 'Take the wrapper, the plant or a photo, and write down the time — the vet needs the dose, not the worry.', es: 'Lleva el envoltorio, la planta o una foto, y apunta la hora: el veterinario necesita la dosis.' },
      { en: 'Small sips of water, keep the dog calm and warm, and walk out towards a road or a vet now — do not wait for symptoms.', es: 'Sorbos de agua, mantén al perro calmado y abrigado, y sal hacia una carretera o un veterinario ya: no esperes a los síntomas.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if seizures, collapse, pale gums, or the dog cannot stand.', es: 'SOS si convulsiones, colapso, encías pálidas o no se mantiene en pie.' } }
  },
  {
    // Heat STROKE, not the heat EXHAUSTION record above: exhaustion is "panting
    // hard, needs shade", this is "the body has lost the argument". Different
    // steps, and the only one of the two where cooling is a countdown.
    id: 'advice-animal-dog-heatstroke',
    category: 'heat',
    priority: 10,
    title: { en: 'Dog Heat Stroke', es: 'Golpe de calor en el perro' },
    emoji: '\uD83D\uDD25',
    applies: { dogComing: true },
    covers: ['Companion>Dog Gear'],
    tags: ['dog', 'heat', 'water'],
    summary: { en: 'Collapsing, roaring breath, thick drool — cool and carry.', es: 'Se derrumba, respira ruidoso, babea espeso: enfría y carga.' },
    steps: [
      { en: 'Shade, now. Pour cool (not ice-cold) water over the belly, armpits, paws and neck; keep air moving over the dog.', es: 'Sombra, ya. Echa agua fresca (no helada) en vientre, axilas, patas y cuello; mantén aire en movimiento.' },
      { en: 'Offer small sips only — a dog that gulps a bowl will vomit it back and lose the water it needed.', es: 'Solo sorbos pequeños: si bebe de golpe, lo devuelve y pierde el agua que necesitaba.' },
      { en: 'Check the gums: pink is workable, brick-red or grey means the cooling is not winning.', es: 'Revisa las encías: rosas es aceptable; rojo ladrillo o grises significan que el enfriado no gana.' },
      { en: 'Carry the dog out rather than walking it — exertion is what raised the heat in the first place.', es: 'Carga al perro en vez de caminar: el esfuerzo es lo que subió la temperatura.' },
      { en: 'Keep cooling on the way and go to a vet even if it seems to recover: the internal damage shows up hours later.', es: 'Sigue enfriando de camino y ve al veterinario aunque parezca recuperarse: el daño interno aparece horas después.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if the dog collapses, has a seizure, or its breathing turns noisy and shallow.', es: 'SOS si se derrumba, convulsiona o la respiración se vuelve ruidosa y superficial.' } }
  },
  {
    // The pine (and oak) processionary caterpillar: a spring hazard in Spain and
    // the Mediterranean, dangerous by CONTACT — the hairs are airborne and a dog
    // meets them nose-first. Kept ungated on temperature: the nests are out in
    // February, before anyone thinks of the trip as warm.
    id: 'advice-animal-caterpillar',
    category: 'animal',
    priority: 12,
    title: { en: 'Processionary Caterpillar Contact', es: 'Contacto con la procesionaria' },
    emoji: '\uD83D\uDC1B',
    applies: { dogComing: true },
    covers: ['Companion>Dog Gear'],
    tags: ['dog', 'poison', 'season', 'insects'],
    summary: { en: 'Nose or tongue in a caterpillar line — this is an emergency.', es: 'Hocico o lengua en una procesión: es una emergencia.' },
    steps: [
      { en: 'Get the dog away from the line and off the ground under the pines: the hairs blow in the wind and sit at nose height.', es: 'Aleja al perro de la procesión y de la zona bajo los pinos: los pelos vuelan con el viento y quedan a la altura del hocico.' },
      { en: 'Do not rub the muzzle and do not use bare hands — the hairs break off and keep releasing toxin.', es: 'No frotes el hocico ni uses las manos desnudas: los pelos se rompen y siguen liberando toxina.' },
      { en: 'Rinse the mouth, nose and eyes with plenty of water (bottle or syringe, no rubbing) and stop the dog licking itself.', es: 'Aclara boca, hocico y ojos con abundante agua (botella o jeringa, sin frotar) y evita que se lama.' },
      { en: 'Go to a vet now and say "processionary": the tongue swells within minutes and can close the airway.', es: 'Ve al veterinario ya y di «procesionaria»: la lengua se hincha en minutos y puede cerrar la vía aérea.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if the tongue or muzzle is swelling, or breathing turns noisy.', es: 'SOS si se hinchan lengua u hocico, o la respiración se vuelve ruidosa.' } }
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
  // ── Cats and small pets (user request 2026-10: "add a matching expedition /
  //    emergency card for cats and small pets alongside the dog records").
  //    The pet branch was written for a dog because the pack's only companion
  //    category is `Companion>Dog Gear`; a cat, a rabbit or a guinea pig on the
  //    same trip got the dog's cards and nothing about the things that kill
  //    THEM. These are the four that are genuinely different — plus the carrier
  //    in the sun, which is the one every small animal shares.
  //
  //    One honest limitation, stated here rather than hidden: the app has no
  //    species field (the pet flag is a single `dogComing`/`hasPet` boolean), so
  //    these cannot be gated on "this trip brings a cat". They are gated on the
  //    pet flag and their QUESTIONS name the animal, so a dog owner reads
  //    "Cat straining, nothing coming" and skips it instead of being told a
  //    dog's bladder is blocked. `covers` is `Essentials>First Aid` for the same
  //    reason: a cat card is not covered by dog gear, and claiming it is would
  //    put advice under a subcategory it has nothing to do with.
  {
    // A blocked bladder is the cat emergency that is measured in hours: a male
    // cat can go from uncomfortable to dead inside a day, and the single most
    // common wrong move is squeezing the belly to "help".
    id: 'advice-animal-cat-blocked',
    category: 'animal',
    priority: 10,
    title: { en: 'Cat Straining \u2014 Blocked Bladder', es: 'Gato que se esfuerza \u2014 vejiga bloqueada' },
    emoji: '\uD83D\uDE3F',
    applies: { dogComing: true },
    covers: ['Essentials>First Aid'],
    tags: ['cat', 'water'],
    summary: { en: 'Straining again and again with nothing coming out \u2014 hours, not days.', es: 'Se esfuerza una y otra vez y no sale nada: horas, no días.' },
    steps: [
      { en: 'A cat that visits the tray again and again, yowls, licks its back end and passes a drop or nothing is probably blocked \u2014 male cats most of all.', es: 'Un gato que va a la bandeja una y otra vez, maúlla, se lame la parte trasera y apenas suelta una gota o nada está probablemente bloqueado, sobre todo los machos.' },
      { en: 'Do not press the belly to help it along: a blocked bladder is agonising and pressure can rupture it.', es: 'No aprietes la barriga para ayudarle: una vejiga bloqueada duele muchísimo y la presión puede romperla.' },
      { en: 'Do not wait for the morning and do not withhold water \u2014 this is one of the few cat emergencies that is counted in hours.', es: 'No esperes a la mañana ni le quites el agua: es una de las pocas urgencias felinas que se cuentan en horas.' },
      { en: 'Carry the cat in its carrier rather than letting it walk, keep it warm, and call ahead so a vet is ready when you arrive.', es: 'Lleva al gato en el transportín en vez de dejar que camine, mantenlo caliente y llama por delante para que el veterinario esté listo al llegar.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if the cat is crying, vomiting, wobbly on its legs, or passing nothing at all.', es: 'SOS si el gato llora, vomita, se tambalea o no suelta nada en absoluto.' } }
  },
  {
    // Cats hide illness, so "not eating" is a measurement: 24 hours without food
    // starts fat moving to the liver, and the damage is fast once it starts.
    id: 'advice-animal-cat-not-eating',
    category: 'animal',
    priority: 30,
    title: { en: 'Cat Not Eating', es: 'El gato no come' },
    emoji: '\uD83C\uDF7D\uFE0F',
    applies: { dogComing: true },
    covers: ['Essentials>First Aid'],
    tags: ['cat', 'food'],
    summary: { en: 'A cat that stops eating for a day is ill, not sulking.', es: 'Un gato que deja de comer un día está enfermo, no enfadado.' },
    steps: [
      { en: 'Count the hours: a cat that has eaten nothing for 24 hours needs a vet \u2014 fat starts moving to the liver and that damage is fast and hard to reverse.', es: 'Cuenta las horas: un gato que no ha comido nada en 24 horas necesita veterinario; la grasa empieza a irse al hígado y ese daño es rápido y difícil de revertir.' },
      { en: 'Offer warm, strong-smelling wet food and water near where it is hiding \u2014 a cat in a new place will not come out to a bowl across the tent.', es: 'Ofrece comida húmeda tibia y olorosa y agua cerca de donde se esconde: un gato en un sitio nuevo no sale a un cuenco al otro lado de la tienda.' },
      { en: 'Look for the rest of the picture: hiding, a hunched back, no grooming, nothing in the tray.', es: 'Mira el resto del cuadro: se esconde, lomo arqueado, no se asea, nada en la bandeja.' },
      { en: 'Never force food or water into the mouth \u2014 it can go into the lungs instead of the stomach.', es: 'Nunca metas comida ni agua a la fuerza en la boca: puede ir a los pulmones en vez de al estómago.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if the cat is limp, breathing oddly, or has taken nothing for two days.', es: 'SOS si el gato está flácido, respira raro o lleva dos días sin tomar nada.' } }
  },
  {
    // Deliberately NOT the dog-separation card: a dog comes back to a whistle and
    // runs when chased; a frightened cat goes silent, stays within about 50 m and
    // goes UP. The wrong technique here is the one that works on a dog.
    id: 'advice-animal-cat-lost',
    category: 'animal',
    priority: 20,
    title: { en: 'Cat Has Got Away', es: 'El gato se ha escapado' },
    emoji: '\uD83D\uDC08',
    applies: { dogComing: true },
    covers: ['Essentials>First Aid'],
    tags: ['cat', 'lost'],
    summary: { en: 'A scared cat hides close and silent \u2014 do not chase it.', es: 'Un gato asustado se esconde cerca y en silencio: no lo persigas.' },
    steps: [
      { en: 'Do not chase and do not call from a distance: a frightened cat runs further and then goes quiet. It is probably within 50 m, low down or up in cover.', es: 'No lo persigas ni lo llames de lejos: un gato asustado corre más y luego se calla. Está probablemente a menos de 50 m, agazapado o encaramado.' },
      { en: 'Search slowly and low, and come back after dark with a torch \u2014 eyes reflect light long before a cat will answer.', es: 'Busca despacio y a ras de suelo, y vuelve de noche con una linterna: los ojos reflejan la luz mucho antes de que el gato responda.' },
      { en: 'Sit still and talk quietly, and leave the carrier open with something that smells of home and a little food inside.', es: 'Siéntate quieto y habla bajito, y deja el transportín abierto con algo que huela a casa y un poco de comida dentro.' },
      { en: 'Ask at the nearest houses or campsite and put food down at dusk, when cats move \u2014 keep the harness on the cat, not only the collar.', es: 'Pregunta en las casas o el camping más cercanos y pon comida al anochecer, cuando se mueven: el arnés va puesto en el gato, no solo el collar.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if the cat is injured, near a road, or out overnight in the cold.', es: 'SOS si el gato está herido, cerca de una carretera o fuera toda la noche con frío.' } }
  },
  {
    // Rabbits and guinea pigs are not small dogs: their gut stops rather than
    // their appetite, and once it stops it does not restart on its own.
    id: 'advice-animal-smallpet-stasis',
    category: 'animal',
    priority: 12,
    title: { en: 'Rabbit Or Guinea Pig Has Stopped Eating', es: 'El conejo o la cobaya ha dejado de comer' },
    emoji: '\uD83D\uDC07',
    applies: { dogComing: true },
    covers: ['Essentials>First Aid'],
    tags: ['smallpet', 'food'],
    summary: { en: 'No food and no droppings is gut stasis \u2014 an emergency within hours.', es: 'Sin comer y sin heces es estasis intestinal: una emergencia en horas.' },
    steps: [
      { en: 'Look in the hutch or carrier first: no droppings plus no appetite is gut stasis, and a stopped gut does not restart by itself.', es: 'Mira primero en la jaula o el transportín: sin heces y sin apetito es estasis intestinal, y un intestino parado no se reinicia solo.' },
      { en: 'Offer hay, fresh greens and water by hand \u2014 a rabbit that has stopped eating will often take a single blade of grass before a full bowl.', es: 'Ofrece heno, verdura fresca y agua a mano: un conejo que ha dejado de comer suele aceptar una brizna de hierba antes que un cuenco lleno.' },
      { en: 'Keep it warm and moving gently (a short supervised wander, not a workout) and rub the belly softly only if it tolerates it.', es: 'Mantenlo caliente y en movimiento suave (un paseo corto vigilado, no ejercicio) y frota la barriga con cuidado solo si lo tolera.' },
      { en: 'Never give human medicine, and do not wait a day to see if it picks up \u2014 small pets go downhill inside hours, not days.', es: 'Nunca le des medicación humana y no esperes un día a ver si mejora: las mascotas pequeñas empeoran en horas, no en días.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if it is limp, cold, grinding its teeth, or has passed no droppings for 12 hours.', es: 'SOS si está flácido, frío, rechina los dientes o lleva 12 horas sin hacer heces.' } }
  },
  {
    // Category `heat` but deliberately NOT gated on temperature: a carrier or a
    // hutch in the sun is an oven at 24°C, and these animals cannot pant or
    // sweat their way out of it the way a dog can.
    id: 'advice-animal-smallpet-heat',
    category: 'heat',
    priority: 12,
    title: { en: 'Cat Or Small Pet Overheating', es: 'Gato o mascota pequeña con calor' },
    emoji: '\uD83C\uDF21\uFE0F',
    applies: { dogComing: true },
    covers: ['Essentials>First Aid'],
    tags: ['smallpet', 'cat', 'heat', 'sun'],
    summary: { en: 'They cannot sweat it out \u2014 a carrier in the sun is an oven.', es: 'No pueden sudarlo: un transportín al sol es un horno.' },
    steps: [
      { en: 'Rabbits and guinea pigs lose heat through their ears and by panting, and a carrier or hutch in the sun heats up within minutes \u2014 get shade over it before anything else.', es: 'Conejos y cobayas pierden calor por las orejas y jadeando, y un transportín o una jaula al sol se calienta en minutos: dale sombra antes que nada.' },
      { en: 'Move it into shade and moving air (a breeze, a fan, an open window). Never a closed car, not even for a moment.', es: 'Pásalo a la sombra y a aire en movimiento (brisa, ventilador, ventanilla abierta). Nunca a un coche cerrado, ni un momento.' },
      { en: 'Cool with a damp \u2014 not soaking \u2014 towel on the ears, neck and paws, and offer water in a shallow bowl.', es: 'Enfría con una toalla húmeda (no empapada) en orejas, cuello y patas, y ofrece agua en un cuenco bajo.' },
      { en: 'Do not plunge it into cold water or use ice: the shock can stop the heart, and a soaked rabbit chills afterwards.', es: 'No lo sumerjas en agua fría ni uses hielo: el shock puede parar el corazón, y un conejo mojado se enfría después.' },
      { en: 'Travel at dawn or dusk, and never leave a carrier in the sun while you pack up.', es: 'Viaja al amanecer o al atardecer y nunca dejes el transportín al sol mientras recoges.' }
    ],
    escalate: { sos: true, note: { en: 'SOS if it is limp, panting with its mouth open, drooling, or fitting.', es: 'SOS si está flácido, jadea con la boca abierta, babea o convulsiona.' } }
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
  },
  // ── Activity records: CYCLING (plan §"Activity-specific records") ─────────
  // A mechanical failure is the one trip problem the rider cannot walk away
  // from and cannot walk out of easily: everything else in this catalogue is
  // carried, a broken bike is carried twice. So this tranche is deliberately
  // the biggest one, and it is split the way the field splits it:
  //
  //   • WHAT BROKE      — wheel, brakes, drivetrain, tyre, pedal/crank, cockpit
  //   • WHAT YOU DO     — the field procedure for each, in the order it happens
  //   • WHAT IT DOES    — head, body and heat on a bike
  //   • WHAT YOU CARRY  — the bag, and the e-bike that ran out of battery
  //
  // `applies.activity: ['bike']` is what makes all of it reachable: the engine
  // matches it against the trip's own activity label, so a cycling trip sees
  // these and a hiking trip never does.
  //
  // Every field procedure carries the rule that decides it — repair if you have
  // the part, walk if you do not, SOS when the walk is long — because the
  // failure mode of this record set is a confident rider deciding to push on.
  {
    id: 'activity-bike-cleat-hot-foot',
    category: 'gear',
    priority: 46,
    title: { en: 'Hot Foot From the Cleat', es: 'Pie quemado por la pedalea' },
    emoji: '🚴',
    applies: { activity: ['bike'] },
    covers: ['Clothing>Shoes'],
    tags: ['bike', 'gear'],
    summary: { en: 'A cleat that does not release turns a ride into a walk.', es: 'Una pedalea que no se suelta convierte el paseo en una caminata.' },
    steps: [
      { en: 'Stop and take the foot out of the shoe — riding in it is what injures the tendon, not the cleat.', es: 'Detente y saca el pie de la bota: rodar con ella puesta es lo que lesiona el tendón, no la pedalea.' },
      { en: 'Check the cleat is fully engaged in the pedal before every restart. "Half in" is the position that catches.', es: 'Comprueba que la pedalea esté completamente encajada antes de volver a pedalear. "A medias" es la posición que engancha.' },
      { en: 'Look for grit and dried mud in the cleat slot; the usual cause is a ride that started on a muddy drive.', es: 'Busca tierra y barro seco en la ranura de la pedalea; la causa habitual es salir con barro del camino.' },
      { en: 'If it keeps catching with a clean cleat, the binding tension is too high — drop it a click, not the shoe size.', es: 'Si sigue enganchando con la pedalea limpia, la tensión del cierre está muy alta: bájala un clic, no el número de talla.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-cleat-position',
    category: 'gear',
    priority: 52,
    title: { en: 'Where the Cleat Belongs', es: 'Dónde va la pedalea' },
    emoji: '🚴',
    applies: { activity: ['bike'] },
    covers: ['Clothing>Shoes'],
    tags: ['bike', 'gear'],
    summary: { en: 'Cleat fore-aft position decides whether your knees track over the pedals or in front of them.', es: 'La posición de la pedalea decide si tus rodillas pasan sobre los pedales o por delante.' },
    steps: [
      { en: 'The ball of the foot sits over the cleat, with the heel level and the shoe neither tilted nor flat.', es: 'La base del pie va sobre la pedalea, con el talón nivelado y la bota ni inclinada ni plana.' },
      { en: 'Knees tracking behind the pedal at the top of the stroke means the cleat is too far forward.', es: 'Si las rodillas pasan por detrás del pedal en la pedalada alta, la pedalea está muy adelantada.' },
      { en: 'Move it in small steps and ride a flat loop after each one — a change you cannot feel until it hurts is worse than the original.', es: 'Muévela en pasos pequeños y prueba en un llano después de cada cambio: un ajuste que no notas hasta que duele es peor que el original.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-cleat-stuck',
    category: 'gear',
    priority: 12,
    title: { en: 'Cleat Stuck in the Pedal', es: 'Pedalea encajada en el pedal' },
    emoji: '🚴',
    applies: { activity: ['bike'] },
    covers: ['Clothing>Shoes', 'Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A foot that will not come out mid-descent is a crash with a delay.', es: 'Un pie que no sale en una bajada es una caída con retardo.' },
    steps: [
      { en: 'Stop. Put a foot down. Never try to twist the bike out from under a stuck shoe on a slope.', es: 'Detente. Apoya un pie. Nunca intentes sacar la bici de debajo de una bota encajada en una pendiente.' },
      { en: 'Look at the binding: with a loose cleat or tension turned down it releases immediately.', es: 'Mira el cierre: con la pedalea suelta o la tensión bajada se libera al instante.' },
      { en: 'If it is genuinely welded, twist the heel out rather than the foot up — that is how an ankle goes.', es: 'Si de verdad está soldada, saca el talón girándolo en vez de subir el pie: así se hiere un tobillo.' },
      { en: 'Ride the rest of the way with the pedal on the flat side, or walk. A jammed foot is not a ride-and-see.', es: 'Haz el resto del camino con el pedal del lado plano, o camina. Un pie encajado no es "pedalea y ya".' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A foot that will not release after a stop means the ankle goes with the bike — SOS if it stays locked.',
        es: 'Un pie que no se libera tras parar significa que el tobillo va con la bici: SOS si sigue bloqueado.'
      }
    }
  },
  {
    id: 'activity-bike-multitool-repairs',
    category: 'gear',
    priority: 44,
    title: { en: 'What the Multi-Tool Is For', es: 'Para qué sirve la multi-herramienta' },
    emoji: '🔧',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'One tool, five jobs: bolt, chain, quick link, spoke, and the odd lever.', es: 'Una herramienta, cinco trabajos: tornillo, cadena, eslabón, radio y la maneta que siempre falta.' },
    steps: [
      { en: 'Bolt head before anything else: a loose bolt is a crash and takes thirty seconds to fix.', es: 'Primero la cabeza del tornillo: un tornillo flojo es una caída y se arregla en treinta segundos.' },
      { en: 'Keep the chain breaker in the bag, not in your pocket — a chain tool in a jersey pocket is one wrong move from destroying the tool.', es: 'Guarda el cortacadena en la mochila, no en el bolsillo: en el bolsillo, un movimiento torcido lo destruye.' },
      { en: 'A spare quick link lives in the bag; a chain that cannot be rejoined is a walk, not a roadside puzzle.', es: 'Un eslabón de repuesto va en la mochila; una cadena que no se puede cerrar es andar, no un acertijo de carretera.' },
      { en: 'Check the tool at the start of the day, not at the breakdown: a seized allen key is worth nothing in a valley.', es: 'Revisa la herramienta al empezar el día, no en la avería: una llave allen pegada no vale nada en un valle.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-broken-spoke',
    category: 'gear',
    priority: 42,
    title: { en: 'Broken Spoke', es: 'Rota una radio' },
    emoji: '🚲',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'One broken spoke is a ride home on careful circles.', es: 'Una radio rota es volver a casa dando vueltas con cuidado.' },
    steps: [
      { en: 'Stop, and do not ride fast: a loose spoke can weave into the next one and take the rim with it.', es: 'Detente y no pedalees rápido: una radio suelta puede enredarse con la siguiente y带走 el llante.' },
      { en: 'Shift to the gear that keeps the loose spoke on the slack side, and avoid hard pedal strokes.', es: 'Cambia a la marcha que deje la radio suelta en el lado flojo y evita tirones de pedal.' },
      { en: 'A broken spoke at the hub, or several at once, ends the ride: the rim is losing shape.', es: 'Una radio rota en el buje, o varias a la vez, terminan la salida: el llante está perdiendo forma.' },
      { en: 'Carry a spare spoke and the right length — a spoke from another wheel is usually the wrong length and will not tension.', es: 'Lleva una radio de repuesto del largo correcto: una de otra rueda suele tener otro largo y no tensa.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-rim-dent',
    category: 'gear',
    priority: 45,
    title: { en: 'Dented Rim', es: 'Llante abollado' },
    emoji: '🚲',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A knock you did not feel is often a rim you will feel.', es: 'Un golpe que no sentiste suele ser un llante que sí notarás.' },
    steps: [
      { en: 'Run a finger along the rim edge: a flat spot, or a brake pad that skips, is a dent.', es: 'Pasa el dedo por el borde del llante: un tramo plano, o una pastilla que salta, es un abollón.' },
      { en: 'True it before the next ride — a bent rim pulls the brake track sideways and makes pads wear fast.', es: 'Endereza el llante antes de la siguiente salida: uno torcido jala la pista de frenada y gasta las pastillas.' },
      { en: 'A dent at the spoke bed is a wheel problem; a dent at the braking surface is a rim problem. Say which.', es: 'Un abollón en la cara de las radios es problema de rueda; en la superficie de frenada, del llante. Di cuál es.' },
      { en: 'Dents near the spoke holes, or anything that moves the wheel side to side, mean the wheel comes off and gets trued.', es: 'Los abollones cerca de los agujeros, o lo que haga que la rueda baile, obligan a desmontarla y enderezar.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-wheel-collapse',
    category: 'gear',
    priority: 8,
    title: { en: 'Wheel Collapse', es: 'La rueda se hunde' },
    emoji: '🚲',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'The rim hitting the ground mid-ride is the moment the bike becomes cargo.', es: 'El llante tocando el suelo a mitad de ruta es el momento en que la bici pasa a ser carga.' },
    steps: [
      { en: 'Stop immediately and get off the bike — a collapsing wheel folds under the frame, not under you.', es: 'Detente y bájate: una rueda que se hunde se dobla bajo el cuadro, no bajo ti.' },
      { en: 'Look at the axle and the dropouts first: a broken axle is a different problem from a bad wheel.', es: 'Mira primero el eje y las punteras: un eje roto es un problema distinto al de una rueda mala.' },
      { en: 'No wheel, no ride. A collapsed wheel on a descent is the crash you came out here to avoid.', es: 'Sin rueda, no se rueda. Una rueda hundida en una bajada es la caída que viniste a evitar.' },
      { en: 'Walk it, or call for a pickup: this is the breakdown where a "maybe it holds" costs far more than a lift.', es: 'Camina o pide que te recojan: esta es la avería en la que un "a ver si aguanta" cuesta mucho más que un transporte.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A wheel that folds under the frame ends the ride — use SOS if you are far from anywhere.',
        es: 'Una rueda que se dobla bajo el cuadro termina la salida: usa SOS si estás lejos de todo.'
      }
    }
  },
  {
    id: 'activity-bike-brake-pad-wear',
    category: 'gear',
    priority: 41,
    title: { en: 'Worn Brake Pads', es: 'Pastillas de freno gastadas' },
    emoji: '🛑',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A squeal means the pad is still there. Metal on metal does not.', es: 'Un chillido significa que la pastilla sigue. Metal contra metal no.' },
    steps: [
      { en: 'Check pad thickness when you can see the wear line — below it, the pad is finished.', es: 'Revisa el grosor de la pastilla cuando se vea la marca de desgaste; por debajo, está agotada.' },
      { en: 'A grinding noise under braking is metal on rim: stop riding downhill and finish on the flat.', es: 'Un rechinido al frenar es metal contra llante: deja de hacer bajadas y termina por terreno llano.' },
      { en: 'Carry the pads your type of brake needs; they are two grams and the reason you stop.', es: 'Lleva las pastillas que pide tu tipo de freno: pesan dos gramos y son la razón por la que paras.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-brake-squeal',
    category: 'gear',
    priority: 47,
    title: { en: 'That Squeal Is Not Your Fault', es: 'Ese chillido no es culpa tuya' },
    emoji: '🛑',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A contaminated or glazed pad squeals, and the fix is cleaning, not new parts.', es: 'Una pastilla contaminada o cristalizada chirría, y la solución es limpiarla, no comprar piezas.' },
    steps: [
      { en: 'Glazed pad: rub it clean with isopropyl alcohol on a cloth, then bed it in on a flat stretch.', es: 'Pastilla cristalizada: frótala con alcohol isopropílico en un paño y después asiéntala en un tramo llano.' },
      { en: 'Contamination is usually chain lube: keep it off the rim and the pads.', es: 'La contaminación suele ser aceite de cadena: mantenlo lejos del llante y de las pastillas.' },
      { en: 'Squeal that stops when you touch the brake is bedded in and harmless; squeal with no lever touched is wear or a bent rotor.', es: 'El chillido que para al tocar el freno es asentamiento normal; sin tocar nada, es desgaste o disco torcido.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-brake-wet',
    category: 'gear',
    priority: 43,
    title: { en: 'Braking In The Wet', es: 'Frenar en mojado' },
    emoji: '🌧️',
    applies: { activity: ['bike'], rain: true },
    covers: ['Essentials>Repair', 'Clothing>Shoes'],
    tags: ['rain', 'bike', 'wet'],
    summary: { en: 'A wet rim does not brake; a dirty one brakes badly. Both are fixable in a minute.', es: 'Un llante mojado no frena; uno sucio frena mal. Ambos se arreglan en un minuto.' },
    steps: [
      { en: 'Light the brake levers before the first descent — pressure clears water off the pads, not off the rim.', es: 'Acciona las levers antes de la primera bajada: la presión saca el agua de las pastillas, no del llante.' },
      { en: 'Brake earlier and in shorter strokes on wet tarmac; grip falls and a panic stop is how you go down.', es: 'Frena antes y en tirones cortos sobre asfalto mojado; el agarre baja y una parada brusca es una caída.' },
      { en: 'Muck in the rim bed is the common one: a cloth on the braking track, not just the pads.', es: 'El barro en lacanal del llante es el caso habitual: un paño por la pista de frenada, no solo por las pastillas.' },
      { en: 'Give yourself double the stopping distance you think you have — that is the whole rule.', es: 'Cuenta el doble de distancia de frenada que crees tener: esa es toda la regla.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-brake-failure',
    category: 'emergency',
    priority: 5,
    title: { en: 'No Brakes Going Down', es: 'Sin frenos bajando' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'This is the one failure that cannot be waited out.', es: 'Esta es la única avería que no se puede esperar.' },
    steps: [
      { en: 'Squeeze the levers hard and hold: a cable that has slipped in its clamp often re-seats under load.', es: 'Aprieta las levers a fondo y mantén: un cable que se ha salido de la abrazadera a menudo vuelve con carga.' },
      { en: 'If there is one working brake, use it — gently, early, and only on the good side.', es: 'Si queda un freno, úsalo: con suavidad, antes de tiempo y solo por el lado bueno.' },
      { en: 'Turn the bike across the slope, feet down, and let the speed go before the slope does it for you.', es: 'Gira la bici atravesada en la pendiente, apoya los pies y deja que se vaya la velocidad antes de que lo haga la pendiente por ti.' },
      { en: 'One brake on a descent is not a "careful ride". Turn around, or walk the bike.', es: 'Un freno en bajada no es "conduzir con cuidado". Da la vuelta o camina con la bici.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'One brake downhill is a crash waiting for a gradient — turn around, or SOS if turning back is not possible.',
        es: 'Un freno en bajada es una caída esperando pendiente: da la vuelta, o SOS si no puedes volver atrás.'
      }
    }
  },
  {
    id: 'activity-bike-shifting-issues',
    category: 'gear',
    priority: 48,
    title: { en: 'Shifting That Will Not Find A Gear', es: 'El cambio no encuentra marcha' },
    emoji: '⚙️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'Shifting problems are almost always cable tension, not a broken derailleur.', es: 'Los problemas de cambio casi siempre son tensión del cable, no un cambio roto.' },
    steps: [
      { en: 'Unhook the cable from the derailleur, tension it by hand, then re-hook it a quarter turn tighter.', es: 'Suelta el cable del cambio, tensalo a mano y vuelve a engancharlo un cuarto de vuelta más apretado.' },
      { en: 'Bare cable in a frame gouge means cable replacement, not tensioning — that is where it frays first.', es: 'Cable pelado en una soldadura significa cambiar el cable, no tensarlo: ahí se desgasta primero.' },
      { en: 'Indexing that is fine up to three gears and wrong beyond means the limit screws drifted.', es: 'Si los cambios entran bien hasta la tercera y fallan después, los topes de índice se han movido.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-chain-suck',
    category: 'gear',
    priority: 53,
    title: { en: 'Chain Suck (Jump Shift)', es: 'Salto de cadena' },
    emoji: '⛓️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A chain that jumps and drags teeth destroys a drivetrain one ride at a time.', es: 'Una cadena que salta y araña dientes destruye la transmisión paseo a paseo.' },
    steps: [
      { en: 'Jump shifting under load wears the chain; the same shift with the pedals barely turning is free.', es: 'Saltar la cadena con carga la gasta; el mismo cambio con los pedales casi parados no cuesta nada.' },
      { en: 'A stretched chain jumps on worn cogs, and a new chain on old cogs does the same. Both need the cassette, not the chain.', es: 'Una cadena estirada salta en platos gastados, y una nueva en platos viejos también. Hacen falta los platos, no la cadena.' },
      { en: 'Cross-chaining (big ring, biggest cog) is what makes it jump — take the front off it on climbs.', es: 'Cruzar.chain (plato grande, piñón más grande) es lo que provoca el salto: quita el plato en las cuestas.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-chain-drop',
    category: 'gear',
    priority: 36,
    title: { en: 'Dropped Chain', es: 'Cadena caída' },
    emoji: '⛓️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'Ten seconds on the ground, or a ride with a chain that rubs.', es: 'Diez segundos en el suelo, o un paseo con la cadena rozando.' },
    steps: [
      { en: 'Shift to the smallest cog, which opens the chain gap, before you put anything back.', es: 'Cambia al piñón más pequeño, que abre el hueco de la cadena, antes de colocar nada.' },
      { en: 'Push the guide back so the chain sits straight on the teeth, then pedal forward gently.', es: 'Empuja la guía hacia atrás para que la cadena quede recta sobre los dientes y pedalea suave hacia delante.' },
      { en: 'Riding on a dropped chain grinds the chainring and the derailleur cage; put it right now, not at the next stop.', es: 'Rodar con la cadena caída araña el plato y la cages del cambio; colócala bien ahora, no en la siguiente parada.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-cassette-wear',
    category: 'gear',
    priority: 55,
    title: { en: 'Worn Cassette Cogs', es: 'Piñones gastados' },
    emoji: '⚙️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'Shifting that gets worse with wear is the cassette, not your hands.', es: 'Un cambio que empeora con el uso es el cassette, no tus manos.' },
    steps: [
      { en: 'Shark-fin points on the cog teeth mean a new cassette is due.', es: 'Puntas en aleta de tiburón en los dientes significan cassette nuevo.' },
      { en: 'A new chain on a worn cassette skips under power; a new cassette on a worn chain does the same.', es: 'Una cadena nueva en un cassette gastado salta con carga; un cassette nuevo en una cadena gastada también.' },
      { en: 'Replace chain and cassette together, and check the chain wear gauge before buying either.', es: 'Cambia cadena y cassette a la vez, y mira el calibre de desgaste antes de comprar nada.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-chain-lube',
    category: 'gear',
    priority: 58,
    title: { en: 'Chain Lube', es: 'Lubricar la cadena' },
    emoji: '🛢️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair', 'food'],
    summary: { en: 'Dry chain is loud, slow, and expensive; ten minutes of lube is the cheapest repair there is.', es: 'Cadena seca: ruidosa, lenta y cara; diez minutos de lubricante son la reparación más barata que existe.' },
    steps: [
      { en: 'Wipe the old chain clean, put one drop per roller, and let it sit before riding.', es: 'Limpia la cadena vieja, pon una gota por eslabón y déjala reposar antes de rodar.' },
      { en: 'Wipe off the excess — lube on the rim or brakes is worse than no lube at all.', es: 'Limpia el sobrante: lubricante en el llante o los frenos es peor que no poner nada.' },
      { en: 'Wet and grit are what actually wear chains; wipe the chain after a wet ride, not just lube it.', es: 'Agua y tierra son lo que realmente gasta la cadena; límpala después de rodar en mojado, no solo lubriques.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-drivetrain-seizure',
    category: 'emergency',
    priority: 7,
    title: { en: 'Drivetrain Seizure', es: 'Transmisión bloqueada' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A chain that will not turn is a stop, not a technical problem to solve while rolling.', es: 'Una cadena que no gira es una parada, no un problema técnico para resolver en marcha.' },
    steps: [
      { en: 'Stop and do not pedal through it: a frozen drivetrain is what shears the teeth off the cog.', es: 'Detente y no pedalees: una transmisión bloqueada es lo que arranca los dientes del piñón.' },
      { en: 'Back-pedal gently to free a chain caught on something; if it does not move, the chain or cog is gone.', es: 'Pedalea hacia atrás con suavidad para liberar algo atrapado; si no se mueve, la cadena o el piñón están rotos.' },
      { en: 'Walk it, or SOS. Nobody fixes a seized drivetrain alone in the middle of nowhere.', es: 'Camina, o SOS. Nadie arregla una transmisión bloqueada solo en mitad de la nada.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A seized drivetrain is a pickup, not a repair — SOS when the walk is long or the weather is turning.',
        es: 'Una transmisión bloqueada es un transporte, no una reparación: SOS si la caminata es larga o el tiempo empeora.'
      }
    }
  },
  {
    id: 'activity-bike-blowout',
    category: 'gear',
    priority: 33,
    title: { en: 'Blowout And Tubeless Sealant', es: 'Pincha y líquido tubeless' },
    emoji: '🛞',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A tubeless "flat" is usually a slow leak a squirt of sealant fixes.', es: 'Un "pinchazo" tubeless suele ser una fuga lenta que un chorro de líquido tapa.' },
    steps: [
      { en: 'Spin the wheel and listen for the hiss, or look for sealant at the valve — that is where a tubeless leak starts.', es: 'Gira la rueda y escucha el silbido, o busca líquido en la válvula: ahí empieza una fuga tubeless.' },
      { en: 'Top the sealant up before inflating again: an empty tubeless tyre is a flat tyre waiting to happen.', es: 'Rellena el líquido antes de hinchar otra vez: una rueda tubeless vacía es un pinchazo anunciado.' },
      { en: 'If the tyre holds air but the hiss does not stop, remove it and check the rim tape — tape gaps are the usual culprit.', es: 'Si la rueda aguanta pero el silbido no para, quítala y revisa la cinta del llante: los huecos de cinta son la causa habitual.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-valve-damage',
    category: 'gear',
    priority: 38,
    title: { en: 'Damaged Valve', es: 'Válvula dañada' },
    emoji: '🛞',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A bent valve core loses the tyre one pump at a time.', es: 'Un obús de válvula doblado pierde la rueda bomba a bomba.' },
    steps: [
      { en: 'A bent or sheared valve core is why a tubeless tyre goes flat with the tube in it.', es: 'Un obús doblado o cortado es la razón de que una tubeless puncture con cámara dentro.' },
      { en: 'Check the stem sits perpendicular in the rim; a leaning stem is what shears the core.', es: 'Comprueba que la válvula quede perpendicular al llante; una inclinada es lo que corta el obús.' },
      { en: 'Carry one tube and a valve core tool — either one turns a slow leak into a ride home.', es: 'Lleva una cámara y una herramienta de obús: cualquiera de las dos convierte una fuga lenta en volver a casa.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-tire-failure-remote',
    category: 'emergency',
    priority: 6,
    title: { en: 'Tire Failure, Far From Help', es: 'Falla de rueda lejos de ayuda' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'The decision is not repair or nothing — it is repair, walk, or ride.', es: 'La decisión no es reparar o nada: es reparar, caminar o rodar.' },
    steps: [
      { en: 'Assess first: with a plug, boot and pump, a cut tyre is a ride at low pressure. Without them, it is a walk.', es: 'Evalúa primero: con parche, botín y bomba, un corte es rodar a baja presión. Sin ellos, es caminar.' },
      { en: 'Below what pressure the tyre starts coming off the rim, stop riding and walk.', es: 'Por debajo de la presión a la que la rueda empieza a salirse del llante, deja de rodar y camina.' },
      { en: 'Time of day, distance to help and the weather decide this — a "nearly there" at dusk is a night in the woods.', es: 'La hora, la distancia a la ayuda y el tiempo lo deciden: un "casi está" al anochecer es una noche en el bosque.' },
      { en: 'If walking is long and it is getting dark, SOS before it gets dark — not after.', es: 'Si caminar es largo y está oscureciendo, SOS antes de que oscurezca, no después.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A tyre you cannot hold air in, away from the road, is the situation SOS exists for.',
        es: 'Una rueda en la que no puedes mantener aire, lejos de la carretera, es para lo que existe el SOS.'
      }
    }
  },
  {
    id: 'activity-bike-pedal-bearing',
    category: 'gear',
    priority: 39,
    title: { en: 'Spinning Pedal Bearing', es: 'Pedal con rodadura suelta' },
    emoji: '🚴',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair', 'Clothing>Shoes'],
    tags: ['bike', 'repair'],
    summary: { en: 'A bearing that spins eats the cleat and the inside of the shoe.', es: 'Una rodadura que gira se come la pedalea y el interior de la bota.' },
    steps: [
      { en: 'Lift the pedal and see if the body rotates in its spindle: that is the bearing, not the pedal plate.', es: 'Levanta el pedal y mira si el cuerpo gira en su eje: eso es la rodadura, no la placa.' },
      { en: 'Tighten the spindle correctly — bottoming it strips threads; there is a right tension and a range.', es: 'Aprieta el eje correctamente: pasarse pela las roscas; hay una tensión correcta y un rango.' },
      { en: 'Creaking under load with a tight spindle means the bearing is gone; the pedal body gets replaced, not serviced.', es: 'Un crujido con carga y eje apretado significa que la rodadura está muerta; se cambia el cuerpo del pedal, no se repara.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-crank-loose',
    category: 'gear',
    priority: 26,
    title: { en: 'Loose Crank Arm', es: 'Bielas sueltas' },
    emoji: '🚴',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A crank that moves under power takes the pedals and your ankle with it.', es: 'Una biela que se mueve con carga se lleva los pedales y el tobillo.' },
    steps: [
      { en: 'Sit on the bike and load the crank hard; a click under load is a failing crank bolt.', es: 'Siéntate en la bici y carga la biela a fondo; un chasquido con carga es un tornillo de biela que falla.' },
      { en: 'Torque cranks properly with a torque wrench — a hand-tight crank arm is the common cause.', es: 'Aprieta las bielas con llave dinamométrica: una biela floja a mano es la causa habitual.' },
      { en: 'A crank arm that has moved sideways is bent; that is a crash-risk part, not something to keep riding.', es: 'Una biela que se ha movido de lado está torcida; eso es una pieza de riesgo de caída, no algo con lo que seguir rodando.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-pedal-failure',
    category: 'emergency',
    priority: 9,
    title: { en: 'Pedal Or Crank Failure', es: 'Falla de pedal o biela' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A pedal that comes off mid-stroke puts you down at speed.', es: 'Un pedal que se suelta a mitad de pedalada te tira al suelo a velocidad.' },
    steps: [
      { en: 'Stop riding immediately. Do not try one more descent to "make it back".', es: 'Deja de rodar de inmediato. No intentes una bajada más para "volver".' },
      { en: 'A cracked crank arm or a stripped pedal thread means no pedalling at all, whatever the pedal body looks like.', es: 'Una biela agrietada o una rosca de pedal pelada significa no pedalear, por bueno que parezca el cuerpo del pedal.' },
      { en: 'Walk it, or call for a lift — this is one of the two failures you cannot improvise your way out of.', es: 'Camina o pide transporte: es una de las dos averías de las que no se sale improvisando.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A crank or pedal that fails under you is an SOS ride, not a ride-and-see.',
        es: 'Una biela o un pedal que falla bajo ti es un viaje con SOS, no un "rodamos y vemos".'
      }
    }
  },
  {
    id: 'activity-bike-bar-stem-loose',
    category: 'gear',
    priority: 24,
    title: { en: 'Loose Handlebar Or Stem', es: 'Manillar o potencia sueltos' },
    emoji: '🚲',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'The front end going loose is felt in the hands before it is seen.', es: 'El frente que se afloja se nota en las manos antes de verse.' },
    steps: [
      { en: 'Front-load the bike in a safe place and check every cockpit bolt; a bar that creaks under a jump is loose.', es: 'Pon la bici delante en un sitio seguro y revisa cada tornillo; un manillar que cruje al saltar está flojo.' },
      { en: 'Torque the stem bolts evenly and in the manufacturer\'s order — uneven torque twists the steerer.', es: 'Aprieta los tornillos de la potencia por igual y en el orden del fabricante: apretar a destajo tuerce la pipa.' },
      { en: 'Check the steerer is not creaking when you load the bike; that is a headset or bearing problem, not a bolt.', es: 'Comprueba que la pipa no cruja al cargar la bici; eso es problema de juego o rodadura, no de tornillo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-saddle-slip',
    category: 'gear',
    priority: 45,
    title: { en: 'Slipping Saddle', es: 'Sillín que se resbala' },
    emoji: '🚲',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair', 'Clothing>Shoes'],
    tags: ['bike', 'repair'],
    summary: { en: 'Saddle position is a safety setting: it decides your braking reach.', es: 'La posición del sillín es un ajuste de seguridad: decide cuánto alcanzas a frenar.' },
    steps: [
      { en: 'Saddle slip is a loose clamp or a dirty rail; clean the rails before you assume the clamp is the problem.', es: 'El sillín que se resbala es abrazadera floja o raíl sucio; limpia antes de asumir que es la abrazadera.' },
      { en: 'Tighten the clamp bolt properly — it must grip the round rail, not the top of the post.', es: 'Aprieta bien el tornillo: debe morder el raíl redondo, no la parte superior de la tija.' },
      { en: 'Keep a finger of grease on the rails: a saddle that creaks is a saddle that will slip under you on a descent.', es: 'Deja un dedo de grasa en los raíles: un sillín que cruje resbalará bajo ti en una bajada.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-cockpit-failure',
    category: 'emergency',
    priority: 10,
    title: { en: 'Handlebar Or Seatpost Failure', es: 'Falla de manillar o tija' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A part you hold with your hands failing is the definition of an emergency.', es: 'Que falle una pieza que sujetas con las manos es la definición de una emergencia.' },
    steps: [
      { en: 'Stop immediately. A loose bar is a fork in the face on the next corner.', es: 'Detente de inmediato. Un manillar flojo es una horquilla en la cara en la siguiente curva.' },
      { en: 'Do not ride holding the bar with one hand — if the stem is loose, the bar can rotate at any moment.', es: 'No rodes sujetando el manillar con una mano: si la potencia está floja, el manillar puede girar en cualquier momento.' },
      { en: 'This ends the ride: walk it, or SOS.', es: 'Esto termina la salida: camina, o SOS.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A loose cockpit is a crash with no warning — SOS when walking is long.',
        es: 'Un manillar flojo es una caída sin aviso: SOS si caminar es largo.'
      }
    }
  },
  {
    id: 'activity-bike-saddle-sore',
    category: 'injury',
    priority: 49,
    title: { en: 'Saddle Soreness', es: ' rozaduras del sillín' },
    emoji: '🚴',
    applies: { activity: ['bike'] },
    covers: ['Clothing>Shoes', 'Clothing>Bottoms'],
    tags: ['bike', 'blister', 'cut'],
    summary: { en: 'Warmth plus friction is a blister waiting for the third hour.', es: 'Calor más fricción son una ampolla esperando la tercera hora.' },
    steps: [
      { en: 'Stop before it breaks the skin; a sore that opens is an infection risk, not a discomfort.', es: 'Detente antes de que se abra la piel; una rozadura que se abre es riesgo de infección, no una molestia.' },
      { en: 'Wash, dry, and cover it — an open saddle sore in a saddlebag is how a ride ends in a clinic.', es: 'Lava, seca y tapa: una rozadura abierta dentro del sillín es como una salida acaba en una clínica.' },
      { en: 'Chamois cream before the ride, not after — this is the one thing that actually prevents it.', es: 'Crema antes de rodar, no después: esto es lo único que la previene de verdad.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-chamois-care',
    category: 'general',
    priority: 57,
    title: { en: 'Chamois And Skin Care', es: 'Culotte y cuidado de la piel' },
    emoji: '🚴',
    applies: { activity: ['bike'] },
    covers: ['Clothing>Bottoms'],
    tags: ['bike'],
    summary: { en: 'Friction rash is a fact of riding; an open sore is a decision you can avoid.', es: 'La irritación por fricción es unafacto de rodar; una herida abierta es una decisión evitable.' },
    steps: [
      { en: 'Change out of wet bibs at lunch — wet synthetic against skin is what turns a sore into a tear.', es: 'Cámbiate de culotte mojado al comer: la sintética mojada contra la piel es lo que convierte la rozadura en herida.' },
      { en: 'Chamois that is too thick causes more problems than none; the fit matters more than the padding.', es: 'Un culotte demasiado grueso causa más problemas que ninguno; el ajuste importa más que el acolchado.' },
      { en: 'Wash and dry the skin properly at the end of the day; a warm damp fold breeds infection.', es: 'Lava y seca bien la piel al final del día; un pliegue cálido y húmedo cría infección.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-infected-saddle-sore',
    category: 'injury',
    priority: 14,
    title: { en: 'Infected Saddle Sore', es: 'Rozadura infectada' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>First Aid'],
    tags: ['cut', 'blister'],
    summary: { en: 'Redness spreading with fever is not a saddle problem any more.', es: 'Rojo que se extiende con fiebre ya no es un problema de sillín.' },
    steps: [
      { en: 'Stop riding. Every hour in the saddle worsens it.', es: 'Deja de rodar. Cada hora en el sillín lo empeora.' },
      { en: 'Mark the edge of the redness with a pen: spreading is the signal, and it is measurable.', es: 'Marca el borde del rojo con un bolígrafo: que se extiende es la señal, y se puede medir.' },
      { en: 'Yellow discharge, spreading redness, or fever with a wound means a clinic today, not a camp tonight.', es: 'Secreción amarilla, rojo que se extiende, o fiebre con una herida: clínica hoy, no campamento esta noche.' },
      { en: 'Keep it clean and covered, and do not put a wet saddle back over it.', es: 'Mantenla limpia y tapada, y no vuelvas a poner un sillín mojado encima.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Spreading redness or fever with an open wound needs medical care — use the SOS flow.',
        es: 'Rojo que se extiende o fiebre con una herida abierta necesita atención médica: usa el flujo SOS.'
      }
    }
  },
  {
    id: 'activity-bike-knee-overuse',
    category: 'injury',
    priority: 47,
    title: { en: 'Cycling Knee Pain', es: 'Dolor de rodilla en bici' },
    emoji: '🚴',
    applies: { activity: ['bike'] },
    covers: ['Essentials>First Aid', 'Clothing>Shoes'],
    tags: ['sprain'],
    summary: { en: 'It builds over rides, so it tells you early and quietly.', es: 'Se acumula a lo largo de varias salidas, así que avisa pronto y en silencio.' },
    steps: [
      { en: 'Pain that builds through the ride and eases at rest is overuse: reduce load and volume, not just the ride.', es: 'Dolor que crece durante la salida y descansa al parar es sobreuso: reduce carga y volumen, no solo esa salida.' },
      { en: 'Saddle too low loads the knee on the pedal stroke; too high pushes the hip instead.', es: 'El sillín bajo carga la rodilla en la pedalada; alto trabaja la cadera.' },
      { en: 'Pain with a click or locking knee, or swelling that does not settle overnight, is a doctor, not another ride.', es: 'Dolor con clic o rodilla que se bloquea, o hinchazón que no baja en la noche, es médico, no otra salida.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-gearing-too-hard',
    category: 'gear',
    priority: 51,
    title: { en: 'Gearing Too Hard For The Hill', es: 'Desarrollo demasiado duro para la cuesta' },
    emoji: '⛰️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'If you cannot hold the saddle, you are on the wrong gear, not out of shape.', es: 'Si no puedes sujetar el sillín, llevas el cambio equivocado, no estás en forma.' },
    steps: [
      { en: 'Drop the gear before the gradient, not halfway up it — you cannot shift reliably under full load.', es: 'Baja el cambio antes de la pendiente, no a media subida: no puedes cambiar con toda la carga.' },
      { en: 'A cadence that feels like a walk means you have the wrong gear; a real ride is a conversation, not a fight.', es: 'Una cadencia que parece un paseo significa cambio equivocado; rodar bien es una conversación, no una pelea.' },
      { en: 'It saves the chain, your knees, and the rest of the ride more than any other habit on the bike.', es: 'Ahorra la cadena, las rodillas y el resto de la salida más que cualquier otro hábito en la bici.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-heat-exhaustion',
    category: 'heat',
    priority: 22,
    title: { en: 'Cycling Heat Exhaustion', es: 'Agotamiento por calor en bici' },
    emoji: '🥵',
    applies: { activity: ['bike'], heat: { min: 28 } },
    covers: ['Essentials>Sun Protection', 'Cook & Hydration>Hydration'],
    tags: ['sun', 'water', 'hydration'],
    summary: { en: 'A bike makes wind out of your own speed, and it hides how much you are sweating.', es: 'La bici crea viento con tu propia velocidad, y eso esconde cuánto sudas.' },
    steps: [
      { en: 'Drink before you are thirsty, and drink on descents too — thirst always arrives late.', es: 'Bebe antes de tener sed, y también en las bajadas: la sed siempre llega tarde.' },
      { en: 'On a hot descent you sweat without feeling it; that is when the water bottle gets empty and unnoticed.', es: 'En una bajada caliente sudas sin notarlo; ahí la botella se vacía sin que te enteres.' },
      { en: 'Headache, heavy legs and no sweat are the late signs — by then you have already lost too much.', es: 'Dolor de cabeza, piernas pesadas y sin sudor son las señales tardías; para entonces ya has perdido demasiado.' },
      { en: 'Get into shade, drink, and cool the neck and wrists before you get back on.', es: 'A la sombra, bebe y enfría el cuello y las muñecas antes de volver a subir.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Confusion or collapse in the heat is heat stroke, not tiredness — use the SOS flow.',
        es: 'Confusión o desmayo con calor es golpe de calor, no cansancio: usa el flujo SOS.'
      }
    }
  },
  {
    id: 'activity-bike-hydration',
    category: 'hydration',
    priority: 40,
    title: { en: 'Water On The Bike', es: 'Agua en la bici' },
    emoji: '💧',
    applies: { activity: ['bike'], heat: { min: 25 } },
    covers: ['Cook & Hydration>Bottle', 'Cook & Hydration>Hydration'],
    tags: ['water', 'bottle', 'hydration'],
    summary: { en: 'How you drink decides how much you actually get.', es: 'Cómo bebes decide cuánto bebes de verdad.' },
    steps: [
      { en: 'Small sips every ten minutes beats a litre at once: your stomach cannot absorb a full bottle mid-climb.', es: 'Sorbos pequeños cada diez minutos ganan a un litro de golpe: el estómago no absorbe una botella entera en plena subida.' },
      { en: 'Drinking while riding is a skill worth practising before the day you need it.', es: 'Beber mientras se rueda es una habilidad que conviene practicar antes del día que la necesites.' },
      { en: 'For anything over two hours, plain water is not enough: add electrolytes.', es: 'Para más de dos horas, el agua sola no basta: añade electrolitos.' },
      { en: 'Carry the second bottle from the start of a hot day; you cannot buy water halfway up a climb.', es: 'Lleva la segunda botella desde el inicio de un día caluroso; no se compra agua a mitad de una subida.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-heat-illness',
    category: 'emergency',
    priority: 4,
    title: { en: 'Heat Illness On The Bike', es: 'Enfermedad por calor en bici' },
    emoji: '🚨',
    applies: { activity: ['bike'], heat: { min: 30 } },
    covers: ['Essentials>Sun Protection', 'Cook & Hydration>Hydration'],
    tags: ['sun', 'water', 'hydration'],
    summary: { en: 'When the rider stops sweating, that is not an improvement.', es: 'Que el ciclista deje de sudar no es una mejora.' },
    steps: [
      { en: 'Get off the bike, into shade, and lie down. Do not say "one more climb".', es: 'Bájate de la bici, a la sombra y túmbate. No digas "una subida más".' },
      { en: 'Cool actively: water on the neck and chest, fanning, and cool cloths on the armpits and groin.', es: 'Enfría activamente: agua en el cuello y el pecho, abanicarte, y paños frescos en axilas e ingle.' },
      { en: 'Confusion, vomiting, or a hot dry skin is heat stroke: SOS now.', es: 'Confusión, vómitos o piel caliente y seca es golpe de calor: SOS ahora.' },
      { en: 'Heat stroke kills in hours; the difference is a phone call made early.', es: 'El golpe de calor mata en horas; la diferencia es una llamada hecha a tiempo.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Heat stroke is a medical emergency — cool them, then call for help immediately.',
        es: 'El golpe de calor es una emergencia médica: enfríale y llama a alguien de inmediato.'
      }
    }
  },
  {
    id: 'activity-bike-night-lights',
    category: 'gear',
    priority: 37,
    title: { en: 'Lights For A Night Ride', es: 'Luces para rodar de noche' },
    emoji: '🌙',
    applies: { activity: ['bike'], overnight: true },
    covers: ['Essentials>Headlamp'],
    tags: ['night', 'gear'],
    summary: { en: 'A front light only makes you invisible to the driver who did not look.', es: 'Una luz delantera sola te vuelve invisible para el conductor que no miró.' },
    steps: [
      { en: 'Front AND rear light, always, even on a lit road: drivers see the reflective patch, not the cyclist.', es: 'Luz delantera Y trasera, siempre, incluso en una vía iluminada: los conductores ven el reflejo, no al ciclista.' },
      { en: 'A red rear light is the one that matters most; a white rear light is read as the front of another bike.', es: 'La luz trasera roja es la que más importa; una blanca se lee como la delantera de otra bici.' },
      { en: 'Carry a spare light or a headlamp: the failure is always at the worst hour.', es: 'Lleva una luz de repuesto o un frontal: el fallo siempre ocurre a la peor hora.' },
      { en: 'Reflectors on the wheels and pedals are cheap light: they show up where a lamp does not reach.', es: 'Los reflectantes de rueda y pedal son luz barata: se ven donde no llega la lámpara.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-descent-speed',
    category: 'gear',
    priority: 31,
    title: { en: 'Coming Down At A Speed You Can Hold', es: 'Bajar a una velocidad que puedas sostener' },
    emoji: '⛰️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'trail'],
    summary: { en: 'A descent is where a bike earns the right to keep working tomorrow.', es: 'Una bajada es donde la bici se gana el permiso de seguir funcionando mañana.' },
    steps: [
      { en: 'Brake before the corner, not in it; trail braking keeps both hands available.', es: 'Frena antes de la curva, no dentro; el frenado en curva deja las dos manos libres.' },
      { en: 'If the front wheel is washing, you are carrying too much speed — not braking enough.', es: 'Si la rueda delantera se va, llevas demasiada velocidad: no estás frenando lo suficiente.' },
      { en: 'Both brakes together, at low pressure: the front brake is the one that stops a bike, the rear keeps it stable.', es: 'Los dos frenos a la vez y con poca presión: el delantero es el que para, el trasero mantiene la estabilidad.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-speed-wobble',
    category: 'gear',
    priority: 27,
    title: { en: 'Speed Wobble', es: 'Tambaleo a alta velocidad' },
    emoji: '🚲',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'Front wheel shaking that grows with speed is a fork problem, not a rider problem.', es: 'La horquilla temblando que crece con la velocidad es un problema de horquilla, no del ciclista.' },
    steps: [
      { en: 'Get out of the saddle and off the brakes: they change the load and hide or exaggerate it.', es: 'Sal del sillín y suelta los frenos: cambian la carga y lo ocultan o lo exageran.' },
      { en: 'Steer gently straight ahead; fighting the wobble makes it worse.', es: 'Dirige con suavidad en línea recta; luchar contra el temblor lo empeora.' },
      { en: 'Ease the speed off until it settles; a fork that shakes at speed is not a bike to push on.', es: 'Baja velocidad hasta que se calme; una horquilla que tiembla a velocidad no es una bici para forzar.' },
      { en: 'If it returns after a wheel or tyre change, it is the headset bearing until proven otherwise.', es: 'Si vuelve tras cambiar rueda o neumático, es la rodadura de la pipa hasta que se demuestre lo contrario.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-cornering',
    category: 'gear',
    priority: 50,
    title: { en: 'Picking The Line', es: 'Elegir la trazada' },
    emoji: '🛣️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'trail'],
    summary: { en: 'The line that keeps you upright is rarely the one you take by instinct.', es: 'La trazada que te mantiene de pie rara vez es la que tomas por instinto.' },
    steps: [
      { en: 'Aim where you want the front wheel to be three seconds before the corner.', es: 'Apunta a donde quieres la rueda delantera tres segundos antes de la curva.' },
      { en: 'Look through the corner, not at it: a rider looking down sees the inside edge at speed.', es: 'Mira a través de la curva, no a la curva: quien mira abajo ve el borde interior a velocidad.' },
      { en: 'On gravel, take the smoother line even if it feels wrong; loose edges are where the tyre lets go.', es: 'En grava, toma la línea más lisa aunque parezca equivocada; los bordes sueltos son donde el neumático pierde agarre.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-descent-crash',
    category: 'emergency',
    priority: 3,
    title: { en: 'Crash Going Down', es: 'Caída en bajada' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>First Aid', 'Clothing>Shoes'],
    tags: ['bike', 'cut', 'bleeding'],
    summary: { en: 'A descent crash is faster, harder and further than the same fall on the flat.', es: 'Una caída en bajada es más rápida, más fuerte y más larga que la misma en llano.' },
    steps: [
      { en: 'Lie still for a minute before standing: adrenaline hides concussion, and standing is how it kills.', es: 'Túmbate un minuto antes de levantarte: la adrenalina oculta el golpe y levantarse es lo que mata.' },
      { en: 'Get off the road first, then deal with the injuries — a second rider does not see you bleeding.', es: 'Sal primero de la carretera y luego atiende las heridas: otro ciclista no te ve sangrar.' },
      { en: 'Check the bike only after you are sure about yourself; a bent frame is not an emergency, your head is.', es: 'Revisa la bici solo cuando estés seguro de ti mismo; un cuadro torcido no es una emergencia, tu cabeza sí.' },
      { en: 'Any head strike, even without symptoms, ends the ride for the day.', es: 'Cualquier golpe en la cabeza, aunque no haya síntomas, termina la salida del día.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Head impact, loss of memory or confusion after a fall means SOS, not "walk it off".',
        es: 'Golpe en la cabeza, pérdida de memoria o confusión tras una caída significa SOS, no "ya se me pasa".'
      }
    }
  },
  {
    id: 'activity-bike-clipless-practice',
    category: 'injury',
    priority: 53,
    title: { en: 'Learning To Unclip', es: 'Aprender a soltar la pedalea' },
    emoji: '🚴',
    applies: { activity: ['bike'] },
    covers: ['Clothing>Shoes'],
    tags: ['bike', 'gear'],
    summary: { en: 'Falling off because you could not unclip is a training accident, not bad luck.', es: 'Caerse por no poder soltar la pedalea es un accidente de entrenamiento, no mala suerte.' },
    steps: [
      { en: 'Practise on grass with the bike leaning against a wall until the unclip is automatic.', es: 'Practica sobre hierba con la bici apoyada en un muro hasta que soltar sea automático.' },
      { en: 'Say "unclip" out loud on every stop: the habit is what works under adrenaline.', es: 'Di "suelto" en voz alta en cada parada: el hábito es lo que funciona con adrenalina.' },
      { en: 'Set the release tension so it needs a deliberate twist, not a hard yank — a yank twists an ankle.', es: 'Ajusta la tensión para que haga falta un giro deliberado, no un tirón: un tirón tuerce el tobillo.' },
      { en: 'Shoes with a walking sole let you walk away from a stop instead of hopping.', es: 'Las botas con suela de marcha permiten alejarse andando de una parada en vez de a saltos.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-group-communication',
    category: 'general',
    priority: 56,
    title: { en: 'Talking In A Group', es: 'Comunicarse en grupo' },
    emoji: '🗣️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Navigation'],
    tags: ['bike', 'trail', 'map'],
    summary: { en: 'A group that does not talk crashes one rider at a time.', es: 'Un grupo que no se habla se estrellarous costó uno.' },
    steps: [
      { en: 'Call hazards out loud — "hole", "glass", "car" — and never rely on a hand signal nobody can see.', es: 'Avisa en voz alta de los peligros: "agujero", "cristal", "coche"; no confíes en una señal que nadie ve.' },
      { en: 'The rider in front is not in charge: hazards are called by whoever sees them first.', es: 'El de delante no manda: avisa quien lo ve primero.' },
      { en: 'Agree what happens when someone peels off, before the day, not during the descent.', es: 'Acordad qué pasa si alguien se sale, antes del día, no durante la bajada.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-pace-line',
    category: 'general',
    priority: 60,
    title: { en: 'Riding In A Line', es: 'Rodar en fila' },
    emoji: '🛣️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Navigation'],
    tags: ['bike', 'trail'],
    summary: { en: 'One file, small gaps: it is the difference between a group and a pile-up.', es: 'Fila india, con huecos cortos: la diferencia entre un grupo y una pila.' },
    steps: [
      { en: 'Two bike lengths behind, staggered slightly so nobody is exactly in a wheel track.', es: 'A dos largos de la bicicleta, algo escalonado para que nadie caiga justo en el surco de la rueda de delante.' },
      { en: 'Single file for anything you cannot see past: bends, descents, gravel washes.', es: 'En fila para lo que no puedes ver más allá: curvas, bajadas, zonas de grava.' },
      { en: 'Never overlap a wheel you cannot see; the crash is theirs and yours.', es: 'Nunca solapes una rueda que no ves: la caída es suya y tuya.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-road-rash',
    category: 'injury',
    priority: 34,
    title: { en: 'Road Rash', es: 'Quemaduras de asfalto' },
    emoji: '🚴',
    applies: { activity: ['bike'] },
    covers: ['Essentials>First Aid', 'Clothing>Bottoms'],
    tags: ['cut', 'bike'],
    summary: { en: 'A slide at 25 km/h takes off skin, and grit gets into all of it.', es: 'Un deslizamiento a 25 km/h arranca piel, y la tierra entra en toda ella.' },
    steps: [
      { en: 'Rinse with clean water as soon as you can; grit left in a wound is how a graze becomes an infection.', es: 'Aclara con agua limpia cuanto antes; la tierra que queda es lo que convierte un rozón en infección.' },
      { en: 'Wash the rest of the slide too — the painful bit is often not where the road took the skin.', es: 'Lava también el resto del deslizamiento: lo que más duele suele no ser donde el asfalto tocó.' },
      { en: 'Cover it and keep it covered; a road rash that dries and cracks is a road rash that gets infected.', es: 'Tápala y manténla tapada; un rozón que seca y se agrieta se infecta.' },
      { en: 'Rock and gravel in a knee wound are not road rash — grit there means a clinic.', es: 'Piedras y gravilla en una herida de rodilla no son rozón: si hay gravilla, clínica.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-helmet-impact',
    category: 'gear',
    priority: 32,
    title: { en: 'After A Helmet Strike', es: 'Tras un golpe en el casco' },
    emoji: '🪖',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Headlamp'],
    tags: ['bike', 'gear', 'night'],
    summary: { en: 'A cracked helmet that looks fine is the reason to throw away a good helmet.', es: 'Un casco agrietado que parece bien es la razón para tirar un casco bueno.' },
    steps: [
      { en: 'Replace any helmet that took a hard hit, even if the foam feels intact — foam is compressed invisibly.', es: 'Cambia cualquier casco que suffered un golpe fuerte, aunque la espuma parezca intacta: se comprime sin que se vea.' },
      { en: 'Check for a dent on the shell: that is the impact that turned into a concussion.', es: 'Busca un abollón en la carcasa: ese es el golpe que acabó en concusión.' },
      { en: 'No ride with a numb ear, ringing, or a headache that will not shift — those are the symptoms to take seriously.', es: 'No rodes con un oído dormido, zumbidos o un dolor de cabeza que no se va: esos son los síntomas a tomar en serio.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-head-injury',
    category: 'emergency',
    priority: 2,
    title: { en: 'Head Injury On The Bike', es: 'Traumatismo craneal en bici' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>First Aid', 'Essentials>Mobile'],
    tags: ['bike', 'cut', 'bleeding'],
    summary: { en: 'A rider who is not themselves after a fall is the emergency, not the crash.', es: 'El CICLISTA que no es él mismo tras una caída es la emergencia, no la caída.' },
    steps: [
      { en: 'Do not let them get back on the bike, even if they insist — that is how a concussion becomes a coma.', es: 'No le dejes volver a la bici, aunque insista: así una conmoción se convierte en coma.' },
      { en: 'Do not give alcohol, and do not leave them alone: a rider with a concussion can decline in twenty minutes.', es: 'No des alcohol ni lo dejes solo: un ciclista con conmoción puede empeorar en veinte minutos.' },
      { en: 'Vomiting, worsening headache, drowsiness or confusion: SOS immediately.', es: 'Vómitos, dolor de cabeza que empeora, somnolencia o confusión: SOS de inmediato.' },
      { en: 'Note the time of the crash and what happened — the rider cannot tell you later, and that is the point.', es: 'Anota la hora de la caída y lo ocurrido: después el ciclista no te lo podrá contar, y de eso se trata.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Any head injury with a change in behaviour is an SOS call. Do not wait for the symptoms to settle.',
        es: 'Cualquier traumatismo craneal con cambio de conducta es una llamada SOS. No esperes a que los síntomas se calmen.'
      }
    }
  },
  {
    id: 'activity-bike-breakdown-far',
    category: 'gear',
    priority: 38,
    title: { en: 'Broken Down, Far From Anyone', es: 'Averiado, lejos de todos' },
    emoji: '📍',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair', 'Essentials>Mobile'],
    tags: ['bike', 'repair', 'gps'],
    summary: { en: 'The repair is the easy part. Deciding what to do next is the hard one.', es: 'La reparación es lo fácil. Decidir qué hacer después es lo difícil.' },
    steps: [
      { en: 'Fix what you can in ten minutes, then stop: bikes with a twenty-minute repair are usually a different problem.', es: 'Arregla lo que puedas en diez minutos y para: las bicis que se resuelven en veinte minutos suelen ser otro problema.' },
      { en: 'Send your location before your battery is the thing that dies; a phone at 3% is not a location.', es: 'Envía tu ubicación antes de que se muera la batería; un móvil al 3% no es una ubicación.' },
      { en: 'A road bike is not a walker’s friend: plan for being off the road before you stop.', es: 'Una bici de carretera no es amiga del caminante: planea salir de la carretera antes de parar.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-stranded',
    category: 'emergency',
    priority: 11,
    title: { en: 'Stranded On The Bike', es: 'Atrapado con la bici' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Mobile'],
    tags: ['bike', 'gps', 'lost'],
    summary: { en: 'Getting off the road is the first job; everything else can wait for it.', es: 'Salir de la carretera es lo primero; todo lo demás puede esperar a que lo hagas.' },
    steps: [
      { en: 'Get yourself and the bike off the carriageway before you diagnose anything.', es: 'Sácate tú y la bici de la calzada antes de diagnosticar nada.' },
      { en: 'Text the location rather than calling: it works with one bar of signal and does not waste minutes talking.', es: 'Manda la ubicación por mensaje en vez de llamar: funciona con una barra de cobertura y no gasta minutos hablando.' },
      { en: 'Plan for a wait: warmth, water and shelter matter more than the diagnosis.', es: 'Cuenta con esperar: abrigo, agua y refugio importan más que el diagnóstico.' },
      { en: 'Battery, signal, and daylight are the three resources. Order your decisions by how fast they run out.', es: 'Batería, cobertura y luz son los tres recursos. Ordena las decisiones por lo rápido que se acaban.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Stranded with no signal, no water and dropping temperature is the SOS scenario itself.',
        es: 'Atrapado sin cobertura, sin agua y con la temperatura bajando es el escenario del SOS.'
      }
    }
  },
  {
    id: 'activity-bike-broken-chain-repair',
    category: 'gear',
    priority: 28,
    title: { en: 'Rejoining A Broken Chain', es: 'Reunir una cadena rota' },
    emoji: '⛓️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A chain that splits is repairable in minutes — if the tool is in the bag.', es: 'Una cadena que se rompe se arregla en minutos, si la herramienta va en la mochila.' },
    steps: [
      { en: 'Find the break, file the burrs flat, and drop the chain on the right two cogs.', es: 'Encuentra la rotura, lija las rebabas y monta la cadena en los dos piñones correctos.' },
      { en: 'Use a quick link: open the broken link, join with the new one, and check it runs freely by hand.', es: 'Usa un eslabón maestro: abre el enlace roto, únelo con el nuevo y comprueba a mano que corre libre.' },
      { en: 'Without a quick link, shorten the chain with a chain tool instead — never tape a chain.', es: 'Sin eslabón maestro, acorta la cadena con el cortacadena: nunca tapes una cadena.' },
      { en: 'A taped or knotted chain fails again within minutes, usually at the repair itself.', es: 'Una cadena tapada o atada vuelve a fallar en minutos, normalmente en la propia reparación.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-chain-snapped-remote',
    category: 'emergency',
    priority: 13,
    title: { en: 'Chain Snapped, Nowhere To Fix It', es: 'Cadena rota, sin dónde arreglarla' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A bike you cannot pedal is luggage with two wheels.', es: 'Una bici en la que no puedes pedalear es equipaje con dos ruedas.' },
    steps: [
      { en: 'Try the repair once, properly. A second attempt usually costs the remaining daylight.', es: 'Prueba la reparación una vez, bien. Un segundo intento suele costar la luz que queda.' },
      { en: 'If it will not hold, you are walking: plan the distance against the daylight, not against your fitness.', es: 'Si no aguanta, vas a caminar: calcula la distancia con la luz que queda, no con tu forma física.' },
      { en: 'Call for a pickup sooner than feels reasonable — the honest calculation is rarely "I can just walk it".', es: 'Pide transporte antes de lo que te parezca razonable: el cálculo honesto rara vez es "puedo ir andando".' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A bike you cannot pedal, away from a road, is a pickup — SOS if the walk is long or dark is coming.',
        es: 'Una bici que no pedalea, lejos de una carretera, es un transporte: SOS si la caminata es larga o va a anochecer.'
      }
    }
  },
  {
    id: 'activity-bike-chain-jammed',
    category: 'gear',
    priority: 29,
    title: { en: 'Chain Jammed Behind The Cassette', es: 'Cadena encajada detrás del cassette' },
    emoji: '⛓️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'The chain can jump behind the cassette after a drop; it is fixable without a shop.', es: 'La cadena puede saltar detrás del cassette tras una caída; se arregla sin taller.' },
    steps: [
      { en: 'Shift the derailleur forward so the cage takes the weight, then free the chain by hand.', es: 'Mueve el cambio hacia delante para que la catena quite el peso, y libera la cadena a mano.' },
      { en: 'Pedal backwards gently while guiding the chain into place; never force the cage sideways.', es: 'Pedalea hacia atrás con suavidad guiando la cadena; nunca fuerces la catena de lado.' },
      { en: 'If it is jammed against the spokes, the chain is around a spoke, not the cog: back the bike out of it before anything else.', es: 'Si está encajada contra los radios, la cadena está en un radio, no en el piñón: saca primero la bici de ahí.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-chain-spokes',
    category: 'emergency',
    priority: 18,
    title: { en: 'Chain Jammed Against The Spokes', es: 'Cadena encajada en los radios' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A chain between the spokes locks the wheel as soon as you turn.', es: 'Una cadena entre los radios bloquea la rueda en cuanto giras.' },
    steps: [
      { en: 'Stop and do not pedal: turning the cranks threads the chain deeper into the spokes.', es: 'Detente y no pedalees: girar los pedales mete la cadena más hondo en los radios.' },
      { en: 'Turn the cranks backwards to relieve tension, then free the chain from the wheel before moving the bike at all.', es: 'Gira los pedales hacia atrás para aflojar, y libera la cadena de la rueda antes de mover la bici.' },
      { en: 'If the chain is kinked or the wheel is bent in the impact, the walk starts here.', es: 'Si la cadena está doblada o la rueda torcida por el golpe, la caminata empieza aquí.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A locked wheel in traffic is a real hazard — get yourself off the road before the bike.',
        es: 'Una rueda bloqueada en tráfico es un peligro real: sal de la carretera antes que la bici.'
      }
    }
  },
  {
    id: 'activity-bike-hanger-bent',
    category: 'gear',
    priority: 30,
    title: { en: 'Bent Derailleur Hanger', es: 'Ala del cambio doblada' },
    emoji: '⚙️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A hanger is designed to bend so the frame does not; that is the whole point of it.', es: 'El ala está diseñada para doblarse en vez de que se doble el cuadro; ese es su sentido.' },
    steps: [
      { en: 'Sight the hanger from behind the wheel: the cage should be parallel to the cassette.', es: 'Mira el ala desde detrás de la rueda: la catena debe quedar paralela al cassette.' },
      { en: 'Bend it back with an Allen key as a lever, in small movements, never with pliers on the body.', es: 'Endrézala con una llave allen como palanca, a movimientos cortos, nunca con alicates en el cuerpo.' },
      { en: 'If it is cracked, replace it — a cracked hanger drops the derailleur into the spokes.', es: 'Si está agrietada, cámbiala: un ala agrietada tira el cambio a los radios.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-hanger-shifting',
    category: 'gear',
    priority: 33,
    title: { en: 'Shifting Poorly After A Hit', es: 'Cambio raro después de un golpe' },
    emoji: '⚙️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'New, odd noises after a pothole usually mean the hanger moved.', es: 'Ruidos nuevos y raros después de un bache suelen significar que el ala se movió.' },
    steps: [
      { en: 'Check the hanger before touching any adjustment; everything else is built around it being true.', es: 'Revisa el ala antes de tocar ningún ajuste; todo lo demás depende de que esté recta.' },
      { en: 'Shifting that skips in two gears with no pattern is a hanger problem, not a cable problem.', es: 'Un cambio que salta en dos|– marcha sin patrón es un problema de ala, no de cable.' },
      { en: 'Do not compensate with barrel adjusters — that hides the bend and moves the problem.', es: 'No lo compenses con los tornados de índice: eso esconde el doblado y mueve el problema.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-tyre-boot',
    category: 'gear',
    priority: 21,
    title: { en: 'Booting A Cut Tyre', es: 'Reforzar un neumático cortado' },
    emoji: '🛞',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A tyre boot is a folded piece of anything stiff — and it buys you the ride home.', es: 'Un botín es cualquier cosa rígida doblada, y te compra la vuelta a casa.' },
    steps: [
      { en: 'Fold cash, a wrapper, or a piece of tyre boot into a wedge and push it inside the casing over the cut.', es: 'Dobla un billete, un envoltorio o un botín en cuña y mételo dentro de la cámara sobre el corte.' },
      { en: 'Then patch the tube, not the tyre — a patch on a cut tyre peels off at the first bump.', es: 'Después para el tubo, no el neumático: un parche sobre un corte se despega en el primer bache.' },
      { en: 'Ride slowly and check the pressure every ten minutes; a boot is a repair, not a fix.', es: 'Roda despacio y revisa la presión cada diez minutos; un botín es una reparación, no una solución.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-tyre-blowout-remote',
    category: 'emergency',
    priority: 15,
    title: { en: 'Tyre Blowout Away From Anywhere', es: 'Pinchazo lejos de todo' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A blowout on descent changes the plan; a blowout on the flat only costs time.', es: 'Un reventón en bajada cambia el plan; en llano solo cuesta tiempo.' },
    steps: [
      { en: 'Get off the road before you touch the wheel; a wheel that is still spinning is not a wheel you can work on.', es: 'Sal de la carretera antes de tocar la rueda; una rueda que sigue girando no es una rueda en la que trabajar.' },
      { en: 'Assess the cut: a single gash can be booted, a shredded sidewall cannot.', es: 'Evalúa el corte: una raja se puede reforzar, un flanco hecho jirones no.' },
      { en: 'If the tyre is gone, stop riding: the rim is the next thing to go, and it is not replaceable on the road.', es: 'Si el neumático se ha ido, deja de rodar: el llante es lo siguiente, y no se cambia en la carretera.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'No tyre, no ride — call for help rather than risking the rim on the way down.',
        es: 'Sin neumático no se rueda: pide ayuda antes de arriesgar el llante bajando.'
      }
    }
  },
  {
    id: 'activity-bike-valve-torn',
    category: 'gear',
    priority: 26,
    title: { en: 'Torn Valve Stem', es: 'Válvula rasgada' },
    emoji: '🛞',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A cut stem bleeds air slowly, and slowly is what gets you home.', es: 'Una válvula cortada pierde aire despacio, y despacio es lo que te trae a casa.' },
    steps: [
      { en: 'Most likely cause is rim tape over the valve, or a long lever yanking the cap: check both.', es: 'La causa habitual es la cinta del llante sobre la válvula, o una palanca larga arrancando el capuchón: revisa ambas.' },
      { en: 'Fit a fresh tube and set the valve perpendicular before inflating.', es: 'Monta una cámara nueva y deja la válvula perpendicular antes de hinchar.' },
      { en: 'If it leaks again at the stem, move the position of the valve on the tube if you can — the stem itself is done.', es: 'Si vuelve a perder por la válvula, cambia la posición de la válvula en la cámara si puedes: el obús ya está gastado.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-tacoed-wheel',
    category: 'gear',
    priority: 25,
    title: { en: 'Tacoed Wheel', es: 'Rueda en taco' },
    emoji: '🚲',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A wheel bent into a taco can sometimes be trued in the field, and sometimes not.', es: 'Una rueda doblada en taco a veces se endereza en el campo, y a veces no.' },
    steps: [
      { en: 'Open the brake quick-release: a closed brake cannot be trued and will fight the whole process.', es: 'Abre el cierre del freno: un freno cerrado no se endereza y estorba todo el proceso.' },
      { en: 'Push the high spot down with your knee or thumb, sighting along the rim from both sides.', es: 'Presiona el punto alto con la rodilla o el pulgar, mirando el llante desde los dos lados.' },
      { en: 'Repeat, checking after each push: several small corrections beat one big one that puts it out of plane.', es: 'Repite comprobando cada vez: varias correcciones pequeñas valen más que una grande que lo saca del plano.' },
      { en: 'If it is still out of plane, stop: a tacoed wheel that releases is a wheel that lets go at speed.', es: 'Si sigue fuera de plano, para: una rueda en taco que se libera es una rueda que se va a velocidad.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-tacoed-ride',
    category: 'emergency',
    priority: 16,
    title: { en: 'A Tacoed Wheel Is Not Rideable', es: 'Una rueda en taco no se rueda' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'The reason to stop is not comfort: it is that the wheel may not hold.', es: 'La razón para parar no es la comodidad: es que la rueda puede no aguantar.' },
    steps: [
      { en: 'A wheel with a visible side-to-side wobble can fail suddenly, without warning, at speed.', es: 'Una rueda con bamboleo visible puede fallar de golpe, sin aviso, a velocidad.' },
      { en: 'Do not descend on it. Walk the bike, or arrange a pickup before the gradient gets worse.', es: 'No bajes con ella. Camina con la bici, o busca transporte antes de que la pendiente empeore.' },
      { en: 'If truing it held, ride gently to help and have it properly trued there.', es: 'Si el enderezado aguantó, rodad despacio hasta la ayuda y que lo enderecen bien allí.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A structurally bent wheel cannot be trusted at speed — SOS rather than a careful descent.',
        es: 'Una rueda estructuralmente torcida no es fiable a velocidad: SOS antes que una bajada "con cuidado".'
      }
    }
  },
  {
    id: 'activity-bike-shift-cable',
    category: 'gear',
    priority: 31,
    title: { en: 'Broken Shift Cable', es: 'Cable del cambio roto' },
    emoji: '⚙️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'No gears is not the end of the ride; no gears plus no chain is.', es: 'Sin cambios no es el final del paseo; sin cambios y sin cadena, sí.' },
    steps: [
      { en: 'Check for a frayed end near the lever — a snapped inner leaves the housing intact.', es: 'Busca un extremo deshilachado junto a la maneta: un cable interior snapping deja la funda entera.' },
      { en: 'A broken cable leaves the derailleur at its limit: the chain sits in the hardest gear, not in no gear.', es: 'Un cable roto deja el cambio en su tope: la cadena se queda en la marcha más dura, no sin marcha.' },
      { en: 'Use the H-limit screw or the barrel adjuster to set that one gear, and ride it in one gear for the day.', es: 'Usa el tope H o el tornado de índice para fijar esa marcha, y rueda todo el día en esa.' },
      { en: 'Carry a spare inner cable: it is the single most useful roadside item on a bike.', es: 'Lleva un cable interior de repuesto: es lo más útil que puedes llevar en una bici para averías.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-stuck-gear',
    category: 'gear',
    priority: 34,
    title: { en: 'Stuck In One Gear', es: 'Encajado en una marcha' },
    emoji: '⚙️',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'One gear is rideable on the flat and not rideable on a climb.', es: 'Una marcha se puede en llano y no en una subida.' },
    steps: [
      { en: 'A cable snapped at the lever means the derailleur sits at the hardest cog and stays there.', es: 'Un cable roto en la maneta deja el cambio en el piñón más duro y ahí se queda.' },
      { en: 'On a climb you will spin and stop: turn around rather than grinding a bike up in one gear.', es: 'En una subidavas a dar vueltas: da la vuelta antes que machacar la bici en una sola marcha.' },
      { en: 'A damaged housing that has slipped inside can often be re-fitted: cut, re-seat, clamp.', es: 'Una funda dañada que se ha deslizado dentro a menudo se puede recolocar: corta, recoloca, aprieta.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-headset',
    category: 'gear',
    priority: 28,
    title: { en: 'Loose Headset', es: 'Juego en la pipa' },
    emoji: '🔩',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'Play in the steering is the bike telling you where the next failure is.', es: 'El juego en la dirección es la bici diciéndote dónde está la siguiente avería.' },
    steps: [
      { en: 'Brake the front wheel hard: the front end knocking under braking means a loose headset.', es: 'Frena la delantera a fondo: si el frente golpea al frenar, la pipa está floja.' },
      { en: 'Loosen the stem side bolts, tighten the top cap until there is no play, then tighten the stem bolts evenly.', es: 'Afloja los tornillos laterales de la potencia, aprieta el tornillo superior hasta que no haya juego, y aprieta los laterales por igual.' },
      { en: 'Notchy steering that feels better after a turn is a bearing, not an adjustment.', es: 'Una dirección con escalones que mejora al girar es rodadura, no un ajuste.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-seatpost-drop',
    category: 'gear',
    priority: 30,
    title: { en: 'Seatpost Slipping Down', es: 'Tija que baja' },
    emoji: '🔩',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A seatpost that drops mid-ride ends the ride in the same place every time.', es: 'Una tija que baja a mitad de paseo termina la salida en el mismo sitio siempre.' },
    steps: [
      { en: 'Almost always the clamp bolt is under-torqued or the round rail is greasy — clean it and re-torque.', es: 'Casi siempre el tornillo va flojo o el raíl tiene grasa: límpialo y reaprieta.' },
      { en: 'Check the post is long enough; a post at its minimum insertion will slip whatever you do to the bolt.', es: 'Comprueba que la tija tiene largo suficiente: una tija en su mínimo se resbala hagas lo que hagas.' },
      { en: 'Emergency stopgap if it slips again: a layer of tape above the clamp acts as a spacer.', es: 'Apaño de emergencia si vuelve a bajar: una capa de cinta sobre la abrazadera hace de separador.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-ebike-dead',
    category: 'gear',
    priority: 36,
    title: { en: 'Dead E-Bike Battery', es: 'Batería de e-bike agotada' },
    emoji: '🔋',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'gear'],
    summary: { en: 'The bike still works. It is now a bike with no help.', es: 'La bici sigue funcionando. Ahora es una bici sin ayuda.' },
    steps: [
      { en: 'Switch to a lower gear before you feel it die: the assist cuts out hardest on a big ring and a big cog.', es: 'Cambia a una marcha más corta antes de que muera: el assistance se corta sobre todo en plato grande y piñón grande.' },
      { en: 'Turn off the lights, display and any powered accessory to claw back range.', es: 'Apaga luces, pantalla y accesorios electricos para recuperar autonomía.' },
      { en: 'Plan as a manual bike from that moment: your route, your speed and your water now assume no assist.', es: 'Planea como bici manual desde ese momento: ruta, ritmo y agua asumen ya sin asistencia.' },
      { en: 'Weight is the hidden cost — the hardest part is the bike uphill, not the flat.', es: 'El peso es el coste oculto: lo más duro es la bici cuesta arriba, no en llano.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-pump-dead',
    category: 'gear',
    priority: 39,
    title: { en: 'Electric Pump, No Charge', es: 'Bomba eléctrica sin carga' },
    emoji: '🔋',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Repair'],
    tags: ['bike', 'repair'],
    summary: { en: 'A dead pump means a slow, tiring inflation — or no inflation at all.', es: 'Una bomba muerta significa un inflado lento y cansado, o directamente ningún inflado.' },
    steps: [
      { en: 'Carry a hand pump even with an electric one; it weighs less than the frustration of no pressure.', es: 'Lleva bomba manual aunque tengas eléctrica: pesa menos que la frustración de no tener presión.' },
      { en: 'CO2 cartridges are a third option: fast, small, and useless once they are empty.', es: 'Las bombonas CO2 son una tercera opción: rápidas, pequeñas e inútiles cuando se acaban.' },
      { en: 'Check the pump before the ride — a pump that only works fully charged is half a pump.', es: 'Revisa la bomba antes de salir: una que solo funciona con carga completa es media bomba.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-bike-ebike-remote',
    category: 'emergency',
    priority: 17,
    title: { en: 'E-Bike Dead, Far From Home', es: 'E-bike muerta, lejos de casa' },
    emoji: '🚨',
    applies: { activity: ['bike'] },
    covers: ['Essentials>Mobile', 'Essentials>Repair'],
    tags: ['bike', 'gps'],
    summary: { en: 'A heavy bike with no power is a planning problem before it is a walking problem.', es: 'Una bici pesada sin batería es un problema de planificación antes que de caminar.' },
    steps: [
      { en: 'Decide before you are tired: the assist-less weight on a long climb decides this ride.', es: 'Decide antes de estar cansado: el peso sin asistencia en una subida larga decide esta salida.' },
      { en: 'Check whether the battery is only flat rather than dead — many resets after cooling off.', es: 'Comprueba si la batería está solo vacía y no muerta: muchas se recuperan tras enfriar.' },
      { en: 'Turn it off and ride a few minutes before declaring it dead; some controllers reset under load.', es: 'Apágala y rueda unos minutos antes de darla por muerta: algunos códigos se reinician con carga.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Stranded on a heavy bike with no power is a pickup, not a fitness test.',
        es: 'Atrapado en una bici pesada sin batería es un transporte, no una prueba de forma física.'
      }
    }
  },
  {
    id: 'activity-bike-tool-kit',
    category: 'gear',
    priority: 40,
    title: { en: 'The Bag That Fixes Most Bikes', es: 'La mochila que arregla casi todas las bicis' },
    emoji: '🎒',
    applies: { activity: ['bike'] },
    covers: ['Backpack>Pack', 'Essentials>Repair'],
    tags: ['bike', 'repair', 'backpack'],
    summary: { en: 'Five small items cover almost every roadside failure on a bike.', es: 'Cinco objetos pequeños cubren casi todas las averías de carretera en una bici.' },
    steps: [
      { en: 'Manual pump, one or two tubes, tyre levers, and glueless patches: that is the tyre set.', es: 'Bomba manual, una o dos cámaras, palancas y parches sin pegamento: ese es el equipo de neumático.' },
      { en: 'A multi-tool with the hex sizes your bike uses, plus a chain breaker for the drive side.', es: 'Una multi-herramienta con las medidas allen que usa tu bici, más cortacadena para la transmisión.' },
      { en: 'A matching quick link, zip-ties and electrical tape: the three things that fix "other" things.', es: 'Un eslabón maestro del mismo tamaño, bridas y cinta aislante: las tres cosas que arreglan "otras cosas".' },
      { en: 'Spare bolts for the bolts you would touch: a spare M5 is worth more than any gadget.', es: 'Tornillos de repuesto de los que vas a tocar: un M5 de más vale más que cualquier Gadget.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  // ── Activity records: HIKING / RUNNING / WALKING ─────────────────────────
  // Walking-based activities have their own hazard surface — terrain, repetitive
  // motion, foot care — and their own vocabulary. `applies.activity` uses the
  // engine's stems, so 'hike' reaches hiking, 'run' reaches running and 'walk'
  // reaches walking; nothing here reaches a cycling trip.
  //
  // The injury records deliberately sit in the TIPS band and defer to the
  // emergency advice above them: the failure mode of a self-care record is
  // implying that "manage it and keep going" is always the right answer, so the
  // escalation sentence is the one line every one of them ends on.
  //
  // The dog records are gated on `dogComing` as well as the activity, because
  // advice about a dog is only reachable when there is a dog.
  {
    id: 'activity-hike-boot-breakin',
    category: 'injury',
    priority: 44,
    title: { en: 'Boots Before The Long Day', es: 'Botas antes del día largo' },
    emoji: '🥾',
    applies: { activity: ['hike'] },
    covers: ['Clothing>Shoes'],
    tags: ['blister', 'sprain'],
    summary: { en: 'New boots are the single most common cause of a ruined first trip.', es: 'Las botas nuevas son la causa más común de un primer viaje arruinado.' },
    steps: [
      { en: 'Wear new boots on three or four short walks before the trip, indoors or on flat ground.', es: 'Usa las botas nuevas en tres o cuatro paseos cortos antes del viaje, en casa o en terreno llano.' },
      { en: 'Expect the heel to lift and the forefoot to ache for a week. Stop before either blisters.', es: 'Cuenta con que el talón se levante y el antepié duela una semana. Para antes de que aparezcan ampollas.' },
      { en: 'A hot spot is a blister forming: tape it now and you keep walking, ignore it and you stop.', es: 'Un punto caliente es una ampolla formándose: ponle tira ahora y sigues andando; si lo ignoras, paras.' },
      { en: 'Buy boots half a size up with the thickest socks you own, not thin ones.', es: 'Compra botas media talla más grandes con los calcetines más gruesos que tengas, no finos.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-sock-liner',
    category: 'injury',
    priority: 48,
    title: { en: 'Sock And Liner Combo', es: 'Combinación de calcetín y liner' },
    emoji: '🧦',
    applies: { activity: ['hike', 'run'] },
    covers: ['Clothing>Socks'],
    tags: ['blister', 'wet'],
    summary: { en: 'The liner takes the sweat, the sock takes the walking.', es: 'El liner se lleva el sudor, el calcetín se lleva la marcha.' },
    steps: [
      { en: 'A smooth synthetic liner under a wool sock moves the friction off your skin entirely.', es: 'Un liner sintético liso bajo un calcetín de lana lleva la fricción fuera de tu piel por completo.' },
      { en: 'Never cotton: it holds water, dries slowly, and the wet cotton skin is what blisters.', es: 'Nunca algodón: retiene agua, seca despacio y la piel mojada con algodón es lo que ampolla.' },
      { en: 'Change socks at lunch on a wet day; damp-to-damp is the pair that causes blisters.', es: 'Cámbiate de calcetines al comer en un día mojado; húmedo contra húmedo es el par que ampolla.' },
      { en: 'Two pairs of socks beat one thick pair: the thickness traps sweat you then sit in.', es: 'Dos pares de calcetines valen más que un par grueso: el grosor atrapa sudor en el que acabas sentado.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-trail-runner-fit',
    category: 'injury',
    priority: 52,
    title: { en: 'Trail Runners On Rough Ground', es: 'Zapatillas de trail en terreno irregular' },
    emoji: '👟',
    applies: { activity: ['hike', 'run'] },
    covers: ['Clothing>Shoes'],
    tags: ['blister', 'sprain'],
    summary: { en: 'A shoe with 4 mm of lug does not belong on a talus field.', es: 'Una zapatilla con 4 mm de tacos no pertenece a un canchero.' },
    steps: [
      { en: 'Low-lug road shoes on rock and roots are a fall waiting for the first descent.', es: 'Zapatillas de carretera con poco taco, sobre roca y raíces, son una caída esperando la primera bajada.' },
      { en: 'A rock plate matters more than lug depth for technical ground and loose scree.', es: 'Una placa de roca importa más que la profundidad del taco en terreno técnico y pedreras.' },
      { en: 'If the trip is mostly off-trail, walk the first kilometre in whatever you have and change there.', es: 'Si la ruta es casi toda fuera de pista, camina el primer kilómetro con lo que tengas y cámbiate ahí.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-foot-care-kit',
    category: 'gear',
    priority: 55,
    title: { en: 'The Foot-Care Kit', es: 'El kit de cuidado del pie' },
    emoji: '🩹',
    applies: { activity: ['hike', 'run'] },
    covers: ['Essentials>First Aid'],
    tags: ['blister', 'cut', 'repair'],
    summary: { en: 'Four items, and every one of them is cheaper than stopping.', es: 'Cuatro objetos, y cada uno es más barato que parar.' },
    steps: [
      { en: 'Moleskin or a hydrocolloid blister plaster, on the hot spot before it opens.', es: 'Moleskin o un apósito hidrocoloide, sobre el punto caliente antes de que se abra.' },
      { en: 'Leukotape or zinc oxide tape for the toes that rub — the tape is the treatment.', es: 'Leucotape o cinta de óxido de zinc para los dedos que rozan: la cinta es el tratamiento.' },
      { en: 'A small mirror or your phone camera finds the hot spot you cannot feel yet.', es: 'Un espejo pequeño o la cámara del móvil encuentra el punto caliente que aún no notas.' },
      { en: 'Take the blister kit out at lunch, not at the first stop — by then the damage is done.', es: 'Saca el kit de pie al comer, no en la primera parada: para entonces el daño está hecho.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-run-shoe-mileage',
    category: 'gear',
    priority: 50,
    title: { en: 'When The Shoe Is Done', es: 'Cuando la zapatilla está gastada' },
    emoji: '👟',
    applies: { activity: ['run'] },
    covers: ['Clothing>Shoes'],
    tags: ['gear', 'blister'],
    summary: { en: 'A worn shoe does not cause injuries; it removes the cushioning that prevents them.', es: 'Una zapatilla gastada no causa lesiones: le quita el amortiguación que las evita.' },
    steps: [
      { en: 'Replace running shoes every 500–800 km, sooner on trails than on road.', es: 'Cambia las zapatillas cada 500–800 km, antes en pista que en asfalto.' },
      { en: 'The outsole wears faster than the midsole; a smooth tread on a shoe with cushioning left is the usual giveaway.', es: 'La suela se gasta más rápido que la entresuela; un dibujo liso en una zapatilla con amortiguación es la señal habitual.' },
      { en: 'Pain that moves around the shoe rather than staying in one spot is usually the shoe, not the runner.', es: 'Dolor que se mueve por la zapatilla en vez de quedarse en un punto suele ser la zapatilla, no el corredor.' },
      { en: 'Carry the old pair on a trip; nothing identifies your gait to a physiotherapist like them.', es: 'Lleva el par viejo en un viaje; nada identifica tu pisada ante un fisio como ellos.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-run-shoe-width',
    category: 'gear',
    priority: 54,
    title: { en: 'Toe Box Width', es: 'H Width de la puntera' },
    emoji: '👣',
    applies: { activity: ['run'] },
    covers: ['Clothing>Shoes'],
    tags: ['blister', 'gear'],
    summary: { en: 'Swollen feet after an hour are a sizing problem, not a fitness one.', es: 'Los pies hinchados tras una hora son un problema de talla, no de forma física.' },
    steps: [
      { en: 'Buy for the end of the day, after a run: your feet swell a full size over a long day.', es: 'Compra a última hora del día, después de correr: los pies hinchan una talla en un día largo.' },
      { en: 'A toe box you can wiggle your toes in is right; a pinched one causes toenail and toe blisters.', es: 'Una puntera en la que puedes mover los dedos es la correcta; una apretada causa ampollas en uñas y dedos.' },
      { en: 'Take the shoes back after a long run with your feet in them if the store allows it.', es: 'Devuelve las zapatillas tras una salida larga con los pies dentro, si la tienda lo permite.' },
      { en: 'Thick socks change the fit: the shoe you sized in thin socks is too small in the socks you will hike in.', es: 'Los calcetines gruesos cambian el ajuste: la zapatalla que tallaste con finos te queda pequeña con los de montaña.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-downhill-knee',
    category: 'injury',
    priority: 30,
    title: { en: 'Downhill Knees', es: 'Rodillas bajando' },
    emoji: '🦵',
    applies: { activity: ['hike'] },
    covers: ['Essentials>First Aid', 'Clothing>Shoes'],
    tags: ['sprain', 'trail'],
    summary: { en: 'Downhill loads the knee more than the same climb uphill.', es: 'Bajar carga más la rodilla que la misma subida.' },
    steps: [
      { en: 'Shorten your stride downhill so the knee bends less — small steps, more of them.', es: 'Acorta el paso bajando para que la rodilla doble menos: pasos cortos y más numerosos.' },
      { en: 'A trekking pole takes a quarter of the load off each knee on long descents.', es: 'Un bastón quita alrededor de un cuarto de la carga de cada rodilla en bajadas largas.' },
      { en: 'Stand sideways on the descent to take the load through your hips, not straight.', es: 'Colócate de lado al bajar para cargar la cadera y no la rodilla de frente.' },
      { en: 'Knee pain that makes you limp downhill is a stop, not a pace adjustment.', es: 'Un dolor de rodilla que te hace cojear bajando es una parada, no un ajuste de ritmo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-knee-overuse',
    category: 'injury',
    priority: 51,
    title: { en: 'Hiking Knee Overuse', es: 'Sobreuso de rodilla en montaña' },
    emoji: '🦵',
    applies: { activity: ['hike'] },
    covers: ['Essentials>First Aid'],
    tags: ['sprain'],
    summary: { en: 'The descent is what turns a hard day into a knee injury.', es: 'La bajada es lo que convierte un día duro en una lesión de rodilla.' },
    steps: [
      { en: 'Descend slower than feels necessary. Hurrying is what makes the knee hurt tomorrow.', es: 'Baja más despacio de lo que parece necesario. Correr es lo que hace que la rodilla duela mañana.' },
      { en: 'A rucksack you have to fight on the descent moves the load to your downhill knee.', es: 'Una mochila con la que hay que pelear bajando traslada la carga a la rodilla de descenso.' },
      { en: 'Swelling that lasts into the next morning, or a knee that gives way, is an assessment, not another walk.', es: 'Hinchazón que dura hasta la mañana siguiente, o una rodilla que se va, es una valoración, no otra caminata.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-ankle-balance',
    category: 'injury',
    priority: 47,
    title: { en: 'Ankle Balance Before A Trip', es: 'Equilibrio de tobillo antes del viaje' },
    emoji: '⚖️',
    applies: { activity: ['hike'] },
    covers: ['Essentials>First Aid'],
    tags: ['sprain'],
    summary: { en: 'Ten minutes of single-leg balance is cheaper than the sprain it prevents.', es: 'Diez minutos de equilibrio a una pierna cuestan menos que el esguince que evitan.' },
    steps: [
      { en: 'Single-leg stands, eyes closed, thirty seconds each side, a few times a week.', es: ' equilibios a una pierna, ojos cerrados, treinta segundos por lado, varias veces por semana.' },
      { en: 'Balance on an unstable surface too: a forest floor is nothing like a gym floor.', es: 'Equilibra también sobre superficie inestable: el suelo del bosque no se parece a una sala de gimnasio.' },
      { en: 'The point is the ankle\'s reaction time on uneven ground, not the ability to stand still.', es: 'Lo que importa es el tiempo de reacción del tobillo en terreno irregular, no saber estar quieto.' },
      { en: 'An ankle that has already sprained is 5–10 times more likely to do it again.', es: 'Un tobillo que ya se ha esguincado tiene entre 5 y 10 veces más probabilidades de repetir.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-achilles',
    category: 'injury',
    priority: 46,
    title: { en: 'Achilles Morning Stiffness', es: 'Rigidez matutina del tendón de Aquiles' },
    emoji: '🦶',
    applies: { activity: ['hike', 'run'] },
    covers: ['Essentials>First Aid', 'Clothing>Shoes'],
    tags: ['sprain', 'blister'],
    summary: { en: 'A tendon that is stiff in the morning and fine by noon will not be fine at 4 km.', es: 'Un tendón rígido por la mañana y bien al mediodía no estará bien a los 4 km.' },
    steps: [
      { en: 'Stiffness in the morning that eases as you walk is the classic early sign.', es: 'La rigidez matutina que cede al caminar es la señal temprana clásica.' },
      { en: 'Ease into the first kilometre: the tendon is weakest before it has warmed up.', es: 'Entra suave en el primer kilómetro: el tendón está más débil antes de calentarse.' },
      { en: 'Heel raises and calf stretches before the walk, not after it.', es: 'Elevaciones de talón y estiramientos de gemelo antes de andar, no después.' },
      { en: 'Sudden weakness, a crack, or pain you cannot walk off is a torn tendon — that is an evacuation.', es: 'Debilidad súbita, un chasquido, o dolor del que no puedes salir andando es un tendón roto: eso es evacuación.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-ankle-sprain-remote',
    category: 'emergency',
    priority: 17,
    title: { en: 'Ankle Spun On The Trail', es: 'Tobillo torcido en el sendero' },
    emoji: '🚨',
    applies: { activity: ['hike'] },
    covers: ['Essentials>First Aid', 'Clothing>Shoes'],
    tags: ['sprain', 'bleeding'],
    summary: { en: 'The question is not how much it hurts — it is whether you can bear weight.', es: 'La pregunta no es cuánto duele: es si puedes cargar peso.' },
    steps: [
      { en: 'Stop, sit, and take the weight off it for five minutes before you decide anything.', es: 'Para, siéntate y quita la carga cinco minutos antes de decidir nada.' },
      { en: 'Some weight-bearing and bruising is a sprain you can walk off with a stick.', es: 'Algo de carga y moretón es un esguince que puedes recorrer con un bastón.' },
      { en: 'No weight at all, deformity, or numbness means the ankle is broken, not sprained.', es: 'Sin carga ninguna, deformidad o entumecimiento significa que el tobillo está roto, no esguincado.' },
      { en: 'Tie the shoe tight and use a stick or a strap as a crude splint if you have to move at all.', es: 'Aprieta el cordón y usa un bastón o una correa como férula tosca si tienes que moverte sí o sí.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'An ankle you cannot put weight on is an evacuation decision — SOS when the trail is long or remote.',
        es: 'Un tobillo en el que no puedes cargar peso es una decisión de evacuación: SOS si el sendero es largo o está lejos.'
      }
    }
  },
  {
    id: 'activity-hike-heat-cycle',
    category: 'heat',
    priority: 29,
    title: { en: 'Rest And Shade Cycle', es: 'Ciclo de descanso y sombra' },
    emoji: '🥵',
    applies: { activity: ['hike'], heat: { min: 26 } },
    covers: ['Essentials>Sun Protection'],
    tags: ['sun', 'water', 'hydration'],
    summary: { en: 'Walking in the shade is worth more per minute than walking faster in the sun.', es: 'Caminar en la sombra vale más por minuto que caminar más rápido al sol.' },
    steps: [
      { en: 'Start early: the difference is usually one hour of heat, and an hour of heat is a lot.', es: 'Sal temprano: la diferencia suele ser una hora de calor, y una hora de calor es mucha.' },
      { en: 'Rest in shade every 20–30 minutes in the heat, not only when you feel tired.', es: 'Descansa en la sombra cada 20–30 minutos con calor, no solo cuando te sientes cansado.' },
      { en: 'Stop in the shade for 10 minutes and drink 200 ml before starting again.', es: 'Para en la sombra 10 minutos y bebe 200 ml antes de seguir.' },
      { en: 'Headache plus nausea plus not sweating is the end of the walk, not the end of a stage.', es: 'Dolor de cabeza más náuseas más no sudar es el final del paseo, no el final de una etapa.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-hydration-cadence',
    category: 'hydration',
    priority: 41,
    title: { en: 'A Drink Every 20 Minutes', es: 'Un trago cada 20 minutos' },
    emoji: '💧',
    applies: { activity: ['hike', 'run'] },
    covers: ['Cook & Hydration>Bottle', 'Cook & Hydration>Hydration'],
    tags: ['water', 'hydration', 'bottle'],
    summary: { en: 'Thirst is a signal that arrives when you are already behind.', es: 'La sed es una señal que llega cuando ya vas con retraso.' },
    steps: [
      { en: 'Two to three mouthfuls every 20 minutes, from the first hour, whether thirsty or not.', es: 'Dos o tres tragos cada 20 minutos, desde la primera hora, tengas sed o no.' },
      { en: 'Drink the whole bottle before the next refill point; half a bottle twice is not the same.', es: 'Bebe la botella entera antes del siguiente punto de agua; media botella dos veces no es lo mismo.' },
      { en: 'Over an hour of heat, add electrolytes: plain water alone is not enough.', es: 'Pasada una hora de calor, añade electrolitos: solo agua no basta.' },
      { en: 'Dark urine at the end of the day means you were behind all day, whatever you felt.', es: 'Orina oscura al final del día significa que vas con retraso todo el día, lo que sintieras.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-heat-stroke',
    category: 'emergency',
    priority: 6,
    title: { en: 'Heat Stroke On The Path', es: 'Golpe de calor en el sendero' },
    emoji: '🚨',
    applies: { activity: ['hike'], heat: { min: 30 } },
    covers: ['Essentials>Sun Protection', 'Cook & Hydration>Hydration'],
    tags: ['sun', 'water', 'hydration'],
    summary: { en: 'Confusion in the heat is the point at which the walk is over.', es: 'La confusión con calor es el punto en el que el paseo se acabó.' },
    steps: [
      { en: 'Get into shade and get the pack off; the body has to cool before anything else happens.', es: 'A la sombra y quítate la mochila; el cuerpo tiene que enfriarse antes que nada.' },
      { en: 'Cool with water and cloth on the neck, chest, armpits and groin, and fan them.', es: 'Enfría con agua y paño en cuello, pecho, axilas e ingle, y abanica.' },
      { en: 'If they are confused, stumbling, or stop sweating: SOS now, do not wait to see if it improves.', es: 'Si están confundidos, desorientados o dejan de sudar: SOS ya, no esperes a ver si mejora.' },
      { en: 'Confusion, vomiting or collapse in the heat is a medical emergency, not dehydration.', es: 'Confusión, vómitos o desmayo con calor es una emergencia médica, no deshidratación.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Heat stroke kills in hours. The SOS call is worth more than any shade you can find.',
        es: 'El golpe de calor mata en horas. La llamada SOS vale más que cualquier sombra que encuentres.'
      }
    }
  },
  {
    id: 'activity-hike-layering',
    category: 'cold',
    priority: 38,
    title: { en: 'Layering You Can Adjust', es: 'Capas que puedes ajustar' },
    emoji: '🧥',
    applies: { activity: ['hike'], cold: { max: 10 } },
    covers: ['Clothing>Active Layer', 'Clothing>Static'],
    tags: ['cold', 'gear'],
    summary: { en: 'The temperature on a ridge is not the temperature you dressed for.', es: 'La temperatura en una cresta no es la temperatura para la que te vestiste.' },
    steps: [
      { en: 'Three thin layers beat one jacket: you can only regulate what you can open and close.', es: 'Tres capas finas valen más que una chaqueta: solo regulas lo que puedes abrir y cerrar.' },
      { en: 'Start slightly cold. You will be warm in ten minutes and you cannot get cooler.', es: 'Empieza algo fresco. Estarás caliente en diez minutos y no puedes enfriarte.' },
      { en: 'Carry the layer even on a warm forecast: ridges, wind and shade are colder than the valley.', es: 'Lleva la capa aunque el pronóstico sea cálido: crestas, viento y sombra son más fríos que el valle.' },
      { en: 'Put the layer on BEFORE you are cold — deciding while shivering takes longer than putting it on.', es: 'Ponte la capa ANTES de tener frío: decidir con tiritones tarda más que ponérsela.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-cold-hands',
    category: 'cold',
    priority: 35,
    title: { en: 'Cold Hands And Feet', es: 'Manos y pies fríos' },
    emoji: '🧤',
    applies: { activity: ['hike'], cold: { max: 6 } },
    covers: ['Clothing>Gloves', 'Clothing>Socks'],
    tags: ['cold', 'freeze', 'ice'],
    summary: { en: 'Hands and feet go numb first, and they are the ones that end the trip.', es: 'Manos y pies se duermen primero, y son los que terminan el viaje.' },
    steps: [
      { en: 'Cold hands mean you stop being able to do things with them — put on gloves before that, not after.', es: 'Las manos frías significan dejar de poder hacer cosas: ponte los guantes antes de eso, no después.' },
      { en: 'Cold feet: change socks, add a layer over them, and check nothing is pressing them.', es: 'Pies fríos: cámbiate de calcetines, añade una capa encima y comprueba que nada los prensa.' },
      { en: 'Numb white skin that does not recover quickly is a frostbite warning, not bad circulation.', es: 'Piel blanca y dormida que no se recupera rápido es aviso de congelación, no mala circulación.' },
      { en: 'Keep socks dry; a wet sock in cold weather is worse than no sock at all.', es: 'Mantén los calcetines secos; un calcetín mojado con frío es peor que ninguno.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-hypothermia-wet',
    category: 'emergency',
    priority: 8,
    title: { en: 'Wet And Cold Together', es: 'Mojado y frío a la vez' },
    emoji: '🚨',
    applies: { activity: ['hike'], cold: { max: 8 }, rain: true },
    covers: ['Clothing>Shell', 'Sleep>Bag'],
    tags: ['cold', 'hypothermia', 'wet', 'rain'],
    summary: { en: 'Wet clothing plus a cold wind is the combination that ends trips.', es: 'Ropa mojada más viento frío es la combinación que termina los viajes.' },
    steps: [
      { en: 'Get out of the wind, out of the wet clothes, and into something dry immediately.', es: 'Sal del viento, quítate la ropa mojada y ponte algo seco de inmediato.' },
      { en: 'Shivering is good news: it means the body is still working. Shivering that stops is the emergency.', es: 'Tiritonar es buena señal: significa que el cuerpo aún funciona. Que dejen de titritar es la emergencia.' },
      { en: 'Change the whole layer system, not the top: the base layer is where the heat escapes.', es: 'Cambia todo el sistema de capas, no solo la superior: la base es por donde escapa el calor.' },
      { en: 'Anyone confused, stumbling, or unusually chatty is in serious trouble — SOS.', es: 'Alguien confuso, tambaleándose o demasiado parlanchín está en problemas serios: SOS.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Shivering that stops, or confusion in wet and cold, is hypothermia — call SOS immediately.',
        es: 'Que dejen de titritar, o la confusión con frío y mojado, es hipotermia: llama al SOS de inmediato.'
      }
    }
  },
  {
    id: 'activity-run-runners-knee',
    category: 'injury',
    priority: 43,
    title: { en: 'Runner\'s Knee', es: 'Rodilla del corredor' },
    emoji: '🏃',
    applies: { activity: ['run'] },
    covers: ['Essentials>First Aid'],
    tags: ['sprain'],
    summary: { en: 'Pain around or under the kneecap that worsens downhill.', es: 'Dolor alrededor o debajo de la rótula que empeora bajando.' },
    steps: [
      { en: 'Downhill running is the classic trigger: the knee takes the load the quads used to.', es: 'Correr cuesta abajo es el detonante clásico: la rodilla carga lo que los cuádricepsaban.' },
      { en: 'Strengthening the quads and hips takes the load off the knee; stretching alone does not.', es: 'Fortalecer cuádriceps y cadera quita carga a la rodilla; estirar solo no.' },
      { en: 'Run on flatter ground until the pain is gone, and build the downhill back in gradually.', es: 'Corre por terreno más llano hasta que el dolor desaparezca, y vuelve a bajar a poco a poco.' },
      { en: 'Pain at night, at rest, or with swelling is a doctor, not a training plan.', es: 'Dolor nocturno, en reposo, o con hinchazón es médico, no un plan de entrenamiento.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-run-it-band',
    category: 'injury',
    priority: 45,
    title: { en: 'IT Band Pain', es: 'Dolor de la banda iliotibial' },
    emoji: '🏃',
    applies: { activity: ['run'] },
    covers: ['Essentials>First Aid'],
    tags: ['sprain'],
    summary: { en: 'Pain on the outside of the knee that starts at mile five and stays.', es: 'Dolor en la parte externa de la rodilla que empieza en el kilómetro cinco y se queda.' },
    steps: [
      { en: 'The ache on the outer knee that appears after a few kilometres is the signature.', es: 'El dolor en la rodilla externa que aparece a los pocos kilómetros es la firma.' },
      { en: 'Foam roll the glutes and IT band, and strengthen the hip abductors — the cause is rarely the knee.', es: 'Rodilla con foam roller en glúteos y banda, y fortalece los aductores: la causa rara vez es la rodilla.' },
      { en: 'Drop your weekly volume before you drop everything; sudden rest does not fix it either.', es: 'Baja tu volumen semanal antes que todo; parar de golpe tampoco lo arregla.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-run-shin-splints',
    category: 'injury',
    priority: 44,
    title: { en: 'Shin Splints', es: 'Fractura por estrés de la tibia' },
    emoji: '🦵',
    applies: { activity: ['run'] },
    covers: ['Essentials>First Aid', 'Clothing>Shoes'],
    tags: ['sprain', 'blister'],
    summary: { en: 'A dull ache in the shin bone that spreads along it.', es: 'Un dolor sordo en el hueso de la espinilla que se extiende a lo largo.' },
    steps: [
      { en: 'Tenderness along the bone with exercise that comes back worse each time.', es: 'Sensibilidad a lo largo del hueso con el ejercicio, que vuelve peor cada vez.' },
      { en: 'It is a load problem: reduce distance and intensity before it becomes a stress fracture.', es: 'Es un problema de carga: reduce distancia e intensidad antes de que sea una fractura.' },
      { en: 'Pain at rest or at night, or a point that hurts when you press it, is a fracture until proven otherwise.', es: 'Dolor en reposo o nocturno, o un punto que duele al presionarlo, es fractura hasta que se demuestre lo contrario.' },
      { en: 'Hard surfaces and worn shoes are the usual combination behind it.', es: 'Superficies duras y zapatillas gastadas son la combinación habitual detrás.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-run-form-cadence',
    category: 'general',
    priority: 58,
    title: { en: 'Form Before Speed', es: 'La técnica antes que la velocidad' },
    emoji: '🏃',
    applies: { activity: ['run'] },
    covers: ['Essentials>First Aid'],
    tags: ['gear'],
    summary: { en: 'Most running injuries are a form problem that a pace problem made worse.', es: 'La mayoría de las lesiones de carrera son un problema de técnica que uno de ritmo empeoró.' },
    steps: [
      { en: 'Cadence around 170–180 steps per minute is the range where most injuries stop.', es: 'Una cadencia de 170–180 pasos por minuto es el rango en el que paran muchas lesiones.' },
      { en: 'Overstriding — landing ahead of the body — is the single biggest avoidable injury cause.', es: 'Alargar el paso por delante del cuerpo es la causa evitable más grande de lesiones.' },
      { en: 'Land under the hips, quiet, and let the cadence do the work instead of the stride.', es: 'Aterriza bajo la cadera, silencioso, y deja que la cadencia haga el trabajo en vez del zancaje.' },
      { en: 'When pain starts, change form first: a slower, shorter-stride run often keeps you running.', es: 'Cuando empieza el dolor, cambia la técnica primero: correr más lento y corto suele dejarte corriendo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-run-heat-pace',
    category: 'heat',
    priority: 33,
    title: { en: 'Pacing In The Heat', es: 'Ritmo con calor' },
    emoji: '🥵',
    applies: { activity: ['run'], heat: { min: 25 } },
    covers: ['Cook & Hydration>Hydration', 'Essentials>Sun Protection'],
    tags: ['sun', 'water', 'hydration'],
    summary: { en: 'Run 10 °C cooler and you will run further, not just slower.', es: 'Corre 10 °C más fresco y harás más distancia, no solo más despacio.' },
    steps: [
      { en: 'Run at dawn or dusk; the sun adds several degrees to what the forecast says.', es: 'Corre al amanecer o al atardecer; el sol suma varios grados a lo que dice el pronóstico.' },
      { en: 'Expect your pace to drop 10–20% in the heat — that is not a bad day, it is physics.', es: 'Cuenta con bajar el ritmo un 10–20% con calor: no es un mal día, es física.' },
      { en: 'Hat plus light shirt, and a drink every 15 minutes even on a short run.', es: 'Gorra más camiseta ligera, y un trago cada 15 minutos incluso en una tirada corta.' },
      { en: 'Cooling your neck and wrists while running genuinely lowers your core temperature.', es: 'Enfriar cuello y muñecas mientras corres baja de verdad la temperatura central.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-run-heat-stroke',
    category: 'emergency',
    priority: 6,
    title: { en: 'Heat Stroke While Running', es: 'Golpe de calor corriendo' },
    emoji: '🚨',
    applies: { activity: ['run'], heat: { min: 28 } },
    covers: ['Essentials>Sun Protection', 'Cook & Hydration>Hydration'],
    tags: ['sun', 'water', 'hydration'],
    summary: { en: 'A runner who stops making sense needs help, not a word of encouragement.', es: 'Un corredor que deja de tener sentido necesita ayuda, no una palabra de ánimo.' },
    steps: [
      { en: 'Confusion, slurred speech or stumbling: stop running and get them into shade.', es: 'Confusión, habla arrastrada o tropiezo: deja de correr y llévalo a la sombra.' },
      { en: 'Cool aggressively: cold water on the head and neck, ice or cold packs in the armpits and groin.', es: 'Enfría sin dudarlo: agua fría en la cabeza y el cuello, hielo o compresas frías en axilas e ingle.' },
      { en: 'Do not give anything by mouth if they are confused, and do not leave them alone.', es: 'No des nada por boca si están confundidos, y no los dejes solos.' },
      { en: 'Confusion with a hot body is heat stroke: call SOS and keep cooling while you wait.', es: 'Confusión con cuerpo caliente es golpe de calor: llama SOS y sigue enfriando mientras esperas.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Heat stroke with confusion is life-threatening — SOS now, and keep cooling them.',
        es: 'El golpe de calor con confusión amenaza la vida: SOS ahora, y sigue enfriando.'
      }
    }
  },
  {
    id: 'activity-walk-blister-prevention',
    category: 'injury',
    priority: 56,
    title: { en: 'Blisters Before A Walk', es: 'Ampollas antes de caminar' },
    emoji: '👣',
    applies: { activity: ['walk'] },
    covers: ['Clothing>Socks', 'Clothing>Shoes'],
    tags: ['blister', 'cut'],
    summary: { en: 'A day walk is exactly how a blister starts.', es: 'Una caminata de un día es justo como empieza una ampolla.' },
    steps: [
      { en: 'Shoes you have already walked in; new ones on a long walk is the classic pairing.', es: 'Zapatos en los que ya hayas caminado; nuevos en una caminata larga es la combinación clásica.' },
      { en: 'Stop at the first hot spot. A blister taken care of in ten minutes costs nothing.', es: 'Para en el primer punto caliente. Una ampolla atendida en diez minutos no cuesta nada.' },
      { en: 'It is the long walk that produces blisters, not the steep one: pace matters more than gradient.', es: 'La caminata larga produce las ampollas, no la empinada: el ritmo importa más que la pendiente.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-walk-arch-support',
    category: 'gear',
    priority: 60,
    title: { en: 'Foot Roll On A Long Walk', es: 'El pie en una caminata larga' },
    emoji: '👣',
    applies: { activity: ['walk', 'hike'] },
    covers: ['Clothing>Shoes'],
    tags: ['blister', 'gear'],
    summary: { en: 'A flat insole can be the difference between a comfortable day and a painful one.', es: 'Una plantilla fina puede ser la diferencia entre un día cómodo y uno doloroso.' },
    steps: [
      { en: 'A removable arch insole costs little and is the first thing to try with sore feet.', es: 'Una plantilla de arco extraíble cuesta poco y es lo primero que probar con pies doloridos.' },
      { en: 'Rotate two pairs of insoles so one is always dry and recovered.', es: 'Alterna dos pares de plantillas para que uno esté siempre seco y recuperado.' },
      { en: 'Loose shoes on a descent cause toenail damage; tighten them or lace them differently.', es: 'Zapatos sueltos bajando causan daño en las uñas: apriétalos o átalos de otra forma.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-walk-joint-impact',
    category: 'injury',
    priority: 57,
    title: { en: 'Pacing For Your Joints', es: 'Ritmo para tus articulaciones' },
    emoji: '🦴',
    applies: { activity: ['walk'] },
    covers: ['Essentials>First Aid'],
    tags: ['sprain'],
    summary: { en: 'A walk you can hold for five hours beats a fast one you cannot finish.', es: 'Una caminata que puedes mantener cinco horas vale más que una rápida que no acabas.' },
    steps: [
      { en: 'Walking feels weightless, which is why joint pain creeps up over days instead of hours.', es: 'Caminar parece sin peso, por eso el dolor articular sube en días en vez de en horas.' },
      { en: 'Shorten your stride and keep your feet light; long heavy strides load the hip and knee.', es: 'Acorta el zancaje y pisa ligero: los pasos largos y pesados cargan cadera y rodilla.' },
      { en: 'On long flat days, walk slower than you think you need to; the last hour is the one that hurts.', es: 'En días largos y llanos, camina más despacio de lo que crees necesario; la última hora es la que duele.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-scree',
    category: 'general',
    priority: 42,
    title: { en: 'Loose Rock Underfoot', es: 'Roca suelta bajo los pies' },
    emoji: '🪨',
    applies: { activity: ['hike'] },
    covers: ['Essentials>Navigation', 'Clothing>Shoes'],
    tags: ['trail', 'map', 'gear'],
    summary: { en: 'Scree is the one terrain where going back is often faster than going on.', es: 'La pedrera es el único terreno donde volver atrás suele ser más rápido que seguir.' },
    steps: [
      { en: 'Turn sideways and go up rather than straight up; it gives the legs a normal angle to work with.', es: 'Gira de lado y sube en lugar de recto: da a las piernas un ángulo normal de trabajo.' },
      { en: 'Short steps, weight low, weight on the downhill foot — kicking a stone loose brings the whole slope down.', es: 'Pasos cortos, peso bajo y sobre el pie de bajada: soltar una piedra baja la ladera entera.' },
      { en: 'Cross a slope sideways rather than straight up it; the line of least effort is the safe one.', es: 'Cruza la ladera de lado en vez de recto: la línea de menor esfuerzo es la segura.' },
      { en: 'Wet scree is a different surface entirely: treat it as ice, not rock.', es: 'La pedrera mojada es otra superficie: trátala como hielo, no como roca.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-loose-rock',
    category: 'general',
    priority: 41,
    title: { en: 'Loose Rock On A Descent', es: 'Roca suelta en la bajada' },
    emoji: '🪨',
    applies: { activity: ['hike'] },
    covers: ['Essentials>Navigation'],
    tags: ['trail', 'map'],
    summary: { en: 'The descent is where loose rock is most dangerous, because it moves under you.', es: 'La bajada es donde la roca suelta más da peligro, porque se mueve bajo tus pies.' },
    steps: [
      { en: 'On loose ground descend with a pole, testing each step before you trust it.', es: 'En terreno suelto baja con bastón, probando cada paso antes de confiar en él.' },
      { en: 'Descend on the firm edge of the trail rather than the loose middle.', es: 'Baja por el borde firme del sendero, no por el centro suelto.' },
      { en: 'If a stone goes, get out of the line below it — the stone travels further than you think.', es: 'Si cae una piedra, sal de la línea de abajo: viaja más lejos de lo que crees.' },
      { en: 'Turn around if the descent looks worse than the ascent did; nobody has ever regretted going back.', es: 'Da la vuelta si la bajada parece peor que la subida; nadie ha lamentado nunca volver atrás.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-stream-crossing',
    category: 'navigation',
    priority: 23,
    title: { en: 'Crossing A Stream', es: 'Cruzar un arroyo' },
    emoji: '🌊',
    applies: { activity: ['hike'] },
    covers: ['Essentials>Navigation', 'Clothing>Shoes'],
    tags: ['stream', 'river', 'wet', 'rain'],
    summary: { en: 'Water under a step is what turns a crossing into a rescue.', es: 'El agua bajo un paso es lo que convierte un cruce en un rescate.' },
    steps: [
      { en: 'Unbuckle the hip belt and take the pack off before you enter the water.', es: 'Abre la hebilla de la cadera y quítate la mochila antes de entrar en el agua.' },
      { en: 'Cross where it is widest and shallowest, and face upstream — a step is a lever.', es: 'Cruza donde sea más ancho y poco profundo, y mira aguas arriba: un peldaño es una palanca.' },
      { en: 'Use the poles as extra legs and step on rocks, never on loose gravel.', es: 'Usa los bastones como patas extra y pisa sobre rocas, nunca sobre grava suelta.' },
      { en: 'High water is not a crossing. Turn back, or wait — it is the cheapest decision on the whole trail.', es: 'Caudal alto no es un cruce. Da la vuelta o espera: es la decisión más barata de todo el sendero.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-cold-water',
    category: 'cold',
    priority: 20,
    title: { en: 'Cold Water Crossing', es: 'Cruzar agua fría' },
    emoji: '🥶',
    applies: { activity: ['hike'], cold: { max: 10 } },
    covers: ['Clothing>Shell', 'Clothing>Static'],
    tags: ['cold', 'stream', 'river', 'hypothermia'],
    summary: { en: 'Water is colder than the air, and the shock of it is what injures people.', es: 'El agua está más fría que el aire, y el shock es lo que hiere a la gente.' },
    steps: [
      { en: 'There is no "quick" crossing: the cold shock response happens whatever you decide.', es: 'No existe un cruce "rápido": la respuesta de shock ocurre decidas lo que decidas.' },
      { en: 'Cross with your walking poles planted before each step, and never jump in.', es: 'Cruza con los bastones clavados antes de cada paso, y nunca saltes al agua.' },
      { en: 'Get dry and change into warm layers the moment you are out; do not sit down first.', es: 'Sécate y cámbiate de ropa cálida en cuanto salgas; no te sientes antes.' },
      { en: 'Gasp or uncontrolled breathing in cold water is a response, not a decision — steady yourself and move.', es: 'Un jadeo o respiración incontrolada en agua fría es una respuesta, no una decisión: estabilízate y muévete.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-swept-away',
    category: 'emergency',
    priority: 4,
    title: { en: 'Swept Away In A Crossing', es: 'Arrastrado en un cruce' },
    emoji: '🚨',
    applies: { activity: ['hike'], rain: true },
    covers: ['Essentials>Mobile', 'Clothing>Shell'],
    tags: ['stream', 'river', 'wet', 'gps'],
    summary: { en: 'Foot entrapment in moving water is how capable swimmers die.', es: 'Un pie atrapado en agua corriente es como mueren nadadores expertos.' },
    steps: [
      { en: 'Do not stand — a foot wedged between rocks cannot be pulled free by a swimmer.', es: 'No te pongas de pie: un pie encajado entre rocas no lo puede sacar un nadador.' },
      { en: 'Float on your back with your feet downstream, and go feet first: feet break less than a head.', es: 'Flota boca arriba con los pies aguas abajo y ve pies primero: los pies rompen menos que una cabeza.' },
      { en: 'Angle towards the bank you are already closer to; going straight across is how people get trapped.', es: 'Orienta hacia la orilla más cercana; cruzar en línea recta es como se atrapa la gente.' },
      { en: 'Once out of the current, lie down and warm up — hypothermia after the swim is the second danger.', es: 'Salida de la corriente, túmbate y caliéntate: la hipotermia tras el baño es el segundo peligro.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Anyone swept into moving water needs SOS, even if they got out — the cold and the impact are the risks.',
        es: 'Alguien arrastrado por agua corriente necesita SOS aunque haya salido: el frío y el impacto son el riesgo.'
      }
    }
  },
  {
    id: 'activity-hike-altitude-headache',
    category: 'emergency',
    priority: 14,
    title: { en: 'Altitude Headache', es: 'Dolor de cabeza por altura' },
    emoji: '⛰️',
    applies: { activity: ['hike'], days: { min: 2 } },
    covers: ['Essentials>First Aid', 'Cook & Hydration>Hydration'],
    tags: ['gear', 'water', 'hydration'],
    summary: { en: 'A headache above 2500 m that worse at night is the body saying go down.', es: 'Un dolor de cabeza sobre 2500 m que empeora de noche dice que bajes.' },
    steps: [
      { en: 'Headache plus nausea, poor appetite and disturbed sleep is the pattern, not one symptom.', es: 'Dolor de cabeza más náuseas, poco apetito y sueño alterado es el patrón, no un síntoma suelto.' },
      { en: 'Stop gaining height. Do not go up to sleep it off — that is how it becomes severe.', es: 'Deja de ganar altura. No subas para dormirlo: así se vuelve grave.' },
      { en: 'Descending is the only reliable treatment; hours lower, not a day of waiting.', es: 'Bajar es el único tratamiento fiable; horas más abajo, no un día esperando.' },
      { en: 'Do not take a sleeping tablet or alcohol with altitude symptoms: both mask the brain signs.', es: 'No tomes SOMNÍFERO ni alcohol con síntomas de altura: ambos tapan los signos cerebrales.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-acclimatization',
    category: 'general',
    priority: 39,
    title: { en: 'Acclimatising Properly', es: 'Aclimatarse bien' },
    emoji: '🏔️',
    applies: { activity: ['hike'], days: { min: 3 } },
    covers: ['Cook & Hydration>Bottle'],
    tags: ['water', 'hydration'],
    summary: { en: 'The best altitude preparation is sleeping high and walking low.', es: 'La mejor preparación para la altura es dormir alto y andar bajo.' },
    steps: [
      { en: 'Above 3000 m, gain no more than 300–500 m of sleeping altitude per day.', es: 'Por encima de 3000 m, no ganes más de 300–500 m de altitud de sueño al día.' },
      { en: 'A rest day at the same altitude buys more than a slow day that keeps climbing.', es: 'Un día de descanso a la misma altura vale más que un día lento que sigue subiendo.' },
      { en: 'Drink more than usual: the body loses more water up high than the thirst tells you.', es: 'Bebe más de lo normal: en altura pierdes más agua de lo que indica la sed.' },
      { en: 'The first night is usually the worst; if you are fine at night, the day goes better.', es: 'La primera noche suele ser la peor; si la noche va bien, el día va mejor.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-altitude-sickness',
    category: 'emergency',
    priority: 5,
    title: { en: 'Severe Altitude Sickness', es: 'Mal de altura severo' },
    emoji: '🚨',
    applies: { activity: ['hike'], days: { min: 3 } },
    covers: ['Essentials>Mobile', 'Essentials>First Aid'],
    tags: ['water', 'hydration', 'gear'],
    summary: { en: 'Ataxia is the word that turns altitude into an emergency.', es: 'La ataxia es la palabra que convierte la altura en una emergencia.' },
    steps: [
      { en: 'Stumbling, slurred speech or confusion at altitude means acute mountain sickness with brain involvement.', es: 'Tambaleo, habla arrastrada o confusión en altura significa mal de altura con afectación cerebral.' },
      { en: 'Descend immediately, at night if you can; do not wait for morning to be sure.', es: 'Baja de inmediato, de noche si puedes; no esperes a mañana para confirmarlo.' },
      { en: 'Never leave the person alone and never assume they can walk down unassisted.', es: 'No dejes nunca a la persona sola y no asumas que puede bajar andando sin ayuda.' },
      { en: 'Oxygen helps if you have it; descent is the treatment that always works.', es: 'El oxígeno ayuda si lo tienes; el descenso es el tratamiento que siempre funciona.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Confusion or staggering at altitude is a medical emergency — SOS and descend tonight.',
        es: 'Confusión o tambaleo en altura es una emergencia médica: SOS y baja esta noche.'
      }
    }
  },
  {
    id: 'activity-hike-tick-check',
    category: 'animal',
    priority: 36,
    title: { en: 'Tick Check, Every Evening', es: 'Revisión de garrapatas, cada tarde' },
    emoji: '🌿',
    applies: { activity: ['hike', 'walk'] },
    covers: ['Essentials>Repair'],
    tags: ['wildlife', 'gear'],
    summary: { en: 'Ticks are found by looking, never by feeling.', es: 'Las garrapatas se encuentran mirando, nunca sintiendo.' },
    steps: [
      { en: 'Check behind the ears, at the hairline, in the waistband and behind the knees — where they are found most.', es: 'Revisa detrás de las orejas, en la línea del pelo, en la cintura y detrás de las rodillas: donde más se encuentran.' },
      { en: 'Check the dog too; ticks on dogs come off in the tent and go for whoever is nearest.', es: 'Revisa también al perro; las garrapatas del perro se van a la tienda y van a por quien esté más cerca.' },
      { en: 'Remove one with fine tweezers, gripping close to the skin and pulling steadily upward.', es: 'Quítala con pinzas finas, agarrando junto a la piel y tirando firme hacia arriba.' },
      { en: 'Do not twist, and do not burn or smother it: those are what make it regurgitate into you.', es: 'No la gires, no la quemes ni la sofoques: eso es lo que la hace regurgitar dentro de ti.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-insect-repellent',
    category: 'animal',
    priority: 40,
    title: { en: 'Insects Without Thinking About It', es: 'Insectos sin pensar' },
    emoji: '🦟',
    applies: { activity: ['hike', 'walk'] },
    covers: ['Clothing>Accessories'],
    tags: ['wildlife', 'sleep', 'gear'],
    summary: { en: 'Repellent applied at the right moment beats any insect you meet.', es: 'El repelente aplicado en el momento justo vale más que cualquier insecto que encuentres.' },
    steps: [
      { en: 'Apply to exposed skin before you walk, not when the first bite arrives.', es: 'Aplícalo en la piel expuesta antes de salir, no cuando llega la primera picada.' },
      { en: 'Ticks and mosquitoes are the reason for long sleeves at dawn and dusk, not the cold.', es: 'Garrapatas y mosquitos son la razón de las mangas largas al amanecer y al atardecer, no el frío.' },
      { en: 'Treat clothing and gear as well as skin: the tick that finds your trousers is still on you later.', es: 'Trata la ropa y el equipo además de la piel: la garrapata que encuentra tu pantalón sigue contigo después.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-tick-illness',
    category: 'emergency',
    priority: 19,
    title: { en: 'Tick-Borne Illness Signs', es: 'Signos de enfermedad por garrapata' },
    emoji: '🚨',
    applies: { activity: ['hike', 'walk'] },
    covers: ['Essentials>First Aid', 'Essentials>Mobile'],
    tags: ['wildlife', 'bite'],
    summary: { en: 'Fever with a headache days after a bite is the pattern to act on.', es: 'Fiebre con dolor de cabeza días después de una picadura es el patrón que hay que atender.' },
    steps: [
      { en: 'Fever, headache and muscle aches in the days or weeks after a tick bite matter, even after you removed it.', es: 'Fiebre, dolor de cabeza y dolores musculares días o semanas después de una garrapata importan, aunque la quitaras.' },
      { en: 'Keep the tick in a bag or photo it: the species and the time help identify what to expect.', es: 'Guarda la garrapata en una bolsa o hazle foto: la especie y la hora ayudan a saber qué esperar.' },
      { en: 'A rash that spreads, or a fever that does not settle in a day, needs medical care.', es: 'Un exantema que se extiende, o una fiebre que no baja en un día, necesita atención médica.' },
      { en: 'Tell the doctor about the bite: without that, tick illness is very easy to miss.', es: 'Cuéntale al médico lo de la picadura: sin eso, la enfermedad por garrapata pasa muy desapercibida.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Fever with a headache after a tick bite needs a doctor today — use SOS if you are remote.',
        es: 'Fiebre con dolor de cabeza tras una garrapata necesita médico hoy: usa SOS si estás lejos.'
      }
    }
  },
  {
    id: 'activity-run-fall',
    category: 'injury',
    priority: 25,
    title: { en: 'A Fall While Running', es: 'Una caída corriendo' },
    emoji: '🏃',
    applies: { activity: ['run', 'hike'] },
    covers: ['Essentials>First Aid', 'Clothing>Bottoms'],
    tags: ['cut', 'bleeding'],
    summary: { en: 'Running falls open skin because there is nothing between you and the ground.', es: 'Las caídas corriendo abren piel porque no hay nada entre tú y el suelo.' },
    steps: [
      { en: 'Clean and cover the graze straight away; grit in an open wound is the infection route.', es: 'Limpia y tapa el rozón de inmediato; la tierra en una herida abierta es la vía de infección.' },
      { en: 'Check for gravel in the knee: grit that has gone in needs to be taken out, not covered.', es: 'Revisa si hay gravilla en la rodilla: la que se ha metido hay que sacarla, no taparla.' },
      { en: 'After a fall, stop running for the day. A second fall on a tired leg is the one that hurts.', es: 'Tras una caída, deja de correr el día. Una segunda caída con la pierna cansada es la que duele.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-run-fall-head',
    category: 'emergency',
    priority: 3,
    title: { en: 'Head Impact On A Fall', es: 'Golpe en la cabeza al caer' },
    emoji: '🚨',
    applies: { activity: ['run'] },
    covers: ['Essentials>First Aid', 'Essentials>Mobile'],
    tags: ['cut', 'bleeding'],
    summary: { en: 'Running head strikes are common and the headache afterwards is not reassuring.', es: 'Los golpes en la cabeza al correr son comunes y el dolor posterior no tranquiliza.' },
    steps: [
      { en: 'Do not get up immediately: lie still for a minute and let the adrenaline settle.', es: 'No te levantes de inmediato: tumbarte un minuto y deja que la adrenalina baje.' },
      { en: 'Confusion, amnesia, vomiting or a headache that builds: SOS, and do not let them run again.', es: 'Confusión, amnesia, vómitos o un dolor que va a más: SOS, y que no vuelvan a correr.' },
      { en: 'Do not leave them alone for the first hour, whatever they say.', es: 'No los dejes solos la primera hora, digan lo que digan.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A head strike with confusion, vomiting or amnesia is an SOS call.',
        es: 'Un golpe en la cabeza con confusión, vómitos o amnesia es una llamada SOS.'
      }
    }
  },
  {
    id: 'activity-walk-stranded',
    category: 'emergency',
    priority: 22,
    title: { en: 'Walking Injury, Far From The Trailhead', es: 'Lesión caminando, lejos del aparcamiento' },
    emoji: '🚨',
    applies: { activity: ['walk', 'hike'] },
    covers: ['Essentials>Mobile'],
    tags: ['gps', 'lost'],
    summary: { en: 'A walking injury is often far from a road, which makes it harder, not easier.', es: 'Una lesión caminando suele estar lejos de una carretera, lo que la hace más difícil, no más fácil.' },
    steps: [
      { en: 'Send your location before you do anything else, while the phone still has charge.', es: 'Envía tu ubicación antes de hacer nada más, mientras el móvil aún tenga batería.' },
      { en: 'Make yourself findable: stay on the path, put something bright on, and do not walk off to "find help".', es: 'Hazte localizable: quédate en el camino, ponte algo brillante y no te alejes a "buscar ayuda".' },
      { en: 'A walking pace injury often still allows a slow walk out — but only if the pain is not worsening.', es: 'Una lesión de ritmo al caminar suele permitir salir andando despacio, pero solo si el dolor no empeora.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'An injured walker away from a road is a pickup, not a challenge — SOS is the right call.',
        es: 'Un caminante herido lejos de una carretera es un transporte, no un reto: lo correcto es el SOS.'
      }
    }
  },
  {
    id: 'activity-walk-weather-turn',
    category: 'emergency',
    priority: 18,
    title: { en: 'When The Weather Turns', es: 'Cuando el tiempo cambia' },
    emoji: '⛈️',
    applies: { activity: ['walk', 'hike'], storm: true },
    covers: ['Shelter>Tarp', 'Clothing>Shell'],
    tags: ['rain', 'shelter', 'wet'],
    summary: { en: 'Being wet and cold for two hours is how a walk becomes an emergency.', es: 'Estar mojado y frío dos horas es como un paseo se convierte en emergencia.' },
    steps: [
      { en: 'Turn round before you are wet, not after: the walk back is much harder in rain.', es: 'Da la vuelta antes de mojarte, no después: la vuelta es mucho más difícil con lluvia.' },
      { en: 'Put on the waterproof layer now, while you are moving and dry underneath.', es: 'Ponte la capa impermeable ahora, mientras te mueves y estás seco por dentro.' },
      { en: 'Shelter is not the objective any more: get out of the wind, dry, and keep warm.', es: 'El refugio ya no es el objetivo: sal del viento, sécate y mantén el calor.' },
      { en: 'Weather turning fast with no shelter nearby is a SOS situation, not a tough afternoon.', es: 'El tiempo que cambia rápido sin refugio cerca es una situación SOS, no una tarde difícil.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Cold, wet and exposed with no shelter is when SOS exists — call before you are too cold to use the phone.',
        es: 'Frío, mojado y expuesto sin refugio es cuando existe el SOS: llama antes de tener demasiado frío para usar el móvil.'
      }
    }
  },
  {
    id: 'activity-walk-unable-continue',
    category: 'emergency',
    priority: 7,
    title: { en: 'You Cannot Continue Walking', es: 'No puedes seguir caminando' },
    emoji: '🚨',
    applies: { activity: ['walk', 'hike'] },
    covers: ['Essentials>Mobile', 'Essentials>First Aid'],
    tags: ['gps', 'sprain'],
    summary: { en: 'The moment you cannot walk on, the plan changes — do not wait to be sure.', es: 'En el momento en que no puedes seguir, el plan cambia: no esperes a estar seguro.' },
    steps: [
      { en: 'Stop where you are and assess: injury, exhaustion, or equipment failure each need a different answer.', es: 'Para donde estés y evalúa: lesión, agotamiento o avería de equipo necesitan respuestas distintas.' },
      { en: 'Send your location and a description of what happened; "hurt, cannot walk" is enough.', es: 'Envía tu ubicación y una descripción de lo ocurrido: "herido, no puedo andar" basta.' },
      { en: 'Stay warm and dry where you are. Walking on a broken foot is how one injury becomes two.', es: 'Mantente cálido y seco donde estás. Andar con el pie roto es como una lesión se convierte en dos.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'If you cannot walk on, SOS is the correct call — do not wait to see whether it improves.',
        es: 'Si no puedes seguir andando, lo correcto es el SOS: no esperes a ver si mejora.'
      }
    }
  },
  {
    id: 'activity-hike-dog-paw-trail',
    category: 'animal',
    priority: 37,
    title: { en: 'Dog Paws On The Trail', es: 'Patas del perro en el sendero' },
    emoji: '🐕',
    applies: { dogComing: true, activity: ['hike', 'walk'] },
    covers: ['Companion>Dog Gear'],
    tags: ['dog', 'cut'],
    summary: { en: 'Check the paws at the end of every day, not when the dog limps.', es: 'Revisa las patas al final de cada día, no cuando el perro cojea.' },
    steps: [
      { en: 'Check between the pads for grit and thorns, which is where a limp usually comes from.', es: 'Revisa entre los dedos si hay tierra y espinas: de ahí suele venir la cojera.' },
      { en: 'On long or rocky days, booties prevent the injuries you would otherwise treat all night.', es: 'En días largos o rocosos, las botines evitan las lesiones que si no tendrías que tratar toda la noche.' },
      { en: 'Cracked pads bleed on the next walk; cover them with a balm before bed.', es: 'Las almohadillas agrietadas sangran al día siguiente; cúbrelas con un bálsamo antes de dormir.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-dog-leash-trail',
    category: 'animal',
    priority: 43,
    title: { en: 'The Dog On A Narrow Trail', es: 'El perro en un sendero estrecho' },
    emoji: '🐕',
    applies: { dogComing: true, activity: ['hike', 'walk'] },
    covers: ['Companion>Dog Gear'],
    tags: ['dog', 'trail'],
    summary: { en: 'A leash on a narrow trail is a rope around your neck and someone else\'s.', es: 'Una correa en un sendero estrecho es una cuerda alrededor de tu cuello y del de otro.' },
    steps: [
      { en: 'Unclip the leash for the technical sections where a snag can throw both of you off.', es: 'Suéltala en los tramos técnicos donde un enganche puede tirar a los dos.' },
      { en: 'Keep the dog behind you on descents and away from the edge on narrow ground.', es: 'Mantenlo detrás al bajar y lejos del borde en terreno estrecho.' },
      { en: 'Let the dog drink, but check the water first — slow water near livestock is not always safe.', es: 'Deja beber al perro, pero revisa el agua: el agua stagnante cerca del ganado no siempre es segura.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-hike-dog-injury-trail',
    category: 'emergency',
    priority: 21,
    title: { en: 'The Dog Is Hurt On The Trail', es: 'El perro se hiere en el sendero' },
    emoji: '🚨',
    applies: { dogComing: true, activity: ['hike', 'walk'] },
    covers: ['Companion>Dog Gear', 'Essentials>First Aid'],
    tags: ['dog', 'sprain', 'bite'],
    summary: { en: 'A dog that will not put a foot down is a carry, and a carry changes your pace.', es: 'Un perro que no apoya el pie hay que cargarlo, y cargarlo cambia tu ritmo.' },
    steps: [
      { en: 'Check the paw for a thorn or a torn nail before you assume the worst.', es: 'Revisa la pata si tiene una espina o una uña rota antes de asumir lo peor.' },
      { en: 'If you cannot carry the dog and walk safely, you carry the dog: their injury outranks your pace.', es: 'Si no puedes cargar al perro y caminar con seguridad, cargas al perro: su lesión va por delante de tu ritmo.' },
      { en: 'A limping dog on a long trail to the road is a vet appointment — do not push to the summit.', es: 'Un perro cojeando en un sendero largo hasta la carretera es una cita con el veterinario: no sigas hasta la cima.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A dog that cannot bear weight needs carrying or a vehicle, and the sooner the better.',
        es: 'Un perro que no puede cargar peso necesita que lo carguéis o un vehículo, y cuanto antes mejor.'
      }
    }
  },
  // ── Activity records: PITCHING, OVERNIGHT, WEATHER & WILDLIFE ────────────
  // Three small tables in one tranche, because they are one shape: "the thing
  // you do in camp", and splitting them into three commits would mean three
  // half-copies of the same records.
  //
  // Pitching records are gated on `overnight: true` (you only pitch if you camp)
  // and most declare `{}` on purpose: pitching technique is not weather
  // dependent, and a record that disappears in the rain is exactly the one you
  // need then.
  //
  // Overnight records are the ones a cold, tired, half-asleep reader reaches at
  // 02:00, so they answer "what was that noise" and "why am I awake" before they
  // answer anything else.
  //
  // Two tags joined the vocabulary for this tranche — `storm` and `wind`. They
  // have no chip of their own (a storm record is reached from the Shelter or
  // Rain/Wet chip by its other tags), but they are what the search field matches
  // on: calling a lightning record "shelter" because that is the only tag the
  // vocabulary offered would describe the wrong thing.
  {
    id: 'activity-pitch-site-choice',
    category: 'general',
    priority: 46,
    title: { en: 'Choosing The Site', es: 'Elegir el sitio' },
    emoji: '⛺',
    applies: { overnight: true },
    covers: ['Shelter>Tent', 'Shelter>Groundsheet'],
    tags: ['tent', 'shelter'],
    summary: { en: 'Ten minutes choosing the site saves a wet night.', es: 'Diez minutos eligiendo el sitio salvan una noche mojada.' },
    steps: [
      { en: 'Flat, level and well drained is the whole brief. "Almost flat" is what floods first.', es: 'Plano, nivelado y bien drenado es todo el encargo. "Casi plano" es lo que se inunda primero.' },
      { en: 'Look up before you pitch: a dead branch overhead is a night-time problem you cannot solve.', es: 'Mira hacia arriba antes de plantar: una rama muerta encima es un problema nocturno que no puedes resolver.' },
      { en: 'Check the ground is not a stream bed, even if it is dry now — that is where flash floods start.', es: 'Comprueba que el suelo no es un lecho de arroyo, aunque esté seco ahora: ahí empiezan las crecidas.' },
      { en: 'Pitch 30–60 m from a river, out of the dip and off the path, and you have almost certainly done better than the last person.', es: 'Planta a 30–60 m del río, fuera de la hondonada y lejos del camino, y casi seguro lo habrás hecho mejor que el anterior.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-orientation',
    category: 'wind',
    priority: 34,
    title: { en: 'Point The Tent Into The Wind', es: 'Orienta la tienda contra el viento' },
    emoji: '🌬️',
    applies: { overnight: true },
    covers: ['Shelter>Tent'],
    tags: ['wind', 'tent', 'guy'],
    summary: { en: 'The entrance takes the weather; the back wall takes the quiet.', es: 'La entrada recibe el tiempo; la pared trasera, la calma.' },
    steps: [
      { en: 'Point the door away from the prevailing wind so the tent is not a bellows all night.', es: 'Orienta la puerta en contra del viento dominante para que la tienda no sea un fuelle toda la noche.' },
      { en: 'Stake the corners before anything else: a tent unpegged in wind is a tent on the road.', es: 'Clava las esquinas antes que nada: una tienda sin clavar con viento es una tienda en la carretera.' },
      { en: 'Guys go on the windward corners first and at an angle into the ground, not parallel to it.', es: 'Los vientos van primero en las esquinas de barlovento y en ángulo hacia el suelo, no paralelos.' },
      { en: 'Expect to re-tension at dusk, when the temperature drops and the fabric tightens.', es: 'Cuenta con retensar al anochecer, cuando baja la temperatura y la tela se tensa.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-tent-footprint',
    category: 'general',
    priority: 57,
    title: { en: 'The Footprint, Or The Ground Sheet', es: 'La huella, o la lona suelo' },
    emoji: '🥾',
    applies: { overnight: true },
    covers: ['Shelter>Groundsheet'],
    tags: ['tent', 'wet'],
    summary: { en: 'A tent floor that goes through is a wet night that no amount of ventilation fixes.', es: 'Un suelo de tienda que se atraviesa es una noche mojada que ninguna ventilación arregla.' },
    steps: [
      { en: 'A footprint stops punctures and abrasion; a ground sheet stops water coming up from below.', es: 'Una huella evita punzonadas y rozaduras; una lona evita que suba el agua por debajo.' },
      { en: 'Never pitch directly on wet grass: you will lose more to condensation than the rain ever came in.', es: 'Nunca plantes sobre hierba mojada: perderás más por condensación que por la lluvia.' },
      { en: 'A footprint that does not reach the corners leaves the two places water gets in first.', es: 'Una huella que no llega a las esquinas deja justo los dos sitios por donde entra primero el agua.' },
      { en: 'Dig a shallow scrape in wet ground, or use a thick groundsheet — a puddle under the tent never dries.', es: 'Haz una rasadura poco profunda en suelo mojado, o usa una lona gruesa: un charco bajo la tienda nunca se seca.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-stake-angle',
    category: 'gear',
    priority: 48,
    title: { en: 'Stakes At The Right Angle', es: 'Estacas en el ángulo correcto' },
    emoji: '🔨',
    applies: { overnight: true },
    covers: ['Shelter>Stakes'],
    tags: ['guy', 'tent', 'repair'],
    summary: { en: 'A stake pulled straight out is a stake at the wrong angle.', es: 'Una estaca que sale recta es una estaca mal angulada.' },
    steps: [
      { en: 'Angle every stake away from the tent at 30–45°; a vertical stake only holds the tent down.', es: 'Angula cada estaca hacia fuera de la tienda entre 30 y 45°: una estaca vertical solo sujeta la tienda hacia abajo.' },
      { en: 'Drive them in at a steady angle and check each one is really holding before the next.', es: 'Clávalas con un ángulo constante y comprueba cada una que agarra antes de la siguiente.' },
      { en: 'Pull the guylines taut before the last stake, not after — the last one is the tension test.', es: 'Tensa los vientos antes de la última estaca, no después: la última es la prueba de tensión.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-torn-out-stakes',
    category: 'storm',
    priority: 23,
    title: { en: 'Stakes Torn Out In Wind', es: 'Estacas arrancadas por el viento' },
    emoji: '⛈️',
    applies: { overnight: true, wind: { min: 40 } },
    covers: ['Shelter>Stakes'],
    tags: ['guy', 'tent', 'storm'],
    summary: { en: 'A tent that lifts is a tent that becomes a sail.', es: 'Una tienda que se levanta es una tienda que se convierte en vela.' },
    steps: [
      { en: 'Re-stake into something with a root or a rock; the same ground may simply be too hard to hold.', es: 'Reclava en algo con raíz o roca; ese mismo suelo puede ser demasiado duro para agarrar.' },
      { en: 'No props available means stake every guyline too, and tie off the windward corner to a tree.', es: 'Sin ничего donde calzar, clava también cada viento y ata la esquina de barlovento a un árbol.' },
      { en: 'A tent that is moving is a tent to leave: get the sleeping kit out before the fly goes.', es: 'Una tienda que se mueve es una tienda que hay que abandonar: saca el kit de dormir antes de que se vaya la doble techo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-snow-stakes',
    category: 'cold',
    priority: 40,
    title: { en: 'Anchors In Snow', es: 'Anclajes en nieve' },
    emoji: '❄️',
    applies: { overnight: true, cold: { max: 0 } },
    covers: ['Shelter>Stakes'],
    tags: ['gear', 'cold', 'tent'],
    summary: { en: 'A stake in snow holds nothing; it needs something to bite into.', es: 'Una estaca en la nieve no sujeta nada: necesita algo a lo que aferrarse.' },
    steps: [
      { en: 'A deadman anchor is a buried stick with the guyline looped around it — it grips when the snow pulls.', es: 'Un ancla tipo muerto es un palo enterrado con el viento pasado por él: agarra cuando la nieve tira.' },
      { en: 'Refreeze early stakes in the evening; a stake that has loosened refreezes solid by morning.', es: 'Vuelve a clavar las estacas flojas por la tarde; la que se ha soltado vuelve a helarse firme por la mañana.' },
      { en: 'Carry real snow pegs in winter. A tent peg has no flange, and without one it just slides.', es: 'Lleva estacas de nieve de verdad en invierno. Una estaca normal no tiene pestaña, y sin ella solo resbala.' },
      { en: 'Snow-loaded tents fail from the top down: shake the roof every hour during heavy fall.', es: 'Las tiendas con nieve fallan de arriba abajo: sacude el techo cada hora durante nevadas fuertes.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-groundsheet-condensation',
    category: 'cold',
    priority: 49,
    title: { en: 'Condensation Under The Sheet', es: 'Condensación bajo la lona' },
    emoji: '💧',
    applies: { overnight: true },
    covers: ['Shelter>Groundsheet', 'Sleep>Pad'],
    tags: ['wet', 'cold', 'sleep'],
    summary: { en: 'Cold ground pulls moisture out of the air and drops it under you.', es: 'El suelo frío saca humedad del aire y la deja debajo de ti.' },
    steps: [
      { en: 'A closed groundsheet traps the moisture; breathable or bare ground lets it go.', es: 'Una lona cerrada atrapa la humedad; el suelo desnudo o transpirable la deja salir.' },
      { en: 'Anything wet in the tent evaporates onto the underside of the fly and comes back as water.', es: 'Todo lo mojado dentro de la tienda se evapora en la cara inferior del doble techo y vuelve como agua.' },
      { en: 'Ventilate in the morning and at bedtime; that is when condensation peaks.', es: 'Ventila por la mañana y al acostarte: es cuando la condensación llega al máximo.' },
      { en: 'Put wet gear outside, not under the fly, even in rain — dry air beats shelter.', es: 'Pon la ropa mojada fuera, no bajo el doble techo, aunque llueva: aire seco mejor que abrigo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-tarp-ridgeline',
    category: 'gear',
    priority: 50,
    title: { en: 'One Ridgeline, Many Setups', es: 'Una línea base, muchos montajes' },
    emoji: '🏕️',
    applies: { overnight: true },
    covers: ['Shelter>Tarp'],
    tags: ['tent', 'shelter', 'guy'],
    summary: { en: 'One taut line turns one tarp into a lean-to, an a-frame or a bivvy.', es: 'Una línea tensa convierte una lona en unLEAN-to, en un techo a dos aguas o en un vivac.' },
    steps: [
      { en: 'Rig the ridgeline first, between two solid points, and tension it properly before anything hangs from it.', es: 'Monta primero la línea base, entre dos puntos sólidos, y tensala bien antes de colgar nada.' },
      { en: 'Attach the tarp with loops or cord, never with the fabric clipped or gripped.', es: 'Sujeta la lona con gazas o cordino, nunca con la tela pinzada o agarrada.' },
      { en: 'Low ends shed rain but hold condensation; high ends shed condensation but take the wind.', es: 'Los extremos bajossheden lluvia pero retienen condensación; los altos la dejan salir pero cogen viento.' },
      { en: 'The tarp can be pitched in seconds once the line is up — that is why it is the storm-night shelter.', es: 'La lona se monta en segundos una vez tendida la línea: por eso es el refugio de noche de tormenta.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-tarp-shapes',
    category: 'general',
    priority: 58,
    title: { en: 'Lean-To Or A-Frame', es: 'Lean-to o techo a dos aguas' },
    emoji: '⛺',
    applies: { overnight: true },
    covers: ['Shelter>Tarp'],
    tags: ['tent', 'shelter'],
    summary: { en: 'Wind and rain want different shapes, and they rarely want the same one.', es: 'Viento y lluvia quieren formas distintas, y casi nunca la misma.' },
    steps: [
      { en: 'Lean-to with a back wall for wind, open side away from the prevailing direction.', es: 'Lean-to con pared trasera para el viento, y el lado abierto en contra de la dirección dominante.' },
      { en: 'A-frame for rain or bright sun; it sheds water from both sides and traps less heat at dawn.', es: 'Techo a dos aguas para lluvia o sol fuerte: escurre por los dos lados y atrapa menos calor al amanecer.' },
      { en: 'Either way, the edge that faces the wind gets the most guy lines.', es: 'En ambos casos, el borde que mira al viento lleva los vientos.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-tarp-collapse',
    category: 'storm',
    priority: 20,
    title: { en: 'Tarp Down In The Wind', es: 'La lona se va con el viento' },
    emoji: '⛈️',
    applies: { overnight: true, wind: { min: 40 } },
    covers: ['Shelter>Tarp'],
    tags: ['storm', 'tent', 'wind'],
    summary: { en: 'A tarp that lifts is a sail with your name on it.', es: 'Una lona que se levanta es una vela con tu nombre.' },
    steps: [
      { en: 'A tarp alone in real wind is rarely a shelter; move to something with walls or get lower.', es: 'Una lona sola con viento fuerte rara vez es un refugio: ve a algo con paredes o bájate.' },
      { en: 'Hit the windward edge down hard; that is the corner that lifts first.', es: 'Pega fuerte el borde de barlovento al suelo: esa es la esquina que se levanta primero.' },
      { en: 'If it is going, step out from under it — a collapsing tarp is a known injury.', es: 'Si se va, sal de debajo: una lona que colapsa es una lesión conocida.' },
      { en: 'Sleep somewhere that has structure rather than a sheet that can leave.', es: 'Duerme en algo con estructura en vez de en una lona que se puede ir.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-bivy-site',
    category: 'cold',
    priority: 45,
    title: { en: 'Bivy Site Choice', es: 'Elegir sitio de vivac' },
    emoji: '🛏️',
    applies: { overnight: true },
    covers: ['Shelter>Bivy'],
    tags: ['cold', 'sleep', 'shelter'],
    summary: { en: 'A bivy keeps you warm by keeping you out of the wind and off the cold ground.', es: 'Un vivac te mantiene caliente manteniéndote del viento y fuera del suelo frío.' },
    steps: [
      { en: 'Wind protection first, then overhead cover: a still bivy in the open beats a windy one under trees.', es: 'Primero la protección del viento, después la cubierta: un vivac quieto a cielo abierto gana a uno ventoso bajo árboles.' },
      { en: 'Choose a site that is not a runoff channel or a slope where cold air settles.', es: 'Elige un sitio que no sea una vaguada de escorrentía ni una ladera donde se acumula el aire frío.' },
      { en: 'Get in as soon as you arrive; the minute standing still is a minute of cooling.', es: 'Métete en cuanto llegues; cada minuto de pie quieto es un minuto de enfriamiento.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-stove-site',
    category: 'general',
    priority: 44,
    title: { en: 'Where To Light The Stove', es: 'Dónde encender la estufa' },
    emoji: '🔥',
    applies: { overnight: true },
    covers: ['Cook & Hydration>Stove'],
    tags: ['stove', 'fire', 'fuel'],
    summary: { en: 'A stove is a fire, and a fire inside a tent kills.', es: 'Una estufa es un fuego, y un fuego dentro de una tienda mata.' },
    steps: [
      { en: 'Never cook inside the tent, whatever the weather: carbon monoxide does not care about ventilation.', es: 'Nunca cocines dentro de la tienda, haga el tiempo que haga: el monóxido de carbono no le importa la ventilación.' },
      { en: 'Cook outside, downwind of the tent, so the fumes and the spark go away from the fly.', es: 'Cocina fuera, a barlovento de la tienda, para que el humo y la chispa se alejen del doble techo.' },
      { en: 'Flat, clear ground at least a metre from anything that burns.', es: 'Suelo plano y despejado, a un metro mínimo de cualquier cosa que arda.' },
      { en: 'Check the tent for a hot stove left inside it: the fly can melt and the gear inside it cannot be dried.', es: 'Revisa que no haya una estufa caliente dentro: el doble techo funde y el equipo no se seca.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-pitch-stove-windscreen',
    category: 'wind',
    priority: 53,
    title: { en: 'Windscreen For The Stove', es: 'Pantalla de viento para la estufa' },
    emoji: '🌬️',
    applies: { overnight: true },
    covers: ['Cook & Hydration>Stove'],
    tags: ['stove', 'fire', 'wind'],
    summary: { en: 'In wind a stove boils for ten minutes without heating anything.', es: 'Con viento una estufa hierve diez minutos sin calentar nada.' },
    steps: [
      { en: 'Stand the windscreen on the lee side of the flame — fuel on the lee side, flame in the middle.', es: 'Coloca la pantalla a sotavento de la llama: combustible a sotavento, llama en medio.' },
      { en: 'Invert a bottle, a hat or a foil container; a reflective one also cuts the fuel use.', es: 'Invierte una botella, un gorro o un recipiente de aluminio; uno reflectante además reduce el consumo.' },
      { en: 'Never enclose the stove completely: it needs air to burn, and that is what you are trying to balance.', es: 'No encierres del todo la estufa: necesita aire para quemar, y eso es lo que estás equilibrando.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-cant-sleep',
    category: 'general',
    priority: 42,
    title: { en: 'Awake, And Not Tired', es: 'Despierto, y sin sueño' },
    emoji: '🌙',
    applies: { overnight: true },
    covers: ['Sleep>Accessories'],
    tags: ['sleep', 'night'],
    summary: { en: 'The first night in a new place is rarely about the bed.', es: 'La primera noche en un sitio nuevo rara vez es por el sitio.' },
    steps: [
      { en: 'Expect it: a new bed, a new altitude and a cold night all cost sleep before they cost anything else.', es: 'Espéralo: una cama nueva, una altitud nueva y una noche fría cuestan sueño antes que nada.' },
      { en: 'Do something boring and physical, not stimulating: a slow walk round camp beats scrolling.', es: 'Haz algo aburrido y físico, no estimulante: un paseo lento alrededor del campamento gana a hacer scroll.' },
      { en: 'Keep the tent dark and the pad warm; a cold pad wakes you every time you move.', es: 'Mantén la tienda oscura y la colchoneta templada: una colchoneta fría te despierta cada vez que te mueves.' },
      { en: 'If you are still awake an hour later, get up, sit outside for ten minutes, come back — do not lie there counting.', es: 'Si sigues despierto una hora después, levántate, siéntate fuera diez minutos y vuelve: no te quedes ahí contando.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-noises',
    category: 'general',
    priority: 47,
    title: { en: 'That Noise Outside', es: 'Ese ruido fuera' },
    emoji: '🦉',
    applies: { overnight: true },
    covers: ['Sleep>Accessories'],
    tags: ['sleep', 'wildlife', 'night'],
    summary: { en: 'Almost every night noise is an animal, and almost none of them are interested in you.', es: 'Casi todo ruido nocturno es un animal, y casi ninguno está interesado en ti.' },
    steps: [
      { en: 'Rustling and chittering is usually small mammals or birds; a steady creak at height is often a branch.', es: 'El crujir y el chatter suelen ser mamíferos pequeños o aves; un crujido constante en alto suele ser una rama.' },
      { en: 'A one-off sound is nothing to act on; a sound that repeats in the same place is worth a look with a light.', es: 'Un sonido puntual no requiere acción; uno que se repite en el mismo sitio merece una mirada con la linterna.' },
      { en: 'Know your food stores: nothing draws an animal to a tent like a smell it can reach.', es: 'Conoce dónde guardas la comida: nada atrae a un animal a una tienda como un olor que puede alcanzar.' },
      { en: 'If it is livestock or a dog, deal with it from inside the tent and do not go out bare-handed.', es: 'Si es ganado o un perro, aflóntalo desde dentro de la tienda y no salas desarmado.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-temperature-drop',
    category: 'cold',
    priority: 31,
    title: { en: 'The Cold That Arrives At 03:00', es: 'El frío que llega a las 03:00' },
    emoji: '🌡️',
    applies: { overnight: true },
    covers: ['Sleep>Bag', 'Sleep>Accessories'],
    tags: ['cold', 'sleep'],
    summary: { en: 'You were warm enough an hour ago; the temperature dropped, not your ability.', es: 'Hace una hora tenías suficiente calor; bajó la temperatura, no tu capacidad.' },
    steps: [
      { en: 'Add a layer in the bag before you are cold; a warm layer takes ten minutes to make one.', es: 'Añade una capa dentro de la funda antes de tener frío; una capa templada tarda diez minutos en hacer una.' },
      { en: 'Close the top, tighten the drawcord, and put your head inside — most heat leaves there.', es: 'Cierra la parte de arriba, aprieta el cordón y mete la cabeza dentro: por ahí se va casi todo el calor.' },
      { en: 'Loose clothing in the bag traps air; tight clothing in a bag works against you.', es: 'Ropa suelta dentro de la funda atrapa aire; ropa apretada trabaja en tu contra.' },
      { en: 'Do not get up to re-stoke the stove in the middle of the night unless you have to: you will lose more than you gain.', es: 'No te levantes a reavivar la estufa de madrugada salvo que haga falta: perderás más de lo que ganas.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-bag-too-warm',
    category: 'heat',
    priority: 51,
    title: { en: 'Too Warm In The Bag', es: 'Demasiado calor en la funda' },
    emoji: '🥵',
    applies: { overnight: true, heat: { min: 24 } },
    covers: ['Sleep>Bag', 'Clothing>Static'],
    tags: ['sleep', 'sun', 'gear'],
    summary: { en: 'Too warm is a real night-time problem, and it is the one people push through.', es: 'El exceso de calor es un problema nocturno real, y el único en el que la gente sigue a toda costa.' },
    steps: [
      { en: 'Unzip and throw the quilt over you rather than lying on top of it.', es: 'Abre la cremallera y echa la edredón encima en vez de tumbarte sobre ella.' },
      { en: 'Sleep with the zip at the bottom, not the side: heat rises and exits at the top.', es: 'Dormir con la cremallera abajo, no al lado: el calor sube y sale por arriba.' },
      { en: 'Ventilate: a window cracked an hour before bed often beats a thinner bag.', es: 'Ventila: una ventana entreabierta una hora antes de dormir suele ganar a una funda más fina.' },
      { en: 'A bag rated well above the forecast is what causes the shivering people blame on the cold.', es: 'Una funda muy superior a lo previsto es lo que causa los tiritores que la gente culpa al frío.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-bag-too-cold',
    category: 'cold',
    priority: 30,
    title: { en: 'The Bag Was Not Warm Enough', es: 'La funda no abría bastante' },
    emoji: '🥶',
    applies: { overnight: true, cold: { max: 10 } },
    covers: ['Sleep>Bag', 'Sleep>Top'],
    tags: ['cold', 'sleep', 'hypothermia'],
    summary: { en: 'It is the temperature rating, not the brand, that decides whether you sleep.', es: 'Es la temperatura, no la marca, lo que decide si duermes.' },
    steps: [
      { en: 'A bag rated 0 °C is comfortable around 0 °C, not on a cold night with a damp mat.', es: 'Una funda de 0 °C es cómoda sobre 0 °C, no en una noche fría con colchoneta húmeda.' },
      { en: 'A dry, closed-cell mat under you is worth more warmth than a warmer bag; the ground takes your heat first.', es: 'Una colchoneta cerrada y seca debajo vale más calor que una funda más templada: el suelo se lleva primero tu calor.' },
      { en: 'Wear a dry base layer in the bag and keep a dry layer for tomorrow morning — it is not the same top.', es: 'Lleva una capa base seca dentro y otra seca para mañana: no es la misma camiseta.' },
      { en: 'Shivering that does not stop with more layers is the body failing; get up, get warm, get help.', es: 'Tiritores que no paran con más capas significan que el cuerpo falla: levántate, caliéntate, pide ayuda.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-bag-damp',
    category: 'rain',
    priority: 37,
    title: { en: 'The Bag Is Damp At Sunrise', es: 'La funda está húmeda al amanecer' },
    emoji: '💧',
    applies: { overnight: true, rain: true },
    covers: ['Sleep>Bag', 'Shelter>Tent'],
    tags: ['wet', 'sleep', 'rain'],
    summary: { en: 'A damp bag never dries in a bag, and tonight is colder than tonight.', es: 'Una funda húmeda nunca seca dentro de una funda, y esta noche hace más frío que esta noche.' },
    steps: [
      { en: 'Check the fly and the vent before blaming the bag: most damp bags are condensation, not rain.', es: 'Revisa el doble techo y la ventilación antes de culpar a la funda: casi toda humedad es condensación.' },
      { en: 'Get the bag open and dry as soon as you are up, then leave it; do not leave it packed until the evening.', es: 'Abre y seca la funda en cuanto te levantes, y déjala fuera; no la dejes empaquetada hasta la tarde.' },
      { en: 'A cotton liner is the worst thing to sleep in wet: it keeps the water right against you.', es: 'Un forro de algodón es lo peor para dormir mojado: mantiene el agua pegada a tu cuerpo.' },
      { en: 'Dry bags hang, they do not pile; a folded damp bag dries on the outside and stays wet inside.', es: 'Las fundas se secan colgadas, no apiladas: una funda doblada se seca por fuera y sigue mojada por dentro.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-pad-leak',
    category: 'gear',
    priority: 39,
    title: { en: 'The Mat Went Soft Overnight', es: 'La colchoneta perdió firmeza de noche' },
    emoji: '🛏️',
    applies: { overnight: true },
    covers: ['Sleep>Pad'],
    tags: ['sleep', 'gear', 'repair'],
    summary: { en: 'Heat loss through the ground is what wakes you, and a soft mat is the cause.', es: 'La pérdida de calor por el suelo es lo que te despierta, y una colchoneta blanda es la causa.' },
    steps: [
      { en: 'Find the leak: soapy water along the seams finds the hole in a minute.', es: 'Encuentra la fuga: agua jabonosa por las costuras localiza el agujero en un minuto.' },
      { en: 'Patch from the inside, wait for the glue to set properly, and do not inflate it tonight.', es: 'Parchea por dentro, deja que el pegamento cuaje bien y no la hinches esta noche.' },
      { en: 'Until it holds, put something insulating between you and the pad — the ground is what is killing you, not the pad.', es: 'Hasta que aguante, pon algo aislante entre tú y la colchoneta: el suelo es lo que te mata, no la colchoneta.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-headlamp',
    category: 'gear',
    priority: 33,
    title: { en: 'The Headlamp At Night', es: 'El frontal de noche' },
    emoji: '🔦',
    applies: { overnight: true },
    covers: ['Essentials>Headlamp'],
    tags: ['night', 'gear'],
    summary: { en: 'The headlamp is not for seeing the ground — it is for not being surprised.', es: 'El frontal no es para ver el suelo: es para no llevar sorpresas.' },
    steps: [
      { en: 'Carry a light on your head and a second one in the pack: the first one will be the one that dies.', es: 'Lleva una luz en la cabeza y otra en la mochila: la primera será la que se muera.' },
      { en: 'Red mode keeps your night vision; white light at 02:00 costs you twenty minutes of seeing.', es: 'El modo rojo conserva la visión nocturna; la luz blanca a las 02:00 te cuesta veinte minutos de visión.' },
      { en: 'For a trip to the toilet or the water, take it off your head and carry it low — light from above blinds you.', es: 'Para ir al baño o al agua, quítatela de la cabeza y llévala baja: la luz de arriba te ciega.' },
      { en: 'Freezing reduces battery life sharply: keep the spare battery warm in a pocket.', es: 'El frío reduce mucho la vida de la pila: guarda la de repuesto templada en un bolsillo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-no-light',
    category: 'emergency',
    priority: 19,
    title: { en: 'No Light After Dark', es: 'Sin luz de noche' },
    emoji: '🚨',
    applies: { overnight: true },
    covers: ['Essentials>Headlamp'],
    tags: ['night', 'gear', 'gps'],
    summary: { en: 'A tent at night with no light is a place where people walk into things.', es: 'Una tienda de noche sin luz es un sitio donde la gente se golpea con cosas.' },
    steps: [
      { en: 'Stop moving until your eyes adjust — full dark takes twenty minutes and your pupils are the slow part.', es: 'Deja de moverte hasta que los ojos se adapten: la oscuridad total tarda veinte minutos y tus pupilas son la parte lenta.' },
      { en: 'Use a phone light at minimum brightness with the screen dimmed, to save the battery.', es: 'Usa la luz del móvil al mínimo con la pantalla atenuada, para ahorrar batería.' },
      { en: 'If you must move, move slowly and keep one hand on the wall; a torch in the hand beats a torch on the head here.', es: 'Si tienes que moverte, ve despacio y con una mano en la pared; aquí una linterna en la mano gana a una en la cabeza.' },
      { en: 'A light failure after dark in bad weather is an SOS situation — report it, do not sit it out.', es: 'Una avería de luz tras anochecer con mal tiempo es una situación SOS: comunícala, no la pases en silencio.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'No light after dark, alone and away from camp, is the situation SOS exists for.',
        es: 'Sin luz de noche, solo y lejos del campamento, es para lo que existe el SOS.'
      }
    }
  },
  {
    id: 'activity-night-repair',
    category: 'gear',
    priority: 52,
    title: { en: 'Repairing In The Dark', es: 'Reparar de noche' },
    emoji: '🔧',
    applies: { overnight: true },
    covers: ['Essentials>Repair'],
    tags: ['repair', 'night', 'gear'],
    summary: { en: 'Half the night repairs are bad because the light was bad.', es: 'La mitad de las reparaciones nocturnas son malas porque la luz era mala.' },
    steps: [
      { en: 'Headlamp on your head, light aimed at the hands, and a second light on the work.', es: 'Frontal en la cabeza, luz apuntando a las manos, y una segunda luz sobre el trabajo.' },
      { en: 'Shelter the work from wind and dew; tape and glue need a dry surface to work at all.', es: 'Abriga el trabajo del viento y el rocío: la cinta y el pegamento necesitan superficie seca.' },
      { en: 'If it will not be right in the dark, it does not need to be done in the dark.', es: 'Si no se puede dejar bien de noche, no hace falta hacerlo de noche.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-dog-sleeping',
    category: 'animal',
    priority: 48,
    title: { en: 'Where The Dog Sleeps', es: 'Dónde duerme el perro' },
    emoji: '🐕',
    applies: { dogComing: true, overnight: true },
    covers: ['Companion>Dog Sleep'],
    tags: ['dog', 'sleep', 'cold'],
    summary: { en: 'A dog that sleeps badly outside is a dog that is cold all night.', es: 'Un perro que duerme mal fuera es un perro que pasa frío toda la noche.' },
    steps: [
      { en: 'Inside the tent by the head, or outside in a sheltered spot with a bed — not on bare ground.', es: 'Dentro de la tienda junto a la cabeza, o fuera en un sitio abrigado con cama, no en el suelo desnudo.' },
      { en: 'A dog in the tent is a heat source and a wet fur source; decide which you can live with.', es: 'Un perro en la tienda es una fuente de calor y de pelo mojado: decide con cuál puedes vivir.' },
      { en: 'Reflective or bright collar on the dog at night: it is the one that will not come back on its own.', es: 'Collar reflectante o brillante de noche: es el que no volverá solo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-dog-distress',
    category: 'animal',
    priority: 22,
    title: { en: 'The Dog Is Distressed At Night', es: 'El perro está nervioso de noche' },
    emoji: '🚨',
    applies: { dogComing: true, overnight: true },
    covers: ['Companion>Dog Sleep', 'Companion>Dog Gear'],
    tags: ['dog', 'sleep', 'cold'],
    summary: { en: 'Pacing and whining at night is pain or cold until proven otherwise.', es: 'Dar vueltas y gemir de noche es dolor o frío hasta que se demuestre lo contrario.' },
    steps: [
      { en: 'Restlessness with panting or whining is often pain, not boredom.', es: 'La inquietud con jadeo o gemidos suele ser dolor, no aburrimiento.' },
      { en: 'Check the paws and the hips, and the bedding — something sharp under them is common.', es: 'Revisa las patas, las caderas y la cama: algo punzante debajo es habitual.' },
      { en: 'Cold, wet bedding at night is the other cause; change it, do not add a second layer of wet.', es: 'La cama fría y mojada de noche es la otra causa: cámbiala, no añadas otra capa mojada.' },
      { en: 'A dog that is worse in the morning may be stiff, not restless — that is a vet question.', es: 'Un perro que está peor por la mañana puede estar rígido, no nervioso: eso es pregunta de veterinario.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'A dog in distress at night in cold or wet conditions needs veterinary help — SOS if you are remote.',
        es: 'Un perro en distress de noche con frío o humedad necesita veterinario: SOS si estás lejos.'
      }
    }
  },
  {
    id: 'activity-night-thirst',
    category: 'hydration',
    priority: 36,
    title: { en: 'Waking Up Thirsty', es: 'Despertar con sed' },
    emoji: '💧',
    applies: { overnight: true },
    covers: ['Cook & Hydration>Hydration', 'Cook & Hydration>Bottle'],
    tags: ['water', 'hydration', 'bottle'],
    summary: { en: 'Night-time thirst is normal; not having a drink within reach is the problem.', es: 'La sed de noche es normal; el problema es no tener una bebida a mano.' },
    steps: [
      { en: 'A bottle inside the tent costs a little condensation and saves a cold walk.', es: 'Una botella dentro de la tienda cuesta algo de condensación y ahorra un paseo frío.' },
      { en: 'Cold air at night makes you underestimate how much you drank during the day.', es: 'El aire frío de noche te hace subestimar cuánto bebiste durante el día.' },
      { en: 'Drink before you leave the tent in the morning: the first hour of the day is where dehydration starts.', es: 'Bebe antes de salir de la tienda por la mañana: la primera hora del día es donde empieza la deshidratación.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-night-phone',
    category: 'gear',
    priority: 49,
    title: { en: 'The Phone Overnight', es: 'El móvil durante la noche' },
    emoji: '📱',
    applies: { overnight: true },
    covers: ['Essentials>Mobile'],
    tags: ['gear', 'night', 'gps'],
    summary: { en: 'The phone you cannot wake up to at 04:00 is a phone you have spent badly.', es: 'El móvil con el que no puedes despertarte a las 04:00 es un móvil mal gastado.' },
    steps: [
      { en: 'Flight mode on the battery you cannot charge; the alarm is not worth a flat phone.', es: 'Modo avión en la batería que no puedes cargar; la alarma no merece un móvil plano.' },
      { en: 'Keep the alarm volume at maximum and the phone beside the head, not in the pack.', es: 'Deja la alarma al máximo y el móvil junto a la cabeza, no en la mochila.' },
      { en: 'Check it at breakfast, not at bedtime: confirming at night is what drains the battery you need at dawn.', es: 'Compruébalo al desayunar, no al acostarte: confirmar de noche es lo que gasta la batería que necesitas al amanecer.' },
      { en: 'A phone that dies overnight is also the map and the SOS you were counting on.', es: 'Un móvil que muere de noche es también el mapa y el SOS en el que contabas.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-weather-lightning-ridge',
    category: 'storm',
    priority: 11,
    title: { en: 'Lightning On A Ridge', es: 'Rayo en una cresta' },
    emoji: '⛈️',
    applies: { storm: true },
    covers: ['Essentials>Navigation', 'Shelter>Tarp'],
    tags: ['storm', 'trail', 'shelter'],
    summary: { en: 'A ridge is the worst place to be in a storm, and it is where people want to be.', es: 'Una cresta es el peor sitio para estar con tormenta, y es donde la gente quiere estar.' },
    steps: [
      { en: 'Get off the ridge and below treeline: the summit you climbed for is the place that strikes first.', es: 'Baja de la cresta y por debajo del límite arbóreo: la cumbre que subiste es lo que golpea primero.' },
      { en: 'Avoid isolated trees, lone boulders and metal: bikes, poles and fences included.', es: 'Evita árboles aislados, rocas sueltas y metal: bicicletas, bastones y vallas incluidos.' },
      { en: 'Crouch low on the peak of a rock, feet together, 30/30 metres apart from others.', es: 'Agáchate bajo en la cima de una roca, pies juntos, a 30/30 metros de los demás.' },
      { en: 'The 30/30 rule: 30 seconds between the flash and the thunder means 10 km away.', es: 'La regla 30/30: 30 segundos entre el rayo y el trueno son 10 km de distancia.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Lightning kills by cardiac arrest through the ground — if someone is struck, get help immediately.',
        es: 'El rayo mata por paro cardíaco a través del suelo: si alguien recibe un impacto, pide ayuda de inmediato.'
      }
    }
  },
  {
    id: 'activity-weather-lightning-bike',
    category: 'storm',
    priority: 12,
    title: { en: 'Lightning And The Bike', es: 'Rayo y la bicicleta' },
    emoji: '⛈️',
    applies: { activity: ['bike'], storm: true },
    covers: ['Essentials>Headlamp'],
    tags: ['storm', 'bike'],
    summary: { en: 'A metal-framed bike in an electrical storm is not shelter.', es: 'Una bici con cuadro metálico en una tormenta eléctrica no es refugio.' },
    steps: [
      { en: 'Dismount and move the bike away from you; do not ride out of an open storm.', es: 'Bájate y aleja la bici de ti; no salgas rodando de una tormenta a cielo abierto.' },
      { en: 'Crouch away from the bike, not behind it — the bike is as good a conductor as the ground.', es: 'Agáchate lejos de la bici, no detrás: la bici conducts tan bien como el suelo.' },
      { en: 'In open country with no shelter, spread out rather than huddling together.', es: 'En campo abierto sin refugio, separaos en vez de(apiñarnos juntos.' },
      { en: 'Wait the storm out before you ride: a dry ride at dusk beats a wet one at speed.', es: 'Espera a que pase la tormenta antes de rodar: una salida seca al anochecer gana a una mojada a velocidad.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Struck by lightning means cardiac arrest — call SOS and start chest compressions if you can.',
        es: 'Ser alcanzado por un rayo provoca paro cardíaco: llama SOS y empieza compresiones si puedes.'
      }
    }
  },
  {
    id: 'activity-weather-lightning-struck',
    category: 'emergency',
    priority: 2,
    title: { en: 'Someone Struck By Lightning', es: 'Alcanzado por un rayo' },
    emoji: '🚨',
    applies: { storm: true },
    covers: ['Essentials>First Aid', 'Essentials>Mobile'],
    tags: ['storm', 'gps', 'bleeding'],
    summary: { en: 'Lightning kills through the ground and through the air, and it often stops the heart.', es: 'El rayo mata por el suelo y por el aire, y a menudo para el corazón.' },
    steps: [
      { en: 'It is safe to touch them: a struck person does not hold a charge.', es: 'Es seguro tocarlos: una persona alcanzada no acumula carga.' },
      { en: 'Check breathing and pulse; if there is none, start chest compressions immediately.', es: 'Comprueba respiración y pulso; si no hay, empieza compresiones torácicas de inmediato.' },
      { en: 'Lower them to the ground feet-first and keep them warm; burns and shock both need handling.', es: 'Bájalo al suelo con los pies primero y mantén el calor; quemaduras y shock necesitan atención.' },
      { en: 'Call SOS even if they seem fine: the heart rhythm can fail hours later.', es: 'Llama SOS aunque parezcan bien: el ritmo cardíaco puede fallar horas después.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Anyone struck by lightning needs SOS and chest compressions if not breathing.',
        es: 'Alguien alcanzado por un rayo necesita SOS y compresiones si no respira.'
      }
    }
  },
  {
    id: 'activity-wildlife-guard-dogs',
    category: 'animal',
    priority: 43,
    title: { en: 'Guard Dogs And Livestock', es: 'Perros guardianes y ganado' },
    emoji: '🐕',
    applies: { activity: ['bike', 'hike'] },
    covers: ['Companion>Dog Gear'],
    tags: ['dog', 'bite'],
    summary: { en: 'A mastine protecting a flock is doing exactly what it was bred to do.', es: 'Un mastín que protege un rebaño hace exactamente lo que fue criado para hacer.' },
    steps: [
      { en: 'Dismount slowly if you are on a bike; running startsleads them and closing distance starts the fight.', es: 'Bájate despacio si vas en bici; correr les asusta y acortar distancia empieza la pelea.' },
      { en: 'Put the bike between you and the dog; it is a barrier and a reason to keep distance.', es: 'Pon la bici entre tú y el perro; es una barrera y una razón para mantener la distancia.' },
      { en: 'Do not make eye contact, do not shout, and do not run. Calm words and a slow back-away.', es: 'No hagas contacto visual, no grites y no corras. Palabras tranquilas y retroceso lento.' },
      { en: 'If you have a dog, keep it leashed and behind you; loose dogs turn a guard dog into a fight.', es: 'Si tienes perro, llévalo con correa y detrás; perros sueltos convierten al guardián en pelea.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-wildlife-dog-attack',
    category: 'emergency',
    priority: 24,
    title: { en: 'Bitten By A Dog', es: 'Mordido por un perro' },
    emoji: '🚨',
    // NOT gated on `dogComing`: this is the HIKER being bitten, by someone
    // else's dog or a guard dog. The gate meant a reader without a dog was
    // never shown the advice for the bite they had just taken (the record's
    // covers still list the dog gear, because the kit answers it too).
    covers: ['Essentials>First Aid', 'Companion>Dog Gear'],
    tags: ['bite', 'dog', 'bleeding'],
    summary: { en: 'The bite itself is the easy part; the wound is what can kill you.', es: 'La mordedura es lo fácil; la herida es lo que puede matarte.' },
    steps: [
      { en: 'Wash the bite with soap and running water for several minutes — this is the single most useful thing you can do.', es: 'Lava la mordedura con jabón y agua corriendo varios minutos: es lo más útil que puedes hacer.' },
      { en: 'Control the bleeding with direct pressure; bites over the neck or face need it immediately.', es: 'Controla la hemorragia con presión directa; las mordeduras en cuello o cara la necesitan ya.' },
      { en: 'Any bite that breaks the skin needs medical care and a tetanus check, even if the dog looks well.', es: 'Cualquier mordedura que rompa la piel necesita atención médica y revisión del tétanos, aunque el perro parezca sano.' },
      { en: 'Note the time and describe the animal: rabies rules are different for a dog than for a bat.', es: 'Anota la hora y describe el animal: las reglas de la rabia son distintas para un perro que para un murciélago.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Any bite that breaks the skin needs medical care — wash it, then SOS if you are remote.',
        es: 'Cualquier mordedura que rompa la piel necesita atención médica: lávala y usa SOS si estás lejos.'
      }
    }
  },
  {
    id: 'activity-weather-muddy-trail',
    category: 'rain',
    priority: 35,
    title: { en: 'Muddy Or Slick Ground', es: 'Suelo embarrado o resbaladizo' },
    emoji: '🌧️',
    applies: { rain: true },
    covers: ['Clothing>Shoes', 'Essentials>Repair'],
    tags: ['rain', 'wet', 'trail'],
    summary: { en: 'Mud takes the edge off a trail and gives it back the moment you stop.', es: 'El barro le quita el filo al sendero y te lo devuelve en cuanto paras.' },
    steps: [
      { en: 'Slower is safer on mud: every stop-start is a place the feet stop working.', es: 'Más despacio es más seguro en el barro: cada parada es un sitio donde los pies dejan de funcionar.' },
      { en: 'Look up and choose the line before you get to it; on mud, the smooth grass is the path.', es: 'Mira arriba y elige la trazada antes de llegar; en el barro, la hierba lisa es el camino.' },
      { en: 'Short steps and a wider stance; trying to take big steps on mud is how a knee goes.', es: 'Pasos cortos y postura abierta; dar zancones grandes en el barro es como se cae una rodilla.' },
      { en: 'Cold rain plus mud cools you faster than the temperature says.', es: 'Lluvia fría más barro te enfría más rápido de lo que indica la temperatura.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-weather-river-crossing',
    category: 'navigation',
    priority: 21,
    title: { en: 'River Crossing With A Pack', es: 'Cruce de río con mochila' },
    emoji: '🌊',
    applies: { rain: true, activity: ['hike'] },
    covers: ['Cook & Hydration>Hydration', 'Companion>Dog Gear'],
    tags: ['river', 'stream', 'wet', 'hydration'],
    summary: { en: 'Cross wide and shallow, not narrow and deep.', es: 'Cruza ancho y poco profundo, no estrecho y hondo.' },
    steps: [
      { en: 'The widest shallow point is almost always the safest: depth matters more than distance.', es: 'El punto más ancho y poco profundo es casi siempre el más seguro: la profundidad importa más que la distancia.' },
      { en: 'Take the pack off, unbuckle the hip belt, and keep it high and dry.', es: 'Quítate la mochila, abre la hebilla de la cadera y mantenla alta y seca.' },
      { en: 'With a dog, cross him first on a lead so he does not scramble mid-stream.', es: 'Con perro, crúzalo primero con correa para que no se revolver en mitad del agua.' },
      { en: 'If the water is above knee height and moving, that is not a crossing.', es: 'Si el agua supera la rodilla y se mueve, eso no es un cruce.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'activity-weather-falling-water',
    category: 'emergency',
    priority: 9,
    title: { en: 'Caught By Rising Water', es: 'Atrapado por agua que sube' },
    emoji: '🚨',
    applies: { rain: true },
    covers: ['Essentials>Mobile', 'Shelter>Tarp'],
    tags: ['river', 'stream', 'gps', 'storm'],
    summary: { en: 'Rising water is the one weather event that gets people from a familiar place.', es: 'El agua que sube es el único evento meteorológico que saca a la gente de un sitio conocido.' },
    steps: [
      { en: 'Get to high ground immediately and stay there; do not walk back to retrieve anything.', es: 'Sube a lugar alto de inmediato y quédate; no vuelvas a por nada.' },
      { en: 'Rain upstream can start a flood in a valley you think is dry.', es: 'La lluvia aguas arriba puede provocar una crecida en un valle que crees seco.' },
      { en: 'Report your location early; rescue groups need to know where people are before they can help.', es: 'Comunica tu ubicación pronto; los grupos de rescate necesitan saber dónde hay gente para poder ayudar.' },
      { en: 'A bridge washed out is a reason to stay put all night, not to swim.', es: 'Un puente arrastrado es motivo para quedarse toda la noche, no para nadar.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Rising water with people in the valley is an SOS situation — call before it cuts access.',
        es: 'Agua que sube con gente en el valle es una situación SOS: llama antes de que corte el acceso.'
      }
    }
  },
  {
    id: 'activity-wildlife-bear-food',
    category: 'animal',
    priority: 26,
    title: { en: 'Food And Wildlife', es: 'Comida y fauna' },
    emoji: '🐻',
    applies: { overnight: true },
    covers: ['Cook & Hydration>Food'],
    tags: ['food', 'wildlife', 'night'],
    summary: { en: 'Wildlife problems are food-storage problems nine times out of ten.', es: 'Los problemas con fauna son problemas de guarda de comida nueve de cada diez veces.' },
    steps: [
      { en: 'Cook and eat away from where you sleep: the tent is the single biggest mistake here.', es: 'Cocina y come lejos de donde duermes: la tienda es el mayor error aquí.' },
      { en: 'Hang food high and away from the camp, or use a canister where bears are a habit.', es: 'Cuelga la comida alta y lejos del campamento, o usa bote donde los osos sean costumbre.' },
      { en: 'Toothpaste, deodorant and anything scented draws animals as much as food does.', es: 'Pasta de dientes, desodorante y cualquier cosa con aroma atrae tanto como la comida.' },
      { en: 'Pack out what you carried in; a campsite that smells like food is a campsite that gets emptied.', es: 'Llévate lo que trajiste: un campamento que huele a comida es un campamento que queda vacío.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  // ── The rest of spec §15.1 ("Expand Advice Catalog Further") ───────────
  // Measured before it was written: 27 of the ~30 hazards §15.1 proposed had no
  // record at all. The four that DID — tick removal, altitude headache, fire
  // making, trekking-pole tip, emergency overnight — are NOT duplicated here,
  // because a second record for a hazard the catalogue already answers is two
  // answers and one of them is out of date.
  //
  // These are the ones a trip actually runs out of: a zip that opened, water
  // that froze, a map that lies about the needle, an animal that helped itself.
  // Almost all of them are self-care, which is exactly what §15.1's remaining
  // list was: field problems with a field answer. The one escalation record is
  // whiteout navigation — being lost in it IS the outcome, and the record has to
  // say stop rather than walk.
  {
    id: 'advice-gear-broken-zipper',
    category: 'gear',
    priority: 44,
    title: { en: 'The Zipper Went', es: 'Se rompió la cremallera' },
    emoji: '🔗',
    applies: { },
    covers: ['Backpack>Pack', 'Shelter>Tent'],
    tags: ['repair', 'gear', 'backpack'],
    summary: { en: 'A split seam or a dead slider closes more trip plans than a storm.', es: 'Una costura abierta o un cursor muerto cierra más planes que una tormenta.' },
    steps: [
      { en: 'A slider that has come off the coil is usually reusable: feed it back on from the bottom with the teeth aligned.', es: 'Un cursor que se ha salido de la espiral suele reutilizarse: vuelva a pasarlo desde abajo con los dientes alineados.' },
      { en: 'A zipper that separates mid-teeth cannot be closed with a slider; the teeth are no longer interlocked.', es: 'Una cremallera que se separa por el centro no se cierra con el cursor: los dientes ya no encajan.' },
      { en: 'Improvised closure: a paperclip or a splint through the slider, or a carabiner as a pull.', es: 'Cierre improvisado: unclip o una férula por el cursor, o un mosquetón como tirador.' },
      { en: 'A pack zipper that will not close is a rain problem: get a liner inside tonight, not tomorrow morning.', es: 'Una mochila que no cierra es un problema de lluvia: mete un bolster esta noche, no mañana por la mañana.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-tent-zipper',
    category: 'gear',
    priority: 43,
    title: { en: 'Tent Zipper Stuck', es: 'Cremallera de la tienda atascada' },
    emoji: '⛺',
    applies: { overnight: true },
    covers: ['Shelter>Tent'],
    tags: ['tent', 'repair', 'sleep'],
    summary: { en: 'A zip that will not open is not a broken zip — it is fabric under tension.', es: 'Una cremallera que no abre no está rota: es tela bajo tensión.' },
    steps: [
      { en: 'Never force it: a slider forced off a coil opens the zip itself.', es: 'Nunca la fuerces: un cursor forzado fuera de la espiral abre la propia cremallera.' },
      { en: 'Slide the fabric from the bottom so the teeth are relaxed, then pull the slider slowly.', es: 'Desplaza la tela desde abajo para relajar los dientes, y luego tira del cursor despacio.' },
      { en: 'Fabric caught in the teeth is the usual cause — free it before touching the slider again.', es: 'La tela atrapada en los dientes es la causa habitual: libérala antes de tocar el cursor otra vez.' },
      { en: 'In the morning, walk the zip open and closed twice. A zip that was forced never works the same again.', es: 'Por la mañana, abre y cierra la cremallera dos veces. Una cremallera forzada nunca vuelve a funcionar igual.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-stove-regulator',
    category: 'gear',
    priority: 44,
    title: { en: 'Stove Regulator Leak', es: 'Fuga en el regulador de la estufa' },
    emoji: '🔥',
    applies: { overnight: true },
    covers: ['Cook & Hydration>Stove', 'Cook & Hydration>Winter Fuel'],
    tags: ['stove', 'fire', 'fuel', 'repair'],
    summary: { en: 'A weeping regulator is a fire risk in a tent and a cold night without dinner.', es: 'Un regulador que gotea es riesgo de fuego en la tienda y una noche fría sin cena.' },
    steps: [
      { en: 'A hiss that continues when the burner is off is a leaking connection or a failed valve seat.', es: 'Un silbido que sigue con el quemador apagado es una conexión floja o un asiento de válvula estropeado.' },
      { en: 'Never light, or even test with a flame, near a leaking fuel connection.', es: 'Nunca enciendas, ni pruebes con llama, cerca de una conexión de combustible con fuga.' },
      { en: 'Shut the canister valve fully and unscrew it slowly to release what is left in the hose.', es: 'Cierra la válvula del bote y desenróscala despacio para soltar lo que quede en la manguera.' },
      { en: 'Cook outside, and give the bottle twenty minutes outside before you put it away.', es: 'Cocina fuera, y deja el bote veinte minutos en el exterior antes de guardarlo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-injury-splinter',
    category: 'injury',
    priority: 45,
    title: { en: 'Splinter, Thorn Or Prick', es: 'Astilla, espina o pincho' },
    emoji: '🤕',
    applies: { },
    covers: ['Essentials>First Aid'],
    tags: ['cut', 'bleeding'],
    summary: { en: 'The pain is not the splinter — it is the one you left in.', es: 'El dolor no es la astilla: es la que te dejaste dentro.' },
    steps: [
      { en: 'Clean the skin first, then use fine tweezers, working along the direction the thing went in.', es: 'Limpia la piel primero y usa pinzas finas, en la dirección en que entró el objeto.' },
      { en: 'Soak the area in warm water for ten minutes: skin swells and most splinters surface on their own.', es: 'Remoja la zona en agua tibia diez minutos: la piel se hincha y la mayoría de las astillas salen solas.' },
      { en: 'A deep splinter or one under a nail goes to a clinic rather than out with tweezers.', es: 'Una astilla profunda o bajo la uña va a clínica, no fuera con pinzas.' },
      { en: 'Redness spreading from the point days later means it is still in there.', es: 'Rojo que se extiende desde el punto días después significa que sigue dentro.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-injury-bee-sting',
    category: 'injury',
    priority: 48,
    title: { en: 'Bee Or Wasp Sting', es: 'Picadura de abeja o avispa' },
    emoji: '🐝',
    applies: { },
    covers: ['Essentials>First Aid'],
    tags: ['bite', 'blister'],
    summary: { en: 'Most stings are a day of itching. A few are a quarter of an hour of airway.', es: 'La mayoría de las picaduras es un día de picor. Algunas son un cuarto de hora de vía aérea.' },
    steps: [
      { en: 'Scrape the sting out if you can see it; a wasp leaves no stinger, so do not dig for one.', es: 'Rasp a la picadura si la ves; un avispero no deja aguijón, así que no caves buscándolo.' },
      { en: 'Cold, not heat: cold compresses, heat spreads the venom.', es: 'Frío, no calor: el frío comprime, el calor extiende el veneno.' },
      { en: 'Anyone with a known allergy carries their own injector, and that is their decision, made before the trip.', es: 'Quien tenga alergia conocida lleva su propio inyector, y esa es su decisión, tomada antes del viaje.' },
      { en: 'Difficulty breathing, swelling of the tongue or throat, or a drop: that is the emergency, and it is minutes not hours.', es: 'Dificultad para respirar, hinchazón de la lengua o la garganta, o una bajada: esa es la emergencia, y son minutos no horas.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-hydration-bladder-leak',
    category: 'hydration',
    priority: 41,
    title: { en: 'The Bladder Is Leaking', es: 'La bolsa de agua pierde' },
    emoji: '🥤',
    applies: { },
    covers: ['Cook & Hydration>Hydration'],
    tags: ['water', 'hydration', 'repair'],
    summary: { en: 'A leak is a nuisance; a bite in the tube on a hot day is the real problem.', es: 'Una fuga es una molestia; un mordisco en la manguera en día caluroso es el problema de verdad.' },
    steps: [
      { en: 'A puncture in the tube is repairable with a link-style connector, or cut out and re-joined with a hose piece.', es: 'Un agujero en la manguera se arregla con un conector de eslabón, o se corta y se empalma con un trozo de manguera.' },
      { en: 'A leaking bite valve is usually the valve itself: a replacement mouthpiece is a two-minute fix.', es: 'Una válvula que escupe suele ser la válvula: cambiar la boquilla son dos minutos.' },
      { en: 'Carry the hose and a connector, not just the bladder: the bladder rarely fails where you can see it.', es: 'Lleva manguera y conector, no solo la bolsa: la bolsa rara vez falla donde se ve.' },
      { en: 'Until it is fixed, keep a second water source: a bladder is a convenience, not a reserve.', es: 'Hasta arreglarla, mantén una segunda fuente de agua: la bolsa es una comodidad, no una reserva.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-hydration-frozen-bottle',
    category: 'cold',
    priority: 42,
    title: { en: 'The Water Is Frozen', es: 'El agua está congelada' },
    emoji: '🧊',
    applies: { cold: { max: 0 } },
    covers: ['Cook & Hydration>Bottle'],
    tags: ['water', 'bottle', 'cold', 'ice'],
    summary: { en: 'Below zero the problem is not thirst, it is that there is no water to drink.', es: 'Bajo cero el problema no es la sed: es que no hay agua para beber.' },
    steps: [
      { en: 'Put the bottle inside your jacket or sleep bag; body heat thaws it far faster than the stove.', es: 'Mete la botella dentro de la chaqueta o el saco: el calor corporal la derrite mucho más rápido que la estufa.' },
      { en: 'Store it upside down with a little air left, so ice forms at the base rather than as a solid block.', es: 'Guárdala boca abajo con un poco de aire, para que el hielo se forme en la base y no como un bloque macizo.' },
      { en: 'Never use an open flame to melt a frozen bottle; the plastic and the fuel do not belong near each other.', es: 'Nunca descongele una botella congelada con llama abierta: el plástico y el combustible no van juntos.' },
      { en: 'A solid block means melt it, not chip it: banging it splits plastic and loses the rest.', es: 'Un bloque macizo se derrite, no se golpea: martillearlo parte el plástico y pierdes el resto.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-hydration-tannins',
    category: 'hydration',
    priority: 38,
    title: { en: 'The Water Tastes Like Tea', es: 'El agua sabe a té' },
    emoji: '🥤',
    applies: { },
    covers: ['Cook & Hydration>Filter'],
    tags: ['water', 'filter', 'hydration'],
    summary: { en: 'Tea-coloured, tannin water is not a problem you need to solve.', es: 'El agua color té, con taninos, no es un problema que necesites resolver.' },
    steps: [
      { en: 'Tannins stain water and make it taste of tea; they do not make it unsafe.', es: 'Los taninos tiñen el agua y le dan sabor a té; no la hacen insegura.' },
      { en: 'If the colour comes from boggy ground with visible peat, still filter it — colour is not a test.', es: 'Si el color viene de turba con musgo visible, filtra igualmente: el color no es una prueba.' },
      { en: 'Activated carbon takes the taste and most of the colour; a cloth filter does neither.', es: 'El carbón activo quita el sabor y casi todo el color; un filtro de tela no quita ninguno.' },
      { en: 'For tea-stained water, a filter plus carbon is a better use of the effort than boiling twice.', es: 'Para agua color té, filtro más carbono es mejor uso del esfuerzo que hervirla dos veces.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-hydration-giardia',
    category: 'hydration',
    priority: 35,
    title: { en: 'Giardia Signs', es: 'Signos de giardiasis' },
    emoji: '💧',
    applies: { },
    covers: ['Cook & Hydration>Filter', 'Essentials>First Aid'],
    tags: ['water', 'hydration', 'filter'],
    summary: { en: 'A week of gut trouble after camping is usually the water, and usually treatable.', es: 'Una semana de problemas digestivos después de acampar suele ser el agua, y suele tener tratamiento.' },
    steps: [
      { en: 'Crampy diarrhoea, gas, nausea, and fatigue starting days after drinking unfiltered water is the pattern.', es: 'Diarrea con cólicos, gases, náuseas y cansancio que empiezan días después de beber agua sin filtrar es el patrón.' },
      { en: 'Start rehydrating immediately: the danger is dehydration, not the infection.', es: 'Empieza a rehidratar de inmediato: el peligro es la deshidratación, no la infección.' },
      { en: 'Drink and filter everything from here on, including the water you brushed your teeth with.', es: 'Bebe y filtra todo a partir de ahora, incluido el agua con la que te lavaste los dientes.' },
      { en: 'Blood in the stool, or signs of dehydration that do not improve, means a doctor rather than self-care.', es: 'Sangre en las heces, o deshidratación que no mejora, significa médico en vez de autocuidado.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-navigation-whiteout',
    category: 'navigation',
    priority: 18,
    title: { en: 'Whiteout Navigation', es: 'Navegación en niebla cerrada' },
    emoji: '🧭',
    applies: { storm: true },
    covers: ['Essentials>Navigation'],
    tags: ['lost', 'map', 'compass', 'trail'],
    summary: { en: 'When you cannot see the next marker, navigation stops and survival starts.', es: 'Cuando no ves la siguiente señal, la navegación se detiene y empieza la supervivencia.' },
    steps: [
      { en: 'Stop. Sit down and stay put unless you are certain of the route — the most common white-out rescue is a party that walked.', es: 'Para. Siéntate y no te muevas salvo que estés seguro de la ruta: el rescate más común en niebla cerrada es de un grupo que caminó.' },
      { en: 'Compass and map first; GPS in a valley with no sky is a battery you cannot afford.', es: 'Primero brújula y mapa; el GPS en un valle sin cielo es una batería que no puedes permitirte.' },
      { en: 'Navigation features — rivers, power lines, ridges — are visible from further away than a trail marker.', es: 'Las referencias de navegación (ríos, líneas eléctricas, crestas) se ven desde más lejos que una señal de sendero.' },
      { en: 'If you are lost and staying put is not safe, SOS: say where you are, when you will move, and where you are going.', es: 'Si estás perdido y quedarse no es seguro, SOS: di dónde estás, cuándo te moverás y hacia dónde vas.' }
    ],
    escalate: {
      sos: true,
      note: {
        en: 'Being lost in a whiteout with a cold night coming is the situation SOS exists for.',
        es: 'Estar perdido en niebla cerrada con una noche fría al Approach es la situación para la que existe el SOS.'
      }
    }
  },
  {
    id: 'advice-navigation-cairn-confusion',
    category: 'navigation',
    priority: 50,
    title: { en: 'Cairns You Cannot Trust', es: 'Hitos en los que no puedes confiar' },
    emoji: '⛰️',
    applies: { },
    covers: ['Essentials>Navigation'],
    tags: ['trail', 'map', 'lost'],
    summary: { en: 'A cairn says somebody was here, not that the path goes there.', es: 'Un hito dice que alguien estuvo aquí, no que el camino vaya por allí.' },
    steps: [
      { en: 'Cairns are directional marks, and the direction changes as the path turns — two cairns can point both ways.', es: 'Los hitos son marcas direccionales y la dirección cambia cuando el camino gira: dos hitos pueden señalar a ambos lados.' },
      { en: 'Look for the worn line through the vegetation, which is the only reliable mark.', es: 'Busca la línea pisada a través de la vegetación, que es la única marca fiable.' },
      { en: 'If the cairns disagree, trust the map, the compass and the time of day over the stones.', es: 'Si los hitos no coinciden, fía más del mapa, la brújula y la hora del día que de las piedras.' },
      { en: 'A cairn field means a summit or a junction, not a fork you have to solve on your own.', es: 'Un campo de hitos significa una cumbre o un cruce, no una bifurcación que tengas que resolver solo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-navigation-false-trail',
    category: 'navigation',
    priority: 42,
    title: { en: 'The False Trail', es: 'El sendero falso' },
    emoji: '🧭',
    applies: { },
    covers: ['Essentials>Navigation'],
    tags: ['lost', 'trail', 'map'],
    summary: { en: 'A used path that goes nowhere is the most common navigation trap there is.', es: 'Un camino usado que no lleva a ningún sitio es la trampa de navegación más común que existe.' },
    steps: [
      { en: 'A trail that is clearly used but does not appear on the map is a dead end or someone else\'s route.', es: 'Un sendero claramente usado que no aparece en el mapa es un callejón sin salida o la ruta de otro.' },
      { en: 'Check the map before you commit: the path you are on may be access to a farm, not the route.', es: 'Revisa el mapa antes de decidir: puede que el camino sea un acceso a una granja, no la ruta.' },
      { en: 'Turn around at the point you are certain of, not at the point you start doubting.', es: 'Da la vuelta en el punto del que estás seguro, no en el punto donde empiezas a dudar.' },
      { en: 'Losing twenty minutes costs a hike; losing two hours in the dark costs a night.', es: 'Perder veinte minutos cuesta una caminata; perder dos horas a oscuras cuesta una noche.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-navigation-declination',
    category: 'navigation',
    priority: 55,
    title: { en: 'Compass Declination', es: 'Declinación de la brújula' },
    emoji: '🧲',
    applies: { },
    covers: ['Essentials>Navigation'],
    tags: ['compass', 'map', 'gps'],
    summary: { en: 'The difference between true and magnetic north is small, and it is never where you expect.', es: 'La diferencia entre el norte verdadero y el magnético es pequeña, y nunca está donde esperas.' },
    steps: [
      { en: 'Declination is the angle between true and magnetic north, and it varies by place AND by year.', es: 'La declinación es el ángulo entre el norte verdadero y el magnético, y varía por lugar Y por año.' },
      { en: 'In Spain it is a few degrees east; in the US it can be 20 degrees west, which is a kilometre of error per hour.', es: 'En España son pocos grados al este; en EE.UU. puede ser 20 al oeste, que es un kilómetro de error por hora.' },
      { en: 'Set your map, or your compass bearing, by the declination printed on it — the needle reads magnetic north only.', es: 'Ajusta el mapa, o el azimut de la brújula, con la declinación impresa: la aguja solo lee el norte magnético.' },
      { en: 'Set the declination again when you change maps, not once for the whole trip: it is per map area.', es: 'Ajusta la declinación otra vez al cambiar de mapa, no una vez para todo el viaje: es por área de mapa.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-animal-porcupine',
    category: 'animal',
    priority: 50,
    title: { en: 'Porcupine Quills', es: 'Púas de puercoespín' },
    emoji: '🐾',
    applies: { },
    covers: ['Cook & Hydration>Food', 'Companion>Dog Gear'],
    tags: ['wildlife', 'dog', 'food'],
    summary: { en: 'Quills do not shoot, they wait — and pulling one brings three more with it.', es: 'Las púas no disparan, esperan: y tirar de una trae tres más.' },
    steps: [
      { en: 'Not barbed, and not poisonous: the danger is working backwards along the way in.', es: 'No son de gancho ni venenosas: el peligro es tirar en sentido contrario a como entraron.' },
      { en: 'Cut around the quill at skin level rather than pulling at the tip, which snaps it off inside.', es: 'Corta alrededor de la púa a nivel de piel en vez de tirar de la punta, que se rompe dentro.' },
      { en: 'Do not cut deeply: a quill base pushed further in is worse than the quill itself. Never leave food out where a porcupine can reach it; the quills are the least of what follows.', es: 'No cortes hondo: una base de púa metida más adentro es peor que la púa. Nunca dejes comida fuera donde un puercoespín pueda alcanzarla: las púas son lo menos de lo que viene después.' },
      { en: 'A dog full of quills is a vet visit: some are around the mouth and throat, and mouth is the one that matters.', es: 'Un perro lleno de púas es visita al veterinario: algunas están en boca y garganta, y la boca es la que importa.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-animal-skunk',
    category: 'animal',
    priority: 55,
    title: { en: 'Skunk Spray', es: 'Spray de mofeta' },
    emoji: '💨',
    applies: { },
    covers: ['Cook & Hydration>Food', 'Sleep>Bag'],
    tags: ['wildlife', 'sleep', 'food'],
    summary: { en: 'The smell is the problem; the eye irritation is the reason to get out of the tent.', es: 'El olor es el problema; la irritación ocular es la razón para salir de la tienda.' },
    steps: [
      { en: 'Do not startle a skunk, and never corner one: it sprays as a last resort and it is rarely a choice.', es: 'No asustes a una mofeta y nunca la acorrales: dispara como último recurso y rara vez es elección.' },
      { en: 'Skunks dig for food; a skunk at camp means the food storage is the problem, not the animal.', es: 'Las mofetas buscan comida; una mofeta en el campamento significa que el problema es la guarda de comida.' },
      { en: 'Tomato juice is folklore; what actually helps is time, ventilation, and washing the kit separately.', es: 'El zumo de tomate es folclore; lo que ayuda es el tiempo, la ventilación y lavar el equipo por separado.' },
      { en: 'Rubber gloves to clear gear, and never put sprayed clothing in the car with you.', es: 'Guantes de goma para limpiar el equipo, y nunca pongas ropa con spray dentro del coche contigo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-animal-bear-storage',
    category: 'animal',
    priority: 45,
    title: { en: 'When The Canister Fails', es: 'Cuando falla el bote' },
    emoji: '🐻',
    applies: { overnight: true },
    covers: ['Cook & Hydration>Food'],
    tags: ['wildlife', 'food', 'sleep'],
    summary: { en: 'A bear that gets into food once will check your camp every night after that.', es: 'Un oso que entra en la comida una vez revisará tu campamento cada noche después.' },
    steps: [
      { en: 'A hung bag is not a locked one: bears work hard at a hung bag when the food is worth it.', es: 'Una bolsa colgada no es una bolsa cerrada: un oso trabaja duro en una colgada cuando la comida lo vale.' },
      { en: 'A hard-sided canister in the right place beats a soft bag every time.', es: 'Un bote rígido bien colocado gana siempre a una bolsa blanda.' },
      { en: 'If a bear has food, you get the tent back first: the tent is what protects the sleep you need to walk out.', es: 'Si un oso tiene comida, recuperas antes la tienda: la tienda es lo que protege el sueño que necesitas para salir.' },
      { en: 'Do not cook, eat or keep anything scented in the tent once an animal has helped itself. Anything still reachable gets moved upwind and re-hung; a repeat visit is the one that gets people hurt.', es: 'No cocines, comas ni guardes nada con aroma en la tienda en cuanto un animal se ha servido. Todo lo que siga accesible se mueve a barlovento y se recolga; una segunda visita es la que hiere a la gente.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-animal-dog-tick',
    category: 'animal',
    priority: 37,
    title: { en: 'Ticks On The Dog', es: 'Garrapatas en el perro' },
    emoji: '🐕',
    applies: { dogComing: true },
    covers: ['Companion>Dog Gear'],
    tags: ['dog', 'wildlife'],
    summary: { en: 'Ticks come off indoors, on the tent floor, and they are looking for the next warm body.', es: 'Las garrapatas se van dentro, en el suelo de la tienda, y buscan el próximo cuerpo caliente.' },
    steps: [
      { en: 'Check the dog twice a day in tick country: inside the ears, the collar line, between the toes, under the tail.', es: 'Revisa al perro dos veces al día en zona de garrapatas: orejas, cuello, entre los dedos, bajo la cola.' },
      { en: 'Twist, do not pull, and use fine tweezers close to the skin; a crushed tick can irritate the bite for weeks.', es: 'Gira, no tires, y usa pinzas finas junto a la piel; una garrapata aplastada puede irritar la picadura semanas.' },
      { en: 'Never use a lighter or oil on it: that makes it regurgitate into the dog.', es: 'Nunca uses mechero ni aceite: eso hace que regurgite dentro del perro.' },
      { en: 'A tick on a dog is a tick on the tent, the bag and the kit — check everything before you unpack.', es: 'Una garrapata en el perro es una garrapata en la tienda, la mochila y el equipo: revísalo todo antes de deshacer.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-emergency-phone-signal',
    category: 'emergency',
    priority: 38,
    title: { en: 'Signalling With A Phone', es: 'Señalar con el móvil' },
    emoji: '📱',
    applies: { },
    covers: ['Essentials>Mobile'],
    tags: ['gps', 'night', 'gear'],
    summary: { en: 'A phone screen flashing is visible much further than a headlamp, and much longer.', es: 'La pantalla de un móvil parpadeando se ve mucho más lejos que un frontal, y mucho más tiempo.' },
    steps: [
      { en: 'Flight mode, full brightness, and point the screen at the search party or the road.', es: 'Modo avión, brillo al máximo y apunta la pantalla hacia quien busca o hacia la carretera.' },
      { en: 'A strobing screen reads as a distress signal; a lit screen reads as a phone.', es: 'Una pantalla parpadeando se lee como señal de socorro; una pantalla encendida se lee como un móvil.' },
      { en: 'Conservation matters more than the signal: if the battery has to last until they find you, lower the brightness.', es: 'La conservación importa más que la señal: si la batería tiene que durar hasta que te encuentren, baja el brillo.' },
      { en: 'Three short, three long, three short is the convention worth practising before you need it.', es: 'Tres cortos, tres largos, tres cortos es la convención que conviene practicar antes de necesitarla.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-emergency-signal-fire',
    category: 'emergency',
    priority: 40,
    title: { en: 'Building A Signal Fire', es: 'Hacer una señal de fuego' },
    emoji: '🔥',
    applies: { overnight: true },
    covers: ['Cook & Hydration>Stove', 'Shelter>Tarp'],
    tags: ['fire', 'stove', 'lighter'],
    summary: { en: 'A fire is only a signal if it burns hot and smokes: three green branches, not a campfire.', es: 'Un fuego solo es señal si arde fuerte y echa humo: tres ramas verdes, no una hoguera.' },
    steps: [
      { en: 'Collect first, light second: a signal fire built after dark with no wood is just smoke.', es: 'Recoge primero, enciende después: una señal construida de noche sin leña es solo humo.' },
      { en: 'Pine resinous wood, split small, burns hot and smokes; wet wood burns cold and steady, which is worse.', es: 'Leña resinosa, partida en trozos pequeños, arde fuerte y humea; la leña mojada arde flojo y constante, que es peor.' },
      { en: 'Green branches add the white smoke that carries at distance — the smoke is seen before the fire.', es: 'Las ramas verdes añaden el humo blanco que llega lejos: el humo se ve antes que el fuego.' },
      { en: 'Build it where it can be seen but is not a wildfire: on a known-safe surface, and never unattended.', es: 'Constrúyelo donde se vea sin provocar un incendio: en superficie segura conocida, y nunca sin vigilar.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-emergency-bivouac',
    category: 'emergency',
    priority: 46,
    title: { en: 'Emergency Bivouac', es: 'Vivac de emergencia' },
    emoji: '⛺',
    applies: { overnight: true },
    covers: ['Shelter>Bivy', 'Sleep>Bag', 'Sleep>Pad'],
    tags: ['shelter', 'cold', 'sleep'],
    summary: { en: 'One bag, one mat, one person: the whole night depends on keeping them off the ground.', es: 'Una funda, una colchoneta, una persona: toda la noche depende de no tocar el suelo.' },
    steps: [
      { en: 'Get everything off the ground: the pad first, then the bag, then whatever else you have.', es: 'Pon todo fuera del suelo: primero la colchoneta, luego la funda, luego lo que tengas.' },
      { en: 'A bivy sack is for getting out of the wind; it is not a substitute for a shelter in rain.', es: 'Un saco de vivac sirve para salir del viento; no sustituye a un refugio bajo la lluvia.' },
      { en: 'If you are wet, get into the bag anyway and deal with the rest in the morning — that is survival maths.', es: 'Si estás mojado, métete en la funda igualmente y ya resolverás por la mañana: eso es aritmética de supervivencia.' },
      { en: 'Keep the stove, the light and the insulation accessible inside the bag; you may need all three at 03:00. If you cannot keep warm in a bivouac, that is an SOS situation — do not plan to tough it out.', es: 'Deja la estufa, la luz y el aislamiento a mano dentro de la funda; puede que los necesites a las 03:00. Si no puedes mantener el calor en un vivac, eso es una situación SOS: no planees aguantar.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-emergency-party-separation',
    category: 'emergency',
    priority: 36,
    title: { en: 'The Party Is Split', es: 'El grupo se ha separado' },
    emoji: '👥',
    applies: { },
    covers: ['Essentials>Navigation', 'Essentials>Mobile'],
    tags: ['lost', 'gps', 'map'],
    summary: { en: 'The rule is decided before it happens, or it is decided badly in the dark.', es: 'La regla se decide antes de que pase, o se decide mal a oscuras.' },
    steps: [
      { en: 'Agree the plan before the hike: nobody out of sight, everyone back at a set time, and what happens next.', es: 'Acordad el plan antes de salir: nadie fuera de vista, todos de vuelta a una hora fija, y qué pasa después.' },
      { en: 'The person who is SURE where the group should be goes there and waits; the others stop, do not search.', es: 'Quien esté SEGURO de dónde debe estar el grupo va allí y espera; los demás se paran, no buscan.' },
      { en: 'A fixed meeting time beats a mobile phone: a phone is dead, cold or out of coverage exactly when it is needed.', es: 'Una hora fija de encuentro gana a un móvil: el móvil está muerto, frío o sin cobertura justo cuando hace falta.' },
      { en: 'Last known location and intended route are what turn a search into a plan.', es: 'La última ubicación conocida y la ruta prevista son lo que convierte una búsqueda en un plan.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-general-cathole',
    category: 'general',
    priority: 62,
    title: { en: 'Cathing And Packing It Out', es: 'Catar y llevártelo' },
    emoji: '🥾',
    applies: { overnight: true },
    covers: ['Cook & Hydration>Food'],
    tags: ['food', 'gear'],
    summary: { en: 'Burrowing it 15–20 cm deep and packing it out is the whole standard, and it is simple.', es: 'Cavar 15–20 cm y llevarse las sobras es todo el estándar, y es sencillo.' },
    steps: [
      { en: '15–20 cm deep and 60–70 m from water, trail and camp: those three numbers are the rule.', es: '15–20 cm de profundidad y a 60–70 m del agua, del sendero y del campamento: esos tres números son la regla.' },
      { en: 'Pack out the paper, every time, even when it feels like the wrong side of a mountain.', es: 'Llévate el papel siempre, incluso cuando parezca el lado equivocado de la montaña.' },
      { en: 'Soap 60–200 m from water, and pack that out too in the same bag.', es: 'Jabón a 60–200 m del agua, y llévate también eso en la misma bolsa.' },
      { en: 'On rock, above the tree line, or on a big group day: use the toilet you were given.', es: 'En roca, por encima del límite arbóreo, o en un día de grupo grande: usa el aseo que te dieron.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-general-bear-bag',
    category: 'general',
    priority: 58,
    title: { en: 'Packing A Bear Bag', es: 'Preparar una bolsa para osos' },
    emoji: '🎒',
    applies: { },
    covers: ['Backpack>Pack', 'Cook & Hydration>Food'],
    tags: ['wildlife', 'food', 'backpack'],
    summary: { en: 'A bag full of food smells like food through any layer, unless you do three specific things.', es: 'Una bolsa llena de comida huele a comida a través de cualquier capa, salvo que hagas tres cosas concretas.' },
    steps: [
      { en: 'Line the bag with the liner: one roll of bin bags in a bear bag does most of the work.', es: 'Forra la bolsa con el plástico: un rollo de bolsas de basura dentro hace casi todo el trabajo.' },
      { en: 'Food goes in the liner, not the bag; odour soaks into fabric and linen carries it for years.', es: 'La comida va dentro del plástico, no de la bolsa; el olor penetra la tela y la ropa interior lo guarda años.' },
      { en: 'Hang it high and downwind, 4 m up and 2 m from the trunk, and re-check it at bedtime.', es: 'Cuélgala alto y a barlovento, 4 m y 2 m del tronco, y revísala otra vez al acostarte.' },
      { en: 'Wash kit and clothing in bear country: the smell of last night is on your hoodie, not in the bag.', es: 'Lava equipo y ropa en zona de osos: el olor de anoche está en tu sudadera, no en la bolsa.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-general-knots',
    category: 'general',
    priority: 54,
    title: { en: 'Two Knots, Properly', es: 'Dos nudos, bien hechos' },
    emoji: '🪢',
    applies: { },
    covers: ['Essentials>Repair', 'Shelter>Stakes', 'Shelter>Tarp'],
    tags: ['repair', 'guy', 'tent'],
    summary: { en: 'A bowline that slips and a taut-line that slips are the two knots worth learning properly.', es: 'Un as de ancla que resbala y un multifilamento que resbala son los dos nudos que conviene aprender bien.' },
    steps: [
      { en: 'Taut-line: mid-length hitch on the tension side only, which is what makes it adjustable and easy to undo.', es: 'Multifilamento: nudo corredizo en el lado de tensión solamente, que es lo que lo hace regulable y fácil de deshacer.' },
      { en: 'Bowline: a fixed loop you can untie after loading, which is why it beats a figure-eight for a rescue line.', es: 'As de ancla: un lazo fijo que puedes deshacer aun cargado, por eso gana a un ocho para una línea de rescate.' },
      { en: 'Wet rope is stronger and slippery: dress every knot you rely on after rain.', es: 'La cuerda mojada es más fuerte y más resbaladiza: refuerza cada nudo del que dependas después de la lluvia.' },
      { en: 'Back up the knot you cannot re-tie in the dark — that is what a short loop of tail cord is for.', es: 'Haz un nudo de seguridad del que no puedas reatar a oscuras: para eso sirve un lazo corto de cordino.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-gear-repair-kit',
    category: 'gear',
    priority: 45,
    title: { en: 'What A Repair Kit Holds', es: 'Qué lleva un kit de reparación' },
    emoji: '🔧',
    applies: { },
    covers: ['Essentials>Repair'],
    tags: ['repair', 'gear'],
    summary: { en: 'Ten items, a fist-sized pouch, and the one that has never needed a shop: tape.', es: 'Diez objetos, un bolsillo, y el que nunca ha necesitado una tienda: la cinta.' },
    steps: [
      { en: 'Ten-metre roll of duct tape and two metres of zinc oxide tape: one fixes gear, the other fixes skin.', es: 'Rollo de diez metros de cinta americana y dos metros de óxido de zinc: una arregla equipo, la otra piel.' },
      { en: 'Ten metres of 2–3 mm cord, a needle, and two or three pins: cord ties things, the needle and pins sew things.', es: 'Diez metros de cordino de 2–3 mm, una aguja y dos o tres alfileres: el cordino ata, la aguja y los alfileres cosen.' },
      { en: 'Two spare zip ties and a small piece of closed-cell mat: the two most improvised repairs in the outdoors.', es: 'Dos bridas y un trozo de colchoneta: las dos reparaciones más improvisadas del exterior.' },
      { en: 'A needle and strong thread repairs a torn pack strap; a staple repairs nothing on a backpack. Pack the pouch where you can reach it with cold hands — inside the top pocket, not the bottom of the bag.', es: 'Aguja e hilo fuerte reparan una correa rota; una grapa no arregla nada en una mochila. Guarda el bolsillo donde puedas cogerlo con las manos frías: en el bolsillo de arriba, no en el fondo.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-injury-cramps',
    category: 'injury',
    priority: 46,
    title: { en: 'Leg Cramp', es: 'Calambre en la pierna' },
    emoji: '🦵',
    applies: { },
    covers: ['Cook & Hydration>Hydration', 'Essentials>First Aid'],
    tags: ['hydration', 'sprain'],
    summary: { en: 'A cramp is a muscle that has been asked for more than it has been given.', es: 'Un calambre es un músculo al que se le ha pedido más de lo que se le ha dado.' },
    steps: [
      { en: 'Stop and stretch the muscle gently: pulling hard on a cramping calf makes it worse.', es: 'Para y estira el músculo con suavidad: tirar fuerte de un gemelo con calambre lo empeora.' },
      { en: 'A cramp that comes with sweat, thirst and heat is usually electrolytes, not just water.', es: 'Un calambre que llega con sudor, sed y calor suele ser electrolitos, no solo agua.' },
      { en: 'Keep walking gently afterwards rather than stopping; a cramp that settles is not a strain.', es: 'Sigue caminando suave después en vez de parar; un calambre que cede no es una distensión.' },
      { en: 'The same cramp in the same muscle every time, or one that lasts over ten minutes, is a doctor.', es: 'El mismo calambre en el mismo músculo cada vez, o uno que dura más de diez minutos, es médico.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
  {
    id: 'advice-heat-sunburn-treatment',
    category: 'heat',
    priority: 44,
    title: { en: 'Sunburn Treatment', es: 'Tratamiento de quemadura solar' },
    emoji: '🧴',
    applies: { heat: { min: 18 } },
    covers: ['Essentials>Sun Protection', 'Clothing>Accessories'],
    tags: ['sun', 'water', 'hydration'],
    summary: { en: 'Cool it, cover it, and keep drinking — sunburn is a burn, and the water part is easy to forget.', es: 'Enfríala, tápala y sigue bebiendo: una quemadura solar es una quemadura, y lo de beber se olvida fácil.' },
    steps: [
      { en: 'Cool water for ten minutes, then a damp cloth: ice and butter are both worse than nothing.', es: 'Agua fresca diez minutos y luego un paño húmedo: hielo y mantequilla son peores que nada.' },
      { en: 'Afterburn lotion or aloe if you have it; the cooling and the drinking are what actually matter.', es: 'Loción paraquemaduras o aloe si la tienes; el enfriar y el beber son lo que de verdad importa.' },
      { en: 'Keep drinking: sunburn pulls fluid to the skin, and dehydration is the part that reaches the hospital.', es: 'Sigue bebiendo: la quemadura lleva líquido a la piel, y la deshidratación es la parte que llega al hospital.' },
      { en: 'Cover the area with clothing, because the next hour of sun does most of the damage. Blistering, fever, or vomiting means it is not a sunburn any more — that is the emergency record, not this one.', es: 'Cubre la zona con ropa, porque la siguiente hora de sol hace la mayor parte del daño. Ampollas, fiebre o vómitos significa que ya no es una quemadura solar: ese es el registro de emergencia, no este.' }
    ],
    escalate: { sos: false, note: { en: '', es: '' } }
  },
];

/** ONE ordering + ONE split for both advice scopes, so "All advice" and
 *  "For this trip" can never disagree about which band a record belongs in or
 *  what the list order is. Priority first (emergency band 1–30, tips 35–70),
 *  then id as the stable tiebreak. */
function _sortAndSplitAdvice(records) {
  var sorted = (records || []).slice().sort(function (a, b) {
    var pa = a.priority !== undefined ? a.priority : 999;
    var pb = b.priority !== undefined ? b.priority : 999;
    if (pa !== pb) return pa - pb;
    return (a.id || '').localeCompare(b.id || '');
  });

  var tips = [];
  var emergency = [];
  for (var j = 0; j < sorted.length; j++) {
    var rec = sorted[j];
    if (rec.escalate && rec.escalate.sos) {
      emergency.push(rec);
    } else {
      tips.push(rec);
    }
  }

  return { tips: tips, emergency: emergency };
}

function _mergeHelperContext(draft, context) {
  var ctx = resolveHelperContext();
  if (context && typeof context === 'object') {
    for (var k in context) { ctx[k] = context[k]; }
  }
  if (draft && typeof draft === 'object') {
    for (var k2 in draft) { ctx[k2] = draft[k2]; }
  }
  return ctx;
}

function pickHelperAdviceForTrip(draft, context) {
  var ctx = _mergeHelperContext(draft, context);

  var applicable = [];
  for (var i = 0; i < HELPER_ITEMS.length; i++) {
    if (helperAdviceApplies(HELPER_ITEMS[i], ctx)) applicable.push(HELPER_ITEMS[i]);
  }

  return _sortAndSplitAdvice(applicable);
}

/** EVERY record, ungated. This is what the panel's "All advice" scope shows.
 *  It exists because the trip picker above FILTERS: a reader who chooses
 *  "All advice" over "For this trip" is asking for the records the trip's
 *  conditions excluded (winter advice on a summer hike, dog advice on a solo
 *  trip), and no amount of re-filtering the trip set can produce them. */
function pickAllHelperAdvice() {
  return _sortAndSplitAdvice(HELPER_ITEMS);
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
  // `dog` is the dog's own records; `pet` is everything the app has no species
  // flag for (cats, rabbits, guinea pigs). Two chips rather than one because
  // they answer different animals: a dog card on a cat's chip is the conflation
  // this tranche exists to end — and a card reachable by NO chip is invisible,
  // which is what the reach gate below catches.
  { id: 'dog', emoji: '🐕', tags: ['dog'] },
  { id: 'pet', emoji: '🐾', tags: ['cat', 'smallpet'] },
  { id: 'firstAid', emoji: '🤕', tags: ['bleeding', 'blister', 'sprain', 'cut', 'bite'] },
  { id: 'nav', emoji: '🧭', tags: ['lost', 'gps', 'map', 'compass', 'trail'] },
  { id: 'rain', emoji: '🌧️', tags: ['rain', 'wet', 'stream', 'river'] },
  { id: 'cold', emoji: '❄️', tags: ['cold', 'freeze', 'hypothermia', 'ice'] },
  { id: 'water', emoji: '💧', tags: ['water', 'hydration', 'filter', 'bottle'] },
  // Two chips the activity tranches made necessary. Measured on a 3-day cold
  // cycling trip (160 records): 71 of them — 44% — were reachable by NO chip,
  // and 47 of those were `gear`, which is to say the entire cycling set. The
  // crossing chips answered "what went wrong" but nothing answered "what broke",
  // so a flat tyre or a tacoed wheel was reachable only by typing. `bike` and
  // `camp` between them add 64 records the row could not reach before.
  //
  // `camp` is `sleep` + `night` rather than a new tag: those are the tags the
  // overnight records already carried, and a chip that matches nothing is worse
  // than no chip. The glyph is a bed, not the tent glyph — ⛺ belongs to
  // `shelter`, and two chips sharing a glyph is the collision the emoji audit
  // cannot see.
  { id: 'bike', emoji: '\uD83D\uDEB2', tags: ['bike'] },
  { id: 'camp', emoji: '\uD83D\uDECC', tags: ['sleep', 'night'] }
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
  'sun', 'sleep', 'food', 'gear', 'repair', 'bike', 'night', 'wildlife',
  // `storm` and `wind` arrived with the activity tranches. They have no chip of
  // their own — a storm record is reached from the Shelter or Rain/Wet chip by
  // its other tags — but they are what the search field matches on, and calling
  // a lightning record "shelter" because that is the only tag in the vocabulary
  // would describe the wrong thing.
  'storm', 'wind',
  // The pet tranche. `poison`, `heat`, `season` and `insects` were already being
  // carried by the dog poisoning / heat-stroke / processionary records before
  // the vocabulary listed them — the record-contract test was failing on five
  // tags that no chip could ever match. They are honest descriptions of those
  // records (what was eaten, how hot it is, when the nests are out), so the
  // vocabulary is where they belong. `cat` and `smallpet` are names, not
  // symptoms: they are what makes a search for "cat" or "rabbit" reach the
  // right card. The `dog` chip does NOT claim them — a cat card is not a dog
  // card, and a chip that lumps them together is the conflation this tranche is
  // trying to end.
  'poison', 'heat', 'season', 'insects', 'cat', 'smallpet'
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

// ── Activity pills ───────────────────────────────────────────────────────
// The filter bar's THIRD vocabulary, and the only one that speaks the app's own
// activity words instead of the advice's: "which activity am I doing?" answered
// from the canonical four (`GearKit.ACT_ID_LABELS` — hiking / walk / running /
// cycling, the ids the Trip Designer stores).
//
// `keys` are the RECORD stems each pill answers for, and that mapping is the
// whole reason this table lives HERE and not in the panel. The records are
// written in stems (`applies.activity: ['hike']`, `['bike']`) while the app's
// vocabulary is ids, and the first draft of this row asked for `hiking` and
// `cycling` against records declaring `hike` and `bike` — so three of the four
// pills could never match a record, and the fourth ("Walk") matched only the 12
// walk-stem records while hiding every other activity. Two vocabularies, one
// translation table, declared next to the records it reads.
//
// The glyphs are `GearKit.ACT_BASE_ICONS` — the same four the rest of the app
// draws for these activities — carried as data rather than looked up, so the
// row renders the same in a host that has not loaded the gear engine.
//
// `keys` MAY carry extra spellings ('hike' and 'hiking'), and the test refuses a
// record token that no pill claims, or that two pills claim: the mapping is a
// partition, so a pill cannot be dead and a record cannot be unreachable.
var HELPER_ACTIVITIES = [
  { id: 'hiking', emoji: '\uD83C\uDFD4\uFE0F', keys: ['hike', 'hiking'] },
  { id: 'walk', emoji: '\uD83D\uDEB6', keys: ['walk', 'walking'] },
  { id: 'running', emoji: '\uD83C\uDFC3', keys: ['run', 'running'] },
  { id: 'cycling', emoji: '\uD83D\uDEB4', keys: ['bike', 'cycling'] }
];

/** The record stems one activity pill answers for, or null for an id this table
 *  does not publish (fail closed, like the panel's `_issueTags`). */
function helperActivityKeys(activityId) {
  for (var i = 0; i < HELPER_ACTIVITIES.length; i++) {
    if (HELPER_ACTIVITIES[i].id === activityId) return HELPER_ACTIVITIES[i].keys || [];
  }
  return null;
}

/** Does a record survive the selected activity pill? `''` / `'all'` keeps
 *  everything; an unknown id keeps NOTHING (a pill whose id drifted must show an
 *  empty list the test catches, not the whole catalogue).
 *
 *  An exact token match against `keys` — deliberately NOT `helperActivityMatches`,
 *  which runs the OTHER direction: it asks whether a TRIP's label satisfies a
 *  record, and it resolves 'walk' to the `hike` key (walking is one of hiking's
 *  aliases). Used here it would make the Walk pill claim every hike record. */
function helperAdviceMatchesActivity(advice, activityId) {
  if (!activityId || activityId === 'all') return true;
  var keys = helperActivityKeys(activityId);
  if (!keys) return false;
  if (!advice) return false;
  var have = (advice.applies && advice.applies.activity) || [];
  if (!Array.isArray(have)) return false;
  for (var i = 0; i < have.length; i++) {
    if (keys.indexOf(String(have[i] == null ? '' : have[i]).toLowerCase()) >= 0) return true;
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
 *  existing pill row), issue chip, the activity pill and the urgency toggle.
 *  Search stays in the panel because it matches RENDERED text, which is a locale
 *  question. */
function helperAdvicePasses(advice, filters) {
  filters = filters || {};
  if (filters.category && filters.category !== 'all' && advice.category !== filters.category) return false;
  if (filters.issue && !helperAdviceMatchesIssue(advice, filters.issue)) return false;
  if (filters.activity && !helperAdviceMatchesActivity(advice, filters.activity)) return false;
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
// Narrow on purpose: eleven locations, each asking two to eleven questions.
// Every extra branch is one more place a frightened reader drops out, and a
// symptom that cannot be named in three words is a symptom nobody clicks.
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
        // Altitude joins the dehydration/heat answers: at height the headache IS
        // the first symptom, and both altitude records were unreachable.
        records: ['advice-heat-exhaustion', 'advice-cold-hypothermia', 'advice-hydration-shortage',
          'activity-hike-altitude-headache', 'activity-hike-acclimatization']
      },
      {
        id: 'confused',
        // Confusion is the escalation, so heat stroke and altitude sickness lead
        // this leaf — they are the two "this is now an emergency" versions of the
        // ordinary heat/dehydration answers.
        records: ['activity-hike-heat-stroke', 'advice-heat-exhaustion', 'advice-heat-shade-rest',
          'advice-hydration-shortage', 'activity-hike-altitude-sickness', 'activity-run-heat-stroke',
          'activity-hike-hypothermia-wet']
      },
      // Sunburnt face and neck: the catalogue has a sunburn record, and it was
      // reachable from no question at all.
      {
        id: 'sunburn',
        records: ['advice-heat-sunburn-treatment', 'advice-heat-shade-rest',
          'closet-essentials-sun-protection-1', 'closet-clothing-accessories-1',
          'closet-clothing-accessories-2']
      },
      // A fever after a tick bite is the one symptom that has to leave the panic
      // path for a "get medical help" answer: `activity-hike-tick-illness` was in
      // the catalogue with no question pointing at it.
      {
        id: 'fever',
        records: ['activity-hike-tick-illness', 'advice-hydration-contaminated',
          'advice-heat-sunburn-treatment']
      },
      // A fall onto the head on foot. The bike branch already asks "I crashed"
      // (helmet impact, head injury); this is the same question without a bike.
      {
        id: 'knocked',
        records: ['activity-run-fall-head', 'advice-injury-cut']
      }
    ]
  },
  {
    id: 'torso',
    emoji: '\u2764\uFE0F',
    symptoms: [
      { id: 'chestPain', records: ['advice-emergency-sos'] },
      // Heat cycle and heat pace join the nausea answer: both are the "I feel
      // wrong in the heat, how do I keep going" records a walker/runner asks for.
      { id: 'nausea', records: ['advice-heat-exhaustion', 'advice-hydration-shortage',
        'activity-hike-heat-cycle', 'activity-run-heat-pace'] },
      {
        id: 'stomach',
        records: ['advice-hydration-contaminated', 'advice-hydration-shortage', 'advice-injury-side-stitch']
      },
      // What am I WEARING, and is it enough. The damp shell, the static camp
      // layer and the clothes slept in had no question at all — the layering
      // half of the catalogue was browse-only.
      {
        id: 'layers',
        records: ['activity-hike-layering', 'closet-clothing-active-layer-1', 'closet-clothing-static-1',
          'closet-clothing-shell-1', 'closet-sleep-top-1', 'closet-sleep-top-2']
      }
    ]
  },
  {
    id: 'limbs',
    emoji: '\uD83E\uDDB5',
    symptoms: [
      { id: 'sprain', records: ['advice-injury-sprain-ankle'] },
      {
        id: 'cantWalk',
        records: ['advice-emergency-sos', 'advice-injury-sprain-ankle', 'advice-emergency-unplanned-overnight',
          'activity-hike-ankle-sprain-remote', 'activity-walk-unable-continue', 'activity-walk-stranded',
          'advice-emergency-bivouac']
      },
      // A splinter is a puncture, not a graze, but it is the same "something
      // broke my skin" question and its record had no question at all.
      { id: 'cut', records: ['advice-injury-cut', 'advice-injury-splinter', 'activity-run-fall'] },
      // `bite` covers the whole "teeth or stinger" family, not just snakes: a
      // bee sting and a dog bite both present as "something bit me", and both
      // records existed with no question pointing at them.
      {
        id: 'bite',
        records: ['advice-animal-snake-bite', 'activity-wildlife-dog-attack', 'advice-injury-bee-sting',
          'activity-wildlife-guard-dogs']
      },
      { id: 'cramp', records: ['advice-injury-cramps', 'advice-hydration-shortage', 'closet-sleep-bottoms-2'] },
      // Gloves: two records about a cold or missing pair, and the cold-hands
      // activity record — none had a question.
      {
        id: 'hands',
        records: ['closet-clothing-gloves-1', 'closet-clothing-gloves-2', 'activity-hike-cold-hands']
      },
      // Overuse, not injury: the whole prevention half of the catalogue (knee
      // tracking, IT band, downhill load, running form) was browse-only.
      {
        id: 'knee',
        records: ['advice-injury-runners-knee', 'activity-run-runners-knee', 'activity-hike-knee-overuse',
          'activity-hike-downhill-knee', 'activity-bike-knee-overuse', 'activity-run-it-band',
          'activity-walk-joint-impact', 'activity-run-form-cadence']
      },
      {
        id: 'shin',
        records: ['activity-run-shin-splints', 'activity-hike-achilles']
      },
      // A tick ON the reader, not on the dog. The daily check, the repellent and
      // the illness record are three answers to three moments, and the dog
      // branch must not own them.
      {
        id: 'tickOnMe',
        records: ['activity-hike-tick-check', 'activity-hike-insect-repellent', 'activity-hike-tick-illness']
      }
    ]
  },
  {
    id: 'feet',
    // \uD83D\uDC63 is footprints; the first version shipped \uD83D\uDC23 (a
    // hatching chick), which read as a baby bird beside "Feet".
    emoji: '\uD83D\uDC63',
    symptoms: [
      { id: 'blister', records: ['advice-injury-blister', 'closet-clothing-socks-1'] },
      { id: 'rub', records: ['advice-injury-blister', 'closet-clothing-bottoms-2'] },
      { id: 'wetFeet', records: ['closet-clothing-socks-1', 'advice-cold-hypothermia',
        'closet-clothing-bottoms-1'] },
      // Fit is the question behind nine records: break-in, sock and liner, toe
      // box, arch support, the shoe that is done, the boot that failed.
      {
        id: 'fit',
        records: ['advice-gear-boot-failure', 'activity-hike-boot-breakin', 'activity-hike-sock-liner',
          'activity-hike-trail-runner-fit', 'activity-walk-blister-prevention', 'activity-walk-arch-support',
          'activity-run-shoe-mileage', 'activity-run-shoe-width', 'activity-hike-foot-care-kit',
          'activity-hike-ankle-balance']
      }
    ]
  },
  // The companion animal, under ONE location (user request 2026-10-18: the pet
  // branch is a companion-pet branch, and it asks about the pet's whole day).
  //
  // The catalogue's pet records are written for a dog (`Companion>Dog Gear`),
  // and every leaf here points at those records ONLY — a human-advice fallback
  // would make the location answerable on a trip with no pet, which is exactly
  // how a dead-end "Companion pet" button gets offered. `triageLocationAnswers`
  // therefore keeps the whole location off a pet-less trip.
  //
  // Shape follows the pet's day, not the record list: gut → wound → legs →
  // coat → night → lost → heat → trail manners.
  {
    id: 'companionPet',
    emoji: '\uD83D\uDC3E',
    symptoms: [
      { id: 'vomit', records: ['advice-animal-dog-vomit'] },
      { id: 'diarrhea', records: ['advice-animal-dog-diarrhea'] },
      // Bitten by a snake, or hurt on the trail. The paw record stays on `lame`,
      // where the limping reader looks for it, and the plain `advice-injury-cut`
      // stays on the human limbs question.
      { id: 'wound', records: ['advice-animal-dog-snake', 'activity-hike-dog-injury-trail'] },
      { id: 'lame', records: ['advice-animal-dog-paw'] },
      { id: 'tick', records: ['advice-animal-dog-tick'] },
      { id: 'night', records: ['activity-night-dog-distress', 'closet-companion-dog-sleep-2'] },
      // Pet leaves point at PET records only: "my pet is separated" answered by
      // a human-navigation record would be an answer about the wrong animal.
      { id: 'separated', records: ['advice-animal-dog-separated'] },
      { id: 'hot', records: ['advice-animal-dog-heat'] },
      // The three the visible-injury branch could not answer (user request
      // 2026-10): what the dog ATE, the collapse that follows the heat, and the
      // processionary contact. `poisoned` leads with the poisoning record and
      // carries the caterpillar beside it — a dog that has been in a pine line
      // has, technically, eaten something toxic.
      // No `advice-animal-dog-vomit` in this leaf: it is on the trip's own list
      // whenever a dog is coming, so naming it made `triageMatch` answer from the
      // trip and short-circuit the catalogue — "my dog ate chocolate" came back
      // with the general vomiting card. The poisoning record covers the vomiting.
      { id: 'poisoned', records: ['advice-animal-dog-poisoning', 'advice-animal-caterpillar'] },
      { id: 'caterpillar', records: ['advice-animal-caterpillar', 'advice-animal-dog-poisoning'] },
      // PET records only — `advice-emergency-sos` must NOT appear here: it is on
      // every trip's list, so naming it would make this whole location answerable
      // on a trip with no pet (the dead-end button the branch was built to
      // avoid). The heat-stroke record carries its own SOS escalation.
      { id: 'collapse', records: ['advice-animal-dog-heatstroke', 'advice-animal-dog-heat'] },
      // Everything about the pet that is not an emergency: trail manners, the
      // paws on rough ground, where it sleeps and the cold night beside it.
      {
        id: 'paws',
        records: ['activity-hike-dog-paw-trail', 'activity-hike-dog-leash-trail',
          'activity-night-dog-sleeping', 'closet-companion-dog-sleep-1']
      },
      // ── Cats and small pets (user request 2026-10: "a matching emergency card
      //    for cats and small pets alongside the dog records"). Deliberately
      //    LABELLED by animal: the trip carries one pet flag and no species, so
      //    the branch cannot know which animal came and the reader has to be
      //    able to tell at a glance which questions are theirs. A dog owner
      //    reads "Cat straining" and moves on; a cat owner is not handed the
      //    dog's vomiting card as the answer to a blocked bladder.
      { id: 'catBlocked', records: ['advice-animal-cat-blocked'] },
      { id: 'catEating', records: ['advice-animal-cat-not-eating'] },
      { id: 'catLost', records: ['advice-animal-cat-lost'] },
      { id: 'stasis', records: ['advice-animal-smallpet-stasis'] },
      { id: 'smallHot', records: ['advice-animal-smallpet-heat'] }
    ]
  },
  {
    id: 'camp',
    emoji: '\u26FA',
    symptoms: [
      { id: 'leak', records: ['advice-rain-tent-leakage', 'advice-gear-tent-sleep-leak', 'advice-rain'] },
      { id: 'pole', records: ['advice-gear-tent-pole', 'advice-wind-guyline'] },
      { id: 'wind', records: ['advice-wind-shelter', 'advice-wind-guyline', 'advice-storm-lightning',
        'advice-wind-ridges'] },
      { id: 'noShelter', records: ['advice-storm-shelter', 'advice-wind-shelter',
        'advice-emergency-unplanned-overnight', 'advice-emergency-bivouac'] },
      // Something with teeth got into the food. The wildlife-in-camp records
      // existed with no question pointing at them (porcupine quills, a bear at
      // the food, a skunk) — and this is the location a camper already picks.
      {
        id: 'animal',
        records: ['advice-animal-bear-storage', 'activity-wildlife-bear-food', 'advice-general-bear-bag',
          'advice-animal-porcupine', 'advice-animal-skunk', 'advice-animal-wildlife']
      },
      // The coldest night of a trip had no question either: the record set is
      // about the SLEEPING system (bag boost, tent insulation, a frozen bottle),
      // which is what a camper can still fix at 2am.
      {
        id: 'cold',
        records: ['advice-cold-tent-insulation', 'advice-cold-sleeping-bag-boost',
          'advice-hydration-frozen-bottle', 'activity-night-temperature-drop',
          'activity-night-bag-too-cold', 'closet-sleep-top-1', 'closet-sleep-bottoms-1',
          'closet-sleep-top-2', 'closet-clothing-static-1', 'activity-pitch-bivy-site']
      },
      // Pitching the thing: site, footprint, stakes, tarp shapes, the wind
      // orientation and the night the stakes were torn out. A dozen records
      // about the same ten minutes of a trip, reachable from no question.
      {
        id: 'tent',
        records: ['activity-pitch-site-choice', 'activity-pitch-tent-footprint',
          'activity-pitch-tarp-shapes', 'activity-pitch-tarp-ridgeline', 'activity-pitch-stake-angle',
          'activity-pitch-orientation', 'activity-pitch-snow-stakes', 'activity-pitch-torn-out-stakes',
          'activity-pitch-tarp-collapse', 'activity-pitch-groundsheet-condensation',
          'closet-shelter-groundsheet-1', 'advice-gear-tent-zipper']
      },
      // The night, once the tent is up: too warm, too damp, too noisy, or the
      // mat went flat. None of these are emergencies, which is why no other
      // branch answered them.
      {
        id: 'sleep',
        records: ['activity-night-cant-sleep', 'activity-night-noises', 'activity-night-bag-too-warm',
          'activity-night-bag-damp', 'activity-night-pad-leak', 'closet-sleep-accessories-1',
          'closet-sleep-accessories-2']
      },
      // The stove and the pot: lighting it, the regulator, fuel that will not
      // pressurize in the cold, one pot for everything, food spoiling in the
      // heat, and where it is safe to light.
      {
        id: 'cook',
        records: ['advice-gear-stove-light', 'advice-gear-stove-regulator',
          'closet-cook-hydration-winter-fuel-1', 'closet-cook-hydration-cookware-1',
          'closet-cook-hydration-cookware-2', 'closet-cook-hydration-food-1',
          'activity-pitch-stove-site', 'activity-pitch-stove-windscreen', 'advice-general-fire-making']
      },
      { id: 'toilet', records: ['advice-general-cathole'] }
    ]
  },
  // Weather that arrives rather than weather you planned for. Separate from
  // `camp` because the question is not "my tent is being flattened" — it is
  // "the sky changed and we are on a ridge": lightning, a tarp going, a walk
  // that has to turn around. `triageLocationAnswers` hides it on a calm trip,
  // since every leaf is gated on storm/wind conditions.
  {
    id: 'storm',
    emoji: '\u26A1',
    symptoms: [
      {
        id: 'lightning',
        records: ['activity-weather-lightning-ridge', 'activity-weather-lightning-bike',
          'activity-weather-lightning-struck', 'advice-storm-lightning']
      },
      {
        id: 'wind',
        records: ['advice-wind-shelter', 'activity-pitch-torn-out-stakes', 'activity-pitch-tarp-collapse']
      },
      {
        id: 'turned',
        records: ['activity-walk-weather-turn', 'advice-storm-shelter', 'advice-storm-lightning',
          'activity-hike-hypothermia-wet']
      }
    ]
  },
  {
    id: 'nav',
    emoji: '\uD83E\uDDED',
    symptoms: [
      {
        id: 'lost',
        records: ['advice-navigation-lost', 'advice-navigation-wrong-turn', 'advice-navigation-false-trail',
          'advice-navigation-blocked', 'advice-navigation-cairn-confusion']
      },
      { id: 'gps', records: ['advice-navigation-gps-dead', 'advice-navigation-lost',
        'advice-navigation-declination'] },
      {
        id: 'whiteout',
        records: ['advice-navigation-lost', 'advice-wind-ridges', 'advice-navigation-overgrown',
          'advice-navigation-whiteout']
      },
      { id: 'atNight', records: ['advice-emergency-lost-at-night', 'advice-night-headlamp', 'activity-night-no-light'] },
      // Two holes a panicking reader falls into and no question covered: no way
      // to call for help, and a group that has come apart.
      { id: 'signal', records: ['advice-emergency-phone-signal', 'advice-emergency-signal-fire'] },
      { id: 'separated', records: ['advice-emergency-party-separation', 'advice-emergency-signal-fire'] },
      // A river is a navigation decision, not only a water one: where to cross,
      // with a pack, and what to do when it takes someone.
      {
        id: 'crossing',
        records: ['activity-hike-stream-crossing', 'advice-rain-stream-crossings',
          'activity-weather-river-crossing', 'activity-hike-cold-water', 'activity-hike-swept-away',
          'activity-weather-falling-water']
      },
      // Ground that decides the day: scree, loose rock on a descent, mud, and the
      // two bike handling questions that are really about the same surface.
      {
        id: 'terrain',
        records: ['activity-hike-scree', 'activity-hike-loose-rock', 'activity-weather-muddy-trail',
          'activity-bike-descent-speed', 'activity-bike-cornering']
      },
      {
        id: 'weatherTurn',
        records: ['activity-walk-weather-turn', 'activity-hike-hypothermia-wet',
          'advice-emergency-bivouac']
      }
    ]
  },
  {
    id: 'water',
    emoji: '\uD83D\uDCA7',
    symptoms: [
      { id: 'runningOut', records: ['advice-hydration-shortage', 'advice-heat-extra-water',
        'advice-hydration-finding-water', 'activity-bike-hydration', 'activity-hike-hydration-cadence',
        'activity-night-thirst'] },
      // "Water looks bad" answers the taste/appearance question too (tannins,
      // giardia), which had no route into the tree.
      {
        id: 'suspect',
        records: ['advice-hydration-contaminated', 'advice-gear-filter-clog', 'advice-hydration-tannins',
          'advice-hydration-giardia']
      },
      {
        id: 'filter',
        records: ['advice-gear-filter-clog', 'advice-hydration-bladder-leak', 'advice-hydration-contaminated',
          'advice-hydration-finding-water', 'advice-hydration-frozen-bottle']
      }
    ]
  },
  // The BIKE location arrived with the cycling tranche, and it is the triage
  // tree's first location that is about a machine rather than a body. It earns
  // its place because the failure it answers is the one where the trip's own
  // shape decides the answer: a broken bike is repairable, walkable or a
  // pickup, and on a cycling trip those records are exactly what the panel has.
  // `triageLocationAnswers` hides it on every other trip, because all of its
  // leaves are `activity: ['bike']`.
  {
    id: 'bike',
    emoji: '\uD83D\uDEB2',
    symptoms: [
      {
        id: 'noBrakes',
        records: ['activity-bike-brake-failure', 'activity-bike-brake-pad-wear', 'activity-bike-brake-wet',
          'activity-bike-brake-squeal']
      },
      {
        id: 'tyre',
        records: ['activity-bike-tyre-boot', 'activity-bike-blowout', 'advice-gear-bike-puncture', 'activity-bike-tire-failure-remote']
      },
      {
        id: 'chain',
        records: ['activity-bike-broken-chain-repair', 'activity-bike-chain-jammed', 'advice-gear-bike-chain',
          'activity-bike-chain-snapped-remote', 'activity-bike-chain-spokes']
      },
      {
        id: 'crashed',
        severity: ['shakenUp', 'notRight'],
        records: ['activity-bike-head-injury', 'activity-bike-road-rash', 'activity-bike-helmet-impact',
          'activity-bike-descent-crash'],
        bySeverity: {
          shakenUp: ['activity-bike-helmet-impact', 'activity-bike-head-injury', 'activity-bike-road-rash'],
          notRight: ['activity-bike-head-injury', 'activity-bike-helmet-impact', 'activity-bike-road-rash']
        }
      },
      // The maintenance half of the bike catalogue: the gearing, the wheel, the
      // cockpit, the battery, the body on the bike, the ride, and what to do
      // when it cannot be fixed where it broke. Forty records had no question.
      {
        id: 'drivetrain',
        records: ['activity-bike-shifting-issues', 'activity-bike-hanger-bent',
          'activity-bike-hanger-shifting', 'activity-bike-shift-cable', 'activity-bike-stuck-gear',
          'activity-bike-cassette-wear', 'activity-bike-chain-lube', 'activity-bike-chain-suck',
          'activity-bike-chain-drop', 'activity-bike-drivetrain-seizure', 'activity-bike-gearing-too-hard']
      },
      {
        id: 'wheel',
        records: ['activity-bike-broken-spoke', 'activity-bike-rim-dent', 'activity-bike-wheel-collapse',
          'activity-bike-tacoed-wheel', 'activity-bike-valve-damage', 'activity-bike-valve-torn',
          'activity-bike-tire-failure-remote']
      },
      {
        id: 'controls',
        records: ['activity-bike-crank-loose', 'activity-bike-pedal-failure',
          'activity-bike-pedal-bearing', 'activity-bike-bar-stem-loose', 'activity-bike-cockpit-failure',
          'activity-bike-headset', 'activity-bike-saddle-slip', 'activity-bike-seatpost-drop',
          'activity-bike-cleat-stuck', 'activity-bike-cleat-position', 'activity-bike-cleat-hot-foot',
          'activity-bike-clipless-practice']
      },
      {
        id: 'body',
        records: ['activity-bike-saddle-sore', 'activity-bike-infected-saddle-sore',
          'activity-bike-knee-overuse', 'activity-bike-chamois-care', 'activity-bike-heat-exhaustion',
          'activity-bike-heat-illness']
      },
      {
        id: 'power',
        records: ['activity-bike-ebike-dead', 'activity-bike-ebike-remote', 'activity-bike-pump-dead',
          'activity-bike-night-lights']
      },
      {
        id: 'riding',
        records: ['activity-bike-speed-wobble', 'activity-bike-pace-line',
          'activity-bike-group-communication']
      },
      {
        id: 'stranded',
        records: ['activity-bike-stranded', 'activity-bike-breakdown-far', 'activity-bike-tacoed-ride',
          'activity-bike-tyre-blowout-remote', 'advice-emergency-bivouac']
      }
    ]
  },
  // The KIT location: the gear that fails, complained about by the object. It is
  // the last location on purpose — a panicking reader rarely starts here — but
  // it is what keeps the maintenance records answerable instead of asking the
  // reader to know that "drivetrain" lives under a category pill.
  {
    id: 'gear',
    emoji: '\uD83D\uDEE0\uFE0F',
    symptoms: [
      {
        id: 'pack',
        records: ['advice-gear-torn-pack', 'advice-gear-backpack-belt', 'advice-gear-buckle-snap',
          'advice-gear-trekking-pole']
      },
      {
        id: 'light',
        records: ['advice-gear-headlamp', 'activity-night-headlamp', 'activity-night-repair',
          'activity-night-phone', 'activity-bike-night-lights']
      },
      {
        id: 'zipper',
        records: ['advice-gear-broken-zipper', 'advice-gear-tent-zipper']
      },
      {
        id: 'tools',
        records: ['advice-gear-repair-kit', 'activity-bike-tool-kit', 'activity-bike-multitool-repairs',
          'activity-hike-foot-care-kit', 'advice-general-knots']
      }
    ]
  }
];

// ── Triage glyphs ───────────────────────────────────────────────────────────
//
// The location nodes carry their own `emoji`; the QUESTIONS inside them did not,
// so steps two and three rendered as bare words while step one had pictures
// (user request 2026-10-18: "add more emojis across the whole triage"). The map
// is keyed `location/symptom` rather than adding a field to 70-odd inline nodes
// because the same symptom id means different things in different branches —
// `wind` is a tent problem in `camp` and a storm problem in `storm`, and a flat
// id-keyed lookup would draw both with the same glyph.
//
// A missing entry is NOT an error: `triageSymptomEmoji` returns '' and the
// option renders without a glyph, so adding a symptom can never break the tree.
var HELPER_TRIAGE_SYMPTOM_EMOJI = {
  'head/bleeding': '🩸',
  'head/headache': '🤕',
  'head/confused': '😵',
  'head/sunburn': '☀️',
  'head/fever': '🌡️',
  'head/knocked': '🧠',

  'torso/chestPain': '💔',
  'torso/nausea': '🤢',
  'torso/stomach': '🤮',
  'torso/layers': '🧥',

  'limbs/sprain': '🦶',
  'limbs/cantWalk': '🦽',
  'limbs/cut': '🩹',
  'limbs/bite': '🐍',
  'limbs/cramp': '⚡',
  'limbs/hands': '🧤',
  'limbs/knee': '🦵',
  'limbs/shin': '🦴',
  'limbs/tickOnMe': '🕷️',

  'feet/blister': '🩹',
  'feet/rub': '🧦',
  'feet/wetFeet': '💧',
  'feet/fit': '👟',

  'companionPet/vomit': '🤮',
  'companionPet/diarrhea': '💩',
  'companionPet/wound': '🩹',
  'companionPet/lame': '🐾',
  'companionPet/tick': '🕷️',
  'companionPet/night': '🌙',
  'companionPet/separated': '🔍',
  'companionPet/hot': '🥵',
  'companionPet/paws': '🐾',
  'companionPet/poisoned': '☠️',
  'companionPet/caterpillar': '🐛',
  'companionPet/collapse': '🚨',
  'companionPet/catBlocked': '😿',
  'companionPet/catEating': '🍽️',
  'companionPet/catLost': '🐈',
  'companionPet/stasis': '🐇',
  'companionPet/smallHot': '🌡️',

  'camp/leak': '💧',
  'camp/pole': '🪵',
  'camp/wind': '💨',
  'camp/noShelter': '🌧️',
  'camp/animal': '🐻',
  'camp/cold': '🥶',
  'camp/tent': '⛺',
  'camp/sleep': '😴',
  'camp/cook': '🍳',
  'camp/toilet': '🚽',

  'storm/lightning': '⚡',
  'storm/wind': '🌪️',
  'storm/turned': '🌩️',

  'nav/lost': '🧭',
  'nav/gps': '📵',
  'nav/whiteout': '🌫️',
  'nav/atNight': '🌙',
  'nav/signal': '📡',
  'nav/separated': '👥',
  'nav/crossing': '🌊',
  'nav/terrain': '🪨',
  'nav/weatherTurn': '🌦️',

  'water/runningOut': '🚱',
  'water/suspect': '🦠',
  'water/filter': '🚰',

  'bike/noBrakes': '🛑',
  'bike/tyre': '🛞',
  'bike/chain': '⛓️',
  'bike/crashed': '🚑',
  'bike/drivetrain': '⚙️',
  'bike/wheel': '🛞',
  'bike/controls': '🔧',
  'bike/body': '🩹',
  'bike/power': '🔋',
  'bike/riding': '🚴',
  'bike/stranded': '🆘',

  'gear/pack': '🎒',
  'gear/light': '🔦',
  'gear/zipper': '🧵',
  'gear/tools': '🛠️'
};

/** The severity options, which are a closed vocabulary (four ids today). */
var HELPER_TRIAGE_SEVERITY_EMOJI = {
  trickle: '🩹',
  heavy: '🩸',
  shakenUp: '😵',
  notRight: '🚑'
};

/** The glyph for one symptom, or '' when the map does not name it. */
function triageSymptomEmoji(locationId, symptomId) {
  var key = String(locationId || '') + '/' + String(symptomId || '');
  return HELPER_TRIAGE_SYMPTOM_EMOJI[key] || '';
}

/** The glyph for one severity option, or '' when the map does not name it. */
function triageSeverityEmoji(severityId) {
  return HELPER_TRIAGE_SEVERITY_EMOJI[severityId] || '';
}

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

/** The catalogue records a leaf names, regardless of what the trip's own gates
 *  admit.
 *
 *  This exists because of a defect the first version of the triage tree shipped:
 *  `triageMatch` answered out of the TRIP's filtered list, so a reader whose tent
 *  was leaking on a dry night got "no advice in the catalogue covers this" —
 *  while the tent advice sat in the catalogue, gated on `rain` that the forecast
 *  happened not to mention. Measured: 14 of 35 leaves were empty for a plain dry
 *  active trip, and the whole `camp` location was a dead end except one leaf.
 *
 *  The split is the point, and it is the only correct split:
 *  - WHICH question to ask is a property of the TRIP (don't ask about a dog you
 *    do not have) → that keeps using `triageMatch` over the trip's records.
 *  - WHAT TO DO about it is a property of the CATALOGUE (the tent is leaking
 *    whether or not it was going to rain) → that uses this.
 */
function triageCatalogRecords(path) {
  path = path || {};
  var ids = triageLeafIds(path.location, path.symptom, path.severity);
  var out = [];
  for (var i = 0; i < ids.length; i++) {
    for (var j = 0; j < HELPER_ITEMS.length; j++) {
      if (HELPER_ITEMS[j].id === ids[i]) { out.push(HELPER_ITEMS[j]); break; }
    }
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
    triageSymptomEmoji: triageSymptomEmoji,
    triageSeverityEmoji: triageSeverityEmoji,
    triageLeafIds: triageLeafIds,
    triageMatch: triageMatch,
    triageCatalogRecords: triageCatalogRecords,
    triageLocationAnswers: triageLocationAnswers,
    HELPER_TAGS: HELPER_TAGS,
    helperAdviceMatchesIssue: helperAdviceMatchesIssue,
    HELPER_ACTIVITIES: HELPER_ACTIVITIES,
    helperActivityKeys: helperActivityKeys,
    helperAdviceMatchesActivity: helperAdviceMatchesActivity,
    helperAdviceIsUrgent: helperAdviceIsUrgent,
    helperAdvicePasses: helperAdvicePasses,
    HELPER_CATEGORIES: HELPER_CATEGORIES,
    HELPER_CATEGORY_META: HELPER_CATEGORY_META,
    HELPER_ITEMS: HELPER_ITEMS,
  pickHelperAdviceForTrip: pickHelperAdviceForTrip,
  pickAllHelperAdvice: pickAllHelperAdvice,
  resolveHelperContext: resolveHelperContext,
    helperAdviceApplies: helperAdviceApplies
  };
}

export {
  helperAdviceApplies, resolveHelperContext, pickHelperAdviceForTrip, pickAllHelperAdvice,
  CATALOGUE_OFFLINE, HELPER_CATEGORIES, HELPER_CATEGORY_META, HELPER_ITEMS, HELPER_APPLIES_KEYS,
  HELPER_ISSUES, HELPER_TAGS, helperAdviceMatchesIssue, helperAdviceIsUrgent, helperAdvicePasses,
  HELPER_ACTIVITIES, helperActivityKeys, helperAdviceMatchesActivity,
  HELPER_TRIAGE, triageLocation, triageSymptom, triageLeafIds, triageMatch, triageCatalogRecords, triageLocationAnswers,
  triageSymptomEmoji, triageSeverityEmoji,
  helperActivityMatches, ACTIVITY_ALIASES
};

