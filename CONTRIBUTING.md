# Trip Dialed — Contributing

This is a solo-maintained, open-source project. Contributions are welcome.

## Before you start

- Read `AGENTS.md` for architecture and safety rules.
- Open an issue first for large changes.

## Workflow

1. Fork the repo and create a branch from `main`.
2. Make small, focused changes. Run the checks that cover your change.
3. Open a pull request. CI must pass before merge.
4. The maintainer reviews and merges.

## Checks

- `npm test`
- `npm run lint`
- `npm run build`
- The audits that cover your change (see `AGENTS.md` section 6).

## Rules

- Do not edit files under `public/`. They are generated. Edit source and run the build.
- Never commit secrets, tokens, or API keys.
- Do not weaken security to make tests pass.
- Keep changes scoped. No unrelated cleanup in a feature or fix.

## Questions

Open an issue or contact the maintainer.
