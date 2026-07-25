import { readFileSync, writeFileSync } from 'fs';
const path = 'src/panels/StatsPanel.mjs';
let content = readFileSync(path, 'utf8');
// Match from blank line + '.sp-cta-btn {' to line before '  /* ── Full view cards'
const start = content.indexOf(`'\\n' +\n  '  .sp-cta-btn {\\n' +`);
const end = content.indexOf(`'  .sp-cta-icon { font-size:15px; }\\n' +\n`);
if (start >= 0 && end >= 0) {
  const removeEnd = end + `'  .sp-cta-icon { font-size:15px; }\\n' +\n`.length;
  content = content.slice(0, start) + content.slice(removeEnd);
  writeFileSync(path, content, 'utf8');
  console.log('Removed .sp-cta-btn CSS block from StatsPanel.mjs');
} else {
  console.log('Pattern not found - start:', start, 'end:', end);
}
