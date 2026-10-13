(function () {
  'use strict';

  function _render() {
    return '<div class="widget-calendar" data-panel-name="CalendarPanel">' +
      '  <div class="w-title">Calendar</div>' +
      '  <div class="w-body">Upcoming trips...</div>' +
      '</div>';
  }

  if (typeof window !== 'undefined') {
    window.CalendarWidget = {
      render: _render
    };
  }
})();
