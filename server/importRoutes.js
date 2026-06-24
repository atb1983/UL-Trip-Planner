/**
 * Import Routes
 * Handles CSV import and demo data loading
 */

const express = require('express');
const router = express.Router();
const fs = require('fs').promises;
const path = require('path');

/**
 * POST /api/import/csv
 * Imports gear data from CSV
 */
router.post('/csv', async (req, res) => {
  try {
    const { category, rows } = req.body;

    if (!category || !rows || !Array.isArray(rows)) {
      return res.status(400).json({ error: 'Invalid request: category and rows array required' });
    }

    // TODO: Save to MongoDB
    // For now, save to a local JSON file as cache
    const cacheDir = path.join(__dirname, '..', 'cache');
    const cacheFile = path.join(cacheDir, 'gear-data.json');

    // Ensure cache directory exists
    await fs.mkdir(cacheDir, { recursive: true });

    // Load existing cache
    let cache = {};
    try {
      const existingData = await fs.readFile(cacheFile, 'utf8');
      cache = JSON.parse(existingData);
    } catch (e) {
      // File doesn't exist yet, start fresh
      cache = {};
    }

    // Add new data
    cache[category] = {
      importedAt: new Date().toISOString(),
      rows: rows
    };

    // Save cache
    await fs.writeFile(cacheFile, JSON.stringify(cache, null, 2));

    console.log(`✅ Imported ${rows.length} rows for ${category}`);

    res.json({
      success: true,
      message: `Successfully imported ${rows.length} items for ${category}`,
      category: category,
      count: rows.length
    });

  } catch (error) {
    console.error('CSV import error:', error);
    res.status(500).json({ error: 'Failed to import CSV data: ' + error.message });
  }
});

/**
 * POST /api/import/demo
 * Loads demo/sample gear data
 */
router.post('/demo', async (req, res) => {
  try {
    // Demo data for Clothing & Activities
    const clothingDemo = [
      ['Item', 'Category', 'Weight (g)', 'Notes'],
      ['Merino Base Layer', 'Clothing', '150', 'Lightweight merino wool'],
      ['Ultralight Jacket', 'Clothing', '200', 'Down jacket, 800 fill'],
      ['Rain Shell', 'Clothing', '250', 'Gore-Tex Paclite'],
      ['Hiking Pants', 'Clothing', '300', 'Quick-dry fabric'],
      ['Wool Socks (pair)', 'Clothing', '50', 'Merino wool'],
      ['Trail Runners', 'Footwear', '600', 'Minimalist shoes'],
      ['Trekking Poles', 'Equipment', '500', 'Carbon fiber'],
      ['Headlamp', 'Equipment', '100', 'LED, 200 lumens'],
      ['Water Filter', 'Equipment', '80', 'Sawyer Mini'],
      ['First Aid Kit', 'Medical', '150', 'Basic supplies']
    ];

    // Demo data for Sleep System
    const sleepDemo = [
      ['Item', 'Category', 'Weight (g)', 'Notes'],
      ['Ultralight Tent', 'Shelter', '1000', '1 person, 3 season'],
      ['Sleeping Bag', 'Sleep', '800', '20°F rating, down'],
      ['Sleeping Pad', 'Sleep', '400', 'Inflatable, R-value 3.5'],
      ['Pillow', 'Sleep', '80', 'Inflatable'],
      ['Ground Cloth', 'Shelter', '200', 'Polyethylene']
    ];

    // Save to cache
    const cacheDir = path.join(__dirname, '..', 'cache');
    const cacheFile = path.join(cacheDir, 'gear-data.json');

    await fs.mkdir(cacheDir, { recursive: true });

    const cache = {
      'Clothing & Activities': {
        importedAt: new Date().toISOString(),
        rows: clothingDemo
      },
      'Sleep System': {
        importedAt: new Date().toISOString(),
        rows: sleepDemo
      }
    };

    await fs.writeFile(cacheFile, JSON.stringify(cache, null, 2));

    console.log('✅ Loaded demo gear data');

    res.json({
      success: true,
      message: 'Demo data loaded successfully',
      categories: Object.keys(cache),
      count: clothingDemo.length + sleepDemo.length
    });

  } catch (error) {
    console.error('Demo data load error:', error);
    res.status(500).json({ error: 'Failed to load demo data: ' + error.message });
  }
});

/**
 * GET /api/import/status
 * Checks if gear data exists
 */
router.get('/status', async (req, res) => {
  try {
    const cacheDir = path.join(__dirname, '..', 'cache');
    const cacheFile = path.join(cacheDir, 'gear-data.json');

    try {
      const data = await fs.readFile(cacheFile, 'utf8');
      const cache = JSON.parse(data);
      
      const hasClothing = !!cache['Clothing & Activities'];
      const hasSleep = !!cache['Sleep System'];

      res.json({
        hasData: hasClothing || hasSleep,
        categories: {
          clothing: hasClothing,
          sleep: hasSleep
        },
        lastUpdated: cache['Clothing & Activities']?.importedAt || cache['Sleep System']?.importedAt
      });
    } catch (e) {
      // Cache file doesn't exist
      res.json({
        hasData: false,
        categories: {
          clothing: false,
          sleep: false
        },
        lastUpdated: null
      });
    }
  } catch (error) {
    console.error('Status check error:', error);
    res.status(500).json({ error: 'Failed to check import status' });
  }
});

module.exports = router;