# VeloCY V4.5 UI Refresh — Final Phase 7 Release Candidate

This ZIP is the final staged UI-refresh bundle after Phases 1–7.

## What changed across the UI refresh

- New transit-style shell and visual language.
- Modernized Home dashboard.
- Rebuilt Planner with staged stop selection, time preference, route preferences, and clear results.
- Rebuilt Routes browser and Route Detail view.
- Rebuilt Live Tracking map and vehicle list.
- Rebuilt Favorites board.
- Rebuilt Settings control panel.
- Added honest local-only Support / Report flow.
- Archived inactive legacy page modules.
- Preserved backend API contracts.
- Preserved local-first behavior.

## Phase 7 final changes

- Bottom navigation now uses semantic buttons in a primary `nav` landmark.
- Settings now labels the bundle as Release QA instead of Phase 6.
- Legacy page modules moved to `frontend/src/legacy/pages/`.
- Final QA documents added under `docs/ui-redesign/`.
- Frontend production build validated.
- Core backend smoke endpoints validated.

## Run locally

```bash
cd VeloCY V4.5
bash start.sh
```

Then open:

```text
http://127.0.0.1:9444
```

## Ports

```text
Backend:  9443
Frontend: 9444
```

## Validation summary

```text
Frontend build: passed
Backend smoke: /health, /api/cities, /api/feed-status, /api/limassol/routes, /api/limassol/stops passed
Backend contracts: preserved
Legacy pages: archived, not deleted
```
