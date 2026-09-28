// Mutation proof for the SIBLING half of audit:gear-parity: run the real sweep
// against a pre-fix copy of the panel and require the owned-row check to FAIL
// (post-fix: 0 disagreements; pre-fix: the owned rows the optimizer never
// answers with / never lists).
//   usage: node .freebuff/sibling-mutation.mjs <panel-file-in-src/panels>
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { loadPanelHarness, buildScenarios, panelAnswersFor, loadPackSurface,
  packPackedNamesFor, compareScenario } from '../scripts/audit-gear-parity.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { GearKit: GK } = await import(pathToFileURL(join(ROOT, 'src', 'services', 'GearKit.mjs')).href);
const { GearTaxonomy } = await import(pathToFileURL(join(ROOT, 'src', 'services', 'GearTaxonomy.mjs')).href);
const probe = GK.strategyPlan('recommended', {
  tempKey: GK.bandForTemp(16), activity: 'all', shape: 'overnight', weather: 'clear',
});
const categories = GearTaxonomy.ORDER.slice().filter((c) => !!probe.categories[c]);

const panelFile = process.argv[2] || 'GearOptimizerPanel.mjs';
const H = loadPanelHarness();
const sb = loadPackSurface();
let ownedCompared = 0, notAnswered = 0, notInSummary = 0, badScenarios = 0;
const examples = [];
for (const s of buildScenarios(categories)) {
  if (s.mode !== 'recommended') continue;
  const a = panelAnswersFor(H, s, panelFile);
  const owned = packPackedNamesFor(sb, s, true);
  if (!owned.length) continue;
  ownedCompared += owned.length;
  const r = compareScenario({ packOwned: owned, packPacked: owned, packPlanNames: owned,
    panelAnswerNames: a.answerNames, summaryNames: a.summaryNames, siblingExempt: false });
  if (r.packNotAnswered.length || r.packNotInSummary.length) {
    badScenarios++;
    notAnswered += r.packNotAnswered.length;
    notInSummary += r.packNotInSummary.length;
    if (examples.length < 3) {
      examples.push(`${s.cat} · ${s.shape} · ${s.temp}°C · ${s.weather.key}: missing=${JSON.stringify(r.packNotAnswered)} notInSummary=${JSON.stringify(r.packNotInSummary)}`);
    }
  }
}
console.log(`panel=${panelFile} owned rows compared=${ownedCompared} not-answered=${notAnswered} not-in-summary=${notInSummary} bad scenarios=${badScenarios}`);
for (const e of examples) console.log('  · ' + e);
process.exit(notAnswered || notInSummary ? 1 : 0);
