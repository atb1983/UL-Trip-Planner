'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const helperSrc = fs.readFileSync(path.join(__dirname, 'EventImageHelper.mjs'), 'utf8');
const widgetSrc = fs.readFileSync(path.join(__dirname, '..', 'views', 'widgets', 'InspirationWidget.mjs'), 'utf8');

function loadHelper(options) {
  options = options || {};
  const wikiCalls = [];
  const unsplashCalls = [];
  const storage = {};
  const wikiResponses = options.wikiResponses || {};
  const window = {
    localStorage: {
      getItem(key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null; },
      setItem(key, value) { storage[key] = String(value); }
    },
    WikiService: {
      getSummary(title) {
        wikiCalls.push(title);
        if (options.pendingWiki) {
          return new Promise(resolve => { options.resolveWiki = resolve; });
        }
        return Promise.resolve(Object.prototype.hasOwnProperty.call(wikiResponses, title)
          ? wikiResponses[title]
          : null);
      }
    },
    cachedRpc(method, query) {
      unsplashCalls.push({ method, query });
      return Promise.resolve(options.unsplashUrl || null);
    }
  };
  const sandbox = { window, Promise, console };
  sandbox.WikiService = window.WikiService;
  vm.createContext(sandbox);
  vm.runInContext(helperSrc, sandbox);
  return { helper: window.EventImageHelper, wikiCalls, unsplashCalls, storage, options };
}

function isLocalAsset(url) {
  // Any self-hosted SVG the map may return: the four original root assets and
  // the `celestial/` set. Kept as a shape check, not a name list, so a new
  // category can be wired without editing this helper.
  return typeof url === 'string'
    && /^\/assets\/svg\/(?:[a-z]+\.svg|(?:celestial|constellations|activities)\/[a-z-]+\.svg)$/.test(url);
}

async function run() {
  // Local SVG assets resolve instantly, no network calls.
  {
    const ctx = loadHelper();
    var eclipse = await ctx.helper.resolveEventImage('Solar Eclipse of 2024', 'Solar Eclipse of 2024 astronomy');
    assert.strictEqual(isLocalAsset(eclipse), true, 'eclipse resolves to /assets/svg/eclipse.svg');
    assert.strictEqual(ctx.wikiCalls.length, 0, 'local SVG does not call Wikipedia');
    assert.strictEqual(ctx.unsplashCalls.length, 0, 'local SVG does not call Unsplash');
  }

  {
    const ctx = loadHelper();
    var meteor = await ctx.helper.resolveEventImage('Perseid meteor shower', 'Perseid meteor shower astronomy');
    assert.strictEqual(isLocalAsset(meteor), true, 'meteor shower resolves to /assets/svg/celestial/meteor-shower.svg');
    assert.strictEqual(ctx.wikiCalls.length, 0, 'meteor local SVG does not call Wikipedia');
  }

  {
    const ctx = loadHelper();
    var planet = await ctx.helper.resolveEventImage('Jupiter at opposition', 'Jupiter at opposition astronomy');
    assert.strictEqual(isLocalAsset(planet), true, 'planet event resolves to /assets/svg/planet.svg');
    assert.strictEqual(ctx.wikiCalls.length, 0, 'planet local SVG does not call Wikipedia');
  }

  {
    const ctx = loadHelper({ unsplashUrl: 'https://img.example/neo.jpg' });
    var neo = await ctx.helper.resolveEventImage('NEO: 2020 BK13', 'NEO: 2020 BK13 astronomy');
    assert.strictEqual(isLocalAsset(neo), true, 'NEO resolves to /assets/svg/neo.svg, not Unsplash');
    assert.strictEqual(ctx.wikiCalls.length, 0, 'NEO local SVG does not call Wikipedia');
    assert.strictEqual(ctx.unsplashCalls.length, 0, 'NEO local SVG does not call Unsplash');
  }

  // ── The categories that were reaching the "No image available" placeholder ──
  // Reported: Golden Hour (evening) and Starlink showed the placeholder, and
  // "we are missing others". Cause: the map matched only eclipse / meteor /
  // planet / neo, so every other category walked the WHOLE chain —
  // Wikipedia `getSummary("Golden Hour (evening)")` is a guaranteed 404, and
  // Unsplash answers '' without an `UNSPLASH_KEY` — landing on the fallback.
  // The `celestial/` assets were already SHIPPED for exactly these and were
  // referenced nowhere; golden hour, satellite and season had no asset at all.
  {
    const cases = [
      ['Golden Hour (evening)', '/assets/svg/celestial/golden-hour.svg'],
      ['Golden Hour (morning)', '/assets/svg/celestial/golden-hour.svg'],
      ['Starlink pass', '/assets/svg/celestial/satellite.svg'],
      ['Starlink re-entry fireball', '/assets/svg/celestial/satellite.svg'],
      ['Spring Equinox', '/assets/svg/celestial/season.svg'],
      ['Summer Solstice', '/assets/svg/celestial/season.svg'],
      ['Aurora forecast', '/assets/svg/celestial/aurora.svg'],
      ['New Moon', '/assets/svg/celestial/new-moon.svg'],
      ['Full Moon', '/assets/svg/celestial/full-moon.svg'],
      ['Crescent Moon', '/assets/svg/celestial/crescent-moon.svg'],
      ['Milky Way core', '/assets/svg/celestial/milky-way.svg'],
      ['Sunrise', '/assets/svg/celestial/sunrise.svg'],
      ['Sunset', '/assets/svg/celestial/sunset.svg'],
      ['Orion Nebula', '/assets/svg/celestial/telescope.svg'],
      // Meteor showers the app can produce but the original list omitted:
      // the regex named 5 of the 9, so the other 4 hit the placeholder too.
      ['Ursids', '/assets/svg/celestial/meteor-shower.svg'],
      ['Eta Aquariids', '/assets/svg/celestial/meteor-shower.svg'],
      ['Delta Aquariids', '/assets/svg/celestial/meteor-shower.svg'],
      ['Orionids', '/assets/svg/celestial/meteor-shower.svg']
    ];
    for (const [name, expected] of cases) {
      const ctx = loadHelper({});
      const url = await ctx.helper.resolveEventImage(name, name + ' astronomy');
      assert.strictEqual(url, expected, name + ' resolves to ' + expected + ' (got ' + url + ')');
      assert.strictEqual(ctx.wikiCalls.length, 0, name + ' does not call Wikipedia');
      assert.strictEqual(ctx.unsplashCalls.length, 0, name + ' does not call Unsplash');
    }
  }

  // ORDER IS THE CONTRACT: the golden window and the sunset it sits on are two
  // separate events in the SAME list, so if the sunset matcher ran first the
  // golden window's detail would show the sunset's art.
  {
    const ctx = loadHelper({});
    assert.strictEqual(
      await ctx.helper.resolveEventImage('Golden Hour (evening)', 'Golden Hour (evening) astronomy'),
      '/assets/svg/celestial/golden-hour.svg',
      'golden hour wins over sunset for the evening golden window');
    assert.strictEqual(
      await ctx.helper.resolveEventImage('Sunset', 'Sunset astronomy'),
      '/assets/svg/celestial/sunset.svg',
      'a real Sunset event still resolves to the sunset art');
    // The four ORIGINAL mappings are established behaviour with tests behind
    // them; widening the map must not repoint them.
    const ctx2 = loadHelper({});
    assert.strictEqual(
      await ctx2.helper.resolveEventImage('Solar Eclipse of 2024', 'Solar Eclipse of 2024 astronomy'),
      '/assets/svg/eclipse.svg',
      'the pinned generic eclipse asset is unchanged');
  }

  // Four consumers asking for the same local asset should share the same promise.
  {
    const ctx = loadHelper();
    var requests = [1, 2, 3, 4].map(() => ctx.helper.resolveEventImage('Lunar Eclipse', 'Lunar Eclipse astronomy'));
    var results = await Promise.all(requests);
    assert.ok(isLocalAsset(results[0]), 'local asset coalescing returns a valid /assets/svg/ URL');
    assert.deepStrictEqual(results, [results[0], results[0], results[0], results[0]], 'coalesced local assets are identical');
    assert.strictEqual(ctx.wikiCalls.length, 0, 'local asset coalescing never calls Wikipedia');
  }

  // Coordinate-only sky events skip Wikipedia and use the image-search fallback.
  // The subject here is the WIKIPEDIA SKIP (a null name is not an article
  // title), so the query deliberately avoids every wired local category: the
  // named sky events DO now resolve to self-hosted art, and that is asserted
  // separately below.
  {
    const ctx = loadHelper({ unsplashUrl: 'https://img.example/meadow.jpg' });
    const image = await ctx.helper.resolveEventImage(null, 'alpine meadow landscape');
    assert.strictEqual(image, 'https://img.example/meadow.jpg', 'coordinate-only event uses image search');
    assert.strictEqual(ctx.wikiCalls.length, 0, 'coordinate-only event never calls Wikipedia');
    assert.strictEqual(ctx.unsplashCalls.length, 1, 'coordinate-only event calls Unsplash once');
  }

  // Non-astronomy names still flow through the Wikipedia/Unsplash chain.
  {
    const ctx = loadHelper({ pendingWiki: true });
    var requests = [1, 2, 3, 4].map(() => ctx.helper.resolveEventImage('Moon', 'Moon astronomy'));
    assert.strictEqual(ctx.wikiCalls.length, 1, 'identical non-local lookups coalesce to one Wikipedia request');
    ctx.options.resolveWiki({ thumbnail: 'https://img.example/moon.jpg' });
    var results = await Promise.all(requests);
    assert.deepStrictEqual(results, [
      'https://img.example/moon.jpg',
      'https://img.example/moon.jpg',
      'https://img.example/moon.jpg',
      'https://img.example/moon.jpg'
    ], 'coalesced callers receive the same resolved image');
  }

  // A failed lookup is negatively cached, so a subsequent render does not retry.
  {
    const ctx = loadHelper();
    assert.strictEqual(await ctx.helper.resolveEventImage('Unknown Event', 'Unknown Event astronomy'), null);
    assert.strictEqual(await ctx.helper.resolveEventImage('Unknown Event', 'Unknown Event astronomy'), null);
    assert.strictEqual(ctx.wikiCalls.length, 1, 'failed Wikipedia lookup is negatively cached');
    assert.strictEqual(ctx.unsplashCalls.length, 1, 'failed image chain does not repeat Unsplash fallback');
  }

  // Keep the widget contract explicit: stringified null images are treated as missing.
  assert.match(widgetSrc, /_isRenderableImage\(choice\.img\)/,
    'Inspiration widget validates generated image values');
  assert.match(widgetSrc, /trimmed !== 'null' && trimmed !== 'undefined'/,
    'Inspiration widget rejects stringified null/undefined image URLs');

  console.log('EventImageHelper tests passed');
}

run().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
