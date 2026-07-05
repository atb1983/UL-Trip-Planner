/**
 * Config_App.js
 * Centralized client-side configuration for shared constants like activities and temperature ranges.
 */

const UNIFIED_ACTIVITIES = [
  // 'all' is a special case for rules, not a user-selectable activity for planning.
  { value: 'walk', icon: '🚶', label: 'Walk', planningLabel: 'Walk 🚶', tooltip: '<b>LOW INTENSITY</b><br>Baseline metabolism. Calculations use standard 1x hydration and energy multipliers.' },
  { value: 'hike', icon: '🏔️', label: 'Hike', planningLabel: 'Hiking 🏔️', tooltip: '<b>MEDIUM INTENSITY</b><br>Calculations include a 20% boost to energy and hydration needs based on trail dynamics.' },
  { value: 'run', icon: '🏃', label: 'Run', planningLabel: 'Running 🏃', tooltip: '<b>HIGH INTENSITY</b><br>Accelerated depletion (+50% hydration). Triggers chafe alerts and stricter pet safety thresholds.' },
  { value: 'cycle', icon: '🚴', label: 'Cycle', planningLabel: 'Cycling 🚴', tooltip: '<b>HIGH INTENSITY</b><br>Peak hydration needs. Triggers wind stability alerts and increased convective cooling.' }
];

const UNIFIED_ACTIVITIES_WITH_ALL = [
    { value: 'all', label: 'All Activities', icon: '🌐' },
    ...UNIFIED_ACTIVITIES.map(a => ({ value: a.value, label: `${a.icon} ${a.label}`, icon: a.icon }))
];

const UNIFIED_TEMP_RANGES = [
  { val: 'any', label: 'ANY TEMP (default)', i: '🌡️' },
  { val: 'gt18', label: '>18º', i: '🔥' },
  { val: 'range15_18', label: '15–18°C', i: '☀️' },
  { val: 'range12_15', label: '12–15°C', i: '🍃' },
  { val: 'range8_12', label: '8–12°C', i: '🌤️' },
  { val: 'range5_8', label: '5–8°C', i: '🥶' },
  { val: 'range2_5', label: '2–5°C', i: '❄️' },
  { val: 'range0_2', label: '0–2°C', i: '🧊' },
  { val: 'lt0', label: '<0°C', i: '🏔️' }
];

// Returns style object for a given temperature range value
function getTempStyles(val) {
  switch (val) {
    case 'gt18':
      return { bg: 'rgba(230, 126, 34, 0.12)', border: 'rgba(230, 126, 34, 0.4)', text: '#e67e22' };
    case 'range15_18':
      return { bg: 'rgba(241, 196, 15, 0.12)', border: 'rgba(241, 196, 15, 0.4)', text: '#f1c40f' };
    case 'range12_15':
      return { bg: 'rgba(46, 204, 113, 0.15)', border: 'rgba(46, 204, 113, 0.4)', text: '#2ecc71' };
    case 'range8_12':
      return { bg: 'rgba(26, 188, 156, 0.15)', border: 'rgba(26, 188, 156, 0.4)', text: '#1abc9c' };
    case 'range5_8':
      return { bg: 'rgba(52, 152, 219, 0.15)', border: 'rgba(52, 152, 219, 0.4)', text: '#5dade2' };
    case 'range2_5':
      return { bg: 'rgba(139, 92, 246, 0.15)', border: 'rgba(139, 92, 246, 0.4)', text: '#a29bfe' };
    case 'range0_2':
      return { bg: 'rgba(155, 89, 182, 0.15)', border: 'rgba(155, 89, 182, 0.4)', text: '#d284f6' };
    case 'lt0':
      return { bg: 'rgba(76, 29, 149, 0.25)', border: 'rgba(124, 58, 237, 0.5)', text: '#c084fc' };
    default:
      return { bg: 'rgba(255,255,255,0.05)', border: 'rgba(255,255,255,0.2)', text: '#eee' };
  }
}

// Expose to global scope for access in other components and iframes
if (typeof window !== 'undefined') {
  window.UNIFIED_ACTIVITIES = UNIFIED_ACTIVITIES;
  window.UNIFIED_ACTIVITIES_WITH_ALL = UNIFIED_ACTIVITIES_WITH_ALL;
  window.UNIFIED_TEMP_RANGES = UNIFIED_TEMP_RANGES;
  window.getTempStyles = getTempStyles;
}