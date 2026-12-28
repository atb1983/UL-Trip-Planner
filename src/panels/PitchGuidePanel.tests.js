/**
 * PitchGuidePanel.tests.js — Full Campsite Pitch Guide & Simulator Panel tests.
 * ==============================================================================
 *
 * Run: node src/panels/PitchGuidePanel.tests.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const panelPath = path.join(__dirname, 'PitchGuidePanel.mjs');
const cssPath = path.join(__dirname, 'PitchGuidePanel.css');
const panelSrc = fs.readFileSync(panelPath, 'utf8');
const cssSrc = fs.readFileSync(cssPath, 'utf8');
// Comment-stripped CSS: a rule assertion must read the RULE, not prose that names
// the property (this file's comments discuss exactly these values).
const cssBody = cssSrc.replace(/\/\*[\s\S]*?\*\//g, function (c) { return c.replace(/[^*]/g, ' '); });

function stripEsm(src) {
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

// 1. Static source checks
assert.match(panelSrc, /window\.PitchGuidePanel\s*=/, 'PitchGuidePanel attached to window');
assert.match(panelSrc, /mount:\s*pitchGuidePanelMount/, 'mount method exported on PitchGuidePanel');
assert.match(panelSrc, /unmount:\s*pitchGuidePanelUnmount/, 'unmount method exported on PitchGuidePanel');
assert.match(panelSrc, /refresh:\s*pitchGuidePanelRefresh/, 'refresh method exported on PitchGuidePanel');
assert.match(panelSrc, /_pgRenderShelterCad/, 'shelter CAD renderer present');
assert.match(panelSrc, /Lanshan 1 Pro/, 'Lanshan 1 Pro shelter model included');
assert.match(panelSrc, /SURFACE_SCENARIOS/, 'surface scenarios present');
assert.match(panelSrc, /rocky|grass|river|shale|dirt/, 'all 5 surface scenarios defined');
assert.match(panelSrc, /_pgSetTimeOfDay/, 'time-of-day engine present');
assert.match(panelSrc, /_pgAeroStatus/, 'aerodynamic scoring present');
assert.match(panelSrc, /_pgComputePitchScore/, 'canonical pitch scorer used');
assert.match(panelSrc, /window\.pitchGuideOpenFullPanel\s*=/, 'full-modal opener attached to window');
assert.match(panelSrc, /window\.pitchGuideCloseFullPanel\s*=/, 'full-modal closer attached to window');
assert.match(panelSrc, /pitchGuideOpenFullPanel\(slotEl, props\)/, 'pitchGuideOpenFullPanel defined');
assert.match(panelSrc, /tent\.setAttribute\('transform', 'translate\('\s*\+\s*anchor\.x/, 'tent rotation applied as an SVG transform attribute (pivots at anchor, not viewBox centre)');
assert.match(panelSrc, /tent\.style\.transform = ''/, 'stale inline tent transform cleared so CSS cannot override the attribute');
assert.match(panelSrc, /doorAnnot\.setAttribute\('transform'/, 'door annotation moves via SVG transform attribute');
assert.match(panelSrc, /doorAnnot\.style\.transform = ''/, 'stale inline door transform cleared');
assert.match(panelSrc, /windAnnot\.setAttribute\('transform'/, 'windward annotation moves via SVG transform attribute');
assert.match(panelSrc, /windAnnot\.style\.transform = ''/, 'stale inline windward transform cleared');

// Wind grading / live day+time read-out (user requests): one shared palette
// (WeatherGrades) and one resolver, so the canvas HUD and the compass agree.
assert.match(panelSrc, /function _pgWindColor/, 'wind severity grading present');
assert.match(panelSrc, /window\.WeatherGrades/, 'wind grading delegates to the canonical WeatherGrades bridge');
assert.match(panelSrc, /function _pgWindAt/, 'wind-at-a-moment resolver present');
assert.match(panelSrc, /function _pgUpdateWindHud/, 'live wind HUD updater present');
assert.match(panelSrc, /data-grad="wind"/, 'wind value carries the data-grad contract');
assert.match(panelSrc, /_pgUpdateWindHud\(slotEl\);/,
  'the time-of-day engine repaints the wind HUD (wind follows the selected hour)');

// Owned shelters + the canonical packed-state key + persisted selections.
assert.match(panelSrc, /function _pgOwnedShelters/, 'owned shelters read from the gear closet');
assert.match(panelSrc, /td_gear_checklist/, 'packed state read from the canonical checklist key');
assert.match(panelSrc, /function _pgDefaultShelterKey/, 'packed-first shelter default resolver present');
assert.match(panelSrc, /function _pgTripLocations/, 'trip locations enumerated for the picker');
assert.match(panelSrc, /td_pitch_guide_prefs/, 'selection prefs key present');
assert.match(panelSrc, /trip: _pgPrefsTripKey,\s*\n\s*surface: _activeSurface,\s*\n\s*shelter: _activeShelter,/,
  'the trip scope, surface and shelter are persisted');
assert.match(panelSrc, /layers: \{ wind: _showWindlines, sun: _showCelestial, hazards: _showHazards \},/,
  'the wind / celestial / hazard layer toggles are persisted');
assert.match(panelSrc, /shelterTouched: _pgShelterTouched,/,
  'whether the shelter was CHOSEN is persisted (the default must not read as a choice)');
assert.match(panelSrc, /sim: _showSimulator,\s*\n\s*shelterTouched: _pgShelterTouched,\s*\n\s*day: _activeDayIndex,\s*\n\s*time: _activeTimeOfDay,\s*\n\s*rotation: _activeRotation,\s*\n\s*location: _activeLocationId/,
  'every selection (sim / shelter / day / time / rotation / location) is persisted');

// 2. CSS checks
assert.match(cssSrc, /\.pg-full-modal/, 'full-screen modal class defined in CSS');
assert.match(cssSrc, /\.pg-panel-wrap/, 'wrapper class defined in CSS');
assert.match(cssSrc, /\.pg-sim-container/, 'simulator container class defined in CSS');
assert.match(cssSrc, /\.pg-canvas-svg/, 'canvas SVG class defined in CSS');
assert.match(cssSrc, /\.pg-hud-br/, 'staking HUD class defined in CSS');
assert.match(cssSrc, /\.pg-env-grid/, 'env grid class defined in CSS');
assert.match(cssSrc, /data-pg-surface/, 'surface scenario tints defined in CSS');

// The compact-drawer footer carries TWO CTAs, and they are separate controls:
// "Camp Checklist" and "Open full pitch guide" both render `.pg-open-full-cta`
// with the same border, fill and weight. The row had no `gap` at all, so the
// pair met edge to edge and read as ONE control split by a 2px seam (reported
// as "no separation"). The gap is therefore load-bearing rather than
// decoration — it is the only thing telling a reader where the left button
// ends — and `flex-wrap` is what keeps it when the labels stop fitting side by
// side, instead of the gap being the first property to give.
//
// The rule bodies are extracted rather than matched inline because a
// `[^}]*` scan cannot cross the CTA rule's own comment, which quotes a CSS
// declaration containing braces (`button { margin-top: 25px }`). Terminating on
// a newline-closing brace sidesteps that, and an empty capture means the rule
// is gone — which fails these assertions rather than passing them silently.
//
// The captured bodies are then COMMENT-STRIPPED, and that is not tidiness: each
// of these rules carries a comment explaining the property it is about, in
// prose that names the property. Asserted raw, `/min-width: 0/` was matching
// the sentence `min-width: 0 lets the button shrink…` inside the comment, so
// deleting the declaration left the pin green — a test that cannot fail. Every
// assertion below is about a DECLARATION, so it must not see prose.
const ctaDecls = (selector) => ((cssSrc.match(new RegExp(selector + '\\s*\\{([\\s\\S]*?)\\n\\}')) || [])[1] || '')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const ctaRowRule = ctaDecls('\\.pg-open-full-cta-row');
const ctaRule = ctaDecls('\\.pg-open-full-cta');
assert.ok(ctaRowRule !== '' && ctaRule !== '', 'the CTA row and CTA rules exist');
assert.match(ctaRowRule, /gap:\s*10px/,
  'the CTA row separates its two buttons with a real gap (borders alone cannot: both buttons share one style)');
assert.match(ctaRowRule, /flex-wrap:\s*wrap/,
  'and the row wraps to full-width buttons rather than squeezing the pair together');
assert.match(ctaRule, /flex:\s*1 1 160px/,
  'each CTA has a wrapping basis, so the long label is not crushed at narrow widths');
assert.match(ctaRule, /min-width:\s*0/,
  'a CTA can shrink below its content width instead of overflowing its own label');

// Canonical components (AGENTS.md §5.1/§5.2):
// - toolbar buttons reuse the canonical .ul-cta CTA primitive
// - range sliders are panel-scoped with a proper track/thumb + flex:1
// - every interactive control has a visible :focus-visible state
assert.match(cssSrc, /\.pg-tool-btn/, 'dense-toolbar sizing modifier defined');
assert.match(cssSrc, /\.time-slider/, 'time-of-day slider styled (flex:1 fills the bar)');
assert.match(cssSrc, /\.orient-range/, 'heading slider styled (flex:1 fills the strip)');
assert.match(cssSrc, /\.time-slider::-webkit-slider-thumb/, 'slider thumb styled');
assert.match(cssSrc, /\.pg-day-card:focus-visible/, 'day-card focus ring (native button)');
assert.match(cssSrc, /\.pg-accordion-head:focus-visible/, 'accordion head focus ring');
assert.match(cssSrc, /\.pg-overflow-item:focus-visible/, 'overflow item focus ring');
assert.match(cssSrc, /\.pg-time-overflow \.pg-tool-btn/, 'collapsed time menu trigger styled (Layers-like)');
assert.match(cssSrc, /\.pg-picker select:focus-visible/, 'picker select focus ring');
assert.match(cssSrc, /\.pg-hud-label/, 'HUD label typography class');
assert.match(cssSrc, /\.pg-aero-badge/, 'aero badge class (no inline styles)');
assert.match(cssSrc, /\.pg-hud-value\[data-grad="wind"\] \{[\s\S]{0,80}color: var\(--gx/, 'wind value graded through --gx');
assert.match(cssSrc, /\.pg-sim-collapsed \.pg-sim-body \{[\s\S]{0,60}display: none/, 'collapsed blueprint hides its body by class (one owner)');
// The collapse hide had a SECOND, dead owner: `.pg-sim-container.collapsed`
// .pg-sim-body — a selector that can never match, because the toggle writes
// `pg-sim-collapsed`, not `collapsed`. It read as a working rule, so the real
// owner could be "cleaned up" while the blueprint actually kept rendering its
// body. Comment-stripped: this file's own prose names the dead selector, and
// grepping the raw stylesheet matches that prose (as it did in the source file).
assert.strictEqual((cssBody.match(/pg-sim-container\.collapsed/g) || []).length, 0,
  'no dead .pg-sim-container.collapsed hide — the collapse class has ONE owner (pg-sim-collapsed)');
assert.match(cssSrc, /\.pg-slider-strip #pgBtnAutoAlign \{[\s\S]{0,80}margin-left: auto/, 'Auto-Align + Presets hug the right edge of the heading strip');

// The heading SLIDER owns the strip's free width (user request: "use the
// available width"). It did not: the range was capped at max-width 220px while
// the auto margin above absorbed the slack, so the built app showed a 150px
// slider in an 858px strip with a 297px hole beside it, and a 61px slider
// (a 360° control) on a narrow inspector.
const stripOrient = /\.pg-sim-container \.pg-slider-strip \.orient-range \{([^}]*)\}/.exec(cssBody);
assert.ok(!!stripOrient, 'the heading range has a strip-scoped rule');
assert.match(stripOrient[1], /flex:\s*1 1 200px/,
  'the heading slider GROWS to fill the strip (it is the only member that can absorb slack)');
assert.doesNotMatch(stripOrient[1], /max-width/,
  'the heading slider carries no max-width cap (the 220px cap is what stranded the free width)');
// nowrap is what crushed it to 61px on a tablet inspector: the fixed members
// (label + two tools) then leave the range whatever is left over.
const stripRule = /\.pg-sim-container \.pg-slider-strip \{([^}]*)\}/.exec(cssBody);
assert.ok(!!stripRule, 'the heading strip has a simulator-scoped rule');
assert.doesNotMatch(stripRule[1], /flex-wrap:\s*nowrap/,
  'the heading strip may wrap — nowrap crushed the slider to 61px on a narrow panel');
// …and the auto margin is kept on purpose: it measures 0 on the single row
// (the slider already took the slack) and is what right-justifies the tools
// when they wrap onto a line of their own.
assert.match(cssBody, /#pgBtnAutoAlign \{[^}]*margin-left: auto/,
  'Auto-Align keeps the auto margin: it right-justifies the tools on a wrapped line');
assert.match(cssSrc, /\.pg-shelter-badge \{/, 'owned/packed shelter badge styled');
// ONE owner for the badge: a second \.pg-shelter-badge rule silently wins on
// every shared property (two rules had already accumulated — one green/pill,
// one blue/square — so the intended style depended on file order).
assert.equal((cssSrc.match(/^\.pg-shelter-badge \{/gm) || []).length, 1,
  'the shelter badge has exactly one rule (no second owner to win on order)');
assert.equal((cssSrc.match(/^\.pg-shelter-badge--packed \{/gm) || []).length, 1,
  'the packed modifier has exactly one rule');
assert.match(cssSrc, /\.pg-sim-toggle:focus-visible/, 'blueprint toggle has a visible focus ring');


// The blueprint head is ONE row: the 20px compass icon leads, the title +
// subtitle stack beside it (user request: "we could save some height here …
// place the icon to the left and then the 2 texts to the right of the icon").
// The group was flex-direction: column, so the icon sat on its OWN line and
// the group measured 54px for a 34px text stack (head 154px; 134px after).
const simTitleGroup = /\.pg-sim-title-group \{([^}]*)\}/.exec(cssBody);
assert.ok(!!simTitleGroup, 'the blueprint title group has a rule');
assert.match(simTitleGroup[1], /flex-direction:\s*row/,
  'the icon and the texts are on ONE row (a column gave the icon its own line)');
assert.match(simTitleGroup[1], /align-items:\s*center/,
  'the icon is centred against the text stack, not top-aligned with the title');
assert.doesNotMatch(simTitleGroup[1], /flex-direction:\s*column/,
  'the title group is not a column (that is the line the saving came from)');
// The icon must actually LEAD in the markup, or the row reads title-then-icon.
assert.ok(panelSrc.indexOf('pg-sim-ico') < panelSrc.indexOf('pg-sim-title"'),
  'the icon is the group\'s FIRST child, so it leads the row');
// The dead .pg-sim-title-btn rules are gone: they styled a disclosure button
// wrapping this group, which no longer exists (the head holds the pickers, so
// the affordance is #pgBtnSimToggle, whose caret already has its own rule).
// A returned rule would be a silent second owner of the head layout + hover.
assert.doesNotMatch(cssSrc, /\.pg-sim-title-btn\s*[{,:]/,
  'no dead .pg-sim-title-btn rule came back (it has no element to style)');
assert.ok(!panelSrc.includes('pg-sim-title-btn'),
  'nothing emits .pg-sim-title-btn either');
assert.match(cssSrc, /prefers-reduced-motion: reduce[\s\S]*\.pg-sim-toggle,/, 'reduced-motion kills the blueprint toggle transition');
assert.ok(!/\.pg-day-title/.test(cssSrc) && !panelSrc.includes('pg-day-title'),
  'the per-card location title is retired (the ribbon states the location once)');
assert.ok(!/waterSub/.test(panelSrc), 'no water-recommendation data remains');

// EN + ES copy for every new string (AGENTS.md §5.5) — one dict entry line each,
// appearing exactly twice (English + Spanish).
const dictSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
['widget.pitch.location', 'widget.pitch.locationAria', 'widget.pitch.shelterOwned',
  'widget.pitch.shelterPacked', 'widget.pitch.shelterBadgeTitle', 'widget.pitch.kitOwned',
  'widget.pitch.sim.toggle', 'widget.pitch.sim.toggleShort'].forEach(function (key) {
  const hits = (dictSrc.match(new RegExp("'" + key.replace(/\./g, '\\.') + "':", 'g')) || []).length;
  assert.equal(hits, 2, key + ' has EN + ES entries (got ' + hits + ')');
});
assert.ok(!/'widget\.pitch\.surf\.[a-z]+\.waterSub'/.test(dictSrc),
  'water-recommendation copy removed from the dictionary (EN + ES)');

// Reduced motion covers the new transitions too (AGENTS.md §5.2)
assert.match(cssSrc, /prefers-reduced-motion: reduce[\s\S]*\.pg-day-card,/, 'reduced-motion kills day-card transition');

// Legacy _forms.css leak neutralization (AGENTS.md §5.2): the unscoped
// `input, select, button { padding:20px; margin-top:10px; width:100% }`
// + `button { margin-top:25px }` + global `select { height:48px }` rules
// in Styles.html push every un-reset control down / blow it up. The panel
// controls must self-neutralize.
// The selector-to-body gap may carry a comment, so tolerate it with [\s\S].
assert.match(cssSrc, /\.pg-picker select \{[\s\S]{0,400}margin: 0;[\s\S]{0,400}padding: 0(?:\s+[0-9a-z%]+)?;[\s\S]{0,400}width: auto;[\s\S]{0,400}height: auto;[\s\S]{0,400}line-height: normal;/, 'picker select neutralizes the 48px/full-width/padding leak');
assert.match(cssSrc, /appearance: none;/, 'picker select strips native arrow so it sits in the pill');
// The select is a tap target: it measured 15px tall (the legacy 48px-height
// neutralizer had taken the height with it). Comment-stripped, so the rule body
// is what answers and the note beside it cannot.
assert.match(cssBody, /\.pg-picker select \{[\s\S]{0,700}min-height: 32px;/,
  'the picker select keeps a 32px hit target (measured 15px)');
assert.match(cssBody, /\.pg-picker select:focus-visible \{/, 'the picker select has a visible focus ring');
assert.match(cssSrc, /\.time-slider,\s*\.orient-range \{[\s\S]{0,400}padding: 0;[\s\S]{0,400}border: none;[\s\S]{0,400}width: auto;/, 'sliders neutralize the padding/border/width leak (stay 6px)');
assert.match(cssSrc, /\.pg-time-overflow \.pg-tool-btn \{[\s\S]{0,300}margin: 0;/, 'time menu trigger neutralizes the button margin-top leak');
assert.match(cssSrc, /\.pg-sim-container \.pg-slider-strip \{[\s\S]{0,200}padding: 6px 10px;/, 'modal heading strip compacted for a single row');
assert.match(cssSrc, /\.pg-overflow-item \{[\s\S]{0,400}margin: 0;/, 'overflow items neutralize the button margin-top leak');

// 3. Execution checks with sandbox
const sandbox = {
  window: {
    atReadTripDraft: function () {
      return { origin: 'Mount Whitney High Camp', startDate: '2026-08-22', durationDays: 2 };
    },
    __tdWeatherService: {
      getWeatherData: function () {
        return {
          current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 },
          days: [
            { current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 } },
            { current: { wind: 36, windDeg: 340, gust: 48, temp: 1, rain: 10 } }
          ]
        };
      }
    },
    globalRightInspector: {
      registerPanel: function (id, p) {
        sandbox.window._registeredPanel = { id, p };
      }
    }
  },
  console: console,
  document: {},
  Date: Date
};

vm.createContext(sandbox);
vm.runInContext(stripEsm(panelSrc), sandbox);

assert.ok(sandbox.window.PitchGuidePanel, 'PitchGuidePanel exists on window in sandbox');
assert.equal(typeof sandbox.window.PitchGuidePanel.mount, 'function', 'mount is a function');
assert.equal(typeof sandbox.window.PitchGuidePanel.unmount, 'function', 'unmount is a function');

// Test getContent / HTML structure
const html = sandbox.window.PitchGuidePanel.getContent();
assert.ok(html.includes('Interactive Campsite Blueprint'), 'HTML includes Interactive Campsite Blueprint');
assert.ok(html.includes('pg-day-card'), 'HTML includes multiday cards');
assert.ok(html.includes('pgShelterSelect'), 'HTML includes shelter picker');
assert.ok(html.includes('pgSurfaceSelect'), 'HTML includes surface scenario picker');
assert.ok(html.includes('Rocky Terrain'), 'HTML includes Rocky Terrain surface option');
assert.ok(html.includes('Exposed Dirt'), 'HTML includes Exposed Dirt surface option');
assert.ok(html.includes('pgTimeSlider'), 'HTML includes time-of-day slider');
assert.ok(html.includes('pgLayersDropdown'), 'HTML includes Layers overflow menu');
assert.ok(html.includes('pgPresetDropdown'), 'HTML includes Presets overflow menu');
assert.ok(html.includes('pgBtnTimeOverflow'), 'time presets collapse behind an overflow trigger');
assert.ok(html.includes('pgTimeDropdown'), 'HTML includes the time-of-day overflow menu');
assert.ok(!html.includes('class="pg-time-preset"'), 'time preset chips replaced by the overflow menu');
// A native <option> can carry text only, so the labels are plain and the one
// stroke mark for each control sits on its LABEL instead. (The emoji that
// used to prefix every option rendered as a font glyph and was not an icon.)
assert.ok(html.includes('>Rocky Terrain</option>'), 'surface options are plain labels');
assert.ok(html.includes('>Normal Tent (Lanshan 1 Pro) · 740g</option>'), 'shelter options are plain labels too');
assert.ok(!html.includes('🪨 ') && !html.includes('⛺ Normal Tent'), 'no emoji marker is left in an option label');
// Source-level: the sandbox runs without the UiKit registry, so the rendered
// HTML legitimately has no SVG there. The contract is that each picker label
// goes through the shared helper with a stroke mark.
assert.match(panelSrc, /class="pg-picker-label">' \+ _pgIconSpan\('svg(?:Pin|Camp|Mountain)', ''\)/,
  'the picker LABEL carries the stroke icon (a native option cannot hold one)');
assert.ok(html.includes('pgStakingHud'), 'HTML includes staking HUD');
assert.ok(html.includes('pg-env-grid'), 'HTML includes env grid');
// The site/sky cards are reference, not the headline: they live behind a
// third accordion that starts collapsed, and the simulator's mockup subtitle
// ("vector map · clean labels · lighting") is gone.
assert.ok(html.includes('id="pgAccContext"') && html.includes('aria-controls="pgAccContext"'),
  'site & sky context is its own collapsible section');
assert.ok(/id="pgHeadContext"[^>]*aria-expanded="false"/.test(html),
  'the context section starts collapsed');
assert.ok(!html.includes('pg-sim-sub'), 'the simulator subtitle copy is gone');

// Canonical components in the HTML:
// - day cards are native <button>s (keyboard a11y, AGENTS.md §5.2)
// - accordion heads are native <button>s with aria-controls
// - toolbar buttons use the canonical .ul-cta primitive
assert.ok(html.includes('pg-timeline-layout td-side-drawer-layout td-side-drawer-layout--right'), 'timeline sits in a canonical right SideDrawer layout');
assert.ok(html.includes('td-side-drawer pg-timeline-drawer'), 'timeline drawer uses canonical drawer class');
assert.ok(html.includes('data-pg-timeline-toggle') && html.includes('td-side-drawer__toggle'), 'timeline drawer has the canonical toggle');
assert.ok(html.includes('id="pgTimelineBody"') && html.includes('td-side-drawer__body'), 'timeline body uses canonical body class');
assert.ok(html.includes('pg-ribbon-head') && html.includes('pg-ribbon-loc'), 'location header stays inside the drawer head');
assert.ok(html.includes('<button type="button" class="pg-day-card'), 'day cards are native buttons');
assert.ok(html.includes('aria-pressed="true"'), 'day card carries aria-pressed state');
assert.ok(html.includes('class="pg-accordion-head"'), 'accordion head is a native button');
assert.ok(html.includes('aria-controls="pgAccTactical"'), 'accordion head has aria-controls');
// Advice count moved out of the body into the head, right of the title
// (user request): Tactical head → title → count chip → caret, before body.
const accOpen = html.indexOf('id="pgAccTactical"');
const headStart = html.indexOf('id="pgHeadTactical"', accOpen);
const titleIdx = html.indexOf('pg-accordion-title', headStart);
const countIdx = html.indexOf('pgAdviceCount', titleIdx);
const bodyIdx = html.indexOf('pg-accordion-body', headStart);
assert.ok(titleIdx !== -1 && countIdx > titleIdx && countIdx < bodyIdx,
  'advice count sits in the accordion head, right of the title');
assert.ok(html.includes('ul-cta ul-cta--sm pg-tool-btn'), 'Layers/Presets use canonical .ul-cta');
assert.ok(html.includes('ul-cta ul-cta--primary ul-cta--sm'), 'Auto-Align uses canonical primary .ul-cta');

// Missing live weather must not expose the mockup's campsite/scoring data.
const liveWeatherService = sandbox.window.__tdWeatherService;
sandbox.window.__tdWeatherService = { getWeatherData: function () { return null; } };
const noWeatherHtml = sandbox.window.PitchGuidePanel.getContent();
assert.ok(noWeatherHtml.includes('Live pitch conditions unavailable'), 'no-weather state explains missing live conditions');
assert.ok(!noWeatherHtml.includes('pg-day-card'), 'no-weather state omits fabricated itinerary cards');
assert.ok(!noWeatherHtml.includes('Interactive Campsite Blueprint'), 'no-weather state omits fabricated simulator markup');
sandbox.window.__tdWeatherService = liveWeatherService;

// Surface scenario data: each scenario has anchor, groundType, env, advice
assert.match(panelSrc, /anchor:\s*\{\s*x:\s*300,\s*y:\s*320\s*\}/, 'river scenario has its own shelter anchor');
assert.match(panelSrc, /dirt:\s*\{/, 'dirt scenario defined');

// Mount test with mock slot
let innerHTML = '';
const mockSlot = {
  get innerHTML() { return innerHTML; },
  set innerHTML(v) { innerHTML = v; },
  querySelectorAll: function () { return []; },
  querySelector: function () { return null; }
};

sandbox.window.PitchGuidePanel.mount(mockSlot);
assert.ok(innerHTML.length > 100, 'mount populated slot with markup');
assert.ok(innerHTML.includes('pgBtnAutoAlign'), 'Auto-Align button mounted');
assert.ok(innerHTML.includes('pgAngleSlider'), 'rotation slider mounted');
assert.ok(innerHTML.includes('pgTimeSlider'), 'time slider mounted');

sandbox.window.PitchGuidePanel.unmount(mockSlot);
assert.equal(innerHTML, '', 'unmount cleared the slot');

// Full-modal opener: guards against a bare document (no body) — returns
// false instead of throwing (mirrors the Gear Pack modal contract).
assert.equal(sandbox.window.pitchGuideOpenFullPanel(null, {}), false,
  'pitchGuideOpenFullPanel returns false without a real DOM');
assert.equal(typeof sandbox.window.pitchGuideCloseFullPanel, 'function',
  'pitchGuideCloseFullPanel is a function (safe no-op without a DOM)');
sandbox.window.pitchGuideCloseFullPanel(); // must not throw

// ── Regression: full panel must read the AT live bridge + the REAL trip
// origin (user report: panel showed dummy data while the Forecast widget
// showed live). The panel must (a) route through window.atWxService() so a
// legacy mock service left on the raw seam is reclaimed, and (b) fall back
// to the raw designer draft origin when the strict atReadTripDraft gate
// fails (designer auto-save is a no-op) instead of the unresolvable
// 'Current Location'.
let legacySeamReads = 0;
const bridgeCalls = [];
const bridgeService = {
  getWeatherData: function (origin, refresh, mode) {
    bridgeCalls.push({ origin: origin, mode: mode });
    return {
      current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 },
      days: [
        { current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 } },
        { current: { wind: 36, windDeg: 340, gust: 48, temp: 1, rain: 10 } },
      ],
    };
  },
};
const regSandbox = {
  window: {
    atReadTripDraft: function () { return null; }, // strict gate fails
    atWxService: function () { return bridgeService; },
    // A legacy mock-serving service left on the raw seam — must NOT be read.
    __tdWeatherService: {
      getWeatherData: function () { legacySeamReads++; return null; },
    },
    WeatherInteractor: undefined,
    localStorage: {
      getItem: function (k) {
        return k === 'td_shell_designer_draft'
          ? JSON.stringify({ origin: 'Real Origin', startDate: '2026-08-22' })
          : null;
      },
    },
    globalRightInspector: { registerPanel: function () {} },
  },
  console: console,
  document: {},
  Date: Date,
};
vm.createContext(regSandbox);
vm.runInContext(stripEsm(panelSrc), regSandbox);
const regHtml = regSandbox.window.PitchGuidePanel.getContent();
assert.ok(bridgeCalls.length === 1 && bridgeCalls[0].origin === 'Real Origin',
  'panel routes through atWxService() with the REAL draft origin (got ' + JSON.stringify(bridgeCalls) + ')');
assert.ok(legacySeamReads === 0,
  'stomped legacy seam on window.__tdWeatherService is never read (atWxService reclaims)');
assert.ok(regHtml.includes('pg-day-card'), 'live bridge data renders itinerary cards');
assert.ok(regHtml.includes('Real Origin'), 'day rows carry the real camp origin');

// Derived analysis & honesty cleanup (audit): factors + tactical advice are
// always estimated from the live conditions (never empty/canned), the two
// honesty notes render, and the blueprint no longer asserts fabricated
// elevation or moon data.
assert.ok(regHtml.includes('pg-factor-row'), 'live panel derives the 6 quality factors');
assert.ok(regHtml.includes('pg-factors-note'), 'the panel carries the estimates note');
// ONE honesty note, not two: the scenario paragraph at the foot of the panel
// restated the same claim the factors note already makes.
assert.ok(!regHtml.includes('pg-sim-note'), 'the duplicated scenario-honesty paragraph is gone');
assert.strictEqual((regHtml.match(/planning guidance, not a site survey/g) || []).length, 1,
  'the "not a site survey" claim is stated once');
assert.ok(regHtml.includes('role="img"') && regHtml.includes('aria-label="Campsite blueprint'),
  'blueprint svg exposes an accessible summary');
assert.ok(!regHtml.includes('2,420m') && !regHtml.includes('2,430m') && !regHtml.includes('2,410m'),
  'blueprint no longer prints fabricated elevations');
assert.ok(!regHtml.includes('SE (135°)'), 'no fabricated moon azimuth in the celestial HUD');
assert.ok(regHtml.includes('pg-advice-item'), 'derived tactical advice renders in live mode');

// ── Regression: itinerary respects the TRIP WINDOW + lunar seam (parity
// with the compact Pitch widget/drawer). A 1-day trip must render exactly
// one itinerary day even when the provider returns a longer horizon, and
// the AT lunar seam must populate the moon card/HUD with the real phase.
let winCalls = 0;
const winService = {
  getWeatherData: function () {
    return {
      current: { dt: 1780000000, wind: 10, temp: 5, rain: 0 },
      days: [
        { dt: 1780000000, current: { wind: 30, windDeg: 340, gust: 46, temp: 2, rain: 10 }, hourly: [] },
        { dt: 1780086400, current: { wind: 12, windDeg: 200, gust: 16, temp: 8, rain: 0 } },
      ],
    };
  },
};
const winSandbox = {
  window: {
    atReadTripDraft: function () { return { origin: 'Camp Site', startDate: '2026-08-22T12:00', durationDays: 1 }; },
    atWxService: function () { return winService; },
    atTripWindowDays: function (days, draft) {
      winCalls++;
      return (draft && draft.durationDays === 1) ? [days[0]] : days; // simulate a 1-day window
    },
    atComputeLunarPhase: function () { return { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 }; },
    localStorage: { getItem: function () { return null; } },
    globalRightInspector: { registerPanel: function () {} },
  },
  console: console,
  document: {},
  Date: Date,
};
vm.createContext(winSandbox);
vm.runInContext(stripEsm(panelSrc), winSandbox);
const winHtml = winSandbox.window.PitchGuidePanel.getContent();
assert.ok(winCalls > 0, 'itinerary scopes the forecast through atTripWindowDays');
assert.equal((winHtml.match(/pg-day-card/g) || []).length, 1,
  '1-day trip renders exactly one itinerary day');
assert.ok(winHtml.includes('Full Moon 98%'), 'lunar seam populates the moon card/HUD with the real phase');
assert.ok(winHtml.includes('pg-factor-row'), 'windowed live data still derives factors');

// ── Regression: scenario content + panel copy localize to Spanish ──
const esDict = {
  'widget.pitch.day': 'Día {n}',
  'widget.pitch.tipsCount': '{n} CONSEJOS',
  'widget.pitch.surf.rocky.label': 'Terreno rocoso',
  'widget.pitch.surf.rocky.ground': 'Granito / grava · estacas con buen agarre',
  'widget.pitch.surf.rocky.water': 'Arroyo estacional cerca',
  'widget.pitch.surf.rocky.tip1': 'Anclajes roca tipo deadman',
  'widget.pitch.canvasAria': 'Plano del campamento: escenario {surface}. {wind}Rumbo de la tienda: {deg} grados.',
  'widget.pitch.canvasAriaWind': 'Viento {dir} {speed}, ráfagas {gust}. ',
  'widget.pitch.moon.last': 'Cuarto menguante',
  'widget.pitch.night.wind': 'Viento',
  'widget.pitch.night.gusts': 'Ráfagas',
  'widget.pitch.night.temp': 'Temp',
  'widget.pitch.night.rain': 'Lluvia',
  'widget.pitch.night.daySum': 'Resumen del día',
  'widget.pitch.night.campAt': 'Acampada {t}',
  'widget.pitch.night.morning': 'Amanecer {t}',
  'widget.pitch.night.moonLabel': 'Luna · {m}',
};
const esService = {
  getWeatherData: function () {
    return {
      current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 },
      days: [{ current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 } }],
    };
  },
};
const esSandbox = {
  window: {
    atReadTripDraft: function () { return { origin: 'Real Origin', startDate: '2026-08-22T12:00', durationDays: 1 }; },
    atWxService: function () { return esService; },
    atComputeLunarPhase: function () { return { phaseName: 'Last Quarter', illumination: 46 }; },
    globalT: function (k) { return esDict[k]; },
    globalRightInspector: { registerPanel: function () {} },
  },
  console: console,
  document: {},
  Date: Date,
};
vm.createContext(esSandbox);
vm.runInContext(stripEsm(panelSrc), esSandbox);
const esHtml = esSandbox.window.PitchGuidePanel.getContent();
assert.ok(esHtml.includes('>Terreno rocoso</option>'), 'surface option label localized (Terreno rocoso)');
assert.ok(esHtml.includes('Día 1'), 'itinerary day label localized (Día 1)');
assert.ok(esHtml.includes('Arroyo estacional cerca'), 'env water value localized');
// Water recommendation RETIRED (user request): the card states proximity only.
assert.ok(!/pgEnvWaterSub/.test(esHtml) && !panelSrc.includes('waterSub'),
  'no water recommendation line remains (card states proximity only)');
assert.ok(esHtml.includes('Granito / grava'), 'staking ground pill localized');
assert.ok(esHtml.includes('Anclajes roca tipo deadman'), 'scenario tactical tip localized');
assert.ok(esHtml.includes('CONSEJOS'), 'advice count localized');
assert.ok(esHtml.includes('Plano del campamento: escenario Terreno rocoso.'), 'blueprint aria summary localized');
assert.ok(esHtml.includes('Cuarto menguante 46%') && !esHtml.includes('Last Quarter'),
  'moon phase name localized (Cuarto menguante, not Last Quarter)');
assert.ok(esHtml.includes('Resumen del día') && esHtml.includes('pg-night-chip'),
  'day card shows the night block with a labeled time tag');
assert.ok(esHtml.includes('Viento') && esHtml.includes('Lluvia') && esHtml.includes('Temp'),
  'night chips spell out what the icons mean (Wind/Temp/Rain localized)');
assert.ok(esHtml.includes('74/100'), 'itinerary pill aggregates the six quality metrics (74/100, got ' +
  (esHtml.match(/pg-day-score[^>]*>([\d]+)\/100/) || ['', '?'])[1] + ')');
const fv = [];
let fm;
const fmRe = /pg-factor-val">(\d+)%</g;
while ((fm = fmRe.exec(esHtml)) !== null) fv.push(Number(fm[1]));
// SEVEN bars since the chosen SHELTER became a factor of its own (the six
// site/weather ones plus Shelter Adequacy). The pill is the average of all
// of them, so the contract still holds — it is simply over seven now.
assert.ok(fv.length === 7, 'seven factor bars rendered (' + fv.join(',') + ')');
const fAvg = Math.round(fv.reduce((a, b) => a + b, 0) / fv.length);
assert.ok(fAvg === 74, 'factor bars average equals the pill (74, got ' + fAvg + ')');

// ── Regression: tick-season sub-line in the Bug Activity env card ──
// The card must mirror the trip insight gate (Mar–Oct by the TRIP start
// month, camp temp unknown or > 4°C): a warm August night shows the 🕷️
// line, but a January trip and a cold (≤4°C) in-season night must not
// claim ticks. Copy reuses the trip insight's own keys (EN fallback when
// no locale dict is wired).
const tickEs = {
  'widget.insights.adv.tickSeason': 'La temporada de garrapatas está activa',
  'widget.insights.adv.tickSeasonSub': 'Haz revisiones corporales periódicas. Trata la ropa con permetrina si pasas por matorrales o hierba alta.',
};
function runTickSandbox(startDate, temp, dict) {
  const svc = {
    getWeatherData: function () {
      return {
        current: { wind: 8, windDeg: 200, temp: temp, rain: 0 },
        days: [{ current: { wind: 8, windDeg: 200, temp: temp, rain: 0 } }],
      };
    },
  };
  const sb = {
    window: {
      atReadTripDraft: function () { return { origin: 'Real Origin', startDate: startDate, durationDays: 1 }; },
      atWxService: function () { return svc; },
      globalT: function (k) { return (dict && dict[k]) || null; },
      globalRightInspector: { registerPanel: function () {} },
    },
    console: console,
    document: {},
    Date: Date,
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb.window.PitchGuidePanel.getContent();
}
const tickOn = runTickSandbox('2026-08-22T12:00', 18, tickEs);
assert.ok(tickOn.includes('pg-env-sub--tick'), 'warm August night renders the tick-season sub-line');
assert.ok(tickOn.includes('La temporada de garrapatas está activa'), 'tick title reuses the trip insight copy (Spanish)');
assert.ok(tickOn.includes('Haz revisiones corporales periódicas'), 'tick advice localized (Spanish)');
const bugRow = (tickOn.match(/id="pgEnvBugs"[^>]*>([\s\S]*?)<\/div>/) || ['', ''])[1];
assert.ok(bugRow.includes('<svg') && !/[\u{1F300}-\u{1FAFF}]/u.test(bugRow),
  'the bug row draws a stroke mark, not an emoji (got ' + bugRow.slice(0, 90) + ')');
assert.ok(!runTickSandbox('2026-01-15T12:00', 18, tickEs).includes('pg-env-sub--tick'),
  'January trip never claims tick season');
assert.ok(!runTickSandbox('2026-08-22T12:00', 2, tickEs).includes('pg-env-sub--tick'),
  'cold (≤4°C) in-season night suppresses the tick line');
const tickEn = runTickSandbox('2026-06-10T12:00', 22, null);
assert.ok(tickEn.includes('pg-env-sub--tick') && tickEn.includes('Tick season is active'),
  'EN fallback copy when no locale dict is wired');

// ── Regression: overnight-low chip in the timeline night block ──
// The day card's night block must surface the coldest forecast hour from
// that day's sunset through the NEXT day's sunrise (the night you sleep in
// the tent), taken from real hourly rows — never fabricated. Sandbox feeds
// two windowed days with hourly rows; day-0 evening cools 12→8°C and
// day-1 pre-dawn drops to 2°C at 05:00, so the chip must read 2°C · 05:00.
function runLowSandbox(dict) {
  const base = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  const h = (day, hour) => base + day * 86400 + hour * 3600;
  const svc = {
    getWeatherData: function () {
      return {
        current: { wind: 8, windDeg: 200, temp: 14, rain: 0 },
        days: [
          {
            current: { wind: 8, windDeg: 200, temp: 12, rain: 0 },
            sunrise: '06:00',
            sunset: '20:00',
            hourly: [
              { dt: h(0, 20), temp: 12 },
              { dt: h(0, 21), temp: 11 },
              { dt: h(0, 22), temp: 10 },
              { dt: h(0, 23), temp: 8 }
            ]
          },
          {
            current: { wind: 6, windDeg: 200, temp: 4, rain: 0 },
            sunrise: '06:00',
            sunset: '20:30',
            hourly: [
              { dt: h(1, 0), temp: 6 },
              { dt: h(1, 1), temp: 5 },
              { dt: h(1, 2), temp: 4 },
              { dt: h(1, 3), temp: 3 },
              { dt: h(1, 4), temp: 2.2 },
              { dt: h(1, 5), temp: 2 },
              { dt: h(1, 6), temp: 3 }
            ]
          }
        ]
      };
    }
  };
  const sb = {
    window: {
      atReadTripDraft: function () { return { origin: 'Real Origin', startDate: '2026-08-22T12:00', durationDays: 2 }; },
      atWxService: function () { return svc; },
      globalT: function (k) { return (dict && dict[k]) || null; },
      globalRightInspector: { registerPanel: function () {} },
    },
    console: console,
    document: {},
    Date: Date,
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb.window.PitchGuidePanel.getContent();
}
const lowEs = {
  'widget.pitch.night.tonight': 'Esta noche',
  'widget.pitch.night.tomorrow': 'Mañana',
  'widget.pitch.night.morningWord': '{d} · Amanecer {t}',
  'widget.pitch.night.lowTagOn': 'Mínimo nocturno · {d}',
  'widget.pitch.night.morningOn': 'Día siguiente · {d} · Amanecer {t}',
  'widget.pitch.day': 'Día {n}',
  'widget.pitch.night.campAt': 'Acampada {t}',
  'widget.pitch.night.morning': 'Amanecer {t}',
  'widget.pitch.night.wind': 'Viento',
  'widget.pitch.night.gusts': 'Ráfagas',
  'widget.pitch.night.temp': 'Temp',
  'widget.pitch.night.rain': 'Lluvia',
  'widget.pitch.night.daySum': 'Resumen del día',
  'widget.pitch.night.moonLabel': 'Luna · {m}',
};
const lowEsHtml = runLowSandbox(lowEs);
assert.ok(lowEsHtml.includes('pg-night-chip--low'), 'overnight-low chip rendered when hourly rows cover the window');
assert.ok(lowEsHtml.includes('Mínimo nocturno'), 'overnight-low tag localized (Mínimo nocturno)');
assert.ok(lowEsHtml.includes('2°C · 05:00'), 'chip shows the coldest pre-dawn hour of the real forecast (2°C at 05:00, got ' +
  (lowEsHtml.match(/pg-night-chip--low[^>]*>([^<]*)/) || ['', '?'])[1] + ')');
assert.ok(!lowEsHtml.includes('8°C · 23:00'), 'chip does not show the evening-cool low over the full night window');
const lowEnHtml = runLowSandbox(null);
assert.ok(lowEnHtml.includes('Overnight low') && lowEnHtml.includes('2°C · 05:00'),
  'EN fallback for the overnight-low chip');

// ── Regression: every selection is preserved, the shelter picker carries the
// user's OWN closet shelters (badged, the packed one default), the location
// picker appears for a multi-location trip, the blueprint collapses, and the
// wind HUD reads the SELECTED day + hour through the canonical palette.
//
// These sandboxes give the panel a small DOM of stubs so the LIVE updates are
// observable (mount + the time-of-day engine repaint those nodes).
function elStub() {
  var el = {
    textContent: '',
    value: '',
    _style: {},
    attrs: {},
    classList: { toggle: function () {}, add: function () {}, remove: function () {} },
    addEventListener: function () {},
    setAttribute: function (k, v) { this.attrs[k] = v; },
    getAttribute: function (k) { return this.attrs[k]; },
    style: null
  };
  el.style = { setProperty: function (k, v) { el._style[k] = v; }, transform: '' };
  return el;
}
function slotWithDom() {
  var els = {
    '#pgHudWind': elStub(),
    '#pgHudLoc': elStub(),
    '#pgCompassArrow': elStub(),
    '.pg-canvas-svg': elStub()
  };
  var slot = {
    _html: '',
    _els: els,
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; },
    querySelector: function (sel) { return els[sel] || null; },
    querySelectorAll: function () { return []; }
  };
  return slot;
}

function buildSelectionSandbox(prefs, draft, closet) {
  var base = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  var h = function (day, hour) { return base + day * 86400 + hour * 3600; };
  var store = {
    'td_pitch_guide_prefs': JSON.stringify(prefs),
    'td_gear_closet': JSON.stringify(closet || [
      { name: 'Zpacks Duplex', category: 'Shelter', weight: 560, weightType: 'carry' },
      { name: 'Copper Spur 2', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Tent', weight: 1400 }
    ]),
    'td_gear_checklist': JSON.stringify({ 'Zpacks Duplex': true })
  };
  var svc = {
    getWeatherData: function () {
      return {
        current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 },
        days: [
          {
            current: { wind: 24, windDeg: 270, gust: 30, temp: 4, rain: 0 },
            sunrise: '06:00', sunset: '20:00',
            hourly: [
              { dt: h(0, 20), temp: 12, wind: 20, gust: 25, windDeg: 250, rain: 0 },
              { dt: h(0, 21), temp: 11, wind: 50, gust: 60, windDeg: 90, rain: 0 }
            ]
          },
          { current: { wind: 36, windDeg: 340, gust: 48, temp: 1, rain: 10 }, sunrise: '06:00', sunset: '20:30' }
        ]
      };
    }
  };
  var sb = {
    window: {
      atReadTripDraft: function () { return draft; },
      atWxService: function () { return svc; },
      // The canonical trip-point enumeration (stubbed — its own contract is
      // pinned by js/route-ui-helpers.tests.js).
      RouteUiHelpers: {
        orderedTripPoints: function () {
          return [{ lat: 39.05, lon: -3.85, name: 'Malagon' }, { lat: 40.4, lon: -3.7, name: 'Madrid' }];
        }
      },
      localStorage: {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; }
      },
      globalRightInspector: { registerPanel: function () {} }
    },
    console: console,
    document: {},
    Date: Date
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return { sb: sb, store: store };
}

const TRIP_A = { origin: 'Malagon', originName: 'Malagon', startDate: '2026-08-22T12:00', durationDays: 2 };
const SAVED_PREFS = {
  trip: '2026-08-22T12:00|Malagon|2',
  surface: 'grass',
  shelter: 'own:Zpacks Duplex',
  layers: { wind: false, sun: true, hazards: true },
  sim: false,
  day: 0,
  time: 21,
  rotation: 100,
  location: 'Madrid'
};

// A) Same trip → every persisted selection comes back.
const sandboxA = buildSelectionSandbox(SAVED_PREFS, TRIP_A);
const slotA = slotWithDom();
sandboxA.sb.window.PitchGuidePanel.mount(slotA);
const htmlA = slotA.innerHTML;
assert.ok(htmlA.includes('value="own:Zpacks Duplex" selected'),
  'the user\'s OWN shelter is the default selection (persisted)');
assert.ok(htmlA.includes('value="own:Copper Spur 2"') && htmlA.includes('Copper Spur 2 · Owned'),
  'every closet shelter is offered and marked Owned (legacy Sleep>Tent reclassified)');
assert.ok(htmlA.includes('pg-shelter-badge--packed') && htmlA.includes('In pack'),
  'the shelter this trip\'s pack holds carries the In pack badge');
assert.ok(htmlA.includes('id="pgLocationSelect"') && htmlA.includes('value="Madrid" selected'),
  'a multi-location trip gets a picker, restored to the saved location');
assert.ok(htmlA.includes('value="grass" selected'), 'surface preference restored');
assert.ok(htmlA.includes('id="pgSimContainer"') && htmlA.includes('pg-sim-collapsed') && htmlA.includes('aria-expanded="false"'),
  'blueprint collapsed from the persisted preference');
assert.ok(/id="pgTimeSlider"[^>]*value="21"/.test(htmlA), 'selected hour restored');
assert.ok(htmlA.includes('value="100"') && htmlA.includes('100° (E)'), 'manual heading restored');
assert.ok(htmlA.includes('class="pg-day-card active"'), 'the persisted day is the active one');

// ── The simulator body is ONE element, not two sharing an id. The template
// opened a second `.pg-sim-body` right after the first, so `id="pgSimBody"`
// appeared twice: a duplicate-id HTML error, and the collapse toggle's
// `document.getElementById` could only ever reach the first — the second body
// (and everything inside it) stayed reachable by no handler at all.
assert.strictEqual((htmlA.match(/id="pgSimBody"/g) || []).length, 1,
  'the simulator body carries id="pgSimBody" exactly once');
assert.strictEqual((htmlA.match(/class="pg-sim-body"/g) || []).length, 1,
  'exactly one .pg-sim-body — no nested duplicate for the id above to collide with');

// ── An OWNED pole-free shelter is not told to carry a trekking pole. The CAD
// model that DRAWS the Zpacks Duplex is a generic 1P mid tent, and inheriting
// that model's kit told a freestanding tent to pack a pole it has no use for
// (user report). The kit is a POSITIVE test on the real shelter's name, so an
// unfamiliar tent keeps the model kit rather than losing advice — while a
// genuinely pole-based shelter still gets its pole.
const POLE_CLOSET = [
  { name: 'Zpacks Duplex', category: 'Shelter', weight: 560, weightType: 'carry' },
  { name: 'UL Trekking Pole Tent', category: 'Shelter', weight: 980, weightType: 'carry' }
];
const POLE_PREFS = Object.assign({}, SAVED_PREFS, { shelter: 'own:UL Trekking Pole Tent' });
const sandboxPole = buildSelectionSandbox(POLE_PREFS, TRIP_A, POLE_CLOSET);
const slotPole = slotWithDom();
sandboxPole.sb.window.PitchGuidePanel.mount(slotPole);
const htmlPole = slotPole.innerHTML;

assert.ok(htmlA.includes('no trekking poles needed') && !/Trekking Pole/.test(htmlA),
  'an owned pole-free shelter (Zpacks Duplex) gets the freestanding kit, not a trekking pole');
assert.ok(htmlPole.includes('Trekking Pole') && !htmlPole.includes('no trekking poles needed'),
  'an owned pole-based shelter still gets a pole — the pole-free test is a name match, not a veto');
assert.ok(htmlA.includes('pg-staking-own') && htmlA.includes('Zpacks Duplex'),
  'the owned shelter still states its own name above the kit');

// ── The shelter dropdown offers SHELTERS, and separates the user's own from
// the trip-ready models (user request: "only add the user's truly tent, bivy
// or tarps … titanium stakes are not really a shelter", "add a horizontal
// separation between own and our shelters").
// GearTaxonomy groups groundsheet / footprint / stakes WITH the tent, so the
// Shelter dropdown used to list them as shelters.
const MIXED_CLOSET = [
  { name: 'Zpacks Duplex', category: 'Shelter', weight: 560 },
  { name: 'Bivy Sack', category: 'Shelter', weight: 420 },
  { name: 'UL Trekking Pole Tent', category: 'Shelter', weight: 980 },
  { name: 'Flat Tarp', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Tarp', weight: 280 },
  // Accessories that live in the Shelter group but are not shelters:
  { name: 'Titanium Stakes', category: 'Shelter', subcategory: 'Shelter > Accessories', weight: 110 },
  { name: 'Groundsheet', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Groundsheet', weight: 190 },
  { name: 'Tent Footprint', category: 'Shelter', subcategory: 'Shelter > Footprint', weight: 210 },
  { name: 'Sleeping Bag', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bag', weight: 750 },
  { name: 'Guyline Kit', category: 'Shelter', subcategory: 'Shelter > Accessories', weight: 60 },
  // Not a shelter at all — never a candidate:
  { name: 'Stove', category: 'Cook & Hydration', weight: 320 }
];
const mixedSb = buildSelectionSandbox(SAVED_PREFS, TRIP_A, MIXED_CLOSET);
const mixedSlot = slotWithDom();
mixedSb.sb.window.PitchGuidePanel.mount(mixedSlot);
const mixedHtml = mixedSlot.innerHTML;
['Titanium Stakes', 'Groundsheet', 'Tent Footprint', 'Sleeping Bag', 'Guyline Kit', 'Stove'].forEach(function (name) {
  assert.ok(!mixedHtml.includes('own:' + name), '"' + name + '" is not offered as a shelter');
});
['Zpacks Duplex', 'Bivy Sack', 'UL Trekking Pole Tent', 'Flat Tarp'].forEach(function (name) {
  assert.ok(mixedHtml.includes('value="own:' + name + '"'), '"' + name + '" is still offered (it is a shelter)');
});
// The separation: two OPTGROUPs, own first, models second, and the own group
// is closed before the models group starts (a native control draws the line).
const ownGroup = /<optgroup label="From your gear closet">([\s\S]*?)<\/optgroup>/.exec(mixedHtml);
const modelGroup = /<optgroup label="Trip-ready models">([\s\S]*?)<\/optgroup>/.exec(mixedHtml);
assert.ok(!!ownGroup && !!modelGroup, 'the picker groups own shelters and trip-ready models separately');
assert.ok(!!ownGroup && ownGroup[1].indexOf('own:Zpacks Duplex') !== -1 && ownGroup[1].indexOf('Lanshan') === -1,
  'the own group holds only the closet shelters');
assert.ok(!!modelGroup && modelGroup[1].indexOf('value="bivy"') !== -1 && modelGroup[1].indexOf('own:') === -1,
  'the models group holds only the four trip-ready models');
assert.ok(!!ownGroup && !!modelGroup && mixedHtml.indexOf('<optgroup label="From your gear closet">')
  < mixedHtml.indexOf('<optgroup label="Trip-ready models">'), 'own shelters come first');
// A closet with no pitchable shelter must not leave a stray empty group header.
const bareSb = buildSelectionSandbox(SAVED_PREFS, TRIP_A, [{ name: 'Titanium Stakes', category: 'Shelter' }]);
const bareSlot = slotWithDom();
bareSb.sb.window.PitchGuidePanel.mount(bareSlot);
assert.ok(!bareSlot.innerHTML.includes('From your gear closet'),
  'no own group is emitted when the user owns no pitchable shelter');
assert.ok(bareSlot.innerHTML.includes('<optgroup label="Trip-ready models">'),
  'the models group still stands alone');
// And an unfamiliar real tent is NOT hidden by the accessory veto (a whitelist
// would have dropped it).
const oddSb = buildSelectionSandbox(SAVED_PREFS, TRIP_A, [{ name: 'Hilleberg Nallo 2', category: 'Shelter', weight: 2200 }]);
const oddSlot = slotWithDom();
oddSb.sb.window.PitchGuidePanel.mount(oddSlot);
assert.ok(oddSlot.innerHTML.includes('value="own:Hilleberg Nallo 2"'),
  'an unfamiliar but real tent is still offered (the rule is a veto, not a whitelist)');
assert.ok(htmlA.includes('style="--gx:#f87171;"'), 'initial HUD wind carries the graded color');

// The HUD follows the SELECTED hour of the active day — day 0 at 21:00 is the
// 50 km/h hourly row, not the day's 24 km/h camp-hour value.
const windElA = slotA._els['#pgHudWind'].textContent;
assert.ok(/50 km\/h/.test(windElA) && windElA.indexOf('E (90°)') !== -1,
  'wind HUD reads the selected hour + day (got "' + windElA + '")');
assert.ok(/Gusts 60 km\/h/.test(windElA), 'gusts come from the same hourly row (got "' + windElA + '")');
assert.equal(slotA._els['#pgHudWind']._style['--gx'], '#f87171',
  '50 km/h grades red through the canonical WeatherGrades palette');
assert.equal(slotA._els['#pgCompassArrow'].attrs.transform, 'rotate(90)',
  'the compass reads the same hour as the HUD text');
const locElA = slotA._els['#pgHudLoc'].textContent;
assert.ok(locElA.includes('Madrid') && locElA.includes('21:00'),
  'the HUD names the location + the moment (got "' + locElA + '")');
assert.ok((slotA._els['.pg-canvas-svg'].attrs['aria-label'] || '').indexOf('Wind E 50 km/h') !== -1,
  'the blueprint aria summary states the same hour');

// B) A DIFFERENT trip → the trip-scoped four re-seed, preferences survive.
const sandboxB = buildSelectionSandbox(SAVED_PREFS, {
  origin: 'Malagon', originName: 'Malagon', startDate: '2026-09-10T12:00', durationDays: 2
});
const slotB = slotWithDom();
sandboxB.sb.window.PitchGuidePanel.mount(slotB);
const htmlB = slotB.innerHTML;
assert.ok(htmlB.includes('pg-sim-collapsed') && htmlB.includes('value="grass" selected') &&
  htmlB.includes('value="own:Zpacks Duplex" selected'),
  'preferences (collapsed / surface / shelter) survive a different trip');
// Day 0's camp hour is the 20:00 row (wind 250°) ⇒ its optimal heading is
// 70° — the heading this NEW trip seeds from, never the saved 100°.
assert.ok(htmlB.includes('70° (ENE)') && !htmlB.includes('100° (E)'),
  'a different trip re-seeds the heading from its own day (no stale 100° carried over)');
assert.ok(slotB._els['#pgHudLoc'].textContent.includes('Malagon'),
  'a different trip describes its own start point (the saved location is dropped)');

// C) The persisted DAY is restored; a day with no hourly rows falls back to
// its camp-hour values (honest — no fabricated hour).
const sandboxC = buildSelectionSandbox(Object.assign({}, SAVED_PREFS, { day: 1 }), TRIP_A);
const slotC = slotWithDom();
sandboxC.sb.window.PitchGuidePanel.mount(slotC);
assert.ok(slotC.innerHTML.includes('data-pg-day="1" aria-pressed="true"'), 'the persisted day index is restored');
const windElC = slotC._els['#pgHudWind'].textContent;
assert.ok(/36 km\/h/.test(windElC), 'no hourly rows → the day\'s camp-hour wind stands (got "' + windElC + '")');
assert.equal(slotC._els['#pgHudWind']._style['--gx'], '#fb923c', '36 km/h grades orange');

// ── Regression: the ribbon states the location ONCE and every trip day
// carries the SAME fields. The trip window (2 days) is a SLICE of a 3-day
// payload, so the last windowed day used to lose its overnight low + dawn
// outlook — the payload lookahead is what keeps the cards comparable.
function buildRibbonSandbox() {
  var base = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  var h = function (day, hour) { return base + day * 86400 + hour * 3600; };
  var day = function (idx, eveningTemp, lowTemp) {
    return {
      current: { wind: 10, windDeg: 200, gust: 14, temp: 12, rain: 0 },
      sunrise: '06:00', sunset: '20:00',
      hourly: [
        { dt: h(idx, 20), temp: eveningTemp, wind: 9, gust: 12, windDeg: 200, rain: 0 },
        { dt: h(idx, 23), temp: eveningTemp - 2, wind: 8, gust: 10, windDeg: 200, rain: 0 },
        { dt: h(idx + 1, 5), temp: lowTemp, wind: 6, gust: 8, windDeg: 200, rain: 0 }
      ]
    };
  };
  var svc = {
    getWeatherData: function () {
      return {
        current: { wind: 10, windDeg: 200, gust: 14, temp: 12, rain: 0 },
        days: [day(0, 12, 6), day(1, 9, 3), day(2, 7, -1)]
      };
    }
  };
  var sb = {
    window: {
      atReadTripDraft: function () {
        return { origin: 'Trailhead', originName: 'Trailhead', startDate: '2026-08-22T12:00', durationDays: 2 };
      },
      atWxService: function () { return svc; },
      // The TRIP WINDOW is a 2-day slice of a 3-day payload.
      atTripWindowDays: function (days) { return days.slice(0, 2); },
      localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
      globalRightInspector: { registerPanel: function () {} }
    },
    console: console,
    document: {},
    Date: Date
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb;
}
const ribbonHtml = buildRibbonSandbox().window.PitchGuidePanel.getContent();
assert.ok(ribbonHtml.includes('pg-ribbon-loc') && ribbonHtml.includes('Trailhead'),
  'the ribbon states the trip location once, above the cards');
assert.equal((ribbonHtml.match(/pg-night-chip--low/g) || []).length, 2,
  'BOTH trip days carry the overnight-low chip (payload lookahead), never just the first');
assert.equal((ribbonHtml.match(/Overnight low/g) || []).length, 2, 'both cards label the overnight low');
assert.equal((ribbonHtml.match(/Dawn /g) || []).length, 2, 'both cards carry the next-morning outlook');
assert.ok(ribbonHtml.includes('3°C') && ribbonHtml.includes('-1°C'),
  'each low is the coldest pre-dawn hour of ITS OWN night');

// ── The night rows name the DAY, and read top down as a night ──
// User report: the overnight-low chip read "11°C · 08:00" with nothing saying
// WHICH day 08:00 belongs to. The overnight window is this day's sunset
// through the NEXT day's sunrise, so the coldest hour can sit on either side
// of midnight — a 04:00 low is tomorrow morning, a 23:00 low is still tonight
// — and on a multi-day ribbon the same clock appears on several cards. The
// dawn row has the same ambiguity by construction: it is always the next
// morning, and said only "Dawn 08:10".
//
// The day is STAMPED by the scan that picked the row (`lowOnNextDay`), not
// inferred from the clock, and the dawn label comes from the same trip-start
// derivation as the card's own date — never from the provider.
// Helpers FIRST: `const` is not hoisted, and every assertion in this block
// reads the rows through them.
//
// The tag renders on EVERY card, even one whose chip is the "no hourly
// forecast" placeholder — so an unscoped `Aug 23` search is satisfied by the
// LAST card while the first (the one that actually holds the reading) is
// wrong. Every assertion below therefore scopes the date to the SAME row as
// the chip it belongs to, so a card cannot be credited with another card's day.
const nightRowOf = (html, idx) => (html.match(/<div class="pg-night-row">[\s\S]*?<\/div>/g) || [])
  .filter((r) => r.indexOf('❄️') !== -1)[idx] || '';
const dawnRowOf = (html, idx) => (html.match(/<div class="pg-night-row">[\s\S]*?<\/div>/g) || [])
  .filter((r) => r.indexOf('🌅') !== -1)[idx] || '';

assert.ok(nightRowOf(ribbonHtml, 0).indexOf('Overnight low · Aug 23') !== -1,
  'the overnight low names the day it falls on (trip starts Aug 22 ⇒ night 1 is Aug 23)');
assert.ok(ribbonHtml.includes('Next day · Aug 23 · Dawn 06:00')
  && ribbonHtml.includes('Next day · Aug 24 · Dawn 06:00'),
  'the dawn row names the next day AND its real sunrise clock (06:00)');
// The low and the dawn of one card are the SAME night, so they must name the
// same day — two labels for one night is the confusion this change removes.
// This is also the anti-no-op anchor: an unscoped date search would be
// satisfied by the second card's tag, which renders even when its chip is a
// "no data" placeholder.
const dayIn = (row) => (/(\w+ \d+)/.exec(row) || [])[1];
assert.equal(dayIn(nightRowOf(ribbonHtml, 0)), dayIn(dawnRowOf(ribbonHtml, 0)),
  'one card\'s low and dawn name the SAME night');
assert.equal(dayIn(nightRowOf(ribbonHtml, 1)), dayIn(dawnRowOf(ribbonHtml, 1)),
  'and the second card names its own, different night');
assert.notEqual(dayIn(nightRowOf(ribbonHtml, 0)), dayIn(nightRowOf(ribbonHtml, 1)),
  'the two nights are attributed to two different dates');

// The low's day follows WHERE the coldest hour fell, not a fixed assumption.
// A low that lands on THIS day's evening hours belongs to today.
function lowDaySandbox(eveningTemp, nextPreDawnTemp) {
  var base = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  var h = function (day, hour) { return base + day * 86400 + hour * 3600; };
  var svc = {
    getWeatherData: function () {
      return {
        current: { wind: 10, windDeg: 200, temp: 12, rain: 0 },
        days: [
          {
            current: { wind: 10, windDeg: 200, temp: 12, rain: 0 },
            sunrise: '06:00', sunset: '20:00',
            // A warm front arrives AFTER the 20:00 reading, so the coldest hour
            // of the whole window is the 20:00 one — a low that belongs to
            // THIS day. (Raising 23:00 rather than lowering it is what makes
            // the evening the minimum instead of 23:00.)
            hourly: [
              { dt: h(0, 20), temp: eveningTemp, wind: 9, windDeg: 200, rain: 0 },
              { dt: h(0, 23), temp: eveningTemp + 3, wind: 8, windDeg: 200, rain: 0 }
            ]
          },
          {
            current: { wind: 6, windDeg: 200, temp: 4, rain: 0 },
            sunrise: '06:00', sunset: '20:30',
            hourly: [
              { dt: h(1, 3), temp: nextPreDawnTemp, wind: 6, windDeg: 200, rain: 0 },
              { dt: h(1, 6), temp: nextPreDawnTemp + 2, wind: 6, windDeg: 200, rain: 0 }
            ]
          }
        ]
      };
    }
  };
  var sb = {
    window: {
      atReadTripDraft: function () { return { origin: 'T', startDate: '2026-08-22T12:00', durationDays: 2 }; },
      atWxService: function () { return svc; },
      localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
      globalRightInspector: { registerPanel: function () {} }
    },
    console: console, document: {}, Date: Date
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb.window.PitchGuidePanel.getContent();
}
// The tag renders on EVERY card, even one whose chip is the "no hourly
// forecast" placeholder — so an unscoped `Aug 23` search is satisfied by the
// LAST card while the first (the one that actually has the reading) is wrong.
// These assertions therefore pair the day with the chip it belongs to, in
// source order, so a card cannot be credited with another card's day.
const coldPreDawn = lowDaySandbox(14, 2);
const coldTonight = lowDaySandbox(2, 14);
const preDawnRow = nightRowOf(coldPreDawn, 0);
assert.ok(/Overnight low · Aug 23/.test(preDawnRow) && /2°C · 03:00/.test(preDawnRow),
  'a low in the NEXT day\'s pre-dawn hours is attributed to the next day, on the same card that holds the '
  + 'reading (got ' + JSON.stringify(preDawnRow) + ')');
const tonightRow = nightRowOf(coldTonight, 0);
assert.ok(/Overnight low · Aug 22/.test(tonightRow) && /2°C · 20:00/.test(tonightRow),
  'a low in THIS day\'s evening hours is attributed to today — the stamp comes from the scan, not from a '
  + 'fixed "the low is always tomorrow" rule (got ' + JSON.stringify(tonightRow) + ')');

// A trip with NO start date still says which night it is: no date, but the
// dawn row keeps saying "next morning" rather than a bare clock.
const noDates = (function () {
  var base = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  var h = function (day, hour) { return base + day * 86400 + hour * 3600; };
  var svc = {
    getWeatherData: function () {
      return {
        current: { wind: 10, windDeg: 200, temp: 12, rain: 0 },
        days: [{
          current: { wind: 10, windDeg: 200, temp: 12, rain: 0 },
          sunrise: '06:00', sunset: '20:00',
          hourly: [{ dt: h(0, 20), temp: 12, wind: 9, windDeg: 200, rain: 0 }]
        }]
      };
    }
  };
  var sb = {
    window: {
      atReadTripDraft: function () { return { origin: 'T' }; },
      atWxService: function () { return svc; },
      localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
      globalRightInspector: { registerPanel: function () {} }
    },
    console: console, document: {}, Date: Date
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb.window.PitchGuidePanel.getContent();
})();
assert.ok(/<span class="pg-night-tag">❄️ Overnight low · Tonight<\/span>/.test(noDates),
  'no trip dates → the low still names its night ("Tonight"), never a bare label '
  + 'and never "· undefined" / "· —" (got: '
  + ((noDates.match(/<span class="pg-night-tag">❄️[^<]*<\/span>/) || ['(none)'])[0]) + ')');
// Regression on the defect itself: the date-less tag is what the user reported,
// so its return is asserted as an absence rather than left to the line above.
assert.ok(!/<span class="pg-night-tag">❄️ Overnight low<\/span>/.test(noDates),
  'the date-less "Overnight low" tag is gone from this row for good');
// And it is not a fixed string either: a row whose low fell after midnight must
// say Tomorrow, which is why the word comes from the scan's own stamp rather
// than from a hardcoded Tonight.
assert.ok(!/<span class="pg-night-tag">❄️ Overnight low · Tomorrow<\/span>/.test(noDates),
  'this fixture\'s low fell before midnight, so it must not claim Tomorrow');
assert.ok(/<span class="pg-night-tag">🌅 Next morning<\/span>/.test(noDates),
  'no trip dates → the dawn row still says "Next morning", the fact it reports');

// ── The day survives a trip with no start date, via the provider's own day
//    label (the same string the card header prints) ────────────────────────
// The reported row came from a draft whose start date never resolved, so the
// trip-start derivation produced nothing. Falling all the way through to a
// WORD loses information the payload already had: this fixture's days carry
// `dateLabel`, which is what the card header shows, so the row should show the
// same thing rather than "Tonight".
//
// (Names are suffixed because this file is top-level `var`, which is
// function-scoped — a `{ }` block does NOT give these their own scope.)
{
  var pdBase = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  var pdH = function (day, hour) { return pdBase + day * 86400 + hour * 3600; };
  var pdDay0 = {
    dateLabel: '22/08',
    current: { wind: 10, windDeg: 200, temp: 12, rain: 0 },
    sunrise: '06:00', sunset: '20:00',
    hourly: [{ dt: pdH(0, 20), temp: 12, wind: 9, windDeg: 200, rain: 0 }]
  };
  var pdDay1 = {
    dateLabel: '23/08',
    current: { wind: 10, windDeg: 200, temp: 8, rain: 0 },
    sunrise: '06:00', sunset: '20:00',
    // 04:00 on the SECOND day is the coldest hour, i.e. AFTER midnight: the
    // stamp the scan sets, and the case a clock alone cannot resolve.
    hourly: [{ dt: pdH(1, 4), temp: 4, wind: 9, windDeg: 200, rain: 0 }]
  };
  var pdSvc = {
    getWeatherData: function () { return { current: pdDay0.current, days: [pdDay0, pdDay1] }; }
  };
  var pdSb = {
    window: {
      // A draft with NO startDate: the derivation cannot run at all.
      atReadTripDraft: function () { return { origin: 'T' }; },
      atWxService: function () { return pdSvc; },
      localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
      globalRightInspector: { registerPanel: function () {} }
    },
    console: console, document: {}, Date: Date
  };
  vm.createContext(pdSb);
  vm.runInContext(stripEsm(panelSrc), pdSb);
  var pdHtml = pdSb.window.PitchGuidePanel.getContent();
  var pdLowTag = (pdHtml.match(/<span class="pg-night-tag">❄️[^<]*<\/span>/) || ['(none)'])[0];

  assert.ok(/pg-day-date">22\/08/.test(pdHtml),
    'precondition: the card header reads the provider day label when there is no trip start');
  // The low landed at 04:00 on the following day, so it must carry THAT day's
  // label — the successor read off the next horizon day, which is how the row
  // gets a calendar day at all when the trip start is unknown.
  // Scoped to the FIRST card, not the whole document: this fixture's second
  // card's own low ALSO reads 23/08 (that is its dateLabel), so a
  // whole-document assertion stays green even when day 1 degrades to the
  // word — which is exactly the regression this test exists to catch.
  assert.ok(/Overnight low · 23\/08<\/span>/.test(pdLowTag),
    'with no trip start, the overnight low still names its calendar day from the payload (got: ' + pdLowTag + ')');
  assert.ok(!/Tonight<\/span>/.test(pdLowTag),
    'and it does not degrade to the word while the payload carries a real date');
  // The dawn row on that same card takes its day from the same successor, so
  // it is checked here too rather than only in the no-date fixture.
  var pdDawnTag = (pdHtml.match(/<span class="pg-night-tag">🌅[^<]*<\/span>/) || ['(none)'])[0];
  assert.ok(/23\/08/.test(pdDawnTag),
    'and the dawn row names the same successor day, so the two rows cannot disagree (got: ' + pdDawnTag + ')');
}

// ── With no date anywhere, an after-midnight low says Tomorrow, not Tonight
{
  var wdBase = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  var wdH = function (day, hour) { return wdBase + day * 86400 + hour * 3600; };
  var wdMk = function (hourly) {
    return {
      // deliberately NO dateLabel: this is the no-date-anywhere case
      current: { wind: 10, windDeg: 200, temp: 12, rain: 0 },
      sunrise: '06:00', sunset: '20:00',
      hourly: hourly
    };
  };
  var wdSvc = {
    getWeatherData: function () {
      return {
        current: { wind: 10, windDeg: 200, temp: 12, rain: 0 },
        days: [
          wdMk([{ dt: wdH(0, 20), temp: 12, wind: 9, windDeg: 200, rain: 0 }]),
          wdMk([{ dt: wdH(1, 4), temp: 3, wind: 9, windDeg: 200, rain: 0 }]),
        ]
      };
    }
  };
  var wdSb = {
    window: {
      atReadTripDraft: function () { return { origin: 'T' }; },
      atWxService: function () { return wdSvc; },
      localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
      globalRightInspector: { registerPanel: function () {} }
    },
    console: console, document: {}, Date: Date
  };
  vm.createContext(wdSb);
  vm.runInContext(stripEsm(panelSrc), wdSb);
  var wdHtml = wdSb.window.PitchGuidePanel.getContent();
  var wdLowTag = (wdHtml.match(/<span class="pg-night-tag">❄️[^<]*<\/span>/) || ['(none)'])[0];

  // No start date AND no provider day label: the word is the only honest
  // answer, and it must be the RIGHT word. The coldest hour is 04:00 on the
  // second day, so this night is tomorrow's — claiming "Tonight" is exactly
  // the misreading the stamp exists to prevent.
  assert.ok(/<span class="pg-night-tag">❄️ Overnight low · Tomorrow<\/span>/.test(wdHtml),
    'with no date at all, an after-midnight low still says Tomorrow, not Tonight (got: ' + wdLowTag + ')');
  // Scoped to the FIRST card: this fixture renders two days, and day 2's own
  // overnight low really does fall before midnight, so a whole-document
  // negative would be asserting the opposite of the truth.
  assert.ok(!/Tonight<\/span>/.test(wdLowTag),
    'and that first card does not claim the wrong night (got: ' + wdLowTag + ')');
  // The dawn row uses the word variant here, so it must not stutter
  // "Next day · Tomorrow" — the prefix is dropped when there is no date.
  var wdDawnTag = (wdHtml.match(/<span class="pg-night-tag">🌅[^<]*<\/span>/) || ['(none)'])[0];
  assert.ok(!/Next day · Tomorrow/.test(wdHtml),
    'the dawn row does not stutter "Next day · Tomorrow" when it only has the word');
  // The complement of the line above: without this, DELETING the day from the
  // dawn row also satisfied it, and the row would answer only "what time?".
  assert.ok(/Tomorrow · Dawn \d\d:\d\d<\/span>/.test(wdDawnTag),
    'the dawn row still names the day it belongs to, using the word variant (got: ' + wdDawnTag + ')');
}

// The moon row moved ABOVE the overnight low (user request): the card reads
// top down as a night — moon (this day), overnight low, dawn (next morning).
const rowOrder = function (html) {
  return (html.match(/pg-night-chip--moon|pg-night-tag">❄️|pg-night-tag">🌅/g) || []);
};
assert.deepEqual(rowOrder(ribbonHtml),
  ['pg-night-chip--moon', 'pg-night-tag">❄️', 'pg-night-tag">🌅',
    'pg-night-chip--moon', 'pg-night-tag">❄️', 'pg-night-tag">🌅'],
  'each day card orders its rows moon → overnight low → dawn');

// ── NO night row ever answers only with a clock ──
// The reported defect on the dawn row was the same shape as the low row's: a
// bare "🌅 Dawn 08:10" that names a time and not the night. The per-fixture
// assertions above pin each BRANCH, but a branch can be added later and pass
// all of them while reintroducing the bare form, so the rule is stated once as
// an invariant over every tag every fixture renders.
const _pgAllNightTags = (html) => (html.match(/<span class="pg-night-tag">[^<]*<\/span>/g) || []);
const _pgDayWord = /Next day|Tonight|Tomorrow|Next morning|Today|· \w+ \d+/;
for (const _pgFx of [['noDates', noDates], ['ribbonHtml', ribbonHtml]]) {
  for (const _pgTag of _pgAllNightTags(_pgFx[1])) {
    assert.ok(_pgDayWord.test(_pgTag),
      'every night tag names the night it belongs to, never a bare clock: ' + _pgTag);
  }
}
// The exact string that was reported, asserted as an absence over the whole
// rendered surface — it is what the retired `widget.pitch.night.morning`
// ('Dawn {t}') produced, and that key had no call site left.
assert.ok(!/🌅 Dawn \d\d:\d\d<\/span>/.test(noDates + ribbonHtml),
  'the bare "🌅 Dawn HH:MM" tag is gone from the dawn row for good');
// Source-level: the retired key must not come back as a call site either.
assert.ok(panelSrc.indexOf('widget.pitch.night.morning\'') === -1,
  'no call site reads the retired bare-dawn key (it would render "Dawn {t}" again)');

// ── The pitch score depends on the SHELTER, not only the site + weather ──
// User report: "depending on the shelter we could update the pitch score … a
// bivy shelter in heavy snow and low temp it is very risky". The six factors
// were the SITE and the WEATHER; the shelter picker only chose what to DRAW
// on the blueprint, so a Bivy Sack and a Big Dome scored IDENTICALLY on the
// same night.
//
// The shelter is now a seventh factor with its own bar, so the score and the
// breakdown stay one number and the user can SEE which bar moved.
function shelterSandbox(shelter, opts) {
  opts = opts || {};
  var base = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  var h = function (day, hour) { return base + day * 86400 + hour * 3600; };
  var cond = opts.condition || 'Clear';
  var temp = opts.temp != null ? opts.temp : 12;
  var rain = opts.rain != null ? opts.rain : 0;
  var wind = opts.wind != null ? opts.wind : 8;
  var gust = opts.gust != null ? opts.gust : null;
  var low = opts.low != null ? opts.low : temp;
  // TWO forecast days, because the overnight low (and the dawn outlook) are
  // only computed when a successor day exists. With one day the panel has no
  // "night" to read and the cold hazard silently falls back to the camp-hour
  // temperature — which would make the "reads the overnight low" assertion
  // pass or fail for the wrong reason.
  var svc = {
    getWeatherData: function () {
      var slot = function (day, hour, t) {
        return { dt: h(day, hour), temp: t, wind: wind, gust: gust, windDeg: 200, rain: rain, condition: cond };
      };
      return {
        current: { wind: wind, windDeg: 200, temp: temp, rain: rain, condition: cond },
        days: [
          {
            current: { wind: wind, windDeg: 200, temp: temp, rain: rain, condition: cond },
            sunrise: '06:00', sunset: '20:00',
            hourly: [slot(0, 20, temp), slot(0, 23, temp - 1)]
          },
          {
            current: { wind: wind, windDeg: 200, temp: low, rain: rain, condition: cond },
            sunrise: '06:00', sunset: '20:30',
            hourly: [slot(1, 4, low), slot(1, 6, low + 1)]
          }
        ]
      };
    }
  };
  var prefs = JSON.stringify({ shelter: shelter, shelterTouched: true });
  var closet = JSON.stringify([
    { name: 'Zpacks Duplex', category: 'Shelter', weight: 560, weightType: 'carry' },
    { name: 'Bivy Sack', category: 'Shelter', weight: 420, weightType: 'carry' }
  ]);
  var sb = {
    window: {
      atReadTripDraft: function () { return { origin: 'T', startDate: '2026-08-22T12:00', durationDays: 2 }; },
      atWxService: function () { return svc; },
      // The prefs key and the 'own:<name>' key format are the panel's own
      // (td_pitch_guide_prefs, 'own:' + the closet item NAME) — a wrong guess
      // here silently leaves the default tent selected, which would make every
      // shelter assertion below vacuously true.
      localStorage: {
        getItem: function (k) {
          if (k === 'td_pitch_guide_prefs') return prefs;
          if (k === 'td_gear_closet' || k === 'td_all_gear') return closet;
          return null;
        },
        setItem: function () {}, removeItem: function () {}
      },
      globalRightInspector: { registerPanel: function () {} }
    },
    console: console, document: {}, Date: Date
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb.window.PitchGuidePanel.getContent();
}
const scoreOf = (html) => Number(/pg-day-score[^>]*>(\d+)\/100/.exec(html)[1]);
const factorVal = (html, name) => {
  const i = html.indexOf('>' + name + '<');
  if (i === -1) return null;
  const m = /pg-factor-val">(\d+)%/.exec(html.slice(i, i + 400));
  return m ? Number(m[1]) : null;
};
// The REPORTED night: heavy snow, a hard frost, a calm-ish wind — a bivy is
// a genuinely dangerous answer and a dome is not.
const SNOW = { condition: 'Heavy snow', temp: -2, low: -6, rain: 70, wind: 12 };
const bivySnow = shelterSandbox('bivy', SNOW);
const domeSnow = shelterSandbox('big', SNOW);
const tentSnow = shelterSandbox('normal', SNOW);

assert.ok(bivySnow.includes('Shelter Adequacy'),
  'the breakdown gained a Shelter Adequacy bar — the mismatch has to be visible, not implicit');
const bivyBar = factorVal(bivySnow, 'Shelter Adequacy');
const domeBar = factorVal(domeSnow, 'Shelter Adequacy');
const tentBar = factorVal(tentSnow, 'Shelter Adequacy');
assert.ok(bivyBar !== null && domeBar !== null && tentBar !== null,
  'all three shelters render the bar (' + [bivyBar, tentBar, domeBar].join(',') + ')');
assert.ok(bivyBar < tentBar && tentBar <= domeBar,
  'a bivy scores worst, a dome best, on the SAME night (' + bivyBar + ' / ' + tentBar + ' / ' + domeBar + ')');
assert.ok(bivyBar < 20, 'a bivy in heavy snow and a hard frost is near zero adequacy (got ' + bivyBar + ')');

const bivyScore = scoreOf(bivySnow);
const domeScore = scoreOf(domeSnow);
assert.ok(bivyScore < domeScore,
  'the itinerary score follows the shelter on the same night (' + bivyScore + ' vs ' + domeScore + ')');
assert.ok(bivyScore < 60,
  'the bivy night is RED, not "slightly amber" — the user called this plan very risky (got ' + bivyScore + ')');
assert.ok(domeScore >= 60, 'a dome on the same night is not condemned (' + domeScore + ')');

// The pill is STILL the average of the bars, now over seven. This is the
// contract the panel already documents, so a hidden cap would have broken it.
// NOTE the capture: a /g match returns the WHOLE "pg-factor-val\">80%" string,
// and Number() on that is NaN — the bar values have to be re-read out.
const bars = (html) => (html.match(/pg-factor-val">(\d+)%/g) || [])
  .map((m) => Number(/(\d+)/.exec(m)[1]));
const avg7 = (h) => { const v = bars(h); return Math.round(v.reduce((a, b) => a + b, 0) / v.length); };
assert.equal(scoreOf(bivySnow), avg7(bivySnow), 'pill = average of the seven bars (bivy)');
assert.equal(scoreOf(domeSnow), avg7(domeSnow), 'pill = average of the seven bars (dome)');

// The reason is stated, in the user's words: a bivy in snow is a shelter
// failure, not a "slightly amber" night.
assert.ok(/cannot take tonight/.test(bivySnow) && /bivy/.test(bivySnow),
  'the bivy snow night names the shelter mismatch and what it is (user-facing reason)');
assert.ok(/snow load and meltwater/.test(bivySnow),
  'and says snow LOAD (a structural hazard), not just "wet"');
assert.ok(!/cannot take tonight/.test(domeSnow),
  'a dome on the same night raises no shelter-failure advice');
// The other two binding hazards name themselves too.
// A GUST, not the steady wind, is what a shelter has to stand. This case
// straddles a band edge on purpose: 24 km/h steady sits in the 0.6 severity
// band, while the 50 km/h gust is in the top one — so reading only the steady
// wind would understate the exposure and lose the warning entirely.
assert.ok(/will not stand up/.test(shelterSandbox('bivy', { condition: 'Clear', temp: 12, rain: 0, wind: 18, gust: 50 })),
  'an 18 km/h wind gusting to 50 is a wind failure for a bivy — the GUST decides, not the steady wind');
assert.ok(!/will not stand up/.test(shelterSandbox('bivy', { condition: 'Clear', temp: 12, rain: 0, wind: 18 })),
  'the same 18 km/h with NO gust stays below the failure band');
assert.ok(factorVal(shelterSandbox('bivy', { condition: 'Clear', temp: 12, rain: 0, wind: 18, gust: 50 }), 'Shelter Adequacy')
  < factorVal(shelterSandbox('bivy', { condition: 'Clear', temp: 12, rain: 0, wind: 18 }), 'Shelter Adequacy'),
  'and the bar itself is lower with the gust than without it');
assert.ok(/Too cold for this shelter/.test(shelterSandbox('bivy', { condition: 'Clear', temp: -14, low: -18, rain: 0, wind: 5 })),
  'a bivy at -18°C is a cold failure, not a precipitation one');
// The amber band needs a genuinely marginal night: 30 km/h wind at 0°C with
// showers is a tarp at its limit. (A tarp in 18 km/h wind and 25% rain is a
// perfectly ordinary tarp night and must NOT be flagged — inventing risk on a
// fine night is the failure mode of this whole change.)
assert.ok(/marginal/.test(shelterSandbox('tarp', { condition: 'Rain', temp: 0, low: -1, rain: 30, wind: 30 })),
  'a tarp at 30 km/h and 0°C with showers is "marginal" — the amber band');
assert.ok(!/marginal|cannot take tonight/.test(shelterSandbox('tarp', { condition: 'Rain', temp: 6, low: 2, rain: 25, wind: 18 })),
  'an ordinary tarp night raises no shelter warning at all');

// A CALM, DRY, MILD night is untouched: the shelter choice must not invent
// risk where the forecast has none (the anti-anchoring half).
const CALM = { condition: 'Clear', temp: 16, low: 12, rain: 0, wind: 4 };
['bivy', 'tarp', 'normal', 'big'].forEach(function (sh) {
  const h = shelterSandbox(sh, CALM);
  assert.equal(factorVal(h, 'Shelter Adequacy'), 100,
    sh + ' on a calm dry mild night is 100% adequate — no invented risk');
  assert.ok(!/cannot take tonight|marginal/.test(h), sh + ' raises no shelter advice on a calm night');
});

// Snow is read from the provider's own condition string, never inferred from
// temperature: the SAME temperature and rain probability with a different
// condition is a different shelter hazard (snow LOADS, rain only wets).
const snowLabel = shelterSandbox('tarp', { condition: 'Snow', temp: -1, low: -3, rain: 60, wind: 6 });
const rainLabel = shelterSandbox('tarp', { condition: 'Rain', temp: -1, low: -3, rain: 60, wind: 6 });
assert.ok(factorVal(snowLabel, 'Shelter Adequacy') < factorVal(rainLabel, 'Shelter Adequacy'),
  'snowing is worse than raining at the same temp/rain% — a tarp sags under load ('
  + factorVal(snowLabel, 'Shelter Adequacy') + ' vs ' + factorVal(rainLabel, 'Shelter Adequacy') + ')');

// The cold hazard reads the OVERNIGHT low (the temperature the tent spends
// the night at), not the camp-hour reading.
assert.ok(factorVal(shelterSandbox('bivy', { condition: 'Clear', temp: 16, low: -20, rain: 0, wind: 4 }), 'Shelter Adequacy')
  < factorVal(shelterSandbox('bivy', { condition: 'Clear', temp: -4, low: -4, rain: 0, wind: 4 }), 'Shelter Adequacy'),
  'a mild camp hour with a -20° night is worse than a cold camp hour on a warm night');
// An OWNED shelter is scored from its NAME, through the same name→model map
// the blueprint already uses — so "my Bivy Sack" must be scored as a bivy
// (a `own:` key is not a model id, and scoring it as the 1P fallback would
// quietly clear the most dangerous shelter in the list).
assert.ok(factorVal(shelterSandbox('own:Bivy Sack', SNOW), 'Shelter Adequacy') === bivyBar,
  'an owned "Bivy Sack" scores as a bivy, not as a tent ('
  + factorVal(shelterSandbox('own:Bivy Sack', SNOW), 'Shelter Adequacy') + ' vs bivy ' + bivyBar + ')');
// A pole-free owned tent is a real tent: it must not be scored as a bivy.
const freeHtml = shelterSandbox('own:Zpacks Duplex', SNOW);
assert.ok(factorVal(freeHtml, 'Shelter Adequacy') === tentBar,
  'an owned pole-free tent scores like a tent, not like a bivy ('
  + factorVal(freeHtml, 'Shelter Adequacy') + ' vs ' + tentBar + ')');
// A persisted STAKING-kit pref (`freestanding` is a kit name, not a shelter
// model) falls back to the 1P tent — the safe direction, since punishing a
// real tent as a bivy would push a light-but-valid choice into the red.
assert.ok(factorVal(shelterSandbox('freestanding', SNOW), 'Shelter Adequacy') === tentBar,
  'an unrecognised shelter key falls back to the 1P tent, not to a bivy ('
  + factorVal(shelterSandbox('freestanding', SNOW), 'Shelter Adequacy') + ')');


// ── Unified weather grading on the day cards (user request: "use color
// grading (our unified one) for temperatures or strong wind or rain").
// ONE grading (window.WeatherGrades) for the app, so a 30 °C camp hour or a
// 45 km/h wind reads the same here as on the Conditions card. The grade
// travels as --gx + the shared wx-* class; this module states no colours.
assert.match(cssBody, /\.pg-night-val \{[\s\S]{0,60}color: var\(--gx/, 'the metric value is painted from --gx');
assert.match(cssBody, /\.pg-day-score \{[\s\S]{0,200}color: var\(--gs\)/, 'the score pill is painted from --gs');
// Scope to the rule BODY: emerald is used legitimately elsewhere in this
// stylesheet (advice chips), and a whole-file grep would false-positive on
// those while a comment-stripped body cannot be fooled by prose.
const pgScoreRule = (/(\.pg-day-score\s*\{[^}]*\})/.exec(cssBody) || [])[1] || '';
assert.ok(pgScoreRule && !/rgba\(16,\s*185,\s*129/.test(pgScoreRule),
  'the score pill states no hardcoded emerald tint (got "' + pgScoreRule.replace(/\s+/g, ' ').slice(0, 90) + '")');
assert.ok(!/pg-day-score[^>]*style=/.test(panelSrc),
  'the score chip is never emitted with an inline style (one --gs source on the card)');
assert.match(cssBody, /\.pg-day-card::before \{[\s\S]{0,160}var\(--gs\)/, 'the score rail reads the same --gs');

// The chip markup: a graded value inside its own span, so the LABEL keeps the
// chip's neutral text colour.
assert.ok(/class="pg-night-chip pg-night-chip--temp[^"]*" style="--gx:#[0-9a-f]{6};"[^>]*>🌡️ Temp <span class="pg-night-val">/.test(ribbonHtml)
  || /pg-night-chip--temp[^>]*--gx:[0-9a-f]{6}[^>]*>.*?<span class="pg-night-val">/.test(ribbonHtml),
  'a temperature chip carries its grade and a value span (got ' +
  (ribbonHtml.match(/<span class="pg-night-chip pg-night-chip--temp[^>]*>[^<]*<span class="pg-night-val">[^<]*/) || ['(none)'])[0] + ')');
assert.ok(/pg-night-chip--wind[^>]*--gx:/.test(ribbonHtml), 'a wind chip carries its grade too');
// A 10 km/h camp hour is the calm band: graded, but calm.
assert.ok(/wx-calm/.test(ribbonHtml), 'a calm wind carries the shared wx-calm class');
assert.ok(/pg-day-card[^>]*style="--gs:#[0-9a-f]{6};/.test(ribbonHtml), 'each card states its score colour once');
assert.ok(/class="pg-day-score"[^>]*>\d+\/100</.test(ribbonHtml),
  'the score chip carries no inline style of its own (got ' +
  (ribbonHtml.match(/<span class="pg-day-score"[^>]*>[^<]*/) || ['(none)'])[0] + ')');

// Extreme values grade up, and the mirrors cover the pre-boot window (no
// WeatherGrades bridge) so a card is never ungraded.
function buildGradedSandbox(bridge) {
  var base = new Date(2026, 7, 22, 0, 0, 0).getTime() / 1000;
  var h = function (day, hour) { return base + day * 86400 + hour * 3600; };
  var svc = {
    getWeatherData: function () {
      var day = function (idx) {
        return {
          current: { wind: 45, windDeg: 200, gust: 62, temp: 37, rain: 70 },
          sunrise: '06:00', sunset: '20:00',
          hourly: [
            { dt: h(idx, 20), temp: 37, wind: 45, gust: 62, windDeg: 200, rain: 70 },
            { dt: h(idx, 23), temp: 35, wind: 44, gust: 60, windDeg: 200, rain: 70 },
            { dt: h(idx + 1, 5), temp: -4, wind: 10, gust: 14, windDeg: 200, rain: 5 }
          ]
        };
      };
      return { current: day(0).current, days: [day(0), day(1)] };
    }
  };
  var win = {
    atReadTripDraft: function () {
      return { origin: 'Trailhead', originName: 'Trailhead', startDate: '2026-08-22T12:00', durationDays: 2 };
    },
    atWxService: function () { return svc; },
    atTripWindowDays: function (days) { return days.slice(0, 2); },
    localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
    globalRightInspector: { registerPanel: function () {} }
  };
  if (bridge) win.WeatherGrades = bridge;
  var sb = { window: win, console: console, document: {}, Date: Date };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return sb.window.PitchGuidePanel.getContent();
}

const gradedHtml = buildGradedSandbox(null);
// The contract is not "this colour" but "the unified grading's colour for this
// value" — so assert the pairing per chip against the WeatherGrades mirrors.
const mirror = {
  wind: function (v) { return v < 12 ? '#6ee7b7' : v < 25 ? '#fcd34d' : v < 40 ? '#fb923c' : '#f87171'; },
  rain: function (v) { return v <= 10 ? '#93c5fd' : v < 30 ? '#60a5fa' : v < 60 ? '#38bdf8' : '#2563eb'; },
  temp: function (v) { return v <= 0 ? '#93c5fd' : v <= 8 ? '#67e8f9' : v < 15 ? '#6ee7b7' : v <= 30 ? '#e2e8f0' : v <= 34 ? '#facc15' : v <= 36 ? '#fb923c' : v <= 38 ? '#ef4444' : '#dc2626'; }
};
const chipRe = /<span class="pg-night-chip pg-night-chip--(wind|temp|rain)(?: (wx-[a-z]+))?" style="--gx:(#[0-9a-f]{6});">[^<]*<span class="pg-night-val">(-?[\d.]+)(?:°C| ?km\/h|%)/g;
let chip = null; let checkedChips = 0;
while ((chip = chipRe.exec(gradedHtml)) !== null) {
  const [, kind, grade, color, valueRaw] = chip;
  const value = parseFloat(valueRaw);
  assert.equal(color, mirror[kind](value),
    kind + ' ' + valueRaw + ' takes the unified grade colour (got ' + color + ', class ' + (grade || 'none') + ')');
  checkedChips++;
}
assert.ok(checkedChips >= 7, 'every camp-hour + dawn metric chip is graded (' + checkedChips + ' checked)');
assert.ok(/pg-night-chip--wind wx-extreme/.test(gradedHtml), 'a 45 km/h wind is wx-extreme');
assert.ok(/pg-night-chip--rain wx-heavy/.test(gradedHtml), '70% rain is wx-heavy');
assert.ok(/pg-night-chip--low[^>]*--gx:#93c5fd/.test(gradedHtml), 'a -4 °C overnight low grades icy blue');

// The bridge WINS over the mirror when it is loaded (one grading for the app).
const bridgeHtml = buildGradedSandbox({
  windColor: function () { return '#abcdef'; }, windGrade: function () { return 'wx-bridge'; },
  rainColor: function () { return '#123456'; }, rainGrade: function () { return ''; },
  tempColor: function () { return '#fedcba'; }, tempGrade: function () { return ''; }
});
assert.ok(/pg-night-chip--wind wx-bridge[^>]*--gx:#abcdef/.test(bridgeHtml),
  'WeatherGrades.windColor/Grade are the source when loaded (got ' +
  (bridgeHtml.match(/<span class="pg-night-chip pg-night-chip--wind[^>]*>/) || ['(none)'])[0] + ')');
assert.ok(/pg-night-chip--rain[^>]*--gx:#123456/.test(bridgeHtml), 'and rain reads the bridge too');
assert.ok(/pg-night-chip--temp[^>]*--gx:#fedcba/.test(bridgeHtml), 'and temperature reads the bridge too');
assert.ok(!/--gx:#f87171/.test(bridgeHtml),
  'the mirrors stand down entirely once the bridge is loaded (one grading for the app)');

// ── Regression: the DEFAULT shelter is the user's OWN (user request — "the
// user's shelter is the one shown as default … if the user has packed a
// shelter … that would be the one shown as default"). The placeholder ships as
// 'normal' and EVERY release before this one wrote that placeholder on mount,
// so a stored 'normal' must NOT be read as a choice — otherwise the users this
// default exists for would never get it.
function mountWithPrefs(prefs) {
  const sb = buildSelectionSandbox(prefs, TRIP_A);
  const slot = slotWithDom();
  sb.sb.window.PitchGuidePanel.mount(slot);
  const selected = (slot.innerHTML.match(/value="(own:[^"]+|[a-z]+)" selected/) || [])[1] || null;
  return { html: slot.innerHTML, selected: selected, store: sb.store };
}

// D1) No stored preference at all → the PACKED closet shelter.
const d1 = mountWithPrefs({ trip: '2026-08-22T12:00|Malagon|2' });
assert.equal(d1.selected, 'own:Zpacks Duplex',
  'with no stored preference the user\'s own PACKED shelter is the default (got ' + d1.selected + ')');
assert.ok(d1.html.includes('pg-shelter-badge--packed'),
  'and it carries the In pack badge');
assert.ok(JSON.parse(d1.store['td_pitch_guide_prefs']).shelterTouched === false,
  'the adopted default is NOT recorded as a choice (the closet may change)');

// D2) The pre-change placeholder ('normal', no flag) → still the own shelter.
const d2 = mountWithPrefs({ trip: '2026-08-22T12:00|Malagon|2', shelter: 'normal' });
assert.equal(d2.selected, 'own:Zpacks Duplex',
  'a stored placeholder from an older build does not pin the generic model (got ' + d2.selected + ')');

// D3) A recorded choice sticks — including the generic model, deliberately.
const d3 = mountWithPrefs({
  trip: '2026-08-22T12:00|Malagon|2', shelter: 'normal', shelterTouched: true
});
assert.equal(d3.selected, 'normal',
  'a RECORDED choice survives, even when it is the generic model (got ' + d3.selected + ')');
const d4 = mountWithPrefs({
  trip: '2026-08-22T12:00|Malagon|2', shelter: 'own:Copper Spur 2', shelterTouched: true
});
assert.equal(d4.selected, 'own:Copper Spur 2',
  'a recorded pick of another owned shelter survives the packed-shelter default (got ' + d4.selected + ')');

// D5) A PRE-FLAG payload holding a non-placeholder shelter was necessarily a
// pick (only 'normal' was ever auto-written) → it sticks too.
const d5 = mountWithPrefs({ trip: '2026-08-22T12:00|Malagon|2', shelter: 'own:Copper Spur 2' });
assert.equal(d5.selected, 'own:Copper Spur 2',
  'a pre-flag payload holding another owned shelter is honoured as a choice (got ' + d5.selected + ')');

// D6) Nothing to default to → the generic model, and no crash.
const d6 = (function () {
  const sb = buildSelectionSandbox({ trip: '2026-08-22T12:00|Malagon|2' }, TRIP_A);
  sb.store['td_gear_closet'] = JSON.stringify([]);
  sb.store['td_gear_checklist'] = JSON.stringify({});
  const slot = slotWithDom();
  sb.sb.window.PitchGuidePanel.mount(slot);
  return slot.innerHTML;
})();
assert.ok(d6.includes('value="normal" selected'),
  'a user who owns no shelter falls back to the generic model');

// D7) A chosen shelter that LEFT the closet falls back, never a dangling key.
const d7 = mountWithPrefs({
  trip: '2026-08-22T12:00|Malagon|2', shelter: 'own:Gone From Closet', shelterTouched: true
});
assert.equal(d7.selected, 'own:Zpacks Duplex',
  'a chosen shelter that is no longer owned falls back to the closet default (got ' + d7.selected + ')');

// ── Place-name reading is delegated to the ONE owner (migration group) ────────
// The guide used to answer every place-name question with its own
// `_pgLooksLikeCoords`, whose rule (no space separator) differed from the owner's
// — so a home base the rest of the app named came out of the guide as raw
// numbers. It now hands the DECISION to `RouteUiHelpers.tripPlaceLabel`.
//
// This pins the DELEGATION, not the answer: the owner is stubbed with a
// sentinel, so no local re-implementation of the parse could produce it. The
// stub is also the only way to pin the case that motivated the migration — a
// SPACE-separated pair, which the guide's own rule rejected.
(function () {
  const pitchPath = path.join(__dirname, 'PitchGuidePanel.mjs');
  const pitchPlaceSrc = fs.readFileSync(pitchPath, 'utf8').replace(/\r\n/g, '\n');
  const fnAt = (src, name) => {
    const i = src.indexOf('function ' + name + '(');
    if (i < 0) throw new Error(name + ' not found');
    let depth = 0;
    for (let k = src.indexOf('{', i); k < src.length; k++) {
      if (src[k] === '{') depth++;
      else if (src[k] === '}') { depth--; if (!depth) return src.slice(i, k + 1); }
    }
    throw new Error('unbalanced braces in ' + name);
  };
  // Loads ONE extracted function against a stubbed owner, recording every
  // argument the function passes to it.
  const load = (name, owner) => {
    const seen = [];
    const ctx = {
      console: console, String: String, Object: Object,
      window: {
        RouteUiHelpers: {
          tripPlaceLabel: function (v, role) { seen.push([v, role]); return owner(v, role); },
        },
      },
    };
    vm.createContext(ctx);
    vm.runInContext(fnAt(pitchPlaceSrc, name) + '\n__out = ' + name + ';', ctx);
    return { fn: ctx.__out, seen: seen };
  };

  // The sentinel echoes the WHOLE draft (sorted keys), not just `origin`: a
  // surface that handed the owner a REDUCED draft would look identical if the
  // stub only read the one field it happens to use.
  const draftEcho = (d) => JSON.stringify(d, Object.keys(d || {}).sort());
  const named = load('_pgOriginLabel', function (draft, role) {
    return 'OWNER(' + role + '):' + draftEcho(draft);
  });
  const out = named.fn({ origin: '38.9840,-3.9298', originName: 'Buitrago del Lozoya' });
  assert.equal(out, 'OWNER(origin):{"origin":"38.9840,-3.9298","originName":"Buitrago del Lozoya"}',
    'the guide names the origin through the owner, not its own rule (got ' + out + ')');
  assert.equal(named.seen.length, 1, 'the owner was consulted exactly once');
  assert.equal(named.seen[0][1], 'origin', 'the origin ROLE is the one asked for');

  // Strip comments first: the migration note NAMES the retired rule (that is the
  // point of the note), so a raw substring check would read the documentation
  // as a live second opinion.
  const pitchCode = pitchPlaceSrc
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^[ \t]*\/\/.*$/gm, ' ');
  assert.ok(pitchCode.indexOf('_pgLooksLikeCoords') === -1,
    "the guide's private coordinate rule is gone (the name survives only in prose)");
  assert.ok(pitchCode.indexOf('_pgOriginLabel') !== -1,
    'and the origin label is still read, now through the owner');

  // TWO different degraded paths, and they must not be conflated:
  //  · the owner IS loaded and answers nothing → its answer stands, including
  //    "no name". Substituting a local opinion here would be the second
  //    opinion this migration exists to remove.
  const silent = load('_pgOriginLabel', function () { return null; });
  const silentOut = silent.fn({ originName: 'Buitrago del Lozoya' });
  assert.equal(silent.seen.length, 1, 'the owner was still asked');
  assert.equal(silentOut, null,
    "the owner's \"no name\" is passed through, not second-guessed");
  assert.equal(silent.fn(null), null, 'and an empty draft answers the same way');

  //  · the bridge has NOT loaded → the bare stored field, verbatim. It must not
  //    judge the string: a boot before the bridge shows what was stored rather
  //    than a local rule's reading of it.
  const bareCtx = { console: console, String: String, Object: Object, window: {} };
  vm.createContext(bareCtx);
  vm.runInContext(fnAt(pitchPlaceSrc, '_pgOriginLabel') + '\n__bare = _pgOriginLabel;', bareCtx);
  assert.equal(bareCtx.__bare({ originName: 'Buitrago del Lozoya' }), 'Buitrago del Lozoya',
    'with no bridge the stored name passes through verbatim');
  assert.equal(bareCtx.__bare({ origin: '40.4168 -3.7038' }), '40.4168 -3.7038',
    'and a bare coordinate is NOT reformatted locally — the owner decides that');
  assert.equal(bareCtx.__bare(null), '', 'no draft at all is empty');
})();

// ── A location the provider cannot forecast must not blank the guide ─────
// User report: picking a second trip location replaced the whole panel with
// "Live pitch conditions unavailable" — and took the location picker with it,
// so there was no way back to a place that does have a forecast.
function locationSwitchSandbox(prefs) {
  var store = {
    'td_pitch_guide_prefs': JSON.stringify(prefs || { trip: '2026-08-22T12:00|Malagon|2' })
  };
  var svc = {
    getWeatherData: function (loc) {
      // The second location has no forecast (not fetched / fetch failed).
      if (String(loc).indexOf('Madrid') !== -1) return null;
      return {
        current: { wind: 10, windDeg: 200, gust: 14, temp: 12, rain: 0 },
        days: [
          { current: { wind: 10, windDeg: 200, gust: 14, temp: 12, rain: 0 }, sunrise: '06:00', sunset: '20:00' },
          { current: { wind: 12, windDeg: 210, gust: 16, temp: 8, rain: 5 }, sunrise: '06:01', sunset: '19:59' }
        ]
      };
    }
  };
  var sb = {
    window: {
      // TWO days: the guide is overnight-only and refuses a day trip.
      atReadTripDraft: function () {
        return { origin: 'Malagon', originName: 'Malagon', startDate: '2026-08-22T12:00', durationDays: 2 };
      },
      atWxService: function () { return svc; },
      // The canonical trip-point enumeration (stubbed — its own contract is
      // pinned by js/route-ui-helpers.tests.js).
      RouteUiHelpers: {
        orderedTripPoints: function () { return [{ lat: 40.4, lon: -3.7, name: 'Madrid' }]; }
      },
      localStorage: {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; }
      },
      globalRightInspector: { registerPanel: function () {} }
    },
    console: console, document: {}, Date: Date
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(panelSrc), sb);
  return { sb: sb, store: store };
}

function slotWithLocationPicker() {
  var onChange = null;
  var select = {
    value: '',
    addEventListener: function (type, fn) { if (type === 'change') onChange = fn; },
    setAttribute: function () {},
    getAttribute: function () { return ''; }
  };
  var slot = {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; },
    querySelector: function (q) { return q === '#pgLocationSelect' ? select : null; },
    querySelectorAll: function () { return []; }
  };
  return {
    slot: slot,
    change: function (val) { if (onChange) onChange({ target: { value: val } }); }
  };
}

// A) The reported case: switching to a location the bridge has no data for.
const switchSandbox = locationSwitchSandbox();
const switchDom = slotWithLocationPicker();
switchSandbox.sb.window.PitchGuidePanel.mount(switchDom.slot);
assert.ok(switchDom.slot.innerHTML.includes('pg-day-card'),
  'precondition: the initial location renders the guide');
switchDom.change('Madrid');
const afterSwitch = switchDom.slot.innerHTML;
assert.ok(afterSwitch.includes('pg-day-card') && !afterSwitch.includes('Live pitch conditions unavailable'),
  'a location with no forecast keeps the last good guide instead of blanking the panel');
assert.ok(afterSwitch.includes('pg-location-notice') && afterSwitch.includes('Madrid'),
  'and says which location has no forecast (got: '
  + ((afterSwitch.match(/pg-location-notice[\s\S]{0,140}/) || ['(none)'])[0]) + ')');
assert.ok(afterSwitch.includes('value="Malagon" selected'),
  'the picker goes back to the location the shown forecast belongs to');
assert.equal(JSON.parse(switchSandbox.store['td_pitch_guide_prefs']).location, 'Malagon',
  'and only the usable location is persisted (never the unusable pick)');

// B) With no forecast at all, the empty state still carries the picker — a
// persisted location that cannot be forecast is not a dead end.
const emptySandbox = locationSwitchSandbox({
  trip: '2026-08-22T12:00|Malagon|2', location: 'Madrid'
});
emptySandbox.sb.window.__tdWeatherService = { getWeatherData: function () { return null; } };
const emptyDom = slotWithLocationPicker();
emptySandbox.sb.window.PitchGuidePanel.mount(emptyDom.slot);
assert.ok(emptyDom.slot.innerHTML.includes('Live pitch conditions unavailable'),
  'no forecast anywhere still shows the honest empty state');
assert.ok(emptyDom.slot.innerHTML.includes('id="pgLocationSelect"'),
  'the empty state keeps the location picker (a way back to a place with a forecast)');
assert.ok(emptyDom.slot.innerHTML.includes('value="Malagon"'),
  'and offers the other trip locations');

console.log('PitchGuidePanel.tests.js: All tests passed successfully.');
