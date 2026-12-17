/**
 * GearPackBulkPatch.mjs — pure decisions for the open checklist's in-place
 * bulk pack/unpack patch.
 *
 * The Edit Pack modal can rebuild its category groups in place when a bulk
 * action only changes ticks. It must fall back to a full canvas re-mount when
 * the drawn row set can change: a recommendation row in the canvas, or a
 * packed row that is a recommendation. These two helpers own that decision so
 * the rule can be tested without the widget sandbox.
 */

// Normalized names of the recommendation rows in the action's subject.
export function gearPackBulkPatchMissingSet(missingList, normName, resolveName) {
  var missing = {};
  var list = Array.isArray(missingList) ? missingList : [];
  var norm = typeof normName === 'function' ? normName : function (v) { return String(v); };
  var resolve = typeof resolveName === 'function' ? resolveName : null;
  for (var i = 0; i < list.length; i++) {
    var m = list[i];
    if (!m) continue;
    var raw = m._name || m.name || m.item || '';
    if (!raw) continue;
    try { missing[norm(raw)] = true; } catch (_) { /* unreadable row name */ }
    if (resolve) {
      var resolved = resolve(list, raw);
      if (resolved) {
        try { missing[norm(resolved)] = true; } catch (_) { /* unreadable row name */ }
      }
    }
  }
  return missing;
}

// True when every named row is a checklist row already drawn in the canvas.
export function gearPackBulkPatchAllowed(mainEl, names, missingNames, normName) {
  if (!mainEl || !Array.isArray(names) || !names.length) return false;
  try {
    if (mainEl.querySelector && mainEl.querySelector('[data-gp-missing]')) return false;
  } catch (_) { return false; }
  var missing = missingNames && typeof missingNames === 'object' ? missingNames : {};
  var norm = typeof normName === 'function' ? normName : function (v) { return String(v); };
  for (var j = 0; j < names.length; j++) {
    var nm = names[j];
    if (!nm) continue;
    var key = '';
    try { key = norm(nm); } catch (_) { key = String(nm); }
    if (missing[key]) return false;
  }
  return true;
}
