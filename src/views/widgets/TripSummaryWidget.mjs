/**
 * TripSummaryWidget.mjs — the finished trip's Trip Summary CARD.
 * ==============================================================
 *
 * The recap of a finished trip is a statement about the trip on screen, not the
 * journaling tool: the card must render even when the Journal plugin is OFF
 * (user requests 2026-10 and 2026-11). It therefore cannot be registered as the
 * `Journal` widget, whose catalogue pluginId is 'journal' — the registry would
 * clear the slot the moment the plugin is switched off.
 *
 * OWNERSHIP
 *   widget name .................. TripSummary
 *   catalogue pluginId ........... 'system' (core; src/views/widgets/WidgetCatalogue.mjs)
 *   Active Trip slot ............. #slot-summary-at (data-widget="TripSummary")
 *   persisted visibility key ..... td_widget_visibility['slot-summary-at']
 *   renderer ..................... mountTripSummaryCard (THIS module)
 *
 * THE RENDERER LIVES HERE. It was `_mountJournalFullSummary` in
 * JournalFullWidget.mjs — the journal's 5.5k-line module — and it rendered the
 * card the trip owns, so the two surfaces were one file. It is now this
 * module's, and JournalFullWidget keeps only a thin adapter
 * (`_mountJournalFullSummary`) that hands over the journal services the card
 * still shares with the editor: escaping, number/day formatting, the per-day
 * section builders, the archive actions, and the journal's own read state.
 * Those services are INJECTED (`setTripSummaryDeps`) rather than imported, so
 * the two modules keep ONE implementation of each and no import cycle.
 *
 * Every mount resolves the trip the same way the Active Trip layout does: the
 * request's own trip first (HistoryPanel, finish preview), then the trip's
 * archived record, then the live draft's projection. The archived entry wins
 * over the draft because the finished trip IS its record — the live draft has
 * been reset for the next trip.
 */

'use strict';

// ── Injected journal services ──────────────────────────────────────────────
// Same names the renderer used inside JournalFullWidget, assigned once at
// registration so the moved body reads exactly as it did there.
var JF_CARE_CSS, JF_PRINT_CSS, _calculateDelta, _esc, _formatNumber, _jfBriefDayTabsHtml, _jfBuildBriefingTab, _jfBuildCareTab, _jfBuildGearTab, _jfBuildHNPTab, _jfBuildRouteTab, _jfCareOpen, _jfCoordLabel, _jfDayLabel, _jfDeleteHistoricalTrip, _jfExportTripPackPdf, _jfFormatDateTime, _jfHeroTripName, _jfHistTab, _jfHydrationPayload, _jfMomentMeta, _jfPlanSimilarTrip, _jfPluginEnabled, _jfResolveScore, _jfSafeUrl, _jfT, _jfTT, _jfTabBarHtml, _jfTripStart, _jfWeatherForDay, _jfZeroBasedDayKeys, _jfwTripKm, _saveState, _tsCareSetDone, _tsCareClearDone, _tsRevealActiveTab;
var _tsDeps = null;

function setTripSummaryDeps(deps) {
  if (!deps || typeof deps !== 'object') return false;
  _tsDeps = deps;

  JF_CARE_CSS = deps.careCss;
  JF_PRINT_CSS = deps.printCss;
  _calculateDelta = deps.calculateDelta;
  _esc = deps.esc;
  _formatNumber = deps.formatNumber;
  _jfBriefDayTabsHtml = deps.briefDayTabsHtml;
  _jfBuildBriefingTab = deps.buildBriefingTab;
  _jfBuildCareTab = deps.buildCareTab;
  _jfBuildGearTab = deps.buildGearTab;
  _jfBuildHNPTab = deps.buildHNPTab;
  _jfBuildRouteTab = deps.buildRouteTab;
  _jfCareOpen = deps.careOpen || {};
  _tsCareSetDone = deps.careSetDone;
  _tsCareClearDone = deps.careClearDone;
  _jfCoordLabel = deps.coordLabel;
  _jfDayLabel = deps.dayLabel;
  _jfDeleteHistoricalTrip = deps.deleteHistoricalTrip;
  _jfExportTripPackPdf = deps.exportTripPackPdf;
  _jfFormatDateTime = deps.formatDateTime;
  _jfHeroTripName = deps.heroTripName;
  _jfHistTab = (typeof deps.histTab === 'function') ? deps.histTab() : _jfHistTab;
  _jfHydrationPayload = deps.hydrationPayload;
  _jfMomentMeta = deps.momentMeta;
  _jfPlanSimilarTrip = deps.planSimilarTrip;
  _jfPluginEnabled = deps.pluginEnabled;
  _jfResolveScore = deps.resolveScore;
  _jfSafeUrl = deps.safeUrl;
  _jfT = deps.t;
  _jfTT = deps.tt;
  _jfTabBarHtml = deps.tabBarHtml;
  _tsRevealActiveTab = deps.revealActiveTab;
  _jfTripStart = deps.tripStart;
  _jfWeatherForDay = deps.weatherForDay;
  _jfZeroBasedDayKeys = deps.zeroBasedDayKeys;
  _jfwTripKm = deps.tripKm;
  _saveState = deps.saveState;
  return true;
}

// The journal's own session state (the tab the reader last had open) is
// READ through the kit and WRITTEN through its setter: the value belongs to
// the journal module, and a copy here would silently diverge from it.
function _tsSetHistTab(tab) {
  _jfHistTab = tab;
  if (_tsDeps && typeof _tsDeps.setHistTab === 'function') _tsDeps.setHistTab(tab);
}

// Re-mounts from inside the card (day pills, tabs, section collapsing, care
// ticks) go back through the journal module's mount, which owns the state and
// day resolution this renderer reads.
function _tsRemount(slotEl, props) {
  if (typeof window !== 'undefined' && typeof window.mountJournalFull === 'function') {
    return window.mountJournalFull(slotEl, props);
  }
}

function _tsEdit(slotEl, props, state, activeDayKey, dayData) {
  if (_tsDeps && typeof _tsDeps.edit === 'function') {
    return _tsDeps.edit(slotEl, props, state, activeDayKey, dayData);
  }
}

function _tsI(key, fallback) {
  var icons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
  return icons[key] || fallback || '';
}

function mountTripSummaryCard(slotEl, props, state, activeDayKey, dayData) {
  var trip = props.trip || props.tripObj || null;
  // Historical/past-trip details (HistoryPanel) are
  // truly read-only: hide the Edit affordances — the trip is already
  // logged and its journal state is not the live trip's to mutate.
  var isHistorical = !!(props.trip || props.tripObj);
  // CAN THIS SUMMARY BE EDITED? A live summary always could — its Edit button
  // writes the live journal. An ARCHIVED trip could not, and the user asked for
  // it ("I do want to be able to modify the journal when the trip is in the
  // summary mode, not just adding notes"). It becomes editable exactly when the
  // ONE write-back seam for archived records exists (ActiveTripView's
  // `atUpdateArchivedTrip`, which replaces the entry in both history stores in
  // place); the capability decides, never a second flag that could claim an edit
  // it cannot save.
  var _archiveEditable = isHistorical
    && typeof window !== 'undefined'
    && typeof window.atUpdateArchivedTrip === 'function';
  // Canvas mount (ActiveTrip summary step) vs drawer mount: the summary
  // rendered directly on the canvas must not offer drawer-only chrome
  // (Copy/Close in the header, Delete Trip in the footer) — those only make
  // sense inside the inspector/history detail surface. The ActiveTrip view
  // signals this with props.summary = true.
  var _onCanvas = !!(props && props.summary === true);
  // Archived trips carry their per-day journal in trip.days — prefer that
  // day's entry over the (possibly empty or other-trip) live journal state
  // so Trip Details shows the notes/moments/links the user actually wrote.
  if (trip && trip.days && typeof trip.days === 'object' && !Array.isArray(trip.days)) {
    var tDay = trip.days[activeDayKey];
    if (tDay && typeof tDay === 'object') {
      var merged = {};
      for (var _mk in dayData) { if (Object.prototype.hasOwnProperty.call(dayData, _mk)) merged[_mk] = dayData[_mk]; }
      for (var _tk in tDay) { if (Object.prototype.hasOwnProperty.call(tDay, _tk)) merged[_tk] = tDay[_tk]; }
      dayData = merged;
    }
  }
  // Raw coordinate strings are not trip names — prefer the activity label
  // ("Hike") when one exists, else show the formatted 2-decimal coords.
  // The fallback is the generic journal title, never a made-up place: a
  // hardcoded 'Sierra High Route' used to title a trip the user never named
  // after a location the user may never have visited (audit C1 / J9).
  // The trip's OWN name first, in every spelling the archived entries use
  // (user report: the hero titled a finished trip "Trip"). The history entry
  // stores `tripName`; this chain read `name || title || activity` and skipped
  // it, so an archived trip fell through to the live journal's name or the
  // generic fallback while every other surface showed the real title.
  var _mpName = (trip && trip.missionParams && typeof trip.missionParams === 'object')
    ? trip.missionParams.tripName : '';
  var tripNameRaw = (trip && (trip.tripName || trip.name || trip.title || trip.routeName
      || trip.activity || trip.locationName))
    || _mpName || state.tripName || _jfTT('Trip Journal', 'Diario del viaje');
  // A GENERIC placeholder is not a title (user report: the hero read just
  // "Trip"). The archive writes 'Trip' when the trip was never named, and a
  // banner that says "Trip" is worse than naming the place the trip went: fall
  // through to the plan's destination/origin, then the activity, then the
  // journal's own name. Only a genuinely nameless record keeps the fallback.
  var _genericName = /^(trip|trip journal|untitled|unknown|n\/?a|-+|\u2014)$/i;
  if (!tripNameRaw || _genericName.test(String(tripNameRaw).trim())) {
    var _mpObj = (trip && trip.missionParams && typeof trip.missionParams === 'object')
      ? trip.missionParams : {};
    var _place = _mpObj.destinationName || _mpObj.destination
      || _mpObj.originName || _mpObj.origin || '';
    var _act = String(_mpObj.activity || (trip && trip.activity) || '');
    if (_act) _act = _act.charAt(0).toUpperCase() + _act.slice(1);
    tripNameRaw = (_act && _place ? _act + ' \u00b7 ' + _place : (_place || _act))
      || state.tripName || _jfTT('Trip Journal', 'Diario del viaje');
  }
  var tripNameCoords = _jfCoordLabel(tripNameRaw);
  var tripName = tripNameCoords ? ((trip && trip.activity) ? String(trip.activity) : tripNameCoords) : tripNameRaw;
  var ratingVal = (trip && trip.rating) ? Number(trip.rating) : (Number(dayData.rating) || 0);
  // DAY rows read the DAY's own numbers first. The trip total used to win here,
  // so every day of a multi-day archived trip printed the same distance /
  // elevation / moving time; the trip total is only the fallback for a day the
  // log never recorded. `tripKmVal` stays separate because the HERO pill states
  // the trip, not the day.
  var tripKmVal = (trip && _jfwTripKm(trip, null) !== null) ? _jfwTripKm(trip, null) : null;
  var distNum = _formatNumber(dayData.distance);
  if (distNum == null) distNum = tripKmVal;
  var elevNum = _formatNumber(dayData.elevation);
  if (elevNum == null) elevNum = (trip && typeof trip.elevation === 'number') ? trip.elevation
    : ((trip && typeof trip.elevationGain === 'number') ? trip.elevationGain : null);
  var movingNum = _formatNumber(dayData.movingTime);
  if (movingNum == null) movingNum = (trip && typeof trip.duration === 'number') ? trip.duration
    : ((trip && typeof trip.movingTime === 'number') ? trip.movingTime : null);
  var waterNum = _formatNumber(dayData.waterConsumed);
  var electroNum = _formatNumber(dayData.electrolytes);
  var calNum = _formatNumber(dayData.nutritionCalories);
  var protNum = _formatNumber(dayData.nutritionProtein);
  var foodNum = _formatNumber(dayData.nutritionFoodKg);
  var deltaVal = _calculateDelta(dayData.plannedWeight || (trip && trip.baseWeight), dayData.actualWeight || (trip && trip.packWeight));
  var moments = Array.isArray(dayData.moments) ? dayData.moments : [];
  var links = Array.isArray(dayData.links) ? dayData.links : [];
  var notes = (trip && trip.notes) ? trip.notes : (dayData.notes || '');
  var tripPhoto = (trip && (trip.photoUrl || trip.coverPhoto || trip.photo)) || state.tripPhotoUrl || 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=700&q=80';

  // Historical Trip Details (user request): show the ACTUAL date/time + score
  // (not just D0/D1) and the Briefing / Gear Packed / Journal tabs that
  // mirror the Active Trip workspace. mp = the plan snapshot the archived
  // entry embeds (missionParams), falling back to the entry itself.
  var mp = (trip && trip.missionParams && typeof trip.missionParams === 'object') ? trip.missionParams : (trip || {});
  var startDisplay = _jfFormatDateTime(mp.startDate || (trip && (trip.startTs || trip.startDate || trip.date)), true);
  var endDisplay = _jfFormatDateTime(trip && (trip.endTs || trip.completedAt || trip.timestamp), true);
  var tripDateLine = '';
  if (startDisplay || endDisplay) {
    var dl = startDisplay || endDisplay;
    if (startDisplay && endDisplay && endDisplay !== startDisplay) dl = startDisplay + ' → ' + endDisplay;
    var _tsDateIco = ((window.UL_ICONS || {}).svgCalendar || '📅');
    tripDateLine = '<p class="jfd-hero-date">' + _tsDateIco + ' ' + _esc(dl) + '</p>';
  }
  // The trip's DESCRIPTION (user report: the Trip Details hero showed the name,
  // the dates and the pills but never the story the user wrote). The archived
  // entry carries it as `desc`/`description` (atComposeArchiveEntry copies the
  // journal's `tripDesc`), the plan snapshot as `desc`.
  var tripDescRaw = (trip && (trip.desc || trip.description))
    || mp.desc || mp.description || state.tripDesc || '';
  tripDescRaw = String(tripDescRaw || '').trim();
  var tripDescHtml = tripDescRaw
    ? '<p class="jfd-hero-desc">' + _esc(tripDescRaw) + '</p>'
    : '';
  // The hero badge states the same number the insight card does, from the same
  // record first: a recorded score outranks a derivation here too, or the badge
  // and the card could disagree about one trip.
  var scoreVal = isHistorical ? _jfResolveScore(trip, mp) : null;
  // Is a trip still RUNNING? A live summary belongs to the trip the user is on,
  // so it must not offer to plan another underneath it (user request: "hide the
  // plan similar trip button if there is an active trip"). The state seam is
  // the Active Trip's own; without it a non-historical summary is live by
  // definition.
  var _activeTripRunning = !isHistorical;
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var _tripStateNow = String(window.atDeriveTripState() || '');
      _activeTripRunning = !!_tripStateNow && _tripStateNow !== 'complete';
    }
  } catch (_) { /* no state seam → the isHistorical test stands */ }
  // User request: with the Journal plugin disabled the Trip Details tab bar
  // must NOT show a Journal tab — fall back to the Briefing tab if the
  // session was on the journal tab, and never render the per-day journal
  // sections below.
  var _jrnOn = true;
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      _jrnOn = !!window.globalIsPluginEnabled('journal');
    } else if (typeof window !== 'undefined' && window.localStorage) {
      _jrnOn = window.localStorage.getItem('plugin_journal') !== 'false';
    }
  } catch (_) {}
  // Gear Manager plugin off → no Gear Packed tab in Trip Details.
  var _gearOn = props._gearOn !== false;
  // Plugin-owned tabs (user request 2026-11): the Hydration & Nutrition tab
  // belongs to the hydration plugin and Gear care to the gear manager, so both
  // disappear with their owner instead of showing an orphaned tab.
  var _hnpOn = _jfPluginEnabled('hydrationNutrition');
  var _careOn = _jfPluginEnabled('gearManager');
  // Summary drawer parity with the editor section model: the Weather and
  // Gear Reality cards only render when their plugins are enabled (user
  // request — same gates the editor + companion pills apply).
  var _summaryWeatherOn = _jfPluginEnabled('weather');
  var activeTab = isHistorical ? (props.tab || _jfHistTab || 'briefing') : 'journal';
  if (!_jrnOn && activeTab === 'journal') activeTab = 'briefing';
  if (!_gearOn && activeTab === 'gear') activeTab = 'briefing';
  if (!_hnpOn && activeTab === 'hnp') activeTab = 'briefing';
  if (!_careOn && activeTab === 'care') activeTab = 'briefing';

  // Historical trips (HistoryPanel) carry their own
  // days/journal — prefer those over the live-trip journal state so the
  // pills reflect the trip being viewed, not the current active trip.
  var tripDayKeys = null;
  if (trip) {
    if (trip.days && typeof trip.days === 'object' && !Array.isArray(trip.days)) {
      tripDayKeys = Object.keys(trip.days);
    } else if (Array.isArray(trip.days) && trip.days.length) {
      // Archived day lists are re-keyed 1-based ("D1".."Dn") — distinct
      // from the live editor's D0-based keys; labels handle each space.
      tripDayKeys = trip.days.map(function (_, di) { return 'D' + (di + 1); });
    } else if (Array.isArray(trip.journalEntries) && trip.journalEntries.length) {
      tripDayKeys = trip.journalEntries.map(function (_, di) { return 'D' + (di + 1); });
    } else if (Array.isArray(trip.journal) && trip.journal.length) {
      tripDayKeys = trip.journal.map(function (_, di) { return 'D' + (di + 1); });
    }
  }
  var dayKeys = (tripDayKeys && tripDayKeys.length) ? tripDayKeys : Object.keys(state.days || {}).sort();
  if (dayKeys.length === 0) dayKeys = ['D0', 'D1', 'D2'];
  var dayKeysZeroBased = _jfZeroBasedDayKeys(dayKeys);
  // Day count for the hero pill + Days tile (user report: the summary said
  // "1 day" always). dayKeys only counts journal days that exist so far — a
  // planned multi-day trip that has only logged D1 would under-report.
  // Floor it at the trip's planned duration when that is available.
  var _durVal = (mp && typeof mp.durationDays === 'number') ? mp.durationDays
    : ((trip && typeof trip.durationDays === 'number') ? trip.durationDays : 0);
  var _plannedDays = _durVal > 0 ? Math.max(1, Math.round(_durVal)) : 0;
  var _jfDayCount = Math.max(dayKeys.length, _plannedDays);

  // Hero pills (user request 2026-09): at-a-glance chips on the Trip
  // Details hero — route, distance, days, score — so the drawer reads the
  // trip's key facts before opening any section. Route falls back through
  // origin→destination, the location name, and the activity label.
  var heroPillsRow = '';
  var _heroPills = '';
  var _heroRoute = [mp.origin, mp.destination].filter(Boolean).join(' \u2192 ')
    || _jfTripStart(trip, mp) || (trip && trip.activity) || mp.cityInput || '';
  if (_heroRoute) _heroPills += '<span class="jfd-hero-pill jfd-hero-pill-route">' + _tsI('svgPin', '📍') + ' ' + _esc(String(_heroRoute).slice(0, 30)) + '</span>';
  // A 0 km pill is not a fact worth a chip (user report: the archived hero read
  // "📏 0 km" over a trip whose route the record never carried): a zero or an
  // unparsable distance now simply omits the chip, like the route chip does.
  var _heroKm = (tripKmVal != null) ? tripKmVal : distNum;
  // ROUNDED, like every other distance in the app (user report: the pill read
  // "📏 18.029156029519324 km" — a raw float, straight from the record). One
  // decimal is the precision the Route card states too, so the hero and the
  // card can never quote the same trip differently.
  if (_heroKm != null && _heroKm !== '' && !isNaN(Number(_heroKm)) && Number(_heroKm) > 0) {
    var _heroKmTxt = Math.round(Number(_heroKm) * 10) / 10;
    _heroPills += '<span class="jfd-hero-pill">' + _tsI('svgRuler', '📏') + ' ' + _esc(String(_heroKmTxt)) + ' km</span>';
  }
  if (_jfDayCount > 0) _heroPills += '<span class="jfd-hero-pill">' + _tsI('svgCalendar', '🗓️') + ' ' + _jfDayCount + (_jfDayCount === 1 ? ' day' : ' days') + '</span>';
  // The score is NOT repeated here: the hero's own badge states it beside the
  // name (user request: "remove duplicated data"). One number, one place.

  if (_heroPills) heroPillsRow = '<div class="drawer-hero-pills">' + _heroPills + '</div>';

  var dayPillsHtml = '<div class="jfs-day-pills">';
  for (var i = 0; i < dayKeys.length; i++) {
    var k = dayKeys[i];
    var isAct = (k === activeDayKey);
    dayPillsHtml += '<button type="button" class="jfs-pill-btn ' + (isAct ? 'active' : '') + '" data-jfs-day="' + _esc(k) + '">' +
      _esc(_jfDayLabel(k, dayKeysZeroBased)) + (isAct ? ' ★' : '') +
      '</button>';
  }
  dayPillsHtml += '</div>';

  // Helper: only render URLs that look like images (jpg/png/gif/webp/svg)
  function _isImageUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return /\.(jpg|jpeg|png|gif|webp|svg|avif)(\?.*)?$/i.test(url) || /unsplash\.com/i.test(url);
  }

  var photosGridHtml = '';
  var photoLinks = links.filter(function (lk) { return _isImageUrl(lk.url || lk); });
  if (photoLinks.length > 0) {
    photosGridHtml += '<div class="drawer-photos-grid">';
    for (var p = 0; p < photoLinks.length; p++) {
      var lk = photoLinks[p];
      var url = lk.url || lk;
      photosGridHtml += '<div class="drawer-photo-item">' +
        '<img src="' + _esc(url) + '" alt="' + _esc(lk.title || 'Field Photo') + '" loading="lazy" />' +
        '<div class="drawer-photo-caption">' + _esc(lk.title || 'Field Photo') + '</div>' +
        '</div>';
    }
    photosGridHtml += '</div>';
  }

  var momentsHtml = '';
  if (moments.length > 0) {
    for (var m = 0; m < moments.length; m++) {
      var mm = moments[m];
      momentsHtml += '<div class="dsc-moment-item">' +
        '<span class="dsc-moment-time">' + _esc(mm.time || '12:00') + '</span>' +
        '<span>' + _esc(mm.text || '') + _jfMomentMeta(mm) + '</span>' +
        '</div>';
    }
  } else {
    momentsHtml = '<div class="dsc-empty">' + (((typeof window !== 'undefined' && window.globalT && window.globalT('widget.tripSummary.noWaypointsLogged', 'No specific waypoints logged.')) || 'No specific waypoints logged.')) + '</div>';
  }

  var html = '<style>' + JF_PRINT_CSS + JF_CARE_CSS
    + '.jf-trip-summary .widget-mini-preview{display:none;align-items:center;gap:8px;padding:2px 0;min-width:0;}'
    + '.jf-trip-summary[data-widget-state="mini"] .widget-mini-preview{display:flex!important;}'
    + '</style>' +
    '<div class="jf-card journal-full-widget jf-trip-summary">' +
    '<div class="widget-mini-preview">'
      + '<span aria-hidden="true" style="display:inline-flex;align-items:center;color:var(--text-secondary,#94a3b8);">' + _tsI('svgBook', '📓') + '</span>'
      + '<span style="font:700 12px/1.3 Inter,system-ui,sans-serif;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(_jfT('widget.tripSummary.title', 'Trip Summary')) + '</span>'
      + '<span style="margin-left:auto;font:600 11px/1.2 Inter,system-ui,sans-serif;color:var(--text-tertiary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:45%;">' + _esc(_jfHeroTripName(trip, tripName)) + '</span>'
    + '</div>' +
    '<!-- Drawer Header -->' +
    '<div class="drawer-chrome-head">' +
      '<div class="drawer-title-group">' +
        '<span class="icon" aria-hidden="true">' + _tsI('svgBook', '📓') + '</span>' +
        '<h3>' + _esc(_jfT('widget.tripSummary.title', 'Trip Summary')) + '</h3>' +
      '</div>' +
      (_onCanvas ? '' : '<div class="drawer-actions">' +
        ((!isHistorical || _archiveEditable) ? '<button type="button" class="drawer-btn" data-jfs-action="edit" title="' + _esc(_jfT('widget.tripSummary.editTripLog', 'Edit Trip Log')) + '"><span aria-hidden="true">' + _tsI('svgPencil', '✏️') + '</span> ' + _esc(_jfT('common.edit', 'Edit')) + '</button>' : '') +
        '<button type="button" class="drawer-btn" data-jfs-action="copy" title="' + _esc(_jfT('widget.tripSummary.copySummary', 'Copy Summary')) + '"><span aria-hidden="true">' + _tsI('svgCopy', '📋') + '</span> ' + _esc(_jfT('common.copy', 'Copy')) + '</button>' +
        '<button type="button" class="drawer-btn" data-jfs-action="close" title="' + _esc(_jfT('widget.tripSummary.closePanel', 'Close Panel')) + '"><span aria-hidden="true">' + _tsI('svgX', '✕') + '</span> ' + _esc(_jfT('common.close', 'Close')) + '</button>' +
      '</div>') +
    '</div>' +

    '<div class="drawer-content">' +
      '<!-- Hero Photo Card -->' +
      '<div class="drawer-hero-card" style="background-image:url(\'' + _esc(tripPhoto) + '\');">' +
        '<div class="drawer-hero-overlay"></div>' +
        '<div class="drawer-hero-text">' +
          '<div class="jfd-hero-main">' +
            '<h4>' + _esc(_jfHeroTripName(trip, tripName)) + '</h4>' +
            '<p class="jfd-hero-kicker">' + _esc(_jfDayLabel(activeDayKey, dayKeysZeroBased)) + ' · ' +
              _esc(_jfT('widget.journal.kicker.summary', 'Summary')) + '</p>' +
            tripDateLine +
            tripDescHtml +
            heroPillsRow +
          '</div>' +
          '<div class="drawer-hero-badges">' +
            (scoreVal != null ? '<span class="jfd-hero-score">🎯 ' + scoreVal + '</span>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +

      // Historical Trip Details tabs: Briefing / Gear Packed / Journal. The
      // journal tab reuses the per-day sections below; briefing/gear tabs
      // render their own content instead.
      (isHistorical ? _jfTabBarHtml(activeTab, _jrnOn, _gearOn, _hnpOn, _careOn) : '') +
      // Day-tab row below the main tabs (user request 2026-09): a
      // second-level tab bar of the trip's available days — padded to the
      // planned duration so a 3-day trip with only D1 logged still exposes
      // D2/D3 — letting the user read each day's forecast/pitch/lunar/
      // duration/distance. Shown only when there is more than one day and
      // on the Briefing tab (Gear is whole-trip; the Journal tab carries
      // its own per-day pills). Scopes via the briefDay prop (same wiring
      // as the old in-content pills).
      (isHistorical && activeTab === 'briefing' ? _jfBriefDayTabsHtml(trip, mp, props && props.briefDay) : '') +
      (isHistorical && activeTab !== 'journal'
        ? (activeTab === 'gear' ? _jfBuildGearTab(trip, mp)
          : (activeTab === 'hnp' ? _jfBuildHNPTab(trip, mp, dayData, activeDayKey)
            : (activeTab === 'route' ? _jfBuildRouteTab(trip, mp)
              : (activeTab === 'timeline' ? '<div class="jfs-timeline-host at-side-timeline" data-at-timeline-summary="1"></div>'
                : (activeTab === 'care' ? _jfBuildCareTab(trip, mp)
                  : _jfBuildBriefingTab(trip, mp, dayData, (props.briefDay && props.briefDay !== '__all') ? props.briefDay : null))))))
        : (dayPillsHtml +

      // Stats strip (user request): a compact at-a-glance row above the day
      // sections so a multi-day summary doesn't lead with a wall of cards.
      // Uses the SAME per-day numbers the Movement card shows below.
      // ONLY the two numbers the hero does not already state (user request:
      // "remove duplicated data and crammed components"). Distance and Days
      // were printed here AND as hero pills four lines above, so the strip is
      // the two facts that exist nowhere else.
      '<div class="jfs-stats-strip jfs-stats-strip--pair">' +
        '<div class="jfs-stat-tile"><span class="jfs-stat-ico" aria-hidden="true">' + _tsI('svgMountain', '⛰️') + '</span><span class="jfs-stat-val">' + (elevNum != null ? '+' + elevNum + ' m' : '--') + '</span><span class="jfs-stat-lbl">Ascent</span></div>' +
        '<div class="jfs-stat-tile"><span class="jfs-stat-ico" aria-hidden="true">' + _tsI('svgClock', '⏱️') + '</span><span class="jfs-stat-val">' + (distNum && movingNum ? (distNum / movingNum).toFixed(1) + ' km/h' : '--') + '</span><span class="jfs-stat-lbl">Pace</span></div>' +
      '</div>' +

      '<!-- Section: Highlights & Moments -->' +
      '<div class="drawer-section-card highlights jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title highlights"><span aria-hidden="true">' + _tsI('svgPin', '📍') + '</span> Highlights & Notes</span>' +
          '<span class="dsc-head-right"><span style="font-size:10px; color:var(--text-muted);">' + moments.length + ' logged</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' + momentsHtml + '</div>' +
      '</div>' +

      (notes ? ('<!-- Section: Field Reflections --><div class="drawer-section-card reflections jfs-collapsible"><button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true"><span class="dsc-title reflections"><span aria-hidden="true">' + _tsI('svgBook', '📝') + '</span> Day Notes</span><span class="dsc-head-right"><span class="dsc-chev" aria-hidden="true">▾</span></span></button><div class="dsc-body dsc-prose">"' + _esc(notes) + '"</div></div>') : '') +

      '<!-- Section: Morale & Sleep -->' +
      '<div class="drawer-section-card vibe jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title vibe"><span aria-hidden="true">' + _tsI('svgSparkle', '⚡') + '</span> Morale & Sleep</span>' +
          '<span class="dsc-head-right"><span class="jsc-vibe-badge">' + (ratingVal > 0 ? ratingVal.toFixed(1) + ' ★' : '--') + ' Vibe</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgFlame', '🔥') + ' Trail Mood</span><span class="dsc-val">' + _esc(dayData.mood || '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgMoon', '🌙') + ' Sleep Quality</span><span class="dsc-val">' + (dayData.sleep ? _esc(dayData.sleep) + ' hrs' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgSparkle', '🔋') + ' Energy Reserves</span><span class="dsc-val">' + (dayData.energy ? _esc(dayData.energy) + '/10' : '--') + '</span></div>' +
        '</div>' +
      '</div>' +

      '<!-- Section: Movement & Trail -->' +
      '<div class="drawer-section-card movement jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title movement"><span aria-hidden="true">' + _tsI('svgChart', '📈') + '</span> Movement & Trail</span>' +
          '<span class="dsc-head-right"><span style="font-size:10px; color:var(--accent-blue,#38bdf8); font-family:monospace;">' + (movingNum != null ? movingNum + 'h moving' : '--') + '</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgRuler', '📏') + ' Day Distance</span><span class="dsc-val">' + (distNum != null ? distNum + ' km' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgMountain', '⛰️') + ' Elevation Gain</span><span class="dsc-val">' + (elevNum != null ? '+' + elevNum + ' m' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgClock', '⏱️') + ' Moving Pace</span><span class="dsc-val">' + (distNum && movingNum ? (distNum / movingNum).toFixed(1) + ' km/h' : '--') + '</span></div>' +
        '</div>' +
      '</div>' +

      (photosGridHtml ? ('<!-- Section: Field Photos --><div class="drawer-section-card photos jfs-collapsible"><button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true"><span class="dsc-title photos"><span aria-hidden="true">' + _tsI('svgCopy', '📸') + '</span> Field Photos</span><span class="dsc-head-right"><span style="font-size:10px; color:var(--text-muted);">' + links.length + ' Captured</span><span class="dsc-chev" aria-hidden="true">▾</span></span></button><div class="dsc-body">' + photosGridHtml + '</div></div>') : '') +

      // Crew morale + notes (adventureTeam plugin, mirrors the editor's
      // Section 4 so Trip Details shows what was actually logged).
      ((dayData.crewMorale || dayData.crewNotes) ? ('<!-- Section: Crew -->' +
      '<div class="drawer-section-card crew jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title crew"><span aria-hidden="true">' + _tsI('svgUser', '🤝') + '</span> Crew & Team</span>' +
          '<span class="dsc-head-right"><span style="font-size:10px; color:var(--text-muted);">' + _esc(dayData.crewMorale || '') + '</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        (dayData.crewMorale ? '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgFlame', '🔥') + ' Crew Morale</span><span class="dsc-val">' + _esc(dayData.crewMorale) + '</span></div>' : '') +
        (dayData.crewNotes ? '<div class="dsc-note">' + _esc(dayData.crewNotes) + '</div>' : '') +
        '</div>' +
      '</div>') : '') +

      (_gearOn ? ('<!-- Section: Gear Reality Check -->' +
      '<div class="drawer-section-card gear jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title gear"><span aria-hidden="true">' + _tsI('svgBox', '🎒') + '</span> Gear & Pack Delta</span>' +
          '<span class="dsc-head-right"><span style="font-size:10.5px; color:var(--accent-green,#10b981); font-weight:700;">' + (deltaVal ? deltaVal : 'On Plan') + '</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgScale', '⚖️') + ' Planned Base</span><span class="dsc-val">' + (dayData.plannedWeight ? _esc(dayData.plannedWeight) + ' kg' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgBox', '🎒') + ' Actual Pack Wt</span><span class="dsc-val">' + (dayData.actualWeight ? _esc(dayData.actualWeight) + ' kg' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgCloudRain', '💧') + ' Hydration Log</span><span class="dsc-val">' + (waterNum != null ? waterNum + ' L' : '--') + (electroNum != null ? ' · ' + electroNum + ' tabs' : '') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgMeal', '🍽️') + ' Nutrition</span><span class="dsc-val">' + (calNum != null ? calNum + ' kcal' : '--') + (protNum != null ? ' · ' + protNum + ' g' : '') + (foodNum != null ? ' · ' + foodNum + ' kg' : '') + '</span></div>' +
        (dayData.gearNotes ? '<div class="dsc-note">' + _esc(dayData.gearNotes) + '</div>' : '') +
        '</div>' +
      '</div>') : '') +

      (_summaryWeatherOn ? ('<!-- Section: Weather Reality -->' +
      (function () {
        // ACTUAL FIRST, FORECAST AS THE FALLBACK, AND THE DELTA BETWEEN THEM (user
        // report: this card was three dashes). A finished record usually carries
        // the plan's weather but no logged observation — so the card now says
        // WHICH it is showing, and prints the difference wherever both exist,
        // which is the whole point of a "reality" card.
        // ONE RESOLVER, THE SAME ONE THE OTHER WEATHER SURFACES USE
        // (`_jfWeatherForDay`): `weather.current` alone answered three dashes on
        // records whose forecast is stored flat or per day — see the function.
        var _wx = _jfWeatherForDay(trip, mp, dayData, activeDayKey);
        var _condA = _wx.condA;
        var _condP = _wx.condP;
        var _loA = _wx.loA;
        var _hiA = _wx.hiA;
        var _loP = _wx.loP;
        var _hiP = _wx.hiP;
        function _wxTag(hasActual) {
          if (!hasActual && !_condP && _loP == null && _hiP == null) return '';
          return '<span class="jfd-src-tag">' + _esc(hasActual
            ? _jfT('widget.journal.weather.logged', 'logged')
            : _jfT('widget.journal.weather.forecast', 'forecast')) + '</span>';
        }
        function _wxDelta(a, p, unit) {
          if (a == null || p == null) return '';
          var d = Math.round((Number(a) - Number(p)) * 10) / 10;
          if (!isFinite(d)) return '';
          var sign = d > 0 ? '+' : (d < 0 ? '\u2212' : '\u00b1');
          return ' <span class="jfd-delta">' + sign + _esc(String(Math.abs(d))) + unit + '</span>';
        }
        function _wxTemp(a, p) {
          if (a != null) return _esc(String(Math.round(Number(a)))) + '\u00b0C';
          if (p != null) return _esc(String(Math.round(Number(p)))) + '\u00b0C';
          return '--';
        }
        var _condTxt = _condA || _condP;
        var _headTxt = _hiA != null ? Math.round(_hiA) + '\u00b0C'
          : (_hiP != null ? Math.round(_hiP) + '\u00b0C' : '--');
        var _hasLo = _loA != null || _loP != null;
        var _hasHi = _hiA != null || _hiP != null;
        // A row with no number is not a reading — print the rows that have one,
        // and say plainly when the record carries no weather at all.
        var _wxRows = (_condTxt
            ? '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgCloud', '🌤️') + ' Conditions</span><span class="dsc-val">' +
              _esc(_condTxt) + ' ' + _wxTag(!!_condA) + '</span></div>'
            : '') +
          (_hasLo
            ? '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgMoon', '❄️') + ' Night Low</span><span class="dsc-val">' +
              _wxTemp(_loA, _loP) + _wxDelta(_loA, _loP, '\u00b0') + ' ' + _wxTag(_loA != null) + '</span></div>'
            : '') +
          (_hasHi
            ? '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgSun', '☀️') + ' Day High</span><span class="dsc-val">' +
              _wxTemp(_hiA, _hiP) + _wxDelta(_hiA, _hiP, '\u00b0') + ' ' + _wxTag(_hiA != null) + '</span></div>'
            : '');
        return '<div class="drawer-section-card weather jfs-collapsible">' +
          '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
            '<span class="dsc-title weather"><span aria-hidden="true">' + _tsI('svgCloudSun', '🌤️') + '</span> Weather Reality</span>' +
            '<span class="dsc-head-right"><span style="font-size:10.5px; color:var(--accent-cyan,#06b6d4); font-weight:700;">' + _headTxt + '</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
          '</button>' +
          '<div class="dsc-body">' +
          (_wxRows || '<div class="dsc-note">' + _esc(_jfT('widget.journal.weather.noForecast',
            'No forecast or logged weather for this day.')) + '</div>') +
          (dayData.weatherNotes ? '<div class="dsc-note">' + _esc(dayData.weatherNotes) + '</div>' : '') +
          '</div>' +
        '</div>';
      })()) : '') +

      // Pitch & Camp Comfort (pitch plugin, mirrors the editor's Section 10)
      // so Trip Details shows the campsite rows + night notes the user
      // logged — this was previously only visible in the live editor.
      ((_jfPluginEnabled('pitch') && (dayData.pitchGround || dayData.pitchWind || dayData.pitchNoise || dayData.pitchSleep || dayData.pitchNotes)) ? ('<!-- Section: Pitch & Camp -->' +
      '<div class="drawer-section-card pitch jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title pitch"><span aria-hidden="true">' + _tsI('svgCamp', '⛺') + '</span> Pitch & Camp</span>' +
          '<span class="dsc-head-right"><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgCamp', '⛺') + ' Ground Comfort</span><span class="dsc-val">' + _esc(dayData.pitchGround || '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgWind', '🌲') + ' Wind Shelter</span><span class="dsc-val">' + _esc(dayData.pitchWind || '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgMoon', '🔕') + ' Night Noise</span><span class="dsc-val">' + _esc(dayData.pitchNoise || '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">' + _tsI('svgMoon', '😴') + ' Night Sleep</span><span class="dsc-val">' + _esc(dayData.pitchSleep || '--') + '</span></div>' +
        (dayData.pitchNotes ? '<div class="dsc-note">' + _esc(dayData.pitchNotes) + '</div>' : '') +
        '</div>' +
      '</div>') : '') +

      // Hydration & Nutrition detail card (mirrors editor Section 9) —
      // shown once any hydration/nutrition value OR its notes exist.
      ((waterNum != null || electroNum != null || calNum != null || protNum != null || foodNum != null || dayData.hydrationNotes) ? ('<!-- Section: Hydration & Nutrition -->' +
      '<div class="drawer-section-card hydration jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title hydration"><span aria-hidden="true">' + _tsI('svgCloudRain', '💧') + '</span> Hydration & Nutrition</span>' +
          '<span class="dsc-head-right"><span style="font-size:10px; color:var(--text-muted);">' + (calNum != null ? calNum + ' kcal' : (waterNum != null ? waterNum + ' L' : '')) + '</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        (function () {
          // ONE ROW PER METRIC, PLAN → REALITY (user request: "simplify"). The
          // card printed the same numbers twice — five reality rows, then a
          // plan → reality block repeating water / electrolytes / calories /
          // food — and a reader had to pair the halves up by hand. A metric with
          // a planned figure now states plan → reality and its delta on ONE row;
          // a metric with only the logged number states just that, because a
          // delta against a plan this trip never had is arithmetic about nothing.
          var _hp = null;
          try { _hp = _jfHydrationPayload(trip); } catch (_) { _hp = null; }
          var _sc = (_hp && _hp.scenario) ? _hp.scenario : null;
          var _rows = '';
          function _fmtNum(v, digits) {
            var n = digits ? Math.round(v * 10) / 10 : Math.round(v);
            return String(n);
          }
          function _metric(ico, label, actual, planned, unit, digits) {
            var a = (actual == null || actual === '') ? null : Number(actual);
            if (a == null || !isFinite(a)) return;
            var p = (planned == null || planned === '') ? null : Number(planned);
            if (p == null || !isFinite(p)) p = null;
            if (p == null) {
              _rows += '<div class="dsc-row"><span class="dsc-lbl">' + ico + ' ' + _esc(label) +
                '</span><span class="dsc-val">' + _fmtNum(a, digits) + ' ' + _esc(unit) + '</span></div>';
              return;
            }
            var d = Math.round((a - p) * 10) / 10;
            var sign = d > 0 ? '+' : (d < 0 ? '\u2212' : '\u00b1');
            _rows += '<div class="dsc-row"><span class="dsc-lbl">' + ico + ' ' + _esc(label) +
              ' <span class="jfd-src-tag">' + _esc(_jfT('widget.journal.records.planToReality', 'plan \u2192 reality')) + '</span></span>' +
              '<span class="dsc-val">' + _fmtNum(p, digits) + ' \u2192 ' + _fmtNum(a, digits) + ' ' + _esc(unit) +
              ' <span class="jfd-delta">' + sign + _fmtNum(Math.abs(d), digits) + ' ' + _esc(unit) + '</span></span></div>';
          }
          _metric(_tsI('svgCloudRain', '💧'), _jfT('widget.journal.records.water', 'Water'), waterNum, _sc && _sc.totalWater, 'L', true);
          _metric(_tsI('svgSparkle', '⚡'), _jfT('widget.journal.records.electro', 'Electrolytes'), electroNum, _sc && _sc.electrolytes, _jfT('widget.journal.records.tabs', 'tabs'), false);
          _metric(_tsI('svgFlame', '🔥'), _jfT('widget.journal.records.calories', 'Calories'), calNum, _sc && _sc.totalCalories, 'kcal', false);
          _metric(_tsI('svgTarget', '💪'), _jfT('widget.journal.records.protein', 'Protein'), protNum, _sc && _sc.protein, 'g', false);
          _metric(_tsI('svgMeal', '🍞'), _jfT('widget.journal.records.food', 'Food weight'), foodNum, _sc && _sc.foodKg, 'kg', true);
          return _rows;
        })() +
        (dayData.hydrationNotes ? '<div class="dsc-note">' + _esc(dayData.hydrationNotes) + '</div>' : '') +
        '</div>' +
      '</div>') : '') +

      // Tags + non-photo links (Section 5 Links + Section 6 story tags) so
      // nothing the user logged is invisible in Trip Details.
      (((Array.isArray(dayData.tags) && dayData.tags.length) || links.length > photoLinks.length) ? ('<!-- Section: Tags & Links -->' +
      '<div class="drawer-section-card tagslinks jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title tagslinks"><span aria-hidden="true">' + _tsI('svgTag', '🏷️') + '</span> Tags & Links</span>' +
          '<span class="dsc-head-right"><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        ((Array.isArray(dayData.tags) && dayData.tags.length) ? '<div class="dsc-tagrow">' + dayData.tags.map(function (t) { return '<span class="dsc-tag">#' + _esc(String(t)) + '</span>'; }).join(' ') + '</div>' : '') +
        (links.length > photoLinks.length ? '<div class="dsc-linkrow">' + links.filter(function (lk) { return !_isImageUrl(lk.url || lk); }).map(function (lk) {
          var lurl = _jfSafeUrl(typeof lk === 'string' ? lk : (lk && lk.url));
          if (!lurl) return '';
          return '<a class="jfd-link" href="' + _esc(lurl) + '" target="_blank" rel="noopener noreferrer">' + _esc(typeof lk === 'string' ? lk : (lk.title || lurl)) + ' ↗</a>';
        }).join('') : '') +
        '</div>' +
      '</div>') : '') +


      '')
      ) +

      '<!-- Actions -->' +
      '<div class="jf-actions">' +
        // HIDDEN FOR NOW (user request: "hide this for now" — the Edit Trip Log
        // button). The click handler below stays wired: it is the only door to the
        // archived write-back, and removing it here rather than deleting the
        // branch means bringing the button back is a one-line revert, not a
        // reintroduction of the seam.
        '' +
        // Plan similar trip (user request — replaces the footer's duplicate
        // Copy CTA; the drawer header still copies the same text). Opens the
        // Trip Designer seeded from the trip this summary describes.
        // …and only once the trip is OVER: a running trip owns this summary, so
        // offering to plan another one under it is a second, competing action.
        (!_activeTripRunning
          ? '<button type="button" class="jf-btn jf-btn-plan" data-jfs-action="plan-similar"><span aria-hidden="true">' + _tsI('svgRefresh', '🔁') + '</span> ' + _esc(_jfT('widget.journal.planSimilar', 'Plan similar trip')) + '</button>'
          : '') +
        // Export PDF works for EVERY summary state (user request: the same
        // export affordance the archived trip had now applies to live
        // summaries + the finish preview). Delete stays history-only.
        // The standalone Export Journal + Share buttons were removed
        // (user request 2026-09) — Export PDF is the single export path.
        '<button type="button" class="jf-btn jf-btn-export" data-jfs-action="export-pdf"><span aria-hidden="true">' + _tsI('svgPrint', '🖨️') + '</span> Export PDF</button>' +
        ((isHistorical && !_onCanvas) ? '<button type="button" class="jf-btn jf-btn-muted" data-jfs-action="delete-trip"><span aria-hidden="true">' + _tsI('svgTrash', '🗑️') + '</span> Delete Trip</button>' : '') +
      '</div>' +
    '</div>' +
  '</div>';

  slotEl.innerHTML = html;

  // The Trip Details tab bar is a single scrolling row (user request
  // 2026-11-27): bring the tab this mount opened on into view, so a restored or
  // code-opened tab (Gear care after a tick, Journal) is never selected
  // off-screen. The journal module owns the measurement.
  if (typeof _tsRevealActiveTab === 'function') _tsRevealActiveTab(slotEl);

  // Trip Details → Timeline: mount the ONE central log into the tab host. It
  // is the same renderer (and therefore the same labels, filters and rows)
  // the Active Trip shows; the structural checks are hidden because a finished
  // trip is a record, not a checklist. Archived day keys are D1-based while the
  // timeline's journal source is D0-based, so the keys are normalized here —
  // never by shifting timestamps inside the renderer.
  if (isHistorical && activeTab === 'timeline') {
    try {
      var tlHost = slotEl.querySelector ? slotEl.querySelector('.jfs-timeline-host') : null;
      if (tlHost && typeof window.atRenderBriefingTimeline === 'function') {
        var tlDaysRaw = (trip && trip.days && typeof trip.days === 'object' && !Array.isArray(trip.days))
          ? trip.days : ((trip && trip.journal && trip.journal.days) ? trip.journal.days : null);
        var tlDays = null;
        if (tlDaysRaw) {
          tlDays = {};
          var tlKeys = Object.keys(tlDaysRaw);
          for (var tli = 0; tli < tlKeys.length; tli++) {
            var tlm = /^D(\d+)$/.exec(tlKeys[tli]);
            var tlKey = tlm ? 'D' + Math.max(0, Number(tlm[1]) - 1) : tlKeys[tli];
            tlDays[tlKey] = tlDaysRaw[tlKeys[tli]];
          }
        }
        var tlCs = {
          startedAt: Number(mp.startedAt || mp.deployedAt || (trip && (trip.startedAt || trip.startTs)) || 0) || 0,
          completedAt: Number(mp.completedAt || (trip && (trip.completedAt || trip.endTs)) || 0) || 0
        };
        window.atRenderBriefingTimeline(
          { querySelector: function (sel) { return sel === '#at-briefing-timeline' ? tlHost : null; } },
          Object.assign({}, trip || {}, mp || {}),
          tlCs,
          // expandEarlier: a finished trip's log is a record — the summary shows
          // every row inline instead of folding the start into "Earlier"
          // (user request 2026-11-20). readOnly: the same finished trip cannot
          // be logged into from its own summary (user report 2026-11-27), so the
          // rows print without log presses, context CTAs or the live cursor.
          { hideChecks: true, expandEarlier: true, readOnly: true, sources: tlDays ? { journal: { days: tlDays } } : null }
        );
      }
    } catch (_) { /* the tab keeps its host; a missing bridge is an empty log */ }
  }

  // GEAR CARE TICKS. Delegated from the slot, installed once: every press
  // re-mounts the widget to repaint the plan, so a listener per row would be a
  // listener more on each tick. The last props are remembered on the slot
  // because the handler outlives this mount and needs the trip it is about.
  if (slotEl) {
    slotEl.__jfLastProps = props;
    if (typeof slotEl.addEventListener === 'function' && !slotEl.__jfCareWired) {
      slotEl.__jfCareWired = true;
      slotEl.addEventListener('click', function (ev) {
        var t = ev && ev.target;
        if (!t || typeof t.closest !== 'function') return;
        var host = t.closest('[data-jfc-care]');
        if (!host) return;
        // Open/close a care item. Done IN PLACE (no remount): the disclosure is
        // pure presentation, and the open set is remembered so a tick's repaint
        // keeps the item open.
        var toggle = t.closest('[data-jfc-care-toggle]');
        if (toggle) {
          var tId = toggle.getAttribute('data-jfc-care-toggle') || '';
          var nowOpen = toggle.getAttribute('aria-expanded') !== 'true';
          if (tId) _jfCareOpen[tId] = nowOpen;
          toggle.setAttribute('aria-expanded', nowOpen ? 'true' : 'false');
          var sec = toggle.parentNode;
          var cbody = sec && sec.querySelector ? sec.querySelector('.jfd-care-body') : null;
          if (cbody) {
            if (nowOpen) cbody.removeAttribute('hidden');
            else cbody.setAttribute('hidden', '');
          }
          var chev = toggle.querySelector ? toggle.querySelector('.jfd-care-chev') : null;
          if (chev) chev.textContent = nowOpen ? '\u25BE' : '\u25B8';
          return;
        }
        var reset = t.closest('[data-jfc-care-reset]');
        var step = reset ? null : t.closest('[data-jfc-care-step]');
        if (!reset && !step) return;
        var key = host.getAttribute('data-jfc-care') || 'current';
        try {
          if (reset) {
            if (typeof _tsCareClearDone === 'function') _tsCareClearDone(key);
          } else if (typeof _tsCareSetDone === 'function') {
            _tsCareSetDone(key, step.getAttribute('data-jfc-care-step') || '',
              step.getAttribute('aria-pressed') !== 'true');
          }
        } catch (_) { return; /* the store refused — leave the plan as it was */ }
        _tsRemount(slotEl, Object.assign({}, slotEl.__jfLastProps || {}, { tab: 'care' }));
      });
    }
  }

  // Tab switching (historical Trip Details: Briefing / Gear Packed / Journal)
  if (isHistorical) {
    var tabBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfd-tab]') : [];
    for (var tb = 0; tb < tabBtns.length; tb++) {
      (function (tbtn) {
        if (tbtn && tbtn.addEventListener) {
          tbtn.addEventListener('click', function () {
            var target = tbtn.getAttribute('data-jfd-tab') || 'briefing';
            _tsSetHistTab(target);
            _tsRemount(slotEl, Object.assign({}, props, { tab: target }));
          });
        }
      })(tabBtns[tb]);
    }
  }

  // Day Pill Switching. Live trip: remember the day (a user choice). ARCHIVED
  // trip (Trip Details from History): view-only — `state` is the LIVE trip's
  // journal, so persisting here wrote the browsed archived day into the current
  // session's journal, and the live journal then opened on a day the user
  // picked while looking at a closed one.
  var pillBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfs-day]') : [];
  for (var pb = 0; pb < pillBtns.length; pb++) {
    (function(btn) {
      if (btn && btn.addEventListener) {
        btn.addEventListener('click', function() {
          var target = btn.getAttribute('data-jfs-day');
          if (target) {
            if (!isHistorical) {
              state.activeDay = target;
              _saveState(state);
            }
            _tsRemount(slotEl, Object.assign({}, props, { activeDay: target }));
          }
        });
      }
    })(pillBtns[pb]);
  }

  // Per-day Briefing tabs (user request 2026-09): the Briefing tab's day
  // pills remount with a dedicated briefDay prop (independent of the
  // journal tab's activeDay) — the forecast card narrows to that day and a
  // Day Detail card adds that day's distance/duration/lunar. "__all" (or
  // no prop) returns to the full multi-day view.
  var bdayBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfd-bday]') : [];
  for (var bb = 0; bb < bdayBtns.length; bb++) {
    (function (btn) {
      if (btn && btn.addEventListener) {
        btn.addEventListener('click', function () {
          var target = btn.getAttribute('data-jfd-bday');
          var next = Object.assign({}, props, { tab: props.tab || 'briefing' });
          next.briefDay = target || null;
          _tsRemount(slotEl, next);
        });
      }
    })(bdayBtns[bb]);
  }

  // Collapsible read-only sections (user request): tapping a section head
  // collapses/expands the body so a long multi-day summary doesn't dump
  // everything at once. Cards start expanded; the chevron flips closed.
  var collapseBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfs-collapse]') : [];
  for (var cb = 0; cb < collapseBtns.length; cb++) {
    (function (h) {
      if (h && h.addEventListener) {
        h.addEventListener('click', function () {
          var card = h.closest ? h.closest('.jfs-collapsible') : null;
          if (!card) return;
          var collapsed = card.classList.toggle('collapsed');
          h.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        });
      }
    })(collapseBtns[cb]);
  }

  // Wire Edit Button Clicks
  var editBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfs-action="edit"], [data-jfs-action="edit-btn"]') : [];
  for (var eb = 0; eb < editBtns.length; eb++) {
    editBtns[eb].addEventListener('click', function() {
      // An ARCHIVED record is edited through its own copy: the save path replaces
      // that entry, so the editor has to know which entry it is sitting over.
      var editProps = _archiveEditable
        ? Object.assign({}, props, { _archiveEntry: trip })
        : props;
      _tsEdit(slotEl, editProps, state, activeDayKey, dayData);
    });
  }

  // Action Buttons
  // The footer copy affordance is RETIRED (it duplicated the header's Copy
  // button, user request) — the drawer header owns copying now.
  var copyHeaderBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="copy"]') : null;
  function handleCopy() {
    var text = tripName + ' — ' + activeDayKey + ' Summary\n' +
      '• Distance: ' + (distNum != null ? distNum + ' km' : '--') + (elevNum != null ? ' (+' + elevNum + 'm)' : '') + '\n' +
      '• Morale: ' + (ratingVal > 0 ? ratingVal.toFixed(1) + ' ★ ' : '') + (dayData.mood || 'Not set') + '\n' +
      '• Pack Delta: ' + (deltaVal || 'On Plan') + '\n' +
      (notes ? '• Notes: ' + notes : '');
    function _copySuccess() {
      if (copyHeaderBtn) copyHeaderBtn.innerHTML = '<span aria-hidden="true">' + _tsI('svgCheck', '✓') + '</span> Copied!';
      setTimeout(function() {
        if (copyHeaderBtn) copyHeaderBtn.innerHTML = '<span aria-hidden="true">' + _tsI('svgCopy', '📋') + '</span> Copy';
      }, 2000);
    }
    function _copyFail() {
      if (copyHeaderBtn) copyHeaderBtn.innerHTML = '<span aria-hidden="true">' + _tsI('svgAlert', '✕') + '</span> Failed';
      setTimeout(function() {
        if (copyHeaderBtn) copyHeaderBtn.innerHTML = '<span aria-hidden="true">' + _tsI('svgCopy', '📋') + '</span> Copy';
      }, 2000);
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(_copySuccess, _copyFail);
    } else if (typeof document !== 'undefined' && document.execCommand) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        ok ? _copySuccess() : _copyFail();
      } catch (_) { _copyFail(); }
    } else {
      _copyFail();
    }
  }
  if (copyHeaderBtn && copyHeaderBtn.addEventListener) copyHeaderBtn.addEventListener('click', handleCopy);

  // Plan similar trip — the drawer header's Copy stays; this CTA hands the
  // trip over to the designer (seeded) instead of copying it.
  var planBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="plan-similar"]') : null;
  if (planBtn && planBtn.addEventListener) {
    planBtn.addEventListener('click', function () { _jfPlanSimilarTrip(trip); });
  }

  // Export PDF — the SINGLE export path for every summary state (live
  // summary, archived Trip Details, finish preview). Routes through the
  // composed trip-pack print feature (user request 2026-09) so ONE document
  // carries the summary stats page plus ONE page per plugin used during the
  // trip (journal / gear pack / pitch) — each page reuses that plugin's own
  // shared renderer (single source of truth). Falls back to printing the
  // visible summary card when the shared feature isn't available.
  var pdfBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="export-pdf"]') : null;
  if (pdfBtn && pdfBtn.addEventListener) {
    pdfBtn.addEventListener('click', function () {
      var exported = _jfExportTripPackPdf(state, trip);
      if (!exported) {
        try { window.print(); } catch (_) {}
        // Confirmation feedback so the tap isn't silent (the actual PDF save
        // happens in the browser's print dialog).
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.gearpack.pdfHint', 'Use the print dialog to save as PDF.')) || 'Use the print dialog to save as PDF.').replace(/^🖨️\s*/, ''), 'info');
          }
        } catch (_) {}
      }
    });
  }

  // Delete trip — confirm, remove from every history store, close the
  // details overlay and refresh the history panel beneath.
  var delBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="delete-trip"]') : null;
  if (delBtn && delBtn.addEventListener) {
    delBtn.addEventListener('click', function () {
      var doDelete = function () {
        _jfDeleteHistoricalTrip(trip);
        // A deleted trip is gone for good, so it gets the settling low pair
        // (user request: "when deleting or discarding a trip"). Best-effort and
        // respectful of the master toggle — playSound is a no-op when sound is
        // off. Appended AFTER the deletion, so it never sounds over a throw.
        try {
          if (window.NotificationCenter && typeof window.NotificationCenter.playSound === 'function') {
            window.NotificationCenter.playSound('discard');
          }
        } catch (_) { /* no sound surface — the toast still confirms */ }
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.tripSummary.deletedToast', 'Trip deleted from history.')) || 'Trip deleted from history.'), 'success');
          }
        } catch (_) {}
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
            window.globalRightInspector.closeSubPanel();
          }
        } catch (_) {}
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.refreshActive === 'function') {
            window.globalRightInspector.refreshActive();
          }
        } catch (_) {}
      };
      // Deleting a history trip is destructive and permanent — ALWAYS show a
      // confirmation (user request). Prefer the destructive-styled modal;
      // fall back to the shared confirm dialog (same dialog family, supports
      // the opts-object contract) so a missing helper can never make Delete
      // fire instantly.
      var _confirmMsg = 'Remove "' + (tripName || 'this trip') + '" from your trip history? This cannot be undone.';
      if (typeof window.globalShowDeleteConfirmModal === 'function') {
        window.globalShowDeleteConfirmModal({
          title: 'Delete Trip',
          message: _confirmMsg,
          confirmLabel: 'Delete',
          onConfirm: doDelete
        });
      } else if (typeof window.globalShowConfirmDialogV2 === 'function') {
        window.globalShowConfirmDialogV2({
          title: 'Delete Trip',
          message: _confirmMsg,
          confirmLabel: 'Delete',
          cancelLabel: 'Cancel',
          type: 'danger',
          onConfirm: doDelete
        });
      } else {
        doDelete();
      }
    });
  }

  var closeBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="close"]') : null;
  if (closeBtn && closeBtn.addEventListener) {
    closeBtn.addEventListener('click', function() {
      if (typeof window !== 'undefined' && window.globalRightInspector) {
        // When mounted in a nested sub-panel (HistoryPanel opens trip details
        // via openSubPanel so the history sheet stays open beneath), close
        // ONLY the overlay — never the whole inspector.
        if (typeof window.globalRightInspector.closeSubPanel === 'function') {
          var inside = slotEl.closest ? slotEl.closest('.insp-subpanel-overlay') : null;
          if (inside) {
            try { window.globalRightInspector.closeSubPanel(); return; } catch (_) {}
          }
        }
        if (typeof window.globalRightInspector.close === 'function') {
          window.globalRightInspector.close();
        }
      }
    });
  }

}


function _tripSummaryResolveTrip(props) {
  props = props || {};
  var trip = props.trip || props.tripObj || null;
  if (trip) return trip;
  try {
    if (typeof window !== 'undefined' && typeof window.atReadLatestArchivedTrip === 'function') {
      var rec = window.atReadLatestArchivedTrip();
      if (rec) return rec;
    }
  } catch (_) { /* no archive seam — fall through to the draft */ }
  try {
    if (typeof window !== 'undefined' && typeof window.atResolveTripSummaryDraft === 'function') {
      var draft = window.atResolveTripSummaryDraft();
      if (draft) return draft;
    }
  } catch (_) { /* no draft seam — the renderer falls back to whatever it has */ }
  return {};
}

/**
 * Mount the recap into `slotEl`. Returns true when a renderer accepted it.
 * Props are normalized here so every caller states the same thing: this is the
 * read-only summary, not the journal editor.
 */
function mountTripSummary(slotEl, props) {
  if (!slotEl) return false;
  props = props || {};
  var mountProps = {
    mode: 'summary',
    readOnly: true,
    summary: true,
    trip: _tripSummaryResolveTrip(props)
  };
  // Caller-supplied view state (active day, tab, briefDay) survives — those are
  // the summary's own re-mount props, and dropping them would reset the reader's
  // day selection on every repaint.
  for (var k in props) {
    if (!Object.prototype.hasOwnProperty.call(props, k)) continue;
    if (k === 'trip' || k === 'tripObj' || k === 'mode' || k === 'readOnly' || k === 'summary') continue;
    mountProps[k] = props[k];
  }
  try {
    if (typeof window !== 'undefined' && typeof window.mountJournalFull === 'function') {
      window.mountJournalFull(slotEl, mountProps);
      return true;
    }
    if (typeof window !== 'undefined' && typeof window.mountJournalFullWidget === 'function') {
      window.mountJournalFullWidget(slotEl, mountProps);
      return true;
    }
  } catch (_) { return false; }
  return false;
}

function unmountTripSummary(slotEl) {
  if (!slotEl) return;
  try {
    if (typeof window !== 'undefined' && typeof window.unmountJournalFull === 'function') {
      window.unmountJournalFull(slotEl);
      return;
    }
  } catch (_) { /* fall through to the plain clear */ }
  try { slotEl.innerHTML = ''; } catch (_) {}
}

if (typeof window !== 'undefined') {
  window.mountTripSummary = mountTripSummary;
  window.unmountTripSummary = unmountTripSummary;
  // The card renderer itself: called by JournalFullWidget's adapter with the
  // journal services the two surfaces share. Published on the same window seam
  // every sibling widget module uses (there is no module importer for it: the
  // widget .mjs files are concatenated into the shell's module block).
  window.mountTripSummaryCard = mountTripSummaryCard;
  window.setTripSummaryDeps = setTripSummaryDeps;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('TripSummary', {
      name: 'Trip Summary',
      category: 'trips',
      icon: '🗂️',
      mount: mountTripSummary,
      unmount: unmountTripSummary
    });
  }
}
