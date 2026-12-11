PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS favourite_stops (
    stop_id TEXT PRIMARY KEY,
    nickname TEXT
);

CREATE TABLE IF NOT EXISTS favourite_routes (
    route_id TEXT PRIMARY KEY,
    nickname TEXT
);

CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stop_id TEXT NOT NULL,
    route_id TEXT,
    minutes_before INTEGER NOT NULL DEFAULT 10,
    active INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_alerts_stop_id ON alerts(stop_id);
CREATE INDEX IF NOT EXISTS idx_alerts_route_id ON alerts(route_id);
