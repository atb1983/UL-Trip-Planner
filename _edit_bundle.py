"""Surgical edits to public/index.html: loadGearLogicManager polish.

Fixes applied:
- Helper insertion at top of function with null-container guard.
- Cache-path tail: lookup → helper call (call positioned AFTER innerHTML
  so the spinner DOM exists in the querySelectorAll scan).
- Refresh hideFn site: belt-and-suspenders `#glm-loading-spinner` cleanup.
"""
PATH = "public/index.html"

with open(PATH, "r", encoding="utf-8") as f:
    src = f.read()

old1 = (
    "  function loadGearLogicManager() {\n"
    "    console.log(\"[LOGIC TUNER] loadGearLogicManager() called\");"
)
new1 = """  function loadGearLogicManager() {
    console.log("[LOGIC TUNER] loadGearLogicManager() called");
    // Local helper: hide the GLM loading overlay AND any/all
    // #glm-loading-spinner nodes inside this dialog. Two elements share the
    // id (onboarding + toolbar spinners rendered by render()), so use
    // querySelectorAll. Belt-and-suspenders against a render path that
    // ships the spinner div without the `.hidden` class.
    const hideGlmOverlayAndSpinner = () => {
      const fn = (typeof window.glmHideLoadingOverlay === 'function' && window.glmHideLoadingOverlay)
              || (window.parent && typeof window.parent.glmHideLoadingOverlay === 'function' && window.parent.glmHideLoadingOverlay)
              || (window.top && typeof window.top.glmHideLoadingOverlay === 'function' && window.top.glmHideLoadingOverlay);
      if (typeof fn === 'function') fn();
      // Guard against null `container`: the iframe fallback below may leave it null,
      // and `null.querySelectorAll` throws TypeError. Fall back to document scope,
      // which is safe because `#glm-loading-spinner` only exists inside this dialog.
      const root = container || document;
      root.querySelectorAll('#glm-loading-spinner').forEach(sp => {
        sp.classList.add('hidden');
        sp.style.display = 'none';
      });
    };"""
assert old1 in src, "edit-1 anchor missing"
src = src.replace(old1, new1, 1)
print("edit 1 OK (helper inserted with null guard)")

# Edit 2: cache-path/server-fetch path tail.
# Original order in file: innerHTML; restore; sort; lookup; if-hide.
old2 = (
    "        container.innerHTML = html;\n"
    "        window.globalRestoreAllFilters();\n"
    "        window.globalSortLogicTableByDefault();\n"
    "        const hideFn = window.glmHideLoadingOverlay || \n"
    "                       (window.parent && window.parent.glmHideLoadingOverlay) || \n"
    "                       (window.top && window.top.glmHideLoadingOverlay);\n"
    "        if (typeof hideFn === 'function') hideFn();"
)
new2 = (
    "        container.innerHTML = html;\n"
    "        window.globalRestoreAllFilters();\n"
    "        window.globalSortLogicTableByDefault();\n"
    "        hideGlmOverlayAndSpinner();"
)
assert old2 in src, "edit-2 anchor missing"
src = src.replace(old2, new2, 1)
print("edit 2 OK (cache-path helper call AFTER innerHTML)")

# Edit 3: window.globalRefreshLogicManager refresh hideFn site.
old3 = (
    "    const hideFn = window.glmHideLoadingOverlay || \n"
    "                   (window.parent && window.parent.glmHideLoadingOverlay) || \n"
    "                   (window.top && window.top.glmHideLoadingOverlay);\n"
    "    if (typeof hideFn === 'function') hideFn();"
)
new3 = (
    "    const hideFn = window.glmHideLoadingOverlay ||\n"
    "                   (window.parent && window.parent.glmHideLoadingOverlay) ||\n"
    "                   (window.top && window.top.glmHideLoadingOverlay);\n"
    "    if (typeof hideFn === 'function') hideFn();\n"
    "    if (typeof document !== 'undefined') {\n"
    "      document.querySelectorAll('#glm-loading-spinner').forEach(sp => {\n"
    "        sp.classList.add('hidden');\n"
    "        sp.style.display = 'none';\n"
    "      });\n"
    "    }"
)
assert old3 in src, "edit-3 anchor missing"
src = src.replace(old3, new3, 1)
print("edit 3 OK (refresh hideFn belt-and-suspenders)")

with open(PATH, "w", encoding="utf-8") as f:
    f.write(src)
print(f"wrote {PATH} len={len(src)}")
