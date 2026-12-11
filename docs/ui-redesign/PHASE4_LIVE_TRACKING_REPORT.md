# VeloCY V4.5 UI Redesign — Phase 4 Live Tracking

Date: 2026-06-24

## Scope

Phase 4 rebuilds the Map tab into a stronger live vehicle tracking experience while preserving the existing backend contract and Leaflet integration.

This phase remains frontend-only and follows the incremental migration strategy:

- preserve `GET /api/vehicles`
- preserve `GET /api/{city}/stops`
- preserve existing route filter behavior from Route Detail
- preserve selected stop highlighting from nearby-stop flows
- do not delete legacy page files yet
- do not change backend polling semantics

## Main UI changes

### Live Tracking screen

The old Map tab has been replaced by a dedicated `LiveMapScreen` component with:

1. Live tracking hero card
2. Feed status language
3. visible vehicle count
4. live-route count
5. freshest-point metric
6. last-refresh timestamp
7. manual refresh action
8. feed error banner
9. route filter panel with per-route vehicle counts
10. map/list split layout for desktop and tablet
11. stacked mobile layout for phones

### Live map surface

The map now has clearer live tracking behavior:

1. bus markers remain route-labelled
2. selected bus marker is emphasized
3. stop markers are subdued so vehicles stay visually dominant
4. selected stop highlight from previous flows is preserved
5. selected vehicle recenters the map
6. live overlay shows active route filter and number of vehicles displayed
7. refresh state is visible in the map overlay

### Vehicle list

The live vehicle list now includes:

1. route badge
2. direction/headsign where available
3. vehicle identifier
4. freshness pill
5. selected row state
6. click-to-center behavior
7. loading state
8. empty state
9. route-filter empty state
10. feed-error retry state

### Freshness language

Vehicle positions now use a small freshness model in the UI:

- `fresh` for very recent updates
- `recent` for older but still useful updates
- `stale` for old updates
- `unknown` where `updated_at` is unavailable

This is a frontend-only display layer using the already returned `updated_at` field from the backend vehicle model.

## Files changed

```text
frontend/src/App.jsx
frontend/src/styles.css
docs/ui-redesign/PHASE4_LIVE_TRACKING_REPORT.md
```

## Technical notes

### New helper functions

```text
vehicleIdentity
vehicleRouteLabel
vehicleHeadSign
vehicleUpdatedDate
vehicleAgeSeconds
formatVehicleAge
vehicleFreshnessTone
formatLastRefresh
```

### New React state

```text
vehiclesLoading
vehiclesError
vehiclesUpdatedAt
vehiclesRefreshing
selectedVehicleId
```

### Polling behavior

The existing 8-second vehicle polling cadence is preserved. The polling function is now exposed as `loadVehicles`, so the UI can also trigger a manual refresh.

### Backend contract

No backend files were modified.

The screen still uses:

```text
GET /api/vehicles
GET /api/{city}/stops
GET /api/{city}/routes
```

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

Phase 5 should rebuild Favorites and Settings:

1. favorite route cards matching the new route-card system
2. empty-state guidance for favorites
3. settings grouped into Preferences, Accessibility, Notifications, and About
4. global theme/unit persistence confirmation
5. final consistency pass on saved states
