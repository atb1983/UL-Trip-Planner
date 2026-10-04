'use strict';

/**
 * scripts/audit-gear-vocab-drift.tests.js
 *
 * The gate's own tests: every rule must FIRE on seeded drift, and the real
 * tree must be GREEN. A rule that cannot be shown to fail is a comment.
 *
 * Two rules here were WRONG the first time they were written, and the tests
 * are what said so:
 *   ▪ `LAYER_CLS_SUB.other → 'Other'` is not a category name typed into a
 *     subcategory slot. `'Other'` is the ENGINE'S OWN published layer key
 *     (`layerFor` returns it, `LAYER_KEYWORDS` has a branch for it, and
 *     `SUG_LAYER_MAP` bridges it to `LAYERS.other`), and the optimizer
 *     synthesises `subs = [categoryName]` for a category that has no
 *     subcategories. So V2 accepts a label that names a real subcategory OR a
 *     category with no subcategories of its own.
 *   ▪ A catalog row's `layer` is a layer KEY, not a layer class — `static` and
 *     `Other` are keys, `insulation` and `other` are the classes they resolve
 *     to. So V5 tests the key against `SUG_LAYER_MAP`, the bridge the pack
 *     actually uses.
 *
 * Nothing here writes to the working tree — the drifted tables are synthetic
 * copies of the real shape, so the suite is safe against a checkout another
 * agent is editing (AGENTS.md §6.5).
 */

const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

const AUDIT = pathToFileURL(path.join(__dirname, 'audit-gear-vocab-drift.mjs')).href;

let passed = 0;
function ok(condition, message) {
  assert.ok(condition, message);
  passed++;
}

(async () => {
  const mod = await import(AUDIT);
  const { checkVocabularies, FILING_SUBS } = mod;

  // The real, green shape — a baseline every mutation below departs from.
  const REAL = {
    suggest: {
      Clothing: [{ name: 'Down Parka', layer: 'static' }],
      Essentials: [{ name: 'Mobile Phone', layer: 'phone' }],
      Backpack: [{ name: 'Kestrel 48', layer: 'carry' }],
      Other: [{ name: 'Multi-tool', layer: 'Other' }],
    },
    categories: {
      Backpack: { subs: ['Pack'] },
      Clothing: { subs: ['Accessories', 'Active Layer', 'Static', 'Shell'] },
      Essentials: { subs: ['Navigation', 'Phone'] },
      Other: { subs: [] },
    },
    layerClasses: ['active', 'insulation', 'static', 'shell', 'acc', 'nav', 'carry', 'phone', 'other'],
    layerClsSub: {
      active: 'Active Layer', insulation: 'Static', static: 'Static', shell: 'Shell',
      acc: 'Accessories', nav: 'Navigation',
      carry: 'Pack', phone: 'Phone', other: 'Other',
    },
    gpLayerSub: { active: 'Active Layer', static: 'Static', shell: 'Shell', acc: 'Accessories' },
    sugLayerMap: {
      active: { cls: 'active' }, static: { cls: 'insulation' }, shell: { cls: 'shell' },
      acc: { cls: 'acc' }, nav: { cls: 'nav' }, carry: { cls: 'carry' }, phone: { cls: 'phone' },
      Other: { cls: 'other' },
    },
    filingSubs: FILING_SUBS,
  };
  const clone = () => JSON.parse(JSON.stringify(REAL));
  const findings = (t) => checkVocabularies(t);
  const rulesFor = (t) => findings(t).map((f) => f.rule + ' ' + f.subject);

  ok(findings(clone()).length === 0,
    'the reference shape is green — a gate that fires on nothing has no meaning: ' + rulesFor(clone()).join(' | '));

  // ── V1: the engine's filing vocabulary vs the taxonomy's categories ────────
  {
    const t = clone();
    t.suggest.Shelter = [{ name: 'Tarp', layer: 'tarp' }];
    ok(rulesFor(t).some((r) => r.startsWith('V1') && r.includes("SUGGEST['Shelter']")),
      'V1 fires when the engine files a category the taxonomy does not know');
  }
  {
    const t = clone();
    delete t.suggest.Essentials;
    ok(rulesFor(t).some((r) => r.startsWith('V1') && r.includes("CATEGORIES['Essentials']")),
      'V1 fires when a taxonomy category can never be filled by a recommendation');
  }

  // ── V2: a label that names nothing real ───────────────────────────────────
  {
    const t = clone();
    t.layerClsSub.phone = 'Mobile Phone'; // renamed in one vocabulary only
    const found = findings(t).filter((f) => f.rule === 'V2');
    ok(found.length === 1 && found[0].subject.includes("phone → 'Mobile Phone'"),
      'V2 fires when a layer label names no subcategory and no empty category');
  }
  {
    const t = clone();
    t.layerClsSub.phone = 'Pack Liners';
    ok(findings(t).some((f) => f.rule === 'V2'), 'V2 fires on an invented label');
  }
  {
    const t = clone();
    t.categories.Other.subs = ['Misc']; // the synthesised bucket disappears
    const found = findings(t).filter((f) => f.rule === 'V2');
    ok(found.some((f) => f.subject.includes("other → 'Other'")),
      "V2 fires on the synthesised bucket once the category stops HAVING no subcategories");
  }

  // ── V3: a layer class with nowhere to file, and a file with no class ──────
  {
    const t = clone();
    t.layerClasses.push('tent');
    ok(findings(t).some((f) => f.rule === 'V3' && f.subject.includes("'tent'")),
      'V3 fires when a declared layer class has no LAYER_CLS_SUB entry');
  }
  {
    const t = clone();
    t.layerClsSub.tarp = 'Tarp';
    t.categories.Shelter = { subs: ['Tarp'] };
    ok(findings(t).some((f) => f.rule === 'V3' && f.subject.includes('LAYER_CLS_SUB.tarp')),
      'V3 fires when a mapping files rows under a layer class nothing declares');
  }

  // ── V4: a subcategory no layer class can reach ────────────────────────────
  {
    const t = clone();
    t.categories.Essentials.subs.push('Repair Kit');
    ok(findings(t).some((f) => f.rule === 'V4' && f.subject.includes('Repair Kit')),
      'V4 fires when a subcategory can never be filed under, so its column can never be filled');
  }
  {
    const t = clone();
    ok(findings(t).every((f) => !(f.rule === 'V4' && FILING_SUBS.some((s) => f.subject.includes(`'${s}'`)))),
      'the documented filing subs are exempt from the reachability rule');
  }

  // ── V5: the catalog's layer slot holds a resolvable layer KEY ─────────────
  {
    const t = clone();
    t.suggest.Clothing = [{ name: 'Pack Liner', layer: 'Clothing' }]; // a CATEGORY in the slot
    const found = findings(t).filter((f) => f.rule === 'V5');
    ok(found.length === 1 && /CATEGORY name/.test(found[0].detail),
      'V5 fires, and names the failure, when a catalog row puts a CATEGORY in the layer slot');
  }
  {
    const t = clone();
    t.suggest.Other = [{ name: 'Mystery', layer: 'teleporter' }];
    ok(findings(t).some((f) => f.rule === 'V5' && f.subject.includes('teleporter')),
      'V5 fires on a layer key the bridge cannot resolve');
  }
  {
    const t = clone();
    t.suggest.Other = [{ name: 'No layer at all' }];
    ok(findings(t).every((f) => f.rule !== 'V5'),
      "a catalog row with no layer is not this rule's business (it declares nothing to contradict)");
  }
  {
    const t = clone();
    delete t.sugLayerMap.Other; // the engine's published key loses its bridge
    ok(findings(t).some((f) => f.rule === 'V5' && f.subject.includes("layer: 'Other'")),
      "V5 fires when the engine's own published layer key stops resolving");
  }

  // ── V6: two copies of one mapping, and the bridge's own integrity ─────────
  {
    const t = clone();
    t.gpLayerSub.static = 'Camp Layer'; // the pre-rename value
    ok(findings(t).some((f) => f.rule === 'V6' && f.subject.includes("layer 'static'")),
      'V6 fires when the two layer→sub maps disagree about one role');
  }
  {
    const t = clone();
    t.sugLayerMap.Other = { cls: 'nonexistent' };
    ok(findings(t).some((f) => f.rule === 'V6' && f.subject.includes("SUG_LAYER_MAP['Other']")),
      'V6 fires when the layer-key bridge resolves to a class nothing declares');
  }

  // ── the real repository is green ──────────────────────────────────────────
  {
    const result = await mod.audit();
    ok(result.findings.length === 0,
      'the LIVE repo agrees across the four vocabularies: '
        + result.findings.map((f) => f.rule + ' ' + f.subject).join(' | '));
    ok(result.counted.categories >= 8 && result.counted.subcategories >= 30
      && result.counted.layerClasses >= 30 && result.counted.layerKeys >= 30 && result.counted.catalogRows >= 50,
      'and it really read the tables, rather than answering from empty ones: '
        + JSON.stringify(result.counted));
  }

  console.log('audit-gear-vocab-drift.tests.js: ' + passed + ' passed, 0 failed');
})().catch((err) => {
  console.error('audit-gear-vocab-drift.tests.js: FAILED — ' + (err && err.message ? err.message : err));
  process.exitCode = 1;
});