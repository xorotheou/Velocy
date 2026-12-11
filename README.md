# VeloCY V4.5 Final Production Bundle

VeloCY V4.5 combines the working BusCy and VeloCy variants into one Cyprus bus platform with a FastAPI backend, React/Vite frontend, GTFS static feed support, route planning, map views, route-stop drilldown, favourites persistence, alerts persistence, smoke tests, CI, and both local and production installers.


## UI refresh release candidate

This bundle includes the completed Phase 1–7 UI refresh. The active UI is rendered from `frontend/src/App.jsx`; older page-router modules are archived under `frontend/src/legacy/pages/` for reference. See:

- `RELEASE_NOTES_UI_REFRESH.md`
- `docs/ui-redesign/PHASE7_FINAL_POLISH_QA_REPORT.md`
- `docs/ui-redesign/RELEASE_CANDIDATE_CHECKLIST.md`
- `docs/ui-redesign/ACTIVE_RENDER_PATH_MATRIX.md`

## Included installers

### Local installer
```bash
python3 tools/restore_transit_data.py
bash installer/install.sh
bash installer/bin/manage.sh start
```

### Production installer
```bash
python3 tools/restore_transit_data.py
sudo bash installer/production/deploy.sh --domain yourdomain.com --email you@example.com --https
```

## Ports
- Preferred backend: `9443`
- Preferred frontend: `9444`

On first install/start, VeloCY V4.5 checks whether those ports are free. If not, it chooses the next free pair in its own reserved range and saves them permanently to `.runtime/velocy45_ports.env`. See `VELOCY45_FRESH_INSTALL_NOTES.md`.

## Current scope verified
- backend health and API catalogue
- planner contract
- route/stops feed loading
- city feed status
- route detail stops endpoint
- favourite route persistence
- frontend production build
- local lifecycle scripts
- production deployment assets for nginx, systemd, healthchecks, rollback

## Logs

Runtime and installer entrypoints write active diagnostics to `.runtime/logs/` and rewrite the current-session files on each start or restart so they stay small and easy to inspect:

- `.runtime/logs/velocy45.log`
- `.runtime/logs/backend.log`
- `.runtime/logs/frontend.log`
- `.runtime/logs/install.log`
- `.runtime/logs/status.log`

Each restart resets the active run, backend, frontend, and status logs, then records port cleanup, process launches, pid snapshots, and crash/exit details.

## Repository import

See `REPOSITORY_IMPORT.md` for compressed datasets, source archive changes and redistribution review.
