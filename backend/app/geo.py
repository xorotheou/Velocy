# Single source of truth: user-facing "area" -> internal GTFS operator codes
# Areas are what the UI will use: limassol, larnaca, nicosia, famagusta, pafos, national

CITY_TO_OPS = {
    "limassol": ["EMEL"],
    "larnaca": ["LPT"],
    "nicosia": ["NPT"],
    "famagusta": ["OSEA"],
    "pafos": ["OSYPA"],
    "national": ["INTERCITY"],
}

CITY_LABELS = {
    "limassol": "Limassol",
    "larnaca": "Larnaca",
    "nicosia": "Nicosia",
    "famagusta": "Famagusta",
    "pafos": "Pafos",
    "national": "National (Intercity)",
}

VALID_AREAS = tuple(CITY_TO_OPS.keys())

def normalize_area(area: str | None) -> str:
    """Normalize user input to a canonical area key."""
    if not area:
        return "limassol"  # sensible default (change if you want)
    a = area.strip().lower()
    # allow common variants
    if a in ("paphos",):
        a = "pafos"
    if a in ("intercity", "cyprus", "national-intercity", "national (intercity)"):
        a = "national"
    if a not in CITY_TO_OPS:
        raise ValueError(f"Invalid area '{area}'. Valid: {', '.join(VALID_AREAS)}")
    return a

def ops_for_area(area: str | None) -> list[str]:
    """Return operator codes for a given area."""
    a = normalize_area(area)
    return CITY_TO_OPS[a]
