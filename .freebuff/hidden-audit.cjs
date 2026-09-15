#!/usr/bin/env node
/**
 * .freebuff/hidden-audit.cjs — find every place JS toggles `hidden` on an
 * element that CSS gives a `display` value.
 *
 * An author `display` declaration always beats the UA `[hidden] { display:none }`
 * rule, so any unguarded display rule on a hidden-toggled element makes the
 * attribute a no-op — the element keeps painting.
 *
 *   1. extract JS toggle targets (the element each `.hidden = …` /
 *      set/removeAttribute('hidden') reaches, following one variable hop),
 *   2. collect ALL app CSS — stylesheets, <style> blocks in HTML, and CSS
 *      string literals in JS (module CSS is built by string concat),
 *   3. for every target token, list the display-setting rules whose selector
 *      uses that token, and decide each one: guarded by a `[hidden]` rule
 *      (its own or a sibling) or a LEAK,
 *   4. verify every candidate in a real browser by reconstructing the rule's
 *      own ancestor chain and reading getComputedStyle() with `hidden` set.
 *
 *   node .freebuff/hidden-audit.cjs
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

// ── 1. CSS harvest ────────────────────────────────────────────────────────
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
const CSS_ALL = cssParts.map((p) => p.text).join('\n');

const NON_NONE = /display\s*:\s*(?!none\b)([a-z-]+)/;
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');
const rules = []; // display-setting rules (non-none)
const guards = []; // rules that force display:none under [hidden]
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

// ── 2. JS toggle targets ─────────────────────────────────────────────────
const targets = new Map(); // token -> [{file, line, kind}]
const selectorOf = (expr) => {
  const s = /getElementById\(\s*'([^']+)'\s*\)/.exec(expr);
  if (s) return '#' + s[1];
  const q = /querySelector(?:All)?\(\s*'([^']+)'\s*\)/.exec(expr);
  if (q) return q[1];
  return null;
};
// reduce a selector to the single class/id token we can look up in CSS
function tokenOf(sel) {
  const id = /#([A-Za-z_$][\w$-]*)/.exec(sel);
  if (id) return { token: id[1], kind: 'id' };
  const cls = /\.([A-Za-z_$][\w$-]*)/.exec(sel);
  if (cls) return { token: cls[1], kind: 'class' };
  const bare = /^([A-Za-z_$][\w$-]*)$/.exec(sel.replace(/^[.#]/, ''));
  if (bare) return { token: bare[1], kind: 'class' };
  return null;
}

for (const f of FILES) {
  if (!/\.(mjs|js|html)$/.test(f) || /\.tests\./.test(f)) continue;
  const rel = path.relative(ROOT, f);
  const text = fs.readFileSync(f, 'utf8');
  const decls = new Map();
  const declRe = /(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]{0,220})/g;
  let d;
  while ((d = declRe.exec(text))) if (!decls.has(d[1])) decls.set(d[1], d[2]);

  const toggleRe = /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*|getElementById\([^)]*\)|[A-Za-z_$][\w$]*\.querySelector\([^)]*\))\s*\.hidden\s*=|setAttribute\(\s*'hidden'|removeAttribute\(\s*'hidden'|toggleAttribute\(\s*'hidden'/g;
  let t;
  while ((t = toggleRe.exec(text))) {
    let expr = t[1] || '';
    if (!expr) {
      const start = Math.max(text.lastIndexOf('\n', t.index) + 1, text.lastIndexOf(';', t.index) + 1, text.lastIndexOf('{', t.index) + 1);
      expr = text.slice(start, t.index + 240);
    }
    let sel = selectorOf(expr);
    if (!sel) {
      // one variable hop only, and ONLY when it resolves through
      // getElementById / querySelector — a bare string literal is often a
      // helper-built id suffix, not a selector, and guessing there is noise.
      const key = expr.trim();
      const decl = decls.get(key) || decls.get((/^([A-Za-z_$][\w$]*)/.exec(key) || [])[1]);
      if (decl) sel = selectorOf(decl);
    }
    if (!sel) continue;
    const tk = tokenOf(sel);
    if (!tk) continue;
    const line = text.slice(0, t.index).split('\n').length;
    if (!targets.has(tk.token)) targets.set(tk.token, []);
    targets.get(tk.token).push({ file: rel, line, kind: tk.kind });
  }
}

// ── 3. Pair targets with display rules ───────────────────────────────────
const tokenRe = (tok) => new RegExp('(^|[^\\w-])[.#]?' + tok.replace(/[-]/g, '\\-') + '([^\\w-]|$)');
const findings = [];
for (const [tok, uses] of targets) {
  const rx = tokenRe(tok);
  const hits = rules.filter((r) => rx.test(r.sel));
  if (!hits.length) continue;
  // A guard anywhere in the sheet for this token (e.g.
  // `.thing[hidden] { display: none; }`) resolves it — the hidden attribute
  // then wins whatever the display rule says.
  const guardedBy = guards.filter((g) => rx.test(g.sel));
  if (guardedBy.length) continue;
  findings.push({ token: tok, uses, hits });
}

// ── 4. Browser verification of each finding ─────────────────────────────
const VOID = /^(input|img|br|hr|area|base|col|embed|source|track|wbr)$/i;
/** Rebuild one selector as nested elements so the rule can actually match, and
 *  put `hidden` on the innermost (the element the rule gives a display to). */
const buildChain = (sel) => {
  const parts = sel.replace(/::?[a-z-]+(\([^)]*\))?/gi, '').split(/\s*>\s*|\s+/).filter(Boolean);
  let html = '';
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const cls = (p.match(/\.[A-Za-z_$][\w$-]*/g) || []).map((c) => c.slice(1));
    const id = (p.match(/#[A-Za-z_$][\w$-]*/) || [''])[0].slice(1);
    const tag = ((p.replace(/[.#\[\]].*$/, '').match(/^[a-z]+/i) || ['div'])[0]) || 'div';
    const isLast = i === parts.length - 1;
    html += '<' + tag + (id ? ' id="' + id + '"' : '') + (cls.length ? ' class="' + cls.join(' ') + '"' : '')
      + (isLast ? ' hidden' : '') + '>';
    if (isLast && VOID.test(tag)) html += '</div>';
  }
  for (let i = 0; i < parts.length; i++) html += '</div>';
  // a rule whose compound ends at the last part is the one under test; if the
  // innermost node is void (no children), the wrapper still carries it.
  return html;
};

(async () => {
  let browser;
  for (const a of [{ channel: 'msedge' }, { channel: 'chrome' }, {}]) {
    try { browser = await chromium.launch(Object.assign({ headless: true }, a)); break; } catch (_) {}
  }
  if (!browser) { console.error('no browser'); process.exit(1); }
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><head></head><body></body></html>');
  // ONE <style> per harvested part: concatenating them lets a single
  // unterminated comment swallow every later rule (measured: 71 rules parsed
  // out of 4449 when they were joined).
  const injected = await page.evaluate((parts) => {
    let rules = 0;
    for (const p of parts) {
      const s = document.createElement('style');
      s.textContent = p;
      document.head.appendChild(s);
      try { rules += s.sheet ? s.sheet.cssRules.length : 0; } catch (_) {}
    }
    return { sheets: document.styleSheets.length, rules };
  }, cssParts.map((p) => p.text));
  console.log('oracle stylesheets:', injected.sheets, '| parsed rules:', injected.rules);

  const verified = [];
  const checkChain = (chainHtml) => page.evaluate((h2) => {
    const host = document.createElement('div');
    host.innerHTML = h2;
    document.body.appendChild(host);
    const target = host.querySelector('[hidden]');
    const out = target ? getComputedStyle(target).display : '(no target)';
    host.remove();
    return out;
  }, chainHtml);

  for (const f of findings) {
    let leaked = false;
    let lastChain = '';
    for (const h of f.hits) {
      // a comma-grouped rule is evaluated per selector
      for (const one of h.sel.split(',')) {
        const chainHtml = buildChain(one.trim());
        const disp = await checkChain(chainHtml);
        lastChain = chainHtml;
        if (disp !== 'none') {
          leaked = true;
          verified.push(Object.assign({}, f, { rule: h, selector: one.trim(), chain: chainHtml, computedDisplayWhileHidden: disp }));
          break;
        }
      }
      if (leaked) break;
    }
    if (!leaked) f.computedDisplayWhileHidden = 'none';
  }

  const real = verified.filter((v) => v.computedDisplayWhileHidden !== 'none');
  console.log('hidden-toggle targets:', targets.size);
  console.log('display rules in app CSS:', rules.length);
  console.log('targets with an UNGUARDED display rule:', findings.length);
  console.log('CONFIRMED LEAKS (hidden ignored):', real.length);
  const byToken = new Map();
  for (const v of real) {
    if (!byToken.has(v.token)) byToken.set(v.token, { uses: v.uses, rules: [] });
    byToken.get(v.token).rules.push(v.rule);
  }
  for (const [tok, info] of [...byToken].slice(0, 60)) {
    console.log('\n  ' + tok);
    for (const r of info.rules.slice(0, 3)) console.log('      ' + r.sel + '  -> display:' + r.display + '   [' + r.file + ']');
    for (const u of info.uses.slice(0, 3)) console.log('      toggled at ' + u.file + ':' + u.line);
  }
  fs.writeFileSync(path.join(__dirname, 'hidden-audit.json'), JSON.stringify({ tokens: [...targets], findings, verified: real }, null, 1));
  await browser.close();
})();
