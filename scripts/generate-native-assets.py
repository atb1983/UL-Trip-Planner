#!/usr/bin/env python3
"""Generate the Capacitor native app icons and splash screens for mobile/.

Derives every raster under mobile/ios and mobile/android from the canonical
brand SVGs (assets/icon.svg, assets/logo-stacked.svg) using the same
project-local cairosvg venv as scripts/generate-brand-assets.py, so the
native projects never carry hand-edited raster assets.

Design decisions (match the brand system in assets/README.md):

  * Icon  -> assets/icon.svg  (blue gradient rounded square + sun + two
             peaks). Rendered full-bleed for iOS (the platform mask applies
             its own squircle) and for the Android legacy PNG launchers.
  * Adaptive foreground -> the same artwork with the rounded-square
             background removed and scaled to ~78% so the peaks/sun stay
             inside the Android safe zone; the adaptive background layer is
             a solid brand blue (values/ic_launcher_background.xml).
  * Splash -> assets/logo-stacked.svg on the app's dark navy #0b1021
             (site.webmanifest background_color). The wordmark is derived
             as a light variant (white TD monogram, slate subtitle) so it
             reads on dark — no separate asset file needed; the canonical
             stacked SVG remains the single source.

Outputs (overwritten in place, matching the Capacitor scaffold layout):

  iOS  Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png   1024x1024
       Assets.xcassets/Splash.imageset/splash-2732x2732*.png   2732x2732 (1x/2x/3x)
  Android res/mipmap-{m,h,x,xx,xxx}hdpi/ic_launcher.png        48/72/96/144/192
       res/mipmap-{m,h,x,xx,xxx}hdpi/ic_launcher_round.png     48/72/96/144/192
       res/mipmap-{m,h,x,xx,xxx}hdpi/ic_launcher_foreground.png 108/162/216/324/432
       res/drawable/splash.png                                 480x320 (default)
       res/drawable-port-{m,h,x,xx,xxx}hdpi/splash.png         portrait splash
       res/drawable-land-{m,h,x,xx,xxx}hdpi/splash.png         landscape splash
       res/values/ic_launcher_background.xml                   brand blue

Usage:
  python3 scripts/generate-native-assets.py
"""
import importlib.util
import os
import re
import sys

SCRIPTS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(SCRIPTS)
ASSETS = os.path.join(ROOT, "assets")

# Reuse the exact venv bootstrap from the web brand-asset generator so the
# native pipeline never installs its own copy of cairosvg.
_spec = importlib.util.spec_from_file_location(
    "generate_brand_assets", os.path.join(SCRIPTS, "generate-brand-assets.py")
)
_gba = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_gba)  # noqa: WPS421 — executes the shared module
ensure_venv = _gba.ensure_venv
VENV_PY = _gba.VENV_PY

# cairosvg only exists in the project venv. After __main__ re-execs into it,
# this module-level import becomes available to every helper below; a local
# `import cairosvg` inside main() would NOT be visible to the helpers.
if sys.executable == VENV_PY:
    import cairosvg  # noqa: E402 — import after the venv re-exec

ANDROID_RES = os.path.join(ROOT, "mobile", "android", "app", "src", "main", "res")
IOS_XC = os.path.join(
    ROOT, "mobile", "ios", "App", "App", "Assets.xcassets"
)

# Density name -> px size for the Android launcher icons.
LEGACY_DENSITIES = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}
# Adaptive foreground renders the 108dp canvas at each density.
FOREGROUND_DENSITIES = {
    "mdpi": 108,
    "hdpi": 162,
    "xhdpi": 216,
    "xxhdpi": 324,
    "xxxhdpi": 432,
}
# Portrait splash sizes already used by the Capacitor scaffold (320x480 scale).
PORT_SPLASH = {
    "mdpi": (320, 480),
    "hdpi": (480, 800),
    "xhdpi": (720, 1280),
    "xxhdpi": (960, 1600),
    "xxxhdpi": (1280, 1920),
}
# Landscape splash sizes already used by the Capacitor scaffold.
LAND_SPLASH = {
    "mdpi": (480, 320),
    "hdpi": (800, 480),
    "xhdpi": (1280, 720),
    "xxhdpi": (1600, 960),
    "xxxhdpi": (1920, 1280),
}

NAVY = "#0b1021"  # site.webmanifest background_color / app canvas
BRAND_BLUE = "#1d4ed8"  # gradient end, adaptive-icon background


def _load_svg(name):
    with open(os.path.join(ASSETS, name), encoding="utf-8") as f:
        return f.read()


def _strip_svg_wrapper(svg):
    """Return the inner content of an <svg> document (drop the root tag)."""
    svg = re.sub(r"^\s*<\?xml[^>]*\?>\s*", "", svg)
    svg = re.sub(r"^\s*<svg[^>]*>\s*", "", svg)
    svg = re.sub(r"\s*</svg>\s*$", "", svg)
    return svg


def _light_wordmark(svg):
    """Recolor the stacked logo's wordmark for dark backgrounds."""
    return (
        svg.replace('fill="#1d4ed8"', 'fill="#ffffff"')  # TD monogram
        .replace('fill="#475569"', 'fill="#cbd5e1"')      # Trip Dialed subtitle
    )


def _icon_svg_full_bleed():
    """icon.svg with the rounded background square extended to the full
    canvas (rx=0). iOS and legacy Android launchers apply their own mask,
    and App Store submission rejects icons with alpha channels — so the
    artwork must be opaque edge-to-edge. The regex targets the background
    rect element specifically (the only rx="96" in the asset)."""
    icon = _load_svg("icon.svg")
    # Target the background rect element specifically (the only rx="96" in
    # the asset); a lambda avoids re.sub backreference escaping pitfalls.
    return re.sub(
        r"<rect[^>]*/>",
        lambda m: m.group(0).replace('rx="96"', 'rx="0"'),
        icon,
        count=1,
    )


def _icon_png(out_path, size):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    cairosvg.svg2png(
        bytestring=_icon_svg_full_bleed().encode("utf-8"),
        write_to=out_path,
        output_width=size,
        output_height=size,
    )
    print(f"  icon.svg -> {os.path.relpath(out_path, ROOT)}  ({size}x{size})")


def _adaptive_foreground_svg():
    """icon.svg without the rounded-square background, scaled to ~78% so the
    peaks + sun sit inside the adaptive-icon safe zone."""
    icon = _load_svg("icon.svg")
    # Drop the full-canvas background rect (keeps defs + artwork).
    icon = re.sub(r"^\s*<rect[^>]*rx=\"96\"[^>]*/>\s*", "", icon, flags=re.M)
    inner = _strip_svg_wrapper(icon)
    # Artwork bbox (starfield + sun + both peaks) spans x:48..448, y:80..368
    # in the 512 canvas; its center is (248, 224), not the canvas origin.
    scale = 0.78
    bbox_cx, bbox_cy = 248.0, 224.0
    tx = 256 - bbox_cx * scale  # ~62.6
    ty = 256 - bbox_cy * scale  # ~81.3
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
        f'<g transform="translate({tx:.2f},{ty:.2f}) scale({scale})">{inner}</g></svg>'
    )


def _splash_svg(width, height):
    """Dark-navy full-bleed splash with the light stacked logo centered.

    The logo block is 200x220 in viewBox units; scale it to ~half the short
    edge so it reads clearly on both portrait and landscape screens."""
    stacked = _load_svg("logo-stacked.svg")
    inner = _light_wordmark(_strip_svg_wrapper(stacked))
    s = 0.5 * min(width, height) / 220.0
    tx = (width - 200 * s) / 2
    ty = (height - 220 * s) / 2
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}">'
        f'<rect width="{width}" height="{height}" fill="{NAVY}"/>'
        f'<g transform="translate({tx:.2f},{ty:.2f}) scale({s:.4f})">{inner}</g></svg>'
    )


def _splash_png(out_path, width, height):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    cairosvg.svg2png(
        bytestring=_splash_svg(width, height).encode("utf-8"),
        write_to=out_path,
        output_width=width,
        output_height=height,
    )
    print(f"  splash   -> {os.path.relpath(out_path, ROOT)}  ({width}x{height})")


def _write_background_color():
    out = os.path.join(ANDROID_RES, "values", "ic_launcher_background.xml")
    content = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        f'    <color name="ic_launcher_background">{BRAND_BLUE}</color>\n'
        "</resources>\n"
    )
    with open(out, "w", encoding="utf-8") as f:
        f.write(content)
    print(f"  color    -> {os.path.relpath(out, ROOT)}  ({BRAND_BLUE})")


def main():
    print("== Native app icons ==")
    # iOS single universal icon (1024x1024, platform mask applies shape).
    _icon_png(
        os.path.join(IOS_XC, "AppIcon.appiconset", "AppIcon-512@2x.png"), 1024
    )

    # Android legacy launcher icons + adaptive foregrounds.
    for density, size in LEGACY_DENSITIES.items():
        mipmap = os.path.join(ANDROID_RES, f"mipmap-{density}")
        _icon_png(os.path.join(mipmap, "ic_launcher.png"), size)
        _icon_png(os.path.join(mipmap, "ic_launcher_round.png"), size)
    foreground = _adaptive_foreground_svg()
    for density, size in FOREGROUND_DENSITIES.items():
        out = os.path.join(
            ANDROID_RES, f"mipmap-{density}", "ic_launcher_foreground.png"
        )
        os.makedirs(os.path.dirname(out), exist_ok=True)
        cairosvg.svg2png(
            bytestring=foreground.encode("utf-8"),
            write_to=out,
            output_width=size,
            output_height=size,
        )
        print(f"  adaptive -> {os.path.relpath(out, ROOT)}  ({size}x{size})")

    print("\n== Splash screens ==")
    # iOS: three identical 2732x2732 entries (1x/2x/3x) as scaffolded.
    splash_dir = os.path.join(IOS_XC, "Splash.imageset")
    for name in ("splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"):
        _splash_png(os.path.join(splash_dir, name), 2732, 2732)

    # Android: default + portrait + landscape densities.
    _splash_png(os.path.join(ANDROID_RES, "drawable", "splash.png"), 480, 320)
    for density, (w, h) in PORT_SPLASH.items():
        _splash_png(os.path.join(ANDROID_RES, f"drawable-port-{density}", "splash.png"), w, h)
    for density, (w, h) in LAND_SPLASH.items():
        _splash_png(os.path.join(ANDROID_RES, f"drawable-land-{density}", "splash.png"), w, h)

    _write_background_color()
    print("\nDone — native assets regenerated from the brand SVGs.")


if __name__ == "__main__":
    # ensure_venv() re-execs into the venv python when needed (same as the
    # web brand script), which makes the module-level `import cairosvg`
    # above available on the second pass.
    ensure_venv()
    main()
