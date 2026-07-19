const fs = require('fs');
const L = fs.readFileSync('src/views/ActiveTripView.mjs', 'utf8').split('\n');
const R = [];

function rmBlock(startMarker, endMarker, label) {
  let start = L.findIndex(x => x.includes(startMarker));
  if (start === -1) { R.push(label + ': START NOT FOUND'); return; }
  let end = start;
  for (let i = start + 1; i < L.length; i++) {
    if (L[i].includes(endMarker)) { end = i - 1; break; }
  }
  if (end < start) { R.push(label + ': END NOT FOUND'); return; }
  const cnt = end - start + 1;
  L.splice(start, cnt);
  R.push(label + ': ' + cnt + ' lines');
}

function rmFn(fnName) {
  const pat = 'function ' + fnName + '(';
  let start = L.findIndex(x => x.includes(pat));
  if (start === -1) { R.push(fnName + ': NOT FOUND'); return; }
  let depth = 0, inFn = false, end = start;
  for (let i = start; i < L.length; i++) {
    for (const ch of L[i]) {
      if (ch === '{') { depth++; inFn = true; }
      else if (ch === '}') depth--;
    }
    if (inFn && depth === 0) { end = i; break; }
  }
  if (end <= start) { R.push(fnName + ': BLOCK NOT FOUND'); return; }
  const cnt = end - start + 1;
  L.splice(start, cnt);
  R.push(fnName + ': ' + cnt + ' lines');
}

// 1. Remove all tab template constants
rmBlock('var AT_RAIL_TABS_KEY', 'var AT_CANVAS_TEMPLATE = AT_HEADER_TEMPLATE', 'AT_RAIL_TABS + tab templates');
rmBlock('var AT_STICKY_CTA_TEMPLATE', '// ── PR-AT.1: Mission overview panel', 'AT_STICKY_CTA_TEMPLATE');

// 2. Remove all tab-related wiring functions + helpers
const deadFns = [
  'atWireStickyCtaBar', 'atWireRailTabs', 'atWireMoodButtons',
  'atWireInspectorMoodButtons', 'atWireJournalEntryForm',
  'atWirePackingPanel', 'atWireMapPanel', 'atWireReadyChecklist',
  'atHydratePackingPanel', 'atRefreshReadyProgress',
  'atSwitchTab', 'atReadRailTab', 'atWriteRailTab'
];
deadFns.forEach(rmFn);

let S = L.join('\n');

// 3. Simplify AT_CANVAS_TEMPLATE
const canvasMatch = /var AT_CANVAS_TEMPLATE = AT_HEADER_TEMPLATE \+ AT_OVERVIEW_TEMPLATE \+ AT_RAIL_TABS_TEMPLATE[\s\S]*?AT_STICKY_CTA_TEMPLATE;/.exec(S);
if (canvasMatch) {
  S = S.replace(canvasMatch[0], 'var AT_CANVAS_TEMPLATE = AT_HEADER_TEMPLATE + AT_OVERVIEW_TEMPLATE + AT_BRIEFING_TEMPLATE;');
  R.push('AT_CANVAS_TEMPLATE: simplified');
} else {
  R.push('AT_CANVAS_TEMPLATE: NOT FOUND');
}

// 4. Clean up mode-change handler
const handlerStart = S.indexOf('  // Wire the sticky CTA bar (lives in the canvas).\n  atWireStickyCtaBar(canvas);');
if (handlerStart !== -1) {
  const handlerEnd = S.lastIndexOf('  atRenderLatestNote();\n', handlerStart + 500);
  if (handlerEnd !== -1) {
    const replacement =
      '  // Open the inspector with the persistent journal sidebar.\n' +
      '  if (window.globalRightInspector) {\n' +
      '    try {\n' +
      '      window.globalRightInspector.setContent(AT_JOURNAL_SIDEBAR_TEMPLATE);\n' +
      '      window.globalRightInspector.open();\n' +
      '    } catch (e) {}\n' +
      '  }\n' +
      '  atWireJournalSidebar();\n' +
      '  atRenderLatestNote();';
    S = S.substring(0, handlerStart) + replacement + S.substring(handlerEnd + '  atRenderLatestNote();\n'.length);
    R.push('mode-change handler: cleaned');
  }
} else {
  R.push('mode-change handler: sticky CTA NOT FOUND');
}

// 5. Remove dead window exports
const deadExports = [
  'window.atWireStickyCtaBar = atWireStickyCtaBar;',
  'window.AT_STICKY_CTA_TEMPLATE = AT_STICKY_CTA_TEMPLATE;'
];
deadExports.forEach(exp => {
  const idx = S.indexOf(exp);
  if (idx !== -1) {
    const nextNL = S.indexOf('\n', idx);
    S = S.substring(0, idx) + S.substring(nextNL + 1);
    R.push('EXPORT removed: ' + exp.substring(0, 40));
  }
});

fs.writeFileSync('src/views/ActiveTripView.mjs', S);
R.forEach(r => console.log('  ' + r));
console.log('Lines: ' + S.split('\n').length);
