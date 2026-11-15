/**
 * TrailHelpSheet.mjs — the offline abort/help sheet (audit §3.14, tier 0).
 *
 * The app does NOT transmit anything: this sheet shows the safety card the
 * walker can read out, call from, or copy into a message they send themselves.
 * It is deliberately usable with no network and no map.
 *
 * Public API
 *   buildHelpSheetHtml(card, opts)   pure markup from buildSafetyCard() output
 *   openTrailHelpSheet(card, opts)   overlay with Esc / focus return (browser)
 *   copyHelpText(text, opts)         clipboard with an execCommand fallback
 *
 * Icons are the UI kit's stroke SVGs, tinted by currentColor; the emoji is only
 * the fallback for a boot without UL_ICONS.
 */

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function ico(name, fallback) {
  try {
    var kit = (typeof globalThis !== 'undefined' && globalThis.UL_ICONS) || {};
    return kit[name] || fallback;
  } catch (_) { return fallback; }
}

function telHref(phone) {
  var digits = String(phone == null ? '' : phone).replace(/[^\d+]/g, '');
  return digits ? 'tel:' + digits : '';
}

const TINTS = { call: 'ok', message: 'accent', coords: 'warn', close: 'muted' };

export function buildHelpSheetHtml(card, opts) {
  opts = opts || {};
  var lines = (card && Array.isArray(card.lines)) ? card.lines : [];
  var t = (typeof opts.t === 'function') ? opts.t : function (k, fb) { return fb; };
  var rows = lines.map(function (line) {
    var label = (line && (line.label || line.key)) || '';
    var value = (line && line.value != null) ? String(line.value) : '';
    var icon = line && line.key === 'coords' ? ico('svgPin', '📍')
      : line && line.key === 'contact' ? ico('svgUser', '👤')
        : line && line.key === 'return' ? ico('svgClock', '🕒')
          : ico('svgBook', '📓');
    return '<div class="ths-row">'
      + '<span class="ths-ico" aria-hidden="true">' + icon + '</span>'
      + '<span class="ths-lbl">' + esc(label) + '</span>'
      + '<span class="ths-val">' + esc(value) + '</span>'
      + '</div>';
  }).join('');

  var phone = card && card.contact && card.contact.phone;
  var href = telHref(phone);
  var sms = String((card && card.smsText) || '').trim();
  var actions = ''
    + (href ? '<a class="ths-act ths-act--' + TINTS.call + '" href="' + esc(href) + '">'
      + '<span aria-hidden="true">' + ico('svgSignal', '📡') + '</span> '
      + esc(t('at.help.call', 'Call emergency contact')) + '</a>' : '')
    + (sms ? '<button type="button" class="ths-act ths-act--' + TINTS.message + '" data-ths-copy="1">'
      + '<span aria-hidden="true">' + ico('svgCopy', '📋') + '</span> '
      + esc(t('at.help.copy', 'Copy message')) + '</button>' : '')
    + '<button type="button" class="ths-act ths-act--' + TINTS.close + '" data-ths-close="1">'
    + esc(t('common.close', 'Close')) + '</button>';

  return '<div class="ths" role="dialog" aria-modal="true" aria-labelledby="ths-title">'
    + '<div class="ths-panel">'
    + '<div class="ths-head">'
    + '<h2 class="ths-title" id="ths-title">' + esc(t('at.help.title', 'Safety card')) + '</h2>'
    + '<button type="button" class="ths-x" data-ths-close="1" aria-label="' + esc(t('common.close', 'Close')) + '">'
    + '<span aria-hidden="true">' + ico('svgX', '✕') + '</span></button>'
    + '</div>'
    + '<p class="ths-note">' + esc(t('at.help.note', 'Works offline. Nothing is sent automatically — call or send the message yourself.')) + '</p>'
    + rows
    + '<div class="ths-acts">' + actions + '</div>'
    + '</div></div>';
}

export function copyHelpText(text, opts) {
  opts = opts || {};
  try {
    var nav = opts.navigator || (typeof navigator !== 'undefined' ? navigator : null);
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      nav.clipboard.writeText(String(text)).then(function () { if (opts.onCopied) opts.onCopied(true); },
        function () { if (opts.onCopied) opts.onCopied(false); });
      return true;
    }
  } catch (_) {}
  try {
    var doc = opts.document || (typeof document !== 'undefined' ? document : null);
    if (!doc) return false;
    var ta = doc.createElement('textarea');
    ta.value = String(text); ta.style.position = 'fixed'; ta.style.opacity = '0';
    doc.body.appendChild(ta); ta.select(); doc.execCommand('copy'); doc.body.removeChild(ta);
    if (opts.onCopied) opts.onCopied(true);
    return true;
  } catch (_) { if (opts.onCopied) opts.onCopied(false); return false; }
}

export function openTrailHelpSheet(card, opts) {
  opts = opts || {};
  var doc = opts.document || (typeof document !== 'undefined' ? document : null);
  if (!doc || !doc.body) return null;
  var prevFocus = doc.activeElement;
  // Component-owned styles: the sheet must render without any host including a
  // stylesheet. Tokens keep it on the app's surfaces/radii; tint classes give
  // the stroke icons their color (the SVGs use currentColor).
  if (!doc.getElementById('ths-css')) {
    var st = doc.createElement('style');
    st.id = 'ths-css';
    st.textContent = '.ths-wrap{position:fixed;inset:0;z-index:9999;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.55);padding:12px}'
      + '.ths-panel{width:100%;max-width:520px;max-height:85vh;overflow:auto;background:var(--surface-1,#141a21);color:var(--text-primary,#f8fafc);border:1px solid var(--border-subtle,rgba(255,255,255,.1));border-radius:var(--radius-lg,14px);padding:14px;display:flex;flex-direction:column;gap:10px}'
      + '.ths-head{display:flex;align-items:center;justify-content:space-between;gap:8px}'
      + '.ths-title{font-family:Sora,Inter,sans-serif;font-size:15px;margin:0}'
      + '.ths-x{min-width:44px;min-height:44px;background:none;border:0;color:var(--text-secondary,#cbd5e1);border-radius:10px}'
      + '.ths-note{margin:0;font-size:11.5px;color:var(--text-tertiary,#94a3b8)}'
      + '.ths-row{display:flex;align-items:center;gap:8px;font-size:12px;border-top:1px solid var(--border-subtle,rgba(255,255,255,.07));padding-top:8px}'
      + '.ths-ico{display:inline-flex;color:var(--accent,#22d3ee)}'
      + '.ths-lbl{color:var(--text-secondary,#cbd5e1);min-width:96px}'
      + '.ths-val{font-weight:700;word-break:break-word}'
      + '.ths-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}'
      + '.ths-act{min-height:44px;display:inline-flex;align-items:center;gap:6px;padding:0 12px;border-radius:10px;border:1px solid var(--border-subtle,rgba(255,255,255,.12));background:rgba(255,255,255,.04);color:inherit;font-weight:700;text-decoration:none}'
      + '.ths-act--ok{color:var(--success,#34d399);border-color:currentColor}'
      + '.ths-act--accent{color:var(--accent,#22d3ee);border-color:currentColor}'
      + '.ths-act--muted{color:var(--text-secondary,#cbd5e1)}'
      + '.ths-act:focus-visible,.ths-x:focus-visible{outline:2px solid var(--accent,#22d3ee);outline-offset:2px}'
      + '@media (prefers-reduced-motion:no-preference){.ths-panel{animation:ths-in .16s ease-out}}'
      + '@keyframes ths-in{from{transform:translateY(8px);opacity:.6}to{transform:none;opacity:1}}';
    try { doc.head.appendChild(st); } catch (_) {}
  }
  var wrap = doc.createElement('div');
  wrap.className = 'ths-wrap';
  wrap.innerHTML = buildHelpSheetHtml(card, opts);
  doc.body.appendChild(wrap);

  function close() {
    try { wrap.parentNode.removeChild(wrap); } catch (_) {}
    try { if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus(); } catch (_) {}
    if (opts.onClose) opts.onClose();
  }
  wrap.addEventListener('click', function (ev) {
    var target = ev && ev.target;
    if (target === wrap) { close(); return; }
    var copyBtn = target && target.closest ? target.closest('[data-ths-copy]') : null;
    if (copyBtn) {
      copyHelpText((card && card.smsText) || '', { document: doc, navigator: opts.navigator, onCopied: opts.onCopied });
      return;
    }
    var closeBtn = target && target.closest ? target.closest('[data-ths-close]') : null;
    if (closeBtn) close();
  });
  function onKey(ev) {
    if (ev && (ev.key === 'Escape' || ev.key === 'Esc')) { ev.preventDefault(); close(); }
  }
  doc.addEventListener('keydown', onKey);
  wrap.__thsClose = function () { doc.removeEventListener('keydown', onKey); close(); };
  try {
    var first = wrap.querySelector('[data-ths-close]') || wrap.querySelector('button,a');
    if (first && typeof first.focus === 'function') first.focus();
  } catch (_) {}
  return wrap;
}

export default { buildHelpSheetHtml, openTrailHelpSheet, copyHelpText };
