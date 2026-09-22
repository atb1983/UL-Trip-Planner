'use strict';
/**
 * .freebuff/atf-quicklog-card.cjs — the Active Trip "Quick Log" card in the REAL
 * built app (headless Chromium against the served public/ bundle).
 *
 * User request: "remove duplicated info and separate a bit the journal
 * completion parts from the moments so it is clear to the user that there are
 * 2 things. right now we show journal completion related at the top and then
 * open full journal at the bottom, but we put the moments in between".
 *
 * User request (later): "swap the journal section for the moments section (the
 * order)" — the MOMENTS group leads, the JOURNAL group follows.
 *
 * Checks, against an active trip mounted from the served bundle:
 *   - the card has TWO labelled groups, MOMENTS first: MOMENTS (list + add row)
 *     and JOURNAL (ring + remaining + the CTA into the journal);
 *   - the journal CTA lives INSIDE the journal group, not among the moments;
 *   - the head states no completion figure and the fraction appears once (ring);
 *   - the two groups are visually separate blocks (a real gap, own surface);
 *   - adding a moment still works, relabels the MOMENTS group and leaves the
 *     JOURNAL's label alone (it used to resolve "the card's first
 *     .atf-ql-glabel", which rewrote the journal's label with "Moments (n)" —
 *     observed on this very probe at the pre-swap order: labels
 *     ["Moments (3)","Moments (2)"]);
 *   - the layout survives the re-render.
 *
 * The two groups are resolved by their LABELS, and which one leads is asserted
 * separately, so a future reorder breaks one check instead of four.
 * The ring pins the CANONICAL fraction (window.JournalService's 10 gated
 * sections), not the retired local mirror's /8 — this check read "3/8" while
 * the card had been stating 3/10 since the canonical model landed.
 *
 * Run: node .freebuff/atf-quicklog-card.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4993;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (require('fs').existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
  let last = null;
  for (const a of tries) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); }
    catch (e) { last = e; }
  }
  throw last;
}

function startHarness() {
  const child = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

/** An active trip with a journal day that has a KNOWN completion: a rating, a
 *  distance and two moments = 3 of the 8 sections. Seeded before boot because
 *  the panel reads the confirm state at load. */
const SEED = () => {
  const route = {
    id: 'atf-ql-route', name: 'Ridge Loop', distance: 24,
    routeFeature: { geometry: { type: 'LineString', coordinates: [
      [-3.0, 40.0], [-3.0, 40.05], [-3.0, 40.1],
    ] } },
    waypoints: [
      { name: 'Trailhead', distance: 0, lat: 40.0, lon: -3.0 },
      { name: 'Camp', distance: 6, lat: 40.05, lon: -3.0 },
      { name: 'Summit', distance: 12, lat: 40.1, lon: -3.0 },
    ],
  };
  try {
    window.localStorage.setItem('td_saved_routes', JSON.stringify([route]));
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'Ridge Loop', origin: 'Yosemite', activity: 'hike',
      durationDays: 1, distance: 24, routeId: route.id, startDate: '2026-09-18T07:00',
    }));
    window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
    window.localStorage.setItem('mission_deployed_at', String(Date.now() - 3 * 3600 * 1000));
    window.localStorage.setItem('plugin_journal', 'true');
    window.localStorage.setItem('plugin_map', 'true');
    window.localStorage.setItem('td_active_trip_journal', JSON.stringify({
      version: 1,
      activeDay: 'D0',
      days: {
        D0: {
          rating: 4, distance: 24, elevation: 900,
          moments: [
            { id: 'm1', icon: '\u26A1', text: 'Felt strong & energized', time: '07:15' },
            { id: 'm2', icon: '\uD83D\uDCA7', text: 'Clean cold spring refilled', time: '07:15' },
          ],
        },
      },
    }));
  } catch (e) { return 'seed failed: ' + e.message; }
  return 'seeded';
};

const MOUNT = () => {
  const host = document.createElement('div');
  host.id = 'atf-harness';
  host.style.cssText = 'position:fixed;left:0;top:0;width:900px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.mountActiveTripFull(host, {});
  return document.getElementById('atf-harness').innerHTML.length;
};

const READ = () => {
  const host = document.getElementById('atf-harness');
  if (!host) return null;
  const card = host.querySelector('[data-atf-card="quicklog"]');
  if (!card) return { found: false, cards: Array.from(host.querySelectorAll('.atf-card')).map((c) => (c.textContent || '').slice(0, 20)) };
  const text = (el) => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null);
  const cs = (el) => (el ? getComputedStyle(el) : null);
  const rect = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) };
  };
  const groups = Array.from(card.querySelectorAll('.atf-ql-group'));
  const g0 = groups[0] || null;
  const g1 = groups[1] || null;
  // The card's own accent, resolved (a custom property computes through var()
  // substitution) AND painted: the chip's border is a color-mix of it, so its
  // channel balance is the honest "is this purple or amber" answer.
  const toggle = card.querySelector('.br-card-toggle');
  // What the accent actually PAINTS, read off a throwaway child that inherits
  // the card's own custom property — the chip's border is a color-mix(), whose
  // computed string is not worth parsing.
  const rgb = (() => {
    const probe = document.createElement('span');
    probe.style.background = 'var(--atf-acc)';
    card.appendChild(probe);
    const raw = String(getComputedStyle(probe).backgroundColor);
    probe.remove();
    const m = raw.match(/\d+/g);
    return m ? { r: +m[0], g: +m[1], b: +m[2], raw: raw } : { raw: raw };
  })();
  // Resolved by what each group SAYS, so the containment checks do not silently
  // encode the order as well — the order is asserted on its own below.
  const labelOf = (g) => (g ? text(g.querySelector('.atf-ql-glabel')) : '');
  const momentsGroup = groups.filter((g) => /^Moments/.test(labelOf(g)))[0] || null;
  const journalGroup = groups.filter((g) => labelOf(g) === 'Journal')[0] || null;
  const cta = card.querySelector('#atf-ql-open-journal');
  const input = card.querySelector('#atf-ql-input');
  const add = card.querySelector('#atf-ql-add');
  const ring = card.querySelector('.atf-ql-ring-val');
  const headText = text(card.querySelector('.atf-card-head'));
  const cardText = text(card);
  return {
    found: true,
    groupCount: groups.length,
    labels: groups.map((g) => text(g.querySelector('.atf-ql-glabel'))),
    order: groups.map(labelOf),
    accent: cs(card) ? String(cs(card).getPropertyValue('--atf-acc') || '').trim() : null,
    chipRgb: rgb,
    toggleInHead: !!(toggle && card.querySelector('.atf-card-head')
      && card.querySelector('.atf-card-head').contains(toggle)),
    toggleChevron: toggle ? String(toggle.textContent || '').trim() : null,
    toggleAria: toggle ? toggle.getAttribute('aria-expanded') : null,
    toggleCount: card.querySelectorAll('.br-card-toggle').length,
    headVisible: !!card.querySelector('.atf-card-head')
      && cs(card.querySelector('.atf-card-head')).display !== 'none',
    groupDisplay: groups.map((g) => cs(g).display),
    momentsLeads: !!(momentsGroup && g0 && momentsGroup === g0),
    ctaInGroup0: !!(g0 && cta && g0.contains(cta)),
    ctaInGroup1: !!(g1 && cta && g1.contains(cta)),
    ctaInJournal: !!(journalGroup && cta && journalGroup.contains(cta)),
    ctaInMoments: !!(momentsGroup && cta && momentsGroup.contains(cta)),
    ctaTag: cta ? cta.tagName : null,
    listInGroup1: !!(g1 && g1.contains(card.querySelector('#atf-ql-moments'))),
    inputInGroup1: !!(g1 && input && g1.contains(input)),
    listInMoments: !!(momentsGroup && momentsGroup.contains(card.querySelector('#atf-ql-moments'))),
    inputInMoments: !!(momentsGroup && input && momentsGroup.contains(input)),
    ringInGroup0: !!(g0 && ring && g0.contains(ring)),
    ringInJournal: !!(journalGroup && ring && journalGroup.contains(ring)),
    ringInMoments: !!(momentsGroup && ring && momentsGroup.contains(ring)),
    ringVal: ring ? String(ring.textContent || '').trim() : null,
    sub: text(card.querySelector('.atf-ql-jsub')),
    headText: headText,
    fractionCount: (String(cardText).match(/\d+\s*\/\s*\d+/g) || []).length,
    fractions: (String(cardText).match(/\d+\s*\/\s*\d+/g) || []),
    cardText: cardText,
    momentRows: Array.from(card.querySelectorAll('.atf-ql-moment')).map((m) => text(m)),
    rowParts: (function () {
      const row = card.querySelector('.atf-ql-moment');
      if (!row) return null;
      return {
        ico: text(row.querySelector('.atf-ql-moment-ico')),
        body: text(row.querySelector('.atf-ql-moment-text')),
        time: text(row.querySelector('.atf-ql-moment-time')),
      };
    })(),
    gap: (rect(g0) && rect(g1)) ? rect(g1).top - rect(g0).bottom : null,
    g0H: rect(g0) ? rect(g0).h : null,
    g1H: rect(g1) ? rect(g1).h : null,
    groupBg: cs(g0) ? cs(g0).backgroundColor : null,
    groupRadius: cs(g0) ? cs(g0).borderTopLeftRadius : null,
    labelTransform: cs(g0 && g0.querySelector('.atf-ql-glabel'))
      ? cs(g0.querySelector('.atf-ql-glabel')).textTransform : null,
    ctaStyle: cs(cta) ? { radius: cs(cta).borderTopLeftRadius, color: cs(cta).color, pad: cs(cta).paddingTop } : null,
    inputStyle: cs(input) ? { bg: cs(input).backgroundColor, pad: cs(input).paddingTop, radius: cs(input).borderTopLeftRadius } : null,
    addStyle: cs(add) ? { weight: cs(add).fontWeight, color: cs(add).color } : null,
    running: getComputedStyle(document.querySelector('#atf-harness')).backgroundColor,
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1600 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountActiveTripFull === 'function', null, { timeout: 20000 });
    // The map surface is pro tier; grant it the way the real session has, so the
    // panel renders its full active-trip column.
    await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });
    const mounted = await page.evaluate(MOUNT);
    await page.waitForTimeout(600);
    // The harness page boots without a session, so the app raises its server-error
    // modal; unrelated to this card, and its overlay would swallow the real
    // pointer click below (same dismissal the sibling harnesses do).
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    ok('the panel mounts', mounted > 0, 'html length ' + mounted);

    const card = await page.evaluate(READ);
    ok('the Quick Log card renders', !!(card && card.found),
      card && !card.found ? JSON.stringify(card.cards) : '');
    if (card && card.found) {
      ok('the card is TWO labelled groups, MOMENTS first', card.groupCount === 2
        && /^Moments \(\d+\)$/.test(String(card.order[0])) && card.order[1] === 'Journal',
        JSON.stringify(card.labels));
      ok('the ring + its remaining-count sit in the JOURNAL group',
        card.ringInJournal && !card.ringInMoments
          && card.ringVal === '3/10' && /7 sections remaining/.test(String(card.sub)),
        'ring=' + card.ringVal + ' sub=' + card.sub);
      ok('the journal CTA is INSIDE the journal group (not among the moments)',
        card.ctaInJournal && !card.ctaInMoments,
        'journal=' + card.ctaInJournal + ' moments=' + card.ctaInMoments);
      ok('the moments list + add row sit in the MOMENTS group',
        card.listInMoments && card.inputInMoments && !card.listInGroup1 && !card.inputInGroup1,
        'list=' + card.listInMoments + ' input=' + card.inputInMoments);
      ok('the head states no completion figure of its own',
        !/\d/.test(String(card.headText)) && String(card.headText).indexOf('sections') === -1,
        JSON.stringify(card.headText));
      ok('the completion fraction is stated exactly once (the ring)',
        card.fractionCount === 1,
        card.fractionCount + ' occurrence(s): ' + JSON.stringify(card.fractions)
          + ' — card text: ' + String(card.cardText).slice(0, 200));
      ok('both moment rows render with icon + text + time',
        card.momentRows.length === 2 && card.rowParts && /Felt strong/.test(String(card.rowParts.body))
          && /07:15/.test(String(card.rowParts.time)),
        JSON.stringify(card.rowParts));
      ok('the two groups are separate blocks with a real gap between them',
        card.gap !== null && card.gap >= 4 && card.g0H > 20 && card.g1H > 20,
        'gap=' + card.gap + 'px, heights ' + card.g0H + '/' + card.g1H);
      ok('each group is its own surface (tinted panel, rounded) + uppercase label',
        /rgba?\(/.test(String(card.groupBg)) && parseFloat(card.groupRadius) >= 8
          && card.labelTransform === 'uppercase',
        JSON.stringify({ bg: card.groupBg, radius: card.groupRadius, label: card.labelTransform }));
      ok('the journal CTA is a real, styled button',
        card.ctaTag === 'BUTTON' && card.ctaStyle && parseFloat(card.ctaStyle.radius) >= 6
          && parseFloat(card.ctaStyle.pad) >= 4,
        JSON.stringify(card.ctaStyle) + ' tag=' + card.ctaTag);
      ok('the add-moment input + button keep their styling (not bare controls)',
        card.inputStyle && parseFloat(card.inputStyle.pad) >= 4 && parseFloat(card.inputStyle.radius) >= 6
          && card.addStyle && card.addStyle.weight === '700',
        JSON.stringify({ input: card.inputStyle, add: card.addStyle }));

      // The card's one interaction must still work across the re-render.
      await page.fill('#atf-harness #atf-ql-input', 'Water cache found');
      await page.click('#atf-harness #atf-ql-add');
      await page.waitForTimeout(600);
      const after = await page.evaluate(READ);
      ok('adding a moment updates the MOMENTS group and leaves the JOURNAL label alone',
        after && after.groupCount === 2 && /^Moments \(3\)$/.test(String(after.order[0]))
          && after.order[1] === 'Journal' && after.momentRows.length === 3
          && after.ctaInJournal && !after.ctaInMoments,
        JSON.stringify({ order: after && after.order, rows: after && after.momentRows.length }));
      // ── The purple accent + the collapse toggle (user request) ──────────
      ok('the card takes a PURPLE accent, not the amber it shipped with',
        card.chipRgb && card.chipRgb.b > card.chipRgb.g && card.chipRgb.r > card.chipRgb.g,
        JSON.stringify({ accent: card.accent, chipBorder: card.chipRgb }));
      ok('the accent resolves through the design token (--accent-purple)',
        /a78bfa/i.test(String(card.accent)), '—atf-acc resolved to ' + card.accent);
      ok('the card head carries exactly ONE collapse toggle',
        card.toggleInHead && card.toggleCount === 1,
        'inHead=' + card.toggleInHead + ' count=' + card.toggleCount);
      ok('it starts expanded (▾ + aria-expanded=true)',
        card.toggleChevron === '\u25be' && card.toggleAria === 'true',
        card.toggleChevron + ' / ' + card.toggleAria);

      await page.click('#atf-harness [data-atf-card="quicklog"] .br-card-toggle');
      await page.waitForTimeout(350);
      const shut = await page.evaluate(READ);
      ok('clicking it collapses the card (both groups gone, head kept)',
        shut.toggleChevron === '\u25b8' && shut.toggleAria === 'false' && shut.headVisible
          && shut.groupDisplay.every((d) => d === 'none'),
        JSON.stringify({ chevron: shut.toggleChevron, aria: shut.toggleAria,
          head: shut.headVisible, groups: shut.groupDisplay }));
      ok('and the collapse persists under its OWN key',
        await page.evaluate(() => window.localStorage.getItem('td_atf_quicklog_card_expanded')) === '0',
        'td_atf_quicklog_card_expanded');
      ok('the other cards\u2019 keys are untouched',
        await page.evaluate(() => window.localStorage.getItem('td_atf_status_card_expanded') === null
          && window.localStorage.getItem('td_atf_cond_card_expanded') === null),
        'status/conditions keys');

      // The COLLAPSED card, kept as an artefact next to the expanded one.
      await page.screenshot({ path: path.join(__dirname, 'atf-quicklog-collapsed.png'), clip: await page.evaluate(() => {
        const c = document.getElementById('atf-harness').querySelector('[data-atf-card="quicklog"]');
        const r = c.getBoundingClientRect();
        return { x: Math.max(0, Math.floor(r.x) - 8), y: Math.max(0, Math.floor(r.y) - 8),
          width: Math.ceil(r.width) + 16, height: Math.ceil(r.height) + 16 };
      }) });
      await page.click('#atf-harness [data-atf-card="quicklog"] .br-card-toggle');
      await page.waitForTimeout(350);
      const reopened = await page.evaluate(READ);
      ok("clicking it again brings the card back",
        reopened.toggleChevron === '\u25be' && reopened.toggleAria === 'true'
          && reopened.groupDisplay.every((d) => d !== 'none'),
        JSON.stringify({ chevron: reopened.toggleChevron, groups: reopened.groupDisplay }));

      ok('and it is persisted to the journal day',
        await page.evaluate(() => {
          try {
            const st = JSON.parse(window.localStorage.getItem('td_active_trip_journal') || '{}');
            const ms = (((st.days || {}).D0 || {}).moments) || [];
            return ms.length === 3 && ms.some((m) => /Water cache/.test(m.text || ''));
          } catch (e) { return false; }
        }), 'td_active_trip_journal');
    }

    await page.screenshot({ path: path.join(__dirname, 'atf-quicklog-card.png') });
    const real = errors.filter((e) => !/favicon|Failed to load resource|tile/i.test(e));
    ok('no page errors', real.length === 0, real.slice(0, 3).join(' // '));
  } finally {
    await browser.close();
    server.kill();
  }

  let failed = 0;
  for (const c of checks) {
    if (!c.p) failed++;
    console.log((c.p ? '  \u2713 ' : '  \u2717 ') + c.n + (c.d ? '  \u2014 ' + c.d : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('harness crashed:', e); process.exit(2); });
