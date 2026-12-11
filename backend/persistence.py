from __future__ import annotations

import json
import sqlite3
import os
from pathlib import Path
from typing import Iterable

from models import AlertConfig, FavouriteRoute, FavouriteStop

DATA_DIR = Path(os.environ.get('VELOCY45_DATA_DIR', Path(__file__).parent / 'data'))
DB_PATH = DATA_DIR / 'app_state.sqlite3'


def _conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with _conn() as conn:
        conn.executescript(
            '''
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
            '''
        )


def list_favourite_stops() -> list[FavouriteStop]:
    with _conn() as conn:
        rows = conn.execute('SELECT stop_id, nickname FROM favourite_stops ORDER BY stop_id').fetchall()
    return [FavouriteStop(**dict(r)) for r in rows]


def upsert_favourite_stop(item: FavouriteStop) -> FavouriteStop:
    with _conn() as conn:
        conn.execute(
            'INSERT INTO favourite_stops(stop_id, nickname) VALUES(?, ?) '
            'ON CONFLICT(stop_id) DO UPDATE SET nickname=excluded.nickname',
            (item.stop_id, item.nickname),
        )
    return item


def delete_favourite_stop(stop_id: str) -> None:
    with _conn() as conn:
        conn.execute('DELETE FROM favourite_stops WHERE stop_id = ?', (stop_id,))


def list_favourite_routes() -> list[FavouriteRoute]:
    with _conn() as conn:
        rows = conn.execute('SELECT route_id, nickname FROM favourite_routes ORDER BY route_id').fetchall()
    return [FavouriteRoute(**dict(r)) for r in rows]


def upsert_favourite_route(item: FavouriteRoute) -> FavouriteRoute:
    with _conn() as conn:
        conn.execute(
            'INSERT INTO favourite_routes(route_id, nickname) VALUES(?, ?) '
            'ON CONFLICT(route_id) DO UPDATE SET nickname=excluded.nickname',
            (item.route_id, item.nickname),
        )
    return item


def delete_favourite_route(route_id: str) -> None:
    with _conn() as conn:
        conn.execute('DELETE FROM favourite_routes WHERE route_id = ?', (route_id,))


def add_alert(cfg: AlertConfig) -> AlertConfig:
    with _conn() as conn:
        conn.execute(
            'INSERT INTO alerts(stop_id, route_id, minutes_before, active) VALUES (?, ?, ?, ?)',
            (cfg.stop_id, cfg.route_id, int(cfg.minutes_before), 1 if cfg.active else 0),
        )
    return cfg


def list_alerts() -> list[AlertConfig]:
    with _conn() as conn:
        rows = conn.execute(
            'SELECT stop_id, route_id, minutes_before, active FROM alerts ORDER BY id'
        ).fetchall()
    return [AlertConfig(**{**dict(r), 'active': bool(r['active'])}) for r in rows]


def delete_alert(idx: int) -> bool:
    with _conn() as conn:
        row = conn.execute('SELECT id FROM alerts ORDER BY id LIMIT 1 OFFSET ?', (idx,)).fetchone()
        if row is None:
            return False
        conn.execute('DELETE FROM alerts WHERE id = ?', (row['id'],))
    return True
