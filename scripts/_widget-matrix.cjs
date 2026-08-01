// Build the widget → full companion matrix.
const fs = require('fs');
const path = require('path');

const widgetsDir = 'src/views/widgets';

// 1. All catalogue widget names (registered via registerMeta)
const cat = fs.readFileSync(path.join(widgetsDir, 'WidgetCatalogue.mjs'), 'utf8');
const names = [];
const re = /registerMeta\('([A-Za-z]+)'/g;
let m;
while ((m = re.exec(cat))) names.push(m[1]);

// 2. FullWidget files on disk
const files = fs.readdirSync(widgetsDir).filter(f => f.endsWith('FullWidget.mjs'));
const fullFiles = files.map(f => f.replace(/FullWidget\.mjs$/, '')); // e.g. ForecastFullWidget -> Forecast
const fullSet = new Set(fullFiles);

// 3. Base widget files on disk (non-Full, non-helper)
const baseFiles = fs.readdirSync(widgetsDir).filter(f => f.endsWith('Widget.mjs') && !f.includes('FullWidget') && f !== 'BaseWidget.mjs' && f !== 'WidgetActionMenu.mjs' && f !== 'WidgetCatalogue.mjs' && f !== 'WidgetRegistry.mjs' && !f.endsWith('.tests.js'));
const baseSet = new Set(baseFiles.map(f => f.replace(/Widget\.mjs$/, '')));

// 4. Panel mappings in DashboardView PANEL_MAP (extract the object block)
const dv = fs.readFileSync('src/views/DashboardView.mjs', 'utf8');
const pm = {};
const pmStart = dv.indexOf('var PANEL_MAP');
if (pmStart !== -1) {
  const openBrace = dv.indexOf('{', pmStart);
  const closeBrace = dv.indexOf('}', openBrace);
  const block = dv.slice(openBrace, closeBrace);
  const pmRe = /'([A-Za-z]+)':\s*'([a-z0-9-]+)'/g;
  let pmM;
  while ((pmM = pmRe.exec(block))) pm[pmM[1]] = pmM[2];
}

console.log('=== CATALOGUE WIDGETS (35) → FULL COMPANION ===');
for (const n of names) {
  const hasFullFile = fullSet.has(n);
  const hasBaseFile = baseSet.has(n);
  const panel = pm[n] || '';
  let status;
  if (hasFullFile) status = `✅ FullWidget file (${n}FullWidget.mjs)`;
  else if (panel) status = `🟦 maps to panel '${panel}'`;
  else status = '❌ NO FULL COMPANION';
  console.log(`  ${n.padEnd(18)} base=${hasBaseFile ? 'yes' : 'no '}  ${status}`);
}

console.log('\n=== FULL WIDGET FILES WITHOUT CATALOGUE ENTRY (orphans?) ===');
for (const f of fullFiles.sort()) {
  if (!names.includes(f)) console.log(`  ${f}FullWidget.mjs`);
}

console.log('\n=== BASE WIDGET FILES NOT IN CATALOGUE ===');
for (const b of [...baseSet].sort()) {
  if (!names.includes(b)) console.log(`  ${b}Widget.mjs`);
}
