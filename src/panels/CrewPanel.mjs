/**
 * CrewPanel — P5.3 / P.1 / T.15 PR-N — inspector-slot adapter for Crew editor.
 * =====================================================================
 *
 * Renders crew members from localStorage into the inspector slot.
 * Shows crew list + a CTA to open the full crew editor.
 *
 * P.1: Removed auto-call to globalOpenCrewQuickEditor (opens floating
 * panel that may not be visible). Content now renders in the inspector slot.
 *
 * T.15: In designing-mode context (props.designingContext === true, set by
 * RailMounts.mjs designing-mode handler when clicking the Crew rail tab),
 * prepend a purple `← Back to Trip Designer` header bar. The button closes
 * the inspector + flips globalShellMode back to 'designing' so the user
 * can keep editing the Trip Designer form with the panel still in view.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var CREW_PANEL_ID = 'crew';

function _escC(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Initials for an avatar (first letters of up to two name words). */
function _crewInitials(name) {
  if (!name) return '?';
  var parts = String(name).trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

/** Per-member weight in kg (best-effort across field names). */
function _crewWeight(m) {
  if (typeof m.packWeight === 'number') return m.packWeight;
  if (typeof m.weight === 'number') return m.weight;
  return null;
}

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('crew')`) can return the same markup
 * without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _crewPanelBuildBodyHtml(props) {
  // T.15 — designing-context header bar with "Back to Trip Designer" CTA.
  var html = '';
  if (props && props.designingContext === true) {
    html += '<div data-td-designing-context="1" style="background:rgba(167,139,250,.10);border:1px solid rgba(167,139,250,.30);padding:8px 12px;margin:0 0 8px 0;border-radius:8px;display:flex;align-items:center;gap:8px"><button type="button" id="crew-panel-back-to-td" style="background:transparent;border:none;color:#a78bfa;cursor:pointer;font-size:11px;font-weight:700;padding:0;font-family:inherit">← Back to Trip Designer</button></div>';
  }
  // Read crew from localStorage.
  var members = [];
  try {
    var raw = window.localStorage && window.localStorage.getItem('crew_explorers_list');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) members = parsed;
    }
  } catch (_) { /* fall through */ }

  // Aggregate weight stats.
  var totalW = 0, weighted = 0, maxW = 0;
  for (var w = 0; w < members.length; w++) {
    var mw = _crewWeight(members[w]);
    if (mw != null) { totalW += mw; weighted++; if (mw > maxW) maxW = mw; }
  }
  var avgW = weighted > 0 ? (totalW / weighted) : 0;

  // ── Condensed view ──
  html += '<div class="sheet-condensed">';
  if (members.length) {
    // Mini-stats: Members / kg total / kg avg.
    html += '<div class="mini-section"><div class="mini-stats">'
      + '<div class="mini-stat"><div class="v">' + members.length + '</div><div class="l">Members</div></div>'
      + '<div class="mini-stat"><div class="v">' + (Math.round(totalW * 10) / 10) + '</div><div class="l">kg total</div></div>'
      + '<div class="mini-stat"><div class="v">' + (Math.round(avgW * 10) / 10) + '</div><div class="l">kg avg</div></div>'
      + '</div></div>';

    // Weight spread bars (sorted desc).
    if (weighted > 0) {
      var sorted = members.slice().sort(function (a, b) {
        return (_crewWeight(b) || 0) - (_crewWeight(a) || 0);
      });
      html += '<div class="mini-section"><div class="mini-h"><span>Pack weight spread</span></div>';
      for (var s = 0; s < Math.min(sorted.length, 6); s++) {
        var sm = sorted[s];
        var smw = _crewWeight(sm);
        if (smw == null) continue;
        var pct = maxW > 0 ? Math.round((smw / maxW) * 100) : 0;
        html += '<div class="bar-row"><span class="bl">' + _escC(sm.name || sm.displayName || 'Member') + '</span>'
          + '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;"></div></div>'
          + '<span class="bv">' + (Math.round(smw * 10) / 10) + ' kg</span></div>';
      }
      html += '</div>';
    }

    // Roster mini-list (top 2, mockup style).
    html += '<div class="mini-section"><div class="mini-h"><span>Roster</span></div><div class="mini-list">';
    for (var i = 0; i < Math.min(members.length, 3); i++) {
      var m = members[i];
      var name = m.name || m.displayName || 'Member';
      var role = m.role || m.type || '';
      var home = m.home || m.homeBase || m.location || '';
      var sub = [role, home].filter(Boolean).join(' · ');
      var avaBg = m.bg ? m.bg : 'linear-gradient(135deg,#06b6d4,#3b82f6)';
      html += '<div class="mini-row">'
        + '<div class="ava" style="background:' + _escC(avaBg) + ';color:#fff;">' + _escC(_crewInitials(name)) + '</div>'
        + '<div class="mr-body"><div class="mr-title">' + _escC(name) + '</div>'
        + (sub ? '<div class="mr-sub">' + _escC(sub) + '</div>' : '') + '</div>'
        + (typeof m.tripsTogether === 'number' ? '<div class="mr-val">' + m.tripsTogether + ' trips</div>' : '')
        + '</div>';
    }
    html += '</div></div>';
  } else {
    html += '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">👥</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Adventure Crew</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Trip companions</div></div>'
      + '<div style="padding:24px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'No crew members added yet.<br>Add companions for your trips.</div>';
  }
  html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
    + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
    + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
    + 'id="crew-panel-open-full">Open Crew Editor</button>'
    + '</div>';

  // ── Full-only view ──
  html += '<div class="sheet-full-only">';
  html += '<div style="display:flex;justify-content:space-between;align-items:center;padding:20px 20px 12px;gap:8px;flex-wrap:wrap;">'
    + '<h3 style="margin:0;color:#f8fafc;font-size:16px;">👥 Adventure Crew · <span style="color:#94a3b8;font-weight:600;">' + members.length + ' member' + (members.length === 1 ? '' : 's') + '</span></h3>'
    + '</div>';
  if (members.length) {
    // Crew grid of cards.
    html += '<div class="crew-grid" role="list" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;padding:0 20px 16px;">';
    for (var j = 0; j < Math.min(members.length, 24); j++) {
      var mf = members[j];
      var nf = mf.name || mf.displayName || 'Member';
      var rf = mf.role || mf.type || '';
      var homef = mf.home || mf.homeBase || mf.location || '';
      var wf = _crewWeight(mf);
      var avaBgf = mf.bg ? mf.bg : 'linear-gradient(135deg,#06b6d4,#3b82f6)';
      html += '<div class="crew-card" role="listitem" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:12px;padding:14px;text-align:center;">'
        + '<div class="crew-avatar" aria-hidden="true" style="width:44px;height:44px;border-radius:50%;margin:0 auto 8px;background:' + _escC(avaBgf) + ';color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:16px;">' + _escC(_crewInitials(nf)) + '</div>'
        + '<div class="crew-name" style="font-size:14px;font-weight:800;color:#f8fafc;">' + _escC(nf) + '</div>'
        + (rf ? '<div class="crew-role" style="font-size:11px;color:#94a3b8;margin-top:2px;">' + _escC(rf) + '</div>' : '');
      if (homef) html += '<div class="crew-stat" style="display:flex;justify-content:space-between;font-size:11px;color:#94a3b8;margin-top:8px;"><span>📍 Home</span><span style="color:#cbd5e1;">' + _escC(homef) + '</span></div>';
      if (wf != null) html += '<div class="crew-stat" style="display:flex;justify-content:space-between;font-size:11px;color:#94a3b8;margin-top:4px;"><span>🎒 Weight</span><span style="color:#cbd5e1;">' + (Math.round(wf * 10) / 10) + ' kg</span></div>';
      if (typeof mf.tripsTogether === 'number') html += '<div class="crew-stat" style="display:flex;justify-content:space-between;font-size:11px;color:#94a3b8;margin-top:4px;"><span>⭐ Trips</span><span style="color:#cbd5e1;">' + mf.tripsTogether + '</span></div>';
      html += '</div>';
    }
    html += '</div>';
  } else {
    html += '<div style="padding:12px 20px;color:#94a3b8;font-size:12px;line-height:1.6">'
      + '<p>Add crew members to track weight distribution per person, assign roles, '
      + 'and manage shared gear across your group.</p>'
      + '</div>';
  }
  html += '</div>';
  return html;
}

/**
 * Mount the Crew panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function crewPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _crewPanelBuildBodyHtml(props);
  // T.15 — designing-context back-to-designer CTA.
  var backBtn = slotEl.querySelector('#crew-panel-back-to-td');
  if (backBtn) {
    backBtn.addEventListener('click', function () {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
          window.globalRightInspector.close();
        }
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('designing');
        }
      } catch (err) { console.warn('[CrewPanel] back-to-td click threw:', err); }
    });
  }
  var cta = slotEl.querySelector('#crew-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      // A.7 — call the real full-view opener directly. The previous
      // A.6 fallback `globalShowPanel('crew')` was itself a self-loop
      // (the panel ID matches the registerPanel ID) and is dead code in
      // production (the opener always loads via CrewQuickEditor.html).
      try {
        if (typeof window.globalOpenCrewQuickEditor === 'function') {
          window.globalOpenCrewQuickEditor();
        }
      } catch (err) { console.warn('[CrewPanel] open-full click threw:', err); }
    });
  }
}

function crewPanelUnmount() { /* no-op */ }
function crewPanelRefresh(slotEl, props) { crewPanelMount(slotEl, props); }

var CrewPanel = {
  mount: crewPanelMount,
  unmount: crewPanelUnmount,
  refresh: crewPanelRefresh,
  // A.1 — see PreferencesPanel.getContent comment for the rationale.
  getContent: function (props) { return _crewPanelBuildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.CrewPanel = CrewPanel;
}
