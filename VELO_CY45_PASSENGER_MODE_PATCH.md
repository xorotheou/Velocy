# VeloCY_V4_5 Passenger Mode Patch

This patch implements the passenger-facing feature bundle requested after the lazy live-map performance patch.

## Implemented in the frontend

- **From / To now accept more than stop names**
  - Search suggestions include stops plus Cyprus places, cities, villages, and Limassol areas.
  - Included aliases/examples: Limassol, Paphos/Pafos, Nicosia, Larnaca, Famagusta, Germasogeia/Germasogia, Molos, Limassol Marina, Kanika, Kolossi, Erimi, Tala, Paphos Harbour.
  - Place selections snap to the nearest loaded bus stop and show the walking distance.

- **Map pinpoint origin/destination**
  - Trip Planner now has a tappable map.
  - User can choose origin or destination pin.
  - The app snaps the pin to the nearest stop and carries that stop into `/api/plan`.

- **Next Bus behaviour**
  - Home screen now says **Next Bus**.
  - **Arrive by** is removed from Home and kept inside the Trip Planner.
  - In the planner, `Next Bus` uses a near-term search window and displays calculated arrival options.

- **User route preferences**
  - Planner and Settings now support:
    - Fastest
    - Least changes
    - Least walking
    - One bus only
    - Multiple buses
  - Preference is stored locally as `velocy45:journey_preference`.

- **Planner route drawing**
  - Trip results include a route map.
  - Bus sections draw in blue.
  - Walking/transfer links draw in red dashed lines.

- **Weather and walking intelligence panel**
  - Planner shows temperature, humidity, and weather condition when available.
  - Shows estimated walking distance/time.
  - Gradient/uphill fields are present but explicitly marked as needing DEM/elevation integration.

- **Live route nearest-bus focus**
  - When a specific route is selected, the live map attempts to read user location and auto-selects the nearest live bus on that route.

- **Ultra Light Route Lock**
  - Route Detail and Live Map include **Lock route**.
  - Locking a route opens a simple one-screen mode showing only the locked route map, visible buses, and unlock/full-map controls.
  - Stored locally using `velocy45:locked_route` and `velocy45:ultra_light_mode`.

- **Send route / send plan**
  - Route Detail includes **Send route**.
  - Planner result includes **Send route**.
  - Uses Web Share API where supported; otherwise copies the text to clipboard or opens an email fallback.
  - Works for WhatsApp/Viber/SMS/email through the phone's share sheet when available.

- **Favourite route rename**
  - Favourites screen now has **Rename bus**.
  - Nickname is discoverable from the Home search bar.

- **Home search bar**
  - Main page now has a search bar for destination, route number, stop, place, or favourite nickname.

- **Interests screen placeholder**
  - New Interests tab added.
  - Placeholder sections: sightseeing, food stops, day trips, accessibility.

- **Bus alarm screen**
  - Settings and Home open a Bus Alarm screen.
  - Alarm calculation: `next bus minutes − walking time − 5 min default buffer − user extra buffer`.
  - User can set walking speed and extra buffer.
  - Uses browser notification if permission is granted, otherwise alert fallback.
  - Note: production mobile builds should use native local notifications so alarms survive sleep/restart.

- **Offline / no-live prediction mode**
  - If a specific route has no live vehicle positions but route pattern stops are available, the live map shows clearly labelled **estimated** bus markers.
  - The UI warns that these are predicted normal positions, not GPS/live data.

## Still requires real data/API integration later

- True cross-city routing, e.g. `Limassol → Pafos`, requires a proper multi-feed national/intercity routing graph. The UI now accepts those names, but the routing engine still depends on available stop/trip data.
- Gradient/uphill percentage requires an elevation/DEM service such as Copernicus DEM, SRTM, Open-Elevation, or a local tile/rasters pipeline.
- Native mobile alarms need Capacitor/Cordova/Android local notification support if the app will be packaged as a mobile app.
- WhatsApp/Viber-specific sending is best handled through OS share sheet or dedicated deep links in a native wrapper.

## Files changed

- `frontend/src/App.jsx`
- `frontend/src/styles.css`
- `VELO_CY455_PASSENGER_MODE_PATCH.md`

## Validation

- Frontend build: `npm run build` passed.
- Backend contract tests: `python3 -m pytest tests/test_backend_contract.py -q` passed.
