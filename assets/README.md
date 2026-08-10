# Brand Asset Pack

Official branding assets for **Trip Dialed**. Use these across the app,
social media, app stores, print, and any other surface that needs the
logo, icon, or favicon.

All SVGs are hand-written, no external deps. PNGs are generated from
the SVGs via `cairosvg` (see `scripts/generate-brand-assets.py`).

The **native mobile icons and splash screens** (`mobile/ios/`, `mobile/android/`)
are also derived from these SVGs — see `scripts/generate-native-assets.py`.

---

## Files

### Icons & favicons (square, with rounded background)

| File                                | Size      | Use it for                                                |
| ----------------------------------- | --------- | --------------------------------------------------------- |
| `favicon.svg`                       | 64 viewBox| Modern browser favicon (scales to any size)               |
| `favicon-16x16.png`                 | 16x16     | Browser tab fallback                                      |
| `favicon-32x32.png`                 | 32x32     | Browser tab / Windows taskbar                             |
| `apple-touch-icon.png`              | 180x180   | iOS home screen bookmark                                  |
| `android-chrome-192x192.png`        | 192x192   | Android home screen / PWA icon                            |
| `android-chrome-512x512.png`        | 512x512   | Android splash / PWA splash                               |
| `icon.svg`                          | 512 viewBox| Source SVG for the app icon (used to derive the PNGs)    |

### Logos (horizontal, with wordmark)

| File              | Variant | Use it for                                                |
| ----------------- | ------- | --------------------------------------------------------- |
| `logo.svg`        | Default | Web headers, README, GitHub social preview                |
| `logo-light.svg`  | Light   | Dark backgrounds, dark-mode sites                         |
| `logo-dark.svg`   | Dark    | Light backgrounds, print, business cards                  |
| `logo-stacked.svg`| Stacked | Square layouts (avatars, app-store tiles, Instagram)      |

The wordmark uses **TD** as the monogram with **Trip Dialed** as the
subtitle. The two-peak mountain + sun is the load-bearing visual.

### Social share

| File           | Size      | Use it for                                                |
| -------------- | --------- | --------------------------------------------------------- |
| `og-image.svg` | 1200x630  | Source SVG for the Open Graph card                        |
| `og-image.png` | 1200x630  | The PNG you upload to your social-preview meta tag        |

### Existing legacy assets (left untouched)

| File                          | Notes                                              |
| ----------------------------- | -------------------------------------------------- |
| `icon.png`                    | Earlier raster version of the icon (kept for history) |
| `icon without bg.png`         | Earlier flat icon, no background                   |
| `icon without text.png`       | Earlier icon variant                               |

---

## Design tokens

The brand uses two shades of blue with a touch of gold for the sun. These
are the same colors used in the app's design system (see `DesignTokens.js`).

```
Sky blue      #4faafb   (gradient start)
Brand blue    #1d4ed8   (gradient end)
Sun gold      #ffd700   (accent)
Peak white    #ffffff   (mountain highlights)
Peak shadow   #cfe2ff   (back mountain)
```

---

## HTML / web usage

The favicon is shipped as both SVG and PNG so every browser is covered.

```html
<link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">
<link rel="icon" type="image/svg+xml" sizes="any" href="/assets/favicon.svg">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32x32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/assets/favicon-16x16.png">
<link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon.png">
<link rel="manifest" href="/assets/site.webmanifest">
```

For social previews, add to your page `<head>`:

```html
<meta property="og:image" content="https://your-domain/assets/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="https://your-domain/assets/og-image.png">
```

---

## Regenerating the PNGs

If you tweak any SVG, regenerate the PNGs with:

```bash
python3 scripts/generate-brand-assets.py
```

The script auto-bootstraps a project-local `.venv/` with cairosvg on first
run, and writes the data-URI for the favicon SVG to
`assets/.favicon-data-uri.txt` for the GAS-included HTML pages, which can't
reference asset files directly.

To regenerate the **native mobile** icon/splash rasters too:

```bash
python3 scripts/generate-native-assets.py
```

---

## Color usage

- **Primary** — blue gradient on rounded background. This is the default
  brand mark everywhere.
- **Light variant** — for dark backgrounds only. Do not use on white.
- **Dark variant** — for light backgrounds only. Do not use on dark.
- **Never** — change the proportions, rotate the mountain, or recolor the
  peaks. The two-peak silhouette + sun is the load-bearing visual.
- **Wordmark** — always pair the icon with the **TD** monogram + **Trip
  Dialed** subtitle. The "UL" prefix from earlier drafts has been removed.
