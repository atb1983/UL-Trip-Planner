/**
 * FlowCard3D.tests.js — Test suite for canonical FlowCard3D generic component.
 * ============================================================================
 * Run: node src/components/FlowCard3D.tests.js
 */

const fs = require('fs');
const vm = require('vm');
const path = require('path');

function makeTester() {
  const groups = [];
  let current = null;
  let pass = 0;
  let fail = 0;

  function group(name, fn) {
    current = { name, assertions: [] };
    groups.push(current);
    fn();
  }

  function assert(cond, msg) {
    current.assertions.push({ ok: !!cond, msg });
    if (cond) pass++; else fail++;
  }

  function assertIncludes(haystack, needle, msg) {
    const ok = typeof haystack === 'string' && haystack.includes(needle);
    current.assertions.push({ ok, msg: (msg || 'includes') + ' — expected to include: ' + needle });
    if (ok) pass++; else fail++;
  }

  function assertEq(actual, expected, msg) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    current.assertions.push({ ok, msg: (msg || 'eq') + ' — got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(expected) });
    if (ok) pass++; else fail++;
  }

  function report() {
    console.log(`\nFlowCard3D: ${pass} passed, ${fail} failed`);
    for (const g of groups) {
      const bad = g.assertions.filter((a) => !a.ok);
      if (bad.length) {
        console.log(`  ✗ ${g.name}`);
        for (const a of bad) console.log(`    - ${a.msg}`);
      }
    }
    return fail === 0;
  }

  return { group, assert, assertIncludes, assertEq, report };
}

const tester = makeTester();

// Load component in sandbox
const src = fs.readFileSync(path.join(__dirname, 'FlowCard3D.mjs'), 'utf8');
const sandbox = {
  window: {},
  module: { exports: {} },
  console: console
};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const FlowCard3D = sandbox.module.exports || sandbox.window.FlowCard3D;

tester.group('1. API Surface & Module Exports', () => {
  tester.assert(FlowCard3D != null, 'FlowCard3D exists');
  tester.assertEq(typeof FlowCard3D.html, 'function', 'FlowCard3D.html is a function');
  tester.assertEq(typeof FlowCard3D.trackHtml, 'function', 'FlowCard3D.trackHtml is a function');
  tester.assertEq(typeof FlowCard3D.mount, 'function', 'FlowCard3D.mount is a function');
});

tester.group('2. FlowCard3D.html() Single Card Rendering', () => {
  const item = {
    id: 'ultamid-2',
    title: 'UltaMid 2',
    subtitle: 'Hyperlite Mountain Gear',
    description: 'Multi-season DCF pyramid shelter sub-kilo.',
    image: 'https://cdn.shopify.com/tents/ultamid-2.jpg',
    category: { label: 'Shelter', icon: '⛺' },
    weight: '680g',
    isUl: false,
    price: '$799',
    accentColor: '#38bdf8',
    url: 'https://hyperlitemountaingear.com/ultamid',
    secondaryAction: { icon: '➕', title: 'Add to Closet', onClick: 'addToCloset("ultamid-2")' }
  };

  const output = FlowCard3D.html(item, { active: true });

  tester.assertIncludes(output, 'class="flow-card-3d active', 'has active class');
  tester.assertIncludes(output, 'data-flow-id="ultamid-2"', 'has data-flow-id');
  tester.assertIncludes(output, '--flow-card-accent:#38bdf8', 'sets dynamic accent color');
  tester.assertIncludes(output, 'class="flow-card-stage"', 'has dedicated product stage');
  tester.assertIncludes(output, 'class="flow-card-glow"', 'has ambient glow');
  tester.assertIncludes(output, 'class="flow-card-pedestal"', 'has pedestal drop shadow');
  tester.assertIncludes(output, 'src="https://cdn.shopify.com/tents/ultamid-2.jpg"', 'renders product image');
  tester.assertIncludes(output, 'Hyperlite Mountain Gear', 'renders brand subtitle');
  tester.assertIncludes(output, 'UltaMid 2', 'renders product title');
  tester.assertIncludes(output, 'Multi-season DCF pyramid shelter sub-kilo.', 'renders description');
  tester.assertIncludes(output, '⛺ Shelter', 'renders category pill');
  tester.assertIncludes(output, '680g', 'renders weight metric');
  tester.assertIncludes(output, 'Shop $799 ↗', 'renders primary CTA button');
  tester.assertIncludes(output, 'addToCloset(&quot;ultamid-2&quot;)', 'renders secondary action');
});

tester.group('3. Fallback Visuals & Ultralight Spark Badge', () => {
  const itemWithoutImage = {
    id: 'neoair-xlite',
    title: 'NeoAir XLite NXT',
    subtitle: 'Therm-a-Rest',
    fallbackIcon: '🛏️',
    weight: '354g',
    isUl: true
  };

  const output = FlowCard3D.html(itemWithoutImage);

  tester.assertIncludes(output, 'class="flow-card-fallback-ico"', 'renders fallback icon container');
  tester.assertIncludes(output, '🛏️', 'renders emoji fallback');
  tester.assertIncludes(output, 'class="flow-card-spark">⚡ UL</span>', 'renders UL spark badge for < 500g');
});

tester.group('4. Specs Matrix & HTML Escaping (XSS Safety)', () => {
  const maliciousItem = {
    id: 'safe-item',
    title: '<script>alert("xss")</script>Quilt',
    subtitle: 'Brand & Co <test>',
    description: 'Safe "quote" & description',
    specs: {
      'Packed Size': '15 × 30 cm',
      'Rating': '20°F / -6°C'
    }
  };

  const output = FlowCard3D.html(maliciousItem, { showSpecs: true });

  tester.assert(!output.includes('<script>'), 'escapes malicious script tag');
  tester.assertIncludes(output, '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;Quilt', 'escapes title');
  tester.assertIncludes(output, 'Brand &amp; Co &lt;test&gt;', 'escapes subtitle');
  tester.assertIncludes(output, 'class="flow-card-specs"', 'renders specs container when showSpecs=true');
  tester.assertIncludes(output, 'Packed Size', 'renders spec label');
  tester.assertIncludes(output, '15 × 30 cm', 'renders spec value');
});

tester.group('5. FlowCard3D.trackHtml() Multi-Card Track', () => {
  const items = [
    { id: '1', title: 'Item 1' },
    { id: '2', title: 'Item 2' },
    { id: '3', title: 'Item 3' }
  ];

  const trackOut = FlowCard3D.trackHtml(items, { activeIndex: 1, trackId: 'my-flow-track' });

  tester.assertIncludes(trackOut, 'class="flow-track-wrap"', 'has flow track wrap');
  tester.assertIncludes(trackOut, 'id="my-flow-track"', 'uses custom track id');
  tester.assertIncludes(trackOut, 'data-flow-id="1"', 'includes item 1');
  tester.assertIncludes(trackOut, 'data-flow-id="2"', 'includes item 2');
  tester.assertIncludes(trackOut, 'data-flow-id="3"', 'includes item 3');
});

const success = tester.report();
if (!success) process.exit(1);
