/**
 * One-shot restructure of ENVIRONMENT_PREVIEW_TEMPLATE into five bands.
 *
 * Why a script and not hand-editing: the target grouping is not the current
 * DOM order (the day strip moves up, the waypoint chain moves to the end), so
 * the blocks have to MOVE. Re-emitting the exact source slices — instead of
 * retyping 250 lines — is what guarantees no id, data-bind or comment is lost
 * in the move. Every assertion below fails loudly rather than writing a
 * half-moved template.
 */
const fs = require('fs');
const P = 'js/views/trip-designer/state.mjs';
const NL = '\r\n';
const raw = fs.readFileSync(P, 'utf8');

const START = 'globalThis.ENVIRONMENT_PREVIEW_TEMPLATE = `';
const tmplStart = raw.indexOf(START);
if (tmplStart < 0) throw new Error('ENVIRONMENT_PREVIEW_TEMPLATE not found');
const bodyStart = tmplStart + START.length;
const CLOSE = NL + '`;' + NL;
const bodyEnd = raw.indexOf(CLOSE, bodyStart);
if (bodyEnd < 0) throw new Error('template closing backtick not found');

const body = raw.slice(bodyStart, bodyEnd);

// The template's tail is the two closers the bands live inside: the content
// region and the card root. Asserted rather than assumed.
const TAIL = NL + NL + '  </div>' + NL + '</div>';
if (!body.endsWith(TAIL)) {
  console.error('UNEXPECTED TAIL:', JSON.stringify(body.slice(-120)));
  throw new Error('template tail does not match the expected content+card closers');
}
const inner = body.slice(0, body.length - TAIL.length);

// ── The block inventory, in CURRENT document order ────────────────────────
const BLOCKS = [
  ['range', '<div class="td-env-range" id="td-env-range" hidden>'],
  ['loc', '<div class="td-env-loc-row" id="td-env-loc-row" hidden>'],
  ['waypoints', '<div class="td-env-waypoints" id="td-env-waypoints" hidden>'],
  ['envelope', '<div class="td-env-waypoints td-env-envelope" id="td-env-envelope" hidden>'],
  ['days', '<div class="td-env-day-row" id="td-env-day-row" hidden>'],
  ['wx', '<div class="td-env-grid td-env-weather-grid" id="td-env-weather-grid" hidden>'],
  ['actions', '<div class="td-env-actions" id="td-env-actions" hidden>'],
  ['nowcast', '<div class="td-nowcast td-nowcast--inline" id="td-nowcast" hidden>'],
  ['risks', '<div class="td-insp-card td-risk-card" id="td-env-risks" hidden>'],
  ['score', '<div class="td-insp-card td-risk-card td-score-card" id="td-env-score-card" hidden>'],
];

// A block's slice starts at its own leading comment when that comment sits
// AFTER the previous block's closing tag (so a comment travels WITH its block
// instead of being stranded on the previous one).
function lineStart(src, i) { const nl = src.lastIndexOf(NL, i); return nl === -1 ? 0 : nl + NL.length; }
function blockStart(src, markerPos) {
  const before = src.slice(0, markerPos);
  const close = before.lastIndexOf('</div>');
  const cmt = before.lastIndexOf('<!--');
  if (cmt > close && cmt !== -1) return lineStart(src, cmt);
  return lineStart(src, markerPos);
}

const starts = BLOCKS.map(([name, marker]) => {
  const at = inner.indexOf(marker);
  if (at < 0) throw new Error('marker not found: ' + name);
  if (inner.indexOf(marker, at + 1) !== -1) throw new Error('marker not unique: ' + name);
  return { name, at: blockStart(inner, at) };
});
for (let i = 1; i < starts.length; i++) {
  if (starts[i].at <= starts[i - 1].at) throw new Error('blocks out of order: ' + starts[i].name);
}

const prefix = inner.slice(0, starts[0].at);
const SLICE = {};
starts.forEach((b, i) => {
  const end = (i + 1 < starts.length) ? starts[i + 1].at : inner.length;
  SLICE[b.name] = inner.slice(b.at, end).replace(/\s+$/, '');
});

// ── The new order, expressed as bands ─────────────────────────────────────
// Each band: id, caption markup, declared needs (the child ids a renderer can
// hide — a band that has nothing to state disappears), body blocks and the
// optional secondary line that is disclosed on hover/focus.
const BANDS = [
  {
    id: 'forecast',
    cls: 'td-env-band--forecast',
    needs: 'td-env-loc-row td-env-day-row',
    cap: '        <span class="td-env-band-lbl" data-i18n="designer.env.band.forecast">Forecast</span>',
    blocks: ['loc', 'days'],
    more: ['range'],
  },
  {
    id: 'conditions',
    cls: 'td-env-band--conditions',
    needs: 'td-env-weather-grid td-env-envelope',
    cap: '        <span class="td-env-band-lbl" data-i18n="designer.env.band.conditions">Conditions</span>' + NL +
         '        <span class="td-env-band-scope" data-bind="env-band-scope">—</span>',
    blocks: ['wx'],
    more: ['envelope'],
  },
  {
    id: 'plan',
    cls: 'td-env-band--plan',
    needs: 'td-env-actions td-nowcast td-env-risks',
    cap: '        <span class="td-env-band-lbl" data-i18n="designer.env.band.plan">Plan</span>',
    blocks: ['actions', 'nowcast', 'risks'],
    more: [],
  },
  {
    id: 'assessment',
    cls: 'td-env-band--assessment',
    needs: 'td-env-score-card',
    cap: '        <span class="td-env-band-lbl" data-i18n="designer.env.band.assessment">Assessment</span>',
    blocks: ['score'],
    more: [],
  },
  {
    id: 'route',
    cls: 'td-env-band--route',
    needs: 'td-env-waypoints',
    cap: '        <span class="td-env-band-lbl" data-i18n="designer.env.band.route">Route</span>',
    blocks: ['waypoints'],
    more: [],
  },
];

let out = prefix.replace(/\s+$/, '') + NL + NL;
const used = [];
for (const b of BANDS) {
  out += '    <div class="td-env-band ' + b.cls + '" data-env-band="' + b.id +
    '" data-env-band-needs="' + b.needs + '">' + NL;
  out += '      <div class="td-env-band-cap">' + NL + b.cap + NL + '      </div>' + NL;
  out += '      <div class="td-env-band-body">' + NL;
  b.blocks.forEach((n) => { used.push(n); out += SLICE[n] + NL; });
  out += '      </div>' + NL;
  if (b.more.length) {
    out += '      <div class="td-env-band-more">' + NL;
    b.more.forEach((n) => { used.push(n); out += SLICE[n] + NL; });
    out += '      </div>' + NL;
  }
  out += '    </div>' + NL + NL;
}
out = out.replace(/\s+$/, '') + NL + TAIL;

const missing = Object.keys(SLICE).filter((k) => !used.includes(k));
if (missing.length) throw new Error('blocks dropped by the new order: ' + missing.join(', '));

const next = raw.slice(0, bodyStart) + out + raw.slice(bodyEnd);
if (next === raw) throw new Error('no change produced');

// Every block must appear exactly once in the result, and every id the card
// declares must survive the move.
for (const [name, marker] of BLOCKS) {
  const occurrences = next.split(marker).length - 1;
  if (occurrences !== 1) throw new Error('block ' + name + ' appears ' + occurrences + 'x after the move');
}
const idsBefore = (raw.match(/id="td-env-[a-z0-9-]+"/g) || []).sort().join(',');
const idsAfter = (next.match(/id="td-env-[a-z0-9-]+"/g) || []).sort().join(',');
if (idsBefore !== idsAfter) {
  console.error('BEFORE:', idsBefore);
  console.error('AFTER: ', idsAfter);
  throw new Error('the id set changed — refusing to write');
}

fs.writeFileSync(P, next);
console.log('bands written');
console.log('  ids preserved:', (next.match(/id="td-env-[a-z0-9-]+"/g) || []).length);
console.log('  bands:', BANDS.map((b) => b.id).join(' → '));
BANDS.forEach((b) => console.log('   ', b.id, '| body:', b.blocks.join(','), '| more:', b.more.join(',') || '-'));
