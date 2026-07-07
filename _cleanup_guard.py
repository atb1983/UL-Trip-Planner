"""Drop dead `typeof document !== 'undefined'` guard from public/index.html.

The guard sits inside `window.globalRefreshLogicManager` and is always true
in a browser context. Pure dead-code style — strip it.
"""
PATH = "public/index.html"
with open(PATH, "r", encoding="utf-8") as f:
    src = f.read()

old = (
    "    if (typeof hideFn === 'function') hideFn();\n"
    "    if (typeof document !== 'undefined') {\n"
    "      document.querySelectorAll('#glm-loading-spinner').forEach(sp => {\n"
    "        sp.classList.add('hidden');\n"
    "        sp.style.display = 'none';\n"
    "      });\n"
    "    }"
)
new = (
    "    if (typeof hideFn === 'function') hideFn();\n"
    "    document.querySelectorAll('#glm-loading-spinner').forEach(sp => {\n"
    "      sp.classList.add('hidden');\n"
    "      sp.style.display = 'none';\n"
    "    });"
)
n = src.count(old)
assert n == 1, f"expected 1 match, got {n}"
src = src.replace(old, new, 1)
with open(PATH, "w", encoding="utf-8") as f:
    f.write(src)
print(f"removed dead guard; {n} replacement applied to {PATH}")
