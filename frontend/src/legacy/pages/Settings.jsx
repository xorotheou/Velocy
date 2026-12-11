import React, { useEffect, useState } from "react";
import TopBar from "../components/TopBar";

export default function Settings() {
  const [dark, setDark] = useState(() => localStorage.getItem("velocy45:ui_dark") === "1");
  const [units, setUnits] = useState(() => localStorage.getItem("velocy45:ui_units") || "metric");

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("velocy45:ui_dark", dark ? "1" : "0");
  }, [dark]);

  useEffect(() => {
    localStorage.setItem("velocy45:ui_units", units);
  }, [units]);

  return (
    <div className="screen">
      <TopBar title="Settings" />
      <div className="screen__body">
        <div className="grid2">
          <div className="tile tile--mint">
            <div className="tile__title">Theme</div>
            <div className="tile__row">
              <span className="tile__label">{dark ? "Dark" : "Light"}</span>
              <button className={"toggle" + (dark ? " is-on" : "")} onClick={() => setDark((v) => !v)} aria-label="Toggle dark mode">
                <span className="toggle__knob" />
              </button>
            </div>
          </div>

          <div className="tile tile--yellow">
            <div className="tile__title">Units</div>
            <div className="seg">
              <button className={"seg__btn" + (units === "metric" ? " is-active" : "")} onClick={() => setUnits("metric")}>Metric</button>
              <button className={"seg__btn" + (units === "imperial" ? " is-active" : "")} onClick={() => setUnits("imperial")}>Imperial</button>
            </div>
          </div>

          <div className="tile tile--blue">
            <div className="tile__title">Notifications</div>
            <div className="tile__text">Alert delivery is stubbed in backend. UI wiring next.</div>
          </div>

          <div className="tile tile--pink">
            <div className="tile__title">About</div>
            <div className="tile__text">VeloCY V4.5 · UI v1 match · Build 1</div>
          </div>
        </div>

        <div className="card card--center" style={{ marginTop: 14 }}>
          <div className="card__text">Backend API base: <code className="code">VITE_API_BASE</code></div>
        </div>
      </div>
    </div>
  );
}
