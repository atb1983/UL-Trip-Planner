# Trip Dialed

A modern, self-hostable trip planner application, migrated from a Google Apps Script-based tool to a full-stack Node.js and MongoDB architecture. This application helps you plan your trips by managing gear, locations, and trip logs.

## Features

✅ **Complete Node.js Backend** - Replaces Google Apps Script entirely
✅ **MongoDB Database** - Persistent storage for locations and trips
✅ **REST API** - Clean, modern API endpoints

## Quick Start

1.  **Clone the repository:**
    ```bash
    git clone https://github.com/your-username/UL-Trip-Planner.git
    cd UL-Trip-Planner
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

For more detailed setup, deployment, and migration instructions, please see SETUP.md.

## Project Structure

```
UL-Trip-Planner/
├── server/                      # Node.js backend
│   ├── index.js                # Express server + API routes
│   ├── build-html.js           # HTML build script
│   ├── package.json            # Dependencies
│   └── .env.example            # Configuration template
├── public/                      # Built static files (generated)
├── js/                          # Client-side API service
├── *.html                      # Source HTML files (with GAS includes)
├── *.js                        # Original JavaScript files
├── MIGRATION.md                # Detailed migration guide
├── QUICKSTART.md               # Quick reference
└── SETUP.md                    # Detailed setup guide
```

## Supporting the Project

If you find this project useful, please consider supporting its development.

<a href="https://buymeacoffee.com/atb1983"><img src="https://img.shields.io/badge/Buy%20Me%20A%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me A Coffee"></a>

## Contributing

Contributions are welcome! Please feel free to open an issue or submit a pull request. For major changes, please open an issue first to discuss what you would like to change.

## License

This project is open-source and available under the Apache License 2.0.
