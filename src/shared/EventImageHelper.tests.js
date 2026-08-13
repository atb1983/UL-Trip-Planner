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
  // EventImageHelper reads WikiService as a bare module binding (imported in
  // the shell module block); the vm sandbox strips the import, so expose the
  // stub on the context's global object (not just window).
  sandbox.WikiService = window.WikiService;
  vm.createContext(sandbox);
  vm.runInContext(helperSrc, sandbox);
  return { helper: window.EventImageHelper, wikiCalls, unsplashCalls, storage, options };
}

async function run() {
  // Four consumers asking for the same event should share one Wikipedia call.
  {
    const ctx = loadHelper({ pendingWiki: true });
    const requests = [1, 2, 3, 4].map(() => ctx.helper.resolveEventImage('Moon', 'Moon astronomy'));
    assert.strictEqual(ctx.wikiCalls.length, 1, 'identical concurrent lookups coalesce to one Wikipedia request');
    ctx.options.resolveWiki({ thumbnail: 'https://img.example/moon.jpg' });
    const results = await Promise.all(requests);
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

  // NEO catalog identifiers are not Wikipedia page titles and must skip REST calls.
  {
    const ctx = loadHelper({ unsplashUrl: 'https://img.example/neo.jpg' });
    const result = await ctx.helper.resolveEventImage('NEO: 2020 BK13', 'NEO: 2020 BK13 astronomy');
    assert.strictEqual(result, 'https://img.example/neo.jpg', 'NEO uses the image-search fallback');
    assert.deepStrictEqual(ctx.wikiCalls, [], 'NEO does not call Wikipedia');
    assert.strictEqual(ctx.unsplashCalls.length, 1, 'NEO makes one fallback image request');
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
