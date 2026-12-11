import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import TopBar from "../components/TopBar";
import MapView from "../components/MapView";
import Loading from "../components/Loading";
import { fetchJSON } from "../lib/api";

function toLocalInputValue(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function Home() {
  const nav = useNavigate();

  const [stops, setStops] = useState([]);
  const [geoError, setGeoError] = useState("");
  const [userLoc, setUserLoc] = useState(null);
  const [nearest, setNearest] = useState([]);
  const [loading, setLoading] = useState(true);

  const [fromStop, setFromStop] = useState("");
  const [toStop, setToStop] = useState("");
  const [arriveDate, setArriveDate] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() + 30);
    return toLocalInputValue(d).slice(0, 10);
  });
  const [arriveTime, setArriveTime] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() + 30);
    return toLocalInputValue(d).slice(11, 16);
  });
  const [accessible, setAccessible] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        const s = await fetchJSON("/stops");
        if (!mounted) return;
        setStops(s);

        // best-effort defaults
        if (s.length >= 2) {
          setFromStop((x) => x || s[0].id);
          setToStop((x) => x || s[Math.min(5, s.length - 1)].id);
        }
      } catch (e) {
        // ignore for UI-only usage
      } finally {
        if (mounted) setLoading(false);
      }
    }

    init();

    if (!navigator.geolocation) {
      setGeoError("Geolocation not supported on this device.");
      return () => { mounted = false; };
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const loc = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setUserLoc(loc);
      },
      () => setGeoError("Location permission denied. Showing default map."),
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 10000 }
    );

    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;

    async function loadNearest() {
      if (!userLoc) return;
      try {
        const data = await fetchJSON("/nearest-stops", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ location: userLoc, limit: 5, max_distance_m: 1500 }),
        });
        if (mounted) setNearest(data);
      } catch (e) {
        // non-fatal
      }
    }

    loadNearest();
    return () => { mounted = false; };
  }, [userLoc]);

  const fromObj = useMemo(() => stops.find((s) => s.id === fromStop) || null, [stops, fromStop]);
  const toObj = useMemo(() => stops.find((s) => s.id === toStop) || null, [stops, toStop]);

  // lightweight decorative route line to mimic the mockups (not a real polyline)
  const routeLine = useMemo(() => {
    const a = fromObj || userLoc;
    const b = toObj;
    if (!a || !b) return [];
    const mid = { lat: (a.lat + b.lat) / 2 + 0.01, lon: (a.lon + b.lon) / 2 - 0.01 };
    return [a, mid, b];
  }, [fromObj, toObj, userLoc]);

  async function onPlan() {
    if (!fromStop || !toStop) return;
    const local = new Date(`${arriveDate}T${arriveTime}`);
    const payload = {
      from_stop_id: fromStop,
      to_stop_id: toStop,
      arrival_by: local.toISOString(),
      include_walking: accessible,
    };
    try {
      const plan = await fetchJSON("/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      localStorage.setItem("velocy45:last_plan", JSON.stringify({ request: payload, result: plan }));
      nav("/plan");
    } catch (e) {
      alert("Could not compute a plan yet. Check backend is running.");
    }
  }

  return (
    <div className="screen">
      <TopBar title="Limassol Transit" />

      <div className="screen__body screen__body--map">
        <MapView
          center={userLoc || undefined}
          routeLine={routeLine}
          start={fromObj || undefined}
          end={toObj || undefined}
        />

        <section className="sheet" aria-label="Trip planner">
          <div className="sheet__handle" aria-hidden="true" />
          <div className="sheet__title">Plan your arrival</div>

          {loading ? (
            <Loading label="Loading stops..." />
          ) : (
            <>
              <div className="lineRow">
                <div className="lineLabel">From:</div>
                <select className="lineSelect" value={fromStop} onChange={(e) => setFromStop(e.target.value)}>
                  {stops.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              <div className="lineRow" style={{ marginTop: 10 }}>
                <div className="lineLabel">To:</div>
                <select className="lineSelect" value={toStop} onChange={(e) => setToStop(e.target.value)}>
                  {stops.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              <div className="duo" aria-label="Arrival time">
                <div>
                  <div className="miniLabel">Date</div>
                  <input className="miniInput" type="date" value={arriveDate} onChange={(e) => setArriveDate(e.target.value)} />
                </div>
                <div>
                  <div className="miniLabel">Time</div>
                  <input className="miniInput" type="time" value={arriveTime} onChange={(e) => setArriveTime(e.target.value)} />
                </div>
              </div>

              <div className="toggleRow">
                <div className="toggleRow__label">Accessible route</div>
                <div
                  className={"toggle" + (accessible ? " is-on" : "")}
                  role="switch"
                  aria-checked={accessible}
                  tabIndex={0}
                  onClick={() => setAccessible((v) => !v)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") setAccessible((v) => !v);
                  }}
                >
                  <div className="toggle__knob" />
                </div>
              </div>

              <button className="btn btn--primary" onClick={onPlan} style={{ marginTop: 12 }}>
                Find latest departure
              </button>

              <div className="subtle">
                {geoError ? <div className="hint">{geoError}</div> : null}
              </div>

              {nearest.length ? (
                <div className="nearest">
                  <div className="nearest__title">Nearest stops</div>
                  <div className="nearest__list">
                    {nearest.slice(0, 4).map((s) => (
                      <div className="nearest__item" key={s.id}>
                        <div className="nearest__dot" aria-hidden="true" />
                        <div className="nearest__name">{s.name}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
