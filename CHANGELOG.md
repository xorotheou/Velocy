# Changelog

## Recovery V4

- Added SQLite persistence for favourites and alerts.
- Added `persistence.py` and DB initialization.
- Hardened `backend/start.sh` for offline/global-package startup.
- Added feed status endpoint and GTFS route-stops endpoint.
- Rewired planner UI to actual backend response shape.
- Replaced route detail placeholder with stop/timetable rendering.
- Added docs for architecture, dependencies, schema, lineage, vulnerabilities, scoring, and double-verification.
- Added GitHub Actions CI.
- Added `installer/install.sh` and `installer/bin/manage.sh`.
- Added backend contract test and expanded smoke test.

- Added Tkinter GUI installer with 10 actions.
- Added 25+ modular React UI components.
- Added explicit SQLite schema file.
- Added CLI installer and runtime manager refresh.
