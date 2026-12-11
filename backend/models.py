
from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import datetime, time


class Stop(BaseModel):
    id: str
    name: str
    lat: float
    lon: float
    zone: Optional[str] = None
    distance_m: Optional[float] = None  # populated by /api/nearest-stops


class Route(BaseModel):
    id: str
    short_name: str
    long_name: str
    description: Optional[str] = None
    color: Optional[str] = None


class TripSegment(BaseModel):
    route_id: str
    trip_id: str
    from_stop_id: str
    to_stop_id: str
    departure_time: str  # "HH:MM:SS"
    arrival_time: str    # "HH:MM:SS"


class PlanRequest(BaseModel):
    from_stop_id: str
    to_stop_id: str
    arrival_by: str  # ISO datetime string
    include_walking: bool = True
    search_mode: str = "next_bus"
    max_walk_distance_m: int = 500


class PlannedLeg(BaseModel):
    route_id: str
    route_name: str
    trip_id: str
    from_stop: Stop
    to_stop: Stop
    departure_time: datetime
    arrival_time: datetime
    notes: Optional[str] = None




class PlannedItinerary(BaseModel):
    kind: str
    title: str
    summary: Optional[str] = None
    legs: List[PlannedLeg]
    total_travel_minutes: int
    transfer_count: int
    walking_minutes: int = 0
    walking_distance_m: int = 0


class PlanResult(BaseModel):
    legs: List[PlannedLeg]
    total_travel_minutes: int
    arrival_by: datetime
    warnings: List[str] = Field(default_factory=list)
    alternatives: List[PlannedItinerary] = Field(default_factory=list)


class Location(BaseModel):
    lat: float
    lon: float


class NearestStopsRequest(BaseModel):
    location: Location
    limit: int = 5
    max_distance_m: float = 1500.0


class FavouriteStop(BaseModel):
    stop_id: str
    nickname: Optional[str] = None


class FavouriteRoute(BaseModel):
    route_id: str
    nickname: Optional[str] = None


class AlertConfig(BaseModel):
    stop_id: str
    route_id: Optional[str] = None
    minutes_before: int = 10
    active: bool = True


class Departure(BaseModel):
    route_id: str
    route_short_name: Optional[str] = None
    route_name: str
    trip_id: str
    departure_time: str  # "HH:MM:SS"
    from_stop_id: str
    to_stop_id: str
    minutes: Optional[int] = None  # minutes until departure (best-effort)


class VehiclePosition(BaseModel):
    vehicle_id: str
    trip_id: Optional[str] = None
    route_id: Optional[str] = None
    route_short_name: Optional[str] = None
    route_label: Optional[str] = None  # what the UI should show (prefers short_name)
    trip_headsign: Optional[str] = None
    lat: float
    lon: float
    heading: Optional[float] = None
    updated_at: datetime
