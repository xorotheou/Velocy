from __future__ import annotations
from dataclasses import dataclass
from math import radians, sin, cos, sqrt, atan2
from datetime import datetime, timedelta, time
from bisect import bisect_left, bisect_right
from typing import List, Dict, Optional, Tuple

from models import (
    PlanRequest,
    PlanResult,
    PlannedLeg,
    PlannedItinerary,
    TripSegment,
    Stop,
)
from data_loader import load_trip_segments, load_stops, load_routes, load_calendar

trip_segments: List[TripSegment] | None = None
stops: Dict[str, Stop] | None = None
routes = None
calendar = None
trip_patterns: Dict[str, "TripPattern"] | None = None
departures_by_stop: Dict[str, List[Tuple[int, str, int]]] | None = None
arrivals_by_stop: Dict[str, List[Tuple[int, str, int]]] | None = None
footpaths_by_stop: Dict[str, List["Footpath"]] | None = None

MIN_TRANSFER_MINUTES = 2
SEARCH_WINDOW_MINUTES = 6 * 60
MAX_LEGS = 3
MAX_DEPARTURES_PER_STATE = 24
MAX_ALIGHT_STOPS_PER_BOARD = 18
MAX_SEARCH_EXPANSIONS = 4500
MAX_FOOTPATH_DISTANCE_M = 500
MAX_FOOTPATH_NEIGHBORS = 8
WALKING_SPEED_M_PER_MINUTE = 80
MAX_WALKING_HOPS = 2

INTERCITY_ROUTE_TERMS = (
    ("nicosia", "lefkosia"),
    ("larnaca", "larnaka"),
    ("paphos", "pafos"),
    ("limassol", "lemesos", "lemesos"),
    ("famagusta", "ammochostos"),
    ("paralimni",),
    ("ayia napa", "agia napa"),
)


@dataclass
class TripPattern:
    trip_id: str
    route_id: str
    stop_ids: List[str]
    departure_minutes: List[Optional[int]]
    arrival_minutes: List[Optional[int]]




@dataclass
class Footpath:
    to_stop_id: str
    distance_m: int
    walking_minutes: int

@dataclass
class SearchLeg:
    route_id: str
    trip_id: str
    from_stop_id: str
    to_stop_id: str
    departure_minutes: int
    arrival_minutes: int
    notes: Optional[str] = None


@dataclass
class ItineraryCandidate:
    legs: List[SearchLeg]
    total_travel_minutes: int
    transfer_count: int
    walking_minutes: int
    walking_distance_m: int
    departure_minutes: int
    arrival_minutes: int


def _ensure_loaded():
    global trip_segments, stops, routes, calendar, trip_patterns, departures_by_stop, arrivals_by_stop, footpaths_by_stop
    if trip_segments is None:
        trip_segments = load_trip_segments()
    if stops is None:
        stops = load_stops()
    if not globals().get("routes"):
        globals()["routes"] = load_routes()
    if not globals().get("calendar"):
        globals()["calendar"] = load_calendar()
    if trip_patterns is None or departures_by_stop is None or arrivals_by_stop is None or footpaths_by_stop is None:
        _build_indexes()


def _parse_hms(hms: str) -> time:
    h, m, s = [int(x) for x in hms.split(":")]
    h = h % 24
    return time(hour=h, minute=m, second=s)


def _hms_to_minutes(hms: str) -> int:
    h, m, s = [int(x) for x in hms.split(":")]
    total = h * 60 + m
    if s >= 30:
        total += 1
    return total


def _combine(date: datetime, t: time) -> datetime:
    return datetime.combine(date.date(), t)


def _minutes_to_datetime(anchor: datetime, minutes: int) -> datetime:
    return datetime.combine(anchor.date(), time(0, 0, 0)) + timedelta(minutes=minutes)


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return 2 * r * atan2(sqrt(a), sqrt(1 - a))


def _estimate_walk_minutes(distance_m: float) -> int:
    return max(1, int(round(distance_m / WALKING_SPEED_M_PER_MINUTE)))


def _requested_walk_limit(req: PlanRequest) -> int:
    try:
        requested = int(getattr(req, "max_walk_distance_m", MAX_FOOTPATH_DISTANCE_M) or MAX_FOOTPATH_DISTANCE_M)
    except (TypeError, ValueError):
        requested = MAX_FOOTPATH_DISTANCE_M
    return max(0, min(requested, MAX_FOOTPATH_DISTANCE_M))


def _route_text(route_id: str) -> str:
    if not routes or route_id not in routes:
        return route_id
    route = routes[route_id]
    parts = [
        getattr(route, "id", ""),
        getattr(route, "short_name", ""),
        getattr(route, "long_name", ""),
        getattr(route, "description", ""),
    ]
    return " ".join(str(part or "") for part in parts).strip().lower()


def _route_is_intercity(route_id: str) -> bool:
    text = _route_text(route_id)
    if not text:
        return False
    if "intercity" in text or "national" in text:
        return True
    matched_terms = 0
    for family in INTERCITY_ROUTE_TERMS:
        if any(term in text for term in family):
            matched_terms += 1
    return matched_terms >= 2


def _candidate_intercity_score(candidate: ItineraryCandidate) -> int:
    return sum(1 for leg in candidate.legs if _route_is_intercity(leg.route_id))


def _candidate_priority(candidate: ItineraryCandidate, search_mode: str) -> tuple:
    intercity_score = _candidate_intercity_score(candidate)
    if search_mode == "arrive_by":
        return (
            candidate.total_travel_minutes,
            candidate.transfer_count,
            candidate.walking_minutes,
            -intercity_score,
            -candidate.departure_minutes,
        )
    return (
        0 if intercity_score else 1,
        candidate.departure_minutes,
        candidate.total_travel_minutes,
        candidate.transfer_count,
        candidate.walking_minutes,
    )


def _build_indexes():
    global trip_patterns, departures_by_stop, arrivals_by_stop, footpaths_by_stop
    assert trip_segments is not None
    assert stops is not None

    grouped: Dict[str, List[TripSegment]] = {}
    for seg in trip_segments:
        grouped.setdefault(seg.trip_id, []).append(seg)

    built_patterns: Dict[str, TripPattern] = {}
    dep_index: Dict[str, List[Tuple[int, str, int]]] = {}
    arr_index: Dict[str, List[Tuple[int, str, int]]] = {}

    for trip_id, seq in grouped.items():
        if not seq:
            continue

        stop_ids = [seq[0].from_stop_id]
        departure_minutes = [_hms_to_minutes(seq[0].departure_time)]
        arrival_minutes: List[Optional[int]] = [None]
        route_id = seq[0].route_id

        for seg in seq:
            stop_ids.append(seg.to_stop_id)
            departure_minutes.append(_hms_to_minutes(seg.departure_time))
            arrival_minutes.append(_hms_to_minutes(seg.arrival_time))

        # no departure from terminal stop
        if departure_minutes:
            departure_minutes[-1] = None

        pattern = TripPattern(
            trip_id=trip_id,
            route_id=route_id,
            stop_ids=stop_ids,
            departure_minutes=departure_minutes,
            arrival_minutes=arrival_minutes,
        )
        built_patterns[trip_id] = pattern

        for pos, stop_id in enumerate(stop_ids[:-1]):
            dep = departure_minutes[pos]
            if dep is None:
                continue
            dep_index.setdefault(stop_id, []).append((dep, trip_id, pos))

        for pos, stop_id in enumerate(stop_ids[1:], start=1):
            arr = arrival_minutes[pos]
            if arr is None:
                continue
            arr_index.setdefault(stop_id, []).append((arr, trip_id, pos))

    for stop_id, items in dep_index.items():
        items.sort(key=lambda x: x[0])
    for stop_id, items in arr_index.items():
        items.sort(key=lambda x: x[0])

    trip_patterns = built_patterns
    departures_by_stop = dep_index
    arrivals_by_stop = arr_index

    # Build a real footpath graph between nearby stops using spatial bucketing.
    bucket_size_deg = MAX_FOOTPATH_DISTANCE_M / 111_320.0
    buckets: Dict[tuple[int, int], List[Stop]] = {}
    for stop in stops.values():
        key = (int(stop.lat / bucket_size_deg), int(stop.lon / bucket_size_deg))
        buckets.setdefault(key, []).append(stop)

    built_footpaths: Dict[str, List[Footpath]] = {}
    for stop in stops.values():
        key = (int(stop.lat / bucket_size_deg), int(stop.lon / bucket_size_deg))
        candidates: List[Footpath] = []
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for other in buckets.get((key[0] + dx, key[1] + dy), []):
                    if other.id == stop.id:
                        continue
                    distance_m = _haversine_m(stop.lat, stop.lon, other.lat, other.lon)
                    if 0 < distance_m <= MAX_FOOTPATH_DISTANCE_M:
                        candidates.append(Footpath(
                            to_stop_id=other.id,
                            distance_m=int(round(distance_m)),
                            walking_minutes=_estimate_walk_minutes(distance_m),
                        ))
        candidates.sort(key=lambda fp: (fp.walking_minutes, fp.distance_m, fp.to_stop_id))
        deduped: List[Footpath] = []
        seen_neighbors = set()
        for fp in candidates:
            if fp.to_stop_id in seen_neighbors:
                continue
            seen_neighbors.add(fp.to_stop_id)
            deduped.append(fp)
            if len(deduped) >= MAX_FOOTPATH_NEIGHBORS:
                break
        built_footpaths[stop.id] = deduped

    footpaths_by_stop = built_footpaths


def _candidate_to_result(anchor: datetime, candidate: ItineraryCandidate, kind: str, title: str, summary: Optional[str]) -> PlannedItinerary:
    assert stops is not None
    assert routes is not None
    legs: List[PlannedLeg] = []
    for leg in candidate.legs:
        route = routes[leg.route_id]
        legs.append(
            PlannedLeg(
                route_id=route.id,
                route_name=route.long_name or route.short_name,
                trip_id=leg.trip_id,
                from_stop=stops[leg.from_stop_id],
                to_stop=stops[leg.to_stop_id],
                departure_time=_minutes_to_datetime(anchor, leg.departure_minutes),
                arrival_time=_minutes_to_datetime(anchor, leg.arrival_minutes),
                notes=leg.notes,
            )
        )
    return PlannedItinerary(
        kind=kind,
        title=title,
        summary=summary,
        legs=legs,
        total_travel_minutes=candidate.total_travel_minutes,
        transfer_count=candidate.transfer_count,
        walking_minutes=candidate.walking_minutes,
        walking_distance_m=candidate.walking_distance_m,
    )


def _dedupe_candidates(candidates: List[ItineraryCandidate]) -> List[ItineraryCandidate]:
    seen = set()
    unique: List[ItineraryCandidate] = []
    for c in candidates:
        key = tuple((leg.trip_id, leg.from_stop_id, leg.to_stop_id, leg.departure_minutes, leg.arrival_minutes) for leg in c.legs)
        if key in seen:
            continue
        seen.add(key)
        unique.append(c)
    return unique


def _search_itineraries(req: PlanRequest, arrival_by: datetime) -> List[ItineraryCandidate]:
    assert departures_by_stop is not None
    assert trip_patterns is not None
    assert footpaths_by_stop is not None
    assert stops is not None

    deadline = arrival_by.hour * 60 + arrival_by.minute
    origin = req.from_stop_id
    destination = req.to_stop_id
    departures = departures_by_stop.get(origin, [])
    if not departures and not footpaths_by_stop.get(origin):
        return []

    start_minutes = max(0, deadline - SEARCH_WINDOW_MINUTES)
    walk_limit_m = _requested_walk_limit(req)

    candidates: List[ItineraryCandidate] = []
    expansions = 0

    def add_candidate(path: List[SearchLeg], walking_minutes: int, walking_distance_m: int):
        if not path:
            return
        total = max(0, path[-1].arrival_minutes - path[0].departure_minutes)
        transfers = max(0, len(path) - 1)
        candidates.append(
            ItineraryCandidate(
                legs=list(path),
                total_travel_minutes=total,
                transfer_count=transfers,
                walking_minutes=walking_minutes,
                walking_distance_m=walking_distance_m,
                departure_minutes=path[0].departure_minutes,
                arrival_minutes=path[-1].arrival_minutes,
            )
        )

    def walk_note(from_stop_id: str, to_stop_id: str, walking_minutes: int, distance_m: int) -> str:
        from_name = stops[from_stop_id].name
        to_name = stops[to_stop_id].name
        return f"Walk about {walking_minutes} min ({distance_m} m) from {from_name} to {to_name}."

    def dfs(current_stop: str, earliest_departure: int, remaining_bus_legs: int, path: List[SearchLeg], visited: set[str], walking_minutes: int, walking_distance_m: int, walking_hops: int, pending_note: Optional[str] = None):
        nonlocal expansions
        if remaining_bus_legs <= 0 or expansions >= MAX_SEARCH_EXPANSIONS:
            return

        stop_departures = departures_by_stop.get(current_stop, [])
        if stop_departures:
            dep_times = [item[0] for item in stop_departures]
            idx = bisect_left(dep_times, earliest_departure)

            for dep_minutes, trip_id, pos in stop_departures[idx: idx + MAX_DEPARTURES_PER_STATE]:
                if dep_minutes > deadline:
                    break
                pattern = trip_patterns.get(trip_id)
                if not pattern:
                    continue
                expansions += 1
                if expansions >= MAX_SEARCH_EXPANSIONS:
                    return

                candidate_positions = list(range(pos + 1, len(pattern.stop_ids)))
                destination_positions = [j for j in candidate_positions if pattern.stop_ids[j] == destination]
                ordered_positions: List[int] = []
                seen_positions = set()
                for j in destination_positions + candidate_positions:
                    if j in seen_positions:
                        continue
                    seen_positions.add(j)
                    ordered_positions.append(j)
                ordered_positions = ordered_positions[:MAX_ALIGHT_STOPS_PER_BOARD]

                for j in ordered_positions:
                    arr_minutes = pattern.arrival_minutes[j]
                    if arr_minutes is None or arr_minutes > deadline or arr_minutes <= dep_minutes:
                        continue
                    next_stop = pattern.stop_ids[j]
                    leg = SearchLeg(
                        route_id=pattern.route_id,
                        trip_id=trip_id,
                        from_stop_id=current_stop,
                        to_stop_id=next_stop,
                        departure_minutes=dep_minutes,
                        arrival_minutes=arr_minutes,
                        notes=pending_note,
                    )
                    new_path = path + [leg]
                    if next_stop == destination:
                        add_candidate(new_path, walking_minutes, 0)
                        continue
                    if next_stop in visited:
                        continue
                    if remaining_bus_legs - 1 <= 0:
                        continue
                    dfs(
                        next_stop,
                        arr_minutes + MIN_TRANSFER_MINUTES,
                        remaining_bus_legs - 1,
                        new_path,
                        visited | {next_stop},
                        walking_minutes,
                        walking_distance_m,
                        walking_hops,
                        None,
                    )

        if not req.include_walking or walking_hops >= MAX_WALKING_HOPS or expansions >= MAX_SEARCH_EXPANSIONS:
            return

        for footpath in footpaths_by_stop.get(current_stop, []):
            if footpath.distance_m > walk_limit_m:
                continue
            next_stop = footpath.to_stop_id
            if next_stop in visited:
                continue
            walked_departure = earliest_departure + footpath.walking_minutes
            if walked_departure > deadline:
                continue
            dfs(
                next_stop,
                walked_departure,
                remaining_bus_legs,
                path,
                visited | {next_stop},
                walking_minutes + footpath.walking_minutes,
                walking_distance_m + footpath.distance_m,
                walking_hops + 1,
                walk_note(current_stop, next_stop, footpath.walking_minutes, footpath.distance_m),
            )

    dfs(origin, start_minutes, MAX_LEGS, [], {origin}, 0, 0, 0, None)
    return _dedupe_candidates(candidates)


def _search_itineraries_arrive_by(req: PlanRequest, arrival_by: datetime) -> List[ItineraryCandidate]:
    assert arrivals_by_stop is not None
    assert trip_patterns is not None
    assert footpaths_by_stop is not None
    assert stops is not None

    deadline = arrival_by.hour * 60 + arrival_by.minute
    origin = req.from_stop_id
    destination = req.to_stop_id
    arrivals = arrivals_by_stop.get(destination, [])
    if not arrivals and not footpaths_by_stop.get(destination):
        return []

    walk_limit_m = _requested_walk_limit(req)
    candidates: List[ItineraryCandidate] = []
    expansions = 0

    def add_candidate(reversed_path: List[SearchLeg], walking_minutes: int, walking_distance_m: int):
        if not reversed_path:
            return
        path = list(reversed(reversed_path))
        total = max(0, path[-1].arrival_minutes - path[0].departure_minutes)
        transfers = max(0, len(path) - 1)
        candidates.append(
            ItineraryCandidate(
                legs=path,
                total_travel_minutes=total,
                transfer_count=transfers,
                walking_minutes=walking_minutes,
                walking_distance_m=walking_distance_m,
                departure_minutes=path[0].departure_minutes,
                arrival_minutes=path[-1].arrival_minutes,
            )
        )

    def walk_note(from_stop_id: str, to_stop_id: str, walking_minutes: int, distance_m: int) -> str:
        from_name = stops[from_stop_id].name
        to_name = stops[to_stop_id].name
        return f"Walk about {walking_minutes} min ({distance_m} m) from {from_name} to {to_name}."

    def dfs(current_stop: str, latest_arrival: int, remaining_bus_legs: int, reversed_path: List[SearchLeg], visited: set[str], walking_minutes: int, walking_distance_m: int, walking_hops: int, pending_note: Optional[str] = None):
        nonlocal expansions
        if remaining_bus_legs <= 0 or expansions >= MAX_SEARCH_EXPANSIONS:
            return

        stop_arrivals = arrivals_by_stop.get(current_stop, [])
        if stop_arrivals:
            arr_times = [item[0] for item in stop_arrivals]
            idx = bisect_right(arr_times, latest_arrival)

            for arr_minutes, trip_id, pos in reversed(stop_arrivals[:idx][-MAX_DEPARTURES_PER_STATE:]):
                pattern = trip_patterns.get(trip_id)
                if not pattern:
                    continue
                expansions += 1
                if expansions >= MAX_SEARCH_EXPANSIONS:
                    return

                candidate_positions = list(range(0, pos))
                if not candidate_positions:
                    continue

                ordered_positions: List[int] = []
                seen_positions = set()
                for j in candidate_positions:
                    if j in seen_positions:
                        continue
                    seen_positions.add(j)
                    ordered_positions.append(j)
                ordered_positions = ordered_positions[:MAX_ALIGHT_STOPS_PER_BOARD]

                for j in ordered_positions:
                    dep_minutes = pattern.departure_minutes[j]
                    if dep_minutes is None or dep_minutes >= arr_minutes:
                        continue
                    board_stop = pattern.stop_ids[j]
                    leg = SearchLeg(
                        route_id=pattern.route_id,
                        trip_id=trip_id,
                        from_stop_id=board_stop,
                        to_stop_id=current_stop,
                        departure_minutes=dep_minutes,
                        arrival_minutes=arr_minutes,
                        notes=pending_note,
                    )
                    next_path = reversed_path + [leg]
                    if board_stop == origin:
                        add_candidate(next_path, walking_minutes, 0)
                        continue
                    if board_stop in visited:
                        continue
                    if remaining_bus_legs - 1 <= 0:
                        continue
                    dfs(
                        board_stop,
                        dep_minutes - MIN_TRANSFER_MINUTES,
                        remaining_bus_legs - 1,
                        next_path,
                        visited | {board_stop},
                        walking_minutes,
                        walking_distance_m,
                        walking_hops,
                        None,
                    )

        if not req.include_walking or walking_hops >= MAX_WALKING_HOPS or expansions >= MAX_SEARCH_EXPANSIONS:
            return

        for footpath in footpaths_by_stop.get(current_stop, []):
            if footpath.distance_m > walk_limit_m:
                continue
            next_stop = footpath.to_stop_id
            if next_stop in visited:
                continue
            walked_arrival = latest_arrival - footpath.walking_minutes
            if walked_arrival < 0:
                continue
            leg = SearchLeg(
                route_id="walk",
                trip_id=f"walk:{next_stop}:{current_stop}:{walking_minutes}",
                from_stop_id=next_stop,
                to_stop_id=current_stop,
                departure_minutes=walked_arrival,
                arrival_minutes=latest_arrival,
                notes=walk_note(next_stop, current_stop, footpath.walking_minutes, footpath.distance_m),
            )
            dfs(
                next_stop,
                walked_arrival,
                remaining_bus_legs,
                reversed_path + [leg],
                visited | {next_stop},
                walking_minutes + footpath.walking_minutes,
                walking_distance_m + footpath.distance_m,
                walking_hops + 1,
                None,
            )

    dfs(destination, deadline, MAX_LEGS, [], {destination}, 0, 0, 0, None)
    return _dedupe_candidates(candidates)


def plan_journey(req: PlanRequest) -> PlanResult:
    """Bounded multi-itinerary search.

    Generates a small set of feasible itineraries before `arrival_by`, then
    exposes alternative rankings for:
    - fastest total trip
    - fewest transfers
    - least walking (transfer-based proxy until free-walk graph exists)
    """
    _ensure_loaded()
    assert stops is not None

    arrival_by = datetime.fromisoformat(req.arrival_by)
    if arrival_by.tzinfo is not None:
        arrival_by = arrival_by.replace(tzinfo=None)

    origin_stop = stops.get(req.from_stop_id)
    destination_stop = stops.get(req.to_stop_id)
    if origin_stop and destination_stop:
        direct_distance_m = _haversine_m(origin_stop.lat, origin_stop.lon, destination_stop.lat, destination_stop.lon)
        if direct_distance_m < 250:
            walking_minutes = _estimate_walk_minutes(direct_distance_m)
            return PlanResult(
                legs=[],
                total_travel_minutes=walking_minutes,
                arrival_by=arrival_by,
                warnings=[
                    f"This trip is only about {int(round(direct_distance_m))} m. Walk instead of taking the bus."
                ],
                alternatives=[],
            )

    search_mode = (req.search_mode or "next_bus").strip().lower()
    if search_mode == "arrive_by":
        candidates = _search_itineraries_arrive_by(req, arrival_by)
    else:
        now = datetime.now().replace(second=0, microsecond=0)
        candidates = []
        for minutes_ahead in (SEARCH_WINDOW_MINUTES, SEARCH_WINDOW_MINUTES * 2, SEARCH_WINDOW_MINUTES * 4):
            future_cutoff = now + timedelta(minutes=minutes_ahead)
            candidates = _search_itineraries(req, future_cutoff)
            if candidates:
                arrival_by = future_cutoff
                break
        if not candidates:
            candidates = _search_itineraries(req, arrival_by)
    if not candidates:
        return PlanResult(
            legs=[],
            total_travel_minutes=0,
            arrival_by=arrival_by,
            warnings=["No journey found that arrives by the requested time."],
            alternatives=[],
        )

    primary_candidate = min(candidates, key=lambda c: _candidate_priority(c, search_mode))

    fastest = min(candidates, key=lambda c: (c.total_travel_minutes, c.transfer_count, -c.departure_minutes))
    fewest_transfers = min(candidates, key=lambda c: (c.transfer_count, c.total_travel_minutes, -c.departure_minutes))
    one_bus_short_walk = next(
        (
            candidate
            for candidate in sorted(
                (c for c in candidates if c.transfer_count == 0 and c.walking_distance_m > 0),
                key=lambda c: (c.walking_distance_m, c.total_travel_minutes, c.departure_minutes),
            )
        ),
        None,
    )
    least_walking = min(candidates, key=lambda c: (c.walking_minutes, c.walking_distance_m, c.transfer_count, c.total_travel_minutes, -c.departure_minutes))

    primary = _candidate_to_result(
        arrival_by,
        primary_candidate,
        "next_bus" if search_mode != "arrive_by" else "arrive_by",
        "Next bus" if search_mode != "arrive_by" else "Arrive by",
        "Earliest workable departure after your origin stop." if search_mode != "arrive_by" else "Best route for arriving by the requested time.",
    )
    unique_alternatives: list[PlannedItinerary] = [primary]

    def _planned_leg_key(leg) -> tuple[str, str, str]:
        from_id = getattr(getattr(leg, "from_stop", None), "id", None) or getattr(leg, "from_stop_id", "")
        to_id = getattr(getattr(leg, "to_stop", None), "id", None) or getattr(leg, "to_stop_id", "")
        return (str(getattr(leg, "trip_id", "")), str(from_id), str(to_id))

    seen_keys = {tuple(_planned_leg_key(leg) for leg in primary.legs)}

    for kind, title, summary, candidate in [
        ("fastest", "Fastest", "Shortest door-to-door travel time before your requested arrival.", fastest),
        ("fewest_transfers", "Fewest transfers", "Minimizes changes between buses, then breaks ties by total trip time.", fewest_transfers),
        ("least_walking", "Least walking", "Minimizes actual walking minutes across nearby-stop footpaths, then breaks ties by transfers and total trip time.", least_walking),
        ("nearby_stop_one_bus", "Nearby stop + one bus", "Uses a short walk to the closest useful stop, then keeps it to one bus ride.", one_bus_short_walk),
    ]:
        if candidate is None:
            continue
        key = tuple((leg.trip_id, leg.from_stop_id, leg.to_stop_id) for leg in candidate.legs)
        if key in seen_keys:
            continue
        seen_keys.add(key)
        unique_alternatives.append(_candidate_to_result(arrival_by, candidate, kind, title, summary))
    warnings: List[str] = []

    return PlanResult(
        legs=primary.legs,
        total_travel_minutes=primary.total_travel_minutes,
        arrival_by=arrival_by,
        warnings=warnings,
        alternatives=unique_alternatives,
    )
