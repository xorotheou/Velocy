import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import TopBar from "../components/TopBar";

function fmtTime(d) {
  try {
    return new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export default function Plan() {
  const nav = useNavigate();

  const stored = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("velocy45:last_plan") || "null");
    } catch {
      return null;
    }
  }, []);

  const plan = stored?.result || null;
  const req = stored?.request || null;

  const headline = useMemo(() => {
    if (!plan) return null;
    const first = plan.legs?.[0]?.from_stop?.name || plan.legs?.[0]?.from_stop?.id || req?.from_stop_id;
    const last = plan.legs?.[plan.legs.length - 1]?.to_stop?.name || plan.legs?.[plan.legs.length - 1]?.to_stop?.id || req?.to_stop_id;
    return {
      arriveBy: fmtTime(plan.arrival_by),
      total: plan.total_travel_minutes,
      warnings: plan.warnings || [],
      fromName: first,
      toName: last,
    };
  }, [plan, req]);

  function goHome() {
    nav("/");
  }

  return (
    <div className="screen">
      <TopBar title="Itinerary" />

      <div className="screen__body">
        {!plan ? (
          <div className="card card--center">
            <div className="card__title">No itinerary yet</div>
            <div className="card__text">Plan a trip from the Home screen to generate your itinerary.</div>
            <button className="btn btn--primary" onClick={goHome}>Go to Home</button>
          </div>
        ) : (
          <>
            <section className="card card--hero">
              <div className="hero__row">
                <div className="hero__title">Arrive by {headline.arriveBy}</div>
                <div className="hero__pill">{headline.total} min</div>
              </div>
              <div className="hero__meta">
                <span className="hero__metaItem">From: {headline.fromName}</span>
                <span className="hero__metaDot" aria-hidden="true" />
                <span className="hero__metaItem">To: {headline.toName}</span>
              </div>
            </section>

            {headline.warnings.length ? (
              <section className="banner">
                <div className="banner__title">Heads up</div>
                <div className="banner__text">{headline.warnings[0]}</div>
              </section>
            ) : (
              <section className="banner banner--ok">
                <div className="banner__title">Status</div>
                <div className="banner__text">Schedule-based plan. Live adjustments not enabled yet.</div>
              </section>
            )}

            <section className="timeline" aria-label="Itinerary">
              <div className="timeline__title">Itinerary</div>

              <div className="timeline__list">
                {plan.legs.map((leg, idx) => (
                  <div className="step" key={idx}>
                    <div className="step__rail" aria-hidden="true">
                      <div className={
                        "step__dot" +
                        (idx === 0 ? " step__dot--start" : "") +
                        (idx === plan.legs.length - 1 ? " step__dot--end" : "")
                      } />
                      {idx < plan.legs.length - 1 ? <div className="step__line" /> : null}
                    </div>

                    <div className="step__body">
                      <div className="step__top">
                        <div className="step__time">
                          {fmtTime(leg.departure_time)} – {fmtTime(leg.arrival_time)}
                        </div>
                        <div className="step__chip">{leg.route_name || "Bus"}</div>
                      </div>

                      <div className="step__main">
                        <div className="step__place">{leg.from_stop?.name || leg.from_stop?.id}</div>
                        <div className="step__arrow" aria-hidden="true">→</div>
                        <div className="step__place">{leg.to_stop?.name || leg.to_stop?.id}</div>
                      </div>

                      {leg.notes ? <div className="step__note">{leg.notes}</div> : null}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <div className="padBottom" />
          </>
        )}
      </div>
    </div>
  );
}
