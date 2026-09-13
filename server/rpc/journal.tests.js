'use strict';

const assert = require('node:assert/strict');
const { JOURNAL_METHODS, createJournalHandler } = require('./journal');

async function run() {
  const calls = [];
  const fakeJournalService = {
    generateSocialShareHtml(draft, result) { calls.push(['social', draft, result]); return '<share/>'; },
    generateAdventureNarrative(draft) { calls.push(['narrative', draft]); return 'Narrative!'; },
    generateShortAdventureNarrative(draft) { calls.push(['short', draft]); return 'Short!'; },
  };
  const journalHandler = createJournalHandler({ getJournalService: () => fakeJournalService });

  assert.deepEqual([...JOURNAL_METHODS].sort(), [
    'generateSocialShareHtml', 'getAdventureNarrative', 'getShortAdventureNarrative',
  ]);
  assert.equal(journalHandler.canHandle('generateSocialShareHtml'), true);
  assert.equal(journalHandler.canHandle('nope'), false);

  // J10 — the PDF stubs are GONE from the surface, not merely unreachable: the
  // allowlist, the schemas and the handler all used to describe them. Pinned so
  // a "restore the stub" edit cannot quietly reintroduce a dead capability.
  assert.equal(journalHandler.canHandle('exportJournalOnlyPdf'), false);
  assert.equal(journalHandler.canHandle('exportMissionPdf'), false);
  await assert.rejects(() => journalHandler.execute('exportJournalOnlyPdf', [{}], 'user-a'),
    /Unsupported journal RPC method/);
  await assert.rejects(() => journalHandler.execute('exportMissionPdf', [{}], 'user-a'),
    /Unsupported journal RPC method/);

  // Delegation to JournalService
  assert.equal(await journalHandler.execute('generateSocialShareHtml', [{ title: 'X' }, null], 'user-a'), '<share/>');
  assert.deepEqual(calls.at(-1), ['social', { title: 'X' }, null]);
  assert.equal(await journalHandler.execute('getAdventureNarrative', [{ title: 'X' }], 'user-a'), 'Narrative!');
  assert.equal(await journalHandler.execute('getShortAdventureNarrative', [{ title: 'X' }], 'user-a'), 'Short!');

  // No service → '' fallback
  const noSvcHandler = createJournalHandler({ getJournalService: () => null });
  assert.equal(await noSvcHandler.execute('generateSocialShareHtml', [], 'user-a'), '');
  assert.equal(await noSvcHandler.execute('getAdventureNarrative', [], 'user-a'), '');
  assert.equal(await noSvcHandler.execute('getShortAdventureNarrative', [], 'user-a'), '');

  // Service throws → '' (graceful)
  const errHandler = createJournalHandler({ getJournalService: () => ({ generateSocialShareHtml: () => { throw new Error('boom'); } }) });
  assert.equal(await errHandler.execute('generateSocialShareHtml', [], 'user-a'), '');

  await assert.rejects(() => journalHandler.execute('nope', [], 'user-a'), /Unsupported journal RPC method/);
  assert.throws(() => createJournalHandler({}), /requires getJournalService/);

  console.log('journal.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('journal.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };