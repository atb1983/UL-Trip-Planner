/* renderers.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
// NOTE: the Conditions card's freshness line no longer reads the forecast's
// store stamp — the Offline & freshness card owns that measurement now (see
// tdEnvRenderFreshness), so this module imports nothing from
// offline-readiness.mjs.

// ── The day chips' own words ─────────────────────────────────────────────────
// A chip said "Sun" (and announced "Day 1 · Sun Nov 29") in every language:
// the labels came from the English arrays with no locale in the path, so the
// strip was the one part of a Spanish designer that could not be translated
// (user report 2026-11-29). Intl names the reader's own weekday/month; the
// arrays stay as the fallback for an engine without it.
function _tdEnvLocaleCode() {
  try {
    if (typeof window !== 'undefined' && window.__tripDesignerLocale === 'es') return 'es-ES';
  } catch (_) { /* no window — English arrays below */ }
  return 'en-US';
}
function _tdEnvDayWord(d) {
  if (!d || typeof d.toLocaleDateString !== 'function') return '';
  try {
    var s = d.toLocaleDateString(_tdEnvLocaleCode(), { weekday: 'short' });
    // "dom." in some ICU builds — the chip is one word, not a sentence end.
    if (s) return String(s).replace(/\.$/, '');
  } catch (_) { /* fall through to the arrays */ }
  return (TD_ENV_DAY_NAMES[d.getDay()] || '');
}
function _tdEnvDateWords(d) {
  if (!d || typeof d.toLocaleDateString !== 'function') return '';
  try {
    var s = d.toLocaleDateString(_tdEnvLocaleCode(), { weekday: 'short', day: 'numeric', month: 'short' });
    if (s) return String(s).replace(/\.$/, '');
  } catch (_) { /* fall through to the arrays */ }
  return (TD_ENV_DAY_NAMES[d.getDay()] || '') + ' ' + (TD_ENV_MONTH_NAMES[d.getMonth()] || '') + ' ' + d.getDate();
}
/**
 * The crew roster, with the SAME person stated once.
 *
 * The roster has two writers: the app seeds it (`crew_explorers_list`) and the
 * crew editor writes it (`crew_partners_list`), so one companion can arrive
 * as two records under two ids. The self placeholder (ModalsController's real
 * per-user seed beside CrewPanel's `__self__`) is the known case, but ANY
 * repeated name is the same person on screen.
 *
 * Returns the dropped ids beside the kept records: a caller that owns a
 * SELECTION has to remove them from it, or the invisible copy keeps counting —
 * which is how the Trip Summary drew "Sora, Alejandro, Sora" for two members
 * (user report 2026-11-18).
 */
function _tdDedupeCrewMembers(raw) {
  var members = Array.isArray(raw) ? raw.slice() : [];
  var realByName = {};  // name → first real entry (wins over placeholders)
  var keepIdx = {};     // name → index of the single entry to keep
  var keepIsPh = {};    // name → true when the kept entry is a placeholder
  var drop = {};        // index → true for entries to remove
  for (var di = 0; di < members.length; di++) {
    var dm = members[di] || {};
    var dnm = (dm.name || '').trim();
    if (!dnm) continue;
    var isPh = dm.id === 'explorer_0' || dm.memberId === 'explorer_0' || dm.id === '__self__' || dm.memberId === '__self__';
    if (isPh) {
      if (realByName[dnm] || keepIsPh[dnm]) { drop[di] = true; continue; }
      keepIdx[dnm] = di;
      keepIsPh[dnm] = true;
      continue;
    }
    // Real entry: wins over any placeholder with the same name.
    if (realByName[dnm]) { drop[di] = true; continue; }
    if (keepIsPh[dnm]) drop[keepIdx[dnm]] = true; // replace the placeholder
    realByName[dnm] = dm;
    keepIdx[dnm] = di;
    keepIsPh[dnm] = false;
  }
  var kept = [];
  var droppedIds = {};
  for (var i = 0; i < members.length; i++) {
    if (drop[i]) {
      var did = _tdMemberId(members[i]);
      if (did) droppedIds[String(did)] = true;
      continue;
    }
    kept.push(members[i]);
  }
  // Never drop an id a kept record also carries: a hand-edited roster can
  // repeat an id, and the kept record is the one the grid renders.
  for (var ki = 0; ki < kept.length; ki++) {
    var kid = _tdMemberId(kept[ki]);
    if (kid) delete droppedIds[String(kid)];
  }
  return { members: kept, droppedIds: droppedIds };
}

// The reader THIS view resolves crew ids through, so the Who grid, the summary
// stack and a prefill all see one record per person. The peek label next door
// already collapses repeated names for its text. `tdReadCrewMembers` stays the
// raw persisted read, and nothing new is published on window for this.
function _tdCrewRosterMembers() {
  var raw = (typeof tdReadCrewMembers === 'function') ? (tdReadCrewMembers() || []) : [];
  return _tdDedupeCrewMembers(raw).members;
}

globalThis.tdCrewAvatarStackHtml = function tdCrewAvatarStackHtml(state) {
  if (!state || !state.crew) return '';
  var selected = [];
  String(state.crew).split(',').forEach(function (id) {
    if (id && id.trim()) selected.push(id.trim());
  });
  if (!selected.length) return '';
  // Resolve against the RAW roster: the shadow copy has to resolve to its
  // member for the name below to collapse it. A deduped lookup would answer
  // the raw id instead and draw the duplicate as a third, unknown tile.
  var members = (typeof tdReadCrewMembers === 'function') ? (tdReadCrewMembers() || []) : [];
  var byId = {};
  for (var i = 0; i < members.length; i++) byId[_tdMemberId(members[i])] = members[i];
  // ONE TILE PER NAME: the id list alone drew the roster's duplicate copy as
  // an extra avatar, so two members read as three on the same row.
  var seenNames = {};
  var entries = [];
  for (var k = 0; k < selected.length; k++) {
    var mk = byId[selected[k]] || {};
    var nm = (mk.name != null && mk.name !== '') ? String(mk.name) : String(selected[k]);
    var nameKey = nm.trim().toLowerCase();
    if (!nameKey || seenNames[nameKey]) continue;
    seenNames[nameKey] = true;
    entries.push({ m: mk, name: nm });
  }
  if (!entries.length) return '';
  var MAX_SHOWN = 5;
  var shown = entries.slice(0, MAX_SHOWN);
  var extra = entries.length - shown.length;
  var labelNames = [];
  for (var ki2 = 0; ki2 < entries.length; ki2++) labelNames.push(entries[ki2].name);
  var html = '<span class="td-crew-stack" role="img" aria-label="' + _tdEsc(labelNames.join(', ')) + '">';
  for (var j = 0; j < shown.length; j++) {
    var m = shown[j].m;
    var name = shown[j].name;
    var emoji = m.emoji || (m.name ? String(m.name).charAt(0).toUpperCase() : '?');
    var bg = _tdSafeBg(m.bg);
    var img = (m.imgUrl && typeof m.imgUrl === 'string' && m.imgUrl.trim()) ? m.imgUrl.trim() : '';
    var style;
    var content;
    if (img) {
      // Strip quotes/parens/backslash so the URL can't escape the shorthand.
      var safeUrl = img.replace(/["'()\\]/g, '');
      style = 'background-image:url(' + safeUrl + ');background-size:cover;background-position:center';
      content = '';
    } else if (bg) {
      style = 'background:' + bg;
      content = _tdEsc(emoji);
    } else {
      style = 'background:linear-gradient(135deg, var(--td-accent, #06b6d4) 0%, var(--td-accent-blue, #3b82f6) 100%)';
      content = _tdEsc(emoji);
    }
    html += '<span class="td-crew-mini" style="' + style + '" title="' + _tdEsc(name) + '">' + content + '</span>';
  }
  if (extra > 0) {
    html += '<span class="td-crew-mini td-crew-more" title="' + entries.length + ' ' + _tdEsc(tdResolveBadgeText('designer.insp.summary.crew', 'Crew')) + '">+' + extra + '</span>';
  }
  html += '</span>';
  return html;
};

// Crew-selection session persistence (user request 2026-09): the designer
// remembers the crew you picked last session and restores it on the next
// fresh mount — unless you hit Reset, which clears the key (tdClearForm).
// Stored as the same CSV of member ids as state.crew; reads are filtered
// against the current member list so deleted members never resurface.
var TD_CREW_PERSIST_KEY = 'td_designer_crew_selection';
globalThis._tdPersistCrew = function _tdPersistCrew(crewCsv) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (crewCsv && String(crewCsv).trim()) {
      window.localStorage.setItem(TD_CREW_PERSIST_KEY, String(crewCsv));
    } else {
      window.localStorage.removeItem(TD_CREW_PERSIST_KEY);
    }
  } catch (_) { /* storage unavailable — persistence is best-effort */ }
};
globalThis._tdReadPersistedCrew = function _tdReadPersistedCrew() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem(TD_CREW_PERSIST_KEY);
    if (!raw) return null;
    return String(raw).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  } catch (_) { return null; }
};
globalThis._tdClearPersistedCrew = function _tdClearPersistedCrew() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(TD_CREW_PERSIST_KEY);
    }
  } catch (_) {}
};

// What the crew should be when a surface PREFILLS a trip — a quick preset or a
// suggested idea chip (user report: after a preset, Who showed nobody
// selected). A preset names an activity, a length and a distance; it does not
// name the people, and every preset's `crew` is 'solo', which is a trip MODE
// (adventure team off), not a member id — the render's leader invariant
// deliberately exempts it. Writing 'solo' over the row therefore left zero
// avatars pressed while state claimed a crew.
//
// The crew for a prefill is the one the user took on the previous trip
// (persisted, filtered to members that still exist), else the leader. A
// `preferred` CSV (a suggestion's personal crew from trip history) wins when
// it resolves to live members. Rendered by tdRenderCrewMembers, which also
// re-asserts the leader, so this and the invariant cannot disagree.
globalThis.tdResolveCrewForPrefill = function tdResolveCrewForPrefill(preferredCsv) {
  var teamOn = (typeof tdIsPluginEnabled !== 'function') || tdIsPluginEnabled('adventureTeam');
  // The deduped roster: a prefill must never seed the shadow copy of a
  // companion the grid shows once.
  var members = _tdCrewRosterMembers();
  // No roster (or the adventure team is off) → the mode, exactly as before:
  // there is no member to select, and inventing one is the retired fallback.
  if (!teamOn || !members.length) return 'solo';
  var live = {};
  var order = [];
  for (var mi = 0; mi < members.length; mi++) {
    var mid = _tdMemberId(members[mi]);
    if (!mid) continue;
    live[mid] = true;
    order.push(mid);
  }
  var pick = function (csv) {
    var out = [];
    String(csv == null ? '' : csv).split(',').forEach(function (id) {
      id = id.trim();
      if (id && live[id] && out.indexOf(id) === -1) out.push(id);
    });
    return out;
  };
  var ids = pick(preferredCsv);
  if (!ids.length) ids = pick((_tdReadPersistedCrew() || []).join(','));
  if (!ids.length) ids = [order[0]];
  var csv = ids.join(',');
  // Persist the seed too: the next trip starts from this crew instead of
  // re-deriving it, and a Reset-cleared selection stays cleared.
  if (csv) _tdPersistCrew(csv);
  return csv;
};

globalThis.tdRenderCrewMembers = function tdRenderCrewMembers(canvasEl, opts) {
  const container = canvasEl.querySelector('#td-crew-members-list');
  if (!container) return;
  // Reset renders crew with NO selection (opts.noAutoSeed): the blank-slate
  // contract must not quietly re-select the first explorer on reset.
  var noAutoSeed = !!(opts && opts.noAutoSeed);

  // One record per person (see _tdDedupeCrewMembers), plus the ids that were
  // dropped so the SELECTION can drop them too.
  var dedupedRoster = _tdDedupeCrewMembers(tdReadCrewMembers());
  var members = dedupedRoster.members;
  var shadowIds = dedupedRoster.droppedIds || {};

  const state = tdGetState();
  const selectedIds = new Set();
  if (state.crew && state.crew.trim()) {
    state.crew.split(',').forEach(function (id) {
      if (id.trim()) selectedIds.add(id.trim());
    });
  } else if (!state.crew && members[0] && !noAutoSeed) {
    // Session persistence (user request 2026-09): a fresh designer mount
    // restores the crew selection from the last session — filtered to
    // members that still exist — unless the user reset the form (Reset
    // clears the persisted key AND passes noAutoSeed, so reset stays blank).
    var restored = _tdReadPersistedCrew();
    if (restored && restored.length) {
      var byId = {};
      for (var pm = 0; pm < members.length; pm++) byId[_tdMemberId(members[pm])] = members[pm];
      var added = 0;
      for (var ri = 0; ri < restored.length; ri++) {
        if (byId[restored[ri]]) { selectedIds.add(restored[ri]); added++; }
      }
      // The leader is forced in by the render invariant below, not here: a
      // restored selection from an older session may predate the rule, but
      // that is now the same statement for EVERY path.
      if (added) state.crew = Array.from(selectedIds).join(',');
    }
    if (!state.crew && members[0] && !noAutoSeed) {
      // First mount with no persisted selection: seed with the first
      // member — unless the trip is a solo trip (crew='solo'), which is a
      // mode, not a member id. Reset skips this branch (noAutoSeed) so a
      // reset never revives a previous crew; the leader invariant below
      // still selects the leader, because the leader is part of who is
      // going — a blank Who was a seeding gap, not a contract (user decision).
      var firstId = _tdMemberId(members[0]);
      selectedIds.add(firstId);
      state.crew = firstId;
    }
  }

  // THE CREW LEADER IS ALWAYS SELECTED — as a RENDER invariant, not as three
  // scattered guards.
  //
  // "The first member is the trip leader" was previously enforced in three
  // separate places: the click handler refuses to deselect them, the session
  // restore path forces them back in, and a first mount seeds them. None of
  // them ran on the ORDINARY render path, so any selection that arrived
  // without the leader left it unselected — the row rendered with
  // aria-pressed="false" and no .selected class while the app still called
  // them the leader (user report).
  //
  // It is stated once, here, AFTER every way of arriving at a selection has
  // run, so no path can produce a crew whose leader is not in it. This is
  // also the one place the invariant now lives: the restore branch above
  // carried its own leader-add, which was the same statement for one path
  // out of three, and it is gone.
  //
  // Reset (opts.noAutoSeed) is deliberately NOT exempt: the leader is part of
  // who is going, so a blank Who was never true — it was a seeding gap (user
  // decision). The persisted selection is still cleared by Reset, so the next
  // mount comes up on the leader rather than an old crew.
  // ...but the SOLO mode is exempt, and it has to be. `crew === 'solo'` is a
  // trip MODE, not a member id: HydrationTrackerWidget, trailTipsData and the
  // inspector all branch on that exact string, so appending the leader to it
  // produced `solo,alex`, which matches none of them — a solo trip silently
  // lost its own hydration factor and its tips. The solo default is written by
  // misc-utils when the adventure-team toggle is off, and that is a statement
  // about the trip, not a member selection, so nothing is forced into it.
  // A ROSTER'S SHADOW COPY LEAVES THE SELECTION WITH IT. The grid shows one row
  // per name (see _tdDedupeCrewMembers), so `state.crew` names that row; left
  // in, the invisible duplicate still reached the Trip Summary stack, the
  // deploy gate's headcount and the hydration participants (user report
  // 2026-11-18: two members, the summary read "Sora, Alejandro, Sora"). This
  // runs after every way of arriving at a selection and before the leader
  // invariant, so the invariant still forces the leader back in.
  if (Object.keys(shadowIds).length) {
    var shadowBefore = selectedIds.size;
    Object.keys(shadowIds).forEach(function (sid) { selectedIds.delete(sid); });
    if (selectedIds.size !== shadowBefore) state.crew = Array.from(selectedIds).join(',');
  }

  var crewIsSoloMode = String(state.crew || '').trim().toLowerCase() === 'solo';
  var leaderId = members.length ? _tdMemberId(members[0]) : null;
  if (leaderId && !crewIsSoloMode && !selectedIds.has(leaderId)) {
    selectedIds.add(leaderId);
    state.crew = Array.from(selectedIds).join(',');
  }

  var html = '';
  // Empty roster: state the gap and keep the Add tile — the one control that
  // can resolve it — instead of seeding invented members (conditions.mjs
  // returns [] now; the inventing fallback is retired). `role="status"` so a
  // screen reader hears the reason the grid is empty.
  if (!members.length) {
    // A concrete id list cannot be backed by an empty roster, so a leftover
    // selection is dropped here rather than left to count people who no longer
    // exist in the deploy gate. `solo` is exempt: it is a trip MODE (adventure
    // team off), not a member id.
    if (state.crew && String(state.crew).trim().toLowerCase() !== 'solo') state.crew = '';
    // The persisted selection cannot be restored against an empty roster (the
    // restore path filters it by the member list), so it goes with the members
    // that backed it rather than being left behind looking like an answer.
    _tdClearPersistedCrew();
    html += '<div class="crew-empty" id="td-crew-empty" role="status">'
      + '<span class="crew-empty-ico" aria-hidden="true">👥</span>'
      + '<div class="crew-empty-title">' + _tdEsc(tdI18nText('designer.who.emptyTitle', 'No one on the crew roster yet')) + '</div>'
      + '<div class="crew-empty-desc">' + _tdEsc(tdI18nText('designer.who.emptyDesc', 'Add a person or a pet companion, then pick who is coming on this trip.')) + '</div>'
      + '</div>';
  }
  var fallbackBg = 'linear-gradient(135deg, #3b82f6 0%, #0ea5e9 100%)';
  for (var i = 0; i < members.length; i++) {
    var m = members[i];
    var id = _tdMemberId(m);
    var isSelected = selectedIds.has(id);
    var bg = _tdSafeBg(m.bg) || fallbackBg;
    var weight = m.weight || 70;
    var emoji = m.emoji || (m.name ? m.name.charAt(0).toUpperCase() : '?');
    var safeName = _tdEsc(m.name);
    var safeId = _tdEsc(id);
    var label = _tdEsc(m.name + ' - ' + weight + 'kg');

    html += '<div class="crew-member ' + (isSelected ? 'selected' : '') + '" role="button" aria-pressed="' + (isSelected ? 'true' : 'false') + '" tabindex="0" data-id="' + safeId + '" aria-label="' + label + '">'
      + '<div class="avatar" style="background: ' + bg + ';">' + emoji + '</div>'
      + '<div class="name">' + safeName + '</div>'
      + '<div class="weight">' + weight + 'kg</div>'
      + (isSelected ? '<div class="check">✓</div>' : '')
      + '</div>';
  }
  // Localized through the designer's own resolver (tdI18nText), with the
  // English literal as the fallback — same seam the Dedup labels above use.
  html += '<div class="crew-member crew-add" role="button" aria-pressed="false" tabindex="0" aria-label="'
    + _tdEsc(tdI18nText('designer.who.addAria', 'Add person or pet companion')) + '" id="td-add-crew-member">'
    + '<div class="avatar">+</div>'
    + '<div class="name">' + _tdEsc(tdI18nText('designer.who.add', 'Add')) + '</div>'
    + '</div>';

  container.innerHTML = html;

  // The badge is NOT this render's to write: it is the exception slot owned by
  // the inspector's badge state machine (missing required / past start). A
  // roster with people on it is a success, so it says nothing here — the crew
  // names in the peek already state who is coming, and "✓ 2 selected" was a
  // green pill restating them.

  // Deselecting the leader is refused the same way the last-member guard
  // works — a brief shake + the aria-live hint, no toast/dialog — so the
  // user gets told WHY it will not move rather than watching the row refuse
  // silently. `leaderId` is the one declared by the render invariant above; it
  // used to be recomputed here, which is how the two could drift.

  // Wire avatar click handlers
  members.forEach(function (m) {
    const memberId = _tdMemberId(m);
    const el = canvasEl.querySelector('[data-id="' + memberId + '"]');
    if (el && typeof el.addEventListener === 'function') {
      el.addEventListener('click', function () {
        var refuse = function () {
          if (el.classList) {
            el.classList.add('crew-keep-one');
            clearTimeout(el._tdKeepOneTimer);
            el._tdKeepOneTimer = setTimeout(function () {
              if (el.classList) el.classList.remove('crew-keep-one');
            }, 600);
          }
          tdFlashCrewKeepOneNote(canvasEl);
        };
        if (selectedIds.has(memberId) && selectedIds.size === 1) {
          // At least one adventurer must stay in the crew (user request):
          // the last selected member cannot be deselected.
          refuse();
          return;
        }
        if (selectedIds.has(memberId) && memberId === leaderId) {
          // The trip leader is always selected (user request).
          refuse();
          return;
        }
        if (selectedIds.has(memberId)) {
          selectedIds.delete(memberId);
        } else {
          selectedIds.add(memberId);
        }
        state.crew = Array.from(selectedIds).join(',');
        _tdPersistCrew(state.crew);
        tdRenderCrewMembers(canvasEl);
        tdRefreshCompletion(canvasEl, state);
        tdScheduleInspectorRefresh(canvasEl);
      });
    }
  });

  const addBtn = canvasEl.querySelector('#td-add-crew-member');
  if (addBtn && typeof addBtn.addEventListener === 'function') {
    addBtn.addEventListener('click', function () {
      // Reuse the Crew panel's full add-member form (role, image, pet size,
      // notes) so both surfaces write the same member shape to the same
      // stores. On save, refresh the picker + state and select the member.
      if (typeof window !== 'undefined' && typeof window.globalOpenCrewMemberEditor === 'function') {
        window.globalOpenCrewMemberEditor('explorer', {
          onSaved: function (saved) {
            if (!saved) return;
            var st2 = tdGetState();
            var ids2 = new Set();
            if (st2.crew) {
              st2.crew.split(',').forEach(function (sid) { if (sid.trim()) ids2.add(sid.trim()); });
            }
            ids2.add(_tdMemberId(saved));
            st2.crew = Array.from(ids2).join(',');
            if (canvasEl) {
              tdRenderCrewMembers(canvasEl);
              tdRefreshCompletion(canvasEl, st2);
              tdScheduleInspectorRefresh(canvasEl);
            }
          }
        });
        return;
      }
      // No shared editor (isolated/legacy context) — nothing to open.
    });
  }
};

// Canonical deduction label → i18n key (user request 2026-09): the
// canonical emits English labels (internal grouping matches on them); the
// RENDER layer localizes. Unknown/advisory-derived labels fall back to the
// label text unchanged.
const _TD_DED_LABEL_KEYS = {
  'Wind impact': 'wind',
  'Rain impact': 'rain',
  'Temp impact': 'temp',
  'UV exposure': 'uv',
  'Pack weight': 'pack',
  'Route pacing': 'route',
  'Night safety': 'night',
  'No headlamp': 'headlamp',
  'Hydration demand': 'hydration',
  'Tick season': 'tick',
  'Hunting season': 'hunting'
};
function _tdDedText(label) {
  const k = _TD_DED_LABEL_KEYS[label];
  return k ? tdI18nText('widget.score.ded.' + k, label) : (label || '');
}

globalThis.tdEscapeHtml = function tdEscapeHtml(str) {
  if (typeof str !== 'string') return '';
  // & first (so an escaped entity is not double-escaped), then both quote
  // characters: every attribute in this view is double-quoted today, so the
  // single-quote arm is defence in depth for the day one is written with
  // '...' — the escaping boundary must not depend on the quoting style of
  // each call site.
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

/** Shared rich confirm for time changes (user request): the SAME compare
 *  dialog — "Your start/return" vs "Recommended", plus the recommendation's
 *  reason — is shown by the conditions-sidebar apply pills AND every Fix /
 *  adjust-times button (tdFixPastStart), so the user always sees the same
 *  information before a start/return changes. Renders through
 *  globalShowConfirmDialogV2's messageHtml (trusted-markup path — every
 *  interpolated value is escaped here). */
globalThis.tdTimeCompareConfirmHtml = function tdTimeCompareConfirmHtml(o) {
  var esc = tdEscapeHtml;
  var rows = '';
  if (o && Array.isArray(o.rows) && o.rows.length) {
    rows = '<div class="gconfirm-compare">' + o.rows.map(function (r) {
      return '<div class="gconfirm-compare-row' + (r.rec ? ' rec' : '') + '">'
        + '<span class="gconfirm-compare-lbl">' + esc(r.label) + '</span>'
        + '<span class="gconfirm-compare-val">' + esc(r.value) + '</span>'
        + '</div>';
    }).join('') + '</div>';
  }
  var tip = (o && o.tip)
    ? '<div class="gconfirm-compare-tip"><span aria-hidden="true">💡</span><span>' + esc(o.tip) + '</span></div>'
    : '';
  return rows + tip;
};

globalThis.tdShowTimeChangeConfirm = function tdShowTimeChangeConfirm(o) {
  var run = function () { if (o && typeof o.onConfirm === 'function') o.onConfirm(); };
  var _tdT = function (k, fb) { try { var v = (typeof window !== 'undefined' && window.globalT) ? window.globalT(k, fb) : fb; return (v && v !== k) ? v : fb; } catch (_) { return fb; } };
  if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
    window.globalShowConfirmDialogV2({
      title: (o && o.title) || _tdT('common.confirmTitle', 'Confirm?'),
      messageHtml: tdTimeCompareConfirmHtml(o),
      confirmLabel: (o && o.confirmLabel) || _tdT('common.confirm', 'Confirm'),
      cancelLabel: (o && o.cancelLabel) || _tdT('common.cancel', 'Cancel'),
      type: 'info',
      onConfirm: run
    });
  } else {
    run();
  }
};

/** Current trip return label for the compare dialog (start + duration). */
globalThis.tdCurrentReturnLabel = function tdCurrentReturnLabel(s) {
  try {
    if (!s || !s.startDate) return '';
    var start = new Date(s.startDate);
    if (isNaN(start.getTime())) return '';
    // The trip's OWN return (see tdTripEndDate) — this used to be
    // `start + durationDays·24h`, which stated a return the plan does not
    // have: a 1-day trip read as +24h (the next morning) instead of the same
    // evening, and an overnight read the next EVENING instead of its morning.
    // It is the "Your return" value in the apply-confirmation dialog, so it
    // has to be the same end the pill and the trip range state.
    var end = (typeof tdTripEndDate === 'function') ? tdTripEndDate(s) : null;
    if (!end) {
      var dur = (typeof s.durationDays === 'number' && s.durationDays > 0) ? s.durationDays : 1;
      end = new Date(start.getTime() + dur * 86400000);
    }
    if (isNaN(end.getTime())) return '';
    return (typeof tdFormatDateSmart === 'function')
      ? tdFormatDateSmart(end.toISOString())
      : String(end);
  } catch (_) { return ''; }
};

/**
 * @param {Element} card the Conditions card instance
 * @param {object} state trip state
 * @param {object|null} wxRaw the env payload the card was rendered from, so a
 *   day chip can state that day's own rain (chance + amount) in its accessible
 *   name without a second read of the payload. Optional: the visible one-line
 *   label never depends on it.
 */
globalThis.tdEnvRenderDayStrip = function tdEnvRenderDayStrip(card, state, wxRaw) {
  var strip = card.querySelector('#td-env-day-strip');
  if (!strip) return;
  // The chip tap re-renders THIS card (not the document's #td-canvas-env,
  // which may be a different instance when the same preview is mounted on
  // another surface via window.ConditionsPreview).
  var previewCard = card;
  // The day-row wrapper holds the date-label button + the chip strip; it hides
  // together with the strip (the date button moved from the header into the day
  // row). It used to hide for a single-day trip too — see the dayChips guard
  // below, which is about the D1…Dn chips only, never about this row.
  var dayRow = card.querySelector('#td-env-day-row');
  // A hidden strip must not KEEP the previous window's chips: each chip carries
  // the last trip's dates in data-date/title/aria-label, and any pass that
  // shows the row again would reveal another trip's days (the reported card had
  // D1/D2 chips for a window its own empty strip said did not exist).
  var hideStrip = function () {
    strip.hidden = true;
    if (dayRow) dayRow.hidden = true;
    strip.innerHTML = '';
  };
  if (!state.startDate || !state.durationDays) { hideStrip(); return; }
  var start = new Date(state.startDate);
  if (isNaN(start.getTime())) { hideStrip(); return; }
  // The trip's CALENDAR span, from the shared resolver (environment.mjs) — the
  // same count the day-index validator and the window aggregate use, so a chip
  // can never exist for a day the card refuses to narrow to (and vice versa).
  // An overnight plan whose durationDays is ~0.48 still spans 2 calendar days.
  var calendarDays = (typeof globalThis.tdEnvCalendarDayCount === 'function')
    ? globalThis.tdEnvCalendarDayCount(state)
    : 1;
  // A ONE-day trip has no D1…Dn chips to choose between, but NOW and TRIP are
  // still two different readings and both stay (user request: "if it's a daytrip
  // we still need to show the NOW and TRIP tabs"): NOW is a point in time, TRIP
  // is the day's own range across its hours — the same distinction a multi-day
  // trip offers, and hiding the row took both away along with the one day chip
  // that had nothing to select. So the row goes only when the trip has no
  // readable day at all (the two guards above), and the day chips are what a
  // single-day trip loses.
  var dayChips = calendarDays >= 2 ? calendarDays : 0;
  strip.hidden = false;
  if (dayRow) dayRow.hidden = false;
  // WHICH scope is on screen — the ONE resolver (environment.mjs), not a second
  // comparison here: 0-based trip-day index, or -1 for the whole window. The
  // strip, the conditions card and the hazard window all read THIS, so the
  // highlighted chip and the numbers under it can never disagree.
  var scopeIdx = (typeof globalThis.tdEnvPreviewDayIndex === 'function')
    ? globalThis.tdEnvPreviewDayIndex(state) : -1;
  strip.innerHTML = '';
  // Three scopes, one row (user request: add a NOW option):
  //   NOW  — the live current reading at this card's location (the realtime
  //          slot). Not a day, not the window, so the banner shows single
  //          values and no min/max: a current reading has no range to state.
  //   ALL  — the whole trip window (a min/max across every day).
  //   D1…  — one day.
  // NOW leads, then ALL, then the days — the widest scopes first, so narrowing
  // reads left-to-right and "the trip" is never the absence of a tap.
  var isNow = (typeof globalThis.tdEnvPreviewIsNow === 'function')
    ? globalThis.tdEnvPreviewIsNow(state) : false;
  var nowChip = document.createElement('button');
  nowChip.type = 'button';
  nowChip.className = 'td-env-day-chip td-env-day-chip--now wt-mn-tab' + (isNow ? ' active' : '');
  nowChip.setAttribute('data-date', '');
  nowChip.setAttribute('data-scope', 'now');
  nowChip.setAttribute('aria-label', tdI18nText('designer.env.day.nowAria', 'Current conditions now'));
  var nowSpan = document.createElement('span');
  nowSpan.className = 'td-env-day-all';
  nowSpan.setAttribute('data-i18n', 'designer.env.day.now');
  nowSpan.textContent = tdI18nText('designer.env.day.now', 'Now');
  nowChip.appendChild(nowSpan);
  (function (chipEl) {
    chipEl.addEventListener('click', function () {
      // Now is its OWN scope, so it clears BOTH selectors: the day (else the
      // day aggregate would still narrow the card) and the Now flag.
      globalThis._tdEnvPreviewDay = null;
      globalThis._tdEnvPreviewNow = true;
      var s = state || (typeof tdGetState === 'function' ? tdGetState() : null);
      if (!s) return;
      tdRefreshEnvironmentPreview(null, s, previewCard);
    });
  })(nowChip);
  strip.appendChild(nowChip);
  // TRIP chip (user request: "rename ALL to Trip"): it selects the WHOLE TRIP —
  // variable conditions, hazards across every day — and the day chips narrow
  // from it. The old word "All" answered a question about the STRIP OF DAYS
  // ("all days?") rather than naming what the chip actually selects, and it sat
  // next to "Now" and "Day 2" as if it were a peer of them. The band caption's
  // sibling key (designer.env.band.scopeAll) carries the same word, so the chip
  // and the caption it sits under cannot state one scope in two vocabularies.
  var allChip = document.createElement('button');
  allChip.type = 'button';
  allChip.className = 'td-env-day-chip td-env-day-chip--all wt-mn-tab' + (!isNow && scopeIdx < 0 ? ' active' : '');
  allChip.setAttribute('data-date', '');
  allChip.setAttribute('data-scope', 'all');
  allChip.setAttribute('aria-label', tdI18nText('designer.env.day.allAria', 'Whole trip'));
  var allSpan = document.createElement('span');
  allSpan.className = 'td-env-day-all';
  // Rendered text AND the key: the strip is rebuilt on every conditions
  // refresh (so the label is correct with no extra pass), and the attribute
  // keeps it translatable by the shell's walker if a locale switch ever lands
  // between two refreshes.
  allSpan.setAttribute('data-i18n', 'designer.env.day.all');
  allSpan.textContent = tdI18nText('designer.env.day.all', 'Trip');
  allChip.appendChild(allSpan);
  (function (chipEl) {
    chipEl.addEventListener('click', function () {
      // Preview-only, exactly like a day chip: clear the explicit day so the
      // scope resolver answers -1 (the window) without touching the trip's
      // real start date. Re-rendered from the state THIS card was rendered
      // from (see the day-chip note below).
      globalThis._tdEnvPreviewDay = null;
      // All is a scope of its own: leaving Now must clear its flag, or the
      // window summary the user asked for would never come back.
      globalThis._tdEnvPreviewNow = false;
      var s = state || (typeof tdGetState === 'function' ? tdGetState() : null);
      if (!s) return;
      tdRefreshEnvironmentPreview(null, s, previewCard);
    });
  })(allChip);
  strip.appendChild(allChip);
  for (var i = 0; i < dayChips; i++) {
    var d = new Date(start.getTime() + i * 86400000);
    var dateStr = tdFormatDateToISO(d);
    var chip = document.createElement('button');
    chip.type = 'button';
    // The chip's ACTIVE state is its scope index (not a date-string compare):
    // a tap on the trip's first day is a real selection now, so it must read
    // active while the All chip loses it. The chip uses the CANONICAL day-tab
    // pill (.wt-mn-tab, shared with WeatherTimeline); the td-env-day class
    // only carries the one-line name + month-prefixed day layout (user
    // request: "place it in 1 line, add a prefix the day" — the month prefix
    // restores the month context the removed date label used to carry).
    chip.className = 'td-env-day-chip wt-mn-tab' + (scopeIdx === i ? ' active' : '');
    chip.setAttribute('data-date', dateStr);
    // The chip's VISIBLE label stays one line ("D1 WED", user decision), so
    // the day's own rain rides its accessible name and tooltip: chance first,
    // amount second — the same order the Conditions tile uses. Read from the
    // payload this card was rendered from; a day the payload cannot describe
    // leaves the name at the date alone rather than borrowing another day's
    // numbers.
    var _dayWx = '';
    if (wxRaw && typeof globalThis.tdEnvDayAggregate === 'function') {
      try {
        var _dAgg = globalThis.tdEnvDayAggregate(state, wxRaw, null, i);
        if (_dAgg && _dAgg.rainHi != null) _dayWx += Math.round(_dAgg.rainHi) + '%';
        if (_dAgg && typeof _dAgg.precipMm === 'number' && _dAgg.precipMm > 0) {
          var _mmVal = String(_dAgg.precipMm >= 10
            ? Math.round(_dAgg.precipMm) : Math.round(_dAgg.precipMm * 10) / 10);
          _dayWx += (_dayWx ? ' \u00B7 ' : '') + tdI18nText('designer.env.mm', '{mm} mm').replace('{mm}', _mmVal);
        }
      } catch (_) { _dayWx = ''; }
    }
    // The visible label is ONE word now, so the ordinal and the exact date live
    // here: "Day 2 · Thu Nov 12 · 92% · 1.1 mm". The ordinal is the same key the
    // card's own scope caption uses (designer.env.band.scopeDay), so the chip
    // and the caption cannot name the same day two ways.
    var _dayNo = (typeof tdI18nFmt === 'function')
      ? tdI18nFmt('designer.env.band.scopeDay', 'Day {n}', { n: String(i + 1) })
      : 'Day ' + (i + 1);
    var _dayAria = _dayNo + ' \u00B7 ' + _tdEnvDateWords(d)
      + (_dayWx ? ' \u00B7 ' + _dayWx : '');
    chip.setAttribute('aria-label', _dayAria);
    chip.setAttribute('title', _dayAria);
    // ONE WORD per day chip — the WEEKDAY (user request 2026-11: "we could
    // condense this a bit"). "D1 WED" said one fact twice: the ordinal is
    // already the card's own scope caption ("Day 1") the moment that day is
    // selected, and the exact date rides the accessible name, so the chip
    // spends its width on the one token only the chip can show at a glance.
    var nameSpan = document.createElement('span');
    nameSpan.className = 'td-env-day-name';
    nameSpan.textContent = _tdEnvDayWord(d);
    chip.appendChild(nameSpan);
    (function (chipEl, dayStr) {
      chipEl.addEventListener('click', function () {
        // Preview-only: switch the conditions to that day without touching
        // the trip's real start date (user request). The chip that matches
        // the preview day carries .active on the next render.
        globalThis._tdEnvPreviewDay = dayStr;
        // Tapping a day leaves the Now scope, same as it leaves All.
        globalThis._tdEnvPreviewNow = false;
        // Re-render with the state THIS card was rendered from, not the
        // designer's global (user report: in the Briefing's Conditions
        // Preview, pressing a day chip showed "Waiting for a start date"
        // because tdGetState() is the designer's scratch state — which may
        // lack a startDate — while the briefing card was rendered from its
        // own draft-derived state). Falls back to tdGetState() only when no
        // state was passed to the strip render.
        var s = state || (typeof tdGetState === 'function' ? tdGetState() : null);
        if (!s) return;
        tdRefreshEnvironmentPreview(null, s, previewCard);
      });
    })(chip, dateStr);
    strip.appendChild(chip);
  }
};

globalThis.tdEnvRenderDemoBadge = function tdEnvRenderDemoBadge(card) {
  if (!card || typeof card.querySelector !== 'function') return;
  var slot = card.querySelector('#td-env-demo-badge');
  if (!slot) return;
  var isDemo = !tdWeatherLive();
  if (!isDemo) { slot.hidden = true; slot.innerHTML = ''; return; }
  var badgeKey = '';
  try {
    var PKA = (typeof window !== 'undefined') ? window.PluginKeyAvailability : null;
    if (PKA && typeof PKA.computeStatus === 'function') {
      var st = PKA.computeStatus('weather');
      badgeKey = st && st.keyName ? String(st.keyName) : '';
    }
  } catch (_) { /* best-effort badge key */ }
  var title = tdI18nText('widget.forecast.demo.badgeTitle.apiKey', 'Weather API key required for live data — showing DEMO. Click to manage API keys')
    + (badgeKey ? ' (' + badgeKey + ')' : '');
  slot.innerHTML = '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"'
    + ' aria-label="' + tdI18nText('designer.env.demo.badgeAria', 'DEMO — add API key') + '"'
    + ' title="' + title + '">'
    + '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> '
    + tdI18nText('designer.env.demo.badge', 'DEMO')
    + '</span>';
  slot.hidden = false;
};

// Trip range line (user request): the Conditions card opens with the
// trip's actual date range — the designer-selected start (day + exact
// time) → the planned end = start + durationDays — so the briefing panel
// always shows WHEN the trip runs, not just the weather for it. Renders
// only when a start date AND a positive duration exist (the freshness /
// empty states own the no-start-date messaging). Date strings are written
// via textContent (never innerHTML), so no escaping concerns.
globalThis.tdEnvRenderCollapsedSummary = function tdEnvRenderCollapsedSummary(card) {
  if (!card || typeof card.querySelector !== 'function') return;
  var el = card.querySelector('#td-env-collapsed-summary');
  if (!el) return;
  var txt = function (sel) {
    var n = card.querySelector(sel);
    return n ? String(n.textContent || '').trim() : '';
  };
  var parts = [];
  var temp = txt('[data-bind="env-temp-now"]');
  var cond = txt('[data-bind="env-cond"]');
  if (temp && temp !== '\u2014' && temp !== '—') parts.push(temp + (cond ? ' ' + cond : ''));
  else if (cond) parts.push(cond);
  var range = card.querySelector('#td-env-range');
  if (range && range.hidden !== true) {
    var sDay = txt('[data-bind="env-range-start-day"]');
    var sTime = txt('[data-bind="env-range-start-time"]');
    var eDay = txt('[data-bind="env-range-end-day"]');
    var eTime = txt('[data-bind="env-range-end-time"]');
    var start = (sDay && sDay !== '\u2014' && sDay !== '—') ? (sDay + (sTime ? ' ' + sTime : '')) : '';
    var end = (eDay && eDay !== '—' && eDay !== '\u2014') ? (eDay + (eTime ? ' ' + eTime : '')) : '';
    if (start && end) parts.push(start + ' → ' + end);
  }
  var summary = parts.join(' · ');
  el.textContent = summary || tdI18nText('designer.env.title', 'Trip conditions');
  el.hidden = !summary;
};

globalThis.tdEnvRenderTripRange = function tdEnvRenderTripRange(card, state) {
  var range = (card && typeof card.querySelector === 'function') ? card.querySelector('#td-env-range') : null;
  if (!range) return;
  var hide = function () {
    range.hidden = true;
    // …and it stops STATING the previous window. The hidden line in the
    // reported card still carried "Trip range: Nov 4 22:51 to Nov 5 01:15" in
    // aria-label and both date spans: a hidden element that still answers the
    // question is how a closed trip's dates were read by the next surface.
    var blank = function (bind, txt) {
      var el = range.querySelector('[data-bind="' + bind + '"]');
      if (el) el.textContent = txt;
    };
    blank('env-range-start-day', '\u2014');
    blank('env-range-start-time', '');
    blank('env-range-end-day', '—');
    blank('env-range-end-time', '');
    if (typeof range.removeAttribute === 'function') range.removeAttribute('aria-label');
    if (typeof tdEnvRenderCollapsedSummary === 'function') tdEnvRenderCollapsedSummary(card);
  };
  if (!state || !state.startDate || typeof state.durationDays !== 'number' || state.durationDays <= 0) {
    hide();
    return;
  }
  var startMs = Date.parse(state.startDate);
  if (isNaN(startMs)) { hide(); return; }
  var start = new Date(startMs);
  // ONE owner for the trip's planned end (tdTripEndDate — the same rule the
  // When pill reads). This card used to carry its own copy, which derived the
  // end from `start + durationDays`: for an overnight plan that fraction is the
  // 2-dp distance to sunrise, so the card reported a slightly different return
  // than the pill — and a shape it cannot express (the overnight return) was
  // silently rounded into a same-day one.
  var end = tdTripEndDate(state);
  if (!end) { hide(); return; }
  var partsOf = function (d) {
    var s = String(tdFormatDate(d)); // 'Sep 4, 06:11'
    var i = s.indexOf(', ');
    return {
      day: i === -1 ? s : s.slice(0, i),
      time: i === -1 ? '' : s.slice(i + 2),
    };
  };
  var startParts = partsOf(start);
  var endParts = partsOf(end);
  var set = function (bind, txt) {
    var el = range.querySelector('[data-bind="' + bind + '"]');
    if (el) el.textContent = txt;
  };
  set('env-range-start-day', startParts.day);
  set('env-range-start-time', startParts.time);
  set('env-range-end-day', endParts.day);
  set('env-range-end-time', endParts.time);
  range.hidden = false;
  if (typeof range.setAttribute === 'function') {
    range.setAttribute('aria-label', tdI18nFmt('designer.env.rangeAria', 'Trip range: {start} to {end}', { start: startParts.day + ' ' + startParts.time, end: endParts.day + ' ' + endParts.time }));
  }
  if (typeof tdEnvRenderCollapsedSummary === 'function') tdEnvRenderCollapsedSummary(card);
};

/**
 * How long the Conditions card's refresh control must show its in-flight state.
 *
 * Measured on the served app with a warm device cache: the whole forced round
 * trip settles inside ~2 animation frames, so a busy flag set and cleared
 * between two paints is never seen — the press produced no visible state at all,
 * which reads as a dead control (user: "I click here but doesn't seem to
 * happen"). A cue has to survive at least one human glance, so the render pass
 * holds it for this long. Deliberately short: it is a status, not a wait.
 */
var TD_ENV_REFRESH_MIN_BUSY_MS = 650;

globalThis.tdEnvRenderFreshness = function tdEnvRenderFreshness(card, state, wx) {
  // The freshness banner merged with the location selector into ONE bar
  // (user request): the bar now carries the LOCATION (and the temperatures it
  // describes) and nothing about the cache.
  //
  // The freshness/cache half — the state dot, the "Cached · Updated 2h ago"
  // line and the green/amber tint it drove — is retired from this bar (user
  // request: "we no longer need the cache info here"). The Conditions card is
  // not the place that answers "will I have this with no signal?" any more:
  // the designer's Offline & freshness card MEASURES that (the AppCache store
  // entry's real age, the SW tile coverage) and owns the copy, and this bar's
  // own second account of it could and did disagree ("Cached · Updated just
  // now" for a payload that only lived in this tab's memory). The header keeps
  // its own Stale badge for a genuinely old payload.
  var fresh = card.querySelector('#td-env-loc-row');
  if (!fresh) return;
  var textEl = card.querySelector('[data-bind="env-fresh-text"]');
  var iconEl = card.querySelector('#td-env-fresh-ico');
  // The pin and the place text are ONE statement: show the pin only when this
  // line actually names a place. A dash (nothing to preview), an empty line
  // (the pressed chip states the place) and a chip-owned label all leave it
  // hidden, so the icon can never sit beside words it does not describe.
  var setFreshText = function (txt, showIcon) {
    if (textEl) textEl.textContent = txt;
    if (iconEl) iconEl.hidden = !showIcon;
  };
  var badge = card.querySelector('#td-env-stale-badge');
  // ONE control (user request: "combine both"): the Stale pill and the head ↻
  // used to be two sibling buttons stating one thing and calling one action.
  // The pill now carries the glyph and the status copy itself, and this pass
  // owns its visibility, ability, label and in-flight state. `refreshBtn` is the
  // same element, kept as the name the busy/settle block below reads.
  var refreshBtn = badge;
  var missBadge = card.querySelector('#td-env-miss-badge');
  if (!state.origin || !state.startDate) {
    // Nothing to preview yet — the bar stays VISIBLE to carry the
    // "Waiting for a start date" guidance (which lives INSIDE this bar), with
    // a neutral location line.
    fresh.hidden = false;
    fresh.className = 'td-env-loc-row td-env-fresh';
    setFreshText('\u2014', false);
    // A refresh of nothing is not a control: no start date means no trip window
    // and no origin means no place, so there is nothing this could fetch.
    if (badge) { badge.hidden = true; badge.disabled = true; }
    if (missBadge) missBadge.hidden = true;
    return;
  }
  fresh.hidden = false;
  var stateKey = tdEnvFreshState(state, wx);
  var loc = tdEnvSelectedLocLabel(state) || state.origin || '';
  // The bar keeps ONE class set in every mode: the cache-state tint
  // (.td-env-loc-row.cached/.stale) went with the copy it coloured.
  fresh.className = 'td-env-loc-row td-env-fresh';
  // Header Stale badge: the ONE place this card still flags a genuinely old
  // payload (the bar's own "Cached / Stale / Updated 2h ago" line is gone).
  //
  // It is ALSO a refresh entry point, and the payload can be perfectly fresh
  // while the TRIP is not: the shown place may have a device copy while route
  // cells the whole-trip range is computed from have none, or have one that
  // has aged out. A control that is hidden cannot be pressed, so the chip
  // appears for either condition — and it is the renderer, not the click
  // wiring, that decides because this runs on every paint. The head's own
  // refresh control (below) is the persistent one; both call ONE action.
  var tripGaps = false;
  var gapCount = 0;
  if (typeof tdEnvTripForecastNeedsRefresh === 'function' && tdEnvTripForecastNeedsRefresh(state)) {
    tripGaps = true;
    var cov = (typeof tdEnvTripForecastCoverage === 'function')
      ? tdEnvTripForecastCoverage(state) : null;
    gapCount = (cov && cov.gaps && cov.gaps.length) || 0;
  }
  if (badge) {
    // ONE predicate owns both answers (tdEnvRefreshControls): visibility
    // (status copy for a stale payload OR a hole in the trip's coverage) and
    // whether it can act (the place-level refresh seam OR the whole-trip one).
    // Computed once, ABOVE the two controls, because they are two different
    // statements of one verdict: the chip is offered for staleness even when it
    // can do nothing, while the head refresh is offered exactly when it CAN —
    // a control that can only fail is not offered at all.
    var ctl = (typeof tdEnvRefreshControls === 'function')
      ? tdEnvRefreshControls(
          (typeof tdForecastRefreshAvailable === 'function') && tdForecastRefreshAvailable(state),
          stateKey === 'stale', false, tripGaps)
      : null;
    if (badge) {
      // ONE merged control (user request: "combine both"): status copy while
      // something is wrong, and the persistent refresh affordance whenever it
      // can act. It replaced the chip + head ↻ pair, so the two statements
      // can no longer be offered as two buttons.
      badge.hidden = ctl ? !(ctl.visible || ctl.enabled) : (stateKey !== 'stale' && !tripGaps);
      badge.disabled = ctl ? !ctl.enabled : !tripGaps;
      // ONE control, ONE job — it refreshes the trip now, not just the shown
      // place — so the label names the scope and the tip names what is missing.
      // The label is its OWN span: the button also carries the ↻ glyph, and
      // writing `textContent` here would erase it. Fresh data has nothing to
      // report, so the copy hides and the pill is the glyph alone.
      var warnNow = (stateKey === 'stale' || tripGaps);
      var labelEl = (typeof badge.querySelector === 'function')
        ? badge.querySelector('.td-env-stale-label') : null;
      if (labelEl) {
        labelEl.textContent = (stateKey === 'stale' && !tripGaps)
          ? tdI18nText('designer.env.stale.badge', 'Stale')
          : tdI18nText('designer.env.stale.gaps', 'Refresh trip');
        labelEl.hidden = !warnNow;
      }
      // The amber surface belongs to the WARNING, not to the control: a fresh
      // payload with a refresh available must not read as stale.
      if (typeof badge.setAttribute === 'function') {
        if (warnNow) badge.setAttribute('data-warn', '1');
        else if (typeof badge.removeAttribute === 'function') badge.removeAttribute('data-warn');
      }
      badge.title = tripGaps
        ? tdI18nText('designer.env.stale.gapsTip',
            '{n} route places need a forecast — fetches the whole trip')
            .replace('{n}', String(gapCount))
        : tdI18nText('designer.env.stale.refreshTip', 'Refreshes the trip forecast');
    }
    if (refreshBtn) {
      /* Visibility and ability are the merged control's own rule above; this
         block owns the in-flight/settle state of the same element.
         A press is async, so the control says so until the fetch settles —
         and it reads the app's OWN in-flight marker (`__tdForecastFetched ===
         false`, the same seam the card's loading strip asks) rather than a
         timer this file would have to retire. Every settle re-paints the card,
         so the busy state cannot outlive the fetch.
         THE SETTLE IS ACKNOWLEDGED TOO (user: "I click here but doesn't seem to
         happen"). A refresh usually returns the SAME numbers, so the numbers
         alone cannot distinguish "refreshed" from "dead control" — the handover
         is derived, not timed: this paint saw the fetch leave, the previous one
         saw it start, so `data-done` flashes the accent and the CSS animation
         ends on its own (no timer, nothing to clean up, and the next press
         clears it). The previous paint's answer is kept ON THE CONTROL rather
         than in a module variable, because the card is mounted more than once
         (canvas + Briefing clone) and one card's fetch must not flash another's
         button. */
      var busy = (typeof tdForecastIsLoading === 'function') && tdForecastIsLoading(state);
      var wasBusy = refreshBtn._tdEnvBusy === true;
      var setAttr = (typeof refreshBtn.setAttribute === 'function');
      var delAttr = (typeof refreshBtn.removeAttribute === 'function');
      /* MINIMUM VISIBLE WINDOW. Measured on the served app with a configured
         key: the whole forced round trip settles inside ONE painted frame, so
         `data-busy` was set and cleared before the browser ever showed it — the
         press produced no visible state at all, which is exactly the report
         ("I click here but doesn't seem to happen"). The busy state is
         therefore HELD until the window has elapsed, and one bounded repaint
         releases it. It repaints the CARD (never the button directly), so there
         is still exactly one writer for every property here; the deadline lives
         on the control, so a second press supersedes it instead of stacking;
         and it no-ops on a detached card rather than throwing. The deadline is
         stamped when the fetch STARTS, not on every busy repaint — otherwise a
         slow fetch would keep pushing it out and the cue could never end. */
      var heldFor = refreshBtn._tdEnvBusySince ? (Date.now() - refreshBtn._tdEnvBusySince) : TD_ENV_REFRESH_MIN_BUSY_MS;
      var holdMore = !busy && wasBusy && heldFor < TD_ENV_REFRESH_MIN_BUSY_MS;
      if (busy && !wasBusy) refreshBtn._tdEnvBusySince = Date.now();
      if (setAttr) {
        if (busy) {
          refreshBtn.setAttribute('data-busy', '1');
          refreshBtn.setAttribute('aria-busy', 'true');
          if (delAttr) refreshBtn.removeAttribute('data-done');
        } else if (!holdMore) {
          if (delAttr) {
            refreshBtn.removeAttribute('data-busy');
            refreshBtn.removeAttribute('aria-busy');
          }
          /* The flash only means something while the control is on screen: a
             press that made it stand down has nothing to acknowledge, and a
             lingering attribute is a cue that lies about the control's state. */
          if (wasBusy && refreshBtn.hidden !== true) refreshBtn.setAttribute('data-done', '');
          else if (delAttr) refreshBtn.removeAttribute('data-done');
        }
      }
      if (refreshBtn._tdEnvBusyTimer) {
        clearTimeout(refreshBtn._tdEnvBusyTimer);
        refreshBtn._tdEnvBusyTimer = null;
      }
      if (holdMore) {
        refreshBtn._tdEnvBusyTimer = setTimeout(function () {
          refreshBtn._tdEnvBusyTimer = null;
          if (refreshBtn.isConnected === false) return;
          if (typeof tdRefreshEnvironmentPreview === 'function') {
            try { tdRefreshEnvironmentPreview(null, state, card); } catch (_) {}
          }
        }, TD_ENV_REFRESH_MIN_BUSY_MS - heldFor);
      }
      if (refreshBtn.hidden === true && delAttr) refreshBtn.removeAttribute('data-done');
      // While the state is HELD the control is still, truthfully, "busy": the
      // fetch has settled but the cue has not finished being seen. Writing the
      // raw marker here instead made the deadline repaint believe no fetch had
      // been in flight, so the settle flash never arrived (the cue held, then
      // simply stopped — measured: 0 settle frames).
      refreshBtn._tdEnvBusy = !!(busy || holdMore);
    }
  }
  // ONE status survives here (user request removed the cache half, not the
  // truth about the DATA): when there is no forecast for the selected
  // location AND the empty strip is hidden (no live key / demo seam to
  // justify its "hit Refresh" guidance), the bar must still say so — a bare
  // location line beside nothing reads as a loaded card.
  // Everything about the CACHE (Cached / Stale / ages / tint) stays retired.
  var emptyEl = (typeof card.querySelector === 'function') ? card.querySelector('#td-env-empty') : null;
  var emptyOwns = !!(emptyEl && emptyEl.hidden === false);
  // Demo payloads are excluded: the header's demo badge owns that state, and
  // tdEnvFreshState reads a demo payload as cached/stale (or 'none' when it
  // carries no stamp at all) — neither is "no forecast".
  var isDemoPayload = !!(wx && (wx.isDemo || wx.demo));
  var label = (stateKey === 'none' && !emptyOwns && !isDemoPayload)
    ? tdI18nText('designer.env.fresh.noForecast', 'No forecast yet')
    : '';
  if (textEl) {
    // The line names WHICH place the forecast describes — but only while
    // nothing else on the card does. The chip row now shares this very line
    // (user request: consolidate + "save some height"), so with a location
    // CHOICE the pressed chip states the place one element away and the line
    // carries NOTHING: the old caption ("Forecast location") was itself that
    // place statement's shadow — a label repeating what the chips beside it
    // already are — and the group still carries the same words as its
    // accessible name (designer.env.loc.aria). Without a choice there is no
    // chip, so the line keeps the place: a bare "—" beside a temperature reads
    // as a loaded card with no location.
    // The TRIP DESIGNER mounts this card in its compact form (no chips — the
    // designer is where the trip is being defined, not where you browse
    // places), so the place has to be stated on the status line again: with a
    // choice the pressed chip says it, and there is no chip on that surface.
    var compactEnv = !!(card.classList && typeof card.classList.contains === 'function'
      && card.classList.contains('td-env-compact'));
    var hasChoice = !compactEnv
      && ((typeof tdEnvLocHasChoice === 'function') ? tdEnvLocHasChoice(state) : false);
    // Missing-forecast badge on the STATUS line for the single-location case
    // (no chip to carry it). With a choice each chip badges its own place, so
    // a second badge here would restate the pressed chip. Cleared by the next
    // paint after a successful Refresh — same rule as the chip badges.
    if (missBadge) {
      var missingSel = !isDemoPayload && !hasChoice
        && typeof tdEnvLocForecastMissing === 'function'
        && tdEnvLocForecastMissing(state, tdEnvSelectedLocKey(state));
      missBadge.hidden = !missingSel;
      if (missingSel) {
        missBadge.textContent = tdI18nText('designer.env.loc.missingBadge', 'No forecast');
        missBadge.setAttribute('title',
          tdI18nText('designer.env.loc.missingTip', 'No forecast cached — tap Refresh to fetch it'));
      }
    }
    // Build a combined place label for all trip locations in route order so the
    // bar includes every location, not just the selected/first one.
    var allLoc = loc || '—';
    try {
      if (typeof tdEnvLocOptions === 'function') {
        var _locOpts = tdEnvLocOptions(state) || [];
        if (_locOpts.length) {
          var _byKey = {};
          for (var _oi = 0; _oi < _locOpts.length; _oi++) _byKey[_locOpts[_oi].key] = _locOpts[_oi];
          var _orderedKeys = [];
          if (_byKey.origin) _orderedKeys.push('origin');
          if (state && state.destinations && state.destinations.length) {
            for (var _wi = 0; _wi < state.destinations.length; _wi++) {
              var _wKey = 'destination-' + (_wi + 1);
              if (_byKey[_wKey]) _orderedKeys.push(_wKey);
            }
          }
          if (_byKey.destination) _orderedKeys.push('destination');
          if (!_orderedKeys.length) {
            for (var _ok = 0; _ok < _locOpts.length; _ok++) _orderedKeys.push(_locOpts[_ok].key);
          }
          var _names = [];
          for (var _li = 0; _li < _orderedKeys.length; _li++) {
            var _k = _orderedKeys[_li];
            var _name = (typeof tdEnvSelectedLocLabel === 'function') ? tdEnvSelectedLocLabel(state, _k) : '';
            if (!_name && _byKey[_k] && _byKey[_k].label) _name = String(_byKey[_k].label).replace(/^[^A-Za-z0-9À-ÿ]+\s*/, '').replace(/^[^—–-]+[—–-]\s*/, '');
            if (_name) _names.push(_name);
          }
          if (_names.length) allLoc = _names.join(' → ');
        }
      }
    } catch (_) { /* fallback to selected location */ }

    // A STATUS outranks the place in every mode ("No forecast yet" is why the
    // strip is hidden). Show all locations so the bar states the full route,
    // not just the selected/first location — but ONLY while no chip states it:
    // with a choice the chips are on this very line, so any text here repeats
    // the pressed chip one element away (user report: the route text sat
    // beside the chips that already named both places). The line goes empty
    // and takes no width; the pin goes with it for the same reason.
    var freshTxt = hasChoice
      ? ''
      : (label ? (label + ' · ' + allLoc) : allLoc);
    setFreshText(freshTxt, !hasChoice && !!(allLoc && freshTxt && freshTxt !== '\u2014'));
  }
};

/**
 * Which refresh controls the Conditions card offers, from three plain facts.
 *
 * ONE predicate, because the card has TWO refresh CONTROLS in its header (user
 * request: "trip's condition's card, we need a refresh button") and they are two
 * different statements of one verdict — `tdEnvRenderFreshness` reads the same
 * answer twice:
 *
 *  - the Stale chip NEVER stands down: it is status copy, so it stays on screen
 *    for a stale payload (or a coverage hole) and is DISABLED when neither seam
 *    can act;
 *  - the head refresh control is offered exactly when it CAN act, because a
 *    control that can only fail is not a control (`enabled`);
 *  - neither is offered without a live source + resolvable place + working RPC
 *    bridge (`available`);
 *  - `refresh` still reports whether a body ↻ WOULD be offered (available and
 *    not standing down behind the chip) for callers that still ask. The body ↻
 *    itself is retired — the head control took its place.
 *
 * `tripGaps` is the COVERAGE input (`tdEnvTripForecastNeedsRefresh`), and it is
 * the 4th argument rather than a second rule inside the render pass because ONE
 * predicate has to own "is this control offered, and can it do anything":
 * the TRIP can need a refresh that the shown payload does not — the shown place
 * may be perfectly fresh while route cells have no forecast at all, or have one
 * that aged out. A caller that does not know about coverage passes nothing and
 * gets exactly the old answer (`visible`/`enabled` then mirror
 * `staleVisible`/`available`).
 */
globalThis.tdEnvRefreshControls = function tdEnvRefreshControls(available, staleVisible, errorVisible, tripGaps) {
  var can = !!available;
  var gaps = !!tripGaps;
  return {
    stale: !!staleVisible,
    visible: !!staleVisible || gaps,
    enabled: can || gaps,
    refresh: can && !(staleVisible && !errorVisible),
  };
};

/**
 * Does the recommended window merely restate the plan? Compares the 24h clock
 * times only — a label may carry a day prefix ("tomorrow 13:11") and the plan's
 * return arrives as a display label. A 12h plan label ("3:35 PM") does not match
 * and the row stays: for a dedupe, showing a redundant row is the safe failure.
 */
globalThis.tdEnvRecommendedRepeatsPlan = function tdEnvRecommendedRepeatsPlan(planStartISO, planReturnLabel, recDepartLabel, recArriveLabel) {
  var hhmm = function (v) {
    var m = /(\d{1,2}):(\d{2})/.exec(String(v || ''));
    return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
  };
  var pStart = hhmm(planStartISO);
  var pRet = hhmm(planReturnLabel);
  var rStart = hhmm(recDepartLabel);
  var rRet = hhmm(recArriveLabel);
  return !!(pStart && pRet && rStart && rRet && pStart === rStart && pRet === rRet);
};

globalThis.tdEnvRenderBestTimes = function tdEnvRenderBestTimes(card, state, sun, canvasEl) {
  // Thread the canvas root onto the card so the pill tap handlers can run
  // the full post-apply refresh chain (tdApplyStartISO) on it. Resolved
  // here (once per render) rather than in the handler so re-renders keep
  // the freshest reference.
  if (card && canvasEl) card.canvasRoot = canvasEl;
  else if (card && typeof document !== 'undefined' && document.getElementById) {
    try {
      card.canvasRoot = document.getElementById('shell-canvas')
        || document.getElementById('td-canvas') || null;
    } catch (_) {}
  }
  var actions = card.querySelector('#td-env-actions');
  if (!actions) return;
  if (!sun || !state.startDate) { actions.hidden = true; return; }
  // STATED (user request 2026-11-20: "we need to show this"). The row was
  // retired 2026-11-10 as a repeat of the plan line above; it is back now that
  // the recommendation agrees with the Timeline's own Best Start / Best Return,
  // so the two surfaces state one answer instead of two. The gates BELOW still
  // own the exceptions — a finished trip, a recommendation that is the plan
  // already, and a live trip that shows in-trip advice instead — so this is the
  // default, not an override.
  actions.hidden = false;
  // Recommended-pill lock gate (user request): the pills become read-only
  // only once the trip is TRULY underway — the Trail & Depart step has
  // been marked done (LOG MY TRIP → trail-launched) or the trip is
  // finished. A trip that is merely DEPLOYED (Start Trip pressed, hero
  // timer counting) but not yet trail-launched is still being adjusted
  // pre-hike: applying the recommended start/return updates the plan, and
  // the deployed count-up stays anchored to the deploy stamp (untouched
  // by a plan edit). Values always render (informational); the lock only
  // disables the apply affordance.
  // Trail-launch is the SAME persisted flag the AT writes when LOG MY TRIP
  // is tapped (AT_TRAIL_LAUNCHED_KEY = 'td_trail_launched'); trip state
  // comes from the canonical atDeriveTripState ('pre-deploy' | 'active' |
  // 'complete'), with a raw-flag fallback when the AT module is not
  // loaded. 'active' alone NEVER locks — only 'complete' or
  // active+trail-launched do, so a launched mission whose timer is still
  // counting keeps the affordance until the user actually departs.
  // TRIP PHASE — the ONE gate behind this row's label, values and lock.
  // Three phases:
  //   'planned'  — not launched: the row is a PLAN and both pills apply it.
  //   'live'     — launched, not finished: the plan's start has already
  //                happened, so the row states IN-TRIP advice instead and is
  //                read-only.
  //   'complete' — finished: there is no plan left to advise.
  var _envTripPhase = function () {
    var trailLaunched = false;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        trailLaunched = !!(window.localStorage.getItem('td_trail_launched'));
      }
    } catch (_) { /* blocked storage */ }
    try {
      if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
        var st = window.atDeriveTripState();
        if (st === 'complete') return 'complete';
        if (st === 'active') return trailLaunched ? 'live' : 'planned';
        return 'planned'; // pre-deploy / unknown — never lock before departure
      }
    } catch (_) { /* fall through to the raw flags */ }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var completedRaw = window.localStorage.getItem('mission_completed_at')
          || window.localStorage.getItem('is_mission_completed');
        if (completedRaw) return 'complete';
        if (window.localStorage.getItem('mission_deployed_at')) return trailLaunched ? 'live' : 'planned';
      }
    } catch (_) { /* blocked storage */ }
    return 'planned';
  };
  var tripPhase = _envTripPhase();
  // The tap-time guard must RE-DERIVE the phase on every call: a listener wired
  // by an earlier render (when the trip was still being planned) closes over
  // that render's scope, so capturing this snapshot here would let it apply a
  // plan edit after the trail was launched.
  var _envTripLocked = function () { return _envTripPhase() !== 'planned'; };
  var tripLocked = _envTripLocked();
  // A FINISHED trip has no plan left to advise, so the row stands down
  // entirely: a locked pair that still reads "Recommended start 07:10" after
  // the trip is over states advice nobody can act on.
  if (tripPhase === 'complete') { actions.hidden = true; return; }
  // Hide best start/return actions while the trip is active/on trail.
  if (tripPhase === 'live') { actions.hidden = true; return; }
  var fmt = function (mins) {
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  };
  // User request: the pills mirror the 🛡️ Recommended WHEN chips — the
  // safest start (tdRecommendedStartInfo) and the safest return
  // (start + recommended duration). Falls back to the sun-based best
  // times when no recommendation resolves (defensive; the recommendation
  // engine is sun-driven so it normally always resolves).
  var departIso = null, arriveIso = null;
  try {
    var recStart = tdRecommendedStartInfo(state);
    if (recStart && recStart.iso) {
      var recDate = new Date(recStart.iso);
      if (!isNaN(recDate.getTime())) departIso = recStart.iso;
    }
    var recDur = tdRecommendedDurationInfo(state);
    if (departIso && recDur && typeof recDur.days === 'number' && recDur.days > 0) {
      // A quick trip the user already planned (durationDays < 1) stays
      // quick: the recommended return never outlasts an explicit shorter
      // plan (user report: "recommending me a tomorrow return even if the
      // trip is a quick one that starts at 07:10 today").
      var effDays = recDur.days;
      if (state && typeof state.durationDays === 'number' &&
          state.durationDays > 0 && state.durationDays < recDur.days) {
        effDays = state.durationDays;
      }
      var dep = new Date(departIso);
      var ret = null;
      // Multi-day trip (user request): the return belongs to the trip's OWN
      // LAST day, not to the departure day. A 2-day trip whose "Recommended
      // return" pointed at TODAY's sunset read as a day trip that never
      // happened — the pills must describe the trip the user is planning
      // ("recommended return tomorrow at 15:38"), and how long the trip runs
      // is the one thing the plan already states.
      var tripDays = (state && typeof state.durationDays === 'number' && state.durationDays >= 1)
        ? Math.round(state.durationDays) : 0;
      if (tripDays >= 1) {
        var lastDay = new Date(dep.getFullYear(), dep.getMonth(), dep.getDate() + (tripDays - 1));
        var _sunLast = tdComputeSunTimes(lastDay);
        ret = new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate(),
          Math.floor(_sunLast.sunset / 60), _sunLast.sunset % 60, 0, 0);
        // A last day that has already ended before the departure (a very late
        // start on a 1-day trip) rolls to the next day rather than reporting a
        // return in the past.
        if (ret.getTime() <= dep.getTime()) {
          ret = new Date(ret.getFullYear(), ret.getMonth(), ret.getDate() + 1,
            Math.floor(_sunLast.sunset / 60), _sunLast.sunset % 60, 0, 0);
        }
      } else if (effDays < 1) {
        // Quick / short window: return later the SAME day (start + hours).
        ret = new Date(dep.getTime() + effDays * 86400000);
      } else {
        // Full-day recommendation is the DAYLIGHT window of the departure
        // day ("fits safely before dark"), so the return lands TODAY at
        // sunset — never start + 24h, which read "07:10 · tomorrow".
        var _sun = tdComputeSunTimes(dep);
        ret = new Date(dep.getFullYear(), dep.getMonth(), dep.getDate(),
          Math.floor(_sun.sunset / 60), _sun.sunset % 60, 0, 0);
      }
      if (!isNaN(ret.getTime())) arriveIso = tdFormatDateToISO(ret);
    }
    // OVERNIGHT (user request): the plan already says when it ends — the next
    // morning, "back as soon as the sun is up" (see tdTripEndDate). The
    // duration-based derivation above has no overnight branch, so it reported
    // a return built from the RECOMMENDED duration (a 2h sub-day window) and
    // could land the "Recommended return" BEFORE the trip even started. Read
    // the one rule instead, so the pill states the overnight plan's own
    // morning return.
    if (state && state.durationSource === 'overnight' && typeof tdTripEndDate === 'function') {
      var overnightEnd = tdTripEndDate(state);
      if (overnightEnd && !isNaN(overnightEnd.getTime())) arriveIso = tdFormatDateToISO(overnightEnd);
    }
  } catch (_) { /* fall through to sun best times */ }
  // ── LIVE (launched, not finished): the row states IN-TRIP advice ──────────
  // Once the user is out, "Recommended start 07:10" is advice about a moment
  // that has already passed. The row keeps its two slots but they describe
  // what is still ahead (user request: "recommended start" is advice about a
  // moment that has already passed):
  //   • a night still to sleep  → tonight's CAMP (today's sunset) and
  //     tomorrow's WAKE-UP (the next day's sunrise — the same canonical
  //     overnight end `tdOvernightEndDate` already returns);
  //   • the last day (or a day trip) → only the RETURN is left to advise
  //     (today's sunset); there is no wake-up to recommend for a day the user
  //     is already walking, so the depart pill stands down rather than naming
  //     a sunrise that has passed.
  // Values come from the card's OWN sun seam (tdComputeSunTimes →
  // TripTimeAdvisor.sunTimesFor) and are 24h like every other pill value —
  // TripTimeAdvisor.recommendedCamp returns a 12h string and would have the
  // apply parser read '06:00' out of '06:00 PM'.
  var departLabelKey = 'designer.env.recDepartLabel', departLabelFallback = 'Recommended Start';
  var departAriaKey = 'designer.env.departAria', departAriaFallback = 'Apply Recommended Start — {day}';
  var arriveLabelKey = 'designer.env.recArriveLabel', arriveLabelFallback = 'Recommended Return';
  var departRowHidden = false;
  if (tripPhase === 'live') {
    var liveNow = new Date();
    var totalDays = (state && state.durationSource === 'overnight')
      ? 2
      : Math.max(1, Math.round((state && typeof state.durationDays === 'number') ? state.durationDays : 1));
    var dayIdx = 1;
    var startD = new Date(state.startDate);
    if (!isNaN(startD.getTime())) {
      var d0 = new Date(startD.getFullYear(), startD.getMonth(), startD.getDate());
      var n0 = new Date(liveNow.getFullYear(), liveNow.getMonth(), liveNow.getDate());
      dayIdx = Math.floor((n0.getTime() - d0.getTime()) / 86400000) + 1;
      if (!isFinite(dayIdx)) dayIdx = 1;
      dayIdx = Math.max(1, Math.min(totalDays, dayIdx));
    }
    var liveLastDay = dayIdx >= totalDays;
    var liveSun = (typeof tdComputeSunTimes === 'function') ? tdComputeSunTimes(liveNow) : null;
    var liveSunset = (liveSun && typeof liveSun.sunset === 'number' && isFinite(liveSun.sunset))
      ? liveSun.sunset : null;
    if (liveSunset != null) {
      arriveIso = tdFormatDateToISO(new Date(liveNow.getFullYear(), liveNow.getMonth(), liveNow.getDate(),
        Math.floor(liveSunset / 60), liveSunset % 60, 0, 0));
    }
    if (liveLastDay) {
      departRowHidden = true;
      departIso = null;
    } else {
      departLabelKey = 'designer.env.recWakeLabel';
      departLabelFallback = 'Recommended wake-up';
      arriveLabelKey = 'designer.env.recCampLabel';
      arriveLabelFallback = 'Recommended camp';
      var wakeDate = null;
      if (typeof tdOvernightEndDate === 'function') wakeDate = tdOvernightEndDate(liveNow);
      departIso = (wakeDate && !isNaN(wakeDate.getTime())) ? tdFormatDateToISO(wakeDate) : null;
    }
    departAriaKey = '';
    departAriaFallback = '';
  }
  var best = tdEnvComputeBestTimes(sun, state);
  if (!best) { actions.hidden = true; return; }
  var departLabel = best.depart, arriveLabel = best.arrive;
  var departApply = null, arriveApply = null;
  if (departIso) {
    var dd = new Date(departIso);
    departLabel = fmt(dd.getHours() * 60 + dd.getMinutes());
    departApply = departIso;
  }
  if (arriveIso) {
    var ad = new Date(arriveIso);
    arriveLabel = fmt(ad.getHours() * 60 + ad.getMinutes());
    arriveApply = arriveIso;
  }
  // Day context (user request): when the recommended window lands on a later
  // calendar day the pill value names the DAY FIRST — "tomorrow 15:38", or its
  // short date when that day is further out ("Sep 19 15:38") — so a multi-day
  // trip's recommended return reads as the day it belongs to instead of a bare
  // clock time that looked like it happened today. The apply handler reads the
  // time back out of this string, so the order is a contract between the two
  // (see the HH:MM extraction there).
  var departDay = tdEnvRelativeDayLabel(departIso || (state && state.startDate));
  var arriveDay = tdEnvRelativeDayLabel(arriveIso || departIso || (state && state.startDate));
  if (departDay) departLabel = departDay + ' ' + departLabel;
  if (arriveDay) arriveLabel = arriveDay + ' ' + arriveLabel;
  // Dedupe (user request 2026-11-10: "remove duplication"): the trip-range
  // line right above already states the planned start and return, so a
  // recommendation IDENTICAL to the plan printed the same two clock times
  // twice in one band — and offered "apply" for values already applied. When
  // both slots match the plan there is nothing to say or do, so the row stands
  // down; a window that differs is still offered in full.
  // The comparison is a pure seam (tdEnvRecommendedRepeatsPlan) so the rule
  // can be asserted without a sun/time model.
  if (departLabelKey === 'designer.env.recDepartLabel' && state
      && typeof tdEnvRecommendedRepeatsPlan === 'function'
      && tdEnvRecommendedRepeatsPlan(
        state.startDate,
        (typeof tdCurrentReturnLabel === 'function') ? tdCurrentReturnLabel(state) : '',
        departLabel, arriveLabel)) {
    actions.hidden = true;
    return;
  }
  var departEl = card.querySelector('#td-env-pill-depart');
  var arriveEl = card.querySelector('#td-env-pill-arrive');
  // Tapping either pill updates the trip exactly like the 🛡️ Recommended
  // WHEN chip: apply the ISO and run the same full refresh chain (hero
  // start + countdown, When chip pressed states, inspector, Conditions
  // Preview, completion) via tdApplyStartISO, so every surface syncs, not
  // just this card. The canvas is threaded down from
  // tdRefreshEnvironmentPreview(canvasEl, …) so the chain runs on the same
  // root the rest of the designer refreshes use.
  // Canvas resolution for the apply chain (user report: tapping the
  // depart/arrive pills "didn't work"). tdApplyStartISO no-ops without a
  // canvas, and the card-threaded canvasRoot can be stale/null when the
  // render ran with a null canvasEl — so resolve the LIVE designer canvas
  // at tap time as a fallback (never fail silently).
  var resolveCanvas = function () {
    if (card.canvasRoot && typeof card.canvasRoot.querySelector === 'function') return card.canvasRoot;
    if (typeof document !== 'undefined') {
      try {
        var el = document.getElementById('shell-canvas') || document.getElementById('td-canvas') || null;
        if (el && typeof el.querySelector === 'function') return el;
      } catch (_) { /* best-effort */ }
    }
    return null;
  };
  // Toast feedback — mirrors tdFixPastStart so an applied pill never feels
  // like a no-op (user request: "apply those as we do when we click on
  // Fix"). The message shows the CLEAN applied HH:MM.
  var showApplyToast = function (message) {
    if (typeof window === 'undefined') return;
    var toastFn = window.globalShowToast || window.showToast || null;
    if (typeof toastFn === 'function') {
      try { toastFn(message, 'success'); } catch (_) { /* best-effort */ }
    }
  };
  var wireApplyPill = function (el, isoVal, valueBind, toastKey, toastFallback) {
    if (!el) return;
    // The apply ISO is refreshed every render (a re-rendered element gets
    // the fresh recommendation); the listener itself wires once.
    el._applyIso = isoVal;
    if (el._envPillWired) return;
    el._envPillWired = true;
    el.addEventListener('click', function () {
      // Trip-started guard re-checked at TAP time (not just render time):
      // a pill wired before the trip was truly underway (or a stale
      // listener surviving a re-render) must not apply a new start/return
      // once the trail step is launched or the trip is finished. The
      // native `disabled` attribute blocks real clicks; this makes the
      // lock robust even if the handler fires some other way. Uses the
      // SAME gate as the render-time lock (see _envTripLocked above).
      if (_envTripLocked()) return;
      var s = tdGetState();
      var iso = el._applyIso;
      // Read the CURRENT display value at tap time — the value child is
      // re-rendered in place, so a closure-captured label would be stale
      // (user report: the applied time didn't match what the pill showed).
      var valEl = (typeof el.querySelector === 'function')
        ? el.querySelector('[data-bind="' + valueBind + '"]') : null;
      var timeLabel = (valEl && valEl.textContent) ? String(valEl.textContent) : '';
      // The value can read "08:30", "tomorrow 08:30" or "Sep 19 08:30" (a
      // day-name prefix, see the render above), so pull the clock time out by
      // shape rather than by position — a positional split would feed the day
      // word into the ISO.
      var _timeMatch = /(\d{1,2}:\d{2})/.exec(timeLabel);
      var cleanTime = _timeMatch ? _timeMatch[1] : timeLabel.trim();
      if (!iso && s && s.startDate) {
        // Fallback build from the base trip date + a CLEAN HH:MM — the
        // display label may carry a relative-day suffix ("08:30 · tomorrow")
        // that would poison the ISO.
        var parts = String(s.startDate).split('T');
        iso = parts[0] + 'T' + cleanTime + ':00';
      }
      var applyTime = function () {
        var c = resolveCanvas();
        if (c && typeof tdApplyStartISO === 'function') {
          tdApplyStartISO(c, iso);
          showApplyToast(tdI18nFmt(toastKey, toastFallback, { time: cleanTime }));
        }
      };
      // Confirmation dialog before applying (user request). SHARED with the
      // Fix / adjust-times buttons (tdShowTimeChangeConfirm): the same
      // compare layout — current value vs recommended, plus the
      // recommendation's reason — so every time a start/return changes the
      // user sees identical information.
      var isDepart = el.classList.contains('td-env-pill-depart');
      var confirmTitle = isDepart
        ? tdResolveBadgeText('designer.env.confirmDepartTitle', 'Apply recommended start time?')
        : tdResolveBadgeText('designer.env.confirmArriveTitle', 'Apply recommended return time?');
      var formattedIso = (typeof tdFormatDateSmart === 'function') ? tdFormatDateSmart(iso) : iso;
      var curLabel = isDepart
        ? tdResolveBadgeText('designer.env.compareYourStart', 'Your start')
        : tdResolveBadgeText('designer.env.compareYourReturn', 'Your return');
      var curValue = isDepart
        ? ((typeof tdFormatDateSmart === 'function' && s && s.startDate)
          ? tdFormatDateSmart(s.startDate) : formattedIso)
        : tdCurrentReturnLabel(s);
      var recLabel = tdResolveBadgeText('designer.env.compareRecommended', 'Recommended');
      var recTip = '';
      try {
        if (isDepart) {
          recTip = (recStart && recStart.reason) ? String(recStart.reason) : '';
        } else {
          var dInfo = tdRecommendedDurationInfo(state);
          recTip = (dInfo && dInfo.reason) ? String(dInfo.reason) : '';
        }
      } catch (_) { /* best-effort tip */ }
      // tdShowTimeChangeConfirm falls back to applying immediately when the
      // shared confirm dialog isn't available (non-browser / sandbox).
      tdShowTimeChangeConfirm({
        title: confirmTitle,
        rows: [
          { label: curLabel, value: curValue },
          { label: recLabel, value: formattedIso, rec: true }
        ],
        tip: recTip,
        confirmLabel: tdResolveBadgeText('designer.env.confirmApply', 'Apply'),
        cancelLabel: tdResolveBadgeText('designer.env.cancel', 'Cancel'),
        onConfirm: applyTime
      });
    });
  };
  var lockEnvPill = function (el) {
    if (!el) return;
    el.disabled = true;
    el.setAttribute('aria-disabled', 'true');
    el.classList.add('td-env-pill-locked');
    var ico = el.querySelector('.td-env-pill-ico');
    if (ico && ico.textContent !== '🔒') {
      // Remember the position's default icon (🕗 depart / 🕕 arrive) so
      // the reverse transition can restore it exactly.
      el._envPillDefaultIco = ico.textContent;
      ico.textContent = '🔒';
    }
    el._applyIso = null;
  };
  // Reverse of lockEnvPill: a pill that was locked by an earlier render
  // (trip deployed, then finished / plan reset) must become interactive
  // again when the render-time gate clears — the native `disabled`
  // attribute persists across re-renders, so without this a pre-deploy
  // trip would keep read-only pills forever.
  var unlockEnvPill = function (el) {
    if (!el) return;
    el.disabled = false;
    el.removeAttribute('aria-disabled');
    el.classList.remove('td-env-pill-locked');
    var ico = el.querySelector('.td-env-pill-ico');
    if (ico && ico.textContent === '🔒') {
      ico.textContent = el._envPillDefaultIco || '';
    }
    el._applyIso = null;
  };
  // The pill's LABEL is part of the advice, so the live phase rewrites it
  // (camp / wake-up / return). The keyed attribute is rewritten WITH the text —
  // a locale pass then re-resolves the phase's OWN key instead of handing the
  // planned copy back to a trip that is already walking.
  var setPillLabel = function (el, key, fallback) {
    if (!el || !key) return;
    var lbl = el.querySelector('.td-env-pill-label');
    if (!lbl) return;
    var txt = (typeof tdResolveBadgeText === 'function') ? tdResolveBadgeText(key, fallback) : fallback;
    if (lbl.textContent !== txt) lbl.textContent = txt;
    if (lbl.setAttribute) lbl.setAttribute('data-i18n', key);
  };
  if (departEl) {
    var departVal = departEl.querySelector('[data-bind="env-best-depart"]');
    if (departVal) departVal.textContent = departLabel;
    setPillLabel(departEl, departLabelKey, departLabelFallback);
    // A day the user is already walking has no wake-up left to recommend.
    departEl.hidden = departRowHidden;
    if (tripPhase === 'live') {
      // Read-only advice: the accessible name states the advice, never an
      // "apply" the pill cannot perform.
      var departLblNode = departEl.querySelector('.td-env-pill-label');
      departEl.setAttribute('aria-label',
        ((departLblNode && departLblNode.textContent) ? departLblNode.textContent + ' ' : '') + departLabel);
    } else if (departDay) {
      departEl.setAttribute('aria-label', tdI18nFmt('designer.env.departAria', 'Apply recommended start time — {day}', { day: departDay }));
    }
    if (tripLocked) {
      lockEnvPill(departEl);
    } else {
      unlockEnvPill(departEl);
      wireApplyPill(departEl, departApply, 'env-best-depart',
        'designer.env.appliedStart', 'Start set to {time}');
    }
  }
  if (arriveEl) {
    var arriveVal = arriveEl.querySelector('[data-bind="env-best-arrive"]');
    if (arriveVal) arriveVal.textContent = arriveLabel;
    setPillLabel(arriveEl, arriveLabelKey, arriveLabelFallback);
    if (tripPhase === 'live') {
      var arriveLblNode = arriveEl.querySelector('.td-env-pill-label');
      arriveEl.setAttribute('aria-label',
        ((arriveLblNode && arriveLblNode.textContent) ? arriveLblNode.textContent + ' ' : '') + arriveLabel);
    } else if (arriveDay) {
      arriveEl.setAttribute('aria-label', tdI18nFmt('designer.env.arriveAria', 'Apply recommended return time — {day}', { day: arriveDay }));
    }
    if (tripLocked) {
      lockEnvPill(arriveEl);
    } else {
      unlockEnvPill(arriveEl);
      wireApplyPill(arriveEl, arriveApply, 'env-best-arrive',
        'designer.env.appliedReturn', 'Return set to {time}');
    }
  }
};

globalThis.tdEnvRenderRisks = function tdEnvRenderRisks(card, state, wxRaw) {
  var risks = card.querySelector('#td-env-risks');
  var list = card.querySelector('#td-env-risks-list');
  if (!risks || !list) return;
  // ONE plan card: the nowcast lives INSIDE this card (user request
  // 2026-11-10), so the card is shown by whichever of the two has something
  // to say — an empty risk list must not hide "rain likely in ~12 min".
  // The count is kept on the card so the shared visibility rule does not have
  // to re-derive it from the list's markup.
  var items = state.startDate ? tdEnvDeriveRisks(state, wxRaw) : [];
  risks._tdRiskCount = items.length;
  // Collapse/expand toggle — canonical chevron + .collapsed pattern
  // (user request: wrap the risks in a card with a toggle).
  var toggleHdr = card.querySelector('#td-env-risks-toggle');
  if (toggleHdr && !toggleHdr._wired) {
    toggleHdr._wired = true;
    toggleHdr.addEventListener('click', function () {
      tdToggleRisksCard(risks);
    });
    toggleHdr.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        tdToggleRisksCard(risks);
      }
    });
  }
  // ⛶ expand → open the full Insights & Warnings panel in the inspector,
  // without toggling the card. Wired once; stopPropagation keeps the header
  // toggle from also firing.
  var risksFullBtn = toggleHdr ? toggleHdr.querySelector('[data-wam-expand="Insights"]') : null;
  if (risksFullBtn && !risksFullBtn._wired) {
    risksFullBtn._wired = true;
    risksFullBtn.addEventListener('click', function (ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      try {
        if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
          window.globalOpenWidgetFullPanel('Insights');
          return;
        }
        if (typeof window !== 'undefined' && window.globalRightInspector &&
            typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('InsightsFull');
        }
      } catch (_) { /* best-effort */ }
    });
  }
  var sev = function (s) {
    return s === 'high'
      ? { key: 'high', color: '#f87171', bg: 'rgba(239,68,68,0.14)', border: 'rgba(239,68,68,0.38)', tag: 'HIGH', tagBg: 'rgba(239,68,68,0.24)' }
      : { key: 'med', color: '#fbbf24', bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.34)', tag: 'MED', tagBg: 'rgba(245,158,11,0.20)' };
  };
  var esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  var html = items.map(function (r) {
    var v = sev(r.severity);
    // Multi-day trips carry the calendar day the hazard belongs to
    // (tdEnvWeatherRisks tags it): the chip reads "Tue 17 · 🥵 Hot day up to
    // 30°C" so the same hazard on two different days is readable at a glance.
    // Single-day trips send no day and the chip is unchanged.
    var day = String(r.day || '').trim();
    return '<div class="td-risk-chip" data-sev="' + v.key + '"'
      + (day ? ' data-day="' + esc(day) + '"' : '')
      + ' style="--rk-c:' + v.color + ';--rk-bg:' + v.bg + ';--rk-bd:' + v.border + '">'
      + (day ? '<span class="td-risk-day">' + esc(day) + '</span>' : '')
      + '<span class="td-risk-ico" aria-hidden="true">' + esc(r.icon || (v.key === 'high' ? '🚩' : '⚠️')) + '</span>'
      + '<span class="td-risk-txt">' + esc(r.label) + '</span>'
      + '<span class="td-risk-tag">' + v.tag + '</span>'
      + '</div>';
  }).join('');
  list.innerHTML = html;
  var countEl = card.querySelector('#td-env-risks-count');
  if (countEl) {
    if (items.length) {
      countEl.textContent = items.length;
      countEl.hidden = false;
    } else {
      countEl.hidden = true;
    }
  }
  // An empty risk body is dead height under the nowcast (user report
  // 2026-11-10: waste of height): the card is the plan row, and a row with no
  // hazards is just the nowcast.
  var bodyEl = card.querySelector('#td-env-risks-body');
  if (bodyEl) bodyEl.hidden = !items.length;
  tdEnvSyncPlanCard(card);
};

// The plan card's ONE visibility rule: it is on screen while it has either a
// hazard row or something to say about the next hour. Both renderers call it
// after writing, so whichever runs last cannot hide the other's content.
globalThis.tdEnvSyncPlanCard = function tdEnvSyncPlanCard(card) {
  var risks = card.querySelector('#td-env-risks');
  if (!risks) return;
  var nowcast = card.querySelector('#td-nowcast');
  var hasRisks = (risks._tdRiskCount || 0) > 0;
  risks.hidden = !(hasRisks || (nowcast && !nowcast.hidden));
};

// Shared score-draft resolver (user request 2026-09): normalizes a trip into
// the exact draft shape atComputeTripScore expects — origin label + canonical
// effort + trip RANGE (startDate + durationDays) + route distance. Returns
// null when the range isn't set yet (no start date), mirroring the env score
// card's visibility gate. Exposed on window so every score surface (env card,
// Active Trip Score widget, Score full panel) resolves the SAME draft.
//
// ONE resolver, TWO sources: the argument may be the designer's LIVE state
// (the env card) or a persisted TRIP DRAFT (the widgets/panels, which have no
// live state on a cold page load). Both carry these values under the same
// names — the difference that used to remain was `estimatedDistance` — so the
// surfaces can no longer feed atComputeTripScore two different shapes and
// show two different scores for one trip (user report 2026-10-18: "again
// showing different scores").
globalThis.tdEnvScoreDraft = function tdEnvScoreDraft(state) {
  // COMPLETENESS GATE, one definition for every caller. When the source is not
  // handed in, this IS the "what is the designer showing right now" probe the
  // widgets use, and it must apply the SAME rule the Briefing/Active-Trip
  // Conditions card applies when it derives its state: the live scratch state
  // only counts when it is COMPLETE (origin AND start date). Requiring just
  // `startDate` let a scratch state that has a date but no place shadow the
  // saved trip — the widget scored the empty-origin scratch trip (usually "no
  // forecast", sometimes a different trip entirely) while the card beside it
  // scored the deployed one (user report 2026-10-18: the two ids "again showing
  // different scores"). An explicit source is the caller's own state/draft and
  // is taken as given.
  var _fromLive = !state;
  state = state || (typeof tdGetState === 'function' ? tdGetState() : null);
  if (!state || !state.startDate) return null;
  if (_fromLive && !state.origin) return null;
  // Route distance (km). Route pacing is a real atComputeTripScore deduction,
  // so omitting it here made the env card score higher than the widget for the
  // same trip. The alias family has ONE owner (js/trip-distance.mjs): the
  // designer state carries `distance`, but a deployed draft may carry `km`,
  // `distanceKm`, `estimatedDistance` or a nested missionParams value — this
  // call reads them in the canonical precedence instead of re-declaring it.
  var dist = 0;
  try {
    // The SAME answer the Details pill and the Trip Summary row print:
    // `tdTripDistanceLabel.km` (form.mjs) resolves the trip's own distance and,
    // when it has none, MEASURES the located points. Reading only the alias
    // family graded a Ciudad Real → Madrid trip as 0 km while the Plan Review
    // row beside it said 160 km, so the Route row charged nothing, the score
    // read 100/100 and the WHEN pace note had no distance to grade (user report
    // 2026-11-18: "2h for doing a 160km trip. I still dont see any point
    // deductions or warning").
    if (typeof tdTripDistanceLabel === 'function' && typeof tdTripDistanceLabel.km === 'function') {
      var _ownKm = Number(tdTripDistanceLabel.km(state));
      if (isFinite(_ownKm) && _ownKm > 0) dist = _ownKm;
    }
    if (!(dist > 0)) {
      var _tdDist = (typeof window !== 'undefined' && window.TripDistance) ||
        (typeof globalThis !== 'undefined' && globalThis.TripDistance) || null;
      if (_tdDist && typeof _tdDist.km === 'function') {
        var _km = _tdDist.km(state, { fallback: 0 });
        if (typeof _km === 'number' && isFinite(_km) && _km > 0) dist = _km;
      }
    }
  } catch (_) { /* distance is optional; the scorer then charges no pacing */ }
  var origin = (typeof tdEnvSelectedLocLabel === 'function') ? tdEnvSelectedLocLabel(state) : '';
  if (!origin) origin = state.originName || state.origin || '';
  // …and the POSITION, because a label is not always a place. A trip placed on
  // the map (or imported from a GPX) names its ends "Start" / "Finish"; the
  // scorer hands `origin` to the weather service, which GEOCODES it, and a role
  // word geocodes to nothing — so the Conditions card showed a live temperature
  // while Trip Score said "No forecast available" for that same trip (user
  // report: "start and stop without names but we do have the coordinates …
  // it seems to be able to get the forecast for the start location just fine").
  // These are the coordinates the card's own fetch resolved, so every score
  // surface can ask for the place the forecast is actually for.
  // …and it is the place the CONDITIONS CARD is describing, resolved by the
  // card's OWN fetch resolver (selected location → home → coords). Reading
  // `tdResolveOriginCoords` alone missed a home-based start — the state carries
  // the home NAME, not lat/lon — so this draft fell back to a label request
  // while the dashboard's Score widget (whose draft is the deployed trip's,
  // coordinates included) asked by position. Same trip, two inputs, two
  // answers: 100 / "Well dialed" on the dashboard beside "No forecast
  // available" in the designer (user report: "1 source of truth pls").
  var scoreCoords = null;
  try {
    if (typeof tdResolveForecastLocation === 'function') scoreCoords = tdResolveForecastLocation(state);
  } catch (_) { scoreCoords = null; }
  if (!scoreCoords || typeof scoreCoords !== 'object'
      || typeof scoreCoords.lat !== 'number' || typeof scoreCoords.lon !== 'number') {
    try {
      if (typeof tdResolveOriginCoords === 'function') scoreCoords = tdResolveOriginCoords(state);
    } catch (_) { scoreCoords = null; }
  }
  var _draft = {
    origin: origin,
    originName: state.originName || state.origin || '',
    originLat: (scoreCoords && typeof scoreCoords.lat === 'number') ? scoreCoords.lat : null,
    originLon: (scoreCoords && typeof scoreCoords.lon === 'number') ? scoreCoords.lon : null,
    startDate: state.startDate,
    // THE WINDOW EVERY SURFACE GRADES must be the trip's own. The designer
    // stores a sub-day trip as HOURS (`state.durationHours`, read by the
    // triggers) while a deployed draft carries DAYS; falling back to a whole
    // day here made the Conditions card score a 24-hour window while the Score
    // panel scored the actual 2-hour one — same trip, 100/100 beside 91/100,
    // because only the narrow window contained the 37 km/h gust.
    durationDays: (function () {
      var days = Number(state.durationDays);
      if (isFinite(days) && days > 0) return days;
      var hours = Number(state.durationHours);
      if (isFinite(hours) && hours > 0) return hours / 24;
      return 1;
    })(),
    // Canonical effort derivation (custom-aware) so the activity-adjusted
    // heat/cold ladders grade this trip right (user decision 2026-09).
    intensity: (typeof tdIntensityFor === 'function') ? tdIntensityFor(state) : (state.intensity || 'mod'),
    activity: state.activity || 'hike',
    distance: dist,
    forecastSource: state.forecastSource || 'live',
    // Trip Weather Envelope (docs/weather-providers.md): the trip-wide
    // weather the score must also weigh — the base branch of the canonical
    // scorer grades only the selected location's window.
    tripEnvelope: (typeof window !== 'undefined' && window.__tdTripEnvelope) ? window.__tdTripEnvelope : null
  };
  // The departure day is part of the trip being graded (user request
  // 2026-11-18: "align score and note"). The WHEN note judges a 16:00 start
  // against the light it actually has; if the score kept assuming a full first
  // day, the Route row and the note beside it would disagree about the same
  // trip. The fields are the ones the route derivation already accepts, read
  // from the same helper the note uses — and when that helper is absent the
  // draft stays departure-independent, exactly as before.
  var _dep = (typeof tdDepartureDayFields === 'function') ? tdDepartureDayFields(state) : null;
  if (_dep) {
    _draft.startMin = _dep.startMin;
    _draft.sunsetMin = _dep.sunsetMin;
  }
  return _draft;
};

/**
 * Open the FULL Trip Score panel in the right inspector.
 *
 * ONE owner for that action: the score card has three entrances to it — the ⛶
 * in the card head, a tap on the score summary, and the score widget's own
 * chrome elsewhere — and three copies of the "prefer the canonical seam, fall
 * back to the panel" sequence is how the second one drifts (same pattern as the
 * conditions card's three refresh entrances).
 */
function _tdOpenScoreFullPanel() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('Score');
      return;
    }
    if (typeof window !== 'undefined' && window.globalRightInspector &&
        typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('ScoreFull');
    }
  } catch (_) { /* best-effort */ }
}

globalThis.tdEnvRenderTripScore = function tdEnvRenderTripScore(card, state, wxRaw) {
  var scoreCard = card.querySelector('#td-env-score-card');
  if (!scoreCard) return;
  // Which envelope this number was computed with — the guard that lets the
  // envelope repaint (tdEnvRenderEnvelope) re-render the score exactly ONCE per
  // landing envelope instead of on every render pass (the pipeline repaints
  // the score itself right after the envelope strip).
  try {
    card.__tdEnvScoreEnvelope = (typeof window !== 'undefined' && window.__tdTripEnvelope) ? window.__tdTripEnvelope : null;
  } catch (_) { /* frozen card — the repaint guard simply never matches */ }
  if (!state || !state.startDate) {
    scoreCard.hidden = true;
    return;
  }
  var insightsOn = true;
  try {
    if (typeof window !== 'undefined') {
      if (typeof window.globalIsPluginEnabled === 'function') {
        insightsOn = !!window.globalIsPluginEnabled('insights');
      } else if (window.localStorage) {
        var val = window.localStorage.getItem('plugin_insights');
        if (val === 'false') insightsOn = false;
        else if (val === 'true') insightsOn = true;
      }
    }
  } catch (_) {}
  if (!insightsOn) {
    scoreCard.hidden = true;
    return;
  }
  scoreCard.hidden = false;

  // The score card's head is interactive (user request: "clicking on the
  // header it should collapse and expand the card") and closes with the
  // shared .td-sec-chevron span — the same collapse affordance as the other
  // designer cards — plus the widget chrome's ⛶ .wam-expand. Those are the two
  // actions this card owns: the collapse state (tdToggleScoreCard — the SAME
  // owner Quick Risks uses) and opening the full score panel
  // (_tdOpenScoreFullPanel). The head is a role=button that ignores clicks
  // landing on buttons, so the ⛶ is wired individually.
  var scoreHeadEl = scoreCard.querySelector('#td-env-score-toggle');
  if (scoreHeadEl && !scoreHeadEl._wired) {
    scoreHeadEl._wired = true;
    scoreHeadEl.addEventListener('click', function (e) {
      var t = e && e.target;
      if (t && t.closest && t.closest('button')) return;
      if (typeof tdToggleScoreCard === 'function') tdToggleScoreCard(scoreCard);
    });
    scoreHeadEl.addEventListener('keydown', function (e) {
      if (e && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        if (typeof tdToggleScoreCard === 'function') tdToggleScoreCard(scoreCard);
      }
    });
  }
  var scoreFullBtn = scoreCard.querySelector('#td-env-score-toggle [data-wam-expand="Score"]');
  if (scoreFullBtn && !scoreFullBtn._wired) {
    scoreFullBtn._wired = true;
    scoreFullBtn.addEventListener('click', function (e) {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      _tdOpenScoreFullPanel();
    });
  }
  var scoreMoreBtn = scoreCard.querySelector('#td-env-score-more');
  if (scoreMoreBtn && !scoreMoreBtn._wired) {
    scoreMoreBtn._wired = true;
    scoreMoreBtn.addEventListener('click', function (e) {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      _tdOpenScoreFullPanel();
    });
  }
  // Tap-to-full (user request): tapping the score summary (dial + copy) opens
  // the FULL Trip Score panel in the right inspector — the SAME
  // globalOpenWidgetFullPanel('Score') seam the Trip Score widget uses
  // (mirrors the Forecast card's full-view control above).
  var scoreSummary = scoreCard.querySelector('.td-score-summary');
  if (scoreSummary && !scoreSummary._wired) {
    scoreSummary._wired = true;
    scoreSummary.addEventListener('click', function (e) {
      var t = e && e.target;
      if (t && t.closest && t.closest('button, a, input, select, textarea, [role="button"]')) return;
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      _tdOpenScoreFullPanel();
    });
    scoreSummary.addEventListener('keydown', function (e) {
      if (e && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        _tdOpenScoreFullPanel();
      }
    });
  }

  // CANONICAL single source of truth (user request): every surface that
  // shows the trip score — this env score card, the dashboard Score widget,
  // the Score full panel — builds its input draft through tdEnvScoreDraft
  // from the SAME live designer state, then calls the SAME atComputeTripScore
  // (range-aware: worst day of the trip window). The designer's draft
  // auto-save is a no-op, so a persisted draft can be stale vs the trip
  // being edited — live state first, everywhere.
  var draft = tdEnvScoreDraft(state);
  // NO PAYLOAD IS HANDED IN (user request 2026-11: "make the designer's Trip
  // Score fetch weather through the exact same call as Active Trip, so no
  // surface hands the scorer its own payload"). This card used to hand over the
  // payload it was displaying, which meant two surfaces graded two different
  // readings of one trip (100 beside 92) and the card had to remember which
  // forecast it had passed. `atComputeTripScore(draft)` now fetches for itself
  // through WeatherService, exactly as Active Trip does; the scenario it grades
  // is the draft's own `forecastSource`, which is how demo mode names the
  // preview the user is looking at, so no payload has to travel.

  var score = 85;
  var deductions = [];
  var scoreUnavailable = false;
  var scoreReason = null;
  var scoreStale = false;
  if (typeof window !== 'undefined' && typeof window.atComputeTripScore === 'function') {
    try {
      var res = window.atComputeTripScore(draft);
      if (res && typeof res.score === 'number') {
        score = Math.round(res.score);
        deductions = Array.isArray(res.deductions) ? res.deductions : [];
        scoreStale = res.stale === true;
      } else {
        // Canonical says NO forecast (score:null — weather plugin off or no
        // data). Per user request 2026-09 the score must not be fabricated
        // from intensity alone — render an honest unavailable state instead
        // of the default 85.
        scoreUnavailable = true;
        // WHICH unavailable state: the source answered but covers hours
        // outside this trip's window, or there is no source at all. The card
        // said "No forecast available — add a weather source" for both, so a
        // trip with a 5-day forecast whose sub-day window held no slot was
        // told to add a source it already had.
        scoreReason = (res && res.noWindowForecast === true) ? 'window' : 'none';
      }
    } catch (_) { scoreUnavailable = true; }
  } else {
    var risks = (typeof tdEnvDeriveRisks === 'function') ? tdEnvDeriveRisks(state, wxRaw) : [];
    if (risks && risks.length) {
      for (var r = 0; r < risks.length; r++) {
        var pen = risks[r].severity === 'high' ? 15 : 8;
        deductions.push({
          icon: risks[r].icon || '⚠️',
          label: risks[r].label || 'Advisory',
          val: pen,
          pct: Math.min(100, pen * 5)
        });
        score = Math.max(20, score - pen);
      }
    }
  }

  var badgeEl = scoreCard.querySelector('#td-env-score-badge');
  var staleEl = scoreCard.querySelector('#td-env-score-stale');
  var numEl = scoreCard.querySelector('#td-env-score-num');
  var dialEl = scoreCard.querySelector('#td-env-score-dial');
  var verdictEl = scoreCard.querySelector('#td-env-score-verdict');
  var subEl = scoreCard.querySelector('#td-env-score-sub');

  // No forecast → no fabricated score (user request 2026-09): the card
  // shows an honest unavailable state instead of a made-up number.
  if (scoreUnavailable) {
    if (staleEl) staleEl.hidden = true;
    if (badgeEl) {
      badgeEl.textContent = '—';
      // No number, no grade: the badge drops back to the neutral tone.
      if (badgeEl.style && typeof badgeEl.style.setProperty === 'function') {
        badgeEl.style.setProperty('--sc-badge-c', 'var(--text-tertiary,#64748b)');
      }
    }
    if (numEl) numEl.textContent = '—';
    if (dialEl && dialEl.style && typeof dialEl.style.setProperty === 'function') {
      dialEl.style.setProperty('--sc-pct', 0);
      dialEl.style.setProperty('--sc-color', 'var(--text-tertiary,#64748b)');
    }
    var emptySub = (scoreReason === 'window')
      ? tdI18nText('designer.env.score.noWindowForecastSub', 'The forecast covers hours outside your trip. Refresh, or move the trip window.')
      : tdI18nText('designer.env.score.noForecastSub', 'Add a weather source to score this trip.');
    if (verdictEl) {
      verdictEl.textContent = (scoreReason === 'window')
        ? tdI18nText('designer.env.score.noWindowForecast', 'No forecast in this trip window')
        : tdI18nText('designer.env.score.noForecast', 'No forecast available');
      if (verdictEl.style) verdictEl.style.color = 'var(--text-tertiary,#64748b)';
    }
    if (subEl) subEl.textContent = emptySub;
    var dedListEmpty = scoreCard.querySelector('#td-env-score-ded-list');
    if (dedListEmpty) {
      dedListEmpty.innerHTML = '<div class="td-score-clean">' + emptySub + '</div>';
    }
    return;
  }

  if (staleEl) {
    staleEl.textContent = scoreStale ? tdI18nText('widget.score.stale.badge', 'Stale') : '';
    staleEl.hidden = !scoreStale;
  }
  if (badgeEl) badgeEl.textContent = score + '/100';

  if (numEl) numEl.textContent = String(score);

  var dialColor = score >= 80 ? '#10b981' : (score >= 60 ? '#f59e0b' : '#ef4444');
  // Grade the badge, the centre number and the verdict from ONE colour, so a
  // green 81 can never sit beside an amber ring (user report 2026-09). With
  // the dial retired (audit 2026-11-10) the badge is the number's only home,
  // so it must carry the grade the ring used to.
  if (badgeEl && badgeEl.style && typeof badgeEl.style.setProperty === 'function') {
    badgeEl.style.setProperty('--sc-badge-c', dialColor);
  }
  if (numEl) numEl.style.color = dialColor;
  if (dialEl && dialEl.style && typeof dialEl.style.setProperty === 'function') {
    dialEl.style.setProperty('--sc-pct', score);
    dialEl.style.setProperty('--sc-color', dialColor);
  }

  var advice = score >= 80 ? tdI18nText('widget.score.verdict.great', 'Well dialed')
    : (score >= 60 ? tdI18nText('widget.score.verdict.ok', 'Some caution needed')
    : tdI18nText('widget.score.verdict.tough', 'Challenging conditions'));
  var adviceSub = score >= 80 ? tdI18nText('widget.score.advice.great', 'Strong readiness. No major concerns.')
    : (score >= 60 ? tdI18nText('widget.score.advice.ok', 'Good conditions, but review weather advisories.')
    : tdI18nText('widget.score.advice.tough', 'Difficult conditions — consider postponing or adjusting route.'));

  if (verdictEl) {
    verdictEl.textContent = advice;
    verdictEl.style.color = dialColor;
  }

  if (subEl) {
    subEl.textContent = scoreStale
      ? tdI18nText('widget.score.stale.sub', 'The trip window has passed. Showing the score saved from the last forecast.')
      : adviceSub;
  }

  var esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  var dedList = scoreCard.querySelector('#td-env-score-ded-list');
  if (dedList) {
    if (deductions.length > 0) {
      var dedHtml = deductions.map(function (d) {
        var pct = typeof d.pct === 'number' ? d.pct : Math.min(100, (d.val || 5) * 5);
        return '<div class="td-score-ded-row">'
          + '<span class="td-score-ded-ico" aria-hidden="true">' + esc(d.icon || '⚠️') + '</span>'
          + '<span class="td-score-ded-lbl">' + esc((typeof _tdDedText === 'function' ? _tdDedText(d.label) : d.label)) + '</span>'
          + '<span class="td-score-ded-val">-' + esc(d.val) + '</span>'
          + '<div class="td-score-ded-track"><div class="td-score-ded-fill" style="width:' + pct + '%;"></div></div>'
          + '</div>';
      }).join('');
      dedList.innerHTML = dedHtml;
    } else {
      dedList.innerHTML = '<div class="td-score-clean">✓ ' + (score === 100 ? tdResolveBadgeText('designer.env.score.cleanReady', '100/100 readiness · No deductions applied') : tdResolveBadgeText('designer.env.score.clean', 'No deductions applied')) + '</div>';
    }
  }
};

// ── Nowcast renderer ────────────────────────────────────────────────────
// Shows upcoming weather changes in the next 60–120 minutes based on
// hourly forecast data. Alerts for rain, extreme heat, high winds, or
// temperature drops.

// Human-friendly "minutes ahead" label (user request): raw minute counts
// like ~403 min are hard to read, so 60+ minute windows read as hours +
// minutes ("~6h 43m"). Under an hour stays "~45 min".
globalThis.tdFormatMinsAhead = function tdFormatMinsAhead(mins) {
  mins = Math.round(Number(mins) || 0);
  if (mins < 60) return mins + ' min';
  var h = Math.floor(mins / 60);
  var m = mins % 60;
  return h + 'h' + (m ? ' ' + m + 'm' : '');
};

globalThis.tdEnvRenderNowcast = function tdEnvRenderNowcast(card, wxRaw) {
  var nowcastEl = card.querySelector('#td-nowcast');
  if (!nowcastEl) return;

  // Get hourly data from weather payload
  var wx = wxRaw || (typeof window !== 'undefined' ? window.__tdLastWeatherData : null);
  if (!wx || !wx.days || !wx.days[0] || !wx.days[0].hourly) {
    nowcastEl.hidden = true;
    tdEnvSyncPlanCard(card);
    return;
  }

  var hourly = wx.days[0].hourly;
  var now = Date.now();
  var nowHour = new Date(now).getHours();

  // Find current hour index and look ahead 2 hours
  var currentIdx = 0;
  for (var i = 0; i < hourly.length; i++) {
    var h = hourly[i];
    if (h && h.slot) {
      var hTime = new Date(h.dt * 1000).getHours();
      if (hTime === nowHour || (h.dt * 1000) <= now) {
        currentIdx = i;
      }
    }
  }

  // Analyze next 2 hours (indices currentIdx+1 and currentIdx+2)
  var alerts = [];
  var current = hourly[currentIdx] && hourly[currentIdx].slot;
  if (!current) {
    nowcastEl.hidden = true;
    tdEnvSyncPlanCard(card);
    return;
  }

  for (var j = currentIdx + 1; j <= Math.min(currentIdx + 2, hourly.length - 1); j++) {
    var future = hourly[j];
    if (!future || !future.slot) continue;
    var slot = future.slot;
    var minsAhead = Math.round(((future.dt * 1000) - now) / 60000);

    // Rain alert: precipitation probability > 40%
    if (slot.rain != null && slot.rain > 40 && (current.rain == null || current.rain < 30)) {
      alerts.push({
        type: 'rain',
        icon: '🌧️',
        msg: tdI18nText('designer.env.nowcast.rain', 'Rain likely in ~{time}').replace('{time}', tdFormatMinsAhead(minsAhead)),
        detail: slot.condition
          ? tdI18nText('designer.env.nowcast.rainDetail', '{n}% chance · {cond}')
            .replace('{n}', String(slot.rain)).replace('{cond}', slot.condition)
          : tdI18nText('designer.env.nowcast.rainDetailShort', '{n}% chance')
            .replace('{n}', String(slot.rain)),
        severity: slot.rain > 70 ? 'high' : 'med'
      });
    }

    // Heat alert: temp rises to 35°C+ from below 35°C
    if (slot.temp != null && slot.temp >= 35 && current.temp != null && current.temp < 35) {
      var _ncFeelMode = 'tripdialer';
      try { if (typeof window !== 'undefined' && typeof window.getWeatherFeelMode === 'function' && window.getWeatherFeelMode() === 'openweather') _ncFeelMode = 'openweather'; } catch (_) {}
      var _ncFeelVal = (_ncFeelMode === 'tripdialer' && typeof slot.effectiveC === 'number' && isFinite(slot.effectiveC))
        ? Math.round(slot.effectiveC)
        : (typeof slot.feel === 'number' && isFinite(slot.feel) ? Math.round(slot.feel) : (typeof slot.feel === 'string' ? slot.feel : Math.round(slot.temp) + '°C'));
      var _ncFeelLabel = (_ncFeelMode === 'tripdialer' && typeof slot.effectiveC === 'number' && isFinite(slot.effectiveC))
        ? tdI18nText('widget.forecastFull.active', 'Real feel')
        : tdI18nText('widget.forecast.activeExplainProviderFeels', 'Feels like');
      alerts.push({
        type: 'heat',
        icon: '🌡️',
        msg: tdI18nText('designer.env.nowcast.heat', 'Heat spike to {temp}°C in ~{time}')
          .replace('{temp}', String(Math.round(slot.temp))).replace('{time}', tdFormatMinsAhead(minsAhead)),
        detail: _ncFeelLabel + ' ' + (typeof _ncFeelVal === 'number' ? (_ncFeelVal + '°C') : _ncFeelVal),
        severity: 'high'
      });
    }

    // Wind alert: wind rises to 40+ km/h
    if (slot.wind != null && slot.wind >= 40 && (current.wind == null || current.wind < 35)) {
      alerts.push({
        type: 'wind',
        icon: '💨',
        msg: tdI18nText('designer.env.nowcast.wind', 'Strong winds ({wind} km/h) in ~{time}')
          .replace('{wind}', String(Math.round(slot.wind))).replace('{time}', tdFormatMinsAhead(minsAhead)),
        detail: slot.condition || '',
        severity: slot.wind >= 50 ? 'high' : 'med'
      });
    }

    // Cold alert: temp drops 8+ degrees
    if (slot.temp != null && current.temp != null && (current.temp - slot.temp) >= 8) {
      alerts.push({
        type: 'cold',
        icon: '❄️',
        msg: tdI18nText('designer.env.nowcast.cold', 'Temperature dropping to {temp}°C in ~{time}')
          .replace('{temp}', String(Math.round(slot.temp))).replace('{time}', tdFormatMinsAhead(minsAhead)),
        detail: tdI18nText('designer.env.nowcast.coldDetail', 'Down {n}° from now')
          .replace('{n}', String(Math.round(current.temp - slot.temp))),
        severity: 'med'
      });
    }
  }

  // Render
  var icoEl = card.querySelector('[data-bind="nowcast-ico"]');
  var msgEl = card.querySelector('[data-bind="nowcast-msg"]');
  var detailEl = card.querySelector('[data-bind="nowcast-detail"]');

  if (alerts.length === 0) {
    // No significant changes. `--calm` names the resting state so the icon can
    // sit quieter than an alert's (styling lives in the view's nowcast block).
    nowcastEl.hidden = false;
    nowcastEl.className = 'td-nowcast td-nowcast--calm';
    if (icoEl) icoEl.textContent = '';
    if (msgEl) msgEl.textContent = tdI18nText('designer.env.nowcast.calm', 'No significant changes expected in the next hour');
    if (detailEl) detailEl.textContent = '';
    tdEnvSyncPlanCard(card);
  } else {
    // Show most severe alert
    var alert = alerts.sort(function (a, b) {
      return (a.severity === 'high' ? 0 : 1) - (b.severity === 'high' ? 0 : 1);
    })[0];
    nowcastEl.hidden = false;
    // `.td-nowcast--inline` is kept in the class list: this assignment used to
    // replace the whole className, so the inline modifier the template carries
    // survived only until the next nowcast refresh (a rule about a class that
    // disappears is a rule that stops applying).
    nowcastEl.className = 'td-nowcast td-nowcast--inline td-nowcast--' + alert.type;
    if (icoEl) icoEl.textContent = alert.icon;
    if (msgEl) msgEl.textContent = alert.msg;
    if (detailEl) detailEl.textContent = alert.detail;
    tdEnvSyncPlanCard(card);
  }
};

// ── Conditions card v2: the five bands ────────────────────────────────────
// The card's body is five bands, each stating ONE subject (Forecast ·
// Conditions · Plan · Assessment · Route — see ENVIRONMENT_PREVIEW_TEMPLATE).
// Two facts about that layout are not any single renderer's business, so they
// live in ONE pass that every surface mounting the template (the designer's
// inspector and the Briefing's ConditionsPreview clone) gets for free:
//
//   1. A band exists only while it has something to state. Each band DECLARES
//      the child ids a renderer may hide (`data-env-band-needs`), and the band
//      disappears while all of them are hidden — so a caption can never sit
//      over nothing (the score is insights-gated, the warning card needs rows,
//      the weather grid needs a payload). Declared, not guessed: a rule that
//      sniffed "is this block empty?" would have to know every renderer.
//   2. The SECONDARY line (`.td-env-band-more`) — the trip's exact clock times
//      and the whole-route window readings — rides the band instead of sitting
//      in the flow as a parallel statement of a fact stated above it. The band
//      advertises it (`.td-env-band--has-more`), and the CSS discloses it on
//      hover/focus on pointer devices while leaving it always visible on
//      touch, where there is no hover to discover it with.
globalThis.tdEnvSyncBands = function tdEnvSyncBands(card, state) {
  if (!card || typeof card.querySelectorAll !== 'function') return;
  var bands = card.querySelectorAll('.td-env-band');
  for (var i = 0; i < bands.length; i++) {
    var band = bands[i];
    var needs = String(band.getAttribute('data-env-band-needs') || '').split(/\s+/);
    var filled = false;
    for (var n = 0; n < needs.length; n++) {
      if (!needs[n]) continue;
      var el = card.querySelector('#' + needs[n]);
      if (el && el.hidden !== true) { filled = true; break; }
    }
    var moreFilled = false;
    var more = band.querySelector('.td-env-band-more');
    if (more) {
      var kids = more.children;
      for (var k = 0; k < kids.length; k++) {
        if (kids[k].hidden !== true) { moreFilled = true; break; }
      }
      more.hidden = !moreFilled;
    }
    if (band.classList) band.classList.toggle('td-env-band--has-more', moreFilled);
    // The dotted caption underline is a HINT, and a hint a pointer user cannot
    // decode is decoration: the tooltip says what the line is. Cleared with the
    // class, so a band that loses its secondary line stops advertising one.
    var cap = band.querySelector('.td-env-band-cap');
    if (cap && typeof cap.setAttribute === 'function') {
      if (moreFilled) cap.setAttribute('title', tdI18nText('designer.env.band.moreTitle', 'More detail'));
      else if (typeof cap.removeAttribute === 'function') cap.removeAttribute('title');
    }
    band.hidden = !filled;
  }
  var scopeEl = card.querySelector('[data-bind="env-band-scope"]');
  if (scopeEl) scopeEl.textContent = tdEnvBandScopeText(card, state);
};

// WHICH scope the numbers under the caption describe. This is the one thing
// v1 left unsaid, and leaving it unsaid is why the day's own Hi/Lo and the
// trip-window aggregate read as two statements of the same fact: the caption
// is the ATTRIBUTION, the chips stay the SELECTOR (the precedent this card
// already set for the place — the status line yields to the pressed chip). A
// single-day trip has no chip strip to change, so the caption states its one
// day itself. The multi-day test reads the STRIP's own decision (it hides for
// a 1-day trip) rather than re-deriving the calendar-day count here.
globalThis.tdEnvBandScopeText = function tdEnvBandScopeText(card, state) {
  if (!state || !state.startDate) return '';
  var idx = (typeof tdEnvPreviewDayIndex === 'function') ? tdEnvPreviewDayIndex(state) : -1;
  var strip = (card && card.querySelector) ? card.querySelector('#td-env-day-strip') : null;
  // Now names itself: -1 also means "the window", so the caption cannot tell
  // the two apart from the index alone and must ask the scope resolver.
  if (typeof globalThis.tdEnvPreviewIsNow === 'function' && globalThis.tdEnvPreviewIsNow(state)) {
    return tdI18nText('designer.env.band.scopeNow', 'Now');
  }
  if (idx < 0 && strip && strip.hidden === false) {
    return tdI18nText('designer.env.band.scopeAll', 'for the whole trip');
  }
  var d = (typeof tdEnvPreviewDate === 'function') ? tdEnvPreviewDate(state) : state.startDate;
  var dt = d ? new Date(d) : null;
  if (!dt || isNaN(dt.getTime())) return '';
  var dayNo = (idx >= 0 ? idx : 0) + 1;
  return tdI18nFmt('designer.env.band.scopeDay', 'Day {n}', { n: String(dayNo) })
    + ' \u00B7 ' + _tdEnvDayWord(dt) + ' ' + dt.getDate();
};
