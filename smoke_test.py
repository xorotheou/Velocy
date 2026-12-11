#!/usr/bin/env python3
from __future__ import annotations

import json
import os
import signal
import socket
import subprocess
import time
from pathlib import Path
from typing import Any, Optional
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
BACKEND_DIR = ROOT / "backend"
FRONTEND_DIR = ROOT / "frontend"
PORT = int(os.environ.get("VELOCY45_SMOKE_PORT", "9443"))
BASE_URL = os.environ.get("VELOCY45_SMOKE_BASE_URL", f"http://127.0.0.1:{PORT}")


def _http_json(method: str, url: str, payload: Optional[dict] = None, timeout: float = 10.0) -> Any:
    data = None
    headers = {"Accept": "application/json"}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = Request(url=url, method=method.upper(), data=data, headers=headers)
    with urlopen(req, timeout=timeout) as resp:
        body = resp.read().decode("utf-8", errors="replace")
    return json.loads(body) if body else None


def _port_is_busy(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def _wait_for(url: str, timeout_s: float = 25.0) -> None:
    deadline = time.time() + timeout_s
    last_err: Optional[Exception] = None
    while time.time() < deadline:
        try:
            _http_json("GET", url, timeout=2.0)
            return
        except Exception as e:
            last_err = e
            time.sleep(0.3)
    raise RuntimeError(f"Service not ready at {url}. Last error: {last_err}")


def _is_healthy(url: str) -> bool:
    try:
        payload = _http_json("GET", url, timeout=2.0)
    except Exception:
        return False
    return isinstance(payload, dict) and payload.get("status") == "ok"


def _read_first_stop_id() -> str:
    stops_path = BACKEND_DIR / "data" / "stops.json"
    raw = json.loads(stops_path.read_text(encoding="utf-8"))
    sid = str(raw[0].get("id") or "").strip()
    if not sid:
        raise RuntimeError("First stop in stops.json has no id")
    return sid


def _assert_frontend_sources() -> None:
    app = (FRONTEND_DIR / "src" / "App.jsx").read_text(encoding="utf-8")
    assert "Live Tracking" in app and "Route Details" in app and "Favorites" in app


def main() -> int:
    _assert_frontend_sources()

    proc = None
    reuse_existing = False
    if _port_is_busy(PORT):
        if _is_healthy(f"{BASE_URL}/health"):
            reuse_existing = True
            print(f"[SMOKE] port {PORT} already in use; reusing healthy service")
        else:
            print(f"[SMOKE] FAIL: port {PORT} already in use and {BASE_URL}/health is not healthy")
            return 1

    env = os.environ.copy()
    env.setdefault("PORT", str(PORT))
    env.setdefault("HOST", "127.0.0.1")
    if not reuse_existing:
        proc = subprocess.Popen([
            "bash", "./start.sh"
        ], cwd=str(BACKEND_DIR), env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, preexec_fn=os.setsid)

    try:
        _wait_for(f"{BASE_URL}/health", timeout_s=40.0)
        assert _http_json("GET", f"{BASE_URL}/health")["status"] == "ok"
        assert len(_http_json("GET", f"{BASE_URL}/api/routes")) > 0
        assert len(_http_json("GET", f"{BASE_URL}/api/stops")) > 0
        assert len(_http_json("GET", f"{BASE_URL}/api/cities")) > 0
        feed = _http_json("GET", f"{BASE_URL}/api/feed-status")
        assert len(feed["cities"]) >= 1
        vehicles = _http_json("GET", f"{BASE_URL}/api/vehicles")
        assert isinstance(vehicles, list)
        lim_routes = _http_json("GET", f"{BASE_URL}/api/limassol/routes")
        assert len(lim_routes) > 0
        route_id = lim_routes[0]["route_id"]
        route_stops = _http_json("GET", f"{BASE_URL}/api/limassol/route-stops?route_id={route_id}")
        assert len(route_stops["stops"]) > 0
        payload = {"location": {"lat": 34.6894228593, "lon": 32.9076697471}, "limit": 3, "max_distance_m": 5000}
        n1 = _http_json("POST", f"{BASE_URL}/api/nearest-stops", payload=payload)
        n2 = _http_json("GET", f"{BASE_URL}/api/nearest-stops?lat=34.6894228593&lon=32.9076697471&limit=3&max_distance_m=5000")
        assert len(n1) > 0 and len(n2) > 0
        sid = _read_first_stop_id()
        deps = _http_json("GET", f"{BASE_URL}/api/departures/{sid}")
        assert isinstance(deps, list)
        fav = _http_json("POST", f"{BASE_URL}/api/favourites/routes", payload={"route_id": "10030011", "nickname": "Test"})
        assert fav["route_id"] == "10030011"
        favs = _http_json("GET", f"{BASE_URL}/api/favourites/routes")
        assert any(x["route_id"] == "10030011" for x in favs)
        _http_json("DELETE", f"{BASE_URL}/api/favourites/routes/10030011")
        print("[SMOKE] PASS")
        return 0
    except Exception as e:
        print("[SMOKE] FAIL:", e)
        if proc is not None:
            try:
                os.killpg(proc.pid, signal.SIGINT)
                out, _ = proc.communicate(timeout=5)
                print(out[-8000:] if out else "")
            except Exception:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except Exception:
                    proc.kill()
        return 1
    finally:
        if proc is not None and proc.poll() is None:
            try:
                os.killpg(proc.pid, signal.SIGINT)
                proc.wait(timeout=5)
            except Exception:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except Exception:
                    proc.kill()


if __name__ == "__main__":
    raise SystemExit(main())
