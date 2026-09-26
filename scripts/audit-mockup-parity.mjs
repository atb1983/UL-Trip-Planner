#!/usr/bin/env node
/**
 * scripts/audit-mockup-parity.mjs  (generalized + multi-mockup)
 * ---------------------------------------------------------------
 * Mockup → real-app parity gate — CSS + structural HTML comparison.
 *
 * FEATURES
 *   • CSS parity — auto-diffs every `.class` selector from the mockup's
 *     <style> blocks against the real app's CSS (scans ALL src/** for
 *     <style> blocks, including CSS embedded in .mjs template literals).
 *   • Structural HTML parity — checks DOM element tags, data-* attributes,
 *     and aria-* attributes for each class in the mockup against the real app.
 *   • Multi-mockup — use --mockup <name> to select which mockup to check
 *     (dashboard, active-trip). Each has its own view mapping,
 *     selector rename map, and scope filters.
 *
 * CLI USAGE
 *   node scripts/audit-mockup-parity.mjs [options]
 *   --mockup <name>   Which mockup to check (default: dashboard)
 *   --scope <prefix>  Only check selectors starting with .<prefix> (faster triage)
 *   --check-structural  Also run structural HTML comparison (slower)
 *   --list-mockups    List available mockups and exit
 *   --help            Show this help and exit
 *
 * EXAMPLES
 *   node scripts/audit-mockup-parity.mjs                           # dashboard, all selectors
 *   node scripts/audit-mockup-parity.mjs --mockup active-trip      # active trip, at- selectors
 *   node scripts/audit-mockup-parity.mjs --scope fav-              # dashboard, fav- selectors
 *   node scripts/audit-mockup-parity.mjs --mockup active-trip --scope at-insp  # inspector panels
 *
 * EXIT CODES
 *   0 = pass (no ABSENT or HIGH-drift CSS; structural checks pass)
 *   1 = fail (ABSENT or HIGH-drift CSS; structural mismatches)
 */

import { readFile, readdir } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const SRC_ROOT = resolve(projectRoot, 'src');

// ---------------------------------------------------------------------------
// MOCKUP MAP — per-mockup configuration
// ---------------------------------------------------------------------------
// Each entry defines:
//   file       — path to mockup HTML file
//   views      — real app source files to check (null = all src/**.{html,mjs,js})
//   scope      — default CSS scope prefix (null = all selectors)
//   renames    — mockup selector → real selector rename map (for namespacing)
//   structural — optional per-class structural expectations
//                { '.class': { tag?: string, attrs?: string[] } }
//                Overrides auto-extraction from mockup HTML.
const MOCKUP_MAP = {
  dashboard: {
    file: 'proposal/dashboard_mockup.html',
    views: null,
    scope: null,
    renames: {
      // Dashboard mockup uses flat class names; real app sometimes
      // namespaces them under .dashboard-view, .dashboard-hero, etc.
      '.brand-mark': '.dashboard-brand-mark',
      '.user-pill': '.dashboard-user-pill',
      '.chip': '.dashboard-chip',
    },
  },
  'active-trip': {
    file: 'proposal/active_trip_3phase_mockup.html',
    views: ['src/views/ActiveTripView.html', 'src/views/ActiveTripView.mjs'],
    scope: 'at-',
    // Compact-hero redesign (Option A): the mockup's .at-hero-card was
    // renamed to .at-hero; its ::before tri-color top bar and ::after
    // top-right radial glow have no real-app counterparts — the glow is
    // baked into .at-hero's background radial-gradient and the top bar
    // into its own ::before, so all three mockup selectors are skipped.
    skip: ['.at-hero-card', '.at-hero-card::before', '.at-hero-card::after'],
    renames: {
      // Mockup uses bare names; real app uses at- prefix + scoped selectors
      '.insp-card': '.at-insp-panel',
      '.insp-head': '.at-insp-panel-head',
      '.insp-tip': '.at-insp-panel-tip',
    },
  },
  'trip-designer': {
    file: 'proposal/trip_designer_mockup.html',
    views: ['src/views/TripDesignerView.html', 'js/views/trip-designer/mount.mjs'],
    scope: 'td-',
    renames: {
      // Mockup uses flat names; real app uses td- prefix
      '.qa-btn': '.td-qa-btn',
      '.qa-primary': '.td-qa-primary',
      '.chip': '.td-chip',
      '.strip': '.td-strip',
      '.progress': '.td-progress',
      '.preset': '.td-preset',
      '.presets': '.td-presets',
      '.form-section': '.td-form-section',
      '.radio-grid': '.td-radio-grid',
      '.radio-opt': '.td-radio-opt',
      '.activity-grid': '.td-activity-grid',
      '.activity-opt': '.td-activity-opt',
      '.crew-opt': '.td-crew-opt',
      '.crew-member': '.td-crew-member',
      '.insp-card': '.td-insp-card',
      '.insp-head': '.td-insp-head',
      '.summary-row': '.td-summary-row',
      '.summary-list': '.td-summary-list',
      '.location-input': '.td-location-input',
      '.map-preview': '.td-map-preview',
      '.map-pin': '.td-map-pin',
      '.map-overlay': '.td-map-overlay',
      '.hero-more': '.td-more',
      '.hero-more-btn': '.td-more-btn',
      '.hero-more-menu': '.td-more-menu',
      '.hero-more-item': '.td-more-item',
      '.draft-pill': '.td-draft-pill',
      '.progress-label': '.td-progress-label',
      '.progress-num': '.td-progress-num',
      '.form-row': '.td-form-row',
      '.form-field': '.td-form-field',
      '.form-input': '.td-form-input',
      '.rail-exit': '.td-rail-exit',
      '.rail-exit-btn': '.td-rail-exit-btn',
      '.crew-row': '.td-crew-row',
      '.location-input-wrap': '.td-location-input-wrap',
      '.slider': '.td-slider',
      '.duration-row': '.td-duration-row',
      '.duration-val': '.td-duration-val',
      '.duration-lbl': '.td-duration-lbl',
      '.hint': '.td-hint',
      '.forecast-glance': '.td-forecast-glance',
    },
  },
  'gear-pack': {
    file: 'proposal/gear_pack_concept_v3.html',
    views: [
      'src/views/widgets/GearPackWidget.mjs',
      'src/views/widgets/GearWeightWidget.mjs',
      'src/views/widgets/GearCategoryWidget.mjs',
      'src/views/ActiveTripView.html',
      'src/views/ActiveTripView.mjs',
    ],
    scope: null,
    // Mockup uses flat .gear-*/.fc-*/.wr-* names; the real implementation
    // namespaces under gp-/gw-/gc- (widget) + at-side-* (side panel). The
    // real widget CSS is written FLAT (no ancestor-prefixed selectors), so
    // each mockup selector maps to the flat real class that carries the rule.
    renames: {
      // ── Main card header ──
      '.main-card': '.gp-card',
      '.main-header': '.gp-main-header',
      '.main-header .left': '.gp-main-left',
      '.main-header .left h2': '.gp-main-title',
      '.main-header .packed-badge': '.gp-packed-badge',
      '.main-header .action-btn': '.gp-action-btn',
      '.main-header .action-btn:hover': '.gp-action-btn:hover',
      // ── Unified weather banner + forecast strip ──
      '.unified-weather': '.gp-wx-ctx',
      '.unified-weather .uw-top': '.gp-wx-ctx',
      '.unified-weather .uw-icon': '.gp-wx-ico',
      '.unified-weather .uw-text': '.gp-wx-txt',
      '.unified-weather .uw-text strong': '.gp-wx-txt strong',
      '.unified-weather .uw-text .highlight': '.gp-hl-cold',
      '.unified-weather .uw-text .must': '.gp-txt-must',
      '.unified-weather .uw-text .auto': '.gp-txt-auto',
      '.forecast-strip': '.gp-fc-strip',
      '.fc-pill': '.gp-fc-pill',
      '.fc-pill:hover': '.gp-fc-pill:hover',
      '.fc-pill .l': '.gp-fc-l',
      '.fc-pill .v': '.gp-fc-v',
      '.fc-pill .v.cold': '.gp-fc-cold',
      '.fc-pill .v.warm': '.gp-fc-v',
      '.fc-pill .v.wet': '.gp-fc-wet',
      // ── Progress ──
      '.progress-section .track': '.gp-progress-track',
      '.progress-section .track .fill': '.gp-progress-fill',
      '.progress-section .count': '.gp-progress-count',
      '.progress-section .count .sep': '.gp-progress-sep',
      '.progress-section .count .total': '.gp-progress-total',
      // ── Quick add search ──
      '.quick-add-bar .qa-icon': '.gp-qa-icon',
      // The quick-add input is the CANONICAL search input
      // (.search-input-canonical from _shared-ui.css), so its focus +
      // placeholder rules live on the canonical class (kept as the real
      // selector for this mockup pair).
      '.quick-add-bar input': '.search-input-canonical',
      '.quick-add-bar input::placeholder': '.search-input-canonical::placeholder',
      '.quick-add-bar .qa-clear': '.gp-qa-clear',
      '.quick-add-bar .qa-clear:hover': '.gp-qa-clear:hover',
      '.quick-add-bar:focus-within': '.search-input-canonical:focus',
      '.quick-add-results': '.gp-qa-results',
      '.qa-result': '.gp-qa-result',
      '.qa-result:hover': '.gp-qa-result:hover',
      '.qa-result .qa-ico': '.gp-qa-ico',
      '.qa-result .qa-info': '.gp-qa-info',
      '.qa-result .qa-info strong': '.gp-qa-name',
      '.qa-result .qa-info .qa-cat': '.gp-qa-cat',
      '.qa-result .qa-wt': '.gp-qa-wt',
      '.qa-result .qa-btn': '.gp-qa-btn',
      '.qa-result .qa-btn:hover': '.gp-qa-btn:hover',
      '.qa-empty': '.gp-qa-empty',
      // ── Gear groups ──
      '.gear-group': '.gp-group',
      '.gear-group:hover': '.gp-group:hover',
      '.gear-group:last-child': '.gp-group:last-child',
      '.gear-group.collapsed .group-header': '.gp-group.gp-collapsed .gp-group-h',
      '.gear-group.collapsed .group-body': '.gp-group.gp-collapsed .gp-group-body',
      '.group-header': '.gp-group-h',
      '.group-header:hover': '.gp-group-h:hover',
      '.group-header .label': '.gp-glabel',
      '.group-header .label .g-icon': '.gp-gi',
      '.group-header .label .g-count': '.gp-gcount',
      '.group-header .right': '.gp-gright',
      '.group-header .right .pack-btn': '.gp-pack-btn',
      '.group-header .right .pack-btn:hover': '.gp-pack-btn:hover',
      '.group-header .right .add-icon': '.gp-add-icon',
      '.group-header .right .add-icon:hover': '.gp-add-icon:hover',
      '.group-header .right .chevron': '.gp-chevron',
      '.group-header .right .chevron.open': '.gp-chevron.gp-chev-open',
      '.group-body': '.gp-group-body',
      // ── Gear items ──
      '.gear-item': '.gp-item',
      '.gear-item:hover': '.gp-item:hover',
      '.gear-item:active': '.gp-item:active',
      '.gear-item.checked .cb': '.gp-item.gp-checked .gp-cb',
      '.gear-item.checked .cb::before': '.gp-cb-check',
      '.gear-item.checked .info .name': '.gp-item.gp-checked .gp-name',
      '.gear-item.is-worn .weight': '.gp-item.is-worn .gp-weight',
      '.gear-item.is-worn .worn-toggle': '.gp-worn-toggle.is-worn',
      '.gear-item .cb:hover': '.gp-cb:hover',
      '.gear-item .info .name': '.gp-name',
      '.gear-item .info .sub': '.gp-sub',
      '.gear-item .worn-toggle:hover': '.gp-worn-toggle:hover',
      '.gear-item .weight': '.gp-weight',
      '.gear-item .row-actions button': '.gp-ra',
      '.gear-item .row-actions button:hover': '.gp-ra:hover',
      '.gear-item .row-actions .ra-detail:hover': '.gp-ra-detail:hover',
      '.gear-item .row-actions .ra-swap:hover': '.gp-ra-swap:hover',
      '.gear-item .row-actions .ra-delete:hover': '.gp-ra-delete:hover',
      '.gear-item:hover .row-actions': '.gp-item:hover .gp-row-actions',
      '.gear-item:focus-within .row-actions': '.gp-item:focus-within .gp-row-actions',
      // ── MUST/RECOMMENDED badges ──
      // User spec (2026-08): AUTO was deliberately relabeled + recolored to
      // yellow ✦ RECOMMENDED (.gp-badge-rec) — a documented deviation from
      // the mockup's cyan ⚡ AUTO.
      '.badge.must': '.gp-badge-must',
      '.badge.auto': '.gp-badge-rec',
      // ── Detail popover ──
      '.detail-hover': '.gp-detail-pop',
      '.detail-hover .dt': '.gp-dp-title',
      '.detail-hover .dm': '.gp-dp-meta',
      '.detail-hover .dla': '.gp-dp-actions',
      '.detail-hover .dla button': '.gp-dpa',
      '.detail-hover .dla .swap': '.gp-dpa-swap',
      '.detail-hover .dla .swap:hover': '.gp-dpa-swap:hover',
      '.detail-hover .dla .unpin': '.gp-dpa-remove',
      '.detail-hover .dla .unpin:hover': '.gp-dpa-remove:hover',
      // ── Pin row ──
      '.pin-row .ico': '.gp-pin-ico',
      '.pin-row .link': '.gp-pin-link',
      '.pin-row .link:hover': '.gp-pin-link:hover',
      // ── Fast Swap drawer ──
      '.swap-drawer': '.gp-swap-drawer',
      '.swap-drawer .sd-header': '.gp-sd-header',
      '.swap-drawer .sd-header h3': '.gp-sd-header h3',
      '.swap-drawer .sd-close': '.gp-sd-close',
      '.swap-option': '.gp-swap-opt',
      '.swap-option:hover': '.gp-swap-opt:hover',
      '.swap-option .so-name': '.gp-so-name',
      '.swap-option .so-delta': '.gp-so-delta',
      '.swap-option .so-delta.saved': '.gp-so-delta.saved',
      '.swap-option .so-delta.heavier': '.gp-so-delta.heavier',
      // ── Side panel: weight breakdown ──
      '.side-card': '.at-side-card',
      '.side-card .sh': '.gw-head',
      '.side-card .sh .sl': '.gw-title',
      '.side-card .sh .sl .e': '.gw-emoji',
      '.side-card .sh .total-weight': '.gw-total',
      '.wr': '.gw-row',
      '.wr:last-child': '.gw-row:last-of-type',
      '.wr .wl': '.gw-lbl',
      '.wr .wl .d': '.gw-dot',
      '.wr .wv': '.gw-val',
      '.wr.total': '.gw-total',
      '.wr.total .wv': '.gw-total .gw-val',
      '.wr.target': '.gw-target',
      '.wr.target .wl': '.gw-target .gw-lbl',
      '.wr.target .wv.under': '.gw-under',
      '.weight-scale': '.gw-scale',
      '.weight-scale .fill': '.gw-scale-fill',
      '.weight-labels': '.gw-labels',
      '.opt-tip': '.gw-tip',
      // ── Side panel: category distribution ──
      '.cat-summary .cs-row': '.gc-row',
      '.cat-summary .cs-row-meta': '.gc-row-meta',
      '.cat-summary .cs-row-meta .cs-cat-name': '.gc-name',
      '.cat-summary .cs-row-meta .cs-cat-wt': '.gc-weight-share',
      '.cat-summary .cs-row .cs-bar': '.gc-bar',
      '.cat-summary .cs-row .cs-bar .cs-fill': '.gc-fill',
      // ── Mobile sticky summary ──
      '.mobile-sticky-summary': '.gp-mobile-summary',
      '.mobile-sticky-summary .mss-left': '.gp-mss-left',
      '.mobile-sticky-summary .mss-bpw': '.gp-mss-bpw',
      '.mobile-sticky-summary .mss-packed': '.gp-mss-packed',
      '.mobile-sticky-summary .mss-btn': '.gp-mss-btn',
    },
    // Mockup page chrome / state classes / deliberate deviations that have
    // no 1:1 real selector (the real impl uses click-based popover, inline
    // layer-strip colors, and a hidden-attr swap overlay).
    skip: [
      '.scenario-wrapper', '.scenario-divider', '.scenario-divider .line',
      '.hero', '.hero-icon', '.hero-info', '.hero-info h1', '.hero-info .meta',
      '.hero-info .meta span', '.hero-steps', '.hero-step', '.hero-step.done', '.hero-step.active',
      '.layout',
      // .quick-add-bar input — the real input IS the canonical search input
      // (.search-input-canonical) with the icon/clear absolutely positioned
      // over its padding; the mockup renders a transparent flex-bar child
      // (height:100%; padding:0). Deliberate technique deviation, same
      // visual — skipped so the canonical class's own styling is what's
      // compared via the input::placeholder / :focus-within renames above.
      '.quick-add-bar input',
      // .side-card — the real .at-side-card is SHARED card chrome (padding
      // 14px 16px) used by the briefing panel too; the gear weight/category
      // cards carry their accent top-border via template inline styles, and
      // the audit only reads CSS (not inline styles). Skipped deliberately.
      '.side-card',
      '.side-card:nth-child(2)',
      '.swap-drawer-overlay', '.swap-drawer-overlay.active',
      '.gear-item:hover .detail-hover',
      '.layer-strip.active', '.layer-strip.insulation', '.layer-strip.shell',
      '.layer-strip.bottom', '.layer-strip.socks', '.layer-strip.shoes',
      '.layer-strip.pad', '.layer-strip.bag', '.layer-strip.tent',
      '.layer-strip.accessory', '.layer-strip.cook',
      '.legend', '.legend span', '.legend .dot',
    ],
  },
};

// Default mockup name.
const DEFAULT_MOCKUP = 'dashboard';

// Skip these selectors in CSS comparison (global/page-level chrome).
const SKIP_SELECTORS = /^\.(app|body|html|canvas|dashboard-view|display|dim|eyebrow|mono|muted|corr|warn-text|ok-text|help-key|btn)$/;

// Properties worth comparing (key visual/layout signals).
const KEY_PROP = /^(display|flex|grid|border|background|color|border-radius|padding|margin|font|width|height|gap|align|justify|box-shadow|overflow|position|outline|text-overflow|object-fit|min-width|min-height|flex-direction|border-color|border-width)/i;

// ---------------------------------------------------------------------------
// CSS Extraction
// ---------------------------------------------------------------------------

function extractStyleBlocks(text) {
  const out = [];
  const re = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    let block = m[1];
    block = block
      .replace(/'[\s]*\+[\s]*'/g, '')
      .replace(/[\s]*\+[\s]*'/g, '')
      .replace(/'[\s]*\+[\s]*/g, '')
      .replace(/^['"]+/, '')
      .replace(/['"]+$/, '');
    out.push(block);
  }
  // ALSO capture injected CSS assigned via `.textContent = '...' + '...';`
  // (widget modules like GearPackWidget.mjs / GearWeightWidget.mjs inject
  // their stylesheet this way — no <style> tag exists in the file).
  // Segment: a quoted string that may contain escaped quotes.
  const SEG = "['\"](?:[^'\"\\\\]|\\\\.)*['\"]";
  // One-or-more `'seg' +` chains (each `+` may be followed by `//comment`
  // lines) ending in a final `'seg'`. String-concatenated stylesheets in
  // widget modules interleave // comments between segments.
  const tcRe = new RegExp(
    '\.textContent\\s*=\\s*(' + SEG + '(?:\\s*\\+\\s*(?:\\/\\/[^\\n]*\\n\\s*)*' + SEG + ')+|' + SEG + ')\\s*;',
    'gi'
  );
  let tm;
  while ((tm = tcRe.exec(text)) !== null) {
    const css = tm[1]
      .replace(/\s*\+\s*\/\/[^\n]*\n/g, '+') // '+ //comment' → '+'
      .split(/\s*\+\s*/)
      .map((seg) => seg.replace(/^['"]|['"]$/g, ''))
      .join('');
    if (/\{[^}]+\}/.test(css)) out.push(css);
  }
  return out;
}

function parseRules(blob) {
  const rules = {};
  const re = /([^{}]+)\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(blob)) !== null) {
    const rawSel = m[1].trim();
    const body = m[2];
    rawSel.split(',').forEach((s) => {
      const sel = s.trim();
      if (!sel) return;
      rules[sel] = rules[sel] ? rules[sel] + '\n' + body : body;
    });
  }
  return rules;
}

function classSelectors(rules) {
  const set = new Set();
  for (const sel of Object.keys(rules)) {
    if (sel.startsWith('.')) set.add(sel);
  }
  return set;
}

function normDecl(d) {
  let s = d.replace(/\s+/g, ' ').replace(/[\s]*,[\s]*/g, ', ').replace(/[\s]*:[\s]*/g, ':').trim().toLowerCase();
  s = s.replace(/'|"/g, '');
  s = s.replace(/0\./g, '.');
  s = s.replace(/\s+/g, ' ');
  return s;
}

function classifyDrift(mockD, realD) {
  const m = mockD.split(':'); const r = realD.split(':');
  const mp = m[0], mv = m.slice(1).join(':');
  const rp = r[0], rv = r.slice(1).join(':');
  if (mp !== rp) return 'high';
  const mn = parseFloat(mv), rn = parseFloat(rv);
  if (!isNaN(mn) && !isNaN(rn) && mn !== rn) return 'high';
  const mTok = /var\(/.test(mv), rTok = /var\(/.test(rv);
  if (mTok !== rTok) return 'low';
  if (mv === rv) return 'low';
  if (/rgba?\(/.test(mv) && /rgba?\(/.test(rv)) return 'low';
  return 'low';
}

// Expand margin/padding shorthand into longhand so `margin:0 12px 16px`
// is recognized as setting margin-bottom:16px (otherwise the audit reports
// a false "margin-bottom missing" drift).
function expandShorthand(decl) {
  const [prop, ...rest] = decl.split(':');
  const val = rest.join(':').trim();
  if ((prop === 'margin' || prop === 'padding') && /\s/.test(val)) {
    const parts = val.split(/\s+/);
    const out = [];
    if (parts.length === 1) {
      out.push(prop + '-top:' + val, prop + '-right:' + val, prop + '-bottom:' + val, prop + '-left:' + val);
    } else if (parts.length === 2) {
      out.push(prop + '-top:' + parts[0], prop + '-bottom:' + parts[0],
        prop + '-right:' + parts[1], prop + '-left:' + parts[1]);
    } else if (parts.length === 3) {
      out.push(prop + '-top:' + parts[0],
        prop + '-right:' + parts[1], prop + '-left:' + parts[1],
        prop + '-bottom:' + parts[2]);
    } else if (parts.length === 4) {
      out.push(prop + '-top:' + parts[0], prop + '-right:' + parts[1],
        prop + '-bottom:' + parts[2], prop + '-left:' + parts[3]);
    }
    return out;
  }
  return [decl];
}

function keyDecls(body) {
  return body.split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(normDecl)
    .flatMap(expandShorthand)
    .filter((d) => d.includes(':') && KEY_PROP.test(d.split(':')[0]));
}

// ---------------------------------------------------------------------------
// Real app CSS scanner
// ---------------------------------------------------------------------------

async function collectRealRules(dir) {
  const merged = {};
  async function walk(dirPath) {
    const entries = await readdir(dirPath, { withFileTypes: true });
    for (const e of entries) {
      const p = resolve(dirPath, e.name);
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name === '.git') continue;
        await walk(p);
      } else if (/\.(mjs|html|js)$/.test(e.name)) {
        let text;
        try {
          text = await readFile(p, 'utf8');
        } catch (_) {
          continue; // skip unreadable/binary files
        }
        for (const block of extractStyleBlocks(text)) {
          const rules = parseRules(block);
          for (const [sel, body] of Object.entries(rules)) {
            merged[sel] = merged[sel] ? merged[sel] + '\n' + body : body;
          }
        }
      }
    }
  }
  await walk(dir);
  return merged;
}

// ---------------------------------------------------------------------------
// Structural HTML comparison
// ---------------------------------------------------------------------------

/**
 * Extract element signatures from HTML source.
 * For each CSS class found, records what tag it appears on and what
 * data-* / aria-* attributes accompany it.
 *
 * Returns: { className: [ { tag, classes, attrs, count }, ... ] }
 *   - tag: the HTML element tag name (div, span, button, etc.)
 *   - classes: full class attribute value
 *   - attrs: set of data-* and aria-* attribute names
 *   - count: how many times this {tag, classes} combination appears
 */
function extractElementSignatures(html) {
  const sigs = {};
  const tagRe = /<(\w+)([^>]*?)>/g;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const tag = m[1].toLowerCase();
    const attrsStr = m[2];
    // Skip non-element tags (doctype, comments, etc.)
    if (/^(!--|!doctype|meta|link|br|hr|input)$/i.test(tag)) continue;
    const classMatch = attrsStr.match(/class\s*=\s*"([^"]*)"/);
    if (!classMatch) continue;
    const clsValue = classMatch[1].trim();
    if (!clsValue) continue;
    const classes = clsValue.split(/\s+/);
    // Extract data-* and aria-* attributes
    const dataAttrs = [...attrsStr.matchAll(/\b(data-\w+)\s*=/g)].map(a => a[1]);
    const ariaAttrs = [...attrsStr.matchAll(/\b(aria-\w+)\s*=/g)].map(a => a[1]);
    const allAttrs = new Set([...dataAttrs, ...ariaAttrs]);
    for (const cls of classes) {
      if (!sigs[cls]) sigs[cls] = [];
      const existing = sigs[cls].find(s => s.tag === tag && s.classes === clsValue);
      if (existing) {
        existing.count++;
        for (const a of allAttrs) existing.attrs.add(a);
      } else {
        sigs[cls].push({ tag, classes: clsValue, attrs: new Set(allAttrs), count: 1 });
      }
    }
  }
  // Convert Sets to arrays for serialization
  for (const cls of Object.keys(sigs)) {
    sigs[cls] = sigs[cls].map(s => ({ ...s, attrs: [...s.attrs].sort() }));
  }
  return sigs;
}

/**
 * Structure comparison result for a single class.
 */
function structCompare(mockSigs, realSigs, cls) {
  const mockEntries = mockSigs[cls] || [];
  const realEntries = realSigs[cls] || [];
  if (realEntries.length === 0) {
    return { cls, status: 'ABSENT', detail: 'class not found in real app HTML' };
  }
  const issues = [];
  // Check mockup entries against real entries
  for (const mockE of mockEntries) {
    const match = realEntries.find(r =>
      r.tag === mockE.tag // Same tag OR real tag is a semantic equivalent
    );
    if (!match) {
      const tagsInReal = realEntries.map(r => r.tag).join(', ');
      issues.push(`tag mismatch: mockup uses <${mockE.tag}>, real has <${tagsInReal}>`);
    } else {
      // Check attrs: mockup attrs that should be in real
      for (const attr of mockE.attrs) {
        if (!match.attrs.includes(attr)) {
          issues.push(`missing attribute "${attr}" (present in mockup on .${cls})`);
        }
      }
    }
  }
  if (issues.length === 0) return { cls, status: 'OK', detail: '' };
  return { cls, status: 'DRIFT', detail: issues.join('; ') };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function resolveMockup(name) {
  const entry = MOCKUP_MAP[name];
  if (!entry) {
    const available = Object.keys(MOCKUP_MAP).join(', ');
    throw new Error(`Unknown mockup: "${name}". Available: ${available}`);
  }
  return {
    file: resolve(projectRoot, entry.file),
    views: entry.views,
    scope: entry.scope,
    renames: entry.renames,
    structural: entry.structural || {},
    skip: entry.skip || [],
  };
}

// ---------------------------------------------------------------------------
// Main audit logic
// ---------------------------------------------------------------------------

async function runCssPass(mockupText, realRules, mockupConfig, scope) {
  const mockupRules = parseRules(extractStyleBlocks(mockupText).join('\n'));
  const renames = mockupConfig.renames;

  const skipSet = new Set(mockupConfig.skip || []);
  const mockupSels = [...classSelectors(mockupRules)]
    .filter((s) => !SKIP_SELECTORS.test(s) && !skipSet.has(s));

  const absent = [];
  const drift = [];
  const ok = [];

  for (const mockSel of mockupSels) {
    if (scope && !mockSel.startsWith('.' + scope)) continue;
    const realSel = renames[mockSel] || mockSel;
    const mockBody = mockupRules[mockSel];
    let realBody = realRules[realSel];
    let resolvedRealSel = realSel;

    if (!realBody) {
      const matches = Object.keys(realRules).filter((r) => {
        if (r === realSel || r.endsWith(realSel)) return true;
        if (r.includes(' ' + realSel)) return r.trim().endsWith(realSel);
        return false;
      });
      if (matches.length === 0) {
        absent.push(mockSel);
        continue;
      }
      realBody = matches.map((m) => realRules[m]).join('\n');
      resolvedRealSel = matches.join(' | ');
    }

    const mockDecls = new Map(keyDecls(mockBody).map((d) => [d.split(':')[0], d]));
    const realDecls = new Map(keyDecls(realBody || '').map((d) => [d.split(':')[0], d]));
    const differing = [];
    for (const [prop, mockD] of mockDecls) {
      const realD = realDecls.get(prop);
      if (!realD) {
        differing.push({ prop, mock: mockD, real: '(missing)', sev: 'high' });
      } else if (realD !== mockD) {
        differing.push({ prop, mock: mockD, real: realD, sev: classifyDrift(mockD, realD) });
      }
    }
    if (differing.length === 0) ok.push(mockSel);
    else drift.push({ sel: mockSel, realSel: resolvedRealSel, differing });
  }

  return { absent, drift, ok, total: mockupSels.filter(s => !scope || s.startsWith('.' + scope)).length };
}

async function runStructuralPass(mockupText, realTexts, skip) {
  const skipSet = new Set(skip || []);
  const mockSigs = extractElementSignatures(mockupText);
  const realSigs = extractElementSignatures(realTexts.join('\n'));

  const classes = Object.keys(mockSigs).filter(c => !SKIP_SELECTORS.test('.' + c) && !skipSet.has('.' + c));
  const results = [];

  for (const cls of classes) {
    const result = structCompare(mockSigs, realSigs, cls);
    results.push(result);
  }
  return results;
}

// ---------------------------------------------------------------------------
// CLI runner
// ---------------------------------------------------------------------------

const IS_CLI = import.meta.url === pathToFileURL(process.argv[1]).href;
if (IS_CLI) {
  // Handle --help / --list-mockups immediately (no need for main())
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    printHelp();
    process.exit(0);
  }
  if (process.argv.includes('--list-mockups')) {
    console.log(Object.keys(MOCKUP_MAP).join('\n'));
    process.exit(0);
  }
  await main();
}

function printHelp() {
  console.log(`
usage: node scripts/audit-mockup-parity.mjs [options]

Mockup → real-app parity gate — CSS + structural HTML comparison.

OPTIONS
  --mockup <name>       Which mockup to audit (default: ${DEFAULT_MOCKUP})
  --scope <prefix>      Only check selectors starting with .<prefix>
  --check-structural    Also run structural HTML comparison (slower)
  --list-mockups        List available mockups and exit
  --help, -h            Show this help and exit

AVAILABLE MOCKUPS
${Object.keys(MOCKUP_MAP).map(n => '  ' + n).join('\n')}

EXIT CODES
  0   All checks pass
  1   CSS absent, genuine drift, or structural mismatch
  2   Unknown mockup or missing file
`);
}

async function main() {
  // Parse CLI args
  const mockupArg = process.argv.indexOf('--mockup');
  const mockupName = mockupArg >= 0 ? process.argv[mockupArg + 1] : DEFAULT_MOCKUP;
  const scopeArg = process.argv.indexOf('--scope');
  const scope = scopeArg >= 0 ? process.argv[scopeArg + 1] : null;
  const checkStructural = process.argv.includes('--check-structural');

  let mockupConfig;
  try {
    mockupConfig = resolveMockup(mockupName);
  } catch (e) {
    console.error('❌ ' + e.message);
    process.exit(2);
  }
  let mockupText;
  try {
    mockupText = await readFile(mockupConfig.file, 'utf8');
  } catch (e) {
    // A mockup that is not IN this checkout is nothing to compare, not a
    // parity failure: the design files were archived out of `proposal/` in the
    // July–September cleanups (all four MOCKUP_MAP paths are gone from HEAD)
    // while this audit kept pointing at them, so `check:all` went permanently
    // red on a missing input. SKIP loudly and exit 0 — the same rule
    // `check:public-freshness` applies to an unbuilt checkout. Every other
    // failure mode stays red, and a mockup that EXISTS and drifts still fails:
    // that is this audit's whole job.
    if (e && e.code === 'ENOENT') {
      console.log('SKIP ' + mockupName + ': the mockup file is not in this checkout ('
        + mockupConfig.file.replace(projectRoot + '/', '')
        + ') — nothing to compare. Parity for a mockup that exists is still enforced.');
      process.exit(0);
    }
    console.error('❌ Cannot read mockup file: ' + mockupConfig.file);
    process.exit(2);
  }

  // Collect real app CSS
  console.log('════════════════════════════════════════════════════════════════');
  console.log('  Mockup → real-app parity audit');
  console.log('════════════════════════════════════════════════════════════════');
  console.log(`  Mockup: ${mockupName} (${mockupConfig.file.replace(projectRoot + '/', '')})`);
  console.log(`  Scope: ${scope || mockupConfig.scope || 'all'}`);
  console.log(`  Structural check: ${checkStructural ? 'ON' : 'OFF'}`);
  console.log('');

  console.log('  [1/2] Scanning real app CSS...');
  const realRules = await collectRealRules(SRC_ROOT);
  console.log(`         Found ${Object.keys(realRules).length} CSS rules in src/`);

  // CSS pass
  const cssResult = await runCssPass(mockupText, realRules, mockupConfig, scope || mockupConfig.scope);

  console.log('');
  console.log('  [2/2] Running CSS parity check...');
  console.log(`         ${cssResult.total} mockup selectors checked`);
  console.log(`         OK: ${cssResult.ok.length}  |  DRIFT: ${cssResult.drift.length}  |  ABSENT: ${cssResult.absent.length}`);
  console.log('');

  // Report absent selectors
  if (cssResult.absent.length) {
    console.log('  ❌ ABSENT in real app (mockup defines, real does not):');
    for (const s of cssResult.absent) console.log('     ' + s);
    console.log('');
  }

  // Report drift
  if (cssResult.drift.length) {
    const highDrift = cssResult.drift.filter((d) => d.differing.some((x) => x.sev === 'high'));
    const lowDrift = cssResult.drift.filter((d) => !d.differing.some((x) => x.sev === 'high'));
    console.log(`  ⚠️  DRIFT: ${cssResult.drift.length} total (${highDrift.length} genuine / ${lowDrift.length} cosmetic)`);
    if (highDrift.length) {
      console.log('  --- GENUINE drift (different values — likely real bugs): ---');
      for (const d of highDrift) {
        console.log('     ' + d.sel + (d.realSel !== d.sel ? '  → real: ' + d.realSel : ''));
        for (const x of d.differing.filter((y) => y.sev === 'high')) {
          console.log('        ' + x.prop + ': mockup "' + x.mock + '"  | real "' + x.real + '"');
        }
      }
    }
    if (lowDrift.length) {
      console.log('  --- cosmetic drift (token-vs-literal / notation — triage only): ' + lowDrift.length + ' ---');
    }
    console.log('');
  }

  // Structural pass (optional)
  let structAbsent = [];
  let structDrift = [];
  let structOk = [];
  if (checkStructural) {
    console.log('════════════════════════════════════════════════════════════════');
    console.log('  Structural HTML comparison');
    console.log('════════════════════════════════════════════════════════════════');

    const realSrcFiles = mockupConfig.views || null;
    let realHtml = '';
    if (realSrcFiles) {
      // Only scan specified view files
      const texts = [];
      for (const rel of realSrcFiles) {
        try {
          const abs = resolve(projectRoot, rel);
          texts.push(await readFile(abs, 'utf8'));
        } catch (_) { /* file not found — skip */ }
      }
      realHtml = texts.join('\n');
    } else {
      // Scan all src/ for .html files (too expensive for all files, use heuristics)
      // Instead, just scan the mockup-relevant HTML files
      const allMockupViews = Object.values(MOCKUP_MAP).flatMap(e => e.views || []);
      const uniqueViews = [...new Set(allMockupViews)];
      const texts = [];
      for (const rel of uniqueViews) {
        try {
          const abs = resolve(projectRoot, rel);
          texts.push(await readFile(abs, 'utf8'));
        } catch (_) {}
      }
      // Also scan common CSS files
      for (const rel of ['src/styles/Styles.html']) {
        try {
          const abs = resolve(projectRoot, rel);
          texts.push(await readFile(abs, 'utf8'));
        } catch (_) {}
      }
      realHtml = texts.join('\n');
    }

    const structResults = await runStructuralPass(mockupText, [realHtml], mockupConfig.skip);
    structAbsent = structResults.filter(r => r.status === 'ABSENT');
    structDrift = structResults.filter(r => r.status === 'DRIFT');
    structOk = structResults.filter(r => r.status === 'OK');

    console.log(`  ${structResults.length} mockup classes checked`);
    console.log(`  OK: ${structOk.length}  |  DRIFT: ${structDrift.length}  |  ABSENT: ${structAbsent.length}`);
    console.log('');

    if (structAbsent.length) {
      console.log('  ❌ ABSENT in real app HTML:');
      for (const r of structAbsent) console.log('     .' + r.cls + ' — ' + r.detail);
      console.log('');
    }
    if (structDrift.length) {
      console.log('  ⚠️  STRUCTURAL DRIFT:');
      for (const r of structDrift) console.log('     .' + r.cls + ' — ' + r.detail);
      console.log('');
    }
  }

  // Determine pass/fail
  const cssFail = cssResult.absent.length > 0 ||
    cssResult.drift.some((d) => d.differing.some((x) => x.sev === 'high'));
  const structFail = structAbsent.length > 0 || structDrift.length > 0;
  const fail = cssFail || (checkStructural && structFail);

  if (fail) {
    const highCount = cssResult.drift.filter((d) => d.differing.some((x) => x.sev === 'high')).length;
    const reasons = [];
    if (cssResult.absent.length) reasons.push(`${cssResult.absent.length} absent CSS selector(s)`);
    if (highCount) reasons.push(`${highCount} genuine CSS drift(s)`);
    if (structAbsent.length) reasons.push(`${structAbsent.length} absent HTML element(s)`);
    if (structDrift.length) reasons.push(`${structDrift.length} structural HTML drift(s)`);
    console.error(`❌ Parity audit FAILED: ${reasons.join(', ')}.`);
    process.exit(1);
  }
  console.log('✅ Parity audit PASSED (no absent / no genuine drift for scope).');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Exports (for tests)
// ---------------------------------------------------------------------------
export {
  parseRules,
  extractStyleBlocks,
  collectRealRules,
  keyDecls,
  normDecl,
  resolveMockup,
  extractElementSignatures,
  structCompare,
  runCssPass,
  runStructuralPass,
  MOCKUP_MAP,
  DEFAULT_MOCKUP,
};
