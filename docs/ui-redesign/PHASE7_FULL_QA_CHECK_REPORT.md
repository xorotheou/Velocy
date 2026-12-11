# VeloCY V4.5 Phase 7 Full QA Check Report

Date: 2026-06-24

## Scope

This check inspected the Phase 7 final release ZIP after the staged UI refresh. The review covered:

- frontend production build
- backend import/compile check
- backend smoke endpoints
- pytest backend contract test
- launcher scripts
- installer/manage script startup
- forbidden/reserved port references
- release packaging safety

## Result

The checked release is now a stronger release-candidate package. During QA, four issues were found and fixed.

## Issues Found and Fixed

### 1. `/api/vehicles` could return HTTP 500 when the live GTFS-RT feed was unavailable

Problem:

The backend attempted to connect to the external GTFS-RT live vehicle endpoint. If the endpoint was unavailable, blocked, or refused the connection, the exception propagated as a backend 500.

Fix:

`backend/realtime.py` now treats the live vehicle feed as an operational dependency. If the feed cannot be reached, the backend returns cached vehicles when available, otherwise an empty list. This lets the UI show a proper no-live-feed state instead of breaking the app.

Also, packaged static GTFS ZIPs are now used before network download attempts, so local/offline installs and smoke checks are faster and more deterministic.

### 2. `backend/start.sh` used Uvicorn reload mode by default

Problem:

Default `--reload` mode is useful during development but not ideal for tests, smoke checks, or release usage. It also caused process-shutdown problems during pytest.

Fix:

`backend/start.sh` now runs without reload by default. Reload can still be enabled explicitly with:

```bash
UVICORN_RELOAD=1 ./backend/start.sh
```

### 3. `smoke_test.py` had stale UI text assertions

Problem:

The smoke test still looked for older UI text such as `Live Map`, while the Phase 7 app now uses `Live Tracking`.

Fix:

The smoke test now checks the current active UI strings and also validates that `/api/vehicles` returns a list instead of failing.

### 4. `installer/bin/manage.sh` did not `cd frontend` before launching Vite dev mode

Problem:

If `frontend/dist` did not exist, `manage.sh` attempted to run `npm run dev` from the repository root rather than from `frontend/`, causing launcher failure.

Fix:

The dev-mode branch now changes into `frontend/` before launching Vite.

### 5. GitHub Actions workflow used an outdated `bus/` path

Problem:

`.github/workflows/ci.yml` expected the repository to live under a `bus/` subfolder.

Fix:

The workflow now uses the actual project-root paths:

- `backend`
- `frontend`
- root-level `smoke_test.py`
- root-level `pytest`

## Validation Commands Run

```bash
python3 -m compileall -q backend installer tests smoke_test.py
cd frontend && npm run build
python3 smoke_test.py
python3 -m pytest -q tests/test_backend_contract.py
bash installer/bin/manage.sh start
bash installer/bin/manage.sh stop
bash start.sh
```

## Validation Results

### Frontend build

Passed.

```text
✓ 84 modules transformed.
✓ built successfully
```

### Backend compile check

Passed.

### Smoke test

Passed.

```text
[SMOKE] PASS
```

Smoke test coverage includes:

- `/health`
- `/api/routes`
- `/api/stops`
- `/api/cities`
- `/api/feed-status`
- `/api/vehicles`
- `/api/limassol/routes`
- `/api/limassol/route-stops`
- `/api/nearest-stops` POST
- `/api/nearest-stops` GET
- `/api/departures/{stop_id}`
- favourites add/list/delete

### Pytest backend contract

Passed.

```text
1 passed
```

### Manual endpoint check

Passed.

Observed endpoint responses:

- `/health` → 200
- `/api/cities` → list of 7 cities
- `/api/feed-status` → feed status object
- `/api/limassol/routes` → list of 178 routes
- `/api/limassol/stops` → list of 1395 stops
- `/api/vehicles` → list response; empty if feed unavailable

### Launcher check

Passed.

Both launcher styles were checked:

- `bash installer/bin/manage.sh start`
- `bash start.sh`

Both served:

- backend at `http://127.0.0.1:9443`
- frontend at `http://127.0.0.1:9444`

## Port Check

No active config/script reference was found for the previously forbidden runtime ports `4173` or `8011`.

The grep hits for `7071` were coordinate values in Limassol latitude/longitude, not port references.

Current local runtime ports remain:

- backend: `9443`
- frontend: `9444`

## Remaining Notes

- `deploy/RUN_ON_HETZNER_9444.md` and related nginx files still reference port `9444`. This is not one of the explicitly forbidden ports, but it is a deployment-specific legacy path. If you want a fully unified deployment configuration, the next pass should standardize production deployment around your preferred public port/domain.
- `frontend/src/legacy/` is intentionally preserved. Those files should not be deleted until one more real-device/manual UI pass confirms there is no missing legacy behavior.
- Browser-level visual testing was not performed with a real mobile browser in this environment. The frontend build and launcher checks passed, but final mobile-device interaction should still be checked manually.

## Release Recommendation

This checked ZIP is a better release candidate than the original Phase 7 package because it includes fixes for live-feed failure handling, test stability, launcher correctness, and CI path correctness.
