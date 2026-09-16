/* scratch: the icons are only useful if they actually DRAW. Load UiKit's
 * registry in a real engine and check each SVG: real geometry (non-empty
 * getBBox), inside its 24×24 viewBox, and sized to 1em of its host font. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const uiKit = fs.readFileSync(path.join(__dirname, '..', 'src', 'utils', 'UiKit.html'), 'utf8');
// the registry lives in the first inline <script> of UiKit.html
const script = uiKit.slice(uiKit.indexOf('<script'), uiKit.lastIndexOf('</script>') + 9);
const KIT_CSS = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'Styles.html'), 'utf8');

const html = `<!doctype html><html><head><meta charset="utf-8"><style>${KIT_CSS.replace(/<\/?style[^>]*>/gi, '')}</style></head>
<body><div id="host" style="font-size:20px; line-height:1;"></div>${script}
<script>
  var out = {};
  var host = document.getElementById('host');
  Object.keys(window.UL_ICONS).forEach(function (k) {
    host.innerHTML = '<span class="ul-ico">' + window.UL_ICONS[k] + '</span>';
    var svg = host.querySelector('svg');
    if (!svg) { out[k] = { svg: false }; return; }
    var box = svg.getBBox();
    var rect = svg.getBoundingClientRect();
    out[k] = {
      svg: true,
      bbox: [box.x, box.y, box.width, box.height],
      rect: [rect.width, rect.height],
      computed: getComputedStyle(svg).width,
      paths: svg.querySelectorAll('path, circle, rect').length,
      hasText: !!svg.querySelector('text'),
    };
  });
  window.__icons = out;
</script></body></html>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(html);
  const icons = await page.evaluate(() => window.__icons);
  let pass = 0;
  const fails = [];
  const check = (cond, msg) => { if (cond) pass++; else fails.push(msg); };
  const svgKeys = Object.keys(icons).filter((k) => /^svg/.test(k));
  const glyphKeys = Object.keys(icons).filter((k) => !/^svg/.test(k));
  check(svgKeys.length >= 11, `registry holds the inline-SVG chrome icons (${svgKeys.length})`);
  check(glyphKeys.every((k) => icons[k].svg === false) && glyphKeys.length >= 20,
    `the copy glyph keys stay glyphs (${glyphKeys.length})`);
  for (const k of svgKeys) {
    const i = icons[k];
    check(i.svg, `${k}: renders an <svg>`);
    if (!i.svg) continue;
    check(i.paths >= 1, `${k}: has drawn geometry (${i.paths} shape(s))`);
    check(i.bbox && i.bbox[2] > 0 && i.bbox[3] > 0, `${k}: geometry has area (${JSON.stringify(i.bbox)})`);
    check(i.bbox && i.bbox[0] >= -1 && i.bbox[1] >= -1 && i.bbox[0] + i.bbox[2] <= 25 && i.bbox[1] + i.bbox[3] <= 25,
      `${k}: geometry stays inside the 24x24 viewBox (${JSON.stringify(i.bbox)})`);
    check(i.rect[0] > 18 && i.rect[0] < 22 && i.rect[1] > 18 && i.rect[1] < 22,
      `${k}: lays out at 1em of a 20px host (${i.rect[0]}×${i.rect[1]})`);
    check(!i.hasText, `${k}: is paths, not a text label`);
  }
  // the migrated glyphs must NOT come from the font: every icon is path-only,
  // so no font stack participates in drawing it at all.
  await page.screenshot({ path: path.join(__dirname, 'chrome-icon-svg-check.png') });
  await browser.close();
  if (fails.length) { console.log(fails.map((f) => '  ✗ ' + f).join('\n')); }
  console.log(`${pass} passed, ${fails.length} failed`);
  process.exit(fails.length ? 1 : 0);
})();
