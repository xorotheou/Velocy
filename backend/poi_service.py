from __future__ import annotations

import logging
import os
import time

import httpx


logger = logging.getLogger("cybus.backend")

POI_LAYER_QUERIES: dict[str, list[tuple[str, str]]] = {
    "kiosks": [
        ("node", '["shop"="kiosk"]'),
        ("node", '["amenity"="fuel"]'),
    ],
    "pharmacies": [("node", '["amenity"="pharmacy"]')],
    "supermarkets": [("node", '["shop"="supermarket"]')],
    "banks": [("node", '["amenity"="bank"]')],
    "bicycles": [
        ("node", '["amenity"="bicycle_rental"]'),
        ("node", '["shop"="bicycle"]'),
    ],
    "scooters": [
        ("node", '["amenity"="scooter_rental"]'),
        ("node", '["vehicle:rental"="scooter"]'),
    ],
    "police": [("node", '["amenity"="police"]')],
    "hospitals": [("node", '["amenity"="hospital"]')],
}

POI_CACHE: dict[str, tuple[float, list[dict[str, object]]]] = {}
POI_CACHE_TTL_SECONDS = 120
OVERPASS_URL = os.environ.get("VELOCY45_OVERPASS_URL", "https://overpass-api.de/api/interpreter")


def _poi_category_from_tags(tags: dict[str, object]) -> str | None:
    if tags.get("shop") == "kiosk" or tags.get("amenity") == "fuel":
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


def load_pois(
    south: float,
    west: float,
    north: float,
    east: float,
    layers: str = "",
    limit: int = 160,
) -> dict[str, object]:
    requested = [layer.strip() for layer in layers.split(",") if layer.strip() in POI_LAYER_QUERIES]
    if not requested:
        return {"pois": []}
    if north <= south or east <= west:
        raise ValueError("Invalid bbox")
    if abs(north - south) > 0.35 or abs(east - west) > 0.35:
        raise ValueError("Zoom closer before loading POIs")

    bbox_key = f"{round(south, 3)},{round(west, 3)},{round(north, 3)},{round(east, 3)}"
    cache_key = f"{bbox_key}:{','.join(sorted(requested))}:{limit}"
    cached = POI_CACHE.get(cache_key)
    now = time.time()
    if cached and now - cached[0] < POI_CACHE_TTL_SECONDS:
        return {"pois": cached[1], "cached": True}

    bbox = f"({south},{west},{north},{east})"
    selectors: list[str] = []
    for layer in requested:
        for element_type, filter_expr in POI_LAYER_QUERIES[layer]:
            selectors.append(f"  {element_type}{filter_expr}{bbox};")
    query = "[out:json][timeout:8];\n(\n" + "\n".join(selectors) + f"\n);\nout center {limit};"

    try:
        with httpx.Client(timeout=10.0) as client:
            response = client.post(OVERPASS_URL, data={"data": query})
            response.raise_for_status()
            payload = response.json()
    except Exception as exc:
        logger.warning("POI Overpass query failed: %s", exc)
        stale = cached[1] if cached else []
        if stale:
            return {"pois": stale, "cached": True, "stale": True, "source": "overpass"}
        return {
            "pois": [],
            "cached": False,
            "stale": False,
            "source": "overpass",
            "source_error": "POI source unavailable",
        }

    pois: list[dict[str, object]] = []
    seen: set[str] = set()
    for element in payload.get("elements", []):
        tags = element.get("tags") or {}
        category = _poi_category_from_tags(tags)
        if category not in requested:
            continue
        lat = element.get("lat") or (element.get("center") or {}).get("lat")
        lon = element.get("lon") or (element.get("center") or {}).get("lon")
        if lat is None or lon is None:
            continue
        poi_id = f"{element.get('type')}:{element.get('id')}"
        if poi_id in seen:
            continue
        seen.add(poi_id)
        pois.append({
            "id": poi_id,
            "category": category,
            "name": tags.get("name") or tags.get("brand") or category.replace("_", " ").title(),
            "lat": lat,
            "lon": lon,
            "tags": {k: v for k, v in tags.items() if k in {"amenity", "shop", "brand", "operator", "wheelchair", "opening_hours"}},
        })
        if len(pois) >= limit:
            break

    POI_CACHE[cache_key] = (now, pois)
    return {"pois": pois, "cached": False}
