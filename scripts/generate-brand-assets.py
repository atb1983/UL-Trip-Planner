#!/usr/bin/env python3
"""Generate all standard-size PNG brand assets from SVG sources.

The committed `assets/*.png` files are the build's real input. Rendering them
from SVG needs `cairosvg`, which needs a working Cairo install — something a
Node-only CI/host (Render, GitHub Actions, a fresh laptop) may not have. The
script therefore:

  1. Provisions a project-local `.venv/` with cairosvg on first run and re-execs
     into it (self-healing locally).
  2. If that cannot produce an importable cairosvg, KEEPS the committed PNGs
     and still writes the favicon data-URI (pure stdlib) so the rest of the
     build — `update-favicons.py` — has what it needs.
  3. Only fails when cairosvg is unusable AND the committed PNGs are missing,
     because then there is genuinely nothing to ship.

Outputs (rendered when possible, otherwise the committed copies are kept):
  assets/favicon-16x16.png            (16x16,   web favicon fallback)
  assets/favicon-32x32.png            (32x32,   web favicon fallback + browser tab)
  assets/apple-touch-icon.png         (180x180, iOS home-screen)
  assets/android-chrome-192x192.png   (192x192, Android home-screen / PWA)
  assets/android-chrome-512x512.png   (512x512, Android splash / PWA)
  assets/og-image.png                 (1200x630, Open Graph social share)

Also writes the data-URI for `assets/favicon.svg` to
`.build-cache/favicon-data-uri.txt` for the GAS-included HTML pages.
"""
import os, sys, subprocess, urllib.parse, venv

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VENV_DIR = os.path.join(ROOT, ".venv")
VENV_PY = os.path.join(VENV_DIR, "bin", "python3")
ASSETS = os.path.join(ROOT, "assets")

REQUIRED_PNGS = (
    "favicon-16x16.png",
    "favicon-32x32.png",
    "apple-touch-icon.png",
    "android-chrome-192x192.png",
    "android-chrome-512x512.png",
    "og-image.png",
)


def committed_pngs_present():
    return all(os.path.isfile(os.path.join(ASSETS, name)) for name in REQUIRED_PNGS)


def ensure_venv():
    """Provision/reuse the local venv and re-exec into it when it works.

    Returns True only when the CURRENT interpreter can import cairosvg. Every
    failure is non-fatal: the caller falls back to the committed PNGs.
    """
    if os.environ.get("TD_SKIP_ASSET_GENERATION") == "1":
        print("== TD_SKIP_ASSET_GENERATION=1 — using the committed PNG assets ==")
        return False

    try:
        if not os.path.exists(VENV_PY):
            print(f"== Bootstrapping venv at {VENV_DIR} ==")
            venv.EnvBuilder(with_pip=True, upgrade_deps=True).create(VENV_DIR)
            subprocess.check_call(
                [VENV_PY, "-m", "pip", "install", "--quiet", "cairosvg"],
                stdout=subprocess.DEVNULL,
            )
            print("  ✓ cairosvg installed")
    except Exception as e:  # venv/pip unavailable, no network, missing Cairo headers…
        print(f"⚠️  could not provision cairosvg: {e}")
        return False

    probe = subprocess.run(
        [VENV_PY, "-c", "import cairosvg"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if probe.returncode != 0:
        print("⚠️  cairosvg is installed but cannot be imported (missing Cairo?)")
        return False

    # Re-exec into the venv so cairosvg is importable for the render below.
    if sys.executable != VENV_PY:
        os.execv(VENV_PY, [VENV_PY] + sys.argv)
    return True


def render_pngs():
    import cairosvg  # only available in the venv python

    JOBS = [
        ("favicon.svg",   "favicon-16x16.png",          16),
        ("favicon.svg",   "favicon-32x32.png",          32),
        ("icon.svg",      "apple-touch-icon.png",       180),
        ("icon.svg",      "android-chrome-192x192.png", 192),
        ("icon.svg",      "android-chrome-512x512.png", 512),
        ("og-image.svg",  "og-image.png",               None),
    ]

    print("== Generating PNG assets ==")
    for svg_name, png_name, size in JOBS:
        svg_path = os.path.join(ASSETS, svg_name)
        png_path = os.path.join(ASSETS, png_name)
        kw = {"write_to": png_path}
        if size is not None:
            kw["output_width"] = size
            kw["output_height"] = size
        cairosvg.svg2png(url=svg_path, **kw)
        print(f"  {svg_name:18s} -> {png_name:30s} {os.path.getsize(png_path):>7d} bytes"
              + (f"  ({size}x{size})" if size else "  (native)"))


def write_data_uri():
    """Stdlib-only: the favicon data-URI is needed even when PNGs are committed."""
    print("\n== Data URI for assets/favicon.svg ==")
    with open(os.path.join(ASSETS, "favicon.svg"), "r") as f:
        svg_text = f.read().strip()
    data_uri = "data:image/svg+xml," + urllib.parse.quote(svg_text, safe="")
    print(f"  Length: {len(data_uri)} chars")
    # Write to .build-cache/ (gitignored) instead of assets/ so the source
    # tree stays clean of generated artifacts.
    cache_dir = os.path.join(ROOT, ".build-cache")
    os.makedirs(cache_dir, exist_ok=True)
    out_path = os.path.join(cache_dir, "favicon-data-uri.txt")
    with open(out_path, "w") as f:
        f.write(data_uri)
    print(f"  Saved to {out_path}")


def main():
    if ensure_venv():
        render_pngs()
    elif committed_pngs_present():
        print("== cairosvg unavailable — keeping the committed PNG assets ==")
    else:
        sys.exit(
            "\n❌ cairosvg is unavailable and the committed PNG assets are missing.\n"
            "   Install it (pip install cairosvg, or make the local .venv work) and re-run.\n"
            "   A Node-only host never needs this: assets/*.png are committed."
        )
    write_data_uri()


if __name__ == "__main__":
    main()
