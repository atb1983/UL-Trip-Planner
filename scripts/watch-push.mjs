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

watchDirectory(rootDir);
walk(rootDir);

process.on("SIGINT", () => {
  for (const watcher of watchers) watcher.close();
  console.log("\n[watch] Stopped.");
  process.exit(0);
});
