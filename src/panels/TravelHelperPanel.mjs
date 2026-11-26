/**
 * TravelHelperPanel.mjs — Travel Helper inspector panel (💡 sidebar tab).
 *
 * ONE NAME, EVERYWHERE (user request 2026-10). The panel, its rail tab, its
 * dict keys, its DOM hooks, its CSS classes and its catalogue are all named
 * `travelHelper` — the plugin that owns the surface
 * (`fixtures/plugin-surfaces.json5`, split out of `tips`). The fallbacks below
 * carry the same name, because they are what renders when a dictionary entry
 * is missing. `advice` survives only as the domain word for the records
 * (an advice card, the gear-advice widget) — never as this panel's id.
 * ============================================================================
 * Panel contract: { id, mount(slotEl, props), unmount(slotEl), refresh(slotEl, props), getContent(props) }
 *
 * Two entry paths:
 *   1. Sidebar tab → globalShowPanel('travelHelper') → mounts the rail SHEET (`_isBridge`).
 *      getContent() stays as the panel's HTML contract for a caller that renders
 *      it itself (the shared-modal path).
 *   2. Inspector rail → mount(slotEl) mounts into the rail side panel.
 *
 * TWO VIEWS, ONE RENDER — the canonical condensed/full contract every rail
 * panel carries (GearClosetPanel, CalendarPanel, HistoryPanel …): the body
 * renders a `.sheet-condensed` view AND a `.sheet-full-only` view, and the
 * shell's own rules switch between them when the sheet is expanded
 * (src/shell/chrome/Shell.html: `.sheet-full-only{display:none}` +
 * `.rail-sheet-wrapper.fullscreen .sheet-full-only{display:block}`).
 *
 *   CONDENSED  the digest the rail sheet opens on: the context line, the
 *              category pills, then the TOP 3 emergency cards and the TOP 3
 *              tips as COMPACT rows (glyph + title + summary + priority — no
 *              numbered steps), one "+N more in the full view" line, the SOS
 *              bar, and the canonical bottom "Open Full" CTA. A DIGEST, not
 *              the whole list rendered small: opening this pane used to cost
 *              the reader every one of the ~23 cards of scrolling before they
 *              reached the CTA, and the full pane then drew all of them again.
 *              GearClosetPanel's condensed pane is the reference — its "Top 3
 *              Heaviest" rows and its CTA, never its table.
 *   FULL       the expanded sheet: a plugin-tinted hero banner carrying the
 *              counts, the trip context and the PINNED SOS BUTTON (right side),
 *              a filter bar (search field, category pills, the crossing ISSUE
 *              chips and the urgency toggle), the emergency section, and EVERY
 *              card with its numbered steps under its own section header. This
 *              is where the reading happens.
 *
 * FOUR FILTERS, ONE LIST. Category, search, issue chip and urgency each keep
 * their own verdict (four hidden classes: .tvh-hidden, .tvh-text-hidden,
 * .tvh-issue-hidden, .tvh-urgent-hidden) so no filter overwrites another's
 * decision, and the controls are painted from the same state that filters the
 * cards (a row that does not paint its selection reads as dead — the defect the
 * category pills already fixed once).
 *
 * THE TRIAGE ASSISTANT (spec §15.4) is the fifth way in, and it is the only one
 * that asks a question instead of filtering. The filters answer "show me
 * everything about cold", which presumes the reader already has the word; the
 * assistant answers the case that comes first when something is wrong and the
 * reader cannot name the category: WHERE is the problem → WHAT is happening →
 * HOW BAD (only where the answer changes) → the record, with its FIRST step
 * marked. It is a POINTER TABLE in the catalogue (`HELPER_TRIAGE` +
 * `triageMatch`): the tree holds record ids and nothing else, every label is an
 * i18n key, and this file ships no advice text — so the flow cannot duplicate a
 * step, cannot go half-translated and cannot contradict the record it lands on.
 * Three rules keep it honest: a location nothing on THIS trip can answer is not
 * offered; a leaf whose records the trip's own conditions excluded says so
 * instead of inventing a sentence; and the pinned SOS button is on every step,
 * because the hero that carries it is replaced while the flow is open.
 *
 * The ISSUE CHIPS and the urgency toggle come from the CATALOGUE, not from a
 * list here: `HELPER_ISSUES` (id + emoji + tags) sits next to the records whose
 * tags it matches, and the panel resolves the label `travelHelper.issue.<id>`
 * and asks `helperAdviceMatchesIssue` / `helperAdviceIsUrgent` for the verdict,
 * falling back to the card's own `data-tvh-tags` when the catalogue is absent.
 * An unknown chip id matches NOTHING rather than everything, a chip that could
 * not reach a record is not drawn, and a selection the current list cannot
 * satisfy is RELEASED (`_normalizedIssue` / `_normalizedUrgency`) instead of
 * hiding the panel behind a state no visible control explains. The issue row is
 * rendered in the full sheet's filter bar and the widget embed; the condensed
 * digest keeps its category pills, but the STATE still filters its list, because
 * the digest repaints from the same records.
 *
 * NO ESCALATION BLOCK ON THE CARDS (user decision 2026-10). Each emergency card
 * printed "Escalation: SOS available" plus its own trigger sentence — nine
 * copies of one header, competing with the single SOS button the hero already
 * pins. The pinned button IS the escalation path (its dialog carries the
 * contact, the raw coordinates and the SOS protocol), so the printed block is
 * gone. `escalate` stays ON the catalogue records; the panel stops drawing it,
 * which means a record's `escalate.note` is no longer rendered anywhere.
 *
 * THE TWO VIEWS REPAINT DIFFERENTLY, ON PURPOSE. The full view holds every card
 * and repaints by toggling the two hidden classes — no re-render, so the scroll
 * position and the focused pill survive. The digest holds a CAPPED SUBSET, so a
 * class toggle cannot express its verdict (select "Cold" and the three rows it
 * happens to hold are the wrong three); it re-renders its own list container
 * instead, which sits outside the pill row, so the press the user just made
 * keeps focus (see _refreshView).
 *
 * FILTERS FILTER THE WHOLE LIST. The category pills and the search field apply
 * to every card — emergency included (user report: "the filters don't seem to
 * work as we always see just 8 elements", because the emergency section used to
 * be exempt and nine cards never moved). The safety ACTION is pinned instead of
 * every emergency card: the full view's hero carries the SOS button on the
 * right, always visible whatever the filter says, and the condensed digest keeps
 * its own SOS bar.
 *
 * NO inline handlers (AGENTS.md §5.3). The category pills, the SOS buttons, the
 * search field, its clear button and the "Open Full" CTA all carry `data-*`
 * hooks; ONE document-level delegated click listener + ONE delegated input
 * listener drive them (`_wireOnce`), so the wiring survives the `innerHTML`
 * re-render that mount() and refresh() each perform, and it covers either host
 * AND either view.
 *
 * THE FIRST AID KIT IS A MODAL, NOT A CARD. The kit is COMPOSED per trip
 * (duration x conditions x companions) by FirstAidKit.mjs, so it cannot come from
 * the catalogue; it reaches the panel through
 * src/services/travel-helper-first-aid-bridge.mjs as ONE card whose `lines` are
 * the plan's own rows (item, count, packed grams, why), listed by `_kitItemsHtml`
 * under a "What to bring" head that repeats the totals.
 *
 * Reading a dozen packing lines inside the advice list is what made the pane feel
 * long, and a packing plan is not advice — so the LIST carries nothing for the
 * kit at all (user request 2026-10-16). The HERO's kit button opens the app's
 * shared modal (`_openKitModal`), which lists the lines, the plan's read-first
 * notes and the one action. ONE control for the whole feature, in the one surface
 * that already pinned it.
 *
 * Two guards keep that honest:
 *   • The catalogue ALSO lists a `first-aid-kit-plan` placeholder (a static
 *     one-line summary, no steps) written as the seam for this feature. When the
 *     bridge answers with the real card, `_getContextAndItems` drops the
 *     placeholder, so the kit never appears twice; with the kit module absent
 *     the placeholder is all there is — rendered as an ordinary tip record, with
 *     its own `first-aid` pill — which is what keeps the module a SOFT
 *     dependency rather than a crash. The include of the bridge module in
 *     index-shell.html is what makes the real card arrive at all — the panel has
 *     always been a classic include, so it reads the bridge off `window`.
 *   • The kit is not a card, so its category is deliberately NOT fed to the pill
 *     row: there would be nothing for a `first-aid` pill to filter to. The HERO is
 *     where the kit lives — one button beside the pinned SOS button that opens the
 *     modal, and the modal carries the Add to Closet action.
 *
 * CSS lives in src/panels/TravelHelperPanel.css (included by index-shell.html), not
 * in an injected `<style>` string — the extraction migration described there.
 *
 * Data source: window.TravelHelperCatalog (set by src/services/TravelHelperCatalog.mjs
 * loaded as an ESM <script type="module"> in index-shell.html). If the catalog
 * hasn't loaded yet, the panel degrades to a static message.
 *
 * NO import/export — GAS include-pipeline classic <script>. (AGENTS.md §1.3.)
 */

(function () {
  'use strict';

  // ── i18n: reuse _sharedPanel.t() bridge, fall back to locale detection ──
  var _S = (typeof window !== 'undefined' && window._sharedPanel) || null;

  function _t(key, fallback) {
    if (_S && typeof _S.t === 'function') {
      try { return _S.t(key, fallback); } catch (_) {}
    }
    return fallback || key;
  }

  function _esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Current UI locale ('en' | 'es') — mirrors tdGetLocale() in index-shell.html
  // and js/i18n-bridge.mjs: the canonical persisted key is `td_locale`.
  //
  // The previous implementation probed window.globalT('travelHelper.panel.title') and
  // treated "the key resolved" as Spanish. That probe answers *did the key
  // resolve*, not *which locale is active*: for an ENGLISH user the key
  // resolves to 'Travel Helper', which is not the key itself, so the panel
  // concluded 'es'. Every catalogue field (title / summary / steps / note) is
  // an { en, es } pair, so that one bad probe flipped the entire panel's
  // advice text to Spanish for English readers.
  //
  // Cached per render cycle (_renderPanel clears _localeCache) so the per-card
  // text resolution does not hit localStorage once per string (audit 4.6).
  var _localeCache = null;
  function _detectLocale() {
    if (_localeCache) return _localeCache;
    try {
      var saved = window.localStorage.getItem('td_locale');
      if (saved === 'es' || saved === 'en') { _localeCache = saved; return saved; }
    } catch (_) { /* localStorage may be unavailable */ }
    return (_localeCache = 'en');
  }

  function _str(obj) {
    if (obj === null || obj === undefined) return '';
    if (typeof obj === 'string') return obj;
    var loc = _detectLocale();
    if (typeof obj === 'object' && obj[loc]) return obj[loc];
    if (typeof obj === 'object' && obj.en) return obj.en;
    return String(obj);
  }

  // ── Render helpers ──────────────────────────────────────────────────────

  /** The digest's head: ONE line (title + trip context). The subtitle moved
   *  out with the condensed pass (user request 2026-10-17) — it restated what
   *  the panel is, in the pane where every row costs height. The full sheet's
   *  hero still carries it. */
  function _renderHeader(ctx) {
    var title = _t('travelHelper.panel.title', 'Travel Helper');
    var ctxSummary = _renderContextSummary(ctx);

    return '<div class="tvh-head">' +
      _tvhIco('tvh-ic', 'svgSparkle', '💡') +
      '<div style="flex:1;min-width:0;">' +
        '<div class="tvh-title">' + _esc(title) + '</div>' +
      '</div>' +
      '<div class="tvh-ctx-summary">' + ctxSummary + '</div>' +
    '</div>';
  }

  // The context line showed INTERNAL tokens: `ctx.phase` is the trip state
  // machine's own vocabulary ('pre-deploy' | 'active' | 'complete') and
  // `ctx.season` is a lowercase English word, neither of them translated. Map
  // both, and prettify anything unrecognised rather than printing a raw id
  // (AGENTS.md §5.5: no internal token reaches the user).
  function _prettyToken(token) {
    var s = String(token || '').replace(/[-_]+/g, ' ').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }

  var _PHASE_KEYS = { 'pre-deploy': 'preDeploy', 'active': 'active', 'complete': 'complete' };
  function _phaseLabel(phase) {
    var k = _PHASE_KEYS[phase];
    if (k) return _t('travelHelper.ctx.phase.' + k, _prettyToken(phase));
    return _prettyToken(phase);
  }

  var _SEASON_KEYS = { spring: 'spring', summer: 'summer', fall: 'fall', winter: 'winter' };
  function _seasonLabel(season) {
    var k = _SEASON_KEYS[String(season || '').toLowerCase()];
    if (k) return _t('travelHelper.ctx.season.' + k, _prettyToken(season));
    return _prettyToken(season);
  }

  /** The human-readable trip facts, in display order. ONE source so the
   *  condensed context line and the full hero's trip stat cannot disagree. */
  function _contextParts(ctx) {
    var parts = [];
    if (!ctx) return parts;
    if (ctx.phase) parts.push(_phaseLabel(ctx.phase));
    if (typeof ctx.tempC === 'number') parts.push(ctx.tempC + '°C');
    if (ctx.season) parts.push(_seasonLabel(ctx.season));
    return parts;
  }

  /** The condensed context line. A trip the forecast has no facts for says so in
   *  FULL (spec §10b #5): "(no live forecast)" named the missing input but not
   *  the consequence, so the reader could not tell whether the advice below was
   *  wrong or merely general. The compact `noWeather` string still names the
   *  missing input where there is no room for a sentence — the full hero's stat
   *  chip (`_contextStat`), which cannot carry a second line. */
  function _renderContextSummary(ctx) {
    if (!ctx || !ctx.hasTrip) return _esc(_t('travelHelper.panel.noTrip', 'No active trip — general advice only'));
    var parts = _contextParts(ctx);
    var hasConditions = typeof ctx.tempC === 'number' || ctx.season;
    var conditionsNote = hasConditions
      ? ''
      : _t('travelHelper.panel.noLiveConditions', 'No live conditions available — showing general advice for this trip shape');
    return _esc(parts.join(' • ')) + (conditionsNote ? '<br><em>' + _esc(conditionsNote) + '</em>' : '');
  }

  /** The same trip facts as plain text, for the full hero's stat row — a stat
   *  chip cannot carry the condensed line's `<br><em>` note. */
  /** The hero's third stat: WHEN this trip is, in words a reader can use.
   *
   *  It used to print the two internal facts bare — `Planned • Fall` — under a
   *  compass glyph, which is the Lost/Nav issue chip's own emoji: the same glyph
   *  meaning "your trip" in the hero and "you are lost" in the chip row. And
   *  "Planned" is the trip state machine's `pre-deploy` renamed, which means
   *  nothing to a reader who does not know the machine exists.
   *
   *  So: one string that names the subject ("Trip: …"), filled from the SAME two
   *  phase/season values, with a glyph that is not already spoken for.
   */
  function _contextStat(ctx) {
    if (!ctx || !ctx.hasTrip) return _t('travelHelper.panel.noTrip', 'No active trip — general advice only');
    var parts = _contextParts(ctx);
    if (!parts.length) return _t('travelHelper.panel.noWeather', '(no live forecast)');
    return _t('travelHelper.panel.tripState', 'Trip: {facts}')
      .replace('{facts}', parts.join(' · '));
  }

  // ── Category pills ──────────────────────────────────────────────────────
  // A pill is a real <button aria-pressed>, the shape the shell's other filter
  // chips use (.cel-filter-chip in CelestialOutlookPanel). It used to be a <div>
  // with an inline onclick: not focusable, not keyboard-operable, and — because
  // nothing ever painted the selection — the row LOOKED dead even on the clicks
  // where the filter did run. The click itself is handled by the delegated
  // listener at the bottom of this file.
  function _chipHtml(cat, label, activeCat, emoji) {
    var isActive = (activeCat || 'all') === cat;
    var glyph = emoji
      ? '<span class="tvh-chip-emoji" aria-hidden="true">' + _emojiGlyph(emoji) + '</span>'
      : '';
    return '<button type="button" class="tvh-category' + (isActive ? ' active' : '') + '"' +
      ' data-category="' + _esc(cat) + '"' +
      ' aria-pressed="' + (isActive ? 'true' : 'false') + '">' +
      glyph + _esc(label) + '</button>';
  }

  /** The catalogue's category table: `[{ id, emoji }]` in the order the row
   *  should read. No catalogue → no icons and the data's own order, which is
   *  the old fallback. */
  function _categoryMeta() {
    var cat = _catalog();
    return (cat && Array.isArray(cat.HELPER_CATEGORY_META)) ? cat.HELPER_CATEGORY_META : [];
  }

  function _categoryEmoji(cat) {
    var meta = _categoryMeta();
    for (var i = 0; i < meta.length; i++) {
      if (meta[i] && meta[i].id === cat) return meta[i].emoji || '';
    }
    return '';
  }

  /** ALPHABETICAL by the reader's own label, with TWO pinned pills (user
   *  request 2026-10-17).
   *
   *  The row used to follow `HELPER_CATEGORY_META`'s safety-first ranking
   *  (emergency, injury, cold…), which meant the order was a decision the
   *  reader could not see: "why is Animal after Hydration?". A filtering row is
   *  something people scan by name, so it is sorted by name — and by the
   *  TRANSLATED name, because a Spanish reader looks for "Frío" under F, not
   *  where English puts "Cold". The catalogue table still owns the GLYPHS.
   *
   *  EMERGENCY is the deliberate exception (user request 2026-10-17): it is not
   *  found by scanning an alphabet, it is the one pill a panicking reader may
   *  need before reading anything else, and "Emergency" lands mid-row between
   *  "Cold" and "Gear" when sorted. So All is first (the reset pill,
   *  `_renderCategoryChips` pins it) and Emergency is second, in every locale;
   *  everything after that is alphabetical. */
  function _orderedCategories(categories) {
    return (categories || []).slice().sort(function (a, b) {
      if (a === 'emergency') return -1;
      if (b === 'emergency') return 1;
      var la = _t('travelHelper.category.' + a, a);
      var lb = _t('travelHelper.category.' + b, b);
      return String(la).localeCompare(String(lb), undefined, { sensitivity: 'base' });
    });
  }

  // ── Issue chips + urgency toggle (spec §15.2) ────────────────────────────
  // The catalogue owns the vocabulary (`HELPER_ISSUES`: id + emoji + tags) and
  // the predicate that reads it; this file owns the buttons and their labels.
  // That split is deliberate: a chip's tags must be the ones the records carry,
  // and a second copy here is the one place they could silently drift.

  /** An issue chip's tag set from the catalogue's vocabulary. `null` means "no
   *  filter" (no chip selected); an EMPTY array means the id is unknown, which
   *  matches nothing — fail closed, exactly like the catalogue predicate, so a
   *  drifted id shows an empty list the test catches rather than the whole
   *  catalogue under a chip that lies about what it selected. */
  function _issueTags(issueId) {
    if (!issueId) return null;
    var cat = (typeof window !== 'undefined' && window.TravelHelperCatalog) ? window.TravelHelperCatalog : null;
    var issues = (cat && cat.HELPER_ISSUES) || [];
    for (var i = 0; i < issues.length; i++) {
      if (issues[i] && issues[i].id === issueId) return issues[i].tags || [];
    }
    return [];
  }

  /** Does a record survive the selected issue chip? Read through the catalogue's
   *  own predicate when it is published (ONE rule), with the tag intersection as
   *  the fallback for a host that ships the cards without the catalogue. */
  function _recordMatchesIssueId(rec, issueId) {
    if (!issueId) return true;
    var cat = (typeof window !== 'undefined' && window.TravelHelperCatalog) ? window.TravelHelperCatalog : null;
    if (cat && typeof cat.helperAdviceMatchesIssue === 'function') return !!cat.helperAdviceMatchesIssue(rec, issueId);
    var want = _issueTags(issueId) || [];
    var have = (rec && rec.tags) || [];
    for (var i = 0; i < have.length; i++) if (want.indexOf(have[i]) >= 0) return true;
    return false;
  }

  function _recordMatchesIssue(rec) { return _recordMatchesIssueId(rec, _activeIssue); }

  /** The same decision for a card already in the DOM, from the `data-tvh-tags`
   *  attribute the render wrote. */
  function _tagsMatchAttr(tagsAttr, issueId) {
    if (!issueId) return true;
    var want = _issueTags(issueId);
    if (!want) return true;
    if (!want.length) return false;
    var have = String(tagsAttr == null ? '' : tagsAttr).split(' ');
    for (var i = 0; i < have.length; i++) if (have[i] && want.indexOf(have[i]) >= 0) return true;
    return false;
  }

  /** Urgent = the SOS claim the escalation chain already trusts, NOT a second
   *  reading of `priority` (which stays a ranking). */
  function _recordIsUrgent(rec) {
    var cat = (typeof window !== 'undefined' && window.TravelHelperCatalog) ? window.TravelHelperCatalog : null;
    if (cat && typeof cat.helperAdviceIsUrgent === 'function') return !!cat.helperAdviceIsUrgent(rec);
    return !!(rec && rec.escalate && rec.escalate.sos === true);
  }

  function _allRecords(data) {
    return ((data && data.tips) || []).concat((data && data.emergency) || []);
  }

  /** The records ONE category pill can reach. The issue chips are computed from
   *  this, not from the whole list (user request 2026-10-17: "we need to group
   *  by category — if that pill is selected").
   *
   *  Before this, the chips were computed from every record the trip had, so a
   *  category narrowed the cards while the chip row kept advertising chips that
   *  could not narrow anything further — pressing Bike inside Camping changed
   *  nothing and looked broken. A chip that reaches nothing inside the category
   *  you are looking at is a dead control, so it is not drawn.
   *
   *  The category fallback mirrors `_cardHidden`: a record with no category of
   *  its own belongs to the group it was listed under, which is why the two
   *  agree on what "inside this category" means. */
  function _recordsInCategory(data, cat) {
    var all = _allRecords(data);
    if (!cat || cat === 'all') return all;
    var kept = [];
    for (var i = 0; i < all.length; i++) {
      if (_recordCategory(data, all[i]) === cat) kept.push(all[i]);
    }
    return kept;
  }

  /** The category ONE record belongs to, by the same fallback its card's
   *  `data-category` carries: its own category, else the list it was drawn
   *  under. Scoping the chips and hiding the cards therefore cannot disagree
   *  about what "inside this category" means. */
  function _recordCategory(data, rec) {
    if (!rec) return '';
    if (rec.category) return rec.category;
    return _isEmergency(data, rec) ? 'emergency' : 'tips';
  }

  function _isEmergency(data, rec) {
    var em = (data && data.emergency) || [];
    for (var i = 0; i < em.length; i++) if (em[i] === rec) return true;
    return false;
  }

  /** Which list a record was drawn under — the same fallback `_cardHidden`
   *  reads off the card's `data-category`, so scoping and hiding cannot drift. */
  function _isEmergency(data, rec) {
    var em = (data && data.emergency) || [];
    for (var i = 0; i < em.length; i++) if (em[i] === rec) return true;
    return false;
  }

  /** The chips that can actually reach something, in the catalogue's order.
   *  A chip whose selection would empty the panel is not drawn: the issue row
   *  narrows, it does not lead to a dead end (the catalogue test guarantees each
   *  chip matches at least one record in the whole catalogue; this is the same
   *  rule applied to the list on screen, INSIDE the selected category). */
  function _renderIssueChips(data, activeIssue, cat) {
    var api = (typeof window !== 'undefined' && window.TravelHelperCatalog) ? window.TravelHelperCatalog : null;
    var issues = (api && api.HELPER_ISSUES) || [];
    if (!issues.length) return '';
    var records = _recordsInCategory(data, cat);
    var html = '';
    for (var i = 0; i < issues.length; i++) {
      var issue = issues[i];
      if (!issue || !issue.id) continue;
      var reaches = false;
      for (var r = 0; r < records.length; r++) {
        if (_recordMatchesIssueId(records[r], issue.id)) { reaches = true; break; }
      }
      if (!reaches) continue;
      var isActive = activeIssue === issue.id;
      html += '<button type="button" class="tvh-issue' + (isActive ? ' active' : '') + '"' +
        ' data-tvh-issue="' + _esc(issue.id) + '"' +
        ' aria-pressed="' + (isActive ? 'true' : 'false') + '">' +
        '<span class="tvh-issue-emoji" aria-hidden="true">' + _emojiGlyph(issue.emoji) + '</span>' +
        _esc(_t('travelHelper.issue.' + issue.id, issue.id)) +
      '</button>';
    }
    if (!html) return '';
    return '<div class="tvh-issues" role="group" aria-label="' +
      _esc(_t('travelHelper.panel.issues', 'Issues')) + '">' + html + '</div>';
  }

  /** The urgency toggle, as a pill in the SCOPE GROUP (user request
   *  2026-10-17: "urgent only should be put in the tvhcontext-pill"). It sits
   *  beside All advice / For this trip because it answers the same kind of
   *  question — which list am I reading — and it is therefore always visible,
   *  never inside the `Filters` disclosure.
   *
   *  Drawn only when the trip's list actually holds an urgent record: a toggle
   *  that can only ever show an empty panel is a dead end, not a filter. */
  function _renderUrgencyToggle(data, urgentOnly) {
    if (!_hasUrgentRecords(data)) return '';
    var on = !!urgentOnly;
    return '<button type="button" class="tvh-context tvh-urgent' + (on ? ' active' : '') + '"' +
      ' data-tvh-urgent-only="1"' +
      ' aria-pressed="' + (on ? 'true' : 'false') + '"' +
      ' title="' + _esc(_t('travelHelper.panel.urgentHelp', 'Advice that calls emergency services')) + '">' +
      _tvhIco('tvh-urgent-emoji', 'svgAlert', '🚨') +
      _esc(_t('travelHelper.panel.urgentOnly', 'Urgent only')) +
    '</button>';
  }

  /** Does the list on screen hold any urgent record? One reader for the two
   *  places that need the answer (the toggle's existence and the `_refreshView`
   *  repaint), so they cannot disagree. */
  function _hasUrgentRecords(data) {
    var records = _allRecords(data || {});
    for (var i = 0; i < records.length; i++) {
      if (_recordIsUrgent(records[i])) return true;
    }
    return false;
  }

  function _renderCategoryChips(categories, activeCat) {
    var ordered = _orderedCategories(categories);
    var html = _chipHtml('all', _t('travelHelper.category.all', 'All'), activeCat, _categoryEmoji('all'));
    for (var i = 0; i < ordered.length; i++) {
      var cat = ordered[i];
      var label = _t('travelHelper.category.' + cat, cat.charAt(0).toUpperCase() + cat.slice(1));
      html += _chipHtml(cat, label, activeCat, _categoryEmoji(cat));
    }
    return html;
  }

  /** A filter row with a VISIBLE caption. The three vocabularies answer three
   *  different questions (category / what went wrong / activity), and without a
   *  caption they read as one wall of pills that repeats words like "Cold". */
  function _filterRowHtml(labelKey, labelFallback, inner, modifier) {
    if (!inner) return '';
    return '<div class="tvh-filter-row' + (modifier ? ' ' + modifier : '') + '">' +
      '<span class="tvh-row-label">' + _esc(_t(labelKey, labelFallback)) + '</span>' +
      '<div class="tvh-row-body">' + inner + '</div>' +
    '</div>';
  }

  /** One chip row, rendered once per view — each view owns its own pills so a
   *  view can be shown or hidden by CSS without taking the other's state with
   *  it (the filter repaints BOTH rows, see _refreshView). */
  function _renderChips(categories, activeCat) {
    return '<div class="tvh-chips" role="group" aria-label="' +
      _esc(_t('travelHelper.panel.categories', 'Advice categories')) + '">' +
      _renderCategoryChips(categories, activeCat) + '</div>';
  }

  // Which cards the active category hides. ONE rule for the whole list: a card
  // is filtered out when a category is selected and it does not carry it.
  //
  // The emergency section used to be exempt — it stayed in view whatever the
  // pills said — so nine safety cards out of the panel's ~23 never moved and
  // choosing a category barely changed the screen (user report: "the filters
  // don't seem to work as we always see just 8 elements"). The safety action is
  // pinned instead: the full view's hero draws the SOS button, always visible
  // (see _renderHero), and `All` — the default — brings every card back.
  function _cardHidden(cat, cardCat) {
    return (cat || 'all') !== 'all' && cardCat !== cat;
  }

  // A glyph the catalogue lost would render as U+FFFD ("\uFFFD") or carry stray
  // padding — that is exactly what four animal items shipped with. Normalise at
  // the output boundary so a bad glyph degrades to the generic card icon instead
  // of a replacement character.
  function _emojiGlyph(raw) {
    var g = String(raw == null ? '' : raw).trim();
    if (!g || g.indexOf('\uFFFD') >= 0) return '📄';
    return g;
  }

  /** An app chrome mark from the shared stroke registry (`UL_ICONS`).
   *
   *  `fallback` is the glyph this control used before the registry existed, so
   *  an early boot (or a host without UiKit) still draws a mark instead of an
   *  empty box. Chrome only: the advice records' own catalogue glyphs stay
   *  glyphs, because they are the vocabulary the chips filter by.
   */
  function _tvhSvg(name) {
    try { return (window.UL_ICONS && window.UL_ICONS[name]) || ''; } catch (_) { return ''; }
  }

  function _tvhIco(cls, name, fallback) {
    return '<span class="' + cls + '" aria-hidden="true">' + (_tvhSvg(name) || fallback) + '</span>';
  }

  /** The lower-cased haystack the full view's search field matches against.
   *  Built at render time into a data attribute rather than read back from the
   *  DOM: the filter must not have to know how a card is laid out, and the
   *  steps are searchable without walking an <ol>. */
  function _searchHaystack(rec) {
    var bits = [_str(rec.title), _str(rec.summary)];
    var steps = rec.steps || [];
    for (var i = 0; i < steps.length; i++) bits.push(_str(steps[i]));
    return bits.join(' ').toLowerCase();
  }

  /** ONE card builder, two densities.
   *
   *  `compact` is the condensed digest's row: the glyph, the title, the summary
   *  and (when the record is urgent) its red marker — and NOT the numbered
   *  steps, which are what makes a card cost 5 lines instead of 2. The full sheet draws the same records at full
   *  density, so the two views can never disagree about a card's content, its
   *  category or its search haystack; only the density differs.
   *
   *  Both densities carry the same hooks (.tvh-card + data-tvh-*), because the
   *  delegated filter reads them: a digest row that skipped them would be a row
   *  the pills could not talk about.
   *
   *  `triage` is the third density, and it is the ONE context where the four
   *  filters do not apply: a card answering "my ankle is swelling" is not a row
   *  of the list, so a category pill left selected from earlier must not be able
   *  to hide the answer. It also marks the FIRST step, because the reader asked
   *  what to do and the first line is the answer.
   *
   *  No escalation block at all — see the docblock (user decision 2026-10). */
  function _renderAdviceCard(rec, group, activeCat, compact, triage) {
    var emoji = _emojiGlyph(rec.emoji);
    var title = _str(rec.title);
    var summary = _str(rec.summary);
    var priority = rec.priority !== undefined && rec.priority !== null ? rec.priority : 999;
    // ONLY the urgent marker is printed (user request: "hide
    // <span class=\"tvh-priority\">10</span>"). The bare chip was the card's
    // sort position (1…60) leaking into the UI: it explained nothing to the
    // reader, and its only consumer is the ordering, which the list already
    // does by sorting. The red marker stays — "this one cannot wait" is a fact
    // about the advice, not about the sort — and it sits on the leading
    // emergency card, which is what the priority-1 record is.
    var priorityBadge = priority <= 1
      ? '<span class="tvh-priority urgent">' + priority + '</span>'
      : '';

    // The steps are a CHECKLIST in both hosts (see _stepsInnerHtml). The
    // "Start here" badge used to be triage-only, which meant the list the panel
    // actually opens on never said where to begin (user report 2026-10-17).
    var stepsHtml = (!compact && rec.steps && rec.steps.length)
      ? '<ol class="tvh-steps">' + _stepsInnerHtml(rec) + '</ol>'
      : '';

    var summaryHtml = summary ? '<div class="tvh-summary">' + _esc(summary) + '</div>' : '';
    // The kit's CONTENTS, above the action it files them with. A record that
    // carries lines but no action (a host that built its own card) still gets
    // the list; the list is the detail, the button is the shortcut.
    var itemsHtml = (!compact && rec.lines && rec.lines.length) ? _kitItemsHtml(rec) : '';
    // The kit card's action row, in BOTH densities. It was full-sheet-only at
    // first, on the theory that a digest row is 2 lines and the "Open Full" CTA
    // sits right below it — measured in the real sheet, that meant the pane the
    // user actually opens showed the kit card with NO button anywhere (0 visible
    // `.tvh-kit-add` in the condensed rail sheet, 1 only after expanding), which
    // is indistinguishable from the feature not being linked at all. Only a
    // record that carries a PLAN gets it: the catalogue's placeholder can be
    // rendered with no kit module on the page, and there is nothing to add then.
    var actionHtml = rec.kit ? _kitActionHtml(rec) : '';
    var cardCat = rec.category || group || 'tips';
    // The triage answer is outside the filtered list (see the docblock): all four
    // verdicts are forced to "visible" there, whatever the panel's state says.
    var textHidden = !triage && !_matchesQuery(rec);
    // The issue chip and the urgency toggle are decided HERE, at render, from
    // the record itself — so the digest's repaint (which re-runs this builder)
    // is filtered by the same rule as the DOM toggle path below.
    var issueHidden = !triage && !_recordMatchesIssue(rec);
    var urgentHidden = !triage && _urgentOnly && !_recordIsUrgent(rec);
    var activityHidden = !triage && !!_activeActivity && !_recordMatchesActivityId(rec, _activeActivity);
    var catHidden = triage ? false : _cardHidden(activeCat, cardCat);
    // A DIGEST row is a door, not a dead row (user request: "make this tappable so
    // it goes directly to the issue so we can treat them quickly"). The row used
    // to be a static div: the only way into the item it named was the sheet's
    // Open Full CTA and then a hunt down the list. The emoji + title + summary
    // are a real BUTTON now — the kit action and the ⋯ menu stay outside it, so no
    // control is nested inside another — and it lands on that card in the full
    // view, uncapping the emergency block and marking the row it opened.
    //
    // Full-density and triage cards keep the plain reading layout: the full card
    // already IS the item (nothing to jump to), and the triage answer is the end
    // of the flow.
    var recId = _esc(rec.id || '');
    var emojiHtml = '<span class="tvh-emoji" aria-hidden="true">' + emoji + '</span>';
    var bodyInner = '<div class="tvh-title">' + _esc(title) + '</div>' + summaryHtml + itemsHtml + stepsHtml;
    var contentHtml = emojiHtml + '<div class="tvh-body">' + bodyInner + actionHtml + '</div>';
    if (compact && !triage) {
      var openLabel = _t('travelHelper.card.openItem', 'Open “{title}” in the full list').replace('{title}', title);
      contentHtml = '<button type="button" class="tvh-digest-main" data-tvh-digest-open="' + recId + '"' +
          ' aria-label="' + _esc(openLabel) + '">' +
          emojiHtml + '<div class="tvh-body">' + bodyInner + '</div>' +
        '</button>' +
        actionHtml;
    } else if (!compact && !triage) {
      var expanded = _isTvhCardExpanded(rec.id || '');
      var toggleLabel = expanded
        ? _t('travelHelper.card.collapse', 'Collapse details')
        : _t('travelHelper.card.expand', 'Expand details');
      var toggleLabelFull = toggleLabel + ' — ' + title;
      var headHtml = '<div class="tvh-head-row">' +
        '<button type="button" class="tvh-card-toggle" data-tvh-card-toggle="' + recId + '"' +
          ' aria-expanded="' + (expanded ? 'true' : 'false') + '"' +
          ' aria-label="' + _esc(toggleLabelFull) + '"' +
          ' title="' + _esc(toggleLabel) + '">' +
          '<span class="tvh-title">' + _esc(title) + '</span>' +
        '</button>' +
      '</div>';
      var detailsHtml = '<div class="tvh-collapsible-body"' + (expanded ? '' : ' hidden') + '>' +
        summaryHtml + itemsHtml + stepsHtml + actionHtml +
      '</div>';
      contentHtml = emojiHtml + '<div class="tvh-body">' + headHtml + detailsHtml + '</div>';
    }
    // ONE label for both attributes: the button's own action text, computed
    // once. The accessible name adds the card's title, and both are escaped AT
    // the attribute (a record's title is user copy, never markup).
    var chevronLabel = _isTvhCardExpanded(rec.id || '')
      ? _t('travelHelper.card.collapse', 'Collapse details')
      : _t('travelHelper.card.expand', 'Expand details');
    // The accessible name is composed FIRST and escaped ONCE at the attribute:
    // the card title is user copy and must not carry markup into the label.
    var chevronAria = chevronLabel + ' — ' + String(title || '');
    var chevronHtml = (!compact && !triage)
      ? '<button type="button" class="tvh-card-chevron" data-tvh-card-toggle="' + recId + '"' +
          ' aria-expanded="' + (_isTvhCardExpanded(rec.id || '') ? 'true' : 'false') + '"' +
          ' aria-label="' + _esc(chevronAria) + '"' +
          ' title="' + _esc(chevronLabel) + '">' +
          '<span class="tvh-card-toggle-ico" aria-hidden="true">' + (_isTvhCardExpanded(rec.id || '') ? '▾' : '▸') + '</span>' +
        '</button>'
      : '';
    return '<div class="tvh-card' + (compact ? ' tvh-card--digest' : '') +
      (triage ? ' tvh-card--triage' : '') +
      ((!compact && !triage && !_isTvhCardExpanded(rec.id || '')) ? ' tvh-card--collapsed' : '') +
      (catHidden ? ' tvh-hidden' : '') +
      (textHidden ? ' tvh-text-hidden' : '') +
      (issueHidden ? ' ' + _ISSUE_HIDDEN_CLASS : '') +
      (urgentHidden ? ' ' + _URGENT_HIDDEN_CLASS : '') +
      (activityHidden ? ' ' + _ACTIVITY_HIDDEN_CLASS : '') + '"' +
      ' data-tvh-id="' + recId + '"' +
      ' data-tvh-group="' + _esc(group || 'tips') + '"' +
      ' data-category="' + _esc(cardCat) + '"' +
      ' data-tvh-tags="' + _esc((rec.tags || []).join(' ')) + '"' +
      ' data-tvh-activity="' + _esc((((rec.applies || {}).activity) || []).join(' ')) + '"' +
      (_recordIsUrgent(rec) ? ' data-tvh-urgent="1"' : '') +
      ' data-tvh-text="' + _esc(_searchHaystack(rec)) + '">' +
      contentHtml +
      priorityBadge +
      chevronHtml +
      _cardToolsHtml(rec) +
    '</div>';
  }

  /** The reader's ticks for one record: a sparse array of booleans, never the
   *  record itself (a record is catalogue data and must not grow UI state). */
  function _doneStepsFor(id) {
    if (!id) return [];
    if (!_stepDone[id]) _stepDone[id] = [];
    return _stepDone[id];
  }

  /** The numbered steps of ONE record, as an interactive checklist.
   *
   *  Every line is a native checkbox inside a label, so the whole line is the
   *  hit area and the control is keyboard-operable without a role shim; a ticked
   *  line is struck through, and the FIRST unfinished line carries the "Start
   *  here" badge — in the full sheet and in the triage answer alike (it used to
   *  be triage-only). One builder for the render and the in-place repaint, so a
   *  tick cannot leave a second copy of the list saying something different. */
  function _stepsInnerHtml(rec) {
    var steps = (rec && rec.steps) || [];
    var yes = _doneStepsFor(rec && rec.id);
    var firstOpen = -1;
    for (var f = 0; f < steps.length; f++) {
      if (!yes[f]) { firstOpen = f; break; }
    }
    var html = '';
    for (var i = 0; i < steps.length; i++) {
      var isFirst = i === firstOpen;
      html += '<li class="tvh-step' + (isFirst ? ' tvh-step--first' : '') +
        (yes[i] ? ' tvh-step--done' : '') + '">' +
        '<label class="tvh-step-label">' +
          '<input type="checkbox" class="tvh-step-check" data-tvh-step="' + _esc(rec.id || '') + '"' +
            ' data-tvh-step-i="' + i + '"' + (yes[i] ? ' checked' : '') +
            ' aria-label="' + _esc(_t('travelHelper.card.stepDone', 'Mark step {n} done').replace('{n}', String(i + 1))) + '">' +
          '<span class="tvh-step-num" aria-hidden="true">' + (i + 1) + '</span>' +
          '<span class="tvh-step-text">' + _esc(_str(steps[i])) + '</span>' +
        '</label>' +
      '</li>';
    }
    return html;
  }

  /** The record a card control refers to: the id the control carries, resolved
   *  against the list the last render drew (so a card can act on itself without
   *  a second catalogue read). */
  function _cardById(id) {
    if (!id) return null;
    for (var i = 0; i < _allItems.length; i++) {
      if (_allItems[i] && _allItems[i].id === id) return _allItems[i];
    }
    var last = _lastData || {};
    var lists = [last.tips || [], last.emergency || []];
    for (var l = 0; l < lists.length; l++) {
      for (var k = 0; k < lists[l].length; k++) {
        if (lists[l][k] && lists[l][k].id === id) return lists[l][k];
      }
    }
    return null;
  }

  /** The query one off-device search sends. SHORT on purpose: the card's title,
   *  in the reader's locale, plus (for YouTube) the how-to intent.
   *
   *  It deliberately does NOT include the summary or the steps. Those made the
   *  query the whole card, and a 300-character "query" returns nothing — the
   *  title is the phrase a person would actually type. Capped at 80 characters
   *  so a long catalogue title cannot turn into a paragraph either. */
  function _cardSearchQuery(rec, channel) {
    var q = _str(rec && rec.title);
    if (!q) q = _str(rec && rec.summary);
    if (channel === 'youtube') {
      q = _t('travelHelper.card.youtubeQuery', '{q} how to').replace('{q}', q);
    }
    q = String(q || '').replace(/\s+/g, ' ').trim();
    return q.length > 80 ? q.slice(0, 80).trim() : q;
  }

  /** What "Copy the steps" copies: the card's text, steps included.
   *  Built from the LOCALE-RESOLVED text (`_str`), so a Spanish reader copies
   *  Spanish. */
  function _cardPlainText(rec) {
    var out = [_str(rec && rec.title), _str(rec && rec.summary)];
    var steps = (rec && rec.steps) || [];
    for (var i = 0; i < steps.length; i++) out.push(String(i + 1) + '. ' + _str(steps[i]));
    return out.filter(function (s) { return !!s; }).join('\n');
  }

  /** The card's "…" actions: search the issue elsewhere, copy the steps, print
   *  it. Every card carries them — a tip is as printable as an emergency card
   *  (user request 2026-10-17) — and the two searches are PLAIN LINKS, so they
   *  keep the browser's own middle-click/new-tab behaviour and need no JS.
   *
   *  The query is `encodeURIComponent`d from the card's own localized text and
   *  the href is escaped at the boundary (AGENTS.md §3.6), with
   *  `rel="noopener noreferrer"`: these are the only outbound links the panel
   *  draws, and they go to a known https origin with a query — never to a value
   *  the record controls. */
  function _cardToolsHtml(rec) {
    var title = _str(rec && rec.title);
    // A SEARCH QUERY, not the card: sending the title plus every step produced
    // a 300-character query that matches nothing (user report 2026-10-17).
    // Google gets the title (what the reader would have typed); YouTube gets
    // the title plus a how-to intent, because a bare "Tent Leakage" there is a
    // product listing, not a video.
    var googleQ = encodeURIComponent(_cardSearchQuery(rec, 'google'));
    var youtubeQ = encodeURIComponent(_cardSearchQuery(rec, 'youtube'));
    var google = 'https://www.google.com/search?q=' + googleQ;
    var youtube = 'https://www.youtube.com/results?search_query=' + youtubeQ;
    var id = _esc((rec && rec.id) || '');
    return '<div class="tvh-actions">' +
      '<button type="button" class="tvh-actions-btn" data-tvh-actions-menu aria-haspopup="true" aria-expanded="false"' +
        ' aria-label="' + _esc(_t('travelHelper.card.moreActions', 'More actions for {title}').replace('{title}', title)) + '">' +
        '<span aria-hidden="true">⋯</span>' +
      '</button>' +
      '<div class="tvh-actions-menu" role="menu" hidden>' +
        '<a class="tvh-actions-item" role="menuitem" href="' + _esc(google) + '"' +
          ' target="_blank" rel="noopener noreferrer">' +
          _tvhIco('tvh-actions-ico', 'svgSearch', '🔎') + ' ' + _esc(_t('travelHelper.card.searchGoogle', 'Search on Google')) +
        '</a>' +
        '<a class="tvh-actions-item" role="menuitem" href="' + _esc(youtube) + '"' +
          ' target="_blank" rel="noopener noreferrer">' +
          _tvhIco('tvh-actions-ico', 'svgPlay', '▶️') + ' ' + _esc(_t('travelHelper.card.searchYouTube', 'Watch on YouTube')) +
        '</a>' +
        '<button type="button" class="tvh-actions-item" role="menuitem" data-tvh-copy="' + id + '">' +
          _tvhIco('tvh-actions-ico', 'svgCopy', '📋') + ' ' + _esc(_t('travelHelper.card.copy', 'Copy the steps')) +
        '</button>' +
        '<button type="button" class="tvh-actions-item" role="menuitem" data-tvh-pdf="' + id + '">' +
          _tvhIco('tvh-actions-ico', 'svgPrint', '🖨️') + ' ' + _esc(_t('travelHelper.card.pdf', 'Export to PDF')) +
        '</button>' +
      '</div>' +
    '</div>';
  }

  /** The kit card's facts as ONE compact line — the plan's packed weight and
   *  its line count ("236 g · 12 lines"), which is what the hero button and
   *  the card's own summary name. Singular/plural through the dictionary's
   *  `…One` convention, so neither locale prints "1 lines". */
  function _kitFacts(kit) {
    if (!kit) return '';
    var grams = Number(kit.totalGrams) || 0;
    var n = (kit.items && kit.items.length) || 0;
    var key = n === 1 ? 'travelHelper.panel.firstAidFactsOne' : 'travelHelper.panel.firstAidFacts';
    var fallback = n === 1 ? '{g} g · {n} line' : '{g} g · {n} lines';
    return _t(key, fallback).replace('{g}', String(grams)).replace('{n}', String(n));
  }

  /** The kit's closet target, read from the bridge's own publication (forwarded
   *  from FirstAidKit.mjs) so this panel never hardcodes the kit's closet home.
   *  The BARE sub is sent ('First Aid'): the Add Gear dialog re-parents it onto
   *  the category pill id itself.
   *
   *  The NAME is the kit's English title on purpose: it becomes a gear item,
   *  and an item's name is data — the kit's own line names are English too
   *  ('Emergency Blanket', 'Vet Wrap'). Every LABEL around it is translated. */
  function _kitTarget(rec) {
    var FAK = (typeof window !== 'undefined' && window.TravelHelperFirstAidKit) || {};
    var name = (rec && rec.title && rec.title.en) ? rec.title.en : (_str(rec && rec.title) || 'First Aid Kit');
    var cat = FAK.KIT_FIRST_AID_CATEGORY || 'Essentials';
    var sub = String(FAK.KIT_FIRST_AID_SUBCATEGORY || 'Essentials>First Aid');
    if (sub.indexOf('>') >= 0) sub = sub.split('>').pop();
    return { name: name, category: cat, subcategory: sub };
  }

  /** The kit's "what to bring" as PLAIN TEXT, for the gear item's notes.
   *
   *  Filing the kit used to carry only name + category + layer, so the closet
   *  item opened with an empty Notes field and the plan — the whole point of the
   *  kit — was lost the moment the reader stopped looking at the modal (user
   *  report 2026-10-17). The rows are the SAME `lines` the modal lists, so the
   *  note and the card cannot disagree, and the formatting is plain text because
   *  it lands in the dialog's `<textarea>` (no markup, escaped there).
   *
   *  Item names stay the kit's English data, like the item's name; only the
   *  heading is a translated label — it is the reader's own note. */
  function _kitNotesText(rec) {
    var lines = (rec && rec.lines) || [];
    if (!lines.length) return '';
    var out = [_t('travelHelper.panel.firstAidItemsLabel', 'What to bring')];
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i] || {};
      var name = String(ln.name == null ? '' : ln.name).trim();
      if (!name) continue;
      var qty = Number(ln.quantity);
      // `×2` is language-neutral and reads right in both locales; a quantity of
      // 1 adds nothing, so it is not printed.
      out.push('\u2022 ' + name + (qty > 1 ? ' \u00d7' + qty : ''));
    }
    return out.length > 1 ? out.join('\n') : '';
  }

  /** The kit's `data-gp-*` action attributes — ONE builder, because the action
   *  is rendered in three places (the card in each density, the hero banner) and
   *  a second hand-written copy could drift from the attributes the delegated
   *  handler reads. */
  function _kitActionAttrs(rec) {
    var t = _kitTarget(rec);
    return ' data-gp-action="open-gear-closet"' +
      ' data-gp-add-closet-name="' + _esc(t.name) + '"' +
      ' data-gp-add-closet-cat="' + _esc(t.category) + '"' +
      ' data-gp-add-closet-sub="' + _esc(t.subcategory) + '"';
  }

  /** The kit's CONTENTS — what the user has to bring, one line each, with the
   *  kit's own note on why that line is in the plan.
   *
   *  This is the point of the modal (user request: "the first aid kit is
   *  providing details of the kit itself. what shall the user bring as first aid
   *  kit"): a summary that says "236 g, 12 lines" tells nobody what to pack. The
   *  lines come from the bridge's own `lines` array — one row per plan line with
   *  its quantity and the packed grams that line contributes — so the arithmetic
   *  and the kit's vocabulary stay in one place.
   *
   *  ONE builder for both hosts (the modal, and any card that still carries a
   *  plan), so the two can never list different rows for the same kit.
   *  `whyText` is the kit module's own sentence about the line — data, like the
   *  item name, not copy this panel translated. */
  function _kitItemsHtml(rec) {
    var lines = rec.lines || [];
    if (!lines.length) return '';
    var label = _t('travelHelper.panel.firstAidItemsLabel', 'What to bring');
    var html = '<div class="tvh-kit-items-head">' +
      '<span class="tvh-kit-items-label">' + _esc(label) + '</span>' +
      '<span class="tvh-kit-items-meta">' + _esc(_kitFacts(rec.kit)) + '</span>' +
    '</div>' +
    '<ul class="tvh-kit-items">';
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i] || {};
      // qty + grams: a count is `×2` (language-neutral) and grams are a unit
      // symbol, so neither needs a translated string to read right in both
      // locales.
      html += '<li class="tvh-kit-item">' +
        '<span class="tvh-kit-item-name">' + _esc(ln.name) +
          (ln.whyText ? '<span class="tvh-kit-item-why">' + _esc(ln.whyText) + '</span>' : '') +
        '</span>' +
        '<span class="tvh-kit-item-g">' + _esc(String(ln.grams) + ' g') + '</span>' +
        '<span class="tvh-kit-item-qty">' + _esc('\u00d7' + String(ln.quantity)) + '</span>' +
      '</li>';
    }
    return html + '</ul>';
  }

  /** "Add to Closet" on the First Aid Kit card.
   *
   *  The bridge composes the PLAN; filing it in the closet is this button's
   *  job, and it opens the canonical Add Gear dialog PRE-FILLED (the same
   *  `data-gp-action="open-gear-closet"` seam GearPack's "+ Add to Closet"
   *  uses; the delegated handler at the bottom of this file does the opening),
   *  so the user only fills the weight and saves. */
  function _kitActionHtml(rec) {
    var label = _t('travelHelper.panel.firstAidAddToCloset', 'Add to Closet');
    return '<div class="tvh-kit-actions">' +
      '<button type="button" class="tvh-kit-add"' + _kitActionAttrs(rec) + '>' +
      _esc(label) + '</button>' +
    '</div>';
  }

  /** The kit modal's body: the totals, the CONTENTS line by line (each with the
   *  kit's own note on why it is in the plan), the plan's read-first notes, and
   *  the one action that files it.
   *
   *  Everything here is read through the bridge's card (`lines`, `steps`, `kit`)
   *  — the panel renders the plan and never restates it, so the modal cannot
   *  drift from what `FirstAidKit.mjs` composes. */
  function _kitModalHtml(rec) {
    var html = '<div class="tvh-kit-modal">';
    html += _kitItemsHtml(rec);
    var steps = (rec && rec.steps) || [];
    if (steps.length) {
      html += '<ol class="tvh-kit-modal-notes">';
      for (var i = 0; i < steps.length; i++) html += '<li>' + _esc(_str(steps[i])) + '</li>';
      html += '</ol>';
    }
    html += _kitActionHtml(rec);
    html += '</div>';
    return html;
  }

  /** Open the kit's modal through the app's shared-modal seam — the same one the
   *  Add Gear dialog mounts on, so the kit keeps the shell's focus trap, ✕, ESC
   *  and backdrop dismissal instead of this panel re-implementing a dialog.
   *
   *  Without the seam the click says so rather than silently doing nothing (the
   *  SOS button's honest-unavailable pattern): a modal that opens nowhere looks
   *  exactly like a broken feature. */
  function _openKitModal(rec) {
    try {
      if (typeof window.globalShowSharedModal !== 'function') {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t('travelHelper.panel.firstAidModalUnavailable', 'The kit dialog is unavailable in this view'), 'error');
        }
        return false;
      }
      window.globalShowSharedModal({
        id: KIT_MODAL_ID,
        icon: _emojiGlyph(rec && rec.emoji),
        title: _t('travelHelper.panel.firstAidModalTitle', 'Your First Aid Kit'),
        bodyHtml: _kitModalHtml(rec)
      });
      return true;
    } catch (_) { return false; }
  }

  var KIT_MODAL_ID = 'travel-helper-first-aid-kit';

  /** The same action at HERO scale, beside the pinned SOS button (user request:
   *  "first aid kit should be part of banner hero"). The hero is the one row
   *  that is on screen in every filter state, so the kit is reachable without
   *  scrolling — while the card in the list keeps the button too (the two are
   *  one action, not two).
   *
   *  Labelled with the kit's glyph, the action's name, and the plan's own facts,
   *  because a hero button that says only "Add to Closet" gives no hint of WHAT
   *  it would add. The visible text is kept inside the accessible name (WCAG
   *  2.5.3 label-in-name), which adds the closet destination the visible line
   *  cannot fit. */
  function _kitHeroActionHtml(kitCard) {
    var name = _t('travelHelper.panel.firstAidEntry', 'Your First Aid Kit');
    var facts = _kitFacts(kitCard.kit);
    // ONE kit control, and it lives in the hero (user request 2026-10-16). The
    // advice list carries nothing for the kit: a packing plan is not advice, and
    // the row it used to hold was the one thing in that list a reader could not
    // act on. This button opens the modal, which lists what to bring and carries
    // the Add to Closet action — so the hero is both the entry point and the
    // place the action is filed from, with no second control to learn.
    var open = _t('travelHelper.panel.firstAidOpen', 'What to bring, and how to add it to your closet');
    return '<button type="button" class="tvh-hero-kit" data-tvh-kit-open' +
      ' title="' + _esc(open) + '">' +
      _tvhIco('tvh-hero-kit-ico', 'svgBandage', _emojiGlyph(kitCard.emoji)) +
      '<span class="tvh-hero-kit-txt">' +
        '<span class="tvh-hero-kit-label">' + _esc(name) + '</span>' +
        '<span class="tvh-hero-kit-meta">' + _esc(facts) + '</span>' +
      '</span>' +
    '</button>';
  }

  /** ONE label for every SOS button (the condensed bar's and the hero's), so
   *  the two can never introduce the same action under two names. */
  function _sosLabel() {
    return _t('travelHelper.panel.sos_button', 'Emergency SOS');
  }

  /** ONE SOS button builder, so the bar and the hero cannot drift apart — they
   *  already share `data-tvh-sos`; now they share the mark too. */
  function _sosButtonHtml(modifier) {
    return '<button type="button" class="tvh-sos-btn' + (modifier ? ' ' + modifier : '') + '" data-tvh-sos>' +
      _tvhIco('tvh-sos-ico', 'svgAlert', '🚨') + ' ' + _esc(_sosLabel()) +
    '</button>';
  }

  function _renderSosBar() {
    return '<div class="tvh-sos">' + _sosButtonHtml('') + '</div>';
  }

  // The SOS chain the inline handler used to carry, including the honest
  // "unavailable" toast, which was hardcoded English inside the handler and is
  // a dictionary entry now.
  //
  // The chain is runEmergencySosAction → atOpenEmergencySetup → the toast, and
  // both real seams are published at LOAD by
  // src/views/widgets/ActiveTripFullWidget.mjs (they used to be assigned inside
  // mountActiveTripFull, so this button was dead until the user had opened the
  // Active Trip panel — user report: "emergency SOS button is not working").
  //
  // The fallback names `globalShowToast`: the app's toast seam (MapPanel's
  // `_toast` is the same call). It used to name `window.toast`, which NOTHING
  // in this codebase defines — so when both seams were missing the button did
  // nothing at all, silently, which is the shape the bug report had.
  function _runSos() {
    try {
      if (typeof window.runEmergencySosAction === 'function') { window.runEmergencySosAction(); return; }
      if (typeof window.atOpenEmergencySetup === 'function') { window.atOpenEmergencySetup(); return; }
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('travelHelper.panel.sosUnavailable', 'SOS unavailable in this view'), 'error');
      }
    } catch (_) { /* the SOS path is best-effort — never throw at the click site */ }
  }

  // ── Main render ─────────────────────────────────────────────────────────

  var _activeCategory = 'all';
  // The crossing ISSUE chip (spec §15.2) and the urgency toggle: two more
  // filters on the SAME list, composed WITH the category and the search rather
  // than replacing them. Default '' / false means "no narrowing", so the panel
  // never opens on a filter the user did not choose.
  var _activeIssue = '';
  var _urgentOnly = false;
  // The activity pill (the app's own four: hiking / walk / running / cycling).
  // '' means "no narrowing", like `_activeIssue` — the panel never opens on a
  // filter the reader did not choose, and pressing the pressed pill releases it
  // rather than needing an "all" chip in every row.
  var _activeActivity = '';
  // The fifth filter: All advice vs For this trip. It DEFAULTS to the trip
  // scope, because that is what this panel has always shown — the pill used to
  // open on "All advice" over the trip's own records, which made the most
  // prominent control in the sheet a lie (audit 2026-10-17). "All advice" now
  // really means the whole catalogue; the state stays across re-renders so a
  // refresh does not lose the reader's choice.
  var _tripScope = true;
  var _tripContextCache = null;
  // Which vocabulary the ONE chip row is showing: 'category' (the partition) or
  // 'issue' (the crossing tags). Default 'category' because it is the
  // complete one — every record has a category, so nothing is unreachable from
  // it. Switching releases the other vocabulary's selection; see
  // _renderActiveChips for why that is the rule and not a convenience.
  // The TRIAGE assistant (spec §15.4). `null` = the panel is showing its list;
  // an object = it is asking questions. The ids are the CATALOGUE's (`HELPER_TRIAGE`
  // + `triageMatch`), never a copy of the tree: the panel renders questions and
  // asks the catalogue which records answer them, so the tree cannot drift from
  // the advice it points at.
  var _triage = null;
  // The raw text the user typed (the value attribute is repainted from this on
  // every render) plus its normalised form, which is what the cards compare
  // against. Kept as state, not read back from the DOM: mount()/refresh()
  // replace the body wholesale, and the field has to come back filled.
  var _searchRaw = '';
  var _allItems = [];
  // Which STEPS the reader has ticked off, keyed by record id → boolean[].
  // Module state on purpose: it survives a filter repaint, a scope switch and a
  // re-mount of the same card, and it is deliberately NOT persisted — ticking a
  // step is about the read in front of you, and a `td_*` key would need an
  // owner, a shape and a migration plan to claim anything stronger.
  var _stepDone = {};

  // Full-density advice cards: collapsed by default, with persisted per-card
  // expansion so a reader can reopen details they care about. Stored as a map
  // of record id -> true for expanded cards only.
  var TVH_CARD_EXPANDED_KEY = 'td_tvh_cards_expanded';
  var _tvhCardExpanded = null;

  function _loadTvhCardExpanded() {
    if (_tvhCardExpanded) return _tvhCardExpanded;
    _tvhCardExpanded = {};
    try {
      var raw = null;
      if (typeof window !== 'undefined' && window.TripDialedStorage && typeof window.TripDialedStorage.get === 'function') {
        raw = window.TripDialedStorage.get(TVH_CARD_EXPANDED_KEY, null);
      } else if (typeof localStorage !== 'undefined') {
        raw = localStorage.getItem(TVH_CARD_EXPANDED_KEY);
      }
      if (typeof raw === 'string') raw = JSON.parse(raw);
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) _tvhCardExpanded = raw;
    } catch (_) { _tvhCardExpanded = {}; }
    return _tvhCardExpanded;
  }

  function _isTvhCardExpanded(id) {
    if (!id) return false;
    return _loadTvhCardExpanded()[String(id)] === true;
  }

  function _setTvhCardExpanded(id, expanded) {
    if (!id) return;
    var map = _loadTvhCardExpanded();
    var key = String(id);
    if (expanded) map[key] = true;
    else delete map[key];
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage && typeof window.TripDialedStorage.set === 'function') {
        window.TripDialedStorage.set(TVH_CARD_EXPANDED_KEY, map);
      } else if (typeof localStorage !== 'undefined') {
        localStorage.setItem(TVH_CARD_EXPANDED_KEY, JSON.stringify(map));
      }
    } catch (_) { /* best-effort */ }
  }
  // The records the LAST render drew ({ ctx, tips, emergency, available }).
  // Module state rather than a DOM read: the digest's repaint needs the
  // records, not the markup, and re-reading the catalogue at filter time could
  // hand back a different list than the one on screen.
  var _lastData = null;

  function _searchNorm() { return String(_searchRaw || '').trim().toLowerCase(); }

  /** Does this card survive the text filter? Same rule as the category filter:
   *  the search filters the WHOLE list, emergency cards included, so what the
   *  field says is what the user sees. */
  function _matchesQuery(rec) {
    var q = _searchNorm();
    if (!q) return true;
    return _searchHaystack(rec).indexOf(q) >= 0;
  }

  /** `{ ctx, tips, emergency, available }`.
   *
   *  `available` is the difference between "this trip needs nothing" and "the *     catalogue has not loaded" — an EMPTY list means both, and a host that
   *  only sees the lists has to pick one story and be wrong half the time. The
   *  card says "No advice for this trip yet" over a catalogue that never
   *  arrived, which is a claim about the trip made from missing data. So the
   *  seam states availability and the host decides which copy fits. */
  function _getContextAndItems(includeAll) {
    var cat = (typeof window !== 'undefined' && window.TravelHelperCatalog) ? window.TravelHelperCatalog : null;
    if (!cat) return { ctx: {}, tips: [], emergency: [], available: false };

    var ctx = cat.resolveHelperContext ? cat.resolveHelperContext() : {};
    // The SCOPE decides the source list, not a filter over it: "All advice" has
    // to reach the records the trip's conditions excluded, and those are not in
    // the trip's set to begin with (audit 2026-10-17 — the pill was decorative
    // because both sides read the same picker). A catalogue without the
    // all-records picker keeps the old single-list behaviour.
    var result;
    if (includeAll && typeof cat.pickAllHelperAdvice === 'function') {
      result = cat.pickAllHelperAdvice();
    } else {
      result = cat.pickHelperAdviceForTrip ? cat.pickHelperAdviceForTrip({}, ctx) : { tips: [], emergency: [] };
    }

    // First Aid Kit, via the bridge (`travel-helper-first-aid-bridge.mjs`).
    // The kit is COMPOSED per trip — duration, conditions, companions — by
    // FirstAidKit, so it cannot come from the catalogue.
    var firstAidKit = null;
    var _FAK = (typeof window !== 'undefined' && window.TravelHelperFirstAidKit);
    if (_FAK && typeof _FAK.readFirstAidKit === 'function') {
      firstAidKit = _FAK.readFirstAidKit(ctx);
    }

    var tips = result.tips || [];
    // The catalogue also lists a `first-aid-kit-plan` entry: a placeholder with
    // a static one-line summary and no steps, written as the seam for this
    // feature. With the real kit in hand the placeholder is dropped, so the
    // list never shows the same kit twice; without the module it is the only
    // trace the kit leaves, which is what keeps this a soft dependency.
    if (firstAidKit && firstAidKit.cards && firstAidKit.cards.length) {
      var kitIds = [];
      for (var k = 0; k < firstAidKit.cards.length; k++) kitIds.push(firstAidKit.cards[k].id);
      tips = tips.filter(function (t) { return kitIds.indexOf(t && t.id) < 0; });
    }

    return {
      ctx: ctx,
      tips: tips,
      emergency: result.emergency || [],
      available: true,
      firstAidKit: firstAidKit || null
    };
  }

  /** The records the SHEET shows: the trip's own list, or the whole catalogue
   *  while the scope pill is on "All advice". The widget seams keep calling
   *  `_getContextAndItems()` with no argument on purpose — a dashboard card
   *  showing "this trip's advice" must not inherit a scope chosen inside the
   *  sheet. */
  function _panelData() {
    return _getContextAndItems(!_tripScope);
  }

  /** The categories THIS render can offer a pill for.
   *
   *  Only the ADVICE lists: a card whose category has no pill is a card the user
   *  cannot filter TO (and, once another pill selected it, cannot clear back to —
   *  see `_normalizedCat`), so every rendered advice record is asked.
   *
   *  The First Aid Kit is NOT asked, because it is no longer a card: it is a modal
   *  entry that filters nothing, so a `first-aid` pill would select a category
   *  with nothing in it and leave the reader looking at an empty list. When the
   *  kit MODULE is absent the catalogue's own `first-aid-kit-plan` placeholder
   *  still renders as an ordinary tip record, and that record's category feeds the
   *  pill exactly as before — the soft dependency is unchanged. */
  function _categoriesIn(data) {
    var allCats = [];
    var lists = [data.tips];
    for (var l = 0; l < lists.length; l++) {
      var recs = lists[l] || [];
      for (var i = 0; i < recs.length; i++) {
        if (recs[i].category && allCats.indexOf(recs[i].category) < 0) allCats.push(recs[i].category);
      }
    }
    return allCats;
  }

  /** How many EMERGENCY cards the digest lists. Two: the digest is the glance,
   *  the full sheet is the read. (The retired dashboard card used to cap the same
   *  way, at 2 + 3, for the same reason.) It is the digest's ONLY section — the
   *  tips live in the full sheet. */
  var DIGEST_EMERGENCY_CAP = 2;

  /** How many emergency cards the FULL sheet shows before "Show all": five.
   *  The sheet used to render all of them, which put ~1,800 px of safety cards
   *  above the first tip and pushed the tip half of the panel below the fold
   *  (audit 2026-10-17). Five keeps the worst-first ordering readable and leaves
   *  the tips one scroll away; "Show all" is still one press for a reader who
   *  wants the whole block, and any filter reveals every matching card at once
   *  (a narrowed list is already short). */
  var FULL_EMERGENCY_CAP = 5;
  // Whether the reader pressed "Show all" on this mount. Reset with the panel,
  // like `_tripScope`: a fresh open is a fresh glance.
  var _emergencyExpanded = false;
  // Whether the second-tier filter rows (issue / activity+urgency) are open on
  // a NARROW sheet, where they live behind one `Filters` control. Desktop always
  // shows them; the state is remembered so a filter press does not collapse the
  // row the reader is using.
  var _filtersExpanded = false;

  /** One section's cards at the requested density, plus what the filter did to
   *  them: `kept` is every card the filter keeps (whether or not the digest has
   *  room to draw it) and `shown` is how many rows came out.
   *
   *  The two densities MUST NOT diverge on what they render:
   *    - FULL renders every card and lets the two hidden classes carry the
   *      filter's verdict. That is the whole point of its in-place repaint —
   *      the nodes are all there, so nothing has to be rebuilt.
   *    - The DIGEST renders only the rows it lists (capped, filter already
   *      applied), because a card it left out has no node to un-hide. */
  /** ONE rule for "does this record survive the filters", shared by the full
   *  sheet's sections and the digest's, so the two densities can never disagree.
   *
   *  It used to read the category and the search box only. The full sheet hid
   *  the rest by CLASS on cards it already had (`_refreshView`), which is why
   *  the defect was invisible there — but the digest CAPS its rows and rebuilds
   *  them from this function, so a pressed issue chip or urgency toggle simply
   *  did nothing in the condensed view: a filter that looked live and was not. */
  function _recordKeeps(rec, group, cat) {
    if (_cardHidden(cat, rec.category || group)) return false;
    if (!_matchesQuery(rec)) return false;
    if (_activeIssue && !_recordMatchesIssueId(rec, _activeIssue)) return false;
    if (_urgentOnly && !_recordIsUrgent(rec)) return false;
    if (_activeActivity && !_recordMatchesActivityId(rec, _activeActivity)) return false;
    return true;
  }

  function _sectionCards(recs, group, cat, compact, digestCap) {
    var html = '';
    var kept = 0;
    var shown = 0;
    var cap = compact ? (digestCap || 0) : 0;
    for (var i = 0; i < recs.length; i++) {
      var rec = recs[i];
      var keep = _recordKeeps(rec, group, cat);
      if (keep) kept++;
      if (!compact) {
        html += _renderAdviceCard(rec, group, cat, false);
        continue;
      }
      if (!keep || (cap && shown >= cap)) continue;
      shown++;
      html += _renderAdviceCard(rec, group, cat, true);
    }
    return { html: html, kept: kept, shown: shown };
  }

  /** The emergency block + the "nothing matches" note + the trip's tips under
   *  their own section header, at the requested density.
   *
   *  `compact` is the condensed digest, and it lists the EMERGENCY cards only:
   *  capped rows, no steps, and no tip list at all (user request: "hide … Tips
   *  … from the condensed version"). The tips' header, their cards and the
   *  "+N more in the full view" line that counted them all belonged to a digest
   *  that was trying to be the whole sheet; the glance is the two safety cards,
   *  and the full sheet is the read.
   *  Shared by both views so they can never disagree about what the filter is
   *  showing; each view gets its own copy of the markup because it owns its own
   *  visibility (the shell hides one view entirely). */
  function _renderSections(data, cat, compact) {
    var tips = data.tips;
    var emergency = data.emergency;

    var em = _sectionCards(emergency, 'emergency', cat, compact, DIGEST_EMERGENCY_CAP);
    // Not rendered at all in the digest — not rendered-then-hidden. A digest row
    // that is in the DOM is a row the filter can "reveal", and the count below
    // would make the empty note lie on a digest with no emergency card to draw.
    var tp = compact ? { html: '', kept: 0, shown: 0 } : _sectionCards(tips, 'tips', cat, false, 0);
    // The First Aid Kit is not in this list at all (spec §5.5, user request
    // 2026-10-16): it is a packing plan, not a piece of advice, and the row that
    // used to sit here was the one control in the list a reader could not act on.
    // The HERO owns it — one button that opens the modal, which lists the contents
    // and carries Add to Closet. Nothing below counts it, because it is not here.
    // The note answers "did the filter leave anything?", so it counts EVERY card
    // the filter kept — all groups, since a category can match an emergency
    // card (a 'cold' selection keeps the hypothermia card) and the note must not
    // claim the screen is empty while that card is on it. It counts `kept`, not
    // `shown`: the digest's cap is not a filter verdict.
    var visibleCards = em.kept + tp.kept;

    var html = '';
    // A labelled section with no rows under it reads as advice that failed to
    // render, so in the digest the header tracks what the filter KEPT. The full
    // sheet keeps the older rule (the header tracks the data) — its cards are
    // all present, merely hidden.
    if (emergency.length > 0 && (!compact || em.kept > 0)) {
      html += '<div class="tvh-section-title">' +
        _tvhIco('tvh-section-ico', 'svgAlert', '🚨') + ' ' +
        _esc(_t('travelHelper.panel.emergency', 'Emergency')) + '</div>';
      // The cap is a CLASS on the block, not a shorter list: the cards are all
      // rendered, so a filter can reveal them by toggling its own hidden class
      // and cannot be defeated by a card that was never output.
      var capped = !compact && emergency.length > FULL_EMERGENCY_CAP && !_emergencyExpanded;
      html += '<div class="tvh-emergency-block' + (capped ? ' tvh-emergency-block--capped' : '') + '"' +
        ' data-tvh-emergency-block>' + em.html + '</div>';
      if (!compact && emergency.length > FULL_EMERGENCY_CAP && !_emergencyExpanded) {
        var showAllLabel = _t('travelHelper.panel.showAllEmergency', 'Show all {n} emergency')
          .replace('{n}', String(emergency.length));
        html += '<button type="button" class="tvh-show-all" data-tvh-show-all-emergency>' +
          _esc(showAllLabel) + '</button>';
      }
    }
    // The "nothing matches" note stays in the DOM with its `hidden` state set
    // from the render, so the filter flips an attribute instead of re-rendering.
    html += '<div class="tvh-empty"' + (visibleCards > 0 ? ' hidden' : '') + '>' +
      _esc(_t('travelHelper.panel.noMatchingAdvice', 'No advice matches this filter for your trip.')) + '</div>';

    // The tips get the section header the emergency block always had: the list
    // used to run straight on from the emergency cards with nothing naming it
    // (user report: "I don't see the tips"). Full sheet only — the digest draws
    // no tip rows, so a header over them there would label nothing.
    if (!compact && tips.length > 0) {
      html += '<div class="tvh-section-title tvh-section-title--tips">' +
        _tvhIco('tvh-section-ico', 'svgSparkle', '💡') + ' ' +
        _esc(_t('travelHelper.panel.tipsSection', 'Tips')) + '</div>';
      html += tp.html;
    }

    // …and no "+N more in the full view": the digest no longer lists a section
    // whose remainder needs counting, and the line was one more piece of chrome
    // over two rows (user request: hide it). The full sheet's own "Show all"
    // button is where a capped block says so.
    return html;
  }

  // ── View 1: the condensed digest ────────────────────────────────────────

  /** The panel's footer disclaimer (user request 2026-10-17: "add a disclaimer
   *  in the footer. we take no responsibility").
   *
   *  This panel hands out safety advice, so the boundary has to be stated in the
   *  surface that gives it — not only in Terms somewhere else. It is a VISIBLE
   *  line rather than a collapsed disclosure: a disclaimer the reader has to
   *  open is not a disclaimer, and this costs two muted lines.
   *
   *  ONE builder, because the advice is read in three surfaces (the condensed
   *  digest, the full sheet, the full-widget list) and a second hand-written
   *  copy is exactly how one of them would ship without it. Translated like any
   *  other panel copy (`travelHelper.panel.disclaimer`), and `role="note"` so a
   *  screen reader announces it as an aside rather than as body copy. */
  function _renderFooter() {
    return '<div class="tvh-footer">' +
      '<p class="tvh-disclaimer" role="note">' +
        _tvhIco('tvh-disclaimer-ico', 'svgAlert', '\u26a0\ufe0f') +
        '<span class="tvh-disclaimer-text">' + _esc(_t('travelHelper.panel.disclaimer',
          'Advice here is general guidance, not professional or medical instruction. We take no responsibility for decisions made from it \u2014 use your own judgement and, in an emergency, contact local emergency services.')) + '</span>' +
      '</p>' +
    '</div>';
  }

  function _renderCondensed(data, cat) {
    var html = '<div class="sheet-condensed tvh-condensed tvh-view">';
    // One line of chrome, then the digest, then the actions. The three filter
    // rows moved to the full sheet with the 2026-10-17 condensed pass: in this
    // pane they were ~23 buttons above six rows, and the glance exists to answer
    // "what now?", not to browse vocabularies. A filter that IS pressed still
    // shows here (see _renderActiveFilters), so the reader can always see and
    // clear what narrowed the list — they just do not choose a new filter here.
    // The digest's own list container — header removed per user request. The filter repaints this ONE node (a
    // capped subset cannot be repainted by toggling classes), and the active
    // filter strip lives INSIDE it so a press rebuilds both together.
    html += '<div class="tvh-digest-list">' + _renderDigestBody(data, cat) + '</div>';
    html += _renderCondensedActions();
    // Under the actions it qualifies.
    html += _renderFooter();
    // …and the way into the full sheet is the very LAST thing in the pane (user
    // request: "move this to the bottom of the sheet-condensed"), under the
    // disclaimer — so the stack above stays the two safety actions.
    html += _renderCondensedOpenFull();
    html += '</div>';
    return html;
  }

  /** What the digest list contains: the active-filter strip (empty unless a
   *  filter is set) and the capped rows. ONE renderer shared by the initial
   *  render and the filter repaint, so the strip can never go stale. */
  function _renderDigestBody(data, cat) {
    return _renderActiveFilters() + _renderSections(data, cat, true);
  }

  /** The filters that are ON, each a button that clears itself through the
   *  panel's existing delegated hooks: category → All, issue/activity/urgency →
   *  their own toggle, search → the clear hook. Nothing pressed, nothing drawn. */
  function _renderActiveFilters() {
    var items = '';
    var clearTpl = _t('travelHelper.panel.clearFilter', 'Clear {name} filter');
    var clear = function (name) {
      return clearTpl.replace('{name}', String(name == null ? '' : name));
    };
    if (_searchRaw) {
      // Built before the attribute so the value reaches `_esc` as ONE call: the
      // attribute audit splits an expression on `+`, and an inline template would
      // read as an unescaped interpolation even though it is escaped.
      var queryLabel = '“' + _searchRaw + '”';
      var queryAria = clear(queryLabel);
      items += '<button type="button" class="tvh-active-filter" data-tvh-search-clear' +
        ' aria-label="' + _esc(queryAria) + '">' +
        _esc(queryLabel) + ' ' + _tvhIco('tvh-active-filter-x', 'svgX', '✕') +
      '</button>';
    }
    if (_activeCategory && _activeCategory !== 'all') {
      var catLabel = _t('travelHelper.category.' + _activeCategory, _activeCategory);
      items += '<button type="button" class="tvh-category active" data-category="all" aria-pressed="true"' +
        ' aria-label="' + _esc(clear(catLabel)) + '">' +
        _esc(catLabel) + ' ' + _tvhIco('tvh-active-filter-x', 'svgX', '✕') +
      '</button>';
    }
    if (_activeIssue) {
      var issueLabel = _t('travelHelper.issue.' + _activeIssue, _activeIssue);
      items += '<button type="button" class="tvh-issue active" data-tvh-issue="' + _esc(_activeIssue) + '"' +
        ' aria-pressed="true" aria-label="' + _esc(clear(issueLabel)) + '">' +
        _esc(issueLabel) + ' ' + _tvhIco('tvh-active-filter-x', 'svgX', '✕') +
      '</button>';
    }
    if (_activeActivity) {
      var actLabel = _t('travelHelper.activity.' + _activeActivity, _activeActivity);
      items += '<button type="button" class="tvh-activity active" data-tvh-activity="' + _esc(_activeActivity) + '"' +
        ' aria-pressed="true" aria-label="' + _esc(clear(actLabel)) + '">' +
        _esc(actLabel) + ' ' + _tvhIco('tvh-active-filter-x', 'svgX', '✕') +
      '</button>';
    }
    if (_urgentOnly) {
      var urgentLabel = _t('travelHelper.panel.urgentOnly', 'Urgent only');
      items += '<button type="button" class="tvh-urgent active" data-tvh-urgent-only="1" aria-pressed="true"' +
        ' aria-label="' + _esc(clear(urgentLabel)) + '">' +
        _tvhIco('tvh-urgent-emoji', 'svgAlert', '🚨') + ' ' + _esc(urgentLabel) + ' ' +
        _tvhIco('tvh-active-filter-x', 'svgX', '✕') +
      '</button>';
    }
    if (!items) return '';
    return '<div class="tvh-active-filters" role="group" aria-label="' +
      _esc(_t('travelHelper.panel.activeFilters', 'Filters applied')) + '">' + items + '</div>';
  }

  /** The digest's action stack, in priority order: the triage assistant, then
   *  the SOS action. Triage leads because a reader who opens this pane with a
   *  problem cannot name the category, which is exactly the case the assistant
   *  exists for; SOS keeps the prominence it has always had. The quiet way into
   *  the full sheet is NOT in this stack — it renders last of all, under the
   *  footer (`_renderCondensedOpenFull`). */
  function _renderCondensedActions() {
    var html = '<div class="tvh-condensed-actions">';
    if (_triageApi()) html += _triageActionHtml('condensed');
    html += _renderSosBar();
    return html + '</div>';
  }

  /** The quiet way into the full sheet, at the BOTTOM of the condensed pane
   *  (user request). Its own builder so the renderer can append it after the
   *  footer: it was a full-width button competing with the safety actions
   *  (2026-10-17), and it now closes the glance instead of interrupting it. */
  function _renderCondensedOpenFull() {
    return '<button type="button" class="panel-open-full-btn" data-tvh-open-full>' +
      '<span class="panel-condensed-open-full-ico" aria-hidden="true">⛶</span> ' +
      _esc(_t('travelHelper.panel.openFull', 'Open Full Travel Helper')) + '</button>';
  }

  // ── View 2: the expanded sheet ──────────────────────────────────────────

  /** The plugin's brand SVG, via the canonical shell seam when the catalogue
   *  has published it (window.__renderPanelIcon), with the same asset as the
   *  direct fallback — the panel can mount before/without that catalogue. */
  function _heroIcon() {
    // The plugin's OWN mark: 🆘, the same glyph its rail tab, its Extensions
    // card and the sheet head wear (user report 2026-10-17: the hero drew the
    // Travel TIPS artwork instead — a lightbulb for a safety surface, and a
    // second mark for a feature that already had one). No SVG is registered for
    // this plugin any more, so the canonical seam returns this fallback.
    var fallback = _tvhIco('tvh-hero-ico-glyph', 'svgAlert', '\uD83C\uDD98');
    try {
      if (typeof window !== 'undefined' && typeof window.__renderPanelIcon === 'function') {
        var rendered = window.__renderPanelIcon('travelHelper', fallback);
        if (rendered) return rendered;
      }
    } catch (_) { /* best-effort — the glyph above is the same mark */ }
    return fallback;
  }

  function _renderHero(data) {
    var ctx = data.ctx || {};
    var tips = data.tips || [];
    var emergency = data.emergency || [];
    return '<div class="tvh-hero panel-hero-tinted panel-hero-tint--amber">' +
      '<div class="tvh-hero-ico" aria-hidden="true">' + _heroIcon() + '</div>' +
      '<div class="tvh-hero-body">' +
        '<div class="tvh-hero-title">' + _esc(_t('travelHelper.panel.title', 'Travel Helper')) + '</div>' +
        '<div class="tvh-hero-sub">' + _esc(_t('travelHelper.panel.subtitle', 'Advice shaped by your trip conditions')) + '</div>' +
        '<div class="tvh-hero-stats">' +
          '<span class="tvh-hero-stat">' + _tvhIco('tvh-stat-ico', 'svgSparkle', '💡') +
            ' <strong>' + tips.length + '</strong> ' +
            _esc(_t('travelHelper.panel.statTips', 'tips')) + '</span>' +
          '<span class="tvh-hero-sep" aria-hidden="true">•</span>' +
          '<span class="tvh-hero-stat">' + _tvhIco('tvh-stat-ico', 'svgAlert', '🚨') +
            ' <strong>' + emergency.length + '</strong> ' +
            _esc(_t('travelHelper.panel.statEmergency', 'emergency')) + '</span>' +
          '<span class="tvh-hero-sep" aria-hidden="true">•</span>' +
          '<span class="tvh-hero-stat">' + _tvhIco('tvh-stat-ico', 'svgCalendar', '📅') +
            ' ' + _esc(_contextStat(ctx)) + '</span>' +
        '</div>' +
      '</div>' +
      _renderHeroActions(data) +
    '</div>';
  }

  /** The hero's action row, on the banner's right: the trip's First Aid Kit
   *  (when the bridge composed one), the triage assistant's entry point, and
   *  then the PINNED SOS action.
   *
   *  The category pills can filter the emergency CARDS away, so the emergency
   *  ACTION cannot be one of them: the SOS button is in the hero, outside the
   *  filtered list, and stays on screen whatever the filter says. Same
   *  `data-tvh-sos` hook as the condensed bar's button — one delegated listener
   *  runs both. SOS stays LAST (rightmost) in the row, which is the position it
   *  already owned: the kit is the quieter, amber action beside it, and the
   *  triage button ("I have a problem") sits between the two.
   *
   *  The kit is not "on screen in the digest" only — this row exists in the full
   *  sheet, and the condensed digest carries the kit card with its own button
   *  (see _renderAdviceCard), so both panes can file the kit. */
  function _renderHeroActions(data) {
    var kitCards = (data.firstAidKit && data.firstAidKit.cards) || [];
    var html = '<div class="tvh-hero-actions">';
    // URGENCY LEADS, then the kit, then SOS last (user request 2026-10-16).
    // "I have a problem" is someone who needs help NOW; filing a kit is a
    // planning task for later. The order used to lead with the kit, because that
    // was the action this row was built for — which ranked a planning button
    // above the safety one, in the row the sheet pins above everything else.
    // SOS keeps the rightmost slot it has always owned.
    if (_triageApi()) html += _triageHeroActionHtml();
    if (kitCards.length) html += _kitHeroActionHtml(kitCards[0]);
    html += _sosButtonHtml('tvh-sos-btn--hero');
    return html + '</div>';
  }

  /* ── The vocabulary switch is RETIRED (user request 2026-10-17) ──────────────
   *
   *  One row with a Category / What-went-wrong switch was right while the issue
   *  chips were unreachable-by-construction and the category pills were the only
   *  way in. Two requests killed it:
   *
   *    1. "group by category — if that pill is selected". A switch cannot honour
   *       that: the category pill is only on screen in the OTHER vocabulary, so
   *       there is never a category pill and an issue chip at the same time, and
   *       one could never scope the other.
   *    2. The two filters are not rivals. Card visibility was ALREADY an AND of
   *       category, issue, search and urgency — four separate hidden-classes on
   *       the same card — so the switch was suppressing a combination the list
   *       could always do, and the digest could not do at all (see
   *       _sectionCards).
   *
   *  So the bar draws BOTH vocabularies now, and the issue row is scoped to the
   *  selected category. Nothing else about the filtering changed.
   */
  /** BOTH vocabularies, one under the other, in one wrapper: the category pills
   *  answer "what kind of advice", the chips answer "what went wrong" INSIDE
   *  whichever category is selected. Each keeps its own class names and hooks,
   *  so the delegated filter and `_refreshView` paint both selections exactly as
   *  they did when there were two separate rows — the wrapper exists so picking
   *  a category can rewrite ONE node instead of the whole view. */
  /** The filter bar's three rows, each with its visible caption. Shared by the
   *  initial render and the in-place chip rewrite so a category press cannot
   *  strip the captions. */
  function _renderFilterRows(data, cat) {
    // The CATEGORY row is the primary partition and stays on screen. The other
    // two are SECOND TIER: on a narrow sheet they live behind the `Filters`
    // disclosure (see _renderFilterBar), because four wrapped pill rows were
    // 455px on a 375px phone — two thirds of the viewport before one card.
    //
    // Urgency is NOT here: it sits with the advice scope, because both answer
    // "which list am I looking at" rather than "which cards inside it" (user
    // request 2026-10-17).
    return _filterRowHtml('travelHelper.panel.categoryRow', 'Category',
        _renderChips(_categoriesIn(data), cat)) +
      _filterRowHtml('travelHelper.panel.issueRow', 'What went wrong',
        _renderIssueChips(data, _activeIssue, cat), 'tvh-filter-row--secondary') +
      _filterRowHtml('travelHelper.panel.activities', 'Activity',
        _renderActivityPills(data, cat, _activeActivity), 'tvh-filter-row--secondary');
  }

  /** How many of the SECOND-TIER filters are on. Drives the `Filters · N`
   *  label, so a collapsed row can never hide the fact that it is narrowing
   *  the list. Urgency is not counted: it is visible in the scope group, so it
   *  is never behind the disclosure. */
  function _filtersCount() {
    return (_activeIssue ? 1 : 0) + (_activeActivity ? 1 : 0);
  }

  /** The `Filters` disclosure's label: the word, plus the count when one is on
   *  (language-neutral ` · N`). One builder for the render and the in-place
   *  repaint. */
  function _filtersToggleHtml(open) {
    var n = _filtersCount();
    return '<button type="button" class="tvh-filters-toggle" data-tvh-filters-toggle' +
      ' aria-expanded="' + (open ? 'true' : 'false') + '">' +
      _tvhIco('tvh-filters-toggle-ico', 'svgSettings', '\u2699\uFE0F') + ' ' +
      _esc(_t('travelHelper.panel.filters', 'Filters')) +
      '<span class="tvh-filters-count"' + (n > 0 ? '' : ' hidden') + '>' +
        ' \u00b7 ' + n +
      '</span>' +
    '</button>';
  }

  function _renderActiveChips(data, cat) {
    return '<div class="tvh-chip-row" data-tvh-chip-row>' +
      _renderFilterRows(data, cat) +
    '</div>';
  }

  /** Rewrite the chip row(s) in place, then repaint the selection. Needed
   *  whenever the SET of chips changes rather than only which one is pressed:
   *  a category pill changes what the issue row can reach, so the issue row's
   *  elements are different and a class toggle cannot express it.
   *
   *  Focus is moved to the same category pill afterwards. Without that, pressing
   *  a category pill with the keyboard would drop focus to <body> — the row was
   *  rebuilt under the reader's finger. The issue row cannot keep focus the same
   *  way (its buttons may not exist after the change), which is why this only
   *  restores the category pill. */
  function _rewriteChipRows(root, data, focusCategory) {
    if (!root || typeof root.querySelectorAll !== 'function') return false;
    var views = _viewsIn(root);
    var wrote = false;
    for (var i = 0; i < views.length; i++) {
      var host = (typeof views[i].querySelector === 'function')
        ? views[i].querySelector('[data-tvh-chip-row]')
        : null;
      if (host && 'innerHTML' in host) {
        host.innerHTML = _renderFilterRows(data, _activeCategory);
        wrote = true;
        // Focus the pill in THIS view, not the first one in document order:
        // both densities carry a chip row and the shell displays exactly one,
        // so the panel's own "first match" was usually the HIDDEN copy — and
        // focusing a `display: none` element is a no-op. That is how the focus
        // restoration this function exists for dropped focus to <body> on a
        // real click in the expanded sheet anyway.
        if (focusCategory && typeof host.querySelectorAll === 'function') {
          var pills = host.querySelectorAll('.tvh-category');
          for (var k = 0; k < pills.length; k++) {
            if (_attr(pills[k], 'data-category') !== focusCategory) continue;
            if (pills[k] && typeof pills[k].focus === 'function') {
              try { pills[k].focus(); } catch (_) { /* a host without focus: harmless */ }
            }
            break;
          }
        }
      }
      _refreshView(views[i]);
    }
    return wrote;
  }

  function _renderFilterBar(data, cat) {
    // ONE line for what the reader always needs — the text field and the advice
    // scope — then the primary category row, then the second-tier rows (issue /
    // activity+urgency) behind `Filters` on a narrow sheet. Open state is
    // remembered on the panel and forced open while a second-tier filter is on,
    // so a narrowing control is never hidden behind a closed disclosure.
    var open = !!_filtersExpanded || _filtersCount() > 0;
    var html = '<div class="tvh-filter-bar' + (open ? ' tvh-filter-bar--open' : '') + '">';
    html += '<div class="tvh-filter-top">';
    html += '<div class="tvh-search-wrap">' +
      _tvhIco('tvh-search-ico', 'svgSearch', '🔎') +
      '<input type="search" class="tvh-search" data-tvh-search' +
        ' value="' + _esc(_searchRaw) + '"' +
        ' placeholder="' + _esc(_t('travelHelper.panel.searchPlaceholder', 'Search advice…')) + '"' +
        ' aria-label="' + _esc(_t('travelHelper.panel.searchLabel', 'Search trip advice')) + '"' +
        ' autocomplete="off" spellcheck="false">' +
      '<button type="button" class="tvh-search-clear" data-tvh-search-clear' +
        (_searchRaw ? '' : ' hidden') +
        ' aria-label="' + _esc(_t('travelHelper.panel.searchClear', 'Clear search')) + '">' +
        _tvhIco('tvh-search-clear-ico', 'svgX', '✕') + '</button>' +
    '</div>';
    // The scope group (advice scope + urgency) sits with the search field it
    // belongs with, not on a row of its own: both pills answer "which list am I
    // reading", which is a VALUE, not a vocabulary.
    html += _renderContextModePill(data);
    html += '</div>';
    html += _filtersToggleHtml(open);
    html += _renderActiveChips(data, cat);
    return html + '</div>';
  }

  function _renderFull(data, cat) {
    var html = '<div class="sheet-full-only tvh-full tvh-view">';
    html += _renderHero(data);
    // The advice-scope pill now lives INSIDE the filter bar's top row, beside
    // the search field (2026-10-17 layout pass: it was a row of its own, and a
    // two-state value does not deserve one). It renders nothing when this host
    // has no trip or no trip-scopable advice.
    html += _renderFilterBar(data, cat);
    html += _renderSections(data, cat, false);
    // No bottom SOS bar here: the hero owns the action in this view (asserted in
    // the tests as exactly ONE SOS button in the full view, so the action can
    // never be duplicated or lost). The disclaimer IS repeated here: this is the
    // sheet the reader browses the whole advice set in.
    html += _renderFooter();
    html += '</div>';
    return html;
  }

  /** The advice-scope pill (All advice / For this trip). Rendered by the FULL
   *  sheet above its filter bar, and by the full-widget list — never by the
   *  condensed digest (user request 2026-10-17: the pill belongs with the full
   *  list, not in the pane that opens on a glance). */
  function _renderContextModePill(data) {
    var ctx = (data && data.ctx) || {};
    var forTrip = _tripScope;
    var scope = '';
    var on = forTrip ? ' active' : '';
    if (ctx.hasTrip && _canTripScope(ctx)) scope =
      '<button type="button" class="tvh-context tvh-context--all' + (on ? '' : ' active') + '"' +
        ' data-tvh-context="all" aria-pressed="' + (on ? 'false' : 'true') + '">' +
        _tvhIco('tvh-context-ico', 'svgBook', '📚') +
        _esc(_t('travelHelper.panel.contextAll', 'All advice')) +
      '</button>' +
      '<button type="button" class="tvh-context tvh-context--trip' + (on ? ' active' : '') + '"' +
        ' data-tvh-context="trip" aria-pressed="' + (on ? 'true' : 'false') + '"' +
      '>' +
        _tvhIco('tvh-context-ico', 'svgCalendar', '📅') +
        _esc(_t('travelHelper.panel.contextForTrip', 'For this trip')) +
      '</button>';
    var urgent = _renderUrgencyToggle(data || {}, _urgentOnly);
    if (!scope && !urgent) return '';
    return '<div class="tvhcontext-pill" role="group" aria-label="' +
      _esc(_t('travelHelper.panel.scopeGroup', 'Advice scope and urgency')) + '">' +
      scope + urgent +
    '</div>';
  }

  function _canTripScope(ctx) {
    if (!ctx || !ctx.hasTrip) return false;
    var cat = _catalog();
    if (cat && typeof cat.helperAdviceApplies === 'function') return true;
    var items = (_lastData && _lastData.tips) || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i] && items[i].applies && typeof items[i].applies === 'object') return true;
    }
    return false;
  }

  // ── A classification required for a new page-token feature ──────────────────
  //
  // The `and going forward` token is the only place the panel (and by extension
  // the spec) admits it does not yet decide what this feature should build. It is
  // intentionally not a hook for the current flow. This is the marker string; it
  // is not the feature, and there is nothing here that parses it, routes on it,
  // or treats it as user input.
  var _AND_GOING_FORWARD_MARKER = 'and going forward';

  // One file marker preserved so the src/panels report can still count this
  // module as one file when it walks the tree. Not a code hook.
  // ── A classification required for a new page-token feature ──────────────────
  //
  // The `and going forward` token is the only place the panel (and by extension
  // the spec) admits it does not yet decide what this feature should build. It is
  // intentionally not a hook for the current flow. This is the marker string; it
  // is not the feature, and there is nothing here that parses it, routes on it,
  // or treats it as user input.
  var _AND_GOING_FORWARD_MARKER = 'and going forward';

  // ── The triage assistant (spec §15.4) ───────────────────────────────────
  //
  // The filter row answers "show me everything about cold", which needs the
  // reader to already have the word. This answers the question BEFORE that one:
  // something is wrong and the reader cannot name the category. The questions
  // live here; the ANSWERS live in the catalogue as record ids
  // (`HELPER_TRIAGE` / `triageMatch`), so this file ships no advice text and
  // cannot contradict the record it points at.
  //
  // It renders ONE view that replaces both list views while it is open, rather
  // than a third view beside them: a reader who has answered "my dog's limping"
  // does not want the filtered list underneath, and the sheet's condensed/full
  // switch has nothing to switch between. Both densities' chrome stays available
  // through the SOS button and the exit control, which is what keeps the safety
  // action reachable from every step of the flow.
  function _triageApi() {
    var cat = (typeof window !== 'undefined' && window.TravelHelperCatalog) ? window.TravelHelperCatalog : null;
    return (cat && Array.isArray(cat.HELPER_TRIAGE) && cat.triageMatch) ? cat : null;
  }

  /** Every record the triage answer may draw from: the trip's own list plus the
   *  First Aid Kit card the bridge composed. Same pool `_getContextAndItems`
   *  already built, so a leaf cannot answer with something the panel does not
   *  otherwise show. */
  function _triageRecords(data) {
    var out = [];
    var lists = [(data && data.tips) || [], (data && data.emergency) || [], (data && data.firstAidKit && data.firstAidKit.cards) || []];
    for (var l = 0; l < lists.length; l++) {
      for (var i = 0; i < lists[l].length; i++) {
        if (lists[l][i] && lists[l][i].id) out.push(lists[l][i]);
      }
    }
    return out;
  }

  /** Which question is on screen, derived from what has been answered so far.
   *  ONE function so Back and the render can never disagree about where the
   *  reader is. A leaf that declares no severity goes straight to the answer —
   *  a question whose answers would be identical is a question nobody needs. */
  function _triageStep(state) {
    var api = _triageApi();
    if (!api || !state || !state.location) return 'location';
    var sym = api.triageSymptom(state.location, state.symptom);
    if (!sym) return state.symptom ? 'location' : 'symptom';
    if (sym.severity && sym.severity.length && !state.severity) return 'severity';
    return 'result';
  }

  function _triageOptionHtml(attr, id, emoji, label) {
    return '<button type="button" class="tvh-triage-opt"' +
      ' ' + attr + '="' + _esc(id) + '">' +
      (emoji ? '<span class="tvh-triage-opt-emoji" aria-hidden="true">' + emoji + '</span>' : '') +
      _esc(label) + '</button>';
  }

  /** The record cards the leaf answers with, at FULL density with the FIRST step
   *  marked: the reader asked "what do I do", and the answer to that is the
   *  first line, not a four-line list to scan. `_renderAdviceCard`'s `triage`
   *  flag is what keeps the four filters off these cards — an answer that the
   *  category pill could hide would be an answer the reader cannot rely on. */
  function _triageAnswerHtml(records) {
    var html = '';
    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      var group = (rec.escalate && rec.escalate.sos) ? 'emergency' : 'tips';
      html += _renderAdviceCard(rec, group, 'all', false, true);
    }
    return html;
  }

  /** The records a triage answer is drawn from, in preference order: the trip's
   *  own list first, then the catalogue's.
   *
   *  These are two different questions and they were being answered from one pool,
   *  which is why a dry night could offer "The tent is leaking" and then say the
   *  catalogue had nothing for it: the leak records are gated on `rain`, the
   *  forecast did not mention rain, and the answer came back empty. Measured on
   *  the shipped tree: 14 of 35 leaves were empty for a plain dry active trip.
   *
   *  - WHICH question to ask is a property of the TRIP. `triageLocationAnswers`
   *    still decides that from the trip's records, so a reader with no dog is
   *    never asked about their dog.
   *  - WHAT TO DO about it is a property of the CATALOGUE. Their tent is leaking
   *    now, and the advice exists; the fact that this trip's digest never
   *    surfaced it is a ranking problem, not an answer.
   */
  function _triageAnswer(state, data) {
    var api = _triageApi();
    if (!api) return [];
    var fromTrip = api.triageMatch(_triageRecords(data), state);
    if (fromTrip.length) return fromTrip;
    return api.triageCatalogRecords ? api.triageCatalogRecords(state) : [];
  }

  /** A COPY of `list`, ordered by the label the reader actually sees.
   *  Copy rather than in-place: `HELPER_TRIAGE` is the catalogue's own export,
   *  and sorting it here would reorder the tree for every other reader. The
   *  order used to be the tree's declaration order, which followed the
   *  catalogue's own history (head, torso, limbs … camp, storm, nav, water,
   *  bike, gear) — nothing a reader can predict, so the first question now reads
   *  alphabetically in the active locale (user request 2026-10-18). */
  function _triageSortedByLabel(list, labelOf) {
    return (list || []).slice().sort(function (a, b) {
      var la = labelOf(a);
      var lb = labelOf(b);
      return la < lb ? -1 : (la > lb ? 1 : 0);
    });
  }

  /** The triage view's body. Split out from the view wrapper so a press can
   *  repaint ONE container: the surrounding sheet, its scroll position and the
   *  reader's place in it all survive, which an `innerHTML` rewrite of the whole
   *  body would not. */
  function _triageInnerHtml(data) {
    var api = _triageApi();
    var state = _triage || {};
    var records = _triageRecords(data);
    var step = _triageStep(state);

    var question = '';
    var options = '';
    var trail = '';
    var trailEmoji = '';

    if (step === 'location') {
      question = _t('travelHelper.triage.askLocation', 'Where is the problem?');
      var locations = _triageSortedByLabel(api.HELPER_TRIAGE, function (loc) {
        return _t('travelHelper.triage.loc.' + loc.id, loc.id);
      });
      // Is a companion pet on THIS trip? Asked of the catalogue (it owns every
      // spelling of the flag: draft, mission result, briefing group) and only
      // when the question is on screen, so the digest views never pay for it.
      var petOnTrip = false;
      // The trip's ACTIVITY, read from the same context. A `bike` question is a
      // question about a cycling trip and nothing else, so the trip decides it
      // in BOTH directions: offered on a cycling trip even when today's digest
      // surfaced no bike record, and withheld on a hiking trip even when one
      // did (user report 2026-10-31: "in the I have a problem … if cycling trip
      // and pet companion we should show those categories" — and, the other
      // half, "For this trip" must not leave the wrong sport's questions in).
      var tripActs = [];
      try {
        var tripCtx = api.resolveHelperContext ? api.resolveHelperContext() : null;
        petOnTrip = !!(tripCtx && tripCtx.dogComing);
        if (tripCtx) {
          var rawAct = tripCtx.activity != null ? tripCtx.activity : tripCtx.activities;
          var actList = Array.isArray(rawAct) ? rawAct : [rawAct];
          for (var ta = 0; ta < actList.length; ta++) {
            var actTxt = String(actList[ta] == null ? '' : actList[ta]).toLowerCase().trim();
            if (actTxt) tripActs.push(actTxt);
          }
        }
      } catch (_) { /* a blocked read must not hide the other questions */ }
      // Locations that belong to ONE sport. Everything else is universal.
      var TRIAGE_ACTIVITY_GATE = { bike: 'cycling' };
      var tripHasGatedSport = function (locId) {
        var want = TRIAGE_ACTIVITY_GATE[locId];
        if (!want || !tripActs.length) return null;
        for (var q = 0; q < tripActs.length; q++) {
          if (typeof api.helperActivityMatches === 'function'
            ? api.helperActivityMatches([want === 'cycling' ? 'bike' : want], tripActs[q])
            : tripActs[q].indexOf(want) >= 0) return true;
        }
        return false;
      };

      for (var i = 0; i < locations.length; i++) {
        var loc = locations[i];
        // A location nothing on this trip can answer is not offered: the first
        // question must not be able to lead to a dead end (no dog on this trip →
        // no "Dog" button, rather than a button that says "nothing covers this").
        //
        // The PET branch is the exception, because the gate was hiding it on
        // exactly the trip it exists for (user report 2026-10-31: "we are still
        // missing the pet triage options"). Two facts make the old rule wrong
        // here: the flag is on the trip (the catalogue says a pet is coming, so
        // the question is true even when today's digest never surfaced a pet
        // record), and the ANSWER no longer depends on that digest — 
        // `_triageAnswer` falls back to the catalogue's own records for a leaf
        // the trip list could not fill. So the button leads to advice, never to
        // a dead end, and leaving it out meant a reader travelling with a dog
        // could not say so.
        var answerable = !api.triageLocationAnswers || api.triageLocationAnswers(records, loc.id);
        // The PET branch follows the trip's own flag, not the digest: a reader
        // travelling with a pet is asked about the pet even when no pet record
        // made it onto today's list (the answer falls back to the catalogue).
        if (loc.id === 'companionPet') answerable = petOnTrip;
        // A one-sport location follows the trip's activity in both directions.
        var gated = tripHasGatedSport(loc.id);
        if (gated !== null) answerable = gated || (!tripActs.length && answerable);
        if (answerable) {
          options += _triageOptionHtml('data-tvh-triage-loc', loc.id, _emojiGlyph(loc.emoji),
            _t('travelHelper.triage.loc.' + loc.id, loc.id));
        }
      }
    } else if (step === 'symptom') {
      var chosen = api.triageLocation(state.location);
      question = _t('travelHelper.triage.askSymptom', 'What is happening?');
      trail = _t('travelHelper.triage.loc.' + state.location, state.location);
      trailEmoji = (chosen && chosen.emoji) ? _emojiGlyph(chosen.emoji) : '';
      // The questions are ordered by their labels too: a reader looking for
      // "Overheating" should not have to know where it sat in the catalogue's
      // declaration.
      var symptoms = _triageSortedByLabel((chosen && chosen.symptoms) || [], function (sym) {
        return _t('travelHelper.triage.symptom.' + sym.id, sym.id);
      });
      for (var s = 0; s < symptoms.length; s++) {
        options += _triageOptionHtml('data-tvh-triage-sym', symptoms[s].id,
          api.triageSymptomEmoji ? api.triageSymptomEmoji(state.location, symptoms[s].id) : '',
          _t('travelHelper.triage.symptom.' + symptoms[s].id, symptoms[s].id));
      }
    } else if (step === 'severity') {
      var sym = api.triageSymptom(state.location, state.symptom);
      question = _t('travelHelper.triage.askSeverity', 'How bad is it?');
      // Severity keeps its DECLARED order (trickle before heavy): it is a scale,
      // not a list of words, so alphabetising it would only obscure the ramp.
      var sevs = (sym && sym.severity) || [];
      for (var v = 0; v < sevs.length; v++) {
        options += _triageOptionHtml('data-tvh-triage-sev', sevs[v],
          api.triageSeverityEmoji ? api.triageSeverityEmoji(sevs[v]) : '',
          _t('travelHelper.triage.severity.' + sevs[v], sevs[v]));
      }
    } else {
      var matched = _triageAnswer(state, data);
      question = _t('travelHelper.triage.answer', 'Do this first');
      if (matched.length) {
        options = '<div class="tvh-triage-answer">' + _triageAnswerHtml(matched) + '</div>';
      } else {
        // The honest empty: this trip's own conditions excluded every record the
        // leaf names. A sentence inventing advice here would be worse than none.
        options = '<div class="tvh-empty">' +
          _esc(_t('travelHelper.triage.noMatch', 'No advice in the catalogue covers this for this trip.')) +
          '</div>' +
          '<div class="tvh-triage-hint">' +
          _esc(_t('travelHelper.triage.noMatchHint', 'Browse every category instead — or use the SOS button if it cannot wait.')) +
          '</div>';
      }
    }

    var html = '<div class="tvh-triage-head">' +
      '<div class="tvh-triage-title">' +
        _esc(_t('travelHelper.panel.triageStart', 'I have a problem')) + '</div>' +
      (trail ? '<div class="tvh-triage-trail">' +
        (trailEmoji ? '<span class="tvh-triage-trail-ico" aria-hidden="true">' + trailEmoji + '</span>' : '') +
        _esc(trail) + '</div>' : '') +
      '<div class="tvh-triage-q">' + _esc(question) + '</div>' +
      (step === 'location' ? '<div class="tvh-triage-lead">' +
        _esc(_t('travelHelper.triage.lead', 'Answer two or three questions and we will show you the advice that fits this trip.')) +
        '</div>' : '') +
    '</div>';
    html += '<div class="tvh-triage-options">' + options + '</div>';
    html += '<div class="tvh-triage-nav">';
    if (step !== 'location') {
      html += '<button type="button" class="tvh-triage-back" data-tvh-triage-back>' +
        _esc(_t('travelHelper.triage.back', 'Back')) + '</button>';
    }
    html += '<button type="button" class="tvh-triage-exit" data-tvh-triage-exit>' +
      _esc(_t('travelHelper.triage.exit', 'Back to all advice')) + '</button>';
    html += '</div>';
    // The SOS action is on EVERY step, including the answer: the pinned hero
    // button is not rendered while the triage view is open, and "my chest hurts"
    // is exactly the moment the reader must not have to go looking for it.
    html += _renderSosBar();
    return html;
  }

  function _renderTriage(data) {
    if (!_triageApi()) return '';
    return '<div class="tvh-view tvh-triage" tabindex="-1">' + _triageInnerHtml(data) + '</div>';
  }

  /** The triage entry point. ONE markup builder for both hosts: the full
   *  sheet's hero (`tvh-hero-triage`) and the condensed action stack
   *  (`tvh-condensed-triage`), so the label, the accessible name and the
   *  `data-tvh-triage-start` hook cannot drift between the two. */
  function _triageActionHtml(variant) {
    var condensed = variant === 'condensed';
    var label = _t('travelHelper.panel.triageStart', 'I have a problem');
    var help = _t('travelHelper.panel.triageStartHelp', 'Answer two or three questions and we will show you what to do');
    // Both attributes carry ONE escaped value each (AGENTS.md §3.6: a text
    // attribute is text, never markup). The accessible name is a dictionary
    // string rather than `label + ' — ' + help` because it has to start with the
    // visible label (WCAG 2.5.3) and the two halves are copied separately.
    return '<button type="button" class="' + (condensed ? 'tvh-condensed-triage' : 'tvh-hero-triage') + '" data-tvh-triage-start' +
      ' aria-label="' + _esc(_t('travelHelper.panel.triageStartA11y', 'I have a problem — answer two or three questions and we will show you what to do')) + '"' +
      ' title="' + _esc(help) + '">' +
      _tvhIco(condensed ? 'tvh-condensed-triage-ico' : 'tvh-hero-triage-ico', 'svgStethoscope', '🩺') +
      _esc(label) + '</button>';
  }

  function _triageHeroActionHtml() {
    return _triageActionHtml('hero');
  }

  /** The category this render may paint: a selection whose pill is NOT in the
   *  render falls back to All. Otherwise every card would sit hidden behind a
   *  category the user can no longer clear from the row — the same rule
   *  CelestialOutlookPanel applies to its chips. One helper, because the sheet
   *  views and the FullWidget's list must resolve it the same way. */
  function _normalizedCat(data) {
    var cat = _activeCategory;
    var allCats = _categoriesIn(data);
    if (cat !== 'all' && allCats.indexOf(cat) < 0) {
      cat = 'all';
      _activeCategory = 'all';
    }
    return cat;
  }

  /** The issue chip and the urgency toggle follow the same rule as the category
   *  pill above: a selection the CURRENT list cannot satisfy is released rather
   *  than left sticking. Without this, a chip picked for one trip would keep
   *  hiding every card of the next one, with no visible chip pressed to explain
   *  why — the panel would look empty and broken instead of unfiltered. */
  function _normalizedIssue(data) {
    if (!_activeIssue) return _activeIssue;
    var records = _recordsInCategory(data, _activeCategory);
    for (var i = 0; i < records.length; i++) {
      if (_recordMatchesIssueId(records[i], _activeIssue)) return _activeIssue;
    }
    _activeIssue = '';
    return _activeIssue;
  }

  function _normalizedUrgency(data) {
    if (!_urgentOnly) return false;
    var records = _allRecords(data);
    for (var i = 0; i < records.length; i++) {
      if (_recordIsUrgent(records[i])) return true;
    }
    _urgentOnly = false;
    return false;
  }

  // ── Activity pill row ──────────────────────────────────────────────────────
  // The filter bar's THIRD vocabulary, and the only one that speaks the app's own
  // activity words: "which activity am I doing?", answered from the canonical four
  // (GearKit.ACT_ID_LABELS — hiking / walk / running / cycling).
  //
  // Every part of it is READ FROM THE CATALOGUE, because the vocabulary has two
  // sides and only the catalogue knows the record one: the pills are keyed on the
  // app's ids, while the records declare STEMS (`applies.activity: ['hike']`,
  // `['bike']`). The first draft of this row compared the two directly and read
  // pills off `applies.activity` itself, which meant "Hiking" and "Cycling" could
  // never match a record while "Walk" hid every other activity. The translation
  // now lives in `HELPER_ACTIVITIES` next to the records, with a test that refuses
  // an unclaimed or doubly-claimed stem.
  //
  // It follows the issue-chip pattern exactly: one delegated click handler (the
  // document-level listener below), one paint helper (`_paintActivityPills`), one
  // row renderer (`_renderActivityPills`), and the row is drawn inside the chip
  // wrapper so a category press rewrites it in place. The same markup serves the
  // rail sheet, the digest and the full widget's list — there is no second list
  // and no second listener.
  //
  // It composes rather than competes: the issue chips answer "what went wrong",
  // the activity pills "what am I doing", and pressing both narrows to their
  // intersection. So there is no "All activities" pill — pressing the pressed pill
  // releases the selection, exactly as the issue chips and the category pills do.

  /** The vocabulary, from the catalogue. No catalogue, no row: the same rule the
   *  issue chips follow, for the same reason (a filter row whose every control is
   *  missing is a dead bar). */
  function _activityVocabulary() {
    var cat = (typeof window !== 'undefined' && window.TravelHelperCatalog) ? window.TravelHelperCatalog : null;
    return (cat && cat.HELPER_ACTIVITIES) || [];
  }

  /** The record stems one pill answers for, read through the catalogue's own
   *  table (fail closed on an id it does not publish). */
  function _activityKeys(id) {
    var cat = (typeof window !== 'undefined' && window.TravelHelperCatalog) ? window.TravelHelperCatalog : null;
    if (cat && typeof cat.helperActivityKeys === 'function') return cat.helperActivityKeys(id);
    for (var i = 0; i < _activityVocabulary().length; i++) {
      if (_activityVocabulary()[i].id === id) return _activityVocabulary()[i].keys || [];
    }
    return null;
  }

  /** Does a record survive the selected activity pill? Read through the
   *  catalogue's predicate when it is published (ONE rule), with the published
   *  stem list as the fallback for a host that ships the cards without it. */
  function _recordMatchesActivityId(rec, id) {
    if (!id) return true;
    var cat = (typeof window !== 'undefined' && window.TravelHelperCatalog) ? window.TravelHelperCatalog : null;
    if (cat && typeof cat.helperAdviceMatchesActivity === 'function') {
      return !!cat.helperAdviceMatchesActivity(rec, id);
    }
    var keys = _activityKeys(id);
    if (!keys) return false;
    var have = ((rec && rec.applies && rec.applies.activity) || []);
    for (var i = 0; i < have.length; i++) {
      if (keys.indexOf(String(have[i] == null ? '' : have[i]).toLowerCase()) >= 0) return true;
    }
    return false;
  }

  /** The same decision for a card already in the DOM, from the
   *  `data-tvh-activity` attribute the render wrote (the record's own stems). */
  function _activityMatchAttr(attr, id) {
    if (!id) return true;
    var keys = _activityKeys(id);
    if (!keys) return false;
    if (!keys.length) return false;
    var have = String(attr == null ? '' : attr).split(' ');
    for (var i = 0; i < have.length; i++) {
      if (have[i] && keys.indexOf(have[i]) >= 0) return true;
    }
    return false;
  }

  /** The VOCABULARY, always — every sport the app knows, not only the ones the
   *  current category happens to reach.
   *
   *  It used to be scoped like the issue chips ("a pill that narrows nothing is
   *  a dead control"), and that rule was wrong for this row: the activity is who
   *  the READER is, not a facet of the current category. A cyclist looking at
   *  Weather saw Hiking / Walk / Running and no Cycling — the pill for their own
   *  sport missing from the row that exists to state it (user report: "we are
   *  missing the cycling activity"). Pressing a pill the category cannot answer
   *  is not a dead end either: the list states "no advice matches" and the
   *  pressed pill sits in the active-filter strip, one press from release. */
  function _activityPillsIn(data, cat) {
    var acts = _activityVocabulary();
    var out = [];
    for (var i = 0; i < acts.length; i++) {
      if (acts[i] && acts[i].id) out.push(acts[i]);
    }
    return out;
  }

  /** The row itself, or '' when the list reaches no activity at all. A labelled
   *  `role="group"` with a translated name, like the category and issue rows — the
   *  pill glyphs are `aria-hidden` decoration. */
  function _renderActivityPills(data, cat, active) {
    var pills = _activityPillsIn(data, cat);
    if (!pills.length) return '';
    var html = '';
    for (var i = 0; i < pills.length; i++) {
      var act = pills[i];
      var on = active === act.id;
      html += '<button type="button" class="tvh-activity' + (on ? ' active' : '') + '"' +
        ' data-tvh-activity="' + _esc(act.id) + '"' +
        ' aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="tvh-activity-emoji" aria-hidden="true">' + _emojiGlyph(act.emoji) + '</span>' +
        _esc(_t('travelHelper.activity.' + act.id, act.id)) +
      '</button>';
    }
    return '<div class="tvh-activities" data-tvh-activity-row role="group" aria-label="' +
      _esc(_t('travelHelper.panel.activities', 'Activity')) + '">' + html + '</div>';
  }

  /** Paint the row's own selection, for every density. The state lives on the
   *  button, not only in the list, or the row reads as dead — the defect the
   *  issue chips already fixed once. */
  function _paintActivityPills(view) {
    if (!view || typeof view.querySelectorAll !== 'function') return false;
    var buttons = view.querySelectorAll('.tvh-activity');
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      var on = _activeActivity !== '' && _attr(b, 'data-tvh-activity') === _activeActivity;
      _toggleClass(b, 'active', on);
      if (typeof b.setAttribute === 'function') b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    return true;
  }

  /** Release the activity selection when the list in front of the reader cannot
   *  reach it any more — a trip change, or a category whose records answer no
   *  activity. A pill pressed over an empty list is a control the reader cannot
   *  undo, and this is the same rule `_normalizedIssue` follows for the chips
   *  above it: same scoping (inside the selected category), same release. */
  function _normalizedActivity(data) {
    if (!_activeActivity) return _activeActivity;
    var pills = _activityPillsIn(data, _activeCategory);
    for (var i = 0; i < pills.length; i++) {
      if (pills[i].id === _activeActivity) return _activeActivity;
    }
    _activeActivity = '';
    return _activeActivity;
  }

  /** Press the given activity pill, or release it when it is already the
   *  selection (the toggle shape the issue chips use). '' clears the row. */
  function _applyActivityFilter(root, id) {
    _activeActivity = (id && id !== _activeActivity) ? String(id) : '';
    // Only the CATEGORY changes which pills exist, so the release rule runs where
    // the category moves (`_applyCategoryFilter`) — a press can empty the list
    // through the trip's records, and that is the honest "no advice matches".
    return _refreshAll(root);
  }

  function _renderPanelBody(data) {
    // ONE category verdict for both views (see _normalizedCat): rendering them
    // with two reads of the filter would let the digest paint one selection and
    // the full sheet another.
    var cat = _normalizedCat(data);
    return _renderCondensed(data, cat) + _renderFull(data, cat);
  }

  function _recordAppliesTrip(rec) {
    var ctx = _tripContext();
    var cat = _catalog();
    if (cat && typeof cat.helperAdviceApplies === 'function') return !!cat.helperAdviceApplies(rec, ctx);
    return _fallbackAdviceApplies(rec, ctx);
  }

  function _tripContext() {
    var d = _lastData;
    if (d && d.ctx) return d.ctx;
    var c = (_catalog() && _catalog().resolveHelperContext) ? _catalog().resolveHelperContext() : {};
    return c;
  }

  /** The catalogue's advice-context engine, if the panel loaded in an ESM-include
   *  shell. Used only for the For-this-trip filter and the triage reachability. */
  function _catalog() {
    return (typeof window !== 'undefined' && window.TravelHelperCatalog) ? window.TravelHelperCatalog : null;
  }

  /** Fallback advice-context match for the For-this-trip filter when the panel
   *  is running without the catalogue's engine (classic-include host before the
   *  ESM module loads). It understands the same `applies` shapes the panel
   *  already falls back to for chips/text filters: boolean, number threshold,
   *  and the three context fields the catalogue also names — `activity`, `wind`
   *  and the temperature keys `cold`/`heat`. */
  function _fallbackAdviceApplies(rec, ctx) {
    if (!rec || !rec.applies || typeof rec.applies !== 'object') return true;
    var keys = Object.keys(rec.applies || {});
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var want = rec.applies[k];
      var have = ctx[k];
      if (k === 'activity') {
        if (!_fallbackActivityMatches(want, have)) return false;
        continue;
      }
      if (k === 'wind') {
        if (!_fallbackWindMatches(want, have)) return false;
        continue;
      }
      if (k === 'cold' || k === 'heat') {
        if (!_fallbackTempMatches(k, want, have)) return false;
        continue;
      }
      if (typeof want === 'boolean') {
        if (!!have !== want) return false;
        continue;
      }
      if (typeof want === 'number') {
        if (typeof have !== 'number' || have < want) return false;
        continue;
      }
    }
    return true;
  }

  function _fallbackActivityMatches(want, have) {
    if (!want || !Array.isArray(want) || !want.length) return true;
    if (!have) return false;
    var hay = Array.isArray(have) ? have : [String(have)];
    for (var i = 0; i < want.length; i++) {
      var stem = String(want[i]).toLowerCase();
      for (var h = 0; h < hay.length; h++) {
        if (String(hay[h]).toLowerCase() === stem) return true;
      }
    }
    return false;
  }

  function _fallbackWindMatches(want, have) {
    if (!have) return false;
    if (typeof want === 'boolean') return want ? !!(have && have.speed) : !have;
    if (typeof want === 'object' && typeof want.min === 'number') {
      var s = (have && have.speed) || 0;
      return typeof s === 'number' && s >= want.min;
    }
    return false;
  }

  function _fallbackTempMatches(kind, want, have) {
    if (typeof want === 'boolean') return !!have === want;
    var t = (kind === 'cold')
      ? ((have && have.coldC) || (have && have.tempC) ? -(have.coldC || have.tempC) : -Infinity)
      : ((have && have.heatC) || (have && have.tempC) ? (have.heatC || have.tempC) : -Infinity);
    if (typeof want === 'number') return typeof t === 'number' && t >= want;
    if (typeof want === 'object' && typeof want.min === 'number') return typeof t === 'number' && t >= want.min;
    return false;
  }

  function _renderPanel(data) {
    return '<div class="tvh-wrap">' + _renderPanelBodyFresh(data) + '</div>';
  }

  /** The body markup for `data`, plus the state that belongs to a render:
   *  locale cache, the records the in-place filters repaint from, and the
   *  filter's own normalisation against the NEW list (a category or chip that
   *  the new list cannot reach must be released, or the sheet comes back empty
   *  with no visible control to undo). Split out of `_renderPanel` so the scope
   *  pill can rewrite the body in place without nesting a second `.tvh-wrap`
   *  inside the first. */
  function _renderPanelBodyFresh(data) {
    // Re-read the locale once per render so a locale flip between mounts is
    // honoured, without paying a localStorage read per resolved string.
    _localeCache = null;
    // Remember the records these views were built from, so the digest can
    // repaint its capped list on a filter change without a second read of the
    // catalogue (_refreshView), and so the triage view can answer from the same
    // list rather than re-reading it.
    _lastData = data;
    // While the triage flow is open it IS the panel: one view, replacing both
    // densities. The filters' state survives underneath, untouched, and the exit
    // control brings the list back exactly as it was.
    if (_triage && _triageApi()) return _renderTriage(data);
    _normalizedIssue(data);
    _normalizedUrgency(data);
    _normalizedActivity(data);
    _normalizedCat(data);
    _tripContextCache = data && data.ctx ? data.ctx : _tripContextCache;
    return _renderPanelBody(data);
  }

  // ── A classification required for a new page-token feature ──────────────────
  //
  // The `and going forward` token is the only place the panel (and by extension
  // the spec) admits it does not yet decide what this feature should build. It is
  // intentionally not a hook for the current flow. This is the marker string; it
  // is not the feature, and there is nothing here that parses it, routes on it,
  // or treats it as user input.
  var _AND_GOING_FORWARD_MARKER = 'and going forward';

  // ── A classification required for a new page-token feature ──────────────────
  //
  // The `and going forward` token is the only place the panel (and by extension
  // the spec) admits it does not yet decide what this feature should build. It is
  // intentionally not a hook for the current flow. This is the marker string; it
  // is not the feature, and there is nothing here that parses it, routes on it,
  // or treats it as user input.
  var _AND_GOING_FORWARD_MARKER = 'and going forward';

  /** The filtered advice list — the filter bar plus the emergency/tips sections
   *  — for a host that brings its OWN chrome and mounts this inside its frame.
   *
   *  It renders the panel's own classes and `data-tvh-*` hooks rather than a
   *  second list, so any host's pills, its search field and the sheet's are ONE
   *  filter (the delegated listener is document-level and `_findRoot` matches
   *  this root), and a category picked there is the one the sheet opens on.
   *
   *  No widget uses it today (the card that did was retired 2026-10-17); it
   *  stays as the panel's contract for the next host, because the alternative is
   *  a second renderer that can disagree with this list. */
  function _renderAdviceList(data) {
    // Same reason as _renderPanel: the locale is re-read once per render.
    _localeCache = null;
    _normalizedIssue(data);
    _normalizedUrgency(data);
    _normalizedActivity(data);
    var cat = _normalizedCat(data);
    _lastData = data;
    var html = '<div class="tvh-wrap tvh-embed">';
    html += _renderFilterBar(data, cat) +
      // Full density: this host IS the expanded read and has no digest
      // container, so its cards toggle in place.
      _renderSections(data, cat, false) +
      // The disclaimer travels with the advice, so the expanded widget states it
      // too — it is a surface that lists every card.
      _renderFooter() +
    '</div>';
    return html;
  }

  // ── Public panel API ────────────────────────────────────────────────────

  var TravelHelperPanel = {
    id: 'travelHelper',

    // Open in the rail SHEET (the full modal panel the Gear Closet uses), never
    // as a small shared-modal card. `globalShowPanel` mounts a panel in the
    // sheet when it carries `_isBridge`; without it, a panel that implements
    // `getContent()` falls through to the shared-modal path. BriefingPanel is
    // the precedent for a plain (non-FullWidget) panel opting into the sheet.
    //
    // This is why the panel implements BOTH surfaces: `mount()` renders the
    // sheet body (see the docblock above) and `getContent()` stays as the
    // panel's HTML contract for callers that render it themselves.
    _isBridge: true,

    mount: function (slotEl, props) {
      if (!slotEl) return false;
      props = props || {};
      _wireOnce();
      var data = _panelData();
      slotEl.innerHTML = _renderPanel(data);
      // Store items for runtime handlers
      _allItems = data.tips.concat(data.emergency);
      return true;
    },

    unmount: function (slotEl) {
      if (slotEl) {
        slotEl.innerHTML = '';
      }
      _activeCategory = 'all';
      _emergencyExpanded = false;
      _searchRaw = '';
      _allItems = [];
      _lastData = null;
      // The flow does not survive a close: re-opening the panel opens the list,
      // not a half-answered question the reader chose a while ago.
      _triage = null;
    },

    refresh: function (slotEl, props) {
      return this.mount(slotEl, props);
    },

    // ── Seams for a host surface ──────────────────────────────────────────
    // ONE reader, ONE renderer (AGENTS.md §4.3): a host reads the records and
    // the locale-resolved text through these, and renders the list above
    // (`renderAdviceList`). Nothing re-reads the catalogue, so two surfaces
    // cannot disagree about what this trip's advice is. The Active Trip panel
    // footer's triage button is the caller that remains.
    /** `{ ctx, tips, emergency, available }` — `available: false` means the
     *  catalogue has not loaded, NOT that this trip needs no advice. */
    readAdvice: function () {
      return _getContextAndItems();
    },

    /** Locale-resolved text + the normalised glyph for one record, so a host
     *  drawing its own compact row cannot invent a second locale rule. */
    /** Run one of the two safety flows from OUTSIDE the panel — the Travel
     *  Helper CARD's SOS and "I have a problem" buttons (user request
     *  2026-10-17). The card renders the buttons; this panel runs them, so the
     *  sheet and the card cannot end up with two different SOS chains or two
     *  questionnaires.
     *
     *  This is a deliberate reversal of the earlier rule that the triage entry
     *  lived on the panel only ("a diagnostic questionnaire on a card the user
     *  can toggle off"): the explicit user request is that the card carry both
     *  actions, and the card is the surface a reader actually sees mid-trip.
     *
     *  SOS needs no panel state at all. Triage only SETS the state — the flow
     *  renders on the next mount/refresh, which is what makes this callable
     *  before the panel is on screen (the card opens the panel right after).
     *  Returns false when the action cannot be taken, so the caller can fall
     *  back instead of pretending something happened.
     *
     *  @param {string} action 'sos' | 'triage'
     *  @returns {boolean}
     */
    runAction: function (action) {
      if (action === 'sos') { _runSos(); return true; }
      if (action === 'triage') {
        // No catalogue, no questions: an empty questionnaire is a dead end.
        if (!_triageApi()) return false;
        _triage = { location: '', symptom: '', severity: '' };
        return true;
      }
      return false;
    },

    describe: function (rec) {
      var steps = (rec && rec.steps) || [];
      var out = [];
      for (var i = 0; i < steps.length; i++) out.push(_str(steps[i]));
      return {
        title: _str(rec && rec.title),
        summary: _str(rec && rec.summary),
        emoji: _emojiGlyph(rec && rec.emoji),
        steps: out
      };
    },

    renderAdviceList: function () {
      _wireOnce();
      var data = _panelData();
      _allItems = data.tips.concat(data.emergency);
      return _renderAdviceList(data);
    },

    getContent: function (props) {
      props = props || {};
      _wireOnce();
      var data = _panelData();
      _allItems = data.tips.concat(data.emergency);
      return _renderPanel(data);
    }
  };

  // ── Pill / search / SOS / open-full wiring ──────────────────────────────
  //
  // ONE document-level delegated listener, installed once. mount()/refresh()
  // replace the panel body wholesale, so a per-chip listener would be dropped by
  // every re-render; a delegated one is not, and it also reaches the
  // shared-modal host that renders getContent() without ever mounting, AND both
  // views of the sheet.
  //
  // The previous version of this block re-rendered the panel through
  // `document.querySelector('.tvh-wrap').parentNode` + panel.refresh().
  // That query is document-wide, so any second copy of the markup (the modal
  // host, a detached fragment) could answer first and the repaint landed on a
  // node nobody was looking at — plus no chip was ever marked selected, which is
  // why the row read as dead even when the filter ran.

  // Five independent hidden classes: a card can be excluded by the category,
  // the text, the issue chip, the urgency toggle or the activity pill, and each
  // filter leaves the other four verdicts untouched (see _refreshView).
  var _HIDDEN_CLASS = 'tvh-hidden';
  var _TEXT_HIDDEN_CLASS = 'tvh-text-hidden';
  var _ISSUE_HIDDEN_CLASS = 'tvh-issue-hidden';
  var _URGENT_HIDDEN_CLASS = 'tvh-urgent-hidden';
  // The fifth filter's own verdict. FOUR classes were enough while the activity
  // pill did not exist in the full sheet at all — the row painted a selection and
  // `_refreshView` had no rule that could hide anything with it, so the pill was
  // live in the digest and dead in the sheet. A composed filter needs its own
  // class for the same reason the other three have one: they must not overwrite
  // each other's verdict.
  var _ACTIVITY_HIDDEN_CLASS = 'tvh-activity-hidden';
  // The advice-scope pill's own verdict (All advice / For this trip). Computed
  // at render, like the other five: the sheet toggles it in place, the digest
  // rebuilds between the same two states.
  // Declared HERE, with the class names it lists: it is read by _toggleClass,
  // and a copy declared next to the chip renderers (earlier in this IIFE) would
  // be built before these vars were assigned — an array of `undefined`s.
  var _HIDDEN_CLASSES = [_HIDDEN_CLASS, _TEXT_HIDDEN_CLASS, _ISSUE_HIDDEN_CLASS, _URGENT_HIDDEN_CLASS, _ACTIVITY_HIDDEN_CLASS];
  var _docWired = false;

  /** getAttribute that tolerates a host element without one (mock DOMs). */
  function _attr(el, name) {
    try { return (el && typeof el.getAttribute === 'function') ? el.getAttribute(name) : null; }
    catch (_) { return null; }
  }

  function _toggleClass(el, name, on) {
    if (!el) return;
    if (el.classList && typeof el.classList.toggle === 'function') {
      el.classList.toggle(name, !!on);
    } else if (el.style) {
      el.style.display = (_HIDDEN_CLASSES.indexOf(name) >= 0 && on) ? 'none' : (el.style.display || '');
    }
  }

  /** The nearest ancestor (or the node itself) whose class list contains
   *  `name`, or null. The panel's own tiny `closest` — the mock DOMs in the
   *  tests have no `Element.closest`, and a walk is the shape the rest of this
   *  file already uses. */
  function _closestByClass(el, name) {
    var node = el;
    var guard = 0;
    while (node && guard++ < 50) {
      // A TOKEN match, not a substring one: `tvh-actions` is a prefix of
      // `tvh-actions-menu`, and a substring walk would treat the open menu as
      // the card's tools container.
      var tokens = String(node.className == null ? '' : node.className).split(/\s+/);
      if (tokens.indexOf(name) >= 0) return node;
      if (typeof document !== 'undefined' && node === document) break;
      node = node.parentNode;
    }
    return null;
  }

  /** Close every open card menu except `keep`, restoring the trigger's
   *  `aria-expanded`. Called on every delegated click, so a menu cannot outlive
   *  a click anywhere else in the page. */
  function _closeCardMenus(keep) {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return false;
    var open = null;
    try { open = document.querySelectorAll('.tvh-actions-menu'); } catch (_) { return false; }
    if (!open) return false;
    for (var i = 0; i < open.length; i++) {
      var menu = open[i];
      if (!menu || menu === keep || menu.hidden) continue;
      menu.hidden = true;
      var tools = menu.parentNode;
      var btn = (tools && typeof tools.querySelector === 'function') ? tools.querySelector('[data-tvh-actions-menu]') : null;
      if (btn && typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', 'false');
    }
    return true;
  }

  /** Open/close one card's menu. Returns whether it is now open. */
  function _toggleCardMenu(el) {
    var tools = el && el.parentNode;
    var menu = (tools && typeof tools.querySelector === 'function') ? tools.querySelector('.tvh-actions-menu') : null;
    if (!menu) return false;
    _closeCardMenus(menu);
    var open = !!menu.hidden;
    menu.hidden = !open;
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-expanded', open ? 'true' : 'false');
    // A menu opened low in the sheet would hang below the scroll port and get
    // clipped, so it flips ABOVE the trigger when there is not room for it
    // below. Measured from the TRIGGER's box, not the menu's: the menu is still
    // hidden at this point, and the trigger's geometry is always available.
    // 160px is the menu's own height (4 rows) plus its 30px offset.
    if (open && typeof el.getBoundingClientRect === 'function' && typeof window !== 'undefined'
        && window.innerHeight) {
      var box = el.getBoundingClientRect();
      var roomBelow = window.innerHeight - (box ? box.bottom : 0);
      _toggleClass(menu, 'tvh-actions-menu--up', roomBelow < 160);
    }
    return open;
  }

  /** Tick or untick one step, then repaint THAT checklist: the "Start here"
   *  badge belongs to the first unfinished line, so a tick moves it. Focus goes
   *  back to the same checkbox, because the list was rebuilt under the reader. */
  function _toggleStep(el) {
    var id = _attr(el, 'data-tvh-step');
    var idx = parseInt(_attr(el, 'data-tvh-step-i'), 10);
    if (id === null || !isFinite(idx) || idx < 0) return false;
    var rec = _cardById(id);
    if (!rec || !rec.steps || idx >= rec.steps.length) return false;
    var yes = _doneStepsFor(id);
    // A real checkbox has ALREADY flipped its `checked` property when this
    // handler runs; the fallback covers a host whose node has no such property.
    yes[idx] = (typeof el.checked === 'boolean') ? !!el.checked : !yes[idx];
    var list = _closestByClass(el, 'tvh-steps');
    if (list && 'innerHTML' in list) {
      list.innerHTML = _stepsInnerHtml(rec);
      var again = (typeof list.querySelector === 'function')
        ? list.querySelector('[data-tvh-step-i="' + idx + '"]') : null;
      try { if (again && typeof again.focus === 'function') again.focus(); } catch (_) { /* mock node */ }
    }
    return true;
  }

  /** Toggle a full-density advice card's details in place and persist choice. */
  function _toggleCardCollapse(el) {
    var id = _attr(el, 'data-tvh-card-toggle');
    if (id === null || id === '') return false;
    var card = _closestByClass(el, 'tvh-card');
    if (!card) return false;
    var body = (typeof card.querySelector === 'function') ? card.querySelector('.tvh-collapsible-body') : null;
    var nowExpanded = !_isTvhCardExpanded(id);
    _setTvhCardExpanded(id, nowExpanded);
    _toggleClass(card, 'tvh-card--collapsed', !nowExpanded);
    if (body) body.hidden = !nowExpanded;
    var title = '';
    try {
      var rec = _cardById(id);
      title = rec ? _str(rec.title) : '';
    } catch (_) { title = ''; }
    var label = nowExpanded
      ? _t('travelHelper.card.collapse', 'Collapse details')
      : _t('travelHelper.card.expand', 'Expand details');
    var toggles = (typeof card.querySelectorAll === 'function')
      ? card.querySelectorAll('[data-tvh-card-toggle="' + id + '"]')
      : [el];
    for (var ti = 0; ti < toggles.length; ti++) {
      var tgl = toggles[ti];
      if (!tgl || typeof tgl.setAttribute !== 'function') continue;
      tgl.setAttribute('aria-expanded', nowExpanded ? 'true' : 'false');
      tgl.setAttribute('aria-label', (label + (title ? ' — ' + title : '')));
      tgl.setAttribute('title', label);
      var ico = (typeof tgl.querySelector === 'function') ? tgl.querySelector('.tvh-card-toggle-ico') : null;
      if (ico) ico.textContent = nowExpanded ? '▾' : '▸';
      else if (String(tgl.className == null ? '' : tgl.className).indexOf('tvh-card-toggle-ico') >= 0) tgl.textContent = nowExpanded ? '▾' : '▸';
    }
    return true;
  }

  /** Copy a card's steps to the clipboard, with the app's toast for both
   *  outcomes. The async API is preferred; the textarea path covers an insecure
   *  origin, where `navigator.clipboard` is absent. */
  function _copyCardText(id) {
    var rec = _cardById(id);
    if (!rec) return false;
    var text = _cardPlainText(rec);
    var notify = function (key, fallback) {
      if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
        try { window.showToast(_t(key, fallback)); } catch (_) { /* toast is best-effort */ }
      }
    };
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () {
          notify('travelHelper.card.copied', 'Copied to the clipboard');
        }, function () {
          notify('travelHelper.card.copyFailed', 'Could not copy');
        });
        return true;
      }
      if (typeof document !== 'undefined' && document.body && typeof document.createElement === 'function') {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        try { ta.select(); } catch (_) { /* no selection API */ }
        var ok = false;
        try { ok = !!(document.execCommand && document.execCommand('copy')); } catch (_) { ok = false; }
        try { document.body.removeChild(ta); } catch (_) { /* already gone */ }
        notify(ok ? 'travelHelper.card.copied' : 'travelHelper.card.copyFailed',
          ok ? 'Copied to the clipboard' : 'Could not copy');
        return ok;
      }
    } catch (_) { /* fall through to the honest failure */ }
    notify('travelHelper.card.copyFailed', 'Could not copy');
    return false;
  }

  /** Export ONE card as a printable document. The document belongs to
   *  `PrintExport` (the app's single print owner), so this only hands it the
   *  payload and tells the reader when no print path is available. */
  function _exportCardPdf(id) {
    var rec = _cardById(id);
    if (!rec) return false;
    var steps = [];
    for (var i = 0; i < (rec.steps || []).length; i++) steps.push(_str(rec.steps[i]));
    var payload = {
      title: _str(rec.title),
      summary: _str(rec.summary),
      category: rec.category || '',
      steps: steps,
      urgent: _recordIsUrgent(rec)
    };
    var PE = (typeof window !== 'undefined') ? window.PrintExport : null;
    if (PE && typeof PE.openAdvicePdf === 'function') {
      try { if (PE.openAdvicePdf(payload) === true) return true; } catch (_) { /* fall through */ }
    }
    if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
      try { window.showToast(_t('travelHelper.card.pdfUnavailable', 'Print export is not available here')); } catch (_) {}
    }
    return false;
  }

  /** The `.tvh-view` a node belongs to (the condensed or the full density), or
   *  null. Used where a control and its target must come from ONE view: both
   *  views carry a copy of the section markup, so a panel-root lookup can
   *  answer with the other density. */
  function _viewOf(el) {
    var node = el;
    var guard = 0;
    while (node && guard++ < 50) {
      if (String(node.className == null ? '' : node.className).indexOf('tvh-view') >= 0) return node;
      if (typeof document !== 'undefined' && node === document) break;
      node = node.parentNode;
    }
    return null;
  }

  /** The rendered panel body the clicked node belongs to, or null. */
  function _findRoot(el) {
    var node = el;
    var guard = 0;
    while (node && guard++ < 50) {
      if (String(node.className == null ? '' : node.className).indexOf('tvh-wrap') >= 0) return node;
      if (typeof document !== 'undefined' && node === document) break;
      node = node.parentNode;
    }
    return null;
  }

  /** Each rendered view (condensed + full) inside the panel body. A root
   *  without them — a host that renders one hand-built body — is its own view. */
  function _viewsIn(root) {
    if (root && typeof root.querySelectorAll === 'function') {
      try {
        var views = root.querySelectorAll('.tvh-view');
        if (views && views.length) return views;
      } catch (_) { /* fall through to the root itself */ }
    }
    return [root];
  }

  /**
   * Repaint ONE view for the current category + search state: the pills carry
   * the selection (`aria-pressed` + `.active`), the cards carry visibility
   * (`.tvh-hidden` for the category, `.tvh-text-hidden` for the search — two
   * classes so the filters compose instead of overwriting each other), the note
   * carries `hidden`, and the clear button shows only while there is text.
   *
   * Toggling in place rather than re-rendering is deliberate: it keeps the row
   * instant, holds the scroll position, and leaves the keyboard focused on the
   * pill the user just pressed — none of which survives an innerHTML rewrite.
   * It is the same shape the shell's other filter chips use (CelestialOutlookPanel).
   */
  function _refreshView(view) {
    if (!view || typeof view.querySelectorAll !== 'function') return false;

    // The triage view is NOT part of the filtered list: its cards are answers,
    // not rows, and the filter state underneath it must not repaint them (a
    // category left selected from before the flow would hide the answer).
    if (String(view.className == null ? '' : view.className).indexOf('tvh-triage') >= 0) return false;

    var chips = view.querySelectorAll('.tvh-category');
    for (var c = 0; c < chips.length; c++) {
      var isActive = _attr(chips[c], 'data-category') === _activeCategory;
      _toggleClass(chips[c], 'active', isActive);
      if (typeof chips[c].setAttribute === 'function') {
        chips[c].setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    }

    // The issue chips and the urgency toggle paint their own selection the same
    // way the category pills do — the state is on the button, not only in the
    // list, or the row reads as dead (the defect the pills already fixed once).
    var issues = view.querySelectorAll('.tvh-issue');
    for (var q = 0; q < issues.length; q++) {
      var issueOn = _attr(issues[q], 'data-tvh-issue') === _activeIssue;
      _toggleClass(issues[q], 'active', issueOn);
      if (typeof issues[q].setAttribute === 'function') {
        issues[q].setAttribute('aria-pressed', issueOn ? 'true' : 'false');
      }
    }
    var urgent = view.querySelectorAll('.tvh-urgent');
    for (var u = 0; u < urgent.length; u++) {
      _toggleClass(urgent[u], 'active', !!_urgentOnly);
      if (typeof urgent[u].setAttribute === 'function') {
        urgent[u].setAttribute('aria-pressed', _urgentOnly ? 'true' : 'false');
      }
    }
    _paintContextPill(view);
    _paintActivityPills(view);
    // The second-tier disclosure: its count has to follow the filters it holds,
    // and it OPENS whenever one of them is on — a narrowing control hidden
    // behind a closed disclosure is a trap.
    var filterBar = (typeof view.querySelector === 'function') ? view.querySelector('.tvh-filter-bar') : null;
    if (filterBar) {
      var fCount = _filtersCount();
      var fOpen = !!_filtersExpanded || fCount > 0;
      _toggleClass(filterBar, 'tvh-filter-bar--open', fOpen);
      var fToggle = (typeof filterBar.querySelector === 'function')
        ? filterBar.querySelector('[data-tvh-filters-toggle]') : null;
      if (fToggle) {
        if (typeof fToggle.setAttribute === 'function') fToggle.setAttribute('aria-expanded', fOpen ? 'true' : 'false');
        var fBadge = (typeof fToggle.querySelector === 'function')
          ? fToggle.querySelector('.tvh-filters-count') : null;
        if (fBadge) { fBadge.textContent = ' \u00b7 ' + fCount; fBadge.hidden = fCount === 0; }
      }
    }

    // The digest view: re-render its list from the records the last render
    // drew. Toggling cannot work here — it lists at most DIGEST_CAP cards per
    // section, so when the filter selects a card the digest is not holding,
    // there is no node to un-hide and the view would show its old rows under a
    // newly selected pill. The container sits outside the pill row, so the
    // press that caused this keeps its focus.
    var digestList = (typeof view.querySelector === 'function') ? view.querySelector('.tvh-digest-list') : null;
    if (digestList && _lastData && 'innerHTML' in digestList) {
      // Rebuild the strip AND the rows: the strip names the filters that are
      // on, so a press that changes one has to repaint it in the same write.
      digestList.innerHTML = _renderDigestBody(_lastData, _activeCategory);
      return true;
    }

    var cards = view.querySelectorAll('.tvh-card');
    var visibleCards = 0;
    for (var i = 0; i < cards.length; i++) {
      var catHidden = _cardHidden(_activeCategory, _attr(cards[i], 'data-category'));
      // The haystack is on the card, so a click-only host (one that gives the
      // cards no data attribute) simply matches everything.
      var hay = String(_attr(cards[i], 'data-tvh-text') || '');
      var q = _searchNorm();
      var textHidden = !!q && hay.indexOf(q) < 0;
      var issueHidden = !_tagsMatchAttr(_attr(cards[i], 'data-tvh-tags'), _activeIssue);
      var urgentHidden = !!_urgentOnly && _attr(cards[i], 'data-tvh-urgent') === null;
      var activityHidden = !!_activeActivity
        && !_activityMatchAttr(_attr(cards[i], 'data-tvh-activity'), _activeActivity);
      _toggleClass(cards[i], _HIDDEN_CLASS, catHidden);
      _toggleClass(cards[i], _TEXT_HIDDEN_CLASS, textHidden);
      _toggleClass(cards[i], _ISSUE_HIDDEN_CLASS, issueHidden);
      _toggleClass(cards[i], _URGENT_HIDDEN_CLASS, urgentHidden);
      _toggleClass(cards[i], _ACTIVITY_HIDDEN_CLASS, activityHidden);
      if (!catHidden && !textHidden && !issueHidden && !urgentHidden && !activityHidden) visibleCards++;
    }

    // The emergency block's cap tracks the FILTER, not only the render: a
    // narrowed list is short by definition, so every matching safety card is
    // worth showing, and "Show all" has nothing left to do.
    var block = (typeof view.querySelector === 'function') ? view.querySelector('[data-tvh-emergency-block]') : null;
    if (block) {
      var filterOn = (_activeCategory !== 'all') || !!_searchNorm() || !!_activeIssue
        || !!_urgentOnly || !!_activeActivity;
      _toggleClass(block, 'tvh-emergency-block--capped', !filterOn && !_emergencyExpanded);
      var showAll = (typeof view.querySelector === 'function') ? view.querySelector('[data-tvh-show-all-emergency]') : null;
      if (showAll) showAll.hidden = filterOn || _emergencyExpanded;
    }

    var empty = (typeof view.querySelector === 'function') ? view.querySelector('.tvh-empty') : null;
    if (empty) empty.hidden = (visibleCards > 0);

    var clear = (typeof view.querySelector === 'function') ? view.querySelector('.tvh-search-clear') : null;
    if (clear) clear.hidden = !_searchNorm();

    return true;
  }

  /** Paint the advice-scope pill's active state from _tripScope, for the
   *  widget chrome and the sheet. It is a button row, not a card, so the
   *  class toggle path is the one that keeps scroll/focus in place. */
  function _paintContextPill(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return false;
    var on = !!_tripScope;
    var all = root.querySelectorAll('.tvh-context--all');
    var trip = root.querySelectorAll('.tvh-context--trip');
    for (var i = 0; i < all.length; i++) {
      var b = all[i];
      _toggleClass(b, 'active', !on);
      if (typeof b.setAttribute === 'function') b.setAttribute('aria-pressed', on ? 'false' : 'true');
    }
    for (var j = 0; j < trip.length; j++) {
      var t = trip[j];
      _toggleClass(t, 'active', on);
      if (typeof t.setAttribute === 'function') t.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    return true;
  }

  /** Switch the advice scope. The card SET changes — "All advice" carries
   *  records the trip's conditions excluded, so their nodes exist on one side of
   *  the switch and not the other — which an in-place visibility toggle cannot
   *  express. The body is rewritten around the new list and focus is moved to
   *  the pill that was pressed, so a keyboard press does not land on <body>. */
  function _applyContextScope(el, mode) {
    var next = (mode === 'trip');
    if (next === _tripScope) return true;
    _tripScope = next;
    var root = _findRoot(el);
    if (!root || typeof root.innerHTML === 'undefined') {
      // A host that renders the pill outside a panel body (the full widget's
      // chrome): paint the selection, and let its next render use the new scope.
      var host = el && el.parentNode;
      if (host) _paintContextPill(host);
      return true;
    }
    root.innerHTML = _renderPanelBodyFresh(_panelData());
    var pill = (typeof root.querySelector === 'function')
      ? root.querySelector(next ? '.tvh-context--trip' : '.tvh-context--all')
      : null;
    try { if (pill && typeof pill.focus === 'function') pill.focus(); } catch (_) { /* mock node */ }
    return true;
  }

  function _refreshAll(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return false;
    var views = _viewsIn(root);
    for (var i = 0; i < views.length; i++) _refreshView(views[i]);
    return true;
  }

  function _applyCategoryFilter(root, cat) {
    if (!root) return false;
    var next = cat || 'all';
    _activeCategory = next;
    // The issue row is scoped to the category, so a chip that reached the old
    // category may reach nothing in the new one. Release it FIRST: a filter
    // whose control is off screen is a filter the reader cannot see or undo
    // (`_normalizedIssue`, now category-aware). The activity row is scoped the
    // same way, so it follows the same rule — and it must be released BEFORE the
    // rewrite below, or the new row is rendered around a pill nothing reaches.
    var data = _lastData || _getContextAndItems();
    _normalizedIssue(data);
    _normalizedActivity(data);
    // Then the row itself: which chips exist depends on the category, so the
    // elements change and only a rewrite can express it.
    _rewriteChipRows(root, data, next);
    return _refreshAll(root);
  }

  function _applyTextFilter(root, query) {
    _searchRaw = query == null ? '' : String(query);
    return _refreshAll(root);
  }

  /** Press the given issue chip, or release it when it is already the selection
   *  (the same toggle shape the shell's filter chips use). '' clears the row. */
  function _applyIssueFilter(root, issueId) {
    var next = issueId == null ? '' : String(issueId);
    _activeIssue = (_activeIssue === next) ? '' : next;
    if (!root) return false;
    return _refreshAll(root);
  }

  function _applyUrgencyFilter(root) {
    _urgentOnly = !_urgentOnly;
    if (!root) return false;
    return _refreshAll(root);
  }

  /** Expand the rail sheet — the same `.fullscreen` class the shell's own ⛶
   *  toggle sets, so one click reaches the full view and the toggle button's
   *  own label state stays in step (the shell renders it from CSS). */
  function _openFullSheet() {
    try {
      var wrap = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
        ? document.querySelector('.rail-sheet-wrapper')
        : null;
      if (wrap && wrap.classList) wrap.classList.add('fullscreen');
    } catch (_) { /* no sheet in this host — the CTA is simply inert */ }
  }

  /**
   * Open ONE record from a digest row: expand the sheet, find that card in the
   * full list, uncap the emergency block if it is holding it, then scroll it into
   * view, mark it and move focus to it.
   *
   * The digest lists a CAPPED subset of the same, already-filtered records, so the
   * card the reader pressed is always in the full view's DOM — but it can be
   * inside the capped emergency block, where CSS hides it. Asking for the record
   * IS the reason to uncap it (`_emergencyExpanded` keeps it open for the next
   * repaint too), and scroll+focus means a keyboard reader lands on the row they
   * picked rather than at the top of a list they have to search again.
   */
  function _openDigestTarget(root, id) {
    if (!id) return false;
    _openFullSheet();
    var card = _fullCardFor(root, id);
    if (card) {
      var block = (typeof card.closest === 'function') ? card.closest('[data-tvh-emergency-block]') : null;
      if (block && block.classList) {
        _emergencyExpanded = true;
        block.classList.remove('tvh-emergency-block--capped');
      }
    }
    if (!card) return false;
    try {
      if (typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } catch (_) { /* host without layout — the mark + focus still land */ }
    if (card.classList) card.classList.add('tvh-card--target');
    try {
      if (typeof card.setAttribute === 'function') card.setAttribute('tabindex', '-1');
      if (typeof card.focus === 'function') card.focus({ preventScroll: true });
    } catch (_) { /* mock node */ }
    return true;
  }

  /** The card with this id inside the FULL pane (never the digest copy: that is
   *  the row being left). Null when the list does not hold it. */
  function _fullCardFor(root, id) {
    if (!root || typeof root.querySelectorAll !== 'function') return null;
    var full = (typeof root.querySelector === 'function') ? root.querySelector('.sheet-full-only') : null;
    if (!full || typeof full.querySelectorAll !== 'function') return null;
    var cards = full.querySelectorAll('.tvh-card') || [];
    for (var i = 0; i < cards.length; i++) {
      if (_attr(cards[i], 'data-tvh-id') === id) return cards[i];
    }
    return null;
  }

  /** Repaint the triage view in place after an answer changed the question.
   *
   *  ONE container, not the whole body: the reader's scroll position, the shell's
   *  condensed/full state and the record list underneath all survive, and focus
   *  moves to the view itself so the next question is announced (aria-live) and
   *  the keyboard is not dropped at the top of the document. */
  function _repaintTriage(root) {
    var data = _lastData || _getContextAndItems();
    var view = (root && typeof root.querySelector === 'function') ? root.querySelector('.tvh-triage') : null;
    if (view && 'innerHTML' in view) {
      view.innerHTML = _triageInnerHtml(data);
      try { if (typeof view.focus === 'function') view.focus(); } catch (_) { /* mock node */ }
      return true;
    }
    // Leaving the flow needs both views back, which is a whole-body render; it
    // writes the root's CHILDREN (not a nested .tvh-wrap) so the delegated
    // handler still resolves this node as the panel body.
    if (_triage === null && root && 'innerHTML' in root) {
      root.innerHTML = _renderPanelBody(data);
      return true;
    }
    return false;
  }

  /** One triage press: record the answer and repaint. An id the tree does not
   *  carry is IGNORED (fail closed) — it renders no question and matches no
   *  record, so it must not be able to advance the flow either. */
  function _triagePress(el) {
    var api = _triageApi();
    if (!api) return false;
    var root = _findRoot(el);
    var loc = _attr(el, 'data-tvh-triage-loc');
    var sym = _attr(el, 'data-tvh-triage-sym');
    var sev = _attr(el, 'data-tvh-triage-sev');
    var state = _triage || { location: '', symptom: '', severity: '' };

    if (loc !== null) {
      if (!api.triageLocation(loc)) return false;
      _triage = { location: loc, symptom: '', severity: '' };
    } else if (sym !== null) {
      var symptom = api.triageSymptom(state.location, sym);
      if (!symptom) return false;
      _triage = { location: state.location, symptom: sym, severity: '' };
    } else if (sev !== null) {
      var chosen = api.triageSymptom(state.location, state.symptom);
      if (!chosen || !chosen.severity || chosen.severity.indexOf(sev) < 0) return false;
      _triage = { location: state.location, symptom: state.symptom, severity: sev };
    } else {
      return false;
    }

    // No rendered root: remember the answer so the next render shows the right
    // step, rather than pretending to repaint something (same rule the category
    // pill applies).
    if (root) _repaintTriage(root);
    return true;
  }

  /** Start / leave the flow. The exit brings the list back with its filters
   *  exactly as they were: triage is a question asked ON TOP of the panel, never
   *  a replacement for the panel's own state. */
  function _triageToggle(open) {
    if (open) {
      if (!_triageApi()) return false;
      _triage = { location: '', symptom: '', severity: '' };
    } else {
      _triage = null;
    }
    var root = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
      ? document.querySelector('.tvh-wrap')
      : null;
    if (!root) return false;
    // Entering replaces the body too (the triage view is not one of the two
    // densities), so both directions write the root's children.
    var data = _lastData || _getContextAndItems();
    _lastData = data;
    if ('innerHTML' in root) {
      root.innerHTML = _triage ? _renderTriage(data) : _renderPanelBody(data);
      var view = typeof root.querySelector === 'function' ? root.querySelector('.tvh-triage') : null;
      try { if (view && typeof view.focus === 'function') view.focus(); } catch (_) { /* mock node */ }
      return true;
    }
    return false;
  }

  /** Back is a POP of the answer stack, computed from the same `_triageStep`
   *  the render uses — so "Back" can never land on a screen the flow cannot
   *  show. */
  function _triageBack() {
    var state = _triage;
    if (!state) return false;
    var step = _triageStep(state);
    if (step === 'result') {
      var api = _triageApi();
      var sym = api && api.triageSymptom(state.location, state.symptom);
      if (sym && sym.severity && sym.severity.length && state.severity) state.severity = '';
      else state.symptom = '';
    } else if (step === 'severity') {
      state.symptom = '';
      state.severity = '';
    } else if (step === 'symptom') {
      state.location = '';
      state.symptom = '';
      state.severity = '';
    } else {
      return false;
    }
    _triage = state;
    return true;
  }

  function _onDocumentClick(ev) {
    var el = (ev && ev.target) || null;

    // An open "…" menu closes on any click outside its own card tools. Keyed on
    // the TOOLS container rather than the menu, because pressing the trigger
    // again has to reach the toggle branch below (open → closed).
    var tools = el ? _closestByClass(el, 'tvh-actions') : null;
    var keepMenu = (tools && typeof tools.querySelector === 'function')
      ? tools.querySelector('.tvh-actions-menu') : null;
    _closeCardMenus(keepMenu);

    var guard = 0;
    while (el && guard++ < 50) {
      if (_attr(el, 'data-tvh-sos') !== null) { _runSos(); return; }

      // The card's own controls (see _cardToolsHtml / _stepsInnerHtml). Handled
      // before the filter branches: a card control is always inside a view, and
      // a filter branch would never claim it, but the order makes that explicit.
      if (_attr(el, 'data-tvh-actions-menu') !== null
          && String(el.className == null ? '' : el.className).indexOf('tvh-actions-btn') >= 0) {
        _toggleCardMenu(el);
        return;
      }
      if (_attr(el, 'data-tvh-card-toggle') !== null) {
        _toggleCardCollapse(el);
        return;
      }
      if (_attr(el, 'data-tvh-copy') !== null) {
        _copyCardText(_attr(el, 'data-tvh-copy'));
        _closeCardMenus(null);
        return;
      }
      if (_attr(el, 'data-tvh-pdf') !== null) {
        _exportCardPdf(_attr(el, 'data-tvh-pdf'));
        _closeCardMenus(null);
        return;
      }
      if (_attr(el, 'data-tvh-step') !== null) { _toggleStep(el); return; }

      if (_attr(el, 'data-tvh-open-full') !== null) { _openFullSheet(); return; }

      // A digest row jumps to the item it names (user request). Handled before the
      // generic card branches: the row IS the way in, and the walk already gave
      // the card's own controls (⋯, kit action) their turn first, so a press on
      // those never lands here.
      var digestTarget = _attr(el, 'data-tvh-digest-open');
      if (digestTarget !== null) { _openDigestTarget(_findRoot(el), digestTarget); return; }

      // The triage flow (spec §15.4). Its buttons carry their own `data-tvh-*`
      // hooks like every other control here, so they are answered by the ONE
      // delegated listener and survive the re-render that each answer triggers.
      if (_attr(el, 'data-tvh-triage-start') !== null) { _triageToggle(true); return; }
      if (_attr(el, 'data-tvh-triage-exit') !== null) { _triageToggle(false); return; }
      if (_attr(el, 'data-tvh-triage-back') !== null) {
        if (_triageBack()) _repaintTriage(_findRoot(el));
        return;
      }
      if (_attr(el, 'data-tvh-triage-loc') !== null ||
        _attr(el, 'data-tvh-triage-sym') !== null ||
        _attr(el, 'data-tvh-triage-sev') !== null) {
        _triagePress(el);
        return;
      }

      // The First Aid Kit's entry: open the kit's own modal (spec §5.5). It sits
      // INSIDE the walk-up loop for the same reason the closet action below does
      // — a node with a `data-*` hook only answers where the walk can see it.
      if (_attr(el, 'data-tvh-kit-open') !== null) {
        _openKitModal(_kitRecordFor(_lastData || _getContextAndItems()));
        return;
      }

      // The kit card's "Add to Closet" (see _kitActionHtml). It reads the
      // action's OWN attributes rather than an ancestor row — GP-6's
      // self-addressing pattern — because the kit is not a closet row and
      // has no group to inherit a category from. This branch has to sit INSIDE
      // the walk-up loop: it used to sit after it, where the walk had already
      // stepped past the button to <body>, so the action was dead twice over
      // (nothing rendered the attributes, and the check could never match).
      if (_attr(el, 'data-gp-action') === 'open-gear-closet') { _addKitToCloset(el); return; }

      if (_attr(el, 'data-tvh-search-clear') !== null) {
        var clearRoot = _findRoot(el);
        var input = (clearRoot && typeof clearRoot.querySelector === 'function')
          ? clearRoot.querySelector('.tvh-search')
          : null;
        if (input && 'value' in input) input.value = '';
        if (clearRoot) _applyTextFilter(clearRoot, '');
        // Hand focus back to the field the button just emptied (the button
        // itself may be hidden by the same click).
        try { if (input && typeof input.focus === 'function') input.focus(); } catch (_) {}
        return;
      }

      var issueId = _attr(el, 'data-tvh-issue');
      if (issueId !== null && String(el.className == null ? '' : el.className).indexOf('tvh-issue') >= 0) {
        var issueRoot = _findRoot(el);
        // No rendered root: remember the choice rather than pretending to
        // repaint something (same rule as the category pill below).
        if (issueRoot) _applyIssueFilter(issueRoot, issueId);
        else _activeIssue = (_activeIssue === issueId) ? '' : issueId;
        return;
      }

      if (_attr(el, 'data-tvh-urgent-only') !== null && String(el.className == null ? '' : el.className).indexOf('tvh-urgent') >= 0) {
        var urgentRoot = _findRoot(el);
        if (urgentRoot) _applyUrgencyFilter(urgentRoot);
        else _urgentOnly = !_urgentOnly;
        return;
      }

      var ctxMode = _attr(el, 'data-tvh-context');
      if (ctxMode !== null && String(el.className == null ? '' : el.className).indexOf('tvh-context') >= 0) {
        _applyContextScope(el, ctxMode);
        return;
      }

      if (_attr(el, 'data-tvh-filters-toggle') !== null
          && String(el.className == null ? '' : el.className).indexOf('tvh-filters-toggle') >= 0) {
        var barNode = _closestByClass(el, 'tvh-filter-bar');
        _filtersExpanded = !_filtersExpanded;
        if (barNode) _toggleClass(barNode, 'tvh-filter-bar--open', _filtersExpanded);
        if (typeof el.setAttribute === 'function') {
          el.setAttribute('aria-expanded', _filtersExpanded ? 'true' : 'false');
        }
        return;
      }

      if (_attr(el, 'data-tvh-show-all-emergency') !== null
          && String(el.className == null ? '' : el.className).indexOf('tvh-show-all') >= 0) {
        _emergencyExpanded = true;
        // The block inside the SAME view as the button. Both densities render
        // `[data-tvh-emergency-block]` (it is the section's card list), so a
        // lookup from the panel root would find the CONDENSED copy first and
        // uncap a block nobody is looking at — measured in the built app: the
        // class came off the hidden digest while the sheet stayed capped.
        var emView = _viewOf(el) || _findRoot(el);
        var emBlock = (emView && typeof emView.querySelector === 'function')
          ? emView.querySelector('[data-tvh-emergency-block]') : null;
        if (emBlock) _toggleClass(emBlock, 'tvh-emergency-block--capped', false);
        if (el && typeof el.hidden !== 'undefined') el.hidden = true;
        // Focus the first card the cap was withholding, so a keyboard reader is
        // moved to what they just revealed rather than dropped to <body>.
        var revealed = (emBlock && typeof emBlock.querySelectorAll === 'function')
          ? emBlock.querySelectorAll('.tvh-card') : null;
        var first = (revealed && revealed.length > FULL_EMERGENCY_CAP) ? revealed[FULL_EMERGENCY_CAP] : null;
        if (first) {
          if (typeof first.setAttribute === 'function') first.setAttribute('tabindex', '-1');
          try { if (typeof first.focus === 'function') first.focus(); } catch (_) { /* mock node */ }
        }
        return;
      }

      // The activity pill. Checked BEFORE the category branch because a pill is
      // a `<button>` and so is a category pill — the class test is what tells them
      // apart, and `tvh-activity` cannot be a prefix of `tvh-category` either way.
      var act = _attr(el, 'data-tvh-activity');
      if (act !== null && String(el.className == null ? '' : el.className).indexOf('tvh-activity') >= 0) {
        var actRoot = _findRoot(el);
        // No rendered root: remember the choice rather than pretending to
        // repaint something (same rule as the issue chip above).
        if (actRoot) _applyActivityFilter(actRoot, act);
        else _activeActivity = (act === _activeActivity) ? '' : String(act || '');
        return;
      }

      var cat = _attr(el, 'data-category');
      if (cat !== null && String(el.className == null ? '' : el.className).indexOf('tvh-category') >= 0) {
        var root = _findRoot(el);
        // No root means the node is not in a rendered panel — remember the
        // choice rather than pretending to repaint something.
        if (root) _applyCategoryFilter(root, cat);
        else _activeCategory = cat;
        return;
      }

      if (typeof document !== 'undefined' && el === document) break;
      el = el.parentNode;
    }
  }

  function _normGearMatchName(v) {
    return String(v || '').trim().toLowerCase();
  }

  function _readClosetItemsForKitEdit() {
    try {
      if (typeof window !== 'undefined' && window.gearClosetStore && typeof window.gearClosetStore.read === 'function') {
        var storeItems = window.gearClosetStore.read();
        if (Array.isArray(storeItems)) return storeItems;
      }
    } catch (_) { /* fall through */ }
    try {
      if (typeof window !== 'undefined' && Array.isArray(window.cachedGearItems)) return window.cachedGearItems;
    } catch (_) { /* fall through */ }
    try {
      if (typeof localStorage === 'undefined') return [];
      var raw = localStorage.getItem('td_gear_closet') || localStorage.getItem('trip_dialed_master_gear_cache') || '';
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) { return []; }
  }

  function _findExistingClosetItemForKit(name, category) {
    var needle = _normGearMatchName(name);
    if (!needle) return null;
    var catNeedle = _normGearMatchName(category);
    var items = _readClosetItemsForKitEdit();
    var fallback = null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || typeof it !== 'object') continue;
      var itName = _normGearMatchName(it.name || it.item || it.title);
      if (itName !== needle) continue;
      if (!catNeedle) return it;
      var itCat = _normGearMatchName(it.category || it.cat || '');
      if (itCat === catNeedle) return it;
      if (!fallback) fallback = it;
    }
    return fallback;
  }

  /** The First Aid Kit card's "Add to Closet", run from the delegated click
   *  listener above. If the same kit item already exists in the closet, open
   *  the canonical Edit dialog for it; otherwise open the canonical Add dialog
   *  in CREATE mode with the kit's name + category pre-filled (GearEditDialog's
   *  `globalShowAddGearModalWithPrefilledItem`, the seam GearPack uses for the
   *  same action) and fall back to the Gear Closet PANEL when dialogs are not
   *  available. */
  function _addKitToCloset(el) {
    var name = _attr(el, 'data-gp-add-closet-name');
    if (!name) return;
    var prefill = {
      name: name,
      category: _attr(el, 'data-gp-add-closet-cat') || 'Essentials',
      subcategory: _attr(el, 'data-gp-add-closet-sub') || ''
    };
    // The notes ARE the plan's contents: an empty Notes field on the filed item
    // is the plan thrown away (see _kitNotesText). Read from the render that
    // produced the button; the catalogue read is the fallback for a click that
    // somehow lands without one.
    var kitRec = _kitRecordFor(_lastData || {});
    if (!kitRec) {
      try { kitRec = _kitRecordFor(_getContextAndItems() || {}); } catch (_) { kitRec = null; }
    }
    // The kit's "what to bring" plan rides ONLY the kit's own action.
    //
    // This seam (`data-gp-action="open-gear-closet"` + `data-gp-add-closet-*`) is
    // shared by every "+ Add to Closet" button in the app, and the press carries
    // the ITEM it is for. Attaching the kit plan to whatever name arrived put the
    // first-aid contents in the Notes of a Headlamp create (user report: "when
    // adding a headlamp I get this in the notes … which belongs to the first aid
    // kit"). Compare names, so another item's create can never inherit the plan.
    var notes = '';
    var kitTarget = kitRec ? _kitTarget(kitRec) : null;
    if (kitTarget
      && String(kitTarget.name || '').trim().toLowerCase() === String(name).trim().toLowerCase()) {
      notes = _kitNotesText(kitRec);
    }
    if (notes) prefill.desc = notes;
    // The action can be pressed from INSIDE the kit modal (its own button) or
    // from the hero row. Either way the kit has been filed, so the kit's modal
    // closes first — two stacked dialogs, one of them already answered, is the
    // shape that leaves the reader unsure which one is live.
    _closeKitModal();
    try {
      var existing = _findExistingClosetItemForKit(prefill.name, prefill.category);
      if (existing && typeof window.globalShowEditGearModal === 'function') {
        window.globalShowEditGearModal(existing);
        return;
      }
      if (typeof window.globalShowAddGearModalWithPrefilledItem === 'function') {
        window.globalShowAddGearModalWithPrefilledItem(prefill);
        return;
      }
      if (typeof window.globalShowPanel === 'function') { window.globalShowPanel('gear-closet'); return; }
      // Neither seam: say so rather than swallowing the click (the SOS button's
      // honest-unavailable pattern).
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('travelHelper.panel.firstAidClosetUnavailable', 'Gear Closet unavailable in this view'), 'error');
      }
    } catch (_) { /* best-effort — never throw at the click site */ }
  }

  /** The kit's own modal record — the card the bridge composed for THIS trip.
   *  Null when the bridge is absent, which is the soft-dependency case: there is
   *  nothing to open and nothing to say. */
  function _kitRecordFor(data) {
    var cards = (data && data.firstAidKit && data.firstAidKit.cards) || [];
    return cards.length ? cards[0] : null;
  }

  function _closeKitModal() {
    try {
      if (typeof window.globalCloseSharedModal === 'function') window.globalCloseSharedModal(KIT_MODAL_ID);
    } catch (_) { /* already gone */ }
  }


  function _wireOnce() {
    if (_docWired) return;
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    _docWired = true;
    try { document.addEventListener('click', _onDocumentClick); } catch (_) { /* mock document */ }
    try { document.addEventListener('input', _onDocumentInput); } catch (_) { /* mock document */ }
  }
  function _onDocumentInput(ev) {
    var el = (ev && ev.target) || null;
    if (!el || _attr(el, 'data-tvh-search') === null) return;
    var root = _findRoot(el);
    // No rendered root: remember the query so the next render paints it.
    if (!root) { _searchRaw = String(el.value == null ? '' : el.value); return; }
    _applyTextFilter(root, el.value);
  }

  // ── Public seam ─────────────────────────────────────────────────────────
  // For a caller that selects a category programmatically (no inline handler
  // uses it any more): applies the filter to the panel body on screen.
  if (typeof window !== 'undefined') {
    window._travelHelperOnCategorySelect = function (cat) {
      var root = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
        ? document.querySelector('.tvh-wrap')
        : null;
      if (!root) { _activeCategory = cat || 'all'; return false; }
      return _applyCategoryFilter(root, cat);
    };

    window.TravelHelperPanel = TravelHelperPanel;
    // ONE door to the kit modal for surfaces OUTSIDE this panel — today the Trip
    // Dialer's first-aid recommendation (user request 2026-11). The modal, its
    // contents and its Add to Closet action stay this panel's; callers only ask
    // for it to open, and get false when the trip facts or a seam are missing so
    // they can fall back to opening the panel rather than pretending it opened.
    window.travelHelperOpenFirstAidKit = function () {
      try {
        var data = _getContextAndItems();
        var rec = _kitRecordFor(data);
        if (!rec) return false;
        return !!_openKitModal(rec);
      } catch (_) { return false; }
    };
    // ONE door to the triage flow for surfaces OUTSIDE this panel — today the
    // Trip Dialer's always-on "?" button (user request 2026-11). The
    // questionnaire, its answers and the advice are this panel's; a caller only
    // asks for the flow and gets the sheet revealed. Without this, every
    // surface that offers "I have a problem" would carry its own copy of "start
    // the triage, then mount the panel" — and they would drift apart on which
    // panel id to open.
    window.travelHelperRunTriage = function () {
      var opened = false;
      try { opened = TravelHelperPanel.runAction('triage') === true; } catch (_) { opened = false; }
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('travelHelper');
        } else if (typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('travelHelper');
        }
      } catch (_) { /* the inspector reports its own failures */ }
      return opened;
    };
    _wireOnce();
  }
})();
