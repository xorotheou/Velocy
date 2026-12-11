
import json
from functools import lru_cache
from pathlib import Path
from typing import Dict, List
from datetime import time

from models import Stop, Route, TripSegment

DATA_DIR = Path(__file__).parent / "data"


@lru_cache(maxsize=None)
def load_json(name: str):
    path = DATA_DIR / name
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def load_stops() -> Dict[str, Stop]:
    raw = load_json("stops.json")
    return {item["id"]: Stop(**item) for item in raw}


def load_routes() -> Dict[str, Route]:
    raw = load_json("routes.json")
    return {item["id"]: Route(**item) for item in raw}


def load_trip_segments() -> List[TripSegment]:
    raw = load_json("trip_segments.json")
    return [TripSegment(**item) for item in raw]


def load_calendar() -> dict:
    return load_json("calendar.json")
