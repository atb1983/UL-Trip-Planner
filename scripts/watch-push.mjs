import { spawn } from "node:child_process";
import { readdirSync, statSync, watch } from "node:fs";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const ignoredDirs = new Set(["node_modules", ".git", ".clasp", "scripts"]);
const watchExts = new Set([".js", ".json", ".html", ".gs", ".ts", ".csv"]);

let debounceTimer = null;
let pushRunning = false;
let pushQueued = false;
const watchers = [];

function shouldWatchFile(filePath) {
  return watchExts.has(path.extname(filePath));
}

function parseCsv(content) {
  const result = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  
  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    const next = content[i+1];
    
    if (inQuotes) {
      if (char === '"') {
        if (next === '"') {
          cell += '"';
          i++; // Skip the next quote
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        row.push(cell);
        cell = '';
      } else if (char === '\r' || char === '\n') {
        row.push(cell);
        if (row.length > 1 || row[0] !== '') {
          result.push(row);
        }
        row = [];
        cell = '';
        if (char === '\r' && next === '\n') i++; // Skip \n
      } else {
        cell += char;
      }
    }
  }
  if (row.length > 0 || cell !== '') {
    row.push(cell);
    result.push(row);
  }
  return result;
}

function compileCsvData() {
  try {
    // 1. Pack items
    const csvPath = path.join(rootDir, "atb1983's Pack.csv");
    let items = [];
    if (fs.existsSync(csvPath)) {
      const csvContent = fs.readFileSync(csvPath, "utf-8");
      const parsed = parseCsv(csvContent);
      if (parsed.length >= 2) {
        const headers = parsed[0].map(h => h.toString().toLowerCase().trim());
        const findIdx = (keys, defaultIdx) => {
          for (const k of keys) {
            const exactIdx = headers.indexOf(k);
            if (exactIdx !== -1) return exactIdx;
          }
          const idx = headers.findIndex(h => keys.some(k => h.includes(k)));
          return idx !== -1 ? idx : defaultIdx;
        };
        const idxName = findIdx(["name", "item"], 0);
        const idxDisplay = headers.findIndex(h => h.includes("display"));
        const idxWeight = findIdx(["weight"], 2);
        const idxCategory = findIdx(["category", "cat"], 3);
        const idxBrand = findIdx(["brand"], -1);
        const idxConsumable = findIdx(["consumable"], -1);
        const idxWorn = findIdx(["worn"], -1);
        const idxIcon = findIdx(["icon"], -1);
        const idxDesc = findIdx(["desc", "description"], -1);
        const idxTemp = findIdx(["temp"], -1);
        const idxImg = findIdx(["image", "img", "imageurl"], -1);
        const idxPrice = findIdx(["price"], -1);
        
        items = parsed.slice(1).map(row => {
          const categoryVal = idxCategory !== -1 && row[idxCategory] ? row[idxCategory].toString().trim() : "Other";
          return {
            name: row[idxName] ? row[idxName].toString().trim() : "",
            displayName: idxDisplay !== -1 && row[idxDisplay] ? row[idxDisplay].toString().trim() : "",
            weight: idxWeight !== -1 ? parseFloat(row[idxWeight]) || 0 : 0,
            category: categoryVal,
            brand: idxBrand !== -1 && row[idxBrand] ? row[idxBrand].toString().trim() : "",
            isConsumable: idxConsumable !== -1 ? (row[idxConsumable] === true || row[idxConsumable] === "TRUE" || row[idxConsumable] === 1 || row[idxConsumable] === "1" || row[idxConsumable] === "true") : false,
            isWorn: idxWorn !== -1 ? (row[idxWorn] === true || row[idxWorn] === "TRUE" || row[idxWorn] === 1 || row[idxWorn] === "1" || row[idxWorn] === "true") : false,
            icon: idxIcon !== -1 && row[idxIcon] && row[idxIcon] !== "Big 3" && row[idxIcon] !== "Pack, Tent, Sleep System" ? row[idxIcon].toString().trim() : "📦",
            desc: idxDesc !== -1 && row[idxDesc] ? row[idxDesc].toString().trim() : "",
            tempRange: idxTemp !== -1 && row[idxTemp] ? row[idxTemp].toString().trim() : "",
            imgUrl: idxImg !== -1 && row[idxImg] ? row[idxImg].toString().trim() : "",
            price: idxPrice !== -1 && row[idxPrice] ? row[idxPrice].toString().trim() : ""
          };
        }).filter(i => !!i.name);
      }
    }

    // 2. Clothing system
    const clothingPath = path.join(rootDir, "UL Hiking System - Clothing & Activities.csv");
    let clothingData = [];
    if (fs.existsSync(clothingPath)) {
      const content = fs.readFileSync(clothingPath, "utf-8");
      clothingData = parseCsv(content);
    }

    // 3. Sleep system
    const sleepPath = path.join(rootDir, "UL Hiking System - Sleep System.csv");
    let sleepData = [];
    if (fs.existsSync(sleepPath)) {
      const content = fs.readFileSync(sleepPath, "utf-8");
      sleepData = parseCsv(content);
    }
    
    const jsContent = `// Auto-generated from CSV fallback files. Do not edit directly.\n` +
      `const STATIC_CLOTHING_DATA = ${JSON.stringify(clothingData, null, 2)};\n\n` +
      `const STATIC_SLEEP_DATA = ${JSON.stringify(sleepData, null, 2)};\n\n` +
      `const STATIC_PACK_DATA = ${JSON.stringify(items, null, 2)};\n`;
      
    fs.writeFileSync(path.join(rootDir, "PackData.js"), jsContent, "utf-8");
    console.log("[watch] Compiled CSV files to PackData.js");
  } catch (err) {
    console.error("[watch] Error compiling CSV:", err.message);
  }
}

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".clasp.json") continue;
    if (ignoredDirs.has(entry.name)) continue;

    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      watchDirectory(fullPath);
      walk(fullPath);
    }
  }
}

function schedulePush(reason) {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => runPush(reason), 500);
}

function runPush(reason) {
  if (pushRunning) {
    pushQueued = true;
    return;
  }

  // Auto compile CSV before pushing
  compileCsvData();

  pushRunning = true;
  console.log(`\n[watch] Change detected: ${reason}`);
  console.log("[watch] Running clasp push...");

  const child = spawn("clasp", ["push"], {
    cwd: rootDir,
    stdio: "inherit"
  });

  child.on("exit", (code) => {
    pushRunning = false;
    console.log(code === 0 ? "[watch] Push complete." : `[watch] Push failed with exit code ${code}.`);

    if (pushQueued) {
      pushQueued = false;
      schedulePush("queued changes");
    }
  });
}

function watchDirectory(dir) {
  try {
    const watcher = watch(dir, (eventType, filename) => {
      if (!filename) {
        schedulePush(`${eventType} in ${path.relative(rootDir, dir)}`);
        return;
      }

      const fullPath = path.join(dir, filename.toString());
      const relativePath = path.relative(rootDir, fullPath);
      const baseName = path.basename(fullPath);

      if (ignoredDirs.has(baseName)) return;

      try {
        if (statSync(fullPath).isDirectory()) {
          watchDirectory(fullPath);
          walk(fullPath);
          schedulePush(`directory change in ${relativePath}`);
          return;
        }
      } catch {
        // File may have been removed; fall through and let the push reconcile state.
      }

      if (shouldWatchFile(fullPath) || !path.extname(fullPath)) {
        schedulePush(`${eventType} ${relativePath}`);
      }
    });

    watchers.push(watcher);
  } catch (error) {
    console.warn(`[watch] Skipping ${dir}: ${error.message}`);
  }
}

console.log(`[watch] Watching ${rootDir}`);
console.log("[watch] Press Ctrl+C to stop.");

// Run compilation once on startup
compileCsvData();

watchDirectory(rootDir);
walk(rootDir);

process.on("SIGINT", () => {
  for (const watcher of watchers) watcher.close();
  console.log("\n[watch] Stopped.");
  process.exit(0);
});
