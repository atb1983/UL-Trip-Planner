# UX_AUDIT.md — DEPRECATED

> **Status:** **Merged into [ARCHITECTURE.md](./ARCHITECTURE.md) §7 (User Experience).** This file is preserved as a pointer so external links don't 404 and git history is retained.
>
> **Where everything lives now:**

| Old UX_AUDIT section | New home in ARCHITECTURE.md |
|---|---|
| Section 1: Top-level navigation | §7.1 |
| Section 2: Modal inventory | §7.2 |
| Section 3: Deep nesting + onboarding | §7.1 + §7.4 (Phase 42 modal flattening) |
| Section 4: Tier-aware design philosophy | §7.3 |
| Section 5: Pain points P1-P30 | §7.4 |
| Section 6: Phase 41 (Foundation) | §7.5 |
| Section 7: Phase 42 (Onboarding & Modal Flattening) | §7.6 |
| Section 8: Phase 43 (Architecture & Tier Polish) | §7.7 |
| Section 9: Phase 44 (Polish) | §7.8 |
| Section 10: Backlog (B1-B5) | §7.9 |
| Section 11: Cross-References | §14 (consolidated) |
| Section 12: 4+5 architecture decision record | §7.10.3 |
| Section 13: System options menu structure | §7.10.5 |

> **What to do:** If you're tempted to edit UX-AUDIT content, STOP — edit `ARCHITECTURE.md` §7 instead. The only acceptable edits here are redirects.
>
> **Why one doc:** The user asked for a single source of truth. The two-doc split (ARCHITECTURE.md for system, UX_AUDIT.md for UX) added navigation friction without benefit. ARCHITECTURE.md is updated per-PR per its §15 Maintenance Protocol.

### Quick migration for grep/script callers

```bash
# Before (UX_AUDIT.md was the canonical location):
grep -n 'globalOpenBucketListModal' UX_AUDIT.md
grep -n 'showImportSampleDataDialog' UX_AUDIT.md
grep -n 'globalOpenProfileModal' UX_AUDIT.md

# After (canonical = ARCHITECTURE.md §7):
grep -n 'globalOpenBucketListModal' ARCHITECTURE.md       # §7.2 modal inventory
grep -n 'showImportSampleDataDialog' ARCHITECTURE.md      # §7.5 (Phase 41a refactor target)
grep -n 'globalOpenProfileModal' ARCHITECTURE.md          # §7.2 modal inventory + §7.6 Phase 42e
grep -n 'globalOpenLazyModal' ARCHITECTURE.md             # §7.2 modal inventory
```
