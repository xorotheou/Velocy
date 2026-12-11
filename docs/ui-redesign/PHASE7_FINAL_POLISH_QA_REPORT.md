# VeloCY V4.5 UI Phase 7 — Final Polish, QA, and Release Candidate

Date: 2026-06-24

## Purpose

Phase 7 closes the staged VeloCY V4.5 UI refresh. The goal of this phase was not another major redesign. It was a final stabilization pass after Phases 1–6: polish the active shell, improve accessibility semantics, archive inactive page modules, validate the frontend build, smoke-check core backend endpoints, and produce a release-candidate ZIP.

## Scope Completed

### 1. Active UI stabilization

The active render path remains:

- `frontend/src/main.jsx`
- `frontend/src/App.jsx`
- `frontend/src/styles.css`
- `frontend/src/ui/icons.jsx`

No backend payload contracts were changed.

### 2. Bottom navigation accessibility polish

The bottom navigation was changed from clickable `div` elements to semantic `button` elements inside a `nav` landmark.

Why this matters:

- keyboard focus is more reliable
- screen readers receive a proper primary-navigation region
- active tab is exposed through `aria-current="page"`
- native button behavior is preserved while CSS removes browser button chrome

### 3. Settings release labelling

The Settings screen no longer presents the app as “Phase 6”. It now presents the build as a release-QA state and describes Phase 7 as the release-candidate stabilization pass.

### 4. Legacy page archive

The inactive page-router modules were moved from:

- `frontend/src/pages/`

into:

- `frontend/src/legacy/pages/`

Archived files:

- `Home.jsx`
- `Itinerary.jsx`
- `Live.jsx`
- `Now.jsx`
- `Plan.jsx`
- `Report.jsx`
- `Settings.jsx`

The old saved map copy remains archived as:

- `frontend/src/legacy/MapView.jsx.save`

This is intentionally conservative: the files were archived, not destroyed.

### 5. Legacy README updated

`frontend/src/legacy/README.md` now explains the active render path and the reason for preserving inactive files.

## Validation Performed

### Frontend production build

Command:

```bash
cd frontend
npm ci --no-audit --no-fund
npm run build
```

Result:

```text
vite v6.4.1 building for production...
✓ 84 modules transformed.
✓ built successfully
```

Build output at validation time:

```text
index.html                 0.40 kB │ gzip:   0.27 kB
assets/index-*.css        86.96 kB │ gzip:  19.80 kB
assets/index-*.js        421.69 kB │ gzip: 126.32 kB
```

### Backend smoke check

Command shape:

```bash
cd backend
python -m uvicorn main:app --host 127.0.0.1 --port 9443
```

Smoke-checked endpoints:

```text
GET /health              -> {"status":"ok"}
GET /api/cities          -> 7 cities
GET /api/feed-status     -> feed status object with cities
GET /api/limassol/routes -> 178 routes
GET /api/limassol/stops  -> 1395 stops
```

### Import scan

No active import references to `frontend/src/pages/` were found after the archive move. The active app continues to build from `App.jsx`.

## Files Changed in Phase 7

```text
frontend/src/App.jsx
frontend/src/styles.css
frontend/src/legacy/README.md
frontend/src/legacy/pages/Home.jsx
frontend/src/legacy/pages/Itinerary.jsx
frontend/src/legacy/pages/Live.jsx
frontend/src/legacy/pages/Now.jsx
frontend/src/legacy/pages/Plan.jsx
frontend/src/legacy/pages/Report.jsx
frontend/src/legacy/pages/Settings.jsx
docs/ui-redesign/PHASE7_FINAL_POLISH_QA_REPORT.md
docs/ui-redesign/RELEASE_CANDIDATE_CHECKLIST.md
docs/ui-redesign/ACTIVE_RENDER_PATH_MATRIX.md
RELEASE_NOTES_UI_REFRESH.md
```

## What Was Not Changed

- Backend routing logic was not redesigned.
- GTFS data was not modified.
- API payloads were not changed.
- The live vehicle polling contract was not changed.
- The local report queue remains local-only.
- Archived legacy files were not deleted.

## Release Candidate Status

This bundle is ready for manual app review as the final UI-refresh release candidate.

Recommended manual checks before deploying publicly:

1. Run `bash start.sh`.
2. Open `http://127.0.0.1:9444`.
3. Test on narrow mobile width first.
4. Verify Home, Planner, Routes, Route Detail, Map, Favorites, Settings, and Report flow.
5. Confirm the Support form is understood as local-only.
6. Confirm no old Phase 6 wording remains in visible UI except historical documentation.
