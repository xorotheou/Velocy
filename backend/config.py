from pydantic_settings import BaseSettings
from typing import Optional

class Settings(BaseSettings):
    app_name: str = "VeloCY V4.5 Backend"
    api_prefix: str = "/api"
    cors_origins: list[str] = ["*"]  # override via VELOCY45_CORS_ORIGINS env var (JSON list)

    # Live vehicles (GTFS-RT VehiclePositions)
    vehicles_source: str = "gtfsrt"  # "mock" | "gtfsrt"
    gtfs_rt_url: Optional[str] = "http://20.19.98.194:8328/Api/api/gtfs-realtime"
    gtfs_rt_headers_json: Optional[str] = None  # JSON dict of headers (e.g. {"Authorization":"Bearer ..."})
    gtfs_rt_poll_seconds: int = 10  # cache refresh interval (seconds)

    # Static GTFS lookups (used to resolve route numbers and optionally filter by operator)
    # By default we show ALL Cyprus buses and resolve route_short_name via the union of all operator GTFS feeds.
    operator_filter: str = "ALL"  # "ALL" | "EMEL" | "OSYPA" | "OSEA" | "NPT" | "LPT" | "INTERCITY" | "PAME"

    # Default operator GTFS ZIP URLs published on motionbuscard.org.cy open data.
    # You may override with VELOCY45_GTFS_STATIC_URLS_JSON='["https://...", ...]'
    gtfs_static_urls_json: Optional[str] = (
        "["
        "\"https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C6_google_transit.zip&rel=True\","  # EMEL
        "\"https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C2_google_transit.zip&rel=True\","  # OSYPA
        "\"https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C4_google_transit.zip&rel=True\","  # OSEA
        "\"https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C5_google_transit.zip&rel=True\","  # Intercity
        "\"https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C9_google_transit.zip&rel=True\","  # NPT
        "\"https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C10_google_transit.zip&rel=True\","  # LPT
        "\"https://motionbuscard.org.cy/opendata/downloadfile?file=GTFS%5C11_google_transit.zip&rel=True\""   # PAME EXPRESS
        "]"
    )

    # Some deployments prefer fail-closed (show no vehicles) when static GTFS is unavailable.
    # Default is fail-open for UX robustness.
    static_gtfs_fail_closed: bool = False

    static_gtfs_refresh_hours: int = 12  # how often to refresh the static GTFS mapping

    class Config:
        env_prefix = "VELOCY45_"

settings = Settings()
