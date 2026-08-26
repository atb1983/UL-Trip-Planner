import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCompanionReadiness, renderCompanionCardHtml } from './TripDialerCompanionCard.mjs';

test('TripDialerCompanionCard: calculates readiness & radar state correctly', () => {
  const draft = { origin: 'Trailhead', startDate: '2028-09-01T08:00:00' };
  const gear = { packed: 2, total: 3 };
  const env = {
    isPluginEnabled: () => true,
    weatherData: { temp: 20 },
    peakWind: 10,
    emergencyContact: { name: 'Alex' },
    hazardsNeedAck: false
  };

  const result = computeCompanionReadiness(draft, gear, env);
  assert.equal(result.pct, 80);
  assert.equal(result.blocker.icon, '🎒');
  assert.equal(result.blocker.label, '2 of 3 gear packed');
  assert.equal(result.pillars.route, true);
  assert.equal(result.pillars.weather, true);
  assert.equal(result.pillars.gear, false);
  assert.equal(result.pillars.pitch, true);
  assert.equal(result.pillars.sos, true);

  const html = renderCompanionCardHtml({ draft, gear, env, departs: '3d left' });
  assert.match(html, /br-card--tripprep/);
  assert.match(html, /br-micro-radar/);
  assert.match(html, /2 of 3 gear packed/);
  assert.match(html, /80% Ready/);
  assert.match(html, /3d left/);
});

test('TripDialerCompanionCard: 100% readiness when all items packed', () => {
  const draft = { origin: 'Trailhead', startDate: '2028-09-01T08:00:00' };
  const gear = { packed: 3, total: 3 };
  const env = {
    isPluginEnabled: () => true,
    weatherData: { temp: 20 },
    peakWind: 10,
    emergencyContact: { name: 'Alex' },
    hazardsNeedAck: false
  };

  const result = computeCompanionReadiness(draft, gear, env);
  assert.equal(result.pct, 100);
  assert.equal(result.blocker, null);

  const html = renderCompanionCardHtml({ draft, gear, env, departs: 'Today' });
  assert.match(html, /100% Ready/);
  assert.match(html, /No blockers — ready to depart/);
});
