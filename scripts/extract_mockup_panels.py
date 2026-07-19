#!/usr/bin/env python3
"""
Extract rail-sheet panels from dashboard_mockup.html into separate files.
Usage:
  python3 scripts/extract_mockup_panels.py   # extracts panels
  python3 scripts/extract_mockup_panels.py --build  # builds full mockup from panels
"""

import re
import sys
import os

MOCKUP = 'proposal/dashboard_mockup.html'
PANELS_DIR = 'proposal/dashboard_panels'

# Order matters: panels are injected back in this order during build.
PANELS = [
    ('preferences',       'Preferences'),
    ('favourites',        'Favourites'),
    ('set-location',      'Set Location'),
    ('gear-closet',       'Gear Closet'),
    ('crew',              'Crew'),
    ('celestial',         'Celestial Outlook'),
    ('lunar',             'Lunar Forecast'),
    ('history',           'Trip History'),
    ('stats',             'Stats & Achievements'),
    ('gear-optimizer',    'Gear Optimizer'),
    ('skytime',           'Skytime Line'),
    ('discovery',         'Discovery'),
    ('profile',           'User Profile'),
]

PANEL_START = re.compile(r'<!-- Panel \d+ — ')
PANEL_END_RE = re.compile(r'^\s*</div>\s*$')


def extract():
    """Extract each panel from the main mockup into separate files."""
    with open(MOCKUP, 'r') as f:
        content = f.read()

    # Find all rail-sheet blocks
    pattern = re.compile(
        r'(<div class="rail-sheet" id="sheet-([^"]+)"[^>]*>.*?</div>\s*</div>\s*</div>)',
        re.DOTALL
    )

    panels_dir = PANELS_DIR
    os.makedirs(panels_dir, exist_ok=True)

    for m in pattern.finditer(content):
        full_block = m.group(1)
        sheet_id = m.group(2)
        filename = os.path.join(panels_dir, f'{sheet_id}.html')
        with open(filename, 'w') as f:
            f.write(full_block)
        print(f'  Extracted: {filename}')

    # Also extract the onboarding modal
    onboard_pattern = re.compile(
        r'(<!-- ── Onboarding modal:.*?</div>\s*</div>\s*</div>)',
        re.DOTALL
    )
    m = onboard_pattern.search(content)
    if m:
        filename = os.path.join(panels_dir, '_onboarding.html')
        with open(filename, 'w') as f:
            f.write(m.group(1))
        print(f'  Extracted: {filename}')


def build():
    """Build a single dashboard_mockup.html from the main shell + extracted panels."""
    with open(MOCKUP, 'r') as f:
        content = f.read()

    # Find the insertion point: before the closing </body> tag
    # Everything after the last rail-sheet in the main file is footer + closing tags
    # We need to strip out the inline rail-sheets and replace with includes

    # Strategy: find each rail-sheet in the main file and replace with a comment marker
    # Then read the panel files and inject them at build time

    # First, strip inline panels from main file
    for sheet_id, _ in PANELS:
        # Match the full rail-sheet div block
        pattern = re.compile(
            r'(\s*<!-- Panel \d+ — .*?'  # opening comment
            r'<div class="rail-sheet" id="sheet-' + re.escape(sheet_id) + r'".*?</div>\s*</div>\s*</div>)',
            re.DOTALL
        )
        content = pattern.sub(f'\n    <!-- PANEL_INCLUDE: {sheet_id} -->', content)

    # Also strip onboarding
    pattern = re.compile(
        r'<!-- ── Onboarding modal:.*?</div>\s*</div>\s*</div>',
        re.DOTALL
    )
    content = pattern.sub('\n    <!-- PANEL_INCLUDE: onboarding -->', content)

    # Now inject panel contents
    for sheet_id, _ in PANELS:
        filename = os.path.join(PANELS_DIR, f'{sheet_id}.html')
        if os.path.exists(filename):
            with open(filename, 'r') as f:
                panel_html = f.read().strip()
            marker = f'<!-- PANEL_INCLUDE: {sheet_id} -->'
            content = content.replace(marker, f'\n{panel_html}\n    ')

    # Inject onboarding
    filename = os.path.join(PANELS_DIR, '_onboarding.html')
    if os.path.exists(filename):
        with open(filename, 'r') as f:
            panel_html = f.read().strip()
        marker = '<!-- PANEL_INCLUDE: onboarding -->'
        content = content.replace(marker, f'\n{panel_html}\n    ')

    with open(MOCKUP, 'w') as f:
        f.write(content)
    print(f'  Built: {MOCKUP}')


if __name__ == '__main__':
    if '--build' in sys.argv:
        build()
    else:
        extract()
