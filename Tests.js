/**
 * Unit tests for the Packing and Gear utility logic.
 * These tests verify the server-side "Source of Truth" operations.
 * To execute: Open the Apps Script editor, select 'runAllPackingTests', and click 'Run'.
 */
function runAllPackingTests() {
  const tester = new SimpleTester();

  // 1. Test GearUtils.normalize
  // Verifies that UI decorative elements don't break the data matching
  tester.group("CommonUtils Normalization", () => {
    tester.assert(CommonUtils.normalizeGearName("<b>Tent</b> ⛺") === "tent", "Should strip HTML and Emojis");
    tester.assert(CommonUtils.normalizeGearName("UL Windbreaker") === "windbreaker", "Should strip 'UL' modifier");
    tester.assert(CommonUtils.normalizeGearName("  Heavy   Socks  ") === "socks", "Should collapse whitespace and strip modifiers");
    tester.assert(CommonUtils.normalizeGearName(null) === "", "Should handle null gracefully");
  });

  // 2. Test Packing Logic (State Management)
  tester.group("Packing State Management", () => {
    const store = PropertiesService.getUserProperties();
    const original = store.getProperty('PACKED_ITEMS');
    
    try {
      // Setup clean state
      store.setProperty('PACKED_ITEMS', JSON.stringify([]));

      // Single toggle
      toggleItemPacked("Quilt 🛌", true);
      let packed = PackingService.getPackedItems();
      tester.assert(packed.includes("Quilt 🛌"), "Should pack a single item");

      toggleItemPacked("Quilt 🛌", false);
      packed = PackingService.getPackedItems();
      tester.assert(!packed.includes("Quilt 🛌"), "Should unpack a single item");

      // Bulk toggle
      const batch = ["Stove", "Fuel", "Spork"];
      toggleMultipleItemsPacked(batch, true);
      packed = PackingService.getPackedItems();
      tester.assert(batch.every(i => packed.includes(i)), "Should bulk pack items");

      toggleMultipleItemsPacked(["Stove", "Spork"], false);
      packed = PackingService.getPackedItems();
      tester.assert(!packed.includes("Stove") && packed.includes("Fuel"), "Should bulk unpack specific items");

    } finally {
      // Restore original user state to avoid side effects
      if (original) store.setProperty('PACKED_ITEMS', original);
      else store.deleteProperty('PACKED_ITEMS');
    }
  });

  // 3. Test Keyword Persistence
  tester.group("Dynamic Item Keywords", () => {
    // Verifies that dynamic mission items are correctly identified by the sanity check
    tester.assert(CommonUtils.normalizeGearName("💧 Water (Human): 1.5L").includes("water"), "Keyword 'water' should match normalized hydration");
    tester.assert(CommonUtils.normalizeGearName("🍎 Food (Human)").includes("food"), "Keyword 'food' should match normalized nutrition");
  });

  // 4. Test UI Rendering Attributes
  // Ensures the HTML generated for gear rows contains the critical data-attributes
  // required for client-side synchronization and footer updates.
  tester.group("UI Component Integrity", () => {
    const itemName = "Sleeping Bag 🛌";
    const weight = 0.85;
    const html = SituationReportView.renderPackableItem(itemName, false, weight, "🛌", "Sleep", false, false, true);
    
    // Check for attributes required by updateAllFooters and togglePackItem
    tester.assert(html.includes(`data-name="Sleeping Bag"`), "HTML should contain raw name attribute");
    tester.assert(html.includes(`data-norm-name="sleeping bag"`), "HTML should contain normalized name attribute");
    tester.assert(html.includes(`data-weight="${weight}"`), "HTML should contain weight attribute");
    
    // Check for interaction safety
    tester.assert(html.includes('onclick="event.stopPropagation(); togglePackItem'), "Icon should have stopPropagation to prevent tooltip bubbling");
    tester.assert(html.includes('style="color: #e67e22; font-weight: 800;"'), "Should apply recommended tactical styling");
  });

  tester.report();
}

/**
 * Minimalistic testing helper for GAS environment.
 */
class SimpleTester {
  constructor() {
    this.results = [];
    this.currentGroup = "";
  }
  group(name, fn) {
    this.currentGroup = name;
    fn();
  }
  assert(condition, desc) {
    this.results.push({ group: this.currentGroup, desc, pass: !!condition });
  }
  report() {
    console.log("🚀 UL TRIP PLANNER: TEST SUITE REPORT");
    console.log("======================================");
    let passed = 0;
    this.results.forEach(r => {
      const icon = r.pass ? "✅" : "❌";
      console.log(`${icon} [${r.group}] ${r.desc}`);
      if (r.pass) passed++;
    });
    console.log("======================================");
    console.log(`Summary: ${passed}/${this.results.length} Tests Passed`);
    if (passed < this.results.length) {
      throw new Error("One or more unit tests failed. Check logs.");
    }
  }
}