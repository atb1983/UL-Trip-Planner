/**
 * AchievementsConsumerContract.tests.js
 *
 * Structural regression checks for the achievement source-of-truth boundary.
 * The repository owns enriched badge rows; compact/full/Stats/rail consumers
 * must not reintroduce local metadata or threshold tables.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const files = {
  repository: read('src/repositories/AchievementRepository.mjs'),
  compact: read('src/views/widgets/AchievementsWidget.mjs'),
  full: read('src/views/widgets/AchievementsFullWidget.mjs'),
  stats: read('src/panels/StatsPanel.mjs'),
  achievements: read('src/panels/AchievementsPanel.mjs'),
  rail: read('src/shell/chrome/RailMounts.mjs')
};

const checks = [
  [files.repository.includes('BADGE_METADATA') && files.repository.includes('BADGE_THRESHOLDS'), 'repository exports canonical metadata and thresholds'],
  [files.repository.includes('name: badge.name || badge.id') && !files.repository.includes('var badgeNames ='), 'notification copy uses canonical badge rows'],
  [files.compact.includes('var t = b.threshold;') && !files.compact.includes('THRESHOLDS['), 'compact widget reads row thresholds'],
  [files.full.includes('AchievementRepository.getAll') && !files.full.includes('var BADGE_META'), 'full widget reads repository rows without a local metadata map'],
  [files.achievements.includes('Array.isArray(achievementSnapshot)') && !files.achievements.includes('var BADGE_META') && !files.achievements.includes('var THRESHOLDS'), 'AchievementsPanel uses one repository snapshot without local maps'],
  [files.stats.includes('_readAchievements') === false, 'StatsPanel no longer reads the achievements repository (stats-only after the lifetime split)'],
  [files.rail.includes('AchievementRepository.getAll') && files.rail.includes('getDefinitions'), 'rail uses repository rows with definitions fallback'],
  [files.compact.includes('AchievementsWidget.tests.js'), 'compact widget keeps a dedicated regression test'],
];

let failed = 0;
for (const [ok, message] of checks) {
  if (ok) console.log('PASS: ' + message);
  else { failed++; console.error('FAIL: ' + message); }
}
console.log('Achievements consumer contract: ' + (checks.length - failed) + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);
