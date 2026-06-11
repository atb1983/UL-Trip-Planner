/**
 * Unit tests for MissionWindowService.
 * Verifies start time anchoring and duration calculations for NOW vs Future scenarios.
 */
function runMissionWindowTests() {
  const tester = new SimpleTester();

  tester.group("MissionWindowService - Start Times", () => {
    const nowTs = Math.floor(Date.now() / 1000);
    
    // Scenario 1: NOW
    const startNow = MissionWindowService.getStartTime(0);
    tester.assert(Math.abs(startNow - nowTs) < 5, "Start NOW should be current timestamp (with small buffer)");

    // Scenario 2: TOMORROW (00:00)
    const startTomorrow = MissionWindowService.getStartTime(1);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);
    tester.assert(startTomorrow === Math.floor(tomorrow.getTime() / 1000), "Start TOMORROW should be exactly 00:00");

    // Scenario 3: DAY AFTER (00:00)
    const startDayAfter = MissionWindowService.getStartTime(2);
    const dayAfter = new Date();
    dayAfter.setDate(dayAfter.getDate() + 2);
    dayAfter.setHours(0, 0, 0, 0);
    tester.assert(startDayAfter === Math.floor(dayAfter.getTime() / 1000), "Start DAY AFTER should be exactly 00:00");
  });

  tester.group("MissionWindowService - Future Durations (idx > 0)", () => {
    // Future starts use fixed blocks (24h/48h)
    tester.assert(MissionWindowService.getDurationHours(1, 'quick') === 4, "Future QUICK should be 4h");
    tester.assert(MissionWindowService.getDurationHours(1, 'day') === 24, "Future FULL DAY should be 24h");
    tester.assert(MissionWindowService.getDurationHours(2, 'overnight') === 48, "Future OVERNIGHT should be 48h");
  });

  tester.group("MissionWindowService - Relative Durations (idx = 0)", () => {
    // NOW starts are relative to current clock
    tester.assert(MissionWindowService.getDurationHours(0, 'quick') === 4, "NOW QUICK should always be 4h");
    
    const now = new Date();
    const durDay = MissionWindowService.getDurationHours(0, 'day');
    // If it's early in the day, duration will be large. If late, it will be small.
    tester.assert(durDay >= 1 && durDay <= 24, "NOW DAY duration should correctly span until midnight");
    
    const durOvernight = MissionWindowService.getDurationHours(0, 'overnight');
    // Overnight from now includes the rest of today plus all of tomorrow
    tester.assert(durOvernight > 24 && durOvernight <= 48, "NOW OVERNIGHT duration should be between 24 and 48 hours");
  });

  tester.group("MissionWindowService - Centralized Object", () => {
    const win = MissionWindowService.create(1, 'overnight');
    
    tester.assert(win.type === 'overnight', "Window type matches");
    tester.assert(win.startIdx === 1, "Window startIdx matches");
    tester.assert(win.label === "TOMORROW", "Window label matches");
    tester.assert(win.durationLabel === "OVERNIGHT", "Window durationLabel matches");

    const winToday = MissionWindowService.create(0, 'day');
    tester.assert(winToday.durationLabel === "REST OF DAY", "Today 'day' label is REST OF DAY");
    tester.assert(winToday.label === "TODAY", "Today start label is TODAY");

    tester.assert(win.durationHours === 48, "Window durationHours uses future rule (48h)");
    tester.assert(typeof win.start === 'number', "Start is unix timestamp");
    tester.assert(win.end === win.start + (48 * 3600), "End calculation is mathematically correct");

    tester.assert(MissionWindowService.create(2, 'day').label === "DAY AFTER", "Index 2 label matches");
  });

  tester.group("MissionWindowService - Custom Start/Duration", () => {
    const customStart = Math.floor(Date.now() / 1000) + (3 * 3600); // 3 hours from now
    const customDuration = 6; // 6 hours

    const customWin = MissionWindowService.create(0, 'day', customStart, customDuration); // Pass 0, 'day' as fallback, but custom values should take precedence

    tester.assert(customWin.start === customStart, "Custom window start time should match customStartTs");
    tester.assert(customWin.durationHours === customDuration, "Custom window duration should match customDurationHours");
    tester.assert(customWin.label.includes(new Date(customStart * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })), "Custom window label should reflect custom start time");
    tester.assert(customWin.durationLabel === "6H WINDOW", "Custom window duration label should reflect custom duration");
    tester.assert(customWin.end === customStart + (customDuration * 3600), "Custom window end calculation is correct");
  });

  tester.report();
}