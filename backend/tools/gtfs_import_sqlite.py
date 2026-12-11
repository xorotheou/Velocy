import os, sys, csv, sqlite3, glob
from pathlib import Path

BASE = os.environ.get("GTFS_BASE", "/root/bus/backend/gtfs_static/feeds")
DB   = os.environ.get("GTFS_DB",   "/root/bus/backend/data/gtfs.sqlite3")

OPS = ["EMEL","OSYPA","OSEA","INTERCITY","NPT","LPT","PAME"]

TABLES = {
  "agency": ["agency_id","agency_name","agency_url","agency_timezone","agency_lang","agency_phone","agency_fare_url","agency_email"],
  "stops": ["stop_id","stop_code","stop_name","stop_desc","stop_lat","stop_lon","zone_id","stop_url","location_type","parent_station","stop_timezone","wheelchair_boarding","level_id","platform_code"],
  "routes": ["route_id","agency_id","route_short_name","route_long_name","route_desc","route_type","route_url","route_color","route_text_color","route_sort_order","continuous_pickup","continuous_drop_off","network_id"],
  "trips": ["route_id","service_id","trip_id","trip_headsign","trip_short_name","direction_id","block_id","shape_id","wheelchair_accessible","bikes_allowed"],
  "stop_times": ["trip_id","arrival_time","departure_time","stop_id","stop_sequence","stop_headsign","pickup_type","drop_off_type","continuous_pickup","continuous_drop_off","shape_dist_traveled","timepoint"],
  "calendar_dates": ["service_id","date","exception_type"],
  "shapes": ["shape_id","shape_pt_lat","shape_pt_lon","shape_pt_sequence","shape_dist_traveled"],
  "feed_info": ["feed_publisher_name","feed_publisher_url","feed_lang","feed_start_date","feed_end_date","feed_version","feed_contact_email","feed_contact_url"],
  "translations": ["table_name","field_name","language","translation","record_id","record_sub_id","field_value"]
}

def create_schema(conn: sqlite3.Connection):
    cur = conn.cursor()
    cur.execute("PRAGMA journal_mode=WAL;")
    cur.execute("PRAGMA synchronous=NORMAL;")

    # Drop+recreate for clean rebuild
    cur.execute("DROP TABLE IF EXISTS gtfs;")
    cur.execute("""
      CREATE TABLE gtfs (
        op TEXT NOT NULL,
        feed_path TEXT NOT NULL,
        imported_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    """)

    for t, cols in TABLES.items():
        cur.execute(f"DROP TABLE IF EXISTS {t};")
        # store operator (op) as first column so we can keep multiple agencies in one DB
        coldefs = ["op TEXT NOT NULL"] + [f"{c} TEXT" for c in cols]
        cur.execute(f"CREATE TABLE {t} ({', '.join(coldefs)});")

    # Helpful indexes (fast stop departures)
    cur.execute("CREATE INDEX IF NOT EXISTS idx_stops_op_stopid ON stops(op, stop_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_routes_op_routeid ON routes(op, route_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_trips_op_tripid ON trips(op, trip_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_trips_op_routeid ON trips(op, route_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_stoptimes_op_stopid ON stop_times(op, stop_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_stoptimes_op_tripid ON stop_times(op, trip_id);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_calendardates_op_service_date ON calendar_dates(op, service_id, date);")
    conn.commit()

def detect_latest_folder(op: str) -> Path:
    # Prefer "latest" symlink if you created it
    latest = Path(BASE) / op / "latest"
    if latest.exists():
        return latest.resolve()
    # Otherwise pick most recent folder
    folders = sorted([p for p in (Path(BASE)/op).glob("*") if p.is_dir()], reverse=True)
    if not folders:
        raise FileNotFoundError(f"No feed folders for {op} under {Path(BASE)/op}")
    return folders[0]

def import_csv(conn: sqlite3.Connection, op: str, feed_dir: Path, table: str):
    fp = feed_dir / f"{table}.txt"
    if not fp.exists():
        # Not all feeds have all tables; skip quietly
        return 0

    cols = TABLES[table]
    cur = conn.cursor()

    with fp.open("r", encoding="utf-8-sig", newline="") as f:
        rdr = csv.DictReader(f)
        # Build insert with only known columns (GTFS can have extras)
        used = [c for c in cols if c in rdr.fieldnames]
        placeholders = ",".join(["?"] * (1 + len(used)))
        sql = f"INSERT INTO {table} (op,{','.join(used)}) VALUES ({placeholders})"

        n = 0
        batch = []
        for row in rdr:
            batch.append([op] + [row.get(c, "") for c in used])
            if len(batch) >= 5000:
                cur.executemany(sql, batch)
                n += len(batch)
                batch = []
        if batch:
            cur.executemany(sql, batch)
            n += len(batch)

    conn.commit()
    return n

def main():
    conn = sqlite3.connect(DB)
    create_schema(conn)

    cur = conn.cursor()
    for op in OPS:
        feed_dir = detect_latest_folder(op)
        cur.execute("INSERT INTO gtfs(op, feed_path) VALUES (?,?)", (op, str(feed_dir)))
        conn.commit()

        total = 0
        for table in ["agency","feed_info","stops","routes","trips","stop_times","calendar_dates","shapes","translations"]:
            total += import_csv(conn, op, feed_dir, table)
        print(f"{op}: imported rows={total} from {feed_dir}")

    # Quick counts sanity
    for t in ["stops","routes","trips","stop_times","calendar_dates"]:
        c = conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
        print(f"TOTAL {t}: {c}")

    conn.close()
    print("DB:", DB)

if __name__ == "__main__":
    main()
