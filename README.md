# Aether Intelligence

**AI-Driven Smart Resource Intelligence Platform**: a demo dashboard and API for monitoring water, energy and waste, spotting anomalies and tracking sustainability.

Built with FastAPI, SQLAlchemy (SQLite) and vanilla JavaScript. No frontend build step.

![Overview page in the light theme](docs/screenshots/overview-light.png)

[Quick start](#quick-start) · [Screenshots](#screenshots) · [Features](#features) · [Configuration](#configuration) · [API](#api-overview) · [Changelog](CHANGELOG.md)

> **Demo data.** On first start the platform generates synthetic history and keeps adding live readings. The waste scan result, the water and energy animations and the savings projection are simulations and are labelled as such in the UI.

## Quick start

### Docker (recommended)

```bash
docker compose up --build
```

Open <http://localhost:8000>. API docs are at <http://localhost:8000/docs>.

The SQLite database lives in the `ather-data` named volume, so data survives restarts.

### Local (without Docker)

Requires Python 3.11+.

```bash
cd backend
python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
uvicorn src.main:app --reload --port 8000
```

Open <http://localhost:8000>. The database is created at `backend/resource_intelligence.db` on first run (override with `DATABASE_URL`).

Charts and icons load Chart.js and Font Awesome from CDNs, so the dashboard needs internet access in the browser.

## Screenshots

All screenshots use generated demo data.

| Water | Energy |
|---|---|
| ![Water utilisation and leak confidence](docs/screenshots/water.png) | ![Energy utilisation and phantom load](docs/screenshots/energy.png) |

| Sustainability impact | Dark theme |
|---|---|
| ![Wasted energy, cost, carbon and projection](docs/screenshots/impact.png) | ![Overview page in the dark theme](docs/screenshots/overview-dark.png) |

<p align="center">
  <img src="docs/screenshots/phone-overview.png" width="260" alt="Overview on a phone">
  <img src="docs/screenshots/phone-water.png" width="260" alt="Water page on a phone">
</p>

## Features

| Area | What it does |
|---|---|
| **Overview** | Water and energy health, average bin fill, sustainability index, utilisation chart, recent anomalies |
| **Water Intelligence** | Current utilisation, leak confidence, utilisation over time, AI conservation recommendations |
| **Energy Analytics** | Appliance disaggregation, phantom load, efficiency |
| **Waste Logistics** | Bin fill levels, route efficiency, fleet status, camera-based waste scan (simulated classifier) |
| **Sustainability Impact** | Carbon, cost and energy savings, projections |
| **Alert Center** | Prioritised alerts, resolve action, sustainability rewards |

The UI has a light theme (default) and a dark theme. The choice is remembered in the browser. Where a metric has no real backend source, the UI shows "Not measured" or "No data yet" instead of a made-up number.

## Quick start

### Docker (recommended)

```bash
docker compose up --build
```

Open <http://localhost:8000>. API docs are at <http://localhost:8000/docs>.

The SQLite database lives in the `ather-data` named volume, so data survives restarts.

### Local (without Docker)

Requires Python 3.11+.

```bash
cd backend
python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
uvicorn src.main:app --reload --port 8000
```

Open <http://localhost:8000>. The database is created at `backend/resource_intelligence.db` on first run (override with `DATABASE_URL`).

Charts and icons load Chart.js and Font Awesome from CDNs, so the dashboard needs internet access in the browser.

## Configuration

All settings are optional environment variables. Invalid or non-positive values fall back to the default.

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./resource_intelligence.db` | SQLAlchemy database URL |
| `RETENTION_HOURS` | `168` | Age after which metric rows are purged (7 days) |
| `RETENTION_BATCH_SIZE` | `1000` | Rows deleted per purge batch |
| `RETENTION_INTERVAL_SECONDS` | `600` | Seconds between purge runs |
| `ANALYSIS_WINDOW_ROWS` | `5000` | Most recent rows the analysis engines read |
| `INITIAL_DATA_DAYS` | `7` | Days of hourly history generated when the database is empty |
| `LIVE_GENERATOR_INTERVAL_SECONDS` | `30` | Seconds between live demo readings |

The purge is purely age-based, so imported or simulated rows older than `RETENTION_HOURS` are deleted too. Raise `RETENTION_HOURS` to keep longer history.

## API overview

<details>
<summary>Show all routes</summary>

All routes are under `/api/v1`. Full interactive documentation is at `/docs`.

| Prefix | Routes |
|---|---|
| *(root)* | `POST /simulate`, `GET /analytics/summary`, `GET /metrics`, `GET /stream` |
| `/water` | `GET /analytics` |
| `/electricity` | `GET /disaggregation` |
| `/logistics` | `GET /` |
| `/sustainability` | `GET /` |
| `/cognitive` | `GET /recommendations`, `GET /profile/{user_id}`, `GET /recommendations/{user_id}`, `POST /recommendations/{user_id}/{rec_id}/feedback` |
| `/alerts` | `GET /`, `POST /{alert_id}/resolve`, `GET /rewards` |
| `/vision` | `POST /analyze` |
| `/demo` | `POST /reset` |

> CORS is open (`*`) and there is no authentication. This is intended for local demos, not for exposing to the internet as is.

</details>

## Project layout

<details>
<summary>Show project layout</summary>

```
backend/
  src/
    main.py          FastAPI app; serves the frontend at /
    settings.py      environment-driven tunables
    database.py      SQLAlchemy engine and session
    api/             route modules
    services/        engines: water, energy, logistics, sustainability, alerts, retention
    models/          ORM models and Pydantic schemas
  tests/             pytest suite and browser check
frontend/
  index.html  style.css  app.js
docker-compose.yml
```

</details>

## Testing

```bash
cd backend
pytest
```

The suite includes a headless-browser check of the frontend (XSS safety, KPI rendering, themes, camera failure handling, empty states). It runs only if Node.js and the `playwright` npm package are installed, and is skipped otherwise.

## Frontend notes

- All API text is rendered with `textContent`/DOM construction, never `innerHTML`.
- Theme colours come from CSS variables, and charts read the same variables.
- The page polls the API every 2 seconds, one request at a time per endpoint.
- The layout adapts to desktop, tablet and phone. On phones the sections move to a bottom tab bar.
- Colour has a fixed meaning: blue is water, amber is energy, green is healthy, red needs attention.
- The Instrument Sans font is served locally (`frontend/assets/fonts/`, SIL Open Font License).

## Known limitations

- Off-Peak Efficiency has no backend metric and shows "Not measured".
- The waste scan result, water/energy animations and savings projection are simulated.
- No authentication or authorisation.
- Chart.js and Font Awesome are loaded from CDNs.
- "Run AI Simulation" reports failures with a browser `alert()`.

## License

No license has been chosen yet.
