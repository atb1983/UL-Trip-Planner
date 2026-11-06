/**
 * DeadWeightAudit.mjs — the ONE used / never-used verdict.
 * =============================================================================
 * Two surfaces ask the same question of the same rows: "did you use this?" The
 * pack flow's Dead Weight stage (`GearPackEditModal.mjs`, an ES module) and the
 * finished trip's "Packed gear review" (`ActiveTripView.mjs`, a classic include
 * with no `import` by design). Each had its own copy of the verdict — its own
 * wording, its own `aria-pressed` direction, its own title and its own class
 * spelling — so a fix landed on one list and the other kept the old answer.
 *
 * THIS MODULE OWNS THAT CONTROL. A caller supplies the facts about the row
 * (unused? editable? which classes and data attributes its own wiring reads) and
 * gets the markup back. Everything that carries meaning is decided here:
 *   - the label ("Used" / "Unused") and the title that says what a press does;
 *   - `aria-pressed`: TRUE when the row reads as USED, so it flips with the
 *     label and never disagrees with the word on screen;
 *   - the pressed/state class is derived from the SAME `unused` flag, never
 *     passed in separately (a caller that had to restate it is how the two
 *     lists drifted apart);
 *   - a read-only row renders the verdict as a tag, not as a button.
 *
 * The SHELLS stay with their owners: groups, sort, filters, totals, the reason
 * box and the after-trip stamp are properties of one surface, not of the
 * verdict, so they are not merged here.
 *
 * `window.DeadWeightAudit` is the bridge the classic include reads. It is
 * written ONCE, by this module, and has exactly one reader — a documented seam,
 * not a general-purpose global; the pack modal imports this file directly.
 */

function _dwEsc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * The verdict control for one audit row.
 *
 * @param {object} model
 *   base        {string} class prefix ('gp-em-dw' | 'at-dw-audit')
 *   unused      {boolean} the row is marked never used
 *   editable    {boolean} a press is allowed here (else it is a tag)
 *   toggleClass {string}  full class of the button (default `<base>-toggle`)
 *   tagClass    {string}  full class of the tag (default `<base>-tag`)
 *   toggleStateClass {object} { used, unused } suffix on the BUTTON's class
 *   tagStateClass    {object} { used, unused } suffix on the TAG's class
 *   toggleAttrs {string}  the surface's own data attributes (wiring)
 *   label       {string}  translated verdict text
 *   title       {string}  translated description of what a press does
 *   iconHtml    {string}  trusted icon markup (owner-rendered)
 * @returns {string} markup
 */
export function deadWeightVerdict(model) {
  var m = model || {};
  var base = String(m.base || 'dw');
  var unused = m.unused === true;
  var toggleClass = String(m.toggleClass || (base + '-toggle'));
  var tagClass = String(m.tagClass || (base + '-tag'));
  // The BUTTON and the TAG carry different state vocabularies on purpose — one
  // surface spells its pressed tint `.unused`, the other `is-bad` — so each gets
  // its own map rather than a single suffix stretched over both.
  var toggleState = m.toggleStateClass || m.stateClass || { used: 'used', unused: 'unused' };
  var tagState = m.tagStateClass || m.stateClass || { used: 'used', unused: 'unused' };
  var toggleSuffix = unused ? String(toggleState.unused || '') : String(toggleState.used || '');
  var tagSuffix = unused ? String(tagState.unused || '') : String(tagState.used || '');
  var cls = toggleSuffix ? (toggleClass + ' ' + toggleSuffix) : toggleClass;
  var tagCls = tagSuffix ? (tagClass + ' ' + tagSuffix) : tagClass;
  var icon = String(m.iconHtml || '');
  var text = _dwEsc(m.label || (unused ? 'Unused' : 'Used'));
  if (m.editable !== true) {
    return '<span class="' + tagCls + '">' + icon + text + '</span>';
  }
  return '<button type="button" class="' + cls + '"'
    + (m.toggleAttrs ? ' ' + m.toggleAttrs : '')
    // Used is the pressed state: the button says "this row is used" and a press
    // flips it, so the pressed flag and the word can never tell two stories.
    + ' aria-pressed="' + (unused ? 'false' : 'true') + '"'
    + (m.title ? ' title="' + _dwEsc(m.title) + '"' : '')
    + '>' + icon + text + '</button>';
}

// The classic include's only door into this module (see the header).
if (typeof window !== 'undefined') {
  window.DeadWeightAudit = { verdict: deadWeightVerdict };
}
