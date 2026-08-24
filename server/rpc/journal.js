'use strict';

/**
 * PR-A8 slice 7 — journal/PDF RPC domain handler.
 *
 * Migrated the journal-narrative + PDF-export RPCs out of the legacy
 * VM-context bridge (server/server.js Phase 32 guarded blocks) into a real
 * domain handler. Contracts preserved verbatim:
 *
 *   - generateSocialShareHtml / getAdventureNarrative /
 *     getShortAdventureNarrative delegate to the boot-time JournalService
 *     (or return '' when absent — the legacy fallback).
 *   - exportJournalOnlyPdf / exportMissionPdf are Phase 32 no-op stubs
 *     ({ url: null, filename, skipped: true, note }).
 */

const JOURNAL_METHODS = new Set([
  'generateSocialShareHtml',
  'getAdventureNarrative',
  'getShortAdventureNarrative',
  'exportJournalOnlyPdf',
  'exportMissionPdf',
]);

function createJournalHandler({ getJournalService, logger = console }) {
  if (typeof getJournalService !== 'function') {
    throw new Error('createJournalHandler requires getJournalService().');
  }

  const journal = () => getJournalService();

  return {
    canHandle(method) {
      return JOURNAL_METHODS.has(method);
    },

    async execute(method, args, _userId) {
      if (!JOURNAL_METHODS.has(method)) {
        throw new Error(`Unsupported journal RPC method: ${method}`);
      }

      const svc = journal();
      const delegate = (name) => (svc && typeof svc[name] === 'function' ? svc[name](...args) : '');

      if (method === 'generateSocialShareHtml') {
        try {
          return delegate('generateSocialShareHtml');
        } catch (e) {
          logger.warn('[journal] generateSocialShareHtml failed:', e && e.message);
          return '';
        }
      }
      if (method === 'getAdventureNarrative') {
        try {
          return delegate('generateAdventureNarrative');
        } catch (e) {
          logger.warn('[journal] getAdventureNarrative failed:', e && e.message);
          return '';
        }
      }
      if (method === 'getShortAdventureNarrative') {
        try {
          return delegate('generateShortAdventureNarrative');
        } catch (e) {
          logger.warn('[journal] getShortAdventureNarrative failed:', e && e.message);
          return '';
        }
      }

      if (method === 'exportJournalOnlyPdf') {
        return { url: null, filename: 'journal.pdf', skipped: true, note: 'Phase 32 no-op stub' };
      }
      if (method === 'exportMissionPdf') {
        return { url: null, filename: 'mission.pdf', skipped: true, note: 'Phase 32 no-op stub' };
      }

      throw new Error(`Unsupported journal RPC method: ${method}`);
    },
  };
}

module.exports = {
  JOURNAL_METHODS,
  createJournalHandler,
};