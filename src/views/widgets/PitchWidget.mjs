import { isPluginEnabled } from '/js/plugin-enabled.mjs';
/**
 * PitchWidget.mjs — dashboard grid card for Pitch Guide.
 * ======================================================
 *
 * Compact pitch-widget card for the dashboard grid. Shows:
 *   - Mini preview: quality score + wind emoji
 *   - Expanded: score ring, wind direction with simplified compass,
 *     key conditions (temp/rain), top tent-orientation tip
 *   - CTA to open full Pitch Guide inspector panel
 *
 * Mount contract:
 *   window.mountPitchWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es'
 *   window.unmountPitchWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge assignments kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext.
 *   - Uses BaseWidget.header() + BaseWidget.container() for consistent chrome.
 */

  'use strict';

  // ─── Self-contained widget CSS ───────────────────────────────────
  var PITCH_CSS = ''
    + '.widget.pitch-widget .w-h .w-title{color:var(--accent,#06b6d4)}'
    + '.pw-hero{display:flex;align-items:center;gap:14px;margin:4px 0 10px}'
    + '.pw-score-ring{position:relative;width:64px;height:64px;flex-shrink:0;display:flex;align-items:center;justify-content:center}'
    + '.pw-score-ring .hr-ring{--hr-size:64px}'
    + '.pw-score-ring svg{width:64px;height:64px;transform:rotate(-90deg)}'
    + '.pw-score-ring .pw-ring-bg{fill:none;stroke:rgba(255,255,255,0.06);stroke-width:5}'
    + '.pw-score-ring .pw-ring-fg{fill:none;stroke-width:5;stroke-linecap:round;transition:stroke-dashoffset 0.6s ease}'
    + '.pw-score-center{position:absolute;display:flex;flex-direction:column;align-items:center;gap:1px}'
    + '.pw-score-num{font-family:Sora,sans-serif;font-weight:850;font-size:20px;line-height:1;letter-spacing:-0.3px}'
    + '.pw-score-label{font-size:7px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;opacity:0.7}'
    + '.pw-info{flex:1;min-width:0}'
    + '.pw-wind-row{display:flex;align-items:center;gap:8px;margin-bottom:4px}'
    + '.pw-wind-badge{display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:700}'
    + '.pw-wind-val{font-family:Sora,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc)}'
    + '.pw-wind-unit{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600}'
    + '.pw-wind-dir{font-size:10px;color:var(--text-secondary,#94a3b8);font-weight:600}'
    + '.pw-cond-row{display:flex;gap:6px;flex-wrap:wrap}'
    + '.pw-cond-chip{display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:600;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06)}'
    + '.pw-tip{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;margin:8px 0 10px;border-radius:8px;background:rgba(6,182,212,0.06);border:1px solid rgba(6,182,212,0.12)}'
    + '.pw-tip-ico{font-size:14px;line-height:1.2;flex-shrink:0}'
    + '.pw-tip-body{flex:1;min-width:0}'
    + '.pw-tip-title{font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);line-height:1.2}'
    + '.pw-tip-desc{font-size:9px;color:var(--text-secondary,#94a3b8);line-height:1.3;margin-top:2px}'
    + '.pw-open-btn{margin:0;width:100%;padding:8px;border-radius:8px;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.10);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;transition:all 0.15s ease;display:flex;align-items:center;justify-content:center;gap:6px;margin-top:2px}'
    + '.pw-open-btn:hover{background:rgba(6,182,212,0.18);border-color:rgba(6,182,212,0.5)}'
    + '.pw-open-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.pw-empty{padding:14px;text-align:center}'
    + '.pw-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px}'
    // ── Multiday day scrubber + mini campsite visual (mockup parity) ──
    + '.pw-days{display:flex;gap:6px;margin-bottom:10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:8px;padding:4px}'
    // margin:0 neutralizes the legacy `button { margin-top: 25px }` leak
    // (Styles.html _forms.css) that pushes every button down 25px.
    + '.pw-day{margin:0;flex:1;padding:6px 4px;min-height:36px;justify-content:center;text-align:center;border-radius:6px;cursor:pointer;border:1px solid transparent;background:transparent;color:var(--text-secondary,#94a3b8);font-family:inherit;transition:all 0.15s;display:flex;flex-direction:column;align-items:center;gap:1px}'
    + '.pw-day:hover{background:rgba(255,255,255,0.05)}'
    + '.pw-day.active{background:rgba(6,182,212,0.12);border-color:rgba(6,182,212,0.4)}'
    + '.pw-day:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.pw-day-name{font-size:10px;font-weight:800}'
    + '.pw-day.active .pw-day-name{color:var(--accent,#06b6d4)}'
    + '.pw-day-score{font-size:9px;font-family:var(--font-mono,monospace);font-weight:700}'
    + '.pw-mini-box{display:flex;align-items:center;gap:10px;padding:8px 10px;margin:8px 0 10px;border-radius:8px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06)}'
    + '.pw-mini-svg{width:52px;height:52px;flex-shrink:0;background:#0a1120;border-radius:6px;border:1px solid rgba(255,255,255,0.08);display:flex;align-items:center;justify-content:center}'
    + '.pw-mini-desc{flex:1;min-width:0}'
    + '.pw-mini-title{font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);display:flex;align-items:center;gap:4px}'
    + '.pw-mini-text{font-size:9px;color:var(--text-secondary,#94a3b8);line-height:1.3;margin-top:2px}'
    + '.pw-actions{display:flex;gap:8px}'
    + '.pw-btn{margin:0;flex:1;padding:8px 7px;min-height:34px;border-radius:8px;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.10);color:var(--accent,#06b6d4);font-size:10px;font-weight:700;cursor:pointer;font-family:inherit;transition:all 0.15s;display:flex;align-items:center;justify-content:center;gap:5px}'
    + '.pw-btn-full{flex:1.4}'
    + '.pw-btn:hover{background:rgba(6,182,212,0.18);border-color:rgba(6,182,212,0.5)}'
    + '.pw-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '@media (prefers-reduced-motion:reduce){.pw-ring-fg,.pw-day,.pw-btn,.pw-open-btn,.pw-mini-box{transition:none!important}}'
    // ── Day scrubber (tabstrip) ────────────────────────────────────
    + '.wt-mn-tabs{display:flex;gap:4px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:8px;padding:4px}'
    + '.wt-mn-tab{margin:0;flex:1;padding:6px 4px;min-height:36px;justify-content:center;text-align:center;border-radius:6px;cursor:pointer;border:1px solid transparent;background:transparent;color:var(--text-secondary,#94a3b8);font-family:inherit;transition:all 0.15s;display:flex;flex-direction:column;align-items:center;gap:1px}'
    + '.wt-mn-tab:hover{background:rgba(255,255,255,0.05)}'
    + '.wt-mn-tab.active{background:rgba(6,182,212,0.12);border-color:rgba(6,182,212,0.4)}'
    + '.wt-mn-tab:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '@media (prefers-reduced-motion:reduce){.wt-mn-tab{transition:none!important}}'
    // ── Camp checklist modal ────────────────────────────────────────
    // Widget-dialog band (--z-camp-modal, the ladder in
    // src/styles/styles/_overrides.css): above every sheet/menu and the
    // full-screen loader (10000), under the shared-modal stack (100040). At
    // 9999 the dialog could be buried by an open #loader or any shared modal —
    // and its clicks with it. PitchGuidePanel.css ships the same value.
    + '.cc-modal-backdrop{position:fixed;inset:0;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;z-index:var(--z-camp-modal,100039);padding:16px}'
    + '.cc-modal{background:rgba(15,23,42,0.98);border:1px solid rgba(255,255,255,0.1);border-radius:16px;width:100%;max-width:420px;max-height:90vh;display:flex;flex-direction:column;backdrop-filter:blur(12px)}'
    + '.cc-modal-head{padding:14px 16px;border-bottom:1px solid rgba(255,255,255,0.06);display:flex;align-items:center;justify-content:space-between}'
    + '.cc-modal-title{font-family:Sora,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc)}'
    + '.cc-modal-close{background:none;border:none;color:var(--text-secondary,#94a3b8);font-size:18px;cursor:pointer;padding:4px;line-height:1}'
    + '.cc-modal-close:hover{color:var(--text-primary,#f8fafc)}'
    + '.cc-days{display:flex;gap:4px;padding:8px 12px;background:rgba(255,255,255,0.02);border-bottom:1px solid rgba(255,255,255,0.06)}'
    + '.cc-day{margin:0;flex:1;padding:6px 4px;min-height:32px;justify-content:center;text-align:center;border-radius:6px;cursor:pointer;border:1px solid transparent;background:transparent;color:var(--text-secondary,#94a3b8);font-family:inherit;transition:all 0.15s;display:flex;flex-direction:column;align-items:center;gap:1px}'
    + '.cc-day:hover{background:rgba(255,255,255,0.05)}'
    + '.cc-day.active{background:rgba(6,182,212,0.12);border-color:rgba(6,182,212,0.4)}'
    + '.cc-day-name{font-size:9px;font-weight:800}'
    + '.cc-day.active .cc-day-name{color:var(--accent,#06b6d4)}'
    + '.cc-day-pct{font-size:8px;font-family:var(--font-mono,monospace);font-weight:700}'
    + '.cc-list{flex:1 1 auto;overflow-y:auto;padding:8px 10px;display:flex;flex-direction:column;gap:3px}'
    + '.cc-row{display:flex;align-items:center;gap:8px;padding:7px 8px;border-radius:8px;cursor:pointer;color:var(--text-primary,#f8fafc);transition:background 0.15s}'
    + '.cc-row:hover{background:rgba(255,255,255,0.04)}'
    + '.cc-row.is-done{opacity:0.7}'
    + '.cc-ico{flex:none;font-size:14px;opacity:0.9}'
    + '.cc-label{flex:1;min-width:0;font-size:12px;font-weight:600}'
    + '.cc-row.is-done .cc-label{color:var(--text-tertiary,#64748b);text-decoration:line-through}'
    + '.cc-check{flex:none;width:18px;height:18px;border-radius:5px;border:1.5px solid rgba(148,163,184,0.5);display:grid;place-items:center;font-size:11px;color:transparent;transition:all 0.15s ease}'
    + '.cc-row.is-done .cc-check{background:var(--success,#10b981);border-color:var(--success,#10b981);color:#04150d}'
    + '.cc-foot{padding:10px 12px;border-top:1px solid rgba(255,255,255,0.06);display:flex;gap:8px}'
    + '.cc-reset{margin:0;flex:1;padding:7px;border-radius:7px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);font-size:10px;font-weight:800;cursor:pointer;font-family:inherit;transition:all 0.15s}'
    + '.cc-reset:hover{color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.08)}'
    + '.cc-all-done{font-size:10px;font-weight:800;color:var(--success,#10b981);text-align:center;padding:6px}'
    + '@media (prefers-reduced-motion:reduce){.cc-row,.cc-check,.cc-day,.cc-modal{transition:none!important}}';

  // ─── Wind direction helpers ─────────────────────────────────────
  var WIND_DIR_NAMES = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

  function _windDirName(deg) {
    if (deg == null) return '—';
    var index = Math.round(deg / 22.5) % 16;
    return WIND_DIR_NAMES[index];
  }

  // ── Camp checklist (modal) ──────────────────────────────────────
  var CC_KEY = 'td_pitch_camp_checklist';
  var CC_ITEMS = [
    { key: 'pitch', ico: '⛺', label: 'Pitch tent' },
    { key: 'sleep', ico: '🛌', label: 'Set up sleeping system' },
    { key: 'water', ico: '💧', label: 'Filter & store water' },
    { key: 'cook', ico: '🍳', label: 'Cook dinner' },
    { key: 'food', ico: '🐻', label: 'Hang / store food' },
    { key: 'wash', ico: '🧼', label: 'Wash up away from water' },
    { key: 'gear', ico: '🎒', label: 'Stage gear for morning' },
    { key: 'layers', ico: '🧥', label: 'Lay out warm layers' }
  ];

  function _ccReadState() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return {};
      var raw = window.localStorage.getItem(CC_KEY);
      if (raw) return JSON.parse(raw) || {};
    } catch (_) {}
    return {};
  }

  function _ccWriteState(state) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(CC_KEY, JSON.stringify(state || {}));
      }
    } catch (_) {}
  }

  function _ccProgress(state, dayCount) {
    var done = 0;
    var total = CC_ITEMS.length * Math.max(1, dayCount);
    for (var d = 0; d < dayCount; d++) {
      var dayState = state[d] || {};
      for (var i = 0; i < CC_ITEMS.length; i++) {
        if (dayState[CC_ITEMS[i].key]) done++;
      }
    }
    return { done: done, total: total, pct: total > 0 ? Math.round((done / total) * 100) : 0 };
  }

  function _renderCampChecklistModal(dayCount) {
    var state = _ccReadState();
    var days = [];
    for (var d = 0; d < dayCount; d++) days.push(d);

    var daysHtml = '';
    for (var di = 0; di < days.length; di++) {
      var dIdx = days[di];
      var dayState = state[dIdx] || {};
      var dayDone = 0;
      for (var ddi = 0; ddi < CC_ITEMS.length; ddi++) {
        if (dayState[CC_ITEMS[ddi].key]) dayDone++;
      }
      var dayPct = CC_ITEMS.length > 0 ? Math.round((dayDone / CC_ITEMS.length) * 100) : 0;
      daysHtml += '<button type="button" class="cc-day' + (dIdx === 0 ? ' active' : '') + '" data-cc-day="' + dIdx + '" aria-pressed="' + (dIdx === 0 ? 'true' : 'false') + '">' +
        '<span class="cc-day-name">' + _t('widget.pitch.day', 'Day {n}', { n: dIdx + 1 }) + '</span>' +
        '<span class="cc-day-pct">' + dayPct + '%</span>' +
      '</button>';
    }

    var itemsHtml = '';
    for (var ii = 0; ii < CC_ITEMS.length; ii++) {
      var item = CC_ITEMS[ii];
      var dayState0 = state[0] || {};
      var checked = !!dayState0[item.key];
      itemsHtml += '<div class="cc-row' + (checked ? ' is-done' : '') + '" data-cc-key="' + item.key + '" role="checkbox" aria-checked="' + (checked ? 'true' : 'false') + '" tabindex="0">' +
        '<span class="cc-ico" aria-hidden="true">' + item.ico + '</span>' +
        '<span class="cc-label">' + _esc(item.label) + '</span>' +
        '<span class="cc-check" aria-hidden="true">✓</span>' +
      '</div>';
    }

    return '<div class="cc-modal-backdrop" id="cc-modal-backdrop">' +
      '<div class="cc-modal" role="dialog" aria-modal="true" aria-label="' + _esc(_t('widget.pitch.campChecklist', 'Camp Setup Checklist')) + '">' +
        '<div class="cc-modal-head">' +
          '<span class="cc-modal-title">🏕️ ' + _esc(_t('widget.pitch.campChecklist', 'Camp Setup Checklist')) + '</span>' +
          '<button type="button" class="cc-modal-close" id="cc-modal-close" aria-label="' + _esc(_t('common.close', 'Close')) + '">✕</button>' +
        '</div>' +
        '<div class="cc-days" role="tablist" aria-label="' + _esc(_t('widget.pitch.days', 'Days')) + '">' + daysHtml + '</div>' +
        '<div class="cc-list" id="cc-list">' + itemsHtml + '</div>' +
        '<div class="cc-foot">' +
          '<button type="button" class="cc-reset" id="cc-reset">↺ ' + _esc(_t('widget.pitch.resetDay', 'Reset day')) + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function _openCampChecklist() {
    try {
      if (typeof window === 'undefined') return;
      var draft = (typeof window.atReadTripDraft === 'function') ? window.atReadTripDraft() : null;
      var dayCount = 1;
      if (draft) {
        if (typeof draft.durationDays === 'number' && draft.durationDays > 1) dayCount = Math.max(1, Math.round(draft.durationDays));
        else if (typeof draft.nights === 'number' && draft.nights > 0) dayCount = Math.max(1, draft.nights);
        else if (draft.tripType === 'overnight') dayCount = 2;
      }
      // Same ceiling as the full drawer (CC_DAY_TAB_CAP there): the tabs are
      // rendered synchronously, so a nonsense durationDays would hang the
      // click instead of opening the dialog.
      dayCount = Math.min(31, Math.max(1, dayCount));
      var modalHtml = _renderCampChecklistModal(dayCount);
      // One dialog at a time: a second open (widget button + drawer CTA, or a
      // double-tap before the first settles) used to stack a second
      // #cc-modal-container with duplicate #cc-modal-backdrop ids — the first
      // Escape/backdrop handler then closed only one and left the other
      // covering the page. Drop any prior container first.
      var prevContainer = document.getElementById('cc-modal-container');
      if (prevContainer && prevContainer.parentNode) {
        prevContainer.parentNode.removeChild(prevContainer);
      }
      var container = document.createElement('div');
      container.id = 'cc-modal-container';
      container.innerHTML = modalHtml;
      document.body.appendChild(container);

      // The dialog's rules ride the <style> block this widget writes into its
      // own slot, so they are exactly as durable as that slot: a render path
      // that clears the slot's markup takes the rules with it. Without them
      // `.cc-modal-backdrop{position:fixed;inset:0;...}` never applies, the
      // dialog mounts as plain text at the end of <body> — behind the fixed
      // shell and scrolled out of sight — and the button reads as dead even
      // though the click ran. Re-inject the same rules into <head> in that
      // case, so the dialog is a real, visible layer whenever the click lands.
      // Only acts on a MEASURED missing layer: when computed style is not
      // available (vm harnesses, exotic embeddings) nothing is touched.
      // THE LAYER IS GUARANTEED, not hoped for. The dialog's rules ride the
      // <style> block this widget writes into its own slot, so any render path
      // that rewrites the slot takes the rules with it; `.cc-modal-backdrop` then
      // never applies, the dialog mounts as plain text at the end of <body>
      // behind the fixed shell, and the button reads as dead even though the
      // click ran (user report: "it should show a dialog with the camp
      // checklist"). Three steps, cheapest first: make sure the sheet exists,
      // then MEASURE it, and give the backdrop the geometry inline when the
      // measurement says the rule is missing — inline styles survive a wiped or
      // overridden stylesheet, so no missing rule can hide the dialog again.
      if (typeof document.createElement === 'function') {
        try {
          // Never the BODY: a body-level <style> lands in the same sink as the
          // dialog container (test harnesses and a detached-body host alike), and
          // the head/element pair always exists in a real document.
          var ccHead = document.head || document.documentElement;
          if (!document.getElementById('cc-modal-css') && ccHead && typeof ccHead.appendChild === 'function') {
            var ccStyle = document.createElement('style');
            ccStyle.id = 'cc-modal-css';
            ccStyle.textContent = PITCH_CSS;
            ccHead.appendChild(ccStyle);
          }
          // The layer is written INLINE on every open — not only when a
          // measurement said the rule was missing. Inline beats the
          // stylesheet, a wiped slot and any rebuild that dropped this rule, so
          // the dialog is a viewport-sized layer the moment it mounts. Measuring
          // first only helped the host whose rules HAD survived: the failing
          // case was a rule that applied but lost the stacking order, and a
          // position check cannot see that.
          var ccLayer = container.querySelector('#cc-modal-backdrop');
          if (ccLayer) {
            ccLayer.style.position = 'fixed';
            ccLayer.style.inset = '0';
            ccLayer.style.display = 'flex';
            ccLayer.style.alignItems = 'center';
            ccLayer.style.justifyContent = 'center';
            ccLayer.style.zIndex = '100039';
            ccLayer.style.background = 'rgba(0,0,0,0.6)';
            ccLayer.style.padding = '16px';
          }
        } catch (_) { /* the dialog still mounts — only its layer styling is at risk */ }
      }
      // A container that never reached the document is not a dialog: a host that
      // refuses the body append (a detached body during a shell swap) is retried
      // on the document element before anything is reported as broken.
      if (!container.parentNode) {
        try { (document.documentElement || document.body).appendChild(container); } catch (_) {}
      }

    var backdrop = container.querySelector('#cc-modal-backdrop');
    var closeBtn = container.querySelector('#cc-modal-close');
    var resetBtn = container.querySelector('#cc-reset');
    var listEl = container.querySelector('#cc-list');
    var dayBtns = container.querySelectorAll('[data-cc-day]');
    var activeDay = 0;

    function close() {
      // The document listener goes with the dialog. It used to be removed ONLY
      // on Escape, so closing with ✕ or the backdrop left one behind and a
      // dozen opens meant a dozen handlers on the same key.
      try { document.removeEventListener('keydown', escHandler); } catch (_) { /* host without it */ }
      if (container.parentNode) container.parentNode.removeChild(container);
    }

    function renderDay(dayIdx) {
      activeDay = dayIdx;
      var state = _ccReadState();
      var dayState = state[dayIdx] || {};
      var html = '';
      for (var i = 0; i < CC_ITEMS.length; i++) {
        var item = CC_ITEMS[i];
        var checked = !!dayState[item.key];
        html += '<div class="cc-row' + (checked ? ' is-done' : '') + '" data-cc-key="' + item.key + '" role="checkbox" aria-checked="' + (checked ? 'true' : 'false') + '" tabindex="0">' +
          '<span class="cc-ico" aria-hidden="true">' + item.ico + '</span>' +
          '<span class="cc-label">' + _esc(item.label) + '</span>' +
          '<span class="cc-check" aria-hidden="true">✓</span>' +
        '</div>';
      }
      listEl.innerHTML = html;
      var rows = listEl.querySelectorAll('.cc-row');
      for (var r = 0; r < rows.length; r++) {
        (function (row) {
          row.addEventListener('click', function () {
            var key = row.getAttribute('data-cc-key');
            var st = _ccReadState();
            var ds = st[activeDay] || {};
            ds[key] = !ds[key];
            st[activeDay] = ds;
            _ccWriteState(st);
            renderDay(activeDay);
          });
          row.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              row.click();
            }
          });
        })(rows[r]);
      }
      for (var di2 = 0; di2 < dayBtns.length; di2++) {
        var btn = dayBtns[di2];
        var btnDay = parseInt(btn.getAttribute('data-cc-day'), 10) || 0;
        btn.classList.toggle('active', btnDay === activeDay);
        btn.setAttribute('aria-pressed', btnDay === activeDay ? 'true' : 'false');
      }
    }

    if (closeBtn) closeBtn.addEventListener('click', close);
    if (resetBtn) resetBtn.addEventListener('click', function () {
      var st = _ccReadState();
      st[activeDay] = {};
      _ccWriteState(st);
      renderDay(activeDay);
    });
    if (backdrop) backdrop.addEventListener('click', function (ev) {
      if (ev.target === backdrop) close();
    });

    for (var di = 0; di < dayBtns.length; di++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var dayIdx = parseInt(btn.getAttribute('data-cc-day'), 10) || 0;
          renderDay(dayIdx);
        });
      })(dayBtns[di]);
    }

    renderDay(0);

    var escHandler = function (ev) {
      if (ev.key === 'Escape') close();
    };
    document.addEventListener('keydown', escHandler);
    // Keyboard entry: the dialog takes focus, the way a real dialog does. The
    // close button is the first stop, because it exists in every state of the
    // list (a day with no rows cannot swallow the focus ring).
    try {
      var ccFocus = container.querySelector('#cc-modal-close') || container.querySelector('.cc-row');
      if (ccFocus && typeof ccFocus.focus === 'function') ccFocus.focus();
    } catch (_) { /* a host without focus support still shows the dialog */ }
    } catch (err) {
      // Same contract as the full drawer's _openCampChecklist: a container
      // appended before the throw would strand a full-screen fixed backdrop
      // over the page with no working controls, so drop it and say so.
      try {
        if (typeof container !== 'undefined' && container && container.parentNode) {
          container.parentNode.removeChild(container);
        }
      } catch (_) { /* nothing left to clean up */ }
      if (typeof console !== 'undefined' && console.error) {
        console.error('[PitchWidget] _openCampChecklist failed:', err);
      }
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        try { window.globalShowToast(_t('widget.pitch.campChecklistFailed', 'Camp Checklist could not be opened. Please try again.'), 'error'); } catch (_) {}
      }
    }
  }

  // ─── Score color / grade ────────────────────────────────────────

  function _scoreColor(score) {
    if (score >= 80) return '#10b981';
    if (score >= 55) return '#f59e0b';
    return '#ef4444';
  }

  function _gradeSpec(score) {
    if (score >= 80) return { key: 'widget.pitch.grade.excellent', fb: 'Excellent' };
    if (score >= 65) return { key: 'widget.pitch.grade.good', fb: 'Good' };
    if (score >= 45) return { key: 'widget.pitch.grade.fair', fb: 'Fair' };
    return { key: 'widget.pitch.grade.poor', fb: 'Poor' };
  }

  function _scoreLabel(score) {
    var spec = _gradeSpec(score);
    return _t(spec.key, spec.fb);
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Overnight gate: Pitch Guide is overnight-only. A day trip has none of
  // the standard overnight signals (explicit flag, durationDays > 1,
  // durationHours >= 18, nights > 0).
  function _pwIsOvernightTrip(draft) {
    if (!draft) return false;
    if (draft.isOvernight || draft.stayOvernight || draft.overnight) return true;
    if (draft.tripType === 'overnight' || draft.duration === 'overnight') return true;
    if (typeof draft.nights === 'number' && draft.nights > 0) return true;
    if (typeof draft.durationDays === 'number' && draft.durationDays > 1) return true;
    if (typeof draft.durationHours === 'number' && draft.durationHours >= 18) return true;
    return false;
  }

  // ── Multiday itinerary (weather-backed only) ──────────────────────
  var _pwActiveDay = 0;

  function _pitchConditionsFromCurrent(current) {
    if (!current || typeof current !== 'object') return null;
    var windSpeed = typeof current.wind === 'number' ? current.wind : null;
    var windDeg = typeof current.windDeg === 'number' ? current.windDeg :
      (typeof current.windDirection === 'number' ? current.windDirection : null);
    var temp = typeof current.temp === 'number' ? current.temp : null;
    var rain = typeof current.rain === 'number' ? current.rain : null;
    // A pitch assessment needs real wind speed/direction, temperature, and
    // precipitation values. Do not fill missing fields with mock conditions.
    if (windSpeed === null || windDeg === null || temp === null || rain === null) return null;
    return {
      windSpeed: Math.round(windSpeed),
      windDeg: windDeg,
      gust: typeof current.gust === 'number' ? Math.round(current.gust) : null,
      temp: Math.round(temp),
      rain: Math.round(rain)
    };
  }

  function _fetchPitchWeather() {
    var draft = null;
    if (typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft && typeof window !== 'undefined' && window.localStorage) {
      try {
        var dRaw = window.localStorage.getItem('td_shell_designer_draft');
        if (dRaw) draft = JSON.parse(dRaw);
      } catch (_) {}
    }
    var wx = null;
    // Route through the canonical AT weather accessor when loaded (same as
    // the drawer + full panel): it installs/re-claims the live bridge (real
    // server forecast with a valid key; honest unavailable otherwise) and
    // never silently serves mock through a legacy keyless service left on
    // the seam. Legacy chain only as the standalone-sandbox fallback.
    var ws = null;
    if (typeof window !== 'undefined') {
      try {
        if (typeof window.atWxService === 'function') ws = window.atWxService();
      } catch (_) { /* fall through to the legacy chain */ }
    }
    if (!ws && typeof window !== 'undefined') {
      ws = window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null);
    }
    if (ws && typeof ws.getWeatherData === 'function') {
      try { wx = ws.getWeatherData((draft && draft.origin) || 'Current Location', false, 'live'); } catch (_) {}
    }
    return { draft: draft, weather: wx };
  }

  // Minute-of-day (0-1439) of a forecast row timestamp.
  function _pwMinutesOfDay(date) {
    return date.getHours() * 60 + date.getMinutes();
  }

  // Sunset of a forecast day in minutes-of-day (sunsetRaw epoch seconds or
  // "HH:MM" string). Null when the day has no sun data.
  function _pwSunsetMin(day) {
    try {
      if (!day) return null;
      var set = null;
      if (typeof day.sunsetRaw === 'number') set = _pwMinutesOfDay(new Date(day.sunsetRaw * 1000));
      else if (typeof day.sunset === 'string') {
        var p = day.sunset.split(':').map(Number);
        if (p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) && p[0] >= 0 && p[0] < 24) set = p[0] * 60 + p[1];
      }
      return (set == null || !isFinite(set)) ? null : set;
    } catch (_) { return null; }
  }

  // Hourly row nearest to a target minute-of-day (round-the-clock distance).
  function _pwNearestHourly(hourly, targetMin) {
    if (!Array.isArray(hourly) || !hourly.length) return null;
    var best = null;
    var bestDist = Infinity;
    for (var i = 0; i < hourly.length; i++) {
      var hs = hourly[i];
      if (!hs || typeof hs.dt !== 'number') continue;
      var slotMin = _pwMinutesOfDay(new Date(hs.dt * 1000));
      var dist = Math.min(Math.abs(slotMin - targetMin), 1440 - Math.abs(slotMin - targetMin));
      if (dist < bestDist) { bestDist = dist; best = hs; }
    }
    return best;
  }

  // Camp-hour preference (parity with the full modal + trip-score blend):
  // grade the night you pitch — the hourly row nearest sunset + 30' (19:00
  // fallback) — never the hot daytime peak, so a 35° afternoon does not
  // ding a cool 21:00 campout (user reports: heat double-counted, surfaces
  // disagreeing). Falls back to the daily summary when the payload has no
  // usable hourly coverage (legacy behavior preserved).
  function _pitchConditionsFromDay(day) {
    if (!day || typeof day !== 'object') return null;
    if (Array.isArray(day.hourly) && day.hourly.length) {
      var setMin = _pwSunsetMin(day);
      var target = (setMin != null) ? (setMin + 30) % 1440 : 19 * 60;
      var slotRow = _pwNearestHourly(day.hourly, target);
      var slot = slotRow && (slotRow.slot || slotRow);
      if (slot) {
        var c = {};
        if (typeof slot.wind === 'number') c.wind = slot.wind;
        if (typeof slot.windDeg === 'number') c.windDeg = slot.windDeg;
        else if (typeof slot.windDirection === 'number') c.windDirection = slot.windDirection;
        if (typeof slot.temp === 'number') c.temp = slot.temp;
        if (typeof slot.rain === 'number') c.rain = slot.rain;
        if (typeof slot.gust === 'number') c.gust = slot.gust;
        var cc = _pitchConditionsFromCurrent(c);
        if (cc) return cc;
      }
    }
    return _pitchConditionsFromCurrent(day.current || day.peak || day.start);
  }

  // Trip-window scoping (user report: "Pitch widget shows multiple days
  // but the trip is only a 1 day trip"): the day scrubber must only offer
  // forecast days that fall INSIDE the trip's own range. Uses the SAME
  // canonical calendar-day window the Trip Score + advisories use —
  // atTripWindowDays (duration = max(1, round(durationDays)), aligned to
  // local midnight of the start date), so a 1-day trip shows exactly one
  // day and a sub-day trip shows its single calendar day. When the
  // canonical seam isn't loaded (standalone sandboxes) or the draft has no
  // usable start date, every forecast day is kept — legacy behavior.
  function _fetchPitchDays(weather, draft) {
    var days = [];
    if (!weather || !Array.isArray(weather.days)) return days;
    var windowed = weather.days;
    try {
      if (typeof window !== 'undefined' && typeof window.atTripWindowDays === 'function') {
        windowed = window.atTripWindowDays(weather.days, draft || null) || weather.days;
      }
    } catch (_) { windowed = weather.days; }
    for (var i = 0; i < windowed.length; i++) {
      var conditions = _pitchConditionsFromDay(windowed[i]);
      if (!conditions) continue;
      // Per-day moon (celestial-gated) so day chips + the selected day's
      // score share the SAME lunar input (parity with the full panel).
      if (isPluginEnabled('celestial')) {
        var moon = _moonAt(draft, i);
        if (moon && moon.illumination != null) conditions.moonIllum = moon.illumination;
      }
      conditions.score = _computePitchScore(conditions);
      days.push(conditions);
    }
    return days;
  }

  // A place as a NAME, never a bare coordinate pair (user request: "if we have
  // the location name, it is better if we try to show it"). Same rule as the
  // full drawer: the designer's name candidates first (originName →
  // cityInput → origin), formatted through the canonical tdFormatLocation seam
  // (home coords → "My location", raw pair → 2 decimals). Seam absent
  // (standalone) → the raw value, which is what this module always did.
  function _pwPlaceLabel(draft, fallback) {
    var fb = fallback || 'Current Location';
    var candidates = draft ? [draft.originName, draft.cityInput, draft.origin] : [];
    for (var i = 0; i < candidates.length; i++) {
      var raw = candidates[i] == null ? '' : String(candidates[i]).trim();
      if (!raw) continue;
      if (typeof window !== 'undefined' && typeof window.tdFormatLocation === 'function') {
        try {
          var out = window.tdFormatLocation(raw);
          if (out) return String(out);
        } catch (_) { /* keep the raw value */ }
      }
      return raw;
    }
    return fb;
  }

  function _fetchPitchData(dayIndex) {
    var fetched = _fetchPitchWeather();
    var draft = fetched.draft;
    var wx = fetched.weather;
    var current = _pitchConditionsFromCurrent(wx && wx.current);
    var locName = _pwPlaceLabel(draft);

    // Single source of truth: atActiveTripOverdue() derives from the
    // planned window (startDate + durationDays) + 60-min grace in
    // ActiveTripView.mjs — never hand-roll the window math here.
    var isOverdue = false;
    try {
      if (typeof window !== 'undefined' && window.atActiveTripOverdue) {
        isOverdue = window.atActiveTripOverdue();
      }
    } catch (_) {}

    if (!current || isOverdue) {
      return {
        draft: draft,
        windDeg: null,
        windSpeed: null,
        windDirName: '—',
        gust: null,
        temp: null,
        rain: null,
        moonIllum: null,
        locName: locName,
        hasWeather: false,
        weather: wx,
        outOfRange: !!isOverdue
      };
    }

    var result = {
      draft: draft,
      windDeg: current.windDeg,
      windSpeed: current.windSpeed,
      windDirName: _windDirName(current.windDeg),
      gust: current.gust,
      temp: current.temp,
      rain: current.rain,
      moonIllum: null,
      locName: locName,
      hasWeather: true,
      weather: wx
    };

    // Moon data — celestial-plugin gated (user request).
    if (isPluginEnabled('celestial') && typeof window !== 'undefined' && window.atComputeLunarPhase) {
      try {
        var moon = window.atComputeLunarPhase(draft);
        if (moon) result.moonIllum = moon.illumination;
      } catch (_) {}
    }

    // Day scrubber parity: use only forecast days that contain real pitch
    // conditions AND fall inside the trip window (1-day trip → one day).
    // If the selected day is unavailable, retain current data.
    var days = _fetchPitchDays(wx, draft);
    var day = days[dayIndex];
    if (day) {
      result.windSpeed = day.windSpeed;
      result.windDeg = day.windDeg;
      result.windDirName = _windDirName(day.windDeg);
      result.gust = day.gust;
      result.temp = day.temp;
      result.rain = day.rain;
      if (day.moonIllum != null) result.moonIllum = day.moonIllum;
    }

    return result;
  }

  // ── Day scrubber + mini campsite visual (mockup parity) ─────────
  // Tabstrip-style day selector with score-colored dot indicator.
  function _dayWeekdayLabel(draft, dayIndex) {
    if (!draft || !draft.startDate) return '';
    try {
      var start = new Date(draft.startDate);
      if (isNaN(start.getTime())) return '';
      var d = new Date(start.getTime() + dayIndex * 86400000);
      var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return days[d.getDay()];
    } catch (_) { return ''; }
  }

  function _renderDayScrubber(days, activeIdx, draft) {
    var html = '<div class="wt-mn-tabs" role="tablist" aria-label="' + _esc(_t('widget.pitch.daysAria', 'Trekking Day')) + '">';
    for (var i = 0; i < days.length; i++) {
      var dd = days[i] || {};
      var wd = _dayWeekdayLabel(draft, i);
      // No day dot (user request: "remove the dots"): the tab is a day SELECTOR
      // — its label is the day — and the score's own colour is already on screen
      // twice (the ring and the badge), so a 6px dot was a third, unlabelled copy
      // of it. The day's score still exists, LABELLED: the tab carries it as a
      // tooltip (and as data-wt-score, the same number that colours the ring),
      // which is information the dot only implied with a colour.
      var dayScore = Math.round(Number(dd.score) || 0);
      var dayTip = _t('widget.pitch.dayScoreTip', 'Pitch score {n}/100', { n: dayScore });
      html += '<button type="button" class="wt-mn-tab' + (i === activeIdx ? ' active' : '') + '" data-wt-day="' + (i + 1) + '" data-wt-score="' + dayScore + '" title="' + _esc(dayTip) + '" role="tab" aria-selected="' + (i === activeIdx ? 'true' : 'false') + '">' +
        'D' + (i + 1) + (wd ? ' &middot; ' + _esc(wd) : '') +
      '</button>';
    }
    return html + '</div>';
  }

  function _renderMiniCampsite(d) {
    var optimal = Math.round(((d.windDeg + 180) % 360 + 360) % 360);
    var optName = _windDirName(optimal);
    var tipVars = { dir: d.windDirName || '—', opt: optName, deg: optimal };
    var tip = d.windSpeed > 25
      ? _t('widget.pitch.tip.highWind', '⚠️ High wind! Aero-aligned door at {opt} ({deg}°) — storm-guy the windward side.', tipVars)
      : _t('widget.pitch.tip.tail', 'Tail pegged into {dir} wind. Door sheltered facing {opt} ({deg}°).', tipVars);
    return '' +
      '<div class="pw-mini-box">' +
        '<div class="pw-mini-svg">' +
          '<svg width="44" height="44" viewBox="0 0 60 60" role="img" aria-label="' + _esc(_t('widget.pitch.previewAria', 'Campsite preview with tent orientation')) + '">' +
            '<defs><marker id="pw-m-wind" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,1 L5,3 L0,5" fill="#f87171"/></marker></defs>' +
            '<circle cx="16" cy="18" r="8" fill="rgba(16,185,129,0.25)" stroke="#10b981" stroke-width="1"/>' +
            '<text x="16" y="21" font-size="10" text-anchor="middle">🌲</text>' +
            '<g id="pwMiniTent" transform="translate(30,34) rotate(' + optimal + ')">' +
              '<polygon points="0,-12 -8,8 8,8" fill="rgba(6,182,212,0.35)" stroke="#06b6d4" stroke-width="1.5"/>' +
              '<line x1="0" y1="-12" x2="0" y2="8" stroke="#22d3ee" stroke-width="1"/>' +
            '</g>' +
            '<path d="M5,8 Q20,14 35,8" fill="none" stroke="#f87171" stroke-width="1.5" marker-end="url(#pw-m-wind)"/>' +
          '</svg>' +
        '</div>' +
        '<div class="pw-mini-desc">' +
          '<div class="pw-mini-title"><span>⛺ ' + _esc(_t('widget.pitch.aeroTitle', 'Pitch Aerodynamics')) + '</span></div>' +
          '<div class="pw-mini-text">' + _esc(tip) + '</div>' +
        '</div>' +
      '</div>';
  }

  function _computePitchScore(d) {
    var score = 100;
    if (d.windSpeed > 25) score -= Math.min(30, (d.windSpeed - 25) * 2);
    else if (d.windSpeed > 15) score -= 8;
    if (d.rain > 50) score -= 20;
    else if (d.rain > 30) score -= 10;
    else if (d.rain > 15) score -= 4;
    if (d.moonIllum != null && d.moonIllum > 85) score -= 12;
    else if (d.moonIllum != null && d.moonIllum > 65) score -= 5;
    if (d.temp < 0) score -= 15;
    else if (d.temp < 5) score -= 8;
    // Hot-night penalty (sleep quality): a warm night in a tent is never a
    // perfect pitch — >28°C already costs comfort, >36°C is oppressive.
    if (d.temp > 36) score -= 22;
    else if (d.temp > 32) score -= 14;
    else if (d.temp > 28) score -= 7;
    return Math.max(15, Math.min(100, Math.round(score)));
  }

  function _scoreAria(score) {
    return _t('widget.pitch.scoreAria', 'Pitch quality score {n} of 100', { n: score });
  }

  function _renderScoreRing(score, demoReason) {
    var color = _scoreColor(score);
    var aria = _scoreAria(score);
    if (typeof window !== 'undefined' && window.HeroRing && typeof window.HeroRing.html === 'function') {
      return '<div class="pw-score-ring">' + window.HeroRing.html({
        idPrefix: 'pw-score',
        value: 0,
        total: null,
        ariaLabel: aria,
        title: aria
      }) + '</div>';
    }
    var label = demoReason ? _t('widget.pitch.preview', 'Preview') : _scoreLabel(score);
    var circum = 2 * Math.PI * 24;
    var offset = circum * (1 - score / 100);
    return '<div class="pw-score-ring">' +
      '<svg viewBox="0 0 72 72" role="img" aria-label="' + _esc(aria) + '">' +
        '<circle class="pw-ring-bg" cx="36" cy="36" r="24"/>' +
        '<circle class="pw-ring-fg" cx="36" cy="36" r="24" stroke="' + color + '" ' +
          'stroke-dasharray="' + circum + '" stroke-dashoffset="' + offset + '" ' +
          'style="filter:drop-shadow(0 0 6px ' + color + '80);"/>' +
      '</svg>' +
      '<div class="pw-score-center">' +
        '<div class="pw-score-num" style="color:' + color + ';">' + score + '</div>' +
        '<div class="pw-score-label" style="color:' + color + ';">' + label + '</div>' +
      '</div>' +
    '</div>';
  }

  function _renderWindBadge(windSpeed, windDeg, windDirName) {
    var _WG = (typeof window !== 'undefined' && window.WeatherGrades) || {};
    var windColor = _WG.windColor ? _WG.windColor(windSpeed)
      : (windSpeed > 25 ? '#ef4444' : windSpeed > 15 ? '#f59e0b' : '#10b981');
    var windIntensity = windSpeed > 25
      ? _t('widget.pitch.windHigh', 'High')
      : windSpeed > 15 ? _t('widget.pitch.windModerate', 'Moderate') : _t('widget.pitch.windLight', 'Light');

    return '' +
      '<div class="pw-wind-row">' +
        '<span class="pw-wind-badge" style="background:' + windColor + '20;border:1px solid ' + windColor + '40;color:' + windColor + ';">' +
          _esc(windIntensity) +
        '</span>' +
        '<span class="pw-wind-val">' + (windSpeed != null ? Math.round(windSpeed) : '--') + '</span>' +
        '<span class="pw-wind-unit">km/h</span>' +
        '<span class="pw-wind-dir">' + _esc(windDirName) + ' ' + (windDeg != null ? Math.round(windDeg) + '°' : '') + '</span>' +
      '</div>';
  }

  function _renderCondChips(d) {
    var _WG = (typeof window !== 'undefined' && window.WeatherGrades) || {};
    var windColor = _WG.windColor ? _WG.windColor(d.windSpeed)
      : (d.windSpeed > 25 ? '#ef4444' : d.windSpeed > 15 ? '#f59e0b' : '#10b981');
    var tempColor = _WG.tempColor ? _WG.tempColor(d.temp)
      : ((window.GearKit && window.GearKit.tempColorForDisplay)
        ? window.GearKit.tempColorForDisplay(d.temp)
        : (d.temp < 0 ? '#7dd3fc' : d.temp < 10 ? '#60a5fa' : d.temp > 30 ? '#f87171' : '#2dd4bf'));
    var rainColor = _WG.rainColor ? _WG.rainColor(d.rain)
      : (d.rain > 50 ? '#ef4444' : d.rain > 30 ? '#f59e0b' : '#10b981');

    return '' +
      '<div class="pw-cond-row">' +
        '<span class="pw-cond-chip"><span style="color:' + windColor + ';">💨</span> ' + Math.round(d.windSpeed) + ' km/h</span>' +
        '<span class="pw-cond-chip"><span style="color:' + tempColor + ';">' + ((window.UL_ICONS || {}).svgThermometer || '') + '</span> ' + Math.round(d.temp) + '°C</span>' +
        '<span class="pw-cond-chip"><span style="color:' + rainColor + ';">' + ((window.UL_ICONS || {}).svgCloudRain || '') + '</span> ' + Math.round(d.rain) + '%</span>' +
      '</div>';
  }

  function _renderTopTip(d) {
    var tip = {};
    if (d.windSpeed > 25) {
      tip = { icon: '🌬️', title: _t('widget.pitch.tip.secure.title', 'Secure camp'), desc: _t('widget.pitch.tip.secure.desc', 'High wind — use all guylines, stake at 45°, pitch low.') };
    } else if (d.windSpeed > 15) {
      tip = { icon: '⛺', title: _t('widget.pitch.tip.face.title', 'Face opening away'), desc: _t('widget.pitch.tip.face.desc', 'Orient tent opening {dir} (downwind).', { dir: _windDirName((d.windDeg + 180) % 360) }) };
    } else if (d.rain > 30) {
      tip = { icon: '💧', title: _t('widget.pitch.tip.rain.title', 'Rain protection'), desc: _t('widget.pitch.tip.rain.desc', 'Avoid low ground. Keep rainfly deployed and sealed.') };
    } else if (d.moonIllum != null && d.moonIllum > 80) {
      tip = { icon: '🌕', title: _t('widget.pitch.tip.moon.title', 'Bright moon'), desc: _t('widget.pitch.tip.moon.desc', 'Pack eye mask for sleep. Great for night visibility.') };
    } else {
      tip = { icon: '✨', title: _t('widget.pitch.tip.clear.title', 'Clear skies'), desc: _t('widget.pitch.tip.clear.desc', 'Excellent stargazing — pitch with unobstructed sky view.') };
    }

    return '' +
      '<div class="pw-tip">' +
        '<span class="pw-tip-ico" aria-hidden="true">' + tip.icon + '</span>' +
        '<div class="pw-tip-body">' +
          '<div class="pw-tip-title">' + _esc(tip.title) + '</div>' +
          '<div class="pw-tip-desc">' + _esc(tip.desc) + '</div>' +
        '</div>' +
      '</div>';
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  function _t(key, fallback, vars) {
    var s = fallback || key;
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var g = window.globalT(key);
        if (g) s = g;
      } else if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
        s = window.i18nDict[key][detectLocale()] || window.i18nDict[key].en || fallback || key;
      }
    } catch (_) {}
    if (vars) {
      for (var vk in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, vk)) {
          s = s.split('{' + vk + '}').join(String(vars[vk]));
        }
      }
    }
    return s;
  }

  // Per-day lunar phase (celestial-gated) — mirrors the full panel's
  // day-0 + offset so each scrubber day carries ITS night's moon, keeping
  // the day-chip score and the ring consistent. Returns null without a
  // usable start date or when the lunar seam isn't loaded.
  function _moonAt(draft, dayOffset) {
    if (!draft || !draft.startDate || typeof window === 'undefined' || typeof window.atComputeLunarPhase !== 'function') return null;
    try {
      var start = new Date(draft.startDate);
      if (isNaN(start.getTime())) return null;
      var d = new Date(start.getTime() + dayOffset * 86400000);
      var iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      var moon = window.atComputeLunarPhase({ startDate: iso + 'T12:00' });
      return moon || null;
    } catch (_) { return null; }
  }

  // ── Demo / API-key strategy (mirrors InsightsWidget / ScoreWidget) ──
  // The pitch guide is only trustworthy with live weather. When the weather
  // provider key is missing, the card badge reads "Demo data" and doubles
  // as the API-key setup CTA; without any live data it reads "Limited
  // data". Pitch shares Weather's OpenWeather key (GlobalCore PLUGIN_KEYS).
  function _demoReason(wData) {
    // Delegate isDemo detection to WeatherDemoState (single source of truth).
    try {
      if (typeof window !== 'undefined' && window.WeatherDemoState &&
          typeof window.WeatherDemoState.isWeatherDemo === 'function' &&
          window.WeatherDemoState.isWeatherDemo()) {
        return 'api-key';
      }
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        if (st && st.available === false) return 'api-key';
      }
    } catch (_) {}
    if (!wData || !wData.current) return 'unavailable';
    return null;
  }

  function _openApiKeys() {
    // User request: "Add API key" lands the user directly on the relevant
    // API-key configuration right panel (Preferences → API Keys → provider
    // form). The shared DemoDataDialog module owns that deep-link; fall back
    // to the legacy modal path when the module isn't loaded.
    if (typeof window !== 'undefined' && window.DemoDataDialog &&
        typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      window.DemoDataDialog.openApiKeyConfig('openweather');
      return;
    }
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('apikeys');
        return;
      }
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
      }
    } catch (_) {}
  }

  // Shared demo dialog — the "Demo data" badge opens the SAME visual
  // explainer + API-key deep link as every other demo badge (universality
  // request). Uses the generic widget.demoData.* copy.
  function _openDemoDialog() {
    if (typeof window === 'undefined') return;
    if (typeof window.DemoDataDialog === 'object' && typeof window.DemoDataDialog.open === 'function') {
      window.DemoDataDialog.open({
        providerKey: 'openweather',
        icon: '🏕️',
        accent: '#f59e0b',
        accent2: '#d97706',
        accentSoft: 'rgba(245,158,11,0.16)',
        accentBorder: 'rgba(245,158,11,0.4)',
        titleKey: 'widget.demoData.dialog.title',
        titleFallback: 'Demo data',
        bodyKey: 'widget.demoData.dialog.body',
        bodyFallback: 'This is a preview, not live data, because an API key isn\u2019t connected yet. Add your free key to unlock real conditions at your destination.'
      });
      return;
    }
    _openApiKeys();
  }

  // ─── Card actions: ONE delegated owner per SLOT ─────────────────
  // Every render path rewrites the card markup, which destroys listeners
  // attached to the nodes inside it: a re-render left the Camp Checklist
  // button VISIBLE, focusable and completely inert ("this is not working";
  // measured in the served app — a real click after a markup rewrite
  // appended nothing). The SLOT element is the node the shell owns and never
  // rebuilds, so a listener on it cannot be orphaned: whatever markup
  // currently sits in the card answers the click. Same contract as the full
  // drawer's _bindFullGuideCta. `slotEl._pwProps` carries the latest props so
  // a re-mount cannot leave a stale closure behind, and the bind flag keeps
  // re-mounts from stacking handlers.
  function _openPitchDrawer() {
    if (typeof window === 'undefined') return;
    if (typeof window.openWidgetSubPanel === 'function') {
      window.openWidgetSubPanel('pitch', {
        title: _t('widget.title.pitchGuide', 'Pitch Guide'),
        icon: '🏕️',
        mount: window.mountPitchSubPanel,
        unmount: window.unmountPitchSubPanel
      });
    } else if (typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('pitch');
    }
  }

  function _openPitchFullGuide() {
    if (typeof window === 'undefined') return;
    if (typeof window.globalShowPanel === 'function') {
      window.globalShowPanel('pitch-guide');
    } else {
      _openPitchDrawer();
    }
  }

  function _bindPitchCardActions(slotEl, props, opts) {
    if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
    slotEl._pwProps = props || {};
    slotEl._pwCardClick = !(opts && opts.cardClick === false);
    // The card-level affordance advertises itself, and the flag above is the
    // only thing that decides it — so the cursor follows every mount, not
    // just the one that first bound the listener.
    try {
      var pwCardEl = slotEl.querySelector('.widget');
      if (pwCardEl) pwCardEl.style.cursor = slotEl._pwCardClick ? 'pointer' : '';
    } catch (_) { /* non-fatal */ }
    if (slotEl._pwClickBound) return;
    slotEl._pwClickBound = true;
    slotEl.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      if (!t || typeof t.closest !== 'function') return;
      var stop = function () {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      };
      if (t.closest('#pwBtnCampChecklist')) { stop(); _openCampChecklist(); return; }
      if (t.closest('#pwBtnFullGuide')) { stop(); _openPitchFullGuide(); return; }
      var dayBtn = t.closest('[data-wt-day]');
      if (dayBtn) {
        stop();
        _pwActiveDay = (parseInt(dayBtn.getAttribute('data-wt-day'), 10) || 1) - 1;
        mountPitchWidget(slotEl, slotEl._pwProps);
        // The re-render replaced the buttons, so the day to keep in view is
        // the freshly rendered one (the clicked node is detached by now).
        var current = slotEl.querySelector('[data-wt-day="' + (_pwActiveDay + 1) + '"]');
        if (current && typeof current.scrollIntoView === 'function') {
          current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        return;
      }
      // The Demo badge is an action only when it carries role="button" (the
      // API-key CTA); the plain badge stays inert.
      if (t.closest('[data-bind="pw-demo-cta"][role="button"]')) { stop(); _openDemoDialog(); return; }
      // Card-level affordance: a click anywhere in THIS card opens the guide
      // drawer. The owner is the slot, which can outlive the widget it holds,
      // so the click has to prove it landed in the pitch card.
      if (!slotEl._pwCardClick) return;
      if (!t.closest('.pitch-widget')) return;
      if (t.closest('button, input, a, select, textarea, [data-bind="pw-demo-cta"]')) return;
      _openPitchDrawer();
    });
    // ONE document-level fallback owner for the two card actions. The slot
    // above is the primary owner and it STOPS propagation when it handles a
    // press, so this only ever fires for a card whose slot owner is gone: a
    // render path that copies the card markup into a NEW node without
    // re-mounting leaves the buttons on screen with no listener anywhere in
    // between — visually identical to a dead button (user report, third time:
    // "I click there and nothing happens", on an overnight trip with the
    // plugin on, where both gates are satisfied). Installed once per document,
    // so a dozen re-renders still have exactly one fallback.
    try {
      var pwDoc = (typeof window !== 'undefined') ? window.document : null;
      if (pwDoc && typeof pwDoc.addEventListener === 'function' && !pwDoc.__pwCardFallbackBound) {
        pwDoc.__pwCardFallbackBound = true;
        pwDoc.addEventListener('click', function (ev) {
          var t = ev && ev.target;
          if (!t || typeof t.closest !== 'function') return;
          if (t.closest('#pwBtnCampChecklist')) { _openCampChecklist(); return; }
          if (t.closest('#pwBtnFullGuide')) _openPitchFullGuide();
        });
      }
    } catch (_) { /* pre-DOM host — the slot owner still covers the mounted card */ }

    // The Demo badge is a <span role="button">, so it needs the keyboard
    // activation a real <button> gets for free.
    slotEl.addEventListener('keydown', function (ev) {
      if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      var t = ev.target;
      if (!t || typeof t.closest !== 'function') return;
      if (!t.closest('[data-bind="pw-demo-cta"][role="button"]')) return;
      if (ev.preventDefault) ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      _openDemoDialog();
    });
  }

  function mountPitchWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    // Pitch Guide is overnight-only: refuse to render on day trips.
    var pwDraft = (typeof window !== 'undefined' && window.atReadTripDraft) ? window.atReadTripDraft() : null;
    if (pwDraft && !_pwIsOvernightTrip(pwDraft)) {
      slotEl.innerHTML = '';
      return;
    }

    var data = props.pitchData || _fetchPitchData(_pwActiveDay);
    var hasLiveData = data.hasWeather === true;
    var score = hasLiveData ? _computePitchScore(data) : null;
    var scoreColor = hasLiveData ? _scoreColor(score) : '#fbbf24';
    var scoreLabel = hasLiveData ? _scoreLabel(score) : _t('widget.pitch.demo.label', 'Demo data');

    var demoReason = data.hasWeather === false ? _demoReason(data.weather) : null;
    var badgeTxt = scoreLabel;
    var badgeBg = scoreColor + '20';
    var badgeColor = scoreColor;
    var badgeBorder = scoreColor + '40';
    var badgeCtaAttrs = '';
    if (demoReason) {
      badgeTxt = _t('widget.pitch.demo.label', 'Demo data');
      badgeBg = 'rgba(245,158,11,0.15)';
      badgeColor = '#fbbf24';
      badgeBorder = 'rgba(245,158,11,0.45)';
      if (demoReason === 'api-key') {
        badgeCtaAttrs = ' role="button" tabindex="0" aria-label="' + _esc(_t('widget.pitch.demo.ctaAria', 'Demo data — add API key')) + '"';
      }
    }

    var metaHtml = '<span class="w-meta" data-bind="pw-demo-cta" style="background:' + badgeBg + ';border:1px solid ' + badgeBorder + ';color:' + badgeColor + ';font-weight:700;' + (demoReason === 'api-key' ? 'cursor:pointer;' : '') + '"' + badgeCtaAttrs + '>' + badgeTxt + '</span>';
    // No `collapsible` chevron (user request): the WAM ⋯ menu already owns
    // the Collapse/Expand toggle, so a second collapse button in the header
    // was duplicated chrome.
    var headerHtml = window.BaseWidget.header('🏕️', 'Pitch Guide', null, {
      titleId: 'pitch-widget-title',
      metaHtml: metaHtml,
      i18nKey: 'widget.title.pitchGuide'
    });

    if (!hasLiveData) {
      var isOverdue = data.outOfRange === true;
      var emptyTitle = isOverdue ? _t('widget.pitch.stale.title', 'Pitch unavailable — trip window has passed') : _t('widget.pitch.noData.title', 'Live pitch conditions unavailable');
      var emptyBody = isOverdue ? _t('widget.pitch.stale.body', 'Forecast data is from the original trip window.') : _t('widget.pitch.noData.body', 'Connect live weather data to evaluate wind, rain, and temperature at camp.');
      slotEl.innerHTML = '<style>' + PITCH_CSS + '</style>' +
        window.BaseWidget.container(
          headerHtml + '<div class="pw-empty" role="status" aria-live="polite">' +
            '<div class="pw-empty-text">' + _esc(emptyTitle) + '</div>' +
            '<div class="pw-empty-text">' + _esc(emptyBody) + '</div>' +
          '</div>',
          'pitch-widget',
          { labelledBy: 'pitch-widget-title' }
        );
      // The API-key badge CTA rides the slot's ONE delegated owner (see
      // _bindPitchCardActions) so a re-render cannot orphan it. The card
      // itself stays inert in the no-data state (nothing to open).
      _bindPitchCardActions(slotEl, props, { cardClick: false });
      if (typeof window.BaseWidget !== 'undefined' && typeof window.BaseWidget.wireCollapse === 'function') {
        window.BaseWidget.wireCollapse(slotEl, { storageKey: 'td_pitch_widget_collapsed' });
      }
      return;
    }

    var miniPreviewHtml = '<div class="widget-mini-preview" style="gap:10px;">' +
      '<span style="font-size:20px;" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCamp || '') + '</span>' +
      '<span data-bind="pw-mini-score" style="font-family:Sora,sans-serif;font-weight:850;font-size:18px;color:' + scoreColor + ';">' + score + '</span>' +
      '<span data-bind="pw-mini-badge" style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:6px;background:' + badgeBg + ';color:' + badgeColor + ';">' + badgeTxt + '</span>' +
      '<span style="margin-left:auto;font-size:12px;color:var(--text-secondary,#94a3b8);">' + _esc(data.windDirName) + '</span>' +
    '</div>';

    var days = _fetchPitchDays(data.weather, data.draft);
    var bodyHtml = '' +
      _renderDayScrubber(days, _pwActiveDay, data.draft) +
      '<div class="pw-hero">' +
        _renderScoreRing(score, demoReason) +
        '<div class="pw-info">' +
          _renderWindBadge(data.windSpeed, data.windDeg, data.windDirName) +
          _renderCondChips(data) +
        '</div>' +
      '</div>' +
      _renderMiniCampsite(data) +
      '<div class="pw-actions">' +
        '<button type="button" class="pw-btn" id="pwBtnCampChecklist">🏕️ ' + _esc(_t('widget.pitch.campChecklist', 'Camp Checklist')) + '</button>' +
        '<button type="button" class="pw-btn pw-btn-full" id="pwBtnFullGuide"><span aria-hidden="true">' + ((window.UL_ICONS || {}).svgCamp || '') + '</span> ' + _esc(_t('widget.pitch.fullGuide', 'Full Guide')) + '</button>' +
      '</div>';

    slotEl.innerHTML = '<style>' + PITCH_CSS + '</style>' +
      window.BaseWidget.container(
        headerHtml + miniPreviewHtml + bodyHtml,
        'pitch-widget',
        { labelledBy: 'pitch-widget-title' }
      );

    if (typeof window.BaseWidget !== 'undefined' && typeof window.BaseWidget.wireCollapse === 'function') {
      window.BaseWidget.wireCollapse(slotEl, { storageKey: 'td_pitch_widget_collapsed' });
    }

    var ringEl = slotEl.querySelector('#pw-score');
    if (ringEl && typeof window !== 'undefined' && window.HeroRing && typeof window.HeroRing.sync === 'function') {
      window.HeroRing.sync(ringEl, score, {
        total: null,
        color: scoreColor,
        ariaLabel: _scoreAria(score),
        title: _scoreAria(score)
      });
    }

    // Card actions (drawer, day scrubber, Full Guide, Camp Checklist and the
    // API-key badge) are owned by the SLOT — see _bindPitchCardActions.
    _bindPitchCardActions(slotEl, props);
  }

  function unmountPitchWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window._computePitchScore = _computePitchScore;
    window.mountPitchWidget = mountPitchWidget;
    window.unmountPitchWidget = unmountPitchWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Pitch', {
        mount: mountPitchWidget,
        unmount: unmountPitchWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountPitchWidget, unmountPitchWidget };
