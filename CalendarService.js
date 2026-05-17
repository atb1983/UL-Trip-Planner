/**
 * CalendarService: Encapsulates all Google Calendar interactions.
 */
const CalendarService = {
  /**
   * Returns a list of the user's available calendars.
   * @returns {Array<Object>} List of calendar metadata.
   */
  getUserCalendars() {
    const calendars = CalendarApp.getAllCalendars();
    const defaultCalId = CalendarApp.getDefaultCalendar().getId();
    
    return calendars.map(cal => ({
      id: cal.getId(),
      name: cal.getName(),
      isDefault: cal.getId() === defaultCalId
    })).sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
  },

  /**
   * Persists the selected calendar ID to User Properties.
   * @param {string} id - The Google Calendar ID.
   */
  setSelectedCalendarId(id) {
    if (!id) throw new Error("Calendar ID is required.");
    const cal = CalendarApp.getCalendarById(id);
    if (!cal) throw new Error("Selected calendar is no longer accessible.");
    
    PropertiesService.getUserProperties().setProperty('SELECTED_CALENDAR_ID', id);
    return true;
  },

  /**
   * Retrieves the selected calendar ID, falling back to the default calendar.
   */
  getSelectedCalendarId() {
    return PropertiesService.getUserProperties().getProperty('SELECTED_CALENDAR_ID') || 
           CalendarApp.getDefaultCalendar().getId();
  },

  /**
   * Adds an all-day event to the currently selected Google Calendar.
   */
  addEvent(name, dateString, description = "") {
    // Check for Simulation Mode to prevent real calendar clutter
    const props = PropertiesService.getUserProperties();
    const saved = props.getProperty('LAST_MISSION_PARAMS');
    if (saved) {
      try {
        const params = JSON.parse(saved);
        if (params.weatherMode === 'mock') {
          console.log(`> [CALENDAR] Simulation Mode: Mocking event creation for "${name}"`);
          return { 
            success: true, 
            eventId: "SIM_" + Math.random().toString(36).substring(7), 
            calendarName: "🧪 Simulation Calendar",
            isMock: true
          };
        }
      } catch (e) {}
    }

    const eventDate = new Date(dateString);
    if (isNaN(eventDate.getTime())) {
      throw new Error("Invalid date string provided for calendar event.");
    }

    const calId = this.getSelectedCalendarId();
    const calendar = CalendarApp.getCalendarById(calId) || CalendarApp.getDefaultCalendar();
    
    const event = calendar.createEvent(name, eventDate, new Date(eventDate.getTime() + 86400000), {
      description: description
    });
    
    return { 
      success: true, 
      eventId: event.getId(), 
      calendarName: calendar.getName() 
    };
  }
};