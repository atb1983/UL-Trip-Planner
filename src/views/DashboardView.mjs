/**
 * DashboardView.mjs — P2.1 PR-N — WelcomeHero mount for the dashboard view.
 * ===========================================================================
 *
 * Owns the shell's canvas slot via globalShellRegistry. Mounts the
 * <WelcomeHero> block from proposal/dashboard_mockup.html (5xx of the canvas).
 * Defer to P2.2 for the widget grid (Quick Action / Conditions / Last Adventure /
 * Inspiration / Lifetime Stats / Recent Activity).
 *
 * Mount contract:
 *   globalMountDashboardView(canvasEl, props = {}) → fills canvasEl.innerHTML
 *     - props.dateHour (number 0-23): overrides new Date().getHours() for tests
 *     - props.stats (object): overrides localStorage reads ({ tripsCount, totalKm, level })
 *
 * Internationalization: walks [data-i18n] elements and reads
 * window.i18nDict[key][currentLocale]. Falls back to en if locale missing.
 * The i18nDict literal lives in src/views/DashboardView.html (Object.assign
 * per AGENTS.md §i18n flat-key pattern) so the source of truth is co-located
 * with the CSS that styles the strings.
 *
 * Conventions (mirrors src/shell/chrome/RailMounts.mjs):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; the .tests.js uses vm.runInContext).
 *   - Auto-registers itself with globalShellRegistry at module init.
 *
 * Tests: src/views/DashboardView.tests.js (8 groups).
 */

// ─── HERO_TEMPLATE ──────────────────────────────────────────────────────────
// Markup lives here (not the .html file) so tests can construct/inspect it
// without DOM <template> cloning + jsdom. data-i18n keys reference the inline
// i18nDict literal in src/views/DashboardView.html.
//
// Visual fidelity: mirrors proposal/dashboard_mockup.html lines 290-326 (.hero
// block) — same emoji + greeting + sub-quote + 5 meta chips + 3 actions.
const HERO_TEMPLATE = `
<section class="dashboard-hero" aria-labelledby="dashboard-hero-heading">
  <div class="dashboard-hero-card">
    <div class="dashboard-hero-greeting">
      <div class="dashboard-hero-emoji" data-bind="hero-emoji">☀️</div>
      <h1 id="dashboard-hero-heading" data-bind="hero-greeting" data-i18n-key="dashboard.hero.greeting.placeholder">GOOD DAY, SCOUT</h1>
      <p class="dashboard-hero-sub" data-i18n="dashboard.hero.subquote.standard"></p>
      <div class="dashboard-hero-meta" role="list">
        <span class="dashboard-chip ok" role="listitem" aria-label="Tracker online">
          <span class="dot" aria-hidden="true"></span>
          <span data-i18n="dashboard.hero.chip.tracker"></span>
        </span>
        <span class="dashboard-chip" role="listitem">
          <span class="num" data-bind="trips-count">0</span>
          <span data-i18n="dashboard.hero.chip.trips"></span>
        </span>
        <span class="dashboard-chip" role="listitem">
          <span class="num" data-bind="total-km">0</span>
          <span data-i18n="dashboard.hero.chip.totalDist"></span>
        </span>
        <span class="dashboard-chip" role="listitem">
          <span class="num" data-bind="level">Scout</span>
        </span>
        <span class="dashboard-chip" role="listitem" data-i18n-chip="home">
          <span data-i18n="dashboard.hero.chip.home"></span>
        </span>
      </div>
    </div>
    <div class="dashboard-hero-actions">
      <button type="button" class="dashboard-qa-btn" id="dashboard-btn-resume" aria-disabled="true"
              title="No saved draft — start a new trip to begin">
        <span data-i18n="dashboard.hero.action.resume"></span>
      </button>
      <button type="button" class="dashboard-qa-btn" id="dashboard-btn-import">
        <span data-i18n="dashboard.hero.action.import"></span>
      </button>
      <button type="button" class="dashboard-qa-btn dashboard-qa-primary" id="dashboard-btn-plan-new"
              aria-label="Plan new trip — opens Trip Designer">
        <span data-i18n="dashboard.hero.action.plan"></span>
      </button>
    </div>
  </div>
</section>
`;

// ─── Constants & defaults ──────────────────────────────────────────────────

const SUPPORTED_LOCALES = ['en', 'es'];

// Default locale — align with src/views/index-shell.html <html lang="...">
// decision (en is the dev locale; es folds in via the same Object.assign).
function detectLocale() {
  // Fallback chain: explicit td_locale storage > navigator.language slice(0, 2)
  // > 'en'. Non-{en, es} prefixes (e.g., 'zh', 'fr') drop to 'en' per the
  // current SUPPORTED_LOCALES allowlist. Adding a new locale means adding
  // it to the allowlist AND shipping matching keys in DashboardView.html's
  // inline i18nDict.
  if (typeof window === 'undefined') return 'en';
  try {
    const stored = window.localStorage && window.localStorage.getItem('td_locale');
    if (stored && SUPPORTED_LOCALES.indexOf(stored) !== -1) return stored;
  } catch (_) { /* localStorage may be unavailable in tests / private browsing */ }
  if (typeof navigator !== 'undefined' && navigator && navigator.language) {
    const lang = String(navigator.language).slice(0, 2).toLowerCase();
    if (SUPPORTED_LOCALES.indexOf(lang) !== -1) return lang;
  }
  return 'en';
}

/**
 * Pick the (gradient class, emoji) pair for the current hour.
 * - morning:    05:00 ≤ h < 12:00  → sunrise palette
 * - afternoon:  12:00 ≤ h < 18:00  → midday palette
 * - evening:    else               → sunset palette
 *
 * @param {number} [hour] - 0..23. Defaults to the current wall-clock hour.
 * @returns {{className: string, emoji: string, i18nKey: string}}
 */
function resolveTimeOfDay(hour) {
  const h = typeof hour === 'number' ? hour : (typeof Date !== 'undefined' ? new Date().getHours() : 12);
  if (h >= 5 && h < 12) {
    return { className: 'dashboard-greeting-morning', emoji: '☀️', i18nKey: 'dashboard.hero.greeting.morning' };
  }
  if (h >= 12 && h < 18) {
    return { className: 'dashboard-greeting-afternoon', emoji: '🌤️', i18nKey: 'dashboard.hero.greeting.afternoon' };
  }
  return { className: 'dashboard-greeting-evening', emoji: '🌙', i18nKey: 'dashboard.hero.greeting.evening' };
}

/**
 * Read aggregate hero stats from localStorage with safe fallbacks. The
 * canonical storage keys aren't yet settled for v1 (P2.x closes), so we
 * accept multiple shapes and return zero defaults for missing data —
 * the hero never throws on missing storage.
 *
 * Tries in order: 'td_trips' (array) → 'td_trip_logs' (array) →
 * 'td_user_stats' (already aggregated) → mockup zeros.
 *
 * Returns the last-resort defaults (0 trips, 0 km, 'Scout' level) until
 * P3 ships trip-state writes to `td_trips` / `td_user_stats`. P2.1
 * doesn't write to those keys; reading them now just returns the
 * defaults. When P3.1 ships the wizard, this function starts returning
 * real numbers without changes here.
 *
 * @returns {{tripsCount: number, totalKm: number, level: string}}
 */
function globalGetDashboardHeroStats() {
  const defaults = { tripsCount: 0, totalKm: 0, level: 'Scout' };
  if (typeof window === 'undefined' || !window.localStorage) return defaults;
  try {
    const stored = window.localStorage.getItem('td_user_stats');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed && typeof parsed === 'object') {
        return {
          tripsCount: Number(parsed.tripsCount) || 0,
          totalKm: Number(parsed.totalKm) || 0,
          level: typeof parsed.level === 'string' ? parsed.level : defaults.level,
        };
      }
    }
    // Fallback to counting trips in td_trips / td_trip_logs aggregately.
    for (const key of ['td_trips', 'td_trip_logs']) {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const logs = JSON.parse(raw);
        if (Array.isArray(logs) && logs.length > 0) {
          const tripsCount = logs.length;
          const totalKm = logs.reduce(function (acc, log) {
            const km = Number(log && (log.km || log.distance || log.distanceKm)) || 0;
            return acc + km;
          }, 0);
          return { tripsCount: tripsCount, totalKm: totalKm, level: 'Scout' };
        }
      }
    }
  } catch (_) { /* JSON parse errors, quota errors — fall through to defaults */ }
  return defaults;
}

/**
 * Walk [data-i18n] elements inside `rootHtml` and replace textContent with
 * the locale-resolved string. Also resolves [data-i18n-key] (used for the
 * hero heading because its className + text both need to change per
 * time-of-day — the key is computed at runtime).
 *
 * Pure substring replace — cheap, no DOM traversal needed. Sufficient
 * because HERO_TEMPLATE has no nested elements with textContent.
 *
 * @param {string} rootHtml - the HTML to mutate
 * @param {string} locale - 'en' | 'es'
 * @returns {string} - the replaced HTML
 */
function applyI18n(rootHtml, locale) {
  // WARNING: regex-based HTML mutator (limitation per code-reviewer
  // closeout). Works for HERO_TEMPLATE because the template is FLAT —
  // no nested children inside [data-i18n] spans, no mixed tag levels. If
  // HERO_TEMPLATE ever gains nested elements inside a data-i18n span (e.g.,
  // `<button><span data-i18n="x">y</span> more</button>`), the regex would
  // match the outer span and swallow the trailing text. Migration path:
  // replace this with a DOM walker (parse rootHtml via DOMParser, walk
  // [data-i18n] nodes, serialize back).
  if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
  if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
  const dict = window.i18nDict;

  let out = rootHtml;
  // [data-i18n="key"] pattern.
  out = out.replace(
    /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
    function (_match, tag, attrsBefore, key, attrsAfter, inner) {
      const value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
      return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
    }
  );
  // [data-i18n="..."] self-closing variant (button spans wrapped around the i18n).
  out = out.replace(
    /<span([^>]*)data-i18n="([^"]+)"([^>]*)><\/span>/gi,
    function (_match, before, key, after) {
      const value = (dict[key] && (dict[key][locale] || dict[key].en)) || '';
      return '<span' + before + after + '>' + value + '</span>';
    }
  );
  return out;
}

/**
 * Mount the WelcomeHero into a canvas slot. Idempotent: re-mounting
 * cleanly replaces prior innerHTML before re-applying.
 *
 * @param {Element} canvasEl - the #shell-canvas container
 * @param {{dateHour?: number, stats?: object, locale?: string}} [props]
 */
function globalMountDashboardView(canvasEl, props) {
  props = props || {};
  if (!canvasEl) return;

  const time = resolveTimeOfDay(props.dateHour);
  const stats = props.stats || globalGetDashboardHeroStats();
  const locale = props.locale || detectLocale();

  // Apply i18n first so the final innerHTML is locale-correct.
  const localized = applyI18n(HERO_TEMPLATE, locale);

  // Insert into the canvas.
  canvasEl.innerHTML = localized;

  // Mutate the post-render DOM:
  // - Add the time-of-day gradient class to the h1.
  // - Set the hero emoji.
  // - Fill in the stats data-bind spans.
  const h1 = canvasEl.querySelector('#dashboard-hero-heading');
  if (h1) {
    // Strip placeholder class + apply the time-of-day class.
    h1.className = time.className;
    // Use the locale-resolved greeting text from i18nDict.
    try {
      const greeting = window.i18nDict && window.i18nDict[time.i18nKey]
        && (window.i18nDict[time.i18nKey][locale] || window.i18nDict[time.i18nKey].en);
      if (greeting) h1.textContent = greeting;
    } catch (_) { /* fallback — leave the rendered text as-is */ }
  }
  const emojiEl = canvasEl.querySelector('[data-bind="hero-emoji"]');
  if (emojiEl) emojiEl.textContent = time.emoji;
  const tripsEl = canvasEl.querySelector('[data-bind="trips-count"]');
  if (tripsEl) tripsEl.textContent = String(stats.tripsCount);
  const kmEl = canvasEl.querySelector('[data-bind="total-km"]');
  if (kmEl) kmEl.textContent = String(stats.totalKm);
  const levelEl = canvasEl.querySelector('[data-bind="level"]');
  if (levelEl) levelEl.textContent = stats.level;

  // Wire action buttons. Use planNew.addEventListener (NOT the global
  // typeof addEventListener === 'function' check) — the latter fails in
  // vm.runInContext test sandboxes that don't expose addEventListener as a
  // global, even though mock nodes do expose it per-instance. Checking the
  // element's own method is also more semantically correct.
  const planNew = canvasEl.querySelector('#dashboard-btn-plan-new');
  if (planNew && typeof planNew.addEventListener === 'function') {
    planNew.addEventListener('click', function () {
      // P2.1 closeout (per code-reviewer): gate the mode-flip on a SINGLE
      // canonical flag — window.__tripDesignerReady. TripDesignerView isn't
      // shipped until P3.1, so a click today must NOT orphan the canvas
      // (mode flip w/ no view). Once P3.1 sets window.__tripDesignerReady
      // = true, the click routes through globalShellMode.set('designing')
      // and the designer takes over the canvas via the per-mode
      // dispatcher tracked in proposal/implementation_roadmap.md §P2 §Q4.
      // Reading the flag at click time (not module init) — Group 6 Case A
      // in DashboardView.tests.js relies on this deferred read.
      const tripDesignerReady = typeof window !== 'undefined' && window.__tripDesignerReady === true;
      if (!tripDesignerReady) {
        // Warn-once per page-load so dev console isn't spammed by every
        // click while P3.1 isn't shipped. The flag lives on window so a
        // full reload resets it (one warn per click session).
        if (typeof window !== 'undefined' && !window.__dashboardGateWarnEmitted) {
          window.__dashboardGateWarnEmitted = true;
          if (window.console && window.console.warn) {
            window.console.warn('[DashboardView] PLAN NEW TRIP click gated: P3.1 TripDesignerView not yet registered — click is a no-op until P3.1 ships.');
          }
        }
        return;
      }
      if (typeof window !== 'undefined' && window.globalShellMode &&
          typeof window.globalShellMode.set === 'function') {
        try { window.globalShellMode.set('designing'); } catch (_) {}
      }
    });
  }
  // Import-CSV button: no behavior in P2.1 (the actual importer is Phase 47
  // work). Mark aria-disabled so screen readers + keyboard users see the
  // affordance but the click is a no-op (avoids silent dead-button UX).
  const importBtn = canvasEl.querySelector('#dashboard-btn-import');
  if (importBtn) importBtn.setAttribute('aria-disabled', 'true');
  const resumeBtn = canvasEl.querySelector('#dashboard-btn-resume');
  if (resumeBtn) resumeBtn.setAttribute('aria-disabled', 'true');
}

/**
 * Tear down the hero. Sets innerHTML to empty string so the canvas slot
 * is reclaimable by another view (TripDesignerView in P3, ActiveTripView
 * in P4). Idempotent.
 *
 * @param {Element} canvasEl
 */
function globalUnmountDashboardView(canvasEl) {
  if (!canvasEl) return;
  canvasEl.innerHTML = '';
}

///
/// refresh(data) — deferred to P2.2 (live-update when stats change). For
/// now it's a no-op stub so callers that depend on the contract from
/// proposal/implementation_roadmap.md §3 Target architecture don't crash.
///
function globalRefreshDashboardView(_data) {
  // Deferred: P2.2 metrics live-update. Stub exists to satisfy the
  // mount(canvasEl, props) / unmount() / refresh(data) trio.
}

// ─── Auto-registration ─────────────────────────────────────────────────────
//
// Register with the shell registry on module init. Per the Slot Registry
// contract (src/shell/registry.mjs), this happens at module evaluation
// time — BEFORE globalMountShell() executes globalShellRegistry.executeAll().
// Order in src/views/index-shell.html (after the chrome mounts) ensures
// this slot registration lands LAST in execution order but BEFORE mount
// (because each include becomes a separate <script>/style block in the
// rendered page, scripts run in source order before mount()).

if (typeof window !== 'undefined') {
  // Expose the mount contract on window so P3/P4 + tests can introspect /
  // override.
  window.globalMountDashboardView = globalMountDashboardView;
  window.globalUnmountDashboardView = globalUnmountDashboardView;
  window.globalRefreshDashboardView = globalRefreshDashboardView;
  window.globalGetDashboardHeroStats = globalGetDashboardHeroStats;

  // Register as the canvas mount. Single-slot pattern: only one view owns
  // the canvas per active shell session. P3.1 (TripDesignerView) and
  // P4.1 (ActiveTripView) must call `globalShellRegistry.unregister(
  // 'canvas')` BEFORE registering their own mount — the registry throws
  // on duplicate per src/shell/registry.mjs#Option C. Once P3.x / P4.x
  // land the canonical pattern becomes a per-mode canvas dispatcher
  // (proposal/implementation_roadmap.md §P3 §Q4 + §P4 §OCP). For P2.1
  // v1, owner-by-mount simplifies the mental model.
  if (window.globalShellRegistry && typeof window.globalShellRegistry.register === 'function') {
    try {
      window.globalShellRegistry.register('canvas', globalMountDashboardView);
    } catch (e) {
      // Slot already registered (e.g. test re-load). Per the Option C loud-
      // failure contract, surface to console without overwriting.
      // eslint-disable-next-line no-console
      console.warn('[DashboardView] canvas slot already registered, skipping', e && e.message);
    }
  }
}