#!/usr/bin/env python3
"""Generate all standard-size PNG brand assets from SVG sources.

Auto-bootstraps a project-local `.venv/` with cairosvg on first run so the
build is self-healing (no manual `pip install` needed, and no dependency
on `/tmp` which gets cleared on macOS reboot).

Outputs:
  assets/favicon-16x16.png            (16x16,   web favicon fallback)
  assets/favicon-32x32.png            (32x32,   web favicon fallback + browser tab)
  assets/apple-touch-icon.png         (180x180, iOS home-screen)
  assets/android-chrome-192x192.png   (192x192, Android home-screen / PWA)
  assets/android-chrome-512x512.png   (512x512, Android splash / PWA)
  assets/og-image.png                 (1200x630, Open Graph social share)

Also writes the data-URI for `assets/favicon.svg` to
`assets/.favicon-data-uri.txt` for the GAS-included HTML pages.
"""
import os, sys, subprocess, urllib.parse, venv

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VENV_DIR = os.path.join(ROOT, ".venv")
VENV_PY = os.path.join(VENV_DIR, "bin", "python3")
ASSETS = os.path.join(ROOT, "assets")


def ensure_venv():
    """Create the project-local venv + install cairosvg if needed.

    Self-heals the /tmp venv issue from the first iteration: the venv now
    lives in the project tree (gitignored) and is auto-bootstrapped.
    """
    if not os.path.exists(VENV_PY):
        print(f"== Bootstrapping venv at {VENV_DIR} ==")
        try:
            venv.EnvBuilder(with_pip=True, upgrade_deps=True).create(VENV_DIR)
        except Exception as e:
            sys.exit(
                f"\n❌ Failed to create venv: {e}\n"
                f"   On Debian/Ubuntu, install:  sudo apt install python3-venv\n"
                f"   On macOS with Homebrew:    brew install python\n"
                f"   On Alpine:                 apk add python3 py3-pip py3-venv\n"
            )
        try:
            subprocess.check_call(
                [VENV_PY, "-m", "pip", "install", "--quiet", "cairosvg"],
                stdout=subprocess.DEVNULL,
            )
        except subprocess.CalledProcessError as e:
            sys.exit(f"\n❌ Failed to install cairosvg: {e}\n")
        print(f"  ✓ cairosvg installed")
    # Re-exec into the venv so cairosvg is importable
    if sys.executable != VENV_PY:
        os.execv(VENV_PY, [VENV_PY] + sys.argv)


def main():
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


if __name__ == "__main__":
    ensure_venv()
    main()
