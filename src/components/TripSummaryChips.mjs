/**
 * TripSummaryChips.mjs — Canonical trip-summary chip row (shared component).
 * =========================================================================
 * Single source of truth for the "trip summary" pill row reused across the
 * app: Trip Designer hero (#td-hero-chips), Active Trip hero row-2
 * (#at-hero-chips), and the Dashboard hero-meta chips (same .trip-chip
 * visual language). One ordering, one look, one set of formatters.
 *
 * Canonical order mirrors the Trip Designer form sections (Where → What →
 * Who → When), so the chips read top-to-bottom like the form:
 *   location → activity → crew → start → duration
 * Location appears ONLY when the user has entered one (same rule as every
 * other chip: empty values are hidden, the row never shows placeholder
 * pills).
 *
 * Include contract:
 *   - Loaded via `<?!= include('src/components/TripSummaryChips.mjs'); ?>`
 *     in index-shell.html's <script type="module"> block, BEFORE
 *     TripDesignerView.mjs + ActiveTripView.mjs (their hero templates
 *     interpolate CHIP_TEMPLATE at module-eval time).
 *   - No `import`/`export` statements (GAS include-pipeline convention).
 *   - Attaches ONE documented global: window.TripSummaryChips (registered
 *     in scripts/window-namespace-repo-baseline.json).
 *
 * API:
 *   - CHIP_ORDER     — canonical ['location','activity','crew','start','duration']
 *   - CHIP_TEMPLATE  — static markup: one hidden .trip-chip per key
 *   - buildChipList(values) — pure: values → ordered [{key,icon,label}]
 *   - resolveDurationSource(values) — the trip's SHAPE ('overnight') from a
 *     raw draft, whatever spelling it carries
 *   - syncChips(container, values) — idempotent hydrate of a container
 *     holding [data-chip] nodes (reuses nodes, so in-place flash targets
 *     keep working) and hides the row when every chip is empty.
 *   - format* helpers — shared display formatters (dates, durations, crew
 *     size, locations, activity display names).
 *
 * Styling: the .trip-chip pill chrome lives in
 * src/styles/styles/_shared-ui.css (rebuilt into Styles.html via
 * `npm run sync:styles`).
 *
 * Duplication note: this module carries its own tiny formatters (location
 * coords → 2dp, duration → "4h"/"2d", start → "Aug 10") so it stays
 * self-contained — the views keep their legacy equivalents for other call
 * sites. Keep the pairs in sync when one of them changes.
 */
(function () {
  var CHIP_ORDER = ['location', 'activity', 'crew', 'start', 'duration'];

  var ACTIVITY_DISPLAY = {
    walk: 'walk',
    hike: 'hike',
    run: 'trail run',
    cycle: 'bike ride',
    custom: 'adventure'
  };
  var ACTIVITY_KEYS = {
    walk: 'designer.chip.activity.walk',
    hike: 'designer.chip.activity.hike',
    run: 'designer.chip.activity.run',
    cycle: 'designer.chip.activity.cycle',
    custom: 'designer.chip.activity.custom'
  };

  // ─── Shared display formatters ─────────────────────────────────────────
  function formatLocation(value, fallback) {
    if (!value) return fallback || '';
    var s = String(value).trim();
    if (!s) return fallback || '';
    // Raw lat,lon → shorten to 2 decimal places for display.
    var coordMatch = s.match(/^(-?\d{1,2}\.?\d*)\s*,\s*(-?\d{1,3}\.?\d*)\s*$/);
    if (coordMatch) {
      var lat = parseFloat(coordMatch[1]);
      var lon = parseFloat(coordMatch[2]);
      if (!isNaN(lat) && !isNaN(lon)) return lat.toFixed(2) + ', ' + lon.toFixed(2);
    }
    return s;
  }

  function formatActivity(activityId, customName) {
    if (!activityId) return '';
    if (activityId === 'custom') {
      return (customName && String(customName).trim()) ? String(customName).trim() : _chipT(ACTIVITY_KEYS.custom, ACTIVITY_DISPLAY.custom);
    }
    var fb = ACTIVITY_DISPLAY[activityId] || String(activityId);
    return _chipT(ACTIVITY_KEYS[activityId] || '', fb);
  }

  // Localized label lookup with an English fallback (same shape as the other
  // surface-level `_t` helpers). Kept local so this component stays
  // self-contained per its include contract.
  function _chipT(key, fallback, vars) {
    var out = (fallback != null) ? fallback : key;
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var g = window.globalT(key);
        if (typeof g === 'string' && g && g !== key) out = g;
      }
    } catch (_) { /* no dictionary loaded — English stands */ }
    if (vars) {
      for (var k in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, k)) {
          out = String(out).split('{' + k + '}').join(String(vars[k]));
        }
      }
    }
    return out;
  }

  // Crew members, resolved through the CANONICAL store first and the
  // designer's own reader second. Returns null when neither is available —
  // the caller must then fall back to the raw id count rather than guess.
  //
  // Why this component asks for them at all: a crew id list mixes HUMANS with
  // pet companions (CrewPanel files those under `type: 'partner'`, and they
  // carry `prt-*` member ids), and the chip counted every entry. User report:
  // one hiker with a dog read "2 people".
  function readCrewMembers() {
    try {
      if (typeof window !== 'undefined' && window.appDataStore
          && typeof window.appDataStore.getCrewMembers === 'function') {
        var m = window.appDataStore.getCrewMembers();
        if (Array.isArray(m) && m.length) return m;
      }
    } catch (_) { /* store may be unavailable */ }
    try {
      if (typeof window !== 'undefined' && typeof window.tdReadCrewMembers === 'function') {
        var t = window.tdReadCrewMembers();
        if (Array.isArray(t) && t.length) return t;
      }
    } catch (_) { /* designer reader may be unavailable */ }
    return null;
  }

  /** Normalize a crew member's id across shapes (memberId / id / name). */
  function crewMemberId(m) {
    if (!m) return '';
    return String(m.memberId || m.id || m.name || '');
  }

  /** True for a pet companion — the thing that must not count as a person. */
  function isPetMember(m) {
    if (!m) return false;
    if (m.type === 'partner') return true;
    return /^prt[-_]/i.test(crewMemberId(m));
  }

  // How many PEOPLE and how many PET COMPANIONS the crew list contains:
  // `{ humans, pets }`.
  //
  // `members` is injectable for tests; omitted, it resolves the canonical
  // store. A member list we cannot resolve is NOT treated as "no pets" — we
  // fall back to the raw count, which is what the chip always did, so the
  // chip degrades to the old behaviour instead of silently reporting "Solo"
  // for a two-person trip.
  function countCrew(crew, members) {
    var ids = String(crew || '').split(',').map(function (s) { return s.trim(); })
      .filter(function (s) { return !!s; });
    if (!ids.length) return { humans: 0, pets: 0 };
    var list = Array.isArray(members) ? members : readCrewMembers();
    if (!list || !list.length) return { humans: ids.length, pets: 0 };
    var byId = {};
    for (var i = 0; i < list.length; i++) byId[crewMemberId(list[i])] = list[i];
    // A crew entry with no member behind it (an id we cannot resolve) still
    // counts as a person — it came from the user's own selection.
    var humans = 0, pets = 0;
    for (var j = 0; j < ids.length; j++) {
      var m = byId[ids[j]];
      if (m && isPetMember(m)) pets++;
      else humans++;
    }
    return { humans: humans, pets: pets };
  }

  /** How many PEOPLE the crew list contains (the count the icon pluralises on). */
  function countCrewHumans(crew, members) {
    return countCrew(crew, members).humans;
  }

  /** How many PET COMPANIONS the crew list contains (0 when unresolvable). */
  function countCrewPets(crew, members) {
    return countCrew(crew, members).pets;
  }

  // Crew chip label — a plain-text statement of who is in the crew.
  //
  // PETS ARE NOT PEOPLE, AND A COMPANION IS NOT SOLO. Two user reports shape
  // this, and they pull in opposite directions:
  //   1. one hiker with a dog read "2 people" (a pet must not inflate the
  //      PEOPLE count), and
  //   2. one hiker with a pet read "Solo" while the inspector's crew row showed
  //      BOTH of them — the two surfaces disagreed about whether a pet is in
  //      the crew at all.
  // So the label states both halves: "Solo" only ever describes a TRULY solo
  // trip (one person, no companions); otherwise it prints the people count and,
  // when there are companions, a `+ n pet(s)` tail. One person + one dog is
  // "1 person + 1 pet"; two people + a dog is "2 people + 1 pet". A crew list
  // we cannot resolve keeps the raw id count (never a fabricated "Solo").
  //
  // The label is TEXT, never markup. syncChips writes it with textContent, so
  // a formatter that returned HTML here would end up interpolating a raw
  // member name into an attribute. The designer's avatar row is a different
  // surface (and counts its own list, pets included) — it owns its own builder,
  // tdCrewAvatarStackHtml.
  function formatCrew(crew, members) {
    if (!crew) return '';
    var c = countCrew(crew, members);
    if (c.humans <= 0) return '';
    var people = (c.humans === 1)
      ? _chipT('designer.chip.crewPerson', '1 person')
      : _chipT('designer.chip.crewPeople', '{n} people', { n: c.humans });
    if (c.pets <= 0) {
      return (c.humans === 1) ? _chipT('designer.chip.crewSolo', 'Solo') : people;
    }
    var pets = (c.pets === 1)
      ? _chipT('designer.chip.crewPet', '1 pet')
      : _chipT('designer.chip.crewPets', '{n} pets', { n: c.pets });
    return _chipT('designer.chip.crewWithPets', '{people} + {pets}', { people: people, pets: pets });
  }

  function _chipLocale() {
    try {
      var l = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
      return l === 'es' ? 'es-ES' : 'en-US';
    } catch (_) { return 'en-US'; }
  }
  function _fmtMonthDay(d) {
    try {
      var s = d.toLocaleDateString(_chipLocale(), { month: 'short', day: 'numeric' });
      // normalize spaces and remove periods in some locales for compactness
      return String(s || '').replace(/\./g, '').replace(/\s+/g, ' ').trim();
    } catch (_) {
      var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return MONTHS[d.getMonth()] + ' ' + d.getDate();
    }
  }

  function formatStart(value) {
    if (!value) return '';
    try {
      var d = new Date(value);
      if (isNaN(d.getTime())) return String(value);
      return _fmtMonthDay(d);
    } catch (_) { return String(value); }
  }

  // Build the end date for range display. durationDays may be fractional
  // (e.g. 1.5) or < 1 for quick trips. The returned Date is the last full
  // day of the trip = start + (ceil(durationDays) - 1) days. Returns null
  // when durationDays is missing/invalid.
  function tripEndStart(value, durationDays) {
    if (!value || typeof durationDays !== 'number' || durationDays <= 0) return null;
    var d = new Date(value);
    if (isNaN(d.getTime())) return null;
    var days = Math.max(1, Math.ceil(durationDays));
    var end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (days - 1));
    return end;
  }

  // "Aug 23" for a single-day/quick trip, otherwise the range
  // "Aug 23 – Aug 25". When end lands on the same day as start, collapses
  // back to just the start date.
  function formatStartRange(value, durationDays) {
    if (!value) return '';
    var s = formatStart(value);
    var end = tripEndStart(value, durationDays);
    if (!end) return s;
    var start = new Date(value);
    var sameDay = start.getFullYear() === end.getFullYear() &&
      start.getMonth() === end.getMonth() && start.getDate() === end.getDate();
    if (sameDay) return s;
    // Range that crosses into the next month keeps its own month prefix
    // ("Aug 30 – Sep 1"); otherwise just the day ("Aug 23 – Aug 25" →
    // render as "Aug 23 – 25").
    if (end.getMonth() !== start.getMonth() || end.getFullYear() !== start.getFullYear()) {
      return s + ' – ' + _fmtMonthDay(end);
    }
    return s + ' – ' + end.getDate();
  }

  // Pretty Day + Time badge for the trip-name heroes (Trip Designer header
  // + Active Trip hero — same surface both places, user request). Returns
  // { day, time } or null. Day reads Today/Tomorrow when adjacent, else
  // "Sat, Aug 14"; time is a friendly 12-hour clock ("6:00 AM").
  function formatStartBadge(value) {
    if (!value) return null;
    try {
      var d = new Date(value);
      if (isNaN(d.getTime())) return null;
      var now = new Date();
      var dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      var dStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      var diffDays = Math.round((dStart - dayStart) / 86400000);
      var day;
      var loc = _chipLocale();
      if (diffDays === 0) day = _chipT('widget.forecast.today', 'Today');
      else if (diffDays === 1) day = _chipT('widget.common.tomorrow', 'Tomorrow');
      else {
        try { day = d.toLocaleDateString(loc, { weekday: 'short', month: 'short', day: 'numeric' }).replace(/\./g, ''); }
        catch (_) {
          var wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
          var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          day = wd + ', ' + months[d.getMonth()] + ' ' + d.getDate();
        }
      }
      var time = '';
      try {
        var tf = (typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null;
        if (tf && typeof tf.formatClock === 'function') time = tf.formatClock(d.getTime()) || '';
        else time = d.toLocaleTimeString(loc, { hour: 'numeric', minute: '2-digit' });
      } catch (_) {
        try { time = d.toLocaleTimeString(loc, { hour: 'numeric', minute: '2-digit' }); }
        catch (_) {
          var h = d.getHours();
          var ampm = h >= 12 ? 'PM' : 'AM';
          var h12 = h % 12 || 12;
          var mins = String(d.getMinutes()).padStart(2, '0');
          time = h12 + ':' + mins + ' ' + ampm;
        }
      }
      return { day: day, time: time };
    } catch (_) { return null; }
  }

  // Duration formatter — the ONE trip-length vocabulary for every surface that
  // states how long a trip is (this chip row, the Trip Designer's summary row
  // and its trip-preview sentence, which delegate here through
  // tdFormatDuration). HOURS below a day, whole DAYS above it: a raw fractional
  // day count is a stored number, not copy. An overnight plan whose sunrise
  // lands 25h out printed "1.06d" and a picker-confirmed 54h trip printed
  // "2.24d" (user request: "do not say 1.06d … we need a better format").
  //
  // The day count is the same one the trip's END date derives from —
  // tdTripEndDate takes Math.round of the length as the trip's calendar-day
  // count — so a surface can never state a length and an ending that disagree
  // about how many days the trip has.
  //
  // (This used to delegate to TripMapPreviewCard.formatDuration, which that
  // component does not expose — the check never passed and every caller got the
  // inline fallback, so the "shared vocabulary" it documented was one copy.)
  function formatDuration(days) {
    if (typeof days !== 'number' || !isFinite(days) || days <= 0) return '';
    if (days < 1) return Math.round(days * 24) + _chipT('designer.chip.durationHourUnit', 'h');
    var whole = Math.round(days);
    return whole === 1
      ? _chipT('designer.chip.durationDay', '1 day')
      : _chipT('designer.chip.durationDays', '{n} days', { n: whole });
  }

  // Trip-type label + icon for the duration chip (mirrors the Trip
  // Designer's tdDurationLabel / type icons so every surface reads the same
  // vocabulary). When present, the duration chip renders the combined
  // '⛺ 2-Day Trip · 2d' green type chip instead of the plain '⏱ 2d' pill.
  /** `statesLength` is the flag the caller reads to decide whether the
   *  duration tail would be a REPEAT — a property of the LABEL, never of the
   *  number: 'Day Trip' means one day and '2-Day Trip' two, while 'Quick Trip'
   *  (hours), 'Multi-Day Trek' and 'Extended Trek' say nothing about how long
   *  the trip is, so there the tail is the only length on the pill. Testing the
   *  label for a digit got that wrong for 'Day Trip' — the one label that counts
   *  in words. */
  /** The trip's SHAPE — 'overnight' when the plan crosses the night.
   *
   *  An overnight plan keeps a FRACTIONAL durationDays (the distance from its
   *  start to tomorrow's sunrise), so it is < 1 by definition and the length
   *  ladder below can only ever answer "Quick Trip" for it. The shape
   *  therefore travels WITH the trip, and this function is its ONE reader:
   *  every caller passes the raw draft fields and this decides, so no surface
   *  can forget a spelling (user report: the Dashboard hero chip read
   *  "⚡ Quick Trip · 14h" for an overnight plan because it passed the length
   *  but not the shape).
   *
   *  Recognised spellings: the designer's own `durationSource`, plus the
   *  app-wide aliases the other overnight readers switch on (`tripType`,
   *  `duration`, `isOvernight`, `stayOvernight`, `overnight`).
   *
   *  COMPATIBILITY: a draft saved before the shape field existed carries no
   *  marker at all, and the only answer left is the wrong one. Those are
   *  resolved from the trip's own window (crossesMidnightIntoMorning). */
  function resolveDurationSource(values) {
    if (!values || typeof values !== 'object') return '';
    if (values.durationSource === 'overnight' || values.tripType === 'overnight'
        || values.duration === 'overnight' || values.isOvernight || values.stayOvernight
        || values.overnight) {
      return 'overnight';
    }
    if (values.durationSource) return values.durationSource;
    return crossesMidnightIntoMorning(values) ? 'overnight' : '';
  }

  /** Does this SUB-DAY plan end in the morning of a LATER calendar day?
   *
   *  The overnight shape is "out this evening, back at tomorrow's sunrise", so
   *  that is what this tests: a fractional duration (< 1 day, the only range
   *  the length ladder gets wrong) whose end lands on a later date in the
   *  04:00–12:00 band. The band matters — a 22:30 three-hour loop finishes at
   *  01:30, which is late, not a camp; a 2–3h evening loop finishes the same
   *  day and never enters here at all. */
  function crossesMidnightIntoMorning(values) {
    var days = (typeof values.durationDays === 'number') ? values.durationDays : parseFloat(values.durationDays);
    if (!isFinite(days) || days <= 0 || days >= 1) return false;
    if (!values.startDate) return false;
    var start = new Date(values.startDate);
    if (isNaN(start.getTime())) return false;
    var end = new Date(start.getTime() + Math.round(days * 1440) * 60000);
    var sameDay = end.getFullYear() === start.getFullYear()
      && end.getMonth() === start.getMonth() && end.getDate() === start.getDate();
    if (sameDay) return false;
    var h = end.getHours();
    return h >= 4 && h < 12;
  }

  // A TINTED STROKE MARK for a chip icon (the shared "stroke svgs and tint"
  // rule). The icon slot accepts innerHTML, so the tint rides an aria-hidden
  // wrapper and the chip's LABEL stays the only text. When the registry has
  // no such glyph the helper returns '' and the caller's own emoji fallback
  // answers — an icon slot must never end up blank because a mark is missing.
  //
  // This helper was CALLED here (overnight moon, rel clock) before it existed,
  // so every syncChips() threw and took its callers with it: tdRefreshCompletion
  // → tdApplyStartISO aborted mid-mount, which is why starting a trip right
  // away could deploy without the start location the form was showing.
  function _tintedSvg(name, tint) {
    var svg = '';
    try {
      svg = (typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS[name]) || '';
    } catch (_) { svg = ''; }
    if (!svg) return '';
    return '<span class="trip-chip-ico-tint" aria-hidden="true"'
      + (tint ? ' style="color:' + tint + '"' : '') + '>' + svg + '</span>';
  }

  // ── Trip NAME ───────────────────────────────────────────────────────────
  // ONE naming rule for BOTH heroes (user request 2026-11-18): the Dashboard
  // hero and the Active Trip hero must name one trip the same way. It lives
  // here, beside the other hero formatters, so neither view can grow a second
  // rule (the Active Trip used to append "→ destination" locally).
  //
  // The no-server-geocoder marker is storage noise, not part of a name.
  function _heroFriendlyName(value) {
    return String(value == null ? '' : value)
      .replace(/\(\s*no-server-geocoder\s*\)/gi, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/\(\s*\)/g, '')
      .trim();
  }

  // Bare coordinates are a location, not a name — but a hero may have to show
  // one, so round it through the SAME parser every other surface reads.
  function _heroLocationText(value) {
    if (!value || typeof value !== 'string') return value;
    var s = String(value).trim();
    if (!s) return s;
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    var pair = (RU && typeof RU.coordinatePair === 'function') ? RU.coordinatePair(s) : null;
    return pair ? (pair.lat.toFixed(2) + ', ' + pair.lon.toFixed(2)) : s;
  }

  function _heroLocaleIsEs(locale) {
    if (locale === 'es') return true;
    if (locale === 'en') return false;
    try {
      var l = (typeof window !== 'undefined' && window.localStorage)
        ? (window.localStorage.getItem('td_locale') || 'en') : 'en';
      return String(l).toLowerCase().indexOf('es') === 0;
    } catch (_) { return false; }
  }

  /** The trip's display name: the name set on the trip, else the friendly
   *  origin, else the destination, else the activity, else a generic
   *  "Your trip". A value with no letters at all (bare coordinates, an emoji)
   *  is not a name — the user's home label answers, the dashboard's long-
   *  standing behaviour. Both heroes call this; nothing else may compose a
   *  trip name for a hero. */
  function resolveHeroTripName(draft, locale) {
    var d = (draft && typeof draft === 'object') ? draft : {};
    var es = _heroLocaleIsEs(locale);
    var generic = es ? 'Tu viaje' : 'Your trip';
    var name = _heroFriendlyName(
      d.tripName || d.originName || _heroLocationText(d.origin) || d.destinationName
      || _heroLocationText(d.destination) || d.activity || generic
    ) || generic;
    if (!/[A-Za-z\u00C0-\u024F]/.test(name)) {
      try {
        var store = (typeof window !== 'undefined') ? window.globalLocationStore : null;
        if (store && typeof store.homeLabel === 'function') {
          var home = store.homeLabel({ fallback: 'Home' });
          if (home) name = String(home);
        }
      } catch (_) { /* no store — the resolved text stands */ }
    }
    return name;
  }

  function formatDurationType(days, durationSource) {
    // An OVERNIGHT plan is a SHAPE, not a length. Its stored fraction is the
    // distance to tomorrow's sunrise, so it is < 1 by definition — read as a
    // number alone, every overnight trip was labelled "Quick Trip · 14h"
    // (user report: "I created a trip with the when option 'overnight' but it
    // says Quick Trip"). The shape travels with the trip as durationSource,
    // the same signal the designer's When pill labels through
    // (tdDurationLabel). Checked BEFORE the length ladder, because the whole
    // point is that the length cannot answer this question.
    if (durationSource === 'overnight') {
      var ovLabel = _chipT('designer.when.duration.overnight', 'Overnight');
      ovLabel = String(ovLabel || 'Overnight').replace(/^\s*🌙\s*/u, '');
      return { icon: '🌙', iconHtml: _tintedSvg('svgMoon', '#a78bfa') || '🌙', label: ovLabel, statesLength: false };
    }
    if (typeof days !== 'number' || days <= 0) return null;
    if (days < 1) return { icon: '⚡', label: _chipT('designer.chip.tripType.quick', 'Quick Trip'), statesLength: false };
    if (days <= 1) return { icon: '🥾', label: _chipT('designer.chip.tripType.day', 'Day Trip'), statesLength: true };
    if (days <= 2) return { icon: '⛺', label: _chipT('designer.chip.tripType.twoDay', '2-Day Trip'), statesLength: true };
    if (days <= 4) return { icon: '🏔️', label: _chipT('designer.chip.tripType.multiDay', 'Multi-Day Trek'), statesLength: false };
    return { icon: '🧭', label: _chipT('designer.chip.tripType.extended', 'Extended Trek'), statesLength: false };
  }

  /** Build the ordered chip list for the present values.
   *  values: { location, activity, customActivityName, crew, startDate,
   *            durationDays, activityIcon?, durationType?, durationSource?,
   *            roundTrip? }
   *  `durationSource` is the trip's SHAPE ('overnight' crosses the night);
   *  it wins over the numeric ladder, which cannot express it.
   *  When values.durationType is truthy the duration chip becomes the
   *  combined trip-type + duration chip ('⛺ 2-Day Trip · 2d', green) —
   *  the same treatment the Trip Designer's When pill uses.
   *  Returns [{ key, icon, label, typeClass? }] in canonical order, present
   *  values only. */
  function buildChipList(values) {
    values = values || {};
    var out = [];
    for (var i = 0; i < CHIP_ORDER.length; i++) {
      var key = CHIP_ORDER[i];
      var item = null;
      if (key === 'location') {
        var loc = formatLocation(values.location);
        if (loc) item = { key: key, icon: '📍', label: loc };
      } else if (key === 'activity') {
        var act = formatActivity(values.activity, values.customActivityName);
        if (act) {
          var actIcon = values.activityIcon || '';
          if (!actIcon) {
            try {
              var gk = (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null;
              var actId = values.activity ? String(values.activity).toLowerCase().trim() : '';
              if (gk && typeof gk.actMeta === 'function' && actId) {
                var meta = gk.actMeta(actId);
                if (meta && meta.icon) actIcon = meta.icon;
              } else if (gk && gk.ACT_BASE_ICONS && gk.ACT_BASE_ICONS[actId]) {
                actIcon = gk.ACT_BASE_ICONS[actId];
              }
            } catch (_) {}
          }
          item = { key: key, icon: actIcon || '🏔️', label: act };
        }
      } else if (key === 'crew') {
        var crew = formatCrew(values.crew, values._crewMembers);
        if (crew) {
          // ONE resolution feeds both halves: the icon pluralises on the SAME
          // count as the label (the human count, never the raw id list), so a
          // pet companion can never make a one-person chip wear the group 👥.
          var crewCount = countCrew(values.crew, values._crewMembers);
          item = { key: key, icon: crewCount.humans > 1 ? '👥' : '👤', label: crew };
          // User request: a SOLO crew chip wears the robot SVG (Trip Dialer
          // brand) instead of the 👤 emoji. "Solo" now means what it says — one
          // person and no companions (see formatCrew) — so the brand glyph
          // rides that same state and a trip with a dog or a partner shows the
          // person icon beside its "1 person + 1 pet" label instead.
          if (crewCount.humans === 1 && crewCount.pets === 0) {
            item.iconHtml = '<img class="trip-chip-ico-img" src="assets/svg/robot.svg" alt="" draggable="false">';
          }
        }
      } else if (key === 'start') {
        var start = formatStartRange(values.startDate, values.durationDays);
        if (start) item = { key: key, icon: '📅', label: start };
      } else if (key === 'duration') {
        var dur = formatDuration(values.durationDays);
        // A ROUND TRIP IS A FACT ABOUT THE PLAN, not just a route detail: the
        // chip states it beside the length, because 'Quick Trip · 2h' otherwise
        // reads as a there-and-back two hours (user request 2026-11-17). The
        // word is the SAME key the Where shape chip uses, so the trip summary
        // and the shape control can never translate it differently.
        var roundTripTail = values.roundTrip
          ? ' \u00B7 ' + _chipT('designer.where.shape.roundTrip', 'Round trip')
          : '';
        if (dur && values.durationType) {
          var type = formatDurationType(values.durationDays, resolveDurationSource(values));
          // The combined chip is type + length, but the type LABEL sometimes
          // already states the length: '2-Day Trip · 2d' and 'Day Trip · 1d'
          // said the same thing twice (user report). Those two drop the
          // redundant tail; the labels that carry no length of their own
          // ('Quick Trip' = hours, 'Multi-Day Trek' / 'Extended Trek') keep it,
          // because there the tail is the only length on the pill. The
          // vocabulary answers the question itself (statesLength) instead of the
          // caller guessing from the text.
          var labelAlreadyCounts = !!type && type.statesLength === true;
          item = {
            key: key,
            icon: type ? type.icon : '⏱',
            label: (type ? (labelAlreadyCounts ? type.label : type.label + ' · ' + dur) : dur) + roundTripTail,
            typeClass: true
          };
        } else if (dur) {
          item = { key: key, icon: '⏱', label: dur + roundTripTail };
        }
      }
      if (item) out.push(item);
    }
    // Optional relative-departure chip ('SOON' / 'in 3h' / 'tomorrow' /
    // 'in 5d' — the same vocabulary as the Trip Designer When pill's
    // ⏳ chip). Only rendered when the surface passes values.rel; the
    // canonical CHIP_ORDER stays the five Where → Who → When keys.
    if (values.rel) {
      out.push({ key: 'rel', icon: '⏳', label: String(values.rel), relClass: true });
    }
    return out;
  }

  // Static markup — one hidden .trip-chip per canonical key. Surfaces
  // embed CHIP_TEMPLATE (or an equivalent static row) so syncChips can
  // hydrate in place without re-creating nodes.
  // Glyph → stroke icon for the canonical chip marks. These sat in a 12px chip
  // as font glyphs; an emoji-only codepoint (📅 U+1F4C5, 📍, 👤) needs a font
  // that carries it, and a machine without one answers with the boxed hex code
  // the calendar chip showed ("01F 4C5" — user report). `UL_ICONS.svg*` is a
  // drawing, so no font stack can substitute a hex box for it. The emoji stays
  // as a fallback for the window before the icon kit has loaded.
  var CHIP_GLYPH_TO_SVG = { '📍': 'svgPin', '👤': 'svgUser', '📅': 'svgCalendar', '⏱': 'svgClock', '⏳': 'svgClock' };
  function _chipSvg(name) {
    var kit = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    return kit[name] || '';
  }

  var CHIP_TEMPLATE = (function () {
    var icons = {
      location: _chipSvg('svgPin') || '📍',
      activity: '🏔️',
      crew: _chipSvg('svgUser') || '👤',
      start: _chipSvg('svgCalendar') || '📅',
      duration: _chipSvg('svgClock') || '⏱'
    };
    var s = '';
    for (var i = 0; i < CHIP_ORDER.length; i++) {
      var key = CHIP_ORDER[i];
      s += '<span class="trip-chip" data-chip="' + key + '" hidden>' +
        '<span class="trip-chip-ico" aria-hidden="true">' + icons[key] + '</span>' +
        '<span class="trip-chip-txt"></span>' +
        '</span>';
    }
    // Optional rel chip (hidden until a surface passes values.rel).
    s += '<span class="trip-chip td-rng-chip td-rng-rel" data-chip="rel" hidden>' +
      '<span class="trip-chip-ico" aria-hidden="true">' + (_chipSvg('svgClock') || '⏳') + '</span>' +
      '<span class="trip-chip-txt"></span>' +
      '</span>';
    return s;
  })();

  /** Idempotent hydrate: for each canonical key, update the matching
   *  [data-chip] node in the container (text + icon + hidden), then hide
   *  the whole row when every chip is empty. Only touches nodes that exist
   *  (surfaces render CHIP_TEMPLATE, so all five are present). */
  function syncChips(container, values) {
    if (!container) return;
    var list = buildChipList(values);
    var visible = 0;
    for (var i = 0; i < CHIP_ORDER.length; i++) {
      var key = CHIP_ORDER[i];
      var chip = container.querySelector('[data-chip="' + key + '"]');
      if (!chip) continue;
      var item = null;
      for (var j = 0; j < list.length; j++) {
        if (list[j].key === key) { item = list[j]; break; }
      }
      if (item) {
        var ico = chip.querySelector('.trip-chip-ico');
        if (ico) {
          // Image / inline-SVG icons (the Trip Dialer robot for a solo crew,
          // and every canonical mark) go through innerHTML; a plain glyph the
          // vocabulary has no SVG for keeps the textContent path.
          var svgName = item.iconHtml ? '' : CHIP_GLYPH_TO_SVG[item.icon];
          var icoHtml = item.iconHtml || (svgName ? _chipSvg(svgName) : '');
          if (icoHtml) {
            if (ico.innerHTML !== undefined) ico.innerHTML = icoHtml;
            else if (ico.textContent !== undefined) ico.textContent = item.icon;
          } else if (ico.textContent !== undefined) {
            ico.textContent = item.icon;
          }
          // A text-only chip (the icon lives in the LABEL, e.g. the overnight
          // 🌙) hides the slot: .trip-chip is inline-flex with a 4px gap, so
          // an empty span still pushed the label off by a gap-width.
          if (ico.hidden !== undefined) ico.hidden = !(item.icon || item.iconHtml);
        }
        var txt = chip.querySelector('.trip-chip-txt');
        if (txt && txt.textContent !== undefined) txt.textContent = item.label;
        // Combined trip-type + duration chip (green): the duration chip
        // carries the td-rng-type treatment, mirroring the designer's When
        // pill. Removed when the type is absent so a re-sync back to a
        // plain duration pill never leaves a stale class behind.
        if (chip.classList) {
          if (item.typeClass) chip.classList.add('td-rng-chip', 'td-rng-type');
          else chip.classList.remove('td-rng-chip', 'td-rng-type');
        }
        chip.hidden = false;
        visible++;
      } else {
        chip.hidden = true;
      }
    }
    // Optional rel chip: hydrated when values.rel is present (same
    // ⏳ vocabulary as the When pill), hidden + class-stripped otherwise.
    var relChip = container.querySelector('[data-chip="rel"]');
    if (relChip) {
      var relItem = null;
      for (var r = 0; r < list.length; r++) {
        if (list[r].key === 'rel') { relItem = list[r]; break; }
      }
      if (relItem) {
        var relIco = relChip.querySelector('.trip-chip-ico');
        var relHtml = relItem.iconHtml || _tintedSvg('svgClock', '#94a3b8') || relItem.icon || '';
        if (relIco) {
          if (relHtml && relIco.innerHTML !== undefined) relIco.innerHTML = relHtml;
          else if (relIco.textContent !== undefined) relIco.textContent = relItem.icon;
        }
        var relTxt = relChip.querySelector('.trip-chip-txt');
        if (relTxt && relTxt.textContent !== undefined) relTxt.textContent = relItem.label;
        relChip.hidden = false;
        visible++;
      } else {
        relChip.hidden = true;
      }
    }
    // Hide the row entirely when nothing is set (no placeholder pills).
    if (container.style) container.style.display = visible ? '' : 'none';
  }

  // ─── Shared hero subline (one source of truth) ─────────────────────────
  // The one-line status under BOTH trip heroes: the Dashboard hero's
  // `[data-bind="hero-sub"]` and the Active Trip hero's `.ha-sub`. It reads
  // the daylight window at the trip's coordinates, the remaining length, and
  // the route — so the two heroes cannot state different numbers for one trip
  // (user report 2026-11-18: the Active Trip hero was missing
  // "☀️ 4h 30m of daylight left · Ciudad Real, ES → Ermita…").
  //
  // The route states the trip's SHAPE: a one-way plan reads `A → B`, a round
  // trip `A ↔ B` (out and back is one leg, not two different destinations).
  // Before the planned start it falls back to a countdown.

  /** Strip the internal no-server-geocoder marker from a displayed name. */
  function _stripMarker(value) {
    return String(value == null ? '' : value)
      .replace(/\(\s*no-server-geocoder\s*\)/gi, '')
      .replace(/\s{2,}/g, ' ').replace(/\(\s*\)/g, '').trim();
  }

  /** The plan's route as TEXT: "A → B", or "A ↔ B" for a round trip. */
  function formatHeroRoute(values) {
    values = values || {};
    var from = formatLocation(_stripMarker(values.originName || values.origin));
    var to = formatLocation(_stripMarker(values.destinationName || values.destination));
    if (from && to) return from + (values.roundTrip ? ' \u2194 ' : ' \u2192 ') + to;
    return from || to;
  }

  /** "Xh Ym" — the daylight window's unit vocabulary. */
  function _fmtSpan(mins) {
    mins = Math.max(0, Math.round(mins));
    var h = Math.floor(mins / 60), m = mins % 60;
    return (h > 0 ? h + 'h ' : '') + m + 'm';
  }

  /** Sunrise/sunset minutes for `now`, then the daylight summary.
   *  Returns { phase, daylightLeft, until } or null. The canonical solar
   *  calculator is TripTimeAdvisor.sunTimesFor; the inline formula is the
   *  partial-boot fallback (a solar-time answer reads ~2h early). */
  function daylightFor(lat, lon, now) {
    if (typeof lat !== 'number' || typeof lon !== 'number' || !isFinite(lat) || !isFinite(lon)) return null;
    // Duck-typed, not `instanceof`: the vm test sandbox and the page can hold
    // different Date realms, and an `instanceof` check silently replaced the
    // caller's clock with the wall clock.
    now = (now && typeof now.getTime === 'function') ? new Date(now.getTime()) : new Date();
    try {
      var sr, ss;
      var advisor = (typeof window !== 'undefined' && window.TripTimeAdvisor) || null;
      var shared = (advisor && typeof advisor.sunTimesFor === 'function')
        ? advisor.sunTimesFor(lat, lon, now) : null;
      if (shared && shared.sunrise != null && shared.sunset != null) {
        sr = shared.sunrise; ss = shared.sunset;
      } else {
        var rad = Math.PI / 180;
        var dayOfYear = (advisor && typeof advisor.dayOfYear === 'function')
          ? advisor.dayOfYear(now)
          : Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 86400000);
        var decl = -23.45 * Math.cos(rad * 360 / 365 * (dayOfYear + 10));
        var cosHA = -Math.tan(lat * rad) * Math.tan(decl * rad);
        var haHours = cosHA < -1 ? 0 : (cosHA > 1 ? 12 : Math.acos(cosHA) / rad / 15);
        var tzOffset = -now.getTimezoneOffset() / 60;
        var sunriseH = 12 - haHours + (tzOffset - lon / 15);
        var sunsetH = 12 + haHours + (tzOffset - lon / 15);
        var toMin = function (h) {
          var x = h; while (x < 0) x += 24; while (x >= 24) x -= 24;
          return Math.round(x * 60);
        };
        sr = toMin(sunriseH); ss = toMin(sunsetH);
      }
      var nowMin = now.getHours() * 60 + now.getMinutes();
      if (nowMin >= sr && nowMin <= ss) {
        return { phase: 'day', daylightLeft: _fmtSpan(ss - nowMin), until: _fmtSpan(ss - nowMin) };
      }
      if (nowMin < sr) {
        return { phase: 'pre-dawn', daylightLeft: _fmtSpan(ss - sr), until: _fmtSpan(sr - nowMin) };
      }
      return { phase: 'night', daylightLeft: _fmtSpan(sr + 1440 - ss), until: _fmtSpan(sr + 1440 - nowMin) };
    } catch (_) { return null; }
  }

  /** Where the daylight line is measured: explicit coords, else the trip's
   *  own end coordinates, else the home base. The PARSE stays with
   *  RouteUiHelpers.coordinatePair (audit:coordinate-pair-ownership) — this
   *  builder adds no second parser. */
  function _sublineCoords(values, opts) {
    if (opts && typeof opts.lat === 'number' && typeof opts.lon === 'number'
        && isFinite(opts.lat) && isFinite(opts.lon)) {
      return { lat: opts.lat, lon: opts.lon };
    }
    var raw = [values && values.origin, values && values.destination];
    try {
      var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
      if (RU && typeof RU.coordinatePair === 'function') {
        for (var i = 0; i < raw.length; i++) {
          var pair = raw[i] ? RU.coordinatePair(String(raw[i])) : null;
          if (pair && isFinite(pair.lat) && isFinite(pair.lon)) return { lat: pair.lat, lon: pair.lon };
        }
      }
    } catch (_) { /* no resolver — fall through to the home base */ }
    try {
      var store = (typeof window !== 'undefined' && window.globalLocationStore) || null;
      if (store && typeof store.getHomeLocationFlat === 'function') {
        var home = store.getHomeLocationFlat();
        if (home && typeof home.lat === 'number' && typeof home.lon === 'number') {
          return { lat: home.lat, lon: home.lon };
        }
      }
    } catch (_) { /* no home location — no daylight line */ }
    return null;
  }

  /** A trip LENGTH as copy — days plus the hours a fraction carries (an
   *  overnight plan stores a fraction, and printing it raw reads "6.59"). */
  function _lengthLabel(days) {
    if (typeof days !== 'number' || !isFinite(days) || days <= 0) return '';
    var whole = Math.floor(days);
    var hours = Math.round((days - whole) * 24);
    if (hours >= 24) { whole += 1; hours -= 24; }
    if (whole <= 0) return Math.round(days * 24) + 'h';
    var dayWord = (whole === 1)
      ? ('1 ' + _chipT('dashboard.hero.day', 'day'))
      : (whole + ' ' + _chipT('dashboard.hero.days', 'days'));
    return hours > 0 ? dayWord + ' ' + hours + 'h' : dayWord;
  }

  /** Countdown copy for a trip that has not started: 3d 5h / 2h 15m / 4m. */
  function _heroCountdown(secs) {
    secs = Math.max(0, Math.floor(secs));
    var d = Math.floor(secs / 86400);
    var h = Math.floor((secs % 86400) / 3600);
    var m = Math.floor((secs % 3600) / 60);
    if (d > 0) return d + 'd ' + h + 'h';
    if (h > 0) return h + 'h ' + m + 'm';
    if (m > 0) return m + 'm';
    return '<1m';
  }

  function _heroEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  var HERO_SUB_ICON_FALLBACK = {
    svgSun: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<circle cx="12" cy="12" r="4"></circle>'
      + '<path d="M12 2.5v2.5"></path><path d="M12 19v2.5"></path>'
      + '<path d="M4.93 4.93l1.77 1.77"></path><path d="M17.3 17.3l1.77 1.77"></path>'
      + '<path d="M2.5 12h2.5"></path><path d="M19 12h2.5"></path>'
      + '<path d="M4.93 19.07l1.77-1.77"></path><path d="M17.3 6.7l1.77-1.77"></path></svg>',
    svgSunrise: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="#fbbf24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M3 18h18"></path><path d="M7 18a5 5 0 0 1 10 0"></path><path d="M12 3v5"></path><path d="M5.5 10.5 7.2 12.2"></path><path d="M18.5 10.5 16.8 12.2"></path></svg>',
    svgMoon: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"></path></svg>',
    svgClock: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<circle cx="12" cy="12" r="8.5"></circle><path d="M12 7.5V12l3 2"></path></svg>',
    svgMountain: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M2 19h20"></path><path d="M9.5 18.5 14 9l4.5 9.5"></path><path d="M4.5 18.5 8 12l1.6 2.7"></path></svg>',
    svgFlag: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M5 21V4"></path><path d="M5 4h14l-3 4.5 3 4.5H5z"></path></svg>',
    svgRepeat: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M17 2l3 3-3 3"></path><path d="M20 5H8a4 4 0 0 0-4 4v1"></path>'
      + '<path d="M7 22l-3-3 3-3"></path><path d="M4 19h12a4 4 0 0 0 4-4v-1"></path></svg>'
  };

  function _heroSubIcon(name, tint) {
    var svg = '';
    try {
      svg = (typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS[name]) || HERO_SUB_ICON_FALLBACK[name] || '';
    } catch (_) {
      svg = HERO_SUB_ICON_FALLBACK[name] || '';
    }
    if (!svg) return '';
    var wrap = '<span class="trip-chip-ico-tint" aria-hidden="true"'
      + (tint ? ' style="color:' + tint + '"' : '') + '>' + svg + '</span>';
    return wrap
      .replace('class="trip-chip-ico-tint"', 'class="trip-chip-ico-tint at-hero-sub-ico"')
      .replace(' style="color:', ' style="display:inline-flex;align-items:center;vertical-align:-0.125em;margin-right:0.3em;color:');
  }

  /** The hero status line: daylight (or countdown / remaining length) + route.
   *  values: the draft the hero already holds (origin, originName,
   *  destination, destinationName, roundTrip, startDate, durationDays,
   *  todayDay). opts: { now, lat, lon, locale }.
   *  Returns safe HTML (tinted stroke SVG icons + escaped text). */
  function buildHeroSubline(values, opts) {
    values = values || {};
    opts = opts || {};
    var now = (opts.now && typeof opts.now.getTime === 'function') ? new Date(opts.now.getTime()) : new Date();
    var coords = _sublineCoords(values, opts);
    var sun = coords ? daylightFor(coords.lat, coords.lon, now) : null;
    var startMs = NaN;
    try {
      if (values.startDate) {
        var parsed = new Date(values.startDate);
        if (!isNaN(parsed.getTime())) startMs = parsed.getTime();
      }
    } catch (_) { /* unparseable start — no countdown */ }
    var dur = (typeof values.durationDays === 'number' && values.durationDays > 0) ? values.durationDays : NaN;
    var shortHours = (!isNaN(dur) && dur < 1) ? Math.max(1, Math.round(dur * 24)) : null;
    var dayNum = NaN;
    if (typeof values.todayDay === 'number' && values.todayDay > 0) {
      dayNum = values.todayDay;
    } else if (!isNaN(startMs)) {
      var startDay = new Date(startMs); startDay.setHours(0, 0, 0, 0);
      var today = new Date(now); today.setHours(0, 0, 0, 0);
      var diffDays = Math.round((today.getTime() - startDay.getTime()) / 86400000);
      if (diffDays >= 0) dayNum = Math.min(diffDays + 1, isNaN(dur) ? diffDays + 1 : dur);
    }

    var line = '';
    if (sun) {
      if (sun.phase === 'day') {
        line = _heroSubIcon('svgSun', '#fbbf24') + _heroEsc(sun.daylightLeft) + ' ' + _heroEsc(_chipT('dashboard.hero.daylightLeft', 'of daylight left'));
      } else if (sun.phase === 'pre-dawn') {
        line = _heroSubIcon('svgSunrise', '#f59e0b') + _heroEsc(_chipT('dashboard.hero.sunriseIn', 'Sunrise in')) + ' ' + _heroEsc(sun.until)
          + ' \u2014 ' + _heroEsc(_chipT('dashboard.hero.prepHint', 'good time to prep'));
      } else {
        line = _heroSubIcon('svgMoon', '#94a3b8') + _heroEsc(sun.until) + ' ' + _heroEsc(_chipT('dashboard.hero.untilSunrise', 'until sunrise'));
      }
    } else if (!isNaN(startMs) && now.getTime() < startMs) {
      line = _heroSubIcon('svgClock', '#38bdf8') + _heroEsc(_chipT('at.hero.timer.startsIn', 'Starts in')) + ' '
        + _heroEsc(_heroCountdown((startMs - now.getTime()) / 1000));
    } else if (!isNaN(dayNum) && !isNaN(dur)) {
      var remaining = Math.max(0, dur - dayNum);
      if (shortHours) {
        line = _heroSubIcon('svgClock', '#38bdf8') + _heroEsc(shortHours + 'h') + ' ' + _heroEsc(_chipT('dashboard.hero.tripShort', 'trip'));
      } else if (remaining > 0) {
        line = _heroSubIcon('svgMountain', '#34d399') + _heroEsc(_lengthLabel(remaining)) + ' '
          + _heroEsc(_chipT('dashboard.hero.remainingOnTrip', 'remaining on this trip'));
      } else {
        line = _heroSubIcon('svgFlag', '#f59e0b') + _heroEsc(_chipT('dashboard.hero.finalDay', 'Final day \u2014 make it count'));
      }
    } else {
      line = _heroSubIcon('svgRepeat', '#94a3b8') + _heroEsc(_chipT('dashboard.hero.pickUp', 'Pick up right where you left off'));
    }

    var route = formatHeroRoute(values);
    if (route) line = line ? line + ' \u00B7 ' + _heroEsc(route) : _heroEsc(route);
    return line;
  }

  window.TripSummaryChips = {
    CHIP_ORDER: CHIP_ORDER.slice(),
    ACTIVITY_DISPLAY: Object.assign({}, ACTIVITY_DISPLAY),
    CHIP_TEMPLATE: CHIP_TEMPLATE,
    buildChipList: buildChipList,
    // The trip's SHAPE ('overnight' | other | '') resolved from a raw draft —
    // the one rule every surface and the weather timeline share.
    resolveDurationSource: resolveDurationSource,
    syncChips: syncChips,
    formatLocation: formatLocation,
    formatActivity: formatActivity,
    formatCrew: formatCrew,
    countCrew: countCrew,
    countCrewHumans: countCrewHumans,
    countCrewPets: countCrewPets,
    formatStart: formatStart,
    formatStartRange: formatStartRange,
    formatDuration: formatDuration,
    formatDurationType: formatDurationType,
    formatStartBadge: formatStartBadge,
    // One hero status line for BOTH trip heroes (daylight · route, ↔ for a
    // round trip, countdown before the start).
    formatHeroRoute: formatHeroRoute,
    daylightFor: daylightFor,
    buildHeroSubline: buildHeroSubline,
    // The trip's display NAME for BOTH heroes (dashboard + Active Trip).
    resolveHeroTripName: resolveHeroTripName
  };
})();
