import sys
from pathlib import Path
from datetime import datetime, timedelta

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from models import PlanRequest, Route, Stop  # noqa: E402
import routing_agent  # noqa: E402


def test_route_shape_geometry_exists():
    feed_dir = Path(__file__).resolve().parents[1] / "backend" / "gtfs_static" / "feeds" / "national" / "latest"
    import csv

    with (feed_dir / "trips.txt").open(newline="", encoding="utf-8-sig") as f:
        trips = list(csv.DictReader(f))
    with (feed_dir / "shapes.txt").open(newline="", encoding="utf-8-sig") as f:
        shapes = list(csv.DictReader(f))

    target_trip = next((trip for trip in trips if trip.get("route_id") == "50000011" and trip.get("shape_id")), None)
    assert target_trip is not None
    shape_points = [
        row for row in shapes
        if row.get("shape_id") == target_trip["shape_id"]
    ]
    shape_points.sort(key=lambda row: int(float(row.get("shape_pt_sequence") or 0)))
    assert len(shape_points) > 10
    assert shape_points[0]["shape_pt_lat"] != shape_points[-1]["shape_pt_lat"] or shape_points[0]["shape_pt_lon"] != shape_points[-1]["shape_pt_lon"]


def test_plan_journey_prefers_intercity_and_dedupes_alternatives(monkeypatch):
    fake_routes = {
        "10030011": Route(id="10030011", short_name="3", long_name="Agios Athanasios - Mesa Geitonia - Leontiou EMEL Station"),
        "50000011": Route(id="50000011", short_name="26", long_name="Nicosia - Pafos"),
    }
    fake_stops = {
        "A": Stop(id="A", name="Origin", lat=34.7, lon=33.0),
        "B": Stop(id="B", name="Transfer", lat=34.8, lon=33.1),
        "C": Stop(id="C", name="Destination", lat=35.0, lon=33.2),
    }

    monkeypatch.setattr(routing_agent, "routes", fake_routes)
    monkeypatch.setattr(routing_agent, "stops", fake_stops)
    monkeypatch.setattr(routing_agent, "_ensure_loaded", lambda: None)

    local_leg = routing_agent.SearchLeg(
        route_id="10030011",
        trip_id="local-trip",
        from_stop_id="A",
        to_stop_id="B",
        departure_minutes=600,
        arrival_minutes=620,
    )
    intercity_leg = routing_agent.SearchLeg(
        route_id="50000011",
        trip_id="intercity-trip",
        from_stop_id="A",
        to_stop_id="C",
        departure_minutes=600,
        arrival_minutes=630,
    )
    local_candidate = routing_agent.ItineraryCandidate(
        legs=[local_leg],
        total_travel_minutes=20,
        transfer_count=0,
        walking_minutes=0,
        departure_minutes=600,
        arrival_minutes=620,
    )
    duplicate_local_candidate = routing_agent.ItineraryCandidate(
        legs=[local_leg],
        total_travel_minutes=20,
        transfer_count=0,
        walking_minutes=0,
        departure_minutes=600,
        arrival_minutes=620,
    )
    intercity_candidate = routing_agent.ItineraryCandidate(
        legs=[intercity_leg],
        total_travel_minutes=30,
        transfer_count=0,
        walking_minutes=0,
        departure_minutes=600,
        arrival_minutes=630,
    )

    monkeypatch.setattr(
        routing_agent,
        "_search_itineraries",
        lambda req, arrival_by: [local_candidate, duplicate_local_candidate, intercity_candidate],
    )

    req = PlanRequest(
        from_stop_id="A",
        to_stop_id="C",
        arrival_by=(datetime.now() + timedelta(hours=6)).replace(microsecond=0).isoformat(timespec="minutes"),
        include_walking=True,
        search_mode="next_bus",
    )
    result = routing_agent.plan_journey(req)

    assert result.alternatives
    assert result.alternatives[0].legs[0].route_id == "50000011"
    keys = [
        tuple((leg.trip_id, leg.from_stop.id, leg.to_stop.id) for leg in itinerary.legs)
        for itinerary in result.alternatives
    ]
    assert len(keys) == len(set(keys))
    assert len(result.alternatives) == 2
