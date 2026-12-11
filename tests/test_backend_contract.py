import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from data_loader import load_calendar, load_routes, load_stops  # noqa: E402
import poi_service  # noqa: E402
from realtime import _get_static_mapping  # noqa: E402


def test_health_and_catalogue():
    assert len(load_routes()) > 10
    assert len(load_stops()) > 10
    assert len(load_calendar()) > 0


def test_static_gtfs_mapping_resolves_route_short_names():
    from config import settings

    urls = json.loads(settings.gtfs_static_urls_json)
    route_ids, trip_to_route, route_short_by_id, trip_headsign_by_id = _get_static_mapping([str(u) for u in urls])

    assert route_ids
    assert trip_to_route
    assert route_short_by_id.get("50050012") == "36"
    assert route_short_by_id.get("50020011") == "43"
    assert route_short_by_id.get("50060012") == "25"


def test_pois_endpoint_falls_back_when_overpass_is_unavailable(monkeypatch):
    class BrokenClient:
        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def post(self, *args, **kwargs):
            raise RuntimeError("overpass offline")

    monkeypatch.setattr(poi_service.httpx, "Client", lambda *args, **kwargs: BrokenClient())
    monkeypatch.setattr(poi_service, "POI_CACHE", {})

    payload = poi_service.load_pois(34.70, 33.10, 34.71, 33.11, layers="kiosks")
    assert payload["pois"] == []
    assert payload["source"] == "overpass"
    assert payload["source_error"] == "POI source unavailable"


def test_pois_endpoint_returns_stale_cached_results(monkeypatch):
    class BrokenClient:
        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def post(self, *args, **kwargs):
            raise RuntimeError("overpass offline")

    cached_pois = [{"id": "node:1", "category": "kiosks", "name": "Kiosk", "lat": 34.7, "lon": 33.1, "tags": {}}]

    monkeypatch.setattr(poi_service.httpx, "Client", lambda *args, **kwargs: BrokenClient())
    monkeypatch.setattr(poi_service, "POI_CACHE", {"34.7,33.1,34.71,33.11:kiosks:160": (0.0, cached_pois)})

    payload = poi_service.load_pois(34.70, 33.10, 34.71, 33.11, layers="kiosks")
    assert payload["pois"] == cached_pois
    assert payload["cached"] is True
    assert payload["stale"] is True
