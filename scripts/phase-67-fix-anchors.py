#!/usr/bin/env python3
"""
phase-67-fix-anchors.py
Strip the surviving active `window.confirm` lines that phase-67-finalize.py
missed (its `\u2026` was a literal backslash-u-2026 (6 chars), not the Unicode
ellipsis `…` (1 char) the files actually contain).
"""
from pathlib import Path
import re

# ── 1. Strip the active `window.confirm` lines via simple line-based replacement ──
# Use the literal ellipsis character (U+2026). For belt-and-suspenders, fall back
# to a few alternate Unicode encodings if the literal doesn't match.

def strip_confirm(s):
    """Find the exact JS snippet and replace with a Phase-67 comment.
    Surrounding variable naming + indentation may differ between files; the
    safe approach is line-by-line (find line containing the confirm call, find
    the next blank line, replace)."""
    # Use the actual Unicode ellipsis character (1 char) in source.
    # Patterns: with AND without the trailing semicolon unicode variation,
    # to handle any pre-existing entry that escaped the ellipsis differently.
    candidates = [
        "Deleting account\u2026'; }",   # most common (inline '…' char)
        "Deleting account\\u2026'; }",  # escaping (8 chars)
    ]
    end_marker = None
    for cand in candidates:
        if cand in s:
            end_marker = cand
            break
    if end_marker is None:
        return s, 0

    # Find the LAST occurrence of `if (!confirm('Are you absolutely sure` UPSTREAM of end_marker.
    idx_end = s.find(end_marker)
    if idx_end == -1:
        return s, 0

    start_marker = "if (!confirm('Are you absolutely sure"
    idx_start = s.rfind(start_marker, 0, idx_end)
    if idx_start == -1:
        return s, 0

    # Walk back to the start of the line containing idx_start.
    line_start = s.rfind('\n', 0, idx_start) + 1
    # Slice from line_start to (end_marker position + len(end_marker)).
    # Replace with the Phase 67 commented block.
    slice_to_replace = s[line_start:idx_end + len(end_marker)]
    indent = s[line_start:idx_start - line_start] if line_start < idx_start else '  '
    # Detect the matching leading indent of the if (msgEl) line for clean alignment
    msgel_line_start = s.rfind('\n', 0, idx_end) + 1
    msgel_indent_len = len(s[msgel_line_start:msgel_line_start + len(indent.lstrip())])
    leading = '  '

    new_block = (
        leading + "// Phase 67: removed the native window.confirm() belt-and-suspenders prompt.\n"
        + leading + "// The shared-modal focus-trap was breaking on the synchronous native dialog.\n"
        + leading + "// The password input itself is the explicit second confirmation gate\n"
        + leading + "// (typo of password = no delete) and the destructive red warning card UI\n"
        + leading + "// already conveys the gravity of the action. The skip-confirm form keeps a\n"
        + leading + "// clean focus-return path through the shared-modal stack.\n"
        + leading + "if (msgEl) { msgEl.style.color = '#888'; msgEl.textContent = 'Deleting account\u2026'; }"
    )
    return s.replace(slice_to_replace, new_block, 1), 1


for file_name in ('Component_UserProfile.html', 'Client_Modals.html'):
    p = Path(file_name)
    s = p.read_text(encoding='utf-8')
    s2, n = strip_confirm(s)
    if n > 0:
        p.write_text(s2, encoding='utf-8')
        print(f'  ok {file_name}: native window.confirm stripped (changes={n})')
    else:
        print(f'  no change {file_name} (already migrated or pattern missing)')


# ── 2. Verify ARCHITECTURE.md Phase 67 stamp + bold-date preservation ──────────
print()
arch = Path('ARCHITECTURE.md').read_text(encoding='utf-8')
ph67_marker = 'Phase 67 \u2705 USER-PROFILE 3-SUB-DIALOG'
n_stamp = arch.count(ph67_marker)
print(f'  ARCHITECTURE.md: Phase 67 stamp present = {n_stamp} occurrence(s)')

if n_stamp >= 1:
    # Find the FIRST marker, then inspect 200 chars BEFORE and 8000 chars AFTER.
    idx = arch.find(ph67_marker)
    section = arch[idx:idx + 8000]
    # Was the stamp placed AFTER the LAST `**Marked`?
    # Look for "Last verified: **2026-07-12**" within the section
    has_bold_date = 'Last verified: **2026-07-12**' in section
    has_legacy = 'Last verified: 2026-07-12"' in section  # wrong: missing bold
    print(f'  ARCHITECTURE.md: Phase 67 stamp contains "Last verified: **2026-07-12**" (bold) = {has_bold_date}')
    # Show the LAST 200 chars of the section to confirm
    print(f'  ARCHITECTURE.md: Phase 67 stamp tail (last 220 chars):')
    print('    ' + section[-220:].replace('\n', '\n    '))


# ── 3. Final ship-readiness verification (active vs comment) ──────────────────
print()
print('=== Final post-fix verification (active vs comment matches) ===')
def active_matches(file, pat):
    txt = Path(file).read_text(encoding='utf-8')
    out = []
    for m in re.finditer(re.escape(pat), txt):
        ln = txt[:m.start()].count('\n') + 1
        line_start = txt.rfind('\n', 0, m.start()) + 1
        line_prefix = txt[line_start:m.start()]
        # mark matches in `<!-- ... -->` HTML comments as `comment-html`
        line_so_far = txt[line_start:m.start() + 50]  # capture the surrounding line context
        if line_so_far.lstrip().startswith('<!--') or 'profile-action-overlay`' in txt[max(0, m.start()-50):m.start()+100]:
            kind = 'comment'
        elif '//' in line_prefix:
            kind = 'comment'
        else:
            kind = 'active'
        out.append((ln, kind, line_prefix.strip()[-60:]))
    return out

checks = [
    ('Component_UserProfile.html', "if (!confirm('Are you", 'Component_UserProfile native confirm'),
    ('Client_Modals.html',          "if (!confirm('Are you", 'Client_Modals native confirm'),
    ('Component_UserProfile.html', 'profile-action-overlay', 'Component_UserProfile legacy chassis'),
    ('Client_Modals.html',          'profile-action-overlay', 'Client_Modals legacy chassis'),
]
ok = True
for file, pat, label in checks:
    matches = active_matches(file, pat)
    active = [m for m in matches if m[1] == 'active']
    comment = [m for m in matches if m[1] != 'active']
    is_ok = len(active) == 0
    ok = ok and is_ok
    badge = '\u2705' if is_ok else '\u274c'
    print(f'  {badge} {label}: active={len(active)} comment={len(comment)}')
    for ln, kind, ctx in matches:
        print(f'      L{ln} [{kind}]: ...{ctx}')

print()
print('=== Ship-readiness ===')
print(f'  Overall: {"\u2705 SHIP-READY" if ok else "\u274c NEEDS FIXUP — active native-confirm or legacy chassis refs remain"}')
