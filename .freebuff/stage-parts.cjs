#!/usr/bin/env node
/**
 * .freebuff/stage-parts.cjs — scratch helper (not product code).
 *
 * The checkout carries several unrelated work-in-progress changes in the same
 * files (`package.json` has the dependency overrides; `AGENTS.md` has the
 * offline-map/window-bridge paragraph). This stages ONLY the hunks that belong
 * to a given change into the index, via `git apply --cached`, so the commit is
 * exactly that change while the working tree keeps everything else.
 *
 * Usage: node .freebuff/stage-parts.cjs <file> <exclude-substring> [...]
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const GIT = '/opt/homebrew/bin/git';
const ROOT = path.resolve(__dirname, '..');

function git(args) {
  return execFileSync(GIT, args, { cwd: ROOT, encoding: 'utf8' });
}

const [file, ...excludes] = process.argv.slice(2);
if (!file) {
  console.error('usage: node .freebuff/stage-parts.cjs <file> [exclude-substring ...]');
  process.exit(2);
}

const diff = git(['diff', '--no-color', '--', file]);
if (!diff.trim()) {
  console.error('[stage-parts] no unstaged changes for ' + file);
  process.exit(1);
}

const lines = diff.split('\n');
const firstHunk = lines.findIndex((l) => l.startsWith('@@'));
const header = lines.slice(0, firstHunk);

const hunks = [];
let current = null;
for (const line of lines.slice(firstHunk)) {
  if (line.startsWith('@@')) {
    if (current) hunks.push(current);
    current = [line];
  } else if (current) {
    current.push(line);
  }
}
if (current) hunks.push(current);

const isExcluded = (hunk) => excludes.some((ex) => hunk.some((l) => l.includes(ex)));
const kept = hunks.filter((h) => !isExcluded(h));
const dropped = hunks.filter(isExcluded);
if (!kept.length) {
  console.error('[stage-parts] every hunk was excluded for ' + file);
  process.exit(1);
}

while (kept.length && kept[kept.length - 1].slice(-1)[0] === '') kept[kept.length - 1].pop();

const patchPath = path.join(ROOT, '.freebuff', file.replace(/[\\/]/g, '_') + '.patch');
fs.writeFileSync(patchPath, header.concat(kept.flat()).join('\n') + '\n');
git(['apply', '--cached', '--whitespace=nowarn', patchPath]);
console.log('[stage-parts] staged ' + kept.length + ' hunk(s) of ' + file
  + (dropped.length ? ', left ' + dropped.length + ' in the working tree' : ''));
