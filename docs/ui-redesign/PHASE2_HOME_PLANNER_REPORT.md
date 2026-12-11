# VeloCY V4.5 UI Redesign — Phase 2 Home + Planner Refresh

Date: 2026-06-24

## Scope

This phase continues the safe incremental redesign. It focuses on the primary rider journey:

1. Home / dashboard entry point
2. Trip planner
3. Trip result presentation

Backend routes and payload contracts are preserved. The active UI remains in `frontend/src/App.jsx`; legacy files under `frontend/src/pages/` are still kept for parity review and should not be deleted yet.

## Main UI changes

### Home

- Rebuilt the Home experience into a map-first transit dashboard.
- Added a compact live map preview panel using the existing Leaflet stack.
- Added a BusCy-style floating quick planner sheet adapted to the VeloCY V4.5 brand.
- Added clearer From / To quick fields that route the user into the full planner.
- Added a network snapshot card for stops, routes, and live vehicle count.
- Improved nearby departures card with loading, empty, error, and catchability states.
- Added quick action pills for Easy Planning, Routes, and Live Tracking.

### Planner

- Rebuilt the planner into a staged flow:
  - Step 1: Choose stops
  - Step 2: Time and preferences
  - Step 3: Trip results
- Added a map-context panel showing selected origin/destination stops and preview live vehicles.
- Kept search-first stop selection.
- Added Leave Now / Arrive By segmented control.
- Added preference cards for Fastest, Fewest Transfers, and Least Walking.
- Added a real `include_walking` toggle wired into the existing `/api/plan` payload.
- Preserved the existing arrival-based backend contract.
- Added warning banners for `plan.warnings`.
- Reworked itinerary results into a clearer timeline with large duration badge, metrics, route badges, and next actions.
- Stored successful plans into `localStorage.velocy45:last_plan` for compatibility with legacy itinerary-style views.

## Files changed

- `frontend/src/App.jsx`
- `frontend/src/styles.css`
- `docs/ui-redesign/PHASE2_HOME_PLANNER_REPORT.md`

## Backend/API impact

No backend files were changed.

The planner still posts to:

```text
POST /api/plan
```

Payload shape remains compatible:

```json
{
  "city": "limassol",
  "from_stop_id": "...",
  "to_stop_id": "...",
  "arrival_by": "YYYY-MM-DDTHH:mm",
  "include_walking": true
}
```

The only functional frontend adjustment is that `include_walking` can now be toggled from the UI instead of always being `true`.

## Validation

Command run:

```bash
cd frontend
npm ci --no-audit --no-fund
npm run build
```

Result:

```text
Frontend production build succeeded.
```

Build output observed:

```text
✓ 84 modules transformed.
✓ built in approximately 3.3 seconds.
```

## Known limitations / next phase

Phase 2 intentionally does not redesign every screen. Recommended next steps:

1. Phase 3: Route list and route detail redesign.
2. Phase 4: Live map / vehicle tracking redesign with freshness indicators.
3. Phase 5: Favorites and Settings polish.
4. Phase 6: Report/support flow and legacy cleanup.

Do not delete legacy screens until route, live, favorites, settings, and report parity has been verified.
