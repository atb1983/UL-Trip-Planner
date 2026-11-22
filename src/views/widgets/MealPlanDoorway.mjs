/**
 * MealPlanDoorway.mjs — the meal planner's doorway, for the hydration surfaces.
 * ============================================================================
 *
 * The compact card and its full widget both point at the Hydration & Nutrition
 * panel, and both had their own copy of the same three-part action: build the
 * line that states the plan's progress, open the panel (canonical
 * `globalShowPanel`, direct inspector mount as the pre-load fallback), and wire
 * the control so its tap does not fall through to the card's whole-surface tap.
 * Two copies of an opener is how one surface gains a fallback the other lacks,
 * so the doorway lives here once.
 *
 * WHAT IT IS NOT
 * --------------
 * It does not compute progress: that is `services/MealPlanBrief.mjs` (the
 * planner over the user's picks), and the numbers arrive as `brief`. This module
 * only turns them into one line of UI and the door it sits on.
 *
 * Text goes through the caller's `t` and `esc`: the two widgets own their i18n
 * and escaping helpers, and a third copy of either is the drift this
 * consolidation is meant to stop.
 */

// The served path, like every other module in this directory: the widget ships
// at `/js/widgets/` and the service at `/js/services/`. (A relative specifier
// cannot name it — the source tree and the served tree have different depths —
// so the suite inlines this module rather than importing it through Node.)
import { mealPlanSummaryText } from '/js/services/MealPlanBrief.mjs';

/**
 * The compact card's meal line.
 *
 * A planned trip reads "3 servings · 50% of the day" — the panel's own headline
 * — and an unplanned one says so plainly rather than reporting "0%", which
 * looks like a measured shortfall instead of a step not taken yet.
 *
 * The sentence itself is `mealPlanSummaryText` (services/MealPlanBrief.mjs), the
 * ONE wording the full widget's dashboard badge also uses.
 *
 * @param {?{servings: number, coveragePct: number, hasPicks: boolean}} brief
 * @param {function(string, string=): string} t
 * @param {function(*): string} esc
 * @param {?{toBuy: number, total: number}} [shop]
 * @returns {string} markup, or '' when there is no plan to state
 */
function _mealIco() {
  try {
    var U = (typeof window !== 'undefined') ? window.UL_ICONS : null;
    return (U && U.svgMeal) || '';
  } catch (_) { return ''; }
}

export function mealPlanLineHtml(brief, t, esc, shop) {
  if (!brief) return '';
  var has = !!brief.hasPicks;
  var txt = mealPlanSummaryText(brief, t);
  var shopTxt = '';
  var shopAria = '';
  if (shop && Number(shop.total) > 0) {
    var toBuy = Math.max(0, Math.round(Number(shop.toBuy) || 0));
    if (toBuy > 0) {
      shopTxt = t('widget.hydration.readyIngredientsToBuy', '{n} ingredients to buy').replace('{n}', String(toBuy));
      shopAria = t('widget.hydration.mealsShopAriaToBuy', '{n} ingredients to buy').replace('{n}', String(toBuy));
    } else {
      shopTxt = t('widget.hydration.readyIngredientsBought', 'All ingredients bought');
      shopAria = t('widget.hydration.mealsShopAriaBought', 'all ingredients bought');
    }
  }
  if (shopTxt) txt += ' · ' + shopTxt;
  // GREEN MEANS BOUGHT (user report 2026-11-22: the row was green with "3
  // ingredients to buy" printed on it). The row used to be styled by `has`
  // alone — whether the plan existed — so a shopping list still outstanding
  // was painted as done. Green is now reserved for a plan whose ingredients are
  // all in hand; a planned-but-shopping trip reads amber, like an empty one,
  // because both are still a step to take. With no shopping seam the claim
  // cannot be made, so it is not made: the row stays amber.
  var bought = !!(shop && Number(shop.total) > 0 && Math.max(0, Math.round(Number(shop.toBuy) || 0)) === 0);
  var state = !has ? ' is-empty' : (bought ? ' is-planned' : ' is-shopping');
  // The spoken label agrees with the visible line on ONE serving (see
  // `mealPlanSummaryText`): a card that says "1 serving" out loud as "1
  // servings picked" is the same error in a second place.
  var one = Number(brief.servings) === 1;
  var aria = has
    ? t(one ? 'widget.hydration.mealsAriaOne' : 'widget.hydration.mealsAria',
      one ? 'Open the meal planner — {n} serving picked, {pct}% of the day covered'
        : 'Open the meal planner — {n} servings picked, {pct}% of the day covered')
        .replace('{n}', String(brief.servings)).replace('{pct}', String(brief.coveragePct))
    : t('widget.hydration.mealsAriaNone', 'Open the meal planner — no meals picked yet');
  if (shopAria) aria += ' · ' + shopAria;
  return '<button type="button" class="ht-meals' + state + '" data-ht-meals="1"'
    + ' title="' + esc(aria) + '" aria-label="' + esc(aria) + '">'
    + '<span class="ht-meals-ico" aria-hidden="true">' + _mealIco() + '</span>'
    + '<span class="ht-meals-txt">' + esc(txt) + '</span>'
    + '<span class="ht-meals-chev" aria-hidden="true">›</span>'
    + '</button>';
}

/**
 * Open the Hydration & Nutrition panel.
 *
 * `globalShowPanel` is the canonical opener (the same one the sidebar uses); the
 * direct inspector mount covers a page where the shell's panel registry is not
 * answering yet. Both land on the same surface — the panel is registered in
 * index-shell.html.
 */
export function openMealsPanel() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      if (window.globalShowPanel('hydration-and-nutrition')) return;
    }
  } catch (_) { /* fall through to the direct mount */ }
  try {
    if (typeof window !== 'undefined' && window.globalRightInspector &&
        typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('hydration-and-nutrition');
    }
  } catch (_) { /* the sidebar button is the other way in */ }
}

/**
 * Wire the line. It stops the click: the card it sits on opens the hydration
 * PLANNER on a tap, and this control opens the MEAL planner, so without this a
 * press would open the wrong surface underneath it.
 */
export function wireMealPlanLine(slotEl) {
  if (!slotEl || typeof slotEl.querySelector !== 'function') return;
  var btn = null;
  try { btn = slotEl.querySelector('[data-ht-meals]'); } catch (_) { btn = null; }
  if (!btn || btn._wired || typeof btn.addEventListener !== 'function') return;
  btn._wired = true;
  btn.addEventListener('click', function (e) {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    openMealsPanel();
  });
}

