/**
 * Utils/Date.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Shared timezone-aware date formatters for .mjs modules. Replaces the
 * inlined `formatDateYMD` / `formatDate` helpers that were copy-pasted
 * into src/services/AstroEventsService.mjs and src/presenters/LunarPhasePresenter.mjs (Phase 7
 * cleanup). Built on `Intl.DateTimeFormat` so output is identical to
 * the GAS `Utilities.formatDate(date, tz, "yyyy-MM-dd")` for all
 * non-edge timezones.
 *
 * Usage:
 *   import { formatDateYMD } from './Utils/Date.mjs';
 *   formatDateYMD(new Date(), 'America/New_York');           // 2026-07-09
 *   formatDateYMD(new Date(), 'America/New_York', '');       // 20260709
 */
export function formatDateYMD(date, timezone, separator = '-') {
  const d = (date instanceof Date) ? date : new Date(date);
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: timezone || process.env.TZ || 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);
  const get = (type) => parts.find(p => p.type === type)?.value || '00';
  return `${get('year')}${separator}${get('month')}${separator}${get('day')}`;
}
