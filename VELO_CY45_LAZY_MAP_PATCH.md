# VeloCY_V4_5 Lazy Live Map Patch

Implemented changes requested on 2026-07-01:

## Live route loading

- The app no longer loads all live vehicle routes by default.
- Default live feed scope is now:
  - the last route the user opened, plus
  - locally saved favourite routes for the active city.
- If the user has no last route and no favourites, the frontend sends `route_labels=__none__` and the backend returns an empty list instead of falling back to the full network.
- Selecting another route number on the map loads only that selected route.
- Opening a route detail or opening a route on the live map stores it in `localStorage` as `velocy45:last-route`.

## Backend API

- `/api/vehicles` now accepts:
  - `route_labels=30,31,...`
  - `route_ids=...`
  - `route_labels=__none__`
- Filtering is performed server-side after the cached GTFS-RT feed is decoded.

## Map route legend

- Added route-number boxes over the map.
- Added a route selector for loading a different single route without loading every route.
- Reworked the live filter panel into a route legend panel showing:
  - Last + favourites
  - priority route chips
  - other route selector

## Map layers / POIs

- Added map layer toggles for:
  - Local bus stops
  - Intercity stops
  - Airport express stops
  - Kiosks
  - Pharmacies
  - Supermarkets
  - Banks
  - Bicycles
  - Scooters
  - Police
  - Hospitals
- POI layers are lazy-loaded only when switched on and the map is zoomed in.
- Added `/api/pois` backend endpoint that proxies bounded Overpass queries for the enabled layer categories.
- Added basic server-side POI caching.

## Validation

- Frontend production build passed with Vite.
- Backend contract tests passed: `2 passed`.
