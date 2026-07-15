/**
 * JournalService: trip-logging, narrative generation, and external
 * media integrations (Wikipedia / Unsplash).
 *
 * Phase 21c ESM migration — single named export. Bare-identifier reads
 * (TripLogsRepository, globalThis.db, HtmlService) stay on the classic
 * shape for those we still need the shim's HtmlService to bridge.
 *
 * Phase 24 — searchWikipedia / searchUnsplash migrated off
 * server/gas-shim.js entirely:
 *   * UrlFetchApp.fetch → Utils/Net.mjs#httpFetch (sync surface
 *     preserved, so the call sites below don't churn).
 *   * PropertiesService.getScriptProperties().getProperty(...) →
 *     Utils/EnvKey.mjs#getApiKey (per-user key override semantics
 *     match the shim's old getProperty() exactly).
 *
 * generateSocialShareHtml() still uses HtmlService — that surface
 * is retained on globalThis until Phase 1E/1F retires
 * server.js renderTemplate's scriptlet-VM evaluator. See
 * server/migration-plans/renderTemplate-scriptlet-VM.md.
 */
import { getApiKey } from '../../Utils/EnvKey.mjs';
import { httpFetch } from '../../Utils/Net.mjs';
// PR 5 of server/migration-plans/renderTemplate-scriptlet-VM.md:
// server/gas-shim.js was retired, so `HtmlService.createTemplateFromFile`
// is gone. We call `renderTemplate` from server/render-template.mjs
// directly — pass the SocialShareCard templateVars through it.
// ESM-to-ESM import (post-Phase-8b ship-blocker: .js mirror retired + -string suffix dropped):
// server/render-template.mjs is pure ESM (no top-level await). server.js's
// `require('./server/render-template.mjs')` at the top of its
// synchronous boot works because Node 22.12+ added stable `require(esm)`
// interop for synchronous .mjs modules; the leading require is valid at
// top-level sync boot. Our ESM `import { renderTemplate } from './server/
// render-template.mjs'` here reads the same `export { renderTemplate }`
// binding Node set up at ESM-load time.
//
// Load-bearing detail: the explicit `.mjs` extension on BOTH the require
// (server.js) and the import (here) is required — CJS `require` does NOT
// auto-resolve `.mjs` files without Node 22.12+'s `require(esm)`, and
// ESM `import` always requires the extension. Don't strip the `.mjs` in
// future refactors without updating this rationale.
//
// Migration history: ARCHITECTURE.md §10 row 8b + `git log --follow --
// server/render-template.mjs`.
import { renderTemplate } from '../../server/render-template.mjs';

/**
 * JournalService: Encapsulates server-side business logic for trip logging, reporting, and external media integrations.
 */
export const JournalService = {
  // Lazy-loaded repository instance
  _tripLogsRepo: null,

  _getTripLogsRepository() {
    if (!this._tripLogsRepo) {
      this._tripLogsRepo = new TripLogsRepository();
    }
    return this._tripLogsRepo;
  },

  async saveLog(logEntry) {
    try {
      const repo = new TripLogsRepository(globalThis.db);
      // If it's a history entry, remove any previous one to keep only the last
      if (logEntry.isHistory) {
        await repo.deleteMany({ isHistory: true });
      }

      console.log('> [TRIP] JournalService.saveLog — saving trip log to MongoDB...', { isHistory: !!logEntry.isHistory, activity: logEntry.missionParams?.activity });
      const id = await repo.save(logEntry);
      console.log(`> [JOURNAL] Trip log saved successfully. ID: ${id}`);
      return { success: true, id: id };
    } catch (e) {
      console.error(`> [JOURNAL] Failed to save trip log: ${e.message}`);
      return { success: false, error: e.message };
    }
  },

  async getLogs(lastOnly = false) {
    try {
      const repo = new TripLogsRepository(globalThis.db);
      let logs;
      if (lastOnly) {
        const results = await repo.find({ isHistory: true }, { sort: { timestamp: -1 }, limit: 1 });
        logs = results.length > 0 ? results[0] : null;
      } else {
        logs = await repo.getAll();
      }
      const logCount = Array.isArray(logs) ? logs.length : (logs ? 1 : 0);
      console.log(`> [JOURNAL] Retrieved ${logCount} trip logs from database.`);
      return logs;
    } catch (e) {
      console.error(`> [JOURNAL] Failed to fetch trip logs: ${e.message}`);
      return [];
    }
  },

  async deleteLog(index) {
    try {
      const repo = this._getTripLogsRepository();
      const logs = await repo.getAll();

      if (index < 0 || index >= logs.length) {
        console.warn(`> [JOURNAL] Invalid log index: ${index}`);
        return false;
      }

      const logToDelete = logs[index];
      const success = await repo.deleteById(logToDelete._id || logToDelete.id);

      if (success) {
        console.log(`> [JOURNAL] Successfully deleted trip log at index ${index}`);
      } else {
        console.warn(`> [JOURNAL] Failed to delete trip log at index ${index}`);
      }
      return success;
    } catch (e) {
      console.error(`> [JOURNAL] Failed to delete trip log: ${e.message}`);
      return false;
    }
  },

  /**
   * Automatically constructs a readable narrative from structured journal data.
   */
  generateAdventureNarrative(j, r, isLivePreview = false) {
    if (!j || Object.keys(j).length < 2) return isLivePreview ? "Start logging to see your narrative..." : "";

    const parts = [];
    const rData = r || {};

    // 1. Vibe & Experience (Phase 2 entry)
    const vibeMap = {
      'meh': 'was a challenging day of grit 😞',
      'good': 'was a solid, rewarding journey 🙂',
      'epic': 'was an absolute legend of an adventure 🤩'
    };
    if (j.trip) parts.push(`The trip ${vibeMap[j.trip] || 'was a great experience'} 🏞️.`);

    // 2. Weather & Comfort (Phase 3 entry)
    const cond = [];
    if (j.fcst === 'spoton') cond.push("the forecast was exceptionally accurate ✅");
    else if (j.fcst === 'close') cond.push("conditions stayed mostly true to the plan 🌤️");
    else if (j.fcst === 'wrong') cond.push("the elements were more unpredictable than expected ❌");

    if (j.comfort === 'perfect') cond.push("maintaining a perfect temperature 🌡️");
    else if (j.comfort === 'cold') cond.push("pushing through some significant cold 🥶");
    else if (j.comfort === 'hot') cond.push("managing through high-heat exposure 🥵");

    if (cond.length > 0) parts.push(`Atmospherically, ${cond.join(' and ')} 🌬️.`);

    // 3. Technical Performance (Phase 2 entry)
    const tech = [];
    const terrainMap = {
      'easy': 'the route was smooth and fast 🛣️',
      'moderate': 'the terrain offered a balanced challenge 🥾',
      'brutal': 'the terrain was extremely technical and demanding 🧗'
    };
    if (j.terrainRating) tech.push(terrainMap[j.terrainRating]);

    const gearMap = {
      'fail': 'some gear reached its limits ❌',
      'good': 'the equipment proved reliable 🛠️',
      'perfect': 'the gear loadout performed with flawless precision 💎'
    };
    if (j.gearRating) tech.push(gearMap[j.gearRating]);

    if (tech.length > 0) parts.push(`On the technical side, ${tech.join(', while ')} 🗺️.`);

    // 4. Resource & Pack Management
    const resourceMap = {
      'critical': 'I cut it close with water and fuel 💀',
      'ideal': 'hydration and calories were perfectly balanced ✅',
      'excess': 'I finished with a comfortable margin of resources 💧'
    };
    if (j.water || j.food) parts.push(`Regarding sustainment, ${resourceMap[j.water] || 'supplies were adequate'} 🔋.`);

    const weightMap = {
      'heavy': 'a bit heavy 🎒',
      'ideal': 'perfectly balanced ✅',
      'technical': 'lean and efficient ⚡'
    };
    if (j.packPerformanceRating) parts.push(`The pack felt ${weightMap[j.packPerformanceRating]} at the actual weight of ${j.actualWeight || '--'}kg.`);

    // 5. Overnight Logic
    if (rData.duration === 'overnight' && j.sleepQuality) {
      const sleepMap = {
        'fragmented': 'somewhat restless 😵',
        'restorative': 'good 😴',
        'recharged': 'highly restorative 🔋'
      };
      const shelterMap = {
        'compromised': 'some shelter challenges ⚠️',
        'solid': 'a solid setup 🏠',
        'impervious': 'a bomber pitch 🛡️'
      };
      parts.push(`The camp phase featured ${shelterMap[j.shelterPerf] || 'a standard setup'} and ${sleepMap[j.sleepQuality] || 'adequate'} rest 🏕️.`);
    }

    // 6. Movement & Statistics
    if (j.dist || j.dur) {
      parts.push(`Final metrics logged ${j.dist || '--'}km 📏 in approximately ${j.dur || '--'} hours ⏱️.`);
    }

    // 7. Overall Reflection
    const winMap = {
      'learning': 'was a valuable learning experience 🧠',
      'success': 'stands as a clear success ✅',
      'epic': 'was a defining win for the log 🏆'
    };
    if (j.overallReflection) {
      parts.push(`Ultimately, this adventure ${winMap[j.overallReflection] || 'was a great addition to the history'}.`);
    }

    // 8. Goal Achievement
    if (j.goalAchievement) {
      const goalMap = {
        'low': 'fell short of the intended objectives 📉',
        'met': 'perfectly met the mission goals 🎯',
        'exceeded': 'surpassed all planned objectives 🚀'
      };
      parts.push(`In terms of objectives, I ${goalMap[j.goalAchievement]}.`);
    }

    if (j.unexpectedEvents) {
      parts.push(`Note: ${j.unexpectedEvents}`);
    }

    return parts.join('<br><br>');
  },

  /**
   * Generates a short, emoji-rich version of the adventure narrative for social sharing.
   */
  generateShortAdventureNarrative(j, r) {
    if (!j || Object.keys(j).length < 3) return "";

    const emojis = [];
    const phrases = [];
    const rData = r || {};

    // Vibe
    if (j.trip === 'epic') emojis.push('🤩');
    else if (j.trip === 'good') emojis.push('🙂');
    else if (j.trip === 'meh') emojis.push('😞');

    // Weather
    if (j.fcst === 'spoton') emojis.push('✅');
    else if (j.fcst === 'wrong') emojis.push('❌');
    if (j.comfort === 'cold') emojis.push('🥶');
    else if (j.comfort === 'hot') emojis.push('🥵');

    // Terrain
    if (j.terrainRating === 'brutal') emojis.push('🧗');
    else if (j.terrainRating === 'easy') emojis.push('🛣️');

    // Gear
    if (j.gearRating === 'perfect') emojis.push('💎');
    else if (j.gearRating === 'fail') emojis.push('❌');

    // Pack Weight
    if (j.packPerformanceRating === 'heavy') emojis.push('🎒');
    else if (j.packPerformanceRating === 'technical') emojis.push('⚡');

    // Water/Food
    if (j.water === 'critical' || j.food === 'hungry') emojis.push('💀');

    // Overnight
    if (rData.duration === 'overnight' && j.sleepQuality === 'fragmented') emojis.push('😵');

    // Overall Win
    if (j.overallReflection === 'epic') emojis.push('🏆');
    else if (j.overallReflection === 'learning') emojis.push('🧠');

    // Add tags to the narrative if available
    if (j.tags && j.tags.length > 0) {
      emojis.push(...j.tags.map(tag => tag.replace('#', ''))); // Remove '#' for emoji representation
    }

    // Main phrase
    let mainPhrase = `My adventure to ${rData.weather?.location || 'the wild'} was a ${j.trip || 'unique'} experience!`;
    if (j.title && j.title.length > 0) mainPhrase = `"${j.title}"`;

    phrases.push(mainPhrase);
    if (j.dist) phrases.push(`${j.dist}km 📏`);
    if (j.actualWeight) phrases.push(`${j.actualWeight}kg ⚖️`);

    return `${emojis.join('')} ${phrases.join(' • ')} #ULAdventurePlanner`;
  },

  /**
   * Wikipedia Search proxy.
   * Phase 24: UrlFetchApp.fetch → httpFetch (Utils/Net.mjs). Sync
   * surface preserved ({getResponseCode, getContentText} intact).
   */
  searchWikipedia(query) {
    try {
      const encodedQuery = encodeURIComponent(query);
      const url = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodedQuery}&limit=1&format=json`;
      const response = httpFetch(url, { muteHttpExceptions: true });
      const data = JSON.parse(response.getContentText());
      if (data && data[3] && data[3].length > 0) return data[3][0];
    } catch (e) { console.error("Wikipedia search failed: " + e.message); }
    return "";
  },

  /**
   * Unsplash Search proxy.
   * Phase 24: getApiKey('UNSPLASH_KEY') (Utils/EnvKey.mjs) replaces
   * PropertiesService.getScriptProperties().getProperty('UNSPLASH_KEY').
   * httpFetch (Utils/Net.mjs) replaces UrlFetchApp.fetch. Same sync
   * surface, identical error shape.
   */
  searchUnsplash(query) {
    const unsplashKey = getApiKey("UNSPLASH_KEY");
    if (!unsplashKey) return "";
    try { // No change here
      const encodedQuery = encodeURIComponent(query);
      const url = `https://api.unsplash.com/search/photos?query=${encodedQuery}&per_page=1&client_id=${unsplashKey}`;
      const response = httpFetch(url, { muteHttpExceptions: true });
      const data = JSON.parse(response.getContentText());
      if (data && data.results && data.results.length > 0) return data.results[0].urls.regular;
    } catch (e) { console.error("Unsplash search failed: " + e.message); }
    return "";
  },

  /**
   * Generates an HTML string for a social share card.
   *
   * STILL USES HtmlService. The trim target for Phase 1E/1F
   * (server/migration-plans/renderTemplate-scriptlet-VM.md) will
   * replace this with a small direct render-helper so that even
   * HtmlService can be removed. src/views/SocialShareCard.html has a
   * `<? var tagList = tags.split(' '); for ... ?>` loop that vm.runInContext
   * currently evaluates against the context; that's why this method
   * itself can't trivially be ported to a plain `replace()` until the
   * template is restructured or the render helper supports scoped
   * for-loop blocks.
   *
   * @param {Object} journalData - The current journal draft.
   * @param {Object} missionData - The last mission result.
   * @returns {string} HTML content for the social share card.
   */
  generateSocialShareHtml(journalData, missionData) {
    const j = journalData || {};
    const r = missionData || {};

    const loc = r.weather?.location || r.cityInput || "The Wild";
    const date = new Date(r.timestamp || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const title = j.title || `${r.activity || 'Adventure'} in ${loc}`;
    const photoUrl = j.photoUrl || 'https://images.unsplash.com/photo-1501785888041-af3ba6f60060?auto=format&fit=crop&w=600&q=80'; // Default image if none uploaded

    const score = r.briefing?.score?.value || 'N/A';
    const scoreColor = r.briefing?.score?.color || '#3498db';
    const weight = r.weight || 'N/A';
    const distance = j.dist || 'N/A';
    const duration = r.duration || 'N/A';
    const tags = (j.tags && j.tags.length > 0) ? j.tags.join(' ') : '#Adventure';

    // PR 3 / Step C of the renderTemplate migration. Pre-compute the
    // tags HTML so src/views/SocialShareCard.html's loop block + script block can
    // be deleted (render-template.mjs follows GAS-marker semantics
    // and only resolves `<?!= ... ?>` / `<?= ... ?>` markers — not the
    // plain `<? var … ?>` script blocks the old template used). Matches
    // the previous loop's inline `<span><?= tagList[i] ?></span>` output
    // byte-for-byte: 10-space indent, per-line HTML auto-escape, empty
    // entries (e.g. double spaces) filtered out.
    const tagsArr = tags.split(' ').filter(Boolean);
    const escapeHtml = (s) => String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const tagsHtml = tagsArr.map(t => `          <span class="tag">${escapeHtml(t)}</span>`).join('\n');

    // PR 5 / Step D: server/gas-shim.js was retired. The legacy
    // HtmlService.createTemplateFromFile + Proxy-based template.evaluate()
    // dance is gone. We call `renderTemplate('SocialShareCard', {…})`
    // directly. src/views/SocialShareCard.html has only `<?= ?>` (auto-escape) and
    // `<?!= tagsHtml ?>` (force-print) markers after PR 3 — no include
    // directives, no loop blocks — so the marker-only renderTemplate
    // handles it cleanly. `tagsHtml` is set as a force-print marker so
    // its pre-rendered HTML lands exactly as built above; everything
    // else is auto-escaped.
    return renderTemplate('SocialShareCard', {
      photoUrl,
      title,
      location: loc,
      date,
      score,
      scoreColor,
      weight,
      distance,
      duration,
      tags,
      tagsHtml,
    });
  },
};
