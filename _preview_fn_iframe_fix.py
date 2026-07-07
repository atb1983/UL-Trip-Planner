"""Add a sibling #modal-body iframe.contentWindow tier to every previewFn
chain referencing globalShowGearPreview, then declare a `previewIframe` local
where the enclosing function has no `iframe` in scope.

Fixes: clicking the ⚙️ PACK LIST OPTIMIZER "➕ Add Rule ..." button at runtime
when the current window lacks `globalShowGearPreview` but the modal-body
sub-iframe's contentWindow has it. The previous 3-tier fallback (local ||
parent || top) missed the sibling iframe tier even though the function ALREADY
detects that iframe for its other DOM lookups.
"""

import re
import sys

# Two distinct visual patterns of the 3-tier chain that need upgrading.
#
# Pattern A (source files): 6-space continuation under `const previewFn =` on its own line.
PATTERN_A_OLD = """    const previewFn =
      (typeof window.globalShowGearPreview === 'function' && window.globalShowGearPreview) ||
      (window.parent && typeof window.parent.globalShowGearPreview === 'function' && window.parent.globalShowGearPreview) ||
      (window.top    && typeof window.top.globalShowGearPreview    === 'function' && window.top.globalShowGearPreview);"""

PATTERN_A_NEW = """    const previewFn =
      (typeof window.globalShowGearPreview === 'function' && window.globalShowGearPreview) ||
      (iframe && iframe.contentWindow && typeof iframe.contentWindow.globalShowGearPreview === 'function' && iframe.contentWindow.globalShowGearPreview) ||
      (window.parent && typeof window.parent.globalShowGearPreview === 'function' && window.parent.globalShowGearPreview) ||
      (window.top    && typeof window.top.globalShowGearPreview    === 'function' && window.top.globalShowGearPreview);"""

# Pattern B (bundle + globalEditLogicRule sites): single-line `const previewFn = ...`
# with 20-space continuation. Sites 2/4/6 (globalEditLogicRule) need previewIframe declared;
# sites 1/3/5 (globalAddNewLogicRulePrompt) ALREADY have `iframe` and so do NOT need the declaration.
PATTERN_B_WITH_IFRAME_OLD = """    const previewFn = (typeof window.globalShowGearPreview === 'function' && window.globalShowGearPreview) ||
                    (window.parent && typeof window.parent.globalShowGearPreview === 'function' && window.parent.globalShowGearPreview) ||
                    (window.top && typeof window.top.globalShowGearPreview === 'function' && window.top.globalShowGearPreview);"""

PATTERN_B_WITH_IFRAME_NEW = """    const previewFn = (typeof window.globalShowGearPreview === 'function' && window.globalShowGearPreview) ||
                    (iframe && iframe.contentWindow && typeof iframe.contentWindow.globalShowGearPreview === 'function' && iframe.contentWindow.globalShowGearPreview) ||
                    (window.parent && typeof window.parent.globalShowGearPreview === 'function' && window.parent.globalShowGearPreview) ||
                    (window.top && typeof window.top.globalShowGearPreview === 'function' && window.top.globalShowGearPreview);"""

PATTERN_B_NO_IFRAME_OLD = """    const previewFn = (typeof window.globalShowGearPreview === 'function' && window.globalShowGearPreview) ||
                    (window.parent && typeof window.parent.globalShowGearPreview === 'function' && window.parent.globalShowGearPreview) ||
                    (window.top && typeof window.top.globalShowGearPreview === 'function' && window.top.globalShowGearPreview);"""

PATTERN_B_NO_IFRAME_NEW = """    const previewIframe = document.querySelector('#modal-body iframe');
    const previewFn = (typeof window.globalShowGearPreview === 'function' && window.globalShowGearPreview) ||
                    (previewIframe && previewIframe.contentWindow && typeof previewIframe.contentWindow.globalShowGearPreview === 'function' && previewIframe.contentWindow.globalShowGearPreview) ||
                    (window.parent && typeof window.parent.globalShowGearPreview === 'function' && window.parent.globalShowGearPreview) ||
                    (window.top && typeof window.top.globalShowGearPreview === 'function' && window.top.globalShowGearPreview);"""


def patch_file(path, patterns):
    """Apply each (old, new) pair once via str.replace."""
    src = open(path, 'r', encoding='utf-8').read()
    changes = []
    for label, old, new in patterns:
        count = src.count(old)
        if count == 0:
            print(f"  [{path}] {label}: NOT FOUND (skipped)")
            continue
        if 'allow_multiple' in label:
            assert count >= 1
            src = src.replace(old, new)
        else:
            assert count == 1, f"  [{path}] {label}: expected exactly 1 match, found {count}"
            src = src.replace(old, new, 1)
        changes.append((label, count))
        print(f"  [{path}] {label}: replaced {count} occurrence(s)")
    open(path, 'w', encoding='utf-8').write(src)
    return changes


def main():
    # ------------------------------------------------------------------
    # Component_LogicTuner.html
    #   Site 1 (globalAddNewLogicRulePrompt L1130): PATTERN_A — uses `iframe`
    #   Site 2 (globalEditLogicRule          L2552): PATTERN_B_NO_IFRAME — no `iframe`
    # ------------------------------------------------------------------
    print("\n[Component_LogicTuner.html]")
    patch_file('Component_LogicTuner.html', [
        ('SITE 1 (globalAddNewLogicRulePrompt, has iframe)', PATTERN_A_OLD, PATTERN_A_NEW),
        ('SITE 2 (globalEditLogicRule, NO iframe)', PATTERN_B_NO_IFRAME_OLD, PATTERN_B_NO_IFRAME_NEW),
    ])

    # ------------------------------------------------------------------
    # public/logic-tuner.html — mirrors Component_LogicTuner.html
    # ------------------------------------------------------------------
    print("\n[public/logic-tuner.html]")
    patch_file('public/logic-tuner.html', [
        ('SITE 3 (globalAddNewLogicRulePrompt, has iframe)', PATTERN_A_OLD, PATTERN_A_NEW),
        ('SITE 4 (globalEditLogicRule, NO iframe)', PATTERN_B_NO_IFRAME_OLD, PATTERN_B_NO_IFRAME_NEW),
    ])

    # ------------------------------------------------------------------
    # public/index.html — bundle, both sites use single-line 20-space continuation
    # ------------------------------------------------------------------
    print("\n[public/index.html]")
    # Site 5 (globalAddNewLogicRulePrompt) — HAS iframe
    # Site 6 (globalEditLogicRule)           — NO iframe
    # Both use the same PATTERN_B_*_OLD visual layout in the bundle.
    # Order: do NO_IFRAME first (globalEditLogicRule) to avoid changing its
    # surrounding lines; then WITH_IFRAME (globalAddNewLogicRulePrompt) — both
    # match distinct old/new strings so order doesn't matter.
    patch_file('public/index.html', [
        ('SITE 5 (globalAddNewLogicRulePrompt, has iframe)', PATTERN_B_WITH_IFRAME_OLD, PATTERN_B_WITH_IFRAME_NEW),
        ('SITE 6 (globalEditLogicRule, NO iframe)', PATTERN_B_NO_IFRAME_OLD, PATTERN_B_NO_IFRAME_NEW),
    ])


if __name__ == '__main__':
    main()
    print("\nDone.")
