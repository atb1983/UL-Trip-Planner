/**
 * src/repositories/GearRepository.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 4: GAS-to-Express migration — gear-storage layer conversion.
 *
 * Replaces GearRepository.js's "through UrlFetchApp → gas-shim
 * localMongoInterceptor → scripts/query-db.js" chain with a direct
 * Node-MongoDB call. Replaces CacheService.getScriptCache() with an
 * in-process Map. Replaces the dead GoogleSheetsGearRepository class
 * (DATA_SOURCE is hardcoded to 'MONGODB' — the Sheets branch was never
 * reachable in production). Exposes async methods, which forces callers
 * in AppGlobals.js / GearLogicService.js / MissionPlanner.js to await.
 *
 * Public API (async, returned shape unchanged from the legacy version):
 *   • getClothingValues() / getSleepValues() / getMasterGearValues()
 *   • fetchClothingGear(act, tmp, mode, key, overrides)
 *   • fetchSleepGear(mode, tmp, key, overrides)
 *   • getSyncedGearNames()
 *   • getGearLibraryFull()
 *   • getClothingAlternatives(activity, gearCategoryKey)
 *   • saveCustomItem(item) — write
 *   • modifyGearItem(name, action) — write
 *   • addGearItem(item) — write
 *   • editGearItem(originalName, updatedItem) — write
 *   • bulkModifyGear(names, action) — write
 *   • seedCategory(name, rows) — write
 *
 * Constructor: `new GearRepository(db, userId)`.
 *   • db: the live `Db` from server.js's `client.db(dbName)` — exclusive
 *     write+read access to the 'sheets' collection.
 *   • userId: scopes every read/write so a user sees only their own
 *     gear (the legacy interceptor passed `currentUserRef.value.id`).
 *
 * Why async over sync: the Node MongoDB driver is async-only. We
 * embrace that — server.js's `/api/rpc` dispatcher already
 * `await`s handlers, so making GearRepository's methods `async` does
 * not require any dispatcher change.
 *
 * Cache: `Utils/Cache.mjs#createTtlCache()` instance keyed by
 * `${userId}::${sheetName}`. TTL 1 hour (matches the legacy
 * `cache.put(key, ..., 3600)`). On a Mongo write we invalidate via
 * `_cacheRemove(key)` which delegates to the underlying `Map.delete()`
 * exposed by createTtlCache. Phase 25 migration off the hand-rolled
 * `Map<key, {updatedAt, values, expiry}>` (lines 60-81 pre-PR-Z).
 */
import { SLEEP_MODE_ULTRALIGHT, SLEEP_MODE_COMFORT } from '../utils/Config.mjs';
import { createTtlCache } from '../../Utils/Cache.mjs';
// PR-R1.8: the effective userId prefers the AsyncLocalStorage request
// context (server/user-context.js) so concurrent requests can never
// observe each other's user through the shared boot-time instance's
// `this.userId` field. `this.userId` remains a constructor/fallback value
// for boot-time and unscoped callers.
import { getCurrentUserId } from '../../Utils/UserContext.mjs';

const COLLECTION = 'sheets';
const SHEETS = {
  CLOTHING: 'Clothing & Activities',
    SLEEP: 'Sleep',
  MASTER_GEAR: 'Master Gear'
};
const CACHE_TTL_SEC = 3600;

let gearRulesFetchCounter = 0;

export default class GearRepository {
  constructor(db, userId = '') {
    if (!db) throw new Error('GearRepository requires a live Mongo db instance');
    this.db = db;
    this.userId = userId;
    this.collection = db.collection(COLLECTION);
    this._cache = createTtlCache();
    // Phase 129 PR-N — boot-log line. Emitted on the FIRST repository
    // instance (server boot). The constructor is called once by
    // server.js's startServer() block, so a single log per boot is
    // what we want — not a per-RPC log. A per-RPC cache hit/miss log
    // would explode the console (gear reads are high-frequency).
    if (typeof globalThis !== 'undefined' && typeof globalThis.__bootLog === 'function') {
      globalThis.__bootLog('CACHE', 'GearRepository ready (TTL 3600s, userId-scoped, sheets collection)');
    }
  }

  // ── Cache helpers (internal) ───────────────────────────────
  /**
   * Effective userId for this call: the per-request context wins (so two
   * concurrent requests on the shared instance stay isolated), falling
   * back to the constructor-provided value for boot/admin paths.
   * @returns {string}
   */
  _getUserId() {
    return getCurrentUserId() || this.userId || '';
  }

  _getCacheKey(sheetName) {
    return `${this._getUserId()}::${sheetName.replace(/\s+/g, '_')}`;
  }

  _cacheGet(key) {
    // Phase 25: createTtlCache.get returns `value` on hit (auto-deletes
    // stale entries on read), `null` on miss. The old hand-rolled
    // wrapper returned `entry.val` or null; the semantics are now
    // identical because createTtlCache.put stores `{value, expiresAt}`
    // — see Phase 25 PR-Z migration note in Utils/Cache.mjs.
    return this._cache.get(key);
  }

  _cachePut(key, val, ttl = CACHE_TTL_SEC) {
    // Phase 25: delegate to createTtlCache.put. Same default TTL
    // (CACHE_TTL_SEC = 3600s). createTtlCache stores as
    // `{value, expiresAt}` internally; `_cacheGet` reads through the
    // same helper so the shape stays consistent.
    this._cache.put(key, val, ttl);
  }

  _cacheRemove(key) {
    // Phase 25: createTtlCache exposes `delete(key)` (boolean
    // "did it exist before?") — added in PR-Z to keep the legacy
    // invalidation pattern working at the only call site (line ~323
    // `_writeValues` → invalidate after a Mongo write).
    this._cache.delete(key);
  }

  /**
   * Invalidate gear cache for one or all sheets. Called via the
   * `invalidateGearCache` RPC after gear import/update to ensure
   * the client-side gear cache is coherent with the server.
   * @param {string} [sheetName] — optional sheet name to invalidate.
   *        If omitted, all known gear sheets are invalidated.
   * @returns {{ invalidated: boolean, sheets?: string[] }}
   */
  invalidateCache(sheetName) {
    if (sheetName) {
      this._cacheRemove(this._getCacheKey(sheetName));
      return { invalidated: true, sheets: [sheetName] };
    }
    // Clear all known gear sheets
    Object.values(SHEETS).forEach(function (s) {
      this._cacheRemove(this._getCacheKey(s));
    }, this);
    return { invalidated: true, sheets: Object.values(SHEETS) };
  }

  // ── Read primitives ─────────────────────────────────────────
  async _getValues(sheetName) {
    const cacheKey = this._getCacheKey(sheetName);
    const cachedObj = this._cacheGet(cacheKey);
    if (cachedObj && Array.isArray(cachedObj.values)) {
      return cachedObj.values;
    }

    let doc = null;
    try {
      doc = await this.collection.findOne({ category: sheetName, userId: this._getUserId() });
    } catch (e) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn(`> [GEAR_REPO] Failed to fetch ${sheetName}: ${e.message}`);
      }
    }
    const values = (doc && doc.rows) ? doc.rows : [];
    const dbUpdatedAt = doc ? (doc.updatedAt || new Date().toISOString()) : new Date().toISOString();
    this._cachePut(cacheKey, { updatedAt: dbUpdatedAt, values });
    return values;
  }

  // ── Public read API ─────────────────────────────────────────
  async getClothingValues() { return this._getValues(SHEETS.CLOTHING); }
  async getSleepValues()    { return this._getValues(SHEETS.SLEEP); }
  async getMasterGearValues() { return this._getValues(SHEETS.MASTER_GEAR); }

  async fetchClothingGear(searchAct, searchTmp, loadoutMode = SLEEP_MODE_COMFORT, overrideKey, clientOverrides = {}) {
    const override = clientOverrides[overrideKey];
    if (override) {
      globalThis._Logger?.info(`> [GEAR_REPO] Applying Client Logic Override for ${overrideKey}`);
      return {
        clothing: override,
        dogActive: override.dogActive || '-',
        isOverride: true
      };
    }
    const data = await this.getClothingValues();
    if (!Array.isArray(data) || data.length < 2) return { clothing: {}, dogActive: '-' };
    const headers = data[0].map(h => h.toString().toLowerCase().trim());
    const findIdx = (keys) => headers.findIndex(h => keys.some(k => h.includes(k)));
    const idx = {
      act: findIdx(['activity']),                temp: findIdx(['temp', 'min expected']),
      loadout: findIdx(['loadout', 'mode', 'system']),
      active: findIdx(['active']),                static: findIdx(['static', 'carry']),
      shell: findIdx(['shell']),                  bottom: findIdx(['bottom']),
      shoes: findIdx(['shoes']),                  gloves: findIdx(['gloves']),
      socks: findIdx(['socks']),
      acc: findIdx(['accessories']),              dog: findIdx(['dog'])
    };
    const row = data.slice(1).find(r => {
      const matchAct = (r[idx.act] || '').toString().toLowerCase().includes(searchAct);
      const matchTemp = (r[idx.temp] || '').toString().replace(/\s+/g, '').toLowerCase() === searchTmp;
      const matchLoadout = idx.loadout === -1 ||
        (r[idx.loadout] || 'comfort').toString().toLowerCase().includes(loadoutMode.toLowerCase());
      return matchAct && matchTemp && matchLoadout;
    });
    if (!row) return { clothing: {}, dogActive: '-' };
    return {
      clothing: {
        active: row[idx.active] || '-',  static: row[idx.static] || '-',
        shell:  row[idx.shell]  || '-',  bottom: row[idx.bottom] || '-',
        shoes:  row[idx.shoes]  || '-',  gloves: row[idx.gloves] || '-',
        accessories: row[idx.acc] || '-',
        socks:  row[idx.socks]  || '-',
        isOverride: false
      },
      dogActive: row[idx.dog] || '-'
    };
  }

  async fetchSleepGear(mode, searchTmp, overrideKey, clientOverrides = {}) {
    const override = clientOverrides[overrideKey];
    if (override) {
      globalThis._Logger?.info(`> [GEAR_REPO] Applying Client Sleep Override: ${overrideKey}`);
      return {
        sleep: override,
        dogSleep: override.dogSleep || '-',
        isOverride: true
      };
    }
    const data = await this.getSleepValues();
    if (!Array.isArray(data) || data.length === 0) return { sleep: {}, dogSleep: '-' };
    let tableStart = 1;
    if (mode === SLEEP_MODE_ULTRALIGHT) {
      const hIndices = data.reduce((acc, row, i) => row[0].toString().includes('Min Temp') ? [...acc, i] : acc, []);
      if (hIndices.length >= 2) tableStart = hIndices[1] + 1;
    }
    const row = data.slice(tableStart).find(r => (r[0] || '').toString().toLowerCase().trim() === searchTmp);
    if (!row) return { sleep: {}, dogSleep: '-' };
    return {
      sleep: {
        pad:  row[1] || '-',                            tent: row[2] || '-',
        bag:  row[3] || '-',
        base: (row[4] || '-') + ' + ' + (row[5] || '-'),
        acc:  row[6] || '-'
      },
      dogSleep: row[7] || '-',
      isOverride: false
    };
  }

  async getSyncedGearNames() {
    try {
      const names = [];
      const [clothingData, sleepData] = await Promise.all([this.getClothingValues(), this.getSleepValues()]);
      [clothingData, sleepData].forEach(data => {
        if (data && data.length > 0) {
          data.slice(1).forEach(row => { if (row[0]) names.push(row[0].toString().trim()); });
        }
      });
      return [...new Set(names)];
    } catch (e) {
      console.error('Failed to fetch synced gear names: ' + e.message);
      return [];
    }
  }

  async getGearLibraryFull() {
    const masterGear = await this.getMasterGearValues();
    if (!Array.isArray(masterGear) || masterGear.length === 0) return [];

    // Normalized header keys (letters + digits only). The CSV interchange writes
    // 'Image URL', 'Best For Temp', 'Best For Activity' while this sheet keys the
    // same columns 'imageUrl', 'bestForTemp', 'bestForActivity' — an exact match
    // found none of them, so an item exported and re-imported came back with no
    // image and both ratings as 'any' (user report).
    const normHeaderKey = (h) => String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, '');
    const headers = masterGear[0].map(normHeaderKey);
    const findIdx = (keys) => {
      const lowerKeys = keys.map(normHeaderKey);
      return headers.findIndex(h => lowerKeys.includes(h));
    };
    const idxBrand           = findIdx(['brand']);
    const idxCategory        = findIdx(['category']);
    const idxSubcategory     = findIdx(['subcategory']);
    const idxDescription     = findIdx(['description', 'desc']);
    const idxImageUrl        = findIdx(['imageurl', 'imageUrl', 'img', 'image']);
    const idxItem            = findIdx(['item', 'name']);
    const idxListSubtitle    = findIdx(['listsubtitle', 'listSubtitle', 'displayname', 'display']);
    const idxListTitle       = findIdx(['listtitle', 'listTitle']);
    const idxMarkedAsWeightType = findIdx(['markedasweighttype', 'markedAsWeightType']);
    const idxPrice           = findIdx(['price']);
    const idxQuantity        = findIdx(['quantity']);
    const idxUnit            = findIdx(['unit']);
    const idxUrl             = findIdx(['url']);
    const idxWeight          = findIdx(['weight']);
    const idxBestForTemp     = findIdx(['bestfortemp', 'bestForTemp', 'bestfortemperature', 'temperature']);
    const idxBestForActivity = findIdx(['bestforactivity', 'bestForActivity', 'activity']);
    const idxTags            = findIdx(['tags', 'tag']);
    const idxIsBackpack      = findIdx(['isbackpack']);
    const idxCapacityL       = findIdx(['capacityl']);
    const idxComfortWeightG  = findIdx(['comfortweightg']);
    // Optional declared pack ZONE ('base'|'core'|'crown'|'lid'|'belt'|'side'|
    // 'outside'). Empty means "no opinion" — the map then derives the zone from
    // the layer class instead. See src/views/widgets/GearPackZones.mjs.
    const idxPackZone        = findIdx(['packzone']);

    return masterGear.slice(1).map(row => {
      const weightVal = idxWeight !== -1 ? parseFloat(row[idxWeight]) || 0 : 0;
      const weightTypeVal = idxMarkedAsWeightType !== -1 && row[idxMarkedAsWeightType] !== '' ? parseInt(row[idxMarkedAsWeightType], 10) || 0 : 0;
      const categoryVal  = idxCategory !== -1 && row[idxCategory] ? row[idxCategory].toString().trim() : 'Other';
      let tagsArray = [];
      if (idxTags !== -1 && row[idxTags]) {
        // The sheet cell is written ';'-joined (the RPC mirror uses
        // join(';')), but CSV imports may use ',' — split on BOTH so a
        // ';'-joined list never comes back as one opaque element (that
        // opaque element broke downstream dedupe and duplicated tags on
        // the next Auto-Fill/save — user request).
        tagsArray = Array.isArray(row[idxTags])
          ? row[idxTags]
          : String(row[idxTags]).split(/[;,]/).map(t => t.trim()).filter(Boolean);
      }
      // The category is its own first-class field (and search already
      // includes it separately) — do NOT auto-push it into tags. The old
      // push leaked 'Clothing 🧥'-style labels into the tag list (user
      // request: the category label is not a tag).
      return {
        brand:       idxBrand !== -1       && row[idxBrand]       ? row[idxBrand].toString().trim()       : '',
        category:    categoryVal,
        subcategory: idxSubcategory !== -1 && row[idxSubcategory] ? row[idxSubcategory].toString().trim() : '',
        description: idxDescription !== -1 && row[idxDescription] ? row[idxDescription].toString().trim() : '',
        imageUrl:    idxImageUrl !== -1    && row[idxImageUrl]    ? row[idxImageUrl].toString().trim()    : '',
        item:        idxItem !== -1        && row[idxItem]        ? row[idxItem].toString().trim()        : '',
        listSubtitle: '', listTitle: '',
        markedAsWeightType: weightTypeVal,
        price:       idxPrice !== -1       && row[idxPrice]       ? row[idxPrice].toString().trim()       : '',
        quantity:    idxQuantity !== -1    && row[idxQuantity] !== '' ? parseInt(row[idxQuantity], 10) || 1 : 1,
        unit:        idxUnit !== -1        && row[idxUnit]        ? row[idxUnit].toString().trim()        : 'g',
        url:         idxUrl !== -1         && row[idxUrl]         ? row[idxUrl].toString().trim()         : '',
        bestForTemp:     idxBestForTemp     !== -1 && row[idxBestForTemp]     ? row[idxBestForTemp].toString().trim()     : 'any',
        bestForActivity: idxBestForActivity !== -1 && row[idxBestForActivity] ? row[idxBestForActivity].toString().trim() : 'any',
        weight: weightVal,
        tags: tagsArray,
        name: idxItem !== -1 && row[idxItem] ? row[idxItem].toString().trim() : '',
        displayName: '',
        desc: idxDescription !== -1 && row[idxDescription] ? row[idxDescription].toString().trim() : '',
        imgUrl: idxImageUrl !== -1 && row[idxImageUrl] ? row[idxImageUrl].toString().trim() : '',
        isWorn: weightTypeVal === 1,
        isConsumable: weightTypeVal === 2,
        // Backpack-as-gear specs come back from their own sheet columns;
        // the legacy 'gear_items' store keeps them too, but the closet
        // reads the sheets library — so this read is what survives a save.
        isBackpack: idxIsBackpack !== -1 && row[idxIsBackpack] ? String(row[idxIsBackpack]).trim() === '1' : undefined,
        capacityL: idxCapacityL !== -1 && String(row[idxCapacityL] == null ? '' : row[idxCapacityL]).trim() !== '' ? Number(row[idxCapacityL]) : undefined,
        comfortWeightG: idxComfortWeightG !== -1 && String(row[idxComfortWeightG] == null ? '' : row[idxComfortWeightG]).trim() !== '' ? Number(row[idxComfortWeightG]) : undefined,
        packZone: idxPackZone !== -1 && String(row[idxPackZone] == null ? '' : row[idxPackZone]).trim() !== '' ? String(row[idxPackZone]).trim().toLowerCase() : undefined
      };
    }).filter(i => !!i.item);
  }

  async getClothingAlternatives(activity, gearCategoryKey) {
    try {
      const sheetValues = await this.getClothingValues();
      if (!sheetValues || sheetValues.length < 2) return [];
      const header = sheetValues[0].map(h => h ? h.toString().trim() : '');
      const activityColIdx = header.findIndex(h => h.toLowerCase().includes('activity'));
      const tempRangeColIdx = header.findIndex(h => h.toLowerCase().includes('temp') || h.toLowerCase().includes('min expected temp'));
      let targetTerm = gearCategoryKey.toLowerCase();
      if (targetTerm === 'dogactive' || targetTerm === 'dog') targetTerm = 'dog';
      else if (targetTerm === 'static') targetTerm = 'carry';
      else if (targetTerm === 'active') targetTerm = 'active';
      const targetCategoryColIdx = header.findIndex(h => h.toLowerCase().includes(targetTerm));
      if (tempRangeColIdx === -1 || targetCategoryColIdx === -1 || activityColIdx === -1) {
        console.warn(`Missing expected column in sheet for category keyword: ${gearCategoryKey}`);
        return [];
      }
      const alternatives = new Map();
      const emojiRegex = /[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g;
      const cleanActivity = activity ? activity.replace(emojiRegex, '').trim() : '';
      const targetActivity = cleanActivity ? cleanActivity.split(' ')[0].toLowerCase() : 'hiking';
      sheetValues.slice(1).forEach(row => {
        const sheetActivity = (row[activityColIdx] || '').toString().toLowerCase();
        if (sheetActivity.includes(targetActivity)) {
          const tempRange = row[tempRangeColIdx];
          const itemsInCell = row[targetCategoryColIdx];
          if (itemsInCell) {
            itemsInCell.split(' + ').forEach(itemStr => {
              const cleanName = itemStr.replace(/<[^>]*>?/gm, '').trim();
              let typeIcon = '🎒';
              if (gearCategoryKey === 'active') typeIcon = '👕';
              if (cleanName && !alternatives.has(cleanName)) {
                alternatives.set(cleanName, { name: cleanName, category: gearCategoryKey, tempRange, icon: typeIcon });
              }
            });
          }
        }
      });
      return Array.from(alternatives.values());
    } catch (e) {
      console.error('Error fetching clothing alternatives: ' + e.message);
      return [];
    }
  }

  // ── Write API ───────────────────────────────────────────────
  async _writeValues(sheetName, rows) {
    try {
      const effectiveUserId = this._getUserId();
      await this.collection.updateOne(
        { category: sheetName, userId: effectiveUserId },
        { $set: { category: sheetName, userId: effectiveUserId, rows, updatedAt: new Date().toISOString() } },
        { upsert: true }
      );
      this._cacheRemove(this._getCacheKey(sheetName));
      return true;
    } catch (e) {
      console.error(`> [GEAR_REPO] Write to MongoDB Failed for "${sheetName}": ${e.message}`);
      throw new Error(`Failed to write category "${sheetName}" to MongoDB. Details: ${e.message}`);
    }
  }

  async seedCategory(categoryName, rows) {
    // Phase 7: the legacy `_invalidateSyncTimestamp()` write to
    // `PropertiesService.LAST_SYNC_TIMESTAMP` was a no-op (it never
    // persisted anywhere meaningful and the empty AppGlobals.js no
    // longer reads it). Removed the call + the function below.
    return this._writeValues(categoryName, rows);
  }

  async saveCustomItem(item) {
    let masterGearRows = [['Item Name', 'Display Name', 'Weight', 'Category', 'Consumable', 'Worn', 'Icon', 'Description', 'Temp Range', 'Image URL']];
    try {
      const existing = await this.getMasterGearValues();
      if (existing && existing.length > 0) masterGearRows = existing;
    } catch (e) {
      console.warn('> [GEAR_REPO] Failed to fetch existing master gear: ' + e.message);
    }
    masterGearRows.push([item.name, item.displayName || '', item.weight, item.category, item.isConsumable, item.isWorn, item.icon, item.desc, item.tempRange, item.imgUrl]);
    return this.seedCategory(SHEETS.MASTER_GEAR, masterGearRows);
  }

  async _readHeader(sheetName) {
    const rows = await this._getValues(sheetName);
    if (!rows || rows.length < 1) return null;
    return rows;
  }

  async modifyGearItem(itemName, action) {
    let rows = await this.getMasterGearValues();
    if (!rows || rows.length < 1) return { success: false, error: 'Master Gear not found.' };
    const headers = rows[0].map(h => h.toString().toLowerCase().trim());
    let idxWeightType = headers.indexOf('markedasweighttype');
    if (idxWeightType === -1) {
      headers.push('markedAsWeightType');
      rows[0].push('markedAsWeightType');
      idxWeightType = headers.length - 1;
    }
    const idxName = headers.indexOf('item') !== -1 ? headers.indexOf('item') : headers.indexOf('name');
    if (idxName === -1) throw new Error('Name/Item column not found.');
    const modifiedRows = [rows[0]];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      while (row.length < headers.length) row.push('');
      const rowName = (row[idxName] || '').toString().trim();
      if (rowName.toLowerCase() === itemName.toLowerCase()) {
        if (action === 'delete') continue;
        else if (action === 'worn')    { const v = parseInt(row[idxWeightType], 10) || 0; row[idxWeightType] = v === 1 ? 0 : 1; }
        else if (action === 'consumable') { const v = parseInt(row[idxWeightType], 10) || 0; row[idxWeightType] = v === 2 ? 0 : 2; }
        else if (action.indexOf('setWeightType:') === 0) {
          row[idxWeightType] = parseInt(action.substring(14), 10) || 0;
        }
      }
      modifiedRows.push(row);
    }
    await this.seedCategory(SHEETS.MASTER_GEAR, modifiedRows);
    return { success: true };
  }

  async editGearItem(originalItemName, updatedItem) {
    let rows = await this.getMasterGearValues();
    if (!rows || rows.length < 1) {
      globalThis._Logger?.info(`> [GEAR_REPO] Master Gear empty. Adding item "${updatedItem.item}" instead of editing.`);
      return this.addGearItem(updatedItem);
    }
    // Normalized header keys (letters + digits only) — see getGearLibraryFull:
    // 'Image URL' has to find the 'imageUrl' column, or the write lands in a new
    // column and the read never sees it.
    const normHeaderKey = (h) => String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, '');
    const headers = rows[0].map(normHeaderKey);
    const findIdxOrCreate = (keys, defaultHeaderName) => {
      for (const k of keys) {
        const exactIdx = headers.indexOf(normHeaderKey(k));
        if (exactIdx !== -1) return exactIdx;
      }
      const idx = headers.findIndex(h => keys.some(k => h.includes(normHeaderKey(k))));
      if (idx !== -1) return idx;
      headers.push(normHeaderKey(defaultHeaderName));
      rows[0].push(defaultHeaderName);
      return headers.length - 1;
    };
    const idxBrand           = findIdxOrCreate(['brand'], 'brand');
    const idxCategory        = findIdxOrCreate(['category'], 'category');
    const idxSubcategory     = findIdxOrCreate(['subcategory'], 'subcategory');
    const idxDescription     = findIdxOrCreate(['description', 'desc'], 'description');
    const idxImageUrl        = findIdxOrCreate(['imageurl', 'imageUrl', 'img'], 'imageUrl');
    const idxItem            = findIdxOrCreate(['item', 'name'], 'item');
    const idxListSubtitle    = findIdxOrCreate(['listsubtitle', 'listSubtitle', 'displayname', 'display'], 'listSubtitle');
    const idxListTitle       = findIdxOrCreate(['listtitle', 'listTitle'], 'listTitle');
    const idxMarkedAsWeightType = findIdxOrCreate(['markedasweighttype', 'markedAsWeightType'], 'markedAsWeightType');
    const idxPrice           = findIdxOrCreate(['price'], 'price');
    const idxQuantity        = findIdxOrCreate(['quantity'], 'quantity');
    const idxUnit            = findIdxOrCreate(['unit'], 'unit');
    const idxUrl             = findIdxOrCreate(['url'], 'url');
    const idxBestForTemp     = findIdxOrCreate(['bestfortemp', 'bestForTemp', 'temperature'], 'bestForTemp');
    const idxBestForActivity = findIdxOrCreate(['bestforactivity', 'bestForActivity', 'activity'], 'bestForActivity');
    const idxWeight          = findIdxOrCreate(['weight'], 'weight');
    const idxTags            = findIdxOrCreate(['tags', 'tag'], 'tags');
    // Backpack-as-gear spec columns — persist through the sheets Master Gear
    // library so an edit round-trip keeps the capacity + comfort load.
    const idxIsBackpack      = findIdxOrCreate(['isbackpack'], 'isBackpack');
    const idxCapacityL       = findIdxOrCreate(['capacityl'], 'capacityL');
    const idxComfortWeightG  = findIdxOrCreate(['comfortweightg'], 'comfortWeightG');
    const idxPackZone        = findIdxOrCreate(['packzone'], 'packZone');
    let found = false;
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      while (row.length < headers.length) row.push('');
      const rowName = (row[idxItem] || '').toString().trim();
      if (rowName.toLowerCase() === originalItemName.toLowerCase()) {
        row[idxBrand]           = updatedItem.brand || '';
        row[idxCategory]        = updatedItem.category || '';
        row[idxSubcategory]     = Array.isArray(updatedItem.subcategory) ? updatedItem.subcategory.join(';') : (updatedItem.subcategory || '');
        row[idxDescription]     = updatedItem.description || updatedItem.desc || '';
        row[idxImageUrl]        = updatedItem.imageUrl || updatedItem.imgUrl || '';
        row[idxItem]            = updatedItem.item || updatedItem.name || '';
        row[idxListSubtitle]    = updatedItem.listSubtitle || updatedItem.displayName || '';
        row[idxListTitle]       = updatedItem.listTitle || '';
        row[idxMarkedAsWeightType] = updatedItem.markedAsWeightType !== undefined ? updatedItem.markedAsWeightType : (updatedItem.isWorn ? 1 : (updatedItem.isConsumable ? 2 : 0));
        row[idxPrice]           = updatedItem.price || '';
        row[idxQuantity]        = updatedItem.quantity !== undefined ? updatedItem.quantity : 1;
        row[idxUnit]            = updatedItem.unit || 'g';
        row[idxUrl]             = updatedItem.url || '';
        row[idxBestForTemp]     = updatedItem.bestForTemp || 'any';
        row[idxBestForActivity] = updatedItem.bestForActivity || 'any';
        row[idxWeight]          = updatedItem.weight;
        row[idxTags]            = Array.isArray(updatedItem.tags) ? updatedItem.tags.join(', ') : (updatedItem.tags || '');
        row[idxIsBackpack]      = updatedItem.isBackpack === true ? '1' : '';
        row[idxCapacityL]       = updatedItem.capacityL != null ? String(updatedItem.capacityL) : '';
        row[idxComfortWeightG]  = updatedItem.comfortWeightG != null ? String(updatedItem.comfortWeightG) : '';
        row[idxPackZone]        = updatedItem.packZone != null && String(updatedItem.packZone).trim() !== '' ? String(updatedItem.packZone).trim().toLowerCase() : '';
        found = true;
        break;
      }
    }
    if (!found) {
      globalThis._Logger?.info(`> [GEAR_REPO] Item "${originalItemName}" not found for editing. Adding as new item.`);
      return this.addGearItem(updatedItem);
    }
    await this.seedCategory(SHEETS.MASTER_GEAR, rows);
    return { success: true };
  }

  async addGearItem(newItem) {
    let rows = await this.getMasterGearValues();
    if (!rows || rows.length < 1) {
      rows = [['brand', 'category', 'description', 'imageUrl', 'item', 'listSubtitle', 'listTitle', 'markedAsWeightType', 'price', 'quantity', 'unit', 'url', 'bestForTemp', 'bestForActivity', 'weight', 'tags', 'subcategory']];
    }
    // Normalized header keys (letters + digits only) — see getGearLibraryFull:
    // 'Image URL' has to find the 'imageUrl' column, or the write lands in a new
    // column and the read never sees it.
    const normHeaderKey = (h) => String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, '');
    const headers = rows[0].map(normHeaderKey);
    const findIdxOrCreate = (keys, defaultHeaderName) => {
      for (const k of keys) {
        const exactIdx = headers.indexOf(normHeaderKey(k));
        if (exactIdx !== -1) return exactIdx;
      }
      const idx = headers.findIndex(h => keys.some(k => h.includes(normHeaderKey(k))));
      if (idx !== -1) return idx;
      headers.push(normHeaderKey(defaultHeaderName));
      rows[0].push(defaultHeaderName);
      return headers.length - 1;
    };
    const idxBrand = findIdxOrCreate(['brand'], 'brand');
    const idxCategory = findIdxOrCreate(['category'], 'category');
    const idxSubcategory = findIdxOrCreate(['subcategory'], 'subcategory');
    const idxDescription = findIdxOrCreate(['description', 'desc'], 'description');
    const idxImageUrl = findIdxOrCreate(['imageurl', 'imageUrl', 'img'], 'imageUrl');
    const idxItem = findIdxOrCreate(['item', 'name'], 'item');
    const idxListSubtitle = findIdxOrCreate(['listsubtitle', 'listSubtitle', 'displayname', 'display'], 'listSubtitle');
    const idxListTitle = findIdxOrCreate(['listtitle', 'listTitle'], 'listTitle');
    const idxMarkedAsWeightType = findIdxOrCreate(['markedasweighttype', 'markedAsWeightType'], 'markedAsWeightType');
    const idxPrice = findIdxOrCreate(['price'], 'price');
    const idxQuantity = findIdxOrCreate(['quantity'], 'quantity');
    const idxUnit = findIdxOrCreate(['unit'], 'unit');
    const idxUrl = findIdxOrCreate(['url'], 'url');
    const idxBestForTemp = findIdxOrCreate(['bestfortemp', 'bestForTemp', 'temperature'], 'bestForTemp');
    const idxBestForActivity = findIdxOrCreate(['bestforactivity', 'bestForActivity', 'activity'], 'bestForActivity');
    const idxWeight = findIdxOrCreate(['weight'], 'weight');
    const idxTags = findIdxOrCreate(['tags', 'tag'], 'tags');
    // Backpack-as-gear spec columns — same contract as editGearItem.
    const idxIsBackpack = findIdxOrCreate(['isbackpack'], 'isBackpack');
    const idxCapacityL = findIdxOrCreate(['capacityl'], 'capacityL');
    const idxComfortWeightG = findIdxOrCreate(['comfortweightg'], 'comfortWeightG');
    const idxPackZone = findIdxOrCreate(['packzone'], 'packZone');
    const newName = (newItem.item || newItem.name || '').toString().trim();
    for (let i = 1; i < rows.length; i++) {
      const rowName = (rows[i][idxItem] || '').toString().trim();
      if (rowName.toLowerCase() === newName.toLowerCase()) {
        throw new Error('An item with this name already exists in your Gear Inventory.');
      }
    }
    const newRow = new Array(headers.length).fill('');
    newRow[idxBrand]           = newItem.brand || '';
    newRow[idxCategory]        = newItem.category || '';
    newRow[idxSubcategory]     = Array.isArray(newItem.subcategory) ? newItem.subcategory.join(';') : (newItem.subcategory || '');
    newRow[idxDescription]     = newItem.description || newItem.desc || '';
    newRow[idxImageUrl]        = newItem.imageUrl || newItem.imgUrl || '';
    newRow[idxItem]            = newName;
    newRow[idxListSubtitle]    = newItem.listSubtitle || newItem.displayName || '';
    newRow[idxListTitle]       = newItem.listTitle || '';
    newRow[idxMarkedAsWeightType] = newItem.markedAsWeightType !== undefined ? newItem.markedAsWeightType : (newItem.isWorn ? 1 : (newItem.isConsumable ? 2 : 0));
    newRow[idxPrice]           = newItem.price || '';
    newRow[idxQuantity]        = newItem.quantity !== undefined ? newItem.quantity : 1;
    newRow[idxUnit]            = newItem.unit || 'g';
    newRow[idxUrl]             = newItem.url || '';
    newRow[idxBestForTemp]     = newItem.bestForTemp || 'any';
    newRow[idxBestForActivity] = newItem.bestForActivity || 'any';
    newRow[idxWeight]          = newItem.weight || 0;
    newRow[idxTags]            = Array.isArray(newItem.tags) ? newItem.tags.join(', ') : (newItem.tags || '');
    newRow[idxIsBackpack]      = newItem.isBackpack === true ? '1' : '';
    newRow[idxCapacityL]       = newItem.capacityL != null ? String(newItem.capacityL) : '';
    newRow[idxComfortWeightG]  = newItem.comfortWeightG != null ? String(newItem.comfortWeightG) : '';
    newRow[idxPackZone]        = newItem.packZone != null && String(newItem.packZone).trim() !== '' ? String(newItem.packZone).trim().toLowerCase() : '';
    rows.push(newRow);
    await this.seedCategory(SHEETS.MASTER_GEAR, rows);
    return { success: true };
  }

  async bulkModifyGear(itemNames, action) {
    let rows = await this.getMasterGearValues();
    if (!rows || rows.length < 1) return { success: false, error: 'Master Gear not found.' };
    const headers = rows[0].map(h => h.toString().toLowerCase().trim());
    let idxWeightType = headers.indexOf('markedasweighttype');
    if (idxWeightType === -1) {
      headers.push('markedAsWeightType');
      rows[0].push('markedAsWeightType');
      idxWeightType = headers.length - 1;
    }
    const idxName = headers.indexOf('item') !== -1 ? headers.indexOf('item') : headers.indexOf('name');
    if (idxName === -1) throw new Error('Name/Item column not found.');
    const namesSet = new Set(itemNames.map(n => n.toLowerCase().trim()));
    const modifiedRows = [rows[0]];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      while (row.length < headers.length) row.push('');
      const rowName = (row[idxName] || '').toString().trim();
      if (namesSet.has(rowName.toLowerCase())) {
        if (action === 'delete') continue;
        else if (action === 'worn')       { const v = parseInt(row[idxWeightType], 10) || 0; row[idxWeightType] = v === 1 ? 0 : 1; }
        else if (action === 'consumable') { const v = parseInt(row[idxWeightType], 10) || 0; row[idxWeightType] = v === 2 ? 0 : 2; }
        else if (action === 'carry')       row[idxWeightType] = 0;
        else if (action.indexOf('setWeightType:') === 0) row[idxWeightType] = parseInt(action.substring(14), 10) || 0;
      }
      modifiedRows.push(row);
    }
    await this.seedCategory(SHEETS.MASTER_GEAR, modifiedRows);
    return { success: true };
  }

}

// Re-export the SLEEP_MODE constants so legacy classic-script callers that
// imported them from GearRepository.js (via the global namespace) still
// find them. The native CompatLayer in AppGlobals.js shadows these with
// its own copies, so this is purely a shim — but harmless if any
// unexpected classic-script importer still references them.
export { SLEEP_MODE_ULTRALIGHT, SLEEP_MODE_COMFORT };
