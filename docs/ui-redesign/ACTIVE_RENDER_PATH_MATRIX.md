# VeloCY V4.5 Active Render Path, API Matrix, and Storage Matrix

## Active frontend path

```text
frontend/src/main.jsx
  -> frontend/src/App.jsx
      -> frontend/src/styles.css
      -> frontend/src/ui/icons.jsx
```

The UI still contains reusable component folders, but the main active experience is currently implemented in `App.jsx`. Older page-router modules were archived to `frontend/src/legacy/pages/` in Phase 7.

## Active tabs / views

```text
home
planner state inside Home/Planner flow
routes
route detail state inside Routes flow
map/live tracking
favorites
settings
report/support
stop detail sheet
```

## Backend API contracts used by the active UI

```text
GET  /api/cities
GET  /api/feed-status
GET  /api/{city}/stops
GET  /api/{city}/routes
GET  /api/{city}/route-stops?route_id=<route_id>
GET  /api/vehicles
GET  /api/departures/{stop_id}
GET  /api/nearest-stops
POST /api/plan
```

## Local persistence keys

```text
velocy45:favorites        saved route patterns
velocy45:recent-stops     recently selected planner stops
velocy45:reports          local-only report/support queue
velocy45:last_plan              latest successful itinerary result
velocy45:ui_dark                dark-mode preference
velocy45:ui_units               distance unit preference
velocy45:ui_reduce_motion       reduced-motion preference
```

## Archived legacy modules

```text
frontend/src/legacy/pages/Home.jsx
frontend/src/legacy/pages/Itinerary.jsx
frontend/src/legacy/pages/Live.jsx
frontend/src/legacy/pages/Now.jsx
frontend/src/legacy/pages/Plan.jsx
frontend/src/legacy/pages/Report.jsx
frontend/src/legacy/pages/Settings.jsx
frontend/src/legacy/MapView.jsx.save
```

## High-risk states still requiring manual review

```text
geolocation denied
geolocation unavailable
empty GTFS city feed
missing live vehicle feed
stale vehicle timestamps
route-stops endpoint returns no geometry
plan endpoint returns no itinerary
malformed old localStorage values
mobile keyboard covering planner/search fields
map tile loading failure
```
