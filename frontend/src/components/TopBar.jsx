import React from "react";

export default function TopBar({ title }) {
  return (
    <header className="topbar">
      <div className="topbar__title">{title}</div>
    </header>
  );
}
