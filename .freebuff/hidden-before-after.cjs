#!/usr/bin/env node
/**
 * .freebuff/hidden-before-after.cjs — measure the `[hidden]` baseline's effect.
 *
 * Same CSS/JS harvest as hidden-audit.cjs, but instead of reconstructing rule
 * chains it drives the REAL selectors the rules use, in ONE page, with the
 * baseline <style> toggled on/off between measurements. Reports, per target,
 * the computed display while `hidden` is set — before and after the baseline.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const SKIP = /^(public|node_modules|\.git|\.freebuff|desktop|mobile|proposal|docs|fixtures)$/;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.test(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const FILES = walk(ROOT);

const cssParts = [];
for (const f of FILES) {
  const rel = path.relative(ROOT, f);
  if (/\.css$/.test(f)) { cssParts.push({ file: rel, text: fs.readFileSync(f, 'utf8') }); continue; }
  if (!/\.(html|mjs|js)$/.test(f)) continue;
  const text = fs.readFileSync(f, 'utf8');
  const styleRe = /<style[^>]*>([\s\S]*?)<\/style>/g;
  let m;
  while ((m = styleRe.exec(text))) cssParts.push({ file: rel, text: m[1] });
  if (/\.(mjs|js)$/.test(f)) {
    const litRe = /'((?:[^'\\\n]|\\.)*)'/g;
    while ((m = litRe.exec(text))) {
      const s = m[1];
      if (/^[.#&\[\]\w*:>~ ,().-]*\{[^{}]*[:;][^{}]*\}/.test(s) || /^\s*@media[^{]*\{/.test(s)) {
        cssParts.push({ file: rel, text: s.replace(/\\'/g, "'") });
      }
    }
  }
}

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');
const NON_NONE = /display\s*:\s*(?!none\b)([a-z-]+)/;
const rules = [];
const guards = [];
for (const part of cssParts) {
  const text = stripComments(part.text);
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(text))) {
    const sel = m[1].trim().replace(/\s+/g, ' ');
    if (/^\s*@/.test(sel)) continue;
    if (/\[hidden\]/.test(sel)) { guards.push({ file: part.file, sel }); continue; }
    const dm = NON_NONE.exec(m[2]);
    if (!dm) continue;
    rules.push({ file: part.file, sel, display: dm[1] });
  }
}

const selectorOf = (expr) => {
  const s = /getElementById\(\s*'([^']+)'\s*\)/.exec(expr);
  if (s) return '#' + s[1];
  const q = /querySelector(?:All)?\(\s*'([^']+)'\s*\)/.exec(expr);
  if (q) return q[1];
  return null;
};
const tokenOf = (sel) => {
  const id = /#([A-Za-z_$][\w$-]*)/.exec(sel);
  if (id) return id[1];
  const cls = /\.([A-Za-z_$][\w$-]*)/.exec(sel);
  if (cls) return cls[1];
  return null;
};
const targets = new Map();
for (const f of FILES) {
  if (!/\.(mjs|js|html)$/.test(f) || /\.tests\./.test(f)) continue;
  const rel = path.relative(ROOT, f);
  const text = fs.readFileSync(f, 'utf8');
  const decls = new Map();
  const declRe = /(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]{0,220})/g;
  let d;
  while ((d = declRe.exec(text))) if (!decls.has(d[1])) decls.set(d[1], d[2]);
  const toggleRe = /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*|getElementById\([^)]*\)|[A-Za-z_$][\w$]*\.querySelector\([^)]*\))\s*\.hidden\s*=|setAttribute\(\s*'hidden'|toggleAttribute\(\s*'hidden'/g;
  let t;
  while ((t = toggleRe.exec(text))) {
    let expr = t[1] || '';
    if (!expr) {
      const start = Math.max(text.lastIndexOf('\n', t.index) + 1, text.lastIndexOf(';', t.index) + 1, text.lastIndexOf('{', t.index) + 1);
      expr = text.slice(start, t.index + 240);
    }
    let sel = selectorOf(expr);
    if (!sel) {
      const key = expr.trim();
      const decl = decls.get(key) || decls.get((/^([A-Za-z_$][\w$]*)/.exec(key) || [])[1]);
      if (decl) sel = selectorOf(decl);
    }
    if (!sel) continue;
    const tok = tokenOf(sel);
    if (!tok) continue;
    if (!targets.has(tok)) targets.set(tok, []);
    targets.get(tok).push({ file: rel, line: text.slice(0, t.index).split('\n').length });
  }
}

const tokenRe = (tok) => new RegExp('(^|[^\\w-])[.#]?' + tok.replace(/[-]/g, '\\-') + '([^\\w-]|$)');

/** Rebuild one selector as a real element chain, keeping EVERY class in a
 *  compound (so `.a.b` and `:not()` conditions resolve) and putting `hidden`
 *  on the innermost element — the one the display rule targets. */
function chainWithHidden(sel) {
  const parts = sel
    .replace(/::?[a-z-]+(\([^)]*\))?/gi, '')
    .split(/\s*>\s*|\s+/)
    .filter(Boolean);
  let html = '';
  const opens = [];
  parts.forEach((p, i) => {
    const cls = (p.match(/\.[A-Za-z_$][\w$-]*/g) || []).map((c) => c.slice(1));
    const id = (p.match(/#[A-Za-z_$][\w$-]*/) || [''])[0].slice(1);
    const tag = (p.replace(/[.#\[].*$/, '').match(/^[a-z]+/i) || ['div'])[0] || 'div';
    const isLast = i === parts.length - 1;
    html += '<' + tag + (id ? ' id="' + id + '"' : '') + (cls.length ? ' class="' + cls.join(' ') + '"' : '') + (isLast ? ' hidden' : '') + '>';
    opens.push(tag);
  });
  return html + '</div>'.repeat(opens.length);
}

(async () => {
  let browser;
  for (const a of [{ channel: 'msedge' }, { channel: 'chrome' }, {}]) {
    try { browser = await chromium.launch(Object.assign({ headless: true }, a)); break; } catch (_) {}
  }
  if (!browser) { console.error('no browser'); process.exit(1); }
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  // Every `[hidden]` guard (the global baseline in `_preamble.css` AND the
  // component-level `.x[hidden] { display: none !important }` ones) is part of
  // the fix, so the "before" pass disables them — precisely, through the CSSOM,
  // so measure only what the rule says and never edit rule text by hand.
  await page.evaluate((parts) => {
    for (const p of parts) {
      const s = document.createElement('style');
      s.textContent = p;
      document.head.appendChild(s);
    }
  }, cssParts.map((p) => p.text));

  const setGuards = (on) => page.evaluate((enable) => {
    if (!window.__guardStore) window.__guardStore = [];
    const isGuard = (r) => r.selectorText && /\[hidden\]/.test(r.selectorText)
      && r.style && r.style.display === 'none' && !/:not\(\s*\[hidden\]\s*\)/.test(r.selectorText);
    if (enable) {
      for (const rec of window.__guardStore) {
        try { rec.sheet.insertRule(rec.cssText, Math.min(rec.index, rec.sheet.cssRules.length)); } catch (_) {}
      }
      window.__guardStore = [];
      return 0;
    }
    let removed = 0;
    for (const sheet of document.styleSheets) {
      let rules;
      try { rules = sheet.cssRules; } catch (_) { continue; }
      for (let i = rules.length - 1; i >= 0; i--) {
        if (!isGuard(rules[i])) continue;
        window.__guardStore.push({ sheet: sheet, index: i, cssText: rules[i].cssText });
        try { sheet.deleteRule(i); removed++; } catch (_) {}
      }
    }
    return removed;
  }, on);

  const guardsRemoved = await setGuards(false);
  console.log('[hidden] guard rules disabled for the "before" pass:', guardsRemoved);

  const check = (html) => page.evaluate((h) => {
    const host = document.createElement('div');
    host.innerHTML = h;
    document.body.appendChild(host);
    const t = host.querySelector('[hidden]');
    const val = t ? getComputedStyle(t).display : '(none)';
    host.remove();
    return val;
  }, html);

  const rows = [];
  let withHits = 0;
  // "before": the guards are off (the state this change fixed).
  for (const [tok, uses] of targets) {
    const rx = tokenRe(tok);
    const hits = rules.filter((r) => rx.test(r.sel));
    if (!hits.length) continue;
    withHits++;
    let before = 'none';
    let hit = null;
    for (const h of hits) {
      for (const one of h.sel.split(',')) {
        const disp = await check(chainWithHidden(one.trim()));
        if (disp !== 'none') { before = disp; hit = h; break; }
      }
      if (hit) break;
    }
    if (hit) rows.push({ tok, uses, hit, before, after: null });
  }

  // "after": put the guards back and re-measure the same rows.
  await setGuards(true);
  for (const row of rows) {
    let after = 'none';
    const rx = tokenRe(row.tok);
    for (const r of rules.filter((x) => rx.test(x.sel))) {
      for (const one of r.sel.split(',')) {
        const disp = await check(chainWithHidden(one.trim()));
        if (disp !== 'none') after = disp;
      }
      if (after !== 'none') break;
    }
    row.after = after;
  }

  const leakedBefore = rows.filter((r) => r.before !== 'none');
  console.log('hidden-toggle targets:', targets.size);
  console.log('display rules:', rules.length);
  console.log('targets with a competing display rule:', withHits, '(rows kept:', rows.length + ')');
  console.log('PAINTED WHILE HIDDEN before the baseline:', leakedBefore.length);
  console.log('PAINTED WHILE HIDDEN after the baseline:', rows.filter((r) => r.after !== 'none').length);
  for (const r of rows) {
    console.log(`  ${r.before === 'none' ? '·' : '✗'} -> ${r.after === 'none' ? '·' : '✗'}  ${r.tok}  (${r.uses[0].file}:${r.uses[0].line})`);
    if (r.hit) console.log(`        ${r.hit.sel} { display: ${r.hit.display} }  [${r.hit.file}]`);
  }
  fs.writeFileSync(path.join(__dirname, 'hidden-before-after.json'), JSON.stringify(rows, null, 1));
  await browser.close();
})();
