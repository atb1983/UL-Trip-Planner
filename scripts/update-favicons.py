#!/usr/bin/env python3
"""Replace the emoji-based favicon in HTML files with the new proper SVG favicon.

Two modes:
  sources  - Update GAS root files with the SVG data URI only (GAS can't
             serve binary assets inline). Also handles built artifacts that
             exist on disk (e.g. from a previous build).
  static   - Update `public/*.html` files (the static deploy) with the SVG
             data URI + PNG fallbacks + apple-touch-icon + webmanifest
             link. Use this as a postbuild step AFTER the build regenerates
             `public/index.html` from `Dialog.html`.

Reads the data-URI from `assets/.favicon-data-uri.txt`.
"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")
DATA_URI_FILE = os.path.join(ROOT, ".build-cache", "favicon-data-uri.txt")

mode = sys.argv[1] if len(sys.argv) > 1 else "all"
if mode not in ("sources", "static", "all"):
    sys.exit("Usage: update-favicons.py [sources|static|all]")

if not os.path.exists(DATA_URI_FILE):
    sys.exit(
        f"❌ {DATA_URI_FILE} not found.\n"
        f"   Run 'npm run assets:generate' first to build the favicon data-URI."
    )

with open(DATA_URI_FILE, "r") as f:
    new_data_uri = f.read().strip()

# Two-line format matching the existing style in the HTML files.
svg_link = f'<link rel="icon" type="image/svg+xml"\n    href="{new_data_uri}">'

# Static-deploy fallback block: PNG fallbacks + apple-touch + manifest.
# Paths are relative (`assets/...`), which works on any origin (GAS or static).
fallback_block = (
    '<link rel="alternate icon" type="image/png" sizes="32x32" href="assets/favicon-32x32.png">\n'
    '    <link rel="alternate icon" type="image/png" sizes="16x16" href="assets/favicon-16x16.png">\n'
    '    <link rel="apple-touch-icon" sizes="180x180" href="assets/apple-touch-icon.png">\n'
    '    <link rel="manifest" href="assets/site.webmanifest">'
)

# Match any existing <link rel="icon" ...> block (one or two lines).
link_re = re.compile(
    r'<link\s+rel=["\']icon["\'](?:\s+type=["\'][^"\']+["\'])?'
    r'(?:\s*\n\s*)?'
    r'href=["\'][^"\']*["\']>',
    re.IGNORECASE,
)

# Walk the right directories depending on mode.
targets = []  # list of (path, kind) where kind is "source" or "static"
if mode in ("sources", "all"):
    for name in sorted(os.listdir(ROOT)):
        if name.endswith(".html") and name not in ("index.html",):
            p = os.path.join(ROOT, name)
            with open(p, "r") as f:
                if link_re.search(f.read()):
                    targets.append((p, "source"))
if mode in ("static", "all"):
    public = os.path.join(ROOT, "public")
    if os.path.isdir(public):
        for name in sorted(os.listdir(public)):
            if not name.endswith(".html"):
                continue
            p = os.path.join(public, name)
            with open(p, "r") as f:
                if link_re.search(f.read()):
                    targets.append((p, "static"))

print(f"== Mode: {mode} | {len(targets)} files ==")
for p, kind in targets:
    with open(p, "r") as f:
        content = f.read()
    replacement = svg_link
    if kind == "static":
        replacement = svg_link + "\n    " + fallback_block
    new_content, n = link_re.subn(replacement, content, count=1)
    if n == 0:
        print(f"  [SKIP] {os.path.relpath(p, ROOT)} (no match)")
        continue
    with open(p, "w") as f:
        f.write(new_content)
    label = "[OK]   " + ("(static+fallbacks) " if kind == "static" else "(source, data URI only) ")
    print(f"  {label}{os.path.relpath(p, ROOT)}")
