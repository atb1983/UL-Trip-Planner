(function () {
  'use strict';

  function _render(props) {
    props = props || {};
    return '<div class="fullwidget-calendar" data-panel-name="CalendarPanel">' +
      '  <div class="fw-title">Calendar</div>' +
      '  <div class="fw-body">Full calendar view...</div>' +
      '</div>';
  }

  if (typeof window !== 'undefined') {
    window.CalendarFullWidget = {
      render: _render
    };
  }
})();
