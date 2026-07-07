"""Mirror the bulk-bar cross-frame lookup fix from
Component_LogicTuner.html into the public dev bundle files.

Both files contain the FULL globalUpdateSelectAllState body that previously
hard-referenced `FloatingBulkActionsBar` only in the local window. Component_
BulkActionsBar.html loads in the parent/top window, so the local symbol is
undefined inside the row iframe. We replace the `local-only typeof` guard
with a `window ?? window.parent ?? window.top` fallback so the bar element
gets revealed whenever any row checkbox is selected.
"""
import sys

EDIT_OLD = (
    "    // Toggle visibility of bulk action bar via reusable component\n"
    "    if (typeof FloatingBulkActionsBar !== 'undefined') {\n"
    "      if (checkedCount > 0) {\n"
    "        FloatingBulkActionsBar.show(checkedCount, 'glm-bulk-actions-bar');\n"
    "        // Hide preview button when multiple rows selected\n"
    "        const barEl = ((window.parent && window.parent.document) || document).getElementById('glm-bulk-actions-bar');\n"
    "        if (barEl) {\n"
    "          const previewBtn = barEl.querySelector('.bulk-preview');\n"
    "          if (previewBtn) {\n"
    "            previewBtn.style.display = checkedCount > 1 ? 'none' : '';\n"
    "          }\n"
    "        }\n"
    "      } else {\n"
    "        FloatingBulkActionsBar.hide('glm-bulk-actions-bar');\n"
    "      }\n"
    "    }\n"
)
EDIT_NEW = (
    "    // Toggle visibility of bulk action bar via reusable component.\n"
    "    // Resolve across frames (#bulk-bar-show) because Component_BulkActionsBar.html\n"
    "    // loads in the parent/top window, not the row iframe.\n"
    "    const barApi = (typeof FloatingBulkActionsBar !== 'undefined' && FloatingBulkActionsBar)\n"
    "                 || (window.parent && typeof window.parent.FloatingBulkActionsBar === 'function' && window.parent.FloatingBulkActionsBar)\n"
    "                 || (window.top && typeof window.top.FloatingBulkActionsBar === 'function' && window.top.FloatingBulkActionsBar);\n"
    "    if (barApi) {\n"
    "      if (checkedCount > 0) {\n"
    "        barApi.show(checkedCount, 'glm-bulk-actions-bar');\n"
    "        // Hide preview button when multiple rows selected\n"
    "        const barEl = ((window.parent && window.parent.document) || document).getElementById('glm-bulk-actions-bar');\n"
    "        if (barEl) {\n"
    "          const previewBtn = barEl.querySelector('.bulk-preview');\n"
    "          if (previewBtn) {\n"
    "            previewBtn.style.display = checkedCount > 1 ? 'none' : '';\n"
    "          }\n"
    "        }\n"
    "      } else {\n"
    "        barApi.hide('glm-bulk-actions-bar');\n"
    "      }\n"
    "    }\n"
)

for path in ("public/logic-tuner.html", "public/index.html"):
    with open(path, "r", encoding="utf-8") as f:
        src = f.read()
    count = src.count(EDIT_OLD)
    if count != 1:
        print(f"ERROR: {path} has {count} matches (expected 1) — anchor mismatch", file=sys.stderr)
        sys.exit(2)
    src = src.replace(EDIT_OLD, EDIT_NEW, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(src)
    print(f"mirrored bulk-bar fix: {path}")
