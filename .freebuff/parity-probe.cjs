'use strict';
(async () => {
  const url = require('url').pathToFileURL(require('path').join(__dirname, '..', 'src', 'services', 'GearKit.mjs')).href;
  const GK = (await import(url)).GearKit;
  const names = (cat, band, mode, shape, wx) => (GK.suggestFor(cat, band, 'hiking', mode, shape, wx) || []).map(e => e.layer + ':' + e.name + (e.must ? ' [must]' : ''));
  console.log('inShape Sleep day/overnight:', GK.categoryInShape('Sleep', 'day'), GK.categoryInShape('Sleep', 'overnight'));
  console.log('inShape Shelter day/overnight:', GK.categoryInShape('Shelter', 'day'), GK.categoryInShape('Shelter', 'overnight'));
  console.log('Sleep range2_5 recommended day   :', names('Sleep', 'range2_5', 'recommended', 'day', 'clear'));
  console.log('Sleep range2_5 recommended night :', names('Sleep', 'range2_5', 'recommended', 'overnight', 'clear'));
  console.log('Essentials gt18 recommended day  :', names('Essentials', 'gt18', 'recommended', 'day', 'clear'));
  console.log('Essentials gt18 recommended night:', names('Essentials', 'gt18', 'recommended', 'overnight', 'clear'));
  console.log('Clothing lt0 rain night          :', names('Clothing', 'lt0', 'recommended', 'overnight', 'rain'));
  console.log('layerLabel static                :', GK.layerLabel('static'), '|', GK.layerLabel('static', 'Sleep'));
})();
