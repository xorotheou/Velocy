import React, { useState } from "react";
import TopBar from "../components/TopBar";

const presets = [
  { key: "delay", label: "Delay", tone: "yellow" },
  { key: "crowded", label: "Crowded", tone: "pink" },
  { key: "no_show", label: "No show", tone: "blue" },
];

export default function Report() {
  const [selected, setSelected] = useState("delay");
  const [notes, setNotes] = useState("");

  function submit() {
    const payload = { type: selected, notes, created_at: new Date().toISOString() };
    const existing = JSON.parse(localStorage.getItem("reports") || "[]");
    existing.unshift(payload);
    localStorage.setItem("reports", JSON.stringify(existing.slice(0, 50)));
    setNotes("");
    alert("Saved locally. Wire to backend when ready.");
  }

  return (
    <div className="screen">
      <TopBar title="Reports" />
      <div className="screen__body">
        <section className="card">
          <div className="card__title">Report an issue</div>
          <div className="pillRow">
            {presets.map((p) => (
              <button
                key={p.key}
                className={"pill pill--" + p.tone + (selected === p.key ? " is-active" : "")}
                onClick={() => setSelected(p.key)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="field">
            <label className="field__label">Notes</label>
            <textarea
              className="field__control field__control--textarea"
              placeholder="What happened? Route, stop, time…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <button className="btn btn--primary" onClick={submit}>Submit report</button>

          <div className="hint" style={{ marginTop: 10 }}>
            This is stored on-device for now. Next step is posting to your backend and attaching optional photo evidence.
          </div>
        </section>
      </div>
    </div>
  );
}
