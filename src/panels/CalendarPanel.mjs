(function () {
  'use strict';

  var S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (k, f) { return f || k; } };
  var _allTrips = [];
  var _currentMonth = new Date();
  var _view = 'month'; // 'month'|'agenda'
  var _search = '';

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _loadTrips() {
    try {
      if (typeof window === 'undefined') return [];
      var trips = [];
      if (window.localStorage) {
        var raw = window.localStorage.getItem('td_trips');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) trips = parsed;
        }
        raw = window.localStorage.getItem('td_past_trips');
        if (raw) {
          var parsed2 = JSON.parse(raw);
          if (Array.isArray(parsed2)) trips = trips.concat(parsed2);
        }
        raw = window.localStorage.getItem('td_active_trip');
        if (raw) {
          try {
            var at = JSON.parse(raw);
            trips.push(at);
          } catch (_) {}
        }
      }
      return trips;
    } catch (_) {
      return [];
    }
  }

  function _buildHero() {
    return '<div class="panel-hero-tinted panel-hero-tint--indigo cp-hero" style="background: linear-gradient(135deg, rgba(99,102,241,0.25) 0%, rgba(59,130,246,0.10) 100%);">' +
      '<div class="cp-hero-top" style="display:flex;align-items:flex-start;gap:16px;padding:20px 20px 10px 20px;">' +
        '<div class="cp-hero-ico" aria-hidden="true">📅</div>' +
        '<div class="cp-hero-body" style="flex:1;">' +
          '<div class="cp-hero-title" style="font-size:20px;font-weight:800;">' + S.t('panel.calendar.title', 'Calendar') + '</div>' +
          '<div class="cp-hero-sub" style="color:var(--text-secondary,#94a3b8);margin-top:4px;">' + S.t('panel.calendar.desc', 'Past, current, and future trips') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="cp-hero-bar" style="display:flex;justify-content:space-between;align-items:center;padding:10px 20px 20px 20px;gap:12px;flex-wrap:wrap;">' +
        '<div class="cp-actions" style="display:flex;gap:8px;flex-wrap:wrap;">' +
          '<button type="button" class="cp-add" data-cp-add>' + S.t('panel.calendar.addTrip', 'Add Trip') + '</button>' +
          '<button type="button" class="cp-menu" data-cp-menu aria-label="More options">⋯</button>' +
        '</div>' +
        '<div class="cp-bar" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">' +
          '<input type="search" class="cp-search" data-cp-search placeholder="' + S.t('panel.calendar.searchPlaceholder', 'Search trips...') + '" />' +
          '<button type="button" class="cp-toggle" data-cp-toggle>' + S.t('panel.calendar.toggleView', 'Toggle view (Month/Agenda)') + '</button>' +
          '<button type="button" class="cp-today" data-cp-today>' + S.t('panel.calendar.goToToday', 'Go to today') + '</button>' +
          '<button type="button" class="cp-export" data-cp-export>' + S.t('panel.calendar.exportUpcoming', 'Export upcoming trips as .ics') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function _buildBody() {
    return '<div class="cp-body" data-cp-body style="padding:16px;">' +
      '<div class="cp-view" data-cp-view="' + _view + '">' +
        '<div class="cp-month">Calendar view (stub - trips loaded: ' + _allTrips.length + ')</div>' +
      '</div>' +
    '</div>';
  }

  function _mount(slot, props) {
    if (!slot) return;
    _allTrips = _loadTrips();
    slot.innerHTML = '<div class="cp-panel">' +
      _buildHero() +
      _buildBody() +
    '</div>';
  }

  function _refresh(slot, props) {
    if (!slot) return;
  }

  function _unmount(slot) {
    if (!slot) return;
    slot.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.CalendarPanel = {
      mount: _mount,
      refresh: _refresh,
      unmount: _unmount
    };
  }
})();
