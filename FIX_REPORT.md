# VeloCY V4.5 data-loading fix report

## Main diagnosis
The production build already contained the Cyprus GTFS ZIP feeds under `backend/gtfs_static/zips`, but not every feed had been extracted into the city-facing `backend/gtfs_static/feeds/<city>/latest` folders used by the API.

That meant the frontend could ask for cities such as Larnaca or Famagusta, but `/api/<city>/routes`, `/api/<city>/stops`, `/api/<city>/stop-times`, and `/api/<city>/route-stops` could fail because the expected GTFS `.txt` files were missing.

## Integrated data
The fixed build now self-heals the feed folders from the packaged GTFS ZIP files at backend startup:

- Limassol ← EMEL
- Larnaca ← LPT
- Nicosia ← NPT
- Paphos ← OSYPA
- Famagusta ← OSEA
- National / Intercity ← INTERCITY
- PAME ← PAME

## Verified endpoint counts

| Feed | Routes | Stops | Stop times |
|---|---:|---:|---:|
| Limassol | 248 | 1,395 | 161,106 |
| Larnaca | 154 | 1,054 | 115,879 |
| Nicosia | 226 | 1,712 | 341,082 |
| Paphos | 110 | 863 | 71,716 |
| Famagusta | 53 | 437 | 63,790 |
| National / Intercity | 66 | 121 | 10,655 |
| PAME | 3 | 21 | 920 |

## Code fixes made

1. `backend/main.py`
   - Added automatic extraction from `backend/gtfs_static/zips/<OPERATOR>/*.zip` into `backend/gtfs_static/feeds/<city>/latest`.
   - Corrected city/operator metadata: Larnaca is `LPT`; Nicosia is `NPT`.
   - Added `pame` feed exposure.
   - Enriched `/api/<city>/route-stops` so it now returns:
     - representative stop sequence,
     - route metadata,
     - all timetable trip summaries for that route,
     - `trip_count`.

2. `frontend/src/App.jsx`
   - Route detail page now displays a real trip timetable list, not only a representative stop sequence.
   - Route detail still shows the stop sequence separately.

3. `frontend/package.json`
   - Build/dev scripts now call Vite directly through `node node_modules/vite/bin/vite.js`, avoiding broken copied `.bin` launcher issues.

4. `installer/bin/manage.sh`
   - `RUN.sh` can now fall back to system `python3` if `.runtime/venv` does not exist, instead of failing immediately with `No such file or directory`.

## Validation performed

The fixed app was started locally and these endpoints returned HTTP 200 through the frontend proxy:

- `/api/cities`
- `/api/larnaca/routes`
- `/api/famagusta/stops`
- `/api/pame/stop-times`
- `/api/larnaca/route-stops?route_id=20000011`

The Larnaca route detail endpoint returned 31 representative stops and 73 timetable trips for route `20000011`.

## Important limitation
This fix uses the GTFS ZIPs already packaged inside the app. It does not fetch fresh live feeds from the internet. For production, the next step is to add a scheduled GTFS refresh/update mechanism and a feed freshness warning in the UI.
