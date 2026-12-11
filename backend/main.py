from __future__ import annotations

import csv
import os
import shutil
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
from typing import List, Optional
import logging
import time
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from geopy.distance import geodesic
import httpx

from config import settings
from data_loader import load_routes, load_stops, load_trip_segments
from models import (
    AlertConfig,
    Departure,
    FavouriteRoute,
    FavouriteStop,
    NearestStopsRequest,
    PlanRequest,
    PlanResult,
    Route,
    Stop,
    VehiclePosition,
)
from realtime import get_vehicle_positions
from routing_agent import plan_journey
from persistence import (
    init_db,
    list_favourite_stops as db_list_favourite_stops,
    upsert_favourite_stop,
    delete_favourite_stop as db_delete_favourite_stop,
    list_favourite_routes as db_list_favourite_routes,
    upsert_favourite_route,
    delete_favourite_route as db_delete_favourite_route,
    add_alert as db_add_alert,
    list_alerts as db_list_alerts,
    delete_alert as db_delete_alert,
)
from poi_service import load_pois as load_map_pois

app = FastAPI(title=settings.app_name)

logger = logging.getLogger("cybus.backend")


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    logger.warning("HTTP error on %s %s: %s", request.method, request.url.path, exc.detail)
    return JSONResponse(
        status_code=exc.status_code,
        content={"ok": False, "error": {"code": exc.status_code, "message": exc.detail}},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"ok": False, "error": {"code": 500, "message": "Internal server error"}},
    )

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# City-based GTFS (.txt) endpoints
# ---------------------------------------------------------------------------
# Default folder in this repo:
#   backend/gtfs_static/feeds/<city>/latest/*.txt
#
# You may override the base folder via VELOCY45_FEEDS_DIR.
FEEDS_DIR = Path(os.environ.get("VELOCY45_FEEDS_DIR", Path(__file__).parent / "gtfs_static" / "feeds"))

CITY_FEEDS: dict[str, dict[str, object]] = {
    "limassol": {"label": "Limassol", "folder": FEEDS_DIR / "limassol" / "latest", "operator": "EMEL"},
    "larnaca": {"label": "Larnaca", "folder": FEEDS_DIR / "larnaca" / "latest", "operator": "LPT"},
    "nicosia": {"label": "Nicosia", "folder": FEEDS_DIR / "nicosia" / "latest", "operator": "NPT"},
    "paphos": {"label": "Paphos", "folder": FEEDS_DIR / "paphos" / "latest", "operator": "OSYPA"},
    "famagusta": {"label": "Famagusta", "folder": FEEDS_DIR / "famagusta" / "latest", "operator": "OSEA"},
    "national": {"label": "Intercity (National)", "folder": FEEDS_DIR / "national" / "latest", "operator": "INTERCITY"},
    "pame": {"label": "PAME", "folder": FEEDS_DIR / "pame" / "latest", "operator": "PAME"},
}

CITY_ZIP_ALIASES: dict[str, str] = {
    "limassol": "EMEL",
    "larnaca": "LPT",
    "nicosia": "NPT",
    "paphos": "OSYPA",
    "famagusta": "OSEA",
    "national": "INTERCITY",
    "pame": "PAME",
}

REQUIRED_GTFS_FILES = (
    "agency.txt",
    "calendar_dates.txt",
    "feed_info.txt",
    "routes.txt",
    "shapes.txt",
    "stops.txt",
    "stop_times.txt",
    "translations.txt",
    "trips.txt",
)


def _feed_folder_has_required_files(folder: Path) -> bool:
    return folder.exists() and all((folder / filename).exists() for filename in REQUIRED_GTFS_FILES)


def _latest_zip_for_operator(operator_code: str) -> Path | None:
    zips_dir = Path(__file__).parent / "gtfs_static" / "zips" / operator_code
    candidates = sorted(zips_dir.glob("*.zip"), key=lambda p: p.stat().st_mtime, reverse=True)
    return candidates[0] if candidates else None


def _extract_zip_feed(zip_path: Path, target_folder: Path) -> None:
    tmp_folder = target_folder.parent / f".{target_folder.name}.tmp"
    if tmp_folder.exists():
        shutil.rmtree(tmp_folder)
    tmp_folder.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as zf:
        for filename in REQUIRED_GTFS_FILES:
            try:
                with zf.open(filename) as src, (tmp_folder / filename).open("wb") as dst:
                    shutil.copyfileobj(src, dst)
            except KeyError:
                raise RuntimeError(f"GTFS zip {zip_path} is missing {filename}")
    target_folder.parent.mkdir(parents=True, exist_ok=True)
    if target_folder.exists():
        shutil.rmtree(target_folder)
    tmp_folder.rename(target_folder)


def ensure_city_feeds_from_zips() -> None:
    """Self-heal packaged builds where GTFS ZIPs exist but latest city folders are empty.

    This fixes the common production failure where the UI lists a city, but
    /api/<city>/routes, /api/<city>/stops, /api/<city>/stop-times, and
    /api/<city>/route-stops fail because the GTFS txt files were never extracted.
    """
    for city_id, operator_code in CITY_ZIP_ALIASES.items():
        meta = CITY_FEEDS.get(city_id)
        if not meta:
            continue
        folder = meta["folder"]
        assert isinstance(folder, Path)
        if _feed_folder_has_required_files(folder):
            continue
        zip_path = _latest_zip_for_operator(operator_code)
        if zip_path is None:
            logger.warning("No packaged GTFS ZIP found for city=%s operator=%s", city_id, operator_code)
            continue
        try:
            _extract_zip_feed(zip_path, folder)
            logger.info("Extracted GTFS feed for city=%s operator=%s from %s", city_id, operator_code, zip_path)
        except Exception:
            logger.exception("Failed to extract GTFS feed for city=%s operator=%s", city_id, operator_code)


ensure_city_feeds_from_zips()


def _get_city_folder(city: str) -> Path:
    c = (city or "").strip().lower()
    if c not in CITY_FEEDS:
        raise HTTPException(status_code=400, detail=f"Unknown city '{city}'. Valid: {sorted(CITY_FEEDS.keys())}")
    folder = CITY_FEEDS[c]["folder"]
    assert isinstance(folder, Path)
    if not folder.exists():
        raise HTTPException(status_code=500, detail=f"GTFS feed folder missing for city '{c}': {folder}")
    return folder


def _load_gtfs_csv(folder: Path, filename: str) -> list[dict[str, str]]:
    fp = folder / filename
    if not fp.exists():
        raise HTTPException(status_code=404, detail=f"{filename} not found for this city feed")
    with fp.open(newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def _route_ids_with_trips(folder: Path) -> set[str]:
    trips = _load_gtfs_csv(folder, "trips.txt")
    return {row.get("route_id", "").strip() for row in trips if row.get("route_id")}


def _shape_points_from_rows(shape_rows: list[dict[str, str]]) -> list[dict[str, float | int]]:
    points: list[dict[str, float | int]] = []
    for row in shape_rows:
        try:
            lat = float(row.get("shape_pt_lat") or 0)
            lon = float(row.get("shape_pt_lon") or 0)
            sequence = int(float(row.get("shape_pt_sequence") or 0))
        except (TypeError, ValueError):
            continue
        points.append({
            "lat": lat,
            "lon": lon,
            "sequence": sequence,
        })
    points.sort(key=lambda item: item["sequence"])
    return points


def _straight_line_path(from_lat: float, from_lon: float, to_lat: float, to_lon: float, mode: str = "walk", source: str = "fallback") -> dict:
    distance_m = geodesic((from_lat, from_lon), (to_lat, to_lon)).meters
    return {
        "mode": mode,
        "source": source,
        "distance_m": int(round(distance_m)),
        "duration_minutes": max(1, int(round(distance_m / 80.0))),
        "points": [
            {"lat": from_lat, "lon": from_lon},
            {"lat": to_lat, "lon": to_lon},
        ],
    }


def _fetch_walk_geometry(from_lat: float, from_lon: float, to_lat: float, to_lon: float) -> dict:
    osrm_base = os.environ.get("VELOCY45_OSRM_BASE", "https://router.project-osrm.org").rstrip("/")
    last_error: str | None = None
    for profile in ("walking", "foot", "driving"):
        url = f"{osrm_base}/route/v1/{profile}/{from_lon},{from_lat};{to_lon},{to_lat}"
        try:
            response = httpx.get(
                url,
                params={
                    "overview": "full",
                    "geometries": "geojson",
                    "steps": "false",
                    "alternatives": "false",
                },
                timeout=8.0,
            )
            response.raise_for_status()
            payload = response.json()
            routes = payload.get("routes") or []
            if not routes:
                last_error = f"{profile}: no route returned"
                continue
            route = routes[0] or {}
            geometry = route.get("geometry") or {}
            coordinates = geometry.get("coordinates") or []
            points = []
            for coord in coordinates:
                if not isinstance(coord, (list, tuple)) or len(coord) < 2:
                    continue
                lon, lat = coord[:2]
                points.append({"lat": float(lat), "lon": float(lon)})
            if len(points) < 2:
                last_error = f"{profile}: insufficient geometry"
                continue
            distance_m = route.get("distance")
            duration_s = route.get("duration")
            return {
                "mode": "walk",
                "source": f"osrm:{profile}",
                "distance_m": int(round(float(distance_m))) if distance_m is not None else int(round(geodesic((from_lat, from_lon), (to_lat, to_lon)).meters)),
                "duration_minutes": max(1, int(round(float(duration_s) / 60.0))) if duration_s is not None else max(1, int(round(geodesic((from_lat, from_lon), (to_lat, to_lon)).meters / 80.0))),
                "points": points,
            }
        except Exception as exc:
            last_error = f"{profile}: {exc}"
            continue
    fallback = _straight_line_path(from_lat, from_lon, to_lat, to_lon)
    if last_error:
        fallback["source"] = f"{fallback['source']} ({last_error})"
    return fallback


init_db()


def _build_departure_index() -> dict[str, list[TripSegment]]:
    index: dict[str, list[TripSegment]] = {}
    for segment in load_trip_segments():
        index.setdefault(segment.from_stop_id, []).append(segment)
    return index


DEPARTURES_BY_STOP = _build_departure_index()


def get_stops() -> dict[str, Stop]:
    return load_stops()


def get_routes() -> dict[str, Route]:
    return load_routes()


@app.get("/health")
def health():
    return {"status": "ok"}


# Compatibility alias: some clients call /api/health
@app.get("/api/health")
def api_health():
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# Static catalogue endpoints (demo JSON in backend/data/*.json)
# ---------------------------------------------------------------------------
@app.get(settings.api_prefix + "/stops", response_model=List[Stop])
def list_stops(stops=Depends(get_stops)):
    return list(stops.values())


@app.get(settings.api_prefix + "/routes", response_model=List[Route])
def list_routes(routes=Depends(get_routes)):
    return list(routes.values())


# ---------------------------------------------------------------------------
# Planner + nearest + departures + vehicles
# ---------------------------------------------------------------------------
@app.post(settings.api_prefix + "/plan", response_model=PlanResult)
def plan(req: PlanRequest):
    return plan_journey(req)


@app.post(settings.api_prefix + "/nearest-stops", response_model=List[Stop])
def nearest_stops(req: NearestStopsRequest, stops=Depends(get_stops)):
    items: list[tuple[float, Stop]] = []
    for stop in stops.values():
        d_m = geodesic((req.location.lat, req.location.lon), (stop.lat, stop.lon)).meters
        if d_m <= req.max_distance_m:
            items.append((d_m, stop))
    items.sort(key=lambda x: x[0])
    out: list[Stop] = []
    for d_m, s in items[: req.limit]:
        # include distance for UI convenience
        try:
            s.distance_m = float(d_m)
        except Exception:
            pass
        out.append(s)
    return out


# ------------------------------------------------------------
# Stop ID resolver (supports legacy numeric stop IDs)
# ------------------------------------------------------------
CITY_TO_PREFIX = {
    # human city -> GTFS/namespace prefix used in trip_segments/stops/routes
    "limassol": "EMEL",
    "larnaca": "LPT",
    "nicosia": "NPT",
    "paphos": "OSYPA",
    "famagusta": "OSEA",
    "national": "INTERCITY",
    # allow direct feed codes too (EMEL/LPT/NPT/OSYPA/OSEA/INTERCITY etc.)
}

def resolve_stop_id(stop_id: str, city: Optional[str], stops: dict) -> str:
    # already canonical
    if ":" in stop_id:
        return stop_id

    tail = stop_id.strip()
    if not tail:
        return stop_id

    # Exact match (common in demo data)
    if tail in stops:
        return tail

    # 1) If city is provided, try deterministic prefixes first
    prefixes = []
    if city:
        c = city.strip()
        if c:
            prefixes.append(c)
            prefixes.append(c.upper())
            prefixes.append(CITY_TO_PREFIX.get(c.lower(), ""))
    prefixes = [x for x in dict.fromkeys(prefixes) if x]  # unique, non-empty

    for pref in prefixes:
        cid = f"{pref}:{tail}"
        if cid in stops:
            return cid

    # 2) Fallback: find any canonical stop that ends with :<tail>
    matches = [k for k in stops.keys() if k.endswith(f":{tail}")]
    if len(matches) == 1:
        return matches[0]

    # 3) If multiple matches and city is present, filter by city-derived prefixes
    if matches and prefixes:
        narrowed = [k for k in matches if any(k.startswith(f"{pref}:") for pref in prefixes)]
        if len(narrowed) == 1:
            return narrowed[0]

    # no resolution possible
    raise ValueError(f"Unknown or ambiguous stop_id={stop_id} (matches={len(matches)})")

@app.get(settings.api_prefix + "/departures/{stop_id}", response_model=List[Departure])
def departures(
    stop_id: str,
    city: Optional[str] = Query(None, description="Optional city/operator hint for stop_id resolution"),
    window_minutes: int = Query(1440, ge=1, le=7 * 24 * 60, description="Look-ahead window in minutes"),
    max_results: int = Query(30, ge=1, le=200, description="Maximum number of departures to return"),
):
    """Return upcoming departures from the demo `trip_segments.json`.

    Notes
    - `trip_segments.json` stores times as HH:MM:SS with no service calendar.
      For determinism, we interpret them relative to *today in UTC* and roll over to
      the next day if the time has already passed.
    - This endpoint is intentionally simple; real deployments should read GTFS stop_times.txt
      for the selected service date.
    """
    routes = get_routes()
    stops = load_stops()

    try:
        stop_id = resolve_stop_id(stop_id, city, stops)
    except Exception as e:
        raise HTTPException(status_code=404, detail=str(e))

    now = datetime.utcnow()
    window_end = now + timedelta(minutes=int(window_minutes))

    out: list[tuple[datetime, Departure]] = []

    for seg in DEPARTURES_BY_STOP.get(stop_id, []):
        if seg.from_stop_id != stop_id:
            continue

        try:
            h, m, s = [int(x) for x in seg.departure_time.split(":")]
        except Exception:
            continue

        dep_dt = now.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(hours=h, minutes=m, seconds=s)

        # If today's departure time already passed, treat it as tomorrow.
        if dep_dt < now:
            dep_dt += timedelta(days=1)

        if not (now <= dep_dt <= window_end):
            continue

        r = routes.get(seg.route_id)
        if not r:
            continue

        out.append(
            (
                dep_dt,
                Departure(
                    route_id=r.id,
                    route_short_name=r.short_name,
                    route_name=r.long_name or r.short_name,
                    trip_id=seg.trip_id,
                    departure_time=seg.departure_time,
                    from_stop_id=seg.from_stop_id,
                    to_stop_id=seg.to_stop_id,
                    minutes=max(0, int((dep_dt - now).total_seconds() // 60)),
                ),
            )
        )

    out.sort(key=lambda x: x[0])
    return [d for _, d in out[: int(max_results)]]


@app.get(settings.api_prefix + "/vehicles", response_model=List[VehiclePosition])
def vehicles(
    route_labels: str | None = Query(
        default=None,
        description="Comma-separated public route numbers/labels to return. Use this to avoid loading the full live feed.",
    ),
    route_ids: str | None = Query(
        default=None,
        description="Comma-separated GTFS route_ids to return. Optional, usually route_labels is enough for the mobile UI.",
    ),
):
    """Return live vehicle positions, optionally filtered server-side by route.

    The mobile app should not request the whole GTFS-RT vehicle feed on every
    poll. Passing route_labels and/or route_ids lets the UI lazily load only
    the last viewed route plus favourite routes. If route_labels=__none__ is
    supplied, the endpoint intentionally returns an empty list instead of
    falling back to the whole network.
    """
    label_filter = {x.strip() for x in (route_labels or "").split(",") if x.strip()}
    id_filter = {x.strip() for x in (route_ids or "").split(",") if x.strip()}
    if "__none__" in label_filter or "__none__" in id_filter:
        return []

    # Delegated to realtime.py which handles mock/gtfsrt + caching. Filtering
    # happens after the cached feed is decoded, so repeated narrow polls stay
    # much cheaper for the browser and map renderer.
    items = get_vehicle_positions(
        url=settings.gtfs_rt_url,
        headers_json=getattr(settings, 'gtfs_rt_headers_json', None),
        poll_seconds=int(getattr(settings, 'gtfs_rt_poll_seconds', 30)),
        bbox=None,
    )

    if not label_filter and not id_filter:
        return items

    def matches(vehicle: VehiclePosition) -> bool:
        raw = vehicle.model_dump() if hasattr(vehicle, "model_dump") else dict(vehicle)
        public_candidates = {
            str(raw.get("route_short_name") or "").strip(),
            str(raw.get("route") or "").strip(),
            str(raw.get("route_label") or "").strip(),
        }
        id_candidates = {
            str(raw.get("route_id") or "").strip(),
            str(raw.get("routeId") or "").strip(),
        }
        if label_filter and public_candidates.intersection(label_filter):
            return True
        if id_filter and id_candidates.intersection(id_filter):
            return True
        # Some feeds expose only route_id but the UI's route label may equal it.
        if label_filter and id_candidates.intersection(label_filter):
            return True
        return False

    return [item for item in items if matches(item)]

POI_CACHE: dict[str, tuple[float, list[dict[str, object]]]] = {}
POI_CACHE_TTL_SECONDS = 120
OVERPASS_URL = os.environ.get("VELOCY45_OVERPASS_URL", "https://overpass-api.de/api/interpreter")

POI_LAYER_QUERIES: dict[str, list[tuple[str, str]]] = {
    "kiosks": [("node", '["shop"="kiosk"]'), ("way", '["shop"="kiosk"]')],
    "pharmacies": [("node", '["amenity"="pharmacy"]'), ("way", '["amenity"="pharmacy"]')],
    "supermarkets": [("node", '["shop"="supermarket"]'), ("way", '["shop"="supermarket"]')],
    "banks": [("node", '["amenity"="bank"]'), ("way", '["amenity"="bank"]')],
    "bicycles": [("node", '["amenity"="bicycle_rental"]'), ("way", '["amenity"="bicycle_rental"]'), ("node", '["shop"="bicycle"]'), ("way", '["shop"="bicycle"]')],
    "scooters": [("node", '["amenity"="scooter_rental"]'), ("way", '["amenity"="scooter_rental"]'), ("node", '["vehicle:rental"="scooter"]'), ("way", '["vehicle:rental"="scooter"]')],
    "police": [("node", '["amenity"="police"]'), ("way", '["amenity"="police"]')],
    "hospitals": [("node", '["amenity"="hospital"]'), ("way", '["amenity"="hospital"]')],
}


def _poi_category_from_tags(tags: dict[str, str]) -> str | None:
    if tags.get("shop") == "kiosk":
        return "kiosks"
    if tags.get("amenity") == "pharmacy":
        return "pharmacies"
    if tags.get("shop") == "supermarket":
        return "supermarkets"
    if tags.get("amenity") == "bank":
        return "banks"
    if tags.get("amenity") == "bicycle_rental" or tags.get("shop") == "bicycle":
        return "bicycles"
    if tags.get("amenity") == "scooter_rental" or tags.get("vehicle:rental") == "scooter":
        return "scooters"
    if tags.get("amenity") == "police":
        return "police"
    if tags.get("amenity") == "hospital":
        return "hospitals"
    return None


@app.get(settings.api_prefix + "/pois")
def map_pois(
    south: float = Query(..., ge=-90, le=90),
    west: float = Query(..., ge=-180, le=180),
    north: float = Query(..., ge=-90, le=90),
    east: float = Query(..., ge=-180, le=180),
    layers: str = Query("", description="Comma-separated POI layers: kiosks,pharmacies,supermarkets,banks,bicycles,scooters,police,hospitals"),
    limit: int = Query(160, ge=1, le=500),
):
    """Lazy-load map POIs for enabled legend layers inside the current map bounds.

    Nothing is loaded until the user enables one of these overlays. This keeps
    the initial live-map render focused on selected transit routes only.
    """
    try:
        return load_map_pois(south, west, north, east, layers=layers, limit=limit)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))



@app.post(settings.api_prefix + "/traffic-advisory")
async def traffic_advisory(request: Request):
    """Return a passenger-safe traffic advisory for a planned bus corridor.

    If GOOGLE_MAPS_API_KEY is configured, this endpoint calls Google Routes API
    with TRAFFIC_AWARE_OPTIMAL and compares traffic-aware duration against the
    static duration. Without a key it returns a neutral, explicit placeholder so
    the UI never pretends to know live road conditions.
    """
    try:
        body = await request.json()
    except Exception:
        body = {}

    origin = body.get("origin") or {}
    destination = body.get("destination") or {}
    route_label = body.get("route_label") or "selected route"
    try:
        o_lat = float(origin.get("lat"))
        o_lon = float(origin.get("lon"))
        d_lat = float(destination.get("lat"))
        d_lon = float(destination.get("lon"))
    except Exception:
        raise HTTPException(status_code=400, detail="origin and destination lat/lon are required")

    api_key = os.environ.get("GOOGLE_MAPS_API_KEY") or os.environ.get("GOOGLE_ROUTES_API_KEY")
    if not api_key:
        return {
            "severity": "neutral",
            "title": "Traffic check not connected",
            "message": "Google Maps traffic checking is ready but no GOOGLE_MAPS_API_KEY is configured. Bus timing still uses timetable/live bus data.",
            "source": "VeloCY placeholder",
            "delay_minutes": None,
        }

    payload = {
        "origin": {"location": {"latLng": {"latitude": o_lat, "longitude": o_lon}}},
        "destination": {"location": {"latLng": {"latitude": d_lat, "longitude": d_lon}}},
        "travelMode": "DRIVE",
        "routingPreference": "TRAFFIC_AWARE_OPTIMAL",
        "computeAlternativeRoutes": False,
        "languageCode": "en",
        "units": "METRIC",
    }
    waypoints = []
    for wp in body.get("waypoints") or []:
        try:
            waypoints.append({"location": {"latLng": {"latitude": float(wp.get("lat")), "longitude": float(wp.get("lon"))}}})
        except Exception:
            continue
    if waypoints:
        payload["intermediates"] = waypoints[:8]

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            response = await client.post(
                "https://routes.googleapis.com/directions/v2:computeRoutes",
                headers={
                    "Content-Type": "application/json",
                    "X-Goog-Api-Key": api_key,
                    "X-Goog-FieldMask": "routes.duration,routes.staticDuration,routes.travelAdvisory",
                },
                json=payload,
            )
            response.raise_for_status()
            data = response.json()
    except Exception as exc:
        logger.warning("Google Routes traffic advisory failed: %s", exc)
        return {
            "severity": "neutral",
            "title": "Traffic check unavailable",
            "message": "Could not reach the Google Maps traffic service right now. Do not assume delays are absent.",
            "source": "Google Maps Routes API",
            "delay_minutes": None,
        }

    route = (data.get("routes") or [{}])[0]

    def seconds_from_duration(value):
        if not value:
            return None
        try:
            return float(str(value).replace("s", ""))
        except Exception:
            return None

    duration = seconds_from_duration(route.get("duration"))
    static = seconds_from_duration(route.get("staticDuration"))
    delay_minutes = None
    severity = "low"
    if duration is not None and static is not None:
        delay_minutes = max(0, round((duration - static) / 60))
        if delay_minutes >= 20:
            severity = "high"
        elif delay_minutes >= 8:
            severity = "medium"
        else:
            severity = "low"

    if severity == "high":
        title = "Major traffic may delay this bus"
        message = f"Google Maps traffic suggests roughly {delay_minutes} min extra road delay near {route_label}. Leave extra time or check the next option."
    elif severity == "medium":
        title = "Traffic could affect timing"
        message = f"Current traffic may add about {delay_minutes} min along the route corridor. Keep a buffer."
    elif delay_minutes is not None:
        title = "No major traffic delay detected"
        message = f"Google Maps traffic currently shows about {delay_minutes} min extra road delay on the checked corridor."
    else:
        title = "Traffic checked"
        message = "Google Maps returned traffic information, but no delay estimate was available."

    return {
        "severity": severity,
        "title": title,
        "message": message,
        "source": "Google Maps Routes API",
        "delay_minutes": delay_minutes,
    }

# ---------------------------------------------------------------------------
# Favourites + Alerts
# ---------------------------------------------------------------------------
@app.get(settings.api_prefix + "/favourites/stops", response_model=List[FavouriteStop])
def list_favourite_stops():
    return db_list_favourite_stops()


@app.post(settings.api_prefix + "/favourites/stops", response_model=FavouriteStop)
def add_favourite_stop(item: FavouriteStop):
    return upsert_favourite_stop(item)


@app.delete(settings.api_prefix + "/favourites/stops/{stop_id}")
def delete_favourite_stop(stop_id: str):
    db_delete_favourite_stop(stop_id)
    return {"ok": True}


@app.get(settings.api_prefix + "/favourites/routes", response_model=List[FavouriteRoute])
def list_favourite_routes():
    return db_list_favourite_routes()


@app.post(settings.api_prefix + "/favourites/routes", response_model=FavouriteRoute)
def add_favourite_route(item: FavouriteRoute):
    return upsert_favourite_route(item)


@app.delete(settings.api_prefix + "/favourites/routes/{route_id}")
def delete_favourite_route(route_id: str):
    db_delete_favourite_route(route_id)
    return {"ok": True}


@app.post(settings.api_prefix + "/alerts", response_model=AlertConfig)
def add_alert(cfg: AlertConfig):
    return db_add_alert(cfg)


@app.get(settings.api_prefix + "/alerts", response_model=List[AlertConfig])
def list_alerts():
    return db_list_alerts()


@app.delete(settings.api_prefix + "/alerts/{idx}")
def delete_alert(idx: int):
    if not db_delete_alert(idx):
        raise HTTPException(status_code=404, detail="Alert not found")
    return {"ok": True}


# ---------------------------------------------------------------------------
# City GTFS endpoints (raw GTFS .txt to JSON)
# ---------------------------------------------------------------------------
@app.get("/api/cities")
def list_cities():
    return [{"id": k, "label": v["label"], "operator": v.get("operator", "")} for k, v in CITY_FEEDS.items()]


@app.get("/api/{city}/routes")
def gtfs_routes(city: str):
    folder = _get_city_folder(city)
    route_ids = _route_ids_with_trips(folder)
    return [row for row in _load_gtfs_csv(folder, "routes.txt") if (row.get("route_id") or "").strip() in route_ids]


@app.get("/api/{city}/stops")
def gtfs_stops(city: str):
    return _load_gtfs_csv(_get_city_folder(city), "stops.txt")


@app.get("/api/{city}/trips")
def gtfs_trips(city: str):
    return _load_gtfs_csv(_get_city_folder(city), "trips.txt")


@app.get(settings.api_prefix + "/nearest-stops", response_model=List[Stop])
def nearest_stops_get(
    lat: float = Query(..., description="Latitude"),
    lon: float = Query(..., description="Longitude"),
    limit: int = Query(5, ge=1, le=25),
    max_distance_m: float = Query(1500.0, ge=10.0, le=20000.0),
    stops=Depends(get_stops),
):
    """Compatibility endpoint for clients that call GET /api/nearest-stops?lat=..&lon=..
    Internally delegates to the same logic as the POST variant.
    """
    req = NearestStopsRequest(location={"lat": lat, "lon": lon}, limit=limit, max_distance_m=max_distance_m)
    return nearest_stops(req, stops=stops)


@app.get("/api/{city}/stop-times")
def gtfs_stop_times(city: str, trip_id: str | None = Query(default=None, description="Optional trip_id filter")):
    rows = _load_gtfs_csv(_get_city_folder(city), "stop_times.txt")
    if trip_id:
        rows = [r for r in rows if r.get("trip_id") == trip_id]
    return rows


@app.get("/api/feed-status")
def feed_status():
    rows = []
    for city_id, meta in CITY_FEEDS.items():
        folder = meta["folder"]
        assert isinstance(folder, Path)
        feed_info = folder / "feed_info.txt"
        latest_mtime = max((p.stat().st_mtime for p in folder.glob("*.txt")), default=0)
        rows.append({
            "id": city_id,
            "label": meta["label"],
            "operator": meta.get("operator", ""),
            "folder": str(folder),
            "exists": folder.exists(),
            "updated_at": datetime.utcfromtimestamp(latest_mtime).isoformat() if latest_mtime else None,
            "feed_info_present": feed_info.exists(),
        })
    return {"cities": rows}


@app.get("/api/{city}/route-stops")
def gtfs_route_stops(city: str, route_id: str = Query(..., description="GTFS route_id")):
    folder = _get_city_folder(city)
    routes_rows = _load_gtfs_csv(folder, "routes.txt")
    trips = _load_gtfs_csv(folder, "trips.txt")
    stop_times = _load_gtfs_csv(folder, "stop_times.txt")
    stops_rows = _load_gtfs_csv(folder, "stops.txt")
    shapes_rows = _load_gtfs_csv(folder, "shapes.txt")
    stop_lookup = {r.get("stop_id"): r for r in stops_rows}
    route_meta = next((r for r in routes_rows if r.get("route_id") == route_id), {})
    route_trips = [t for t in trips if t.get("route_id") == route_id]
    if not route_trips:
        raise HTTPException(status_code=404, detail=f"No trip found for route_id={route_id}")

    stop_times_by_trip: dict[str, list[dict[str, str]]] = {}
    route_trip_ids = {t.get("trip_id") for t in route_trips}
    for row in stop_times:
        tid = row.get("trip_id")
        if tid in route_trip_ids:
            stop_times_by_trip.setdefault(tid, []).append(row)

    for rows in stop_times_by_trip.values():
        rows.sort(key=lambda x: int(x.get("stop_sequence") or 0))

    shape_points_by_id: dict[str, list[dict[str, float | int]]] = {}
    for row in shapes_rows:
        shape_id = (row.get("shape_id") or "").strip()
        if not shape_id:
            continue
        shape_points_by_id.setdefault(shape_id, []).append(row)
    for shape_id, rows in shape_points_by_id.items():
        shape_points_by_id[shape_id] = _shape_points_from_rows(rows)

    def trip_sort_key(trip_row: dict[str, str]):
        rows = stop_times_by_trip.get(trip_row.get("trip_id"), [])
        first_dep = rows[0].get("departure_time") if rows else "99:99:99"
        return (first_dep, trip_row.get("trip_id") or "")

    sorted_trips = sorted(route_trips, key=trip_sort_key)
    representative_trip = max(sorted_trips, key=lambda t: len(stop_times_by_trip.get(t.get("trip_id"), [])))
    seq = stop_times_by_trip.get(representative_trip.get("trip_id"), [])
    shape_id = (representative_trip.get("shape_id") or "").strip()
    shape_points = shape_points_by_id.get(shape_id, [])

    out = []
    for row in seq:
        sid = row.get("stop_id")
        stop = stop_lookup.get(sid, {})
        out.append({
            "stop_id": sid,
            "stop_name": stop.get("stop_name"),
            "stop_lat": stop.get("stop_lat"),
            "stop_lon": stop.get("stop_lon"),
            "arrival_time": row.get("arrival_time"),
            "departure_time": row.get("departure_time"),
            "stop_sequence": row.get("stop_sequence"),
        })

    timetable = []
    for trip_row in sorted_trips:
        tid = trip_row.get("trip_id")
        rows = stop_times_by_trip.get(tid, [])
        if not rows:
            continue
        first = rows[0]
        last = rows[-1]
        first_stop = stop_lookup.get(first.get("stop_id"), {})
        last_stop = stop_lookup.get(last.get("stop_id"), {})
        timetable.append({
            "trip_id": tid,
            "service_id": trip_row.get("service_id"),
            "direction_id": trip_row.get("direction_id"),
            "trip_headsign": trip_row.get("trip_headsign"),
            "first_stop_id": first.get("stop_id"),
            "first_stop_name": first_stop.get("stop_name"),
            "last_stop_id": last.get("stop_id"),
            "last_stop_name": last_stop.get("stop_name"),
            "departure_time": first.get("departure_time"),
            "arrival_time": last.get("arrival_time"),
            "stop_count": len(rows),
        })

    return {
        "city": city,
        "route_id": route_id,
        "route": route_meta,
        "trip_id": representative_trip.get("trip_id"),
        "shape_id": shape_id or None,
        "stops": out,
        "shape_points": shape_points,
        "timetable": timetable,
        "trip_count": len(timetable),
    }


@app.get("/api/navigation/path")
def navigation_path(
    mode: str = Query("walk"),
    from_lat: float = Query(...),
    from_lon: float = Query(...),
    to_lat: float = Query(...),
    to_lon: float = Query(...),
):
    normalized_mode = (mode or "").strip().lower()
    if normalized_mode not in {"walk", "walking"}:
        raise HTTPException(status_code=400, detail="Only walking paths are supported right now.")
    return _fetch_walk_geometry(from_lat, from_lon, to_lat, to_lon)
