// tmp-insert-adsgear.cjs — Phase 133 PR-N: insert addGearItemServer registration
// block immediately after the seedCategoryServer registration in server/server.js.
// Uses line-anchored insertion (splice at a known line number) so the leading/trailing
// whitespace of the seed block is preserved exactly — str_replace failed twice due
// to trailing-newline matching subtleties in earlier attempts.

const fs = require('fs');
const path = 'server/server.js';
const src = fs.readFileSync(path, 'utf8');
const lines = src.split('\n');

// Find the END of the seedCategoryServer registration block.
// Block shape (verified by basher grep above):
//   Line N:     if (typeof context.seedCategoryServer !== 'function') {
//   ...
//   Line N+M:     globalThis.seedCategoryServer = seedCategoryServer;
//   Line N+M+1:   }
// So the empty/next-stuff line is N+M+2 (index N+M+1).
const startIdx = lines.findIndex(l => l.includes('if (typeof context.seedCategoryServer !== \'function\')'));
if (startIdx === -1) throw new Error('seedCategoryServer block start not found');
let endIdx = -1;
for (let i = startIdx; i < lines.length; i++) {
  if (lines[i].trim() === '}' && /seedCategoryServer = seedCategoryServer/.test(lines[i - 1])) {
    endIdx = i;
    break;
  }
}
if (endIdx === -1) throw new Error('seedCategoryServer block end not found');
const insertAt = endIdx + 1;
console.log('seedCategoryServer block: lines', startIdx + 1, 'to', endIdx + 1, '(1-indexed)');
console.log('insert at 1-indexed line:', insertAt + 1);

// The new block — mirrors seedCategoryServer's exact guard shape, return
// envelope, and comment depth. The note field names the future PR so any
// developer tracing a missing Mongo write spots the gap in seconds.
const newBlock = [
  '',
  '    // Phase 133 PR-N: register `addGearItemServer` — was previously',
  '    // allowlisted in rpc-schemas.js (line 86) but had no VM-context',
  '    // binding, so callers hit the',
  '    //   [RPC] Method \'addGearItemServer\' is allowlisted but missing',
  '    //   from VM context',
  '    // warning at server.js:3126 (the dispatcher fallback path).',
  '    //',
  '    // The client caller in src/components/GearEditDialog.html (lines',
  '    // 1233 + 1607) constructs an `updatedItem` object derived from the',
  '    // local IndexedDB / cachedRichGearLibrary entry and posts it; the',
  '    // server holds the canonical Mongo row authoritative for',
  '    // cross-session syncing. Phase 133 ships the no-op stub mirroring',
  '    // seedCategoryServer\'s exact (if-guard, return-shape, note) pattern',
  '    // — the real GearRepository.addItem() write lives in',
  '    // src/repositories/GearRepository.mjs and waits for the',
  '    // Phase-134 followup PR to land a Mongo write through it. Until',
  '    // then, the client fallback (localStorage + IndexedDB + cached',
  '    // gear library) continues to be the user-facing source of truth —',
  '    // the RPC no-op stub succeeds silently so the client\'s optimistic',
  '    // UI update (await window.API.rpc(...) then renders from its own',
  '    // write cache) works. The `item_<name>` echo surfaces in any',
  '    // server-log grep-trace.',
  '    if (typeof context.addGearItemServer !== \'function\') {',
  '      const addGearItemServer = (updatedItem) => {',
  '        const itemName = (updatedItem && typeof updatedItem === \'object\' && typeof updatedItem.name === \'string\')',
  '          ? updatedItem.name',
  '          : \'unknown\';',
  '        return {',
  '          success: true,',
  '          persisted: false,',
  '          added: false,',
  '          item: itemName,',
  '          note: \'Phase 133 no-op stub (GearRepository add path pending — client-side IndexedDB + cachedRichGearLibrary writes carry the user-facing write)\'',
  '        };',
  '      };',
  '      context.addGearItemServer = addGearItemServer;',
  '      globalThis.addGearItemServer = addGearItemServer;',
  '    }',
];

const before = lines.slice(0, insertAt);
const after = lines.slice(insertAt);
const merged = [...before, ...newBlock, ...after];
fs.writeFileSync(path, merged.join('\n'));

// Sanity check — print the result region
console.log('\n=== Result (lines', (insertAt + 1 - 6), 'to', (insertAt + 1 + newBlock.length + 4), ') ===');
const resultLines = fs.readFileSync(path, 'utf8').split('\n');
for (let i = Math.max(0, insertAt - 6); i < Math.min(resultLines.length, insertAt + newBlock.length + 5); i++) {
  console.log(String(i + 1).padStart(4) + '| ' + resultLines[i]);
}
