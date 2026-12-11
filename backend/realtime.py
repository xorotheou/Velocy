from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Optional, List, Dict, Tuple
import io
import json
import zipfile

import httpx

try:
    from google.transit import gtfs_realtime_pb2  # type: ignore
except Exception:  # pragma: no cover
    gtfs_realtime_pb2 = None  # type: ignore

from config import settings
from models import VehiclePosition


BBox = Tuple[float, float, float, float]  # min_lat, min_lon, max_lat, max_lon


def _in_bbox(v: VehiclePosition, bbox: Optional[BBox]) -> bool:
    if bbox is None:
        return True
    min_lat, min_lon, max_lat, max_lon = bbox
    return (min_lat <= v.lat <= max_lat) and (min_lon <= v.lon <= max_lon)


@dataclass
class _VehiclesCache:
    fetched_at: Optional[datetime] = None
    etag: Optional[str] = None
    last_modified: Optional[str] = None
    data: List[VehiclePosition] = None  # type: ignore


@dataclass
class _StaticGtfsCache:
    fetched_at: Optional[datetime] = None
    route_ids: Optional[set[str]] = None
    trip_to_route: Optional[Dict[str, str]] = None
    route_short_by_id: Optional[Dict[str, str]] = None
    trip_headsign_by_id: Optional[Dict[str, str]] = None


_VCACHE = _VehiclesCache(data=[])
_SCACHE = _StaticGtfsCache()


def _parse_gtfsrt_vehicle_positions(raw: bytes) -> List[VehiclePosition]:
    if gtfs_realtime_pb2 is None:
        raise RuntimeError("gtfs-realtime-bindings not installed; cannot parse GTFS-RT protobuf.")

    feed = gtfs_realtime_pb2.FeedMessage()
    feed.ParseFromString(raw)

    now = datetime.now(timezone.utc)
    out: List[VehiclePosition] = []

    for ent in feed.entity:
        if not ent.HasField("vehicle"):
            continue
        v = ent.vehicle
        if not v.HasField("position"):
            continue

        pos = v.position
        if not (pos.HasField("latitude") and pos.HasField("longitude")):
            continue

        lat = float(pos.latitude)
        lon = float(pos.longitude)

        vehicle_id = None
        if v.HasField("vehicle") and v.vehicle.HasField("id"):
            vehicle_id = v.vehicle.id
        elif ent.HasField("id"):
            vehicle_id = ent.id
        else:
            vehicle_id = "vehicle"

        route_id = None
        trip_id = None
        if v.HasField("trip"):
            if v.trip.HasField("route_id"):
                route_id = v.trip.route_id
            if v.trip.HasField("trip_id"):
                trip_id = v.trip.trip_id

        heading = float(pos.bearing) if pos.HasField("bearing") else None

        updated_at = now
        if v.HasField("timestamp") and v.timestamp:
            updated_at = datetime.fromtimestamp(int(v.timestamp), tz=timezone.utc)

        out.append(
            VehiclePosition(
                vehicle_id=str(vehicle_id),
                trip_id=str(trip_id) if trip_id else None,
                route_id=str(route_id) if route_id else None,
                route_short_name=None,
                route_label=str(route_id) if route_id else None,
                trip_headsign=None,
                lat=lat,
                lon=lon,
                heading=heading,
                updated_at=updated_at,
            )
        )

        # Attach trip_id as a private attribute if we need it for filtering;
        # Pydantic BaseModel allows extra attributes only if configured, so we keep it in a side map later.
    return out


def _local_static_zip_for_url(url: str):
    """Resolve known Motion Bus Card GTFS URLs to packaged local ZIPs.

    The app ships the Cyprus static feeds under backend/gtfs_static/zips.
    Using those first avoids slow startup and keeps smoke tests/offline installs
    deterministic. If no matching local ZIP exists, callers fall back to HTTP.
    """
    token_to_operator = {
        "GTFS%5C6_": "EMEL",
        "GTFS\\6_": "EMEL",
        "GTFS%5C2_": "OSYPA",
        "GTFS\\2_": "OSYPA",
        "GTFS%5C4_": "OSEA",
        "GTFS\\4_": "OSEA",
        "GTFS%5C5_": "INTERCITY",
        "GTFS\\5_": "INTERCITY",
        "GTFS%5C9_": "NPT",
        "GTFS\\9_": "NPT",
        "GTFS%5C10_": "LPT",
        "GTFS\\10_": "LPT",
        "GTFS%5C11_": "PAME",
        "GTFS\\11_": "PAME",
    }
    for token, operator in token_to_operator.items():
        if token in url:
            zips_dir = Path(__file__).parent / "gtfs_static" / "zips" / operator
            candidates = sorted(zips_dir.glob("*.zip"), key=lambda p: p.stat().st_mtime, reverse=True)
            return candidates[0] if candidates else None
    return None


def _download_static_gtfs(url: str) -> Tuple[set[str], Dict[str, str], Dict[str, str], Dict[str, str]]:
    """Load a static GTFS zip and build:
    - route_ids set
    - trip_id -> route_id mapping
    - route_id -> route_short_name mapping
    - trip_id -> trip_headsign mapping

    Prefer packaged local ZIPs; fall back to HTTP only when the URL is not
    represented locally.
    """
    local_zip = _local_static_zip_for_url(url)
    if local_zip is not None:
        zf = zipfile.ZipFile(local_zip)
    else:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            resp = client.get(url)
            resp.raise_for_status()
            zbytes = resp.content
        zf = zipfile.ZipFile(io.BytesIO(zbytes))

    # route_ids + route short names
    route_ids: set[str] = set()
    route_short_by_id: Dict[str, str] = {}
    if "routes.txt" in zf.namelist():
        with zf.open("routes.txt") as f:
            text = f.read().decode("utf-8-sig", errors="replace").splitlines()
        # CSV parsing (simple, safe): split by comma honoring quotes is more correct, but GTFS is usually simple.
        import csv
        rdr = csv.DictReader(text)
        for row in rdr:
            rid = (row.get("route_id") or "").strip()
            rsn = (row.get("route_short_name") or "").strip()
            if rid:
                route_ids.add(rid)
                if rsn:
                    route_short_by_id[rid] = rsn

    trip_to_route: Dict[str, str] = {}
    trip_headsign_by_id: Dict[str, str] = {}
    if "trips.txt" in zf.namelist():
        with zf.open("trips.txt") as f:
            text = f.read().decode("utf-8-sig", errors="replace").splitlines()
        import csv
        rdr = csv.DictReader(text)
        for row in rdr:
            tid = (row.get("trip_id") or "").strip()
            rid = (row.get("route_id") or "").strip()
            th = (row.get("trip_headsign") or "").strip()
            if tid and rid:
                trip_to_route[tid] = rid
            if tid and th:
                trip_headsign_by_id[tid] = th

    if not route_ids:
        raise RuntimeError("Static GTFS loaded but no routes.txt/route_id found.")
    return route_ids, trip_to_route, route_short_by_id, trip_headsign_by_id


def _get_static_mapping(urls: List[str]) -> Tuple[set[str], Dict[str, str], Dict[str, str], Dict[str, str]]:
    now = datetime.now(timezone.utc)
    refresh = timedelta(hours=max(1, int(settings.static_gtfs_refresh_hours)))
    if (
        _SCACHE.fetched_at
        and _SCACHE.route_ids
        and _SCACHE.trip_to_route
        and _SCACHE.route_short_by_id is not None
        and _SCACHE.trip_headsign_by_id is not None
        and (now - _SCACHE.fetched_at) < refresh
    ):
        return _SCACHE.route_ids, _SCACHE.trip_to_route, _SCACHE.route_short_by_id, _SCACHE.trip_headsign_by_id

    # Merge mappings across all provided GTFS feeds
    merged_route_ids: set[str] = set()
    merged_trip_to_route: Dict[str, str] = {}
    merged_route_short_by_id: Dict[str, str] = {}
    merged_trip_headsign_by_id: Dict[str, str] = {}

    last_err: Optional[Exception] = None
    for url in urls:
        try:
            rids, t2r, rsn, th = _download_static_gtfs(url)
            merged_route_ids |= rids
            merged_trip_to_route.update(t2r)
            # Prefer first-seen short_name; do not overwrite unless missing
            for rid, short in rsn.items():
                merged_route_short_by_id.setdefault(rid, short)
            # Prefer first-seen headsign
            for tid, hs in th.items():
                merged_trip_headsign_by_id.setdefault(tid, hs)
        except Exception as e:
            last_err = e
            continue

    if not merged_route_ids:
        # Nothing loaded
        if settings.static_gtfs_fail_closed:
            raise RuntimeError(f"Failed to load any static GTFS feeds. Last error: {last_err}")
        # fail-open: return empty mappings
        merged_route_ids = set()
        merged_trip_to_route = {}
        merged_route_short_by_id = {}
        merged_trip_headsign_by_id = {}

    _SCACHE.fetched_at = now
    _SCACHE.route_ids = merged_route_ids
    _SCACHE.trip_to_route = merged_trip_to_route
    _SCACHE.route_short_by_id = merged_route_short_by_id
    _SCACHE.trip_headsign_by_id = merged_trip_headsign_by_id
    return merged_route_ids, merged_trip_to_route, merged_route_short_by_id, merged_trip_headsign_by_id


def _filter_operator(vehicles: List[VehiclePosition], trip_id_by_vehicle: Dict[str, str]) -> List[VehiclePosition]:
    op = (settings.operator_filter or "").strip().upper()
    if op in ("", "ALL", "NONE"):
        return vehicles

    # Operator-specific filtering is optional; when requested, we filter by the operator's own GTFS feed.
    # Mapping from token -> GTFS zip URL (from motionbuscard open data)
    token_to_url = {
        "EMEL": "https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C6_google_transit.zip&rel=True",
        "OSYPA": "https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C2_google_transit.zip&rel=True",
        "OSEA": "https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C4_google_transit.zip&rel=True",
        "INTERCITY": "https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C5_google_transit.zip&rel=True",
        "NPT": "https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C9_google_transit.zip&rel=True",
        "LPT": "https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C10_google_transit.zip&rel=True",
        "PAME": "https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C11_google_transit.zip&rel=True",
    }

    if op in token_to_url:
        try:
            route_ids, trip_to_route, _, _ = _get_static_mapping([token_to_url[op]])
        except Exception:
            if settings.static_gtfs_fail_closed:
                return []
            return vehicles

        out: List[VehiclePosition] = []
        for v in vehicles:
            rid = v.route_id
            if rid and rid in route_ids:
                out.append(v)
                continue
            # fallback: map via trip_id if present
            tid = trip_id_by_vehicle.get(v.vehicle_id)
            if tid and tid in trip_to_route and trip_to_route[tid] in route_ids:
                # enrich route_id if missing
                if not v.route_id:
                    v.route_id = trip_to_route[tid]
                out.append(v)
        return out

    # Unknown operator token -> no filtering
    return vehicles


def get_vehicle_positions(url: str, headers_json: Optional[str], poll_seconds: int, bbox: Optional[BBox] = None) -> List[VehiclePosition]:
    """Fetch GTFS-RT VehiclePositions and return a list of vehicles.
    - Cached for poll_seconds
    - Uses ETag/Last-Modified when present
    - Applies operator filter (EMEL-only by default) and bbox filtering
    """
    now = datetime.now(timezone.utc)
    if _VCACHE.fetched_at and (now - _VCACHE.fetched_at).total_seconds() < max(1, poll_seconds):
        cached = _VCACHE.data or []
        return [v for v in cached if _in_bbox(v, bbox)]

    headers: Dict[str, str] = {}
    if headers_json:
        try:
            headers.update(json.loads(headers_json))
        except Exception:
            pass

    if _VCACHE.etag:
        headers["If-None-Match"] = _VCACHE.etag
    if _VCACHE.last_modified:
        headers["If-Modified-Since"] = _VCACHE.last_modified

    trip_id_by_vehicle: Dict[str, str] = {}

    # Load static mapping (ALL operators) to resolve route numbers/short names.
    route_ids_all: set[str] = set()
    trip_to_route_all: Dict[str, str] = {}
    route_short_by_id_all: Dict[str, str] = {}
    trip_headsign_by_id_all: Dict[str, str] = {}
    try:
        urls = json.loads(settings.gtfs_static_urls_json) if settings.gtfs_static_urls_json else []
        if isinstance(urls, list) and urls:
            route_ids_all, trip_to_route_all, route_short_by_id_all, trip_headsign_by_id_all = _get_static_mapping([str(u) for u in urls])
    except Exception:
        # fail-open unless configured otherwise
        if settings.static_gtfs_fail_closed:
            return []

    try:
        with httpx.Client(timeout=5.0, follow_redirects=True) as client:
            resp = client.get(url, headers=headers)
    except httpx.HTTPError:
        # Live feeds are operational dependencies and can be offline, blocked,
        # or temporarily unreachable. The UI should show an empty/stale feed,
        # not receive a backend 500. Reuse cached vehicles when available;
        # otherwise return an empty list.
        _VCACHE.fetched_at = now
        cached = _VCACHE.data or []
        return [v for v in cached if _in_bbox(v, bbox)]

    if resp.status_code == 304 and _VCACHE.data is not None:
        cached = _VCACHE.data or []
        return [v for v in cached if _in_bbox(v, bbox)]

    try:
        resp.raise_for_status()
    except httpx.HTTPStatusError:
        _VCACHE.fetched_at = now
        cached = _VCACHE.data or []
        return [v for v in cached if _in_bbox(v, bbox)]

    etag = resp.headers.get("ETag")
    last_modified = resp.headers.get("Last-Modified")

    # Parse vehicles
    if gtfs_realtime_pb2 is None:
        raise RuntimeError("gtfs-realtime-bindings not installed; cannot parse GTFS-RT protobuf.")

    feed = gtfs_realtime_pb2.FeedMessage()
    feed.ParseFromString(resp.content)

    parsed: List[VehiclePosition] = []
    for ent in feed.entity:
        if not ent.HasField("vehicle"):
            continue
        vp = ent.vehicle
        if not vp.HasField("position"):
            continue
        pos = vp.position
        if not (pos.HasField("latitude") and pos.HasField("longitude")):
            continue

        vehicle_id = None
        if vp.HasField("vehicle") and vp.vehicle.HasField("id"):
            vehicle_id = vp.vehicle.id
        elif ent.HasField("id"):
            vehicle_id = ent.id
        else:
            vehicle_id = "vehicle"

        route_id = vp.trip.route_id if vp.HasField("trip") and vp.trip.HasField("route_id") else None
        trip_id = vp.trip.trip_id if vp.HasField("trip") and vp.trip.HasField("trip_id") else None
        if trip_id:
            trip_id_by_vehicle[str(vehicle_id)] = str(trip_id)

        # Enrich route_id via trip_id mapping if missing
        resolved_route_id = str(route_id) if route_id else None
        if not resolved_route_id and trip_id and trip_to_route_all:
            resolved_route_id = trip_to_route_all.get(str(trip_id))

        # Resolve a label for UI: route_short_name preferred
        route_short = route_short_by_id_all.get(resolved_route_id) if resolved_route_id else None
        route_label = route_short or resolved_route_id

        # Trip headsign (direction) if available from static GTFS
        trip_headsign = trip_headsign_by_id_all.get(str(trip_id)) if trip_id else None

        heading = float(pos.bearing) if pos.HasField("bearing") else None
        updated_at = datetime.now(timezone.utc)
        if vp.HasField("timestamp") and vp.timestamp:
            updated_at = datetime.fromtimestamp(int(vp.timestamp), tz=timezone.utc)

        parsed.append(
            VehiclePosition(
                vehicle_id=str(vehicle_id),
                trip_id=str(trip_id) if trip_id else None,
                route_id=resolved_route_id,
                route_short_name=route_short,
                route_label=route_label,
                trip_headsign=trip_headsign,
                lat=float(pos.latitude),
                lon=float(pos.longitude),
                heading=heading,
                updated_at=updated_at,
            )
        )

    # Filter + cache
    filtered = _filter_operator(parsed, trip_id_by_vehicle)
    _VCACHE.data = filtered
    _VCACHE.fetched_at = now
    _VCACHE.etag = etag
    _VCACHE.last_modified = last_modified

    return [v for v in filtered if _in_bbox(v, bbox)]
