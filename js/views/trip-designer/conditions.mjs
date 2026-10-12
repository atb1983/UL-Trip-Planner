/* conditions.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
import { effortGrade } from '/js/services/EffortGrade.mjs';

/**
 * The trip's effort grade — the designer's name for the ONE shared resolver.
 *
 * This used to be a private copy of the activity table (with the table itself
 * living in ./state.mjs as ACTIVITY_INTENSITY). Both are retired: the rule
 * lives in js/services/EffortGrade.mjs, which the Active Trip, the hydration
 * services, the opportunity engine and the Conditions card all read as well, so
 * one trip can no longer be graded two ways (see that module's header for the
 * audit). The function name and its answers are unchanged for built-in
 * activities; what changed is that a stale `intensity` mirror no longer
 * outvotes the activity (a deleted custom activity used to leave a walk graded
 * High), and a custom activity is graded by `customIntensity` however it is
 * read.
 */
globalThis.tdIntensityFor = function tdIntensityFor(activityOrState) {
  return effortGrade(activityOrState);
};

globalThis.tdMountCrewSeed = function tdMountCrewSeed() {
  try {
    var members = tdReadCrewMembers();
    return (members && members.length) ? _tdMemberId(members[0]) : '';
  } catch (_) { return ''; }
};

globalThis.tdCrewPeekLabel = function tdCrewPeekLabel(state) {
  if (!state || !state.crew) return '';
  var ids = String(state.crew).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  if (!ids.length) return '';
  var members = tdReadCrewMembers();
  var byId = {};
  for (var i = 0; i < members.length; i++) byId[_tdMemberId(members[i])] = members[i];
  var names = [];
  for (var j = 0; j < ids.length; j++) {
    var m = byId[ids[j]];
    var name = (m && m.name) ? String(m.name).trim() : (ids[j] === '__self__' ? 'You' : ids[j]);
    if (name && names.indexOf(name) === -1) names.push(name);
  }
  if (names.length <= 2) return names.join(' + ');
  return names.slice(0, 2).join(' + ') + ' +' + (names.length - 2);
};

globalThis.tdIntensityLabel = function tdIntensityLabel(intensity) {
  if (!intensity) return '';
  return tdI18nText('designer.what.intensity.' + intensity,
    intensity.charAt(0).toUpperCase() + intensity.slice(1));
};

globalThis.tdReadCrewMembers = function tdReadCrewMembers() {
  var members = [];
  try {
    var rawExp = window.localStorage && window.localStorage.getItem('crew_explorers_list');
    if (rawExp) {
      var exp = JSON.parse(rawExp);
      if (Array.isArray(exp)) members = members.concat(exp);
    }
    var rawPrt = window.localStorage && window.localStorage.getItem('crew_partners_list');
    if (rawPrt) {
      var prt = JSON.parse(rawPrt);
      if (Array.isArray(prt)) members = members.concat(prt);
    }
  } catch (_) {}
  // NO fabricated fallback. This used to answer with two invented members —
  // "Alex" and "Sam" — whenever both stores were empty, which put two people
  // who do not exist into the Who section AND seeded one of their ids into the
  // deployed trip's crew. An empty roster is now an honest empty list: the Who
  // section renders its own empty state beside the Add tile, which opens the
  // SAME crew-member editor the CrewPanel uses (never invented data). Every
  // reader here handles [] — the peek label, the preset chip and the flash
  // line all map ids to names and fall back to the raw id.
  return members;
};
