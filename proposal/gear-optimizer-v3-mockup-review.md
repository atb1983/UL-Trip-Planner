# Gear Optimizer v3 Mockup — Review

**Date:** 2026-08-16
**Reviewed file:** `proposal/gear-optimizer-v3-mockup.html`
**Reviewer:** Codebuff agent
**Note:** The mockup was actively being edited while this review was written (it grew from ~3,286 to ~3,368 lines during the read — e.g., the Copy Checklist button got wired mid-review). Some findings may already be addressed; re-verify before acting.

---

## 1. The good — genuinely strong

- **The Trip Simulator drawer is the best new idea.** Four condition pills (temp / weather / style / activity) with proper popover pickers is a big step up from v2's static hero. The temp slider with quick presets is clean, and the radial gauge + pack-weight metrics give it a "mission computer" feel that matches the Active Trip aesthetic.
- **Modals are well-scoped.** Layering Anatomy (mannequin zones + thermal stack progression + band switcher) and the Pack Summary (packed / worn / consumables split with role badges) are both conceptually tight and demo well.
- **The toolbar ribbon is better than v2.** Search + Filters pill in one cluster, activity pills above — less sprawl.
- **"Gaps Only" / Wildcards / Heavy quick-filters** are a genuinely useful idea (search that filters by gap state, not just name).

---

## 2. Bugs that will actually break in the browser

1. **Pressing Escape throws a ReferenceError — `closePackModal` is never defined** (only called, in the global `keydown` handler). Since it's a *global* keydown listener, **every** Escape press throws, and everything after it in that handler (closeAnatomyModal, closeAllSimPickers, popover close) silently dies. **Fix (one line):** `const closePackModal = () => { packModal.hidden = true; };`
2. **Pack-summary modal close wiring** — the header ✕ and Done buttons rely on `closePackModal` (undefined, see above). The anatomy modal's `closeAnatomyModal` *is* defined; the pack one isn't.

---

## 3. Logic contradictions (works, but says things that aren't true)

3. **Auto-Optimize adds winter gear at any temperature and claims it saves weight.** The `s.must` branch has no temperature guard — at 25°C sunny, it happily adds the 300g Eos Parka + 150g shell + 145g Capilene, and the button still advertises **"−380g"**. Adding a down parka to solve cold gaps *adds* ~600g; the "saved" number is fabricated and never derived from anything. At minimum: gate `must` behind the cold check, and make the badge reflect the actual delta (it should go **+Xg** when it's adding gear).
4. **Trip Style has zero effect on the model.** Overnight vs Day Fastpack changes nothing — the pack summary still includes the tent, stakes, and cook kit in "Day" mode. It's the most interactive parameter and it's cosmetic.
5. **Weather is ~90% cosmetic.** Rain/snow/wind change the anatomy badge icon and one branch of auto-opt; they don't alter required layers (rain should force shell), don't touch the pack list, and the coverage strip ignores them entirely.
6. **The Score is computed from closet weight, not coverage.** `100 − (weight > 4500 ? 25 : 5)` → you always score 95 "Dialed" even with zero cold-weather gear and every band red. The gauge and the "Dialed" label contradict the actual matrix state right next to them. Score should derive from coverage state across bands.

---

## 4. Regressions vs the v2 we already shipped

7. **The coverage heatstrip went back to a single activity.** v2 fixed the false-safety strip with n/4 fractions per segment; v3 computes `activeAct === 'all' ? 'hiking' : activeAct` — under All, it's a pure Hiking read. That's the exact issue the last review flagged ("hikers won't assume their cycling kit is winter-ready").
8. **Compact "Span" is decorative.** Every activity card shows a static `<0°C → 25°C+` gradient regardless of the items in it — v2's compact cards showed *derived* covered ranges. Either derive the span from the layer items or drop the badge.
9. **No pinned "Any-temperature" row.** Wildcard items now repeat inside every temperature band (the same Merino Tee in 8 cells). v2's pinned wildcard row was praised in the last audit as "conceptually clear and visually distinct" — v3 silently regressed it.
10. **Swap doesn't swap.** The popover's 🔄 Swap just shows a toast — the cell occupant doesn't change and nothing is exchanged. v2 implemented a real two-way best-for exchange. In a mockup that's tolerable, but it's already a solved problem.

---

## 5. Port blockers (AGENTS.md gates you'll hit)

11. **Three `prompt()` calls** (edit weight, create-item name + weight). AGENTS.md §5.3 bans new prompt/alert/confirm — these will have to become inline editors or the canonical dialog on the port.
12. **Perf:** the temp slider re-renders the *entire matrix* on every `input` tick. Fine for a mockup; will be janky with a real closet. Throttle or update only metrics on slider move, full render on commit.
13. **Anatomy buttons are everywhere** — group-row header *and* every data row *and* compact cards *and* the sim header. Each band showing "🧥 Anatomy Preview" plus each activity row showing "🧥 Anatomy" is redundant chrome; pick one level (row-level is enough). Also compact's anatomy button hardcodes `range5_8` regardless of the sim temp.
14. **Score gauge dashoffset** uses `100 − score` against a `dasharray: 100` circle whose real circumference is ~94.2 (r=15) — tiny visual gap, but if we reuse the canonical ring (like `at-ov-score`) it's solved for free.
15. Minor: cat-rail weight shows raw `1234g` (no kg, no comma); the 0–5°C bands share identical purple and 5–15°C share identical cyan (v2's per-band ramp was more legible); filter checkboxes are `div`s without `role="checkbox"`.

---

## 6. Verdict

**Conceptually a clear step forward — the simulator drawer, anatomy, and pack summary are the right direction and worth porting.** But the *math* needs to be honest before it's demo-ready: the score, the auto-opt plan, and the "-380g" claim currently tell stories that contradict the matrix sitting next to them, and the Escape crash is a headline bug. The v2 decisions we already made (n/4 strip, derived compact spans, pinned wildcard row, real swap) shouldn't silently regress.

**Suggested priority order:**
1. Fix the Escape `closePackModal` crash.
2. Gate Auto-Optimize by temperature + make the weight delta honest (add = +Xg).
3. Derive the Score from coverage state, not total closet weight.
4. Re-add the n/4 activity fraction to the heatstrip under the All filter.
5. Make Trip Style (and ideally Weather) actually affect the pack summary.
6. Then polish (compact span derivation, wildcard row, anatomy button redundancy, prompt → inline editors on port).
