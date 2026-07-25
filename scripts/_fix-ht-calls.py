#!/usr/bin/env python3
"""
Fix broken _t() calls in StatsPanel.mjs.

The pattern '\"> + _t(' needs to become '\">' + _t('
because the string isn't being closed before the concatenation.
"""
import re

path = 'src/panels/StatsPanel.mjs'
with open(path, 'r') as f:
    content = f.read()

# Replace all instances of:
#   <something\"> + _t('key') + '
# with:
#   <something\">' + _t('key') + '
# Only fix the ones where there's NO closing quote before + _t
#
# Pattern: after a closing HTML tag `">` or `'`, followed by ` + _t(` 
# where there's NO closing JS string quote before the +
#
# Actually, simpler: find all `\"> + _t(` and replace with `\">' + _t(`
# but only when the `\">` is already inside a JS string (which it always is in these cases)

# Fix 1: sp-metric-lbl
content = content.replace(
  'class=\\"sp-metric-lbl\\"> + _t(\'stats.panel.trips\')',
  'class=\\"sp-metric-lbl\\">\' + _t(\'stats.panel.trips\')'
)

content = content.replace(
  'class=\\"sp-metric-lbl\\"> + _t(\'stats.panel.distance.km\')',
  'class=\\"sp-metric-lbl\\">\' + _t(\'stats.panel.distance.km\')'
)

content = content.replace(
  'class=\\"sp-metric-lbl\\"> + _t(\'stats.panel.avg.base.kg\')',
  'class=\\"sp-metric-lbl\\">\' + _t(\'stats.panel.avg.base.kg\')'
)

# Fix 2: sp-empty-title
content = content.replace(
  'class=\\"sp-empty-title\\"> + _t(\'stats.panel.no.trips\')',
  'class=\\"sp-empty-title\\">\' + _t(\'stats.panel.no.trips\')'
)

# Fix 3: sp-badge-label
content = content.replace(
  'class=\\"sp-badge-label\\"> + _t(\'stats.panel.recent.badges\')',
  'class=\\"sp-badge-label\\">\' + _t(\'stats.panel.recent.badges\')'
)

# Fix 4: sp-chart-title (three of them)
content = content.replace(
  'class=\\"sp-chart-title\\"> + _t(\'stats.panel.chart.distance\')',
  'class=\\"sp-chart-title\\">\' + _t(\'stats.panel.chart.distance\')'
)

content = content.replace(
  'class=\\"sp-chart-title\\"> + _t(\'stats.panel.chart.elevation\')',
  'class=\\"sp-chart-title\\">\' + _t(\'stats.panel.chart.elevation\')'
)

content = content.replace(
  'class=\\"sp-chart-title\\"> + _t(\'stats.panel.gallery.title\')',
  'class=\\"sp-chart-title\\">\' + _t(\'stats.panel.gallery.title\')'
)

# Fix 5: CTA button span
content = content.replace(
  '<span style=\\"font-size:15px\\">⛶</span>  + _t(\'stats.panel.open.full\')',
  '<span style=\\"font-size:15px\\">⛶</span>\' + _t(\'stats.panel.open.full\')'
)

with open(path, 'w') as f:
    f.write(content)

print("[OK] Fixed all broken _t() calls in StatsPanel.mjs")
