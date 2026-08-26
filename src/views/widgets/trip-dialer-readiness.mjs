/** Shared Trip Dialer phase/readiness model. */
export function deriveTripDialerPhase(env) {
  var e = env || {};
  if (!e.draft) return 'idle';
  if (e.tripState === 'complete' || e.completed) return 'wrap';
  if (e.tripState === 'active' || e.active) return 'active';
  return 'prep';
}

export function buildTripDialerReadiness(input) {
  var x = input || {};
  var draft = x.draft || null;
  var plugins = x.plugins || {};
  var enabled = function (name) { return plugins[name] !== false; };
  var startPassed = false;
  if (draft && draft.startDate) {
    var ms = Date.parse(draft.startDate);
    startPassed = !isNaN(ms) && ms < Date.now();
  }
  var hasRoute = !!(draft && (draft.origin || draft.destination));
  var gear = x.gear || { packed: 0, total: 0 };
  var contact = x.emergencyContact || {};
  var weather = x.weatherData;
  var wind = x.peakWind;
  var hazards = !!x.hazardsNeedAck;
  var pillars = [
    { key: 'route', icon: '🚀', label: startPassed ? 'Start date passed — update it' : 'Add a route', done: hasRoute && !startPassed, na: false },
    { key: 'gear', icon: '🎒', label: gear.total > 0 ? gear.packed + ' of ' + gear.total + ' gear packed' : 'Pack your checklist', done: gear.total > 0 && gear.packed === gear.total, na: !enabled('gearManager') },
    { key: 'sos', icon: '📡', label: 'Set an emergency contact', done: !!(contact.name || contact.phone), na: false },
    { key: 'pitch', icon: '🏕️', label: wind != null ? 'Wind ' + wind + ' km/h at camp' : 'Verify camp pitch', done: wind != null && wind <= 20, na: !enabled('pitch') },
    { key: 'weather', icon: '🌤️', label: hazards ? 'Review serious hazards' : 'Review the forecast', done: !!weather && !hazards, na: !enabled('weather') }
  ];
  var applicable = pillars.filter(function (p) { return !p.na; });
  var done = applicable.filter(function (p) { return p.done; }).length;
  var blocker = pillars.find(function (p) { return !p.na && !p.done; }) || null;
  return {
    pct: applicable.length ? Math.round(done * 100 / applicable.length) : 0,
    done: done,
    pending: applicable.length - done,
    blocker: blocker,
    pillars: pillars,
    states: pillars.reduce(function (out, p) { out[p.key] = p.na ? null : p.done; return out; }, {})
  };
}
