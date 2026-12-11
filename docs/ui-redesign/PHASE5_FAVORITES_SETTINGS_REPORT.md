# VeloCY V4.5 UI Phase 5 — Favorites + Settings Redesign

Date: 2026-06-24

## Scope

Phase 5 continues the safe incremental UI migration after the Live Tracking refresh. This phase focuses only on the personal and preference surfaces:

- Favorites
- Settings
- UI preference persistence
- local storage maintenance controls
- feed/status visibility

No backend contracts were changed.

## Favorites redesign

The old Favorites screen was a simple list of saved routes with a remove button. It has been rebuilt into an operational route board.

### Added

- Favorites hero panel with saved-route, city, and live-vehicle metrics.
- City-grouped favorite route sections.
- Route cards with route badge, route name, route ID, city, and live vehicle count.
- One-tap actions:
  - Open route detail
  - View live route on the live map
  - Remove favorite
- Stronger empty state with a direct Browse Routes action.

### Preserved

- Existing `velocy45:favorites` localStorage contract.
- Existing route-opening behavior.
- Existing favorite remove behavior.
- Existing backend API contracts.

## Settings redesign

The old Settings screen was mostly static. It now acts as a real app control panel.

### Added

- Appearance panel:
  - Dark mode toggle
  - Reduce motion toggle
  - Metric/imperial segmented control
- Feed health panel:
  - active city
  - stops loaded
  - routes loaded
  - live vehicles loaded
  - tracked city count
  - last live refresh
  - API base
- Local data panel:
  - clear last itinerary
  - clear recent stops
  - reset UI preferences
  - visible storage key list
- About panel describing the Phase 5 personal layer.

### Persistence keys

The following UI preference keys are now actively managed:

```text
velocy45:ui_dark
velocy45:ui_units
velocy45:ui_reduce_motion
```

The following existing data keys are preserved:

```text
velocy45:favorites
velocy45:recent-stops
velocy45:last_plan
```

## Global UI behavior

- Dark mode is applied through `document.documentElement.dataset.theme`.
- Reduced motion is applied through `document.documentElement.dataset.motion`.
- CSS includes dark-mode overrides for the redesigned surfaces and major existing card/shell components.

## Files changed

```text
frontend/src/App.jsx
frontend/src/styles.css
docs/ui-redesign/PHASE5_FAVORITES_SETTINGS_REPORT.md
```

## Validation

Command run:

```bash
cd frontend
npm ci --no-audit --no-fund
npm run build
```

Result:

```text
frontend production build succeeded
```

## Backend status

No backend files were changed.

The frontend still uses the existing contracts, including:

```text
GET /api/cities
GET /api/feed-status
GET /api/{city}/stops
GET /api/{city}/routes
GET /api/vehicles
GET /api/{city}/route-stops?route_id=<route_id>
POST /api/plan
```

## Next recommended phase

Phase 6 should handle:

1. Report / support flow redesign.
2. Itinerary / saved last-plan cleanup if still needed.
3. Legacy screen reconciliation.
4. Final pass over `frontend/src/pages/*` and unused component files.
5. Final mobile QA and visual consistency pass.
