/**
 * scripts/seed-favourites-data.mjs
 * ==================================
 * TEMPORARY SEED SCRIPT — injects sample favourite places into
 * localStorage so the Favourites panel renders with populated cards.
 *
 * This data will be REMOVED at some point (see audit). It mirrors the
 * sample cards from proposal/dashboard_mockup.html (lines 3069-3173)
 * plus extra items to exercise search filtering, sorting, and the
 * card grid.
 *
 * Usage (browser dev console - paste this):
 *   import('/scripts/seed-favourites-data.mjs').then(m => m.seedLocalStorage());
 *
 * Or call the global helper after the page loads:
 *   seedFavouriteSamples()
 *
 * IMPORTANT: appDataStore.getFavourites() tries MongoDB (via
 * FavoritePlacesRepository.getAll()) first, falling back to localStorage
 * only if MongoDB isn't available. If you're in a dev environment with
 * MongoDB connected, the localStorage seed won't be picked up until
 * you invalidate the store cache. The seedLocalStorage() function
 * handles this by calling window.appDataStore.refresh() after seeding.
 *
 * Delete all sample data:
 *   localStorage.removeItem('td_favourite_places');
 *
 * Or via Node:
 *   import { seedSampleFavourites } from './scripts/seed-favourites-data.mjs';
 *   await seedSampleFavourites(repo);
 */

// ═══════════════════════════════════════════════════════════════════
// SAMPLE DATA — matches mockup cards + extras for search/sort testing
// ═══════════════════════════════════════════════════════════════════

export var SAMPLE_FAVOURITES = [
  {
    id: 'fav-mt-whitney',
    name: 'Mt Whitney Trailhead',
    region: 'Lone Pine',
    country: 'CA',
    lat: 36.5786,
    lon: -118.2923,
    icon: '\u26F0\uFE0F',
    image: 'https://images.unsplash.com/photo-1501555088652-021faa106b9b?auto=format&fit=crop&w=400&q=80',
    tags: ['Peak', 'Park', 'Permit required'],
    wiki: 'https://en.wikipedia.org/wiki/Mount_Whitney',
    excerpt: 'Mount Whitney is the highest summit in the contiguous United States with an elevation of 14,505 feet (4,421 m).',
    notes: 'Permit required for overnight hikes. Check Inyo NF site.',
    createdAt: '2026-06-01T10:00:00Z',
  },
  {
    id: 'fav-half-dome',
    name: 'Half Dome \u00B7 Yosemite',
    region: 'Yosemite NP',
    country: 'CA',
    lat: 37.7459,
    lon: -119.5332,
    icon: '\uD83C\uDF32',
    image: 'https://images.unsplash.com/photo-1472396961693-142e6e269027?auto=format&fit=crop&w=400&q=80',
    tags: ['Park', 'Day hike', 'Iconic'],
    wiki: 'https://en.wikipedia.org/wiki/Half_Dome',
    excerpt: 'Half Dome is a granite dome in Yosemite National Park, known for its unique shape and challenging cable route.',
    notes: 'Cables usually up late May to October. Start before 4 AM.',
    createdAt: '2026-05-15T08:30:00Z',
  },
  {
    id: 'fav-maple-pass',
    name: 'Maple Pass Loop',
    region: 'North Cascades',
    country: 'WA',
    lat: 48.4945,
    lon: -120.7262,
    icon: '\uD83C\uDF42',
    image: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=400&q=80',
    tags: ['Peak', 'Autumn', 'Loop hike'],
    wiki: 'https://www.wta.org/go-hiking/hikes/maple-pass',
    excerpt: 'Maple Pass Loop is a stunning 7.2-mile trail in the North Cascades featuring breathtaking views of Lake Ann.',
    notes: 'Best in late September for larch. Pack bear spray.',
    createdAt: '2026-06-10T14:00:00Z',
  },
  {
    id: 'fav-enchantments',
    name: 'Enchantments TH',
    region: 'Wenatchee NF',
    country: 'WA',
    lat: 47.4719,
    lon: -120.7878,
    icon: '\uD83C\uDFD5\uFE0F',
    image: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=400&q=80',
    tags: ['Overnight', 'Lottery', 'Alpine'],
    wiki: 'https://en.wikipedia.org/wiki/The_Enchantments',
    excerpt: 'The Enchantments is a region in the Alpine Lakes Wilderness of Washington state, featuring alpine scenery and over 700 alpine lakes.',
    notes: 'Lottery permit via recreation.gov. Day hikes are permit-free.',
    createdAt: '2026-04-20T09:15:00Z',
  },
  {
    id: 'fav-pct-section-b',
    name: 'PCT Section B (Cabazon to I-10)',
    region: 'San Jacinto Mountains',
    country: 'CA',
    lat: 33.9200,
    lon: -116.7700,
    icon: '\uD83E\uDD7E',
    tags: ['Long-distance', 'Desert', 'Water cache'],
    wiki: 'https://en.wikipedia.org/wiki/Pacific_Crest_Trail',
    excerpt: 'Section B of the PCT crosses the San Jacinto Mountains with significant elevation gain and sparse water.',
    notes: 'Carry 6L+ water. Check fire closures.',
    createdAt: '2026-03-01T07:00:00Z',
  },
  {
    id: 'fav-glacier-point',
    name: 'Glacier Point',
    region: 'Yosemite NP',
    country: 'CA',
    lat: 37.7308,
    lon: -119.5738,
    icon: '\uD83C\uDFD4\uFE0F',
    tags: ['Viewpoint', 'Park', 'Short hike'],
    wiki: 'https://en.wikipedia.org/wiki/Glacier_Point',
    excerpt: 'Glacier Point offers one of the most spectacular views of Yosemite Valley, Half Dome, and the High Sierra.',
    notes: 'Road opens late May. Check NPS site.',
    createdAt: '2026-07-01T11:00:00Z',
  },
  {
    id: 'fav-eagle-creek',
    name: 'Eagle Creek Trail - Tunnel Falls',
    region: 'Columbia River Gorge',
    country: 'OR',
    lat: 45.6380,
    lon: -121.9260,
    icon: '\uD83C\uDF0A',
    image: 'https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=400&q=80',
    tags: ['Waterfall', 'Gorge', 'Tunnel'],
    wiki: 'https://en.wikipedia.org/wiki/Eagle_Creek_Trail',
    excerpt: 'Eagle Creek Trail features numerous waterfalls and a trail carved into sheer cliff walls in the Columbia Gorge.',
    notes: 'Check trail closures. Permits in high season.',
    createdAt: '2026-05-28T16:30:00Z',
  },
  {
    id: 'fav-angels-landing',
    name: 'Angels Landing',
    region: 'Zion NP',
    country: 'UT',
    lat: 37.2700,
    lon: -112.9470,
    icon: '\u26F0\uFE0F',
    tags: ['Permit lottery', 'Exposure', 'Classic'],
    wiki: 'https://en.wikipedia.org/wiki/Angels_Landing',
    excerpt: 'Angels Landing is a 1,488-foot rock formation in Zion with a famous chain-assisted hike to the summit.',
    notes: 'Permit lottery on recreation.gov. Not for fear of heights.',
    createdAt: '2026-06-20T13:00:00Z',
  },
  {
    id: 'fav-kalalau',
    name: 'Kalalau Trail',
    region: 'Kauai',
    country: 'HI',
    lat: 22.1750,
    lon: -159.5500,
    icon: '\uD83C\uDF34',
    tags: ['Coastal', 'Overnight', 'Remote'],
    wiki: 'https://en.wikipedia.org/wiki/Kalalau_Trail',
    excerpt: 'The Kalalau Trail on Kauai offers dramatic sea cliffs, pristine beaches, and tropical valleys.',
    notes: 'Permit required. Check flash flood warnings.',
    createdAt: '2026-02-14T12:00:00Z',
  },
  {
    id: 'fav-longs-peak',
    name: 'Longs Peak - Keyhole Route',
    region: 'Rocky Mountain NP',
    country: 'CO',
    icon: '\uD83C\uDFD4\uFE0F',
    tags: ['14er', 'Scramble', 'Alpine start'],
    notes: 'Class 3 scramble with exposure. Start before 3 AM.',
    createdAt: '2026-05-10T08:00:00Z',
  },
  {
    id: 'fav-local-spot',
    name: 'Secret Swimming Hole',
    region: 'Local Hills',
    country: 'CA',
    icon: '\uD83C\uDFCA',
    tags: ['Secret', 'Water', 'Summer'],
    notes: 'Access via unmarked trail past the old oak tree.',
    createdAt: '2026-07-05T18:00:00Z',
  },
];

// ── Inject into localStorage (browser context) ──────────────────────
export function seedLocalStorage() {
  if (typeof localStorage === 'undefined') {
    console.warn('[seed-favourites] No localStorage - are you in Node?');
    return;
  }
  try {
    localStorage.setItem('td_favourite_places', JSON.stringify(SAMPLE_FAVOURITES));
    console.log('[seed-favourites] Injected', SAMPLE_FAVOURITES.length, 'sample favourites into localStorage');

    // Invalidate the appDataStore cache so it re-reads from localStorage
    // on the next getFavourites() call. If MongoDB is connected, it will
    // still return [] (no Mongo data) and never read localStorage.
    // In that case, also override the store's internal cache directly.
    if (typeof window !== 'undefined' && window.appDataStore) {
      if (typeof window.appDataStore.refresh === 'function') {
        window.appDataStore.refresh().then(function () {
          console.log('[seed-favourites] appDataStore cache invalidated and reloaded');
        }).catch(function (err) {
          console.warn('[seed-favourites] appDataStore.refresh() failed:', err);
        });
      }
    }

    // If appDataStore isn't on window yet, try the global variable directly.
    if (typeof appDataStore !== 'undefined' && typeof appDataStore.refresh === 'function') {
      appDataStore.refresh().then(function () {
        console.log('[seed-favourites] global appDataStore refreshed');
      }).catch(function () {});
    }

    console.log('[seed-favourites] To remove: localStorage.removeItem("td_favourite_places")');
  } catch (e) {
    console.error('[seed-favourites] Failed:', e);
  }
}

// ── Inject into MongoDB via FavoritePlacesRepository (Node context) ──
export async function seedSampleFavourites(repo) {
  if (!repo || typeof repo.addMany !== 'function') {
    throw new Error('[seed-favourites] repo.addMany is required');
  }
  var result = await repo.addMany(SAMPLE_FAVOURITES);
  console.log('[seed-favourites] Injected', result.insertedCount, 'sample favourites into MongoDB');
  return result;
}

// Auto-run if in browser context
if (typeof window !== 'undefined') {
  window.SAMPLE_FAVOURITES = SAMPLE_FAVOURITES;
  window.seedFavouriteSamples = seedLocalStorage;
}
