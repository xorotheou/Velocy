import React, { useEffect, useState } from "react";
import TopBar from "../components/TopBar";
import Card from "../components/Card";

export default function Itinerary() {
  const [plan, setPlan] = useState(null);

  useEffect(() => {
    const raw = localStorage.getItem("velocy45:last_plan");
    if (raw) {
      try {
        setPlan(JSON.parse(raw));
      } catch {}
    }
  }, []);

  return (
    <div className="page">
      <TopBar title="Itinerary" />
      <div className="page__content">
        <Card>
          <div className="h2">Your last plan</div>
          <div className="muted">Stored locally on this device.</div>

          {!plan ? (
            <div className="muted" style={{ marginTop: 12 }}>
              No plan saved yet. Go to “Plan” and generate one.
            </div>
          ) : (
            <div className="steps" style={{ marginTop: 12 }}>
              <div className="muted">Total duration: {plan.total_minutes} min</div>
              {plan.steps.map((st, i) => (
                <div key={i} className="step">
                  <div className="step__title">{st.mode.toUpperCase()} — {st.route_name || "—"}</div>
                  <div className="step__meta">
                    {st.from_stop_name} → {st.to_stop_name}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
