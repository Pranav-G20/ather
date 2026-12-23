# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-23

First versioned release. It covers the whole project history, from the initial prototype (`ef8ac1a`, 2026-02-28) to the current hardened and polished state.

### Added

- **Platform:** FastAPI + SQLAlchemy (SQLite) backend with water, energy, waste logistics, sustainability, cognitive recommendation, alert and computer-vision modules, plus a vanilla JS dashboard served at `/`.
- **Data retention:** batched, configurable purge of old metrics, run by a background thread and never at startup. Configurable with `RETENTION_HOURS`, `RETENTION_BATCH_SIZE` and `RETENTION_INTERVAL_SECONDS`.
- **Settings module:** environment-driven tunables with safe fallbacks for invalid values (`ANALYSIS_WINDOW_ROWS`, `INITIAL_DATA_DAYS`, `LIVE_GENERATOR_INTERVAL_SECONDS`).
- **Health index:** mean health of the latest reading per resource type and region, clamped to 0–100.
- **Test suite:** 72 pytest tests on temporary SQLite databases, plus a headless-browser check of the frontend (XSS safety, KPI rendering, both themes, camera failure handling, empty states). `requirements-dev.txt` keeps test dependencies out of production.
- **Frontend:** light and dark themes with the choice remembered in the browser; empty states ("No bins yet", "No data yet", "Not measured"); inline messages for camera denial, a missing camera and scan failures; "Illustrative simulation" and "Simulated model" labels; a table of the latest reading by region; a connection status that shows the last update or a lost connection; layouts for tablet and phone.
- **Docs:** `README.md` and this changelog.

### Changed

- **Dashboard design:** flat panels, one colour per resource, and a locally served typeface replace the animated background and translucent cards.
- **Docker:** the image now includes the frontend and serves it correctly. The healthcheck uses Python, since the slim image has no `curl`. SQLite lives in a named volume (`ather-data`), and a `.dockerignore` was added.
- **Repository:** removed committed artefacts (`.DS_Store`, `__pycache__`, the SQLite database, editor and type-checker config) and added a `.gitignore`.
- **Alerts:** ordered High, then Medium, then Low, with the newest first inside each level.
- **Simulation:** initial history is generated once when the database is empty, with no duplicates on restart. Live updates come from periodic ticks.
- **Electricity engine:** bulk updates replace per-row updates (about 6000 statements down to 3 at 3000 rows), and analysis reads a bounded window of rows.
- **Health status:** one vocabulary (`optimal`, `warning`, `critical`) with a single owner.
- **Overview KPIs:** Water Resource Health uses water data only and Energy Grid Health uses energy data only. Leak Confidence and Phantom Load come from the water analytics and electricity disaggregation endpoints.
- **Charts:** one averaged point per timestamp with local clock labels. Charts take their colours from the active theme.
- **Frontend polling:** one request at a time per endpoint, and only for the visible page.

### Fixed

- `GET /analytics/summary` returned HTTP 500 because the service and schema disagreed.
- The cognitive profile endpoint returned 500 on JSON badges. An unknown user now returns 404.
- `days=0` in the simulation no longer generates data.
- XSS: every `innerHTML`, `insertAdjacentHTML` and inline `onclick` was replaced with safe DOM construction.
- Random fake KPI values were removed, including Off-Peak Efficiency, which now shows "Not measured".
- Contrast problems from a hard-coded dark theme clashing with a light-mode class that had no styles.
- The camera section depended on a dead external placeholder image, and the Scan button could get stuck after a failure.
- Chart timestamp labels were duplicated or misleading.
- The Alert Center and recommendations panel now use the real API fields.

### Removed

- Unused `frontend/styles.css`.
- The search box, which was not connected to anything, and the second reset button.
- Raster KPI icons are no longer used (the files remain in `frontend/assets/`).

### Known limitations

- No authentication, and CORS is open to all origins. Intended for local demos.
- The waste scan result, water and energy animations and savings projection are simulations.
- Off-Peak Efficiency has no backend metric.
- Chart.js and Font Awesome load from CDNs.
- The retention purge is age-based, so imported rows older than `RETENTION_HOURS` are deleted too (a warning is logged).

[1.0.0]: https://github.com/Pranav-G20/ather/releases/tag/v1.0.0
