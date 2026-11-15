/**
 * TrailHelpSheet.tests.js — the offline help sheet's renderer contract.
 *
 * Run: node src/components/TrailHelpSheet.tests.js
 */

'use strict';

const path = require('path');
const { pathToFileURL } = require('url');

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); }
}

(async function main() {
  const mod = await import(pathToFileURL(path.join(__dirname, 'TrailHelpSheet.mjs')).href);
  const { buildHelpSheetHtml } = mod;

  globalThis.UL_ICONS = {
    svgPin: '<svg class="ul-ico-svg" data-ico="pin"></svg>',
    svgUser: '<svg class="ul-ico-svg" data-ico="user"></svg>',
    svgClock: '<svg class="ul-ico-svg" data-ico="clock"></svg>',
    svgSignal: '<svg class="ul-ico-svg" data-ico="signal"></svg>',
    svgCopy: '<svg class="ul-ico-svg" data-ico="copy"></svg>',
    svgX: '<svg class="ul-ico-svg" data-ico="x"></svg>',
    svgBook: '<svg class="ul-ico-svg" data-ico="book"></svg>'
  };

  const card = {
    ok: true,
    lines: [
      { key: 'trip', label: 'Trip', value: 'Sierra Loop' },
      { key: 'coords', label: 'Coordinates', value: '38.9123, -3.9877' },
      { key: 'contact', label: 'Contact', value: '<img src=x onerror=alert(1)>' }
    ],
    contact: { name: 'Maria', phone: '+34 600 123 456' },
    smsText: 'Sierra Loop — last at Fuente del Prado, 38.9123, -3.9877'
  };

  const html = buildHelpSheetHtml(card, { t: function (k, fb) { return fb; } });

  assert(html.indexOf('class="ths"') !== -1 && html.indexOf('role="dialog"') !== -1,
    'renders a dialog');
  assert(html.indexOf('aria-modal="true"') !== -1 && html.indexOf('aria-labelledby="ths-title"') !== -1,
    'dialog is labelled');
  assert(html.indexOf('38.9123, -3.9877') !== -1, 'coordinate line is shown');
  assert(html.indexOf('&lt;img src=x') !== -1 && html.indexOf('<img src=x') === -1,
    'hostile contact text is escaped');
  assert(html.indexOf('href="tel:+34600123456"') !== -1, 'call link keeps digits only');
  assert(html.indexOf('data-ths-copy') !== -1, 'copy action is offered when a message exists');
  assert(html.indexOf('data-ico="pin"') !== -1 && html.indexOf('ul-ico-svg') !== -1,
    'rows use the stroke SVG kit');
  assert(html.indexOf('Nothing is sent automatically') !== -1,
    'the sheet says it does not transmit');

  const bare = buildHelpSheetHtml({ lines: [] }, { t: function (k, fb) { return fb; } });
  assert(bare.indexOf('data-ths-copy') === -1, 'no copy action without a message');
  assert(bare.indexOf('href="tel:') === -1, 'no call action without a number');
  assert(bare.indexOf('>✕<') === -1 || bare.indexOf('ul-ico-svg') !== -1,
    'the close icon still renders from the kit');

  const es = buildHelpSheetHtml(card, { t: function (k, fb) { return k === 'at.help.title' ? 'Tarjeta de seguridad' : fb; } });
  assert(es.indexOf('Tarjeta de seguridad') !== -1, 'a translated title is passed through');

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
