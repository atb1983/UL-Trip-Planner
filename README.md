# Trip Dialed

A modern, self-hostable trip planner application, migrated from a Google Apps Script-based tool to a full-stack Node.js and MongoDB architecture. This application helps you plan your trips by managing gear, locations, and trip logs.

## Features

✅ **Complete Node.js Backend** - Replaces Google Apps Script entirely
✅ **MongoDB Database** - Persistent storage for locations and trips
✅ **REST API** - Clean, modern API endpoints

## Quick Start

1.  **Clone the repository:**
```bash
git clone https://github.com/your-username/Trip-Dialer.git
cd Trip-Dialer
```

2.  **Install backend dependencies:**
    ```bash
    npm install
    ```

3.  **Set up your environment:**
    ```bash
    cp .env.example .env
    ```
    -   Edit `.env` and configure `MONGO_URI` and the optional integrations you use.
    -   Never commit `.env`; only `.env.example` belongs in Git.
    -   Production requires an explicit `SESSION_SECRET` and `MONGO_URI`; startup fails closed when required values are missing.

4.  **Build the frontend:**
    ```bash
    npm run build
    ```

5.  **Start the server:**
    ```bash
    # For development with auto-reload
    npm run dev

    # For production
    npm start
    ```

The application will be available at `http://localhost:3000`.

For more detailed setup, deployment, and operational instructions, see [`docs/runbooks/local-development.md`](docs/runbooks/local-development.md) and the other runbooks under [`docs/runbooks/`](docs/runbooks/).

## Development

### One command — database + dev server

```bash
npm run dev:up
```

Starts the `trip-mongo` Docker container (creates and pulls `mongo:7` on first run, starts it if it was stopped), waits until MongoDB answers a ping on `mongodb://127.0.0.1:27017/trip-planner`, then runs `npm run dev` (Vite build-watch + nodemon) in the foreground.

- **Stop the dev server:** `Ctrl+C` (MongoDB keeps running).
- **Stop the database container:** `npm run dev:mongo:stop` (data persists in the `ul-trip-mongo` Docker volume).
- **Requires:** Docker Desktop running and a configured `.env` (`MONGO_URI`, `SESSION_SECRET`).

### Individual commands

| Command | What it does |
|---|---|
| `npm run dev:up` | One-command dev: Docker MongoDB + `npm run dev` (see above) |
| `npm run dev` | Dev server only (Vite watch + nodemon, auto-reload) — MongoDB must already be running |
| `npm run dev:mongo:stop` | Stops the `trip-mongo` Docker container |
| `npm start` | Production-style single server (`node server/server.js`) |
| `npm run build` | Full frontend build into `public/` |
| `npm test` / `npm run lint` | Test suite / ESLint |

> VS Code: the `Start Dev Server (Mongo + Vite + nodemon)` task (`.vscode/tasks.json`) runs `npm run dev:up` and is configured to auto-start on folder open. Use **Terminal → Run Task…** to trigger it manually. With the recommended **Task Buttons** extension installed (`spencerwmiles.vscode-task-buttons`, see `.vscode/extensions.json`), the **🚀 Start Dev** and **⏹ Stop Mongo** status-bar buttons run the same tasks with one click. A keyboard shortcut — **`Cmd+Shift+D`** — runs the Start Dev task from anywhere (defined in VS Code's user-level `keybindings.json`, outside the repo; note it overrides the default Debug-view shortcut).

Full operational details live in [`docs/runbooks/local-development.md`](docs/runbooks/local-development.md).

## Project Structure

The normative area map (ownership + rules per directory) lives in [`AGENTS.md`](AGENTS.md) §1.1. Summary:

```
Trip-Dialer/
├── server/          # Express backend: bootstrap/, auth/, rpc/ domain handlers,
│                    #   security middleware, services, repositories
├── src/             # Canonical frontend source: shell/, views/, panels/,
│                    #   widgets/, services/, stores/, components/, styles/
├── js/              # Shared browser modules (api.service, storage, i18n, …)
├── fixtures/        # Configuration/data source files (treated as public)
├── scripts/         # Build, migration, audit, and validation tooling
├── desktop/         # Electron desktop shell (own package.json + CI job)
├── mobile/          # Capacitor mobile shell (own dependency tree)
├── docs/            # Engineering docs, runbooks, audits, plans
├── proposal/        # UX mockups, design proposals, audit checklists
└── public/          # Generated build output — never edit manually
```

## Supporting the Project

If you find this project useful, please consider supporting its development.

<a href="https://buymeacoffee.com/atb1983"><img src="https://img.shields.io/badge/Buy%20Me%20A%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me A Coffee"></a>

## Contributing

Contributions are welcome! Please feel free to open an issue or submit a pull request. For major changes, please open an issue first to discuss what you would like to change.

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow, and use the [pull request template](.github/PULL_REQUEST_TEMPLATE.md) when you open a PR.

## License

This project is open-source and available under the GNU General Public License, Version 2 (GPL-2.0).
