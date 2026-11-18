/**
 * e2e/trip-designer-route-order.spec.mjs — the route chain reads in travel order.
 * ==============================================================================
 *
 * User request 2026-11: "the way we place the start and destination and then
 * below the intermediate waypoints might be confusing … the last stop would be
 * the destination. We allow to reorder as well. We still need the
 * <div class="td-route-conn"> somewhere."
 *
 * Asserted against the rendered designer, because the defect was a reading
 * order, not a data flow: what the DOM says, in DOM order, is the thing the
 * user sees. Seeded through the real add-stop path so the pills carry the
 * handlers the picker would give them.
 */

import { test, expect } from '@playwright/test';

test.describe('Trip Designer route chain reads in travel order', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    });
    await page.waitForSelector('#tripdesigner-view', { timeout: 20_000 });
    await page.waitForSelector('#td-pill-origin', { timeout: 20_000 });
  });

  test('start, stops, end, road with Add stop — with distance closing the chain', async ({ page }) => {
    const seeded = await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const st = window.__tripDesignerState;
      st.origin = 'Ciudad Real';
      st.originName = 'Ciudad Real';
      st.originLat = 38.98;
      st.originLon = -3.93;
      st.destination = 'Madrid';
      st.destinationName = 'Madrid';
      st.destinationLat = 40.42;
      st.destinationLon = -3.70;
      st.activity = 'hike';
      st.intensity = 'mod';
      st.durationDays = 1;
      st.crew = 'solo';
      st.startDate = '2026-12-01T09:00';
      // Through the real add path: the pills and their handlers are the ones
      // Add stop would produce.
      window.tdAddExtraDestination(canvas);
      window.tdAddExtraDestination(canvas);
      st.destinations = ['Pozuelo de Calatrava', 'Puertollano'];
      st['destination-1Lat'] = 38.59;
      st['destination-1Lon'] = -3.92;
      st['destination-2Lat'] = 38.69;
      st['destination-2Lon'] = -4.11;
      // The hidden inputs are what renumbering reads, so seed them too.
      const pills = canvas.querySelectorAll('#td-extra-dests .td-location-pill-extra');
      pills.forEach((p, i) => {
        const input = p.querySelector('input[type="hidden"]');
        if (input) input.value = st.destinations[i] || '';
      });
      window.tdRenderLocationPills(canvas, st);

      const inputs = canvas.querySelector('#td-route-inputs');
      // The road and the distance live on the route PANEL (one route surface),
      // the pills on the chain above it — so the sequence is read canvas-wide.
      const seq = Array.from(canvas.querySelectorAll(
        '#td-pill-origin, #td-extra-dests .td-location-pill-extra, #td-pill-dest, #td-roadmap-add, .td-route-conn'
      ));
      const stopAt = (cls) => seq.findIndex((n) => String(n.className || '').indexOf('td-location-pill-extra') > -1);
      return {
        seq: seq.map((n) => (n.id || String(n.className || ''))),
        originAt: seq.findIndex((n) => n.id === 'td-pill-origin'),
        firstStopAt: stopAt(),
        addStopAt: seq.findIndex((n) => n.id === 'td-roadmap-add'),
        destAt: seq.findIndex((n) => n.id === 'td-pill-dest'),
        connAt: seq.findIndex((n) => String(n.className || '').indexOf('td-route-conn') > -1),
        shapeInFoot: !!canvas.querySelector('#td-route-panel .td-route-foot #td-route-shape'),
        factsAt: seq.findIndex((n) => String(n.className || '').indexOf('td-route-facts') > -1),
        inputsHidden: !!(inputs && inputs.hidden),
        chainGone: !canvas.querySelector('#td-route-chain'),
        shapeHidden: !!(chain.querySelector('#td-route-shape') || {}).hidden,
        stops: Array.from(canvas.querySelectorAll('#td-extra-dests .td-pill-text')).map((n) => n.textContent),
        legs: (canvas.querySelector('[data-bind="td-route-dist-legs"]') || {}).textContent || '',
      };
    });

    // Travel order, top-down: start → stops → end → the road (whose last node is
    // Add stop) → total.
    expect(seeded.originAt, 'the start opens the chain').toBe(0);
    expect(seeded.firstStopAt, 'stops sit below the start').toBeGreaterThan(seeded.originAt);
    expect(seeded.destAt, 'the end point closes the pill list').toBeGreaterThan(seeded.firstStopAt);
    expect(seeded.addStopAt, 'the road — Add stop included — sits under the end point').toBeGreaterThan(seeded.destAt);
    expect(seeded.connAt, 'the measured length closes the chain').toBeGreaterThan(seeded.addStopAt);
    expect(seeded.shapeInFoot, 'one way / round trip rides the route foot with the distance').toBe(true);
    expect(seeded.shapeHidden, 'and it is offered once there is an end point').toBe(false);
    expect(seeded.stops).toEqual(['Pozuelo de Calatrava', 'Puertollano']);
    expect((seeded.legs.match(/\+/g) || []), 'origin → 2 stops → end is three legs').toHaveLength(2);

    const after = await page.evaluate(() => {
      const canvas = document.getElementById('shell-canvas');
      const st = window.__tripDesignerState;
      const before = canvas.querySelectorAll('#td-extra-dests .td-location-pill-extra');
      const ends = {
        firstUp: !!before[0].querySelector('.td-pill-move--up').hidden,
        lastDown: !!before[1].querySelector('.td-pill-move--down').hidden,
      };
      before[1].querySelector('.td-pill-move--up').click();
      const pills = canvas.querySelectorAll('#td-extra-dests .td-location-pill-extra');
      return {
        ends,
        texts: Array.from(pills).map((p) => p.querySelector('.td-pill-text').textContent),
        state: st.destinations.slice(),
        // Slot 1 must hold the coords that came with the stop now in slot 1.
        coords1: [st['destination-1Lat'], st['destination-1Lon']],
        destAt: canvas.querySelector('#td-pill-dest') ? true : false,
        legs: (canvas.querySelector('[data-bind="td-route-dist-legs"]') || {}).textContent || '',
      };
    });

    expect(after.ends, 'the ends of the list offer no impossible move').toEqual({ firstUp: true, lastDown: true });
    expect(after.texts, 'the swapped stop is where the user put it').toEqual(['Puertollano', 'Pozuelo de Calatrava']);
    expect(after.state).toEqual(['Puertollano', 'Pozuelo de Calatrava']);
    expect(after.coords1, 'a moved stop keeps its own position, not its neighbour\'s').toEqual([38.69, -4.11]);
    expect(after.destAt, 'the end point survives a reorder').toBe(true);
    expect((after.legs.match(/\+/g) || []), 'a reorder does not drop a leg').toHaveLength(2);
  });
});
