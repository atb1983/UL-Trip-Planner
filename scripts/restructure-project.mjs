import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

// Patch server/build-legacy-pipeline.js to quote keys in FRAGMENT_REPLACEMENTS before doing renames
const pipelinePath = path.join(projectRoot, 'server/build-legacy-pipeline.js');
if (fs.existsSync(pipelinePath)) {
  let content = fs.readFileSync(pipelinePath, 'utf8');
  content = content.replace('  Component_LogicTuner:', "  'Component_LogicTuner':");
  content = content.replace('  Component_AllGearManager:', "  'Component_AllGearManager':");
  content = content.replace('  Component_MapView:', "  'Component_MapView':");
  fs.writeFileSync(pipelinePath, content, 'utf8');
  console.log('Successfully quoted FRAGMENT_REPLACEMENTS keys in build pipeline!');
}

// 1. Initial file mapping
const FILE_MAP = {
  // Views
  'src/views/AstroEventsDialog.html': 'src/views/AstroEventsDialog.html',
  'src/views/LunarPhaseDialog.html': 'src/views/LunarPhaseDialog.html',
  'src/views/DialogSavedLocation.html': 'src/views/DialogSavedLocation.html',
  'src/views/Landing.html': 'src/views/Landing.html',
  'src/views/SocialShareCard.html': 'src/views/SocialShareCard.html',
  'src/views/Terms.html': 'src/views/Terms.html',
  'src/views/TripMainView.html': 'src/views/TripMainView.html',
  'src/views/index-shell.html': 'src/views/index-shell.html',
  'src/views/EnvironmentView.html': 'src/views/EnvironmentView.html',
  'src/views/JournalView.html': 'src/views/JournalView.html',
  'src/views/PackingView.html': 'src/views/PackingView.html',
  'src/views/ResultDisplayView.html': 'src/views/ResultDisplayView.html',
  'src/views/SituationReportView.mjs': 'src/views/SituationReportView.mjs',
  'src/views/SkyTimelineUI.mjs': 'src/views/SkyTimelineUI.mjs',

  // Controllers
  'src/controllers/ModalsController.html': 'src/controllers/ModalsController.html',
  'src/controllers/NavigationController.html': 'src/controllers/NavigationController.html',
  'src/controllers/QuickEditorsController.html': 'src/controllers/QuickEditorsController.html',
  'src/controllers/UIInteractionController.html': 'src/controllers/UIInteractionController.html',
  'src/controllers/SystemController.html': 'src/controllers/SystemController.html',

  // Repositories
  'src/repositories/FavoritePlacesRepository.mjs': 'src/repositories/FavoritePlacesRepository.mjs',
  'src/repositories/GearRepository.mjs': 'src/repositories/GearRepository.mjs',
  'src/repositories/TripLogsRepository.mjs': 'src/repositories/TripLogsRepository.mjs',

  // Styles
  'src/styles/Styles.html': 'src/styles/Styles.html',
  'src/styles/StylesBriefing.html': 'src/styles/StylesBriefing.html',
  'src/styles/StylesEnvTactics.html': 'src/styles/StylesEnvTactics.html',

  // Utils
  'src/utils/Config.mjs': 'src/utils/Config.mjs',
  'src/utils/Theme.mjs': 'src/utils/Theme.mjs',
  'src/utils/Typography.mjs': 'src/utils/Typography.mjs',
  'src/utils/EnvironmentUtils.mjs': 'src/utils/EnvironmentUtils.mjs',
  'src/utils/GearDataImporter.html': 'src/utils/GearDataImporter.html',
  'src/utils/ClientUtils.html': 'src/utils/ClientUtils.html',
  'src/utils/Tooltips.html': 'src/utils/Tooltips.html',
  'src/utils/AnimationEffects.html': 'src/utils/AnimationEffects.html',
  'src/utils/GlobalCore.html': 'src/utils/GlobalCore.html',
  'src/utils/GlobalJournal.html': 'src/utils/GlobalJournal.html',
  'src/utils/GlobalPdf.html': 'src/utils/GlobalPdf.html',
  'src/utils/GlobalPreferences.html': 'src/utils/GlobalPreferences.html',
  'src/utils/GlobalRoster.html': 'src/utils/GlobalRoster.html',
  'src/utils/UiRenderers.html': 'src/utils/UiRenderers.html',

  // Services
  'src/services/AstroEvaluator.mjs': 'src/services/AstroEvaluator.mjs',
  'src/services/AstroEventsService.mjs': 'src/services/AstroEventsService.mjs',
  'src/services/GearLogicService.mjs': 'src/services/GearLogicService.mjs',
  'src/services/PdfService.mjs': 'src/services/PdfService.mjs',
  'src/services/JournalService.mjs': 'src/services/JournalService.mjs',
  'src/services/LogisticsEvaluator.mjs': 'src/services/LogisticsEvaluator.mjs',
  'src/services/MissionPlanner.mjs': 'src/services/MissionPlanner.mjs',
  'src/services/MissionWindowService.mjs': 'src/services/MissionWindowService.mjs',
  'src/services/MissionWindowServiceTests.js': 'src/services/MissionWindowServiceTests.js',
  'src/services/NutritionService.mjs': 'src/services/NutritionService.mjs',
  'src/services/PayloadOptimizationService.mjs': 'src/services/PayloadOptimizationService.mjs',
  'src/services/TacticalWindowEvaluator.mjs': 'src/services/TacticalWindowEvaluator.mjs',
  'src/services/VisualizationService.mjs': 'src/services/VisualizationService.mjs',
  'src/services/WarningService.mjs': 'src/services/WarningService.mjs',
  'src/services/WeatherCoordinator.mjs': 'src/services/WeatherCoordinator.mjs',
  'src/services/WeatherProcessingService.mjs': 'src/services/WeatherProcessingService.mjs',
  'src/services/WeatherProcessingService.tests.js': 'src/services/WeatherProcessingService.tests.js',
  'src/services/WeatherService.mjs': 'src/services/WeatherService.mjs',
  'src/services/WindowNetworkMonitorService.mjs': 'src/services/WindowNetworkMonitorService.mjs',
  'src/services/WindowNetworkMonitorService.tests.js': 'src/services/WindowNetworkMonitorService.tests.js',

  // Presenters
  'src/presenters/AstroEventsPresenter.mjs': 'src/presenters/AstroEventsPresenter.mjs',
  'src/presenters/LunarPhasePresenter.mjs': 'src/presenters/LunarPhasePresenter.mjs',
  'src/presenters/PluginsPresenter.js': 'src/presenters/PluginsPresenter.js',
  'src/presenters/SavedLocationsPresenter.mjs': 'src/presenters/SavedLocationsPresenter.mjs',
  'src/presenters/SituationReportPresenter.mjs': 'src/presenters/SituationReportPresenter.mjs',
  'src/presenters/SponsorPresenter.mjs': 'src/presenters/SponsorPresenter.mjs',
  'src/presenters/SponsorPresenter.tests.js': 'src/presenters/SponsorPresenter.tests.js',

  // Components
  'src/components/GearLogicManagerComponent.mjs': 'src/components/GearLogicManagerComponent.mjs',
  'src/components/MissionResultsStepper.html': 'src/components/MissionResultsStepper.html',

  // Folder roots
  'Auth': 'src/auth',
  'Onboarding': 'src/onboarding',
  'Component_LogicTuner': 'src/components/logicTuner'
};

// Scan root directory for Component_*.html and Tab_*.html files
const rootFiles = fs.readdirSync(projectRoot);
for (const file of rootFiles) {
  if (file.startsWith('Component_') && file.endsWith('.html') && file !== 'Component_LogicTuner') {
    const stripped = file.substring('Component_'.length);
    FILE_MAP[file] = 'src/components/' + stripped;
  } else if (file.startsWith('Tab_') && file.endsWith('.html')) {
    FILE_MAP[file] = 'src/components/' + file;
  }
}

// Function to recursively scan directories and build sub-file mapping
function scanFolder(dir) {
  const fullPath = path.join(projectRoot, dir);
  if (!fs.existsSync(fullPath)) return;
  const items = fs.readdirSync(fullPath);
  for (const item of items) {
    const relItemPath = path.join(dir, item).replace(/\\/g, '/');
    const fullItemPath = path.join(fullPath, item);
    const stat = fs.statSync(fullItemPath);
    if (stat.isDirectory()) {
      scanFolder(relItemPath);
    } else {
      // Find destination root
      const destDir = FILE_MAP[dir];
      if (destDir) {
        // Special case: Component_LogicTuner prefix stripping
        let destItemName = item;
        if (dir === 'Component_LogicTuner') {
          if (item === 'Component_LogicTuner.html') destItemName = 'logicTuner.html';
          if (item === 'Component_LogicTunerModal.html') destItemName = 'logicTunerModal.html';
        }
        FILE_MAP[relItemPath] = path.join(destDir, destItemName).replace(/\\/g, '/');
      }
    }
  }
}

// Populate mappings for sub-files in folders
scanFolder('Auth');
scanFolder('Onboarding');
scanFolder('Component_LogicTuner');

console.log('Total files/folders mapped:', Object.keys(FILE_MAP).length);

// Helper to resolve relative path imports relative to old file root
function resolveProjPath(fromFile, relPath) {
  const dir = path.dirname(fromFile);
  const resolved = path.normalize(path.join(dir, relPath));
  return resolved.replace(/\\/g, '/');
}

// Sort FILE_MAP keys by length descending to prevent sub-string double replacements
const sortedFileMapKeys = Object.keys(FILE_MAP).sort((a, b) => b.length - a.length);

// 2. Perform the physical directory creation and file moving
const movedFiles = [];
for (const src of sortedFileMapKeys) {
  const dest = FILE_MAP[src];
  const fullSrc = path.join(projectRoot, src);
  const fullDest = path.join(projectRoot, dest);

  if (fs.existsSync(fullSrc)) {
    fs.mkdirSync(path.dirname(fullDest), { recursive: true });
    const stat = fs.statSync(fullSrc);
    if (stat.isDirectory()) {
      continue;
    } else {
      fs.copyFileSync(fullSrc, fullDest);
      fs.unlinkSync(fullSrc);
      movedFiles.push({ src, dest });
    }
  }
}

// Clean up empty directories
const dirsToRemove = ['Auth', 'Onboarding', 'Component_LogicTuner'];
for (const dir of dirsToRemove) {
  const fullDir = path.join(projectRoot, dir);
  if (fs.existsSync(fullDir)) {
    fs.rmSync(fullDir, { recursive: true, force: true });
  }
}

console.log(`Physically moved ${movedFiles.length} files.`);

// 3. Update references across all files in the repository
const INCLUDE_MAP = {};
for (const [src, dest] of Object.entries(FILE_MAP)) {
  if (src.endsWith('.html')) {
    const oldKey = src.replace(/\.html$/, '');
    const newKey = dest.replace(/\.html$/, '');
    INCLUDE_MAP[oldKey] = newKey;
  }
}

// Sort INCLUDE_MAP keys by length descending
const sortedIncludeMapKeys = Object.keys(INCLUDE_MAP).sort((a, b) => b.length - a.length);

// Walk folder and find all files to process
function getFilesToProcess(dir, fileList = []) {
  const items = fs.readdirSync(dir);
  for (const item of items) {
    if (['node_modules', '.git', 'public', '.build-cache', 'artifacts'].includes(item)) continue;
    const fullPath = path.join(dir, item);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      getFilesToProcess(fullPath, fileList);
    } else {
      if (['.html', '.js', '.mjs', '.json', '.json5', '.css', '.mjs', '.txt'].includes(path.extname(item))) {
        fileList.push(fullPath);
      }
    }
  }
  return fileList;
}

const allFiles = getFilesToProcess(projectRoot);
console.log(`Processing references in ${allFiles.length} files...`);

function escapeRegex(str) {
  return str.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
}

for (const file of allFiles) {
  const relPath = path.relative(projectRoot, file).replace(/\\/g, '/');
  let content = fs.readFileSync(file, 'utf8');
  let newContent = content;

  // A. Replace include() references (HTML includes)
  for (const oldKey of sortedIncludeMapKeys) {
    const newKey = INCLUDE_MAP[oldKey];
    const oldKeyEscaped = escapeRegex(oldKey);
    const includeRegexSingle = new RegExp(`include\\('${oldKeyEscaped}'\\)`, 'g');
    const includeRegexDouble = new RegExp(`include\\("${oldKeyEscaped}"\\)`, 'g');
    newContent = newContent.replace(includeRegexSingle, `include('${newKey}')`);
    newContent = newContent.replace(includeRegexDouble, `include("${newKey}")`);
  }

  // B. Generic exact replacements for moved files/paths (for scripts, config, packages, etc.)
  // We use negative lookbehind to ensure we don't double-replace destinations that have already been mapped!
  for (const src of sortedFileMapKeys) {
    const dest = FILE_MAP[src];
    if (src.length < 5) continue;

    const isFolder = ['Auth', 'Onboarding', 'Component_LogicTuner'].includes(src);
    if (isFolder) {
      const prefix = dest.replace(src, '');
      const regexPattern = new RegExp(`(?<!${escapeRegex(prefix)})${escapeRegex(src)}\\/`, 'g');
      newContent = newContent.replace(regexPattern, dest + '/');
    } else {
      const prefix = dest.replace(src, '');
      const regexPattern = new RegExp(`(?<!${escapeRegex(prefix)})${escapeRegex(src)}`, 'g');
      newContent = newContent.replace(regexPattern, dest);
    }
  }

  // C. Custom replacements for split-path arguments in tests
  newContent = newContent.replace(/'Onboarding',\s*'Client_Onboarding.html'/g, "'src', 'controllers', 'DashboardController.html'");

  // D. Replace ESM relative imports
  // We run this AFTER generic replacements so that any absolute references generated by step B are properly
  // recalculated into correct relative paths!
  const oldPathMatch = Object.entries(FILE_MAP).find(([oldP, newP]) => newP === relPath);
  const oldPath = oldPathMatch ? oldPathMatch[0] : relPath;
  const newPath = relPath;

  const importRegex = /(import|export)\s+(.*?)\s+from\s+['"](\.\.?\/.*?)['"]/g;
  const dynamicImportRegex = /import\(['"](\.\.?\/.*?)['"]\)/g;

  newContent = newContent.replace(importRegex, (match, type, imports, importRelPath) => {
    const targetProjPath = resolveProjPath(oldPath, importRelPath);
    const targetNewProjPath = FILE_MAP[targetProjPath] || targetProjPath;
    let newRelPath = path.relative(path.dirname(newPath), targetNewProjPath);
    if (!newRelPath.startsWith('.')) {
      newRelPath = './' + newRelPath;
    }
    newRelPath = newRelPath.replace(/\\/g, '/');
    return `${type} ${imports} from '${newRelPath}'`;
  });

  newContent = newContent.replace(dynamicImportRegex, (match, importRelPath) => {
    const targetProjPath = resolveProjPath(oldPath, importRelPath);
    const targetNewProjPath = FILE_MAP[targetProjPath] || targetProjPath;
    let newRelPath = path.relative(path.dirname(newPath), targetNewProjPath);
    if (!newRelPath.startsWith('.')) {
      newRelPath = './' + newRelPath;
    }
    newRelPath = newRelPath.replace(/\\/g, '/');
    return `import('${newRelPath}')`;
  });

  // E. Phase 112 PR-N: propagate folder renames into path.join(...) arg lists.
  // The earlier pass B handles single-quoted-token references like 'Auth/Login.html'
  // (slash-prefixed) but does NOT match comma-separated args like
  // 'Auth', 'Login.html' (no slash, just a comma between them). That gap
  // caused the login-screens regression: server.js had
  //   fs.readFileSync(path.join(__dirname, '..', 'Auth', 'Login.html'), 'utf8')
  // and pass B's regex (negative lookbehind: no `<prefix>` before Auth\\/, trailing-slash required)
  // did not match 'Auth' as a standalone quoted segment, so the rename
  // to 'src/auth' never propagated to server.js. /login.html returned 500.
  //
  // Fix: for each folder rename in FILE_MAP, find every path.join(...) call
  // and substitute any standalone quoted token equal to the old folder name
  // with the new path as a single quoted token (path.join collapses internal
  // '/' boundaries, so 'src/auth' joins cleanly).
  //
  // What this does NOT handle (deferred):
  //   - Variable references like `const old = 'Auth'; path.join(__dirname, '..', old, ...)`
  //     (out of scope — audit-server-routes.mjs catches these at runtime via
  //     existsSync assertion if the result path is wrong).
  //   - Path tokens longer than just the folder name (e.g. 'Auth/' + 'Login' inside
  //     a single quoted string). Pass B handles those.
  for (const [src, dest] of Object.entries(FILE_MAP)) {
    if (!['Auth', 'Onboarding', 'Component_LogicTuner'].includes(src)) continue;
    if (typeof dest !== 'string') continue;
    const oldSeg = src;
    const newSeg = dest; // e.g. 'src/auth'
    const pathJoinCallRegex = /path\.join\(([^)]*)\)/g;
    const oldTokenRegex = new RegExp(`(['"])(${escapeRegex(oldSeg)})\\1`, 'g');
    newContent = newContent.replace(pathJoinCallRegex, (match, argList) => {
      const rewritten = argList.replace(oldTokenRegex, (m, q) => `${q}${newSeg}${q}`);
      return `path.join(${rewritten})`;
    });
  }

  if (newContent !== content) {
    fs.writeFileSync(file, newContent, 'utf8');
  }
}

// 4. Specifically patch vite.config.mjs to support nested destination folder copies
const viteConfigPath = path.join(projectRoot, 'vite.config.mjs');
if (fs.existsSync(viteConfigPath)) {
  let content = fs.readFileSync(viteConfigPath, 'utf8');
  const target = `    ['src/presenters/PluginsPresenter.js', 'src/utils/Config.mjs', 'src/utils/Theme.mjs'].forEach(file => {
      const src = path.join(projectRoot, file);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(PUBLIC_DIR, file));
    });`;
  const replacement = `    ['src/presenters/PluginsPresenter.js', 'src/utils/Config.mjs', 'src/utils/Theme.mjs'].forEach(file => {
      const src = path.join(projectRoot, file);
      if (fs.existsSync(src)) {
        const dest = path.join(PUBLIC_DIR, file);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
      }
    });`;
  if (content.includes(target)) {
    content = content.replace(target, replacement);
    fs.writeFileSync(viteConfigPath, content, 'utf8');
    console.log('Successfully patched vite.config.mjs copy logic!');
  }
}

console.log('Restructuring reference updates completed successfully!');
