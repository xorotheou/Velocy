# Schema Inference and Data Lineage

## Primary schemas

### `stops.json`
- `id: str`
- `name: str`
- `lat: float`
- `lon: float`
- optional `zone`, `distance_m`

### `routes.json`
- `id: str`
- `short_name: str`
- `long_name: str`
- optional `description`, `color`

### `trip_segments.json`
- `route_id: str`
- `trip_id: str`
- `from_stop_id: str`
- `to_stop_id: str`
- `departure_time: HH:MM:SS`
- `arrival_time: HH:MM:SS`

## Data lineage

1. **Static data** enters through `backend/data/*.json` and `backend/gtfs_static/feeds/*/*.txt`.
2. `data_loader.py` converts JSON rows into typed Pydantic models.
3. `main.py` exposes those models via `/api/stops`, `/api/routes`, `/api/departures`, `/api/{city}/*`.
4. `routing_agent.py` derives plan results from `trip_segments.json` + stops/routes maps.
5. `realtime.py` enriches map state with GTFS-RT vehicle positions.
6. `persistence.py` stores mutable app-state entities (favorites and alerts) in SQLite.
7. Frontend consumes API responses in `src/App.jsx` and binds them into Home, Planner, Routes, Map, Favorites, and Settings views.
