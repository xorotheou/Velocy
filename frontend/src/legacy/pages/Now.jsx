import { useEffect, useState } from "react";

const API_BASE = "/api";

export default function Now() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stops, setStops] = useState([]);

  useEffect(() => {
    if (!navigator.geolocation) {
      setError("Geolocation not supported");
      setLoading(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;

          const r1 = await fetch(
            `${API_BASE}/nearest-stops?lat=${latitude}&lon=${longitude}`
          );
          const nearest = await r1.json();

          const enriched = await Promise.all(
            nearest.slice(0, 5).map(async (s) => {
              const r2 = await fetch(
                `${API_BASE}/departures/${s.stop_id}`
              );
              const deps = await r2.json();
              return { ...s, departures: deps };
            })
          );

          setStops(enriched);
        } catch (e) {
          console.error(e);
          setError("Failed to load departures");
        } finally {
          setLoading(false);
        }
      },
      () => {
        setError("Location permission denied");
        setLoading(false);
      }
    );
  }, []);

  if (loading) return <div style={{ padding: 16 }}>Loading…</div>;
  if (error) return <div style={{ padding: 16 }}>{error}</div>;

  return (
    <div style={{ padding: 16 }}>
      <h2>Departing Now</h2>

      {stops.length === 0 && <p>No nearby stops found.</p>}

      {stops.map((s) => (
        <div key={s.stop_id} style={{ marginBottom: 20 }}>
          <strong>{s.stop_name}</strong>

          <ul>
            {s.departures.slice(0, 5).map((d, i) => (
              <li key={i}>
                Route {d.route_short_name} → {d.trip_headsign} (
                {d.departure_time})
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
