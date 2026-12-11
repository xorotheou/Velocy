import React from "react";

import homeFilled from "../assets/ui-icons/home-filled.png";
import planFilled from "../assets/ui-icons/plan-filled.png";
import busFilled from "../assets/ui-icons/bus-filled.png";
import liveFilled from "../assets/ui-icons/live-filled.png";
import searchFilled from "../assets/ui-icons/search-filled.png";
import mapFilled from "../assets/ui-icons/map-filled.png";
import routesFilled from "../assets/ui-icons/routes-filled.png";
import settingsFilled from "../assets/ui-icons/settings-filled.png";
import heartFilled from "../assets/ui-icons/heart-filled.png";

const iconBase = {
  width: 22,
  height: 22,
  viewBox: "0 0 160 160",
  fill: "none",
  focusable: "false",
  "aria-hidden": "true",
};

function makeIcon(src) {
  return function Icon() {
    return (
      <svg {...iconBase}>
        <image href={src} xlinkHref={src} width="160" height="160" preserveAspectRatio="none" />
      </svg>
    );
  };
}

export const HomeIcon = makeIcon(homeFilled);
export const PlanIcon = makeIcon(planFilled);
export const LiveMapIcon = makeIcon(liveFilled);
export const SearchIcon = makeIcon(searchFilled);
export const BusIcon = makeIcon(busFilled);
export const MapIcon = makeIcon(mapFilled);
export const SettingsIcon = makeIcon(settingsFilled);
export const RoutesIcon = makeIcon(routesFilled);
export const HeartIcon = makeIcon(heartFilled);
