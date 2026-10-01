# docs/archive — superseded documents, kept out of `docs/`

**Nothing here is a spec.** If you are looking for what the app *does*, every file in this
directory has been absorbed somewhere else, and that somewhere else is named in the file's own
first lines. Read the pointer, not the file.

## Why this exists

`docs/` had 78 files and ~40,000 lines, and one of them — `AUDIT_SEPT_2026.md` — was 44% of
the total. Two of the rest were 13- and 15-line **tombstones**: files whose entire content was
"this moved to §24 of the audit", kept only because a source comment still pointed at them.
Another was **one work item split across five files** (`pr-ipg-1.md` … `pr-ipg-5.md`), so the
same change could go stale five times instead of once. None of that is anyone's fault; it is
what happens when consolidation is manual and nothing measures the result.

The rule that governs it was written by `docs/AUDIT_SEPT_2026.md` §22 on 2026-09-29, when eight
`pr-sep-*.md` files were absorbed the same way:

> **A stub is kept only while a document outside this one links to it.**

That rule is now enforced by `npm run audit:doc-inventory` (in `check:all`/`check:gates`), so
the pile cannot rebuild silently.

## What belongs here

| Put a doc here when | Why |
|---|---|
| Its content was **absorbed** into another document and that document is named | the pointer must outlive the file |
| Its **work is finished** and nothing references it | a spec for shipped work is history |
| It is a **migration note** for code that has since moved | a migration note has one reader, at the moment it happens |
| It is a **point-in-time audit** whose findings are all closed | the finding is the value; the doc is the receipt |

## What does not

- **A live contract.** `gear-optimizer-engine.md`, `trip-guide-widget-spec.md`, the runbooks in
  `docs/runbooks/`, and anything `AGENTS.md` cites stay in `docs/`. Archiving a contract is how
  a codebase gets two answers to one question.
- **Anything another file links to.** Repoint the link first — that is what freed the two gear
  tombstones: two source comments and one audit's *Related* line were the only things keeping
  26 lines of "this moved" alive.
- **Anything a gate reads.** `docs/runbooks/*` are named in `docs/roadmap-status.json5`, and a
  manifest entry pointing at a missing file is now itself a finding.

## This directory is a drawer, not a namespace

**Nothing outside `docs/archive/` may name a path inside it** — source comments included, and
including when the sentence is historical ("§24 absorbed `docs/archive/x.md`"). Cite the
*absorbing* document; a reader who follows a path into the drawer is reading something this
directory says is not a spec.

That rule is stricter than it looks, and the reason is measured: the gate blanks provenance
prose before counting a reference, because a historical note must not resurrect a retired
document as "still linked" — but a source comment reading `// superseded by
docs/archive/x.md` is a **stale citation wearing the exact prose shape the blanker removes**,
and the first version of the check could not see it at all. The fix is that source text is
counted raw while document text stays blanked, so the asymmetry is a rule rather than an
accident.

## How to file a new one

1. Consolidate first. One work item is one file; three files describing one domain is three
   chances to disagree.
2. `git mv` it here and prepend the pointer — which document absorbed it, and when.
3. Repoint every inbound reference, source comments included, and prove it: `grep` the repo —
   then run `npm run audit:doc-inventory`, which fails on an archived document that SOURCE still
   cites.
4. Archive the *receipt*, never the *contract*.
