# VeloCY V4.5 Backend

FastAPI backend for a simple Cyprus bus route planner + live-ish info demo.

Features:
- List stops and routes
- Nearest stops by GPS
- Simple backward route planning (arrival-time based)
- Favourites & alerts endpoints (in-memory for demo)
- Support for Sunday/holiday schedules via `calendar.json`

## Quick start

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
PORT=9443 uvicorn main:app --reload --port 9443
# or: ./start.sh
```

API will run on: http://127.0.0.1:9443

Docs:
- Swagger UI: http://127.0.0.1:9443/docs
- ReDoc: http://127.0.0.1:9443/redoc
```
## Live vehicle positions (GTFS-Realtime)

By default, the backend serves **mock** vehicle positions for the Live screen.

To connect to a real feed, set:

- `VELOCY45_VEHICLES_SOURCE=gtfsrt`
- `VELOCY45_GTFS_RT_URL="<VehiclePositions feed URL>"`
- Optional: `VELOCY45_GTFS_RT_HEADERS_JSON='{"Authorization":"Bearer ..."}'`
- Optional: `VELOCY45_GTFS_RT_POLL_SECONDS=10`

Example:

```bash
export VELOCY45_VEHICLES_SOURCE=gtfsrt
export VELOCY45_GTFS_RT_URL="https://example.com/gtfsrt/vehiclepositions.pb"
export VELOCY45_GTFS_RT_POLL_SECONDS=10
# optional auth headers
export VELOCY45_GTFS_RT_HEADERS_JSON='{"Authorization":"Bearer REPLACE_ME"}'
./start.sh
```

The endpoint supports an optional bounding box filter:

```
GET /api/vehicles?min_lat=...&min_lon=...&max_lat=...&max_lon=...
```

This is useful for map viewport filtering.

## Cyprus National Access Point (default GTFS-RT)

This backend is pre-configured to use the Republic of Cyprus National Access Point GTFS-RT web service by default:

- `http://20.19.98.194:8328/Api/api/gtfs-realtime`

Source: Cyprus National Access Point dataset “Public Transport Real-Time Data (GTFS-RT)” (CC BY 4.0).

### Override (if you have a different operator feed)

```bash
export VELOCY45_VEHICLES_SOURCE=gtfsrt
export VELOCY45_GTFS_RT_URL="https://your-feed/vehiclepositions.pb"
```

### Switch back to mock vehicles

```bash
export VELOCY45_VEHICLES_SOURCE=mock
```


## Operator filter (Limassol EMEL)

By default, live vehicles are filtered to EMEL (Limassol) using EMEL's static GTFS routes.

Override:

```bash
export VELOCY45_OPERATOR_FILTER=ALL   # show all Cyprus operators
# or
export VELOCY45_OPERATOR_FILTER=EMEL  # EMEL only (default)
```

Static GTFS source (default):

```bash
export VELOCY45_EMEL_GTFS_STATIC_URL="https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C6_google_transit.zip&rel=True"
```
