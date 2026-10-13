/**
 * loadmap-no-stripes.spec.mjs — the Pack Load Map must not stripe its own load.
 *
 * THE REPORTED JOURNEY (user report): "the class=glmpack when showing the
 * backpack, the outer layer shows the 3 zones. but it is filled with horizontal
 * lines. so it is difficult to read."
 *
 * WHY THIS IS A BROWSER TEST AND NOT A STRING ASSERTION. The defect is not in the
 * markup — it is in WHERE the paint lands. Two layers carried a 1px repeating
 * gradient and both sat IN FRONT of the gear:
 *
 *   • `.glmpack-slab::before`, the zone's own face, at `CINCH_Z = ITEM_Z + 3`
 *     (three pixels AHEAD of the items);
 *   • `.glmpack-slack`, the front-most layer in the whole scene
 *     (`translateZ(+PACK_D/2)` — the bag's loose front plane).
 *
 * A pseudo-element's background is invisible to `querySelectorAll`, and the
 * distance that makes the stripes land on the labels is a *computed transform*.
 * So the contract is measured where it is true: in a real browser, on the built
 * bundle, from the resolved styles.
 *
 * WHAT IS PINNED
 *   1. In the mode that shows the zones, the ONLY repeating gradient left in the
 *      figure belongs to an item's own conforming-layer texture — a deliberate
 *      per-item shape cue inside its own box, not a filled zone.
 *   2. The slack is an outline: a dotted border and no background at all.
 *   3. The slab's front face keeps its two cinch straps (the compression story
 *      must not go out with the stripes) and no hatch.
 *   4. No repeating gradient crosses an item's own label — the readability claim
 *      itself, measured as paint over the label box rather than argued.
 *
 * The population is EXPLICIT (`{rows}`), which is the same entry point the Gear
 * Optimizer's simulator uses, so this needs no seeded gear universe — the gap
 * that kept the sibling advice-card change at renderer-level evidence only.
 */

import { test, expect } from '@playwright/test';

/** A whole three-band bag: crown, core and base, all non-empty. */
const ROWS = [
  { name: 'Rain Shell', cat: 'Clothing', layer: 'shell', weightG: 320, packZone: 'crown' },
  { name: 'Down Parka', cat: 'Clothing', layer: 'static', weightG: 640, packZone: 'crown' },
  { name: 'Beanie', cat: 'Accessories', layer: 'acc', weightG: 60, packZone: 'crown' },
  { name: 'Sleeping Bag', cat: 'Sleep', layer: 'sleep', weightG: 900, packZone: 'core' },
  { name: 'Insulated Pad', cat: 'Sleep', layer: 'sleep', weightG: 480, packZone: 'core' },
  { name: 'Pillow', cat: 'Sleep', layer: 'acc', weightG: 120, packZone: 'core' },
  { name: 'Tent', cat: 'Shelter', layer: 'shelter', weightG: 1600, packZone: 'base' },
  { name: 'Stakes', cat: 'Shelter', layer: 'shelter', weightG: 180, packZone: 'base' },
  { name: 'Stove', cat: 'Cook & Hydration', layer: 'cook', weightG: 240, packZone: 'base' },
  { name: 'Pot', cat: 'Cook & Hydration', layer: 'cook', weightG: 300, packZone: 'base' },
  { name: 'Water Filter', cat: 'Cook & Hydration', layer: 'hydration', weightG: 90, packZone: 'base' },
  { name: 'First Aid Kit', cat: 'Essentials', layer: 'firstaid', weightG: 120, packZone: 'base' },
  { name: 'Daypack 30L', cat: 'Backpack', layer: 'carry', weightG: 900, packZone: 'base' }
];

/** Open the real dialog with an explicit population and press a mode button. */
async function openLoadMap(page, mode) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.GearLoadMap === 'object', null, { timeout: 60_000 });
  const opened = await page.evaluate((rows) => window.GearLoadMap.open({ rows }), ROWS);
  expect(opened, 'the load map dialog opens').toBe(true);
  await page.waitForSelector('.glmpack', { state: 'attached' });
  if (mode) {
    await page.evaluate((want) => {
      const btn = [].slice.call(document.querySelectorAll('.glm-mode'))
        .filter((b) => b.getAttribute('data-mode') === want)[0];
      if (!btn) throw new Error('no mode button for ' + want);
      btn.click();
    }, mode);
  }
  await page.waitForFunction((want) => {
    const p = document.querySelector('.glmpack');
    return !!p && p.getAttribute('data-mode') === want;
  }, mode, { timeout: 10_000 });
}

/**
 * Every PAINTED element or pseudo that resolves a repeating gradient, with its
 * box.
 *
 * `display:none` does NOT stop `getComputedStyle` from resolving a background,
 * so an unguarded walk reports the hidden `only-inside` subtree as if it were on
 * screen — which is exactly how the OUTSIDE view looked 9 stripes deep on the
 * first run of this probe. The guard is `getClientRects()`, and it prunes the
 * whole subtree: an element with no box means its children have none either.
 */
const STRIPE_PROBE = `(() => {
  const found = [];
  const walk = (el) => {
    if (!el.getClientRects || el.getClientRects().length === 0) return;
    [].forEach.call(el.children || [], walk);
    const s = getComputedStyle(el);
    const self = s.backgroundImage || '';
    const before = getComputedStyle(el, '::before').backgroundImage;
    const after = getComputedStyle(el, '::after').backgroundImage;
    if (/repeating-linear-gradient/.test(self + before + after)) {
      const item = el.closest ? el.closest('.glmpack-item') : null;
      const b = el.getBoundingClientRect();
      found.push({
        cls: String(el.className),
        // data-shape is the ITEM's attribute; the striped plane is its child.
        shape: item ? (item.getAttribute('data-shape') || '') : '',
        where: /repeating-linear-gradient/.test(self) ? 'self' : 'pseudo',
        w: Math.round(b.width), h: Math.round(b.height)
      });
    }
  };
  walk(document.body);
  return found;
})()`;

test.describe('Pack Load Map: no layer in front of the load stripes it', () => {
  test('the zones are not hatched, the slack is an outline, the straps survive', async ({ page }) => {
    await openLoadMap(page, 'inside');

    const slabs = await page.locator('.glmpack-slab').count();
    const slacks = await page.locator('.glmpack-slack').count();
    expect(slabs, 'precondition: three zones are drawn').toBe(3);
    expect(slacks, 'precondition: each zone has its slack panel').toBe(3);

    const probe = await page.evaluate(STRIPE_PROBE);

    // 1. The ONLY repeating gradient left belongs to an item's OWN conforming-
    //    layer texture, inside its own box. Nothing with a zone class may paint a
    //    repeating gradient, on itself or on a pseudo.
    const zoneStripes = probe.filter((f) => /glmpack-(slab|slack|band|shell|guides)/.test(f.cls));
    expect(zoneStripes, 'no zone or shell layer paints a repeating gradient (' + JSON.stringify(zoneStripes) + ')').toEqual([]);
    probe.forEach((f) => {
      expect(f.cls, 'a repeating gradient is only ever an item\\u2019s own fill texture (' + JSON.stringify(f) + ')')
        .toContain('glmpack-plate');
      expect(f.shape, 'and only on a row the layout drew as a conforming LAYER').toBe('fill');
      expect(f.where, 'as a fill of its own box, never a pseudo drawn elsewhere').toBe('self');
    });

    // 2. The slack is an OUTLINE. It is the front-most layer in the scene, so a
    //    fill in it is a fill over the load whatever its pitch.
    const slack = await page.evaluate(() => {
      const el = document.querySelector('.glmpack-slack');
      const s = getComputedStyle(el);
      return { image: s.backgroundImage, colour: s.backgroundColor, border: s.borderStyle };
    });
    expect(slack.image, 'the slack declares no background image').toBe('none');
    expect(slack.colour, 'and no background colour either').toBe('rgba(0, 0, 0, 0)');
    expect(slack.border, 'while the dotted outline — its one mark — stays').toBe('dotted');

    // 3. The slab's front face: the two cinch straps stay, the hatch is gone.
    const slabBefore = await page.evaluate(() => {
      const s = getComputedStyle(document.querySelector('.glmpack-slab'), '::before');
      return { image: s.backgroundImage, opacity: Number(s.opacity) };
    });
    expect(slabBefore.image, 'the slab\\u2019s face paints no repeating gradient').not.toMatch(/repeating/);
    const straps = (slabBefore.image.match(/linear-gradient\(/g) || []).length;
    expect(straps, 'both cinch straps survive — the texture went, the compression did not').toBe(2);
    expect(slabBefore.opacity, 'and they stay the faint marks they were').toBeGreaterThan(0);

    // 4. THE REACH OF EVERY REMAINING STRIPE, measured rather than argued: one
    //    striped plane per conforming-layer item, each STRICTLY inside the item
    //    box that owns it. So a stripe cannot reach the zone background, a band
    //    caption or a neighbouring item — the three places the report found them.
    const plates = await page.evaluate(() => {
      const out = [].slice.call(document.querySelectorAll('.glmpack-item[data-shape="fill"] .glmpack-plate'))
        .map((plate) => {
          const p = plate.getBoundingClientRect();
          const it = plate.closest('.glmpack-item').getBoundingClientRect();
          return {
            inside: p.left >= it.left - 1 && p.right <= it.right + 1 &&
              p.top >= it.top - 1 && p.bottom <= it.bottom + 1,
            w: Math.round(p.width), h: Math.round(p.height)
          };
        });
      return out;
    });
    expect(plates.length, 'precondition: the population draws a conforming layer').toBeGreaterThan(0);
    expect(plates.every((p) => p.inside),
      'every striped plane stays inside its own item box (' + JSON.stringify(plates) + ')').toBe(true);
    expect(probe.length, 'and the striped planes ARE those items\u2019 plates — nothing else stripes').toBe(plates.length);
  });

  test('the OUTSIDE view is unaffected — the zones are not drawn there at all', async ({ page }) => {
    await openLoadMap(page, 'outside');
    const probe = await page.evaluate(STRIPE_PROBE);
    expect(probe, 'the backpack view paints no repeating gradient either').toEqual([]);
    const hidden = await page.evaluate(() => {
      const zones = document.querySelector('.glmpack-bands');
      return zones ? getComputedStyle(zones).display : 'absent';
    });
    expect(hidden, 'the zones belong to the inside view').toBe('none');
  });

  /**
   * THE THREE ZONES THAT USED TO BE STRUCTURALLY EMPTY.
   *
   * THE REPORTED JOURNEY (user report): "we don't seem to pack anything to the
   * belt, lid, outside or belt." Lid, Belt and Outside all read "Nothing packed
   * in this zone." while Side had an item, because those three zones had no
   * taxonomy entry \u2014 and no catalogue ships a `packZone`, so nothing ever
   * reached them.
   *
   * The population below declares NO `packZone`: every placement is the table's
   * own answer. That is the contract \u2014 a map, a first-aid kit and a headlamp
   * have to reach the LID from their TYPE, or the user has to set a field on
   * every item before the pocket exists. The belt is the deliberate exception,
   * and the last two assertions are what keeps it honest.
   */
  test('the lid and outside fill from the item type; the belt says why it cannot', async ({ page }) => {
    const DERIVED = [
      { name: 'Tent 2P', cat: 'Shelter', layer: 'tent', weightG: 1800 },
      { name: 'Map & Compass', cat: 'Essentials', layer: 'nav', weightG: 85 },
      { name: 'First Aid Kit', cat: 'Essentials', layer: 'first', weightG: 120 },
      { name: 'Headlamp', cat: 'Essentials', layer: 'light', weightG: 60 },
      { name: 'Groundsheet', cat: 'Shelter', layer: 'ground', weightG: 200 },
      { name: 'Collapsible Bottle', cat: 'Cook & Hydration', layer: 'bottle', weightG: 60 }
    ];
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.GearLoadMap === 'object', null, { timeout: 60_000 });
    const opened = await page.evaluate((rows) => window.GearLoadMap.open({ rows }), DERIVED);
    expect(opened, 'the load map dialog opens').toBe(true);
    // `.glmpack-att` is gone: the zone column beside the stage was folded INTO
    // the bag, and each zone now carries its own item chips in its `edge`
    // direction (`.glmpack-attfig-cl[data-att]`). The chip itself is the same
    // control the column drew — same class, same `data-row` — so only the
    // container moved. The spec was waiting on the old container and timed out
    // on a component that had been working.
    await page.waitForSelector('.glmpack-attfig-cl[data-att]', { state: 'attached' });

    const att = await page.evaluate(() => {
      const out = {};
      // ACCUMULATE across a zone's figures, never last-wins. A zone can render
      // more than one figure — `side` draws both a left and a right edge — and
      // the side WITHOUT items is empty, so assigning by key meant the empty
      // half silently overwrote the half holding the bottle.
      [].forEach.call(document.querySelectorAll('.glmpack-attfig-cl[data-att]'), (card) => {
        const z = card.getAttribute('data-att');
        if (!out[z]) {
          out[z] = {
            chips: [],
            figures: 0,
            note: '',
            sum: '',
          };
        }
        out[z].figures++;
        [].forEach.call(card.querySelectorAll('.glmpack-chip'), (c) => {
          out[z].chips.push(c.getAttribute('data-row'));
        });
        // The head pill and the note are the zone's own, and live on whichever
        // figure carries them.
        if (!out[z].note) {
          out[z].note = (card.querySelector('.glmpack-att-note') || {}).textContent || '';
        }
        if (!out[z].sum) {
          out[z].sum = (card.querySelector('.glmpack-att-sum') || {}).textContent || '';
        }
      });
      Object.keys(out).forEach((z) => { out[z].chips.sort(); });
      return out;
    });
    // Side draws BOTH edges, and only one of them carries items — so this also
    // pins that the two halves are one zone, not two zones that happen to share
    // an id.
    expect(att.side.figures, 'the side zone draws its two edges as one zone').toBeGreaterThan(1);

    // Lid: all three reach it from their TYPE alone, with no packZone declared.
    expect(att.lid.chips, 'a map, a first-aid kit and a headlamp all derive to the LID')
      .toEqual(['First Aid Kit', 'Headlamp', 'Map & Compass']);
    expect(att.lid.note, 'so the lid prints no empty note at all').toBe('');
    expect(att.lid.sum, 'and it states its own weight instead of an em dash').toMatch(/\d+\s*g/);

    // Outside: a groundsheet's PLACE is strapped outside, so it derives there too.
    expect(att.outside.chips, 'a groundsheet derives to OUTSIDE').toEqual(['Groundsheet']);

    // Side: unchanged by any of this, still the bottle at the edge.
    expect(att.side.chips, 'a bottle still derives to SIDE').toEqual(['Collapsible Bottle']);

    // Belt: deliberately MANUAL. Nothing derives to it, and it says WHAT to do
    // rather than reporting the pack as missing an item.
    expect(att.belt.chips, 'the belt stays empty until a user names a zone').toEqual([]);
    expect(att.belt.note, 'and it says WHAT to do, not the generic empty line').toMatch(/set a Pack zone/);
    expect(att.belt.note, 'it does not print the derive-zone empty copy')
      .not.toMatch(/Nothing packed in this zone/);
  });
});
