import React from "react";

export default function Loading({ label = "Loading..." }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <div className="spinner" aria-hidden="true" />
      <div className="loading__label">{label}</div>
    </div>
  );
}
