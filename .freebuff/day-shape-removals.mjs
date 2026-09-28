const { GearKit: GK } = await import('../src/services/GearKit.mjs');
if (!GK.categoryInShape || !GK.shapeTrimmedLayers) { console.log('MISSING EXPORT'); process.exit(1); }
const cats = ['Clothing','Companion','Sleep','Shelter','Cook & Hydration','Essentials','Other'];
for (const c of cats) {
  console.log(c.padEnd(18), 'inShape(day)=', GK.categoryInShape(c,'day'), ' trimmed(day,any)=', JSON.stringify(GK.shapeTrimmedLayers('day', c, 'any')));
}
console.log('kitchen, running :', JSON.stringify(GK.shapeTrimmedLayers('day','Cook & Hydration','running')));
console.log('kitchen, hiking  :', JSON.stringify(GK.shapeTrimmedLayers('day','Cook & Hydration','hiking')));
console.log('labels:', GK.layerLabel('stove','Cook & Hydration'), '/', GK.layerLabel('winter-fuel','Cook & Hydration'));
