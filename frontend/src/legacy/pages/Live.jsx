import React, { useEffect, useMemo, useRef, useState } from "react";
import TopBar from "../components/TopBar";
import MapView from "../components/MapView";
import Loading from "../components/Loading";
import { fetchJSON } from "../lib/api";

export default function Live() {
  const [buses, setBuses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [bounds, setBounds] = useState(null); // {min_lat,min_lon,max_lat,max_lon}

  const lastBoundsRef = useRef(null);
  lastBoundsRef.current = bounds;

  const queryString = useMemo(() => {
    if (!bounds) return "";
    const p = new URLSearchParams({
      min_lat: String(bounds.min_lat),
      min_lon: String(bounds.min_lon),
      max_lat: String(bounds.max_lat),
      max_lon: String(bounds.max_lon),
    });
    return "?" + p.toString();
  }, [bounds]);

  useEffect(() => {
    let mounted = true;
    let t = null;

    async function tick() {
      try {
        const data = await fetchJSON(`/vehicles${queryString}`);
        if (!mounted) return;
        setBuses(Array.isArray(data) ? data : []);
      } catch (e) {
        if (!mounted) return;
        // If no feed configured, backend may still return mock or empty.
        setBuses([]);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    tick();
    t = setInterval(tick, 5000);

    return () => {
      mounted = false;
      if (t) clearInterval(t);
    };
  }, [queryString]);

  const center = useMemo(() => ({ lat: 34.7071, lon: 33.0226 }), []);

  return (
    <div className="screen">
      <TopBar title="Live Buses" />
      <div className="content mapShell">
        <MapView
          center={center}
          zoom={13}
          buses={buses}
          onBoundsChange={(b) => setBounds(b)}
        />
        <section className="sheet sheet--compact">
          <div className="sheet__handle" />
          <div className="sheet__titleRow">
            <div className="sheet__title">Live vehicles</div>
            <div className="pill">{buses.length}</div>
          </div>

          {loading ? (
            <Loading label="Loading live feed..." />
          ) : buses.length ? (
            <div className="liveList">
              {buses.map((b) => (
                <div className="liveItem" key={b.vehicle_id || b.id}>
                  <div className="liveDot" />
                  <div className="liveItem__body">
                    <div className="liveItem__title">
                      <span className="routeBadge">{b.route_label || b.route_short_name || b.route_id || "—"}</span>
                      <span className="vehicleId">{b.vehicle_id || b.id}</span>
                    </div>
                    <div className="liveItem__sub">
                      Route {b.route_label || b.route_short_name || b.route_id || "—"}
                      {b.trip_headsign ? ` → ${b.trip_headsign}` : ""} · Updated{" "}
                      {b.updated_at ? new Date(b.updated_at).toLocaleTimeString() : "—"}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="hint">
              No live vehicles returned. If you expect a real feed, set
              <code> VELOCY45_VEHICLES_SOURCE=gtfsrt</code> and <code>VELOCY45_GTFS_RT_URL</code> on the backend.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
