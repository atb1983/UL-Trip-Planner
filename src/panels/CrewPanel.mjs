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
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
  html += '<div style="padding:16px 20px 8px">'
    + '<div style="font-size:22px;margin-bottom:6px">👥</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Adventure Crew</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Trip companions</div></div>';
  // Read crew from localStorage.
  var members = [];
  try {
    var raw = window.localStorage && window.localStorage.getItem('crew_explorers_list');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) members = parsed;
    }
  } catch (_) { /* fall through */ }
  if (members.length) {
    for (var i = 0; i < Math.min(members.length, 8); i++) {
      var m = members[i];
      var name = m.name || m.displayName || 'Member';
      var role = m.role || m.type || '';
      var emoji = m.emoji || '👤';
      html += '<div style="padding:10px 20px;border-bottom:1px solid rgba(255,255,255,.06);display:flex;align-items:center;gap:10px">'
        + '<span style="font-size:18px">' + emoji + '</span>'
        + '<div><div style="font-size:13px;font-weight:700;color:#f8fafc">' + _escC(name) + '</div>';
      if (role) html += '<div style="font-size:11px;color:#94a3b8">' + _escC(role) + '</div>';
      html += '</div></div>';
    }
  } else {
    html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px">'
      + 'No crew members added yet.<br>Add companions for your trips.</div>';
  }
  // CTA to open full crew editor.
  html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
    + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
    + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
    + 'id="crew-panel-open-full">Open Crew Editor</button>';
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
