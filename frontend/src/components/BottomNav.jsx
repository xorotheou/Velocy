import React from "react";
import { NavLink } from "react-router-dom";
import { HomeIcon, PlanIcon, RoutesIcon, LiveMapIcon, HeartIcon } from "../ui/icons";

const items = [
  { to: "/", label: "Home", icon: HomeIcon },
  { to: "/plan", label: "Plan", icon: PlanIcon },
  { to: "/routes", label: "Routes", icon: RoutesIcon },
  { to: "/live", label: "Live", icon: LiveMapIcon },
  { to: "/favorites", label: "Favs", icon: HeartIcon },
];

function Item({ to, label, icon: Icon }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) => "bn__item" + (isActive ? " is-active" : "")}
      end={to === "/"}
    >
      <Icon />
      <div className="bn__label">{label}</div>
    </NavLink>
  );
}

export default function BottomNav() {
  return (
    <nav className="bottom-nav" aria-label="Primary">
      {items.map((it) => (
        <Item key={it.to} to={it.to} label={it.label} icon={it.icon} />
      ))}
    </nav>
  );
}
