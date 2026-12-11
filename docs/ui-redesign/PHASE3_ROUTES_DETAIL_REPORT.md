# VeloCY V4.5 UI Redesign — Phase 3 Routes + Route Detail

Date: 2026-06-24

## Scope

Phase 3 applies the new UI kit language to the route discovery and route-detail experience without changing backend contracts.

This phase deliberately stays inside the frontend layer and continues the safe incremental migration strategy:

- preserve `/api/{city}/routes`
- preserve `/api/{city}/route-stops?route_id=...`
- preserve existing route favorites in `localStorage`
- preserve the existing map/live navigation behavior
- do not delete legacy page files yet

## Main UI changes

### Routes list

The Routes screen now has a stronger route-browser structure:

1. Route-network hero card
2. City selector preserved in the top bar
3. Route statistics:
   - public lines
   - GTFS patterns
   - saved routes
4. Search-first route lookup
5. Filter chips:
   - all routes
   - saved only
   - expand all
   - collapse
6. Grouped line cards by public route number
7. Pattern preview rows inside every route group
8. Favorite toggle per route pattern
9. Empty state with reset action

### Route detail

The Route Detail screen now has a clearer operational layout:

1. Large route identity hero
2. Route number badge using the route color
3. Favorite action
4. Live map action
5. Route status tags:
   - stops
   - trips
   - live vehicles
   - saved state
6. Route path preview map using the stops returned by `/route-stops`
7. Stop sequence timeline
8. Timetable card with departure/arrival summary rows
9. Quick-facts card for mapped stops, trips, live vehicles, and saved state
10. Loading, empty, and limited-list states

## Files changed

```text
frontend/src/App.jsx
frontend/src/styles.css
docs/ui-redesign/PHASE3_ROUTES_DETAIL_REPORT.md
```

## Technical notes

### React / Leaflet

`Polyline` was added to the existing `react-leaflet` import so the route-detail map can draw a path preview from the returned stop coordinates.

New helper components/functions added:

```text
FitRouteBounds
RoutePathPreview
routeSearchText
routeGroupSearchText
formatGtfsClock
```

### Backend contract

No backend files were modified.

The screen still uses:

```text
GET /api/{city}/routes
GET /api/{city}/route-stops?route_id=<route_id>
GET /api/vehicles
```

### Persistence

Route favorites still use the existing `velocy45:favorites` localStorage key.

## Validation

Executed:

```bash
cd frontend
npm ci --no-audit --no-fund
npm run build
```

Result:

```text
Frontend production build succeeded.
```

## Recommended next phase

Phase 4 should rebuild the Live Map / Vehicle Tracking experience:

1. make feed freshness visible
2. add last-refreshed state
3. improve vehicle list cards
4. add route-filter summary
5. add no-feed/offline states
6. make selected-route live tracking clearer after opening from Route Detail
