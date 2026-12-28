/**
 * src/services/GearKit.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Canonical gear recommendation vocabulary shared by the Gear Optimizer
 * panel and the Gear Pack widget.
 *
 * Before this module each surface hand-maintained its own copy of the
 * temperature bands + color grading, the recommendation catalog (SUGGEST),
 * the activity vocabulary, the layer classifier, weight formatting, and the
 * badge semantics — and they drifted. The two surfaces now derive their
 * recommendations from the SAME data and methods:
 *
 *   • `TEMPS` + `bandForTemp`  — the 8 temperature bands and their canonical
 *     color grading (lt0 red → 0–5 purple → 5–15 cyan → 15+ gold). A trip at
 *     18°C maps to `gt18` — the exact row the optimizer shows for >18°C.
 *   • `matchForBandActivity`   — the best-for matcher (item.bestForTemp ×
 *     item.bestForActivity with 'any' wildcards). The pack and the optimizer
 *     call it with the same band + activity, so they recommend the SAME gear.
 *   • `SUGGEST`                — the expert gap-fill catalog (MUST/rec) used
 *     when the closet has no rated match for a layer.
 *   • `requiredLayers`         — which layers are essential per category and
 *     temperature band (the optimizer's coverage model).
 *   • `layerFor`               — canonical subcategory-driven layer classifier
 *     (how we "recognize elements": a 'Socks' subcategory is the socks layer).
 *   • `fmtWt`/`wtLabel`/`wtNum`— one weight formatting, everywhere.
 *   • badge vocabulary (must / rec / reuse / any) + escape helpers.
 *
 * Bridge: attaches to `window.GearKit` when a window exists. This is the
 * THIRD sanctioned service window-bridge alongside `window.ConnectionMonitor`
 * and `window.GearTaxonomy` (AGENTS.md §8): classic include-pipeline
  * consumers (GearPackWidget) cannot `import`, so they
 * read the kit through the bridge at call time (mount/open, after the
 * deferred module block has run). ESM consumers may import the named export
 * — it resolves to the same module instance via the shared
 * `/js/services/GearKit.mjs` URL.
 *
 * This module is intentionally self-contained (no imports): the classic
 * test harnesses strip ESM and run it inside a VM sandbox to seed the
 * bridge, exactly like GearTaxonomy.
 */

// ═══ Escaping ═══════════════════════════════════════════════════════════
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function escAttr(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ═══ Temperature bands — canonical grading ═══════════════════════════════
// Every band gets its OWN tone AND its OWN icon so the matrix rows and chips
// are uniquely identifiable at a glance: lt0 red (freeze danger) → light
// purple → purple → indigo → cyan → teal → gold (15–18) → deep amber (18–20)
// → orange (>20, hot). Do not reuse a color or an icon across bands — the
// previous 4-tone grading made neighboring rows look identical (user report:
// repeated colors), and 15–18 / 18–20 sharing ☀️ and a near-identical amber
// made the two warm bands unpickable by sight (user report 2026-11-23).
var TEMPS = [
  { key: "lt0", label: "≤−5°C", icon: "🏔️", color: "#fca5a5", min: null, max: -4, maxExclusive: true },
  { key: "range0_2", label: "−4–0°C", icon: "🧊", color: "#d8b4fe", min: -4, max: 1, maxExclusive: true },
  { key: "range2_5", label: "1–4°C", icon: "❄️", color: "#c4b5fd", min: 1, max: 5, maxExclusive: true },
  { key: "range5_8", label: "5–8°C", icon: "🥶", color: "#a5b4fc", min: 5, max: 9, maxExclusive: true },
  { key: "range8_12", label: "9–12°C", icon: "🌤️", color: "#67e8f9", min: 9, max: 13, maxExclusive: true },
  { key: "range12_15", label: "13–16°C", icon: "🍃", color: "#5eead4", min: 13, max: 17, maxExclusive: true },
  { key: "range15_18", label: "17–20°C", icon: "☀️", color: "#fcd34d", min: 17, max: 21, maxExclusive: true },
  { key: "gt18", label: "21°C+", icon: "🔥", color: "#fb923c", min: 21, max: null, maxExclusive: true },
];
var TEMP_IDX = {};
(function () { for (var i = 0; i < TEMPS.length; i++) TEMP_IDX[TEMPS[i].key] = i; })();

var TEMP_KEY_NORM = {
  'any': 'any', 'range_gt18': 'gt18', 'range15_18': 'range15_18', 'range12_15': 'range12_15',
  'range8_12': 'range8_12', 'range5_8': 'range5_8', 'range2_5': 'range2_5', 'range0_2': 'range0_2', 'range_lt0': 'lt0'
};
var TEMP_TOKEN_BY_KEY = {
  'any': 'any', 'gt18': 'range_gt18', 'range15_18': 'range15_18', 'range12_15': 'range12_15',
  'range8_12': 'range8_12', 'range5_8': 'range5_8', 'range2_5': 'range2_5', 'range0_2': 'range0_2', 'lt0': 'range_lt0'
};
var TEMP_LEGACY = { 'cold': 'range_lt0', 'cool': 'range0_2', 'moderate': 'range5_8', 'mild': 'range8_12', 'warm': 'range15_18', 'hot': 'range_gt18' };

// A band with no catalogue rows of its own borrows the nearest WARMER band's.
//
// `tempBands` on a row is its RATING, not a list of windows: an item rated
// `>18°C` is rated for 18–20 as well. Adding the new band to 75 rating lists is
// what silently dropped rows out of the plan (a row that lists a band twice the
// catalog never matches), so the window resolves to the rating it was carved
// out of, in ONE place, at lookup time. Display still uses the band itself:
// the chip says 18–20°C, the gear behind it is the hot-weather set.
var BAND_ROW_ALIAS = {};
function rowsBandKey(tempKey) {
  var k = normTempKey(tempKey);
  return BAND_ROW_ALIAS[k] || k;
}

function normTempKey(key) {
  var k = String(key == null ? '' : key).toLowerCase().trim();
  if (TEMP_KEY_NORM[k]) return TEMP_KEY_NORM[k];
  // Canonical short keys ('lt0', 'range0_2', …) are already normalized.
  if (TEMP_IDX[k] != null) return k;
  if (TEMP_LEGACY[k]) return TEMP_KEY_NORM[TEMP_LEGACY[k]];
  return 'any';
}

function tempByKey(k) {
  for (var t = 0; t < TEMPS.length; t++) if (TEMPS[t].key === k) return TEMPS[t];
  return null;
}

// Sort a band list coldest → warmest using the canonical TEMPS order. Keeps
// the stored order for ties/unknown keys and leaves 'any' lists untouched.
function sortTempKeys(tempArr) {
  var arr = Array.isArray(tempArr) ? tempArr.slice() : [];
  if (arr.indexOf('any') !== -1) return arr;
  var rows = [];
  for (var i = 0; i < arr.length; i++) {
    var norm = normTempKey(arr[i]);
    rows.push({ raw: arr[i], idx: TEMP_IDX[norm] != null ? TEMP_IDX[norm] : TEMPS.length, i: i });
  }
  rows.sort(function (a, b) { return (a.idx - b.idx) || (a.i - b.i); });
  return rows.map(function (r) { return r.raw; });
}

// CSS background value for an item's temperature span, derived ONLY from the
// canonical TEMPS colors — the single source of truth for the temp palette
// (the optimizer's chip micro-bars and any future surface must not hardcode
// their own hex gradients). 'any' → the full cold→warm spectrum. Multi-band
// items get an ordered gradient (cold→warm by band index); single-band items
// return a solid color. Returns a full 'background:...;' declaration.
function tempGradient(tempArr) {
  var keys = Array.isArray(tempArr) && tempArr.length ? tempArr.slice() : ['any'];
  var hasAny = false;
  var seen = {};
  var ordered = [];
  for (var i = 0; i < keys.length; i++) {
    // Canonical short keys (lt0, range0_2, …) resolve via tempByKey first;
    // legacy tokens (range_lt0, cold, …) fall back to normTempKey.
    var k = tempByKey(keys[i]) ? keys[i] : normTempKey(keys[i]);
    if (k === 'any') { hasAny = true; break; }
    if (seen[k]) continue;
    seen[k] = true;
    ordered.push(k);
  }
  if (hasAny || !ordered.length) {
    // Full canonical spectrum, cold→warm — every band's own tone (lt0 red →
    // → light purple → purple → indigo → cyan → teal → gold → gt18 orange),
    // with consecutive duplicate tones collapsed.
    var spec = [];
    for (var w = 0; w < TEMPS.length; w++) {
      if (spec[spec.length - 1] !== TEMPS[w].color) spec.push(TEMPS[w].color);
    }
    return 'background:linear-gradient(90deg,' + spec.join(',') + ');';
  }
  ordered.sort(function (a, b) {
    var ia = TEMP_IDX[a] != null ? TEMP_IDX[a] : TEMPS.length;
    var ib = TEMP_IDX[b] != null ? TEMP_IDX[b] : TEMPS.length;
    return ia - ib;
  });
  var stops = [];
  for (var j = 0; j < ordered.length; j++) {
    var band = tempByKey(ordered[j]);
    if (band && stops[stops.length - 1] !== band.color) stops.push(band.color);
  }
  if (stops.length === 1) return 'background:' + stops[0] + ';';
  return 'background:linear-gradient(90deg,' + stops.join(',') + ');';
}

// Temperature band containing a live temperature (e.g. a trip's forecast or
// the simulator slider): 18 → 'gt18', the exact row the optimizer renders.
function bandForTemp(temp) {
  var t = Number(temp);
  // A BLANK temperature is missing data, not zero degrees: an empty form
  // field used to fall through to the coldest band and demand full winter
  // kit for a trip whose temperature nobody had entered.
  if (temp == null || (typeof temp === 'string' && temp.trim() === '')) t = NaN;
  if (isNaN(t)) return 'range5_8';
  for (var i = 0; i < TEMPS.length; i++) {
    var b = TEMPS[i];
    var lo = b.min == null ? -Infinity : b.min;
    var hi = b.max == null ? Infinity : b.max;
    if (t < lo) continue;
    if (b.maxExclusive ? t < hi : t <= hi) return b.key;
  }
  return TEMPS[TEMPS.length - 1].key;
}

// Universal temperature color for display (text / chip coloring).
// Mid-range (15–30 °C) is neutral white; above 30 °C ramps through
// yellow → orange → red → deep red; below 15 °C keeps the existing
// cool-side grading (blue → cyan → green).
function tempColorForDisplay(temp) {
  var t = Number(temp);
  if (isNaN(t)) return '#ffffff';
  if (t <= 0)  return '#93c5fd'; // blue — cold
  if (t <= 8)  return '#67e8f9'; // cyan — cool
  if (t < 15)  return '#6ee7b7'; // green — mild
  if (t <= 30) return '#ffffff'; // white — comfortable
  if (t <= 34) return '#facc15'; // yellow — warm
  if (t <= 36) return '#fb923c'; // orange — hot
  if (t <= 38) return '#ef4444'; // red — very hot
  return '#dc2626';              // deep red — extreme
}

// ═══ Trigger badges — "which rules is this firing?" ══════════════════════
// ONE owner for the badge list the Gear Pack's forecast strip and the Gear
// Optimizer's Live Simulator both render (user request: the simulator stated
// its INPUTS as pills but never the rules those inputs trigger, so the two
// surfaces could describe one day differently with nothing to reconcile them).
//
// It lives here, not in a widget, because `window.GearKit` is the project's
// SANCTIONED bridge for gear vocabulary ("badge semantics + helpers") and the
// simulator is a classic GAS include that cannot import an ESM module. A
// second implementation on the panel side is exactly the drift this replaces.
//
// The thresholds come from `weatherTriggers.thresholds` — the SAME block the
// requirement ladder and the suggestion catalog read — not from literals.
// They were literals on the pack side, which is how its strip came to
// disagree with the matrix above it: Hot above 25 °C while the engine's heat
// rule fires at 30 °C, Windy above 25 km/h while the engine's is 15, Rainy
// above 30 % while the engine's is 20. A 28 °C day wore a Hot badge and
// applied no heat rule at all. A badge is a claim about the engine, so it
// reads the engine's numbers.
function triggerThresholds() {
  var cfg = weatherGearConfig();
  var th = cfg && cfg.weatherTriggers ? cfg.weatherTriggers.thresholds : null;
  return {
    // The ADVISORY level of each, because that is the level at which the
    // REQUIREMENT ladder itself can change. The CRITICAL levels escalate the
    // suggestion catalog only (see weatherTriggers.triggerDispositions), and
    // these badges are about requirements.
    hotC: (th && th.thermal && Number(th.thermal.hotTempC)) || 30,
    windKmh: (th && th.wind && Number(th.wind.advisoryMinKmh)) || 15,
    rainPct: (th && th.rain && Number(th.rain.advisoryMinPercent)) || 20,
    // The cold / very-cold readings GRADE a reading rather than switch a
    // rule, so they are the badge's own display bands and stay here.
    veryColdC: -10,
    coldC: 0,
    // `sunC` was once the WHOLE sun rule. It is now only the FALLBACK for a
    // forecast that states no UVI at all (see triggerBadges) — it is a
    // temperature proxy, and a 23 °C downpour under cloud was never a UV claim.
    sunC: 20,
    // The UV INDEX the engine’s own sunscreen rule uses, read by PATH from the
    // fixture rather than restated — the same reader the other wired thresholds
    // use, because this one is wired too now (it gates the sun-only catalog row:
    // see `sunProtectionFires` and triggerDispositions).
    sunUvi: weatherThreshold('uv.sunscreenMinUvi', 6)
  };
}

// Does the SUN-PROTECTION condition fire for this payload? ONE owner, because
// two surfaces make two different claims from the same rule: the UV BADGE (a
// visible statement about the trip) and the sun-gated `sunOnly` catalog rows
// (see suggestFor) — one reading, two honest claims, no third copy of the rule.
//
// The rule is the fixture's own UV threshold: a payload that STATES a UV index
// at or above `uv.sunscreenMinUvi` is a sun-protection trip. The temperature
// fallback (`sunC`, a badge-only constant) survives for a payload that states
// no UVI anywhere — widening is never narrowing, and a warm day still earns the
// sun hat it always did. A caller that passes no `tempHigh` gets the UV reading
// ONLY: the requirement ladder is claiming a gear ROLE, which is a stronger
// claim than a badge, and heat alone must not move it (that is what keeps the
// fixture's `thermal.hotTempC: advisory` declaration honest).
function sunProtectionFires(uvi, tempHigh) {
  var TH = triggerThresholds();
  var u = parseFloat(uvi);
  if (!isNaN(u)) return u >= TH.sunUvi;
  var t = parseFloat(tempHigh);
  return !isNaN(t) && t >= TH.sunC;
}

function _grades() {
  return (typeof window !== 'undefined' && window.WeatherGrades) || null;
}

function _tempBadgeColor(t) {
  var n = Number(t);
  if (isNaN(n)) return null;
  var WG = _grades();
  if (WG && typeof WG.tempColor === 'function' && WG.tempColor(n)) return WG.tempColor(n);
  return tempColorForDisplay(n);
}

function _windBadgeColor(w) {
  var n = parseFloat(w);
  if (isNaN(n)) return null;
  var WG = _grades();
  if (WG && typeof WG.windColor === 'function' && WG.windColor(n)) return WG.windColor(n);
  if (n < 12) return '#6ee7b7';
  if (n < 25) return '#fcd34d';
  if (n < 40) return '#fb923c';
  return '#f87171';
}

function _rainBadgeColor(r) {
  var n = parseFloat(r);
  if (isNaN(n)) return null;
  var WG = _grades();
  if (WG && typeof WG.rainColor === 'function' && WG.rainColor(n)) return WG.rainColor(n);
  if (n <= 10) return '#93c5fd';
  if (n < 30) return '#60a5fa';
  if (n < 60) return '#38bdf8';
  return '#2563eb';
}

function _hexToRgba(hex, alpha) {
  var h = String(hex || '').replace('#', '');
  if (h.length !== 6) return 'rgba(148,163,184,' + alpha + ')';
  var r = parseInt(h.slice(0, 2), 16);
  var g = parseInt(h.slice(2, 4), 16);
  var b = parseInt(h.slice(4, 6), 16);
  if ([r, g, b].some(isNaN)) return 'rgba(148,163,184,' + alpha + ')';
  return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
}

function _badgeT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback;
    }
  } catch (_) { /* partial boot — fall back to English */ }
  return fallback;
}

/**
 * The badges, in ONE canonical order: COLDEST → WARMEST → the WHY triggers.
 * The Activity pill is NOT produced here — activity is a trip-draft concern
 * the pack owns — so each surface splices its own in after COLDEST. `key` is
 * returned so a caller can place its own pill without matching on label copy.
 *
 * @param {object} r readings: tempLow, tempHigh (°C), rain (%), wind (km/h),
 *   uvi (the trip's worst UV index — optional; a payload that omits it falls back
 *   to the temperature proxy)
 * @param {object} [opts] overnight, quickTrip, nightsText, hasWeather, t
 * @returns {Array<{key, icon, label, value, color}>} `icon` is an HTML entity
 *   string, matching what every surface already renders.
 */
function triggerBadges(r, opts) {
  r = r || {};
  opts = opts || {};
  var t = opts.t || _badgeT;
  var TH = triggerThresholds();
  var out = [];
  function add(icon, key, fallback, value, color) {
    out.push({ key: key, icon: icon, label: t(key, fallback), value: value || '', color: color || '' });
  }
  // The neutral "no weather triggers" pill counts only the CONDITION triggers.
  // COLDEST / WARMEST are always-on DATA, not triggers, so counting them
  // would suppress the pill on every trip that merely has temperatures.
  var condCount = 0;
  function cond(icon, key, fallback, value, color) { condCount++; add(icon, key, fallback, value, color); }

  var tHigh = r.tempHigh != null ? Number(r.tempHigh) : NaN;
  var tLow = r.tempLow != null ? Number(r.tempLow) : NaN;
  var wind = parseFloat(r.wind);
  var rain = r.rain != null ? Number(r.rain) : NaN;
  var hotFires = !isNaN(tHigh) && tHigh >= TH.hotC;

  if (!isNaN(tHigh) && !isNaN(tLow)) {
    add('&#10052;&#65039;', 'gear.trigger.minTemp', 'COLDEST', Math.round(tLow) + '°C', _tempBadgeColor(tLow) || '#60a5fa');
    // Max is omitted when Hot already states that same high.
    if (!hotFires) {
      add('&#9728;&#65039;', 'gear.trigger.maxTemp', 'WARMEST', Math.round(tHigh) + '°C', _tempBadgeColor(tHigh) || '#fb923c');
    }
  }
  if (!isNaN(tLow)) {
    if (tLow <= TH.veryColdC) cond('&#129482;', 'gear.trigger.veryCold', 'Very Cold', Math.round(tLow) + '°C', _tempBadgeColor(tLow) || '#a5b4fc');
    else if (tLow < TH.coldC) cond('&#129398;', 'gear.trigger.cold', 'Cold', Math.round(tLow) + '°C', _tempBadgeColor(tLow) || '#fca5a5');
  }
  if (hotFires) cond('&#9728;&#65039;', 'gear.trigger.hot', 'Hot', Math.round(tHigh) + '°C', _tempBadgeColor(tHigh) || '#fb923c');
  // Sun protection is a TEMPERATURE reading (the sun-hat / sunglasses rules
  // fire on warm days before "hot" does). It is deliberately NOT read from
  // `uv.sunscreenMinUvi`, which is a UV INDEX on a different axis — the
  // engine's UV rule is advisory-only.
  // Sun protection is a real CONDITION now: the trip's WORST UVI across the whole
  // window, widened exactly like rain and wind. The pills are a SET rather than a
  // competition — a sunny morning and a rainy afternoon states UV *and* Rainy, and
  // an all-rain trip states Rainy alone.
  //
  // It used to fire on `tHigh >= 20 °C` alone, consulting no cloud, no rain and no
  // UVI, so a cloudy 23 °C downpour wore “UV · Sun protection” beside a Rainy pill
  // describing the same trip (user report). That is a claim about a reading the app
  // never took; the fixture's own sunscreen rule is a UV INDEX.
  //
  // The temperature rule survives ONLY as the fallback for a payload that states no
  // UVI anywhere (widening-only, the same discipline the rain/wind widening
  // shipped): with no reading in hand a warm day still earns the sun hat it always
  // did. Widening is never narrowing — a UVI can only add the badge, never remove it.
  var uvi = parseFloat(r.uvi);
  var sunFires = sunProtectionFires(r.uvi, r.tempHigh);
  if (sunFires) cond('&#128374;&#65039;', 'gear.trigger.uv', 'UV',
    isNaN(uvi) ? t('gear.trigger.sunProtection', 'Sun protection') : 'UVI ' + Math.round(uvi), '#fcd34d');
  if (!isNaN(wind) && wind >= TH.windKmh) cond('&#128168;', 'gear.trigger.windy', 'Windy', Math.round(wind) + ' km/h', _windBadgeColor(wind) || '#fcd34d');
  if (!isNaN(rain) && rain >= TH.rainPct) cond('&#127783;&#65039;', 'gear.trigger.rainy', 'Rainy', Math.round(rain) + '%', _rainBadgeColor(rain) || '#60a5fa');
  // The trip SHAPE is stated, not implied: before, a plain day trip printed
  // nothing here, so a reader could not tell whether overnight gear had been
  // considered at all. Overnight and Quick Trip were one `else if` even though
  // they answer different questions — shape (does the trip span a night?) and
  // length (is it under 6 h?) — so a 5 h day trip could only say one of them.
  // They are independent now, and a quick day trip states both.
  if (opts.overnight) cond('&#127769;', 'gear.trigger.overnight', 'Overnight', opts.nightsText || '', '#c4b5fd');
  // "Not overnight" is DATA, in the same family as Min/Max Temp: it states a
  // property of the trip, it is not a weather trigger. It therefore uses
  // `add` and not `cond`, so it does NOT suppress the neutral pill — a calm,
  // dry 5–15 °C day trip still reads "Conditions Nominal" AND "Not overnight".
  // (The POSITIVE `overnight` badge keeps its existing `cond` classification.)
  //
  // `shapeKnown` is required, and defaults to FALSE: the shape cannot be
  // stated about a trip that does not exist, and a caller that did not say
  // whether the shape is known has not earned the claim.
  else if (opts.shapeKnown) add('&#9728;&#65039;', 'gear.trigger.notOvernight', 'Not overnight', '', '#fbbf24');
  if (opts.quickTrip) cond('&#9889;', 'gear.trigger.quickTrip', 'Quick Trip', '&le; 6 h', '#67e8f9');
  // "Conditions Nominal / No weather triggers" pill intentionally hidden per UI request.
  return out;
}

/** Render the badges with a SURFACE's own pill classes, so neither surface
 *  copies the other's CSS. `cls` is that surface's prefix ('gp-fc' for the
 *  pack, 'gop-fc' for the optimizer). */
function triggerBadgesHtml(badges, cls) {
  if (!badges || !badges.length) return '';
  var p = cls || 'gp-fc';
  var html = '';
  for (var i = 0; i < badges.length; i++) {
    var b = badges[i];
    var tint = b.color ? ' style="background:' + _hexToRgba(b.color, 0.10) + ';border-color:' + _hexToRgba(b.color, 0.30) + ';"' : '';
    var vStyle = b.color ? ' style="color:' + b.color + ';"' : '';
    html += '<div class="' + p + '-pill"' + tint + '>' +
      '<span class="' + p + '-ico" aria-hidden="true">' + b.icon + '</span>' +
      '<span class="' + p + '-l">' + b.label + '</span>' +
      (b.value ? '<span class="' + p + '-v"' + vStyle + '>' + b.value + '</span>' : '') +
      '</div>';
  }
  return html;
}

// ═══ Activity vocabulary — tints, names, sub-labels, icons ══════════════
// ONE source for everything the surfaces render per activity: the icon, the
// human label, the short css class, the TINT color (activity badge / axis
// accent), the SUB-activity name (pick-option headline like 'Hiking / Trek')
// and the pick-option description. Previously the optimizer's activity
// picker hardcoded icons + labels + sub-labels + descriptions inline and the
// tint lived only as per-class CSS in the optimizer panel.
//
// Canonical display names: Walking, Hiking, Cycling, Running.
// Canonical display ORDER (tokens): walk, hiking, cycling, running.
// Tokens/IDs remain stable for persisted data, matching, and aliases.
var ACT_DISPLAY_ORDER = ['walk', 'hiking', 'cycling', 'running'];
var ACT_BASE_ICONS = { walk: '🚶', hiking: '🏔️', cycling: '🚴', running: '🏃' };
var ACT_BASE_CLS = { walk: 'walk', hiking: 'hike', cycling: 'cyc', running: 'run' };
var ACT_ID_LABELS = { walk: 'Walking', hiking: 'Hiking', cycling: 'Cycling', running: 'Running' };
// Tint colors — the canonical per-activity hues (matched to the optimizer's
// existing .gop-ab-* badge tints so the canonical values ARE the UI today).
var ACT_BASE_COLORS = { walk: '#60a5fa', hiking: '#10b981', cycling: '#22d3ee', running: '#f43f5e' };
// Sub-activity names (pick-option headlines).
var ACT_SUB_LABELS = {
  walk: 'Casual Walking', hiking: 'Hiking / Trek', cycling: 'Bikepacking / Cycle', running: 'Trail Running'
};
// Pick-option descriptions.
var ACT_DESCRIPTIONS = {
  walk: 'Easy day walks & town strolls',
  hiking: 'Multi-day trails & mountain routes',
  cycling: 'Bike touring & commuting',
  running: 'Fast light running kits'
};
// The app's OWN activity vocabulary, alias-complete. This table was a strict
// SUBSET of the fixture's declared aliases: 12 of the 18 the app documents
// (`trekking`, `thru-hiking`, `alpine`, `day-hike`, `nature-walk`,
// `trail-running`, `fastpacking`, `bikepacking`, `gravel`, `bivouac`,
// `wild-camping`, `mountaineering`, `scrambling`, `via-ferrata`) were missing, and
// a missing alias is not a missing label — it is a MISSING CATALOG. `act: [...]`
// is an equality filter, so a token this table cannot resolve reaches the catalog
// as itself and matches only the `act: ['any']` rows: measured, a `fastpacking`
// trip (the app's own documented alias for running, and the word the user report
// used) got ONE clothing row against a six-layer ladder, with no error anywhere.
// `GearKit.tests.js` now pins this table against the fixture's alias lists, which
// is what makes the next alias cheap to add and the next omission impossible.
var ACT_ID_NORM = {
  'any': 'any',
  'hiking': 'hiking', 'hike': 'hiking', 'backpacking': 'hiking', 'trekking': 'hiking',
  'thruhiking': 'hiking', 'alpine': 'hiking',
  'walk': 'walk', 'walking': 'walk', 'dayhike': 'walk', 'naturewalk': 'walk',
  'running': 'running', 'run': 'running', 'trailrunning': 'running', 'fastpacking': 'running',
  'cycling': 'cycling', 'cycle': 'cycling', 'biking': 'cycling', 'bikepacking': 'cycling',
  'gravel': 'cycling',
  'camping': 'camping', 'camp': 'camping', 'bivouac': 'camping', 'wildcamping': 'camping',
  'climbing': 'climbing', 'climb': 'climbing', 'mountaineering': 'climbing',
  'scrambling': 'climbing', 'viaferrata': 'climbing'
};

// The CATALOG's activity seam, and it is deliberately not `normActivityId`.
//
// Those are two different questions, and using one for both is how a
// recommendation empties itself: `normActivityId` answers "what did the user
// call this?", so it is label-faithful and hands back the token it was given when
// it recognises nothing. The catalog needs "which activity can I answer FOR?", and
// the honest answer for an activity the catalog has no rows for is the BASE
// activity — the foot family every temperature row is written against. A garbled
// or legacy value therefore gets a real answer (hiking's clothing at that band)
// instead of the single `act: ['any']` row it used to reduce to, and the label
// the user sees still says what they called it, because the LABEL seam is
// untouched.
//
// The membership test is `ACT_ID_LABELS` — the vocabulary that owns the LABELS is
// the one the catalog is written against — so the rule is total BY CONSTRUCTION:
// a token with no entry there cannot be answered, and it answers as the base
// activity. That is the same decision `strategyPlan` makes about categories (walk
// the ladder; do not keep a hand-written list), and it is why `camping` and
// `climbing` need no special case: both are in the vocabulary, neither has any
// rows, and both therefore fall through to the foot family — a camp is an
// overnight hike and a climb is done in the clothes a walk is. An unmapped value
// ('fastpacking' before the alias table was completed, a restored draft from an
// older build, a typo) lands in the same place, which is the whole point: the
// failure mode is never an EMPTY column again.
var CATALOG_BASE_ACTIVITY = 'hiking';
function actForCatalog(id) {
  var k = normActivityId(id);
  if (k && k !== 'any' && ACT_ID_LABELS[k]) return k;
  return CATALOG_BASE_ACTIVITY;
}
var ACT_TOKEN_BY_KEY = { 'any': 'any', 'hiking': 'hiking', 'walk': 'walk', 'running': 'running', 'cycling': 'cycling', 'camping': 'camping', 'climbing': 'climbing' };

function normActivityId(label) {
  var k = String(label == null ? '' : label).toLowerCase().trim().replace(/[^a-z0-9]/g, '');
  return ACT_ID_NORM[k] || k;
}

function actDisplay(id) {
  var k = String(id == null ? '' : id).toLowerCase().trim();
  if (ACT_ID_LABELS[k]) return ACT_ID_LABELS[k];
  if (!k) return 'All';
  // The ALIAS half, so one activity cannot wear two names on two screens: a
  // closet row stored as 'fastpacking' rendered its column header as
  // "Fastpacking" while every surface that went through `actMeta` said
  // "Running" — the same defect as a layer with two labels, one screen apart.
  // The declared alias resolves; a genuinely unknown id still falls through to
  // the title-cased raw word, which is the honest answer for a value nobody
  // wrote down.
  var norm = normActivityId(k);
  if (ACT_ID_LABELS[norm]) return ACT_ID_LABELS[norm];
  return k.replace(/(^|\s|-)([a-z])/g, function (m, p1, p2) { return p1 + p2.toUpperCase(); });
}

// Full per-activity render metadata — the single lookup for picker rows,
// axis badges and tints: { key, icon, label, sub, desc, color, cls }. Unknown
// ids get the neutral defaults ('📍', Title-cased name, no tint).
function actMeta(id) {
  var k = normActivityId(id);
  if (k === 'any') return { key: 'any', icon: '🎯', label: 'All Activities', sub: '', desc: '', color: '', cls: 'any' };
  return {
    key: k,
    icon: ACT_BASE_ICONS[k] || '📍',
    label: ACT_ID_LABELS[k] || actDisplay(k),
    sub: ACT_SUB_LABELS[k] || '',
    desc: ACT_DESCRIPTIONS[k] || '',
    color: ACT_BASE_COLORS[k] || '',
    cls: ACT_BASE_CLS[k] || 'oth'
  };
}

// Human labels for an item's activity array ('any activity' when wildcarded).
function actLabels(actArr) {
  if (!actArr) return '';
  if (actArr.indexOf('any') !== -1) return 'any activity';
  var names = [];
  for (var i = 0; i < actArr.length; i++) names.push(actDisplay(actArr[i]));
  return names.join(', ');
}

// Wildcard label for an item with any-temp / any-activity ratings.
// "any act" was shortened to "any" (user request) — the matrix chip tag
// uppercases it, so it rendered as "ANY ACT" next to "ANY TEMP".
function anyLabel(item) {
  var tAny = item && item.temp && item.temp.indexOf('any') !== -1;
  var aAny = item && item.act && item.act.indexOf('any') !== -1;
  if (tAny && aAny) return 'any';
  if (tAny) return 'any temp';
  return 'any';
}

// ═══ Badge-chip vocabulary — single source of truth ═════════════════════
// The emoji + label format shared by the Gear Closet detail chips, the
// optimizer's temp tags and the pack's picker temp column. Accepts BOTH the
// short canonical keys ('lt0') and the legacy 'range_lt0' tokens the gear
// forms store, so every surface can label a stored value identically.
function tempBadgeLabel(raw) {
  var key = normTempKey(raw);
  if (key === 'any') return '\uD83C\uDF21\uFE0F Any Temp';
  var band = tempByKey(key);
  return band ? band.icon + ' ' + band.label : String(raw == null ? '' : raw);
}

// Activity badge chip — same emoji + title format as the temp chips.
function actBadgeLabel(raw) {
  var id = String(raw == null ? '' : raw).toLowerCase().trim();
  if (id === 'any') return '\uD83C\uDF1F Any Activity';
  var norm = normActivityId(id);
  var ico = ACT_BASE_ICONS[norm];
  if (!ico) {
    if (norm === 'camping') ico = '\uD83C\uDFD5\uFE0F';
    else if (norm === 'climbing') ico = '\uD83E\uDDD7';
    else ico = '\uD83C\uDFC3\u200D\u2642\uFE0F';
  }
  return ico + ' ' + actDisplay(norm);
}

// ═══ Weight formatting — one formatter everywhere ═══════════════════════
// Raw closet item → grams (0 when absent). Accepts the DTO `weight` field.
function wtNum(item) {
  var raw = item && (item.weight != null ? item.weight : (item.weightNum != null ? item.weightNum : item.wt));
  if (typeof raw === 'string') {
    var match = raw.match(/^\s*(-?(?:\d+(?:\.\d*)?|\.\d+))\s*(kg|g)?\s*$/i);
    if (match) {
      var n = Number(match[1]);
      return match[2] && match[2].toLowerCase() === 'kg' ? n * 1000 : n;
    }
  }
  var n = Number(raw);
  return isNaN(n) ? 0 : n;
}

// Raw closet item → display weight ('124 g'); '' when unset.
function wtLabel(raw) {
  if (!raw || raw.weight == null || raw.weight === '') return '';
  var n = Number(raw.weight);
  if (isNaN(n)) return '';
  return Math.round(n) + ' ' + (raw.unit || 'g');
}

// Grams → compact display ('1.25 kg' / '124 g'); '--' when unknown.
function fmtWt(g) {
  if (g == null || isNaN(g)) return '--';
  if (g >= 1000) return (g / 1000).toFixed(2) + ' kg';
  return Math.round(g) + ' g';
}

// ═══ Kit categories (no temperature matrix — binary checklists) ══════════
// A category belongs here when its roles are not graded by temperature, so a
// per-band matrix would either repeat one answer eight times or invent a
// grading that does not exist. `Backpack` is the newest member for exactly
// that reason: its single `carry` role is chosen by capacity, its catalog rows
// are `temp: ['any']`, and painting it as a matrix printed the same daypack
// recommendation in every band × activity cell. A checklist states it once.
var KIT_CATS = ['Backpack', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other'];
function isKit(catKey) { return KIT_CATS.indexOf(catKey) !== -1; }

// ═══ The per-category AXIS PROFILE — "which axes does this category have?" ══
// ONE declaration for that question, derived from the engine's own tables
// (docs/02-plugins/GEAR_OPTIMIZER_ENGINE.md §14). Two surfaces used to answer
// it, in two hand-kept lists, and neither matched the engine: `isKit` above
// decided the RENDERING shape, while the optimizer kept its own
// `_categoryHasActivities` — a gate that removed Companion's activity axis
// although three of its six catalog rows are pinned to specific activities,
// and preserved the axis for Essentials, whose catalog is uniformly
// `act: ['any']` (the doc's D1). Nothing here is authored per category: the
// roles, the tiers and the alternative group come from `LAYER_SETS`, the
// declared activity axis from `SUGGEST`, and the measured fields from calling
// the engine's own ladder and catalog.
//
// THE STATIC HALF IS FREE, THE MEASURED HALF IS LAZY. A full measurement is a
// sweep (2 shapes × 7 activities × 8 bands × 4 weathers of
// `requiredLayersForMode`), which is fine for the CLI that prints the §14.2
// table and wrong for a panel that only asks "does this category have an
// activity axis?" on every rebuild. So the three measured fields are computed
// on first read and cached on the profile, and `actVaries` — the one the panel
// reads — costs only the catalog sample. The profile itself is cached per
// category, so the static half is read once per session either way.
var PROFILE_ACTIVITIES = ['any', 'hiking', 'walk', 'running', 'cycling', 'camping', 'climbing'];
var PROFILE_WEATHERS = ['dry', 'rain', 'snow', 'wind'];
var PROFILE_SHAPES = ['day', 'overnight'];
var _catAxisProfiles = {};

/** A tier's trigger as the doc's table states it (≤ 4 °C, …). */
function profileTierTrigger(tier) {
  var maxC = Number(tier && tier.maxC);
  if (!isFinite(maxC)) return '?';
  return maxC < 0 ? '< 0 °C' : '≤ ' + maxC + ' °C';
}

/** One measured field, computed on first read and then kept on the profile. */
function profileLazy(target, name, compute) {
  var done = false;
  var value;
  Object.defineProperty(target, name, {
    enumerable: true,
    configurable: true,
    get: function () {
      if (!done) { value = compute(); done = true; }
      return value;
    }
  });
}

function categoryAxisProfile(catKey) {
  var key = catKey == null ? '' : String(catKey);
  if (Object.prototype.hasOwnProperty.call(_catAxisProfiles, key)) return _catAxisProfiles[key];
  var spec = LAYER_SETS[key];
  // A category with no ladder is not profiled: the caller gets the honest
  // "nothing to say" and keeps its own default (see the panel's gate).
  if (!spec) { _catAxisProfiles[key] = null; return null; }
  var tiers = spec.tiers || [];
  var rows = SUGGEST[key] || [];
  var actVariedRows = 0;
  for (var i = 0; i < rows.length; i++) {
    var act = rows[i] && rows[i].act;
    if (Array.isArray(act) && act.length && act.indexOf('any') === -1) actVariedRows++;
  }
  var profile = {
    catKey: key,
    isKit: isKit(key),
    baseRoles: (spec.base || []).length,
    baseLayers: (spec.base || []).slice(),
    tempTiers: tiers.length,
    tierTriggers: tiers.map(profileTierTrigger),
    tierAdds: tiers.map(function (t) { return (t.add || []).slice().join(' + '); }),
    anyOf: (spec.anyOf || []).length,
    // The alternative groups THEMSELVES, not only how many there are. A surface
    // that renders one row per role has to know that `tarp` is not a role the
    // ladder always carries and not a tier it adds — it is one member of a group
    // exactly one of which the trip takes, and only the group says so (§14.5).
    anyOfGroups: (spec.anyOf || []).map(function (g) { return (g || []).slice(); }),
    rows: rows.length,
    actVariedRows: actVariedRows,
    // The DECLARED activity axis: an authored `act` array that names activities
    // rather than 'any'. This is the half `--check` compares against the
    // measured one, so a row that is pinned but changes nothing is reported
    // instead of quietly propping up a picker.
    declaresActivityAxis: actVariedRows > 0
  };
  // The trips every measured field is sampled over. Per-activity AND per-shape
  // for the same reason on both axes: a plan is only "identical in all 8 bands"
  // with respect to a trip, and the day shape's trims are what move a role that
  // temperature alone would not (`gear-axis-profile.mjs` records both cases).
  var trips = [];
  for (var s = 0; s < PROFILE_SHAPES.length; s++) {
    for (var a = 0; a < PROFILE_ACTIVITIES.length; a++) {
      trips.push({ shape: PROFILE_SHAPES[s], act: PROFILE_ACTIVITIES[a] });
    }
  }
  var planSig = function (weather, act, shape) {
    return TEMPS.map(function (b) {
      var plan = requiredLayersForMode(key, b.key, weather, 'recommended', shape, act);
      return (plan.req || []).slice().sort().join(',');
    });
  };
  profileLazy(profile, 'planVariesByTemp', function () {
    return trips.some(function (t) { return new Set(planSig('dry', t.act, t.shape)).size > 1; });
  });
  profileLazy(profile, 'weatherVaries', function () {
    var drySigs = trips.map(function (t) { return planSig('dry', t.act, t.shape); });
    return PROFILE_WEATHERS.some(function (w) {
      return w !== 'dry' && trips.some(function (t, i) {
        return planSig(w, t.act, t.shape).some(function (sig, bi) { return sig !== drySigs[i][bi]; });
      });
    });
  });
  profileLazy(profile, 'suggestionsVaryByActivity', function () {
    var sigs = PROFILE_ACTIVITIES.map(function (act) {
      var out;
      try {
        out = (suggestFor(key, 'range12_15', act, 'recommended', 'day', '') || [])
          .map(function (r) { return r && r.item ? r.item.name : (r ? r.name : ''); }).join('|');
      } catch (_) { out = 'ERR'; }
      return out;
    });
    return new Set(sigs).size > 1;
  });
  // THE GATE the surfaces read, and it is the OR of the two halves on purpose.
  // In a `--check`-clean tree they agree; when they do not, the DECLARED half
  // wins for the UI, because the failure mode to avoid is a surface hiding an
  // axis the catalog really has (D1's defect) rather than a surface offering
  // one that happens to answer identically at the sampled band.
  profileLazy(profile, 'actVaries', function () {
    return profile.declaresActivityAxis || profile.suggestionsVaryByActivity;
  });
  _catAxisProfiles[key] = profile;
  return profile;
}

// ═══ Layer labels — ONE vocabulary for naming a layer to the user ═════════
// The layer KEY is the engine's own ('static', 'active', …). The DISPLAY label
// belongs beside it here, because the two surfaces that name a layer had
// invented their own: the optimizer's matrix header said 'Static/Carry' while
// the pack's row captions said 'Camp Layer' — the same layer under two names,
// on two screens, for the same trip (user report: "make sure the category,
// subcategory names are unified").
//
// The taxonomy SUBcategory VALUE is 'Static' too (user request: the pill, the
// closet chips and the add-to-closet prefill must not say 'Camp Layer' any
// more). The old token is not gone from the DATA — items saved before the
// rename still carry it — so it survives in exactly two places: the
// `SUBCATEGORY_ALIASES` map in GearTaxonomy.mjs (which normalizes it on read and
// drives the one-pass migration that rewrites it) and the bySub fold below,
// which lets a caller hand this function a stored token.
// `bottom` is the Clothing role (Bottoms); Sleep's own bottom layer is labelled
// by its category (`layerLabel(key, cat)`).
var LAYER_LABELS = {
  active: 'Active',
  bottom: 'Bottoms',
  shoes: 'Shoes',
  socks: 'Socks',
  acc: 'Accessories',
  gloves: 'Gloves',
  shell: 'Shell',
  static: 'Static',
  // Sleep (labelled per category below).
  pad: 'Pad',
  bag: 'Bag',
  top: 'Sleep Top',
  // Shelter.
  tent: 'Tent',
  tarp: 'Tarp',
  bivy: 'Bivy',
  ground: 'Groundsheet',
  stakes: 'Stakes',
  // Cook & Hydration.
  stove: 'Stove',
  'winter-fuel': 'Winter Fuel',
  cookware: 'Cookware',
  filter: 'Filter',
  bottle: 'Bottle',
  food: 'Food',
  // Essentials. The sunscreen role and the EYE-protection role are two
  // layers, not one, for the same reason `nav` and `phone` are: both are
  // distinct physical items and a surface projects ONE item per
  // (category, layer) — a shared layer would have made sunglasses and
  // sunscreen compete for a single slot, and only one could ever be advised.
  nav: 'Navigation',
  // The phone's role label follows its taxonomy sub, which is 'Mobile' (user
  // request: "add a mobile sub category"). The KEY stays `phone` — it is the
  // engine's ladder role and the classifier's key, and a label is not a new
  // requirement.
  phone: 'Mobile',
  // Trekking poles: its own role beside Navigation and Mobile (the taxonomy's
  // `Poles` sub), answered by the activity ladder — see requiredLayersForBand.
  poles: 'Poles',
  first: 'First Aid',
  light: 'Headlamp',
  repair: 'Repair',
  sun: 'Sun Protection',
  // Eyewear is not a role: sunglasses and goggles are Clothing accessories.
  // The heavy-precipitation role (see requiredLayersForBand): a real Essentials
  // requirement with its own catalog row.
  liner: 'Pack Liner',
  // Companion / carry / fallback.
  dog: 'Dog Gear',
  'dog-sleep': 'Dog Sleep',
  // Other's personal-electronics and hygiene filing roles: `layerFor` answers
  // them, and the optimizer draws a column for each, so they are real layer
  // classes with real captions rather than raw keys.
  electronics: 'Electronics',
  hygiene: 'Hygiene',
  carry: 'Carry'
};

// Sleep's `bottom` is the sleep bottom, not the Clothing Bottoms role, so the
// one key that means two things is disambiguated by the category it is asked
// for. Every other key answers from LAYER_LABELS.
var CATEGORY_LAYER_LABELS = {
  'Sleep': { bottom: 'Sleep Bottom', top: 'Sleep Top', acc: 'Sleep Accessories' }
};

function layerLabel(key, catKey, fallback) {
  var k = String(key == null ? '' : key).trim();
  var cat = String(catKey == null ? '' : catKey).trim();
  var perCat = CATEGORY_LAYER_LABELS[cat];
  if (perCat && perCat[k]) return perCat[k];
  // A caller may ask with the taxonomy subcategory name instead of the key
  // ('Static' -> static, and the pre-rename 'Camp Layer' a stored item still
  // carries), because that is the vocabulary a stored item speaks.
  var bySub = { 'static': 'static', 'camp layer': 'static', 'active layer': 'active', 'head': 'acc', 'neck': 'acc', 'accessories': 'acc', 'bottoms': 'bottom', 'gloves': 'gloves', 'shell': 'shell', 'socks': 'socks', 'shoes': 'shoes' };
  var lowered = k.toLowerCase();
  if (bySub[lowered] && LAYER_LABELS[bySub[lowered]]) return LAYER_LABELS[bySub[lowered]];
  return LAYER_LABELS[k] || fallback || k;
}

// Runtime mirror of the fixture's layerClassifier. GearKit.tests.js compares
// these lists with the canonical JSON5 so a spec edit cannot silently drift
// from the browser recommendation engine.
var LAYER_CLASSIFIER = {
  // Vocabulary only — see the fixture's note. `layerFor` answers every
  // Backpack-category item with `carry` in one branch, so this list is the
  // documented token set that branch stands for, drift-pinned beside it.
  'Backpack': {
    carry: ['backpack', 'daypack', 'pack', 'rucksack', 'day pack', 'framed pack', 'hydration pack']
  },
  'Clothing': {
    active: ['active', 'base', 't-shirt', 'shirt', 'jersey', 'hoodie', 'hoody', 'sunhoodie', 'sun hoodie', 'tank'],
    static: ['static', 'camp', 'insulation', 'puffy', 'puff', 'down', 'parka', 'fleece', 'midlayer', 'vest', 'sweater'],
    shell: ['shell', 'windbreaker', 'windshirt', 'hardshell', 'softshell', 'rain jacket', 'poncho', 'anorak'],
    bottom: ['bottom', 'pants', 'shorts', 'leggings', 'tights', 'trousers', 'wind pants', 'rain pants'],
    socks: ['sock', 'socks', 'liner socks', 'merino socks', 'booties'],
    shoes: ['shoe', 'shoes', 'sandals', 'trail running', 'boots', 'footwear', 'runners'],
    gloves: ['glove', 'gloves', 'mitt', 'mitts', 'mittens', 'liner gloves', 'overmitts'],
    acc: ['accessor', 'accessory', 'beanie', 'hat', 'cap', 'buff', 'gaiter', 'balaclava', 'sunglasses', 'headband']
  },
  'Sleep': {
    pad: ['pad', 'mat', 'mattress', 'air pad', 'foam pad', 'ccf'],
    bag: ['bag', 'quilt', 'sleeping bag', 'liner', 'blanket', 'mummy bag'],
    top: ['top', 'shirt', 'hoodie', 'fleece', 'thermal top', 'sleep shirt'],
    bottom: ['bottom', 'pants', 'tights', 'leggings', 'thermal bottoms', 'sleep bottoms'],
    acc: ['accessor', 'beanie', 'buff', 'socks', 'cap', 'pillow', 'sleep socks', 'camp booties']
  },
  'Shelter': {
    tent: ['tent', 'shelter', 'pyramid', 'freestanding', 'trekking pole tent', 'dome'],
    tarp: ['tarp', 'flat tarp', 'shaped tarp', 'catenary tarp', 'poncho tarp'],
    bivy: ['bivy', 'bivvy', 'bug bivy', 'net shelter', 'mesh inner', 'tyvek bivy'],
    ground: ['ground', 'groundsheet', 'tyvek', 'polycro', 'footprint'],
    stakes: ['stake', 'stakes', 'pegs', 'guylines', 'tensioners']
  },
  'Cook & Hydration': {
    stove: ['stove', 'burner', 'alcohol stove', 'gas stove', 'canister stove', 'wood stove', 'solid fuel'],
    cookware: ['cook', 'pot', 'pan', 'mug', 'spoon', 'spork', 'utensil', 'windscreen', 'cold soak', 'cup'],
    filter: ['filter', 'purifier', 'tablets', 'drops', 'squeeze', 'gravity filter', 'chemical treatment'],
    bottle: ['bottle', 'flask', 'bladder', 'reservoir', 'dromedary', 'canteen', 'water pouch'],
    food: ['food', 'meal', 'bag', 'bear canister', 'ursack', 'food bag', 'odor proof'],
    'winter-fuel': ['winter gas', 'isobutane', 'white gas', 'fuel mix', 'four season fuel']
  },
  'Essentials': {
    nav: ['navigation', 'gps', 'map', 'compass', 'inreach', 'satellite', 'beacon', 'altimeter'],
    // The PHONE is classified apart from `nav` on purpose: an owned "iPhone" or
    // "Mobile Phone" has to land in the Mobile column so it can COVER the phone
    // role. Folding these words into `nav` would make the closet's own phone
    // answer for the navigation role instead, and the pack would still ask for a
    // phone it was already carrying.
    phone: ['phone', 'mobile', 'smartphone', 'iphone', 'cellphone'],
    first: ['first aid', 'fak', 'medical', 'bandages', 'blister', 'tweezers', 'meds', 'antiseptic'],
    light: ['headlamp', 'lamp', 'light', 'torch', 'lantern', 'batteries'],
    repair: ['repair', 'tape', 'patch', 'sewing', 'cord', 'tenacious tape', 'duct tape'],
    // Eyewear has no role of its own: sunglasses, goggles and "eye protection"
    // are CLOTHING accessories (`acc`), so `layerFor` answers them with that
    // role. Its NAME-first rule still runs before the `sun` list, because the
    // `sun` list opens with the bare token 'sun' and 'sunglasses'.indexOf('sun')
    // is 0 — without it a pair of sunglasses would be claimed by the sunscreen
    // role and the pack would stop asking for sunscreen.
    // Not the bare token 'liner': `classifierLayer` matches by substring, so
    // 'liner socks' would be claimed by this role. The pack liner's product
    // names are the pack-specific phrases.
    liner: ['pack liner', 'liner bag', 'pack cover'],
    sun: ['sun', 'sunscreen', 'lip balm', 'sun protection'],
    power: ['power bank', 'battery', 'cable', 'solar', 'charger', 'cord'],
    hygiene: ['trowel', 'wipes', 'soap', 'bidet', 'sanitizer', 'toothbrush', 'toothpaste', 'toilet paper']
  },
  'Companion': {
    dog: ['companion', 'pet', 'dog', 'coat', 'harness', 'leash', 'booties', 'bowl', 'backpack', 'collar', 'safety light'],
    'dog-sleep': ['companion sleep', 'pet sleep', 'dog sleep', 'pet bed', 'pet pad', 'pet sleeping bag', 'pet fleece']
  },
  // `electronics` is a role of its own: the optimizer draws a column per sub and
  // the pack groups per sub, so a speaker filed as the generic `Other` bucket
  // would sit under the wrong caption on both. Tokens mirror the detector's
  // electronics rule (including the 'bluetooh' spelling real files use).
  'Other': { electronics: ['electronics', 'speaker', 'headphone', 'earphone', 'earbud', 'airpod', 'headset', 'bluetooth', 'bluetooh', 'soundbar', 'e-reader', 'kindle'],
    Other: ['other', 'misc', 'miscellaneous', 'wallet', 'keys', 'id', 'trekking poles', 'camera'] }
};

// A PHONE'S ACCESSORIES ARE NOT THE PHONE (user report 2026-12-10). The `phone`
// keyword list matches by SUBSTRING, so a "Bike Mobile Holder Clip", a "Phone
// Case" and a "Phone Charger" all answered the Mobile role: one 70 g holder
// covered a requirement the trip states, and the pack stopped asking for the
// phone it holds. The name still has to NAME a phone — a bare "Case" says
// nothing — and the accessory word is what makes it a holder rather than a phone.
// ONE owner: GearPackCore's name-first phone rule reads this same predicate (its
// drift sweep pins the pair), and GearTaxonomy's import rules file the row where
// this answer puts it, Other > Electronics.
var PHONE_NAME_RE = /\b(?:phones?|smartphones?|mobiles?|iphones?|cell ?phones?|tel[e\u00e9]fonos?|celulares?|m[o\u00f3]vil(?:es)?)\b/;
var PHONE_ACCESSORY_RE = /\b(?:holders?|clips?|clamps?|mounts?|cradles?|cases?|covers?|sleeves?|pouch(?:es)?|stands?|tripods?|gimbals?|chargers?|cables?|cords?|docks?|brackets?|adapters?|straps?)\b/;
function isPhoneAccessoryName(name) {
  var n = String(name == null ? '' : name).toLowerCase();
  return PHONE_NAME_RE.test(n) && PHONE_ACCESSORY_RE.test(n);
}

function classifierLayer(catKey, token, name) {
  var spec = LAYER_CLASSIFIER[catKey] || {};
  var layers = Object.keys(spec);
  // The holder/case/charger is the phone's accessory, never the phone role, and
  // it is no other role either: it files under the catch-all (the same answer
  // GearPackCore's classifier gives it). Checked BEFORE the keyword sweep so
  // 'charger' cannot fall through to a role of its own.
  if (spec.phone && isPhoneAccessoryName(name)) return 'other';
  // The PHONE is name-first, like the pack's own classifier: the keyword sweep
  // below is English-only, so a "Teléfono móvil" reached the accessory fallback
  // and the pack asked for a phone the reader already owned (user report
  // 2026-11-29, re-measured here 2026-12-10).
  if (spec.phone && PHONE_NAME_RE.test(String(name == null ? '' : name).toLowerCase())) return 'phone';
  for (var i = 0; i < layers.length; i++) {
    var keywords = spec[layers[i]] || [];
    for (var j = 0; j < keywords.length; j++) {
      if (token.indexOf(keywords[j]) !== -1 || name.indexOf(keywords[j]) !== -1) return layers[i];
    }
  }
  return '';
}

// ═══ Layer classifier — canonical subcategory-driven ════════════════════
// How both surfaces "recognize elements": an item's subcategory token
// ('Clothing 🧥>Socks') maps 1:1 onto the layer column. Tolerates prefixed
// values; falls back to the bare category label when no subcategory exists.
// Returns the layer key ('active', 'static', 'shell', …, 'Other') or ''
// when the category's subs don't recognize the token.
// Does this NAME claim to be an insulating garment? Reads the classifier's own
// `static` alias list rather than a second, hand-kept copy, so the fixture stays
// the only declaration of the words.
//
// Three entries in that list name a ROLE, not a garment, and are excluded:
// 'static', 'camp' and 'insulation' are SUBCATEGORY values. Matched against a
// name they are far too greedy — 'camp' is what made "Camp Booties" classify as
// an insulating layer, reclassifying a correct `acc`. A garment says "puffy",
// "parka", "fleece"; it does not say "camp".
var STATIC_ROLE_WORDS = { 'static': 1, 'camp': 1, 'insulation': 1 };
function isInsulatingByName(name) {
  var n = String(name || '').toLowerCase();
  var list = (LAYER_CLASSIFIER['Clothing'] || {}).static || [];
  for (var i = 0; i < list.length; i++) {
    if (STATIC_ROLE_WORDS[list[i]]) continue;
    if (n.indexOf(list[i]) >= 0) return true;
  }
  return false;
}

// Does this NAME claim to stop weather? The `shell` alias list covers the real
// products ("Rain Shell", "Windbreaker", "Softshell"); the bare `rain` /
// `waterproof` probes are added for the compounds the list does not enumerate
// ("Rain Vest", "Waterproof Smock"), which would otherwise fall through to the
// insulating rule and be called a fleece.
function isWeatherproofByName(name) {
  var n = String(name || '').toLowerCase();
  if (n.indexOf('rain') >= 0 || n.indexOf('waterproof') >= 0) return true;
  var list = (LAYER_CLASSIFIER['Clothing'] || {}).shell || [];
  for (var i = 0; i < list.length; i++) if (n.indexOf(list[i]) >= 0) return true;
  return false;
}

/**
 * Does this NAME state one of the three WORN roles outright — socks, shoes,
 * gloves? ('socks' | 'shoes' | 'gloves' | '')
 *
 * These three are the roles a name can state unambiguously and a filing can get
 * wrong: they are whole garments, not layer types, so "Ankle Liner Socks" filed
 * under `Clothing > Active` says Active when the item plainly says Socks (user
 * report). The engine answers it once here, from the SAME alias lists
 * `classifierLayer` reads — no second word list — and `GearPackCore._layer`
 * asks this seam rather than keeping its own copy of the idea.
 *
 * Order matters and is the classifier's: socks before shoes, because a name can
 * carry both ("Wool Socks for Trail Shoes" is socks) — and booties/liners stay
 * with the foot, where the vocabulary files them.
 */
function wornRoleByName(name) {
  return _roleByName(name, ['socks', 'shoes', 'gloves'], ['Clothing']);
}

/**
 * Does this NAME state a CONSUMED role outright — food you eat rather than
 * gear you carry? ('food' | '')
 *
 * The sibling of `wornRoleByName`, and it exists for the same reason: "what
 * role does this row count as" is ONE question with several answers, and a
 * surface that keeps its own list gets one of them wrong. `food` was the
 * omission — a "Freeze-Dried Meal — Kit Recommended · Cooking & hydration for
 * the trip" row rendered Carry, which is what a freeze-dried meal is not (user
 * report: "this should be consumable"). The catalogue no longer suggests that
 * row, but the rule still governs any meal a user owns.
 *
 * It reads the SAME `LAYER_CLASSIFIER` alias lists `classifierLayer` reads, so
 * no new vocabulary is introduced and the fixture stays the only place the words
 * are declared. Every category that declares a `food` list is scanned, not only
 * Cook & Hydration: a filing can put a meal anywhere and this is a question
 * about the NAME.
 *
 * Note what is deliberately NOT here. `filter`, `bottle`, `stove` and
 * `cookware` are Cook & Hydration base roles because you CARRY them — a
 * filter is not eaten. Water is consumed, but it is not gear either, and the
 * engine already owns it as `CONSUMABLE_MODEL`: the trip's requirement scaled
 * by length, which is a different question from what one row counts as.
 */
function consumedRoleByName(name) {
  var cats = [];
  for (var c in LAYER_CLASSIFIER) {
    if (Object.prototype.hasOwnProperty.call(LAYER_CLASSIFIER, c)) cats.push(c);
  }
  return _roleByName(name, ['food'], cats);
}

/**
 * The shared body of the role seams: a name STATES a role when it contains one
 * of that role's declared words. One helper, so "what counts as naming a role"
 * cannot come to mean two things — which is how the worn answer and the
 * consumed answer could each be right about their own list while disagreeing
 * about a meal.
 *
 * Roles are tried in the order given, because a name can carry two of them
 * ("Wool Socks for Trail Shoes" is socks, not shoes).
 */
function _roleByName(name, roles, cats) {
  var n = String(name || '').toLowerCase();
  if (!n) return '';
  for (var i = 0; i < roles.length; i++) {
    var role = roles[i];
    for (var ci = 0; ci < cats.length; ci++) {
      var list = (LAYER_CLASSIFIER[cats[ci]] || {})[role] || [];
      for (var j = 0; j < list.length; j++) {
        if (n.indexOf(list[j]) !== -1) return role;
      }
    }
  }
  return '';
}

/**
 * estimatedWeight(name, layer) — the engine's answer to "how heavy is this?"
 * for an item the user has NOT weighed.
 *
 * Estimation is the ENGINE's job, not a widget's: the catalog already states a
 * per-item weight for every suggestion ('150 g', '450 g'), so a surface that
 * invents its own fallback is answering a question the engine can answer. This
 * is that answer, and it is the same number a RECOMMENDATION row states — so a
 * pack made of recommendations and a pack of the user's own unweighed gear
 * cannot disagree.
 *
 * Order: the catalog's own per-item weight (most specific, and already what a
 * recommendation shows), then the layer's typical weight, then 0. A name that
 * matches nothing on a layer nothing claims is genuinely unknown — 0 is honest
 * there, and callers decide what an unknown row means.
 */
/**
 * Retired and alternate spellings of a CATALOG item, mapped to the canonical
 * name the app now publishes. Lower-cased keys; the values are catalog names.
 *
 * A catalog rename would otherwise be a silent data change: the per-item
 * lookup below matches by EXACT name, so a user's own `Down Parka` — and every
 * row, ghost and stored name that says it — would stop finding the catalog's
 * 450 g and quietly fall back to the layer typical (350 g). The recommendation
 * would say `Down Jacket` and the weight next to the user's parka would change
 * by 100 g with nothing to explain it.
 *
 * So the rename is a NAME the engine knows, not a key it forgets: this table is
 * the one place a spelling is retired, and both the weight lookup and any
 * surface comparing a recommendation with an owned row ask it. Deliberately NOT
 * a migration of the user's data — `td_gear_checklist` is keyed by the name an
 * item was packed under, so renaming a stored item would orphan its packed
 * state; the item keeps the name the user gave it and the engine recognises it.
 *
 * 'Down Puff' is here because it is the same garment in the other common
 * spelling (and a brand-ish one), and a user who typed it should get the same
 * 450 g rather than the layer fallback.
 */
var CATALOG_NAME_ALIASES = {
  'down parka': 'Down Jacket',
  'down puff': 'Down Jacket',
};

/**
 * The canonical CATALOG name for a name, or '' when it is not a catalog name at
 * all. Asks the alias table only — an unlisted name is returned untouched by
 * `catalogNameFor` callers that pass it through, so this never rewrites a
 * user's own wording.
 */
function catalogNameFor(name) {
  var raw = String(name == null ? '' : name).trim();
  if (!raw) return '';
  var key = raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (Object.prototype.hasOwnProperty.call(CATALOG_NAME_ALIASES, key)) return CATALOG_NAME_ALIASES[key];
  return raw;
}

/**
 * The SUGGEST row a name denotes, with the category it lives under — the ONE
 * name matcher (`catalogNameFor` + a case/space-tolerant compare) for catalog
 * lookups. Returns `{ catKey, row }` or null; the answer is a LIVE reference to
 * the row, so a caller that reads `temp`/`act` reads the catalog's own values.
 */
function catalogRouteFor(name) {
  var want = catalogNameFor(name).toLowerCase().trim();
  if (!want) return null;
  for (var catKey in SUGGEST) {
    if (!Object.prototype.hasOwnProperty.call(SUGGEST, catKey)) continue;
    var bucket = SUGGEST[catKey];
    if (!Array.isArray(bucket)) continue;
    for (var i = 0; i < bucket.length; i++) {
      var entry = bucket[i];
      if (entry && String(entry.name || '').toLowerCase().trim() === want) {
        return { catKey: catKey, row: entry };
      }
    }
  }
  return null;
}

/**
 * The `bestForTemp` / `bestForActivity` strings a catalog row implies for a
 * STORED gear item — exactly what the starter closet seeds and what the Gear
 * Closet, the pack's detail popover and the optimizer read back. Owned by the
 * engine so the seeder (`globalGenerateSampleGear`) and the one-pass heal of an
 * already-seeded cache (`appDataStore.healSampleGearBands`) cannot disagree
 * about what a row means.
 *
 * Sleep top/bottom rows USED to be seeded UNCONSTRAINED ('any') on the theory
 * that they are context-specific (a cold merino vs a warm tee). They are not:
 * the catalog grades them by band on purpose (the 195 g thermal top and the
 * 160 g thermal leggings own the freezing pair, the merino 2–5 °C, the tee and
 * shorts the warm window). Seeding all of them as 'any' threw that grading away
 * and made every sleep garment cover every band, which is how the closet's
 * duplicate view came to recommend selling the heavier thermal leggings against
 * the summer pair "covering the same temperature range" (user report 2026-11).
 * A seeded sleep garment now carries the row's own rating.
 */
function catalogBandsFor(catKey, entry) {
  if (!entry) return { bestForTemp: 'any', bestForActivity: 'any' };
  var temps = (Array.isArray(entry.temp) && entry.temp.length) ? entry.temp : ['any'];
  var acts = Array.isArray(entry.act) && entry.act.length ? entry.act : ['any'];
  return {
    bestForTemp: temps.map(function (band) { return TEMP_TOKEN_BY_KEY[band] || band; }).join(';'),
    bestForActivity: acts.join(';')
  };
}

// Layer → canonical GearTaxonomy subcategory name, per SUGGEST category. This
// is the ONE copy: the starter closet (`globalGenerateSampleGear`) seeds a
// stored `subcategory` token from it, and the store's heal of an already-seeded
// cache (`appDataStore.healSampleGearSubcategories`) derives the SAME token
// from the same row. It used to live in the onboarding script, where it drifted:
// the Backpack category had no key at all, so every pack generated
// `subcategory: []` and the closet filed all four under a duplicate "Backpack"
// sub instead of Pack / Pack Liner / Waterproof Cover. Every SUGGEST layer must
// answer here — the starter-closet test asserts it per entry, so a new catalog
// layer without a sub fails instead of silently seeding a blank one.
const SAMPLE_SUBCAT_BY_LAYER = Object.freeze({
  'Backpack': Object.freeze({ carry: 'Pack', liner: 'Pack Liner', cover: 'Waterproof Cover' }),
  'Clothing': Object.freeze({ active: 'Active Layer', bottom: 'Bottoms', shoes: 'Shoes', socks: 'Socks', acc: 'Head', gloves: 'Gloves', shell: 'Shell', static: 'Static' }),
  'Sleep': Object.freeze({ pad: 'Pad', bag: 'Bag', top: 'Top', bottom: 'Bottoms', acc: 'Accessories' }),
  'Shelter': Object.freeze({ tent: 'Tent', tarp: 'Tarp', bivy: 'Bivy', ground: 'Groundsheet', stakes: 'Stakes' }),
  'Cook & Hydration': Object.freeze({ stove: 'Stove', 'winter-fuel': 'Winter Fuel', cookware: 'Cookware', filter: 'Filter', bottle: 'Bottle', food: 'Food' }),
  // `phone` is the engine's own role; its sub is 'Mobile' (GearTaxonomy's
  // ESSENTIALS subs), not 'Navigation'.
  'Essentials': Object.freeze({ nav: 'Navigation', phone: 'Mobile', first: 'First Aid', light: 'Headlamp', poles: 'Poles', repair: 'Repair', sun: 'Sun Protection' }),
  'Companion': Object.freeze({ dog: 'Dog Gear', 'dog-sleep': 'Dog Sleep' }),
  // `electronics` is the personal-electronics sub (speaker, earbuds, e-reader)
  // — separate from the `power` role in Essentials, which is the lamp/battery/
  // cable a trip needs. `hygiene` is the dental/wash kit, moved here from
  // Essentials (user request 2026-11-26) with its role unchanged.
  'Other': Object.freeze({ electronics: 'Electronics', hygiene: 'Hygiene', Other: 'Any' })
});

/** Canonical subcategory name for a catalog row, or '' when the catalog owns no
 *  sub for that layer. Callers decide what to do with '' (the seeder leaves the
 *  item unfiled rather than inventing a token). */
function sampleSubcategoryFor(catKey, layer) {
  var byLayer = SAMPLE_SUBCAT_BY_LAYER[catKey];
  if (!byLayer) return '';
  return byLayer[layer] || '';
}

// MEMOISED (performance audit 2026-11-22): this is the pack's hottest pure
// call — every suggestion row asks it on every render, and one pack/unpack
// press re-renders the whole list. The catalog scan below is linear in SUGGEST,
// so a bounded memo keyed on BOTH inputs (the resolved name and the layer)
// removes the repeat without changing a single answer. Pure: no storage, no
// globals, no mutation — a hit and a miss return the same grams.
var _estimatedWeightCache = {};
var _estimatedWeightCacheN = 0;
var _ESTIMATED_WEIGHT_CACHE_MAX = 1000;
function estimatedWeight(name, layer) {
  var want = catalogNameFor(name).toLowerCase().trim();
  var cacheKey = want + '\u0001' + String(layer == null ? '' : layer);
  if (Object.prototype.hasOwnProperty.call(_estimatedWeightCache, cacheKey)) return _estimatedWeightCache[cacheKey];
  var remember = function (grams) {
    if (_estimatedWeightCacheN >= _ESTIMATED_WEIGHT_CACHE_MAX) {
      _estimatedWeightCache = {};
      _estimatedWeightCacheN = 0;
    }
    _estimatedWeightCache[cacheKey] = grams;
    _estimatedWeightCacheN++;
    return grams;
  };
  if (want) {
    for (var layerKey in SUGGEST) {
      if (!Object.prototype.hasOwnProperty.call(SUGGEST, layerKey)) continue;
      var bucket = SUGGEST[layerKey];
      if (!Array.isArray(bucket)) continue;
      for (var i = 0; i < bucket.length; i++) {
        var entry = bucket[i];
        if (!entry || String(entry.name || '').toLowerCase().trim() !== want) continue;
        var grams = _grams(entry.wt);
        if (grams > 0) return remember(grams);
      }
    }
  }
  var cls = String(layer == null ? '' : layer);
  var typical = TYPICAL_LAYER_ESTIMATE[cls];
  return remember(typical != null ? typical : 0);
}

// Layer-level typical grams, the fallback when no catalog item matches. THE
// ENGINE'S COPY, and now the ONLY one: `GearPackCore`'s private
// `TYPICAL_LAYER_WEIGHTS` was deleted rather than kept as a fallback, so there
// is no second opinion to drift (AGENTS §8, "the engine owns every estimate").
// Every key here is a layer CLASS — the token `_layer()`/`layerFor()` return —
// and the vocabulary is pinned by the drift test in GearKit.tests.js, which
// fails on a key that is not a live class AND on a live class with no entry.
// It is EXPORTED for that check: the table is the engine's public answer to
// "how heavy is this layer", and a contract nobody can read is a contract
// nobody can keep honest.
//
// The carry entry was the one hole, and it was a typo: the key read `pack`,
// which is not a layer token anywhere (`LAYER_LABELS` and every `_layer()` rule
// say `carry`), so the branch was dead and a user's OWN unweighed backpack
// estimated 0 g — the catalog only rescues it by exact name ('Daypack 20–25 L'),
// which a pack named for its model ('Kestrel 28') never is. It is the
// daypack's figure, the smaller of the two carry answers, because a named
// catalog pack resolves to its own `wt` first (450 g daypack / 1100 g
// overnight) and this entry is what an unrecognised pack falls back to.
var TYPICAL_LAYER_ESTIMATE = {
  active: 150, bottom: 280, shoes: 350, socks: 45, gloves: 55,
  insulation: 350, shell: 300, pad: 450, bag: 700, tent: 1100, accessory: 60,
  carry: 450, cover: 90, 'dog': 180, 'dog-sleep': 160, top: 160, tarp: 280, bivy: 310,
  ground: 120, stakes: 60, stove: 200, 'winter-fuel': 230, cookware: 130,
  filter: 90, bottle: 60, food: 120, nav: 85, first: 120,
  light: 60, repair: 45, sun: 50, liner: 45, other: 100, phone: 220,
  // Trekking poles: a pair of alloy poles, the row the hike ladder asks for.
  poles: 480
};

// '150 g' / '1.1 kg' → grams. Same rule the pack's _parseGrams applies, so a
// recommendation row and this seam parse the same string the same way.
function _grams(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  var m = /^\s*(\d+(?:\.\d+)?)\s*(kg|g)?/i.exec(String(v == null ? '' : v));
  if (!m) return 0;
  var n = Number(m[1]);
  if (!isFinite(n)) return 0;
  return String(m[2] || '').toLowerCase() === 'kg' ? n * 1000 : n;
}

function layerFor(item, catKey) {
  var sub = String(item.subcategory || '').toLowerCase();
  var token = sub;
  // Backpack main category (the taxonomy's LEADING category, since the pack is
  // the primary carry): every item bucketed there maps to the single `carry`
  // column. `carry` — not `pack` — is the token, because it is the one the
  // catalog publishes, the one `TYPICAL_LAYER_WEIGHTS`/`estimatedWeight` answer
  // and the one the gear pack's own layer class uses; the panel's column map
  // points its 'Pack' SUBCATEGORY at it. Additive — no other consumer passes
  // this catKey today.
  // The pack's own subs decide the role (user request: Pack / Pack Liner /
  // Waterproof Cover / Other). A liner or a cover is not a second pack — if
  // they all answered `carry` the pack's one-row-per-layer rule would let a
  // liner displace the pack, and the optimizer's three columns could never be
  // filled. The fallback stays `carry`: an unfiled or legacy pack row is the
  // bag.
  if (catKey === 'Backpack') {
    var bpSub = String(item.subcategory || '').toLowerCase();
    var bpSeg = bpSub.indexOf('>') >= 0 ? bpSub.slice(bpSub.lastIndexOf('>') + 1) : bpSub;
    bpSeg = bpSeg.trim();
    var bpName = String(item.name || item.item || '').toLowerCase();
    if (bpSeg === 'pack liner' || (!bpSeg && /pack liner|liner bag/.test(bpName))) return 'liner';
    if (bpSeg === 'waterproof cover' || (!bpSeg && /pack cover|rain cover/.test(bpName))) return 'cover';
    if (bpSeg === 'other') return 'other';
    return 'carry';
  }
  var name = String(item.name || item.item || '').toLowerCase();
  var gt = token.indexOf('>');
  if (gt >= 0) token = token.slice(gt + 1);
  token = token.replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  if (!token) token = String(item.category || '').replace(/[^a-z0-9 ]/g, '').trim();
  if (catKey === 'Clothing') {
    // NAME-FIRST insulation, ahead of the subcategory token rules.
    //
    // `shell` is a broad outerwear bucket, so a warm garment filed under
    // `Clothing > Shell` classified as a shell and then SATISFIED a rain
    // requirement: a Down Parka answered "you need a shell for rain", while the
    // optimizer named a Fleece / Grid Layer for the same layer. The same item
    // filed as `> Insulation` classified as `static` — so one garment, two
    // answers, decided by how the user happened to file it (user report).
    //
    // The NAME is the better signal than the filing, but only for a garment
    // that carries no water/wind claim of its own: "Rain Shell" and
    // "Windbreaker" must stay shells. The guard is what stops this rule from
    // also swallowing "Softshell Pants" and "Camp Booties", which the
    // subcategory rules classify correctly today.
    //
    // It reads the SAME alias lists the rest of the classifier uses, so no new
    // vocabulary is introduced and the fixture stays the only place the words
    // are declared.
    if (isInsulatingByName(name) && !isWeatherproofByName(name)) return 'static';
    // NAME-FIRST for the WORN roles, for the same reason as the rule above: the
    // name is the better signal than the filing (user report: "Ankle Liner
    // Socks … (active layer → socks) should usually be worn" — socks filed under
    // `Clothing > Active`, so the generic baselayer token answered before the
    // word "Socks" in the item's own name was ever read, and a WORN layer was
    // filed as a carried baselayer).
    //
    // Scoped to the three roles a name names unambiguously, and to the GENERIC
    // tokens only (`active`, `base layer`): those describe a layer TYPE, not a
    // garment, so nothing is lost when the name overrides them — whereas an
    // explicit filing (`Bottom`, `Shell`) still wins below, because a specific
    // filing is a decision rather than a slip. Same alias lists as everywhere
    // else, so no new vocabulary and the fixture stays the only word list.
    var wornRole = wornRoleByName(name);
    if (wornRole && (token.indexOf('active') >= 0 || token.indexOf('base') >= 0)) return wornRole;
    if (token.indexOf('active') >= 0) return 'active';
    if (token.indexOf('camp') >= 0 || token.indexOf('insulation') >= 0 || token.indexOf('puffy') >= 0 || token.indexOf('down') >= 0) return 'static';
    if (token.indexOf('shell') >= 0) return 'shell';
    if (token.indexOf('bottom') >= 0) return 'bottom';
    if (token.indexOf('sock') >= 0) return 'socks';
    if (token.indexOf('shoe') >= 0) return 'shoes';
    if (token.indexOf('glove') >= 0) return 'gloves';
    // Head and Neck are filing subs of the ONE accessory role. Reading them
    // here keeps `layerFor` answering `acc` for a beanie/buff saved under the
    // new subcategories, exactly as it does for `Accessories`.
    if (token.indexOf('head') >= 0 || token.indexOf('neck') >= 0) return 'acc';
    if (token.indexOf('accessor') >= 0) return 'acc';
    if (token.indexOf('base') >= 0) return 'active';
    return classifierLayer(catKey, token, name);
  }
  if (catKey === 'Companion') {
    if (token.indexOf('sleep') >= 0) return 'dog-sleep';
    return classifierLayer(catKey, token, name) || 'dog';
  }
  if (catKey === 'Sleep') {
    if (token.indexOf('pad') >= 0) return 'pad';
    if (token.indexOf('bag') >= 0 || token.indexOf('quilt') >= 0) return 'bag';
    if (token.indexOf('top') >= 0) return 'top';
    if (token.indexOf('bottom') >= 0) return 'bottom';
    if (token.indexOf('accessor') >= 0) return 'acc';
    return classifierLayer(catKey, token, name);
  }
  if (catKey === 'Shelter') {
    if (token.indexOf('tent') >= 0) return 'tent';
    if (token.indexOf('tarp') >= 0) return 'tarp';
    if (token.indexOf('bivy') >= 0) return 'bivy';
    if (token.indexOf('ground') >= 0 || token.indexOf('footprint') >= 0) return 'ground';
    if (token.indexOf('stake') >= 0) return 'stakes';
    return classifierLayer(catKey, token, name);
  }
  if (catKey === 'Cook & Hydration') {
    // Fuel is a distinct recommendation role, not another stove candidate.
    // The name check intentionally runs before the legacy `Stove`
    // subcategory so old rows such as `Cook & Hydration>Stove / Winter Gas
    // Mix` are separated without rewriting persisted closet data.
    if (token.indexOf('winter fuel') >= 0 || /winter gas|isobutane|white gas|four[ -]season fuel|fuel mix/.test(name)) return 'winter-fuel';
    if (token.indexOf('stove') >= 0) return 'stove';
    if (token.indexOf('cook') >= 0 || token.indexOf('pot') >= 0 || token.indexOf('pan') >= 0 || token.indexOf('utensil') >= 0) return 'cookware';
    if (token.indexOf('filter') >= 0) return 'filter';
    // 'Hydration' is a FILING sub (GearTaxonomy Cook & Hydration), not a new
    // role: it maps onto an existing column so the optimizer's matrix keeps one
    // column per layer key and no item is listed twice. Kept in step with
    // GearPackCore._layer by the drift sweep.
    if (token.indexOf('bottle') >= 0 || token.indexOf('bladder') >= 0 || token.indexOf('dromedary') >= 0 || token.indexOf('reservoir') >= 0 || token.indexOf('hydration') >= 0) return 'bottle';
    // 'nutrition' is the RETIRED sub name (GearTaxonomy.SUBCATEGORY_ALIASES now
    // reads it as 'Food'); the token stays so a row the one-pass store heal has
    // not rewritten yet still lands in the Food column instead of an orphan.
    if (token.indexOf('food') >= 0 || token.indexOf('meal') >= 0 || token.indexOf('nutrition') >= 0) return 'food';
    return classifierLayer(catKey, token, name);
  }
  if (catKey === 'Other') {
    // The taxonomy moved the Hygiene filing from Essentials to Other, but the
    // hygiene word list lived only on the Essentials branch below — so a
    // toothbrush filed Other>Hygiene answered the generic 'Other' role and its
    // Hygiene column sat permanently empty. Read the same list here.
    if (token.indexOf('hygiene') >= 0) return 'hygiene';
    if (classifierLayer('Essentials', token, name) === 'hygiene') return 'hygiene';
  }
  if (catKey === 'Essentials') {
    if (token.indexOf('navigation') >= 0 || token.indexOf('gps') >= 0 || token.indexOf('map') >= 0 || token.indexOf('compass') >= 0) return 'nav';
    if (token.indexOf('first aid') >= 0 || token.indexOf('fak') >= 0 || token.indexOf('medic') >= 0) return 'first';
    if (token.indexOf('headlamp') >= 0 || token.indexOf('lamp') >= 0 || token.indexOf('light') >= 0) return 'light';
    // POLES is its own Essentials role, and the NAME must be read before the
    // generic keyword sweep below: 'Ultralight Carbon Trekking Poles' contains
    // 'light', which that sweep took for a headlamp and filed a pair of poles
    // as Essentials > Headlamp (user report 2026-11-25: "Ultralight Carbon
    // Trekking Poles is a essentials->poles but it is displayed as
    // essentails->headlamp"). The word-boundary test is what keeps 'poles'
    // from also claiming 'pole tent' rows filed under Shelter — those never
    // reach this catKey.
    if (token.indexOf('pole') >= 0 || /\bpoles?\b/.test(name)) return 'poles';
    if (token.indexOf('repair') >= 0 || token.indexOf('tape') >= 0 || token.indexOf('patch') >= 0) return 'repair';
    // Eyewear is a CLOTHING accessory, not an Essentials role: sunglasses,
    // goggles and "eye protection" all answer the Accessories requirement.
    // The rule is answered before the `sun` line below, which used to swallow
    // 'sunglasses' into the sunscreen role and let a pair of sunglasses cover
    // the sunscreen requirement, so the pack stopped asking for sunscreen.
    //
    // The NAME is checked as well as the subcategory token, because the taxonomy
    // files a sun item under the SAME 'Sun Protection' sub an eyewear item gets
    // (GearTaxonomy's Essentials subs are frozen), so a pair of sunglasses saved
    // with sub 'Sun Protection' is only distinguishable by its name.
    if (token.indexOf('sunglass') >= 0 || name.indexOf('sunglass') >= 0 ||
        token.indexOf('eye protection') >= 0 || name.indexOf('eye protection') >= 0 ||
        token.indexOf('goggles') >= 0 || name.indexOf('goggles') >= 0) return 'acc';
    if (token.indexOf('sun') >= 0 || token.indexOf('sunscreen') >= 0 || token.indexOf('hat') >= 0) return 'sun';
    return classifierLayer(catKey, token, name);
  }
  return classifierLayer(catKey, token, name) || 'Other';
}

// SUN-ONLY OWNED GEAR — the owned half of the catalog's `sunOnly` gate.
//
// A pair of sunglasses is the ONE accessory the engine gates on the sun
// condition: the catalog row carries `sunOnly: true` and `suggestFor` drops it
// unless the trip STATES a UV index at or above the engine threshold (see
// `sunProtectionFires`). An item the user OWNS carries no such flag, and its
// classifier layer is the always-required `acc` — so without this predicate the
// closet quietly out-voted the forecast, and a cold, clear-sky trip with no
// stated UV was still told to pack sunglasses because the user's own pair
// filled the required accessory role (user report: "the app is still
// recommending me sunglasses"). `isSunOnlyItem` is the name rule both halves
// read, so the catalog gate and the owned gate cannot drift apart.
//
// Deliberately NOT the goggles / "eye protection" names: those are the same
// Clothing accessory (`acc`) as the sunglasses, and an accessory is required on
// every trip, so gating them behind a UV reading would hide gear the trip
// already carries. This predicate exists precisely for the sunglasses an owner
// files as an ordinary accessory.
function isSunOnlyItem(item) {
  var n = String((item && item.name) || '').toLowerCase();
  return n.indexOf('sunglass') !== -1 || n.indexOf('shades') !== -1;
}

// ═══ Coverage model — essential layers per category × band ═══════════════
// The optimizer's matrix and the pack's missing-mandatory list both derive
// from this: base layers are always required; tiers add more as it gets
// colder. Weather overrides (rain/wind) are surface concerns applied on top.
//
// THE KEY ORDER IS THE TAXONOMY ORDER (Backpack first), and it is load-bearing
// rather than cosmetic: `strategyPlan` walks `Object.keys(LAYER_SETS)`, so this
// literal IS the planned set and its order is the order a surface iterating the
// plan sees. GearKit.tests.js pins the three (ladder / plan / taxonomy) together
// so a category can never again be added to one and missed by another.
var LAYER_SETS = {
  // The pack is a REQUIRED role at EVERY band and EVERY shape (user request:
  // a daypack on a day trip, a 45–65 L pack on a night out — the size changes,
  // the fact that you carry something does not). It is the only category whose
  // requirement is band-independent, which is also why it declares no tiers:
  // a carry item is chosen by capacity, never by temperature.
  //
  // It was absent here while the catalog published two `carry` rows, and that
  // absence is what made the recommendation invisible: the requirement ladder is
  // what a surface asks to know what the trip asks for, so a layer with no
  // entry here is a layer no surface has a reason to render.
  'Backpack': { anyOf: [], base: ['carry'], tiers: [] },
  'Clothing': {
    anyOf: [],
    // Footwear + socks are ALWAYS required (sandals/liner socks when hot,
    // boots/merino when cold — the SUGGEST catalog picks by band). Headwear
    // (acc) too — a sun cap when warm, beanie/buff when cold. Thin gloves
    // from 8–12°C down; the SHELL from 8–12°C down too; static (a fleece over
    // the active layer) only from 0–2°C.
    //
    // The shell used to wait for 0–2°C unless it rained or blew: a clear 9 °C
    // walk asked for a hoodie and nothing over it, and the optimizer's Shell
    // column read 0 while the user was told they were covered (user report:
    // "at 9 degrees walk, with a hoodie only it is too little … we are missing
    // some shell clothing"). A wind shell is the layer that makes a cool,
    // exposed walk work, so it is a TEMPERATURE requirement now — the catalog
    // still answers it with the light windbreaker in wind and the rain shell
    // when it is wet.
    base: ['active', 'bottom', 'shoes', 'socks', 'acc'],
    // TIERS ARE DEGREE CEILINGS, not band indexes. An index belongs to the
    // table's LAYOUT: re-labelling a window once moved 'at: 4' off the band it
    // was written for, and a requirement changed silently. Each value below is
    // the coldest band's upper degree that still carries the role, read against
    // the band's own window, so re-labelling cannot move it.
    tiers: [
      { maxC: 12, add: ['gloves', 'shell'] }, // through the 9–12 °C band
      { maxC: 0, add: ['static'] }            // the −4–0 °C band and colder
    ]
  },
  // `dog-sleep` is a BASE role — a night out needs the pet's bed whether or
  // not the temperature is freezing (user report: "never recommends a sleep
  // pad for the dog if overnight"). It used to be a tier at band ≤1
  // (`{ at: 1, add: ['dog-sleep'] }`), so a mild overnight trip required the
  // harness, the bowl and the pack and silently dropped the pad — the same
  // "one trip, two answers" split the human's own Sleep category never had,
  // because `pad` is a base role there. The DAY shape trims it
  // (STRATEGY_SHAPE_POLICY.day.Companion), so the only trips that lose it are
  // the ones with no night in them — a shape that genuinely does not sleep out.
  'Companion': { anyOf: [], base: ['dog', 'dog-sleep'], tiers: [] },
  'Sleep': {
    anyOf: [],
    base: ['pad', 'bag'],
    // Sleep clothing is a 4 °C-and-below answer (through 2–4); the accessory is
    // sub-zero only.
    tiers: [
      { maxC: 4, add: ['top', 'bottom'] },
      { maxC: -1, add: ['acc'] }
    ]
  },
  'Shelter': {
    anyOf: [['tent', 'tarp', 'bivy']],
    base: ['stakes'],
    tiers: [{ maxC: 0, add: ['ground'] }]
  },
  'Cook & Hydration': {
    anyOf: [],
    base: ['stove', 'cookware', 'filter', 'bottle'],
    tiers: [{ maxC: 0, add: ['winter-fuel'] }]
  },
  // `light` (Headlamp) is a base role every trip has EXCEPT a day trip — see
  // the `day` trim in STRATEGY_SHAPE_POLICY below (user: "this is added (as a
  // recommendation) only if its an overnight trip"). It stays in the base set
  // rather than moving to the overnight `addLayers` row on purpose: a shape
  // ADD is skipped in Ultralight, so the add spelling silently dropped the
  // headlamp from an Ultralight night out as well — more than was asked for,
  // and a 60 g safety item is not what that mode trades away. A day TRIM
  // applies on every mode, so the one trip that loses it is the one that has
  // no night in it. Its catalog row carries the same gate
  // (`shapes: ['overnight']`), because a ladder-only change still left the day
  // projection's SUGGESTIONS naming one — the leak the Backpack row is gated
  // against.
  // `phone` is a BASE role: a phone is navigation you carry, on every trip and
  // at every band. What is NOT base is its TIER in Ultralight — see
  // `STRATEGY_CATEGORY_POLICY.ultralight['Essentials'].demoteLayers`, which is
  // how "must in Recommended, optional in Ultralight" is stated without the
  // catalogue flag having to know about modes.
  'Essentials': { anyOf: [], base: ['nav', 'phone', 'first', 'light', 'sun', 'repair'], tiers: [] },
  // `Other` is the OPPOSITE of a base role: miscellaneous gear a trip may or
  // may not carry (keys, a camera, a towel, a console). Declaring it base made
  // every Other row read "always carried" and counted it as a required layer
  // at every band (user report: "others shouldn't be always carried"). The row
  // still renders — its items exist — with the engine's own OPTIONAL word.
  'Other': { anyOf: [], base: [], tiers: [] }
};

// The two words a tier can be. ONE vocabulary, declared here, because two
// surfaces render these values and the Gear Pack's own vocabulary drifted from
// the optimizer's before this existed. `RECOMMENDED` is the base kit, the
// temperature ladder and the weather; `OPTIONAL` is the layer a night out adds
// "just in case" — the shape trigger.
var TIER = { RECOMMENDED: 'recommended', OPTIONAL: 'optional' };

// The TIER of one required layer, from the TRIGGER that asked for it. Both
// surfaces render this ONE table (the Gear Pack's row tiers and the optimizer's
// required-slot indicators), so a night-out static layer cannot read as a hard
// requirement on one screen and a suggestion on the other.
function tierForReason(reason) {
  // 'shape' (a night out adds it) and 'optional' (a mode's just-in-case layer)
  // are the two ways a layer is in the plan WITHOUT being required, and the
  // tier is the only place that says so — `reasons` names the trigger, `tiers`
  // states the severity. A third token here means a caller that switches on
  // reasons alone can still be told the severity from `tiers`.
  return (reason === 'shape' || reason === 'optional') ? TIER.OPTIONAL : TIER.RECOMMENDED;
}

function tiersFromReasons(reasons) {
  var out = {};
  for (var k in reasons) if (Object.prototype.hasOwnProperty.call(reasons, k)) out[k] = tierForReason(reasons[k]);
  return out;
}

// @returns {{req: string[], anyOf: string[][], reasons: Object, tiers: Object}}
//   `reasons` attributes every required layer to the TRIGGER that required it
//   — 'base' (always), 'temp' (a cold tier), 'weather' (rain/snow/wind, set
//   in requiredLayersForBand) or 'shape' (a night out, set in
//   requiredLayersForMode) — and `tiers` states the SEVERITY that trigger
//   carries (`TIER.RECOMMENDED` | `TIER.OPTIONAL`, see tierForReason).
//   Together they let a surface
//   say WHY a layer is on the list and HOW HARD it is, instead of re-guessing
//   either from the item's name or rating.
/** Does a degree tier apply to this band? A band that STRADDLES the ceiling
 *  carries it: the band holding 11 °C keeps the shell 11 °C always had, even
 *  though the band also reaches 15. */
function tierApplies(tier, band) {
  if (!band) return false;
  var maxC = Number(tier && tier.maxC);
  if (!isFinite(maxC)) return true;
  if (band.min == null) return true; // the open-cold band sits below every ceiling
  return band.min <= maxC;
}

function requiredLayers(catKey, tempKey) {
  // The band's OWN window decides the tiers, before any rating alias: 18–20
  // borrows the hot band's CATALOG rows, not its temperature.
  var band = tempByKey(normTempKey(tempKey));
  var spec = LAYER_SETS[catKey] || { anyOf: [], base: [], tiers: [] };
  var req = spec.base.slice();
  var reasons = {};
  for (var b = 0; b < spec.base.length; b++) reasons[spec.base[b]] = 'base';
  for (var t = 0; t < spec.tiers.length; t++) {
    if (!tierApplies(spec.tiers[t], band)) continue;
    var add = spec.tiers[t].add;
    for (var a = 0; a < add.length; a++) if (reasons[add[a]] == null) reasons[add[a]] = 'temp';
    req = req.concat(add);
  }
  return { req: req, anyOf: spec.anyOf || [], reasons: reasons, tiers: tiersFromReasons(reasons) };
}

// Declarative cardinality contract shared by the optimizer cards, pack
// summaries and Active Trip list. Every layer contributes one recommended
// item; the shelter group is one system across three alternative layer keys.
// Fuel and stove are separate layers, so winter fuel never competes with (or
// counts as) the single stove recommendation.
var LAYER_SELECTION_POLICY = {
  default: { maxPerLayer: 1 },
  alternativeGroups: [
    { id: 'shelter-system', category: 'Shelter', layers: ['tent', 'tarp', 'bivy'], maxTotal: 1 }
  ]
};

var STRATEGY_CATEGORY_POLICY = {
  ultralight: {
    'Cook & Hydration': {
      excludeLayers: ['stove', 'winter-fuel'],
      suggestionPicks: { cookware: ['suggest-cold-soak-jar'] }
    },
    // Pack waterproofing is the other explicit replacement: the cover role is
    // dropped outright, and the liner role is answered by a refuse bag rather
    // than the purpose-made liner (user request: "in ultralight mode do not
    // recommend a water pack cover or waterproof pack liner, just a trash bag
    // liner should be enough"). Excluding `cover` here also removes it from the
    // requirement ladder (`requiredLayersForMode` applies this list), so the
    // mode never asks for a role its own catalog refuses to offer.
    'Backpack': {
      excludeLayers: ['cover'],
      suggestionPicks: { liner: ['suggest-trash-bag-liner'] }
    },
    // Poles are OFFERED, not required: the mode's premise is the lightest
    // defensible kit, and a trekking pole is the first thing a walker drops
    // when the rungs are optional (user request 2026-12-10: poles are a
    // recommendation on a hike, optional in Ultralight). `demoteLayers`
    // removes the role from `req` and puts it in `optional`, so the plan still
    // names one without counting it as coverage.
    'Essentials': { demoteLayers: ['poles'] },
    /* `keepShapeLayers` — the shape adds this mode still takes.
       A shape ADD is the night's comfort gear (a static layer, something to
       sleep in), and Ultralight skips them because sleeping in what you wore is
       the mode's own answer. The GROUND is not comfort gear: the role exists
       because a night is spent on cold soil, which is true under every shelter
       and *especially* under the tarp Ultralight resolves to at 15–18 °C — the
       exact reason the fixture makes `ground` unconditional instead of a member
       of the shelter anyOf group. Ultralight used to skip this add too, so an
       Ultralight tarp trip was told to carry the tarp and the stakes and no
       floor at all (measured: Recommended requires `stakes,ground` overnight
       from 2–5 °C up, Ultralight required `stakes`). Stated as data rather than
       as a branch so a future mode can name its own exceptions. */
    'Shelter': { keepShapeLayers: ['ground'] },
    // The phone USED to be demoted here (`'Essentials': { demoteLayers:
    // ['phone'] }`), which moved it out of `req` and into `optional` for
    // Ultralight. The intent was "offered, not required" — but no surface paints
    // an OFFER inside a required column, so the practical effect was that an
    // Ultralight plan never showed a phone at all (user report: "I don't see
    // recommended a mobile phone"). A phone is navigation and emergency contact
    // on every trip, so it stays REQUIRED in every mode. The `demoteLayers`
    // mechanism is still supported by `requiredLayersForMode`; no mode declares
    // one today.
  },
  recommended: {
    'Clothing': {
      // The hot-band windbreaker as a JUST-IN-CASE layer (user request: "even in
      // hot conditions I think we should suggest a windbreaker just in case (in
      // recommended)").
      //
      // Why it lives HERE and not only in the catalog: a suggestion nobody
      // renders is a recommendation with no renderable home, and BOTH surfaces
      // only paint what the ladder requires — measured, the `Packable
      // Windbreaker` row was published at 15–18 °C and >18 °C and appeared in
      // NEITHER the optimizer's matrix nor the Gear Pack's rows, in any mode or
      // shape. Putting it in the ladder is what gives it a home; the
      // `Packable Windbreaker` catalog row (Recommended-only) is what answers it.
      //
      // `optionalBands` is what keeps it honest: a windbreaker is a just-in-case
      // layer, so it joins the plan at the two hot bands and nowhere else, and it
      // is TIER OPTIONAL (`reason: 'optional'`), so it never reads as a hard
      // requirement. Recommended-only by construction — the policy is keyed on
      // the mode, so Ultralight's plan does not contain the layer at all, which is
      // what keeps "ultralight is the floor" true and keeps the mode from
      // requiring a layer whose only catalog answer declines it.
      addOptionalLayers: ['shell'],
      addOptionalBands: ['range15_18', 'gt18']
    }
  }
};

// Trip SHAPE — the duration axis, beside mode × weather × activity.
//
// Temperature alone answers "what do I wear while moving", which is why a
// >18 °C hike resolved to sun cap + sun hoody + trail pants + socks +
// sandals and stopped there. A plan that spends a night out is a different
// question: the evening/dawn is colder than the walking band, so a static
// insulation layer belongs in the kit "just in case" even when the day is
// warm (user request). Ultralight is deliberately EXEMPT — the whole point
// of the mode is the lightest defensible kit, and its warm-band answer stays
// the day-hike one. A mode may exclude a role (Ultralight's no-cook cookware
// replacement); a shape only ADDS roles the temperature ladder left out.
// What a NIGHT out adds to a DAY out. Mirrored by
// weatherTriggers-free spec block `strategyShapePolicy` in
// fixtures/gear-optimizer-engine.json5 and drift-pinned beside
// strategyCategoryPolicy — this table used to be a single hardcoded line with
// no spec behind it, which is how an entire strategy axis ends up undocumented.
//
// Every add applies only to a non-day shape and only outside Ultralight: an
// Ultralight bivy tripper who sleeps in their base layer is answering the same
// question well, and the app already offers that answer on purpose (the Sleep
// → Clothing cross-category reuse). The rationale for each role is in the
// fixture block, which is the version to read.
//
// A shape also decides WHICH CATEGORIES the trip has at all: a day out has no
// Sleep and no Shelter plan (a day trip genuinely does not need a tent or a
// bag), expressed here as `exclude` so the whole shape axis stays one table.
// Both surfaces had implemented this gate themselves — the pack with a literal
// category list, the optimizer inside its weight/summary loops — which is how
// a day trip could be told to carry a shelter by one surface and not the other.
//
// `excludeLayers` is the OTHER kind of shape decision: a role REMOVED from a
// category the trip still has. A day trip has no kitchen — that is what
// "fastpack" means, and the no-cook rule existed only on the MODE axis
// (Ultralight), so a day trip in Recommended was told to carry a stove they
// have no intention of using. The engine has no optional-role concept, so a
// removal is a DELETION, and a bare deletion would have made the stove
// unreachable for every day trip: overnight is the only shape left with one,
// and a night out is not a day trip with a stove. The trip you cook on is an
// OVERNIGHT one, so the shape is the whole answer and there is no activity
// exception to write (see the `cookActivities` note below).
//
// The trim is the KITCHEN, not just the burner: `cookware` goes with the
// stove, because a pot is only in the pack to cook with. What a fastpacker
// does NOT drop is water — `filter` and `bottle` are base roles at every
// shape, and `food` is a consumable scaled by trip length rather than a layer
// (user: "if its a day fastpac we don't really need to cook").
//
// ONE list, TWO consumers. `requiredLayersForMode` reads it for the ladder and
// `suggestFor` reads it for the catalog, so the requirement and the advice can
// never disagree about the same trip — which is exactly what happened with
// `addLayers` before the tables were declared. Writing `excludeLayers` here
// WITHOUT teaching the shape table to read it is a silent no-op, so both the
// ladder and the catalog filter below are load-bearing, not belt-and-braces.
var STRATEGY_SHAPE_POLICY = {
  day: {
    'Sleep': { exclude: true },
    'Shelter': { exclude: true },
    // The headlamp, for the same reason the stove goes: a day trip comes home
    // before dark, so it has no night to light (user: "this is added (as a
    // recommendation) only if its an overnight trip"). The `day-dark` shape
    // below is the exception that premise cannot see — a day trip whose clock
    // starts before first light or finishes after last light keeps the lamp. It used to be an
    // Essentials base role at EVERY shape — i.e. a day fastpack was told it
    // must carry one. Expressed as a TRIM rather than as an overnight
    // `addLayers` row on purpose: a shape ADD is skipped in Ultralight, so the
    // add spelling also dropped the headlamp from an Ultralight night out —
    // more than was asked for. A trim runs on every mode, so the only trip
    // that loses it is the one with no night in it.
    'Essentials': { excludeLayers: ['light'] },
    // The whole kitchen, on EVERY activity. This row used to carry a
    // `cookActivities` exception that kept the stove for a day hike, a day
    // walk and a day camp, on the argument that a hiker may boil water at the
    // trailhead. That is a statement about the ACTIVITY, and it put the
    // engine's no-cook answer in the wrong place: a day trip that says
    // "hiking" carried a burner and a pot, and a day trip that said nothing
    // ("All Activities", which was deliberately NOT in the list) did not — so
    // narrowing the trip made the answer heavier, which is backwards. The
    // trip you cook on is an overnight one; `overnight` has no trim, so the
    // kitchen stays reachable exactly where it belongs. The escape hatch
    // itself is gone with the row: `shapeTrimmedLayers` had no other user for
    // `cookActivities`, and a mechanism nothing declares is a mechanism that
    // silently stops working.
    'Cook & Hydration': { excludeLayers: ['stove', 'winter-fuel', 'cookware'] },
    // The pet's bed goes with the human's: a day trip has no night in it, so
    // the Companion category keeps the harness, the leash and the bowl and
    // loses the sleep pad (user report: "we recommend sleep pad for a pet
    // companion even if the trip is not overnight"). Sleep's OWN category is
    // excluded outright for that trip; Companion is not, so the same statement
    // has to be made about the one role inside it that only a night needs. A
    // TRIM and not an overnight `addLayers` row, for the reason the headlamp is
    // one: a shape ADD is skipped in Ultralight, so the add spelling would have
    // dropped the pad from an Ultralight night out as well.
    'Companion': { excludeLayers: ['dog-sleep'] }
  },
  // A DAY TRIP WITH A DARK END. The LENGTH is still a day — no sleep, no
  // shelter, no kitchen — so it INHERITS the day row set and overrides the one
  // thing the clock changes: the headlamp trim (user request: "if the trip
  // starts or finished (or overnight) trip we need to include a headlamp as a
  // recommendation"). A shape rather than a flag on the plan because every
  // consumer — the ladder, the catalog, the pack's row tiers, the mode
  // comparison — already reads the shape, so the fact travels with the value
  // instead of through a second argument each caller could forget.
  'day-dark': { $inherits: 'day', 'Essentials': { excludeLayers: [] } },
  overnight: {
    'Clothing': { addLayers: ['static'] },
    'Sleep': { addLayers: ['top', 'bottom', 'acc'] },
    'Shelter': { addLayers: ['ground'] }
  },
  // A multi-day trek plans the SAME equipment as a night out — the layers, the
  // shelter, the sleep system are not what makes it longer — so it inherits
  // that row set rather than repeating it. The one thing that genuinely
  // differs is LENGTH, and that lives in `minDaysByShape`. Declared as a link
  // so the two cannot drift into disagreeing about which layers a trip away
  // from base carries.
  multi: { $inherits: 'overnight' }
};

// CONSUMABLES — the water and food a trip CARRIES, as opposed to the gear it
// wears. Neither is a closet item you can own per temperature band, so the
// requirement ladder has nothing to say about them and this is the only place
// they are derived. Mirrored by `consumableModel` in
// fixtures/gear-optimizer-engine.json5 and drift-pinned beside the other
// strategy blocks.
//
// Trip LENGTH is the axis that moves both; the temperature band moves water
// only. There is no distance input anywhere in the engine, so length is what
// the caller has, and it is read from the trip draft rather than invented.
// The per-shape floor is what a shape implies when the draft says nothing: a
// day out is one day, a night out two, a multi-day trek three.
//
// This replaces a flat 500 g / 1200 g lump that ignored length for two of the
// three shapes, and that was added on top of the closet's own food weights, so
// those were counted twice. The consumer applies the "greater of requirement
// and what you own" rule; this function only ever answers the REQUIREMENT, so
// the two can never be added together by accident.
var CONSUMABLE_MODEL = {
  waterLitresPerDay: {
    lt0: 2, range0_2: 2, range2_5: 2.5, range5_8: 3,
    range8_12: 3, range12_15: 3.5, range15_18: 4, gt18: 4
  },
  defaultWaterLitresPerDay: 3,
  foodGramsPerDay: 800,
  minDaysByShape: { day: 1, overnight: 2, multi: 3 }
};

// The consumable REQUIREMENT for one scenario, in grams.
//
// `days` is the trip length, floored by the shape: a night out is two days of
// eating whatever the draft claims, because you wake on day two and that is
// still food you carried, and a multi-day trek is three. This is the ONE axis
// that reads the exact shape rather than the base shape it inherits its gear
// from — it is what makes 'multi' a distinct answer instead of a relabelled
// overnight. `tempKey`/`tempC` pick the water rate; an unknown band falls back
// to the model's stated default rather than to zero, because a zero-water pack
// is a wrong number wearing a precise-looking shape.
//
// Returns the two masses separately AND the total, so a consumer can state
// where the weight came from instead of presenting one opaque figure.
function consumableLoad(opts) {
  opts = opts || {};
  var tempKey = normTempKey(opts.tempKey != null ? opts.tempKey
    : bandForTemp(opts.tempC != null ? opts.tempC : 18));
  var shape = normTripShape(opts.shape != null ? opts.shape : opts.tripStyle);
  var days = Number(opts.days);
  if (!isFinite(days) || days < 1) days = 1;
  var minDays = CONSUMABLE_MODEL.minDaysByShape[shape];
  if (!(minDays > 0)) minDays = 1;
  if (days < minDays) days = minDays;
  var litres = CONSUMABLE_MODEL.waterLitresPerDay[tempKey];
  if (!(litres > 0)) litres = CONSUMABLE_MODEL.defaultWaterLitresPerDay;
  var waterG = Math.round(litres * days * 1000);
  var foodG = Math.round(CONSUMABLE_MODEL.foodGramsPerDay * days);
  return {
    days: days,
    shape: shape,
    tempKey: tempKey,
    waterLitresPerDay: litres,
    waterG: waterG,
    foodG: foodG,
    totalG: waterG + foodG
  };
}

// Normalized trip shape. Every spelling a caller may carry maps onto the four
// answers the model has: a day out, a day out that runs into the dark, a night
// away, or a multi-day trek. Unknown / absent = 'day' (today's behaviour), so a
// caller that does not know the shape yet changes nothing.
//
// 'multi' is its OWN answer, not a spelling of 'overnight'. It used to fold
// into 'overnight', which made the simulator's Multi-Day Trip style a filter
// that changed nothing: same layers, same `minDaysByShape`, same food, so the
// Pack Weight & Breakdown card answered a multi-day trek exactly as it answered
// a night out. The fixture has declared a `minDaysByShape.multi` key since it
// was written — a key this function could never produce.
//
// What SEPARATES the two is LENGTH, not gear (see SHAPE_INHERITS): a multi-day
// trek plans the same equipment as a night out and carries more food and water.
function normTripShape(raw) {
  if (raw === true) return 'overnight';
  if (raw == null || raw === '') return 'day';
  var s = String(raw).toLowerCase().trim();
  if (s === 'multi' || s === 'multiday' || s === 'multi-day') return 'multi';
  // A DAY TRIP WITH A DARK END: the length answer of `day`, plus the one item
  // a day trip's shape trims but its clock asks for (the headlamp). Its own
  // answer rather than a flag beside the shape, so every caller that already
  // threads the shape carries the fact without a second argument.
  if (s === 'day-dark' || s === 'daydark') return 'day-dark';
  if (s === 'overnight' || s === 'night' || s === 'camping' || s === 'bivvy' || s === 'bivy') return 'overnight';
  var nights = Number(raw.nights != null ? raw.nights : raw);
  if (isFinite(nights) && nights > 0) return 'overnight';
  return 'day';
}

// The shape a longer trip BUILDS ON, declared in the policy table itself as
// `$inherits` rather than copied row by row.
//
// This is what keeps `multi` a real answer without making it a second copy of
// `overnight`: the two declare the same GEAR, and only the length axis
// (`CONSUMABLE_MODEL.minDaysByShape`) differs. Copying the rows instead is how
// a shape table rots — the copy answers a question that was already answered
// and then drifts from it.
//
// Every GEAR question resolves through here (`strategyShapePolicy`, and so
// `categoryInShape` / `shapeTrimmedLayers` / `requiredLayersForMode`, plus
// `suggestMatchesShape`, whose catalog rows are written against the base
// shapes). Only the LENGTH question does not: `consumableLoad` reads the exact
// shape, which is where 'multi' earns its own row.
function baseTripShape(shape) {
  var key = normTripShape(shape);
  var node = STRATEGY_SHAPE_POLICY[key];
  var from = node && node.$inherits;
  if (!from) return key;
  var inherited = normTripShape(from);
  // A cycle would make the answer depend on iteration order; refuse it rather
  // than resolve one arbitrarily.
  return inherited === key ? key : inherited;
}

function strategyShapePolicy(shape, catKey) {
  // A shape may INHERIT a row set and still OVERRIDE one category — that is
  // how `day-dark` keeps every day rule except the headlamp trim. The exact
  // shape's own category entry wins; everything undeclared falls through to
  // the base shape it inherits, so the override cannot silently drop a row
  // the base declares.
  var key = normTripShape(shape);
  var own = STRATEGY_SHAPE_POLICY[key];
  if (own && own[catKey]) return own[catKey];
  var byShape = STRATEGY_SHAPE_POLICY[baseTripShape(shape)];
  return (byShape && byShape[catKey]) || null;
}

// Is this category part of the plan for this shape at all? A day trip answers
// false for Sleep and Shelter (declarative above); every other combination is
// true, so a caller that does not know the shape changes nothing.
function categoryInShape(catKey, shape) {
  var policy = strategyShapePolicy(shape, catKey);
  return !(policy && policy.exclude === true);
}

// The layers this shape REMOVES from a category it still plans, given the
// trip's activity. Empty for every shape/category pair that declares no
// `excludeLayers`, which is most of them — a caller that does not know the
// shape or the activity changes nothing.
//
// A shape that was NOT supplied is not a day trip here, it is NO TRIP: the
// whole-catalog checklist (the Gear Optimizer with its Live Simulator OFF)
// renders every layer the catalog owns and must not silently lose one. That is
// why this is not `normTripShape`, which folds an absent value to `day` on
// purpose for the CATEGORY gate — a different question with its own contract.
// `completeCatalog` is the same opt-out under its other name.
//
// The shape trim is NOT activity-conditional, and that is the decision rather
// than an omission: the trip you cook on is an overnight one, and `overnight`
// declares no trim at all. The list used to carry a `cookActivities` exception
// that restored the kitchen for a day hike, walk or camp, which made narrowing
// a day trip's activity HEAVIER than leaving it unnarrowed — the opposite of
// what a fastpack means. Nothing declares that key now, so there is nothing
// here to read and no caller to keep in sync: one table, one answer per shape.
function shapeTrimmedLayers(shape, catKey) {
  if (shape == null || shape === '') return [];
  var policy = strategyShapePolicy(shape, catKey);
  var trim = policy && policy.excludeLayers;
  if (!trim || !trim.length) return [];
  return trim;
}

function layerSelectionPolicy(catKey, layer) {
  var group = null;
  for (var i = 0; i < LAYER_SELECTION_POLICY.alternativeGroups.length; i++) {
    var candidate = LAYER_SELECTION_POLICY.alternativeGroups[i];
    if (candidate.category === catKey && candidate.layers.indexOf(layer) !== -1) {
      group = candidate.id;
      break;
    }
  }
  return { maxPerLayer: LAYER_SELECTION_POLICY.default.maxPerLayer, group: group };
}

// ═══ Weather + strategy plan — the SINGLE data fetch for both surfaces ══
// The Gear Optimizer's simulator and the Gear Pack's trip forecast both
// feed ONE canonical weather token, so the weather-adjusted requirement
// spec (and the suggestion catalog lookup) is IDENTICAL on both sides.
// normWeather accepts the simulator's own tokens ('clear'|'rain'|'wind'|
// 'snow'), loose condition strings, and a numeric rain % (the pack's
// forecast). The pack's cold+light-rain rule (>10% when the low is ≤ 8°C)
// is folded in here — it used to live only in the pack.
function weatherGearConfig() {
  try {
    return typeof window !== 'undefined' && window.WEATHER_GEAR_CONFIG ? window.WEATHER_GEAR_CONFIG : null;
  } catch (_) { return null; }
}

function weatherThreshold(path, fallback) {
  var cfg = weatherGearConfig();
  var value = cfg && cfg.thresholds;
  var parts = path.split('.');
  for (var i = 0; i < parts.length && value != null; i++) value = value[parts[i]];
  var numeric = Number(value);
  return value != null && value !== '' && Number.isFinite(numeric) ? numeric : fallback;
}

function normWeather(raw, tempLow) {
  if (raw == null || raw === '') return 'clear';
  // Structured forecast input lets the canonical weatherTriggers thresholds
  // feed strategy requirements. Text/simulator tokens remain supported.
  //
  // Structured forecast input lets the canonical weatherTriggers thresholds
  // feed strategy requirements. Text/simulator tokens remain supported.
  if (typeof raw === 'object') {
    var condition = normWeather(raw.condition || raw.conditions || '', tempLow);
    if (condition !== 'clear') return condition;
    var rainPct = Number(raw.rainPercent != null ? raw.rainPercent : raw.rain);
    var windKmh = Number(raw.windKmh != null ? raw.windKmh : raw.wind);
    // AMOUNT before probability. A block forecast at 12 mm per 3h is a rain
    // trip whatever its chance figure says (the 20%-of-12 mm case a
    // probability-only band scored as "might drizzle"), and a stated snow
    // amount is a snow trip. Both thresholds live in the same fixture as the
    // percentage ones: `rain.advisoryMinMm` (1 mm — the drizzle line) and
    // `snow.advisoryMinMm` (1 mm).
    var precipMm = Number(raw.precipMm != null ? raw.precipMm : raw.rainMm);
    var snowMm = Number(raw.snowMm);
    if (Number.isFinite(snowMm) && snowMm >= weatherThreshold('snow.advisoryMinMm', 1)) return 'snow';
    if (Number.isFinite(precipMm) && precipMm >= weatherThreshold('rain.advisoryMinMm', 1)) return 'rain';
    if (Number.isFinite(rainPct) && rainPct >= weatherThreshold('rain.advisoryMinPercent', 20)) return 'rain';
    // The cold + light-rain refinement, for STRUCTURED input too. It used to
    // live only in the numeric-string branch below, so the rule the fixture
    // declares ("folded into normWeather") could never fire for the structured
    // forecast both surfaces actually pass: 15% rain at a 3°C low resolved to
    // 'clear' and neither surface asked for a shell. Same condition, same
    // threshold, one implementation — the token is the only carrier of it.
    if (Number.isFinite(rainPct) && rainPct > 10 && tempLow != null && Number(tempLow) <= 8) return 'rain';
    if (Number.isFinite(windKmh) && windKmh >= weatherThreshold('wind.advisoryMinKmh', 15)) return 'wind';
    return 'clear';
  }
  var s = String(raw).trim().toLowerCase();
  if (s === 'clear' || s === 'dry' || s === 'none' || s === 'sunny') return 'clear';
  if (s === 'rain' || s === 'snow' || s === 'wind') return s;
  if (s.indexOf('snow') !== -1 || s.indexOf('sleet') !== -1 || s.indexOf('blizzard') !== -1) return 'snow';
  if (s.indexOf('rain') !== -1 || s.indexOf('shower') !== -1 || s.indexOf('drizzle') !== -1 ||
      s.indexOf('storm') !== -1 || s.indexOf('wet') !== -1) return 'rain';
  if (s.indexOf('wind') !== -1) return 'wind';
  // Numeric input is a rain %. The advisory threshold comes from the
  // canonical weatherTriggers fixture when the build has injected it; the
  // cold + light-rain rule remains the pack's conservative refinement.
  var n = parseFloat(s);
  if (!isNaN(n)) {
    if (n >= weatherThreshold('rain.advisoryMinPercent', 20)) return 'rain';
    if (n > 10 && tempLow != null && Number(tempLow) <= 8) return 'rain';
    return 'clear';
  }
  return 'clear';
}

// How BAD the weather is, as opposed to WHAT it is. normWeather answers
// 'rain' vs 'wind'; this answers whether that rain is the 20% that forces a
// shell or the 40% that buys you a storm jacket, using the SAME
// weatherTriggers thresholds from the SAME fixture. It is deliberately a
// separate question from normWeather and NOT a new token: the token is a
// shared vocabulary that catalog `weather` arrays and the two surfaces'
// requirement specs already speak, and a `rain!` spelling would leak into
// every one of them.
//
// A bare token carries no magnitude, so 'rain' from the simulator's dropdown
// is 'advisory' — there is nothing to compare against a threshold. That is
// fail-soft in the right direction: severe gear is offered, never forced,
// and only where a real forecast actually supplied a number.
function weatherSeverity(raw, tempLow) {
  var token = normWeather(raw, tempLow);
  if (token === 'clear') return 'clear';
  var rainPct = NaN;
  var windKmh = NaN;
  var precipMm = NaN;
  if (raw != null && typeof raw === 'object') {
    rainPct = Number(raw.rainPercent != null ? raw.rainPercent : raw.rain);
    windKmh = Number(raw.windKmh != null ? raw.windKmh : raw.wind);
    precipMm = Number(raw.precipMm != null ? raw.precipMm : raw.rainMm);
  } else {
    // A bare number IS a rain % (normWeather's documented numeric input).
    var n = parseFloat(raw);
    if (!isNaN(n)) rainPct = n;
  }
  // The AMOUNT tier promotes the shell answer on its own evidence: 5 mm per 3h
  // is heavy rain, so the catalogue offers the full technical shell + liner
  // whatever the chance figure was.
  if (Number.isFinite(precipMm) && precipMm >= weatherThreshold('rain.criticalMinMm', 5)) return 'critical';
  if (Number.isFinite(rainPct) && rainPct >= weatherThreshold('rain.criticalMinPercent', 40)) return 'critical';
  if (Number.isFinite(windKmh) && windKmh >= weatherThreshold('wind.criticalMinKmh', 30)) return 'critical';
  return 'advisory';
}

// Weather-adjusted requirement spec — the SAME function both surfaces call
// with the same canonical weather token (previously each hand-rolled its own
// override with subtly different triggers). rain/snow force the shell (+
// gloves + headwear at freezing-cold bands); wind forces the shell through
// mild bands. Non-Clothing categories are weather-independent (base spec).
function requiredLayersForBand(catKey, tempKey, weather, uvi, activity) {
  var base = requiredLayers(catKey, tempKey);
  var req = base.req.slice();
  var reasons = {};
  for (var rk in base.reasons) if (Object.prototype.hasOwnProperty.call(base.reasons, rk)) reasons[rk] = base.reasons[rk];
  var w = normWeather(weather);
  var idx = TEMP_IDX[tempKey] != null ? TEMP_IDX[tempKey] : 7;
  if (catKey === 'Clothing') {
    if (w === 'rain' || w === 'snow') {
      if (req.indexOf('shell') === -1) { req.push('shell'); reasons['shell'] = 'weather'; }
      if (idx <= 2) {
        if (req.indexOf('gloves') === -1) { req.push('gloves'); reasons['gloves'] = 'weather'; }
        if (req.indexOf('acc') === -1) { req.push('acc'); reasons['acc'] = 'weather'; }
      }
    } else if (w === 'wind') {
      // Wind protection is a weather requirement, not a temperature-tier
      // exception. A warm, exposed ridge can need a windbreaker just as much
      // as a cool valley; the user's weather choice is the trigger.
      if (req.indexOf('shell') === -1) { req.push('shell'); reasons['shell'] = 'weather'; }
    }
  }
  // ── Sun protection adds no ROLE here ─────────────────────────────────────
  // Eyewear is CLOTHING gear — sunglasses, goggles and eye protection are
  // filed under Accessories (`acc`), where the user files them and where the
  // sun-gated `Sunglasses` catalog row lives. A stated UV index therefore adds
  // no required layer: it offers that row through suggestFor and states the
  // trip's sun advice. The reading is still accepted as this call's 7th
  // argument and on `weather.uvi` because that catalog gate reads it.
  // ── TREKKING POLES on a hike (user request 2026-12-10) ─────────────────
  // A FOOT-TRAVEL role, not a band one: poles are chosen for the ground you
  // walk, so the ACTIVITY is the trigger — hiking asks for them, walking, riding
  // and running do not. Stated as a requirement (`reason: 'base'` — no weather
  // reading asks for them), and Ultralight demotes the role rather than deleting
  // it (`STRATEGY_CATEGORY_POLICY.ultralight['Essentials'].demoteLayers`), which
  // is how "recommended here, optional there" is one ladder with two tiers.
  // A trip that states NO activity is not a hiking trip: `actForCatalog` falls
  // back to a catalogue default, and reading that as "the user hikes" put poles
  // on every unstated plan (caught by the Essentials kit pin).
  var poleAct = String(activity == null ? '' : activity).toLowerCase().trim();
  if (catKey === 'Essentials' && poleAct && actForCatalog(poleAct) === 'hiking'
      && req.indexOf('poles') === -1) {
    req.push('poles');
    reasons['poles'] = 'base';
  }
  // ── A pack liner under HEAVY precipitation ────────────────────────────────
  // A role pushed into the requirement set by a STATED reading, with its
  // catalog half in SUGGEST.Essentials. The reading is
  // the AMOUNT, not the chance — 12 mm per 3h soaks a pack whatever the
  // probability said, while a 90% chance of 0.4 mm is a shower that never
  // reaches the sleeping bag. Thresholds are the fixture's own
  // `rain.criticalMinMm` (5 mm) / `snow.advisoryMinMm` (1 mm), so the engine's
  // amount tier and this role can never disagree about what "heavy" means.
  // The gate is the engine's own CRITICAL grade, so the amount tier (5 mm / 3h)
  // and the probability tier (40%) reach it through one verdict rather than
  // two drifting ones — a liner is what a soaked pack needs either way.
  var linerToken = normWeather(weather, null);
  // …and only for the activities the catalog scores for it: hiking always,
  // walking when the forecast is wet (user request). At critical precipitation
  // both are wet by definition, so the pair above is the whole condition; a
  // ride or a run is not asked for pack waterproofing at all.
  var packAct = actForCatalog(activity);
  if (catKey === 'Backpack' && weatherSeverity(weather) === 'critical'
      && (linerToken === 'rain' || linerToken === 'snow')
      && (packAct === 'hiking' || packAct === 'walk')) {
    // The liner and the cover are the PACK's answer to a soaked pack, so they
    // are required through the Backpack category that owns them (user request:
    // Pack / Pack Liner / Waterproof Cover). Both roles are pushed together:
    // a liner inside the bag and a cover over it are the same wet-weather job
    // asked from two directions, and either one can cover it.
    if (req.indexOf('liner') === -1) { req.push('liner'); reasons['liner'] = 'weather'; }
    if (req.indexOf('cover') === -1) { req.push('cover'); reasons['cover'] = 'weather'; }
  }
  return { req: req, anyOf: base.anyOf || [], reasons: reasons, tiers: tiersFromReasons(reasons) };
}

function strategyCategoryPolicy(mode, catKey, hotMeals) {
  var byMode = STRATEGY_CATEGORY_POLICY[String(mode || '').toLowerCase().trim()];
  var policy = (byMode && byMode[catKey]) || null;
  if (!policy) return null;
  // The kitchen the MEAL PLAN needs is not a mode's to remove. Ultralight
  // trims the stove, the winter fuel and the pot on the premise that the trip
  // cooks nothing and soaks instead — a premise the user's own meal list can
  // contradict, and when it does, the plan wins (user request: "if adding hot
  // meals, we need to recommend a hot stove, fuel etc. regardless of if using
  // ultralight mode would usually recommend cold soak items"). One input, one
  // answer: the ladder and the catalogue both read THIS, so the pack can never
  // keep the stove while the suggestions swap it for a soak jar.
  if (!hotMeals || catKey !== 'Cook & Hydration') return policy;
  return cookingCategoryPolicy(policy);
}

// The catalogue projection of "this trip cooks" — the mode's policy with the
// kitchen roles LEFT IN and the no-cook container taken out of the `cookware`
// picks. Built once: it is a pure function of the (immutable) policy table.
var _cookingPolicyCache = null;
function cookingCategoryPolicy(base) {
  if (_cookingPolicyCache) return _cookingPolicyCache;
  var exclude = (base.excludeLayers || []).filter(function (layer) {
    return layer !== 'stove' && layer !== 'winter-fuel';
  });
  var picks = null;
  if (base.suggestionPicks) {
    picks = {};
    for (var layerKey in base.suggestionPicks) {
      if (!Object.prototype.hasOwnProperty.call(base.suggestionPicks, layerKey)) continue;
      var ids = base.suggestionPicks[layerKey];
      // The soak container is the ANSWER to "you were going to cook, so cook
      // cold". A trip that cooks is offered a pot instead, which is what the
      // catalogue offers for `cookware` when nothing picks for it.
      if (layerKey === 'cookware' && ids && ids.indexOf('suggest-cold-soak-jar') !== -1) continue;
      picks[layerKey] = ids;
    }
  }
  _cookingPolicyCache = {
    excludeLayers: exclude,
    demoteLayers: base.demoteLayers || null,
    suggestionPicks: picks,
    // RELAXING the `cookware` pick is not enough to keep the jar out: dropping
    // the pick lets every `cookware` row through, and the jar is one of them
    // (it is `strategies: ['ultralight']`, so ONLY this mode ever sees it). The
    // exclusion is stated as itself, so the answer does not depend on the
    // catalogue's order or on a pick that happens to be narrower.
    excludeSuggestionIds: ['suggest-cold-soak-jar']
  };
  return _cookingPolicyCache;
}

// Coverage projection for a strategy. The base weather-adjusted requirements
// stay canonical; a mode may remove roles it explicitly replaces (Ultralight
// replaces stove/fuel with cold-soak cookware), and the trip SHAPE may add
// the roles a night out needs beyond the temperature ladder (overnight adds
// one static insulation layer — never to Ultralight, never to a day trip).
function requiredLayersForMode(catKey, tempKey, weather, mode, shape, activity, uvi, hotMeals) {
  // See `_projMemo` for why this is cached and why the copy-out matters.
  // `activity` is part of the key even though the ladder does not consult it
  // today: it is an argument of this function, and a cache keyed on less than
  // the full signature is a cache that answers a question nobody asked.
  // `uvi` is an input for the same reason — a UV-8 trip and a UV-2 trip ask for
  // different roles, so a key that omitted the reading would hand one of them
  // the other's answer.
  var memoKey = catKey + '|' + tempKey + '|' + weatherKey(weather) + '|' + mode + '|'
    + shape + '|' + activity + '|' + readingKey(uvi) + '|' + (hotMeals ? 'hot' : '');
  var memoHit = _projMemo.req[memoKey];
  if (memoHit !== undefined) {
    return {
      req: memoHit.req.slice(),
      anyOf: memoHit.anyOf,
      reasons: memoHit.reasons,
      tiers: memoHit.tiers,
      optional: (memoHit.optional || []).slice(),
      optionalTiers: memoHit.optionalTiers || {}
    };
  }
  var base = requiredLayersForBand(catKey, tempKey, weather, uvi, activity);
  var m = String(mode || '').toLowerCase().trim();
  var policy = strategyCategoryPolicy(m, catKey, hotMeals);
  var req = base.req.slice();
  var reasons = {};
  for (var rk in base.reasons) if (Object.prototype.hasOwnProperty.call(base.reasons, rk)) reasons[rk] = base.reasons[rk];
  if (policy && policy.excludeLayers && policy.excludeLayers.length) {
    req = req.filter(function (layer) { return policy.excludeLayers.indexOf(layer) === -1; });
  }
  // The SHAPE trim runs on every mode, and it runs AFTER the mode trim: a day
  // trip has no kitchen whether you asked for Recommended or Ultralight, and a
  // role the mode already dropped must not come back through the shape.
  // The shape's role list is a property of the trip's LENGTH, not of what the
  // user is doing today — `requiredLayersForBand` consults `activity` only for
  // the pack waterproofing, the one role the catalog scopes by activity.
  var shapeTrim = shapeTrimmedLayers(shape, catKey);
  if (shapeTrim.length) {
    req = req.filter(function (layer) { return shapeTrim.indexOf(layer) === -1; });
  }
  // A shape ADD is the night's comfort gear, and a mode may decline it.
  // Ultralight declines the sleep clothing and the static layer (it sleeps in
  // what it wore), but NOT the ground: see `keepShapeLayers` on the mode's
  // policy below. The exception is data, not a branch on the mode name, so a
  // mode's answer is readable where the mode is declared.
  var shapePolicy = strategyShapePolicy(shape, catKey);
  var add = shapePolicy && shapePolicy.addLayers;
  if (add && add.length && m === 'ultralight') {
    var keepShape = (policy && policy.keepShapeLayers) || [];
    add = add.filter(function (layer) { return keepShape.indexOf(layer) !== -1; });
  }
  if (add && add.length) {
    for (var a = 0; a < add.length; a++) {
      if (req.indexOf(add[a]) !== -1) continue;
      req.push(add[a]);
      reasons[add[a]] = 'shape';
    }
  }
  // The MODE's just-in-case layers, band-gated — and DELIBERATELY NOT in `req`.
  //
  // They used to be pushed onto `req` with reason 'optional', which was wrong in
  // a way no consumer could see: `req` means "this trip NEEDS this layer", and
  // every reader of it counts, scores and reports — the matrix row badge said
  // "covered — 6/6 layers" for five requirements, and the readiness gauge scored
  // a just-in-case 180 g windbreaker as coverage. A tier is a PRESENTATION of a
  // requirement, not a way to smuggle a non-requirement into the requirement set.
  //
  // So the plan answers in two lists: `req` (what the trip needs — the contract
  // every existing consumer already reads) and `optional` (what the mode
  // OFFERS), each with its own tier projection. A surface paints both and counts
  // only the first, and the two can never be confused again.
  // COMFORT STATIC for walking, hiking and cycling. The ladder used to ask for a
  // static layer only from 0–2 °C, so a 12–15 °C hike carried the moving layer
  // and nothing to put on the moment the body stopped producing heat (user
  // report: "for a hiking at 12-15º … we should recommend … just in case a
  // 'static' layer"). A static layer is not cold-weather kit; it is the stop
  // layer, and foot travel in mild weather needs one — the same is true on a
  // bike, where the descent wind is colder than the climb. Up to and including
  // 12–15 °C. The next band is a WARM day (a 15–18 °C low can be an 18–26 °C
  // afternoon) and the engine's warm-day answer stays "no insulation layer";
  // the shape/weather triggers still add one where the night or the forecast
  // asks. Never in Ultralight (whose premise is to carry less and keep moving).
  if (catKey === 'Clothing' && m !== 'ultralight' && req.indexOf('static') === -1) {
    var staticAct = String(activity || '').toLowerCase().trim();
    var footTravel = staticAct === 'walk' || staticAct === 'walking'
      || staticAct === 'hike' || staticAct === 'hiking';
    var cycling = staticAct === 'cycling';
    var staticBandIdx = TEMP_IDX[tempKey] != null ? TEMP_IDX[tempKey] : 7;
    if ((footTravel || cycling) && staticBandIdx <= 5) {
      req.push('static');
      reasons['static'] = 'temp';
    }
  }
  var optional = [];
  if (policy && policy.addOptionalLayers && policy.addOptionalLayers.length) {
    var optBands = policy.addOptionalBands;
    // The shape trim is consulted HERE as well as above, so a just-in-case layer
    // can never resurrect a role the trip's length removed — the same rule the
    // ladder already applies to the mode's `excludeLayers` ("a role the mode
    // already dropped must not come back through a later rule").
    var optTrim = shapeTrim;
    for (var oa = 0; oa < policy.addOptionalLayers.length; oa++) {
      var optLayer = policy.addOptionalLayers[oa];
      // Already required (a cold band's `shell`, a rainy one) — then it is a
      // REQUIREMENT and keeps its own reason. Offering it again as optional
      // would double-count it in every score.
      if (req.indexOf(optLayer) !== -1) continue;
      if (optional.indexOf(optLayer) !== -1) continue;
      if (optTrim.length && optTrim.indexOf(optLayer) !== -1) continue;
      if (optBands && optBands.length && optBands.indexOf(tempKey) === -1) continue;
      optional.push(optLayer);
    }
  }
  // THE MODE'S DEMOTIONS — a base role the mode still offers, at the optional
  // tier. This runs AFTER `req` is final and it REMOVES from `req`, because a
  // demotion that left the layer in `req` would keep it in every coverage count
  // ("6/6 layers") while painting it as optional: the exact "one trip, two
  // answers" split the `optional` list was created to end. Order matters: it is
  // after the shape trim, so a demotion can never resurrect a role the trip's
  // length already removed, and it runs on every mode, so a layer the mode
  // `excludeLayers` already dropped is simply not there to demote.
  if (policy && policy.demoteLayers && policy.demoteLayers.length) {
    for (var dl = 0; dl < policy.demoteLayers.length; dl++) {
      var demoteLayer = policy.demoteLayers[dl];
      var dReqAt = req.indexOf(demoteLayer);
      if (dReqAt === -1) continue;
      req.splice(dReqAt, 1);
      if (optional.indexOf(demoteLayer) === -1) optional.push(demoteLayer);
    }
  }
  // `reasons` describes what is REQUIRED, so it must not outlive a layer the
  // mode just removed (Ultralight's no-cook stove/fuel) — a caller asking
  // "why is this layer here?" for a layer that is not here is a bug. The
  // tiers are the same projection of the same reasons.
  var outReasons = {};
  for (var i = 0; i < req.length; i++) if (reasons[req[i]] != null) outReasons[req[i]] = reasons[req[i]];
  var optionalTiers = {};
  for (var oi = 0; oi < optional.length; oi++) optionalTiers[optional[oi]] = 'optional';
  var projected = {
    req: req,
    anyOf: base.anyOf || [],
    reasons: outReasons,
    tiers: tiersFromReasons(outReasons),
    optional: optional,
    optionalTiers: tiersFromReasons(optionalTiers)
  };
  _projMemo.req[memoKey] = projected;
  // The copy-out: `req` and `optional` are mutable arrays and callers filter and
  // push into their own view of them, so the cache keeps the originals and the
  // caller gets fresh ones.
  return {
    req: req.slice(),
    anyOf: projected.anyOf,
    reasons: projected.reasons,
    tiers: projected.tiers,
    optional: optional.slice(),
    optionalTiers: projected.optionalTiers
  };
}

// SUGGEST catalog entries matching a band × activity + strategy — the SAME
// lookup the optimizer cells and pack gap-fill consume. `strategies` keeps a
// no-cook entry out of Recommended; `shapes` keeps an entry that only a NIGHT
// out needs out of a day trip (both are additive filters; neither is required).
// suggestionPicks makes the mode replacement explicit and fixture-backed.
// Returns a fresh array.
function suggestMatchesShape(item, shape) {
  if (!item || !item.shapes || !item.shapes.length) return true;
  // A row may name the EXACT shape or the one it inherits. The exact match is
  // what lets `day-dark` ask for the headlamp a plain day trip trims, while
  // every overnight row stays reachable through the inherited base shape.
  var exact = normTripShape(shape);
  if (item.shapes.indexOf(exact) !== -1) return true;
  return item.shapes.indexOf(baseTripShape(shape)) !== -1;
}

// Weather-scoped catalog entries stay out of ordinary temperature/activity
// projections. A caller that does not know the weather therefore keeps the
// historical catalog, while a live plan can ask for the exact condition pick.
function suggestMatchesWeather(item, weather) {
  if (!item || !item.weather || !item.weather.length) return true;
  if (weather == null || weather === '') return false;
  return item.weather.indexOf(normWeather(weather)) !== -1;
}

// The per-ACTIVITY half of the weather gate. `weather` says "this row only
// exists in rain"; `activityWeather` says "and only for THESE activities does
// that apply". The waterproof pack kit is hiking kit: it is offered on a hike
// whatever the forecast, and on a walk only when the forecast is wet (user
// request). An activity the map does not name has no extra gate. A caller
// with no forecast keeps the row out, the same fail-closed rule
// `suggestMatchesWeather` applies.
function suggestMatchesActivityWeather(item, actKey, weather) {
  var gate = item && item.activityWeather;
  if (!gate) return true;
  var allowed = gate[actKey];
  if (!allowed || !allowed.length) return true;
  if (weather == null || weather === '') return false;
  return allowed.indexOf(normWeather(weather)) !== -1;
}

// The projection cache.
//
// WHY IT EXISTS: `suggestFor` and `requiredLayersForMode` are pure functions of
// (category × band × activity × mode × shape × weather), and every surface
// asks for a whole grid of them. The Gear Optimizer's sheet build re-projected
// EVERY category — including the seven it was not showing — and the only
// reason a category switch "invalidated the live simulator and refreshed" is
// that the refresh rebuilt all eight projections from scratch. A CPU profile
// put `suggestFor` plus the ladder at the top of the build.
//
// WHY IT IS SAFE: the key is the COMPLETE argument list (`weatherKey` handles
// both spellings — a token, and the structured `{rainPercent, windKmh}` the
// Gear Pack passes). The value is copied out on every read, so a caller that
// pushes into `req` or sorts the suggestions still owns its own array; the
// cache never hands out a mutable answer twice.
//
// WHAT IT IS NOT: a cache of anything that can change. The catalog, the layer
// tables and the policy tables are all module-static, so a hit is the same
// answer the uncached path would have produced — only reached sooner.
var _projMemo = { suggest: {}, req: {} };

// Both weather spellings collapse to one key: the token, or the two numbers a
// structured forecast carries. `tempLow` is not an input to either function
// (it reaches `normWeather` only through the token, which is already in the
// token), so the key is complete.
function weatherKey(weather) {
  if (weather == null || weather === '') return '';
  if (typeof weather === 'object') {
    var rain = weather.rainPercent != null ? weather.rainPercent : weather.rain;
    var wind = weather.windKmh != null ? weather.windKmh : weather.wind;
    // The UV index is part of a structured forecast too, and it selects a
    // catalog row (the eye-protection entry — see `sunOnly` in `suggestFor`),
    // so a key that dropped it would hand a UVI-8 trip the UVI-2 catalog.
    var uv = weather.uvi != null && weather.uvi !== '' ? String(weather.uvi) : null;
    return '{' + String(rain) + ',' + String(wind) + (uv == null ? '' : ',' + uv) + '}';
  }
  return String(weather);
}

// A numeric READING as a memo-key field. `''` for absent and for a blank string
// alike, so an untouched UV box and a deleted one are the same question (the
// same rule `readingOrNull` applies one level up in `strategyPlan`).
function readingKey(v) {
  if (v == null) return '';
  if (typeof v === 'string' && v.trim() === '') return '';
  return String(v);
}

// `opts.completeCatalog` is the ONE opt-out from the category-level shape
// gate below, for a surface that is NOT projecting a trip: the Gear Optimizer
// with its Live Simulator OFF keeps every CATEGORY listed, because its rail
// offers them and a rail that hid a category its own matrix still renders
// would be the one surface lying. It deliberately does NOT reach the per-ROLE
// trim further down — see there.
function suggestFor(catKey, tempKey, actKey, mode, shape, weather, opts) {
  tempKey = rowsBandKey(tempKey);
  // The catalog answers for the activity it CAN answer for (see `actForCatalog`),
  // not for the token the caller happened to hand us.
  actKey = actForCatalog(actKey);
  // THE CATEGORY-LEVEL SHAPE GATE, owned here. A category the trip's shape
  // leaves out (a day trip has no Sleep and no Shelter plan) has no catalog
  // picks at all — and because this is the one lookup every surface reads, no
  // caller can hand one out by forgetting a second call. That is exactly how
  // the surfaces drifted: the Gear Pack's gap-fill and the optimizer's kit
  // cards each re-decided the gate, and the optimizer's matrix cells had
  // forgotten it entirely, so a day simulation still recommended a sleeping
  // pad in the Sleep column and its own kit card denied one. The gate is the
  // same `categoryInShape` verdict `strategyPlan` reports as `inShape`.
  //
  // The flag is read ONCE into a local, and that local is also the cache key's
  // last field. Spelling the opt-out twice in this function is not a style
  // point: the shape of this function — a single `completeCatalog` gate, with
  // nothing after it — is what `gear-axis-profile.tests.js` pins by counting
  // occurrences, because a second mention is the shape of a guard creeping
  // back around the role trim below. That guard is what once handed the
  // simulator-off "Day Fastpack" checklist a stove the ladder had dropped.
  var bypassCategoryGate = !!(opts && opts.completeCatalog);
  // The trip's meal plan cooks, so the mode's cold-soak substitution does not
  // apply (see `cookingCategoryPolicy`). Read here as well as in the ladder
  // because both halves of the answer — the roles the trip needs and the items
  // it is offered — come from the same one input.
  var hotMeals = !!(opts && opts.hotMeals);
  if (!bypassCategoryGate && !categoryInShape(catKey, shape)) return [];
  var memoKey = catKey + '|' + tempKey + '|' + actKey + '|' + mode + '|' + shape + '|'
    + weatherKey(weather) + '|' + (bypassCategoryGate ? '1' : '0') + '|' + (hotMeals ? 'hot' : '');
  var memoHit = _projMemo.suggest[memoKey];
  if (memoHit !== undefined) return memoHit.slice();
  var list = SUGGEST[catKey] || [];
  var normalizedMode = String(mode || '').toLowerCase().trim();
  var policy = strategyCategoryPolicy(normalizedMode, catKey, hotMeals);
  var weatherToken = weather == null || weather === '' ? '' : normWeather(weather);
  var severity = weatherSeverity(weather);
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    if (item.strategies && item.strategies.indexOf(normalizedMode) === -1) continue;
    // An omitted shape is 'day' (normTripShape's documented default), NOT
    // "apply no shape filter": skipping the check entirely let an
    // overnight-only entry (Light Fleece) into day projections and silently
    // added an item to every day-shaped surface.
    if (!suggestMatchesShape(item, shape)) continue;
    if (!suggestMatchesWeather(item, weather)) continue;
    if (!suggestMatchesActivityWeather(item, actKey, weather)) continue;
    // SEVERE weather promotes the shell ANSWER without changing what the
    // ladder requires. The fixture already says so in two rules —
    // `rain.critical.shell` ("full technical waterproof shell") and
    // `wind.advisory.shell` (pickNameBy: Full Technical Shell at
    // wind.criticalMinKmh, Windbreaker otherwise) — but nothing implemented
    // them, so a 60% forecast and a 25% one were handed the same Rain Shell.
    // The flags say which role each entry plays:
    //   severeOnly      — only offered once the severity is critical.
    //   replaceOnSevere — retired once it is (it is the ordinary answer).
    // The deep-cold Softshell carries NEITHER: it is the must-have shell for
    // its own bands and retiring it would trade a wrong pick for no pick.
    if (item.severeOnly && severity !== 'critical') continue;
    if (item.replaceOnSevere && severity === 'critical') continue;
    // In wind, do not offer a generic rain shell beside the wind-specific
    // answer. The shell role is still satisfied by the user's own shell or by
    // the single wind-preferred catalog entry. `severeOnly` is exempt: at
    // critical wind the Full Technical Shell IS that wind-specific answer,
    // and without the exemption the rule would evict the very entry the two
    // severity rules above just promoted.
    if (weatherToken === 'wind' && item.layer === 'shell' && !item.preferWind && !item.severeOnly) continue;
    // THE SUN GATE — a catalog row can
    // be offered only while the sun condition fires (see sunProtectionFires),
    // which is what keeps sunglasses off a mild trip's list: the row is
    // `temp: ['any']`, so without this it would be offered in every band of
    // every trip. It reads the STRUCTURED forecast's own UV index, and a
    // token-only caller (the optimizer's simulator) states none — so no UV
    // reading, no sunglasses row: fail-closed, exactly like every other gate.
    if (item.sunOnly && !sunProtectionFires(weather != null && typeof weather === 'object' ? weather.uvi : null, null)) continue;
    if (policy) {
      if (policy.excludeLayers && policy.excludeLayers.indexOf(item.layer) !== -1) continue;
      if (item.id && policy.excludeSuggestionIds && policy.excludeSuggestionIds.indexOf(item.id) !== -1) continue;
      var picks = policy.suggestionPicks && policy.suggestionPicks[item.layer];
      if (picks && picks.indexOf(item.id) === -1) continue;
    }
    // The SHAPE half of the same rule the requirement ladder applied above, so
    // the catalog can never offer a role the plan for this very trip does not
    // have. A day trip is offered no stove and no cookware even though those
    // catalog rows are activity-agnostic — the trim is the shape's, not the
    // row's.
    //
    // `completeCatalog` does NOT exempt this one. It exempts the CATEGORY gate
    // above, and that is the whole of what it means: a surface with no trip to
    // project has no reason to hide a CATEGORY, but the Live Simulator OFF is
    // still a day fastpack — `_tripStyle()` says so, the style card says "No
    // sleep/shelter or kitchen", and the weight rollup already plans a day
    // trip. Letting the opt-out reach the role trim is what produced a
    // "Day Fastpack" list that carried a stove and a pot the ladder had
    // already dropped, i.e. one trip with two answers (user: "if its a day
    // fastpac we don't really need to cook"). A whole-catalog view that loses
    // a role the trip does not carry is the correct answer, not a regression.
    var shapeTrim = shapeTrimmedLayers(shape, catKey);
    if (shapeTrim.length && shapeTrim.indexOf(item.layer) !== -1) continue;
    if (matchForBandActivity(item, tempKey, actKey)) out.push(item);
  }
  // NOT collapsed per layer here, and that is a measured decision. The report it
  // answers — «why is it suggesting to add 2 elements for the same sub
  // category? than furthermore it would add more weight» — is real (on a 2–9 °C
  // overnight Ultralight offered `Softshell` 480 g AND `UL Softshell` 320 g as
  // the shell, `Down Jacket` AND `UL Down Jacket` as the insulation), but the
  // collapse does not belong in this projection:
  //   - a one-per-layer FILTER here deletes rows the catalog means to offer —
  //     `GearKit.tests` pins that a storm row sits BESIDE its ordinary twin;
  //   - re-flagging `recommended` here (keeping the rows, moving the flag) was
  //     written and reverted: the flag is also how the Gear Pack decides which
  //     OWNED row answers a layer, so unflagging the heavier ordinary row made
  //     an owned “Puffy Jacket” vanish from the pack on a cold trip.
  // The per-layer PICK — which is what a card has to name, and what any
  // mode-to-mode comparison sums — is the consumer's projection
  // (`GearPackCore._strategyModeDelta` / `_strategyModePlanWeights`: lightest in
  // `ultralight`, the flagged row otherwise), so the lists keep every candidate
  // and no surface reports two answers for one layer.
  _projMemo.suggest[memoKey] = out;
  return out.slice();
}

// ═══ The COMPLETE catalog answer — "ALL the recommendations" ══════════════
// `suggestFor` answers ONE band × ONE activity. A surface with the Active Trip
// Simulator OFF is not asking that question: there is no scenario to project,
// so its catalogue card must list EVERY recommendation the category has, not
// the one band and one activity the closed drawer still remembers (user report
// 2026-12-02: with the simulator closed the Pack row offered only
// `Daypack 20–25 L` while the live 5 °C running scenario answered
// `Running Belt 1 L` — "if live simulator is disabled, we need to show ALL the
// recommendations. the live simulator is just a filter").
//
// This is a UNION, never a second policy: every row it returns came out of
// `suggestFor` for SOME (band, activity) pairing, so the mode's strategy
// policy, the shape's per-row and per-role trim, the weather/severity gates and
// the sun gate all still apply. Both axes are walked from the catalog's own
// ratings as well as the eight bands, so an activity family this function has
// never heard of cannot silently lose its rows. Deduped by name: a row rated
// for several bands or activities is still one answer.
//
// NOT a replacement for `suggestFor`. A live trip must get the one-condition
// answer — that is the whole point of the simulator — and `selectStrategyItems`
// still applies its one-pick-per-role cardinality there.
function suggestForComplete(catKey, actKey, mode, shape, weather, opts) {
  var list = SUGGEST[catKey] || [];
  var acts = [];
  var seenActs = {};
  function addAct(value) {
    var key = normActivityId(value);
    if (!key || key === 'any' || seenActs[key]) return;
    seenActs[key] = true;
    acts.push(key);
  }
  addAct(actKey);
  for (var i = 0; i < list.length; i++) {
    var rowActs = itemAxes(list[i]).acts;
    for (var j = 0; j < rowActs.length; j++) addAct(rowActs[j]);
  }
  if (!acts.length) acts.push(CATALOG_BASE_ACTIVITY);
  var out = [];
  var names = {};
  function addRows(rows) {
    for (var r = 0; r < rows.length; r++) {
      var name = rows[r] && rows[r].name;
      if (name && names[name]) continue;
      if (name) names[name] = true;
      out.push(rows[r]);
    }
  }
  for (var a = 0; a < acts.length; a++) {
    for (var t = 0; t < TEMPS.length; t++) {
      addRows(suggestForEveryShape(catKey, TEMPS[t].key, acts[a], mode, shape, weather, opts));
    }
  }
  return out;
}

// ONE band × ONE activity, unioned over the trip SHAPES — the row half of
// "show me everything".
//
// A catalogue row's `shapes` gate names the trip that NEEDS it (`Backpack
// 45–65 L` is `shapes: ['overnight']`, the headlamp likewise), and a surface
// with no trip to project has not chosen one, so it must see every such answer
// rather than the day trip the closed drawer quietly defaults to. That is how
// the Pack row lost its 45–65 L pack while the live hiking scenario showed it
// (user report 2026-12-02: "here it shows a PACK (hiking) that it is not shown
// when the live simulator is disabled. we do need to show alllllll the
// recommendations if the live simulator is off, for any category and
// subcategory").
//
// The ROLE trim is deliberately NOT part of this walk: it answers a different
// question — what this trip can carry — so the primary shape's verdict still
// stands, which is what keeps a day fastpack's answer free of the stove and pot
// the ladder already dropped. Walking the declared shape list (not a fixed
// pair) means a shape the policy adds later is answered without touching this.
//
// A live scenario keeps calling `suggestFor` directly: one band, one activity,
// one shape is exactly what the simulator asks.
function suggestForEveryShape(catKey, tempKey, actKey, mode, shape, weather, opts) {
  var out = [];
  var names = {};
  function keep(rows, isAlt) {
    var trimmed = isAlt ? shapeTrimmedLayers(shape, catKey) : [];
    for (var r = 0; r < rows.length; r++) {
      if (trimmed.length && trimmed.indexOf(rows[r].layer) !== -1) continue;
      var name = rows[r] && rows[r].name;
      if (name && names[name]) continue;
      if (name) names[name] = true;
      out.push(rows[r]);
    }
  }
  keep(suggestFor(catKey, tempKey, actKey, mode, shape, weather, opts), false);
  var primary = normTripShape(shape);
  var shapeKeys = Object.keys(STRATEGY_SHAPE_POLICY);
  for (var i = 0; i < shapeKeys.length; i++) {
    if (normTripShape(shapeKeys[i]) === primary) continue;
    keep(suggestFor(catKey, tempKey, actKey, mode, shapeKeys[i], weather, opts), true);
  }
  return out;
}

// ═══ Strategy plan — the single entry point for mode × weather × activity ═
// Both the Gear Optimizer and the Gear Pack call this with the SAME three
// mode parameters ('manual' | 'recommended' | 'ultralight'), their weather
// context and the trip activity, and receive the SAME data back: the
// resolved canonical band/activity/weather tokens, the weather-adjusted
// requirement spec, and the band × activity suggestion set. Mode semantics
// (which of these render / get packed) are surface decisions; the DATA they
// decide over is now one source.
// null for "not supplied" and for a blank/whitespace string alike, so every
// caller treats an empty field the same as an absent one. `Number('')` is 0,
// which is exactly the trap this exists to close.
function readingOrNull(v) {
  if (v == null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  return v;
}

function strategyPlan(mode, opts) {
  opts = opts || {};
  var m = String(mode == null ? '' : mode).toLowerCase().trim();
  if (m !== 'manual' && m !== 'recommended' && m !== 'ultralight') m = 'recommended';
  // A BLANK reading is an absent reading. `tempLow: ''` arrives from an empty
  // form field, and treating it as a value made the plan resolve a different
  // band from the same trip with the field simply missing — so an untouched
  // temperature box and a deleted one could not be the same question.
  var tempLow = readingOrNull(opts.tempLow);
  var tempHigh = readingOrNull(opts.tempHigh);
  var tempKey = normTempKey(opts.tempKey != null ? opts.tempKey
    : bandForTemp(tempLow != null ? tempLow : (tempHigh != null ? tempHigh : 15)));
  var actKey = normActivityId(opts.activity || 'any');
  var shapeKey = normTripShape(opts.shape != null ? opts.shape : opts.tripStyle);
  // The RAW weather is what the two lookups below receive, not the token:
  // `weatherSeverity` has to compare the forecast's own numbers against the
  // critical thresholds, and handing it a token it produced itself would
  // throw the magnitude away (a 65% forecast normalized to 'rain' is
  // indistinguishable from 25%, and the plan answered with the Rain Shell
  // for both). Both functions normalize internally, so the token is still
  // the only vocabulary they speak.
  var rawWeather = opts.weather != null ? opts.weather : (opts.rain != null ? opts.rain : '');
  var weather = normWeather(rawWeather, tempLow);
  // The trip's WORST UV index, when the forecast states one (`opts.uvi`) — the
  // reading the pack's UV badge and the sun-gated catalog row are drawn from.
  // It adds no required layer: eyewear is Clothing > Accessories.
  var uvi = readingOrNull(opts.uvi);
  // Does the trip's MEAL PLAN cook? One boolean, stated by the caller that owns
  // the meal list (`mealPlanBrief`), and the only reason a mode's no-cook
  // substitution can be overruled: `hotMeals` keeps the kitchen roles in the
  // requirement set and offers a pot instead of a soak jar. Absent = the mode's
  // own answer, so every existing caller keeps the plan it had.
  var hotMeals = opts.hotMeals === true || opts.cooks === true;
  var categories = {};
  // The PLANNED set is the ladder's own key set — a category a surface shows
  // is a category the plan answers for, so a hardcoded list here was a THIRD
  // copy of the category enum (the taxonomy's `ORDER` and `LAYER_SETS` were the
  // other two) and it was the copy that went stale: it did not contain
  // `Backpack`, which is why the plan could not name a pack a surface was
  // entitled to render. Adding a category to `LAYER_SETS` is now the whole job.
  var categoryKeys = Object.keys(LAYER_SETS);
  for (var ci = 0; ci < categoryKeys.length; ci++) {
    var category = categoryKeys[ci];
    categories[category] = {
      // Does the SHAPE plan this category at all? A day trip has no Sleep and
      // no Shelter plan, and this is the engine's answer to that — the same
      // one every surface must render (it used to be re-decided per surface).
      inShape: categoryInShape(category, shapeKey),
      // The LADDER gets the resolved token, the CATALOG gets the raw input.
      // The split matters: the token is the only weather vocabulary the
      // requirement spec speaks, and it is the ONLY carrier of the pack's
      // cold + light-rain rule (rain above 10% counts as rain at a low of
      // ≤8 °C) — a rule that needs the numeric low, which lives here and
      // nowhere below. Handing the ladder the raw value instead made it
      // re-normalize without the low, so the rule could never fire: a 15%
      // rain at 3 °C produced a requirement set byte-identical to a dry
      // trip (no shell) while the token beside it said 'rain'. The catalog
      // still needs the raw value, because `weatherSeverity` has to compare
      // the forecast's own numbers against the critical thresholds.
      required: requiredLayersForMode(category, tempKey, weather, m, shapeKey, actKey, uvi, hotMeals),
      suggestions: suggestFor(category, tempKey, actKey, m, shapeKey, rawWeather, { hotMeals: hotMeals })
    };
  }
  return {
    mode: m,
    bandKey: tempKey,
    actKey: actKey,
    shapeKey: shapeKey,
    weatherToken: weather,
    // The same verdict the catalog lookup used, so a surface that wants to
    // word its own copy of "severe" never re-derives it from the raw input.
    weatherSeverity: weatherSeverity(rawWeather, tempLow),
    // Stated back so a surface can say WHY the kitchen is in an Ultralight
    // pack instead of re-asking the meal list (and disagreeing with the plan).
    hotMeals: hotMeals,
    // Backward-compatible Clothing projections plus the complete category
    // plan used by cross-surface audits and future non-Clothing consumers.
    required: categories.Clothing.required,
    suggestions: categories.Clothing.suggestions,
    categories: categories
  };
}

// ═══ The day's DARK WINDOW — "is this trip awake before/after the light?" ══
//
// The shape table says a day trip comes home before dark, and on the ordinary
// day trip it does. A trip that sets off at 04:30 or plans to be out until
// 21:00 is the exception the shape cannot see: "day" is about the LENGTH of
// the trip, not about the light at its two ends (user request). This answers
// the light question separately, from the clock and the day's own sun times,
// so a surface can RECOMMEND the headlamp the shape trimmed instead of
// quietly leaving the trip dark without one.
//
// It is deliberately a fact about the trip and NOT a change to what the ladder
// requires: the requirement set is the shape's answer and stays that, while
// this is the advice drawn beside it. Two questions, two owners.
//
// ABSENT IS NOT DARK. Every input is required to be PRESENT and parseable:
// no start time (a date-only start carries none), no duration, or no sun times
// for the day all answer `known: false` with `dark: false` — the app's standing
// rule that a missing reading is not a negative reading. A trip that says
// nothing about its clock is not silently told to pack a headlamp.
var DARK_MARGIN_MIN = 30;

// `05:30` from minutes since local midnight — the CLOCK the dark window was
// measured on, formatted once here so the two surfaces that state it print the
// same time.
function minutesToHhmm(min) {
  if (min == null || !isFinite(Number(min))) return '';
  var n = Math.max(0, Math.min(1439, Math.round(Number(min))));
  var h = Math.floor(n / 60);
  var mi = n % 60;
  return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
}

// Minutes since local midnight for an epoch-ms instant.
function minutesOfDay(ms) {
  var d = new Date(ms);
  if (isNaN(d.getTime())) return null;
  return d.getHours() * 60 + d.getMinutes();
}

// A time as minutes since midnight, from any spelling the app's payloads use:
// epoch ms (1.7e12), epoch seconds (1.7e9), minutes-of-day (≤1440), 'HH:MM',
// an ISO string, or a Date. `null` for anything it cannot honestly read.
function timeToMinutes(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : minutesOfDay(value.getTime());
  if (typeof value === 'number') {
    if (!isFinite(value)) return null;
    if (value > 1e12) return minutesOfDay(value);
    if (value > 1e9) return minutesOfDay(value * 1000);
    if (value >= 0 && value <= 1440) return value;
    return null;
  }
  var s = String(value).trim();
  if (!s) return null;
  var hm = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (hm) {
    var h = Number(hm[1]);
    var mi = Number(hm[2]);
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  }
  var parsed = Date.parse(s);
  if (isFinite(parsed)) return minutesOfDay(parsed);
  return null;
}

// The day's sunrise/sunset, from whichever shape the forecast payload uses:
// the flat pair the shared "now" seam publishes (`sunrise` / `sunset`), a
// `current` block, or the provider's own day list (`sunriseRaw` / `sunsetRaw`
// on `days[0]`). The FIRST day is the trip's first day, which is the day the
// start clock belongs to; the finish is compared to the same clock, because a
// last evening looks like the first one to within the margin this is used at.
function sunWindowMinutes(weather) {
  var out = { sunriseMin: null, sunsetMin: null };
  if (!weather || typeof weather !== 'object') return out;
  var day = (Array.isArray(weather.days) && weather.days.length) ? weather.days[0] : null;
  var cur = (weather.current && typeof weather.current === 'object') ? weather.current : null;
  out.sunriseMin = firstParsable([
    weather.sunriseMin, weather.sunrise, weather.sunriseRaw,
    cur && cur.sunrise, cur && cur.sunriseRaw,
    day && day.sunrise, day && day.sunriseRaw
  ]);
  out.sunsetMin = firstParsable([
    weather.sunsetMin, weather.sunset, weather.sunsetRaw,
    cur && cur.sunset, cur && cur.sunsetRaw,
    day && day.sunset, day && day.sunsetRaw
  ]);
  return out;
}
function firstParsable(list) {
  for (var i = 0; i < list.length; i++) {
    var m = timeToMinutes(list[i]);
    if (m != null) return m;
  }
  return null;
}

/**
 * Does this trip start or finish in the dark?
 *
 * @param {Object} draft — the trip draft (`startDate`, `durationHours`).
 * @param {Object} weather — a forecast payload (see `sunWindowMinutes`).
 * @returns {{known:boolean, dark:boolean, startsDark:boolean, endsDark:boolean,
 *            startMin:?number, endMin:?number, sunriseMin:?number, sunsetMin:?number}}
 */
function tripDarkWindow(draft, weather) {
  var out = {
    known: false, dark: false, startsDark: false, endsDark: false,
    startMin: null, endMin: null, sunriseMin: null, sunsetMin: null
  };
  draft = (draft && typeof draft === 'object') ? draft : {};
  // A DATE-ONLY start carries no clock. Assuming midnight would turn every
  // date-only trip into a deep-night departure (the same rule the Active
  // Trip's safety score follows), so it is unknown, not dark.
  var raw = String(draft.startDate || '');
  if (!/\d{4}-\d{2}-\d{2}[T ]/.test(raw)) return out;
  var startMs = Date.parse(raw);
  if (!isFinite(startMs)) return out;
  var startMin = minutesOfDay(startMs);
  if (startMin == null) return out;
  var sun = sunWindowMinutes(weather);
  if (sun.sunriseMin == null || sun.sunsetMin == null) return out;
  var durH = Number(draft.durationHours);
  var endMin = (isFinite(durH) && durH > 0) ? ((startMin + Math.round(durH * 60)) % 1440) : null;
  var beforeLight = sun.sunriseMin + DARK_MARGIN_MIN;
  var afterLight = sun.sunsetMin - DARK_MARGIN_MIN;
  out.known = true;
  out.startMin = startMin;
  out.endMin = endMin;
  out.sunriseMin = sun.sunriseMin;
  out.sunsetMin = sun.sunsetMin;
  out.startsDark = startMin < beforeLight || startMin >= afterLight;
  out.endsDark = endMin != null && (endMin > afterLight || endMin < beforeLight);
  out.dark = out.startsDark || out.endsDark;
  return out;
}

/**
 * `tripDarkWindow` fed from the app's own seams — the draft and the shared
 * "now" weather payload.
 *
 * Both surfaces that show the advice are otherwise blind to the other half of
 * the fact: the gear checklist knows the pack, the optimizer knows the plan,
 * and neither parses a sunrise. ONE reader, so they cannot answer differently.
 * Best-effort throughout: a host with no draft or no forecast answers unknown.
 */
function readTripDarkWindow() {
  var draft = null;
  var weather = null;
  try {
    if (typeof window !== 'undefined') {
      weather = window.__tdLastWeatherData || null;
      if (typeof window.globalGetDesignerDraft === 'function') {
        try { draft = window.globalGetDesignerDraft(); } catch (_) { draft = null; }
      }
      if (!draft) draft = window.draftTripData || null;
      if (!draft && window.localStorage) {
        var key = (typeof window.tdDraftKey === 'function')
          ? window.tdDraftKey()
          : (window.AT_DRAFT_KEY || 'td_shell_designer_draft');
        var stored = window.localStorage.getItem(key);
        if (stored) draft = JSON.parse(stored);
      }
    }
  } catch (_) { draft = null; weather = null; }
  return tripDarkWindow(draft, weather);
}

// ═══ Best-for matcher — the shared recommendation engine ═════════════════
// Accepts either a mapped item ({ temp: [...], act: [...] }) or a raw closet
// item ({ bestForTemp, bestForActivity }) and matches it against a band +
// activity. 'any' on either axis matches everything; actKey 'any' also
// matches everything (no activity axis). Both surfaces call this with the
// SAME band + activity, so they recommend the SAME gear.
function splitMulti(v) {
  if (v == null) return ['any'];
  var s = String(v).trim();
  if (!s) return ['any'];
  return s.split(/[;|]/).map(function (x) { return x.trim(); }).filter(Boolean);
}

// The best-for matcher, PER AXIS.
//
// `matchForBandActivity` answers "does this item cover this trip?" with a
// boolean, which is the right question for filtering and the WRONG one for
// explaining: a Cycling Cap reused for a hike fails the same boolean as a sun
// hat reused in the cold, and every surface that told the user about it said
// "rated for warmer temperatures" — naming a problem the item did not have
// while staying silent about the one it did.
//
// The rules live here and nowhere else; `matchForBandActivity` is this function
// reduced to its conjunction, so the two cannot answer differently.
// The NORMALIZED axes of one item, kept beside it.
//
// `matchAxes` is called once per item per matrix cell, and a sheet build walks
// every category × every band × every activity — so the same item had its
// `bestForTemp` split and re-mapped hundreds of times to answer the same
// question. Profiling a single optimizer sheet build put ~20% of the whole
// build in this function, almost none of it in the comparison.
//
// VALIDITY is four reference comparisons, not a built key string. The first
// attempt keyed the memo on the concatenated raw ratings, and the key
// construction cost more than the `split` it was meant to replace — the sheet
// build went from 37 ms to 57 ms. A rating is a string or an array, so holding
// the four references is both cheaper AND stricter: any edit that replaces or
// reassigns a rating changes a reference, and the memo recomputes. Nothing is
// trusted blindly and nothing is stringified per call.
//
// Non-enumerable, so it never reaches a JSON payload, a closet export, or a
// `for…in` walk of the record.
var AXES_MEMO = '__gopAxes';

function itemAxes(item) {
  var memo = item[AXES_MEMO];
  if (memo
    && memo.t === item.temp && memo.bt === item.bestForTemp
    && memo.a === item.act && memo.ba === item.bestForActivity) return memo;
  var axes = {
    t: item.temp, bt: item.bestForTemp, a: item.act, ba: item.bestForActivity,
    temps: Array.isArray(item.temp) ? item.temp : splitMulti(item.bestForTemp).map(normTempKey),
    acts: Array.isArray(item.act) ? item.act : splitMulti(item.bestForActivity).map(normActivityId)
  };
  try {
    Object.defineProperty(item, AXES_MEMO, { value: axes, enumerable: false, configurable: true, writable: true });
  } catch (_) { /* frozen record — recompute, never break the render */ }
  return axes;
}

function matchAxes(item, tempKey, actKey) {
  tempKey = rowsBandKey(tempKey);
  if (!item) return { temp: false, act: false, covers: false };
  var axes = itemAxes(item);
  var temps = axes.temps;
  var acts = axes.acts;
  var tOk = temps.indexOf('any') !== -1 || temps.indexOf(tempKey) !== -1;
  var aOk = actKey === 'any' || acts.indexOf('any') !== -1 || acts.indexOf(actKey) !== -1;
  return { temp: tOk, act: aOk, covers: tOk && aOk };
}

function matchForBandActivity(item, tempKey, actKey) {
  return matchAxes(item, tempKey, actKey).covers;
}

// The ACTIVITY axis alone, for the one question that must NOT be answered with
// the conjunction: may this owned item STAND IN for a requirement? A stand-in
// is allowed to be off-BAND — the optimizer lists the user's own off-band item
// for a required layer as a risky reuse, and the Gear Pack's promoted match has
// to name the same item for the sibling comparison to hold — but an item rated
// for a DIFFERENT activity is not this trip's layer at all: the user's cold,
// cycling-rated tights were offered (and packable) as the bottom layer of a
// WALKING day trip while the simulator named the catalog pick. `actKey` 'any'
// covers everything, exactly like the conjunction's own rule.
function matchForActivity(item, actKey) {
  return matchAxes(item, 'any', actKey).act;
}

// How far an item's temperature rating sits from a trip band, in band steps.
// 0 = it names this band (or is an `any` wildcard); 1 = the next band colder or
// warmer; 4 = a warm-rated item on a freezing trip. Ultralight may stretch by
// AT MOST ONE band (user request 2026-12-16: a 13–16 °C / 17–20 °C / 21 °C+ item
// is too risky for a ≤−5 °C trip — "4 ranges down is too much"; one range away
// is acceptable and keeps the ⚠ risk flag).
var ULTRALIGHT_BAND_REACH = 1;
function tempBandDistance(item, tempKey) {
  if (!item) return 0;
  var cellIdx = TEMP_IDX[rowsBandKey(tempKey)];
  if (cellIdx == null) return 0;
  var temps = itemAxes(item).temps;
  var best = null;
  for (var i = 0; i < temps.length; i++) {
    var k = normTempKey(temps[i]);
    if (k === 'any') return 0;
    var idx = TEMP_IDX[k];
    if (idx == null) continue;
    var d = Math.abs(idx - cellIdx);
    if (best === null || d < best) best = d;
  }
  return best === null ? 0 : best;
}

function withinBandReach(item, tempKey, maxSteps) {
  var max = maxSteps == null ? ULTRALIGHT_BAND_REACH : maxSteps;
  return tempBandDistance(item, tempKey) <= max;
}

// ═══ Shared strategy selection ═══════════════════════════════════════════
// Which shelter SYSTEM a (mode, band) pair resolves to.
//
// A system is a CONDITION, and the two strategies weigh the conditions
// differently. **Recommended stays on the conventional Tent** wherever the
// band admits one and only drops to a Bivy when the night is warm enough that
// a tent is the wrong answer. **Ultralight takes the lightest system the band
// admits**, so it switches to the Tarp at 15–18 °C where Recommended still
// pitches the Tent. Both agree on a Bivy above 18 °C.
//
// The mode used not to matter at all: the selector was a mode-only ternary
// with Recommended pinned to 'tent' at every band, while the catalog's Tent
// entry stopped at 12 °C. Every band above that then filtered EVERY shelter
// body out of both the owned-row list and the gap-fill rows, so the Shelter
// card offered a groundsheet, a footprint and stakes with nothing to sleep in
// (user report: "it is not recommending me a bivy, tarp or tent"). The mode
// and the band are therefore BOTH inputs, and the catalog has to carry
// whatever this table picks — a band/mode pair with no catalog entry is the
// same empty card, so `GearKit.tests.js` pins coverage for all 8 bands × both
// modes against `suggestFor`.
//
// Only the CONTESTED cells are stated: where the two strategies differ. Every
// other band is answered by the catalog itself (the most capable system whose
// entry admits the band, tent first), so re-banding a shelter suggestion moves
// the answer with it and the table cannot silently disagree.
var SHELTER_SYSTEMS = ['tent', 'tarp', 'bivy'];
var SHELTER_SYSTEM_BY_MODE = {
  recommended: { 'range15_18': 'tent' },
  ultralight: { 'range15_18': 'tarp' }
};
function shelterSystemForBand(tempKey, mode) {
  // The strategy is chosen by the band's RATING, exactly like its rows: 18–20 °C
  // borrows the hot band's system, so the Bivy it inherits is the Bivy it is
  // offered (without this the rows matched but the system fell back to Tent,
  // and Recommended offered no shelter body at all).
  var band = rowsBandKey(tempKey);
  var m = String(mode == null ? '' : mode).toLowerCase().trim();
  if (m !== 'ultralight') m = 'recommended';
  var stated = SHELTER_SYSTEM_BY_MODE[m][band];
  if (stated) return stated;
  var rows = SUGGEST.Shelter || [];
  for (var i = 0; i < SHELTER_SYSTEMS.length; i++) {
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      if (row.layer !== SHELTER_SYSTEMS[i]) continue;
      var temps = Array.isArray(row.temp) ? row.temp : [];
      if (temps.indexOf(band) !== -1) return SHELTER_SYSTEMS[i];
    }
  }
  return 'tent';
}

// Both the optimizer matrix and the Active Trip checklist consume this pure
// projection. It deliberately ignores packed/checked state: the caller's
// presence rules are a list concern, while this function decides only which
// matching closet candidates represent one layer in an auto strategy.
// ═══ ONE pick rule for a layer ═══════════════════════════════════════════
// "Which item wins this layer" was answered three times: here, in the Gear
// Optimizer's `_bestItem` / `_lightestOf`, and again in the pack's strategy
// weight projection. Three copies of one ranking is three chances to drift, so
// the rule is stated once, here, and every surface asks it.
//
// Rank is "how much of a wildcard is this item": an entry rated for every
// temperature is a weaker answer than one rated for THIS band (2 points), and an
// any-activity entry is weaker than one rated for this activity (1 point).
// Lower is better, and equal rank falls back to the lighter item — so the pick
// is always the most specific of the lightest.
// Starter gear seeded by onboarding carries `tags: ['sample']`.
// It answers a role like any other row — a user who has only the starter
// closet can still pack it — but it is NOT the user's gear, so when the closet
// also holds a real item for the same role the real item is the honest pick.
// Every surface that chooses "which item wins this layer" asks the same rule
// (`pickLayerItem`), so the answer cannot differ between the optimizer matrix
// and the pack's strategy weights.
function isSampleItem(item) {
  if (!item) return false;
  var tags = item.tags;
  var list = Array.isArray(tags) ? tags : (typeof tags === 'string' ? tags.split(',') : []);
  for (var i = 0; i < list.length; i++) {
    if (String(list[i] == null ? '' : list[i]).trim().toLowerCase() === 'sample') return true;
  }
  return false;
}

function layerRankScore(item) {
  var temps = Array.isArray(item.temp) ? item.temp : splitMulti(item.bestForTemp).map(normTempKey);
  var acts = Array.isArray(item.act) ? item.act : splitMulti(item.bestForActivity).map(normActivityId);
  return (temps.indexOf('any') !== -1 ? 2 : 0) + (acts.indexOf('any') !== -1 ? 1 : 0);
}

function pickLayerItem(items, mode, opts) {
  var list = Array.isArray(items) ? items : [];
  if (!list.length) return null;
  // A starter sample is the fallback, never the answer over the user's own
  // gear — in EITHER mode: Ultralight ranks on weight, but a 450 g seeded
  // daypack is not a lighter version of the 1.1 kg pack they actually own, so
  // "lightest" there would only ever advise the placeholder. Real gear is
  // filtered first; a sample-only closet keeps its samples unchanged.
  var real = list.filter(function (item) { return !isSampleItem(item); });
  if (real.length) list = real;
  // A WEIGHTLESS CANDIDATE IS NOT AN ANSWER (user request 2026-11-24: "ignore
  // elements that don't have weight (0)"). Ultralight ranks on weight alone,
  // so an unweighed row won its role by default and the item the user would
  // actually carry dropped to the alternative — a "lighter kit" that is only
  // lighter because nobody weighed the item. Unweighed rows are compared among
  // themselves ONLY when the whole group is unweighed (a closet mid-import
  // still needs an answer); as soon as one real weight exists, it decides.
  // `wtNum` is the shared parser ('210 g', '1.2 kg', bare grams), so this
  // filter reads a weight exactly the way the ranking below does.
  var weighed = list.filter(function (item) { return wtNum(item) > 0; });
  if (weighed.length) list = weighed;
  var m = String(mode == null ? '' : mode).toLowerCase().trim();
  // Ultralight ranks on WEIGHT ALONE — no band, no activity preference — which
  // is the whole promise of the mode. Coverage is still decided before this
  // runs (a candidate that does not fit the band never reaches the list), so
  // "lightest" can never trade a requirement away for grams.
  if (m === 'ultralight') {
    return list.reduce(function (best, item) {
      return !best || wtNum(item) < wtNum(best) ? item : best;
    }, null);
  }
  // The FORECAST's own row wins before any flag: a `severeOnly` row is the
  // storm answer, and any row that declares the weather token is that
  // forecast's answer while the plain row beside it is only its stand-in.
  // This rule used to live a second time in the optimizer's `_sugPick`, which
  // let the pack pack a Softshell the optimizer never offered at a downpour.
  var severe = list.filter(function (item) { return item && item.severeOnly === true; });
  if (severe.length) return severe[0];
  var weatherRows = list.filter(function (item) {
    return item && Array.isArray(item.weather) && item.weather.length > 0;
  });
  if (weatherRows.length) list = weatherRows;
  // The CATALOG's `recommended: true` row is the engine's own answer for the
  // layer — the same flag the optimizer's suggestion chip paints — so it wins
  // over specificity. Owned closet rows carry no flag, and rank on specificity
  // then weight, which is the rule every surface already applied to them.
  // The FIRST flagged row wins outright, preserving the catalog's own order:
  // the catalog lists one `recommended: true` answer per layer, and re-ranking
  // the flagged set by weight is how the pack ended up quoting a Down Parka as
  // the 22 °C layer. Flag first, then specificity, then weight — never the other
  // way round.
  var flagged = list.filter(function (item) { return item && item.recommended === true; });
  if (flagged.length) return flagged[0];
  return list.reduce(function (best, item) {
    if (!best) return item;
    var a = layerRankScore(item), b = layerRankScore(best);
    return a < b || (a === b && wtNum(item) < wtNum(best)) ? item : best;
  }, null);
}

// The accessory role's FILING SUB (Head / Neck). The engine has ONE `acc` layer
// for "what you put on your head and neck", but a beanie and a buff are two
// ANSWERS, not two candidates for one answer — the taxonomy owns that split
// (`accessorySubForName`), and a projection that groups them together selects
// one and leaves the other column empty (user direction 2026-12-02: recommend
// head AND neck gear through 5–8 °C, that band included). Read through the
// sanctioned taxonomy bridge; with no bridge (a node harness) the layer keeps
// its single-group meaning.
function accessoryFilingSub(row) {
  var nm = String((row && (row.name || row.item || row._name)) || '').trim();
  if (!nm) return '';
  var root = (typeof window !== 'undefined' && window) || (typeof globalThis !== 'undefined' ? globalThis : null);
  var gt = root && root.GearTaxonomy;
  if (gt && typeof gt.accessorySubForName === 'function') {
    try { return String(gt.accessorySubForName(nm) || ''); } catch (_) { return ''; }
  }
  return '';
}

function selectStrategyItems(opts) {
  opts = opts || {};
  var mode = String(opts.mode || 'recommended').toLowerCase().trim();
  if (mode !== 'recommended' && mode !== 'ultralight') return [];
  var tempKey = normTempKey(opts.tempKey || bandForTemp(opts.temperature == null ? 15 : opts.temperature));
  var actKey = normActivityId(opts.activity || 'any');
  var list = Array.isArray(opts.closetItems) ? opts.closetItems : [];
  var enforceMatch = opts.matchBand !== false;
  var applyShelterStrategy = opts.applyShelterStrategy !== false;
  // The trip's SHAPE removes whole ROLES, not only catalog entries — a day trip
  // has no kitchen and no headlamp (`STRATEGY_SHAPE_POLICY.day`). The
  // requirement ladder and the suggestion catalog both read that trim; this
  // projection did not, so an OWNED stove/cookware came back as a selected
  // recommendation on a day trip while the optimizer — which trims owned roles
  // by shape BEFORE projecting — showed none (user report: the pack carried a
  // stove and a pot the simulator did not). An ABSENT shape means NO TRIP, not
  // a day trip: a caller with nothing to project keeps the whole-catalog
  // behaviour, exactly as `shapeTrimmedLayers` documents.
  var shape = opts.shape == null ? '' : opts.shape;
  var groups = {};
  var order = [];
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    if (!item || (enforceMatch && !matchForBandActivity(item, tempKey, actKey))) continue;
    var catKey = item.category || item.cat || '';
    var layer = item.layer || layerFor(item, catKey);
    if (!layer) continue;
    // A layer is a role within a category, not a global role. This matters
    // for legacy non-canonical categories: Footwear and Backpack can both
    // map to a carry-like role but must remain independently selectable.
    var groupKey = catKey + '::' + layer;
    // …and the accessory role's HEAD and NECK filings are two roles too: a
    // beanie and a buff answer different body parts, so the one-per-role
    // cardinality below must admit one of EACH.
    if (layer === 'acc') {
      var filingSub = (item && item.filingSub) || accessoryFilingSub(item);
      if (filingSub) groupKey += ':' + filingSub;
    }
    if (!groups[groupKey]) {
      groups[groupKey] = { catKey: catKey, layer: layer, items: [] };
      order.push(groupKey);
    }
    groups[groupKey].items.push(item);
  }

  function pick(items) {
    return pickLayerItem(items, mode);
  }

  var selected = [];
  // ONE shelter system per trip, chosen by the band AND the mode
  // (`shelterSystemForBand`): a mode is a ranking strategy, and it cannot buy
  // coverage the catalog does not have.
  var shelter = shelterSystemForBand(tempKey, mode);
  for (var o = 0; o < order.length; o++) {
    var group = groups[order[o]];
    // Shelter systems are an anyOf group: a condition selects one system, not
    // every compatible system. Accessories (ground/footprint/stakes) remain
    // independent layers and are selected normally.
    if (applyShelterStrategy && group.catKey === 'Shelter' && (group.layer === 'tent' || group.layer === 'tarp' || group.layer === 'bivy')) {
      if (group.layer !== shelter) continue;
    }
    // Winter fuel is a cold-band role. An `any`/wildcard rating on the fuel
    // item describes the fuel's usability, not a reason to recommend it on a
    // warm trip; only the 0–2°C-and-colder coverage tiers admit this layer.
    if (group.catKey === 'Cook & Hydration' && group.layer === 'winter-fuel'
        && (TEMP_IDX[tempKey] == null || TEMP_IDX[tempKey] > 1)) continue;
    // A role this trip's shape removes is not one of its roles, owned or not.
    if (shape) {
      var shapeTrim = shapeTrimmedLayers(shape, group.catKey);
      if (shapeTrim.length && shapeTrim.indexOf(group.layer) !== -1) continue;
    }
    // The declarative policy owns cardinality. Both modes recommend the same
    // best/lightest item for a role; only the ranking strategy differs, since
    // the shelter-system condition is a property of the band, not the mode.
    var policy = layerSelectionPolicy(group.catKey, group.layer);
    var remaining = group.items.slice();
    for (var c = 0; c < policy.maxPerLayer && remaining.length; c++) {
      var chosen = pick(remaining);
      if (!chosen) break;
      selected.push(chosen);
      remaining = remaining.filter(function (candidate) { return candidate !== chosen; });
    }
  }
  return selected;
}

// ═══ ONE ANSWER FOR AN OWNED SLOT ════════════════════════════════════════
// "Which owned item answers this required layer for this band × activity, and
// is it a direct hit or a reuse?" The Gear Optimizer matrix and the Gear Pack's
// strategy picks both ask it; the rule lives here so they cannot answer
// differently.
//
// Order, once:
//   • direct hits (the item covers both axes — an any-temp wildcard covers
//     every band) win outright; no reuse or purchase advice competes;
//   • RECOMMENDED IS THE SAFE MODE (user direction 2026-12-16): no off-band
//     and no wrong-activity reuse. A required layer with no direct hit is a
//     genuine gap and the catalog suggestion answers it. The ONE exception is
//     an owned pack (`carry`): a pack is chosen by capacity, not by an
//     insulation rating, so an off-band same-activity pack may still answer;
//   • footwear is not a band stretch: a warm-rated same-activity shoe is not
//     the answer for a colder band (this also applies to Ultralight's one-band
//     reach through its own risk check);
//   • Ultralight is the flexible/risky mode: it ranks every admitted stand-in
//     (band or activity compatible, and at most ONE band away from the trip
//     band) on weight alone — the mode's stated trade without the
//     four-band-away unsafe pick.
// `item` is the chosen owned record; `reuse` says it answered by stretching;
// `risk` says the stretch misses the temperature axis in the warm direction.
function _offBandWarmRisk(item, tempKey) {
  var cellIdx = TEMP_IDX[rowsBandKey(tempKey)];
  if (cellIdx == null) return false;
  var temps = itemAxes(item).temps;
  var coldest = null;
  for (var i = 0; i < temps.length; i++) {
    var idx = TEMP_IDX[normTempKey(temps[i])];
    if (idx == null) continue;
    if (coldest === null || idx < coldest) coldest = idx;
  }
  if (coldest === null) return false;
  return coldest > cellIdx;
}

function ownedSlotAnswer(candidates, opts) {
  opts = opts || {};
  var list = Array.isArray(candidates) ? candidates : [];
  var tempKey = rowsBandKey(opts.tempKey);
  var actKey = normActivityId(opts.actKey || 'any');
  var mode = String(opts.mode || 'recommended').toLowerCase().trim();
  if (mode !== 'ultralight') mode = 'recommended';
  var required = opts.required !== false;
  var layer = opts.layer != null ? String(opts.layer) : '';
  var hits = [];
  var canonical = [];
  var bandReuse = [];
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    if (!item) continue;
    var ax = matchAxes(item, tempKey, actKey);
    if (ax.covers) { hits.push(item); continue; }
    if (!required) continue;
    if (mode === 'ultralight') continue;
    var acts = itemAxes(item).acts;
    var sameAct = acts.indexOf('any') !== -1 || acts.indexOf(actKey) !== -1;
    if (sameAct && !ax.temp) { canonical.push(item); continue; }
    if (ax.temp && !ax.act && actKey !== 'any') bandReuse.push(item);
  }
  if (mode === 'ultralight') {
    var pool = hits.slice();
    if (required) {
      for (var ui = 0; ui < list.length; ui++) {
        var uItem = list[ui];
        if (!uItem || hits.indexOf(uItem) !== -1) continue;
        var uax = matchAxes(uItem, tempKey, actKey);
        // Ultralight stretches by ONE band at most: a warm-rated item four
        // bands away is not a "risk" pick, it is the wrong gear (user request
        // 2026-12-16). The distance check keeps the one-band ⚠ case and drops
        // the far-off pick so the suggestion / in-band item answers instead.
        if ((uax.temp || uax.act) && withinBandReach(uItem, tempKey, ULTRALIGHT_BAND_REACH)) pool.push(uItem);
      }
    }
    var ulPick = pickLayerItem(pool, 'ultralight');
    if (!ulPick) return null;
    var ulAx = matchAxes(ulPick, tempKey, actKey);
    // Any off-condition stretch (one-band temperature or another activity) is a
    // risk the cell paints with ⚠ — the same `!covers` test `_cellHtml` uses.
    return { item: ulPick, reuse: !ulAx.covers, risk: !ulAx.covers };
  }
  if (hits.length) {
    var hitPick = pickLayerItem(hits, 'recommended') || hits[0];
    return hitPick ? { item: hitPick, reuse: false, risk: false } : null;
  }
  if (!required) return null;
  // RECOMMENDED IS SAFE: no reuse at all, except an owned pack (capacity, not
  // insulation). Everything else falls through to the catalog gap suggestion /
  // missing row — less flexible, but never a risky or under-insulated pick.
  if (layer !== 'carry') return null;
  // A pack still needs a same-activity (or any-activity) rating; the fallback
  // keeps the old canonical-first preference for the carry role only.
  if (!canonical.length) return null;
  var fromBand = bandReuse.length > 0;
  var reusePool = fromBand ? bandReuse : canonical;
  var pick = pickLayerItem(reusePool, 'recommended') || reusePool[0];
  if (!pick) return null;
  var pickLayer = layer || String(pick.layer || '');
  var risk = !fromBand && pickLayer !== 'carry' && _offBandWarmRisk(pick, tempKey);
  if (pickLayer === 'shoes' && risk) return null;
  return { item: pick, reuse: true, risk: risk };
}

// ═══ Expert recommendation catalog (gap-fill) ════════════════════════════
// Layers with no rated closet match fall back to these expert suggestions —
// same MUST/rec entries in the optimizer's cells and the pack's swap /
// missing rows. `must` = essential for the temperature (red), plain = rec.
var SUGGEST = {
  // Clothing gap-fill catalog — one suggestion per required layer × band ×
  // activity family, mirroring LAYER_SETS (base active+bottom+shoes+socks+acc
  // always — sandals + liner socks when hot, boots + merino when cold, sun
  // hat when hot, beanie/buff when cold; thin gloves from 8–12°C down;
  // shell+static from 0–2°C). `must` marks the layer as essential AT those
  // bands (red MUST badge). Generic picks are scoped to foot activities
  // (walk/hiking/running); cycling gets its own family — jersey, padded
  // shorts, cycling socks, stiff-soled shoes, fingerless/warm gloves,
  // windbreaker, cycling cap — at every band, never trail gear (user
  // reports: "trail sandals for cycling???", "do the same for socks pants
  // maillot etc"). Static insulation (parka/fleece) is activity-agnostic.
  'Clothing': [
    // active — cold merino base, mild windshirt, warm sun hoody (foot
    // activities); cycling jersey when hot, merino base when cold (cycling)
    { name: 'Merino Base Layer',    icon: '👕', layer: 'active', wt: '150 g', temp: ['lt0', 'range0_2', 'range2_5'], act: ['walk', 'hiking', 'running'], recommended: true },
    { name: 'Windshirt',            icon: '👕', layer: 'active', wt: '56 g',  temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['walk', 'hiking', 'running'] },
    { name: 'Sun Hoody',            icon: '👕', layer: 'active', wt: '180 g', temp: ['range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['walk', 'hiking'] },
    // Running's own active layer. It used to be handed the hiking `Sun Hoody`
    // — a long-sleeved hiking shirt — because running had NO row of its own on
    // this axis (user: "we shouldn't recommend a trail sandal for running …
    // running shirt etc."). A hoody is the wrong garment for running even where
    // the temperature is right, so the row is named for the sport.
    { name: 'Running Tee',          icon: '👕', layer: 'active', wt: '110 g', temp: ['range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['running'] },
    { name: 'Cycling Jersey',       icon: '🚴', layer: 'active', wt: '150 g', temp: ['range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['cycling'] },
    { name: 'Merino Cycling Base',  icon: '👕', layer: 'active', wt: '180 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['cycling'], recommended: true },
    // bottom — insulated deep cold, softshell mild, trail pants warm (foot
    // activities); padded cycling shorts/bibs when mild-hot, tights when cold
    // (cycling)
    //
    // `replaceOnSevere` marks the ORDINARY answer of its own bands, and the two
    // `Storm Pants` rows below are what replaces it once the forecast is
    // critical — the same pair of flags the `shell` rows above carry, for the
    // same reason: critical weather is supposed to change what ANSWERS a role,
    // not only how loudly the trip is warned. BOTTOMS had no storm answer at
    // all, so a 65% forecast retired nothing and the pack kept its mild-band
    // softshell over the wet leg — the one layer a hardshell shells the shell
    // for (user: "recommendations more clever — in rain I want the waterproof
    // version").
    // Same audit as the Softshell: 120 g is a base layer's number, not a pair of
    // insulated trousers'. Apex/Primaloft hiking pants land near 280 g.
    { name: 'Insulated Pants',      icon: '👖', layer: 'bottom', wt: '280 g', temp: ['lt0', 'range0_2'], act: ['walk', 'hiking', 'running'], recommended: true, replaceOnSevere: true },
    { name: 'Softshell Pants',      icon: '👖', layer: 'bottom', wt: '280 g', temp: ['range2_5', 'range5_8', 'range8_12'], act: ['walk', 'hiking', 'running'], replaceOnSevere: true },
    // LONG pants are the ONLY bottom answer at 12–15 °C, and the shorts row
    // starts at 15–18 °C. They used to overlap at 12–15, so the same layer was
    // offered twice — a required long pant beside a "suggested" short. One
    // layer, one pick (user request: "we recommend trail pants and trail shorts,
    // let's have just 1").
    { name: 'Trail Pants',          icon: '👖', layer: 'bottom', wt: '260 g', temp: ['range12_15'], act: ['walk', 'hiking'], recommended: true, replaceOnSevere: true },
    { name: 'Trail Pants / Shorts', icon: '🩳', layer: 'bottom', wt: '220 g', temp: ['range15_18', 'gt18'], act: ['walk', 'hiking'], replaceOnSevere: true },
    // Running's own bottoms. The hiking `Trail Pants / Shorts` row covers two
    // garments and names neither, so a runner was handed hiking shorts; these
    // are the sport's two answers (tights when it is cold, shorts when it is
    // not) and they are what `shoes`/`socks` below are matched against.
    { name: 'Running Tights',       icon: '👖', layer: 'bottom', wt: '190 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12'], act: ['running'], replaceOnSevere: true },
    { name: 'Running Shorts',       icon: '🩳', layer: 'bottom', wt: '130 g', temp: ['range12_15', 'range15_18', 'gt18'], act: ['running'], replaceOnSevere: true },
    // The two CYCLING rows carry NO `replaceOnSevere`, and that asymmetry is
    // the decision rather than an oversight: `replaceOnSevere` is keyed on the
    // SEVERITY and not on the token, so marking a row retires it at critical
    // rain AND critical wind — and there is no cycling storm pant to answer
    // with. Retiring one here would leave a REQUIRED role (`bottom` is a base
    // role of every band) with no cycling pick at all, which is exactly the
    // hole `activityCoverageHoles` exists to catch. A cyclist keeps the bottoms
    // the weather does not change; the cycling RAIN answer is the shell row
    // below (`Cycling Rain Shell`), which does have a stable answer in every
    // condition.
    { name: 'Padded Cycling Shorts', icon: '🩳', layer: 'bottom', wt: '230 g', temp: ['range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['cycling'] },
    { name: 'Cycling Tights',       icon: '👖', layer: 'bottom', wt: '320 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['cycling'], recommended: true },
    // shoes — ALWAYS required: boots/trail runners for the cold/mild bands,
    // sandals for the hot bands. Cycling needs stiff-soled shoes, NOT sandals
    // (user report) — the cycling rows get their own pick at every band.
    //
    // SUB-ZERO HAS ITS OWN BOOT. `Trail Running Shoes` used to carry `lt0` too,
    // i.e. the same 520 g mesh shoe was the answer at −10 °C as at 12 °C — the
    // same "one garment, whole range" claim the UL grading removed from the
    // shells (user request: insulated boots for sub-zero days). A membrane and
    // a warmer lining are the garment below zero, not a preference, so the
    // ordinary shoe starts at 0–2 °C and this row answers the freezing band.
    { name: 'Insulated Boots',      icon: '🥾', layer: 'shoes',  wt: '700 g', temp: ['lt0'], act: ['walk', 'hiking', 'running'], recommended: true, replaceOnSevere: true },
    // ONE ROW PER FOOT SPORT (user report 2026-11-25: a 5–7 °C WALKING trip with
    // no shoes in the closet was handed "Trail Running Shoes" — a runner's shoe
    // is not a walking answer). The gap-fill catalog names the garment the trip
    // would actually buy, so the ordinary shoe states the activity instead of
    // borrowing the trail runner's name for all three. Same window, same flags:
    // this is a NAME per activity, not a second wardrobe.
    { name: 'Walking Shoes',        icon: '🥾', layer: 'shoes',  wt: '480 g', temp: ['range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15'], act: ['walk'],    recommended: true, replaceOnSevere: true },
    { name: 'Hiking Shoes',         icon: '🥾', layer: 'shoes',  wt: '520 g', temp: ['range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15'], act: ['hiking'],  recommended: true, replaceOnSevere: true },
    { name: 'Trail Running Shoes',  icon: '👟', layer: 'shoes',  wt: '520 g', temp: ['range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15'], act: ['running'], recommended: true, replaceOnSevere: true },
    // Running's own hot-band shoes. Taking `running` off the sandals row (the
    // user's report: no trail sandal for a run) removed running's ONLY answer at
    // 15–18 °C and >18 °C, and `shoes` is required at every band — so a 30 °C run
    // was left with a required layer the catalog could not fill. Extending
    // `Trail Running Shoes` upward was the wrong repair: it is shared with
    // walking and hiking, where the sandals are the right hot-band answer, and a
    // 520 g trail shoe is not what a runner wears in the heat. A runner still
    // wears SHOES, just lighter ones.
    // 200 g, not 280 g: a "light running shoe" heavier than the 230 g UL trail
    // runner made the UL row a lighter, wider replacement for it, so the closet's
    // duplicate view offered to sell the road shoe on 50 g (user report 2026-11).
    // The two are different garments for different ground; the weight is what
    // the model can state honestly.
    { name: 'Light Running Shoes',  icon: '👟', layer: 'shoes',  wt: '200 g', temp: ['range15_18', 'gt18'], act: ['running'], recommended: true, replaceOnSevere: true },
    // Sandals are a WALKING/HIKING choice and are NOT offered to a runner:
    // nothing else in the row was activity-split, so a 30 °C run was handed
    // trail sandals (the user report). The axis already carried every other
    // sport's own answer, so this is the one token that makes the row say what
    // it means. `shoes` is still REQUIRED at every band, so a runner is not left
    // with an empty column — `Trail Running Shoes` answers it.
    { name: 'Trail Sandals',        icon: '🩴', layer: 'shoes',  wt: '420 g', temp: ['range15_18', 'gt18'], act: ['walk', 'hiking'], recommended: true, replaceOnSevere: true },
    // Cycling's own shoes carry no `replaceOnSevere` — see the cycling bottoms
    // above. A wet ride keeps the shoes that fit the pedals.
    { name: 'Cycling Shoes',        icon: '👟', layer: 'shoes',  wt: '750 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['cycling'], recommended: true },
    // socks — ALWAYS required: merino for the cold/mild bands, liner socks
    // for the hot bands (foot activities); cycling socks at every band
    // (cycling)
    { name: 'Merino Wool Hiking Socks', icon: '🧦', layer: 'socks', wt: '60 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['walk', 'hiking', 'running'], recommended: true },
    { name: 'Ankle Liner Socks',        icon: '🧦', layer: 'socks', wt: '30 g', temp: ['range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['walk', 'hiking'], recommended: true },
    // Running's own socks. A liner sock is a hiking answer: thin, low-cut, and
    // it is the sock that makes a boot tolerable over distance. A run wants a
    // technical sock with a cuff, so the sport gets its own row rather than
    // inheriting the generic one.
    { name: 'Running Socks',            icon: '🧦', layer: 'socks', wt: '45 g', temp: ['range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['running'], recommended: true },
    { name: 'Cycling Socks',            icon: '🧦', layer: 'socks', wt: '40 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['cycling'], recommended: true },
    // ═══ THE STORM-GRADE BOTTOM AND FOOTWEAR ════════════════════════════════
    // `weather: ['rain', 'wind']` on BOTH families, and the WIND half is the
    // part that is not optional. `replaceOnSevere` above retires the ordinary
    // row whenever the severity is critical, whatever made it critical — 40%+
    // rain OR 30+ km/h wind (`weatherSeverity`) — so a storm row scoped to
    // `['rain']` would leave `bottom` and `shoes` (both REQUIRED at every band)
    // with no answer at all in a dry gale. That is the same reason the
    // `Full Technical Shell` row above carries both tokens, and the check that
    // would have caught the hole is `activityCoverageHoles` in
    // `scripts/audit-gear-parity.mjs` — it sweeps every activity against every
    // band, so a column that empties for one sport is a failure, not a taste.
    //
    // NAMES: deliberately free of the words the weather fixture's keyword lists
    // match on (`keywords.rainy` = rain / waterproof / shell, `keywords.windy`
    // = wind / shell). Those lists drive `missingAllOf` — "add the full
    // technical shell when the pack carries no rain kit" — and they are matched
    // against the NAMES in the pack, so calling this row 'Rain Pants' would let a
    // pair of trousers satisfy the RAIN-SHELL rule and silently retire the
    // fixture's `rain.critical.shell` advice. "Storm" is the honest word for the
    // garment at the severity this row is gated to, and it collides with no
    // keyword: the storm shell advice still fires off its own rule.
    //
    // `temp: ['any']` because the row only exists at critical severity. The
    // band list would be a second, invisible gate on top of `severeOnly`: at a
    // 30 °C downpour the ordinary row is retired just as it is at 5 °C, so a
    // band-limited storm pant would empty the hot bands' column instead of
    // answering them. Rank is unaffected — `pick` prefers a specific row, but
    // every specific bottom is retired before this one is offered.
    //
    // MODE: the heavy row carries NO `strategies` gate, and the UL row is
    // `strategies: ['ultralight']`. That combination is deliberate. A
    // `strategies` list is an equality filter on the mode string, so a row
    // gated to `['recommended']` is invisible to a caller that passes none —
    // and `suggestFor(cat, band, act)` without a mode is a real call shape (it
    // is how the tests ask, and how a surface with no mode input reads the
    // catalog). Gating the ONLY answer a REQUIRED layer has would turn
    // `bottom`/`shoes` into an empty column at exactly the forecast this row
    // exists to answer, which is the `Light Rain Shell` lesson verbatim: a
    // mode-gated answer to a required role is how the ultralight hole appeared.
    // The un-gated heavy row is therefore the fallback for every mode, and the
    // UL row is the lighter pick Ultralight's own policy (`pick` prefers the
    // lightest in that mode) then selects. `act` covers the three foot sports
    // whose ordinary rows were retired and no others: a cyclist's rows above are
    // unmarked, so this row has no cycling work to do.
    //
    // `severeOnly` is the whole contract in the other direction: the pin in
    // GearKit.tests.js proves these rows are offered in NO other weather, so a
    // clear 30 °C day (or the keyword-blind fixtures sweep) never grows a
    // storm pant it did not ask for.
    { name: 'Storm Pants',          icon: '👖', layer: 'bottom', wt: '380 g', temp: ['any'], act: ['walk', 'hiking', 'running'], weather: ['rain', 'wind'], severeOnly: true },
    // THE UL STORM ROWS ARE MILD-WEATHER EMERGENCY SHELLS, not the heavy pair
    // in lighter fabric (user request 2026-11: "the ultralight versions … don't
    // cover the same temperatures"). Both used to carry `temp: ['any']`, which
    // made them byte-identical to the heavy rows in coverage — so the closet's
    // duplicate view could truthfully say "sell the 620 g boots, the 300 g pair
    // covers everything". A 150 g packable rain pant and a 300 g light boot are
    // three-season pieces; below 5 °C / 2 °C the heavy rows are the answer, and
    // they stay un-gated so every mode still has one.
    { name: 'UL Storm Pants',       icon: '👖', layer: 'bottom', wt: '150 g', temp: ['range5_8', 'range8_12', 'range12_15'], act: ['walk', 'hiking', 'running'], weather: ['rain', 'wind'], severeOnly: true, strategies: ['ultralight'] },
    { name: 'Storm Boots',          icon: '👟', layer: 'shoes',  wt: '620 g', temp: ['any'], act: ['walk', 'hiking', 'running'], weather: ['rain', 'wind'], severeOnly: true, recommended: true },
    { name: 'UL Storm Boots',       icon: '👟', layer: 'shoes',  wt: '300 g', temp: ['range2_5', 'range5_8', 'range8_12', 'range12_15'], act: ['walk', 'hiking', 'running'], weather: ['rain', 'wind'], severeOnly: true, strategies: ['ultralight'], recommended: true },
    // shell — softshell deep cold, rain shell mild/wet (foot activities);
    // cycling windbreaker mild-hot, softshell deep cold (cycling)
    // WEIGHT AUDIT (user request: "a softshell 210 gr is definitely wrong … the
    // recommendations items should be normal or budget friendly elements"). A
    // recommended row is the ORDINARY garment somebody buys, so its number has to
    // be the ordinary garment's: a real softshell is a 400–600 g piece, and 210 g
    // described a wind-shirt wearing a softshell's name. The lighter, dearer kit
    // is its own UL row below, gated to that mode, so the two never blur.
    { name: 'Softshell',            icon: '🧥', layer: 'shell',  wt: '480 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15'], act: ['walk', 'hiking'], recommended: true },    { name: 'Rain Shell',           icon: '🧥', layer: 'shell',  wt: '450 g',  temp: ['range2_5', 'range5_8', 'range8_12', 'range12_15'], act: ['walk', 'hiking', 'running'], weather: ['rain'], replaceOnSevere: true },    { name: 'Windbreaker',          icon: '🌬️', layer: 'shell',  wt: '250 g',  temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['walk', 'hiking', 'running'], weather: ['wind'], preferWind: true, replaceOnSevere: true },
    // The two entries above are the ORDINARY answers, and the two fixtures
    // rules that name a storm-grade one (`rain.critical.shell`,
    // `wind.advisory.shell`'s critical pickNameBy) are implemented by this
    // entry instead of by a second requirement — see `weatherSeverity`.
    { name: 'Full Technical Shell', icon: '🧥', layer: 'shell',  wt: '450 g',  temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['walk', 'hiking', 'running'], weather: ['rain', 'wind'], severeOnly: true },
    // ── ULTRALIGHT counterparts (user request: "a few more elements that are
    // ultralight … a more expensive and lighter version of some elements we
    // have"). `strategies: ['ultralight']` so the mode is the only caller that
    // ever sees them; the ordinary row above each one stays un-gated and
    // therefore remains the fallback for every other mode (the Light-Rain-Shell
    // lesson: a mode-gated answer to a REQUIRED role empties the column for
    // everyone else). The weights are the lighter commercial class, not fantasy
    // numbers — a 320 g softshell and a 220 g 3-layer shell exist and cost
    // considerably more than the ordinary rows they sit beside.
    //
    // BANDS ARE NOT COPIED FROM THE ORDINARY ROW — that was the unrealistic
    // half. A lighter garment of the same kind is a LESS warm (and more
    // expensive, and less durable) garment, so a UL row's window is narrower at
    // the cold end and the ordinary row stays the answer where the warmth is
    // actually needed. The rain rows are NOT an exception either (user request
    // 2026-11): a 220 g 2.5-layer shell is a mild-weather piece, and claiming
    // the 450 g row's whole window is what let the duplicate view offer to sell
    // the 450 g shell as "covered" by it.
    { name: 'UL Softshell',         icon: '🧥', layer: 'shell',  wt: '320 g', temp: ['range2_5', 'range5_8', 'range8_12', 'range12_15'], act: ['walk', 'hiking'], recommended: true, strategies: ['ultralight'] },
    { name: 'UL Rain Shell',        icon: '🧥', layer: 'shell',  wt: '220 g', temp: ['range5_8', 'range8_12', 'range12_15'], act: ['walk', 'hiking', 'running'], weather: ['rain'], replaceOnSevere: true, strategies: ['ultralight'] },
    // The LAYERS that still had no lightweight answer at all (user request: "UL
    // windbreaker, UL running shoes, UL puff jacket"): the mode can only be
    // LIGHTER where a lighter row exists for the role it is answering, so a
    // role whose only rows are the ordinary ones forced Ultralight to pick the
    // same garment at the same weight — the chip then reported no trade on a
    // pack where the mode had nothing to trade WITH. Same flags as the ordinary
    // row each one sits beside (`weather`/`preferWind`/`replaceOnSevere` are
    // role semantics, not weight semantics), plus the ultralight gate that keeps
    // every other mode on the row it already had.
    //
    // The wind half only, and no hot-band entry: `Packable Windbreaker` is
    // deliberately `strategies: ['recommended']` because a just-in-case layer is
    // exactly what the lighter list declines — a UL windbreaker offered at 30 °C
    // would hand back the item that decision took away.
    { name: 'UL Windbreaker',       icon: '🌬️', layer: 'shell',  wt: '85 g',  temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15'], act: ['walk', 'hiking', 'running'], weather: ['wind'], preferWind: true, replaceOnSevere: true, strategies: ['ultralight'] },
    // Footwear's UL answer — and it stops at the freezing band. A 230 g mesh
    // runner is not a sub-zero boot, so `lt0` belongs to `Insulated Boots` in
    // EVERY mode: Ultralight falls back to the warm row rather than trading
    // warmth for grams. It now also gives up 0–5 °C (user request 2026-11): the
    // old list kept every band but the freezing one, which made this shoe a
    // universal replacement for the 520 g trail shoe / 280 g light runner / 420 g
    // sandals and left the closet's duplicate view recommending they be sold.
    // …and Ultralight splits the same way, so a light WALKING answer is not a
    // trail runner either (same user report).
    { name: 'UL Walking Shoes',     icon: '🥾', layer: 'shoes',  wt: '230 g', temp: ['range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['walk'],    recommended: true, replaceOnSevere: true, strategies: ['ultralight'] },
    { name: 'UL Hiking Shoes',      icon: '🥾', layer: 'shoes',  wt: '230 g', temp: ['range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['hiking'],  recommended: true, replaceOnSevere: true, strategies: ['ultralight'] },
    { name: 'UL Trail Runners',     icon: '👟', layer: 'shoes',  wt: '230 g', temp: ['range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['running'], recommended: true, replaceOnSevere: true, strategies: ['ultralight'] },
    // `preferWind` (not `weather`) on the CYCLING windbreaker on purpose: it is
    // a long-standing catalog pick that must stay visible in an ordinary
    // weather-blind lookup — scoping it to wind deleted it from the
    // optimizer's clear-weather rail projection. `weather` means "only in
    // this weather"; `preferWind` means "this is the answer in wind".
    { name: 'Cycling Windbreaker',  icon: '🌬️', layer: 'shell',  wt: '180 g', temp: ['range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['cycling'], preferWind: true, recommended: true },
    { name: 'Insulated Running Jacket', icon: '🧥', layer: 'shell', wt: '230 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15'], act: ['running'], recommended: true },
    // Cycling's RAIN answer, and the one hole the cycling set had: its
    // windbreaker is a wind layer and its softshell is a cold one, so a wet
    // 10 °C ride had a required `shell` (rain forces it at every band) that no
    // cycling row could fill. `preferWind` because in a gale this IS the
    // wind-preferred answer — the same rule the foot rows' windbreaker obeys.
    { name: 'Cycling Rain Shell',   icon: '🧥', layer: 'shell',  wt: '400 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['cycling'], preferWind: true, replaceOnSevere: true },
    { name: 'Cycling Softshell',    icon: '🧥', layer: 'shell',  wt: '300 g', temp: ['lt0', 'range0_2', 'range2_5'], act: ['cycling'], recommended: true },
    // The HOT-CONDITION windbreaker, and the user's "even in hot conditions I
    // think we should suggest a windbreaker just in case". Above 15 °C the only
    // shell rows were the wind-gated `Windbreaker` (so: nothing at all in clear
    // weather) and the `Rain Shell`, which stops at 15 °C — which also left a
    // REQUIRED role unfillable: rain forces `shell` at every band, so a 22 °C
    // shower asked for a shell the catalog could not answer. This row answers
    // every condition at the two hot bands, so the role is answered and the
    // clear-weather ridge/shelter case gets its 180 g layer.
    //
    // `strategies: ['recommended']` and nothing else: a SUGGESTION the mode can
    // decline. Ultralight's whole promise is fewer items with a stated risk
    // (the panel already warns when a pick is off-band), so the mode that
    // trades warmth for weight is the one that must not be handed a
    // just-in-case layer. The requirement ladder is deliberately NOT touched: a
    // windbreaker is not required in 30 °C, it is offered, and `tiers`/`reasons`
    // stay the engine's answer to "what does this trip need".
    //
    // `recommended: true` because this IS Recommended's answer for the hot-band
    // `shell` role (`addOptionalLayers: ['shell']` puts that role in the plan at
    // those two bands). Without the flag the layer had two unflagged candidates
    // and the one-pick-per-layer projection fell through to the LIGHTEST — the
    // rain shell — so the windbreaker the ladder had just asked for was never
    // the pick, and the Ultralight trade had no windbreaker to name.
    // 110 g, not the ordinary shell's 250 g: it was seeded at the SAME 180 g as
    // `Windbreaker`, so a 180 g item with a narrower window sat beside a 180 g
    // item carrying every band and the duplicate view offered to sell the
    // packable one for a 180 g "saving" that was not there.
    { name: 'Packable Windbreaker', icon: '🌬️', layer: 'shell',  wt: '110 g', temp: ['range15_18', 'gt18'], act: ['walk', 'hiking', 'running'], recommended: true, strategies: ['recommended'] },
    // The RAIN answer for the two hot bands, in EVERY mode. The parity gate
    // reported `Clothing::shell` as a required role the catalog cannot answer,
    // and this is the hole it was reporting: rain forces `shell` at every band,
    // but the `Rain Shell` stops at 15 °C, so a 22 °C shower asked for a layer
    // nothing could fill — and gating the windbreaker behind Recommended (as the
    // user's brief asks) turned that into an ULTRALIGHT hole, which is the one
    // place a missing rain layer is not an acceptable trade. A light rain shell
    // is a real garment at 30 °C; it is simply not the same object as the
    // packable windbreaker, which is why this is a row rather than a widened
    // band list on `Rain Shell`.
    { name: 'Light Rain Shell',    icon: '🧥', layer: 'shell',  wt: '150 g', temp: ['range15_18', 'gt18'], act: ['walk', 'hiking', 'running'], replaceOnSevere: true },
    // static — down parka deep cold, fleece mild (activity-agnostic). The
    // mild/warm bands have NO static entry of their own: a day hike needs
    // none, and a column the ladder never asked for should stay empty. The
    // layer an OVERNIGHT plan carries at those bands is the shape-gated entry
    // below, so a night out can NAME the layer its requirement adds.
    // RENAMED from 'Down Parka' (user: "rename down parkas, we prefer down
    // jacket or down puff"). One canonical name, not two spellings in the
    // catalog — and the retired spelling lives in CATALOG_NAME_ALIASES, so a
    // user's own parka keeps the name they gave it AND keeps this row's 450 g.
    { name: 'Down Jacket',          icon: '🧥', layer: 'static', wt: '450 g', temp: ['lt0', 'range0_2'], act: ['any'], recommended: true },
    // The UL static layer, and it is NOT the 450 g row's equal in warmth. That
    // earlier claim ("the same warmth class at a fraction of the bulk") was the
    // unrealistic part: a 310 g total-weight down jacket carries roughly half
    // the fill of a 450 g one, so it holds a static camp stop around freezing
    // and is a genuine risk below it. Its window therefore stops at 0–5 °C
    // instead of claiming the deep-cold bands, and below zero Ultralight is
    // answered by the ordinary `Down Jacket` (un-gated, so still a candidate) —
    // a lighter pack here would trade away the warmth the trip actually needs.
    { name: 'UL Down Jacket',       icon: '🧥', layer: 'static', wt: '310 g', temp: ['range0_2', 'range2_5'], act: ['any'], recommended: true, strategies: ['ultralight'] },
    // …and the cold-band bottoms' UL answer (see the Insulated Pants audit
    // above). Same grading rule as the UL puffy: 170 g of synthetic insulation
    // is a 0–5 °C static pair, not a sub-zero one, so the deep-cold band keeps
    // the ordinary Insulated Pants as the only answer.
    { name: 'UL Insulated Pants',   icon: '👖', layer: 'bottom', wt: '170 g', temp: ['range0_2', 'range2_5'], act: ['walk', 'hiking', 'running'], recommended: true, strategies: ['ultralight'] },
    { name: 'Fleece / Grid Jacket', icon: '🧥', layer: 'static', wt: '250 g', temp: ['range2_5', 'range5_8', 'range8_12'], act: ['any'] },
    // The day-hike static layer for mild weather. The warm-band fleece below is
    // overnight-only, so a 12–15 °C DAY hike had no static row to answer the
    // requirement — the layer would have been required and unfillable.
    { name: 'Packable Fleece / Grid Layer', icon: '🧥', layer: 'static', wt: '180 g', temp: ['range8_12', 'range12_15'], act: ['walk', 'hiking', 'cycling'], recommended: true, shapes: ['day'] },
    { name: 'Light Fleece / Grid Layer', icon: '🧥', layer: 'static', wt: '130 g', temp: ['range12_15', 'range15_18', 'gt18'], act: ['any'], strategies: ['recommended'], shapes: ['overnight'] },    // gloves — thin liners from 8–12°C down, warm mid-range, insulated
    // deep cold (thermal gloves are the only must); cycling gloves follow
    // the same tiers
    { name: 'Light Gloves / Liners', icon: '🧤', layer: 'gloves', wt: '35 g',  temp: ['range5_8', 'range8_12', 'range12_15'], act: ['walk', 'hiking', 'running'] },
    { name: 'Warm Gloves',           icon: '🧤', layer: 'gloves', wt: '65 g',  temp: ['range2_5', 'range5_8'], act: ['walk', 'hiking', 'running'] },
    { name: 'Thermal Gloves / Wind Mitts', icon: '🧤', layer: 'gloves', wt: '80 g',  temp: ['lt0', 'range0_2'], act: ['walk', 'hiking', 'running'], recommended: true },
    { name: 'Cycling Gloves',       icon: '🧤', layer: 'gloves', wt: '70 g',  temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12'], act: ['cycling'], recommended: true },
    // acc — ALWAYS required (headwear): sun hat when hot, buff/gaiter mid,
    // warm beanie deep cold (beanie is the only must); cycling cap when hot
    // (cycling)
    { name: 'Sun Hat / Cap',        icon: '🧢', layer: 'acc',    wt: '45 g',  temp: ['range12_15', 'range15_18', 'gt18'], act: ['walk', 'hiking'] },
    // Neckwear is rated through 0-2 C and below: the buff is the layer a cold
    // trip needs most, and listing it only from 2-5 C left the Neck column
    // empty on exactly the bands that ask for it (user report 2026-11-25:
    // "some neck items could be recommend if those cold temperatures").
    { name: 'Buff / Neck Gaiter',   icon: '🧣', layer: 'acc',    wt: '35 g',  temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12'], act: ['walk', 'hiking', 'running'] },
    // HEAD COVER IS ALSO A 5–8 °C ANSWER (user direction 2026-12-02: "recommend
    // neck and head gear items for under 5-8º degrees (including that range
    // too)"). Stopping at 2–5 left the required `acc` role with only the buff
    // at 5–8: the neck was answered and the head was not, so the optimizer's
    // Head column read empty on exactly the band that asks for a light beanie.
    { name: 'Warm Beanie',          icon: '🧢', layer: 'acc',    wt: '45 g',  temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['walk', 'hiking', 'running'], recommended: true },
    // A run's sun answer is a visor, not a wide-brim hat: a brim flaps on foot
    // and a cap is what the sport actually wears. Same layer, same requirement,
    // the sport's own row.
    { name: 'Running Cap',          icon: '🧢', layer: 'acc',    wt: '30 g',  temp: ['range12_15', 'range15_18', 'gt18'], act: ['running'] },
    { name: 'Cycling Cap',          icon: '🧢', layer: 'acc',    wt: '30 g',  temp: ['range12_15', 'range15_18', 'gt18'], act: ['cycling'] },
    // Cycling's cold and mild headwear, on the SAME band split the generic rows
    // use, because the set had a hole exactly where a cyclist needs it most:
    // `acc` is required at every band and the cycling column only answered the
    // hot ones, so a 0 °C ride had a required layer with no pick in 64 measured
    // scenarios (the parity sweep could not see it — it runs ONE activity; see
    // `activityCoverageHoles` in scripts/audit-gear-parity.mjs, which is why
    // that sweep exists).
    { name: 'Cycling Beanie',       icon: '🧢', layer: 'acc',    wt: '35 g',  temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['cycling'] },
    // The neck answer every cycling band that has one, head-to-toe: the beanie
    // covers lt0 → 5–8, so a neck item that started at 2–5 left the coldest
    // cycling rows with a hat and no neck (user direction 2026-12-02: head AND
    // neck through 5–8, which is only the top of this range).
    { name: 'Cycling Buff',         icon: '🧣', layer: 'acc',    wt: '32 g',  temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12'], act: ['cycling'] },
    // CAMP BOOTIES ARE A FOOT LAYER, IN THE SOCKS COLUMN. They were declared
    // `acc`, and the accessory role files by NAME into Head/Neck — so an item
    // worn on the feet rendered as a headwear chip in the HEAD column (user
    // report 2026-12-02: "Camp Booties shows in the HEAD subcategories"). The
    // `acc` role is headwear, neckwear and eyewear, full stop; a swap for the
    // socks you walk in is a `socks` answer, and it is shape-gated to the trip
    // that has a camp to wear it in.
    { name: 'Camp Booties',         icon: '🧦', layer: 'socks',  wt: '45 g',  temp: ['lt0'], act: ['any'], shapes: ['overnight'] },
    // Eye protection for high-UV days — offered only when the forecast STATES
    // a UV index at or above the engine's sun-protection threshold (see the
    // `sunOnly` gate in suggestFor). It files as Clothing > Head — eyewear is
    // worn on the head — so it renders in the Head column, not as a separate
    // role column.
    { name: 'Sunglasses',          icon: '🕶️', layer: 'acc', wt: '30 g', temp: ['any'], act: ['any'], sunOnly: true }
  ],
  'Cook & Hydration': [
    { id: 'suggest-ul-stove', name: 'UL Canister Stove', icon: '🔥', layer: 'stove', wt: '180 g', temp: ['any'], act: ['any'] },
    { id: 'suggest-winter-gas', name: 'Winter Gas Mix', icon: '⛽', layer: 'winter-fuel', wt: '230 g', temp: ['lt0', 'range0_2'], act: ['any'], recommended: true, cold: true },
    { id: 'suggest-cold-soak-jar', name: 'Ultralight Cold Soak Container (500ml)', icon: '🥣', layer: 'cookware', wt: '40 g', temp: ['any'], act: ['any'], strategies: ['ultralight'], recommended: true },
    { name: 'UL Cook Pot + Pan',  icon: '🍲', layer: 'cookware', wt: '130 g', temp: ['any'], act: ['any'] },
    { name: 'Water Filter',       icon: '💧', layer: 'filter', wt: '90 g', temp: ['any'], act: ['any'] },
    { name: 'Collapsible Bottle', icon: '🧴', layer: 'bottle', wt: '60 g', temp: ['any'], act: ['any'] }
    // No food row on purpose. Food is a CONSUMABLE derived from trip length
    // (see consumableModel in fixtures/gear-optimizer-engine.json5), not gear
    // you can be handed one tick of. Suggesting a single "Freeze-Dried Meal"
    // made a one-meal pack look complete and double-counted against the food
    // the user actually owns — you carry the GREATER of (a) what the trip needs
    // and (b) the food you own, never both. A user who really owns meals still
    // gets them classified correctly: consumedRoleByName reads the NAME, so an
    // owned meal is unaffected by its absence here.
  ],
  // Sleep is a temperature MATRIX category (pad + bag are ALWAYS required,
  // top/bottom join from 2–5°C down, acc below 0°C — see LAYER_SETS): the
  // catalog ships a pad + bag at EVERY band (the pad is the base-required
  // ground insulation — Xtherm for deep cold, a light pad for mild/warm,
  // user: "recommend a pad if applicable") plus sleep CLOTHING (merino top
  // + leggings when cold, a light sleep tee + shorts when warm, user:
  // "recommend some clothing").
  'Sleep': [
    { name: 'Xtherm Pad',      icon: '🛌', layer: 'pad', wt: '420 g', temp: ['lt0', 'range0_2'], act: ['any'], recommended: true },
    { name: 'Light Sleeping Pad', icon: '🛌', layer: 'pad', wt: '300 g', temp: ['range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['any'], recommended: true },
    // The pad half of the UL pair: lighter than the Xtherm (its only band
    // competitor), never offered where the warm pad is the answer.
    { name: 'UL Sleeping Pad', icon: '🛌', layer: 'pad', wt: '340 g', temp: ['range0_2', 'range2_5'], act: ['any'], recommended: true, strategies: ['ultralight'] },
    // THE SLEEPING ENVELOPE IS THREE ROWS, NOT TWO, AND THE RATIO MATTERS:
    // user report: "it is very expensive having a 560g down that covers under 0
    // temperatures … down sleeping bag for <5°C, a down quilt for up to 15 °C,
    // and the rest a summer quilt." A 560 g quilt was rated to freezing, so
    // every cold trip was told to carry the warmest-but-one thing and no trip
    // was ever told the real answer — below 5 °C you need a bag, not a quilt.
    // The bands are contiguous and non-overlapping, so exactly one row answers
    // `bag` at every band (which is what `LAYER_SELECTION_POLICY` allows).
    { name: 'Down Sleeping Bag', icon: '😴', layer: 'bag', wt: '1200 g', temp: ['lt0', 'range0_2', 'range2_5'], act: ['any'], recommended: true },
    // THE STANDARD PAIR BESIDE THE UL ONE (user request: "lets have a normal
    // sleeping bag and the ultra light version (but more expensive)"). Down is
    // the expensive, light answer; these are the budget rows a starter closet
    // seeds, and `pick` keeps choosing the UL row in Recommended and Ultralight
    // (ranked / lightest) — so the catalog is honest about cost without moving
    // the recommendation.
    { name: 'Synthetic Sleeping Bag', icon: '😴', layer: 'bag', wt: '1500 g', temp: ['lt0', 'range0_2', 'range2_5'], act: ['any'] },
    // THE UL SLEEP PAIR (user request: "a dedicated UL sleep pair"). Below 5 °C
    // the mode had nothing lighter to trade with, so it paid the ordinary
    // bag's 1200 g; graded like every other UL row — lighter AND less warm, so
    // it starts where the cold end the ordinary bag owns ends. The sub-zero
    // night keeps the 1200 g bag; 0–5 °C gets the 820 g bag with the 340 g pad.
    { name: 'UL Sleeping Bag', icon: '😴', layer: 'bag', wt: '820 g', temp: ['range0_2', 'range2_5'], act: ['any'], recommended: true, strategies: ['ultralight'] },
    { name: 'Down Quilt',      icon: '😴', layer: 'bag', wt: '560 g', temp: ['range5_8', 'range8_12', 'range12_15'], act: ['any'], recommended: true },
    { name: 'Synthetic Quilt', icon: '😴', layer: 'bag', wt: '900 g', temp: ['range5_8', 'range8_12', 'range12_15'], act: ['any'] },
    { name: 'Summer Quilt',    icon: '😴', layer: 'bag', wt: '380 g', temp: ['range15_18', 'gt18'], act: ['any'], recommended: true },
    // Warmth grades with the band, so the WARMER garment answers the COLDER
    // window. These two rows had it backwards: the 160 g merino was rated
    // <0/0–2 °C while the 195 g thermal top was rated 2–5 °C — the heavier,
    // warmer garment covering the warmer night. Merino takes 2–5 °C, thermal
    // takes the freezing pair.
    // The sleep CLOTHING rows carry `recommended` for the same reason the pad
    // and the bag do: each is the ONLY catalogue answer for its role at its
    // band, so a trip that requires a sleep bottom (the overnight shape, and
    // every band at or below 4 °C) sees that row as the answer instead of an
    // "optional" suggestion (user report 2026-12-10: "missing sleep bottoms").
    { name: 'Merino Sleep Top', icon: '👕', layer: 'top', wt: '160 g', temp: ['range2_5'], act: ['any'], recommended: true },
    // 2–5 °C had a required `top` role and NOTHING to answer it (a hole the
    // model already had); it is the gap between a merino base and a summer
    // tee, so it gets the honest middle — a long-sleeve thermal top.
    { name: 'Thermal Sleep Top', icon: '👕', layer: 'top', wt: '195 g', temp: ['lt0', 'range0_2'], act: ['any'], recommended: true },
    { name: 'Light Sleep Tee',  icon: '👕', layer: 'top', wt: '110 g', temp: ['range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['any'], recommended: true },
    // Same inverted pairing as the sleep tops above: the 160 g thermal pair is
    // the warmer garment and now answers the freezing bands, while the 140 g
    // leggings take 2–12 °C (the window the thermal row used to claim).
    { name: 'Sleep Leggings',   icon: '👖', layer: 'bottom', wt: '140 g', temp: ['range2_5', 'range5_8', 'range8_12'], act: ['any'], recommended: true },
    // 2–12 °C is the band where neither leggings nor shorts are true: too
    // cold for shorts, too warm for the merino pair. Overnight now requires a
    // sleep `bottom` at every band, so this band cannot be left unanswerable.
    { name: 'Thermal Sleep Leggings', icon: '👖', layer: 'bottom', wt: '160 g', temp: ['lt0', 'range0_2'], act: ['any'], recommended: true },
    { name: 'Sleep Shorts',     icon: '🩳', layer: 'bottom', wt: '90 g', temp: ['range12_15', 'range15_18', 'gt18'], act: ['any'], recommended: true },
    { name: 'Sleep Mask / Earplugs', icon: '🎧', layer: 'acc', wt: '25 g', temp: ['any'], act: ['any'] }
  ],
  'Companion': [
    { name: 'Dog Booties',     icon: '🐾', layer: 'dog', wt: '48 g', temp: ['lt0', 'range0_2'], act: ['walk', 'hiking'], recommended: true },
    { name: 'Dog Fleece Jacket', icon: '🧥', layer: 'dog', wt: '220 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['walk', 'hiking'] },
    { name: 'Dog Collapsible Bowl', icon: '🥣', layer: 'dog', wt: '35 g', temp: ['any'], act: ['any'] },
    { name: 'Dog Pack / Carry', icon: '🎒', layer: 'dog', wt: '280 g', temp: ['any'], act: ['walk', 'hiking'] },
    { name: 'Dog Sleeping Pad', icon: '🛌', layer: 'dog-sleep', wt: '180 g', temp: ['any'], act: ['any'] },
    { name: 'Dog Blanket',     icon: '🧣', layer: 'dog-sleep', wt: '160 g', temp: ['lt0', 'range0_2', 'range2_5'], act: ['any'] }
  ],
  // Shelter suggestions are CONDITION-ALTERNATIVE, not cumulative: a trip
  // uses ONE primary sleep system, and which one is `shelterSystemForBand`'s
  // answer for that band and mode. The `temp` lists below are the COVERAGE
  // that answer has to be able to reach — the Tent is rated up to 18 °C so
  // Recommended can stay on it through the mild bands, the Tarp is rated for
  // 15–18 °C so Ultralight can drop to it, and the Bivy is rated above 18 °C
  // for both. `GearKit.tests.js` pins every band × mode against this table, so
  // narrowing an entry here fails rather than emptying the Shelter card. The
  // shelter accessories stay available at every band.
  'Shelter': [
    { name: 'UL Trekking Pole Tent', icon: '⛺', layer: 'tent', wt: '980 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18'], act: ['any'], recommended: true },
    // The BUDGET SHELTER beside the ultralight one (user request: "general tent
    // 1.5 kg … because we have the ultra light version"). One `tent` group, so
    // `pick` still admits exactly one — Recommended keeps the UL row it ranks
    // first, Ultralight keeps the lightest, and the standard tent is the honest
    // alternative a cost-conscious trip can choose (and the row a starter closet
    // seeds).
    { name: 'General Tent', icon: '⛺', layer: 'tent', wt: '1500 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18'], act: ['any'] },
    { name: 'Flat Tarp',        icon: '🎪', layer: 'tarp', wt: '280 g', temp: ['range15_18'], act: ['any'] },
    { name: 'Bivy Sack',        icon: '🛏️', layer: 'bivy', wt: '310 g', temp: ['gt18'], act: ['any'] },
    // ONE floor row. A footprint and a groundsheet are the same job — the
    // taxonomy retired the `Footprint` SUBCATEGORY for exactly that reason, and
    // `layerFor` still reads the words ('footprint' → `ground`), so a user's own
    // "Tent Footprint" keeps filing and rendering under this layer. What could
    // not stay is a second CATALOGUE row: both were plain, both were offered at
    // every band and activity, and a role may only be answered once — the
    // per-layer cap enforces that in the projection, and the pack's advice now
    // dedupes by role, but two names for one floor is still a catalogue that can
    // advise the same job twice (user report on this class: "remove as we
    // already have"). The lighter of the two is the survivor.
    { name: 'Groundsheet',      icon: '📐', layer: 'ground', wt: '120 g', temp: ['any'], act: ['any'] },
    { name: 'Titanium Stakes',  icon: '📌', layer: 'stakes', wt: '60 g', temp: ['any'], act: ['any'] }
  ],
  'Backpack': [
    // The carry layer answers at EVERY shape, with the pack sized to the trip.
    // It used to be one entry gated `shapes: ['overnight']`, so a day trip's
    // Backpack group rendered empty — "0 items / ✚ Add gear" with no pack in
    // it and no reason why (user report: "we should have a backpack
    // recommended, at the very least a small one"). The gate lived HERE, in the
    // catalog entry, which was the right PLACE for it; the mistake was making
    // it an ALL-OR-NOTHING gate on a question that is really about SIZE.
    //
    // Two entries, one per shape, both on `layer: 'carry'`: the pack's
    // one-row-per-layer dedupe then admits exactly one, so this needs no new
    // gating code and cannot produce two pack rows. `multi` inherits
    // `overnight` through STRATEGY_SHAPE_POLICY, so a week trip still gets the
    // full pack — the size follows the trip length, which was always the
    // question ("20–40 L" for a night, "40–70 L" for a week).
    //
    // §12a of docs/gear-optimizer-engine.md recorded the old decision and is
    // deliberately OVERTURNED here: its argument was that a 30 L and a 65 L
    // pack should not change your gear recommendations, which is true and was
    // never in dispute — but it was answered by removing the pack from a day
    // trip's list entirely, and a day trip still needs somewhere to put its
    // water, shell and lunch. Recommending the BAG does not change the gear.
    //
    // They live in their OWN category now, which is what finally made them
    // reachable: these rows sat in `Essentials` on a `carry` layer, and the
    // optimizer builds its columns from `GearTaxonomy` SUBS, so `carry` had no
    // column anywhere and the pack was recommended by the engine and painted by
    // nothing (measured: 0 pack chips in every mode and shape).
    // NO `recommended: true` on either, and that is measured rather than
    // stylistic. The flag means "the definitive answer for this layer", and
    // `selectStrategyItems` honours it when it projects the pack's rows: with it
    // set, the catalog's daypack OUTRANKS the two backpacks the user actually
    // owns and the pack list dropped both (measured — the widget suite's
    // "recommended mode offers the shared lighter carry-system pick" and "a
    // checklist-selected backpack remains the single visible carry choice" both
    // failed). A suggestion must never outrank owned gear, so the flag stays off
    // and the row keeps the softer tier word in its reason ("Day Recommended").
    // The open half — the ladder REQUIRES `carry` while the row reads as optional
    // — is a copy/tier question about the severity vocabulary itself, and
    // "never recommend what you own" is the more valuable half to keep intact.
    // A PACK RECOMMENDATION STATES WHAT IT HOLDS (user request 2026-12-02:
    // "make sure that those suggestions got filled in the liters and capacity
    // and comfort weight … applicable to any PACK item recommended by the
    // engine"). `isBackpack` / `capacityL` / `comfortWeightG` are the closet's
    // own pack columns, so the recommendation carries them the same way it
    // carries `wt` — every "add this" dialog opens on a fully described pack
    // instead of two empty Capacity / Comfort-weight boxes, and the Load Map
    // can weigh the pack the trip was told to buy. Read them through
    // `packSpecFor`, never re-derived per surface.
    { name: 'Daypack 20–25 L', icon: '🎒', layer: 'carry', wt: '450 g',  temp: ['any'], act: ['any'], shapes: ['day'],
      isBackpack: true, capacityL: 22, comfortWeightG: 7000 },
    // Running's own carry answer (user request): a 1 L waist belt, 150 g, any
    // temperature — the pack a runner can actually wear. It rides the same
    // `carry` layer as the packs, so the one-pick-per-layer rule still admits
    // exactly one carry row per trip; the running-only activity scope keeps
    // hiking/cycling packs untouched. Every SUGGEST entry also seeds the
    // starter closet, so it lands in the defaults without a second list.
    { name: 'Running Belt 1 L', icon: '🎽', layer: 'carry', wt: '150 g', temp: ['any'], act: ['running'],
      isBackpack: true, capacityL: 1, comfortWeightG: 1500 },
    { name: 'Backpack 45–65 L', icon: '🎒', layer: 'carry', wt: '1100 g', temp: ['any'], act: ['any'], shapes: ['overnight'],
      isBackpack: true, capacityL: 55, comfortWeightG: 16000 },
    // The pack's waterproofing lives with the pack (user request: the Backpack
    // category owns Pack / Pack Liner / Waterproof Cover). It is WET-WEATHER kit
    // and nothing else (user question 2026-12-14: "if it is not raining during
    // the trip this item shouldn't be recommended, right?" — a hike in clear
    // weather was handed a rain cover). The row is offered only when the
    // forecast is rain or snow, on every activity that can be handed one; a ride
    // or a run is not on the list at all. `activityWeather` is the per-activity
    // half of the weather gate; the requirement ladder reads the same pair (see
    // `requiredLayersForBand`, where the role is REQUIRED at critical
    // precipitation).
    { name: 'Waterproof Pack Liner', icon: '🧳', layer: 'liner', wt: '45 g', temp: ['any'], act: ['hiking', 'walk'], activityWeather: { hiking: ['rain', 'snow'], walk: ['rain', 'snow'] }, tags: ['waterproof'] },
    // The cover is the OUTSIDE half of the same answer — the alternative a
    // reader picks instead of (or beside) a liner. Its own role so it can be
    // advised without competing with the liner for one column.
    { name: 'Waterproof Pack Cover', icon: '🌧️', layer: 'cover', wt: '90 g', temp: ['any'], act: ['hiking', 'walk'], activityWeather: { hiking: ['rain', 'snow'], walk: ['rain', 'snow'] }, tags: ['waterproof'] },
    // Ultralight does not carry purpose-made pack waterproofing: a refuse bag
    // IS the liner (user request: "just a trash bag liner should be enough").
    // The mode's policy picks this row for `liner` and drops `cover` entirely,
    // so neither the plan nor the catalog asks for the heavier kit.
    { id: 'suggest-trash-bag-liner', name: 'Trash Bag Liner', icon: '🗑️', layer: 'liner', wt: '20 g', temp: ['any'], act: ['hiking', 'walk'], activityWeather: { hiking: ['rain', 'snow'], walk: ['rain', 'snow'] }, strategies: ['ultralight'], tags: ['waterproof'], weightType: 'carry' }
  ],
  'Essentials': [
    { name: 'Map & Compass',    icon: '🧭', layer: 'nav', wt: '85 g', temp: ['any'], act: ['any'], recommended: true },
    // The PHONE is its own role, not a second Navigation row. Both surfaces
    // project ONE item per (category, layer) — `selectStrategyItems` groups on
    // `category::layer` and the pack's gap-fill keeps one row per layer — so a
    // second `nav` entry would have made the map and the phone compete for one
    // slot and only one of them could ever be advised. `phone` is a base ladder
    // role (REQUIRED); its TIER is demoted to optional in Ultralight by
    // `STRATEGY_CATEGORY_POLICY`, which is why the `recommended` flag below is
    // the only tier statement here.
    { name: 'Mobile Phone',     icon: '📱', layer: 'phone', wt: '220 g', temp: ['any'], act: ['any'], recommended: true },
    // Poles, for the activity that walks with them (user request 2026-12-10).
    // The row is `recommended: true` so a Recommended hike paints the definitive
    // answer; Ultralight still offers one at the lighter weight, because the
    // mode DEMOTES the role (`demoteLayers`) rather than removing it.
    { name: 'Trekking Poles',   icon: '🥾', layer: 'poles', wt: '480 g', temp: ['any'], act: ['hiking'], recommended: true },
    { name: 'UL Carbon Trekking Poles', icon: '🥾', layer: 'poles', wt: '360 g', temp: ['any'], act: ['hiking'], strategies: ['ultralight'] },
    { name: 'First Aid Kit',    icon: '⛑️', layer: 'first', wt: '120 g', temp: ['any'], act: ['any'], recommended: true },
    // Night-out only, because a day trip's plan does not ask for one, so the
    // catalog must not answer with one (the ladder and the catalog read one
    // shape policy — see LAYER_SETS). This row is the pack's old neighbour and
    // kept its gate when the pack moved to its own category. `day-dark` is the
    // day trip whose clock runs into the dark, so it asks for the lamp the
    // plain day shape trims (user request). Flagged `recommended`: a lamp is the
    // definitive answer for the role when the trip asks for the role at all, so
    // the pack paints it as a recommendation rather than as an also-ran that
    // happens to fit (the tier is read off this flag — no catalog entry means
    // the ladder's own word, which for a shape-kept role is the weaker one).
    { name: 'Headlamp',         icon: '🔦', layer: 'light', wt: '60 g', temp: ['any'], act: ['any'], shapes: ['overnight', 'day-dark'], recommended: true },
    { name: 'Repair Kit / Tape', icon: '🩹', layer: 'repair', wt: '45 g', temp: ['any'], act: ['any'] },
    // The sunscreen row wore the 🕶️ emoji, which is the EYE-protection icon:
    // one row claiming to be the other item. Each role carries its own icon, and
    // sunglasses are the CLOTHING accessory row above (`acc`, sun-gated) — this
    // row is the sunscreen role and nothing else.
    { name: 'Sunscreen',        icon: '🧴', layer: 'sun',     wt: '50 g', temp: ['any'], act: ['any'] },
  ],
  'Other': [
    { name: 'Multi-tool',       icon: '🧰', layer: 'Other', wt: '110 g', temp: ['any'], act: ['any'] }
    // A second 'Pack Liner' row used to sit here, UNCONDITIONALLY. The liner's
    // real role is Essentials' `Waterproof Pack Liner` (its own `liner` layer,
    // gated on heavy precipitation), and the classifier files the generic name
    // under that same role too — so any trip advised BOTH: two liner rows for
    // one job, one of them offered in dry weather it was never needed for
    // (user report: "remove as we already have"). One role, one row: the row
    // here would be the second liner, and the engine has no second liner to
    // ask for.
  ]
};

// ─── Catalogue lookup by the name a closet ROW carries ────────────────────
// A row's name is user-owned: the starter list is imported under the name the
// reader sees (`_sampleGearName` in Onboarding_Welcome.html), so a Spanish
// reader owns 'Botines para perro' while the catalogue says 'Dog Booties'.
// Every name→catalogue match (the closet's per-item icon, the pack's row
// category) compared the raw name and therefore missed EVERY seeded row the
// moment it was imported in another language — the row fell back to the
// generic category glyph, which is the exact bug the `_kitIcon` comment
// describes. One resolver, used by all of them, matches either spelling.

/** The flat i18n key an entry's translated name lives under. SAME derivation
 *  as the starter import's `_sampleGearName`, so the two can never drift. */
function suggestNameKey(name) {
  var s = String(name == null ? '' : name).trim();
  if (!s) return '';
  return 'gear.suggest.' + s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

var _suggestNameIdx = null;
var _suggestNameIdxStamp = '';

function _suggestTranslator() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') return window.globalT;
  } catch (_) { /* partial boot — the catalogue name still matches */ }
  return null;
}

/** lowercased name → { catKey, entry } for BOTH spellings. Rebuilt when the
 *  locale or the translator changes, so a flip is picked up without a reload. */
function _suggestNameIndex() {
  var t = _suggestTranslator();
  var locale = '';
  try {
    locale = (typeof window !== 'undefined' && typeof window.tdGetLocale === 'function') ? String(window.tdGetLocale() || '') : '';
  } catch (_) { /* no locale seam */ }
  var stamp = locale + '|' + (t ? 't' : '-');
  if (_suggestNameIdx && stamp === _suggestNameIdxStamp) return _suggestNameIdx;
  var idx = Object.create(null);
  Object.keys(SUGGEST).forEach(function (catKey) {
    (SUGGEST[catKey] || []).forEach(function (entry) {
      if (!entry || !entry.name) return;
      var en = String(entry.name).trim().toLowerCase();
      if (en && !idx[en]) idx[en] = { catKey: catKey, entry: entry };
      if (t) {
        var key = suggestNameKey(entry.name);
        var tr = '';
        try { tr = t(key); } catch (_) { tr = ''; }
        if (tr && tr !== key) {
          var loc = String(tr).trim().toLowerCase();
          if (loc && !idx[loc]) idx[loc] = { catKey: catKey, entry: entry };
        }
      }
    });
  });
  _suggestNameIdx = idx;
  _suggestNameIdxStamp = stamp;
  return idx;
}

/** The catalogue entry a row name came from — the English catalogue name or the
 *  localized name it was imported (or created) under.
 *
 *  @param {string} name
 *  @param {object} [opts] `prefix: true` also accepts a row name that STARTS
 *    with a catalogue name (the pack's 'Rain Pants / Shorts' picks).
 *  @returns {{catKey: string, entry: object}|null}
 */
function catalogEntryForName(name, opts) {
  var want = String(name == null ? '' : name).trim().toLowerCase();
  if (!want) return null;
  var idx = _suggestNameIndex();
  if (idx[want]) return idx[want];
  if (!opts || !opts.prefix) return null;
  var keys = Object.keys(idx).sort(function (a, b) { return b.length - a.length; });
  for (var i = 0; i < keys.length; i++) {
    if (want.indexOf(keys[i]) === 0) return idx[keys[i]];
  }
  return null;
}

// ─── The PACK SPEC a recommendation states about itself ────────────────────
// `isBackpack` / `capacityL` / `comfortWeightG` are the closet's pack columns
// (GearRepository, `gear-items`), so a pack the ENGINE recommends has to carry
// them the same way it carries its weight — otherwise every "add this" dialog
// opened on two empty boxes and the trip bought a pack nobody had described
// (user request 2026-12-02). ONE reader, because the seams that create a closet
// row from a suggestion are several (the optimizer's chip popover, the pack's
// "+ Add to Closet" and its duplicate-confirm path) and a per-surface copy of
// this shape is how the fields would drift apart.
//
// Accepts the catalogue row, or just a NAME (a pack already in the trip, whose
// row was rebuilt from a ghost). Returns a prefill fragment — `null` when the
// row is not a pack, so a caller merges it unconditionally and nothing is
// invented for a non-pack.
// Does a stored SUBCATEGORY name the pack ITSELF?
//
// True only when the token's TAIL is 'Pack' (or the legacy 'Backpack') exactly:
// `Essentials 🧭>Pack` and `Backpack 🎒>Pack` are the pack, while `>Pack Liner`,
// `>Pack Cover` and a Backpack-category row filed `>Other` are not. Returns null
// when the row states no subcategory at all, so a catalogue row (which has none)
// still answers from its own pack flag.
//
// This is the rule the closet's edit dialog already applies to its Pack Specs
// drawer; it lives here too because the pack's own figures are READ from this
// module (user report 2026-12-13: "don't treat this as a backpack, as it is just
// an 'other' subcategory — the real backpack is the one that has the pack
// subcategory. And here it should only show 'pack' items, for knowing the
// capacity": a 26 g waist belt filed Backpack › Other stated a 12 kg comfort
// load).
function _subSaysPack(sub) {
  if (sub == null || sub === '') return null;
  var tokens = Array.isArray(sub) ? sub : String(sub).split(';');
  var stated = false;
  for (var i = 0; i < tokens.length; i++) {
    var raw = String(tokens[i] == null ? '' : tokens[i]).trim();
    if (!raw) continue;
    stated = true;
    var parts = raw.split('>');
    var last = String(parts[parts.length - 1] || '').replace(/[^A-Za-z]/g, '').toLowerCase();
    if (last === 'pack' || last === 'backpack') return true;
  }
  return stated ? false : null;
}

function packSpecFor(rowOrName) {
  var row = rowOrName;
  if (typeof row === 'string') {
    var hit = catalogEntryForName(row);
    row = hit && hit.entry;
  } else if (row && row.name && row.isBackpack !== true
      && row.capacityL == null && row.comfortWeightG == null) {
    // A rebuilt row (a ghost, a plan row) carries only the name: read the spec
    // from the catalogue entry it came from rather than guessing from it.
    var named = catalogEntryForName(row.name);
    if (named && named.entry) row = named.entry;
  }
  if (!row) return null;
  // A row that STATES a subcategory and it is not the pack is a carry item: the
  // Backpack CATEGORY also carries liners, covers and Other accessories, and
  // none of them has a capacity or a comfort load to state.
  if (_subSaysPack(row.subcategory) === false) return null;
  var cap = row.capacityL != null && row.capacityL !== '' && !isNaN(Number(row.capacityL)) ? Number(row.capacityL) : null;
  var comfort = row.comfortWeightG != null && row.comfortWeightG !== '' && !isNaN(Number(row.comfortWeightG)) ? Number(row.comfortWeightG) : null;
  if (row.isBackpack !== true && cap == null && comfort == null) return null;
  var spec = { isBackpack: true };
  if (cap != null) spec.capacityL = cap;
  if (comfort != null) spec.comfortWeightG = comfort;
  return spec;
}

var GearKit = {
  // Name→catalogue lookup that survives a localized import (see above).
  suggestNameKey: suggestNameKey,
  catalogEntryForName: catalogEntryForName,
  // The pack columns a recommended pack states (see above) — merged into every
  // create-dialog prefill built from a suggestion.
  packSpecFor: packSpecFor,
  esc: esc,
  escAttr: escAttr,
  TEMPS: TEMPS,
  TEMP_IDX: TEMP_IDX,
  TEMP_KEY_NORM: TEMP_KEY_NORM,
  TEMP_TOKEN_BY_KEY: TEMP_TOKEN_BY_KEY,
  TEMP_LEGACY: TEMP_LEGACY,
  normTempKey: normTempKey,
  tempByKey: tempByKey,
  sortTempKeys: sortTempKeys,
  tempGradient: tempGradient,
  bandForTemp: bandForTemp,
  tempColorForDisplay: tempColorForDisplay,
  triggerThresholds: triggerThresholds,
  // The sun-condition rule, exported so a surface can gate OWNED sun-only gear
  // on the SAME verdict the ladder and the catalog use (see `isSunOnlyItem`) —
  // a second threshold at the call site is how the two halves drift apart.
  sunProtectionFires: sunProtectionFires,
  triggerBadges: triggerBadges,
  triggerBadgesHtml: triggerBadgesHtml,
  normWeather: normWeather,
  weatherSeverity: weatherSeverity,
  requiredLayersForBand: requiredLayersForBand,
  requiredLayersForMode: requiredLayersForMode,
  tierForReason: tierForReason,
  STRATEGY_CATEGORY_POLICY: STRATEGY_CATEGORY_POLICY,
  STRATEGY_SHAPE_POLICY: STRATEGY_SHAPE_POLICY,
  CONSUMABLE_MODEL: CONSUMABLE_MODEL,
  consumableLoad: consumableLoad,
  suggestFor: suggestFor,
  // The same lookup asked for EVERY band × activity — what a surface renders
  // while its simulator is OFF ("the live simulator is just a filter").
  suggestForComplete: suggestForComplete,
  suggestForEveryShape: suggestForEveryShape,
  strategyPlan: strategyPlan,
  normTripShape: normTripShape,
  suggestMatchesShape: suggestMatchesShape,
  categoryInShape: categoryInShape,
  TIER: TIER,
  isInsulatingGarment: isInsulatingByName,
  wornRoleByName: wornRoleByName,
  consumedRoleByName: consumedRoleByName,
  catalogNameFor: catalogNameFor,
  catalogRouteFor: catalogRouteFor,
  catalogBandsFor: catalogBandsFor,
  sampleSubcategoryFor: sampleSubcategoryFor,
  CATALOG_NAME_ALIASES: CATALOG_NAME_ALIASES,
  // The OTHER shape verdict, beside the category gate above and read by the
  // same caller family: the roles a shape REMOVES from a category it still
  // plans (a day fastpack keeps Cook & Hydration and drops its stove).
  // Exported because a surface that explains what a trip leaves out has to
  // read the same table that removed it — a second list at the call site is
  // how "the rail hides the stove" and "the card says nothing is hidden"
  // become two answers about one trip.
  shapeTrimmedLayers: shapeTrimmedLayers,
  LAYER_LABELS: LAYER_LABELS,
  layerLabel: layerLabel,
  ACT_DISPLAY_ORDER: ACT_DISPLAY_ORDER,
  ACT_BASE_ICONS: ACT_BASE_ICONS,
  ACT_BASE_CLS: ACT_BASE_CLS,
  ACT_ID_LABELS: ACT_ID_LABELS,
  ACT_BASE_COLORS: ACT_BASE_COLORS,
  ACT_SUB_LABELS: ACT_SUB_LABELS,
  ACT_DESCRIPTIONS: ACT_DESCRIPTIONS,
  ACT_ID_NORM: ACT_ID_NORM,
  ACT_TOKEN_BY_KEY: ACT_TOKEN_BY_KEY,
  normActivityId: normActivityId,
  actForCatalog: actForCatalog,
  CATALOG_BASE_ACTIVITY: CATALOG_BASE_ACTIVITY,
  actDisplay: actDisplay,
  actMeta: actMeta,
  actLabels: actLabels,
  anyLabel: anyLabel,
  tempBadgeLabel: tempBadgeLabel,
  actBadgeLabel: actBadgeLabel,
  wtNum: wtNum,
  wtLabel: wtLabel,
  fmtWt: fmtWt,
  KIT_CATS: KIT_CATS,
  isKit: isKit,
  // The ONE declaration of "which axes does this category have" (§14). Read by
  // the optimizer's activity gate and rendered as the §14.2 table by
  // `scripts/gear-axis-profile.mjs`; nothing else may keep a second list.
  categoryAxisProfile: categoryAxisProfile,
  layerFor: layerFor,
  isSunOnlyItem: isSunOnlyItem,
  estimatedWeight: estimatedWeight,
  TYPICAL_LAYER_ESTIMATE: TYPICAL_LAYER_ESTIMATE,
  LAYER_CLASSIFIER: LAYER_CLASSIFIER,
  LAYER_SETS: LAYER_SETS,
  LAYER_SELECTION_POLICY: LAYER_SELECTION_POLICY,
  layerSelectionPolicy: layerSelectionPolicy,
  // The day's dark window (user request): a trip that starts before first
  // light or finishes after last light needs a headlamp, and that is a fact
  // about the CLOCK — not about the shape. Exported so the gear checklist and
  // the Gear Optimizer read one answer instead of each parsing a sunrise.
  DARK_MARGIN_MIN: DARK_MARGIN_MIN,
  timeToMinutes: timeToMinutes,
  minutesToHhmm: minutesToHhmm,
  sunWindowMinutes: sunWindowMinutes,
  tripDarkWindow: tripDarkWindow,
  readTripDarkWindow: readTripDarkWindow,
  strategyCategoryPolicy: strategyCategoryPolicy,
  requiredLayers: requiredLayers,
  splitMulti: splitMulti,
  matchForBandActivity: matchForBandActivity,
  matchForActivity: matchForActivity,
  matchAxes: matchAxes,
  itemAxes: itemAxes,
  ownedSlotAnswer: ownedSlotAnswer,
  tempBandDistance: tempBandDistance,
  withinBandReach: withinBandReach,
  ULTRALIGHT_BAND_REACH: ULTRALIGHT_BAND_REACH,
  selectStrategyItems: selectStrategyItems,
  // ONE pick rule for a layer — the ranking behind `selectStrategyItems`, the
  // optimizer's cells and the pack's strategy weights. Exporting it is what
  // makes "one source of truth" true for SELECTION and not only for the plan.
  pickLayerItem: pickLayerItem,
  isSampleItem: isSampleItem,
  layerRankScore: layerRankScore,
  // ONE pick rule for a layer — `selectStrategyItems`, the optimizer's matrix
  // cells and the pack's strategy weights all ask this (see `pickLayerItem`).
  shelterSystemForBand: shelterSystemForBand,
  // The phone holder / case / charger rule, published so the pack's own
  // classifier reads the SAME predicate instead of keeping a second word list.
  isPhoneAccessoryName: isPhoneAccessoryName,
  SUGGEST: SUGGEST
};

if (typeof window !== 'undefined') {
  window.GearKit = GearKit;
}

export { GearKit };
